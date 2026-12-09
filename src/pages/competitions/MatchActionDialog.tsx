import { useState, type FormEvent } from "react";
import {
  Autocomplete,
  Button,
  Group,
  Modal,
  Select,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { createCompetitionMatch, saveCompetitionMatch } from "@/api/competitions/matches";
import { useWrite } from "@/hooks/useWrite";
import { listTeams } from "@/api/events/roster";
import { useQuery } from "@/hooks/useQuery";
import type { HostMatch } from "@/types/events";

export type MatchAction =
  | {
      action: "create";
      id: string;
      round: number;
      expectedCount: number;
      firstTeam: string | null;
      roundName: string;
      position: number;
    }
  | {
      action: "edit" | "delete";
      match: HostMatch;
      roundName: string;
      position: number;
      planId: string | null;
    };

type Props = {
  selection: MatchAction;
  event: string;
  season: string;
  teams: string[];
  refresh: () => Promise<void>;
  close: () => void;
};

export function MatchActionDialog(props: Props) {
  const { selection, event, season, close, refresh } = props;
  const { write, busy } = useWrite(refresh);
  const deleting = selection.action === "delete";
  const creating = selection.action === "create";
  return (
    <Modal
      opened
      onClose={() => {
        if (!busy) close();
      }}
      centered
      title={
        deleting
          ? "Delete match"
          : creating
            ? `Add matchup to ${selection.roundName}`
            : "Edit match"
      }
    >
      {deleting ? (
        <Stack>
          <Text>
            Delete {selection.match.name ?? `Match ${selection.position}`} (
            {selection.match.teams.join(" vs. ")}) from {selection.roundName}? This
            removes the match and its recorded results.
          </Text>
          <Group justify="flex-end">
            <Button variant="default" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button
              color="red"
              loading={busy}
              onClick={async () => {
                if (
                  await write(() =>
                    saveCompetitionMatch(
                      event,
                      season,
                      selection.match,
                      selection.planId,
                      null,
                    ),
                  )
                )
                  close();
              }}
            >
              Delete match
            </Button>
          </Group>
        </Stack>
      ) : (
        <MatchEditForm {...props} busy={busy} write={write} />
      )}
    </Modal>
  );
}

function MatchEditForm({
  selection,
  teams,
  event,
  season,
  close,
  busy,
  write,
}: Props & ReturnType<typeof useWrite>) {
  const creating = selection.action === "create";
  const match = creating ? undefined : selection.match;
  const [name, setName] = useState(match?.name ?? "");
  const [first, setFirst] = useState(
    creating ? (selection.firstTeam ?? "") : selection.match.teams[0],
  );
  const [second, setSecond] = useState(match?.teams[1] ?? "");
  const duplicate =
    first.trim().length > 0 && first.trim().toLowerCase() === second.trim().toLowerCase();
  const valid = first.trim() && second.trim() && !duplicate;
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!valid) return;
    const changes = {
      name: name.trim(),
      teams: [first.trim(), second.trim()] as [string, string],
    };
    if (
      await write(() =>
        creating
          ? createCompetitionMatch(
              event,
              season,
              selection.round,
              selection.expectedCount,
              selection.id,
              changes,
            )
          : saveCompetitionMatch(
              event,
              season,
              selection.match,
              selection.planId,
              changes,
            ),
      )
    )
      close();
  }

  return (
    <form onSubmit={save}>
      <Stack>
        <TextInput
          label="Match name"
          data-autofocus
          placeholder={`Match ${selection.position}`}
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          disabled={busy}
        />
        {creating ? (
          <NewMatchTeams
            teams={teams}
            first={first}
            second={second}
            setFirst={setFirst}
            setSecond={setSecond}
            busy={busy}
            duplicate={duplicate}
          />
        ) : (
          <>
            <Select
              label="First school"
              required
              searchable
              allowDeselect={false}
              data={teams}
              value={first}
              onChange={(value) => {
                if (value) setFirst(value);
              }}
              disabled={busy}
            />
            <Select
              label="Second school"
              required
              searchable
              allowDeselect={false}
              data={teams}
              value={second}
              onChange={(value) => {
                if (value) setSecond(value);
              }}
              disabled={busy}
              error={duplicate && "Choose two different participants."}
            />
          </>
        )}
        <Group justify="flex-end">
          <Button variant="default" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} disabled={!valid}>
            {creating ? "Add matchup" : "Save changes"}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function NewMatchTeams({
  teams,
  first,
  second,
  setFirst,
  setSecond,
  busy,
  duplicate,
}: {
  teams: string[];
  first: string;
  second: string;
  setFirst: (name: string) => void;
  setSecond: (name: string) => void;
  busy: boolean;
  duplicate: boolean;
}) {
  const directory = useQuery(listTeams);
  const options = [
    ...new Set([...teams, ...(directory.data ?? []).map((team) => team.name)]),
  ];
  return (
    <>
      <Autocomplete
        label="First school"
        placeholder="Select or enter a team"
        required
        data={options}
        disabled={busy}
        value={first}
        onChange={setFirst}
      />
      <Autocomplete
        label="Second school"
        placeholder="Select or enter a team"
        required
        data={options}
        disabled={busy}
        value={second}
        onChange={setSecond}
        error={duplicate && "Choose two different participants."}
      />
    </>
  );
}
