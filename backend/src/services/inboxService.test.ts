import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  inboxQuerySchema,
  parsePlayerSearchQuery,
  respondFriendRequestSchema,
  sendFriendRequestSchema,
} from "./inboxService.js";

describe("inboxService input validation schemas", () => {
  it("parses category filters and defaults cleanly", () => {
    const defaults = inboxQuerySchema.parse({});
    assert.equal(defaults.category, "all");
    assert.equal(defaults.limit, 50);

    const filtered = inboxQuerySchema.parse({ category: "friend_requests", limit: "25" });
    assert.equal(filtered.category, "friend_requests");
    assert.equal(filtered.limit, 25);

    assert.equal(
      inboxQuerySchema.safeParse({ category: "invalid_tab" }).success,
      false
    );
  });

  it("normalizes @ prefix on friend request handles and validates respond action", () => {
    const req = sendFriendRequestSchema.parse({ handle: " @PraggMaster " });
    assert.equal(req.handle, "PraggMaster");

    assert.equal(sendFriendRequestSchema.safeParse({ handle: "ab" }).success, false);
    assert.equal(
      respondFriendRequestSchema.parse({ action: "accept" }).action,
      "accept"
    );
    assert.equal(
      respondFriendRequestSchema.parse({ action: "decline" }).action,
      "decline"
    );
    assert.equal(
      respondFriendRequestSchema.safeParse({ action: "ignore" }).success,
      false
    );
  });

  it("parses username, ELO target, and >= ELO directory search queries", () => {
    assert.deepEqual(parsePlayerSearchQuery(" @VishyFan99 "), {
      trimmed: "VishyFan99",
      eloTarget: null,
      eloMin: null,
    });
    assert.deepEqual(parsePlayerSearchQuery("1570 ELO"), {
      trimmed: "1570 ELO",
      eloTarget: 1570,
      eloMin: null,
    });
    assert.deepEqual(parsePlayerSearchQuery(">=1700"), {
      trimmed: ">=1700",
      eloTarget: null,
      eloMin: 1700,
    });
  });
});
