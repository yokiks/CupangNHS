const LIFECYCLE_STAGES = [
    "submitted",
    "triage",
    "assessed",
    "active_intervention",
    "referred",
    "follow_up",
    "closure_review",
    "closed",
];

export async function up(knex) {
    // MySQL commits ALTER TABLE independently of the surrounding migration.
    // If the process stops after this DDL, the migration remains pending while
    // the column already exists. Make the migration safe to resume.
    const hasLifecycleStage = await knex.schema.hasColumn("concerns", "lifecycle_stage");
    if (!hasLifecycleStage) {
        await knex.schema.alterTable("concerns", (t) => {
            t.enum("lifecycle_stage", LIFECYCLE_STAGES).notNullable().defaultTo("submitted");
            t.index(["lifecycle_stage"]);
        });
    }

    await knex.raw(`UPDATE concerns
                    SET lifecycle_stage = CASE
                        WHEN status = 'resolved' THEN 'closed'
                        WHEN status IN ('read', 'in_review') THEN 'triage'
                        ELSE 'submitted'
                    END`);

    if (!(await knex.schema.hasTable("concern_assessments"))) await knex.schema.createTable("concern_assessments", (t) => {
        t.increments("id").primary();
        t.integer("concern_id").unsigned().notNullable()
            .references("id").inTable("concerns").onDelete("CASCADE");
        t.integer("assessor_id").unsigned().notNullable()
            .references("id").inTable("users").onDelete("RESTRICT");
        t.enum("severity", ["general", "moderate", "high_risk"]).notNullable();
        t.text("severity_rationale").notNullable();
        t.boolean("immediate_safety_review_completed").notNullable().defaultTo(false);
        t.text("immediate_danger_indicators").nullable();
        t.text("assessment_summary").notNullable();
        t.enum("confidentiality_level", ["standard", "restricted", "highly_restricted"]).notNullable().defaultTo("standard");
        t.dateTime("response_due_at").nullable();
        t.timestamp("assessed_at").notNullable().defaultTo(knex.fn.now());
        t.timestamp("created_at").defaultTo(knex.fn.now());
        t.timestamp("updated_at").defaultTo(knex.fn.now());
        t.unique(["concern_id"]);
        t.index(["severity", "response_due_at"]);
    });

    if (!(await knex.schema.hasTable("concern_assignments"))) await knex.schema.createTable("concern_assignments", (t) => {
        t.increments("id").primary();
        t.integer("concern_id").unsigned().notNullable()
            .references("id").inTable("concerns").onDelete("CASCADE");
        t.integer("assigned_user_id").unsigned().notNullable()
            .references("id").inTable("users").onDelete("RESTRICT");
        t.string("assigned_role", 50).notNullable().defaultTo("guidance_counselor");
        t.integer("assigned_by").unsigned().notNullable()
            .references("id").inTable("users").onDelete("RESTRICT");
        t.timestamp("assigned_at").notNullable().defaultTo(knex.fn.now());
        t.timestamp("ended_at").nullable();
        t.text("reason").notNullable();
        t.text("end_reason").nullable();
        t.timestamp("created_at").defaultTo(knex.fn.now());
        t.timestamp("updated_at").defaultTo(knex.fn.now());
        t.index(["concern_id", "ended_at"]);
        t.index(["assigned_user_id", "ended_at"]);
    });

    if (!(await knex.schema.hasTable("concern_special_classifications"))) await knex.schema.createTable("concern_special_classifications", (t) => {
        t.increments("id").primary();
        t.integer("concern_id").unsigned().notNullable()
            .references("id").inTable("concerns").onDelete("CASCADE");
        t.integer("classification_id").unsigned().notNullable()
            .references("id").inTable("special_classifications").onDelete("RESTRICT");
        t.integer("classified_by").unsigned().notNullable()
            .references("id").inTable("users").onDelete("RESTRICT");
        t.text("classification_reason").notNullable();
        t.timestamp("classified_at").notNullable().defaultTo(knex.fn.now());
        t.boolean("active").notNullable().defaultTo(true);
        t.timestamp("created_at").defaultTo(knex.fn.now());
        t.timestamp("updated_at").defaultTo(knex.fn.now());
        t.unique(["concern_id", "classification_id"], "uq_concern_classification");
        t.index(["concern_id", "active"]);
    });

    if (!(await knex.schema.hasTable("concern_procedures"))) await knex.schema.createTable("concern_procedures", (t) => {
        t.increments("id").primary();
        t.integer("concern_id").unsigned().notNullable()
            .references("id").inTable("concerns").onDelete("CASCADE");
        t.integer("policy_or_procedure_id").unsigned().notNullable()
            .references("id").inTable("policies_and_procedures").onDelete("RESTRICT");
        t.enum("source", ["category_suggestion", "classification_suggestion", "manual"]).notNullable();
        t.enum("decision", ["suggested", "confirmed", "removed", "completed"]).notNullable().defaultTo("suggested");
        t.text("decision_reason").nullable();
        t.integer("decided_by").unsigned().nullable()
            .references("id").inTable("users").onDelete("SET NULL");
        t.timestamp("decided_at").nullable();
        t.timestamp("created_at").defaultTo(knex.fn.now());
        t.timestamp("updated_at").defaultTo(knex.fn.now());
        t.unique(["concern_id", "policy_or_procedure_id"], "uq_concern_procedure");
        t.index(["concern_id", "decision"]);
    });
}

export async function down(knex) {
    await knex.schema.dropTableIfExists("concern_procedures");
    await knex.schema.dropTableIfExists("concern_special_classifications");
    await knex.schema.dropTableIfExists("concern_assignments");
    await knex.schema.dropTableIfExists("concern_assessments");
    await knex.schema.alterTable("concerns", (t) => {
        t.dropIndex(["lifecycle_stage"]);
        t.dropColumn("lifecycle_stage");
    });
}
