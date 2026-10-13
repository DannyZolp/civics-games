import { pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { question } from "./question.js";

export const answerPart = pgTable("answer_part", {
  id: uuid().primaryKey().defaultRandom(),
  text: varchar().notNull(),
  questionId: uuid("question_id")
    .notNull()
    .references(() => question.id),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date()),
});
