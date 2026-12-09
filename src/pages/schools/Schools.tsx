import { useCallback, useState } from "react";
import {
  ActionIcon,
  Box,
  Button,
  Card,
  Group,
  Menu,
  Modal,
  SimpleGrid,
  Stack,
  Text,
  ThemeIcon,
  Title,
} from "@mantine/core";
import { IconDots, IconPlus, IconSchool } from "@tabler/icons-react";
import { Link, useLocation } from "wouter";
import {
  deleteSchool,
  getSchool,
  listSchools,
  unlinkSchoolTeam,
  type SchoolTeam,
} from "@/api/schools";
import { AppBreadcrumbs } from "@/components/AppBreadcrumbs";
import { QueryStatus } from "@/components/QueryStatus";
import { useQuery } from "@/hooks/useQuery";
import { useWrite } from "@/hooks/useWrite";
import { SchoolForm, TeamForm } from "./SchoolForms";
import { SchoolTeams } from "./SchoolTeams";

export function Schools() {
  const query = useQuery(listSchools);
  const [, navigate] = useLocation();
  const [creating, setCreating] = useState(false);
  if (!query.data) return <QueryStatus {...query} />;
  return (
    <Stack gap="lg">
      <AppBreadcrumbs current="Schools" />
      <Box>
        <Group justify="space-between">
          <Title order={1}>Schools</Title>
          <Button leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)}>
            Create
          </Button>
        </Group>

        <Text c="dimmed" mt="xs">
          See all of the schools that have participated in Civics Games in the past and
          their statistics.
        </Text>
      </Box>
      <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
        {query.data.map(({ id, name, teams }) => {
          const count = teams[0]?.count ?? 0;
          return (
            <Card
              component={Link}
              href={"/schools/" + id}
              key={id}
              withBorder
              radius="md"
              padding="lg"
            >
              <Group wrap="nowrap">
                <ThemeIcon size="lg" variant="light" aria-hidden="true">
                  <IconSchool size={22} />
                </ThemeIcon>
                <Stack gap={2}>
                  <Title order={2} size="h4">
                    {name}
                  </Title>
                  <Text size="sm" c="dimmed">
                    {count} {count === 1 ? "team" : "teams"}
                  </Text>
                </Stack>
              </Group>
            </Card>
          );
        })}
      </SimpleGrid>
      {!query.data.length && <Text c="dimmed">No schools yet.</Text>}
      {creating && (
        <SchoolForm
          close={() => setCreating(false)}
          saved={(id) => navigate("/schools/" + id)}
        />
      )}
    </Stack>
  );
}

export function SchoolDetails({ id }: { id: string }) {
  const read = useCallback((signal: AbortSignal) => getSchool(id, signal), [id]);
  const query = useQuery(read);
  const { busy, write } = useWrite();
  const [, navigate] = useLocation();
  const [form, setForm] = useState<"rename" | "team" | "delete" | null>(null);
  const [unlink, setUnlink] = useState<SchoolTeam | null>(null);
  const close = () => setForm(null);
  if (!query.data) return <QueryStatus {...query} />;
  const { school, teams } = query.data;
  if (!school)
    return (
      <Stack>
        <AppBreadcrumbs section="Schools" current="School not found" />
        <Title order={1}>School not found</Title>
      </Stack>
    );
  return (
    <Stack gap="lg">
      <AppBreadcrumbs section="Schools" current={school.name} />
      <Group justify="space-between">
        <Title order={1}>{school.name}</Title>
        <Group gap="xs">
          <Button leftSection={<IconPlus size={16} />} onClick={() => setForm("team")}>
            Add team
          </Button>
          <Menu position="bottom-end">
            <Menu.Target>
              <ActionIcon aria-label="School actions" variant="default">
                <IconDots size={18} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item onClick={() => setForm("rename")}>Rename school</Menu.Item>
              <Menu.Item
                color="red"
                disabled={teams.length > 0}
                onClick={() => setForm("delete")}
              >
                Delete school
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>
      </Group>
      <Title order={2} size="h3">
        Teams
      </Title>
      <SchoolTeams teams={teams} unlink={setUnlink} />
      {form === "rename" && (
        <SchoolForm
          school={school}
          close={close}
          saved={async () => {
            await query.refresh();
            close();
          }}
        />
      )}
      {form === "team" && (
        <TeamForm school={school} close={close} refresh={query.refresh} />
      )}
      {(form === "delete" || unlink) && (
        <Modal
          opened
          centered
          title={unlink ? "Unlink team" : "Delete school"}
          onClose={() => {
            if (!busy) {
              close();
              setUnlink(null);
            }
          }}
        >
          <Stack>
            <Text>
              {unlink
                ? `Unlink ${unlink.name} from ${school.name}? Its rosters and past results will keep this team.`
                : `Delete ${school.name}?`}
            </Text>
            <Group justify="flex-end">
              <Button
                variant="default"
                disabled={busy}
                onClick={() => {
                  close();
                  setUnlink(null);
                }}
              >
                Cancel
              </Button>
              <Button
                color="red"
                loading={busy}
                onClick={async () => {
                  if (unlink) {
                    if (await write(() => unlinkSchoolTeam(school.id, unlink.id)))
                      setUnlink(null);
                    await query.refresh();
                  } else if (await write(() => deleteSchool(school)))
                    navigate("/schools");
                  else await query.refresh();
                }}
              >
                {unlink ? "Unlink team" : "Delete school"}
              </Button>
            </Group>
          </Stack>
        </Modal>
      )}
    </Stack>
  );
}
