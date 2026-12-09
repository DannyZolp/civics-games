import { useEffect, useState } from "react";
import { Alert, Button, Loader } from "@mantine/core";
import { getRecordingPlayer, type EventClip } from "@/api/competitions/media";
import classes from "./competitions.module.css";

export function RecordingPlayer({
  eventId,
  clip,
  startMs,
}: {
  eventId: string;
  clip: Pick<EventClip, "id" | "part">;
  startMs?: number;
}) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    getRecordingPlayer(eventId, clip.id, controller.signal)
      .then(({ playerUrl }) => {
        if (!controller.signal.aborted) setUrl(playerUrl);
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(
            reason instanceof Error ? reason.message : "Could not open the recording.",
          );
      });
    return () => controller.abort();
  }, [eventId, clip.id, attempt]);
  if (error)
    return (
      <Alert color="red" role="alert">
        {error}{" "}
        <Button
          variant="subtle"
          onClick={() => {
            setError("");
            setAttempt((value) => value + 1);
          }}
        >
          Retry
        </Button>
      </Alert>
    );
  if (!url) return <Loader size="sm" aria-label="Opening recording" />;
  const playerUrl = new URL(url);
  if (startMs !== undefined)
    playerUrl.searchParams.set("startTime", String(startMs / 1000));
  return (
    <iframe
      className={classes.mediaPlayer}
      src={playerUrl.href}
      title={`Recording part ${clip.part}`}
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
      allowFullScreen
    />
  );
}
