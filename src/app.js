const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const healthRoutes = require("./routes/health.routes");
const documentRoutes = require("./routes/document.routes");
const categoryRoutes = require("./routes/category.routes");
const departmentRoutes = require("./routes/department.routes");
const authRoutes = require("./routes/auth.routes");
const auditRoutes = require("./routes/audit.routes");

const app = express();

// Security middleware
app.disable("x-powered-by");
app.use(helmet());
app.use(cors());

// Body parser with 2MB limit
app.use(express.json({ limit: "2mb" }));

// API routes (v1 for frontend contract + legacy /api for backward compatibility)
app.use("/api", healthRoutes);
app.use("/api", documentRoutes);
app.use("/api", categoryRoutes);
app.use("/api", departmentRoutes);
app.use("/api/auth", authRoutes);
app.use("/api", auditRoutes);
app.use("/api/v1", healthRoutes);
app.use("/api/v1", documentRoutes);
app.use("/api/v1", categoryRoutes);
app.use("/api/v1", departmentRoutes);
app.use("/api/v1/auth", authRoutes);

// System settings: pin duration (days)
const pool = require("./config/database");
const { verifyToken } = require("./controllers/auth.controller");

app.get("/api/settings/pin-duration", async (req, res) => {
    try {
        const r = await pool.query("SELECT value FROM system_settings WHERE key = 'pin_duration_days' LIMIT 1");
        const days = r.rows[0] ? parseInt(r.rows[0].value, 10) : 30;
        res.json({ success: true, pin_duration_days: Number.isFinite(days) ? days : 30 });
    } catch (err) {
        res.json({ success: true, pin_duration_days: 30 });
    }
});

app.put("/api/settings/pin-duration", async (req, res) => {
    try {
        const authHeader = req.headers.authorization || "";
        const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
        const payload = token ? verifyToken(token) : null;
        if (!payload || !payload.id) {
            return res.status(401).json({ success: false, message: "กรุณาเข้าสู่ระบบก่อนดำเนินการ" });
        }
        const uRes = await pool.query("SELECT role FROM users WHERE id = $1 LIMIT 1", [payload.id]);
        if (!uRes.rows[0] || uRes.rows[0].role !== "superadmin") {
            return res.status(403).json({ success: false, message: "เฉพาะ Super Admin เท่านั้น" });
        }
        const days = parseInt(req.body?.pin_duration_days, 10);
        if (!Number.isFinite(days) || days < 0 || days > 3650) {
            return res.status(400).json({ success: false, message: "กรุณาระบุจำนวนวัน (0 - 3650)" });
        }
        await pool.query(
            `INSERT INTO system_settings (key, value, updated_at)
             VALUES ('pin_duration_days', $1, CURRENT_TIMESTAMP)
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
            [String(days)]
        );
        res.json({ success: true, pin_duration_days: days, message: "บันทึกระยะเวลาปักหมุดเรียบร้อยแล้ว" });
    } catch (err) {
        console.error("PUT /api/settings/pin-duration error:", err.message);
        res.status(500).json({ success: false, message: "ไม่สามารถบันทึกการตั้งค่าได้" });
    }
});

// Centralized error handling middleware
app.use((err, req, res, next) => {
    console.error("Unhandled error:", err.message);

    // Don't expose stack traces or internal details in production
    const isDevelopment = process.env.NODE_ENV !== "production";

    res.status(err.status || 500).json({
        success: false,
        message: err.message || "Internal server error",
        ...(isDevelopment && { stack: err.stack })
    });
});

// 404 handler for unmatched routes
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: "Route not found"
    });
});

module.exports = app;