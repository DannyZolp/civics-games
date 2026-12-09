import { useState, type FormEvent } from "react";
import { Button, Group, Modal, Select, Stack, TextInput } from "@mantine/core";
import { listPlannerItems } from "@/api/planner/items";
import {
  saveCompetitionRoundDetails,
  type RoundDetails,
} from "@/api/competitions/rounds";
import { useQuery } from "@/hooks/useQuery";
import { useWrite } from "@/hooks/useWrite";
import { QueryStatus } from "@/components/QueryStatus";
import { folderPath } from "../planner/folders";

export function EditRoundDialog({
  event,
  season,
  previous,
  refresh,
  close,
}: {
  event: string;
  season: string;
  previous: RoundDetails;
  refresh: () => Promise<void>;
  close: () => void;
}) {
  const { write, busy } = useWrite(refresh);
  const scripts = useQuery(listPlannerItems);
  const defaultName = `Round ${previous.round}`;
  const [name, setName] = useState(previous.name ?? defaultName);
  const [planId, setPlanId] = useState(previous.planId);
  const items = scripts.data ?? [];
  const options = items
    .filter((item) => item.kind === "plan")
    .map((item) => ({
      value: item.id,
      label: [
        ...folderPath(items, item.parentId).map((folder) => folder.name),
        item.name,
      ].join(" / "),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
  if (previous.planId && !options.some((option) => option.value === previous.planId)) {
    options.push({ value: previous.planId, label: "Previously assigned script" });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const label =
      previous.name === null && name.trim() === defaultName ? null : name.trim() || null;
    if (
      await write(() =>
        saveCompetitionRoundDetails(event, season, previous, label, planId),
      )
    )
      close();
  }

  return (
    <Modal
      opened
      centered
      title="Edit round"
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form onSubmit={save}>
        <Stack>
          <TextInput
            label="Round name"
            placeholder={defaultName}
            value={name}
            disabled={busy}
            onChange={(e) => setName(e.currentTarget.value)}
          />
          {scripts.data ? (
            <Select
              label="Round judge script"
              placeholder="Choose a script"
              searchable
              clearable
              data={options}
              value={planId}
              onChange={setPlanId}
              disabled={busy}
              nothingFoundMessage="No round scripts found"
            />
          ) : (
            <QueryStatus {...scripts} />
          )}
          <Group justify="flex-end">
            <Button type="button" variant="default" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Save changes
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
