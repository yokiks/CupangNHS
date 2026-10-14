export async function up(knex) {
    await knex.schema.createTable("concern_follow_ups", (t) => {
        t.increments("id").primary();
        t.integer("concern_id").unsigned().notNullable().references("id").inTable("concerns").onDelete("CASCADE");
        t.integer("assigned_owner_id").unsigned().nullable().references("id").inTable("users").onDelete("RESTRICT");
        t.dateTime("due_at").nullable();
        t.dateTime("completed_at").nullable();
        t.string("contact_type", 100).nullable();
        t.text("progress_outcome").nullable();
        t.text("remaining_risk").nullable();
        t.text("next_action").nullable();
        t.dateTime("next_follow_up_at").nullable();
        t.enum("status", ["scheduled", "due", "completed", "missed", "cancelled"]).notNullable().defaultTo("scheduled");
        t.boolean("legacy_requirement").notNullable().defaultTo(false);
        t.boolean("student_visible").notNullable().defaultTo(false);
        t.text("student_note").nullable();
        t.integer("created_by").unsigned().nullable().references("id").inTable("users").onDelete("SET NULL");
        t.timestamps(true, true);
        t.index(["assigned_owner_id", "status", "due_at"], "idx_followup_owner_status_due");
        t.index(["concern_id", "status"]);
    });

    await knex.schema.createTable("concern_follow_up_events", (t) => {
        t.increments("id").primary();
        t.integer("follow_up_id").unsigned().notNullable().references("id").inTable("concern_follow_ups").onDelete("CASCADE");
        t.string("event_type", 50).notNullable();
        t.string("event_key", 191).notNullable().unique();
        t.text("details").nullable();
        t.integer("actor_id").unsigned().nullable().references("id").inTable("users").onDelete("SET NULL");
        t.integer("notification_user_id").unsigned().nullable().references("id").inTable("users").onDelete("SET NULL");
        t.timestamp("notification_sent_at").nullable();
        t.timestamp("created_at").notNullable().defaultTo(knex.fn.now());
        t.index(["follow_up_id", "created_at"]);
    });

    await knex.raw(`
        INSERT INTO concern_follow_ups
            (concern_id, assigned_owner_id, due_at, contact_type, status, legacy_requirement, student_visible, created_by, created_at, updated_at)
        SELECT cr.concern_id, cr.counselor_id, NULL, 'Legacy follow-up requirement', 'scheduled', 1, 0, cr.counselor_id, NOW(), NOW()
        FROM concern_reports cr
        WHERE cr.follow_up_required = 1
          AND NOT EXISTS (SELECT 1 FROM concern_follow_ups cfu WHERE cfu.concern_id = cr.concern_id)
    `);
}

export async function down(knex) {
    await knex.schema.dropTableIfExists("concern_follow_up_events");
    await knex.schema.dropTableIfExists("concern_follow_ups");
}
