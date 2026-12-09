type Answer = {
  team: 0 | 1;
  speaker: string;
  text: string;
  correct: boolean;
};

export type MatchupRecord = {
  recording: null | { kind: "audio" | "video"; src: string; captions?: string };
  questions: { start: number | null; text: string; attempts: Answer[] }[];
};
