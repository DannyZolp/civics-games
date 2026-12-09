import { useState } from "react";
import { Anchor, Button, Group, Paper, Select, Stack, Text, Title } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { Link, useLocation } from "wouter";
import { setRoundPlan } from "@/api/events/events";
import { scheduleMatch, startMatchup } from "@/api/events/matchups";
import { listPlannerItems } from "@/api/planner/items";
import { QueryStatus } from "@/components/QueryStatus";
import { useQuery } from "@/hooks/useQuery";
import type { HostedEvent, HostMatch, UpdateEvent } from "@/types/events";
import { RoundActionsMenu } from "../competitions/RoundActionsMenu";
import { folderPath } from "../planner/folders";
import {
  roundRoster,
  roundTiebreaks,
  matchupQuestions,
  usesSameResources,
} from "./eventDetails";
import { RoundTiebreaks } from "./RoundTiebreaks";
import { EventRoundRules } from "./EventRoundRules";
import { EventStatus } from "./EventStatus";
import { MatchForm } from "./MatchForm";
import { EventRoundLayout } from "./EventRoundLayout";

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
  const [, navigate] = useLocation();
  const roundPath = (number: number) => `/events/${event.id}/rounds/${number}`;
  const editedMatch = event.matches.find((match) => match.id === editing);
  const arrivals = roundRoster(event, round);
  const feeder = Object.values(event.roundRules ?? {}).some(
    (rules) => rules.continueTo === round,
  );
  const generated = Boolean(event.roundGenerated?.[round]);

  const ties = roundTiebreaks(event, round);
  const awaitingTiebreaker = ties.some((tie) => tie.destination === round);
  const needs = [
    arrivals.length < 2 &&
      (feeder
        ? "finish the qualifying rounds and check in at least two qualifying teams"
        : "check in at least two assigned teams in the Teams tab"),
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
      <EventRoundLayout event={event} round={round}>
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
          <RoundTiebreaks
            key={`ties-${round}`}
            event={event}
            ties={ties}
            update={update}
          />
          <EventRoundRules
            key={round}
            event={event}
            round={round}
            update={update}
            canGenerate={
              !awaitingTiebreaker &&
              !generated &&
              !roundMatches.length &&
              (arrivals.length === 1 ||
                (arrivals.length > 1 &&
                  event.rooms.length > 0 &&
                  Boolean(roundPlan?.questionIds.length)))
            }
          />
          {event.roundByes?.[round] &&
            (!teamFilter || teamFilter === event.roundByes[round]) && (
              <Text>{event.roundByes[round]} has a bye.</Text>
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
              disabled={generated || awaitingTiebreaker || needs.length > 0}
              onClick={() => setEditing("new")}
            >
              Schedule matchup
            </Button>
          </Group>
          {!generated && !awaitingTiebreaker && needs.length > 0 && (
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
                      {event.tiebreakMatchIds?.includes(match.id) && "Tiebreaker · "}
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
      </EventRoundLayout>
      {(editing === "new" || editedMatch?.status === "Scheduled") && (
        <MatchForm
          event={event}
          round={round}
          match={editedMatch}
          tiebreakTeams={
            editedMatch && event.tiebreakMatchIds?.includes(editedMatch.id)
              ? editedMatch.teams
              : undefined
          }
          onSave={saveMatch}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
