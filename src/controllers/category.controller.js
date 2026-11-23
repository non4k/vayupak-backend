'use strict';

const categoryModel = require("../models/category.model");

/**
 * Category Controller — HTTP Request Handler
 */

/**
 * GET /api/categories
 * ดึงรายการหมวดหมู่เอกสารทั้งหมด
 */
async function listCategories(req, res) {
    try {
        const categories = await categoryModel.findAll();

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

module.exports = {
    listCategories
};