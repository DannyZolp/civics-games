import { useEffect, useState } from "react";
import {
  ActionIcon,
  Alert,
  Button,
  Checkbox,
  Divider,
  Group,
  Menu,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { IconCopy, IconMenu2, IconTrash } from "@tabler/icons-react";
import type { Category } from "@/types/questions";
import { evaluateAnswerLogic } from "@/components/AnswerLogicEditor/evaluateAnswerLogic";
import { QuestionContentEditor, QuestionMetadata } from "./QuestionFieldEditor";
import { Link } from "wouter";
import { QuestionNotesEditor } from "@/components/QuestionNotesEditor";
import { useQuestionHref } from "../useQuestionHref";
import type { QuestionAutosave } from "./QuestionAutosave";
import classes from "./ViewQuestion.module.css";

export function ViewQuestion({
  snapshot,
  categories,
  editing,
  edits,
  onCategoryCreated,
}: {
  snapshot: ReturnType<QuestionAutosave["read"]>;
  categories: Category[];
  editing: boolean;
  edits: QuestionAutosave;
  onCategoryCreated: () => Promise<void>;
}) {
  const questionHref = useQuestionHref();
  const { question, errors, pending } = snapshot;
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editorVersion, setEditorVersion] = useState(0);

  useEffect(() => () => edits.flush(), [edits]);

  const multipart = question.answer_parts.length > 1;
  const fulfilled =
    multipart &&
    evaluateAnswerLogic(
      question.answerEvaluationExpression,
      question.answer_parts.map((part) => part.id),
      selectedIds,
    );

  return (
    <Stack gap="lg">
      {editing ? (
        <QuestionContentEditor key={editorVersion} question={question} edits={edits} />
      ) : (
        <>
          <Group align="flex-start" justify="space-between" wrap="nowrap">
            <Title order={1} size="h3" className={classes.questionText}>
              {question.text}
            </Title>
            <Group gap="xs" wrap="nowrap">
              <Button component={Link} href={questionHref(question.id, "edit")}>
                Edit
              </Button>
              <Menu position="bottom-end">
                <Menu.Target>
                  <ActionIcon
                    variant="default"
                    size="input-sm"
                    aria-label="Question actions"
                    disabled={pending}
                  >
                    <IconMenu2 size={18} aria-hidden="true" />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item
                    component={Link}
                    href={questionHref(question.id, "duplicate")}
                    leftSection={<IconCopy size={16} />}
                  >
                    Duplicate
                  </Menu.Item>
                  <Menu.Item
                    component={Link}
                    href={questionHref(question.id, "delete")}
                    color="red"
                    leftSection={<IconTrash size={16} />}
                  >
                    Delete
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            </Group>
          </Group>
          <div>
            <Text className={classes.answerText}>
              <Text span fw={600}>
                Answer:
              </Text>
              {!multipart && ` ${question.answer_parts[0]?.text || "No answer"}`}
            </Text>
            {multipart && (
              <Checkbox.Group
                aria-label="Answer choices"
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
            )}
          </div>
        </>
      )}
      <Divider />
      {editing ? (
        <QuestionMetadata
          question={question}
          categories={categories}
          edits={edits}
          onCategoryCreated={onCategoryCreated}
        />
      ) : (
        <SimpleGrid component="dl" cols={{ base: 1, xs: 2 }} m={0}>
          {[
            [
              "Category",
              categories.find((item) => item.id === question.categoryId)?.name ??
                "Uncategorized",
            ],
            ["Visibility", question.public ? "Public" : "Private"],
            ["Difficulty", question.internalDifficulty],
            [
              "Developing story risk",
              question.internalDevelopingStoryRisk === "hard"
                ? "high"
                : question.internalDevelopingStoryRisk,
            ],
          ].map(([label, value]) => (
            <div key={label}>
              <Text component="dt" size="sm" c="dimmed">
                {label}
              </Text>
              <Text
                component="dd"
                m={0}
                tt={label === "Category" ? undefined : "capitalize"}
              >
                {value}
              </Text>
            </div>
          ))}
        </SimpleGrid>
      )}
      <div
        onKeyDown={(event) => {
          if (event.key === "Escape" && event.target instanceof HTMLElement)
            event.target.blur();
        }}
      >
        <QuestionNotesEditor
          value={question.internalNotes ?? ""}
          onChange={(markdown, previous) =>
            edits.change(
              "internalNotes",
              { internalNotes: markdown.trim() ? markdown : null },
              500,
              { internalNotes: previous || null },
            )
          }
          onBlur={() => edits.flush("internalNotes")}
        />
      </div>
      {errors.map(({ field, message, conflict }) => (
        <Alert
          key={field}
          role="alert"
          color="red"
          title={field === "answers" ? "Answer not saved" : "Edit not saved"}
        >
          {message}
          <Group gap="xs" mt="xs">
            <Button size="xs" variant="light" onClick={() => edits.retry(field)}>
              {conflict ? "Keep my edit" : "Retry"}
            </Button>
            <Button
              size="xs"
              variant="default"
              onClick={() => {
                edits.discard(field);
                if (field === "answers") setEditorVersion((version) => version + 1);
              }}
            >
              {conflict ? "Use latest version" : "Discard edit"}
            </Button>
          </Group>
        </Alert>
      ))}
    </Stack>
  );
}
