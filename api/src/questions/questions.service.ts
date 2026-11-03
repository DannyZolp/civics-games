import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import { question } from "database";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { DatabaseService } from "../database/database.service.js";
import { constraintCode } from "../database/database.utils.js";
import { QuestionSearchService } from "./question-search.service.js";
import {
  validateAnswerParts,
  type QuestionUpdateOperation,
  type QuestionDeleteOperation,
  type NewQuestion,
  type QuestionFilter,
  type QuestionQuery,
  type QuestionSearchQuery,
} from "./questions.validation.js";

type Question = typeof question.$inferSelect;
type AnswerPart = {
  id: string;
  text: string;
  createdAt: string;
  updatedAt: string;
};

function response(row: Question) {
  const { answerParts, ...fields } = row;
  return { ...fields, answer_parts: answerParts as AnswerPart[] };
}

function answerParts(
  parts: { id: string; text: string }[],
  now: Date,
  previous: AnswerPart[] = [],
): AnswerPart[] {
  const existing = new Map(previous.map((part) => [part.id, part]));
  return parts.map((part) => ({
    ...part,
    createdAt: existing.get(part.id)?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
  }));
}

const INSERT_BATCH_SIZE = 500;

function predicate(filter: QuestionFilter): SQL | undefined {
  const conditions: SQL[] = [];
  for (const [values, column] of [
    [filter.ids, question.id],
    [filter.categoryIds, question.categoryId],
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
  constructor(
    private readonly database: DatabaseService,
    private readonly questionSearch: QuestionSearchService,
  ) {}

  async search(query: QuestionSearchQuery) {
    const { ids, ...pagination } = await this.questionSearch.search(query);
    const rows =
      ids.length === 0
        ? []
        : await this.database.db
            .select()
            .from(question)
            .where(inArray(question.id, ids));
    const byId = new Map(rows.map((row) => [row.id, row]));
    return {
      rows: ids.flatMap((id) => {
        const row = byId.get(id);
        return row ? [response(row)] : [];
      }),
      ...pagination,
    };
  }

  async find({ filter, limit, after, sortBy, sortOrder }: QuestionQuery) {
    const column = question[sortBy];
    const compare = sortOrder === "asc" ? gt : lt;
    const order = sortOrder === "asc" ? asc : desc;
    let continuation: SQL | undefined;
    if (after) {
      if (sortBy === "id") {
        continuation = compare(question.id, after);
      } else {
        const [cursor] = await this.database.db
          .select({ value: question[sortBy] })
          .from(question)
          .where(eq(question.id, after));
        if (!cursor) {
          throw new BadRequestException(
            "after must reference an existing question when sorting by an internal field",
          );
        }
        continuation = or(
          compare(column, cursor.value),
          and(eq(column, cursor.value), gt(question.id, after)),
        );
      }
    }
    const rows = await this.database.db
      .select()
      .from(question)
      .where(and(predicate(filter), continuation))
      .orderBy(
        ...(sortBy === "id"
          ? [order(column)]
          : [order(column), asc(question.id)]),
      )
      .limit(limit + 1);
    const hasMore = rows.length > limit;
    if (hasMore) rows.pop();
    const last = rows.at(-1);
    return {
      rows: rows.map(response),
      cursor: hasMore ? last?.id : undefined,
    };
  }

  async create(questions: NewQuestion[]) {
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
              .values(
                questions
                  .slice(offset, offset + INSERT_BATCH_SIZE)
                  .map(({ answer_parts, ...fields }) => ({
                    ...fields,
                    answerParts: answerParts(answer_parts, new Date()),
                  })),
              )
              .returning()),
          );
        }
        return rows.map(response);
      }),
    );
  }

  async update(operations: QuestionUpdateOperation[]) {
    if (operations.length === 0) return [];
    return this.mutate(async () =>
      this.database.db.transaction(async (tx) => {
        const affected = new Map<string, Question>();
        for (const operation of operations) {
          const { answer_parts, ...changes } = operation.changes;
          // Lock the selected rows so validation uses the values this patch will update.
          const selected = await tx
            .select()
            .from(question)
            .where(predicate(operation.filter))
            .orderBy(asc(question.id))
            .for("update");
          if (
            answer_parts !== undefined ||
            changes.answerEvaluationExpression !== undefined
          ) {
            for (const row of selected) {
              validateAnswerParts(
                answer_parts ?? (row.answerParts as AnswerPart[]),
                changes.answerEvaluationExpression ??
                  row.answerEvaluationExpression,
              );
            }
          }
          const now = new Date();
          for (const row of selected) {
            const [updated] = await tx
              .update(question)
              .set({
                ...changes,
                ...(answer_parts === undefined
                  ? {}
                  : {
                      answerParts: answerParts(
                        answer_parts,
                        now,
                        row.answerParts as AnswerPart[],
                      ),
                    }),
                updatedAt: now,
              })
              .where(eq(question.id, row.id))
              .returning();
            if (updated) affected.set(updated.id, updated);
          }
        }
        return [...affected.values()].map(response);
      }),
    );
  }

  async delete(operations: QuestionDeleteOperation[]) {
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
        return [...affected.values()].map(response);
      }),
    );
  }

  private async mutate<T extends { id: string }[]>(
    action: () => Promise<T>,
  ): Promise<T> {
    let rows: T;
    try {
      rows = await action();
    } catch (error) {
      if (constraintCode(error)?.startsWith("23"))
        throw new ConflictException(
          "Question mutation conflicts with a database constraint",
        );
      throw error;
    }
    // action resolves only after the database transaction commits.
    await this.questionSearch.reconcile(rows.map((row) => row.id));
    return rows;
  }
}
