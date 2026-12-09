# Event media processor

Sign in with your Supabase email and password, choose a season and a published event, and add recordings in part order. **Upload and transcribe** appends them after any existing parts. You can follow the upload and transcription separately for each file.

## Run

Install uv and FFmpeg, including `ffprobe`, on your PATH. The project uses Python 3.13 with Tkinter. From the repository root, run the following commands to use the same Supabase project as the web app.

```sh
cd tools/event-video-processor
uv run --env-file ../../.env.local event-video-processor
```

You can also run `uv run event-video-processor` and enter the project URL and publishable key in the sign-in window. The target project needs the [database migrations](../../supabase/migrations) and the configured [event-video-upload function](../../supabase/functions/event-video-upload/README.md).

## Processing

The app uploads up to two files at a time and runs one local Whisper transcription at a time. Audio-only recordings get a temporary MP4 with a black video track for Stream playback. FFmpeg extracts the first audio track from each original recording as 16 kHz mono PCM for Whisper.

The default model is multilingual `base`, running on the CPU. The first transcription downloads its weights. Set `WHISPER_MODEL` to another faster-whisper model name or a local CTranslate2 model directory to use existing weights. [Model documentation](https://github.com/SYSTRAN/faster-whisper#usage)

Keep the app open until the batch finishes. Double-click a row to inspect an error. **Retry unfinished work** reuses the recording IDs and resumes uploads from Stream’s confirmed byte offsets. A failed database save can reuse the generated transcript. Retry state lasts for the current batch in the open window.

## Replace an existing recording

After selecting a season and event, choose the part under **Existing recording**, click **Replace video…**, and select the replacement file. Confirm the event and part before uploading. Use a file with the same timeline if you want the saved cues and round boundaries to align with playback.

The processor uploads to a fresh Stream ID and switches the existing part to that ID after Stream accepts the file for processing. The part number, transcript, cue timestamps, round links, and match results stay attached to the original database row. The prior Stream asset is retained. **Retry unfinished work** resumes a partial upload or retries just the database switch after a completed transfer.

Apply the [database migrations](../../supabase/migrations) and deploy `event-video-replace` to the target project. It uses the existing Stream credentials and recording-management permissions.

## Retrieve a transcript

Each recording has one UTF-8 WebVTT document in `event_video_transcripts.vtt` and one row per cue in `event_video_transcript_lines`. The document and cue rows are saved in a single transaction. Signed-in users can read them, and the recording’s uploader can replace them.

With a signed-in Supabase Python client and a recording ID, this exports a VTT file.

```python
from pathlib import Path

transcript = (client.table("event_video_transcripts").select("vtt")
              .eq("event_video_id", video_id).single().execute().data)
Path(f"{video_id}.vtt").write_text(transcript["vtt"], encoding="utf-8")
```

To retrieve lines overlapping 30–45 seconds in one recording, use integer milliseconds and a half-open time window.

```sql
select cue_number, start_ms, end_ms, text_content
from public.event_video_transcript_lines
where event_video_id = :video_id
  and start_ms < 45000
  and end_ms > 30000
order by cue_number;
```
