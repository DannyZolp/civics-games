import { database, result } from "../client";

type QuestionUsage = {
  scripts: { id: string; name: string; createdAt: string; isBackup: boolean }[];
  timesAsked: number;
  lastAskedAt: string | null;
};

export async function getQuestionUsage(id: string, signal: AbortSignal) {
  const usage = await result<QuestionUsage | null>(
    database().rpc("question_usage", { target_question: id }).abortSignal(signal),
  );
  if (!usage) throw new Error("Unable to load question statistics.");
  return usage;
}
