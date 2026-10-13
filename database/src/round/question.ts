import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { question } from "../question.js";
import { round } from "./index.js";

export const roundQuestion = pgTable(
  "round_question",
  {
    id: uuid().primaryKey().defaultRandom(),
    index: integer().notNull(),
    // Extra questions share the round's zero-based question numbering sequence.
    isExtra: boolean().notNull().default(false),
    questionId: uuid()
      .notNull()
      .references(() => question.id),
    roundId: uuid()
      .notNull()
      .references(() => round.id),
    internalNotes: varchar(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    unique().on(table.roundId, table.index),
    unique().on(table.id, table.roundId),
    index().on(table.questionId),
    check("round_question_index_nonnegative_check", sql`${table.index} >= 0`),
  ],
);
