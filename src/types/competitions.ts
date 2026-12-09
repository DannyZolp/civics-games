import type { HostedEvent, HostMatch } from "./events";

type Schedule = [string, string][][];

export type CompetitionEventResult = {
  slug: string;
  name: string;
  date: string;
  asked: number;
  correct: number;
  rounds: Schedule;
  hosted: { event: HostedEvent; rounds: HostMatch[][] };
};

export type Competition = { id: string; name: string; events: CompetitionEventResult[] };
