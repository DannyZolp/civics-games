import type { questionLevels } from "@/api/questions";

export type QuestionInput = {
  text: string;
  answer_parts: { id: string; text: string }[];
  answerEvaluationExpression: string;
  public: boolean;
  categoryId: string | null;
  internalNotes: string | null;
  internalDifficulty: (typeof questionLevels)[number];
  internalDevelopingStoryRisk: (typeof questionLevels)[number];
};

export type QuestionFieldNotes = Partial<Record<keyof QuestionInput, string>>;

export type Question = QuestionInput & {
  id: string;
  authorId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Category = { id: string; name: string };

export type Annotated<T> = { value: T; notes: string };

export type ImportedQuestion = {
  newCategory: string | null;
  text: Annotated<string>;
  public: Annotated<boolean>;
  categoryId: Annotated<string | null>;
  answerParts: Annotated<{ id: number; text: string }[]>;
  answerEvaluationExpression: Annotated<string>;
  internalNotes: Annotated<string | null>;
  internalDifficulty: Annotated<QuestionInput["internalDifficulty"]>;
  internalDevelopingStoryRisk: Annotated<QuestionInput["internalDevelopingStoryRisk"]>;
};

export type QuestionSearchResult = {
  rows: Question[];
  query: string;
  limit: number;
  offset: number;
  estimatedTotalHits: number;
};
