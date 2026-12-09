from html import escape
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

import httpx
import numpy as np


def run_media_tool(*args):
    result = subprocess.run(
        args, stdin=subprocess.DEVNULL, capture_output=True, text=True, errors="replace"
    )
    if result.returncode:
        raise RuntimeError(result.stderr.strip()[-800:] or f"{args[0]} failed.")
    return result.stdout


def stream_file(source, converted, report):
    if converted.exists():
        return converted
    # Uppercase V excludes album art and other attached pictures.
    video = run_media_tool(
        "ffprobe",
        "-v",
        "error",
        "-select_streams",
        "V:0",
        "-show_entries",
        "stream=index",
        "-of",
        "csv=p=0",
        source,
    )
    if video.strip():
        return source
    report("Preparing audio as MP4")
    partial = converted.with_suffix(".partial.mp4")
    run_media_tool(
        "ffmpeg",
        "-v",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=black:s=320x180:r=2",
        "-i",
        source,
        "-map",
        "0:v",
        "-map",
        "1:a:0",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-shortest",
        partial,
    )
    partial.replace(converted)
    return converted


def upload_tus(url, path, report):
    size = path.stat().st_size
    # The Stream URL is already a tus resource. Only send tus headers to it.
    with (
        httpx.Client(headers={"Tus-Resumable": "1.0.0"}, timeout=120) as client,
        path.open("rb") as source,
    ):
        response = client.head(url)
        if response.status_code != 200 and response.status_code != 204:
            raise RuntimeError(
                f"Stream could not resume the upload (HTTP {response.status_code})."
            )
        offset = int(response.headers["Upload-Offset"])
        if (
            not 0 <= offset <= size
            or int(response.headers.get("Upload-Length", size)) != size
        ):
            raise ValueError("Stream's upload offset or size does not match this file.")
        source.seek(offset)
        while offset < size:
            report(f"Uploading {offset * 100 // size}%")
            chunk = source.read(min(8 * 1024 * 1024, size - offset))
            if not chunk:
                raise ValueError("The file changed during upload.")
            response = client.patch(
                url,
                content=chunk,
                headers={
                    "Content-Type": "application/offset+octet-stream",
                    "Upload-Offset": str(offset),
                },
            )
            offset += len(chunk)
            if response.status_code != 204 or response.headers.get(
                "Upload-Offset"
            ) != str(offset):
                raise RuntimeError(
                    f"Stream did not confirm the uploaded bytes (HTTP {response.status_code})."
                )


def timestamp(ms):
    seconds, millis = divmod(ms, 1000)
    minutes, seconds = divmod(seconds, 60)
    hours, minutes = divmod(minutes, 60)
    return f"{hours:02}:{minutes:02}:{seconds:02}.{millis:03}"


def webvtt(cues):
    blocks = ["WEBVTT\n"]
    for cue in cues:
        start, end = timestamp(cue["start_ms"]), timestamp(cue["end_ms"])
        blocks.append(f"{start} --> {end}\n{escape(cue['text'], quote=False)}\n")
    return "\n".join(blocks) if cues else "WEBVTT\n\n"


class Transcriber:
    """One model shared by the serial transcription worker."""

    def __init__(self, model_name):
        self.model_name = model_name
        self.model = None

    def transcribe(self, source, report):
        with TemporaryDirectory() as tmp:
            audio = Path(tmp) / "speech.f32"
            report("Extracting audio")
            run_media_tool(
                "ffmpeg",
                "-v",
                "error",
                "-i",
                source,
                "-map",
                "0:a:0",
                "-af",
                "aresample=async=1:first_pts=0",
                "-ac",
                "1",
                "-ar",
                "16000",
                "-f",
                "f32le",
                audio,
            )
            if self.model is None:
                report("Loading Whisper model")
                from faster_whisper import WhisperModel

                self.model = WhisperModel(
                    self.model_name, device="cpu", compute_type="int8"
                )
            report("Transcribing")
            samples = np.fromfile(audio, dtype="<f4")
            segments, _ = self.model.transcribe(samples, vad_filter=True)
            cues = []
            last_second = -1
            for segment in segments:
                text = " ".join(segment.text.split())
                if not text:
                    continue
                start = max(0, round(segment.start * 1000))
                end = max(start + 1, round(segment.end * 1000))
                cues.append({"start_ms": start, "end_ms": end, "text": text})
                if end // 1000 != last_second:
                    report(f"Transcribed {timestamp(end)[:-4]}")
                    last_second = end // 1000
        return webvtt(cues), cues
