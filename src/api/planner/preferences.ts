import { database, result } from "../client";

export async function getExpandedFolders(signal: AbortSignal): Promise<string[]> {
  const pref = await result(
    database()
      .from("planner_preferences")
      .select("expanded")
      .abortSignal(signal)
      .maybeSingle(),
  );
  return pref?.expanded ?? [];
}
export function saveExpandedFolders(expanded: string[]) {
  return result(
    database()
      .from("planner_preferences")
      .upsert({ expanded }, { onConflict: "user_id" }),
  );
}
