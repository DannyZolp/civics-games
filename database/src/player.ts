import { pgTable, uuid, varchar } from "drizzle-orm/pg-core";

export const player = pgTable("player", {
  id: uuid().primaryKey().defaultRandom(),
  firstName: varchar(),
  lastName: varchar(),
  email: varchar(),
});
