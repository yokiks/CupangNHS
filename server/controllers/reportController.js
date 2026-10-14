import pool from "../config/db.js";
import { getConcernAccess } from "../services/concernAccess.js";

const parseJsonValue = (value, fallback = null) => {
    if (value === null || value === undefined || value === "") return fallback;
    if (typeof value !== "string") return value;
    try { return JSON.parse(value); } catch { return fallback; }
};

export const saveConcernReport = async (req, res) => {
    try {
        const { id } = req.params;
        const { adminNotes, findings, recommendations, closingRemarks, followUpRequired } = req.body;

        const conn = await pool.getConnection();
        try {
            const [concerns] = await conn.query("SELECT id FROM concerns WHERE id = ?", [id]);
            if (!concerns.length) {
                return res.status(404).json({ message: "Concern not found." });
            }

            const [existing] = await conn.query(
                "SELECT id FROM concern_reports WHERE concern_id = ?",
                [id]
            );

            if (existing.length) {
                await conn.query(
                    `UPDATE concern_reports
                     SET admin_notes = ?, findings = ?, recommendations = ?,
                         closing_remarks = ?, follow_up_required = ?, updated_at = NOW()
                     WHERE concern_id = ?`,
                    [
                        adminNotes || null,
                        findings || null,
                        recommendations || null,
                        closingRemarks || null,
                        followUpRequired ? 1 : 0,
                        id,
                    ]
                );
            } else {
                await conn.query(
                    `INSERT INTO concern_reports
                     (concern_id, counselor_id, admin_notes, findings, recommendations, closing_remarks, follow_up_required)
                     VALUES (?, ?, ?, ?, ?, ?, ?)`,
                    [
                        id,
                        req.user.id,
                        adminNotes || null,
                        findings || null,
                        recommendations || null,
                        closingRemarks || null,
                        followUpRequired ? 1 : 0,
                    ]
                );
            }

            if (followUpRequired) {
                const [activeFollowUps] = await conn.query(
                    `SELECT id FROM concern_follow_ups
                     WHERE concern_id = ? AND status IN ('scheduled','due') LIMIT 1`,
                    [id]
                );
                if (!activeFollowUps.length) {
                    await conn.query(
                        `INSERT INTO concern_follow_ups
                         (concern_id, assigned_owner_id, due_at, contact_type, status, legacy_requirement, student_visible, created_by)
                         VALUES (?, ?, NULL, 'Report checkbox follow-up requirement', 'scheduled', 1, 0, ?)`,
                        [id, req.user.id, req.user.id]
                    );
                }
            }

            const [rows] = await conn.query(
                "SELECT * FROM concern_reports WHERE concern_id = ?",
                [id]
            );

            const report = rows[0];
            return res.json({
                id: report.id,
                concernId: report.concern_id,
                counselorId: report.counselor_id,
                adminNotes: report.admin_notes,
                findings: report.findings,
                recommendations: report.recommendations,
                closingRemarks: report.closing_remarks,
                followUpRequired: Boolean(report.follow_up_required),
                createdAt: report.created_at,
                updatedAt: report.updated_at,
            });
        } finally {
            conn.release();
        }
    } catch (error) {
        console.error("saveConcernReport error:", error);
        return res.status(500).json({ message: "Unable to save report." });
    }
};

export const getConcernReport = async (req, res) => {
    try {
        const { id } = req.params;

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
                return res.status(403).json({ message: "Use the assigned scoped workspace for this case." });
            }

            const [concerns] = await conn.query(
                `SELECT c.*, u.first_name, u.last_name, u.lrn,
                        sy.label AS school_year_label,
                        sr.grade_level, sr.section,
                        cc.\`key\` AS category_key, cc.label AS category_label,
                        cc.group_key AS category_group_key, cc.group_label AS category_group_label
                 FROM concerns c
                 JOIN users u ON c.user_id = u.id
                 LEFT JOIN school_years sy ON sy.id = c.school_year_id
                 LEFT JOIN student_records sr ON u.lrn = sr.lrn
                 LEFT JOIN concern_categories cc ON c.category_id = cc.id
                 WHERE c.id = ?`,
                [id]
            );

            if (!concerns.length) {
                return res.status(404).json({ message: "Concern not found." });
            }

            const concern = concerns[0];

            const [reportRows] = await conn.query(
                "SELECT * FROM concern_reports WHERE concern_id = ?",
                [id]
            );

            const [historyRows] = await conn.query(
                `SELECT csh.*, u.first_name AS changed_by_first, u.last_name AS changed_by_last
                 FROM concern_status_history csh
                 JOIN users u ON csh.changed_by = u.id
                 WHERE csh.concern_id = ?
                 ORDER BY csh.created_at ASC`,
                [id]
            );

            const [files] = await conn.query(
                `SELECT id, original_name, stored_name, mime_type, size, scan_status, created_at
                 FROM concern_attachments WHERE concern_id = ? ORDER BY id DESC`,
                [id]
            );

            const [involvedRows] = await conn.query(
                `SELECT u.id, u.first_name, u.last_name, u.lrn,
                        cis.submitted_role, cis.confirmed_role
                 FROM concern_involved_students cis
                 JOIN users u ON cis.user_id = u.id
                 WHERE cis.concern_id = ?`,
                [id]
            );

            const [intakeRows] = await conn.query(
                `SELECT incident_occurred_at, incident_location, additional_information,
                        immediate_danger_response, self_harm_response, violence_threat_response,
                        suspected_abuse_response, urgent_help_response, other_urgent_safety_response,
                        immediate_action_required, safety_gate_triggered_at
                 FROM concern_intake_details WHERE concern_id = ? LIMIT 1`,
                [id]
            );

            const report = reportRows[0] || null;
            const isCounselor = req.user.role === "guidance_counselor";
            const intake = intakeRows[0] || null;
            let urgentAlert = null;
            if (isCounselor) {
                const [alertRows] = await conn.query(
                    `SELECT ua.id, ua.alert_type, ua.triggering_indicators, ua.alerted_at,
                            ua.acknowledged_by, ua.acknowledged_at, ua.initial_action,
                            u.first_name AS acknowledged_by_first, u.last_name AS acknowledged_by_last
                     FROM urgent_alerts ua
                     LEFT JOIN users u ON ua.acknowledged_by = u.id
                     WHERE ua.concern_id = ? AND ua.alert_type = 'safety_gate' LIMIT 1`,
                    [id]
                );
                if (alertRows[0]) {
                    const alert = alertRows[0];
                    urgentAlert = {
                        id: alert.id,
                        alertType: alert.alert_type,
                        triggeringIndicators: parseJsonValue(alert.triggering_indicators, []),
                        alertedAt: alert.alerted_at,
                        acknowledged: Boolean(alert.acknowledged_at),
                        acknowledgedAt: alert.acknowledged_at,
                        acknowledgedBy: alert.acknowledged_by
                            ? {
                                  id: alert.acknowledged_by,
                                  name: `${alert.acknowledged_by_first} ${alert.acknowledged_by_last}`,
                              }
                            : null,
                        initialAction: alert.initial_action,
                    };
                }
            }

            // Structured workflow data is intentionally included only in the
            // counselor report. The student-facing report remains minimized.
            let workflow = null;
            if (isCounselor) {
                const [assessmentRows, assignmentRows, procedureRows, interventionRows, referralRows, coordinationRows, followUpRows, closureRows] = await Promise.all([
                    conn.query(
                        `SELECT ca.*, u.first_name AS assessor_first, u.last_name AS assessor_last
                         FROM concern_assessments ca
                         JOIN users u ON u.id = ca.assessor_id
                         WHERE ca.concern_id = ? LIMIT 1`, [id]
                    ),
                    conn.query(
                        `SELECT ca.id, ca.assigned_role, ca.assigned_at, ca.reason,
                                u.id AS user_id, u.first_name, u.last_name
                         FROM concern_assignments ca
                         JOIN users u ON u.id = ca.assigned_user_id
                         WHERE ca.concern_id = ? AND ca.ended_at IS NULL
                         ORDER BY ca.assigned_at DESC, ca.id DESC LIMIT 1`, [id]
                    ),
                    conn.query(
                        `SELECT cp.id, cp.source, cp.decision, cp.decision_reason, cp.decided_at,
                                pp.name, pp.key, pp.reference_code
                         FROM concern_procedures cp
                         JOIN policies_and_procedures pp ON pp.id = cp.policy_or_procedure_id
                         WHERE cp.concern_id = ? ORDER BY cp.id ASC`, [id]
                    ),
                    conn.query(
                        `SELECT ci.id, ci.intervention_type, ci.plan, ci.target_outcome, ci.safeguards,
                                ci.started_at, ci.completed_at, ci.status, ci.outcome,
                                u.first_name, u.last_name
                         FROM concern_interventions ci
                         JOIN users u ON u.id = ci.responsible_user_id
                         WHERE ci.concern_id = ? ORDER BY ci.id DESC`, [id]
                    ),
                    conn.query(
                        `SELECT cr.id, cr.destination_type, cr.destination_name, cr.urgency, cr.reason,
                                cr.information_disclosed, cr.authority_or_consent_note, cr.referred_at,
                                cr.handoff_at, cr.accepted_at, cr.status, cr.outcome, cr.next_action
                         FROM concern_referrals cr WHERE cr.concern_id = ? ORDER BY cr.id DESC`, [id]
                    ),
                    conn.query(
                        `SELECT cc.id, cc.coordination_type, cc.person_contacted, cc.contact_method,
                                cc.reason, cc.information_disclosed, cc.coordinated_at, cc.delivery_status,
                                cc.outcome, cc.agreed_action
                         FROM concern_coordination cc WHERE cc.concern_id = ? ORDER BY cc.id DESC`, [id]
                    ),
                    conn.query(
                        `SELECT fu.id, fu.due_at, fu.completed_at, fu.contact_type, fu.progress_outcome,
                                fu.remaining_risk, fu.next_action, fu.next_follow_up_at, fu.status,
                                u.first_name, u.last_name
                         FROM concern_follow_ups fu
                         LEFT JOIN users u ON u.id = fu.assigned_owner_id
                         WHERE fu.concern_id = ? ORDER BY fu.id DESC`, [id]
                    ),
                    conn.query(
                        `SELECT cl.*, u.first_name AS closed_first, u.last_name AS closed_last
                         FROM concern_closures cl JOIN users u ON u.id = cl.closed_by
                         WHERE cl.concern_id = ? ORDER BY cl.closed_at DESC LIMIT 1`, [id]
                    ),
                ]);

                const assessment = assessmentRows[0][0] || null;
                const assignment = assignmentRows[0][0] || null;
                const closure = closureRows[0][0] || null;
                workflow = {
                    assessment: assessment ? {
                        severity: assessment.severity,
                        severityRationale: assessment.severity_rationale,
                        safetyReviewCompleted: Boolean(assessment.immediate_safety_review_completed),
                        immediateDangerIndicators: parseJsonValue(assessment.immediate_danger_indicators, []),
                        summary: assessment.assessment_summary,
                        confidentialityLevel: assessment.confidentiality_level,
                        responseDueAt: assessment.response_due_at,
                        assessedAt: assessment.assessed_at,
                        assessorName: `${assessment.assessor_first} ${assessment.assessor_last}`,
                    } : null,
                    assignment: assignment ? {
                        id: assignment.id,
                        userId: assignment.user_id,
                        role: assignment.assigned_role,
                        name: `${assignment.first_name} ${assignment.last_name}`,
                        assignedAt: assignment.assigned_at,
                        reason: assignment.reason,
                    } : null,
                    procedures: procedureRows[0].map(row => ({
                        id: row.id, key: row.key, name: row.name, referenceCode: row.reference_code,
                        source: row.source, decision: row.decision, decisionReason: row.decision_reason, decidedAt: row.decided_at,
                    })),
                    interventions: interventionRows[0].map(row => ({
                        id: row.id, type: row.intervention_type, plan: row.plan, targetOutcome: row.target_outcome,
                        safeguards: row.safeguards, startedAt: row.started_at, completedAt: row.completed_at,
                        status: row.status, outcome: row.outcome,
                        responsibleName: `${row.first_name} ${row.last_name}`,
                    })),
                    referrals: referralRows[0].map(row => ({ ...row, destinationType: row.destination_type, destinationName: row.destination_name, informationDisclosed: row.information_disclosed, authorityOrConsentNote: row.authority_or_consent_note, referredAt: row.referred_at, handoffAt: row.handoff_at, acceptedAt: row.accepted_at, nextAction: row.next_action })),
                    coordination: coordinationRows[0].map(row => ({ ...row, coordinationType: row.coordination_type, personContacted: row.person_contacted, contactMethod: row.contact_method, informationDisclosed: row.information_disclosed, coordinatedAt: row.coordinated_at, deliveryStatus: row.delivery_status, agreedAction: row.agreed_action })),
                    followUps: followUpRows[0].map(row => ({ ...row, dueAt: row.due_at, completedAt: row.completed_at, contactType: row.contact_type, progressOutcome: row.progress_outcome, remainingRisk: row.remaining_risk, nextAction: row.next_action, nextFollowUpAt: row.next_follow_up_at, ownerName: row.first_name ? `${row.first_name} ${row.last_name}` : null })),
                    closure: closure ? { ...closure, closureReason: closure.closure_reason, caseOutcome: closure.case_outcome, interventionDisposition: closure.intervention_disposition, referralDisposition: closure.referral_disposition, followUpDisposition: closure.follow_up_disposition, residualRisk: closure.residual_risk, studentSafeSummary: closure.student_safe_summary, closedAt: closure.closed_at, closedByName: `${closure.closed_first} ${closure.closed_last}` } : null,
                };
            }

            const publicReport = report
                ? {
                      recommendations: report.recommendations,
                      closingRemarks: report.closing_remarks,
                      followUpRequired: Boolean(report.follow_up_required),
                      updatedAt: report.updated_at,
                  }
                : null;

            const internalReport = report
                ? {
                      id: report.id,
                      counselorId: report.counselor_id,
                      adminNotes: report.admin_notes,
                      findings: report.findings,
                      recommendations: report.recommendations,
                      closingRemarks: report.closing_remarks,
                      followUpRequired: Boolean(report.follow_up_required),
                      createdAt: report.created_at,
                      updatedAt: report.updated_at,
                  }
                : null;

            return res.json({
                concern: {
                    id: concern.id,
                    title: concern.title,
                    description: concern.description,
                    category: concern.category_key || (concern.category === "general" ? "general_legacy" : concern.category),
                    categoryLabel: concern.category_label || null,
                    categoryGroup: concern.category_group_key
                        ? { key: concern.category_group_key, label: concern.category_group_label }
                        : null,
                    otherCategoryDetail: concern.other_category_detail || null,
                    intakeDetails: intake
                        ? {
                              incidentOccurredAt: intake.incident_occurred_at,
                              incidentLocation: intake.incident_location,
                              additionalInformation: intake.additional_information,
                              safetyResponses: {
                                  immediateDanger: intake.immediate_danger_response,
                                  selfHarm: intake.self_harm_response,
                                  violenceThreat: intake.violence_threat_response,
                                  suspectedAbuse: intake.suspected_abuse_response,
                                  urgentHelp: intake.urgent_help_response,
                                  otherUrgentSafety: intake.other_urgent_safety_response,
                              },
                              immediateActionRequired: Boolean(intake.immediate_action_required),
                              safetyGateTriggeredAt: intake.safety_gate_triggered_at,
                          }
                        : null,
                    status: concern.status,
                    schoolYear: concern.school_year_id ? { id: concern.school_year_id, label: concern.school_year_label || null } : null,
                    lifecycleStage: concern.lifecycle_stage || null,
                    recordState: concern.record_state || "active",
                    createdAt: concern.created_at,
                    updatedAt: concern.updated_at,
                },
                student: {
                    id: concern.user_id,
                    firstName: concern.first_name,
                    lastName: concern.last_name,
                    lrn: isCounselor ? concern.lrn : undefined,
                    gradeLevel: concern.grade_level || null,
                    section: concern.section || null,
                },
                report: isCounselor ? internalReport : publicReport,
                involvedStudents: isCounselor ? involvedRows.map((r) => ({
                    id: r.id,
                    firstName: r.first_name,
                    lastName: r.last_name,
                    lrn: r.lrn,
                    submittedRole: r.submitted_role,
                    confirmedRole: r.confirmed_role,
                })) : undefined,
                urgentAlert: isCounselor ? urgentAlert : undefined,
                ...(isCounselor && workflow ? workflow : {}),
                statusHistory: historyRows.map((h) => ({
                    id: h.id,
                    oldStatus: h.old_status,
                    newStatus: h.new_status,
                    changedBy: isCounselor ? `${h.changed_by_first} ${h.changed_by_last}` : undefined,
                    timestamp: h.created_at,
                })),
                files: files.map((f) => ({
                    id: f.id,
                    name: f.original_name,
                    url: `/api/concerns/${id}/attachments/${f.id}`,
                    mimeType: f.mime_type,
                    size: f.size,
                    scanStatus: f.scan_status || "not_scanned",
                    createdAt: f.created_at,
                })),
            });
        } finally {
            conn.release();
        }
    } catch (error) {
        console.error("getConcernReport error:", error);
        return res.status(500).json({ message: "Unable to fetch report." });
    }
};
