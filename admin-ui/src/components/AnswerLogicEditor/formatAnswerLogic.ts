import type {
  AnswerLogicTextEdit,
  AnswerLogicFormatToken,
} from "@/types/answer-logic";
import type { Transaction } from "@tiptap/pm/state";

export function formatAnswerLogic(
  transaction: Transaction,
  keepTrailingSpace = false,
): boolean {
  const edits: AnswerLogicTextEdit[] = [];
  const replaceText = (from: number, to: number, text: string) => {
    if (transaction.doc.textBetween(from, to) !== text)
      edits.push({ from, to, text });
  };

  transaction.doc.descendants((node, position) => {
    if (!node.isTextblock) return;
    const tokens: AnswerLogicFormatToken[] = [];
    node.forEach((child, offset) => {
      const start = position + 1 + offset;
      if (child.isText) {
        // Keep unrecognized text intact so formatting never discards a draft.
        for (const match of child.text!.matchAll(/[(),]|[^\s(),]+/gu)) {
          const value = /^(AND|OR|ANY)$/i.test(match[0])
            ? match[0].toUpperCase()
            : match[0];
          const from = start + match.index;
          const to = from + match[0].length;
          tokens.push({ from, to, value });
          replaceText(from, to, value);
        }
      } else {
        tokens.push({ from: start, to: start + child.nodeSize, value: "part" });
      }
    });

    let previous: (typeof tokens)[number] | undefined;
    for (const token of tokens) {
      const space =
        previous &&
        previous.value !== "(" &&
        token.value !== ")" &&
        token.value !== "," &&
        !(previous.value === "ANY" && token.value === "(")
          ? " "
          : "";
      replaceText(previous?.to ?? position + 1, token.from, space);
      previous = token;
    }

    const end = position + 1 + node.content.size;
    const from = previous?.to ?? position + 1;
    replaceText(from, end, keepTrailingSpace && previous && from < end ? " " : "");
    return false;
  });

  // Editing only text preserves answer chips, undo history, and mapped selections
  // (including the selected count in a newly inserted ANY expression).
  for (const edit of edits.sort((a, b) => b.from - a.from)) {
    transaction.insertText(edit.text, edit.from, edit.to);
  }
  return true;
}
