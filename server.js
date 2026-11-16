require("dotenv").config();

const express = require("express");
const helmet = require("helmet");
const { Pool } = require("pg");

const app = express();

const PORT = Number(process.env.PORT || 3000);

const pool = new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    max: 10,
    connectionTimeoutMillis: 5000
});

app.disable("x-powered-by");
app.use(helmet());
app.use(express.json({ limit: "2mb" }));

// Basic API health check
app.get("/api/health", (req, res) => {
    res.json({
        success: true,
        message: "Vayupak Backend is running",
        timestamp: new Date().toISOString()
    });
});

// PostgreSQL connection health check
app.get("/api/health/db", async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT
                current_database() AS database,
                current_user AS user,
                NOW() AS server_time
        `);

        res.json({
            success: true,
            message: "PostgreSQL connection successful",
            database: result.rows[0].database,
            user: result.rows[0].user,
            server_time: result.rows[0].server_time
        });
    } catch (error) {
        console.error("Database health check failed:", error.message);

        res.status(503).json({
            success: false,
            message: "Database connection failed"
        });
    }
});

// Start server on localhost only
app.listen(PORT, "127.0.0.1", () => {
    console.log("------------------------------------");
    console.log("Vayupak Backend Started");
    console.log(`URL: http://127.0.0.1:${PORT}`);
    console.log("------------------------------------");
});
