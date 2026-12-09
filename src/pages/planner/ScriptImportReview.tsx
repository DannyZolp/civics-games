import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  Checkbox,
  Group,
  Loader,
  Modal,
  Paper,
  Progress,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import {
  commitImportedScript,
  parseJudgeScript,
  matchScriptQuestions,
  type ScriptDraft,
} from "@/api/planner/scriptQuestions";
import { listCategories } from "@/api/questions/categories";
import type { Category, QuestionInput } from "@/types/questions";
import { ImportQuestionForm } from "../questions/ImportQuestion/ImportQuestionForm";
import { prepareQuestion } from "../questions/ImportQuestion/questionImportQueue";
import { promptKey, scriptEntries, type ReviewRow } from "./scriptReview";

type Props = {
  id: string;
  name: string;
  parentId: string | null;
  text: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
};

export function ScriptImportReview({
  id,
  name,
  parentId,
  text,
  onClose,
  onSaved,
}: Props) {
  const [attempt, setAttempt] = useState(0);
  const [pairs, setPairs] = useState<string[]>();
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [started, setStarted] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [newTopics, setNewTopics] = useState<Category[]>([]);
  const prepared = useRef(new Map<number, ScriptDraft>());
  const loaded = useRef(0);
  const saving = useRef(false);

  useEffect(() => {
    if (pairs) return;
    const controller = new AbortController();
    void parseJudgeScript(text, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setPairs(result);
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : "Unable to read script.");
      });
    return () => controller.abort();
  }, [text, pairs, attempt]);

  useEffect(() => {
    if (!started) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function prepare() {
      const topics = await listCategories(signal);
      signal.throwIfAborted();
      setCategories(topics);
      if (!pairs) return;
      // Publish each batch as it becomes available so review can begin immediately.
      while (loaded.current < pairs.length) {
        const offset = loaded.current;
        const batch = pairs.slice(offset, offset + 3);
        const drafts = await Promise.all(
          batch.map(async (pair, i) => {
            const cached = prepared.current.get(offset + i);
            if (cached) return cached;
            const input = await prepareQuestion(pair, signal);
            signal.throwIfAborted();
            const draft = { ...input, isBackup: pair.startsWith("**Backup question**") };
            prepared.current.set(offset + i, draft);
            return draft;
          }),
        );
        const matches = await matchScriptQuestions(
          drafts.map((d) => d.input.text),
          signal,
        );
        signal.throwIfAborted();
        loaded.current += drafts.length;
        setRows((current) => [
          ...current,
          ...drafts.map((draft, i) => ({ draft, candidates: matches[i] })),
        ]);
      }
    }
    void prepare().catch((reason) => {
      if (!signal.aborted)
        setError(
          reason instanceof Error ? reason.message : "Unable to prepare questions.",
        );
    });
    return () => controller.abort();
  }, [started, pairs, attempt]);

  const total = pairs?.length;
  const index = rows.findIndex((row) => !row.choice && !row.skipped);
  const pending = rows[index];
  const reviewed = rows.filter((row) => row.choice || row.skipped).length;
  const skipped = rows.filter((row) => row.skipped).length;
  const questionHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    questionHeading.current?.scrollIntoView({ block: "nearest" });
  }, [index, pending?.draft.input.text]);

  function updateRow(at: number, change: Partial<ReviewRow>) {
    setRows((current) =>
      current.map((row, i) => (i === at ? { ...row, ...change } : row)),
    );
  }

  function stagedMatches(text: string) {
    return rows.flatMap(({ choice, skipped }) =>
      choice?.input && !skipped && promptKey(choice.text) === promptKey(text)
        ? [{ id: choice.id, text: choice.text, answer_parts: choice.input.answer_parts }]
        : [],
    );
  }

  async function stage(input: QuestionInput) {
    let candidates = pending.candidates;
    if (promptKey(input.text) !== promptKey(pending.draft.input.text)) {
      setBusy(true);
      try {
        [candidates] = await matchScriptQuestions([input.text]);
      } finally {
        setBusy(false);
      }
      if (candidates.length || stagedMatches(input.text).length) {
        updateRow(index, {
          draft: { ...pending.draft, input, newCategory: null },
          candidates,
        });
        return;
      }
    }
    updateRow(index, {
      choice: {
        id: crypto.randomUUID(),
        text: input.text,
        input,
        reviewedMatchIds: [...candidates, ...stagedMatches(input.text)].map(
          (match) => match.id,
        ),
      },
    });
  }

  async function save() {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const entries = scriptEntries(rows);
      const usedTopics = new Set(entries.map((entry) => entry.newQuestion?.category_id));
      await commitImportedScript(
        id,
        name,
        parentId,
        entries,
        newTopics.filter((topic) => usedTopics.has(topic.id)),
      );
      await onSaved();
    } catch (reason) {
      const message =
        reason instanceof Error ? reason.message : "Unable to save the reviewed script.";
      setError(message);
      if (/exact question match appeared|linked bank question changed/i.test(message)) {
        // Keep the reviewed inputs and reopen only the records affected by the concurrent change.
        try {
          const matches = await matchScriptQuestions(
            rows.map((row) => row.choice?.text ?? row.draft.input.text),
          );
          const newIds = new Set(
            rows.flatMap((row) => (row.choice?.input ? [row.choice.id] : [])),
          );
          const staleIds = new Set(
            rows.flatMap(({ choice }, i) => {
              if (!choice) return [];
              const exact = matches[i].filter(
                (m) => promptKey(m.text) === promptKey(choice.text),
              );
              const stale = choice.input
                ? exact.some((m) => !choice.reviewedMatchIds?.includes(m.id))
                : !newIds.has(choice.id) && !exact.some((m) => m.id === choice.id);
              return stale ? [choice.id] : [];
            }),
          );
          const affected = rows.filter(
            (row) => row.choice && staleIds.has(row.choice.id),
          );
          const suggestions = await matchScriptQuestions(
            affected.map((row) => row.choice?.input?.text ?? row.draft.input.text),
          );
          let next = 0;
          setRows(
            rows.map((row) => {
              if (!row.choice || !staleIds.has(row.choice.id)) return row;
              const draft = row.choice.input
                ? { ...row.draft, input: row.choice.input, newCategory: null }
                : row.draft;
              return {
                ...row,
                choice: undefined,
                candidates: suggestions[next++],
                draft,
              };
            }),
          );
        } catch {
          /* Keep the reviewed rows available for another save attempt. */
        }
      }
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const included = rows.filter((row) => row.choice && !row.skipped);
  const count = included.length;
  const hasDuplicates = count !== new Set(included.map((row) => row.choice!.id)).size;
  return (
    <Modal
      opened
      title="Review script questions"
      size="xl"
      centered
      onClose={() => {
        if (!busy) onClose();
      }}
      closeOnClickOutside={false}
      closeOnEscape={!busy}
      withCloseButton={!busy}
    >
      <Stack aria-live="polite">
        {error && (
          <Alert color="red" role="alert">
            {error}
          </Alert>
        )}
        {total !== undefined && (
          <>
            <Text role="status">
              {total} {total === 1 ? "question" : "questions"} detected · {reviewed}{" "}
              reviewed · {skipped} skipped
            </Text>
            <Progress
              value={total ? (reviewed / total) * 100 : 0}
              aria-label="Review progress"
              aria-valuetext={`${reviewed} of ${total} questions reviewed`}
            />
          </>
        )}
        {error && !pending && (total === undefined || rows.length < total) && (
          <Button
            onClick={() => {
              setError("");
              setAttempt((n) => n + 1);
            }}
          >
            Try again
          </Button>
        )}
        {total === undefined ? (
          !error && (
            <Group>
              <Loader size="sm" />
              <Text>Detecting script questions…</Text>
            </Group>
          )
        ) : total === 0 ? (
          <Text>No competition questions were found in this script.</Text>
        ) : !started ? (
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={() => setStarted(true)}>Start review</Button>
          </Group>
        ) : pending ? (
          <>
            <Title ref={questionHeading} order={3} size="h4">
              Question {index + 1} of {total}
            </Title>
            <Checkbox
              label="Backup question"
              checked={pending.draft.isBackup}
              onChange={(event) =>
                updateRow(index, {
                  draft: { ...pending.draft, isBackup: event.currentTarget.checked },
                })
              }
            />
            {pending.candidates.length > 0 && (
              <Stack gap="xs">
                <Text fw={600}>Similar questions in the question bank</Text>
                {pending.candidates.map((match) => (
                  <Paper key={match.id} p="sm" withBorder>
                    <Text>{match.text}</Text>
                    <Text size="sm" c="dimmed">
                      {match.answer_parts.map((a) => a.text).join(" · ")}
                    </Text>
                    <Button
                      size="xs"
                      variant="light"
                      mt="xs"
                      disabled={busy}
                      onClick={() => updateRow(index, { choice: match })}
                    >
                      Use this bank question
                    </Button>
                  </Paper>
                ))}
              </Stack>
            )}
            {stagedMatches(pending.draft.input.text).map((match) => (
              <Paper key={match.id} p="sm" withBorder>
                <Text fw={600}>Already selected for creation in this script</Text>
                <Text>{match.text}</Text>
                <Text size="sm">{match.answer_parts.map((a) => a.text).join(" · ")}</Text>
                <Button
                  size="xs"
                  variant="light"
                  disabled={busy}
                  onClick={() => updateRow(index, { choice: match })}
                >
                  Use this reviewed question
                </Button>
              </Paper>
            ))}
            <Text fw={600}>Question from the judge script</Text>
            <ImportQuestionForm
              key={index}
              categories={[...categories, ...newTopics]}
              initialValues={pending.draft.input}
              initialNewCategory={pending.draft.newCategory}
              fieldNotes={pending.draft.notes}
              submitLabel="Create new question"
              onCreateCategory={async (name) => {
                const existing = [...categories, ...newTopics].find(
                  (topic) => topic.name.toLowerCase() === name.trim().toLowerCase(),
                );
                if (existing) return existing;
                const topic = {
                  id: crypto.randomUUID(),
                  name: name.trim(),
                  folderId: null,
                  folder: null,
                };
                setNewTopics((current) => [...current, topic]);
                return topic;
              }}
              onSubmit={stage}
              onCancel={onClose}
              onSkip={() => updateRow(index, { skipped: true })}
            />
          </>
        ) : rows.length < total ? (
          !error && (
            <Group>
              <Loader size="sm" />
              <Text>Preparing questions and checking the bank…</Text>
            </Group>
          )
        ) : (
          <>
            <Text>
              {count} of {total} questions selected.
            </Text>
            {hasDuplicates && (
              <Alert color="yellow">
                A judge script can include each bank question once. Select which
                occurrence to keep.
              </Alert>
            )}
            {rows.length > 0 && (
              <Stack component="ol" pl="lg" gap="xs">
                {rows.map((row, i) => (
                  <li key={i}>
                    <Text fw={500}>{row.choice?.text || row.draft.input.text}</Text>
                    <Group gap="sm">
                      <Text c="dimmed" size="sm">
                        {row.skipped
                          ? "Skipped"
                          : rows.some(
                                (r) => r.choice?.input && r.choice.id === row.choice?.id,
                              )
                            ? "Add to question bank"
                            : "Linked to question bank"}
                      </Text>
                      {row.choice &&
                        rows.some(
                          (other, at) => at !== i && other.choice?.id === row.choice?.id,
                        ) && (
                          <Checkbox
                            label={`Include occurrence ${i + 1}`}
                            checked={!row.skipped}
                            disabled={busy}
                            onChange={(e) =>
                              updateRow(i, { skipped: !e.currentTarget.checked })
                            }
                          />
                        )}
                      {!row.skipped && (
                        <Checkbox
                          label="Backup"
                          checked={row.draft.isBackup}
                          disabled={busy}
                          onChange={(e) =>
                            updateRow(i, {
                              draft: { ...row.draft, isBackup: e.currentTarget.checked },
                            })
                          }
                        />
                      )}
                    </Group>
                  </li>
                ))}
              </Stack>
            )}
            <Group justify="flex-end">
              <Button variant="default" disabled={busy} onClick={onClose}>
                Close
              </Button>
              {count > 0 && (
                <Button
                  loading={busy}
                  disabled={hasDuplicates}
                  onClick={() => void save()}
                >
                  Save script
                </Button>
              )}
            </Group>
          </>
        )}
      </Stack>
    </Modal>
  );
}
