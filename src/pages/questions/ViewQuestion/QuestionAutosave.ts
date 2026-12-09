import { notifications } from "@mantine/notifications";
import { getQuestion, updateQuestion } from "@/api/questions/questions";
import type { Question, QuestionInput } from "@/types/questions";

export type EditField =
  Exclude<keyof QuestionInput, "answer_parts" | "answerEvaluationExpression"> | "answers";
type Changes = Partial<QuestionInput>;
type Edit = {
  values: Changes;
  base: Question;
  ready: boolean;
  timer?: number;
  error?: string;
  conflict?: boolean;
};
const active = new Map<string, QuestionAutosave>();

function beforeUnload(event: BeforeUnloadEvent) {
  for (const editor of active.values()) editor.flush();
  event.preventDefault();
  event.returnValue = "";
}

export function questionHasValues(question: Question, values: Changes) {
  return (Object.keys(values) as (keyof QuestionInput)[]).every((key) => {
    if (key === "answer_parts")
      return (
        question.answer_parts.length === values.answer_parts!.length &&
        question.answer_parts.every(
          (part, index) =>
            part.id === values.answer_parts![index].id &&
            part.text === values.answer_parts![index].text,
        )
      );
    if (key === "answerEvaluationExpression")
      return (
        question[key].replace(/\s/g, "").toLowerCase() ===
        values[key]!.replace(/\s/g, "").toLowerCase()
      );
    return question[key] === values[key];
  });
}

export class QuestionAutosave {
  private saved: Question;
  private edits = new Map<EditField, Edit>();
  private writing = false;
  private listeners = new Set<() => void>();
  private snapshot: {
    question: Question;
    pending: boolean;
    errors: { field: EditField; message: string; conflict: boolean }[];
  };

  static open(question: Question) {
    return active.get(question.id) ?? new QuestionAutosave(question);
  }
  private constructor(question: Question) {
    this.saved = question;
    this.snapshot = { question, pending: false, errors: [] };
  }
  read = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private publish() {
    const hadPendingChanges = active.size > 0;
    const question = { ...this.saved };
    const errors = [];
    for (const [field, edit] of this.edits) {
      Object.assign(question, edit.values);
      if (edit.error)
        errors.push({ field, message: edit.error, conflict: Boolean(edit.conflict) });
    }
    this.snapshot = { question, pending: this.edits.size > 0, errors };
    if (this.edits.size) active.set(question.id, this);
    else if (active.get(question.id) === this) active.delete(question.id);
    if (!hadPendingChanges && active.size)
      window.addEventListener("beforeunload", beforeUnload);
    if (hadPendingChanges && !active.size)
      window.removeEventListener("beforeunload", beforeUnload);
    this.listeners.forEach((listener) => listener());
  }
  receive(question: Question) {
    if (question.updatedAt > this.saved.updatedAt) {
      this.saved = question;
      this.publish();
    }
  }
  change(field: EditField, values: Changes, delay = 0, expected?: Changes) {
    const previous = this.edits.get(field);
    if (questionHasValues(this.snapshot.question, values)) return;
    window.clearTimeout(previous?.timer);
    const edit: Edit = {
      values,
      base: previous?.base ?? { ...this.saved, ...expected },
      ready: !delay,
      error: previous?.conflict ? previous.error : undefined,
      conflict: previous?.conflict,
    };
    this.edits.set(field, edit);
    if (delay) edit.timer = window.setTimeout(() => this.flush(field), delay);
    this.publish();
    void this.drain();
  }
  flush(field?: EditField) {
    for (const [key, edit] of this.edits) {
      if (!field || key === field) {
        window.clearTimeout(edit.timer);
        edit.ready = true;
      }
    }
    void this.drain();
  }
  async savePending(): Promise<boolean> {
    this.flush();
    if (!this.snapshot.pending || this.snapshot.errors.length)
      return !this.snapshot.pending;
    return new Promise((resolve) => {
      const unsubscribe = this.subscribe(() => {
        if (this.snapshot.pending && !this.snapshot.errors.length) return;
        unsubscribe();
        resolve(!this.snapshot.pending);
      });
    });
  }
  retry(field: EditField) {
    const edit = this.edits.get(field);
    if (!edit) return;
    if (edit.conflict) edit.base = this.saved;
    edit.error = undefined;
    edit.conflict = false;
    this.publish();
    this.flush(field);
  }
  discard(field: EditField) {
    window.clearTimeout(this.edits.get(field)?.timer);
    this.edits.delete(field);
    this.publish();
  }
  private async drain() {
    if (this.writing) return;
    this.writing = true;
    try {
      for (;;) {
        const next = [...this.edits].find(([, edit]) => edit.ready && !edit.error);
        if (!next) break;
        const [field, edit] = next;
        try {
          const expected = Object.fromEntries(
            Object.keys(edit.values).map((key) => [
              key,
              edit.base[key as keyof QuestionInput],
            ]),
          );
          let applied = this.saved;
          // Refetch and rebase unrelated edits once if another client wins the version check.
          for (let attempt = 0; !questionHasValues(this.saved, edit.values); attempt++) {
            if (!questionHasValues(this.saved, expected)) {
              edit.conflict = true;
              throw new Error(
                "This field changed elsewhere. Choose which version to keep.",
              );
            }
            if (attempt === 2)
              throw new Error("The question is still changing. Retry this edit.");
            const saved = await updateQuestion(this.saved, edit.values);
            if (saved) {
              applied = saved;
              if (saved.updatedAt > this.saved.updatedAt) this.saved = saved;
              break;
            }
            const latest = await getQuestion(this.saved.id, new AbortController().signal);
            if (!latest) throw new Error("This question no longer exists.");
            if (latest.updatedAt > this.saved.updatedAt) this.saved = latest;
            applied = this.saved;
          }
          const current = this.edits.get(field);
          if (current === edit) this.edits.delete(field);
          else if (current) current.base = applied;
        } catch (cause) {
          const current = this.edits.get(field);
          if (current && (current === edit || edit.conflict)) {
            current.error =
              cause instanceof Error ? cause.message : "Unable to save this edit.";
            current.conflict = edit.conflict;
            if (!this.listeners.size)
              notifications.show({
                color: "red",
                title: "Question edit not saved",
                message: "Reopen the question to review your edit and retry.",
              });
          }
        }
        this.publish();
      }
    } finally {
      this.writing = false;
    }
  }
}
