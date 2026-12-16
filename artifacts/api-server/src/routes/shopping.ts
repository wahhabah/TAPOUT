import { randomUUID } from "node:crypto";
import { Router, type IRouter, type Response } from "express";
import {
  AddCartItemBody, AddCartItemResponse, ClearCartResponse, GetCartResponse,
  GetShoppingSummaryResponse, ListFavoritesResponse, ListShoppingSessionsResponse,
  RemoveCartItemParams, RemoveCartItemResponse, SelectCartStoreBody,
  SelectCartStoreResponse, ToggleFavoriteBody, ToggleFavoriteResponse,
  UpdateCartItemBody, UpdateCartItemParams, UpdateCartItemResponse,
} from "@workspace/api-zod";
import { requireAuth } from "../middlewares/requireAuth";
import type { SupabaseDatabaseClient } from "../lib/supabase";

const router: IRouter = Router();
const protectedRouter: IRouter = Router();
protectedRouter.use(requireAuth);
const supportedStoreCategories = new Set([
  "menswear", "fashion", "clothing", "apparel", "sneakers",
  "mugs", "books", "grocery", "groceries",
]);
const isSupportedStoreCategory = (category: string) =>
  supportedStoreCategories.has(category.toLowerCase());
type Client = SupabaseDatabaseClient;

function clientFor(res: Response): Client {
  return res.locals.supabase as Client;
}
function userFor(res: Response): string {
  return res.locals.userId as string;
}
function publicProduct(row: any) {
  return {
    id: row.id,
    storeId: row.store_id,
    name: row.name,
    category: row.category,
    gender: row.gender === "women" || row.gender === "unisex" ? row.gender : "men",
    description: row.description,
    imageUrl: row.image_url,
    colorOptions: row.color_options?.length ? row.color_options : [{ value: "original", name: "Original", hex: "#8A8A84", imageUrl: row.image_url }],
    price: Number(row.price_cents) / 100,
    unit: row.unit,
    featured: row.featured,
    inStock: row.in_stock,
    specifications: row.specifications ?? [],
    sizes: row.sizes ?? [],
  };
}
function publicStore(row: any) {
  return {
    id: row.id, name: row.name, category: row.category,
    description: row.description, imageUrl: row.image_url, logoText: row.logo_text,
    status: row.status, location: row.location, rating: row.rating,
    productCount: row.product_count,
  };
}
function sessionNumber() {
  return `TS-${new Date().toISOString().slice(2, 10).replaceAll("-", "")}-${randomUUID().slice(0, 6).toUpperCase()}`;
}
function colorsFor(product: any) {
  return product.color_options?.length ? product.color_options : [{ value: "original", name: "Original", hex: "#8A8A84", imageUrl: product.image_url }];
}

async function ensureCart(client: Client, userId: string) {
  const { data, error } = await client.from("carts").select("*").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  if (data) return data;
  const { data: inserted, error: insertError } = await client.from("carts").insert({ user_id: userId }).select("*").single();
  if (insertError) throw insertError;
  return inserted;
}

async function cartPayload(client: Client, userId: string) {
  const cart = await ensureCart(client, userId);
  const [{ data: store, error: storeError }, { data: session, error: sessionError }, { data: rows, error: itemsError }] = await Promise.all([
    cart.store_id ? client.from("stores").select("*").eq("id", cart.store_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    cart.session_id ? client.from("shopping_sessions").select("session_number").eq("id", cart.session_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    client.from("cart_items").select("*").eq("user_id", userId),
  ]);
  if (storeError) throw storeError;
  if (sessionError) throw sessionError;
  if (itemsError) throw itemsError;
  const productIds = (rows ?? []).map((item: any) => item.product_id);
  const { data: products, error: productsError } = productIds.length
    ? await client.from("products").select("*").in("id", productIds)
    : { data: [], error: null };
  if (productsError) throw productsError;
  const byId = new Map((products ?? []).map((product: any) => [product.id, product]));
  const items = (rows ?? []).flatMap((item: any) => {
    const product = byId.get(item.product_id);
    if (!product) return [];
    const price = Number(product.price_cents) / 100;
    return [{ product: publicProduct(product), quantity: item.quantity, size: item.size, color: item.color, lineTotal: Math.round(price * item.quantity * 100) / 100 }];
  });
  return {
    storeId: cart.store_id,
    storeName: store?.name ?? null,
    sessionId: cart.session_id,
    sessionNumber: session?.session_number ?? null,
    items,
    subtotal: Math.round(items.reduce((sum: number, item: any) => sum + item.lineTotal, 0) * 100) / 100,
    itemCount: items.reduce((sum: number, item: any) => sum + item.quantity, 0),
  };
}

protectedRouter.get("/shopping/summary", async (_req, res): Promise<void> => {
  const client = clientFor(res);
  const userId = userFor(res);
  const cart = await ensureCart(client, userId);
  const [{ data: items, error: itemsError }, { count: favoriteCount, error: favoritesError }] = await Promise.all([
    client.from("cart_items").select("quantity").eq("user_id", userId),
    client.from("favorites").select("id", { count: "exact", head: true }).eq("user_id", userId),
  ]);
  if (itemsError) throw itemsError;
  if (favoritesError) throw favoritesError;
  const cartCount = (items ?? []).reduce((sum: number, item: any) => sum + item.quantity, 0);
  res.json(GetShoppingSummaryResponse.parse({ cartCount, favoriteCount: favoriteCount ?? 0, activeStoreId: cart.store_id }));
});

protectedRouter.get("/shopping/sessions", async (_req, res): Promise<void> => {
  const client = clientFor(res);
  const userId = userFor(res);
  const { data: sessions, error } = await client.from("shopping_sessions").select("*").eq("user_id", userId).order("started_at", { ascending: false });
  if (error) throw error;
  const storeIds = [...new Set((sessions ?? []).map((item: any) => item.store_id))];
  const { data: stores, error: storesError } = storeIds.length ? await client.from("stores").select("id,name").in("id", storeIds) : { data: [], error: null };
  if (storesError) throw storesError;
  const { data: orders, error: ordersError } = await client.from("orders").select("id,session_id").eq("user_id", userId);
  if (ordersError) throw ordersError;
  const orderBySession = new Map((orders ?? []).map((order: any) => [order.session_id, order.id]));
  const orderIds = (orders ?? []).map((order: any) => order.id);
  const { data: orderItems, error: orderItemsError } = orderIds.length ? await client.from("order_items").select("order_id,quantity").in("order_id", orderIds) : { data: [], error: null };
  if (orderItemsError) throw orderItemsError;
  const orderCounts = new Map<string, number>();
  for (const item of orderItems ?? []) orderCounts.set(item.order_id, (orderCounts.get(item.order_id) ?? 0) + item.quantity);
  const cart = await ensureCart(client, userId);
  const { data: cartItems, error: cartItemsError } = await client.from("cart_items").select("quantity").eq("user_id", userId);
  if (cartItemsError) throw cartItemsError;
  const activeCount = (cartItems ?? []).reduce((sum: number, item: any) => sum + item.quantity, 0);
  const storeById = new Map((stores ?? []).map((store: any) => [store.id, store.name]));
  res.json(ListShoppingSessionsResponse.parse((sessions ?? []).map((session: any) => ({
    id: session.id, sessionNumber: session.session_number, storeId: session.store_id,
    storeName: storeById.get(session.store_id) ?? "", status: session.status,
    startedAt: session.started_at, endedAt: session.ended_at,
    orderId: orderBySession.get(session.id) ?? null,
    itemCount: session.status === "active" && cart.session_id === session.id ? activeCount : (orderCounts.get(orderBySession.get(session.id) ?? "") ?? 0),
  }))));
});

protectedRouter.get("/shopping/favorites", async (_req, res): Promise<void> => {
  const client = clientFor(res);
  const userId = userFor(res);
  const { data: favorites, error } = await client.from("favorites").select("*").eq("user_id", userId);
  if (error) throw error;
  const storeIds = (favorites ?? []).filter((row: any) => row.target_type === "store").map((row: any) => row.target_id);
  const productIds = (favorites ?? []).filter((row: any) => row.target_type === "product").map((row: any) => row.target_id);
  const [{ data: stores, error: storesError }, { data: products, error: productsError }] = await Promise.all([
    storeIds.length ? client.from("stores").select("*").in("id", storeIds) : Promise.resolve({ data: [], error: null }),
    productIds.length ? client.from("products").select("*").in("id", productIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (storesError) throw storesError;
  if (productsError) throw productsError;
  const productStoreIds = [...new Set((products ?? []).map((row: any) => row.store_id))];
  const { data: productStores, error: productStoresError } = productStoreIds.length
    ? await client.from("stores").select("id,category").in("id", productStoreIds)
    : { data: [], error: null };
  if (productStoresError) throw productStoresError;
  const supportedProductStores = new Set((productStores ?? []).filter((row: any) => isSupportedStoreCategory(row.category)).map((row: any) => row.id));
  res.json(ListFavoritesResponse.parse({
    stores: (stores ?? []).filter((row: any) => isSupportedStoreCategory(row.category)).map(publicStore),
    products: (products ?? []).filter((row: any) => supportedProductStores.has(row.store_id)).map(publicProduct),
  }));
});

protectedRouter.post("/shopping/favorites/toggle", async (req, res): Promise<void> => {
  const parsed = ToggleFavoriteBody.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: parsed.error.message });
  const client = clientFor(res);
  const userId = userFor(res);
  const { targetType, targetId } = parsed.data;
  const table = targetType === "store" ? "stores" : "products";
  const { data: target, error: targetError } = await client.from(table).select("id,category").eq("id", targetId).maybeSingle();
  if (targetError) throw targetError;
  if (!target || (targetType === "store" && !isSupportedStoreCategory(target.category))) return void res.status(404).json({ error: "Favorite item not found" });
  const { data: existing, error: existingError } = await client.from("favorites").select("id").eq("user_id", userId).eq("target_type", targetType).eq("target_id", targetId).maybeSingle();
  if (existingError) throw existingError;
  if (existing) {
    const { error } = await client.from("favorites").delete().eq("id", existing.id);
    if (error) throw error;
    return void res.json(ToggleFavoriteResponse.parse({ saved: false }));
  }
  const { error } = await client.from("favorites").insert({ user_id: userId, target_type: targetType, target_id: targetId });
  if (error) throw error;
  res.json(ToggleFavoriteResponse.parse({ saved: true }));
});

protectedRouter.get("/shopping/cart", async (_req, res): Promise<void> => {
  res.json(GetCartResponse.parse(await cartPayload(clientFor(res), userFor(res))));
});

protectedRouter.delete("/shopping/cart", async (_req, res): Promise<void> => {
  const client = clientFor(res);
  const userId = userFor(res);
  const cart = await ensureCart(client, userId);
  if (cart.session_id) {
    const { error } = await client.from("shopping_sessions").update({ status: "abandoned", ended_at: new Date().toISOString() }).eq("id", cart.session_id).eq("status", "active");
    if (error) throw error;
  }
  const [{ error: itemsError }, { error: cartError }] = await Promise.all([
    client.from("cart_items").delete().eq("user_id", userId),
    client.from("carts").update({ store_id: null, session_id: null, updated_at: new Date().toISOString() }).eq("user_id", userId),
  ]);
  if (itemsError) throw itemsError;
  if (cartError) throw cartError;
  res.json(ClearCartResponse.parse(await cartPayload(client, userId)));
});

async function getOrCreateSession(client: Client, userId: string, storeId: string, currentSessionId?: string | null) {
  const { data: current, error: currentError } = currentSessionId
    ? await client.from("shopping_sessions").select("*").eq("id", currentSessionId).eq("user_id", userId).eq("status", "active").maybeSingle()
    : { data: null, error: null };
  if (currentError) throw currentError;
  if (current?.store_id === storeId) return current;
  const { data: sessions, error } = await client.from("shopping_sessions").select("*").eq("user_id", userId).eq("status", "active");
  if (error) throw error;
  const active = sessions?.[0];
  if (active?.store_id === storeId) return active;
  if (active) {
    const { error: abandonError } = await client.from("shopping_sessions").update({ status: "abandoned", ended_at: new Date().toISOString() }).eq("id", active.id);
    if (abandonError) throw abandonError;
  }
  const { data, error: insertError } = await client.from("shopping_sessions").insert({ session_number: sessionNumber(), user_id: userId, store_id: storeId }).select("*").single();
  if (insertError) throw insertError;
  return data;
}

protectedRouter.put("/shopping/cart/store", async (req, res): Promise<void> => {
  const parsed = SelectCartStoreBody.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: parsed.error.message });
  const client = clientFor(res);
  const userId = userFor(res);
  const { data: store, error: storeError } = await client.from("stores").select("*").eq("id", parsed.data.storeId).maybeSingle();
  if (storeError) throw storeError;
  if (!store || store.status !== "supported" || !isSupportedStoreCategory(store.category)) return void res.status(404).json({ error: "This store is not available yet" });
  const cart = await ensureCart(client, userId);
  const { count, error: countError } = await client.from("cart_items").select("id", { count: "exact", head: true }).eq("user_id", userId);
  if (countError) throw countError;
  if (cart.store_id && cart.store_id !== store.id && (count ?? 0) > 0) return void res.status(409).json({ error: "Clear your current cart before switching stores" });
  const session = await getOrCreateSession(client, userId, store.id, cart.session_id);
  const { error } = await client.from("carts").update({ store_id: store.id, session_id: session.id, updated_at: new Date().toISOString() }).eq("user_id", userId);
  if (error) throw error;
  res.json(SelectCartStoreResponse.parse(await cartPayload(client, userId)));
});

protectedRouter.post("/shopping/cart/items", async (req, res): Promise<void> => {
  const parsed = AddCartItemBody.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: parsed.error.message });
  const client = clientFor(res);
  const userId = userFor(res);
  const { data: product, error: productError } = await client.from("products").select("*").eq("id", parsed.data.productId).maybeSingle();
  if (productError) throw productError;
  const { data: store, error: storeError } = product ? await client.from("stores").select("*").eq("id", product.store_id).maybeSingle() : { data: null, error: null };
  if (storeError) throw storeError;
  if (!product || !product.in_stock || !store || !isSupportedStoreCategory(store.category)) return void res.status(404).json({ error: "Product is not available" });
  if (!product.sizes.includes(parsed.data.size)) return void res.status(400).json({ error: "The selected size is not available for this product" });
  if (!colorsFor(product).some((option: any) => option.value === parsed.data.color)) return void res.status(400).json({ error: "The selected color is not available for this product" });
  const cart = await ensureCart(client, userId);
  const { data: oldItems, error: oldItemsError } = await client.from("cart_items").select("id").eq("user_id", userId);
  if (oldItemsError) throw oldItemsError;
  if (cart.store_id && cart.store_id !== product.store_id && (oldItems?.length ?? 0) > 0) return void res.status(409).json({ error: "Your cart belongs to another store" });
  const session = await getOrCreateSession(client, userId, product.store_id, cart.session_id);
  const { error: cartError } = await client.from("carts").update({ store_id: product.store_id, session_id: session.id, updated_at: new Date().toISOString() }).eq("user_id", userId);
  if (cartError) throw cartError;
  const { data: existing, error: existingError } = await client.from("cart_items").select("id,quantity").eq("user_id", userId).eq("product_id", product.id).eq("size", parsed.data.size).eq("color", parsed.data.color).maybeSingle();
  if (existingError) throw existingError;
  const result = existing
    ? await client.from("cart_items").update({ quantity: existing.quantity + parsed.data.quantity }).eq("id", existing.id)
    : await client.from("cart_items").insert({ user_id: userId, product_id: product.id, size: parsed.data.size, color: parsed.data.color, quantity: parsed.data.quantity });
  if (result.error) throw result.error;
  res.json(AddCartItemResponse.parse(await cartPayload(client, userId)));
});

protectedRouter.patch("/shopping/cart/items/:productId/:size/:color", async (req, res): Promise<void> => {
  const params = UpdateCartItemParams.safeParse(req.params);
  const body = UpdateCartItemBody.safeParse(req.body);
  if (!params.success) return void res.status(400).json({ error: params.error.message });
  if (!body.success) return void res.status(400).json({ error: body.error.message });
  const client = clientFor(res);
  const query = client.from("cart_items").delete().eq("user_id", userFor(res)).eq("product_id", params.data.productId).eq("size", params.data.size).eq("color", params.data.color);
  const result = body.data.quantity === 0
    ? await query
    : await client.from("cart_items").update({ quantity: body.data.quantity }).eq("user_id", userFor(res)).eq("product_id", params.data.productId).eq("size", params.data.size).eq("color", params.data.color);
  if (result.error) throw result.error;
  res.json(UpdateCartItemResponse.parse(await cartPayload(client, userFor(res))));
});

protectedRouter.delete("/shopping/cart/items/:productId/:size/:color", async (req, res): Promise<void> => {
  const params = RemoveCartItemParams.safeParse(req.params);
  if (!params.success) return void res.status(400).json({ error: params.error.message });
  const client = clientFor(res);
  const { error } = await client.from("cart_items").delete().eq("user_id", userFor(res)).eq("product_id", params.data.productId).eq("size", params.data.size).eq("color", params.data.color);
  if (error) throw error;
  res.json(RemoveCartItemResponse.parse(await cartPayload(client, userFor(res))));
});

router.use(protectedRouter);
export default router;
