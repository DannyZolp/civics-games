from urllib.parse import urlsplit

from supabase import Client, create_client


def sign_in(url, key, email, password):
    location = urlsplit(url)
    if not location.hostname or not key:
        raise ValueError("Enter the Supabase project URL and publishable key.")
    if location.scheme != "https" and not (
        location.scheme == "http"
        and location.hostname in {"127.0.0.1", "localhost", "::1"}
    ):
        raise ValueError("Use HTTPS for a hosted Supabase project.")
    client = create_client(url, key)
    client.auth.sign_in_with_password({"email": email, "password": password})
    return Recordings(client)


def pages(build_query):
    offset = 0
    while True:
        rows = build_query().range(offset, offset + 99).execute().data
        yield from rows
        if len(rows) < 100:
            return
        offset += len(rows)


class Recordings:
    def __init__(self, client: Client):
        self.client = client

    def seasons(self):
        def query():
            return (
                self.client.table("competitions")
                .select("id,name")
                .order("name")
                .order("id")
            )

        return [(row["id"], row["name"]) for row in pages(query)]

    def events(self, season_id):
        def query():
            return (
                self.client.table("competition_results")
                .select(
                    "event_id,name:event_snapshot->>name,date:event_snapshot->>date"
                )
                .eq("competition_id", season_id)
                .order("event_snapshot->>date")
                .order("event_id")
            )

        return [
            (row["event_id"], f"{row['date'] or ''}  {row['name'] or row['event_id']}")
            for row in pages(query)
        ]

    def parts(self, event_id):
        def query():
            return (
                self.client.table("event_videos")
                .select("id,part_number,cloudflare_stream_id")
                .eq("event_id", event_id)
                .order("part_number")
            )

        return list(pages(query))

    def replace_video(
        self, action, event_id, video_id, replacement_id, previous_uid, **file_details
    ):
        result = self.client.functions.invoke(
            "event-video-replace",
            {
                "body": {
                    "action": action,
                    "eventId": event_id,
                    "eventVideoId": video_id,
                    "replacementId": replacement_id,
                    "previousStreamId": previous_uid,
                    **file_details,
                },
                "responseType": "json",
            },
        )
        if (
            result.get("status") == "upload"
            and urlsplit(result.get("uploadURL", "")).scheme != "https"
        ):
            raise ValueError("Invalid replacement upload link.")
        return result

    def append_video(self, event_id, video_id):
        return (
            self.client.rpc(
                "append_event_video", {"target_event": event_id, "video_id": video_id}
            )
            .execute()
            .data
        )

    def upload_url(self, video_id, filename, size):
        reservation = self.client.functions.invoke(
            "event-video-upload",
            {
                "body": {
                    "eventVideoId": video_id,
                    "fileName": filename,
                    "fileSizeBytes": size,
                },
                "responseType": "json",
            },
        )
        if (
            reservation["protocol"] != "tus"
            or urlsplit(reservation["uploadURL"]).scheme != "https"
        ):
            raise ValueError("Invalid resumable upload link.")
        return reservation["uploadURL"]

    def save_transcript(self, video_id, document, cues):
        self.client.rpc(
            "save_event_video_transcript",
            {
                "video_id": video_id,
                "vtt_document": document,
                "cues": cues,
            },
        ).execute()
