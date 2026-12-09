import type { Question, QuestionInput } from "@/types/questions";

const answerIdPattern = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export function duplicateQuestion(question: Question): QuestionInput {
  const ids = new Map(
    question.answer_parts.map((part) => [part.id.toLowerCase(), crypto.randomUUID()]),
  );
  return {
    text: question.text,
    public: false,
    categoryId: question.categoryId,
    internalNotes: question.internalNotes,
    internalDifficulty: question.internalDifficulty,
    internalDevelopingStoryRisk: question.internalDevelopingStoryRisk,
    answer_parts: question.answer_parts.map(({ id, text }) => ({
      id: ids.get(id.toLowerCase())!,
      text,
    })),
    answerEvaluationExpression: question.answerEvaluationExpression.replace(
      answerIdPattern,
      (id) => ids.get(id.toLowerCase()) ?? id,
    ),
  };
}
