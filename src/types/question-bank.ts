import type { Question } from "@/types/questions";

export type QuestionPage = {
  key: string;
  rows: Question[];
  total: number;
  error?: string;
};
