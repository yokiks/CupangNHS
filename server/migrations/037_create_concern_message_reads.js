// Remembers the last message each user has seen on each concern, so concern
// lists can show a "New message" badge until the thread is opened.
export async function up(knex) {
    if (await knex.schema.hasTable("concern_message_reads")) return;
    await knex.schema.createTable("concern_message_reads", (t) => {
        t.integer("concern_id").unsigned().notNullable().references("id").inTable("concerns").onDelete("CASCADE");
        t.integer("user_id").unsigned().notNullable().references("id").inTable("users").onDelete("CASCADE");
        t.integer("last_read_message_id").unsigned().notNullable().defaultTo(0);
        t.timestamp("updated_at").notNullable().defaultTo(knex.fn.now());
        t.primary(["concern_id", "user_id"]);
    });
}

export async function down(knex) {
    await knex.schema.dropTableIfExists("concern_message_reads");
}
