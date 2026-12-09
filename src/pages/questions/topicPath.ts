import type { Category } from "@/types/questions";

export function topicPath(
  topic: Category,
  byId: ReadonlyMap<string, Category>,
): Category[] {
  const path: Category[] = [];
  let current: Category | undefined = topic;
  while (current && !path.includes(current)) {
    path.push(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return path.reverse();
}
