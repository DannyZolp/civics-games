import { pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

export const category = pgTable("category", {
  id: uuid().primaryKey().defaultRandom(),
  name: varchar().notNull(),
  description: varchar(),
  internalNotes: varchar(),
  parentId: uuid(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});
