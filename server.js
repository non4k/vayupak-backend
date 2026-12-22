const fs = require("fs");
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, ".env") });
const pool = require("./src/config/database");
const app = require("./src/app");

const PORT = Number(process.env.PORT || 3000);

// Apply migration on startup (idempotent: IF NOT EXISTS prevents errors if tables already exist)
async function applyMigration() {
    try {
        const sql = fs.readFileSync(
            path.join(__dirname, "database/migrations/001_initial_schema.sql"),
            "utf8"
        );
        await pool.query(sql);
        console.log("Migration applied successfully");
    } catch (err) {
        console.log("Migration note:", err.message);
    }
    // Pool stays open for the server to handle requests
}

applyMigration()
    .then(() => {
        // Start server on localhost only
        app.listen(PORT, "127.0.0.1", () => {
            console.log("------------------------------------");
            console.log("Vayupak Backend Started");
            console.log(`URL: http://127.0.0.1:${PORT}`);
            console.log("------------------------------------");
        });
    })
    .catch((err) => {
        console.error("Startup error:", err.message);
        process.exit(1);
    });