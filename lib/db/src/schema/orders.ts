import {
  integer,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { storesTable } from "./catalog";
import { shoppingSessionsTable } from "./sessions";

export const ordersTable = pgTable("tapout_orders", {
  id: text("id").primaryKey(),
  orderNumber: text("order_number").notNull().unique(),
  userId: text("user_id").notNull(),
  storeId: text("store_id")
    .notNull()
    .references(() => storesTable.id),
  sessionId: text("session_id").references(() => shoppingSessionsTable.id, {
    onDelete: "set null",
  }),
  subtotal: real("subtotal").notNull(),
  total: real("total").notNull(),
  status: text("status").notNull().default("received"),
  paymentStatus: text("payment_status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [uniqueIndex("tapout_orders_session_idx").on(table.sessionId)]);

export const orderItemsTable = pgTable("tapout_order_items", {
  id: serial("id").primaryKey(),
  orderId: text("order_id")
    .notNull()
    .references(() => ordersTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  imageUrl: text("image_url").notNull(),
  unit: text("unit").notNull(),
  size: text("size"),
  color: text("color"),
  price: real("price").notNull(),
  quantity: integer("quantity").notNull(),
  lineTotal: real("line_total").notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verifiedByUserId: text("verified_by_user_id"),
});
