export const questionLevels = ["low", "medium", "hard"] as const;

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

export type TopicFolder = { id: string; name: string };
export type Category = {
  id: string;
  name: string;
  folderId: string | null;
  folder: TopicFolder | null;
};
