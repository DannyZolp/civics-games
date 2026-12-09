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

export function createCompetitionMatch(
  event: string,
  season: string,
  round: number,
  expectedCount: number,
  id: string,
  { name, teams }: MatchChanges,
) {
  return result(
    database().rpc("create_competition_match", {
      target: event,
      season,
      target_round: round,
      expected_count: expectedCount,
      match_id: id,
      label: name,
      participants: teams,
    }),
  );
}
