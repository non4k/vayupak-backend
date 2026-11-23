'use strict';

const path = require("path");

// Load .env from the project root explicitly so configuration is predictable
// regardless of the process working directory. override: true ensures .env
// values take precedence over any existing system environment variables.
require("dotenv").config({ path: path.resolve(__dirname, "../../.env"), override: true });
const { test } = require("node:test");
const assert = require("node:assert");
const { Pool } = require("pg");

// สร้าง Pool สำหรับทดสอบการเชื่อมต่อบนฐานข้อมูล Development (พอร์ต 5433)
// อ่านการกำหนดค่าจาก process.env.DB_* (โหลดจาก .env ผ่าน dotenv)
// กำหนด Port 5433 อย่างชัดเจนสำหรับฐานข้อมูล Development ห้าม fallback ไป Port 5432
const pool = new Pool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: 5433,
    database: process.env.DB_NAME || 'vayupak_db',
    user: process.env.DB_USER || 'vayupak_app',
    password: process.env.DB_PASSWORD,
    connectionTimeoutMillis: 5000,
    max: 5
});

test('db-connection: should connect to PostgreSQL on port 5433', async (t) => {
    const client = await pool.connect();
    try {
        const result = await client.query('SELECT 1 as test_value');
        assert.strictEqual(result.rows[0].test_value, 1);
    } finally {
        client.release();
    }
});

test('db-connection: pool configuration must use port 5433 not 5432', (t) => {
    assert.strictEqual(pool.options.port, 5433, 'Pool must be configured with port 5433');
    assert.notStrictEqual(pool.options.port, 5432, 'Pool must not fall back to port 5432');
});

test('db-connection: should report PostgreSQL version 18.x', async (t) => {
    const result = await pool.query('SELECT version()');
    assert.ok(
        result.rows[0].version.includes('PostgreSQL 18'),
        `Expected PostgreSQL 18.x, got: ${result.rows[0].version}`
    );
});

test('db-connection: should support parameterized queries', async (t) => {
    const result = await pool.query('SELECT $1::text as param_value', ['hello-world']);
    assert.strictEqual(result.rows[0].param_value, 'hello-world');
});

test('db-connection: should fail with wrong password and close pool properly', async (t) => {
    const badPool = new Pool({
        host: '127.0.0.1',
        port: 5433,
        database: 'postgres',
        user: 'postgres',
        password: 'wrong_password_do_not_use',
        connectionTimeoutMillis: 3000
    });
    let threw = false;
    let poolEnded = false;
    try {
        await badPool.connect();
    } catch (error) {
        threw = true;
        assert.ok(error);
        // Verify it's an authentication/password error
        assert.ok(
            error.message.includes('password') ||
            error.message.includes('authentication') ||
            error.message.includes('failed'),
            `Expected authentication/password error, got: ${error.message}`
        );
    } finally {
        await badPool.end();
        poolEnded = true;
    }
    assert.strictEqual(threw, true, 'Expected connection to fail with wrong password');
    assert.strictEqual(poolEnded, true, 'Expected pool to be closed after failed connection');
});

// ปิด pool เมื่อกระบวนการสิ้นสุด
process.on('exit', () => {
    void pool.end();
});
