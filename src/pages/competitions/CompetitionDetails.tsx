import { hostedStandings } from "@/pages/events/standings";
import { useSeason } from "@/hooks/useSeason";
import { QueryStatus } from "@/components/QueryStatus";
import {
  Anchor,
  Group,
  Paper,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import { Link } from "wouter";
import { accuracy } from "./accuracy";
import { AppBreadcrumbs } from "@/components/AppBreadcrumbs";
import { CreateSeasonEvent } from "./CreateSeasonEvent";

const roundDate = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "UTC",
});

export function CompetitionDetails({ season }: { season: string }) {
  const query = useSeason(season);
  const competition = query.data;
  if (competition === undefined) return <QueryStatus {...query} />;
  const breadcrumbs = (
    <AppBreadcrumbs
      section="Past Seasons"
      current={competition?.name ?? "Season not found"}
    />
  );

  if (!competition) {
    return (
      <Stack>
        {breadcrumbs}
        <Title order={1}>Season not found</Title>
      </Stack>
    );
  }

  const { name, events } = competition;
  const asked = events.reduce((sum, event) => sum + event.asked, 0);
  const correct = events.reduce((sum, event) => sum + event.correct, 0);
  const stats = [
    { label: "Questions asked", value: asked },
    { label: "Correct answers", value: correct },
    { label: "Answered correctly", value: accuracy(correct, asked) },
  ];

  return (
    <Stack gap="lg">
      {breadcrumbs}
      <div>
        <Title order={1}>{name}</Title>
      </div>
      <SimpleGrid component="dl" cols={{ base: 1, sm: 3 }} m={0}>
        {stats.map(({ label, value }) => (
          <Paper key={label} withBorder radius="md" p="md">
            <Text component="dt" size="sm" c="dimmed">
              {label}
            </Text>
            <Text component="dd" m={0} size="xl" fw={700}>
              {value}
            </Text>
          </Paper>
        ))}
      </SimpleGrid>
      <Stack gap="sm">
        <Group justify="space-between">
          <Title order={2} id="events-heading">
            Events
          </Title>
          <CreateSeasonEvent key={season} season={season} onCreated={query.refresh} />
        </Group>
        <Paper withBorder radius="md" p="md">
          {events.length === 0 ? (
            <Text c="dimmed">
              Create an event in this season or save a finished event from its workspace.
            </Text>
          ) : (
            <Table.ScrollContainer minWidth={650}>
              <Table aria-labelledby="events-heading" verticalSpacing="sm">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th scope="col">Event</Table.Th>
                    <Table.Th scope="col">Date</Table.Th>
                    <Table.Th scope="col" ta="right">
                      Questions asked
                    </Table.Th>
                    <Table.Th scope="col" ta="right">
                      Correct answers
                    </Table.Th>
                    <Table.Th scope="col" ta="right">
                      Answered correctly
                    </Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {events.map((event) => (
                    <Table.Tr key={event.slug}>
                      <Table.Th scope="row">
                        <Anchor
                          component={Link}
                          href={`/competitions/${season}/${event.slug}`}
                          fw={600}
                        >
                          {event.name}
                        </Anchor>
                        <Text size="xs" c="dimmed">
                          {hostedStandings(event.hosted.event).length} teams ·{" "}
                          {event.rounds.length} rounds
                        </Text>
                      </Table.Th>
                      <Table.Td>
                        <time dateTime={event.date}>
                          {roundDate.format(new Date(event.date))}
                        </time>
                      </Table.Td>
                      <Table.Td ta="right">{event.asked}</Table.Td>
                      <Table.Td ta="right">{event.correct}</Table.Td>
                      <Table.Td ta="right">
                        {accuracy(event.correct, event.asked)}
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          )}
        </Paper>
      </Stack>
    </Stack>
  );
}
