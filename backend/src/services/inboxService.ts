import { z } from "zod";
import { pool, query } from "../config/db.js";
import { presenceStore, type UserPresenceStatus } from "../realtime/presence.js";
import { realtimePubSub } from "../realtime/pubsub.js";
import { DEFAULT_INITIAL_RATING } from "../utils/elo.js";
import { getLeagueTier, isLeagueTierId } from "../utils/leagueRules.js";

export type InboxCategory = "tournaments" | "leagues" | "friend_requests" | "system";
export type InboxKind =
  | "tournament_joined"
  | "tournament_withdrawn"
  | "tournament_cancelled"
  | "tournament_payout"
  | "league_update"
  | "league_calibrated"
  | "friend_request"
  | "friend_accepted"
  | "system_alert";

export interface InboxNotificationDto {
  id: string;
  category: InboxCategory;
  kind: InboxKind;
  title: string;
  body: string;
  metadata: Record<string, unknown>;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface InboxCountsDto {
  all: number;
  unread: number;
  tournaments: number;
  leagues: number;
  friend_requests: number;
  system: number;
}

export interface UserInboxResponse {
  items: InboxNotificationDto[];
  counts: InboxCountsDto;
}

export interface FriendSummaryDto {
  friendshipId: string;
  userId: string;
  displayName: string;
  handle: string;
  avatarPiece: string;
  bestRating: number;
  connectedAt: string;
  presence: UserPresenceStatus;
}

export interface IncomingFriendRequestDto {
  friendshipId: string;
  userId: string;
  displayName: string;
  handle: string;
  avatarPiece: string;
  bestRating: number;
  createdAt: string;
}

export type PlayerRelationshipStatus =
  | "none"
  | "pending_sent"
  | "pending_received"
  | "accepted";

export interface PlayerDirectoryEntryDto {
  userId: string;
  displayName: string;
  handle: string;
  avatarPiece: string;
  bestRating: number;
  relationshipStatus: PlayerRelationshipStatus;
  friendshipId: string | null;
}

export interface FriendsOverviewResponse {
  friends: FriendSummaryDto[];
  incomingRequests: IncomingFriendRequestDto[];
  directory: PlayerDirectoryEntryDto[];
}

export class InboxServiceError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export const inboxQuerySchema = z.object({
  category: z
    .enum(["all", "tournaments", "leagues", "friend_requests", "system"])
    .optional()
    .default("all"),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
});

export const sendFriendRequestSchema = z.object({
  handle: z
    .string()
    .trim()
    .transform((v) => v.replace(/^@/, ""))
    .pipe(z.string().min(3, "Handle must be at least 3 characters").max(20)),
});

export const respondFriendRequestSchema = z.object({
  action: z.enum(["accept", "decline"]),
});

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(id: string, label = "ID"): void {
  if (!UUID_REGEX.test(id)) {
    throw new InboxServiceError(`Invalid ${label} format`, 400);
  }
}

function serializeNotificationRow(row: {
  id: string;
  category: string;
  kind: string;
  title: string;
  body: string;
  metadata: unknown;
  is_read: boolean;
  read_at: Date | string | null;
  created_at: Date | string;
}): InboxNotificationDto {
  return {
    id: row.id,
    category: row.category as InboxCategory,
    kind: row.kind as InboxKind,
    title: row.title,
    body: row.body,
    metadata:
      row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, unknown>)
        : {},
    isRead: Boolean(row.is_read),
    readAt: row.read_at
      ? row.read_at instanceof Date
        ? row.read_at.toISOString()
        : String(row.read_at)
      : null,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  };
}

export async function publishInboxUpdated(userId: string): Promise<void> {
  try {
    await realtimePubSub.publish({
      targetType: "user",
      targetId: `user:${userId}`,
      event: "inbox_updated",
      payload: { userId, serverNowEpochMs: Date.now() },
    });
  } catch {
    // Non-fatal if pubsub is closed during tests/shutdown
  }
}

export async function publishFriendsUpdated(userId: string): Promise<void> {
  try {
    await realtimePubSub.publish({
      targetType: "user",
      targetId: `user:${userId}`,
      event: "friends_updated",
      payload: { userId, serverNowEpochMs: Date.now() },
    });
  } catch {
    // Non-fatal if pubsub is closed during tests/shutdown
  }
}

export interface CreateInboxNotificationInput {
  userId: string;
  category: InboxCategory;
  kind: InboxKind;
  title: string;
  body: string;
  metadata?: Record<string, unknown>;
  sourceKey?: string | null;
  upsertOnSourceKey?: boolean;
  createdAt?: Date | string;
  isRead?: boolean;
}

/**
 * Safely insert a persistent notification into `inbox_notifications` without failing
 * caller workflows if the notification table is unavailable in legacy isolated scripts.
 */
export async function createInboxNotificationSafe(
  input: CreateInboxNotificationInput
): Promise<InboxNotificationDto | null> {
  try {
    const createdAtIso = input.createdAt
      ? new Date(input.createdAt).toISOString()
      : new Date().toISOString();

    const conflictClause = input.upsertOnSourceKey
      ? `ON CONFLICT (user_id, source_key) WHERE source_key IS NOT NULL DO UPDATE SET
           title = EXCLUDED.title,
           body = EXCLUDED.body,
           metadata = EXCLUDED.metadata,
           is_read = EXCLUDED.is_read,
           read_at = EXCLUDED.read_at,
           created_at = EXCLUDED.created_at`
      : `ON CONFLICT (user_id, source_key) WHERE source_key IS NOT NULL DO NOTHING`;

    const res = await query(
      `INSERT INTO inbox_notifications (
         user_id, category, kind, title, body, metadata, source_key, is_read, read_at, created_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10
       )
       ${conflictClause}
       RETURNING id, category, kind, title, body, metadata, is_read, read_at, created_at`,
      [
        input.userId,
        input.category,
        input.kind,
        input.title,
        input.body,
        JSON.stringify(input.metadata ?? {}),
        input.sourceKey ?? null,
        Boolean(input.isRead),
        input.isRead ? createdAtIso : null,
        createdAtIso,
      ]
    );

    if (res.rows.length > 0) {
      void publishInboxUpdated(input.userId);
      return serializeNotificationRow(res.rows[0]);
    }
    return null;
  } catch (err) {
    console.warn("[inbox] Non-fatal notification write skipped:", err);
    return null;
  }
}

/**
 * Sync existing user milestones (welcome alert, tournament enrollments, league ledger,
 * and friendships) into `inbox_notifications` idempotently using `source_key`.
 */
export async function syncUserInboxFromHistory(userId: string): Promise<void> {
  const userRes = await query(
    `SELECT display_name, created_at FROM users WHERE id = $1 LIMIT 1`,
    [userId]
  );
  if (userRes.rows.length === 0) return;
  const user = userRes.rows[0] as { display_name: string; created_at: Date | string };

  // 1. Welcome system alert (created once per user)
  await query(
    `INSERT INTO inbox_notifications (
       user_id, category, kind, title, body, metadata, source_key, is_read, created_at
     ) VALUES (
       $1, 'system', 'system_alert', 'Welcome to ChessCoin',
       $2, $3::jsonb, 'system:welcome', false, $4
     )
     ON CONFLICT (user_id, source_key) WHERE source_key IS NOT NULL DO NOTHING`,
    [
      userId,
      `Welcome ${user.display_name}! Explore live tournaments, competitive leagues, and post-game Stockfish analysis.`,
      JSON.stringify({ actionLabel: "Explore Arena", actionUrl: "/tournaments" }),
      new Date(user.created_at).toISOString(),
    ]
  );

  // 2. Backfill active/completed tournament registrations
  const tourneyRegs = await query(
    `SELECT
       tr.id AS registration_id,
       tr.created_at AS registered_at,
       t.id AS tournament_id,
       t.name,
       t.time_control,
       t.starts_at,
       t.status
     FROM tournament_registrations tr
     JOIN tournaments t ON t.id = tr.tournament_id
     WHERE tr.user_id = $1 AND t.status <> 'cancelled'
     ORDER BY tr.created_at DESC
     LIMIT 15`,
    [userId]
  );

  for (const rawRow of tourneyRegs.rows) {
    const row = rawRow as {
      registration_id: string;
      registered_at: Date | string;
      tournament_id: string;
      name: string;
      time_control: string;
      starts_at: Date | string;
      status: string;
    };
    await query(
      `INSERT INTO inbox_notifications (
         user_id, category, kind, title, body, metadata, source_key, is_read, created_at
       ) VALUES (
         $1, 'tournaments', 'tournament_joined', 'Tournament Joined',
         $2, $3::jsonb, $4, false, $5
       )
       ON CONFLICT (user_id, source_key) WHERE source_key IS NOT NULL DO NOTHING`,
      [
        userId,
        `You have successfully joined ${row.name} (${row.time_control}).`,
        JSON.stringify({
          tournamentId: row.tournament_id,
          tournamentName: row.name,
          timeControl: row.time_control,
          startsAt: new Date(row.starts_at).toISOString(),
          tournamentStatus: row.status,
          actionLabel: row.status === "completed" ? "View Results" : "View Lobby",
          actionUrl: "/tournaments",
        }),
        `tournament_joined:${row.tournament_id}`,
        new Date(row.registered_at).toISOString(),
      ]
    );
  }

  // 3. Backfill recent League LP / calibration events
  const leagueLedgerRes = await query(
    `SELECT
       l.id,
       l.game_id,
       l.event_kind,
       l.outcome,
       l.lp_delta,
       l.lp_after,
       l.lr_after,
       l.created_at,
       m.tier_id,
       c.cohort_name,
       pg.opponent_name
     FROM league_lp_ledger l
     LEFT JOIN league_memberships m ON m.season_id = l.season_id AND m.user_id = l.user_id
     LEFT JOIN league_cohorts c ON c.id = l.cohort_id
     LEFT JOIN player_games pg ON pg.game_id = l.game_id AND pg.user_id = l.user_id
     WHERE l.user_id = $1
     ORDER BY l.created_at DESC
     LIMIT 10`,
    [userId]
  );

  for (const rawRow of leagueLedgerRes.rows) {
    const row = rawRow as {
      id: string;
      game_id: string;
      event_kind: string;
      outcome: string;
      lp_delta: number;
      lp_after: number;
      lr_after: number;
      created_at: Date | string;
      tier_id: string | null;
      cohort_name: string | null;
      opponent_name: string | null;
    };
    const tierName =
      row.tier_id && isLeagueTierId(row.tier_id)
        ? getLeagueTier(row.tier_id).name
        : "Competitive League";
    const cohortLabel = row.cohort_name || "Division 1";
    const oppName = row.opponent_name || "opponent";
    const deltaSign = row.lp_delta >= 0 ? `+${row.lp_delta}` : `${row.lp_delta}`;

    const isPlacement = row.event_kind === "placement";
    const title = isPlacement ? "League Calibration Match" : "League Update";
    const body = isPlacement
      ? `Calibration match recorded (${row.outcome}) against ${oppName}. League Rating: ${row.lr_after} LR.`
      : `${tierName} • ${cohortLabel}: ${row.lp_after} LP (${deltaSign} LP) after your ${row.outcome} against ${oppName}.`;

    await query(
      `INSERT INTO inbox_notifications (
         user_id, category, kind, title, body, metadata, source_key, is_read, created_at
       ) VALUES (
         $1, 'leagues', $2, $3, $4, $5::jsonb, $6, false, $7
       )
       ON CONFLICT (user_id, source_key) WHERE source_key IS NOT NULL DO NOTHING`,
      [
        userId,
        isPlacement ? "league_calibrated" : "league_update",
        title,
        body,
        JSON.stringify({
          gameId: row.game_id,
          leagueName: tierName,
          cohortName: cohortLabel,
          lpDelta: Number(row.lp_delta),
          lpAfter: Number(row.lp_after),
          lrAfter: Number(row.lr_after),
          outcome: row.outcome,
          opponentName: oppName,
          actionLabel: "View Standings",
          actionUrl: "/leagues",
        }),
        `league_ledger:${row.id}`,
        new Date(row.created_at).toISOString(),
      ]
    );
  }

  // 4. Backfill pending incoming friend requests & accepted requests
  const friendRows = await query(
    `SELECT
       f.id AS friendship_id,
       f.requester_id,
       f.addressee_id,
       f.status,
       f.created_at,
       f.updated_at,
       ru.display_name AS req_name,
       ru.handle AS req_handle,
       COALESCE((SELECT MAX(rating) FROM player_ratings WHERE user_id = ru.id), $2)::int AS req_elo,
       au.display_name AS addr_name,
       au.handle AS addr_handle
     FROM friendships f
     JOIN users ru ON ru.id = f.requester_id
     JOIN users au ON au.id = f.addressee_id
     WHERE (f.addressee_id = $1 AND f.status = 'pending')
        OR (f.requester_id = $1 AND f.status = 'accepted')`,
    [userId, DEFAULT_INITIAL_RATING]
  );

  for (const rawRow of friendRows.rows) {
    const row = rawRow as {
      friendship_id: string;
      requester_id: string;
      addressee_id: string;
      status: string;
      created_at: Date | string;
      updated_at: Date | string;
      req_name: string;
      req_handle: string;
      req_elo: number;
      addr_name: string;
      addr_handle: string;
    };
    if (row.addressee_id === userId && row.status === "pending") {
      await query(
        `INSERT INTO inbox_notifications (
           user_id, category, kind, title, body, metadata, source_key, is_read, created_at
         ) VALUES (
           $1, 'friend_requests', 'friend_request', 'Friend Request',
           $2, $3::jsonb, $4, false, $5
         )
         ON CONFLICT (user_id, source_key) WHERE source_key IS NOT NULL DO NOTHING`,
        [
          userId,
          `${row.req_name} (${row.req_elo.toLocaleString("en-US")} ELO) sent you a friend request.`,
          JSON.stringify({
            friendshipId: row.friendship_id,
            friendUserId: row.requester_id,
            friendName: row.req_name,
            friendHandle: row.req_handle,
            friendElo: row.req_elo,
            actionState: "pending",
          }),
          `friend_req:${row.friendship_id}`,
          new Date(row.created_at).toISOString(),
        ]
      );
    } else if (row.requester_id === userId && row.status === "accepted") {
      await query(
        `INSERT INTO inbox_notifications (
           user_id, category, kind, title, body, metadata, source_key, is_read, created_at
         ) VALUES (
           $1, 'friend_requests', 'friend_accepted', 'Friend Request Accepted',
           $2, $3::jsonb, $4, true, $5
         )
         ON CONFLICT (user_id, source_key) WHERE source_key IS NOT NULL DO NOTHING`,
        [
          userId,
          `${row.addr_name} accepted your friend request.`,
          JSON.stringify({
            friendshipId: row.friendship_id,
            friendUserId: row.addressee_id,
            friendName: row.addr_name,
            friendHandle: row.addr_handle,
            actionLabel: "Challenge",
            actionUrl: "/play",
          }),
          `friend_acc:${row.friendship_id}`,
          new Date(row.updated_at).toISOString(),
        ]
      );
    }
  }
}

export async function getUserInbox(
  userId: string,
  options: { category?: "all" | InboxCategory; limit?: number } = {}
): Promise<UserInboxResponse> {
  await syncUserInboxFromHistory(userId);

  const category = options.category ?? "all";
  const limit = options.limit ?? 50;

  const [itemsRes, countsRes] = await Promise.all([
    query(
      `SELECT id, category, kind, title, body, metadata, is_read, read_at, created_at
       FROM inbox_notifications
       WHERE user_id = $1
         AND ($2 = 'all' OR category = $2)
       ORDER BY created_at DESC, id DESC
       LIMIT $3`,
      [userId, category, limit]
    ),
    query(
      `SELECT
         COUNT(*)::int AS all_count,
         COUNT(*) FILTER (WHERE is_read = false)::int AS unread_count,
         COUNT(*) FILTER (WHERE category = 'tournaments')::int AS tournaments_count,
         COUNT(*) FILTER (WHERE category = 'leagues')::int AS leagues_count,
         COUNT(*) FILTER (WHERE category = 'friend_requests')::int AS friend_requests_count,
         COUNT(*) FILTER (WHERE category = 'system')::int AS system_count
       FROM inbox_notifications
       WHERE user_id = $1`,
      [userId]
    ),
  ]);

  const c = countsRes.rows[0] ?? {
    all_count: 0,
    unread_count: 0,
    tournaments_count: 0,
    leagues_count: 0,
    friend_requests_count: 0,
    system_count: 0,
  };

  return {
    items: itemsRes.rows.map(serializeNotificationRow),
    counts: {
      all: Number(c.all_count ?? 0),
      unread: Number(c.unread_count ?? 0),
      tournaments: Number(c.tournaments_count ?? 0),
      leagues: Number(c.leagues_count ?? 0),
      friend_requests: Number(c.friend_requests_count ?? 0),
      system: Number(c.system_count ?? 0),
    },
  };
}

export async function markInboxNotificationRead(
  userId: string,
  notificationId: string
): Promise<InboxNotificationDto> {
  assertUuid(notificationId, "Notification ID");

  const res = await query(
    `UPDATE inbox_notifications
     SET is_read = true,
         read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
     WHERE id = $1 AND user_id = $2
     RETURNING id, category, kind, title, body, metadata, is_read, read_at, created_at`,
    [notificationId, userId]
  );

  if (res.rows.length === 0) {
    throw new InboxServiceError("Inbox notification not found", 404);
  }

  return serializeNotificationRow(res.rows[0]);
}

export async function markAllInboxNotificationsRead(
  userId: string
): Promise<{ updatedCount: number }> {
  const res = await query(
    `UPDATE inbox_notifications
     SET is_read = true,
         read_at = CURRENT_TIMESTAMP
     WHERE user_id = $1 AND is_read = false`,
    [userId]
  );

  return { updatedCount: res.rowCount ?? 0 };
}

export async function sendFriendRequest(
  requesterId: string,
  targetHandleRaw: string
): Promise<{ friendshipId: string; status: string; targetHandle: string }> {
  const targetHandle = targetHandleRaw.replace(/^@/, "").trim();
  if (!targetHandle) {
    throw new InboxServiceError("Player handle is required", 400);
  }

  const targetRes = await query(
    `SELECT id, display_name, handle
     FROM users
     WHERE LOWER(handle) = LOWER($1)
     LIMIT 1`,
    [targetHandle]
  );

  if (targetRes.rows.length === 0) {
    throw new InboxServiceError(`Player "@${targetHandle}" not found`, 404);
  }

  const addressee = targetRes.rows[0] as { id: string; display_name: string; handle: string };
  if (addressee.id === requesterId) {
    throw new InboxServiceError("You cannot send a friend request to yourself", 400);
  }

  const requesterRes = await query(
    `SELECT
       u.display_name,
       u.handle,
       COALESCE((SELECT MAX(rating) FROM player_ratings WHERE user_id = u.id), $2)::int AS best_elo
     FROM users u
     WHERE u.id = $1
     LIMIT 1`,
    [requesterId, DEFAULT_INITIAL_RATING]
  );

  if (requesterRes.rows.length === 0) {
    throw new InboxServiceError("Authenticated user not found", 404);
  }
  const requester = requesterRes.rows[0] as {
    display_name: string;
    handle: string;
    best_elo: number;
  };

  const existingRes = await query(
    `SELECT id, status, requester_id
     FROM friendships
     WHERE LEAST(requester_id, addressee_id) = LEAST($1::uuid, $2::uuid)
       AND GREATEST(requester_id, addressee_id) = GREATEST($1::uuid, $2::uuid)
     LIMIT 1`,
    [requesterId, addressee.id]
  );

  let friendshipId: string;
  if (existingRes.rows.length > 0) {
    const existing = existingRes.rows[0] as {
      id: string;
      status: string;
      requester_id: string;
    };
    if (existing.status === "accepted") {
      throw new InboxServiceError(`You are already friends with ${addressee.display_name}`, 409);
    }
    if (existing.status === "pending") {
      throw new InboxServiceError(
        existing.requester_id === requesterId
          ? `Friend request already sent to ${addressee.display_name}`
          : `${addressee.display_name} already sent you a friend request — check your Inbox`,
        409
      );
    }
    const reopened = await query(
      `UPDATE friendships
       SET requester_id = $2,
           addressee_id = $3,
           status = 'pending',
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING id`,
      [existing.id, requesterId, addressee.id]
    );
    friendshipId = (reopened.rows[0] as { id: string }).id;
  } else {
    const inserted = await query(
      `INSERT INTO friendships (requester_id, addressee_id, status)
       VALUES ($1, $2, 'pending')
       RETURNING id`,
      [requesterId, addressee.id]
    );
    friendshipId = (inserted.rows[0] as { id: string }).id;
  }

  await createInboxNotificationSafe({
    userId: addressee.id,
    category: "friend_requests",
    kind: "friend_request",
    title: "Friend Request",
    body: `${requester.display_name} (${requester.best_elo.toLocaleString("en-US")} ELO) sent you a friend request.`,
    metadata: {
      friendshipId,
      friendUserId: requesterId,
      friendName: requester.display_name,
      friendHandle: requester.handle,
      friendElo: requester.best_elo,
      actionState: "pending",
    },
    sourceKey: `friend_req:${friendshipId}:${Date.now()}`,
  });

  void publishFriendsUpdated(requesterId);
  void publishFriendsUpdated(addressee.id);

  return {
    friendshipId,
    status: "pending",
    targetHandle: addressee.handle,
  };
}

export async function respondToFriendRequest(
  userId: string,
  friendshipId: string,
  action: "accept" | "decline"
): Promise<{ friendshipId: string; status: "accepted" | "declined" }> {
  assertUuid(friendshipId, "Friendship ID");

  const client = await pool.connect();
  let requesterId = "";
  let addresseeName = "";
  let addresseeHandle = "";

  try {
    await client.query("BEGIN");

    const fRes = await client.query<{
      id: string;
      requester_id: string;
      addressee_id: string;
      status: string;
    }>(
      `SELECT id, requester_id, addressee_id, status
       FROM friendships
       WHERE id = $1
       FOR UPDATE`,
      [friendshipId]
    );

    if (fRes.rows.length === 0) {
      throw new InboxServiceError("Friend request not found", 404);
    }

    const row = fRes.rows[0];
    if (row.addressee_id !== userId) {
      throw new InboxServiceError("You can only respond to incoming friend requests", 403);
    }
    if (row.status !== "pending") {
      throw new InboxServiceError(`Friend request was already ${row.status}`, 409);
    }

    const nextStatus = action === "accept" ? "accepted" : "declined";
    await client.query(
      `UPDATE friendships
       SET status = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [friendshipId, nextStatus]
    );

    const userRes = await client.query<{ display_name: string; handle: string }>(
      `SELECT display_name, handle FROM users WHERE id = $1 LIMIT 1`,
      [userId]
    );
    addresseeName = userRes.rows[0]?.display_name || "Player";
    addresseeHandle = userRes.rows[0]?.handle || "";
    requesterId = row.requester_id;

    await client.query(
      `UPDATE inbox_notifications
       SET is_read = true,
           read_at = COALESCE(read_at, CURRENT_TIMESTAMP),
           metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{actionState}', to_jsonb($3::text))
       WHERE user_id = $1
         AND kind = 'friend_request'
         AND metadata->>'friendshipId' = $2`,
      [userId, friendshipId, nextStatus]
    );

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  if (action === "accept" && requesterId) {
    await createInboxNotificationSafe({
      userId: requesterId,
      category: "friend_requests",
      kind: "friend_accepted",
      title: "Friend Request Accepted",
      body: `${addresseeName} accepted your friend request.`,
      metadata: {
        friendshipId,
        friendUserId: userId,
        friendName: addresseeName,
        friendHandle: addresseeHandle,
        actionLabel: "Challenge",
        actionUrl: "/play",
      },
      sourceKey: `friend_acc:${friendshipId}`,
    });
  }

  void publishInboxUpdated(userId);
  void publishFriendsUpdated(userId);
  if (requesterId) {
    void publishFriendsUpdated(requesterId);
  }
  return {
    friendshipId,
    status: action === "accept" ? "accepted" : "declined",
  };
}

function resolveRelationshipStatus(
  viewerId: string,
  row: {
    friendship_id?: string | null;
    friendship_status?: string | null;
    friendship_requester_id?: string | null;
  }
): { relationshipStatus: PlayerRelationshipStatus; friendshipId: string | null } {
  const fid = row.friendship_id ?? null;
  const st = row.friendship_status ?? null;
  if (!fid || !st || st === "declined") {
    return { relationshipStatus: "none", friendshipId: null };
  }
  if (st === "accepted") {
    return { relationshipStatus: "accepted", friendshipId: fid };
  }
  if (st === "pending") {
    return {
      relationshipStatus:
        row.friendship_requester_id === viewerId ? "pending_sent" : "pending_received",
      friendshipId: fid,
    };
  }
  return { relationshipStatus: "none", friendshipId: null };
}

export async function listAcceptedFriends(userId: string): Promise<FriendSummaryDto[]> {
  const res = await query(
    `SELECT
       f.id AS friendship_id,
       u.id AS friend_id,
       u.display_name,
       u.handle,
       u.avatar_piece,
       COALESCE((SELECT MAX(rating) FROM player_ratings WHERE user_id = u.id), $2)::int AS best_rating,
       f.updated_at
     FROM friendships f
     JOIN users u ON u.id = CASE
       WHEN f.requester_id = $1 THEN f.addressee_id
       ELSE f.requester_id
     END
     WHERE (f.requester_id = $1 OR f.addressee_id = $1)
       AND f.status = 'accepted'
     ORDER BY f.updated_at DESC`,
    [userId, DEFAULT_INITIAL_RATING]
  );

  const presences = await Promise.all(
    res.rows.map((raw) =>
      presenceStore.getUserPresence((raw as { friend_id: string }).friend_id)
    )
  );

  const items = res.rows.map((raw, idx) => {
    const r = raw as {
      friendship_id: string;
      friend_id: string;
      display_name: string;
      handle: string;
      avatar_piece: string;
      best_rating: number;
      updated_at: Date | string;
    };
    return {
      friendshipId: r.friendship_id,
      userId: r.friend_id,
      displayName: r.display_name,
      handle: r.handle,
      avatarPiece: r.avatar_piece,
      bestRating: Number(r.best_rating),
      connectedAt:
        r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
      presence: presences[idx]?.status ?? ("offline" as UserPresenceStatus),
    };
  });

  // Order live players (in_game / online) ahead of offline friends
  const orderWeight: Record<UserPresenceStatus, number> = {
    online: 0,
    in_game: 1,
    offline: 2,
  };
  items.sort((a, b) => orderWeight[a.presence] - orderWeight[b.presence]);
  return items;
}

export async function listIncomingFriendRequests(
  userId: string
): Promise<IncomingFriendRequestDto[]> {
  const res = await query(
    `SELECT
       f.id AS friendship_id,
       ru.id AS requester_id,
       ru.display_name,
       ru.handle,
       ru.avatar_piece,
       COALESCE((SELECT MAX(rating) FROM player_ratings WHERE user_id = ru.id), $2)::int AS best_rating,
       f.created_at
     FROM friendships f
     JOIN users ru ON ru.id = f.requester_id
     WHERE f.addressee_id = $1
       AND f.status = 'pending'
     ORDER BY f.created_at DESC`,
    [userId, DEFAULT_INITIAL_RATING]
  );

  return res.rows.map((raw) => {
    const r = raw as {
      friendship_id: string;
      requester_id: string;
      display_name: string;
      handle: string;
      avatar_piece: string;
      best_rating: number;
      created_at: Date | string;
    };
    return {
      friendshipId: r.friendship_id,
      userId: r.requester_id,
      displayName: r.display_name,
      handle: r.handle,
      avatarPiece: r.avatar_piece,
      bestRating: Number(r.best_rating),
      createdAt:
        r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    };
  });
}

export function parsePlayerSearchQuery(rawQuery: string): {
  trimmed: string;
  eloTarget: number | null;
  eloMin: number | null;
} {
  const trimmed = rawQuery.trim().replace(/^@/, "").trim();
  const minMatch = trimmed.match(/^>=\s*(\d{3,4})$/) || trimmed.match(/^>\s*(\d{3,4})$/);
  if (minMatch) {
    return {
      trimmed,
      eloTarget: null,
      eloMin: Number(minMatch[1]),
    };
  }
  const exactNum = trimmed.match(/^(\d{3,4})(?:\s*elo)?$/i);
  if (exactNum) {
    return {
      trimmed,
      eloTarget: Number(exactNum[1]),
      eloMin: null,
    };
  }
  return { trimmed, eloTarget: null, eloMin: null };
}

export async function searchPlayersDirectory(
  viewerId: string,
  rawQuery = "",
  limit = 12
): Promise<PlayerDirectoryEntryDto[]> {
  const { trimmed, eloTarget, eloMin } = parsePlayerSearchQuery(rawQuery);
  const safeLimit = Math.max(1, Math.min(30, Math.round(limit)));

  let whereClause = "1 = 1";
  let orderClause =
    "CASE WHEN friendship_status IS NULL OR friendship_status = 'declined' THEN 0 ELSE 1 END ASC, best_rating DESC, created_at DESC";
  const params: unknown[] = [viewerId, DEFAULT_INITIAL_RATING];

  if (eloMin !== null) {
    params.push(eloMin, safeLimit);
    whereClause = "best_rating >= $3";
    orderClause = "best_rating ASC, display_name ASC";
  } else if (eloTarget !== null) {
    params.push(eloTarget - 200, eloTarget + 200, eloTarget, safeLimit);
    whereClause = "best_rating BETWEEN $3 AND $4";
    orderClause = "ABS(best_rating - $5) ASC, display_name ASC";
  } else if (trimmed.length > 0) {
    const likePattern = `%${trimmed}%`;
    const prefixPattern = `${trimmed}%`;
    params.push(likePattern, prefixPattern, safeLimit);
    whereClause =
      "(LOWER(handle) LIKE LOWER($3) OR LOWER(display_name) LIKE LOWER($3))";
    orderClause =
      "CASE WHEN LOWER(handle) LIKE LOWER($4) OR LOWER(display_name) LIKE LOWER($4) THEN 0 ELSE 1 END ASC, best_rating DESC";
  } else {
    params.push(safeLimit);
  }

  const limitParamIdx = params.length;

  const res = await query(
    `WITH player_pool AS (
       SELECT
         u.id AS user_id,
         u.display_name,
         u.handle,
         u.avatar_piece,
         u.created_at,
         COALESCE((SELECT MAX(rating) FROM player_ratings WHERE user_id = u.id), $2)::int AS best_rating,
         f.id AS friendship_id,
         f.status AS friendship_status,
         f.requester_id AS friendship_requester_id
       FROM users u
       LEFT JOIN friendships f
         ON LEAST(f.requester_id, f.addressee_id) = LEAST($1::uuid, u.id)
        AND GREATEST(f.requester_id, f.addressee_id) = GREATEST($1::uuid, u.id)
       WHERE u.id <> $1
     )
     SELECT
       user_id,
       display_name,
       handle,
       avatar_piece,
       best_rating,
       friendship_id,
       friendship_status,
       friendship_requester_id
     FROM player_pool
     WHERE ${whereClause}
     ORDER BY ${orderClause}
     LIMIT $${limitParamIdx}`,
    params
  );

  return res.rows.map((raw) => {
    const r = raw as {
      user_id: string;
      display_name: string;
      handle: string;
      avatar_piece: string;
      best_rating: number;
      friendship_id: string | null;
      friendship_status: string | null;
      friendship_requester_id: string | null;
    };
    const rel = resolveRelationshipStatus(viewerId, r);
    return {
      userId: r.user_id,
      displayName: r.display_name,
      handle: r.handle,
      avatarPiece: r.avatar_piece,
      bestRating: Number(r.best_rating),
      relationshipStatus: rel.relationshipStatus,
      friendshipId: rel.friendshipId,
    };
  });
}

export async function getFriendsOverview(
  userId: string
): Promise<FriendsOverviewResponse> {
  const [friends, incomingRequests, directory] = await Promise.all([
    listAcceptedFriends(userId),
    listIncomingFriendRequests(userId),
    searchPlayersDirectory(userId, "", 6),
  ]);

  return {
    friends,
    incomingRequests,
    directory,
  };
}
