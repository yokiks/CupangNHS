import express from "express";
import { authenticate, authorizePermission } from "../middleware/authMiddleware.js";
import {
    listSpecializedStaff, getMyAssignedCases, getCaseGrants, grantCaseAccess, revokeCaseAccess,
    getScopedCaseWorkspace, getProcedureCheckpoints, updateProcedureCheckpoint,
    getCaseAudit, recordClientCaseEvent, getOperationalReport, getTrendReport,
} from "../controllers/governanceController.js";
import { requireRolloutFeature } from "../config/features.js";

const router = express.Router();
router.use(authenticate);
router.use(requireRolloutFeature("specializedWorkflow"));

router.get("/staff", authorizePermission("case.grant_access"), listSpecializedStaff);
router.get("/my-cases", getMyAssignedCases);
router.get("/cases/:id/access", authorizePermission("case.grant_access"), getCaseGrants);
router.post("/cases/:id/access", authorizePermission("case.grant_access"), grantCaseAccess);
router.patch("/cases/:id/access/:grantId/revoke", authorizePermission("case.grant_access"), revokeCaseAccess);
router.get("/cases/:id/workspace", getScopedCaseWorkspace);
router.get("/cases/:id/procedures/:procedureKey/checkpoints", getProcedureCheckpoints);
router.patch("/cases/:id/procedures/:procedureKey/checkpoints/:templateId", updateProcedureCheckpoint);
router.get("/cases/:id/audit", getCaseAudit);
router.post("/cases/:id/client-event", recordClientCaseEvent);
router.get("/reports/operational", authorizePermission("report.operational"), getOperationalReport);
router.get("/reports/trends", authorizePermission("report.trends"), getTrendReport);

export default router;
