import {
  boolean,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { author } from "./author.js";
import { category } from "./category.js";

export const question = pgTable("question", {
  id: uuid().primaryKey().defaultRandom(),
  text: varchar().notNull(),
  public: boolean().notNull().default(false),
  categoryId: uuid("category_id").references(() => category.id),
  authorId: uuid("author_id").references(() => author.id),
  answerEvaluationExpression: varchar("answer_evaluation_expression").notNull(),
  internalNotes: varchar("internal_notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date()),
});
