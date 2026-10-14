import { parseScopes } from "./permissionService.js";

export const getConcernAccess = async (conn, concernId, user) => {
    const [rows] = await conn.query(
        "SELECT id, user_id, status, lifecycle_stage, record_state FROM concerns WHERE id = ? LIMIT 1",
        [concernId]
    );

    if (!rows.length) return { exists: false, authorized: false, concern: null };

    const concern = rows[0];
    if (user.role === "guidance_counselor") {
        return { exists: true, authorized: true, concern, scopes: ["*"], confidentialityCeiling: "highly_restricted" };
    }
    if (user.role === "student") {
        // The reporting student retains read-only access to their own case history
        // after closure and records archival. Archival removes the case from the
        // active counselor queue; it must not make the student's own record vanish.
        const authorized = Number(concern.user_id) === Number(user.id);
        return { exists: true, authorized, concern, scopes: authorized ? ["student:self"] : [], confidentialityCeiling: "standard" };
    }

    const [grants] = await conn.query(
        `SELECT scopes, confidentiality_ceiling FROM case_access
         WHERE concern_id = ? AND user_id = ? AND revoked_at IS NULL
           AND (expires_at IS NULL OR expires_at > NOW())
         ORDER BY granted_at DESC, id DESC LIMIT 1`,
        [concernId, user.id]
    );
    const grant = grants[0];
    const authorized = Boolean(grant) && (concern.record_state !== "archived" || user.role === "records_auditor");

    return {
        exists: true, authorized, concern,
        scopes: authorized ? parseScopes(grant.scopes) : [],
        confidentialityCeiling: authorized ? grant.confidentiality_ceiling : null,
    };
};
