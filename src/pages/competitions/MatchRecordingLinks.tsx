import { useCallback, useState } from "react";
import { Button, Group, Paper, Stack, Text, Title } from "@mantine/core";
import {
  listMatchRecordingLinks,
  removeMatchRecordingLink,
  type MatchRecordingLink,
} from "@/api/competitions/matchRecordingLinks";
import { QueryStatus } from "@/components/QueryStatus";
import { useQuery } from "@/hooks/useQuery";
import { useWrite } from "@/hooks/useWrite";

export function MatchRecordingLinks({
  eventId,
  refreshEvent,
}: {
  eventId: string;
  refreshEvent: () => Promise<void>;
}) {
  const query = useQuery(
    useCallback(
      (signal: AbortSignal) => listMatchRecordingLinks(eventId, signal),
      [eventId],
    ),
  );
  const [selected, setSelected] = useState<MatchRecordingLink | null>(null);
  const { busy, write } = useWrite(async () => {
    await Promise.all([query.refresh(), refreshEvent()]);
  });
  if (!query.data) return <QueryStatus {...query} />;
  if (!query.data.length) return null;

  async function remove() {
    if (selected && (await write(() => removeMatchRecordingLink(eventId, selected))))
      setSelected(null);
  }
  return (
    <Stack gap="sm">
      <Title order={3} size="h4">
        Linked match recordings
      </Title>
      {query.data.map((link) => (
        <Paper key={JSON.stringify([link.matchId, link.src])} withBorder p="sm">
          <Group justify="space-between">
            <div style={{ minWidth: 0, flex: 1 }}>
              <Text fw={600}>
                Round {link.round} · {link.teams.join(" vs. ")}
              </Text>
              <Text size="sm" c="dimmed" style={{ overflowWrap: "anywhere" }}>
                {link.src}
              </Text>
            </div>
            <Button
              size="compact-sm"
              variant="subtle"
              color="red"
              disabled={busy}
              onClick={() => setSelected(link)}
            >
              Remove link
            </Button>
          </Group>
          {selected?.matchId === link.matchId && selected.src === link.src && (
            <Stack mt="sm" gap="xs">
              <Text>
                Remove the link to this {link.kind} recording? The original file stays
                with its host.
              </Text>
              <Group>
                <Button
                  size="xs"
                  variant="default"
                  disabled={busy}
                  onClick={() => setSelected(null)}
                >
                  Cancel
                </Button>
                <Button size="xs" color="red" loading={busy} onClick={remove}>
                  Confirm removal
                </Button>
              </Group>
            </Stack>
          )}
        </Paper>
      ))}
    </Stack>
  );
}
