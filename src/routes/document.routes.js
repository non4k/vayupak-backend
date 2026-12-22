'use strict';

const express = require("express");
const multer = require("multer");
const path = require("path");
const documentController = require("../controllers/document.controller");

const router = express.Router();

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname || "").toLowerCase();
        if ([".pdf", ".doc", ".docx"].includes(ext)) return cb(null, true);
        cb(new Error("รองรับเฉพาะไฟล์ PDF, DOC, DOCX เท่านั้น"));
    }
});

// GET /api/documents — รายการเอกสารพร้อม Pagination, Search, Filter
router.get("/documents", documentController.listDocuments);

// POST /api/documents/summarize — สกัดข้อความและสรุปใจความเอกสารแบบ 100% Offline
router.post("/documents/summarize", upload.single("file"), documentController.summarizeDocument);

// POST /api/documents — เพิ่มเอกสารใหม่ (ต้องยืนยันตัวตน)
router.post("/documents", upload.single("file"), documentController.createDocument);

// GET /api/documents/trash — รายการเอกสารในถังขยะที่ถูกลบ (soft delete)
router.get("/documents/trash", documentController.listTrashDocuments);

// GET /api/documents/:id — รายละเอียดเอกสารฉบับเต็ม
router.get("/documents/:id", documentController.getDocumentById);

// POST /api/documents/:id/restore — กู้คืนเอกสารจากถังขยะ
router.post("/documents/:id/restore", documentController.restoreDocument);

// DELETE /api/documents/:id/permanent — ลบเอกสารอย่างถาวร
router.delete("/documents/:id/permanent", documentController.permanentDeleteDocument);

// GET /api/documents/:id/download — ดาวน์โหลดไฟล์เอกสารจริงจาก Storage
router.get("/documents/:id/download", documentController.downloadDocument);

// POST /api/documents/:id/metrics — บันทึกเมตริกการใช้งาน (views/downloads)
router.post("/documents/:id/metrics", documentController.recordMetrics);

// PUT /api/documents/:id — แก้ไขข้อมูลเอกสาร (ต้องยืนยันตัวตนและตรวจสิทธิ์ตามส่วนงาน/ผู้สร้าง)
router.put("/documents/:id", upload.single("file"), documentController.updateDocument);

// DELETE /api/documents/:id — ลบเอกสารแบบ soft delete (ต้องยืนยันตัวตนและตรวจสิทธิ์)
router.delete("/documents/:id", documentController.deleteDocument);

module.exports = router;