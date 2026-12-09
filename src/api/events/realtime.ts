import { database } from "../client";

type Source = {
  table: string;
  column?: string;
  ids?: string[];
  // DELETE payloads expose primary keys even when a row filter cannot be applied.
  deleteColumn?: string;
  deleteIds?: string[];
};

function watch(name: string, sources: Source[], refresh: () => Promise<void>) {
  const client = database();
  const channel = client.channel(name + "-" + crypto.randomUUID());
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let fallback: ReturnType<typeof setInterval> | undefined;
  const changed = () => {
    if (closed || timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      void refresh();
    }, 60);
  };
  for (const { table, column, ids, deleteColumn = column, deleteIds = ids } of sources) {
    const binding = { schema: "public", table };
    if (!ids || !column) {
      channel.on("postgres_changes", { ...binding, event: "*" }, changed);
      continue;
    }
    if (!ids.length) continue;
    // Postgres Changes accepts at most 100 values in an IN filter.
    for (let start = 0; start < ids.length; start += 100) {
      const chunk = ids.slice(start, start + 100);
      const filter =
        chunk.length === 1
          ? column + "=eq." + chunk[0]
          : column + "=in.(" + chunk.join(",") + ")";
      channel.on("postgres_changes", { ...binding, event: "INSERT", filter }, changed);
      channel.on("postgres_changes", { ...binding, event: "UPDATE", filter }, changed);
    }
    channel.on("postgres_changes", { ...binding, event: "DELETE" }, (payload) => {
      const key = deleteColumn && payload.old[deleteColumn];
      if (key === undefined || !deleteIds || deleteIds.includes(String(key))) changed();
    });
  }
  channel.subscribe((status) => {
    if (closed) return;
    if (status === "SUBSCRIBED") {
      clearInterval(fallback);
      fallback = undefined;
      changed(); // Cover changes between the initial read and joining (or rejoining).
    } else if (!fallback) {
      fallback = setInterval(() => {
        if (document.visibilityState === "visible") changed();
      }, 10_000);
    }
  });
  return () => {
    closed = true;
    clearTimeout(timer);
    clearInterval(fallback);
    void client.removeChannel(channel);
  };
}

export function watchEventList(refresh: () => Promise<void>) {
  return watch(
    "event-list",
    [
      "events",
      "event_rounds",
      "event_teams",
      "matchups",
      "matchup_decisions",
      "teams",
      "event_rooms",
      "competition_results",
      "competitions",
    ].map((table) => ({ table })),
    refresh,
  );
}

export function watchEvent(
  eventId: string,
  matchIds: string[],
  refresh: () => Promise<void>,
) {
  const ids = [eventId];
  return watch(
    "event-" + eventId,
    [
      { table: "events", column: "id", ids },
      ...["event_rounds", "event_teams", "event_rooms", "event_questions"].map(
        (table) => ({
          table,
          column: "event_id",
          ids,
        }),
      ),
      {
        table: "matchups",
        column: "event_id",
        ids,
        deleteColumn: "id",
        deleteIds: matchIds,
      },
      ...[
        "matchup_questions",
        "matchup_decisions",
        "matchup_recordings",
        "answer_attempts",
      ].map((table) => ({
        table,
        column: "matchup_id",
        ids: matchIds,
      })),
      { table: "teams" },
    ],
    refresh,
  );
}

export function watchMatchup(
  eventId: string,
  matchId: string,
  refresh: () => Promise<void>,
) {
  return watch(
    "matchup-" + matchId,
    [
      { table: "events", column: "id", ids: [eventId] },
      { table: "matchups", column: "id", ids: [matchId] },
      { table: "matchup_questions", column: "matchup_id", ids: [matchId] },
      { table: "matchup_decisions", column: "matchup_id", ids: [matchId] },
      ...["event_rooms", "event_questions"].map((table) => ({
        table,
        column: "event_id",
        ids: [eventId],
      })),
      { table: "teams" },
    ],
    refresh,
  );
}
