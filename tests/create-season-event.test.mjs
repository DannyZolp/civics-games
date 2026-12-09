import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { browserFixture } from "./browser-fixture.mjs";

test("creates a past-season event without files and plays media added externally", async (t) => {
  const mount = await browserFixture(
    "create-season-event",
    `
    import { createRoot } from "react-dom/client";
    import { MantineProvider } from "@mantine/core";
    import { Notifications } from "@mantine/notifications";
    import "@mantine/core/styles.css";
    import "@mantine/notifications/styles.css";
    import { Route } from "wouter";
    import { CompetitionDetails } from "./src/pages/competitions/CompetitionDetails";
    import { CompetitionEvent } from "./src/pages/competitions/CompetitionEvent";
    import { Competitions } from "./src/pages/competitions/Competitions";
    createRoot(document.getElementById("app")).render(<MantineProvider>
      <Route path="/competitions" component={Competitions}/>
      <Route path="/competitions/:season">{({season}) => <CompetitionDetails season={season}/>}</Route>
      <Route path="/competitions/:season/:slug">{({season,slug}) => <CompetitionEvent season={season} slug={slug}/>}</Route>
      <Notifications/>
    </MantineProvider>);
  `,
  );
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const season = crypto.randomUUID();
  const events = [];
  const clipId = crypto.randomUUID();
  const unexpected = [];
  const requests = [];
  let hasMedia = false;
  let approvedRounds;
  const revision = crypto.randomUUID();
  const bounds = {
    name: "Round 2",
    start_ms: 13250,
    end_ms: 59600,
    matchups: [{ team1: "North High", team2: "Unsure", start_ms: 14000, end_ms: 58000 }],
  };
  const respond = async (route) => {
    const request = route.request();
    const address = new URL(request.url());
    if (address.hostname === "app.test")
      return route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' });
    const resource = address.pathname.split("/").pop();
    if (resource === "competitions")
      return route.fulfill({ json: [{ id: season, name: "Season 2025" }] });
    if (resource === "competition_results") return route.fulfill({ json: events });
    if (resource === "create_season_event") {
      const payload = request.postDataJSON();
      requests.push(payload);
      const { target, title, event_date } = payload;
      if (!events.length) {
        events.push({
          competition_id: season,
          event_snapshot: {
            id: target,
            name: title,
            date: event_date,
            roundCount: 0,
            matches: [],
            teams: [],
          },
        });
        return route.fulfill({ status: 503, json: { message: "Retry the request" } });
      }
      return route.fulfill({ json: target });
    }
    if (resource === "teams") return route.fulfill({ json: [] });
    if (resource === "create_competition_team") {
      const { target, season: selectedSeason, team_name } = request.postDataJSON();
      assert.equal(target, events[0].event_snapshot.id);
      assert.equal(selectedSeason, season);
      events[0].event_snapshot.teams.push(team_name);
      return route.fulfill({ status: 204, body: "" });
    }
    if (resource === "edit_event_team") {
      const { target, original, replacement, combine } = request.postDataJSON();
      const event = events[0].event_snapshot;
      assert.equal(target, event.id);
      assert.ok(event.teams.includes(original));
      assert.equal(combine, event.teams.includes(replacement));
      event.teams = [
        ...new Set(event.teams.map((team) => (team === original ? replacement : team))),
      ];
      return route.fulfill({ json: replacement });
    }
    if (resource === "parse-event-video") {
      assert.deepEqual(request.postDataJSON(), { videoId: clipId });
      return route.fulfill({
        json: {
          revision,
          rounds: [{ ...bounds, firstText: "First question", lastText: "Correct" }],
        },
      });
    }
    if (resource === "create_event_video_rounds") {
      assert.deepEqual(request.postDataJSON(), {
        video_id: clipId,
        source_revision: revision,
        rounds: [bounds],
      });
      approvedRounds = [bounds];
      Object.assign(events[0].event_snapshot, {
        roundCount: 2,
        teams: [...events[0].event_snapshot.teams, "North High", "Unsure #1"],
        matches: [
          {
            id: crypto.randomUUID(),
            teams: ["North High", "Unsure #1"],
            round: 2,
            start: "",
            end: "",
            room: "",
            status: "Finished",
            awards: [],
          },
        ],
      });
      return route.fulfill({ status: 204, body: "" });
    }
    if (resource === "list_match_recording_links") return route.fulfill({ json: [] });
    if (resource === "event-media") {
      const { eventId, videoId } = request.postDataJSON();
      assert.equal(eventId, requests[0].target);
      if (videoId === clipId)
        return route.fulfill({ json: { playerUrl: "https://player.test/iframe" } });
      return route.fulfill({
        json: {
          unavailable: 0,
          clips: hasMedia
            ? [
                {
                  id: clipId,
                  part: 1,
                  name: "Final recording",
                  status: "ready",
                  hasTranscript: true,
                  roundsCreated: !!approvedRounds,
                  approvedRounds,
                },
              ]
            : [],
        },
      });
    }
    if (address.hostname === "player.test")
      return route.fulfill({ contentType: "text/html", body: "Player" });
    unexpected.push(request.url());
    return route.abort();
  };
  await page.route("**/*", respond);
  await page.goto("https://app.test/competitions");
  await mount(page);
  await page.getByRole("link", { name: "Season 2025" }).click();

  await page.getByRole("button", { name: "Create event" }).click();
  const form = page.getByRole("dialog");
  assert.equal(await form.locator("input[type=file]").count(), 0);
  const submit = form.getByRole("button", { name: "Create event" });
  assert.equal(await submit.isDisabled(), true);
  await form.getByLabel("Event title").fill("Regional");
  await form.getByLabel("Event date").fill("2025-03-18");
  await submit.click();
  await page.getByText("Unable to save").waitFor();
  await submit.click();
  await page.getByRole("link", { name: "Regional" }).click();
  assert.deepEqual(
    requests,
    Array(2).fill({
      target: events[0].event_snapshot.id,
      title: "Regional",
      season,
      event_date: "2025-03-18",
    }),
  );
  await page.getByRole("tab", { name: "Teams (0)" }).click();
  const teamTable = page.getByRole("table", { name: "Participating teams" });
  await teamTable.getByText("No teams in this event yet.").waitFor();
  const create = page.getByRole("button", { name: "Create", exact: true });
  await create.click();
  const createTeam = page.getByRole("dialog", { name: "Create team" });
  await createTeam.getByLabel("Team name").fill("West");
  await createTeam.getByRole("button", { name: "Create team" }).click();
  const actions = teamTable.getByRole("button", {
    name: "Actions for West",
    exact: true,
  });
  await actions.waitFor();
  await createTeam.waitFor({ state: "hidden" });
  await create.hover();
  assert.equal(await actions.evaluate((el) => getComputedStyle(el).opacity), "0");
  await teamTable.getByRole("row", { name: /Show matchups for West/ }).hover();
  assert.equal(await actions.evaluate((el) => getComputedStyle(el).opacity), "1");
  await actions.hover();
  await page.getByRole("tooltip", { name: "Team actions" }).waitFor();
  await create.hover();
  await actions.focus();
  assert.equal(await actions.evaluate((el) => getComputedStyle(el).opacity), "1");
  await actions.press("Enter");
  await page.getByRole("menuitem", { name: "Edit team" }).press("Enter");
  const edit = page.getByRole("dialog", { name: "Edit West" });
  assert.equal(await edit.getByLabel("New team name").inputValue(), "West");
  await edit.getByLabel("New team name").fill("West High");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await teamTable.getByRole("button", { name: "Actions for West High" }).waitFor();
  assert.deepEqual(events[0].event_snapshot.teams, ["West High"]);

  await page.getByRole("tab", { name: "Media", exact: true }).click();
  await page.getByText("No videos have been uploaded for this event.").waitFor();
  hasMedia = true;
  assert.equal(await page.getByRole("button", { name: "Refresh media" }).count(), 0);
  await page.getByRole("tab", { name: "Overview" }).click();
  await page.getByRole("tab", { name: "Media", exact: true }).click();
  await page.getByText("Final recording").waitFor();
  assert.equal(await page.getByRole("button", { name: /transcribe|upload/i }).count(), 0);
  await page.getByRole("button", { name: "Play part 1" }).click();
  await page
    .frameLocator('iframe[title="Recording part 1"]')
    .getByText("Player")
    .waitFor();
  await page.getByRole("button", { name: "Parse", exact: true }).click();
  const matchupTable = page.getByRole("table", { name: "Matchups in Round 2" });
  await matchupTable.getByText("Unsure").waitFor();
  await matchupTable.getByText("0:14.000").waitFor();
  await matchupTable.getByText("0:58.000").waitFor();
  await page.getByText(/0:13.250/).waitFor();
  await page.getByText("First question").waitFor();
  await page.getByRole("button", { name: "Discard" }).click();
  assert.equal(approvedRounds, undefined);
  await page.getByRole("button", { name: "Parse", exact: true }).click();
  await page.getByRole("button", { name: "Create rounds" }).click();
  await page.getByText("Created rounds").waitFor();
  await page.getByRole("tab", { name: "Overview" }).click();
  await page.getByRole("tab", { name: "Media", exact: true }).click();
  await page.getByText("Created rounds").waitFor();
  await page
    .getByRole("tabpanel", { name: "Media" })
    .getByText("Round 2", { exact: true })
    .waitFor();
  await page.getByText(/0:59.600/).waitFor();
  await page
    .getByRole("table", { name: "Matchups in Round 2" })
    .getByText("North High")
    .waitFor();
  assert.equal(await page.getByRole("button", { name: "Create rounds" }).count(), 0);
  await page.getByRole("tab", { name: "Overview" }).click();
  await page.getByText("3 teams · 2 rounds · 1 matchups").waitFor();
  await page.getByRole("tab", { name: "Teams (3)" }).click();
  assert.equal(new URL(page.url()).searchParams.get("tab"), "teams");
  await teamTable.getByRole("button", { name: "Actions for West High" }).click();
  await page.getByRole("menuitem", { name: "Combine teams" }).click();
  const combine = page.getByRole("dialog", { name: "Combine West High" });
  await combine.getByLabel("Team to keep").click();
  await page.getByRole("option", { name: "North High" }).click();
  await combine.getByRole("button", { name: "Combine teams" }).click();
  await page.getByRole("tab", { name: "Teams (2)" }).waitFor();
  const touchPage = await browser.newPage({
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  await touchPage.route("**/*", respond);
  await touchPage.goto(page.url());
  await mount(touchPage);
  const touchMenu = touchPage.getByRole("button", { name: "Actions for North High" });
  assert.equal(await touchMenu.evaluate((el) => getComputedStyle(el).opacity), "1");
  await touchMenu.tap();
  await touchPage.getByRole("menuitem", { name: "Edit team" }).tap();
  await touchPage.getByRole("dialog", { name: "Edit North High" }).waitFor();
  await touchPage.close();
  await page
    .getByRole("tabpanel", { name: "Teams (2)" })
    .getByRole("button", { name: "Show matchups for North High" })
    .click();
  assert.equal(
    await page.getByRole("tab", { name: "Overview" }).getAttribute("aria-selected"),
    "true",
  );
  await page.getByRole("link", { name: "Match 1: North High vs. Unsure #1" }).waitFor();
  await page.goBack();
  await page.getByRole("tabpanel", { name: "Teams (2)" }).waitFor();
  await page.goto(page.url().split("?")[0] + "?round=2");
  await mount(page);
  await page.getByRole("list", { name: "Round 2 matchups" }).waitFor();
  await page.getByRole("tab", { name: "Media" }).click();
  assert.equal(new URL(page.url()).searchParams.get("round"), "2");
  await page.getByRole("tab", { name: "Overview" }).click();
  await page.getByRole("list", { name: "Round 2 matchups" }).waitFor();
  assert.deepEqual(unexpected, []);
});
