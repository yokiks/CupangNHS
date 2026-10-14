import pool from "../config/db.js";

export const requireMutableConcern = async (req, res, next) => {
    const conn = await pool.getConnection();
    try {
        const [rows] = await conn.query(
            "SELECT id, lifecycle_stage, record_state FROM concerns WHERE id = ? LIMIT 1",
            [req.params.id]
        );
        if (!rows.length) return res.status(404).json({ message: "Concern not found." });
        if (rows[0].record_state === "archived") {
            return res.status(409).json({ message: "Archived records are read-only. Return the record from archive before making changes." });
        }
        if (["closed", "withdrawn"].includes(rows[0].lifecycle_stage)) {
            return res.status(409).json({ message: "Closed or withdrawn cases are read-only until formally reopened." });
        }
        if (rows[0].lifecycle_stage === "closure_review") {
            await conn.query("UPDATE concerns SET lifecycle_stage = 'assessed', updated_at = NOW() WHERE id = ?", [req.params.id]);
        }
        return next();
    } catch (error) {
        console.error("requireMutableConcern error:", error);
        return res.status(500).json({ message: "Unable to verify case lifecycle." });
    } finally {
        conn.release();
    }
};
