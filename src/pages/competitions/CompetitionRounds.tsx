import { useState } from "react";
import {
  ActionIcon,
  Anchor,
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
import { IconGripVertical, IconSwords } from "@tabler/icons-react";
import { Link } from "wouter";
import { editCompetitionRound, type RoundDetails } from "@/api/competitions/rounds";
import { useWrite } from "@/hooks/useWrite";
import type { CompetitionEventResult } from "@/types/competitions";
import type { HostMatch } from "@/types/events";
import { RoundActionsMenu } from "./RoundActionsMenu";
import { EditRoundDialog } from "./EditRoundDialog";
import { MatchActionDialog, type MatchAction } from "./MatchActionDialog";
import { FolderButton } from "@/components/FolderButton";
import folder from "@/components/FolderList.module.css";
import classes from "./competitions.module.css";

type Props = {
  season: string;
  event: CompetitionEventResult;
  teams: string[];
  team: string | null;
  setTeam: (team: string | null) => void;
  selectedRound: number;
  refresh: () => Promise<void>;
};
type Editor =
  | { operation: "create"; round: number; label: string }
  | { operation: "delete"; round: number }
  | { operation: "move"; round: number; match: HostMatch; destination: string | null };

export function CompetitionRounds({
  season,
  event,
  teams,
  team,
  setTeam,
  selectedRound,
  refresh,
}: Props) {
  const [editor, setEditor] = useState<Editor>();
  const [roundDetails, setRoundDetails] = useState<RoundDetails>();
  const [matchAction, setMatchAction] = useState<MatchAction>();
  const { write, busy } = useWrite(refresh);
  const rounds = event.hosted.rounds;
  const name = (number: number) =>
    event.hosted.event.roundNames?.[number] ?? `Round ${number}`;
  const edit = (change: Parameters<typeof editCompetitionRound>[3]) =>
    write(() => editCompetitionRound(event.slug, season, rounds.length, change));

  async function save() {
    if (!editor) return;
    if (editor.operation === "move") {
      if (!editor.destination) return;
      if (
        await edit({
          operation: "move",
          round: Number(editor.destination),
          sourceRound: editor.round,
          matchId: editor.match.id,
        })
      ) {
        setEditor(undefined);
      }
    } else if (await edit(editor)) setEditor(undefined);
  }

  return (
    <Stack
      component="section"
      aria-labelledby="rounds-heading"
      className={classes.rounds}
    >
      <Group justify="space-between" align="flex-end">
        <Title order={2} id="rounds-heading">
          Rounds of play
        </Title>
        <Group align="flex-end">
          <Select
            label="Filter by team"
            placeholder="All teams"
            clearable
            searchable
            data={teams}
            value={team}
            onChange={setTeam}
          />
          <Button
            variant="light"
            disabled={busy || rounds.length >= 100}
            onClick={() =>
              setEditor({ operation: "create", round: rounds.length + 1, label: "" })
            }
          >
            Create round
          </Button>
        </Group>
      </Group>
      <RoundFolders
        key={JSON.stringify([event.slug, team, selectedRound])}
        rounds={rounds}
        team={team}
        eventPath={`/competitions/${season}/${event.slug}`}
        refresh={refresh}
        selectedRound={selectedRound}
        name={name}
        busy={busy}
        setEditor={setEditor}
        editRound={(round) =>
          setRoundDetails({
            round,
            count: rounds.length,
            name: event.hosted.event.roundNames?.[round] ?? null,
            planId: event.hosted.event.roundPlans?.[round]?.planId ?? null,
          })
        }
        createMatch={(round) =>
          setMatchAction({
            action: "create",
            round,
            expectedCount: rounds.length,
            id: crypto.randomUUID(),
            firstTeam: team,
            position: rounds[round - 1].length + 1,
            roundName: name(round),
          })
        }
        openMatchAction={(action, match, round, position) =>
          setMatchAction({
            action,
            match,
            position,
            roundName: name(round),
            planId: event.hosted.event.roundPlans?.[round]?.planId ?? null,
          })
        }
        move={(matchId, sourceRound, round) =>
          void edit({ operation: "move", matchId, sourceRound, round })
        }
      />
      {roundDetails && (
        <EditRoundDialog
          event={event.slug}
          season={season}
          previous={roundDetails}
          refresh={refresh}
          close={() => setRoundDetails(undefined)}
        />
      )}
      {matchAction && (
        <MatchActionDialog
          selection={matchAction}
          event={event.slug}
          season={season}
          teams={[
            ...new Set([...teams, ...rounds.flat().flatMap((match) => match.teams)]),
          ].sort((a, b) => a.localeCompare(b))}
          refresh={refresh}
          close={() => setMatchAction(undefined)}
        />
      )}
      <Modal
        opened={!!editor}
        onClose={() => {
          if (!busy) setEditor(undefined);
        }}
        title={
          editor?.operation === "move"
            ? "Move match"
            : editor?.operation === "delete"
              ? "Delete round"
              : "Create round"
        }
      >
        {editor && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <Stack>
              {"label" in editor && (
                <TextInput
                  label="Round name"
                  autoFocus
                  data-autofocus
                  placeholder={`Round ${editor.round}`}
                  value={editor.label}
                  onChange={(e) => setEditor({ ...editor, label: e.currentTarget.value })}
                />
              )}
              {editor.operation === "move" && (
                <Select
                  label="Destination round"
                  placeholder="Choose a round"
                  value={editor.destination}
                  onChange={(destination) => setEditor({ ...editor, destination })}
                  data={rounds.flatMap((_, i) =>
                    i + 1 === editor.round
                      ? []
                      : [{ label: name(i + 1), value: String(i + 1) }],
                  )}
                />
              )}
              {editor.operation === "delete" && (
                <Text>
                  {rounds[editor.round - 1]?.length
                    ? "Move the matches out of this round before deleting it."
                    : `Delete ${name(editor.round)}? Later rounds will be renumbered.`}
                </Text>
              )}
              <Group justify="flex-end">
                <Button
                  variant="default"
                  disabled={busy}
                  onClick={() => setEditor(undefined)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  loading={busy}
                  color={editor.operation === "delete" ? "red" : undefined}
                  disabled={
                    (editor.operation === "move" && !editor.destination) ||
                    (editor.operation === "delete" && !!rounds[editor.round - 1]?.length)
                  }
                >
                  {editor.operation === "delete"
                    ? "Delete round"
                    : editor.operation === "move"
                      ? "Move match"
                      : "Create round"}
                </Button>
              </Group>
            </Stack>
          </form>
        )}
      </Modal>
    </Stack>
  );
}

type RoundFoldersProps = {
  refresh: () => Promise<void>;
  eventPath: string;
  rounds: HostMatch[][];
  team: string | null;
  selectedRound: number;
  name: (round: number) => string;
  busy: boolean;
  setEditor: (editor: Editor) => void;
  editRound: (round: number) => void;
  createMatch: (round: number) => void;
  openMatchAction: (
    action: "edit" | "delete",
    match: HostMatch,
    round: number,
    position: number,
  ) => void;
  move: (matchId: string, sourceRound: number, round: number) => void;
};

function RoundFolders({
  refresh,
  eventPath,
  rounds,
  team,
  selectedRound,
  name,
  busy,
  setEditor,
  editRound,
  createMatch,
  openMatchAction,
  move,
}: RoundFoldersProps) {
  const [expanded, setExpanded] = useState(() =>
    team ? rounds.map((_, i) => i + 1) : [rounds[selectedRound - 1] ? selectedRound : 1],
  );
  const [dragged, setDragged] = useState<{ matchId: string; round: number }>();
  const [over, setOver] = useState<number>();

  function endDrag() {
    setDragged(undefined);
    setOver(undefined);
  }

  return (
    <Paper withBorder radius="md" className={folder.explorer}>
      <ul role="list" aria-label="Rounds of play" className={folder.fileList}>
        {!rounds.length && <li className={folder.emptyRow}>No rounds yet.</li>}
        {rounds.map((matches, index) => {
          const number = index + 1;
          const roundName = name(number);
          const open = expanded.includes(number);
          const listId = `round-${number}-matchups`;
          const visible = matches
            .map((match, i) => ({ match, position: i + 1 }))
            .filter(({ match }) => !team || match.teams.includes(team));
          return (
            <li
              key={number}
              onDragOver={(e) => {
                if (!dragged || dragged.round === number || busy) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setOver(number);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                  setOver((current) => (current === number ? undefined : current));
              }}
              onDrop={(e) => {
                if (!dragged || dragged.round === number || busy) return;
                e.preventDefault();
                move(dragged.matchId, dragged.round, number);
                endDrag();
              }}
            >
              <div
                className={`${folder.fileRow} ${classes.roundHeader}`}
                data-drop-target={over === number || undefined}
              >
                <FolderButton
                  open={open}
                  listId={listId}
                  onClick={() =>
                    setExpanded((current) =>
                      open
                        ? current.filter((value) => value !== number)
                        : [...current, number],
                    )
                  }
                >
                  {roundName}
                </FolderButton>
                <Text size="xs" c="dimmed" ml={4} className={folder.itemCount}>
                  {visible.length} {visible.length === 1 ? "matchup" : "matchups"}
                </Text>
                <Group gap={4} wrap="nowrap" className={folder.itemActions}>
                  <RoundActionsMenu
                    name={roundName}
                    matches={matches}
                    refresh={refresh}
                    disabled={busy}
                  >
                    <Menu.Item onClick={() => editRound(number)}>Edit round</Menu.Item>
                    <Menu.Item
                      color="red"
                      onClick={() => setEditor({ operation: "delete", round: number })}
                    >
                      Delete round
                    </Menu.Item>
                  </RoundActionsMenu>
                </Group>
              </div>
              {open && (
                <ul
                  role="list"
                  id={listId}
                  aria-label={`${roundName} matchups`}
                  className={`${folder.fileList} ${classes.roundContents}`}
                >
                  {visible.map(({ match, position }) => (
                    <li
                      key={match.id}
                      className={`${folder.fileRow} ${classes.matchRow}`}
                      data-dragging={dragged?.matchId === match.id || undefined}
                    >
                      <Menu position="bottom-start">
                        <Menu.Target>
                          <ActionIcon
                            variant="subtle"
                            color="gray"
                            size="sm"
                            disabled={busy}
                            draggable={!busy && rounds.length > 1}
                            className={classes.matchHandle}
                            aria-label={`Actions for ${match.name ?? `Match ${position}`}`}
                            title="Match actions"
                            onDragStart={(e) => {
                              e.dataTransfer.effectAllowed = "move";
                              e.dataTransfer.setData("text/plain", match.id);
                              setDragged({ matchId: match.id, round: number });
                            }}
                            onDragEnd={endDrag}
                          >
                            <IconGripVertical size={17} aria-hidden="true" />
                          </ActionIcon>
                        </Menu.Target>
                        <Menu.Dropdown>
                          <Menu.Item
                            onClick={() =>
                              openMatchAction("edit", match, number, position)
                            }
                          >
                            Edit match
                          </Menu.Item>
                          <Menu.Item
                            disabled={rounds.length < 2}
                            onClick={() =>
                              setEditor({
                                operation: "move",
                                round: number,
                                match,
                                destination: null,
                              })
                            }
                          >
                            Move match
                          </Menu.Item>
                          <Menu.Item
                            color="red"
                            onClick={() =>
                              openMatchAction("delete", match, number, position)
                            }
                          >
                            Delete match
                          </Menu.Item>
                        </Menu.Dropdown>
                      </Menu>
                      <Link
                        className={folder.fileLink}
                        href={`${eventPath}/rounds/${number}/matches/${position}`}
                        aria-label={`${match.name ?? `Match ${position}`}: ${match.teams[0]} vs. ${match.teams[1]}`}
                      >
                        <IconSwords
                          size={20}
                          className={classes.matchIcon}
                          aria-hidden="true"
                        />
                        <span>
                          {match.name ?? `Match ${position}`}{" "}
                          <Text component="span" size="sm" c="dimmed" fw={400}>
                            {match.teams.map((side, i) => (
                              <span key={i}>
                                {i > 0 && " vs. "}
                                {side === team ? <strong>{side}</strong> : side}
                              </span>
                            ))}
                          </Text>
                        </span>
                      </Link>
                    </li>
                  ))}
                  <li
                    className={`${folder.emptyRow} ${visible.length ? classes.addMatchRow : ""}`}
                  >
                    {!visible.length &&
                      (team && matches.length
                        ? `No matchup for ${team} in this round. `
                        : "No matchups in this round. ")}
                    <Anchor
                      component="button"
                      type="button"
                      size="sm"
                      c="blue"
                      underline="always"
                      aria-haspopup="dialog"
                      onClick={() => createMatch(number)}
                      disabled={busy}
                    >
                      {visible.length ? "Add matchup" : "Add matchup?"}
                    </Anchor>
                  </li>
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </Paper>
  );
}
