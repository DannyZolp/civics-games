import type { QuestionInput } from "@/types/questions";
import { checkAnswerLogic } from "../../../supabase/functions/_shared/answerLogic.ts";

export function evaluateAnswerLogic(
  expression: string,
  partIds: readonly string[],
  selectedIds: readonly string[],
): boolean | null {
  return checkAnswerLogic(expression, partIds, selectedIds).fulfilled;
}

export function answerLogicError(
  question: Pick<QuestionInput, "answer_parts" | "answerEvaluationExpression">,
) {
  const { issues } = checkAnswerLogic(
    question.answerEvaluationExpression,
    question.answer_parts.map((part) => part.id),
  );
  return issues[0] ?? null;
}
