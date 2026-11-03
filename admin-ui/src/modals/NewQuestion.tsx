import { QuestionForm, type QuestionFormProps } from "./QuestionForm";

type NewQuestionProps = Omit<QuestionFormProps, "layout"> & {
  layout?: "single-page" | "stepper";
};

export function NewQuestion(props: NewQuestionProps) {
  return <QuestionForm {...props} />;
}
