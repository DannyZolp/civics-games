import { database, result } from "../client";
import { rows } from "../rows";
import type { Category, TopicFolder } from "@/types/questions";

const columns = "id,name,folderId:folder_id,folder:topic_folders(id,name)";

export async function createCategory(name: string, folderId: string | null = null) {
  const category = await result(
    database()
      .from("categories")
      .insert({ name: name.trim(), folder_id: folderId })
      .select(columns)
      .single()
      .overrideTypes<Category, { merge: false }>(),
  );
  if (!category) throw new Error("The new topic could not be loaded.");
  return category;
}

export function listCategories(signal: AbortSignal) {
  return rows<Category>("categories", columns, "name", signal);
}

export async function changeCategory(
  previous: Category,
  changes: { name: string; folderId: string | null } | null,
) {
  const table = database().from("categories");
  const mutation = changes
    ? table.update({ name: changes.name.trim(), folder_id: changes.folderId })
    : table.delete();
  const matching = mutation.eq("id", previous.id).eq("name", previous.name);
  const saved = await result(
    (previous.folderId
      ? matching.eq("folder_id", previous.folderId)
      : matching.is("folder_id", null)
    )
      .select("id")
      .maybeSingle(),
  );
  if (!saved) throw new Error("This topic changed. Reopen it to use the latest version.");
}

export function listTopicFolders(signal: AbortSignal) {
  return rows<TopicFolder>("topic_folders", "id,name", "name", signal);
}

export async function createTopicFolder(name: string) {
  return (await result(
    database()
      .from("topic_folders")
      .insert({ name: name.trim() })
      .select("id,name")
      .single(),
  )) as TopicFolder;
}

export async function changeTopicFolder(previous: TopicFolder, name: string | null) {
  const table = database().from("topic_folders");
  const mutation = name === null ? table.delete() : table.update({ name: name.trim() });
  const saved = await result(
    mutation.eq("id", previous.id).eq("name", previous.name).select("id").maybeSingle(),
  );
  if (!saved)
    throw new Error("This folder changed. Reopen it to use the latest version.");
}
