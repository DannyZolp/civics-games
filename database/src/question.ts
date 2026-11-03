import {
  boolean,
  index,
  json,
  pgEnum,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { category } from "./category.js";

export const questionLowMediumHigh = pgEnum("questionLowMediumHigh", [
  "low",
  "medium",
  "hard",
]);

export const question = pgTable(
  "question",
  {
    id: uuid().primaryKey().defaultRandom(),
    text: varchar().notNull(),
    public: boolean().notNull().default(false),
    categoryId: uuid().references(() => category.id),
    answerParts: json().notNull().default([]),
    answerEvaluationExpression: varchar().notNull(),
    internalDifficulty: questionLowMediumHigh().notNull().default("low"),
    internalDevelopingStoryRisk: questionLowMediumHigh()
      .notNull()
      .default("low"),
    internalNotes: varchar(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [index().on(table.categoryId)],
);
