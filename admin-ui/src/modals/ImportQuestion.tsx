import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  FileInput,
  Group,
  Loader,
  Progress,
  Stack,
  Text,
  Textarea,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { writeJson, type Category, type Question } from "../api/questions";
import {
  csvQuestionSources,
  prepareQuestion,
  QuestionImportQueue,
  type ImportProgress,
} from "../api/question-import";
import { NewQuestion } from "./NewQuestion";

export function ImportQuestion({
  categories,
  onCreateCategory,
  onSaved,
  onBusyChange,
  onCancel,
}: {
  categories: Category[];
  onCreateCategory: (name: string) => Promise<Category>;
  onSaved: () => void;
  onBusyChange: (busy: boolean) => void;
  onCancel: () => void;
}) {
  const [markdown, setMarkdown] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [sources, setSources] = useState<string[] | null>(null);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [categoryOptions, setCategoryOptions] = useState(categories);
  const queue = useRef<QuestionImportQueue | null>(null);
  const selection = useRef(0);
  useEffect(
    () => () => {
      selection.current += 1;
      queue.current?.stop();
    },
    [],
  );

  async function selectFile(file: File | null) {
    const version = ++selection.current;
    setFile(file);
    setSources(null);
    if (!file) return;
    try {
      const rows = csvQuestionSources(await file.text());
      if (selection.current === version) setSources(rows);
    } catch (error) {
      if (selection.current === version)
        notifications.show({
          title: "Unable to read CSV",
          color: "red",
          autoClose: false,
          message:
            error instanceof Error ? error.message : "Choose a valid CSV file.",
        });
    }
  }

  function start() {
    if (queue.current) return;
    const rows = file ? sources : [markdown.trim()];
    if (!rows?.length || !rows[0]) return;
    setSources(rows);
    setProgress({ index: 0, skipped: 0 });
    queue.current = new QuestionImportQueue(rows, prepareQuestion, (progress) => {
      const category = progress.result?.draft?.category;
      if (category)
        setCategoryOptions((current) =>
          current.some(({ id }) => id === category.id)
            ? current
            : [...current, category],
        );
      setProgress(progress);
    });
    queue.current.start();
  }

  const total = sources?.length ?? 0;
  const processed = progress?.index ?? 0;
  const skipped = progress?.skipped ?? 0;
  const imported = processed - skipped;
  const draft = progress?.result?.draft;
  const complete = progress !== null && processed === total;

  function skip() {
    queue.current?.skip(processed);
  }

  return (
    <Stack>
      {!progress && (
        <FileInput
          label="Upload a CSV of questions"
          description="Use one question per row, with column headers in the first row."
          placeholder="Choose a CSV file"
          accept=".csv,text/csv"
          value={file}
          onChange={(file) => void selectFile(file)}
          clearable
          clearButtonProps={{ "aria-label": "Remove CSV file" }}
        />
      )}
      {file && (
        <Stack gap="xs">
          <Text size="sm">{file.name}</Text>
          <Text size="sm" role="status">
            {imported} imported · {skipped} skipped · {total} total
          </Text>
          <Progress
            value={total ? (processed / total) * 100 : 0}
            aria-label="Import progress"
            aria-valuetext={`${processed} of ${total} questions processed: ${imported} imported, ${skipped} skipped`}
          />
          {!progress && (
            <Text size="sm" c="dimmed">
              Start to prepare drafts. Review and save each question to import
              it.
            </Text>
          )}
        </Stack>
      )}
      {!progress && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            start();
          }}
        >
          <Stack>
            {!file && (
              <>
                <Text size="sm">
                  Or type one question and its answers below. AI will prepare a
                  draft for you to review before saving.
                </Text>
                <Textarea
                  label="Source text or Markdown"
                  value={markdown}
                  onChange={(event) => setMarkdown(event.currentTarget.value)}
                  minRows={8}
                  autosize
                  required
                />
              </>
            )}
            <Group justify="flex-end">
              <Button variant="default" onClick={onCancel}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={file ? !sources : !markdown.trim()}
              >
                {file ? "Start" : "Prepare draft"}
              </Button>
            </Group>
          </Stack>
        </form>
      )}
      {progress && !complete && (
        <>
          <Text fw={600}>
            Review question {processed + 1} of {total}
          </Text>
          {progress.result?.error ? (
            <Alert
              color="red"
              title={`Could not prepare question ${processed + 1}`}
            >
              <Stack gap="xs">
                <Text size="sm">{progress.result.error}</Text>
                <Button variant="light" onClick={() => queue.current?.retry()}>
                  Retry this question
                </Button>
              </Stack>
            </Alert>
          ) : !draft ? (
            <Group role="status">
              <Loader size="sm" />
              <Text>Preparing this question…</Text>
            </Group>
          ) : null}
          {draft ? (
            <>
              <NewQuestion
                key={processed}
                initialValues={draft.input}
                fieldNotes={draft.notes}
                categories={categoryOptions}
                submitLabel="Save question"
                onCancel={onCancel}
                onSkip={skip}
                onBusyChange={onBusyChange}
                onCreateCategory={async (name) => {
                  const category = await onCreateCategory(name);
                  setCategoryOptions((current) => [...current, category]);
                  return category;
                }}
                onSubmit={async (input) => {
                  const saved = await writeJson<Question[]>(
                    "/questions",
                    "POST",
                    [input],
                  );
                  if (!saved.length)
                    throw new Error(
                      "The question was not saved. Please try again.",
                    );
                  onSaved();
                  queue.current?.advance();
                  if (!file) onCancel();
                }}
              />
            </>
          ) : (
            <Group justify="flex-end">
              <Button variant="default" onClick={onCancel}>
                Cancel import
              </Button>
              <Button variant="default" onClick={skip}>
                Skip question
              </Button>
            </Group>
          )}
        </>
      )}
      {complete && (
        <>
          <Text>
            Import complete: {imported} imported, {skipped} skipped.
          </Text>
          <Group justify="flex-end">
            <Button onClick={onCancel}>Done</Button>
          </Group>
        </>
      )}
    </Stack>
  );
}
