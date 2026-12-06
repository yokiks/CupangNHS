import pool from "../config/db.js";
import { getConcernAccess } from "../services/concernAccess.js";
import { calculateDueState, processFollowUpReminders, recordFollowUpEvent, markFollowUpNotificationSent } from "../services/followUpReminderService.js";
import { sendToUser } from "../services/sseManager.js";

const clean = value => String(value || "").trim();
const ACTIVE = new Set(["scheduled", "due"]);
const baseQuery = `SELECT fu.*, c.title, c.user_id AS student_user_id, ca.severity,
                          owner.first_name AS owner_first, owner.last_name AS owner_last,
                          creator.first_name AS creator_first, creator.last_name AS creator_last
                   FROM concern_follow_ups fu
                   JOIN concerns c ON c.id = fu.concern_id
                   LEFT JOIN concern_assessments ca ON ca.concern_id = c.id
                   LEFT JOIN users owner ON owner.id = fu.assigned_owner_id
                   LEFT JOIN users creator ON creator.id = fu.created_by`;

const map = (row, studentSafe = false) => {
    const common = {
        id: row.id, concernId: row.concern_id, dueAt: row.due_at, completedAt: row.completed_at,
        contactType: row.contact_type, status: row.status, dueState: calculateDueState(row),
        studentVisible: Boolean(row.student_visible), studentNote: row.student_note,
        studentResponse: row.student_response || null, studentResponseNote: row.student_response_note || null,
        studentRespondedAt: row.student_responded_at || null,
    };
    if (studentSafe) return common;
    return {
        ...common, concernTitle: row.title, assignedOwnerId: row.assigned_owner_id,
        assignedOwnerName: row.assigned_owner_id ? `${row.owner_first} ${row.owner_last}` : null,
        progressOutcome: row.progress_outcome, remainingRisk: row.remaining_risk,
        nextAction: row.next_action, nextFollowUpAt: row.next_follow_up_at,
        legacyRequirement: Boolean(row.legacy_requirement), severity: row.severity,
        createdByName: row.created_by ? `${row.creator_first} ${row.creator_last}` : null,
        createdAt: row.created_at, updatedAt: row.updated_at,
    };
};

const createNotification = async (conn, userId, concernId, message) => {
    await conn.query(`INSERT INTO notifications (user_id, concern_id, message, type) VALUES (?, ?, ?, 'info')`, [userId, concernId, message]);
    sendToUser(userId, "notification:new", { concernId, message });
};

export const getMyFollowUps = async (req, res) => {
    const queue = clean(req.query.queue) || "all";
    const conn = await pool.getConnection();
    try {
        const [rows] = await conn.query(`${baseQuery}
            WHERE (fu.assigned_owner_id = ? OR (fu.legacy_requirement = 1 AND fu.assigned_owner_id IS NULL))
              AND fu.status NOT IN ('completed','cancelled')
            ORDER BY fu.due_at IS NULL DESC, fu.due_at ASC, fu.id ASC`, [req.user.id]);
        await processFollowUpReminders(conn, rows);
        const mapped = rows.map(row => map(row));
        const filtered = mapped.filter(item => {
            if (queue === "all" || queue === "mine") return true;
            if (queue === "high_risk") return item.severity === "high_risk";
            if (queue === "legacy") return item.dueState === "legacy_unscheduled";
            if (queue === "today") return item.dueState === "due_today";
            return item.dueState === queue;
        });
        const counts = mapped.reduce((result, item) => {
            result[item.dueState] = (result[item.dueState] || 0) + 1;
            if (item.severity === "high_risk") result.high_risk += 1;
            return result;
        }, { due_today: 0, due_soon: 0, overdue: 0, high_risk: 0, legacy_unscheduled: 0 });
        return res.json({ followUps: filtered, counts });
    } catch (error) {
        console.error("getMyFollowUps error:", error);
        return res.status(500).json({ message: "Unable to load follow-up queue." });
    } finally { conn.release(); }
};

export const getConcernFollowUps = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const access = await getConcernAccess(conn, req.params.id, req.user);
        if (!access.exists) return res.status(404).json({ message: "Concern not found." });
        if (!access.authorized) return res.status(403).json({ message: "You are not allowed to access this concern." });
        const isStudent = req.user.role === "student";
        const [rows] = await conn.query(`${baseQuery} WHERE fu.concern_id = ? ${isStudent ? "AND fu.student_visible = 1" : ""} ORDER BY fu.created_at, fu.id`, [req.params.id]);
        return res.json({ followUps: rows.map(row => map(row, isStudent)) });
    } catch (error) {
        console.error("getConcernFollowUps error:", error);
        return res.status(500).json({ message: "Unable to load case follow-ups." });
    } finally { conn.release(); }
};

export const createFollowUp = async (req, res) => {
    const assignedOwnerId = Number(req.body.assignedOwnerId);
    const dueAt = req.body.dueAt ? new Date(req.body.dueAt) : null;
    const contactType = clean(req.body.contactType);
    const nextAction = clean(req.body.nextAction);
    const studentVisible = Boolean(req.body.studentVisible);
    const studentNote = clean(req.body.studentNote) || null;
    if (!Number.isInteger(assignedOwnerId) || !dueAt || Number.isNaN(dueAt.getTime()) || !contactType || !nextAction) {
        return res.status(400).json({ message: "Owner, valid due date, contact type, and next action are required." });
    }
    if (studentVisible && !studentNote) return res.status(400).json({ message: "Add a student-safe appointment note when sharing the follow-up." });
    const conn = await pool.getConnection();
    try {
        const [concerns] = await conn.query("SELECT id, user_id, status FROM concerns WHERE id = ?", [req.params.id]);
        if (!concerns.length) return res.status(404).json({ message: "Concern not found." });
        if (concerns[0].status === "deleted") return res.status(409).json({ message: "Archived concerns cannot receive follow-ups." });
        const [owners] = await conn.query("SELECT id FROM users WHERE id = ? AND role = 'guidance_counselor'", [assignedOwnerId]);
        if (!owners.length) return res.status(400).json({ message: "Select an authorized follow-up owner." });
        const [result] = await conn.query(
            `INSERT INTO concern_follow_ups
             (concern_id, assigned_owner_id, due_at, contact_type, next_action, status, student_visible, student_note, created_by)
             VALUES (?, ?, ?, ?, ?, 'scheduled', ?, ?, ?)`,
            [req.params.id, assignedOwnerId, dueAt, contactType, nextAction, studentVisible, studentNote, req.user.id]
        );
        const scheduledEventKey = `followup:${result.insertId}:scheduled`;
        await recordFollowUpEvent(conn, { followUpId: result.insertId, eventType: "scheduled", eventKey: scheduledEventKey, details: "Follow-up scheduled.", actorId: req.user.id, notificationUserId: assignedOwnerId });
        await createNotification(conn, assignedOwnerId, req.params.id, "A follow-up has been assigned to you.");
        await markFollowUpNotificationSent(conn, scheduledEventKey);
        if (studentVisible) await createNotification(conn, concerns[0].user_id, req.params.id, "A Guidance Office follow-up has been scheduled. Open your concern for the approved appointment details.");
        await conn.query("UPDATE concerns SET lifecycle_stage = 'follow_up', updated_at = NOW() WHERE id = ? AND lifecycle_stage <> 'closed'", [req.params.id]);
        const [rows] = await conn.query(`${baseQuery} WHERE fu.id = ?`, [result.insertId]);
        return res.status(201).json({ followUp: map(rows[0]) });
    } catch (error) {
        console.error("createFollowUp error:", error);
        return res.status(500).json({ message: "Unable to schedule follow-up." });
    } finally { conn.release(); }
};

export const updateFollowUp = async (req, res) => {
    const dueAt = req.body.dueAt ? new Date(req.body.dueAt) : null;
    const assignedOwnerId = Number(req.body.assignedOwnerId);
    const status = clean(req.body.status) || "scheduled";
    const reason = clean(req.body.reason);
    if (!Number.isInteger(assignedOwnerId) || !dueAt || Number.isNaN(dueAt.getTime()) || !["scheduled", "cancelled", "missed"].includes(status) || !reason) {
        return res.status(400).json({ message: "Owner, valid due date, status, and change reason are required." });
    }
    const conn = await pool.getConnection();
    try {
        const [currentRows] = await conn.query(
            `SELECT fu.*, c.user_id AS student_user_id FROM concern_follow_ups fu
             JOIN concerns c ON c.id = fu.concern_id WHERE fu.id = ? AND fu.concern_id = ?`,
            [req.params.followUpId, req.params.id]
        );
        if (!currentRows.length) return res.status(404).json({ message: "Follow-up not found." });
        if (!ACTIVE.has(currentRows[0].status)) return res.status(409).json({ message: "Completed, missed, or cancelled follow-ups cannot be rescheduled." });
        const [owners] = await conn.query("SELECT id FROM users WHERE id = ? AND role = 'guidance_counselor'", [assignedOwnerId]);
        if (!owners.length) return res.status(400).json({ message: "Select an authorized follow-up owner." });
        const studentVisible = Boolean(req.body.studentVisible);
        const studentNote = clean(req.body.studentNote) || null;
        if (studentVisible && !studentNote) return res.status(400).json({ message: "Add a student-safe appointment note when sharing the follow-up." });
        // A new appointment time needs a fresh confirmation from the student.
        const previousDueAt = currentRows[0].due_at ? new Date(currentRows[0].due_at).getTime() : null;
        const timeChanged = previousDueAt === null || Math.abs(previousDueAt - dueAt.getTime()) >= 1000;
        await conn.query(
            `UPDATE concern_follow_ups SET assigned_owner_id = ?, due_at = ?, contact_type = ?, next_action = ?, status = ?,
             legacy_requirement = 0, student_visible = ?, student_note = ?,
             student_response = IF(?, NULL, student_response), student_response_note = IF(?, NULL, student_response_note),
             student_responded_at = IF(?, NULL, student_responded_at), updated_at = NOW() WHERE id = ?`,
            [assignedOwnerId, dueAt, clean(req.body.contactType) || currentRows[0].contact_type, clean(req.body.nextAction) || currentRows[0].next_action,
             status, studentVisible, studentNote, timeChanged, timeChanged, timeChanged, req.params.followUpId]
        );
        const eventType = status === "scheduled" ? "rescheduled" : status;
        const updateEventKey = `followup:${req.params.followUpId}:${eventType}:${Date.now()}`;
        await recordFollowUpEvent(conn, { followUpId: Number(req.params.followUpId), eventType, eventKey: updateEventKey, details: reason, actorId: req.user.id, notificationUserId: assignedOwnerId });
        await createNotification(conn, assignedOwnerId, req.params.id, status === "scheduled" ? "An assigned follow-up has been rescheduled." : `An assigned follow-up was marked ${status}.`);
        await markFollowUpNotificationSent(conn, updateEventKey);
        if (studentVisible && status === "scheduled") {
            await createNotification(conn, currentRows[0].student_user_id, req.params.id, "A Guidance Office follow-up appointment has been updated. Open your concern for approved details.");
        }
        if (status === "scheduled") {
            await conn.query("UPDATE concerns SET lifecycle_stage = 'follow_up', updated_at = NOW() WHERE id = ? AND lifecycle_stage <> 'closed'", [req.params.id]);
        }
        const [rows] = await conn.query(`${baseQuery} WHERE fu.id = ?`, [req.params.followUpId]);
        return res.json({ followUp: map(rows[0]) });
    } catch (error) {
        console.error("updateFollowUp error:", error);
        return res.status(500).json({ message: "Unable to update follow-up." });
    } finally { conn.release(); }
};

export const completeFollowUp = async (req, res) => {
    const progressOutcome = clean(req.body.progressOutcome);
    const remainingRisk = clean(req.body.remainingRisk);
    const nextAction = clean(req.body.nextAction);
    const nextFollowUpAt = req.body.nextFollowUpAt ? new Date(req.body.nextFollowUpAt) : null;
    if (!progressOutcome || !remainingRisk || !nextAction || (nextFollowUpAt && Number.isNaN(nextFollowUpAt.getTime()))) {
        return res.status(400).json({ message: "Outcome, remaining risk, and next action are required." });
    }
    const conn = await pool.getConnection();
    let transactionStarted = false;
    try {
        await conn.beginTransaction(); transactionStarted = true;
        const [currentRows] = await conn.query(
            `SELECT fu.*, c.user_id AS student_user_id FROM concern_follow_ups fu
             JOIN concerns c ON c.id = fu.concern_id WHERE fu.id = ? AND fu.concern_id = ? FOR UPDATE`,
            [req.params.followUpId, req.params.id]
        );
        if (!currentRows.length) { await conn.rollback(); transactionStarted = false; return res.status(404).json({ message: "Follow-up not found." }); }
        const current = currentRows[0];
        if (!ACTIVE.has(current.status)) { await conn.rollback(); transactionStarted = false; return res.status(409).json({ message: "Only an active follow-up can be completed." }); }
        await conn.query(
            `UPDATE concern_follow_ups SET status = 'completed', completed_at = NOW(), progress_outcome = ?, remaining_risk = ?, next_action = ?, next_follow_up_at = ?, updated_at = NOW() WHERE id = ?`,
            [progressOutcome, remainingRisk, nextAction, nextFollowUpAt, current.id]
        );
        await recordFollowUpEvent(conn, { followUpId: current.id, eventType: "completed", eventKey: `followup:${current.id}:completed`, details: "Outcome and remaining risk recorded.", actorId: req.user.id });
        let nextFollowUp = null;
        if (nextFollowUpAt) {
            const [created] = await conn.query(
                `INSERT INTO concern_follow_ups (concern_id, assigned_owner_id, due_at, contact_type, next_action, status, student_visible, student_note, created_by)
                 VALUES (?, ?, ?, ?, ?, 'scheduled', ?, ?, ?)`,
                [req.params.id, current.assigned_owner_id, nextFollowUpAt, current.contact_type, nextAction,
                 current.student_visible, current.student_note, req.user.id]
            );
            await recordFollowUpEvent(conn, { followUpId: created.insertId, eventType: "scheduled", eventKey: `followup:${created.insertId}:scheduled`, details: `Created from completed follow-up ${current.id}.`, actorId: req.user.id, notificationUserId: current.assigned_owner_id });
            await createNotification(conn, current.assigned_owner_id, req.params.id, "A next follow-up has been assigned after completion of the previous follow-up.");
            await markFollowUpNotificationSent(conn, `followup:${created.insertId}:scheduled`);
            nextFollowUp = created.insertId;
        }
        await conn.query("UPDATE concerns SET lifecycle_stage = 'follow_up', updated_at = NOW() WHERE id = ? AND lifecycle_stage <> 'closed'", [req.params.id]);
        if (current.student_visible) {
            await createNotification(conn, current.student_user_id, req.params.id, nextFollowUpAt
                ? "A Guidance Office follow-up was completed and another approved appointment was scheduled."
                : "A Guidance Office follow-up was completed.");
        }
        await conn.commit(); transactionStarted = false;
        const [rows] = await conn.query(`${baseQuery} WHERE fu.id = ?`, [current.id]);
        return res.json({ followUp: map(rows[0]), nextFollowUpId: nextFollowUp });
    } catch (error) {
        if (transactionStarted) await conn.rollback();
        console.error("completeFollowUp error:", error);
        return res.status(500).json({ message: "Unable to complete follow-up." });
    } finally { conn.release(); }
};

const STUDENT_RESPONSES = new Set(["confirmed", "reschedule_requested"]);

export const respondToFollowUp = async (req, res) => {
    const response = clean(req.body.response);
    const note = clean(req.body.note);
    if (!STUDENT_RESPONSES.has(response)) {
        return res.status(400).json({ message: "Choose to confirm the appointment or request a new schedule." });
    }
    if (response === "reschedule_requested" && !note) {
        return res.status(400).json({ message: "Tell the Guidance Office when you are available." });
    }
    if (note.length > 1000) return res.status(400).json({ message: "The note must not exceed 1000 characters." });
    const conn = await pool.getConnection();
    try {
        const access = await getConcernAccess(conn, req.params.id, req.user);
        if (!access.exists) return res.status(404).json({ message: "Concern not found." });
        if (!access.authorized) return res.status(403).json({ message: "You are not allowed to access this concern." });
        const [rows] = await conn.query(
            "SELECT * FROM concern_follow_ups WHERE id = ? AND concern_id = ? AND student_visible = 1",
            [req.params.followUpId, req.params.id]
        );
        if (!rows.length) return res.status(404).json({ message: "Appointment not found." });
        const current = rows[0];
        if (!ACTIVE.has(current.status)) return res.status(409).json({ message: "This appointment is no longer active." });
        await conn.query(
            `UPDATE concern_follow_ups SET student_response = ?, student_response_note = ?, student_responded_at = NOW(), updated_at = NOW()
             WHERE id = ?`,
            [response, note || null, current.id]
        );
        const eventKey = `followup:${current.id}:student_${response}:${Date.now()}`;
        await recordFollowUpEvent(conn, {
            followUpId: current.id, eventType: `student_${response}`, eventKey,
            details: note || "Student confirmed the appointment.", actorId: req.user.id,
            notificationUserId: current.assigned_owner_id,
        });
        if (current.assigned_owner_id) {
            await createNotification(conn, current.assigned_owner_id, req.params.id, response === "confirmed"
                ? "A student confirmed a follow-up appointment."
                : "A student requested a new schedule for a follow-up appointment.");
            await markFollowUpNotificationSent(conn, eventKey);
        }
        const [updated] = await conn.query(`${baseQuery} WHERE fu.id = ?`, [current.id]);
        return res.json({ followUp: map(updated[0], true) });
    } catch (error) {
        console.error("respondToFollowUp error:", error);
        return res.status(500).json({ message: "Unable to send your response." });
    } finally { conn.release(); }
};
