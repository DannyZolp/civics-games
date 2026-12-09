import { useState } from "react";
import { Button, Group, Paper, Stack, Text, Title } from "@mantine/core";
import { Link, useLocation } from "wouter";
import { scheduleRoundTiebreak, startMatchup } from "@/api/events/matchups";
import type { HostedEvent, RoundTie, UpdateEvent } from "@/types/events";
import { usesSameResources } from "./eventDetails";
import { MatchForm } from "./MatchForm";

type HostedTie = RoundTie & { source: number };

export function RoundTiebreaks({
  event,
  ties,
  update,
}: {
  event: HostedEvent;
  ties: HostedTie[];
  update: UpdateEvent;
}) {
  const [scheduling, setScheduling] = useState<HostedTie | null>(null);
  const [, navigate] = useLocation();
  const missing = [
    !event.rooms.length && "add a room in Event setup",
    !event.questions.length &&
      "select a round judge script to add questions to the event",
  ].filter(Boolean);

  if (!ties.length) return null;
  return (
    <Paper component="section" aria-labelledby="required-tiebreakers" withBorder p="md">
      <Stack gap="sm">
        <Title id="required-tiebreakers" order={3} size="h4">
          Tiebreakers required
        </Title>
        {ties.map((tie) => {
          const match = event.matches.find((m) => m.id === tie.matchId);
          const url = match && `/events/${event.id}/matchups/${match.id}`;
          const destination =
            event.roundNames?.[tie.destination] ?? `Round ${tie.destination}`;
          const inUse =
            match &&
            event.matches.some((m) => m.status === "Live" && usesSameResources(m, match));
          return (
            <Group
              key={JSON.stringify([tie.source, tie.destination, tie.teams])}
              justify="space-between"
            >
              <Stack gap={2}>
                <Text fw={600}>{tie.teams.join(" vs. ")}</Text>
                <Text size="sm">
                  Play in {event.roundNames?.[tie.source] ?? `Round ${tie.source}`} to
                  determine positions for {destination}.
                </Text>
                {match && (
                  <Text size="sm" c="dimmed">
                    {match.start}–{match.end} · {match.room} · {match.status}
                  </Text>
                )}
              </Stack>
              {!tie.matchId ? (
                <Button
                  variant="light"
                  disabled={missing.length > 0}
                  onClick={() => setScheduling(tie)}
                >
                  Schedule tiebreaker
                </Button>
              ) : (
                match &&
                url &&
                (match.status === "Scheduled" ? (
                  <Button
                    disabled={inUse}
                    onClick={async () => {
                      if (await update(() => startMatchup(event.id, match.id)))
                        navigate(url);
                    }}
                  >
                    Start tiebreaker
                  </Button>
                ) : (
                  <Button component={Link} href={url} variant="light">
                    {match.status === "Live" ? "Score tiebreaker" : "View result"}
                  </Button>
                ))
              )}
            </Group>
          );
        })}
        {missing.length > 0 && ties.some((tie) => !tie.matchId) && (
          <Text size="sm" c="dimmed">
            To schedule a tiebreaker, {missing.join(" and ")}.
          </Text>
        )}
      </Stack>
      {scheduling && (
        <MatchForm
          event={event}
          round={scheduling.source}
          tiebreakTeams={scheduling.teams}
          onClose={() => setScheduling(null)}
          onSave={async (match) => {
            if (
              await update(() =>
                scheduleRoundTiebreak(event.id, match, scheduling.destination),
              )
            )
              setScheduling(null);
          }}
        />
      )}
    </Paper>
  );
}
