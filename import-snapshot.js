/**
 * Vayupak Backend — Snapshot Data Import Script
 * Imports departments, categories, and documents from JSONL snapshot files.
 * Handles re-runs: skips already-imported records, maps legacy IDs to surrogate IDs.
 *
 * Data transformations:
 * - title → name (departments/categories)
 * - publish (1/0 integer) → BOOLEAN
 * - ASP.NET "\/Date(ms)\/" → PostgreSQL TIMESTAMP
 * - path → file_path (documents)
 * - category_id/department_id (legacy IDs) → surrogate IDs via lookup
 */

require("dotenv").config();
const { Pool } = require("pg");
const fs = require("fs");
const path = require("path");

const SNAPSHOT_DIR = process.env.SNAPSHOT_DIR || "C:\\xampp2\\htdocs\\dev\\Vayupak-Migration-2026-11-17\\SQL\\Export";

const pool = new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5433),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    max: 10,
    connectionTimeoutMillis: 10000
});

// Convert ASP.NET "\/Date(ms)\/" to ISO 8601 string
function convertAspNetDate(dateStr) {
    if (!dateStr) return null;
    const s = String(dateStr);
    const match = s.match(/\\\/Date\((\d+)\)\\\//);
    if (match) {
        const ms = parseInt(match[1], 10);
        return new Date(ms).toISOString();
    }
    const match2 = s.match(/\/Date\((\d+)\)\//);
    if (match2) {
        const ms = parseInt(match2[1], 10);
        return new Date(ms).toISOString();
    }
    return null;
}

// Read JSONL file into array of objects
function readJsonl(filePath) {
    const content = fs.readFileSync(filePath, "utf8");
    const lines = content.split("\n").filter(line => line.trim());
    return lines.map(line => JSON.parse(line));
}

async function importData() {
    const client = await pool.connect();
    try {
        // ============================================================
        // 1. Departments: build legacy_id → surrogate_id mapping
        // ============================================================
        console.log("Loading departments...");
        const deptRows = readJsonl(path.join(SNAPSHOT_DIR, "tb_files_department.jsonl"));
        console.log(`  Found ${deptRows.length} department records in snapshot`);

        const deptLegacyToSurrogate = new Map();

        // Check existing departments
        const existingDepts = await client.query("SELECT id, legacy_id FROM departments");
        existingDepts.rows.forEach(r => deptLegacyToSurrogate.set(r.legacy_id, r.id));
        console.log(`  Already in DB: ${existingDepts.rowCount}`);

        // Import missing departments
        let deptNew = 0;
        for (const row of deptRows) {
            if (deptLegacyToSurrogate.has(row.id)) continue;
            const name = row.title || "";
            const publish = row.publish === 1 || row.publish === true;
            const createdAt = convertAspNetDate(row.created_at);
            const updatedAt = convertAspNetDate(row.updated_at);

            const result = await client.query(
                `INSERT INTO departments (legacy_id, name, publish, created_at, updated_at, created_by, updated_by)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)
                 RETURNING id, legacy_id`,
                [row.id, name, publish, createdAt, updatedAt, row.created_by || null, row.updated_by || null]
            );
            deptLegacyToSurrogate.set(result.rows[0].legacy_id, result.rows[0].id);
            deptNew++;
        }
        console.log(`  New departments: ${deptNew}, Total: ${deptLegacyToSurrogate.size}`);

        // ============================================================
        // 2. Categories: build legacy_id → surrogate_id mapping
        // ============================================================
        console.log("Loading categories...");
        const catRows = readJsonl(path.join(SNAPSHOT_DIR, "tb_files_category.jsonl"));
        console.log(`  Found ${catRows.length} category records in snapshot`);

        const catLegacyToSurrogate = new Map();

        const existingCats = await client.query("SELECT id, legacy_id FROM categories");
        existingCats.rows.forEach(r => catLegacyToSurrogate.set(r.legacy_id, r.id));
        console.log(`  Already in DB: ${existingCats.rowCount}`);

        let catNew = 0;
        for (const row of catRows) {
            if (catLegacyToSurrogate.has(row.id)) continue;
            const name = row.title || "";
            const titleEn = row.title_en || null;
            const text = row.text || null;
            const textEn = row.text_en || null;
            const alias = row.alias || null;
            const publish = row.publish === 1 || row.publish === true;
            const createdAt = convertAspNetDate(row.created_at);
            const updatedAt = convertAspNetDate(row.updated_at);

            const result = await client.query(
                `INSERT INTO categories (legacy_id, name, title_en, text, text_en, alias, publish, created_at, updated_at, created_by, updated_by)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
                 RETURNING id, legacy_id`,
                [row.id, name, titleEn, text, textEn, alias, publish, createdAt, updatedAt, row.created_by || null, row.updated_by || null]
            );
            catLegacyToSurrogate.set(result.rows[0].legacy_id, result.rows[0].id);
            catNew++;
        }
        console.log(`  New categories: ${catNew}, Total: ${catLegacyToSurrogate.size}`);

        // ============================================================
        // 3. Documents: import with per-row transactions
        // ============================================================
        console.log("Importing documents...");
        const docRows = readJsonl(path.join(SNAPSHOT_DIR, "tb_files_snapshot_20261118.jsonl"));
        console.log(`  Found ${docRows.length} document records in snapshot`);

        // Check existing documents
        const existingDocs = await client.query("SELECT legacy_id FROM documents");
        const existingDocLegacyIds = new Set(existingDocs.rows.map(r => r.legacy_id));
        console.log(`  Already in DB: ${existingDocLegacyIds.size}`);

        let imported = 0;
        let skipped = 0;
        let alreadyExists = 0;

        for (const row of docRows) {
            if (existingDocLegacyIds.has(row.id)) {
                alreadyExists++;
                continue;
            }

            try {
                await client.query("BEGIN");

                const legacyId = row.id;
                const numberFile = row.number_file || null;
                const filename = row.filename || null;
                const text = row.text || null;
                const textEn = row.text_en || null;
                const publishStart = convertAspNetDate(row.publish_start);
                const createdBy = row.created_by || null;
                const updatedBy = row.updated_by || null;
                const publish = row.publish === 1 || row.publish === true;
                const lang = row.lang || null;
                const type = row.type || null;
                const dateFile = convertAspNetDate(row.date_file);
                const pin = row.pin === 1 || row.pin === true;
                const filePath = row.path || null;

                const legacyCategoryId = row.category_id || null;
                const legacyDepartmentId = row.department_id || null;

                const categoryId = legacyCategoryId ? catLegacyToSurrogate.get(legacyCategoryId) || null : null;
                const departmentId = legacyDepartmentId ? deptLegacyToSurrogate.get(legacyDepartmentId) || null : null;

                const docNo = numberFile || null;
                const title = filename || null;
                const description = text || null;
                const note = row.note || null;
                const docType = type || "file";
                const language = lang || "TH";
                const dateTh = null;
                const docDate = dateFile;
                const filenameEn = row.filename_en || null;
                const oldFilename = row.old_filename || null;
                const ext = row.ext || null;
                const size = row.size || null;
                const token = row.token || null;
                const hit = row.hit || 0;
                const downloads = 0;
                const siteId = row.site_id || 0;
                const isPublished = publish;
                const isPinned = pin;
                const source = row.source || null;
                const numberNew = row.number_new || null;
                const createdAt = convertAspNetDate(row.created_at);
                const updatedAt = convertAspNetDate(row.updated_at);
                const deletedAt = convertAspNetDate(row.deleted_at);

                await client.query(
                    `INSERT INTO documents (
                        legacy_id, number_file, filename, text, text_en, publish_start,
                        created_by, updated_by, publish, lang, type, date_file, pin,
                        file_path, legacy_category_id, legacy_department_id,
                        doc_no, title, description, note, category_id, department_id,
                        doc_type, language, date_th, doc_date, filename_en,
                        old_filename, ext, size, token, hit, downloads, site_id,
                        is_published, is_pinned, source, number_new,
                        created_at, updated_at, deleted_at
                    ) VALUES (
                        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
                        $14, $15, $16, $17, $18, $19, $20, $21, $22, $23,
                        $24, $25, $26, $27, $28, $29, $30, $31, $32, $33,
                        $34, $35, $36, $37, $38, $39, $40, $41
                    )`,
                    [
                        legacyId, numberFile, filename, text, textEn, publishStart,
                        createdBy, updatedBy, publish, lang, type, dateFile, pin,
                        filePath, legacyCategoryId, legacyDepartmentId,
                        docNo, title, description, note, categoryId, departmentId,
                        docType, language, dateTh, docDate, filenameEn,
                        oldFilename, ext, size, token, hit, downloads, siteId,
                        isPublished, isPinned, source, numberNew,
                        createdAt, updatedAt, deletedAt
                    ]
                );
                await client.query("COMMIT");
                imported++;
            } catch (err) {
                try { await client.query("ROLLBACK"); } catch (_) {}
                console.error(`  Failed to import document id=${row.id}: ${err.message}`);
                skipped++;
            }
        }

        console.log(`  Imported ${imported} documents, skipped ${skipped}, already existed ${alreadyExists}`);

        console.log("\n=== Import completed ===");
        console.log(`Departments: ${deptLegacyToSurrogate.size} total`);
        console.log(`Categories: ${catLegacyToSurrogate.size} total`);
        console.log(`Documents: ${imported} imported, ${skipped} skipped, ${alreadyExists} already existed`);

    } catch (err) {
        console.error("Import failed:", err.message);
        throw err;
    } finally {
        client.release();
        await pool.end();
    }
}

importData()
    .then(() => {
        console.log("Import script finished.");
        process.exit(0);
    })
    .catch(err => {
        console.error("Import script error:", err.message);
        process.exit(1);
    });
