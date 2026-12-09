import { useCallback } from "react";
import { Group, List, Stack, Text } from "@mantine/core";
import { getQuestionUsage } from "@/api/questions/usage";
import { QueryStatus } from "@/components/QueryStatus";
import { useQuery } from "@/hooks/useQuery";
import { displayDate } from "@/pages/events/eventDetails";
import type { Question } from "@/types/questions";

export function QuestionPreview({ question }: { question: Question }) {
  const usage = useQuery(
    useCallback((signal) => getQuestionUsage(question.id, signal), [question.id]),
  );
  const parts = question.answer_parts;
  const partLabels = new Map(
    parts.map((part, index) => [part.id.toLowerCase(), `Part ${index + 1}`]),
  );
  return (
    <Stack gap="sm" p="md" style={{ overflowWrap: "anywhere" }}>
      <Text fw={600} style={{ whiteSpace: "pre-wrap" }}>
        {question.text}
      </Text>
      <div>
        <Text size="sm" fw={600}>
          Full answer
        </Text>
        {parts.length > 1 ? (
          <>
            <List type="ordered" size="sm" withPadding>
              {parts.map((part) => (
                <List.Item key={part.id} style={{ whiteSpace: "pre-wrap" }}>
                  {part.text}
                </List.Item>
              ))}
            </List>
            {question.answerEvaluationExpression && (
              <Text size="sm" mt="xs">
                Answer logic:{" "}
                {question.answerEvaluationExpression.replace(
                  /[a-z0-9-]+/gi,
                  (token) => partLabels.get(token.toLowerCase()) ?? token,
                )}
              </Text>
            )}
          </>
        ) : (
          <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
            {parts[0]?.text || "No answer"}
          </Text>
        )}
      </div>
      {usage.data ? (
        <Group gap="lg">
          <Text size="sm">
            Last asked:{" "}
            {usage.data.lastAskedAt ? (
              <time dateTime={usage.data.lastAskedAt}>
                {displayDate(usage.data.lastAskedAt)}
              </time>
            ) : usage.data.timesAsked ? (
              "Date unavailable"
            ) : (
              "Never"
            )}
          </Text>
          <Text size="sm">Times asked: {usage.data.timesAsked.toLocaleString()}</Text>
        </Group>
      ) : (
        <QueryStatus {...usage} />
      )}
    </Stack>
  );
}
