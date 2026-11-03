import { apiFetch } from "../auth/api";

export const questionLevels = ["low", "medium", "hard"] as const;

export type QuestionInput = {
  text: string;
  answer_parts: { id: string; text: string }[];
  answerEvaluationExpression: string;
  public: boolean;
  categoryId: string | null;
  internalNotes: string | null;
  internalDifficulty: (typeof questionLevels)[number];
  internalDevelopingStoryRisk: (typeof questionLevels)[number];
};

export type QuestionFieldNotes = Partial<Record<keyof QuestionInput, string>>;

export type Question = QuestionInput & {
  id: string;
  authorId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Category = { id: string; name: string };
type Annotated<T> = { value: T; notes: string };
export type ImportedQuestion = {
  newCategory: string | null;
  text: Annotated<string>;
  public: Annotated<boolean>;
  categoryId: Annotated<string | null>;
  answerParts: Annotated<{ id: number; text: string }[]>;
  answerEvaluationExpression: Annotated<string>;
  internalNotes: Annotated<string | null>;
  internalDifficulty: Annotated<QuestionInput["internalDifficulty"]>;
  internalDevelopingStoryRisk: Annotated<QuestionInput["internalDevelopingStoryRisk"]>;
};

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await apiFetch(path, init);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const message = body?.message;
    throw new Error(
      typeof message === "string"
        ? message
        : `Request failed (${response.status}). Please try again.`,
    );
  }
  return response;
}

export async function listQuestions(
  limit: number,
  after: string | undefined,
  signal: AbortSignal,
  difficultyOrder: "asc" | "desc" | null = null,
) {
  const query = new URLSearchParams({ limit: String(limit) });
  if (after) query.set("after", after);
  if (difficultyOrder) {
    query.set("sortBy", "internalDifficulty");
    query.set("sortOrder", difficultyOrder);
  }
  const response = await request(`/questions?${query}`, { signal });
  return {
    rows: (await response.json()) as Question[],
    nextCursor: response.headers.get("X-Next-Cursor"),
  };
}

type QuestionSearchResult = {
  rows: Question[];
  query: string;
  limit: number;
  offset: number;
  estimatedTotalHits: number;
};

export async function searchQuestions(
  search: string,
  limit: number,
  offset: number,
  signal: AbortSignal,
): Promise<QuestionSearchResult> {
  const query = new URLSearchParams({
    q: search,
    limit: String(limit),
    offset: String(offset),
  });
  const response = await request(`/questions/search?${query}`, { signal });
  return response.json();
}

export async function listCategories(signal: AbortSignal): Promise<Category[]> {
  const rows: Category[] = [];
  let cursor: string | null = null;
  const seen = new Set<string>();
  do {
    const query = new URLSearchParams({ limit: "100" });
    if (cursor) query.set("after", cursor);
    const response = await request(`/categories?${query}`, { signal });
    rows.push(...((await response.json()) as Category[]));
    cursor = response.headers.get("X-Next-Cursor");
    if (cursor && seen.has(cursor))
      throw new Error("The API returned a repeated page. Please reload.");
    if (cursor) seen.add(cursor);
  } while (cursor);
  return rows;
}

export async function writeJson<T>(
  path: "/questions" | "/categories" | "/ai/question-import",
  method: "POST" | "PATCH" | "DELETE",
  body: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await request(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  return response.json();
}

export const answerIdPattern =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export function duplicateQuestion(question: Question): QuestionInput {
  const ids = new Map(
    question.answer_parts.map((part) => [
      part.id.toLowerCase(),
      crypto.randomUUID(),
    ]),
  );
  return {
    text: question.text,
    public: false,
    categoryId: question.categoryId,
    internalNotes: question.internalNotes,
    internalDifficulty: question.internalDifficulty,
    internalDevelopingStoryRisk: question.internalDevelopingStoryRisk,
    answer_parts: question.answer_parts.map(({ id, text }) => ({
      id: ids.get(id.toLowerCase())!,
      text,
    })),
    answerEvaluationExpression: question.answerEvaluationExpression.replace(
      answerIdPattern,
      (id) => ids.get(id.toLowerCase()) ?? id,
    ),
  };
}

export function importedQuestionInput(draft: ImportedQuestion): QuestionInput {
  const parts = draft.answerParts.value.map((part) => ({
    ...part,
    uuid: crypto.randomUUID(),
  }));
  const ids = new Map(parts.map((part) => [part.id, part.uuid]));
  return {
    text: draft.text.value,
    public: draft.public.value,
    categoryId: draft.categoryId.value,
    internalNotes: draft.internalNotes.value,
    internalDifficulty: draft.internalDifficulty.value,
    internalDevelopingStoryRisk: draft.internalDevelopingStoryRisk.value,
    answer_parts: parts.map(({ uuid, text }) => ({ id: uuid, text })),
    // ANY's first argument is a count; all other integers are answer references.
    answerEvaluationExpression: draft.answerEvaluationExpression.value.replace(
      /\d+/g,
      (id, offset: number, expression: string) =>
        /ANY\s*\(\s*$/i.test(expression.slice(0, offset))
          ? id
          : (ids.get(Number(id)) ?? id),
    ),
  };
}
