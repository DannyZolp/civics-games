import { useState } from "react";
import {
  Alert,
  Button,
  Group,
  Modal,
  MultiSelect,
  Select,
  SimpleGrid,
  Stack,
  TextInput,
} from "@mantine/core";
import { roundRoster, matchupQuestions, schedulingError } from "./eventDetails";
import type { HostedEvent, HostMatch } from "@/types/events";

type Props = {
  event: HostedEvent;
  match?: HostMatch;
  tiebreakTeams?: [string, string];
  round: number;
  onSave: (match: HostMatch, previous?: HostMatch) => void;
  onClose: () => void;
};

export function MatchForm({
  event,
  match,
  round,
  onSave,
  onClose,
  tiebreakTeams,
}: Props) {
  const [original] = useState(match);
  const defaultQuestions = tiebreakTeams
    ? []
    : (event.roundPlans?.[round]?.questionIds ?? []);
  const [draft, setDraft] = useState<HostMatch>(
    () =>
      match ?? {
        id: crypto.randomUUID(),
        teams: tiebreakTeams ?? ["", ""],
        room: event.rooms.length === 1 ? event.rooms[0] : "",
        round,
        questionIds: defaultQuestions,
        questionId: defaultQuestions[0] ?? "",
        start: "",
        end: "",
        status: "Scheduled",
      },
  );
  const roundPlan = event.roundPlans?.[draft.round ?? 1];
  const originalQuestions =
    original && (original.round ?? 1) === (draft.round ?? 1)
      ? matchupQuestions(original)
      : [];
  const allowedQuestions = new Set([
    ...(roundPlan?.questionIds ?? []),
    ...originalQuestions,
  ]);
  const questions = event.questions.filter(
    (q) => tiebreakTeams || allowedQuestions.has(q.id),
  );
  function isBackup(id: string) {
    if (
      original &&
      (original.round ?? 1) === (draft.round ?? 1) &&
      matchupQuestions(original).includes(id)
    )
      return original.backupQuestionIds?.includes(id);
    return roundPlan?.backupQuestionIds?.includes(id);
  }
  const teams = tiebreakTeams ?? roundRoster(event, draft.round ?? 1);
  const fixedPair = Boolean(
    tiebreakTeams || (original && event.roundGenerated?.[original.round ?? 1]),
  );
  const complete = Boolean(
    draft.teams.every(Boolean) &&
    draft.room &&
    draft.questionId &&
    draft.start &&
    draft.end,
  );
  const error = complete && schedulingError(event, draft, teams);

  return (
    <Modal
      opened
      centered
      title={
        tiebreakTeams
          ? match
            ? "Edit tiebreaker"
            : "Schedule tiebreaker"
          : match
            ? "Edit matchup"
            : "Schedule matchup"
      }
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (complete && !error) onSave(draft, original);
        }}
      >
        <Stack>
          <Select
            label="Round"
            disabled={fixedPair}
            required
            allowDeselect={false}
            data={Array.from({ length: event.roundCount ?? 1 }, (_, i) => ({
              value: String(i + 1),
              label: `Round ${i + 1}`,
              disabled: Boolean(event.roundGenerated?.[i + 1]),
            }))}
            value={String(draft.round ?? 1)}
            onChange={(value) => {
              if (!value) return;
              const next = Number(value);
              const questionIds =
                original && (original.round ?? 1) === next
                  ? matchupQuestions(original)
                  : (event.roundPlans?.[next]?.questionIds ?? []);
              const eligible = roundRoster(event, next);
              const [first, second] = draft.teams;
              setDraft({
                ...draft,
                round: next,
                teams: [
                  eligible.includes(first) ? first : "",
                  eligible.includes(second) ? second : "",
                ],
                questionIds,
                questionId: questionIds[0] ?? "",
              });
            }}
          />
          <SimpleGrid cols={{ base: 1, xs: 2 }}>
            {([0, 1] as const).map((index) => (
              <Select
                key={index}
                label={`Team ${index + 1}`}
                disabled={fixedPair}
                required
                searchable
                placeholder="Choose a checked-in team"
                nothingFoundMessage="No matching checked-in teams"
                data={teams.filter((team) => team !== draft.teams[1 - index])}
                value={teams.includes(draft.teams[index]) ? draft.teams[index] : null}
                onChange={(team) => {
                  const next: [string, string] = [...draft.teams];
                  next[index] = team ?? "";
                  setDraft({ ...draft, teams: next });
                }}
              />
            ))}
          </SimpleGrid>
          <Select
            label="Room"
            required
            data={event.rooms}
            value={draft.room || null}
            onChange={(room) => setDraft({ ...draft, room: room ?? "" })}
          />
          <SimpleGrid cols={2}>
            <TextInput
              label="Start time"
              type="time"
              required
              value={draft.start}
              onChange={(e) => setDraft({ ...draft, start: e.currentTarget.value })}
            />
            <TextInput
              label="End time"
              type="time"
              required
              value={draft.end}
              onChange={(e) => setDraft({ ...draft, end: e.currentTarget.value })}
            />
          </SimpleGrid>
          <MultiSelect
            label="Questions"
            required
            searchable
            placeholder="Choose questions in play order"
            description={
              !questions.length
                ? "Choose a judge script with questions for this round."
                : undefined
            }
            data={questions.map((q) => ({
              value: q.id,
              label: isBackup(q.id) ? `${q.text} (Backup Question)` : q.text,
            }))}
            value={matchupQuestions(draft)}
            onChange={(questionIds) =>
              setDraft({ ...draft, questionIds, questionId: questionIds[0] ?? "" })
            }
          />
          {error && <Alert color="red">{error}</Alert>}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!complete || Boolean(error)}>
              {tiebreakTeams ? "Save tiebreaker" : "Save matchup"}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
