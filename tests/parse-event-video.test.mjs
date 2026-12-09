import assert from "node:assert/strict";
import { test } from "node:test";
import { handleParse } from "../supabase/functions/parse-event-video/handler.ts";

const videoId = crypto.randomUUID();
const revision = crypto.randomUUID();
const config = {
  supabaseUrl: "https://db.test",
  supabaseKey: "anon",
  apiKey: "openai-key",
  model: "test-model",
};
const request = () =>
  new Request("https://edge.test", {
    method: "POST",
    headers: { Authorization: "Bearer viewer" },
    body: JSON.stringify({ videoId }),
  });
const cues = Array.from({ length: 1500 }, (_, i) => ({
  cue: i + 1,
  start_ms: i * 1000,
  end_ms: (i + 1) * 1000,
  text: "Line " + i,
}));
const source = () => Response.json({ revision, cues });
function model(rounds) {
  return Response.json({
    status: "completed",
    output: [
      {
        type: "message",
        content: [{ type: "output_text", text: JSON.stringify({ rounds }) }],
      },
    ],
  });
}

test("sends all stored cues, resolves labeled bounds, and returns a draft without saving", async () => {
  let calls = 0;
  const proposal = {
    name: "Round 2",
    first_cue: 50,
    last_cue: 1499,
    matchups: [
      { first_cue: 50, last_cue: 900, team1: "North", team2: "South" },
      { first_cue: 902, last_cue: 1499, team1: "Unsure", team2: "East" },
    ],
  };
  const response = await handleParse(request(), config, async (url, init) => {
    calls++;
    if (calls === 1) {
      assert.equal(String(url), "https://db.test/rest/v1/rpc/event_video_round_source");
      assert.equal(init.headers.Authorization, "Bearer viewer");
      assert.deepEqual(JSON.parse(init.body), { video_id: videoId });
      return source();
    }
    assert.equal(String(url), "https://api.openai.com/v1/responses");
    assert.equal(init.headers.Authorization, "Bearer openai-key");
    const body = JSON.parse(init.body);
    assert.deepEqual(JSON.parse(body.input), { cues });
    assert.equal(body.store, false);
    assert.match(body.instructions, /speeches/);
    assert.match(body.instructions, /"Unsure"/);
    assert.equal(body.text.format.strict, true);
    return model([proposal]);
  });
  assert.equal(calls, 2);
  assert.deepEqual(await response.json(), {
    revision,
    rounds: [
      {
        name: "Round 2",
        start_ms: 49000,
        end_ms: 1499000,
        matchups: [
          { start_ms: 49000, end_ms: 900000, team1: "North", team2: "South" },
          { start_ms: 901000, end_ms: 1499000, team1: "Unsure", team2: "East" },
        ],
        firstText: "Line 49",
        lastText: "Line 1498",
      },
    ],
  });
});

test("unavailable, empty, or unauthorized transcripts never reach OpenAI", async () => {
  for (const [db, status] of [
    [new Response(null, { status: 401 }), 401],
    [Response.json(null), 404],
    [Response.json({ revision, cues: [] }), 422],
  ]) {
    const res = await handleParse(request(), config, async (url) => {
      assert.equal(new URL(url).hostname, "db.test");
      return db;
    });
    assert.equal(res.status, status);
  }
  const noSession = request();
  noSession.headers.delete("Authorization");
  assert.equal((await handleParse(noSession, config, assert.fail)).status, 401);
});

test("silence between rounds is allowed, invented or overlapping cue ranges are rejected", async () => {
  const first = { name: "Round 1", first_cue: 55, last_cue: 62, matchups: [] };
  for (const [rounds, status] of [
    [[], 200],
    [[first, { ...first, first_cue: 69, last_cue: 80 }], 200],
    [[first, first], 422],
    [[{ ...first, last_cue: 1600 }], 422],
    [[{ ...first, last_cue: 54 }], 422],
  ]) {
    const res = await handleParse(request(), config, async (url) =>
      new URL(url).hostname === "db.test" ? source() : model(rounds),
    );
    assert.equal(res.status, status);
  }
});

test("unknown teams are independent and matchups stay inside their round", async () => {
  const round = { name: "Round 1", first_cue: 55, last_cue: 62 };
  const match = { first_cue: 55, last_cue: 62, team1: "Unsure", team2: "Unsure" };
  for (const [change, status] of [
    [{}, 200],
    [{ team1: "North" }, 200],
    [{ team2: "" }, 422],
    [{ first_cue: 54 }, 422],
    [{ last_cue: 63 }, 422],
  ]) {
    const res = await handleParse(request(), config, async (url) =>
      new URL(url).hostname === "db.test"
        ? source()
        : model([{ ...round, matchups: [{ ...match, ...change }] }]),
    );
    assert.equal(res.status, status);
    if (status === 200) {
      const [pair] = (await res.json()).rounds[0].matchups;
      assert.deepEqual([pair.team1, pair.team2], [change.team1 ?? "Unsure", "Unsure"]);
    }
  }
});
