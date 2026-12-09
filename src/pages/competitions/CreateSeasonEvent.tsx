import { useRef, useState, type FormEvent } from "react";
import { useWrite } from "@/hooks/useWrite";
import { createSeasonEvent } from "@/api/competitions/seasons";
import { Button, Group, Modal, Stack, TextInput } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";

export function CreateSeasonEvent({
  season,
  onCreated,
}: {
  season: string;
  onCreated: () => Promise<void>;
}) {
  const { busy, write } = useWrite();
  const [date, setDate] = useState("");
  const lastSubmission = useRef<{ key: string; id: string } | null>(null);
  const [opened, setOpened] = useState(false);
  const [title, setTitle] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim() || !date) return;
    await write(async () => {
      const key = JSON.stringify([season, title.trim(), date]);
      if (lastSubmission.current?.key !== key)
        lastSubmission.current = { key, id: crypto.randomUUID() };
      await createSeasonEvent(lastSubmission.current.id, season, title, date);
      lastSubmission.current = null;
      setOpened(false);
      setTitle("");
      setDate("");
      await onCreated();
    });
  }

  function close() {
    if (busy) return;
    setOpened(false);
  }

  return (
    <>
      <Button
        leftSection={<IconPlus size={16} aria-hidden="true" />}
        onClick={() => setOpened(true)}
      >
        Create event
      </Button>
      <Modal opened={opened} onClose={close} title="Create event" centered>
        <form onSubmit={submit}>
          <Stack>
            <TextInput
              required
              disabled={busy}
              label="Event title"
              placeholder="e.g. Spring Regional"
              value={title}
              onChange={(event) => setTitle(event.currentTarget.value)}
            />
            <TextInput
              required
              disabled={busy}
              type="date"
              label="Event date"
              value={date}
              onChange={(event) => setDate(event.currentTarget.value)}
            />
            <Group justify="flex-end">
              <Button type="button" variant="default" disabled={busy} onClick={close}>
                Cancel
              </Button>
              <Button type="submit" loading={busy} disabled={!title.trim() || !date}>
                Create event
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
    </>
  );
}
