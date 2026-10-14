import express from "express";
import { authenticate, authorize } from "../middleware/authMiddleware.js";
import { getMyFollowUps } from "../controllers/followUpController.js";

const router = express.Router();
router.use(authenticate);
router.get("/my", authorize(["guidance_counselor"]), getMyFollowUps);
export default router;
