export async function up(knex) {
    await knex.schema.createTable("concern_interventions", (t) => {
        t.increments("id").primary();
        t.integer("concern_id").unsigned().notNullable().references("id").inTable("concerns").onDelete("CASCADE");
        t.string("intervention_type", 100).notNullable();
        t.text("plan").notNullable();
        t.integer("responsible_user_id").unsigned().notNullable().references("id").inTable("users").onDelete("RESTRICT");
        t.text("target_outcome").notNullable();
        t.text("safeguards").nullable();
        t.dateTime("started_at").nullable();
        t.dateTime("completed_at").nullable();
        t.enum("status", ["planned", "in_progress", "completed", "cancelled"]).notNullable().defaultTo("planned");
        t.text("outcome").nullable();
        t.integer("created_by").unsigned().notNullable().references("id").inTable("users").onDelete("RESTRICT");
        t.timestamps(true, true);
        t.index(["concern_id", "status"]);
    });

    await knex.schema.createTable("concern_referrals", (t) => {
        t.increments("id").primary();
        t.integer("concern_id").unsigned().notNullable().references("id").inTable("concerns").onDelete("CASCADE");
        t.enum("destination_type", ["internal", "external_school", "health_service", "emergency_service", "government_agency", "community_support", "other"]).notNullable();
        t.string("destination_name", 255).notNullable();
        t.enum("urgency", ["routine", "priority", "urgent", "emergency"]).notNullable();
        t.text("reason").notNullable();
        t.text("information_disclosed").notNullable();
        t.text("authority_or_consent_note").notNullable();
        t.integer("referred_by").unsigned().notNullable().references("id").inTable("users").onDelete("RESTRICT");
        t.dateTime("referred_at").nullable();
        t.dateTime("handoff_at").nullable();
        t.dateTime("accepted_at").nullable();
        t.enum("status", ["planned", "sent", "accepted", "declined", "completed", "cancelled"]).notNullable().defaultTo("planned");
        t.text("outcome").nullable();
        t.text("next_action").nullable();
        t.timestamps(true, true);
        t.index(["concern_id", "status"]);
    });

    await knex.schema.createTable("concern_referral_status_history", (t) => {
        t.increments("id").primary();
        t.integer("referral_id").unsigned().notNullable().references("id").inTable("concern_referrals").onDelete("CASCADE");
        t.enum("old_status", ["planned", "sent", "accepted", "declined", "completed", "cancelled"]).nullable();
        t.enum("new_status", ["planned", "sent", "accepted", "declined", "completed", "cancelled"]).notNullable();
        t.text("change_reason").notNullable();
        t.integer("changed_by").unsigned().notNullable().references("id").inTable("users").onDelete("RESTRICT");
        t.timestamp("changed_at").notNullable().defaultTo(knex.fn.now());
        t.index(["referral_id", "changed_at"]);
    });

    await knex.schema.createTable("concern_coordination", (t) => {
        t.increments("id").primary();
        t.integer("concern_id").unsigned().notNullable().references("id").inTable("concerns").onDelete("CASCADE");
        t.enum("coordination_type", ["parent", "guardian", "adviser", "school_head", "other"]).notNullable();
        t.string("person_contacted", 255).notNullable();
        t.string("contact_method", 50).notNullable();
        t.text("reason").notNullable();
        t.text("information_disclosed").notNullable();
        t.text("authority_or_consent_note").notNullable();
        t.integer("authorized_by").unsigned().notNullable().references("id").inTable("users").onDelete("RESTRICT");
        t.integer("coordinated_by").unsigned().notNullable().references("id").inTable("users").onDelete("RESTRICT");
        t.dateTime("coordinated_at").nullable();
        t.enum("delivery_status", ["pending", "sent", "delivered", "failed", "not_applicable"]).notNullable().defaultTo("pending");
        t.text("outcome").nullable();
        t.text("agreed_action").nullable();
        t.text("delivery_error").nullable();
        t.timestamps(true, true);
        t.index(["concern_id", "delivery_status"]);
    });
}

export async function down(knex) {
    await knex.schema.dropTableIfExists("concern_coordination");
    await knex.schema.dropTableIfExists("concern_referral_status_history");
    await knex.schema.dropTableIfExists("concern_referrals");
    await knex.schema.dropTableIfExists("concern_interventions");
}
