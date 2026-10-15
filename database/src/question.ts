import {
  boolean,
  index,
  json,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { author } from "./author.js";
import { category } from "./category.js";

export const question = pgTable(
  "question",
  {
    id: uuid().primaryKey().defaultRandom(),
    text: varchar().notNull(),
    public: boolean().notNull().default(false),
    categoryId: uuid().references(() => category.id),
    authorId: uuid().references(() => author.id),
    answerParts: json().notNull().default([]),
    answerEvaluationExpression: varchar().notNull(),
    internalNotes: varchar(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [index().on(table.categoryId), index().on(table.authorId)],
);
