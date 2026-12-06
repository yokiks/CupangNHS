import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import pool from "../config/db.js";
import { getConcernAccess } from "../services/concernAccess.js";
import { sendToUser } from "../services/sseManager.js";

const MAX_BODY_LENGTH = 5000;
const MAX_MESSAGE_FILES = 5;
const uploadsDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "uploads");

const isReadOnly = concern =>
    concern.record_state === "archived"
    || concern.status === "deleted"
    || ["closed", "withdrawn"].includes(concern.lifecycle_stage);

const mapMessage = (row, attachments, viewerId) => ({
    id: row.id,
    concernId: row.concern_id,
    body: row.body,
    internal: Boolean(row.is_internal),
    senderRole: row.sender_role,
    senderName: row.sender_role === "student"
        ? `${row.first_name || ""} ${row.last_name || ""}`.trim() || "Student"
        : "Guidance Office",
    mine: Number(row.sender_id) === Number(viewerId),
    createdAt: row.created_at,
    attachments: attachments
        .filter(file => Number(file.message_id) === Number(row.id))
        .map(file => ({
            id: file.id,
            name: file.original_name,
            url: `/api/concerns/${row.concern_id}/attachments/${file.id}`,
            mimeType: file.mime_type,
            size: file.size,
        })),
});

const pushLiveUpdate = ({ userId, concernId, message }) => {
    sendToUser(userId, "notification:new", { concernId: Number(concernId), message });
    sendToUser(userId, "concern:message", { concernId: Number(concernId) });
};

const loadAccess = async (conn, req, res) => {
    const access = await getConcernAccess(conn, req.params.id, req.user);
    if (!access.exists) {
        res.status(404).json({ message: "Concern not found." });
        return null;
    }
    if (!access.authorized) {
        res.status(403).json({ message: "You are not allowed to access this concern." });
        return null;
    }
    return access;
};

export const getConcernMessages = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const access = await loadAccess(conn, req, res);
        if (!access) return undefined;
        const isStudent = req.user.role === "student";
        const [rows] = await conn.query(
            `SELECT m.*, u.first_name, u.last_name
             FROM concern_messages m
             LEFT JOIN users u ON u.id = m.sender_id
             WHERE m.concern_id = ? ${isStudent ? "AND m.is_internal = 0" : ""}
             ORDER BY m.created_at ASC, m.id ASC`,
            [req.params.id]
        );
        const messageIds = rows.map(row => row.id);
        if (messageIds.length) {
            // Opening the thread marks everything currently visible as read.
            await conn.query(
                `INSERT INTO concern_message_reads (concern_id, user_id, last_read_message_id) VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE last_read_message_id = GREATEST(last_read_message_id, VALUES(last_read_message_id)), updated_at = NOW()`,
                [req.params.id, req.user.id, Math.max(...messageIds)]
            );
        }
        const [attachments] = messageIds.length
            ? await conn.query(
                `SELECT id, message_id, original_name, mime_type, size
                 FROM concern_attachments WHERE concern_id = ? AND message_id IN (?)`,
                [req.params.id, messageIds]
            )
            : [[]];
        return res.json({
            messages: rows.map(row => mapMessage(row, attachments, req.user.id)),
            canReply: !isReadOnly(access.concern),
        });
    } catch (error) {
        console.error("getConcernMessages error:", error);
        return res.status(500).json({ message: "Unable to load messages." });
    } finally {
        conn.release();
    }
};

export const postConcernMessage = async (req, res) => {
    const body = String(req.body.body || "").trim();
    const files = Array.isArray(req.files) ? req.files : [];
    const isCounselor = req.user.role === "guidance_counselor";
    const internal = isCounselor && ["true", "1", true].includes(req.body.internal);

    if (!body) return res.status(400).json({ message: "Write a message before sending." });
    if (body.length > MAX_BODY_LENGTH) return res.status(400).json({ message: `Messages must not exceed ${MAX_BODY_LENGTH} characters.` });
    if (files.length > MAX_MESSAGE_FILES) return res.status(400).json({ message: `A maximum of ${MAX_MESSAGE_FILES} attachments is allowed per message.` });
    if (internal && files.length) return res.status(400).json({ message: "Internal notes cannot include attachments." });

    const conn = await pool.getConnection();
    let transactionStarted = false;
    const writtenFiles = [];
    try {
        const access = await loadAccess(conn, req, res);
        if (!access) return undefined;
        if (isReadOnly(access.concern)) {
            return res.status(409).json({ message: "This concern is closed or archived. Contact the Guidance Office if you need further help." });
        }

        await conn.beginTransaction();
        transactionStarted = true;
        const [result] = await conn.query(
            "INSERT INTO concern_messages (concern_id, sender_id, sender_role, body, is_internal) VALUES (?, ?, ?, ?, ?)",
            [req.params.id, req.user.id, req.user.role, body, internal]
        );
        const messageId = result.insertId;

        if (files.length) {
            fs.mkdirSync(uploadsDirectory, { recursive: true });
            for (const file of files) {
                const ext = path.extname(file.originalname).toLowerCase();
                const stored = `concern_${req.params.id}_msg_${messageId}_${Date.now()}_${Math.random().toString(36).slice(2)}${ext}`;
                fs.writeFileSync(path.join(uploadsDirectory, stored), file.buffer);
                writtenFiles.push(stored);
                await conn.query(
                    `INSERT INTO concern_attachments (concern_id, message_id, original_name, stored_name, mime_type, size)
                     VALUES (?, ?, ?, ?, ?, ?)`,
                    [req.params.id, messageId, file.originalname, stored, file.mimetype, file.size]
                );
            }
        }

        const [concernRows] = await conn.query("SELECT user_id, title FROM concerns WHERE id = ?", [req.params.id]);
        const concern = concernRows[0];
        const recipients = [];
        if (!isCounselor) {
            const [counselors] = await conn.query("SELECT id FROM users WHERE role = 'guidance_counselor'");
            for (const counselor of counselors) {
                recipients.push({ userId: counselor.id, concernId: req.params.id, message: `New student message on "${concern.title}".` });
            }
        } else if (!internal) {
            recipients.push({ userId: concern.user_id, concernId: req.params.id, message: "The Guidance Office sent you a message about your concern." });
        }
        for (const recipient of recipients) {
            await conn.query(
                "INSERT INTO notifications (user_id, concern_id, message, type) VALUES (?, ?, ?, 'info')",
                [recipient.userId, recipient.concernId, recipient.message]
            );
        }

        await conn.commit();
        transactionStarted = false;
        recipients.forEach(pushLiveUpdate);

        const [rows] = await conn.query(
            `SELECT m.*, u.first_name, u.last_name FROM concern_messages m
             LEFT JOIN users u ON u.id = m.sender_id WHERE m.id = ?`,
            [messageId]
        );
        const [attachments] = await conn.query(
            "SELECT id, message_id, original_name, mime_type, size FROM concern_attachments WHERE message_id = ?",
            [messageId]
        );
        return res.status(201).json({ message: mapMessage(rows[0], attachments, req.user.id) });
    } catch (error) {
        if (transactionStarted) await conn.rollback();
        for (const stored of writtenFiles) {
            fs.rmSync(path.join(uploadsDirectory, stored), { force: true });
        }
        console.error("postConcernMessage error:", error);
        return res.status(500).json({ message: "Unable to send message." });
    } finally {
        conn.release();
    }
};

/**
 * Counts messages the viewer has not opened yet, per concern. Counselors count
 * student messages; students count Guidance Office replies (never internal notes).
 */
export const getUnreadMessageCounts = async (conn, user, concernIds) => {
    if (!concernIds.length || !["student", "guidance_counselor"].includes(user.role)) return {};
    const senderFilter = user.role === "guidance_counselor"
        ? "m.sender_role = 'student'"
        : "m.sender_role <> 'student' AND m.is_internal = 0";
    const [rows] = await conn.query(
        `SELECT m.concern_id, COUNT(*) AS unread
         FROM concern_messages m
         LEFT JOIN concern_message_reads r ON r.concern_id = m.concern_id AND r.user_id = ?
         WHERE m.concern_id IN (?) AND ${senderFilter}
           AND m.id > COALESCE(r.last_read_message_id, 0)
         GROUP BY m.concern_id`,
        [user.id, concernIds]
    );
    return Object.fromEntries(rows.map(row => [row.concern_id, Number(row.unread)]));
};
