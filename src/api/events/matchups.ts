import { database, result } from "../client";
import { rows } from "../rows";
import type { HostMatch } from "@/types/events";

export async function getMatchup(eventId: string, matchId: string, signal: AbortSignal) {
  const [events, matches, questions] = await Promise.all([
    rows<{ id: string; name: string }>("events", "id,name", "id", signal, eventId),
    rows<{ event_id: string; match: HostMatch }>(
      "hosted_matches",
      "event_id,match",
      "id",
      signal,
      matchId,
    ),
    rows<{ question: { id: string; text: string } }>(
      "matchup_questions",
      "question:event_questions(id,text:question_snapshot->>text)",
      "question_number",
      signal,
      matchId,
      "matchup_id",
    ),
  ]);
  const event = events[0];
  if (!event) return { event: null, match: null };
  return {
    event: { ...event, questions: questions.map((row) => row.question) },
    match: matches[0]?.event_id === eventId ? matches[0].match : null,
  };
}

export function scheduleMatch(eventId: string, draft: HostMatch, previous?: HostMatch) {
  return result(
    database().rpc("schedule_match", {
      target: eventId,
      draft,
      previous: previous ?? null,
    }),
  );
}
export function scheduleRoundTiebreak(
  eventId: string,
  matchup: HostMatch,
  destination: number,
) {
  return result(
    database().rpc("schedule_round_tiebreak", {
      target: eventId,
      draft: { ...matchup, destination },
    }),
  );
}

export function startMatchup(eventId: string, matchId: string) {
  return result(database().rpc("start_match", { target: eventId, mid: matchId }));
}
export function judgeQuestion(matchId: string, number: number, side: number | null) {
  return result(database().rpc("judge_question", { mid: matchId, number, side }));
}
