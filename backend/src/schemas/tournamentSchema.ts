import { z } from "zod";

export const TOURNAMENT_FORMATS = [
  "Swiss System",
  "Arena",
  "Single Elimination",
  "Round Robin",
] as const;

export const TOURNAMENT_STATUSES = [
  "upcoming",
  "live",
  "completed",
  "cancelled",
] as const;

export const TOURNAMENT_TIME_CONTROLS = [
  "1+0",
  "1+1",
  "3+0",
  "3+2",
  "5+0",
  "5+3",
  "10+0",
  "10+5",
  "15+10",
  "30+0",
  "30+15",
] as const;

export type TournamentFormat = (typeof TOURNAMENT_FORMATS)[number];
export type TournamentStatus = (typeof TOURNAMENT_STATUSES)[number];
export type TournamentTimeClass = "bullet" | "blitz" | "rapid" | "classical";

/**
 * Derive standard chess time class from a `minutes+increment` string (e.g. "3+2").
 */
export function deriveTimeClass(timeControl: string): TournamentTimeClass {
  const match = timeControl.trim().match(/^(\d{1,3})\+(\d{1,3})$/);
  if (!match) return "blitz";

  const minutes = Number(match[1]);
  const increment = Number(match[2]);
  const estimatedSeconds = minutes * 60 + increment * 40;

  if (estimatedSeconds < 180) return "bullet";
  if (estimatedSeconds < 600) return "blitz";
  if (estimatedSeconds < 1800) return "rapid";
  return "classical";
}

const timeControlSchema = z
  .string()
  .trim()
  .regex(/^\d{1,3}\+\d{1,3}$/, "Time control must be in format like 3+2 or 10+5");

const isoDateStringSchema = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), "Invalid date/time value");

export const createTournamentSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(3, "Tournament name must be at least 3 characters")
      .max(120, "Tournament name cannot exceed 120 characters"),
    format: z.enum(TOURNAMENT_FORMATS).default("Swiss System"),
    timeControl: timeControlSchema.default("3+2"),
    startsAt: isoDateStringSchema.optional(),
    startDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Start date must be YYYY-MM-DD")
      .optional(),
    startTime: z
      .string()
      .trim()
      .regex(/^\d{2}:\d{2}(:\d{2})?$/, "Start time must be HH:MM")
      .optional(),
    entryFee: z.coerce
      .number()
      .int("Entry fee must be a whole number")
      .min(0, "Entry fee cannot be negative")
      .max(1_000_000, "Entry fee cannot exceed ₹10,00,000"),
    maxPlayers: z.coerce
      .number()
      .int("Max player capacity must be a whole number")
      .min(2, "Max player capacity must be at least 2")
      .max(10_000, "Max player capacity cannot exceed 10,000"),
    prizePool: z.coerce
      .number()
      .int("Prize pool must be a whole number")
      .min(0, "Prize pool cannot be negative")
      .max(100_000_000, "Prize pool is too large")
      .optional(),
    status: z.enum(TOURNAMENT_STATUSES).optional().default("upcoming"),
  })
  .superRefine((data, ctx) => {
    if (!data.startsAt && (!data.startDate || !data.startTime)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["startDate"],
        message: "Start date and start time are required",
      });
    }
  });

export const updateTournamentSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "Tournament name must be at least 3 characters")
    .max(120, "Tournament name cannot exceed 120 characters")
    .optional(),
  format: z.enum(TOURNAMENT_FORMATS).optional(),
  timeControl: timeControlSchema.optional(),
  startsAt: isoDateStringSchema.optional(),
  startDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Start date must be YYYY-MM-DD")
    .optional(),
  startTime: z
    .string()
    .trim()
    .regex(/^\d{2}:\d{2}(:\d{2})?$/, "Start time must be HH:MM")
    .optional(),
  entryFee: z.coerce
    .number()
    .int("Entry fee must be a whole number")
    .min(0, "Entry fee cannot be negative")
    .max(1_000_000, "Entry fee cannot exceed ₹10,00,000")
    .optional(),
  prizePool: z.coerce
    .number()
    .int("Prize pool must be a whole number")
    .min(0, "Prize pool cannot be negative")
    .max(100_000_000, "Prize pool is too large")
    .optional(),
  maxPlayers: z.coerce
    .number()
    .int("Max player capacity must be a whole number")
    .min(2, "Max player capacity must be at least 2")
    .max(10_000, "Max player capacity cannot exceed 10,000")
    .optional(),
  status: z.enum(TOURNAMENT_STATUSES).optional(),
});

export type CreateTournamentInput = z.infer<typeof createTournamentSchema>;
export type UpdateTournamentInput = z.infer<typeof updateTournamentSchema>;
