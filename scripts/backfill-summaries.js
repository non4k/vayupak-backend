'use strict';

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const fs = require('fs');
const path = require('path');
const pool = require('../src/config/database');
const { extractTextFromFile, summarizeThaiOfficialDocSmart, closeOcrWorker } = require('../src/utils/summarizer');

const STORAGE_ROOT = path.resolve(
  process.env.STORAGE_ROOT || path.join(__dirname, '../../vayupak-storage/main/files')
);

const BATCH_SIZE = parseInt(process.env.BACKFILL_BATCH || '50', 10);
const MAX_DOCS = parseInt(process.env.BACKFILL_LIMIT || '0', 10); // 0 = all

async function run() {
  let processed = 0;
  let updated = 0;
  let skippedMissing = 0;
  let skippedEmpty = 0;
  let lastId = 2147483647;

  console.log('[Backfill] Started. STORAGE_ROOT:', STORAGE_ROOT);

  try {
    while (true) {
      const { rows } = await pool.query(
        `SELECT id, title, filename, file_path
         FROM documents
         WHERE deleted_at IS NULL
           AND doc_type IN ('file', 'both')
           AND file_path IS NOT NULL
           AND id < $1
           AND (
             description IS NULL
             OR TRIM(description) = ''
             OR LENGTH(TRIM(description)) < 40
             OR description ~ '• ใคร:\\s*-'
             OR description ~ '^\\([^)]{1,120}\\)$'
           )
         ORDER BY id DESC
         LIMIT $2`,
        [lastId, BATCH_SIZE]
      );

      if (rows.length === 0) break;

      for (const doc of rows) {
        lastId = doc.id;
        processed++;

        const fileNameOnDisk = path.basename(String(doc.file_path));
        const fullPath = path.resolve(STORAGE_ROOT, fileNameOnDisk);
        if (!fullPath.startsWith(STORAGE_ROOT) || !fs.existsSync(fullPath)) {
          skippedMissing++;
          continue;
        }

        try {
          const buf = await fs.promises.readFile(fullPath);
          const extracted = await extractTextFromFile(buf, fileNameOnDisk);
          if (extracted.isScanned || !extracted.text) {
            skippedEmpty++;
            continue;
          }
          const sum = await summarizeThaiOfficialDocSmart(extracted, doc.filename || doc.title || fileNameOnDisk);
          if (sum && sum.summary && sum.summary.trim().length >= 15) {
            await pool.query(
              'UPDATE documents SET description = $1, text = $1 WHERE id = $2',
              [sum.summary.trim(), doc.id]
            );
            updated++;
          } else {
            skippedEmpty++;
          }
        } catch (err) {
          skippedEmpty++;
        }

        if (processed % 25 === 0) {
          console.log(`[Backfill] processed=${processed} updated=${updated} missing=${skippedMissing} empty=${skippedEmpty} lastId=${lastId}`);
        }

        if (MAX_DOCS > 0 && processed >= MAX_DOCS) {
          break;
        }
      }

      if (MAX_DOCS > 0 && processed >= MAX_DOCS) {
        break;
      }
    }
  } finally {
    await closeOcrWorker();
    await pool.end();
    console.log(`[Backfill] Finished! processed=${processed} updated=${updated} missing=${skippedMissing} empty=${skippedEmpty}`);
  }
}

run().catch(err => {
  console.error('[Backfill] Fatal:', err);
  process.exit(1);
});
