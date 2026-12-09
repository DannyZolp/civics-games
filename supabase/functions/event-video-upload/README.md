# Upload a past-season event recording

Create one row in `event_videos` per video file. Use the published `competition_results.event_id` and number the parts starting at 1. Signed-in users can read the recording metadata. Each uploader can request links for their own rows.

## Set up Stream

Enable Cloudflare Stream and set `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_STREAM_API_TOKEN` as Edge Function secrets. Scope the token to the account with the **Stream Write** permission. Each part reserves up to 10 hours (36,000 seconds) by default. Set `CLOUDFLARE_STREAM_MAX_DURATION_SECONDS` to change the limit. [Cloudflare API reference](https://developers.cloudflare.com/api/resources/stream/subresources/direct_upload/methods/create/)

For local development, add the values to `supabase/functions/.env` and run:

```sh
supabase migration up --local
supabase functions serve --env-file supabase/functions/.env
```

For a linked hosted project, set the same secrets in the Edge Functions dashboard, then run:

```sh
supabase db push
supabase functions deploy event-video-upload
supabase functions deploy event-media
```

## Create a part and request its upload link

An external uploader can create a part and request a direct upload URL using a signed-in Supabase client.

```js
const { data: video, error: createError } = await supabase
  .from("event_videos")
  .insert({ event_id: publishedEventId, part_number: 1 })
  .select("id")
  .single();
if (createError) throw createError;

// Reuse video.id to retry this part. Increment part_number for the next file.
const { data, error } = await supabase.functions.invoke("event-video-upload", {
  body: { eventVideoId: video.id },
});
if (error) throw error;
```

For files up to 200 MB, send a multipart POST to `data.uploadURL` with the file in the `file` field. For resumable uploads or larger files, include `fileSizeBytes` in the link request and every retry, then use the returned URL as an existing tus upload resource.

Both paths return `eventVideoId`, `cloudflareStreamId`, `uploadURL`, `protocol` and `expiresAt`. The function commits the Stream UID before releasing the URL. The URL is a one-time credential valid for one hour. Retrying an interrupted request returns the same reservation. After expiry, the function checks Stream before replacing an unused reservation. Earlier UIDs remain in the private upload history. Uploaded recordings require signed playback URLs. [Cloudflare direct creator uploads](https://developers.cloudflare.com/stream/uploading-videos/direct-creator-uploads/)

The **Media** drawer on a past-season event lists uploaded parts in recording order. The `event-media` function checks Stream for processing status and issues a signed player URL when a signed-in viewer selects Play. It uses the same Stream secrets as the upload function.

## Parse and create rounds

In the Media drawer, choose **Parse** on a recording with a saved transcript. The `parse-event-video` function accepts `{ "videoId": "<event_videos.id>" }`, reads every stored cue with the caller’s Supabase permissions, and sends the ordered transcript JSON to OpenAI. The review shows the proposed round names, timestamps and boundary lines. Each round lists its matchups with gameplay times and both proposed team names. Either team can be **Unsure** when the transcript does not identify it. **Create rounds** creates the event rounds, matchups and roster entries in one transaction and updates the past-season event. Named teams are shared by name. Each unidentified participant gets a distinct numbered **Unsure** team. The recording keeps its round and matchup offsets and links to the created records. **Discard** drops the proposal.

Apply the database migrations and deploy `parse-event-video` and the updated `event-media` function together. Parsing uses the existing `OPENAI_API_KEY` and `OPENAI_QUESTION_IMPORT_MODEL`. Set `OPENAI_ROUND_PARSE_MODEL` to select a different model that supports structured outputs and fits the full transcript.

## Analyze a recorded match

On the match page, **Analyze match** compares the bounded transcript across all linked recording parts with the judge script assigned to the round. The saved review shows each spoken question, its script match, attempts, judge rulings, rebound and point award. **Analyze again** refreshes the review if the script or recording changes.

Apply the match analysis migration and deploy `analyze-match`. The function accepts a signed-in POST with `{ "matchId": "<matchups.id>" }`. It uses `OPENAI_API_KEY` and `OPENAI_MATCH_ANALYSIS_MODEL`, falling back to `OPENAI_QUESTION_IMPORT_MODEL`. Choose a model that supports structured outputs and fits the match transcript and script.

After checking the review, select **Confirm official results**, verify each award, and select **Save official results**. Each question must have a team or an explicit **No point**. Confirmation updates the match score and season standings together. A later AI analysis becomes a new draft and requires its own confirmation.

Open the round’s **Round actions** (⋯) menu and select **Analyze round** to analyze all its matchups, including teams hidden by a filter. Keep the review open to process the full round. Each finished matchup shows its proposed score and question awards. **Confirm and continue** saves that matchup’s official results and advances to the next available draft. You can also skip a matchup or retry a failed analysis.
