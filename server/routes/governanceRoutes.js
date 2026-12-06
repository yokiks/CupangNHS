import express from "express";
import { authenticate, authorizePermission } from "../middleware/authMiddleware.js";
import {
    listSpecializedStaff, getMyAssignedCases, getCaseGrants, grantCaseAccess, revokeCaseAccess,
    getScopedCaseWorkspace, getProcedureCheckpoints, updateProcedureCheckpoint,
    getCaseAudit, recordClientCaseEvent, getOperationalReport, getTrendReport,
} from "../controllers/governanceController.js";
import { requireRolloutFeature, rolloutFeatures } from "../config/features.js";

const router = express.Router();
router.use(authenticate);
// Specialized-staff features (advisers, CPC, school head, and similar roles)
// can be switched off with FEATURE_SPECIALIZED_WORKFLOW=false. The procedure
// checklist, audit trail, and print logging are part of the counselor's own
// workflow (closure depends on the checklist), so they always stay available.
const specialized = requireRolloutFeature("specializedWorkflow");

// The counselor's case screen asks for these lists on every case. When the
// feature is off they answer with empty lists instead of an error.
const emptyWhenDisabled = body => (req, res, next) =>
    rolloutFeatures().specializedWorkflow ? next() : res.json({ ...body, specializedWorkflowEnabled: false });

router.get("/staff", authorizePermission("case.grant_access"), emptyWhenDisabled({ staff: [] }), listSpecializedStaff);
router.get("/my-cases", specialized, getMyAssignedCases);
router.get("/cases/:id/access", authorizePermission("case.grant_access"), emptyWhenDisabled({ grants: [] }), getCaseGrants);
router.post("/cases/:id/access", specialized, authorizePermission("case.grant_access"), grantCaseAccess);
router.patch("/cases/:id/access/:grantId/revoke", specialized, authorizePermission("case.grant_access"), revokeCaseAccess);
router.get("/cases/:id/workspace", specialized, getScopedCaseWorkspace);
router.get("/reports/operational", specialized, authorizePermission("report.operational"), getOperationalReport);
router.get("/reports/trends", specialized, authorizePermission("report.trends"), getTrendReport);

router.get("/cases/:id/procedures/:procedureKey/checkpoints", getProcedureCheckpoints);
router.patch("/cases/:id/procedures/:procedureKey/checkpoints/:templateId", updateProcedureCheckpoint);
router.get("/cases/:id/audit", getCaseAudit);
router.post("/cases/:id/client-event", recordClientCaseEvent);

export default router;
