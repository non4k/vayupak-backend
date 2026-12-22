'use strict';

const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const pool = require("../config/database");
const { logLogin, logAudit } = require("../utils/audit");

const AUTH_SECRET = process.env.AUTH_SECRET || "vayupak-dev-secret-2026";
const TOKEN_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const LDAP_API_URL = process.env.LDAP_API_URL || "https://opsbackoffice.vayupak.net/api/users/authen";

async function verifyWithLdap(uid, pwd) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
        const res = await fetch(LDAP_API_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ uid, pwd, cs: "info" }),
            signal: controller.signal
        });
        let rawData = await res.json().catch(() => null);
        if (typeof rawData === "string") {
            try {
                rawData = JSON.parse(rawData);
            } catch (_) {
                // keep string if not valid JSON
            }
        }
        const info = (rawData && typeof rawData === "object") ? (rawData.result || rawData) : rawData;
        const isServiceDown = res.status >= 500;
        const isValid = res.status === 200 && (
            rawData === 1 ||
            rawData === "1" ||
            rawData === true ||
            (info && typeof info === "object" && (
                String(info.Result) === "1" ||
                String(info.result) === "1" ||
                info.success === true ||
                info.status === true
            ))
        );
        return { ok: Boolean(isValid), status: res.status, data: info, networkError: false, isServiceDown };
    } catch (err) {
        return { ok: false, status: 0, data: null, networkError: true, error: err.message };
    } finally {
        clearTimeout(timer);
    }
}

const PORTAL_ALLOWED_ROLES = {
    admin: new Set(["admin", "staff", "director", "superadmin"]),
    director: new Set(["director", "superadmin"]),
    superadmin: new Set(["superadmin"])
};

function signToken(payload) {
    const data = {
        ...payload,
        exp: Date.now() + TOKEN_TTL_MS
    };
    const encoded = Buffer.from(JSON.stringify(data), "utf8").toString("base64url");
    const sig = crypto
        .createHmac("sha256", AUTH_SECRET)
        .update(encoded)
        .digest("base64url");
    return `${encoded}.${sig}`;
}

function verifyToken(token) {
    if (!token || typeof token !== "string" || !token.includes(".")) return null;
    const [encoded, sig] = token.split(".");
    if (!encoded || !sig) return null;

    const expectedSig = crypto
        .createHmac("sha256", AUTH_SECRET)
        .update(encoded)
        .digest("base64url");

    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return null;
    }

    try {
        const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
        if (!payload.exp || Date.now() > payload.exp) return null;
        return payload;
    } catch {
        return null;
    }
}

/**
 * POST /api/auth/login
 * ตรวจสอบชื่อผู้ใช้ รหัสผ่าน (bcrypt) และสิทธิ์ตามระบบที่เลือก
 */
async function login(req, res) {
    try {
        const { username, password, portal } = req.body || {};

        if (!username || !password) {
            return res.status(400).json({
                success: false,
                message: "กรุณากรอกชื่อผู้ใช้งานและรหัสผ่าน"
            });
        }

        const result = await pool.query(
            `SELECT id, legacy_id, username, name, email, phone, position, department, role, status, active, block, password_hash, avatar
             FROM users
             WHERE LOWER(username) = LOWER($1) OR LOWER(COALESCE(email, '')) = LOWER($1)
             LIMIT 1`,
            [String(username).trim()]
        );

        if (result.rows.length === 0) {
            const cleanUsername = String(username).trim();
            const ldapCheck = await verifyWithLdap(cleanUsername, String(password));

            if (ldapCheck.networkError || ldapCheck.isServiceDown) {
                return res.status(503).json({
                    success: false,
                    message: `ระบบยืนยันตัวตนกลาง (opsbackoffice.vayupak.net) ไม่พร้อมให้บริการชั่วคราว (HTTP ${ldapCheck.status || 'Network Error'})`
                });
            }

            if (!ldapCheck.ok) {
                await logLogin(req, {
                    username: cleanUsername,
                    portal: portal || null,
                    event_type: "login_failed",
                    status: "failed",
                    reason: "ชื่อผู้ใช้งานหรือรหัสผ่านไม่ตรงกับระบบสารบรรณ (e-Office)"
                });
                return res.status(401).json({
                    success: false,
                    message: "ชื่อผู้ใช้งานหรือรหัสผ่านไม่ตรงกับระบบสารบรรณ (e-Office)"
                });
            }

            const ldapObj = (ldapCheck.data && typeof ldapCheck.data === "object") ? ldapCheck.data : {};
            const fullThaiName = (ldapObj.FName || ldapObj.LName)
                ? `${ldapObj.FName || ""} ${ldapObj.LName || ""}`.trim()
                : "";
            const ldapName = fullThaiName || ldapObj.name || ldapObj.cn || ldapObj.displayName || ldapObj.fullname || cleanUsername;
            const ldapEmail = ldapObj.Email || ldapObj.email || ldapObj.mail || null;
            const ldapDept = ldapObj.department || ldapObj.ou || ldapObj.dep || null;

            const newId = `usr_${crypto.randomBytes(6).toString("hex")}`;
            const passwordHash = await bcrypt.hash(String(password), 10);

            await pool.query(
                `INSERT INTO users (id, username, name, email, department, password_hash, role, status, active, block)
                 VALUES ($1, $2, $3, $4, $5, $6, 'admin', 'pending', FALSE, FALSE)`,
                [newId, cleanUsername, ldapName, ldapEmail, ldapDept, passwordHash]
            );

            await logLogin(req, {
                user: { id: newId, username: cleanUsername, name: ldapName, role: "admin" },
                portal: portal || null,
                event_type: "pending_approval",
                status: "pending",
                reason: "ยืนยันตัวตนผ่านระบบสารบรรณครั้งแรก รอซุปเปอร์แอดมินอนุมัติ"
            });

            return res.status(403).json({
                success: false,
                pending: true,
                message: "ยืนยันตัวตนผ่านระบบสารบรรณ (e-Office) สำเร็จ ระบบได้ส่งคำขอเข้าใช้งานครั้งแรกไปยังซุปเปอร์แอดมินเพื่อยืนยันสิทธิ์แล้ว"
            });
        }

        const user = result.rows[0];

        if (user.status === "pending") {
            await logLogin(req, {
                user,
                portal: portal || null,
                event_type: "pending_approval",
                status: "pending",
                reason: "บัญชีอยู่ระหว่างรอซุปเปอร์แอดมินอนุมัติ"
            });

            return res.status(403).json({
                success: false,
                pending: true,
                message: "บัญชีของท่านอยู่ระหว่างรอการยืนยันจากซุปเปอร์แอดมิน ยังไม่สามารถเข้าใช้งานได้"
            });
        }

        if (user.status === "deleted") {
            await logLogin(req, {
                user,
                portal: portal || null,
                event_type: "login_failed",
                status: "failed",
                reason: "บัญชีผู้ใช้งานถูกลบออกจากระบบแล้ว"
            });

            return res.status(403).json({
                success: false,
                message: "บัญชีผู้ใช้งานนี้ถูกลบออกจากระบบแล้ว ไม่สามารถเข้าใช้งานได้"
            });
        }

        if (user.block === true || user.active === false || user.status !== "active") {
            await logLogin(req, {
                user,
                portal: portal || null,
                event_type: "login_failed",
                status: "failed",
                reason: "บัญชีผู้ใช้งานถูกระงับหรือปิดใช้งาน"
            });

            return res.status(403).json({
                success: false,
                message: "บัญชีผู้ใช้งานนี้ถูกระงับหรือปิดใช้งาน"
            });
        }

        let isMatch = false;
        if (user.password_hash) {
            // Normalize PHP/Laravel $2y$ bcrypt prefix to $2a$ for bcryptjs compatibility
            const normalizedHash = String(user.password_hash).replace(/^\$2y\$/, "$2a$");
            isMatch = await bcrypt.compare(String(password), normalizedHash);
        }

        // If local password check failed or not set, verify against LDAP (e-Office)
        if (!isMatch) {
            const ldapCheck = await verifyWithLdap(user.username, String(password));
            if (ldapCheck.ok) {
                isMatch = true;
            }
        }

        if (!isMatch) {
            await logLogin(req, {
                user,
                portal: portal || null,
                event_type: "login_failed",
                status: "failed",
                reason: "รหัสผ่านไม่ถูกต้อง"
            });
            return res.status(401).json({
                success: false,
                message: "ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง"
            });
        }

        if (portal) {
            const targetPortal = String(portal).toLowerCase();
            const allowedRoles = PORTAL_ALLOWED_ROLES[targetPortal] || PORTAL_ALLOWED_ROLES.admin;
            if (!allowedRoles.has(user.role)) {
                await logLogin(req, {
                    user,
                    portal: targetPortal,
                    event_type: "login_failed",
                    status: "failed",
                    reason: `ไม่มีสิทธิ์เข้าใช้งานส่วน ${targetPortal}`
                });
                return res.status(403).json({
                    success: false,
                    message: "บัญชีของคุณไม่มีสิทธิ์เข้าใช้งานส่วนนี้"
                });
            }
        }

        await pool.query(
            "UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = $1",
            [user.id]
        );

        await logLogin(req, {
            user,
            portal: portal || user.role,
            event_type: "login_success",
            status: "success",
            reason: "เข้าสู่ระบบสำเร็จ"
        });

        const token = signToken({
            id: user.id,
            username: user.username,
            role: user.role
        });

        res.json({
            success: true,
            token,
            user: {
                id: user.id,
                legacy_id: user.legacy_id,
                username: user.username,
                name: user.name,
                email: user.email,
                phone: user.phone,
                position: user.position,
                department: user.department,
                role: user.role,
                status: user.status,
                avatar: user.avatar
            }
        });
    } catch (error) {
        console.error("login error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถเข้าสู่ระบบได้ในขณะนี้"
        });
    }
}

/**
 * GET /api/auth/me
 * ตรวจสอบ Token และดึงข้อมูลผู้ใช้งานปัจจุบัน
 */
async function me(req, res) {
    try {
        const authHeader = req.headers.authorization || "";
        const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
        const payload = verifyToken(token);

        if (!payload) {
            return res.status(401).json({
                success: false,
                message: "เซสชันหมดอายุหรือไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่"
            });
        }

        const result = await pool.query(
            `SELECT id, legacy_id, username, name, email, phone, position, department, role, status, active, block, avatar, last_login
             FROM users
             WHERE id = $1
             LIMIT 1`,
            [payload.id]
        );

        const meUser = result.rows[0];
        if (!meUser || meUser.status !== "active" || meUser.active === false || meUser.block === true) {
            return res.status(401).json({
                success: false,
                message: "ไม่พบข้อมูลผู้ใช้งานหรือบัญชีถูกปิดใช้งาน"
            });
        }

        res.json({
            success: true,
            user: result.rows[0]
        });
    } catch (error) {
        console.error("me error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถตรวจสอบข้อมูลผู้ใช้งานได้"
        });
    }
}

/**
 * POST /api/auth/register
 * สมัครสมาชิกใหม่ (รับชื่อผู้ใช้งาน รหัสผ่าน และสำนักงาน)
 */
async function register(req, res) {
    try {
        const { username, password, department, name } = req.body || {};

        const cleanUsername = String(username || "").trim();
        const cleanPassword = String(password || "");
        const cleanDepartment = String(department || "").trim();
        const cleanName = String(name || "").trim() || cleanUsername;

        if (!cleanUsername || !cleanPassword || !cleanDepartment) {
            return res.status(400).json({
                success: false,
                message: "กรุณากรอกชื่อผู้ใช้งาน รหัสผ่าน และเลือกสำนักงานให้ครบถ้วน"
            });
        }

        if (cleanUsername.length < 3) {
            return res.status(400).json({
                success: false,
                message: "ชื่อผู้ใช้งานต้องมีอย่างน้อย 3 ตัวอักษร"
            });
        }

        if (cleanPassword.length < 6) {
            return res.status(400).json({
                success: false,
                message: "รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร"
            });
        }

        const existing = await pool.query(
            "SELECT id FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1",
            [cleanUsername]
        );
        if (existing.rows.length > 0) {
            return res.status(409).json({
                success: false,
                message: "ชื่อผู้ใช้งานนี้มีอยู่ในระบบแล้ว"
            });
        }

        const newId = `usr_${crypto.randomBytes(6).toString("hex")}`;
        const passwordHash = await bcrypt.hash(cleanPassword, 10);
        const role = "admin";

        const insertRes = await pool.query(
            `INSERT INTO users (id, username, name, department, password_hash, role, status, active, block)
             VALUES ($1, $2, $3, $4, $5, $6, 'pending', FALSE, FALSE)
             RETURNING id, username, name, department, role, status, created_at`,
            [newId, cleanUsername, cleanName, cleanDepartment, passwordHash, role]
        );

        res.status(201).json({
            success: true,
            pending: true,
            user: insertRes.rows[0],
            message: "ส่งคำขอสมัครสมาชิกเรียบร้อยแล้ว กรุณารอการยืนยันจากซุปเปอร์แอดมินก่อนเข้าใช้งาน"
        });
    } catch (error) {
        console.error("register error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถสมัครสมาชิกได้ในขณะนี้"
        });
    }
}

/**
 * POST /api/auth/logout
 */
async function logout(req, res) {
    try {
        const authHeader = req.headers.authorization || "";
        const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
        const payload = verifyToken(token);
        let user = null;
        if (payload && payload.id) {
            const uRes = await pool.query("SELECT id, username, name, role FROM users WHERE id = $1 LIMIT 1", [payload.id]);
            user = uRes.rows[0] || { id: payload.id, username: payload.username, role: payload.role };
        }
        await logLogin(req, {
            user,
            event_type: "logout",
            status: "success",
            reason: "ผู้ใช้งานออกจากระบบ"
        });
    } catch (_) {
        // ignore logging failure on logout
    }
    res.json({
        success: true,
        message: "ออกจากระบบเรียบร้อยแล้ว"
    });
}

async function requireSuperAdmin(req) {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const payload = verifyToken(token);
    if (!payload) return null;

    const result = await pool.query(
        "SELECT id, username, role, status, active, block FROM users WHERE id = $1 LIMIT 1",
        [payload.id]
    );
    const adminRow = result.rows[0];
    if (!adminRow || adminRow.status !== "active" || adminRow.active === false || adminRow.block === true || adminRow.role !== "superadmin") {
        return null;
    }
    return adminRow;
}

/**
 * GET /api/auth/users
 * ดึงรายชื่อผู้ใช้งานทั้งหมด (เฉพาะ Super Admin) โดยเรียงคำขอรออนุมัติขึ้นก่อน
 */
async function listUsers(req, res) {
    try {
        const admin = await requireSuperAdmin(req);
        if (!admin) {
            return res.status(403).json({
                success: false,
                message: "เฉพาะซุปเปอร์แอดมินเท่านั้นที่เข้าถึงข้อมูลผู้ใช้งานได้"
            });
        }

        const result = await pool.query(
            `SELECT id, legacy_id, username, name, email, department, role, status, active, block, last_login, created_at
             FROM users
             WHERE status != 'deleted'
             ORDER BY (CASE WHEN status = 'pending' THEN 0 ELSE 1 END), created_at DESC`
        );

        res.json({
            success: true,
            data: result.rows
        });
    } catch (error) {
        console.error("listUsers error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถดึงรายชื่อผู้ใช้งานได้"
        });
    }
}

/**
 * POST /api/auth/users/:id/approve
 * อนุมัติผู้ใช้งานใหม่ (เฉพาะ Super Admin)
 */
async function approveUser(req, res) {
    try {
        const admin = await requireSuperAdmin(req);
        if (!admin) {
            return res.status(403).json({
                success: false,
                message: "เฉพาะซุปเปอร์แอดมินเท่านั้นที่อนุมัติผู้ใช้งานได้"
            });
        }

        const { id } = req.params;
        const requestedRole = req.body && req.body.role;
        const requestedDept = req.body && typeof req.body.department === "string" ? req.body.department.trim() : null;
        const requestedName = req.body && typeof req.body.name === "string" ? req.body.name.trim() : null;
        const allowedRoles = new Set(["admin", "director", "superadmin"]);
        const nextRole = allowedRoles.has(requestedRole) ? requestedRole : null;

        const prevRes = await pool.query("SELECT id, username, name, department, role, status FROM users WHERE id = $1 LIMIT 1", [id]);
        const prevUser = prevRes.rows[0] || null;

        const result = await pool.query(
            `UPDATE users
             SET status = 'active',
                 active = TRUE,
                 block = FALSE,
                 role = COALESCE($2, role),
                 department = COALESCE(NULLIF($3, ''), department),
                 name = COALESCE(NULLIF($4, ''), name),
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1
             RETURNING id, username, name, email, department, role, status`,
            [id, nextRole, requestedDept || "", requestedName || ""]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "ไม่พบผู้ใช้งานที่ระบุ"
            });
        }

        await logAudit(req, {
            user: admin,
            action: "อนุมัติผู้ใช้งาน / กำหนดสิทธิ์",
            target_type: "user",
            target_id: result.rows[0].id,
            target_name: result.rows[0].name || result.rows[0].username,
            status: "success",
            before_data: prevUser ? { role: prevUser.role, status: prevUser.status } : null,
            after_data: { role: result.rows[0].role, status: result.rows[0].status }
        });

        res.json({
            success: true,
            user: result.rows[0],
            message: "อนุมัติผู้ใช้งานเรียบร้อยแล้ว"
        });
    } catch (error) {
        console.error("approveUser error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถอนุมัติผู้ใช้งานได้"
        });
    }
}

/**
 * POST /api/auth/users/:id/reject
 * ปฏิเสธ/ระงับผู้ใช้งาน (เฉพาะ Super Admin)
 */
async function rejectUser(req, res) {
    try {
        const admin = await requireSuperAdmin(req);
        if (!admin) {
            return res.status(403).json({
                success: false,
                message: "เฉพาะซุปเปอร์แอดมินเท่านั้นที่ดำเนินการได้"
            });
        }

        const { id } = req.params;
        const prevRes = await pool.query("SELECT id, username, name, role, status FROM users WHERE id = $1 LIMIT 1", [id]);
        const prevUser = prevRes.rows[0] || null;

        const result = await pool.query(
            `UPDATE users
             SET status = 'rejected',
                 active = FALSE,
                 block = TRUE,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1
             RETURNING id, username, status`,
            [id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "ไม่พบผู้ใช้งานที่ระบุ"
            });
        }

        await logAudit(req, {
            user: admin,
            action: "ระงับ/ไม่อนุมัติผู้ใช้งาน",
            target_type: "user",
            target_id: result.rows[0].id,
            target_name: prevUser?.name || result.rows[0].username,
            status: "success",
            before_data: prevUser ? { status: prevUser.status } : null,
            after_data: { status: result.rows[0].status }
        });

        res.json({
            success: true,
            user: result.rows[0],
            message: "ไม่อนุมัติ / ระงับบัญชีผู้ใช้งานเรียบร้อยแล้ว"
        });
    } catch (error) {
        console.error("rejectUser error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถดำเนินการได้"
        });
    }
}

/**
 * DELETE /api/auth/users/:id
 * ลบบัญชีผู้ใช้งาน (Soft Delete เพื่อให้ผู้ใช้ไม่สามารถเข้าระบบและไม่ถูกสร้างใหม่อัตโนมัติจาก LDAP)
 */
async function deleteUser(req, res) {
    try {
        const admin = await requireSuperAdmin(req);
        if (!admin) {
            return res.status(403).json({
                success: false,
                message: "เฉพาะซุปเปอร์แอดมินเท่านั้นที่ลบบัญชีผู้ใช้งานได้"
            });
        }

        const { id } = req.params;
        if (String(id) === String(admin.id)) {
            return res.status(400).json({
                success: false,
                message: "ไม่สามารถลบบัญชีของตนเองที่กำลังใช้งานอยู่ได้"
            });
        }

        const prevRes = await pool.query(
            "SELECT id, username, name, role, status FROM users WHERE id = $1 LIMIT 1",
            [id]
        );
        const prevUser = prevRes.rows[0] || null;
        if (!prevUser || prevUser.status === "deleted") {
            return res.status(404).json({
                success: false,
                message: "ไม่พบผู้ใช้งานที่ระบุ"
            });
        }

        if (prevUser.role === "superadmin" && prevUser.status === "active") {
            const countRes = await pool.query(
                "SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'superadmin' AND status = 'active' AND id != $1",
                [id]
            );
            if ((countRes.rows[0]?.cnt || 0) < 1) {
                return res.status(400).json({
                    success: false,
                    message: "ไม่สามารถลบ Super Admin บัญชีสุดท้ายของระบบได้"
                });
            }
        }

        const result = await pool.query(
            `UPDATE users
             SET status = 'deleted',
                 active = FALSE,
                 block = TRUE,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1
             RETURNING id, username, name, role, status`,
            [id]
        );

        await logAudit(req, {
            user: admin,
            action: "ลบบัญชีผู้ใช้งาน",
            target_type: "user",
            target_id: result.rows[0].id,
            target_name: prevUser.name || result.rows[0].username,
            status: "success",
            before_data: { role: prevUser.role, status: prevUser.status },
            after_data: { status: result.rows[0].status }
        });

        res.json({
            success: true,
            user: result.rows[0],
            message: "ลบบัญชีผู้ใช้งานเรียบร้อยแล้ว"
        });
    } catch (error) {
        console.error("deleteUser error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถลบบัญชีผู้ใช้งานได้"
        });
    }
}

/**
 * PUT /api/auth/users/:id
 * แก้ไขข้อมูลผู้ใช้งาน หน่วยงาน และสิทธิ์ (เฉพาะ Super Admin)
 */
async function updateUser(req, res) {
    try {
        const admin = await requireSuperAdmin(req);
        if (!admin) {
            return res.status(403).json({
                success: false,
                message: "เฉพาะซุปเปอร์แอดมินเท่านั้นที่แก้ไขข้อมูลผู้ใช้งานได้"
            });
        }

        const { id } = req.params;
        const { name, email, department, role, status } = req.body || {};

        const prevRes = await pool.query(
            "SELECT id, username, name, email, department, role, status FROM users WHERE id = $1 AND status != 'deleted' LIMIT 1",
            [id]
        );
        const prevUser = prevRes.rows[0] || null;
        if (!prevUser) {
            return res.status(404).json({
                success: false,
                message: "ไม่พบผู้ใช้งานที่ระบุ"
            });
        }

        const allowedRoles = new Set(["admin", "staff", "director", "superadmin"]);
        const nextRole = allowedRoles.has(role) ? role : prevUser.role;

        const allowedStatuses = new Set(["active", "suspended", "pending", "rejected"]);
        const nextStatus = allowedStatuses.has(status) ? status : prevUser.status;
        const isActive = nextStatus === "active";

        if (String(id) === String(admin.id) && (nextRole !== "superadmin" || nextStatus !== "active")) {
            return res.status(400).json({
                success: false,
                message: "ไม่สามารถลดสิทธิ์หรือระงับบัญชีซุปเปอร์แอดมินของตนเองที่กำลังใช้งานอยู่ได้"
            });
        }

        if (prevUser.role === "superadmin" && prevUser.status === "active" && (nextRole !== "superadmin" || nextStatus !== "active")) {
            const countRes = await pool.query(
                "SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'superadmin' AND status = 'active' AND id != $1",
                [id]
            );
            if ((countRes.rows[0]?.cnt || 0) < 1) {
                return res.status(400).json({
                    success: false,
                    message: "ไม่สามารถลดสิทธิ์หรือระงับ Super Admin บัญชีสุดท้ายของระบบได้"
                });
            }
        }

        const nextName = typeof name === "string" && name.trim() ? name.trim() : prevUser.name;
        const nextEmail = typeof email === "string" ? (email.trim() || null) : prevUser.email;
        const nextDept = typeof department === "string" ? (department.trim() || null) : prevUser.department;

        const result = await pool.query(
            `UPDATE users
             SET name = $2,
                 email = $3,
                 department = $4,
                 role = $5,
                 status = $6,
                 active = $7,
                 block = $8,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1
             RETURNING id, legacy_id, username, name, email, department, role, status, active, block, last_login, created_at`,
            [id, nextName, nextEmail, nextDept, nextRole, nextStatus, isActive, !isActive]
        );

        await logAudit(req, {
            user: admin,
            action: "แก้ไขข้อมูลและสิทธิ์ผู้ใช้งาน",
            target_type: "user",
            target_id: result.rows[0].id,
            target_name: `${result.rows[0].name || result.rows[0].username} (ส่วนงาน: ${result.rows[0].department || "-"})`,
            status: "success",
            before_data: {
                name: prevUser.name,
                department: prevUser.department,
                role: prevUser.role,
                status: prevUser.status
            },
            after_data: {
                name: result.rows[0].name,
                department: result.rows[0].department,
                role: result.rows[0].role,
                status: result.rows[0].status
            }
        });

        res.json({
            success: true,
            user: result.rows[0],
            message: "บันทึกข้อมูลผู้ใช้งานเรียบร้อยแล้ว"
        });
    } catch (error) {
        console.error("updateUser error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถบันทึกข้อมูลผู้ใช้งานได้"
        });
    }
}

async function updateMe(req, res) {
    try {
        const authHeader = req.headers.authorization || "";
        const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
        const payload = verifyToken(token);

        if (!payload || !payload.id) {
            return res.status(401).json({
                success: false,
                message: "เซสชันหมดอายุหรือไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่"
            });
        }

        // ชื่อ–นามสกุล, ชื่อผู้ใช้งาน และอีเมล เป็นข้อมูลจากระบบ LDAP ไม่อนุญาตให้ผู้ใช้งานแก้ไขเอง
        const { phone, position, department } = req.body || {};
        const cleanPhone = typeof phone === "string" ? phone.trim() : undefined;
        const cleanPosition = typeof position === "string" ? position.trim() : undefined;
        const cleanDept = typeof department === "string" ? department.trim() : undefined;

        const updates = [];
        const params = [];
        let idx = 1;
        if (cleanPhone !== undefined) {
            updates.push(`phone = $${idx++}`);
            params.push(cleanPhone || null);
        }
        if (cleanPosition !== undefined) {
            updates.push(`position = $${idx++}`);
            params.push(cleanPosition || null);
        }
        if (cleanDept !== undefined) {
            updates.push(`department = $${idx++}`);
            params.push(cleanDept || null);
        }

        if (updates.length === 0) {
            return res.status(400).json({ success: false, message: "ไม่มีข้อมูลที่ต้องการอัปเดต" });
        }

        params.push(payload.id);
        const result = await pool.query(
            `UPDATE users
             SET ${updates.join(", ")}, updated_at = CURRENT_TIMESTAMP
             WHERE id = $${idx}
             RETURNING id, legacy_id, username, name, email, phone, position, department, role, status, avatar, last_login`,
            params
        );

        const updatedUser = result.rows[0];
        if (!updatedUser) {
            return res.status(404).json({ success: false, message: "ไม่พบข้อมูลผู้ใช้งาน" });
        }

        await logAudit(req, {
            user: updatedUser,
            action: "แก้ไขข้อมูลส่วนตัว",
            target_type: "user",
            target_id: updatedUser.id,
            target_name: `${updatedUser.name || updatedUser.username} (ส่วนงาน: ${updatedUser.department || "-"})`,
            status: "success"
        });

        res.json({
            success: true,
            user: updatedUser,
            message: "บันทึกข้อมูลส่วนตัวเรียบร้อยแล้ว"
        });
    } catch (error) {
        console.error("updateMe error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถบันทึกข้อมูลส่วนตัวได้"
        });
    }
}

module.exports = {
    login,
    register,
    me,
    updateMe,
    logout,
    verifyToken,
    listUsers,
    approveUser,
    rejectUser,
    updateUser,
    deleteUser
};
