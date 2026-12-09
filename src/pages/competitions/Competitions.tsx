import { useState } from "react";
import {
  ActionIcon,
  Alert,
  Anchor,
  Button,
  Card,
  Group,
  Menu,
  Modal,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  ThemeIcon,
  Title,
} from "@mantine/core";
import { IconDots, IconEdit, IconPlus, IconTrash, IconTrophy } from "@tabler/icons-react";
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
import classes from "./competitions.module.css";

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
      <Group justify="space-between">
        <Title order={1}>Past Seasons</Title>
        <Button
          leftSection={<IconPlus size={16} />}
          onClick={() => open({ kind: "create" })}
        >
          Create season
        </Button>
      </Group>
      <SimpleGrid cols={{ base: 1, md: 2, lg: 3 }}>
        {query.data.map((season) => (
          <Card
            key={season.id}
            withBorder
            radius="md"
            padding="lg"
            className={classes.seasonCard}
          >
            <Group wrap="nowrap">
              <ThemeIcon size="lg" radius="md" variant="light" aria-hidden="true">
                <IconTrophy size={20} />
              </ThemeIcon>
              <Title order={2} size="h3" style={{ flex: 1, overflowWrap: "anywhere" }}>
                <Link href={`/competitions/${season.id}`} className={classes.seasonLink}>
                  {season.name}
                </Link>
              </Title>
              <Menu position="bottom-end">
                <Menu.Target>
                  <ActionIcon
                    variant="subtle"
                    aria-label={`Actions for ${season.name}`}
                    className={classes.seasonActions}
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
            </Group>
          </Card>
        ))}
      </SimpleGrid>
      {!query.data.length && <Text c="dimmed">No past seasons yet.</Text>}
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
