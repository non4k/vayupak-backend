'use strict';

const pool = require("../config/database");

/**
 * Document Model — Database Access Layer
 * รองรับ Pagination, Search, Filter และ NULL handling
 */

/**
 * ดึงรายการเอกสารทั้งหมด พร้อม Pagination, Search และ Filter
 * @param {Object} params - { page, limit, search, category, department, urgency, sort }
 * @returns {Object} { data, pagination }
 */
async function findAll({ page = 1, limit = 8, search = "", category = "all", department = "all", urgency = "all", sort = "date-desc", published = undefined } = {}) {
    const offset = (page - 1) * limit;
    const limitInt = parseInt(limit, 10);
    const offsetInt = parseInt(offset, 10);

    let query = `
        SELECT
            d.id,
            d.legacy_id,
            d.doc_no,
            d.title,
            d.description,
            d.note,
            d.text,
            d.text_en,
            d.number_file,
            d.publish_start,
            d.publish,
            d.lang,
            d.type,
            d.date_file,
            d.pin,
            d.created_by,
            d.updated_by,
            d.legacy_category_id,
            d.legacy_department_id,
            c.name AS category,
            d.category_id,
            dep.name AS department,
            d.department_id,
            d.urgency,
            d.doc_type,
            d.display_scope,
            d.link_url,
            d.period,
            d.period_start,
            d.period_end,
            d.period_mode,
            d.language,
            d.date_th,
            d.doc_date,
            d.filename,
            d.filename_en,
            d.old_filename,
            d.ext,
            d.size,
            d.file_path,
            d.token,
            d.hit AS views,
            d.downloads,
            d.site_id,
            d.is_published,
            d.is_pinned,
            d.source,
            d.number_new,
            d.created_at,
            d.updated_at,
            d.deleted_at,
            d.deleted_by
        FROM documents d
        LEFT JOIN categories c ON d.category_id = c.id
        LEFT JOIN departments dep ON d.department_id = dep.id
        WHERE d.deleted_at IS NULL
    `;

    const queryParams = [];
    let paramIndex = 1;

    // Published filter
    if (published === true) {
        query += ` AND d.is_published = TRUE`;
    } else if (published === false) {
        query += ` AND d.is_published = FALSE`;
    }

    // Search (full-text-like on title, doc_no, filename, department)
    if (search && search.trim() !== "") {
        query += ` AND (d.title ILIKE $${paramIndex} OR d.doc_no ILIKE $${paramIndex + 1} OR d.filename ILIKE $${paramIndex + 2} OR COALESCE(dep.name, '') ILIKE $${paramIndex + 3})`;
        const searchTerm = `%${search.trim()}%`;
        queryParams.push(searchTerm, searchTerm, searchTerm, searchTerm);
        paramIndex += 4;
    }

    // Category filter
    if (category && category !== "all") {
        query += ` AND c.name = $${paramIndex}`;
        queryParams.push(category);
        paramIndex += 1;
    }

    // Department filter
    if (department && department !== "all") {
        query += ` AND dep.name = $${paramIndex}`;
        queryParams.push(department);
        paramIndex += 1;
    }

    // Urgency filter
    if (urgency && urgency !== "all") {
        query += ` AND d.urgency = $${paramIndex}`;
        queryParams.push(urgency);
        paramIndex += 1;
    }

    // Sorting
    let orderClause = "ORDER BY d.is_pinned DESC, d.created_at DESC NULLS LAST";
    if (sort === "date-asc") {
        orderClause = "ORDER BY d.is_pinned DESC, d.created_at ASC NULLS FIRST";
    } else if (sort === "views-desc") {
        orderClause = "ORDER BY d.is_pinned DESC, d.hit DESC NULLS LAST";
    } else if (sort === "downloads-desc") {
        orderClause = "ORDER BY d.is_pinned DESC, d.downloads DESC NULLS LAST";
    }
    query += ` ${orderClause}`;

    // Pagination
    query += ` LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
    queryParams.push(limitInt, offsetInt);

    // Count query for pagination
    let countQuery = `
        SELECT COUNT(*) AS total
        FROM documents d
        LEFT JOIN categories c ON d.category_id = c.id
        LEFT JOIN departments dep ON d.department_id = dep.id
        WHERE d.deleted_at IS NULL
    `;
    const countParams = [];
    let countParamIndex = 1;

    // Published filter (count)
    if (published === true) {
        countQuery += ` AND d.is_published = TRUE`;
    } else if (published === false) {
        countQuery += ` AND d.is_published = FALSE`;
    }

    if (search && search.trim() !== "") {
        countQuery += ` AND (d.title ILIKE $${countParamIndex} OR d.doc_no ILIKE $${countParamIndex + 1} OR d.filename ILIKE $${countParamIndex + 2} OR COALESCE(dep.name, '') ILIKE $${countParamIndex + 3})`;
        const searchTerm = `%${search.trim()}%`;
        countParams.push(searchTerm, searchTerm, searchTerm, searchTerm);
        countParamIndex += 4;
    }

    if (category && category !== "all") {
        countQuery += ` AND c.name = $${countParamIndex}`;
        countParams.push(category);
        countParamIndex += 1;
    }

    if (department && department !== "all") {
        countQuery += ` AND dep.name = $${countParamIndex}`;
        countParams.push(department);
        countParamIndex += 1;
    }

    if (urgency && urgency !== "all") {
        countQuery += ` AND d.urgency = $${countParamIndex}`;
        countParams.push(urgency);
        countParamIndex += 1;
    }

    try {
        const [dataResult, countResult] = await Promise.all([
            pool.query(query, queryParams),
            pool.query(countQuery, countParams)
        ]);

        const totalItems = parseInt(countResult.rows[0].total, 10);
        const totalPages = Math.ceil(totalItems / limitInt) || 1;

        return {
            data: dataResult.rows,
            pagination: {
                total_items: totalItems,
                total_pages: totalPages,
                current_page: parseInt(page, 10),
                limit: limitInt
            }
        };
    } catch (error) {
        console.error("Document model findAll error:", error.message);
        throw error;
    }
}

/**
 * ดึงรายละเอียดเอกสารตาม ID
 * @param {number|string} id - Document ID (surrogate)
 * @returns {Object|null}
 */
async function findById(id) {
    const query = `
        SELECT
            d.id,
            d.legacy_id,
            d.doc_no,
            d.title,
            d.description,
            d.note,
            d.text,
            d.text_en,
            d.number_file,
            d.publish_start,
            d.publish,
            d.lang,
            d.type,
            d.date_file,
            d.pin,
            d.created_by,
            d.updated_by,
            d.legacy_category_id,
            d.legacy_department_id,
            c.name AS category,
            d.category_id,
            dep.name AS department,
            d.department_id,
            d.urgency,
            d.doc_type,
            d.display_scope,
            d.link_url,
            d.period,
            d.period_start,
            d.period_end,
            d.period_mode,
            d.language,
            d.date_th,
            d.doc_date,
            d.filename,
            d.filename_en,
            d.old_filename,
            d.ext,
            d.size,
            d.file_path,
            d.token,
            d.hit AS views,
            d.downloads,
            d.site_id,
            d.is_published,
            d.is_pinned,
            d.source,
            d.number_new,
            d.created_at,
            d.updated_at,
            d.deleted_at,
            d.deleted_by
        FROM documents d
        LEFT JOIN categories c ON d.category_id = c.id
        LEFT JOIN departments dep ON d.department_id = dep.id
        WHERE d.id = $1 AND d.deleted_at IS NULL
    `;

    try {
        const result = await pool.query(query, [id]);
        if (result.rows.length === 0) return null;
        return result.rows[0];
    } catch (error) {
        console.error("Document model findById error:", error.message);
        throw error;
    }
}

/**
 * เพิ่มจำนวนผู้เข้าชม (views) ของเอกสาร
 * @param {number|string} id - Document ID
 */
async function incrementViews(id) {
    const query = `UPDATE documents SET hit = COALESCE(hit, 0) + 1 WHERE id = $1 AND deleted_at IS NULL`;
    try {
        await pool.query(query, [id]);
    } catch (error) {
        console.error("Document model incrementViews error:", error.message);
        throw error;
    }
}

/**
 * เพิ่มจำนวนดาวน์โหลด (downloads) ของเอกสาร
 * @param {number|string} id - Document ID
 */
async function incrementDownloads(id) {
    const query = `UPDATE documents SET downloads = COALESCE(downloads, 0) + 1 WHERE id = $1 AND deleted_at IS NULL`;
    try {
        await pool.query(query, [id]);
    } catch (error) {
        console.error("Document model incrementDownloads error:", error.message);
        throw error;
    }
}

module.exports = {
    findAll,
    findById,
    incrementViews,
    incrementDownloads
};