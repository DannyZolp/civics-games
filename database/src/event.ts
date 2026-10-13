import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { competition } from "./competition.js";

export const event = pgTable(
  "event",
  {
    id: uuid().primaryKey().defaultRandom(),
    name: varchar().notNull(),
    competitionId: uuid()
      .notNull()
      .references(() => competition.id),
    startTime: timestamp({ withTimezone: true }),
    endTime: timestamp({ withTimezone: true }),
    internalNotes: varchar(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index().on(table.competitionId),
    check(
      "event_time_order_check",
      sql`${table.endTime} >= ${table.startTime}`,
    ),
  ],
);
