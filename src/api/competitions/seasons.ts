import { database, result } from "../client";
import { rows } from "../rows";
import type { Competition } from "@/types/competitions";
import { listSeasonResults } from "./results";

export async function createCompetition(name: string) {
  const row = await result(
    database().from("competitions").insert({ name: name.trim() }).select("id").single(),
  );
  if (!row) throw new Error("Could not create the season.");
  return String(row.id);
}

export async function renameSeason(id: string, name: string) {
  await result(
    database()
      .from("competitions")
      .update({ name: name.trim() })
      .eq("id", id)
      .select("id")
      .single(),
  );
}

export class SeasonMediaError extends Error {
  readonly events: { id: string; name: string }[];

  constructor(events: { id: string; name: string }[]) {
    super(
      "This season contains event recordings. Open Media in the affected events, delete each uploaded recording, and remove any external recording links before deleting the season.",
    );
    this.events = events;
  }
}

export async function deleteSeason(id: string) {
  const { error } = await database().from("competitions").delete().eq("id", id);
  if (error?.code === "23503" && error.message === "Season contains linked media.") {
    throw new SeasonMediaError(JSON.parse(error.details));
  }
  if (error?.code === "23503" && error.message.includes("event_videos")) {
    throw new SeasonMediaError([]);
  }
  if (error) throw new Error(error.message);
}

export async function createSeasonEvent(
  id: string,
  season: string,
  title: string,
  date: string,
) {
  await result(
    database().rpc("create_season_event", {
      target: id,
      season,
      title: title.trim(),
      event_date: date,
    }),
  );
}

export function listSeasons(signal: AbortSignal) {
  return rows<{ id: string; name: string }>("competitions", "id,name", "name", signal);
}
export async function getSeason(
  id: string,
  signal: AbortSignal,
): Promise<Competition | null> {
  const [seasons, events] = await Promise.all([
    rows<{ id: string; name: string }>("competitions", "id,name", "id", signal, id),
    listSeasonResults(id, signal),
  ]);
  return seasons[0] ? { ...seasons[0], events } : null;
}
