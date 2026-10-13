import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { round } from "../round/index.js";

export const match = pgTable(
  "match",
  {
    id: uuid().primaryKey().defaultRandom(),
    number: integer().notNull(),
    roundId: uuid().notNull(),
    // The composite foreign key verifies the event inherited from the round.
    eventId: uuid().notNull(),
    transcriptUrl: varchar(),
    mediaStartSeconds: integer(),
    mediaEndSeconds: integer(),
    internalNotes: varchar(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    unique().on(table.roundId, table.number),
    unique().on(table.id, table.roundId),
    unique().on(table.id, table.eventId),
    foreignKey({
      columns: [table.roundId, table.eventId],
      foreignColumns: [round.id, round.eventId],
    }),
    index().on(table.eventId),
    check("match_number_positive_check", sql`${table.number} > 0`),
    check(
      "match_media_start_nonnegative_check",
      sql`${table.mediaStartSeconds} >= 0`,
    ),
    check(
      "match_media_end_nonnegative_check",
      sql`${table.mediaEndSeconds} >= 0`,
    ),
    check(
      "match_media_order_check",
      sql`${table.mediaEndSeconds} >= ${table.mediaStartSeconds}`,
    ),
  ],
);
