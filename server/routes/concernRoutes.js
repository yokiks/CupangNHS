import express from "express";
import multer from "multer";
import {
    createConcern,
    getConcerns,
    updateConcernStatus,
    deleteConcern,
    generateConcernReport,
    getFlaggedStudents,
    downloadConcernAttachment,
    getUrgentAlerts,
    acknowledgeUrgentAlert,
} from "../controllers/concernController.js";
import {
    saveConcernReport,
    getConcernReport,
} from "../controllers/reportController.js";
import { authenticate, authorize } from "../middleware/authMiddleware.js";
import { addClient, removeClient } from "../services/sseManager.js";
import { getAssessment, saveAssessment, getClassifications, saveClassifications } from "../controllers/assessmentController.js";
import { getAssignableUsers, getAssignments, createAssignment, endAssignment } from "../controllers/assignmentController.js";
import { getProcedures, saveProcedureDecision } from "../controllers/procedureController.js";
import { getInterventions, createIntervention, updateIntervention } from "../controllers/interventionController.js";
import { getReferrals, createReferral, updateReferral } from "../controllers/referralController.js";
import { getCoordination, createCoordination, updateCoordination, notifyParentWithCoordination } from "../controllers/coordinationController.js";
import { getConcernFollowUps, createFollowUp, updateFollowUp, completeFollowUp, respondToFollowUp } from "../controllers/followUpController.js";
import { getConcernMessages, postConcernMessage } from "../controllers/messageController.js";
import { requireMutableConcern } from "../middleware/caseLifecycleMiddleware.js";
import { auditJson } from "../services/auditService.js";
import {
    getCaseDisposition, reviewClosure, closeConcern, reopenConcern,
    requestWithdrawal, decideWithdrawal, archiveConcern, unarchiveConcern,
} from "../controllers/caseDispositionController.js";

const CONCERN_FILE_TYPES = new Map([
    [".jpg", ["image/jpeg"]],
    [".jpeg", ["image/jpeg"]],
    [".png", ["image/png"]],
    [".pdf", ["application/pdf"]],
    [".doc", ["application/msword"]],
    [".docx", ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"]],
]);

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 10 },
    fileFilter: (req, file, callback) => {
        const dotIndex = file.originalname.lastIndexOf(".");
        const extension = dotIndex >= 0 ? file.originalname.slice(dotIndex).toLowerCase() : "";
        const acceptedMimeTypes = CONCERN_FILE_TYPES.get(extension);
        if (!acceptedMimeTypes?.includes(file.mimetype)) {
            return callback(new multer.MulterError("LIMIT_UNEXPECTED_FILE", file.fieldname));
        }
        return callback(null, true);
    },
});

const uploadConcernFiles = (req, res, next) => {
    upload.array("files")(req, res, (error) => {
        if (!error) return next();
        if (error.code === "LIMIT_FILE_SIZE") {
            return res.status(400).json({ message: "Each attachment must not exceed 10 MB." });
        }
        if (error.code === "LIMIT_FILE_COUNT") {
            return res.status(400).json({ message: "A maximum of 10 attachments is allowed." });
        }
        if (error.code === "LIMIT_UNEXPECTED_FILE") {
            return res.status(400).json({ message: "Attachments must be JPG, JPEG, PNG, PDF, DOC, or DOCX files with a matching file type." });
        }
        return next(error);
    });
};

const router = express.Router();

router.get("/events", authenticate, (req, res) => {
    res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
    });
    res.write(":\n\n");

    res._sseRole = req.user.role;
    addClient(req.user.id, res);

    const heartbeat = setInterval(() => {
        res.write(":\n\n");
    }, 30000);

    req.on("close", () => {
        clearInterval(heartbeat);
        removeClient(req.user.id, res);
    });
});

router.use(authenticate);

router
    .route("/")
    .get(getConcerns)
    .post(authorize(["student", "guidance_counselor"]), uploadConcernFiles, createConcern);

router.get("/report", authorize(["guidance_counselor"]), auditJson("case_export", "overall_report"), generateConcernReport);
router.get("/flagged-students", authorize(["guidance_counselor"]), getFlaggedStudents);
router.get("/urgent-alerts", authorize(["guidance_counselor"]), getUrgentAlerts);
router.patch("/urgent-alerts/:alertId/acknowledge", authorize(["guidance_counselor"]), acknowledgeUrgentAlert);
router.get("/assignees", authorize(["guidance_counselor"]), getAssignableUsers);

router
    .route("/:id/assessment")
    .get(authorize(["guidance_counselor"]), auditJson("case_view", "assessment"), getAssessment)
    .put(authorize(["guidance_counselor"]), requireMutableConcern, auditJson("assessment_changed", "assessment"), saveAssessment);
router
    .route("/:id/assignments")
    .get(authorize(["guidance_counselor"]), getAssignments)
    .post(authorize(["guidance_counselor"]), requireMutableConcern, auditJson("assignment_created", "assignment"), createAssignment);
router.patch("/:id/assignments/:assignmentId/end", authorize(["guidance_counselor"]), requireMutableConcern, auditJson("assignment_ended", "assignment"), endAssignment);
router
    .route("/:id/classifications")
    .get(authorize(["guidance_counselor"]), getClassifications)
    .put(authorize(["guidance_counselor"]), requireMutableConcern, auditJson("classification_changed", "classification"), saveClassifications);
router
    .route("/:id/procedures")
    .get(authorize(["guidance_counselor"]), getProcedures)
    .put(authorize(["guidance_counselor"]), requireMutableConcern, auditJson("procedure_changed", "procedure"), saveProcedureDecision);
router
    .route("/:id/interventions")
    .get(authorize(["guidance_counselor"]), getInterventions)
    .post(authorize(["guidance_counselor"]), requireMutableConcern, auditJson("intervention_created", "intervention"), createIntervention);
router.patch("/:id/interventions/:interventionId", authorize(["guidance_counselor"]), requireMutableConcern, auditJson("intervention_changed", "intervention"), updateIntervention);
router
    .route("/:id/referrals")
    .get(authorize(["guidance_counselor"]), getReferrals)
    .post(authorize(["guidance_counselor"]), requireMutableConcern, auditJson("referral_created", "referral"), createReferral);
router.patch("/:id/referrals/:referralId", authorize(["guidance_counselor"]), requireMutableConcern, auditJson("referral_changed", "referral"), updateReferral);
router
    .route("/:id/coordination")
    .get(authorize(["guidance_counselor"]), getCoordination)
    .post(authorize(["guidance_counselor"]), requireMutableConcern, auditJson("coordination_created", "coordination"), createCoordination);
router.patch("/:id/coordination/:coordinationId", authorize(["guidance_counselor"]), requireMutableConcern, auditJson("coordination_changed", "coordination"), updateCoordination);
router
    .route("/:id/follow-ups")
    .get(authorize(["student", "guidance_counselor"]), getConcernFollowUps)
    .post(authorize(["guidance_counselor"]), requireMutableConcern, auditJson("follow_up_created", "follow_up"), createFollowUp);
router.patch("/:id/follow-ups/:followUpId", authorize(["guidance_counselor"]), requireMutableConcern, auditJson("follow_up_changed", "follow_up"), updateFollowUp);
router.post("/:id/follow-ups/:followUpId/complete", authorize(["guidance_counselor"]), requireMutableConcern, auditJson("follow_up_completed", "follow_up"), completeFollowUp);
router.post("/:id/follow-ups/:followUpId/response", authorize(["student"]), auditJson("follow_up_student_response", "follow_up"), respondToFollowUp);
router
    .route("/:id/messages")
    .get(authorize(["student", "guidance_counselor"]), getConcernMessages)
    .post(authorize(["student", "guidance_counselor"]), uploadConcernFiles, auditJson("message_posted", "message"), postConcernMessage);
router.get("/:id/disposition", getCaseDisposition);
router.post("/:id/closure-review", authorize(["guidance_counselor"]), auditJson("closure_reviewed", "closure_review"), reviewClosure);
router.post("/:id/close", authorize(["guidance_counselor"]), auditJson("case_closed", "closure"), closeConcern);
router.post("/:id/reopen", authorize(["guidance_counselor"]), auditJson("case_reopened", "reopening"), reopenConcern);
router.post("/:id/withdrawal-request", authorize(["student"]), auditJson("withdrawal_requested", "withdrawal"), requestWithdrawal);
router.patch("/:id/withdrawal-request/:requestId", authorize(["guidance_counselor"]), auditJson("withdrawal_decided", "withdrawal"), decideWithdrawal);
router.post("/:id/archive", authorize(["guidance_counselor"]), auditJson("record_archived", "archive"), archiveConcern);
router.post("/:id/unarchive", authorize(["guidance_counselor"]), auditJson("record_unarchived", "archive"), unarchiveConcern);

router
    .route("/:id/report")
    .get(auditJson("case_view", "case_report"), getConcernReport)
    .put(authorize(["guidance_counselor"]), requireMutableConcern, auditJson("case_report_changed", "case_report"), saveConcernReport);

router.post("/:id/notify-parent", authorize(["guidance_counselor"]), requireMutableConcern, auditJson("parent_disclosure", "coordination"), notifyParentWithCoordination);
router.patch("/:id/restore", authorize(["guidance_counselor"]), unarchiveConcern);
router.get("/:id/attachments/:attachmentId", downloadConcernAttachment);

router
    .route("/:id")
    .patch(authorize(["guidance_counselor"]), requireMutableConcern, updateConcernStatus)
    .delete(authorize(["guidance_counselor"]), deleteConcern);

export default router;
