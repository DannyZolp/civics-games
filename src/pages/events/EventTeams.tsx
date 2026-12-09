import { useState, type FormEvent } from "react";
import {
  ActionIcon,
  Autocomplete,
  Button,
  Checkbox,
  Group,
  Menu,
  Modal,
  Paper,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { IconMenu2, IconPlus, IconSearch } from "@tabler/icons-react";
import { checkInTeam, listTeams, renameRosterTeam, setRoster } from "@/api/events/roster";
import { useQuery } from "@/hooks/useQuery";
import type { HostedEvent, UpdateEvent } from "@/types/events";
import { checkedInRoster } from "./eventDetails";
import classes from "./events.module.css";

type TeamAction = { kind: "create" } | { kind: "edit" | "delete"; team: string };

export function EventTeams({
  event,
  update,
  busy,
  onTeamChanged,
}: {
  event: HostedEvent;
  update: UpdateEvent;
  busy: boolean;
  onTeamChanged: (previous: string, next: string | null) => void;
}) {
  const [search, setSearch] = useState("");
  const [action, setAction] = useState<TeamAction>();
  const [name, setName] = useState("");
  const teams = event.teams;
  const arrivals = checkedInRoster(event);
  const visible = teams.filter((team) =>
    team.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const trimmed = name.trim();
  const duplicate =
    action?.kind !== "delete" &&
    teams.some(
      (team) =>
        team.trim().toLowerCase() === trimmed.toLowerCase() &&
        !(action?.kind === "edit" && team === action.team),
    );
  const title =
    action?.kind === "delete"
      ? "Delete team"
      : action?.kind === "edit"
        ? "Edit team"
        : "Create team";
  const disabled =
    action?.kind !== "delete" &&
    (!trimmed || duplicate || (action?.kind === "edit" && action.team === trimmed));

  function open(next: TeamAction) {
    setName(next.kind === "edit" ? next.team : "");
    setAction(next);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!action || disabled) return;
    const saved = await update(() => {
      if (action.kind === "edit") return renameRosterTeam(event.id, action.team, trimmed);
      const next =
        action.kind === "create"
          ? [...teams, trimmed]
          : teams.filter((team) => team !== action.team);
      return setRoster(event.id, next, teams);
    });
    if (!saved) return;
    if (action.kind !== "create")
      onTeamChanged(action.team, action.kind === "edit" ? trimmed : null);
    setAction(undefined);
  }

  return (
    <Stack>
      <Group justify="space-between">
        <div>
          <Title order={2} size="h3">
            Team check-in
          </Title>
          <Text size="sm" c="dimmed" role="status">
            {arrivals.length} of {teams.length} assigned teams checked in
          </Text>
        </div>
        <Button
          leftSection={<IconPlus size={16} aria-hidden="true" />}
          onClick={() => open({ kind: "create" })}
        >
          Create
        </Button>
      </Group>
      {!!teams.length && (
        <TextInput
          aria-label="Find an assigned team"
          placeholder="Find an assigned team"
          leftSection={<IconSearch size={16} />}
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
        />
      )}
      <div className={classes.roster}>
        {visible.map((team) => (
          <Paper
            key={team}
            withBorder
            radius="md"
            className={classes.checkInCard}
            data-arrived={arrivals.includes(team)}
          >
            <Group wrap="nowrap" justify="space-between" gap="xs">
              <Checkbox
                label={team}
                description={arrivals.includes(team) ? "Checked in" : "Awaiting arrival"}
                aria-label={`Check in ${team}`}
                checked={arrivals.includes(team)}
                color="teal"
                onChange={(e) => {
                  const present = e.currentTarget.checked;
                  void update(() => checkInTeam(event.id, team, present));
                }}
              />
              <Menu position="bottom-end">
                <Menu.Target>
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    aria-label={`Actions for ${team}`}
                  >
                    <IconMenu2 size={18} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item onClick={() => open({ kind: "edit", team })}>
                    Edit team
                  </Menu.Item>
                  <Menu.Item color="red" onClick={() => open({ kind: "delete", team })}>
                    Delete team
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            </Group>
          </Paper>
        ))}
      </div>
      {!visible.length && (
        <Text c="dimmed">
          {teams.length
            ? "No assigned teams match your search."
            : "Create a team to start checking in participants."}
        </Text>
      )}
      {action && (
        <Modal
          opened
          centered
          title={title}
          onClose={() => {
            if (!busy) setAction(undefined);
          }}
        >
          <form onSubmit={submit}>
            <Stack>
              {action.kind === "delete" ? (
                <Text>Remove {action.team} from this event’s roster?</Text>
              ) : action.kind === "create" ? (
                <NewTeamName
                  teams={teams}
                  name={name}
                  onChange={setName}
                  duplicate={duplicate}
                />
              ) : (
                <TextInput
                  label="Team name"
                  required
                  data-autofocus
                  value={name}
                  onChange={(e) => setName(e.currentTarget.value)}
                  error={duplicate && "This team is already assigned."}
                />
              )}
              <Group justify="flex-end">
                <Button
                  type="button"
                  variant="default"
                  disabled={busy}
                  onClick={() => setAction(undefined)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  loading={busy}
                  disabled={disabled}
                  color={action.kind === "delete" ? "red" : undefined}
                >
                  {action.kind === "edit" ? "Save changes" : title}
                </Button>
              </Group>
            </Stack>
          </form>
        </Modal>
      )}
    </Stack>
  );
}

function NewTeamName({
  teams,
  name,
  onChange,
  duplicate,
}: {
  teams: string[];
  name: string;
  onChange: (name: string) => void;
  duplicate: boolean;
}) {
  const knownTeams = useQuery(listTeams);
  return (
    <Autocomplete
      label="Team name"
      required
      data-autofocus
      placeholder="Select or enter a team"
      value={name}
      onChange={onChange}
      data={
        knownTeams.data?.map((t) => t.name).filter((team) => !teams.includes(team)) ?? []
      }
      error={duplicate && "This team is already assigned."}
    />
  );
}
