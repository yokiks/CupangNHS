import pool from "../config/db.js";
import { getConcernAccess } from "../services/concernAccess.js";
import { broadcastToRole, sendToUser } from "../services/sseManager.js";

const clean = value => String(value || "").trim();
const REOPEN_STAGES = new Set(["assessed", "active_intervention", "follow_up"]);

const notify = async (conn, userId, concernId, message) => {
    await conn.query(`INSERT INTO notifications (user_id, concern_id, message, type) VALUES (?, ?, ?, 'status_update')`, [userId, concernId, message]);
    sendToUser(userId, "notification:new", { concernId, message });
};

const closureChecklist = async (conn, concernId) => {
    const [[assessment], [urgent], [procedures], [checkpointGaps], [interventions], [referrals], [followUps], [actions], [withdrawals]] = await Promise.all([
        conn.query("SELECT id, severity FROM concern_assessments WHERE concern_id = ? LIMIT 1", [concernId]),
        conn.query("SELECT id, acknowledged_at, initial_action FROM urgent_alerts WHERE concern_id = ? AND acknowledged_at IS NULL", [concernId]),
        conn.query("SELECT id FROM concern_procedures WHERE concern_id = ? AND decision = 'confirmed'", [concernId]),
        conn.query(
            `SELECT pct.id FROM concern_procedures cp
             JOIN procedure_checkpoint_templates pct ON pct.policy_or_procedure_id = cp.policy_or_procedure_id AND pct.required_for_closure = 1
             LEFT JOIN concern_procedure_checkpoints cpc ON cpc.concern_id = cp.concern_id AND cpc.template_id = pct.id AND cpc.completed = 1
             WHERE cp.concern_id = ? AND cp.decision IN ('confirmed','completed') AND cpc.id IS NULL`, [concernId]
        ),
        conn.query("SELECT id FROM concern_interventions WHERE concern_id = ? AND status IN ('planned','in_progress')", [concernId]),
        conn.query("SELECT id FROM concern_referrals WHERE concern_id = ? AND status IN ('planned','sent','accepted')", [concernId]),
        conn.query("SELECT id FROM concern_follow_ups WHERE concern_id = ? AND status IN ('scheduled','due')", [concernId]),
        conn.query(`SELECT
            (SELECT COUNT(*) FROM concern_interventions WHERE concern_id = ?) AS intervention_count,
            (SELECT COUNT(*) FROM concern_referrals WHERE concern_id = ?) AS referral_count`, [concernId, concernId]),
        conn.query("SELECT id FROM concern_withdrawal_requests WHERE concern_id = ? AND decision = 'pending'", [concernId]),
    ]);
    const severity = assessment[0]?.severity || null;
    const items = [
        { key: "assessment", label: "Structured assessment completed", complete: assessment.length > 0 },
        { key: "urgent", label: "Urgent alert acknowledged and initially disposed", complete: urgent.length === 0 },
        { key: "procedures", label: "Confirmed procedures completed or otherwise disposed", complete: procedures.length === 0, count: procedures.length },
        { key: "procedure_checkpoints", label: "Required specialized-procedure checkpoints completed", complete: checkpointGaps.length === 0, count: checkpointGaps.length },
        { key: "interventions", label: "No active intervention remains", complete: interventions.length === 0, count: interventions.length },
        { key: "referrals", label: "No active referral remains", complete: referrals.length === 0, count: referrals.length },
        { key: "follow_ups", label: "No scheduled or due follow-up remains", complete: followUps.length === 0, count: followUps.length },
        { key: "withdrawal", label: "No withdrawal request remains pending", complete: withdrawals.length === 0, count: withdrawals.length },
        { key: "high_risk_action", label: "High-Risk case has a structured intervention or referral", complete: severity !== "high_risk" || Number(actions[0]?.intervention_count || 0) + Number(actions[0]?.referral_count || 0) > 0 },
    ];
    return { eligible: items.every(item => item.complete), severity, items };
};

const mapClosure = row => ({
    id: row.id, closureReason: row.closure_reason, caseOutcome: row.case_outcome,
    interventionDisposition: row.intervention_disposition, referralDisposition: row.referral_disposition,
    followUpDisposition: row.follow_up_disposition, residualRisk: row.residual_risk,
    studentSafeSummary: row.student_safe_summary, closedBy: row.closed_by,
    closedByName: row.closed_by ? `${row.closed_first} ${row.closed_last}` : null, closedAt: row.closed_at,
});

export const getCaseDisposition = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const access = await getConcernAccess(conn, req.params.id, req.user);
        if (!access.exists) return res.status(404).json({ message: "Concern not found." });
        if (!access.authorized) return res.status(403).json({ message: "You are not allowed to access this concern." });
        if (!["student", "guidance_counselor"].includes(req.user.role)) return res.status(403).json({ message: "Use the assigned scoped workspace for this case." });
        const isStudent = req.user.role === "student";
        const [concerns] = await conn.query("SELECT lifecycle_stage, record_state, archived_at, archive_reason, legacy_resolution_review_required FROM concerns WHERE id = ?", [req.params.id]);
        const [closures] = await conn.query(
            `SELECT cl.*, u.first_name AS closed_first, u.last_name AS closed_last FROM concern_closures cl
             JOIN users u ON u.id = cl.closed_by WHERE cl.concern_id = ? ORDER BY cl.closed_at DESC, cl.id DESC`, [req.params.id]
        );
        const [withdrawals] = await conn.query(isStudent
            ? `SELECT id, reason, decision, requested_at, decided_at, student_decision_note
               FROM concern_withdrawal_requests WHERE concern_id = ? ORDER BY requested_at DESC, id DESC`
            : `SELECT id, reason, decision, requested_at, decided_at, decision_note, student_decision_note, continuing_school_action
               FROM concern_withdrawal_requests WHERE concern_id = ? ORDER BY requested_at DESC, id DESC`, [req.params.id]);
        if (isStudent) {
            return res.json({
                lifecycleStage: concerns[0].lifecycle_stage,
                closure: closures[0] ? { studentSafeSummary: closures[0].student_safe_summary, closedAt: closures[0].closed_at } : null,
                withdrawalRequests: withdrawals.map(row => ({
                    id: row.id, reason: row.reason, decision: row.decision, requestedAt: row.requested_at,
                    decidedAt: row.decided_at, studentDecisionNote: row.student_decision_note,
                })),
            });
        }
        const [reviews] = await conn.query("SELECT * FROM concern_closure_reviews WHERE concern_id = ? ORDER BY reviewed_at DESC, id DESC", [req.params.id]);
        const [reopenings] = await conn.query("SELECT * FROM concern_reopenings WHERE concern_id = ? ORDER BY reopened_at DESC, id DESC", [req.params.id]);
        const [archiveEvents] = await conn.query("SELECT * FROM concern_archive_events WHERE concern_id = ? ORDER BY acted_at DESC, id DESC", [req.params.id]);
        return res.json({
            lifecycleStage: concerns[0].lifecycle_stage, recordState: concerns[0].record_state,
            archivedAt: concerns[0].archived_at, archiveReason: concerns[0].archive_reason,
            legacyResolutionReviewRequired: Boolean(concerns[0].legacy_resolution_review_required),
            closures: closures.map(mapClosure),
            reviews: reviews.map(row => ({ id: row.id, eligible: Boolean(row.eligible), checklist: JSON.parse(row.checklist_snapshot), reviewedBy: row.reviewed_by, reviewedAt: row.reviewed_at })),
            reopenings: reopenings.map(row => ({ id: row.id, reason: row.reason, fromStage: row.from_stage, targetStage: row.target_stage, reopenedBy: row.reopened_by, reopenedAt: row.reopened_at })),
            withdrawalRequests: withdrawals,
            archiveEvents: archiveEvents.map(row => ({ id: row.id, action: row.action, reason: row.reason, actedBy: row.acted_by, actedAt: row.acted_at })),
        });
    } catch (error) {
        console.error("getCaseDisposition error:", error);
        return res.status(500).json({ message: "Unable to load case disposition." });
    } finally { conn.release(); }
};

export const reviewClosure = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const access = await getConcernAccess(conn, req.params.id, req.user);
        if (!access.exists) return res.status(404).json({ message: "Concern not found." });
        if (!access.authorized) return res.status(403).json({ message: "You are not allowed to review this concern." });
        const [concerns] = await conn.query("SELECT id, lifecycle_stage, record_state FROM concerns WHERE id = ?", [req.params.id]);
        if (!concerns.length) return res.status(404).json({ message: "Concern not found." });
        if (concerns[0].record_state === "archived") return res.status(409).json({ message: "Unarchive the record before closure review." });
        if (["closed", "withdrawn"].includes(concerns[0].lifecycle_stage)) return res.status(409).json({ message: "This case already has a final lifecycle disposition." });
        const checklist = await closureChecklist(conn, req.params.id);
        const [result] = await conn.query(
            `INSERT INTO concern_closure_reviews (concern_id, eligible, checklist_snapshot, reviewed_by) VALUES (?, ?, ?, ?)`,
            [req.params.id, checklist.eligible, JSON.stringify(checklist), req.user.id]
        );
        if (checklist.eligible) await conn.query("UPDATE concerns SET lifecycle_stage = 'closure_review', updated_at = NOW() WHERE id = ?", [req.params.id]);
        return res.status(201).json({ reviewId: result.insertId, ...checklist });
    } catch (error) {
        console.error("reviewClosure error:", error);
        return res.status(500).json({ message: "Unable to review closure readiness." });
    } finally { conn.release(); }
};

export const closeConcern = async (req, res) => {
    const fields = {
        closureReason: clean(req.body.closureReason), caseOutcome: clean(req.body.caseOutcome),
        interventionDisposition: clean(req.body.interventionDisposition), referralDisposition: clean(req.body.referralDisposition),
        followUpDisposition: clean(req.body.followUpDisposition), residualRisk: clean(req.body.residualRisk),
        studentSafeSummary: clean(req.body.studentSafeSummary),
    };
    if (Object.values(fields).some(value => !value)) return res.status(400).json({ message: "All closure disposition and student-safe summary fields are required." });
    const conn = await pool.getConnection();
    let transactionStarted = false;
    try {
        await conn.beginTransaction(); transactionStarted = true;
        const access = await getConcernAccess(conn, req.params.id, req.user);
        if (!access.exists) { await conn.rollback(); transactionStarted = false; return res.status(404).json({ message: "Concern not found." }); }
        if (!access.authorized) { await conn.rollback(); transactionStarted = false; return res.status(403).json({ message: "You are not allowed to close this concern." }); }
        const [concerns] = await conn.query("SELECT * FROM concerns WHERE id = ? FOR UPDATE", [req.params.id]);
        if (!concerns.length) { await conn.rollback(); transactionStarted = false; return res.status(404).json({ message: "Concern not found." }); }
        const concern = concerns[0];
        if (concern.record_state === "archived") { await conn.rollback(); transactionStarted = false; return res.status(409).json({ message: "Archived records cannot be closed." }); }
        if (concern.lifecycle_stage === "closed") { await conn.rollback(); transactionStarted = false; return res.status(409).json({ message: "Case is already closed." }); }
        if (concern.lifecycle_stage !== "closure_review") { await conn.rollback(); transactionStarted = false; return res.status(409).json({ message: "Run a fresh eligible closure review before closing the case." }); }
        const [reviews] = await conn.query("SELECT eligible FROM concern_closure_reviews WHERE concern_id = ? ORDER BY reviewed_at DESC, id DESC LIMIT 1", [req.params.id]);
        const checklist = await closureChecklist(conn, req.params.id);
        if (!reviews[0]?.eligible || !checklist.eligible) {
            await conn.rollback(); transactionStarted = false;
            return res.status(409).json({ message: "Complete an eligible closure review before closing the case.", checklist });
        }
        const [result] = await conn.query(
            `INSERT INTO concern_closures
             (concern_id, closure_reason, case_outcome, intervention_disposition, referral_disposition, follow_up_disposition, residual_risk, student_safe_summary, closed_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [req.params.id, fields.closureReason, fields.caseOutcome, fields.interventionDisposition, fields.referralDisposition, fields.followUpDisposition, fields.residualRisk, fields.studentSafeSummary, req.user.id]
        );
        await conn.query("UPDATE concerns SET lifecycle_stage = 'closed', status = 'resolved', legacy_resolution_review_required = 0, updated_at = NOW() WHERE id = ?", [req.params.id]);
        if (concern.status !== "resolved") await conn.query(`INSERT INTO concern_status_history (concern_id, changed_by, old_status, new_status) VALUES (?, ?, ?, 'resolved')`, [req.params.id, req.user.id, concern.status]);
        await notify(conn, concern.user_id, concern.id, "Your case has been closed. Open the concern to view the Guidance Office closing summary.");
        await conn.commit(); transactionStarted = false;
        broadcastToRole("guidance_counselor", "concern:statusUpdate", { concernId: Number(req.params.id), newStatus: "resolved", lifecycleStage: "closed" });
        return res.status(201).json({ closureId: result.insertId, lifecycleStage: "closed" });
    } catch (error) {
        if (transactionStarted) await conn.rollback();
        console.error("closeConcern error:", error);
        return res.status(500).json({ message: "Unable to close concern." });
    } finally { conn.release(); }
};

export const reopenConcern = async (req, res) => {
    const reason = clean(req.body.reason);
    const targetStage = clean(req.body.targetStage);
    if (!reason || !REOPEN_STAGES.has(targetStage)) return res.status(400).json({ message: "A reopening reason and approved active stage are required." });
    const conn = await pool.getConnection();
    let transactionStarted = false;
    try {
        await conn.beginTransaction(); transactionStarted = true;
        const access = await getConcernAccess(conn, req.params.id, req.user);
        if (!access.exists) { await conn.rollback(); transactionStarted = false; return res.status(404).json({ message: "Concern not found." }); }
        if (!access.authorized) { await conn.rollback(); transactionStarted = false; return res.status(403).json({ message: "You are not allowed to reopen this concern." }); }
        const [rows] = await conn.query("SELECT * FROM concerns WHERE id = ? FOR UPDATE", [req.params.id]);
        if (!rows.length) { await conn.rollback(); transactionStarted = false; return res.status(404).json({ message: "Concern not found." }); }
        const concern = rows[0];
        if (concern.record_state === "archived") { await conn.rollback(); transactionStarted = false; return res.status(409).json({ message: "Unarchive the record before reopening." }); }
        if (!["closed", "withdrawn"].includes(concern.lifecycle_stage)) { await conn.rollback(); transactionStarted = false; return res.status(409).json({ message: "Only closed or withdrawn cases can be reopened." }); }
        await conn.query(`INSERT INTO concern_reopenings (concern_id, reason, from_stage, target_stage, reopened_by) VALUES (?, ?, ?, ?, ?)`, [req.params.id, reason, concern.lifecycle_stage, targetStage, req.user.id]);
        await conn.query("UPDATE concerns SET lifecycle_stage = ?, status = 'in_review', legacy_resolution_review_required = 0, updated_at = NOW() WHERE id = ?", [targetStage, req.params.id]);
        if (concern.status !== "in_review") await conn.query(`INSERT INTO concern_status_history (concern_id, changed_by, old_status, new_status) VALUES (?, ?, ?, 'in_review')`, [req.params.id, req.user.id, concern.status]);
        await notify(conn, concern.user_id, concern.id, "Your case has been reopened for further Guidance Office action.");
        await conn.commit(); transactionStarted = false;
        return res.status(201).json({ lifecycleStage: targetStage, status: "in_review" });
    } catch (error) {
        if (transactionStarted) await conn.rollback();
        console.error("reopenConcern error:", error);
        return res.status(500).json({ message: "Unable to reopen concern." });
    } finally { conn.release(); }
};

export const requestWithdrawal = async (req, res) => {
    const reason = clean(req.body.reason);
    if (!reason) return res.status(400).json({ message: "A withdrawal-request reason is required." });
    const conn = await pool.getConnection();
    try {
        const access = await getConcernAccess(conn, req.params.id, req.user);
        if (!access.exists) return res.status(404).json({ message: "Concern not found." });
        if (!access.authorized || Number(access.concern.user_id) !== Number(req.user.id)) return res.status(403).json({ message: "Only the reporting student can request withdrawal." });
        if (["closed", "withdrawn"].includes(access.concern.lifecycle_stage)) return res.status(409).json({ message: "A closed or withdrawn case cannot receive a new withdrawal request." });
        const [pending] = await conn.query("SELECT id FROM concern_withdrawal_requests WHERE concern_id = ? AND decision = 'pending'", [req.params.id]);
        if (pending.length) return res.status(409).json({ message: "A withdrawal request is already pending." });
        const [result] = await conn.query(`INSERT INTO concern_withdrawal_requests (concern_id, requested_by, reason) VALUES (?, ?, ?)`, [req.params.id, req.user.id, reason]);
        const [counselors] = await conn.query("SELECT id FROM users WHERE role = 'guidance_counselor'");
        for (const counselor of counselors) await notify(conn, counselor.id, req.params.id, "A student withdrawal request requires authorized review.");
        return res.status(201).json({ id: result.insertId, decision: "pending" });
    } catch (error) {
        console.error("requestWithdrawal error:", error);
        return res.status(500).json({ message: "Unable to request withdrawal." });
    } finally { conn.release(); }
};

export const decideWithdrawal = async (req, res) => {
    const decision = clean(req.body.decision);
    const decisionNote = clean(req.body.decisionNote);
    const studentDecisionNote = clean(req.body.studentDecisionNote);
    const continuingSchoolAction = clean(req.body.continuingSchoolAction);
    if (!["approved", "rejected"].includes(decision) || !decisionNote || !studentDecisionNote || !continuingSchoolAction) {
        return res.status(400).json({ message: "Decision, internal note, student-safe note, and continuing-school-action disposition are required." });
    }
    const conn = await pool.getConnection();
    let transactionStarted = false;
    try {
        await conn.beginTransaction(); transactionStarted = true;
        const [requests] = await conn.query(
            `SELECT wr.*, c.user_id, c.status, c.lifecycle_stage FROM concern_withdrawal_requests wr
             JOIN concerns c ON c.id = wr.concern_id WHERE wr.id = ? AND wr.concern_id = ? FOR UPDATE`,
            [req.params.requestId, req.params.id]
        );
        if (!requests.length) { await conn.rollback(); transactionStarted = false; return res.status(404).json({ message: "Withdrawal request not found." }); }
        const item = requests[0];
        if (item.decision !== "pending") { await conn.rollback(); transactionStarted = false; return res.status(409).json({ message: "Withdrawal request was already decided." }); }
        await conn.query("UPDATE concern_withdrawal_requests SET decision = ?, decided_by = ?, decided_at = NOW(), decision_note = ?, student_decision_note = ?, continuing_school_action = ?, updated_at = NOW() WHERE id = ?", [decision, req.user.id, decisionNote, studentDecisionNote, continuingSchoolAction, item.id]);
        if (decision === "approved") {
            await conn.query("UPDATE concerns SET lifecycle_stage = 'withdrawn', status = 'resolved', updated_at = NOW() WHERE id = ?", [req.params.id]);
            if (item.status !== "resolved") await conn.query(`INSERT INTO concern_status_history (concern_id, changed_by, old_status, new_status) VALUES (?, ?, ?, 'resolved')`, [req.params.id, req.user.id, item.status]);
        }
        await notify(conn, item.user_id, req.params.id, `Your withdrawal request was ${decision}. Open the concern to view the decision note.`);
        await conn.commit(); transactionStarted = false;
        return res.json({ id: item.id, decision, lifecycleStage: decision === "approved" ? "withdrawn" : item.lifecycle_stage });
    } catch (error) {
        if (transactionStarted) await conn.rollback();
        console.error("decideWithdrawal error:", error);
        return res.status(500).json({ message: "Unable to decide withdrawal request." });
    } finally { conn.release(); }
};

export const archiveConcern = async (req, res) => {
    const reason = clean(req.body.reason);
    if (!reason) return res.status(400).json({ message: "An archive reason is required." });
    const conn = await pool.getConnection();
    try {
        const [rows] = await conn.query("SELECT lifecycle_stage, record_state, legacy_resolution_review_required FROM concerns WHERE id = ?", [req.params.id]);
        if (!rows.length) return res.status(404).json({ message: "Concern not found." });
        if (rows[0].record_state === "archived") return res.status(409).json({ message: "Concern is already archived." });
        if (rows[0].legacy_resolution_review_required) return res.status(409).json({ message: "Legacy resolved case must be reopened and completed through controlled closure before archival." });
        if (!["closed", "withdrawn"].includes(rows[0].lifecycle_stage)) return res.status(409).json({ message: "Only closed or withdrawn cases may enter the records archive." });
        await conn.query("UPDATE concerns SET record_state = 'archived', archived_at = NOW(), archived_by = ?, archive_reason = ?, updated_at = NOW() WHERE id = ?", [req.user.id, reason, req.params.id]);
        await conn.query(`INSERT INTO concern_archive_events (concern_id, action, reason, acted_by) VALUES (?, 'archived', ?, ?)`, [req.params.id, reason, req.user.id]);
        broadcastToRole("guidance_counselor", "concern:archived", { concernId: Number(req.params.id) });
        return res.json({ message: "Closed case moved to the records archive.", recordState: "archived" });
    } catch (error) {
        console.error("archiveConcern error:", error);
        return res.status(500).json({ message: "Unable to archive concern." });
    } finally { conn.release(); }
};

export const unarchiveConcern = async (req, res) => {
    const reason = clean(req.body.reason) || "Returned to active records by authorized guidance personnel.";
    const conn = await pool.getConnection();
    try {
        const [rows] = await conn.query("SELECT status, record_state FROM concerns WHERE id = ?", [req.params.id]);
        if (!rows.length || rows[0].record_state !== "archived") return res.status(404).json({ message: "Archived concern not found." });
        let restoredStatus = rows[0].status;
        if (restoredStatus === "deleted") {
            const [history] = await conn.query("SELECT old_status FROM concern_status_history WHERE concern_id = ? AND new_status = 'deleted' ORDER BY created_at DESC, id DESC LIMIT 1", [req.params.id]);
            restoredStatus = ["pending", "read", "in_review", "resolved"].includes(history[0]?.old_status) ? history[0].old_status : "in_review";
        }
        await conn.query("UPDATE concerns SET record_state = 'active', archived_at = NULL, archived_by = NULL, archive_reason = NULL, status = ?, updated_at = NOW() WHERE id = ?", [restoredStatus, req.params.id]);
        await conn.query(`INSERT INTO concern_archive_events (concern_id, action, reason, acted_by) VALUES (?, 'unarchived', ?, ?)`, [req.params.id, reason, req.user.id]);
        return res.json({ message: "Concern returned from the records archive.", recordState: "active", status: restoredStatus });
    } catch (error) {
        console.error("unarchiveConcern error:", error);
        return res.status(500).json({ message: "Unable to unarchive concern." });
    } finally { conn.release(); }
};
