const categories = [
    ["academic", "Academic concern", "academic_career", "Academic & Career", "Difficulties with subjects, schoolwork, grades, learning needs, or academic support", false, 10, true],
    ["career_college", "Career/college concern", "academic_career", "Academic & Career", "Questions or concerns about career choices, senior high pathways, college, training, or future plans", false, 20, true],
    ["attendance", "Attendance concern", "attendance_financial_social", "Attendance & Financial/Social", "Absences, tardiness, difficulty attending school, or attendance-related support", false, 30, true],
    ["financial_social", "Financial/social concern", "attendance_financial_social", "Attendance & Financial/Social", "Financial difficulty or social circumstances affecting school participation or well-being", false, 40, true],
    ["family", "Family concern", "family_relationships", "Family & Relationships", "Family circumstances or relationships affecting school life or well-being", false, 50, true],
    ["peer_relationship", "Peer relationship", "family_relationships", "Family & Relationships", "Friendship, conflict, isolation, belonging, or other peer relationship concerns", false, 60, true],
    ["bullying", "Bullying", "bullying_harassment_discrimination", "Bullying, Harassment & Discrimination", "Repeated or serious behavior that causes fear, harm, exclusion, humiliation, or an unsafe learning environment, including online behavior", false, 70, true],
    ["harassment", "Harassment", "bullying_harassment_discrimination", "Bullying, Harassment & Discrimination", "Unwanted behavior, comments, contact, or conduct that causes distress, fear, humiliation, or an unsafe environment", false, 80, true],
    ["discrimination", "Discrimination", "bullying_harassment_discrimination", "Bullying, Harassment & Discrimination", "Unfair or harmful treatment related to identity, background, condition, belief, or another personal characteristic", false, 90, true],
    ["behavioral", "Behavioral concern", "behavioral_wellbeing", "Behavioral & Well-being", "Behavior affecting learning, relationships, safety, or school participation", false, 100, true],
    ["mental_emotional_wellbeing", "Mental/emotional well-being", "behavioral_wellbeing", "Behavioral & Well-being", "Emotional distress, stress, anxiety, low mood, coping difficulty, or another well-being concern", false, 110, true],
    ["child_protection", "Child protection", "child_protection_safety", "Child Protection & Safety", "Suspected abuse, neglect, exploitation, violence, or another concern requiring child-protection review", false, 120, true],
    ["safety", "Safety concern", "child_protection_safety", "Child Protection & Safety", "A threat, dangerous situation, unsafe environment, or concern about immediate or future safety", false, 130, true],
    ["other", "Other", "other", "Other", "A concern that does not clearly fit the listed choices", true, 140, true],
    ["general_legacy", "General (legacy)", "legacy", "Legacy records", "Historical general concern retained without silently changing the student's original selection", false, 900, false],
];

const catalog = [
    ["guidance_intervention", "Guidance Intervention", "school_procedure", null, "Guidance staff will review the concern and determine appropriate support.", "Standard guidance assessment, support, and monitored action."],
    ["career_guidance", "Career and College Guidance", "school_procedure", null, "Career or pathway guidance and related support may be provided.", "Career, pathway, college, training, and future-planning support."],
    ["attendance_coordination", "Attendance Support and Coordination", "school_procedure", null, "Attendance support may be coordinated with authorized school personnel.", "Guidance, adviser, and authorized attendance coordination when appropriate."],
    ["support_services_referral", "School/Community Support Referral", "referral_procedure", null, "An appropriate support service may be suggested after assessment.", "Assessed referral for financial, social, or related support."],
    ["anti_bullying", "Anti-Bullying Procedure", "school_procedure", "RA 10627", "The concern will be reviewed under the school's learner-protection and anti-bullying procedures.", "Complaint intake, protective action, assessment, intervention, resolution, and monitoring as applicable."],
    ["child_protection", "Child Protection/CPC Procedure", "school_procedure", "DO 40, s. 2012", "Authorized personnel will assess protection needs and arrange proper safeguards or referral.", "Child-protection routing, safeguards, CPC action, and proper referral."],
    ["safeguarding", "Safeguarding Review", "school_procedure", null, "Authorized personnel will assess whether learner-protection safeguards are needed.", "Protective routing for harassment, discrimination, abuse indicators, or related concerns."],
    ["mental_health_support", "Mental Health and Well-Being Support", "school_procedure", "RA 12080", "Appropriate school-based well-being support may be provided after assessment.", "School-based mental-health and well-being assessment and support by authorized personnel."],
    ["mental_health_referral", "Mental-Health Professional Referral", "referral_procedure", "RA 11036", "A qualified mental-health service may be recommended when appropriate.", "Controlled referral to an appropriate qualified service or provider."],
    ["safety_response", "School Safety Response", "school_procedure", null, "Immediate or planned safeguards may be arranged based on the safety assessment.", "Immediate or planned school safety action and safeguards."],
    ["emergency_referral", "Emergency/Urgent Referral", "referral_procedure", null, "Urgent concerns may be escalated under the school's approved emergency protocol.", "Immediate escalation under the approved emergency protocol."],
    ["car_cicl_management", "CAR/CICL Management Procedure", "deped_policy", "DO 18, s. 2015", "Authorized personnel may apply the appropriate child-at-risk or CICL procedure.", "Management under the applicable CAR/CICL procedure."],
    ["parent_guardian_coordination", "Parent/Guardian Coordination", "school_procedure", null, "A parent or guardian may be contacted when appropriate and authorized.", "Minimum-necessary documented parent or guardian coordination."],
    ["adviser_coordination", "Adviser Coordination", "school_procedure", null, "An authorized adviser may assist when appropriate.", "Minimum-necessary task or support coordination with an adviser."],
    ["aftercare", "Follow-Up and Aftercare", "school_procedure", null, "Follow-up support may continue after an intervention or referral.", "Continued monitoring and support after intervention, referral, or closure."],
    ["ra_10173", "Data Privacy Act of 2012", "law", "RA 10173", "Personal information is handled only for authorized school purposes and with appropriate safeguards.", "Privacy, security, confidentiality, access, disclosure, and retention governance."],
    ["ra_10627", "Anti-Bullying Act of 2013", "law", "RA 10627", "Anti-bullying protections may apply after authorized assessment.", "Legal reference for the Anti-Bullying procedure."],
    ["revised_irr_ra_10627_2025", "Revised IRR of RA 10627", "deped_policy", "Revised IRR, 2025", "Current anti-bullying implementing procedures may apply.", "Current anti-bullying procedure validation reference."],
    ["do_40_2012", "Child Protection Policy", "deped_policy", "DO 40, s. 2012", "Child-protection procedures may apply after authorized assessment.", "Child Protection Committee and learner-protection reference."],
    ["do_55_2013", "Anti-Bullying Implementing Procedures", "deped_policy", "DO 55, s. 2013", "Anti-bullying implementing procedures may apply.", "Historical/requested anti-bullying reference, used with current revisions."],
    ["do_18_2015", "CAR/CICL Guidelines and Procedures", "deped_policy", "DO 18, s. 2015", "Applicable CAR/CICL procedures may be used by authorized personnel.", "Management reference for children-at-risk and children in conflict with the law."],
    ["ra_11036", "Mental Health Act", "law", "RA 11036", "Mental-health rights, support, and appropriate referral are recognized.", "Mental-health rights, support, and referral reference."],
    ["ra_12080", "Basic Education Mental Health and Well-Being Promotion Act", "law", "RA 12080", "School-based mental-health and well-being support may apply.", "Basic-education mental-health and well-being services reference."],
    ["irr_ra_12080", "IRR of RA 12080", "deped_policy", "IRR of RA 12080", "School-based services, referral, and aftercare may apply.", "Care Center, services, referral, and aftercare implementation reference."],
    ["do_006_2026", "Strengthened Protection of Learners Policy", "deped_policy", "DO 006, s. 2026", "Current learner-rights and safe-learning-environment protections may apply.", "Current learner-rights and safe-learning-environment validation reference."],
];

const categoryMappings = {
    academic: { suggested: ["guidance_intervention"], conditional: ["mental_health_support", "adviser_coordination", "parent_guardian_coordination"] },
    career_college: { suggested: ["career_guidance"], conditional: ["guidance_intervention"] },
    attendance: { suggested: ["guidance_intervention", "attendance_coordination"], conditional: ["parent_guardian_coordination", "child_protection", "support_services_referral"] },
    financial_social: { suggested: ["guidance_intervention", "support_services_referral"], conditional: ["child_protection", "safeguarding"] },
    family: { suggested: ["guidance_intervention"], conditional: ["child_protection", "safeguarding", "mental_health_support", "parent_guardian_coordination"] },
    peer_relationship: { suggested: ["guidance_intervention"], conditional: ["anti_bullying", "safeguarding", "child_protection", "safety_response"] },
    bullying: { suggested: ["anti_bullying", "ra_10627", "revised_irr_ra_10627_2025", "do_55_2013"], conditional: ["child_protection", "safety_response", "mental_health_support", "parent_guardian_coordination", "emergency_referral", "do_006_2026"] },
    harassment: { suggested: ["safeguarding", "child_protection"], conditional: ["anti_bullying", "safety_response", "mental_health_support", "emergency_referral", "do_40_2012", "do_006_2026"] },
    discrimination: { suggested: ["safeguarding", "child_protection"], conditional: ["anti_bullying", "safety_response", "mental_health_support", "do_40_2012", "do_006_2026"] },
    behavioral: { suggested: ["guidance_intervention"], conditional: ["car_cicl_management", "do_18_2015", "child_protection", "safety_response", "mental_health_support", "parent_guardian_coordination"] },
    mental_emotional_wellbeing: { suggested: ["mental_health_support", "ra_11036", "ra_12080", "irr_ra_12080"], conditional: ["mental_health_referral", "safety_response", "emergency_referral", "parent_guardian_coordination"] },
    child_protection: { suggested: ["child_protection", "do_40_2012", "do_006_2026"], conditional: ["safety_response", "emergency_referral", "mental_health_support", "support_services_referral"] },
    safety: { suggested: ["safety_response", "do_006_2026"], conditional: ["emergency_referral", "child_protection", "anti_bullying", "mental_health_support"] },
    other: { suggested: ["guidance_intervention"], conditional: [] },
};

const classifications = [
    ["bullying", "Bullying", "Authorized assessment determines that the case should use the applicable Anti-Bullying procedure"],
    ["child_protection", "Child Protection", "A protection matter requiring CPC or other authorized protection handling"],
    ["mental_health", "Mental Health", "The case requires a mental-health or well-being support or referral pathway"],
    ["safety_risk", "Safety Risk", "The case presents an immediate or ongoing safety threat requiring safeguards or urgent action"],
    ["harassment", "Harassment", "Assessed facts require harassment or safeguarding handling"],
    ["discrimination", "Discrimination", "Assessed facts require discrimination or safeguarding handling"],
    ["car_cicl", "CAR/CICL", "The learner meets the applicable management criteria under the approved CAR/CICL procedure"],
];

const classificationMappings = {
    bullying: ["anti_bullying", "ra_10627", "revised_irr_ra_10627_2025", "do_55_2013"],
    child_protection: ["child_protection", "do_40_2012", "do_006_2026"],
    mental_health: ["mental_health_support", "mental_health_referral", "ra_11036", "ra_12080", "irr_ra_12080"],
    safety_risk: ["safety_response", "emergency_referral", "do_006_2026"],
    harassment: ["safeguarding", "child_protection", "do_40_2012"],
    discrimination: ["safeguarding", "child_protection", "do_40_2012"],
    car_cicl: ["car_cicl_management", "do_18_2015"],
};

export async function up(knex) {
    await knex.schema.createTable("concern_categories", (table) => {
        table.increments("id").primary();
        table.string("key", 80).notNullable().unique();
        table.string("label", 150).notNullable();
        table.string("group_key", 80).notNullable();
        table.string("group_label", 150).notNullable();
        table.text("student_description").notNullable();
        table.boolean("requires_other_detail").notNullable().defaultTo(false);
        table.integer("display_order").notNullable();
        table.boolean("active").notNullable().defaultTo(true);
        table.timestamps(true, true);
    });

    await knex.schema.createTable("policies_and_procedures", (table) => {
        table.increments("id").primary();
        table.string("key", 100).notNullable().unique();
        table.string("name", 255).notNullable();
        table.enum("type", ["law", "deped_policy", "school_procedure", "referral_procedure"]).notNullable();
        table.string("reference_code", 100).nullable();
        table.text("student_short_text").nullable();
        table.text("internal_description").nullable();
        table.boolean("active").notNullable().defaultTo(true);
        table.timestamps(true, true);
    });

    await knex.schema.createTable("category_policy_mappings", (table) => {
        table.integer("category_id").unsigned().notNullable().references("id").inTable("concern_categories").onDelete("CASCADE");
        table.integer("policy_or_procedure_id").unsigned().notNullable().references("id").inTable("policies_and_procedures").onDelete("CASCADE");
        table.enum("mapping_type", ["suggested", "conditional"]).notNullable();
        table.boolean("student_visible").notNullable().defaultTo(true);
        table.integer("display_order").notNullable().defaultTo(0);
        table.primary(["category_id", "policy_or_procedure_id"]);
    });

    await knex.schema.createTable("special_classifications", (table) => {
        table.increments("id").primary();
        table.string("key", 80).notNullable().unique();
        table.string("label", 150).notNullable();
        table.text("description").notNullable();
        table.boolean("active").notNullable().defaultTo(true);
        table.timestamps(true, true);
    });

    await knex.schema.createTable("classification_policy_mappings", (table) => {
        table.integer("classification_id").unsigned().notNullable().references("id").inTable("special_classifications").onDelete("CASCADE");
        table.integer("policy_or_procedure_id").unsigned().notNullable().references("id").inTable("policies_and_procedures").onDelete("CASCADE");
        table.enum("mapping_type", ["suggested", "conditional"]).notNullable().defaultTo("suggested");
        table.integer("display_order").notNullable().defaultTo(0);
        table.primary(["classification_id", "policy_or_procedure_id"]);
    });

    await knex("concern_categories").insert(categories.map(([key, label, group_key, group_label, student_description, requires_other_detail, display_order, active]) => ({
        key, label, group_key, group_label, student_description, requires_other_detail, display_order, active,
    })));
    await knex("policies_and_procedures").insert(catalog.map(([key, name, type, reference_code, student_short_text, internal_description]) => ({
        key, name, type, reference_code, student_short_text, internal_description, active: true,
    })));
    await knex("special_classifications").insert(classifications.map(([key, label, description]) => ({ key, label, description, active: true })));

    const categoryRows = await knex("concern_categories").select("id", "key");
    const catalogRows = await knex("policies_and_procedures").select("id", "key");
    const classificationRows = await knex("special_classifications").select("id", "key");
    const categoryIds = Object.fromEntries(categoryRows.map((row) => [row.key, row.id]));
    const catalogIds = Object.fromEntries(catalogRows.map((row) => [row.key, row.id]));
    const classificationIds = Object.fromEntries(classificationRows.map((row) => [row.key, row.id]));

    const categoryLinks = [];
    for (const [categoryKey, groups] of Object.entries(categoryMappings)) {
        let displayOrder = 10;
        for (const mappingType of ["suggested", "conditional"]) {
            for (const itemKey of groups[mappingType]) {
                categoryLinks.push({
                    category_id: categoryIds[categoryKey],
                    policy_or_procedure_id: catalogIds[itemKey],
                    mapping_type: mappingType,
                    student_visible: true,
                    display_order: displayOrder,
                });
                displayOrder += 10;
            }
        }
    }
    await knex("category_policy_mappings").insert(categoryLinks);

    const classificationLinks = [];
    for (const [classificationKey, itemKeys] of Object.entries(classificationMappings)) {
        itemKeys.forEach((itemKey, index) => classificationLinks.push({
            classification_id: classificationIds[classificationKey],
            policy_or_procedure_id: catalogIds[itemKey],
            mapping_type: "suggested",
            display_order: (index + 1) * 10,
        }));
    }
    await knex("classification_policy_mappings").insert(classificationLinks);
}

export async function down(knex) {
    await knex.schema.dropTableIfExists("classification_policy_mappings");
    await knex.schema.dropTableIfExists("special_classifications");
    await knex.schema.dropTableIfExists("category_policy_mappings");
    await knex.schema.dropTableIfExists("policies_and_procedures");
    await knex.schema.dropTableIfExists("concern_categories");
}
