import { FunctionsHttpError } from "@supabase/supabase-js";
import { database, result } from "../client";
import { questionRow } from "../questions/questions";
import type { ImportDraft } from "@/types/question-import";
import type { Category, QuestionInput } from "@/types/questions";

export type ScriptDraft = ImportDraft & { isBackup: boolean };
export type BankMatch = Pick<QuestionInput, "text" | "answer_parts"> & { id: string };
export type ScriptEntry = {
  id: string;
  text: string;
  isBackup: boolean;
  reviewedMatchIds?: string[];
  newQuestion?: ReturnType<typeof questionRow>;
};

export async function parseJudgeScript(
  source: File | string,
  signal: AbortSignal,
): Promise<string[]> {
  let body: FormData | string;
  if (typeof source === "string") {
    body = source;
  } else {
    body = new FormData();
    body.append("file", source, source.name);
  }
  const { data, error } = await database().functions.invoke<unknown>(
    "parse-judge-script",
    {
      body,
      signal,
      headers:
        typeof body === "string"
          ? { "Content-Type": "text/markdown; charset=utf-8" }
          : undefined,
    },
  );
  signal.throwIfAborted();
  if (error instanceof FunctionsHttpError) {
    const details = await error.context.json().catch(() => null);
    throw new Error(details?.error || "Could not parse the judge script.");
  }
  if (error) throw error;
  if (
    !Array.isArray(data) ||
    !data.every((pair) => typeof pair === "string" && pair.trim())
  ) {
    throw new Error(
      "The parser returned an incomplete list of question and answer pairs.",
    );
  }
  return data;
}

export async function matchScriptQuestions(prompts: string[], signal?: AbortSignal) {
  const request = database().rpc("match_script_questions", { prompts });
  const matches = await result<BankMatch[][] | null>(
    signal ? request.abortSignal(signal) : request,
  );
  if (!matches || matches.length !== prompts.length)
    throw new Error("Unable to check all questions against the bank.");
  return matches;
}

export function commitImportedScript(
  id: string,
  name: string,
  parentId: string | null,
  entries: ScriptEntry[],
  topics: Category[],
) {
  return result(
    database().rpc("commit_imported_script", {
      script_id: id,
      script_name: name,
      parent_id: parentId,
      entries,
      new_categories: topics.map(({ id, name }) => ({ id, name })),
    }),
  );
}
