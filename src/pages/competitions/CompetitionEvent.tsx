import { hostedStandings } from "@/pages/events/standings";
import { useSeason } from "@/hooks/useSeason";
import { QueryStatus } from "@/components/QueryStatus";
import { Anchor, Group, Paper, Stack, Table, Tabs, Text, Title } from "@mantine/core";
import {
  IconCalendarEvent,
  IconInfoCircle,
  IconLayoutDashboard,
  IconMovie,
  IconUsers,
  IconTournament,
} from "@tabler/icons-react";
import { useState } from "react";
import { useSearchParams } from "wouter";
import { accuracy } from "./accuracy";
import { AppBreadcrumbs } from "@/components/AppBreadcrumbs";
import { EventMedia } from "./EventMedia";
import { EventDetailsForm } from "../events/EventDetailsForm";
import { updateSeasonEvent } from "@/api/competitions/eventDetails";
import { useWrite } from "@/hooks/useWrite";
import { CompetitionEventTeams } from "./CompetitionEventTeams";
import { EventMatchups } from "../events/EventMatchups";
import { CompetitionRounds } from "./CompetitionRounds";
import classes from "./competitions.module.css";

export function CompetitionEvent({ season, slug }: { season: string; slug: string }) {
  const [params, setParams] = useSearchParams();
  const requestedTab =
    params.get("tab") ?? (params.get("media") === "1" ? "media" : "overview");
  const tab = ["matchups", "media", "teams", "details"].includes(requestedTab)
    ? requestedTab
    : "overview";
  function selectTab(next: string | null) {
    if (!next || next === tab) return;
    setParams((current) => {
      current.delete("media");
      if (next === "overview") current.delete("tab");
      else current.set("tab", next);
      return current;
    });
  }

  const selectedRound = Number(params.get("round"));
  const query = useSeason(season);
  const { busy, write } = useWrite(query.refresh);
  const competition = query.data;
  const event = competition?.events.find((item) => item.slug === slug);
  const [team, setTeam] = useState<string | null>(null);
  if (competition === undefined) return <QueryStatus {...query} />;
  const title = event?.name ?? (competition ? "Event not found" : "Season not found");
  const breadcrumbs = (
    <AppBreadcrumbs
      section="Past Seasons"
      current={title}
      parents={
        competition ? [{ label: competition.name, href: `/competitions/${season}` }] : []
      }
    />
  );

  if (!competition || !event) {
    return (
      <Stack>
        {breadcrumbs}
        <Title order={1}>{title}</Title>
      </Stack>
    );
  }

  const standings = hostedStandings(event.hosted.event);
  const teams = [
    ...new Set([
      ...event.hosted.event.teams,
      ...event.hosted.event.matches.flatMap((match) => match.teams),
    ]),
  ].sort((a, b) => a.localeCompare(b));
  const matchupCount = event.rounds.reduce((total, round) => total + round.length, 0);

  return (
    <Stack gap="lg" className={classes.eventPage}>
      {breadcrumbs}
      <Stack gap={4}>
        <Title order={1} id="event-heading">
          {event.name}
        </Title>
        <Group gap="xs" c="dimmed">
          <IconCalendarEvent size={16} aria-hidden="true" />
          <Text component="time" dateTime={event.date} size="sm">
            {new Date(event.date).toLocaleDateString("en-US", {
              dateStyle: "long",
              timeZone: "UTC",
            })}
          </Text>
          <Text size="sm">· {event.hosted.event.venue || "Finished"}</Text>
        </Group>
      </Stack>
      <Tabs value={tab} onChange={selectTab}>
        <Tabs.List mb="lg" aria-label="Event sections">
          <Tabs.Tab value="overview" leftSection={<IconLayoutDashboard size={16} />}>
            Overview
          </Tabs.Tab>
          <Tabs.Tab value="matchups" leftSection={<IconTournament size={16} />}>
            Matchups
          </Tabs.Tab>
          <Tabs.Tab value="media" leftSection={<IconMovie size={16} />}>
            Media
          </Tabs.Tab>
          <Tabs.Tab value="teams" leftSection={<IconUsers size={16} />}>
            Teams ({teams.length})
          </Tabs.Tab>
          <Tabs.Tab value="details" leftSection={<IconInfoCircle size={16} />}>
            Event Details
          </Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="overview">
          <div className={classes.eventLayout}>
            <Stack className={classes.eventInfo}>
              <Text size="sm" c="dimmed">
                {teams.length} teams · {event.rounds.length} rounds · {matchupCount}{" "}
                matchups
              </Text>
              <Paper withBorder radius="md" p="md">
                <Title order={2} size="h4" mb="sm">
                  Event statistics
                </Title>
                <Stack component="dl" m={0} gap="xs">
                  {[
                    { label: "Questions asked", value: event.asked },
                    { label: "Correct answers", value: event.correct },
                    {
                      label: "Answered correctly",
                      value: accuracy(event.correct, event.asked),
                    },
                  ].map(({ label, value }) => (
                    <Group key={label} justify="space-between">
                      <Text component="dt" size="sm">
                        {label}
                      </Text>
                      <Text component="dd" m={0} fw={700}>
                        {value}
                      </Text>
                    </Group>
                  ))}
                </Stack>
              </Paper>
              <Paper withBorder radius="md" p="md">
                <Title order={2} size="h4" id="leaderboard-heading">
                  Leaderboard
                </Title>
                <Text size="xs" c="dimmed" mb="sm">
                  One point per awarded question. Tied teams share a rank.
                </Text>
                <Table
                  aria-labelledby="leaderboard-heading"
                  horizontalSpacing="xs"
                  verticalSpacing="xs"
                >
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th scope="col">Rank</Table.Th>
                      <Table.Th scope="col">Team</Table.Th>
                      <Table.Th scope="col" ta="right">
                        Points
                      </Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {standings.map(({ team: name, points, rank }) => (
                      <Table.Tr key={name}>
                        <Table.Td>{rank}</Table.Td>
                        <Table.Th scope="row">
                          <Anchor
                            component="button"
                            type="button"
                            size="sm"
                            ta="left"
                            aria-label={`Show matchups for ${name}`}
                            onClick={() => setTeam(name)}
                          >
                            {name}
                          </Anchor>
                        </Table.Th>
                        <Table.Td ta="right" fw={700}>
                          {points}
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Paper>
            </Stack>
            <CompetitionRounds
              season={season}
              event={event}
              teams={teams}
              team={team}
              setTeam={setTeam}
              selectedRound={selectedRound}
              refresh={query.refresh}
            />
          </div>
        </Tabs.Panel>
        <Tabs.Panel value="matchups" keepMounted={false}>
          {!event.hosted.rounds.length ? (
            <Text c="dimmed">No rounds yet.</Text>
          ) : (
            <EventMatchups
              event={event.hosted.event}
              round={event.hosted.rounds[selectedRound - 1] ? selectedRound : 1}
              historical={{
                eventPath: `/competitions/${season}/${event.slug}`,
                rounds: event.hosted.rounds,
              }}
            />
          )}
        </Tabs.Panel>
        <Tabs.Panel value="media" keepMounted={false}>
          <EventMedia
            key={event.slug}
            eventId={event.slug}
            refreshEvent={query.refresh}
          />
        </Tabs.Panel>
        <Tabs.Panel value="teams" keepMounted={false}>
          <CompetitionEventTeams
            key={event.slug}
            eventId={event.slug}
            season={season}
            teams={teams}
            refresh={query.refresh}
            onRenamed={(original, replacement) =>
              setTeam((current) => (current === original ? replacement : current))
            }
            showMatchups={(name) => {
              setTeam(name);
              selectTab("overview");
            }}
          />
        </Tabs.Panel>
        <Tabs.Panel value="details">
          <Paper withBorder radius="md" p="lg" maw={800}>
            <EventDetailsForm
              key={event.slug}
              event={event.hosted.event}
              busy={busy}
              onSave={(previous, details) =>
                write(() => updateSeasonEvent(event.slug, previous, details))
              }
            />
          </Paper>
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}
