import { questionLevels } from "@/types/questions";

function level(value: string | null) {
  return questionLevels.find((item) => item === value) ?? null;
}

function answerCount(value: string | null) {
  if (!value || !/^[1-9]\d*$/.test(value)) return null;
  const count = Number(value);
  return count <= 2_147_483_647 ? count : null;
}

function date(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    ? value
    : null;
}

export function readQuestionFilters(params: URLSearchParams) {
  const topic = params.get("topic");
  const visibility = params.get("visibility");
  return {
    level: level(params.get("level")),
    risk: level(params.get("risk")),
    topic:
      topic &&
      (topic === "none" || /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(topic))
        ? topic
        : null,
    visibility: visibility === "public" || visibility === "private" ? visibility : null,
    minAnswers: answerCount(params.get("minAnswers")),
    maxAnswers: answerCount(params.get("maxAnswers")),
    createdFrom: date(params.get("createdFrom")),
    createdThrough: date(params.get("createdThrough")),
    updatedFrom: date(params.get("updatedFrom")),
    updatedThrough: date(params.get("updatedThrough")),
  };
}

export type QuestionFilters = ReturnType<typeof readQuestionFilters>;
