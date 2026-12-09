import { database, result } from "../client";
import { rows } from "../rows";
import type { CompetitionEventResult } from "@/types/competitions";
import type { HostedEvent, HostMatch } from "@/types/events";

export async function saveCompetitionResult(competitionId: string, eventId: string) {
  await result(
    database().rpc("publish_event", { target: eventId, competition: competitionId }),
  );
}

export function saveHistoricalRuling(
  eventId: string,
  match: HostMatch,
  questionId: string | null,
  award: "team1" | "team2" | "none",
  overruled: boolean,
  position?: number,
  transcript?: { revision: string; index: number },
) {
  return result(
    database().rpc("save_historical_ruling", {
      target_event: eventId,
      target_match: match.id,
      previous_match: match,
      target_question: questionId,
      previous_position: position ?? null,
      transcript_source: transcript ?? null,
      point_to: award,
      mark_overruled: overruled,
    }),
  );
}

type SavedResult = { competition_id: string; event_snapshot: HostedEvent };
export async function listSeasonResults(seasonId: string, signal: AbortSignal) {
  const records = await rows<SavedResult>(
    "competition_results",
    "competition_id,event_snapshot",
    "event_id",
    signal,
    seasonId,
    "competition_id",
  );
  return records
    .map((row) => hostedResult(row.event_snapshot))
    .sort((a, b) => a.date.localeCompare(b.date));
}
export async function getSavedResult(eventId: string, signal: AbortSignal) {
  const [record] = await rows<SavedResult>(
    "competition_results",
    "competition_id,event_snapshot",
    "event_id",
    signal,
    eventId,
    "event_id",
  );
  return record ?? null;
}

function hostedResult(event: HostedEvent): CompetitionEventResult {
  const count = Math.max(
    event.roundCount ?? 1,
    ...event.matches.map((match) => match.round ?? 1),
  );
  const rounds = Array.from({ length: count }, (): HostMatch[] => []);
  let asked = 0;
  let correct = 0;
  for (const match of event.matches) {
    rounds[(match.round ?? 1) - 1].push(match);
    const decisions = match.awards ?? [];
    asked += decisions.length;
    correct += decisions.filter((winner) => winner !== null).length;
  }
  for (const round of rounds) {
    round.sort(
      (a, b) =>
        (a.start ?? "").localeCompare(b.start ?? "") ||
        (a.room ?? "").localeCompare(b.room ?? ""),
    );
  }
  return {
    slug: event.id,
    name: event.name,
    date: event.date,
    asked,
    correct,
    rounds: rounds.map((round) => round.map((match) => match.teams)),
    hosted: { event, rounds },
  };
}
