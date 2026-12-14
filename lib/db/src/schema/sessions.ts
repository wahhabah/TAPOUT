import {
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { storesTable } from "./catalog";

export const shoppingSessionsTable = pgTable(
  "tapout_shopping_sessions",
  {
    id: text("id").primaryKey(),
    sessionNumber: text("session_number").notNull().unique(),
    userId: text("user_id").notNull(),
    storeId: text("store_id")
      .notNull()
      .references(() => storesTable.id),
    status: text("status").notNull().default("active"),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (table) => [
    index("tapout_shopping_sessions_user_status_idx").on(
      table.userId,
      table.status,
    ),
    uniqueIndex("tapout_shopping_sessions_one_active_user_idx")
      .on(table.userId)
      .where(sql`${table.status} = 'active'`),
  ],
);
