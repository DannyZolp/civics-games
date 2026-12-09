import { useId, useState, type ReactNode } from "react";
import {
  ActionIcon,
  Checkbox,
  Collapse,
  Group,
  Menu,
  Table,
  Text,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { IconCopy, IconDots, IconLock, IconTrash, IconWorld } from "@tabler/icons-react";
import { Link } from "wouter";
import type { Question } from "@/types/questions";
import { QuestionDifficulty } from "@/components/QuestionDifficulty";
import { QuestionPreview } from "./QuestionPreview";
import classes from "./questions.module.css";

export type ScriptSelection = {
  ids: string[];
  busy: boolean;
  onChange: (id: string, checked: boolean) => void;
};

export function QuestionBankRow({
  question,
  topic,
  selection,
  questionHref,
  openQuestion,
}: {
  question: Question;
  topic: ReactNode;
  selection?: ScriptSelection;
  questionHref: (...segments: string[]) => string;
  openQuestion: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const previewId = useId();
  return (
    <>
      <Table.Tr
        className={classes.questionRow}
        onClick={(event) => {
          if (
            event.target instanceof Element &&
            !event.target.closest("a, button, input, label")
          ) {
            if (selection) setExpanded(!expanded);
            else openQuestion();
          }
        }}
      >
        {selection && (
          <Table.Td>
            <Checkbox
              aria-label={`Include ${question.text} in script`}
              checked={selection.ids.includes(question.id)}
              disabled={selection.busy}
              onChange={(event) =>
                selection.onChange(question.id, event.currentTarget.checked)
              }
            />
          </Table.Td>
        )}
        <Table.Td>
          <Tooltip label={question.public ? "Public" : "Private"}>
            <span
              role="img"
              aria-label={question.public ? "Public" : "Private"}
              style={{
                display: "inline-flex",
                verticalAlign: "middle",
                color: question.public
                  ? "var(--mantine-color-teal-6)"
                  : "var(--mantine-color-dimmed)",
              }}
            >
              {question.public ? (
                <IconWorld size={18} aria-hidden="true" />
              ) : (
                <IconLock size={18} aria-hidden="true" />
              )}
            </span>
          </Tooltip>
        </Table.Td>
        <Table.Td>
          <Text size="sm" fw={500}>
            {selection ? (
              <UnstyledButton
                className={classes.questionText}
                aria-expanded={expanded}
                aria-controls={previewId}
                onClick={() => setExpanded(!expanded)}
              >
                {question.text}
              </UnstyledButton>
            ) : (
              <Link className={classes.questionText} href={questionHref(question.id)}>
                {question.text}
              </Link>
            )}
          </Text>
        </Table.Td>
        <Table.Td>
          <Text size="sm" truncate="end">
            {question.answer_parts.map((part) => part.text).join("; ") || "No answers"}
          </Text>
        </Table.Td>
        <Table.Td>{topic}</Table.Td>
        <Table.Td>
          <QuestionDifficulty level={question.internalDifficulty} />
        </Table.Td>
        {!selection && (
          <Table.Td onClick={(event) => event.stopPropagation()}>
            <Group justify="flex-end" gap="xs" wrap="nowrap">
              <Menu position="bottom-end" withinPortal>
                <Menu.Target>
                  <ActionIcon
                    className={classes.questionActions}
                    variant="subtle"
                    size="sm"
                    color="gray"
                    aria-label={`Actions for ${question.text}`}
                    style={{ flexShrink: 0 }}
                  >
                    <IconDots size={18} aria-hidden="true" />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item
                    leftSection={<IconCopy size={16} aria-hidden="true" />}
                    component={Link}
                    href={questionHref(question.id, "duplicate")}
                  >
                    Duplicate
                  </Menu.Item>
                  <Menu.Divider />
                  <Menu.Item
                    color="red"
                    leftSection={<IconTrash size={16} aria-hidden="true" />}
                    component={Link}
                    href={questionHref(question.id, "delete")}
                  >
                    Delete
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            </Group>
          </Table.Td>
        )}
      </Table.Tr>

      {selection && (
        <Table.Tr aria-hidden={expanded ? undefined : true} style={{ border: 0 }}>
          <Table.Td id={previewId} colSpan={6} p={0} style={{ border: 0 }}>
            <Collapse expanded={expanded} keepMounted={false}>
              <QuestionPreview question={question} />
            </Collapse>
          </Table.Td>
        </Table.Tr>
      )}
    </>
  );
}
