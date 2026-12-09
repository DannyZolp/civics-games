import { useState } from "react";
import {
  ActionIcon,
  Alert,
  Anchor,
  Button,
  Group,
  Menu,
  Modal,
  Paper,
  Stack,
  Text,
  TextInput,
  Table,
  Title,
  Box,
} from "@mantine/core";
import { IconDots, IconEdit, IconPlus, IconTrash } from "@tabler/icons-react";
import { Link, useLocation } from "wouter";
import {
  createCompetition,
  deleteSeason,
  listSeasons,
  renameSeason,
  SeasonMediaError,
} from "@/api/competitions/seasons";
import { AppBreadcrumbs } from "@/components/AppBreadcrumbs";
import { QueryStatus } from "@/components/QueryStatus";
import { useQuery } from "@/hooks/useQuery";

type Season = { id: string; name: string };
type SeasonAction = { kind: "create" } | { kind: "edit" | "delete"; season: Season };

export function Competitions() {
  const query = useQuery(listSeasons);
  const [, navigate] = useLocation();
  const [action, setAction] = useState<SeasonAction>();
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<Error>();

  function open(action: SeasonAction) {
    setName(action.kind === "create" ? "" : action.season.name);
    setError(undefined);
    setAction(action);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !action) return;
    setBusy(true);
    setError(undefined);
    try {
      if (action.kind === "create") {
        const id = await createCompetition(name);
        setAction(undefined);
        navigate(`/competitions/${id}`);
      } else {
        if (action.kind === "edit") await renameSeason(action.season.id, name);
        else await deleteSeason(action.season.id);
        setAction(undefined);
        await query.refresh();
      }
    } catch (error) {
      setError(error instanceof Error ? error : new Error("Could not save the season."));
    } finally {
      setBusy(false);
    }
  }

  if (!query.data) return <QueryStatus {...query} />;
  const modalTitle =
    action?.kind === "delete"
      ? "Delete season"
      : action?.kind === "edit"
        ? "Edit season"
        : "Create season";
  return (
    <Stack gap="lg">
      <AppBreadcrumbs current="Past Seasons" />
      <Box>
        <Group justify="space-between">
          <Title order={1} id="seasons-heading">
            Past Seasons
          </Title>
          <Button
            leftSection={<IconPlus size={16} />}
            onClick={() => open({ kind: "create" })}
          >
            Create season
          </Button>
        </Group>
        <Text c="dimmed" mt="xs">
          View the rulings and statistics of previous games of Civics Games
        </Text>
      </Box>

      {query.data.length ? (
        <Paper withBorder radius="md" p="sm">
          <Table
            aria-labelledby="seasons-heading"
            verticalSpacing="sm"
            horizontalSpacing="sm"
            highlightOnHover
          >
            <Table.Thead>
              <Table.Tr>
                <Table.Th scope="col">Season</Table.Th>
                <Table.Th scope="col" ta="right" w={80}>
                  Actions
                </Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {query.data.map((season) => (
                <Table.Tr key={season.id}>
                  <Table.Th scope="row" p={0}>
                    <Anchor
                      component={Link}
                      href={`/competitions/${season.id}`}
                      display="block"
                      p="sm"
                      fw={600}
                      style={{ overflowWrap: "anywhere" }}
                    >
                      {season.name}
                    </Anchor>
                  </Table.Th>
                  <Table.Td ta="right">
                    <Menu position="bottom-end">
                      <Menu.Target>
                        <ActionIcon
                          variant="subtle"
                          aria-label={`Actions for ${season.name}`}
                        >
                          <IconDots size={18} />
                        </ActionIcon>
                      </Menu.Target>
                      <Menu.Dropdown>
                        <Menu.Item
                          leftSection={<IconEdit size={16} />}
                          onClick={() => open({ kind: "edit", season })}
                        >
                          Edit season
                        </Menu.Item>
                        <Menu.Item
                          color="red"
                          leftSection={<IconTrash size={16} />}
                          onClick={() => open({ kind: "delete", season })}
                        >
                          Delete season
                        </Menu.Item>
                      </Menu.Dropdown>
                    </Menu>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Paper>
      ) : (
        <Text c="dimmed">No past seasons yet.</Text>
      )}
      <Modal
        opened={!!action}
        onClose={() => {
          if (!busy) setAction(undefined);
        }}
        title={modalTitle}
        centered
      >
        <form onSubmit={submit}>
          <Stack>
            {action?.kind === "delete" ? (
              <Text>
                Delete <strong>{action.season.name}</strong> and its published event
                results and season roster? This cannot be undone.
              </Text>
            ) : (
              <TextInput
                label="Season name"
                required
                value={name}
                data-autofocus
                onChange={(e) => {
                  setName(e.currentTarget.value);
                  setError(undefined);
                }}
              />
            )}
            {error && (
              <Alert role="alert" color="red">
                {error.message}
                {action?.kind === "delete" &&
                  error instanceof SeasonMediaError &&
                  error.events.map((event) => (
                    <Anchor
                      key={event.id}
                      component={Link}
                      display="block"
                      href={`/competitions/${action.season.id}/${event.id}?media=1`}
                    >
                      {event.name} media
                    </Anchor>
                  ))}
              </Alert>
            )}
            <Group justify="flex-end">
              <Button
                variant="default"
                onClick={() => setAction(undefined)}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                color={action?.kind === "delete" ? "red" : undefined}
                loading={busy}
                disabled={action?.kind !== "delete" && !name.trim()}
              >
                {action?.kind === "edit" ? "Save changes" : modalTitle}
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
    </Stack>
  );
}
