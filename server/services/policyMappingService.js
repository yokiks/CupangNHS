const mapCategory = (row) => ({
    id: row.id,
    key: row.key,
    label: row.label,
    groupKey: row.group_key,
    groupLabel: row.group_label,
    studentDescription: row.student_description,
    requiresOtherDetail: Boolean(row.requires_other_detail),
    displayOrder: Number(row.display_order),
    active: Boolean(row.active),
});

const mapCatalogItem = (row) => ({
    id: row.id,
    key: row.key,
    name: row.name,
    type: row.type,
    referenceCode: row.reference_code,
    studentShortText: row.student_short_text,
    internalDescription: row.internal_description,
    mappingType: row.mapping_type,
    studentVisible: row.student_visible === undefined ? undefined : Boolean(row.student_visible),
    displayOrder: Number(row.display_order || 0),
});

export const listActiveCategories = async (conn) => {
    const [rows] = await conn.query(
        `SELECT id, \`key\`, label, group_key, group_label, student_description,
                requires_other_detail, display_order, active
         FROM concern_categories
         WHERE active = 1
         ORDER BY display_order, id`
    );
    return rows.map(mapCategory);
};

export const listLegacyCategories = async (conn) => {
    const [rows] = await conn.query(
        `SELECT id, \`key\`, label, group_key, group_label, student_description,
                requires_other_detail, display_order, active
         FROM concern_categories
         WHERE active = 0
         ORDER BY display_order, id`
    );
    return rows.map(mapCategory);
};

export const findCategoryByKey = async (conn, key, { activeOnly = false } = {}) => {
    const params = [key];
    let query = `SELECT id, \`key\`, label, group_key, group_label, student_description,
                        requires_other_detail, display_order, active
                 FROM concern_categories
                 WHERE \`key\` = ?`;
    if (activeOnly) query += " AND active = 1";
    query += " LIMIT 1";
    const [rows] = await conn.query(query, params);
    return rows[0] ? mapCategory(rows[0]) : null;
};

export const getCategoryPolicyMapping = async (conn, categoryKey, { studentOnly = false } = {}) => {
    const category = await findCategoryByKey(conn, categoryKey);
    if (!category) return null;

    const params = [category.id];
    let query = `SELECT pp.id, pp.\`key\`, pp.name, pp.type, pp.reference_code,
                        pp.student_short_text, pp.internal_description,
                        cpm.mapping_type, cpm.student_visible, cpm.display_order
                 FROM category_policy_mappings cpm
                 JOIN policies_and_procedures pp ON pp.id = cpm.policy_or_procedure_id
                 WHERE cpm.category_id = ? AND pp.active = 1`;
    if (studentOnly) query += " AND cpm.student_visible = 1";
    query += " ORDER BY cpm.display_order, pp.id";

    const [rows] = await conn.query(query, params);
    const policiesAndProcedures = rows.map(mapCatalogItem).map((item) => {
        if (!studentOnly) return item;
        const { internalDescription, ...studentSafeItem } = item;
        return studentSafeItem;
    });
    return { category, policiesAndProcedures };
};

export const listSpecialClassifications = async (conn) => {
    const [classificationRows] = await conn.query(
        `SELECT id, \`key\`, label, description
         FROM special_classifications
         WHERE active = 1
         ORDER BY id`
    );

    if (!classificationRows.length) return [];
    const ids = classificationRows.map((row) => row.id);
    const [mappingRows] = await conn.query(
        `SELECT cpm.classification_id, pp.id, pp.\`key\`, pp.name, pp.type,
                pp.reference_code, pp.student_short_text, pp.internal_description,
                cpm.mapping_type, cpm.display_order
         FROM classification_policy_mappings cpm
         JOIN policies_and_procedures pp ON pp.id = cpm.policy_or_procedure_id
         WHERE cpm.classification_id IN (?) AND pp.active = 1
         ORDER BY cpm.classification_id, cpm.display_order`,
        [ids]
    );

    return classificationRows.map((classification) => ({
        id: classification.id,
        key: classification.key,
        label: classification.label,
        description: classification.description,
        policiesAndProcedures: mappingRows
            .filter((mapping) => Number(mapping.classification_id) === Number(classification.id))
            .map(mapCatalogItem),
    }));
};

export const listGlobalPolicyReferences = async (conn) => {
    const [rows] = await conn.query(
        `SELECT id, \`key\`, name, type, reference_code, student_short_text,
                internal_description, 0 AS display_order
         FROM policies_and_procedures
         WHERE active = 1 AND \`key\` = 'ra_10173'
         ORDER BY id`
    );
    return rows.map(mapCatalogItem);
};
