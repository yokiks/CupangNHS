import { describe, it, expect, beforeAll, afterAll } from "vitest";
import supertest from "supertest";
import app from "../../app.js";
import { getPool, destroyPool, createTestStudent, createTestCounselor, cleanAllTables, SAFE_SAFETY_RESPONSES } from "../helpers.js";

const request = supertest(app);
let pool;
let student;
let otherStudent;
let counselor;
let closeConcernId;
let withdrawalConcernId;
let withdrawalRequestId;

const closureData = {
    closureReason: "Planned support actions were completed and the case is ready for closure.",
    caseOutcome: "Student support goals were substantially achieved.",
    interventionDisposition: "No further active intervention remains.",
    referralDisposition: "No active referral remains; no transfer is pending.",
    followUpDisposition: "Required follow-ups were completed and remaining needs documented.",
    residualRisk: "No immediate risk identified; routine school support remains available.",
    studentSafeSummary: "The Guidance Office has completed the agreed support steps. You may return if you need more help.",
};

beforeAll(async () => {
    pool = getPool();
    await cleanAllTables(pool);
    student = await createTestStudent(pool);
    otherStudent = await createTestStudent(pool);
    counselor = await createTestCounselor(pool);
    const first = await request.post("/api/concerns").set("Authorization", `Bearer ${student.token}`).send({
        title: "Controlled closure case", description: "Sprint 8 closure workflow.", category: "academic", safetyResponses: SAFE_SAFETY_RESPONSES,
    });
    closeConcernId = first.body.id;
    const second = await request.post("/api/concerns").set("Authorization", `Bearer ${student.token}`).send({
        title: "Withdrawal workflow case", description: "Sprint 8 withdrawal workflow.", category: "family", safetyResponses: SAFE_SAFETY_RESPONSES,
    });
    withdrawalConcernId = second.body.id;
});

afterAll(async () => { await cleanAllTables(pool); await destroyPool(); });

describe("Sprint 8 controlled case disposition", () => {
    it("blocks closure when mandatory assessment and active-work requirements are incomplete", async () => {
        const review = await request.post(`/api/concerns/${closeConcernId}/closure-review`).set("Authorization", `Bearer ${counselor.token}`);
        expect(review.status).toBe(201);
        expect(review.body.eligible).toBe(false);
        expect(review.body.items.find(item => item.key === "assessment").complete).toBe(false);
        const close = await request.post(`/api/concerns/${closeConcernId}/close`).set("Authorization", `Bearer ${counselor.token}`).send(closureData);
        expect(close.status).toBe(409);
    });

    it("blocks students from professional closure actions", async () => {
        for (const endpoint of ["closure-review", "close", "reopen", "archive"]) {
            const response = await request.post(`/api/concerns/${closeConcernId}/${endpoint}`).set("Authorization", `Bearer ${student.token}`).send(closureData);
            expect(response.status).toBe(403);
        }
    });

    it("blocks another student from closure actions on someone else's case", async () => {
        const review = await request.post(`/api/concerns/${closeConcernId}/closure-review`).set("Authorization", `Bearer ${otherStudent.token}`);
        expect(review.status).toBe(403);

        const close = await request.post(`/api/concerns/${closeConcernId}/close`).set("Authorization", `Bearer ${otherStudent.token}`).send(closureData);
        expect(close.status).toBe(403);

        const reopen = await request.post(`/api/concerns/${closeConcernId}/reopen`).set("Authorization", `Bearer ${otherStudent.token}`).send({
            reason: "Unauthorized attempt.", targetStage: "assessed",
        });
        expect(reopen.status).toBe(403);

        const archive = await request.post(`/api/concerns/${closeConcernId}/archive`).set("Authorization", `Bearer ${otherStudent.token}`).send({ reason: "Unauthorized attempt." });
        expect(archive.status).toBe(403);
    });

    it("requires disposition fields and closes only after an eligible review", async () => {
        await pool.query(
            `INSERT INTO concern_assessments
             (concern_id, assessor_id, severity, severity_rationale, immediate_safety_review_completed, assessment_summary, confidentiality_level)
             VALUES (?, ?, 'general', 'General support concern.', 1, 'Assessment completed.', 'standard')`,
            [closeConcernId, counselor.user.id]
        );
        const review = await request.post(`/api/concerns/${closeConcernId}/closure-review`).set("Authorization", `Bearer ${counselor.token}`);
        expect(review.body.eligible).toBe(true);
        const missing = await request.post(`/api/concerns/${closeConcernId}/close`).set("Authorization", `Bearer ${counselor.token}`).send({ closureReason: "Incomplete" });
        expect(missing.status).toBe(400);
        const closed = await request.post(`/api/concerns/${closeConcernId}/close`).set("Authorization", `Bearer ${counselor.token}`).send(closureData);
        expect(closed.status).toBe(201);
        expect(closed.body.lifecycleStage).toBe("closed");
        const [concerns] = await pool.query("SELECT status, lifecycle_stage, record_state FROM concerns WHERE id = ?", [closeConcernId]);
        expect(concerns[0]).toMatchObject({ status: "resolved", lifecycle_stage: "closed", record_state: "active" });
    });

    it("provides only the student-safe closure summary to the reporting student", async () => {
        const response = await request.get(`/api/concerns/${closeConcernId}/disposition`).set("Authorization", `Bearer ${student.token}`);
        expect(response.status).toBe(200);
        expect(response.body.closure.studentSafeSummary).toBe(closureData.studentSafeSummary);
        expect(response.body.closure).not.toHaveProperty("residualRisk");
        expect(response.body).not.toHaveProperty("reviews");
    });

    it("keeps finalized cases read-only until an authorized reopening", async () => {
        const response = await request.post(`/api/concerns/${closeConcernId}/interventions`).set("Authorization", `Bearer ${counselor.token}`).send({
            interventionType: "guidance_session",
            plan: "This must not be added while the case is closed.",
            targetOutcome: "Blocked mutation",
        });
        expect(response.status).toBe(409);
        expect(response.body.message).toMatch(/read-only/i);
    });

    it("reopens a closed case with an immutable history entry", async () => {
        const reopened = await request.post(`/api/concerns/${closeConcernId}/reopen`).set("Authorization", `Bearer ${counselor.token}`).send({
            reason: "New information requires renewed assessment.", targetStage: "assessed",
        });
        expect(reopened.status).toBe(201);
        expect(reopened.body).toMatchObject({ lifecycleStage: "assessed", status: "in_review" });
        const [closures] = await pool.query("SELECT * FROM concern_closures WHERE concern_id = ?", [closeConcernId]);
        const [reopenings] = await pool.query("SELECT * FROM concern_reopenings WHERE concern_id = ?", [closeConcernId]);
        expect(closures).toHaveLength(1);
        expect(reopenings).toHaveLength(1);
    });

    it("treats withdrawal as a reviewed request and preserves the case", async () => {
        const requestResult = await request.post(`/api/concerns/${withdrawalConcernId}/withdrawal-request`).set("Authorization", `Bearer ${student.token}`).send({ reason: "I want to discontinue the current request for assistance." });
        expect(requestResult.status).toBe(201);
        withdrawalRequestId = requestResult.body.id;
        const stillExists = await pool.query("SELECT id, lifecycle_stage FROM concerns WHERE id = ?", [withdrawalConcernId]);
        expect(stillExists[0][0].lifecycle_stage).not.toBe("withdrawn");

        const approved = await request.patch(`/api/concerns/${withdrawalConcernId}/withdrawal-request/${withdrawalRequestId}`).set("Authorization", `Bearer ${counselor.token}`).send({
            decision: "approved", decisionNote: "Internal review completed; case history remains retained.",
            studentDecisionNote: "Your request was approved. The school record will be retained securely.",
            continuingSchoolAction: "No additional voluntary guidance sessions; safeguarding duties continue if new information arises.",
        });
        expect(approved.status).toBe(200);
        expect(approved.body.lifecycleStage).toBe("withdrawn");
        const [rows] = await pool.query("SELECT lifecycle_stage FROM concerns WHERE id = ?", [withdrawalConcernId]);
        expect(rows[0].lifecycle_stage).toBe("withdrawn");
    });

    it("separates records archive from lifecycle and preserves student-safe archived access", async () => {
        const activeArchive = await request.post(`/api/concerns/${closeConcernId}/archive`).set("Authorization", `Bearer ${counselor.token}`).send({ reason: "Attempt to archive reopened active case." });
        expect(activeArchive.status).toBe(409);
        const archived = await request.post(`/api/concerns/${withdrawalConcernId}/archive`).set("Authorization", `Bearer ${counselor.token}`).send({ reason: "Withdrawn case transferred to records archive." });
        expect(archived.status).toBe(200);
        const [rows] = await pool.query("SELECT lifecycle_stage, record_state, status FROM concerns WHERE id = ?", [withdrawalConcernId]);
        expect(rows[0]).toMatchObject({ lifecycle_stage: "withdrawn", record_state: "archived", status: "resolved" });
        const studentAccess = await request.get(`/api/concerns/${withdrawalConcernId}/report`).set("Authorization", `Bearer ${student.token}`);
        expect(studentAccess.status).toBe(200);
        expect(studentAccess.body.concern.recordState).toBe("archived");
        expect(studentAccess.body.report?.adminNotes).toBeUndefined();
        const archiveList = await request.get("/api/concerns?archiveState=archived").set("Authorization", `Bearer ${counselor.token}`);
        expect(archiveList.body.some(item => item.id === withdrawalConcernId)).toBe(true);
        const unarchived = await request.post(`/api/concerns/${withdrawalConcernId}/unarchive`).set("Authorization", `Bearer ${counselor.token}`).send({ reason: "Authorized records review requires active access." });
        expect(unarchived.status).toBe(200);
        const [events] = await pool.query("SELECT action FROM concern_archive_events WHERE concern_id = ? ORDER BY id", [withdrawalConcernId]);
        expect(events.map(item => item.action)).toEqual(["archived", "unarchived"]);
    });

    it("does not allow a legacy resolved case to be silently archived", async () => {
        await pool.query("UPDATE concerns SET lifecycle_stage = 'closed', status = 'resolved', legacy_resolution_review_required = 1 WHERE id = ?", [closeConcernId]);
        const response = await request.post(`/api/concerns/${closeConcernId}/archive`).set("Authorization", `Bearer ${counselor.token}`).send({ reason: "Legacy archive attempt." });
        expect(response.status).toBe(409);
        expect(response.body.message).toMatch(/legacy resolved/i);
    });
});
