import type { Folder, PlannerItem } from "@/types/planner";

export function folderPath(items: PlannerItem[], id: string | null): Folder[] {
  const path: Folder[] = [];
  let folder = items.find((item) => item.id === id);
  while (folder?.kind === "folder" && !path.includes(folder)) {
    path.unshift(folder);
    const parentId = folder.parentId;
    folder = items.find((item) => item.id === parentId);
  }
  return path;
}

export function canMoveItem(items: PlannerItem[], id: string, parentId: string | null) {
  const item = items.find((entry) => entry.id === id);
  if (!item || item.parentId === parentId) return false;
  if (
    parentId !== null &&
    !items.some((entry) => entry.kind === "folder" && entry.id === parentId)
  )
    return false;
  if (item.kind !== "folder") return true;

  return (
    !folderPath(items, parentId).some((folder) => folder.id === id) &&
    !items.some(
      (entry) =>
        entry.kind === "folder" &&
        entry.parentId === parentId &&
        entry.name.toLowerCase() === item.name.toLowerCase(),
    )
  );
}
