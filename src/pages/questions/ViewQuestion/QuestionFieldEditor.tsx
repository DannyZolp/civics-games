import { useEffect, useId, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useQuestionHref } from "../useQuestionHref";
import { categoryChoices, filterTopicOptions } from "../topicPath";
import classes from "./ViewQuestion.module.css";
import {
  Button,
  Fieldset,
  Group,
  Input,
  Popover,
  Rating,
  Select,
  SimpleGrid,
  Slider,
  Stack,
  Switch,
  Text,
  Textarea,
  VisuallyHidden,
} from "@mantine/core";
import { IconLock, IconWorld } from "@tabler/icons-react";
import { notifications } from "@mantine/notifications";
import { createCategory } from "@/api/questions/categories";
import { questionLevels, type Category, type Question } from "@/types/questions";
import { useAnswerFields } from "../useAnswerFields";
import { questionHasValues, type QuestionAutosave } from "./QuestionAutosave";

export function QuestionContentEditor({
  question,
  edits,
}: {
  question: Question;
  edits: QuestionAutosave;
}) {
  const [answerBase, setAnswerBase] = useState(question);
  const [draftText, setDraftText] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const fields = useAnswerFields(answerBase, {}, true, saving);
  const text = draftText ?? question.text;
  const [, navigate] = useLocation();
  const href = useQuestionHref();
  async function finish() {
    if (!text.trim() || fields.invalid || saving) return;
    setSaving(true);
    if (!questionHasValues(answerBase, fields.values)) {
      edits.change("answers", fields.values, 0, {
        answer_parts: answerBase.answer_parts,
        answerEvaluationExpression: answerBase.answerEvaluationExpression,
      });
      setAnswerBase({ ...answerBase, ...fields.values });
    }
    const saved = await edits.savePending();
    if (!mounted.current) return;
    if (saved) navigate(href(question.id));
    else setSaving(false);
  }
  return (
    <>
      <Group align="flex-start" wrap="nowrap">
        <div style={{ flex: 1, minWidth: 0 }}>
          <VisuallyHidden component="h1">Edit question</VisuallyHidden>
          <Textarea
            aria-label="Question"
            required
            autosize
            variant="unstyled"
            classNames={{ input: classes.headingInput }}
            readOnly={saving}
            value={text}
            error={!text.trim() ? "Enter a question." : undefined}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setDraftText(value);
              if (value.trim())
                edits.change("text", { text: value.trim() }, 450, {
                  text: question.text,
                });
            }}
            onBlur={() => {
              edits.flush("text");
              if (text.trim()) setDraftText(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setDraftText(null);
                event.currentTarget.blur();
              }
            }}
          />
        </div>
        <Button
          onClick={finish}
          loading={saving}
          disabled={fields.invalid || !text.trim()}
        >
          Done
        </Button>
      </Group>
      <Fieldset disabled={saving} variant="unstyled">
        {fields.fields}
      </Fieldset>
    </>
  );
}

export function QuestionMetadata({
  question,
  categories,
  edits,
  onCategoryCreated,
}: {
  question: Question;
  categories: Category[];
  edits: QuestionAutosave;
  onCategoryCreated: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [search, setSearch] = useState("");
  const [created, setCreated] = useState<Category[]>([]);
  const [creating, setCreating] = useState<string | null>(null);
  const categoryRequest = useRef(0);
  const confirmationLabel = useId();
  const visibility = useRef<HTMLInputElement>(null);
  const visibilityError = edits.read().errors.some((error) => error.field === "public");
  const options = [
    ...categories,
    ...created.filter((item) => !categories.some((category) => category.id === item.id)),
  ];
  const name = search.trim();
  const choices = categoryChoices(options, name);

  function dismissConfirmation() {
    setConfirming(false);
    visibility.current?.focus();
  }
  function changeVisibility(makePublic: boolean) {
    if (makePublic === question.public) return;
    if (makePublic) setConfirming(true);
    else {
      setConfirming(false);
      edits.change("public", { public: false });
    }
  }
  return (
    <Stack
      gap="md"
      onKeyDown={(event) => {
        if (event.key === "Escape" && event.target instanceof HTMLElement)
          event.target.blur();
      }}
    >
      <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md">
        <Select
          label="Category"
          searchable
          clearable
          placeholder="Search or create a category"
          filter={filterTopicOptions}
          searchValue={search}
          onSearchChange={setSearch}
          value={creating ? "creating" : question.categoryId}
          data={[
            ...choices.data,
            ...(creating ? [{ value: "creating", label: creating }] : []),
            ...(choices.canCreate && name !== creating
              ? [{ value: "create", label: `Create new category “${name}”` }]
              : []),
          ]}
          onChange={async (value) => {
            if (value === "creating") return;
            const request = ++categoryRequest.current;
            setCreating(value === "create" ? name : null);
            if (value !== "create") {
              edits.change("categoryId", { categoryId: value });
              return;
            }
            try {
              const category = await createCategory(name);
              setCreated((all) => [...all, category]);
              void onCategoryCreated();
              if (request === categoryRequest.current)
                edits.change("categoryId", { categoryId: category.id }, 0, {
                  categoryId: question.categoryId,
                });
            } catch (error) {
              notifications.show({
                color: "red",
                title: "Could not create category",
                message: error instanceof Error ? error.message : "Try again.",
              });
            } finally {
              if (request === categoryRequest.current) setCreating(null);
            }
          }}
        />
        <Input.Wrapper label="Visibility" labelElement="div">
          <Popover
            opened={confirming}
            onDismiss={dismissConfirmation}
            trapFocus
            returnFocus
            position="bottom-start"
            withArrow
          >
            <Popover.Target>
              <Switch
                ref={visibility}
                aria-label="Public visibility"
                size="lg"
                mt={4}
                color="teal"
                checked={question.public}
                onChange={(event) => changeVisibility(event.currentTarget.checked)}
                thumbIcon={
                  question.public ? (
                    <IconWorld size={15} color="var(--mantine-color-teal-8)" />
                  ) : (
                    <IconLock size={15} color="var(--mantine-color-gray-7)" />
                  )
                }
                onLabel={<IconLock size={13} />}
                offLabel={<IconWorld size={13} />}
                label={
                  <Text span size="sm">
                    {question.public ? "Public" : "Private"}
                    {visibilityError && " (unsaved)"}
                  </Text>
                }
                onKeyDown={(event) => {
                  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                    event.preventDefault();
                    changeVisibility(event.key === "ArrowRight");
                  }
                }}
              />
            </Popover.Target>
            <Popover.Dropdown aria-labelledby={confirmationLabel}>
              <Text id={confirmationLabel} size="sm">
                Are you sure you want to make this visible?
              </Text>
              <Group gap="xs" mt="sm">
                <Button
                  size="xs"
                  variant="default"
                  data-autofocus
                  onClick={dismissConfirmation}
                >
                  Cancel
                </Button>
                <Button
                  size="xs"
                  color="red"
                  onClick={() => {
                    edits.change("public", { public: true });
                    dismissConfirmation();
                  }}
                >
                  Make public
                </Button>
              </Group>
            </Popover.Dropdown>
          </Popover>
        </Input.Wrapper>
        <Input.Wrapper label="Difficulty" labelElement="div">
          <Group gap="xs">
            <Rating
              role="radiogroup"
              aria-label="Difficulty"
              count={3}
              fractions={1}
              size="lg"
              allowClear={false}
              value={questionLevels.indexOf(question.internalDifficulty) + 1}
              getSymbolLabel={(value) =>
                ["Low", "Medium", "Hard"][Math.max(0, value - 1)]
              }
              onChange={(value) =>
                edits.change("internalDifficulty", {
                  internalDifficulty: questionLevels[Math.max(1, value) - 1],
                })
              }
            />
            <Text size="sm" c="dimmed" tt="capitalize">
              {question.internalDifficulty}
            </Text>
          </Group>
        </Input.Wrapper>
        <Input.Wrapper label="Developing story risk" labelElement="div">
          <Slider
            min={0}
            max={2}
            step={1}
            restrictToMarks
            thumbLabel="Developing story risk"
            marks={["Low", "Medium", "High"].map((label, value) => ({ label, value }))}
            label={(value) => ["Low", "Medium", "High"][value]}
            thumbValueText={(value) => ["Low", "Medium", "High"][value]}
            value={questionLevels.indexOf(question.internalDevelopingStoryRisk)}
            mt="sm"
            mb="lg"
            mx="xs"
            onChange={(value) =>
              edits.change("internalDevelopingStoryRisk", {
                internalDevelopingStoryRisk: questionLevels[value],
              })
            }
          />
        </Input.Wrapper>
      </SimpleGrid>
    </Stack>
  );
}
