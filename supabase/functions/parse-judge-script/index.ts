import { handleParseJudgeScript } from "./handler.ts";

Deno.serve((request) =>
  handleParseJudgeScript(request, {
    supabaseUrl: Deno.env.get("SUPABASE_URL"),
    supabaseKey: Deno.env.get("SUPABASE_ANON_KEY") || request.headers.get("apikey"),
    apiKey: Deno.env.get("OPENAI_API_KEY")?.trim(),
    model:
      Deno.env.get("OPENAI_SCRIPT_IMPORT_MODEL")?.trim() ||
      Deno.env.get("OPENAI_QUESTION_IMPORT_MODEL")?.trim(),
  }),
);
