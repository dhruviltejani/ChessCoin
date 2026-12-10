import { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import {
  createTournamentSchema,
  updateTournamentSchema,
} from "../schemas/tournamentSchema.js";
import {
  createTournament,
  deleteTournament,
  getTournamentById,
  listAdminTournaments,
  listPublicTournaments,
  registerPlayerForTournament,
  TournamentServiceError,
  unregisterPlayerFromTournament,
  updateTournamentWithRefunds,
} from "../services/tournamentService.js";
import {
  cancelPendingTournamentCheckout,
  startTournamentCheckout,
  verifyAndSyncCheckoutSession,
} from "../services/tournamentPaymentService.js";
import { publishTournamentUpdate } from "../realtime/tournamentEvents.js";

function handleTournamentError(res: Response, error: unknown, fallbackMsg: string): void {
  if (error instanceof TournamentServiceError) {
    res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
    return;
  }
  console.error(fallbackMsg, error);
  res.status(500).json({
    success: false,
    message: fallbackMsg,
  });
}

export const getAdminTournaments = async (
  _req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const tournaments = await listAdminTournaments();
    res.status(200).json({
      success: true,
      tournaments,
    });
  } catch (error) {
    handleTournamentError(res, error, "Failed to load tournaments");
  }
};

export const getAdminTournament = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const tournament = await getTournamentById(String(req.params.id));
    res.status(200).json({
      success: true,
      tournament,
    });
  } catch (error) {
    handleTournamentError(res, error, "Failed to load tournament");
  }
};

export const createAdminTournament = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const parseResult = createTournamentSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({
        success: false,
        message: parseResult.error.errors[0]?.message || "Invalid tournament configuration",
        errors: parseResult.error.flatten().fieldErrors,
      });
      return;
    }

    const adminId = req.auth?.userId;
    if (!adminId) {
      res.status(401).json({ success: false, message: "Tournament Admin session required" });
      return;
    }

    const tournament = await createTournament(parseResult.data, adminId);
    publishTournamentUpdate({
      action: "created",
      tournamentId: tournament.id,
      tournament,
    });
    res.status(201).json({
      success: true,
      message: `Tournament "${tournament.name}" published successfully`,
      tournament,
    });
  } catch (error) {
    handleTournamentError(res, error, "Failed to publish tournament");
  }
};

export const updateAdminTournament = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const parseResult = updateTournamentSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({
        success: false,
        message: parseResult.error.errors[0]?.message || "Invalid tournament update payload",
        errors: parseResult.error.flatten().fieldErrors,
      });
      return;
    }

    const { tournament, refundedCount } = await updateTournamentWithRefunds(
      String(req.params.id),
      parseResult.data
    );
    publishTournamentUpdate({
      action: "updated",
      tournamentId: tournament.id,
      tournament,
    });
    const message =
      tournament.status === "cancelled" && refundedCount > 0
        ? `Tournament "${tournament.name}" cancelled and refunded ${refundedCount} paid player(s) via Stripe.`
        : tournament.status === "cancelled"
          ? `Tournament "${tournament.name}" cancelled.`
          : `Tournament "${tournament.name}" updated`;

    res.status(200).json({
      success: true,
      refundedCount,
      message,
      tournament,
    });
  } catch (error) {
    handleTournamentError(res, error, "Failed to update tournament");
  }
};

export const deleteAdminTournament = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const deletedId = String(req.params.id);
    const { refundedCount } = await deleteTournament(deletedId);
    publishTournamentUpdate({
      action: "deleted",
      tournamentId: deletedId,
    });
    res.status(200).json({
      success: true,
      refundedCount,
      message:
        refundedCount > 0
          ? `Tournament deleted and refunded ${refundedCount} paid player(s) via Stripe.`
          : "Tournament deleted successfully",
    });
  } catch (error) {
    handleTournamentError(res, error, "Failed to delete tournament");
  }
};

export const getPublicTournaments = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.role === "player" ? req.auth.userId : null;
    const tournaments = await listPublicTournaments(userId);
    res.status(200).json({
      success: true,
      tournaments,
    });
  } catch (error) {
    handleTournamentError(res, error, "Failed to load tournaments");
  }
};

export const enrollInTournament = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    if (!req.auth?.userId) {
      res.status(401).json({ success: false, message: "Please sign in to register" });
      return;
    }
    if (req.auth.role === "tournament_admin") {
      res.status(403).json({
        success: false,
        message: "Switch to a player account to enroll in tournaments",
      });
      return;
    }

    const tournament = await registerPlayerForTournament(
      String(req.params.id),
      req.auth.userId
    );
    publishTournamentUpdate({
      action: "registered",
      tournamentId: tournament.id,
      registeredPlayers: tournament.registeredPlayers,
    });
    res.status(200).json({
      success: true,
      message: `Successfully registered for ${tournament.name}`,
      tournament,
    });
  } catch (error) {
    handleTournamentError(res, error, "Failed to register for tournament");
  }
};

export const createTournamentCheckout = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    if (!req.auth?.userId) {
      res.status(401).json({ success: false, message: "Please sign in to pay and register" });
      return;
    }
    if (req.auth.role === "tournament_admin") {
      res.status(403).json({
        success: false,
        message: "Switch to a player account to enroll in tournaments",
      });
      return;
    }

    const checkout = await startTournamentCheckout({
      tournamentId: String(req.params.id),
      userId: req.auth.userId,
      userEmail: req.auth.email,
      originHeader:
        typeof req.headers.origin === "string" ? req.headers.origin : undefined,
    });

    res.status(200).json({
      success: true,
      checkoutUrl: checkout.checkoutUrl,
      sessionId: checkout.sessionId,
      amountMinor: checkout.amountMinor,
      currency: checkout.currency,
    });
  } catch (error) {
    handleTournamentError(res, error, "Failed to initiate tournament checkout");
  }
};

export const cancelTournamentCheckout = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    if (!req.auth?.userId) {
      res.status(401).json({ success: false, message: "Please sign in" });
      return;
    }
    if (req.auth.role === "tournament_admin") {
      res.status(403).json({
        success: false,
        message: "Switch to a player account to manage tournament registrations",
      });
      return;
    }

    await cancelPendingTournamentCheckout(String(req.params.id), req.auth.userId);
    res.status(200).json({
      success: true,
      message: "Checkout session cancelled",
    });
  } catch (error) {
    handleTournamentError(res, error, "Failed to cancel checkout session");
  }
};

export const verifyTournamentCheckoutSession = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    if (!req.auth?.userId) {
      res.status(401).json({ success: false, message: "Please sign in to verify payment" });
      return;
    }
    if (req.auth.role === "tournament_admin") {
      res.status(403).json({
        success: false,
        message: "Switch to a player account to manage tournament registrations",
      });
      return;
    }

    const result = await verifyAndSyncCheckoutSession(
      String(req.params.sessionId),
      req.auth.userId
    );
    res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    handleTournamentError(res, error, "Failed to verify payment session");
  }
};

export const withdrawFromTournament = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    if (!req.auth?.userId) {
      res.status(401).json({ success: false, message: "Please sign in to manage registration" });
      return;
    }
    if (req.auth.role === "tournament_admin") {
      res.status(403).json({
        success: false,
        message: "Switch to a player account to manage tournament registrations",
      });
      return;
    }

    const { tournament, refunded, refundId } = await unregisterPlayerFromTournament(
      String(req.params.id),
      req.auth.userId
    );
    publishTournamentUpdate({
      action: "withdrawn",
      tournamentId: tournament.id,
      registeredPlayers: tournament.registeredPlayers,
    });
    res.status(200).json({
      success: true,
      refunded,
      ...(refundId ? { refundId } : {}),
      message: refunded
        ? `Withdrew registration from ${tournament.name}. Your Stripe refund has been initiated.`
        : `Withdrew registration from ${tournament.name}`,
      tournament,
    });
  } catch (error) {
    handleTournamentError(res, error, "Failed to withdraw from tournament");
  }
};
