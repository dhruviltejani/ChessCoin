import { apiFetch } from "./api";

export type TournamentFormat =
  | "Swiss System"
  | "Arena"
  | "Single Elimination"
  | "Round Robin";

export type TournamentTimeClass = "bullet" | "blitz" | "rapid" | "classical";
export type TournamentStatus = "upcoming" | "live" | "completed" | "cancelled";
export type RefundTier = "full" | "half" | "none";

export interface GlobalRefundRule {
  id: string;
  fullRefundMinutes: number;
  halfRefundMinutes: number;
  updatedByAdminId: string | null;
  updatedAt: string;
}

export interface EffectiveRefundRule {
  fullRefundMinutes: number;
  halfRefundMinutes: number;
  source: "custom" | "global";
}

export interface EnrollmentPaymentSummary {
  paidAt: string;
  amountMinor: number;
  currency: string;
}

export interface TournamentRefundPreview {
  tournamentId: string;
  isPaid: boolean;
  amountMinor: number;
  currency: string;
  paidAt: string | null;
  evaluatedAt: string;
  elapsedMinutes: number;
  fullRefundMinutes: number;
  halfRefundMinutes: number;
  ruleSource: "custom" | "global";
  tier: RefundTier;
  refundPercentage: 100 | 50 | 0;
  refundAmountMinor: number;
  fullDeadlineAt: string | null;
  halfDeadlineAt: string | null;
}

export const TOURNAMENT_FORMATS: TournamentFormat[] = [
  "Swiss System",
  "Arena",
  "Single Elimination",
  "Round Robin",
];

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

export const TOURNAMENT_STATUSES: TournamentStatus[] = [
  "upcoming",
  "live",
  "completed",
  "cancelled",
];

export interface TournamentItem {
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
  refundFullMinutes: number | null;
  refundHalfMinutes: number | null;
  effectiveRefundRule: EffectiveRefundRule;
  isRegistered?: boolean;
  enrollmentPayment?: EnrollmentPaymentSummary | null;
}

export interface CreateTournamentPayload {
  name: string;
  format: TournamentFormat;
  timeControl: string;
  startsAt: string;
  entryFee: number;
  maxPlayers: number;
  prizePool?: number;
  status?: TournamentStatus;
  refundFullMinutes?: number | null;
  refundHalfMinutes?: number | null;
}

export interface UpdateTournamentPayload {
  name?: string;
  format?: TournamentFormat;
  timeControl?: string;
  startsAt?: string;
  entryFee?: number;
  prizePool?: number;
  maxPlayers?: number;
  status?: TournamentStatus;
  refundFullMinutes?: number | null;
  refundHalfMinutes?: number | null;
}

export function formatInr(amount: number): string {
  return `₹${new Intl.NumberFormat("en-IN").format(Math.max(0, Math.round(amount)))}`;
}

export function formatMinorCurrency(amountMinor: number, currency = "inr"): string {
  const safeMinor = Math.max(0, Math.round(amountMinor));
  const major = safeMinor / 100;
  const isWhole = safeMinor % 100 === 0;
  const formatted = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(major);
  return currency.toLowerCase() === "inr"
    ? `₹${formatted}`
    : `${formatted} ${currency.toUpperCase()}`;
}

export function formatRefundRuleSummary(rule: {
  fullRefundMinutes: number;
  halfRefundMinutes: number;
}): string {
  const x = Math.max(0, rule.fullRefundMinutes);
  const y = Math.max(x, rule.halfRefundMinutes);
  if (x === 0 && y === 0) {
    return "Non-refundable entry fee (0% refund after payment).";
  }
  if (x === 0) {
    return `50% half refund within ${y} min${y === 1 ? "" : "s"} of payment; no refund after ${y} min${y === 1 ? "" : "s"}.`;
  }
  if (x === y) {
    return `100% full refund within ${x} min${x === 1 ? "" : "s"} of payment; no refund after ${x} min${x === 1 ? "" : "s"}.`;
  }
  return `100% full refund before ${x} min${x === 1 ? "" : "s"}, 50% half refund between ${x}–${y} mins, and no refund after ${y} mins of payment.`;
}

export function formatTimeClassLabel(timeClass: TournamentTimeClass): string {
  switch (timeClass) {
    case "bullet":
      return "Bullet";
    case "blitz":
      return "Blitz";
    case "rapid":
      return "Rapid";
    case "classical":
      return "Classical";
  }
}

export function deriveClientTimeClass(timeControl: string): TournamentTimeClass {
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

export async function fetchAdminTournaments(): Promise<TournamentItem[]> {
  const res = await apiFetch("/api/v1/admin/tournaments");
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to load tournaments");
  }
  return (data.tournaments ?? []) as TournamentItem[];
}

export async function createAdminTournament(
  payload: CreateTournamentPayload
): Promise<{ tournament: TournamentItem; message: string }> {
  const res = await apiFetch("/api/v1/admin/tournaments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.tournament) {
    throw new Error(data?.message || "Failed to publish tournament");
  }
  return {
    tournament: data.tournament as TournamentItem,
    message: data.message || "Tournament published successfully",
  };
}

export async function updateAdminTournament(
  id: string,
  payload: UpdateTournamentPayload
): Promise<{ tournament: TournamentItem; message: string }> {
  const res = await apiFetch(`/api/v1/admin/tournaments/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.tournament) {
    throw new Error(data?.message || "Failed to update tournament");
  }
  return {
    tournament: data.tournament as TournamentItem,
    message: data.message || "Tournament updated",
  };
}

export async function deleteAdminTournament(id: string): Promise<string> {
  const res = await apiFetch(`/api/v1/admin/tournaments/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to delete tournament");
  }
  return data.message || "Tournament deleted";
}

export async function fetchGlobalRefundRule(): Promise<GlobalRefundRule> {
  const res = await apiFetch("/api/v1/admin/tournaments/rules/global");
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.rule) {
    throw new Error(data?.message || "Failed to load global refund rule");
  }
  return data.rule as GlobalRefundRule;
}

export async function updateGlobalRefundRule(payload: {
  fullRefundMinutes: number;
  halfRefundMinutes: number;
}): Promise<{ rule: GlobalRefundRule; message: string }> {
  const res = await apiFetch("/api/v1/admin/tournaments/rules/global", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.rule) {
    throw new Error(data?.message || "Failed to update global refund rule");
  }
  return {
    rule: data.rule as GlobalRefundRule,
    message: data.message || "Global refund rule updated",
  };
}

export async function updateAdminTournamentRule(
  id: string,
  payload: {
    useGlobal: boolean;
    fullRefundMinutes?: number | null;
    halfRefundMinutes?: number | null;
  }
): Promise<{ tournament: TournamentItem; message: string }> {
  const res = await apiFetch(
    `/api/v1/admin/tournaments/${encodeURIComponent(id)}/rule`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.tournament) {
    throw new Error(data?.message || "Failed to update tournament rule");
  }
  return {
    tournament: data.tournament as TournamentItem,
    message: data.message || "Tournament refund rule updated",
  };
}

export async function fetchPublicTournaments(): Promise<TournamentItem[]> {
  const res = await apiFetch("/api/v1/tournaments");
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to load tournaments");
  }
  return (data.tournaments ?? []) as TournamentItem[];
}

export interface TournamentCheckoutResponse {
  checkoutUrl: string;
  sessionId: string;
  amountMinor: number;
  currency: string;
}

export interface VerifyTournamentCheckoutResponse {
  paymentStatus: string;
  outcome:
    | "enrolled"
    | "already_paid"
    | "refunded_duplicate"
    | "refunded_full"
    | "pending"
    | "ignored";
  tournament?: TournamentItem;
  refundId?: string;
}

export async function createTournamentCheckout(
  id: string
): Promise<TournamentCheckoutResponse> {
  const res = await apiFetch(`/api/v1/tournaments/${encodeURIComponent(id)}/checkout`, {
    method: "POST",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.checkoutUrl) {
    throw new Error(data?.message || "Failed to initiate Stripe checkout");
  }
  return {
    checkoutUrl: data.checkoutUrl as string,
    sessionId: data.sessionId as string,
    amountMinor: Number(data.amountMinor ?? 0),
    currency: String(data.currency ?? "inr"),
  };
}

export async function cancelTournamentCheckout(id: string): Promise<void> {
  await apiFetch(`/api/v1/tournaments/${encodeURIComponent(id)}/checkout/cancel`, {
    method: "POST",
  }).catch(() => undefined);
}

export async function verifyTournamentCheckoutSession(
  sessionId: string
): Promise<VerifyTournamentCheckoutResponse> {
  const res = await apiFetch(
    `/api/v1/tournaments/payments/session/${encodeURIComponent(sessionId)}`
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to verify tournament payment");
  }
  return {
    paymentStatus: String(data.paymentStatus ?? "unpaid"),
    outcome: data.outcome,
    tournament: data.tournament as TournamentItem | undefined,
    refundId: data.refundId as string | undefined,
  };
}

export async function registerForTournament(
  id: string
): Promise<{ tournament: TournamentItem; message: string }> {
  const res = await apiFetch(`/api/v1/tournaments/${encodeURIComponent(id)}/register`, {
    method: "POST",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.tournament) {
    throw new Error(data?.message || "Failed to register for tournament");
  }
  return {
    tournament: data.tournament as TournamentItem,
    message: data.message || "Successfully registered!",
  };
}

export interface WithdrawTournamentResponse {
  tournament: TournamentItem;
  message: string;
  refunded: boolean;
  refundTier: RefundTier;
  refundPercentage: 100 | 50 | 0;
  refundAmountMinor: number;
  currency: string;
  paymentForfeited: boolean;
  refundId?: string;
}

export async function fetchTournamentRefundPreview(
  id: string
): Promise<TournamentRefundPreview> {
  const res = await apiFetch(
    `/api/v1/tournaments/${encodeURIComponent(id)}/refund-preview`
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.preview) {
    throw new Error(data?.message || "Failed to evaluate refund eligibility");
  }
  return data.preview as TournamentRefundPreview;
}

export async function withdrawFromTournament(
  id: string
): Promise<WithdrawTournamentResponse> {
  const res = await apiFetch(`/api/v1/tournaments/${encodeURIComponent(id)}/register`, {
    method: "DELETE",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.tournament) {
    throw new Error(data?.message || "Failed to withdraw from tournament");
  }
  return {
    tournament: data.tournament as TournamentItem,
    message: data.message || "Registration cancelled",
    refunded: Boolean(data.refunded),
    refundTier: (data.refundTier ?? "none") as RefundTier,
    refundPercentage: (data.refundPercentage ?? 0) as 100 | 50 | 0,
    refundAmountMinor: Number(data.refundAmountMinor ?? 0),
    currency: String(data.currency ?? "inr"),
    paymentForfeited: Boolean(data.paymentForfeited),
    refundId: data.refundId as string | undefined,
  };
}
