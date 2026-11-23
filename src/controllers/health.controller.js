const pool = require("../config/database");

/**
 * Basic health check endpoint
 * GET /api/health
 */
const healthCheck = (req, res) => {
    res.json({
        success: true,
        message: "Vayupak Backend is running",
        timestamp: new Date().toISOString()
    });
};

/**
 * Database health check endpoint
 * GET /api/health/db
 */
const dbHealthCheck = async (req, res) => {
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
};

module.exports = {
    healthCheck,
    dbHealthCheck
};