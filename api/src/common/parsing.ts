import { BadRequestException } from "@nestjs/common";
import { z } from "zod";

export function parseSchema<S extends z.ZodType>(
  schema: S,
  value: unknown,
): z.output<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0]!;
  const path = issue.path.length ? issue.path.map(String).join(".") : "request";
  throw new BadRequestException(`${path}: ${issue.message}`);
}

export function parseJson(value: string, path: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    throw new BadRequestException(`${path}: Invalid JSON`);
  }
}
