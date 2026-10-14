import pool from "../config/db.js";

const STATUSES = ["planned", "sent", "accepted", "declined", "completed", "cancelled"];
const DESTINATIONS = new Set(["internal", "external_school", "health_service", "emergency_service", "government_agency", "community_support", "other"]);
const URGENCIES = new Set(["routine", "priority", "urgent", "emergency"]);
const clean = (value) => String(value || "").trim();
const transitions = {
    planned: new Set(["sent", "cancelled"]), sent: new Set(["accepted", "declined", "cancelled"]),
    accepted: new Set(["completed", "cancelled"]), declined: new Set(["sent", "cancelled"]),
    completed: new Set(), cancelled: new Set(),
};
const map = (row) => ({
    id: row.id, concernId: row.concern_id, destinationType: row.destination_type,
    destinationName: row.destination_name, urgency: row.urgency, reason: row.reason,
    informationDisclosed: row.information_disclosed, authorityOrConsentNote: row.authority_or_consent_note,
    referredBy: row.referred_by, referredByName: `${row.referrer_first} ${row.referrer_last}`,
    referredAt: row.referred_at, handoffAt: row.handoff_at, acceptedAt: row.accepted_at,
    status: row.status, outcome: row.outcome, nextAction: row.next_action,
    createdAt: row.created_at, updatedAt: row.updated_at,
});
const baseQuery = `SELECT cr.*, u.first_name AS referrer_first, u.last_name AS referrer_last
                   FROM concern_referrals cr JOIN users u ON u.id = cr.referred_by`;

export const getReferrals = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const [rows] = await conn.query(`${baseQuery} WHERE cr.concern_id = ? ORDER BY cr.created_at DESC, cr.id DESC`, [req.params.id]);
        const [history] = await conn.query(
            `SELECT h.*, u.first_name, u.last_name FROM concern_referral_status_history h
             JOIN users u ON u.id = h.changed_by JOIN concern_referrals r ON r.id = h.referral_id
             WHERE r.concern_id = ? ORDER BY h.changed_at, h.id`, [req.params.id]
        );
        const byReferral = {};
        for (const item of history) (byReferral[item.referral_id] ||= []).push({
            id: item.id, oldStatus: item.old_status, newStatus: item.new_status,
            changeReason: item.change_reason, changedByName: `${item.first_name} ${item.last_name}`, changedAt: item.changed_at,
        });
        return res.json({ referrals: rows.map(row => ({ ...map(row), statusHistory: byReferral[row.id] || [] })) });
    } catch (error) {
        console.error("getReferrals error:", error);
        return res.status(500).json({ message: "Unable to load referrals." });
    } finally { conn.release(); }
};

export const createReferral = async (req, res) => {
    const destinationType = clean(req.body.destinationType);
    const destinationName = clean(req.body.destinationName);
    const urgency = clean(req.body.urgency);
    const reason = clean(req.body.reason);
    const informationDisclosed = clean(req.body.informationDisclosed);
    const authorityOrConsentNote = clean(req.body.authorityOrConsentNote);
    if (!DESTINATIONS.has(destinationType) || !destinationName || !URGENCIES.has(urgency) || !reason || !informationDisclosed || !authorityOrConsentNote) {
        return res.status(400).json({ message: "Destination, urgency, reason, disclosed information, and authority/consent note are required." });
    }
    const conn = await pool.getConnection();
    let transactionStarted = false;
    try {
        const [concerns] = await conn.query("SELECT id, status FROM concerns WHERE id = ?", [req.params.id]);
        if (!concerns.length) return res.status(404).json({ message: "Concern not found." });
        if (concerns[0].status === "deleted") return res.status(409).json({ message: "Archived concerns cannot receive referrals." });
        await conn.beginTransaction(); transactionStarted = true;
        const [result] = await conn.query(
            `INSERT INTO concern_referrals
             (concern_id, destination_type, destination_name, urgency, reason, information_disclosed, authority_or_consent_note, referred_by, status, next_action)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'planned', ?)`,
            [req.params.id, destinationType, destinationName, urgency, reason, informationDisclosed, authorityOrConsentNote, req.user.id, clean(req.body.nextAction) || null]
        );
        await conn.query(`INSERT INTO concern_referral_status_history (referral_id, old_status, new_status, change_reason, changed_by) VALUES (?, NULL, 'planned', ?, ?)`, [result.insertId, "Referral plan created.", req.user.id]);
        await conn.commit(); transactionStarted = false;
        const [rows] = await conn.query(`${baseQuery} WHERE cr.id = ?`, [result.insertId]);
        return res.status(201).json({ referral: map(rows[0]) });
    } catch (error) {
        if (transactionStarted) await conn.rollback();
        console.error("createReferral error:", error);
        return res.status(500).json({ message: "Unable to create referral." });
    } finally { conn.release(); }
};

export const updateReferral = async (req, res) => {
    const status = clean(req.body.status);
    const changeReason = clean(req.body.changeReason);
    if (!STATUSES.includes(status) || !changeReason) return res.status(400).json({ message: "A valid status and change reason are required." });
    const conn = await pool.getConnection();
    let transactionStarted = false;
    try {
        await conn.beginTransaction(); transactionStarted = true;
        const [rows] = await conn.query("SELECT * FROM concern_referrals WHERE id = ? AND concern_id = ? FOR UPDATE", [req.params.referralId, req.params.id]);
        if (!rows.length) {
            await conn.rollback(); transactionStarted = false;
            return res.status(404).json({ message: "Referral not found." });
        }
        const current = rows[0];
        if (current.status === status) {
            await conn.rollback(); transactionStarted = false;
            return res.status(409).json({ message: "Referral already has that status." });
        }
        if (!transitions[current.status]?.has(status)) {
            await conn.rollback(); transactionStarted = false;
            return res.status(409).json({ message: `Referral cannot move from ${current.status} to ${status}.` });
        }
        const outcome = clean(req.body.outcome) || null;
        if (status === "completed" && !outcome) {
            await conn.rollback(); transactionStarted = false;
            return res.status(400).json({ message: "Record the referral outcome before completion." });
        }
        await conn.query(
            `UPDATE concern_referrals SET status = ?, outcome = ?, next_action = ?,
             referred_at = CASE WHEN ? = 'sent' THEN COALESCE(referred_at, NOW()) ELSE referred_at END,
             handoff_at = CASE WHEN ? = 'sent' THEN COALESCE(handoff_at, NOW()) ELSE handoff_at END,
             accepted_at = CASE WHEN ? = 'accepted' THEN COALESCE(accepted_at, NOW()) ELSE accepted_at END,
             updated_at = NOW() WHERE id = ?`,
            [status, outcome, clean(req.body.nextAction) || null, status, status, status, current.id]
        );
        await conn.query(`INSERT INTO concern_referral_status_history (referral_id, old_status, new_status, change_reason, changed_by) VALUES (?, ?, ?, ?, ?)`, [current.id, current.status, status, changeReason, req.user.id]);
        if (["sent", "accepted"].includes(status)) await conn.query("UPDATE concerns SET lifecycle_stage = 'referred', updated_at = NOW() WHERE id = ? AND lifecycle_stage <> 'closed'", [req.params.id]);
        await conn.commit(); transactionStarted = false;
        const [updated] = await conn.query(`${baseQuery} WHERE cr.id = ?`, [current.id]);
        return res.json({ referral: map(updated[0]) });
    } catch (error) {
        if (transactionStarted) await conn.rollback();
        console.error("updateReferral error:", error);
        return res.status(500).json({ message: "Unable to update referral." });
    } finally { conn.release(); }
};
