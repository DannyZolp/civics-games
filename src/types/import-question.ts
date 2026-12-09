import type { NewQuestionProps } from "@/types/new-question";
import type { Category } from "@/types/questions";

export type ImportQuestionFormProps = NewQuestionProps & {
  submitLabel?: string;
  onCancel: () => void;
  onSkip?: () => void;
};

export type ImportQuestionReviewProps = {
  source: string | File;
  categories: Category[];
  onCreateCategory: (name: string) => Promise<Category>;
  onCancel: () => void;
};

export type ImportQuestionTextProps = {
  initialText: string;
  onTextChange: (text: string) => void;
  onSubmit: (text: string) => void;
  onCancel: () => void;
};
