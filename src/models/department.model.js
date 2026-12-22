'use strict';

const pool = require("../config/database");

/**
 * Department Model — Database Access Layer
 */

/**
 * ดึงรายการหน่วยงานทั้งหมด
 * @returns {Object[]}
 */
async function findAll(includeAll = false, vayupakOnly = false, category = "all") {
    const vayupakCond = vayupakOnly ? "AND d.publish_vayupak = TRUE" : "";
    const params = [];
    let catJoin = "";
    let catCond = "";
    if (!includeAll && category && category !== "all") {
        const catList = String(category).split("|").map(s => s.trim()).filter(Boolean);
        catJoin = "LEFT JOIN categories c ON d.category_id = c.id";
        if (catList.length > 1) {
            params.push(catList);
            catCond = `AND TRIM(c.name) = ANY($1::text[])`;
        } else {
            params.push(catList[0] || String(category).trim());
            catCond = `AND TRIM(c.name) = $1`;
        }
    }
    const query = includeAll
        ? `
        SELECT
            dep.id,
            dep.legacy_id,
            dep.name,
            dep.publish,
            dep.created_at,
            dep.updated_at,
            COUNT(d.id)::int AS doc_count
        FROM departments dep
        LEFT JOIN documents d
            ON d.department_id = dep.id
            AND d.deleted_at IS NULL
        GROUP BY dep.id
        ORDER BY dep.publish DESC, doc_count DESC, dep.name ASC
        `
        : `
        SELECT
            dep.id,
            dep.legacy_id,
            TRIM(dep.name) AS name,
            dep.publish,
            dep.created_at,
            dep.updated_at,
            COUNT(d.id)::int AS doc_count
        FROM departments dep
        LEFT JOIN documents d
            ON d.department_id = dep.id
            AND d.deleted_at IS NULL
            AND d.is_published = TRUE
            AND COALESCE(d.approval_status, 'approved') = 'approved'
            AND (d.publish_start IS NULL OR d.publish_start <= CURRENT_TIMESTAMP)
            ${vayupakCond}
            ${catCond ? `AND d.category_id IN (SELECT c.id FROM categories c WHERE ${catCond.replace(/^AND /, '')})` : ""}
        WHERE dep.publish = TRUE AND TRIM(COALESCE(dep.name, '')) != ''
        GROUP BY dep.id
        ORDER BY doc_count DESC, TRIM(dep.name) ASC
        `;

    try {
        const result = await pool.query(query, params);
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

/**
 * ทำความสะอาดชื่อหน่วยงานเพื่อเทียบซ้ำ (ตัดช่องว่าง จุด ขีด ทับ และแปลงเป็นตัวพิมพ์เล็ก)
 */
function normalizeDeptKey(str) {
    return String(str || "")
        .normalize("NFC")
        .replace(/[\s.\-_/\\()[\]'"\u200B-\u200D\uFEFF]+/g, "")
        .toLowerCase();
}

/**
 * กลุ่มชื่อเต็มและอักษรย่อหน่วยงานราชการไทย (ใช้ป้องกันการเพิ่มหน่วยงานซ้ำด้วยอักษรย่อหรือชื่อย่อ)
 */
const THAI_DEPT_ALIAS_GROUPS = [
    ["สำนักงานปลัดกระทรวงการคลัง", "สป.กค.", "สป. กค."],
    ["กระทรวงการคลัง", "กค.", "กค"],
    ["กองคลัง สำนักงานปลัดกระทรวงการคลัง", "กองคลัง สป.กค.", "กองคลัง สป. กค."],
    ["สำนักบริหารทรัพยากรบุคคล", "สบร.", "สบท.", "สำนักบริหารทรัพยากรบุคคล สำนักงานปลัดกระทรวงการคลัง", "สำนักบริหารทรัพยากรบุคคล สป.กค."],
    ["สำนักบริหารกลาง", "สบค.", "บริหารกลาง", "สำนักบริหารกลาง สป.กค."],
    ["ศูนย์เทคโนโลยีสารสนเทศและการสื่อสาร สป.กค.", "ศูนย์เทคโนโลยีสารสนเทศและการสื่อสาร", "ศูนย์เทคโนโลยีสารสนเทศ", "ศทส.", "ศทส. สป.กค."],
    ["สำนักงานเศรษฐกิจการคลัง", "สศค."],
    ["สำนักงานบริหารหนี้สาธารณะ", "สบน."],
    ["สำนักงานคณะกรรมการนโยบายรัฐวิสาหกิจ", "สคร."],
    ["กรมบัญชีกลาง", "บก."],
    ["กรมธนารักษ์", "ธน."],
    ["กรมสรรพากร", "สภ."],
    ["กรมสรรพสามิต", "สพ."],
    ["กรมศุลกากร", "ศก."],
    ["สำนักงาน ก.พ.", "สำนักงาน ก.พ", "ก.พ."],
    ["สำนักงาน ก.พ.ร.", "สำนักงาน ก.พ.ร", "ก.พ.ร."],
    ["สำนักงาน ป.ป.ช.", "สำนักงาน ป.ป.ช", "ป.ป.ช.", "สำนักงานคณะกรรมการป้องกันและปราบปรามการทุจริตแห่งชาติ"],
    ["สำนักงานการตรวจเงินแผ่นดิน", "สตง.", "สำนักงาน สตง."],
    ["สำนักเลขาธิการคณะรัฐมนตรี", "สำนักงานเลขาธิการคณะรัฐมนตรี", "สลค."],
    ["สำนักงานปลัดสำนักนายกรัฐมนตรี", "สปน."],
    ["สำนักงบประมาณ", "สงป."],
    ["สำนักนายกรัฐมนตรี", "นร."],
    ["สำนักงานคณะกรรมการคุ้มครองผู้บริโภค", "สคบ."],
    ["สำนักงานป้องกันและปราบปรามการฟอกเงิน", "สำนักงาน ปปง.", "ปปง."],
    ["สำนักงานคณะกรรมการการเลือกตั้ง", "กกต.", "สำนักงาน กกต."],
    ["สำนักงาน กสทช.", "กสทช."],
    ["กรุงเทพมหานคร", "กทม."],
    ["กระทรวงศึกษาธิการ", "ศธ."],
    ["กระทรวงสาธารณสุข", "สธ."],
    ["กระทรวงมหาดไทย", "มท."],
    ["กระทรวงวัฒนธรรม", "วธ."],
    ["กระทรวงการพัฒนาสังคมและความมั่นคงของมนุษย์", "พม."],
    ["กระทรวงการต่างประเทศ", "กต."],
    ["กระทรวงคมนาคม", "คค."],
    ["กระทรวงพาณิชย์", "พณ."],
    ["กระทรวงเกษตรและสหกรณ์", "กษ."],
    ["กระทรวงพลังงาน", "พน."],
    ["กระทรวงอุตสาหกรรม", "อก."],
    ["กระทรวงยุติธรรม", "ยธ."],
    ["กระทรวงแรงงาน", "รง."],
    ["กระทรวงทรัพยากรธรรมชาติและสิ่งแวดล้อม", "ทส."],
    ["กระทรวงดิจิทัลเพื่อเศรษฐกิจและสังคม", "ดศ.", "ดีอี", "กระทรวงดีอี"],
    ["กระทรวงการอุดมศึกษา วิทยาศาสตร์ วิจัยและนวัตกรรม", "อว."],
    ["กระทรวงกลาโหม", "กห."],
    ["ส่วนตรวจสอบภายในระดับกระทรวง", "สตก.", "สำนักตรวจสอบภายใน"]
];

const ALIAS_KEY_TO_GROUP = new Map();
THAI_DEPT_ALIAS_GROUPS.forEach((group, idx) => {
    group.forEach((alias) => {
        const key = normalizeDeptKey(alias);
        if (key) ALIAS_KEY_TO_GROUP.set(key, idx);
    });
});

function expandCommonAbbrKey(str) {
    let s = String(str || "").trim();
    s = s.replace(/สป\.?\s*กค\.?/g, "สำนักงานปลัดกระทรวงการคลัง");
    s = s.replace(/ศทส\.?/g, "ศูนย์เทคโนโลยีสารสนเทศและการสื่อสาร");
    return normalizeDeptKey(s);
}

async function findMatchingDepartment(rawName) {
    const cleanName = String(rawName || "").trim().replace(/\s+/g, " ");
    const normInput = normalizeDeptKey(cleanName);
    const expandedInput = expandCommonAbbrKey(cleanName);
    const inputGroup = ALIAS_KEY_TO_GROUP.has(normInput)
        ? ALIAS_KEY_TO_GROUP.get(normInput)
        : (ALIAS_KEY_TO_GROUP.has(expandedInput) ? ALIAS_KEY_TO_GROUP.get(expandedInput) : undefined);

    const allRes = await pool.query(`
        SELECT
            dep.id,
            dep.legacy_id,
            dep.name,
            dep.publish,
            dep.created_at,
            dep.updated_at,
            COUNT(d.id)::int AS doc_count
        FROM departments dep
        LEFT JOIN documents d ON d.department_id = dep.id AND d.deleted_at IS NULL
        GROUP BY dep.id
        ORDER BY dep.publish DESC, doc_count DESC, LENGTH(TRIM(dep.name)) DESC, dep.id ASC
    `);
    const rows = allRes.rows;

    // Pass 1: Alias / Abbreviation group match ก่อน (เรียงตาม doc_count และชื่อเต็มยาวสุด เพื่อดึงชื่อเต็มหลักแทนอักษรย่อเก่า)
    if (inputGroup !== undefined) {
        const aliasMatch = rows.find((r) => {
            const rNorm = normalizeDeptKey(r.name);
            const rExp = expandCommonAbbrKey(r.name);
            return ALIAS_KEY_TO_GROUP.get(rNorm) === inputGroup || ALIAS_KEY_TO_GROUP.get(rExp) === inputGroup;
        });
        if (aliasMatch) return aliasMatch;
    }

    // Pass 2: Exact normalized match (ตัดช่องว่าง/จุด/ตัวพิมพ์ใหญ่-เล็ก)
    const exactMatch = rows.find((r) => {
        const rNorm = normalizeDeptKey(r.name);
        return rNorm === normInput || (expandedInput && expandCommonAbbrKey(r.name) === expandedInput);
    });
    if (exactMatch) return exactMatch;

    return null;
}

async function createDepartment({ name, publish = true }) {
    const cleanName = String(name || "").trim().replace(/\s+/g, " ");
    const matched = await findMatchingDepartment(cleanName);
    if (matched) {
        if (!matched.publish && Boolean(publish)) {
            const reactivated = await pool.query(
                `UPDATE departments SET publish = TRUE, updated_at = CURRENT_TIMESTAMP
                 WHERE id = $1
                 RETURNING id, legacy_id, name, publish, created_at, updated_at`,
                [matched.id]
            );
            return { ...reactivated.rows[0], doc_count: matched.doc_count || 0, existed: true, matched_from: cleanName };
        }
        return { ...matched, existed: true, matched_from: cleanName };
    }

    const res = await pool.query(
        `INSERT INTO departments (name, publish, created_at, updated_at)
         VALUES ($1, $2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
         RETURNING id, legacy_id, name, publish, created_at, updated_at`,
        [cleanName, Boolean(publish)]
    );
    return { ...res.rows[0], doc_count: 0, existed: false };
}

async function updateDepartment(id, { name, publish }) {
    const fields = [];
    const values = [];
    let idx = 1;
    if (name !== undefined) {
        const cleanName = String(name).trim().replace(/\s+/g, " ");
        const matched = await findMatchingDepartment(cleanName);
        if (matched && Number(matched.id) !== Number(id)) {
            const err = new Error(`ชื่อหน่วยงาน "${cleanName}" ซ้ำหรือตรงกับหน่วยงาน "${matched.name}" ที่มีอยู่ในระบบแล้ว`);
            err.statusCode = 409;
            throw err;
        }
        fields.push(`name = $${idx++}`);
        values.push(cleanName);
    }
    if (publish !== undefined) {
        fields.push(`publish = $${idx++}`);
        values.push(Boolean(publish));
    }
    if (fields.length === 0) return findById(id);
    fields.push("updated_at = CURRENT_TIMESTAMP");
    values.push(id);
    const res = await pool.query(
        `UPDATE departments SET ${fields.join(", ")} WHERE id = $${idx}
         RETURNING id, legacy_id, name, publish, created_at, updated_at`,
        values
    );
    return res.rows[0] || null;
}

async function deleteDepartment(id) {
    await pool.query("UPDATE documents SET department_id = NULL WHERE department_id = $1", [id]);
    const res = await pool.query("DELETE FROM departments WHERE id = $1 RETURNING id", [id]);
    return res.rows.length > 0;
}

async function countPublishedOthers(vayupakOnly = false, category = "all") {
    const vayupakCond = vayupakOnly ? "AND d.publish_vayupak = TRUE" : "";
    const params = [];
    let catCond = "";
    if (category && category !== "all") {
        const catList = String(category).split("|").map(s => s.trim()).filter(Boolean);
        if (catList.length > 1) {
            params.push(catList);
            catCond = `AND d.category_id IN (SELECT c.id FROM categories c WHERE TRIM(c.name) = ANY($1::text[]))`;
        } else {
            params.push(catList[0] || String(category).trim());
            catCond = `AND d.category_id IN (SELECT c.id FROM categories c WHERE TRIM(c.name) = $1)`;
        }
    }
    const result = await pool.query(`
        SELECT COUNT(*)::int AS total
        FROM documents d
        LEFT JOIN departments dep ON d.department_id = dep.id
        WHERE d.deleted_at IS NULL
          AND d.is_published = TRUE
          AND COALESCE(d.approval_status, 'approved') = 'approved'
          AND (d.publish_start IS NULL OR d.publish_start <= CURRENT_TIMESTAMP)
          ${vayupakCond}
          ${catCond}
          AND (d.department_id IS NULL OR dep.id IS NULL OR dep.publish = FALSE OR TRIM(COALESCE(dep.name, '')) = '')
    `, params);
    return result.rows[0]?.total || 0;
}

module.exports = {
    findAll,
    findById,
    findMatchingDepartment,
    countPublishedOthers,
    createDepartment,
    updateDepartment,
    deleteDepartment
};