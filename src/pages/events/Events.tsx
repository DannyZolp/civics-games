import { useState } from "react";
import {
  Anchor,
  Button,
  Group,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import {
  IconActivity,
  IconArrowRight,
  IconCalendarEvent,
  IconPlus,
} from "@tabler/icons-react";
import { Link } from "wouter";
import { AppBreadcrumbs } from "@/components/AppBreadcrumbs";
import { QueryStatus } from "@/components/QueryStatus";
import {
  useLiveEvent,
  useLiveEventList,
  useLiveMatchup,
} from "@/hooks/events/useLiveEvents";
import { useWrite } from "@/hooks/useWrite";
import { displayDate, eventStatus } from "./eventDetails";
import type { HostedEvent } from "@/types/events";
import { EventWorkspace } from "./EventWorkspace";
import { CreateEvent } from "./CreateEvent";
import { EventStatus } from "./EventStatus";
import { MatchMonitor } from "./MatchMonitor";
import classes from "./events.module.css";

export function Events() {
  const query = useLiveEventList();
  const [creating, setCreating] = useState(false);
  if (!query.data) return <QueryStatus {...query} />;
  const events = query.data.filter(
    (entry) => !entry.savedToSeason || eventStatus(entry) !== "Finished",
  );
  const live = events.flatMap((entry) =>
    entry.matches
      .filter((match) => match.status === "Live")
      .map((match) => ({ entry, match })),
  );
  return (
    <Stack className={classes.page} gap="xl">
      <Stack component="header" gap="lg">
        <AppBreadcrumbs current="Events" />
        <Group justify="space-between">
          <div>
            <Title>Events</Title>
            <Text c="dimmed" mt="xs">
              Manage rounds, assign teams, and follow matchups as they happen.
            </Text>
          </div>
          <Button
            leftSection={<IconPlus size={16} aria-hidden="true" />}
            onClick={() => setCreating(true)}
          >
            Create
          </Button>
        </Group>
      </Stack>
      {live.length > 0 && (
        <section className={classes.livePanel}>
          <Group gap="xs" mb="md">
            <IconActivity size={22} />
            <Title order={2} size="h3">
              Live matchups
            </Title>
          </Group>
          <SimpleGrid cols={{ base: 1, lg: 2 }}>
            {live.map(({ entry, match }) => {
              const awards = match.awards ?? [];
              return (
                <Link
                  key={entry.id + match.id}
                  href={`/events/${entry.id}/matchups/${match.id}`}
                  className={classes.liveCard}
                >
                  <div className={classes.liveMeta}>
                    <span>
                      {entry.name} · Round {match.round ?? 1}
                    </span>
                    <span>{match.room}</span>
                  </div>
                  {match.teams.map((team) => (
                    <div className={classes.scoreRow} key={team}>
                      <span>{team}</span>
                      <strong>{awards.filter((winner) => winner === team).length}</strong>
                    </div>
                  ))}
                  <div className={classes.liveFooter}>
                    <span>{awards.length} questions decided</span>
                    <span>
                      Monitor <IconArrowRight size={15} />
                    </span>
                  </div>
                </Link>
              );
            })}
          </SimpleGrid>
        </section>
      )}
      <Stack component="section" aria-label="All events" gap="sm">
        {events.map((entry) => (
          <Paper key={entry.id} withBorder p="md" radius="md">
            <Group justify="space-between">
              <Group wrap="nowrap">
                <div className={classes.calendar}>
                  <IconCalendarEvent size={25} />
                </div>
                <div>
                  <Anchor fw={650} component={Link} href={`/events/${entry.id}`}>
                    {entry.name}
                  </Anchor>
                  <Text size="sm" c="dimmed">
                    {[displayDate(entry.date), entry.venue].filter(Boolean).join(" · ")}
                  </Text>
                </div>
              </Group>
              <Group gap="md">
                <Text size="sm">
                  {entry.roundCount ?? 1}{" "}
                  {(entry.roundCount ?? 1) === 1 ? "round" : "rounds"} ·{" "}
                  {entry.teams.length} teams
                </Text>
                <EventStatus status={eventStatus(entry)} />
              </Group>
            </Group>
          </Paper>
        ))}
        {!events.length && <Text c="dimmed">No events yet.</Text>}
      </Stack>
      {creating && <CreateEvent onClose={() => setCreating(false)} />}
    </Stack>
  );
}

function MissingEventItem({
  title,
  event,
}: {
  title: string;
  event?: Pick<HostedEvent, "id" | "name"> | null;
}) {
  return (
    <Stack>
      <AppBreadcrumbs section="Events" current={title} />
      <Title>{title}</Title>
      <Anchor component={Link} href={event ? "/events/" + event.id : "/events"}>
        Back to {event?.name ?? "events"}
      </Anchor>
    </Stack>
  );
}

export function EventPage({
  eventId,
  roundNumber,
}: {
  eventId: string;
  roundNumber?: string;
}) {
  const query = useLiveEvent(eventId);
  const { write, busy } = useWrite(query.refresh);
  if (query.data === undefined) return <QueryStatus {...query} />;
  const event = query.data;
  if (!event) return <MissingEventItem title="Event not found" />;
  const round =
    roundNumber === undefined
      ? (event.matches.find((item) => item.status === "Live")?.round ?? 1)
      : Number(roundNumber);
  const invalidRound =
    roundNumber !== undefined &&
    (!/^[1-9]\d*$/.test(roundNumber) || round > (event.roundCount ?? 1));
  if (invalidRound) return <MissingEventItem title="Round not found" event={event} />;
  return (
    <fieldset
      disabled={busy}
      aria-busy={busy}
      style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
    >
      <EventWorkspace
        key={event.id}
        event={event}
        round={round}
        update={write}
        refresh={query.refresh}
        busy={busy}
      />
    </fieldset>
  );
}

export function LiveMatchPage({
  eventId,
  matchId,
}: {
  eventId: string;
  matchId: string;
}) {
  const query = useLiveMatchup(eventId, matchId);
  const { write, busy } = useWrite(query.refresh);
  if (!query.data) return <QueryStatus {...query} />;
  const { event, match } = query.data;
  if (!event || !match)
    return (
      <MissingEventItem
        title={event ? "Matchup not found" : "Event not found"}
        event={event}
      />
    );
  return (
    <fieldset
      disabled={busy}
      aria-busy={busy}
      style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
    >
      <MatchMonitor
        refresh={query.refresh}
        key={match.id}
        event={event}
        match={match}
        update={write}
      />
    </fieldset>
  );
}
