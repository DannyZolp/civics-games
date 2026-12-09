import { database, result } from "../client";
import { rows } from "../rows";
import type { Question, QuestionInput } from "@/types/questions";
import type { QuestionFilters } from "./filters";

// PostgREST aliases keep the editor and archived snapshots on the same shape.
const questionColumns =
  "id,text,answer_parts,answerEvaluationExpression:answer_evaluation_expression,public,categoryId:category_id,internalNotes:internal_notes,internalDifficulty:internal_difficulty,internalDevelopingStoryRisk:internal_developing_story_risk,authorId:author_id,createdAt:created_at,updatedAt:updated_at";

export function questionRow(input: QuestionInput) {
  return {
    text: input.text,
    answer_parts: input.answer_parts,
    public: input.public,
    answer_evaluation_expression: input.answerEvaluationExpression,
    category_id: input.categoryId,
    internal_notes: input.internalNotes,
    internal_difficulty: input.internalDifficulty,
    internal_developing_story_risk: input.internalDevelopingStoryRisk,
  };
}

export async function updateQuestion(
  original: Question,
  changes: Partial<QuestionInput>,
): Promise<Question | null> {
  return (await result(
    database()
      .from("questions")
      .update(questionRow({ ...original, ...changes }))
      .eq("id", original.id)
      .eq("updated_at", original.updatedAt)
      .select(questionColumns)
      .maybeSingle(),
  )) as Question | null;
}

export async function saveQuestion(input: QuestionInput, original?: Question) {
  const row = questionRow(input);
  const table = database().from("questions");
  const change = original
    ? table.update(row).eq("id", original.id).eq("updated_at", original.updatedAt)
    : table.insert(row);
  const saved = await result(change.select("id").maybeSingle());
  if (!saved)
    throw new Error(
      "This question has changed. Reopen the editor to load the latest version.",
    );
  return String(saved.id);
}

export async function questionPage(
  term: string,
  order: "asc" | "desc" | null,
  filters: QuestionFilters,
  offset: number,
  limit: number,
  signal: AbortSignal,
) {
  const db = database();
  let query;
  if (filters.topic && filters.topic !== "none") {
    query = db
      .rpc(
        "questions_in_topic",
        { root_topic: filters.topic, search_term: term },
        { count: "exact" },
      )
      .select(questionColumns);
  } else if (term) {
    query = db
      .rpc("search_questions", { search_term: term }, { count: "exact" })
      .select(questionColumns);
  } else {
    query = db.from("questions").select(questionColumns, { count: "exact" });
  }
  if (filters.level) query = query.eq("internal_difficulty", filters.level);
  if (filters.risk) query = query.eq("internal_developing_story_risk", filters.risk);
  if (filters.visibility) query = query.eq("public", filters.visibility === "public");
  if (filters.topic === "none") query = query.is("category_id", null);

  // Answer parts are ordered JSON objects. A part exists at index N-1 for any array of at least N parts.
  if (filters.minAnswers)
    query = query.not(`answer_parts->${filters.minAnswers - 1}`, "is", null);
  if (filters.maxAnswers) query = query.is(`answer_parts->${filters.maxAnswers}`, null);

  for (const [column, from, through] of [
    ["created_at", filters.createdFrom, filters.createdThrough],
    ["updated_at", filters.updatedFrom, filters.updatedThrough],
  ] as const) {
    if (from) query = query.gte(column, new Date(from + "T00:00:00").toISOString());
    if (through) {
      const nextDay = new Date(through + "T00:00:00");
      nextDay.setDate(nextDay.getDate() + 1);
      query = query.lt(column, nextDay.toISOString());
    }
  }
  if (!term) {
    if (order) query = query.order("internal_difficulty", { ascending: order === "asc" });
    query = query.order("id");
  }
  const { data, count, error } = await query
    .range(offset, offset + limit - 1)
    .abortSignal(signal);
  // A page can disappear if questions are removed between requests.
  if (offset > 0 && error?.code === "PGRST103") return null;
  if (error) throw new Error(error.message);
  if (count === null) throw new Error("Unable to count matching questions.");
  if (offset > 0 && offset >= count) return null;
  return { rows: data as Question[], total: count };
}

export function listQuestions(signal: AbortSignal) {
  return rows<Question>("questions", questionColumns, "id", signal);
}
export async function getQuestionsById(ids: string[], signal: AbortSignal) {
  const questions: Question[] = [];
  // Bound both the URL length and each response size for large plans.
  for (let start = 0; start < ids.length; start += 100) {
    const chunk = ids.slice(start, start + 100);
    const page = await result(
      database()
        .from("questions")
        .select(questionColumns)
        .in("id", chunk)
        .abortSignal(signal),
    );
    questions.push(...(page ?? []));
  }
  return questions;
}

export async function getQuestion(id: string, signal: AbortSignal) {
  const [question] = await rows<Question>("questions", questionColumns, "id", signal, id);
  return question ?? null;
}
export function deleteQuestion(question: Question) {
  return result(
    database()
      .from("questions")
      .delete()
      .eq("id", question.id)
      .eq("updated_at", question.updatedAt)
      .select("id")
      .single(),
  );
}
