import {
  boolean,
  integer,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { matchPlayer } from "./player.js";
import { matchQuestion } from "./question.js";

export const matchAnswer = pgTable("match_answer", {
  id: uuid().primaryKey().defaultRandom(),
  index: integer().notNull(),
  exactAnswerText: varchar("exact_answer_text").notNull(),
  acceptedAsCorrect: boolean("accepted_as_correct").notNull(),
  askedForSpecificity: boolean("asked_for_specificity").notNull(),
  matchPlayerId: uuid("match_player_id")
    .notNull()
    .references(() => matchPlayer.id),
  matchQuestionId: uuid("match_question_id")
    .notNull()
    .references(() => matchQuestion.id),
  mediaStartSeconds: integer("media_start_seconds"),
  mediaEndSeconds: integer("media_end_seconds"),
  internalNotes: varchar("internal_notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date()),
});
