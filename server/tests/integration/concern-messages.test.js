import { describe, it, expect, beforeAll, afterAll } from "vitest";
import supertest from "supertest";
import app from "../../app.js";
import { getPool, destroyPool, createTestStudent, createTestCounselor, cleanAllTables, SAFE_SAFETY_RESPONSES } from "../helpers.js";

const request = supertest(app);
let pool;
let student;
let otherStudent;
let counselor;
let concernId;

const future = hours => new Date(Date.now() + hours * 3600000).toISOString();
const auth = user => ({ Authorization: `Bearer ${user.token}` });

beforeAll(async () => {
    pool = getPool();
    await cleanAllTables(pool);
    student = await createTestStudent(pool);
    otherStudent = await createTestStudent(pool);
    counselor = await createTestCounselor(pool);
    const concern = await request.post("/api/concerns").set(auth(student)).send({
        title: "Messaging case", description: "Student and counselor conversation test.",
        category: "mental_emotional_wellbeing", safetyResponses: SAFE_SAFETY_RESPONSES,
    });
    concernId = concern.body.id;
});

afterAll(async () => { await cleanAllTables(pool); await destroyPool(); });

describe("Concern message thread", () => {
    it("lets the student add details with an attachment and notifies the counselor", async () => {
        const sent = await request.post(`/api/concerns/${concernId}/messages`).set(auth(student))
            .field("body", "I remembered more details about what happened.")
            .attach("files", Buffer.from("%PDF-1.4 test"), { filename: "details.pdf", contentType: "application/pdf" });
        expect(sent.status).toBe(201);
        expect(sent.body.message.mine).toBe(true);
        expect(sent.body.message.attachments).toHaveLength(1);

        const [notes] = await pool.query("SELECT message FROM notifications WHERE user_id = ? AND concern_id = ?", [counselor.user.id, concernId]);
        expect(notes.some(row => /New student message/.test(row.message))).toBe(true);
    });

    it("keeps counselor internal notes hidden from the student", async () => {
        const reply = await request.post(`/api/concerns/${concernId}/messages`).set(auth(counselor))
            .send({ body: "Thank you. Please visit the Guidance Office on Monday." });
        expect(reply.status).toBe(201);
        expect(reply.body.message.senderName).toBe("Guidance Office");

        const note = await request.post(`/api/concerns/${concernId}/messages`).set(auth(counselor))
            .send({ body: "Check with adviser before the session.", internal: true });
        expect(note.status).toBe(201);
        expect(note.body.message.internal).toBe(true);

        const studentView = await request.get(`/api/concerns/${concernId}/messages`).set(auth(student));
        expect(studentView.status).toBe(200);
        expect(studentView.body.canReply).toBe(true);
        expect(studentView.body.messages).toHaveLength(2);
        expect(studentView.body.messages.some(item => item.internal)).toBe(false);

        const counselorView = await request.get(`/api/concerns/${concernId}/messages`).set(auth(counselor));
        expect(counselorView.body.messages).toHaveLength(3);

        const [studentNotes] = await pool.query("SELECT message FROM notifications WHERE user_id = ? AND concern_id = ?", [student.user.id, concernId]);
        expect(studentNotes.filter(row => /Guidance Office sent you a message/.test(row.message))).toHaveLength(1);
    });

    it("lets the student download an attachment they sent in the thread", async () => {
        const view = await request.get(`/api/concerns/${concernId}/messages`).set(auth(student));
        const file = view.body.messages[0].attachments[0];
        const download = await request.get(file.url).set(auth(student));
        expect(download.status).toBe(200);
    });

    it("rejects empty messages, internal attachments, and other students", async () => {
        const empty = await request.post(`/api/concerns/${concernId}/messages`).set(auth(student)).send({ body: "   " });
        expect(empty.status).toBe(400);

        const internalFile = await request.post(`/api/concerns/${concernId}/messages`).set(auth(counselor))
            .field("body", "Internal with file").field("internal", "true")
            .attach("files", Buffer.from("%PDF-1.4 test"), { filename: "x.pdf", contentType: "application/pdf" });
        expect(internalFile.status).toBe(400);

        const outsiderRead = await request.get(`/api/concerns/${concernId}/messages`).set(auth(otherStudent));
        expect(outsiderRead.status).toBe(403);
        const outsiderPost = await request.post(`/api/concerns/${concernId}/messages`).set(auth(otherStudent)).send({ body: "Hi" });
        expect(outsiderPost.status).toBe(403);
    });

    it("ignores the internal flag when a student sends it", async () => {
        const sent = await request.post(`/api/concerns/${concernId}/messages`).set(auth(student)).send({ body: "Not hidden", internal: true });
        expect(sent.status).toBe(201);
        expect(sent.body.message.internal).toBe(false);
    });

    it("turns messaging off once the concern is closed", async () => {
        await pool.query("UPDATE concerns SET lifecycle_stage = 'closed' WHERE id = ?", [concernId]);
        const blocked = await request.post(`/api/concerns/${concernId}/messages`).set(auth(student)).send({ body: "One more thing" });
        expect(blocked.status).toBe(409);
        const view = await request.get(`/api/concerns/${concernId}/messages`).set(auth(student));
        expect(view.body.canReply).toBe(false);
        await pool.query("UPDATE concerns SET lifecycle_stage = 'triage' WHERE id = ?", [concernId]);
    });
});

describe("Unread message badges", () => {
    let badgeConcernId;
    const unreadFor = async (user, id) => {
        const list = await request.get("/api/concerns").set(auth(user));
        expect(list.status).toBe(200);
        return list.body.find(item => item.id === id)?.unreadMessages;
    };

    beforeAll(async () => {
        const concern = await request.post("/api/concerns").set(auth(student)).send({
            title: "Badge case", description: "Unread badge test.",
            category: "mental_emotional_wellbeing", safetyResponses: SAFE_SAFETY_RESPONSES,
        });
        badgeConcernId = concern.body.id;
    });

    it("counts new student messages for the counselor until the thread is opened", async () => {
        expect(await unreadFor(counselor, badgeConcernId)).toBe(0);
        await request.post(`/api/concerns/${badgeConcernId}/messages`).set(auth(student)).send({ body: "First" });
        await request.post(`/api/concerns/${badgeConcernId}/messages`).set(auth(student)).send({ body: "Second" });
        expect(await unreadFor(counselor, badgeConcernId)).toBe(2);
        // The sender never sees their own messages as new.
        expect(await unreadFor(student, badgeConcernId)).toBe(0);

        await request.get(`/api/concerns/${badgeConcernId}/messages`).set(auth(counselor));
        expect(await unreadFor(counselor, badgeConcernId)).toBe(0);
    });

    it("counts counselor replies for the student but never internal notes", async () => {
        await request.post(`/api/concerns/${badgeConcernId}/messages`).set(auth(counselor)).send({ body: "Internal only", internal: true });
        expect(await unreadFor(student, badgeConcernId)).toBe(0);
        await request.post(`/api/concerns/${badgeConcernId}/messages`).set(auth(counselor)).send({ body: "Reply to student" });
        expect(await unreadFor(student, badgeConcernId)).toBe(1);

        await request.get(`/api/concerns/${badgeConcernId}/messages`).set(auth(student));
        expect(await unreadFor(student, badgeConcernId)).toBe(0);

        await request.post(`/api/concerns/${badgeConcernId}/messages`).set(auth(counselor)).send({ body: "Another reply" });
        expect(await unreadFor(student, badgeConcernId)).toBe(1);
    });
});

describe("Student follow-up appointment responses", () => {
    let followUpId;
    let hiddenFollowUpId;

    beforeAll(async () => {
        const shared = await request.post(`/api/concerns/${concernId}/follow-ups`).set(auth(counselor)).send({
            assignedOwnerId: counselor.user.id, dueAt: future(48), contactType: "Guidance session",
            nextAction: "Check in.", studentVisible: true, studentNote: "Please come to the Guidance Office.",
        });
        followUpId = shared.body.followUp.id;
        const hidden = await request.post(`/api/concerns/${concernId}/follow-ups`).set(auth(counselor)).send({
            assignedOwnerId: counselor.user.id, dueAt: future(72), contactType: "Adviser call", nextAction: "Internal.",
        });
        hiddenFollowUpId = hidden.body.followUp.id;
    });

    it("requires a reason when asking for another schedule", async () => {
        const missing = await request.post(`/api/concerns/${concernId}/follow-ups/${followUpId}/response`).set(auth(student))
            .send({ response: "reschedule_requested" });
        expect(missing.status).toBe(400);
        const invalid = await request.post(`/api/concerns/${concernId}/follow-ups/${followUpId}/response`).set(auth(student))
            .send({ response: "maybe" });
        expect(invalid.status).toBe(400);
    });

    it("records a reschedule request and shows it to the counselor", async () => {
        const requested = await request.post(`/api/concerns/${concernId}/follow-ups/${followUpId}/response`).set(auth(student))
            .send({ response: "reschedule_requested", note: "I have an exam that day. Tuesday afternoon works." });
        expect(requested.status).toBe(200);
        expect(requested.body.followUp.studentResponse).toBe("reschedule_requested");
        expect(requested.body.followUp).not.toHaveProperty("remainingRisk");

        const queue = await request.get("/api/follow-ups/my").set(auth(counselor));
        const item = queue.body.followUps.find(entry => entry.id === followUpId);
        expect(item.studentResponse).toBe("reschedule_requested");
        expect(item.studentResponseNote).toMatch(/Tuesday/);

        const [notes] = await pool.query("SELECT message FROM notifications WHERE user_id = ? AND message LIKE '%new schedule%'", [counselor.user.id]);
        expect(notes.length).toBeGreaterThan(0);
    });

    it("clears the student's response when the counselor sets a new time", async () => {
        const updated = await request.patch(`/api/concerns/${concernId}/follow-ups/${followUpId}`).set(auth(counselor)).send({
            assignedOwnerId: counselor.user.id, dueAt: future(96), status: "scheduled", reason: "Student requested Tuesday.",
            studentVisible: true, studentNote: "Moved to Tuesday afternoon.",
        });
        expect(updated.status).toBe(200);
        expect(updated.body.followUp.studentResponse).toBeNull();

        const confirmed = await request.post(`/api/concerns/${concernId}/follow-ups/${followUpId}/response`).set(auth(student))
            .send({ response: "confirmed" });
        expect(confirmed.status).toBe(200);
        expect(confirmed.body.followUp.studentResponse).toBe("confirmed");
    });

    it("blocks responses on hidden follow-ups, other students, and counselors", async () => {
        const hidden = await request.post(`/api/concerns/${concernId}/follow-ups/${hiddenFollowUpId}/response`).set(auth(student))
            .send({ response: "confirmed" });
        expect(hidden.status).toBe(404);
        const outsider = await request.post(`/api/concerns/${concernId}/follow-ups/${followUpId}/response`).set(auth(otherStudent))
            .send({ response: "confirmed" });
        expect(outsider.status).toBe(403);
        const asCounselor = await request.post(`/api/concerns/${concernId}/follow-ups/${followUpId}/response`).set(auth(counselor))
            .send({ response: "confirmed" });
        expect(asCounselor.status).toBe(403);
    });

    it("rejects responses once the appointment is completed", async () => {
        await request.post(`/api/concerns/${concernId}/follow-ups/${followUpId}/complete`).set(auth(counselor))
            .send({ progressOutcome: "Met.", remainingRisk: "None identified", nextAction: "Monitor." });
        const late = await request.post(`/api/concerns/${concernId}/follow-ups/${followUpId}/response`).set(auth(student))
            .send({ response: "confirmed" });
        expect(late.status).toBe(409);
    });
});
