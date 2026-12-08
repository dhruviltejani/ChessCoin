import { Request, Response, NextFunction } from "express";
import { verifyAuthToken, type AuthTokenPayload } from "../services/tokenService.js";
import {
  getTournamentAdminById,
  isReservedTournamentAdminEmail,
} from "../services/tournamentAdminService.js";

export interface AuthenticatedRequest extends Request {
  auth?: AuthTokenPayload;
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== "string") {
    return null;
  }

  const [scheme, token] = authHeader.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token?.trim()) {
    return null;
  }

  return token.trim();
}

/**
 * Reject requests without a valid Bearer JWT and attach req.auth.
 */
export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      success: false,
      message: "Authentication required. Please sign in again.",
    });
    return;
  }

  try {
    req.auth = verifyAuthToken(token);
    next();
  } catch {
    res.status(401).json({
      success: false,
      message: "Session expired or invalid. Please sign in again.",
    });
  }
}

/**
 * Attach req.auth if a valid Bearer JWT is provided, otherwise proceed unauthenticated.
 */
export function optionalAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (token) {
    try {
      req.auth = verifyAuthToken(token);
    } catch {
      // Ignore invalid optional tokens so public endpoints remain accessible
    }
  }
  next();
}

/**
 * Reject requests that do not carry a valid Tournament Admin JWT backed by `tournament_admins`.
 */
export async function requireTournamentAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      success: false,
      message: "Tournament Admin authentication required. Please sign in.",
    });
    return;
  }

  let decoded: AuthTokenPayload;
  try {
    decoded = verifyAuthToken(token);
  } catch {
    res.status(401).json({
      success: false,
      message: "Session expired or invalid. Please sign in again.",
    });
    return;
  }

  if (decoded.role !== "tournament_admin" || !isReservedTournamentAdminEmail(decoded.email)) {
    res.status(403).json({
      success: false,
      message: "Access denied. Tournament Admin credentials are required.",
    });
    return;
  }

  try {
    const admin = await getTournamentAdminById(decoded.userId, decoded.email);
    if (!admin) {
      res.status(403).json({
        success: false,
        message: "Access denied. Tournament Admin account not authorized.",
      });
      return;
    }
    req.auth = decoded;
    next();
  } catch (err) {
    console.error("Error verifying tournament admin authorization:", err);
    res.status(500).json({
      success: false,
      message: "Failed to verify Tournament Admin authorization.",
    });
  }
}
