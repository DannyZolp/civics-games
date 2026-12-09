import { database, result } from "../client";
import type { EventDetails } from "@/types/events";

export function updateSeasonEvent(
  eventId: string,
  previous: EventDetails,
  details: EventDetails,
) {
  return result(
    database().rpc("update_season_event", {
      target: eventId,
      previous,
      title: details.name.trim(),
      event_date: details.date,
      location: details.venue.trim(),
    }),
  );
}

export function editEventTeam(
  eventId: string,
  original: string,
  replacement: string,
  combine: boolean,
) {
  return result(
    database().rpc("edit_event_team", {
      target: eventId,
      original,
      replacement,
      combine,
    }),
  );
}

export function createCompetitionTeam(eventId: string, season: string, name: string) {
  return result(
    database().rpc("create_competition_team", {
      target: eventId,
      season,
      team_name: name,
    }),
  );
}
