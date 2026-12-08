import bcrypt from "bcryptjs";
import { query } from "../config/db.js";
import { signAuthToken } from "./tokenService.js";

export const TOURNAMENT_ADMIN_EMAIL = (
  process.env.TOURNAMENT_ADMIN_EMAIL?.trim() || "tejanidhruvil27@gmail.com"
).toLowerCase();

export interface DbTournamentAdminRow {
  id: string;
  display_name: string;
  handle: string;
  email: string;
  password_hash: string;
  created_at?: Date | string;
}

export interface SerializedTournamentAdmin {
  id: string;
  displayName: string;
  handle: string;
  email: string;
  role: "tournament_admin";
  createdAt?: Date | string;
}

export function isReservedTournamentAdminEmail(email: string): boolean {
  return email.trim().toLowerCase() === TOURNAMENT_ADMIN_EMAIL;
}

export function serializeTournamentAdmin(
  admin: Omit<DbTournamentAdminRow, "password_hash">
): SerializedTournamentAdmin {
  return {
    id: admin.id,
    displayName: admin.display_name,
    handle: admin.handle,
    email: admin.email,
    role: "tournament_admin",
    ...(admin.created_at ? { createdAt: admin.created_at } : {}),
  };
}

/**
 * Look up a Tournament Admin record by email (case-insensitive).
 */
export async function findTournamentAdminByEmail(
  email: string
): Promise<DbTournamentAdminRow | null> {
  const res = await query(
    `SELECT id, display_name, handle, email, password_hash, created_at
     FROM tournament_admins
     WHERE LOWER(email) = LOWER($1)
     LIMIT 1`,
    [email.trim()]
  );
  return (res.rows[0] as DbTournamentAdminRow | undefined) ?? null;
}

/**
 * Look up a Tournament Admin record by ID and email for JWT verification.
 */
export async function getTournamentAdminById(
  id: string,
  email?: string
): Promise<SerializedTournamentAdmin | null> {
  const res = email
    ? await query(
        `SELECT id, display_name, handle, email, created_at
         FROM tournament_admins
         WHERE id = $1 AND LOWER(email) = LOWER($2)
         LIMIT 1`,
        [id, email.trim()]
      )
    : await query(
        `SELECT id, display_name, handle, email, created_at
         FROM tournament_admins
         WHERE id = $1
         LIMIT 1`,
        [id]
      );

  const row = res.rows[0] as Omit<DbTournamentAdminRow, "password_hash"> | undefined;
  return row ? serializeTournamentAdmin(row) : null;
}

/**
 * Verify Tournament Admin email and password against PostgreSQL `tournament_admins`
 * and return a signed `tournament_admin` JWT session on success.
 */
export async function authenticateTournamentAdmin(
  email: string,
  password: string
): Promise<
  | { ok: true; token: string; user: SerializedTournamentAdmin }
  | { ok: false; reason: "not_found" | "invalid_password" }
> {
  const admin = await findTournamentAdminByEmail(email);
  if (!admin) {
    return { ok: false, reason: "not_found" };
  }

  const valid = await bcrypt.compare(password, admin.password_hash);
  if (!valid) {
    return { ok: false, reason: "invalid_password" };
  }

  const user = serializeTournamentAdmin(admin);
  const token = signAuthToken({
    userId: admin.id,
    handle: admin.handle,
    email: admin.email,
    role: "tournament_admin",
  });

  return { ok: true, token, user };
}
