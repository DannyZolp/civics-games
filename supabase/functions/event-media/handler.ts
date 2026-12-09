type Settings = {
  supabaseUrl?: string;
  supabaseKey?: string | null;
  accountId?: string;
  apiToken?: string;
};
type Round = {
  name: string;
  start_ms: number;
  end_ms: number;
  matchups?: { team1: string; team2: string; start_ms: number; end_ms: number }[];
};
type Row = {
  id: string;
  part_number: number;
  cloudflare_stream_id: string | null;
  created_proposal: Round[] | null;
  event_video_transcripts: { event_video_id: string } | null;
};
type Clip = {
  id: string;
  part: number;
  name?: string;
  duration?: number;
  hasTranscript: boolean;
  roundsCreated?: boolean;
  approvedRounds?: Round[];
  status: "ready" | "processing" | "failed" | "pending" | "unavailable";
};
type DeleteRecording = (
  userId: string,
  eventId: string,
  videoId: string,
  removeStream: (uid: string) => Promise<void>,
) => Promise<void>;

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const reply = (status: number, body: unknown) => Response.json(body, { status, headers });
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type StreamVideo = {
  uid: string;
  status?: { state: string };
  readyToStream?: boolean;
  meta?: { name?: string };
  size?: number;
  duration?: number;
  playback?: { hls: string };
};

function describeClip(part: Row, video: StreamVideo | null): Clip {
  const state = video?.status?.state;
  let status: Clip["status"] = "unavailable";
  if (!part.cloudflare_stream_id || state === "pendingupload") status = "pending";
  else if (video?.readyToStream) status = "ready";
  else if (state === "error") status = "failed";
  else if (["queued", "inprogress", "ready", "downloading"].includes(state ?? ""))
    status = "processing";
  const name = video?.meta?.name;
  return {
    id: part.id,
    part: part.part_number,
    name: typeof name === "string" && name !== video?.uid ? name : undefined,
    hasTranscript: Boolean(part.event_video_transcripts),
    approvedRounds: part.created_proposal ?? undefined,
    roundsCreated: part.created_proposal ? true : undefined,
    duration: video?.duration,
    status,
  };
}

export async function handleEventMedia(
  request: Request,
  config: Settings,
  send: typeof fetch = fetch,
  deleteRecording?: DeleteRecording,
) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST")
    return reply(405, { error: "Use POST to view event media." });
  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer "))
    return reply(401, { error: "Sign in to view event media." });
  const input = await request.json().catch(() => null);
  if (
    typeof input?.eventId !== "string" ||
    !uuid.test(input.eventId) ||
    (input.videoId !== undefined &&
      (typeof input.videoId !== "string" || !uuid.test(input.videoId)))
  ) {
    return reply(400, { error: "Invalid event or recording ID." });
  }
  if (!config.supabaseUrl || !config.supabaseKey)
    return reply(503, { error: "Supabase is unavailable." });
  if (input.action !== undefined && (input.action !== "delete" || !input.videoId)) {
    return reply(400, { error: "Select one recording to delete." });
  }

  // PostgREST verifies the caller's JWT and applies the authenticated event_videos read policy.
  const url = new URL("/rest/v1/event_videos", config.supabaseUrl);
  url.search = new URLSearchParams({
    event_id: "eq." + input.eventId,
    select:
      "id,part_number,cloudflare_stream_id,created_proposal:created_rounds->proposal,event_video_transcripts(event_video_id)",
    order: "part_number.asc",
    limit: "100",
  }).toString();
  if (input.videoId) url.searchParams.set("id", "eq." + input.videoId);
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(45_000)]);
  const streamHeaders = { Authorization: "Bearer " + config.apiToken };
  const streamUrl =
    "https://api.cloudflare.com/client/v4/accounts/" +
    encodeURIComponent(config.accountId ?? "") +
    "/stream/";
  async function details(uid: string): Promise<StreamVideo | null> {
    if (!config.apiToken || !config.accountId)
      throw new Error("Stream is not configured");
    const response = await send(streamUrl + encodeURIComponent(uid), {
      headers: streamHeaders,
      signal,
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Stream details unavailable");
    const { success, result } = await response.json();
    if (!success || result?.uid !== uid) throw new Error("Invalid Stream response");
    return result;
  }

  const clips: Clip[] = [];
  let unavailable = 0;
  try {
    if (input.action === "delete") {
      const session = await send(new URL("/auth/v1/user", config.supabaseUrl), {
        headers: { Authorization: authorization, apikey: config.supabaseKey },
        signal,
      });
      if (session.status === 401 || session.status === 403)
        return reply(401, { error: "Sign in to delete a recording." });
      if (!session.ok) return reply(503, { error: "Could not verify your session." });
      const user = await session.json();
      if (
        !uuid.test(user?.id) ||
        user.role !== "authenticated" ||
        user.is_anonymous === true
      ) {
        return reply(403, {
          error: "A workspace account is required to delete recordings.",
        });
      }
      if (!deleteRecording)
        return reply(503, { error: "Recording deletion is unavailable." });
      await deleteRecording(user.id, input.eventId, input.videoId, async (uid) => {
        if (!config.apiToken || !config.accountId)
          throw new Error("Stream is not configured");
        const response = await send(streamUrl + encodeURIComponent(uid), {
          method: "DELETE",
          headers: streamHeaders,
          signal,
        });
        if (
          response.status === 404 &&
          (await response.json().catch(() => null))?.success === false
        )
          return;
        if (!response.ok) throw new Error("Stream deletion failed");
        const body = await response.text();
        if (body.trim() && JSON.parse(body)?.success !== true)
          throw new Error("Stream did not confirm deletion");
      });
      return reply(200, { deleted: true });
    }
    for (let offset = 0; ; offset += 100) {
      url.searchParams.set("offset", String(offset));
      const rows = await send(url, {
        headers: { Authorization: authorization, apikey: config.supabaseKey },
        signal,
      });
      if (rows.status === 401 || rows.status === 403)
        return reply(rows.status, { error: "Sign in to view event media." });
      if (!rows.ok) throw new Error();
      const parts: Row[] = await rows.json();
      if (input.videoId) {
        const part = parts[0];
        const video = part?.cloudflare_stream_id
          ? await details(part.cloudflare_stream_id)
          : null;
        if (!video?.readyToStream || !video.playback?.hls)
          return reply(404, { error: "This recording is unavailable for playback." });
        const player = new URL(video.playback.hls);
        if (
          player.protocol !== "https:" ||
          !player.hostname.endsWith(".cloudflarestream.com")
        )
          throw new Error("Invalid Stream host");
        const lifetime = Math.max(3600, Math.ceil(video.duration || 0) + 600);
        const signed = await send(streamUrl + encodeURIComponent(video.uid) + "/token", {
          method: "POST",
          headers: { ...streamHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({ exp: Math.floor(Date.now() / 1000) + lifetime }),
          signal,
        });
        if (!signed.ok) throw new Error("Stream signing failed");
        const token = (await signed.json())?.result?.token;
        if (typeof token !== "string" || !token)
          throw new Error("Missing playback token");
        return reply(200, {
          playerUrl: player.origin + "/" + encodeURIComponent(token) + "/iframe",
        });
      }

      for (let start = 0; start < parts.length; start += 5) {
        const batch = await Promise.all(
          parts.slice(start, start + 5).map(async (part) => {
            const video = part.cloudflare_stream_id
              ? await details(part.cloudflare_stream_id).catch(() => null)
              : null;
            return describeClip(part, video);
          }),
        );
        clips.push(...batch);
        unavailable += batch.filter((clip) => clip.status === "unavailable").length;
      }
      if (parts.length < 100) break;
    }
    return reply(200, { clips, unavailable });
  } catch (error) {
    if (
      input.action === "delete" &&
      error instanceof Error &&
      "code" in error &&
      error.code === "42501"
    ) {
      return reply(403, {
        error: "You do not have permission to delete this recording.",
      });
    }
    return reply(503, {
      error:
        input.action === "delete"
          ? "Could not finish deleting the recording. Try again."
          : "Could not load event media. Try again.",
    });
  }
}
