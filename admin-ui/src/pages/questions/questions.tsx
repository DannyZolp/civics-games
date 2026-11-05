import type {
  QuestionPage,
  OpenQuestionFormOptions,
} from "@/types/question-bank";
import type { Category, Question } from "@/types/questions";
import { useCallback, useEffect, useRef, useState } from "react";
import { modals } from "@mantine/modals";
import { notifications } from "@mantine/notifications";
import {
  ActionIcon,
  Alert,
  Button,
  Group,
  Loader,
  Menu,
  Pagination,
  Paper,
  Rating,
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
  IconArrowDown,
  IconArrowUp,
  IconArrowsSort,
  IconCopy,
  IconDots,
  IconWorld,
  IconLock,
  IconPencil,
  IconSearch,
  IconTrash,
} from "@tabler/icons-react";
import {
  duplicateQuestion,
  listCategories,
  listQuestions,
  questionLevels,
  searchQuestions,
  writeJson,
} from "@/api/questions";
import { NewQuestion } from "@/modals/NewQuestion/NewQuestion";
import { EditQuestion } from "@/modals/EditQuestion/EditQuestion";
import { ViewQuestion } from "@/modals/ViewQuestion/ViewQuestion";
import type { NewQuestionProps } from "@/types/new-question";
import { ImportQuestion } from "@/modals/ImportQuestion/ImportQuestion";
import { ImportQuestionText } from "@/modals/ImportQuestion/ImportQuestionText";
import { ImportQuestionReview } from "@/modals/ImportQuestion/ImportQuestionReview";
import classes from "@/pages/questions/questions.module.css";

const modalId = "question-bank";
const importTextModalId = "question-bank-import-text";
const difficultyLabels = { low: "Low", medium: "Medium", hard: "Hard" };

export function QuestionBank() {
  const [search, setSearch] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const [limit, setLimit] = useState(25);
  const [difficultyOrder, setDifficultyOrder] = useState<"asc" | "desc" | null>(
    null,
  );
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [searchPage, setSearchPage] = useState(1);
  const [result, setResult] = useState<QuestionPage | null>(null);
  const [categories, setCategories] = useState<Category[] | null>(null);
  const questionRequest = useRef<AbortController | null>(null);
  const categoryRequest = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const term = search.trim();
  const after = term ? undefined : cursors.at(-1);
  const offset = (searchPage - 1) * limit;
  const sortOrder = term ? null : difficultyOrder;
  const pageNumber = term ? searchPage : cursors.length;
  const requestKey = JSON.stringify([term, limit, after, offset, sortOrder]);
  const loading = result?.key !== requestKey;
  const rows = loading ? [] : result.rows;
  const error = loading ? null : result.error;
  const categoryNames = new Map(
    categories?.map((category) => [category.id, category.name]),
  );

  const loadQuestions = useCallback(async () => {
    questionRequest.current?.abort();
    const controller = new AbortController();
    questionRequest.current = controller;
    setResult(null);
    try {
      if (term) {
        const page = await searchQuestions(
          term,
          limit,
          offset,
          controller.signal,
        );
        if (!controller.signal.aborted)
          setResult({
            key: requestKey,
            rows: page.rows,
            nextCursor: null,
            hasMore: page.offset + page.limit < page.estimatedTotalHits,
          });
      } else {
        const page = await listQuestions(
          limit,
          after,
          controller.signal,
          sortOrder,
        );
        if (!controller.signal.aborted)
          setResult({
            key: requestKey,
            ...page,
            hasMore: page.nextCursor !== null,
          });
      }
    } catch (error) {
      if (!controller.signal.aborted)
        setResult({
          key: requestKey,
          rows: [],
          nextCursor: null,
          hasMore: false,
          error:
            error instanceof Error
              ? error.message
              : "Unable to load questions.",
        });
    }
  }, [term, limit, after, offset, sortOrder, requestKey]);

  const loadCategories = useCallback(async function load() {
    categoryRequest.current?.abort();
    const controller = new AbortController();
    categoryRequest.current = controller;
    notifications.hide("question-categories-error");
    try {
      const rows = await listCategories(controller.signal);
      if (!controller.signal.aborted) setCategories(rows);
    } catch (error) {
      if (!controller.signal.aborted)
        notifications.show({
          id: "question-categories-error",
          title: "Unable to load categories",
          color: "red",
          autoClose: false,
          message: (
            <Stack gap="xs">
              <Text size="sm">
                {error instanceof Error
                  ? error.message
                  : "Unable to load categories."}
              </Text>
              <Button
                variant="subtle"
                size="compact-sm"
                onClick={() => void load()}
              >
                Retry
              </Button>
            </Stack>
          ),
        });
    }
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => void loadQuestions(), 250);
    return () => {
      window.clearTimeout(timeout);
      questionRequest.current?.abort();
    };
  }, [loadQuestions]);

  useEffect(() => {
    void loadCategories();
    return () => {
      categoryRequest.current?.abort();
      notifications.hide("question-categories-error");
    };
  }, [loadCategories]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      modals.close(importTextModalId);
      modals.close(modalId);
    };
  }, []);

  function resetPagination() {
    setCursors([undefined]);
    setSearchPage(1);
  }

  function refresh(message?: string) {
    if (message) notifications.show({ color: "teal", message });
    if (!mounted.current) return;
    modals.close(modalId);
    if (pageNumber > 1) resetPagination();
    else void loadQuestions();
  }

  function openForm({
    title,
    input,
    questionId,
  }: OpenQuestionFormOptions) {
    const formProps: NewQuestionProps = {
      categories: categories ?? [],
      onCancel: () => modals.close(modalId),
      onBusyChange: (busy) =>
        modals.updateModal({
          modalId,
          closeOnClickOutside: !busy,
          closeOnEscape: !busy,
          withCloseButton: !busy,
        }),
      onSubmit: async (input) => {
        const saved = await writeJson<Question[]>(
          "/questions",
          questionId ? "PATCH" : "POST",
          questionId
            ? [{ filter: { ids: [questionId] }, changes: input }]
            : [input],
        );
        if (!saved.length)
          throw new Error(
            "This question no longer exists. Close this form and reload the bank.",
          );
        refresh(questionId ? undefined : "Question created.");
      },
      onCreateCategory: createCategory,
    };
    modals.close(modalId);
    modals.open({
      modalId,
      title,
      size: "lg",
      children:
        questionId && input ? (
          <EditQuestion
            {...formProps}
            key={crypto.randomUUID()}
            initialValues={input}
          />
        ) : (
          <NewQuestion
            {...formProps}
            key={crypto.randomUUID()}
            initialValues={input}
          />
        ),
    });
  }

  async function createCategory(name: string) {
    const [category] = await writeJson<Category[]>("/categories", "POST", [
      { name },
    ]);
    if (!category)
      throw new Error("The category was not created. Please try again.");
    setCategories((current) => [...(current ?? []), category]);
    return category;
  }

  function openImport() {
    let imported = 0;
    // Keep the draft outside modal content, which the manager unmounts between layers.
    let markdown = "";

    function openReview(source: string | File) {
      modals.updateModal({
        modalId,
        closeOnClickOutside: false,
        children: (
          <ImportQuestionReview
            key={crypto.randomUUID()}
            source={source}
            categories={categories ?? []}
            onCreateCategory={createCategory}
            onSaved={() => {
              imported += 1;
            }}
            onBusyChange={(busy) =>
              modals.updateModal({
                modalId,
                closeOnEscape: !busy,
                withCloseButton: !busy,
              })
            }
            onCancel={() => modals.close(modalId)}
          />
        ),
      });
    }

    function openTextInput() {
      modals.open({
        modalId: importTextModalId,
        title: "Input Question Text",
        size: "lg",
        closeOnClickOutside: false,
        children: (
          <ImportQuestionText
            key={crypto.randomUUID()}
            initialText={markdown}
            onTextChange={(text) => {
              markdown = text;
            }}
            onSubmit={(text) => {
              openReview(text);
              modals.close(importTextModalId);
            }}
            onCancel={() => modals.close(importTextModalId)}
          />
        ),
      });
    }

    modals.open({
      modalId,
      title: "Import questions",
      size: "lg",
      closeOnClickOutside: true,
      onClose: () => {
        if (!imported) return;
        notifications.show({
          color: "teal",
          message: `${imported} question${imported === 1 ? "" : "s"} imported.`,
        });
        if (!mounted.current) return;
        if (pageNumber > 1) resetPagination();
        else void loadQuestions();
      },
      children: (
        <ImportQuestion
          onTextInput={openTextInput}
          onFileSelected={openReview}
        />
      ),
    });
  }

  function openDetails(question: Question) {
    modals.open({
      modalId,
      title: "Question details",
      size: "lg",
      children: (
        <ViewQuestion
          key={crypto.randomUUID()}
          question={question}
          categoryName={topic(question)}
        />
      ),
    });
  }

  function confirmDelete(question: Question) {
    let pending = false;
    modals.openConfirmModal({
      modalId,
      title: "Delete question",
      children: <Text>Delete “{question.text}”? This cannot be undone.</Text>,
      labels: { confirm: "Delete question", cancel: "Cancel" },
      confirmProps: { color: "red" },
      closeOnConfirm: false,
      onConfirm: async () => {
        if (pending) return;
        pending = true;
        modals.updateModal({
          modalId,
          confirmProps: { color: "red", loading: true },
          cancelProps: { disabled: true },
          closeOnEscape: false,
          closeOnClickOutside: false,
          withCloseButton: false,
        });
        try {
          await writeJson<Question[]>("/questions", "DELETE", [
            { filter: { ids: [question.id] } },
          ]);
          refresh("Question deleted.");
        } catch (error) {
          notifications.show({
            title: "Unable to delete question",
            color: "red",
            autoClose: false,
            message:
              error instanceof Error
                ? error.message
                : "Unable to delete this question.",
          });
        } finally {
          pending = false;
          modals.updateModal({
            modalId,
            confirmProps: { color: "red", loading: false },
            cancelProps: { disabled: false },
            closeOnEscape: true,
            closeOnClickOutside: true,
            withCloseButton: true,
          });
        }
      },
    });
  }

  const topic = (question: Question) =>
    question.categoryId
      ? (categoryNames.get(question.categoryId) ?? "Unknown category")
      : "Uncategorized";

  return (
    <Stack gap="lg">
      <div>
        <Group justify="space-between" gap="md">
          <Title order={1}>Question Bank</Title>
          <Group gap="sm">
            <Button
              variant="default"
              onClick={openImport}
              disabled={!categories}
            >
              Import
            </Button>
            <Button
              onClick={() => openForm({ title: "Create question" })}
              disabled={!categories}
            >
              Create
            </Button>
          </Group>
        </Group>
        <Text c="dimmed" mt="xs">
          Browse and search the question bank.
        </Text>
      </div>
      <Paper withBorder radius="md" p="md">
        <Stack gap="md">
          <Group align="flex-end">
            <TextInput
              ref={searchInput}
              label="Search questions"
              placeholder="Search the question bank…"
              description={
                term ? "Results are sorted by relevance." : undefined
              }
              leftSection={<IconSearch size={16} aria-hidden="true" />}
              value={search}
              onChange={(event) => {
                setSearch(event.currentTarget.value);
                resetPagination();
              }}
              style={{ flex: "1 1 280px" }}
            />
          </Group>
          {error && (
            <Alert color="red" title="Unable to load questions">
              <Text size="sm">{error}</Text>
              <Button variant="subtle" onClick={() => void loadQuestions()}>
                Retry
              </Button>
            </Alert>
          )}
          <Table.ScrollContainer minWidth={720}>
            <Table
              highlightOnHover
              verticalSpacing="md"
              horizontalSpacing="sm"
              style={{ tableLayout: "fixed" }}
              aria-label="Question bank"
              aria-busy={loading}
            >
              <Table.Thead>
                <Table.Tr>
                  <Table.Th scope="col" w={36} aria-label="Visibility" />
                  <Table.Th scope="col" w="35%">
                    Question
                  </Table.Th>
                  <Table.Th scope="col" w="30%">
                    Answer
                  </Table.Th>
                  <Table.Th scope="col">Topic</Table.Th>
                  <Table.Th
                    scope="col"
                    w={120}
                    aria-sort={
                      sortOrder === "asc"
                        ? "ascending"
                        : sortOrder === "desc"
                          ? "descending"
                          : "none"
                    }
                  >
                    {term ? (
                      "Difficulty"
                    ) : (
                      <UnstyledButton
                        className={classes.sortButton}
                        aria-label={
                          difficultyOrder === null
                            ? "Sort by difficulty, low to hard"
                            : difficultyOrder === "asc"
                              ? "Sort by difficulty, hard to low"
                              : "Clear difficulty sorting"
                        }
                        onClick={() => {
                          setDifficultyOrder((current) =>
                            current === null
                              ? "asc"
                              : current === "asc"
                                ? "desc"
                                : null,
                          );
                          resetPagination();
                        }}
                      >
                        Difficulty
                        {difficultyOrder === "asc" ? (
                          <IconArrowUp size={14} aria-hidden="true" />
                        ) : difficultyOrder === "desc" ? (
                          <IconArrowDown size={14} aria-hidden="true" />
                        ) : (
                          <IconArrowsSort size={14} aria-hidden="true" />
                        )}
                      </UnstyledButton>
                    )}
                  </Table.Th>
                  <Table.Th scope="col" w={40} aria-label="Actions" />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rows.map((question) => (
                  <Table.Tr
                    key={question.id}
                    className={classes.questionRow}
                    tabIndex={0}
                    aria-haspopup="dialog"
                    onClick={() => openDetails(question)}
                    onKeyDown={(event) => {
                      if (
                        event.target === event.currentTarget &&
                        (event.key === "Enter" || event.key === " ")
                      ) {
                        event.preventDefault();
                        openDetails(question);
                      }
                    }}
                  >
                    <Table.Td>
                      <Tooltip label={question.public ? "Public" : "Private"}>
                        <span
                          role="img"
                          aria-label={question.public ? "Public" : "Private"}
                          style={{
                            display: "inline-flex",
                            verticalAlign: "middle",
                            color: question.public
                              ? "var(--mantine-color-teal-6)"
                              : "var(--mantine-color-dimmed)",
                          }}
                        >
                          {question.public ? (
                            <IconWorld size={18} aria-hidden="true" />
                          ) : (
                            <IconLock size={18} aria-hidden="true" />
                          )}
                        </span>
                      </Tooltip>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm" fw={500} className={classes.questionText}>
                        {question.text}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm" truncate="end">
                        {question.answer_parts
                          .map((part) => part.text)
                          .join("; ") || "No answers"}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      {question.categoryId &&
                      categoryNames.has(question.categoryId) ? (
                        <UnstyledButton
                          className={classes.categoryButton}
                          title={topic(question)}
                          aria-label={`Search questions for ${topic(question)}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            setSearch(topic(question));
                            resetPagination();
                            searchInput.current?.focus();
                          }}
                        >
                          <Text span size="sm" truncate="end" display="block">
                            {topic(question)}
                          </Text>
                        </UnstyledButton>
                      ) : (
                        <Text size="sm" truncate="end" title={topic(question)}>
                          {topic(question)}
                        </Text>
                      )}
                    </Table.Td>
                    <Table.Td>
                      <Tooltip
                        label={difficultyLabels[question.internalDifficulty]}
                      >
                        <Rating
                          count={3}
                          size="xs"
                          value={
                            questionLevels.indexOf(
                              question.internalDifficulty,
                            ) + 1
                          }
                          readOnly
                          role="img"
                          aria-label={`Difficulty: ${difficultyLabels[question.internalDifficulty]}`}
                        />
                      </Tooltip>
                    </Table.Td>
                    <Table.Td onClick={(event) => event.stopPropagation()}>
                      <Group justify="flex-end" gap="xs" wrap="nowrap">
                        <Menu position="bottom-end" withinPortal>
                          <Menu.Target>
                            <ActionIcon
                              className={classes.questionActions}
                              variant="subtle"
                              size="sm"
                              color="gray"
                              aria-label={`Actions for ${question.text}`}
                              style={{ flexShrink: 0 }}
                            >
                              <IconDots size={18} aria-hidden="true" />
                            </ActionIcon>
                          </Menu.Target>
                          <Menu.Dropdown>
                            <Menu.Item
                              leftSection={
                                <IconCopy size={16} aria-hidden="true" />
                              }
                              disabled={!categories}
                              onClick={() =>
                                openForm({
                                  title: "Duplicate question",
                                  input: duplicateQuestion(question),
                                })
                              }
                            >
                              Duplicate
                            </Menu.Item>
                            <Menu.Item
                              leftSection={
                                <IconPencil size={16} aria-hidden="true" />
                              }
                              disabled={!categories}
                              onClick={() =>
                                openForm({
                                  title: "Edit question",
                                  input: question,
                                  questionId: question.id,
                                })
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
                              onClick={() => confirmDelete(question)}
                            >
                              Delete
                            </Menu.Item>
                          </Menu.Dropdown>
                        </Menu>
                      </Group>
                    </Table.Td>
                  </Table.Tr>
                ))}
                {(loading || (!error && !rows.length)) && (
                  <Table.Tr>
                    <Table.Td colSpan={6}>
                      <Stack align="center" gap="xs" py="xl" role="status">
                        {loading ? (
                          <>
                            <Loader size="sm" />
                            <Text>Loading questions…</Text>
                          </>
                        ) : (
                          <>
                            <Text fw={500}>
                              {term
                                ? "No matching questions"
                                : "No questions yet"}
                            </Text>
                            <Text size="sm" c="dimmed">
                              {term
                                ? "Try another search."
                                : "Create or import your first question."}
                            </Text>
                          </>
                        )}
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
              withPages={false}
              value={pageNumber}
              total={pageNumber + (!loading && result.hasMore ? 1 : 0)}
              disabled={loading}
              onChange={(page) => {
                if (term) setSearchPage(page);
                else if (page < cursors.length)
                  setCursors(cursors.slice(0, page));
                else if (result?.nextCursor)
                  setCursors([...cursors, result.nextCursor]);
              }}
              getControlProps={(control) => ({
                "aria-label": `${control === "next" ? "Next" : "Previous"} page`,
              })}
            />
            <Select
              className={classes.pageLimit}
              aria-label="Questions per page"
              data={["10", "25", "50", "100"]}
              value={String(limit)}
              onChange={(value) => {
                if (value) {
                  setLimit(Number(value));
                  resetPagination();
                }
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
