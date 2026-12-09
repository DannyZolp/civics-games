import type { HostedEvent } from "@/types/events";

function rankTeams(totals: ReadonlyMap<string, number>) {
  const sorted = [...totals].sort(
    ([a, aPoints], [b, bPoints]) => bPoints - aPoints || a.localeCompare(b),
  );
  let rank = 0;
  return sorted.map(([team, points], index) => {
    if (index === 0 || points !== sorted[index - 1][1]) rank = index + 1;
    return { team, points, rank };
  });
}

export function hostedStandings(
  event: HostedEvent,
  decisionCount = event.decisionHistory?.length ?? 0,
) {
  const laterQuestions = new Map<string, Set<number>>();
  // A retrospective ruling can add a decision out of script order.
  for (const decision of (event.decisionHistory ?? []).slice(decisionCount)) {
    const positions = laterQuestions.get(decision.matchId) ?? new Set<number>();
    positions.add(decision.questionNumber);
    laterQuestions.set(decision.matchId, positions);
  }

  const tiebreaks = new Set(event.tiebreakMatchIds);
  const totals = new Map(event.teams.map((team) => [team, 0]));
  for (const match of event.matches) {
    if (match.status === "Scheduled" || tiebreaks.has(match.id)) continue;
    for (const team of match.teams) {
      if (!totals.has(team)) totals.set(team, 0);
    }
    const later = laterQuestions.get(match.id);
    let awards = match.awards ?? [];
    if (later && match.awardQuestionIds) {
      const pending = new Set(
        [...later].map((number) => match.questionIds?.[number - 1]),
      );
      const ids = match.awardQuestionIds;
      awards = awards.filter((_, index) => !pending.has(ids[index]));
    } else if (later) {
      awards = awards.filter((_, index) => !later.has(index + 1));
    }
    for (const team of awards) {
      if (team !== null) totals.set(team, (totals.get(team) ?? 0) + 1);
    }
  }

  return rankTeams(totals);
}
