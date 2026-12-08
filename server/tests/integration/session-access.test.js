import { describe, it, expect, beforeAll, afterAll } from "vitest";
import supertest from "supertest";
import app from "../../app.js";
import {
    getPool,
    destroyPool,
    createTestStudent,
    createTestCounselor,
    cleanAllTables,
    makeToken,
} from "../helpers.js";

const request = supertest(app);

let pool;

const getMe = (token) => request.get("/api/auth/me").set("Authorization", `Bearer ${token}`);

beforeAll(async () => {
    pool = getPool();
    await cleanAllTables(pool);
});

afterAll(async () => {
    await cleanAllTables(pool);
    await destroyPool();
});

describe("Existing sessions follow the account's current status", () => {
    it.each(["deleted", "rejected", "graduated", "transferred", "pending_approval"])(
        "rejects a token once the student's account is %s",
        async (status) => {
            const student = await createTestStudent(pool);
            expect((await getMe(student.token)).status).toBe(200);

            await pool.query("UPDATE users SET account_status = ? WHERE id = ?", [status, student.user.id]);

            const res = await getMe(student.token);
            expect(res.status).toBe(401);
        }
    );

    it.each(["pending_revalidation", "inactive"])(
        "keeps a %s student signed in, matching the login rules",
        async (status) => {
            const student = await createTestStudent(pool);
            await pool.query("UPDATE users SET account_status = ? WHERE id = ?", [status, student.user.id]);

            expect((await getMe(student.token)).status).toBe(200);
        }
    );

    it("rejects a token for a user that no longer exists", async () => {
        const student = await createTestStudent(pool);
        await pool.query("DELETE FROM users WHERE id = ?", [student.user.id]);

        expect((await getMe(student.token)).status).toBe(401);
    });

    it("uses the account's current role when it differs from the token's role", async () => {
        const student = await createTestStudent(pool);
        const staleToken = makeToken({ ...student.user, role: "guidance_counselor" });

        const res = await request
            .get(`/api/students/${student.user.id}/profile`)
            .set("Authorization", `Bearer ${staleToken}`);
        expect(res.status).toBe(403);
    });

    it("still lets a counselor in", async () => {
        const counselor = await createTestCounselor(pool);
        expect((await getMe(counselor.token)).status).toBe(200);
    });
});
