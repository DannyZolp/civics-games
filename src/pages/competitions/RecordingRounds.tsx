import { useEffect, useRef, useState } from "react";
import { Alert, Button, Group, Stack, Table, Text } from "@mantine/core";
import {
  createRecordingRounds,
  parseRecording,
  type EventClip,
  type RoundDraft,
} from "@/api/competitions/media";
import { useWrite } from "@/hooks/useWrite";

function timestamp(ms: number) {
  const seconds = Math.floor(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = String(Math.floor(seconds / 60) % 60).padStart(hours ? 2 : 1, "0");
  return (
    (hours ? hours + ":" : "") +
    minutes +
    ":" +
    String(seconds % 60).padStart(2, "0") +
    "." +
    String(ms % 1000).padStart(3, "0")
  );
}

export function RecordingRounds({
  clip,
  refresh,
}: {
  clip: EventClip;
  refresh: () => Promise<void>;
}) {
  const [draft, setDraft] = useState<RoundDraft>();
  const [error, setError] = useState("");
  const [parsing, setParsing] = useState(false);
  const active = useRef<AbortController | null>(null);
  const { write, busy } = useWrite(refresh);
  useEffect(() => () => active.current?.abort(), []);

  async function parse() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setParsing(true);
    setError("");
    try {
      const proposal = await parseRecording(clip.id, controller.signal);
      if (proposal.rounds.length) setDraft(proposal);
      else setError("No competition rounds were found in this transcript.");
    } catch (reason) {
      if (!controller.signal.aborted)
        setError(
          reason instanceof Error ? reason.message : "Could not parse this recording.",
        );
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setParsing(false);
    }
  }

  const rounds = draft?.rounds ?? clip.approvedRounds;
  return (
    <Stack gap="xs">
      {!draft && !clip.roundsCreated && (
        <Group gap="xs">
          <Button
            size="compact-sm"
            variant="light"
            disabled={!clip.hasTranscript || busy}
            loading={parsing}
            onClick={parse}
          >
            Parse
          </Button>
          {!clip.hasTranscript && (
            <Text size="xs" c="dimmed">
              Transcript unavailable
            </Text>
          )}
          {parsing && (
            <Text size="sm" role="status">
              Finding rounds and matchups…
            </Text>
          )}
        </Group>
      )}
      {error && (
        <Alert color="yellow" role="status">
          {error}
        </Alert>
      )}
      {rounds && (
        <Stack gap={4}>
          <Text fw={600} size="sm">
            {clip.roundsCreated ? "Created rounds" : "Review proposed rounds"}
          </Text>
          {rounds.map((round, index) => (
            <Stack key={round.start_ms} gap={4} py="xs">
              <Group gap="sm">
                <Text fw={600}>{round.name}</Text>
                <Text size="sm">
                  {timestamp(round.start_ms)} – {timestamp(round.end_ms)}
                </Text>
              </Group>
              {draft && (
                <Group align="flex-start" grow>
                  <div>
                    <Text size="xs" fw={600}>
                      First cue
                    </Text>
                    <Text size="sm">{draft.rounds[index].firstText}</Text>
                  </div>
                  <div>
                    <Text size="xs" fw={600}>
                      Last cue
                    </Text>
                    <Text size="sm">{draft.rounds[index].lastText}</Text>
                  </div>
                </Group>
              )}
              {round.matchups?.length ? (
                <Table withRowBorders aria-label={`Matchups in ${round.name}`}>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Team 1</Table.Th>
                      <Table.Th>Team 2</Table.Th>
                      <Table.Th>Start</Table.Th>
                      <Table.Th>End</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {round.matchups.map((match, position) => (
                      <Table.Tr key={position}>
                        <Table.Td>{match.team1}</Table.Td>
                        <Table.Td>{match.team2}</Table.Td>
                        <Table.Td>{timestamp(match.start_ms)}</Table.Td>
                        <Table.Td>{timestamp(match.end_ms)}</Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              ) : (
                <Text size="sm" c="dimmed">
                  {round.matchups
                    ? "No matchups identified in this round."
                    : "No matchup data saved."}
                </Text>
              )}
            </Stack>
          ))}
        </Stack>
      )}
      {!clip.roundsCreated && draft && (
        <Group gap="xs">
          <Button
            size="xs"
            loading={busy}
            disabled={parsing}
            onClick={async () => {
              if (
                await write(() =>
                  createRecordingRounds(clip.id, draft.revision, draft.rounds),
                )
              )
                setDraft(undefined);
            }}
          >
            Create rounds
          </Button>
          <Button
            size="xs"
            variant="subtle"
            disabled={busy}
            onClick={() => setDraft(undefined)}
          >
            Discard
          </Button>
        </Group>
      )}
    </Stack>
  );
}
