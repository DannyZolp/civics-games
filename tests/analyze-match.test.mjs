import assert from "node:assert/strict";
import { test } from "node:test";
import { handleAnalyzeMatch } from "../supabase/functions/analyze-match/handler.ts";

const matchId = crypto.randomUUID();
const config = {
  supabaseUrl: "https://db.test",
  supabaseKey: "anon",
  serviceKey: "writer",
  apiKey: "model-key",
  model: "test",
};
const request = () =>
  new Request("https://edge.test", {
    method: "POST",
    headers: { Authorization: "Bearer viewer" },
    body: JSON.stringify({ matchId }),
  });
const input = {
  planId: "plan",
  teams: ["North", "South"],
  script: [{ id: "q1", text: "Script prompt?", backup: true }],
  clips: [
    {
      part: 1,
      startMs: 500,
      lines: [{ number: 2, startMs: 450, text: "Spoken prompt?" }],
    },
    {
      part: 2,
      startMs: 0,
      lines: [{ number: 2, startMs: 200, text: "Off-script prompt?" }],
    },
  ],
};
const source = { input, sourceHash: "source-hash", previousRevision: "last-result" };
const question = {
  part: 1,
  cue: 2,
  scriptId: "q1",
  prompt: "Spoken prompt?",
  rebound: "offered",
  award: "team1",
  attempts: [
    { team: "team2", answer: "A", ruling: "rejected", judgeWords: "No" },
    { team: "team1", answer: "B", ruling: "accepted", judgeWords: "Correct" },
  ],
  judgeRuling: null,
};
const offScript = {
  part: 2,
  cue: 2,
  scriptId: null,
  prompt: "Off-script prompt?",
  attempts: [],
  judgeRuling: null,
  rebound: "unclear",
  award: "unclear",
};
const model = (questions) =>
  Response.json({
    status: "completed",
    output: [
      {
        type: "message",
        content: [{ type: "output_text", text: JSON.stringify({ questions }) }],
      },
    ],
  });

test("reads under caller permissions, analyzes the full source, and atomically saves grounded questions", async () => {
  const calls = [];
  const response = await handleAnalyzeMatch(request(), config, async (url, init) => {
    calls.push(new URL(url).pathname);
    const body = JSON.parse(init.body);
    switch (new URL(url).pathname) {
      case "/rest/v1/rpc/match_analysis_source":
        assert.equal(init.headers.Authorization, "Bearer viewer");
        assert.deepEqual(body, { target_match: matchId });
        return Response.json(source);
      case "/v1/responses":
        assert.equal(init.headers.Authorization, "Bearer model-key");
        assert.deepEqual(JSON.parse(body.input), input);
        assert.equal(body.store, false);
        assert.equal(body.text.format.strict, true);
        return model([question, offScript]);
      case "/rest/v1/rpc/save_match_analysis":
        assert.equal(init.headers.Authorization, "Bearer writer");
        assert.equal(body.target_match, matchId);
        assert.equal(body.expected_hash, source.sourceHash);
        assert.equal(body.previous_revision, source.previousRevision);
        assert.deepEqual(body.questions[0].attempts, question.attempts);
        assert.deepEqual(body.questions[0].script, input.script[0]);
        assert.equal(body.questions[0].startMs, 500);
        assert.equal(body.questions[1].startMs, 200);
        assert.equal(body.questions[1].script, null);
        return Response.json(true);
      default:
        throw new Error("Unexpected request");
    }
  });
  assert.equal(calls.length, 3);
  assert.deepEqual(await response.json(), { questionCount: 2 });
});

test("missing inputs or permissions never trigger a model request", async () => {
  for (const [db, status] of [
    [new Response(null, { status: 403 }), 401],
    [Response.json(null), 404],
    ...[{ planId: null }, { script: [] }, { clips: [] }].map((change) => [
      Response.json({ ...source, input: { ...input, ...change } }),
      422,
    ]),
  ]) {
    let calls = 0;
    const res = await handleAnalyzeMatch(request(), config, async () => {
      calls++;
      return db;
    });
    assert.equal(calls, 1);
    assert.equal(res.status, status);
  }
});

test("incomplete responses, invented references, and invalid rulings preserve the previous result", async () => {
  for (const invalid of [
    Response.json({ status: "incomplete" }),
    model([{ ...question, cue: 999 }]),
    model([{ ...question, scriptId: "another-round" }]),
    model([{ ...question, award: "both" }]),
    model([{ ...question, attempts: [{ ...question.attempts[0], ruling: null }] }]),
  ]) {
    let calls = 0;
    const res = await handleAnalyzeMatch(request(), config, async () =>
      ++calls === 1 ? Response.json(source) : invalid,
    );
    assert.ok(res.status >= 400);
    assert.equal(calls, 2);
  }
});

test("a concurrent edit is reported and an empty completed review can be saved", async () => {
  for (const saved of [true, false]) {
    const responses = [Response.json(source), model([]), Response.json(saved)];
    const res = await handleAnalyzeMatch(request(), config, async () =>
      responses.shift(),
    );
    assert.equal(res.status, saved ? 200 : 409);
    assert.equal(responses.length, 0);
  }
});
