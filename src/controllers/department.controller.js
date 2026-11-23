'use strict';

const departmentModel = require("../models/department.model");

/**
 * Department Controller — HTTP Request Handler
 */

/**
 * GET /api/departments
 * ดึงรายการหน่วยงานทั้งหมด
 */
async function listDepartments(req, res) {
    try {
        const departments = await departmentModel.findAll();

        res.json({
            success: true,
            data: departments
        });
    } catch (error) {
        console.error("listDepartments error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถดึงรายการหน่วยงานได้"
        });
    }
}

module.exports = {
    listDepartments
};