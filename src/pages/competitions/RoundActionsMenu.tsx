import {
  ActionIcon,
  Alert,
  Button,
  Group,
  Loader,
  Menu,
  Modal,
  Progress,
  Stack,
  Text,
  Title,
  Tooltip,
} from "@mantine/core";
import { IconDots } from "@tabler/icons-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { confirmMatchAnalysis } from "@/api/competitions/media";
import type { HostMatch } from "@/types/events";
import { AnalysisQuestions } from "./MatchAnalysis";
import { MatchAwardForm } from "./MatchAwardForm";
import {
  RoundAnalysisQueue,
  type RoundProgress,
  type PreparedMatch,
} from "./roundAnalysisQueue";

type Props = {
  name: string;
  matches: HostMatch[];
  disabled?: boolean;
  children?: ReactNode;
  refresh: () => Promise<void>;
};

export function RoundActionsMenu({ name, matches, disabled, children, refresh }: Props) {
  const queue = useRef<RoundAnalysisQueue | null>(null);
  const [progress, setProgress] = useState<RoundProgress>();
  const [total, setTotal] = useState(0);
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const [saveError, setSaveError] = useState("");
  const content = useRef<HTMLDivElement>(null);
  const current = progress?.ready[0];
  const reviewed = progress ? progress.confirmed + progress.skipped : 0;
  const pending = progress
    ? total - reviewed - progress.ready.length - progress.failed.length
    : 0;

  useEffect(() => () => queue.current?.stop(), []);
  useEffect(() => {
    content.current?.scrollIntoView({ block: "start" });
  }, [current?.match.id]);

  function start() {
    if (queue.current || !matches.length) return;
    const jobs = matches.map((m, i) => ({
      id: m.id,
      label: `${m.name ?? `Match ${i + 1}`} · ${m.teams.join(" vs. ")}`,
    }));
    queue.current = new RoundAnalysisQueue(jobs, setProgress);
    setTotal(jobs.length);
    setSaveError("");
    queue.current.start();
  }

  function close() {
    if (saveLock.current) return;
    queue.current?.stop();
    queue.current = null;
    setProgress(undefined);
  }

  async function save(entry: PreparedMatch, awards: string[]) {
    const run = queue.current;
    if (!run || saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    setSaveError("");
    try {
      await confirmMatchAnalysis(
        entry.match.id,
        entry.draft.revision,
        entry.resultVersion,
        awards,
      );
      run.finish(entry, true);
      await refresh();
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : "Could not save this matchup.",
      );
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  return (
    <>
      <Menu position="bottom-end">
        <Tooltip
          label="Round actions"
          events={{ hover: true, focus: true, touch: false }}
        >
          <Menu.Target>
            <ActionIcon
              variant="subtle"
              color="gray"
              size="sm"
              disabled={disabled}
              aria-label={`Actions for ${name}`}
            >
              <IconDots size={18} aria-hidden="true" />
            </ActionIcon>
          </Menu.Target>
        </Tooltip>
        <Menu.Dropdown>
          <Menu.Item
            disabled={!matches.length}
            title={`Analyze all ${matches.length} matchups in ${name}`}
            onClick={start}
          >
            Analyze round
          </Menu.Item>
          {children}
        </Menu.Dropdown>
      </Menu>
      {progress && (
        <Modal
          opened
          onClose={close}
          closeButtonProps={{ disabled: saving }}
          size="lg"
          title={`Analyze ${name}`}
        >
          <Stack>
            <div ref={content}>
              <Text size="sm" role="status">
                {progress.confirmed} confirmed · {progress.skipped} skipped · {total}{" "}
                total
              </Text>
              <Progress
                value={(reviewed / total) * 100}
                aria-label="Round review progress"
                aria-valuetext={`${reviewed} of ${total} matchups reviewed`}
              />
            </div>
            {reviewed === total && <Text fw={600}>Round review complete</Text>}
            {reviewed < total && (
              <Text size="sm" c="dimmed">
                {pending} pending · {progress.ready.length} ready for review ·{" "}
                {progress.failed.length} need attention
              </Text>
            )}
            {current ? (
              <Stack key={current.match.id} gap="sm">
                <Title order={3} size="h4">
                  {current.match.label}
                </Title>
                <details>
                  <summary>Transcript rulings and script matches</summary>
                  <Stack gap="sm" mt="sm">
                    <AnalysisQuestions analysis={current.draft} />
                  </Stack>
                </details>
                {saveError && (
                  <Alert role="alert" color="red" title="Could not confirm this matchup">
                    {saveError}{" "}
                    <Button
                      size="compact-sm"
                      variant="subtle"
                      disabled={saving}
                      onClick={() => {
                        setSaveError("");
                        queue.current?.reload(current);
                      }}
                    >
                      Reload saved draft
                    </Button>
                  </Alert>
                )}
                <MatchAwardForm
                  key={current.draft.revision}
                  draft={current.draft}
                  totalsFirst
                  busy={saving}
                  save={(awards) => save(current, awards)}
                >
                  <Button
                    variant="default"
                    disabled={saving}
                    onClick={() => {
                      setSaveError("");
                      queue.current?.finish(current, false);
                    }}
                  >
                    Skip matchup
                  </Button>
                </MatchAwardForm>
              </Stack>
            ) : (
              pending > 0 && (
                <Group role="status">
                  <Loader size="sm" />
                  <Text>Analyzing matchups…</Text>
                </Group>
              )
            )}
            {progress.failed.map((entry) => (
              <Alert key={entry.match.id} color="red" title={entry.match.label}>
                <Stack gap="xs">
                  <Text size="sm">{entry.error}</Text>
                  <Group gap="xs">
                    <Button
                      size="compact-sm"
                      variant="light"
                      onClick={() => queue.current?.resolveFailure(entry, true)}
                    >
                      Retry matchup
                    </Button>
                    <Button
                      size="compact-sm"
                      variant="default"
                      onClick={() => queue.current?.resolveFailure(entry, false)}
                    >
                      Skip matchup
                    </Button>
                  </Group>
                </Stack>
              </Alert>
            ))}
            <Group justify="flex-end">
              <Button
                variant={reviewed === total ? "filled" : "subtle"}
                disabled={saving}
                onClick={close}
              >
                {reviewed === total ? "Done" : "Stop round review"}
              </Button>
            </Group>
          </Stack>
        </Modal>
      )}
    </>
  );
}
