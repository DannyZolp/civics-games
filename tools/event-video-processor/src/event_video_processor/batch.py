from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from time import sleep
from uuid import uuid4

from .media import stream_file, upload_tus


@dataclass
class Replacement:
    previous_uid: str | None
    request_id: str = field(default_factory=lambda: str(uuid4()))
    transferred: bool = False


@dataclass
class Recording:
    path: Path
    id: str = field(default_factory=lambda: str(uuid4()))
    part: int | None = None
    signature: tuple[int, int] | None = None
    uploaded: bool = False
    saved: bool = False
    transcript: tuple[str, list] | None = None
    replacement: Replacement | None = None

    @property
    def complete(self):
        return self.uploaded and (self.replacement is not None or self.saved)

    def check_file(self):
        stat = self.path.stat()
        signature = (stat.st_size, stat.st_mtime_ns)
        if not self.path.is_file() or not stat.st_size:
            raise ValueError(f"Choose a nonempty media file: {self.path.name}")
        if self.signature is not None and self.signature != signature:
            raise ValueError(f"{self.path.name} changed after it was queued.")
        self.signature = signature


def replace_recording(api, event_id, item, replacement, converted, update):
    args = (event_id, item.id, replacement.request_id, replacement.previous_uid)
    if not replacement.transferred:
        path = stream_file(item.path, converted, update)
        update("Requesting replacement link")
        reservation = api.replace_video(
            "reserve", *args, fileName=item.path.name, fileSizeBytes=path.stat().st_size
        )
        if reservation["status"] == "upload":
            upload_tus(reservation["uploadURL"], path, update)
        elif reservation["status"] not in ("uploaded", "linked"):
            raise ValueError("Unexpected replacement reservation.")
        replacement.transferred = True
    update("Confirming replacement with Stream")
    for attempt in range(12):
        status = api.replace_video("finish", *args)["status"]
        if status == "linked":
            break
        if status != "pending":
            raise ValueError("Unexpected replacement status.")
        if attempt < 11:
            sleep(5)
    else:
        raise RuntimeError(
            "Stream is still confirming receipt. Retry to finish linking the upload."
        )


def process_batch(api, event_id, items, workdir, transcriber, report):
    """Register parts in selection order. Transfer and transcription fail independently."""
    pending = []
    for item in items:
        if item.complete:
            continue
        # Retrying only the database commit needs no source file.
        needs_file = (
            not item.replacement.transferred
            if item.replacement
            else not item.uploaded or item.transcript is None
        )
        if needs_file:
            try:
                item.check_file()
            except (OSError, ValueError) as exc:
                if not item.uploaded:
                    report(item.id, "upload", f"Failed · {exc}")
                if not item.saved and not item.replacement:
                    report(item.id, "transcript", f"Failed · {exc}")
                continue
        if not item.replacement and item.part is None:
            item.part = api.append_video(event_id, item.id)
            report(item.id, "part", str(item.part))
        pending.append(item)

    def upload(item, update):
        replacement = item.replacement
        converted = (
            workdir / f"{replacement.request_id if replacement else item.id}.mp4"
        )
        if replacement:
            replace_recording(api, event_id, item, replacement, converted, update)
        else:
            path = stream_file(item.path, converted, update)
            update("Requesting upload link")
            url = api.upload_url(item.id, item.path.name, path.stat().st_size)
            upload_tus(url, path, update)
        item.uploaded = True
        update("Replaced" if replacement else "Uploaded")
        converted.unlink(missing_ok=True)

    def transcribe(item, update):
        if item.transcript is None:
            item.transcript = transcriber.transcribe(item.path, update)
        update("Saving WebVTT")
        document, cues = item.transcript
        api.save_transcript(item.id, document, cues)
        item.saved = True
        item.transcript = None
        update(f"Saved · {len(cues)} cues")

    def run(item, column, operation):
        def update(message):
            report(item.id, column, message)

        try:
            operation(item, update)
        except Exception as exc:
            update(f"Failed · {exc}")

    with (
        ThreadPoolExecutor(max_workers=2) as uploads,
        ThreadPoolExecutor(max_workers=1) as speech,
    ):
        for item in pending:
            if not item.uploaded:
                uploads.submit(run, item, "upload", upload)
            if not item.saved and not item.replacement:
                speech.submit(run, item, "transcript", transcribe)
