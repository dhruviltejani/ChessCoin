import { Request, Response, NextFunction } from "express";
import { verifyAuthToken, type AuthTokenPayload } from "../services/tokenService.js";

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
