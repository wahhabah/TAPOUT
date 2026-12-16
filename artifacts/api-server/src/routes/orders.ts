import { randomUUID } from "node:crypto";
import { Router, type IRouter } from "express";
import {
  CheckoutResponse, CreateExitVerificationParams, CreateExitVerificationResponse,
  GetOrderParams, GetOrderResponse, GetLatestExitVerificationResponse,
  ListOrdersResponse,
} from "@workspace/api-zod";
import { requireAuth } from "../middlewares/requireAuth";
import { adminSupabase, type SupabaseDatabaseClient } from "../lib/supabase";

const router: IRouter = Router();
const protectedRouter: IRouter = Router();
protectedRouter.use(requireAuth);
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
  const orderNumber = `TO-${new Date().toISOString().slice(2, 10).replaceAll("-", "")}-${randomUUID().slice(0, 6).toUpperCase()}`;
  const { data: orderId, error } = await adminSupabase.rpc("checkout_tapout_order", {
    p_user_id: userFor(res),
    p_order_number: orderNumber,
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
  res.status(201).json(CheckoutResponse.parse(payload));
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

router.use(protectedRouter);
export default router;
