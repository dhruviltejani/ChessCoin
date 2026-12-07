import { z } from "zod";

const moveObjectSchema = z.object({
  from: z.string().regex(/^[a-h][1-8]$/),
  to: z.string().regex(/^[a-h][1-8]$/),
  promotion: z.enum(["q", "r", "b", "n"]).optional(),
});

const stockfishEvalSchema = z.object({
  cp: z.number().optional(),
  mate: z.number().optional(),
  bestMove: z.string().optional(),
  pv: z.array(z.string()).max(12).optional(),
  depth: z.number().optional(),
  nodes: z.number().optional(),
  wdl: z.tuple([z.number(), z.number(), z.number()]).optional(),
  secondBestCp: z.number().optional(),
  secondBestMate: z.number().optional(),
});

export const evaluatedMoveSchema = z.object({
  moveNumber: z.number().int().positive(),
  ply: z.number().int().positive(),
  san: z.string().min(1),
  from: z.string().min(2),
  to: z.string().min(2),
  color: z.enum(["w", "b"]),
  fen: z.string().min(1),
  evalBefore: stockfishEvalSchema,
  evalAfter: stockfishEvalSchema,
  classification: z.enum([
    "brilliant",
    "great",
    "best",
    "excellent",
    "good",
    "book",
    "inaccuracy",
    "mistake",
    "miss",
    "blunder",
  ]),
  accuracy: z.number().min(0).max(100),
});

export const completeGameSchema = z.object({
  clientGameKey: z.string().trim().min(1).max(64).optional(),
  mode: z.enum(["bot", "local"]).default("bot"),
  botId: z.string().trim().min(1).max(64).optional().nullable(),
  playerColor: z.enum(["w", "b"]).default("w"),
  timeControl: z.string().trim().min(1).max(20).default("600+0"),
  timeClass: z.enum(["bullet", "blitz", "rapid", "classical"]).default("rapid"),
  initialFen: z.string().trim().optional(),
  tcn: z.string().optional(),
  moves: z.array(z.union([z.string(), moveObjectSchema])).optional(),
  moveTimestampsMs: z.array(z.number().int().min(0).max(86_400_000)).optional(),
  termination: z
    .enum([
      "checkmate",
      "resignation",
      "timeout",
      "stalemate",
      "threefold_repetition",
      "insufficient_material",
      "fifty_move_rule",
      "agreement",
    ])
    .optional(),
  resignedBy: z.enum(["w", "b"]).optional(),
  whiteAccuracy: z.number().min(0).max(100).optional().nullable(),
  blackAccuracy: z.number().min(0).max(100).optional().nullable(),
  engineDepth: z.number().int().min(1).max(99).optional(),
  moveEvaluations: z.array(evaluatedMoveSchema).optional(),
  startedAt: z.string().datetime().optional(),
});

export const historyQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().trim().optional(),
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "month must be formatted as YYYY-MM")
    .optional(),
  timeClass: z.enum(["bullet", "blitz", "rapid", "classical"]).optional(),
  outcome: z.enum(["win", "loss", "draw"]).optional(),
});

export const saveAnalysisSchema = z.object({
  engineDepth: z.number().int().min(1).max(99).default(12),
  whiteAccuracy: z.number().min(0).max(100).nullable().optional(),
  blackAccuracy: z.number().min(0).max(100).nullable().optional(),
  moveEvaluations: z.array(evaluatedMoveSchema).min(1),
});

export type CompleteGameInput = z.infer<typeof completeGameSchema>;
export type HistoryQueryInput = z.infer<typeof historyQuerySchema>;
export type SaveAnalysisInput = z.infer<typeof saveAnalysisSchema>;
