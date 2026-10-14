import { describe, it, expect, beforeAll, afterAll } from "vitest";
import supertest from "supertest";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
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
let student;
let otherStudent;
let counselor;
let concernId;
let attachmentConcernId;
let attachmentId;
let attachmentStoredName;

beforeAll(async () => {
    pool = getPool();
    await cleanAllTables(pool);
    student = await createTestStudent(pool);
    otherStudent = await createTestStudent(pool);
    counselor = await createTestCounselor(pool);

    const res = await request
        .post("/api/concerns")
        .set("Authorization", `Bearer ${student.token}`)
        .send({
            title: "Report Test Concern",
            description: "This concern is for testing reports",
            category: "behavioral",
            involvedStudentIds: [otherStudent.user.id],
            safetyResponses: SAFE_SAFETY_RESPONSES,
        });
    concernId = res.body.id;

    const attachmentRes = await request
        .post("/api/concerns")
        .set("Authorization", `Bearer ${student.token}`)
        .field("title", "Protected Attachment Concern")
        .field("description", "Contains protected evidence")
        .field("category", "safety")
        .field("safetyResponses", SAFE_SAFETY_RESPONSES_JSON)
        .attach("files", Buffer.from("%PDF-1.4\nTest evidence"), {
            filename: "evidence.pdf",
            contentType: "application/pdf",
        });
    attachmentConcernId = attachmentRes.body.id;
    const [attachmentRows] = await pool.query(
        "SELECT id, stored_name FROM concern_attachments WHERE concern_id = ? LIMIT 1",
        [attachmentConcernId]
    );
    attachmentId = attachmentRows[0].id;
    attachmentStoredName = attachmentRows[0].stored_name;

    await request
        .patch(`/api/concerns/${concernId}`)
        .set("Authorization", `Bearer ${counselor.token}`)
        .send({ status: "read" });

    await request
        .patch(`/api/concerns/${concernId}`)
        .set("Authorization", `Bearer ${counselor.token}`)
        .send({ status: "in_review" });
});

afterAll(async () => {
    await cleanAllTables(pool);
    await destroyPool();
    if (attachmentStoredName) {
        const testDirectory = path.dirname(fileURLToPath(import.meta.url));
        const attachmentPath = path.resolve(testDirectory, "..", "..", "uploads", path.basename(attachmentStoredName));
        if (fs.existsSync(attachmentPath)) fs.unlinkSync(attachmentPath);
    }
});

describe("PUT /api/concerns/:id/report", () => {
    it("should reject non-counselor access", async () => {
        const res = await request
            .put(`/api/concerns/${concernId}/report`)
            .set("Authorization", `Bearer ${student.token}`)
            .send({ adminNotes: "test" });
        expect(res.status).toBe(403);
    });

    it("should save a new report", async () => {
        const res = await request
            .put(`/api/concerns/${concernId}/report`)
            .set("Authorization", `Bearer ${counselor.token}`)
            .send({
                adminNotes: "Student seems stressed about behavior issues.",
                findings: "Peer conflict identified during interview.",
                recommendations: "Schedule follow-up counseling session.",
                closingRemarks: "Will monitor progress over next 2 weeks.",
                followUpRequired: true,
            });
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({
            concernId: concernId,
            adminNotes: "Student seems stressed about behavior issues.",
            findings: "Peer conflict identified during interview.",
            recommendations: "Schedule follow-up counseling session.",
            closingRemarks: "Will monitor progress over next 2 weeks.",
            followUpRequired: true,
        });
    });

    it("should update an existing report", async () => {
        const res = await request
            .put(`/api/concerns/${concernId}/report`)
            .set("Authorization", `Bearer ${counselor.token}`)
            .send({
                adminNotes: "Updated notes after second session.",
                findings: "Peer conflict identified during interview.",
                recommendations: "Continue weekly counseling.",
                closingRemarks: "Good progress observed.",
                followUpRequired: false,
            });
        expect(res.status).toBe(200);
        expect(res.body.adminNotes).toBe("Updated notes after second session.");
        expect(res.body.followUpRequired).toBe(false);
    });

    it("should return 404 for non-existent concern", async () => {
        const res = await request
            .put("/api/concerns/99999/report")
            .set("Authorization", `Bearer ${counselor.token}`)
            .send({ adminNotes: "test" });
        expect(res.status).toBe(404);
    });
});

describe("GET /api/concerns/:id/report", () => {
    it("should return full report data with status history", async () => {
        const res = await request
            .get(`/api/concerns/${concernId}/report`)
            .set("Authorization", `Bearer ${counselor.token}`);
        expect(res.status).toBe(200);

        expect(res.body.concern).toBeDefined();
        expect(res.body.concern.id).toBe(concernId);
        expect(res.body.concern.title).toBe("Report Test Concern");

        expect(res.body.student).toBeDefined();
        expect(res.body.student.firstName).toBe("Test");

        expect(res.body.report).toBeDefined();
        expect(res.body.report.adminNotes).toBe("Updated notes after second session.");
        expect(res.body.report.followUpRequired).toBe(false);

        expect(Array.isArray(res.body.statusHistory)).toBe(true);
        expect(res.body.statusHistory.length).toBeGreaterThanOrEqual(3);

        const statuses = res.body.statusHistory.map((h) => h.newStatus);
        expect(statuses).toContain("pending");
        expect(statuses).toContain("read");
        expect(statuses).toContain("in_review");

        expect(Array.isArray(res.body.files)).toBe(true);
    });

    it("should return null report for concern without saved report", async () => {
        const createRes = await request
            .post("/api/concerns")
            .set("Authorization", `Bearer ${student.token}`)
            .send({
                title: "No Report Concern",
                description: "No report saved for this one",
                category: "academic",
                safetyResponses: SAFE_SAFETY_RESPONSES,
            });
        const newId = createRes.body.id;

        const res = await request
            .get(`/api/concerns/${newId}/report`)
            .set("Authorization", `Bearer ${counselor.token}`);
        expect(res.status).toBe(200);
        expect(res.body.report).toBeNull();
    });

    it("student should also be able to view report data", async () => {
        const res = await request
            .get(`/api/concerns/${concernId}/report`)
            .set("Authorization", `Bearer ${student.token}`);
        expect(res.status).toBe(200);
        expect(res.body.concern).toBeDefined();
        expect(res.body.report.adminNotes).toBeUndefined();
        expect(res.body.report.findings).toBeUndefined();
        expect(res.body.report.recommendations).toBeDefined();
        expect(res.body.involvedStudents).toBeUndefined();
        expect(res.body.statusHistory.every((entry) => entry.changedBy === undefined)).toBe(true);
    });

    it("student cannot retrieve another student's concern by ID", async () => {
        const res = await request
            .get(`/api/concerns/${concernId}/report`)
            .set("Authorization", `Bearer ${otherStudent.token}`);
        expect(res.status).toBe(403);
    });

    it("should return 404 for non-existent concern", async () => {
        const res = await request
            .get("/api/concerns/99999/report")
            .set("Authorization", `Bearer ${counselor.token}`);
        expect(res.status).toBe(404);
    });
});

describe("Concern attachment security", () => {
    it("rejects unauthenticated attachment downloads", async () => {
        const res = await request.get(`/api/concerns/${attachmentConcernId}/attachments/${attachmentId}`);
        expect(res.status).toBe(401);
    });

    it("does not expose concern evidence through the public uploads path", async () => {
        const res = await request.get(`/uploads/${attachmentStoredName}`);
        expect(res.status).toBe(404);
    });

    it("rejects attachment downloads by another student", async () => {
        const res = await request
            .get(`/api/concerns/${attachmentConcernId}/attachments/${attachmentId}`)
            .set("Authorization", `Bearer ${otherStudent.token}`);
        expect(res.status).toBe(403);
    });

    it("allows an authorized counselor to download an attachment", async () => {
        const res = await request
            .get(`/api/concerns/${attachmentConcernId}/attachments/${attachmentId}`)
            .set("Authorization", `Bearer ${counselor.token}`);
        expect(res.status).toBe(200);
        expect(res.headers["content-disposition"]).toMatch(/attachment/i);
        expect(res.headers["x-content-type-options"]).toBe("nosniff");
    });

    it("rejects invalid attachment extensions and MIME types", async () => {
        const res = await request
            .post("/api/concerns")
            .set("Authorization", `Bearer ${student.token}`)
            .field("title", "Invalid Attachment")
            .field("description", "Must be rejected")
            .attach("files", Buffer.from("not allowed"), {
                filename: "payload.exe",
                contentType: "application/octet-stream",
            });
        expect(res.status).toBe(400);
    });
});
