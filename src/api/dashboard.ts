import { database, result } from "./client";

type UpcomingEvent = { id: string; name: string; date: string; venue: string | null };

export async function questionCount(signal: AbortSignal) {
  const { count, error } = await database()
    .from("questions")
    .select("id", { count: "exact", head: true })
    .abortSignal(signal);
  if (error) throw new Error(error.message);
  if (count === null) throw new Error("Unable to count questions.");
  return count;
}

export async function upcomingEvents(today: string, signal: AbortSignal) {
  const events = await result(
    database()
      .from("events")
      .select("id,name,date,venue")
      .gte("date", today)
      .order("date")
      .order("name")
      .order("id")
      .limit(5)
      .abortSignal(signal)
      .returns<UpcomingEvent[]>(),
  );
  return events ?? [];
}
