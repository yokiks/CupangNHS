import { describe, it, expect, beforeAll, afterAll } from "vitest";
import supertest from "supertest";
import app from "../../app.js";
import {
    getPool, destroyPool, cleanAllTables, createTestStudent, createTestCounselor,
    createTestProfessional, SAFE_SAFETY_RESPONSES,
} from "../helpers.js";

const request = supertest(app);
const auth = actor => ({ Authorization: `Bearer ${actor.token}` });
let pool;
let student;
let otherStudent;
let counselor;
let adviser;
let concernId;
const sensitiveTitle = "Synthetic private release validation title";
const sensitiveDescription = "Synthetic narrative that must never appear in safe audit metadata.";

beforeAll(async () => {
    pool = getPool();
    await cleanAllTables(pool);
    student = await createTestStudent(pool);
    otherStudent = await createTestStudent(pool);
    counselor = await createTestCounselor(pool);
    adviser = await createTestProfessional(pool, "adviser", "Release Adviser");
    const created = await request.post("/api/concerns").set(auth(student)).send({
        title: sensitiveTitle, description: sensitiveDescription, category: "academic", safetyResponses: SAFE_SAFETY_RESPONSES,
    });
    concernId = created.body.id;
});

afterAll(async () => {
    delete process.env.FEATURE_STUDENT_CONCERN_INTAKE;
    delete process.env.FEATURE_SPECIALIZED_WORKFLOW;
    await cleanAllTables(pool);
    await destroyPool();
});

describe("Sprint 10 release-readiness controls", () => {
    it("reports database readiness separately from liveness", async () => {
        const health = await request.get("/api/health");
        const readiness = await request.get("/api/readiness");
        expect(health.status).toBe(200);
        expect(health.body.status).toBe("ok");
        expect(readiness.status).toBe(200);
        expect(readiness.body).toMatchObject({ status: "ready", database: "ok" });
    });

    it("publishes rollout state and can safely disable student intake", async () => {
        const health = await request.get("/api/health");
        expect(health.body.rolloutFeatures.studentConcernIntake).toBe(true);
        process.env.FEATURE_STUDENT_CONCERN_INTAKE = "false";
        const disabled = await request.post("/api/concerns").set(auth(student)).send({
            title: "Disabled intake", description: "Should not persist.", category: "academic", safetyResponses: SAFE_SAFETY_RESPONSES,
        });
        expect(disabled.status).toBe(503);
        delete process.env.FEATURE_STUDENT_CONCERN_INTAKE;
    });

    it("can disable the specialized workflow independently", async () => {
        process.env.FEATURE_SPECIALIZED_WORKFLOW = "off";
        const disabled = await request.get("/api/governance/my-cases").set(auth(adviser));
        expect(disabled.status).toBe(503);
        const staffList = await request.get("/api/governance/staff").set(auth(counselor));
        expect(staffList.status).toBe(200);
        expect(staffList.body).toMatchObject({ staff: [], specializedWorkflowEnabled: false });
        const grant = await request.post(`/api/governance/cases/${concernId}/access`).set(auth(counselor)).send({
            userId: adviser.user.id, reason: "Should be blocked while disabled.",
        });
        expect(grant.status).toBe(503);

        // The counselor's own checklist and audit trail are not specialized
        // features: closing a case depends on them, so they keep working.
        const checkpoints = await request.get(`/api/governance/cases/${concernId}/procedures/anti_bullying/checkpoints`).set(auth(counselor));
        expect(checkpoints.status).not.toBe(503);
        const audit = await request.get(`/api/governance/cases/${concernId}/audit`).set(auth(counselor));
        expect(audit.status).toBe(200);
        delete process.env.FEATURE_SPECIALIZED_WORKFLOW;
    });

    it("denies expired and revoked case grants", async () => {
        await pool.query(
            `INSERT INTO case_access (concern_id, user_id, access_role, scopes, confidentiality_ceiling, granted_by, granted_at, expires_at, reason)
             VALUES (?, ?, 'adviser', ?, 'standard', ?, NOW(), DATE_SUB(NOW(), INTERVAL 1 HOUR), 'Expired synthetic grant')`,
            [concernId, adviser.user.id, JSON.stringify(["case:summary", "coordination:read"]), counselor.user.id]
        );
        const expired = await request.get(`/api/governance/cases/${concernId}/workspace`).set(auth(adviser));
        expect(expired.status).toBe(403);

        const grant = await request.post(`/api/governance/cases/${concernId}/access`).set(auth(counselor)).send({
            userId: adviser.user.id, scopes: ["case:summary", "coordination:read"], confidentialityCeiling: "standard", reason: "Temporary release test grant.",
        });
        expect(grant.status).toBe(201);
        await request.patch(`/api/governance/cases/${concernId}/access/${grant.body.id}/revoke`).set(auth(counselor)).send({ reason: "Release test completed." });
        const revoked = await request.get(`/api/governance/cases/${concernId}/workspace`).set(auth(adviser));
        expect(revoked.status).toBe(403);
    });

    it("does not place concern titles or narratives in counselor notifications", async () => {
        const [rows] = await pool.query("SELECT message FROM notifications WHERE user_id = ? AND concern_id = ?", [counselor.user.id, concernId]);
        expect(rows.length).toBeGreaterThan(0);
        const messages = rows.map(row => row.message).join(" ");
        expect(messages).not.toContain(sensitiveTitle);
        expect(messages).not.toContain(sensitiveDescription);
    });

    it("keeps case narratives out of audit metadata and records print/export intent", async () => {
        const viewed = await request.get(`/api/concerns/${concernId}/report`).set(auth(counselor));
        expect(viewed.status).toBe(200);
        const printed = await request.post(`/api/governance/cases/${concernId}/client-event`).set(auth(counselor)).send({ eventType: "case_print" });
        expect(printed.status).toBe(201);
        const [rows] = await pool.query("SELECT event_type, safe_metadata FROM audit_events WHERE concern_id = ?", [concernId]);
        const serialized = JSON.stringify(rows);
        expect(serialized).not.toContain(sensitiveTitle);
        expect(serialized).not.toContain(sensitiveDescription);
        expect(rows.map(row => row.event_type)).toContain("case_print");
    });

    it("blocks cross-student enumeration and guessed attachment identifiers", async () => {
        const report = await request.get(`/api/concerns/${concernId}/report`).set(auth(otherStudent));
        expect(report.status).toBe(403);
        const attachment = await request.get(`/api/concerns/${concernId}/attachments/999999`).set(auth(student));
        expect(attachment.status).toBe(404);
    });

    it("keeps a resolved archived record visible and student-safe", async () => {
        await pool.query(
            "UPDATE concerns SET status = 'resolved', lifecycle_stage = 'closed', record_state = 'archived', archived_at = NOW(), archive_reason = 'Synthetic release test' WHERE id = ?",
            [concernId]
        );

        const list = await request.get("/api/concerns").set(auth(student));
        expect(list.status).toBe(200);
        expect(list.body.some(item => Number(item.id) === Number(concernId))).toBe(true);

        const detail = await request.get(`/api/concerns/${concernId}/report`).set(auth(student));
        expect(detail.status).toBe(200);
        expect(detail.body.concern.recordState).toBe("archived");
        expect(detail.body.report?.adminNotes).toBeUndefined();

        const disposition = await request.get(`/api/concerns/${concernId}/disposition`).set(auth(student));
        expect(disposition.status).toBe(200);
    });
});
