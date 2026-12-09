import { QuestionNotesEditor } from "@/components/QuestionNotesEditor";
import type { QuestionInput } from "@/types/questions";
import { useAnswerFields } from "../useAnswerFields";
import type { ImportQuestionFormProps } from "@/types/import-question";
import { useId, useRef, useState } from "react";
import {
  Button,
  Divider,
  Fieldset,
  Grid,
  Group,
  Input,
  Rating,
  Slider,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { QuestionVisibilityButton } from "../QuestionVisibilityButton";
import { useQuestionCategory } from "../useQuestionCategory";
import { notifications } from "@mantine/notifications";
import { questionLevels } from "@/types/questions";

const difficultyLabels = ["Low", "Medium", "Hard"];
// The shared API enum calls the highest risk level "hard".
const riskLabels = ["Low", "Medium", "High"];

export function ImportQuestionForm({
  submitLabel = "Save question",
  initialValues,
  initialNewCategory = null,
  fieldNotes = {},
  categories,
  onSubmit,
  onCreateCategory,
  onCancel,
  onSkip,
}: ImportQuestionFormProps) {
  const id = useId();
  const [text, setText] = useState(initialValues?.text ?? "");
  const [isPublic, setIsPublic] = useState(initialValues?.public ?? false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [submitted, setSubmitted] = useState(false);
  const category = useQuestionCategory({
    categories,
    initialCategoryId: initialValues?.categoryId,
    initialNewCategory,
    note: fieldNotes.categoryId,
    showErrors: submitted,
    isSaving: () => busy || pending.current,
  });
  const [internalNotes, setInternalNotes] = useState(initialValues?.internalNotes ?? "");
  const [internalDifficulty, setInternalDifficulty] = useState(
    initialValues?.internalDifficulty ?? "low",
  );
  const [internalDevelopingStoryRisk, setInternalDevelopingStoryRisk] = useState(
    initialValues?.internalDevelopingStoryRisk ?? "low",
  );
  const answers = useAnswerFields(initialValues, fieldNotes, submitted, busy);
  const values: QuestionInput = {
    text: text.trim(),
    public: isPublic,
    categoryId: category.id,
    ...answers.values,
    internalNotes: internalNotes.trim() ? internalNotes : null,
    internalDifficulty,
    internalDevelopingStoryRisk,
  };
  const invalidSteps = [!text.trim(), answers.invalid, category.invalid];

  function fieldError(field: keyof QuestionInput, validation?: string | null) {
    return [fieldNotes[field], validation].filter(Boolean).join(" ") || undefined;
  }

  function setPending(value: boolean) {
    pending.current = value;
    setBusy(value);
  }

  const sections = [
    {
      value: "question",
      label: "Question",
      content: (
        <>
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
        </>
      ),
    },
    {
      value: "answers",
      label: "Answers",
      content: answers.fields,
    },
    {
      value: "metadata",
      label: "Metadata",
      content: (
        <Stack gap="lg">
          {category.field}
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
                      fieldNotes.internalDifficulty ? `${id}-difficulty-error` : undefined
                    }
                    getSymbolLabel={(value) =>
                      `${Math.max(1, value)} star${value > 1 ? "s" : ""}: ${difficultyLabels[Math.max(0, value - 1)]}`
                    }
                    onChange={(value) => {
                      if (!pending.current)
                        setInternalDifficulty(questionLevels[Math.max(1, value) - 1]);
                    }}
                  />
                  <Text size="sm" c="dimmed">
                    {difficultyLabels[questionLevels.indexOf(internalDifficulty)]}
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
                  marks={riskLabels.map((label, value) => ({
                    value,
                    label,
                  }))}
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
          <QuestionNotesEditor
            value={internalNotes}
            onChange={setInternalNotes}
            error={fieldNotes.internalNotes}
            disabled={busy}
          />
        </Stack>
      ),
    },
  ];

  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || pending.current) return;
        setSubmitted(true);
        const invalidStep = invalidSteps.findIndex(Boolean);
        if (invalidStep !== -1) {
          return;
        }
        setPending(true);
        try {
          const categoryId = await category.resolveId(onCreateCategory);
          await onSubmit({ ...values, categoryId });
        } catch (error) {
          notifications.show({
            title: "Unable to save question",
            color: "red",
            autoClose: false,
            message:
              error instanceof Error ? error.message : "Unable to save the question.",
          });
        } finally {
          setPending(false);
        }
      }}
    >
      <Fieldset disabled={busy} variant="unstyled">
        <Stack gap="lg">
          {/* Keep the editor mounted, including its unfinished text and undo history. */}
          {sections.map((section, index) => (
            <div key={section.value}>
              {index === 2 && <Divider label="Metadata" labelPosition="left" mb="lg" />}
              {section.content}
            </div>
          ))}
          <Group justify="flex-end">
            <QuestionVisibilityButton
              id={`${id}-visibility`}
              isPublic={isPublic}
              error={fieldNotes.public}
              onToggle={() => setIsPublic((value) => !value)}
            />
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
            <Button
              type="button"
              variant="default"
              onClick={() => {
                if (!pending.current) onCancel();
              }}
            >
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              {submitLabel}
            </Button>
          </Group>
        </Stack>
      </Fieldset>
    </form>
  );
}
