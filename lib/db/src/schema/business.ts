import {
  index,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { storesTable } from "./catalog";

export const businessMembershipsTable = pgTable(
  "tapout_business_memberships",
  {
    id: serial("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => storesTable.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    role: text("role").notNull().default("staff"),
    grantedBy: text("granted_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("tapout_business_memberships_store_user_idx").on(
      table.storeId,
      table.userId,
    ),
    index("tapout_business_memberships_user_idx").on(table.userId),
  ],
);

export const insertBusinessMembershipSchema = createInsertSchema(
  businessMembershipsTable,
).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertBusinessMembership = z.infer<
  typeof insertBusinessMembershipSchema
>;
export type BusinessMembership =
  typeof businessMembershipsTable.$inferSelect;
