import { useState, type FormEvent } from "react";
import { Button, Group, Modal, Select, Stack, Text, TextInput } from "@mantine/core";
import { saveCompetitionMatch } from "@/api/competitions/matches";
import { useWrite } from "@/hooks/useWrite";
import type { HostMatch } from "@/types/events";

export type MatchAction = {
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
  const label = selection.match.name ?? `Match ${selection.position}`;
  return (
    <Modal
      opened
      onClose={() => {
        if (!busy) close();
      }}
      centered
      title={deleting ? "Delete match" : "Edit match"}
    >
      {deleting ? (
        <Stack>
          <Text>
            Delete {label} ({selection.match.teams.join(" vs. ")}) from{" "}
            {selection.roundName}? This removes the match and its recorded results.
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
  const { match } = selection;
  const [name, setName] = useState(match.name ?? "");
  const [first, setFirst] = useState(match.teams[0]);
  const [second, setSecond] = useState(match.teams[1]);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (first === second || !first || !second) return;
    if (
      await write(() =>
        saveCompetitionMatch(event, season, match, selection.planId, {
          name: name.trim(),
          teams: [first, second],
        }),
      )
    )
      close();
  }

  return (
    <form onSubmit={save}>
      <Stack>
        <TextInput
          label="Match name"
          placeholder={`Match ${selection.position}`}
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          disabled={busy}
        />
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
          error={first === second && "Choose two different participants."}
        />
        <Group justify="flex-end">
          <Button variant="default" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} disabled={first === second}>
            Save changes
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
