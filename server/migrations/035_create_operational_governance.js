const ROLES = [
    "student", "guidance_counselor", "adviser", "administrator", "cpc_member",
    "school_head", "mental_health_personnel", "records_auditor",
];

const PERMISSIONS = {
    guidance_counselor: ["case.view_all", "case.manage", "case.grant_access", "audit.view", "report.operational", "report.trends"],
    adviser: ["case.view_assigned", "coordination.view_assigned", "coordination.update_assigned"],
    administrator: ["staff.manage", "case.grant_access", "audit.view", "report.operational", "report.trends"],
    cpc_member: ["case.view_assigned", "procedure.protection"],
    school_head: ["case.view_assigned", "procedure.oversight", "report.operational", "report.trends"],
    mental_health_personnel: ["case.view_assigned", "procedure.mental_health", "referral.view_assigned", "follow_up.view_assigned"],
    records_auditor: ["audit.view_assigned", "report.trends"],
};

const CHECKPOINTS = {
    anti_bullying: ["Protective measures recorded", "Parties and witnesses reviewed", "Anti-retaliation monitoring recorded", "Outcome and monitoring completed"],
    child_protection: ["Immediate protection needs reviewed", "CPC action recorded", "Required referral or coordination completed", "Protection monitoring completed"],
    mental_health_support: ["Well-being assessment reviewed", "Minimum-necessary disclosure confirmed", "Support or qualified referral recorded", "Aftercare plan completed"],
    safety_response: ["Immediate safety action recorded", "Authorized responders notified", "Safety plan or disposition recorded", "Remaining risk reviewed"],
    car_cicl_management: ["Individual assessment reviewed", "Family/school coordination recorded", "Intervention or referral completed", "Progress monitoring completed"],
    safeguarding: ["Safeguarding assessment completed", "Protective measures recorded", "Authorized coordination completed", "Outcome monitoring completed"],
};

export async function up(knex) {
    await knex.raw(`ALTER TABLE users MODIFY role ENUM(${ROLES.map(role => `'${role}'`).join(",")}) NOT NULL DEFAULT 'student'`);

    await knex.schema.createTable("permission_definitions", table => {
        table.string("key", 100).primary();
        table.string("description", 255).notNullable();
    });
    await knex.schema.createTable("role_permissions", table => {
        table.string("role", 50).notNullable();
        table.string("permission_key", 100).notNullable().references("key").inTable("permission_definitions").onDelete("CASCADE");
        table.primary(["role", "permission_key"]);
    });
    await knex.schema.createTable("case_access", table => {
        table.increments("id").primary();
        table.integer("concern_id").unsigned().notNullable().references("id").inTable("concerns").onDelete("CASCADE");
        table.integer("user_id").unsigned().notNullable().references("id").inTable("users").onDelete("CASCADE");
        table.string("access_role", 50).notNullable();
        table.json("scopes").notNullable();
        table.enum("confidentiality_ceiling", ["standard", "restricted", "highly_restricted"]).notNullable().defaultTo("standard");
        table.integer("granted_by").unsigned().notNullable().references("id").inTable("users").onDelete("RESTRICT");
        table.timestamp("granted_at").notNullable().defaultTo(knex.fn.now());
        table.timestamp("expires_at").nullable();
        table.timestamp("revoked_at").nullable();
        table.integer("revoked_by").unsigned().nullable().references("id").inTable("users").onDelete("SET NULL");
        table.text("reason").notNullable();
        table.text("revocation_reason").nullable();
        table.index(["concern_id", "revoked_at"]);
        table.index(["user_id", "revoked_at"]);
    });
    await knex.schema.createTable("audit_events", table => {
        table.bigIncrements("id").primary();
        table.integer("actor_id").unsigned().nullable().references("id").inTable("users").onDelete("SET NULL");
        table.integer("concern_id").unsigned().nullable().references("id").inTable("concerns").onDelete("SET NULL");
        table.string("event_type", 100).notNullable();
        table.string("entity_type", 80).nullable();
        table.string("entity_id", 80).nullable();
        table.json("safe_metadata").nullable();
        table.string("request_method", 10).nullable();
        table.string("request_path", 255).nullable();
        table.string("ip_address", 64).nullable();
        table.string("user_agent", 255).nullable();
        table.timestamp("created_at").notNullable().defaultTo(knex.fn.now());
        table.index(["concern_id", "created_at"]);
        table.index(["actor_id", "created_at"]);
        table.index(["event_type", "created_at"]);
    });
    await knex.schema.createTable("procedure_checkpoint_templates", table => {
        table.increments("id").primary();
        table.integer("policy_or_procedure_id").unsigned().notNullable().references("id").inTable("policies_and_procedures").onDelete("CASCADE");
        table.string("checkpoint_key", 100).notNullable();
        table.string("label", 255).notNullable();
        table.boolean("required_for_closure").notNullable().defaultTo(true);
        table.integer("display_order").notNullable();
        table.unique(["policy_or_procedure_id", "checkpoint_key"], "uq_procedure_checkpoint_template");
    });
    await knex.schema.createTable("concern_procedure_checkpoints", table => {
        table.increments("id").primary();
        table.integer("concern_id").unsigned().notNullable().references("id").inTable("concerns").onDelete("CASCADE");
        table.integer("template_id").unsigned().notNullable().references("id").inTable("procedure_checkpoint_templates").onDelete("CASCADE");
        table.boolean("completed").notNullable().defaultTo(false);
        table.text("completion_note").nullable();
        table.integer("completed_by").unsigned().nullable().references("id").inTable("users").onDelete("SET NULL");
        table.timestamp("completed_at").nullable();
        table.timestamps(true, true);
        table.unique(["concern_id", "template_id"], "uq_concern_procedure_checkpoint");
    });

    const permissionKeys = [...new Set(Object.values(PERMISSIONS).flat())];
    await knex("permission_definitions").insert(permissionKeys.map(key => ({ key, description: key.replaceAll(".", " ") })));
    await knex("role_permissions").insert(Object.entries(PERMISSIONS).flatMap(([role, keys]) => keys.map(permission_key => ({ role, permission_key }))));

    const procedures = await knex("policies_and_procedures").whereIn("key", Object.keys(CHECKPOINTS)).select("id", "key");
    const templates = [];
    for (const procedure of procedures) {
        CHECKPOINTS[procedure.key].forEach((label, index) => templates.push({
            policy_or_procedure_id: procedure.id,
            checkpoint_key: `${procedure.key}_${index + 1}`,
            label,
            required_for_closure: true,
            display_order: (index + 1) * 10,
        }));
    }
    if (templates.length) await knex("procedure_checkpoint_templates").insert(templates);
}

export async function down(knex) {
    await knex.schema.dropTableIfExists("concern_procedure_checkpoints");
    await knex.schema.dropTableIfExists("procedure_checkpoint_templates");
    await knex.schema.dropTableIfExists("audit_events");
    await knex.schema.dropTableIfExists("case_access");
    await knex.schema.dropTableIfExists("role_permissions");
    await knex.schema.dropTableIfExists("permission_definitions");
    await knex("users").whereNotIn("role", ["student", "guidance_counselor"]).update({ role: "guidance_counselor" });
    await knex.raw("ALTER TABLE users MODIFY role ENUM('student','guidance_counselor') NOT NULL DEFAULT 'student'");
}
