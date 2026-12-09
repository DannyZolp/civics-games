import { useCallback } from "react";
import { getSeason } from "@/api/competitions/seasons";
import { useQuery } from "./useQuery";

export function useSeason(id: string) {
  return useQuery(useCallback((signal: AbortSignal) => getSeason(id, signal), [id]));
}
