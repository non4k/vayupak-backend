'use strict';

const fs = require("fs");
const path = require("path");

const documentModel = require("../models/document.model");

// Storage root for served files (Task 67 destination)
const STORAGE_ROOT = path.resolve(
    process.env.STORAGE_ROOT || path.join(__dirname, "../../vayupak-storage/main/files")
);

// MIME mapping for supported file extensions
const MIME_TYPES = {
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".zip": "application/zip",
    ".png": "image/png"
};

/**
 * Document Controller — HTTP Request Handler
 * จัดการ Error โดยไม่เปิดเผยรายละเอียดภายในระบบ
 */

/**
 * GET /api/documents
 * ดึงรายการเอกสารพร้อม Pagination, Search และ Filter
 */
async function listDocuments(req, res) {
    try {
        const { page, limit, search, category, department, urgency, sort, published } = req.query;

        const result = await documentModel.findAll({
            page: page ? parseInt(page, 10) : 1,
            limit: limit ? parseInt(limit, 10) : 8,
            search: search || "",
            category: category || "all",
            department: department || "all",
            urgency: urgency || "all",
            sort: sort || "date-desc",
            published: published === "true" ? true : published === "false" ? false : undefined
        });

        res.json({
            success: true,
            data: result.data,
            pagination: result.pagination
        });
    } catch (error) {
        console.error("listDocuments error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถดึงรายการเอกสารได้"
        });
    }
}

/**
 * GET /api/documents/:id
 * ดึงรายละเอียดเอกสารฉบับเต็ม
 */
async function getDocumentById(req, res) {
    try {
        const { id } = req.params;

        if (!id || isNaN(parseInt(id, 10))) {
            return res.status(400).json({
                success: false,
                message: "รหัสเอกสารไม่ถูกต้อง"
            });
        }

        const document = await documentModel.findById(id);

        if (!document) {
            return res.status(404).json({
                success: false,
                message: "ไม่พบเอกสารที่ระบุ"
            });
        }

        res.json({
            success: true,
            data: document
        });
    } catch (error) {
        console.error("getDocumentById error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถดึงรายละเอียดเอกสารได้"
        });
    }
}

/**
 * GET /api/documents/:id/download
 * ดาวน์โหลดไฟล์เอกสารจริงจาก Storage ด้วยการตรวจสอบ Path Traversal
 */
async function downloadDocument(req, res) {
    try {
        const { id } = req.params;

        if (!id || isNaN(parseInt(id, 10))) {
            return res.status(400).json({
                success: false,
                message: "รหัสเอกสารไม่ถูกต้อง"
            });
        }

        const document = await documentModel.findById(id);

        if (!document) {
            return res.status(404).json({
                success: false,
                message: "ไม่พบเอกสารที่ระบุ"
            });
        }

        if (document.doc_type !== "file") {
            return res.status(400).json({
                success: false,
                message: "ไม่สามารถดาวน์โหลดประเภทลิงก์ผ่าน API นี้"
            });
        }

        if (!document.file_path) {
            return res.status(404).json({
                success: false,
                message: "ไม่พบเส้นทางไฟล์ในระบบ"
            });
        }

        // Extract filename from file_path (format: main/files/{filename})
        const pathParts = String(document.file_path).split("/");
        const filename = pathParts[pathParts.length - 1];

        // Security: prevent path traversal (.., /, \, absolute path)
        if (
            !filename ||
            filename.includes("..") ||
            filename.includes("/") ||
            filename.includes("\\") ||
            path.isAbsolute(filename)
        ) {
            return res.status(400).json({
                success: false,
                message: "เส้นทางไฟล์ไม่ปลอดภัย"
            });
        }

        const filePath = path.resolve(STORAGE_ROOT, filename);

        // Verify resolved path is within storage root
        const resolvedRoot = path.resolve(STORAGE_ROOT);
        if (
            !filePath.startsWith(resolvedRoot + path.sep) &&
            filePath !== resolvedRoot
        ) {
            return res.status(400).json({
                success: false,
                message: "เส้นทางไฟล์ไม่ปลอดภัย"
            });
        }

        // Security: reject symlinks/junctions that could point outside storage.
        // lstatSync does not follow symlinks, so we detect if the entry itself
        // is a symbolic link or junction before serving it.
        let entryStat;
        try {
            entryStat = fs.lstatSync(filePath);
        } catch (err) {
            return res.status(404).json({
                success: false,
                message: "ไม่พบไฟล์ในระบบจัดเก็บ"
            });
        }

        if (entryStat.isSymbolicLink()) {
            return res.status(400).json({
                success: false,
                message: "เส้นทางไฟล์ไม่ปลอดภัย"
            });
        }

        // Open file descriptor to mitigate TOCTOU risk: once we hold the fd,
        // even if the path is replaced after the check, we read from the
        // original file descriptor, not the (possibly new) path.
        let fd;
        try {
            fd = fs.openSync(filePath, 'r');
        } catch (err) {
            return res.status(404).json({
                success: false,
                message: "ไม่พบไฟล์ในระบบจัดเก็บ"
            });
        }

        // Verify the opened file descriptor is a regular file
        let fdStat;
        try {
            fdStat = fs.fstatSync(fd);
            if (!fdStat.isFile()) {
                fs.closeSync(fd);
                return res.status(404).json({
                    success: false,
                    message: "ไม่พบไฟล์ในระบบจัดเก็บ"
                });
            }
        } catch (err) {
            fs.closeSync(fd);
            return res.status(404).json({
                success: false,
                message: "ไม่พบไฟล์ในระบบจัดเก็บ"
            });
        }

        // Verify real resolved path is within Canonical Storage.
        // openSync() on Windows follows symlinks/junctions, so if the path was
        // replaced after lstatSync() check, openSync could have opened a file
        // outside storage. realpathSync() reveals the true target path.
        let realPath;
        try {
            realPath = fs.realpathSync(filePath);
        } catch (err) {
            fs.closeSync(fd);
            return res.status(404).json({
                success: false,
                message: "ไม่พบไฟล์ในระบบจัดเก็บ"
            });
        }

        if (
            !realPath.startsWith(resolvedRoot + path.sep) &&
            realPath !== resolvedRoot
        ) {
            fs.closeSync(fd);
            return res.status(400).json({
                success: false,
                message: "เส้นทางไฟล์ไม่ปลอดภัย"
            });
        }

        // Set response headers
        const ext = path.extname(filename).toLowerCase();
        const contentType = MIME_TYPES[ext] || "application/octet-stream";

        res.setHeader("Content-Type", contentType);
        res.setHeader(
            "Content-Disposition",
            `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`
        );
        res.setHeader("Content-Length", fdStat.size);

        // Stream file to response from file descriptor (autoClose releases fd)
        const stream = fs.createReadStream(null, { fd: fd, autoClose: true });

        stream.on("error", (err) => {
            console.error("Download stream error:", err.message);
            if (!res.headersSent) {
                res.status(500).json({
                    success: false,
                    message: "ไม่สามารถอ่านไฟล์ได้"
                });
            } else {
                res.end();
            }
        });

        // Record download metric only after successful send
        res.on("finish", () => {
            documentModel.incrementDownloads(id).catch(() => {});
        });

        stream.pipe(res);
    } catch (error) {
        console.error("downloadDocument error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถดาวน์โหลดไฟล์ได้"
        });
    }
}

/**
 * POST /api/documents/:id/metrics
 * บันทึกเมตริกการใช้งานเอกสาร (views / downloads)
 */
async function recordMetrics(req, res) {
    try {
        const { id } = req.params;
        const { metric } = req.body;

        if (!id || isNaN(parseInt(id, 10))) {
            return res.status(400).json({
                success: false,
                message: "รหัสเอกสารไม่ถูกต้อง"
            });
        }

        const validMetrics = ["view", "download"];
        if (metric && !validMetrics.includes(metric)) {
            return res.status(400).json({
                success: false,
                message: "ประเภทเมตริกไม่ถูกต้อง ต้องเป็น 'view' หรือ 'download'"
            });
        }

        if (metric === "download") {
            await documentModel.incrementDownloads(id);
        } else {
            // Default: increment views
            await documentModel.incrementViews(id);
        }

        res.json({
            success: true,
            message: "บันทึกเมตริกเรียบร้อยแล้ว"
        });
    } catch (error) {
        console.error("recordMetrics error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถบันทึกเมตริกได้"
        });
    }
}

module.exports = {
    listDocuments,
    getDocumentById,
    downloadDocument,
    recordMetrics
};