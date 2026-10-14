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
} from "../helpers.js";

const request = supertest(app);
let pool;
let student;
let counselor;
let secondCounselor;
let concernId;
let firstAssignmentId;

beforeAll(async () => {
    pool = getPool();
    await cleanAllTables(pool);
    student = await createTestStudent(pool);
    counselor = await createTestCounselor(pool);
    secondCounselor = await createTestCounselor(pool);
    const created = await request
        .post("/api/concerns")
        .set("Authorization", `Bearer ${student.token}`)
        .send({
            title: "Sprint 5 workflow case",
            description: "Structured assessment workflow test.",
            category: "bullying",
            safetyResponses: SAFE_SAFETY_RESPONSES,
        });
    concernId = created.body.id;
});

afterAll(async () => {
    await cleanAllTables(pool);
    await destroyPool();
});

const highRiskAssessment = (overrides = {}) => ({
    severity: "high_risk",
    severityRationale: "Reported facts require prompt protection and assessment.",
    immediateSafetyReviewCompleted: true,
    immediateDangerIndicators: ["ongoing peer threat"],
    assessmentSummary: "Initial guidance assessment completed.",
    confidentialityLevel: "restricted",
    responseDueAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
    ...overrides,
});

describe("Sprint 5 structured case workflow", () => {
    it("denies students access to professional workflow endpoints", async () => {
        const endpoints = [
            `/api/concerns/${concernId}/assessment`,
            `/api/concerns/${concernId}/assignments`,
            `/api/concerns/${concernId}/classifications`,
            `/api/concerns/${concernId}/procedures`,
        ];
        for (const endpoint of endpoints) {
            const res = await request.get(endpoint).set("Authorization", `Bearer ${student.token}`);
            expect(res.status).toBe(403);
        }
    });

    it("blocks High-Risk assessment without an active assignment", async () => {
        const res = await request
            .put(`/api/concerns/${concernId}/assessment`)
            .set("Authorization", `Bearer ${counselor.token}`)
            .send(highRiskAssessment());
        expect(res.status).toBe(409);
        expect(res.body.message).toMatch(/assignment.*deadline/i);
    });

    it("creates an authorized active assignment", async () => {
        const res = await request
            .post(`/api/concerns/${concernId}/assignments`)
            .set("Authorization", `Bearer ${counselor.token}`)
            .send({ assignedUserId: secondCounselor.user.id, reason: "Assigned for initial case ownership." });
        expect(res.status).toBe(201);
        expect(res.body.assignment.assignedUserId).toBe(secondCounselor.user.id);
        firstAssignmentId = res.body.assignment.id;
    });

    it("requires a response deadline for High-Risk and then saves a separate assessment", async () => {
        const missingDeadline = await request
            .put(`/api/concerns/${concernId}/assessment`)
            .set("Authorization", `Bearer ${counselor.token}`)
            .send(highRiskAssessment({ responseDueAt: null }));
        expect(missingDeadline.status).toBe(409);

        const res = await request
            .put(`/api/concerns/${concernId}/assessment`)
            .set("Authorization", `Bearer ${counselor.token}`)
            .send(highRiskAssessment());
        expect(res.status).toBe(200);
        expect(res.body.assessment.severity).toBe("high_risk");
        expect(res.body.lifecycleStage).toBe("assessed");

        const [concerns] = await pool.query("SELECT category, lifecycle_stage FROM concerns WHERE id = ?", [concernId]);
        expect(concerns[0].category).toBe("bullying");
        expect(concerns[0].lifecycle_stage).toBe("assessed");
    });

    it("preserves assignment history when reassigned", async () => {
        const res = await request
            .post(`/api/concerns/${concernId}/assignments`)
            .set("Authorization", `Bearer ${counselor.token}`)
            .send({ assignedUserId: counselor.user.id, reason: "Reassigned for workload coordination." });
        expect(res.status).toBe(201);

        const history = await request
            .get(`/api/concerns/${concernId}/assignments`)
            .set("Authorization", `Bearer ${counselor.token}`);
        expect(history.body.assignments).toHaveLength(2);
        expect(history.body.assignments.find(item => item.id === firstAssignmentId).endedAt).toBeTruthy();
        expect(history.body.assignments.filter(item => !item.endedAt)).toHaveLength(1);
    });

    it("stores multiple classifications without changing the original category", async () => {
        const res = await request
            .put(`/api/concerns/${concernId}/classifications`)
            .set("Authorization", `Bearer ${counselor.token}`)
            .send({ classifications: [
                { key: "bullying", reason: "Repeated peer conduct requires anti-bullying handling." },
                { key: "safety_risk", reason: "Ongoing threat requires documented safeguards." },
            ] });
        expect(res.status).toBe(200);
        expect(res.body.classifications).toHaveLength(2);
        const [concerns] = await pool.query("SELECT category FROM concerns WHERE id = ?", [concernId]);
        expect(concerns[0].category).toBe("bullying");
    });

    it("requires a reason to remove a suggested procedure and supports multiple decisions", async () => {
        const workspace = await request
            .get(`/api/concerns/${concernId}/procedures`)
            .set("Authorization", `Bearer ${counselor.token}`);
        expect(workspace.status).toBe(200);
        expect(workspace.body.procedures.length).toBeGreaterThan(1);
        const suggestion = workspace.body.procedures.find(item => item.source !== "manual");

        const rejected = await request
            .put(`/api/concerns/${concernId}/procedures`)
            .set("Authorization", `Bearer ${counselor.token}`)
            .send({ procedureKey: suggestion.key, decision: "removed", reason: "" });
        expect(rejected.status).toBe(400);

        const removed = await request
            .put(`/api/concerns/${concernId}/procedures`)
            .set("Authorization", `Bearer ${counselor.token}`)
            .send({ procedureKey: suggestion.key, decision: "removed", reason: "Not applicable after fact review." });
        expect(removed.status).toBe(200);
        expect(removed.body.procedures.find(item => item.key === suggestion.key).decision).toBe("removed");

        const another = workspace.body.procedures.find(item => item.key !== suggestion.key);
        const confirmed = await request
            .put(`/api/concerns/${concernId}/procedures`)
            .set("Authorization", `Bearer ${counselor.token}`)
            .send({ procedureKey: another.key, decision: "confirmed" });
        expect(confirmed.status).toBe(200);
        expect(confirmed.body.procedures.filter(item => ["removed", "confirmed"].includes(item.decision)).length).toBeGreaterThanOrEqual(2);
    });

    it("filters the counselor dashboard by severity, classification, assignee, and deadline", async () => {
        const query = new URLSearchParams({
            severity: "high_risk",
            classification: "bullying",
            assigneeId: String(counselor.user.id),
            dueStatus: "due_soon",
        });
        const res = await request
            .get(`/api/concerns?${query.toString()}`)
            .set("Authorization", `Bearer ${counselor.token}`);
        expect(res.status).toBe(200);
        expect(res.body.some(item => item.id === concernId)).toBe(true);
        const concern = res.body.find(item => item.id === concernId);
        expect(concern.assessment.severity).toBe("high_risk");
        expect(concern.classifications.map(item => item.key)).toContain("bullying");
        expect(concern.activeAssignment.assignedUserId).toBe(counselor.user.id);
    });
});
