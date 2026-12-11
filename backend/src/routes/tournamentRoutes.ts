import { Router } from "express";
import {
  optionalAuth,
  requireAuth,
  requireTournamentAdmin,
} from "../middleware/authMiddleware.js";
import {
  createAdminTournament,
  cancelTournamentCheckout,
  createTournamentCheckout,
  deleteAdminTournament,
  enrollInTournament,
  getAdminGlobalRule,
  getAdminTournament,
  getAdminTournaments,
  getPublicTournaments,
  getTournamentRefundPreviewHandler,
  updateAdminGlobalRule,
  updateAdminTournament,
  updateAdminTournamentRule,
  verifyTournamentCheckoutSession,
  withdrawFromTournament,
} from "../controllers/tournamentController.js";

export const adminTournamentRouter = Router();
adminTournamentRouter.use(requireTournamentAdmin);
adminTournamentRouter.get("/rules/global", getAdminGlobalRule);
adminTournamentRouter.put("/rules/global", updateAdminGlobalRule);
adminTournamentRouter.get("/", getAdminTournaments);
adminTournamentRouter.get("/:id", getAdminTournament);
adminTournamentRouter.post("/", createAdminTournament);
adminTournamentRouter.put("/:id/rule", updateAdminTournamentRule);
adminTournamentRouter.put("/:id", updateAdminTournament);
adminTournamentRouter.delete("/:id", deleteAdminTournament);

export const publicTournamentRouter = Router();
publicTournamentRouter.get("/", optionalAuth, getPublicTournaments);
publicTournamentRouter.get(
  "/payments/session/:sessionId",
  requireAuth,
  verifyTournamentCheckoutSession
);
publicTournamentRouter.get(
  "/:id/refund-preview",
  requireAuth,
  getTournamentRefundPreviewHandler
);
publicTournamentRouter.post("/:id/checkout", requireAuth, createTournamentCheckout);
publicTournamentRouter.post(
  "/:id/checkout/cancel",
  requireAuth,
  cancelTournamentCheckout
);
publicTournamentRouter.post("/:id/register", requireAuth, enrollInTournament);
publicTournamentRouter.delete("/:id/register", requireAuth, withdrawFromTournament);
