import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  type OnModuleInit,
} from "@nestjs/common";
import { category, question } from "database";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { MeilisearchApiError } from "meilisearch";
import { DatabaseService } from "../database/database.service.js";
import { MeilisearchService } from "../meilisearch/meilisearch.service.js";
import type { QuestionSearchQuery } from "./questions.validation.js";

type Question = typeof question.$inferSelect;
type Category = typeof category.$inferSelect;
type AnswerPart = {
  id: string;
  text: string;
  createdAt: string;
  updatedAt: string;
};

export type QuestionSearchDocument = Omit<
  Question,
  "answerParts" | "createdAt" | "updatedAt" | "internalNotes"
> & {
  createdAt: string;
  updatedAt: string;
  answerPartIds: string[];
  answerPartTexts: string[];
  answerPartCreatedAts: string[];
  answerPartUpdatedAts: string[];
  categoryName: string | null;
  categoryDescription: string | null;
  categoryParentId: string | null;
  categoryCreatedAt: string | null;
  categoryUpdatedAt: string | null;
};

function document(
  row: Question,
  assignedCategory: Category | null,
): QuestionSearchDocument {
  const {
    answerParts,
    createdAt,
    updatedAt,
    internalNotes: _internalNotes,
    ...fields
  } = row;
  const parts = answerParts as AnswerPart[];
  return {
    ...fields,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    answerPartIds: parts.map((part) => part.id),
    answerPartTexts: parts.map((part) => part.text),
    answerPartCreatedAts: parts.map((part) => part.createdAt),
    answerPartUpdatedAts: parts.map((part) => part.updatedAt),
    categoryName: assignedCategory?.name ?? null,
    categoryDescription: assignedCategory?.description ?? null,
    categoryParentId: assignedCategory?.parentId ?? null,
    categoryCreatedAt: assignedCategory?.createdAt.toISOString() ?? null,
    categoryUpdatedAt: assignedCategory?.updatedAt.toISOString() ?? null,
  };
}

const BATCH_SIZE = 500;

@Injectable()
export class QuestionSearchService implements OnModuleInit {
  private readonly logger = new Logger(QuestionSearchService.name);
  private readonly index;
  private pending = Promise.resolve();

  constructor(
    private readonly database: DatabaseService,
    private readonly meilisearch: MeilisearchService,
  ) {
    this.index = meilisearch.db.index<QuestionSearchDocument>("questions");
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.index.fetchInfo();
    } catch (error) {
      if (
        !(error instanceof MeilisearchApiError) ||
        error.cause?.code !== "index_not_found"
      ) {
        throw error;
      }
      await this.meilisearch.waitForTask(
        await this.meilisearch.db.createIndex("questions", { primaryKey: "id" }),
      );
    }
    const info = await this.index.fetchInfo();
    if (info.primaryKey === null || info.primaryKey === undefined) {
      await this.meilisearch.waitForTask(
        await this.index.update({ primaryKey: "id" }),
      );
    } else if (info.primaryKey !== "id") {
      throw new Error("The questions index must use id as its primary key");
    }
    await this.meilisearch.waitForTask(
      await this.index.updateSettings({
        searchableAttributes: [
          "text",
          "answerPartTexts",
          "categoryName",
          "categoryDescription",
          "internalDifficulty",
          "internalDevelopingStoryRisk",
        ],
      }),
    );
  }

  async search({ q, limit, offset }: QuestionSearchQuery) {
    try {
      const result = await this.index.search(q, {
        limit,
        offset,
        attributesToRetrieve: ["id"],
      });
      return {
        ids: result.hits.map((hit) => hit.id),
        query: result.query,
        limit,
        offset,
        estimatedTotalHits: result.estimatedTotalHits ?? 0,
      };
    } catch (error) {
      this.logFailure("search", error);
      throw new ServiceUnavailableException("Question search is unavailable");
    }
  }

  reconcile(ids: string[]): Promise<void> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return Promise.resolve();
    return this.enqueue(
      async () => {
        for (let offset = 0; offset < unique.length; offset += BATCH_SIZE) {
          await this.reconcileBatch(unique.slice(offset, offset + BATCH_SIZE));
        }
      },
      `questions ${JSON.stringify(unique)}`,
    );
  }

  reconcileCategories(ids: string[]): Promise<void> {
    if (ids.length === 0) return Promise.resolve();
    const unique = [...new Set(ids)];
    return this.enqueue(
      async () => {
        let after: string | undefined;
        for (;;) {
          const rows = await this.database.db
            .select({ id: question.id })
            .from(question)
            .where(
              and(
                sql`${question.categoryId} in (select value::uuid from jsonb_array_elements_text(${JSON.stringify(unique)}::jsonb))`,
                after ? gt(question.id, after) : undefined,
              ),
            )
            .orderBy(asc(question.id))
            .limit(BATCH_SIZE);
          if (rows.length === 0) break;
          await this.reconcileBatch(rows.map((row) => row.id));
          after = rows.at(-1)!.id;
        }
      },
      `categories ${JSON.stringify(unique)}`,
    );
  }

  private enqueue(action: () => Promise<void>, context: string): Promise<void> {
    // Reload committed rows inside this queue, so delayed requests cannot publish old snapshots.
    this.pending = this.pending.then(action).catch((error: unknown) => {
      this.logFailure(context, error);
    });
    return this.pending;
  }

  private async reconcileBatch(ids: string[]): Promise<void> {
    let taskUid: number | undefined;
    try {
      const rows = await this.database.db
        .select({ question, category })
        .from(question)
        .leftJoin(category, eq(question.categoryId, category.id))
        .where(inArray(question.id, ids));
      const existing = new Set(rows.map((row) => row.question.id));
      const missing = ids.filter((id) => !existing.has(id));
      if (rows.length > 0) {
        const task = await this.index.addDocuments(
          rows.map((row) => document(row.question, row.category)),
        );
        taskUid = task.taskUid;
        await this.meilisearch.waitForTask(task);
      }
      if (missing.length > 0) {
        taskUid = undefined;
        const task = await this.index.deleteDocuments(missing);
        taskUid = task.taskUid;
        await this.meilisearch.waitForTask(task);
      }
    } catch (error) {
      this.logFailure(
        `questions ${JSON.stringify(ids)}${taskUid === undefined ? "" : ` task ${taskUid}`}`,
        error,
      );
    }
  }

  private logFailure(context: string, error: unknown): void {
    this.logger.error(
      `Meilisearch ${context}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
