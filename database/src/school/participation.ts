import { pgTable, uuid } from "drizzle-orm/pg-core";
import { event } from "../event.js";
import { school } from "./index.js";

export const schoolParticipation = pgTable("school_participation", {
  id: uuid().primaryKey().defaultRandom(),
  schoolId: uuid("school_id")
    .notNull()
    .references(() => school.id),
  eventId: uuid("event_id")
    .notNull()
    .references(() => event.id),
});
