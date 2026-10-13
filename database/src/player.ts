import { pgTable, uuid, varchar } from "drizzle-orm/pg-core";

export const player = pgTable("player", {
  id: uuid().primaryKey().defaultRandom(),
  firstName: varchar("firstName"),
  lastName: varchar("lastName"),
  email: varchar(),
});
