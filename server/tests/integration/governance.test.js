import { describe, it, expect, beforeAll, afterAll } from "vitest";
import supertest from "supertest";
import app from "../../app.js";
import {
    getPool, destroyPool, cleanAllTables, createTestStudent, createTestCounselor,
    createTestProfessional, SAFE_SAFETY_RESPONSES,
} from "../helpers.js";

const request = supertest(app);
let pool;
let student;
let counselor;
let adviser;
let cpc;
let mentalHealth;
let administrator;
let bullyingConcernId;
let secondConcernId;

const auth = actor => ({ Authorization: `Bearer ${actor.token}` });

beforeAll(async () => {
    pool = getPool();
    await cleanAllTables(pool);
    student = await createTestStudent(pool);
    counselor = await createTestCounselor(pool);
    adviser = await createTestProfessional(pool, "adviser", "Adviser");
    cpc = await createTestProfessional(pool, "cpc_member", "CPC");
    mentalHealth = await createTestProfessional(pool, "mental_health_personnel", "Mental");
    administrator = await createTestProfessional(pool, "administrator", "Administrator");

    const first = await request.post("/api/concerns").set(auth(student)).send({
        title: "Assigned bullying case", description: "Sensitive bullying narrative.", category: "bullying", safetyResponses: SAFE_SAFETY_RESPONSES,
    });
    bullyingConcernId = first.body.id;
    const second = await request.post("/api/concerns").set(auth(student)).send({
        title: "Unassigned case", description: "Must remain inaccessible.", category: "academic", safetyResponses: SAFE_SAFETY_RESPONSES,
    });
    secondConcernId = second.body.id;
});

afterAll(async () => { await cleanAllTables(pool); await destroyPool(); });

describe("Sprint 9 specialized access and governance", () => {
    it("does not give an administrator automatic narrative access", async () => {
        const response = await request.get(`/api/governance/cases/${bullyingConcernId}/workspace`).set(auth(administrator));
        expect(response.status).toBe(403);
    });

    it("limits an adviser to the assigned case and coordination scope", async () => {
        const grant = await request.post(`/api/governance/cases/${bullyingConcernId}/access`).set(auth(counselor)).send({
            userId: adviser.user.id, scopes: ["case:summary", "coordination:read"], confidentialityCeiling: "standard", reason: "Coordinate the minimum necessary adviser support.",
        });
        expect(grant.status).toBe(201);
        const assigned = await request.get(`/api/governance/cases/${bullyingConcernId}/workspace`).set(auth(adviser));
        expect(assigned.status).toBe(200);
        expect(assigned.body).toHaveProperty("coordination");
        expect(assigned.body.case).not.toHaveProperty("title");
        expect(assigned.body.case).not.toHaveProperty("description");
        const legacyReport = await request.get(`/api/concerns/${bullyingConcernId}/report`).set(auth(adviser));
        expect(legacyReport.status).toBe(403);
        const unassigned = await request.get(`/api/governance/cases/${secondConcernId}/workspace`).set(auth(adviser));
        expect(unassigned.status).toBe(403);
    });

    it("gives CPC personnel only assigned protection-procedure access", async () => {
        const grant = await request.post(`/api/governance/cases/${bullyingConcernId}/access`).set(auth(counselor)).send({
            userId: cpc.user.id, scopes: ["case:summary", "procedure:protection"], confidentialityCeiling: "restricted", reason: "Assigned Anti-Bullying procedure review.",
        });
        expect(grant.status).toBe(201);
        const deniedOtherCase = await request.get(`/api/governance/cases/${secondConcernId}/procedures/anti_bullying/checkpoints`).set(auth(cpc));
        expect(deniedOtherCase.status).toBe(403);
        const allowed = await request.get(`/api/governance/cases/${bullyingConcernId}/procedures/anti_bullying/checkpoints`).set(auth(cpc));
        expect(allowed.status).toBe(200);
        expect(allowed.body.checkpoints.length).toBeGreaterThan(0);
    });

    it("requires specialized checkpoints before completing a confirmed procedure", async () => {
        const confirmed = await request.put(`/api/concerns/${bullyingConcernId}/procedures`).set(auth(counselor)).send({ procedureKey: "anti_bullying", decision: "confirmed", reason: "Assessment confirms procedure." });
        expect(confirmed.status).toBe(200);
        const blocked = await request.put(`/api/concerns/${bullyingConcernId}/procedures`).set(auth(counselor)).send({ procedureKey: "anti_bullying", decision: "completed", reason: "Attempt before checkpoints." });
        expect(blocked.status).toBe(409);

        const list = await request.get(`/api/governance/cases/${bullyingConcernId}/procedures/anti_bullying/checkpoints`).set(auth(cpc));
        for (const checkpoint of list.body.checkpoints) {
            const update = await request.patch(`/api/governance/cases/${bullyingConcernId}/procedures/anti_bullying/checkpoints/${checkpoint.template_id}`).set(auth(cpc)).send({ completed: true, note: "Required CPC checkpoint completed and recorded." });
            expect(update.status).toBe(200);
        }
        const completed = await request.put(`/api/concerns/${bullyingConcernId}/procedures`).set(auth(counselor)).send({ procedureKey: "anti_bullying", decision: "completed", reason: "All checkpoints completed." });
        expect(completed.status).toBe(200);
    });

    it("limits mental-health personnel to assigned referral/follow-up sections", async () => {
        await request.post(`/api/governance/cases/${bullyingConcernId}/access`).set(auth(counselor)).send({
            userId: mentalHealth.user.id, scopes: ["case:summary", "referral:read", "follow_up:read"], confidentialityCeiling: "restricted", reason: "Assigned support handoff review.",
        });
        const response = await request.get(`/api/governance/cases/${bullyingConcernId}/workspace`).set(auth(mentalHealth));
        expect(response.status).toBe(200);
        expect(response.body).toHaveProperty("referrals");
        expect(response.body).toHaveProperty("followUps");
        expect(response.body).not.toHaveProperty("coordination");
    });

    it("audits sensitive case views and checkpoint changes", async () => {
        const view = await request.get(`/api/concerns/${bullyingConcernId}/report`).set(auth(counselor));
        expect(view.status).toBe(200);
        const audit = await request.get(`/api/governance/cases/${bullyingConcernId}/audit`).set(auth(counselor));
        expect(audit.status).toBe(200);
        const types = audit.body.events.map(event => event.eventType);
        expect(types).toContain("case_view");
        expect(types).toContain("procedure_checkpoint_changed");
        expect(types).toContain("case_access_granted");
    });

    it("returns a de-identified trend report without student identifiers or narratives", async () => {
        const response = await request.get("/api/governance/reports/trends").set(auth(administrator));
        expect(response.status).toBe(200);
        expect(response.body.deidentified).toBe(true);
        const serialized = JSON.stringify(response.body);
        expect(serialized).not.toContain(student.user.first_name);
        expect(serialized).not.toContain(student.user.lrn);
        expect(serialized).not.toContain("Assigned bullying case");
        expect(serialized).not.toContain("Sensitive bullying narrative");
    });
});
