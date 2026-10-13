import { sql } from "drizzle-orm";
import {
  check,
  integer,
  pgTable,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { event } from "../event.js";

export const round = pgTable(
  "round",
  {
    id: uuid().primaryKey().defaultRandom(),
    number: integer().notNull(),
    eventId: uuid()
      .notNull()
      .references(() => event.id),
    mediaUrl: varchar(),
    internalNotes: varchar(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    unique().on(table.eventId, table.number),
    unique().on(table.id, table.eventId),
    check("round_number_positive_check", sql`${table.number} > 0`),
  ],
);
