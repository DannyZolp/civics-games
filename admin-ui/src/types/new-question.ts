import type { Category, QuestionInput, QuestionFieldNotes } from "@/types/questions";

export type NewQuestionProps = {
  initialValues?: QuestionInput;
  initialNewCategory?: string | null;
  fieldNotes?: QuestionFieldNotes;
  categories: Category[];
  onBusyChange: (busy: boolean) => void;
  onSubmit: (question: QuestionInput) => Promise<void>;
  onCreateCategory: (name: string) => Promise<Category>;
  onCancel: () => void;
};
