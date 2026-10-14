import { describe, it, expect, beforeAll, afterAll } from "vitest";
import supertest from "supertest";
import app from "../../app.js";
import {
    getPool,
    destroyPool,
    createTestStudent,
    createTestCounselor,
    cleanAllTables,
    SAFE_SAFETY_RESPONSES,
    SAFE_SAFETY_RESPONSES_JSON,
} from "../helpers.js";

const request = supertest(app);

let pool;
let studentWithParent;
let studentNoParent;
let involvedWithParent;
let involvedNoParent;
let counselor;
let concernWithParent;
let concernNoParent;
let concernWithInvolved;

beforeAll(async () => {
    pool = getPool();
    await cleanAllTables(pool);

    counselor = await createTestCounselor(pool);

    const hash = (await import("bcryptjs")).default;
    const pw = await hash.hash("Test1234!", 10);

    const [r1] = await pool.query(
        `INSERT INTO users (first_name, last_name, username, password_hash, role, lrn, email, parent_name, parent_email, parent_contact, account_status)
         VALUES (?, ?, ?, ?, 'student', ?, ?, ?, ?, ?, 'active')`,
        ["WithParent", "Student", `wp_${Date.now()}`, pw, "301420000001", `wp${Date.now()}@test.com`, "Parent Doe", "parent@test.com", "09171234567"]
    );
    const [rows1] = await pool.query("SELECT * FROM users WHERE id = ?", [r1.insertId]);
    const { makeToken } = await import("../helpers.js");
    studentWithParent = { user: rows1[0], token: makeToken(rows1[0]) };

    studentNoParent = await createTestStudent(pool);

    const [r2] = await pool.query(
        `INSERT INTO users (first_name, last_name, username, password_hash, role, lrn, email, parent_name, parent_email, account_status)
         VALUES (?, ?, ?, ?, 'student', ?, ?, ?, ?, 'active')`,
        ["Involved", "WithParent", `iwp_${Date.now()}`, pw, "301420000010", `iwp${Date.now()}@test.com`, "Involved Parent", "involvedparent@test.com"]
    );
    const [rows2] = await pool.query("SELECT * FROM users WHERE id = ?", [r2.insertId]);
    involvedWithParent = { user: rows2[0], token: makeToken(rows2[0]) };

    const [r3] = await pool.query(
        `INSERT INTO users (first_name, last_name, username, password_hash, role, lrn, email, account_status)
         VALUES (?, ?, ?, ?, 'student', ?, ?, 'active')`,
        ["Involved", "NoParent", `inp_${Date.now()}`, pw, "301420000011", `inp${Date.now()}@test.com`]
    );
    const [rows3] = await pool.query("SELECT * FROM users WHERE id = ?", [r3.insertId]);
    involvedNoParent = { user: rows3[0], token: makeToken(rows3[0]) };

    const res1 = await request
        .post("/api/concerns")
        .set("Authorization", `Bearer ${studentWithParent.token}`)
        .send({ title: "Parent Test Concern", description: "test", category: "academic", safetyResponses: SAFE_SAFETY_RESPONSES });
    concernWithParent = res1.body.id;

    const res2 = await request
        .post("/api/concerns")
        .set("Authorization", `Bearer ${studentNoParent.token}`)
        .send({ title: "No Parent Concern", description: "test", category: "academic", safetyResponses: SAFE_SAFETY_RESPONSES });
    concernNoParent = res2.body.id;

    const res3 = await request
        .post("/api/concerns")
        .set("Authorization", `Bearer ${studentWithParent.token}`)
        .field("title", "Concern With Involved")
        .field("description", "has involved students")
        .field("category", "behavioral")
        .field("safetyResponses", SAFE_SAFETY_RESPONSES_JSON)
        .field("involvedStudentIds", JSON.stringify([involvedWithParent.user.id, involvedNoParent.user.id]));
    concernWithInvolved = res3.body.id;
});

afterAll(async () => {
    await cleanAllTables(pool);
    await destroyPool();
});

describe("POST /api/concerns/:id/notify-parent", () => {
    const coordinationBasis = {
        reason: "Parent coordination is appropriate for the agreed support plan.",
        informationDisclosed: "Concern title, category, and Guidance Office contact details.",
        authorityOrConsentNote: "Authorized school guidance coordination documented by the counselor.",
    };
    it("should reject non-counselor access", async () => {
        const res = await request
            .post(`/api/concerns/${concernWithParent}/notify-parent`)
            .set("Authorization", `Bearer ${studentWithParent.token}`)
            .send(coordinationBasis);
        expect(res.status).toBe(403);
    });

    it("records a failed attempt when a student has no parent email", async () => {
        const res = await request
            .post(`/api/concerns/${concernNoParent}/notify-parent`)
            .set("Authorization", `Bearer ${counselor.token}`)
            .send(coordinationBasis);
        expect(res.status).toBe(503);
        expect(res.body.attempts[0].sent).toBe(false);
        expect(res.body.attempts[0].error).toMatch(/no parent email/i);
    });

    it("should return 404 for non-existent concern", async () => {
        const res = await request
            .post("/api/concerns/99999/notify-parent")
            .set("Authorization", `Bearer ${counselor.token}`)
            .send(coordinationBasis);
        expect(res.status).toBe(404);
    });

    it("should send email or return 503 depending on mail config", async () => {
        const res = await request
            .post(`/api/concerns/${concernWithParent}/notify-parent`)
            .set("Authorization", `Bearer ${counselor.token}`)
            .send(coordinationBasis);
        expect([200, 503]).toContain(res.status);
        if (res.status === 200) {
            expect(res.body.message).toMatch(/parent/i);
            expect(res.body.sentCount).toBeGreaterThanOrEqual(1);
        } else {
            expect(res.body.attempts[0].error).toMatch(/not configured/i);
        }
    });

    it("should also notify parents of involved students when concern has them", async () => {
        const res = await request
            .post(`/api/concerns/${concernWithInvolved}/notify-parent`)
            .set("Authorization", `Bearer ${counselor.token}`)
            .send(coordinationBasis);
        expect([200, 503]).toContain(res.status);
        if (res.status === 200) {
            expect(res.body.sentCount).toBeGreaterThanOrEqual(2);
        }
        expect(res.body.attempts).toHaveLength(3);
        expect(res.body.attempts.find(item => item.studentName === "Involved NoParent").sent).toBe(false);
    });
});
