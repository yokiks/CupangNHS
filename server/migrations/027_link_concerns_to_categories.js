const canonicalCategoryKeys = [
    "academic",
    "career_college",
    "attendance",
    "financial_social",
    "family",
    "peer_relationship",
    "bullying",
    "harassment",
    "discrimination",
    "behavioral",
    "mental_emotional_wellbeing",
    "child_protection",
    "safety",
    "other",
    "general",
];

export async function up(knex) {
    await knex.raw(`ALTER TABLE concerns MODIFY category ENUM(${canonicalCategoryKeys.map(() => "?").join(",")}) NOT NULL DEFAULT 'academic'`, canonicalCategoryKeys);

    await knex.schema.alterTable("concerns", (table) => {
        table.integer("category_id").unsigned().nullable().after("category");
        table.text("other_category_detail").nullable().after("category_id");
        table.foreign("category_id").references("id").inTable("concern_categories").onDelete("RESTRICT");
        table.index(["category_id"], "concerns_category_id_index");
    });

    await knex.raw(`
        UPDATE concerns c
        JOIN concern_categories cc
          ON cc.key = CASE WHEN c.category = 'general' THEN 'general_legacy' ELSE c.category END
        SET c.category_id = cc.id
        WHERE c.category_id IS NULL
    `);
}

export async function down(knex) {
    const unsupported = await knex("concerns")
        .whereNotIn("category", ["academic", "behavioral", "general", "safety", "other"])
        .count({ count: "id" })
        .first();
    if (Number(unsupported?.count || 0) > 0) {
        throw new Error("Cannot roll back category linkage while concerns use new canonical categories.");
    }

    await knex.schema.alterTable("concerns", (table) => {
        table.dropForeign("category_id");
        table.dropIndex(["category_id"], "concerns_category_id_index");
        table.dropColumn("other_category_detail");
        table.dropColumn("category_id");
    });
    await knex.raw("ALTER TABLE concerns MODIFY category ENUM('academic','behavioral','general','safety','other') NOT NULL DEFAULT 'general'");
}
