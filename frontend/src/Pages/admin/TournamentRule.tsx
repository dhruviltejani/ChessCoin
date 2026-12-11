import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Pencil,
  RotateCcw,
  Save,
  Scale,
  ShieldAlert,
  X,
} from "lucide-react";
import TournamentAdminLayout from "../../components/Sidebar/TournamentAdminLayout";
import { queryKeys } from "../../lib/queryClient";
import {
  applyTournamentChangeToCaches,
  broadcastTournamentChange,
  invalidateTournamentCaches,
  TOURNAMENT_QUERY_OPTIONS,
} from "../../lib/tournamentCache";
import {
  fetchAdminTournaments,
  fetchGlobalRefundRule,
  formatInr,
  formatRefundRuleSummary,
  updateAdminTournamentRule,
  updateGlobalRefundRule,
  type TournamentItem,
} from "../../lib/tournamentsApi";

interface OverrideModalState {
  tournament: TournamentItem;
  useGlobal: boolean;
  fullRefundMinutes: string;
  halfRefundMinutes: string;
}

export const TournamentRule: React.FC = () => {
  const queryClient = useQueryClient();

  const [draftFullMins, setDraftFullMins] = useState<string | null>(null);
  const [draftHalfMins, setDraftHalfMins] = useState<string | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const [overrideModal, setOverrideModal] = useState<OverrideModalState | null>(null);
  const [overrideError, setOverrideError] = useState<string | null>(null);

  const globalRuleQuery = useQuery({
    queryKey: queryKeys.globalRefundRule(),
    queryFn: fetchGlobalRefundRule,
    ...TOURNAMENT_QUERY_OPTIONS,
  });

  const tournamentsQuery = useQuery({
    queryKey: queryKeys.adminTournaments(),
    queryFn: fetchAdminTournaments,
    ...TOURNAMENT_QUERY_OPTIONS,
  });

  const globalRule = globalRuleQuery.data;
  const tournaments = tournamentsQuery.data ?? [];

  const fullMinsInput = draftFullMins ?? String(globalRule?.fullRefundMinutes ?? 15);
  const halfMinsInput = draftHalfMins ?? String(globalRule?.halfRefundMinutes ?? 60);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const saveGlobalMutation = useMutation({
    mutationFn: updateGlobalRefundRule,
    onMutate: () => {
      setGlobalError(null);
    },
    onSuccess: ({ rule, message }) => {
      queryClient.setQueryData(queryKeys.globalRefundRule(), rule);
      setDraftFullMins(null);
      setDraftHalfMins(null);
      broadcastTournamentChange({
        action: "rules_updated",
        tournamentId: "global",
      });
      invalidateTournamentCaches(queryClient, { admin: true, public: true });
      setToast(message);
    },
    onError: (err) => {
      setGlobalError(
        err instanceof Error ? err.message : "Failed to update global refund rule."
      );
    },
  });

  const saveOverrideMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: {
        useGlobal: boolean;
        fullRefundMinutes?: number | null;
        halfRefundMinutes?: number | null;
      };
    }) => updateAdminTournamentRule(id, payload),
    onMutate: () => {
      setOverrideError(null);
    },
    onSuccess: ({ tournament, message }) => {
      applyTournamentChangeToCaches(queryClient, {
        action: "updated",
        tournamentId: tournament.id,
        tournament,
      });
      broadcastTournamentChange({
        action: "updated",
        tournamentId: tournament.id,
        tournament,
      });
      invalidateTournamentCaches(queryClient, { admin: false, public: true });
      setOverrideModal(null);
      setToast(message);
    },
    onError: (err) => {
      setOverrideError(
        err instanceof Error ? err.message : "Failed to save tournament rule override."
      );
    },
  });

  const hasFullValue = fullMinsInput.trim() !== "";
  const hasHalfValue = halfMinsInput.trim() !== "";
  const parsedPreviewFull = hasFullValue ? Number(fullMinsInput) : Number.NaN;
  const parsedPreviewHalf = hasHalfValue ? Number(halfMinsInput) : Number.NaN;
  const previewValid =
    hasFullValue &&
    hasHalfValue &&
    Number.isInteger(parsedPreviewFull) &&
    Number.isInteger(parsedPreviewHalf) &&
    parsedPreviewFull >= 0 &&
    parsedPreviewHalf >= parsedPreviewFull;

  const handleSaveGlobal = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saveGlobalMutation.isPending) return;
    setGlobalError(null);

    if (!hasFullValue) {
      setGlobalError("Please enter Full refund window (X mins).");
      return;
    }
    if (!hasHalfValue) {
      setGlobalError("Please enter Half refund deadline (Y mins).");
      return;
    }

    const x = Number(fullMinsInput);
    const y = Number(halfMinsInput);

    if (!Number.isInteger(x) || x < 0 || x > 525600) {
      setGlobalError(
        "Full refund window (X mins) must be a whole number between 0 and 525,600."
      );
      return;
    }
    if (!Number.isInteger(y) || y < 0 || y > 525600) {
      setGlobalError(
        "Half refund deadline (Y mins) must be a whole number between 0 and 525,600."
      );
      return;
    }
    if (y < x) {
      setGlobalError(
        "Half refund deadline (Y mins) must be greater than or equal to full refund window (X mins)."
      );
      return;
    }

    await saveGlobalMutation
      .mutateAsync({
        fullRefundMinutes: x,
        halfRefundMinutes: y,
      })
      .catch(() => undefined);
  };

  const openOverrideModal = (t: TournamentItem) => {
    setOverrideError(null);
    const isCustom = t.effectiveRefundRule?.source === "custom";
    const defaultX = isCustom
      ? t.effectiveRefundRule.fullRefundMinutes
      : (globalRule?.fullRefundMinutes ?? 15);
    const defaultY = isCustom
      ? t.effectiveRefundRule.halfRefundMinutes
      : (globalRule?.halfRefundMinutes ?? 60);

    setOverrideModal({
      tournament: t,
      useGlobal: !isCustom,
      fullRefundMinutes: String(defaultX),
      halfRefundMinutes: String(defaultY),
    });
  };

  const handleSaveOverride = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!overrideModal || saveOverrideMutation.isPending) return;
    setOverrideError(null);

    if (overrideModal.useGlobal) {
      await saveOverrideMutation
        .mutateAsync({
          id: overrideModal.tournament.id,
          payload: { useGlobal: true },
        })
        .catch(() => undefined);
      return;
    }

    if (
      overrideModal.fullRefundMinutes.trim() === "" ||
      overrideModal.halfRefundMinutes.trim() === ""
    ) {
      setOverrideError("Please enter both X (full refund) and Y (half refund) minutes.");
      return;
    }

    const x = Number(overrideModal.fullRefundMinutes);
    const y = Number(overrideModal.halfRefundMinutes);

    if (!Number.isInteger(x) || x < 0 || x > 525600) {
      setOverrideError("Full refund window (X mins) must be a whole number >= 0.");
      return;
    }
    if (!Number.isInteger(y) || y < 0 || y > 525600) {
      setOverrideError("Half refund deadline (Y mins) must be a whole number >= 0.");
      return;
    }
    if (y < x) {
      setOverrideError(
        "Half refund deadline (Y mins) must be greater than or equal to full refund window (X mins)."
      );
      return;
    }

    await saveOverrideMutation
      .mutateAsync({
        id: overrideModal.tournament.id,
        payload: {
          useGlobal: false,
          fullRefundMinutes: x,
          halfRefundMinutes: y,
        },
      })
      .catch(() => undefined);
  };

  const handleQuickResetToGlobal = async (t: TournamentItem) => {
    if (saveOverrideMutation.isPending) return;
    await saveOverrideMutation
      .mutateAsync({
        id: t.id,
        payload: { useGlobal: true },
      })
      .catch((err) => {
        setGlobalError(
          err instanceof Error ? err.message : "Failed to reset tournament rule."
        );
      });
  };

  return (
    <TournamentAdminLayout>
      <div className="max-w-5xl mx-auto space-y-7">
        {/* Header */}
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/25 text-[11px] font-semibold text-cyan-400">
            <Scale className="h-3.5 w-3.5" />
            Tournament Admin
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
            Rule
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 max-w-2xl">
            Configure withdrawal refund rules evaluated against each player&apos;s payment timestamp in{" "}
            <code className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-cyan-300 text-[11px]">
              tournament_payments
            </code>
            . Set the global default below and optionally override individual tournaments.
          </p>
        </div>

        {/* Toast */}
        {toast && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-cyan-500/40 bg-cyan-500/10 p-3.5 text-xs sm:text-sm text-cyan-300 shadow-lg shadow-cyan-500/10 animate-in fade-in duration-200">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-cyan-400" />
              <span className="font-medium">{toast}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Global Rule Card */}
        <section className="rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 p-5 sm:p-7 shadow-2xl space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-zinc-800/80">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white">
                Global Refund Rule
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Applies to all paid tournaments unless a custom rule override is set.
              </p>
            </div>
            {globalRule && (
              <span className="text-[11px] text-zinc-400 inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-cyan-400" />
                Active: {globalRule.fullRefundMinutes}m Full / {globalRule.halfRefundMinutes}m Half
              </span>
            )}
          </div>

          {globalRuleQuery.isError && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3.5 text-xs sm:text-sm text-rose-400">
              <div className="flex items-center gap-2.5">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>
                  {globalRuleQuery.error instanceof Error
                    ? globalRuleQuery.error.message
                    : "Failed to load global refund rule."}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void globalRuleQuery.refetch()}
                className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 text-xs font-semibold cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {globalError && (
            <div className="flex items-center gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs sm:text-sm text-rose-400">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{globalError}</span>
            </div>
          )}

          {/* 3-Tier Visual Summary */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <div className="rounded-xl bg-emerald-500/5 border border-emerald-500/25 p-4 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                  Full Refund
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300">
                  100%
                </span>
              </div>
              <div className="text-sm font-bold text-white">
                Before {previewValid ? parsedPreviewFull : "X"} min
                {(previewValid ? parsedPreviewFull : 0) === 1 ? "" : "s"}
              </div>
              <p className="text-[11px] text-zinc-400">
                Elapsed time &le; {previewValid ? parsedPreviewFull : "X"}m since{" "}
                <span className="text-zinc-300">paid_at</span>
              </p>
            </div>

            <div className="rounded-xl bg-amber-500/5 border border-amber-500/25 p-4 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                  Half Refund
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300">
                  50%
                </span>
              </div>
              <div className="text-sm font-bold text-white">
                Between {previewValid ? parsedPreviewFull : "X"} –{" "}
                {previewValid ? parsedPreviewHalf : "Y"} mins
              </div>
              <p className="text-[11px] text-zinc-400">
                After {previewValid ? parsedPreviewFull : "X"}m and &le;{" "}
                {previewValid ? parsedPreviewHalf : "Y"}m since{" "}
                <span className="text-zinc-300">paid_at</span>
              </p>
            </div>

            <div className="rounded-xl bg-rose-500/5 border border-rose-500/25 p-4 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-rose-400">
                  No Refund
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300">
                  0%
                </span>
              </div>
              <div className="text-sm font-bold text-white">
                After {previewValid ? parsedPreviewHalf : "Y"} min
                {(previewValid ? parsedPreviewHalf : 0) === 1 ? "" : "s"}
              </div>
              <p className="text-[11px] text-zinc-400">
                Player can withdraw &amp; free seat with ₹0 Stripe refund
              </p>
            </div>
          </div>

          {globalRuleQuery.isPending ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
              <span>Loading rule settings...</span>
            </div>
          ) : (
            <form onSubmit={handleSaveGlobal} className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <label
                    htmlFor="global-full-refund-minutes"
                    className="block text-xs font-medium text-zinc-300 mb-2"
                  >
                    Full Refund Before (X mins)
                  </label>
                  <input
                    id="global-full-refund-minutes"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={fullMinsInput}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      if (/^\d*$/.test(val)) {
                        setDraftFullMins(val);
                        setGlobalError(null);
                      }
                    }}
                    placeholder="15"
                    className="w-full h-11 rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/20 px-4 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none transition"
                  />
                  <p className="text-[11px] text-zinc-400 mt-1.5">
                    100% refund if player withdraws within X minutes of payment (set 0 to disable full refund).
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="global-half-refund-minutes"
                    className="block text-xs font-medium text-zinc-300 mb-2"
                  >
                    Half Refund Before (Y mins)
                  </label>
                  <input
                    id="global-half-refund-minutes"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={halfMinsInput}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      if (/^\d*$/.test(val)) {
                        setDraftHalfMins(val);
                        setGlobalError(null);
                      }
                    }}
                    placeholder="60"
                    className="w-full h-11 rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/20 px-4 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none transition"
                  />
                  <p className="text-[11px] text-zinc-400 mt-1.5">
                    50% refund between X and Y minutes; 0% (no refund) after Y minutes. Must satisfy Y &ge; X.
                  </p>
                </div>
              </div>

              {previewValid && (
                <div className="rounded-xl bg-[#080b11] border border-zinc-800/80 p-3.5 text-xs text-zinc-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span>
                    <strong className="text-cyan-400">Preview:</strong>{" "}
                    {formatRefundRuleSummary({
                      fullRefundMinutes: parsedPreviewFull,
                      halfRefundMinutes: parsedPreviewHalf,
                    })}
                  </span>
                  <span className="text-[11px] text-zinc-400 shrink-0">
                    Admin cancel/delete always refunds 100%.
                  </span>
                </div>
              )}

              <div className="pt-4 border-t border-zinc-800/80 flex items-center justify-end">
                <button
                  type="submit"
                  disabled={saveGlobalMutation.isPending}
                  className="px-5 py-2.5 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 font-bold text-sm inline-flex items-center gap-2 shadow-lg shadow-cyan-500/20 active:scale-[0.98] transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {saveGlobalMutation.isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Saving Rule...</span>
                    </>
                  ) : (
                    <>
                      <Save className="h-4 w-4 stroke-[2.2]" />
                      <span>Save Global Rule</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Per-Tournament Overrides Card */}
        <section className="rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 shadow-2xl overflow-hidden">
          <div className="p-5 sm:p-6 border-b border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white">
                Per-Tournament Rule Overrides
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Optionally customize X / Y minute refund windows for specific tournaments.
              </p>
            </div>
            <span className="text-[11px] text-zinc-400">
              {tournaments.filter((t) => t.effectiveRefundRule?.source === "custom").length}{" "}
              custom override(s)
            </span>
          </div>

          {tournamentsQuery.isPending ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
              <span>Loading tournaments...</span>
            </div>
          ) : tournaments.length === 0 ? (
            <div className="py-10 px-6 text-center text-xs text-zinc-400">
              No tournaments available yet. Create a tournament to configure overrides.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[680px]">
                <thead>
                  <tr className="border-b border-zinc-800/80 bg-[#0f1420]/80 text-xs font-medium text-zinc-400">
                    <th className="py-3.5 px-6">Tournament</th>
                    <th className="py-3.5 px-4">Entry Fee</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4">Effective Refund Rule</th>
                    <th className="py-3.5 px-6 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {tournaments.map((t) => {
                    const rule = t.effectiveRefundRule ?? {
                      fullRefundMinutes: globalRule?.fullRefundMinutes ?? 15,
                      halfRefundMinutes: globalRule?.halfRefundMinutes ?? 60,
                      source: "global" as const,
                    };
                    const isCustom = rule.source === "custom";
                    return (
                      <tr key={t.id} className="hover:bg-zinc-800/25 transition-colors">
                        <td className="py-4 px-6 text-sm font-semibold text-white">
                          {t.name}
                        </td>
                        <td className="py-4 px-4 text-sm text-zinc-300 tabular-nums">
                          {t.entryFee === 0 ? "Free" : formatInr(t.entryFee)}
                        </td>
                        <td className="py-4 px-4">
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium capitalize bg-zinc-800/80 border border-zinc-700/60 text-zinc-300">
                            {t.status}
                          </span>
                        </td>
                        <td className="py-4 px-4">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                                isCustom
                                  ? "bg-cyan-500/15 border-cyan-500/35 text-cyan-300"
                                  : "bg-zinc-800/70 border-zinc-700/70 text-zinc-400"
                              }`}
                            >
                              {isCustom ? "Custom" : "Global"}
                            </span>
                            <span className="text-xs text-zinc-300 tabular-nums">
                              100% &le; {rule.fullRefundMinutes}m &bull; 50% &le;{" "}
                              {rule.halfRefundMinutes}m
                            </span>
                          </div>
                        </td>
                        <td className="py-4 px-6 text-right">
                          <div className="inline-flex items-center gap-2">
                            {isCustom && (
                              <button
                                type="button"
                                onClick={() => void handleQuickResetToGlobal(t)}
                                disabled={saveOverrideMutation.isPending}
                                title="Reset to Global Rule"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-700/80 hover:border-amber-500/40 hover:text-amber-300 text-zinc-400 text-xs font-medium transition cursor-pointer"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>Reset</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openOverrideModal(t)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#141926] border border-zinc-700/80 hover:border-cyan-500/50 hover:text-cyan-300 text-zinc-200 text-xs font-medium transition cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span>{isCustom ? "Edit Rule" : "Customize"}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Per-Tournament Override Modal */}
      {overrideModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-lg rounded-2xl bg-[#0e1320] border border-zinc-700/80 p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center">
                  <Scale className="h-4 w-4 text-cyan-400" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">
                    Tournament Refund Rule
                  </h2>
                  <p className="text-[11px] text-zinc-400 truncate max-w-xs">
                    {overrideModal.tournament.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOverrideModal(null)}
                aria-label="Close Rule Modal"
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {overrideError && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{overrideError}</span>
              </div>
            )}

            <form onSubmit={handleSaveOverride} className="space-y-4">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    setOverrideModal((prev) =>
                      prev ? { ...prev, useGlobal: true } : prev
                    )
                  }
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    overrideModal.useGlobal
                      ? "bg-cyan-500/10 border-cyan-500/50 text-white"
                      : "bg-[#080b11] border-zinc-800 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <div className="text-xs font-bold">Use Global Rule</div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">
                    {globalRule?.fullRefundMinutes ?? 15}m Full /{" "}
                    {globalRule?.halfRefundMinutes ?? 60}m Half
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setOverrideModal((prev) =>
                      prev ? { ...prev, useGlobal: false } : prev
                    )
                  }
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    !overrideModal.useGlobal
                      ? "bg-cyan-500/10 border-cyan-500/50 text-white"
                      : "bg-[#080b11] border-zinc-800 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <div className="text-xs font-bold">Custom Rule</div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">
                    Override for this event
                  </div>
                </button>
              </div>

              {!overrideModal.useGlobal && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div>
                    <label
                      htmlFor="override-full-mins"
                      className="block text-xs font-medium text-zinc-300 mb-1.5"
                    >
                      Full Refund Before (X mins)
                    </label>
                    <input
                      id="override-full-mins"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={overrideModal.fullRefundMinutes}
                      onChange={(e) => {
                        const val = e.target.value.trim();
                        if (/^\d*$/.test(val)) {
                          setOverrideModal((prev) =>
                            prev ? { ...prev, fullRefundMinutes: val } : prev
                          );
                        }
                      }}
                      placeholder="15"
                      className="w-full h-10 rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 px-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="override-half-mins"
                      className="block text-xs font-medium text-zinc-300 mb-1.5"
                    >
                      Half Refund Before (Y mins)
                    </label>
                    <input
                      id="override-half-mins"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={overrideModal.halfRefundMinutes}
                      onChange={(e) => {
                        const val = e.target.value.trim();
                        if (/^\d*$/.test(val)) {
                          setOverrideModal((prev) =>
                            prev ? { ...prev, halfRefundMinutes: val } : prev
                          );
                        }
                      }}
                      placeholder="60"
                      className="w-full h-10 rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 px-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none"
                    />
                  </div>
                </div>
              )}

              {overrideModal.tournament.entryFee === 0 && (
                <div className="rounded-xl border border-zinc-800 bg-[#080b11] p-3 text-[11px] text-zinc-400 flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0" />
                  <span>
                    This tournament currently has free entry, so refunds only apply if an entry fee is added later.
                  </span>
                </div>
              )}

              <div className="pt-4 border-t border-zinc-800/80 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setOverrideModal(null)}
                  disabled={saveOverrideMutation.isPending}
                  className="px-4 py-2 rounded-xl border border-zinc-700 bg-zinc-800/40 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saveOverrideMutation.isPending}
                  className="px-5 py-2 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 shadow-lg shadow-cyan-500/20 cursor-pointer disabled:opacity-60"
                >
                  {saveOverrideMutation.isPending && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>Save Rule</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </TournamentAdminLayout>
  );
};

export default TournamentRule;
