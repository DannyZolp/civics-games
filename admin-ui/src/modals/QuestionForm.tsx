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
  Slider,
  Stack,
  Stepper,
  Tabs,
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

function serializeQuestionValues(question: QuestionInput): string {
  return JSON.stringify({
    text: question.text.trim(),
    public: question.public,
    categoryId: question.categoryId,
    answer_parts: question.answer_parts.map(({ id, text }) => ({
      id,
      text: text.trim(),
    })),
    answerEvaluationExpression: question.answerEvaluationExpression
      .replace(/\s+/g, "")
      .toUpperCase(),
    internalNotes: question.internalNotes?.trim() || null,
    internalDifficulty: question.internalDifficulty,
    internalDevelopingStoryRisk: question.internalDevelopingStoryRisk,
  });
}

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

export type QuestionFormProps = {
  layout?: "single-page" | "stepper" | "tabs";
  submitLabel?: string;
  initialValues?: QuestionInput;
  initialNewCategory?: string | null;
  fieldNotes?: QuestionFieldNotes;
  categories: Category[];
  onBusyChange: (busy: boolean) => void;
  onSubmit: (question: QuestionInput) => Promise<void>;
  onCreateCategory: (name: string) => Promise<Category>;
  onCancel: () => void;
  onSkip?: () => void;
};

export function QuestionForm({
  layout = "single-page",
  submitLabel = "Create Question",
  initialValues,
  initialNewCategory = null,
  fieldNotes = {},
  categories,
  onBusyChange,
  onSubmit,
  onCreateCategory,
  onCancel,
  onSkip,
}: QuestionFormProps) {
  const id = useId();
  const isStepper = layout === "stepper";
  const isTabbed = layout === "tabs";
  const isSectioned = isStepper || isTabbed;
  const [activeStep, setActiveStep] = useState(0);
  const [attemptedSteps, setAttemptedSteps] = useState<boolean[]>([]);
  const panels = useRef<(HTMLDivElement | null)[]>([]);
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
  const [submitted, setSubmitted] = useState(false);
  const values: QuestionInput = {
    text: text.trim(),
    public: isPublic,
    categoryId,
    answer_parts: answerParts.map(({ id, text }) => ({ id, text: text.trim() })),
    // Use the original expression until the mounted editor reports its tokens.
    answerEvaluationExpression:
      multipart && tokens === null
        ? (editorInitialExpression ?? "")
        : answerTokens
            .map((token) => (token.type === "part" ? token.partId : token.value))
            .join(" "),
    internalNotes: internalNotes.trim() || null,
    internalDifficulty,
    internalDevelopingStoryRisk,
  };
  const unchanged =
    isTabbed &&
    initialValues !== undefined &&
    !pendingCategoryName &&
    !editorError &&
    serializeQuestionValues(values) === serializeQuestionValues(initialValues);
  const expressionError = logicError(answerTokens, answerParts);
  const invalidSteps = [
    !text.trim(),
    answerParts.length === 0 ||
      answerParts.some((part) => !part.text.trim()) ||
      Boolean(expressionError || (multipart && editorError)),
    categoryId !== null &&
      !categoryOptions.some((category) => category.id === categoryId),
  ];
  const showErrors = (step: number) =>
    isStepper ? attemptedSteps[step] : submitted;

  function restoreSingleAnswer(answer: AnswerPart) {
    setParts([answer]);
    setMultipart(false);
    setTokens([{ type: "part", partId: answer.id }]);
    setEditorError(null);
    requestAnimationFrame(() => {
      partInputs.current.get(answer.id)?.focus();
    });
  }

  function goToStep(step: number, focusError = false) {
    if (busy || pending.current) return;
    setActiveStep(step);
    requestAnimationFrame(() => {
      const panel = panels.current[step];
      const invalid = focusError
        ? panel?.querySelector<HTMLElement>(
            'input[aria-invalid="true"], textarea[aria-invalid="true"], [contenteditable="true"][aria-invalid="true"]',
          )
        : null;
      const firstInput = panel?.querySelector<HTMLElement>(
        'input:not([type="hidden"]), textarea, [contenteditable="true"]',
      );
      (invalid ?? firstInput)?.focus();
    });
  }

  function nextStep() {
    if (busy || pending.current) return;
    setAttemptedSteps((current) => {
      const next = [...current];
      next[activeStep] = true;
      return next;
    });
    goToStep(
      invalidSteps[activeStep] ? activeStep : activeStep + 1,
      invalidSteps[activeStep],
    );
  }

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

  const visibilityControl = (
    <Input.Wrapper id={`${id}-visibility`} error={fieldNotes.public} mr="auto">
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
  );

  const sections = [
    {
      value: "question",
      label: "Question",
      content: (
        <>
          {isSectioned ? (
            <Textarea
              label="Question"
              placeholder="What are the three branches of government?"
              withAsterisk
              autosize
              minRows={3}
              data-autofocus
              value={text}
              onChange={(event) => setText(event.currentTarget.value)}
              error={fieldError(
                "text",
                showErrors(0) && !text.trim()
                  ? "Enter a question."
                  : undefined,
              )}
            />
          ) : (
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
          )}
        </>
      ),
    },
    {
      value: "answers",
      label: "Answers",
      content: (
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
                    label={multipart ? undefined : "Answer"}
                    aria-label={multipart ? partLabel(index) : undefined}
                    withAsterisk={!multipart}
                    variant={
                      multipart && index >= 2 && index === parts.length - 1
                        ? "filled"
                        : "default"
                    }
                    placeholder={
                      multipart ? partLabel(index) : "Enter answer text"
                    }
                    style={{ flex: 1 }}
                    value={part.text}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      if (
                        multipart &&
                        !value.trim() &&
                        index < parts.length - 1
                      ) {
                        const remainingParts = parts.filter(
                          (item) => item.id !== part.id,
                        );
                        const remainingAnswers = remainingParts.slice(
                          0,
                          -1,
                        );
                        if (remainingAnswers.length <= 1) {
                          const answer =
                            remainingAnswers[0] ?? remainingParts[0];
                          restoreSingleAnswer(answer);
                          return;
                        }
                        // Keep keyboard focus in the list when this row disappears.
                        partInputs.current
                          .get(parts[index + 1].id)
                          ?.focus();
                        setParts(remainingParts);
                        return;
                      }
                      setParts((current) => {
                        const next = current.map((item) =>
                          item.id === part.id
                            ? { ...item, text: value }
                            : item,
                        );
                        if (
                          multipart &&
                          next[next.length - 1].text.trim()
                        ) {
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
                      showErrors(1) &&
                      !part.text.trim() &&
                      (!multipart ||
                        index < parts.length - 1 ||
                        answerParts.length === 0)
                        ? "Enter answer text."
                        : Boolean(fieldNotes.answer_parts)
                    }
                  />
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
                  if (busy || pending.current) return;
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
                  fieldError(
                    "answerEvaluationExpression",
                    showErrors(1) ? editorError || expressionError : null,
                  ) ?? null
                }
                onChange={(nextTokens, error) => {
                  setTokens(nextTokens);
                  setEditorError(error);
                }}
              />
            </>
          )}
        </Stack>
      ),
    },
    {
      value: "metadata",
      label: "Metadata",
      content: (
        <Stack gap="lg">
          <Select
            label="Category"
            placeholder="Search or create a category"
            data={[
              ...categoryOptions.map(({ id, name }) => ({
                value: id,
                label: name,
              })),
              ...(pendingCategoryName
                ? [
                    {
                      value: "__new_category__",
                      label: pendingCategoryName,
                    },
                  ]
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
              showErrors(2) &&
                categoryId !== null &&
                !categoryOptions.some(
                  (category) => category.id === categoryId,
                )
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
            <Grid.Col span={isSectioned ? { base: 12, xs: 4 } : 4}>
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
            <Grid.Col span={isSectioned ? { base: 12, xs: 8 } : 8}>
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
                  marks={riskLabels.map((label, value) => ({
                    value,
                    label,
                  }))}
                  value={questionLevels.indexOf(
                    internalDevelopingStoryRisk,
                  )}
                  label={(value) => riskLabels[value]}
                  thumbLabel="Developing story risk"
                  thumbValueText={(value) => riskLabels[value]}
                  thumbProps={{
                    "aria-describedby":
                      fieldNotes.internalDevelopingStoryRisk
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
            onChange={(event) =>
              setInternalNotes(event.currentTarget.value)
            }
          />
          {isSectioned && <Group>{visibilityControl}</Group>}
        </Stack>
      ),
    },
  ];

  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || pending.current || unchanged) return;
        if (isStepper && activeStep < 2) {
          nextStep();
          return;
        }
        setSubmitted(true);
        if (isStepper) setAttemptedSteps([true, true, true]);
        const invalidStep = invalidSteps.findIndex(Boolean);
        if (invalidStep !== -1) {
          if (isSectioned) goToStep(invalidStep, true);
          return;
        }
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
            ...values,
            categoryId: savedCategoryId,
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
          {isStepper && (
            <Stepper
              active={activeStep}
              size="sm"
              labelPosition="bottom"
              allowNextStepsSelect={false}
              onStepClick={(step) => {
                if (step < activeStep) goToStep(step);
              }}
            >
              <Stepper.Step label="Question" disabled={busy} />
              <Stepper.Step label="Answers" disabled={busy} />
              <Stepper.Step label="Metadata" disabled={busy} />
            </Stepper>
          )}
          {isStepper && activeStep > 0 && (
            <Text
              c="dimmed"
              size="sm"
              ta={"center"}
              style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
            >
              {text}
            </Text>
          )}
          {/* Keep the editor mounted, including its unfinished text and undo history. */}
          {isTabbed ? (
            <Tabs
              value={sections[activeStep].value}
              onChange={(value) => {
                const index = sections.findIndex(
                  (section) => section.value === value,
                );
                if (index !== -1 && !pending.current) setActiveStep(index);
              }}
              keepMounted
              keepMountedMode="display-none"
            >
              <Tabs.List grow aria-label="Question sections">
                {sections.map((section, index) => (
                  <Tabs.Tab
                    key={section.value}
                    value={section.value}
                    disabled={busy}
                    color={submitted && invalidSteps[index] ? "red" : undefined}
                  >
                    {section.label}
                  </Tabs.Tab>
                ))}
              </Tabs.List>
              {sections.map((section, index) => (
                <Tabs.Panel
                  key={section.value}
                  value={section.value}
                  pt="lg"
                  ref={(node) => {
                    panels.current[index] = node;
                  }}
                >
                  {section.content}
                </Tabs.Panel>
              ))}
            </Tabs>
          ) : (
            sections.map((section, index) => (
              <div
                key={section.value}
                ref={(node) => {
                  panels.current[index] = node;
                }}
                hidden={isStepper && activeStep !== index}
              >
                {!isStepper && index === 2 && (
                  <Divider label="Metadata" labelPosition="left" mb="lg" />
                )}
                {section.content}
              </div>
            ))
          )}
          <Group justify="flex-end">
            {!isSectioned && visibilityControl}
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
            {!isStepper && (
              <Button
                type="button"
                variant="default"
                onClick={() => {
                  if (!pending.current) onCancel();
                }}
              >
                Cancel
              </Button>
            )}
            {isStepper && activeStep > 0 && (
              <Button
                type="button"
                variant="default"
                onClick={() => goToStep(activeStep - 1)}
              >
                Back
              </Button>
            )}
            <Button type="submit" loading={busy} disabled={unchanged}>
              {isStepper && activeStep < 2 ? "Next" : submitLabel}
            </Button>
          </Group>
        </Stack>
      </Fieldset>
    </form>
  );
}
