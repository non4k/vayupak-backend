'use strict';

const express = require("express");
const departmentController = require("../controllers/department.controller");

const router = express.Router();

// GET /api/departments — รายการหน่วยงาน
router.get("/departments", departmentController.listDepartments);

module.exports = router;