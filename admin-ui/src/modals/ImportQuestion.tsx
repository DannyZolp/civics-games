import { useEffect, useRef, useState } from "react";
import { Alert, Button, Group, Stack, Text, Textarea } from "@mantine/core";
import { writeJson, type ImportedQuestion } from "../api/questions";

export function ImportQuestion({
  onReview,
  onCancel,
}: {
  onReview: (draft: ImportedQuestion) => void;
  onCancel: () => void;
}) {
  const [markdown, setMarkdown] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        if (!markdown.trim() || request.current) return;
        const controller = new AbortController();
        request.current = controller;
        setLoading(true);
        setError(null);
        try {
          const draft = await writeJson<ImportedQuestion>(
            "/ai/question-import",
            "POST",
            { markdown },
            controller.signal,
          );
          if (!controller.signal.aborted) onReview(draft);
        } catch (error) {
          if (!controller.signal.aborted)
            setError(
              error instanceof Error
                ? error.message
                : "Unable to import the question.",
            );
        } finally {
          if (!controller.signal.aborted) setLoading(false);
          request.current = null;
        }
      }}
    >
      <Stack>
        <Text size="sm">
          Paste one question and its answers. AI will prepare a draft for you to
          review before saving.
        </Text>
        {error && (
          <Alert color="red" title="Import failed">
            {error}
          </Alert>
        )}
        <Textarea
          label="Source text or Markdown"
          value={markdown}
          onChange={(event) => setMarkdown(event.currentTarget.value)}
          minRows={8}
          autosize
          required
          disabled={loading}
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" loading={loading} disabled={!markdown.trim()}>
            Prepare draft
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
