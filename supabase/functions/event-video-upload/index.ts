import {
  canReplaceExpiredUpload,
  createStreamUpload,
  handleUpload,
  type Upload,
  UploadError,
} from "./handler.ts";
import { sql, streamConfig } from "./runtime.ts";

Deno.serve((request) =>
  handleUpload(
    request,
    {
      url: Deno.env.get("SUPABASE_URL"),
      key: Deno.env.get("SUPABASE_ANON_KEY") || request.headers.get("apikey"),
    },
    async (userId, input) => {
      if (!sql) throw new UploadError(503, "Configure the reservation database.");
      const config = streamConfig();
      return await sql.begin(async (tx): Promise<Upload> => {
        // Serialize requests for this part, including requests from different Edge workers.
        const [video] = await tx`
      select cloudflare_stream_id from public.event_videos
      where id = ${input.eventVideoId} and created_by = ${userId} for update
    `;
        if (!video) throw new UploadError(404, "Event video not found for this user.");
        if (video.cloudflare_stream_id) {
          const [previous] = await tx`
        select upload_url, expires_at, file_size_bytes from private.event_video_uploads
        where event_video_id = ${input.eventVideoId} and cloudflare_stream_id = ${video.cloudflare_stream_id}
      `;
          if (!previous)
            throw new UploadError(409, "This part already has a linked recording.");
          if (previous.expires_at.getTime() > Date.now()) {
            const previousSize =
              previous.file_size_bytes === null
                ? undefined
                : Number(previous.file_size_bytes);
            if (previousSize !== input.fileSizeBytes) {
              throw new UploadError(
                409,
                "Retry this reservation with the original upload method and file size.",
              );
            }
            return {
              cloudflareStreamId: video.cloudflare_stream_id,
              uploadURL: previous.upload_url,
              expiresAt: previous.expires_at.toISOString(),
              protocol: previousSize === undefined ? "post" : "tus",
            };
          }
          if (!(await canReplaceExpiredUpload(config, video.cloudflare_stream_id))) {
            throw new UploadError(409, "This part already has a linked recording.");
          }
        }
        const upload = await createStreamUpload(config, input);
        await tx`
      insert into private.event_video_uploads (event_video_id, cloudflare_stream_id, upload_url, expires_at, file_size_bytes)
      values (${input.eventVideoId}, ${upload.cloudflareStreamId}, ${upload.uploadURL}, ${upload.expiresAt}, ${input.fileSizeBytes ?? null})
    `;
        await tx`update public.event_videos set cloudflare_stream_id = ${upload.cloudflareStreamId} where id = ${input.eventVideoId}`;
        return upload;
      });
    },
  ),
);
