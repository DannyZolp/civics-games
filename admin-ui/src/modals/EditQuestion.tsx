import type { QuestionInput } from "../api/questions";
import { QuestionForm, type QuestionFormProps } from "./QuestionForm";

type EditQuestionProps = Omit<
  QuestionFormProps,
  "layout" | "submitLabel" | "initialValues"
> & {
  initialValues: QuestionInput;
};

export function EditQuestion(props: EditQuestionProps) {
  return <QuestionForm {...props} layout="tabs" submitLabel="Save changes" />;
}
