import assert from "node:assert/strict";
import { test } from "node:test";
import { handleScriptImport } from "../supabase/functions/script-import/handler.ts";
import { handleParseJudgeScript } from "../supabase/functions/parse-judge-script/handler.ts";

const settings = {
  supabaseUrl: "https://supabase.test",
  supabaseKey: "publishable",
  apiKey: "server-secret",
  model: "document-model",
};
const scriptText = "Round one\n\n1. Read the question.\n";
const completed = {
  status: "completed",
  output: [{ type: "message", content: [{ type: "output_text", text: scriptText }] }],
};

function request(name = "Round.PDF", bytes = [37, 80, 68, 70, 0, 255]) {
  const form = new FormData();
  form.set("file", new File([Uint8Array.from(bytes)], name));
  return new Request("https://edge.test/script-import", {
    method: "POST",
    headers: { Authorization: "Bearer user-token" },
    body: form,
  });
}

function provider({
  authStatus = 200,
  output = completed,
  analyzeStatus = 200,
  uploadStatus = 200,
} = {}) {
  const calls = [];
  const send = async (url, init) => {
    const path = new URL(url).pathname;
    calls.push({ path, ...init });
    if (path === "/auth/v1/user") {
      assert.deepEqual(init.headers, {
        Authorization: "Bearer user-token",
        apikey: "publishable",
      });
      return Response.json({ id: "user" }, { status: authStatus });
    }
    assert.equal(init.headers.Authorization, "Bearer server-secret");
    if (path === "/v1/files")
      return Response.json({ id: "file-test" }, { status: uploadStatus });
    if (path === "/v1/responses") return Response.json(output, { status: analyzeStatus });
    assert.equal(path, "/v1/files/file-test");
    assert.equal(init.method, "DELETE");
    return Response.json({ deleted: true });
  };
  return { send, calls };
}

for (const [name, type, bytes] of [
  ["Round.PDF", "application/pdf", [37, 80, 68, 70, 0, 255, 3]],
  [
    "Révision.docx",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    [80, 75, 3, 4, 0, 254],
  ],
])
  test(
    "sends the original " + name + " to OpenAI and removes it after analysis",
    async () => {
      const { send, calls } = provider();
      const response = await handleScriptImport(request(name, bytes), settings, send);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { text: scriptText });
      assert.deepEqual(
        calls.map((call) => call.path),
        ["/auth/v1/user", "/v1/files", "/v1/responses", "/v1/files/file-test"],
      );
      const form = calls[1].body;
      assert.equal(form.get("purpose"), "user_data");
      assert.equal(form.get("expires_after[seconds]"), "3600");
      const uploaded = form.get("file");
      assert.equal(uploaded.name, name);
      assert.equal(uploaded.type, type);
      assert.deepEqual([...new Uint8Array(await uploaded.arrayBuffer())], bytes);
      const body = JSON.parse(calls[2].body);
      assert.equal(body.store, false);
      assert.equal(body.model, settings.model);
      assert.deepEqual(body.input[0].content[0], {
        type: "input_file",
        file_id: "file-test",
      });
    },
  );

test("auth, empty files, unsupported formats and oversized bodies fail before any provider call", async () => {
  const denied = provider({ authStatus: 401 });
  assert.equal((await handleScriptImport(request(), settings, denied.send)).status, 401);
  assert.deepEqual(
    denied.calls.map((call) => call.path),
    ["/auth/v1/user"],
  );
  const { send, calls } = provider();
  const oversized = request();
  oversized.headers.set("Content-Length", "51000000");
  for (const [input, status] of [
    [request("Empty.pdf", []), 400],
    [request("file.zip"), 415],
    [oversized, 413],
  ]) {
    assert.equal((await handleScriptImport(input, settings, send)).status, status);
  }
  assert.ok(calls.every((call) => call.path === "/auth/v1/user"));
});

test("refusals, partial output and provider errors never become review drafts", async () => {
  for (const options of [
    { output: { status: "incomplete", output: completed.output } },
    {
      output: {
        status: "completed",
        output: [{ type: "message", content: [{ type: "refusal" }] }],
      },
    },
    { output: { status: "completed", output: [] } },
    { analyzeStatus: 429 },
  ]) {
    const { send, calls } = provider(options);
    const result = await handleScriptImport(request(), settings, send);
    assert.equal(result.status, options.analyzeStatus ?? 422);
    assert.equal((await result.json()).text, undefined);
    assert.equal(calls.at(-1).method, "DELETE");
  }
  const { send, calls } = provider({ uploadStatus: 401 });
  assert.equal((await handleScriptImport(request(), settings, send)).status, 503);
  assert.equal(calls.length, 2);
});

test("canceling analysis still removes the uploaded file", async () => {
  const controller = new AbortController();
  const input = new Request(request(), { signal: controller.signal });
  const { send, calls } = provider();
  const response = await handleScriptImport(input, settings, async (url, init) => {
    if (new URL(url).pathname === "/v1/responses") {
      controller.abort();
      init.signal.throwIfAborted();
    }
    return send(url, init);
  });
  assert.equal(response.status, 504);
  assert.equal(calls.at(-1).method, "DELETE");
  assert.equal(calls.at(-1).signal.aborted, false);
});

const pairs = [
  {
    question: "Name both offices.\n\n1. Head of state\n2. Head of the Senate",
    answer: "1. President\n2. Vice president\n\nAccept the full titles.",
    isBackup: false,
  },
  {
    question: "Which branch interprets laws?",
    answer: "The *judicial* branch.",
    isBackup: true,
  },
];
const expected = [
  "**Question**\n\nName both offices.\n\n1. Head of state\n2. Head of the Senate\n\n**Answer**\n\n1. President\n2. Vice president\n\nAccept the full titles.",
  "**Backup question**\n\nWhich branch interprets laws?\n\n**Answer**\n\nThe *judicial* branch.",
];
const structured = (data) => ({
  status: "completed",
  output: [
    { type: "message", content: [{ type: "output_text", text: JSON.stringify(data) }] },
  ],
});
const source =
  "Round 1\nQ1. " +
  pairs[0].question +
  "\nBackup questions\nQ2. " +
  pairs[1].question +
  "\nAnswer key\n1. " +
  pairs[0].answer +
  "\n2. " +
  pairs[1].answer;

for (const name of ["Final.DOCX", "Final.pdf", "Final.Markdown", "Final.txt"]) {
  test(
    "parse-judge-script accepts " + name + " and returns ordered Markdown pairs",
    async () => {
      const { send, calls } = provider({ output: structured({ pairs }) });
      const binary = /pdf|docx/i.test(name);
      const bytes = binary
        ? Uint8Array.from([0, 128, 255])
        : new TextEncoder().encode(source);
      const response = await handleParseJudgeScript(request(name, bytes), settings, send);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), expected);
      const body = JSON.parse(calls.find((call) => call.path === "/v1/responses").body);
      assert.equal(body.text.format.type, "json_schema");
      assert.equal(body.text.format.strict, true);
      if (binary) {
        const file = calls.find((call) => call.path === "/v1/files").body.get("file");
        assert.equal(file.name, name);
        assert.deepEqual(new Uint8Array(await file.arrayBuffer()), bytes);
        assert.deepEqual(body.input[0].content[0], {
          type: "input_file",
          file_id: "file-test",
        });
        assert.equal(calls.at(-1).method, "DELETE");
      } else {
        assert.deepEqual(body.input[0].content[0], { type: "input_text", text: source });
        assert.ok(calls.every((call) => !call.path.includes("/files")));
      }
    },
  );
}

test("paste accepts text or Markdown and an empty match set is an empty JSON array", async () => {
  for (const contentType of ["text/plain; charset=utf-8", "text/markdown"]) {
    const input = new Request("https://edge.test/parse-judge-script", {
      method: "POST",
      headers: { Authorization: "Bearer user-token", "Content-Type": contentType },
      body: "Opening remarks only.",
    });
    const { send, calls } = provider({ output: structured({ pairs: [] }) });
    const response = await handleParseJudgeScript(input, settings, send);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), []);
    assert.equal(
      JSON.parse(calls.at(-1).body).input[0].content[0].text,
      "Opening remarks only.",
    );
  }
});

test("a malformed pair rejects the entire result and releases the document", async () => {
  const { send, calls } = provider({
    output: structured({
      pairs: [pairs[0], { question: "Extra question?", answer: "  " }],
    }),
  });
  const response = await handleParseJudgeScript(request(), settings, send);
  assert.equal(response.status, 502);
  assert.equal(calls.at(-1).method, "DELETE");
});

test("invalid UTF-8 cannot be mistaken for script text", async () => {
  const { calls, send } = provider();
  const response = await handleParseJudgeScript(
    request("file.txt", [0xff, 0xfe, 0x00]),
    settings,
    send,
  );
  assert.equal(response.status, 422);
  assert.deepEqual(
    calls.map((call) => call.path),
    ["/auth/v1/user"],
  );
});
