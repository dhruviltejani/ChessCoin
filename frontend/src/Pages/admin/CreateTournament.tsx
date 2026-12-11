import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ChevronDown, Loader2, Scale, Upload } from "lucide-react";
import TournamentAdminLayout from "../../components/Sidebar/TournamentAdminLayout";
import { queryKeys } from "../../lib/queryClient";
import {
  applyTournamentChangeToCaches,
  broadcastTournamentChange,
  invalidateTournamentCaches,
  TOURNAMENT_QUERY_OPTIONS,
} from "../../lib/tournamentCache";
import {
  createAdminTournament,
  deriveClientTimeClass,
  fetchAdminTournaments,
  fetchGlobalRefundRule,
  formatInr,
  formatTimeClassLabel,
  TOURNAMENT_FORMATS,
  TOURNAMENT_TIME_CONTROLS,
  type TournamentFormat,
} from "../../lib/tournamentsApi";

export const CreateTournament: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [name, setName] = useState("");
  const [format, setFormat] = useState<TournamentFormat>("Swiss System");
  const [timeControl, setTimeControl] = useState<string>("3+2");
  const [startDate, setStartDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [entryFee, setEntryFee] = useState("");
  const [maxPlayers, setMaxPlayers] = useState("");
  const [useGlobalRule, setUseGlobalRule] = useState(true);
  const [draftFullMins, setDraftFullMins] = useState<string | null>(null);
  const [draftHalfMins, setDraftHalfMins] = useState<string | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const globalRuleQuery = useQuery({
    queryKey: queryKeys.globalRefundRule(),
    queryFn: fetchGlobalRefundRule,
    ...TOURNAMENT_QUERY_OPTIONS,
  });
  const globalRule = globalRuleQuery.data;

  const customFullMins = draftFullMins ?? String(globalRule?.fullRefundMinutes ?? 15);
  const customHalfMins = draftHalfMins ?? String(globalRule?.halfRefundMinutes ?? 60);

  const timeClassLabel = useMemo(
    () => formatTimeClassLabel(deriveClientTimeClass(timeControl)),
    [timeControl]
  );

  const estimatedPool = useMemo(() => {
    const feeNum = Number(entryFee);
    const capNum = Number(maxPlayers);
    if (
      entryFee.trim() !== "" &&
      maxPlayers.trim() !== "" &&
      Number.isFinite(feeNum) &&
      Number.isFinite(capNum) &&
      feeNum >= 0 &&
      capNum >= 2
    ) {
      return Math.round(feeNum) * Math.round(capNum);
    }
    return null;
  }, [entryFee, maxPlayers]);

  const createTournamentMutation = useMutation({
    mutationFn: createAdminTournament,
    onMutate: async () => {
      setErrorMsg(null);
      await queryClient.cancelQueries({ queryKey: queryKeys.adminTournaments() });
    },
    onSuccess: ({ tournament, message }) => {
      applyTournamentChangeToCaches(
        queryClient,
        { action: "created", tournamentId: tournament.id, tournament },
        { initializeAdminIfMissing: true, preserveIsRegistered: false }
      );
      broadcastTournamentChange({
        action: "created",
        tournamentId: tournament.id,
        tournament,
      });
      invalidateTournamentCaches(queryClient, { admin: true, public: true });
      navigate("/admin/tournaments/manage", {
        state: { flashMessage: message },
      });
    },
    onError: (err) => {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to publish tournament."
      );
    },
  });

  useEffect(() => {
    void queryClient.prefetchQuery({
      queryKey: queryKeys.adminTournaments(),
      queryFn: fetchAdminTournaments,
      staleTime: 0,
    });
  }, [queryClient]);

  const isSubmitting = createTournamentMutation.isPending;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg(null);

    const trimmedName = name.trim();
    if (trimmedName.length < 3) {
      setErrorMsg("Tournament Name must be at least 3 characters.");
      return;
    }

    if (!startDate || !startTime) {
      setErrorMsg("Please select both a Start Date and Start Time.");
      return;
    }

    const combinedDate = new Date(`${startDate}T${startTime}`);
    if (Number.isNaN(combinedDate.valueOf())) {
      setErrorMsg("Please enter a valid Start Date and Start Time.");
      return;
    }

    const parsedFee = entryFee.trim() === "" ? 0 : Number(entryFee);
    if (!Number.isInteger(parsedFee) || parsedFee < 0) {
      setErrorMsg("Entry Fee (₹) must be a non-negative whole number.");
      return;
    }

    const parsedMaxPlayers = Number(maxPlayers);
    if (!Number.isInteger(parsedMaxPlayers) || parsedMaxPlayers < 2 || parsedMaxPlayers > 10000) {
      setErrorMsg("Max Player Capacity must be a whole number between 2 and 10,000.");
      return;
    }

    let refundFullMinutes: number | undefined;
    let refundHalfMinutes: number | undefined;
    if (!useGlobalRule) {
      if (customFullMins.trim() === "" || customHalfMins.trim() === "") {
        setErrorMsg("Please enter both Custom Full Refund (X mins) and Half Refund (Y mins).");
        return;
      }
      const parsedFull = Number(customFullMins);
      const parsedHalf = Number(customHalfMins);
      if (!Number.isInteger(parsedFull) || parsedFull < 0 || parsedFull > 525600) {
        setErrorMsg("Custom Full Refund Window (X mins) must be a whole number >= 0.");
        return;
      }
      if (!Number.isInteger(parsedHalf) || parsedHalf < 0 || parsedHalf > 525600) {
        setErrorMsg("Custom Half Refund Deadline (Y mins) must be a whole number >= 0.");
        return;
      }
      if (parsedHalf < parsedFull) {
        setErrorMsg("Half Refund Deadline (Y mins) must be greater than or equal to Full Refund Window (X mins).");
        return;
      }
      refundFullMinutes = parsedFull;
      refundHalfMinutes = parsedHalf;
    }

    await createTournamentMutation
      .mutateAsync({
        name: trimmedName,
        format,
        timeControl,
        startsAt: combinedDate.toISOString(),
        entryFee: parsedFee,
        maxPlayers: parsedMaxPlayers,
        ...(refundFullMinutes !== undefined && refundHalfMinutes !== undefined
          ? { refundFullMinutes, refundHalfMinutes }
          : {}),
      })
      .catch(() => undefined);
  };

  return (
    <TournamentAdminLayout>
      <div className="max-w-4xl mx-auto space-y-7">
        {/* Top Header */}
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/25 text-[11px] font-semibold text-cyan-400">
            <span className="h-1.5 w-1.5 rounded-full bg-cyan-400" />
            Tournament Admin
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
            Create Tournament
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400">
            Configure and publish a new competitive ChessCoin tournament.
          </p>
        </div>

        {/* Form Card */}
        <section className="rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 p-5 sm:p-8 shadow-2xl">
          {errorMsg && (
            <div className="mb-5 flex items-center gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs sm:text-sm text-rose-400">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Tournament Name */}
            <div>
              <label
                htmlFor="tournament-name"
                className="block text-xs font-medium text-zinc-300 mb-2"
              >
                Tournament Name
              </label>
              <input
                id="tournament-name"
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setErrorMsg(null);
                }}
                placeholder="Weekend Grandmaster Blitz V"
                maxLength={120}
                className="w-full h-11 rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/20 px-4 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none transition"
              />
            </div>

            {/* Format & Time Control */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label
                  htmlFor="tournament-format"
                  className="block text-xs font-medium text-zinc-300 mb-2"
                >
                  Format
                </label>
                <div className="relative">
                  <select
                    id="tournament-format"
                    value={format}
                    onChange={(e) => setFormat(e.target.value as TournamentFormat)}
                    className="w-full h-11 appearance-none rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/20 px-4 pr-10 text-sm text-zinc-100 outline-none transition cursor-pointer"
                  >
                    {TOURNAMENT_FORMATS.map((fmt) => (
                      <option key={fmt} value={fmt} className="bg-[#0c101a] text-zinc-100">
                        {fmt}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                </div>
              </div>

              <div>
                <label
                  htmlFor="tournament-time-control"
                  className="block text-xs font-medium text-zinc-300 mb-2"
                >
                  Time Control
                </label>
                <div className="relative">
                  <select
                    id="tournament-time-control"
                    value={timeControl}
                    onChange={(e) => setTimeControl(e.target.value)}
                    className="w-full h-11 appearance-none rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/20 px-4 pr-10 text-sm text-zinc-100 outline-none transition cursor-pointer"
                  >
                    {TOURNAMENT_TIME_CONTROLS.map((tc) => (
                      <option key={tc} value={tc} className="bg-[#0c101a] text-zinc-100">
                        {tc}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                </div>
              </div>
            </div>

            {/* Start Date & Start Time */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label
                  htmlFor="tournament-start-date"
                  className="block text-xs font-medium text-zinc-300 mb-2"
                >
                  Start Date
                </label>
                <input
                  id="tournament-start-date"
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setErrorMsg(null);
                  }}
                  className="w-full h-11 rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/20 px-4 text-sm text-zinc-100 outline-none transition"
                />
              </div>

              <div>
                <label
                  htmlFor="tournament-start-time"
                  className="block text-xs font-medium text-zinc-300 mb-2"
                >
                  Start Time
                </label>
                <input
                  id="tournament-start-time"
                  type="time"
                  value={startTime}
                  onChange={(e) => {
                    setStartTime(e.target.value);
                    setErrorMsg(null);
                  }}
                  className="w-full h-11 rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/20 px-4 text-sm text-zinc-100 outline-none transition"
                />
              </div>
            </div>

            {/* Entry Fee & Max Player Capacity */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label
                  htmlFor="tournament-entry-fee"
                  className="block text-xs font-medium text-zinc-300 mb-2"
                >
                  Entry Fee (₹)
                </label>
                <input
                  id="tournament-entry-fee"
                  type="number"
                  min={0}
                  step={1}
                  value={entryFee}
                  onChange={(e) => {
                    setEntryFee(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder="250"
                  className="w-full h-11 rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/20 px-4 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none transition"
                />
              </div>

              <div>
                <label
                  htmlFor="tournament-max-players"
                  className="block text-xs font-medium text-zinc-300 mb-2"
                >
                  Max Player Capacity
                </label>
                <input
                  id="tournament-max-players"
                  type="number"
                  min={2}
                  max={10000}
                  step={1}
                  value={maxPlayers}
                  onChange={(e) => {
                    setMaxPlayers(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder="128"
                  className="w-full h-11 rounded-xl bg-[#080b11] border border-zinc-800 focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/20 px-4 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none transition"
                />
              </div>
            </div>

            {/* Refund Rule Selection */}
            <div className="rounded-xl bg-[#080b11] border border-zinc-800/90 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Scale className="h-4 w-4 text-cyan-400" />
                  <span className="text-xs font-semibold text-zinc-200">
                    Withdrawal Refund Rule
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setUseGlobalRule(true);
                      setErrorMsg(null);
                    }}
                    className={`px-3 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                      useGlobalRule
                        ? "bg-cyan-500/15 border-cyan-500/50 text-cyan-300"
                        : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    Global ({globalRule?.fullRefundMinutes ?? 15}m /{" "}
                    {globalRule?.halfRefundMinutes ?? 60}m)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUseGlobalRule(false);
                      setErrorMsg(null);
                    }}
                    className={`px-3 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                      !useGlobalRule
                        ? "bg-cyan-500/15 border-cyan-500/50 text-cyan-300"
                        : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    Custom Rule
                  </button>
                </div>
              </div>

              {useGlobalRule ? (
                <p className="text-[11px] text-zinc-400">
                  Uses the global policy from the <strong className="text-zinc-300">Rule</strong> tab: 100% refund &le;{" "}
                  {globalRule?.fullRefundMinutes ?? 15} mins, 50% refund up to{" "}
                  {globalRule?.halfRefundMinutes ?? 60} mins, 0% afterwards.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div>
                    <label
                      htmlFor="create-full-refund-mins"
                      className="block text-[11px] font-medium text-zinc-300 mb-1.5"
                    >
                      Full Refund Before (X mins)
                    </label>
                    <input
                      id="create-full-refund-mins"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={customFullMins}
                      onChange={(e) => {
                        const val = e.target.value.trim();
                        if (/^\d*$/.test(val)) {
                          setDraftFullMins(val);
                          setErrorMsg(null);
                        }
                      }}
                      placeholder="15"
                      className="w-full h-10 rounded-xl bg-[#0c101a] border border-zinc-800 focus:border-cyan-500/60 px-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="create-half-refund-mins"
                      className="block text-[11px] font-medium text-zinc-300 mb-1.5"
                    >
                      Half Refund Before (Y mins)
                    </label>
                    <input
                      id="create-half-refund-mins"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={customHalfMins}
                      onChange={(e) => {
                        const val = e.target.value.trim();
                        if (/^\d*$/.test(val)) {
                          setDraftHalfMins(val);
                          setErrorMsg(null);
                        }
                      }}
                      placeholder="60"
                      className="w-full h-10 rounded-xl bg-[#0c101a] border border-zinc-800 focus:border-cyan-500/60 px-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Footer Action Bar */}
            <div className="pt-5 border-t border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="text-xs text-zinc-400">
                <span>
                  Category:{" "}
                  <strong className="text-cyan-400 font-semibold">
                    {timeControl} {timeClassLabel}
                  </strong>
                </span>
                {estimatedPool !== null && (
                  <>
                    <span className="mx-2 text-zinc-600">•</span>
                    <span>
                      Estimated Prize Pool:{" "}
                      <strong className="text-amber-400 font-semibold">
                        {formatInr(estimatedPool)}
                      </strong>
                    </span>
                  </>
                )}
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="px-5 py-2.5 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 font-bold text-sm inline-flex items-center justify-center gap-2 shadow-lg shadow-cyan-500/20 active:scale-[0.98] transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Publishing...</span>
                  </>
                ) : (
                  <>
                    <Upload className="h-4 w-4 stroke-[2.2]" />
                    <span>Publish Tournament</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </section>
      </div>
    </TournamentAdminLayout>
  );
};

export default CreateTournament;
