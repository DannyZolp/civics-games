import {
  integer,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { event } from "../event.js";

export const round = pgTable("round", {
  id: uuid().primaryKey().defaultRandom(),
  number: integer().notNull(),
  eventId: uuid("event_id")
    .notNull()
    .references(() => event.id),
  mediaUrl: varchar("media_url"),
  internalNotes: varchar("internal_notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date()),
});
