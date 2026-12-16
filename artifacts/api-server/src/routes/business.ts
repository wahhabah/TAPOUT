import { randomUUID } from "node:crypto";
import { Router, type IRouter, type Response } from "express";
import {
  AssignBusinessMembershipBody, AssignBusinessMembershipResponse,
  CreateBusinessProductBody, CreateBusinessProductParams, CreateBusinessProductResponse,
  GetBusinessDashboardResponse, ListBusinessMembershipsResponse, ListBusinessOrdersParams,
  ListBusinessOrdersResponse, ListBusinessProductsParams, ListBusinessProductsResponse,
  RemoveBusinessMembershipParams, UpdateBusinessOrderBody, UpdateBusinessOrderItemBody,
  UpdateBusinessOrderItemParams, UpdateBusinessOrderItemResponse, UpdateBusinessOrderParams,
  UpdateBusinessOrderResponse, UpdateBusinessProductBody, UpdateBusinessProductParams,
  UpdateBusinessProductResponse,
} from "@workspace/api-zod";
import { requireAuth } from "../middlewares/requireAuth";
import { adminSupabase, type SupabaseDatabaseClient } from "../lib/supabase";

const router: IRouter = Router();
const protectedRouter: IRouter = Router();
protectedRouter.use(requireAuth);
type Client = SupabaseDatabaseClient;
type StoreRole = "owner" | "staff";
const clientFor = (res: Response) => res.locals.supabase as Client;
const userFor = (res: Response) => res.locals.userId as string;
const adminIds = () => (process.env.TAPOUT_BUSINESS_ADMIN_USER_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean);
const isPlatformAdmin = (userId: string) => adminIds().includes(userId);

function productPayload(product: any) {
  return {
    id: product.id, storeId: product.store_id, name: product.name, category: product.category,
    gender: product.gender === "women" || product.gender === "unisex" ? product.gender : "men",
    description: product.description, imageUrl: product.image_url,
    colorOptions: product.color_options?.length ? product.color_options : [{ value: "original", name: "Original", hex: "#8A8A84", imageUrl: product.image_url }],
    price: Number(product.price_cents) / 100, unit: product.unit, featured: product.featured,
    inStock: product.in_stock, specifications: product.specifications ?? [], sizes: product.sizes ?? [],
  };
}
function storePayload(store: any) {
  return {
    id: store.id, name: store.name, category: store.category, description: store.description,
    imageUrl: store.image_url, logoText: store.logo_text, status: store.status,
    location: store.location, rating: store.rating, productCount: store.product_count,
  };
}
function toStatus(status: string): "received" | "preparing" | "ready" | "completed" {
  if (status === "processing" || status === "preparing") return "preparing";
  if (status === "shipped" || status === "ready") return "ready";
  if (status === "delivered" || status === "completed") return "completed";
  return "received";
}
function fromStatus(status: string) {
  return status === "preparing" ? "processing" : status === "ready" ? "shipped" : status === "completed" ? "delivered" : "confirmed";
}
async function storeRole(client: Client, userId: string, storeId: string): Promise<StoreRole | undefined> {
  const { data, error } = await client.from("business_memberships").select("role").eq("user_id", userId).eq("store_id", storeId).maybeSingle();
  if (error) throw error;
  return data?.role as StoreRole | undefined;
}
async function businessOrderPayload(client: Client, order: any) {
  const [{ data: session, error: sessionError }, { data: items, error: itemsError }] = await Promise.all([
    order.session_id ? client.from("shopping_sessions").select("session_number").eq("id", order.session_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    client.from("order_items").select("*").eq("order_id", order.id).order("created_at"),
  ]);
  if (sessionError) throw sessionError;
  if (itemsError) throw itemsError;
  return {
    id: order.id, orderNumber: order.order_number ?? order.id, customerId: order.user_id ?? "",
    sessionNumber: session?.session_number ?? null, status: toStatus(order.status),
    paymentStatus: order.payment_status === "paid" ? "paid" : "pending",
    total: Number(order.total_amount), createdAt: order.created_at,
    items: (items ?? []).map((item: any) => ({
      id: item.id, name: item.product_name, imageUrl: item.image_url, unit: item.unit,
      size: item.size, color: item.color, price: Number(item.unit_price),
      quantity: item.quantity, lineTotal: Number(item.line_total), verifiedAt: item.verified_at,
    })),
  };
}

protectedRouter.get("/business/stores", async (_req, res): Promise<void> => {
  const client = clientFor(res);
  const userId = userFor(res);
  const { data: memberships, error } = await client.from("business_memberships").select("store_id,role,created_at").eq("user_id", userId).order("created_at", { ascending: false });
  if (error) throw error;
  const storeIds = (memberships ?? []).map((membership: any) => membership.store_id);
  const { data: stores, error: storesError } = storeIds.length ? await client.from("stores").select("*").in("id", storeIds) : { data: [], error: null };
  if (storesError) throw storesError;
  const byId = new Map((stores ?? []).map((store: any) => [store.id, store]));
  res.json(GetBusinessDashboardResponse.parse({
    isPlatformAdmin: isPlatformAdmin(userId),
    stores: (memberships ?? []).flatMap((membership: any) => {
      const store = byId.get(membership.store_id);
      return store ? [{ role: membership.role, store: storePayload(store) }] : [];
    }),
  }));
});

protectedRouter.get("/business/admin/memberships", async (_req, res): Promise<void> => {
  const userId = userFor(res);
  if (!isPlatformAdmin(userId)) return void res.status(403).json({ error: "Platform administrator access required" });
  const [{ data: memberships, error }, { data: stores, error: storeError }] = await Promise.all([
    adminSupabase.from("business_memberships").select("*").order("created_at", { ascending: false }),
    adminSupabase.from("stores").select("id,name"),
  ]);
  if (error) throw error;
  if (storeError) throw storeError;
  const names = new Map((stores ?? []).map((store: any) => [store.id, store.name]));
  res.json(ListBusinessMembershipsResponse.parse((memberships ?? []).map((membership: any) => ({
    id: membership.id, storeId: membership.store_id, storeName: names.get(membership.store_id) ?? "",
    userId: membership.user_id, role: membership.role, grantedBy: membership.granted_by ?? "",
    createdAt: membership.created_at,
  }))));
});

protectedRouter.post("/business/admin/memberships", async (req, res): Promise<void> => {
  const adminId = userFor(res);
  if (!isPlatformAdmin(adminId)) return void res.status(403).json({ error: "Platform administrator access required" });
  const parsed = AssignBusinessMembershipBody.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: parsed.error.message });
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(parsed.data.userId)) return void res.status(400).json({ error: "Use the Supabase Auth user ID." });
  const { data: target, error: targetError } = await adminSupabase.auth.admin.getUserById(parsed.data.userId);
  if (targetError || !target.user || target.user.is_anonymous) return void res.status(404).json({ error: "A registered Supabase Auth user was not found." });
  const [{ data: store, error: storeError }, { data: existing, error: existingError }] = await Promise.all([
    adminSupabase.from("stores").select("id,name").eq("id", parsed.data.storeId).maybeSingle(),
    adminSupabase.from("business_memberships").select("*").eq("store_id", parsed.data.storeId).eq("user_id", parsed.data.userId).maybeSingle(),
  ]);
  if (storeError) throw storeError;
  if (existingError) throw existingError;
  if (!store) return void res.status(404).json({ error: "Store not found" });
  if (existing?.role === "owner" && parsed.data.role === "staff") {
    const { count, error } = await adminSupabase.from("business_memberships").select("id", { count: "exact", head: true }).eq("store_id", store.id).eq("role", "owner");
    if (error) throw error;
    if ((count ?? 0) <= 1) return void res.status(409).json({ error: "A store must retain at least one owner" });
  }
  const { data: membership, error } = await adminSupabase.from("business_memberships")
    .upsert({ store_id: store.id, user_id: parsed.data.userId, role: parsed.data.role, granted_by: adminId }, { onConflict: "store_id,user_id" })
    .select("*").single();
  if (error) throw error;
  res.status(201).json(AssignBusinessMembershipResponse.parse({
    id: membership.id, storeId: membership.store_id, storeName: store.name,
    userId: membership.user_id, role: membership.role, grantedBy: membership.granted_by,
    createdAt: membership.created_at,
  }));
});

protectedRouter.delete("/business/admin/memberships/:membershipId", async (req, res): Promise<void> => {
  if (!isPlatformAdmin(userFor(res))) return void res.status(403).json({ error: "Platform administrator access required" });
  const parsed = RemoveBusinessMembershipParams.safeParse(req.params);
  if (!parsed.success) return void res.status(400).json({ error: parsed.error.message });
  const { data: membership, error } = await adminSupabase.from("business_memberships").select("*").eq("id", parsed.data.membershipId).maybeSingle();
  if (error) throw error;
  if (!membership) return void res.status(404).json({ error: "Membership not found" });
  if (membership.role === "owner") {
    const { count, error: countError } = await adminSupabase.from("business_memberships").select("id", { count: "exact", head: true }).eq("store_id", membership.store_id).eq("role", "owner");
    if (countError) throw countError;
    if ((count ?? 0) <= 1) return void res.status(409).json({ error: "A store must retain at least one owner" });
  }
  const { error: deleteError } = await adminSupabase.from("business_memberships").delete().eq("id", membership.id);
  if (deleteError) throw deleteError;
  res.sendStatus(204);
});

protectedRouter.get("/business/stores/:storeId/products", async (req, res): Promise<void> => {
  const params = ListBusinessProductsParams.safeParse(req.params);
  if (!params.success) return void res.status(400).json({ error: params.error.message });
  const client = clientFor(res);
  const role = await storeRole(client, userFor(res), params.data.storeId);
  if (!role) return void res.status(403).json({ error: "Store membership required" });
  const { data, error } = await client.from("products").select("*").eq("store_id", params.data.storeId).order("name");
  if (error) throw error;
  res.json(ListBusinessProductsResponse.parse((data ?? []).map(productPayload)));
});

protectedRouter.post("/business/stores/:storeId/products", async (req, res): Promise<void> => {
  const params = CreateBusinessProductParams.safeParse(req.params);
  const body = CreateBusinessProductBody.safeParse(req.body);
  if (!params.success) return void res.status(400).json({ error: params.error.message });
  if (!body.success) return void res.status(400).json({ error: body.error.message });
  const client = clientFor(res);
  if (await storeRole(client, userFor(res), params.data.storeId) !== "owner") return void res.status(403).json({ error: "Store owner membership required" });
  const { data: store, error: storeError } = await client.from("stores").select("id").eq("id", params.data.storeId).maybeSingle();
  if (storeError) throw storeError;
  if (!store) return void res.status(404).json({ error: "Store not found" });
  const { data: product, error } = await client.from("products").insert({
    id: randomUUID(), store_id: store.id, name: body.data.name.trim(), category: body.data.category.trim(),
    gender: body.data.gender ?? "men", description: body.data.description, image_url: body.data.imageUrl.trim(),
    price_cents: Math.round(body.data.price * 100), unit: body.data.unit.trim(), featured: body.data.featured ?? false,
    in_stock: body.data.inStock ?? true, specifications: body.data.specifications ?? [], sizes: body.data.sizes,
    color_options: body.data.colorOptions ?? [{ value: "original", name: "Original", hex: "#8A8A84", imageUrl: body.data.imageUrl.trim() }],
  }).select("*").single();
  if (error) throw error;
  const { count, error: countError } = await client.from("products").select("id", { count: "exact", head: true }).eq("store_id", store.id);
  if (!countError) await client.from("stores").update({ product_count: count ?? 0 }).eq("id", store.id);
  res.status(201).json(CreateBusinessProductResponse.parse(productPayload(product)));
});

protectedRouter.patch("/business/stores/:storeId/products/:productId", async (req, res): Promise<void> => {
  const params = UpdateBusinessProductParams.safeParse(req.params);
  const body = UpdateBusinessProductBody.safeParse(req.body);
  if (!params.success) return void res.status(400).json({ error: params.error.message });
  if (!body.success || !Object.keys(body.data ?? {}).length) return void res.status(400).json({ error: body.success ? "At least one product field is required" : body.error.message });
  const client = clientFor(res);
  if (await storeRole(client, userFor(res), params.data.storeId) !== "owner") return void res.status(403).json({ error: "Store owner membership required" });
  const { data: existing, error: existingError } = await client.from("products").select("*").eq("id", params.data.productId).eq("store_id", params.data.storeId).maybeSingle();
  if (existingError) throw existingError;
  if (!existing) return void res.status(404).json({ error: "Product not found" });
  const patch: Record<string, unknown> = {};
  const keys: Array<[keyof typeof body.data, string]> = [
    ["name","name"],["category","category"],["gender","gender"],["description","description"],
    ["unit","unit"],["featured","featured"],["inStock","in_stock"],["specifications","specifications"],
    ["sizes","sizes"],["colorOptions","color_options"],
  ];
  for (const [source, target] of keys) if (body.data[source] !== undefined) patch[target] = body.data[source];
  if (body.data.price !== undefined) patch.price_cents = Math.round(body.data.price * 100);
  if (body.data.imageUrl !== undefined) {
    patch.image_url = body.data.imageUrl.trim();
    if (body.data.colorOptions === undefined) {
      const colors = existing.color_options?.length ? [...existing.color_options] : [{ value: "original", name: "Original", hex: "#8A8A84", imageUrl: existing.image_url }];
      colors[0] = { ...colors[0], imageUrl: body.data.imageUrl.trim() };
      patch.color_options = colors;
    }
  }
  const { data: product, error } = await client.from("products").update(patch).eq("id", existing.id).eq("store_id", params.data.storeId).select("*").single();
  if (error) throw error;
  res.json(UpdateBusinessProductResponse.parse(productPayload(product)));
});

protectedRouter.get("/business/stores/:storeId/orders", async (req, res): Promise<void> => {
  const params = ListBusinessOrdersParams.safeParse(req.params);
  if (!params.success) return void res.status(400).json({ error: params.error.message });
  const client = clientFor(res);
  if (!await storeRole(client, userFor(res), params.data.storeId)) return void res.status(403).json({ error: "Store membership required" });
  const { data: orders, error } = await client.from("orders").select("*").eq("store_id", params.data.storeId).order("created_at", { ascending: false });
  if (error) throw error;
  const payloads = await Promise.all((orders ?? []).map((order: any) => businessOrderPayload(client, order)));
  res.json(ListBusinessOrdersResponse.parse(payloads));
});

protectedRouter.patch("/business/orders/:orderId", async (req, res): Promise<void> => {
  const params = UpdateBusinessOrderParams.safeParse(req.params);
  const body = UpdateBusinessOrderBody.safeParse(req.body);
  if (!params.success) return void res.status(400).json({ error: params.error.message });
  if (!body.success) return void res.status(400).json({ error: body.error.message });
  const client = clientFor(res);
  const { data: order, error } = await client.from("orders").select("*").eq("id", params.data.orderId).maybeSingle();
  if (error) throw error;
  if (!order) return void res.status(404).json({ error: "Order not found" });
  if (!await storeRole(client, userFor(res), order.store_id)) return void res.status(403).json({ error: "Store membership required" });
  const current = toStatus(order.status);
  const allowedNext: Record<string, string[]> = { received: ["preparing"], preparing: ["ready"], ready: ["completed"], completed: [] };
  if (body.data.status !== current && !allowedNext[current]?.includes(body.data.status)) return void res.status(409).json({ error: "Order status cannot move backwards" });
  if (body.data.status === "ready" || body.data.status === "completed") {
    const { data: items, error: itemsError } = await client.from("order_items").select("verified_at").eq("order_id", order.id);
    if (itemsError) throw itemsError;
    if ((items ?? []).some((item: any) => !item.verified_at)) return void res.status(409).json({ error: "Verify every product before advancing this order" });
  }
  if (body.data.status === "completed" && order.payment_status !== "paid") return void res.status(409).json({ error: "Payment must be confirmed before completing the order" });
  const { data: updated, error: updateError } = await client.from("orders").update({ status: fromStatus(body.data.status), updated_at: new Date().toISOString() }).eq("id", order.id).select("*").single();
  if (updateError) throw updateError;
  res.json(UpdateBusinessOrderResponse.parse(await businessOrderPayload(client, updated)));
});

protectedRouter.patch("/business/orders/:orderId/items/:itemId", async (req, res): Promise<void> => {
  const params = UpdateBusinessOrderItemParams.safeParse(req.params);
  const body = UpdateBusinessOrderItemBody.safeParse(req.body);
  if (!params.success) return void res.status(400).json({ error: params.error.message });
  if (!body.success) return void res.status(400).json({ error: body.error.message });
  const client = clientFor(res);
  const { data: order, error } = await client.from("orders").select("*").eq("id", params.data.orderId).maybeSingle();
  if (error) throw error;
  if (!order) return void res.status(404).json({ error: "Order not found" });
  if (!await storeRole(client, userFor(res), order.store_id)) return void res.status(403).json({ error: "Store membership required" });
  if (toStatus(order.status) === "completed") return void res.status(409).json({ error: "Completed orders cannot be changed" });
  const verifiedAt = body.data.verified ? new Date().toISOString() : null;
  const { data: item, error: itemError } = await client.from("order_items").update({ verified_at: verifiedAt, verified_by_user_id: body.data.verified ? userFor(res) : null }).eq("id", params.data.itemId).eq("order_id", order.id).select("*").maybeSingle();
  if (itemError) throw itemError;
  if (!item) return void res.status(404).json({ error: "Order item not found" });
  if (!body.data.verified && toStatus(order.status) === "ready") await client.from("orders").update({ status: "processing", updated_at: new Date().toISOString() }).eq("id", order.id);
  res.json(UpdateBusinessOrderItemResponse.parse({
    id: item.id, name: item.product_name, imageUrl: item.image_url, unit: item.unit,
    size: item.size, color: item.color, price: Number(item.unit_price), quantity: item.quantity,
    lineTotal: Number(item.line_total), verifiedAt: item.verified_at,
  }));
});

router.use(protectedRouter);
export default router;
