import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "http";
import express, { type Request, type Response } from "express";
import { pool } from "../config/db.js";
import { runMigrations } from "../migrations/runner.js";
import { requireTournamentAdmin, type AuthenticatedRequest } from "../middleware/authMiddleware.js";
import authRoutes from "../routes/authRoutes.js";
import { adminTournamentRouter, publicTournamentRouter } from "../routes/tournamentRoutes.js";
import { deriveTimeClass } from "../schemas/tournamentSchema.js";
import { signAuthToken, verifyAuthToken } from "./tokenService.js";
import {
  authenticateTournamentAdmin,
  isReservedTournamentAdminEmail,
  TOURNAMENT_ADMIN_EMAIL,
} from "./tournamentAdminService.js";
import {
  createTournament,
  deleteTournament,
  getTournamentById,
  listAdminTournaments,
  registerPlayerForTournament,
  TournamentServiceError,
  updateTournament,
} from "./tournamentService.js";

function createMockRes() {
  const res: { statusCode: number; body: unknown; status: (c: number) => typeof res; json: (b: unknown) => typeof res } = {
    statusCode: 200,
    body: null,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe("Tournament Admin authentication, authorization, and CRUD", () => {
  let testPlayerId = "";
  const createdTournamentIds: string[] = [];
  const testHandle = `tourney_pl_${Date.now().toString().slice(-6)}`;
  const testEmail = `${testHandle}@chesscoin.test`;

  before(async () => {
    await runMigrations();
    const userRes = await pool.query<{ id: string }>(
      `INSERT INTO users (display_name, handle, email, password_hash, avatar_piece, auth_provider)
       VALUES ($1, $2, $3, 'not_for_login', 'knight', 'local')
       RETURNING id`,
      ["Tourney Player", testHandle, testEmail]
    );
    testPlayerId = userRes.rows[0].id;
  });

  after(async () => {
    for (const tid of createdTournamentIds) {
      await pool.query("DELETE FROM tournaments WHERE id = $1", [tid]).catch(() => undefined);
    }
    if (testPlayerId) {
      await pool.query("DELETE FROM users WHERE id = $1", [testPlayerId]).catch(() => undefined);
    }
    await pool.end();
  });

  it("authenticates only the designated Tournament Admin credential", async () => {
    assert.equal(isReservedTournamentAdminEmail("TejaniDhruvil27@gmail.com"), true);
    assert.equal(isReservedTournamentAdminEmail(testEmail), false);

    const wrongPass = await authenticateTournamentAdmin(TOURNAMENT_ADMIN_EMAIL, "Wrong@123");
    assert.equal(wrongPass.ok, false);
    if (!wrongPass.ok) {
      assert.equal(wrongPass.reason, "invalid_password");
    }

    const wrongEmail = await authenticateTournamentAdmin(testEmail, "Test@123");
    assert.equal(wrongEmail.ok, false);
    if (!wrongEmail.ok) {
      assert.equal(wrongEmail.reason, "not_found");
    }

    const validAuth = await authenticateTournamentAdmin("tejanidhruvil27@gmail.com", "Test@123");
    assert.equal(validAuth.ok, true);
    if (validAuth.ok) {
      assert.equal(validAuth.user.role, "tournament_admin");
      assert.equal(validAuth.user.email, "tejanidhruvil27@gmail.com");
      const decoded = verifyAuthToken(validAuth.token);
      assert.equal(decoded.role, "tournament_admin");
      assert.equal(decoded.email, "tejanidhruvil27@gmail.com");
    }
  });

  it("enforces requireTournamentAdmin middleware strictly", async () => {
    // 1. No token -> 401
    const resNoAuth = createMockRes();
    let nextCalled = false;
    await requireTournamentAdmin(
      { headers: {} } as Request,
      resNoAuth as unknown as Response,
      () => {
        nextCalled = true;
      }
    );
    assert.equal(nextCalled, false);
    assert.equal(resNoAuth.statusCode, 401);

    // 2. Player JWT -> 403
    const playerToken = signAuthToken({
      userId: testPlayerId,
      handle: testHandle,
      email: testEmail,
      role: "player",
    });
    const resPlayer = createMockRes();
    await requireTournamentAdmin(
      { headers: { authorization: `Bearer ${playerToken}` } } as Request,
      resPlayer as unknown as Response,
      () => {
        nextCalled = true;
      }
    );
    assert.equal(nextCalled, false);
    assert.equal(resPlayer.statusCode, 403);

    // 3. Valid Tournament Admin JWT -> passes
    const validAuth = await authenticateTournamentAdmin("tejanidhruvil27@gmail.com", "Test@123");
    assert.equal(validAuth.ok, true);
    if (validAuth.ok) {
      const reqAdmin = {
        headers: { authorization: `Bearer ${validAuth.token}` },
      } as AuthenticatedRequest;
      const resAdmin = createMockRes();
      await requireTournamentAdmin(reqAdmin, resAdmin as unknown as Response, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, true);
      assert.equal(reqAdmin.auth?.role, "tournament_admin");
    }
  });

  it("classifies time controls accurately", () => {
    assert.equal(deriveTimeClass("1+0"), "bullet");
    assert.equal(deriveTimeClass("3+2"), "blitz");
    assert.equal(deriveTimeClass("5+0"), "blitz");
    assert.equal(deriveTimeClass("10+5"), "rapid");
    assert.equal(deriveTimeClass("30+15"), "classical");
  });

  it("supports list, create, update, player enrollment, and delete", async () => {
    const initialList = await listAdminTournaments();
    assert.ok(Array.isArray(initialList));

    const auth = await authenticateTournamentAdmin("tejanidhruvil27@gmail.com", "Test@123");
    assert.equal(auth.ok, true);
    if (!auth.ok) return;

    const created = await createTournament(
      {
        name: "Test Grandmaster Arena",
        format: "Swiss System",
        timeControl: "3+2",
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
        entryFee: 250,
        maxPlayers: 128,
        status: "upcoming",
      },
      auth.user.id
    );
    createdTournamentIds.push(created.id);

    assert.equal(created.name, "Test Grandmaster Arena");
    assert.equal(created.timeClass, "blitz");
    assert.equal(created.prizePool, 32000);
    assert.equal(created.registeredPlayers, 0);

    // Enroll a player
    const enrolled = await registerPlayerForTournament(created.id, testPlayerId);
    assert.equal(enrolled.registeredPlayers, 1);

    // Prevent duplicate enrollment
    await assert.rejects(
      () => registerPlayerForTournament(created.id, testPlayerId),
      (err: unknown) => err instanceof TournamentServiceError && err.statusCode === 409
    );

    // Update tournament
    const updated = await updateTournament(created.id, {
      name: "Test Grandmaster Arena Updated",
      timeControl: "10+5",
      prizePool: 50000,
      status: "live",
    });
    assert.equal(updated.name, "Test Grandmaster Arena Updated");
    assert.equal(updated.timeClass, "rapid");
    assert.equal(updated.prizePool, 50000);
    assert.equal(updated.status, "live");

    // Delete tournament
    await deleteTournament(created.id);
    await assert.rejects(
      () => getTournamentById(created.id),
      (err: unknown) => err instanceof TournamentServiceError && err.statusCode === 404
    );
  });

  it("verifies Express HTTP routes for admin login, role gating, and tournament CRUD", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/auth", authRoutes);
    app.use("/api/v1/tournaments", publicTournamentRouter);
    app.use("/api/v1/admin/tournaments", adminTournamentRouter);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // 1. Unauthenticated admin access -> 401
      const unauthRes = await fetch(`${baseUrl}/api/v1/admin/tournaments`);
      assert.equal(unauthRes.status, 401);

      // 2. Player JWT on admin endpoint -> 403
      const playerToken = signAuthToken({
        userId: testPlayerId,
        handle: testHandle,
        email: testEmail,
        role: "player",
      });
      const playerRes = await fetch(`${baseUrl}/api/v1/admin/tournaments`, {
        headers: { Authorization: `Bearer ${playerToken}` },
      });
      assert.equal(playerRes.status, 403);

      // 3. Admin login via unified /api/auth/login with wrong password -> 401
      const wrongPassLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: "tejanidhruvil27@gmail.com",
          password: "WrongPassword",
        }),
      });
      assert.equal(wrongPassLogin.status, 401);

      // 4. Valid admin login via unified /api/auth/login -> 200 + role tournament_admin
      const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: "tejanidhruvil27@gmail.com",
          password: "Test@123",
        }),
      });
      assert.equal(adminLoginRes.status, 200);
      const adminLoginJson = (await adminLoginRes.json()) as {
        success: boolean;
        token: string;
        user: { email: string; role: string; handle: string };
      };
      assert.equal(adminLoginJson.success, true);
      assert.equal(adminLoginJson.user.role, "tournament_admin");
      assert.equal(adminLoginJson.user.email, "tejanidhruvil27@gmail.com");

      // 6. /api/auth/me resolves tournament_admin profile
      const meRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${adminLoginJson.token}` },
      });
      assert.equal(meRes.status, 200);
      const meJson = (await meRes.json()) as { user: { role: string } };
      assert.equal(meJson.user.role, "tournament_admin");

      // 7. Create tournament over HTTP
      const createRes = await fetch(`${baseUrl}/api/v1/admin/tournaments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminLoginJson.token}`,
        },
        body: JSON.stringify({
          name: "HTTP Route Test Blitz",
          format: "Swiss System",
          timeControl: "5+0",
          startsAt: new Date(Date.now() + 7200_000).toISOString(),
          entryFee: 150,
          maxPlayers: 64,
        }),
      });
      assert.equal(createRes.status, 201);
      const createdJson = (await createRes.json()) as {
        tournament: { id: string; prizePool: number; timeClass: string };
      };
      createdTournamentIds.push(createdJson.tournament.id);
      assert.equal(createdJson.tournament.prizePool, 9600);
      assert.equal(createdJson.tournament.timeClass, "blitz");

      // 8. Public /api/v1/tournaments shows created tournament and supports register + withdraw
      const publicBefore = await fetch(`${baseUrl}/api/v1/tournaments`, {
        headers: { Authorization: `Bearer ${playerToken}` },
      });
      assert.equal(publicBefore.status, 200);
      const publicBeforeJson = (await publicBefore.json()) as {
        tournaments: Array<{ id: string; isRegistered?: boolean; registeredPlayers: number }>;
      };
      const targetBefore = publicBeforeJson.tournaments.find(
        (t) => t.id === createdJson.tournament.id
      );
      assert.ok(targetBefore);
      assert.equal(targetBefore.isRegistered, false);

      const enrollRes = await fetch(
        `${baseUrl}/api/v1/tournaments/${createdJson.tournament.id}/register`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${playerToken}` },
        }
      );
      assert.equal(enrollRes.status, 200);
      const enrollJson = (await enrollRes.json()) as {
        tournament: { registeredPlayers: number; isRegistered: boolean };
      };
      assert.equal(enrollJson.tournament.registeredPlayers, 1);
      assert.equal(enrollJson.tournament.isRegistered, true);

      const withdrawRes = await fetch(
        `${baseUrl}/api/v1/tournaments/${createdJson.tournament.id}/register`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${playerToken}` },
        }
      );
      assert.equal(withdrawRes.status, 200);
      const withdrawJson = (await withdrawRes.json()) as {
        tournament: { registeredPlayers: number; isRegistered: boolean };
      };
      assert.equal(withdrawJson.tournament.registeredPlayers, 0);
      assert.equal(withdrawJson.tournament.isRegistered, false);

      // 9. Update & Delete tournament over HTTP
      const updateRes = await fetch(
        `${baseUrl}/api/v1/admin/tournaments/${createdJson.tournament.id}`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${adminLoginJson.token}`,
          },
          body: JSON.stringify({ prizePool: 20000 }),
        }
      );
      assert.equal(updateRes.status, 200);
      const updateJson = (await updateRes.json()) as {
        tournament: { prizePool: number };
      };
      assert.equal(updateJson.tournament.prizePool, 20000);

      const deleteRes = await fetch(
        `${baseUrl}/api/v1/admin/tournaments/${createdJson.tournament.id}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${adminLoginJson.token}` },
        }
      );
      assert.equal(deleteRes.status, 200);

      // 10. Prevent signup / google oauth from hijacking admin email
      const signupReserved = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: "Attacker",
          handle: "attacker_99",
          email: "tejanidhruvil27@gmail.com",
          password: "Password@123",
          avatarPiece: "queen",
        }),
      });
      assert.equal(signupReserved.status, 403);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
