import {
  Divider,
  Group,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  ThemeIcon,
  Title,
} from "@mantine/core";
import { IconMicrophone } from "@tabler/icons-react";
import { teamResults } from "./teamResults";
import type { MatchupRecord } from "@/types/matchup";

const percent = new Intl.NumberFormat("en-US", {
  style: "percent",
  maximumFractionDigits: 1,
});

function rate(correct: number, total: number) {
  return total ? percent.format(correct / total) : "—";
}

export function MatchupSummary({
  teams,
  questions,
  awards,
}: {
  teams: [string, string];
  questions: MatchupRecord["questions"];
  awards?: (string | null)[];
}) {
  const results = teams.map((team, index) => ({
    team,
    ...teamResults(questions, index),
  }));
  const players = results.flatMap(({ team, playerCounts }) =>
    Array.from(playerCounts, ([name, count]) => ({ team, name, count })),
  );
  const mostAnswered = Math.max(0, ...players.map((player) => player.count));
  const leaders = players.filter((player) => player.count === mostAnswered);

  return (
    <Paper
      component="section"
      aria-labelledby="final-score"
      withBorder
      radius="md"
      p="lg"
    >
      <Stack gap="md">
        <div>
          <Title id="final-score" order={2}>
            Answer statistics
          </Title>
        </div>
        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
          {results.map(({ team, correct, attempted }) => (
            <Paper
              key={team}
              component="section"
              aria-label={team}
              withBorder
              radius="md"
              p="md"
            >
              <Group justify="space-between" wrap="nowrap">
                <Title order={3} size="h4">
                  {team}
                </Title>
                <Text fw={700} fz={34} lh={1.2} c="blue">
                  {awards?.length
                    ? awards.filter((winner) => winner === team).length
                    : correct}
                  <Text span size="sm" fw={500}>
                    {" "}
                    pts
                  </Text>
                </Text>
              </Group>
              <Divider my="sm" />
              <Text size="sm">
                <b>{rate(correct, attempted)}</b> accuracy · {correct} of {attempted}{" "}
                attempted
              </Text>
              <Text size="sm" c="dimmed">
                {rate(correct, questions.length)} of all {questions.length} questions
                answered correctly
              </Text>
            </Paper>
          ))}
        </SimpleGrid>
        <Group gap="sm" align="flex-start" wrap="nowrap">
          <ThemeIcon variant="light" radius="md" aria-hidden="true">
            <IconMicrophone size={17} />
          </ThemeIcon>
          <div>
            <Text fw={600} size="sm">
              Most questions answered
            </Text>
            {leaders.length ? (
              leaders.map(({ team, name, count }) => (
                <Text key={JSON.stringify([team, name])} size="sm">
                  {name} ({team}) · {count} {count === 1 ? "question" : "questions"}
                </Text>
              ))
            ) : (
              <Text size="sm" c="dimmed">
                No player answered a question.
              </Text>
            )}
          </div>
        </Group>
      </Stack>
    </Paper>
  );
}
