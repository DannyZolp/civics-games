import { useState } from "react";
import { Group, Stack, Tabs, Text, Title } from "@mantine/core";
import {
  IconCalendarEvent,
  IconDoor,
  IconTournament,
  IconTrophy,
  IconUsers,
} from "@tabler/icons-react";
import { useSearchParams } from "wouter";
import { EventMatchups } from "./EventMatchups";
import { AppBreadcrumbs } from "@/components/AppBreadcrumbs";
import type { HostedEvent, UpdateEvent } from "@/types/events";
import { displayDate, eventStatus } from "./eventDetails";
import { EventLeaderboard } from "./EventLeaderboard";
import { EventRoundSchedule } from "./EventRoundSchedule";
import { EventSetup } from "./EventSetup";
import { EventStatus } from "./EventStatus";
import { EventTeams } from "./EventTeams";
import { SaveCompetitionResult } from "./SaveCompetitionResult";
import classes from "./events.module.css";

type Props = {
  event: HostedEvent;
  round: number;
  update: UpdateEvent;
  refresh: () => Promise<void>;
  busy: boolean;
};
export function EventWorkspace({ event, round, update, refresh, busy }: Props) {
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab");
  const tab =
    requested && ["matchups", "teams", "leaderboard", "setup"].includes(requested)
      ? requested
      : "schedule";
  function changeTab(next: string | null) {
    if (!next || next === tab) return;
    setParams((current) => {
      if (next === "schedule") current.delete("tab");
      else current.set("tab", next);
      return current;
    });
  }
  const [teamFilter, setTeamFilter] = useState<string | null>(null);

  return (
    <Stack gap="lg" className={classes.page}>
      <AppBreadcrumbs section="Events" current={event.name} />
      <header>
        <Group gap="md">
          <Title>{event.name}</Title>
          <EventStatus status={eventStatus(event)} />
        </Group>
        <Text c="dimmed">
          {[displayDate(event.date), event.venue].filter(Boolean).join(" · ")}
        </Text>
      </header>
      <SaveCompetitionResult event={event} />
      <Tabs value={tab} onChange={changeTab}>
        <Tabs.List mb="lg">
          <Tabs.Tab value="schedule" leftSection={<IconCalendarEvent size={16} />}>
            Round Configuration
          </Tabs.Tab>
          <Tabs.Tab value="matchups" leftSection={<IconTournament size={16} />}>
            Matchups
          </Tabs.Tab>
          <Tabs.Tab value="teams" leftSection={<IconUsers size={16} />}>
            Teams ({event.teams.length})
          </Tabs.Tab>
          <Tabs.Tab value="leaderboard" leftSection={<IconTrophy size={16} />}>
            Leaderboard
          </Tabs.Tab>
          <Tabs.Tab value="setup" leftSection={<IconDoor size={16} />}>
            Event setup
          </Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel
          value="matchups"
          className={classes.schedulePanel}
          keepMounted={false}
        >
          <EventMatchups event={event} round={round} />
        </Tabs.Panel>
        <Tabs.Panel value="leaderboard" keepMounted={false}>
          <EventLeaderboard event={event} />
        </Tabs.Panel>
        <Tabs.Panel value="teams">
          <EventTeams
            event={event}
            update={update}
            busy={busy}
            onTeamChanged={(oldName, newName) =>
              setTeamFilter((current) => (current === oldName ? newName : current))
            }
          />
        </Tabs.Panel>
        <Tabs.Panel value="setup">
          <EventSetup event={event} update={update} busy={busy} />
        </Tabs.Panel>
        <Tabs.Panel value="schedule" className={classes.schedulePanel}>
          <EventRoundSchedule
            event={event}
            round={round}
            update={update}
            refresh={refresh}
            busy={busy}
            teamFilter={teamFilter}
            onTeamFilterChange={setTeamFilter}
          />
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}
