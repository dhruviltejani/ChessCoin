import { Router } from "express";
import {
  registerUser,
  checkHandleAvailability,
  checkEmailAvailability,
  googleAuth,
  loginUser,
  loginTournamentAdmin,
  forgotPassword,
  verifyResetToken,
  resetPassword,
  getCurrentUser,
} from "../controllers/authController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();

router.get("/me", requireAuth, getCurrentUser);
router.get("/check-handle", checkHandleAvailability);
router.get("/check-email", checkEmailAvailability);
router.post("/register", registerUser);
router.post("/signup", registerUser); // Alias for signup
router.post("/login", loginUser);
router.post("/signin", loginUser); // Alias for login
router.post("/admin/login", loginTournamentAdmin);
router.post("/google", googleAuth);
router.post("/forgot-password", forgotPassword);
router.get("/verify-reset-token", verifyResetToken);
router.post("/reset-password", resetPassword);

export default router;


