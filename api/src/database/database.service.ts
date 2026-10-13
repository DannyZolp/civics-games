import {
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import * as schema from "database";
import { defineRelations } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

@Injectable()
export class DatabaseService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pool: Pool;
  readonly db;

  constructor() {
    const connectionString = process.env["DATABASE_URL"]?.trim();
    if (!connectionString) {
      throw new Error("DATABASE_URL is required for the database connection");
    }

    this.pool = new Pool({ connectionString });
    this.pool.on("error", (error) => {
      this.logger.error("Unexpected PostgreSQL pool error", error.stack);
    });
    this.db = drizzle({
      client: this.pool,
      relations: defineRelations(schema),
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.pool.query("SELECT 1");
    } catch (error) {
      await this.pool.end();
      throw error;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
