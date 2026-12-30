import { pool, query } from "../config/db.js";
import type { PoolClient } from "pg";
import {
  deriveTimeClass,
  type CreateTournamentInput,
  type GlobalRefundRuleInput,
  type TournamentFormat,
  type TournamentStatus,
  type TournamentTimeClass,
  type UpdateTournamentInput,
  type UpdateTournamentRuleInput,
} from "../schemas/tournamentSchema.js";
import {
  expireStripeCheckoutSession,
  refundStripePaymentIntent,
} from "./stripeService.js";
import { createInboxNotificationSafe } from "./inboxService.js";

export type RefundTier = "full" | "half" | "none";

export interface GlobalRefundRuleRecord {
  id: string;
  fullRefundMinutes: number;
  halfRefundMinutes: number;
  updatedByAdminId: string | null;
  updatedAt: string;
}

export interface EffectiveRefundRule {
  fullRefundMinutes: number;
  halfRefundMinutes: number;
  source: "custom" | "global";
}

export interface EnrollmentPaymentSummary {
  paidAt: string;
  amountMinor: number;
  currency: string;
}

export interface TournamentRefundPreview {
  tournamentId: string;
  isPaid: boolean;
  amountMinor: number;
  currency: string;
  paidAt: string | null;
  evaluatedAt: string;
  elapsedMinutes: number;
  fullRefundMinutes: number;
  halfRefundMinutes: number;
  ruleSource: "custom" | "global";
  tier: RefundTier;
  refundPercentage: 100 | 50 | 0;
  refundAmountMinor: number;
  fullDeadlineAt: string | null;
  halfDeadlineAt: string | null;
}

export interface TournamentRecord {
  id: string;
  name: string;
  format: TournamentFormat;
  timeControl: string;
  timeClass: TournamentTimeClass;
  startsAt: string;
  entryFee: number;
  prizePool: number;
  maxPlayers: number;
  registeredPlayers: number;
  status: TournamentStatus;
  createdByAdminId: string | null;
  createdAt: string;
  updatedAt: string;
  refundFullMinutes: number | null;
  refundHalfMinutes: number | null;
  effectiveRefundRule: EffectiveRefundRule;
  isRegistered?: boolean;
  enrollmentPayment?: EnrollmentPaymentSummary | null;
}

export interface DbTournamentRow {
  id: string;
  name: string;
  format: TournamentFormat;
  time_control: string;
  time_class: TournamentTimeClass;
  starts_at: Date | string;
  entry_fee: number;
  prize_pool: number;
  max_players: number;
  registered_players: number;
  status: TournamentStatus;
  created_by_admin_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
  refund_full_minutes?: number | null;
  refund_half_minutes?: number | null;
  global_full_refund_minutes?: number | null;
  global_half_refund_minutes?: number | null;
  is_registered?: boolean;
  paid_at?: Date | string | null;
  payment_amount_minor?: number | null;
  payment_currency?: string | null;
}

export interface DbGlobalRefundRuleRow {
  id: string;
  full_refund_minutes: number;
  half_refund_minutes: number;
  updated_by_admin_id: string | null;
  updated_at: Date | string;
}

export const DEFAULT_GLOBAL_FULL_REFUND_MINUTES = 15;
export const DEFAULT_GLOBAL_HALF_REFUND_MINUTES = 60;

export class TournamentServiceError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assertValidUuid(id: string, label = "Tournament ID"): void {
  if (!UUID_REGEX.test(id)) {
    throw new TournamentServiceError(400, `Invalid ${label}`);
  }
}

const TOURNAMENT_RETURNING_COLUMNS = `id, name, format, time_control, time_class, starts_at, entry_fee, prize_pool,
                max_players, registered_players, status, created_by_admin_id, created_at, updated_at,
                refund_full_minutes, refund_half_minutes`;

export function serializeGlobalRefundRule(row: DbGlobalRefundRuleRow): GlobalRefundRuleRecord {
  return {
    id: row.id,
    fullRefundMinutes: Number(row.full_refund_minutes),
    halfRefundMinutes: Number(row.half_refund_minutes),
    updatedByAdminId: row.updated_by_admin_id ?? null,
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export function resolveEffectiveRefundRule(
  row: Pick<
    DbTournamentRow,
    | "refund_full_minutes"
    | "refund_half_minutes"
    | "global_full_refund_minutes"
    | "global_half_refund_minutes"
  >,
  globalFallback?: { fullRefundMinutes: number; halfRefundMinutes: number }
): EffectiveRefundRule {
  const customFull =
    row.refund_full_minutes !== null && row.refund_full_minutes !== undefined
      ? Number(row.refund_full_minutes)
      : null;
  const customHalf =
    row.refund_half_minutes !== null && row.refund_half_minutes !== undefined
      ? Number(row.refund_half_minutes)
      : null;

  if (customFull !== null && customHalf !== null) {
    return {
      fullRefundMinutes: customFull,
      halfRefundMinutes: customHalf,
      source: "custom",
    };
  }

  const globalFull =
    row.global_full_refund_minutes !== null && row.global_full_refund_minutes !== undefined
      ? Number(row.global_full_refund_minutes)
      : (globalFallback?.fullRefundMinutes ?? DEFAULT_GLOBAL_FULL_REFUND_MINUTES);
  const globalHalf =
    row.global_half_refund_minutes !== null && row.global_half_refund_minutes !== undefined
      ? Number(row.global_half_refund_minutes)
      : (globalFallback?.halfRefundMinutes ?? DEFAULT_GLOBAL_HALF_REFUND_MINUTES);

  return {
    fullRefundMinutes: globalFull,
    halfRefundMinutes: Math.max(globalFull, globalHalf),
    source: "global",
  };
}

export function evaluateRefundEligibility(params: {
  amountMinor: number;
  paidAtMs: number;
  nowMs: number;
  fullRefundMinutes: number;
  halfRefundMinutes: number;
}): {
  tier: RefundTier;
  refundPercentage: 100 | 50 | 0;
  refundAmountMinor: number;
  elapsedMs: number;
  fullDeadlineAt: string;
  halfDeadlineAt: string;
} {
  const safeFullMinutes = Math.max(0, params.fullRefundMinutes);
  const safeHalfMinutes = Math.max(safeFullMinutes, params.halfRefundMinutes);
  const elapsedMs = Math.max(0, params.nowMs - params.paidAtMs);
  const fullWindowMs = safeFullMinutes * 60_000;
  const halfWindowMs = safeHalfMinutes * 60_000;

  let tier: RefundTier = "none";
  let refundPercentage: 100 | 50 | 0 = 0;
  let refundAmountMinor = 0;

  if (safeFullMinutes > 0 && elapsedMs <= fullWindowMs) {
    tier = "full";
    refundPercentage = 100;
    refundAmountMinor = params.amountMinor;
  } else if (safeHalfMinutes > 0 && elapsedMs <= halfWindowMs) {
    const halfAmount = Math.floor(params.amountMinor / 2);
    if (halfAmount > 0) {
      tier = "half";
      refundPercentage = 50;
      refundAmountMinor = halfAmount;
    }
  }

  return {
    tier,
    refundPercentage,
    refundAmountMinor,
    elapsedMs,
    fullDeadlineAt: new Date(params.paidAtMs + fullWindowMs).toISOString(),
    halfDeadlineAt: new Date(params.paidAtMs + halfWindowMs).toISOString(),
  };
}

export function serializeTournament(
  row: DbTournamentRow,
  globalFallback?: { fullRefundMinutes: number; halfRefundMinutes: number }
): TournamentRecord {
  const refundFullMinutes =
    row.refund_full_minutes !== null && row.refund_full_minutes !== undefined
      ? Number(row.refund_full_minutes)
      : null;
  const refundHalfMinutes =
    row.refund_half_minutes !== null && row.refund_half_minutes !== undefined
      ? Number(row.refund_half_minutes)
      : null;

  const hasEnrollmentPayment = Boolean(row.is_registered && row.paid_at);

  return {
    id: row.id,
    name: row.name,
    format: row.format,
    timeControl: row.time_control,
    timeClass: row.time_class,
    startsAt: new Date(row.starts_at).toISOString(),
    entryFee: Number(row.entry_fee),
    prizePool: Number(row.prize_pool),
    maxPlayers: Number(row.max_players),
    registeredPlayers: Number(row.registered_players),
    status: row.status,
    createdByAdminId: row.created_by_admin_id ?? null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    refundFullMinutes,
    refundHalfMinutes,
    effectiveRefundRule: resolveEffectiveRefundRule(row, globalFallback),
    ...(typeof row.is_registered === "boolean"
      ? { isRegistered: row.is_registered }
      : {}),
    ...(hasEnrollmentPayment
      ? {
          enrollmentPayment: {
            paidAt: new Date(row.paid_at!).toISOString(),
            amountMinor: Number(row.payment_amount_minor ?? 0),
            currency: (row.payment_currency || "inr").toLowerCase(),
          },
        }
      : {}),
  };
}

/**
 * Retrieve the global refund rule from `tournament_refund_rules` (creating defaults if missing).
 */
export async function getGlobalRefundRule(
  client?: PoolClient
): Promise<GlobalRefundRuleRecord> {
  const exec = client
    ? (text: string, values?: unknown[]) => client.query(text, values)
    : (text: string, values?: unknown[]) => query(text, values);

  const res = await exec(
    `SELECT id, full_refund_minutes, half_refund_minutes, updated_by_admin_id, updated_at
     FROM tournament_refund_rules
     WHERE scope = 'global'
     LIMIT 1`
  );

  if (res.rows[0]) {
    return serializeGlobalRefundRule(res.rows[0] as DbGlobalRefundRuleRow);
  }

  const inserted = await exec(
    `INSERT INTO tournament_refund_rules (scope, full_refund_minutes, half_refund_minutes)
     VALUES ('global', $1, $2)
     ON CONFLICT (scope) DO UPDATE
       SET updated_at = tournament_refund_rules.updated_at
     RETURNING id, full_refund_minutes, half_refund_minutes, updated_by_admin_id, updated_at`,
    [DEFAULT_GLOBAL_FULL_REFUND_MINUTES, DEFAULT_GLOBAL_HALF_REFUND_MINUTES]
  );

  return serializeGlobalRefundRule(inserted.rows[0] as DbGlobalRefundRuleRow);
}

/**
 * Update the global tournament refund rule (`X` full refund mins, `Y` half refund mins).
 */
export async function updateGlobalRefundRule(
  input: GlobalRefundRuleInput,
  adminId: string
): Promise<GlobalRefundRuleRecord> {
  assertValidUuid(adminId, "Admin ID");
  if (input.halfRefundMinutes < input.fullRefundMinutes) {
    throw new TournamentServiceError(
      400,
      "Half refund deadline (Y mins) must be greater than or equal to full refund deadline (X mins)"
    );
  }

  const res = await query(
    `INSERT INTO tournament_refund_rules (
       scope,
       full_refund_minutes,
       half_refund_minutes,
       updated_by_admin_id,
       updated_at
     ) VALUES ('global', $1, $2, $3, CURRENT_TIMESTAMP)
     ON CONFLICT (scope) DO UPDATE
       SET full_refund_minutes = EXCLUDED.full_refund_minutes,
           half_refund_minutes = EXCLUDED.half_refund_minutes,
           updated_by_admin_id = EXCLUDED.updated_by_admin_id,
           updated_at = CURRENT_TIMESTAMP
     RETURNING id, full_refund_minutes, half_refund_minutes, updated_by_admin_id, updated_at`,
    [input.fullRefundMinutes, input.halfRefundMinutes, adminId]
  );

  return serializeGlobalRefundRule(res.rows[0] as DbGlobalRefundRuleRow);
}

/**
 * Configure or clear a per-tournament refund rule override.
 */
export async function updateTournamentRefundRule(
  id: string,
  input: UpdateTournamentRuleInput
): Promise<TournamentRecord> {
  assertValidUuid(id);

  const nextFull = input.useGlobal ? null : (input.fullRefundMinutes ?? null);
  const nextHalf = input.useGlobal ? null : (input.halfRefundMinutes ?? null);

  if (nextFull !== null && nextHalf !== null && nextHalf < nextFull) {
    throw new TournamentServiceError(
      400,
      "Half refund deadline (Y mins) must be greater than or equal to full refund deadline (X mins)"
    );
  }

  const globalRule = await getGlobalRefundRule();
  const res = await query(
    `UPDATE tournaments
     SET refund_full_minutes = $1,
         refund_half_minutes = $2,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $3
     RETURNING ${TOURNAMENT_RETURNING_COLUMNS}`,
    [nextFull, nextHalf, id]
  );

  const row = res.rows[0] as DbTournamentRow | undefined;
  if (!row) {
    throw new TournamentServiceError(404, "Tournament not found");
  }

  return serializeTournament(row, globalRule);
}

function resolveStartsAtIso(input: {
  startsAt?: string;
  startDate?: string;
  startTime?: string;
}): string {
  if (input.startsAt) {
    const parsed = new Date(input.startsAt);
    if (Number.isNaN(parsed.valueOf())) {
      throw new TournamentServiceError(400, "Invalid tournament start date/time");
    }
    return parsed.toISOString();
  }

  if (input.startDate && input.startTime) {
    const timePart = input.startTime.length === 5 ? `${input.startTime}:00` : input.startTime;
    const parsed = new Date(`${input.startDate}T${timePart}`);
    if (Number.isNaN(parsed.valueOf())) {
      throw new TournamentServiceError(400, "Invalid tournament start date/time");
    }
    return parsed.toISOString();
  }

  throw new TournamentServiceError(400, "Start date and time are required");
}

/**
 * List all tournaments for the Tournament Admin management view.
 */
export async function listAdminTournaments(): Promise<TournamentRecord[]> {
  const res = await query(
    `SELECT t.id, t.name, t.format, t.time_control, t.time_class, t.starts_at, t.entry_fee, t.prize_pool,
            t.max_players, t.registered_players, t.status, t.created_by_admin_id, t.created_at, t.updated_at,
            t.refund_full_minutes, t.refund_half_minutes,
            g.full_refund_minutes AS global_full_refund_minutes,
            g.half_refund_minutes AS global_half_refund_minutes
     FROM tournaments t
     LEFT JOIN tournament_refund_rules g ON g.scope = 'global'
     ORDER BY t.starts_at ASC, t.created_at DESC`
  );
  return (res.rows as DbTournamentRow[]).map((row) => serializeTournament(row));
}

/**
 * List non-cancelled tournaments for players (`live`, `upcoming`, `completed`),
 * flagging any the signed-in user is enrolled in.
 */
export async function listPublicTournaments(
  userId?: string | null
): Promise<TournamentRecord[]> {
  const res = userId
    ? await query(
        `SELECT t.id, t.name, t.format, t.time_control, t.time_class, t.starts_at,
                t.entry_fee, t.prize_pool, t.max_players, t.registered_players, t.status,
                t.created_by_admin_id, t.created_at, t.updated_at,
                t.refund_full_minutes, t.refund_half_minutes,
                g.full_refund_minutes AS global_full_refund_minutes,
                g.half_refund_minutes AS global_half_refund_minutes,
                (tr.id IS NOT NULL) AS is_registered,
                COALESCE(tp.paid_at, tp.created_at) AS paid_at,
                tp.amount_minor AS payment_amount_minor,
                tp.currency AS payment_currency
         FROM tournaments t
         LEFT JOIN tournament_registrations tr
           ON tr.tournament_id = t.id AND tr.user_id = $1
         LEFT JOIN tournament_payments tp
           ON tp.tournament_id = t.id AND tp.user_id = $1 AND tp.status = 'paid'
         LEFT JOIN tournament_refund_rules g
           ON g.scope = 'global'
         WHERE t.status IN ('live', 'upcoming', 'completed')
         ORDER BY
           CASE t.status WHEN 'live' THEN 0 WHEN 'upcoming' THEN 1 ELSE 2 END,
           CASE WHEN t.status = 'completed' THEN t.starts_at END DESC,
           t.starts_at ASC`,
        [userId]
      )
    : await query(
        `SELECT t.id, t.name, t.format, t.time_control, t.time_class, t.starts_at, t.entry_fee, t.prize_pool,
                t.max_players, t.registered_players, t.status, t.created_by_admin_id, t.created_at, t.updated_at,
                t.refund_full_minutes, t.refund_half_minutes,
                g.full_refund_minutes AS global_full_refund_minutes,
                g.half_refund_minutes AS global_half_refund_minutes,
                false AS is_registered
         FROM tournaments t
         LEFT JOIN tournament_refund_rules g
           ON g.scope = 'global'
         WHERE t.status IN ('live', 'upcoming', 'completed')
         ORDER BY
           CASE t.status WHEN 'live' THEN 0 WHEN 'upcoming' THEN 1 ELSE 2 END,
           CASE WHEN t.status = 'completed' THEN t.starts_at END DESC,
           t.starts_at ASC`
      );

  return (res.rows as DbTournamentRow[]).map((row) => serializeTournament(row));
}

/**
 * Retrieve a single tournament by ID.
 */
export async function getTournamentById(id: string): Promise<TournamentRecord> {
  assertValidUuid(id);
  const res = await query(
    `SELECT t.id, t.name, t.format, t.time_control, t.time_class, t.starts_at, t.entry_fee, t.prize_pool,
            t.max_players, t.registered_players, t.status, t.created_by_admin_id, t.created_at, t.updated_at,
            t.refund_full_minutes, t.refund_half_minutes,
            g.full_refund_minutes AS global_full_refund_minutes,
            g.half_refund_minutes AS global_half_refund_minutes
     FROM tournaments t
     LEFT JOIN tournament_refund_rules g ON g.scope = 'global'
     WHERE t.id = $1
     LIMIT 1`,
    [id]
  );

  const row = res.rows[0] as DbTournamentRow | undefined;
  if (!row) {
    throw new TournamentServiceError(404, "Tournament not found");
  }
  return serializeTournament(row);
}

/**
 * Publish a new competitive ChessCoin tournament from the Tournament Admin panel.
 */
export async function createTournament(
  input: CreateTournamentInput,
  adminId: string
): Promise<TournamentRecord> {
  const startsAtIso = resolveStartsAtIso(input);
  const timeClass = deriveTimeClass(input.timeControl);
  const prizePool =
    input.prizePool !== undefined
      ? input.prizePool
      : input.entryFee * input.maxPlayers;

  const hasCustomRule =
    typeof input.refundFullMinutes === "number" &&
    typeof input.refundHalfMinutes === "number";
  const refundFullMinutes = hasCustomRule ? input.refundFullMinutes! : null;
  const refundHalfMinutes = hasCustomRule ? input.refundHalfMinutes! : null;

  const globalRule = await getGlobalRefundRule();

  const res = await query(
    `INSERT INTO tournaments (
       name,
       format,
       time_control,
       time_class,
       starts_at,
       entry_fee,
       prize_pool,
       max_players,
       registered_players,
       status,
       created_by_admin_id,
       refund_full_minutes,
       refund_half_minutes
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9, $10, $11, $12)
     RETURNING ${TOURNAMENT_RETURNING_COLUMNS}`,
    [
      input.name.trim(),
      input.format,
      input.timeControl,
      timeClass,
      startsAtIso,
      input.entryFee,
      prizePool,
      input.maxPlayers,
      input.status ?? "upcoming",
      adminId,
      refundFullMinutes,
      refundHalfMinutes,
    ]
  );

  return serializeTournament(res.rows[0] as DbTournamentRow, globalRule);
}

export interface UpdateTournamentWithRefundsResult {
  tournament: TournamentRecord;
  refundedCount: number;
}

export interface DeleteTournamentResult {
  refundedCount: number;
}

async function refundAndExpireTournamentPayments(
  client: PoolClient,
  tournamentId: string,
  reasonText: string,
  refundFn: typeof refundStripePaymentIntent
): Promise<number> {
  const paidRes = await client.query<{
    id: string;
    user_id: string;
    amount_minor: number;
    stripe_payment_intent_id: string | null;
  }>(
    `SELECT id, user_id, amount_minor, stripe_payment_intent_id
     FROM tournament_payments
     WHERE tournament_id = $1 AND status = 'paid'
     FOR UPDATE`,
    [tournamentId]
  );

  let refundedCount = 0;
  for (const payment of paidRes.rows) {
    if (!payment.stripe_payment_intent_id) {
      throw new TournamentServiceError(
        502,
        `Unable to locate Stripe payment intent for payment ${payment.id}`
      );
    }

    const refund = await refundFn({
      paymentIntentId: payment.stripe_payment_intent_id,
      idempotencyKey: `tournament_cancel_refund_${payment.id}`,
      reason: "requested_by_customer",
      metadata: {
        tournamentId,
        userId: payment.user_id,
        paymentId: payment.id,
        trigger: "admin_tournament_cancelled",
      },
    });

    await client.query(
      `UPDATE tournament_payments
       SET status = 'refunded',
           stripe_refund_id = $1,
           refund_amount_minor = amount_minor,
           refund_percentage = 100,
           refund_tier = 'full',
           failure_reason = $2,
           refunded_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3`,
      [refund.id, reasonText, payment.id]
    );
    refundedCount += 1;
  }

  const pendingRes = await client.query<{ id: string; stripe_session_id: string }>(
    `SELECT id, stripe_session_id
     FROM tournament_payments
     WHERE tournament_id = $1 AND status = 'pending'
     FOR UPDATE`,
    [tournamentId]
  );

  for (const pending of pendingRes.rows) {
    await expireStripeCheckoutSession(pending.stripe_session_id).catch(() => undefined);
    await client.query(
      `UPDATE tournament_payments
       SET status = 'expired',
           failure_reason = COALESCE(failure_reason, $1),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [reasonText, pending.id]
    );
  }

  await client.query(`DELETE FROM tournament_registrations WHERE tournament_id = $1`, [
    tournamentId,
  ]);

  return refundedCount;
}

/**
 * Update an existing tournament from the Manage Tournaments table, automatically
 * refunding all paid players via Stripe when transitioning status to "cancelled".
 */
export async function updateTournamentWithRefunds(
  id: string,
  input: UpdateTournamentInput,
  options: { refundFn?: typeof refundStripePaymentIntent } = {}
): Promise<UpdateTournamentWithRefundsResult> {
  assertValidUuid(id);
  const refundFn = options.refundFn ?? refundStripePaymentIntent;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const globalRule = await getGlobalRefundRule(client);

    const existingRes = await client.query<DbTournamentRow>(
      `SELECT ${TOURNAMENT_RETURNING_COLUMNS}
       FROM tournaments
       WHERE id = $1
       FOR UPDATE`,
      [id]
    );
    const existingRow = existingRes.rows[0];
    if (!existingRow) {
      throw new TournamentServiceError(404, "Tournament not found");
    }
    const existing = serializeTournament(existingRow, globalRule);

    const nextName = input.name !== undefined ? input.name.trim() : existing.name;
    const nextFormat = input.format ?? existing.format;
    const nextTimeControl = input.timeControl ?? existing.timeControl;
    const nextTimeClass = deriveTimeClass(nextTimeControl);
    const nextStartsAt =
      input.startsAt !== undefined || (input.startDate && input.startTime)
        ? resolveStartsAtIso(input)
        : existing.startsAt;
    const nextEntryFee = input.entryFee ?? existing.entryFee;
    const nextPrizePool = input.prizePool ?? existing.prizePool;
    const nextMaxPlayers = input.maxPlayers ?? existing.maxPlayers;
    const nextStatus = input.status ?? existing.status;

    let nextRefundFull = existing.refundFullMinutes;
    let nextRefundHalf = existing.refundHalfMinutes;
    if (input.refundFullMinutes === null && input.refundHalfMinutes === null) {
      nextRefundFull = null;
      nextRefundHalf = null;
    } else if (
      typeof input.refundFullMinutes === "number" &&
      typeof input.refundHalfMinutes === "number"
    ) {
      nextRefundFull = input.refundFullMinutes;
      nextRefundHalf = input.refundHalfMinutes;
    }

    if (existing.status === "cancelled" && nextStatus !== "cancelled") {
      throw new TournamentServiceError(
        400,
        "Cancelled tournaments cannot be reopened. Create a new tournament instead."
      );
    }

    const isCancelling = existing.status !== "cancelled" && nextStatus === "cancelled";

    if (!isCancelling && nextMaxPlayers < existing.registeredPlayers) {
      throw new TournamentServiceError(
        400,
        `Max player capacity cannot be lower than enrolled players (${existing.registeredPlayers})`
      );
    }

    let refundedCount = 0;
    let nextRegisteredPlayers = existing.registeredPlayers;
    if (isCancelling) {
      refundedCount = await refundAndExpireTournamentPayments(
        client,
        id,
        "Tournament cancelled by admin",
        refundFn
      );
      nextRegisteredPlayers = 0;
    }

    const res = await client.query<DbTournamentRow>(
      `UPDATE tournaments
       SET name = $1,
           format = $2,
           time_control = $3,
           time_class = $4,
           starts_at = $5,
           entry_fee = $6,
           prize_pool = $7,
           max_players = $8,
           registered_players = $9,
           status = $10,
           refund_full_minutes = $11,
           refund_half_minutes = $12,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $13
       RETURNING ${TOURNAMENT_RETURNING_COLUMNS}`,
      [
        nextName,
        nextFormat,
        nextTimeControl,
        nextTimeClass,
        nextStartsAt,
        nextEntryFee,
        nextPrizePool,
        nextMaxPlayers,
        nextRegisteredPlayers,
        nextStatus,
        nextRefundFull,
        nextRefundHalf,
        id,
      ]
    );

    await client.query("COMMIT");
    return {
      tournament: serializeTournament(res.rows[0], globalRule),
      refundedCount,
    };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Update an existing tournament from the Manage Tournaments table.
 */
export async function updateTournament(
  id: string,
  input: UpdateTournamentInput,
  options: { refundFn?: typeof refundStripePaymentIntent } = {}
): Promise<TournamentRecord> {
  const { tournament } = await updateTournamentWithRefunds(id, input, options);
  return tournament;
}

/**
 * Delete a tournament from PostgreSQL, automatically refunding all paid players via Stripe first.
 */
export async function deleteTournament(
  id: string,
  options: { refundFn?: typeof refundStripePaymentIntent } = {}
): Promise<DeleteTournamentResult> {
  assertValidUuid(id);
  const refundFn = options.refundFn ?? refundStripePaymentIntent;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const existingRes = await client.query<{ id: string }>(
      `SELECT id FROM tournaments WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (existingRes.rows.length === 0) {
      throw new TournamentServiceError(404, "Tournament not found");
    }

    const refundedCount = await refundAndExpireTournamentPayments(
      client,
      id,
      "Tournament deleted by admin",
      refundFn
    );

    await client.query("DELETE FROM tournaments WHERE id = $1", [id]);
    await client.query("COMMIT");
    return { refundedCount };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export interface WithdrawTournamentResult {
  tournament: TournamentRecord;
  refunded: boolean;
  refundId: string | null;
  refundTier: RefundTier;
  refundPercentage: 100 | 50 | 0;
  refundAmountMinor: number;
  currency: string;
  paymentForfeited: boolean;
}

/**
 * Enroll an authenticated player into an upcoming/live tournament atomically.
 * Paid tournaments require a verified paymentId from Stripe Checkout fulfillment.
 */
export async function registerPlayerForTournament(
  tournamentId: string,
  userId: string,
  options: { paymentId?: string | null } = {}
): Promise<TournamentRecord> {
  assertValidUuid(tournamentId);
  assertValidUuid(userId, "User ID");

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const globalRule = await getGlobalRefundRule(client);

    const tourneyRes = await client.query<DbTournamentRow>(
      `SELECT ${TOURNAMENT_RETURNING_COLUMNS}
       FROM tournaments
       WHERE id = $1
       FOR UPDATE`,
      [tournamentId]
    );

    const row = tourneyRes.rows[0];
    if (!row) {
      throw new TournamentServiceError(404, "Tournament not found");
    }

    if (row.status === "completed" || row.status === "cancelled") {
      throw new TournamentServiceError(400, "Registration is closed for this tournament");
    }

    if (Number(row.entry_fee) > 0 && !options.paymentId) {
      throw new TournamentServiceError(
        402,
        "Entry fee payment is required to register for this tournament"
      );
    }

    const existingReg = await client.query(
      `SELECT id FROM tournament_registrations WHERE tournament_id = $1 AND user_id = $2 LIMIT 1`,
      [tournamentId, userId]
    );
    if (existingReg.rows.length > 0) {
      throw new TournamentServiceError(409, "You are already registered for this tournament");
    }

    if (Number(row.registered_players) >= Number(row.max_players)) {
      throw new TournamentServiceError(409, "This tournament has reached max player capacity");
    }

    await client.query(
      `INSERT INTO tournament_registrations (tournament_id, user_id, payment_id) VALUES ($1, $2, $3)`,
      [tournamentId, userId, options.paymentId ?? null]
    );

    const updatedRes = await client.query<DbTournamentRow>(
      `UPDATE tournaments
       SET registered_players = registered_players + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING ${TOURNAMENT_RETURNING_COLUMNS},
                 true AS is_registered`,
      [tournamentId]
    );

    let paidAt: Date | string | null = null;
    let paymentAmountMinor: number | null = null;
    let paymentCurrency: string | null = null;

    if (options.paymentId) {
      const payRes = await client.query<{
        paid_at: Date | string | null;
        amount_minor: number;
        currency: string;
      }>(
        `SELECT COALESCE(paid_at, created_at) AS paid_at, amount_minor, currency
         FROM tournament_payments
         WHERE id = $1 AND status = 'paid'
         LIMIT 1`,
        [options.paymentId]
      );
      if (payRes.rows[0]) {
        paidAt = payRes.rows[0].paid_at;
        paymentAmountMinor = Number(payRes.rows[0].amount_minor);
        paymentCurrency = payRes.rows[0].currency;
      }
    }

    await client.query("COMMIT");
    const serialized = serializeTournament(
      {
        ...updatedRes.rows[0],
        paid_at: paidAt,
        payment_amount_minor: paymentAmountMinor,
        payment_currency: paymentCurrency,
      },
      globalRule
    );
    void createInboxNotificationSafe({
      userId,
      category: "tournaments",
      kind: "tournament_joined",
      title: "Tournament Joined",
      body: `You have successfully joined ${serialized.name} (${serialized.timeControl}).`,
      metadata: {
        tournamentId: serialized.id,
        tournamentName: serialized.name,
        timeControl: serialized.timeControl,
        startsAt: serialized.startsAt,
        tournamentStatus: serialized.status,
        actionLabel: "View Lobby",
        actionUrl: "/tournaments",
      },
      sourceKey: `tournament_joined:${serialized.id}`,
      upsertOnSourceKey: true,
    });
    return serialized;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

interface ActivePaymentForRefundRow {
  id: string;
  status: string;
  amount_minor: number;
  currency: string;
  stripe_payment_intent_id: string | null;
  effective_paid_at: Date | string;
  db_now: Date | string;
}

async function lockActivePaymentForRegistration(
  client: PoolClient,
  tournamentId: string,
  userId: string,
  paymentId: string | null
): Promise<ActivePaymentForRefundRow | null> {
  const paymentRes = paymentId
    ? await client.query<ActivePaymentForRefundRow>(
        `SELECT id, status, amount_minor, currency, stripe_payment_intent_id,
                COALESCE(paid_at, created_at) AS effective_paid_at,
                CURRENT_TIMESTAMP AS db_now
         FROM tournament_payments
         WHERE id = $1
         FOR UPDATE`,
        [paymentId]
      )
    : await client.query<ActivePaymentForRefundRow>(
        `SELECT id, status, amount_minor, currency, stripe_payment_intent_id,
                COALESCE(paid_at, created_at) AS effective_paid_at,
                CURRENT_TIMESTAMP AS db_now
         FROM tournament_payments
         WHERE tournament_id = $1 AND user_id = $2 AND status = 'paid'
         ORDER BY paid_at DESC NULLS LAST, created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [tournamentId, userId]
      );

  const row = paymentRes.rows[0];
  if (!row || row.status !== "paid") {
    return null;
  }
  return row;
}

async function refundPaidRegistrationIfPresent(
  client: PoolClient,
  tournamentId: string,
  userId: string,
  paymentId: string | null,
  effectiveRule: EffectiveRefundRule,
  refundFn: typeof refundStripePaymentIntent,
  nowMsOverride?: number
): Promise<{
  refunded: boolean;
  refundId: string | null;
  refundTier: RefundTier;
  refundPercentage: 100 | 50 | 0;
  refundAmountMinor: number;
  currency: string;
  paymentForfeited: boolean;
}> {
  const paymentRow = await lockActivePaymentForRegistration(
    client,
    tournamentId,
    userId,
    paymentId
  );
  if (!paymentRow) {
    return {
      refunded: false,
      refundId: null,
      refundTier: "none",
      refundPercentage: 0,
      refundAmountMinor: 0,
      currency: "inr",
      paymentForfeited: false,
    };
  }

  const paidAtMs = new Date(paymentRow.effective_paid_at).valueOf();
  const evalNowMs =
    typeof nowMsOverride === "number"
      ? nowMsOverride
      : new Date(paymentRow.db_now).valueOf();

  const eligibility = evaluateRefundEligibility({
    amountMinor: Number(paymentRow.amount_minor),
    paidAtMs,
    nowMs: evalNowMs,
    fullRefundMinutes: effectiveRule.fullRefundMinutes,
    halfRefundMinutes: effectiveRule.halfRefundMinutes,
  });

  if (eligibility.tier === "none" || eligibility.refundAmountMinor <= 0) {
    // Transition away from 'paid' so uq_tournament_payments_active_paid permits future re-entry
    // and admin tournament cancellation does not refund already-forfeited withdrawals.
    await client.query(
      `UPDATE tournament_payments
       SET status = 'forfeited',
           refund_amount_minor = 0,
           refund_percentage = 0,
           refund_tier = 'none',
           failure_reason = $1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [
        `Withdrew after ${effectiveRule.halfRefundMinutes}-minute refund window (no refund)`,
        paymentRow.id,
      ]
    );

    return {
      refunded: false,
      refundId: null,
      refundTier: "none",
      refundPercentage: 0,
      refundAmountMinor: 0,
      currency: paymentRow.currency,
      paymentForfeited: true,
    };
  }

  if (!paymentRow.stripe_payment_intent_id) {
    throw new TournamentServiceError(
      502,
      "Unable to locate Stripe payment intent for automatic refund"
    );
  }

  const refund = await refundFn({
    paymentIntentId: paymentRow.stripe_payment_intent_id,
    idempotencyKey: `withdraw_refund_${paymentRow.id}`,
    ...(eligibility.tier === "half"
      ? { amountMinor: eligibility.refundAmountMinor }
      : {}),
    reason: "requested_by_customer",
    metadata: {
      tournamentId,
      userId,
      paymentId: paymentRow.id,
      refundTier: eligibility.tier,
      refundPercentage: String(eligibility.refundPercentage),
      refundAmountMinor: String(eligibility.refundAmountMinor),
    },
  });

  await client.query(
    `UPDATE tournament_payments
     SET status = 'refunded',
         stripe_refund_id = $1,
         refund_amount_minor = $2,
         refund_percentage = $3,
         refund_tier = $4,
         refunded_at = CURRENT_TIMESTAMP,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $5`,
    [
      refund.id,
      eligibility.refundAmountMinor,
      eligibility.refundPercentage,
      eligibility.tier,
      paymentRow.id,
    ]
  );

  return {
    refunded: true,
    refundId: refund.id,
    refundTier: eligibility.tier,
    refundPercentage: eligibility.refundPercentage,
    refundAmountMinor: eligibility.refundAmountMinor,
    currency: paymentRow.currency,
    paymentForfeited: false,
  };
}

/**
 * Compute authoritative refund preview for an enrolled player by comparing
 * `CURRENT_TIMESTAMP` against `tournament_payments.paid_at`.
 */
export async function getTournamentRefundPreview(
  tournamentId: string,
  userId: string,
  options: { nowMs?: number } = {}
): Promise<TournamentRefundPreview> {
  assertValidUuid(tournamentId);
  assertValidUuid(userId, "User ID");

  const globalRule = await getGlobalRefundRule();

  const tourneyRes = await query(
    `SELECT ${TOURNAMENT_RETURNING_COLUMNS}
     FROM tournaments
     WHERE id = $1
     LIMIT 1`,
    [tournamentId]
  );
  const tourneyRow = tourneyRes.rows[0] as DbTournamentRow | undefined;
  if (!tourneyRow) {
    throw new TournamentServiceError(404, "Tournament not found");
  }

  const effectiveRule = resolveEffectiveRefundRule(tourneyRow, globalRule);

  const regRes = await query(
    `SELECT id, payment_id
     FROM tournament_registrations
     WHERE tournament_id = $1 AND user_id = $2
     LIMIT 1`,
    [tournamentId, userId]
  );
  const regRow = regRes.rows[0] as { id: string; payment_id: string | null } | undefined;
  if (!regRow) {
    throw new TournamentServiceError(404, "You are not registered for this tournament");
  }

  const paymentRes = regRow.payment_id
    ? await query(
        `SELECT status, amount_minor, currency,
                COALESCE(paid_at, created_at) AS effective_paid_at,
                CURRENT_TIMESTAMP AS db_now
         FROM tournament_payments
         WHERE id = $1
         LIMIT 1`,
        [regRow.payment_id]
      )
    : await query(
        `SELECT status, amount_minor, currency,
                COALESCE(paid_at, created_at) AS effective_paid_at,
                CURRENT_TIMESTAMP AS db_now
         FROM tournament_payments
         WHERE tournament_id = $1 AND user_id = $2 AND status = 'paid'
         ORDER BY paid_at DESC NULLS LAST, created_at DESC
         LIMIT 1`,
        [tournamentId, userId]
      );

  const paymentRow = paymentRes.rows[0] as
    | {
        status: string;
        amount_minor: number;
        currency: string;
        effective_paid_at: Date | string;
        db_now: Date | string;
      }
    | undefined;

  if (!paymentRow || paymentRow.status !== "paid") {
    const nowIso = new Date(options.nowMs ?? Date.now()).toISOString();
    return {
      tournamentId,
      isPaid: false,
      amountMinor: 0,
      currency: "inr",
      paidAt: null,
      evaluatedAt: nowIso,
      elapsedMinutes: 0,
      fullRefundMinutes: effectiveRule.fullRefundMinutes,
      halfRefundMinutes: effectiveRule.halfRefundMinutes,
      ruleSource: effectiveRule.source,
      tier: "none",
      refundPercentage: 0,
      refundAmountMinor: 0,
      fullDeadlineAt: null,
      halfDeadlineAt: null,
    };
  }

  const paidAtMs = new Date(paymentRow.effective_paid_at).valueOf();
  const evalNowMs =
    typeof options.nowMs === "number"
      ? options.nowMs
      : new Date(paymentRow.db_now).valueOf();

  const eligibility = evaluateRefundEligibility({
    amountMinor: Number(paymentRow.amount_minor),
    paidAtMs,
    nowMs: evalNowMs,
    fullRefundMinutes: effectiveRule.fullRefundMinutes,
    halfRefundMinutes: effectiveRule.halfRefundMinutes,
  });

  return {
    tournamentId,
    isPaid: true,
    amountMinor: Number(paymentRow.amount_minor),
    currency: (paymentRow.currency || "inr").toLowerCase(),
    paidAt: new Date(paidAtMs).toISOString(),
    evaluatedAt: new Date(evalNowMs).toISOString(),
    elapsedMinutes: Number((eligibility.elapsedMs / 60_000).toFixed(2)),
    fullRefundMinutes: effectiveRule.fullRefundMinutes,
    halfRefundMinutes: effectiveRule.halfRefundMinutes,
    ruleSource: effectiveRule.source,
    tier: eligibility.tier,
    refundPercentage: eligibility.refundPercentage,
    refundAmountMinor: eligibility.refundAmountMinor,
    fullDeadlineAt: eligibility.fullDeadlineAt,
    halfDeadlineAt: eligibility.halfDeadlineAt,
  };
}

/**
 * Withdraw an authenticated player's registration from an upcoming tournament atomically,
 * evaluating `tournament_payments.paid_at` against the effective refund rule to issue
 * a 100% full refund, 50% half refund, or 0% no-refund withdrawal.
 */
export async function unregisterPlayerFromTournament(
  tournamentId: string,
  userId: string,
  options: { refundFn?: typeof refundStripePaymentIntent; nowMs?: number } = {}
): Promise<WithdrawTournamentResult> {
  assertValidUuid(tournamentId);
  assertValidUuid(userId, "User ID");

  const refundFn = options.refundFn ?? refundStripePaymentIntent;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const globalRule = await getGlobalRefundRule(client);

    const tourneyRes = await client.query<DbTournamentRow>(
      `SELECT ${TOURNAMENT_RETURNING_COLUMNS}
       FROM tournaments
       WHERE id = $1
       FOR UPDATE`,
      [tournamentId]
    );

    const row = tourneyRes.rows[0];
    if (!row) {
      throw new TournamentServiceError(404, "Tournament not found");
    }

    if (row.status !== "upcoming") {
      throw new TournamentServiceError(
        400,
        "Cannot withdraw from a tournament that has already started or ended"
      );
    }

    const regRes = await client.query<{ id: string; payment_id: string | null }>(
      `SELECT id, payment_id
       FROM tournament_registrations
       WHERE tournament_id = $1 AND user_id = $2
       FOR UPDATE`,
      [tournamentId, userId]
    );
    const regRow = regRes.rows[0];
    if (!regRow) {
      throw new TournamentServiceError(404, "You are not registered for this tournament");
    }

    const effectiveRule = resolveEffectiveRefundRule(row, globalRule);
    const refundOutcome = await refundPaidRegistrationIfPresent(
      client,
      tournamentId,
      userId,
      regRow.payment_id,
      effectiveRule,
      refundFn,
      options.nowMs
    );

    await client.query(`DELETE FROM tournament_registrations WHERE id = $1`, [regRow.id]);

    const updatedRes = await client.query<DbTournamentRow>(
      `UPDATE tournaments
       SET registered_players = GREATEST(0, registered_players - 1),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING ${TOURNAMENT_RETURNING_COLUMNS},
                 false AS is_registered`,
      [tournamentId]
    );

    await client.query("COMMIT");
    const withdrawnTournament = serializeTournament(updatedRes.rows[0], globalRule);
    const refundNote = refundOutcome.refunded
      ? ` (${refundOutcome.refundPercentage}% refund issued)`
      : "";
    void createInboxNotificationSafe({
      userId,
      category: "tournaments",
      kind: "tournament_withdrawn",
      title: "Tournament Withdrawal",
      body: `You withdrew from ${withdrawnTournament.name}${refundNote}.`,
      metadata: {
        tournamentId: withdrawnTournament.id,
        tournamentName: withdrawnTournament.name,
        refunded: refundOutcome.refunded,
        refundPercentage: refundOutcome.refundPercentage,
        actionLabel: "View Results",
        actionUrl: "/tournaments",
      },
    });
    return {
      tournament: withdrawnTournament,
      refunded: refundOutcome.refunded,
      refundId: refundOutcome.refundId,
      refundTier: refundOutcome.refundTier,
      refundPercentage: refundOutcome.refundPercentage,
      refundAmountMinor: refundOutcome.refundAmountMinor,
      currency: refundOutcome.currency,
      paymentForfeited: refundOutcome.paymentForfeited,
    };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
