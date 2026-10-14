import { describe, it, expect, beforeAll, afterAll } from "vitest";
import supertest from "supertest";
import app from "../../app.js";
import { getPool, destroyPool, createTestStudent, createTestCounselor, cleanAllTables, SAFE_SAFETY_RESPONSES } from "../helpers.js";

const request = supertest(app);
let pool;
let student;
let counselor;
let secondCounselor;
let concernId;
let scheduledId;

const future = hours => new Date(Date.now() + hours * 3600000).toISOString();

beforeAll(async () => {
    pool = getPool();
    await cleanAllTables(pool);
    student = await createTestStudent(pool);
    counselor = await createTestCounselor(pool);
    secondCounselor = await createTestCounselor(pool);
    const concern = await request.post("/api/concerns").set("Authorization", `Bearer ${student.token}`).send({
        title: "Sprint 7 follow-up case", description: "Repeatable follow-up workflow test.", category: "mental_emotional_wellbeing", safetyResponses: SAFE_SAFETY_RESPONSES,
    });
    concernId = concern.body.id;
    await pool.query(
        `INSERT INTO concern_assessments
         (concern_id, assessor_id, severity, severity_rationale, immediate_safety_review_completed, assessment_summary, confidentiality_level, response_due_at)
         VALUES (?, ?, 'high_risk', 'Follow-up escalation test.', 1, 'Assessment complete.', 'restricted', ?)`,
        [concernId, counselor.user.id, future(2)]
    );
});

afterAll(async () => { await cleanAllTables(pool); await destroyPool(); });

describe("Sprint 7 follow-up workflow", () => {
    it("requires an authorized owner and due date and denies student scheduling", async () => {
        const denied = await request.post(`/api/concerns/${concernId}/follow-ups`).set("Authorization", `Bearer ${student.token}`).send({});
        expect(denied.status).toBe(403);
        const invalid = await request.post(`/api/concerns/${concernId}/follow-ups`).set("Authorization", `Bearer ${counselor.token}`).send({ contactType: "Session" });
        expect(invalid.status).toBe(400);
    });

    it("schedules a student-visible follow-up without exposing internal fields", async () => {
        const created = await request.post(`/api/concerns/${concernId}/follow-ups`).set("Authorization", `Bearer ${counselor.token}`).send({
            assignedOwnerId: counselor.user.id, dueAt: future(48), contactType: "Guidance check-in",
            nextAction: "Review coping plan and remaining risk.", studentVisible: true,
            studentNote: "Please visit the Guidance Office for your scheduled check-in.",
        });
        expect(created.status).toBe(201);
        scheduledId = created.body.followUp.id;
        const studentView = await request.get(`/api/concerns/${concernId}/follow-ups`).set("Authorization", `Bearer ${student.token}`);
        expect(studentView.status).toBe(200);
        expect(studentView.body.followUps).toHaveLength(1);
        expect(studentView.body.followUps[0].studentNote).toMatch(/Guidance Office/);
        expect(studentView.body.followUps[0]).not.toHaveProperty("remainingRisk");
        expect(studentView.body.followUps[0]).not.toHaveProperty("assignedOwnerId");
    });

    it("calculates overdue work consistently and sends idempotent authorized escalation", async () => {
        const overdue = await request.post(`/api/concerns/${concernId}/follow-ups`).set("Authorization", `Bearer ${counselor.token}`).send({
            assignedOwnerId: counselor.user.id, dueAt: future(-24), contactType: "Safety review",
            nextAction: "Review current protective measures.", studentVisible: false,
        });
        expect(overdue.status).toBe(201);
        const first = await request.get("/api/follow-ups/my?queue=overdue").set("Authorization", `Bearer ${counselor.token}`);
        expect(first.status).toBe(200);
        expect(first.body.followUps.some(item => item.id === overdue.body.followUp.id && item.dueState === "overdue")).toBe(true);
        await request.get("/api/follow-ups/my?queue=overdue").set("Authorization", `Bearer ${counselor.token}`);
        const [events] = await pool.query("SELECT event_type FROM concern_follow_up_events WHERE follow_up_id = ? AND event_type IN ('overdue_reminder','high_risk_overdue_escalation')", [overdue.body.followUp.id]);
        expect(events.map(item => item.event_type).sort()).toEqual(["high_risk_overdue_escalation", "overdue_reminder"]);
        const [authorizedNotices] = await pool.query("SELECT user_id FROM notifications WHERE concern_id = ? AND message LIKE 'A High-Risk follow-up is overdue%'", [concernId]);
        expect(new Set(authorizedNotices.map(item => item.user_id))).toEqual(new Set([counselor.user.id, secondCounselor.user.id]));
        expect(authorizedNotices).toHaveLength(2);
    });

    it("requires completion details and creates a chronological next follow-up", async () => {
        const rejected = await request.post(`/api/concerns/${concernId}/follow-ups/${scheduledId}/complete`).set("Authorization", `Bearer ${counselor.token}`).send({ progressOutcome: "Met" });
        expect(rejected.status).toBe(400);
        const completed = await request.post(`/api/concerns/${concernId}/follow-ups/${scheduledId}/complete`).set("Authorization", `Bearer ${counselor.token}`).send({
            progressOutcome: "Student attended and reviewed the support plan.", remainingRisk: "Moderate concern remains under observation.",
            nextAction: "Repeat check-in after one week.", nextFollowUpAt: future(168),
        });
        expect(completed.status).toBe(200);
        expect(completed.body.followUp.status).toBe("completed");
        expect(completed.body.nextFollowUpId).toBeTruthy();
        const history = await request.get(`/api/concerns/${concernId}/follow-ups`).set("Authorization", `Bearer ${counselor.token}`);
        expect(history.body.followUps.filter(item => item.contactType === "Guidance check-in")).toHaveLength(2);
        const [concerns] = await pool.query("SELECT lifecycle_stage FROM concerns WHERE id = ?", [concernId]);
        expect(concerns[0].lifecycle_stage).toBe("follow_up");
    });

    it("keeps an unscheduled legacy requirement traceable for review", async () => {
        const [legacy] = await pool.query(
            `INSERT INTO concern_follow_ups (concern_id, assigned_owner_id, due_at, contact_type, status, legacy_requirement, created_by)
             VALUES (?, NULL, NULL, 'Legacy follow-up requirement', 'scheduled', 1, ?)`, [concernId, counselor.user.id]
        );
        const queue = await request.get("/api/follow-ups/my?queue=legacy").set("Authorization", `Bearer ${secondCounselor.token}`);
        expect(queue.status).toBe(200);
        expect(queue.body.followUps.some(item => item.id === legacy.insertId && item.dueState === "legacy_unscheduled")).toBe(true);
    });

    it("converts a newly checked legacy report flag into an unscheduled review item", async () => {
        const newConcern = await request.post("/api/concerns").set("Authorization", `Bearer ${student.token}`).send({
            title: "Checkbox compatibility case", description: "Legacy report checkbox traceability.", category: "academic", safetyResponses: SAFE_SAFETY_RESPONSES,
        });
        const saved = await request.put(`/api/concerns/${newConcern.body.id}/report`).set("Authorization", `Bearer ${counselor.token}`).send({ followUpRequired: true });
        expect(saved.status).toBe(200);
        const [rows] = await pool.query("SELECT due_at, legacy_requirement FROM concern_follow_ups WHERE concern_id = ?", [newConcern.body.id]);
        expect(rows).toHaveLength(1);
        expect(rows[0].due_at).toBeNull();
        expect(Boolean(rows[0].legacy_requirement)).toBe(true);
    });
});
