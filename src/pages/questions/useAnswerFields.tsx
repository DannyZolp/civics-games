import { useId, useRef, useState } from "react";
import {
  ActionIcon,
  Button,
  Divider,
  Group,
  Input,
  Stack,
  TextInput,
} from "@mantine/core";
import { IconX } from "@tabler/icons-react";
import { AnswerLogicEditor } from "@/components/AnswerLogicEditor/AnswerLogicEditor";
import { answerLogicError } from "@/components/AnswerLogicEditor/evaluateAnswerLogic";
import type { AnswerPart, AnswerToken } from "@/types/answer-logic";
import type { QuestionInput, QuestionFieldNotes } from "@/types/questions";

function partLabel(index: number): string {
  let letters = "";
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
    letters = String.fromCharCode(65 + ((value - 1) % 26)) + letters;
  }
  return `Part ${letters}`;
}

export function useAnswerFields(
  initialValues: QuestionInput | undefined,
  fieldNotes: QuestionFieldNotes,
  submitted: boolean,
  busy: boolean,
  focusFirstInDialog = false,
) {
  const id = useId();
  // Preserve existing expressions and import feedback that need the logic editor.
  const initiallyMultipart = Boolean(
    (initialValues?.answer_parts.length ?? 0) > 1 ||
    (initialValues?.answerEvaluationExpression.trim() &&
      initialValues.answerEvaluationExpression.trim().toLowerCase() !==
        initialValues.answer_parts[0]?.id.toLowerCase()) ||
    fieldNotes.answerEvaluationExpression,
  );
  const [multipart, setMultipart] = useState(initiallyMultipart);
  const [parts, setParts] = useState<AnswerPart[]>(() => {
    const initialParts =
      initialValues?.answer_parts.map(({ id, text }) => ({ id, text })) ?? [];
    if (!initialParts.length || initiallyMultipart)
      initialParts.push({ id: crypto.randomUUID(), text: "" });
    return initialParts;
  });
  const partInputs = useRef(new Map<string, HTMLInputElement>());
  const answerParts = multipart ? parts.slice(0, -1) : parts;
  const [tokens, setTokens] = useState<AnswerToken[] | null>(null);
  const [editorInitialExpression, setEditorInitialExpression] = useState(
    initialValues?.answerEvaluationExpression,
  );
  const answerTokens: AnswerToken[] = multipart
    ? (tokens ?? [])
    : [{ type: "part", partId: parts[0].id }];
  const [editorError, setEditorError] = useState<string | null>(null);
  const values = {
    answer_parts: answerParts.map(({ id, text }) => ({
      id,
      text: text.trim(),
    })),
    // Use the original expression until the mounted editor reports its tokens.
    answerEvaluationExpression:
      multipart && tokens === null
        ? (editorInitialExpression ?? "")
        : answerTokens
            .map((token) => (token.type === "part" ? token.partId : token.value))
            .join(" "),
  };
  const expressionError = answerLogicError(values);
  const invalid =
    answerParts.length === 0 ||
    answerParts.some((part) => !part.text.trim()) ||
    Boolean(expressionError || (multipart && editorError));

  function restoreSingleAnswer(answer: AnswerPart) {
    setParts([answer]);
    setMultipart(false);
    setTokens([{ type: "part", partId: answer.id }]);
    setEditorError(null);
    requestAnimationFrame(() => {
      partInputs.current.get(answer.id)?.focus();
    });
  }

  function removePart(index: number) {
    const remaining = parts.filter((_, partIndex) => partIndex !== index);
    if (remaining.length <= 2) {
      restoreSingleAnswer(remaining[0]);
    } else {
      partInputs.current.get(parts[index + 1].id)?.focus();
      setParts(remaining);
    }
  }

  const fields = (
    <Stack gap="lg">
      <Input.Wrapper
        id={`${id}-answers`}
        label={multipart ? "Answer" : undefined}
        labelElement="div"
        withAsterisk={multipart}
        error={fieldNotes.answer_parts}
        role="group"
        aria-labelledby={multipart ? `${id}-answers-label` : undefined}
        aria-label={multipart ? undefined : "Answer"}
        aria-describedby={fieldNotes.answer_parts ? `${id}-answers-error` : undefined}
      >
        <Stack gap="sm">
          {parts.map((part, index) => (
            <Group align="flex-start" wrap="nowrap" key={part.id}>
              <TextInput
                data-autofocus={focusFirstInDialog && index === 0 ? true : undefined}
                ref={(input) => {
                  if (input) partInputs.current.set(part.id, input);
                  else partInputs.current.delete(part.id);
                }}
                label={multipart ? undefined : "Answer"}
                aria-label={multipart ? partLabel(index) : undefined}
                withAsterisk={!multipart}
                variant={
                  multipart && index >= 2 && index === parts.length - 1
                    ? "filled"
                    : "default"
                }
                placeholder={multipart ? partLabel(index) : "Enter answer text"}
                style={{ flex: 1 }}
                value={part.text}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setParts((current) => {
                    const next = current.map((item) =>
                      item.id === part.id ? { ...item, text: value } : item,
                    );
                    if (multipart && next[next.length - 1].text.trim()) {
                      next.push({ id: crypto.randomUUID(), text: "" });
                    }
                    return next;
                  });
                }}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (
                    event.key === "Backspace" &&
                    multipart &&
                    index === 1 &&
                    parts.length === 2 &&
                    !event.currentTarget.value.trim()
                  ) {
                    event.preventDefault();
                    restoreSingleAnswer(parts[0]);
                    return;
                  }
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  const nextPart = parts[index + 1];
                  if (nextPart) {
                    const input = partInputs.current.get(nextPart.id);
                    input?.focus();
                    input?.select();
                  }
                }}
                error={
                  submitted &&
                  !part.text.trim() &&
                  (!multipart || index < parts.length - 1 || answerParts.length === 0)
                    ? "Enter answer text."
                    : Boolean(fieldNotes.answer_parts)
                }
              />
              {multipart && index < answerParts.length && (
                <ActionIcon
                  type="button"
                  variant="subtle"
                  color="gray"
                  aria-label={`Remove ${partLabel(index)}`}
                  onClick={() => removePart(index)}
                >
                  <IconX size={16} />
                </ActionIcon>
              )}
            </Group>
          ))}
        </Stack>
      </Input.Wrapper>
      {!multipart && (
        <Group>
          <Button
            type="button"
            variant="light"
            h={24}
            size="xs"
            fullWidth
            onClick={() => {
              if (busy) return;
              const nextPart = { id: crypto.randomUUID(), text: "" };
              setParts((current) => [...current, nextPart]);
              setEditorInitialExpression(parts[0].id);
              setMultipart(true);
              requestAnimationFrame(() => {
                partInputs.current.get(nextPart.id)?.focus();
              });
            }}
          >
            Add Part
          </Button>
        </Group>
      )}
      {multipart && (
        <>
          <Divider />
          <AnswerLogicEditor
            initialExpression={editorInitialExpression}
            disabled={busy}
            parts={answerParts.map((part, index) => ({
              ...part,
              label: partLabel(index),
            }))}
            error={
              [
                fieldNotes.answerEvaluationExpression,
                submitted && (editorError || expressionError),
              ]
                .filter(Boolean)
                .join(" ") || null
            }
            onChange={(nextTokens, error) => {
              setTokens(nextTokens);
              setEditorError(error);
            }}
          />
        </>
      )}
    </Stack>
  );
  return { values, invalid, fields };
}
