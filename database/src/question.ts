import {
  boolean,
  index,
  integer,
  json,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { category } from "./category.js";

export const question = pgTable(
  "question",
  {
    id: uuid().primaryKey().defaultRandom(),
    text: varchar().notNull(),
    public: boolean().notNull().default(false),
    categoryId: uuid().references(() => category.id),
    answerParts: json().notNull().default([]),
    answerEvaluationExpression: varchar().notNull(),
    internalDifficulty: integer().notNull().default(1),
    internalDevelopingStoryRisk: integer().notNull().default(0),
    internalNotes: varchar(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [index().on(table.categoryId)],
);
