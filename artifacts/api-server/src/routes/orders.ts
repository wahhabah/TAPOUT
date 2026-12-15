import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CheckoutResponse,
  CreateExitVerificationParams,
  CreateExitVerificationResponse,
  GetOrderParams,
  GetOrderResponse,
  GetLatestExitVerificationResponse,
  ListOrdersResponse,
} from "@workspace/api-zod";
import {
  cartItemsTable,
  cartsTable,
  db,
  exitVerificationsTable,
  orderItemsTable,
  ordersTable,
  productsTable,
  shoppingSessionsTable,
  storesTable,
} from "@workspace/db";
import { requireAuth } from "../middlewares/requireAuth";

const router: IRouter = Router();
const protectedRouter: IRouter = Router();
protectedRouter.use(requireAuth);
const apparelStoreCategories = new Set(["menswear", "fashion", "clothing", "apparel", "sneakers"]);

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
  const [session] = order.sessionId
    ? await db
        .select({ sessionNumber: shoppingSessionsTable.sessionNumber })
        .from(shoppingSessionsTable)
        .where(eq(shoppingSessionsTable.id, order.sessionId))
        .limit(1)
    : [];
  const items = await db
    .select()
    .from(orderItemsTable)
    .where(eq(orderItemsTable.orderId, order.id));
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    store,
    sessionId: order.sessionId,
    sessionNumber: session?.sessionNumber ?? null,
    items: items.map((item) => ({
      id: item.id,
      name: item.name,
      imageUrl: item.imageUrl,
      unit: item.unit,
      size: item.size,
      color: item.color,
      price: item.price,
      quantity: item.quantity,
      lineTotal: item.lineTotal,
      verifiedAt: item.verifiedAt?.toISOString() ?? null,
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
    if (
      store &&
      !apparelStoreCategories.has(store.category.toLowerCase())
    ) {
      return {
        error:
          "This store is no longer available. Clear your cart and choose a clothing store." as const,
      };
    }
    const rows = await tx
      .select({
        product: productsTable,
        quantity: cartItemsTable.quantity,
        size: cartItemsTable.size,
        color: cartItemsTable.color,
      })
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
    if (rows.some(({ product, size }) => !product.sizes.includes(size))) {
      return { error: "A selected size is no longer available. Update your cart before checkout." as const };
    }
    if (
      rows.some(({ product, color }) =>
        product.colorOptions.length
          ? !product.colorOptions.some((option) => option.value === color)
          : color !== "original",
      )
    ) {
      return { error: "A selected color is no longer available. Update your cart before checkout." as const };
    }

    let sessionId = cart.sessionId ?? null;
    let [session] = sessionId
      ? await tx
          .select()
          .from(shoppingSessionsTable)
          .where(
            and(
              eq(shoppingSessionsTable.id, sessionId),
              eq(shoppingSessionsTable.userId, userId),
              eq(shoppingSessionsTable.storeId, store.id),
              eq(shoppingSessionsTable.status, "active"),
            ),
          )
          .limit(1)
      : [];
    if (!session) {
      const [activeSession] = await tx
        .select()
        .from(shoppingSessionsTable)
        .where(
          and(
            eq(shoppingSessionsTable.userId, userId),
            eq(shoppingSessionsTable.status, "active"),
          ),
        )
        .limit(1);
      if (activeSession?.storeId === store.id) {
        session = activeSession;
      } else {
        if (activeSession) {
          await tx
            .update(shoppingSessionsTable)
            .set({ status: "abandoned", endedAt: new Date() })
            .where(eq(shoppingSessionsTable.id, activeSession.id));
        }
        const date = new Date().toISOString().slice(2, 10).replaceAll("-", "");
        sessionId = randomUUID();
        [session] = await tx
          .insert(shoppingSessionsTable)
          .values({
            id: sessionId,
            sessionNumber: `TS-${date}-${randomUUID().slice(0, 6).toUpperCase()}`,
            userId,
            storeId: store.id,
          })
          .returning();
      }
    }
    sessionId = session.id;

    const items = rows.map(({ product, quantity, size, color }) => {
      const price = product.priceCents / 100;
      const selectedColor = product.colorOptions.find((option) => option.value === color);
      return {
        orderId,
        name: product.name,
        imageUrl: selectedColor?.imageUrl ?? product.imageUrl,
        unit: product.unit,
        size,
        color: selectedColor?.name ?? "Original",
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
      sessionId,
      subtotal,
      total: subtotal,
      status: "received",
      paymentStatus: "pending",
    });
    await tx.insert(orderItemsTable).values(items);
    await tx
      .update(shoppingSessionsTable)
      .set({ status: "checked_out", endedAt: new Date() })
      .where(eq(shoppingSessionsTable.id, sessionId));
    await tx.delete(cartItemsTable).where(eq(cartItemsTable.userId, userId));
    await tx
      .update(cartsTable)
      .set({ storeId: null, sessionId: null })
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

protectedRouter.get(
  "/orders/:orderId/exit-verifications",
  async (req, res): Promise<void> => {
    const params = GetOrderParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const userId = res.locals.userId as string;
    const [order] = await db
      .select({ id: ordersTable.id })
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
    const [verification] = await db
      .select()
      .from(exitVerificationsTable)
      .where(
        and(
          eq(exitVerificationsTable.orderId, order.id),
          eq(exitVerificationsTable.userId, userId),
        ),
      )
      .orderBy(desc(exitVerificationsTable.checkedAt))
      .limit(1);
    res.json(
      GetLatestExitVerificationResponse.parse({
        verification: verification
          ? {
              ...verification,
              checkedAt: verification.checkedAt.toISOString(),
            }
          : null,
      }),
    );
  },
);

protectedRouter.post(
  "/orders/:orderId/exit-verifications",
  async (req, res): Promise<void> => {
    const params = CreateExitVerificationParams.safeParse(req.params);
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
    const items = await db
      .select()
      .from(orderItemsTable)
      .where(eq(orderItemsTable.orderId, order.id));
    const verifiedItemCount = items.filter((item) => item.verifiedAt).length;
    let result:
      | "cleared"
      | "blocked_pending_payment"
      | "blocked_order_not_ready"
      | "blocked_unverified_products"
      | "blocked_missing_session";
    if (!order.sessionId) {
      result = "blocked_missing_session";
    } else if (!["ready", "completed"].includes(order.status)) {
      result = "blocked_order_not_ready";
    } else if (verifiedItemCount !== items.length) {
      result = "blocked_unverified_products";
    } else if (order.paymentStatus !== "paid") {
      result = "blocked_pending_payment";
    } else {
      result = "cleared";
    }
    const id = randomUUID();
    const [verification] = await db
      .insert(exitVerificationsTable)
      .values({
        id,
        sessionId: order.sessionId,
        orderId: order.id,
        userId,
        result,
        orderStatus: order.status,
        paymentStatus: order.paymentStatus,
        verifiedItemCount,
        totalItemCount: items.length,
      })
      .returning();
    res.status(201).json(
      CreateExitVerificationResponse.parse({
        ...verification,
        checkedAt: verification.checkedAt.toISOString(),
      }),
    );
  },
);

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
