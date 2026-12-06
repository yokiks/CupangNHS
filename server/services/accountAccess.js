// Account statuses that may hold a signed-in session. Must stay in step with
// the status switch in loginUser (authController.js).
const SESSION_STATUSES = new Set(["active", "pending_revalidation", "inactive"]);

export const normalizeAccountStatus = (status) => {
    if (!status) return "active";
    if (status === "approved") return "active";
    return status;
};

export const canAccountUseSystem = (role, status) =>
    role === "guidance_counselor" || SESSION_STATUSES.has(normalizeAccountStatus(status));
