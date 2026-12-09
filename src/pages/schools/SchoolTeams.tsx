import { ActionIcon, Anchor, Group, Paper, Stack, Text, Title } from "@mantine/core";
import { IconUnlink } from "@tabler/icons-react";
import { Link } from "wouter";
import type { SchoolTeam } from "@/api/schools";

type TeamEntry = { team: SchoolTeam; events: Map<string, string> };
type TeamGroup = {
  key: string;
  name: string;
  href?: string;
  teams: Map<string, TeamEntry>;
};

function groupTeams(teams: SchoolTeam[]) {
  const groups = new Map<string, TeamGroup>();
  function add(team: SchoolTeam, key: string, name: string, href?: string) {
    const group: TeamGroup = groups.get(key) ?? { key, name, href, teams: new Map() };
    const entry = group.teams.get(team.id) ?? { team, events: new Map<string, string>() };
    group.teams.set(team.id, entry);
    groups.set(key, group);
    return entry;
  }
  for (const team of teams) {
    if (!team.placements.length) add(team, "none", "No season or event");
    for (const place of team.placements) {
      if (place.seasonId && place.seasonName) {
        const url = "/competitions/" + place.seasonId;
        const entry = add(team, url, place.seasonName, url);
        if (place.eventId && place.eventName)
          entry.events.set(url + "/" + place.eventId, place.eventName);
      } else if (place.eventId && place.eventName) {
        const url = "/events/" + place.eventId;
        add(team, url, place.eventName, url);
      }
    }
  }
  return [...groups.values()].sort(
    (a, b) => Number(!a.href) - Number(!b.href) || a.name.localeCompare(b.name),
  );
}

export function SchoolTeams({
  teams,
  unlink,
}: {
  teams: SchoolTeam[];
  unlink: (team: SchoolTeam) => void;
}) {
  if (!teams.length) return <Text c="dimmed">This school has no teams yet.</Text>;
  return (
    <Stack>
      {groupTeams(teams).map((group) => (
        <Paper component="section" key={group.key} withBorder radius="md" p="md">
          <Stack gap="xs">
            <Title order={3} size="h4">
              {group.href ? (
                <Anchor component={Link} href={group.href} inherit>
                  {group.name}
                </Anchor>
              ) : (
                group.name
              )}
            </Title>
            {[...group.teams.values()]
              .sort((a, b) =>
                a.team.name.localeCompare(b.team.name, undefined, { numeric: true }),
              )
              .map(({ team, events }) => (
                <Group key={team.id} justify="space-between" wrap="nowrap" gap="xs">
                  <Stack gap={2} style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                    <Text>{team.name}</Text>
                    {!!events.size && (
                      <Group gap="xs">
                        {[...events].map(([href, name]) => (
                          <Anchor size="sm" key={href} component={Link} href={href}>
                            {name}
                          </Anchor>
                        ))}
                      </Group>
                    )}
                  </Stack>
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    aria-label={`Unlink ${team.name} from school`}
                    title="Unlink from school"
                    onClick={() => unlink(team)}
                  >
                    <IconUnlink size={16} />
                  </ActionIcon>
                </Group>
              ))}
          </Stack>
        </Paper>
      ))}
    </Stack>
  );
}
