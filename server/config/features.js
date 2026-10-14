const enabled = (name, defaultValue = true) => {
    const value = process.env[name];
    if (value == null || value === "") return defaultValue;
    return !["0", "false", "off", "disabled"].includes(String(value).trim().toLowerCase());
};

export const rolloutFeatures = () => ({
    studentConcernIntake: enabled("FEATURE_STUDENT_CONCERN_INTAKE", true),
    specializedWorkflow: enabled("FEATURE_SPECIALIZED_WORKFLOW", true),
});

export const requireRolloutFeature = feature => (req, res, next) => {
    if (rolloutFeatures()[feature]) return next();
    return res.status(503).json({ message: "This workflow is temporarily unavailable during the controlled rollout." });
};

