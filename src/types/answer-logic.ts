export type AnswerPart = { id: string; text: string };

export type AnswerToken =
  | { type: "part"; partId: string }
  | { type: "operator"; value: "AND" | "OR" | "ANY" | "(" | ")" | "," }
  | { type: "integer"; value: number };

export type Option = {
  value: string;
  label: string;
  description: string;
  partId?: string;
};

export type CursorMenu = {
  from: number;
  to: number;
  query: string;
  left: number;
  top: number;
  maxHeight: number;
  above: boolean;
};

export type AnswerTokenResult = {
  tokens: AnswerToken[];
  error: string | null;
};

export type AnswerLogicEditorProps = {
  parts: (AnswerPart & { label: string })[];
  initialExpression?: string;
  disabled?: boolean;
  error: string | null;
  onChange: (tokens: AnswerToken[], error: string | null) => void;
};

export type AnswerLogicTextEdit = { from: number; to: number; text: string };

export type AnswerLogicFormatToken = { from: number; to: number; value: string };
