import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { browserFixture } from "./browser-fixture.mjs";

test("a blocked season links to the affected event so the organizer can remove the last external recording", async (t) => {
  const mount = await browserFixture(
    "season-media-guard",
    `
    import { createRoot } from "react-dom/client";
    import { MantineProvider } from "@mantine/core";
    import "@mantine/core/styles.css";
    import { Route } from "wouter";
    import { Competitions } from "./src/pages/competitions/Competitions";
    import { CompetitionEvent } from "./src/pages/competitions/CompetitionEvent";
    createRoot(document.getElementById("app")).render(<MantineProvider>
      <Route path="/competitions" component={Competitions}/>
      <Route path="/competitions/:season/:event">{({season,event}) => <CompetitionEvent season={season} slug={event}/>}</Route>
    </MantineProvider>);
  `,
  );
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const season = { id: crypto.randomUUID(), name: "Past season" };
  const event = { id: crypto.randomUUID(), name: "Finals" };
  let seasons = [season];
  const recording = {
    matchId: crypto.randomUUID(),
    src: "https://media.example/review.mp3",
    kind: "audio",
    teams: ["East", "West"],
    round: 3,
  };
  let links = [recording];
  await page.route("https://app.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
  );
  await page.route("**/rest/v1/competitions?*", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: seasons });
    assert.equal(route.request().method(), "DELETE");
    assert.equal(
      new URL(route.request().url()).searchParams.get("id"),
      "eq." + season.id,
    );
    if (links.length)
      return route.fulfill({
        status: 409,
        json: {
          code: "23503",
          message: "Season contains linked media.",
          details: JSON.stringify([event]),
        },
      });
    seasons = [];
    return route.fulfill({ status: 204, body: "" });
  });
  await page.route("**/rest/v1/competition_results?*", (route) =>
    route.fulfill({
      json: [
        {
          competition_id: season.id,
          event_snapshot: {
            ...event,
            date: "2025-01-01",
            roundCount: 0,
            matches: [],
            teams: [],
          },
        },
      ],
    }),
  );
  await page.route("**/functions/v1/event-media", (route) =>
    route.fulfill({ json: { clips: [], unavailable: 0 } }),
  );
  await page.route("**/rpc/list_match_recording_links", (route) => {
    assert.deepEqual(route.request().postDataJSON(), { target_event: event.id });
    return route.fulfill({ json: links });
  });
  await page.route("**/rpc/remove_match_recording_link", (route) => {
    assert.deepEqual(route.request().postDataJSON(), {
      target_event: event.id,
      target_match: recording.matchId,
      expected_src: recording.src,
    });
    links = [];
    return route.fulfill({ status: 204, body: "" });
  });

  async function confirmDeleteSeason() {
    const table = page.getByRole("table", { name: "Past Seasons" });
    await table.getByRole("columnheader", { name: "Season", exact: true }).waitFor();
    const row = table
      .getByRole("row")
      .filter({ has: page.getByRole("link", { name: "Past season", exact: true }) });
    await row.getByRole("button", { name: "Actions for Past season" }).click();
    await page.getByRole("menuitem", { name: "Delete season" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete season" }).click();
  }
  await page.goto("https://app.test/competitions");
  await mount(page);
  await confirmDeleteSeason();
  await page.getByRole("alert").getByRole("link", { name: "Finals media" }).click();
  const media = page.getByRole("tabpanel", { name: "Media" });
  await media.getByText("Round 3 · East vs. West").waitFor();
  await media.getByText(recording.src).waitFor();
  await media.getByRole("button", { name: "Remove link" }).click();
  await media.getByRole("button", { name: "Cancel" }).click();
  assert.equal(links.length, 1);
  await media.getByRole("button", { name: "Remove link" }).click();
  await media.getByRole("button", { name: "Confirm removal" }).click();
  await media.getByText(recording.src).waitFor({ state: "detached" });
  await page.goBack();
  await confirmDeleteSeason();
  await page.getByText("No past seasons yet.").waitFor();
});
