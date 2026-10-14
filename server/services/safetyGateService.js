export const SAFETY_RESPONSE_VALUES = new Set(["yes", "no", "unsure", "prefer_to_explain"]);

export const SAFETY_QUESTIONS = [
    { key: "immediateDanger", column: "immediate_danger_response" },
    { key: "selfHarm", column: "self_harm_response" },
    { key: "violenceThreat", column: "violence_threat_response" },
    { key: "suspectedAbuse", column: "suspected_abuse_response" },
    { key: "urgentHelp", column: "urgent_help_response" },
    { key: "otherUrgentSafety", column: "other_urgent_safety_response" },
];

export function parseSafetyResponses(rawValue) {
    let value = rawValue;
    if (typeof rawValue === "string") {
        try {
            value = JSON.parse(rawValue);
        } catch {
            throw new Error("Complete all immediate-safety questions before submitting.");
        }
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("Complete all immediate-safety questions before submitting.");
    }

    const responses = {};
    for (const question of SAFETY_QUESTIONS) {
        const answer = String(value[question.key] || "").trim();
        if (!SAFETY_RESPONSE_VALUES.has(answer)) {
            throw new Error("Complete all immediate-safety questions using one of the available answers.");
        }
        responses[question.key] = answer;
    }

    const triggeringIndicators = SAFETY_QUESTIONS
        .filter((question) => responses[question.key] === "yes")
        .map((question) => question.key);

    return {
        responses,
        triggeringIndicators,
        immediateActionRequired: triggeringIndicators.length > 0,
    };
}

export async function saveIntakeDetails(conn, concernId, intake) {
    const responseColumns = Object.fromEntries(
        SAFETY_QUESTIONS.map((question) => [question.column, intake.safety.responses[question.key]])
    );
    await conn.query(
        `INSERT INTO concern_intake_details
         (concern_id, incident_occurred_at, incident_location, additional_information,
          immediate_danger_response, self_harm_response, violence_threat_response,
          suspected_abuse_response, urgent_help_response, other_urgent_safety_response,
          immediate_action_required, safety_gate_triggered_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            concernId,
            intake.incidentOccurredAt,
            intake.incidentLocation,
            intake.additionalInformation,
            responseColumns.immediate_danger_response,
            responseColumns.self_harm_response,
            responseColumns.violence_threat_response,
            responseColumns.suspected_abuse_response,
            responseColumns.urgent_help_response,
            responseColumns.other_urgent_safety_response,
            intake.safety.immediateActionRequired ? 1 : 0,
            intake.safety.immediateActionRequired ? new Date() : null,
        ]
    );
}

export async function createUrgentAlert(conn, concernId, triggeringIndicators) {
    const [result] = await conn.query(
        `INSERT INTO urgent_alerts
         (concern_id, alert_type, recipient_role, triggering_indicators)
         VALUES (?, 'safety_gate', 'guidance_counselor', ?)`,
        [concernId, JSON.stringify(triggeringIndicators)]
    );
    return result.insertId;
}
