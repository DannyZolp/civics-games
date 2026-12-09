import { useState } from "react";
import {
  Anchor,
  Button,
  Group,
  Menu,
  Modal,
  TextInput,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import {
  IconActivity,
  IconArrowRight,
  IconCalendarEvent,
  IconChevronDown,
  IconFolderPlus,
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
import { createCompetition } from "@/api/competitions/seasons";
import { EventFolders } from "./EventFolders";
import { eventStatus } from "./eventDetails";
import type { HostedEvent } from "@/types/events";
import { EventWorkspace } from "./EventWorkspace";
import { CreateEvent } from "./CreateEvent";
import { MatchMonitor } from "./MatchMonitor";
import classes from "./events.module.css";

export function Events() {
  const query = useLiveEventList();
  const [creating, setCreating] = useState<"season" | "event">();
  const [name, setName] = useState("");
  const { write, busy } = useWrite(query.refresh);
  if (!query.data) return <QueryStatus {...query} />;
  const events = query.data.events.filter(
    (entry) => !entry.published || eventStatus(entry) !== "Finished",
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
              Drag events into a season or keep them at the top level.
            </Text>
          </div>
          <Menu position="bottom-end">
            <Menu.Target>
              <Button
                leftSection={<IconPlus size={16} aria-hidden="true" />}
                rightSection={<IconChevronDown size={14} aria-hidden="true" />}
              >
                Create
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item
                leftSection={<IconFolderPlus size={16} />}
                onClick={() => {
                  setName("");
                  setCreating("season");
                }}
              >
                New Season
              </Menu.Item>
              <Menu.Item
                leftSection={<IconCalendarEvent size={16} />}
                onClick={() => setCreating("event")}
              >
                New Event
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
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
      <EventFolders
        seasons={query.data.seasons}
        events={events}
        write={write}
        busy={busy}
      />
      {creating === "event" && (
        <CreateEvent refresh={query.refresh} onClose={() => setCreating(undefined)} />
      )}
      {creating === "season" && (
        <Modal
          opened
          centered
          title="New Season"
          onClose={() => {
            if (!busy) setCreating(undefined);
          }}
        >
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              if (name.trim() && (await write(() => createCompetition(name))))
                setCreating(undefined);
            }}
          >
            <Stack>
              <TextInput
                label="Season name"
                data-autofocus
                required
                value={name}
                onChange={(e) => setName(e.currentTarget.value)}
              />
              <Group justify="flex-end">
                <Button
                  variant="default"
                  disabled={busy}
                  onClick={() => setCreating(undefined)}
                >
                  Cancel
                </Button>
                <Button type="submit" loading={busy} disabled={!name.trim()}>
                  Create season
                </Button>
              </Group>
            </Stack>
          </form>
        </Modal>
      )}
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
