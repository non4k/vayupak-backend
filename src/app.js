require("dotenv").config();

const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const healthRoutes = require("./routes/health.routes");
const documentRoutes = require("./routes/document.routes");
const categoryRoutes = require("./routes/category.routes");
const departmentRoutes = require("./routes/department.routes");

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
app.use("/api/v1", healthRoutes);
app.use("/api/v1", documentRoutes);
app.use("/api/v1", categoryRoutes);
app.use("/api/v1", departmentRoutes);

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