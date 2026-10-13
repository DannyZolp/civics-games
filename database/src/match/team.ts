import {
  char,
  foreignKey,
  index,
  pgTable,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { match } from "./index.js";
import { schoolParticipation } from "../school/participation.js";

export const matchTeam = pgTable(
  "match_team",
  {
    id: uuid().primaryKey().defaultRandom(),
    teamLetter: char({ length: 1 }).notNull(),
    matchId: uuid().notNull(),
    // Both the match and optional school participation must belong to this event.
    eventId: uuid().notNull(),
    schoolParticipationId: uuid(),
    internalNotes: varchar(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    unique().on(table.matchId, table.teamLetter),
    unique().on(table.id, table.matchId),
    foreignKey({
      columns: [table.matchId, table.eventId],
      foreignColumns: [match.id, match.eventId],
    }),
    foreignKey({
      columns: [table.schoolParticipationId, table.eventId],
      foreignColumns: [schoolParticipation.id, schoolParticipation.eventId],
    }),
    index().on(table.schoolParticipationId),
  ],
);
