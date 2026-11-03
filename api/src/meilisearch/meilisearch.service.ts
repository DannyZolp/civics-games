import { Injectable, type OnModuleInit } from "@nestjs/common";
import { Meilisearch, type EnqueuedTask } from "meilisearch";

@Injectable()
export class MeilisearchService implements OnModuleInit {
  readonly db;

  constructor() {
    const host = process.env["MEILISEARCH_URL"]?.trim();
    if (
      !host ||
      !URL.canParse(host) ||
      !["http:", "https:"].includes(new URL(host).protocol)
    ) {
      throw new Error("MEILISEARCH_URL must be an HTTP or HTTPS URL");
    }
    const apiKey = process.env["MEILISEARCH_KEY"]?.trim();
    this.db = new Meilisearch({
      host,
      ...(apiKey ? { apiKey } : {}),
      timeout: 5_000,
    });
  }

  async onModuleInit(): Promise<void> {
    const health = await this.db.health();

    if (health.status !== "available") {
      throw new Error("Health endpoint unavailable.");
    }
  }

  async waitForTask(task: EnqueuedTask): Promise<void> {
    const result = await this.db.tasks.waitForTask(task, {
      timeout: 10_000,
      interval: 100,
    });
    if (result.status !== "succeeded") {
      throw new Error(
        `Meilisearch task ${task.taskUid} ${result.status}: ${result.error?.message ?? "unknown task error"}`,
      );
    }
  }
}
