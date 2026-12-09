import {
  createStreamUpload,
  type StreamConfig,
  type Upload,
  type UploadRequest,
  UploadError,
} from "../event-video-upload/handler.ts";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export function replacementRequest(input: UploadRequest) {
  const { eventId, replacementId, previousStreamId, action } = input;
  if (
    typeof eventId !== "string" ||
    !uuid.test(eventId) ||
    typeof replacementId !== "string" ||
    !uuid.test(replacementId) ||
    !(
      previousStreamId === null ||
      (typeof previousStreamId === "string" && previousStreamId.length > 0)
    ) ||
    (action !== "reserve" && action !== "finish") ||
    (action === "reserve" && !input.fileSizeBytes)
  ) {
    throw new UploadError(400, "Select an event recording and a replacement file.");
  }
  return { eventId, replacementId, previousStreamId, action } as const;
}

type Reservation = { uid: string; url: string; expiresAt: Date; size: number };
type Store = {
  reservation?: Reservation;
  stage: (upload: Upload) => Promise<void>;
  link: (uid: string) => Promise<void>;
};

// Called inside the transaction holding the selected video row lock.
export async function replaceUpload(
  config: StreamConfig,
  input: UploadRequest,
  action: "reserve" | "finish",
  store: Store,
  send: typeof fetch = fetch,
) {
  const prior = store.reservation;
  if (prior) {
    if (action === "reserve" && Number(prior.size) !== input.fileSizeBytes) {
      throw new UploadError(
        409,
        "Select the original replacement file to resume this upload.",
      );
    }
    const response = await send(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.accountId)}/stream/${encodeURIComponent(prior.uid)}`,
      {
        headers: { Authorization: `Bearer ${config.apiToken}` },
        signal: AbortSignal.timeout(10_000),
      },
    );
    const details = await response.json().catch(() => null);
    const missing = response.status === 404 && details?.success === false;
    if (
      !missing &&
      (!response.ok || details?.success !== true || details.result?.uid !== prior.uid)
    ) {
      throw new UploadError(
        502,
        "Cloudflare could not verify the replacement upload. Retry.",
      );
    }
    const state = details?.result?.status?.state;
    if (
      !missing &&
      (["queued", "inprogress", "ready"].includes(state) ||
        details.result.readyToStream === true) &&
      state !== "error"
    ) {
      if (action === "reserve") return { status: "uploaded" };
      await store.link(prior.uid);
      return { status: "linked" };
    }
    if (action === "finish") {
      if (state === "pendingupload") return { status: "pending" };
      throw new UploadError(
        409,
        "Cloudflare has no completed replacement. Select the part and file again.",
      );
    }
    if (!missing && state === "pendingupload" && prior.expiresAt.getTime() > Date.now()) {
      return { status: "upload", uploadURL: prior.url };
    }
    if (!missing && !["pendingupload", "error"].includes(state))
      throw new UploadError(502, "Cloudflare has not confirmed the upload state. Retry.");
  } else if (action === "finish") {
    throw new UploadError(409, "No replacement upload was reserved.");
  }

  const upload = await createStreamUpload(config, input, send);
  await store.stage(upload);
  return { status: "upload", uploadURL: upload.uploadURL };
}
