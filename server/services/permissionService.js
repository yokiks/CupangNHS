export const PROFESSIONAL_ROLES = Object.freeze([
    "guidance_counselor", "adviser", "administrator", "cpc_member",
    "school_head", "mental_health_personnel", "records_auditor",
]);

export const ROLE_SCOPES = Object.freeze({
    adviser: ["case:summary", "coordination:read", "coordination:update"],
    cpc_member: ["case:summary", "procedure:protection", "intervention:read", "referral:read", "follow_up:read"],
    school_head: ["case:summary", "procedure:oversight", "urgent:read", "audit:read"],
    mental_health_personnel: ["case:summary", "procedure:mental_health", "referral:read", "follow_up:read"],
    records_auditor: ["audit:read"],
    administrator: ["audit:read"],
});

export const hasPermission = async (conn, role, permission) => {
    const [rows] = await conn.query(
        "SELECT 1 FROM role_permissions WHERE role = ? AND permission_key = ? LIMIT 1",
        [role, permission]
    );
    return rows.length > 0;
};

export const parseScopes = value => {
    if (Array.isArray(value)) return value;
    try { return JSON.parse(value || "[]"); } catch { return []; }
};

export const allowedScopesForRole = role => ROLE_SCOPES[role] || [];

