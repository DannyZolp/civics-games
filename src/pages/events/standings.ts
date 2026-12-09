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
  const questionLimits = new Map<string, number>();
  // The first later decision in each room marks where its historical score stops.
  for (const decision of (event.decisionHistory ?? []).slice(decisionCount)) {
    if (!questionLimits.has(decision.matchId)) {
      questionLimits.set(decision.matchId, decision.questionNumber - 1);
    }
  }

  const totals = new Map(event.teams.map((team) => [team, 0]));
  for (const match of event.matches) {
    if (match.status === "Scheduled") continue;
    for (const team of match.teams) {
      if (!totals.has(team)) totals.set(team, 0);
    }
    const awards = (match.awards ?? []).slice(0, questionLimits.get(match.id));
    for (const team of awards) {
      if (team !== null) totals.set(team, (totals.get(team) ?? 0) + 1);
    }
  }

  return rankTeams(totals);
}
