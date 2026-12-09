import { useState, type FormEvent } from "react";
import { Button, Group, Stack, TextInput } from "@mantine/core";
import type { EventDetails } from "@/types/events";

type Props = {
  event: EventDetails;
  busy: boolean;
  onSave: (previous: EventDetails, details: EventDetails) => Promise<boolean>;
};

export function EventDetailsForm({ event, busy, onSave }: Props) {
  const [draft, setDraft] = useState<{
    original: EventDetails;
    values: EventDetails;
  } | null>(null);
  const current = { name: event.name, date: event.date, venue: event.venue || "" };
  const values = draft?.values ?? current;

  function edit(field: keyof EventDetails, value: string) {
    setDraft({
      original: draft?.original ?? current,
      values: { ...values, [field]: value },
    });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (
      draft &&
      !busy &&
      values.name.trim() &&
      values.date &&
      (await onSave(draft.original, values))
    )
      setDraft(null);
  }

  return (
    <form onSubmit={save}>
      <Stack>
        <TextInput
          label="Event name"
          required
          disabled={busy}
          value={values.name}
          onChange={(e) => edit("name", e.currentTarget.value)}
        />
        <TextInput
          label="Event date"
          type="date"
          required
          disabled={busy}
          value={values.date}
          onChange={(e) => edit("date", e.currentTarget.value)}
        />
        <TextInput
          label="Venue"
          disabled={busy}
          value={values.venue}
          onChange={(e) => edit("venue", e.currentTarget.value)}
        />
        <Group justify="flex-end">
          {draft && (
            <Button
              type="button"
              variant="default"
              disabled={busy}
              onClick={() => setDraft(null)}
            >
              Cancel
            </Button>
          )}
          <Button
            type="submit"
            loading={busy && !!draft}
            disabled={!draft || !values.name.trim() || !values.date}
          >
            Save changes
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
