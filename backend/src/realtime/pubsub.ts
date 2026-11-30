import { EventEmitter } from "events";
import crypto from "crypto";
import { Redis } from "ioredis";

export interface RealtimeBroadcastMessage {
  id: string;
  originInstanceId: string;
  timestampMs: number;
  targetType: "room" | "user" | "global";
  targetId: string;
  event: string;
  payload: unknown;
  excludeSocketId?: string;
}

export type RealtimePublishInput = Omit<
  RealtimeBroadcastMessage,
  "id" | "originInstanceId" | "timestampMs"
>;

export type RealtimeMessageHandler = (message: RealtimeBroadcastMessage) => void;

export interface RealtimePubSub {
  readonly mode: "redis" | "memory";
  readonly instanceId: string;
  publish(input: RealtimePublishInput): Promise<void>;
  subscribe(handler: RealtimeMessageHandler): Promise<() => void>;
  close(): Promise<void>;
}

const REALTIME_CHANNEL = "chesscoin:realtime:events";

class InMemoryRealtimePubSub implements RealtimePubSub {
  readonly mode = "memory" as const;
  readonly instanceId = crypto.randomUUID();
  private emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(50);
  }

  async publish(input: RealtimePublishInput): Promise<void> {
    const message: RealtimeBroadcastMessage = {
      ...input,
      id: crypto.randomUUID(),
      originInstanceId: this.instanceId,
      timestampMs: Date.now(),
    };
    this.emitter.emit("message", message);
  }

  async subscribe(handler: RealtimeMessageHandler): Promise<() => void> {
    this.emitter.on("message", handler);
    return () => {
      this.emitter.off("message", handler);
    };
  }

  async close(): Promise<void> {
    this.emitter.removeAllListeners("message");
  }
}

class RedisRealtimePubSub implements RealtimePubSub {
  readonly mode = "redis" as const;
  readonly instanceId = crypto.randomUUID();
  private pubClient: Redis;
  private subClient: Redis;
  private handlers = new Set<RealtimeMessageHandler>();
  private subscribedToChannel = false;
  private subscribePromise: Promise<void> | null = null;
  private closed = false;

  constructor(redisUrl: string) {
    this.pubClient = new Redis(redisUrl, {
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
    });
    this.subClient = new Redis(redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
    });

    this.pubClient.on("error", (err: Error) => {
      console.error("[pubsub:pub] Redis error:", err.message);
    });
    this.subClient.on("error", (err: Error) => {
      console.error("[pubsub:sub] Redis error:", err.message);
    });

    this.subClient.on("message", (channel: string, raw: string) => {
      if (channel !== REALTIME_CHANNEL || this.closed) return;
      try {
        const parsed = JSON.parse(raw) as RealtimeBroadcastMessage;
        for (const handler of this.handlers) {
          try {
            handler(parsed);
          } catch (err) {
            console.error("[pubsub] Handler error:", err);
          }
        }
      } catch (err) {
        console.error("[pubsub] Failed to parse message:", err);
      }
    });
  }

  private async ensureSubscribed(): Promise<void> {
    if (this.subscribedToChannel) return;
    if (!this.subscribePromise) {
      this.subscribePromise = this.subClient
        .subscribe(REALTIME_CHANNEL)
        .then(() => {
          this.subscribedToChannel = true;
        })
        .catch((err) => {
          this.subscribePromise = null;
          throw err;
        });
    }
    await this.subscribePromise;
  }

  async publish(input: RealtimePublishInput): Promise<void> {
    if (this.closed) return;
    const message: RealtimeBroadcastMessage = {
      ...input,
      id: crypto.randomUUID(),
      originInstanceId: this.instanceId,
      timestampMs: Date.now(),
    };
    await this.pubClient.publish(REALTIME_CHANNEL, JSON.stringify(message));
  }

  async subscribe(handler: RealtimeMessageHandler): Promise<() => void> {
    await this.ensureSubscribed();
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  async close(): Promise<void> {
    this.closed = true;
    this.handlers.clear();
    if (this.subscribedToChannel) {
      await this.subClient.unsubscribe(REALTIME_CHANNEL).catch(() => undefined);
      this.subscribedToChannel = false;
    }
    await Promise.allSettled([this.pubClient.quit(), this.subClient.quit()]);
  }
}

export function createRealtimePubSub(redisUrl = process.env.REDIS_URL?.trim()): RealtimePubSub {
  if (redisUrl) {
    console.log("[pubsub] Using Redis Pub/Sub for multi-node WebSocket fanout.");
    return new RedisRealtimePubSub(redisUrl);
  }
  console.log("[pubsub] REDIS_URL not set; using in-memory Pub/Sub.");
  return new InMemoryRealtimePubSub();
}

export const realtimePubSub: RealtimePubSub = createRealtimePubSub();
