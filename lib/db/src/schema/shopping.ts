import {
  integer,
  pgTable,
  serial,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { storesTable, productsTable } from "./catalog";
import { shoppingSessionsTable } from "./sessions";

export const cartsTable = pgTable(
  "tapout_carts",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    storeId: text("store_id").references(() => storesTable.id, {
      onDelete: "set null",
    }),
    sessionId: text("session_id").references(() => shoppingSessionsTable.id, {
      onDelete: "set null",
    }),
  },
  (table) => [uniqueIndex("tapout_carts_user_id_idx").on(table.userId)],
);

export const cartItemsTable = pgTable(
  "tapout_cart_items",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    productId: text("product_id")
      .notNull()
      .references(() => productsTable.id, { onDelete: "cascade" }),
    size: text("size").notNull().default("One Size"),
    color: text("color").notNull().default("original"),
    quantity: integer("quantity").notNull().default(1),
  },
  (table) => [
    uniqueIndex("tapout_cart_items_user_product_variant_idx").on(
      table.userId,
      table.productId,
      table.size,
      table.color,
    ),
  ],
);

export const favoritesTable = pgTable(
  "tapout_favorites",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
  },
  (table) => [
    uniqueIndex("tapout_favorites_user_target_idx").on(
      table.userId,
      table.targetType,
      table.targetId,
    ),
  ],
);
