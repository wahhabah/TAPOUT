import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  GetProductParams,
  GetProductResponse,
  GetStoreParams,
  GetStoreResponse,
  ListProductsQueryParams,
  ListProductsResponse,
  ListStoresQueryParams,
  ListStoresResponse,
} from "@workspace/api-zod";
import { db, productsTable, storesTable } from "@workspace/db";

const router: IRouter = Router();
const apparelStoreFilter = sql`lower(${storesTable.category}) IN ('menswear', 'fashion', 'clothing', 'apparel', 'sneakers')`;

function publicProduct(
  product: typeof productsTable.$inferSelect,
) {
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

router.get("/stores", async (req, res): Promise<void> => {
  const parsed = ListStoresQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { search, category } = parsed.data;
  const clauses = [apparelStoreFilter];
  if (search) {
    clauses.push(
      or(
        ilike(storesTable.name, `%${search}%`),
        ilike(storesTable.category, `%${search}%`),
        ilike(storesTable.description, `%${search}%`),
      )!,
    );
  }
  if (category && category !== "All") {
    clauses.push(eq(storesTable.category, category));
  }

  const stores = await db
    .select()
    .from(storesTable)
    .where(clauses.length ? and(...clauses) : undefined)
    .orderBy(
      sql`CASE WHEN lower(${storesTable.category}) = 'menswear' THEN 0 WHEN lower(${storesTable.category}) IN ('fashion', 'clothing', 'apparel') THEN 1 WHEN lower(${storesTable.category}) = 'sneakers' THEN 2 ELSE 3 END`,
      asc(storesTable.name),
    );
  res.json(ListStoresResponse.parse(stores));
});

router.get("/stores/:storeId", async (req, res): Promise<void> => {
  const params = GetStoreParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [store] = await db
    .select()
    .from(storesTable)
    .where(and(eq(storesTable.id, params.data.storeId), apparelStoreFilter))
    .limit(1);
  if (!store) {
    res.status(404).json({ error: "Store not found" });
    return;
  }
  res.json(GetStoreResponse.parse(store));
});

router.get("/products", async (req, res): Promise<void> => {
  const parsed = ListProductsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { storeId, search, category, gender, sort } = parsed.data;
  const apparelStoreIds = db
    .select({ id: storesTable.id })
    .from(storesTable)
    .where(apparelStoreFilter);
  const clauses = [
    eq(productsTable.storeId, storeId),
    inArray(productsTable.storeId, apparelStoreIds),
  ];
  if (search) {
    clauses.push(
      or(
        ilike(productsTable.name, `%${search}%`),
        ilike(productsTable.category, `%${search}%`),
        ilike(productsTable.description, `%${search}%`),
      )!,
    );
  }
  if (category && category !== "All") {
    clauses.push(eq(productsTable.category, category));
  }
  if (gender === "men" || gender === "women") {
    clauses.push(inArray(productsTable.gender, [gender, "unisex"]));
  }

  const ordering =
    sort === "price-asc"
      ? asc(productsTable.priceCents)
      : sort === "price-desc"
        ? desc(productsTable.priceCents)
        : sort === "name"
          ? asc(productsTable.name)
          : desc(productsTable.featured);
  const products = await db
    .select()
    .from(productsTable)
    .where(and(...clauses))
    .orderBy(ordering);
  res.json(ListProductsResponse.parse(products.map(publicProduct)));
});

router.get("/products/:productId", async (req, res): Promise<void> => {
  const params = GetProductParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const apparelStoreIds = db
    .select({ id: storesTable.id })
    .from(storesTable)
    .where(apparelStoreFilter);
  const [product] = await db
    .select()
    .from(productsTable)
    .where(
      and(
        eq(productsTable.id, params.data.productId),
        inArray(productsTable.storeId, apparelStoreIds),
      ),
    )
    .limit(1);
  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  res.json(GetProductResponse.parse(publicProduct(product)));
});

export default router;
