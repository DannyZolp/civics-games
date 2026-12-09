import type { AnalyzedQuestion } from "../../../supabase/functions/analyze-match/analysis";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { database, result } from "../client";

export type RecordingMatchup = {
  team1: string;
  team2: string;
  start_ms: number;
  end_ms: number;
};
export type RoundBounds = {
  name: string;
  start_ms: number;
  end_ms: number;
  matchups?: RecordingMatchup[];
};
export type RoundDraft = {
  revision: string;
  rounds: (RoundBounds & {
    matchups: RecordingMatchup[];
    firstText: string;
    lastText: string;
  })[];
};

export type EventClip = {
  id: string;
  part: number;
  name?: string;
  duration?: number;
  hasTranscript: boolean;
  approvedRounds?: RoundBounds[];
  roundsCreated?: boolean;
  status: "ready" | "processing" | "failed" | "pending" | "unavailable";
};

async function mediaRequest<T>(
  name: string,
  body: Record<string, string>,
  signal?: AbortSignal,
) {
  const { data, error } = await database().functions.invoke<T>(name, { body, signal });
  signal?.throwIfAborted();
  if (error instanceof FunctionsHttpError) {
    const body = await error.context.json().catch(() => null);
    throw new Error(body?.error || "Could not load event media.");
  }
  if (error || !data) throw new Error("Could not reach the event media service.");
  return data;
}

export function listEventMedia(eventId: string, signal: AbortSignal) {
  return mediaRequest<{ clips: EventClip[]; unavailable: number }>(
    "event-media",
    { eventId },
    signal,
  );
}

export function deleteEventMedia(eventId: string, videoId: string) {
  return mediaRequest<{ deleted: true }>("event-media", {
    eventId,
    videoId,
    action: "delete",
  });
}

export function getRecordingPlayer(eventId: string, clipId: string, signal: AbortSignal) {
  return mediaRequest<{ playerUrl: string }>(
    "event-media",
    { eventId, videoId: clipId },
    signal,
  );
}

export function parseRecording(videoId: string, signal: AbortSignal) {
  return mediaRequest<RoundDraft>("parse-event-video", { videoId }, signal);
}

export function createRecordingRounds(
  videoId: string,
  revision: string,
  rounds: RoundBounds[],
) {
  return result(
    database().rpc("create_event_video_rounds", {
      video_id: videoId,
      source_revision: revision,
      rounds: rounds.map(({ name, start_ms, end_ms, matchups }) => ({
        name,
        start_ms,
        end_ms,
        matchups,
      })),
    }),
  );
}

export type MatchRecording = Pick<EventClip, "id" | "part"> & {
  playable: boolean;
  startMs: number;
  endMs: number;
  lines: { number: number; startMs: number; text: string }[];
};

// Snapshot-only matches have display IDs and cannot be linked to recording parts.
export function supportsMatchRecordings(matchId: string) {
  return /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(matchId);
}

export async function getMatchTranscription(
  eventId: string,
  matchId: string,
  signal: AbortSignal,
): Promise<MatchRecording[]> {
  if (!supportsMatchRecordings(matchId)) return [];
  return (await result(
    database()
      .rpc("matchup_transcription", {
        target_event: eventId,
        target_match: matchId,
      })
      .abortSignal(signal),
  )) as MatchRecording[];
}

export type ReviewedQuestions = {
  revision: string;
  teams: [string, string];
  questions: AnalyzedQuestion[];
};

export type MatchAnalysisReview = {
  resultVersion: string;
  official: (ReviewedQuestions & { confirmedAt: string }) | null;
  hasScript: boolean;
  hasTranscript: boolean;
  analysis: (ReviewedQuestions & { analyzedAt: string; outdated: boolean }) | null;
};

export async function getMatchAnalysis(matchId: string, signal: AbortSignal) {
  return (await result(
    database()
      .rpc("match_analysis_review", { target_match: matchId })
      .abortSignal(signal),
  )) as MatchAnalysisReview;
}

export function analyzeMatch(matchId: string, signal?: AbortSignal) {
  return mediaRequest<{ questionCount: number }>("analyze-match", { matchId }, signal);
}

export function confirmMatchAnalysis(
  matchId: string,
  revision: string,
  previousResults: string,
  awards: string[],
) {
  return result(
    database().rpc("confirm_match_analysis", {
      target_match: matchId,
      expected_revision: revision,
      previous_results: previousResults,
      awards,
    }),
  );
}
