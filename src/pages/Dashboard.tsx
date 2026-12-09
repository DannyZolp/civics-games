import { useCallback, useEffect, useState } from "react";
import {
  Anchor,
  Badge,
  Divider,
  Group,
  Paper,
  Stack,
  Text,
  Title,
  Grid,
} from "@mantine/core";
import { Link } from "wouter";
import { questionCount, upcomingEvents } from "@/api/dashboard";
import { QueryStatus } from "@/components/QueryStatus";
import { useQuery } from "@/hooks/useQuery";
import { displayDate } from "./events/eventDetails";

function localDate() {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
    .toISOString()
    .slice(0, 10);
}

function countdown(date: string, today: string) {
  // ISO date-only strings represent midnight UTC, so daylight saving never changes the day count.
  const days = (Date.parse(date) - Date.parse(today)) / 86_400_000;
  if (days === 0) return "Today";
  return days === 1 ? "In 1 day" : `In ${days} days`;
}

export function Dashboard() {
  const [today, setToday] = useState(localDate);
  useEffect(() => {
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    const timer = window.setTimeout(
      () => setToday(localDate()),
      midnight.getTime() - Date.now(),
    );
    return () => window.clearTimeout(timer);
  }, [today]);
  const events = useQuery(
    useCallback((signal) => upcomingEvents(today, signal), [today]),
  );
  const questions = useQuery(questionCount);

  return (
    <Stack gap="lg">
      <Title>Dashboard</Title>
      <Grid>
        <Grid.Col span={{ base: 12, md: 8 }}>
          <Paper component="section" withBorder radius="md" p="lg">
            <Stack>
              <Group justify="space-between">
                <Title order={2} size="h3">
                  Upcoming events
                </Title>
                <Anchor component={Link} href="/events" size="sm">
                  View all events
                </Anchor>
              </Group>
              {events.data === undefined ? (
                <QueryStatus {...events} />
              ) : events.data.length === 0 ? (
                <Text c="dimmed">No upcoming events scheduled.</Text>
              ) : (
                events.data.map((event) => (
                  <Stack key={event.id} gap="md">
                    <Divider />
                    <Group justify="space-between">
                      <div>
                        <Anchor component={Link} href={`/events/${event.id}`} fw={600}>
                          {event.name}
                        </Anchor>
                        <Text size="sm" c="dimmed">
                          <time dateTime={event.date}>{displayDate(event.date)}</time>
                          {event.venue && ` · ${event.venue}`}
                        </Text>
                      </div>
                      <Badge variant="light">{countdown(event.date, today)}</Badge>
                    </Group>
                  </Stack>
                ))
              )}
            </Stack>
          </Paper>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 4 }}>
          <Paper component="section" withBorder radius="md" p="lg">
            <Stack gap="xs">
              <Title order={2} size="h3">
                Questions in the bank
              </Title>
              {questions.data === undefined ? (
                <QueryStatus {...questions} />
              ) : (
                <Text fz="2rem" fw={700} lh={1.2}>
                  {questions.data.toLocaleString()}
                </Text>
              )}
              <Anchor component={Link} href="/questions" size="sm">
                Open question bank
              </Anchor>
            </Stack>
          </Paper>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}
