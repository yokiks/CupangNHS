import pool from "../config/db.js";
import { isMailConfigured, sendParentConcernNotificationEmail } from "../services/mailService.js";

const TYPES = new Set(["parent", "guardian", "adviser", "school_head", "other"]);
const DELIVERY = new Set(["pending", "sent", "delivered", "failed", "not_applicable"]);
const clean = (value) => String(value || "").trim();
const map = (row) => ({
    id: row.id, concernId: row.concern_id, coordinationType: row.coordination_type,
    personContacted: row.person_contacted, contactMethod: row.contact_method, reason: row.reason,
    informationDisclosed: row.information_disclosed, authorityOrConsentNote: row.authority_or_consent_note,
    authorizedBy: row.authorized_by, authorizedByName: `${row.authorizer_first} ${row.authorizer_last}`,
    coordinatedBy: row.coordinated_by, coordinatedByName: `${row.coordinator_first} ${row.coordinator_last}`,
    coordinatedAt: row.coordinated_at, deliveryStatus: row.delivery_status, outcome: row.outcome,
    agreedAction: row.agreed_action, deliveryError: row.delivery_error, createdAt: row.created_at, updatedAt: row.updated_at,
});
const baseQuery = `SELECT cc.*, a.first_name AS authorizer_first, a.last_name AS authorizer_last,
                          c.first_name AS coordinator_first, c.last_name AS coordinator_last
                   FROM concern_coordination cc JOIN users a ON a.id = cc.authorized_by JOIN users c ON c.id = cc.coordinated_by`;

export const getCoordination = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const [rows] = await conn.query(`${baseQuery} WHERE cc.concern_id = ? ORDER BY cc.created_at DESC, cc.id DESC`, [req.params.id]);
        return res.json({ coordination: rows.map(map) });
    } catch (error) {
        console.error("getCoordination error:", error);
        return res.status(500).json({ message: "Unable to load coordination records." });
    } finally { conn.release(); }
};

export const createCoordination = async (req, res) => {
    const coordinationType = clean(req.body.coordinationType);
    const personContacted = clean(req.body.personContacted);
    const contactMethod = clean(req.body.contactMethod);
    const reason = clean(req.body.reason);
    const informationDisclosed = clean(req.body.informationDisclosed);
    const authorityOrConsentNote = clean(req.body.authorityOrConsentNote);
    const deliveryStatus = clean(req.body.deliveryStatus) || "pending";
    if (!TYPES.has(coordinationType) || !personContacted || !contactMethod || !reason || !informationDisclosed || !authorityOrConsentNote || !DELIVERY.has(deliveryStatus)) {
        return res.status(400).json({ message: "Coordination type, person, method, reason, disclosed information, authority, and delivery status are required." });
    }
    const conn = await pool.getConnection();
    try {
        const [concerns] = await conn.query("SELECT id, status FROM concerns WHERE id = ?", [req.params.id]);
        if (!concerns.length) return res.status(404).json({ message: "Concern not found." });
        if (concerns[0].status === "deleted") return res.status(409).json({ message: "Archived concerns cannot receive coordination records." });
        const [result] = await conn.query(
            `INSERT INTO concern_coordination
             (concern_id, coordination_type, person_contacted, contact_method, reason, information_disclosed, authority_or_consent_note, authorized_by, coordinated_by, coordinated_at, delivery_status, outcome, agreed_action)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [req.params.id, coordinationType, personContacted, contactMethod, reason, informationDisclosed, authorityOrConsentNote, req.user.id, req.user.id,
             deliveryStatus === "pending" ? null : new Date(), deliveryStatus, clean(req.body.outcome) || null, clean(req.body.agreedAction) || null]
        );
        const [rows] = await conn.query(`${baseQuery} WHERE cc.id = ?`, [result.insertId]);
        return res.status(201).json({ coordination: map(rows[0]) });
    } catch (error) {
        console.error("createCoordination error:", error);
        return res.status(500).json({ message: "Unable to create coordination record." });
    } finally { conn.release(); }
};

export const updateCoordination = async (req, res) => {
    const deliveryStatus = clean(req.body.deliveryStatus);
    if (!DELIVERY.has(deliveryStatus)) return res.status(400).json({ message: "A valid delivery status is required." });
    const conn = await pool.getConnection();
    try {
        const [result] = await conn.query(
            `UPDATE concern_coordination SET delivery_status = ?, outcome = ?, agreed_action = ?,
             coordinated_at = CASE WHEN ? <> 'pending' THEN COALESCE(coordinated_at, NOW()) ELSE coordinated_at END,
             delivery_error = NULL, updated_at = NOW() WHERE id = ? AND concern_id = ?`,
            [deliveryStatus, clean(req.body.outcome) || null, clean(req.body.agreedAction) || null, deliveryStatus, req.params.coordinationId, req.params.id]
        );
        if (!result.affectedRows) return res.status(404).json({ message: "Coordination record not found." });
        const [rows] = await conn.query(`${baseQuery} WHERE cc.id = ?`, [req.params.coordinationId]);
        return res.json({ coordination: map(rows[0]) });
    } catch (error) {
        console.error("updateCoordination error:", error);
        return res.status(500).json({ message: "Unable to update coordination record." });
    } finally { conn.release(); }
};

export const notifyParentWithCoordination = async (req, res) => {
    const reason = clean(req.body.reason);
    const informationDisclosed = clean(req.body.informationDisclosed);
    const authorityOrConsentNote = clean(req.body.authorityOrConsentNote);
    if (!reason || !informationDisclosed || !authorityOrConsentNote) {
        return res.status(400).json({ message: "Document the coordination reason, information to disclose, and authority or consent before sending." });
    }
    const conn = await pool.getConnection();
    try {
        const [concerns] = await conn.query(
            `SELECT c.title, c.category, cc.label AS category_label, u.id AS student_id, u.first_name, u.last_name, u.parent_email, u.parent_name
             FROM concerns c JOIN users u ON u.id = c.user_id LEFT JOIN concern_categories cc ON cc.id = c.category_id WHERE c.id = ?`, [req.params.id]
        );
        if (!concerns.length) return res.status(404).json({ message: "Concern not found." });
        const concern = concerns[0];
        const [involved] = await conn.query(
            `SELECT u.id AS student_id, u.first_name, u.last_name, u.parent_email, u.parent_name
             FROM concern_involved_students cis JOIN users u ON u.id = cis.user_id WHERE cis.concern_id = ?`, [req.params.id]
        );
        const recipients = [concern, ...involved];
        const results = [];
        for (const recipient of recipients) {
            const studentName = `${recipient.first_name} ${recipient.last_name}`;
            const person = `${recipient.parent_name || "Parent/Guardian"}${recipient.parent_email ? ` <${recipient.parent_email}>` : ""}`;
            const [record] = await conn.query(
                `INSERT INTO concern_coordination
                 (concern_id, coordination_type, person_contacted, contact_method, reason, information_disclosed, authority_or_consent_note, authorized_by, coordinated_by, delivery_status)
                 VALUES (?, 'parent', ?, 'email', ?, ?, ?, ?, ?, 'pending')`,
                [req.params.id, person, reason, informationDisclosed, authorityOrConsentNote, req.user.id, req.user.id]
            );
            let sent = false;
            let errorMessage = null;
            if (!recipient.parent_email) errorMessage = "No parent email on file.";
            else if (!isMailConfigured()) errorMessage = "Email service is not configured.";
            else {
                try {
                    const result = await sendParentConcernNotificationEmail({
                        to: recipient.parent_email, parentName: recipient.parent_name || "Parent/Guardian", studentName,
                        concernTitle: concern.title, concernCategory: concern.category_label || concern.category,
                        counselorName: `${req.user.firstName} ${req.user.lastName}`,
                    });
                    sent = result.sent === true;
                    if (!sent) errorMessage = result.reason || "Email was not sent.";
                } catch (error) { errorMessage = error.message || "Email delivery failed."; }
            }
            await conn.query(
                `UPDATE concern_coordination SET delivery_status = ?, coordinated_at = NOW(), delivery_error = ?, updated_at = NOW() WHERE id = ?`,
                [sent ? "sent" : "failed", errorMessage, record.insertId]
            );
            if (sent) {
                await conn.query(`INSERT INTO notifications (user_id, concern_id, message, type) VALUES (?, ?, ?, 'info')`, [recipient.student_id, req.params.id, `Your parent/guardian has been contacted by the Guidance Office about: ${concern.title}`]);
            }
            results.push({ coordinationId: record.insertId, studentName, sent, error: errorMessage });
        }
        const sentCount = results.filter(item => item.sent).length;
        const status = sentCount > 0 ? 200 : 503;
        return res.status(status).json({
            message: sentCount > 0 ? `Parent email sent to ${sentCount} recipient(s); every attempt was recorded.` : "No parent email was sent; failed attempts were recorded.",
            sentCount, attempts: results,
        });
    } catch (error) {
        console.error("notifyParentWithCoordination error:", error);
        return res.status(500).json({ message: "Unable to process parent coordination." });
    } finally { conn.release(); }
};
