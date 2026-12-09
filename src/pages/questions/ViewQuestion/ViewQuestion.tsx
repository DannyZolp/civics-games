import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import {
  Alert,
  Button,
  Checkbox,
  Divider,
  Group,
  Modal,
  Stack,
  Text,
  Textarea,
  Title,
  UnstyledButton,
  VisuallyHidden,
} from "@mantine/core";
import { IconPencil } from "@tabler/icons-react";
import type { Category, Question } from "@/types/questions";
import { evaluateAnswerLogic } from "@/components/AnswerLogicEditor/evaluateAnswerLogic";
import { AnswerEditor, QuestionMetadata } from "./QuestionFieldEditor";
import { QuestionAutosave } from "./QuestionAutosave";
import classes from "./ViewQuestion.module.css";

export function ViewQuestion({
  question: fetched,
  categories,
}: {
  question: Question;
  categories: Category[];
}) {
  const [edits] = useState(() => QuestionAutosave.open(fetched));
  const { question, errors } = useSyncExternalStore(edits.subscribe, edits.read);
  const [text, setText] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [answerSource, setAnswerSource] = useState<Question | null>(null);
  const priorText = useRef(question.text);
  const textTrigger = useRef<HTMLButtonElement>(null);
  const answerTextId = useId();

  useEffect(() => {
    edits.receive(fetched);
  }, [edits, fetched]);
  useEffect(() => () => edits.flush(), [edits]);

  const multipart = question.answer_parts.length > 1;
  const fulfilled =
    multipart &&
    evaluateAnswerLogic(
      question.answerEvaluationExpression,
      question.answer_parts.map((part) => part.id),
      selectedIds,
    );

  function closeText() {
    edits.flush("text");
    setText(null);
  }
  return (
    <Stack gap="lg">
      {text === null ? (
        <Title order={1} size="h3" aria-label={question.text}>
          <UnstyledButton
            ref={textTrigger}
            className={classes.editTrigger}
            aria-label={`Edit question text: ${question.text}`}
            onClick={() => {
              priorText.current = question.text;
              setText(question.text);
            }}
          >
            {question.text}
          </UnstyledButton>
        </Title>
      ) : (
        <>
          <VisuallyHidden component="h1">{question.text}</VisuallyHidden>
          <Textarea
            label="Question"
            autoFocus
            required
            autosize
            minRows={2}
            value={text}
            error={!text.trim() ? "Enter a question." : undefined}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setText(value);
              if (value.trim()) {
                edits.change("text", { text: value.trim() }, 450, {
                  text: priorText.current,
                });
                priorText.current = value.trim();
              }
            }}
            onBlur={closeText}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                closeText();
                requestAnimationFrame(() => textTrigger.current?.focus());
              }
            }}
          />
        </>
      )}
      <div>
        <UnstyledButton
          className={classes.answerTrigger}
          aria-label="Edit answer"
          aria-haspopup="dialog"
          aria-describedby={multipart ? undefined : answerTextId}
          onClick={() => setAnswerSource(question)}
        >
          <span className={classes.answerText}>
            <Text span fw={600}>
              Answer:
            </Text>
            {!multipart && (
              <>
                {" "}
                <span id={answerTextId}>
                  {question.answer_parts[0]?.text || "No answer"}
                </span>
              </>
            )}
          </span>
          <IconPencil size={15} aria-hidden="true" className={classes.answerPencil} />
        </UnstyledButton>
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
                  styles={{ label: { whiteSpace: "pre-wrap", overflowWrap: "anywhere" } }}
                />
              ))}
            </Stack>
          </Checkbox.Group>
        )}
      </div>
      <Modal
        opened={answerSource !== null}
        onClose={() => setAnswerSource(null)}
        title="Edit answer"
        size="lg"
        centered
        closeButtonProps={{ "aria-label": "Close answer editor" }}
      >
        {answerSource && (
          <AnswerEditor
            initial={answerSource}
            edits={edits}
            onClose={() => setAnswerSource(null)}
          />
        )}
      </Modal>
      <Divider />
      <QuestionMetadata question={question} categories={categories} edits={edits} />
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
                if (field === "text") setText(null);
                if (field === "answers") setAnswerSource(null);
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
