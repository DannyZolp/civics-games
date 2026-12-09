import { useState } from "react";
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
  Title,
} from "@mantine/core";
import {
  IconChevronDown,
  IconDots,
  IconFileText,
  IconFolderPlus,
  IconFolderShare,
  IconPencil,
  IconPlus,
  IconTrash,
} from "@tabler/icons-react";
import { ExplorerList } from "./ExplorerList";
import { canMoveItem, folderPath } from "./folders";
import type { Plan, PlannerItem } from "@/types/planner";
import { ScriptImportReview } from "./ScriptImportReview";
import { PlanDetailsForm } from "./PlanDetailsForm";
import classes from "./planner.module.css";

type Props = {
  expanded: string[];
  setExpanded: (update: (current: string[]) => string[]) => void;
  items: PlannerItem[];
  saveItem: (item: PlannerItem, previous?: PlannerItem) => Promise<boolean>;
  deletePlan: (plan: Plan) => Promise<boolean>;
  busy: boolean;
  refresh: () => Promise<void>;
  openPlan: (id: string) => void;
};
type Dialog =
  | { kind: "new-plan" | "new-folder"; parentId: string | null }
  | {
      kind: "import";
      id: string;
      parentId: string | null;
      draft?: { name: string; text: string };
    }
  | { kind: "rename" | "move"; item: PlannerItem }
  | { kind: "delete"; item: Plan };

const rootValue = "planner-root";

export function PlanExplorer({
  expanded,
  setExpanded,
  items,
  saveItem,
  deletePlan,
  busy,
  refresh,
  openPlan,
}: Props) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [name, setName] = useState("");
  const [destination, setDestination] = useState<string | null>(null);
  const parentId =
    dialog && ("parentId" in dialog ? dialog.parentId : dialog.item.parentId);
  const moving = dialog?.kind === "move" ? dialog.item : undefined;
  const destinations = moving
    ? [
        { value: rootValue, label: "Judge Scripts" },
        ...items
          .filter((item) => item.kind === "folder")
          .map((item) => {
            const path = folderPath(items, item.id);
            return {
              value: item.id,
              label: ["Judge Scripts", ...path.map((folder) => folder.name)].join(" / "),
            };
          })
          .sort((a, b) => a.label.localeCompare(b.label)),
      ].filter((option) =>
        canMoveItem(items, moving.id, option.value === rootValue ? null : option.value),
      )
    : [];
  const renamedId = dialog?.kind === "rename" ? dialog.item.id : null;
  const renamingPlan = dialog?.kind === "rename" && dialog.item.kind === "plan";
  const folderNameTaken =
    !renamingPlan &&
    items.some(
      (item) =>
        item.parentId === parentId &&
        item.kind === "folder" &&
        item.id !== renamedId &&
        item.name.toLowerCase() === name.trim().toLowerCase(),
    );
  const destinationId = destination === rootValue ? null : destination;
  function reveal(id: string | null) {
    if (id) {
      const branch = folderPath(items, id).map((folder) => folder.id);
      setExpanded((current) => [...new Set([...current, ...branch])]);
    }
  }

  async function move(id: string, target: string | null) {
    const item = items.find((entry) => entry.id === id);
    if (
      !item ||
      !canMoveItem(items, id, target) ||
      !(await saveItem({ ...item, parentId: target }, item))
    )
      return false;
    reveal(target);
    return true;
  }

  function newFolder(id: string | null) {
    setName("");
    setDialog({ kind: "new-folder", parentId: id });
  }

  function importScript() {
    setDialog({ kind: "import", id: crypto.randomUUID(), parentId: null });
  }

  return (
    <>
      <Group justify="space-between">
        <div className={classes.heading}>
          <Title order={1}>Judge Scripts</Title>
          <Text c="dimmed" size="sm" mt={4}>
            Prepare questions for upcoming rounds and keep scripts from past rounds.
          </Text>
        </div>
        <Group gap="xs">
          <Button
            variant="default"
            leftSection={<IconFileText size={16} />}
            onClick={importScript}
          >
            Import
          </Button>
          <Menu position="bottom-end" withArrow shadow="sm">
            <Menu.Target>
              <Button rightSection={<IconChevronDown size={14} aria-hidden="true" />}>
                Create
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item
                leftSection={<IconFolderPlus size={16} aria-hidden="true" />}
                onClick={() => newFolder(null)}
              >
                Folder
              </Menu.Item>
              <Menu.Item
                leftSection={<IconFileText size={16} aria-hidden="true" />}
                onClick={() => setDialog({ kind: "new-plan", parentId: null })}
              >
                Script
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>
      </Group>
      <ExplorerList
        items={items}
        expanded={expanded}
        move={move}
        toggle={(id) =>
          setExpanded((current) =>
            current.includes(id)
              ? current.filter((value) => value !== id)
              : [...current, id],
          )
        }
        actions={(item) => (
          <Menu position="bottom-end">
            <Menu.Target>
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={`Actions for ${item.name}`}
              >
                <IconDots size={18} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              {item.kind === "folder" && (
                <>
                  <Menu.Item
                    leftSection={<IconPlus size={16} />}
                    onClick={() => setDialog({ kind: "new-plan", parentId: item.id })}
                  >
                    New round script here
                  </Menu.Item>
                  <Menu.Item
                    leftSection={<IconFolderPlus size={16} />}
                    onClick={() => newFolder(item.id)}
                  >
                    New subfolder
                  </Menu.Item>
                </>
              )}
              <Menu.Item
                leftSection={<IconPencil size={16} />}
                onClick={() => {
                  setName(item.name);
                  setDialog({ kind: "rename", item });
                }}
              >
                Rename {item.kind === "plan" ? "script" : "folder"}
              </Menu.Item>
              {item.kind === "plan" && (
                <Menu.Item
                  color="red"
                  leftSection={<IconTrash size={16} />}
                  onClick={() => setDialog({ kind: "delete", item })}
                >
                  Delete script
                </Menu.Item>
              )}
              <Menu.Item
                leftSection={<IconFolderShare size={16} />}
                onClick={() => {
                  setDestination(null);
                  setDialog({ kind: "move", item });
                }}
              >
                Move to folder
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        )}
      />

      {dialog?.kind === "import" &&
        (dialog.draft ? (
          <ScriptImportReview
            id={dialog.id}
            name={dialog.draft.name}
            text={dialog.draft.text}
            parentId={dialog.parentId}
            onClose={() => setDialog(null)}
            onSaved={async () => {
              await refresh();
              openPlan(dialog.id);
            }}
          />
        ) : (
          <PlanDetailsForm
            importing
            onClose={() => setDialog(null)}
            onSave={async (name, text) => {
              setDialog({ ...dialog, draft: { name, text } });
            }}
          />
        ))}
      {dialog?.kind === "new-plan" && (
        <PlanDetailsForm
          onClose={() => setDialog(null)}
          onSave={async (name) => {
            const id = crypto.randomUUID();
            if (
              await saveItem({
                kind: "plan",
                id,
                name,
                parentId: dialog.parentId,
                questionIds: [],
              })
            ) {
              reveal(dialog.parentId);
              openPlan(id);
            }
          }}
        />
      )}
      {(dialog?.kind === "new-folder" || dialog?.kind === "rename") && (
        <Modal
          opened
          onClose={() => setDialog(null)}
          title={
            renamingPlan ? "Rename script" : renamedId ? "Rename folder" : "New folder"
          }
          centered
        >
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              const trimmed = name.trim();
              if (!trimmed || folderNameTaken) return;
              if (dialog.kind === "rename") {
                if (!(await saveItem({ ...dialog.item, name: trimmed }, dialog.item)))
                  return;
              } else {
                const id = crypto.randomUUID();
                if (!(await saveItem({ kind: "folder", id, name: trimmed, parentId })))
                  return;
                reveal(parentId);
              }
              setDialog(null);
            }}
          >
            <Stack>
              <TextInput
                label={renamingPlan ? "Script name" : "Folder name"}
                required
                data-autofocus
                value={name}
                error={folderNameTaken && "A folder with this name already exists here."}
                onChange={(event) => setName(event.currentTarget.value)}
              />
              <Group justify="flex-end">
                <Button variant="default" onClick={() => setDialog(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={!name.trim() || folderNameTaken}>
                  {renamedId ? "Save name" : "Create folder"}
                </Button>
              </Group>
            </Stack>
          </form>
        </Modal>
      )}
      {dialog?.kind === "delete" && (
        <Modal
          opened
          title="Delete judge script"
          centered
          onClose={() => {
            if (!busy) setDialog(null);
          }}
        >
          <Stack>
            <Text>
              Delete “{dialog.item.name}”? This removes the script and its links to
              rounds. Its questions stay in the bank.
            </Text>
            <Group justify="flex-end">
              <Button variant="default" disabled={busy} onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button
                color="red"
                loading={busy}
                onClick={async () => {
                  if (await deletePlan(dialog.item)) setDialog(null);
                }}
              >
                Delete script
              </Button>
            </Group>
          </Stack>
        </Modal>
      )}
      {moving && (
        <Modal
          opened
          onClose={() => setDialog(null)}
          title={`Move ${moving.name}`}
          centered
        >
          <Stack>
            {destinations.length ? (
              <Select
                label="Destination folder"
                placeholder="Choose a folder"
                searchable
                data={destinations}
                value={destination}
                onChange={setDestination}
              />
            ) : (
              <Text size="sm">Create another folder to move this item.</Text>
            )}
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button
                disabled={!destinations.some((option) => option.value === destination)}
                onClick={async () => {
                  if (await move(moving.id, destinationId)) setDialog(null);
                }}
              >
                Move
              </Button>
            </Group>
          </Stack>
        </Modal>
      )}
    </>
  );
}
