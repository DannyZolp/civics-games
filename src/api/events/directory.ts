import { database, result } from "../client";
import { rows } from "../rows";
import type { HostedEvent } from "@/types/events";

type Positioned = { directory_position: number | null };
type SeasonRow = Positioned & { id: string; name: string };
type EventRow = Positioned & {
  event: HostedEvent;
  season_id: string | null;
  published: boolean;
};

function byPosition(a: Positioned, b: Positioned) {
  return (
    (a.directory_position ?? Number.MAX_SAFE_INTEGER) -
    (b.directory_position ?? Number.MAX_SAFE_INTEGER)
  );
}

export async function listEventDirectory(signal: AbortSignal) {
  const [seasons, records] = await Promise.all([
    rows<SeasonRow>("competitions", "id,name,directory_position", "name", signal),
    rows<EventRow>(
      "event_directory",
      "event,season_id,published,directory_position",
      "id",
      signal,
    ),
  ]);
  return {
    seasons: seasons.sort(byPosition),
    events: records
      .sort((a, b) => byPosition(a, b) || b.event.date.localeCompare(a.event.date))
      .map(({ event, season_id, published }) => ({
        ...event,
        seasonId: season_id,
        published,
      })),
  };
}

export type DirectoryEvent = Awaited<
  ReturnType<typeof listEventDirectory>
>["events"][number];

export function moveDirectoryItem(
  kind: "season" | "event",
  id: string,
  previousSeason: string | null,
  destination: string | null,
  beforeId: string | null,
) {
  return result(
    database().rpc("move_event_directory_item", {
      item_kind: kind,
      target: id,
      previous_season: previousSeason,
      destination,
      before_id: beforeId,
    }),
  );
}
