import pool from "../config/db.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { broadcastToRole, sendToUser } from "../services/sseManager.js";
import { sendParentConcernNotificationEmail, isMailConfigured } from "../services/mailService.js";
import { calculateDueState } from "../services/followUpReminderService.js";
import { getConcernAccess } from "../services/concernAccess.js";
import { findCategoryByKey } from "../services/policyMappingService.js";
import { writeAuditEvent } from "../services/auditService.js";
import { alertCounselorsOfNewConcern } from "../services/counselorAlertService.js";
import { getUnreadMessageCounts } from "./messageController.js";
import { rolloutFeatures } from "../config/features.js";
import {
    createUrgentAlert,
    parseSafetyResponses,
    saveIntakeDetails,
} from "../services/safetyGateService.js";

const STATUS_FLOW = ["pending", "read", "in_review", "resolved"];
const VALID_STATUS_FILTERS = [...STATUS_FLOW, "in_progress", "deleted"];
const ALLOWED_STATUS_TRANSITIONS = {
    pending: new Set(["read"]),
    read: new Set(["in_review"]),
    in_review: new Set(["resolved"]),
    resolved: new Set(),
    deleted: new Set(),
};
const INVOLVED_PERSON_ROLES = new Set(["affected_student", "alleged_respondent", "witness", "other"]);

const normalizeAccountStatus = (status) => {
    if (!status) return "active";
    if (status === "approved") return "active";
    if (status === "rejected") return "pending_revalidation";
    return status;
};

const buildConcernResponse = (record) => {
    const resp = {
        id: record.id,
        title: record.title,
        description: record.description,
        category: record.category_key || (record.category === "general" ? "general_legacy" : record.category),
        categoryLabel: record.category_label || null,
        categoryGroup: record.category_group_key
            ? { key: record.category_group_key, label: record.category_group_label }
            : null,
        otherCategoryDetail: record.other_category_detail || null,
        status: record.status,
        lifecycleStage: record.lifecycle_stage || null,
        recordState: record.record_state || "active",
        archivedAt: record.archived_at || null,
        archiveReason: record.archive_reason || null,
        legacyResolutionReviewRequired: Boolean(record.legacy_resolution_review_required),
        createdAt: record.created_at,
        updatedAt: record.updated_at,
        schoolYear: record.school_year_id
            ? {
                  id: record.school_year_id,
                  label: record.school_year_label || null,
              }
            : null,
        userId: record.user_id,
        firstName: record.first_name,
        lastName: record.last_name,
        studentId: record.lrn,
        student: record.first_name
            ? {
                  id: record.user_id,
                  firstName: record.first_name,
                  lastName: record.last_name,
                  lrn: record.lrn,
              }
            : undefined,
    };
    if (record.concern_count !== undefined) {
        resp.concernCount = Number(record.concern_count);
    }
    if (record.immediate_action_required !== undefined) {
        resp.immediateActionRequired = Boolean(record.immediate_action_required);
        resp.safetyGateTriggeredAt = record.safety_gate_triggered_at || null;
        resp.urgentAlert = record.urgent_alert_id
            ? {
                  id: record.urgent_alert_id,
                  acknowledged: Boolean(record.urgent_alert_acknowledged_at),
                  acknowledgedAt: record.urgent_alert_acknowledged_at || null,
              }
            : null;
    }
    if (record.severity !== undefined) {
        resp.assessment = record.severity
            ? {
                  severity: record.severity,
                  confidentialityLevel: record.confidentiality_level,
                  responseDueAt: record.response_due_at,
                  assessedAt: record.assessed_at,
              }
            : null;
        resp.activeAssignment = record.assignment_id
            ? {
                  id: record.assignment_id,
                  assignedUserId: record.assigned_user_id,
                  assignedUserName: `${record.assigned_first} ${record.assigned_last}`,
                  assignedRole: record.assigned_role,
                  assignedAt: record.assigned_at,
              }
            : null;
    }
    return resp;
};

export const createConcern = async (req, res) => {
    if (req.user.role === "student" && !rolloutFeatures().studentConcernIntake) {
        return res.status(503).json({ message: "Student concern intake is temporarily unavailable during the controlled rollout. Contact the Guidance Office for urgent help." });
    }
    try {
        const {
            title,
            description,
            category,
            otherCategoryDetail,
            incidentOccurredAt,
            incidentLocation,
            additionalInformation,
        } = req.body;

        const connStatus = await pool.getConnection();
        let accountStatus;
        try {
            const [rows] = await connStatus.query(
                `SELECT account_status FROM users WHERE id = ? LIMIT 1`,
                [req.user.id]
            );
            accountStatus = normalizeAccountStatus(rows[0]?.account_status);
        } finally {
            connStatus.release();
        }
        if (accountStatus === "pending_revalidation") {
            return res.status(403).json({ message: "Your account requires enrollment revalidation before submitting concerns." });
        }
        if (accountStatus === "inactive") {
            return res.status(403).json({ message: "Inactive students cannot submit concerns." });
        }
        if (accountStatus === "graduated") {
            return res.status(403).json({ message: "Graduated students cannot submit new concerns." });
        }
        if (accountStatus === "pending_approval" || accountStatus === "transferred") {
            return res.status(403).json({ message: "You cannot submit concerns while your account is not active." });
        }

        let involvedPersons = [];
        const rawInvolvedPersons = req.body.involvedPersons || req.body.involvedStudentIds;
        if (rawInvolvedPersons) {
            try {
                const parsed = typeof rawInvolvedPersons === "string"
                    ? JSON.parse(rawInvolvedPersons)
                    : rawInvolvedPersons;
                if (!Array.isArray(parsed)) throw new Error("not an array");
                involvedPersons = parsed.map((entry) => {
                    const userId = Number(typeof entry === "object" ? entry.userId : entry);
                    const submittedRole = typeof entry === "object" ? String(entry.role || "other") : "other";
                    if (!Number.isInteger(userId) || userId <= 0 || !INVOLVED_PERSON_ROLES.has(submittedRole)) {
                        throw new Error("invalid person");
                    }
                    return { userId, submittedRole };
                });
            } catch {
                return res.status(400).json({ message: "The involved-person selection or role is invalid." });
            }
            involvedPersons = [...new Map(involvedPersons.map((person) => [person.userId, person])).values()];
            if (involvedPersons.some((person) => person.userId === Number(req.user.id))) {
                return res.status(400).json({ message: "You cannot add yourself as an involved student." });
            }
        }

        if (!title || !description || !category) {
            return res.status(400).json({ message: "Title, description, and category are required." });
        }

        let safety;
        try {
            safety = parseSafetyResponses(req.body.safetyResponses);
        } catch (error) {
            return res.status(400).json({ message: error.message });
        }

        let normalizedIncidentOccurredAt = null;
        if (incidentOccurredAt) {
            const parsedDate = new Date(incidentOccurredAt);
            if (Number.isNaN(parsedDate.getTime()) || parsedDate.getTime() > Date.now() + 5 * 60 * 1000) {
                return res.status(400).json({ message: "Incident date and time must be valid and cannot be in the future." });
            }
            normalizedIncidentOccurredAt = parsedDate;
        }
        const normalizedIncidentLocation = String(incidentLocation || "").trim();
        const normalizedAdditionalInformation = String(additionalInformation || "").trim();
        if (normalizedIncidentLocation.length > 255 || normalizedAdditionalInformation.length > 5000) {
            return res.status(400).json({ message: "Incident details exceed the allowed length." });
        }

        const conn = await pool.getConnection();
        let transactionStarted = false;
        try {
            const selectedCategory = await findCategoryByKey(conn, String(category).trim(), { activeOnly: true });
            if (!selectedCategory) {
                return res.status(400).json({ message: "Select a valid active concern category." });
            }
            const normalizedOtherDetail = String(otherCategoryDetail || "").trim();
            if (selectedCategory.requiresOtherDetail && !normalizedOtherDetail) {
                return res.status(400).json({ message: "Please describe the type of concern when selecting Other." });
            }

            const [activeYears] = await conn.query(
                "SELECT id FROM school_years WHERE status = 'active' LIMIT 1"
            );
            const activeSchoolYearId = activeYears[0]?.id || null;

            const [existing] = await conn.query(
                `SELECT id FROM concerns 
                 WHERE user_id = ? AND title = ? AND status IN ('pending', 'read', 'in_review') LIMIT 1`,
                [req.user.id, title]
            );
            if (existing.length) {
                return res.status(409).json({
                    message:
                        "You already submitted this concern. Please wait for the counselor to respond or update the existing concern.",
                });
            }

            const involvedStudentIds = involvedPersons.map((person) => person.userId);
            if (involvedStudentIds.length > 0) {
                const [eligibleStudents] = await conn.query(
                    `SELECT id
                     FROM users
                     WHERE role = 'student'
                       AND account_status = 'active'
                       AND id IN (?)`,
                    [involvedStudentIds]
                );
                const eligibleIds = new Set(eligibleStudents.map((student) => Number(student.id)));
                const hasUnavailableStudent = involvedStudentIds.some((id) => !eligibleIds.has(id));

                if (hasUnavailableStudent) {
                    return res.status(400).json({
                        message: "One or more involved students are unavailable or no longer active. Remove them and try again.",
                    });
                }
            }

            await conn.beginTransaction();
            transactionStarted = true;

            const [result] = await conn.query(
                `INSERT INTO concerns
                 (user_id, school_year_id, title, description, category, category_id, other_category_detail, status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
                [
                    req.user.id,
                    activeSchoolYearId,
                    title,
                    description,
                    selectedCategory.key,
                    selectedCategory.id,
                    normalizedOtherDetail || null,
                ]
            );

            await saveIntakeDetails(conn, result.insertId, {
                incidentOccurredAt: normalizedIncidentOccurredAt,
                incidentLocation: normalizedIncidentLocation || null,
                additionalInformation: normalizedAdditionalInformation || null,
                safety,
            });

            await conn.query(
                `INSERT INTO concern_status_history (concern_id, changed_by, old_status, new_status)
                 VALUES (?, ?, NULL, 'pending')`,
                [result.insertId, req.user.id]
            );

            if (involvedPersons.length > 0) {
                const values = involvedPersons.map((person) => [result.insertId, person.userId, person.submittedRole]);
                await conn.query(
                    `INSERT IGNORE INTO concern_involved_students (concern_id, user_id, submitted_role) VALUES ?`,
                    [values]
                );
            }

            const files = Array.isArray(req.files) ? req.files : [];
            if (files.length > 0) {
                const __filename = fileURLToPath(import.meta.url);
                const __dirname = path.dirname(__filename);
                const uploadDir = path.join(__dirname, "..", "uploads");
                if (!fs.existsSync(uploadDir)) {
                    fs.mkdirSync(uploadDir, { recursive: true });
                }

                for (const f of files) {
                    const ext = path.extname(f.originalname).toLowerCase();
                    const stored = `concern_${result.insertId}_${Date.now()}_${Math.random()
                        .toString(36)
                        .slice(2)}${ext}`;
                    const filePath = path.join(uploadDir, stored);
                    fs.writeFileSync(filePath, f.buffer);
                    await conn.query(
                        `INSERT INTO concern_attachments (concern_id, original_name, stored_name, mime_type, size)
                         VALUES (?, ?, ?, ?, ?)`,
                        [result.insertId, f.originalname, stored, f.mimetype, f.size]
                    );
                }
            }

            const [rows] = await conn.query(
                `SELECT c.*, sy.label AS school_year_label, u.first_name, u.last_name, u.lrn,
                        cc.\`key\` AS category_key, cc.label AS category_label,
                        cc.group_key AS category_group_key, cc.group_label AS category_group_label,
                        cid.immediate_action_required, cid.safety_gate_triggered_at,
                        ua.id AS urgent_alert_id, ua.acknowledged_at AS urgent_alert_acknowledged_at
                 FROM concerns c
                 LEFT JOIN school_years sy ON c.school_year_id = sy.id
                 LEFT JOIN concern_categories cc ON c.category_id = cc.id
                 LEFT JOIN concern_intake_details cid ON c.id = cid.concern_id
                 LEFT JOIN urgent_alerts ua ON c.id = ua.concern_id AND ua.alert_type = 'safety_gate'
                 JOIN users u ON c.user_id = u.id
                 WHERE c.id = ?`,
                [result.insertId]
            );
            const concern = buildConcernResponse(rows[0]);

            const [counselors] = await conn.query(
                `SELECT id FROM users
                 WHERE role = 'guidance_counselor'
                   AND (account_status IS NULL OR account_status IN ('active', 'approved'))`
            );
            if (counselors.length === 1) {
                await conn.query(
                    `INSERT INTO concern_assignments
                     (concern_id, assigned_user_id, assigned_role, assigned_by, reason)
                     VALUES (?, ?, 'guidance_counselor', ?, 'Automatically assigned to the only active guidance counselor.')`,
                    [result.insertId, counselors[0].id, counselors[0].id]
                );
                await conn.query(
                    `UPDATE concerns SET lifecycle_stage = 'triage', updated_at = NOW()
                     WHERE id = ? AND lifecycle_stage = 'submitted'`,
                    [result.insertId]
                );
            }
            let urgentAlertId = null;
            if (safety.immediateActionRequired) {
                urgentAlertId = await createUrgentAlert(conn, result.insertId, safety.triggeringIndicators);
                concern.urgentAlert = { id: urgentAlertId, acknowledged: false, acknowledgedAt: null };
            }
            const notifMsg = safety.immediateActionRequired
                ? "Urgent safety alert: A new concern requires immediate authorized review."
                : "A new student concern is ready for authorized review.";
            for (const c of counselors) {
                await conn.query(
                    `INSERT INTO notifications (user_id, concern_id, urgent_alert_id, message, type)
                     VALUES (?, ?, ?, ?, 'info')`,
                    [c.id, result.insertId, urgentAlertId, notifMsg]
                );
            }

            await conn.commit();
            transactionStarted = false;

            for (const c of counselors) {
                sendToUser(c.id, "notification:new", {
                    message: notifMsg,
                    concernId: result.insertId,
                    urgentAlertId,
                    urgent: Boolean(urgentAlertId),
                });
            }

            broadcastToRole("guidance_counselor", "concern:new", concern);

            // Email is sent in the background so a slow or failing mail
            // server never delays or blocks the student's submission.
            alertCounselorsOfNewConcern({
                req,
                concernId: result.insertId,
                urgent: Boolean(urgentAlertId),
                counselorIds: counselors.map(c => c.id),
                submittedAt: concern.createdAt,
            });

            return res.status(201).json(concern);
        } catch (error) {
            if (transactionStarted) await conn.rollback();
            throw error;
        } finally {
            conn.release();
        }
    } catch (error) {
        console.error("createConcern error:", error);
        return res.status(500).json({ message: "Unable to submit concern." });
    }
};

export const getConcerns = async (req, res) => {
    try {
        const {
            status,
            category,
            severity,
            classification,
            assigneeId,
            dueStatus,
            lifecycleStage,
            archiveState,
            sortBy = "created_at",
            sortOrder = "DESC",
        } = req.query;
        const conn = await pool.getConnection();
        try {
            const params = [];
            const isCounselor = req.user.role === "guidance_counselor";
            let query = isCounselor
                ? `SELECT c.*, u.first_name, u.last_name, u.lrn,
                           sy.label AS school_year_label,
                           cc.\`key\` AS category_key, cc.label AS category_label,
                           cc.group_key AS category_group_key, cc.group_label AS category_group_label,
                           cid.immediate_action_required, cid.safety_gate_triggered_at,
                           ua.id AS urgent_alert_id, ua.acknowledged_at AS urgent_alert_acknowledged_at,
                           ca.severity, ca.confidentiality_level, ca.response_due_at, ca.assessed_at,
                           cass.id AS assignment_id, cass.assigned_user_id, cass.assigned_role, cass.assigned_at,
                           assignee.first_name AS assigned_first, assignee.last_name AS assigned_last,
                           (SELECT COUNT(*) FROM concerns c2 WHERE c2.user_id = c.user_id) AS concern_count
                    FROM concerns c
                    LEFT JOIN school_years sy ON c.school_year_id = sy.id
                    LEFT JOIN concern_categories cc ON c.category_id = cc.id
                    LEFT JOIN concern_intake_details cid ON c.id = cid.concern_id
                    LEFT JOIN urgent_alerts ua ON c.id = ua.concern_id AND ua.alert_type = 'safety_gate'
                    LEFT JOIN concern_assessments ca ON c.id = ca.concern_id
                    LEFT JOIN concern_assignments cass ON cass.id = (
                        SELECT ca2.id FROM concern_assignments ca2
                        WHERE ca2.concern_id = c.id AND ca2.ended_at IS NULL
                        ORDER BY ca2.assigned_at DESC, ca2.id DESC LIMIT 1
                    )
                    LEFT JOIN users assignee ON cass.assigned_user_id = assignee.id
                    JOIN users u ON c.user_id = u.id
                    WHERE 1=1`
                : `SELECT c.*, sy.label AS school_year_label,
                          cc.\`key\` AS category_key, cc.label AS category_label,
                          cc.group_key AS category_group_key, cc.group_label AS category_group_label
                   FROM concerns c
                   LEFT JOIN school_years sy ON c.school_year_id = sy.id
                   LEFT JOIN concern_categories cc ON c.category_id = cc.id
                   WHERE c.user_id = ?`;

            if (!isCounselor) {
                params.push(req.user.id);
            }

            // Counselors work in separate active/archive queues. Students, however,
            // must retain read-only visibility of their own resolved cases even after
            // records management moves them to the archive. Allow an explicit student
            // archive filter, but do not hide archived history from the default list.
            if (isCounselor) {
                const requestedArchiveState = archiveState === "archived" || status === "deleted" ? "archived" : "active";
                query += " AND c.record_state = ?";
                params.push(requestedArchiveState);
            } else if (archiveState === "archived" || archiveState === "active") {
                query += " AND c.record_state = ?";
                params.push(archiveState);
            }

            if (status && status !== "deleted" && VALID_STATUS_FILTERS.includes(status)) {
                if (status === "in_progress") {
                    query += " AND c.status IN (?, ?)";
                    params.push("read", "in_review");
                } else {
                    query += " AND c.status = ?";
                    params.push(status);
                }
            }

            if (lifecycleStage && ["submitted", "triage", "assessed", "active_intervention", "referred", "follow_up", "closure_review", "closed", "withdrawn"].includes(lifecycleStage)) {
                query += " AND c.lifecycle_stage = ?";
                params.push(lifecycleStage);
            }

            if (category) {
                query += " AND (cc.`key` = ? OR (c.category_id IS NULL AND c.category = ?))";
                params.push(category, category === "general_legacy" ? "general" : category);
            }

            if (isCounselor && severity && ["general", "moderate", "high_risk", "unassessed"].includes(severity)) {
                query += severity === "unassessed" ? " AND ca.id IS NULL" : " AND ca.severity = ?";
                if (severity !== "unassessed") params.push(severity);
            }
            if (isCounselor && classification) {
                query += ` AND EXISTS (
                    SELECT 1 FROM concern_special_classifications csc
                    JOIN special_classifications sc ON csc.classification_id = sc.id
                    WHERE csc.concern_id = c.id AND csc.active = 1 AND sc.\`key\` = ?
                )`;
                params.push(classification);
            }
            const normalizedAssigneeId = Number(assigneeId);
            if (isCounselor && Number.isInteger(normalizedAssigneeId) && normalizedAssigneeId > 0) {
                query += " AND cass.assigned_user_id = ?";
                params.push(normalizedAssigneeId);
            }
            if (isCounselor && dueStatus === "overdue") query += " AND ca.response_due_at < NOW()";
            if (isCounselor && dueStatus === "due_soon") query += " AND ca.response_due_at BETWEEN NOW() AND DATE_ADD(NOW(), INTERVAL 7 DAY)";
            if (isCounselor && dueStatus === "no_deadline") query += " AND ca.response_due_at IS NULL";

            const sortableColumns = ["created_at", "updated_at", "status", "category"];
            const column = sortableColumns.includes(sortBy) ? sortBy : "created_at";
            const order = sortOrder?.toUpperCase() === "ASC" ? "ASC" : "DESC";
            query += ` ORDER BY c.${column} ${order}`;

            const [rows] = await conn.query(query, params);
            const concerns = rows.map(buildConcernResponse);

            if (isCounselor && concerns.length > 0) {
                const concernIds = concerns.map((c) => c.id);
                const [involvedRows] = await conn.query(
                    `SELECT cis.concern_id, cis.submitted_role, cis.confirmed_role,
                            u.id, u.first_name, u.last_name, u.lrn
                     FROM concern_involved_students cis
                     JOIN users u ON cis.user_id = u.id
                     WHERE cis.concern_id IN (?)`,
                    [concernIds]
                );
                const [caseClassificationRows] = await conn.query(
                    `SELECT csc.concern_id, sc.\`key\`, sc.label
                     FROM concern_special_classifications csc
                     JOIN special_classifications sc ON csc.classification_id = sc.id
                     WHERE csc.concern_id IN (?) AND csc.active = 1
                     ORDER BY sc.id`,
                    [concernIds]
                );
                const [followUpRows] = await conn.query(
                    `SELECT fu.* FROM concern_follow_ups fu
                     WHERE fu.concern_id IN (?) AND fu.status IN ('scheduled','due')
                     ORDER BY fu.due_at IS NULL, fu.due_at, fu.id`,
                    [concernIds]
                );
                const involvedMap = {};
                const caseClassificationMap = {};
                const nextFollowUpMap = {};
                for (const r of involvedRows) {
                    if (!involvedMap[r.concern_id]) involvedMap[r.concern_id] = [];
                    involvedMap[r.concern_id].push({
                        id: r.id,
                        firstName: r.first_name,
                        lastName: r.last_name,
                        lrn: r.lrn,
                        submittedRole: r.submitted_role,
                        confirmedRole: r.confirmed_role,
                    });
                }
                for (const row of caseClassificationRows) {
                    if (!caseClassificationMap[row.concern_id]) caseClassificationMap[row.concern_id] = [];
                    caseClassificationMap[row.concern_id].push({ key: row.key, label: row.label });
                }
                for (const row of followUpRows) {
                    if (!nextFollowUpMap[row.concern_id]) {
                        nextFollowUpMap[row.concern_id] = {
                            id: row.id,
                            dueAt: row.due_at,
                            contactType: row.contact_type,
                            dueState: calculateDueState(row),
                            legacyRequirement: Boolean(row.legacy_requirement),
                        };
                    }
                }
                for (const c of concerns) {
                    c.involvedStudents = involvedMap[c.id] || [];
                    c.classifications = caseClassificationMap[c.id] || [];
                    c.nextFollowUp = nextFollowUpMap[c.id] || null;
                }
            }

            const unreadCounts = await getUnreadMessageCounts(conn, req.user, concerns.map((c) => c.id));
            for (const c of concerns) c.unreadMessages = unreadCounts[c.id] || 0;

            return res.json(concerns);
        } finally {
            conn.release();
        }
    } catch (error) {
        console.error("getConcerns error:", error);
        return res.status(500).json({ message: "Unable to fetch concerns." });
    }
};

const insertNotification = async (conn, userId, concernId, message) => {
    await conn.query(
        `INSERT INTO notifications (user_id, concern_id, message, type) VALUES (?, ?, ?, 'status_update')`,
        [userId, concernId, message]
    );
};

export const updateConcernStatus = async (req, res) => {
    try {
        const { status } = req.body;
        const { id } = req.params;

        if (!STATUS_FLOW.includes(status)) {
            return res.status(400).json({ message: "Invalid status value." });
        }
        if (status === "resolved") {
            return res.status(409).json({ message: "Use the controlled closure workflow to close a concern." });
        }

        const conn = await pool.getConnection();
        try {
            const [concerns] = await conn.query(
                `SELECT c.*, u.first_name, u.last_name, u.id as user_id 
                 FROM concerns c 
                 JOIN users u ON c.user_id = u.id 
                 WHERE c.id = ?`,
                [id]
            );

            if (!concerns.length) {
                return res.status(404).json({ message: "Concern not found." });
            }

            const concern = concerns[0];
            const oldStatus = concern.status;

            if (!ALLOWED_STATUS_TRANSITIONS[oldStatus]?.has(status)) {
                return res.status(409).json({
                    message: `Concern status cannot move from ${oldStatus} to ${status}.`,
                });
            }

            await conn.query(
                "UPDATE concerns SET status = ?, updated_at = NOW() WHERE id = ?",
                [status, id]
            );

            await conn.query(
                `INSERT INTO concern_status_history (concern_id, changed_by, old_status, new_status)
                 VALUES (?, ?, ?, ?)`,
                [id, req.user.id, oldStatus, status]
            );

            const statusMessages = {
                pending: "Your concern has been received and is pending review.",
                read: "Your concern has been read by the guidance counselor.",
                in_review: "Your concern is currently in progress.",
                resolved: "Your concern has been resolved. Thank you for reaching out.",
            };

            await insertNotification(
                conn,
                concern.user_id,
                concern.id,
                `${concern.title} — ${statusMessages[status]}`
            );

            const [involvedRows] = await conn.query(
                `SELECT user_id FROM concern_involved_students WHERE concern_id = ?`,
                [id]
            );

            for (const row of involvedRows) {
                await conn.query(
                    `INSERT INTO notifications (user_id, concern_id, message, type) VALUES (?, ?, ?, 'status_update')`,
                    [row.user_id, id, `A concern in which you are listed has a status update: ${statusMessages[status]}`]
                );
            }

            const [updatedRows] = await conn.query(
                `SELECT c.*, sy.label AS school_year_label,
                        cc.\`key\` AS category_key, cc.label AS category_label,
                        cc.group_key AS category_group_key, cc.group_label AS category_group_label
                 FROM concerns c
                 LEFT JOIN school_years sy ON c.school_year_id = sy.id
                 LEFT JOIN concern_categories cc ON c.category_id = cc.id
                 WHERE c.id = ?`,
                [id]
            );
            const updated = buildConcernResponse(updatedRows[0]);

            const ssePayload = { concernId: Number(id), newStatus: status, updatedAt: updated.updatedAt };
            sendToUser(concern.user_id, "concern:statusUpdate", ssePayload);
            broadcastToRole("guidance_counselor", "concern:statusUpdate", ssePayload);
            sendToUser(concern.user_id, "notification:new", {
                message: `${concern.title} — ${statusMessages[status]}`,
            });

            for (const row of involvedRows) {
                sendToUser(row.user_id, "concern:statusUpdate", ssePayload);
                sendToUser(row.user_id, "notification:new", {
                    message: `A concern in which you are listed has a status update: ${statusMessages[status]}`,
                });
            }

            return res.json(updated);
        } finally {
            conn.release();
        }
    } catch (error) {
        console.error("updateConcernStatus error:", error);
        return res.status(500).json({ message: "Unable to update concern status." });
    }
};

export const deleteConcern = async (req, res) => {
    if (req.user) {
        return res.status(410).json({ message: "Legacy delete/archive is disabled. Complete the lifecycle and use the records archive action." });
    }
    try {
        const { id } = req.params;
        const conn = await pool.getConnection();
        try {
            const [rows] = await conn.query("SELECT user_id, status FROM concerns WHERE id = ?", [id]);
            if (!rows.length) {
                return res.status(404).json({ message: "Concern not found." });
            }

            if (rows[0].status === "deleted") {
                return res.status(404).json({ message: "Concern not found." });
            }

            await conn.query("UPDATE concerns SET status = 'deleted', updated_at = NOW() WHERE id = ?", [id]);
            await conn.query(
                `INSERT INTO concern_status_history (concern_id, changed_by, old_status, new_status)
                 VALUES (?, ?, ?, 'deleted')`,
                [id, req.user.id, rows[0].status]
            );

            const deletedPayload = { concernId: Number(id) };
            broadcastToRole("guidance_counselor", "concern:deleted", deletedPayload);
            sendToUser(rows[0].user_id, "concern:deleted", deletedPayload);

            return res.json({ message: "Concern deleted." });
        } finally {
            conn.release();
        }
    } catch (error) {
        console.error("deleteConcern error:", error);
        return res.status(500).json({ message: "Unable to delete concern." });
    }
};

export const getUrgentAlerts = async (req, res) => {
    try {
        const { acknowledged = "all" } = req.query;
        const conn = await pool.getConnection();
        try {
            let query = `SELECT ua.id, ua.concern_id, ua.alert_type, ua.recipient_role,
                                ua.triggering_indicators, ua.alerted_at, ua.acknowledged_at,
                                ua.initial_action, ua.acknowledged_by,
                                c.title, c.status,
                                u.first_name, u.last_name,
                                ack.first_name AS acknowledged_by_first,
                                ack.last_name AS acknowledged_by_last
                         FROM urgent_alerts ua
                         JOIN concerns c ON ua.concern_id = c.id
                         JOIN users u ON c.user_id = u.id
                         LEFT JOIN users ack ON ua.acknowledged_by = ack.id
                         WHERE ua.recipient_role = 'guidance_counselor'`;
            if (acknowledged === "true") query += " AND ua.acknowledged_at IS NOT NULL";
            if (acknowledged === "false") query += " AND ua.acknowledged_at IS NULL";
            query += " ORDER BY ua.alerted_at DESC";
            const [rows] = await conn.query(query);
            return res.json(rows.map((row) => ({
                id: row.id,
                concernId: row.concern_id,
                alertType: row.alert_type,
                recipientRole: row.recipient_role,
                triggeringIndicators: JSON.parse(row.triggering_indicators || "[]"),
                alertedAt: row.alerted_at,
                acknowledgedAt: row.acknowledged_at,
                acknowledgedBy: row.acknowledged_by
                    ? {
                          id: row.acknowledged_by,
                          name: `${row.acknowledged_by_first} ${row.acknowledged_by_last}`,
                      }
                    : null,
                initialAction: row.initial_action,
                concern: {
                    title: row.title,
                    status: row.status,
                    studentName: `${row.first_name} ${row.last_name}`,
                },
            })));
        } finally {
            conn.release();
        }
    } catch (error) {
        console.error("getUrgentAlerts error:", error);
        return res.status(500).json({ message: "Unable to fetch urgent alerts." });
    }
};

export const acknowledgeUrgentAlert = async (req, res) => {
    try {
        const alertId = Number(req.params.alertId);
        const initialAction = String(req.body.initialAction || "").trim();
        if (!Number.isInteger(alertId) || alertId <= 0) {
            return res.status(400).json({ message: "Invalid urgent alert." });
        }
        if (!initialAction || initialAction.length > 5000) {
            return res.status(400).json({ message: "Record the initial action taken before acknowledging the alert." });
        }

        const conn = await pool.getConnection();
        try {
            const [alerts] = await conn.query(
                `SELECT id, concern_id, acknowledged_by, acknowledged_at, initial_action
                 FROM urgent_alerts
                 WHERE id = ? AND recipient_role = 'guidance_counselor' LIMIT 1`,
                [alertId]
            );
            if (!alerts.length) return res.status(404).json({ message: "Urgent alert not found." });
            if (alerts[0].acknowledged_at) {
                return res.json({
                    id: alerts[0].id,
                    concernId: alerts[0].concern_id,
                    acknowledged: true,
                    acknowledgedAt: alerts[0].acknowledged_at,
                    acknowledgedBy: alerts[0].acknowledged_by,
                    initialAction: alerts[0].initial_action,
                });
            }

            await conn.query(
                `UPDATE urgent_alerts
                 SET acknowledged_by = ?, acknowledged_at = NOW(), initial_action = ?, updated_at = NOW()
                 WHERE id = ? AND acknowledged_at IS NULL`,
                [req.user.id, initialAction, alertId]
            );
            const [updatedRows] = await conn.query(
                "SELECT id, concern_id, acknowledged_by, acknowledged_at, initial_action FROM urgent_alerts WHERE id = ?",
                [alertId]
            );
            const updated = updatedRows[0];
            broadcastToRole("guidance_counselor", "urgent-alert:acknowledged", {
                alertId: updated.id,
                concernId: updated.concern_id,
                acknowledgedAt: updated.acknowledged_at,
            });
            return res.json({
                id: updated.id,
                concernId: updated.concern_id,
                acknowledged: true,
                acknowledgedAt: updated.acknowledged_at,
                acknowledgedBy: updated.acknowledged_by,
                initialAction: updated.initial_action,
            });
        } finally {
            conn.release();
        }
    } catch (error) {
        console.error("acknowledgeUrgentAlert error:", error);
        return res.status(500).json({ message: "Unable to acknowledge urgent alert." });
    }
};

export const downloadConcernAttachment = async (req, res) => {
    const { id, attachmentId } = req.params;
    const conn = await pool.getConnection();

    try {
        const access = await getConcernAccess(conn, id, req.user);
        if (!access.exists) {
            return res.status(404).json({ message: "Concern not found." });
        }
        if (!access.authorized) {
            return res.status(403).json({ message: "You are not allowed to access this concern." });
        }
        if (!["student", "guidance_counselor"].includes(req.user.role)) {
            return res.status(403).json({ message: "Attachment access is not included in this assigned scope." });
        }

        const [files] = await conn.query(
            `SELECT id, original_name, stored_name, mime_type, scan_status
             FROM concern_attachments
             WHERE id = ? AND concern_id = ?
             LIMIT 1`,
            [attachmentId, id]
        );
        if (!files.length) {
            return res.status(404).json({ message: "Attachment not found." });
        }

        const file = files[0];
        if (file.scan_status === "blocked") {
            return res.status(423).json({ message: "This attachment is blocked." });
        }

        const __filename = fileURLToPath(import.meta.url);
        const __dirname = path.dirname(__filename);
        const uploadsDirectory = path.resolve(__dirname, "..", "uploads");
        const filePath = path.resolve(uploadsDirectory, path.basename(file.stored_name));
        if (!filePath.startsWith(`${uploadsDirectory}${path.sep}`) || !fs.existsSync(filePath)) {
            return res.status(404).json({ message: "Attachment file not found." });
        }

        res.setHeader("Content-Type", file.mime_type || "application/octet-stream");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Cache-Control", "private, no-store");
        await writeAuditEvent({ conn, req, concernId: id, eventType: "attachment_download", entityType: "concern_attachment", entityId: attachmentId, metadata: { scanStatus: file.scan_status || "not_scanned" } });
        return res.download(filePath, path.basename(file.original_name));
    } catch (error) {
        console.error("downloadConcernAttachment error:", error);
        return res.status(500).json({ message: "Unable to download attachment." });
    } finally {
        conn.release();
    }
};

export const restoreConcern = async (req, res) => {
    try {
        const { id } = req.params;
        const conn = await pool.getConnection();
        try {
            const [rows] = await conn.query(
                "SELECT id, user_id, title, status FROM concerns WHERE id = ?",
                [id]
            );

            if (!rows.length) {
                return res.status(404).json({ message: "Concern not found." });
            }

            const concern = rows[0];
            if (concern.status !== "deleted") {
                return res.status(400).json({ message: "Only archived concerns can be restored." });
            }

            const [historyRows] = await conn.query(
                `SELECT old_status
                 FROM concern_status_history
                 WHERE concern_id = ?
                   AND new_status = 'deleted'
                 ORDER BY created_at DESC, id DESC
                 LIMIT 1`,
                [id]
            );
            const restoreStatus = STATUS_FLOW.includes(historyRows[0]?.old_status)
                ? historyRows[0].old_status
                : "in_review";
            const restoreLabel = restoreStatus === "in_review" ? "in review" : restoreStatus.replace("_", " ");

            await conn.query(
                "UPDATE concerns SET status = ?, updated_at = NOW() WHERE id = ?",
                [restoreStatus, id]
            );

            await conn.query(
                `INSERT INTO concern_status_history (concern_id, changed_by, old_status, new_status)
                 VALUES (?, ?, 'deleted', ?)`,
                [id, req.user.id, restoreStatus]
            );

            await insertNotification(
                conn,
                concern.user_id,
                concern.id,
                `${concern.title} — Your archived concern has been restored to ${restoreLabel}.`
            );

            const [updatedRows] = await conn.query(
                `SELECT c.*, sy.label AS school_year_label, u.first_name, u.last_name, u.lrn,
                        cc.\`key\` AS category_key, cc.label AS category_label,
                        cc.group_key AS category_group_key, cc.group_label AS category_group_label
                 FROM concerns c
                 LEFT JOIN school_years sy ON c.school_year_id = sy.id
                 LEFT JOIN concern_categories cc ON c.category_id = cc.id
                 JOIN users u ON c.user_id = u.id
                 WHERE c.id = ?`,
                [id]
            );
            const updated = buildConcernResponse(updatedRows[0]);

            const ssePayload = { concernId: Number(id), newStatus: restoreStatus, updatedAt: updated.updatedAt };
            sendToUser(concern.user_id, "concern:statusUpdate", ssePayload);
            sendToUser(concern.user_id, "notification:new", {
                message: `${concern.title} — Your archived concern has been restored to ${restoreLabel}.`,
            });
            broadcastToRole("guidance_counselor", "concern:statusUpdate", ssePayload);

            return res.json({
                message: `Concern restored to ${restoreLabel}.`,
                concern: updated,
            });
        } finally {
            conn.release();
        }
    } catch (error) {
        console.error("restoreConcern error:", error);
        return res.status(500).json({ message: "Unable to restore concern." });
    }
};

export const generateConcernReport = async (req, res) => {
    try {
        const { startDate, endDate, status, category } = req.query;
        const conn = await pool.getConnection();
        try {
            const params = [];
            let query = `SELECT c.*, sy.label AS school_year_label, u.first_name, u.last_name, u.lrn,
                                cc.\`key\` AS category_key, cc.label AS category_label,
                                cc.group_key AS category_group_key, cc.group_label AS category_group_label
                         FROM concerns c 
                         LEFT JOIN school_years sy ON c.school_year_id = sy.id
                         LEFT JOIN concern_categories cc ON c.category_id = cc.id
                         JOIN users u ON c.user_id = u.id 
                         WHERE 1=1`;

            if (startDate) {
                query += " AND DATE(c.created_at) >= ?";
                params.push(startDate);
            }

            if (endDate) {
                query += " AND DATE(c.created_at) <= ?";
                params.push(endDate);
            }

            if (status && VALID_STATUS_FILTERS.includes(status)) {
                query += " AND c.status = ?";
                params.push(status);
            }

            if (category) {
                query += " AND (cc.`key` = ? OR (c.category_id IS NULL AND c.category = ?))";
                params.push(category, category === "general_legacy" ? "general" : category);
            }

            query += " ORDER BY c.created_at DESC";

            const [rows] = await conn.query(query, params);
            const concerns = rows.map(buildConcernResponse);

            if (concerns.length > 0) {
                const concernIds = concerns.map((c) => c.id);
                const [involvedRows] = await conn.query(
                    `SELECT cis.concern_id, u.id, u.first_name, u.last_name, u.lrn
                     FROM concern_involved_students cis
                     JOIN users u ON cis.user_id = u.id
                     WHERE cis.concern_id IN (?)`,
                    [concernIds]
                );
                const [classificationRows] = await conn.query(
                    `SELECT csc.concern_id, sc.\`key\`, sc.label
                     FROM concern_special_classifications csc
                     JOIN special_classifications sc ON csc.classification_id = sc.id
                     WHERE csc.concern_id IN (?) AND csc.active = 1
                     ORDER BY sc.id`,
                    [concernIds]
                );
                const involvedMap = {};
                const classificationMap = {};
                for (const r of involvedRows) {
                    if (!involvedMap[r.concern_id]) involvedMap[r.concern_id] = [];
                    involvedMap[r.concern_id].push({
                        id: r.id,
                        firstName: r.first_name,
                        lastName: r.last_name,
                        lrn: r.lrn,
                    });
                }
                for (const row of classificationRows) {
                    if (!classificationMap[row.concern_id]) classificationMap[row.concern_id] = [];
                    classificationMap[row.concern_id].push({ key: row.key, label: row.label });
                }
                for (const c of concerns) {
                    c.involvedStudents = involvedMap[c.id] || [];
                    c.classifications = classificationMap[c.id] || [];
                }
            }

            const summary = {
                total: rows.length,
                byStatus: STATUS_FLOW.reduce((acc, key) => {
                    acc[key] = rows.filter((row) => row.status === key).length;
                    return acc;
                }, {}),
                byStage: rows.reduce((acc, row) => {
                    // Same rule as the screens: "submitted" until opened, then "triage".
                    const storedStage = row.lifecycle_stage || "submitted";
                    const stage = row.status === "pending" && ["submitted", "triage"].includes(storedStage)
                        ? "submitted"
                        : (storedStage === "submitted" ? "triage" : storedStage);
                    acc[stage] = (acc[stage] || 0) + 1;
                    return acc;
                }, {}),
                byCategory: rows.reduce((acc, row) => {
                    const categoryKey = row.category_key || (row.category === "general" ? "general_legacy" : row.category);
                    acc[categoryKey] = (acc[categoryKey] || 0) + 1;
                    return acc;
                }, {}),
            };

            return res.json({
                generatedAt: new Date().toISOString(),
                summary,
                concerns,
            });
        } finally {
            conn.release();
        }
    } catch (error) {
        console.error("generateConcernReport error:", error);
        return res.status(500).json({ message: "Unable to generate report." });
    }
};

export const getFlaggedStudents = async (req, res) => {
    try {
        const conn = await pool.getConnection();
        try {
            let schoolYearId = Number(req.query.schoolYearId);
            let schoolYear;

            if (req.query.schoolYearId !== undefined && (!Number.isInteger(schoolYearId) || schoolYearId <= 0)) {
                return res.status(400).json({ message: "A valid school year is required." });
            }

            if (req.query.schoolYearId !== undefined) {
                const [years] = await conn.query(
                    "SELECT id, label, status FROM school_years WHERE id = ? LIMIT 1",
                    [schoolYearId]
                );
                schoolYear = years[0];
            } else {
                const [years] = await conn.query(
                    "SELECT id, label, status FROM school_years WHERE status = 'active' LIMIT 1"
                );
                schoolYear = years[0];
                schoolYearId = Number(schoolYear?.id);
            }

            if (!schoolYear) {
                return res.status(404).json({ message: "School year not found." });
            }

            const [reporterRows] = await conn.query(
                `SELECT u.id, u.first_name, u.last_name, u.lrn, u.account_status,
                        COUNT(DISTINCT c.id) AS activity_count,
                        COUNT(DISTINCT CASE WHEN c.status = 'deleted' THEN c.id END) AS archived_count,
                        COUNT(DISTINCT CASE WHEN c.status <> 'deleted' THEN c.id END) AS current_count
                 FROM concerns c
                 JOIN users u ON c.user_id = u.id
                 WHERE c.school_year_id = ?
                 GROUP BY u.id, u.first_name, u.last_name, u.lrn, u.account_status
                 HAVING activity_count >= 2
                 ORDER BY activity_count DESC, u.last_name, u.first_name`,
                [schoolYearId]
            );
            const [involvedRows] = await conn.query(
                `SELECT u.id, u.first_name, u.last_name, u.lrn, u.account_status,
                        COUNT(DISTINCT c.id) AS activity_count,
                        COUNT(DISTINCT CASE WHEN c.status = 'deleted' THEN c.id END) AS archived_count,
                        COUNT(DISTINCT CASE WHEN c.status <> 'deleted' THEN c.id END) AS current_count
                 FROM concern_involved_students cis
                 JOIN concerns c ON c.id = cis.concern_id
                 JOIN users u ON u.id = cis.user_id
                 WHERE c.school_year_id = ?
                 GROUP BY u.id, u.first_name, u.last_name, u.lrn, u.account_status
                 HAVING activity_count >= 2
                 ORDER BY activity_count DESC, u.last_name, u.first_name`,
                [schoolYearId]
            );

            const mapStudent = (r, countKey) => ({
                    id: r.id,
                    firstName: r.first_name,
                    lastName: r.last_name,
                    lrn: r.lrn,
                    accountStatus: r.account_status,
                    [countKey]: Number(r.activity_count),
                    currentCount: Number(r.current_count),
                    archivedCount: Number(r.archived_count),
                });

            return res.json({
                schoolYear: {
                    id: schoolYear.id,
                    label: schoolYear.label,
                    status: schoolYear.status,
                },
                frequentReporters: reporterRows.map((row) => mapStudent(row, "reportCount")),
                frequentlyInvolved: involvedRows.map((row) => mapStudent(row, "involvedCount")),
            });
        } finally {
            conn.release();
        }
    } catch (error) {
        console.error("getFlaggedStudents error:", error);
        return res.status(500).json({ message: "Unable to fetch flagged students." });
    }
};

export const notifyParent = async (req, res) => {
    try {
        const { id } = req.params;
        const conn = await pool.getConnection();
        try {
            const [rows] = await conn.query(
                `SELECT c.title, c.category, c.status, cc.label AS category_label,
                        u.first_name, u.last_name, u.parent_email, u.parent_name
                 FROM concerns c
                 JOIN users u ON c.user_id = u.id
                 LEFT JOIN concern_categories cc ON c.category_id = cc.id
                 WHERE c.id = ?`,
                [id]
            );

            if (!rows.length) {
                return res.status(404).json({ message: "Concern not found." });
            }

            const concern = rows[0];

            if (!concern.parent_email) {
                return res.status(400).json({ message: "No parent email on file for this student." });
            }

            if (!isMailConfigured()) {
                return res.status(503).json({ message: "Email service is not configured. Please set up Gmail OAuth in .env." });
            }

            const counselorName = `${req.user.firstName} ${req.user.lastName}`;

            await sendParentConcernNotificationEmail({
                to: concern.parent_email,
                parentName: concern.parent_name || "Parent/Guardian",
                studentName: `${concern.first_name} ${concern.last_name}`,
                concernTitle: concern.title,
                concernCategory: concern.category_label || concern.category,
                counselorName,
            });

            await conn.query(
                `INSERT INTO notifications (user_id, concern_id, message, type)
                 VALUES ((SELECT user_id FROM concerns WHERE id = ?), ?, ?, 'info')`,
                [id, id, `Parent/guardian has been notified about: ${concern.title}`]
            );

            const notifiedParents = [{ studentName: `${concern.first_name} ${concern.last_name}`, email: concern.parent_email }];
            const skippedInvolved = [];

            const [involvedRows] = await conn.query(
                `SELECT u.id, u.first_name, u.last_name, u.parent_email, u.parent_name
                 FROM concern_involved_students cis
                 JOIN users u ON cis.user_id = u.id
                 WHERE cis.concern_id = ?`,
                [id]
            );

            for (const inv of involvedRows) {
                if (!inv.parent_email) {
                    skippedInvolved.push(`${inv.first_name} ${inv.last_name}`);
                    continue;
                }
                try {
                    await sendParentConcernNotificationEmail({
                        to: inv.parent_email,
                        parentName: inv.parent_name || "Parent/Guardian",
                        studentName: `${inv.first_name} ${inv.last_name}`,
                        concernTitle: concern.title,
                        concernCategory: concern.category_label || concern.category,
                        counselorName,
                    });
                    notifiedParents.push({ studentName: `${inv.first_name} ${inv.last_name}`, email: inv.parent_email });

                    await conn.query(
                        `INSERT INTO notifications (user_id, concern_id, message, type)
                         VALUES (?, ?, ?, 'info')`,
                        [inv.id, id, `Your parent/guardian has been notified about: ${concern.title}`]
                    );
                } catch (emailErr) {
                    console.error(`Failed to notify parent of involved student ${inv.id}:`, emailErr);
                    skippedInvolved.push(`${inv.first_name} ${inv.last_name}`);
                }
            }

            let message = `Parent notification email sent to ${notifiedParents.length} parent(s).`;
            if (skippedInvolved.length > 0) {
                message += ` Skipped (no parent email): ${skippedInvolved.join(", ")}.`;
            }

            return res.json({
                message,
                notifiedCount: notifiedParents.length,
                skippedStudents: skippedInvolved,
            });
        } finally {
            conn.release();
        }
    } catch (error) {
        console.error("notifyParent error:", error);
        return res.status(500).json({ message: "Unable to send parent notification." });
    }
};
