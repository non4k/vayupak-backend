/**
 * Vayupak Backend — User Migration Script (tb_user.csv -> tb_user.jsonl -> PostgreSQL users)
 */

require("dotenv").config();
const { Pool } = require("pg");
const fs = require("fs");
const path = require("path");

const EXPORT_DIR = process.env.SNAPSHOT_DIR || "C:\\xampp2\\htdocs\\dev\\Vayupak-Migration-2026-11-17\\SQL\\Export";
const CSV_PATH = path.join(EXPORT_DIR, "tb_user.csv");
const JSONL_PATH = path.join(EXPORT_DIR, "tb_user.jsonl");
const MIGRATION_PATH = path.join(__dirname, "database/migrations/002_users_legacy_columns.sql");

const pool = new Pool({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 5433),
    database: process.env.DB_NAME || "vayupak_db",
    user: process.env.DB_USER || "vayupak_app",
    password: process.env.DB_PASSWORD,
    max: 5,
    connectionTimeoutMillis: 10000
});

// RFC-4180 compliant CSV parser (handles quoted fields, escaped quotes, embedded newlines)
function parseCsv(text) {
    const clean = text.replace(/^\uFEFF/, "");
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        const next = clean[i + 1];

        if (inQuotes) {
            if (ch === '"' && next === '"') {
                field += '"';
                i++;
            } else if (ch === '"') {
                inQuotes = false;
            } else {
                field += ch;
            }
        } else {
            if (ch === '"') {
                inQuotes = true;
            } else if (ch === ",") {
                row.push(field);
                field = "";
            } else if (ch === "\r" && next === "\n") {
                row.push(field);
                rows.push(row);
                row = [];
                field = "";
                i++;
            } else if (ch === "\n") {
                row.push(field);
                rows.push(row);
                row = [];
                field = "";
            } else {
                field += ch;
            }
        }
    }

    if (field.length > 0 || row.length > 0) {
        row.push(field);
        rows.push(row);
    }

    return rows.filter(r => r.some(cell => cell !== ""));
}

function parseTimestamp(val) {
    if (!val || !String(val).trim()) return null;
    // Trim sub-millisecond digits (e.g., .380000000 -> .380) and treat as UTC/local
    const s = String(val).trim().replace(/(\.\d{3})\d+$/, "$1");
    const d = new Date(s.replace(" ", "T") + "+07:00");
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function inferRole(username) {
    const u = String(username || "").toLowerCase();
    if (u.includes("superadmin") || u === "developer") return "superadmin";
    return "admin";
}

async function main() {
    console.log("Reading CSV:", CSV_PATH);
    const rawBuf = fs.readFileSync(CSV_PATH);
    let csvContent;
    if (rawBuf.length >= 2 && rawBuf[0] === 0xFF && rawBuf[1] === 0xFE) {
        csvContent = rawBuf.slice(2).toString("utf16le");
    } else if (rawBuf.length >= 2 && rawBuf[0] === 0xFE && rawBuf[1] === 0xFF) {
        csvContent = rawBuf.slice(2).swap16().toString("utf16le");
    } else {
        csvContent = rawBuf.toString("utf8");
    }
    const rows = parseCsv(csvContent);
    if (rows.length < 2) {
        throw new Error("tb_user.csv has no data rows");
    }

    const headers = rows[0].map(h => h.trim());
    const records = rows.slice(1).map(cols => {
        const obj = {};
        headers.forEach((h, idx) => {
            const raw = cols[idx] !== undefined ? cols[idx] : "";
            if (h === "id" || h === "active" || h === "block") {
                obj[h] = raw !== "" ? parseInt(raw, 10) : null;
            } else {
                obj[h] = raw === "" ? null : raw;
            }
        });
        return obj;
    });

    // Write tb_user.jsonl
    const jsonlContent = records.map(r => JSON.stringify(r)).join("\n") + "\n";
    fs.writeFileSync(JSONL_PATH, jsonlContent, "utf8");
    console.log(`Generated JSONL: ${JSONL_PATH} (${records.length} records)`);

    // Apply migration 002 and import into PostgreSQL
    const client = await pool.connect();
    try {
        const migrationSql = fs.readFileSync(MIGRATION_PATH, "utf8");
        await client.query(migrationSql);
        console.log("Migration 002 applied.");

        let inserted = 0;
        let skipped = 0;

        for (const r of records) {
            const id = String(r.id);
            const fullName = [r.first_name, r.last_name].filter(Boolean).join(" ").trim() || r.username;
            const isActive = r.active === 1;
            const isBlocked = r.block === 1;
            const status = isBlocked ? "blocked" : (isActive ? "active" : "inactive");
            const role = inferRole(r.username);

            const res = await client.query(
                `INSERT INTO users (
                    id, legacy_id, username, name, first_name, last_name,
                    email, password_hash, avatar, active, block,
                    role, status, last_login, created_at, updated_at
                ) VALUES (
                    $1, $2, $3, $4, $5, $6,
                    $7, $8, $9, $10, $11,
                    $12, $13, $14, COALESCE($15, CURRENT_TIMESTAMP), COALESCE($16, CURRENT_TIMESTAMP)
                )
                ON CONFLICT (id) DO NOTHING`,
                [
                    id,
                    r.id,
                    r.username,
                    fullName,
                    r.first_name,
                    r.last_name,
                    r.email,
                    r.password,
                    r.avatar,
                    isActive,
                    isBlocked,
                    role,
                    status,
                    parseTimestamp(r.last_access),
                    parseTimestamp(r.created_at),
                    parseTimestamp(r.updated_at)
                ]
            );

            if (res.rowCount > 0) inserted++;
            else skipped++;
        }

        const totalRes = await client.query("SELECT COUNT(*)::int AS total FROM users");
        console.log(`Imported: ${inserted}, Skipped (already exists): ${skipped}, Total in users table: ${totalRes.rows[0].total}`);
    } finally {
        client.release();
        await pool.end();
    }
}

main().catch(err => {
    console.error("User import error:", err.message);
    process.exit(1);
});
