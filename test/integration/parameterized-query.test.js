'use strict';

// ============================================================================
// TASK 12.0-D — Integration Test: Parameterized Query Verification
// ยืนยันว่า documentModel ใช้ Parameterized Query จริง
// ค่าที่ผู้ใช้ส่งเข้ามาไม่ถูกนำไปต่อ SQL String โดยตรง
// ไม่สร้าง Mock Data สำหรับ Integration Test ไม่เปลี่ยนแปลง API Contract
// ============================================================================

const { test } = require('node:test');
const assert = require('node:assert');
const documentModel = require('../../src/models/document.model');
const pool = require('../../src/config/database');

test('parameterized query: findAll sends SQL and parameters separately', async (t) => {
    const originalQuery = pool.query;
    const capturedCalls = [];

    pool.query = async (sql, params) => {
        capturedCalls.push({ sql: String(sql), params: params || [] });
        return { rows: [] };
    };

    try {
        // ใช้ input ที่มีอักขระพิเศษคล้าย SQL Injection
        await documentModel.findAll({
            search: "test'; DROP TABLE documents; --",
            category: "test category",
            page: 1,
            limit: 10
        });
    } catch (e) {
        // อาจล้มเหลวด้วยเหตุผลอื่น (เช่น ตารางยังไม่มี) แต่เราได้จับ query แล้ว
    } finally {
        pool.query = originalQuery;
    }

    // ตรวจสอบว่ามีการเรียก pool.query อย่างน้อย 1 ครั้ง
    assert.ok(capturedCalls.length > 0, 'pool.query should be called at least once');

    // ตรวจสอบทุกการเรียกใช้ pool.query
    for (const call of capturedCalls) {
        // SQL ต้องใช้ Placeholder ($1, $2, ...) ไม่ใช่ค่าจริง
        assert.ok(
            call.sql.includes('$1') || call.sql.includes('$2') || call.sql.includes('$3') || call.sql.includes('$4'),
            `SQL should use PostgreSQL placeholders ($1, $2, ...), got: ${call.sql.substring(0, 100)}...`
        );

        // SQL ต้องไม่มีค่าจากผู้ใช้สอดแทรกอยู่ในสตริง SQL
        assert.ok(
            !call.sql.includes("DROP TABLE"),
            `SQL should not contain embedded malicious input, got: ${call.sql.substring(0, 100)}...`
        );
        assert.ok(
            !call.sql.includes("test';"),
            `SQL should not contain raw search input, got: ${call.sql.substring(0, 100)}...`
        );

        // Parameters ต้องส่งเป็น Array แยกจาก SQL
        assert.ok(Array.isArray(call.params), 'Parameters should be an array');
    }

    // ตรวจสอบว่ามีการส่ง Parameters อย่างน้อย 1 ค่า
    const totalParams = capturedCalls.reduce((sum, call) => sum + call.params.length, 0);
    assert.ok(totalParams > 0, 'At least one parameter should be passed');

    // ตรวจสอบว่าข้อมูลที่เป็นอันตรายอยู่ใน Parameters array ไม่ใช่ใน SQL string
    const allParams = capturedCalls.flatMap(call => call.params);
    const hasMaliciousInParams = allParams.some(p =>
        typeof p === 'string' && p.includes("DROP TABLE")
    );
    assert.ok(hasMaliciousInParams, 'Malicious input should be in parameters array, not SQL string');
});

test('parameterized query: findById uses placeholder and separate parameter', async (t) => {
    const originalQuery = pool.query;
    const capturedCalls = [];

    pool.query = async (sql, params) => {
        capturedCalls.push({ sql: String(sql), params: params || [] });
        return { rows: [] };
    };

    try {
        // ใช้ ID ที่มีอักขระพิเศษคล้าย SQL Injection
        await documentModel.findById("1; DROP TABLE documents; --");
    } catch (e) {
        // คาดว่าจะล้มเหลว (ตารางไม่มี หรืออื่นๆ) แต่เราได้จับ query แล้ว
    } finally {
        pool.query = originalQuery;
    }

    assert.ok(capturedCalls.length > 0, 'pool.query should be called');

    for (const call of capturedCalls) {
        // SQL ต้องใช้ $1 Placeholder
        assert.ok(
            call.sql.includes('$1'),
            `SQL should use $1 placeholder, got: ${call.sql.substring(0, 100)}...`
        );

        // SQL ต้องไม่มีค่าจากผู้ใช้สอดแทรก
        assert.ok(
            !call.sql.includes("DROP TABLE"),
            `SQL should not contain embedded malicious input`
        );
        assert.ok(
            !call.sql.includes("1; DROP TABLE"),
            `SQL should not contain raw ID input`
        );
    }

    // Parameters ต้องส่งค่าเต็มเป็น Array เดียว
    assert.ok(Array.isArray(capturedCalls[0].params), 'Parameters should be an array');
    assert.strictEqual(
        capturedCalls[0].params.length,
        1,
        'Should have exactly 1 parameter for findById'
    );
    assert.strictEqual(
        capturedCalls[0].params[0],
        "1; DROP TABLE documents; --",
        'Parameter value should be the full input string as data, not SQL'
    );
});

test('parameterized query: no string concatenation with user input in SQL', async (t) => {
    const originalQuery = pool.query;
    const capturedCalls = [];

    pool.query = async (sql, params) => {
        capturedCalls.push({ sql: String(sql), params: params || [] });
        return { rows: [] };
    };

    try {
        await documentModel.findAll({
            search: "' OR 1=1 --",
            category: "' OR 1=1 --",
            department: "' OR 1=1 --",
            urgency: "' OR 1=1 --",
            page: 1,
            limit: 10
        });
    } catch (e) {
        // คาดว่าจะล้มเหลว แต่เราได้จับ query แล้ว
    } finally {
        pool.query = originalQuery;
    }

    assert.ok(capturedCalls.length > 0, 'pool.query should be called');

    for (const call of capturedCalls) {
        // SQL ต้องไม่มีรูปแบบที่บ่งชี้ว่า String ถูกต่อรวมเข้ากับ Query
        assert.ok(
            !call.sql.includes("' OR 1=1 --"),
            `SQL should not contain raw user input with SQL injection pattern`
        );
        assert.ok(
            !call.sql.includes("OR 1=1"),
            `SQL should not contain SQL injection pattern in query string`
        );

        // ต้องมี Placeholder สำหรับทุกค่าที่ส่งมา
        assert.ok(
            call.sql.includes('$1') || call.sql.includes('$2'),
            `SQL should use placeholders for user input`
        );
    }

    // Parameters ควรมีค่าที่มีอักขระพิเศษ
    const allParams = capturedCalls.flatMap(call => call.params);
    const hasSpecialCharParam = allParams.some(p =>
        typeof p === 'string' && p.includes("' OR 1=1 --")
    );
    assert.ok(hasSpecialCharParam, 'Special character input should be in parameters array');
});
