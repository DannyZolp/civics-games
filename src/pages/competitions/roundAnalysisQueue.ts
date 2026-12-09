import {
  analyzeMatch,
  getMatchAnalysis,
  type MatchAnalysisReview,
} from "@/api/competitions/media";

export type RoundMatch = { id: string; label: string };
type Task = { match: RoundMatch; needsAnalysis: boolean };
export type PreparedMatch = {
  match: RoundMatch;
  draft: NonNullable<MatchAnalysisReview["analysis"]>;
  resultVersion: string;
};
type FailedMatch = Task & { error: string };
export type RoundProgress = {
  ready: PreparedMatch[];
  failed: FailedMatch[];
  confirmed: number;
  skipped: number;
};

// Start the whole round independently of review speed. Append completed drafts in
// arrival order so an out-of-order response never interrupts an open review.
export class RoundAnalysisQueue {
  private pending: Task[];
  private running = 0;
  private controller = new AbortController();
  private state: RoundProgress = { ready: [], failed: [], confirmed: 0, skipped: 0 };
  private onChange: (state: RoundProgress) => void;

  constructor(matches: RoundMatch[], onChange: (state: RoundProgress) => void) {
    this.pending = matches.map((match) => ({ match, needsAnalysis: true }));
    this.onChange = onChange;
  }

  start() {
    this.publish({});
    this.fill();
  }

  stop() {
    this.controller.abort();
    this.pending = [];
  }

  finish(entry: PreparedMatch, confirmed: boolean) {
    if (this.state.ready[0] !== entry) return;
    this.publish({
      ready: this.state.ready.slice(1),
      confirmed: this.state.confirmed + Number(confirmed),
      skipped: this.state.skipped + Number(!confirmed),
    });
  }

  reload(entry: PreparedMatch) {
    if (this.state.ready[0] !== entry) return;
    this.pending.unshift({ match: entry.match, needsAnalysis: false });
    this.publish({ ready: this.state.ready.slice(1) });
    this.fill();
  }

  resolveFailure(entry: FailedMatch, retry: boolean) {
    if (!this.state.failed.includes(entry)) return;
    if (retry) this.pending.unshift(entry);
    this.publish({
      failed: this.state.failed.filter((item) => item !== entry),
      skipped: this.state.skipped + Number(!retry),
    });
    this.fill();
  }

  private publish(changes: Partial<RoundProgress>) {
    if (this.controller.signal.aborted) return;
    this.state = { ...this.state, ...changes };
    this.onChange(this.state);
  }

  private fill() {
    while (!this.controller.signal.aborted && this.running < 3 && this.pending.length) {
      const task = this.pending.shift()!;
      this.running++;
      void this.prepare(task).finally(() => {
        this.running--;
        this.fill();
      });
    }
  }

  private async prepare({ match, needsAnalysis }: Task) {
    const { signal } = this.controller;
    try {
      if (needsAnalysis) {
        await analyzeMatch(match.id, signal);
        needsAnalysis = false;
      }
      signal.throwIfAborted();
      const { analysis, resultVersion, official } = await getMatchAnalysis(
        match.id,
        signal,
      );
      if (
        !analysis ||
        analysis.outdated ||
        !analysis.questions.length ||
        analysis.revision === official?.revision
      ) {
        needsAnalysis = true;
        if (analysis?.revision && analysis.revision === official?.revision)
          throw new Error("This draft has already been confirmed.");
        if (analysis && !analysis.questions.length)
          throw new Error("No competition questions were identified in this matchup.");
        throw new Error(
          "The analysis is missing or outdated. Analyze this matchup again.",
        );
      }
      this.publish({
        ready: [...this.state.ready, { match, draft: analysis, resultVersion }],
      });
    } catch (error) {
      this.publish({
        failed: [
          ...this.state.failed,
          {
            match,
            needsAnalysis,
            error:
              error instanceof Error ? error.message : "Could not prepare this matchup.",
          },
        ],
      });
    }
  }
}
