import { useState } from "react";
import {
  ActionIcon, Button, Group, Modal, Paper,
  Select, Stack, Switch, Text, Textarea,
} from "@mantine/core";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import { AnswerLogicEditor } from "./AnswerLogicEditor";

export type AnswerPart = { id: string; text: string };
export type AnswerToken =
  | { type: "part"; partId: string }
  | { type: "operator"; value: "AND" | "OR" | "ANY" | "(" | ")" | "," }
  | { type: "integer"; value: number };

export type NewQuestionDraft = {
  text: string;
  public: boolean;
  categoryId: string | null;
  answerParts: AnswerPart[];
  // Keep references separate from display labels for future serialization.
  answerTokens: AnswerToken[];
  internalNotes: string;
};

export type NewQuestionProps = {
  opened: boolean;
  onClose: () => void;
  onSubmit: (draft: NewQuestionDraft) => void;
  categories?: { value: string; label: string }[];
};

function partLabel(index: number): string {
  let letters = "";
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
    letters = String.fromCharCode(65 + ((value - 1) % 26)) + letters;
  }
  return `Part ${letters}`;
}

function logicError(tokens: AnswerToken[], parts: AnswerPart[]): string | null {
  if (!tokens.length) return "Add answer parts to the answer logic.";
  let position = 0;
  const references = new Set<string>();
  const ids = new Set(parts.map((part) => part.id));
  const isOperator = (value: string) => {
    const token = tokens[position];
    return token?.type === "operator" && token.value === value;
  };
  function take(value: string) {
    if (!isOperator(value)) throw new Error(`Expected ${value} in the answer logic.`);
    position += 1;
  }
  function reference(): string {
    const token = tokens[position];
    if (token?.type !== "part") throw new Error("Choose an answer part from the suggestions.");
    if (!ids.has(token.partId)) throw new Error("An answer part is missing.");
    position += 1;
    references.add(token.partId);
    return token.partId;
  }
  function primary(depth: number): void {
    if (depth > 100) throw new Error("Answer logic has too many nested groups.");
    if (isOperator("ANY")) {
      take("ANY");
      take("(");
      const count = tokens[position];
      if (count?.type !== "integer" || !Number.isSafeInteger(count.value) || count.value < 1) {
        throw new Error("ANY requires a positive whole number as its first argument.");
      }
      position += 1;
      take(",");
      const members = [reference()];
      while (isOperator(",")) {
        take(",");
        members.push(reference());
      }
      take(")");
      const unique = new Set(members);
      if (unique.size !== members.length) throw new Error("Each answer part in ANY must be different.");
      if (count.value > unique.size) throw new Error("ANY cannot require more answers than the number of listed parts.");
    } else if (isOperator("(")) {
      take("(");
      or(depth + 1);
      take(")");
    } else {
      reference();
    }
  }
  function and(depth: number): void {
    primary(depth);
    while (isOperator("AND")) {
      take("AND");
      primary(depth);
    }
  }
  function or(depth: number): void {
    and(depth);
    while (isOperator("OR")) {
      take("OR");
      and(depth);
    }
  }
  try {
    or(0);
    if (position !== tokens.length) return "Check the operators, commas, and parentheses in the answer logic.";
    if (parts.some((part) => !references.has(part.id))) return "Include every answer part in the answer logic.";
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "Invalid answer logic.";
  }
}

function NewQuestionForm({ onClose, onSubmit, categories = [] }: Omit<NewQuestionProps, "opened">) {
  const [text, setText] = useState("");
  const [isPublic, setIsPublic] = useState(false);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [internalNotes, setInternalNotes] = useState("");
  const [parts, setParts] = useState<AnswerPart[]>(() => [{ id: crypto.randomUUID(), text: "" }]);
  const [tokens, setTokens] = useState<AnswerToken[]>([]);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const expressionError = logicError(tokens, parts);

  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      setSubmitted(true);
      if (!text.trim() || parts.some((part) => !part.text.trim()) || expressionError || editorError) return;
      onSubmit({
        text: text.trim(), public: isPublic, categoryId,
        answerParts: parts.map((part) => ({ ...part, text: part.text.trim() })),
        answerTokens: tokens, internalNotes: internalNotes.trim(),
      });
      onClose();
    }}>
      <Stack gap="lg">
        <Textarea label="Question" placeholder="What are the three branches of government?"
          autosize minRows={3} withAsterisk value={text}
          onChange={(event) => setText(event.currentTarget.value)}
          error={submitted && !text.trim() ? "Enter a question." : undefined} />
        <Select label="Category" placeholder={categories.length ? "Select a category" : "No categories available"}
          data={categories} value={categoryId} onChange={setCategoryId} searchable clearable />
        <Switch label="Public question" description="Allow this question to be shared publicly."
          checked={isPublic} onChange={(event) => setIsPublic(event.currentTarget.checked)} />
        <Stack gap="sm">
          <div>
            <Text fw={600} size="sm">Answer parts</Text>
            <Text size="sm" c="dimmed">Add each answer or acceptable alternative as a separate part.</Text>
          </div>
          {parts.map((part, index) => (
            <Paper key={part.id} withBorder p="sm" radius="md">
              <Group align="flex-start" wrap="nowrap">
                <Textarea label={partLabel(index)} placeholder="Enter answer text" autosize minRows={1}
                  withAsterisk style={{ flex: 1 }} value={part.text}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setParts((current) => current.map((item) => item.id === part.id ? { ...item, text: value } : item));
                  }}
                  error={submitted && !part.text.trim() ? "Enter answer text." : undefined} />
                <ActionIcon type="button" variant="subtle" color="red" mt="lg"
                  aria-label={`Remove ${partLabel(index)}`} disabled={parts.length === 1}
                  onClick={() => {
                    setParts((current) => current.filter((item) => item.id !== part.id));
                  }}>
                  <IconTrash size={16} aria-hidden="true" />
                </ActionIcon>
              </Group>
            </Paper>
          ))}
          <Button type="button" variant="light" leftSection={<IconPlus size={16} aria-hidden="true" />}
            onClick={() => setParts((current) => [...current, { id: crypto.randomUUID(), text: "" }])}
            style={{ alignSelf: "flex-start" }}>Add answer part</Button>
        </Stack>
        <AnswerLogicEditor
          parts={parts.map((part, index) => ({ ...part, label: partLabel(index) }))}
          error={submitted ? editorError || expressionError : null}
          onChange={(nextTokens, error) => {
            setTokens(nextTokens);
            setEditorError(error);
          }}
        />
        <Textarea label="Internal notes" placeholder="Optional notes for question editors" autosize minRows={2}
          value={internalNotes} onChange={(event) => setInternalNotes(event.currentTarget.value)} />
        <Group justify="flex-end">
          <Button type="button" variant="default" onClick={onClose}>Cancel</Button>
          <Button type="submit">Create question</Button>
        </Group>
      </Stack>
    </form>
  );
}

export function NewQuestion({ opened, onClose, onSubmit, categories }: NewQuestionProps) {
  return (
    <Modal opened={opened} onClose={onClose} title="New question" size="lg">
      {opened && <NewQuestionForm onClose={onClose} onSubmit={onSubmit} categories={categories} />}
    </Modal>
  );
}
