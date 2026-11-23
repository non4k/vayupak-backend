const express = require("express");
const { healthCheck, dbHealthCheck } = require("../controllers/health.controller");

const router = express.Router();

// Basic API health check
router.get("/health", healthCheck);

// PostgreSQL connection health check
router.get("/health/db", dbHealthCheck);

module.exports = router;