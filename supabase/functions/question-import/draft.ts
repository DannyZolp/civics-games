import { checkAnswerLogic } from "../_shared/answerLogic.ts";
import { z } from "zod";
const level = z.enum(["low", "medium", "hard"]);

const annotated = <T extends z.ZodType>(value: T) =>
  z.strictObject({ value, notes: z.string() });

export const importedQuestionSchema = z.strictObject({
  text: annotated(z.string()),
  public: annotated(z.boolean()),
  categoryId: annotated(z.guid().nullable()),
  newCategory: z.string().nullable(),
  answerParts: annotated(z.array(z.strictObject({ id: z.int(), text: z.string() }))),
  answerEvaluationExpression: annotated(z.string()),
  internalNotes: annotated(z.string().nullable()),
  internalDifficulty: annotated(level),
  internalDevelopingStoryRisk: annotated(level),
});
export const importedScriptSchema = z.strictObject({
  questions: z.array(
    z.strictObject({ isBackup: z.boolean(), question: importedQuestionSchema }),
  ),
});
export type ImportedQuestion = z.infer<typeof importedQuestionSchema>;

function addNote(field: { notes: string }, note: string) {
  field.notes = field.notes ? `${field.notes} ${note}` : note;
}

export function annotateImport(
  question: ImportedQuestion,
  categoryIds: Set<string>,
): ImportedQuestion {
  if (!question.text.value.trim()) addNote(question.text, "Question text is missing.");
  if (
    question.categoryId.value !== null &&
    !categoryIds.has(question.categoryId.value.toLowerCase())
  ) {
    addNote(question.categoryId, "Category does not exist; choose an existing category.");
  }
  if (
    question.categoryId.value === null &&
    question.newCategory === null &&
    !question.categoryId.notes
  ) {
    addNote(question.categoryId, "No clear category match.");
  }
  const parts = question.answerParts.value;
  if (!parts.length) addNote(question.answerParts, "No answers found in the source.");
  if (parts.some((part, index) => part.id !== index + 1)) {
    addNote(question.answerParts, "Answer IDs must be sequential starting at 1.");
  }
  for (const part of parts) {
    if (!part.text.trim())
      addNote(question.answerParts, `Answer part ${part.id} has no text.`);
  }
  const expression = question.answerEvaluationExpression;
  if (!expression.value.trim()) {
    addNote(expression, "Answer logic is missing; review before creation.");
  } else {
    for (const issue of checkAnswerLogic(
      expression.value,
      parts.map((part) => String(part.id)),
    ).issues) {
      addNote(expression, issue);
    }
  }
  return question;
}

export function reviewDraft(
  question: ImportedQuestion,
  categories: { id: string; name: string }[],
) {
  const { answerParts, newCategory, ...fields } = question;
  const suggestedCategory = newCategory?.trim() || null;
  if (suggestedCategory && question.categoryId.value) {
    addNote(question.categoryId, "Review the category selection.");
  }
  const existing =
    categories.find(({ id }) => id === question.categoryId.value?.toLowerCase()) ??
    categories.find(
      ({ name }) => name.trim().toLowerCase() === suggestedCategory?.toLowerCase(),
    );
  annotateImport(question, new Set(categories.map(({ id }) => id)));

  const ids = new Map<number, string>();
  const parts = question.answerParts.value.map((part) => {
    const id = crypto.randomUUID();
    ids.set(part.id, id);
    return { id, text: part.text };
  });
  // The first integer in ANY is the required count. All other integers reference answer parts.
  const expression = question.answerEvaluationExpression.value.replace(
    /\d+/g,
    (value, offset: number, source: string) =>
      /ANY\s*\(\s*$/i.test(source.slice(0, offset))
        ? value
        : (ids.get(Number(value)) ?? value),
  );
  const notes: Record<string, string> = {};
  for (const [key, field] of Object.entries({ ...fields, answer_parts: answerParts })) {
    if (field.notes.trim()) notes[key] = field.notes.trim();
  }
  return {
    input: {
      text: question.text.value,
      public: question.public.value,
      categoryId: existing?.id ?? null,
      answer_parts: parts,
      answerEvaluationExpression: expression,
      internalNotes: question.internalNotes.value,
      internalDifficulty: question.internalDifficulty.value,
      internalDevelopingStoryRisk: question.internalDevelopingStoryRisk.value,
    },
    notes,
    newCategory: existing ? null : suggestedCategory,
  };
}
