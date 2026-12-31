import { z } from "zod";
import { pool, query } from "../config/db.js";
import { presenceStore, type UserPresenceStatus } from "../realtime/presence.js";
import { realtimePubSub } from "../realtime/pubsub.js";
import { DEFAULT_INITIAL_RATING } from "../utils/elo.js";

export type ConversationKind = "direct" | "club";
export type ConversationFilter = "all" | "unread" | "archived" | "everything";
export type DirectMessageKind = "text" | "challenge" | "system";

export interface ConversationPeerDto {
  userId: string;
  displayName: string;
  handle: string;
  avatarPiece: string;
  blitzRating: number;
  bestRating: number;
  presence: UserPresenceStatus;
}

export interface DirectMessageDto {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderHandle: string;
  senderAvatarPiece: string;
  kind: DirectMessageKind;
  body: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ConversationLastMessageDto {
  id: string;
  senderId: string;
  kind: DirectMessageKind;
  body: string;
  createdAt: string;
}

export interface ConversationSummaryDto {
  id: string;
  kind: ConversationKind;
  title: string | null;
  peer: ConversationPeerDto | null;
  isArchived: boolean;
  isMuted: boolean;
  unreadCount: number;
  lastMessage: ConversationLastMessageDto | null;
  lastMessageAt: string | null;
  createdAt: string;
}

export interface ConversationsCountsDto {
  all: number;
  unread: number;
  archived: number;
}

export interface ConversationsListResponse {
  conversations: ConversationSummaryDto[];
  counts: ConversationsCountsDto;
}

export class MessagesServiceError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export const listConversationsQuerySchema = z.object({
  filter: z.enum(["all", "unread", "archived", "everything"]).optional(),
  q: z.string().trim().max(80).optional(),
});

export const startDirectConversationSchema = z
  .object({
    recipientUserId: z.string().uuid().optional(),
    recipientHandle: z.string().trim().min(1).max(32).optional(),
  })
  .refine((data) => Boolean(data.recipientUserId || data.recipientHandle), {
    message: "Either recipientUserId or recipientHandle is required.",
  });

export const sendMessageSchema = z.object({
  body: z.string().trim().min(1, "Message cannot be empty.").max(2000, "Message is too long."),
  kind: z.enum(["text", "challenge"]).optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const updateConversationStateSchema = z.object({
  isArchived: z.boolean().optional(),
  isMuted: z.boolean().optional(),
  markUnread: z.boolean().optional(),
});

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertValidUuid(value: string, label: string): string {
  const trimmed = value.trim();
  if (!UUID_REGEX.test(trimmed)) {
    throw new MessagesServiceError(`Invalid ${label}.`, 400);
  }
  return trimmed;
}

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function buildDirectKey(userA: string, userB: string): string {
  return userA < userB ? `${userA}:${userB}` : `${userB}:${userA}`;
}

async function emitDirectRealtimeEvent(
  userIds: string[],
  event: string,
  payload: Record<string, unknown>,
  excludeSocketId?: string
): Promise<void> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  await Promise.all(
    uniqueIds.map((uid) =>
      realtimePubSub
        .publish({
          targetType: "user",
          targetId: `user:${uid}`,
          event,
          payload,
          ...(excludeSocketId ? { excludeSocketId } : {}),
        })
        .catch(() => undefined)
    )
  );
}

interface RawConversationRow {
  id: string;
  kind: ConversationKind;
  title: string | null;
  is_archived: boolean;
  is_muted: boolean;
  marked_unread: boolean;
  last_message_at: Date | string | null;
  created_at: Date | string;
  unread_count: number;
  last_msg_id: string | null;
  last_msg_sender_id: string | null;
  last_msg_kind: DirectMessageKind | null;
  last_msg_body: string | null;
  last_msg_created_at: Date | string | null;
  peer_id: string | null;
  peer_display_name: string | null;
  peer_handle: string | null;
  peer_avatar_piece: string | null;
  peer_blitz_rating: number | null;
  peer_best_rating: number | null;
}

async function fetchConversationRowsForUser(
  userId: string,
  onlyConversationId?: string
): Promise<ConversationSummaryDto[]> {
  const params: unknown[] = [userId, DEFAULT_INITIAL_RATING];
  const filterByIdClause = onlyConversationId ? "AND c.id = $3" : "";
  if (onlyConversationId) {
    params.push(onlyConversationId);
  }

  const res = await query(
    `SELECT
       c.id,
       c.kind,
       c.title,
       cp.is_archived,
       cp.is_muted,
       cp.marked_unread,
       c.last_message_at,
       c.created_at,
       (
         SELECT COUNT(*)::int
         FROM direct_messages dm
         WHERE dm.conversation_id = c.id
           AND dm.sender_id <> $1
           AND dm.created_at > cp.last_read_at
       ) AS unread_count,
       lm.id AS last_msg_id,
       lm.sender_id AS last_msg_sender_id,
       lm.kind AS last_msg_kind,
       lm.body AS last_msg_body,
       lm.created_at AS last_msg_created_at,
       pu.id AS peer_id,
       pu.display_name AS peer_display_name,
       pu.handle AS peer_handle,
       pu.avatar_piece AS peer_avatar_piece,
       COALESCE(
         (SELECT rating FROM player_ratings WHERE user_id = pu.id AND time_class = 'blitz' LIMIT 1),
         $2
       )::int AS peer_blitz_rating,
       COALESCE(
         (SELECT MAX(rating) FROM player_ratings WHERE user_id = pu.id),
         $2
       )::int AS peer_best_rating
     FROM conversation_participants cp
     JOIN conversations c ON c.id = cp.conversation_id
     LEFT JOIN LATERAL (
       SELECT id, sender_id, kind, body, created_at
       FROM direct_messages
       WHERE conversation_id = c.id
       ORDER BY created_at DESC, id DESC
       LIMIT 1
     ) lm ON true
     LEFT JOIN conversation_participants pcp
       ON pcp.conversation_id = c.id
      AND pcp.user_id <> $1
      AND c.kind = 'direct'
     LEFT JOIN users pu ON pu.id = pcp.user_id
     WHERE cp.user_id = $1
       ${filterByIdClause}
     ORDER BY COALESCE(c.last_message_at, c.created_at) DESC, c.id DESC`,
    params
  );

  const rows = res.rows as RawConversationRow[];
  const peerIds = rows
    .map((r) => r.peer_id)
    .filter((id): id is string => Boolean(id));

  const presences = await Promise.all(
    peerIds.map((pid) => presenceStore.getUserPresence(pid))
  );
  const presenceMap = new Map<string, UserPresenceStatus>();
  peerIds.forEach((pid, idx) => {
    presenceMap.set(pid, presences[idx]?.status ?? "offline");
  });

  return rows.map((row) => {
    const rawUnread = Number(row.unread_count ?? 0);
    const unreadCount = row.marked_unread ? Math.max(1, rawUnread) : rawUnread;
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      peer: row.peer_id
        ? {
            userId: row.peer_id,
            displayName: row.peer_display_name || "Player",
            handle: row.peer_handle || "player",
            avatarPiece: row.peer_avatar_piece || "queen",
            blitzRating: Number(row.peer_blitz_rating ?? DEFAULT_INITIAL_RATING),
            bestRating: Number(row.peer_best_rating ?? DEFAULT_INITIAL_RATING),
            presence: presenceMap.get(row.peer_id) ?? "offline",
          }
        : null,
      isArchived: Boolean(row.is_archived),
      isMuted: Boolean(row.is_muted),
      unreadCount,
      lastMessage: row.last_msg_id
        ? {
            id: row.last_msg_id,
            senderId: row.last_msg_sender_id || "",
            kind: row.last_msg_kind || "text",
            body: row.last_msg_body || "",
            createdAt: toIso(row.last_msg_created_at) || new Date().toISOString(),
          }
        : null,
      lastMessageAt: toIso(row.last_message_at),
      createdAt: toIso(row.created_at) || new Date().toISOString(),
    };
  });
}

export async function listUserConversations(
  userId: string,
  options: { filter?: ConversationFilter; q?: string } = {}
): Promise<ConversationsListResponse> {
  const allRows = await fetchConversationRowsForUser(userId);
  const filter = options.filter ?? "all";
  const searchTerm = (options.q ?? "").trim().replace(/^@/, "").toLowerCase();

  const counts: ConversationsCountsDto = {
    all: allRows.filter((c) => !c.isArchived).length,
    unread: allRows.filter((c) => !c.isArchived && c.unreadCount > 0).length,
    archived: allRows.filter((c) => c.isArchived).length,
  };

  let filtered = allRows.filter((c) => {
    if (filter === "everything") return true;
    if (filter === "archived") return c.isArchived;
    if (filter === "unread") return !c.isArchived && c.unreadCount > 0;
    return !c.isArchived;
  });

  if (searchTerm.length > 0) {
    filtered = filtered.filter((c) => {
      const haystack = [
        c.title ?? "",
        c.peer?.displayName ?? "",
        c.peer?.handle ?? "",
        c.lastMessage?.body ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(searchTerm);
    });
  }

  return {
    conversations: filtered,
    counts,
  };
}

export async function startOrGetDirectConversation(
  userId: string,
  input: z.infer<typeof startDirectConversationSchema>
): Promise<ConversationSummaryDto> {
  const cleanHandle = input.recipientHandle?.trim().replace(/^@/, "");
  const targetRes = input.recipientUserId
    ? await query(
        `SELECT id FROM users WHERE id = $1 LIMIT 1`,
        [assertValidUuid(input.recipientUserId, "recipientUserId")]
      )
    : await query(
        `SELECT id FROM users WHERE LOWER(handle) = LOWER($1) LIMIT 1`,
        [cleanHandle]
      );

  if (targetRes.rows.length === 0) {
    throw new MessagesServiceError("Player not found.", 404);
  }

  const recipientId = (targetRes.rows[0] as { id: string }).id;
  if (recipientId === userId) {
    throw new MessagesServiceError("You cannot start a conversation with yourself.", 400);
  }

  const directKey = buildDirectKey(userId, recipientId);
  const client = await pool.connect();
  let conversationId: string;

  try {
    await client.query("BEGIN");

    const convRes = await client.query<{ id: string }>(
      `INSERT INTO conversations (kind, direct_key)
       VALUES ('direct', $1)
       ON CONFLICT (direct_key) WHERE direct_key IS NOT NULL
       DO UPDATE SET updated_at = CURRENT_TIMESTAMP
       RETURNING id`,
      [directKey]
    );
    conversationId = convRes.rows[0].id;

    await client.query(
      `INSERT INTO conversation_participants (conversation_id, user_id)
       VALUES ($1, $2), ($1, $3)
       ON CONFLICT (conversation_id, user_id) DO NOTHING`,
      [conversationId, userId, recipientId]
    );

    // If the initiator previously archived this thread, reopen it when they click Message
    await client.query(
      `UPDATE conversation_participants
       SET is_archived = false
       WHERE conversation_id = $1 AND user_id = $2 AND is_archived = true`,
      [conversationId, userId]
    );

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  const list = await fetchConversationRowsForUser(userId, conversationId);
  if (list.length === 0) {
    throw new MessagesServiceError("Failed to load conversation.", 500);
  }
  return list[0];
}

async function assertParticipant(userId: string, conversationId: string): Promise<string> {
  const validConvId = assertValidUuid(conversationId, "conversationId");
  const check = await query(
    `SELECT conversation_id FROM conversation_participants WHERE conversation_id = $1 AND user_id = $2 LIMIT 1`,
    [validConvId, userId]
  );
  if (check.rows.length === 0) {
    throw new MessagesServiceError("Conversation not found.", 404);
  }
  return validConvId;
}

export async function getConversationMessages(
  userId: string,
  conversationId: string,
  limit = 100
): Promise<{
  conversation: ConversationSummaryDto;
  messages: DirectMessageDto[];
}> {
  const validConvId = await assertParticipant(userId, conversationId);
  const safeLimit = Math.max(1, Math.min(200, Math.round(limit)));

  // Mark thread read when opening it
  await query(
    `UPDATE conversation_participants
     SET last_read_at = CURRENT_TIMESTAMP,
         marked_unread = false
     WHERE conversation_id = $1 AND user_id = $2`,
    [validConvId, userId]
  );

  const [convRows, msgRes] = await Promise.all([
    fetchConversationRowsForUser(userId, validConvId),
    query(
      `SELECT
         dm.id,
         dm.conversation_id,
         dm.sender_id,
         u.display_name AS sender_name,
         u.handle AS sender_handle,
         u.avatar_piece AS sender_avatar_piece,
         dm.kind,
         dm.body,
         dm.metadata,
         dm.created_at
       FROM direct_messages dm
       JOIN users u ON u.id = dm.sender_id
       WHERE dm.conversation_id = $1
       ORDER BY dm.created_at DESC, dm.id DESC
       LIMIT $2`,
      [validConvId, safeLimit]
    ),
  ]);

  if (convRows.length === 0) {
    throw new MessagesServiceError("Conversation not found.", 404);
  }

  const messages: DirectMessageDto[] = msgRes.rows
    .reverse()
    .map((raw) => {
      const r = raw as {
        id: string;
        conversation_id: string;
        sender_id: string;
        sender_name: string;
        sender_handle: string;
        sender_avatar_piece: string;
        kind: DirectMessageKind;
        body: string;
        metadata: Record<string, unknown> | null;
        created_at: Date | string;
      };
      return {
        id: r.id,
        conversationId: r.conversation_id,
        senderId: r.sender_id,
        senderName: r.sender_name,
        senderHandle: r.sender_handle,
        senderAvatarPiece: r.sender_avatar_piece,
        kind: r.kind,
        body: r.body,
        metadata: r.metadata ?? {},
        createdAt: toIso(r.created_at) || new Date().toISOString(),
      };
    });

  return {
    conversation: convRows[0],
    messages,
  };
}

export async function sendDirectMessage(
  userId: string,
  conversationId: string,
  input: z.infer<typeof sendMessageSchema>,
  options: { excludeSocketId?: string } = {}
): Promise<DirectMessageDto> {
  const validConvId = await assertParticipant(userId, conversationId);
  const kind: DirectMessageKind = input.kind ?? "text";
  const metadata = input.metadata ?? {};

  const client = await pool.connect();
  let insertedId = "";
  let createdAtIso = "";

  try {
    await client.query("BEGIN");

    const insertRes = await client.query<{ id: string; created_at: Date }>(
      `INSERT INTO direct_messages (conversation_id, sender_id, kind, body, metadata)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       RETURNING id, created_at`,
      [validConvId, userId, kind, input.body.trim(), JSON.stringify(metadata)]
    );

    insertedId = insertRes.rows[0].id;
    createdAtIso = insertRes.rows[0].created_at.toISOString();

    await client.query(
      `UPDATE conversations
       SET last_message_at = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [validConvId, createdAtIso]
    );

    // Sender has read their own message; unarchive for participants so active replies surface
    await client.query(
      `UPDATE conversation_participants
       SET is_archived = false,
           last_read_at = CASE WHEN user_id = $2 THEN $3::timestamptz ELSE last_read_at END,
           marked_unread = CASE WHEN user_id = $2 THEN false ELSE marked_unread END
       WHERE conversation_id = $1`,
      [validConvId, userId, createdAtIso]
    );

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  const [senderRes, participantsRes] = await Promise.all([
    query(
      `SELECT display_name, handle, avatar_piece FROM users WHERE id = $1 LIMIT 1`,
      [userId]
    ),
    query(
      `SELECT user_id FROM conversation_participants WHERE conversation_id = $1`,
      [validConvId]
    ),
  ]);

  const sender = (senderRes.rows[0] as
    | { display_name: string; handle: string; avatar_piece: string }
    | undefined) ?? {
    display_name: "Player",
    handle: "player",
    avatar_piece: "queen",
  };

  const dto: DirectMessageDto = {
    id: insertedId,
    conversationId: validConvId,
    senderId: userId,
    senderName: sender.display_name,
    senderHandle: sender.handle,
    senderAvatarPiece: sender.avatar_piece,
    kind,
    body: input.body.trim(),
    metadata,
    createdAt: createdAtIso,
  };

  const participantIds = participantsRes.rows.map(
    (r) => (r as { user_id: string }).user_id
  );
  await emitDirectRealtimeEvent(
    participantIds,
    "direct_message_new",
    {
      conversationId: validConvId,
      message: dto,
    },
    options.excludeSocketId
  );

  return dto;
}

export async function markConversationRead(
  userId: string,
  conversationId: string,
  options: { excludeSocketId?: string } = {}
): Promise<void> {
  const validConvId = await assertParticipant(userId, conversationId);
  await query(
    `UPDATE conversation_participants
     SET last_read_at = CURRENT_TIMESTAMP,
         marked_unread = false
     WHERE conversation_id = $1 AND user_id = $2`,
    [validConvId, userId]
  );

  await emitDirectRealtimeEvent(
    [userId],
    "conversation_read",
    { conversationId: validConvId },
    options.excludeSocketId
  );
}

export async function updateConversationState(
  userId: string,
  conversationId: string,
  patch: z.infer<typeof updateConversationStateSchema>
): Promise<ConversationSummaryDto> {
  const validConvId = await assertParticipant(userId, conversationId);

  const updates: string[] = [];
  const params: unknown[] = [validConvId, userId];

  if (patch.isArchived !== undefined) {
    params.push(patch.isArchived);
    updates.push(`is_archived = $${params.length}`);
  }
  if (patch.isMuted !== undefined) {
    params.push(patch.isMuted);
    updates.push(`is_muted = $${params.length}`);
  }
  if (patch.markUnread !== undefined) {
    params.push(patch.markUnread);
    updates.push(`marked_unread = $${params.length}`);
    if (!patch.markUnread) {
      updates.push(`last_read_at = CURRENT_TIMESTAMP`);
    }
  }

  if (updates.length > 0) {
    await query(
      `UPDATE conversation_participants
       SET ${updates.join(", ")}
       WHERE conversation_id = $1 AND user_id = $2`,
      params
    );
  }

  const rows = await fetchConversationRowsForUser(userId, validConvId);
  if (rows.length === 0) {
    throw new MessagesServiceError("Conversation not found.", 404);
  }
  return rows[0];
}
