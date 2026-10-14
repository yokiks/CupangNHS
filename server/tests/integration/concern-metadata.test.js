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

beforeAll(async () => {
    pool = getPool();
    await cleanAllTables(pool);
    student = await createTestStudent(pool);
    counselor = await createTestCounselor(pool);
});

afterAll(async () => {
    await cleanAllTables(pool);
    await destroyPool();
});

describe("concern metadata", () => {
    it("returns all 14 active categories in seven groups", async () => {
        const res = await request
            .get("/api/concern-metadata/categories")
            .set("Authorization", `Bearer ${student.token}`);

        expect(res.status).toBe(200);
        expect(res.body.categories).toHaveLength(14);
        expect(res.body.groups).toHaveLength(7);
        expect(new Set(res.body.categories.map((category) => category.groupKey)).size).toBe(7);
        expect(res.body.categories.every((category) => category.active)).toBe(true);
        expect(res.body.categories.some((category) => category.key === "bullying")).toBe(true);
        expect(res.body.categories.some((category) => category.key === "child_protection")).toBe(true);
        expect(res.body.categories.some((category) => category.key === "mental_emotional_wellbeing")).toBe(true);
        expect(res.body.globalPolicyReferences.some((policy) => policy.key === "ra_10173")).toBe(true);
    });

    it("exposes legacy general separately and never as an active submission category", async () => {
        const [[legacyCategory]] = await pool.query(
            "SELECT id FROM concern_categories WHERE `key` = 'general_legacy' LIMIT 1"
        );
        const [insertResult] = await pool.query(
            `INSERT INTO concerns (user_id, title, description, category, category_id, status)
             VALUES (?, 'Historical general concern', 'Preserved historical record', 'general', ?, 'pending')`,
            [student.user.id, legacyCategory.id]
        );

        const res = await request
            .get("/api/concern-metadata/categories")
            .set("Authorization", `Bearer ${counselor.token}`);

        expect(res.body.categories.some((category) => category.key === "general_legacy")).toBe(false);
        expect(res.body.legacyCategories).toContainEqual(expect.objectContaining({
            key: "general_legacy",
            active: false,
        }));
        expect(res.body.legacyCategoryReport).toContainEqual(expect.objectContaining({
            key: "general_legacy",
            concernCount: 1,
        }));

        const concernList = await request
            .get("/api/concerns?category=general_legacy")
            .set("Authorization", `Bearer ${student.token}`);
        expect(concernList.status).toBe(200);
        expect(concernList.body).toContainEqual(expect.objectContaining({
            id: insertResult.insertId,
            category: "general_legacy",
            categoryLabel: "General (legacy)",
        }));
    });

    it("supports many-to-many category procedure mappings", async () => {
        const bullying = await request
            .get("/api/concern-metadata/categories/bullying/procedures")
            .set("Authorization", `Bearer ${counselor.token}`);
        const safety = await request
            .get("/api/concern-metadata/categories/safety/procedures")
            .set("Authorization", `Bearer ${counselor.token}`);

        expect(bullying.status).toBe(200);
        expect(bullying.body.policiesAndProcedures.length).toBeGreaterThan(1);
        expect(bullying.body.policiesAndProcedures).toContainEqual(expect.objectContaining({ key: "anti_bullying" }));
        expect(safety.body.policiesAndProcedures).toContainEqual(expect.objectContaining({ key: "safety_response" }));

        const [sharedRows] = await pool.query(
            `SELECT pp.\`key\`, COUNT(DISTINCT cpm.category_id) AS category_count
             FROM category_policy_mappings cpm
             JOIN policies_and_procedures pp ON pp.id = cpm.policy_or_procedure_id
             GROUP BY pp.id, pp.\`key\`
             HAVING COUNT(DISTINCT cpm.category_id) > 1`
        );
        expect(sharedRows.length).toBeGreaterThan(0);

        const studentView = await request
            .get("/api/concern-metadata/categories/bullying/procedures")
            .set("Authorization", `Bearer ${student.token}`);
        expect(studentView.body.policiesAndProcedures.every((item) => item.internalDescription === undefined)).toBe(true);
    });

    it("restricts special-classification mappings to counselors", async () => {
        const studentRes = await request
            .get("/api/concern-metadata/special-classifications")
            .set("Authorization", `Bearer ${student.token}`);
        expect(studentRes.status).toBe(403);

        const counselorRes = await request
            .get("/api/concern-metadata/special-classifications")
            .set("Authorization", `Bearer ${counselor.token}`);
        expect(counselorRes.status).toBe(200);
        expect(counselorRes.body.classifications).toHaveLength(7);
        expect(counselorRes.body.classifications.every((item) => item.policiesAndProcedures.length > 0)).toBe(true);
    });

    it("rejects the inactive legacy category for new submissions", async () => {
        const res = await request
            .post("/api/concerns")
            .set("Authorization", `Bearer ${student.token}`)
            .send({
                title: "Legacy category attempt",
                description: "Should not create a new legacy record",
                category: "general_legacy",
                safetyResponses: SAFE_SAFETY_RESPONSES,
            });
        expect(res.status).toBe(400);
    });
});
