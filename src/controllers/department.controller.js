'use strict';

const departmentModel = require("../models/department.model");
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
        res.status(403).json({ success: false, message: "ไม่มีสิทธิ์จัดการโครงสร้างสำนัก/กอง" });
        return null;
    }
    return user;
}

/**
 * GET /api/departments
 * ดึงรายการหน่วยงานทั้งหมด
 */
async function listDepartments(req, res) {
    try {
        const includeAll = req.query.all === "true" || req.query.all === "1";
        const vayupakOnly = req.query.vayupak_only === "true" || req.query.vayupak_only === "1";
        const category = req.query.category || "all";
        const [departments, othersCount] = await Promise.all([
            departmentModel.findAll(includeAll, vayupakOnly, category),
            includeAll ? Promise.resolve(0) : departmentModel.countPublishedOthers(vayupakOnly, category)
        ]);

        res.json({
            success: true,
            data: departments,
            others_count: othersCount
        });
    } catch (error) {
        console.error("listDepartments error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถดึงรายการหน่วยงานได้"
        });
    }
}

async function createDepartment(req, res) {
    try {
        const user = await requireSuperAdmin(req, res);
        if (!user) return;
        const { name, publish } = req.body || {};
        if (!name || !String(name).trim()) {
            return res.status(400).json({ success: false, message: "กรุณาระบุชื่อสำนัก/กอง" });
        }
        const created = await departmentModel.createDepartment({ name, publish: publish !== false });
        if (!created.existed) {
            await logAudit(req, {
                user,
                action: "เพิ่มสำนัก/กอง",
                target_type: "department",
                target_id: created.id,
                target_name: created.name,
                after_data: { "ชื่อสำนัก/กอง": created.name, "สถานะ": created.publish ? "เปิดใช้งาน" : "ปิดใช้งาน" }
            });
        }
        res.status(created.existed ? 200 : 201).json({
            success: true,
            existed: Boolean(created.existed),
            data: created,
            message: created.existed
                ? `พบหน่วยงาน "${created.name}" มีอยู่ในระบบแล้ว ระบบจึงเลือกใช้หน่วยงานเดิมแทน`
                : "เพิ่มสำนัก/กองเรียบร้อยแล้ว"
        });
    } catch (error) {
        console.error("createDepartment error:", error.message);
        res.status(500).json({ success: false, message: "ไม่สามารถเพิ่มสำนัก/กองได้" });
    }
}

async function updateDepartment(req, res) {
    try {
        const user = await requireSuperAdmin(req, res);
        if (!user) return;
        const { id } = req.params;
        const { name, publish } = req.body || {};
        const prev = await departmentModel.findById(id);
        const updated = await departmentModel.updateDepartment(id, { name, publish });
        if (!updated) {
            return res.status(404).json({ success: false, message: "ไม่พบสำนัก/กองที่ระบุ" });
        }
        await logAudit(req, {
            user,
            action: "แก้ไขสำนัก/กอง",
            target_type: "department",
            target_id: updated.id,
            target_name: updated.name,
            before_data: prev ? { "ชื่อสำนัก/กอง": prev.name, "สถานะ": prev.publish ? "เปิดใช้งาน" : "ปิดใช้งาน" } : null,
            after_data: { "ชื่อสำนัก/กอง": updated.name, "สถานะ": updated.publish ? "เปิดใช้งาน" : "ปิดใช้งาน" }
        });
        res.json({ success: true, data: updated, message: "บันทึกข้อมูลสำนัก/กองเรียบร้อยแล้ว" });
    } catch (error) {
        console.error("updateDepartment error:", error.message);
        res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode ? error.message : "ไม่สามารถแก้ไขสำนัก/กองได้"
        });
    }
}

async function deleteDepartment(req, res) {
    try {
        const user = await requireSuperAdmin(req, res);
        if (!user) return;
        const { id } = req.params;
        const prev = await departmentModel.findById(id);
        const ok = await departmentModel.deleteDepartment(id);
        if (!ok) {
            return res.status(404).json({ success: false, message: "ไม่พบสำนัก/กองที่ระบุ" });
        }
        await logAudit(req, {
            user,
            action: "ลบสำนัก/กอง",
            target_type: "department",
            target_id: id,
            target_name: prev?.name || `ID:${id}`,
            before_data: prev ? { "ชื่อสำนัก/กอง": prev.name } : null
        });
        res.json({ success: true, message: "ลบสำนัก/กองเรียบร้อยแล้ว" });
    } catch (error) {
        console.error("deleteDepartment error:", error.message);
        res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode ? error.message : "ไม่สามารถลบสำนัก/กองได้"
        });
    }
}

module.exports = {
    listDepartments,
    createDepartment,
    updateDepartment,
    deleteDepartment
};