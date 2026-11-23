'use strict';

const express = require("express");
const categoryController = require("../controllers/category.controller");

const router = express.Router();

// GET /api/categories — รายการหมวดหมู่เอกสาร
router.get("/categories", categoryController.listCategories);

module.exports = router;