import type { QuestionInput, QuestionFieldNotes } from "@/types/questions";

export type ImportDraft = {
  input: QuestionInput;
  notes: QuestionFieldNotes;
  newCategory: string | null;
};

export type ImportResult =
  | { draft: ImportDraft; error?: never }
  | { error: string; draft?: never };

export type ImportProgress = {
  index: number;
  skipped: number;
  result?: ImportResult;
};
