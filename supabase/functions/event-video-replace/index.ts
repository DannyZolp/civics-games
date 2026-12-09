import { handleUpload, UploadError } from "../event-video-upload/handler.ts";
import { sql, streamConfig } from "../event-video-upload/runtime.ts";
import { replacementRequest, replaceUpload } from "./handler.ts";

Deno.serve((request) =>
  handleUpload(
    request,
    {
      url: Deno.env.get("SUPABASE_URL"),
      key: Deno.env.get("SUPABASE_ANON_KEY") || request.headers.get("apikey"),
    },
    async (userId, input) => {
      const { eventId, replacementId, previousStreamId, action } =
        replacementRequest(input);
      if (!sql) throw new UploadError(503, "Configure the reservation database.");
      const config = streamConfig();
      try {
        return await sql.begin(async (tx) => {
          const [video] =
            await tx`select private.lock_video_replacement(${userId},${eventId},${input.eventVideoId},
        ${replacementId},${previousStreamId}) as status`;
          if (video.status === "linked") return { status: "linked" };
          const [reservation] = await tx<
            { uid: string; url: string; expiresAt: Date; size: number }[]
          >`
        select cloudflare_stream_id as uid,upload_url as url,expires_at as "expiresAt",file_size_bytes as size
        from private.event_video_uploads where replacement_id=${replacementId}`;
          return replaceUpload(config, input, action, {
            reservation,
            stage: async (upload) => {
              // Retain superseded provider IDs in the recording's existing cleanup ledger.
              if (reservation)
                await tx`update private.event_video_uploads set replacement_id=null where replacement_id=${replacementId}`;
              await tx`insert into private.event_video_uploads(cloudflare_stream_id,event_video_id,upload_url,expires_at,
            file_size_bytes,replacement_id,replacement_by,replaces_stream_id)
            values(${upload.cloudflareStreamId},${input.eventVideoId},${upload.uploadURL},${upload.expiresAt},
              ${input.fileSizeBytes!},${replacementId},${userId},${previousStreamId})`;
            },
            link: async (uid) => {
              await tx`update public.event_videos set cloudflare_stream_id=${uid} where id=${input.eventVideoId}`;
            },
          });
        });
      } catch (error) {
        const code = error instanceof Error && "code" in error ? error.code : null;
        if (code === "42501")
          throw new UploadError(
            403,
            "You do not have permission to replace this recording.",
          );
        if (code === "P0002")
          throw new UploadError(404, "Recording not found in the selected event.");
        if (code === "40001")
          throw new UploadError(
            409,
            "The recording changed. Reload the event and select the part again.",
          );
        throw error;
      }
    },
  ),
);
