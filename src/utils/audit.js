'use strict';

const pool = require("../config/database");

/**
 * ดึงหมายเลข IP ของผู้ใช้งานจริงจาก Request
 * @param {Object} req
 * @returns {string}
 */
function getClientIp(req) {
    if (!req) return "unknown";
    const fwd = req.headers && req.headers["x-forwarded-for"];
    let ip = fwd ? String(fwd).split(",")[0].trim() : (req.ip || req.socket?.remoteAddress || "unknown");
    if (ip.startsWith("::ffff:")) ip = ip.slice(7);
    if (ip === "::1") ip = "127.0.0.1";
    return ip;
}

/**
 * บันทึกประวัติการเข้าสู่ระบบ / ออกจากระบบ (Append-only)
 */
async function logLogin(req, {
    user = null,
    username = null,
    portal = null,
    event_type = "login_success",
    status = "success",
    reason = null
} = {}) {
    try {
        const ip = getClientIp(req);
        const ua = req?.headers?.["user-agent"] ? String(req.headers["user-agent"]).slice(0, 500) : null;
        await pool.query(
            `INSERT INTO login_logs (user_id, username, actor_name, role, portal, event_type, status, reason, ip_address, user_agent)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [
                user?.id ? String(user.id) : null,
                user?.username || (username ? String(username) : null),
                user?.name || user?.username || (username ? String(username) : null),
                user?.role || null,
                portal || null,
                event_type,
                status,
                reason || null,
                ip,
                ua
            ]
        );
    } catch (err) {
        console.error("logLogin error:", err.message);
    }
}

/**
 * บันทึกประวัติการทำรายการ (Audit Trail - Append-only)
 */
async function logAudit(req, {
    user = null,
    action,
    target_type = null,
    target_id = null,
    target_name = null,
    status = "success",
    before_data = null,
    after_data = null
} = {}) {
    if (!action) return;
    try {
        const ip = getClientIp(req);
        const ua = req?.headers?.["user-agent"] ? String(req.headers["user-agent"]).slice(0, 500) : null;
        await pool.query(
            `INSERT INTO audit_logs (
                user_id, username, actor_name, actor_role,
                action, target_type, target_id, target_name,
                status, before_data, after_data, ip_address, user_agent
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
            [
                user?.id ? String(user.id) : null,
                user?.username || null,
                user?.name || user?.username || "ระบบ",
                user?.role || null,
                String(action),
                target_type || null,
                target_id != null ? String(target_id) : null,
                target_name != null ? String(target_name) : null,
                status,
                before_data ? JSON.stringify(before_data) : null,
                after_data ? JSON.stringify(after_data) : null,
                ip,
                ua
            ]
        );
    } catch (err) {
        console.error("logAudit error:", err.message);
    }
}

module.exports = {
    getClientIp,
    logLogin,
    logAudit
};
