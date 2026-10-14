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
let involvedStudent;
let counselor;
let urgentConcernId;
let urgentAlertId;

beforeAll(async () => {
    pool = getPool();
    await cleanAllTables(pool);
    student = await createTestStudent(pool);
    involvedStudent = await createTestStudent(pool);
    counselor = await createTestCounselor(pool);
});

afterAll(async () => {
    await cleanAllTables(pool);
    await destroyPool();
});

describe("Sprint 4 incident intake and immediate safety gate", () => {
    it("requires all safety-gate answers", async () => {
        const res = await request
            .post("/api/concerns")
            .set("Authorization", `Bearer ${student.token}`)
            .send({
                title: "Missing safety answers",
                description: "The request should not be stored.",
                category: "academic",
            });

        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/safety questions/i);
    });

    it("stores a non-urgent intake in the normal queue without an urgent alert", async () => {
        const res = await request
            .post("/api/concerns")
            .set("Authorization", `Bearer ${student.token}`)
            .send({
                title: "Normal intake path",
                description: "This concern does not need immediate action.",
                category: "academic",
                incidentOccurredAt: "2026-09-30T10:30:00.000Z",
                incidentLocation: "Room 101",
                additionalInformation: "Student requested a scheduled guidance conversation.",
                safetyResponses: SAFE_SAFETY_RESPONSES,
            });

        expect(res.status).toBe(201);
        const [intakeRows] = await pool.query(
            "SELECT * FROM concern_intake_details WHERE concern_id = ?",
            [res.body.id]
        );
        expect(intakeRows).toHaveLength(1);
        expect(Boolean(intakeRows[0].immediate_action_required)).toBe(false);
        const [alertRows] = await pool.query("SELECT id FROM urgent_alerts WHERE concern_id = ?", [res.body.id]);
        expect(alertRows).toHaveLength(0);
    });

    it("preserves the student category and creates an authorized urgent alert", async () => {
        const urgentResponses = {
            ...SAFE_SAFETY_RESPONSES,
            immediateDanger: "yes",
            violenceThreat: "yes",
        };
        const res = await request
            .post("/api/concerns")
            .set("Authorization", `Bearer ${student.token}`)
            .send({
                title: "Urgent intake path",
                description: "Immediate help was requested.",
                category: "academic",
                incidentLocation: "School gate",
                safetyResponses: urgentResponses,
                involvedPersons: [{ userId: involvedStudent.user.id, role: "witness" }],
            });

        expect(res.status).toBe(201);
        expect(res.body.category).toBe("academic");
        expect(res.body.immediateActionRequired).toBe(true);
        urgentConcernId = res.body.id;

        const [concernRows] = await pool.query("SELECT category FROM concerns WHERE id = ?", [urgentConcernId]);
        expect(concernRows[0].category).toBe("academic");

        const [intakeRows] = await pool.query(
            "SELECT immediate_action_required, immediate_danger_response, violence_threat_response FROM concern_intake_details WHERE concern_id = ?",
            [urgentConcernId]
        );
        expect(Boolean(intakeRows[0].immediate_action_required)).toBe(true);
        expect(intakeRows[0].immediate_danger_response).toBe("yes");
        expect(intakeRows[0].violence_threat_response).toBe("yes");

        const [personRows] = await pool.query(
            "SELECT submitted_role, confirmed_role FROM concern_involved_students WHERE concern_id = ? AND user_id = ?",
            [urgentConcernId, involvedStudent.user.id]
        );
        expect(personRows[0].submitted_role).toBe("witness");
        expect(personRows[0].confirmed_role).toBeNull();

        const [alertRows] = await pool.query("SELECT * FROM urgent_alerts WHERE concern_id = ?", [urgentConcernId]);
        expect(alertRows).toHaveLength(1);
        urgentAlertId = alertRows[0].id;
        expect(alertRows[0].recipient_role).toBe("guidance_counselor");
        expect(JSON.parse(alertRows[0].triggering_indicators)).toEqual(["immediateDanger", "violenceThreat"]);

        const [notificationRows] = await pool.query(
            "SELECT urgent_alert_id, message FROM notifications WHERE user_id = ? AND concern_id = ?",
            [counselor.user.id, urgentConcernId]
        );
        expect(notificationRows).toHaveLength(1);
        expect(notificationRows[0].urgent_alert_id).toBe(urgentAlertId);
        expect(notificationRows[0].message).toMatch(/urgent safety alert/i);
    });

    it("does not expose urgent alert endpoints to a student", async () => {
        const listRes = await request
            .get("/api/concerns/urgent-alerts?acknowledged=false")
            .set("Authorization", `Bearer ${student.token}`);
        expect(listRes.status).toBe(403);

        const acknowledgeRes = await request
            .patch(`/api/concerns/urgent-alerts/${urgentAlertId}/acknowledge`)
            .set("Authorization", `Bearer ${student.token}`)
            .send({ initialAction: "Should not be accepted" });
        expect(acknowledgeRes.status).toBe(403);
    });

    it("shows the unacknowledged item to guidance personnel without changing severity", async () => {
        const alertsRes = await request
            .get("/api/concerns/urgent-alerts?acknowledged=false")
            .set("Authorization", `Bearer ${counselor.token}`);
        expect(alertsRes.status).toBe(200);
        expect(alertsRes.body).toContainEqual(expect.objectContaining({
            id: urgentAlertId,
            concernId: urgentConcernId,
            acknowledgedAt: null,
        }));

        const concernsRes = await request
            .get("/api/concerns")
            .set("Authorization", `Bearer ${counselor.token}`);
        const concern = concernsRes.body.find((item) => item.id === urgentConcernId);
        expect(concern.immediateActionRequired).toBe(true);
        expect(concern.urgentAlert).toMatchObject({ id: urgentAlertId, acknowledged: false });
        expect(concern.severity).toBeUndefined();
    });

    it("requires an initial action and records an auditable acknowledgment", async () => {
        const missingAction = await request
            .patch(`/api/concerns/urgent-alerts/${urgentAlertId}/acknowledge`)
            .set("Authorization", `Bearer ${counselor.token}`)
            .send({ initialAction: "" });
        expect(missingAction.status).toBe(400);

        const res = await request
            .patch(`/api/concerns/urgent-alerts/${urgentAlertId}/acknowledge`)
            .set("Authorization", `Bearer ${counselor.token}`)
            .send({ initialAction: "Contacted the student and activated the approved school safety protocol." });
        expect(res.status).toBe(200);
        expect(res.body.acknowledged).toBe(true);
        expect(res.body.acknowledgedBy).toBe(counselor.user.id);
        expect(res.body.acknowledgedAt).toBeTruthy();

        const [rows] = await pool.query("SELECT * FROM urgent_alerts WHERE id = ?", [urgentAlertId]);
        expect(rows[0].acknowledged_by).toBe(counselor.user.id);
        expect(rows[0].initial_action).toMatch(/school safety protocol/i);

        const pendingRes = await request
            .get("/api/concerns/urgent-alerts?acknowledged=false")
            .set("Authorization", `Bearer ${counselor.token}`);
        expect(pendingRes.body.some((alert) => alert.id === urgentAlertId)).toBe(false);
    });
});
