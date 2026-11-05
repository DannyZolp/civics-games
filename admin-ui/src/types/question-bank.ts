import type { Question, QuestionInput } from "@/types/questions";

export type QuestionPage = {
  key: string;
  rows: Question[];
  nextCursor: string | null;
  hasMore: boolean;
  error?: string;
};

export type OpenQuestionFormOptions = {
  title: string;
  input?: QuestionInput;
  questionId?: string;
};
