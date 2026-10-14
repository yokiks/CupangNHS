export async function up(knex) {
    const hasStudentDecisionNote = await knex.schema.hasColumn(
        "concern_withdrawal_requests",
        "student_decision_note"
    );
    const hasContinuingSchoolAction = await knex.schema.hasColumn(
        "concern_withdrawal_requests",
        "continuing_school_action"
    );

    if (!hasStudentDecisionNote || !hasContinuingSchoolAction) {
        await knex.schema.alterTable("concern_withdrawal_requests", (table) => {
            if (!hasStudentDecisionNote) table.text("student_decision_note").nullable();
            if (!hasContinuingSchoolAction) table.text("continuing_school_action").nullable();
        });
    }
}

export async function down(knex) {
    const hasStudentDecisionNote = await knex.schema.hasColumn(
        "concern_withdrawal_requests",
        "student_decision_note"
    );
    const hasContinuingSchoolAction = await knex.schema.hasColumn(
        "concern_withdrawal_requests",
        "continuing_school_action"
    );

    if (hasStudentDecisionNote || hasContinuingSchoolAction) {
        await knex.schema.alterTable("concern_withdrawal_requests", (table) => {
            if (hasStudentDecisionNote) table.dropColumn("student_decision_note");
            if (hasContinuingSchoolAction) table.dropColumn("continuing_school_action");
        });
    }
}
