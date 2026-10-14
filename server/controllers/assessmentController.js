import pool from "../config/db.js";

const SEVERITIES = new Set(["general", "moderate", "high_risk"]);
const CONFIDENTIALITY_LEVELS = new Set(["standard", "restricted", "highly_restricted"]);

const parseIndicators = (value) => {
    if (!value) return [];
    try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) return parsed.filter((item) => typeof item === "string");
    } catch {
        // Preserve older/plain-text assessment data instead of failing the entire case view.
    }
    return [String(value)];
};

const mapAssessment = (row) => row ? ({
    id: row.id,
    concernId: row.concern_id,
    assessorId: row.assessor_id,
    assessorName: row.assessor_first ? `${row.assessor_first} ${row.assessor_last}` : undefined,
    severity: row.severity,
    severityRationale: row.severity_rationale,
    immediateSafetyReviewCompleted: Boolean(row.immediate_safety_review_completed),
    immediateDangerIndicators: parseIndicators(row.immediate_danger_indicators),
    assessmentSummary: row.assessment_summary,
    confidentialityLevel: row.confidentiality_level,
    responseDueAt: row.response_due_at,
    assessedAt: row.assessed_at,
    updatedAt: row.updated_at,
}) : null;

export const getAssessment = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const [concerns] = await conn.query(
            `SELECT c.id, c.lifecycle_stage, c.category, c.title, c.description,
                    c.other_category_detail, cid.additional_information,
                    cid.immediate_danger_response, cid.self_harm_response,
                    cid.violence_threat_response, cid.suspected_abuse_response,
                    cid.urgent_help_response, cid.other_urgent_safety_response,
                    cid.immediate_action_required
             FROM concerns c
             LEFT JOIN concern_intake_details cid ON cid.concern_id = c.id
             WHERE c.id = ? LIMIT 1`,
            [req.params.id]
        );
        if (!concerns.length) return res.status(404).json({ message: "Concern not found." });
        const [rows] = await conn.query(
            `SELECT ca.*, u.first_name AS assessor_first, u.last_name AS assessor_last
             FROM concern_assessments ca
             JOIN users u ON ca.assessor_id = u.id
             WHERE ca.concern_id = ? LIMIT 1`,
            [req.params.id]
        );
        return res.json({
            assessment: mapAssessment(rows[0]),
            lifecycleStage: concerns[0].lifecycle_stage,
            concernContext: {
                category: concerns[0].category,
                title: concerns[0].title,
                description: concerns[0].description,
                otherCategoryDetail: concerns[0].other_category_detail,
                additionalInformation: concerns[0].additional_information,
                immediateActionRequired: Boolean(concerns[0].immediate_action_required),
                safetyResponses: {
                    immediateDanger: concerns[0].immediate_danger_response,
                    selfHarm: concerns[0].self_harm_response,
                    violenceThreat: concerns[0].violence_threat_response,
                    suspectedAbuse: concerns[0].suspected_abuse_response,
                    urgentHelp: concerns[0].urgent_help_response,
                    otherUrgentSafety: concerns[0].other_urgent_safety_response,
                },
            },
        });
    } catch (error) {
        console.error("getAssessment error:", error);
        return res.status(500).json({ message: "Unable to fetch assessment." });
    } finally {
        conn.release();
    }
};

export const saveAssessment = async (req, res) => {
    const {
        severity,
        severityRationale,
        immediateSafetyReviewCompleted,
        immediateDangerIndicators = [],
        assessmentSummary,
        confidentialityLevel,
        responseDueAt,
    } = req.body;

    if (!SEVERITIES.has(severity) || !CONFIDENTIALITY_LEVELS.has(confidentialityLevel)) {
        return res.status(400).json({ message: "Select a valid severity and confidentiality level." });
    }
    if (immediateSafetyReviewCompleted !== true) {
        return res.status(400).json({ message: "Complete the immediate-safety review before saving the assessment." });
    }
    const rationale = String(severityRationale || "").trim();
    const summary = String(assessmentSummary || "").trim();
    if (!rationale || !summary || rationale.length > 5000 || summary.length > 10000) {
        return res.status(400).json({ message: "Assessment summary and severity rationale are required." });
    }
    if (!Array.isArray(immediateDangerIndicators) || immediateDangerIndicators.some((item) => typeof item !== "string" || item.length > 120)) {
        return res.status(400).json({ message: "Immediate-danger indicators are invalid." });
    }
    let dueAt = null;
    if (responseDueAt) {
        dueAt = new Date(responseDueAt);
        if (Number.isNaN(dueAt.getTime())) return res.status(400).json({ message: "Response deadline is invalid." });
    }

    const conn = await pool.getConnection();
    try {
        const [concerns] = await conn.query("SELECT id, status FROM concerns WHERE id = ? LIMIT 1", [req.params.id]);
        if (!concerns.length) return res.status(404).json({ message: "Concern not found." });
        if (concerns[0].status === "deleted") return res.status(409).json({ message: "Archived concerns cannot be assessed." });

        if (severity === "high_risk") {
            const [assignments] = await conn.query(
                "SELECT id FROM concern_assignments WHERE concern_id = ? AND ended_at IS NULL LIMIT 1",
                [req.params.id]
            );
            if (!assignments.length || !dueAt) {
                return res.status(409).json({ message: "High-Risk assessment requires an active authorized assignment and response deadline." });
            }
        }

        await conn.query(
            `INSERT INTO concern_assessments
             (concern_id, assessor_id, severity, severity_rationale,
              immediate_safety_review_completed, immediate_danger_indicators,
              assessment_summary, confidentiality_level, response_due_at, assessed_at)
             VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, NOW())
             ON DUPLICATE KEY UPDATE
                assessor_id = VALUES(assessor_id), severity = VALUES(severity),
                severity_rationale = VALUES(severity_rationale),
                immediate_safety_review_completed = 1,
                immediate_danger_indicators = VALUES(immediate_danger_indicators),
                assessment_summary = VALUES(assessment_summary),
                confidentiality_level = VALUES(confidentiality_level),
                response_due_at = VALUES(response_due_at), assessed_at = NOW(), updated_at = NOW()`,
            [
                req.params.id,
                req.user.id,
                severity,
                rationale,
                JSON.stringify(immediateDangerIndicators),
                summary,
                confidentialityLevel,
                dueAt,
            ]
        );
        await conn.query(
            `UPDATE concerns SET lifecycle_stage = 'assessed', updated_at = NOW()
             WHERE id = ? AND lifecycle_stage IN ('submitted', 'triage')`,
            [req.params.id]
        );
        const [rows] = await conn.query(
            `SELECT ca.*, u.first_name AS assessor_first, u.last_name AS assessor_last
             FROM concern_assessments ca JOIN users u ON ca.assessor_id = u.id
             WHERE ca.concern_id = ? LIMIT 1`,
            [req.params.id]
        );
        return res.json({ assessment: mapAssessment(rows[0]), lifecycleStage: "assessed" });
    } catch (error) {
        console.error("saveAssessment error:", error);
        return res.status(500).json({ message: "Unable to save assessment." });
    } finally {
        conn.release();
    }
};

export const getClassifications = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const [concerns] = await conn.query("SELECT id FROM concerns WHERE id = ? LIMIT 1", [req.params.id]);
        if (!concerns.length) return res.status(404).json({ message: "Concern not found." });
        const [rows] = await conn.query(
            `SELECT csc.id, sc.\`key\`, sc.label, sc.description,
                    csc.classification_reason, csc.classified_at,
                    u.first_name, u.last_name
             FROM concern_special_classifications csc
             JOIN special_classifications sc ON csc.classification_id = sc.id
             JOIN users u ON csc.classified_by = u.id
             WHERE csc.concern_id = ? AND csc.active = 1 ORDER BY sc.id`,
            [req.params.id]
        );
        return res.json({ classifications: rows.map((row) => ({
            id: row.id,
            key: row.key,
            label: row.label,
            description: row.description,
            reason: row.classification_reason,
            classifiedAt: row.classified_at,
            classifiedBy: `${row.first_name} ${row.last_name}`,
        })) });
    } catch (error) {
        console.error("getClassifications error:", error);
        return res.status(500).json({ message: "Unable to fetch classifications." });
    } finally {
        conn.release();
    }
};

export const saveClassifications = async (req, res) => {
    const selections = req.body.classifications;
    if (!Array.isArray(selections)) return res.status(400).json({ message: "Classifications must be an array." });
    const normalized = selections.map((item) => ({ key: String(item.key || "").trim(), reason: String(item.reason || "").trim() }));
    if (normalized.some((item) => !item.key || !item.reason || item.reason.length > 5000)) {
        return res.status(400).json({ message: "Each classification requires a reason." });
    }
    if (new Set(normalized.map((item) => item.key)).size !== normalized.length) {
        return res.status(400).json({ message: "Duplicate classifications are not allowed." });
    }

    const conn = await pool.getConnection();
    let transactionStarted = false;
    try {
        const [concerns] = await conn.query("SELECT id FROM concerns WHERE id = ? LIMIT 1", [req.params.id]);
        if (!concerns.length) return res.status(404).json({ message: "Concern not found." });
        let catalog = [];
        if (normalized.length) {
            const [rows] = await conn.query(
                "SELECT id, `key` FROM special_classifications WHERE active = 1 AND `key` IN (?)",
                [normalized.map((item) => item.key)]
            );
            catalog = rows;
            if (catalog.length !== normalized.length) return res.status(400).json({ message: "One or more classifications are invalid." });
        }
        const idsByKey = Object.fromEntries(catalog.map((row) => [row.key, row.id]));

        await conn.beginTransaction();
        transactionStarted = true;
        await conn.query("UPDATE concern_special_classifications SET active = 0, updated_at = NOW() WHERE concern_id = ?", [req.params.id]);
        for (const item of normalized) {
            await conn.query(
                `INSERT INTO concern_special_classifications
                 (concern_id, classification_id, classified_by, classification_reason, classified_at, active)
                 VALUES (?, ?, ?, ?, NOW(), 1)
                 ON DUPLICATE KEY UPDATE classified_by = VALUES(classified_by),
                    classification_reason = VALUES(classification_reason), classified_at = NOW(),
                    active = 1, updated_at = NOW()`,
                [req.params.id, idsByKey[item.key], req.user.id, item.reason]
            );
        }
        await conn.commit();
        transactionStarted = false;
        req.body = {};
        return getClassifications(req, res);
    } catch (error) {
        if (transactionStarted) await conn.rollback();
        console.error("saveClassifications error:", error);
        return res.status(500).json({ message: "Unable to save classifications." });
    } finally {
        conn.release();
    }
};
