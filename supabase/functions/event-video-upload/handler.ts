export const STREAM_MAX_DURATION_SECONDS = 36_000;

export type UploadRequest = Record<string, unknown> & {
  eventVideoId: string;
  fileSizeBytes?: number;
  fileName?: string;
};
export type StreamConfig = {
  accountId: string;
  apiToken: string;
  maxDurationSeconds: number;
};
export type Upload = {
  cloudflareStreamId: string;
  uploadURL: string;
  expiresAt: string;
  protocol: "post" | "tus";
};

export class UploadError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function uploadDatabaseUrl(connection: string) {
  const url = new URL(connection);
  // The CLI's Docker container name contains underscores, which the Edge
  // Runtime's Postgres driver rejects during DNS lookup. Use its network alias.
  if (!/^supabase_db_[^.]+$/.test(url.hostname)) return connection;
  url.hostname = "db.supabase.internal";
  return url.href;
}

export async function handleUpload<T extends object>(
  request: Request,
  auth: { url?: string; key?: string | null },
  getUpload: (userId: string, input: UploadRequest) => Promise<T>,
  send: typeof fetch = fetch,
) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  try {
    if (request.method !== "POST")
      throw new UploadError(405, "Use POST to request an upload.");
    const token = request.headers.get("Authorization");
    if (!token?.startsWith("Bearer "))
      throw new UploadError(401, "Sign in to upload a video.");
    if (!auth.url || !auth.key)
      throw new UploadError(503, "Supabase Auth is unavailable.");
    const session = await send(new URL("/auth/v1/user", auth.url), {
      headers: { Authorization: token, apikey: auth.key },
      signal: AbortSignal.timeout(10_000),
    });
    if (session.status >= 500 || session.status === 429)
      throw new UploadError(503, "Could not verify your session.");
    const user = session.ok && (await session.json());
    if (!user || !uuid.test(user.id))
      throw new UploadError(401, "Sign in again to upload a video.");
    const input = await request.json().catch(() => null);
    if (typeof input?.eventVideoId !== "string" || !uuid.test(input.eventVideoId)) {
      throw new UploadError(400, "Provide a valid eventVideoId.");
    }
    if (
      input.fileSizeBytes !== undefined &&
      (!Number.isSafeInteger(input.fileSizeBytes) || input.fileSizeBytes <= 0)
    ) {
      throw new UploadError(400, "fileSizeBytes must be a positive integer.");
    }
    if (
      input.fileName !== undefined &&
      (typeof input.fileName !== "string" || input.fileName.length > 255)
    ) {
      throw new UploadError(400, "Provide a filename of up to 255 characters.");
    }
    const upload = await getUpload(user.id, input);
    return Response.json({ eventVideoId: input.eventVideoId, ...upload }, { headers });
  } catch (error) {
    if (error instanceof UploadError)
      return Response.json({ error: error.message }, { status: error.status, headers });
    const code = error instanceof Error && "code" in error ? String(error.code) : "";
    // Keep connection strings, upload URLs, and request headers out of logs.
    console.error(
      "event-video-upload: reservation failed",
      /^[A-Z0-9_]{2,32}$/.test(code) ? code : "unexpected error",
    );
    const message = [
      "ENOTFOUND",
      "EAI_AGAIN",
      "ECONNREFUSED",
      "CONNECT_TIMEOUT",
    ].includes(code)
      ? "The upload function could not connect to the reservation database."
      : "Could not prepare the upload. Try again.";
    return Response.json({ error: message }, { status: 503, headers });
  }
}

export async function createStreamUpload(
  config: StreamConfig,
  input: UploadRequest,
  send: typeof fetch = fetch,
): Promise<Upload> {
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.accountId)}/stream`;
  const expiresAt = new Date(Date.now() + 60 * 60_000).toISOString();
  const headers = new Headers({ Authorization: `Bearer ${config.apiToken}` });
  let body: string | undefined;
  const tus = input.fileSizeBytes !== undefined;
  if (tus) {
    headers.set("Tus-Resumable", "1.0.0");
    headers.set("Upload-Length", String(input.fileSizeBytes));
    headers.set(
      "Upload-Metadata",
      [
        `maxDurationSeconds ${btoa(String(config.maxDurationSeconds))}`,
        `expiry ${btoa(expiresAt)}`,
        `eventVideoId ${btoa(input.eventVideoId)}`,
        "requiresignedurls",
        ...(input.fileName
          ? [
              `name ${btoa(String.fromCharCode(...new TextEncoder().encode(input.fileName)))}`,
            ]
          : []),
      ].join(","),
    );
  } else {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify({
      maxDurationSeconds: config.maxDurationSeconds,
      expiry: expiresAt,
      requireSignedURLs: true,
      meta: { eventVideoId: input.eventVideoId, name: input.fileName },
    });
  }
  const response = await send(endpoint + (tus ? "?direct_user=true" : "/direct_upload"), {
    method: "POST",
    headers,
    body,
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok)
    throw new UploadError(502, "Cloudflare Stream could not reserve the upload.");
  const result = tus ? null : await response.json();
  const cloudflareStreamId = tus
    ? response.headers.get("stream-media-id")
    : result?.success && result.result?.uid;
  const uploadURL = tus ? response.headers.get("Location") : result?.result?.uploadURL;
  if (
    typeof cloudflareStreamId !== "string" ||
    !cloudflareStreamId ||
    typeof uploadURL !== "string" ||
    !URL.canParse(uploadURL) ||
    new URL(uploadURL).protocol !== "https:"
  ) {
    throw new UploadError(
      502,
      "Cloudflare Stream returned an incomplete upload reservation.",
    );
  }
  return { cloudflareStreamId, uploadURL, protocol: tus ? "tus" : "post", expiresAt };
}

// A processed or in-progress recording must keep its existing association.
// Only replace an expired link once Stream confirms it never received a file.
export async function canReplaceExpiredUpload(
  config: StreamConfig,
  uid: string,
  send: typeof fetch = fetch,
) {
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.accountId)}/stream/${encodeURIComponent(uid)}`;
  const response = await send(endpoint, {
    headers: { Authorization: `Bearer ${config.apiToken}` },
    signal: AbortSignal.timeout(10_000),
  });
  const details = await response.json().catch(() => null);
  if (response.status === 404 && details?.success === false) return true;
  if (!response.ok || details?.success !== true || details.result?.uid !== uid) {
    throw new UploadError(502, "Cloudflare Stream could not verify the previous upload.");
  }
  return details.result.status?.state === "pendingupload";
}
