import { Rating, Tooltip } from "@mantine/core";
import { questionLevels, type Question } from "@/types/questions";

const labels = { low: "Low", medium: "Medium", hard: "Hard" };

export function QuestionDifficulty({ level }: { level: Question["internalDifficulty"] }) {
  const label = `Difficulty: ${labels[level]}`;
  return (
    <Tooltip label={label} events={{ hover: true, focus: true, touch: true }}>
      <Rating
        count={questionLevels.length}
        size="xs"
        value={questionLevels.indexOf(level) + 1}
        readOnly
        role="img"
        aria-label={label}
        tabIndex={0}
      />
    </Tooltip>
  );
}
