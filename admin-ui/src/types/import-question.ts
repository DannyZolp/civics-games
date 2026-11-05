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

export type ImportQuestionReviewProps = {
  source: string | File;
  categories: Category[];
  onCreateCategory: (name: string) => Promise<Category>;
  onSaved: () => void;
  onBusyChange: (busy: boolean) => void;
  onCancel: () => void;
};

export type ImportQuestionProps = {
  onTextInput: () => void;
  onFileSelected: (file: File) => void;
};

export type ImportQuestionTextProps = {
  initialText: string;
  onTextChange: (text: string) => void;
  onSubmit: (text: string) => void;
  onCancel: () => void;
};
