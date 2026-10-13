import { index, pgTable, unique, uuid } from "drizzle-orm/pg-core";
import { event } from "../event.js";
import { school } from "./index.js";

export const schoolParticipation = pgTable(
  "school_participation",
  {
    id: uuid().primaryKey().defaultRandom(),
    schoolId: uuid()
      .notNull()
      .references(() => school.id),
    eventId: uuid()
      .notNull()
      .references(() => event.id),
  },
  (table) => [
    unique().on(table.schoolId, table.eventId),
    unique().on(table.id, table.eventId),
    index().on(table.eventId),
  ],
);
