import type { Question } from "@/types/questions";
import type { ImportQuestionReviewProps } from "@/types/import-question";
import type { ImportProgress } from "@/types/question-import";
import { useEffect, useRef, useState } from "react";
import { Alert, Button, Group, Loader, Progress, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { writeJson } from "@/api/questions";
import {
  csvQuestionSources,
  prepareQuestion,
  QuestionImportQueue,
} from "@/api/question-import";
import { ImportQuestionForm } from "./ImportQuestionForm";

export function ImportQuestionReview({
  source,
  categories,
  onCreateCategory,
  onSaved,
  onBusyChange,
  onCancel,
}: ImportQuestionReviewProps) {
  const file = source instanceof File ? source : null;
  const [sources, setSources] = useState<string[] | null>(() =>
    typeof source === "string" ? [source.trim()] : null,
  );
  const [progress, setProgress] = useState<ImportProgress | null>(() =>
    typeof source === "string" ? { index: 0, skipped: 0 } : null,
  );
  const [categoryOptions, setCategoryOptions] = useState(categories);
  const queue = useRef<QuestionImportQueue | null>(null);

  useEffect(() => {
    let active = true;
    if (typeof source === "string") {
      const rows = [source.trim()];
      queue.current = new QuestionImportQueue(rows, prepareQuestion, setProgress);
      queue.current.start();
    } else {
      void source.text()
        .then((text) => {
          if (active) setSources(csvQuestionSources(text));
        })
        .catch((error: unknown) => {
          if (active)
            notifications.show({
              title: "Unable to read CSV",
              color: "red",
              autoClose: false,
              message:
                error instanceof Error ? error.message : "Choose a valid CSV file.",
            });
        });
    }
    return () => {
      active = false;
      queue.current?.stop();
      queue.current = null;
    };
  }, [source]);

  function start(rows: string[] | null) {
    if (queue.current || !rows?.length || !rows[0]) return;
    setProgress({ index: 0, skipped: 0 });
    queue.current = new QuestionImportQueue(rows, prepareQuestion, setProgress);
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
      {!progress && file && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            start(sources);
          }}
        >
          <Stack>
            <Group justify="flex-end">
              <Button variant="default" onClick={onCancel}>
                Cancel
              </Button>
              <Button type="submit" disabled={!sources?.length}>
                Start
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
              <ImportQuestionForm
                key={processed}
                initialValues={draft.input}
                initialNewCategory={draft.newCategory}
                fieldNotes={draft.notes}
                categories={categoryOptions}
                onCancel={onCancel}
                onSkip={skip}
                onBusyChange={onBusyChange}
                onCreateCategory={async (name: string) => {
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
