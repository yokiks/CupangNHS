import express from "express";
import {
    getCategoryProcedures,
    getConcernCategories,
    getSpecialClassifications,
} from "../controllers/concernMetadataController.js";
import { authenticate, authorize } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(authenticate);
router.get("/categories", getConcernCategories);
router.get("/categories/:categoryKey/procedures", getCategoryProcedures);
router.get("/special-classifications", authorize(["guidance_counselor"]), getSpecialClassifications);

export default router;
