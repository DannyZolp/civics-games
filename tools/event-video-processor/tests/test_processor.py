import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
import unittest
from unittest.mock import Mock, patch

import httpx
from supabase import ClientOptions, create_client

from event_video_processor import api, media
from event_video_processor.batch import Recording, Replacement, process_batch


class ProcessorTests(unittest.TestCase):
    def test_supabase_sdk_requests(self):
        video = "e0ced9b6-2c5b-4c17-b283-bb9a92b3e7f2"
        transcript_requests = []

        def handle(request):
            path = request.url.path
            if path == "/auth/v1/token":
                self.assertEqual(request.url.params["grant_type"], "password")
                credentials = json.loads(request.content)
                self.assertEqual(credentials["email"], "test@example.org")
                self.assertEqual(credentials["password"], "test")
                return httpx.Response(
                    200,
                    json={
                        "access_token": "session",
                        "refresh_token": "refresh",
                        "token_type": "bearer",
                        "expires_in": 3600,
                        "user": {
                            "id": video,
                            "aud": "authenticated",
                            "app_metadata": {},
                            "user_metadata": {},
                            "created_at": "2026-12-08T00:00:00Z",
                        },
                    },
                )
            self.assertEqual(request.headers["Authorization"], "Bearer session")
            if path == "/rest/v1/competitions":
                (offset,) = request.url.params.get_list("offset")
                count = 100 if offset == "0" else 1
                return httpx.Response(
                    200,
                    json=[
                        {"id": str(int(offset) + i), "name": "Season"}
                        for i in range(count)
                    ],
                )
            if path == "/rest/v1/competition_results":
                self.assertEqual(request.url.params["competition_id"], "eq.100")
                return httpx.Response(
                    200,
                    json=[{"event_id": "event", "name": "Final", "date": "2026-12-07"}],
                )
            if path == "/rest/v1/event_videos":
                self.assertEqual(request.url.params["event_id"], "eq.event")
                self.assertEqual(request.url.params["order"], "part_number.asc")
                return httpx.Response(
                    200,
                    json=[
                        {
                            "id": video,
                            "part_number": 2,
                            "cloudflare_stream_id": "original",
                        }
                    ],
                )
            body = json.loads(request.content)
            if path == "/functions/v1/event-video-replace":
                self.assertEqual(
                    body,
                    {
                        "action": "reserve",
                        "eventId": "event",
                        "eventVideoId": video,
                        "replacementId": "request",
                        "previousStreamId": "original",
                        "fileName": "replacement.mp4",
                        "fileSizeBytes": 3,
                    },
                )
                return httpx.Response(
                    200,
                    json={"status": "upload", "uploadURL": "https://stream.test/new"},
                )
            if path == "/rest/v1/rpc/append_event_video":
                self.assertEqual(body, {"target_event": "event", "video_id": video})
                return httpx.Response(200, json=2)
            if path == "/functions/v1/event-video-upload":
                self.assertEqual(
                    body,
                    {
                        "eventVideoId": video,
                        "fileName": "Final.mp4",
                        "fileSizeBytes": 123,
                    },
                )
                return httpx.Response(
                    200,
                    json={"protocol": "tus", "uploadURL": "https://stream.test/upload"},
                )
            self.assertEqual(path, "/rest/v1/rpc/save_event_video_transcript")
            transcript_requests.append(body)
            return httpx.Response(204)

        with httpx.Client(transport=httpx.MockTransport(handle)) as http:
            client = create_client(
                "https://project.test", "publishable", ClientOptions(httpx_client=http)
            )
            with patch.object(api, "create_client", return_value=client):
                recordings = api.sign_in(
                    "https://project.test", "publishable", "test@example.org", "test"
                )
            self.assertEqual(recordings.seasons()[-1], ("100", "Season"))
            self.assertEqual(recordings.events("100"), [("event", "2026-12-07  Final")])
            self.assertEqual(
                recordings.parts("event"),
                [{"id": video, "part_number": 2, "cloudflare_stream_id": "original"}],
            )
            self.assertEqual(
                recordings.replace_video(
                    "reserve",
                    "event",
                    video,
                    "request",
                    "original",
                    fileName="replacement.mp4",
                    fileSizeBytes=3,
                )["uploadURL"],
                "https://stream.test/new",
            )
            self.assertEqual(recordings.append_video("event", video), 2)
            self.assertEqual(
                recordings.upload_url(video, "Final.mp4", 123),
                "https://stream.test/upload",
            )
            cues = [
                {
                    "start_ms": i * 1000,
                    "end_ms": (i + 1) * 1000,
                    "text": f"Line {i + 1}",
                }
                for i in range(2000)
            ]
            document = media.webvtt(cues)
            recordings.save_transcript(video, document, cues)
            self.assertEqual(
                transcript_requests,
                [{"video_id": video, "vtt_document": document, "cues": cues}],
            )

    def test_tus_resumes_at_server_offset(self):
        def handle(request):
            self.assertNotIn("authorization", request.headers)
            self.assertEqual(request.headers["Tus-Resumable"], "1.0.0")
            if request.method == "HEAD":
                return httpx.Response(
                    200, headers={"Upload-Offset": "3", "Upload-Length": "6"}
                )
            self.assertEqual(request.method, "PATCH")
            self.assertEqual(request.headers["Upload-Offset"], "3")
            self.assertEqual(request.content, b"def")
            return httpx.Response(204, headers={"Upload-Offset": "6"})

        client_type = httpx.Client
        with (
            TemporaryDirectory() as folder,
            patch.object(
                media.httpx,
                "Client",
                side_effect=lambda **kwargs: client_type(
                    transport=httpx.MockTransport(handle), **kwargs
                ),
            ),
        ):
            path = Path(folder) / "part.mp4"
            path.write_bytes(b"abcdef")
            media.upload_tus("https://stream.test/upload", path, Mock())

    def test_failed_save_reuses_transcript_and_completed_upload(self):
        api_client = Mock()
        api_client.append_video.return_value = 3
        api_client.save_transcript.side_effect = [RuntimeError("offline"), None]
        transcriber = Mock()
        speech_started = Event()
        data = [{"start_ms": 3599999, "end_ms": 3600123, "text": "A < B & C"}]
        document = media.webvtt(data)
        self.assertEqual(
            document, "WEBVTT\n\n00:59:59.999 --> 01:00:00.123\nA &lt; B &amp; C\n"
        )

        def transcribe(path, report):
            speech_started.set()
            return document, data

        transcriber.transcribe.side_effect = transcribe

        def upload(url, path, report):
            self.assertTrue(
                speech_started.wait(3), "Transcription must start during upload"
            )

        with (
            TemporaryDirectory() as folder,
            patch(
                "event_video_processor.batch.stream_file",
                side_effect=lambda path, *_: path,
            ),
            patch("event_video_processor.batch.upload_tus", side_effect=upload) as tus,
        ):
            file = Path(folder) / "clip.mp4"
            file.write_bytes(b"video")
            item = Recording(file)
            args = (api_client, "event", [item], Path(folder), transcriber, Mock())
            process_batch(*args)
            self.assertTrue(item.uploaded)
            self.assertFalse(item.saved)
            file.unlink()
            process_batch(*args)
            self.assertTrue(item.saved)
            api_client.append_video.assert_called_once()
            transcriber.transcribe.assert_called_once()
            tus.assert_called_once()
            self.assertEqual(api_client.save_transcript.call_count, 2)

    def test_replacement_retries_only_the_link_after_transfer(self):
        client = Mock()
        client.replace_video.side_effect = [
            {"status": "upload", "uploadURL": "https://stream.test/new"},
            RuntimeError("Lost confirmation"),
            {"status": "linked"},
        ]
        transcriber = Mock()
        with (
            TemporaryDirectory() as folder,
            patch(
                "event_video_processor.batch.stream_file",
                side_effect=lambda path, *_: path,
            ),
            patch("event_video_processor.batch.upload_tus") as upload,
        ):
            path = Path(folder) / "replacement.mp4"
            path.write_bytes(b"video")
            item = Recording(
                path, id="existing", part=3, replacement=Replacement("old")
            )
            args = (client, "event", [item], Path(folder), transcriber, Mock())
            process_batch(*args)
            self.assertFalse(item.complete)
            path.unlink()
            process_batch(*args)
            self.assertTrue(item.complete)
            self.assertEqual(
                [call.args[0] for call in client.replace_video.call_args_list],
                ["reserve", "finish", "finish"],
            )
            for call in client.replace_video.call_args_list:
                self.assertEqual(
                    call.args[1:],
                    ("event", "existing", item.replacement.request_id, "old"),
                )
            upload.assert_called_once()
            client.append_video.assert_not_called()
            client.save_transcript.assert_not_called()
            transcriber.transcribe.assert_not_called()
