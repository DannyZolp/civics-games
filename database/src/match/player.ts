import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { matchTeam } from "./team.js";
import { player } from "../player.js";

export const matchPlayer = pgTable(
  "match_player",
  {
    id: uuid().primaryKey().defaultRandom(),
    playerNumber: integer().notNull(),
    teamId: uuid().notNull(),
    // The composite foreign key verifies the match inherited from the team.
    matchId: uuid().notNull(),
    // Participant identity may be unknown even when their team and number are known.
    playerId: uuid().references(() => player.id),
    internalNotes: varchar(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    unique().on(table.teamId, table.playerNumber),
    unique().on(table.id, table.matchId),
    foreignKey({
      columns: [table.teamId, table.matchId],
      foreignColumns: [matchTeam.id, matchTeam.matchId],
    }),
    index().on(table.matchId),
    index().on(table.playerId),
    check("match_player_number_positive_check", sql`${table.playerNumber} > 0`),
  ],
);
