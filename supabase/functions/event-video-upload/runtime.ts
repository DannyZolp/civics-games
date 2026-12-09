import postgres from "npm:postgres@3.4.7";
import {
  STREAM_MAX_DURATION_SECONDS,
  uploadDatabaseUrl,
  UploadError,
} from "./handler.ts";

const databaseUrl = Deno.env.get("SUPABASE_DB_URL");
export const sql = databaseUrl
  ? postgres(uploadDatabaseUrl(databaseUrl), {
      prepare: false,
      max: 1,
      idle_timeout: 20,
      connect_timeout: 10,
    })
  : null;
const accountId = Deno.env.get("CLOUDFLARE_ACCOUNT_ID")?.trim();
const apiToken = Deno.env.get("CLOUDFLARE_STREAM_API_TOKEN")?.trim();
const maxDurationSeconds = Number(
  Deno.env.get("CLOUDFLARE_STREAM_MAX_DURATION_SECONDS") || STREAM_MAX_DURATION_SECONDS,
);

export function streamConfig() {
  if (
    !accountId ||
    !apiToken ||
    !Number.isInteger(maxDurationSeconds) ||
    maxDurationSeconds < 1 ||
    maxDurationSeconds > STREAM_MAX_DURATION_SECONDS
  ) {
    throw new UploadError(503, "Configure the Cloudflare Stream function secrets.");
  }
  return { accountId, apiToken, maxDurationSeconds };
}
