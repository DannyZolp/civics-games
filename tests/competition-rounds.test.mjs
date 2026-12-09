import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { browserFixture } from "./browser-fixture.mjs";

test("moves a match onto a collapsed round and edits the round labels", async (t) => {
  const mount = await browserFixture(
    "competition-rounds",
    `
    import { createRoot } from "react-dom/client";
    import { useState } from "react";
    import { MantineProvider } from "@mantine/core";
    import "@mantine/core/styles.css";
    import { CompetitionRounds } from "./src/pages/competitions/CompetitionRounds";
    function Event() {
      const [rounds, setRounds] = useState(window.data.rounds);
      const [names, setNames] = useState(window.data.names);
      const [roundPlans, setRoundPlans] = useState({});
      return <CompetitionRounds season="season" event={{slug:"event", hosted:{rounds,event:{roundNames:names,roundPlans}}}}
        teams={["A","B","C"]} team={null} setTeam={() => {}} selectedRound={1}
        refresh={async () => { setRounds([...window.data.rounds]); setNames({...window.data.names}); setRoundPlans({...window.data.plans}); }} />;
    }
    createRoot(document.getElementById("app")).render(<MantineProvider><Event /></MantineProvider>);
  `,
  );
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const match = { id: "match", round: 1, teams: ["A", "B"] };
  const data = { rounds: [[match], []], names: {} };
  const calls = [];
  await page.route("https://app.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
  );
  await page.route("**/rpc/edit_competition_round", async (route) => {
    const request = route.request().postDataJSON();
    calls.push(request);
    if (request.operation === "move") {
      data.rounds[request.source_round - 1] = [];
      data.rounds[request.round_no - 1] = [{ ...match, round: request.round_no }];
    } else if (request.operation === "create") {
      data.rounds.push([]);
      data.names[request.round_no] = request.label;
    } else if (request.operation === "delete") data.rounds.pop();
    await page.evaluate((value) => {
      window.data = value;
    }, data);
    await route.fulfill({ status: 204, body: "" });
  });
  const roundEdits = [];
  await page.route("**/rpc/save_competition_round_details", async (route) => {
    const request = route.request().postDataJSON();
    roundEdits.push(request);
    data.names[request.round_no] = request.label;
    data.plans = { ...data.plans, [request.round_no]: { planId: request.selected_plan } };
    await page.evaluate((value) => {
      window.data = value;
    }, data);
    await route.fulfill({ status: 204, body: "" });
  });
  const edits = [];
  await page.route("**/rest/v1/planner_items?**", (route) =>
    route.fulfill({
      json: [
        {
          id: "script",
          kind: "plan",
          name: "Final questions",
          parentId: null,
          questionIds: [],
        },
      ],
    }),
  );
  await page.route("**/rpc/save_competition_match", async (route) => {
    const request = route.request().postDataJSON();
    edits.push(request);
    if (request.changes) {
      const { name, teams } = request.changes;
      data.rounds[1] = [{ ...request.previous_match, name, teams }];
    } else data.rounds[1] = [];
    await page.evaluate((value) => {
      window.data = value;
    }, data);
    await route.fulfill({ status: 204, body: "" });
  });
  await page.goto("https://app.test/");
  await page.evaluate((value) => {
    window.data = value;
  }, data);
  await mount(page);
  const roundHeader = (name) => page.getByRole("button", { name, exact: true });
  const handle = page.getByRole("button", { name: "Actions for Match 1" });
  const handleOpacity = () => handle.evaluate((el) => getComputedStyle(el).opacity);
  const folderList = page.getByRole("list", { name: "Rounds of play" });
  const firstRound = folderList.getByRole("list", { name: "Round 1 matchups" });
  assert.equal(
    await firstRound.getByRole("link", { name: "Match 1: A vs. B" }).getAttribute("href"),
    "/competitions/season/event/rounds/1/matches/1",
  );
  assert.equal(
    await folderList.getByRole("list", { name: "Round 2 matchups" }).count(),
    0,
  );
  assert.equal(await handleOpacity(), "0");
  await handle.focus();
  assert.equal(await handleOpacity(), "1");
  await roundHeader("Round 1").focus();
  await page.getByRole("link", { name: "Match 1: A vs. B" }).hover();
  assert.equal(await handleOpacity(), "1");
  await handle.dragTo(roundHeader("Round 2"));
  await folderList
    .locator("li")
    .filter({ has: roundHeader("Round 2") })
    .getByText("1 matchup", { exact: true })
    .waitFor();
  assert.deepEqual(calls[0], {
    target: "event",
    season: "season",
    expected_count: 2,
    round_no: 2,
    operation: "move",
    source_round: 1,
    match_id: "match",
  });
  await roundHeader("Round 2").click();
  await page.getByRole("link", { name: "Match 1: A vs. B" }).waitFor();
  const roundActions = page.getByRole("button", { name: "Actions for Round 2" });
  await roundActions.hover();
  await page.getByRole("tooltip", { name: "Round actions" }).waitFor();
  await roundActions.click();
  await page.getByRole("menuitem", { name: "Edit round" }).click();
  const modal = page.getByRole("dialog");
  await modal.getByLabel("Round name").fill("Final");
  await modal.getByRole("combobox", { name: "Round judge script" }).click();
  await page.getByRole("option", { name: "Final questions" }).click();
  await modal.getByRole("button", { name: "Save changes" }).click();
  await roundHeader("Final").waitFor();
  assert.deepEqual(roundEdits[0], {
    target: "event",
    season: "season",
    expected_count: 2,
    round_no: 2,
    label: "Final",
    previous_label: null,
    previous_plan: null,
    selected_plan: "script",
  });
  await page.getByRole("button", { name: "Actions for Final" }).click();
  await page.getByRole("menuitem", { name: "Edit round" }).click();
  assert.equal(
    await modal.getByRole("combobox", { name: "Round judge script" }).inputValue(),
    "Final questions",
  );
  await modal.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Create round" }).click();
  await modal.getByLabel("Round name").fill("Tiebreaker");
  await modal.getByRole("button", { name: "Create round" }).click();
  assert.equal(await roundHeader("Tiebreaker").getAttribute("aria-expanded"), "false");
  const emptyActions = page.getByRole("button", { name: "Actions for Tiebreaker" });
  await emptyActions.click();
  await page.getByRole("menuitem", { name: "Edit round" }).click();
  await modal.getByRole("combobox", { name: "Round judge script" }).click();
  await page.getByRole("option", { name: "Final questions" }).click();
  await modal.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("dialog", { name: "Edit round" }).waitFor({ state: "detached" });
  assert.equal(roundEdits[1].round_no, 3);
  assert.equal(roundEdits[1].selected_plan, "script");
  await emptyActions.press("Enter");
  await page.getByRole("menuitem", { name: "Delete round" }).click();
  await modal.getByRole("button", { name: "Delete round" }).click();
  await roundHeader("Tiebreaker").waitFor({ state: "detached" });
  assert.deepEqual(
    calls.map((r) => r.operation),
    ["move", "create", "delete"],
  );

  await page.getByRole("button", { name: "Actions for Match 1" }).press("Enter");
  await page.getByRole("menuitem", { name: "Edit match" }).click();
  await modal.getByLabel("Match name").fill("Championship");
  await modal.getByLabel("Second school").click();
  await page.getByRole("option", { name: "C", exact: true }).click();
  assert.equal(
    await modal.getByRole("combobox", { name: "Round judge script" }).count(),
    0,
  );
  await modal.getByRole("button", { name: "Save changes" }).click();
  const changed = page.getByRole("link", { name: "Championship: A vs. C" });
  await changed.waitFor();
  assert.deepEqual(edits[0], {
    target: "event",
    season: "season",
    previous_match: { ...match, round: 2 },
    previous_plan: "script",
    changes: { name: "Championship", teams: ["A", "C"], planId: "script" },
  });
  const actions = page.getByRole("button", { name: "Actions for Championship" });
  await actions.click();
  await page.getByRole("menuitem", { name: "Delete match" }).click();
  await modal.getByRole("button", { name: "Cancel" }).click();
  assert.equal(edits.length, 1);
  await actions.click();
  await page.getByRole("menuitem", { name: "Delete match" }).click();
  await modal.getByRole("button", { name: "Delete match" }).click();
  await changed.waitFor({ state: "detached" });
  assert.equal(edits[1].changes, null);
  assert.equal(edits[1].previous_plan, "script");

  const touchPage = await browser.newPage({
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  await touchPage.route("https://app.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
  );
  await touchPage.goto("https://app.test/");
  await touchPage.evaluate(
    (value) => {
      window.data = value;
    },
    { rounds: [[match], []], names: {} },
  );
  await mount(touchPage);
  const touchHandle = touchPage.getByRole("button", { name: "Actions for Match 1" });
  assert.equal(await touchHandle.evaluate((el) => getComputedStyle(el).opacity), "1");
  await touchHandle.tap();
  await touchPage.getByRole("menuitem", { name: "Move match" }).tap();
  await touchPage.getByRole("dialog", { name: "Move match" }).waitFor();
});
