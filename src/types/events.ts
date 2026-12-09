import type { MatchupRecord } from "./matchup";
import type { Question } from "./questions";

export type HostMatch = {
  id: string;
  name?: string;
  teams: [string, string];
  room: string;
  start: string;
  end: string;
  questionId: string;
  review?: MatchupRecord;
  questionIds?: string[];
  backupQuestionIds?: string[];
  round?: number;
  awards?: (string | null)[];
  status: "Scheduled" | "Live" | "Finished";
};

export type HostedEvent = {
  id: string;
  roundPlans?: Record<
    number,
    { planId: string; questionIds: string[]; backupQuestionIds?: string[] }
  >;
  roundCount?: number;
  roundNames?: Record<number, string>;
  name: string;
  date: string;
  venue: string;
  teams: string[];
  checkedInTeams?: string[];
  questions: (Question & { sourceId?: string | null })[];
  rooms: string[];
  matches: HostMatch[];
  decisionHistory?: { matchId: string; questionNumber: number; recordedAt: string }[];
};

export type EventDetails = Pick<HostedEvent, "name" | "date" | "venue">;

export type UpdateEvent = (change: () => Promise<unknown>) => Promise<boolean>;
