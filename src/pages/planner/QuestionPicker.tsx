import { useState } from "react";
import {
  Button,
  Checkbox,
  Divider,
  Group,
  Modal,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { IconSearch } from "@tabler/icons-react";
import { useQuery } from "@/hooks/useQuery";
import { QueryStatus } from "@/components/QueryStatus";
import { listCategories } from "@/api/questions/categories";
import { listQuestions } from "@/api/questions/questions";

async function loadChoices(signal: AbortSignal) {
  const [questions, categories] = await Promise.all([
    listQuestions(signal),
    listCategories(signal),
  ]);
  return { questions, categories };
}

export function QuestionPicker({
  selected,
  exclude = [],
  onClose,
  onSave,
}: {
  selected: string[];
  exclude?: string[];
  onClose: () => void;
  onSave: (ids: string[]) => void;
}) {
  const [ids, setIds] = useState(selected);
  const [search, setSearch] = useState("");
  const query = useQuery(loadChoices);
  if (!query.data)
    return (
      <Modal opened onClose={onClose} title="Choose questions from the bank">
        <QueryStatus {...query} />
      </Modal>
    );
  const { questions, categories } = query.data;
  const term = search.trim().toLowerCase();
  const matches = questions.filter(
    (q) =>
      !exclude.includes(q.id) &&
      [
        q.text,
        categories.find((c) => c.id === q.categoryId)?.name ?? "",
        ...q.answer_parts.map((a) => a.text),
      ].some((value) => value.toLowerCase().includes(term)),
  );

  return (
    <Modal
      opened
      onClose={onClose}
      title="Choose questions from the bank"
      size="lg"
      centered
    >
      <Stack>
        <TextInput
          label="Search questions"
          placeholder="Search by question, answer, or topic"
          leftSection={<IconSearch size={16} />}
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
        />
        <Stack gap="md" mah="50vh" style={{ overflowY: "auto" }}>
          {matches.map((question) => (
            <Checkbox
              key={question.id}
              label={question.text}
              description={question.answer_parts.map((part) => part.text).join(", ")}
              checked={ids.includes(question.id)}
              onChange={(event) => {
                setIds(
                  event.currentTarget.checked
                    ? [...ids, question.id]
                    : ids.filter((id) => id !== question.id),
                );
              }}
            />
          ))}
          {!matches.length && (
            <Text c="dimmed" size="sm">
              No questions match this search.
            </Text>
          )}
        </Stack>
        <Divider />
        <Group justify="space-between">
          <Text size="sm" c="dimmed" aria-live="polite">
            {ids.length} selected
          </Text>
          <Group gap="xs">
            <Button variant="default" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={() => onSave(ids)}>Save selection</Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}
