import {
  boolean,
  integer,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { match } from "./index.js";
import { roundQuestion } from "../round/question.js";

export const matchQuestion = pgTable("match_question", {
  id: uuid().primaryKey().defaultRandom(),
  index: integer().notNull(),
  thrownOut: boolean("thrown_out").notNull().default(false),
  exactQuestionText: varchar("exact_question_text").notNull(),
  matchId: uuid("match_id")
    .notNull()
    .references(() => match.id),
  // An unplanned question still belongs to a match, but has no round-question link.
  roundQuestionId: uuid("round_question_id").references(() => roundQuestion.id),
  mediaStartSeconds: integer("media_start_seconds"),
  mediaEndSeconds: integer("media_end_seconds"),
  internalNotes: varchar("internal_notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date()),
});
