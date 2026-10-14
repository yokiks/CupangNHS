import pool from "../config/db.js";
import { getConcernAccess } from "../services/concernAccess.js";
import { allowedScopesForRole, parseScopes } from "../services/permissionService.js";
import { writeAuditEvent } from "../services/auditService.js";

const clean = value => String(value || "").trim();
const PROTECTION_KEYS = ["anti_bullying", "child_protection", "car_cicl_management", "safeguarding", "safety_response"];
const MENTAL_HEALTH_KEYS = ["mental_health_support", "mental_health_referral"];

const grantShape = row => ({
    id: row.id, concernId: row.concern_id, userId: row.user_id,
    userName: row.first_name ? `${row.first_name} ${row.last_name}` : undefined,
    accessRole: row.access_role, scopes: parseScopes(row.scopes),
    confidentialityCeiling: row.confidentiality_ceiling, reason: row.reason,
    grantedAt: row.granted_at, expiresAt: row.expires_at, revokedAt: row.revoked_at,
});

export const listSpecializedStaff = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const [rows] = await conn.query(
            `SELECT id, first_name, last_name, role FROM users
             WHERE role IN ('adviser','cpc_member','school_head','mental_health_personnel','records_auditor')
             ORDER BY role, first_name, last_name`
        );
        return res.json({ staff: rows.map(row => ({ id: row.id, firstName: row.first_name, lastName: row.last_name, role: row.role, allowedScopes: allowedScopesForRole(row.role) })) });
    } finally { conn.release(); }
};

export const getMyAssignedCases = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const [rows] = await conn.query(
            `SELECT c.id, c.lifecycle_stage, c.record_state, cc.label AS category_label,
                    ca.scopes, ca.confidentiality_ceiling, ca.expires_at
             FROM case_access ca JOIN concerns c ON c.id = ca.concern_id
             LEFT JOIN concern_categories cc ON cc.id = c.category_id
             WHERE ca.user_id = ? AND ca.revoked_at IS NULL
               AND (ca.expires_at IS NULL OR ca.expires_at > NOW())
               AND (c.record_state = 'active' OR ? = 'records_auditor')
             ORDER BY ca.granted_at DESC`, [req.user.id, req.user.role]
        );
        return res.json({ cases: rows.map(row => ({ id: row.id, lifecycleStage: row.lifecycle_stage, recordState: row.record_state, categoryLabel: row.category_label, scopes: parseScopes(row.scopes), confidentialityCeiling: row.confidentiality_ceiling, expiresAt: row.expires_at })) });
    } finally { conn.release(); }
};

export const getCaseGrants = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const [rows] = await conn.query(
            `SELECT ca.*, u.first_name, u.last_name FROM case_access ca JOIN users u ON u.id = ca.user_id
             WHERE ca.concern_id = ? ORDER BY ca.granted_at DESC, ca.id DESC`, [req.params.id]
        );
        return res.json({ grants: rows.map(grantShape) });
    } finally { conn.release(); }
};

export const grantCaseAccess = async (req, res) => {
    const userId = Number(req.body.userId);
    const scopes = Array.isArray(req.body.scopes) ? [...new Set(req.body.scopes.map(String))] : [];
    const reason = clean(req.body.reason);
    const confidentialityCeiling = clean(req.body.confidentialityCeiling) || "standard";
    if (!Number.isInteger(userId) || !reason || !scopes.length || !["standard", "restricted", "highly_restricted"].includes(confidentialityCeiling)) {
        return res.status(400).json({ message: "User, permitted scopes, confidentiality ceiling, and reason are required." });
    }
    const conn = await pool.getConnection();
    try {
        const [concerns] = await conn.query("SELECT id FROM concerns WHERE id = ?", [req.params.id]);
        const [users] = await conn.query("SELECT id, role FROM users WHERE id = ?", [userId]);
        if (!concerns.length) return res.status(404).json({ message: "Concern not found." });
        if (!users.length) return res.status(400).json({ message: "Staff user not found." });
        const allowed = allowedScopesForRole(users[0].role);
        if (!allowed.length || scopes.some(scope => !allowed.includes(scope))) return res.status(400).json({ message: "One or more scopes are not permitted for the selected role." });
        await conn.beginTransaction();
        await conn.query("UPDATE case_access SET revoked_at = NOW(), revoked_by = ?, revocation_reason = 'Replaced by a new access grant' WHERE concern_id = ? AND user_id = ? AND revoked_at IS NULL", [req.user.id, req.params.id, userId]);
        const [result] = await conn.query(
            `INSERT INTO case_access (concern_id, user_id, access_role, scopes, confidentiality_ceiling, granted_by, expires_at, reason)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [req.params.id, userId, users[0].role, JSON.stringify(scopes), confidentialityCeiling, req.user.id, req.body.expiresAt || null, reason]
        );
        await writeAuditEvent({ conn, req, concernId: req.params.id, eventType: "case_access_granted", entityType: "case_access", entityId: result.insertId, metadata: { userId, role: users[0].role, scopeCount: scopes.length } });
        await conn.commit();
        return res.status(201).json({ id: result.insertId, userId, role: users[0].role, scopes });
    } catch (error) {
        try { await conn.rollback(); } catch {}
        console.error("grantCaseAccess error:", error);
        return res.status(500).json({ message: "Unable to grant case access." });
    } finally { conn.release(); }
};

export const revokeCaseAccess = async (req, res) => {
    const reason = clean(req.body.reason);
    if (!reason) return res.status(400).json({ message: "A revocation reason is required." });
    const conn = await pool.getConnection();
    try {
        const [result] = await conn.query(
            "UPDATE case_access SET revoked_at = NOW(), revoked_by = ?, revocation_reason = ? WHERE id = ? AND concern_id = ? AND revoked_at IS NULL",
            [req.user.id, reason, req.params.grantId, req.params.id]
        );
        if (!result.affectedRows) return res.status(404).json({ message: "Active access grant not found." });
        await writeAuditEvent({ conn, req, concernId: req.params.id, eventType: "case_access_revoked", entityType: "case_access", entityId: req.params.grantId });
        return res.json({ message: "Case access revoked." });
    } finally { conn.release(); }
};

const ensureScopedAccess = async (conn, req, res, requiredScope = null) => {
    const access = await getConcernAccess(conn, req.params.id, req.user);
    if (!access.exists) { res.status(404).json({ message: "Concern not found." }); return null; }
    if (!access.authorized || (requiredScope && !access.scopes.includes("*") && !access.scopes.includes(requiredScope))) {
        res.status(403).json({ message: "This case section is outside your assigned access scope." }); return null;
    }
    return access;
};

export const getScopedCaseWorkspace = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const access = await ensureScopedAccess(conn, req, res);
        if (!access) return;
        const scopes = access.scopes;
        const [caseRows] = await conn.query(
            `SELECT c.id, c.lifecycle_stage, c.record_state, cc.label AS category_label,
                    a.severity, a.confidentiality_level
             FROM concerns c LEFT JOIN concern_categories cc ON cc.id = c.category_id
             LEFT JOIN concern_assessments a ON a.concern_id = c.id WHERE c.id = ?`, [req.params.id]
        );
        const payload = { case: { id: caseRows[0].id, lifecycleStage: caseRows[0].lifecycle_stage, recordState: caseRows[0].record_state, categoryLabel: caseRows[0].category_label } };
        if (scopes.includes("*") || scopes.includes("case:summary")) payload.case.severity = caseRows[0].severity;
        if (scopes.includes("*") || scopes.includes("coordination:read")) {
            const [rows] = await conn.query("SELECT id, coordination_type, contact_method, reason, coordinated_at, delivery_status, outcome, agreed_action FROM concern_coordination WHERE concern_id = ? ORDER BY id DESC", [req.params.id]);
            payload.coordination = rows;
        }
        if (scopes.includes("*") || scopes.includes("referral:read")) {
            const [rows] = await conn.query("SELECT id, destination_type, destination_name, urgency, status, referred_at, accepted_at, outcome, next_action FROM concern_referrals WHERE concern_id = ? ORDER BY id DESC", [req.params.id]);
            payload.referrals = rows;
        }
        if (scopes.includes("*") || scopes.includes("follow_up:read")) {
            const [rows] = await conn.query("SELECT id, due_at, completed_at, contact_type, status, progress_outcome, remaining_risk, next_action FROM concern_follow_ups WHERE concern_id = ? ORDER BY id DESC", [req.params.id]);
            payload.followUps = rows;
        }
        await writeAuditEvent({ conn, req, concernId: req.params.id, eventType: "case_view", entityType: "scoped_workspace", metadata: { scopeCount: scopes.length } });
        return res.json(payload);
    } finally { conn.release(); }
};

const procedureAllowed = (role, key, scopes) => role === "guidance_counselor"
    || (PROTECTION_KEYS.includes(key) && (scopes.includes("procedure:protection") || scopes.includes("procedure:oversight")))
    || (MENTAL_HEALTH_KEYS.includes(key) && (scopes.includes("procedure:mental_health") || scopes.includes("procedure:oversight")));

export const getProcedureCheckpoints = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const access = await ensureScopedAccess(conn, req, res);
        if (!access) return;
        if (!procedureAllowed(req.user.role, req.params.procedureKey, access.scopes)) return res.status(403).json({ message: "This procedure is outside your assigned scope." });
        const [rows] = await conn.query(
            `SELECT pct.id AS template_id, pct.checkpoint_key, pct.label, pct.required_for_closure,
                    COALESCE(cpc.completed, 0) AS completed, cpc.completion_note, cpc.completed_by, cpc.completed_at
             FROM procedure_checkpoint_templates pct
             JOIN policies_and_procedures pp ON pp.id = pct.policy_or_procedure_id
             LEFT JOIN concern_procedure_checkpoints cpc ON cpc.template_id = pct.id AND cpc.concern_id = ?
             WHERE pp.\`key\` = ? ORDER BY pct.display_order`, [req.params.id, req.params.procedureKey]
        );
        return res.json({ procedureKey: req.params.procedureKey, checkpoints: rows.map(row => ({ ...row, completed: Boolean(row.completed), requiredForClosure: Boolean(row.required_for_closure) })) });
    } finally { conn.release(); }
};

export const updateProcedureCheckpoint = async (req, res) => {
    const completed = req.body.completed === true;
    const note = clean(req.body.note);
    if (completed && !note) return res.status(400).json({ message: "A completion note is required." });
    const conn = await pool.getConnection();
    try {
        const access = await ensureScopedAccess(conn, req, res);
        if (!access) return;
        if (!procedureAllowed(req.user.role, req.params.procedureKey, access.scopes)) return res.status(403).json({ message: "This procedure is outside your assigned scope." });
        const [templates] = await conn.query(
            `SELECT pct.id FROM procedure_checkpoint_templates pct JOIN policies_and_procedures pp ON pp.id = pct.policy_or_procedure_id
             WHERE pct.id = ? AND pp.\`key\` = ?`, [req.params.templateId, req.params.procedureKey]
        );
        if (!templates.length) return res.status(404).json({ message: "Procedure checkpoint not found." });
        await conn.query(
            `INSERT INTO concern_procedure_checkpoints (concern_id, template_id, completed, completion_note, completed_by, completed_at)
             VALUES (?, ?, ?, ?, ?, ${completed ? "NOW()" : "NULL"})
             ON DUPLICATE KEY UPDATE completed = VALUES(completed), completion_note = VALUES(completion_note), completed_by = VALUES(completed_by), completed_at = VALUES(completed_at), updated_at = NOW()`,
            [req.params.id, req.params.templateId, completed, note || null, req.user.id]
        );
        await writeAuditEvent({ conn, req, concernId: req.params.id, eventType: "procedure_checkpoint_changed", entityType: "procedure_checkpoint", entityId: req.params.templateId, metadata: { procedureKey: req.params.procedureKey, completed } });
        return res.json({ message: "Procedure checkpoint updated." });
    } finally { conn.release(); }
};

export const getCaseAudit = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        if (req.user.role !== "guidance_counselor" && req.user.role !== "administrator") {
            const access = await ensureScopedAccess(conn, req, res, "audit:read");
            if (!access) return;
        }
        const [rows] = await conn.query(
            `SELECT ae.id, ae.event_type, ae.entity_type, ae.entity_id, ae.safe_metadata, ae.created_at,
                    u.first_name, u.last_name, u.role
             FROM audit_events ae LEFT JOIN users u ON u.id = ae.actor_id
             WHERE ae.concern_id = ? ORDER BY ae.created_at DESC, ae.id DESC LIMIT 250`, [req.params.id]
        );
        return res.json({ events: rows.map(row => ({ id: row.id, eventType: row.event_type, entityType: row.entity_type, entityId: row.entity_id, metadata: typeof row.safe_metadata === "string" ? JSON.parse(row.safe_metadata) : row.safe_metadata, actor: row.first_name ? { name: `${row.first_name} ${row.last_name}`, role: row.role } : null, createdAt: row.created_at })) });
    } finally { conn.release(); }
};

export const recordClientCaseEvent = async (req, res) => {
    const eventType = clean(req.body.eventType);
    if (!["case_print", "case_export"].includes(eventType)) return res.status(400).json({ message: "Unsupported client audit event." });
    const conn = await pool.getConnection();
    try {
        const access = await getConcernAccess(conn, req.params.id, req.user);
        if (!access.exists) return res.status(404).json({ message: "Concern not found." });
        if (!access.authorized || req.user.role !== "guidance_counselor") return res.status(403).json({ message: "You are not allowed to record this case action." });
        await writeAuditEvent({ conn, req, concernId: req.params.id, eventType, entityType: "case_report" });
        return res.status(201).json({ message: "Audit event recorded." });
    } finally { conn.release(); }
};

export const getOperationalReport = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const [[stages], [severity], [procedures], [urgent], [referrals], [workload], [closures]] = await Promise.all([
            conn.query("SELECT lifecycle_stage AS label, COUNT(*) AS count FROM concerns WHERE record_state = 'active' GROUP BY lifecycle_stage"),
            conn.query("SELECT COALESCE(severity, 'unassessed') AS label, COUNT(*) AS count FROM concerns c LEFT JOIN concern_assessments a ON a.concern_id = c.id WHERE c.record_state = 'active' GROUP BY severity"),
            conn.query("SELECT pp.name AS label, COUNT(*) AS count FROM concern_procedures cp JOIN policies_and_procedures pp ON pp.id = cp.policy_or_procedure_id WHERE cp.decision IN ('confirmed','completed') GROUP BY pp.id, pp.name"),
            conn.query("SELECT COUNT(*) AS count FROM urgent_alerts WHERE acknowledged_at IS NULL"),
            conn.query("SELECT status AS label, COUNT(*) AS count FROM concern_referrals GROUP BY status"),
            conn.query("SELECT u.id, u.first_name, u.last_name, COUNT(ca.id) AS count FROM concern_assignments ca JOIN users u ON u.id = ca.assigned_user_id WHERE ca.ended_at IS NULL GROUP BY u.id, u.first_name, u.last_name"),
            conn.query("SELECT case_outcome AS label, COUNT(*) AS count FROM concern_closures GROUP BY case_outcome"),
        ]);
        await writeAuditEvent({ conn, req, eventType: "operational_report_viewed", entityType: "report" });
        return res.json({ lifecycleStages: stages, severity, procedures, urgentAwaitingAcknowledgment: Number(urgent[0]?.count || 0), referralStatus: referrals, workload: workload.map(row => ({ assigneeId: row.id, assigneeName: `${row.first_name} ${row.last_name}`, count: Number(row.count) })), closureOutcomes: closures });
    } finally { conn.release(); }
};

export const getTrendReport = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const [[categories], [schoolYears], [timing], [followUps], [outcomes]] = await Promise.all([
            conn.query("SELECT COALESCE(cc.label, c.category) AS label, COUNT(*) AS count FROM concerns c LEFT JOIN concern_categories cc ON cc.id = c.category_id GROUP BY COALESCE(cc.label, c.category)"),
            conn.query("SELECT COALESCE(sy.label, 'Unassigned') AS label, COUNT(*) AS count FROM concerns c LEFT JOIN school_years sy ON sy.id = c.school_year_id GROUP BY COALESCE(sy.label, 'Unassigned')"),
            conn.query("SELECT ROUND(AVG(TIMESTAMPDIFF(HOUR, c.created_at, a.assessed_at)), 1) AS average_hours_to_assessment, ROUND(AVG(TIMESTAMPDIFF(HOUR, c.created_at, cl.closed_at)), 1) AS average_hours_to_closure FROM concerns c LEFT JOIN concern_assessments a ON a.concern_id = c.id LEFT JOIN concern_closures cl ON cl.concern_id = c.id"),
            conn.query("SELECT status AS label, COUNT(*) AS count FROM concern_follow_ups GROUP BY status"),
            conn.query("SELECT case_outcome AS label, COUNT(*) AS count FROM concern_closures GROUP BY case_outcome"),
        ]);
        await writeAuditEvent({ conn, req, eventType: "deidentified_trend_report_viewed", entityType: "report" });
        return res.json({ categories, schoolYears, timing: timing[0], followUpCompletion: followUps, closureOutcomes: outcomes, deidentified: true });
    } finally { conn.release(); }
};
