import { handleParse } from "./handler.ts";

Deno.serve((request) =>
  handleParse(request, {
    supabaseUrl: Deno.env.get("SUPABASE_URL"),
    supabaseKey: Deno.env.get("SUPABASE_ANON_KEY") || request.headers.get("apikey"),
    apiKey: Deno.env.get("OPENAI_API_KEY")?.trim(),
    model:
      Deno.env.get("OPENAI_ROUND_PARSE_MODEL")?.trim() ||
      Deno.env.get("OPENAI_QUESTION_IMPORT_MODEL")?.trim(),
  }),
);
