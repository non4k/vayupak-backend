'use strict';

const express = require("express");
const categoryController = require("../controllers/category.controller");

const router = express.Router();

// GET /api/categories — รายการหมวดหมู่เอกสาร
router.get("/categories", categoryController.listCategories);
router.post("/categories", categoryController.createCategory);
router.put("/categories/:id", categoryController.updateCategory);
router.delete("/categories/:id", categoryController.deleteCategory);

module.exports = router;