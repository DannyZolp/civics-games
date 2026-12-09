import { database, result } from "../client";
import { rows } from "../rows";
import type { EventDetails, HostedEvent, RoundRules } from "@/types/events";

export async function listEvents(signal: AbortSignal) {
  const [records, results] = await Promise.all([
    rows<{ event: HostedEvent }>("hosted_events", "event", "id", signal),
    rows<{ event_id: string }>("competition_results", "event_id", "event_id", signal),
  ]);
  const saved = new Set(results.map((row) => row.event_id));
  return records
    .map(({ event }) => ({ ...event, savedToSeason: saved.has(event.id) }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export async function getEvent(id: string, signal: AbortSignal) {
  const [record] = await rows<{ event: HostedEvent }>(
    "hosted_events",
    "event",
    "id",
    signal,
    id,
  );
  return record?.event ?? null;
}

export function createEvent(input: {
  id: string;
  name: string;
  date: string;
  venue: string;
  rounds: number;
  teams: string[];
}) {
  return result(
    database().rpc("create_hosted_event", {
      target: input.id,
      title: input.name.trim(),
      event_date: input.date,
      location: input.venue.trim(),
      rounds: input.rounds,
      roster: input.teams,
    }),
  );
}

export async function updateHostedEvent(
  eventId: string,
  previous: EventDetails,
  details: EventDetails,
) {
  const next = {
    name: details.name.trim(),
    date: details.date,
    venue: details.venue.trim(),
  };
  const request = database()
    .from("events")
    .update(next)
    .eq("id", eventId)
    .eq("name", previous.name)
    .eq("date", previous.date);
  // hosted_events displays both a database NULL and an empty string as a blank venue.
  const guarded = previous.venue
    ? request.eq("venue", previous.venue)
    : request.or('venue.is.null,venue.eq.""');
  const saved = await result(guarded.select("id").maybeSingle());
  if (saved) return;

  const current = await result(
    database().from("events").select("name,date,venue").eq("id", eventId).maybeSingle(),
  );
  if (!current) throw new Error("This event no longer exists.");
  if (
    current.name !== next.name ||
    current.date !== next.date ||
    (current.venue ?? "") !== next.venue
  ) {
    throw new Error(
      "The event details changed. Cancel your edits to see the latest values.",
    );
  }
}

export function setRoundPlan(
  eventId: string,
  round: number,
  planId: string | null,
  previous: string | null,
) {
  return result(
    database().rpc("set_round_plan", {
      target: eventId,
      target_round: round,
      selected_plan: planId,
      previous_plan: previous,
    }),
  );
}

export function setRoundRules(
  eventId: string,
  round: number,
  previous: RoundRules,
  rules: RoundRules,
) {
  return result(
    database().rpc("set_round_rules", {
      target: eventId,
      target_round: round,
      previous,
      rules,
    }),
  );
}

export function generateRoundMatchups(
  eventId: string,
  round: number,
  firstStart: string,
  durationMinutes: number,
) {
  return result(
    database().rpc("generate_round_matchups", {
      target: eventId,
      target_round: round,
      first_start: firstStart,
      duration_minutes: durationMinutes,
    }),
  );
}

export function regenerateRoundMatchups(
  eventId: string,
  round: number,
  firstStart: string,
  durationMinutes: number,
  expectedVersion: string,
  requestId: string,
) {
  return result(
    database().rpc("regenerate_round_matchups", {
      target: eventId,
      target_round: round,
      first_start: firstStart,
      duration_minutes: durationMinutes,
      expected_version: expectedVersion,
      request_id: requestId,
    }),
  );
}
