import pool from "../config/db.js";

const safeObject = metadata => {
    if (!metadata || typeof metadata !== "object") return null;
    return Object.fromEntries(Object.entries(metadata).filter(([, value]) =>
        value === null || ["string", "number", "boolean"].includes(typeof value)
    ));
};

export const writeAuditEvent = async ({ conn, req, concernId = null, eventType, entityType = null, entityId = null, metadata = null }) => {
    const connection = conn || await pool.getConnection();
    try {
        await connection.query(
            `INSERT INTO audit_events
             (actor_id, concern_id, event_type, entity_type, entity_id, safe_metadata, request_method, request_path, ip_address, user_agent)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                req?.user?.id || null, concernId ? Number(concernId) : null, eventType, entityType,
                entityId == null ? null : String(entityId), JSON.stringify(safeObject(metadata)),
                req?.method || null, req?.originalUrl?.slice(0, 255) || null,
                req?.ip?.slice(0, 64) || null, req?.get?.("user-agent")?.slice(0, 255) || null,
            ]
        );
    } finally {
        if (!conn) connection.release();
    }
};

export const auditJson = (eventType, entityType, concernParam = "id") => (req, res, next) => {
    const originalJson = res.json.bind(res);
    let sent = false;
    res.json = body => {
        if (sent || res.statusCode >= 400) return originalJson(body);
        sent = true;
        writeAuditEvent({
            req, concernId: req.params?.[concernParam] || null, eventType, entityType,
            entityId: req.params?.assessmentId || req.params?.assignmentId || req.params?.interventionId
                || req.params?.referralId || req.params?.coordinationId || req.params?.followUpId || null,
            metadata: { statusCode: res.statusCode },
        }).then(() => originalJson(body)).catch(error => {
            console.error("audit event error:", error);
            originalJson(body);
        });
        return res;
    };
    next();
};

