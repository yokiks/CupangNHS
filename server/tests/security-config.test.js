import { describe, it, expect } from "vitest";
import { validateProductionSecurityConfig } from "../config/security.js";

describe("production security configuration", () => {
    it("rejects a missing or placeholder JWT secret", () => {
        const previous = {
            nodeEnv: process.env.NODE_ENV,
            jwtSecret: process.env.JWT_SECRET,
            adminPassword: process.env.GUIDANCE_ADMIN_PASSWORD,
        };

        try {
            process.env.NODE_ENV = "production";
            process.env.JWT_SECRET = "change-me";
            process.env.GUIDANCE_ADMIN_PASSWORD = "configured-for-test";
            expect(() => validateProductionSecurityConfig()).toThrow(/JWT_SECRET/);
        } finally {
            for (const [key, value] of Object.entries({
                NODE_ENV: previous.nodeEnv,
                JWT_SECRET: previous.jwtSecret,
                GUIDANCE_ADMIN_PASSWORD: previous.adminPassword,
            })) {
                if (value === undefined) delete process.env[key];
                else process.env[key] = value;
            }
        }
    });
});
