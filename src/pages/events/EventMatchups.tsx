import { Anchor, Group, Paper, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { Link } from "wouter";
import type { HostedEvent, HostMatch } from "@/types/events";
import { roundTiebreaks } from "./eventDetails";
import { EventRoundLayout } from "./EventRoundLayout";
import { EventStatus } from "./EventStatus";
import classes from "./events.module.css";

export function EventMatchups({
  event,
  round,
  historical,
}: {
  event: HostedEvent;
  round: number;
  historical?: { eventPath: string; rounds: HostMatch[][] };
}) {
  const name = event.roundNames?.[round] ?? `Round ${round}`;
  const matches = historical
    ? (historical.rounds[round - 1] ?? [])
    : event.matches
        .filter((match) => (match.round ?? 1) === round)
        .sort((a, b) => a.start.localeCompare(b.start) || a.room.localeCompare(b.room));
  const bye = event.roundByes?.[round];
  const pending = roundTiebreaks(event, round).filter(
    (tie) => tie.destination === round || !tie.matchId,
  );

  return (
    <EventRoundLayout
      event={event}
      round={round}
      roundCount={historical?.rounds.length}
      roundHref={
        historical && ((number) => `${historical.eventPath}?tab=matchups&round=${number}`)
      }
    >
      <Stack component="section" aria-labelledby="bracket-heading">
        <Title id="bracket-heading" order={2} size="h3">
          {name} matchups
        </Title>
        {pending.length > 0 && (
          <Stack gap={2}>
            {pending.map((tie) => (
              <Text key={JSON.stringify([tie.source, tie.destination, tie.teams])}>
                {tie.teams.join(" and ")} must play a tiebreaker for{" "}
                {event.roundNames?.[tie.destination] ?? `Round ${tie.destination}`}.
              </Text>
            ))}
            {!historical && (
              <Anchor component={Link} href={`/events/${event.id}/rounds/${round}`}>
                Round Configuration
              </Anchor>
            )}
          </Stack>
        )}
        {matches.length > 0 && (
          <SimpleGrid
            component="ul"
            className={classes.pairings}
            cols={{ base: 1, md: 2 }}
            aria-label={`${name} pairings`}
          >
            {matches.map((match, index) => {
              const fixture = match.teams.join(" vs. ");
              const tiebreak = event.tiebreakMatchIds?.includes(match.id);
              const scored = match.status === "Live" || (match.awards?.length ?? 0) > 0;
              const time =
                match.start && (match.end ? `${match.start}–${match.end}` : match.start);
              return (
                <Paper component="li" withBorder key={match.id} radius="md">
                  <Link
                    href={
                      historical
                        ? `${historical.eventPath}/rounds/${round}/matches/${index + 1}?tab=matchups`
                        : `/events/${event.id}/matchups/${match.id}?tab=matchups`
                    }
                    className={classes.pairingLink}
                    aria-label={tiebreak ? `Tiebreaker: ${fixture}` : fixture}
                  >
                    <Group justify="space-between" gap="xs" mb="xs">
                      <Text size="sm" c="dimmed">
                        {[
                          historical && match.name,
                          tiebreak && "Tiebreaker",
                          time,
                          match.room,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                      {match.status && <EventStatus status={match.status} />}
                    </Group>
                    {match.teams.map((team) => (
                      <Group
                        key={team}
                        justify="space-between"
                        wrap="nowrap"
                        className={classes.bracketTeam}
                      >
                        <Text fw={600}>{team}</Text>
                        {scored && (
                          <Text fw={600}>
                            {
                              (match.awards ?? []).filter((winner) => winner === team)
                                .length
                            }
                          </Text>
                        )}
                      </Group>
                    ))}
                  </Link>
                </Paper>
              );
            })}
          </SimpleGrid>
        )}
        {bye && <Text>{bye} has a bye.</Text>}
        {!bye && !pending.length && matches.length === 0 && (
          <Text c="dimmed">
            {historical ? (
              "No matchups in this round."
            ) : (
              <>
                No matchups yet. Generate or schedule matchups in{" "}
                <Anchor component={Link} href={`/events/${event.id}/rounds/${round}`}>
                  Round Configuration
                </Anchor>
                .
              </>
            )}
          </Text>
        )}
      </Stack>
    </EventRoundLayout>
  );
}
