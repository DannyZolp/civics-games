import { useState } from "react";
import {
  Button,
  Group,
  Modal,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { addSchoolTeam, saveSchool, teamChoices, type School } from "@/api/schools";
import { QueryStatus } from "@/components/QueryStatus";
import { useQuery } from "@/hooks/useQuery";
import { useWrite } from "@/hooks/useWrite";

export function SchoolForm({
  school,
  close,
  saved,
}: {
  school?: School;
  close: () => void;
  saved: (id: string) => void | Promise<void>;
}) {
  const [name, setName] = useState(school?.name ?? "");
  const { busy, write } = useWrite();
  const title = school ? "Rename school" : "Create school";
  return (
    <Modal
      opened
      centered
      title={title}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (name.trim())
            await write(async () => {
              const id = await saveSchool(name, school);
              await saved(id);
            });
        }}
      >
        <Stack>
          <TextInput
            label="School name"
            required
            data-autofocus
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
          />
          <Group justify="flex-end">
            <Button variant="default" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" loading={busy} disabled={!name.trim()}>
              {school ? "Save" : title}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

export function TeamForm({
  school,
  close,
  refresh,
}: {
  school: School;
  close: () => void;
  refresh: () => Promise<void>;
}) {
  const choices = useQuery(teamChoices);
  const { busy, write } = useWrite(refresh);
  const [mode, setMode] = useState("new");
  const [team, setTeam] = useState<string | null>(null);
  const [placement, setPlacement] = useState<string | null>(null);
  const data = choices.data;
  const teamOptions = (data?.teams ?? [])
    .filter((t) => !t.school_id || t.school_id === school.id)
    .map((t) => ({ value: t.id, label: t.name }));
  const groups = data
    ? [
        {
          group: "Past seasons",
          items: data.seasons.map((s) => ({ value: "season:" + s.id, label: s.name })),
        },
        {
          group: "Events",
          items: data.events.map((e) => ({
            value: "event:" + e.id,
            label: e.name + " · " + e.date,
          })),
        },
      ].filter((group) => group.items.length)
    : [];
  return (
    <Modal
      opened
      centered
      title="Add team"
      onClose={() => {
        if (!busy) close();
      }}
    >
      {!data ? (
        <QueryStatus {...choices} />
      ) : (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (mode === "existing" && !team) return;
            const [kind, id] = placement?.split(":") ?? [];
            if (
              await write(() =>
                addSchoolTeam(
                  school.id,
                  mode === "existing" ? team : null,
                  kind === "event" ? id : null,
                  kind === "season" ? id : null,
                ),
              )
            )
              close();
          }}
        >
          <Stack>
            <SegmentedControl
              aria-label="Team source"
              value={mode}
              onChange={setMode}
              data={[
                { value: "new", label: "New team" },
                { value: "existing", label: "Existing team" },
              ]}
            />
            {mode === "existing" ? (
              <Select
                label="Team"
                required
                searchable
                value={team}
                onChange={setTeam}
                placeholder="Select a team"
                data={teamOptions}
                nothingFoundMessage="No available teams"
              />
            ) : (
              <Text size="sm" c="dimmed">
                New teams use {school.name} followed by a team number.
              </Text>
            )}
            <Select
              label="Season or event"
              description="Optional"
              clearable
              searchable
              data={groups}
              placeholder="No season or event"
              nothingFoundMessage="No matching seasons or events"
              value={placement}
              onChange={setPlacement}
            />
            <Group justify="flex-end">
              <Button variant="default" disabled={busy} onClick={close}>
                Cancel
              </Button>
              <Button
                type="submit"
                loading={busy}
                disabled={mode === "existing" && !team}
              >
                Add team
              </Button>
            </Group>
          </Stack>
        </form>
      )}
    </Modal>
  );
}
