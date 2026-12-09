import { useQuery } from "@/hooks/useQuery";
import { QueryStatus } from "@/components/QueryStatus";
import { listSeasons } from "@/api/competitions/seasons";
import { useCallback, useState } from "react";
import { Anchor, Button, Group, Select, Stack, Text } from "@mantine/core";
import { Link } from "wouter";
import { saveCompetitionResult, getSavedResult } from "@/api/competitions/results";
import { eventStatus } from "./eventDetails";
import type { HostedEvent } from "@/types/events";

export function SaveCompetitionResult({ event }: { event: HostedEvent }) {
  const query = useQuery(
    useCallback(
      async (signal: AbortSignal) => {
        const [competitions, saved] = await Promise.all([
          listSeasons(signal),
          getSavedResult(event.id, signal),
        ]);
        return { competitions, saved };
      },
      [event.id],
    ),
  );
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState("");
  if (!query.data) return <QueryStatus {...query} />;
  const { competitions, saved } = query.data;
  const savedTo = competitions.find((item) => item.id === saved?.competition_id);
  const snapshot = saved?.event_snapshot;
  const finished = eventStatus(event) === "Finished";

  if (!savedTo && !finished) return null;

  async function save(id: string) {
    if (busy) return;
    setBusy(true);
    try {
      await saveCompetitionResult(id, event.id);
      await query.refresh();
      setError("");
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not save the event results.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack gap="xs">
      {savedTo ? (
        <Group>
          <Text size="sm" role="status">
            Results saved to{" "}
            <Anchor component={Link} href={`/competitions/${savedTo.id}/${event.id}`}>
              {savedTo.name}
            </Anchor>
            .
          </Text>
          {finished && JSON.stringify(snapshot) !== JSON.stringify(event) && (
            <Button loading={busy} variant="light" onClick={() => save(savedTo.id)}>
              Update saved results
            </Button>
          )}
        </Group>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (selected) save(selected);
          }}
        >
          <Group align="flex-end">
            <Select
              label="Season"
              placeholder="Choose a season"
              searchable
              required
              data={competitions.map(({ id, name }) => ({ value: id, label: name }))}
              value={selected}
              onChange={setSelected}
            />
            <Button loading={busy} type="submit" disabled={!selected}>
              Save event to season
            </Button>
          </Group>
        </form>
      )}
      {error && (
        <Text size="sm" c="red" role="alert">
          {error}
        </Text>
      )}
    </Stack>
  );
}
