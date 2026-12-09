import { useState } from "react";
import {
  Button,
  Group,
  Modal,
  TagsInput,
  NumberInput,
  SimpleGrid,
  Stack,
  TextInput,
} from "@mantine/core";
import { listTeams } from "@/api/events/roster";
import { createEvent } from "@/api/events/events";
import { useQuery } from "@/hooks/useQuery";
import { useWrite } from "@/hooks/useWrite";
import { QueryStatus } from "@/components/QueryStatus";

export function CreateEvent({
  onClose,
  refresh,
}: {
  onClose: () => void;
  refresh: () => Promise<void>;
}) {
  const { write, busy } = useWrite(refresh);
  const query = useQuery(listTeams);
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [venue, setVenue] = useState("");
  const [rounds, setRounds] = useState<string | number>(3);
  const [teams, setTeams] = useState<string[]>([]);
  if (!query.data)
    return (
      <Modal opened centered onClose={onClose} title="Create event">
        <QueryStatus {...query} />
      </Modal>
    );
  const validRounds =
    typeof rounds === "number" &&
    Number.isInteger(rounds) &&
    rounds >= 1 &&
    rounds <= 100;
  return (
    <Modal
      opened
      centered
      onClose={() => {
        if (!busy) onClose();
      }}
      title="Create event"
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim() || !date || !validRounds) return;
          const id = crypto.randomUUID();
          if (await write(() => createEvent({ id, name, date, venue, rounds, teams }))) {
            onClose();
          }
        }}
      >
        <Stack>
          <TextInput
            data-autofocus
            label="Event name"
            placeholder="e.g. Spring Regional"
            required
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
          />
          <SimpleGrid cols={{ base: 1, xs: 2 }}>
            <TextInput
              label="Event date"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.currentTarget.value)}
            />
            <NumberInput
              label="Number of rounds"
              min={1}
              max={100}
              allowDecimal={false}
              required
              value={rounds}
              onChange={setRounds}
            />
          </SimpleGrid>
          <TextInput
            label="Venue"
            value={venue}
            onChange={(e) => setVenue(e.currentTarget.value)}
          />
          <TagsInput
            label="Assigned teams"
            placeholder="Select or enter a team"
            data={query.data.map((team) => team.name)}
            value={teams}
            onChange={setTeams}
          />
          <Group justify="flex-end">
            <Button variant="default" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              loading={busy}
              disabled={!name.trim() || !date || !validRounds}
            >
              Create event
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
