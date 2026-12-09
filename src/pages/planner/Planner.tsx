import { notifications } from "@mantine/notifications";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Button,
  Group,
  Paper,
  Stack,
  Tabs,
  Text,
  TextInput,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { useQuery } from "@/hooks/useQuery";
import { QueryStatus } from "@/components/QueryStatus";
import {
  deleteJudgeScript,
  listPlannerItems,
  savePlannerItem,
} from "@/api/planner/items";
import { getExpandedFolders, saveExpandedFolders } from "@/api/planner/preferences";
import { useWrite } from "@/hooks/useWrite";
import { useLocation } from "wouter";
import { AppBreadcrumbs } from "@/components/AppBreadcrumbs";
import { folderPath } from "./folders";
import type { PlannerItem, Plan } from "@/types/planner";
import { PlanQuestionList } from "./PlanQuestionList";
import { PlanExplorer } from "./PlanExplorer";
import { QuestionBrowser } from "@/pages/questions/questions";
import explorer from "@/components/FolderList.module.css";
import classes from "./planner.module.css";

export function Planner({ itemId }: { itemId?: string }) {
  const [, navigate] = useLocation();
  const planner = useQuery(listPlannerItems);
  const preferences = useQuery(getExpandedFolders);
  const items = planner.data;
  const { data: expanded, refresh } = preferences;
  const { write, busy } = useWrite(planner.refresh);
  const item = items?.find((entry) => entry.id === itemId);

  async function saveItem(next: PlannerItem, previous: PlannerItem | null = null) {
    return write(() => savePlannerItem(next, previous));
  }

  const setExpanded = useCallback(
    async (update: (current: string[]) => string[]) => {
      try {
        if (!expanded) return;
        await saveExpandedFolders(update(expanded));
        await refresh();
      } catch (error) {
        notifications.show({
          color: "red",
          title: "Could not save folder preferences",
          message: error instanceof Error ? error.message : "Please try again.",
        });
      }
    },
    [expanded, refresh],
  );

  const opening = useRef<string | null>(null);
  useEffect(() => {
    if (!items || !expanded) return;
    if (item?.kind !== "folder") {
      opening.current = null;
      return;
    }
    if (opening.current === item.id) return;
    opening.current = item.id;
    const branch = folderPath(items, item.id).map((folder) => folder.id);
    void setExpanded((current) => [...new Set([...current, ...branch])]);
    navigate("/judge-scripts", { replace: true });
  }, [item, items, expanded, navigate, setExpanded]);

  if (!items) return <QueryStatus {...planner} />;
  if (!expanded) return <QueryStatus {...preferences} />;
  const parents = folderPath(items, item?.parentId ?? null).map((folder) => ({
    label: folder.name,
    href: `/judge-scripts/${folder.id}`,
  }));

  return (
    <Stack gap="lg" className={classes.page}>
      <AppBreadcrumbs
        section={itemId && item?.kind !== "folder" ? "Judge Scripts" : undefined}
        parents={item?.kind === "folder" ? [] : parents}
        current={
          item?.kind === "folder"
            ? "Judge Scripts"
            : (item?.name ?? (itemId ? "Item not found" : "Judge Scripts"))
        }
      />
      {itemId && !item ? (
        <Title order={1}>Item not found</Title>
      ) : item?.kind === "plan" ? (
        <PlanEditor
          key={item.id}
          plan={item}
          busy={busy}
          refresh={planner.refresh}
          updatePlan={(changes, previous = item) =>
            saveItem({ ...previous, ...changes }, previous)
          }
        />
      ) : (
        <PlanExplorer
          expanded={expanded}
          setExpanded={setExpanded}
          items={items}
          saveItem={saveItem}
          deletePlan={(plan) => write(() => deleteJudgeScript(plan.id, plan.name))}
          busy={busy}
          refresh={planner.refresh}
          openPlan={(id) => navigate(`/judge-scripts/${id}`)}
        />
      )}
    </Stack>
  );
}

function PlanEditor({
  plan,
  busy,
  refresh,
  updatePlan,
}: {
  plan: Plan;
  busy: boolean;
  refresh: () => Promise<void>;
  updatePlan: (changes: Partial<Plan>, previous?: Plan) => Promise<boolean>;
}) {
  const [titleDraft, setTitleDraft] = useState<{
    value: string;
    original: string;
  } | null>(null);
  const titleButton = useRef<HTMLButtonElement>(null);
  const [pendingSelection, setPendingSelection] = useState<string[] | null>(null);

  async function selectQuestion(id: string, checked: boolean) {
    const questionIds = checked
      ? [...plan.questionIds, id]
      : plan.questionIds.filter((questionId) => questionId !== id);
    setPendingSelection(questionIds);
    try {
      await updatePlan({ questionIds });
    } finally {
      setPendingSelection(null);
    }
  }

  function finishTitleEdit() {
    setTitleDraft(null);
    requestAnimationFrame(() => titleButton.current?.focus());
  }

  return (
    <>
      {titleDraft ? (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const name = titleDraft.value.trim();
            if (busy || !name) return;
            if (name === plan.name || (await updatePlan({ name }, plan)))
              finishTitleEdit();
          }}
        >
          <Group align="flex-start" gap="xs">
            <TextInput
              aria-label="Script name"
              autoFocus
              required
              readOnly={busy}
              value={titleDraft.value}
              className={classes.titleInput}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) =>
                setTitleDraft({ ...titleDraft, value: event.currentTarget.value })
              }
              onKeyDown={(event) => {
                if (event.key === "Escape" && !busy) {
                  event.preventDefault();
                  finishTitleEdit();
                }
              }}
            />
            <Button type="submit" loading={busy} disabled={!titleDraft.value.trim()}>
              Save
            </Button>
            <Button
              type="button"
              variant="default"
              disabled={busy}
              onClick={finishTitleEdit}
            >
              Cancel
            </Button>
          </Group>
          {titleDraft.original !== plan.name && (
            <Text size="sm" c="dimmed" mt="xs" role="status">
              The saved title is now “{plan.name}”. Save to use your title, or cancel to
              keep the saved title.
            </Text>
          )}
        </form>
      ) : (
        <Title order={1} className={classes.heading}>
          <UnstyledButton
            ref={titleButton}
            className={classes.editableTitle}
            title="Edit script name"
            onClick={() => setTitleDraft({ value: plan.name, original: plan.name })}
          >
            {plan.name}
          </UnstyledButton>
        </Title>
      )}
      <Tabs defaultValue="added" keepMountedMode="display-none">
        <Tabs.List aria-label="Script questions" mb="md">
          <Tabs.Tab value="added">Added questions ({plan.questionIds.length})</Tabs.Tab>
          <Tabs.Tab value="bank">Question bank</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="added">
          <Paper withBorder radius="md" className={explorer.explorer}>
            {plan.questionIds.length ? (
              <PlanQuestionList
                ids={plan.questionIds}
                busy={busy}
                backupIds={plan.backupQuestionIds ?? []}
                onChange={(questionIds) => updatePlan({ questionIds })}
                planId={plan.id}
                refresh={refresh}
              />
            ) : (
              <Text className={explorer.emptyRow}>
                Choose questions in the Question bank tab to add them to this script.
              </Text>
            )}
          </Paper>
        </Tabs.Panel>
        <Tabs.Panel value="bank">
          <QuestionBrowser
            selection={{
              ids: pendingSelection ?? plan.questionIds,
              busy,
              onChange: selectQuestion,
            }}
          />
        </Tabs.Panel>
      </Tabs>
    </>
  );
}
