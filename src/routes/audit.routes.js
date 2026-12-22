'use strict';

const express = require("express");
const auditController = require("../controllers/audit.controller");

const router = express.Router();

// Read-only endpoints for security & audit trail (append-only; no PUT/DELETE allowed)
router.get("/audit/login-logs", auditController.listLoginLogs);
router.get("/audit/logs", auditController.listAuditLogs);
router.get("/audit/my-logs", auditController.listMyAuditLogs);
router.get("/audit/export", auditController.exportAuditExcel);

module.exports = router;
