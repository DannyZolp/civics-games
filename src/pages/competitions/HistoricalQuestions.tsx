import {
  ActionIcon,
  Badge,
  Button,
  Group,
  Menu,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { useState } from "react";
import { IconMenu2, IconPlayerPlay } from "@tabler/icons-react";
import type { MatchAnalysisReview, ReviewedQuestions } from "@/api/competitions/media";
import type { HostedEvent, HostMatch } from "@/types/events";
import { historicalAward, matchupQuestions } from "../events/eventDetails";
import { TranscriptExchange } from "./MatchAnalysis";
import { saveHistoricalRuling } from "@/api/competitions/results";
import { EditRulingDialog, type RulingOccurrence } from "./EditRulingDialog";
import classes from "./competitions.module.css";

type ReviewedExchange = {
  source: { revision: string; index: number };
  question: ReviewedQuestions["questions"][number];
  teams: [string, string];
  confirmed: boolean;
};

type QuestionRow = {
  text: string;
  backup: boolean;
  scriptNumber?: number;
  scriptId?: string;
  matchPositions: number[];
  exchanges: ReviewedExchange[];
};

function historicalQuestions(
  event: HostedEvent,
  match: HostMatch,
  review?: MatchAnalysisReview,
) {
  const plan = event.roundPlans?.[match.round ?? 1];
  const byId = new Map(event.questions.map((q) => [q.id, q]));
  const rows: QuestionRow[] = [];
  const byScriptId = new Map<string, QuestionRow>();
  function add(text: string, backup = false, scriptNumber?: number) {
    const row: QuestionRow = {
      text,
      backup,
      scriptNumber,
      matchPositions: [],
      exchanges: [],
    };
    rows.push(row);
    return row;
  }
  for (const [index, id] of (plan?.questionIds ?? []).entries()) {
    const question = byId.get(id);
    const row = add(
      question?.text ?? "Question unavailable",
      plan?.backupQuestionIds?.includes(id),
      index + 1,
    );
    row.scriptId = id;
    byScriptId.set(id, row);
    if (question?.sourceId) byScriptId.set(question.sourceId, row);
  }

  function uniqueText(text?: string | null, offScriptOnly = false) {
    if (!text) return undefined;
    const matches = rows.filter(
      (r) => r.text === text && (!offScriptOnly || !r.scriptNumber),
    );
    return matches.length === 1 ? matches[0] : undefined;
  }

  const ids = matchupQuestions(match);
  const records = match.review?.questions ?? [];
  const byMatchPosition: QuestionRow[] = [];
  const sourceRows = new Map<string, QuestionRow>();
  const count = Math.max(ids.length, records.length, match.awards?.length ?? 0);
  for (let i = 0; i < count; i++) {
    const id = ids[i];
    const record = records[i];
    const bankQuestion = byId.get(id);
    const confirmed = review?.official?.questions[i];
    const source = match.rulingSources?.[id];
    const linked =
      source &&
      [review?.analysis, review?.official].find((a) => a?.revision === source.revision)
        ?.questions[source.index];
    // Confirmation gives repeated questions their own event-local IDs. The
    // confirmed transcript retains the script ID and the wording of that occurrence.
    const repeatedScriptId =
      confirmed?.script &&
      !bankQuestion?.sourceId &&
      (record?.text ?? bankQuestion?.text) === (confirmed.prompt ?? confirmed.script.text)
        ? confirmed.script.id
        : undefined;
    if (!id && !record && i >= (match.awards?.length ?? 0)) continue;
    const row =
      byScriptId.get(id) ??
      (bankQuestion?.sourceId ? byScriptId.get(bankQuestion.sourceId) : undefined) ??
      (linked?.script ? byScriptId.get(linked.script.id) : undefined) ??
      (repeatedScriptId ? byScriptId.get(repeatedScriptId) : undefined) ??
      (!id ? uniqueText(record?.text) : undefined) ??
      add(
        record?.text ?? bankQuestion?.text ?? "Question unavailable",
        match.backupQuestionIds?.includes(id),
      );
    if (source) sourceRows.set(`${source.revision}:${source.index}`, row);
    row.matchPositions.push(i);
    byMatchPosition[i] = row;
  }

  function addReview(analysis: ReviewedQuestions, confirmed: boolean) {
    for (const [i, q] of analysis.questions.entries()) {
      // A confirmation writes off-script and repeated questions into the match in
      // transcript order. An unconfirmed analysis can skip or reorder script items.
      const position = byMatchPosition[i];
      const row =
        sourceRows.get(`${analysis.revision}:${i}`) ??
        (q.script?.id ? byScriptId.get(q.script.id) : undefined) ??
        (confirmed && position?.text === q.prompt ? position : undefined) ??
        (!q.script?.id ? uniqueText(q.script?.text ?? q.prompt, !q.script) : undefined) ??
        add(q.script?.text ?? q.prompt ?? "Question wording unclear", q.script?.backup);
      row.exchanges.push({
        question: q,
        teams: analysis.teams,
        confirmed,
        source: { revision: analysis.revision, index: i },
      });
    }
  }
  if (review?.official) addReview(review.official, true);
  if (review?.analysis && review.analysis.revision !== review.official?.revision)
    addReview(review.analysis, false);
  return rows;
}

type EditableOccurrence = RulingOccurrence & {
  questionId: string | null;
  position?: number;
  source?: ReviewedExchange["source"];
};

function rulingOccurrences(row: QuestionRow, match: HostMatch): EditableOccurrence[] {
  const ids = matchupQuestions(match);
  const choices = row.matchPositions.map<EditableOccurrence>((position) => {
    const questionId = ids[position] ?? null;
    const award = historicalAward(match, position);
    return {
      questionId,
      position,
      label: `Match question ${position + 1}`,
      current:
        award === match.teams[0]
          ? "team1"
          : award === match.teams[1]
            ? "team2"
            : award === null
              ? "none"
              : "",
      overruled:
        questionId !== null &&
        (match.overruledQuestionIds?.includes(questionId) ?? false),
    };
  });
  const draft = row.exchanges.filter((exchange) => !exchange.confirmed);
  const exchanges = draft.length ? draft : row.exchanges;
  // Unconfirmed repeats can appear before they have individual match positions.
  const assigned = new Set(
    row.matchPositions.flatMap((i) => {
      const source = match.rulingSources?.[ids[i]];
      return source ? [`${source.revision}:${source.index}`] : [];
    }),
  );
  let remainingPositions = row.matchPositions.length - assigned.size;
  for (const { question, source } of exchanges) {
    if (assigned.has(`${source.revision}:${source.index}`)) continue;
    if (remainingPositions > 0) {
      remainingPositions--;
      continue;
    }
    const sec = Math.floor(question.startMs / 1000);
    choices.push({
      questionId: row.scriptId ?? null,
      source,
      label: `Transcript part ${question.part} · ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`,
      current: "",
      overruled: false,
    });
  }
  if (choices.length) return choices;
  return row.scriptId
    ? [{ questionId: row.scriptId, label: row.text, current: "", overruled: false }]
    : [];
}

export function HistoricalQuestions({
  event,
  match,
  review,
  refresh,
  play,
}: {
  event: HostedEvent;
  match: HostMatch;
  review?: MatchAnalysisReview;
  refresh: () => Promise<void>;
  play?: { disabled: boolean; at: (seconds: number) => void };
}) {
  const [selection, setSelection] = useState<{
    text: string;
    match: HostMatch;
    choices: EditableOccurrence[];
  }>();
  const rows = historicalQuestions(event, match, review);
  if (!rows.length) return null;
  return (
    <Stack component="section" aria-label="Judge script questions" gap="xl">
      {rows.map((row, index) => {
        const choices = rulingOccurrences(row, match);
        return (
          <Stack component="article" key={index} gap="xs" className={classes.questionRow}>
            <Group justify="space-between" wrap="nowrap">
              <Group gap="xs">
                <Text size="sm" c="dimmed">
                  {row.scriptNumber ? `Question ${row.scriptNumber}` : "Match question"}
                </Text>
                {row.backup && <Badge variant="light">Backup script question</Badge>}
              </Group>
              {choices.length > 0 && (
                <Menu position="bottom-end">
                  <Menu.Target>
                    <ActionIcon
                      variant="subtle"
                      size="md"
                      color="gray"
                      className={classes.rulingMenu}
                      aria-label={`Actions for ${row.text}`}
                    >
                      <IconMenu2 size={18} aria-hidden="true" />
                    </ActionIcon>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item
                      onClick={() => setSelection({ text: row.text, match, choices })}
                    >
                      Edit ruling
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              )}
            </Group>
            <Title order={2} size="h4">
              {row.text}
            </Title>
            {!row.matchPositions.length && !row.exchanges.length && (
              <Text size="sm" c="dimmed">
                No recorded use
              </Text>
            )}
            {row.matchPositions.map((i) => {
              const record = match.review?.questions[i];
              const award = historicalAward(match, i);
              const start = record?.start;
              return (
                <Stack key={i} gap={4}>
                  <Group gap="xs">
                    <Text fw={600} size="sm">
                      {award === undefined
                        ? record?.attempts.length
                          ? "No point decision recorded"
                          : "No ruling recorded"
                        : award === null
                          ? "No point awarded"
                          : `Correct · ${award}`}
                    </Text>
                    {choices.find((choice) => choice.position === i)?.overruled && (
                      <Badge color="yellow" variant="light">
                        Overruled
                      </Badge>
                    )}
                  </Group>
                  {record?.text && record.text !== row.text && (
                    <Text>Judge · “{record.text}”</Text>
                  )}
                  {record?.attempts.map((attempt, j) => (
                    <Stack gap={0} key={j}>
                      <Text size="sm" fw={600}>
                        {attempt.speaker} · {match.teams[attempt.team]} ·{" "}
                        {attempt.correct ? "Correct" : "Incorrect"}
                      </Text>
                      <Text>“{attempt.text}”</Text>
                    </Stack>
                  ))}
                  {play && start != null && (
                    <Group>
                      <Button
                        variant="light"
                        size="compact-sm"
                        leftSection={<IconPlayerPlay size={14} aria-hidden="true" />}
                        disabled={play.disabled}
                        onClick={() => play.at(start)}
                      >
                        Play at {Math.floor(start / 60)}:
                        {String(Math.floor(start % 60)).padStart(2, "0")}
                      </Button>
                    </Group>
                  )}
                </Stack>
              );
            })}
            {row.exchanges.map(({ question, teams, confirmed }, i) => {
              const side =
                question.award === "team1"
                  ? teams[0]
                  : question.award === "team2"
                    ? teams[1]
                    : undefined;
              const seconds = Math.floor(question.startMs / 1000);
              return (
                <Stack key={i} gap={4}>
                  <Group gap="xs">
                    <Text size="sm" fw={600}>
                      {confirmed
                        ? "Confirmed transcript review"
                        : "Unconfirmed transcript review"}
                    </Text>
                    <Text size="sm" c="dimmed">
                      Part {question.part} · {Math.floor(seconds / 60)}:
                      {String(seconds % 60).padStart(2, "0")}
                    </Text>
                  </Group>
                  {question.prompt && question.prompt !== row.text && (
                    <Text>Judge · “{question.prompt}”</Text>
                  )}
                  <Text size="sm">
                    {side
                      ? `Point to ${side}`
                      : question.award === "none"
                        ? "No point awarded"
                        : "Award unclear"}
                  </Text>
                  <TranscriptExchange q={question} teams={teams} />
                </Stack>
              );
            })}
          </Stack>
        );
      })}
      {selection && (
        <EditRulingDialog
          text={selection.text}
          teams={selection.match.teams}
          occurrences={selection.choices}
          close={() => setSelection(undefined)}
          save={async (index, award, overruled) => {
            const choice = selection.choices[index];
            try {
              await saveHistoricalRuling(
                event.id,
                selection.match,
                choice.questionId,
                award,
                overruled,
                choice.position,
                choice.source,
              );
            } finally {
              await refresh();
            }
          }}
        />
      )}
    </Stack>
  );
}
