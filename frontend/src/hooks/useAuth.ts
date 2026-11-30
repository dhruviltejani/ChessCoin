import { useContext } from "react";
import { AuthContext, type AuthContextValue } from "../context/authContext";

export interface CurrentPlayerProfile {
  userId: string;
  displayName: string;
  handle: string;
  cleanHandle: string;
  avatarUrl?: string;
  user: {
    name: string;
    handle: string;
    avatarUrl?: string;
  };
}

/**
 * Access the current authenticated ChessCoin player and session actions.
 */
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside an AuthProvider");
  }
  return ctx;
}

/**
 * Resolve the signed-in player's display details from AuthContext (with location state fallback).
 */
export function useCurrentPlayer(locationState?: unknown): {
  player: CurrentPlayerProfile;
  token: string | null;
  isAuthenticated: boolean;
} {
  const { user, token, isAuthenticated } = useAuth();
  const state = (locationState ?? null) as {
    user?: { id?: string; displayName?: string; handle?: string; avatarUrl?: string };
    displayName?: string;
    registeredHandle?: string;
  } | null;

  const displayName =
    user?.displayName || state?.user?.displayName || state?.displayName || "Player";
  const rawHandle =
    user?.handle || state?.user?.handle || state?.registeredHandle || "player";
  const cleanHandle = rawHandle.replace(/^@/, "");
  const handle = `@${cleanHandle}`;
  const avatarUrl = user?.avatarUrl || state?.user?.avatarUrl;

  return {
    player: {
      userId: user?.id || state?.user?.id || "",
      displayName,
      handle,
      cleanHandle,
      avatarUrl,
      user: {
        name: displayName,
        handle,
        avatarUrl,
      },
    },
    token,
    isAuthenticated,
  };
}
