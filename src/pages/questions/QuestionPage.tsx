import { useQuery } from "@/hooks/useQuery";
import { QueryStatus } from "@/components/QueryStatus";
import { useWrite } from "@/hooks/useWrite";
import { createCategory, listCategories } from "@/api/questions/categories";
import { getQuestion, saveQuestion, deleteQuestion } from "@/api/questions/questions";
import { Button, Group, Paper, Stack, Text, Title } from "@mantine/core";
import { AppBreadcrumbs, type BreadcrumbLink } from "@/components/AppBreadcrumbs";
import {
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Link, useLocation } from "wouter";
import { duplicateQuestion } from "./duplicateQuestion";
import type { Category, Question } from "@/types/questions";
import { NewQuestion } from "./NewQuestion/NewQuestion";
import { ViewQuestion } from "./ViewQuestion/ViewQuestion";
import { QuestionAutosave } from "./ViewQuestion/QuestionAutosave";
import { QuestionUsageStats } from "./QuestionUsageStats";
import { useQuestionHref } from "./useQuestionHref";

export function QuestionPage({
  title,
  parent,
  children,
  showTitle = true,
}: {
  title: string;
  parent?: BreadcrumbLink;
  children?: ReactNode;
  showTitle?: boolean;
}) {
  const questionHref = useQuestionHref();
  const parents = [{ label: "Question Bank", href: questionHref() }];
  if (parent) parents.push(parent);
  return (
    <Stack gap="lg" maw={900}>
      <AppBreadcrumbs parents={parents} current={title} />
      {showTitle && <Title order={1}>{title}</Title>}
      {children && (
        <Paper withBorder radius="md" p="lg">
          {children}
        </Paper>
      )}
    </Stack>
  );
}

export function CreateQuestionPage({ original }: { original?: Question }) {
  const query = useQuery(listCategories);
  const [, navigate] = useLocation();
  const questionHref = useQuestionHref();
  const [initialValues] = useState(() => original && duplicateQuestion(original));
  if (!query.data) return <QueryStatus {...query} />;
  return (
    <QuestionPage
      title={original ? "Duplicate question" : "Create question"}
      parent={original && { label: "Question details", href: questionHref(original.id) }}
    >
      <NewQuestion
        initialValues={initialValues}
        categories={query.data}
        onSubmit={async (input) => {
          const id = await saveQuestion(input);
          navigate(questionHref(id));
        }}
        onCreateCategory={createCategory}
      />
    </QuestionPage>
  );
}

export function ExistingQuestionPage({ id, action }: { id: string; action?: string }) {
  const query = useQuery(
    useCallback(
      async (signal: AbortSignal) => {
        const [question, categories] = await Promise.all([
          getQuestion(id, signal),
          listCategories(signal),
        ]);
        return { question, categories };
      },
      [id],
    ),
  );
  if (!query.data) return <QueryStatus {...query} />;
  const { question, categories } = query.data;
  if (!question) return <QuestionPage title="Question not found" />;

  return (
    <QuestionDetails
      key={id}
      fetched={question}
      categories={categories}
      refresh={query.refresh}
      action={action}
    />
  );
}

function QuestionDetails({
  fetched,
  categories,
  refresh,
  action,
}: {
  fetched: Question;
  categories: Category[];
  refresh: () => Promise<void>;
  action?: string;
}) {
  const [, navigate] = useLocation();
  const questionHref = useQuestionHref();
  const detailsLink = { label: "Question details", href: questionHref(fetched.id) };
  const { write, busy } = useWrite();
  const [edits] = useState(() => QuestionAutosave.open(fetched));
  const snapshot = useSyncExternalStore(edits.subscribe, edits.read);
  const { question } = snapshot;
  useEffect(() => {
    edits.receive(fetched);
  }, [edits, fetched]);

  switch (action) {
    case "duplicate":
      return <CreateQuestionPage original={question} />;
    case "delete":
      return (
        <QuestionPage title="Delete question" parent={detailsLink}>
          <Stack>
            <Text>Delete “{question.text}”? This cannot be undone.</Text>
            <Group justify="flex-end">
              <Button component={Link} href={questionHref()} variant="default">
                Cancel
              </Button>
              <Button
                color="red"
                loading={busy}
                onClick={async () => {
                  if (await write(() => deleteQuestion(question)))
                    navigate(questionHref());
                }}
              >
                Delete question
              </Button>
            </Group>
          </Stack>
        </QuestionPage>
      );
    case "edit":
    case undefined:
      return (
        <QuestionPage
          title={action === "edit" ? "Edit question" : "Question details"}
          parent={action === "edit" ? detailsLink : undefined}
          showTitle={false}
        >
          <ViewQuestion
            key={action ?? "view"}
            editing={action === "edit"}
            edits={edits}
            snapshot={snapshot}
            categories={categories}
            onCategoryCreated={refresh}
          />
          {!action && <QuestionUsageStats questionId={question.id} />}
        </QuestionPage>
      );
    default:
      return <QuestionPage title="Page not found" parent={detailsLink} />;
  }
}
