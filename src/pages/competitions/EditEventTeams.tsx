import { useState, type FormEvent } from "react";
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
import { useWrite } from "@/hooks/useWrite";
import { editEventTeam } from "@/api/competitions/eventDetails";

export function EditEventTeams({
  eventId,
  teams,
  refresh,
  onRenamed,
}: {
  eventId: string;
  teams: string[];
  refresh: () => Promise<void>;
  onRenamed: (original: string, replacement: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState("rename");
  const [source, setSource] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [destination, setDestination] = useState<string | null>(null);
  const { busy, write } = useWrite(refresh);
  const combine = mode === "combine";
  const replacement = combine ? destination : name.trim();

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!source || !replacement || replacement === source) return;
    if (await write(() => editEventTeam(eventId, source, replacement, combine))) {
      onRenamed(source, replacement);
      setOpen(false);
    }
  }

  return (
    <>
      <Button
        size="xs"
        variant="default"
        disabled={!teams.length}
        onClick={() => {
          setMode("rename");
          setSource(null);
          setName("");
          setDestination(null);
          setOpen(true);
        }}
      >
        Edit teams
      </Button>
      <Modal
        opened={open}
        title="Edit event teams"
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        centered
      >
        <form onSubmit={save}>
          <Stack>
            <SegmentedControl
              aria-label="Team action"
              disabled={busy}
              value={mode}
              onChange={setMode}
              data={[
                { value: "rename", label: "Rename team" },
                { value: "combine", label: "Combine teams", disabled: teams.length < 2 },
              ]}
            />
            <Select
              searchable
              required
              label={combine ? "Team to combine" : "Team"}
              data={teams}
              value={source}
              disabled={busy}
              onChange={(team) => {
                setSource(team);
                setName(team ?? "");
                setDestination(null);
              }}
            />
            {combine ? (
              <>
                <Select
                  searchable
                  required
                  label="Team to keep"
                  disabled={busy || !source}
                  value={destination}
                  onChange={setDestination}
                  data={teams.filter((t) => t !== source)}
                />
                {source && destination && (
                  <Text size="sm">
                    {destination} will receive {source}’s matches and points in this
                    event.
                  </Text>
                )}
              </>
            ) : (
              <TextInput
                label="New team name"
                required
                disabled={busy || !source}
                value={name}
                onChange={(e) => setName(e.currentTarget.value)}
              />
            )}
            <Group justify="flex-end">
              <Button
                type="button"
                variant="default"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={!source || !replacement || replacement === source}
                loading={busy}
              >
                {combine ? "Combine teams" : "Save changes"}
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
    </>
  );
}
