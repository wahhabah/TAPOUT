import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { ordersTable } from "./orders";
import { shoppingSessionsTable } from "./sessions";

export const exitVerificationsTable = pgTable(
  "tapout_exit_verifications",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").references(() => shoppingSessionsTable.id, {
      onDelete: "set null",
    }),
    orderId: text("order_id")
      .notNull()
      .references(() => ordersTable.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    result: text("result").notNull(),
    orderStatus: text("order_status").notNull(),
    paymentStatus: text("payment_status").notNull(),
    verifiedItemCount: integer("verified_item_count").notNull().default(0),
    totalItemCount: integer("total_item_count").notNull().default(0),
    checkedAt: timestamp("checked_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("tapout_exit_verifications_order_checked_idx").on(
      table.orderId,
      table.checkedAt,
    ),
    index("tapout_exit_verifications_user_checked_idx").on(
      table.userId,
      table.checkedAt,
    ),
  ],
);

export const insertExitVerificationSchema = createInsertSchema(
  exitVerificationsTable,
).omit({ checkedAt: true });
export type InsertExitVerification = z.infer<
  typeof insertExitVerificationSchema
>;
export type ExitVerification = typeof exitVerificationsTable.$inferSelect;
