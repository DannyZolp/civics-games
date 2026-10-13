import { char, pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { match } from "./index.js";
import { schoolParticipation } from "../school/participation.js";

export const matchTeam = pgTable("match_team", {
  id: uuid().primaryKey().defaultRandom(),
  teamLetter: char("team_letter", { length: 1 }).notNull(),
  matchId: uuid("match_id")
    .notNull()
    .references(() => match.id),
  schoolParticipationId: uuid("school_participation_id").references(
    () => schoolParticipation.id,
  ),
  internalNotes: varchar("internal_notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date()),
});
