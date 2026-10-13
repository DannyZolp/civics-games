import {
  integer,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { round } from "../round/index.js";

export const match = pgTable("match", {
  id: uuid().primaryKey().defaultRandom(),
  number: integer().notNull(),
  roundId: uuid("round_id")
    .notNull()
    .references(() => round.id),
  transcriptUrl: varchar("transcript_url"),
  mediaStartSeconds: integer("media_start_seconds"),
  mediaEndSeconds: integer("media_end_seconds"),
  internalNotes: varchar("internal_notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date()),
});
