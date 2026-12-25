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

// ThaiLLM AI + Official data.go.th DB endpoint: resolve ministry & department
app.post("/api/ai/resolve-ministry", async (req, res) => {
  try {
    const query = String(req.body?.query || "").trim();
    if (!query || query.length < 2) {
      return res.status(400).json({ success: false, message: "กรุณาระบุชื่อหน่วยงาน" });
    }

    // 1. Check official data.go.th government_agencies table first
    const dbRes = await pool.query(
      `SELECT org_name_thai, ministry_name_thai
       FROM government_agencies
       WHERE org_name_thai ILIKE $1 OR org_name_abbr ILIKE $2
       ORDER BY (org_name_thai = $3) DESC, LENGTH(org_name_thai) ASC
       LIMIT 1`,
      [`%${query}%`, query, query]
    );
    if (dbRes.rows.length > 0) {
      return res.json({
        success: true,
        data: {
          ministry: dbRes.rows[0].ministry_name_thai,
          department: dbRes.rows[0].org_name_thai,
          source: "data.go.th"
        }
      });
    }

    // 2. Fallback to ThaiLLM AI if not found in official table
    const apiKey = process.env.THAILLM_API_KEY || "xH2WgLhouokERmgezawErzVglmHZ5pyH";
    const resp = await fetch("http://thaillm.or.th/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: "openthaigpt-thaillm-8b-instruct-v7.2",
        messages: [
          {
            role: "system",
            content: "คุณคือผู้เชี่ยวชาญโครงสร้างระบบราชการไทย ตอบเป็น JSON เท่านั้นในรูปแบบ {\"ministry\": \"ชื่อกระทรวงหรือหน่วยงานอิสระ\", \"department\": \"ชื่อกรมหรือหน่วยงานหลักที่สังกัด\"} โดยไม่ต้องมีคำอธิบายอื่น"
          },
          {
            role: "user",
            content: `หน่วยงาน "${query}" สังกัดกระทรวงและกรมใดในประเทศไทย? ตอบเป็น JSON เท่านั้น`
          }
        ],
        max_tokens: 1024,
        temperature: 0
      })
    });
    const data = await resp.json();
    const rawText = String(data?.choices?.[0]?.message?.content || "")
      .replace(/<think>[\s\S]*?<\/think>/gi, "")
      .trim();
    let parsed = null;
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try { parsed = JSON.parse(jsonMatch[0]); } catch (_) {}
    }
    return res.json({
      success: true,
      data: parsed || { ministry: "", department: "", raw: rawText }
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || "AI lookup failed" });
  }
});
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