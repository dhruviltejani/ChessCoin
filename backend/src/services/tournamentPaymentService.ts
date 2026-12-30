import type Stripe from "stripe";
import { pool, query } from "../config/db.js";
import { publishTournamentUpdate } from "../realtime/tournamentEvents.js";
import {
  createTournamentCheckoutSession,
  expireStripeCheckoutSession,
  findCheckoutSessionIdByPaymentIntent,
  refundStripePaymentIntent,
  resolveFrontendBaseUrl,
  retrieveStripeCheckoutSession,
} from "./stripeService.js";
import {
  assertValidUuid,
  getGlobalRefundRule,
  serializeTournament,
  TournamentServiceError,
  type DbTournamentRow,
  type TournamentRecord,
} from "./tournamentService.js";
import { createInboxNotificationSafe } from "./inboxService.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface StartCheckoutResult {
  checkoutUrl: string;
  sessionId: string;
  amountMinor: number;
  currency: string;
}

export type CheckoutFulfillmentOutcome =
  | "enrolled"
  | "already_paid"
  | "refunded_duplicate"
  | "refunded_full"
  | "ignored";

export interface FulfillCheckoutResult {
  outcome: CheckoutFulfillmentOutcome;
  tournament?: TournamentRecord;
  refundId?: string;
}

export interface VerifyCheckoutSessionResult {
  paymentStatus: Stripe.Checkout.Session.PaymentStatus;
  outcome: CheckoutFulfillmentOutcome | "pending";
  tournament?: TournamentRecord;
  refundId?: string;
}

/**
 * Validate tournament eligibility and create a Stripe Checkout Session for a paid tournament.
 */
export async function startTournamentCheckout(params: {
  tournamentId: string;
  userId: string;
  userEmail?: string;
  originHeader?: string;
}): Promise<StartCheckoutResult> {
  assertValidUuid(params.tournamentId);
  assertValidUuid(params.userId, "User ID");

  const tourneyRes = await pool.query<
    DbTournamentRow & { is_registered: boolean }
  >(
    `SELECT t.id, t.name, t.format, t.time_control, t.time_class, t.starts_at,
            t.entry_fee, t.prize_pool, t.max_players, t.registered_players, t.status,
            t.created_by_admin_id, t.created_at, t.updated_at,
            (tr.id IS NOT NULL) AS is_registered
     FROM tournaments t
     LEFT JOIN tournament_registrations tr
       ON tr.tournament_id = t.id AND tr.user_id = $2
     WHERE t.id = $1
     LIMIT 1`,
    [params.tournamentId, params.userId]
  );

  const row = tourneyRes.rows[0];
  if (!row) {
    throw new TournamentServiceError(404, "Tournament not found");
  }
  if (row.status === "completed" || row.status === "cancelled") {
    throw new TournamentServiceError(400, "Registration is closed for this tournament");
  }
  if (row.is_registered) {
    throw new TournamentServiceError(409, "You are already registered for this tournament");
  }
  if (Number(row.registered_players) >= Number(row.max_players)) {
    throw new TournamentServiceError(409, "This tournament has reached max player capacity");
  }
  if (Number(row.entry_fee) <= 0) {
    throw new TournamentServiceError(
      400,
      "This tournament has free entry and does not require Stripe checkout"
    );
  }

  const returnBaseUrl = resolveFrontendBaseUrl(params.originHeader);
  const { session, amountMinor, currency } = await createTournamentCheckoutSession({
    tournamentId: row.id,
    tournamentName: row.name,
    format: row.format,
    timeControl: row.time_control,
    entryFeeMajor: Number(row.entry_fee),
    userId: params.userId,
    userEmail: params.userEmail,
    returnBaseUrl,
  });

  await query(
    `INSERT INTO tournament_payments (
       tournament_id,
       user_id,
       stripe_session_id,
       amount_minor,
       currency,
       status
     ) VALUES ($1, $2, $3, $4, $5, 'pending')
     ON CONFLICT (stripe_session_id) DO NOTHING`,
    [row.id, params.userId, session.id, amountMinor, currency]
  );

  return {
    checkoutUrl: session.url!,
    sessionId: session.id,
    amountMinor,
    currency,
  };
}

/**
 * Idempotently fulfill a paid Stripe Checkout Session, enrolling the player atomically
 * or automatically refunding if capacity filled or the user already registered.
 */
export async function fulfillCheckoutSession(
  session: Stripe.Checkout.Session,
  deps: { refundFn?: typeof refundStripePaymentIntent } = {}
): Promise<FulfillCheckoutResult> {
  if (session.payment_status !== "paid") {
    return { outcome: "ignored" };
  }

  const tournamentId = session.metadata?.tournamentId?.trim() || "";
  const userId =
    session.metadata?.userId?.trim() ||
    (typeof session.client_reference_id === "string"
      ? session.client_reference_id.trim()
      : "");

  if (!UUID_REGEX.test(tournamentId) || !UUID_REGEX.test(userId)) {
    return { outcome: "ignored" };
  }

  const paymentIntentId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id ?? null;

  const refundFn = deps.refundFn ?? refundStripePaymentIntent;

  let pendingRefundReason: "duplicate" | "full_or_closed" | null = null;
  let failureReason = "";

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const globalRule = await getGlobalRefundRule(client);

    const tourneyRes = await client.query<DbTournamentRow>(
      `SELECT id, name, format, time_control, time_class, starts_at, entry_fee, prize_pool,
              max_players, registered_players, status, created_by_admin_id, created_at, updated_at,
              refund_full_minutes, refund_half_minutes
       FROM tournaments
       WHERE id = $1
       FOR UPDATE`,
      [tournamentId]
    );
    const tourneyRow = tourneyRes.rows[0];

    let paymentRes = await client.query<{
      id: string;
      status: string;
      stripe_refund_id: string | null;
      paid_at: Date | string | null;
      amount_minor: number;
      currency: string;
    }>(
      `SELECT id, status, stripe_refund_id, COALESCE(paid_at, created_at) AS paid_at, amount_minor, currency
       FROM tournament_payments
       WHERE stripe_session_id = $1
       FOR UPDATE`,
      [session.id]
    );

    if (paymentRes.rows.length === 0) {
      const userExists = await client.query(
        `SELECT id FROM users WHERE id = $1 LIMIT 1`,
        [userId]
      );
      if (!tourneyRow || userExists.rows.length === 0) {
        await client.query("ROLLBACK");
        return { outcome: "ignored" };
      }

      const fallbackAmountMinor =
        typeof session.amount_total === "number" && session.amount_total > 0
          ? session.amount_total
          : Math.max(1, Number(tourneyRow.entry_fee) * 100);
      const currency = (session.currency || "inr").toLowerCase();

      paymentRes = await client.query<{
        id: string;
        status: string;
        stripe_refund_id: string | null;
        paid_at: Date | string | null;
        amount_minor: number;
        currency: string;
      }>(
        `INSERT INTO tournament_payments (
           tournament_id,
           user_id,
           stripe_session_id,
           stripe_payment_intent_id,
           amount_minor,
           currency,
           status
         ) VALUES ($1, $2, $3, $4, $5, $6, 'pending')
         RETURNING id, status, stripe_refund_id, paid_at, amount_minor, currency`,
        [
          tournamentId,
          userId,
          session.id,
          paymentIntentId,
          fallbackAmountMinor,
          currency,
        ]
      );
    }

    const paymentRow = paymentRes.rows[0];
    if (paymentRow.status === "paid" || paymentRow.status === "refunded") {
      let currentTournament: TournamentRecord | undefined;
      if (tourneyRow) {
        const regCheck = await client.query(
          `SELECT id FROM tournament_registrations WHERE tournament_id = $1 AND user_id = $2 LIMIT 1`,
          [tournamentId, userId]
        );
        currentTournament = serializeTournament(
          {
            ...tourneyRow,
            is_registered: regCheck.rows.length > 0,
            paid_at: paymentRow.status === "paid" ? paymentRow.paid_at : null,
            payment_amount_minor: paymentRow.amount_minor,
            payment_currency: paymentRow.currency,
          },
          globalRule
        );
      }
      await client.query("COMMIT");
      return {
        outcome: "already_paid",
        ...(currentTournament ? { tournament: currentTournament } : {}),
        ...(paymentRow.stripe_refund_id
          ? { refundId: paymentRow.stripe_refund_id }
          : {}),
      };
    }

    if (!tourneyRow || tourneyRow.status === "completed" || tourneyRow.status === "cancelled") {
      pendingRefundReason = "full_or_closed";
      failureReason = "Tournament closed or no longer exists before payment completed";
    } else {
      const existingReg = await client.query(
        `SELECT id FROM tournament_registrations WHERE tournament_id = $1 AND user_id = $2 LIMIT 1`,
        [tournamentId, userId]
      );

      if (existingReg.rows.length > 0) {
        pendingRefundReason = "duplicate";
        failureReason = "Duplicate payment; player was already registered";
      } else if (Number(tourneyRow.registered_players) >= Number(tourneyRow.max_players)) {
        pendingRefundReason = "full_or_closed";
        failureReason = "Tournament reached maximum player capacity before payment completed";
      }
    }

    if (pendingRefundReason) {
      await client.query("ROLLBACK");
    } else {
      const paidUpdateRes = await client.query<{
        paid_at: Date | string;
        amount_minor: number;
        currency: string;
      }>(
        `UPDATE tournament_payments
         SET status = 'paid',
             stripe_payment_intent_id = COALESCE($1, stripe_payment_intent_id),
             paid_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2
         RETURNING paid_at, amount_minor, currency`,
        [paymentIntentId, paymentRow.id]
      );

      await client.query(
        `INSERT INTO tournament_registrations (tournament_id, user_id, payment_id)
         VALUES ($1, $2, $3)`,
        [tournamentId, userId, paymentRow.id]
      );

      const updatedTourneyRes = await client.query<DbTournamentRow>(
        `UPDATE tournaments
         SET registered_players = registered_players + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING id, name, format, time_control, time_class, starts_at, entry_fee, prize_pool,
                   max_players, registered_players, status, created_by_admin_id, created_at, updated_at,
                   refund_full_minutes, refund_half_minutes,
                   true AS is_registered`,
        [tournamentId]
      );

      await client.query("COMMIT");
      const paidInfo = paidUpdateRes.rows[0];
      const enrolledTournament = serializeTournament(
        {
          ...updatedTourneyRes.rows[0],
          paid_at: paidInfo?.paid_at ?? null,
          payment_amount_minor: paidInfo?.amount_minor ?? null,
          payment_currency: paidInfo?.currency ?? null,
        },
        globalRule
      );
      void createInboxNotificationSafe({
        userId,
        category: "tournaments",
        kind: "tournament_joined",
        title: "Tournament Joined",
        body: `You have successfully joined ${enrolledTournament.name} (${enrolledTournament.timeControl}).`,
        metadata: {
          tournamentId: enrolledTournament.id,
          tournamentName: enrolledTournament.name,
          timeControl: enrolledTournament.timeControl,
          startsAt: enrolledTournament.startsAt,
          tournamentStatus: enrolledTournament.status,
          actionLabel: "View Lobby",
          actionUrl: "/tournaments",
        },
        sourceKey: `tournament_joined:${enrolledTournament.id}`,
        upsertOnSourceKey: true,
      });
      return {
        outcome: "enrolled",
        tournament: enrolledTournament,
      };
    }
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }

  // Outside the `tournaments` row lock: automatically refund when capacity filled or duplicate payment occurred.
  if (!paymentIntentId) {
    await query(
      `UPDATE tournament_payments
       SET status = 'failed',
           failure_reason = $1,
           updated_at = CURRENT_TIMESTAMP
       WHERE stripe_session_id = $2 AND status = 'pending'`,
      [failureReason, session.id]
    );
    return {
      outcome:
        pendingRefundReason === "duplicate" ? "refunded_duplicate" : "refunded_full",
    };
  }

  const refund = await refundFn({
    paymentIntentId,
    idempotencyKey: `auto_refund_${session.id}`,
    reason: pendingRefundReason === "duplicate" ? "duplicate" : "requested_by_customer",
    metadata: {
      tournamentId,
      userId,
      stripeSessionId: session.id,
    },
  });

  await query(
    `UPDATE tournament_payments
     SET status = 'refunded',
         stripe_payment_intent_id = COALESCE($1, stripe_payment_intent_id),
         stripe_refund_id = $2,
         refund_amount_minor = amount_minor,
         refund_percentage = 100,
         refund_tier = 'full',
         failure_reason = $3,
         refunded_at = CURRENT_TIMESTAMP,
         updated_at = CURRENT_TIMESTAMP
     WHERE stripe_session_id = $4 AND status = 'pending'`,
    [paymentIntentId, refund.id, failureReason, session.id]
  );

  return {
    outcome:
      pendingRefundReason === "duplicate" ? "refunded_duplicate" : "refunded_full",
    refundId: refund.id,
  };
}

/**
 * Verify a Stripe Checkout Session directly on return from Stripe Checkout and
 * idempotently reconcile enrollment (handles webhook latency in local/prod setups).
 */
export async function verifyAndSyncCheckoutSession(
  sessionId: string,
  userId: string
): Promise<VerifyCheckoutSessionResult> {
  assertValidUuid(userId, "User ID");
  const normalizedSessionId = sessionId.trim();
  if (!normalizedSessionId || !normalizedSessionId.startsWith("cs_")) {
    throw new TournamentServiceError(400, "Invalid Stripe Checkout session ID");
  }

  const session = await retrieveStripeCheckoutSession(normalizedSessionId);
  const metadataOwner =
    session.metadata?.userId?.trim() ||
    (typeof session.client_reference_id === "string"
      ? session.client_reference_id.trim()
      : "");

  if (metadataOwner) {
    if (metadataOwner !== userId) {
      throw new TournamentServiceError(
        403,
        "You are not authorized to verify this payment session"
      );
    }
  } else {
    const dbCheck = await pool.query<{ user_id: string }>(
      `SELECT user_id FROM tournament_payments WHERE stripe_session_id = $1 LIMIT 1`,
      [normalizedSessionId]
    );
    if (!dbCheck.rows[0] || dbCheck.rows[0].user_id !== userId) {
      throw new TournamentServiceError(
        403,
        "You are not authorized to verify this payment session"
      );
    }
  }

  if (session.payment_status !== "paid") {
    return {
      paymentStatus: session.payment_status,
      outcome: "pending",
    };
  }

  const fulfilled = await fulfillCheckoutSession(session);
  if (fulfilled.outcome === "enrolled" && fulfilled.tournament) {
    publishTournamentUpdate({
      action: "registered",
      tournamentId: fulfilled.tournament.id,
      registeredPlayers: fulfilled.tournament.registeredPlayers,
    });
  }

  return {
    paymentStatus: session.payment_status,
    outcome: fulfilled.outcome,
    ...(fulfilled.tournament ? { tournament: fulfilled.tournament } : {}),
    ...(fulfilled.refundId ? { refundId: fulfilled.refundId } : {}),
  };
}

/**
 * Mark an abandoned Stripe Checkout Session as expired when notified via webhook.
 */
export async function markCheckoutSessionExpired(sessionId: string): Promise<void> {
  await query(
    `UPDATE tournament_payments
     SET status = 'expired',
         updated_at = CURRENT_TIMESTAMP
     WHERE stripe_session_id = $1 AND status = 'pending'`,
    [sessionId]
  );
}

/**
 * Mark a failed Stripe Checkout Session when an async payment fails.
 */
export async function markCheckoutSessionFailed(
  sessionId: string,
  reason?: string
): Promise<void> {
  await query(
    `UPDATE tournament_payments
     SET status = 'failed',
         failure_reason = COALESCE($2, failure_reason),
         updated_at = CURRENT_TIMESTAMP
     WHERE stripe_session_id = $1 AND status = 'pending'`,
    [sessionId, reason ?? "Payment failed"]
  );
}

/**
 * Mark a pending tournament payment as failed when notified via payment_intent.payment_failed.
 */
export async function markPaymentIntentFailed(
  paymentIntentId: string,
  reason?: string,
  metadata?: { tournamentId?: string; userId?: string }
): Promise<void> {
  const failureMsg = reason ?? "Payment attempt failed";

  const directRes = await query(
    `UPDATE tournament_payments
     SET status = 'failed',
         failure_reason = COALESCE($2, failure_reason),
         updated_at = CURRENT_TIMESTAMP
     WHERE stripe_payment_intent_id = $1 AND status IN ('pending', 'failed')`,
    [paymentIntentId, failureMsg]
  );

  if ((directRes.rowCount ?? 0) > 0) {
    return;
  }

  const sessionId = await findCheckoutSessionIdByPaymentIntent(paymentIntentId);
  if (sessionId) {
    const bySessionRes = await query(
      `UPDATE tournament_payments
       SET status = 'failed',
           stripe_payment_intent_id = $2,
           failure_reason = COALESCE($3, failure_reason),
           updated_at = CURRENT_TIMESTAMP
       WHERE stripe_session_id = $1 AND status IN ('pending', 'failed')`,
      [sessionId, paymentIntentId, failureMsg]
    );
    if ((bySessionRes.rowCount ?? 0) > 0) {
      return;
    }
  }

  const tournamentId = metadata?.tournamentId?.trim() || "";
  const userId = metadata?.userId?.trim() || "";
  if (UUID_REGEX.test(tournamentId) && UUID_REGEX.test(userId)) {
    await query(
      `UPDATE tournament_payments
       SET status = 'failed',
           stripe_payment_intent_id = COALESCE(stripe_payment_intent_id, $3),
           failure_reason = COALESCE($4, failure_reason),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = (
         SELECT id
         FROM tournament_payments
         WHERE tournament_id = $1 AND user_id = $2 AND status = 'pending'
         ORDER BY created_at DESC
         LIMIT 1
       )`,
      [tournamentId, userId, paymentIntentId, failureMsg]
    );
  }
}

/**
 * Expire the user's latest open Checkout Session for a tournament when they cancel back.
 */
export async function cancelPendingTournamentCheckout(
  tournamentId: string,
  userId: string
): Promise<void> {
  assertValidUuid(tournamentId);
  assertValidUuid(userId, "User ID");

  const pendingRes = await pool.query<{ id: string; stripe_session_id: string }>(
    `SELECT id, stripe_session_id
     FROM tournament_payments
     WHERE tournament_id = $1 AND user_id = $2 AND status = 'pending'
     ORDER BY created_at DESC
     LIMIT 1`,
    [tournamentId, userId]
  );

  const pendingRow = pendingRes.rows[0];
  if (!pendingRow) {
    return;
  }

  await expireStripeCheckoutSession(pendingRow.stripe_session_id).catch(() => undefined);

  await query(
    `UPDATE tournament_payments
     SET status = 'expired',
         failure_reason = COALESCE(failure_reason, 'Cancelled by user at Stripe Checkout'),
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND status = 'pending'`,
    [pendingRow.id]
  );
}
