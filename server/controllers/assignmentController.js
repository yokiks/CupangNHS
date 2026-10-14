import pool from "../config/db.js";

const mapAssignment = (row) => ({
    id: row.id,
    concernId: row.concern_id,
    assignedUserId: row.assigned_user_id,
    assignedUserName: `${row.assigned_first} ${row.assigned_last}`,
    assignedRole: row.assigned_role,
    assignedBy: row.assigned_by,
    assignedByName: `${row.assigner_first} ${row.assigner_last}`,
    assignedAt: row.assigned_at,
    endedAt: row.ended_at,
    reason: row.reason,
    endReason: row.end_reason,
});

const assignmentQuery = `SELECT ca.*,
                                assigned.first_name AS assigned_first, assigned.last_name AS assigned_last,
                                assigner.first_name AS assigner_first, assigner.last_name AS assigner_last
                         FROM concern_assignments ca
                         JOIN users assigned ON ca.assigned_user_id = assigned.id
                         JOIN users assigner ON ca.assigned_by = assigner.id`;

export const getAssignableUsers = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const [rows] = await conn.query(
            `SELECT id, first_name, last_name, role FROM users
             WHERE role = 'guidance_counselor'
               AND (id = ? OR account_status IS NULL OR account_status IN ('active', 'approved'))
             ORDER BY first_name, last_name`
            , [req.user.id]
        );
        return res.json({ assignees: rows.map((row) => ({ id: row.id, firstName: row.first_name, lastName: row.last_name, role: row.role })) });
    } catch (error) {
        console.error("getAssignableUsers error:", error);
        return res.status(500).json({ message: "Unable to load assignees." });
    } finally {
        conn.release();
    }
};

export const getAssignments = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const [concerns] = await conn.query("SELECT id FROM concerns WHERE id = ? LIMIT 1", [req.params.id]);
        if (!concerns.length) return res.status(404).json({ message: "Concern not found." });
        const [rows] = await conn.query(`${assignmentQuery} WHERE ca.concern_id = ? ORDER BY ca.assigned_at DESC, ca.id DESC`, [req.params.id]);
        return res.json({ assignments: rows.map(mapAssignment) });
    } catch (error) {
        console.error("getAssignments error:", error);
        return res.status(500).json({ message: "Unable to fetch assignments." });
    } finally {
        conn.release();
    }
};

export const createAssignment = async (req, res) => {
    const assignedUserId = Number(req.body.assignedUserId);
    const reason = String(req.body.reason || "").trim();
    if (!Number.isInteger(assignedUserId) || assignedUserId <= 0 || !reason || reason.length > 5000) {
        return res.status(400).json({ message: "Select an authorized assignee and record the assignment reason." });
    }
    const conn = await pool.getConnection();
    let transactionStarted = false;
    try {
        const [concerns] = await conn.query("SELECT id, status FROM concerns WHERE id = ? LIMIT 1", [req.params.id]);
        if (!concerns.length) return res.status(404).json({ message: "Concern not found." });
        if (concerns[0].status === "deleted") return res.status(409).json({ message: "Archived concerns cannot be assigned." });
        const [users] = await conn.query("SELECT id, role FROM users WHERE id = ? AND role = 'guidance_counselor' LIMIT 1", [assignedUserId]);
        if (!users.length) return res.status(400).json({ message: "The selected user is not an authorized case assignee." });

        await conn.beginTransaction();
        transactionStarted = true;
        await conn.query(
            `UPDATE concern_assignments SET ended_at = NOW(), end_reason = 'Reassigned by authorized guidance personnel', updated_at = NOW()
             WHERE concern_id = ? AND ended_at IS NULL`,
            [req.params.id]
        );
        const [result] = await conn.query(
            `INSERT INTO concern_assignments
             (concern_id, assigned_user_id, assigned_role, assigned_by, reason)
             VALUES (?, ?, 'guidance_counselor', ?, ?)`,
            [req.params.id, assignedUserId, req.user.id, reason]
        );
        await conn.query(
            "UPDATE concerns SET lifecycle_stage = 'triage', updated_at = NOW() WHERE id = ? AND lifecycle_stage = 'submitted'",
            [req.params.id]
        );
        await conn.commit();
        transactionStarted = false;
        const [rows] = await conn.query(`${assignmentQuery} WHERE ca.id = ?`, [result.insertId]);
        return res.status(201).json({ assignment: mapAssignment(rows[0]) });
    } catch (error) {
        if (transactionStarted) await conn.rollback();
        console.error("createAssignment error:", error);
        return res.status(500).json({ message: "Unable to assign concern." });
    } finally {
        conn.release();
    }
};

export const endAssignment = async (req, res) => {
    const reason = String(req.body.reason || "").trim();
    if (!reason || reason.length > 5000) return res.status(400).json({ message: "An end reason is required." });
    const conn = await pool.getConnection();
    try {
        const [result] = await conn.query(
            `UPDATE concern_assignments SET ended_at = NOW(), end_reason = ?, updated_at = NOW()
             WHERE id = ? AND concern_id = ? AND ended_at IS NULL`,
            [reason, req.params.assignmentId, req.params.id]
        );
        if (!result.affectedRows) return res.status(404).json({ message: "Active assignment not found." });
        return res.json({ message: "Assignment ended." });
    } catch (error) {
        console.error("endAssignment error:", error);
        return res.status(500).json({ message: "Unable to end assignment." });
    } finally {
        conn.release();
    }
};
