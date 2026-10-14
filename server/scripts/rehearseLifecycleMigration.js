import "../config/env.js";
import mysql from "mysql2/promise";
import knexFactory from "knex";
import path from "path";
import { fileURLToPath } from "url";
import { readdir } from "fs/promises";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDirectory = path.resolve(__dirname, "..", "migrations");
const suffix = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;
const baseDatabase = String(process.env.DB_NAME || "cupangnhs_test").replace(/[^a-zA-Z0-9_]/g, "_");
const rehearsalDatabase = `${baseDatabase}_sprint10_${suffix}`;

if (!/^[a-zA-Z0-9_]+$/.test(rehearsalDatabase) || !rehearsalDatabase.includes("_sprint10_")) {
    throw new Error("Unsafe migration-rehearsal database name.");
}

const connection = {
    host: process.env.DB_HOST || "localhost",
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    port: Number(process.env.DB_PORT) || 3306,
    timezone: "Z",
};

const assert = (condition, message) => {
    if (!condition) throw new Error(`Migration rehearsal failed: ${message}`);
};

const countRows = async (db, tables) => Object.fromEntries(await Promise.all(tables.map(async table => {
    const row = await db(table).count({ count: "*" }).first();
    return [table, Number(row.count)];
})));

let admin;
let db;
try {
    admin = await mysql.createConnection(connection);
    await admin.query(`CREATE DATABASE \`${rehearsalDatabase}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    db = knexFactory({ client: "mysql2", connection: { ...connection, database: rehearsalDatabase }, migrations: { directory: migrationsDirectory, tableName: "knex_migrations" }, pool: { min: 0, max: 4 } });

    const migrationFiles = (await readdir(migrationsDirectory)).filter(name => name.endsWith(".js")).sort();
    for (const name of migrationFiles.filter(name => name <= "024_add_school_year_to_concerns.js")) {
        await db.migrate.up({ name });
    }

    const [studentId] = await db("users").insert({
        first_name: "Synthetic", last_name: "Student", username: `legacy_student_${suffix}`,
        password_hash: "synthetic-not-a-real-password", role: "student", lrn: `9${suffix.slice(-11)}`,
        email: "synthetic.student@example.invalid", account_status: "active",
    });
    const [involvedStudentId] = await db("users").insert({
        first_name: "Synthetic", last_name: "Witness", username: `legacy_witness_${suffix}`,
        password_hash: "synthetic-not-a-real-password", role: "student", lrn: `8${suffix.slice(-11)}`,
        email: "synthetic.witness@example.invalid", account_status: "active",
    });
    const [counselorId] = await db("users").insert({
        first_name: "Synthetic", last_name: "Counselor", username: `legacy_counselor_${suffix}`,
        password_hash: "synthetic-not-a-real-password", role: "guidance_counselor",
        email: "synthetic.counselor@example.invalid", account_status: "active",
    });
    const [schoolYearId] = await db("school_years").insert({ label: "2098-2099", status: "active" });

    const concernFixtures = [
        { title: "Legacy general review", description: "Synthetic legacy general concern.", category: "general", status: "pending" },
        { title: "Legacy resolved review", description: "Synthetic resolved concern.", category: "academic", status: "resolved" },
        { title: "Legacy archived review", description: "Synthetic deleted concern.", category: "safety", status: "deleted" },
    ];
    const concernIds = [];
    for (const fixture of concernFixtures) {
        const [id] = await db("concerns").insert({ ...fixture, user_id: studentId, school_year_id: schoolYearId });
        concernIds.push(id);
        await db("concern_status_history").insert({ concern_id: id, changed_by: counselorId, old_status: null, new_status: fixture.status });
        await db("notifications").insert({ user_id: studentId, concern_id: id, message: "Synthetic legacy notification.", type: "info" });
    }
    await db("concern_reports").insert({ concern_id: concernIds[1], counselor_id: counselorId, admin_notes: "Synthetic legacy internal note.", findings: "Synthetic finding.", recommendations: "Synthetic recommendation.", closing_remarks: "Synthetic closing remark.", follow_up_required: true });
    await db("concern_involved_students").insert({ concern_id: concernIds[0], user_id: involvedStudentId });
    await db("concern_attachments").insert({ concern_id: concernIds[0], original_name: "synthetic.pdf", stored_name: "synthetic-rehearsal.pdf", mime_type: "application/pdf", size: 128 });

    const preservedTables = ["users", "concerns", "concern_reports", "concern_status_history", "notifications", "concern_attachments", "concern_involved_students", "school_years"];
    const before = await countRows(db, preservedTables);

    await db.migrate.latest();
    const after = await countRows(db, preservedTables);
    assert(JSON.stringify(before) === JSON.stringify(after), "preserved row counts changed during forward migration");

    const general = await db("concerns as c").join("concern_categories as cc", "cc.id", "c.category_id").where("c.id", concernIds[0]).select("cc.key").first();
    assert(general?.key === "general_legacy", "legacy general category was not mapped to general_legacy");
    const resolved = await db("concerns").where("id", concernIds[1]).select("lifecycle_stage", "legacy_resolution_review_required").first();
    assert(resolved?.lifecycle_stage === "closed" && Boolean(resolved.legacy_resolution_review_required), "legacy resolved case was not marked for closure review");
    const archived = await db("concerns").where("id", concernIds[2]).select("record_state").first();
    assert(archived?.record_state === "archived", "legacy deleted case was not mapped to records archive");
    const followUp = await db("concern_follow_ups").where({ concern_id: concernIds[1], legacy_requirement: 1 }).first();
    assert(Boolean(followUp), "legacy follow-up requirement was not preserved");

    const orphanChecks = {
        reports: await db("concern_reports as r").leftJoin("concerns as c", "c.id", "r.concern_id").whereNull("c.id").count({ count: "r.id" }).first(),
        history: await db("concern_status_history as h").leftJoin("concerns as c", "c.id", "h.concern_id").whereNull("c.id").count({ count: "h.id" }).first(),
        notifications: await db("notifications as n").leftJoin("users as u", "u.id", "n.user_id").whereNull("u.id").count({ count: "n.id" }).first(),
        attachments: await db("concern_attachments as a").leftJoin("concerns as c", "c.id", "a.concern_id").whereNull("c.id").count({ count: "a.id" }).first(),
        involved: await db("concern_involved_students as i").leftJoin("concerns as c", "c.id", "i.concern_id").whereNull("c.id").count({ count: "i.id" }).first(),
        schoolYears: await db("concerns as c").leftJoin("school_years as sy", "sy.id", "c.school_year_id").whereNotNull("c.school_year_id").whereNull("sy.id").count({ count: "c.id" }).first(),
    };
    assert(Object.values(orphanChecks).every(row => Number(row.count) === 0), "orphaned relationships were detected");

    const legacyGeneralReviewList = await db("concerns as c").join("concern_categories as cc", "cc.id", "c.category_id").where("cc.key", "general_legacy").select("c.id", "c.status", "c.lifecycle_stage");
    assert(legacyGeneralReviewList.length === 1, "legacy general review list is incomplete");

    await db.migrate.rollback(undefined, false);
    const afterRollback = await countRows(db, preservedTables);
    assert(JSON.stringify(before) === JSON.stringify(afterRollback), "preserved row counts changed during supported rollback");
    assert(!(await db.schema.hasColumn("concerns", "category_id")), "new category linkage remained after rollback");

    await db.migrate.latest();
    const afterRemigrate = await countRows(db, preservedTables);
    assert(JSON.stringify(before) === JSON.stringify(afterRemigrate), "preserved row counts changed after forward re-application");

    console.log(JSON.stringify({
        status: "passed", database: rehearsalDatabase, syntheticOnly: true,
        migrationsApplied: migrationFiles.length, preservedRowCounts: afterRemigrate,
        orphanCounts: Object.fromEntries(Object.entries(orphanChecks).map(([key, row]) => [key, Number(row.count)])),
        legacyGeneralReviewCount: legacyGeneralReviewList.length,
        rollbackAndRemigrate: "passed",
    }, null, 2));
} finally {
    if (db) await db.destroy();
    if (admin) {
        await admin.query(`DROP DATABASE IF EXISTS \`${rehearsalDatabase}\``);
        await admin.end();
    }
}
