import {
  Alert,
  Badge,
  Button,
  Group,
  Modal,
  Paper,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { useCallback, useState, type ReactNode } from "react";
import {
  analyzeMatch,
  confirmMatchAnalysis,
  getMatchAnalysis,
  type MatchAnalysisReview,
  type ReviewedQuestions,
} from "@/api/competitions/media";
import { MatchAwardForm } from "./MatchAwardForm";
import { QueryStatus } from "@/components/QueryStatus";
import { useQuery } from "@/hooks/useQuery";
import { useWrite } from "@/hooks/useWrite";

type Analysis = NonNullable<MatchAnalysisReview["analysis"]>;

export function TranscriptExchange({
  q,
  teams,
}: {
  q: ReviewedQuestions["questions"][number];
  teams: [string, string];
}) {
  const teamName = (side: "team1" | "team2" | "unclear") =>
    side === "unclear" ? "Team unclear" : teams[side === "team1" ? 0 : 1];
  return (
    <>
      {q.attempts.map((a, j) => (
        <Stack key={j} gap={2}>
          <Text fw={600} size="sm">
            Attempt {j + 1} · {teamName(a.team)} ·{" "}
            {a.ruling === "accepted"
              ? "Accepted"
              : a.ruling === "rejected"
                ? "Rejected"
                : "Ruling unclear"}
          </Text>
          <Text>{a.answer ? `“${a.answer}”` : "Answer unclear"}</Text>
          {a.judgeWords && <Text size="sm">Judge · “{a.judgeWords}”</Text>}
        </Stack>
      ))}
      {!q.attempts.length && <Text size="sm">No answer was identifiable.</Text>}
      <Text size="sm">
        Rebound ·{" "}
        {q.rebound === "offered"
          ? "Offered"
          : q.rebound === "not_offered"
            ? "Not offered"
            : "Unclear"}
      </Text>
      {q.judgeRuling && <Text size="sm">Final ruling · “{q.judgeRuling}”</Text>}
    </>
  );
}

function AnalysisPoints({
  analysis,
  official,
  awards,
}: {
  analysis: ReviewedQuestions;
  official: boolean;
  awards?: (string | null)[];
}) {
  const { teams, questions } = analysis;
  const uncertain = questions.filter((q) => q.award === "unclear").length;
  return (
    <Text fw={600}>
      {official ? "Confirmed points" : "Points identified in the transcript"} ·{" "}
      {teams
        .map(
          (team, i) =>
            team +
            " " +
            (awards
              ? awards.filter((teamName) => teamName === team).length
              : questions.filter((q) => q.award === (i === 0 ? "team1" : "team2"))
                  .length),
        )
        .join(" · ")}
      {uncertain > 0 && ` · ${uncertain} unclear ${uncertain === 1 ? "award" : "awards"}`}
    </Text>
  );
}

export function AnalysisQuestions({
  analysis,
  official = false,
}: {
  analysis: ReviewedQuestions;
  official?: boolean;
}) {
  const { teams, questions } = analysis;
  if (!questions.length)
    return <Text>No competition questions were identified in the transcript.</Text>;
  const teamName = (side: "team1" | "team2" | "unclear") =>
    side === "unclear" ? "Team unclear" : teams[side === "team1" ? 0 : 1];
  return (
    <>
      <AnalysisPoints analysis={analysis} official={official} />
      {questions.map((q, i) => {
        const seconds = Math.floor(q.startMs / 1000);
        return (
          <Paper key={i} component="article" withBorder p="md" radius="md">
            <Stack gap="xs">
              <Group justify="space-between">
                <Text size="sm" c="dimmed">
                  Question {i + 1} · Part {q.part} · {Math.floor(seconds / 60)}:
                  {String(seconds % 60).padStart(2, "0")}
                </Text>
                <Badge
                  variant="light"
                  color={q.award === "unclear" || q.award === "none" ? "gray" : "teal"}
                >
                  {q.award === "unclear"
                    ? "Award unclear"
                    : q.award === "none"
                      ? "No point awarded"
                      : `Point to ${teamName(q.award)}`}
                </Badge>
              </Group>
              <Title order={3} size="h4">
                {q.prompt ?? "Question wording unclear"}
              </Title>
              <Text size="sm" c="dimmed">
                {q.script
                  ? `${q.script.backup ? "Backup script question" : "Script question"} · ${q.script.text}`
                  : "No confident script match"}
              </Text>
              <TranscriptExchange q={q} teams={teams} />
            </Stack>
          </Paper>
        );
      })}
    </>
  );
}

export type RenderMatchHistory = (
  review: MatchAnalysisReview | undefined,
  refresh: () => Promise<void>,
) => ReactNode;

type Confirmation = { draft: Analysis; resultVersion: string };

function ConfirmResults({
  matchId,
  selection,
  close,
  refresh,
}: {
  matchId: string;
  selection: Confirmation;
  close: () => void;
  refresh: () => Promise<void>;
}) {
  const { draft, resultVersion } = selection;
  const { write, busy } = useWrite(refresh);
  return (
    <Modal
      opened
      centered
      title="Confirm official results"
      onClose={() => {
        if (!busy) close();
      }}
    >
      <MatchAwardForm
        draft={draft}
        busy={busy}
        save={async (awards) => {
          if (
            await write(() =>
              confirmMatchAnalysis(matchId, draft.revision, resultVersion, awards),
            )
          )
            close();
        }}
      >
        <Button variant="default" disabled={busy} onClick={close}>
          Cancel
        </Button>
      </MatchAwardForm>
    </Modal>
  );
}

export function MatchAnalysis({
  matchId,
  confirmedAwards,
  onConfirmed,
  renderHistory,
}: {
  renderHistory?: RenderMatchHistory;
  confirmedAwards?: (string | null)[];
  matchId: string;
  onConfirmed: () => Promise<void>;
}) {
  const query = useQuery(
    useCallback((signal: AbortSignal) => getMatchAnalysis(matchId, signal), [matchId]),
  );
  const { busy, write } = useWrite(query.refresh);
  const review = query.data;
  const [selection, setSelection] = useState<Confirmation | null>(null);
  const official = review?.official;
  const draft = review?.analysis;
  const alreadyConfirmed = Boolean(official && official.revision === draft?.revision);
  const canAnalyze = review?.hasScript && review.hasTranscript;
  async function refreshResults() {
    await Promise.all([query.refresh(), onConfirmed()]);
  }
  if (review && !canAnalyze && !draft && !official && !busy && !selection)
    return renderHistory?.(review, refreshResults) ?? null;
  return (
    <Stack gap="sm" p={renderHistory ? undefined : "md"}>
      {!review ? (
        <QueryStatus {...query} />
      ) : (
        <>
          {(draft || canAnalyze) && (
            <Group justify="space-between">
              {review.analysis && (
                <Text size="sm" c="dimmed">
                  AI review · {new Date(review.analysis.analyzedAt).toLocaleString()}
                </Text>
              )}
              {canAnalyze && (
                <Button
                  variant="light"
                  size="sm"
                  loading={busy}
                  onClick={() => void write(() => analyzeMatch(matchId))}
                >
                  {review.analysis ? "Analyze again" : "Analyze match"}
                </Button>
              )}
            </Group>
          )}
          {busy && (
            <Text size="sm" role="status">
              Comparing the transcript with the judge script…
            </Text>
          )}
          {official && (
            <Text size="sm" fw={600}>
              Official results confirmed ·{" "}
              {new Date(official.confirmedAt).toLocaleString()}
            </Text>
          )}
          {official && !alreadyConfirmed && !renderHistory && (
            <details>
              <summary>Confirmed question rulings</summary>
              <Stack gap="sm" mt="sm">
                <AnalysisQuestions analysis={official} official />
              </Stack>
            </details>
          )}
          {draft && (
            <>
              {draft.outdated && (
                <Alert color="yellow">
                  The match inputs have changed since this analysis.
                </Alert>
              )}
              {renderHistory ? (
                <AnalysisPoints
                  analysis={alreadyConfirmed && official ? official : draft}
                  official={alreadyConfirmed}
                  awards={alreadyConfirmed ? confirmedAwards : undefined}
                />
              ) : (
                <AnalysisQuestions
                  analysis={alreadyConfirmed && official ? official : draft}
                  official={alreadyConfirmed}
                />
              )}
              {!alreadyConfirmed && !draft.outdated && draft.questions.length > 0 && (
                <Group>
                  <Button
                    disabled={busy}
                    onClick={() =>
                      setSelection({ draft, resultVersion: review.resultVersion })
                    }
                  >
                    Confirm official results
                  </Button>
                </Group>
              )}
            </>
          )}
          {selection && (
            <ConfirmResults
              selection={selection}
              matchId={matchId}
              close={() => setSelection(null)}
              refresh={refreshResults}
            />
          )}
        </>
      )}
      {renderHistory?.(review, refreshResults)}
    </Stack>
  );
}
