import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  listConversationsQuerySchema,
  sendMessageSchema,
  startDirectConversationSchema,
  updateConversationStateSchema,
} from "./messagesService.js";

describe("messagesService validation schemas", () => {
  it("validates conversation list filters and search query", () => {
    assert.deepEqual(listConversationsQuerySchema.parse({}), {});
    assert.deepEqual(
      listConversationsQuerySchema.parse({ filter: "unread", q: "  KnightKing " }),
      { filter: "unread", q: "KnightKing" }
    );
    assert.deepEqual(
      listConversationsQuerySchema.parse({ filter: "everything" }),
      { filter: "everything" }
    );
    assert.equal(
      listConversationsQuerySchema.safeParse({ filter: "spam" }).success,
      false
    );
  });

  it("requires recipientUserId or recipientHandle when starting direct chat", () => {
    assert.equal(startDirectConversationSchema.safeParse({}).success, false);
    assert.equal(
      startDirectConversationSchema.safeParse({ recipientHandle: "KnightKing" })
        .success,
      true
    );
    assert.equal(
      startDirectConversationSchema.safeParse({
        recipientUserId: "550e8400-e29b-41d4-a716-446655440000",
      }).success,
      true
    );
  });

  it("validates direct message body and trims whitespace", () => {
    assert.equal(sendMessageSchema.safeParse({ body: "   " }).success, false);
    const parsed = sendMessageSchema.parse({
      body: "  Ready for a 3+2 blitz rematch?  ",
    });
    assert.equal(parsed.body, "Ready for a 3+2 blitz rematch?");

    const challenge = sendMessageSchema.parse({
      body: "Challenge sent!",
      kind: "challenge",
      metadata: { gameId: "abc", timeControl: "3+2" },
    });
    assert.equal(challenge.kind, "challenge");
    assert.deepEqual(challenge.metadata, { gameId: "abc", timeControl: "3+2" });
  });

  it("validates conversation state patches", () => {
    assert.deepEqual(
      updateConversationStateSchema.parse({
        isArchived: true,
        isMuted: false,
        markUnread: true,
      }),
      { isArchived: true, isMuted: false, markUnread: true }
    );
    assert.equal(
      updateConversationStateSchema.safeParse({ isArchived: "yes" }).success,
      false
    );
  });
});
