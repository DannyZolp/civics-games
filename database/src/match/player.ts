import {
  integer,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { matchTeam } from "./team.js";
import { player } from "../player.js";

export const matchPlayer = pgTable("match_player", {
  id: uuid().primaryKey().defaultRandom(),
  playerNumber: integer("player_number").notNull(),
  teamId: uuid("team_id")
    .notNull()
    .references(() => matchTeam.id),
  // Participant identity may be unknown even when their team and number are known.
  playerId: uuid("player_id").references(() => player.id),
  internalNotes: varchar("internal_notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date()),
});
