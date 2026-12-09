import { useState, type FormEvent } from "react";
import {
  ActionIcon,
  Anchor,
  Autocomplete,
  Button,
  Group,
  Menu,
  Modal,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  Tooltip,
} from "@mantine/core";
import { IconMenu2 } from "@tabler/icons-react";
import { createCompetitionTeam, editEventTeam } from "@/api/competitions/eventDetails";
import { listTeams } from "@/api/events/roster";
import { useQuery } from "@/hooks/useQuery";
import { useWrite } from "@/hooks/useWrite";
import classes from "./competitions.module.css";

type TeamAction = { kind: "create" } | { kind: "rename" | "combine"; source: string };

export function CompetitionEventTeams({
  eventId,
  season,
  teams,
  refresh,
  onRenamed,
  showMatchups,
}: {
  eventId: string;
  season: string;
  teams: string[];
  refresh: () => Promise<void>;
  onRenamed: (original: string, replacement: string) => void;
  showMatchups: (name: string) => void;
}) {
  const [action, setAction] = useState<TeamAction | null>(null);
  const [name, setName] = useState("");
  const { busy, write } = useWrite(refresh);
  const creating = action?.kind === "create";
  const combining = action?.kind === "combine";
  const source = action && action.kind !== "create" ? action.source : null;
  const replacement = name.trim();
  const duplicate = teams.some(
    (team) => team !== source && team.trim().toLowerCase() === replacement.toLowerCase(),
  );
  const valid =
    replacement &&
    replacement !== source &&
    (combining ? teams.includes(replacement) : !duplicate);
  const error =
    !combining &&
    duplicate &&
    (creating
      ? "This team is already in the event."
      : "Use Combine teams to merge these participants.");

  function open(next: TeamAction) {
    setName(next.kind === "rename" ? next.source : "");
    setAction(next);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!action || !valid) return;
    const saved = await write(() =>
      action.kind === "create"
        ? createCompetitionTeam(eventId, season, replacement)
        : editEventTeam(eventId, action.source, replacement, action.kind === "combine"),
    );
    if (saved) {
      if (source) onRenamed(source, replacement);
      setAction(null);
    }
  }

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2} size="h3">
          Participating teams
        </Title>
        <Button onClick={() => open({ kind: "create" })}>Create</Button>
      </Group>
      <Table aria-label="Participating teams" withTableBorder highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th scope="col">Team</Table.Th>
            <Table.Th scope="col" ta="right">
              Actions
            </Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {teams.map((team) => (
            <Table.Tr key={team} className={classes.teamRow}>
              <Table.Td>
                <Anchor
                  component="button"
                  type="button"
                  size="sm"
                  fw={600}
                  ta="left"
                  aria-label={`Show matchups for ${team}`}
                  onClick={() => showMatchups(team)}
                >
                  {team}
                </Anchor>
              </Table.Td>
              <Table.Td ta="right">
                <Menu position="bottom-end">
                  <Tooltip
                    label="Team actions"
                    events={{ hover: true, focus: true, touch: false }}
                  >
                    <Menu.Target>
                      <ActionIcon
                        className={classes.teamActions}
                        variant="subtle"
                        color="gray"
                        aria-label={`Actions for ${team}`}
                      >
                        <IconMenu2 size={18} aria-hidden="true" />
                      </ActionIcon>
                    </Menu.Target>
                  </Tooltip>
                  <Menu.Dropdown>
                    <Menu.Item onClick={() => open({ kind: "rename", source: team })}>
                      Edit team
                    </Menu.Item>
                    <Menu.Item
                      disabled={teams.length < 2}
                      onClick={() => open({ kind: "combine", source: team })}
                    >
                      Combine teams
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              </Table.Td>
            </Table.Tr>
          ))}
          {!teams.length && (
            <Table.Tr>
              <Table.Td colSpan={2}>
                <Text c="dimmed" size="sm">
                  No teams in this event yet.
                </Text>
              </Table.Td>
            </Table.Tr>
          )}
        </Table.Tbody>
      </Table>
      {action && (
        <Modal
          opened
          centered
          title={
            creating ? "Create team" : combining ? `Combine ${source}` : `Edit ${source}`
          }
          onClose={() => {
            if (!busy) setAction(null);
          }}
        >
          <form onSubmit={save}>
            <Stack>
              {creating ? (
                <TeamName value={name} onChange={setName} busy={busy} error={error} />
              ) : combining ? (
                <>
                  <Select
                    searchable
                    required
                    label="Team to keep"
                    data-autofocus
                    data={teams.filter((team) => team !== source)}
                    value={name || null}
                    onChange={(value) => setName(value ?? "")}
                    disabled={busy}
                  />
                  {name && (
                    <Text size="sm">
                      {name} will receive {source}’s matches and points in this event.
                    </Text>
                  )}
                </>
              ) : (
                <TextInput
                  label="New team name"
                  required
                  data-autofocus
                  value={name}
                  onChange={(e) => setName(e.currentTarget.value)}
                  error={error}
                  disabled={busy}
                />
              )}
              <Group justify="flex-end">
                <Button
                  type="button"
                  variant="default"
                  disabled={busy}
                  onClick={() => setAction(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={!valid} loading={busy}>
                  {creating
                    ? "Create team"
                    : combining
                      ? "Combine teams"
                      : "Save changes"}
                </Button>
              </Group>
            </Stack>
          </form>
        </Modal>
      )}
    </Stack>
  );
}

function TeamName({
  value,
  onChange,
  busy,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  busy: boolean;
  error: false | string;
}) {
  const directory = useQuery(listTeams);
  return (
    <Autocomplete
      label="Team name"
      required
      data-autofocus
      placeholder="Select or enter a team"
      data={directory.data?.map((team) => team.name) ?? []}
      value={value}
      onChange={onChange}
      error={error}
      disabled={busy}
    />
  );
}
