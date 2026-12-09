import { database, result } from "../client";
import { rows } from "../rows";

export function listTeams(signal: AbortSignal) {
  return rows<{ id: string; name: string }>("teams", "id,name", "name", signal);
}
export async function checkInTeam(eventId: string, name: string, present: boolean) {
  const team = await result(
    database().from("teams").select("id").eq("name", name).single(),
  );
  if (!team) throw new Error("Team not found.");
  return result(
    database()
      .from("event_teams")
      .update({ checked_in: present })
      .eq("event_id", eventId)
      .eq("team_id", team.id)
      .select("team_id")
      .single(),
  );
}
export function setRoster(eventId: string, names: string[], previous: string[]) {
  return result(database().rpc("set_event_roster", { target: eventId, names, previous }));
}

export function renameRosterTeam(eventId: string, original: string, name: string) {
  return result(
    database().rpc("rename_roster_team", {
      target: eventId,
      original,
      replacement: name,
    }),
  );
}
