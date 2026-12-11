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
import Stripe from "stripe";
import { handleStripeWebhook } from "../controllers/stripeWebhookController.js";
import {
  createTournament,
  deleteTournament,
  evaluateRefundEligibility,
  getGlobalRefundRule,
  getTournamentById,
  getTournamentRefundPreview,
  listAdminTournaments,
  registerPlayerForTournament,
  TournamentServiceError,
  unregisterPlayerFromTournament,
  updateGlobalRefundRule,
  updateTournament,
  updateTournamentRefundRule,
  updateTournamentWithRefunds,
} from "./tournamentService.js";
import { fulfillCheckoutSession } from "./tournamentPaymentService.js";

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

    // Direct unpaid enrollment is blocked for paid tournaments (402 Payment Required)
    await assert.rejects(
      () => registerPlayerForTournament(created.id, testPlayerId),
      (err: unknown) => err instanceof TournamentServiceError && err.statusCode === 402
    );

    // Free tournament allows direct enrollment
    const freeTourney = await createTournament(
      {
        name: "Test Free Community Blitz",
        format: "Swiss System",
        timeControl: "3+2",
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
        entryFee: 0,
        maxPlayers: 16,
        status: "upcoming",
      },
      auth.user.id
    );
    createdTournamentIds.push(freeTourney.id);

    const enrolled = await registerPlayerForTournament(freeTourney.id, testPlayerId);
    assert.equal(enrolled.registeredPlayers, 1);

    // Prevent duplicate enrollment
    await assert.rejects(
      () => registerPlayerForTournament(freeTourney.id, testPlayerId),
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

      // 7. Create free tournament over HTTP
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
          entryFee: 0,
          prizePool: 9600,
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

      // Paid tournament rejects direct /register without Stripe payment (402)
      const createPaidRes = await fetch(`${baseUrl}/api/v1/admin/tournaments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminLoginJson.token}`,
        },
        body: JSON.stringify({
          name: "HTTP Route Paid Blitz",
          format: "Swiss System",
          timeControl: "5+0",
          startsAt: new Date(Date.now() + 7200_000).toISOString(),
          entryFee: 499,
          maxPlayers: 64,
        }),
      });
      assert.equal(createPaidRes.status, 201);
      const createdPaidJson = (await createPaidRes.json()) as {
        tournament: { id: string };
      };
      createdTournamentIds.push(createdPaidJson.tournament.id);

      const unpaidEnrollRes = await fetch(
        `${baseUrl}/api/v1/tournaments/${createdPaidJson.tournament.id}/register`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${playerToken}` },
        }
      );
      assert.equal(unpaidEnrollRes.status, 402);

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

  it("fulfills paid Stripe Checkout sessions idempotently and auto-refunds on withdrawal or full capacity", async () => {
    const auth = await authenticateTournamentAdmin("tejanidhruvil27@gmail.com", "Test@123");
    assert.equal(auth.ok, true);
    if (!auth.ok) return;

    const paidTourney = await createTournament(
      {
        name: "Stripe Paid Fulfillment Open",
        format: "Swiss System",
        timeControl: "5+0",
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
        entryFee: 499,
        maxPlayers: 2,
        status: "upcoming",
      },
      auth.user.id
    );
    createdTournamentIds.push(paidTourney.id);

    const mockSessionId = `cs_test_${Date.now()}`;
    const mockPaymentIntentId = `pi_test_${Date.now()}`;
    const mockSession = {
      id: mockSessionId,
      payment_status: "paid",
      payment_intent: mockPaymentIntentId,
      amount_total: 49900,
      currency: "inr",
      client_reference_id: testPlayerId,
      metadata: {
        tournamentId: paidTourney.id,
        userId: testPlayerId,
      },
    } as unknown as Stripe.Checkout.Session;

    const refundCalls: Array<{ paymentIntentId: string; idempotencyKey: string }> = [];
    const mockRefundFn = async (params: {
      paymentIntentId: string;
      idempotencyKey: string;
    }) => {
      refundCalls.push({
        paymentIntentId: params.paymentIntentId,
        idempotencyKey: params.idempotencyKey,
      });
      return { id: `re_test_${refundCalls.length}` } as Stripe.Refund;
    };

    // 1. First fulfillment enrolls the player and marks payment paid
    const first = await fulfillCheckoutSession(mockSession, { refundFn: mockRefundFn });
    assert.equal(first.outcome, "enrolled");
    assert.equal(first.tournament?.registeredPlayers, 1);
    assert.equal(first.tournament?.isRegistered, true);

    // 2. Replaying the same session is idempotent
    const replay = await fulfillCheckoutSession(mockSession, { refundFn: mockRefundFn });
    assert.equal(replay.outcome, "already_paid");
    assert.equal(replay.tournament?.registeredPlayers, 1);
    assert.equal(refundCalls.length, 0);

    // 3. A second distinct paid session for the same already-registered player auto-refunds
    const dupSession = {
      ...mockSession,
      id: `cs_test_dup_${Date.now()}`,
      payment_intent: `pi_test_dup_${Date.now()}`,
    } as unknown as Stripe.Checkout.Session;
    const dupResult = await fulfillCheckoutSession(dupSession, { refundFn: mockRefundFn });
    assert.equal(dupResult.outcome, "refunded_duplicate");
    assert.equal(refundCalls.length, 1);

    // 4. Withdrawing from an upcoming paid tournament triggers Stripe refund and frees the slot
    const withdrawResult = await unregisterPlayerFromTournament(paidTourney.id, testPlayerId, {
      refundFn: mockRefundFn,
    });
    assert.equal(withdrawResult.refunded, true);
    assert.equal(withdrawResult.refundId, "re_test_2");
    assert.equal(withdrawResult.tournament.registeredPlayers, 0);
    assert.equal(withdrawResult.tournament.isRegistered, false);
    assert.equal(refundCalls.length, 2);

    const paymentStatusRes = await pool.query<{ status: string; stripe_refund_id: string }>(
      `SELECT status, stripe_refund_id FROM tournament_payments WHERE stripe_session_id = $1`,
      [mockSessionId]
    );
    assert.equal(paymentStatusRes.rows[0]?.status, "refunded");
    assert.equal(paymentStatusRes.rows[0]?.stripe_refund_id, "re_test_2");
  });

  it("verifies raw-body Stripe webhook signatures and enrolls players on checkout.session.completed", async () => {
    const auth = await authenticateTournamentAdmin("tejanidhruvil27@gmail.com", "Test@123");
    assert.equal(auth.ok, true);
    if (!auth.ok) return;

    const webhookTourney = await createTournament(
      {
        name: "Stripe Webhook Integration Open",
        format: "Swiss System",
        timeControl: "3+2",
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
        entryFee: 499,
        maxPlayers: 16,
        status: "upcoming",
      },
      auth.user.id
    );
    createdTournamentIds.push(webhookTourney.id);

    const prevSecretKey = process.env.STRIPE_SECRET_KEY;
    const prevWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    const testWebhookSecret = "whsec_test_chesscoin_secret_12345";
    process.env.STRIPE_SECRET_KEY = prevSecretKey || "sk_test_dummy_for_unit_test";
    process.env.STRIPE_WEBHOOK_SECRET = testWebhookSecret;

    const app = express();
    app.post(
      "/api/v1/payments/stripe/webhook",
      express.raw({ type: "application/json" }),
      handleStripeWebhook
    );
    app.use(express.json());

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const sessionId = `cs_test_wh_${Date.now()}`;
      const paymentIntentId = `pi_test_wh_${Date.now()}`;
      const payload = JSON.stringify({
        id: `evt_test_${Date.now()}`,
        object: "event",
        type: "checkout.session.completed",
        data: {
          object: {
            id: sessionId,
            object: "checkout.session",
            payment_status: "paid",
            payment_intent: paymentIntentId,
            amount_total: 49900,
            currency: "inr",
            client_reference_id: testPlayerId,
            metadata: {
              tournamentId: webhookTourney.id,
              userId: testPlayerId,
            },
          },
        },
      });

      // 1. Invalid signature -> 400
      const invalidRes = await fetch(`${baseUrl}/api/v1/payments/stripe/webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "stripe-signature": "t=12345,v1=bad_signature",
        },
        body: payload,
      });
      assert.equal(invalidRes.status, 400);

      // 2. Valid Stripe-Signature -> 200 and player enrolled
      const validSig = Stripe.webhooks.generateTestHeaderString({
        payload,
        secret: testWebhookSecret,
      });
      const validRes = await fetch(`${baseUrl}/api/v1/payments/stripe/webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "stripe-signature": validSig,
        },
        body: payload,
      });
      assert.equal(validRes.status, 200);

      const updatedTourney = await getTournamentById(webhookTourney.id);
      assert.equal(updatedTourney.registeredPlayers, 1);

      const paymentRow = await pool.query<{ status: string; stripe_payment_intent_id: string }>(
        `SELECT status, stripe_payment_intent_id FROM tournament_payments WHERE stripe_session_id = $1`,
        [sessionId]
      );
      assert.equal(paymentRow.rows[0]?.status, "paid");
      assert.equal(paymentRow.rows[0]?.stripe_payment_intent_id, paymentIntentId);

      // 3. Valid payment_intent.payment_failed updates pending checkout row via metadata fallback
      const failedSessionId = `cs_test_fail_${Date.now()}`;
      const failedPiId = `pi_test_fail_${Date.now()}`;
      await pool.query(
        `INSERT INTO tournament_payments (tournament_id, user_id, stripe_session_id, amount_minor, currency, status)
         VALUES ($1, $2, $3, 49900, 'inr', 'pending')`,
        [webhookTourney.id, testPlayerId, failedSessionId]
      );
      const failPayload = JSON.stringify({
        id: `evt_test_fail_${Date.now()}`,
        object: "event",
        type: "payment_intent.payment_failed",
        data: {
          object: {
            id: failedPiId,
            object: "payment_intent",
            last_payment_error: { message: "Your card was declined." },
            metadata: {
              tournamentId: webhookTourney.id,
              userId: testPlayerId,
            },
          },
        },
      });
      const failSig = Stripe.webhooks.generateTestHeaderString({
        payload: failPayload,
        secret: testWebhookSecret,
      });
      const failRes = await fetch(`${baseUrl}/api/v1/payments/stripe/webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "stripe-signature": failSig,
        },
        body: failPayload,
      });
      assert.equal(failRes.status, 200);

      const failedRow = await pool.query<{
        status: string;
        stripe_payment_intent_id: string;
        failure_reason: string;
      }>(
        `SELECT status, stripe_payment_intent_id, failure_reason
         FROM tournament_payments WHERE stripe_session_id = $1`,
        [failedSessionId]
      );
      assert.equal(failedRow.rows[0]?.status, "failed");
      assert.equal(failedRow.rows[0]?.stripe_payment_intent_id, failedPiId);
      assert.equal(failedRow.rows[0]?.failure_reason, "Your card was declined.");
    } finally {
      if (prevSecretKey === undefined) delete process.env.STRIPE_SECRET_KEY;
      else process.env.STRIPE_SECRET_KEY = prevSecretKey;
      if (prevWebhookSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
      else process.env.STRIPE_WEBHOOK_SECRET = prevWebhookSecret;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("auto-refunds paid players when a tournament admin cancels or deletes a tournament", async () => {
    const auth = await authenticateTournamentAdmin("tejanidhruvil27@gmail.com", "Test@123");
    assert.equal(auth.ok, true);
    if (!auth.ok) return;

    const cancelTourney = await createTournament(
      {
        name: "Admin Cancel Refund Test Open",
        format: "Swiss System",
        timeControl: "5+0",
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
        entryFee: 599,
        maxPlayers: 16,
        status: "upcoming",
      },
      auth.user.id
    );
    createdTournamentIds.push(cancelTourney.id);

    const refundCalls: Array<{ paymentIntentId: string; idempotencyKey: string }> = [];
    const mockRefundFn = async (params: {
      paymentIntentId: string;
      idempotencyKey: string;
    }) => {
      refundCalls.push({
        paymentIntentId: params.paymentIntentId,
        idempotencyKey: params.idempotencyKey,
      });
      return { id: `re_admin_${refundCalls.length}` } as Stripe.Refund;
    };

    const cancelSessionId = `cs_test_admin_cancel_${Date.now()}`;
    const cancelPiId = `pi_test_admin_cancel_${Date.now()}`;
    await fulfillCheckoutSession(
      {
        id: cancelSessionId,
        payment_status: "paid",
        payment_intent: cancelPiId,
        amount_total: 59900,
        currency: "inr",
        client_reference_id: testPlayerId,
        metadata: {
          tournamentId: cancelTourney.id,
          userId: testPlayerId,
        },
      } as unknown as Stripe.Checkout.Session,
      { refundFn: mockRefundFn }
    );

    const cancelRes = await updateTournamentWithRefunds(
      cancelTourney.id,
      { status: "cancelled" },
      { refundFn: mockRefundFn }
    );
    assert.equal(cancelRes.refundedCount, 1);
    assert.equal(cancelRes.tournament.status, "cancelled");
    assert.equal(cancelRes.tournament.registeredPlayers, 0);
    assert.equal(refundCalls.length, 1);
    assert.equal(refundCalls[0]?.paymentIntentId, cancelPiId);

    const cancelledPayRow = await pool.query<{ status: string; stripe_refund_id: string }>(
      `SELECT status, stripe_refund_id FROM tournament_payments WHERE stripe_session_id = $1`,
      [cancelSessionId]
    );
    assert.equal(cancelledPayRow.rows[0]?.status, "refunded");
    assert.equal(cancelledPayRow.rows[0]?.stripe_refund_id, "re_admin_1");

    // Reopening a cancelled tournament is blocked so already-refunded entries aren't restored unpaid
    await assert.rejects(
      () => updateTournamentWithRefunds(cancelTourney.id, { status: "upcoming" }),
      (err: unknown) => err instanceof TournamentServiceError && err.statusCode === 400
    );

    // Deleting a paid tournament refunds enrolled players before deleting the tournament row
    const deleteTourney = await createTournament(
      {
        name: "Admin Delete Refund Test Open",
        format: "Swiss System",
        timeControl: "3+2",
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
        entryFee: 249,
        maxPlayers: 16,
        status: "upcoming",
      },
      auth.user.id
    );
    createdTournamentIds.push(deleteTourney.id);

    const deletePiId = `pi_test_admin_delete_${Date.now()}`;
    await fulfillCheckoutSession(
      {
        id: `cs_test_admin_delete_${Date.now()}`,
        payment_status: "paid",
        payment_intent: deletePiId,
        amount_total: 24900,
        currency: "inr",
        client_reference_id: testPlayerId,
        metadata: {
          tournamentId: deleteTourney.id,
          userId: testPlayerId,
        },
      } as unknown as Stripe.Checkout.Session,
      { refundFn: mockRefundFn }
    );

    const deleteRes = await deleteTournament(deleteTourney.id, { refundFn: mockRefundFn });
    assert.equal(deleteRes.refundedCount, 1);
    assert.equal(refundCalls.length, 2);
    assert.equal(refundCalls[1]?.paymentIntentId, deletePiId);

    await assert.rejects(
      () => getTournamentById(deleteTourney.id),
      (err: unknown) => err instanceof TournamentServiceError && err.statusCode === 404
    );
  });

  it("enforces tiered refund rules (full <= Xm, half X..Ym, none > Ym) using tournament_payments.paid_at", async () => {
    // 1. Pure window boundary evaluation checks
    const basePaidMs = 1_700_000_000_000;
    const tierFull = evaluateRefundEligibility({
      amountMinor: 50000,
      paidAtMs: basePaidMs,
      nowMs: basePaidMs + 10 * 60_000,
      fullRefundMinutes: 10,
      halfRefundMinutes: 30,
    });
    assert.equal(tierFull.tier, "full");
    assert.equal(tierFull.refundPercentage, 100);
    assert.equal(tierFull.refundAmountMinor, 50000);

    const tierHalf = evaluateRefundEligibility({
      amountMinor: 50000,
      paidAtMs: basePaidMs,
      nowMs: basePaidMs + 11 * 60_000,
      fullRefundMinutes: 10,
      halfRefundMinutes: 30,
    });
    assert.equal(tierHalf.tier, "half");
    assert.equal(tierHalf.refundPercentage, 50);
    assert.equal(tierHalf.refundAmountMinor, 25000);

    const tierNone = evaluateRefundEligibility({
      amountMinor: 50000,
      paidAtMs: basePaidMs,
      nowMs: basePaidMs + 31 * 60_000,
      fullRefundMinutes: 10,
      halfRefundMinutes: 30,
    });
    assert.equal(tierNone.tier, "none");
    assert.equal(tierNone.refundPercentage, 0);
    assert.equal(tierNone.refundAmountMinor, 0);

    // X = 0 disables full refund and transitions directly into half refund until Y
    const zeroFull = evaluateRefundEligibility({
      amountMinor: 50000,
      paidAtMs: basePaidMs,
      nowMs: basePaidMs + 5 * 60_000,
      fullRefundMinutes: 0,
      halfRefundMinutes: 30,
    });
    assert.equal(zeroFull.tier, "half");
    assert.equal(zeroFull.refundPercentage, 50);

    const auth = await authenticateTournamentAdmin("tejanidhruvil27@gmail.com", "Test@123");
    assert.equal(auth.ok, true);
    if (!auth.ok) return;

    const initialGlobalRule = await getGlobalRefundRule();

    // 2. HTTP endpoints for global & per-tournament Rule management + player preview
    const app = express();
    app.use(express.json());
    app.use("/api/v1/tournaments", publicTournamentRouter);
    app.use("/api/v1/admin/tournaments", adminTournamentRouter);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const playerToken = signAuthToken({
      userId: testPlayerId,
      handle: testHandle,
      email: testEmail,
      role: "player",
    });

    try {
      // Player cannot access admin rule endpoint (403)
      const playerRuleRes = await fetch(`${baseUrl}/api/v1/admin/tournaments/rules/global`, {
        headers: { Authorization: `Bearer ${playerToken}` },
      });
      assert.equal(playerRuleRes.status, 403);

      // Invalid global rule (half < full) returns 400
      const badRuleRes = await fetch(`${baseUrl}/api/v1/admin/tournaments/rules/global`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${auth.token}`,
        },
        body: JSON.stringify({ fullRefundMinutes: 45, halfRefundMinutes: 20 }),
      });
      assert.equal(badRuleRes.status, 400);

      // Admin updates global rule via HTTP
      const updateGlobalRes = await fetch(`${baseUrl}/api/v1/admin/tournaments/rules/global`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${auth.token}`,
        },
        body: JSON.stringify({ fullRefundMinutes: 12, halfRefundMinutes: 45 }),
      });
      assert.equal(updateGlobalRes.status, 200);
      const updateGlobalJson = (await updateGlobalRes.json()) as {
        rule: { fullRefundMinutes: number; halfRefundMinutes: number };
      };
      assert.equal(updateGlobalJson.rule.fullRefundMinutes, 12);
      assert.equal(updateGlobalJson.rule.halfRefundMinutes, 45);

      const ruleTourney = await createTournament(
        {
          name: "Tiered Refund Rules Cup",
          format: "Swiss System",
          timeControl: "5+0",
          startsAt: new Date(Date.now() + 86_400_000).toISOString(),
          entryFee: 500,
          maxPlayers: 16,
          status: "upcoming",
        },
        auth.user.id
      );
      createdTournamentIds.push(ruleTourney.id);
      assert.equal(ruleTourney.effectiveRefundRule.source, "global");
      assert.equal(ruleTourney.effectiveRefundRule.fullRefundMinutes, 12);
      assert.equal(ruleTourney.effectiveRefundRule.halfRefundMinutes, 45);

      // Customize per-tournament override: 10 mins full, 30 mins half
      const customRes = await fetch(
        `${baseUrl}/api/v1/admin/tournaments/${ruleTourney.id}/rule`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${auth.token}`,
          },
          body: JSON.stringify({
            useGlobal: false,
            fullRefundMinutes: 10,
            halfRefundMinutes: 30,
          }),
        }
      );
      assert.equal(customRes.status, 200);
      const customJson = (await customRes.json()) as {
        tournament: {
          effectiveRefundRule: {
            fullRefundMinutes: number;
            halfRefundMinutes: number;
            source: string;
          };
        };
      };
      assert.equal(customJson.tournament.effectiveRefundRule.source, "custom");
      assert.equal(customJson.tournament.effectiveRefundRule.fullRefundMinutes, 10);
      assert.equal(customJson.tournament.effectiveRefundRule.halfRefundMinutes, 30);

      const refundCalls: Array<{
        paymentIntentId: string;
        amountMinor?: number;
        idempotencyKey: string;
      }> = [];
      const mockRefundFn = async (params: {
        paymentIntentId: string;
        amountMinor?: number;
        idempotencyKey: string;
      }) => {
        refundCalls.push({
          paymentIntentId: params.paymentIntentId,
          amountMinor: params.amountMinor,
          idempotencyKey: params.idempotencyKey,
        });
        return { id: `re_tiered_${refundCalls.length}` } as Stripe.Refund;
      };

      // Tier 1: Paid 5 minutes ago (<= 10m) -> 100% Full Refund
      const s1 = `cs_tier1_${Date.now()}`;
      const pi1 = `pi_tier1_${Date.now()}`;
      await fulfillCheckoutSession(
        {
          id: s1,
          payment_status: "paid",
          payment_intent: pi1,
          amount_total: 50000,
          currency: "inr",
          client_reference_id: testPlayerId,
          metadata: { tournamentId: ruleTourney.id, userId: testPlayerId },
        } as unknown as Stripe.Checkout.Session,
        { refundFn: mockRefundFn }
      );
      await pool.query(
        `UPDATE tournament_payments
         SET paid_at = CURRENT_TIMESTAMP - INTERVAL '5 minutes'
         WHERE stripe_session_id = $1`,
        [s1]
      );

      const preview1Res = await fetch(
        `${baseUrl}/api/v1/tournaments/${ruleTourney.id}/refund-preview`,
        { headers: { Authorization: `Bearer ${playerToken}` } }
      );
      assert.equal(preview1Res.status, 200);
      const preview1Json = (await preview1Res.json()) as {
        preview: { tier: string; refundPercentage: number; refundAmountMinor: number };
      };
      assert.equal(preview1Json.preview.tier, "full");
      assert.equal(preview1Json.preview.refundPercentage, 100);
      assert.equal(preview1Json.preview.refundAmountMinor, 50000);

      const w1 = await unregisterPlayerFromTournament(ruleTourney.id, testPlayerId, {
        refundFn: mockRefundFn,
      });
      assert.equal(w1.refunded, true);
      assert.equal(w1.refundTier, "full");
      assert.equal(w1.refundPercentage, 100);
      assert.equal(w1.refundAmountMinor, 50000);
      assert.equal(refundCalls.length, 1);
      assert.equal(refundCalls[0]?.amountMinor, undefined);

      // Tier 2: Re-enter and paid 20 minutes ago (10m < 20m <= 30m) -> 50% Half Refund
      const s2 = `cs_tier2_${Date.now()}`;
      const pi2 = `pi_tier2_${Date.now()}`;
      await fulfillCheckoutSession(
        {
          id: s2,
          payment_status: "paid",
          payment_intent: pi2,
          amount_total: 50000,
          currency: "inr",
          client_reference_id: testPlayerId,
          metadata: { tournamentId: ruleTourney.id, userId: testPlayerId },
        } as unknown as Stripe.Checkout.Session,
        { refundFn: mockRefundFn }
      );
      await pool.query(
        `UPDATE tournament_payments
         SET paid_at = CURRENT_TIMESTAMP - INTERVAL '20 minutes'
         WHERE stripe_session_id = $1`,
        [s2]
      );

      const preview2 = await getTournamentRefundPreview(ruleTourney.id, testPlayerId);
      assert.equal(preview2.tier, "half");
      assert.equal(preview2.refundPercentage, 50);
      assert.equal(preview2.refundAmountMinor, 25000);

      const w2 = await unregisterPlayerFromTournament(ruleTourney.id, testPlayerId, {
        refundFn: mockRefundFn,
      });
      assert.equal(w2.refunded, true);
      assert.equal(w2.refundTier, "half");
      assert.equal(w2.refundPercentage, 50);
      assert.equal(w2.refundAmountMinor, 25000);
      assert.equal(refundCalls.length, 2);
      assert.equal(refundCalls[1]?.amountMinor, 25000);

      const p2Row = await pool.query<{
        status: string;
        refund_tier: string;
        refund_percentage: number;
        refund_amount_minor: number;
      }>(
        `SELECT status, refund_tier, refund_percentage, refund_amount_minor
         FROM tournament_payments WHERE stripe_session_id = $1`,
        [s2]
      );
      assert.equal(p2Row.rows[0]?.status, "refunded");
      assert.equal(p2Row.rows[0]?.refund_tier, "half");
      assert.equal(p2Row.rows[0]?.refund_percentage, 50);
      assert.equal(p2Row.rows[0]?.refund_amount_minor, 25000);

      // Tier 3: Re-enter and paid 45 minutes ago (> 30m) -> 0% No Refund (forfeited, seat freed)
      const s3 = `cs_tier3_${Date.now()}`;
      const pi3 = `pi_tier3_${Date.now()}`;
      await fulfillCheckoutSession(
        {
          id: s3,
          payment_status: "paid",
          payment_intent: pi3,
          amount_total: 50000,
          currency: "inr",
          client_reference_id: testPlayerId,
          metadata: { tournamentId: ruleTourney.id, userId: testPlayerId },
        } as unknown as Stripe.Checkout.Session,
        { refundFn: mockRefundFn }
      );
      await pool.query(
        `UPDATE tournament_payments
         SET paid_at = CURRENT_TIMESTAMP - INTERVAL '45 minutes'
         WHERE stripe_session_id = $1`,
        [s3]
      );

      const w3 = await unregisterPlayerFromTournament(ruleTourney.id, testPlayerId, {
        refundFn: mockRefundFn,
      });
      assert.equal(w3.refunded, false);
      assert.equal(w3.refundId, null);
      assert.equal(w3.refundTier, "none");
      assert.equal(w3.refundPercentage, 0);
      assert.equal(w3.refundAmountMinor, 0);
      assert.equal(w3.paymentForfeited, true);
      assert.equal(w3.tournament.registeredPlayers, 0);
      assert.equal(refundCalls.length, 2); // No new Stripe refund call!

      const p3Row = await pool.query<{
        status: string;
        refund_tier: string;
        refund_percentage: number;
        refund_amount_minor: number;
      }>(
        `SELECT status, refund_tier, refund_percentage, refund_amount_minor
         FROM tournament_payments WHERE stripe_session_id = $1`,
        [s3]
      );
      assert.equal(p3Row.rows[0]?.status, "forfeited");
      assert.equal(p3Row.rows[0]?.refund_tier, "none");
      assert.equal(p3Row.rows[0]?.refund_percentage, 0);
      assert.equal(p3Row.rows[0]?.refund_amount_minor, 0);

      // Player can re-enter after a forfeited withdrawal, and admin cancel only refunds the active paid entry
      const s4 = `cs_tier4_${Date.now()}`;
      const pi4 = `pi_tier4_${Date.now()}`;
      const reEnroll = await fulfillCheckoutSession(
        {
          id: s4,
          payment_status: "paid",
          payment_intent: pi4,
          amount_total: 50000,
          currency: "inr",
          client_reference_id: testPlayerId,
          metadata: { tournamentId: ruleTourney.id, userId: testPlayerId },
        } as unknown as Stripe.Checkout.Session,
        { refundFn: mockRefundFn }
      );
      assert.equal(reEnroll.outcome, "enrolled");

      const cancelResult = await updateTournamentWithRefunds(
        ruleTourney.id,
        { status: "cancelled" },
        { refundFn: mockRefundFn }
      );
      assert.equal(cancelResult.refundedCount, 1);
      assert.equal(refundCalls.length, 3);
      assert.equal(refundCalls[2]?.paymentIntentId, pi4);

      // Reset custom override helper check
      const resetTourney = await updateTournamentRefundRule(ruleTourney.id, {
        useGlobal: true,
      });
      assert.equal(resetTourney.effectiveRefundRule.source, "global");
    } finally {
      await updateGlobalRefundRule(
        {
          fullRefundMinutes: initialGlobalRule.fullRefundMinutes,
          halfRefundMinutes: initialGlobalRule.halfRefundMinutes,
        },
        auth.user.id
      );
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
