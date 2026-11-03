import {
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import { Meilisearch } from "meilisearch";

@Injectable()
export class MeilisearchService implements OnModuleInit {
  private readonly logger = new Logger(MeilisearchService.name);
  readonly db;

  constructor() {
    this.db = new Meilisearch({
      host: process.env["MEILISEARCH_URL"]!,
      apiKey: process.env["MEILISEARCH_KEY"]!,
    });
  }

  async onModuleInit(): Promise<void> {
    const health = await this.db.health();

    if (health.status !== "available") {
      throw new Error("Health endpoint unavailable.");
    }
  }
}
