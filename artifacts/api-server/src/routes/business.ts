import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  AssignBusinessMembershipBody,
  AssignBusinessMembershipResponse,
  CreateBusinessProductBody,
  CreateBusinessProductParams,
  CreateBusinessProductResponse,
  GetBusinessDashboardResponse,
  ListBusinessMembershipsResponse,
  ListBusinessOrdersParams,
  ListBusinessOrdersResponse,
  ListBusinessProductsParams,
  ListBusinessProductsResponse,
  RemoveBusinessMembershipParams,
  UpdateBusinessOrderBody,
  UpdateBusinessOrderItemBody,
  UpdateBusinessOrderItemParams,
  UpdateBusinessOrderItemResponse,
  UpdateBusinessOrderParams,
  UpdateBusinessOrderResponse,
  UpdateBusinessProductBody,
  UpdateBusinessProductParams,
  UpdateBusinessProductResponse,
} from "@workspace/api-zod";
import {
  businessMembershipsTable,
  db,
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

type StoreRole = "owner" | "staff";

function isPlatformAdmin(userId: string) {
  const allowlist = (process.env.TAPOUT_BUSINESS_ADMIN_USER_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  return allowlist.includes(userId);
}

async function getStoreRole(userId: string, storeId: string) {
  const [membership] = await db
    .select({ role: businessMembershipsTable.role })
    .from(businessMembershipsTable)
    .where(
      and(
        eq(businessMembershipsTable.userId, userId),
        eq(businessMembershipsTable.storeId, storeId),
      ),
    )
    .limit(1);
  return membership?.role as StoreRole | undefined;
}

function publicProduct(product: typeof productsTable.$inferSelect) {
  return {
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
  };
}

async function businessOrderPayload(orderId: string) {
  const [order] = await db
    .select()
    .from(ordersTable)
    .where(eq(ordersTable.id, orderId))
    .limit(1);
  if (!order) return null;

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
    customerId: order.userId,
    sessionNumber: session?.sessionNumber ?? null,
    status: order.status,
    paymentStatus: order.paymentStatus,
    total: order.total,
    createdAt: order.createdAt.toISOString(),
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
  };
}

protectedRouter.get("/business/stores", async (req, res): Promise<void> => {
  const userId = res.locals.userId as string;
  const rows = await db
    .select({ role: businessMembershipsTable.role, store: storesTable })
    .from(businessMembershipsTable)
    .innerJoin(
      storesTable,
      eq(businessMembershipsTable.storeId, storesTable.id),
    )
    .where(eq(businessMembershipsTable.userId, userId))
    .orderBy(desc(businessMembershipsTable.createdAt));
  res.json(
    GetBusinessDashboardResponse.parse({
      isPlatformAdmin: isPlatformAdmin(userId),
      stores: rows,
    }),
  );
});

protectedRouter.get(
  "/business/admin/memberships",
  async (req, res): Promise<void> => {
    const userId = res.locals.userId as string;
    if (!isPlatformAdmin(userId)) {
      res.status(403).json({ error: "Platform administrator access required" });
      return;
    }
    const memberships = await db
      .select({
        id: businessMembershipsTable.id,
        storeId: businessMembershipsTable.storeId,
        storeName: storesTable.name,
        userId: businessMembershipsTable.userId,
        role: businessMembershipsTable.role,
        grantedBy: businessMembershipsTable.grantedBy,
        createdAt: businessMembershipsTable.createdAt,
      })
      .from(businessMembershipsTable)
      .innerJoin(
        storesTable,
        eq(businessMembershipsTable.storeId, storesTable.id),
      )
      .orderBy(desc(businessMembershipsTable.createdAt));
    res.json(ListBusinessMembershipsResponse.parse(memberships));
  },
);

protectedRouter.post(
  "/business/admin/memberships",
  async (req, res): Promise<void> => {
    const adminId = res.locals.userId as string;
    if (!isPlatformAdmin(adminId)) {
      res.status(403).json({ error: "Platform administrator access required" });
      return;
    }
    const parsed = AssignBusinessMembershipBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const [store] = await db
      .select({ id: storesTable.id, name: storesTable.name })
      .from(storesTable)
      .where(eq(storesTable.id, parsed.data.storeId))
      .limit(1);
    if (!store) {
      res.status(404).json({ error: "Store not found" });
      return;
    }
    const [existing] = await db
      .select()
      .from(businessMembershipsTable)
      .where(
        and(
          eq(businessMembershipsTable.storeId, store.id),
          eq(businessMembershipsTable.userId, parsed.data.userId),
        ),
      )
      .limit(1);
    if (existing?.role === "owner" && parsed.data.role === "staff") {
      const owners = await db
        .select({ id: businessMembershipsTable.id })
        .from(businessMembershipsTable)
        .where(
          and(
            eq(businessMembershipsTable.storeId, store.id),
            eq(businessMembershipsTable.role, "owner"),
          ),
        );
      if (owners.length <= 1) {
        res.status(409).json({ error: "A store must retain at least one owner" });
        return;
      }
    }
    const [membership] = await db
      .insert(businessMembershipsTable)
      .values({
        storeId: store.id,
        userId: parsed.data.userId,
        role: parsed.data.role,
        grantedBy: adminId,
      })
      .onConflictDoUpdate({
        target: [
          businessMembershipsTable.storeId,
          businessMembershipsTable.userId,
        ],
        set: {
          role: parsed.data.role,
          grantedBy: adminId,
          updatedAt: new Date(),
        },
      })
      .returning();
    res.status(201).json(
      AssignBusinessMembershipResponse.parse({
        ...membership,
        storeName: store.name,
      }),
    );
  },
);

protectedRouter.delete(
  "/business/admin/memberships/:membershipId",
  async (req, res): Promise<void> => {
    const adminId = res.locals.userId as string;
    if (!isPlatformAdmin(adminId)) {
      res.status(403).json({ error: "Platform administrator access required" });
      return;
    }
    const parsed = RemoveBusinessMembershipParams.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const [membership] = await db
      .select()
      .from(businessMembershipsTable)
      .where(eq(businessMembershipsTable.id, parsed.data.membershipId))
      .limit(1);
    if (!membership) {
      res.status(404).json({ error: "Membership not found" });
      return;
    }
    if (membership.role === "owner") {
      const owners = await db
        .select({ id: businessMembershipsTable.id })
        .from(businessMembershipsTable)
        .where(
          and(
            eq(businessMembershipsTable.storeId, membership.storeId),
            eq(businessMembershipsTable.role, "owner"),
          ),
        );
      if (owners.length <= 1) {
        res.status(409).json({ error: "A store must retain at least one owner" });
        return;
      }
    }
    const [removed] = await db
      .delete(businessMembershipsTable)
      .where(eq(businessMembershipsTable.id, parsed.data.membershipId))
      .returning({ id: businessMembershipsTable.id });
    if (!removed) {
      res.status(404).json({ error: "Membership not found" });
      return;
    }
    res.sendStatus(204);
  },
);

protectedRouter.get(
  "/business/stores/:storeId/products",
  async (req, res): Promise<void> => {
    const params = ListBusinessProductsParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const role = await getStoreRole(
      res.locals.userId as string,
      params.data.storeId,
    );
    if (!role) {
      res.status(403).json({ error: "Store membership required" });
      return;
    }
    const products = await db
      .select()
      .from(productsTable)
      .where(eq(productsTable.storeId, params.data.storeId))
      .orderBy(productsTable.name);
    res.json(ListBusinessProductsResponse.parse(products.map(publicProduct)));
  },
);

protectedRouter.post(
  "/business/stores/:storeId/products",
  async (req, res): Promise<void> => {
    const params = CreateBusinessProductParams.safeParse(req.params);
    const body = CreateBusinessProductBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const userId = res.locals.userId as string;
    const role = await getStoreRole(userId, params.data.storeId);
    if (role !== "owner") {
      res.status(403).json({ error: "Store owner membership required" });
      return;
    }
    const [store] = await db
      .select({ id: storesTable.id })
      .from(storesTable)
      .where(eq(storesTable.id, params.data.storeId))
      .limit(1);
    if (!store) {
      res.status(404).json({ error: "Store not found" });
      return;
    }
    const [product] = await db
      .insert(productsTable)
      .values({
        id: randomUUID(),
        storeId: store.id,
        name: body.data.name.trim(),
        category: body.data.category.trim(),
        gender: body.data.gender ?? "men",
        description: body.data.description,
        imageUrl: body.data.imageUrl.trim(),
        priceCents: Math.round(body.data.price * 100),
        unit: body.data.unit.trim(),
        featured: body.data.featured ?? false,
        inStock: body.data.inStock ?? true,
        specifications: body.data.specifications ?? [],
        sizes: body.data.sizes,
        colorOptions: body.data.colorOptions ?? [
          {
            value: "original",
            name: "Original",
            hex: "#8A8A84",
            imageUrl: body.data.imageUrl.trim(),
          },
        ],
      })
      .returning();
    await db
      .update(storesTable)
      .set({ productCount: sql`${storesTable.productCount} + 1` })
      .where(eq(storesTable.id, store.id));
    res.status(201).json(CreateBusinessProductResponse.parse(publicProduct(product)));
  },
);

protectedRouter.patch(
  "/business/stores/:storeId/products/:productId",
  async (req, res): Promise<void> => {
    const params = UpdateBusinessProductParams.safeParse(req.params);
    const body = UpdateBusinessProductBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!body.success || Object.keys(body.data ?? {}).length === 0) {
      res.status(400).json({
        error: body.success ? "At least one product field is required" : body.error.message,
      });
      return;
    }
    const userId = res.locals.userId as string;
    const role = await getStoreRole(userId, params.data.storeId);
    if (role !== "owner") {
      res.status(403).json({ error: "Store owner membership required" });
      return;
    }
    const [existingProduct] = await db
      .select()
      .from(productsTable)
      .where(
        and(
          eq(productsTable.id, params.data.productId),
          eq(productsTable.storeId, params.data.storeId),
        ),
      )
      .limit(1);
    const updatedImageUrl = body.data.imageUrl?.trim();
    const patch = {
      ...body.data,
      ...(body.data.name !== undefined ? { name: body.data.name.trim() } : {}),
      ...(body.data.category !== undefined
        ? { category: body.data.category.trim() }
        : {}),
      ...(body.data.imageUrl !== undefined
        ? { imageUrl: body.data.imageUrl.trim() }
        : {}),
      ...(body.data.unit !== undefined ? { unit: body.data.unit.trim() } : {}),
      ...(body.data.price !== undefined
        ? { priceCents: Math.round(body.data.price * 100) }
        : {}),
      ...(body.data.colorOptions === undefined &&
      updatedImageUrl !== undefined &&
      existingProduct
        ? {
            colorOptions: existingProduct.colorOptions.map((option, index) =>
              index === 0 ? { ...option, imageUrl: updatedImageUrl } : option,
            ),
          }
        : {}),
    };
    delete (patch as Partial<typeof body.data>).price;
    const [product] = await db
      .update(productsTable)
      .set(patch)
      .where(
        and(
          eq(productsTable.id, params.data.productId),
          eq(productsTable.storeId, params.data.storeId),
        ),
      )
      .returning();
    if (!product) {
      res.status(404).json({ error: "Product not found" });
      return;
    }
    res.json(UpdateBusinessProductResponse.parse(publicProduct(product)));
  },
);

protectedRouter.get(
  "/business/stores/:storeId/orders",
  async (req, res): Promise<void> => {
    const params = ListBusinessOrdersParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const role = await getStoreRole(
      res.locals.userId as string,
      params.data.storeId,
    );
    if (!role) {
      res.status(403).json({ error: "Store membership required" });
      return;
    }
    const orders = await db
      .select({ id: ordersTable.id })
      .from(ordersTable)
      .where(eq(ordersTable.storeId, params.data.storeId))
      .orderBy(desc(ordersTable.createdAt));
    const payloads = await Promise.all(
      orders.map(({ id }) => businessOrderPayload(id)),
    );
    res.json(ListBusinessOrdersResponse.parse(payloads.filter(Boolean)));
  },
);

protectedRouter.patch(
  "/business/orders/:orderId",
  async (req, res): Promise<void> => {
    const params = UpdateBusinessOrderParams.safeParse(req.params);
    const body = UpdateBusinessOrderBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const [order] = await db
      .select()
      .from(ordersTable)
      .where(eq(ordersTable.id, params.data.orderId))
      .limit(1);
    if (!order) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    const userId = res.locals.userId as string;
    const role = await getStoreRole(userId, order.storeId);
    if (!role) {
      res.status(403).json({ error: "Store membership required" });
      return;
    }
    const allowedNext: Record<string, string[]> = {
      received: ["preparing"],
      preparing: ["ready"],
      ready: ["completed"],
      completed: [],
    };
    if (
      body.data.status !== order.status &&
      !allowedNext[order.status]?.includes(body.data.status)
    ) {
      res.status(409).json({ error: "Order status cannot move backwards" });
      return;
    }
    if (body.data.status === "ready" || body.data.status === "completed") {
      const items = await db
        .select()
        .from(orderItemsTable)
        .where(eq(orderItemsTable.orderId, order.id));
      if (items.some((item) => !item.verifiedAt)) {
        res.status(409).json({ error: "Verify every product before advancing this order" });
        return;
      }
    }
    if (body.data.status === "completed" && order.paymentStatus !== "paid") {
      res.status(409).json({ error: "Payment must be confirmed before completing the order" });
      return;
    }
    await db
      .update(ordersTable)
      .set({ status: body.data.status })
      .where(eq(ordersTable.id, order.id));
    const payload = await businessOrderPayload(order.id);
    if (!payload) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    res.json(UpdateBusinessOrderResponse.parse(payload));
  },
);

protectedRouter.patch(
  "/business/orders/:orderId/items/:itemId",
  async (req, res): Promise<void> => {
    const params = UpdateBusinessOrderItemParams.safeParse(req.params);
    const body = UpdateBusinessOrderItemBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const [order] = await db
      .select()
      .from(ordersTable)
      .where(eq(ordersTable.id, params.data.orderId))
      .limit(1);
    if (!order) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    const userId = res.locals.userId as string;
    const role = await getStoreRole(userId, order.storeId);
    if (!role) {
      res.status(403).json({ error: "Store membership required" });
      return;
    }
    if (order.status === "completed") {
      res.status(409).json({ error: "Completed orders cannot be changed" });
      return;
    }
    const [item] = await db
      .update(orderItemsTable)
      .set({
        verifiedAt: body.data.verified ? new Date() : null,
        verifiedByUserId: body.data.verified ? userId : null,
      })
      .where(
        and(
          eq(orderItemsTable.id, params.data.itemId),
          eq(orderItemsTable.orderId, order.id),
        ),
      )
      .returning();
    if (!item) {
      res.status(404).json({ error: "Order item not found" });
      return;
    }
    if (!body.data.verified && order.status === "ready") {
      await db
        .update(ordersTable)
        .set({ status: "preparing" })
        .where(eq(ordersTable.id, order.id));
    }
    res.json(
      UpdateBusinessOrderItemResponse.parse({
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
      }),
    );
  },
);

router.use(protectedRouter);
export default router;
