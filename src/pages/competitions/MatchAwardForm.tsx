import { Button, Group, NativeSelect, Stack, Text } from "@mantine/core";
import { useState, type ReactNode } from "react";
import type { ReviewedQuestions } from "@/api/competitions/media";

export function MatchAwardForm({
  draft,
  busy,
  save,
  children,
  totalsFirst = false,
}: {
  draft: ReviewedQuestions;
  busy: boolean;
  save: (awards: string[]) => Promise<void>;
  children: ReactNode;
  totalsFirst?: boolean;
}) {
  const [awards, setAwards] = useState<string[]>(() =>
    draft.questions.map((q) => (q.award === "unclear" ? "" : q.award)),
  );
  const options = [
    { value: "", label: "Choose an award" },
    { value: "team1", label: draft.teams[0] },
    { value: "team2", label: draft.teams[1] },
    { value: "none", label: "No point" },
  ];
  const fields = draft.questions.map((q, i) => (
    <NativeSelect
      key={i}
      label={`Question ${i + 1} · ${q.prompt ?? q.script?.text ?? "Question wording unclear"}`}
      data={options}
      value={awards[i]}
      disabled={busy}
      onChange={(e) => {
        const value = e.currentTarget.value;
        setAwards((current) => current.map((award, j) => (i === j ? value : award)));
      }}
    />
  ));
  const totals = draft.teams
    .map(
      (team, i) =>
        team + " " + awards.filter((a) => a === (i === 0 ? "team1" : "team2")).length,
    )
    .join(" · ");
  return (
    <Stack>
      {totalsFirst && (
        <Text fw={700} size="lg" aria-live="polite">
          Proposed score · {totals}
        </Text>
      )}
      <Text size="sm">
        Check the award for each question. Confirming finishes the match and replaces its
        official questions and score in the standings.
      </Text>
      {totalsFirst ? (
        <details open={draft.questions.some((q) => q.award === "unclear") || undefined}>
          <summary>
            Review {awards.length} question {awards.length === 1 ? "award" : "awards"}
          </summary>
          <Stack mt="sm">{fields}</Stack>
        </details>
      ) : (
        fields
      )}
      {totalsFirst && awards.includes("") && (
        <Text size="sm">
          Choose a team or no point for each unclear award before saving.
        </Text>
      )}
      {!totalsFirst && <Text fw={600}>{totals}</Text>}
      <Group justify="flex-end">
        {children}
        <Button
          loading={busy}
          disabled={!awards.length || awards.includes("")}
          onClick={() => void save(awards)}
        >
          {totalsFirst ? "Confirm and continue" : "Save official results"}
        </Button>
      </Group>
    </Stack>
  );
}
