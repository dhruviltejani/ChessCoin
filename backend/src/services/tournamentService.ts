import { pool, query } from "../config/db.js";
import {
  deriveTimeClass,
  type CreateTournamentInput,
  type TournamentFormat,
  type TournamentStatus,
  type TournamentTimeClass,
  type UpdateTournamentInput,
} from "../schemas/tournamentSchema.js";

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
  isRegistered?: boolean;
}

interface DbTournamentRow {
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
  is_registered?: boolean;
}

export class TournamentServiceError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertValidUuid(id: string, label = "Tournament ID"): void {
  if (!UUID_REGEX.test(id)) {
    throw new TournamentServiceError(400, `Invalid ${label}`);
  }
}

function serializeTournament(row: DbTournamentRow): TournamentRecord {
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
    ...(typeof row.is_registered === "boolean"
      ? { isRegistered: row.is_registered }
      : {}),
  };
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
    `SELECT id, name, format, time_control, time_class, starts_at, entry_fee, prize_pool,
            max_players, registered_players, status, created_by_admin_id, created_at, updated_at
     FROM tournaments
     ORDER BY starts_at ASC, created_at DESC`
  );
  return (res.rows as DbTournamentRow[]).map(serializeTournament);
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
                (tr.id IS NOT NULL) AS is_registered
         FROM tournaments t
         LEFT JOIN tournament_registrations tr
           ON tr.tournament_id = t.id AND tr.user_id = $1
         WHERE t.status IN ('live', 'upcoming', 'completed')
         ORDER BY
           CASE t.status WHEN 'live' THEN 0 WHEN 'upcoming' THEN 1 ELSE 2 END,
           CASE WHEN t.status = 'completed' THEN t.starts_at END DESC,
           t.starts_at ASC`,
        [userId]
      )
    : await query(
        `SELECT id, name, format, time_control, time_class, starts_at, entry_fee, prize_pool,
                max_players, registered_players, status, created_by_admin_id, created_at, updated_at,
                false AS is_registered
         FROM tournaments
         WHERE status IN ('live', 'upcoming', 'completed')
         ORDER BY
           CASE status WHEN 'live' THEN 0 WHEN 'upcoming' THEN 1 ELSE 2 END,
           CASE WHEN status = 'completed' THEN starts_at END DESC,
           starts_at ASC`
      );

  return (res.rows as DbTournamentRow[]).map(serializeTournament);
}

/**
 * Retrieve a single tournament by ID.
 */
export async function getTournamentById(id: string): Promise<TournamentRecord> {
  assertValidUuid(id);
  const res = await query(
    `SELECT id, name, format, time_control, time_class, starts_at, entry_fee, prize_pool,
            max_players, registered_players, status, created_by_admin_id, created_at, updated_at
     FROM tournaments
     WHERE id = $1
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
       created_by_admin_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9, $10)
     RETURNING id, name, format, time_control, time_class, starts_at, entry_fee, prize_pool,
               max_players, registered_players, status, created_by_admin_id, created_at, updated_at`,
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
    ]
  );

  return serializeTournament(res.rows[0] as DbTournamentRow);
}

/**
 * Update an existing tournament from the Manage Tournaments table.
 */
export async function updateTournament(
  id: string,
  input: UpdateTournamentInput
): Promise<TournamentRecord> {
  assertValidUuid(id);
  const existing = await getTournamentById(id);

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

  if (nextMaxPlayers < existing.registeredPlayers) {
    throw new TournamentServiceError(
      400,
      `Max player capacity cannot be lower than enrolled players (${existing.registeredPlayers})`
    );
  }

  const res = await query(
    `UPDATE tournaments
     SET name = $1,
         format = $2,
         time_control = $3,
         time_class = $4,
         starts_at = $5,
         entry_fee = $6,
         prize_pool = $7,
         max_players = $8,
         status = $9,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $10
     RETURNING id, name, format, time_control, time_class, starts_at, entry_fee, prize_pool,
               max_players, registered_players, status, created_by_admin_id, created_at, updated_at`,
    [
      nextName,
      nextFormat,
      nextTimeControl,
      nextTimeClass,
      nextStartsAt,
      nextEntryFee,
      nextPrizePool,
      nextMaxPlayers,
      nextStatus,
      id,
    ]
  );

  return serializeTournament(res.rows[0] as DbTournamentRow);
}

/**
 * Delete a tournament from PostgreSQL.
 */
export async function deleteTournament(id: string): Promise<void> {
  assertValidUuid(id);
  const res = await query("DELETE FROM tournaments WHERE id = $1 RETURNING id", [id]);
  if (res.rows.length === 0) {
    throw new TournamentServiceError(404, "Tournament not found");
  }
}

/**
 * Enroll an authenticated player into an upcoming/live tournament atomically.
 */
export async function registerPlayerForTournament(
  tournamentId: string,
  userId: string
): Promise<TournamentRecord> {
  assertValidUuid(tournamentId);
  assertValidUuid(userId, "User ID");

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const tourneyRes = await client.query<DbTournamentRow>(
      `SELECT id, name, format, time_control, time_class, starts_at, entry_fee, prize_pool,
              max_players, registered_players, status, created_by_admin_id, created_at, updated_at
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
      `INSERT INTO tournament_registrations (tournament_id, user_id) VALUES ($1, $2)`,
      [tournamentId, userId]
    );

    const updatedRes = await client.query<DbTournamentRow>(
      `UPDATE tournaments
       SET registered_players = registered_players + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING id, name, format, time_control, time_class, starts_at, entry_fee, prize_pool,
                 max_players, registered_players, status, created_by_admin_id, created_at, updated_at,
                 true AS is_registered`,
      [tournamentId]
    );

    await client.query("COMMIT");
    return serializeTournament(updatedRes.rows[0]);
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Withdraw an authenticated player's registration from an upcoming tournament atomically.
 */
export async function unregisterPlayerFromTournament(
  tournamentId: string,
  userId: string
): Promise<TournamentRecord> {
  assertValidUuid(tournamentId);
  assertValidUuid(userId, "User ID");

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const tourneyRes = await client.query<DbTournamentRow>(
      `SELECT id, name, format, time_control, time_class, starts_at, entry_fee, prize_pool,
              max_players, registered_players, status, created_by_admin_id, created_at, updated_at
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

    const delRes = await client.query(
      `DELETE FROM tournament_registrations WHERE tournament_id = $1 AND user_id = $2 RETURNING id`,
      [tournamentId, userId]
    );
    if (delRes.rows.length === 0) {
      throw new TournamentServiceError(404, "You are not registered for this tournament");
    }

    const updatedRes = await client.query<DbTournamentRow>(
      `UPDATE tournaments
       SET registered_players = GREATEST(0, registered_players - 1),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING id, name, format, time_control, time_class, starts_at, entry_fee, prize_pool,
                 max_players, registered_players, status, created_by_admin_id, created_at, updated_at,
                 false AS is_registered`,
      [tournamentId]
    );

    await client.query("COMMIT");
    return serializeTournament(updatedRes.rows[0]);
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
