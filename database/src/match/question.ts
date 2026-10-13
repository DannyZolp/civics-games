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
import { match } from "./index.js";
import { roundQuestion } from "../round/question.js";

export const matchQuestion = pgTable(
  "match_question",
  {
    id: uuid().primaryKey().defaultRandom(),
    index: integer().notNull(),
    thrownOut: boolean().notNull().default(false),
    exactQuestionText: varchar().notNull(),
    matchId: uuid().notNull(),
    // Both the match and optional planned question must belong to this round.
    roundId: uuid().notNull(),
    // An unplanned question still belongs to a match, but has no round-question link.
    roundQuestionId: uuid(),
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
    unique().on(table.matchId, table.index),
    unique().on(table.id, table.matchId),
    foreignKey({
      columns: [table.matchId, table.roundId],
      foreignColumns: [match.id, match.roundId],
    }),
    foreignKey({
      columns: [table.roundQuestionId, table.roundId],
      foreignColumns: [roundQuestion.id, roundQuestion.roundId],
    }),
    index().on(table.roundQuestionId),
    check("match_question_index_nonnegative_check", sql`${table.index} >= 0`),
    check(
      "match_question_media_start_nonnegative_check",
      sql`${table.mediaStartSeconds} >= 0`,
    ),
    check(
      "match_question_media_end_nonnegative_check",
      sql`${table.mediaEndSeconds} >= 0`,
    ),
    check(
      "match_question_media_order_check",
      sql`${table.mediaEndSeconds} >= ${table.mediaStartSeconds}`,
    ),
  ],
);
