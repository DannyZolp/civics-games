import type {
  AnswerToken,
  Option,
  CursorMenu,
  AnswerTokenResult,
  AnswerLogicEditorProps,
} from "@/types/answer-logic";
import { useEffect, useId, useRef, useState } from "react";
import { Input, Paper, Text, UnstyledButton } from "@mantine/core";
import { RichTextEditor } from "@mantine/tiptap";
import { Node, useEditor } from "@tiptap/react";
import type { Editor } from "@tiptap/react";
import type { JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { formatAnswerLogic } from "@/components/AnswerLogicEditor/formatAnswerLogic";
import classes from "@/components/AnswerLogicEditor/AnswerLogicEditor.module.css";

const PartReference = Node.create({
  name: "answerPart",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({
    partId: { default: null },
    label: { default: "Missing part" },
  }),
  parseHTML: () => [{ tag: "span[data-answer-part]" }],
  renderHTML: ({ node }) => [
    "span",
    {
      "data-answer-part": "",
      "data-part-id": node.attrs.partId,
      partId: node.attrs.partId,
      label: node.attrs.label,
      class: classes.part,
    },
    node.attrs.label,
  ],
  renderText: ({ node }) => node.attrs.label,
});

const extensions = [
  StarterKit.configure({
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    code: false,
    codeBlock: false,
    heading: false,
    blockquote: false,
    bulletList: false,
    orderedList: false,
    listItem: false,
    listKeymap: false,
    link: false,
    horizontalRule: false,
    hardBreak: false,
    trailingNode: false,
  }),
  PartReference,
];

function readTokens(editor: Editor): AnswerTokenResult {
  const tokens: AnswerToken[] = [];
  let error: string | null = null;
  editor.state.doc.descendants((node) => {
    if (node.type.name === "answerPart") {
      tokens.push({ type: "part", partId: node.attrs.partId });
    } else if (node.isText) {
      for (const word of node.text?.match(/[A-Za-z]+|\d+|[(),]|[^\s]/g) ?? []) {
        const value = word.toUpperCase();
        if (
          value === "AND" ||
          value === "OR" ||
          value === "ANY" ||
          value === "(" ||
          value === ")" ||
          value === ","
        ) {
          tokens.push({ type: "operator", value });
        } else if (/^\d+$/.test(value)) {
          tokens.push({ type: "integer", value: Number(value) });
        } else {
          error = "Use answer-part suggestions, AND, OR, or ANY(count, options).";
        }
      }
    }
  });
  return { tokens, error };
}

export function AnswerLogicEditor({
  parts,
  initialExpression = "",
  disabled = false,
  error,
  onChange,
}: AnswerLogicEditorProps) {
  const id = useId();
  const wrapper = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<CursorMenu | null>(null);
  const [active, setActive] = useState(0);
  const editor = useEditor({
    extensions,
    content: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: initialExpression
            .split(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi)
            .filter(Boolean)
            .map((text): JSONContent => {
              const part = parts.find(
                (part) => part.id.toLowerCase() === text.toLowerCase(),
              );
              return part
                ? {
                    type: "answerPart",
                    attrs: { partId: part.id, label: part.label },
                  }
                : { type: "text", text };
            }),
        },
      ],
    },
    onCreate: ({ editor }) => {
      const result = readTokens(editor);
      onChange(result.tokens, result.error);
    },
  });
  const options: Option[] = [
    ...parts.map((part) => ({
      value: part.id,
      partId: part.id,
      label: part.label,
      description: part.text || "Enter answer text above",
    })),
    { value: "AND", label: "AND", description: "Require both answers" },
    { value: "OR", label: "OR", description: "Accept either answer" },
    {
      value: "ANY",
      label: "ANY",
      description:
        "Count each option once, as in ANY(2, Part A, (Part B OR Part C), (Part D AND Part E)).",
    },
  ].filter((option) =>
    `${option.label} ${option.description}`
      .toLowerCase()
      .includes(menu?.query.toLowerCase() ?? ""),
  );
  const selected = Math.min(active, Math.max(0, options.length - 1));

  useEffect(() => {
    if (!editor) return;
    const update = () => {
      const result = readTokens(editor);
      onChange(result.tokens, result.error);
    };
    editor.on("update", update);
    return () => {
      editor.off("update", update);
    };
  }, [editor, onChange]);

  // Refresh labels without changing IDs or adding presentation changes to undo history.
  useEffect(() => {
    if (!editor) return;
    const transaction = editor.state.tr;
    editor.state.doc.descendants((node, position) => {
      if (node.type.name !== "answerPart") return;
      const label =
        parts.find((part) => part.id === node.attrs.partId)?.label ?? "Missing part";
      if (label !== node.attrs.label)
        transaction.setNodeMarkup(position, undefined, {
          ...node.attrs,
          label,
        });
    });
    if (transaction.docChanged)
      editor.view.dispatch(transaction.setMeta("addToHistory", false));
  }, [editor, parts]);

  useEffect(() => {
    if (!editor) return;
    const positionMenu = () => {
      const { selection } = editor.state;
      if (!editor.isFocused || !selection.empty || !wrapper.current) {
        setMenu(null);
        return;
      }
      const before = selection.$from.parent.textBetween(
        0,
        selection.$from.parentOffset,
        "",
        "\ufffc",
      );
      const query =
        before.match(/(?:^|[\s(,\ufffc])((?:Part\s+)?[A-Za-z]+)$/i)?.[1] ?? "";
      const cursor = editor.view.coordsAtPos(selection.from);
      const bounds = wrapper.current.getBoundingClientRect();
      // A menu extending outside the dialog adds scrollable space. Closing it
      // on blur can then move the Save button between pointer-down and click.
      const dialog = wrapper.current.closest('[role="dialog"]');
      const dialogBounds = dialog?.getBoundingClientRect();
      const headerBottom = dialog
        ?.querySelector("header")
        ?.getBoundingClientRect().bottom;
      const bottom = Math.min(
        window.innerHeight,
        dialogBounds?.bottom ?? window.innerHeight,
      );
      const top = Math.max(0, headerBottom ?? dialogBounds?.top ?? 0);
      const spaceBelow = bottom - cursor.bottom - 6;
      const spaceAbove = cursor.top - top - 6;
      const above = spaceBelow < 220 && spaceAbove > spaceBelow;
      setMenu({
        from: selection.from - query.length,
        to: selection.from,
        query,
        left: Math.max(0, Math.min(cursor.left - bounds.left, bounds.width - 280)),
        top: (above ? cursor.top - 6 : cursor.bottom + 6) - bounds.top,
        maxHeight: Math.max(0, Math.min(220, above ? spaceAbove : spaceBelow)),
        above,
      });
      setActive(0);
    };
    const close = () => setMenu(null);
    const onBlur = () => {
      const transaction = editor.state.tr;
      formatAnswerLogic(transaction);
      if (transaction.docChanged) editor.view.dispatch(transaction);
      close();
    };
    const onScroll = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(`.${classes.menu}`))
        return;
      close();
    };
    editor.on("selectionUpdate", positionMenu);
    editor.on("update", positionMenu);
    editor.on("focus", positionMenu);
    editor.on("blur", onBlur);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      editor.off("selectionUpdate", positionMenu);
      editor.off("update", positionMenu);
      editor.off("focus", positionMenu);
      editor.off("blur", onBlur);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [editor]);

  function insert(option: Option) {
    if (!editor || !menu) return;
    if (option.value === "ANY") {
      editor
        .chain()
        .focus()
        .insertContentAt({ from: menu.from, to: menu.to }, [
          { type: "text", text: "ANY(1, )" },
        ])
        .setTextSelection({ from: menu.from + 4, to: menu.from + 5 })
        .command(({ tr }) => formatAnswerLogic(tr, true))
        .run();
      setMenu(null);
      return;
    }
    editor
      .chain()
      .focus()
      .insertContentAt(
        { from: menu.from, to: menu.to },
        option.partId
          ? [
              {
                type: "answerPart",
                attrs: { partId: option.partId, label: option.label },
              },
              { type: "text", text: " " },
            ]
          : [{ type: "text", text: `${option.value} ` }],
      )
      .command(({ tr }) => formatAnswerLogic(tr, true))
      .run();
  }

  useEffect(() => {
    if (!editor) return;
    editor.setOptions({
      editable: !disabled,
      editorProps: {
        attributes: {
          id,
          role: "combobox",
          "aria-label": "Answer logic",
          // Mantine checks the event target before our editor key handler runs.
          "data-mantine-stop-propagation": "true",
          "aria-autocomplete": "list",
          "aria-expanded": String(Boolean(menu)),
          "aria-controls": `${id}-suggestions`,
          "aria-describedby": `${id}-description${error ? ` ${id}-error` : ""}`,
          "aria-invalid": String(Boolean(error)),
          ...(menu && options.length
            ? { "aria-activedescendant": `${id}-option-${selected}` }
            : {}),
        },
        handleKeyDown: (_view, event) => {
          if (event.isComposing) return false;
          if (event.key === "Escape") {
            setMenu(null);
            event.stopPropagation();
            return true;
          }
          if (
            menu &&
            options.length &&
            (event.key === "ArrowDown" || event.key === "ArrowUp")
          ) {
            setActive(
              (selected + (event.key === "ArrowDown" ? 1 : -1) + options.length) %
                options.length,
            );
            return true;
          }
          if (event.key === "Enter") {
            if (menu && options[selected]) insert(options[selected]);
            return true;
          }
          return false;
        },
      },
    });
  });

  useEffect(() => {
    if (!menu) return;
    const option = document.getElementById(`${id}-option-${selected}`);
    const list = option?.parentElement;
    if (!option || !list) return;
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop;
    else if (
      option.offsetTop + option.offsetHeight >
      list.scrollTop + list.clientHeight
    ) {
      list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight;
    }
  }, [id, menu, selected]);

  return (
    <Input.Wrapper id={id} label="Answer Logic" withAsterisk error={error}>
      <div ref={wrapper} className={classes.wrapper}>
        <RichTextEditor
          editor={editor}
          className={classes.editor}
          data-error={Boolean(error)}
          withTypographyStyles={false}
          withCodeHighlightStyles={false}
        >
          <RichTextEditor.Content className={classes.content} />
        </RichTextEditor>
        {menu && !disabled && (
          <Paper
            withBorder
            shadow="md"
            radius="sm"
            className={classes.menu}
            style={{
              left: menu.left,
              top: menu.top,
              maxHeight: menu.maxHeight,
              transform: menu.above ? "translateY(-100%)" : undefined,
            }}
            id={`${id}-suggestions`}
            role="listbox"
            aria-label="Answer parts and logic operators"
            onMouseDown={(event) => event.preventDefault()}
          >
            {options.map((option, index) => (
              <UnstyledButton
                key={option.value}
                type="button"
                role="option"
                tabIndex={-1}
                id={`${id}-option-${index}`}
                aria-selected={index === selected}
                className={classes.option}
                data-active={index === selected}
                onClick={() => insert(option)}
              >
                <Text size="sm" fw={600}>
                  {option.label}
                </Text>
                <Text size="xs" c="dimmed" lineClamp={2}>
                  {option.description}
                </Text>
              </UnstyledButton>
            ))}
            {!options.length && (
              <Text size="sm" c="dimmed" p="sm">
                No matches. Try “Part A”, AND, OR, or ANY.
              </Text>
            )}
          </Paper>
        )}
      </div>
    </Input.Wrapper>
  );
}
