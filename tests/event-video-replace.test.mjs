import assert from "node:assert/strict";
import { test } from "node:test";
import {
  replacementRequest,
  replaceUpload,
} from "../supabase/functions/event-video-replace/handler.ts";

const config = { accountId: "test", apiToken: "test", maxDurationSeconds: 36000 };
const input = {
  eventVideoId: crypto.randomUUID(),
  eventId: crypto.randomUUID(),
  replacementId: crypto.randomUUID(),
  previousStreamId: "old-uid",
  action: "reserve",
  fileSizeBytes: 100,
};
const reservation = {
  uid: "new-uid",
  size: 100,
  expiresAt: new Date(Date.now() + 3600000),
  url: "https://upload.test/new",
};
const status = (state) => async () =>
  Response.json({ success: true, result: { uid: reservation.uid, status: { state } } });

test("replacement requires the selected event, operation and previous link", () => {
  assert.equal(replacementRequest(input).previousStreamId, "old-uid");
  assert.equal(
    replacementRequest({ ...input, previousStreamId: null }).previousStreamId,
    null,
  );
  for (const change of [
    { action: "append" },
    { eventId: undefined },
    { previousStreamId: undefined },
    { fileSizeBytes: undefined },
  ]) {
    assert.throws(() => replacementRequest({ ...input, ...change }), { status: 400 });
  }
});

test("reserves a new upload without switching the linked video", async () => {
  const staged = [];
  const result = await replaceUpload(
    config,
    input,
    "reserve",
    { stage: async (upload) => staged.push(upload), link: assert.fail },
    async (url, init) => {
      assert.ok(url.endsWith("?direct_user=true"));
      assert.equal(init.headers.get("Upload-Length"), "100");
      return new Response(null, {
        status: 201,
        headers: { Location: reservation.url, "stream-media-id": reservation.uid },
      });
    },
  );
  assert.equal(staged[0].cloudflareStreamId, reservation.uid);
  assert.deepEqual(result, { status: "upload", uploadURL: reservation.url });
});

test("partial uploads resume and incomplete or failed replacements never change the active link", async () => {
  const store = { reservation, stage: assert.fail, link: assert.fail };
  assert.deepEqual(
    await replaceUpload(config, input, "reserve", store, status("pendingupload")),
    { status: "upload", uploadURL: reservation.url },
  );
  assert.deepEqual(
    await replaceUpload(config, input, "finish", store, status("pendingupload")),
    { status: "pending" },
  );
  await assert.rejects(replaceUpload(config, input, "finish", store, status("error")), {
    status: 409,
  });
  await assert.rejects(
    replaceUpload(config, input, "finish", store, async () =>
      Response.json({ success: false }, { status: 503 }),
    ),
    { status: 502 },
  );
  await assert.rejects(
    replaceUpload(config, { ...input, fileSizeBytes: 1 }, "reserve", store, assert.fail),
    { status: 409 },
  );
});

test("recovers a lost upload acknowledgment and links only the provider-confirmed reserved UID", async () => {
  const links = [];
  const store = { reservation, stage: assert.fail, link: async (uid) => links.push(uid) };
  assert.deepEqual(
    await replaceUpload(config, input, "reserve", store, status("ready")),
    { status: "uploaded" },
  );
  assert.deepEqual(links, []);
  assert.deepEqual(
    await replaceUpload(config, input, "finish", store, status("queued")),
    { status: "linked" },
  );
  assert.deepEqual(links, [reservation.uid]);
});
