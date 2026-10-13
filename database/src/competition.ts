import { sql } from "drizzle-orm";
import {
  check,
  date,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const competition = pgTable(
  "competition",
  {
    id: uuid().primaryKey().defaultRandom(),
    name: varchar().notNull(),
    startDay: date(),
    endDay: date(),
    internalNotes: varchar(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check(
      "competition_day_order_check",
      sql`${table.endDay} >= ${table.startDay}`,
    ),
  ],
);
