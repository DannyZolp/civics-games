import { pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

export const author = pgTable("author", {
  id: uuid().primaryKey().defaultRandom(),
  name: varchar().notNull(),
  internalNotes: varchar(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});
