import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "http";
import { pool } from "../config/db.js";
import { runMigrations } from "../migrations/runner.js";
import { signAuthToken } from "../services/tokenService.js";
import { liveStateStore } from "../services/liveStateStore.js";
import { flushInProcessJobs } from "../services/jobQueueService.js";
import { createRealtimePubSub } from "./pubsub.js";
import { InMemoryPresenceStore } from "./presence.js";
import {
  initSocketServer,
  shutdownRealtimeStores,
  stopSocketServer,
} from "./socketServer.js";

interface ReceivedEvent {
  event: string;
  args: unknown[];
}

/**
 * Lightweight Socket.IO v4 / Engine.IO v4 WebSocket client built on Node's native WebSocket
 * so we can test real WebSocket handshakes, acks, reconnects, and multi-device broadcasts.
 */
class TestSocketClient {
  private ws: WebSocket;
  private events: ReceivedEvent[] = [];
  private eventWaiters: Array<{
    event: string;
    predicate?: (args: unknown[]) => boolean;
    resolve: (args: unknown[]) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];
  private ackCounter = 1;
  private pendingAcks = new Map<
    number,
    { resolve: (args: unknown[]) => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> }
  >();
  private connectedPromise: Promise<void>;

  constructor(url: string, auth: { token?: string; deviceId?: string }) {
    this.ws = new WebSocket(url);

    this.connectedPromise = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error("Timed out waiting for Socket.IO handshake"));
      }, 5000);

      this.ws.addEventListener("error", () => {
        clearTimeout(timeout);
        reject(new Error("WebSocket connection error"));
      });

      this.ws.addEventListener("message", (msgEvent) => {
        const raw = typeof msgEvent.data === "string" ? msgEvent.data : String(msgEvent.data);

        // Engine.IO open -> send Socket.IO CONNECT packet
        if (raw.startsWith("0")) {
          this.ws.send(`40${JSON.stringify(auth)}`);
          return;
        }

        // Engine.IO ping -> respond pong
        if (raw === "2") {
          this.ws.send("3");
          return;
        }

        // Socket.IO CONNECT ack
        if (raw.startsWith("40")) {
          clearTimeout(timeout);
          resolve();
          return;
        }

        // Socket.IO CONNECT_ERROR
        if (raw.startsWith("44")) {
          clearTimeout(timeout);
          reject(new Error(`Socket.IO auth rejected: ${raw.slice(2)}`));
          return;
        }

        // Socket.IO EVENT ("42...") or ACK ("43...")
        if (raw.startsWith("42")) {
          const rest = raw.slice(2);
          const bracketIdx = rest.indexOf("[");
          if (bracketIdx === -1) return;
          const parsed = JSON.parse(rest.slice(bracketIdx)) as [string, ...unknown[]];
          const [event, ...args] = parsed;
          this.recordEvent(event, args);
          return;
        }

        if (raw.startsWith("43")) {
          const rest = raw.slice(2);
          const bracketIdx = rest.indexOf("[");
          if (bracketIdx === -1) return;
          const ackId = Number(rest.slice(0, bracketIdx));
          const args = JSON.parse(rest.slice(bracketIdx)) as unknown[];
          const pending = this.pendingAcks.get(ackId);
          if (pending) {
            clearTimeout(pending.timer);
            this.pendingAcks.delete(ackId);
            pending.resolve(args);
          }
        }
      });
    });
  }

  private recordEvent(event: string, args: unknown[]) {
    for (let i = 0; i < this.eventWaiters.length; i++) {
      const waiter = this.eventWaiters[i];
      if (waiter.event === event && (!waiter.predicate || waiter.predicate(args))) {
        clearTimeout(waiter.timer);
        this.eventWaiters.splice(i, 1);
        waiter.resolve(args);
        return;
      }
    }
    this.events.push({ event, args });
  }

  async connect(): Promise<void> {
    await this.connectedPromise;
  }

  emit(event: string, ...args: unknown[]): void {
    this.ws.send(`42${JSON.stringify([event, ...args])}`);
  }

  emitWithAck<T = Record<string, unknown>>(event: string, ...args: unknown[]): Promise<T> {
    const id = this.ackCounter++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingAcks.delete(id);
        reject(new Error(`Ack timeout for event ${event}`));
      }, 5000);
      this.pendingAcks.set(id, {
        resolve: (resArgs) => resolve(resArgs[0] as T),
        reject,
        timer,
      });
      this.ws.send(`42${id}${JSON.stringify([event, ...args])}`);
    });
  }

  waitForEvent<T = unknown>(
    event: string,
    predicate?: (payload: T) => boolean,
    timeoutMs = 5000
  ): Promise<T> {
    const idx = this.events.findIndex(
      (e) => e.event === event && (!predicate || predicate(e.args[0] as T))
    );
    if (idx !== -1) {
      const [found] = this.events.splice(idx, 1);
      return Promise.resolve(found.args[0] as T);
    }

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        const wIdx = this.eventWaiters.findIndex((w) => w.timer === timer);
        if (wIdx !== -1) this.eventWaiters.splice(wIdx, 1);
        reject(new Error(`Timed out waiting for event "${event}"`));
      }, timeoutMs);

      this.eventWaiters.push({
        event,
        predicate: predicate ? (args) => predicate(args[0] as T) : undefined,
        resolve: (args) => resolve(args[0] as T),
        reject,
        timer,
      });
    });
  }

  async close(): Promise<void> {
    for (const waiter of this.eventWaiters) {
      clearTimeout(waiter.timer);
    }
    this.eventWaiters = [];
    for (const pending of this.pendingAcks.values()) {
      clearTimeout(pending.timer);
    }
    this.pendingAcks.clear();

    if (this.ws.readyState === WebSocket.CLOSED) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 1000);
      this.ws.addEventListener(
        "close",
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true }
      );
      this.ws.close();
    });
  }
}

describe("Realtime PubSub, Multi-Device Presence & WebSocket Gateway", () => {
  let server: http.Server;
  let port = 0;
  let userA = "";
  let userB = "";
  let tokenA = "";
  let tokenB = "";
  const suffix = Date.now().toString().slice(-6);

  before(async () => {
    await runMigrations();
    const resA = await pool.query<{ id: string }>(
      `INSERT INTO users (display_name, handle, email, password_hash, avatar_piece, auth_provider)
       VALUES ($1, $2, $3, 'not_for_login', 'queen', 'local')
       RETURNING id`,
      ["RT White", `rt_a_${suffix}`, `rt_a_${suffix}@chesscoin.test`]
    );
    const resB = await pool.query<{ id: string }>(
      `INSERT INTO users (display_name, handle, email, password_hash, avatar_piece, auth_provider)
       VALUES ($1, $2, $3, 'not_for_login', 'rook', 'local')
       RETURNING id`,
      ["RT Black", `rt_b_${suffix}`, `rt_b_${suffix}@chesscoin.test`]
    );
    userA = resA.rows[0].id;
    userB = resB.rows[0].id;
    tokenA = signAuthToken({
      userId: userA,
      handle: `rt_a_${suffix}`,
      email: `rt_a_${suffix}@chesscoin.test`,
    });
    tokenB = signAuthToken({
      userId: userB,
      handle: `rt_b_${suffix}`,
      email: `rt_b_${suffix}@chesscoin.test`,
    });

    server = http.createServer();
    initSocketServer(server, (_origin, cb) => cb(null, true));
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        port = typeof addr === "object" && addr ? addr.port : 0;
        resolve();
      });
    });
  });

  after(async () => {
    await stopSocketServer();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await flushInProcessJobs();
    if (userA) await pool.query("DELETE FROM users WHERE id = $1", [userA]);
    if (userB) await pool.query("DELETE FROM users WHERE id = $1", [userB]);
    await shutdownRealtimeStores();
    await liveStateStore.close();
    await pool.end();
  });

  it("delivers messages and cleans up subscriptions via PubSub", async () => {
    const pubsub = createRealtimePubSub("");
    const received: string[] = [];
    const unsubscribe = await pubsub.subscribe((msg) => {
      received.push(`${msg.targetId}:${msg.event}`);
    });

    await pubsub.publish({
      targetType: "room",
      targetId: "game:123",
      event: "move_accepted",
      payload: { seq: 1 },
    });
    assert.deepEqual(received, ["game:123:move_accepted"]);

    unsubscribe();
    await pubsub.publish({
      targetType: "room",
      targetId: "game:123",
      event: "move_accepted",
      payload: { seq: 2 },
    });
    assert.deepEqual(received, ["game:123:move_accepted"]);
    await pubsub.close();
  });

  it("tracks multi-device presence accurately without dropping online status prematurely", async () => {
    const store = new InMemoryPresenceStore();
    const reg1 = await store.registerConnection({
      socketId: "sock-a1",
      userId: "u1",
      deviceId: "laptop",
      instanceId: "inst-1",
    });
    assert.equal(reg1.activeDevices, 1);
    assert.equal(reg1.isFirstConnection, true);

    const reg2 = await store.registerConnection({
      socketId: "sock-a2",
      userId: "u1",
      deviceId: "phone",
      instanceId: "inst-1",
    });
    assert.equal(reg2.activeDevices, 2);
    assert.equal(reg2.isFirstConnection, false);

    const join1 = await store.joinGameRoom({
      socketId: "sock-a1",
      userId: "u1",
      gameId: "g1",
      role: "white",
    });
    assert.equal(join1.presence.whiteOnline, true);
    assert.equal(join1.presence.whiteDeviceCount, 1);

    await store.joinGameRoom({
      socketId: "sock-a2",
      userId: "u1",
      gameId: "g1",
      role: "white",
    });

    // Disconnecting first device keeps whiteOnline=true because phone is still connected
    const drop1 = await store.unregisterConnection("sock-a1");
    assert.equal(drop1?.remainingUserSockets, 1);
    assert.equal(drop1?.leftGames[0].playerWentOffline, false);
    assert.equal(drop1?.leftGames[0].presence.whiteOnline, true);

    // Disconnecting last device marks player offline
    const drop2 = await store.unregisterConnection("sock-a2");
    assert.equal(drop2?.remainingUserSockets, 0);
    assert.equal(drop2?.leftGames[0].playerWentOffline, true);
    assert.equal(drop2?.leftGames[0].presence.whiteOnline, false);

    // Reconnecting detects player reconnection
    await store.registerConnection({
      socketId: "sock-a3",
      userId: "u1",
      deviceId: "phone",
      instanceId: "inst-1",
    });
    const rejoin = await store.joinGameRoom({
      socketId: "sock-a3",
      userId: "u1",
      gameId: "g1",
      role: "white",
    });
    assert.equal(rejoin.isPlayerReconnect, true);
    assert.equal(rejoin.presence.whiteOnline, true);

    await store.close();
  });

  it("rejects unauthenticated WebSocket handshakes and syncs live matches across multiple devices", async () => {
    const wsUrl = `ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`;

    // 1. Unauthenticated handshake must fail
    const badClient = new TestSocketClient(wsUrl, { token: "" });
    await assert.rejects(() => badClient.connect());
    await badClient.close();

    // 2. Connect User A on TWO devices (laptop + phone) and User B on one device
    const deviceA1 = new TestSocketClient(wsUrl, { token: tokenA, deviceId: "a-laptop" });
    const deviceA2 = new TestSocketClient(wsUrl, { token: tokenA, deviceId: "a-phone" });
    const deviceB1 = new TestSocketClient(wsUrl, { token: tokenB, deviceId: "b-desktop" });

    await Promise.all([deviceA1.connect(), deviceA2.connect(), deviceB1.connect()]);

    // 3. User A queues from laptop -> BOTH laptop and phone receive queue_joined
    const qJoinedA1 = deviceA1.waitForEvent<{ timeControl: string }>("queue_joined");
    const qJoinedA2 = deviceA2.waitForEvent<{ timeControl: string }>("queue_joined");
    const queueAck = await deviceA1.emitWithAck<{ ok: boolean; status: string }>("join_queue", {
      timeControl: "180+0",
      rated: false,
    });
    assert.equal(queueAck.ok, true);
    assert.equal(queueAck.status, "queued");
    assert.equal((await qJoinedA1).timeControl, "180+0");
    assert.equal((await qJoinedA2).timeControl, "180+0");

    // 4. User B joins queue -> ALL 3 devices receive match_found
    const matchA1 = deviceA1.waitForEvent<{ gameId: string; white: { userId: string }; black: { userId: string } }>("match_found");
    const matchA2 = deviceA2.waitForEvent<{ gameId: string }>("match_found");
    const matchB1 = deviceB1.waitForEvent<{ gameId: string }>("match_found");

    const matchAck = await deviceB1.emitWithAck<{ ok: boolean; status: string }>("join_queue", {
      timeControl: "180+0",
      rated: false,
    });
    assert.equal(matchAck.ok, true);
    assert.equal(matchAck.status, "matched");

    const [gameInfoA1, gameInfoA2, gameInfoB1] = await Promise.all([matchA1, matchA2, matchB1]);
    assert.equal(gameInfoA1.gameId, gameInfoA2.gameId);
    assert.equal(gameInfoA1.gameId, gameInfoB1.gameId);
    const gameId = gameInfoA1.gameId;

    // 5. All 3 sockets join the game room
    const [joinAckA1, joinAckA2, joinAckB1] = await Promise.all([
      deviceA1.emitWithAck<{ ok: boolean; presence: { whiteOnline: boolean; blackOnline: boolean } }>(
        "join_game",
        { gameId }
      ),
      deviceA2.emitWithAck<{ ok: boolean }>("join_game", { gameId }),
      deviceB1.emitWithAck<{ ok: boolean; presence: { whiteOnline: boolean; blackOnline: boolean } }>(
        "join_game",
        { gameId }
      ),
    ]);
    assert.equal(joinAckA1.ok, true);
    assert.equal(joinAckA2.ok, true);
    assert.equal(joinAckB1.ok, true);
    assert.equal(joinAckB1.presence.whiteOnline, true);
    assert.equal(joinAckB1.presence.blackOnline, true);

    // Determine which user is White
    const aIsWhite = gameInfoA1.white.userId === userA;
    const whitePrimary = aIsWhite ? deviceA1 : deviceB1;
    const blackPrimary = aIsWhite ? deviceB1 : deviceA1;

    // 6. White makes move 1. e4 -> ALL connected devices receive move_accepted with sequenceNo=1
    const moveSeenA1 = deviceA1.waitForEvent<{ sequenceNo: number; fen: string }>(
      "move_accepted",
      (p) => p.sequenceNo === 1
    );
    const moveSeenA2 = deviceA2.waitForEvent<{ sequenceNo: number; fen: string }>(
      "move_accepted",
      (p) => p.sequenceNo === 1
    );
    const moveSeenB1 = deviceB1.waitForEvent<{ sequenceNo: number; fen: string }>(
      "move_accepted",
      (p) => p.sequenceNo === 1
    );

    const moveAck = await whitePrimary.emitWithAck<{
      ok: boolean;
      snapshot: { sequenceNo: number };
    }>("make_move", {
      gameId,
      clientEventId: "rt-move-1",
      expectedSequence: 0,
      from: "e2",
      to: "e4",
    });
    assert.equal(moveAck.ok, true);
    assert.equal(moveAck.snapshot.sequenceNo, 1);

    const [s1, s2, s3] = await Promise.all([moveSeenA1, moveSeenA2, moveSeenB1]);
    assert.equal(s1.fen, s2.fen);
    assert.equal(s1.fen, s3.fen);

    // 7. Clock ping RTT calibration works
    const pong = await deviceA2.emitWithAck<{ clientSentMs: number; serverNowEpochMs: number }>(
      "ping_clock",
      { clientSentMs: 12345 }
    );
    assert.equal(pong.clientSentMs, 12345);
    assert.ok(typeof pong.serverNowEpochMs === "number");

    // 8. Simulate User B disconnecting and reconnecting on a fresh socket
    const oppDiscPromise = deviceA1.waitForEvent<{ gameId: string }>("opponent_disconnected");
    await deviceB1.close();
    const oppDisc = await oppDiscPromise;
    assert.equal(oppDisc.gameId, gameId);

    const deviceB2 = new TestSocketClient(wsUrl, { token: tokenB, deviceId: "b-mobile" });
    await deviceB2.connect();
    const oppReconnPromise = deviceA1.waitForEvent<{ gameId: string }>("opponent_reconnected");
    const reconnAck = await deviceB2.emitWithAck<{
      ok: boolean;
      snapshot: { sequenceNo: number };
      syncedFromSequence: number | null;
    }>("reconnect_game", {
      gameId,
      lastSequence: 0,
    });
    assert.equal(reconnAck.ok, true);
    assert.equal(reconnAck.snapshot.sequenceNo, 1);
    assert.equal(reconnAck.syncedFromSequence, 0);
    const oppReconn = await oppReconnPromise;
    assert.equal(oppReconn.gameId, gameId);

    // 9. Black resigns from new device -> all devices receive game_finished
    const finishedA1 = deviceA1.waitForEvent<{ status: string; termination: string }>(
      "game_finished"
    );
    const finishedA2 = deviceA2.waitForEvent<{ status: string; termination: string }>(
      "game_finished"
    );
    const activeClearedA = deviceA1.waitForEvent<{ gameId: string }>("active_game_cleared");

    const resignTarget = aIsWhite ? deviceB2 : blackPrimary;
    const resignAck = await resignTarget.emitWithAck<{ ok: boolean }>("resign", { gameId });
    assert.equal(resignAck.ok, true);

    const [fin1, fin2, cleared] = await Promise.all([finishedA1, finishedA2, activeClearedA]);
    assert.equal(fin1.status, "completed");
    assert.equal(fin1.termination, "resignation");
    assert.equal(fin2.status, "completed");
    assert.equal(cleared.gameId, gameId);

    await Promise.all([deviceA1.close(), deviceA2.close(), deviceB2.close()]);
  });
});
