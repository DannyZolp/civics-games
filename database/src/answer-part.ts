import { index, pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { question } from "./question.js";

export const answerPart = pgTable(
  "answer_part",
  {
    id: uuid().primaryKey().defaultRandom(),
    text: varchar().notNull(),
    questionId: uuid()
      .notNull()
      .references(() => question.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [index().on(table.questionId)],
);
