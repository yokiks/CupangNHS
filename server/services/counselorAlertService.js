import pool from "../config/db.js";
import { sendCounselorConcernAlertEmail } from "./mailService.js";
import { writeAuditEvent } from "./auditService.js";

const FRONTEND_URL = (process.env.FRONTEND_URL || process.env.CLIENT_ORIGIN || "http://localhost:3000").replace(/\/$/, "");

// Urgent concerns are always emailed. Routine new concerns are emailed unless
// EMAIL_COUNSELOR_ON_NEW_CONCERN=false, for offices that prefer in-app only.
export const shouldEmailRoutineConcerns = () =>
    String(process.env.EMAIL_COUNSELOR_ON_NEW_CONCERN ?? "true").trim().toLowerCase() !== "false";

const alertRecipients = async counselorIds => {
    const override = String(process.env.GUIDANCE_ALERT_EMAIL || "").trim();
    if (override) return override.split(",").map(item => item.trim()).filter(Boolean);
    if (!counselorIds.length) return [];
    const [rows] = await pool.query(
        "SELECT email FROM users WHERE id IN (?) AND email IS NOT NULL AND email <> ''",
        [counselorIds]
    );
    return [...new Set(rows.map(row => row.email))];
};

/**
 * Emails the Guidance Office about a newly submitted concern. Runs after the
 * concern is saved and never throws: a mail outage must not block a student
 * from reporting. Each attempt is recorded in the audit trail.
 */
export const alertCounselorsOfNewConcern = async ({ req, concernId, urgent, counselorIds, submittedAt }) => {
    if (!urgent && !shouldEmailRoutineConcerns()) return { sent: false, reason: "disabled" };
    let outcome;
    try {
        const recipients = await alertRecipients(counselorIds);
        if (!recipients.length) {
            outcome = { sent: false, reason: "no_recipient" };
        } else {
            outcome = await sendCounselorConcernAlertEmail({
                to: recipients.join(", "),
                urgent,
                concernId,
                submittedAt,
                reviewUrl: `${FRONTEND_URL}/dashboard`,
            });
        }
    } catch (error) {
        console.error(`Counselor alert email failed for concern ${concernId}:`, error.message);
        outcome = { sent: false, reason: "send_failed" };
    }
    try {
        await writeAuditEvent({
            req, concernId, eventType: "counselor_alert_email", entityType: "concern", entityId: concernId,
            metadata: { urgent: Boolean(urgent), sent: Boolean(outcome.sent), reason: outcome.reason || null },
        });
    } catch (error) {
        console.error("Counselor alert audit failed:", error.message);
    }
    return outcome;
};
