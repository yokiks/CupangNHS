import pool from "../config/db.js";

const STATUSES = new Set(["planned", "in_progress", "completed", "cancelled"]);
const clean = (value) => String(value || "").trim();
const map = (row) => ({
    id: row.id, concernId: row.concern_id, interventionType: row.intervention_type,
    plan: row.plan, responsibleUserId: row.responsible_user_id,
    responsibleUserName: `${row.responsible_first} ${row.responsible_last}`,
    targetOutcome: row.target_outcome, safeguards: row.safeguards, startedAt: row.started_at,
    completedAt: row.completed_at, status: row.status, outcome: row.outcome,
    createdBy: row.created_by, createdAt: row.created_at, updatedAt: row.updated_at,
});
const baseQuery = `SELECT ci.*, u.first_name AS responsible_first, u.last_name AS responsible_last
                   FROM concern_interventions ci JOIN users u ON u.id = ci.responsible_user_id`;

export const getInterventions = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const [rows] = await conn.query(`${baseQuery} WHERE ci.concern_id = ? ORDER BY ci.created_at DESC, ci.id DESC`, [req.params.id]);
        return res.json({ interventions: rows.map(map) });
    } catch (error) {
        console.error("getInterventions error:", error);
        return res.status(500).json({ message: "Unable to load interventions." });
    } finally { conn.release(); }
};

export const createIntervention = async (req, res) => {
    const interventionType = clean(req.body.interventionType);
    const plan = clean(req.body.plan);
    const targetOutcome = clean(req.body.targetOutcome);
    const safeguards = clean(req.body.safeguards) || null;
    const responsibleUserId = Number(req.body.responsibleUserId);
    const status = clean(req.body.status) || "planned";
    if (!interventionType || !plan || !targetOutcome || !Number.isInteger(responsibleUserId) || !STATUSES.has(status)) {
        return res.status(400).json({ message: "Intervention type, plan, responsible counselor, target outcome, and valid status are required." });
    }
    if (status === "completed" && !clean(req.body.outcome)) {
        return res.status(400).json({ message: "Record the intervention outcome before completion." });
    }
    const conn = await pool.getConnection();
    try {
        const [concerns] = await conn.query("SELECT id, status FROM concerns WHERE id = ?", [req.params.id]);
        if (!concerns.length) return res.status(404).json({ message: "Concern not found." });
        if (concerns[0].status === "deleted") return res.status(409).json({ message: "Archived concerns cannot receive interventions." });
        const [users] = await conn.query("SELECT id FROM users WHERE id = ? AND role = 'guidance_counselor'", [responsibleUserId]);
        if (!users.length) return res.status(400).json({ message: "Select an authorized responsible counselor." });
        const startedAt = status === "in_progress" || status === "completed" ? new Date() : null;
        const completedAt = status === "completed" ? new Date() : null;
        const [result] = await conn.query(
            `INSERT INTO concern_interventions
             (concern_id, intervention_type, plan, responsible_user_id, target_outcome, safeguards, started_at, completed_at, status, outcome, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [req.params.id, interventionType, plan, responsibleUserId, targetOutcome, safeguards, startedAt, completedAt, status, clean(req.body.outcome) || null, req.user.id]
        );
        if (["in_progress", "completed"].includes(status)) {
            await conn.query("UPDATE concerns SET lifecycle_stage = 'active_intervention', updated_at = NOW() WHERE id = ? AND lifecycle_stage <> 'closed'", [req.params.id]);
        }
        const [rows] = await conn.query(`${baseQuery} WHERE ci.id = ?`, [result.insertId]);
        return res.status(201).json({ intervention: map(rows[0]) });
    } catch (error) {
        console.error("createIntervention error:", error);
        return res.status(500).json({ message: "Unable to create intervention." });
    } finally { conn.release(); }
};

export const updateIntervention = async (req, res) => {
    const status = clean(req.body.status);
    if (!STATUSES.has(status)) return res.status(400).json({ message: "A valid intervention status is required." });
    const outcome = clean(req.body.outcome) || null;
    if (status === "completed" && !outcome) return res.status(400).json({ message: "Record the intervention outcome before completion." });
    const conn = await pool.getConnection();
    try {
        const [result] = await conn.query(
            `UPDATE concern_interventions SET status = ?, outcome = ?,
             started_at = CASE WHEN ? IN ('in_progress','completed') THEN COALESCE(started_at, NOW()) ELSE started_at END,
             completed_at = CASE WHEN ? = 'completed' THEN NOW() ELSE NULL END, updated_at = NOW()
             WHERE id = ? AND concern_id = ?`,
            [status, outcome, status, status, req.params.interventionId, req.params.id]
        );
        if (!result.affectedRows) return res.status(404).json({ message: "Intervention not found." });
        if (["in_progress", "completed"].includes(status)) await conn.query("UPDATE concerns SET lifecycle_stage = 'active_intervention', updated_at = NOW() WHERE id = ? AND lifecycle_stage <> 'closed'", [req.params.id]);
        const [rows] = await conn.query(`${baseQuery} WHERE ci.id = ?`, [req.params.interventionId]);
        return res.json({ intervention: map(rows[0]) });
    } catch (error) {
        console.error("updateIntervention error:", error);
        return res.status(500).json({ message: "Unable to update intervention." });
    } finally { conn.release(); }
};
