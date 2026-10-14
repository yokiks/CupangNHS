import "../config/env.js";
import mysql from "mysql2/promise";

const dbConfig = {
    host: process.env.DB_HOST || "localhost",
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "cupangnhs",
    port: Number(process.env.DB_PORT || 3306),
    timezone: "Z",
};

const keepUsernames = ["CuNHSadmin", "marcial"];

const deleteOrder = [
    "audit_events",
    "case_access",
    "concern_archive_events",
    "concern_withdrawal_requests",
    "concern_reopenings",
    "concern_closures",
    "concern_closure_reviews",
    "concern_procedures",
    "concern_special_classifications",
    "concern_assignments",
    "concern_assessments",
    "concern_interventions",
    "concern_referral_status_history",
    "concern_referrals",
    "concern_coordination",
    "concern_follow_ups",
    "urgent_alerts",
    "concern_intake_details",
    "concern_status_history",
    "concern_reports",
    "concern_attachments",
    "concern_involved_students",
    "notifications",
    "password_resets",
    "enrollment_validation_history",
    "revalidation_requests",
    "concerns",
    "student_records",
    "school_years",
];

const tableExists = async (conn, table) => {
    const [rows] = await conn.query(
        "SELECT COUNT(*) AS count FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?",
        [table]
    );
    return Number(rows[0].count) > 0;
};

const insertConcern = async (conn, values) => {
    const [result] = await conn.query(
        `INSERT INTO concerns (
            user_id, title, description, category, category_id, other_category_detail,
            status, school_year_id, lifecycle_stage, record_state, legacy_resolution_review_required,
            created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 0, NOW(), NOW())`,
        values
    );
    return result.insertId;
};

const addHistory = async (conn, concernId, counselorId, oldStatus, newStatus) => {
    await conn.query(
        `INSERT INTO concern_status_history (concern_id, changed_by, old_status, new_status, created_at)
         VALUES (?, ?, ?, ?, NOW())`,
        [concernId, counselorId, oldStatus, newStatus]
    );
};

const addNotification = async (conn, userId, concernId, message, type = "info") => {
    await conn.query(
        `INSERT INTO notifications (user_id, concern_id, message, type, read_flag, created_at)
         VALUES (?, ?, ?, ?, 0, NOW())`,
        [userId, concernId, message, type]
    );
};

const main = async () => {
    const conn = await mysql.createConnection(dbConfig);
    try {
        await conn.beginTransaction();

        const [users] = await conn.query(
            "SELECT id, username, role FROM users WHERE username IN (?, ?)",
            keepUsernames
        );
        const counselor = users.find((user) => user.username === "CuNHSadmin" && user.role === "guidance_counselor");
        const student = users.find((user) => user.username === "marcial" && user.role === "student");
        if (!counselor || !student) {
            throw new Error("Expected CuNHSadmin guidance counselor and marcial student accounts were not found.");
        }

        for (const table of deleteOrder) {
            if (await tableExists(conn, table)) await conn.query(`DELETE FROM \`${table}\``);
        }
        await conn.query("DELETE FROM users WHERE username NOT IN (?, ?)", keepUsernames);

        const [yearResult] = await conn.query(
            `INSERT INTO school_years (label, status, created_at, updated_at)
             VALUES ('2026-2027', 'active', NOW(), NOW())`
        );
        const schoolYearId = yearResult.insertId;

        await conn.query(
            `UPDATE users
             SET account_status = CASE WHEN username = 'marcial' THEN 'active' ELSE 'active' END,
                 last_validated_school_year_id = CASE WHEN username = 'marcial' THEN ? ELSE NULL END,
                 updated_at = NOW()
             WHERE username IN (?, ?)`,
            [schoolYearId, ...keepUsernames]
        );
        await conn.query(
            `INSERT INTO student_records (lrn, first_name, last_name, grade_level, section)
             SELECT lrn, first_name, last_name, 'Grade 10', 'Rizal'
             FROM users WHERE username = 'marcial'`
        );

        const [categories] = await conn.query(
            "SELECT id, `key` FROM concern_categories WHERE `key` IN ('academic', 'bullying', 'mental_emotional_wellbeing')"
        );
        const categoryId = Object.fromEntries(categories.map((row) => [row.key, row.id]));
        const [policies] = await conn.query(
            "SELECT id, `key` FROM policies_and_procedures WHERE `key` IN ('guidance_intervention', 'anti_bullying', 'mental_health_support', 'parent_guardian_coordination')"
        );
        const policyId = Object.fromEntries(policies.map((row) => [row.key, row.id]));
        const [classifications] = await conn.query(
            "SELECT id, `key` FROM special_classifications WHERE `key` IN ('bullying', 'mental_health')"
        );
        const classificationId = Object.fromEntries(classifications.map((row) => [row.key, row.id]));

        const academicId = await insertConcern(conn, [
            student.id,
            "Difficulty keeping up with Mathematics",
            "I am having difficulty understanding quadratic equations and need help before the next assessment.",
            "academic",
            categoryId.academic,
            null,
            "in_review",
            schoolYearId,
            "active_intervention",
        ]);
        await addHistory(conn, academicId, counselor.id, null, "pending");
        await addHistory(conn, academicId, counselor.id, "pending", "read");
        await addHistory(conn, academicId, counselor.id, "read", "in_review");
        await conn.query(
            `INSERT INTO concern_reports (concern_id, counselor_id, admin_notes, findings, recommendations, closing_remarks, follow_up_required, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 1, NOW(), NOW())`,
            [academicId, counselor.id, "Example counselor review for demonstration.", "Marcial identified a specific learning gap and requested support.", "Arrange two mathematics tutoring sessions and check progress after two weeks.", "Keep the case in follow-up until the next progress check. "]
        );
        await conn.query(
            `INSERT INTO concern_intake_details
             (concern_id, immediate_danger_response, self_harm_response, violence_threat_response, suspected_abuse_response, urgent_help_response, other_urgent_safety_response, immediate_action_required, additional_information, created_at, updated_at)
             VALUES (?, 'no', 'no', 'no', 'no', 'no', 'no', 0, ?, NOW(), NOW())`,
            [academicId, "Student requests academic support and reports no immediate safety concern."]
        );
        await conn.query(
            `INSERT INTO concern_assessments
             (concern_id, assessor_id, severity, severity_rationale, immediate_safety_review_completed, assessment_summary, confidentiality_level, response_due_at, assessed_at, created_at, updated_at)
             VALUES (?, ?, 'moderate', ?, 1, ?, 'standard', DATE_ADD(NOW(), INTERVAL 14 DAY), NOW(), NOW(), NOW())`,
            [academicId, counselor.id, "A targeted academic intervention is appropriate; no urgent safety indicators were identified.", "Moderate support need with a defined tutoring and follow-up plan."]
        );
        await conn.query(
            `INSERT INTO concern_assignments (concern_id, assigned_user_id, assigned_role, assigned_by, reason, assigned_at, created_at, updated_at)
             VALUES (?, ?, 'guidance_counselor', ?, 'Assigned for demonstration tutoring coordination.', NOW(), NOW(), NOW())`,
            [academicId, counselor.id, counselor.id]
        );
        await conn.query(
            `INSERT INTO concern_interventions
             (concern_id, intervention_type, plan, responsible_user_id, target_outcome, safeguards, started_at, status, created_by, created_at, updated_at)
             VALUES (?, 'Academic tutoring', 'Two mathematics tutoring sessions followed by a progress check.', ?, 'Improved understanding of quadratic equations.', 'Use supportive, student-centered tutoring and review progress privately.', NOW(), 'in_progress', ?, NOW(), NOW())`,
            [academicId, counselor.id, counselor.id]
        );
        await conn.query(
            `INSERT INTO concern_follow_ups
             (concern_id, assigned_owner_id, due_at, contact_type, next_action, status, student_visible, student_note, created_by, created_at, updated_at)
             VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 14 DAY), 'check-in', 'Review tutoring progress with Marcial.', 'scheduled', 1, 'A guidance check-in is scheduled to review your progress.', ?, NOW(), NOW())`,
            [academicId, counselor.id, counselor.id]
        );
        await conn.query(
            `INSERT INTO concern_procedures (concern_id, policy_or_procedure_id, source, decision, decision_reason, decided_by, decided_at, created_at, updated_at)
             VALUES (?, ?, 'category_suggestion', 'confirmed', 'Guidance support is appropriate for this academic concern.', ?, NOW(), NOW(), NOW())`,
            [academicId, policyId.guidance_intervention, counselor.id]
        );

        const bullyingId = await insertConcern(conn, [
            student.id,
            "Repeated teasing in the hallway",
            "Some students have repeatedly made hurtful comments during break time. I would like help making school feel safe.",
            "bullying",
            categoryId.bullying,
            null,
            "read",
            schoolYearId,
            "triage",
        ]);
        await addHistory(conn, bullyingId, counselor.id, null, "pending");
        await addHistory(conn, bullyingId, counselor.id, "pending", "read");
        await conn.query(
            `INSERT INTO concern_intake_details
             (concern_id, incident_occurred_at, incident_location, immediate_danger_response, self_harm_response, violence_threat_response, suspected_abuse_response, urgent_help_response, other_urgent_safety_response, immediate_action_required, additional_information, created_at, updated_at)
             VALUES (?, NOW(), 'Main hallway', 'no', 'no', 'no', 'no', 'no', 'no', 0, ?, NOW(), NOW())`,
            [bullyingId, "Student reports repeated teasing and requests a confidential review."]
        );
        await conn.query(
            `INSERT INTO concern_special_classifications (concern_id, classification_id, classified_by, classification_reason, active, classified_at, created_at, updated_at)
             VALUES (?, ?, ?, 'Example bullying classification for CPC/protection workflow demonstration.', 1, NOW(), NOW(), NOW())`,
            [bullyingId, classificationId.bullying, counselor.id]
        );
        await conn.query(
            `INSERT INTO concern_procedures (concern_id, policy_or_procedure_id, source, decision, decision_reason, decided_by, decided_at, created_at, updated_at)
             VALUES (?, ?, 'category_suggestion', 'suggested', 'Review under the anti-bullying procedure.', ?, NOW(), NOW(), NOW())`,
            [bullyingId, policyId.anti_bullying, counselor.id]
        );

        const wellbeingId = await insertConcern(conn, [
            student.id,
            "Feeling stressed about school workload",
            "I have been feeling stressed and would like to talk to the guidance office about coping strategies.",
            "mental_emotional_wellbeing",
            categoryId.mental_emotional_wellbeing,
            null,
            "pending",
            schoolYearId,
            "submitted",
        ]);
        await addHistory(conn, wellbeingId, counselor.id, null, "pending");
        await conn.query(
            `INSERT INTO concern_intake_details
             (concern_id, immediate_danger_response, self_harm_response, violence_threat_response, suspected_abuse_response, urgent_help_response, other_urgent_safety_response, immediate_action_required, additional_information, created_at, updated_at)
             VALUES (?, 'no', 'unsure', 'no', 'no', 'no', 'no', 0, ?, NOW(), NOW())`,
            [wellbeingId, "Student requests a supportive conversation and has not reported immediate danger."]
        );
        await conn.query(
            `INSERT INTO concern_special_classifications (concern_id, classification_id, classified_by, classification_reason, active, classified_at, created_at, updated_at)
             VALUES (?, ?, ?, 'Example mental-health support classification for authorized assessment.', 1, NOW(), NOW(), NOW())`,
            [wellbeingId, classificationId.mental_health, counselor.id]
        );
        await conn.query(
            `INSERT INTO concern_procedures (concern_id, policy_or_procedure_id, source, decision, decision_reason, decided_by, decided_at, created_at, updated_at)
             VALUES (?, ?, 'category_suggestion', 'suggested', 'Well-being support may be appropriate after assessment.', ?, NOW(), NOW(), NOW())`,
            [wellbeingId, policyId.mental_health_support, counselor.id]
        );

        await addNotification(conn, counselor.id, academicId, "A demonstration academic concern is ready for authorized review.");
        await addNotification(conn, counselor.id, bullyingId, "A demonstration concern is ready for authorized review.");
        await addNotification(conn, counselor.id, wellbeingId, "A demonstration concern is ready for authorized review.");
        await addNotification(conn, student.id, academicId, "Your concern has been reviewed and a guidance follow-up is scheduled.", "status_update");
        await addNotification(conn, student.id, bullyingId, "Your concern has been read by the guidance counselor.", "status_update");
        await addNotification(conn, student.id, wellbeingId, "Your concern was submitted successfully and is awaiting review.", "status_update");

        await conn.commit();
        console.log(JSON.stringify({
            status: "passed",
            schoolYear: "2026-2027",
            preservedAccounts: keepUsernames,
            concernsCreated: [academicId, bullyingId, wellbeingId],
            removedOtherUsers: true,
        }, null, 2));
    } catch (error) {
        await conn.rollback();
        throw error;
    } finally {
        await conn.end();
    }
};

main().catch((error) => {
    console.error("Demo data reset failed:", error.message);
    process.exitCode = 1;
});
