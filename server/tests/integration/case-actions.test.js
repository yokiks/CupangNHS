import { describe, it, expect, beforeAll, afterAll } from "vitest";
import supertest from "supertest";
import app from "../../app.js";
import { getPool, destroyPool, createTestStudent, createTestCounselor, cleanAllTables, SAFE_SAFETY_RESPONSES } from "../helpers.js";

const request = supertest(app);
let pool;
let student;
let counselor;
let concernId;
let interventionId;
let referralId;

beforeAll(async () => {
    pool = getPool();
    await cleanAllTables(pool);
    student = await createTestStudent(pool);
    counselor = await createTestCounselor(pool);
    const created = await request.post("/api/concerns").set("Authorization", `Bearer ${student.token}`).send({
        title: "Sprint 6 action case", description: "Structured action record test.", category: "family", safetyResponses: SAFE_SAFETY_RESPONSES,
    });
    concernId = created.body.id;
});

afterAll(async () => { await cleanAllTables(pool); await destroyPool(); });

describe("Sprint 6 case actions", () => {
    it("restricts action records to authorized counselors", async () => {
        for (const resource of ["interventions", "referrals", "coordination"]) {
            const response = await request.get(`/api/concerns/${concernId}/${resource}`).set("Authorization", `Bearer ${student.token}`);
            expect(response.status).toBe(403);
        }
    });

    it("creates and completes a structured intervention", async () => {
        const created = await request.post(`/api/concerns/${concernId}/interventions`).set("Authorization", `Bearer ${counselor.token}`).send({
            interventionType: "Individual guidance session", plan: "Conduct an initial session and agree on coping steps.",
            responsibleUserId: counselor.user.id, targetOutcome: "Student identifies two safe support options.", safeguards: "Use a private guidance room.", status: "in_progress",
        });
        expect(created.status).toBe(201);
        interventionId = created.body.intervention.id;
        const completed = await request.patch(`/api/concerns/${concernId}/interventions/${interventionId}`).set("Authorization", `Bearer ${counselor.token}`).send({ status: "completed", outcome: "Support options documented with the student." });
        expect(completed.status).toBe(200);
        expect(completed.body.intervention.completedAt).toBeTruthy();
    });

    it("tracks referral handoff through an append-only status history", async () => {
        const created = await request.post(`/api/concerns/${concernId}/referrals`).set("Authorization", `Bearer ${counselor.token}`).send({
            destinationType: "health_service", destinationName: "Authorized community health service", urgency: "priority",
            reason: "Further professional assessment is appropriate.", informationDisclosed: "Minimum intake summary and documented safety information.",
            authorityOrConsentNote: "Referral authority and coordination basis recorded.", nextAction: "Confirm receipt.",
        });
        expect(created.status).toBe(201);
        referralId = created.body.referral.id;
        const sent = await request.patch(`/api/concerns/${concernId}/referrals/${referralId}`).set("Authorization", `Bearer ${counselor.token}`).send({ status: "sent", changeReason: "Secure handoff completed.", nextAction: "Await acceptance." });
        expect(sent.status).toBe(200);
        const accepted = await request.patch(`/api/concerns/${concernId}/referrals/${referralId}`).set("Authorization", `Bearer ${counselor.token}`).send({ status: "accepted", changeReason: "Receiving service acknowledged the referral.", nextAction: "Monitor service start." });
        expect(accepted.status).toBe(200);
        const list = await request.get(`/api/concerns/${concernId}/referrals`).set("Authorization", `Bearer ${counselor.token}`);
        expect(list.body.referrals[0].statusHistory.map(item => item.newStatus)).toEqual(["planned", "sent", "accepted"]);
    });

    it("rejects an invalid referral transition", async () => {
        const response = await request.patch(`/api/concerns/${concernId}/referrals/${referralId}`).set("Authorization", `Bearer ${counselor.token}`).send({ status: "planned", changeReason: "Attempt backward transition." });
        expect(response.status).toBe(409);
    });

    it("records a manual adviser coordination decision without automatic contact", async () => {
        const before = await pool.query("SELECT COUNT(*) AS count FROM concern_coordination WHERE concern_id = ?", [concernId]);
        expect(Number(before[0][0].count)).toBe(0);
        const response = await request.post(`/api/concerns/${concernId}/coordination`).set("Authorization", `Bearer ${counselor.token}`).send({
            coordinationType: "adviser", personContacted: "Class adviser", contactMethod: "assigned meeting",
            reason: "Attendance support coordination is appropriate.", informationDisclosed: "Only the agreed attendance support task.",
            authorityOrConsentNote: "Minimum-necessary school coordination.", deliveryStatus: "pending", agreedAction: "Arrange a check-in.",
        });
        expect(response.status).toBe(201);
        expect(response.body.coordination.deliveryStatus).toBe("pending");
    });

    it("requires a disclosure basis for parent email and records delivery failure", async () => {
        const missing = await request.post(`/api/concerns/${concernId}/notify-parent`).set("Authorization", `Bearer ${counselor.token}`).send({});
        expect(missing.status).toBe(400);
        const response = await request.post(`/api/concerns/${concernId}/notify-parent`).set("Authorization", `Bearer ${counselor.token}`).send({
            reason: "Parent support may help the intervention.", informationDisclosed: "Concern title and Guidance Office contact.", authorityOrConsentNote: "Counselor documented the coordination basis.",
        });
        expect([200, 503]).toContain(response.status);
        const [rows] = await pool.query("SELECT delivery_status, coordinated_at FROM concern_coordination WHERE concern_id = ? AND contact_method = 'email'", [concernId]);
        expect(rows).toHaveLength(1);
        expect(["sent", "failed"]).toContain(rows[0].delivery_status);
        expect(rows[0].coordinated_at).toBeTruthy();
    });
});
