import type { BankMatch, ScriptDraft, ScriptEntry } from "@/api/planner/scriptQuestions";
import { questionRow } from "@/api/questions/questions";
import type { QuestionInput } from "@/types/questions";

export type Choice = {
  id: string;
  text: string;
  input?: QuestionInput;
  reviewedMatchIds?: string[];
};
export type ReviewRow = {
  draft: ScriptDraft;
  candidates: BankMatch[];
  choice?: Choice;
  skipped?: boolean;
};

export const promptKey = (text: string) =>
  text.trim().replace(/\s+/gu, " ").toLowerCase();

export function scriptEntries(rows: ReviewRow[]): ScriptEntry[] {
  const staged = new Map(
    rows.flatMap(({ choice }) => (choice?.input ? [[choice.id, choice] as const] : [])),
  );
  const createdByPrompt = new Map<string, string[]>();
  return rows.flatMap(({ choice, draft, skipped }) => {
    if (skipped) return [];
    if (!choice) throw new Error("Review every remaining question before saving.");
    const source = staged.get(choice.id);
    staged.delete(choice.id);
    const entry: ScriptEntry = {
      id: choice.id,
      text: choice.text,
      isBackup: draft.isBackup,
    };
    if (source?.input) {
      // Saving in script order can insert another explicitly reviewed draft first.
      const key = promptKey(choice.text);
      const earlier = createdByPrompt.get(key) ?? [];
      entry.newQuestion = questionRow(source.input);
      entry.reviewedMatchIds = [
        ...new Set([...(source.reviewedMatchIds ?? []), ...earlier]),
      ];
      createdByPrompt.set(key, [...earlier, choice.id]);
    }
    return [entry];
  });
}
