import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Loader2,
  Pencil,
  PlusCircle,
  Trash2,
  Trophy,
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
  deleteAdminTournament,
  fetchAdminTournaments,
  fetchGlobalRefundRule,
  formatInr,
  formatTimeClassLabel,
  TOURNAMENT_FORMATS,
  TOURNAMENT_STATUSES,
  TOURNAMENT_TIME_CONTROLS,
  updateAdminTournament,
  type TournamentFormat,
  type TournamentItem,
  type TournamentStatus,
  type TournamentTimeClass,
  type UpdateTournamentPayload,
} from "../../lib/tournamentsApi";

function getFormatPillClasses(timeClass: TournamentTimeClass): string {
  switch (timeClass) {
    case "blitz":
      return "bg-cyan-500/10 border-cyan-500/30 text-cyan-300";
    case "rapid":
      return "bg-emerald-500/10 border-emerald-500/30 text-emerald-400";
    case "bullet":
      return "bg-amber-500/10 border-amber-500/30 text-amber-400";
    case "classical":
      return "bg-zinc-700/35 border-zinc-600/50 text-zinc-300";
  }
}

function toLocalDateInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.valueOf())) return "";
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function toLocalTimeInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.valueOf())) return "";
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${min}`;
}

interface EditFormState {
  id: string;
  name: string;
  format: TournamentFormat;
  timeControl: string;
  startDate: string;
  startTime: string;
  prizePool: string;
  entryFee: string;
  maxPlayers: string;
  registeredPlayers: number;
  status: TournamentStatus;
  useGlobalRule: boolean;
  refundFullMinutes: string;
  refundHalfMinutes: string;
}

export const ManageTournaments: React.FC = () => {
  const location = useLocation();
  const queryClient = useQueryClient();
  const locationState = location.state as { flashMessage?: string } | null;

  const [toast, setToast] = useState<string | null>(locationState?.flashMessage ?? null);

  // Edit modal state
  const [editing, setEditing] = useState<EditFormState | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const tournamentsQuery = useQuery({
    queryKey: queryKeys.adminTournaments(),
    queryFn: fetchAdminTournaments,
    ...TOURNAMENT_QUERY_OPTIONS,
  });

  const globalRuleQuery = useQuery({
    queryKey: queryKeys.globalRefundRule(),
    queryFn: fetchGlobalRefundRule,
    ...TOURNAMENT_QUERY_OPTIONS,
  });
  const globalRule = globalRuleQuery.data;

  const tournaments = tournamentsQuery.data ?? [];
  const loading =
    tournamentsQuery.isPending ||
    (tournamentsQuery.isFetching && tournaments.length === 0);
  const loadError =
    !tournamentsQuery.isFetching && tournamentsQuery.isError
      ? tournamentsQuery.error instanceof Error
        ? tournamentsQuery.error.message
        : "Failed to load tournaments."
      : null;

  const handleRetryLoad = () => {
    void tournamentsQuery.refetch();
  };

  const updateTournamentMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: UpdateTournamentPayload;
    }) => updateAdminTournament(id, payload),
    onMutate: () => {
      setEditError(null);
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
      setEditing(null);
      setToast(message);
    },
    onError: (err) => {
      setEditError(
        err instanceof Error ? err.message : "Failed to save tournament changes."
      );
    },
  });

  const deleteTournamentMutation = useMutation({
    mutationFn: (id: string) => deleteAdminTournament(id),
    onMutate: () => {
      setEditError(null);
    },
    onSuccess: (msg, deletedId) => {
      applyTournamentChangeToCaches(queryClient, {
        action: "deleted",
        tournamentId: deletedId,
      });
      broadcastTournamentChange({
        action: "deleted",
        tournamentId: deletedId,
      });
      invalidateTournamentCaches(queryClient, { admin: false, public: true });
      setEditing(null);
      setToast(msg);
    },
    onError: (err) => {
      setEditError(
        err instanceof Error ? err.message : "Failed to delete tournament."
      );
    },
  });

  const savingEdit = updateTournamentMutation.isPending;
  const deleting = deleteTournamentMutation.isPending;

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const openEditModal = (t: TournamentItem) => {
    setEditError(null);
    setConfirmingDelete(false);
    const isCustom = t.effectiveRefundRule?.source === "custom";
    setEditing({
      id: t.id,
      name: t.name,
      format: t.format,
      timeControl: t.timeControl,
      startDate: toLocalDateInput(t.startsAt),
      startTime: toLocalTimeInput(t.startsAt),
      prizePool: String(t.prizePool),
      entryFee: String(t.entryFee),
      maxPlayers: String(t.maxPlayers),
      registeredPlayers: t.registeredPlayers,
      status: t.status,
      useGlobalRule: !isCustom,
      refundFullMinutes: String(
        isCustom
          ? t.effectiveRefundRule.fullRefundMinutes
          : (globalRule?.fullRefundMinutes ?? 15)
      ),
      refundHalfMinutes: String(
        isCustom
          ? t.effectiveRefundRule.halfRefundMinutes
          : (globalRule?.halfRefundMinutes ?? 60)
      ),
    });
  };

  const handleSaveEdit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editing || savingEdit || deleting) return;
    setEditError(null);

    const trimmedName = editing.name.trim();
    if (trimmedName.length < 3) {
      setEditError("Tournament Name must be at least 3 characters.");
      return;
    }

    if (!editing.startDate || !editing.startTime) {
      setEditError("Start Date and Start Time are required.");
      return;
    }

    const startsAtDate = new Date(`${editing.startDate}T${editing.startTime}`);
    if (Number.isNaN(startsAtDate.valueOf())) {
      setEditError("Invalid Start Date or Start Time.");
      return;
    }

    const prizePoolNum = Number(editing.prizePool);
    const entryFeeNum = Number(editing.entryFee);
    const maxPlayersNum = Number(editing.maxPlayers);

    if (!Number.isInteger(prizePoolNum) || prizePoolNum < 0) {
      setEditError("Prize Pool (₹) must be a non-negative whole number.");
      return;
    }
    if (!Number.isInteger(entryFeeNum) || entryFeeNum < 0) {
      setEditError("Entry Fee (₹) must be a non-negative whole number.");
      return;
    }
    if (
      !Number.isInteger(maxPlayersNum) ||
      maxPlayersNum < Math.max(2, editing.registeredPlayers)
    ) {
      setEditError(
        `Max Player Capacity must be at least ${Math.max(2, editing.registeredPlayers)}.`
      );
      return;
    }

    let refundFullMinutes: number | null = null;
    let refundHalfMinutes: number | null = null;
    if (!editing.useGlobalRule) {
      if (
        editing.refundFullMinutes.trim() === "" ||
        editing.refundHalfMinutes.trim() === ""
      ) {
        setEditError("Please enter both Full Refund (X mins) and Half Refund (Y mins).");
        return;
      }
      const fullNum = Number(editing.refundFullMinutes);
      const halfNum = Number(editing.refundHalfMinutes);
      if (!Number.isInteger(fullNum) || fullNum < 0 || fullNum > 525600) {
        setEditError("Full Refund Window (X mins) must be a whole number >= 0.");
        return;
      }
      if (!Number.isInteger(halfNum) || halfNum < 0 || halfNum > 525600) {
        setEditError("Half Refund Deadline (Y mins) must be a whole number >= 0.");
        return;
      }
      if (halfNum < fullNum) {
        setEditError(
          "Half Refund Deadline (Y mins) must be greater than or equal to Full Refund Window (X mins)."
        );
        return;
      }
      refundFullMinutes = fullNum;
      refundHalfMinutes = halfNum;
    }

    await updateTournamentMutation
      .mutateAsync({
        id: editing.id,
        payload: {
          name: trimmedName,
          format: editing.format,
          timeControl: editing.timeControl,
          startsAt: startsAtDate.toISOString(),
          prizePool: prizePoolNum,
          entryFee: entryFeeNum,
          maxPlayers: maxPlayersNum,
          status: editing.status,
          refundFullMinutes,
          refundHalfMinutes,
        },
      })
      .catch(() => undefined);
  };

  const handleDelete = async () => {
    if (!editing || savingEdit || deleting) return;
    await deleteTournamentMutation.mutateAsync(editing.id).catch(() => undefined);
  };

  const timeControlOptions = Array.from(
    new Set([
      ...TOURNAMENT_TIME_CONTROLS,
      ...(editing?.timeControl ? [editing.timeControl] : []),
    ])
  );

  return (
    <TournamentAdminLayout>
      <div className="space-y-7">
        {/* Header */}
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
            Manage Tournaments
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400">
            Monitor, edit, or delete active and upcoming ChessCoin tournaments.
          </p>
        </div>

        {/* Toast Notification */}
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

        {/* Load Error */}
        {loadError && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-xs sm:text-sm text-rose-400">
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={handleRetryLoad}
              className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 text-xs font-semibold cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* Tournaments Table Card */}
        <section className="rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 shadow-2xl overflow-hidden">
          {loading ? (
            <div className="flex items-center justify-center py-20 gap-3 text-sm text-zinc-400">
              <Loader2 className="h-5 w-5 animate-spin text-cyan-400" />
              <span>Loading tournaments...</span>
            </div>
          ) : tournaments.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 px-4 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#10232e] border border-cyan-500/25 flex items-center justify-center">
                <Trophy className="h-6 w-6 text-cyan-400" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-white">
                  No tournaments published yet
                </h3>
                <p className="text-xs text-zinc-400 max-w-sm">
                  Create your first ChessCoin tournament to open registration and manage prize pools.
                </p>
              </div>
              <Link
                to="/admin/tournaments/create"
                className="px-4 py-2 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-xs font-bold inline-flex items-center gap-2 transition shadow-md shadow-cyan-500/20"
              >
                <PlusCircle className="h-4 w-4" />
                <span>Create Tournament</span>
              </Link>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[780px]">
                <thead>
                  <tr className="border-b border-zinc-800/80 bg-[#0f1420]/80 text-xs font-medium text-zinc-400">
                    <th className="py-4 px-6">Tournament Name</th>
                    <th className="py-4 px-5">Format</th>
                    <th className="py-4 px-5">Prize Pool (₹)</th>
                    <th className="py-4 px-5">Entry Fee (₹)</th>
                    <th className="py-4 px-5">Refund Rule</th>
                    <th className="py-4 px-5">Players</th>
                    <th className="py-4 px-6 text-right">Edit Tournament</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {tournaments.map((t) => {
                    const rule = t.effectiveRefundRule ?? {
                      fullRefundMinutes: globalRule?.fullRefundMinutes ?? 15,
                      halfRefundMinutes: globalRule?.halfRefundMinutes ?? 60,
                      source: "global" as const,
                    };
                    return (
                    <tr
                      key={t.id}
                      className="hover:bg-zinc-800/25 transition-colors"
                    >
                      <td className="py-4.5 px-6">
                        <div className="flex items-center gap-2.5">
                          <span className="text-sm font-semibold text-white">
                            {t.name}
                          </span>
                          {t.status === "cancelled" && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/15 border border-rose-500/30 text-rose-400">
                              Cancelled
                            </span>
                          )}
                          {t.status === "completed" && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-zinc-700/40 border border-zinc-600/40 text-zinc-300">
                              Completed
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-4.5 px-5">
                        <span
                          className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-medium border ${getFormatPillClasses(
                            t.timeClass
                          )}`}
                        >
                          {t.timeControl} {formatTimeClassLabel(t.timeClass)}
                        </span>
                      </td>

                      <td className="py-4.5 px-5 text-sm font-semibold text-amber-400 tabular-nums">
                        {formatInr(t.prizePool)}
                      </td>

                      <td className="py-4.5 px-5 text-sm text-zinc-300 tabular-nums">
                        {t.entryFee === 0 ? "Free" : formatInr(t.entryFee)}
                      </td>

                      <td className="py-4.5 px-5">
                        <div className="flex items-center gap-1.5 text-xs">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                              rule.source === "custom"
                                ? "bg-cyan-500/15 border-cyan-500/35 text-cyan-300"
                                : "bg-zinc-800/70 border-zinc-700/70 text-zinc-400"
                            }`}
                          >
                            {rule.source === "custom" ? "Custom" : "Global"}
                          </span>
                          <span className="text-zinc-300 tabular-nums">
                            {rule.fullRefundMinutes}m / {rule.halfRefundMinutes}m
                          </span>
                        </div>
                      </td>

                      <td className="py-4.5 px-5 text-sm font-semibold text-zinc-200 tabular-nums">
                        {t.registeredPlayers} / {t.maxPlayers}
                      </td>

                      <td className="py-4.5 px-6 text-right">
                        <button
                          type="button"
                          onClick={() => openEditModal(t)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#141926] border border-zinc-700/80 hover:border-cyan-500/50 hover:text-cyan-300 text-zinc-200 text-xs font-medium transition cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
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

      {/* Edit / Delete Tournament Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-2xl rounded-2xl bg-[#0e1320] border border-zinc-700/80 p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center">
                  <Pencil className="h-4 w-4 text-cyan-400" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">
                    Edit Tournament
                  </h2>
                  <p className="text-[11px] text-zinc-400">
                    Update configuration or remove tournament from schedule.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="Close Edit Modal"
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {editError && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{editError}</span>
              </div>
            )}

            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <label
                  htmlFor="edit-name"
                  className="block text-xs font-medium text-zinc-300 mb-1.5"
                >
                  Tournament Name
                </label>
                <input
                  id="edit-name"
                  type="text"
                  value={editing.name}
                  onChange={(e) =>
                    setEditing((prev) =>
                      prev ? { ...prev, name: e.target.value } : prev
                    )
                  }
                  className="w-full h-10 rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 px-3.5 text-sm text-zinc-100 outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="edit-format"
                    className="block text-xs font-medium text-zinc-300 mb-1.5"
                  >
                    Format
                  </label>
                  <div className="relative">
                    <select
                      id="edit-format"
                      value={editing.format}
                      onChange={(e) =>
                        setEditing((prev) =>
                          prev
                            ? { ...prev, format: e.target.value as TournamentFormat }
                            : prev
                        )
                      }
                      className="w-full h-10 appearance-none rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 px-3 pr-8 text-sm text-zinc-100 outline-none cursor-pointer"
                    >
                      {TOURNAMENT_FORMATS.map((fmt) => (
                        <option key={fmt} value={fmt} className="bg-[#0e1320]">
                          {fmt}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="edit-time-control"
                    className="block text-xs font-medium text-zinc-300 mb-1.5"
                  >
                    Time Control
                  </label>
                  <div className="relative">
                    <select
                      id="edit-time-control"
                      value={editing.timeControl}
                      onChange={(e) =>
                        setEditing((prev) =>
                          prev ? { ...prev, timeControl: e.target.value } : prev
                        )
                      }
                      className="w-full h-10 appearance-none rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 px-3 pr-8 text-sm text-zinc-100 outline-none cursor-pointer"
                    >
                      {timeControlOptions.map((tc) => (
                        <option key={tc} value={tc} className="bg-[#0e1320]">
                          {tc}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="edit-status"
                    className="block text-xs font-medium text-zinc-300 mb-1.5"
                  >
                    Status
                  </label>
                  <div className="relative">
                    <select
                      id="edit-status"
                      value={editing.status}
                      onChange={(e) =>
                        setEditing((prev) =>
                          prev
                            ? { ...prev, status: e.target.value as TournamentStatus }
                            : prev
                        )
                      }
                      className="w-full h-10 appearance-none rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 px-3 pr-8 text-sm text-zinc-100 outline-none capitalize cursor-pointer"
                    >
                      {TOURNAMENT_STATUSES.map((st) => (
                        <option key={st} value={st} className="bg-[#0e1320] capitalize">
                          {st}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="edit-start-date"
                    className="block text-xs font-medium text-zinc-300 mb-1.5"
                  >
                    Start Date
                  </label>
                  <input
                    id="edit-start-date"
                    type="date"
                    value={editing.startDate}
                    onChange={(e) =>
                      setEditing((prev) =>
                        prev ? { ...prev, startDate: e.target.value } : prev
                      )
                    }
                    className="w-full h-10 rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 px-3.5 text-sm text-zinc-100 outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-start-time"
                    className="block text-xs font-medium text-zinc-300 mb-1.5"
                  >
                    Start Time
                  </label>
                  <input
                    id="edit-start-time"
                    type="time"
                    value={editing.startTime}
                    onChange={(e) =>
                      setEditing((prev) =>
                        prev ? { ...prev, startTime: e.target.value } : prev
                      )
                    }
                    className="w-full h-10 rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 px-3.5 text-sm text-zinc-100 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="edit-prize-pool"
                    className="block text-xs font-medium text-zinc-300 mb-1.5"
                  >
                    Prize Pool (₹)
                  </label>
                  <input
                    id="edit-prize-pool"
                    type="number"
                    min={0}
                    value={editing.prizePool}
                    onChange={(e) =>
                      setEditing((prev) =>
                        prev ? { ...prev, prizePool: e.target.value } : prev
                      )
                    }
                    className="w-full h-10 rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 px-3.5 text-sm text-zinc-100 outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-entry-fee"
                    className="block text-xs font-medium text-zinc-300 mb-1.5"
                  >
                    Entry Fee (₹)
                  </label>
                  <input
                    id="edit-entry-fee"
                    type="number"
                    min={0}
                    value={editing.entryFee}
                    onChange={(e) =>
                      setEditing((prev) =>
                        prev ? { ...prev, entryFee: e.target.value } : prev
                      )
                    }
                    className="w-full h-10 rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 px-3.5 text-sm text-zinc-100 outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-max-players"
                    className="block text-xs font-medium text-zinc-300 mb-1.5"
                  >
                    Max Players ({editing.registeredPlayers} enrolled)
                  </label>
                  <input
                    id="edit-max-players"
                    type="number"
                    min={Math.max(2, editing.registeredPlayers)}
                    value={editing.maxPlayers}
                    onChange={(e) =>
                      setEditing((prev) =>
                        prev ? { ...prev, maxPlayers: e.target.value } : prev
                      )
                    }
                    className="w-full h-10 rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 px-3.5 text-sm text-zinc-100 outline-none"
                  />
                </div>
              </div>

              {/* Refund Rule Override */}
              <div className="rounded-xl bg-[#080b11] border border-zinc-800/90 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-200">
                    Withdrawal Refund Rule
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setEditing((prev) =>
                          prev ? { ...prev, useGlobalRule: true } : prev
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                        editing.useGlobalRule
                          ? "bg-cyan-500/15 border-cyan-500/50 text-cyan-300"
                          : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      Use Global ({globalRule?.fullRefundMinutes ?? 15}m /{" "}
                      {globalRule?.halfRefundMinutes ?? 60}m)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditing((prev) =>
                          prev ? { ...prev, useGlobalRule: false } : prev
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                        !editing.useGlobalRule
                          ? "bg-cyan-500/15 border-cyan-500/50 text-cyan-300"
                          : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      Custom Override
                    </button>
                  </div>
                </div>

                {!editing.useGlobalRule && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="edit-refund-full"
                        className="block text-[11px] font-medium text-zinc-300 mb-1"
                      >
                        Full Refund Before (X mins)
                      </label>
                      <input
                        id="edit-refund-full"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={editing.refundFullMinutes}
                        onChange={(e) => {
                          const val = e.target.value.trim();
                          if (/^\d*$/.test(val)) {
                            setEditing((prev) =>
                              prev ? { ...prev, refundFullMinutes: val } : prev
                            );
                          }
                        }}
                        placeholder="15"
                        className="w-full h-9 rounded-lg bg-[#0c101a] border border-zinc-800 focus:border-cyan-500/60 px-3 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="edit-refund-half"
                        className="block text-[11px] font-medium text-zinc-300 mb-1"
                      >
                        Half Refund Before (Y mins)
                      </label>
                      <input
                        id="edit-refund-half"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={editing.refundHalfMinutes}
                        onChange={(e) => {
                          const val = e.target.value.trim();
                          if (/^\d*$/.test(val)) {
                            setEditing((prev) =>
                              prev ? { ...prev, refundHalfMinutes: val } : prev
                            );
                          }
                        }}
                        placeholder="60"
                        className="w-full h-9 rounded-lg bg-[#0c101a] border border-zinc-800 focus:border-cyan-500/60 px-3 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>

              {(editing.status === "cancelled" || confirmingDelete) &&
                editing.registeredPlayers > 0 && (
                  <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-300">
                    {confirmingDelete
                      ? `Deleting this tournament will automatically issue Stripe refunds for paid players among the ${editing.registeredPlayers} enrolled player(s).`
                      : `Saving status as Cancelled will unenroll all ${editing.registeredPlayers} player(s) and automatically issue Stripe refunds for paid entries.`}
                  </div>
                )}

              <div className="pt-4 border-t border-zinc-800/80 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3">
                {/* Delete controls */}
                <div>
                  {!confirmingDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(true)}
                      disabled={savingEdit || deleting}
                      className="px-3.5 py-2 rounded-xl border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete Tournament</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleDelete()}
                        disabled={deleting}
                        className="px-3.5 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
                      >
                        {deleting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        <span>Confirm Delete</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingDelete(false)}
                        disabled={deleting}
                        className="px-3 py-2 rounded-xl border border-zinc-700 text-zinc-300 text-xs font-medium hover:bg-zinc-800 cursor-pointer"
                      >
                        Keep
                      </button>
                    </div>
                  )}
                </div>

                {/* Save / Cancel */}
                <div className="flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setEditing(null)}
                    disabled={savingEdit || deleting}
                    className="px-4 py-2 rounded-xl border border-zinc-700 bg-zinc-800/40 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit || deleting}
                    className="px-5 py-2 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 shadow-lg shadow-cyan-500/20 cursor-pointer disabled:opacity-60"
                  >
                    {savingEdit && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Save Changes</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </TournamentAdminLayout>
  );
};

export default ManageTournaments;
