import { database, result } from "../client";

export type MatchRecordingLink = {
  matchId: string;
  src: string;
  kind: "audio" | "video";
  teams: string[];
  round: number;
};

export async function listMatchRecordingLinks(eventId: string, signal: AbortSignal) {
  return (await result(
    database()
      .rpc("list_match_recording_links", { target_event: eventId })
      .abortSignal(signal),
  )) as MatchRecordingLink[];
}

export function removeMatchRecordingLink(eventId: string, link: MatchRecordingLink) {
  return result(
    database().rpc("remove_match_recording_link", {
      target_event: eventId,
      target_match: link.matchId,
      expected_src: link.src,
    }),
  );
}
