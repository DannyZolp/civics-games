import { useSearchParams } from "wouter";
import { MatchMonitor } from "@/pages/events/MatchMonitor";
import { useSeason } from "@/hooks/useSeason";
import { QueryStatus } from "@/components/QueryStatus";
import { Accordion, Alert, Group, Stack, Text, Title } from "@mantine/core";

import type { HostedEvent, HostMatch } from "@/types/events";
import { HistoricalQuestions } from "./HistoricalQuestions";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { getMatchTranscription, type MatchRecording } from "@/api/competitions/media";
import { useQuery } from "@/hooks/useQuery";
import { RecordingPlayer } from "./RecordingPlayer";
import { AppBreadcrumbs, type BreadcrumbLink } from "@/components/AppBreadcrumbs";
import { MatchupSummary } from "./MatchupSummary";

function timestamp(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

function clipLabel(clip: MatchRecording) {
  return `Part ${clip.part} · ${timestamp(clip.startMs / 1000)}–${timestamp(clip.endMs / 1000)}`;
}

function MatchMedia({
  eventId,
  matchId,
  children,
}: {
  eventId: string;
  matchId: string;
  children: ReactNode;
}) {
  const query = useQuery(
    useCallback(
      (signal: AbortSignal) => getMatchTranscription(eventId, matchId, signal),
      [eventId, matchId],
    ),
  );
  const clips = query.data;
  const playable = clips?.filter((clip) => clip.playable) ?? [];
  return (
    <Stack gap="sm">
      {children}
      {playable.map((clip) => (
        <Stack key={clip.id} gap="xs">
          {playable.length > 1 && <Text fw={600}>{clipLabel(clip)}</Text>}
          <RecordingPlayer eventId={eventId} clip={clip} startMs={clip.startMs} />
        </Stack>
      ))}
      {!clips ? (
        <QueryStatus {...query} />
      ) : (
        <Accordion variant="separated" order={2}>
          <Accordion.Item value="transcription">
            <Accordion.Control>Transcription</Accordion.Control>
            <Accordion.Panel>
              <Stack gap="md">
                {!clips.length && (
                  <Text c="dimmed">No transcription is available for this match.</Text>
                )}
                {clips.map((clip) => (
                  <Stack key={clip.id} gap="xs">
                    <Title order={3} size="h4">
                      {clipLabel(clip)}
                    </Title>
                    {clip.lines.length ? (
                      <Stack
                        component="ol"
                        gap="xs"
                        m={0}
                        p={0}
                        style={{ listStyle: "none" }}
                      >
                        {clip.lines.map((line) => (
                          <Group
                            component="li"
                            key={line.number}
                            gap="sm"
                            align="baseline"
                            wrap="nowrap"
                          >
                            <Text
                              size="sm"
                              c="dimmed"
                              style={{ fontVariantNumeric: "tabular-nums" }}
                            >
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
                ))}
              </Stack>
            </Accordion.Panel>
          </Accordion.Item>
        </Accordion>
      )}
    </Stack>
  );
}

function MatchupReview({
  event,
  match,
  breadcrumbs,
  refresh,
}: {
  event: HostedEvent;
  match: HostMatch;
  breadcrumbs: ReactNode;
  refresh: () => Promise<void>;
}) {
  const record = match.review;
  const { teams, awards } = match;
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
      <MatchMonitor
        event={event}
        match={match}
        refresh={refresh}
        breadcrumbs={breadcrumbs}
        media={
          <MatchMedia eventId={event.id} matchId={match.id}>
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
                    You can still read the recorded questions and answers below.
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
          </MatchMedia>
        }
        renderHistory={(review, refreshResults) => (
          <HistoricalQuestions
            event={event}
            match={match}
            review={review}
            refresh={refreshResults}
            play={recording ? { at: playQuestion, disabled: mediaFailed } : undefined}
          />
        )}
      />
      {record && <MatchupSummary teams={teams} questions={questions} awards={awards} />}
    </Stack>
  );
}

type MatchupParams = { season: string; slug: string; round: string; match: string };

export function MatchupDetails({ season, slug, round, match }: MatchupParams) {
  const [params] = useSearchParams();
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
    const search = new URLSearchParams();
    if (params.get("tab") === "matchups") search.set("tab", "matchups");
    if (event.rounds[Number(round) - 1]) search.set("round", String(Number(round)));
    const query = search.size ? "?" + search.toString() : "";
    parents.push({
      label: event.name,
      href: `/competitions/${season}/${event.slug}${query}`,
    });
  }

  const savedMatch = event?.hosted?.rounds[Number(round) - 1]?.[Number(match) - 1];
  if (teams && event?.hosted && savedMatch) {
    return (
      <MatchupReview
        key={savedMatch.id}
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
