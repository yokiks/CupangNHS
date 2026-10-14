import "./config/env.js";
import app from "./app.js";
import bcrypt from "bcryptjs";
import pool from "./config/db.js";
import knex from "./db/knex.js";
import { validateProductionSecurityConfig } from "./config/security.js";
import { runFollowUpReminderSweep } from "./services/followUpReminderService.js";

const PORT = process.env.PORT || 5000;

async function ensureGuidanceCounselorAdmin() {
    const username = process.env.GUIDANCE_ADMIN_USERNAME || "CuNHSadmin";
    const password = process.env.GUIDANCE_ADMIN_PASSWORD;
    const firstName = process.env.GUIDANCE_ADMIN_FIRST_NAME || "Guidance";
    const lastName = process.env.GUIDANCE_ADMIN_LAST_NAME || "Counselor";
    const email = process.env.GUIDANCE_ADMIN_EMAIL || "guidance@cupangnhs.com";

    if (!password) {
        console.warn("Guidance counselor bootstrap skipped: GUIDANCE_ADMIN_PASSWORD is not configured.");
        return;
    }

    try {
        const conn = await pool.getConnection();
        try {
            const [rows] = await conn.query(
                "SELECT id FROM users WHERE username = ? OR email = ? LIMIT 1",
                [username, email]
            );
            if (rows.length) {
                console.log("Guidance counselor admin already exists.");
                return;
            }

            const passwordHash = await bcrypt.hash(password, 10);
            await conn.query(
                `INSERT INTO users (first_name, last_name, username, password_hash, role, lrn, email)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [firstName, lastName, username, passwordHash, "guidance_counselor", null, email]
            );

            console.log(`Guidance counselor admin created for username: ${username}`);
        } finally {
            conn.release();
        }
    } catch (error) {
        console.error("Failed to ensure guidance counselor admin:", error);
    }
}

async function startServer() {
    validateProductionSecurityConfig();
    try {
        console.log("Running database migrations...");
        await knex.migrate.latest();
        console.log("Migrations complete.");
    } catch (error) {
        console.error("Migration failed:", error);
        if (error?.name === "MigrationLocked" || /migration table is already locked/i.test(error?.message || "")) {
            console.error("A migration lock may be stale. Confirm no other Cupan server or migration process is running, then run `npm --prefix server run migrate:unlock` once before restarting.");
        }
        throw new Error("Database migration failed; startup stopped to protect data integrity.");
    }

    const server = app.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
        ensureGuidanceCounselorAdmin().catch((error) => console.error("Guidance counselor bootstrap failed:", error.message));
        runFollowUpReminderSweep().catch((error) => console.error("Initial follow-up reminder sweep failed:", error.message));
        const reminderTimer = setInterval(() => {
            runFollowUpReminderSweep().catch((error) => console.error("Follow-up reminder sweep failed:", error.message));
        }, 5 * 60 * 1000);
        reminderTimer.unref?.();
    });

    server.on("error", (error) => {
        if (error.code === "EADDRINUSE") {
            console.error(`Port ${PORT} is already in use. Stop the existing Cupan server process before starting another instance.`);
            process.exitCode = 1;
            return;
        }
        console.error("Server listen error:", error);
        process.exitCode = 1;
    });

    const shutdown = async (signal) => {
        console.log(`${signal} received. Shutting down Cupan server...`);
        server.close(async () => {
            try {
                await knex.destroy();
                await pool.end();
            } finally {
                process.exit(0);
            }
        });
    };
    process.once("SIGTERM", () => shutdown("SIGTERM"));
    process.once("SIGINT", () => shutdown("SIGINT"));
}

startServer().catch((error) => {
    console.error("Server startup failed:", error.message);
    process.exitCode = 1;
});
