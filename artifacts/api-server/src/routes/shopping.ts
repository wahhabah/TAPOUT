import { and, eq, inArray, sql } from "drizzle-orm";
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
} from "@workspace/api-zod";
import {
  cartsTable,
  cartItemsTable,
  db,
  favoritesTable,
  productsTable,
  storesTable,
} from "@workspace/db";
import { requireAuth } from "../middlewares/requireAuth";

const router: IRouter = Router();
const protectedRouter: IRouter = Router();
protectedRouter.use(requireAuth);

type CartDatabase = typeof db;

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
  const rows = await database
    .select({ product: productsTable, quantity: cartItemsTable.quantity })
    .from(cartItemsTable)
    .innerJoin(
      productsTable,
      eq(cartItemsTable.productId, productsTable.id),
    )
    .where(eq(cartItemsTable.userId, userId));
  const items = rows.map(({ product, quantity }) => {
    const price = product.priceCents / 100;
    return {
      product: {
        id: product.id,
        storeId: product.storeId,
        name: product.name,
        category: product.category,
        description: product.description,
        imageUrl: product.imageUrl,
        price,
        unit: product.unit,
        featured: product.featured,
        inStock: product.inStock,
        specifications: product.specifications,
      },
      quantity,
      lineTotal: Math.round(price * quantity * 100) / 100,
    };
  });
  const subtotal = Math.round(
    items.reduce((sum, item) => sum + item.lineTotal, 0) * 100,
  ) / 100;
  return {
    storeId: cart.storeId,
    storeName: store?.name ?? null,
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
      ? db.select().from(storesTable).where(inArray(storesTable.id, storeIds))
      : Promise.resolve([]),
    productIds.length
      ? db.select().from(productsTable).where(inArray(productsTable.id, productIds))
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
        description: product.description,
        imageUrl: product.imageUrl,
        price: product.priceCents / 100,
        unit: product.unit,
        featured: product.featured,
        inStock: product.inStock,
        specifications: product.specifications,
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
              .where(eq(storesTable.id, targetId))
              .limit(1)
          )[0],
        )
      : Boolean(
          (
            await db
              .select({ id: productsTable.id })
              .from(productsTable)
              .where(eq(productsTable.id, targetId))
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
  await db.delete(cartItemsTable).where(eq(cartItemsTable.userId, userId));
  await db
    .update(cartsTable)
    .set({ storeId: null })
    .where(eq(cartsTable.userId, userId));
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
  if (!store || store.status !== "supported") {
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
    await tx
      .update(cartsTable)
      .set({ storeId: store.id })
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
  if (!product || !product.inStock) {
    res.status(404).json({ error: "Product is not available" });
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
    if (cart.storeId !== product.storeId) {
      await tx
        .update(cartsTable)
        .set({ storeId: product.storeId })
        .where(eq(cartsTable.userId, userId));
    }
    await tx
      .insert(cartItemsTable)
      .values({
        userId,
        productId: product.id,
        quantity: parsed.data.quantity,
      })
      .onConflictDoUpdate({
        target: [cartItemsTable.userId, cartItemsTable.productId],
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
  "/shopping/cart/items/:productId",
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
          ),
        );
    }
    res.json(
      UpdateCartItemResponse.parse(await cartPayload(db, userId)),
    );
  },
);

protectedRouter.delete(
  "/shopping/cart/items/:productId",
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
        ),
      );
    res.json(
      RemoveCartItemResponse.parse(await cartPayload(db, userId)),
    );
  },
);

router.use(protectedRouter);
export default router;
