import Papa from "papaparse";
import {
  importedQuestionInput,
  writeJson,
  type ImportedQuestion,
  type QuestionInput,
  type QuestionFieldNotes,
} from "./questions";

export function csvQuestionSources(csv: string): string[] {
  const parsed = Papa.parse<string[]>(csv, {
    delimiter: ",",
    skipEmptyLines: "greedy",
  });
  if (parsed.errors.length)
    throw new Error(`Invalid CSV: ${parsed.errors[0].message}`);
  const [header, ...rows] = parsed.data;
  if (!header || !rows.length)
    throw new Error("Include a header row and at least one question.");
  const headers = header.map((value) => value.trim());
  if (
    headers.some((value) => !value) ||
    new Set(headers).size !== headers.length
  )
    throw new Error("Each column must have a unique, nonempty header.");
  return rows.map((row, index) => {
    if (row.length !== headers.length)
      throw new Error(
        `Question ${index + 1} has ${row.length} columns; the header has ${headers.length}.`,
      );
    return `Import the single question in this CSV record. The first row contains column headers.\n\n${Papa.unparse([headers, row])}`;
  });
}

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

export async function prepareQuestion(
  markdown: string,
  signal: AbortSignal,
): Promise<ImportDraft> {
  const draft = await writeJson<ImportedQuestion>(
    "/ai/question-import",
    "POST",
    { markdown },
    signal,
  );
  return {
    newCategory: draft.newCategory,
    input: importedQuestionInput(draft),
    notes: {
      text: draft.text.notes.trim() || undefined,
      public: draft.public.notes.trim() || undefined,
      categoryId: draft.categoryId.notes.trim() || undefined,
      answer_parts: draft.answerParts.notes.trim() || undefined,
      answerEvaluationExpression:
        draft.answerEvaluationExpression.notes.trim() || undefined,
      internalNotes: draft.internalNotes.notes.trim() || undefined,
      internalDifficulty: draft.internalDifficulty.notes.trim() || undefined,
      internalDevelopingStoryRisk:
        draft.internalDevelopingStoryRisk.notes.trim() || undefined,
    },
  };
}

// Keep the current review plus three upcoming rows ready or in flight.
export class QuestionImportQueue {
  private index = 0;
  private skipped = 0;
  private stopped = false;
  private results = new Map<number, ImportResult>();
  private requests = new Map<number, AbortController>();

  private sources: string[];
  private prepare: typeof prepareQuestion;
  private onChange: (progress: ImportProgress) => void;

  constructor(
    sources: string[],
    prepare: typeof prepareQuestion,
    onChange: (progress: ImportProgress) => void,
  ) {
    this.sources = sources;
    this.prepare = prepare;
    this.onChange = onChange;
  }

  start() {
    this.fill();
  }

  advance() {
    if (this.stopped || !this.results.get(this.index)?.draft) return;
    this.next();
  }

  skip(index: number) {
    if (this.stopped || index !== this.index || index >= this.sources.length)
      return;
    this.requests.get(index)?.abort();
    this.requests.delete(index);
    this.skipped += 1;
    this.next();
  }

  private next() {
    this.results.delete(this.index);
    this.index += 1;
    this.publish();
  }

  retry() {
    if (!this.results.get(this.index)?.error) return;
    this.results.delete(this.index);
    this.publish();
  }

  stop() {
    this.stopped = true;
    for (const controller of this.requests.values()) controller.abort();
    this.requests.clear();
    this.results.clear();
  }

  private publish() {
    if (this.stopped) return;
    this.onChange({
      index: this.index,
      skipped: this.skipped,
      result: this.results.get(this.index),
    });
    this.fill();
  }

  private fill() {
    if (this.stopped) return;
    const end = Math.min(
      this.sources.length,
      this.index + (this.results.get(this.index)?.draft ? 4 : 3),
    );
    for (let index = this.index; index < end; index += 1) {
      if (this.results.has(index) || this.requests.has(index)) continue;
      const controller = new AbortController();
      this.requests.set(index, controller);
      void this.prepare(this.sources[index], controller.signal)
        .then((draft) => {
          if (!this.stopped && !controller.signal.aborted)
            this.results.set(index, { draft });
        })
        .catch((error: unknown) => {
          if (!this.stopped && !controller.signal.aborted)
            this.results.set(index, {
              error:
                error instanceof Error
                  ? error.message
                  : "Unable to prepare this question.",
            });
        })
        .finally(() => {
          this.requests.delete(index);
          this.publish();
        });
    }
  }
}
