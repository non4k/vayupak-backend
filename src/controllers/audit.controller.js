'use strict';

const ExcelJS = require("exceljs");
const pool = require("../config/database");
const { verifyToken } = require("./auth.controller");

async function requireSuperAdmin(req, res) {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
    if (!token) {
        res.status(401).json({ success: false, message: "กรุณาเข้าสู่ระบบก่อนดำเนินการ" });
        return null;
    }
    const payload = verifyToken(token);
    if (!payload || !payload.id) {
        res.status(401).json({ success: false, message: "โทเคนไม่ถูกต้องหรือหมดอายุ" });
        return null;
    }
    const uRes = await pool.query("SELECT id, username, name, role FROM users WHERE id = $1 LIMIT 1", [payload.id]);
    const user = uRes.rows[0];
    if (!user || user.role !== "superadmin") {
        res.status(403).json({ success: false, message: "เฉพาะ Super Admin เท่านั้นที่เข้าถึงประวัติความปลอดภัยได้" });
        return null;
    }
    return user;
}

function appendAuditDateFilters(where, params, idx, query) {
    const startDate = String(query.start_date || "").trim();
    const endDate = String(query.end_date || "").trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
        where.push(`(created_at AT TIME ZONE 'Asia/Bangkok')::date >= $${idx}::date`);
        params.push(startDate);
        idx++;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
        where.push(`(created_at AT TIME ZONE 'Asia/Bangkok')::date <= $${idx}::date`);
        params.push(endDate);
        idx++;
    }
    return idx;
}

/**
 * GET /api/audit/login-logs
 */
async function listLoginLogs(req, res) {
    try {
        const user = await requireSuperAdmin(req, res);
        if (!user) return;

        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 20));
        const offset = (page - 1) * limit;
        const search = (req.query.search || "").trim();
        const eventType = (req.query.event_type || "").trim();
        const status = (req.query.status || "").trim();

        const where = [];
        const params = [];
        let idx = 1;

        if (search) {
            where.push(`(COALESCE(username, '') ILIKE $${idx} OR COALESCE(actor_name, '') ILIKE $${idx} OR COALESCE(ip_address, '') ILIKE $${idx} OR COALESCE(reason, '') ILIKE $${idx})`);
            params.push(`%${search}%`);
            idx++;
        }
        if (eventType && eventType !== "all") {
            where.push(`event_type = $${idx}`);
            params.push(eventType);
            idx++;
        }
        if (status && status !== "all") {
            where.push(`status = $${idx}`);
            params.push(status);
            idx++;
        }
        idx = appendAuditDateFilters(where, params, idx, req.query);

        const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
        const countRes = await pool.query(`SELECT COUNT(*)::int AS total FROM login_logs ${whereSql}`, params);
        const total = countRes.rows[0]?.total || 0;

        const dataRes = await pool.query(
            `SELECT id, user_id, username, actor_name, role, portal, event_type, status, reason, ip_address, user_agent, created_at
             FROM login_logs ${whereSql}
             ORDER BY created_at DESC, id DESC
             LIMIT $${idx} OFFSET $${idx + 1}`,
            [...params, limit, offset]
        );

        res.json({
            success: true,
            data: dataRes.rows,
            pagination: {
                current_page: page,
                per_page: limit,
                total_items: total,
                total_pages: Math.max(1, Math.ceil(total / limit))
            }
        });
    } catch (error) {
        console.error("listLoginLogs error:", error.message);
        res.status(500).json({ success: false, message: "ไม่สามารถดึงประวัติการเข้าสู่ระบบได้" });
    }
}

/**
 * GET /api/audit/logs
 */
async function listAuditLogs(req, res) {
    try {
        const user = await requireSuperAdmin(req, res);
        if (!user) return;

        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 20));
        const offset = (page - 1) * limit;
        const search = (req.query.search || "").trim();
        const targetType = (req.query.target_type || "").trim();
        const status = (req.query.status || "").trim();

        const where = [];
        const params = [];
        let idx = 1;

        if (search) {
            where.push(`(COALESCE(username, '') ILIKE $${idx} OR COALESCE(actor_name, '') ILIKE $${idx} OR COALESCE(action, '') ILIKE $${idx} OR COALESCE(target_name, '') ILIKE $${idx} OR COALESCE(ip_address, '') ILIKE $${idx})`);
            params.push(`%${search}%`);
            idx++;
        }
        if (targetType && targetType !== "all") {
            where.push(`target_type = $${idx}`);
            params.push(targetType);
            idx++;
        }
        if (status && status !== "all") {
            where.push(`status = $${idx}`);
            params.push(status);
            idx++;
        }
        idx = appendAuditDateFilters(where, params, idx, req.query);

        const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
        const countRes = await pool.query(`SELECT COUNT(*)::int AS total FROM audit_logs ${whereSql}`, params);
        const total = countRes.rows[0]?.total || 0;

        const dataRes = await pool.query(
            `SELECT id, user_id, username, actor_name, actor_role, action, target_type, target_id, target_name, status, before_data, after_data, ip_address, user_agent, created_at
             FROM audit_logs ${whereSql}
             ORDER BY created_at DESC, id DESC
             LIMIT $${idx} OFFSET $${idx + 1}`,
            [...params, limit, offset]
        );

        res.json({
            success: true,
            data: dataRes.rows,
            pagination: {
                current_page: page,
                per_page: limit,
                total_items: total,
                total_pages: Math.max(1, Math.ceil(total / limit))
            }
        });
    } catch (error) {
        console.error("listAuditLogs error:", error.message);
        res.status(500).json({ success: false, message: "ไม่สามารถดึงประวัติการทำรายการได้" });
    }
}

function formatThaiDateTime(isoStr) {
    if (!isoStr) return "-";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return String(isoStr);
    const months = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    const ss = String(d.getSeconds()).padStart(2, "0");
    return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear() + 543} เวลา ${hh}:${mm}:${ss} น.`;
}

function getRoleThai(role) {
    const map = { superadmin: "ซุปเปอร์แอดมิน", director: "ผู้อำนวยการส่วน", admin: "ผู้ดูแลระบบ / เจ้าหน้าที่", staff: "เจ้าหน้าที่" };
    return map[role] || role || "ผู้ใช้งาน";
}

function getLoginEventThai(ev) {
    const map = {
        login_success: "เข้าสู่ระบบสำเร็จ",
        login_failed: "เข้าสู่ระบบไม่สำเร็จ",
        logout: "ออกจากระบบ",
        pending_approval: "เข้าสู่ระบบครั้งแรก (รออนุมัติ)"
    };
    return map[ev] || ev || "-";
}

function formatJsonLines(obj) {
    if (!obj || typeof obj !== "object" || Object.keys(obj).length === 0) return "-";
    return Object.entries(obj).map(([k, v]) => `${k}: ${v ?? "-"}`).join("\n");
}

/**
 * GET /api/audit/export
 * ส่งออกไฟล์ Excel (.xlsx) แท้ พร้อมจัดรูปแบบตารางราชการ
 */
async function exportAuditExcel(req, res) {
    try {
        const user = await requireSuperAdmin(req, res);
        if (!user) return;

        const type = req.query.type === "actions" ? "actions" : "login";
        const search = (req.query.search || "").trim();
        const status = (req.query.status || "").trim();
        const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.start_date || "").trim())
            ? String(req.query.start_date).trim()
            : "";
        const endDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.end_date || "").trim())
            ? String(req.query.end_date).trim()
            : "";

        const where = [];
        const params = [];
        let idx = 1;

        if (search) {
            if (type === "login") {
                where.push(`(COALESCE(username, '') ILIKE $${idx} OR COALESCE(actor_name, '') ILIKE $${idx} OR COALESCE(ip_address, '') ILIKE $${idx} OR COALESCE(reason, '') ILIKE $${idx})`);
            } else {
                where.push(`(COALESCE(username, '') ILIKE $${idx} OR COALESCE(actor_name, '') ILIKE $${idx} OR COALESCE(action, '') ILIKE $${idx} OR COALESCE(target_name, '') ILIKE $${idx} OR COALESCE(ip_address, '') ILIKE $${idx})`);
            }
            params.push(`%${search}%`);
            idx++;
        }
        if (status && status !== "all") {
            where.push(`status = $${idx}`);
            params.push(status);
            idx++;
        }
        idx = appendAuditDateFilters(where, params, idx, req.query);

        const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
        const sql = type === "login"
            ? `SELECT id, username, actor_name, role, portal, event_type, status, reason, ip_address, created_at FROM login_logs ${whereSql} ORDER BY created_at DESC, id DESC LIMIT 1000`
            : `SELECT id, username, actor_name, actor_role, action, target_name, status, before_data, after_data, ip_address, created_at FROM audit_logs ${whereSql} ORDER BY created_at DESC, id DESC LIMIT 1000`;

        const result = await pool.query(sql, params);
        const rows = result.rows || [];

        const wb = new ExcelJS.Workbook();
        wb.creator = "Vayupak e-Circular System";
        wb.created = new Date();

        const ws = wb.addWorksheet(type === "login" ? "Login History" : "Audit Trail", {
            views: [{ state: "frozen", ySplit: 4 }]
        });

        const isLogin = type === "login";
        const colWidths = isLogin
            ? [8, 28, 22, 22, 26, 40, 18, 14]
            : [8, 28, 22, 22, 24, 30, 32, 32, 18, 14];
        colWidths.forEach((w, i) => {
            ws.getColumn(i + 1).width = w;
        });

        const lastColLetter = isLogin ? "H" : "J";
        const reportTitle = isLogin
            ? "รายงานประวัติการเข้าสู่ระบบ (Login History)"
            : "รายงานประวัติการปฏิบัติงานและความปลอดภัย (Security Audit Trail)";

        ws.mergeCells(`A1:${lastColLetter}1`);
        const titleCell = ws.getCell("A1");
        titleCell.value = reportTitle;
        titleCell.font = { name: "TH SarabunPSK", size: 18, bold: true, color: { argb: "FF0B2C68" } };
        titleCell.alignment = { vertical: "middle", horizontal: "left" };
        ws.getRow(1).height = 28;

        ws.mergeCells(`A2:${lastColLetter}2`);
        const metaCell = ws.getCell("A2");
        const filterSummaryParts = [];
        if (startDate && endDate) {
            filterSummaryParts.push(`ช่วงวันที่: ${startDate === endDate ? startDate : `${startDate} ถึง ${endDate}`}`);
        } else if (startDate) {
            filterSummaryParts.push(`ตั้งแต่วันที่: ${startDate}`);
        } else if (endDate) {
            filterSummaryParts.push(`ถึงวันที่: ${endDate}`);
        } else {
            filterSummaryParts.push("ช่วงเวลา: ทั้งหมด");
        }
        if (status && status !== "all") filterSummaryParts.push(`สถานะ: ${status}`);
        if (search) filterSummaryParts.push(`คำค้นหา: ${search}`);
        metaCell.value = `หน่วยงาน: สำนักงานปลัดกระทรวงการคลัง | ${filterSummaryParts.join(" | ")} | วันที่ออกรายงาน: ${formatThaiDateTime(new Date().toISOString())} | จำนวนทั้งหมด: ${rows.length} รายการ`;
        metaCell.font = { name: "TH SarabunPSK", size: 13, color: { argb: "FF475569" } };
        metaCell.alignment = { vertical: "middle", horizontal: "left" };
        ws.getRow(2).height = 20;

        ws.getRow(3).height = 8;

        const headers = isLogin
            ? ["ลำดับ", "วัน-เวลา", "ผู้ใช้งาน", "บทบาท", "กิจกรรม", "รายละเอียด / หมายเหตุ", "IP Address", "สถานะ"]
            : ["ลำดับ", "วัน-เวลา", "ผู้ดำเนินการ", "บทบาท", "กิจกรรม", "เป้าหมาย", "ข้อมูลก่อนแก้ไข", "ข้อมูลหลังแก้ไข", "IP Address", "สถานะ"];

        const headerRow = ws.getRow(4);
        headerRow.values = headers;
        headerRow.height = 26;
        headerRow.eachCell((cell) => {
            cell.font = { name: "TH SarabunPSK", size: 14, bold: true, color: { argb: "FFFFFFFF" } };
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0B2C68" } };
            cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
            cell.border = {
                top: { style: "thin", color: { argb: "FFCBD5E1" } },
                left: { style: "thin", color: { argb: "FFCBD5E1" } },
                bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
                right: { style: "thin", color: { argb: "FFCBD5E1" } }
            };
        });

        rows.forEach((l, idx) => {
            const st = l.status || "success";
            const stText = st === "success" ? "สำเร็จ" : st === "pending" ? "รออนุมัติ" : "ไม่สำเร็จ";
            const rowValues = isLogin
                ? [
                    idx + 1,
                    formatThaiDateTime(l.created_at),
                    l.username || l.actor_name || "-",
                    getRoleThai(l.role),
                    getLoginEventThai(l.event_type),
                    l.reason || (l.portal ? `Portal: ${l.portal}` : "-"),
                    l.ip_address || "-",
                    stText
                ]
                : [
                    idx + 1,
                    formatThaiDateTime(l.created_at),
                    l.username || l.actor_name || "-",
                    getRoleThai(l.actor_role),
                    l.action || "-",
                    l.target_name || "-",
                    formatJsonLines(l.before_data),
                    formatJsonLines(l.after_data),
                    l.ip_address || "-",
                    stText
                ];

            const row = ws.addRow(rowValues);
            const rowBg = idx % 2 === 0 ? "FFFFFFFF" : "FFF8FAFC";
            row.eachCell((cell, colNumber) => {
                cell.font = { name: "TH SarabunPSK", size: 13, color: { argb: "FF0F172A" } };
                cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: rowBg } };
                cell.alignment = {
                    vertical: "top",
                    horizontal: (colNumber === 1 || colNumber === headers.length || colNumber === headers.length - 1) ? "center" : "left",
                    wrapText: true
                };
                cell.border = {
                    top: { style: "thin", color: { argb: "FFCBD5E1" } },
                    left: { style: "thin", color: { argb: "FFCBD5E1" } },
                    bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
                    right: { style: "thin", color: { argb: "FFCBD5E1" } }
                };
            });

            const statusCell = row.getCell(headers.length);
            statusCell.fill = {
                type: "pattern",
                pattern: "solid",
                fgColor: { argb: st === "success" ? "FFDCFCE7" : st === "pending" ? "FFFEF3C7" : "FFFEE2E2" }
            };
            statusCell.font = {
                name: "TH SarabunPSK",
                size: 13,
                bold: true,
                color: { argb: st === "success" ? "FF166534" : st === "pending" ? "FF92400E" : "FF991B1B" }
            };
        });

        const rangeTag = startDate && endDate
            ? (startDate === endDate ? startDate : `${startDate}_to_${endDate}`)
            : (startDate || endDate || "all");
        const fileName = `vayupak_${isLogin ? "login_history" : "audit_trail"}_${rangeTag}_${Date.now()}.xlsx`;
        const buffer = await wb.xlsx.writeBuffer();
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
        res.setHeader("Cache-Control", "no-store");
        res.send(Buffer.from(buffer));
    } catch (error) {
        console.error("exportAuditExcel error:", error.message);
        res.status(500).json({ success: false, message: "ไม่สามารถส่งออกไฟล์ Excel ได้" });
    }
}

async function requireAuthenticatedUser(req, res) {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
    if (!token) {
        res.status(401).json({ success: false, message: "กรุณาเข้าสู่ระบบก่อนดำเนินการ" });
        return null;
    }
    const payload = verifyToken(token);
    if (!payload || !payload.id) {
        res.status(401).json({ success: false, message: "โทเคนไม่ถูกต้องหรือหมดอายุ" });
        return null;
    }
    const uRes = await pool.query("SELECT id, username, name, role, status FROM users WHERE id = $1 LIMIT 1", [payload.id]);
    const user = uRes.rows[0];
    if (!user || user.status !== "active") {
        res.status(401).json({ success: false, message: "บัญชีผู้ใช้งานไม่พร้อมใช้งาน" });
        return null;
    }
    return user;
}

async function listMyAuditLogs(req, res) {
    try {
        const user = await requireAuthenticatedUser(req, res);
        if (!user) return;
        const result = await pool.query(
            `SELECT id, user_id, username, actor_name, actor_role, action, target_type, target_id, target_name, status, created_at
             FROM audit_logs
             WHERE user_id = $1 OR username = $2
             ORDER BY created_at DESC, id DESC
             LIMIT 100`,
            [String(user.id), String(user.username || "")]
        );
        res.json({ success: true, data: result.rows });
    } catch (error) {
        console.error("listMyAuditLogs error:", error.message);
        res.status(500).json({ success: false, message: "ไม่สามารถดึงประวัติการใช้งานได้" });
    }
}

module.exports = {
    listLoginLogs,
    listAuditLogs,
    listMyAuditLogs,
    exportAuditExcel
};
