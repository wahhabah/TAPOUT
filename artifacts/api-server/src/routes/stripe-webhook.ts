import type { Request, Response } from "express";
import Stripe from "stripe";
import { adminSupabase } from "../lib/supabase";
import {
  StripeTestSetupError,
  stripeTestClient,
  stripeWebhookSecret,
} from "../lib/stripe-checkout";

export async function handleStripeWebhook(req: Request, res: Response): Promise<void> {
  const signature = req.header("stripe-signature");
  if (!signature || !Buffer.isBuffer(req.body)) {
    res.status(400).json({ error: "Invalid Stripe webhook request." });
    return;
  }

  let event: Stripe.Event;
  try {
    const stripe = stripeTestClient();
    event = stripe.webhooks.constructEvent(req.body, signature, stripeWebhookSecret());
  } catch (error) {
    if (error instanceof StripeTestSetupError) {
      res.status(503).json({ error: error.message });
      return;
    }
    req.log.warn({ errorName: error instanceof Error ? error.name : "unknown" }, "Rejected Stripe webhook signature");
    res.status(400).json({ error: "Stripe webhook signature verification failed." });
    return;
  }

  if (
    event.type !== "checkout.session.completed" &&
    event.type !== "checkout.session.async_payment_succeeded"
  ) {
    res.json({ received: true });
    return;
  }

  const session = event.data.object as Stripe.Checkout.Session;
  if (session.mode !== "payment" || session.payment_status !== "paid") {
    res.json({ received: true });
    return;
  }

  const orderId = session.metadata?.tapout_order_id;
  const paymentIntentId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id;
  if (!orderId || !paymentIntentId || !session.amount_total || !session.currency) {
    req.log.warn({ eventId: event.id }, "Stripe paid session lacked order metadata");
    res.json({ received: true });
    return;
  }

  const { data: confirmed, error } = await adminSupabase.rpc(
    "confirm_tapout_stripe_payment",
    {
      p_order_id: orderId,
      p_checkout_session_id: session.id,
      p_payment_intent_id: paymentIntentId,
      p_amount_minor: session.amount_total,
      p_currency: session.currency,
    },
  );
  if (error) {
    req.log.error({ errorCode: error.code, eventId: event.id }, "Stripe payment confirmation failed");
    res.status(error.code === "P0001" ? 400 : 500).json({
      error: "Stripe payment could not be recorded.",
    });
    return;
  }
  if (!confirmed) {
    req.log.warn({ eventId: event.id, orderId }, "Stripe session did not match a pending TAPOUT order");
  }
  res.json({ received: true });
}
