import assert from "node:assert/strict";
import { test } from "node:test";
import { handleEventMedia } from "../supabase/functions/event-media/handler.ts";

const eventId = crypto.randomUUID();
const userId = crypto.randomUUID();
const config = {
  supabaseUrl: "https://db.test",
  supabaseKey: "anon",
  accountId: "account",
  apiToken: "stream",
};
const clipIds = Array.from({ length: 6 }, () => crypto.randomUUID());
const rows = ["pendingupload", "queued", "ready", "deleted", "unavailable", null].map(
  (uid, i) => ({
    id: clipIds[i],
    cloudflare_stream_id: uid,
    part_number: i + 1,
    created_proposal:
      i === 2 ? [{ name: "Round 1", start_ms: 2000, end_ms: 9000 }] : null,
    event_video_transcripts: i === 2 ? { event_video_id: clipIds[i] } : null,
  }),
);

function request(videoId, action) {
  return new Request("https://edge.test/event-media", {
    method: "POST",
    headers: { Authorization: "Bearer viewer" },
    body: JSON.stringify({ eventId, videoId, action }),
  });
}

function provider() {
  const signed = [];
  async function send(input, init) {
    const url = new URL(input);
    if (url.hostname === "db.test") {
      assert.equal(init.headers.Authorization, "Bearer viewer");
      if (url.pathname === "/auth/v1/user")
        return Response.json({ id: userId, role: "authenticated" });
      assert.equal(url.searchParams.get("event_id"), "eq." + eventId);
      assert.equal(
        url.searchParams.get("select"),
        "id,part_number,cloudflare_stream_id,created_proposal:created_rounds->proposal,event_video_transcripts(event_video_id)",
      );
      assert.equal(url.searchParams.get("order"), "part_number.asc");
      const filter = url.searchParams.get("id");
      return Response.json(rows.filter((row) => !filter || filter === "eq." + row.id));
    }
    assert.equal(init.headers.Authorization, "Bearer stream");
    const uid = url.pathname.split("/").pop();
    if (uid === "token") {
      signed.push(url.pathname);
      return Response.json({ result: { token: "signed-player-token" } });
    }
    if (uid === "deleted") return new Response(null, { status: 404 });
    if (uid === "unavailable") return new Response(null, { status: 503 });
    return Response.json({
      success: true,
      result: {
        uid,
        status: { state: uid },
        readyToStream: uid === "ready",
        playback: {
          hls:
            "https://customer-test.cloudflarestream.com/" + uid + "/manifest/video.m3u8",
        },
      },
    });
  }
  return { signed, send };
}

test("event media lists every stored part, including unavailable recordings and unused reservations", async () => {
  const { signed, send } = provider();
  const response = await handleEventMedia(request(), config, send);
  assert.deepEqual(await response.json(), {
    clips: [
      { id: rows[0].id, part: 1, hasTranscript: false, status: "pending" },
      { id: rows[1].id, part: 2, hasTranscript: false, status: "processing" },
      {
        id: rows[2].id,
        part: 3,
        hasTranscript: true,
        roundsCreated: true,
        approvedRounds: rows[2].created_proposal,
        status: "ready",
      },
      { id: rows[3].id, part: 4, hasTranscript: false, status: "unavailable" },
      { id: rows[4].id, part: 5, hasTranscript: false, status: "unavailable" },
      { id: rows[5].id, part: 6, hasTranscript: false, status: "pending" },
    ],
    unavailable: 2,
  });
  assert.deepEqual(signed, []);
});

test("a verified workspace user can remove a recording and retry after a provider copy was deleted", async () => {
  const videoId = rows[2].id;
  const removed = [];
  const db = provider().send;
  const send = async (input, init) => {
    const url = new URL(input);
    if (url.hostname === "db.test") return db(input, init);
    assert.equal(init.method, "DELETE");
    assert.equal(init.headers.Authorization, "Bearer stream");
    removed.push(url.pathname);
    return url.pathname.endsWith("/expired")
      ? Response.json({ success: false }, { status: 404 })
      : new Response(null, { status: 204 });
  };
  const response = await handleEventMedia(
    request(videoId, "delete"),
    config,
    send,
    async (actor, event, id, remove) => {
      assert.equal(actor, userId);
      assert.equal(event, eventId);
      assert.equal(id, videoId);
      await remove("current");
      await remove("expired");
    },
  );
  assert.deepEqual(await response.json(), { deleted: true });
  assert.deepEqual(removed, [
    "/client/v4/accounts/account/stream/current",
    "/client/v4/accounts/account/stream/expired",
  ]);
});

test("deletion requires a selected recording and a valid session and reports provider failures", async () => {
  const req = () => request(rows[0].id, "delete");
  assert.equal(
    (
      await handleEventMedia(
        request(undefined, "delete"),
        config,
        assert.fail,
        assert.fail,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await handleEventMedia(
        req(),
        config,
        async () => new Response(null, { status: 401 }),
        assert.fail,
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await handleEventMedia(
        req(),
        config,
        async () => Response.json({ id: userId, role: "anon" }),
        assert.fail,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await handleEventMedia(
        req(),
        config,
        async () =>
          Response.json({ id: userId, role: "authenticated", is_anonymous: true }),
        assert.fail,
      )
    ).status,
    403,
  );
  const db = provider().send;
  assert.equal(
    (
      await handleEventMedia(req(), config, db, async () => {
        throw Object.assign(new Error("insufficient_privilege"), { code: "42501" });
      })
    ).status,
    403,
  );
  const response = await handleEventMedia(
    req(),
    config,
    (input, init) =>
      new URL(input).hostname === "db.test"
        ? db(input, init)
        : new Response(null, { status: 503 }),
    async (_actor, _event, _video, remove) => remove("current"),
  );
  assert.equal(response.status, 503);
});

test("signs playback only for a ready recording readable in the selected event", async () => {
  const { signed, send } = provider();
  for (const id of [rows[0].id, rows[1].id, crypto.randomUUID()]) {
    assert.equal((await handleEventMedia(request(id), config, send)).status, 404);
  }
  const response = await handleEventMedia(request(rows[2].id), config, send);
  assert.deepEqual(await response.json(), {
    playerUrl: "https://customer-test.cloudflarestream.com/signed-player-token/iframe",
  });
  assert.deepEqual(signed, ["/client/v4/accounts/account/stream/ready/token"]);
});

test("anonymous and expired sessions cannot list media or obtain player tokens", async () => {
  const anonymous = request();
  anonymous.headers.delete("Authorization");
  assert.equal((await handleEventMedia(anonymous, config, assert.fail)).status, 401);
  const denied = await handleEventMedia(request(rows[2].id), config, async (url) => {
    assert.equal(new URL(url).hostname, "db.test");
    return new Response(null, { status: 401 });
  });
  assert.equal(denied.status, 401);
});
