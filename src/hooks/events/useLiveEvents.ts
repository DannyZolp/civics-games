import { useCallback, useEffect } from "react";
import { getEvent } from "@/api/events/events";
import { listEventDirectory } from "@/api/events/directory";
import { getMatchup } from "@/api/events/matchups";
import { watchEvent, watchEventList, watchMatchup } from "@/api/events/realtime";
import { useQuery } from "../useQuery";

export function useLiveEventList() {
  const query = useQuery(listEventDirectory);
  const { refresh } = query;
  useEffect(() => watchEventList(refresh), [refresh]);
  return query;
}

export function useLiveEvent(id: string) {
  const query = useQuery(
    useCallback((signal: AbortSignal) => getEvent(id, signal), [id]),
  );
  const { refresh } = query;
  const matchIds = query.data?.matches
    .map((match) => match.id)
    .sort()
    .join(",");
  useEffect(() => {
    if (matchIds !== undefined)
      return watchEvent(id, matchIds ? matchIds.split(",") : [], refresh);
  }, [id, matchIds, refresh]);
  return query;
}

export function useLiveMatchup(eventId: string, matchId: string) {
  const query = useQuery(
    useCallback(
      (signal: AbortSignal) => getMatchup(eventId, matchId, signal),
      [eventId, matchId],
    ),
  );
  const { refresh } = query;
  const found = Boolean(query.data?.match);
  useEffect(() => {
    if (found) return watchMatchup(eventId, matchId, refresh);
  }, [found, eventId, matchId, refresh]);
  return query;
}
