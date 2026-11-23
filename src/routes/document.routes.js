'use strict';

const express = require("express");
const documentController = require("../controllers/document.controller");

const router = express.Router();

// GET /api/documents — รายการเอกสารพร้อม Pagination, Search, Filter
router.get("/documents", documentController.listDocuments);

// GET /api/documents/:id — รายละเอียดเอกสารฉบับเต็ม
router.get("/documents/:id", documentController.getDocumentById);

// GET /api/documents/:id/download — ดาวน์โหลดไฟล์เอกสารจริงจาก Storage
router.get("/documents/:id/download", documentController.downloadDocument);

// POST /api/documents/:id/metrics — บันทึกเมตริกการใช้งาน (views/downloads)
router.post("/documents/:id/metrics", documentController.recordMetrics);

module.exports = router;