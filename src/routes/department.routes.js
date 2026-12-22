'use strict';

const express = require("express");
const departmentController = require("../controllers/department.controller");

const router = express.Router();

// GET /api/departments — รายการหน่วยงาน
router.get("/departments", departmentController.listDepartments);
router.post("/departments", departmentController.createDepartment);
router.put("/departments/:id", departmentController.updateDepartment);
router.delete("/departments/:id", departmentController.deleteDepartment);

module.exports = router;