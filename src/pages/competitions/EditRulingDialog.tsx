import {
  Alert,
  Button,
  Checkbox,
  Group,
  Modal,
  NativeSelect,
  Stack,
  Text,
} from "@mantine/core";
import { useRef, useState } from "react";

export type RulingChoice = "team1" | "team2" | "none";
export type RulingOccurrence = {
  label: string;
  current: RulingChoice | "";
  overruled: boolean;
};

type Props = {
  text: string;
  teams: [string, string];
  occurrences: RulingOccurrence[];
  save: (index: number, award: RulingChoice, overruled: boolean) => Promise<void>;
  close: () => void;
};

export function EditRulingDialog({ text, teams, occurrences, save, close }: Props) {
  const [index, setIndex] = useState(0);
  const [award, setAward] = useState(occurrences[0].current);
  const [overruled, setOverruled] = useState(occurrences[0].overruled);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const current = occurrences[index];
  const changed = award !== current.current || overruled !== current.overruled;
  return (
    <Modal
      opened
      centered
      title="Edit ruling"
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (!award || !changed || saving.current) return;
          saving.current = true;
          setBusy(true);
          setError("");
          try {
            await save(index, award, overruled);
            close();
          } catch (reason) {
            setError(
              reason instanceof Error ? reason.message : "Could not save the ruling.",
            );
          } finally {
            saving.current = false;
            setBusy(false);
          }
        }}
      >
        <Stack>
          <Text fw={600}>{text}</Text>
          {occurrences.length > 1 && (
            <NativeSelect
              label="Question occurrence"
              value={index}
              disabled={busy}
              data={occurrences.map((entry, i) => ({
                value: String(i),
                label: entry.label,
              }))}
              onChange={(event) => {
                const i = Number(event.currentTarget.value);
                setIndex(i);
                setAward(occurrences[i].current);
                setOverruled(occurrences[i].overruled);
                setError("");
              }}
            />
          )}
          <NativeSelect
            label="Award point to"
            disabled={busy}
            data-autofocus
            required
            value={award}
            data={[
              { value: "", label: "Choose an award", disabled: true },
              { value: "team1", label: teams[0] },
              { value: "team2", label: teams[1] },
              { value: "none", label: "No point awarded" },
            ]}
            onChange={(event) => setAward(event.currentTarget.value as RulingChoice)}
          />
          <Checkbox
            label="Mark as overruled after review"
            description="Leave unchecked for a silent clerical correction."
            checked={overruled}
            disabled={busy}
            onChange={(event) => setOverruled(event.currentTarget.checked)}
          />
          {error && (
            <Alert color="red" role="alert">
              {error}
            </Alert>
          )}
          <Group justify="flex-end">
            <Button variant="default" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" loading={busy} disabled={!award || !changed}>
              Save ruling
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
