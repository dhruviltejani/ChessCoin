import Stripe from "stripe";
import { TournamentServiceError } from "./tournamentService.js";

let cachedStripeEntry: { apiKey: string; client: Stripe } | null = null;

/**
 * Return true when STRIPE_SECRET_KEY is configured in the environment.
 */
export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim());
}

/**
 * Resolve the configured Stripe currency in lowercase (defaults to "inr").
 */
export function getStripeCurrency(): string {
  return (process.env.STRIPE_CURRENCY?.trim() || "inr").toLowerCase();
}

/**
 * Resolve the configured Stripe webhook signing secret.
 */
export function getStripeWebhookSecret(): string {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret || secret === "whsec_from_stripe_cli_or_dashboard") {
    throw new TournamentServiceError(
      503,
      "STRIPE_WEBHOOK_SECRET is not configured. Run Stripe CLI (`stripe listen`) and set STRIPE_WEBHOOK_SECRET."
    );
  }
  return secret;
}

/**
 * Return a cached Stripe SDK client initialized with STRIPE_SECRET_KEY.
 */
export function getStripeClient(): Stripe {
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
  if (!secretKey) {
    throw new TournamentServiceError(
      503,
      "Stripe payments are not configured on the server (missing STRIPE_SECRET_KEY)."
    );
  }

  if (!cachedStripeEntry || cachedStripeEntry.apiKey !== secretKey) {
    cachedStripeEntry = {
      apiKey: secretKey,
      client: new Stripe(secretKey),
    };
  }
  return cachedStripeEntry.client;
}

/**
 * Resolve a safe frontend origin for Stripe Checkout success/cancel redirects.
 */
export function resolveFrontendBaseUrl(originHeader?: string): string {
  const configuredOrigins = (process.env.FRONTEND_URL || "http://localhost:5173")
    .split(",")
    .map((url) => url.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  const fallbackOrigin = configuredOrigins[0] || "http://localhost:5173";
  if (!originHeader) {
    return fallbackOrigin;
  }

  const normalizedOrigin = originHeader.trim().replace(/\/+$/, "");
  const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(
    normalizedOrigin
  );
  const isPrivateLan =
    process.env.NODE_ENV !== "production" &&
    /^https?:\/\/(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})(:\d+)?$/.test(
      normalizedOrigin
    );

  if (isLocalhost || isPrivateLan || configuredOrigins.includes(normalizedOrigin)) {
    return normalizedOrigin;
  }
  return fallbackOrigin;
}

/**
 * Convert Stripe SDK errors into user-friendly TournamentServiceError instances when applicable.
 */
export function mapStripeError(error: unknown): TournamentServiceError | null {
  if (error instanceof TournamentServiceError) {
    return error;
  }

  if (error instanceof Stripe.errors.StripeError) {
    if (error.code === "amount_too_small") {
      return new TournamentServiceError(
        400,
        "Tournament entry fee is below Stripe's minimum chargeable amount."
      );
    }
    if (error.type === "StripeAuthenticationError") {
      return new TournamentServiceError(
        503,
        "Invalid Stripe API credentials configured on the server."
      );
    }
    if (error.type === "StripeInvalidRequestError") {
      return new TournamentServiceError(400, error.message || "Invalid Stripe payment request.");
    }
    return new TournamentServiceError(
      502,
      error.message || "Payment gateway temporarily unavailable. Please try again."
    );
  }

  return null;
}

export interface CreateCheckoutSessionParams {
  tournamentId: string;
  tournamentName: string;
  format: string;
  timeControl: string;
  entryFeeMajor: number;
  userId: string;
  userEmail?: string;
  returnBaseUrl: string;
}

/**
 * Create a Stripe Checkout Session for a paid tournament entry fee.
 */
export async function createTournamentCheckoutSession(
  params: CreateCheckoutSessionParams
): Promise<{
  session: Stripe.Checkout.Session;
  amountMinor: number;
  currency: string;
}> {
  const stripe = getStripeClient();
  const currency = getStripeCurrency();
  const amountMinor = Math.round(params.entryFeeMajor * 100);

  if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
    throw new TournamentServiceError(400, "Invalid tournament entry fee amount");
  }

  const metadata = {
    tournamentId: params.tournamentId,
    userId: params.userId,
  };

  try {
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      ...(params.userEmail ? { customer_email: params.userEmail } : {}),
      client_reference_id: params.userId,
      metadata,
      payment_intent_data: {
        metadata,
      },
      line_items: [
        {
          price_data: {
            currency,
            unit_amount: amountMinor,
            product_data: {
              name: `${params.tournamentName} — Entry Fee`,
              description: `ChessCoin ${params.format} (${params.timeControl}) tournament registration`,
            },
          },
          quantity: 1,
        },
      ],
      success_url: `${params.returnBaseUrl}/tournaments?payment=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${params.returnBaseUrl}/tournaments?payment=cancelled&tournament_id=${encodeURIComponent(params.tournamentId)}`,
    });

    if (!session.url) {
      throw new TournamentServiceError(
        502,
        "Stripe did not return a checkout URL. Please try again."
      );
    }

    return { session, amountMinor, currency };
  } catch (error) {
    throw mapStripeError(error) ?? error;
  }
}

/**
 * Retrieve a Stripe Checkout Session by ID.
 */
export async function retrieveStripeCheckoutSession(
  sessionId: string
): Promise<Stripe.Checkout.Session> {
  const stripe = getStripeClient();
  try {
    return await stripe.checkout.sessions.retrieve(sessionId);
  } catch (error) {
    throw mapStripeError(error) ?? error;
  }
}

/**
 * Expire an open Stripe Checkout Session when the user cancels out of checkout.
 */
export async function expireStripeCheckoutSession(sessionId: string): Promise<void> {
  const stripe = getStripeClient();
  try {
    const existing = await stripe.checkout.sessions.retrieve(sessionId);
    if (existing.status === "open") {
      await stripe.checkout.sessions.expire(sessionId);
    }
  } catch (error) {
    // Ignore already-expired or missing test sessions on cancel cleanup
    if (
      error instanceof Stripe.errors.StripeInvalidRequestError &&
      (error.code === "resource_missing" ||
        error.message.toLowerCase().includes("already expired") ||
        error.message.toLowerCase().includes("not open"))
    ) {
      return;
    }
    throw mapStripeError(error) ?? error;
  }
}

/**
 * Look up the Stripe Checkout Session ID associated with a PaymentIntent.
 */
export async function findCheckoutSessionIdByPaymentIntent(
  paymentIntentId: string
): Promise<string | null> {
  const stripe = getStripeClient();
  try {
    const sessions = await stripe.checkout.sessions.list({
      payment_intent: paymentIntentId,
      limit: 1,
    });
    return sessions.data[0]?.id ?? null;
  } catch {
    return null;
  }
}

/**
 * Issue a full or partial Stripe refund for a paid PaymentIntent using an idempotency key.
 * If Stripe reports the charge was already refunded, returns the existing refund record.
 */
export async function refundStripePaymentIntent(params: {
  paymentIntentId: string;
  idempotencyKey: string;
  amountMinor?: number;
  reason?: Stripe.RefundCreateParams.Reason;
  metadata?: Record<string, string>;
}): Promise<Stripe.Refund> {
  const stripe = getStripeClient();
  try {
    return await stripe.refunds.create(
      {
        payment_intent: params.paymentIntentId,
        ...(params.amountMinor !== undefined ? { amount: params.amountMinor } : {}),
        reason: params.reason ?? "requested_by_customer",
        ...(params.metadata ? { metadata: params.metadata } : {}),
      },
      { idempotencyKey: params.idempotencyKey }
    );
  } catch (error) {
    if (
      error instanceof Stripe.errors.StripeInvalidRequestError &&
      error.code === "charge_already_refunded"
    ) {
      const existingRefunds = await stripe.refunds.list({
        payment_intent: params.paymentIntentId,
        limit: 1,
      });
      if (existingRefunds.data[0]) {
        return existingRefunds.data[0];
      }
    }
    throw mapStripeError(error) ?? error;
  }
}

/**
 * Verify and construct a Stripe webhook event from the raw request Buffer.
 */
export function constructStripeWebhookEvent(
  rawBody: Buffer,
  signature: string
): Stripe.Event {
  const stripe = getStripeClient();
  const webhookSecret = getStripeWebhookSecret();
  return stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
}
