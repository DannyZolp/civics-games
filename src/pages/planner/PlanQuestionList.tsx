import { useCallback, useRef, useState } from "react";
import { ActionIcon, Checkbox, Menu, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconDots, IconGripVertical, IconTrash } from "@tabler/icons-react";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useQuery } from "@/hooks/useQuery";
import { QueryStatus } from "@/components/QueryStatus";
import { QuestionDifficulty } from "@/components/QuestionDifficulty";
import { getQuestionsById } from "@/api/questions/questions";
import { setBackupQuestion } from "@/api/planner/items";
import type { Question } from "@/types/questions";
import explorer from "@/components/FolderList.module.css";
import classes from "./planner.module.css";

export function PlanQuestionList({
  ids,
  backupIds,
  busy,
  onChange,
  planId,
  refresh,
}: {
  ids: string[];
  backupIds: string[];
  busy: boolean;
  onChange: (ids: string[]) => void;
  planId: string;
  refresh: () => Promise<void>;
}) {
  const questionKey = ids.join(",");
  const query = useQuery(
    useCallback(
      (signal: AbortSignal) => getQuestionsById(questionKey.split(","), signal),
      [questionKey],
    ),
  );
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  if (!query.data) return <QueryStatus {...query} />;
  const questions = new Map(query.data.map((q) => [q.id, q]));
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={({ active, over }) => {
        if (!over || active.id === over.id) return;
        const from = ids.indexOf(String(active.id));
        const to = ids.indexOf(String(over.id));
        if (from !== -1 && to !== -1) onChange(arrayMove(ids, from, to));
      }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ol className={explorer.fileList} aria-label="Script questions" aria-busy={busy}>
          {ids.map((id, index) => (
            <QuestionRow
              key={id}
              id={id}
              question={questions.get(id)}
              number={index + 1}
              canReorder={ids.length > 1 && !busy}
              busy={busy}
              backup={backupIds.includes(id)}
              planId={planId}
              refresh={refresh}
              onRemove={() => onChange(ids.filter((entry) => entry !== id))}
            />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}

function QuestionRow({
  id,
  question,
  number,
  canReorder,
  backup,
  busy,
  planId,
  refresh,
  onRemove,
}: {
  id: string;
  question?: Question;
  number: number;
  canReorder: boolean;
  onRemove: () => void;
  backup: boolean;
  busy: boolean;
  planId: string;
  refresh: () => Promise<void>;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled: !canReorder });
  const [optimistic, setOptimistic] = useState<boolean | null>(null);
  const isBackup = optimistic ?? backup;
  const pending = useRef<{ checked: boolean } | null>(null);
  const removeButton = useRef<HTMLButtonElement>(null);

  async function toggleBackup(checked: boolean) {
    setOptimistic(checked);
    const alreadySaving = pending.current !== null;
    pending.current = { checked };
    if (alreadySaving) return;

    // Keep one write in flight per question. A second click records the latest intent immediately.
    let confirmed = backup;
    while (pending.current) {
      const change: { checked: boolean } = pending.current;
      try {
        await setBackupQuestion(planId, id, change.checked);
        confirmed = change.checked;
      } catch (error) {
        if (pending.current === change) {
          setOptimistic(confirmed);
          notifications.show({
            color: "red",
            title: "Could not save backup question",
            message: error instanceof Error ? error.message : "Please try again.",
          });
        }
      }
      if (pending.current === change) {
        await refresh();
        if (pending.current === change) {
          pending.current = null;
          setOptimistic(null);
        }
      }
    }
  }

  return (
    <li
      ref={setNodeRef}
      className={`${explorer.fileRow} ${classes.questionRow}`}
      data-dragging={isDragging || undefined}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <ActionIcon
        ref={setActivatorNodeRef}
        className={classes.dragHandle}
        bg="transparent"
        variant="subtle"
        size="sm"
        color="gray"
        {...attributes}
        {...listeners}
        disabled={!canReorder}
        aria-label={`Reorder question ${number}`}
        title="Drag to reorder"
      >
        <IconGripVertical size={14} aria-hidden="true" />
      </ActionIcon>
      <span className={classes.questionNumber} aria-hidden="true">
        {number}.
      </span>
      <div className={classes.questionText}>
        <Text size="sm" fw={isBackup ? 400 : 600} c={isBackup ? "dimmed" : undefined}>
          {isBackup && <strong>Backup · </strong>}
          {question?.text ?? "Question unavailable"}
        </Text>
        {question && (
          <Text size="sm" c="dimmed" mt={3}>
            {question.answer_parts.map((part) => part.text).join(", ")}
          </Text>
        )}
      </div>
      {question && <QuestionDifficulty level={question.internalDifficulty} />}
      <Menu position="bottom-end" withinPortal>
        <Menu.Target>
          <ActionIcon
            variant="subtle"
            color="gray"
            disabled={busy}
            className={explorer.itemActions}
            aria-label={`Actions for question ${number}`}
            title="Question actions"
          >
            <IconDots size={18} aria-hidden="true" />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Checkbox
            label="Backup Question"
            size="sm"
            px="sm"
            py="xs"
            role="menuitemcheckbox"
            checked={isBackup}
            aria-checked={isBackup}
            disabled={busy}
            tabIndex={-1}
            data-menu-item
            onChange={(event) => void toggleBackup(event.currentTarget.checked)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.click();
              }
              if (
                event.key === "ArrowDown" ||
                event.key === "ArrowUp" ||
                event.key === "End"
              ) {
                event.preventDefault();
                event.stopPropagation();
                removeButton.current?.focus();
              }
            }}
          />
          <Menu.Divider />
          <Menu.Item
            ref={removeButton}
            color="red"
            leftSection={<IconTrash size={16} aria-hidden="true" />}
            disabled={busy}
            onClick={onRemove}
          >
            Remove from script
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </li>
  );
}
