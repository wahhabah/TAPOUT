import {
  boolean,
  integer,
  jsonb,
  pgTable,
  real,
  text,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const storesTable = pgTable("tapout_stores", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  description: text("description").notNull(),
  imageUrl: text("image_url").notNull(),
  logoText: text("logo_text").notNull(),
  status: text("status").notNull().default("supported"),
  location: text("location").notNull(),
  rating: real("rating").notNull().default(4.8),
  productCount: integer("product_count").notNull().default(0),
});

export interface ProductColorOption {
  value: string;
  name: string;
  hex: string;
  imageUrl: string;
}

export const insertStoreSchema = createInsertSchema(storesTable);
export type InsertStore = z.infer<typeof insertStoreSchema>;
export type Store = typeof storesTable.$inferSelect;

export const productsTable = pgTable("tapout_products", {
  id: text("id").primaryKey(),
  storeId: text("store_id")
    .notNull()
    .references(() => storesTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  category: text("category").notNull(),
  gender: text("gender").notNull().default("men"),
  description: text("description").notNull(),
  imageUrl: text("image_url").notNull(),
  priceCents: integer("price_cents").notNull(),
  unit: text("unit").notNull().default("each"),
  featured: boolean("featured").notNull().default(false),
  inStock: boolean("in_stock").notNull().default(true),
  specifications: text("specifications").array().notNull().default([]),
  sizes: text("sizes").array().notNull().default([]),
  colorOptions: jsonb("color_options")
    .$type<ProductColorOption[]>()
    .notNull()
    .default([]),
});

export const insertProductSchema = createInsertSchema(productsTable);
export type InsertProduct = z.infer<typeof insertProductSchema>;
export type Product = typeof productsTable.$inferSelect;
