export async function up(knex) {
    await knex.schema.alterTable("concern_attachments", (table) => {
        table.enum("scan_status", ["not_scanned", "pending", "clean", "blocked", "failed"])
            .notNullable()
            .defaultTo("not_scanned")
            .after("size");
    });
}

export async function down(knex) {
    await knex.schema.alterTable("concern_attachments", (table) => {
        table.dropColumn("scan_status");
    });
}
