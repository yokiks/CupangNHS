import pool from "../config/db.js";

const DECISIONS = new Set(["confirmed", "removed", "completed"]);

const mapProcedure = (row) => ({
    id: row.id,
    key: row.key,
    name: row.name,
    type: row.type,
    referenceCode: row.reference_code,
    internalDescription: row.internal_description,
    source: row.source,
    suggestionType: row.suggestion_type || null,
    decision: row.decision || "suggested",
    decisionReason: row.decision_reason || null,
    decidedBy: row.decided_by || null,
    decidedAt: row.decided_at || null,
});

async function loadProcedureWorkspace(conn, concernId) {
    const [concerns] = await conn.query(
        "SELECT id, category_id FROM concerns WHERE id = ? LIMIT 1",
        [concernId]
    );
    if (!concerns.length) return null;

    const [categoryRows] = await conn.query(
        `SELECT pp.id, pp.\`key\`, pp.name, pp.type, pp.reference_code, pp.internal_description,
                'category_suggestion' AS source, cpm.mapping_type AS suggestion_type
         FROM category_policy_mappings cpm
         JOIN policies_and_procedures pp ON cpm.policy_or_procedure_id = pp.id
         WHERE cpm.category_id = ? AND pp.active = 1`,
        [concerns[0].category_id]
    );
    const [classificationRows] = await conn.query(
        `SELECT DISTINCT pp.id, pp.\`key\`, pp.name, pp.type, pp.reference_code, pp.internal_description,
                'classification_suggestion' AS source, cpm.mapping_type AS suggestion_type
         FROM concern_special_classifications csc
         JOIN classification_policy_mappings cpm ON csc.classification_id = cpm.classification_id
         JOIN policies_and_procedures pp ON cpm.policy_or_procedure_id = pp.id
         WHERE csc.concern_id = ? AND csc.active = 1 AND pp.active = 1`,
        [concernId]
    );
    const suggestions = new Map();
    for (const row of [...categoryRows, ...classificationRows]) {
        if (!suggestions.has(Number(row.id))) suggestions.set(Number(row.id), row);
    }

    const [savedRows] = await conn.query(
        `SELECT cp.policy_or_procedure_id, cp.source, cp.decision, cp.decision_reason,
                cp.decided_by, cp.decided_at,
                pp.id, pp.\`key\`, pp.name, pp.type, pp.reference_code, pp.internal_description
         FROM concern_procedures cp
         JOIN policies_and_procedures pp ON cp.policy_or_procedure_id = pp.id
         WHERE cp.concern_id = ?`,
        [concernId]
    );
    for (const saved of savedRows) {
        const suggested = suggestions.get(Number(saved.id));
        suggestions.set(Number(saved.id), { ...suggested, ...saved, suggestion_type: suggested?.suggestion_type || null });
    }

    const [catalogRows] = await conn.query(
        `SELECT id, \`key\`, name, type, reference_code, internal_description
         FROM policies_and_procedures WHERE active = 1 ORDER BY type, name`
    );
    return {
        procedures: [...suggestions.values()].map(mapProcedure).sort((a, b) => a.name.localeCompare(b.name)),
        availableProcedures: catalogRows.map((row) => ({
            id: row.id,
            key: row.key,
            name: row.name,
            type: row.type,
            referenceCode: row.reference_code,
            internalDescription: row.internal_description,
        })),
    };
}

export const getProcedures = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const workspace = await loadProcedureWorkspace(conn, req.params.id);
        if (!workspace) return res.status(404).json({ message: "Concern not found." });
        return res.json(workspace);
    } catch (error) {
        console.error("getProcedures error:", error);
        return res.status(500).json({ message: "Unable to fetch procedures." });
    } finally {
        conn.release();
    }
};

export const saveProcedureDecision = async (req, res) => {
    const procedureKey = String(req.body.procedureKey || "").trim();
    const decision = String(req.body.decision || "").trim();
    const reason = String(req.body.reason || "").trim();
    if (!procedureKey || !DECISIONS.has(decision) || reason.length > 5000) {
        return res.status(400).json({ message: "Select a valid procedure decision." });
    }

    const conn = await pool.getConnection();
    try {
        const [concerns] = await conn.query("SELECT id, category_id FROM concerns WHERE id = ? LIMIT 1", [req.params.id]);
        if (!concerns.length) return res.status(404).json({ message: "Concern not found." });
        const [procedures] = await conn.query(
            "SELECT id, `key` FROM policies_and_procedures WHERE `key` = ? AND active = 1 LIMIT 1",
            [procedureKey]
        );
        if (!procedures.length) return res.status(400).json({ message: "Procedure not found." });
        const procedureId = procedures[0].id;

        if (decision === "completed") {
            const [missing] = await conn.query(
                `SELECT pct.id FROM procedure_checkpoint_templates pct
                 LEFT JOIN concern_procedure_checkpoints cpc
                   ON cpc.template_id = pct.id AND cpc.concern_id = ? AND cpc.completed = 1
                 WHERE pct.policy_or_procedure_id = ? AND pct.required_for_closure = 1 AND cpc.id IS NULL`,
                [req.params.id, procedureId]
            );
            if (missing.length) {
                return res.status(409).json({ message: "Complete all required procedure checkpoints before marking this procedure completed.", missingCheckpointCount: missing.length });
            }
        }

        const [categoryMappings] = await conn.query(
            "SELECT mapping_type FROM category_policy_mappings WHERE category_id = ? AND policy_or_procedure_id = ? LIMIT 1",
            [concerns[0].category_id, procedureId]
        );
        const [classificationMappings] = await conn.query(
            `SELECT cpm.mapping_type
             FROM concern_special_classifications csc
             JOIN classification_policy_mappings cpm ON csc.classification_id = cpm.classification_id
             WHERE csc.concern_id = ? AND csc.active = 1 AND cpm.policy_or_procedure_id = ? LIMIT 1`,
            [req.params.id, procedureId]
        );
        const source = categoryMappings.length
            ? "category_suggestion"
            : classificationMappings.length ? "classification_suggestion" : "manual";
        const overridingSuggestion = source !== "manual" && decision === "removed";
        if ((overridingSuggestion || source === "manual") && !reason) {
            return res.status(400).json({ message: "A reason is required when removing a suggestion or adding a manual procedure." });
        }

        await conn.query(
            `INSERT INTO concern_procedures
             (concern_id, policy_or_procedure_id, source, decision, decision_reason, decided_by, decided_at)
             VALUES (?, ?, ?, ?, ?, ?, NOW())
             ON DUPLICATE KEY UPDATE source = VALUES(source), decision = VALUES(decision),
                decision_reason = VALUES(decision_reason), decided_by = VALUES(decided_by),
                decided_at = NOW(), updated_at = NOW()`,
            [req.params.id, procedureId, source, decision, reason || null, req.user.id]
        );
        const workspace = await loadProcedureWorkspace(conn, req.params.id);
        return res.json(workspace);
    } catch (error) {
        console.error("saveProcedureDecision error:", error);
        return res.status(500).json({ message: "Unable to save procedure decision." });
    } finally {
        conn.release();
    }
};
