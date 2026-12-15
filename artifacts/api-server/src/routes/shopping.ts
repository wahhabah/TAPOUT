import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  ClearCartResponse,
  GetCartResponse,
  GetShoppingSummaryResponse,
  ListFavoritesResponse,
  RemoveCartItemParams,
  RemoveCartItemResponse,
  SelectCartStoreBody,
  SelectCartStoreResponse,
  ToggleFavoriteBody,
  ToggleFavoriteResponse,
  UpdateCartItemBody,
  UpdateCartItemParams,
  UpdateCartItemResponse,
  AddCartItemBody,
  AddCartItemResponse,
  ListShoppingSessionsResponse,
} from "@workspace/api-zod";
import {
  cartsTable,
  cartItemsTable,
  db,
  orderItemsTable,
  ordersTable,
  favoritesTable,
  productsTable,
  shoppingSessionsTable,
  storesTable,
} from "@workspace/db";
import { requireAuth } from "../middlewares/requireAuth";

const router: IRouter = Router();
const protectedRouter: IRouter = Router();
protectedRouter.use(requireAuth);
const apparelStoreCategories = new Set(["menswear", "fashion", "clothing", "apparel", "sneakers"]);

function isApparelStore(category: string) {
  return apparelStoreCategories.has(category.toLowerCase());
}

const apparelStoreFilter = sql`lower(${storesTable.category}) IN ('menswear', 'fashion', 'clothing', 'apparel', 'sneakers')`;

type CartDatabase = typeof db;

function createSessionNumber() {
  const date = new Date().toISOString().slice(2, 10).replaceAll("-", "");
  return `TS-${date}-${randomUUID().slice(0, 6).toUpperCase()}`;
}

async function ensureCart(database: CartDatabase, userId: string) {
  await database
    .insert(cartsTable)
    .values({ userId })
    .onConflictDoNothing({ target: cartsTable.userId });
  const [cart] = await database
    .select()
    .from(cartsTable)
    .where(eq(cartsTable.userId, userId))
    .limit(1);
  return cart;
}

async function cartPayload(database: CartDatabase, userId: string) {
  const cart = await ensureCart(database, userId);
  const store = cart.storeId
    ? (
        await database
          .select()
          .from(storesTable)
          .where(eq(storesTable.id, cart.storeId))
          .limit(1)
      )[0]
    : undefined;
  const [session] = cart.sessionId
    ? await database
        .select({ sessionNumber: shoppingSessionsTable.sessionNumber })
        .from(shoppingSessionsTable)
        .where(eq(shoppingSessionsTable.id, cart.sessionId))
        .limit(1)
    : [];
  const rows = await database
    .select({ product: productsTable, quantity: cartItemsTable.quantity, size: cartItemsTable.size, color: cartItemsTable.color })
    .from(cartItemsTable)
    .innerJoin(
      productsTable,
      eq(cartItemsTable.productId, productsTable.id),
    )
    .where(eq(cartItemsTable.userId, userId));
  const items = rows.map(({ product, quantity, size, color }) => {
    const price = product.priceCents / 100;
    return {
      product: {
        id: product.id,
        storeId: product.storeId,
        name: product.name,
        category: product.category,
        gender: (product.gender === "women" || product.gender === "unisex" ? product.gender : "men") as "men" | "women" | "unisex",
        description: product.description,
        imageUrl: product.imageUrl,
        colorOptions: product.colorOptions.length
          ? product.colorOptions
          : [{ value: "original", name: "Original", hex: "#8A8A84", imageUrl: product.imageUrl }],
        price,
        unit: product.unit,
        featured: product.featured,
        inStock: product.inStock,
        specifications: product.specifications,
        sizes: product.sizes,
      },
      quantity,
      size,
      color,
      lineTotal: Math.round(price * quantity * 100) / 100,
    };
  });
  const subtotal = Math.round(
    items.reduce((sum, item) => sum + item.lineTotal, 0) * 100,
  ) / 100;
  return {
    storeId: cart.storeId,
    storeName: store?.name ?? null,
    sessionId: cart.sessionId ?? null,
    sessionNumber: session?.sessionNumber ?? null,
    items,
    subtotal,
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
  };
}

protectedRouter.get("/shopping/summary", async (req, res): Promise<void> => {
  const userId = res.locals.userId as string;
  const cart = await ensureCart(db, userId);
  const [cartCounts, favoriteCounts] = await Promise.all([
    db
      .select({ count: sql<number>`coalesce(sum(${cartItemsTable.quantity}), 0)` })
      .from(cartItemsTable)
      .where(eq(cartItemsTable.userId, userId)),
    db
      .select({ count: sql<number>`count(*)` })
      .from(favoritesTable)
      .where(eq(favoritesTable.userId, userId)),
  ]);
  res.json(
    GetShoppingSummaryResponse.parse({
      cartCount: Number(cartCounts[0]?.count ?? 0),
      favoriteCount: Number(favoriteCounts[0]?.count ?? 0),
      activeStoreId: cart.storeId,
    }),
  );
});

protectedRouter.get("/shopping/sessions", async (req, res): Promise<void> => {
  const userId = res.locals.userId as string;
  const rows = await db
    .select({
      id: shoppingSessionsTable.id,
      sessionNumber: shoppingSessionsTable.sessionNumber,
      storeId: shoppingSessionsTable.storeId,
      storeName: storesTable.name,
      status: shoppingSessionsTable.status,
      startedAt: shoppingSessionsTable.startedAt,
      endedAt: shoppingSessionsTable.endedAt,
      orderId: ordersTable.id,
      orderItemCount: sql<number>`coalesce(sum(${orderItemsTable.quantity}), 0)`,
    })
    .from(shoppingSessionsTable)
    .innerJoin(storesTable, eq(shoppingSessionsTable.storeId, storesTable.id))
    .leftJoin(ordersTable, eq(ordersTable.sessionId, shoppingSessionsTable.id))
    .leftJoin(orderItemsTable, eq(orderItemsTable.orderId, ordersTable.id))
    .where(eq(shoppingSessionsTable.userId, userId))
    .groupBy(
      shoppingSessionsTable.id,
      shoppingSessionsTable.sessionNumber,
      shoppingSessionsTable.storeId,
      storesTable.name,
      shoppingSessionsTable.status,
      shoppingSessionsTable.startedAt,
      shoppingSessionsTable.endedAt,
      ordersTable.id,
    )
    .orderBy(desc(shoppingSessionsTable.startedAt));
  const [cartCount] = await db
    .select({
      count: sql<number>`coalesce(sum(${cartItemsTable.quantity}), 0)`,
    })
    .from(cartItemsTable)
    .where(eq(cartItemsTable.userId, userId));
  res.json(
    ListShoppingSessionsResponse.parse(
      rows.map((row) => ({
        id: row.id,
        sessionNumber: row.sessionNumber,
        storeId: row.storeId,
        storeName: row.storeName,
        status: row.status,
        startedAt: row.startedAt.toISOString(),
        endedAt: row.endedAt?.toISOString() ?? null,
        orderId: row.orderId,
        itemCount:
          row.status === "active"
            ? Number(cartCount?.count ?? 0)
            : Number(row.orderItemCount ?? 0),
      })),
    ),
  );
});

protectedRouter.get("/shopping/favorites", async (req, res): Promise<void> => {
  const userId = res.locals.userId as string;
  const favorites = await db
    .select()
    .from(favoritesTable)
    .where(eq(favoritesTable.userId, userId));
  const storeIds = favorites
    .filter((item) => item.targetType === "store")
    .map((item) => item.targetId);
  const productIds = favorites
    .filter((item) => item.targetType === "product")
    .map((item) => item.targetId);
  const [stores, products] = await Promise.all([
    storeIds.length
      ? db
          .select()
          .from(storesTable)
          .where(and(inArray(storesTable.id, storeIds), apparelStoreFilter))
      : Promise.resolve([]),
    productIds.length
      ? db
          .select()
          .from(productsTable)
          .where(
            and(
              inArray(productsTable.id, productIds),
              inArray(
                productsTable.storeId,
                db
                  .select({ id: storesTable.id })
                  .from(storesTable)
                  .where(apparelStoreFilter),
              ),
            ),
          )
      : Promise.resolve([]),
  ]);
  res.json(
    ListFavoritesResponse.parse({
      stores,
      products: products.map((product) => ({
        id: product.id,
        storeId: product.storeId,
        name: product.name,
        category: product.category,
        gender: (product.gender === "women" || product.gender === "unisex" ? product.gender : "men") as "men" | "women" | "unisex",
        description: product.description,
        imageUrl: product.imageUrl,
        colorOptions: product.colorOptions.length
          ? product.colorOptions
          : [{ value: "original", name: "Original", hex: "#8A8A84", imageUrl: product.imageUrl }],
        price: product.priceCents / 100,
        unit: product.unit,
        featured: product.featured,
        inStock: product.inStock,
        specifications: product.specifications,
        sizes: product.sizes,
      })),
    }),
  );
});

protectedRouter.post("/shopping/favorites/toggle", async (req, res): Promise<void> => {
  const userId = res.locals.userId as string;
  const parsed = ToggleFavoriteBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { targetType, targetId } = parsed.data;
  const targetExists =
    targetType === "store"
      ? Boolean(
          (
            await db
              .select({ id: storesTable.id })
              .from(storesTable)
              .where(and(eq(storesTable.id, targetId), apparelStoreFilter))
              .limit(1)
          )[0],
        )
      : Boolean(
          (
            await db
              .select({ id: productsTable.id })
              .from(productsTable)
              .where(
                and(
                  eq(productsTable.id, targetId),
                  inArray(
                    productsTable.storeId,
                    db
                      .select({ id: storesTable.id })
                      .from(storesTable)
                      .where(apparelStoreFilter),
                  ),
                ),
              )
              .limit(1)
          )[0],
        );
  if (!targetExists) {
    res.status(404).json({ error: "Favorite item not found" });
    return;
  }
  const existing = await db
    .select({ id: favoritesTable.id })
    .from(favoritesTable)
    .where(
      and(
        eq(favoritesTable.userId, userId),
        eq(favoritesTable.targetType, targetType),
        eq(favoritesTable.targetId, targetId),
      ),
    )
    .limit(1);
  if (existing[0]) {
    await db.delete(favoritesTable).where(eq(favoritesTable.id, existing[0].id));
    res.json(ToggleFavoriteResponse.parse({ saved: false }));
    return;
  }
  await db
    .insert(favoritesTable)
    .values({ userId, targetType, targetId })
    .onConflictDoNothing();
  res.json(ToggleFavoriteResponse.parse({ saved: true }));
});

protectedRouter.get("/shopping/cart", async (req, res): Promise<void> => {
  const cart = await cartPayload(db, res.locals.userId as string);
  res.json(GetCartResponse.parse(cart));
});

protectedRouter.delete("/shopping/cart", async (req, res): Promise<void> => {
  const userId = res.locals.userId as string;
  await db.transaction(async (tx) => {
    const [cart] = await tx
      .select()
      .from(cartsTable)
      .where(eq(cartsTable.userId, userId))
      .for("update")
      .limit(1);
    if (cart?.sessionId) {
      await tx
        .update(shoppingSessionsTable)
        .set({ status: "abandoned", endedAt: new Date() })
        .where(
          and(
            eq(shoppingSessionsTable.id, cart.sessionId),
            eq(shoppingSessionsTable.status, "active"),
          ),
        );
    }
    await tx.delete(cartItemsTable).where(eq(cartItemsTable.userId, userId));
    await tx
      .update(cartsTable)
      .set({ storeId: null, sessionId: null })
      .where(eq(cartsTable.userId, userId));
  });
  res.json(ClearCartResponse.parse(await cartPayload(db, userId)));
});

protectedRouter.put("/shopping/cart/store", async (req, res): Promise<void> => {
  const userId = res.locals.userId as string;
  const parsed = SelectCartStoreBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [store] = await db
    .select()
    .from(storesTable)
    .where(eq(storesTable.id, parsed.data.storeId))
    .limit(1);
  if (
    !store ||
    store.status !== "supported" ||
    !isApparelStore(store.category)
  ) {
    res.status(404).json({ error: "This store is not available yet" });
    return;
  }
  await ensureCart(db, userId);
  const switched = await db.transaction(async (tx) => {
    const [cart] = await tx
      .select()
      .from(cartsTable)
      .where(eq(cartsTable.userId, userId))
      .for("update")
      .limit(1);
    const [item] = await tx
      .select({ id: cartItemsTable.id })
      .from(cartItemsTable)
      .where(eq(cartItemsTable.userId, userId))
      .limit(1);
    if (cart?.storeId && cart.storeId !== store.id && item) return false;
    let sessionId = cart?.sessionId ?? null;
    if (sessionId && cart?.storeId !== store.id) {
      await tx
        .update(shoppingSessionsTable)
        .set({ status: "abandoned", endedAt: new Date() })
        .where(
          and(
            eq(shoppingSessionsTable.id, sessionId),
            eq(shoppingSessionsTable.status, "active"),
          ),
        );
      sessionId = null;
    }
    if (!sessionId) {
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
        sessionId = activeSession.id;
      } else {
        if (activeSession) {
          await tx
            .update(shoppingSessionsTable)
            .set({ status: "abandoned", endedAt: new Date() })
            .where(eq(shoppingSessionsTable.id, activeSession.id));
        }
        sessionId = randomUUID();
        await tx.insert(shoppingSessionsTable).values({
          id: sessionId,
          sessionNumber: createSessionNumber(),
          userId,
          storeId: store.id,
        });
      }
    }
    await tx
      .update(cartsTable)
      .set({ storeId: store.id, sessionId })
      .where(eq(cartsTable.userId, userId));
    return true;
  });
  if (!switched) {
    res.status(409).json({ error: "Clear your current cart before switching stores" });
    return;
  }
  res.json(
    SelectCartStoreResponse.parse(await cartPayload(db, userId)),
  );
});

protectedRouter.post("/shopping/cart/items", async (req, res): Promise<void> => {
  const userId = res.locals.userId as string;
  const parsed = AddCartItemBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [product] = await db
    .select()
    .from(productsTable)
    .where(eq(productsTable.id, parsed.data.productId))
    .limit(1);
  const [store] = product
    ? await db
        .select({ category: storesTable.category })
        .from(storesTable)
        .where(eq(storesTable.id, product.storeId))
        .limit(1)
    : [];
  if (!product || !product.inStock || !store || !isApparelStore(store.category)) {
    res.status(404).json({ error: "Product is not available" });
    return;
  }
  if (!product.sizes.includes(parsed.data.size)) {
    res.status(400).json({ error: "The selected size is not available for this product" });
    return;
  }
  const colorOptions = product.colorOptions.length
    ? product.colorOptions
    : [{ value: "original", name: "Original", hex: "#8A8A84", imageUrl: product.imageUrl }];
  if (!colorOptions.some((option) => option.value === parsed.data.color)) {
    res.status(400).json({ error: "The selected color is not available for this product" });
    return;
  }
  await ensureCart(db, userId);
  const added = await db.transaction(async (tx) => {
    const [cart] = await tx
      .select()
      .from(cartsTable)
      .where(eq(cartsTable.userId, userId))
      .for("update")
      .limit(1);
    if (!cart) return false;
    const items = await tx
      .select({ product: productsTable })
      .from(cartItemsTable)
      .innerJoin(
        productsTable,
        eq(cartItemsTable.productId, productsTable.id),
      )
      .where(eq(cartItemsTable.userId, userId));
    const hasDifferentStoreItem = items.some(
      ({ product: current }) => current.storeId !== product.storeId,
    );
    if (
      (cart.storeId && cart.storeId !== product.storeId && items.length > 0) ||
      hasDifferentStoreItem
    ) {
      return false;
    }
    let sessionId = cart.sessionId;
    if (sessionId && cart.storeId !== product.storeId) {
      await tx
        .update(shoppingSessionsTable)
        .set({ status: "abandoned", endedAt: new Date() })
        .where(
          and(
            eq(shoppingSessionsTable.id, sessionId),
            eq(shoppingSessionsTable.status, "active"),
          ),
        );
      sessionId = null;
    }
    if (!sessionId) {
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
      if (activeSession?.storeId === product.storeId) {
        sessionId = activeSession.id;
      } else {
        if (activeSession) {
          await tx
            .update(shoppingSessionsTable)
            .set({ status: "abandoned", endedAt: new Date() })
            .where(eq(shoppingSessionsTable.id, activeSession.id));
        }
        sessionId = randomUUID();
        await tx.insert(shoppingSessionsTable).values({
          id: sessionId,
          sessionNumber: createSessionNumber(),
          userId,
          storeId: product.storeId,
        });
      }
    }
    await tx
      .update(cartsTable)
      .set({ storeId: product.storeId, sessionId })
      .where(eq(cartsTable.userId, userId));
    await tx
      .insert(cartItemsTable)
      .values({
        userId,
        productId: product.id,
        size: parsed.data.size,
        color: parsed.data.color,
        quantity: parsed.data.quantity,
      })
      .onConflictDoUpdate({
        target: [
          cartItemsTable.userId,
          cartItemsTable.productId,
          cartItemsTable.size,
          cartItemsTable.color,
        ],
        set: {
          quantity: sql`${cartItemsTable.quantity} + ${parsed.data.quantity}`,
        },
      });
    return true;
  });
  if (!added) {
    res.status(409).json({ error: "Your cart belongs to another store" });
    return;
  }
  res.json(AddCartItemResponse.parse(await cartPayload(db, userId)));
});

protectedRouter.patch(
  "/shopping/cart/items/:productId/:size/:color",
  async (req, res): Promise<void> => {
    const params = UpdateCartItemParams.safeParse(req.params);
    const body = UpdateCartItemBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const userId = res.locals.userId as string;
    if (body.data.quantity === 0) {
      await db
        .delete(cartItemsTable)
        .where(
          and(
            eq(cartItemsTable.userId, userId),
            eq(cartItemsTable.productId, params.data.productId),
            eq(cartItemsTable.size, params.data.size),
            eq(cartItemsTable.color, params.data.color),
          ),
        );
    } else {
      await db
        .update(cartItemsTable)
        .set({ quantity: body.data.quantity })
        .where(
          and(
            eq(cartItemsTable.userId, userId),
            eq(cartItemsTable.productId, params.data.productId),
            eq(cartItemsTable.size, params.data.size),
            eq(cartItemsTable.color, params.data.color),
          ),
        );
    }
    res.json(
      UpdateCartItemResponse.parse(await cartPayload(db, userId)),
    );
  },
);

protectedRouter.delete(
  "/shopping/cart/items/:productId/:size/:color",
  async (req, res): Promise<void> => {
    const params = RemoveCartItemParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const userId = res.locals.userId as string;
    await db
      .delete(cartItemsTable)
      .where(
        and(
          eq(cartItemsTable.userId, userId),
          eq(cartItemsTable.productId, params.data.productId),
          eq(cartItemsTable.size, params.data.size),
          eq(cartItemsTable.color, params.data.color),
        ),
      );
    res.json(
      RemoveCartItemResponse.parse(await cartPayload(db, userId)),
    );
  },
);

router.use(protectedRouter);
export default router;
