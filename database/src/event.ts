import { pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { competition } from "./competition.js";

export const event = pgTable("event", {
  id: uuid().primaryKey().defaultRandom(),
  name: varchar().notNull(),
  competitionId: uuid("competition_id")
    .notNull()
    .references(() => competition.id),
  startTime: timestamp("start_time"),
  endTime: timestamp("end_time"),
  internalNotes: varchar("internal_notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date()),
});
