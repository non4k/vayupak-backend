const path = require("path");

// Load .env from the project root explicitly so configuration is predictable
// regardless of the process working directory.
require("dotenv").config({ path: path.resolve(__dirname, "../../.env"), override: true });

const { Pool } = require("pg");

// Intended Development database target. The backend must refuse to start
// if the effective configuration does not match these values.
const DEV_TARGET = {
    host: "127.0.0.1",
    port: 5433,
    database: "vayupak_db",
    user: "vayupak_app",
};

const pool = new Pool({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 5433),
    database: process.env.DB_NAME || "vayupak_db",
    user: process.env.DB_USER || "vayupak_app",
    password: process.env.DB_PASSWORD,
    max: 10,
    connectionTimeoutMillis: 5000,
});

// Fail-closed configuration validation.
// Refuse to start if the effective config does not match the Development target.
// Never silently fall back to another port or database.
// Passwords and connection strings are never logged.
const effectiveConfig = {
    host: pool.options.host,
    port: pool.options.port,
    database: pool.options.database,
    user: pool.options.user,
};

const mismatches = [];
if (String(effectiveConfig.host) !== DEV_TARGET.host) {
    mismatches.push(`host: ${effectiveConfig.host} (expected ${DEV_TARGET.host})`);
}
if (Number(effectiveConfig.port) !== DEV_TARGET.port) {
    mismatches.push(`port: ${effectiveConfig.port} (expected ${DEV_TARGET.port})`);
}
if (String(effectiveConfig.database) !== DEV_TARGET.database) {
    mismatches.push(`database: ${effectiveConfig.database} (expected ${DEV_TARGET.database})`);
}
if (String(effectiveConfig.user) !== DEV_TARGET.user) {
    mismatches.push(`user: ${effectiveConfig.user} (expected ${DEV_TARGET.user})`);
}

if (mismatches.length > 0) {
    console.error("FATAL: Database configuration does not match Development target:");
    mismatches.forEach((m) => console.error(`  - ${m}`));
    console.error("Refusing to start to prevent accidental connection to wrong database.");
    process.exit(1);
}

// Test the connection on startup
pool.on("error", (err) => {
    console.error("Unexpected error on idle PostgreSQL client:", err.message);
});

module.exports = pool;