import { sendToUser } from "./sseManager.js";
import pool from "../config/db.js";

const startOfUtcDay = (date = new Date()) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
const endOfUtcDay = (date = new Date()) => new Date(startOfUtcDay(date).getTime() + 86400000 - 1);

export const calculateDueState = (row, now = new Date()) => {
    if (row.legacy_requirement && !row.due_at) return "legacy_unscheduled";
    if (["completed", "cancelled", "missed"].includes(row.status)) return row.status;
    if (!row.due_at) return "unscheduled";
    const due = new Date(row.due_at);
    if (due < now) return "overdue";
    if (due <= endOfUtcDay(now)) return "due_today";
    if (due <= new Date(now.getTime() + 7 * 86400000)) return "due_soon";
    return "scheduled";
};

const insertEventOnce = async (conn, event) => {
    const [result] = await conn.query(
        `INSERT IGNORE INTO concern_follow_up_events
         (follow_up_id, event_type, event_key, details, actor_id, notification_user_id, notification_sent_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL)`,
        [event.followUpId, event.eventType, event.eventKey, event.details || null, event.actorId || null,
         event.notificationUserId || null]
    );
    return Boolean(result.affectedRows);
};

const markNotificationSent = async (conn, eventKey) => {
    await conn.query("UPDATE concern_follow_up_events SET notification_sent_at = NOW() WHERE event_key = ?", [eventKey]);
};

const notify = async (conn, userId, concernId, message) => {
    await conn.query(`INSERT INTO notifications (user_id, concern_id, message, type) VALUES (?, ?, ?, 'info')`, [userId, concernId, message]);
    sendToUser(userId, "notification:new", { concernId, message });
};

export const processFollowUpReminders = async (conn, rows, now = new Date()) => {
    for (const row of rows) {
        const dueState = calculateDueState(row, now);
        if (["due_today", "overdue"].includes(dueState) && row.status === "scheduled") {
            await conn.query("UPDATE concern_follow_ups SET status = 'due', updated_at = NOW() WHERE id = ? AND status = 'scheduled'", [row.id]);
            row.status = "due";
        }
        if (dueState === "due_today" && row.assigned_owner_id) {
            const inserted = await insertEventOnce(conn, {
                followUpId: row.id, eventType: "due_reminder", eventKey: `followup:${row.id}:due`,
                details: "Due reminder generated.", notificationUserId: row.assigned_owner_id,
            });
            if (inserted) {
                await notify(conn, row.assigned_owner_id, row.concern_id, "A follow-up assigned to you is due today.");
                await markNotificationSent(conn, `followup:${row.id}:due`);
            }
        }
        if (dueState === "overdue" && row.assigned_owner_id) {
            const inserted = await insertEventOnce(conn, {
                followUpId: row.id, eventType: "overdue_reminder", eventKey: `followup:${row.id}:overdue`,
                details: "Overdue reminder generated.", notificationUserId: row.assigned_owner_id,
            });
            if (inserted) {
                await notify(conn, row.assigned_owner_id, row.concern_id, "A follow-up assigned to you is overdue. Review the case queue.");
                await markNotificationSent(conn, `followup:${row.id}:overdue`);
            }

            if (row.severity === "high_risk") {
                const insertedEscalation = await insertEventOnce(conn, {
                    followUpId: row.id, eventType: "high_risk_overdue_escalation", eventKey: `followup:${row.id}:high-risk-overdue`,
                    details: "High-Risk overdue escalation generated.",
                });
                if (insertedEscalation) {
                    const [authorized] = await conn.query("SELECT id FROM users WHERE role = 'guidance_counselor'");
                    for (const user of authorized) await notify(conn, user.id, row.concern_id, "A High-Risk follow-up is overdue and requires authorized review.");
                    await markNotificationSent(conn, `followup:${row.id}:high-risk-overdue`);
                }
            }
        }
    }
};

export const recordFollowUpEvent = insertEventOnce;
export const markFollowUpNotificationSent = markNotificationSent;

export const runFollowUpReminderSweep = async () => {
    const conn = await pool.getConnection();
    try {
        const [rows] = await conn.query(
            `SELECT fu.*, ca.severity FROM concern_follow_ups fu
             LEFT JOIN concern_assessments ca ON ca.concern_id = fu.concern_id
             WHERE fu.status IN ('scheduled','due') AND fu.due_at IS NOT NULL`
        );
        await processFollowUpReminders(conn, rows);
    } finally {
        conn.release();
    }
};
