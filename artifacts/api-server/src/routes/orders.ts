import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CheckoutResponse,
  GetOrderParams,
  GetOrderResponse,
  ListOrdersResponse,
} from "@workspace/api-zod";
import {
  cartItemsTable,
  cartsTable,
  db,
  orderItemsTable,
  ordersTable,
  productsTable,
  storesTable,
} from "@workspace/db";
import { requireAuth } from "../middlewares/requireAuth";

const router: IRouter = Router();
const protectedRouter: IRouter = Router();
protectedRouter.use(requireAuth);

async function orderPayload(orderId: string) {
  const [order] = await db
    .select()
    .from(ordersTable)
    .where(eq(ordersTable.id, orderId))
    .limit(1);
  if (!order) return null;
  const [store] = await db
    .select()
    .from(storesTable)
    .where(eq(storesTable.id, order.storeId))
    .limit(1);
  if (!store) return null;
  const items = await db
    .select()
    .from(orderItemsTable)
    .where(eq(orderItemsTable.orderId, order.id));
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    store,
    items: items.map((item) => ({
      name: item.name,
      imageUrl: item.imageUrl,
      unit: item.unit,
      price: item.price,
      quantity: item.quantity,
      lineTotal: item.lineTotal,
    })),
    subtotal: order.subtotal,
    total: order.total,
    status: order.status,
    paymentStatus: order.paymentStatus,
    createdAt: order.createdAt.toISOString(),
  };
}

protectedRouter.get("/orders", async (req, res): Promise<void> => {
  const userId = res.locals.userId as string;
  const orders = await db
    .select()
    .from(ordersTable)
    .where(eq(ordersTable.userId, userId))
    .orderBy(desc(ordersTable.createdAt));
  const payloads = await Promise.all(
    orders.map((order) => orderPayload(order.id)),
  );
  res.json(ListOrdersResponse.parse(payloads.filter(Boolean)));
});

protectedRouter.post("/orders", async (req, res): Promise<void> => {
  const userId = res.locals.userId as string;
  await db
    .insert(cartsTable)
    .values({ userId })
    .onConflictDoNothing({ target: cartsTable.userId });

  const orderId = randomUUID();
  const suffix = randomUUID().slice(0, 6).toUpperCase();
  const orderNumber = `TO-${new Date().toISOString().slice(2, 10).replaceAll("-", "")}-${suffix}`;
  const result = await db.transaction(async (tx) => {
    const [cart] = await tx
      .select()
      .from(cartsTable)
      .where(eq(cartsTable.userId, userId))
      .for("update")
      .limit(1);
    if (!cart?.storeId) {
      return { error: "Choose a store and add products before checkout" as const };
    }
    const [store] = await tx
      .select()
      .from(storesTable)
      .where(eq(storesTable.id, cart.storeId))
      .limit(1);
    const rows = await tx
      .select({ product: productsTable, quantity: cartItemsTable.quantity })
      .from(cartItemsTable)
      .innerJoin(
        productsTable,
        eq(cartItemsTable.productId, productsTable.id),
      )
      .where(eq(cartItemsTable.userId, userId));
    if (!store || rows.length === 0) {
      return { error: "Choose a store and add products before checkout" as const };
    }
    if (rows.some(({ product }) => product.storeId !== store.id)) {
      return { error: "Your cart contains products from another store" as const };
    }

    const items = rows.map(({ product, quantity }) => {
      const price = product.priceCents / 100;
      return {
        orderId,
        name: product.name,
        imageUrl: product.imageUrl,
        unit: product.unit,
        price,
        quantity,
        lineTotal: Math.round(price * quantity * 100) / 100,
      };
    });
    const subtotal = Math.round(
      items.reduce((sum, item) => sum + item.lineTotal, 0) * 100,
    ) / 100;
    await tx.insert(ordersTable).values({
      id: orderId,
      orderNumber,
      userId,
      storeId: store.id,
      subtotal,
      total: subtotal,
      status: "received",
      paymentStatus: "pending",
    });
    await tx.insert(orderItemsTable).values(items);
    await tx.delete(cartItemsTable).where(eq(cartItemsTable.userId, userId));
    await tx
      .update(cartsTable)
      .set({ storeId: null })
      .where(and(eq(cartsTable.userId, userId), eq(cartsTable.storeId, store.id)));
    return { error: null as null };
  });
  if (result.error) {
    res.status(400).json({ error: result.error });
    return;
  }
  const payload = await orderPayload(orderId);
  res.status(201).json(CheckoutResponse.parse(payload));
});

protectedRouter.get("/orders/:orderId", async (req, res): Promise<void> => {
  const params = GetOrderParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const userId = res.locals.userId as string;
  const [order] = await db
    .select()
    .from(ordersTable)
    .where(
      and(
        eq(ordersTable.id, params.data.orderId),
        eq(ordersTable.userId, userId),
      ),
    )
    .limit(1);
  if (!order) {
    res.status(404).json({ error: "Order not found" });
    return;
  }
  const payload = await orderPayload(order.id);
  if (!payload) {
    res.status(404).json({ error: "Order not found" });
    return;
  }
  res.json(GetOrderResponse.parse(payload));
});

router.use(protectedRouter);
export default router;
