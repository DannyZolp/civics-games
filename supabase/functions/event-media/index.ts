import postgres from "npm:postgres@3.4.7";
import { uploadDatabaseUrl } from "../event-video-upload/handler.ts";
import { handleEventMedia } from "./handler.ts";

const databaseUrl = Deno.env.get("SUPABASE_DB_URL");
const sql = databaseUrl
  ? postgres(uploadDatabaseUrl(databaseUrl), {
      prepare: false,
      max: 1,
      idle_timeout: 20,
      connect_timeout: 10,
    })
  : null;

Deno.serve((request) =>
  handleEventMedia(
    request,
    {
      supabaseUrl: Deno.env.get("SUPABASE_URL"),
      supabaseKey: Deno.env.get("SUPABASE_ANON_KEY") || request.headers.get("apikey"),
      accountId: Deno.env.get("CLOUDFLARE_ACCOUNT_ID"),
      apiToken: Deno.env.get("CLOUDFLARE_STREAM_API_TOKEN"),
    },
    fetch,
    async (userId, eventId, videoId, removeStream) => {
      if (!sql) throw new Error("Recording database is unavailable");
      await sql.begin(async (tx) => {
        const [recording] = await tx`
      select private.delete_event_recording(${userId}, ${eventId}, ${videoId}) as stream_ids
    `;
        for (const uid of recording.stream_ids) await removeStream(uid);
      });
    },
  ),
);
