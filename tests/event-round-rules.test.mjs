import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { browserFixture } from "./browser-fixture.mjs";

function eventFixture() {
  return browserFixture(
    "event-round-rules",
    `
    import { createRoot } from "react-dom/client";
    import { MantineProvider } from "@mantine/core";
    import "@mantine/core/styles.css";
    import { Route, Switch } from "wouter";
    import { EventPage, LiveMatchPage } from "./src/pages/events/Events";
    createRoot(document.getElementById("app")).render(<MantineProvider><Switch>
      <Route path="/events/:id">{({id}) => <EventPage eventId={id}/>}</Route>
      <Route path="/events/:id/matchups/:match">{({id,match}) => <LiveMatchPage eventId={id} matchId={match}/>}</Route>
      <Route path="/events/:id/rounds/:round">{({id,round}) => <EventPage eventId={id} roundNumber={round} />}</Route>
    </Switch></MantineProvider>);
  `,
  );
}

test("round rules persist, limit the eligible teams and generate the qualified round once", async (t) => {
  const id = crypto.randomUUID();
  const finalId = crypto.randomUUID();
  const event = {
    id,
    name: "Regional",
    date: "2026-03-04",
    venue: "",
    roundCount: 3,
    teams: ["North", "South", "East", "West"],
    checkedInTeams: ["North", "South", "East", "West"],
    rooms: ["Hall"],
    questions: [{ id: "question", text: "Name the branches of government" }],
    matches: [],
    roundPlans: { 3: { planId: "plan", questionIds: ["question"] } },
  };
  const mount = await eventFixture();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.routeWebSocket("**/realtime/**", () => {});
  await page.route("https://app.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
  );
  let generationCount = 0;
  let regenerationCount = 0;
  await page.route("**/rest/v1/**", (route) => {
    const resource = new URL(route.request().url()).pathname.split("/").pop();
    if (resource === "hosted_events") return route.fulfill({ json: [{ event }] });
    if (resource === "events") return route.fulfill({ json: [{ id, name: event.name }] });
    if (resource === "hosted_matches")
      return route.fulfill({
        json: event.matches.map((match) => ({ event_id: id, match })),
      });
    if (resource === "planner_items")
      return route.fulfill({
        json: [{ id: "plan", kind: "plan", name: "Round script", parentId: null }],
      });
    if (resource === "set_round_rules") {
      const input = route.request().postDataJSON();
      assert.deepEqual(input, {
        target: id,
        target_round: 1,
        previous: { type: "random", advancePercent: 0, continueTo: null },
        rules: { type: "playoff", advancePercent: 50.5, continueTo: 3 },
      });
      event.roundRules = { 1: input.rules };
      event.roundEligibleTeams = { 3: [] };
    }
    if (resource === "generate_round_matchups") {
      assert.deepEqual(route.request().postDataJSON(), {
        target: id,
        target_round: 3,
        first_start: "10:00",
        duration_minutes: 15,
      });
      generationCount++;
      event.roundGenerated = { 3: true };
      event.roundRegeneration = { 3: { version: "initial-bracket", blocked: null } };
      event.matches = [
        {
          id: finalId,
          round: 3,
          teams: ["North", "West"],
          status: "Scheduled",
          room: "Hall",
          start: "10:00",
          end: "10:15",
          questionId: "question",
        },
      ];
    }
    if (resource === "regenerate_round_matchups") {
      const input = route.request().postDataJSON();
      assert.match(input.request_id, /^[0-9a-f-]{36}$/);
      assert.deepEqual(input, {
        target: id,
        target_round: 3,
        first_start: "11:00",
        duration_minutes: 20,
        expected_version: "initial-bracket",
        request_id: input.request_id,
      });
      regenerationCount++;
      event.roundRegeneration[3] = { version: "replacement-bracket", blocked: null };
      event.matches[0] = {
        ...event.matches[0],
        id: crypto.randomUUID(),
        start: "11:00",
        end: "11:20",
      };
    }
    return route.fulfill({ json: [] });
  });

  await page.goto("https://app.test/events/" + id);
  await mount(page);
  const matchups = page.getByRole("tab", { name: "Matchups", exact: true });
  await matchups.click();
  const panel = page.getByRole("tabpanel", { name: "Matchups", exact: true });
  await panel.getByText(/No matchups yet/).waitFor();
  await panel.getByRole("link", { name: "Round 2" }).click();
  assert.equal(new URL(page.url()).searchParams.get("tab"), "matchups");
  await panel.getByRole("heading", { name: "Round 2 matchups" }).waitFor();
  await panel.getByRole("link", { name: "Round 1" }).click();
  await panel.getByRole("link", { name: "Round Configuration" }).click();
  const type = page.getByRole("combobox", { name: "Round type" });
  const target = page.getByRole("combobox", { name: "Continue to..." });
  const pct = page.getByLabel("Percentage of teams that continue");
  const save = page.getByRole("button", { name: "Save round settings" });
  assert.equal(await type.inputValue(), "Random");
  await type.click();
  await page.getByRole("option", { name: "Playoff" }).click();
  await pct.fill("50.5");
  assert.ok(await save.isDisabled());
  await target.click();
  assert.equal(await page.getByRole("option", { name: "Round 1" }).count(), 0);
  await page.getByRole("option", { name: "Round 3" }).click();
  await save.click();
  await save.waitFor({ state: "hidden" });
  await page.reload();
  await mount(page);
  assert.equal(await target.inputValue(), "Round 3");
  assert.equal(await type.inputValue(), "Playoff");
  assert.equal(await pct.inputValue(), "50.5%");

  await page.getByRole("link", { name: "Round 3" }).click();
  assert.ok(await target.isDisabled());
  assert.ok(await pct.isDisabled());
  const generate = page.getByRole("button", { name: "Generate matchups", exact: true });
  const schedule = page.getByRole("button", { name: "Schedule matchup" });
  assert.ok(await generate.isDisabled());
  assert.ok(await schedule.isDisabled());
  event.roundEligibleTeams[3] = ["North", "West"];
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await schedule.click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("Team 1").click();
  await page.getByRole("option", { name: "North" }).waitFor();
  assert.equal(await page.getByRole("option", { name: "South" }).count(), 0);
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await generate.click();
  dialog = page.getByRole("dialog", { name: "Generate round 3 matchups" });
  await dialog.getByLabel("First matchup start time").fill("10:00");
  await dialog.getByLabel("Matchup duration (minutes)").fill("15");
  await dialog.getByRole("button", { name: "Generate matchups" }).click();
  await page.getByRole("link", { name: "North vs. West" }).waitFor();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(generationCount, 1);
  assert.ok(await type.isDisabled());
  assert.ok(await schedule.isDisabled());
  const regenerate = page
    .getByRole("tabpanel", { name: "Round Configuration" })
    .getByRole("button", {
      name: "Regenerate matchups",
      exact: true,
    });
  assert.ok(await regenerate.isEnabled());
  await matchups.click();
  const pairing = panel
    .getByRole("list", { name: "Round 3 pairings" })
    .getByRole("link", { name: "North vs. West" });
  await pairing.getByText("Scheduled").waitFor();
  await pairing.getByText("10:00–10:15 · Hall").waitFor();
  await pairing.click();
  await page.getByRole("heading", { name: "Matchup monitor", exact: true }).waitFor();
  await page.getByRole("link", { name: "Round 3" }).click();
  await pairing.waitFor();
  await page.reload();
  await mount(page);
  await pairing.waitFor();
  // A generated round can consist entirely of one team receiving a bye.
  event.roundGenerated[2] = true;
  event.roundByes = { 2: "East" };
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await panel.getByRole("link", { name: "Round 2" }).click();
  await panel.getByText("East has a bye.").waitFor();
  assert.equal(await panel.getByText(/No matchups yet/).count(), 0);
  assert.equal(await pairing.count(), 0);
  await panel.getByRole("link", { name: "Round 3" }).click();
  await page.getByRole("tab", { name: "Round Configuration" }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Edit matchup" });
  assert.ok(await dialog.getByLabel("Team 1").isDisabled());
  assert.ok(await dialog.getByRole("combobox", { name: /^Round/ }).isDisabled());
  assert.ok(await dialog.getByLabel("Start time").isEnabled());
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await regenerate.click();
  const replace = page.getByRole("dialog", { name: "Regenerate round 3 matchups" });
  await replace.getByText(/Replace this round’s scheduled matchups/).waitFor();
  await replace.getByRole("button", { name: "Cancel" }).click();
  assert.equal(regenerationCount, 0);
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await regenerate.click();
  await replace.getByLabel("First matchup start time").fill("11:00");
  await replace.getByLabel("Matchup duration (minutes)").fill("20");
  await replace.getByRole("button", { name: "Regenerate matchups" }).click();
  await replace.waitFor({ state: "hidden" });
  await page
    .getByRole("tabpanel", { name: "Round Configuration" })
    .getByRole("article")
    .getByText("11:00–11:20 · Hall")
    .waitFor();
  assert.equal(regenerationCount, 1);
  event.roundRegeneration[3].blocked =
    "This round already has a live or finished matchup.";
  event.matches[0].status = "Live";
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.getByText(event.roundRegeneration[3].blocked).waitFor();
  assert.ok(await regenerate.isDisabled());
  await page.getByRole("link", { name: "Round 1" }).click();
  assert.ok(await target.isDisabled());
  assert.ok(await pct.isDisabled());
});

test("tied teams play a scored tiebreaker before the destination round can be paired", async (t) => {
  const id = crypto.randomUUID();
  const q = crypto.randomUUID();
  const teams = ["North", "South", "West", "East"];
  const event = {
    id,
    name: "Finals",
    date: "2026-04-01",
    roundCount: 3,
    venue: "",
    rooms: ["Hall"],
    teams,
    checkedInTeams: teams,
    questions: [{ id: q, text: "Which branch interprets the law?" }],
    // This generated feeder has no linked script; its tiebreaker can use an event question.
    roundGenerated: { 1: true },
    roundPlans: { 2: { planId: "plan", questionIds: [q] } },
    roundRules: { 1: { type: "random", advancePercent: 50, continueTo: 2 } },
    roundEligibleTeams: { 2: [] },
    roundTies: { 1: [{ teams: ["North", "South"], destination: 2, matchId: null }] },
    tiebreakMatchIds: [],
    matches: [
      {
        id: crypto.randomUUID(),
        round: 1,
        teams: ["North", "South"],
        questionIds: [q, q],
        questionId: q,
        awards: ["North", "South"],
        start: "09:00",
        end: "09:30",
        room: "Hall",
        status: "Finished",
      },
    ],
  };
  const mount = await eventFixture();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.routeWebSocket("**/realtime/**", () => {});
  await page.route("https://app.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
  );
  let tie;
  let final;
  await page.route("**/rest/v1/**", (route) => {
    const url = new URL(route.request().url());
    const resource = url.pathname.split("/").pop();
    const body =
      route.request().method() === "POST" ? route.request().postDataJSON() : undefined;
    if (resource === "hosted_events") return route.fulfill({ json: [{ event }] });
    if (resource === "events") return route.fulfill({ json: [{ id, name: event.name }] });
    if (resource === "hosted_matches")
      return route.fulfill({ json: [{ event_id: id, match: tie }] });
    if (resource === "matchup_questions")
      return route.fulfill({ json: event.questions.map((question) => ({ question })) });
    if (resource === "planner_items")
      return route.fulfill({
        json: [{ id: "plan", kind: "plan", name: "Final script", parentId: null }],
      });
    if (resource === "schedule_round_tiebreak") {
      assert.equal(body.target, id);
      assert.deepEqual(body.draft.teams, ["North", "South"]);
      assert.equal(body.draft.destination, 2);
      assert.equal(body.draft.round, 1);
      assert.deepEqual(body.draft.questionIds, [q]);
      assert.deepEqual(
        [body.draft.room, body.draft.start, body.draft.end],
        ["Hall", "10:00", "10:15"],
      );
      tie = { ...body.draft, awards: [] };
      event.matches.push(tie);
      event.tiebreakMatchIds.push(tie.id);
      event.roundTies[1][0].matchId = tie.id;
    }
    if (resource === "start_match") {
      assert.deepEqual(body, { target: id, mid: tie.id });
      tie.status = "Live";
    }
    if (resource === "judge_question") {
      assert.deepEqual(body, { mid: tie.id, number: 1, side: 1 });
      tie.awards = ["South"];
      tie.status = "Finished";
      event.roundTies = {};
      event.roundEligibleTeams[2] = ["West", "South"];
    }
    if (resource === "generate_round_matchups") {
      assert.equal(body.target_round, 2);
      assert.equal(tie.status, "Finished");
      final = {
        id: crypto.randomUUID(),
        round: 2,
        teams: ["West", "South"],
        questionId: q,
        questionIds: [q],
        awards: [],
        room: "Hall",
        start: "11:00",
        end: "11:15",
        status: "Scheduled",
      };
      event.matches.push(final);
      event.roundGenerated[2] = true;
    }
    return route.fulfill({ json: [] });
  });
  await page.goto("https://app.test/events/" + id + "/rounds/3");
  await mount(page);
  const nav = page.getByRole("navigation", { name: "Event rounds" });
  const pending = page.getByRole("region", { name: "Tiebreakers required" });
  await nav.waitFor();
  assert.equal(await pending.count(), 0);
  await nav.getByRole("link", { name: "Round 2" }).click();
  await pending.getByText("North vs. South").waitFor();
  const generate = page.getByRole("button", { name: "Generate matchups", exact: true });
  assert.ok(await generate.isDisabled());
  await pending.getByRole("button", { name: "Schedule tiebreaker" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Start time").fill("10:00");
  await dialog.getByLabel("End time").fill("10:15");
  assert.ok(await dialog.getByRole("combobox", { name: /^Round/ }).isDisabled());
  assert.equal(await dialog.getByLabel("Team 1").inputValue(), "North");
  assert.ok(await dialog.getByLabel("Team 2").isDisabled());
  await dialog.getByLabel(/^Questions/).click();
  await page.getByRole("option", { name: event.questions[0].text }).click();
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Save tiebreaker" }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.reload();
  await mount(page);
  await pending.getByRole("button", { name: "Start tiebreaker" }).waitFor();
  await page.getByRole("tab", { name: "Matchups", exact: true }).click();
  let panel = page.getByRole("tabpanel", { name: "Matchups", exact: true });
  await panel.getByText("North and South must play a tiebreaker for Round 2.").waitFor();
  await panel.getByRole("link", { name: "Round 1" }).click();
  await panel.getByRole("link", { name: "Tiebreaker: North vs. South" }).waitFor();
  await page.getByRole("tab", { name: "Round Configuration" }).click();
  await pending.getByRole("button", { name: "Start tiebreaker" }).click();
  await page.getByText("Judge controls", { exact: true }).click();
  await page.getByRole("button", { name: "Award to South" }).click();
  await page.getByText("Latest decision · Q1 · Awarded to South").waitFor();
  await page.getByRole("link", { name: "Round 1", exact: true }).click();
  await page.getByRole("tab", { name: "Leaderboard" }).click();
  // The tiebreaker settles the spot without adding points to ordinary standings.
  const standings = page.getByRole("table", { name: "Team standings" });
  assert.deepEqual(
    await standings
      .getByRole("row")
      .filter({ hasText: "South" })
      .getByRole("cell")
      .allTextContents(),
    ["1", "1"],
  );
  await page.getByRole("tab", { name: "Round Configuration" }).click();
  await nav.getByRole("link", { name: "Round 2" }).click();
  assert.equal(await pending.count(), 0);
  await generate.click();
  await dialog.getByLabel("First matchup start time").fill("11:00");
  await dialog.getByRole("button", { name: "Generate matchups" }).click();
  await page.getByRole("link", { name: "West vs. South" }).waitFor();
});
