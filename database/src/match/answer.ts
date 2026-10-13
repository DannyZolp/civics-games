import { sql } from "drizzle-orm";
import {
  boolean,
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
import { matchPlayer } from "./player.js";
import { matchQuestion } from "./question.js";

export const matchAnswer = pgTable(
  "match_answer",
  {
    id: uuid().primaryKey().defaultRandom(),
    index: integer().notNull(),
    exactAnswerText: varchar().notNull(),
    acceptedAsCorrect: boolean().notNull(),
    askedForSpecificity: boolean().notNull(),
    matchPlayerId: uuid().notNull(),
    matchQuestionId: uuid().notNull(),
    // Both the responding player and asked question must belong to this match.
    matchId: uuid().notNull(),
    mediaStartSeconds: integer(),
    mediaEndSeconds: integer(),
    internalNotes: varchar(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    unique().on(table.matchQuestionId, table.index),
    foreignKey({
      columns: [table.matchPlayerId, table.matchId],
      foreignColumns: [matchPlayer.id, matchPlayer.matchId],
    }),
    foreignKey({
      columns: [table.matchQuestionId, table.matchId],
      foreignColumns: [matchQuestion.id, matchQuestion.matchId],
    }),
    index().on(table.matchPlayerId),
    index().on(table.matchId),
    check("match_answer_index_nonnegative_check", sql`${table.index} >= 0`),
    check(
      "match_answer_media_start_nonnegative_check",
      sql`${table.mediaStartSeconds} >= 0`,
    ),
    check(
      "match_answer_media_end_nonnegative_check",
      sql`${table.mediaEndSeconds} >= 0`,
    ),
    check(
      "match_answer_media_order_check",
      sql`${table.mediaEndSeconds} >= ${table.mediaStartSeconds}`,
    ),
  ],
);
