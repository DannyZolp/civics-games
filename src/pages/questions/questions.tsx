import type { QuestionPage } from "@/types/question-bank";
import { AppBreadcrumbs } from "@/components/AppBreadcrumbs";
import { QuestionDifficulty } from "@/components/QuestionDifficulty";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "wouter";
import { useQuery } from "@/hooks/useQuery";
import { QueryStatus } from "@/components/QueryStatus";
import { listCategories } from "@/api/questions/categories";
import {
  ActionIcon,
  Alert,
  Button,
  Group,
  Loader,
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
  IconArrowDown,
  IconArrowUp,
  IconArrowsSort,
  IconChevronDown,
  IconChevronRight,
  IconCopy,
  IconDots,
  IconWorld,
  IconLock,
  IconSearch,
  IconTrash,
} from "@tabler/icons-react";
import { questionPage } from "@/api/questions/questions";
import { readQuestionFilters } from "@/api/questions/filters";
import { QuestionFilterFields } from "./QuestionFilterFields";
import { useQuestionHref } from "./useQuestionHref";
import { ManageTopics } from "./ManageTopics";
import { topicPath } from "./topicPath";
import classes from "@/pages/questions/questions.module.css";

export function QuestionBank() {
  const [, navigate] = useLocation();
  const [params, setParams] = useSearchParams();
  const questionHref = useQuestionHref();
  const [managingTopics, setManagingTopics] = useState(false);
  const search = params.get("q") ?? "";
  const dataParams = new URLSearchParams(params);
  dataParams.delete("controls");
  const queryString = dataParams.toString();
  const filters = useMemo(
    () => readQuestionFilters(new URLSearchParams(queryString)),
    [queryString],
  );
  const filterCount = Object.values(filters).filter((value) => value !== null).length;
  const pageSize = Number(params.get("limit"));
  const limit = [10, 25, 50, 100].includes(pageSize) ? pageSize : 25;
  const pageParam = params.get("page");
  const requestedPage = Number(pageParam);
  const pageNumber =
    pageParam &&
    /^[1-9]\d*$/.test(pageParam) &&
    Number.isSafeInteger(requestedPage * limit)
      ? requestedPage
      : 1;
  const order = params.get("difficulty");
  const difficultyOrder = order === "asc" || order === "desc" ? order : null;

  function setFilter(name: string, value: string) {
    setParams(
      (current) => {
        if (value) current.set(name, value);
        else current.delete(name);
        current.delete("page");
        return current;
      },
      { replace: true },
    );
  }

  const setPageNumber = useCallback(
    (page: number, replace = false) => {
      setParams(
        (current) => {
          if (page === 1) current.delete("page");
          else current.set("page", String(page));
          return current;
        },
        { replace },
      );
    },
    [setParams],
  );

  useEffect(() => {
    if (pageParam !== null && pageNumber === 1) setPageNumber(1, true);
  }, [pageParam, pageNumber, setPageNumber]);

  const [result, setResult] = useState<QuestionPage | null>(null);
  const categories = useQuery(listCategories);
  const questionRequest = useRef<AbortController | null>(null);
  const term = search.trim();
  const offset = (pageNumber - 1) * limit;
  const sortOrder = term ? null : difficultyOrder;
  const requestKey = JSON.stringify([term, limit, offset, sortOrder, filters]);
  const loading = result?.key !== requestKey;
  const rows = loading ? [] : result.rows;
  const error = loading ? null : result.error;
  const categoriesById = new Map(
    categories.data?.map((category) => [category.id, category]),
  );

  const loadQuestions = useCallback(async () => {
    questionRequest.current?.abort();
    const controller = new AbortController();
    questionRequest.current = controller;
    try {
      const page = await questionPage(
        term,
        sortOrder,
        filters,
        offset,
        limit,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (!page) {
        setResult(null);
        setPageNumber(1, true);
        return;
      }
      setResult({ key: requestKey, ...page });
    } catch (error) {
      if (!controller.signal.aborted)
        setResult({
          key: requestKey,
          rows: [],
          total: 0,
          error: error instanceof Error ? error.message : "Unable to load questions.",
        });
    }
  }, [term, sortOrder, filters, offset, limit, requestKey, setPageNumber, setResult]);

  useEffect(() => {
    const timeout = window.setTimeout(() => void loadQuestions(), 250);
    return () => {
      window.clearTimeout(timeout);
      questionRequest.current?.abort();
    };
  }, [loadQuestions]);

  if (!categories.data) return <QueryStatus {...categories} />;
  function renderTopic(id: string | null) {
    const assigned = id ? categoriesById.get(id) : undefined;
    if (!assigned)
      return <Text size="sm">{id ? "Unknown category" : "Uncategorized"}</Text>;
    const path = topicPath(assigned, categoriesById);
    const label = path.map((topic) => topic.name).join(" / ");
    return (
      <div className={classes.topicCell}>
        <div className={classes.topicPath} title={label} role="group" aria-label={label}>
          {path.map((topic, index) => {
            const next = new URLSearchParams(params);
            next.set("topic", topic.id);
            next.delete("page");
            return (
              <span key={topic.id}>
                {index > 0 && (
                  <>
                    {" "}
                    <IconChevronRight
                      size={12}
                      aria-hidden="true"
                      className={classes.topicSeparator}
                    />{" "}
                  </>
                )}
                <Link
                  href={`/questions?${next}`}
                  replace
                  className={classes.categoryLink}
                  aria-label={`Filter by topic ${topic.name}`}
                >
                  {topic.name}
                </Link>
              </span>
            );
          })}
        </div>
        {path.length > 1 && (
          <ActionIcon
            className={classes.topicReveal}
            size="xs"
            variant="subtle"
            aria-label={`Show topic path: ${label}`}
            onClick={(event) =>
              event.currentTarget.parentElement?.querySelector("a")?.focus()
            }
          >
            <IconChevronDown size={12} aria-hidden="true" />
          </ActionIcon>
        )}
      </div>
    );
  }

  return (
    <Stack gap="lg">
      <AppBreadcrumbs current="Question Bank" />
      <div>
        <Group justify="space-between" gap="md">
          <Title order={1}>Question Bank</Title>
          <Group gap="sm">
            <Button variant="default" onClick={() => setManagingTopics(true)}>
              Manage Topics
            </Button>
            <Link href={questionHref("import")} state={{ bankDistance: 1 }} asChild>
              <Button component="a" variant="default">
                Import
              </Button>
            </Link>
            <Button component={Link} href={questionHref("new")}>
              Create
            </Button>
          </Group>
        </Group>
        <Text c="dimmed" mt="xs">
          Browse and search the question bank.
        </Text>
      </div>
      {managingTopics && (
        <ManageTopics
          topics={categories.data}
          onClose={() => setManagingTopics(false)}
          onRefresh={async () => {
            await Promise.all([categories.refresh(), loadQuestions()]);
          }}
          onDeleted={(id) => {
            if (filters.topic === id) setFilter("topic", "");
          }}
        />
      )}
      <Paper withBorder radius="md" p="md">
        <Stack gap="md">
          <QuestionFilterFields filters={filters} categories={categories.data}>
            <TextInput
              aria-label="Search questions"
              placeholder="Search..."
              leftSection={<IconSearch size={16} aria-hidden="true" />}
              value={search}
              onChange={(event) => {
                setFilter("q", event.currentTarget.value);
              }}
              style={{ flex: "1 1 280px" }}
            />
          </QuestionFilterFields>
          {error && (
            <Alert color="red" title="Unable to load questions">
              <Text size="sm">{error}</Text>
              <Button
                variant="subtle"
                onClick={() => {
                  setResult(null);
                  void loadQuestions();
                }}
              >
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
                          setFilter(
                            "difficulty",
                            difficultyOrder === null
                              ? "asc"
                              : difficultyOrder === "asc"
                                ? "desc"
                                : "",
                          );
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
                    onClick={(event) => {
                      if (
                        event.target instanceof Element &&
                        !event.target.closest("a, button")
                      ) {
                        navigate(questionHref(question.id));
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
                      <Text size="sm" fw={500}>
                        <Link
                          className={classes.questionText}
                          href={questionHref(question.id)}
                        >
                          {question.text}
                        </Link>
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm" truncate="end">
                        {question.answer_parts.map((part) => part.text).join("; ") ||
                          "No answers"}
                      </Text>
                    </Table.Td>
                    <Table.Td>{renderTopic(question.categoryId)}</Table.Td>
                    <Table.Td>
                      <QuestionDifficulty level={question.internalDifficulty} />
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
                              leftSection={<IconCopy size={16} aria-hidden="true" />}
                              component={Link}
                              href={questionHref(question.id, "duplicate")}
                            >
                              Duplicate
                            </Menu.Item>
                            <Menu.Divider />
                            <Menu.Item
                              color="red"
                              leftSection={<IconTrash size={16} aria-hidden="true" />}
                              component={Link}
                              href={questionHref(question.id, "delete")}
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
                              {term || filterCount
                                ? "No matching questions"
                                : "No questions yet"}
                            </Text>
                            <Text size="sm" c="dimmed">
                              {term || filterCount
                                ? "Try another search or adjust the filters."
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
            {!loading && !error && (
              <Text size="sm" c="dimmed" role="status">
                {result.total.toLocaleString()}{" "}
                {result.total === 1 ? "question" : "questions"}
              </Text>
            )}
            <Pagination
              className={classes.pagination}
              role="navigation"
              aria-label="Question pages"
              value={pageNumber}
              total={Math.ceil((result?.total ?? 0) / limit)}
              disabled={loading}
              onChange={setPageNumber}
              getItemProps={(page) => ({ "aria-label": `Page ${page}` })}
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
                  setFilter("limit", value);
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
