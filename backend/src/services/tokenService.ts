import jwt, { type SignOptions } from "jsonwebtoken";
import crypto from "crypto";

export type AuthRole = "player" | "tournament_admin";

export interface AuthTokenPayload {
  userId: string;
  handle: string;
  email: string;
  role?: AuthRole;
}

interface RawJwtClaims extends jwt.JwtPayload {
  sub: string;
  handle: string;
  email: string;
  role?: string;
}

let cachedDevSecret: string | null = null;

function getJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured) {
    return configured;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET environment variable must be set in production");
  }

  if (!cachedDevSecret) {
    // Deterministic per-process fallback for local dev so restarts only invalidate dev tokens if no JWT_SECRET is set
    const seed = process.env.DATABASE_URL || "chesscoin-local-dev-secret-seed";
    cachedDevSecret = crypto.createHash("sha256").update(seed).digest("hex");
    console.warn(
      "[auth] JWT_SECRET is not set; using derived development fallback secret. Set JWT_SECRET in backend/.env."
    );
  }

  return cachedDevSecret;
}

/**
 * Sign an authentication JWT for a verified ChessCoin user.
 */
export function signAuthToken(payload: AuthTokenPayload): string {
  const expiresIn = (process.env.JWT_EXPIRES_IN?.trim() || "7d") as SignOptions["expiresIn"];
  const role: AuthRole = payload.role === "tournament_admin" ? "tournament_admin" : "player";
  return jwt.sign(
    {
      handle: payload.handle,
      email: payload.email,
      role,
    },
    getJwtSecret(),
    {
      subject: payload.userId,
      expiresIn,
      issuer: "chesscoin-api",
    }
  );
}

/**
 * Verify and decode a ChessCoin authentication JWT.
 */
export function verifyAuthToken(token: string): AuthTokenPayload {
  const decoded = jwt.verify(token, getJwtSecret(), {
    issuer: "chesscoin-api",
  }) as RawJwtClaims;

  if (!decoded || typeof decoded.sub !== "string" || !decoded.sub) {
    throw new Error("Invalid token subject");
  }

  return {
    userId: decoded.sub,
    handle: typeof decoded.handle === "string" ? decoded.handle : "",
    email: typeof decoded.email === "string" ? decoded.email : "",
    role: decoded.role === "tournament_admin" ? "tournament_admin" : "player",
  };
}
