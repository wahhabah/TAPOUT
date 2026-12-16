import { createHash, randomBytes } from "node:crypto";
import Stripe from "stripe";
import { adminSupabase } from "./supabase";

export class StripeTestSetupError extends Error {
  readonly name = "StripeTestSetupError";
}

function stripeTestKey(): string {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  const publishableKey = process.env.STRIPE_PUBLISHABLE_KEY;

  if (!secretKey?.startsWith("sk_test_")) {
    throw new StripeTestSetupError(
      "Add a Stripe test secret key (sk_test_...) to Replit Secrets.",
    );
  }
  if (publishableKey && !publishableKey.startsWith("pk_test_")) {
    throw new StripeTestSetupError(
      "Use a Stripe test publishable key (pk_test_...) in Replit Secrets.",
    );
  }
  return secretKey;
}

export function stripeWebhookSecret(): string {
  stripeTestKey();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret?.startsWith("whsec_")) {
    throw new StripeTestSetupError(
      "Create the Stripe test webhook and add its signing secret as STRIPE_WEBHOOK_SECRET.",
    );
  }
  return secret;
}

export function stripeTestClient(): Stripe {
  return new Stripe(stripeTestKey());
}

function previewOrigin(): string {
  const configuredDomain =
    process.env.REPLIT_DEV_DOMAIN ??
    process.env.REPLIT_DOMAINS?.split(",").map((part) => part.trim()).find(Boolean);

  if (!configuredDomain) {
    throw new StripeTestSetupError(
      "The Replit preview domain is unavailable, so Stripe cannot build a safe return URL.",
    );
  }

  const candidate = /^https?:\/\//i.test(configuredDomain)
    ? configuredDomain
    : `https://${configuredDomain}`;
  const url = new URL(candidate);
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/") {
    throw new StripeTestSetupError("The configured Replit preview domain is invalid.");
  }
  return url.origin;
}

export function createGuestAccessToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashGuestAccessToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export async function guestOrderForToken(orderId: string, token: string) {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const { data, error } = await adminSupabase
    .from("orders")
    .select("*")
    .eq("id", orderId)
    .eq("guest_access_token_hash", hashGuestAccessToken(token))
    .gt("guest_access_token_expires_at", new Date().toISOString())
    .maybeSingle();
  if (error) throw error;
  return data;
}

function kwdToFils(value: number | string): number {
  const kwd = Number(value);
  if (!Number.isFinite(kwd) || kwd < 0) {
    throw new Error("Order contains an invalid KWD price.");
  }
  const fils = Math.round(kwd * 1000);
  if (!Number.isSafeInteger(fils) || Math.abs(kwd * 1000 - fils) > 0.000001) {
    throw new Error("Order price cannot be represented in KWD fils.");
  }
  return fils;
}

export async function createCheckoutSessionForOrder(
  orderId: string,
  customerEmail?: string | null,
): Promise<string> {
  const stripe = stripeTestClient();
  stripeWebhookSecret();

  const { data: order, error: orderError } = await adminSupabase
    .from("orders")
    .select("id, currency, total_amount, payment_status, stripe_checkout_session_id")
    .eq("id", orderId)
    .maybeSingle();
  if (orderError) throw orderError;
  if (!order) throw new Error("Order not found.");
  if (order.payment_status === "paid") {
    throw new Error("This order is already paid.");
  }
  if (!["pending", "failed"].includes(order.payment_status)) {
    throw new Error("This order cannot accept another payment.");
  }
  if (order.currency !== "KWD") {
    throw new Error("TAPOUT test checkout currently supports KWD orders only.");
  }

  if (order.stripe_checkout_session_id) {
    let previous: Stripe.Checkout.Session;
    try {
      previous = await stripe.checkout.sessions.retrieve(order.stripe_checkout_session_id);
    } catch {
      throw new Error("The previous checkout could not be checked. Refresh the receipt before retrying.");
    }
    if (previous.status === "open" && previous.url) return previous.url;
    if (previous.status === "complete") {
      throw new Error("Stripe is confirming the previous payment. Refresh the receipt in a moment.");
    }
  }

  const { data: items, error: itemsError } = await adminSupabase
    .from("order_items")
    .select("product_name, unit_price, quantity, size, color")
    .eq("order_id", orderId)
    .order("created_at");
  if (itemsError) throw itemsError;
  if (!items?.length || items.length > 100) {
    throw new Error("This order does not have a valid set of items for checkout.");
  }

  const lineItems = items.map((item) => {
    const unitAmount = kwdToFils(item.unit_price);
    const selection = [item.size, item.color].filter(Boolean).join(" · ");
    const name = selection ? `${item.product_name} — ${selection}` : item.product_name;
    return {
      quantity: item.quantity,
      price_data: {
        currency: "kwd",
        unit_amount: unitAmount,
        product_data: { name: name.slice(0, 250) },
      },
    } satisfies Stripe.Checkout.SessionCreateParams.LineItem;
  });

  const expectedAmount = kwdToFils(order.total_amount);
  const lineTotal = lineItems.reduce(
    (sum, item) => sum + (item.price_data?.unit_amount ?? 0) * (item.quantity ?? 0),
    0,
  );
  if (expectedAmount <= 0 || lineTotal !== expectedAmount) {
    throw new Error("Order totals do not match its saved items. Rebuild the basket before paying.");
  }

  const origin = previewOrigin();
  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      allowed_payment_method_types: ["card"],
      line_items: lineItems,
      ...(customerEmail ? { customer_email: customerEmail } : {}),
      client_reference_id: order.id,
      metadata: { tapout_order_id: order.id },
      payment_intent_data: { metadata: { tapout_order_id: order.id } },
      success_url: `${origin}/purchases/${encodeURIComponent(order.id)}?checkout=success`,
      cancel_url: `${origin}/purchases/${encodeURIComponent(order.id)}?checkout=cancelled`,
    },
    {
      idempotencyKey: `tapout-checkout-${order.id}-${order.stripe_checkout_session_id ?? "initial"}`,
    },
  );

  if (!session.url) {
    throw new Error("Stripe did not return a checkout page. Retry from the order receipt.");
  }

  const { data: savedOrder, error: saveError } = await adminSupabase
    .from("orders")
    .update({ stripe_checkout_session_id: session.id, updated_at: new Date().toISOString() })
    .eq("id", order.id)
    .neq("payment_status", "paid")
    .select("id")
    .maybeSingle();
  if (saveError || !savedOrder) {
    await stripe.checkout.sessions.expire(session.id).catch(() => undefined);
    if (saveError) throw saveError;
    throw new Error("The order changed before checkout could start. Refresh the receipt.");
  }

  return session.url;
}
