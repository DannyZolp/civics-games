import { BadRequestException } from "@nestjs/common";
import { question } from "database";
import { z } from "zod";
import { parseJson, parseSchema } from "../common/parsing.js";

const uuid = z.guid().transform((value) => value.toLowerCase());
const timestamp = z.iso
  .datetime({ offset: true })
  .refine(
    (value) => !/\.\d{4,}/.test(value),
    "Use at most three fractional digits",
  )
  .transform((value) => new Date(value))
  .refine((value) => Number.isFinite(value.getTime()), "Invalid timestamp");
const normalizeIds = <T extends string | null>(values: T[]): T[] =>
  [...new Set(values)].sort((a, b) => String(a).localeCompare(String(b)));

const answerPartsSchema = z
  .array(z.strictObject({ id: uuid, text: z.string() }))
  .refine(
    (parts) => new Set(parts.map((part) => part.id)).size === parts.length,
    "Answer part IDs must be unique within a question",
  );

export function validateAnswerParts(
  parts: { id: string }[],
  expression: string,
): void {
  const ids = new Set(parts.map((part) => part.id.toLowerCase()));
  const references = new Set(
    (
      expression.match(
        /(?<![a-z0-9_-])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![a-z0-9_-])/gi,
      ) ?? []
    ).map((id) => id.toLowerCase()),
  );
  if ([...references].some((id) => !ids.has(id))) {
    throw new BadRequestException(
      "answerEvaluationExpression references an answer part not included in answer_parts",
    );
  }
  if ([...ids].some((id) => !references.has(id))) {
    throw new BadRequestException(
      "answerEvaluationExpression must reference every answer part in answer_parts",
    );
  }
}

const createSchema = z.strictObject({
  answer_parts: answerPartsSchema.default([]),
  text: z.string(),
  answerEvaluationExpression: z.string(),
  public: z.boolean().exactOptional(),
  categoryId: uuid.nullable().exactOptional(),
  authorId: uuid.nullable().exactOptional(),
  internalNotes: z.string().nullable().exactOptional(),
  internalDifficulty: z
    .enum(question.internalDifficulty.enumValues)
    .exactOptional(),
  internalDevelopingStoryRisk: z
    .enum(question.internalDevelopingStoryRisk.enumValues)
    .exactOptional(),
});
const changesSchema = createSchema
  .extend({
    answer_parts: answerPartsSchema.exactOptional(),
    text: createSchema.shape.text.exactOptional(),
    answerEvaluationExpression:
      createSchema.shape.answerEvaluationExpression.exactOptional(),
  })
  .refine(
    (value) => Object.keys(value).length > 0,
    "changes must not be empty",
  );

const filterSchema = z
  .strictObject({
    ids: z.array(uuid).transform(normalizeIds).exactOptional(),
    categoryIds: z
      .array(uuid.nullable())
      .transform(normalizeIds)
      .exactOptional(),
    authorIds: z.array(uuid.nullable()).transform(normalizeIds).exactOptional(),
    public: z.boolean().exactOptional(),
    textContains: z.string().exactOptional(),
    createdAtFrom: timestamp.exactOptional(),
    createdAtTo: timestamp.exactOptional(),
    updatedAtFrom: timestamp.exactOptional(),
    updatedAtTo: timestamp.exactOptional(),
  })
  .superRefine((filter, ctx) => {
    for (const [from, to] of [
      ["createdAtFrom", "createdAtTo"],
      ["updatedAtFrom", "updatedAtTo"],
    ] as const) {
      if (filter[from] && filter[to] && filter[from] > filter[to]) {
        ctx.addIssue({
          code: "custom",
          path: [to],
          message: "Timestamp range is reversed",
        });
      }
    }
  });
export type NewQuestion = z.output<typeof createSchema>;
export type QuestionChanges = z.output<typeof changesSchema>;
export type QuestionFilter = z.output<typeof filterSchema>;

const selection = {
  filter: filterSchema.exactOptional(),
  all: z.literal(true).exactOptional(),
};
function validSelection(value: {
  filter?: QuestionFilter;
  all?: true;
}): boolean {
  if (value.all === true) return value.filter === undefined;
  if (!value.filter) return false;
  const keys = Object.keys(value.filter);
  return (
    keys.length > 0 && !(keys.length === 1 && value.filter.textContains === "")
  );
}
const selectionMessage =
  "Supply either a nonempty filter or all: true, never both";
const updateSchema = z
  .strictObject({ ...selection, changes: changesSchema })
  .refine(validSelection, { path: ["filter"], message: selectionMessage })
  .transform((value) => ({
    filter: value.filter ?? {},
    changes: value.changes,
  }));
const deleteSchema = z
  .strictObject(selection)
  .refine(validSelection, { path: ["filter"], message: selectionMessage })
  .transform((value) => ({ filter: value.filter ?? {} }));
export type QuestionUpdateOperation = z.output<typeof updateSchema>;
export type QuestionDeleteOperation = z.output<typeof deleteSchema>;

const querySchema = z.strictObject({
  filter: z.string().exactOptional(),
  limit: z
    .string()
    .regex(/^[1-9]\d*$/, "limit must be a positive integer")
    .transform(Number)
    .refine(
      (value) => Number.isSafeInteger(value + 1),
      "limit exceeds the supported integer range",
    )
    .default(100),
  after: uuid.exactOptional(),
  sortBy: z
    .enum(["id", "internalDifficulty", "internalDevelopingStoryRisk"])
    .default("id"),
  sortOrder: z.enum(["asc", "desc"]).default("asc"),
});

export type QuestionQuery = Omit<z.output<typeof querySchema>, "filter"> & {
  filter: QuestionFilter;
};

const searchQuerySchema = z.strictObject({
  q: z.string().trim().default(""),
  limit: z
    .string()
    .regex(/^[1-9]\d*$/, "limit must be a positive integer")
    .transform(Number)
    .pipe(z.number().int().min(1).max(100))
    .default(20),
  offset: z
    .string()
    .regex(/^(0|[1-9]\d*)$/, "offset must be a nonnegative integer")
    .transform(Number)
    .pipe(z.number().int().min(0).max(Number.MAX_SAFE_INTEGER))
    .default(0),
});

export type QuestionSearchQuery = z.output<typeof searchQuerySchema>;

export function parseSearchQuery(value: unknown): QuestionSearchQuery {
  return parseSchema(searchQuerySchema, value);
}

export function parseCreate(value: unknown): NewQuestion[] {
  const questions = parseSchema(z.array(createSchema), value);
  for (const question of questions) {
    validateAnswerParts(
      question.answer_parts,
      question.answerEvaluationExpression,
    );
  }
  return questions;
}
export function parseUpdate(value: unknown): QuestionUpdateOperation[] {
  const operations = parseSchema(z.array(updateSchema), value);
  for (const { changes } of operations) {
    if (
      changes.answer_parts !== undefined &&
      changes.answerEvaluationExpression !== undefined
    ) {
      validateAnswerParts(
        changes.answer_parts,
        changes.answerEvaluationExpression,
      );
    }
  }
  return operations;
}
export function parseDelete(value: unknown): QuestionDeleteOperation[] {
  return parseSchema(z.array(deleteSchema), value);
}
export function parseQuery(value: unknown): QuestionQuery {
  const query = parseSchema(querySchema, value);
  const filter = parseSchema(
    filterSchema,
    query.filter === undefined ? {} : parseJson(query.filter, "filter"),
  );
  return { ...query, filter };
}
