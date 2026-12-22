'use strict';

const pool = require("../config/database");

/**
 * Category Model — Database Access Layer
 */

/**
 * ดึงรายการหมวดหมู่เอกสารทั้งหมด
 * @returns {Object[]}
 */
async function findAll(includeAll = false, vayupakOnly = false) {
    const vayupakCond = vayupakOnly ? "AND d.publish_vayupak = TRUE" : "";
    const query = includeAll
        ? `
        SELECT
            c.id,
            c.legacy_id,
            c.name,
            c.title_en,
            c.text,
            c.text_en,
            c.alias,
            c.publish,
            c.show_sp,
            c.show_vayupak,
            c.parent_id,
            c.created_at,
            c.updated_at,
            COUNT(d.id)::int AS doc_count
        FROM categories c
        LEFT JOIN documents d
            ON d.category_id = c.id
            AND d.deleted_at IS NULL
        GROUP BY c.id
        ORDER BY c.parent_id NULLS FIRST, c.publish DESC, doc_count DESC, c.name ASC
        `
        : `
        SELECT
            c.id,
            c.legacy_id,
            c.name,
            c.title_en,
            c.text,
            c.text_en,
            c.alias,
            c.publish,
            c.show_sp,
            c.show_vayupak,
            c.created_at,
            c.updated_at,
            COUNT(d.id)::int AS doc_count
        FROM categories c
        LEFT JOIN documents d
            ON d.category_id = c.id
            AND d.deleted_at IS NULL
            AND d.is_published = TRUE
            AND COALESCE(d.approval_status, 'approved') = 'approved'
            AND (d.publish_start IS NULL OR d.publish_start <= CURRENT_TIMESTAMP)
            ${vayupakCond}
        WHERE c.publish = TRUE
            AND ${vayupakOnly ? "c.show_vayupak = TRUE" : "c.show_sp = TRUE"}
        GROUP BY c.id
        HAVING COUNT(d.id) > 0
        ORDER BY doc_count DESC, c.name ASC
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
            show_sp,
            show_vayupak,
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

async function createCategory({ name, alias = null, text = null, publish = true, parent_id = null, show_sp = true, show_vayupak = true }) {
    const cleanName = String(name).trim();
    const cleanAlias = alias && String(alias).trim() ? String(alias).trim() : cleanName.toLowerCase().replace(/\s+/g, "-");
    const parentId = parent_id ? parseInt(parent_id, 10) : null;

    // ตรวจสอบหมวดหมู่ซ้ำภายใต้ parent เดียวกัน (ไม่สร้างรายการซ้ำซ้อน)
    const dupRes = await pool.query(
        `SELECT id, legacy_id, name, title_en, text, text_en, alias, publish, parent_id, created_at, updated_at
         FROM categories
         WHERE LOWER(REGEXP_REPLACE(TRIM(name), '\s+', ' ', 'g')) = LOWER(REGEXP_REPLACE($1, '\s+', ' ', 'g'))
           AND (($2::int IS NULL AND parent_id IS NULL) OR parent_id = $2::int)
         ORDER BY publish DESC, id ASC
         LIMIT 1`,
        [cleanName, parentId]
    );
    if (dupRes.rows.length > 0) {
        const existing = dupRes.rows[0];
        if (!existing.publish && Boolean(publish)) {
            const reactivated = await pool.query(
                `UPDATE categories SET publish = TRUE, updated_at = CURRENT_TIMESTAMP
                 WHERE id = $1
                 RETURNING id, legacy_id, name, title_en, text, text_en, alias, publish, parent_id, created_at, updated_at`,
                [existing.id]
            );
            return { ...reactivated.rows[0], doc_count: 0, existed: true };
        }
        return { ...existing, doc_count: 0, existed: true };
    }

    const res = await pool.query(
        `INSERT INTO categories (name, alias, text, publish, parent_id, show_sp, show_vayupak, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
         RETURNING id, legacy_id, name, title_en, text, text_en, alias, publish, parent_id, show_sp, show_vayupak, created_at, updated_at`,
        [cleanName, cleanAlias, text ? String(text).trim() : cleanName, Boolean(publish), parentId, show_sp !== false, show_vayupak !== false]
    );
    return { ...res.rows[0], doc_count: 0, existed: false };
}

async function updateCategory(id, { name, alias, text, publish, parent_id, show_sp, show_vayupak }) {
    const fields = [];
    const values = [];
    let idx = 1;
    if (name !== undefined) {
        fields.push(`name = $${idx++}`);
        values.push(String(name).trim());
    }
    if (alias !== undefined) {
        fields.push(`alias = $${idx++}`);
        values.push(alias ? String(alias).trim() : null);
    }
    if (text !== undefined) {
        fields.push(`text = $${idx++}`);
        values.push(text ? String(text).trim() : null);
    }
    if (publish !== undefined) {
        fields.push(`publish = $${idx++}`);
        values.push(Boolean(publish));
    }
    if (parent_id !== undefined) {
        fields.push(`parent_id = $${idx++}`);
        values.push(parent_id ? parseInt(parent_id, 10) : null);
    }
    if (show_sp !== undefined) {
        fields.push(`show_sp = $${idx++}`);
        values.push(Boolean(show_sp));
    }
    if (show_vayupak !== undefined) {
        fields.push(`show_vayupak = $${idx++}`);
        values.push(Boolean(show_vayupak));
    }
    if (fields.length === 0) return findById(id);
    fields.push("updated_at = CURRENT_TIMESTAMP");
    values.push(id);
    const res = await pool.query(
        `UPDATE categories SET ${fields.join(", ")} WHERE id = $${idx}
         RETURNING id, legacy_id, name, title_en, text, text_en, alias, publish, parent_id, show_sp, show_vayupak, created_at, updated_at`,
        values
    );
    return res.rows[0] || null;
}

async function deleteCategory(id) {
    await pool.query("UPDATE documents SET category_id = NULL WHERE category_id = $1", [id]);
    await pool.query("DELETE FROM categories WHERE parent_id = $1", [id]);
    const res = await pool.query("DELETE FROM categories WHERE id = $1 RETURNING id", [id]);
    return res.rows.length > 0;
}

module.exports = {
    findAll,
    findById,
    createCategory,
    updateCategory,
    deleteCategory
};