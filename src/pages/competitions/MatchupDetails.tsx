import { MatchMonitor } from "@/pages/events/MatchMonitor";
import { useSeason } from "@/hooks/useSeason";
import { QueryStatus } from "@/components/QueryStatus";
import { Alert, Badge, Button, Group, Paper, Stack, Text, Title } from "@mantine/core";
import { IconPlayerPlay } from "@tabler/icons-react";
import { useCallback, useRef, useState } from "react";
import { getMatchTranscription } from "@/api/competitions/media";
import { useQuery } from "@/hooks/useQuery";
import { RecordingPlayer } from "./RecordingPlayer";
import { AppBreadcrumbs, type BreadcrumbLink } from "@/components/AppBreadcrumbs";
import type { MatchupRecord } from "@/types/matchup";
import { MatchupSummary } from "./MatchupSummary";

function timestamp(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

function MatchTranscription({ eventId, matchId }: { eventId: string; matchId: string }) {
  const query = useQuery(
    useCallback(
      (signal: AbortSignal) => getMatchTranscription(eventId, matchId, signal),
      [eventId, matchId],
    ),
  );
  if (!query.data) return <QueryStatus {...query} />;
  if (!query.data.length)
    return <Text c="dimmed">No transcription is available for this match.</Text>;
  return query.data.map((clip) => (
    <Stack key={clip.id} gap="xs">
      <Title order={3} size="h4">
        Part {clip.part} · {timestamp(clip.startMs / 1000)}–{timestamp(clip.endMs / 1000)}
      </Title>
      {clip.playable && (
        <RecordingPlayer eventId={eventId} clip={clip} startMs={clip.startMs} />
      )}
      {clip.lines.length ? (
        <Stack component="ol" gap="xs" m={0} p={0} style={{ listStyle: "none" }}>
          {clip.lines.map((line) => (
            <Group
              component="li"
              key={line.number}
              gap="sm"
              align="baseline"
              wrap="nowrap"
            >
              <Text size="sm" c="dimmed" style={{ fontVariantNumeric: "tabular-nums" }}>
                {timestamp(line.startMs / 1000)}
              </Text>
              <Text style={{ whiteSpace: "pre-line" }}>{line.text}</Text>
            </Group>
          ))}
        </Stack>
      ) : (
        <Text c="dimmed">No transcript lines fall within this match.</Text>
      )}
    </Stack>
  ));
}

function MatchupReview({
  teams,
  record,
  awards,
  eventId,
  matchId,
}: {
  teams: [string, string];
  record?: MatchupRecord;
  awards?: (string | null)[];
  eventId: string;
  matchId: string;
}) {
  const player = useRef<HTMLMediaElement | null>(null);
  const pendingSeek = useRef<number | null>(null);
  const [mediaFailed, setMediaFailed] = useState(false);
  const [playbackMessage, setPlaybackMessage] = useState("");
  const recording = record?.recording;
  const questions = record?.questions ?? [];

  function playQuestion(at: number) {
    const media = player.current;
    if (!media) return;
    setPlaybackMessage("");
    if (media.readyState >= HTMLMediaElement.HAVE_METADATA) {
      media.currentTime = at;
    } else {
      pendingSeek.current = at;
    }
    void media
      .play()
      .catch(() =>
        setPlaybackMessage("Use the player’s play button to resume the recording."),
      );
    media.scrollIntoView({ block: "nearest" });
  }

  const mediaProps = {
    ref: (node: HTMLMediaElement | null) => {
      player.current = node;
    },
    controls: true,
    preload: "metadata",
    src: recording?.src,
    "aria-label": "Full matchup recording",
    onLoadedMetadata: () => {
      if (pendingSeek.current !== null && player.current) {
        player.current.currentTime = pendingSeek.current;
        pendingSeek.current = null;
      }
    },
    onPlaying: () => setPlaybackMessage(""),
    onError: () => setMediaFailed(true),
    style: {
      display: "block",
      width: "100%",
      borderRadius: "var(--mantine-radius-md)",
      scrollMarginTop:
        "calc(var(--app-shell-header-height, 0px) + var(--mantine-spacing-md))",
    },
  };

  return (
    <Stack gap="xl">
      <Stack component="section" aria-labelledby="transcription-heading" gap="sm">
        <Title order={2} size="h3" id="transcription-heading">
          Transcription
        </Title>
        {recording && (
          <Stack gap="xs">
            {recording.kind === "video" ? (
              <video
                {...mediaProps}
                playsInline
                width={960}
                height={480}
                style={{ ...mediaProps.style, height: "auto" }}
              >
                {recording.captions && (
                  <track
                    kind="captions"
                    srcLang="en"
                    label="English"
                    src={recording.captions}
                  />
                )}
              </video>
            ) : (
              <audio {...mediaProps} />
            )}
            {mediaFailed ? (
              <Alert color="orange" title="Recording unavailable">
                You can still read the questions and answers below.
              </Alert>
            ) : (
              playbackMessage && (
                <Text role="status" size="sm">
                  {playbackMessage}
                </Text>
              )
            )}
          </Stack>
        )}
        <MatchTranscription eventId={eventId} matchId={matchId} />
      </Stack>
      {record && <MatchupSummary teams={teams} questions={questions} awards={awards} />}
      {questions.length > 0 && (
        <Stack gap="md">
          <Title order={2}>Questions and answers</Title>
          {questions.map(({ start, text, attempts }, index) => (
            <Paper component="article" key={index} withBorder radius="md" p="md">
              <Stack gap="sm">
                <Group justify="space-between">
                  <Text size="sm" c="dimmed">
                    Question {index + 1}
                  </Text>
                  {recording && start !== null && (
                    <Button
                      variant="light"
                      size="compact-sm"
                      disabled={mediaFailed}
                      leftSection={<IconPlayerPlay size={14} aria-hidden="true" />}
                      aria-label={`Play question ${index + 1} at ${timestamp(start)}`}
                      onClick={() => playQuestion(start)}
                    >
                      {timestamp(start)}
                    </Button>
                  )}
                </Group>
                <Title order={3} size="h4">
                  {text}
                </Title>
                {attempts.map((attempt, attemptIndex) => (
                  <Stack
                    key={attemptIndex}
                    gap={4}
                    pt="xs"
                    style={{ borderTop: "1px solid var(--mantine-color-default-border)" }}
                  >
                    <Group justify="space-between" gap="xs">
                      <Text size="sm" fw={600}>
                        {attemptIndex > 0 && "Rebound · "}
                        {attempt.speaker} · {teams[attempt.team]}
                      </Text>
                      <Badge variant="light" color={attempt.correct ? "teal" : "red"}>
                        {attempt.correct ? "Correct" : "Incorrect"}
                      </Badge>
                    </Group>
                    <Text>“{attempt.text}”</Text>
                  </Stack>
                ))}
                {!attempts.length && (
                  <Text c="dimmed" size="sm">
                    No answer recorded.
                  </Text>
                )}
                {attempts.length === 1 && !attempts[0].correct && (
                  <Text size="sm" c="dimmed">
                    No rebound answer recorded.
                  </Text>
                )}
              </Stack>
            </Paper>
          ))}
        </Stack>
      )}
    </Stack>
  );
}

type MatchupParams = { season: string; slug: string; round: string; match: string };

export function MatchupDetails({ season, slug, round, match }: MatchupParams) {
  const query = useSeason(season);
  const competition = query.data;
  const event = competition?.events.find((item) => item.slug === slug);
  if (competition === undefined) return <QueryStatus {...query} />;
  const teams =
    /^[1-9]\d*$/.test(round) && /^[1-9]\d*$/.test(match)
      ? event?.rounds[Number(round) - 1]?.[Number(match) - 1]
      : undefined;
  const parents: BreadcrumbLink[] = [];
  if (competition)
    parents.push({ label: competition.name, href: `/competitions/${season}` });
  if (event) {
    const query = event.rounds[Number(round) - 1] ? `?round=${Number(round)}` : "";
    parents.push({
      label: event.name,
      href: `/competitions/${season}/${event.slug}${query}`,
    });
  }

  const savedMatch = event?.hosted?.rounds[Number(round) - 1]?.[Number(match) - 1];
  if (teams && event?.hosted && savedMatch) {
    return (
      <Stack>
        <MatchMonitor
          refresh={query.refresh}
          event={event.hosted.event}
          match={savedMatch}
          breadcrumbs={
            <AppBreadcrumbs
              section="Past Seasons"
              parents={parents}
              current={`Round ${round} · ${savedMatch.name ?? `Match ${match}`}`}
            />
          }
        />
        <MatchupReview
          key={savedMatch.id}
          teams={teams}
          record={savedMatch.review}
          awards={savedMatch.awards}
          eventId={event.hosted.event.id}
          matchId={savedMatch.id}
        />
      </Stack>
    );
  }
  return (
    <Stack>
      <AppBreadcrumbs
        section="Past Seasons"
        parents={parents}
        current="Matchup not found"
      />
      <Title order={1}>Matchup not found</Title>
    </Stack>
  );
}
