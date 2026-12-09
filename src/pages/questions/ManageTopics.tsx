import { useState, type DragEvent, type ReactNode } from "react";
import {
  ActionIcon,
  Button,
  Group,
  Menu,
  Modal,
  Select,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { IconDots, IconGripVertical, IconPlus } from "@tabler/icons-react";
import { changeCategory, createCategory } from "@/api/questions/categories";
import { useWrite } from "@/hooks/useWrite";
import type { Category } from "@/types/questions";
import { topicPath } from "./topicPath";
import classes from "./topics.module.css";

type Editor =
  { kind: "edit"; original?: Category } | { kind: "delete"; original: Category };
const topLevel = "top-level";
const topicDragType = "application/x-civics-topic";

export function ManageTopics({
  topics,
  onClose,
  onRefresh,
  onDeleted,
}: {
  topics: Category[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onDeleted: (id: string) => void;
}) {
  const [editor, setEditor] = useState<Editor>();
  const [name, setName] = useState("");
  const [parent, setParent] = useState<string | null>(null);
  const [dragged, setDragged] = useState<Category>();
  const [hovered, setHovered] = useState<string>();
  const { write, busy } = useWrite(onRefresh);
  const byId = new Map(topics.map((topic) => [topic.id, topic]));
  const children = new Map<string | null, Category[]>();
  for (const topic of topics) {
    const siblings = children.get(topic.parentId);
    if (siblings) siblings.push(topic);
    else children.set(topic.parentId, [topic]);
  }

  function edit(original?: Category, parentId = original?.parentId ?? null) {
    setEditor({ kind: "edit", original });
    setName(original?.name ?? "");
    setParent(parentId);
  }

  function dropTarget(target: Category | null) {
    const key = target?.id ?? topLevel;
    const parentId = target?.id ?? null;
    const allowed =
      dragged &&
      !busy &&
      dragged.parentId !== parentId &&
      (!target || !topicPath(target, byId).some((topic) => topic.id === dragged.id));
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
        if (allowed && event.dataTransfer.getData(topicDragType) === dragged.id) {
          void write(() => changeCategory(dragged, { name: dragged.name, parentId }));
        }
        setDragged(undefined);
        setHovered(undefined);
      },
    };
  }

  function renderBranch(parentId: string | null, depth: number): ReactNode {
    const branch = children.get(parentId);
    if (!branch?.length) return null;
    return (
      <ul
        role="list"
        className={classes.branch}
        aria-label={parentId ? `Subtopics of ${byId.get(parentId)?.name}` : "Topics"}
      >
        {branch.map((topic) => (
          <li key={topic.id}>
            <div
              className={classes.row}
              style={{ paddingInlineStart: 8 + Math.min(depth, 8) * 12 }}
              draggable={!busy}
              onDragStart={(event) => {
                event.dataTransfer.setData(topicDragType, topic.id);
                event.dataTransfer.effectAllowed = "move";
                setDragged(topic);
              }}
              onDragEnd={() => {
                setDragged(undefined);
                setHovered(undefined);
              }}
              {...dropTarget(topic)}
            >
              <IconGripVertical size={16} aria-hidden="true" className={classes.grip} />
              <Text size="sm" className={classes.topicName}>
                {topic.name}
              </Text>
              <Menu position="bottom-end">
                <Menu.Target>
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    disabled={busy}
                    aria-label={`Actions for ${topic.name}`}
                  >
                    <IconDots size={18} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item onClick={() => edit(undefined, topic.id)}>
                    Add subtopic
                  </Menu.Item>
                  <Menu.Item onClick={() => edit(topic)}>Edit topic</Menu.Item>
                  <Menu.Item
                    color="red"
                    onClick={() => setEditor({ kind: "delete", original: topic })}
                  >
                    Delete topic
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            </div>
            {renderBranch(topic.id, depth + 1)}
          </li>
        ))}
      </ul>
    );
  }

  const original = editor?.original;
  const duplicate = topics.some(
    (topic) =>
      topic.id !== original?.id &&
      topic.name.trim().toLowerCase() === name.trim().toLowerCase(),
  );
  const title =
    editor?.kind === "delete"
      ? "Delete topic"
      : editor
        ? original
          ? "Edit topic"
          : "New topic"
        : "Manage Topics";
  return (
    <Modal opened onClose={onClose} title={title} size="lg" centered>
      {editor?.kind === "edit" ? (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (!name.trim() || duplicate) return;
            const saved = await write(() =>
              original
                ? changeCategory(original, { name, parentId: parent })
                : createCategory(name, parent),
            );
            if (saved) setEditor(undefined);
          }}
        >
          <Stack>
            <TextInput
              autoFocus
              required
              label="Topic name"
              value={name}
              error={duplicate && "A topic already has this name."}
              onChange={(event) => setName(event.currentTarget.value)}
            />
            <Select
              label="Parent topic"
              searchable
              allowDeselect={false}
              data={[
                { value: topLevel, label: "Top level" },
                ...topics.flatMap((topic) => {
                  const path = topicPath(topic, byId);
                  return path.some((entry) => entry.id === original?.id)
                    ? []
                    : [
                        {
                          value: topic.id,
                          label: path.map((entry) => entry.name).join(" / "),
                        },
                      ];
                }),
              ]}
              value={parent ?? topLevel}
              onChange={(value) => setParent(value === topLevel ? null : value)}
            />
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setEditor(undefined)}>
                Cancel
              </Button>
              <Button type="submit" loading={busy} disabled={!name.trim() || duplicate}>
                {original ? "Save changes" : "Create topic"}
              </Button>
            </Group>
          </Stack>
        </form>
      ) : editor?.kind === "delete" ? (
        <Stack>
          <Text>
            Delete “{editor.original.name}”? Its questions will become uncategorized and
            its direct subtopics will move to the top level.
          </Text>
          <Group justify="flex-end">
            <Button autoFocus variant="default" onClick={() => setEditor(undefined)}>
              Cancel
            </Button>
            <Button
              color="red"
              loading={busy}
              onClick={async () => {
                if (await write(() => changeCategory(editor.original, null))) {
                  onDeleted(editor.original.id);
                  setEditor(undefined);
                }
              }}
            >
              Delete topic
            </Button>
          </Group>
        </Stack>
      ) : (
        <Stack gap="sm">
          <Group justify="space-between">
            <Text size="sm" c="dimmed">
              Drag a topic onto another to nest it, or change its parent in Edit topic.
            </Text>
            <Button
              autoFocus
              data-autofocus
              size="xs"
              leftSection={<IconPlus size={14} />}
              onClick={() => edit()}
            >
              New topic
            </Button>
          </Group>
          {dragged?.parentId && (
            <div className={classes.rootDrop} {...dropTarget(null)}>
              Drop here to move to the top level
            </div>
          )}
          {topics.length ? (
            renderBranch(null, 0)
          ) : (
            <Text size="sm" c="dimmed">
              No topics yet.
            </Text>
          )}
        </Stack>
      )}
    </Modal>
  );
}
