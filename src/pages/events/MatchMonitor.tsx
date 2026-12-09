import {
  MatchAnalysis,
  type RenderMatchHistory,
} from "@/pages/competitions/MatchAnalysis";
import { supportsMatchRecordings } from "@/api/competitions/media";
import { judgeQuestion } from "@/api/events/matchups";
import type { ReactNode } from "react";
import { Badge, Button, Group, Paper, Stack, Text, Title } from "@mantine/core";
import { useSearchParams } from "wouter";
import { IconGavel } from "@tabler/icons-react";
import { AppBreadcrumbs } from "@/components/AppBreadcrumbs";
import { matchupQuestions } from "./eventDetails";
import type { HostedEvent, HostMatch, UpdateEvent } from "@/types/events";
import { EventStatus } from "./EventStatus";
import classes from "./events.module.css";

type Props = {
  event: Pick<HostedEvent, "id" | "name"> & { questions: { id: string; text: string }[] };
  match: HostMatch;
  refresh: () => Promise<void>;
} & (
  | { update: UpdateEvent; breadcrumbs?: never; media?: never; renderHistory?: never }
  | {
      update?: never;
      breadcrumbs: ReactNode;
      media: ReactNode;
      renderHistory: RenderMatchHistory;
    }
);

export function MatchMonitor({
  event,
  match,
  update,
  breadcrumbs,
  refresh,
  media,
  renderHistory,
}: Props) {
  const [params] = useSearchParams();
  const roundTab = params.get("tab") === "matchups" ? "?tab=matchups" : "";
  const ids = matchupQuestions(match);
  const awards = match.awards ?? [];
  const next = awards.length;
  const questions = ids.map(
    (id) =>
      event.questions.find((question) => question.id === id)?.text ??
      "Question unavailable",
  );
  const latest = awards.at(-1);
  const missingFinalScore = match.status === "Finished" && !awards.length;
  const canReview =
    (!update || match.status === "Finished") && supportsMatchRecordings(match.id);
  const progress =
    match.status === "Scheduled"
      ? "Awaiting start"
      : match.status === "Finished"
        ? "Official score"
        : `Question ${Math.min(next + 1, ids.length)} of ${ids.length}`;

  function recordDecision(winner: string | null) {
    if (!update) return;
    void update(() =>
      judgeQuestion(
        match.id,
        next + 1,
        winner === null ? null : match.teams.indexOf(winner),
      ),
    );
  }

  return (
    <Stack gap="lg" className={classes.page}>
      {breadcrumbs ?? (
        <AppBreadcrumbs
          section="Events"
          parents={[
            { label: event.name, href: `/events/${event.id}` },
            {
              label: `Round ${match.round ?? 1}`,
              href: `/events/${event.id}/rounds/${match.round ?? 1}${roundTab}`,
            },
          ]}
          current="Matchup monitor"
        />
      )}
      <header>
        <Title>
          {match.name ?? (breadcrumbs ? match.teams.join(" vs. ") : "Matchup monitor")}
        </Title>
        <Text c="dimmed">
          {[
            event.name,
            `Round ${match.round ?? 1}`,
            match.room,
            match.start && match.end && `${match.start}–${match.end}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      </header>
      {media}
      <section
        className={classes.scoreboard}
        aria-label="Matchup scoreboard"
        data-history={renderHistory ? true : undefined}
      >
        <div className={classes.scoreHeader} aria-live="polite">
          <Group justify="space-between">
            <EventStatus status={match.status} onDark />
            <Text size="sm" fw={600}>
              {progress}
            </Text>
          </Group>
          <div className={classes.scoreGrid}>
            {match.teams.map((team) => (
              <div key={team}>
                <Text fw={600}>{team}</Text>
                <strong>
                  {missingFinalScore
                    ? "—"
                    : awards.filter((winner) => winner === team).length}
                </strong>
              </div>
            ))}
          </div>
          {update && (
            <div className={classes.scoreCaption}>
              {next > 0
                ? `Latest decision · Q${next} · ${latest ? `Awarded to ${latest}` : "No award"}`
                : missingFinalScore
                  ? "No official decisions recorded"
                  : "No questions decided yet"}
            </div>
          )}
        </div>
        {canReview ? (
          <MatchAnalysis
            key={match.id}
            matchId={match.id}
            confirmedAwards={match.awards}
            onConfirmed={refresh}
            renderHistory={renderHistory}
          />
        ) : (
          renderHistory?.(undefined, refresh)
        )}
      </section>
      {update && match.status === "Live" && next < ids.length && (
        <Paper component="section" withBorder p="lg" radius="md">
          <Text c="teal.8" fw={700} size="sm">
            Current question · {next + 1} of {ids.length}
          </Text>
          {match.backupQuestionIds?.includes(ids[next]) && (
            <Badge variant="light" mt={4}>
              Backup Question
            </Badge>
          )}
          <Title order={2} size="h3" mt={4}>
            {questions[next]}
          </Title>
          <Text size="sm" c="dimmed" mt={4}>
            Awaiting the judge’s decision
          </Text>
          <details className={classes.judgePreview}>
            <summary>Judge controls</summary>
            <Text size="sm" mb="xs">
              Choose who receives the point for question {next + 1}.
            </Text>
            <Group gap="xs">
              {match.teams.map((team) => (
                <Button key={team} variant="light" onClick={() => recordDecision(team)}>
                  Award to {team}
                </Button>
              ))}
              <Button variant="default" onClick={() => recordDecision(null)}>
                No award
              </Button>
            </Group>
          </details>
        </Paper>
      )}
      {update && (
        <section aria-labelledby="decisions-heading">
          <Group gap="xs" mb="sm">
            <IconGavel size={20} />
            <Title order={2} size="h3" id="decisions-heading">
              Question decisions
            </Title>
          </Group>
          {next === 0 ? (
            <Text c="dimmed">The first judge decision will appear here.</Text>
          ) : (
            <ol className={classes.decisions} aria-label="Most recent decisions first">
              {awards
                .map((winner, index) => (
                  <li key={index}>
                    <span className={classes.questionNumber}>Q{index + 1}</span>
                    <div>
                      {match.backupQuestionIds?.includes(ids[index]) && (
                        <Badge variant="light" size="sm">
                          Backup Question
                        </Badge>
                      )}
                      <Text size="sm">{questions[index]}</Text>
                      <Text fw={650} size="sm" c={winner ? "teal.8" : "dimmed"}>
                        {winner ? `Awarded to ${winner}` : "No award"}
                      </Text>
                    </div>
                  </li>
                ))
                .reverse()}
            </ol>
          )}
        </section>
      )}
    </Stack>
  );
}
