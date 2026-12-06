// Adds the student <-> Guidance Office conversation on each concern and lets
// students confirm or ask to reschedule a shared follow-up appointment.
// Each step checks for existing schema because MySQL commits DDL immediately,
// so an interrupted run must be safe to resume.

export async function up(knex) {
    if (!(await knex.schema.hasTable("concern_messages"))) {
        await knex.schema.createTable("concern_messages", (t) => {
            t.increments("id").primary();
            t.integer("concern_id").unsigned().notNullable().references("id").inTable("concerns").onDelete("CASCADE");
            t.integer("sender_id").unsigned().nullable().references("id").inTable("users").onDelete("SET NULL");
            t.string("sender_role", 50).notNullable();
            t.text("body").notNullable();
            // Internal notes are visible to the Guidance Office only.
            t.boolean("is_internal").notNullable().defaultTo(false);
            t.timestamp("created_at").notNullable().defaultTo(knex.fn.now());
            t.index(["concern_id", "created_at"]);
        });
    }

    if (!(await knex.schema.hasColumn("concern_attachments", "message_id"))) {
        await knex.schema.alterTable("concern_attachments", (t) => {
            t.integer("message_id").unsigned().nullable().references("id").inTable("concern_messages").onDelete("SET NULL");
        });
    }

    if (!(await knex.schema.hasColumn("concern_follow_ups", "student_response"))) {
        await knex.schema.alterTable("concern_follow_ups", (t) => {
            t.enum("student_response", ["confirmed", "reschedule_requested"]).nullable();
            t.text("student_response_note").nullable();
            t.dateTime("student_responded_at").nullable();
        });
    }
}

export async function down(knex) {
    if (await knex.schema.hasColumn("concern_follow_ups", "student_response")) {
        await knex.schema.alterTable("concern_follow_ups", (t) => {
            t.dropColumn("student_response");
            t.dropColumn("student_response_note");
            t.dropColumn("student_responded_at");
        });
    }
    if (await knex.schema.hasColumn("concern_attachments", "message_id")) {
        await knex.schema.alterTable("concern_attachments", (t) => {
            t.dropForeign(["message_id"]);
            t.dropColumn("message_id");
        });
    }
    await knex.schema.dropTableIfExists("concern_messages");
}
