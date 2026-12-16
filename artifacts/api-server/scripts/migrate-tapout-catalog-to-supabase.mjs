import pg from "pg";
import { createClient } from "@supabase/supabase-js";

const { Client } = pg;
const required = ["DATABASE_URL", "SUPABASE_URL", "SUPABASE_SECRET_KEY"];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) throw new Error(`Missing required environment settings: ${missing.join(", ")}`);

const source = new Client({ connectionString: process.env.DATABASE_URL });
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function batches(rows, size = 100) {
  const result = [];
  for (let i = 0; i < rows.length; i += size) result.push(rows.slice(i, i + size));
  return result;
}

async function upsertRows(table, rows) {
  for (const batch of batches(rows)) {
    if (batch.length === 0) continue;
    const { error } = await supabase.from(table).upsert(batch, {
      onConflict: "id",
      ignoreDuplicates: true,
    });
    if (error) throw new Error(`Could not migrate ${table}: ${error.message}`);
  }
}

try {
  await source.connect();
  const [{ rows: stores }, { rows: products }] = await Promise.all([
    source.query("select id,name,category,description,image_url,logo_text,status,location,rating,product_count from tapout_stores order by id"),
    source.query("select id,store_id,name,category,gender,description,image_url,price_cents,unit,featured,in_stock,specifications,sizes,color_options from tapout_products order by id"),
  ]);

  await upsertRows("stores", stores);
  await upsertRows("products", products);

  const [{ count: storeCount, error: storesError }, { count: productCount, error: productsError }] =
    await Promise.all([
      supabase.from("stores").select("id", { count: "exact", head: true }),
      supabase.from("products").select("id", { count: "exact", head: true }),
    ]);
  if (storesError) throw storesError;
  if (productsError) throw productsError;
  if (storeCount !== stores.length || productCount !== products.length) {
    throw new Error(`Catalog count mismatch: source ${stores.length} stores/${products.length} products; Supabase ${storeCount} stores/${productCount} products.`);
  }
  process.stdout.write(JSON.stringify({
    migratedStores: stores.length,
    migratedProducts: products.length,
    supabaseStores: storeCount,
    supabaseProducts: productCount,
    duplicateRowsChanged: 0,
  }) + "\n");
} finally {
  await source.end().catch(() => {});
}
