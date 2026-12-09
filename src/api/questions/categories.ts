import { database, result } from "../client";
import { rows } from "../rows";
import type { Category } from "@/types/questions";

const columns = "id,name,parentId:parent_id";

export async function createCategory(name: string, parentId: string | null = null) {
  const category = await result(
    database()
      .from("categories")
      .insert({ name: name.trim(), parent_id: parentId })
      .select(columns)
      .single(),
  );
  return category as Category;
}

export function listCategories(signal: AbortSignal) {
  return rows<Category>("categories", columns, "name", signal);
}

export async function changeCategory(
  previous: Category,
  changes: { name: string; parentId: string | null } | null,
) {
  const table = database().from("categories");
  const mutation = changes
    ? table.update({ name: changes.name.trim(), parent_id: changes.parentId })
    : table.delete();
  const matching = mutation.eq("id", previous.id).eq("name", previous.name);
  const saved = await result(
    (previous.parentId
      ? matching.eq("parent_id", previous.parentId)
      : matching.is("parent_id", null)
    )
      .select("id")
      .maybeSingle(),
  );
  if (!saved) throw new Error("This topic changed. Reopen it to use the latest version.");
}
