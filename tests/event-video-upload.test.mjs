import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canReplaceExpiredUpload,
  createStreamUpload,
  handleUpload,
  STREAM_MAX_DURATION_SECONDS,
  uploadDatabaseUrl,
  UploadError,
} from "../supabase/functions/event-video-upload/handler.ts";

const eventVideoId = "b2eb614a-da4c-4a1f-bfaf-90c8aaa784cd";
const config = {
  accountId: "account",
  apiToken: "stream-secret",
  maxDurationSeconds: 7200,
};
const cloudflareStreamId = "46bbcab839d74538b769ea70fc625f66";
const uploadURL = "https://upload.example/one-time";
const auth = { url: "https://supabase.test", key: "publishable" };

test("CLI container names use the local database DNS alias and preserve connection options", () => {
  const local =
    "postgresql://user:p%40ss@supabase_db_civics-games-supabase:5432/postgres?sslmode=disable";
  assert.equal(
    uploadDatabaseUrl(local),
    local.replace("supabase_db_civics-games-supabase", "db.supabase.internal"),
  );
  for (const host of ["db.project.supabase.co", "127.0.0.1", "db.supabase.internal"]) {
    const connection = local.replace("supabase_db_civics-games-supabase", host);
    assert.equal(uploadDatabaseUrl(connection), connection);
  }
});

test("ID-only requests reserve a multipart upload associated with this event video", async () => {
  const upload = await createStreamUpload(config, { eventVideoId }, async (url, init) => {
    assert.match(url, /\/accounts\/account\/stream\/direct_upload$/);
    assert.equal(init.headers.get("Authorization"), "Bearer stream-secret");
    const body = JSON.parse(init.body);
    assert.equal(body.maxDurationSeconds, 7200);
    assert.equal(body.requireSignedURLs, true);
    assert.deepEqual(body.meta, { eventVideoId });
    return Response.json({
      success: true,
      result: { uid: cloudflareStreamId, uploadURL },
    });
  });
  assert.deepEqual(upload, {
    uploadURL,
    cloudflareStreamId,
    protocol: "post",
    expiresAt: upload.expiresAt,
  });
  assert.ok(Date.parse(upload.expiresAt) > Date.now());
});

test("tus reservations use the real file size and read the UID separately from Location", async () => {
  const fileSizeBytes = 500_000_000;
  const fileName = "Final – caméra 2.mp4";
  const upload = await createStreamUpload(
    { ...config, maxDurationSeconds: STREAM_MAX_DURATION_SECONDS },
    { eventVideoId, fileSizeBytes, fileName },
    async (url, init) => {
      assert.ok(url.endsWith("/stream?direct_user=true"));
      assert.equal(init.headers.get("Tus-Resumable"), "1.0.0");
      assert.equal(init.headers.get("Upload-Length"), String(fileSizeBytes));
      assert.ok(
        init.headers
          .get("Upload-Metadata")
          .split(",")
          .includes("maxDurationSeconds " + btoa("36000")),
      );
      assert.ok(
        init.headers
          .get("Upload-Metadata")
          .split(",")
          .includes("name " + Buffer.from(fileName).toString("base64")),
      );
      return new Response(null, {
        status: 201,
        headers: { Location: uploadURL, "stream-media-id": cloudflareStreamId },
      });
    },
  );
  assert.equal(upload.protocol, "tus");
  assert.equal(upload.cloudflareStreamId, cloudflareStreamId);
  assert.equal(upload.uploadURL, uploadURL);
});

test("an incomplete provider response cannot issue an upload URL", async () => {
  await assert.rejects(
    createStreamUpload(config, { eventVideoId }, async () =>
      Response.json({ success: true, result: { uploadURL } }),
    ),
    { status: 502 },
  );
});

test("expiry preserves processed and in-progress recordings and fails closed on provider errors", async () => {
  for (const state of ["ready", "queued", "inprogress", "error", "pendingupload"]) {
    assert.equal(
      await canReplaceExpiredUpload(config, cloudflareStreamId, async () =>
        Response.json({
          success: true,
          result: { uid: cloudflareStreamId, status: { state } },
        }),
      ),
      state === "pendingupload",
    );
  }
  await assert.rejects(
    canReplaceExpiredUpload(config, cloudflareStreamId, async () =>
      Response.json({ success: false }, { status: 503 }),
    ),
    { status: 502 },
  );
});

test("unauthenticated and invalid requests never start a reservation", async () => {
  const reserve = assert.fail;
  const post = (body) =>
    new Request("https://edge.test", {
      method: "POST",
      headers: { Authorization: "Bearer token" },
      body: JSON.stringify(body),
    });
  const verified = () => Response.json({ id: eventVideoId });
  const denied = await handleUpload(
    post({ eventVideoId }),
    auth,
    reserve,
    () => new Response(null, { status: 401 }),
  );
  assert.equal(denied.status, 401);
  for (const body of [{}, { eventVideoId: "bad" }, { eventVideoId, fileSizeBytes: -1 }]) {
    assert.equal((await handleUpload(post(body), auth, reserve, verified)).status, 400);
  }
  const missing = await handleUpload(
    post({ eventVideoId }),
    auth,
    async () => {
      throw new UploadError(404, "Event video not found for this user.");
    },
    verified,
  );
  assert.equal(missing.status, 404);
});
