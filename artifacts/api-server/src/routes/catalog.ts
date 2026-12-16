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
import { publicSupabase } from "../lib/supabase";

const router: IRouter = Router();
const supportedStoreCategories = new Set([
  "menswear", "fashion", "clothing", "apparel", "sneakers",
  "mugs", "books", "grocery", "groceries",
]);
const catalogPageSize = 500;
type StoreRow = {
  id: string;
  name: string;
  category: string;
  description: string;
  image_url: string;
  logo_text: string;
  status: string;
  location: string;
  rating: number;
  product_count: number;
};
type ProductRow = {
  id: string;
  store_id: string;
  name: string;
  category: string;
  gender: string;
  description: string;
  image_url: string;
  price_cents: number;
  unit: string;
  featured: boolean;
  in_stock: boolean;
  specifications: string[];
  sizes: string[];
  color_options: Array<{ value: string; name: string; hex: string; imageUrl: string }>;
};

const isSupportedStoreCategory = (category: string) =>
  supportedStoreCategories.has(category.toLowerCase());
const toStore = (row: StoreRow) => ({
  id: row.id,
  name: row.name,
  category: row.category,
  description: row.description,
  imageUrl: row.image_url,
  logoText: row.logo_text,
  status: row.status,
  location: row.location,
  rating: row.rating,
  productCount: row.product_count,
});
const toProduct = (row: ProductRow) => ({
  id: row.id,
  storeId: row.store_id,
  name: row.name,
  category: row.category,
  gender: (row.gender === "women" || row.gender === "unisex" ? row.gender : "men") as "men" | "women" | "unisex",
  description: row.description,
  imageUrl: row.image_url,
  colorOptions: row.color_options?.length
    ? row.color_options
    : [{ value: "original", name: "Original", hex: "#8A8A84", imageUrl: row.image_url }],
  price: row.price_cents / 100,
  unit: row.unit,
  featured: row.featured,
  inStock: row.in_stock,
  specifications: row.specifications ?? [],
  sizes: row.sizes ?? [],
});

async function loadStores(): Promise<StoreRow[]> {
  const { data, error } = await publicSupabase.from("stores").select("*");
  if (error) throw error;
  const stores = ((data ?? []) as StoreRow[]).filter((store) => isSupportedStoreCategory(store.category));
  const productCounts = new Map<string, number>();
  for (let offset = 0; ; offset += catalogPageSize) {
    const { data: products, error: productsError } = await publicSupabase
      .from("products")
      .select("id,store_id")
      .order("id")
      .range(offset, offset + catalogPageSize - 1);
    if (productsError) throw productsError;
    for (const product of products ?? []) {
      productCounts.set(product.store_id, (productCounts.get(product.store_id) ?? 0) + 1);
    }
    if ((products?.length ?? 0) < catalogPageSize) break;
  }
  return stores.map((store) => ({
    ...store,
    product_count: productCounts.get(store.id) ?? 0,
  }));
}

async function loadProducts(): Promise<ProductRow[]> {
  const products: ProductRow[] = [];
  for (let offset = 0; ; offset += catalogPageSize) {
    const { data, error } = await publicSupabase
      .from("products")
      .select("*")
      .order("id")
      .range(offset, offset + catalogPageSize - 1);
    if (error) throw error;
    products.push(...((data ?? []) as ProductRow[]));
    if ((data?.length ?? 0) < catalogPageSize) break;
  }
  return products;
}

router.get("/stores", async (req, res): Promise<void> => {
  const parsed = ListStoresQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { search, category } = parsed.data;
  const query = search?.toLocaleLowerCase();
  const stores = (await loadStores())
    .filter((store) => !category || category === "All" || store.category === category)
    .filter((store) => !query || `${store.name} ${store.category} ${store.description}`.toLocaleLowerCase().includes(query))
    .sort((a, b) => {
      const rank = (value: string) => {
        const category = value.toLowerCase();
        const priority = [
          "menswear", "fashion", "clothing", "apparel", "sneakers",
          "mugs", "books", "grocery", "groceries",
        ].indexOf(category);
        return priority < 0 ? 99 : priority;
      };
      return rank(a.category) - rank(b.category) || a.name.localeCompare(b.name);
    });
  res.json(ListStoresResponse.parse(stores.map(toStore)));
});

router.get("/stores/:storeId", async (req, res): Promise<void> => {
  const params = GetStoreParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const stores = await loadStores();
  const store = stores.find((row) => row.id === params.data.storeId);
  if (!store) {
    res.status(404).json({ error: "Store not found" });
    return;
  }
  res.json(GetStoreResponse.parse(toStore(store)));
});

router.get("/products", async (req, res): Promise<void> => {
  const parsed = ListProductsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { storeId, search, category, gender, sort } = parsed.data;
  const stores = await loadStores();
  if (!stores.some((store) => store.id === storeId)) {
    res.json(ListProductsResponse.parse([]));
    return;
  }
  const query = search?.toLocaleLowerCase();
  const products = (await loadProducts())
    .filter((product) => product.store_id === storeId)
    .filter((product) => !query || `${product.name} ${product.category} ${product.description}`.toLocaleLowerCase().includes(query))
    .filter((product) => !category || category === "All" || product.category === category)
    .filter((product) => !gender || product.gender === gender || product.gender === "unisex")
    .sort((a, b) => sort === "price-asc" ? a.price_cents - b.price_cents
      : sort === "price-desc" ? b.price_cents - a.price_cents
        : sort === "name" ? a.name.localeCompare(b.name)
          : Number(b.featured) - Number(a.featured));
  res.json(ListProductsResponse.parse(products.map(toProduct)));
});

router.get("/products/:productId", async (req, res): Promise<void> => {
  const params = GetProductParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const products = await loadProducts();
  const product = products.find((row) => row.id === params.data.productId);
  const stores = product ? await loadStores() : [];
  if (!product || !stores.some((store) => store.id === product.store_id)) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  res.json(GetProductResponse.parse(toProduct(product)));
});

export default router;
