import { useState } from "react";
import {
  Anchor,
  Button,
  Group,
  NavLink,
  Paper,
  Select,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { IconFolder, IconFolderOpen, IconPlus } from "@tabler/icons-react";
import { Link, useLocation } from "wouter";
import { setRoundPlan } from "@/api/events/events";
import { scheduleMatch, startMatchup } from "@/api/events/matchups";
import { listPlannerItems } from "@/api/planner/items";
import { QueryStatus } from "@/components/QueryStatus";
import { useQuery } from "@/hooks/useQuery";
import type { HostedEvent, HostMatch, UpdateEvent } from "@/types/events";
import { RoundActionsMenu } from "../competitions/RoundActionsMenu";
import { folderPath } from "../planner/folders";
import { checkedInRoster, matchupQuestions, usesSameResources } from "./eventDetails";
import { EventStatus } from "./EventStatus";
import { MatchForm } from "./MatchForm";
import classes from "./events.module.css";

type Props = {
  event: HostedEvent;
  round: number;
  update: UpdateEvent;
  refresh: () => Promise<void>;
  busy: boolean;
  teamFilter: string | null;
  onTeamFilterChange: (team: string | null) => void;
};

export function EventRoundSchedule({
  event,
  round,
  update,
  refresh,
  busy,
  teamFilter,
  onTeamFilterChange,
}: Props) {
  const plans = useQuery(listPlannerItems);
  const roundPlan = event.roundPlans?.[round];
  const plannerItems = plans.data;
  const [editing, setEditing] = useState<string | null>(null);
  const roundCount = event.roundCount ?? 1;
  const [, navigate] = useLocation();
  const roundPath = (number: number) => `/events/${event.id}/rounds/${number}`;
  const editedMatch = event.matches.find((match) => match.id === editing);
  const arrivals = checkedInRoster(event);

  const needs = [
    arrivals.length < 2 && "check in at least two assigned teams in the Teams tab",
    !event.rooms.length && "add a room in Event setup",
    !roundPlan?.questionIds.length && "choose a round judge script with questions",
  ].filter(Boolean);
  const roundMatches = event.matches.filter((match) => (match.round ?? 1) === round);
  const sortedMatches = roundMatches
    .filter((match) => !teamFilter || match.teams.includes(teamFilter))
    .sort((a, b) => a.start.localeCompare(b.start) || a.room.localeCompare(b.room));

  async function saveMatch(match: HostMatch, previous?: HostMatch) {
    if (await update(() => scheduleMatch(event.id, match, previous))) {
      if (match.round !== round) navigate(roundPath(match.round ?? 1));
      setEditing(null);
    }
  }

  function startMatch(id: string) {
    void update(() => startMatchup(event.id, id));
  }

  return (
    <>
      <div className={classes.roundLayout}>
        <Paper
          component="nav"
          aria-label="Event rounds"
          withBorder
          radius="md"
          p="xs"
          className={classes.roundFolders}
        >
          {Array.from({ length: roundCount }, (_, index) => {
            const number = index + 1;
            const active = number === round;
            const FolderIcon = active ? IconFolderOpen : IconFolder;
            return (
              <NavLink
                key={number}
                component={Link}
                href={roundPath(number)}
                label={`Round ${number}`}
                leftSection={<FolderIcon size={18} aria-hidden="true" />}
                active={active}
                aria-current={active ? "page" : undefined}
              />
            );
          })}
        </Paper>
        <Stack component="section" aria-labelledby="round-matchups" gap="md">
          <Group justify="space-between">
            <Title id="round-matchups" order={2} size="h3">
              Round {round} matchups
            </Title>
            <RoundActionsMenu
              key={round}
              name={event.roundNames?.[round] ?? `Round ${round}`}
              matches={roundMatches}
              refresh={refresh}
              disabled={busy}
            />
          </Group>
          {plannerItems ? (
            <Select
              label="Round judge script"
              placeholder="Choose a script"
              data={plannerItems
                .filter((item) => item.kind === "plan")
                .map((plan) => ({
                  value: plan.id,
                  label: [
                    ...folderPath(plannerItems, plan.parentId).map(
                      (folder) => folder.name,
                    ),
                    plan.name,
                  ].join(" / "),
                }))}
              searchable
              clearable
              nothingFoundMessage="No round scripts found"
              value={roundPlan?.planId ?? null}
              onChange={(id) =>
                void update(() =>
                  setRoundPlan(event.id, round, id, roundPlan?.planId ?? null),
                )
              }
            />
          ) : (
            <QueryStatus {...plans} />
          )}
          <Group justify="space-between" align="flex-end">
            <Select
              label="Filter by team"
              placeholder="All teams"
              searchable
              clearable
              data={[
                ...new Set([
                  ...event.teams,
                  ...event.matches.flatMap((match) => match.teams),
                ]),
              ]}
              value={teamFilter}
              onChange={onTeamFilterChange}
            />
            <Button
              leftSection={<IconPlus size={16} />}
              disabled={needs.length > 0}
              onClick={() => setEditing("new")}
            >
              Schedule matchup
            </Button>
          </Group>
          {needs.length > 0 && (
            <Text size="sm" c="dimmed">
              To schedule a matchup, {needs.join(", ")}.{" "}
            </Text>
          )}
          {!sortedMatches.length && (
            <Text c="dimmed">
              {teamFilter
                ? `No matchups for ${teamFilter} in this round.`
                : "No matchups scheduled for this round."}
            </Text>
          )}
          {sortedMatches.map((match) => {
            const resourcesInUse =
              match.status === "Scheduled" &&
              event.matches.some(
                (other) => other.status === "Live" && usesSameResources(match, other),
              );
            const url = `/events/${event.id}/matchups/${match.id}`;
            return (
              <Paper component="article" key={match.id} withBorder radius="md" p="md">
                <Group justify="space-between">
                  <Stack gap={4}>
                    <Text size="sm" c="dimmed">
                      {match.start}–{match.end} · {match.room}
                    </Text>
                    <Anchor component={Link} href={url} fw={650}>
                      {match.teams.join(" vs. ")}
                    </Anchor>
                    <Text size="sm">{matchupQuestions(match).length} questions</Text>
                  </Stack>
                  <Group gap="xs">
                    <EventStatus status={match.status} />
                    {match.status === "Scheduled" ? (
                      <>
                        <Button
                          variant="default"
                          size="xs"
                          onClick={() => setEditing(match.id)}
                        >
                          Edit
                        </Button>
                        <Button
                          size="xs"
                          disabled={resourcesInUse}
                          onClick={() => startMatch(match.id)}
                        >
                          Start matchup
                        </Button>
                      </>
                    ) : (
                      <Button component={Link} href={url} size="xs" variant="light">
                        {match.status === "Live" ? "Monitor matchup" : "View results"}
                      </Button>
                    )}
                  </Group>
                </Group>
                {resourcesInUse && (
                  <Text size="xs" c="dimmed" mt="xs">
                    A live matchup is using this room or team.
                  </Text>
                )}
              </Paper>
            );
          })}
        </Stack>
      </div>
      {(editing === "new" || editedMatch?.status === "Scheduled") && (
        <MatchForm
          event={event}
          round={round}
          match={editedMatch}
          onSave={saveMatch}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
