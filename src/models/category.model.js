'use strict';

const pool = require("../config/database");

/**
 * Category Model — Database Access Layer
 */

/**
 * ดึงรายการหมวดหมู่เอกสารทั้งหมด
 * @returns {Object[]}
 */
async function findAll() {
    const query = `
        SELECT
            id,
            legacy_id,
            name,
            title_en,
            text,
            text_en,
            alias,
            publish,
            created_at,
            updated_at
        FROM categories
        WHERE publish = TRUE
        ORDER BY name ASC
    `;

    try {
        const result = await pool.query(query);
        return result.rows;
    } catch (error) {
        console.error("Category model findAll error:", error.message);
        throw error;
    }
}

/**
 * ดึงหมวดหมู่เอกสารตาม ID
 * @param {number|string} id - Category ID
 * @returns {Object|null}
 */
async function findById(id) {
    const query = `
        SELECT
            id,
            legacy_id,
            name,
            title_en,
            text,
            text_en,
            alias,
            publish,
            created_at,
            updated_at
        FROM categories
        WHERE id = $1
    `;

    try {
        const result = await pool.query(query, [id]);
        if (result.rows.length === 0) return null;
        return result.rows[0];
    } catch (error) {
        console.error("Category model findById error:", error.message);
        throw error;
    }
}

module.exports = {
    findAll,
    findById
};