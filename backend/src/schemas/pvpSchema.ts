import { z } from "zod";

export const TIME_CLASS_VALUES = ["bullet", "blitz", "rapid", "classical"] as const;
export type TimeClass = (typeof TIME_CLASS_VALUES)[number];

export const PRESET_TIME_CONTROLS: Record<
  string,
  { timeControl: string; timeClass: TimeClass; baseTimeMs: number; incrementMs: number }
> = {
  "60+0": { timeControl: "60+0", timeClass: "bullet", baseTimeMs: 60_000, incrementMs: 0 },
  "60+1": { timeControl: "60+1", timeClass: "bullet", baseTimeMs: 60_000, incrementMs: 1_000 },
  "120+1": { timeControl: "120+1", timeClass: "bullet", baseTimeMs: 120_000, incrementMs: 1_000 },
  "180+0": { timeControl: "180+0", timeClass: "blitz", baseTimeMs: 180_000, incrementMs: 0 },
  "180+2": { timeControl: "180+2", timeClass: "blitz", baseTimeMs: 180_000, incrementMs: 2_000 },
  "300+0": { timeControl: "300+0", timeClass: "blitz", baseTimeMs: 300_000, incrementMs: 0 },
  "600+0": { timeControl: "600+0", timeClass: "rapid", baseTimeMs: 600_000, incrementMs: 0 },
  "600+5": { timeControl: "600+5", timeClass: "rapid", baseTimeMs: 600_000, incrementMs: 5_000 },
  "900+10": { timeControl: "900+10", timeClass: "rapid", baseTimeMs: 900_000, incrementMs: 10_000 },
  "1800+0": { timeControl: "1800+0", timeClass: "classical", baseTimeMs: 1_800_000, incrementMs: 0 },
  "2700+45": { timeControl: "2700+45", timeClass: "classical", baseTimeMs: 2_700_000, incrementMs: 45_000 },
  "3600+0": { timeControl: "3600+0", timeClass: "classical", baseTimeMs: 3_600_000, incrementMs: 0 },
};

export const GAME_MODE_VALUES = ["pvp", "league"] as const;
export type PvPGameMode = (typeof GAME_MODE_VALUES)[number];

export const joinQueueSchema = z.object({
  timeControl: z.string().trim().default("180+0"),
  rated: z.boolean().default(true),
  mode: z.enum(GAME_MODE_VALUES).default("pvp"),
});

export const createChallengeSchema = z.object({
  timeControl: z.string().trim().default("600+0"),
  rated: z.boolean().default(true),
  mode: z.enum(GAME_MODE_VALUES).default("pvp"),
  preferredColor: z.enum(["w", "b", "random"]).default("random"),
});

export const makeMoveEventSchema = z.object({
  gameId: z.string().uuid(),
  clientEventId: z.string().trim().min(1).max(64).optional(),
  expectedSequence: z.number().int().min(0).optional(),
  clientTimestamp: z.number().int().nonnegative().optional(),
  from: z.string().regex(/^[a-h][1-8]$/),
  to: z.string().regex(/^[a-h][1-8]$/),
  promotion: z.enum(["q", "r", "b", "n"]).optional(),
});

export const pingClockSchema = z
  .object({
    clientSentMs: z.number().finite().optional(),
  })
  .optional();

export const gameActionSchema = z.object({
  gameId: z.string().uuid(),
});

export const drawResponseSchema = z.object({
  gameId: z.string().uuid(),
  accept: z.boolean(),
});

export const reconnectSchema = z.object({
  gameId: z.string().uuid(),
  lastSequence: z.number().int().min(0).optional(),
});
