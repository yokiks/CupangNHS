const UNSAFE_JWT_SECRETS = new Set([
    "change-me",
    "changeme",
    "secret",
    "test-secret",
]);

export const getJwtSecret = () => {
    const secret = String(process.env.JWT_SECRET || "").trim();
    if (!secret) {
        throw new Error("JWT_SECRET is required.");
    }
    return secret;
};

export const validateProductionSecurityConfig = () => {
    if (process.env.NODE_ENV !== "production") return;

    const secret = getJwtSecret();
    if (secret.length < 32 || UNSAFE_JWT_SECRETS.has(secret.toLowerCase())) {
        throw new Error("JWT_SECRET must be a non-placeholder value of at least 32 characters in production.");
    }

    if (!String(process.env.GUIDANCE_ADMIN_PASSWORD || "").trim()) {
        throw new Error("GUIDANCE_ADMIN_PASSWORD is required in production.");
    }
};
