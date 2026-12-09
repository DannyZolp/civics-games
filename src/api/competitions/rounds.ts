import { database, result } from "../client";

type RoundChange =
  | { operation: "create"; round: number; label: string }
  | { operation: "delete"; round: number }
  | { operation: "move"; round: number; matchId: string; sourceRound: number };

export async function editCompetitionRound(
  event: string,
  season: string,
  count: number,
  change: RoundChange,
) {
  await result(
    database().rpc("edit_competition_round", {
      target: event,
      season,
      expected_count: count,
      round_no: change.round,
      operation: change.operation,
      ...("label" in change && { label: change.label }),
      ...(change.operation === "move" && {
        match_id: change.matchId,
        source_round: change.sourceRound,
      }),
    }),
  );
}

export type RoundDetails = {
  round: number;
  count: number;
  name: string | null;
  planId: string | null;
};

export function saveCompetitionRoundDetails(
  event: string,
  season: string,
  previous: RoundDetails,
  name: string | null,
  planId: string | null,
) {
  return result(
    database().rpc("save_competition_round_details", {
      target: event,
      season,
      round_no: previous.round,
      expected_count: previous.count,
      previous_label: previous.name,
      previous_plan: previous.planId,
      label: name,
      selected_plan: planId,
    }),
  );
}
