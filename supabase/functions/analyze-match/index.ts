import { handleAnalyzeMatch } from "./handler.ts";

Deno.serve((request) =>
  handleAnalyzeMatch(request, {
    supabaseUrl: Deno.env.get("SUPABASE_URL"),
    supabaseKey: Deno.env.get("SUPABASE_ANON_KEY"),
    serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    apiKey: Deno.env.get("OPENAI_API_KEY")?.trim(),
    model:
      Deno.env.get("OPENAI_MATCH_ANALYSIS_MODEL")?.trim() ||
      Deno.env.get("OPENAI_QUESTION_IMPORT_MODEL")?.trim(),
  }),
);
