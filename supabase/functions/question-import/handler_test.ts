// Run with deno test --allow-env --config supabase/functions/question-import/deno.json <this file>.
import assert from "node:assert/strict";
import { corsHeaders } from "npm:@supabase/supabase-js@2.120.0/cors";
import { handleImport } from "./handler.ts";

Deno.test("browser preflight permits Supabase headers before sign-in", async () => {
  const origin = "https://app.test";
  const requested = corsHeaders["Access-Control-Allow-Headers"] + ", x-region";
  const response = await handleImport(
    new Request("https://edge.test/question-import", {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": requested,
      },
    }),
  );
  assert.equal(response.status, 204);
  assert.equal(response.body, null);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "*");
  assert.equal(response.headers.get("Access-Control-Allow-Methods"), "POST, OPTIONS");
  const allowed = response.headers.get("Access-Control-Allow-Headers")?.split(/,\s*/);
  for (const header of requested.split(/,\s*/))
    assert.ok(allowed?.includes(header), header);

  const unsigned = await handleImport(
    new Request("https://edge.test/question-import", {
      method: "POST",
      headers: { Origin: origin },
    }),
  );
  assert.equal(unsigned.status, 401);
  assert.equal(unsigned.headers.get("Access-Control-Allow-Origin"), "*");
});

const field = <T>(value: T) => ({ value, notes: "" });
function question(text: string, answer: string) {
  return {
    text: field(text),
    public: field(false),
    categoryId: field(null),
    newCategory: null,
    answerParts: field([{ id: 1, text: answer }]),
    answerEvaluationExpression: field("1"),
    internalNotes: field(null),
    internalDifficulty: field("medium"),
    internalDevelopingStoryRisk: field("low"),
  };
}

Deno.test(
  "mocked provider returns ordered script questions through the same bank draft converter as a single question",
  async () => {
    const settings = {
      SUPABASE_URL: "https://supabase.test",
      SUPABASE_ANON_KEY: "test-key",
      OPENAI_API_KEY: "mock-key",
      OPENAI_QUESTION_IMPORT_MODEL: "mock-model",
    };
    const previous = Object.fromEntries(
      Object.keys(settings).map((k) => [k, Deno.env.get(k)]),
    );
    const original = globalThis.fetch;
    const first = question("First question?", "First answer");
    const second = question("Second question?", "Second answer");
    const topics = [
      { id: crypto.randomUUID(), name: "Courts", folder: { name: "Judiciary" } },
    ];
    let script = true;
    let providerCalls = 0;
    try {
      for (const [key, value] of Object.entries(settings)) Deno.env.set(key, value);
      globalThis.fetch = async (url, options) => {
        const request = new Request(url, options);
        const path = new URL(request.url).pathname;
        if (path === "/auth/v1/user")
          return Response.json({ id: "user-id", aud: "authenticated" });
        if (path === "/rest/v1/categories") {
          assert.match(
            new URL(request.url).searchParams.get("select") ?? "",
            /folder:topic_folders\(name\)/,
          );
          return Response.json(topics);
        }
        assert.equal(path, "/v1/responses");
        const body = await request.json();
        assert.equal(
          body.text.format.name,
          script ? "script_questions" : "question_import",
        );
        assert.equal(JSON.parse(body.input).markdown, "Original script\nwith formatting");
        assert.deepEqual(JSON.parse(body.input).categories, topics);
        assert.equal(body.store, false);
        providerCalls++;
        return Response.json({
          id: "resp_fixture",
          object: "response",
          status: "completed",
          model: "mock-model",
          output: [
            {
              id: "msg_fixture",
              type: "message",
              role: "assistant",
              status: "completed",
              content: [
                {
                  type: "output_text",
                  annotations: [],
                  text: JSON.stringify(
                    script
                      ? {
                          questions: [
                            { question: first, isBackup: false },
                            { question: second, isBackup: true },
                          ],
                        }
                      : first,
                  ),
                },
              ],
            },
          ],
        });
      };
      const run = () =>
        handleImport(
          new Request("https://edge.test", {
            method: "POST",
            headers: {
              Authorization: "Bearer user-token",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              markdown: "Original script\nwith formatting",
              ...(script && { mode: "script" }),
            }),
          }),
        );
      const response = await run();
      const data = await response.json();
      assert.equal(response.status, 200, JSON.stringify(data));
      assert.deepEqual(
        data.questions.map((q: { input: { text: string }; isBackup: boolean }) => [
          q.input.text,
          q.isBackup,
        ]),
        [
          ["First question?", false],
          ["Second question?", true],
        ],
      );
      for (const draft of data.questions) {
        assert.equal(
          draft.input.answerEvaluationExpression,
          draft.input.answer_parts[0].id,
        );
        assert.match(draft.notes.categoryId, /category/i);
      }
      script = false;
      const single = await (await run()).json();
      assert.equal(single.input.text, data.questions[0].input.text);
      assert.equal(
        single.input.answer_parts[0].text,
        data.questions[0].input.answer_parts[0].text,
      );
      assert.equal(providerCalls, 2);
    } finally {
      globalThis.fetch = original;
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) Deno.env.delete(key);
        else Deno.env.set(key, value);
      }
    }
  },
);
