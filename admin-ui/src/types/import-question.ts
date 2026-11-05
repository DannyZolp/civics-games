import type { Category, QuestionInput, QuestionFieldNotes } from "@/types/questions";

export type ImportQuestionFormProps = {
  initialValues?: QuestionInput;
  initialNewCategory?: string | null;
  fieldNotes?: QuestionFieldNotes;
  categories: Category[];
  onBusyChange: (busy: boolean) => void;
  onSubmit: (question: QuestionInput) => Promise<void>;
  onCreateCategory: (name: string) => Promise<Category>;
  onCancel: () => void;
  onSkip?: () => void;
};

export type ImportQuestionProps = {
  categories: Category[];
  onCreateCategory: (name: string) => Promise<Category>;
  onSaved: () => void;
  onBusyChange: (busy: boolean) => void;
  onTextInputOpenChange: (opened: boolean) => void;
  onCancel: () => void;
};
