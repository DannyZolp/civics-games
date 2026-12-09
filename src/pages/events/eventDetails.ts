import type { HostedEvent, HostMatch } from "@/types/events";

export function usesSameResources(first: HostMatch, second: HostMatch) {
  return (
    first.room === second.room || first.teams.some((team) => second.teams.includes(team))
  );
}

export function checkedInRoster(event: HostedEvent) {
  return event.teams.filter((team) => event.checkedInTeams?.includes(team));
}

export function roundRoster(event: HostedEvent, round: number) {
  const eligible = event.roundEligibleTeams?.[round];
  const checkedIn = checkedInRoster(event);
  return eligible ? checkedIn.filter((team) => eligible.includes(team)) : checkedIn;
}

export function roundTiebreaks(event: HostedEvent, round: number) {
  return Object.entries(event.roundTies ?? {}).flatMap(([source, ties]) =>
    ties
      .filter((tie) => Number(source) === round || tie.destination === round)
      .map((tie) => ({ ...tie, source: Number(source) })),
  );
}

export function schedulingError(
  event: HostedEvent,
  match: HostMatch,
  eligible = roundRoster(event, match.round ?? 1),
) {
  if (match.teams[0] === match.teams[1]) return "Choose two different teams.";
  if (!match.teams.every((team) => eligible.includes(team)))
    return "Choose two checked-in teams eligible for this round.";
  if (!event.rooms.includes(match.room)) return "Choose an event room.";
  const ids = matchupQuestions(match);
  if (
    !ids.length ||
    !ids.every((id) => event.questions.some((question) => question.id === id))
  )
    return "Choose questions from the round judge script.";
  if (!match.start || !match.end || match.end <= match.start)
    return "End time must be after start time.";
  const conflict = event.matches.find(
    (other) =>
      other.id !== match.id &&
      match.start < other.end &&
      other.start < match.end &&
      usesSameResources(other, match),
  );
  if (conflict)
    return `The room or a team is already booked for ${conflict.teams.join(" vs. ")} at ${conflict.start}.`;
}

export function displayDate(date: string) {
  return new Date(date + "T12:00:00").toLocaleDateString(undefined, {
    dateStyle: "long",
  });
}

export function matchupQuestions(match: HostMatch) {
  return match.questionIds ?? [match.questionId];
}

export function historicalAward(match: HostMatch, position: number) {
  const index = match.awardQuestionIds
    ? match.awardQuestionIds.indexOf(matchupQuestions(match)[position])
    : position;
  return match.awards?.[index];
}

export function eventStatus(event: HostedEvent) {
  if (event.matches.some((match) => match.status === "Live")) return "Live";
  if (event.matches.length && event.matches.every((match) => match.status === "Finished"))
    return "Finished";
  return "Scheduled";
}
