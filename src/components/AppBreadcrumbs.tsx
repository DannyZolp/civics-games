import { Anchor, Breadcrumbs, Text } from "@mantine/core";
import { IconChevronRight } from "@tabler/icons-react";
import { Link } from "wouter";

const sections = {
  "Question Bank": "/questions",
  "Past Seasons": "/competitions",
  "Judge Scripts": "/judge-scripts",
  Events: "/events",
  Schools: "/schools",
};

export type BreadcrumbLink = { label: string; href: string };

type Props = {
  section?: keyof typeof sections;
  parents?: BreadcrumbLink[];
  current: string;
};

export function AppBreadcrumbs({ section, parents = [], current }: Props) {
  const links: BreadcrumbLink[] = [{ label: "Dashboard", href: "/" }];
  if (section) links.push({ label: section, href: sections[section] });

  return (
    <Breadcrumbs
      role="navigation"
      aria-label="Breadcrumb"
      separator={<IconChevronRight size={12} aria-hidden="true" />}
      styles={{
        root: { rowGap: 4 },
        breadcrumb: { whiteSpace: "normal", overflowWrap: "anywhere", lineHeight: 1.5 },
      }}
    >
      {[...links, ...parents].map(({ label, href }) => (
        <Anchor component={Link} key={href} href={href} size="sm">
          {label}
        </Anchor>
      ))}
      <Text component="span" size="sm" c="dimmed" aria-current="page">
        {current}
      </Text>
    </Breadcrumbs>
  );
}
