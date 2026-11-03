import { ConflictException, Injectable } from "@nestjs/common";
import { category } from "database";
import { and, asc, gt, gte, ilike, lte, sql, type SQL } from "drizzle-orm";
import { DatabaseService } from "../database/database.service.js";
import { constraintCode } from "../database/database.utils.js";
import { QuestionSearchService } from "../questions/question-search.service.js";
import {
  type CategoryUpdateOperation,
  type CategoryDeleteOperation,
  type NewCategory,
  type CategoryFilter,
} from "./categories.validation.js";

type Category = typeof category.$inferSelect;
const INSERT_BATCH_SIZE = 500;

function predicate(filter: CategoryFilter): SQL | undefined {
  const conditions: SQL[] = [];
  if (filter.ids !== undefined) {
    // One JSON parameter avoids PostgreSQL's bind-parameter limit for large ID lists.
    conditions.push(
      sql`${category.id} in (select value::uuid from jsonb_array_elements_text(${JSON.stringify(filter.ids)}::jsonb))`,
    );
  }
  if (filter.nameContains !== undefined)
    conditions.push(
      ilike(
        category.name,
        `%${filter.nameContains.replace(/[\\%_]/g, "\\$&")}%`,
      ),
    );
  if (filter.createdAtFrom)
    conditions.push(gte(category.createdAt, filter.createdAtFrom));
  if (filter.createdAtTo)
    conditions.push(lte(category.createdAt, filter.createdAtTo));
  if (filter.updatedAtFrom)
    conditions.push(gte(category.updatedAt, filter.updatedAtFrom));
  if (filter.updatedAtTo)
    conditions.push(lte(category.updatedAt, filter.updatedAtTo));
  return and(...conditions);
}

@Injectable()
export class CategoriesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly questionSearch: QuestionSearchService,
  ) {}

  async find(filter: CategoryFilter, limit: number, after?: string) {
    const rows = await this.database.db
      .select()
      .from(category)
      .where(and(predicate(filter), after ? gt(category.id, after) : undefined))
      .orderBy(asc(category.id))
      .limit(limit + 1);
    const hasMore = rows.length > limit;
    if (hasMore) rows.pop();
    const last = rows.at(-1);
    return {
      rows,
      cursor: hasMore ? last?.id : undefined,
    };
  }

  async create(categories: NewCategory[]) {
    if (categories.length === 0) return [];
    return this.mutate(async () =>
      this.database.db.transaction(async (tx) => {
        const rows: Category[] = [];
        for (
          let offset = 0;
          offset < categories.length;
          offset += INSERT_BATCH_SIZE
        ) {
          rows.push(
            ...(await tx
              .insert(category)
              .values(categories.slice(offset, offset + INSERT_BATCH_SIZE))
              .returning()),
          );
        }
        return rows;
      }),
    );
  }

  async update(operations: CategoryUpdateOperation[]) {
    if (operations.length === 0) return [];
    const rows = await this.mutate(async () =>
      this.database.db.transaction(async (tx) => {
        const affected = new Map<string, Category>();
        for (const operation of operations) {
          const rows = await tx
            .update(category)
            .set({ ...operation.changes, updatedAt: new Date() })
            .where(predicate(operation.filter))
            .returning();
          for (const row of rows) affected.set(row.id, row);
        }
        return [...affected.values()];
      }),
    );
    await this.questionSearch.reconcileCategories(rows.map((row) => row.id));
    return rows;
  }

  async delete(operations: CategoryDeleteOperation[]) {
    if (operations.length === 0) return [];
    return this.mutate(async () =>
      this.database.db.transaction(async (tx) => {
        const affected = new Map<string, Category>();
        for (const operation of operations) {
          const rows = await tx
            .delete(category)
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
          "Category mutation conflicts with a database constraint",
        );
      throw error;
    }
  }
}
