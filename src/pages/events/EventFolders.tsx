import { useState, type DragEvent } from "react";
import { ActionIcon, Menu, Paper, Text } from "@mantine/core";
import { IconCalendarEvent, IconGripVertical } from "@tabler/icons-react";
import { Link } from "wouter";
import { moveDirectoryItem, type DirectoryEvent } from "@/api/events/directory";
import { FolderButton } from "@/components/FolderButton";
import folder from "@/components/FolderList.module.css";
import type { UpdateEvent } from "@/types/events";
import { displayDate, eventStatus } from "./eventDetails";
import { EventStatus } from "./EventStatus";
import classes from "./events.module.css";

type Season = { id: string; name: string };
type Item = Season & { kind: "event" | "season"; seasonId: string | null };
type Placement = { seasonId: string | null; before: string | null };
type Highlight = { id: string | null; edge: "inside" | "before" | "after" };

export function EventFolders({
  seasons,
  events,
  busy,
  write,
}: {
  seasons: Season[];
  events: DirectoryEvent[];
  busy: boolean;
  write: UpdateEvent;
}) {
  const [expanded, setExpanded] = useState<string[]>([]);
  const [dragged, setDragged] = useState<Item>();
  const [highlight, setHighlight] = useState<Highlight>();
  const groups = new Map<string | null, DirectoryEvent[]>();
  for (const event of events) {
    const siblings = groups.get(event.seasonId);
    if (siblings) siblings.push(event);
    else groups.set(event.seasonId, [event]);
  }
  const unassigned = groups.get(null) ?? [];

  function endDrag() {
    setDragged(undefined);
    setHighlight(undefined);
  }

  async function move(item: Item, placement: Placement) {
    endDrag();
    if (busy || placement.before === item.id) return;
    const { seasonId, before } = placement;
    if (
      await write(() =>
        moveDirectoryItem(item.kind, item.id, item.seasonId, seasonId, before),
      )
    ) {
      if (seasonId)
        setExpanded((ids) => (ids.includes(seasonId) ? ids : [...ids, seasonId]));
    }
  }

  function dropTarget(
    id: string | null,
    destination: string | null,
    siblings?: Season[],
  ) {
    function placement(e: DragEvent<HTMLElement>) {
      if (!dragged || busy || dragged.id === id) return;
      // A folder accepts events. Sibling rows accept drops on either edge.
      if (!siblings) {
        if (dragged.kind !== "event" || dragged.seasonId === destination) return;
        return { seasonId: destination, before: null, edge: "inside" as const };
      }
      const bounds = e.currentTarget.getBoundingClientRect();
      const after = e.clientY > bounds.top + bounds.height / 2;
      const index = siblings.findIndex((row) => row.id === id);
      return {
        seasonId: destination,
        before: after ? (siblings[index + 1]?.id ?? null) : id,
        edge: after ? ("after" as const) : ("before" as const),
      };
    }
    return {
      onDragOver(e: DragEvent<HTMLElement>) {
        const target = placement(e);
        if (!target) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "move";
        setHighlight({ id, edge: target.edge });
      },
      onDragLeave(e: DragEvent<HTMLElement>) {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          setHighlight((current) => (current?.id === id ? undefined : current));
      },
      onDrop(e: DragEvent<HTMLElement>) {
        const target = placement(e);
        if (!dragged || !target) return;
        e.preventDefault();
        e.stopPropagation();
        void move(dragged, target);
      },
    };
  }

  function handle(item: Item, siblings: Season[]) {
    const index = siblings.findIndex((row) => row.id === item.id);
    const destinations =
      item.kind === "event"
        ? seasons.filter((season) => season.id !== item.seasonId)
        : [];
    return (
      <Menu position="bottom-start">
        <Menu.Target>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            className={classes.directoryHandle}
            aria-label={`Move ${item.name}`}
            title={`Move ${item.name}`}
            disabled={
              busy || (siblings.length < 2 && !destinations.length && !item.seasonId)
            }
            draggable={!busy}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", item.id);
              setDragged(item);
            }}
            onDragEnd={endDrag}
          >
            <IconGripVertical size={17} aria-hidden="true" />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown className={classes.moveMenu}>
          {siblings.length > 1 && (
            <>
              <Menu.Item
                disabled={index === 0}
                onClick={() =>
                  void move(item, {
                    seasonId: item.seasonId,
                    before: siblings[index - 1].id,
                  })
                }
              >
                Move up
              </Menu.Item>
              <Menu.Item
                disabled={index === siblings.length - 1}
                onClick={() =>
                  void move(item, {
                    seasonId: item.seasonId,
                    before: siblings[index + 2]?.id ?? null,
                  })
                }
              >
                Move down
              </Menu.Item>
            </>
          )}
          {(destinations.length > 0 || item.seasonId) && <Menu.Label>Move to</Menu.Label>}
          {item.seasonId && (
            <Menu.Item onClick={() => void move(item, { seasonId: null, before: null })}>
              No season
            </Menu.Item>
          )}
          {destinations.map((season) => (
            <Menu.Item
              key={season.id}
              onClick={() => void move(item, { seasonId: season.id, before: null })}
            >
              {season.name}
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
    );
  }

  function eventRow(event: DirectoryEvent, siblings: DirectoryEvent[]) {
    const rounds = event.roundCount ?? 1;
    return (
      <li
        key={event.id}
        className={`${folder.fileRow} ${classes.eventRow}`}
        data-dragging={dragged?.id === event.id || undefined}
        data-edge={highlight?.id === event.id ? highlight.edge : undefined}
        {...(dragged?.kind === "event"
          ? dropTarget(event.id, event.seasonId, siblings)
          : {})}
      >
        {handle(
          { kind: "event", id: event.id, name: event.name, seasonId: event.seasonId },
          siblings,
        )}
        <div className={classes.eventSummary}>
          <Link className={folder.fileLink} href={`/events/${event.id}`}>
            <IconCalendarEvent size={18} aria-hidden="true" />
            {event.name}
          </Link>
          <Text size="xs" c="dimmed" className={classes.eventMeta}>
            {[
              displayDate(event.date),
              event.venue,
              `${rounds} ${rounds === 1 ? "round" : "rounds"}`,
              `${event.teams.length} ${event.teams.length === 1 ? "team" : "teams"}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </div>
        <EventStatus status={eventStatus(event)} />
      </li>
    );
  }

  return (
    <Paper
      component="section"
      aria-label="All events"
      withBorder
      radius="md"
      className={`${folder.explorer} ${classes.directory}`}
    >
      <ul role="list" className={folder.fileList}>
        {seasons.map((season) => {
          const contents = groups.get(season.id) ?? [];
          const open = expanded.includes(season.id);
          const listId = `season-${season.id}-events`;
          const edge = highlight?.id === season.id ? highlight.edge : undefined;
          return (
            <li key={season.id}>
              <div
                className={`${folder.fileRow} ${classes.seasonRow}`}
                data-edge={edge}
                data-drop-target={edge === "inside" || undefined}
                data-dragging={dragged?.id === season.id || undefined}
                {...(dragged?.kind === "season"
                  ? dropTarget(season.id, null, seasons)
                  : dropTarget(season.id, season.id))}
              >
                {handle({ ...season, kind: "season", seasonId: null }, seasons)}
                <FolderButton
                  open={open}
                  listId={listId}
                  onClick={() =>
                    setExpanded((ids) =>
                      ids.includes(season.id)
                        ? ids.filter((id) => id !== season.id)
                        : [...ids, season.id],
                    )
                  }
                >
                  {season.name}
                </FolderButton>
                <Text size="xs" c="dimmed" className={classes.seasonCount}>
                  {contents.length} {contents.length === 1 ? "event" : "events"}
                </Text>
              </div>
              {open && (
                <ul
                  role="list"
                  id={listId}
                  aria-label={`Events in ${season.name}`}
                  className={`${folder.fileList} ${classes.seasonContents}`}
                >
                  {!contents.length && (
                    <li className={folder.emptyRow} {...dropTarget(season.id, season.id)}>
                      No events in this season.
                    </li>
                  )}
                  {contents.map((event) => eventRow(event, contents))}
                </ul>
              )}
            </li>
          );
        })}
        {unassigned.map((event) => eventRow(event, unassigned))}
        {!seasons.length && !events.length && (
          <li className={folder.emptyRow}>No seasons or events yet.</li>
        )}
      </ul>
      {dragged?.seasonId && (
        <div
          className={folder.rootDrop}
          data-drop-target={highlight?.id === null || undefined}
          {...dropTarget(null, null)}
        >
          Drop here to move out of the season
        </div>
      )}
    </Paper>
  );
}
