const PERSON_ROLES = ["affected_student", "alleged_respondent", "witness", "other"];
const SAFETY_RESPONSES = ["yes", "no", "unsure", "prefer_to_explain"];

export async function up(knex) {
    await knex.schema.createTable("concern_intake_details", (t) => {
        t.increments("id").primary();
        t.integer("concern_id").unsigned().notNullable()
            .references("id").inTable("concerns").onDelete("CASCADE");
        t.dateTime("incident_occurred_at").nullable();
        t.string("incident_location", 255).nullable();
        t.text("additional_information").nullable();
        t.enum("immediate_danger_response", SAFETY_RESPONSES).notNullable();
        t.enum("self_harm_response", SAFETY_RESPONSES).notNullable();
        t.enum("violence_threat_response", SAFETY_RESPONSES).notNullable();
        t.enum("suspected_abuse_response", SAFETY_RESPONSES).notNullable();
        t.enum("urgent_help_response", SAFETY_RESPONSES).notNullable();
        t.enum("other_urgent_safety_response", SAFETY_RESPONSES).notNullable();
        t.boolean("immediate_action_required").notNullable().defaultTo(false);
        t.timestamp("safety_gate_triggered_at").nullable();
        t.timestamp("created_at").defaultTo(knex.fn.now());
        t.timestamp("updated_at").defaultTo(knex.fn.now());
        t.unique(["concern_id"]);
        t.index(["immediate_action_required"]);
    });

    await knex.schema.alterTable("concern_involved_students", (t) => {
        t.enum("submitted_role", PERSON_ROLES).notNullable().defaultTo("other");
        t.enum("confirmed_role", PERSON_ROLES).nullable();
    });
}

export async function down(knex) {
    await knex.schema.alterTable("concern_involved_students", (t) => {
        t.dropColumn("confirmed_role");
        t.dropColumn("submitted_role");
    });
    await knex.schema.dropTableIfExists("concern_intake_details");
}
