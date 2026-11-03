import { z } from "zod";
import { question } from "database";
import { parseSchema } from "../common/parsing.js";

const annotated = <T extends z.ZodType>(value: T) =>
  z.strictObject({ value, notes: z.string() });

export const importedQuestionSchema = z.strictObject({
  text: annotated(z.string()),
  public: annotated(z.boolean()),
  categoryId: annotated(z.guid().nullable()),
  newCategory: z.string().nullable(),
  answerParts: annotated(
    z.array(z.strictObject({ id: z.int(), text: z.string() })),
  ),
  answerEvaluationExpression: annotated(z.string()),
  internalNotes: annotated(z.string().nullable()),
  internalDifficulty: annotated(z.enum(question.internalDifficulty.enumValues)),
  internalDevelopingStoryRisk: annotated(
    z.enum(question.internalDevelopingStoryRisk.enumValues),
  ),
});
export type ImportedQuestion = z.infer<typeof importedQuestionSchema>;

const requestSchema = z.strictObject({
  markdown: z
    .string()
    .refine((value) => value.trim().length > 0, "Markdown must not be blank"),
});

export function parseQuestionImport(body: unknown) {
  return parseSchema(requestSchema, body);
}

function addNote(field: { notes: string }, note: string) {
  field.notes = field.notes ? `${field.notes} ${note}` : note;
}

// Validate syntax and references only; never evaluate model-generated expressions.
function expressionIssues(expression: string, ids: Set<number>): string[] {
  const tokens = expression.match(/\d+|AND\b|OR\b|ANY\b|[(),]|\S/g) ?? [];
  let position = 0;
  const references = new Set<number>();
  const issues = new Set<string>();
  const peek = () => tokens[position];
  function take(token: string) {
    if (peek() !== token) throw new Error("Invalid expression syntax.");
    position++;
  }
  function integer(): number {
    const token = peek();
    if (!token || !/^[1-9]\d*$/.test(token))
      throw new Error("Use positive integer IDs and thresholds.");
    position++;
    const value = Number(token);
    if (!Number.isSafeInteger(value)) throw new Error("Integer is too large.");
    return value;
  }
  function reference(): number {
    const id = integer();
    references.add(id);
    if (!ids.has(id)) issues.add(`Answer part ${id} does not exist.`);
    return id;
  }
  function primary(depth: number): void {
    if (depth > 100) throw new Error("Expression nesting is too deep.");
    if (peek() === "(") {
      take("(");
      or(depth + 1);
      take(")");
    } else if (peek() === "ANY") {
      take("ANY");
      take("(");
      const required = integer();
      take(",");
      const members = [reference()];
      while (peek() === ",") {
        take(",");
        members.push(reference());
      }
      take(")");
      const unique = new Set(members);
      if (unique.size !== members.length)
        issues.add("ANY contains duplicate answer parts.");
      if (required > unique.size)
        issues.add("ANY threshold exceeds its answer-part count.");
    } else {
      reference();
    }
  }
  function and(depth: number): void {
    primary(depth);
    while (peek() === "AND") {
      take("AND");
      primary(depth);
    }
  }
  function or(depth: number): void {
    and(depth);
    while (peek() === "OR") {
      take("OR");
      and(depth);
    }
  }
  try {
    or(0);
    if (position !== tokens.length)
      throw new Error("Invalid expression syntax.");
    const missing = [...ids].filter((id) => !references.has(id));
    if (missing.length)
      issues.add(`Expression omits answer parts: ${missing.join(", ")}.`);
  } catch (error) {
    issues.add(
      error instanceof Error ? error.message : "Invalid expression syntax.",
    );
  }
  return [...issues];
}

export function annotateImport(
  question: ImportedQuestion,
  categoryIds: Set<string>,
): ImportedQuestion {
  if (!question.text.value.trim())
    addNote(question.text, "Question text is missing.");
  if (
    question.categoryId.value !== null &&
    !categoryIds.has(question.categoryId.value.toLowerCase())
  ) {
    addNote(
      question.categoryId,
      "Category does not exist; choose an existing category.",
    );
  }
  if (
    question.categoryId.value === null &&
    question.newCategory === null &&
    !question.categoryId.notes
  ) {
    addNote(question.categoryId, "No clear category match.");
  }
  const parts = question.answerParts.value;
  if (!parts.length)
    addNote(question.answerParts, "No answers found in the source.");
  if (parts.some((part, index) => part.id !== index + 1)) {
    addNote(
      question.answerParts,
      "Answer IDs must be sequential starting at 1.",
    );
  }
  for (const part of parts) {
    if (!part.text.trim())
      addNote(question.answerParts, `Answer part ${part.id} has no text.`);
  }
  const expression = question.answerEvaluationExpression;
  if (!expression.value.trim()) {
    addNote(expression, "Answer logic is missing; review before creation.");
  } else {
    for (const issue of expressionIssues(
      expression.value,
      new Set(parts.map((part) => part.id)),
    )) {
      addNote(expression, issue);
    }
  }
  return question;
}
