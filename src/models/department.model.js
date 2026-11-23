'use strict';

const pool = require("../config/database");

/**
 * Department Model — Database Access Layer
 */

/**
 * ดึงรายการหน่วยงานทั้งหมด
 * @returns {Object[]}
 */
async function findAll() {
    const query = `
        SELECT
            id,
            legacy_id,
            name,
            publish,
            created_at,
            updated_at
        FROM departments
        WHERE publish = TRUE
        ORDER BY name ASC
    `;

    try {
        const result = await pool.query(query);
        return result.rows;
    } catch (error) {
        console.error("Department model findAll error:", error.message);
        throw error;
    }
}

/**
 * ดึงหน่วยงานตาม ID
 * @param {number|string} id - Department ID
 * @returns {Object|null}
 */
async function findById(id) {
    const query = `
        SELECT
            id,
            legacy_id,
            name,
            publish,
            created_at,
            updated_at
        FROM departments
        WHERE id = $1
    `;

    try {
        const result = await pool.query(query, [id]);
        if (result.rows.length === 0) return null;
        return result.rows[0];
    } catch (error) {
        console.error("Department model findById error:", error.message);
        throw error;
    }
}

module.exports = {
    findAll,
    findById
};