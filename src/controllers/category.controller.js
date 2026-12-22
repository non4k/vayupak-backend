'use strict';

const categoryModel = require("../models/category.model");
const pool = require("../config/database");
const { verifyToken } = require("./auth.controller");
const { logAudit } = require("../utils/audit");

const ALLOWED_STRUCTURE_ROLES = new Set(["admin", "staff", "director", "superadmin"]);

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
    const uRes = await pool.query("SELECT id, role FROM users WHERE id = $1 LIMIT 1", [payload.id]);
    const user = uRes.rows[0];
    if (!user || !ALLOWED_STRUCTURE_ROLES.has(user.role)) {
        res.status(403).json({ success: false, message: "ไม่มีสิทธิ์จัดการหมวดหมู่เอกสาร" });
        return null;
    }
    return user;
}

/**
 * GET /api/categories
 * ดึงรายการหมวดหมู่เอกสารทั้งหมด
 */
async function listCategories(req, res) {
    try {
        const includeAll = req.query.all === "true" || req.query.all === "1";
        const vayupakOnly = req.query.vayupak_only === "true" || req.query.vayupak_only === "1";
        const categories = await categoryModel.findAll(includeAll, vayupakOnly);

        res.json({
            success: true,
            data: categories
        });
    } catch (error) {
        console.error("listCategories error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถดึงรายการหมวดหมู่ได้"
        });
    }
}

async function createCategory(req, res) {
    try {
        const user = await requireSuperAdmin(req, res);
        if (!user) return;
        const { name, alias, text, publish, parent_id, show_sp, show_vayupak } = req.body || {};
        if (!name || !String(name).trim()) {
            return res.status(400).json({ success: false, message: "กรุณาระบุชื่อหมวดหมู่เอกสาร" });
        }
        const created = await categoryModel.createCategory({ name, alias, text, publish: publish !== false, parent_id, show_sp: show_sp !== false, show_vayupak: show_vayupak !== false });
        if (!created.existed) {
            await logAudit(req, {
                user,
                action: "เพิ่มหมวดหมู่เอกสาร",
                target_type: "category",
                target_id: created.id,
                target_name: created.name,
                after_data: { "ชื่อหมวดหมู่": created.name, "สถานะ": created.publish ? "เปิดใช้งาน" : "ปิดใช้งาน" }
            });
        }
        res.status(created.existed ? 200 : 201).json({
            success: true,
            existed: Boolean(created.existed),
            data: created,
            message: created.existed
                ? `พบหมวดหมู่ "${created.name}" มีอยู่ในระบบแล้ว ระบบจึงเลือกใช้หมวดหมู่เดิมแทน`
                : "เพิ่มหมวดหมู่เอกสารเรียบร้อยแล้ว"
        });
    } catch (error) {
        console.error("createCategory error:", error.message);
        res.status(500).json({ success: false, message: "ไม่สามารถเพิ่มหมวดหมู่เอกสารได้" });
    }
}

async function updateCategory(req, res) {
    try {
        const user = await requireSuperAdmin(req, res);
        if (!user) return;
        const { id } = req.params;
        const { name, alias, text, publish, parent_id, show_sp, show_vayupak } = req.body || {};
        const prev = await categoryModel.findById(id);
        const updated = await categoryModel.updateCategory(id, { name, alias, text, publish, parent_id, show_sp, show_vayupak });
        if (!updated) {
            return res.status(404).json({ success: false, message: "ไม่พบหมวดหมู่ที่ระบุ" });
        }
        await logAudit(req, {
            user,
            action: "แก้ไขหมวดหมู่เอกสาร",
            target_type: "category",
            target_id: updated.id,
            target_name: updated.name,
            before_data: prev ? { "ชื่อหมวดหมู่": prev.name, "สถานะ": prev.publish ? "เปิดใช้งาน" : "ปิดใช้งาน" } : null,
            after_data: { "ชื่อหมวดหมู่": updated.name, "สถานะ": updated.publish ? "เปิดใช้งาน" : "ปิดใช้งาน" }
        });
        res.json({ success: true, data: updated, message: "บันทึกข้อมูลหมวดหมู่เรียบร้อยแล้ว" });
    } catch (error) {
        console.error("updateCategory error:", error.message);
        res.status(500).json({ success: false, message: "ไม่สามารถแก้ไขหมวดหมู่เอกสารได้" });
    }
}

async function deleteCategory(req, res) {
    try {
        const user = await requireSuperAdmin(req, res);
        if (!user) return;
        const { id } = req.params;
        const prev = await categoryModel.findById(id);
        const ok = await categoryModel.deleteCategory(id);
        if (!ok) {
            return res.status(404).json({ success: false, message: "ไม่พบหมวดหมู่ที่ระบุ" });
        }
        await logAudit(req, {
            user,
            action: "ลบหมวดหมู่เอกสาร",
            target_type: "category",
            target_id: id,
            target_name: prev?.name || `ID:${id}`,
            before_data: prev ? { "ชื่อหมวดหมู่": prev.name } : null
        });
        res.json({ success: true, message: "ลบหมวดหมู่เอกสารเรียบร้อยแล้ว" });
    } catch (error) {
        console.error("deleteCategory error:", error.message);
        res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode ? error.message : "ไม่สามารถลบหมวดหมู่เอกสารได้"
        });
    }
}

module.exports = {
    listCategories,
    createCategory,
    updateCategory,
    deleteCategory
};