export async function up(knex) {
    await knex.schema.createTable("urgent_alerts", (t) => {
        t.increments("id").primary();
        t.integer("concern_id").unsigned().notNullable()
            .references("id").inTable("concerns").onDelete("CASCADE");
        t.string("alert_type", 50).notNullable().defaultTo("safety_gate");
        t.string("recipient_role", 50).notNullable();
        t.text("triggering_indicators").notNullable();
        t.timestamp("alerted_at").notNullable().defaultTo(knex.fn.now());
        t.integer("acknowledged_by").unsigned().nullable()
            .references("id").inTable("users").onDelete("SET NULL");
        t.timestamp("acknowledged_at").nullable();
        t.text("initial_action").nullable();
        t.timestamp("created_at").defaultTo(knex.fn.now());
        t.timestamp("updated_at").defaultTo(knex.fn.now());
        t.unique(["concern_id", "alert_type"]);
        t.index(["recipient_role", "acknowledged_at"]);
    });

    await knex.schema.alterTable("notifications", (t) => {
        t.integer("urgent_alert_id").unsigned().nullable()
            .references("id").inTable("urgent_alerts").onDelete("SET NULL");
        t.index(["urgent_alert_id"]);
    });
}

export async function down(knex) {
    await knex.schema.alterTable("notifications", (t) => {
        t.dropForeign("urgent_alert_id");
        t.dropIndex(["urgent_alert_id"]);
        t.dropColumn("urgent_alert_id");
    });
    await knex.schema.dropTableIfExists("urgent_alerts");
}
