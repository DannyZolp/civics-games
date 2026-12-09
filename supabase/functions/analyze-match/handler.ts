import {
  format,
  instructions,
  resolveQuestions,
  type AnalysisInput,
} from "./analysis.ts";

type Settings = {
  supabaseUrl?: string;
  supabaseKey?: string;
  serviceKey?: string;
  apiKey?: string;
  model?: string;
};
type Source = {
  input: AnalysisInput;
  sourceHash: string;
  previousRevision: string | null;
};
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const reply = (status: number, body: unknown) => Response.json(body, { status, headers });

export async function handleAnalyzeMatch(
  request: Request,
  config: Settings,
  send: typeof fetch = fetch,
) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST")
    return reply(405, { error: "Use POST to analyze a match." });
  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer "))
    return reply(401, { error: "Sign in to analyze a match." });
  const body = await request.json().catch(() => null);
  if (
    typeof body?.matchId !== "string" ||
    !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(body.matchId)
  ) {
    return reply(400, { error: "Provide a valid match ID." });
  }
  const { supabaseUrl, supabaseKey, serviceKey } = config;
  if (!supabaseUrl || !supabaseKey || !serviceKey)
    return reply(503, { error: "Match analysis storage is unavailable." });
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(120_000)]);
  function post(url: URL | string, token: string, payload: unknown, key?: string) {
    return send(url, {
      method: "POST",
      signal,
      headers: {
        Authorization: token,
        "Content-Type": "application/json",
        ...(key && { apikey: key }),
      },
      body: JSON.stringify(payload),
    });
  }
  try {
    const source = await post(
      new URL("/rest/v1/rpc/match_analysis_source", supabaseUrl),
      authorization,
      { target_match: body.matchId },
      supabaseKey,
    );
    if ([401, 403].includes(source.status))
      return reply(401, { error: "Sign in to analyze a match." });
    if (!source.ok)
      return reply(502, { error: "Could not load the match and round script." });
    const data: Source | null = await source.json();
    if (!data) return reply(404, { error: "Match not found." });
    const { input } = data;
    if (!input.planId || !input.script.length)
      return reply(422, { error: "Assign a judge script with questions to this round." });
    if (!input.clips.some((clip) => clip.lines.length))
      return reply(422, { error: "This match needs a bounded transcript with speech." });
    if (!config.apiKey || !config.model)
      return reply(503, { error: "Configure the OpenAI key and match analysis model." });

    const response = await post(
      "https://api.openai.com/v1/responses",
      "Bearer " + config.apiKey,
      {
        model: config.model,
        instructions,
        input: JSON.stringify(input),
        text: { format },
        store: false,
      },
    );
    if (response.status === 429)
      return reply(429, {
        error: "OpenAI reached a rate or quota limit. Try again later.",
      });
    const result = await response.json();
    if (response.status === 413 || result?.error?.code === "context_length_exceeded") {
      return reply(413, {
        error:
          "The script and transcript exceed the model’s input limit. Choose a larger-context model.",
      });
    }
    if (!response.ok || result.status !== "completed")
      return reply(502, { error: "OpenAI could not finish the match analysis." });
    const parts = result.output
      .filter((item: { type: string }) => item.type === "message")
      .flatMap((item: { content: unknown[] }) => item.content);
    if (parts.some((p: { type: string }) => p.type === "refusal"))
      return reply(422, { error: "OpenAI declined to analyze this match." });
    let questions;
    try {
      const output = parts
        .filter((p: { type: string }) => p.type === "output_text")
        .map((p: { text: string }) => p.text)
        .join("");
      questions = resolveQuestions(JSON.parse(output), input);
    } catch {
      return reply(422, {
        error:
          "The analysis contained invalid questions or transcript references. Try again.",
      });
    }
    const saved = await post(
      new URL("/rest/v1/rpc/save_match_analysis", supabaseUrl),
      "Bearer " + serviceKey,
      {
        target_match: body.matchId,
        expected_hash: data.sourceHash,
        previous_revision: data.previousRevision,
        questions,
      },
      serviceKey,
    );
    if (!saved.ok)
      return reply(502, { error: "Could not save the match analysis. Try again." });
    if (!(await saved.json()))
      return reply(409, {
        error: "The match inputs or saved analysis changed. Refresh and try again.",
      });
    return reply(200, { questionCount: questions.length });
  } catch {
    return signal.aborted
      ? reply(504, { error: "Match analysis was interrupted or timed out." })
      : reply(502, { error: "Could not complete the match analysis. Try again." });
  }
}
