import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { createClient } from "@supabase/supabase-js";
import { importedQuestionSchema, importedScriptSchema, reviewDraft } from "./draft.ts";
import { instructions, scriptInstructions } from "./instructions.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const reply = (status: number, error: string) =>
  Response.json({ error }, { status, headers });

export async function handleImport(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return reply(405, "Use POST to prepare a question.");
  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer "))
    return reply(401, "Sign in to import questions.");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseKey = Deno.env.get("SUPABASE_ANON_KEY") || request.headers.get("apikey");
  if (!supabaseUrl || !supabaseKey)
    return reply(503, "Supabase is not configured for question import.");

  const db = createClient(supabaseUrl, supabaseKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.auth.getUser(authorization.slice(7));
  if (error || !data.user) return reply(401, "Sign in again to import questions.");

  const body = await request.json().catch(() => null);
  if (typeof body?.markdown !== "string" || !body.markdown.trim()) {
    return reply(400, "Provide question text or one CSV record.");
  }
  const script = body.mode === "script";
  if (script && body.markdown.length > 500000)
    return reply(413, "Each script must fit within 500,000 characters.");
  if (!script && body.markdown.length > 64000)
    return reply(413, "Each question must fit within 64,000 characters.");
  const apiKey = Deno.env.get("OPENAI_API_KEY")?.trim();
  const model = Deno.env.get("OPENAI_QUESTION_IMPORT_MODEL")?.trim();
  if (!apiKey || !model)
    return reply(
      503,
      "Set OPENAI_API_KEY and OPENAI_QUESTION_IMPORT_MODEL in the Edge Function secrets.",
    );

  const categories: { id: string; name: string; folder: { name: string } | null }[] = [];
  const pageSize = 500;
  for (;;) {
    const { data: page, error } = await db
      .from("categories")
      .select("id,name,folder:topic_folders(name)")
      .order("id")
      .range(categories.length, categories.length + pageSize - 1)
      .abortSignal(request.signal)
      .overrideTypes<typeof categories, { merge: false }>();
    if (error) return reply(502, "Could not load question categories. Try again.");
    categories.push(...page);
    if (page.length < pageSize) break;
  }

  const openai = new OpenAI({ apiKey, timeout: 90000, maxRetries: 0 });
  try {
    const input = JSON.stringify({ markdown: body.markdown, categories });
    const options = { signal: request.signal };
    const response = script
      ? await openai.responses.parse(
          {
            model,
            input,
            instructions: scriptInstructions,
            text: { format: zodTextFormat(importedScriptSchema, "script_questions") },
            store: false,
          },
          options,
        )
      : await openai.responses.parse(
          {
            model,
            input,
            instructions,
            text: { format: zodTextFormat(importedQuestionSchema, "question_import") },
            store: false,
          },
          options,
        );
    if (
      response.output.some(
        (item) =>
          item.type === "message" && item.content.some((part) => part.type === "refusal"),
      )
    ) {
      return reply(422, "The model declined to prepare this question.");
    }
    if (response.status !== "completed" || !response.output_parsed) {
      return reply(502, "The import draft was incomplete. Try again.");
    }
    const parsed = response.output_parsed;
    return Response.json(
      "questions" in parsed
        ? {
            questions: parsed.questions.map(({ isBackup, question }) => ({
              isBackup,
              ...reviewDraft(question, categories),
            })),
          }
        : reviewDraft(parsed, categories),
      { headers },
    );
  } catch (error) {
    if (error instanceof OpenAI.APIConnectionTimeoutError)
      return reply(504, "Question import timed out. Try again.");
    if (error instanceof OpenAI.APIError && error.status === 429) {
      return reply(
        429,
        "OpenAI reached a rate or quota limit. Check project limits before retrying.",
      );
    }
    if (error instanceof OpenAI.APIError && error.code === "expired_secret_key") {
      return reply(
        503,
        "The OpenAI API key has expired. Update OPENAI_API_KEY in the Edge Function secrets.",
      );
    }
    if (error instanceof OpenAI.APIError && [401, 403, 404].includes(error.status ?? 0)) {
      return reply(503, "Check the Edge Function’s OpenAI API key and model access.");
    }
    return reply(502, "OpenAI could not prepare a usable question draft. Try again.");
  }
}
