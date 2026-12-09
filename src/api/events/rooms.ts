import { database, result } from "../client";

export function addRoom(eventId: string, name: string) {
  return result(database().from("event_rooms").insert({ event_id: eventId, name }));
}
export function removeRoom(eventId: string, name: string) {
  return result(
    database().from("event_rooms").delete().eq("event_id", eventId).eq("name", name),
  );
}
