const LIFECYCLE = "ENUM('submitted','triage','assessed','active_intervention','referred','follow_up','closure_review','closed','withdrawn')";

export async function up(knex) {
    await knex.raw(`ALTER TABLE concerns MODIFY lifecycle_stage ${LIFECYCLE} NOT NULL DEFAULT 'submitted'`);
    await knex.schema.alterTable("concerns", (t) => {
        t.enum("record_state", ["active", "archived"]).notNullable().defaultTo("active");
        t.dateTime("archived_at").nullable();
        t.integer("archived_by").unsigned().nullable().references("id").inTable("users").onDelete("SET NULL");
        t.text("archive_reason").nullable();
        t.boolean("legacy_resolution_review_required").notNullable().defaultTo(false);
        t.index(["record_state", "lifecycle_stage"], "idx_concern_record_lifecycle");
    });

    await knex.raw(`UPDATE concerns SET legacy_resolution_review_required = 1 WHERE status = 'resolved'`);
    await knex.raw(`UPDATE concerns SET record_state = 'archived', archived_at = COALESCE(updated_at, created_at), archive_reason = 'Legacy deleted-status archive migrated for review' WHERE status = 'deleted'`);

    await knex.schema.createTable("concern_closure_reviews", (t) => {
        t.increments("id").primary();
        t.integer("concern_id").unsigned().notNullable().references("id").inTable("concerns").onDelete("CASCADE");
        t.boolean("eligible").notNullable();
        t.text("checklist_snapshot").notNullable();
        t.integer("reviewed_by").unsigned().notNullable().references("id").inTable("users").onDelete("RESTRICT");
        t.timestamp("reviewed_at").notNullable().defaultTo(knex.fn.now());
        t.index(["concern_id", "reviewed_at"]);
    });

    await knex.schema.createTable("concern_closures", (t) => {
        t.increments("id").primary();
        t.integer("concern_id").unsigned().notNullable().references("id").inTable("concerns").onDelete("CASCADE");
        t.text("closure_reason").notNullable();
        t.text("case_outcome").notNullable();
        t.text("intervention_disposition").notNullable();
        t.text("referral_disposition").notNullable();
        t.text("follow_up_disposition").notNullable();
        t.text("residual_risk").notNullable();
        t.text("student_safe_summary").notNullable();
        t.integer("closed_by").unsigned().notNullable().references("id").inTable("users").onDelete("RESTRICT");
        t.timestamp("closed_at").notNullable().defaultTo(knex.fn.now());
        t.timestamps(true, true);
        t.index(["concern_id", "closed_at"]);
    });

    await knex.schema.createTable("concern_reopenings", (t) => {
        t.increments("id").primary();
        t.integer("concern_id").unsigned().notNullable().references("id").inTable("concerns").onDelete("CASCADE");
        t.text("reason").notNullable();
        t.string("from_stage", 50).notNullable();
        t.string("target_stage", 50).notNullable();
        t.integer("reopened_by").unsigned().notNullable().references("id").inTable("users").onDelete("RESTRICT");
        t.timestamp("reopened_at").notNullable().defaultTo(knex.fn.now());
        t.index(["concern_id", "reopened_at"]);
    });

    await knex.schema.createTable("concern_withdrawal_requests", (t) => {
        t.increments("id").primary();
        t.integer("concern_id").unsigned().notNullable().references("id").inTable("concerns").onDelete("CASCADE");
        t.integer("requested_by").unsigned().notNullable().references("id").inTable("users").onDelete("RESTRICT");
        t.text("reason").notNullable();
        t.enum("decision", ["pending", "approved", "rejected"]).notNullable().defaultTo("pending");
        t.integer("decided_by").unsigned().nullable().references("id").inTable("users").onDelete("SET NULL");
        t.dateTime("decided_at").nullable();
        t.text("decision_note").nullable();
        t.text("student_decision_note").nullable();
        t.text("continuing_school_action").nullable();
        t.timestamp("requested_at").notNullable().defaultTo(knex.fn.now());
        t.timestamps(true, true);
        t.index(["concern_id", "decision"]);
    });

    await knex.schema.createTable("concern_archive_events", (t) => {
        t.increments("id").primary();
        t.integer("concern_id").unsigned().notNullable().references("id").inTable("concerns").onDelete("CASCADE");
        t.enum("action", ["archived", "unarchived"]).notNullable();
        t.text("reason").notNullable();
        t.integer("acted_by").unsigned().notNullable().references("id").inTable("users").onDelete("RESTRICT");
        t.timestamp("acted_at").notNullable().defaultTo(knex.fn.now());
        t.index(["concern_id", "acted_at"]);
    });
}

export async function down(knex) {
    await knex.schema.dropTableIfExists("concern_archive_events");
    await knex.schema.dropTableIfExists("concern_withdrawal_requests");
    await knex.schema.dropTableIfExists("concern_reopenings");
    await knex.schema.dropTableIfExists("concern_closures");
    await knex.schema.dropTableIfExists("concern_closure_reviews");
    await knex.schema.alterTable("concerns", (t) => {
        t.dropIndex(["record_state", "lifecycle_stage"], "idx_concern_record_lifecycle");
        t.dropForeign("archived_by");
        t.dropColumn("record_state");
        t.dropColumn("archived_at");
        t.dropColumn("archived_by");
        t.dropColumn("archive_reason");
        t.dropColumn("legacy_resolution_review_required");
    });
    await knex("concerns").where("lifecycle_stage", "withdrawn").update({ lifecycle_stage: "closed" });
    await knex.raw(`ALTER TABLE concerns MODIFY lifecycle_stage ENUM('submitted','triage','assessed','active_intervention','referred','follow_up','closure_review','closed') NOT NULL DEFAULT 'submitted'`);
}
