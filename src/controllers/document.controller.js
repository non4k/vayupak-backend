'use strict';

const fs = require("fs");
const path = require("path");

const documentModel = require("../models/document.model");
const pool = require("../config/database");
const { verifyToken } = require("./auth.controller");
const { logAudit } = require("../utils/audit");
const { extractTextFromFile, summarizeThaiOfficialDoc, summarizeThaiOfficialDocSmart } = require("../utils/summarizer");

function decodeUploadedFilename(name) {
    if (!name) return "";
    if (!/[\u0E00-\u0E7F]/.test(name) && /[\x80-\xFF]/.test(name)) {
        try {
            const decoded = Buffer.from(name, "latin1").toString("utf8");
            if (/[\u0E00-\u0E7F]/.test(decoded) && !decoded.includes("\uFFFD")) {
                return decoded;
            }
        } catch (_) {}
    }
    return name;
}

async function saveUploadedFileToStorage(file) {
    if (!file || !file.buffer) return null;
    await fs.promises.mkdir(STORAGE_ROOT, { recursive: true });
    const originalName = decodeUploadedFilename(file.originalname) || ".pdf";
    const ext = path.extname(originalName).toLowerCase() || ".pdf";
    const safeName = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`;
    const fullPath = path.join(STORAGE_ROOT, safeName);
    await fs.promises.writeFile(fullPath, file.buffer);
    return {
        filename: originalName || safeName,
        file_path: safeName,
        ext: ext.replace(/^\./, ""),
        size: file.size || file.buffer.length
    };
}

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
        const { page, limit, search, category, department, uploader_department, urgency, date, sort, published, created_by, approval_status, vayupak_only } = req.query;
        const viewer = await getAuthenticatedUser(req);

        const publishedFilter = published === "true"
            ? true
            : published === "false"
                ? false
                : published === "scheduled"
                    ? "scheduled"
                    : undefined;

        const result = await documentModel.findAll({
            page: page ? parseInt(page, 10) : 1,
            limit: limit ? parseInt(limit, 10) : 8,
            search: search || "",
            category: category || "all",
            department: department || "all",
            uploader_department: uploader_department || undefined,
            urgency: urgency || "all",
            date: date || "",
            sort: sort || "date-desc",
            published: publishedFilter,
            created_by: created_by !== undefined ? created_by : undefined,
            approval_status: approval_status || undefined,
            vayupak_only: (vayupak_only === "true" || vayupak_only === "1")
                ? true
                : (vayupak_only === "false" || vayupak_only === "0")
                    ? false
                    : undefined,
            viewer
        });

        res.json({
            success: true,
            data: result.data,
            stats: result.stats,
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

        const viewer = await getAuthenticatedUser(req);
        if (!canUserViewDocument(viewer, document)) {
            return res.status(404).json({
                success: false,
                message: "ไม่พบเอกสารที่ระบุ"
            });
        }

        // On-demand offline/private-AI summary from stored PDF/DOCX if description is empty or placeholder
        const curDesc = (document.description || document.text || "").trim();
        const isEmptySummary = !curDesc || (/• ใคร:\s*-/.test(curDesc) && /• ทำอะไร:\s*-/.test(curDesc));
        if (isEmptySummary && document.file_path) {
            try {
                const fileNameOnDisk = path.basename(String(document.file_path));
                const fullPath = path.resolve(STORAGE_ROOT, fileNameOnDisk);
                if (fullPath.startsWith(STORAGE_ROOT) && fs.existsSync(fullPath)) {
                    const buf = await fs.promises.readFile(fullPath);
                    const extracted = await extractTextFromFile(buf, fileNameOnDisk);
                    if (!extracted.isScanned && extracted.text) {
                        const sum = await summarizeThaiOfficialDocSmart(extracted, document.filename || document.title);
                        if (sum.summary) {
                            document.description = sum.summary;
                            document.text = sum.summary;
                            await pool.query(
                                "UPDATE documents SET description = $1, text = $1 WHERE id = $2",
                                [sum.summary, document.id]
                            );
                        }
                    }
                }
            } catch (sumErr) {
                console.warn("on-demand summarize error:", sumErr.message);
            }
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

        const viewer = await getAuthenticatedUser(req);
        if (!canUserViewDocument(viewer, document)) {
            return res.status(404).json({
                success: false,
                message: "ไม่พบเอกสารที่ระบุ"
            });
        }

        if (document.doc_type !== "file" && document.doc_type !== "both") {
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
        const isInline = req.query.inline === "1" || req.query.preview === "1";
        const dispositionType = isInline ? "inline" : "attachment";

        const rawTitle = (document.title || "").trim();
        const safeTitle = rawTitle.replace(/[\\/:*?"<>|\r\n]+/g, "_").slice(0, 180);
        const downloadName = safeTitle
            ? (safeTitle.toLowerCase().endsWith(ext) ? safeTitle : `${safeTitle}${ext}`)
            : filename;
        const asciiFallback = downloadName.replace(/[^\x20-\x7E]/g, "_") || `document${ext}`;

        res.setHeader("Content-Type", contentType);
        res.setHeader(
            "Content-Disposition",
            `${dispositionType}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(downloadName)}`
        );
        if (isInline) {
            res.removeHeader("X-Frame-Options");
            res.setHeader("Content-Security-Policy", "frame-ancestors *");
        }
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

async function getAuthenticatedUser(req) {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ")
        ? authHeader.slice(7).trim()
        : (req.query && req.query.token ? String(req.query.token).trim() : "");
    const payload = verifyToken(token);
    if (!payload) return null;

    const result = await pool.query(
        `SELECT id, legacy_id, username, name, department, role, status, active, block
         FROM users WHERE id = $1 LIMIT 1`,
        [payload.id]
    );
    const u = result.rows[0];
    if (!u || u.status !== "active" || u.active === false || u.block === true) return null;
    return u;
}

function isDocumentLive(doc) {
    if (!doc || doc.is_published !== true) return false;
    if (doc.approval_status && doc.approval_status !== "approved") return false;
    if (!doc.publish_start) return true;
    const startMs = new Date(doc.publish_start).getTime();
    if (Number.isNaN(startMs)) return true;
    return startMs <= Date.now();
}

function canUserViewDocument(viewer, doc) {
    if (!doc) return false;
    if (isDocumentLive(doc)) return true;
    if (!viewer) return false;
    const isOwnerById = viewer.legacy_id != null && doc.created_by != null && Number(doc.created_by) === Number(viewer.legacy_id);
    if (isOwnerById) return true;
    if (
        viewer.role === "director" &&
        viewer.department &&
        doc.uploader_department &&
        String(viewer.department).trim() === String(doc.uploader_department).trim()
    ) {
        if (["pending", "revision"].includes(doc.approval_status)) {
            return true;
        }
        const isApprovedFutureScheduled =
            doc.approval_status === "approved" &&
            doc.is_published === true &&
            doc.publish_start &&
            new Date(doc.publish_start).getTime() > Date.now();
        const wentThroughDirector =
            (viewer.legacy_id != null && doc.updated_by != null && Number(doc.updated_by) === Number(viewer.legacy_id)) ||
            Boolean(doc.director_note && String(doc.director_note).trim() !== "");
        if (isApprovedFutureScheduled && wentThroughDirector) {
            return true;
        }
    }
    return false;
}

function canUserModifyDocument(user, doc) {
    if (!user || !doc) return false;
    if (user.role === "superadmin") return true;
    const isOwnerById = user.legacy_id != null && doc.created_by != null && Number(doc.created_by) === Number(user.legacy_id);
    const displayName = user.name || user.full_name;
    const isOwnerByName = Boolean(
        doc.uploader_name &&
        ((displayName && doc.uploader_name.trim() === displayName.trim()) ||
         (user.username && doc.uploader_name.trim() === user.username.trim()))
    );
    const ownerDept = (doc.uploader_department && String(doc.uploader_department).trim())
        || (!doc.created_by && doc.department ? String(doc.department).trim() : "");
    const isSameDept = Boolean(user.department && ownerDept && user.department.trim() === ownerDept);
    return isOwnerById || isOwnerByName || isSameDept;
}

/**
 * PUT /api/documents/:id
 * แก้ไขเอกสาร (superadmin แก้ได้ทุกไฟล์; admin/director แก้ได้เฉพาะส่วนงานตัวเองหรือไฟล์ที่ตนเองเพิ่ม)
 */
async function updateDocument(req, res) {
    try {
        const user = await getAuthenticatedUser(req);
        if (!user) {
            return res.status(401).json({
                success: false,
                message: "กรุณาเข้าสู่ระบบก่อนดำเนินการ"
            });
        }

        const { id } = req.params;
        if (!id || isNaN(parseInt(id, 10))) {
            return res.status(400).json({
                success: false,
                message: "รหัสเอกสารไม่ถูกต้อง"
            });
        }

        const existing = await documentModel.findById(id);
        if (!existing) {
            return res.status(404).json({
                success: false,
                message: "ไม่พบเอกสารที่ระบุ"
            });
        }

        if (!canUserViewDocument(user, existing) || !canUserModifyDocument(user, existing)) {
            return res.status(403).json({
                success: false,
                message: "ไม่มีสิทธิ์แก้ไขเอกสารนอกส่วนงานของท่านหรือที่ผู้อื่นเป็นผู้เพิ่ม"
            });
        }

        const body = req.body || {};
        if (
            existing.approval_status === "pending" &&
            body.approval_status === "approved" &&
            !["director", "superadmin"].includes(user.role)
        ) {
            return res.status(403).json({
                success: false,
                message: "เฉพาะ ผอ.ส่วน หรือซุปเปอร์แอดมินเท่านั้นที่อนุมัติเอกสารที่รอพิจารณาได้"
            });
        }
        const savedFile = req.file ? await saveUploadedFileToStorage(req.file) : null;
        const updated = await documentModel.updateById(id, {
            title: body.title,
            doc_no: body.doc_no,
            description: body.description,
            note: body.note,
            director_note: body.director_note,
            approval_status: body.approval_status,
            urgency: body.urgency,
            doc_type: body.doc_type,
            link_url: body.link_url,
            period: body.period !== undefined ? (body.period ? String(body.period).trim() : null) : undefined,
            date_th: body.date_th !== undefined ? (body.date_th ? String(body.date_th).trim() : null) : undefined,
            doc_date: body.doc_date !== undefined ? (body.doc_date ? String(body.doc_date).trim() : null) : undefined,
            is_published: body.is_published !== undefined ? (body.is_published === true || body.is_published === "true") : undefined,
            is_pinned: body.is_pinned !== undefined ? (body.is_pinned === true || body.is_pinned === "true") : undefined,
            publish_vayupak: body.publish_vayupak !== undefined ? (body.publish_vayupak === true || body.publish_vayupak === "true") : undefined,
            publish_start: body.publish_start !== undefined ? (body.publish_start ? String(body.publish_start).trim() : null) : undefined,
            category: body.category,
            sub_category: body.sub_category,
            department: body.department,
            ...(savedFile ? {
                filename: savedFile.filename,
                file_path: savedFile.file_path,
                ext: savedFile.ext,
                size: savedFile.size
            } : {}),
            updated_by: user.legacy_id || null
        });

        await logAudit(req, {
            user,
            action: (existing.is_published === false && updated.is_published === true) ? "อนุมัติ/เผยแพร่หนังสือเวียน" : "แก้ไขหนังสือเวียน",
            target_type: "document",
            target_id: updated.id,
            target_name: updated.title,
            status: "success",
            before_data: {
                "ชื่อหนังสือ": existing.title,
                "เลขที่หนังสือ": existing.doc_no || "-",
                "หมวดหมู่": existing.category || "-",
                "หน่วยงาน": existing.department || "-",
                "สถานะเผยแพร่": existing.is_published ? "เผยแพร่" : "ฉบับร่าง"
            },
            after_data: {
                "ชื่อหนังสือ": updated.title,
                "เลขที่หนังสือ": updated.doc_no || "-",
                "หมวดหมู่": updated.category || "-",
                "หน่วยงาน": updated.department || "-",
                "สถานะเผยแพร่": updated.is_published ? "เผยแพร่" : "ฉบับร่าง"
            }
        });

        res.json({
            success: true,
            data: updated,
            message: "บันทึกการแก้ไขเอกสารเรียบร้อยแล้ว"
        });
    } catch (error) {
        console.error("updateDocument error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถแก้ไขเอกสารได้"
        });
    }
}

/**
 * DELETE /api/documents/:id
 * ลบเอกสารแบบ soft delete
 */
async function deleteDocument(req, res) {
    try {
        const user = await getAuthenticatedUser(req);
        if (!user) {
            return res.status(401).json({
                success: false,
                message: "กรุณาเข้าสู่ระบบก่อนดำเนินการ"
            });
        }

        const { id } = req.params;
        if (!id || isNaN(parseInt(id, 10))) {
            return res.status(400).json({
                success: false,
                message: "รหัสเอกสารไม่ถูกต้อง"
            });
        }

        const existing = await documentModel.findById(id);
        if (!existing) {
            return res.status(404).json({
                success: false,
                message: "ไม่พบเอกสารที่ระบุ"
            });
        }

        if (!canUserViewDocument(user, existing) || !canUserModifyDocument(user, existing)) {
            return res.status(403).json({
                success: false,
                message: "ไม่มีสิทธิ์ลบเอกสารนอกส่วนงานของท่านหรือที่ผู้อื่นเป็นผู้เพิ่ม"
            });
        }

        await documentModel.softDeleteById(id, user.legacy_id || null);
        await logAudit(req, {
            user,
            action: "ลบหนังสือเวียน",
            target_type: "document",
            target_id: existing.id,
            target_name: existing.title,
            status: "success",
            before_data: {
                "ชื่อหนังสือ": existing.title,
                "เลขที่หนังสือ": existing.doc_no || "-",
                "หมวดหมู่": existing.category || "-"
            }
        });
        res.json({
            success: true,
            message: "ลบเอกสารเรียบร้อยแล้ว"
        });
    } catch (error) {
        console.error("deleteDocument error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถลบเอกสารได้"
        });
    }
}

/**
 * POST /api/documents
 * เพิ่มเอกสารใหม่เข้าสู่ระบบ (ต้องยืนยันตัวตน)
 */
async function createDocument(req, res) {
    try {
        const user = await getAuthenticatedUser(req);
        if (!user) {
            return res.status(401).json({
                success: false,
                message: "กรุณาเข้าสู่ระบบก่อนดำเนินการ"
            });
        }

        const body = req.body || {};
        if (!body.title || !String(body.title).trim()) {
            return res.status(400).json({
                success: false,
                message: "กรุณากรอกชื่อเรื่องเอกสาร"
            });
        }

        const docType = ["file", "link", "both"].includes(String(body.doc_type || "").trim())
            ? String(body.doc_type).trim()
            : "file";
        const cleanLinkUrl = body.link_url ? String(body.link_url).trim() : "";

        if ((docType === "file" || docType === "both") && !req.file) {
            return res.status(400).json({
                success: false,
                message: "กรุณาอัปโหลดไฟล์เอกสารก่อนบันทึกข้อมูล"
            });
        }
        if ((docType === "link" || docType === "both") && !cleanLinkUrl) {
            return res.status(400).json({
                success: false,
                message: "กรุณาระบุลิงก์เอกสาร (URL) ก่อนบันทึกข้อมูล"
            });
        }
        if (cleanLinkUrl && !/^https?:\/\/.+/i.test(cleanLinkUrl)) {
            return res.status(400).json({
                success: false,
                message: "รูปแบบลิงก์เอกสาร (URL) ไม่ถูกต้อง กรุณาขึ้นต้นด้วย http:// หรือ https://"
            });
        }

        let creatorLegacyId = user.legacy_id;
        if (creatorLegacyId == null) {
            if (/^\d+$/.test(String(user.id))) {
                creatorLegacyId = Number(user.id);
                await pool.query("UPDATE users SET legacy_id = $1 WHERE id = $2 AND legacy_id IS NULL", [creatorLegacyId, user.id]).catch(() => {});
            } else {
                const assignRes = await pool.query(
                    "UPDATE users SET legacy_id = (SELECT GREATEST(COALESCE(MAX(legacy_id), 0), 1000) + 1 FROM users) WHERE id = $1 AND legacy_id IS NULL RETURNING legacy_id",
                    [user.id]
                );
                if (assignRes.rows.length > 0) {
                    creatorLegacyId = assignRes.rows[0].legacy_id;
                }
            }
        }

        const savedFile = req.file ? await saveUploadedFileToStorage(req.file) : null;
        const created = await documentModel.createDoc({
            title: String(body.title).trim(),
            doc_no: body.doc_no ? String(body.doc_no).trim() : null,
            description: body.description ? String(body.description).trim() : null,
            note: body.note ? String(body.note).trim() : null,
            approval_status: body.approval_status ? String(body.approval_status).trim() : null,
            urgency: body.urgency || "ปกติ",
            doc_type: docType,
            link_url: cleanLinkUrl || null,
            period: body.period ? String(body.period).trim() : null,
            date_th: body.date_th ? String(body.date_th).trim() : null,
            doc_date: body.doc_date ? String(body.doc_date).trim() : null,
            filename: savedFile ? savedFile.filename : (body.filename ? String(body.filename).trim() : null),
            file_path: savedFile ? savedFile.file_path : null,
            ext: savedFile ? savedFile.ext : null,
            size: savedFile ? savedFile.size : null,
            is_published: body.is_published !== undefined ? (body.is_published === true || body.is_published === "true") : true,
            is_pinned: body.is_pinned === true || body.is_pinned === "true",
            publish_vayupak: body.publish_vayupak === true || body.publish_vayupak === "true",
            publish_start: body.publish_start ? String(body.publish_start).trim() : null,
            category: body.category || null,
            sub_category: body.sub_category ? String(body.sub_category).trim() : null,
            department: body.department || user.department || null,
            created_by: creatorLegacyId || null
        });

        await logAudit(req, {
            user,
            action: "เพิ่มหนังสือเวียน",
            target_type: "document",
            target_id: created.id,
            target_name: created.title,
            status: "success",
            after_data: {
                "ชื่อหนังสือ": created.title,
                "เลขที่หนังสือ": created.doc_no || "-",
                "หมวดหมู่": created.category || "-",
                "หน่วยงาน": created.department || "-",
                "สถานะเผยแพร่": created.is_published ? "เผยแพร่" : "ฉบับร่าง"
            }
        });

        res.status(201).json({
            success: true,
            data: created,
            message: "เพิ่มเอกสารใหม่เรียบร้อยแล้ว"
        });
    } catch (error) {
        console.error("createDocument error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถเพิ่มเอกสารได้"
        });
    }
}

/**
 * POST /api/documents/summarize
 * สกัดข้อความและสรุปใจความเอกสารแบบ 100% Offline ภายในเครื่อง
 */
async function summarizeDocument(req, res) {
    try {
        const user = await getAuthenticatedUser(req);
        if (!user) {
            return res.status(401).json({ success: false, message: "กรุณาเข้าสู่ระบบก่อนดำเนินการ" });
        }
        if (!req.file || !req.file.buffer) {
            return res.status(400).json({ success: false, message: "กรุณาแนบไฟล์เอกสาร (PDF หรือ DOCX)" });
        }

        const originalName = decodeUploadedFilename(req.file.originalname);
        const extracted = await extractTextFromFile(req.file.buffer, originalName);
        if (extracted.isScanned) {
            return res.json({
                success: true,
                data: {
                    summary: "",
                    suggested_title: originalName.replace(/\.[^/.]+$/, ""),
                    doc_no: "",
                    is_scanned: true,
                    page_count: extracted.pageCount
                },
                message: "ไฟล์นี้เป็นเอกสารภาพสแกน (ไม่มีข้อความดิจิทัล) กรุณากรอกสาระสำคัญด้วยตนเอง"
            });
        }

        const result = await summarizeThaiOfficialDocSmart(extracted, originalName);
        res.json({
            success: true,
            data: {
                summary: result.summary,
                suggested_title: result.suggestedTitle,
                doc_no: result.docNo,
                doc_date: result.docDate || "",
                doc_date_th: result.docDateTh || "",
                period: result.period || "",
                is_scanned: false,
                used_ocr: Boolean(extracted.usedOcr),
                extraction_method: result.method,
                privacy_mode: result.privacyMode,
                page_count: extracted.pageCount
            },
            message: extracted.usedOcr
                ? "สกัดข้อความด้วย OCR และสรุปใจความสำคัญเรียบร้อยแล้ว (แนะนำให้ตรวจสอบตัวเลข/วันที่อีกครั้ง)"
                : "สรุปใจความสำคัญจากเนื้อหาเอกสารเรียบร้อยแล้ว"
        });
    } catch (error) {
        console.error("summarizeDocument error:", error.message);
        res.status(500).json({
            success: false,
            message: "ไม่สามารถอ่านและสรุปใจความจากไฟล์นี้ได้"
        });
    }
}

async function listTrashDocuments(req, res) {
    try {
        const user = await getAuthenticatedUser(req);
        if (!user) {
            return res.status(401).json({ success: false, message: "กรุณาเข้าสู่ระบบก่อนดำเนินการ" });
        }
        const rows = await documentModel.findTrash({
            isSuperAdmin: user.role === "superadmin",
            department: user.department,
            legacyId: user.legacy_id
        });
        res.json({ success: true, data: rows });
    } catch (error) {
        console.error("listTrashDocuments error:", error.message);
        res.status(500).json({ success: false, message: "ไม่สามารถดึงรายการถังขยะได้" });
    }
}

async function restoreDocument(req, res) {
    try {
        const user = await getAuthenticatedUser(req);
        if (!user) {
            return res.status(401).json({ success: false, message: "กรุณาเข้าสู่ระบบก่อนดำเนินการ" });
        }
        const { id } = req.params;
        if (!id || isNaN(parseInt(id, 10))) {
            return res.status(400).json({ success: false, message: "รหัสเอกสารไม่ถูกต้อง" });
        }
        const existing = await documentModel.findByIdIncludingTrash(id);
        if (!existing || !existing.deleted_at) {
            return res.status(404).json({ success: false, message: "ไม่พบเอกสารในถังขยะ" });
        }
        if (!canUserModifyDocument(user, existing)) {
            return res.status(403).json({ success: false, message: "ไม่มีสิทธิ์กู้คืนเอกสารนอกส่วนงานของท่าน" });
        }
        await documentModel.restoreById(id);
        const restored = await documentModel.findById(id);
        res.json({ success: true, data: restored, message: "กู้คืนเอกสารเรียบร้อยแล้ว" });
    } catch (error) {
        console.error("restoreDocument error:", error.message);
        res.status(500).json({ success: false, message: "ไม่สามารถกู้คืนเอกสารได้" });
    }
}

async function permanentDeleteDocument(req, res) {
    try {
        const user = await getAuthenticatedUser(req);
        if (!user) {
            return res.status(401).json({ success: false, message: "กรุณาเข้าสู่ระบบก่อนดำเนินการ" });
        }
        const { id } = req.params;
        if (!id || isNaN(parseInt(id, 10))) {
            return res.status(400).json({ success: false, message: "รหัสเอกสารไม่ถูกต้อง" });
        }
        const existing = await documentModel.findByIdIncludingTrash(id);
        if (!existing || !existing.deleted_at) {
            return res.status(404).json({ success: false, message: "ไม่พบเอกสารในถังขยะ" });
        }
        if (!canUserModifyDocument(user, existing)) {
            return res.status(403).json({ success: false, message: "ไม่มีสิทธิ์ลบเอกสารนอกส่วนงานของท่าน" });
        }
        const deleted = await documentModel.permanentDeleteById(id);
        if (deleted && deleted.file_path) {
            const safeBase = path.basename(String(deleted.file_path));
            const fullPath = path.resolve(STORAGE_ROOT, safeBase);
            if (fullPath.startsWith(STORAGE_ROOT) && fs.existsSync(fullPath)) {
                await fs.promises.unlink(fullPath).catch(() => {});
            }
        }
        res.json({ success: true, message: "ลบเอกสารอย่างถาวรเรียบร้อยแล้ว" });
    } catch (error) {
        console.error("permanentDeleteDocument error:", error.message);
        res.status(500).json({ success: false, message: "ไม่สามารถลบเอกสารอย่างถาวรได้" });
    }
}

module.exports = {
    listDocuments,
    getDocumentById,
    downloadDocument,
    recordMetrics,
    createDocument,
    updateDocument,
    deleteDocument,
    listTrashDocuments,
    restoreDocument,
    permanentDeleteDocument,
    summarizeDocument
};