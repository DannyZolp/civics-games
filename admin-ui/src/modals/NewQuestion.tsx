import { useId, useRef, useState } from "react";
import {
  Button,
  Divider,
  Fieldset,
  Grid,
  Group,
  Input,
  Rating,
  Select,
  SimpleGrid,
  Slider,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { IconLock, IconWorld } from "@tabler/icons-react";
import {
  AnswerLogicEditor,
  type AnswerPart,
  type AnswerToken,
} from "../components/AnswerLogicEditor/AnswerLogicEditor";
import {
  questionLevels,
  type Category,
  type QuestionInput,
  type QuestionFieldNotes,
} from "../api/questions";
import { notifications } from "@mantine/notifications";

const difficultyLabels = ["Low", "Medium", "Hard"];
// The shared API enum calls the highest risk level "hard".
const riskLabels = ["Low", "Medium", "High"];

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
    if (!isOperator(value))
      throw new Error(`Expected ${value} in the answer logic.`);
    position += 1;
  }
  function reference(): string {
    const token = tokens[position];
    if (token?.type !== "part")
      throw new Error("Choose an answer part from the suggestions.");
    if (!ids.has(token.partId)) throw new Error("An answer part is missing.");
    position += 1;
    references.add(token.partId);
    return token.partId;
  }
  function primary(depth: number): void {
    if (depth > 100)
      throw new Error("Answer logic has too many nested groups.");
    if (isOperator("ANY")) {
      take("ANY");
      take("(");
      const count = tokens[position];
      if (
        count?.type !== "integer" ||
        !Number.isSafeInteger(count.value) ||
        count.value < 1
      ) {
        throw new Error(
          "ANY requires a positive whole number as its first argument.",
        );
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
      if (unique.size !== members.length)
        throw new Error("Each answer part in ANY must be different.");
      if (count.value > unique.size)
        throw new Error(
          "ANY cannot require more answers than the number of listed parts.",
        );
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
    if (position !== tokens.length)
      return "Check the operators, commas, and parentheses in the answer logic.";
    if (parts.some((part) => !references.has(part.id)))
      return "Include every answer part in the answer logic.";
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "Invalid answer logic.";
  }
}

export function NewQuestion({
  initialValues,
  initialNewCategory = null,
  fieldNotes = {},
  categories,
  onBusyChange,
  submitLabel,
  onSubmit,
  onCreateCategory,
  onCancel,
  onSkip,
}: {
  initialValues?: QuestionInput;
  initialNewCategory?: string | null;
  fieldNotes?: QuestionFieldNotes;
  categories: Category[];
  onBusyChange: (busy: boolean) => void;
  submitLabel: string;
  onSubmit: (question: QuestionInput) => Promise<void>;
  onCreateCategory: (name: string) => Promise<Category>;
  onCancel: () => void;
  onSkip?: () => void;
}) {
  const id = useId();
  const [text, setText] = useState(initialValues?.text ?? "");
  const [isPublic, setIsPublic] = useState(initialValues?.public ?? false);
  const suggestedCategory = initialNewCategory?.trim() || null;
  const existingSuggestion = categories.find(
    ({ name }) =>
      name.trim().toLowerCase() === suggestedCategory?.toLowerCase(),
  );
  const [categoryId, setCategoryId] = useState<string | null>(
    initialValues?.categoryId ?? existingSuggestion?.id ?? null,
  );
  const [pendingCategoryName, setPendingCategoryName] = useState<string | null>(
    initialValues?.categoryId || existingSuggestion ? null : suggestedCategory,
  );
  const [busy, setBusy] = useState(false);
  const [categoryOptions, setCategoryOptions] = useState(categories);
  const pending = useRef(false);
  const [categorySearch, setCategorySearch] = useState("");
  const newCategoryName = categorySearch.trim();
  const canCreateCategory =
    newCategoryName.length > 0 &&
    newCategoryName.toLowerCase() !== pendingCategoryName?.toLowerCase() &&
    !categoryOptions.some(
      (category) =>
        category.name.trim().toLocaleLowerCase() ===
        newCategoryName.toLocaleLowerCase(),
    );
  const [internalNotes, setInternalNotes] = useState(
    initialValues?.internalNotes ?? "",
  );
  const [internalDifficulty, setInternalDifficulty] = useState(
    initialValues?.internalDifficulty ?? "low",
  );
  const [internalDevelopingStoryRisk, setInternalDevelopingStoryRisk] =
    useState(initialValues?.internalDevelopingStoryRisk ?? "low");
  const [parts, setParts] = useState<AnswerPart[]>(() => [
    ...(initialValues?.answer_parts.map(({ id, text }) => ({ id, text })) ??
      []),
    { id: crypto.randomUUID(), text: "" },
  ]);
  const partInputs = useRef(new Map<string, HTMLInputElement>());
  const answerParts = parts.slice(0, -1);
  const [tokens, setTokens] = useState<AnswerToken[]>([]);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const expressionError = logicError(tokens, answerParts);

  function fieldError(field: keyof QuestionInput, validation?: string | null) {
    return (
      [fieldNotes[field], validation].filter(Boolean).join(" ") || undefined
    );
  }

  function setPending(value: boolean) {
    pending.current = value;
    setBusy(value);
    onBusyChange(value);
  }

  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || pending.current) return;
        setSubmitted(true);
        if (
          !text.trim() ||
          answerParts.length === 0 ||
          answerParts.some((part) => !part.text.trim()) ||
          expressionError ||
          editorError ||
          (categoryId !== null &&
            !categoryOptions.some((category) => category.id === categoryId))
        )
          return;
        setPending(true);
        try {
          let savedCategoryId = categoryId;
          if (pendingCategoryName) {
            const category =
              categoryOptions.find(
                ({ name }) =>
                  name.trim().toLowerCase() ===
                  pendingCategoryName.toLowerCase(),
              ) ?? (await onCreateCategory(pendingCategoryName));
            savedCategoryId = category.id;
            setCategoryOptions((current) =>
              current.some(({ id }) => id === category.id)
                ? current
                : [...current, category],
            );
            // Keep the created ID if saving the question fails, so retries reuse it.
            setCategoryId(category.id);
            setPendingCategoryName(null);
          }
          await onSubmit({
            text: text.trim(),
            public: isPublic,
            categoryId: savedCategoryId,
            answer_parts: answerParts.map(({ id, text }) => ({
              id,
              text: text.trim(),
            })),
            answerEvaluationExpression: tokens
              .map((token) =>
                token.type === "part" ? token.partId : token.value,
              )
              .join(" "),
            internalNotes: internalNotes.trim() || null,
            internalDifficulty,
            internalDevelopingStoryRisk,
          });
        } catch (error) {
          notifications.show({
            title: "Unable to save question",
            color: "red",
            autoClose: false,
            message:
              error instanceof Error
                ? error.message
                : "Unable to save the question.",
          });
        } finally {
          setPending(false);
        }
      }}
    >
      <Fieldset disabled={busy} variant="unstyled">
        <Stack gap="lg">
          <TextInput
            label="Question"
            placeholder="What are the three branches of government?"
            withAsterisk
            value={text}
            onChange={(event) => setText(event.currentTarget.value)}
            error={fieldError(
              "text",
              submitted && !text.trim() ? "Enter a question." : undefined,
            )}
          />
          <Input.Wrapper
            id={`${id}-answers`}
            label="Answer"
            labelElement="div"
            withAsterisk
            error={fieldNotes.answer_parts}
            role="group"
            aria-labelledby={`${id}-answers-label`}
            aria-describedby={
              fieldNotes.answer_parts ? `${id}-answers-error` : undefined
            }
          >
            <Stack gap="sm">
              {parts.map((part, index) => (
                <Group align="flex-start" wrap="nowrap" key={part.id}>
                  <TextInput
                    ref={(input) => {
                      if (input) partInputs.current.set(part.id, input);
                      else partInputs.current.delete(part.id);
                    }}
                    label={partLabel(index)}
                    placeholder={
                      index === parts.length - 1
                        ? "Type to add an answer part"
                        : "Enter answer text"
                    }
                    style={{ flex: 1 }}
                    value={part.text}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      if (!value.trim() && index < parts.length - 1) {
                        // Keep keyboard focus in the list when this row disappears.
                        partInputs.current.get(parts[index + 1].id)?.focus();
                        setParts((current) =>
                          current.filter((item) => item.id !== part.id),
                        );
                        return;
                      }
                      setParts((current) => {
                        const next = current.map((item) =>
                          item.id === part.id ? { ...item, text: value } : item,
                        );
                        if (next[next.length - 1].text.trim()) {
                          next.push({ id: crypto.randomUUID(), text: "" });
                        }
                        return next;
                      });
                    }}
                    onKeyDown={(event) => {
                      if (
                        event.key !== "Enter" ||
                        event.nativeEvent.isComposing
                      )
                        return;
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
                      (index < parts.length - 1 || answerParts.length === 0)
                        ? "Enter answer text."
                        : Boolean(fieldNotes.answer_parts)
                    }
                  />
                </Group>
              ))}
            </Stack>
          </Input.Wrapper>
          <AnswerLogicEditor
            initialExpression={initialValues?.answerEvaluationExpression}
            disabled={busy}
            parts={answerParts.map((part, index) => ({
              ...part,
              label: partLabel(index),
            }))}
            error={
              fieldError(
                "answerEvaluationExpression",
                submitted ? editorError || expressionError : null,
              ) ?? null
            }
            onChange={(nextTokens, error) => {
              setTokens(nextTokens);
              setEditorError(error);
            }}
          />

          <Divider label="Metadata" labelPosition="left" />

          <Select
            label="Category"
            placeholder="Search or create a category"
            description={
              pendingCategoryName
                ? "This category will be created when you save the question."
                : undefined
            }
            data={[
              ...categoryOptions.map(({ id, name }) => ({
                value: id,
                label: name,
              })),
              ...(pendingCategoryName
                ? [{ value: "__new_category__", label: pendingCategoryName }]
                : []),
              ...(canCreateCategory
                ? [
                    {
                      value: "__create_category__",
                      label: `Create new category “${newCategoryName}”`,
                    },
                  ]
                : []),
            ]}
            value={pendingCategoryName ? "__new_category__" : categoryId}
            searchValue={categorySearch}
            onSearchChange={setCategorySearch}
            error={fieldError(
              "categoryId",
              submitted &&
                categoryId !== null &&
                !categoryOptions.some((category) => category.id === categoryId)
                ? "Choose an existing category or clear this selection."
                : undefined,
            )}
            onChange={(value) => {
              if (busy || pending.current) return;
              if (value === "__create_category__" && canCreateCategory) {
                setPendingCategoryName(newCategoryName);
                setCategoryId(null);
              } else if (value !== "__new_category__") {
                setPendingCategoryName(null);
                setCategoryId(value);
              }
              setCategorySearch("");
            }}
            filter={({ options, search }) =>
              options.filter(
                (option) =>
                  "label" in option &&
                  option.label
                    .toLocaleLowerCase()
                    .includes(search.trim().toLocaleLowerCase()),
              )
            }
            nothingFoundMessage="No categories found"
            searchable
            clearable
          />
          <Grid>
            <Grid.Col span={4}>
              <Input.Wrapper
                id={`${id}-difficulty`}
                label="Difficulty"
                labelElement="div"
                error={fieldNotes.internalDifficulty}
              >
                <Group gap="sm" mt="xs">
                  <Rating
                    id={`${id}-difficulty`}
                    count={3}
                    fractions={1}
                    size={"lg"}
                    value={questionLevels.indexOf(internalDifficulty) + 1}
                    allowClear={false}
                    readOnly={busy}
                    role="radiogroup"
                    aria-labelledby={`${id}-difficulty-label`}
                    aria-describedby={
                      fieldNotes.internalDifficulty
                        ? `${id}-difficulty-error`
                        : undefined
                    }
                    getSymbolLabel={(value) =>
                      `${Math.max(1, value)} star${value > 1 ? "s" : ""}: ${difficultyLabels[Math.max(0, value - 1)]}`
                    }
                    onChange={(value) => {
                      if (!pending.current)
                        setInternalDifficulty(
                          questionLevels[Math.max(1, value) - 1],
                        );
                    }}
                  />
                  <Text size="sm" c="dimmed">
                    {
                      difficultyLabels[
                        questionLevels.indexOf(internalDifficulty)
                      ]
                    }
                  </Text>
                </Group>
              </Input.Wrapper>
            </Grid.Col>
            <Grid.Col span={8}>
              <Input.Wrapper
                id={`${id}-story-risk`}
                label={`"Developing Story" Risk`}
                labelElement="div"
                error={fieldNotes.internalDevelopingStoryRisk}
              >
                <Slider
                  min={0}
                  max={2}
                  step={1}
                  restrictToMarks
                  marks={riskLabels.map((label, value) => ({ value, label }))}
                  value={questionLevels.indexOf(internalDevelopingStoryRisk)}
                  label={(value) => riskLabels[value]}
                  thumbLabel="Developing story risk"
                  thumbValueText={(value) => riskLabels[value]}
                  thumbProps={{
                    "aria-describedby": fieldNotes.internalDevelopingStoryRisk
                      ? `${id}-story-risk-error`
                      : undefined,
                  }}
                  disabled={busy}
                  mt="md"
                  mb="xl"
                  mx="sm"
                  onChange={(value) => {
                    if (!pending.current)
                      setInternalDevelopingStoryRisk(questionLevels[value]);
                  }}
                />
              </Input.Wrapper>
            </Grid.Col>
          </Grid>
          <Textarea
            label="Notes"
            autosize
            minRows={3}
            value={internalNotes}
            error={fieldNotes.internalNotes}
            onChange={(event) => setInternalNotes(event.currentTarget.value)}
          />
          <Group justify="flex-end">
            <Input.Wrapper
              id={`${id}-visibility`}
              error={fieldNotes.public}
              mr="auto"
            >
              <Button
                id={`${id}-visibility`}
                type="button"
                variant="outline"
                color={
                  fieldNotes.public
                    ? "red"
                    : isPublic
                      ? "teal.6"
                      : "var(--mantine-color-dimmed)"
                }
                aria-invalid={Boolean(fieldNotes.public)}
                aria-describedby={
                  fieldNotes.public ? `${id}-visibility-error` : undefined
                }
                aria-pressed={isPublic}
                onClick={() => setIsPublic((current) => !current)}
                leftSection={
                  isPublic ? (
                    <IconWorld size={18} aria-hidden="true" />
                  ) : (
                    <IconLock size={18} aria-hidden="true" />
                  )
                }
              >
                {isPublic ? "Public" : "Private"}
              </Button>
            </Input.Wrapper>
            <Button type="button" variant="default" onClick={onCancel}>
              Cancel
            </Button>
            {onSkip && (
              <Button
                type="button"
                variant="default"
                onClick={() => {
                  if (!pending.current) onSkip();
                }}
              >
                Skip question
              </Button>
            )}
            <Button type="submit" loading={busy}>
              {submitLabel}
            </Button>
          </Group>
        </Stack>
      </Fieldset>
    </form>
  );
}
