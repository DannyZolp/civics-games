import type { MatchupRecord } from "@/types/matchup";

export function teamResults(questions: MatchupRecord["questions"], team: number) {
  let attempted = 0;
  let correct = 0;
  const playerCounts = new Map<string, number>();

  for (const question of questions) {
    const answers = question.attempts.filter((answer) => answer.team === team);
    if (answers.length) attempted++;
    if (answers.some((answer) => answer.correct)) correct++;
    for (const speaker of new Set(answers.map((answer) => answer.speaker))) {
      playerCounts.set(speaker, (playerCounts.get(speaker) ?? 0) + 1);
    }
  }

  return { attempted, correct, playerCounts };
}
