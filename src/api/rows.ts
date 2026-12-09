import { database, result } from "./client";

export async function rows<T>(
  table: string,
  columns: string,
  order: string,
  signal: AbortSignal,
  id?: string,
  column = "id",
) {
  const all: T[] = [];
  if (id && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return all;
  for (;;) {
    let query = database().from(table).select(columns).order(order);
    if (id) query = query.eq(column, id);
    const page = (await result(
      query.range(all.length, all.length + 499).abortSignal(signal),
    )) as T[] | null;
    if (!page?.length) break;
    all.push(...page);
    if (page.length < 500) break;
  }
  return all;
}
