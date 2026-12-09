import type { QuestionPage } from "@/types/question-bank";
import { AppBreadcrumbs } from "@/components/AppBreadcrumbs";
import { QuestionBankRow, type ScriptSelection } from "./QuestionBankRow";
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
  Pagination,
  Paper,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  UnstyledButton,
} from "@mantine/core";
import {
  IconArrowDown,
  IconArrowUp,
  IconArrowsSort,
  IconChevronDown,
  IconChevronRight,
  IconSearch,
} from "@tabler/icons-react";
import { questionPage } from "@/api/questions/questions";
import { readQuestionFilters } from "@/api/questions/filters";
import { QuestionFilterFields } from "./QuestionFilterFields";
import { useQuestionHref } from "./useQuestionHref";
import { topicLabel } from "./topicPath";
import classes from "@/pages/questions/questions.module.css";

export function QuestionBank() {
  return <QuestionBrowser />;
}

export function QuestionBrowser({ selection }: { selection?: ScriptSelection }) {
  const [location, navigate] = useLocation();
  const [params, setParams] = useSearchParams();
  const questionHref = useQuestionHref();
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
  useEffect(() => {
    const topic = filters.topic;
    if (!topic || topic === "none" || !categories.data) return;
    if (categories.data.some((entry) => entry.id.toLowerCase() === topic.toLowerCase()))
      return;
    // A saved bank URL may refer to a topic removed in the topic manager.
    setParams(
      (current) => {
        if (current.get("topic") === topic) {
          current.delete("topic");
          current.delete("page");
        }
        return current;
      },
      { replace: true },
    );
  }, [categories.data, filters.topic, setParams]);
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
    const label = topicLabel(assigned);
    const next = new URLSearchParams(params);
    next.set("topic", assigned.id);
    next.delete("page");
    return (
      <div className={classes.topicCell}>
        <div className={classes.topicPath} title={label} role="group" aria-label={label}>
          {assigned.folder && (
            <>
              {assigned.folder.name}{" "}
              <IconChevronRight
                size={12}
                aria-hidden="true"
                className={classes.topicSeparator}
              />{" "}
            </>
          )}
          <Link
            href={`${selection ? location : "/questions"}?${next}`}
            replace
            className={classes.categoryLink}
            aria-label={`Filter by topic ${label}`}
          >
            {assigned.name}
          </Link>
        </div>
        {assigned.folder && (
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
      {!selection && (
        <>
          <AppBreadcrumbs current="Question Bank" />
          <div>
            <Group justify="space-between" gap="md">
              <Title order={1}>Question Bank</Title>
              <Group gap="sm">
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
        </>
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
                  {selection && (
                    <Table.Th scope="col" w={46} aria-label="Include in script" />
                  )}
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
                  {!selection && <Table.Th scope="col" w={40} aria-label="Actions" />}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rows.map((question) => (
                  <QuestionBankRow
                    key={question.id}
                    question={question}
                    topic={renderTopic(question.categoryId)}
                    questionHref={questionHref}
                    openQuestion={() => navigate(questionHref(question.id))}
                    selection={selection}
                  />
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
