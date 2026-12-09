import { useState } from "react";
import { Group, Paper, Select, Stack, Table, Text, Title } from "@mantine/core";
import { hostedStandings } from "./standings";
import type { HostedEvent } from "@/types/events";

const decisionTime = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});

export function EventLeaderboard({ event }: { event: HostedEvent }) {
  const [asOf, setAsOf] = useState("current");
  const history = event.decisionHistory ?? [];
  const matches = new Map(event.matches.map((match) => [match.id, match]));
  const snapshots = history
    .map((decision, index) => {
      const match = matches.get(decision.matchId);
      return {
        value: String(index + 1),
        label: `${decisionTime.format(new Date(decision.recordedAt))} · Round ${match?.round ?? 1} · ${match?.room ?? "Matchup"} · Q${decision.questionNumber}`,
      };
    })
    .filter((_, index) => !event.tiebreakMatchIds?.includes(history[index].matchId))
    .reverse();
  const rows = hostedStandings(event, asOf === "current" ? history.length : Number(asOf));

  return (
    <Stack gap="md">
      <Group justify="space-between" align="flex-end">
        <div>
          <Title order={2} size="h3">
            Leaderboard
          </Title>
          <Text size="sm" c="dimmed">
            Each awarded question earns one point. Teams with equal totals share a rank.
            {Boolean(event.tiebreakMatchIds?.length) &&
              " Tiebreaker points count only in the tiebreaker."}
          </Text>
        </div>
        {snapshots.length > 0 && (
          <Select
            label="Standings as of"
            value={asOf}
            onChange={(value) => value && setAsOf(value)}
            w={375}
            maw="100%"
            searchable
            allowDeselect={false}
            nothingFoundMessage="No matching decisions"
            data={[
              { value: "current", label: "Current standings" },
              ...snapshots,
              { value: "0", label: "Before the first recorded decision" },
            ]}
          />
        )}
      </Group>
      {rows.length ? (
        <Paper withBorder radius="md" p="sm">
          <Table aria-label="Team standings" verticalSpacing="xs">
            <Table.Thead>
              <Table.Tr>
                <Table.Th scope="col" w={70}>
                  Rank
                </Table.Th>
                <Table.Th scope="col">Team</Table.Th>
                <Table.Th scope="col" ta="right">
                  Points
                </Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.map(({ team, rank, points }) => (
                <Table.Tr key={team}>
                  <Table.Td>{rank}</Table.Td>
                  <Table.Th scope="row">{team}</Table.Th>
                  <Table.Td ta="right" fw={700}>
                    {points}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Paper>
      ) : (
        <Text c="dimmed">Assign teams to see them on the leaderboard.</Text>
      )}
    </Stack>
  );
}
