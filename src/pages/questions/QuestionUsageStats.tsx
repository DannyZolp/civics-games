import { useCallback } from "react";
import { Anchor, Group, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { Link } from "wouter";
import { getQuestionUsage } from "@/api/questions/usage";
import { QueryStatus } from "@/components/QueryStatus";
import { useQuery } from "@/hooks/useQuery";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "long" });

export function QuestionUsageStats({ questionId }: { questionId: string }) {
  const query = useQuery(
    useCallback((signal) => getQuestionUsage(questionId, signal), [questionId]),
  );
  const usage = query.data;
  const createdAt = usage?.scripts[0]?.createdAt;
  const multipleScripts = (usage?.scripts.length ?? 0) > 1;
  const scriptLabel = multipleScripts
    ? "Most recent judge scripts"
    : "Most recent judge script";

  return (
    <Stack component="section" aria-labelledby="usage-heading" mt="xl" gap="sm">
      <Title id="usage-heading" order={2} size="h4">
        Question statistics
      </Title>
      {!usage ? (
        <QueryStatus {...query} />
      ) : (
        <SimpleGrid component="dl" cols={{ base: 1, xs: 2 }} m={0} spacing="md">
          <div>
            <Text component="dt" size="sm" c="dimmed">
              Times asked
            </Text>
            <Text component="dd" m={0} fw={600}>
              {usage.timesAsked.toLocaleString()}
            </Text>
          </div>
          <div>
            <Text component="dt" size="sm" c="dimmed">
              {scriptLabel}
            </Text>
            <Stack component="dd" m={0} gap={4}>
              {usage.scripts.length === 0 ? (
                <Text>None found.</Text>
              ) : (
                <>
                  {usage.scripts.map((script) => (
                    <Group key={script.id} gap="xs">
                      <Anchor component={Link} href={`/judge-scripts/${script.id}`}>
                        {script.name}
                      </Anchor>
                      <Text size="sm">
                        {script.isBackup ? "Backup question" : "Normal question"}
                      </Text>
                    </Group>
                  ))}
                  {createdAt && (
                    <Text size="xs" c="dimmed">
                      Created{" "}
                      <time dateTime={createdAt}>
                        {dateFormat.format(new Date(createdAt))}
                      </time>
                    </Text>
                  )}
                </>
              )}
            </Stack>
          </div>
        </SimpleGrid>
      )}
    </Stack>
  );
}
