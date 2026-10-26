import { useState } from "react";
import {
  ActionIcon,
  Button,
  Group,
  Menu,
  Pagination,
  Paper,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import {
  IconArrowsSort,
  IconChevronDown,
  IconChevronUp,
  IconCopy,
  IconEye,
  IconDots,
  IconWorld,
  IconLock,
  IconPencil,
  IconSearch,
  IconTrash,
} from "@tabler/icons-react";
import classes from "./questions.module.css";
import { NewQuestion } from "../modals/NewQuestion";
import type { NewQuestionDraft } from "../modals/NewQuestion";

type QuestionRow = {
  id: string;
  question: string;
  answer: string;
  topic: string;
  visibility: "Public" | "Private";
};

// Local fixtures for the interface scaffold; replace with API data when connected.
const sampleQuestions: QuestionRow[] = [
  {
    id: "1",
    question: "What is the supreme law of the United States?",
    answer: "The U.S. Constitution",
    topic: "Constitution",
    visibility: "Public",
  },
  {
    id: "2",
    question: "What are the first ten amendments to the Constitution called?",
    answer: "The Bill of Rights",
    topic: "Constitution",
    visibility: "Public",
  },
  {
    id: "3",
    question: "What are the three branches of the federal government?",
    answer: "Legislative, executive, and judicial",
    topic: "Government",
    visibility: "Public",
  },
  {
    id: "4",
    question: "How many U.S. senators does each state have?",
    answer: "Two",
    topic: "Government",
    visibility: "Private",
  },
  {
    id: "5",
    question: "What is the capital of Wisconsin?",
    answer: "Madison",
    topic: "Wisconsin",
    visibility: "Public",
  },
  {
    id: "6",
    question: "What year did Wisconsin become a state?",
    answer: "1848",
    topic: "Wisconsin",
    visibility: "Private",
  },
  {
    id: "7",
    question: "Which amendment lowered the voting age to 18?",
    answer: "The Twenty-sixth Amendment",
    topic: "Elections",
    visibility: "Public",
  },
  {
    id: "8",
    question: "How long is a U.S. president’s term?",
    answer: "Four years",
    topic: "Elections",
    visibility: "Private",
  },
];

const columns = [
  { key: "visibility", label: "", width: "2%" },
  { key: "question", label: "Question", width: "35%" },
  { key: "answer", label: "Answer", width: "30%" },
  { key: "topic", label: "Topic", width: "16%" },
] as const;
type SortKey = (typeof columns)[number]["key"];

export function QuestionBank() {
  const [newQuestionOpened, setNewQuestionOpened] = useState(false);
  const [drafts, setDrafts] = useState<
    { id: string; question: NewQuestionDraft }[]
  >([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [sort, setSort] = useState<{
    key: SortKey;
    direction: "ascending" | "descending";
  }>({
    key: "question",
    direction: "ascending",
  });

  const query = search.trim().toLocaleLowerCase();
  const draftRows: QuestionRow[] = drafts.map(({ id, question }) => ({
    id,
    question: question.text,
    answer: question.answerParts.map((part) => part.text).join("; "),
    topic: "Uncategorized",
    visibility: question.public ? "Public" : "Private",
  }));
  const rows = [...sampleQuestions, ...draftRows]
    .filter((row) =>
      columns.some(({ key }) => row[key].toLocaleLowerCase().includes(query)),
    )
    .sort(
      (a, b) =>
        a[sort.key].localeCompare(b[sort.key], "en", {
          numeric: true,
          sensitivity: "base",
        }) * (sort.direction === "ascending" ? 1 : -1),
    );
  const totalPages = Math.max(1, Math.ceil(rows.length / limit));
  const currentPage = Math.min(page, totalPages);
  const offset = (currentPage - 1) * limit;
  const pageRows = rows.slice(offset, offset + limit);

  function toggleSort(key: SortKey) {
    setPage(1);
    setSort((current) => ({
      key,
      direction:
        current.key === key && current.direction === "ascending"
          ? "descending"
          : "ascending",
    }));
  }

  return (
    <Stack gap="lg">
      <NewQuestion
        opened={newQuestionOpened}
        onClose={() => setNewQuestionOpened(false)}
        onSubmit={(question) => {
          setDrafts((current) => [
            ...current,
            { id: crypto.randomUUID(), question },
          ]);
          setSearch("");
          setPage(1);
        }}
      />
      <div>
        <Group justify="space-between" gap="md">
          <Title order={1}>Question Bank</Title>
          <Group gap="sm">
            <Button variant="default">Import</Button>
            <Button variant="filled" onClick={() => setNewQuestionOpened(true)}>
              Create
            </Button>
          </Group>
        </Group>
        <Text c="dimmed" mt="xs">
          Browse questions and answers by topic. Select a column heading to
          sort.
        </Text>
        {drafts.length > 0 && (
          <Text size="sm" c="dimmed" mt="xs">
            New questions are stored in this page only and will be lost on refresh.
          </Text>
        )}
      </div>
      <Paper withBorder radius="md" p="md">
        <Stack gap="md">
          <Group align="flex-end">
            <TextInput
              label="Search questions"
              placeholder="Search questions, answers, topics…"
              leftSection={<IconSearch size={16} aria-hidden="true" />}
              value={search}
              onChange={(event) => {
                setSearch(event.currentTarget.value);
                setPage(1);
              }}
              style={{ flex: "1 1 280px" }}
            />
          </Group>
          <Table.ScrollContainer minWidth={720}>
            <Table
              highlightOnHover
              verticalSpacing="md"
              horizontalSpacing="sm"
              style={{ tableLayout: "fixed" }}
              aria-label="Question bank"
            >
              <Table.Thead>
                <Table.Tr>
                  {columns.map(({ key, label, width }) => {
                    const active = sort.key === key;
                    const SortIcon = active
                      ? sort.direction === "ascending"
                        ? IconChevronUp
                        : IconChevronDown
                      : IconArrowsSort;
                    return (
                      <Table.Th
                        key={key}
                        scope="col"
                        w={width}
                        aria-sort={active ? sort.direction : "none"}
                      >
                        {label.length <= 0 ? null : (
                          <UnstyledButton
                            onClick={() => toggleSort(key)}
                            w="100%"
                            py="xs"
                            fw={600}
                            aria-label={`Sort by ${label.toLowerCase()} ${active && sort.direction === "ascending" ? "descending" : "ascending"}`}
                          >
                            <Group gap="xs" wrap="nowrap">
                              <span>{label}</span>
                              <SortIcon
                                size={16}
                                aria-hidden="true"
                                style={{ flexShrink: 0 }}
                              />
                            </Group>
                          </UnstyledButton>
                        )}
                      </Table.Th>
                    );
                  })}
                  <Table.Th scope="col" w="5%" aria-label="Actions" />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {pageRows.map((row) => (
                  <Table.Tr key={row.id} className={classes.questionRow}>
                    <Table.Td>
                      <Tooltip label={row.visibility}>
                        <span
                          role="img"
                          aria-label={row.visibility}
                          style={{
                            display: "inline-flex",
                            verticalAlign: "middle",
                            color:
                              row.visibility === "Public"
                                ? "var(--mantine-color-teal-6)"
                                : "var(--mantine-color-dimmed)",
                          }}
                        >
                          {row.visibility === "Public" ? (
                            <IconWorld size={18} aria-hidden="true" />
                          ) : (
                            <IconLock size={18} aria-hidden="true" />
                          )}
                        </span>
                      </Tooltip>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm" fw={500}>
                        {row.question}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{row.answer}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{row.topic}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Group justify="flex-end" gap="xs" wrap="nowrap">
                        <Menu position="bottom-end" withinPortal>
                          <Menu.Target>
                            <ActionIcon
                              className={classes.questionActions}
                              variant="subtle"
                              size="sm"
                              color="gray"
                              aria-label={`Actions for ${row.question}`}
                              style={{ flexShrink: 0 }}
                            >
                              <IconDots size={18} aria-hidden="true" />
                            </ActionIcon>
                          </Menu.Target>
                          <Menu.Dropdown>
                            <Menu.Item
                              leftSection={
                                <IconEye size={16} aria-hidden="true" />
                              }
                            >
                              View
                            </Menu.Item>
                            <Menu.Item
                              leftSection={
                                <IconCopy size={16} aria-hidden="true" />
                              }
                            >
                              Duplicate
                            </Menu.Item>
                            <Menu.Item
                              leftSection={
                                <IconPencil size={16} aria-hidden="true" />
                              }
                            >
                              Edit
                            </Menu.Item>
                            <Menu.Divider />
                            <Menu.Item
                              color="red"
                              leftSection={
                                <IconTrash size={16} aria-hidden="true" />
                              }
                            >
                              Delete
                            </Menu.Item>
                          </Menu.Dropdown>
                        </Menu>
                      </Group>
                    </Table.Td>
                  </Table.Tr>
                ))}
                {rows.length === 0 && (
                  <Table.Tr>
                    <Table.Td colSpan={columns.length + 1}>
                      <Stack align="center" gap="xs" py="xl">
                        <Text fw={500}>No matching questions</Text>
                        <Text size="sm" c="dimmed">
                          Try another search.
                        </Text>
                      </Stack>
                    </Table.Td>
                  </Table.Tr>
                )}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          <div className={classes.tableFooter}>
            <Pagination
              className={classes.pagination}
              total={totalPages}
              value={currentPage}
              onChange={setPage}
              disabled={rows.length === 0}
              getItemProps={(pageNumber) => ({
                "aria-label": `go to page ${pageNumber}`,
              })}
            />
            <Select
              className={classes.pageLimit}
              aria-label="questions per page"
              data={["10", "25", "50", "100"]}
              value={String(limit)}
              onChange={(value) => {
                if (value === null) return;
                setLimit(Number(value));
                setPage(1);
              }}
              allowDeselect={false}
              w={75}
            />
          </div>
        </Stack>
      </Paper>
    </Stack>
  );
}
