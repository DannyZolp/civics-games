import { config } from "dotenv";

// The package scripts run Drizzle Kit from the database workspace.
config({ path: "../api/.env" });

const url = process.env["DATABASE_URL"];
if (!url) throw new Error("DATABASE_URL is required for migrations");

export default {
  dialect: "postgresql",
  schema: "./src/index.ts",
  out: "../api/migrations",
  dbCredentials: { url },
};
