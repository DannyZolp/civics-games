import { date, pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

export const competition = pgTable("competition", {
  id: uuid().primaryKey().defaultRandom(),
  name: varchar().notNull(),
  startDay: date("start_day"),
  endDay: date("end_day"),
  internalNotes: varchar("internal_notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date()),
});
