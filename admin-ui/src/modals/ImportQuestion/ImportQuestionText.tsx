import { useState } from "react";
import { Button, Group, Stack, Text, Textarea } from "@mantine/core";
import type { ImportQuestionTextProps } from "@/types/import-question";

export function ImportQuestionText({
  initialText,
  onTextChange,
  onSubmit,
  onCancel,
}: ImportQuestionTextProps) {
  const [markdown, setMarkdown] = useState(initialText);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (markdown.trim()) onSubmit(markdown.trim());
      }}
    >
      <Stack>
        <Text size="sm">
          Enter one question and its answers. AI will prepare a draft for
          you to review before saving.
        </Text>
        <Textarea
          label="Source text or Markdown"
          value={markdown}
          onChange={(event) => {
            const value = event.currentTarget.value;
            setMarkdown(value);
            onTextChange(value);
          }}
          minRows={8}
          autosize
          required
          data-autofocus
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" disabled={!markdown.trim()}>
            Prepare draft
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
