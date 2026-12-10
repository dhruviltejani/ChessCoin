import type { Request, Response } from "express";
import type Stripe from "stripe";
import { publishTournamentUpdate } from "../realtime/tournamentEvents.js";
import { constructStripeWebhookEvent } from "../services/stripeService.js";
import {
  fulfillCheckoutSession,
  markCheckoutSessionExpired,
  markCheckoutSessionFailed,
  markPaymentIntentFailed,
} from "../services/tournamentPaymentService.js";
import { TournamentServiceError } from "../services/tournamentService.js";

/**
 * Receive and verify Stripe webhook events (requires raw Buffer body before express.json()).
 */
export const handleStripeWebhook = async (
  req: Request,
  res: Response
): Promise<void> => {
  const signatureHeader = req.headers["stripe-signature"];
  if (!signatureHeader || typeof signatureHeader !== "string") {
    res.status(400).json({
      success: false,
      message: "Missing stripe-signature header",
    });
    return;
  }

  if (!Buffer.isBuffer(req.body)) {
    res.status(400).json({
      success: false,
      message: "Webhook handler requires raw request body Buffer",
    });
    return;
  }

  let event: Stripe.Event;
  try {
    event = constructStripeWebhookEvent(req.body, signatureHeader);
  } catch (err) {
    if (err instanceof TournamentServiceError) {
      res.status(err.statusCode).json({
        success: false,
        message: err.message,
      });
      return;
    }
    const msg = err instanceof Error ? err.message : "Invalid webhook signature";
    console.warn("[stripe-webhook] Signature verification failed:", msg);
    res.status(400).json({
      success: false,
      message: `Webhook Error: ${msg}`,
    });
    return;
  }

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object as Stripe.Checkout.Session;
        const result = await fulfillCheckoutSession(session);
        if (result.outcome === "enrolled" && result.tournament) {
          publishTournamentUpdate({
            action: "registered",
            tournamentId: result.tournament.id,
            registeredPlayers: result.tournament.registeredPlayers,
          });
        } else if (
          result.outcome === "refunded_full" ||
          result.outcome === "refunded_duplicate"
        ) {
          console.info(
            `[stripe-webhook] Auto-refunded session ${session.id} (${result.outcome})`,
            result.refundId ?? ""
          );
        }
        break;
      }

      case "checkout.session.expired": {
        const session = event.data.object as Stripe.Checkout.Session;
        await markCheckoutSessionExpired(session.id);
        break;
      }

      case "checkout.session.async_payment_failed": {
        const session = event.data.object as Stripe.Checkout.Session;
        await markCheckoutSessionFailed(session.id, "Async payment failed");
        break;
      }

      case "payment_intent.payment_failed": {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        await markPaymentIntentFailed(
          paymentIntent.id,
          paymentIntent.last_payment_error?.message,
          {
            tournamentId: paymentIntent.metadata?.tournamentId,
            userId: paymentIntent.metadata?.userId,
          }
        );
        break;
      }

      default:
        break;
    }

    res.status(200).json({ received: true });
  } catch (err) {
    console.error(`[stripe-webhook] Failed handling ${event.type}:`, err);
    res.status(500).json({
      success: false,
      message: "Webhook processing failed",
    });
  }
};
