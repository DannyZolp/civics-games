import { useState, type DragEvent } from "react";
import {
  ActionIcon,
  Button,
  Group,
  Menu,
  Modal,
  Paper,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import {
  IconChevronDown,
  IconDotsVertical,
  IconFolder,
  IconGripVertical,
  IconPlus,
  IconSearch,
  IconTag,
} from "@tabler/icons-react";
import {
  changeCategory,
  changeTopicFolder,
  createCategory,
  createTopicFolder,
  listCategories,
  listTopicFolders,
} from "@/api/questions/categories";
import { AppBreadcrumbs } from "@/components/AppBreadcrumbs";
import { FolderButton } from "@/components/FolderButton";
import folderStyles from "@/components/FolderList.module.css";
import { QueryStatus } from "@/components/QueryStatus";
import { useQuery } from "@/hooks/useQuery";
import { useWrite } from "@/hooks/useWrite";
import type { Category, TopicFolder } from "@/types/questions";
import classes from "./topics.module.css";

const unfiled = "unfiled";
const dragType = "application/x-civics-topic";

type Editor =
  | { kind: "folder"; original?: TopicFolder; action: "edit" | "delete" }
  | {
      kind: "topic";
      original?: Category;
      action: "edit" | "move" | "delete";
      folderId?: string;
    };

async function loadDirectory(signal: AbortSignal) {
  const [topics, folders] = await Promise.all([
    listCategories(signal),
    listTopicFolders(signal),
  ]);
  return { topics, folders };
}

export function ManageTopics() {
  const query = useQuery(loadDirectory);
  return (
    <Stack gap="lg" maw={1000}>
      <AppBreadcrumbs section="Question Bank" current="Manage Topics" />
      {query.data ? (
        <TopicDirectory {...query.data} refresh={query.refresh} />
      ) : (
        <QueryStatus {...query} />
      )}
    </Stack>
  );
}

function TopicDirectory({
  topics,
  folders,
  refresh,
}: {
  topics: Category[];
  folders: TopicFolder[];
  refresh: () => Promise<void>;
}) {
  const [editor, setEditor] = useState<Editor>();
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<string[]>([]);
  const [searchCollapsed, setSearchCollapsed] = useState<string[]>([]);
  const [dragged, setDragged] = useState<Category>();
  const [hovered, setHovered] = useState<string | null>();
  const { write, busy } = useWrite(refresh);
  const term = search.trim().toLowerCase();
  const matches = (name: string) => name.toLowerCase().includes(term);
  const members = new Map<string | null, Category[]>();
  for (const topic of topics) {
    const siblings = members.get(topic.folderId);
    if (siblings) siblings.push(topic);
    else members.set(topic.folderId, [topic]);
  }
  const unfiledTopics = (members.get(null) ?? []).filter((topic) => matches(topic.name));
  const shownFolders = folders.flatMap((folder) => {
    const contents = members.get(folder.id) ?? [];
    if (matches(folder.name)) return [{ folder, contents }];
    const matching = contents.filter((topic) => matches(topic.name));
    return matching.length ? [{ folder, contents: matching }] : [];
  });

  function endDrag() {
    setDragged(undefined);
    setHovered(undefined);
  }

  function dropTarget(folderId: string | null) {
    const allowed = dragged && dragged.folderId !== folderId && !busy;
    return {
      onDragOver(event: DragEvent) {
        if (!allowed) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setHovered(folderId);
      },
      onDragLeave(event: DragEvent) {
        if (
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        )
          return;
        setHovered((old) => (old === folderId ? undefined : old));
      },
      onDrop(event: DragEvent) {
        if (!allowed || event.dataTransfer.getData(dragType) !== dragged.id) return;
        event.preventDefault();
        void write(() => changeCategory(dragged, { name: dragged.name, folderId }));
        endDrag();
      },
    };
  }

  function renderTopic(topic: Category) {
    const edit = () => setEditor({ kind: "topic", action: "edit", original: topic });
    return (
      <li
        key={topic.id}
        className={`${folderStyles.fileRow} ${classes.row}`}
        data-dragging={dragged?.id === topic.id || undefined}
      >
        <span
          className={classes.handle}
          title={`Drag ${topic.name}`}
          draggable={!busy}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData(dragType, topic.id);
            setDragged(topic);
          }}
          onDragEnd={endDrag}
        >
          <IconGripVertical size={17} aria-hidden="true" />
        </span>
        <IconTag size={18} className={classes.topicIcon} aria-hidden="true" />
        <Text size="sm" fw={600} className={classes.name}>
          {topic.name}
        </Text>
        <Menu position="bottom-end">
          <Menu.Target>
            <ActionIcon
              variant="subtle"
              color="gray"
              disabled={busy}
              aria-label={`Actions for topic ${topic.name}`}
              className={folderStyles.itemActions}
            >
              <IconDotsVertical size={18} aria-hidden="true" />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item onClick={edit}>Edit topic</Menu.Item>
            <Menu.Item
              disabled={!folders.length}
              onClick={() =>
                setEditor({ kind: "topic", action: "move", original: topic })
              }
            >
              Move topic
            </Menu.Item>
            <Menu.Item
              color="red"
              onClick={() =>
                setEditor({ kind: "topic", action: "delete", original: topic })
              }
            >
              Delete topic
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </li>
    );
  }

  return (
    <>
      <Group justify="space-between">
        <Title order={1}>Manage Topics</Title>
        <Menu position="bottom-end">
          <Menu.Target>
            <Button
              disabled={busy}
              rightSection={<IconChevronDown size={16} aria-hidden="true" />}
            >
              Create
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item
              leftSection={<IconFolder size={16} />}
              onClick={() => setEditor({ kind: "folder", action: "edit" })}
            >
              New Folder
            </Menu.Item>
            <Menu.Item
              leftSection={<IconTag size={16} />}
              onClick={() => setEditor({ kind: "topic", action: "edit" })}
            >
              New Topic
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </Group>
      <TextInput
        aria-label="Search topics"
        placeholder="Search folders and topics"
        leftSection={<IconSearch size={16} />}
        value={search}
        onChange={(event) => {
          setSearch(event.currentTarget.value);
          setSearchCollapsed([]);
        }}
      />
      <Paper
        withBorder
        radius="md"
        className={`${folderStyles.explorer} ${classes.directory}`}
      >
        <ul role="list" aria-label="Folders and topics" className={folderStyles.fileList}>
          {shownFolders.map(({ folder, contents }) => {
            const open = term
              ? !searchCollapsed.includes(folder.id)
              : expanded.includes(folder.id);
            const listId = `topics-in-${folder.id}`;
            return (
              <li key={folder.id} {...dropTarget(folder.id)}>
                <div
                  className={`${folderStyles.fileRow} ${classes.row}`}
                  data-drop-target={hovered === folder.id || undefined}
                >
                  <FolderButton
                    open={open}
                    listId={listId}
                    onClick={() => {
                      const toggle = term ? setSearchCollapsed : setExpanded;
                      toggle((ids) =>
                        ids.includes(folder.id)
                          ? ids.filter((id) => id !== folder.id)
                          : [...ids, folder.id],
                      );
                    }}
                  >
                    {folder.name}
                  </FolderButton>
                  <Text size="xs" c="dimmed" className={classes.count}>
                    {contents.length} {contents.length === 1 ? "topic" : "topics"}
                  </Text>
                  <Menu position="bottom-end">
                    <Menu.Target>
                      <ActionIcon
                        className={folderStyles.itemActions}
                        variant="subtle"
                        color="gray"
                        disabled={busy}
                        aria-label={`Actions for folder ${folder.name}`}
                      >
                        <IconDotsVertical size={18} aria-hidden="true" />
                      </ActionIcon>
                    </Menu.Target>
                    <Menu.Dropdown>
                      <Menu.Item
                        onClick={() =>
                          setEditor({ kind: "folder", action: "edit", original: folder })
                        }
                      >
                        Edit folder
                      </Menu.Item>
                      <Menu.Item
                        color="red"
                        onClick={() =>
                          setEditor({
                            kind: "folder",
                            action: "delete",
                            original: folder,
                          })
                        }
                      >
                        Delete folder
                      </Menu.Item>
                    </Menu.Dropdown>
                  </Menu>
                </div>
                {open && (
                  <ul
                    role="list"
                    id={listId}
                    aria-label={`Topics in ${folder.name}`}
                    className={`${folderStyles.fileList} ${classes.contents}`}
                  >
                    {!contents.length && (
                      <li className={folderStyles.emptyRow}>No topics in this folder.</li>
                    )}
                    {contents.map(renderTopic)}
                    <li className={`${folderStyles.fileRow} ${classes.row}`}>
                      <Button
                        size="xs"
                        variant="subtle"
                        disabled={busy}
                        leftSection={<IconPlus size={16} />}
                        onClick={() =>
                          setEditor({
                            kind: "topic",
                            action: "edit",
                            folderId: folder.id,
                          })
                        }
                      >
                        Add topic
                      </Button>
                    </li>
                  </ul>
                )}
              </li>
            );
          })}
          {unfiledTopics.map(renderTopic)}
          {!shownFolders.length && !unfiledTopics.length && (
            <li className={folderStyles.emptyRow}>
              {term ? "No matching folders or topics." : "No folders or topics yet."}
            </li>
          )}
        </ul>
        {dragged?.folderId && (
          <div
            className={folderStyles.rootDrop}
            data-drop-target={hovered === null || undefined}
            {...dropTarget(null)}
          >
            Drop here to move out of the folder
          </div>
        )}
      </Paper>
      {editor && (
        <DirectoryDialog
          editor={editor}
          topics={topics}
          folders={folders}
          write={write}
          busy={busy}
          close={() => setEditor(undefined)}
        />
      )}
    </>
  );
}

function DirectoryDialog({
  editor,
  topics,
  folders,
  write,
  busy,
  close,
}: {
  editor: Editor;
  topics: Category[];
  folders: TopicFolder[];
  write: ReturnType<typeof useWrite>["write"];
  busy: boolean;
  close: () => void;
}) {
  const original = editor.original;
  const [name, setName] = useState(original?.name ?? "");
  const [folderId, setFolderId] = useState<string | null>(
    editor.kind === "topic"
      ? (editor.original?.folderId ?? editor.folderId ?? null)
      : null,
  );
  const isFolder = editor.kind === "folder";
  const deleting = editor.action === "delete";
  const moving = editor.action === "move";
  const item = isFolder ? "folder" : "topic";
  const duplicate = (isFolder ? folders : topics).some(
    (entry) =>
      entry.id !== original?.id && entry.name.toLowerCase() === name.trim().toLowerCase(),
  );
  const title = deleting
    ? `Delete ${item}`
    : moving
      ? "Move topic"
      : original
        ? `Edit ${original.name}`
        : `New ${item}`;
  const submit =
    deleting || moving ? title : original ? "Save changes" : `Create ${item}`;
  const canSave =
    deleting ||
    (moving ? editor.original?.folderId !== folderId : name.trim() && !duplicate);

  async function save() {
    if (!canSave) return;
    const success = await write(async () => {
      if (editor.kind === "folder") {
        if (editor.original)
          await changeTopicFolder(editor.original, deleting ? null : name);
        else await createTopicFolder(name);
      } else if (editor.original) {
        await changeCategory(editor.original, deleting ? null : { name, folderId });
      } else await createCategory(name, folderId);
    });
    if (success) close();
  }

  return (
    <Modal
      opened
      centered
      title={title}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Stack>
          {deleting ? (
            <Text>
              Delete “{original?.name}”?{" "}
              {isFolder
                ? "Topics in this folder will move to the top level."
                : "Questions using this topic will become uncategorized."}
            </Text>
          ) : (
            <>
              {!moving && (
                <TextInput
                  required
                  data-autofocus
                  readOnly={busy}
                  label={isFolder ? "Folder name" : "Topic name"}
                  value={name}
                  error={duplicate && `A ${item} already has this name.`}
                  onChange={(event) => setName(event.currentTarget.value)}
                />
              )}
              {!isFolder && (
                <Select
                  label={moving ? `Move ${original?.name} to` : "Folder"}
                  disabled={busy}
                  searchable
                  allowDeselect={false}
                  value={folderId ?? unfiled}
                  data={[
                    { value: unfiled, label: "No folder" },
                    ...folders.map((folder) => ({
                      value: folder.id,
                      label: folder.name,
                    })),
                  ]}
                  onChange={(id) => setFolderId(id === unfiled ? null : id)}
                />
              )}
            </>
          )}
          <Group justify="flex-end">
            <Button
              variant="default"
              disabled={busy}
              data-autofocus={deleting || undefined}
              onClick={close}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              color={deleting ? "red" : undefined}
              disabled={!canSave}
              loading={busy}
            >
              {submit}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
