import { createContext } from "react";
import type { StoredUser } from "../lib/auth";

export interface AuthContextValue {
  user: StoredUser | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  loginWithSession: (token: string, user: StoredUser) => void;
  logout: () => void;
  refreshUser: () => Promise<StoredUser | null>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
