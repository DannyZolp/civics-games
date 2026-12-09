import type { ReactNode } from "react";
import { NavLink, Paper } from "@mantine/core";
import { IconFolder, IconFolderOpen } from "@tabler/icons-react";
import { Link, useSearch } from "wouter";
import type { HostedEvent } from "@/types/events";
import classes from "./events.module.css";

export function EventRoundLayout({
  event,
  round,
  roundCount = event.roundCount ?? 1,
  roundHref,
  children,
}: {
  event: HostedEvent;
  round: number;
  roundCount?: number;
  roundHref?: (round: number) => string;
  children: ReactNode;
}) {
  const search = useSearch();
  return (
    <div className={classes.roundLayout}>
      <Paper
        component="nav"
        aria-label="Event rounds"
        withBorder
        radius="md"
        p="xs"
        className={classes.roundFolders}
      >
        {Array.from({ length: roundCount }, (_, index) => {
          const number = index + 1;
          const active = number === round;
          const FolderIcon = active ? IconFolderOpen : IconFolder;
          return (
            <NavLink
              key={number}
              component={Link}
              href={
                roundHref?.(number) ??
                `/events/${event.id}/rounds/${number}${search ? "?" + search : ""}`
              }
              label={event.roundNames?.[number] ?? `Round ${number}`}
              leftSection={<FolderIcon size={18} aria-hidden="true" />}
              active={active}
              aria-current={active ? "page" : undefined}
            />
          );
        })}
      </Paper>
      {children}
    </div>
  );
}
