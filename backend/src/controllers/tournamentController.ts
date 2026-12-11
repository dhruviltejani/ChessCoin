import { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import {
  createTournamentSchema,
  globalRefundRuleSchema,
  updateTournamentRuleSchema,
  updateTournamentSchema,
} from "../schemas/tournamentSchema.js";
import {
  createTournament,
  deleteTournament,
  getGlobalRefundRule,
  getTournamentById,
  getTournamentRefundPreview,
  listAdminTournaments,
  listPublicTournaments,
  registerPlayerForTournament,
  TournamentServiceError,
  unregisterPlayerFromTournament,
  updateGlobalRefundRule,
  updateTournamentRefundRule,
  updateTournamentWithRefunds,
} from "../services/tournamentService.js";
import {
  cancelPendingTournamentCheckout,
  startTournamentCheckout,
  verifyAndSyncCheckoutSession,
} from "../services/tournamentPaymentService.js";
import { publishTournamentUpdate } from "../realtime/tournamentEvents.js";

function formatMinorAmount(amountMinor: number, currency = "inr"): string {
  const major = amountMinor / 100;
  const isWhole = amountMinor % 100 === 0;
  const formatted = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(major);
  return currency.toLowerCase() === "inr" ? `₹${formatted}` : `${formatted} ${currency.toUpperCase()}`;
}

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

export const getAdminGlobalRule = async (
  _req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const rule = await getGlobalRefundRule();
    res.status(200).json({
      success: true,
      rule,
    });
  } catch (error) {
    handleTournamentError(res, error, "Failed to load tournament refund rule");
  }
};

export const updateAdminGlobalRule = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const parseResult = globalRefundRuleSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({
        success: false,
        message: parseResult.error.errors[0]?.message || "Invalid refund rule configuration",
        errors: parseResult.error.flatten().fieldErrors,
      });
      return;
    }

    const adminId = req.auth?.userId;
    if (!adminId) {
      res.status(401).json({ success: false, message: "Tournament Admin session required" });
      return;
    }

    const rule = await updateGlobalRefundRule(parseResult.data, adminId);
    publishTournamentUpdate({
      action: "rules_updated",
      tournamentId: "global",
    });

    res.status(200).json({
      success: true,
      message: `Global refund rule saved (Full <= ${rule.fullRefundMinutes}m, Half <= ${rule.halfRefundMinutes}m).`,
      rule,
    });
  } catch (error) {
    handleTournamentError(res, error, "Failed to update global refund rule");
  }
};

export const updateAdminTournamentRule = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const parseResult = updateTournamentRuleSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({
        success: false,
        message: parseResult.error.errors[0]?.message || "Invalid tournament refund rule",
        errors: parseResult.error.flatten().fieldErrors,
      });
      return;
    }

    const tournament = await updateTournamentRefundRule(
      String(req.params.id),
      parseResult.data
    );
    publishTournamentUpdate({
      action: "updated",
      tournamentId: tournament.id,
      tournament,
    });

    const message =
      tournament.effectiveRefundRule.source === "custom"
        ? `Custom refund rule saved for "${tournament.name}" (Full <= ${tournament.effectiveRefundRule.fullRefundMinutes}m, Half <= ${tournament.effectiveRefundRule.halfRefundMinutes}m).`
        : `"${tournament.name}" reset to use the global refund rule.`;

    res.status(200).json({
      success: true,
      message,
      tournament,
    });
  } catch (error) {
    handleTournamentError(res, error, "Failed to update tournament refund rule");
  }
};

export const getTournamentRefundPreviewHandler = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    if (!req.auth?.userId) {
      res.status(401).json({ success: false, message: "Please sign in to view refund status" });
      return;
    }
    if (req.auth.role === "tournament_admin") {
      res.status(403).json({
        success: false,
        message: "Switch to a player account to view player refund previews",
      });
      return;
    }

    const preview = await getTournamentRefundPreview(
      String(req.params.id),
      req.auth.userId
    );
    res.status(200).json({
      success: true,
      preview,
    });
  } catch (error) {
    handleTournamentError(res, error, "Failed to evaluate refund eligibility");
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

    const result = await unregisterPlayerFromTournament(
      String(req.params.id),
      req.auth.userId
    );
    const {
      tournament,
      refunded,
      refundId,
      refundTier,
      refundPercentage,
      refundAmountMinor,
      currency,
      paymentForfeited,
    } = result;

    publishTournamentUpdate({
      action: "withdrawn",
      tournamentId: tournament.id,
      registeredPlayers: tournament.registeredPlayers,
    });

    const formattedRefund = formatMinorAmount(refundAmountMinor, currency);
    let message = `Withdrew registration from ${tournament.name}`;
    if (refunded && refundTier === "full") {
      message = `Withdrew registration from ${tournament.name}. Full 100% Stripe refund (${formattedRefund}) initiated.`;
    } else if (refunded && refundTier === "half") {
      message = `Withdrew registration from ${tournament.name}. Half 50% Stripe refund (${formattedRefund}) initiated.`;
    } else if (paymentForfeited) {
      message = `Withdrew registration from ${tournament.name}. No refund was issued because the refund window has expired.`;
    }

    res.status(200).json({
      success: true,
      refunded,
      refundTier,
      refundPercentage,
      refundAmountMinor,
      currency,
      paymentForfeited,
      ...(refundId ? { refundId } : {}),
      message,
      tournament,
    });
  } catch (error) {
    handleTournamentError(res, error, "Failed to withdraw from tournament");
  }
};
