import React, { useState } from "react";
import { AlertCircle, Check, Loader2, X } from "lucide-react";
import { CHESS_PIECES, getChessPiece, type ChessPieceId } from "@/components/chessPieces";
import PlayerHandleInput from "@/components/PlayerHandleInput";
import useHandleAvailability from "@/hooks/useHandleAvailability";
import { updateMyProfileApi } from "@/lib/profileApi";
import type { StoredUser } from "@/lib/auth";

interface EditProfileModalProps {
  isOpen: boolean;
  initialDisplayName: string;
  initialHandle: string;
  initialAvatarPiece: ChessPieceId;
  onClose: () => void;
  onUpdated: (payload: { token: string; user: StoredUser; message: string }) => void;
}

export const EditProfileModal: React.FC<EditProfileModalProps> = ({
  isOpen,
  initialDisplayName,
  initialHandle,
  initialAvatarPiece,
  onClose,
  onUpdated,
}) => {
  const cleanInitialHandle = initialHandle.replace(/^@/, "");
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const [avatarPiece, setAvatarPiece] = useState<ChessPieceId>(initialAvatarPiece);
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const {
    handle,
    handleStatus,
    handleErrors,
    setHandleStatus,
    onHandleChange,
    onHandleBlur,
  } = useHandleAvailability(cleanInitialHandle, cleanInitialHandle);

  if (!isOpen) return null;

  const selectedPiece = getChessPiece(avatarPiece);
  const SelectedPieceIcon = selectedPiece.icon;

  const validateDisplayName = (value: string): string | null => {
    const trimmed = value.trim();
    if (!trimmed) return "Display name is required";
    if (trimmed.length < 2) return "Display name must be at least 2 characters";
    if (trimmed.length > 20) return "Display name cannot exceed 20 characters";
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setApiError(null);

    const dnErr = validateDisplayName(displayName);
    setDisplayNameError(dnErr);

    const hErrs = onHandleBlur(true);
    if (dnErr || (hErrs && hErrs.length > 0)) {
      return;
    }

    if (handleStatus === "checking" || handleStatus === "unavailable") {
      return;
    }

    setSubmitting(true);
    try {
      const result = await updateMyProfileApi({
        displayName: displayName.trim(),
        handle: handle.trim().replace(/^@/, ""),
        avatarPiece,
      });
      onUpdated(result);
    } catch (err) {
      const typed = err as Error & { field?: string };
      if (typed.field === "handle") {
        setHandleStatus("unavailable");
      }
      setApiError(typed.message || "Failed to update profile");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-profile-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-[#0c101a] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800/80">
          <div>
            <h2 id="edit-profile-title" className="text-base font-bold text-white">
              Edit Public Profile
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Update how your name, handle, and signature piece appear across ChessCoin.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/70 transition cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {apiError && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-300">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{apiError}</span>
            </div>
          )}

          {/* Live Identity Preview */}
          <div className="flex items-center gap-3.5 rounded-xl border border-cyan-500/25 bg-[#101624] p-3.5">
            <div className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#182230] border border-cyan-400/35 text-xl font-extrabold text-[#2ec4d6]">
              {(displayName.trim() || "P").charAt(0).toUpperCase()}
              <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#0c101a] border border-cyan-400/40 text-cyan-300">
                <SelectedPieceIcon className="h-3 w-3" />
              </span>
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-white">
                {displayName.trim() || "Player Name"}
              </p>
              <p className="truncate text-xs text-zinc-400">
                @{handle.trim().replace(/^@/, "") || "handle"} • {selectedPiece.name}
              </p>
            </div>
          </div>

          {/* Display Name */}
          <div>
            <label
              htmlFor="edit-display-name"
              className="mb-1 block text-xs font-medium tracking-wide text-zinc-300"
            >
              Display Name
            </label>
            <input
              id="edit-display-name"
              type="text"
              value={displayName}
              onChange={(e) => {
                setDisplayName(e.target.value);
                if (displayNameError) {
                  setDisplayNameError(validateDisplayName(e.target.value));
                }
              }}
              onBlur={() => setDisplayNameError(validateDisplayName(displayName))}
              maxLength={24}
              placeholder="Your display name"
              className={`h-10 w-full rounded-lg border bg-zinc-950 px-3 text-sm text-zinc-200 outline-none transition placeholder:text-zinc-600 ${
                displayNameError
                  ? "border-rose-500/70 focus:border-rose-400"
                  : "border-zinc-800 focus:border-cyan-400/50 focus:ring-1 focus:ring-cyan-400/20"
              }`}
            />
            {displayNameError && (
              <p className="mt-1 flex items-center gap-1 text-[11px] text-rose-400">
                <AlertCircle className="h-3 w-3 shrink-0" />
                <span>{displayNameError}</span>
              </p>
            )}
          </div>

          {/* Handle */}
          <PlayerHandleInput
            id="edit-player-handle"
            value={handle}
            onChange={onHandleChange}
            onBlur={onHandleBlur}
            handleStatus={handleStatus}
            errors={handleErrors}
            placeholder="dhruvil"
          />

          {/* Signature Piece */}
          <div>
            <span className="mb-1.5 block text-xs font-medium tracking-wide text-zinc-300">
              Signature Chess Piece
            </span>
            <div className="grid grid-cols-3 gap-2">
              {CHESS_PIECES.map((piece) => {
                const isSelected = avatarPiece === piece.id;
                const Icon = piece.icon;
                return (
                  <button
                    key={piece.id}
                    type="button"
                    onClick={() => setAvatarPiece(piece.id)}
                    className={`relative flex flex-col items-center justify-center rounded-xl py-2.5 px-2 transition cursor-pointer ${
                      isSelected
                        ? "border border-cyan-400 bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-400/35"
                        : "border border-zinc-800/80 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                    }`}
                  >
                    {isSelected && (
                      <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-cyan-400 text-zinc-950">
                        <Check className="h-2.5 w-2.5 stroke-[3]" />
                      </span>
                    )}
                    <Icon className="h-5 w-5" />
                    <span className="mt-1 text-xs font-semibold">{piece.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-zinc-800/80">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-xl border border-zinc-700/80 bg-zinc-800/40 hover:bg-zinc-800 text-xs font-semibold text-zinc-300 hover:text-white transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                submitting ||
                handleStatus === "checking" ||
                handleStatus === "unavailable"
              }
              className="px-4 py-2 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 shadow-md shadow-cyan-500/20 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{submitting ? "Saving..." : "Save Changes"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default EditProfileModal;
