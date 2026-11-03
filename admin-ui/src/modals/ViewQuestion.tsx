import { useState } from "react";
import {
  Checkbox,
  Divider,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import type { Question } from "../api/questions";
import { evaluateAnswerLogic } from "../components/AnswerLogicEditor/evaluateAnswerLogic";

const difficultyLabels = { low: "Low", medium: "Medium", hard: "Hard" };
const riskLabels = { low: "Low", medium: "Medium", hard: "High" };

export function ViewQuestion({
  question,
  categoryName,
}: {
  question: Question;
  categoryName: string;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const multipart = question.answer_parts.length > 1;
  const fulfilled = multipart
    ? evaluateAnswerLogic(
        question.answerEvaluationExpression,
        question.answer_parts.map((part) => part.id),
        selectedIds,
      )
    : false;

  return (
    <Stack gap="lg">
      <Title
        order={3}
        style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
      >
        {question.text}
      </Title>

      {multipart ? (
        <Stack gap="sm">
          <Checkbox.Group
            label="Answer"
            value={selectedIds}
            onChange={setSelectedIds}
          >
            <Stack gap="sm" mt="sm">
              {question.answer_parts.map((part) => (
                <Checkbox
                  key={part.id}
                  value={part.id}
                  label={part.text}
                  color={fulfilled ? "green" : undefined}
                  styles={{
                    label: { whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
                  }}
                />
              ))}
            </Stack>
          </Checkbox.Group>
        </Stack>
      ) : (
        <Text style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
          <Text span fw={600}>
            Answer:
          </Text>{" "}
          {question.answer_parts[0]?.text || "No answer"}
        </Text>
      )}

      <Divider />

      <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md">
        <div>
          <Text size="sm" c="dimmed">
            Category
          </Text>
          <Text>{categoryName}</Text>
        </div>
        <div>
          <Text size="sm" c="dimmed">
            Visibility
          </Text>
          <Text>{question.public ? "Public" : "Private"}</Text>
        </div>
        <div>
          <Text size="sm" c="dimmed">
            Difficulty
          </Text>
          <Text>{difficultyLabels[question.internalDifficulty]}</Text>
        </div>
        <div>
          <Text size="sm" c="dimmed">
            Developing story risk
          </Text>
          <Text>{riskLabels[question.internalDevelopingStoryRisk]}</Text>
        </div>
      </SimpleGrid>
      <div>
        <Text size="sm" c="dimmed">
          Notes
        </Text>
        <Text style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
          {question.internalNotes || "No notes"}
        </Text>
      </div>
    </Stack>
  );
}
