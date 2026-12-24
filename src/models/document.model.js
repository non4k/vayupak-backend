'use strict';

const pool = require("../config/database");
const departmentModel = require("./department.model");

/**
 * Document Model — Database Access Layer
 * รองรับ Pagination, Search, Filter และ NULL handling
 */

const LIVE_SQL = "(d.is_published = TRUE AND COALESCE(d.approval_status, 'approved') = 'approved' AND (d.publish_start IS NULL OR d.publish_start <= CURRENT_TIMESTAMP))";

function cleanStr(val) {
    return typeof val === "string" ? val.replace(/\u0000/g, "") : val;
}

function normalizePublishStart(val) {
    if (val === undefined) return undefined;
    if (val === null) return null;
    const s = String(val).trim();
    if (!s) return null;
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return null;
    return d.toISOString();
}

/**
 * ดึงรายการเอกสารทั้งหมด พร้อม Pagination, Search และ Filter
 * @param {Object} params - { page, limit, search, category, department, urgency, sort, viewer }
 * @returns {Object} { data, pagination }
 */
async function findAll({ page = 1, limit = 8, search = "", category = "all", department = "all", uploader_department = undefined, urgency = "all", date = "", sort = "date-desc", published = undefined, created_by = undefined, approval_status = undefined, vayupak_only = undefined, viewer = null } = {}) {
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
            d.sub_category,
            CASE WHEN dep.publish = TRUE AND TRIM(COALESCE(dep.name, '')) != '' THEN TRIM(dep.name) ELSE NULL END AS department,
            d.department_id,
            u.name AS uploader_name,
            u.department AS uploader_department,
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
            (d.is_pinned AND (
                COALESCE((SELECT value::int FROM system_settings WHERE key = 'pin_duration_days' LIMIT 1), 30) <= 0
                OR COALESCE(d.pinned_at, d.updated_at, d.created_at) >= CURRENT_TIMESTAMP - make_interval(days => COALESCE((SELECT value::int FROM system_settings WHERE key = 'pin_duration_days' LIMIT 1), 30))
            )) AS is_pinned,
            d.publish_vayupak,
            d.director_note,
            d.approval_status,
            d.source,
            d.number_new,
            d.created_at,
            d.updated_at,
            d.deleted_at,
            d.deleted_by
        FROM documents d
        LEFT JOIN categories c ON d.category_id = c.id
        LEFT JOIN departments dep ON d.department_id = dep.id
        LEFT JOIN users u ON d.created_by = u.legacy_id
        WHERE d.deleted_at IS NULL
    `;

    const queryParams = [];
    let paramIndex = 1;

    // Visibility enforcement:
    // เอกสารที่ยังไม่ขึ้นหน้าเว็บ (is_published = FALSE หรือ publish_start > CURRENT_TIMESTAMP)
    // จะแสดงเฉพาะผู้อัปโหลด (d.created_by) เท่านั้น ยกเว้นเอกสารที่รออนุมัติ (pending) ให้ ผอ.สำนักของผู้อัปโหลดเห็นเพื่อพิจารณาได้
    const appendVisibilityClause = (paramsArr, startIdx) => {
        if (!viewer) {
            return { sql: ` AND ${LIVE_SQL}`, nextIdx: startIdx };
        }
        const conds = [LIVE_SQL];
        let nextIdx = startIdx;
        if (viewer.legacy_id != null && !Number.isNaN(Number(viewer.legacy_id))) {
            conds.push(`d.created_by = $${nextIdx}`);
            paramsArr.push(Number(viewer.legacy_id));
            nextIdx += 1;
        }
        if (viewer.role === "director" && viewer.department && String(viewer.department).trim() !== "") {
            const deptIdx = nextIdx;
            paramsArr.push(String(viewer.department).trim());
            nextIdx += 1;
            const approvedScheduledCond = (viewer.legacy_id != null && !Number.isNaN(Number(viewer.legacy_id)))
                ? `(d.approval_status = 'approved' AND d.is_published = TRUE AND d.publish_start > CURRENT_TIMESTAMP AND (d.updated_by = $${nextIdx} OR TRIM(COALESCE(d.director_note, '')) != ''))`
                : `(d.approval_status = 'approved' AND d.is_published = TRUE AND d.publish_start > CURRENT_TIMESTAMP AND TRIM(COALESCE(d.director_note, '')) != '')`;
            if (viewer.legacy_id != null && !Number.isNaN(Number(viewer.legacy_id))) {
                paramsArr.push(Number(viewer.legacy_id));
                nextIdx += 1;
            }
            conds.push(`(TRIM(COALESCE(u.department, '')) = $${deptIdx} AND (d.approval_status IN ('pending', 'revision') OR ${approvedScheduledCond}))`);
        }
        return { sql: ` AND (${conds.join(" OR ")})`, nextIdx };
    };

    const visMain = appendVisibilityClause(queryParams, paramIndex);
    query += visMain.sql;
    paramIndex = visMain.nextIdx;

    // Published filter
    if (published === true) {
        query += ` AND ${LIVE_SQL}`;
    } else if (published === "scheduled") {
        query += ` AND d.publish_start IS NOT NULL AND d.publish_start > CURRENT_TIMESTAMP AND ((d.is_published = TRUE AND COALESCE(d.approval_status, 'approved') = 'approved') OR d.approval_status = 'pending')`;
    } else if (published === false) {
        query += ` AND NOT ${LIVE_SQL}`;
    }

    // Vayupak external portal filter (หน้า circular.php / vayupak.net)
    if (vayupak_only === true) {
        query += ` AND d.publish_vayupak = TRUE`;
    } else if (!viewer) {
        query += ` AND COALESCE(d.vayupak_only_page, FALSE) = FALSE`;
    } else if (vayupak_only === false) {
        query += ` AND d.publish_vayupak = FALSE`;
    }

    // Search (full-text-like on title, doc_no, number_new, number_file, filename, department)
    if (search && search.trim() !== "") {
        query += ` AND (d.title ILIKE $${paramIndex} OR COALESCE(d.doc_no, '') ILIKE $${paramIndex + 1} OR COALESCE(d.number_new, '') ILIKE $${paramIndex + 2} OR COALESCE(d.number_file, '') ILIKE $${paramIndex + 2} OR d.filename ILIKE $${paramIndex + 2} OR COALESCE(dep.name, '') ILIKE $${paramIndex + 3})`;
        const searchTerm = `%${search.trim()}%`;
        queryParams.push(searchTerm, searchTerm, searchTerm, searchTerm);
        paramIndex += 4;
    }

    // Category filter (supports single name or pipe-separated list of names)
    if (category && category !== "all") {
        const categoryList = String(category).split("|").map((s) => s.trim()).filter(Boolean);
        if (categoryList.length > 1) {
            query += ` AND c.name = ANY($${paramIndex}::text[])`;
            queryParams.push(categoryList);
        } else {
            query += ` AND c.name = $${paramIndex}`;
            queryParams.push(categoryList[0] || category);
        }
        paramIndex += 1;
    }

    // Department filter (หน่วยงานเจ้าของเรื่องของเอกสาร — ยึดตามตาราง departments ในระบบหลังบ้าน ถ้าไม่มีจัดเป็นอื่นๆ)
    if (department && department !== "all") {
        if (department === "__UNSPECIFIED__" || department === "__OTHERS__") {
            query += ` AND (d.department_id IS NULL OR dep.id IS NULL OR dep.publish = FALSE OR TRIM(COALESCE(dep.name, '')) = '')`;
        } else if (department === "__SMALL_OTHERS__") {
            query += ` AND dep.publish = TRUE AND dep.id IN (
                SELECT d2.department_id
                FROM documents d2
                WHERE d2.deleted_at IS NULL
                  AND d2.is_published = TRUE
                  AND COALESCE(d2.approval_status, 'approved') = 'approved'
                  AND (d2.publish_start IS NULL OR d2.publish_start <= CURRENT_TIMESTAMP)
                  AND d2.department_id IS NOT NULL
                GROUP BY d2.department_id
                HAVING COUNT(*) <= 5
            )`;
        } else {
            const deptList = String(department).split("|").map((s) => s.trim()).filter(Boolean);
            if (deptList.length > 1) {
                query += ` AND dep.publish = TRUE AND TRIM(dep.name) = ANY($${paramIndex}::text[])`;
                queryParams.push(deptList);
            } else {
                query += ` AND dep.publish = TRUE AND TRIM(dep.name) = $${paramIndex}`;
                queryParams.push(deptList[0] || String(department).trim());
            }
            paramIndex += 1;
        }
    }

    // Uploader department filter (สำนัก/ส่วนงานของผู้ใช้งานที่ส่งเอกสาร)
    if (uploader_department && uploader_department !== "all") {
        const uDeptList = String(uploader_department).split("|").map((s) => s.trim()).filter(Boolean);
        if (uDeptList.length > 1) {
            query += ` AND TRIM(COALESCE(u.department, '')) = ANY($${paramIndex}::text[])`;
            queryParams.push(uDeptList);
        } else {
            query += ` AND TRIM(COALESCE(u.department, '')) = $${paramIndex}`;
            queryParams.push(uDeptList[0] || String(uploader_department).trim());
        }
        paramIndex += 1;
    }

    // Urgency filter
    if (urgency && urgency !== "all") {
        query += ` AND d.urgency = $${paramIndex}`;
        queryParams.push(urgency);
        paramIndex += 1;
    }

    // Specific date filter (YYYY-MM-DD)
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(String(date).trim())) {
        query += ` AND COALESCE(d.doc_date::date, d.created_at::date) = $${paramIndex}::date`;
        queryParams.push(String(date).trim());
        paramIndex += 1;
    }

    // Creator filter (created_by legacy_id)
    if (created_by !== undefined && created_by !== "" && !isNaN(parseInt(created_by, 10))) {
        query += ` AND d.created_by = $${paramIndex}`;
        queryParams.push(parseInt(created_by, 10));
        paramIndex += 1;
    }

    // Approval status filter (supports single value or pipe-separated list e.g. pending|revision)
    if (approval_status && approval_status !== "all") {
        const statusList = String(approval_status).split("|").map((s) => s.trim()).filter(Boolean);
        if (statusList.length > 1) {
            query += ` AND d.approval_status = ANY($${paramIndex}::text[])`;
            queryParams.push(statusList);
        } else if (statusList.length === 1) {
            query += ` AND d.approval_status = $${paramIndex}`;
            queryParams.push(statusList[0]);
        }
        paramIndex += 1;
    }

    // Sorting: เรียงตามปักหมุดและวันที่อัปโหลด/เผยแพร่ล่าสุด (หน้า circular.php / vayupak_only สาธารณะ ไม่มีการปักหมุด)
    const effectiveDateExpr = "COALESCE((d.publish_start AT TIME ZONE 'Asia/Bangkok')::date, (d.created_at AT TIME ZONE 'Asia/Bangkok')::date, CASE WHEN d.doc_date <= (CURRENT_DATE + INTERVAL '1 year') THEN d.doc_date ELSE NULL END, CASE WHEN d.date_file <= (CURRENT_DATE + INTERVAL '1 year') THEN d.date_file ELSE NULL END)";
    const effectivePinExpr = `(d.is_pinned AND (COALESCE((SELECT value::int FROM system_settings WHERE key = 'pin_duration_days' LIMIT 1), 30) <= 0 OR COALESCE(d.pinned_at, d.updated_at, d.created_at) >= CURRENT_TIMESTAMP - make_interval(days => COALESCE((SELECT value::int FROM system_settings WHERE key = 'pin_duration_days' LIMIT 1), 30))))`;
    const pinPrefix = (vayupak_only === true && !viewer) ? "" : `${effectivePinExpr} DESC, `;
    let orderClause = `ORDER BY ${pinPrefix}${effectiveDateExpr} DESC NULLS LAST, d.id DESC`;
    if (sort === "date-asc") {
        orderClause = `ORDER BY ${pinPrefix}${effectiveDateExpr} ASC NULLS FIRST, d.id ASC`;
    } else if (sort === "views-desc") {
        orderClause = `ORDER BY ${pinPrefix}d.hit DESC NULLS LAST, d.id DESC`;
    } else if (sort === "downloads-desc") {
        orderClause = `ORDER BY ${pinPrefix}d.downloads DESC NULLS LAST, d.id DESC`;
    }
    query += ` ${orderClause}`;

    // Pagination
    query += ` LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
    queryParams.push(limitInt, offsetInt);

    // Count query for pagination + category & channel breakdown
    const ORDER_CATEGORIES_SQL = `ARRAY['ประกาศ/คำสั่ง','มติคณะรัฐมนตรี','ระเบียบ : กระทรวงการคลัง','คำสั่ง/ประกาศ/หนังสือเวียน','คำสั่งมอบหมายและมอบอำนาจ','ระเบียบ : สำนักนายกรัฐมนตรี','ระเบียบและข้อบังคับต่างๆ','ระเบียบ','กฎกระทรวงแบ่งส่วนราชการ พ.ศ.2551','ระเบียบ  : หน่วยงานอื่น','PDPA','กฎหมายไอซีที','รัฐธรรมนูญ พ.ศ.๒๕๕๐']`;
    const TRAINING_CATEGORIES_SQL = `ARRAY['ฝึกอบรม/สัมมนา','หลักสูตรฝึกอบรมทั่วไป','ฝึกอบรมด้าน ICT','ปาฐกถาผู้บริหารระดับสูง']`;
    const vayupakTotalCond = vayupak_only === true
        ? "d.publish_vayupak = TRUE"
        : (vayupak_only === false ? "d.publish_vayupak = FALSE" : "TRUE");
    let countQuery = `
        SELECT
            COUNT(*) FILTER (WHERE ${vayupakTotalCond}) AS total,
            COUNT(*) FILTER (WHERE ${vayupakTotalCond} AND c.name = ANY(${ORDER_CATEGORIES_SQL})) AS orders_count,
            COUNT(*) FILTER (WHERE ${vayupakTotalCond} AND c.name = ANY(${TRAINING_CATEGORIES_SQL})) AS trainings_count,
            COUNT(*) AS vayupak_all,
            COUNT(*) FILTER (WHERE d.publish_vayupak = TRUE) AS vayupak_on,
            COUNT(*) FILTER (WHERE d.publish_vayupak = FALSE) AS vayupak_off
        FROM documents d
        LEFT JOIN categories c ON d.category_id = c.id
        LEFT JOIN departments dep ON d.department_id = dep.id
        LEFT JOIN users u ON d.created_by = u.legacy_id
        WHERE d.deleted_at IS NULL
    `;
    const countParams = [];
    let countParamIndex = 1;

    // Visibility enforcement (count)
    const visCount = appendVisibilityClause(countParams, countParamIndex);
    countQuery += visCount.sql;
    countParamIndex = visCount.nextIdx;

    // Published filter (count)
    if (published === true) {
        countQuery += ` AND ${LIVE_SQL}`;
    } else if (published === "scheduled") {
        countQuery += ` AND d.publish_start IS NOT NULL AND d.publish_start > CURRENT_TIMESTAMP AND ((d.is_published = TRUE AND COALESCE(d.approval_status, 'approved') = 'approved') OR d.approval_status = 'pending')`;
    } else if (published === false) {
        countQuery += ` AND NOT ${LIVE_SQL}`;
    }

    // (vayupak_only filter is applied via FILTER clauses above so vayupak_all / vayupak_on / vayupak_off always reflect exact real counts)

    if (search && search.trim() !== "") {
        countQuery += ` AND (d.title ILIKE $${countParamIndex} OR COALESCE(d.doc_no, '') ILIKE $${countParamIndex + 1} OR COALESCE(d.number_new, '') ILIKE $${countParamIndex + 2} OR COALESCE(d.number_file, '') ILIKE $${countParamIndex + 2} OR d.filename ILIKE $${countParamIndex + 2} OR COALESCE(dep.name, '') ILIKE $${countParamIndex + 3})`;
        const searchTerm = `%${search.trim()}%`;
        countParams.push(searchTerm, searchTerm, searchTerm, searchTerm);
        countParamIndex += 4;
    }

    if (category && category !== "all") {
        const categoryList = String(category).split("|").map((s) => s.trim()).filter(Boolean);
        if (categoryList.length > 1) {
            countQuery += ` AND c.name = ANY($${countParamIndex}::text[])`;
            countParams.push(categoryList);
        } else {
            countQuery += ` AND c.name = $${countParamIndex}`;
            countParams.push(categoryList[0] || category);
        }
        countParamIndex += 1;
    }

    if (department && department !== "all") {
        if (department === "__UNSPECIFIED__" || department === "__OTHERS__") {
            countQuery += ` AND (d.department_id IS NULL OR dep.id IS NULL OR dep.publish = FALSE OR TRIM(COALESCE(dep.name, '')) = '')`;
        } else if (department === "__SMALL_OTHERS__") {
            countQuery += ` AND dep.publish = TRUE AND dep.id IN (
                SELECT d2.department_id
                FROM documents d2
                WHERE d2.deleted_at IS NULL
                  AND d2.is_published = TRUE
                  AND COALESCE(d2.approval_status, 'approved') = 'approved'
                  AND (d2.publish_start IS NULL OR d2.publish_start <= CURRENT_TIMESTAMP)
                  AND d2.department_id IS NOT NULL
                GROUP BY d2.department_id
                HAVING COUNT(*) <= 5
            )`;
        } else {
            const deptList = String(department).split("|").map((s) => s.trim()).filter(Boolean);
            if (deptList.length > 1) {
                countQuery += ` AND dep.publish = TRUE AND TRIM(dep.name) = ANY($${countParamIndex}::text[])`;
                countParams.push(deptList);
            } else {
                countQuery += ` AND dep.publish = TRUE AND TRIM(dep.name) = $${countParamIndex}`;
                countParams.push(deptList[0] || String(department).trim());
            }
            countParamIndex += 1;
        }
    }

    if (uploader_department && uploader_department !== "all") {
        const uDeptList = String(uploader_department).split("|").map((s) => s.trim()).filter(Boolean);
        if (uDeptList.length > 1) {
            countQuery += ` AND TRIM(COALESCE(u.department, '')) = ANY($${countParamIndex}::text[])`;
            countParams.push(uDeptList);
        } else {
            countQuery += ` AND TRIM(COALESCE(u.department, '')) = $${countParamIndex}`;
            countParams.push(uDeptList[0] || String(uploader_department).trim());
        }
        countParamIndex += 1;
    }

    if (urgency && urgency !== "all") {
        countQuery += ` AND d.urgency = $${countParamIndex}`;
        countParams.push(urgency);
        countParamIndex += 1;
    }

    if (date && /^\d{4}-\d{2}-\d{2}$/.test(String(date).trim())) {
        countQuery += ` AND COALESCE(d.doc_date::date, d.created_at::date) = $${countParamIndex}::date`;
        countParams.push(String(date).trim());
        countParamIndex += 1;
    }

    if (created_by !== undefined && created_by !== "" && !isNaN(parseInt(created_by, 10))) {
        countQuery += ` AND d.created_by = $${countParamIndex}`;
        countParams.push(parseInt(created_by, 10));
        countParamIndex += 1;
    }

    if (approval_status && approval_status !== "all") {
        const statusList = String(approval_status).split("|").map((s) => s.trim()).filter(Boolean);
        if (statusList.length > 1) {
            countQuery += ` AND d.approval_status = ANY($${countParamIndex}::text[])`;
            countParams.push(statusList);
        } else if (statusList.length === 1) {
            countQuery += ` AND d.approval_status = $${countParamIndex}`;
            countParams.push(statusList[0]);
        }
        countParamIndex += 1;
    }

    try {
        const [dataResult, countResult] = await Promise.all([
            pool.query(query, queryParams),
            pool.query(countQuery, countParams)
        ]);

        const totalItems = parseInt(countResult.rows[0].total, 10);
        const ordersCount = parseInt(countResult.rows[0].orders_count || 0, 10);
        const trainingsCount = parseInt(countResult.rows[0].trainings_count || 0, 10);
        const generalCount = Math.max(0, totalItems - ordersCount - trainingsCount);
        const vayupakAllCount = parseInt(countResult.rows[0].vayupak_all || 0, 10);
        const vayupakOnCount = parseInt(countResult.rows[0].vayupak_on || 0, 10);
        const vayupakOffCount = parseInt(countResult.rows[0].vayupak_off || 0, 10);
        const totalPages = Math.ceil(totalItems / limitInt) || 1;

        return {
            data: dataResult.rows,
            stats: {
                orders: ordersCount,
                trainings: trainingsCount,
                general: generalCount,
                vayupak_all: vayupakAllCount,
                vayupak_on: vayupakOnCount,
                vayupak_off: vayupakOffCount
            },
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
            d.sub_category,
            CASE WHEN dep.publish = TRUE AND TRIM(COALESCE(dep.name, '')) != '' THEN TRIM(dep.name) ELSE NULL END AS department,
            d.department_id,
            u.name AS uploader_name,
            u.department AS uploader_department,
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
            (d.is_pinned AND (
                COALESCE((SELECT value::int FROM system_settings WHERE key = 'pin_duration_days' LIMIT 1), 30) <= 0
                OR COALESCE(d.pinned_at, d.updated_at, d.created_at) >= CURRENT_TIMESTAMP - make_interval(days => COALESCE((SELECT value::int FROM system_settings WHERE key = 'pin_duration_days' LIMIT 1), 30))
            )) AS is_pinned,
            d.publish_vayupak,
            d.director_note,
            d.approval_status,
            d.source,
            d.number_new,
            d.created_at,
            d.updated_at,
            d.deleted_at,
            d.deleted_by
        FROM documents d
        LEFT JOIN categories c ON d.category_id = c.id
        LEFT JOIN departments dep ON d.department_id = dep.id
        LEFT JOIN users u ON d.created_by = u.legacy_id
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

async function updateById(id, fields = {}) {
    const allowed = [];
    const values = [];
    let idx = 1;

    const mapField = (col, val) => {
        allowed.push(`${col} = $${idx}`);
        values.push(val);
        idx++;
    };

    if (fields.title !== undefined) mapField("title", cleanStr(fields.title));
    if (fields.doc_no !== undefined) mapField("doc_no", cleanStr(fields.doc_no));
    if (fields.description !== undefined) mapField("description", cleanStr(fields.description));
    if (fields.note !== undefined) mapField("note", cleanStr(fields.note) || null);
    if (fields.director_note !== undefined) mapField("director_note", cleanStr(fields.director_note) || null);
    if (fields.approval_status !== undefined) mapField("approval_status", cleanStr(fields.approval_status) || null);
    if (fields.urgency !== undefined) mapField("urgency", fields.urgency);
    if (fields.doc_type !== undefined) mapField("doc_type", fields.doc_type);
    if (fields.link_url !== undefined) mapField("link_url", fields.link_url);
    if (fields.period !== undefined) mapField("period", fields.period || null);
    if (fields.date_th !== undefined) mapField("date_th", fields.date_th || null);
    if (fields.doc_date !== undefined) {
        const cleanDocDate = (fields.doc_date && /^\d{4}-\d{2}-\d{2}$/.test(String(fields.doc_date).trim()))
            ? String(fields.doc_date).trim()
            : null;
        mapField("doc_date", cleanDocDate);
        mapField("date_file", cleanDocDate);
    }
    if (fields.is_published !== undefined) mapField("is_published", Boolean(fields.is_published));
    if (fields.is_pinned !== undefined) {
        mapField("is_pinned", Boolean(fields.is_pinned));
        if (Boolean(fields.is_pinned)) {
            setClauses.push("pinned_at = CURRENT_TIMESTAMP");
        }
    }
    if (fields.publish_vayupak !== undefined) mapField("publish_vayupak", Boolean(fields.publish_vayupak));
    if (fields.publish_start !== undefined) {
        mapField("publish_start", normalizePublishStart(fields.publish_start));
    }
    if (fields.sub_category !== undefined) mapField("sub_category", fields.sub_category || null);
    if (fields.filename !== undefined) mapField("filename", fields.filename || null);
    if (fields.file_path !== undefined) mapField("file_path", fields.file_path || null);
    if (fields.ext !== undefined) mapField("ext", fields.ext || null);
    if (fields.size !== undefined) mapField("size", fields.size);
    if (fields.updated_by !== undefined) mapField("updated_by", fields.updated_by);

    const effectiveCategoryName = (fields.sub_category && String(fields.sub_category).trim())
        ? String(fields.sub_category).trim()
        : (fields.category !== undefined && fields.category !== null ? String(fields.category).trim() : null);
    if (effectiveCategoryName) {
        let catRes = await pool.query("SELECT id FROM categories WHERE name = $1 ORDER BY publish DESC, id ASC LIMIT 1", [effectiveCategoryName]);
        if (catRes.rows.length === 0 && fields.category && fields.category !== effectiveCategoryName) {
            catRes = await pool.query("SELECT id FROM categories WHERE name = $1 ORDER BY publish DESC, id ASC LIMIT 1", [String(fields.category).trim()]);
        }
        if (catRes.rows.length > 0) {
            mapField("category_id", catRes.rows[0].id);
        }
    }

    if (fields.department !== undefined && fields.department !== null) {
        const matchedDep = await departmentModel.findMatchingDepartment(fields.department);
        if (matchedDep) {
            mapField("department_id", matchedDep.id);
        }
    }

    if (allowed.length === 0) {
        return findById(id);
    }

    allowed.push("updated_at = CURRENT_TIMESTAMP");
    values.push(id);

    const query = `
        UPDATE documents
        SET ${allowed.join(", ")}
        WHERE id = $${idx} AND deleted_at IS NULL
        RETURNING id
    `;

    const res = await pool.query(query, values);
    if (res.rows.length === 0) return null;
    return findById(id);
}

async function softDeleteById(id, deletedBy = null) {
    const res = await pool.query(
        `UPDATE documents
         SET deleted_at = CURRENT_TIMESTAMP, deleted_by = $2
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id`,
        [id, deletedBy]
    );
    return res.rows.length > 0;
}

async function createDoc(fields = {}) {
    let categoryId = null;
    const targetCatName = (fields.sub_category && String(fields.sub_category).trim())
        ? String(fields.sub_category).trim()
        : (fields.category ? String(fields.category).trim() : null);
    if (targetCatName) {
        let catRes = await pool.query("SELECT id FROM categories WHERE name = $1 ORDER BY publish DESC, id ASC LIMIT 1", [targetCatName]);
        if (catRes.rows.length === 0 && fields.category && fields.category !== targetCatName) {
            catRes = await pool.query("SELECT id FROM categories WHERE name = $1 ORDER BY publish DESC, id ASC LIMIT 1", [String(fields.category).trim()]);
        }
        if (catRes.rows.length > 0) categoryId = catRes.rows[0].id;
    }

    let departmentId = null;
    if (fields.department) {
        const matchedDep = await departmentModel.findMatchingDepartment(fields.department);
        if (matchedDep) departmentId = matchedDep.id;
    }

    const cleanDocDate = (fields.doc_date && /^\d{4}-\d{2}-\d{2}$/.test(String(fields.doc_date).trim()))
        ? String(fields.doc_date).trim()
        : null;
    const cleanPublishStart = normalizePublishStart(fields.publish_start) || null;

    const res = await pool.query(
        `INSERT INTO documents (
            doc_no, number_file, title, description, text, note, approval_status,
            category_id, sub_category, department_id, urgency, doc_type, link_url,
            period, date_th, doc_date, date_file, filename, file_path, ext, size,
            is_published, publish, is_pinned, pin, publish_start, publish_vayupak,
            created_by, created_at, updated_at
        ) VALUES (
            $1, $1, $2, $3, $3, $4, $5,
            $6, $7, $8, $9, $10, $11,
            $12, $13, $14::date, $14::date, $15, $16, $17, $18,
            $19, $19, $20, $20, $21::timestamptz, $22,
            $23, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
        )
        RETURNING id`,
        [
            cleanStr(fields.doc_no) || null,
            cleanStr(fields.title) || "",
            cleanStr(fields.description) || null,
            cleanStr(fields.note) || null,
            cleanStr(fields.approval_status) || null,
            categoryId,
            cleanStr(fields.sub_category) || null,
            departmentId,
            cleanStr(fields.urgency) || "ปกติ",
            cleanStr(fields.doc_type) || "file",
            cleanStr(fields.link_url) || null,
            cleanStr(fields.period) || null,
            cleanStr(fields.date_th) || null,
            cleanDocDate,
            cleanStr(fields.filename) || null,
            cleanStr(fields.file_path) || null,
            cleanStr(fields.ext) || null,
            fields.size != null ? Number(fields.size) : null,
            fields.is_published !== undefined ? Boolean(fields.is_published) : true,
            Boolean(fields.is_pinned),
            cleanPublishStart,
            Boolean(fields.publish_vayupak),
            fields.created_by || null
        ]
    );

    if (res.rows.length === 0) return null;
    return findById(res.rows[0].id);
}

async function findByIdIncludingTrash(id) {
    const query = `
        SELECT
            d.id, d.legacy_id, d.doc_no, d.title, d.description, d.note, d.text,
            d.number_file, d.publish, d.date_file, d.pin, d.created_by,
            c.name AS category, dep.name AS department,
            u.name AS uploader_name,
            u.department AS uploader_department,
            d.urgency, d.doc_type, d.link_url, d.period, d.date_th, d.doc_date,
            d.filename, d.ext, d.size, d.file_path, d.is_published, d.is_pinned,
            d.created_at, d.updated_at, d.deleted_at, d.deleted_by
        FROM documents d
        LEFT JOIN categories c ON d.category_id = c.id
        LEFT JOIN departments dep ON d.department_id = dep.id
        LEFT JOIN users u ON d.created_by = u.legacy_id
        WHERE d.id = $1
        LIMIT 1
    `;
    const result = await pool.query(query, [id]);
    return result.rows[0] || null;
}

async function findTrash({ isSuperAdmin = false, department = null, legacyId = null } = {}) {
    const params = [];
    let scopeWhere = "";
    if (!isSuperAdmin) {
        const conds = [];
        if (department && String(department).trim()) {
            params.push(String(department).trim());
            conds.push(`TRIM(COALESCE(u.department, '')) = $${params.length}`);
        }
        if (legacyId != null) {
            params.push(Number(legacyId));
            conds.push(`d.created_by = $${params.length}`);
        }
        if (conds.length > 0) {
            scopeWhere = `AND (${conds.join(" OR ")})`;
        } else {
            return [];
        }
    }

    const query = `
        SELECT
            d.id, d.doc_no, d.number_file, d.title, d.doc_type, d.link_url,
            c.name AS category, dep.name AS department,
            u.name AS uploader_name,
            u.department AS uploader_department,
            du.name AS deleted_by_name, du.role AS deleted_by_role,
            d.created_by, d.deleted_by, d.deleted_at, d.date_th, d.doc_date,
            d.filename, d.ext, d.size, d.is_published, d.is_pinned
        FROM documents d
        LEFT JOIN categories c ON d.category_id = c.id
        LEFT JOIN departments dep ON d.department_id = dep.id
        LEFT JOIN users u ON d.created_by = u.legacy_id
        LEFT JOIN users du ON d.deleted_by = du.legacy_id
        WHERE d.deleted_at IS NOT NULL
        ${scopeWhere}
        ORDER BY d.deleted_at DESC, d.id DESC
        LIMIT 200
    `;
    const result = await pool.query(query, params);
    return result.rows;
}

async function restoreById(id) {
    const query = `
        UPDATE documents
        SET deleted_at = NULL, deleted_by = NULL, updated_at = CURRENT_TIMESTAMP
        WHERE id = $1 AND deleted_at IS NOT NULL
        RETURNING id
    `;
    const result = await pool.query(query, [id]);
    return result.rowCount > 0;
}

async function permanentDeleteById(id) {
    const query = `
        DELETE FROM documents
        WHERE id = $1 AND deleted_at IS NOT NULL
        RETURNING id, file_path
    `;
    const result = await pool.query(query, [id]);
    return result.rows[0] || null;
}

module.exports = {
    findAll,
    findById,
    findByIdIncludingTrash,
    findTrash,
    incrementViews,
    incrementDownloads,
    createDoc,
    updateById,
    softDeleteById,
    restoreById,
    permanentDeleteById
};