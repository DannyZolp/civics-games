import { database, result } from "../client";
import type { HostMatch } from "@/types/events";

export type MatchChanges = { name: string; teams: [string, string] };

export function saveCompetitionMatch(
  event: string,
  season: string,
  match: HostMatch,
  previousPlan: string | null,
  changes: MatchChanges | null,
) {
  return result(
    database().rpc("save_competition_match", {
      target: event,
      season,
      previous_match: match,
      previous_plan: previousPlan,
      changes: changes && { ...changes, planId: previousPlan },
    }),
  );
}
