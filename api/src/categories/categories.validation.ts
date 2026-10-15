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

const createSchema = z.strictObject({
  name: z.string(),
  description: z.string().nullable().exactOptional(),
  internalNotes: z.string().nullable().exactOptional(),
});
const changesSchema = createSchema
  .extend({ name: createSchema.shape.name.exactOptional() })
  .refine(
    (value) => Object.keys(value).length > 0,
    "changes must not be empty",
  );

const filterSchema = z
  .strictObject({
    ids: z.array(uuid).transform(normalizeIds).exactOptional(),
    nameContains: z.string().exactOptional(),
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
export type NewCategory = z.output<typeof createSchema>;
export type CategoryChanges = z.output<typeof changesSchema>;
export type CategoryFilter = z.output<typeof filterSchema>;

const selection = {
  filter: filterSchema.exactOptional(),
  all: z.literal(true).exactOptional(),
};
function validSelection(value: {
  filter?: CategoryFilter;
  all?: true;
}): boolean {
  if (value.all === true) return value.filter === undefined;
  if (!value.filter) return false;
  const keys = Object.keys(value.filter);
  return (
    keys.length > 0 && !(keys.length === 1 && value.filter.nameContains === "")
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
export type CategoryUpdateOperation = z.output<typeof updateSchema>;
export type CategoryDeleteOperation = z.output<typeof deleteSchema>;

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
});

export function parseCreate(value: unknown): NewCategory[] {
  return parseSchema(z.array(createSchema), value);
}
export function parseUpdate(value: unknown): CategoryUpdateOperation[] {
  return parseSchema(z.array(updateSchema), value);
}
export function parseDelete(value: unknown): CategoryDeleteOperation[] {
  return parseSchema(z.array(deleteSchema), value);
}
export function parseQuery(value: unknown): {
  filter: CategoryFilter;
  limit: number;
  after?: string;
} {
  const query = parseSchema(querySchema, value);
  const filter = parseSchema(
    filterSchema,
    query.filter === undefined ? {} : parseJson(query.filter, "filter"),
  );
  return query.after === undefined
    ? { filter, limit: query.limit }
    : { filter, limit: query.limit, after: query.after };
}
