import { pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

export const author = pgTable("author", {
  id: uuid().primaryKey().defaultRandom(),
  name: varchar().notNull(),
  internalNotes: varchar("internal_notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date()),
});
