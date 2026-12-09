import { useState, type FormEvent } from "react";
import {
  Button,
  Group,
  Modal,
  NumberInput,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import {
  generateRoundMatchups,
  regenerateRoundMatchups,
  setRoundRules,
} from "@/api/events/events";
import type { HostedEvent, RoundRules, UpdateEvent } from "@/types/events";

const defaultRules: RoundRules = { type: "random", advancePercent: 0, continueTo: null };

export function EventRoundRules({
  event,
  round,
  update,
  canGenerate,
}: {
  event: HostedEvent;
  round: number;
  update: UpdateEvent;
  canGenerate: boolean;
}) {
  const current = event.roundRules?.[round] ?? defaultRules;
  const [draft, setDraft] = useState<{
    original: RoundRules;
    values: Omit<RoundRules, "advancePercent"> & { advancePercent: string | number };
  } | null>(null);
  const [generation, setGeneration] = useState<{
    version: string | null;
    requestId: string;
  } | null>(null);
  const [firstStart, setFirstStart] = useState("");
  const [duration, setDuration] = useState<number | string>(30);
  const values = draft?.values ?? current;
  const generated = event.roundGenerated?.[round] === true;
  const regeneration = event.roundRegeneration?.[round];
  const available = generated
    ? Boolean(regeneration && !regeneration.blocked)
    : canGenerate;
  const action = generated ? "Regenerate matchups" : "Generate matchups";
  const hasMatches = (number: number) =>
    event.roundGenerated?.[number] ||
    event.matches.some((match) => (match.round ?? 1) === number);
  const advancementLocked = current.continueTo !== null && hasMatches(current.continueTo);
  const laterRounds = Array.from(
    { length: (event.roundCount ?? 1) - round },
    (_, i) => i + round + 1,
  );
  const percent = values.advancePercent;
  const hasDestination = values.continueTo !== null;
  const valid =
    typeof percent === "number" &&
    percent >= 0 &&
    percent <= 100 &&
    (hasDestination ? percent > 0 : percent === 0);
  const changed =
    values.type !== current.type ||
    percent !== current.advancePercent ||
    values.continueTo !== current.continueTo;

  const validDuration =
    typeof duration === "number" &&
    Number.isInteger(duration) &&
    duration >= 1 &&
    duration <= 1439;

  function edit(changes: Partial<typeof values>) {
    setDraft({ original: draft?.original ?? current, values: { ...values, ...changes } });
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (
      draft &&
      valid &&
      changed &&
      (await update(() =>
        setRoundRules(event.id, round, draft.original, {
          ...values,
          advancePercent: percent,
        }),
      ))
    )
      setDraft(null);
  }

  return (
    <>
      <form onSubmit={save}>
        <Stack gap="sm">
          <Select
            label="Round type"
            allowDeselect={false}
            disabled={generated}
            data={[
              { value: "random", label: "Random" },
              { value: "playoff", label: "Playoff" },
            ]}
            value={values.type}
            onChange={(type) => {
              if (type === "random" || type === "playoff") edit({ type });
            }}
          />
          <SimpleGrid cols={{ base: 1, xs: 2 }}>
            <NumberInput
              label="Percentage of teams that continue"
              min={0}
              max={100}
              decimalScale={2}
              error={
                hasDestination && percent === 0 && "Enter a percentage greater than zero."
              }
              suffix="%"
              disabled={!laterRounds.length || advancementLocked}
              value={percent}
              onChange={(advancePercent) =>
                edit({
                  advancePercent,
                  continueTo: advancePercent === 0 ? null : values.continueTo,
                })
              }
            />
            <Select
              label="Continue to..."
              placeholder={laterRounds.length ? "Choose a later round" : "Final round"}
              disabled={!laterRounds.length || advancementLocked}
              clearable
              error={
                typeof percent === "number" &&
                percent > 0 &&
                !hasDestination &&
                "Choose the round these teams will advance to."
              }
              data={laterRounds.map((number) => ({
                value: String(number),
                label: event.roundNames?.[number] ?? `Round ${number}`,
                disabled: Boolean(hasMatches(number)),
              }))}
              value={values.continueTo === null ? null : String(values.continueTo)}
              onChange={(selected) =>
                edit({
                  continueTo: selected ? Number(selected) : null,
                  advancePercent: selected ? percent : 0,
                })
              }
            />
          </SimpleGrid>
          {draft && (
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setDraft(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!valid || !changed}>
                Save round settings
              </Button>
            </Group>
          )}
        </Stack>
      </form>
      <Group>
        <Button
          variant="light"
          disabled={!available || changed}
          onClick={() =>
            setGeneration({
              version: regeneration?.version ?? null,
              requestId: crypto.randomUUID(),
            })
          }
        >
          {action}
        </Button>
      </Group>
      {generated && regeneration?.blocked && (
        <Text size="sm" c="dimmed">
          {regeneration.blocked}
        </Text>
      )}
      <Modal
        opened={generation !== null}
        onClose={() => setGeneration(null)}
        title={`${generation?.version ? "Regenerate" : "Generate"} round ${round} matchups`}
        centered
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              generation &&
              available &&
              firstStart &&
              validDuration &&
              (await update(() =>
                generation.version
                  ? regenerateRoundMatchups(
                      event.id,
                      round,
                      firstStart,
                      duration,
                      generation.version,
                      generation.requestId,
                    )
                  : generateRoundMatchups(event.id, round, firstStart, duration),
              ))
            )
              setGeneration(null);
          }}
        >
          <Stack>
            {generation?.version && (
              <Text size="sm">
                Replace this round’s scheduled matchups and bye using the current eligible
                teams and round script.
              </Text>
            )}
            <TextInput
              label="First matchup start time"
              type="time"
              required
              value={firstStart}
              onChange={(e) => setFirstStart(e.currentTarget.value)}
            />
            <NumberInput
              label="Matchup duration (minutes)"
              required
              min={1}
              max={1439}
              allowDecimal={false}
              value={duration}
              onChange={setDuration}
            />
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setGeneration(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={!available || !firstStart || !validDuration}
              >
                {action}
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
    </>
  );
}
