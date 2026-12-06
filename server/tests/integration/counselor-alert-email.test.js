import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import supertest from "supertest";

const sendAlert = vi.fn(async () => ({ sent: true }));
vi.mock("../../services/mailService.js", async importOriginal => ({
    ...(await importOriginal()),
    sendCounselorConcernAlertEmail: sendAlert,
}));

const { default: app } = await import("../../app.js");
const { getPool, destroyPool, createTestStudent, createTestCounselor, cleanAllTables, SAFE_SAFETY_RESPONSES } = await import("../helpers.js");

const request = supertest(app);
let pool;
let student;
let counselor;

let submissionCount = 0;
const submit = (safetyResponses, title = `Alert email case ${++submissionCount}`) =>
    request.post("/api/concerns").set("Authorization", `Bearer ${student.token}`).send({
        title, description: "Private description that must never be emailed.",
        category: "mental_emotional_wellbeing", safetyResponses,
    });

// The email is sent in the background after the response is returned.
const waitForAlert = () => vi.waitFor(() => expect(sendAlert).toHaveBeenCalledTimes(1), { timeout: 5000 });

beforeAll(async () => {
    pool = getPool();
    await cleanAllTables(pool);
    student = await createTestStudent(pool);
    counselor = await createTestCounselor(pool);
});

beforeEach(() => {
    sendAlert.mockClear();
    delete process.env.EMAIL_COUNSELOR_ON_NEW_CONCERN;
    delete process.env.GUIDANCE_ALERT_EMAIL;
});

afterAll(async () => {
    delete process.env.EMAIL_COUNSELOR_ON_NEW_CONCERN;
    delete process.env.GUIDANCE_ALERT_EMAIL;
    await cleanAllTables(pool);
    await destroyPool();
});

describe("Guidance Office alert emails", () => {
    it("emails the counselor about an urgent concern without private details", async () => {
        const res = await submit({ ...SAFE_SAFETY_RESPONSES, selfHarm: "yes" }, "Very private title");
        expect(res.status).toBe(201);
        await waitForAlert();

        const payload = sendAlert.mock.calls[0][0];
        expect(payload.urgent).toBe(true);
        expect(payload.concernId).toBe(res.body.id);
        expect(payload.to).toContain(counselor.user.email);
        expect(payload.reviewUrl).toMatch(/\/dashboard$/);
        const serialized = JSON.stringify(payload);
        expect(serialized).not.toMatch(/Very private title|Private description/);

        await vi.waitFor(async () => {
            const [audit] = await pool.query(
                "SELECT safe_metadata FROM audit_events WHERE concern_id = ? AND event_type = 'counselor_alert_email'",
                [res.body.id]
            );
            expect(audit).toHaveLength(1);
            const metadata = typeof audit[0].safe_metadata === "string" ? JSON.parse(audit[0].safe_metadata) : audit[0].safe_metadata;
            expect(metadata).toMatchObject({ urgent: true, sent: true });
        });
    });

    it("emails routine concerns as non-urgent by default", async () => {
        const res = await submit(SAFE_SAFETY_RESPONSES);
        expect(res.status).toBe(201);
        await waitForAlert();
        expect(sendAlert.mock.calls[0][0].urgent).toBe(false);
    });

    it("skips routine emails when turned off but still sends urgent ones", async () => {
        process.env.EMAIL_COUNSELOR_ON_NEW_CONCERN = "false";
        const routine = await submit(SAFE_SAFETY_RESPONSES);
        expect(routine.status).toBe(201);
        await new Promise(resolve => setTimeout(resolve, 300));
        expect(sendAlert).not.toHaveBeenCalled();

        const urgent = await submit({ ...SAFE_SAFETY_RESPONSES, immediateDanger: "yes" });
        expect(urgent.status).toBe(201);
        await waitForAlert();
        expect(sendAlert.mock.calls[0][0].urgent).toBe(true);
    });

    it("sends to the configured office address instead of the counselor account", async () => {
        process.env.GUIDANCE_ALERT_EMAIL = "office@example.test, backup@example.test";
        await submit(SAFE_SAFETY_RESPONSES);
        await waitForAlert();
        expect(sendAlert.mock.calls[0][0].to).toBe("office@example.test, backup@example.test");
    });

    it("still accepts the concern when the email fails", async () => {
        sendAlert.mockRejectedValueOnce(new Error("SMTP down"));
        const res = await submit({ ...SAFE_SAFETY_RESPONSES, urgentHelp: "yes" });
        expect(res.status).toBe(201);
        await waitForAlert();
        await vi.waitFor(async () => {
            const [audit] = await pool.query(
                "SELECT safe_metadata FROM audit_events WHERE concern_id = ? AND event_type = 'counselor_alert_email'",
                [res.body.id]
            );
            expect(audit).toHaveLength(1);
            const metadata = typeof audit[0].safe_metadata === "string" ? JSON.parse(audit[0].safe_metadata) : audit[0].safe_metadata;
            expect(metadata).toMatchObject({ sent: false, reason: "send_failed" });
        });
    });
});
