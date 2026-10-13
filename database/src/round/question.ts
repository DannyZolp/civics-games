import {
  boolean,
  integer,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { question } from "../question.js";
import { round } from "./index.js";

export const roundQuestion = pgTable("round_question", {
  id: uuid().primaryKey().defaultRandom(),
  index: integer().notNull(),
  isExtra: boolean("is_extra"),
  questionId: uuid("question_id")
    .notNull()
    .references(() => question.id),
  roundId: uuid("round_id")
    .notNull()
    .references(() => round.id),
  internalNotes: varchar("internal_notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date()),
});
