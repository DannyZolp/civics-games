import { ConflictException, Injectable } from "@nestjs/common";
import { answerPart, question } from "database";
import {
  and,
  asc,
  eq,
  gt,
  gte,
  ilike,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { DatabaseService } from "../database/database.service.js";
import { constraintCode } from "../database/database.utils.js";
import {
  type QuestionUpdateOperation,
  type QuestionDeleteOperation,
  type NewQuestion,
  type QuestionFilter,
} from "./questions.validation.js";

type Question = typeof question.$inferSelect;
const INSERT_BATCH_SIZE = 500;

function predicate(filter: QuestionFilter): SQL | undefined {
  const conditions: SQL[] = [];
  for (const [values, column] of [
    [filter.ids, question.id],
    [filter.categoryIds, question.categoryId],
    [filter.authorIds, question.authorId],
  ] as const) {
    if (values === undefined) continue;
    const ids = values.filter((id): id is string => id !== null);
    // One parameter per list avoids PostgreSQL's bind-parameter ceiling, even for very large filters.
    const matches = sql`${column} in (select value::uuid from jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))`;
    conditions.push(
      values.some((id) => id === null) ? or(matches, isNull(column))! : matches,
    );
  }
  if (filter.public !== undefined)
    conditions.push(eq(question.public, filter.public));
  if (filter.textContains !== undefined)
    conditions.push(
      ilike(
        question.text,
        `%${filter.textContains.replace(/[\\%_]/g, "\\$&")}%`,
      ),
    );
  if (filter.createdAtFrom)
    conditions.push(gte(question.createdAt, filter.createdAtFrom));
  if (filter.createdAtTo)
    conditions.push(lte(question.createdAt, filter.createdAtTo));
  if (filter.updatedAtFrom)
    conditions.push(gte(question.updatedAt, filter.updatedAtFrom));
  if (filter.updatedAtTo)
    conditions.push(lte(question.updatedAt, filter.updatedAtTo));
  return and(...conditions);
}

@Injectable()
export class QuestionsService {
  constructor(private readonly database: DatabaseService) {}

  async find(filter: QuestionFilter, limit: number, after?: string) {
    const rows = await this.database.db
      .select()
      .from(question)
      .where(and(predicate(filter), after ? gt(question.id, after) : undefined))
      .orderBy(asc(question.id))
      .limit(limit + 1);
    const hasMore = rows.length > limit;
    if (hasMore) rows.pop();
    const last = rows.at(-1);
    const partsByQuestion = new Map<
      string,
      (typeof answerPart.$inferSelect)[]
    >();
    if (rows.length > 0) {
      const parts = await this.database.db
        .select()
        .from(answerPart)
        .where(
          sql`${answerPart.questionId} in (select value::uuid from jsonb_array_elements_text(${JSON.stringify(rows.map((row) => row.id))}::jsonb))`,
        )
        .orderBy(asc(answerPart.id));
      for (const part of parts) {
        const group = partsByQuestion.get(part.questionId) ?? [];
        group.push(part);
        partsByQuestion.set(part.questionId, group);
      }
    }
    return {
      rows: rows.map((row) => ({
        ...row,
        answer_parts: partsByQuestion.get(row.id) ?? [],
      })),
      cursor: hasMore ? last?.id : undefined,
    };
  }

  async create(questions: NewQuestion[]): Promise<Question[]> {
    if (questions.length === 0) return [];
    return this.mutate(async () =>
      this.database.db.transaction(async (tx) => {
        const rows: Question[] = [];
        for (
          let offset = 0;
          offset < questions.length;
          offset += INSERT_BATCH_SIZE
        ) {
          rows.push(
            ...(await tx
              .insert(question)
              .values(questions.slice(offset, offset + INSERT_BATCH_SIZE))
              .returning()),
          );
        }
        return rows;
      }),
    );
  }

  async update(operations: QuestionUpdateOperation[]): Promise<Question[]> {
    if (operations.length === 0) return [];
    return this.mutate(async () =>
      this.database.db.transaction(async (tx) => {
        const affected = new Map<string, Question>();
        for (const operation of operations) {
          const rows = await tx
            .update(question)
            .set({ ...operation.changes, updatedAt: new Date() })
            .where(predicate(operation.filter))
            .returning();
          for (const row of rows) affected.set(row.id, row);
        }
        return [...affected.values()];
      }),
    );
  }

  async delete(operations: QuestionDeleteOperation[]): Promise<Question[]> {
    if (operations.length === 0) return [];
    return this.mutate(async () =>
      this.database.db.transaction(async (tx) => {
        const affected = new Map<string, Question>();
        for (const operation of operations) {
          const rows = await tx
            .delete(question)
            .where(predicate(operation.filter))
            .returning();
          for (const row of rows) affected.set(row.id, row);
        }
        return [...affected.values()];
      }),
    );
  }

  private async mutate<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (error) {
      if (constraintCode(error)?.startsWith("23"))
        throw new ConflictException(
          "Question mutation conflicts with a database constraint",
        );
      throw error;
    }
  }
}
