import { randomUUID } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { Router, type IRouter } from "express";
import {
  CheckoutBody, CheckoutGuestBody, CheckoutGuestResponse, CheckoutResponse,
  CreateCheckoutSessionParams, CreateCheckoutSessionResponse,
  CreateExitVerificationParams, CreateExitVerificationResponse,
  CreateGuestCheckoutSessionHeader, CreateGuestCheckoutSessionParams,
  CreateGuestCheckoutSessionBody, CreateGuestCheckoutSessionResponse,
  GetGuestOrderHeader, GetGuestOrderParams,
  GetGuestOrderResponse, GetOrderParams, GetOrderResponse,
  GetLatestExitVerificationResponse, ListOrdersResponse,
} from "@workspace/api-zod";
import { requireAuth } from "../middlewares/requireAuth";
import { adminSupabase, type SupabaseDatabaseClient } from "../lib/supabase";
import {
  createCheckoutSessionForOrder,
  createGuestAccessToken,
  guestOrderForToken,
  hashGuestAccessToken,
  StripeTestSetupError,
} from "../lib/stripe-checkout";

const router: IRouter = Router();
const protectedRouter: IRouter = Router();
protectedRouter.use(requireAuth);
const guestCheckoutRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Please wait before starting another guest checkout." },
});
type Client = SupabaseDatabaseClient;
const clientFor = (res: import("express").Response) => res.locals.supabase as Client;
const userFor = (res: import("express").Response) => res.locals.userId as string;

function orderStatus(status: string): "received" | "preparing" | "ready" | "completed" {
  if (status === "processing" || status === "preparing") return "preparing";
  if (status === "shipped" || status === "ready") return "ready";
  if (status === "delivered" || status === "completed") return "completed";
  return "received";
}
function paymentStatus(status: string): "pending" | "paid" {
  return status === "paid" ? "paid" : "pending";
}
function publicStore(store: any) {
  return {
    id: store.id, name: store.name, category: store.category,
    description: store.description, imageUrl: store.image_url,
    logoText: store.logo_text, status: store.status, location: store.location,
    rating: store.rating, productCount: store.product_count,
  };
}

function checkoutMessage(error: unknown): string {
  if (error instanceof StripeTestSetupError) return error.message;
  const details = error as { statusCode?: unknown; type?: unknown };
  if (
    details.type === "StripeAuthenticationError" ||
    details.statusCode === 401
  ) {
    return "Stripe rejected the test secret key. Replace STRIPE_SECRET_KEY with a current test secret key from the same Stripe account.";
  }
  return "Your order is saved, but Stripe test checkout could not start. Retry from the receipt.";
}

function checkoutStatus(error: unknown): number {
  const details = error as { statusCode?: unknown; type?: unknown };
  return error instanceof StripeTestSetupError ||
    details.type === "StripeAuthenticationError" ||
    details.statusCode === 401
    ? 503
    : 409;
}

function reportCheckoutError(req: import("express").Request, error: unknown): void {
  const details = error as {
    code?: unknown;
    statusCode?: unknown;
    type?: unknown;
    raw?: { code?: unknown; type?: unknown };
  };
  const safeCode = (value: unknown): string | undefined =>
    typeof value === "string" && /^[A-Za-z0-9_.-]{1,80}$/.test(value)
      ? value
      : undefined;
  req.log.warn(
    {
      errorName: error instanceof Error ? error.name : "unknown",
      stripeErrorType: safeCode(details.type ?? details.raw?.type),
      stripeErrorCode: safeCode(details.code ?? details.raw?.code),
      stripeStatusCode:
        typeof details.statusCode === "number" ? details.statusCode : undefined,
    },
    "Stripe test checkout could not start",
  );
}

async function orderPayload(client: Client, order: any) {
  if (!order?.store_id) return null;
  const [{ data: store, error: storeError }, { data: session, error: sessionError }, { data: items, error: itemsError }] = await Promise.all([
    client.from("stores").select("*").eq("id", order.store_id).maybeSingle(),
    order.session_id ? client.from("shopping_sessions").select("session_number").eq("id", order.session_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    client.from("order_items").select("*").eq("order_id", order.id).order("created_at"),
  ]);
  if (storeError) throw storeError;
  if (sessionError) throw sessionError;
  if (itemsError) throw itemsError;
  if (!store) return null;
  return {
    id: order.id,
    orderNumber: order.order_number ?? order.id,
    store: publicStore(store),
    sessionId: order.session_id,
    sessionNumber: session?.session_number ?? null,
    items: (items ?? []).map((item: any) => ({
      id: item.id,
      name: item.product_name,
      imageUrl: item.image_url,
      unit: item.unit,
      size: item.size,
      color: item.color,
      price: Number(item.unit_price),
      quantity: item.quantity,
      lineTotal: Number(item.line_total),
      verifiedAt: item.verified_at,
    })),
    subtotal: Number(order.subtotal),
    total: Number(order.total_amount),
    status: orderStatus(order.status),
    paymentStatus: paymentStatus(order.payment_status),
    createdAt: order.created_at,
    paymentEmail: order.payment_email ?? null,
  };
}

protectedRouter.get("/orders", async (_req, res): Promise<void> => {
  const client = clientFor(res);
  const { data: orders, error } = await client.from("orders").select("*").eq("user_id", userFor(res)).not("store_id", "is", null).order("created_at", { ascending: false });
  if (error) throw error;
  const payloads = await Promise.all((orders ?? []).map((order: any) => orderPayload(client, order)));
  res.json(ListOrdersResponse.parse(payloads.filter(Boolean)));
});

protectedRouter.post("/orders", async (req, res): Promise<void> => {
  const client = clientFor(res);
  const body = CheckoutBody.safeParse(req.body ?? {});
  if (!body.success) {
    res.status(400).json({ error: "Enter a valid email address for the payment link." });
    return;
  }
  const user = res.locals.user as { email?: string; is_anonymous?: boolean } | undefined;
  const paymentEmail = (user?.is_anonymous ? body.data.paymentEmail : user?.email)?.trim();
  if (!paymentEmail) {
    res.status(400).json({ error: "Add an email address to your signed-in account before placing an order." });
    return;
  }
  const orderNumber = `TO-${new Date().toISOString().slice(2, 10).replaceAll("-", "")}-${randomUUID().slice(0, 6).toUpperCase()}`;
  const { data: orderId, error } = await adminSupabase.rpc("checkout_tapout_order", {
    p_user_id: userFor(res),
    p_order_number: orderNumber,
    p_payment_email: paymentEmail,
  });
  if (error) {
    req.log.warn({ errorCode: error.code }, "Checkout transaction failed");
    res.status(400).json({ error: "The order could not be completed. Check your basket and try again." });
    return;
  }
  const { data: order, error: orderError } = await client.from("orders").select("*").eq("id", orderId).eq("user_id", userFor(res)).single();
  if (orderError) throw orderError;
  const payload = await orderPayload(client, order);
  if (!payload) {
    res.status(500).json({ error: "The order was created but its receipt could not be loaded." });
    return;
  }
  let checkoutUrl: string | null = null;
  let message: string | undefined;
  try {
    checkoutUrl = await createCheckoutSessionForOrder(order.id, paymentEmail);
  } catch (checkoutError) {
    reportCheckoutError(req, checkoutError);
    message = checkoutMessage(checkoutError);
  }
  res.status(201).json(CheckoutResponse.parse({
    ...payload,
    checkoutUrl,
    ...(message ? { checkoutMessage: message } : {}),
  }));
});

router.post("/orders/guest/checkout", guestCheckoutRateLimit, async (req, res): Promise<void> => {
  const parsed = CheckoutGuestBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Check the selected store and basket items." });
    return;
  }

  const guestAccessToken = createGuestAccessToken();
  const orderNumber = `TO-G-${new Date().toISOString().slice(2, 10).replaceAll("-", "")}-${randomUUID().slice(0, 6).toUpperCase()}`;
  const { data: orderId, error } = await adminSupabase.rpc("create_guest_tapout_order", {
    p_order_number: orderNumber,
    p_store_id: parsed.data.storeId,
    p_items: parsed.data.items,
    p_guest_access_token_hash: hashGuestAccessToken(guestAccessToken),
    p_payment_email: parsed.data.paymentEmail.trim(),
  });
  if (error) {
    req.log.warn({ errorCode: error.code }, "Guest order validation failed");
    res.status(400).json({ error: "One or more items changed or are no longer available. Refresh the basket and try again." });
    return;
  }

  const { data: order, error: orderError } = await adminSupabase
    .from("orders")
    .select("*")
    .eq("id", orderId)
    .maybeSingle();
  if (orderError) throw orderError;
  if (!order) {
    res.status(500).json({ error: "The guest order was created but its receipt could not be loaded." });
    return;
  }
  const payload = await orderPayload(adminSupabase, order);
  if (!payload) {
    res.status(500).json({ error: "The guest order was created but its receipt could not be loaded." });
    return;
  }

  let checkoutUrl: string | null = null;
  let message: string | undefined;
  try {
    checkoutUrl = await createCheckoutSessionForOrder(order.id, parsed.data.paymentEmail);
  } catch (checkoutError) {
    reportCheckoutError(req, checkoutError);
    message = checkoutMessage(checkoutError);
  }

  res.status(201).json(CheckoutGuestResponse.parse({
    order: {
      ...payload,
      checkoutUrl,
      ...(message ? { checkoutMessage: message } : {}),
    },
    guestAccessToken,
    checkoutUrl,
    ...(message ? { checkoutMessage: message } : {}),
  }));
});

router.get("/orders/guest/:orderId", async (req, res): Promise<void> => {
  const params = GetGuestOrderParams.safeParse(req.params);
  const headers = GetGuestOrderHeader.safeParse({
    "x-guest-access-token": req.header("x-guest-access-token"),
  });
  if (!params.success || !headers.success) {
    res.status(404).json({ error: "Guest receipt not found." });
    return;
  }
  const order = await guestOrderForToken(params.data.orderId, headers.data["x-guest-access-token"]);
  if (!order) {
    res.status(404).json({ error: "Guest receipt not found." });
    return;
  }
  const payload = await orderPayload(adminSupabase, order);
  if (!payload) {
    res.status(404).json({ error: "Guest receipt not found." });
    return;
  }
  res.json(GetGuestOrderResponse.parse(payload));
});

router.post("/orders/guest/:orderId/checkout-session", guestCheckoutRateLimit, async (req, res): Promise<void> => {
  const params = CreateGuestCheckoutSessionParams.safeParse(req.params);
  const body = CreateGuestCheckoutSessionBody.safeParse(req.body);
  const headers = CreateGuestCheckoutSessionHeader.safeParse({
    "x-guest-access-token": req.header("x-guest-access-token"),
  });
  if (!params.success || !headers.success) {
    res.status(404).json({ error: "Guest receipt not found." });
    return;
  }
  if (!body.success) {
    res.status(400).json({ error: "Enter a valid email address for the payment link." });
    return;
  }
  const order = await guestOrderForToken(params.data.orderId, headers.data["x-guest-access-token"]);
  if (!order) {
    res.status(404).json({ error: "Guest receipt not found." });
    return;
  }
  const paymentEmail = typeof order.payment_email === "string"
    ? order.payment_email
    : body.data.paymentEmail.trim();
  if (!order.payment_email) {
    const { error: saveEmailError } = await adminSupabase
      .from("orders")
      .update({ payment_email: paymentEmail, updated_at: new Date().toISOString() })
      .eq("id", order.id)
      .is("payment_email", null);
    if (saveEmailError) throw saveEmailError;
  }
  try {
    const checkoutUrl = await createCheckoutSessionForOrder(order.id, paymentEmail);
    res.json(CreateGuestCheckoutSessionResponse.parse({ checkoutUrl }));
  } catch (error) {
    reportCheckoutError(req, error);
    res.status(checkoutStatus(error)).json({
      error: checkoutMessage(error),
    });
  }
});

protectedRouter.get("/orders/:orderId/exit-verifications", async (req, res): Promise<void> => {
  const params = GetOrderParams.safeParse(req.params);
  if (!params.success) return void res.status(400).json({ error: params.error.message });
  const client = clientFor(res);
  const userId = userFor(res);
  const { data: order, error: orderError } = await client.from("orders").select("id").eq("id", params.data.orderId).eq("user_id", userId).maybeSingle();
  if (orderError) throw orderError;
  if (!order) return void res.status(404).json({ error: "Order not found" });
  const { data: verification, error } = await client.from("exit_verifications").select("*").eq("order_id", order.id).eq("user_id", userId).order("checked_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  res.json(GetLatestExitVerificationResponse.parse({
    verification: verification ? {
      id: verification.id, sessionId: verification.session_id, orderId: verification.order_id,
      result: verification.result, orderStatus: verification.order_status,
      paymentStatus: verification.payment_status, verifiedItemCount: verification.verified_item_count,
      totalItemCount: verification.total_item_count, checkedAt: verification.checked_at,
    } : null,
  }));
});

protectedRouter.post("/orders/:orderId/exit-verifications", async (req, res): Promise<void> => {
  const params = CreateExitVerificationParams.safeParse(req.params);
  if (!params.success) return void res.status(400).json({ error: params.error.message });
  const client = clientFor(res);
  const userId = userFor(res);
  const { data: order, error: orderError } = await client.from("orders").select("*").eq("id", params.data.orderId).eq("user_id", userId).maybeSingle();
  if (orderError) throw orderError;
  if (!order) return void res.status(404).json({ error: "Order not found" });
  const { data: items, error: itemsError } = await client.from("order_items").select("verified_at").eq("order_id", order.id);
  if (itemsError) throw itemsError;
  const verifiedItemCount = (items ?? []).filter((item: any) => item.verified_at).length;
  let result: "cleared" | "blocked_pending_payment" | "blocked_order_not_ready" | "blocked_unverified_products" | "blocked_missing_session";
  const status = orderStatus(order.status);
  if (!order.session_id) result = "blocked_missing_session";
  else if (!["ready", "completed"].includes(status)) result = "blocked_order_not_ready";
  else if (verifiedItemCount !== (items ?? []).length) result = "blocked_unverified_products";
  else if (paymentStatus(order.payment_status) !== "paid") result = "blocked_pending_payment";
  else result = "cleared";
  const { data: verification, error } = await client.from("exit_verifications").insert({
    session_id: order.session_id,
    order_id: order.id,
    user_id: userId,
    result,
    order_status: order.status,
    payment_status: order.payment_status,
    verified_item_count: verifiedItemCount,
    total_item_count: (items ?? []).length,
  }).select("*").single();
  if (error) throw error;
  res.status(201).json(CreateExitVerificationResponse.parse({
    id: verification.id, sessionId: verification.session_id, orderId: verification.order_id,
    result: verification.result, orderStatus: verification.order_status,
    paymentStatus: verification.payment_status, verifiedItemCount: verification.verified_item_count,
    totalItemCount: verification.total_item_count, checkedAt: verification.checked_at,
  }));
});

protectedRouter.get("/orders/:orderId", async (req, res): Promise<void> => {
  const params = GetOrderParams.safeParse(req.params);
  if (!params.success) return void res.status(400).json({ error: params.error.message });
  const client = clientFor(res);
  const { data: order, error } = await client.from("orders").select("*").eq("id", params.data.orderId).eq("user_id", userFor(res)).maybeSingle();
  if (error) throw error;
  if (!order) return void res.status(404).json({ error: "Order not found" });
  const payload = await orderPayload(client, order);
  if (!payload) return void res.status(404).json({ error: "Order not found" });
  res.json(GetOrderResponse.parse(payload));
});

protectedRouter.post("/orders/:orderId/checkout-session", async (req, res): Promise<void> => {
  const params = CreateCheckoutSessionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid order." });
    return;
  }
  const client = clientFor(res);
  const { data: order, error: orderError } = await client
    .from("orders")
    .select("id")
    .eq("id", params.data.orderId)
    .eq("user_id", userFor(res))
    .maybeSingle();
  if (orderError) throw orderError;
  if (!order) {
    res.status(404).json({ error: "Order not found." });
    return;
  }
  try {
    const user = res.locals.user as { email?: string } | undefined;
    const checkoutUrl = await createCheckoutSessionForOrder(order.id, user?.email);
    res.json(CreateCheckoutSessionResponse.parse({ checkoutUrl }));
  } catch (error) {
    reportCheckoutError(req, error);
    res.status(checkoutStatus(error)).json({
      error: checkoutMessage(error),
    });
  }
});

router.use((req, res, next) => {
  const protectedOrderPath =
    req.path === "/orders" ||
    /^\/orders\/[^/]+(?:\/(?:exit-verifications|checkout-session))?$/.test(req.path);
  if (!protectedOrderPath) {
    next();
    return;
  }
  protectedRouter(req, res, next);
});
export default router;
