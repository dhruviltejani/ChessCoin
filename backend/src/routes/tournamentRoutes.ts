import { Router } from "express";
import {
  optionalAuth,
  requireAuth,
  requireTournamentAdmin,
} from "../middleware/authMiddleware.js";
import {
  createAdminTournament,
  deleteAdminTournament,
  enrollInTournament,
  getAdminTournament,
  getAdminTournaments,
  getPublicTournaments,
  updateAdminTournament,
  withdrawFromTournament,
} from "../controllers/tournamentController.js";

export const adminTournamentRouter = Router();
adminTournamentRouter.use(requireTournamentAdmin);
adminTournamentRouter.get("/", getAdminTournaments);
adminTournamentRouter.get("/:id", getAdminTournament);
adminTournamentRouter.post("/", createAdminTournament);
adminTournamentRouter.put("/:id", updateAdminTournament);
adminTournamentRouter.delete("/:id", deleteAdminTournament);

export const publicTournamentRouter = Router();
publicTournamentRouter.get("/", optionalAuth, getPublicTournaments);
publicTournamentRouter.post("/:id/register", requireAuth, enrollInTournament);
publicTournamentRouter.delete("/:id/register", requireAuth, withdrawFromTournament);
