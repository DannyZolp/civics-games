import { Button, Input } from "@mantine/core";
import { IconLock, IconWorld } from "@tabler/icons-react";

type Props = {
  id: string;
  isPublic: boolean;
  error?: string;
  onToggle: () => void;
};

export function QuestionVisibilityButton({ id, isPublic, error, onToggle }: Props) {
  const Icon = isPublic ? IconWorld : IconLock;
  return (
    <Input.Wrapper id={id} error={error} mr="auto">
      <Button
        id={id}
        type="button"
        variant="outline"
        color={error ? "red" : isPublic ? "teal.6" : "var(--mantine-color-dimmed)"}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        aria-pressed={isPublic}
        onClick={onToggle}
        leftSection={<Icon size={18} aria-hidden="true" />}
      >
        {isPublic ? "Public" : "Private"}
      </Button>
    </Input.Wrapper>
  );
}
