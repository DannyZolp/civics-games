import { database, result } from "./client";
import { rows } from "./rows";

export type School = { id: string; name: string };
export type Placement = {
  seasonId: string | null;
  seasonName: string | null;
  eventId: string | null;
  eventName: string | null;
};
export type SchoolTeam = { id: string; name: string; placements: Placement[] };

export function listSchools(signal: AbortSignal) {
  return rows<School & { teams: { count: number }[] }>(
    "schools",
    "id,name,teams(count)",
    "name",
    signal,
  );
}

export async function getSchool(id: string, signal: AbortSignal) {
  const [[school], teams] = await Promise.all([
    rows<School>("schools", "id,name", "id", signal, id),
    rows<SchoolTeam>("school_teams", "id,name,placements", "id", signal, id, "school_id"),
  ]);
  return { school, teams };
}

export async function teamChoices(signal: AbortSignal) {
  const [teams, seasons, events] = await Promise.all([
    rows<{ id: string; name: string; school_id: string | null }>(
      "teams",
      "id,name,school_id",
      "name",
      signal,
    ),
    rows<School>("competitions", "id,name", "name", signal),
    rows<{
      id: string;
      name: string;
      date: string;
      competition_results: { event_id: string } | null;
    }>("events", "id,name,date,competition_results(event_id)", "id", signal),
  ]);
  return {
    teams,
    seasons,
    events: events
      .filter((event) => !event.competition_results)
      .sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export async function saveSchool(name: string, school?: School) {
  const table = database().from("schools");
  const values = { name: name.trim() };
  const query = school
    ? table.update(values).eq("id", school.id).eq("name", school.name)
    : table.insert(values);
  const row = await result(query.select("id").single());
  return String(row!.id);
}

export function deleteSchool(school: School) {
  return result(
    database()
      .from("schools")
      .delete()
      .eq("id", school.id)
      .eq("name", school.name)
      .select("id")
      .single(),
  );
}

export function addSchoolTeam(
  schoolId: string,
  existingTeam: string | null,
  eventId: string | null,
  seasonId: string | null,
) {
  return result(
    database().rpc("add_school_team", {
      target_school: schoolId,
      existing_team: existingTeam,
      target_event: eventId,
      target_season: seasonId,
    }),
  );
}

export function unlinkSchoolTeam(schoolId: string, teamId: string) {
  return result(
    database()
      .from("teams")
      .update({ school_id: null })
      .eq("id", teamId)
      .eq("school_id", schoolId)
      .select("id")
      .single(),
  );
}
