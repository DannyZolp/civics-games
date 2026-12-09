import { useState } from "react";
import { Button, Group, Modal, Stack, Textarea, TextInput } from "@mantine/core";

type Props = {
  importing?: boolean;
  onClose: () => void;
  onSave: (name: string, text: string) => Promise<void>;
};

export function PlanDetailsForm({ importing, onClose, onSave }: Props) {
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const valid = name.trim() && (!importing || text.trim());
  const title = importing ? "Import script" : "New round script";

  return (
    <Modal
      opened
      onClose={saving ? () => {} : onClose}
      title={title}
      size={importing ? "lg" : "md"}
      centered
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (!valid || saving) return;
          setSaving(true);
          try {
            await onSave(name.trim(), text);
          } finally {
            setSaving(false);
          }
        }}
      >
        <Stack>
          <TextInput
            label="Script name"
            required
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            data-autofocus
          />
          {importing && (
            <Textarea
              label="Script text"
              required
              autosize
              minRows={8}
              maxRows={16}
              value={text}
              onChange={(event) => setText(event.currentTarget.value)}
            />
          )}
          <Group justify="flex-end">
            <Button type="button" variant="default" disabled={saving} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={saving} disabled={!valid}>
              {importing ? "Review questions" : "Create script"}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
