import { useEffect, useId, useRef } from "react";
import { Input } from "@mantine/core";
import { RichTextEditor } from "@mantine/tiptap";
import { Markdown } from "@tiptap/markdown";
import { useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";

const extensions = [
  StarterKit.configure({ link: { openOnClick: false }, underline: false }),
  Markdown.configure({ markedOptions: { breaks: true } }),
];

type Props = {
  value: string;
  onChange: (markdown: string, previous: string) => void;
  onBlur?: () => void;
  disabled?: boolean;
  error?: string;
};

export function QuestionNotesEditor({
  value,
  onChange,
  onBlur,
  disabled = false,
  error,
}: Props) {
  const id = useId();
  // Keep the original spelling of legacy notes until the user edits the document.
  const source = useRef(value);
  const editor = useEditor({
    extensions,
    content: value,
    contentType: "markdown",
    editable: !disabled,
    editorProps: {
      handlePaste: (_view, event): boolean => {
        const clipboard = event.clipboardData;
        const text = clipboard?.getData("text/plain");
        if (
          !editor ||
          !text ||
          clipboard?.getData("text/html") ||
          editor.isActive("code") ||
          editor.isActive("codeBlock")
        )
          return false;
        return editor.commands.insertContent(text, { contentType: "markdown" });
      },
      attributes: {
        id,
        role: "textbox",
        "aria-multiline": "true",
        "aria-labelledby": id + "-label",
        "aria-invalid": String(Boolean(error)),
        ...(error ? { "aria-describedby": id + "-error" } : {}),
      },
    },
    onUpdate: ({ editor }) => {
      const previous = source.current;
      const markdown = editor.isEmpty ? "" : editor.getMarkdown();
      if (markdown === previous) return;
      source.current = markdown;
      onChange(markdown, previous);
    },
    onBlur: () => onBlur?.(),
  });
  useEffect(() => {
    if (editor && editor.isEditable !== !disabled) editor.setEditable(!disabled, false);
  }, [editor, disabled]);
  useEffect(() => {
    if (!editor || value === source.current) return;
    source.current = value;
    editor.commands.setContent(value, { contentType: "markdown", emitUpdate: false });
  }, [editor, value]);

  return (
    <Input.Wrapper id={id} label="Notes" error={error}>
      <RichTextEditor editor={editor} aria-label="Question notes">
        <RichTextEditor.Toolbar aria-label="Notes formatting">
          <RichTextEditor.ControlsGroup>
            <RichTextEditor.Bold disabled={disabled} />
            <RichTextEditor.Italic disabled={disabled} />
            <RichTextEditor.Code disabled={disabled} />
          </RichTextEditor.ControlsGroup>
          <RichTextEditor.ControlsGroup>
            <RichTextEditor.BulletList disabled={disabled} />
            <RichTextEditor.OrderedList disabled={disabled} />
            <RichTextEditor.Blockquote disabled={disabled} />
          </RichTextEditor.ControlsGroup>
        </RichTextEditor.Toolbar>
        <RichTextEditor.Content mih={76} />
      </RichTextEditor>
    </Input.Wrapper>
  );
}
