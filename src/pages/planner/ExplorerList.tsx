import { useState, type DragEvent, type ReactNode } from "react";
import { Paper, Text } from "@mantine/core";
import { IconListNumbers, IconGripVertical } from "@tabler/icons-react";
import { Link } from "wouter";
import { canMoveItem } from "./folders";
import type { PlannerItem } from "@/types/planner";
import { FolderButton } from "@/components/FolderButton";
import classes from "@/components/FolderList.module.css";

type Props = {
  items: PlannerItem[];
  expanded: string[];
  toggle: (id: string) => void;
  move: (id: string, parentId: string | null) => void;
  actions: (item: PlannerItem) => ReactNode;
};

const dragType = "application/x-civics-planner-item";

export function ExplorerList({ items, expanded, toggle, move, actions }: Props) {
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string>();
  const children = new Map<string | null, PlannerItem[]>();
  for (const item of items) {
    if (!children.has(item.parentId)) children.set(item.parentId, []);
    children.get(item.parentId)!.push(item);
  }
  for (const siblings of children.values()) {
    siblings.sort(
      (a, b) =>
        Number(b.kind === "folder") - Number(a.kind === "folder") ||
        a.name.localeCompare(b.name, undefined, { numeric: true }),
    );
  }

  function endDrag() {
    setDraggedId(null);
    setHovered(undefined);
  }

  function dropTarget(parentId: string | null) {
    const key = parentId ?? "planner-root";
    const allowed = draggedId !== null && canMoveItem(items, draggedId, parentId);
    return {
      "data-drop-target": (allowed && hovered === key) || undefined,
      onDragOver(event: DragEvent) {
        if (!allowed) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setHovered(key);
      },
      onDragLeave(event: DragEvent) {
        if (
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        )
          return;
        setHovered((current) => (current === key ? undefined : current));
      },
      onDrop(event: DragEvent) {
        event.preventDefault();
        if (allowed && event.dataTransfer.getData(dragType) === draggedId)
          move(draggedId, parentId);
        endDrag();
      },
    };
  }

  function renderItems(parentId: string | null, depth: number): ReactNode {
    const siblings = children.get(parentId) ?? [];
    const paddingInlineStart = `calc(var(--mantine-spacing-xs) + ${Math.min(depth, 6)} * var(--folder-indent))`;
    if (!siblings.length) {
      return (
        <li className={classes.emptyRow} style={{ paddingInlineStart }}>
          {parentId ? "Empty folder" : "No judge scripts yet."}
        </li>
      );
    }

    return siblings.map((item) => {
      const folder = item.kind === "folder";
      const open = folder && expanded.includes(item.id);
      const count = children.get(item.id)?.length ?? 0;
      const details =
        item.kind === "plan"
          ? `${item.questionIds.length} ${item.questionIds.length === 1 ? "question" : "questions"}`
          : `${count} ${count === 1 ? "item" : "items"}`;
      return (
        <li key={item.id}>
          <div
            draggable
            className={classes.fileRow}
            style={{ paddingInlineStart }}
            data-dragging={draggedId === item.id || undefined}
            onDragStart={(event) => {
              event.dataTransfer.setData(dragType, item.id);
              event.dataTransfer.effectAllowed = "move";
              setDraggedId(item.id);
            }}
            onDragEnd={endDrag}
            {...(folder ? dropTarget(item.id) : {})}
          >
            <IconGripVertical size={14} className={classes.grip} aria-hidden="true" />
            {folder ? (
              <FolderButton
                open={open}
                listId={`folder-${item.id}`}
                onClick={() => toggle(item.id)}
              >
                {item.name}
              </FolderButton>
            ) : (
              <Link
                href={`/judge-scripts/${item.id}`}
                draggable={false}
                className={classes.fileLink}
              >
                <IconListNumbers
                  size={20}
                  className={classes.planIcon}
                  aria-hidden="true"
                />
                <span>{item.name}</span>
              </Link>
            )}
            <Text size="xs" c="dimmed" className={classes.itemCount}>
              {details}
            </Text>
            <div className={classes.itemActions}>{actions(item)}</div>
          </div>
          {open && (
            <ul
              role="list"
              id={`folder-${item.id}`}
              aria-label={item.name}
              className={classes.fileList}
            >
              {renderItems(item.id, depth + 1)}
            </ul>
          )}
        </li>
      );
    });
  }

  return (
    <Paper withBorder radius="md" className={classes.explorer}>
      <ul role="list" aria-label="Judge scripts and folders" className={classes.fileList}>
        {renderItems(null, 0)}
      </ul>
      {draggedId && canMoveItem(items, draggedId, null) && (
        <div className={classes.rootDrop} {...dropTarget(null)}>
          Drop here to move to the top level
        </div>
      )}
    </Paper>
  );
}
