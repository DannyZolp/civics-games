import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { browserFixture } from "./browser-fixture.mjs";

test("one click analyzes the unfiltered round and reviews ready scores one at a time", async (t) => {
  const matches = Array.from({ length: 4 }, (_, i) => ({
    id: crypto.randomUUID(),
    teams: ["Team " + i, "Opponent " + i],
  }));
  const outside = { id: crypto.randomUUID(), teams: ["Else", "Where"] };
  const mount = await browserFixture(
    "round-analysis",
    `
    import { StrictMode } from "react";
    import { createRoot } from "react-dom/client";
    import { MantineProvider } from "@mantine/core";
    import "@mantine/core/styles.css";
    import { CompetitionRounds } from "./src/pages/competitions/CompetitionRounds";
    const rounds = ${JSON.stringify([matches, [outside], []])};
    createRoot(document.getElementById("app")).render(<StrictMode><MantineProvider>
      <CompetitionRounds season="season" event={{slug:"event",hosted:{rounds,event:{roundNames:{1:"Finals"}}}}}
        teams={["Team 0"]} team="Team 0" setTeam={() => {}} selectedRound={1} refresh={async () => {window.refreshes++;}}/>
    </MantineProvider></StrictMode>);`,
  );
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const calls = [];
  const confirmations = [];
  const drafts = matches.map((match) => ({
    revision: crypto.randomUUID(),
    teams: match.teams,
    outdated: false,
    questions: [
      {
        prompt: "Who signs bills?",
        startMs: 0,
        part: 1,
        award: match === matches[1] ? "unclear" : "team1",
        script: null,
        attempts: [],
        rebound: "unclear",
      },
    ],
  }));
  const responses = matches.map(() => Promise.withResolvers());
  const started = matches.map(() => Promise.withResolvers());
  const reads = [];
  await page.route("https://app.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
  );
  await page.route("**/functions/v1/analyze-match", async (route) => {
    const { matchId } = route.request().postDataJSON();
    const i = matches.findIndex((match) => match.id === matchId);
    calls.push(i);
    if (i < 0) return route.fulfill({ status: 400 });
    started[i].resolve();
    await responses[i].promise;
    if (i === 2 && calls.filter((index) => index === 2).length === 1)
      return route.fulfill({ status: 429, json: { error: "Rate limit reached." } });
    return route.fulfill({ json: { questionCount: 1 } });
  });
  await page.route("**/rpc/match_analysis_review", (route) => {
    const i = matches.findIndex(
      (match) => match.id === route.request().postDataJSON().target_match,
    );
    reads.push(i);
    return route.fulfill({
      json: { analysis: drafts[i], resultVersion: "v" + i, official: null },
    });
  });
  let conflict = true;
  await page.route("**/rpc/confirm_match_analysis", (route) => {
    const body = route.request().postDataJSON();
    if (body.target_match === matches[0].id && conflict) {
      conflict = false;
      return route.fulfill({
        status: 409,
        json: { message: "The match inputs changed." },
      });
    }
    confirmations.push(body);
    return route.fulfill({ status: 204 });
  });
  await page.goto("https://app.test/");
  await page.evaluate(() => {
    window.refreshes = 0;
  });
  await mount(page);
  const analyze = page.getByRole("menuitem", { name: "Analyze round" });
  await page.getByRole("button", { name: "Actions for Round 3" }).click();
  assert.equal(await analyze.isDisabled(), true);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Actions for Finals" }).click();
  await analyze.click();
  const modal = page.getByRole("dialog", { name: "Analyze Finals" });
  const heading = (i) =>
    modal.getByRole("heading", {
      name: `Match ${i + 1} · ${matches[i].teams.join(" vs. ")}`,
    });
  await Promise.all(started.slice(0, 3).map((r) => r.promise));
  assert.deepEqual([...calls].sort(), [0, 1, 2]);
  responses[1].resolve();
  await heading(1).waitFor();
  await started[3].promise;
  const save = modal.getByRole("button", { name: "Confirm and continue" });
  assert.equal(await save.isDisabled(), true);
  await modal.getByLabel("Question 1 · Who signs bills?").selectOption("team2");
  await modal.getByText("Proposed score · Team 1 0 · Opponent 1 1").waitFor();
  responses[0].resolve();
  await modal.getByText(/2 ready for review/).waitFor();
  await heading(1).waitFor();
  assert.deepEqual(confirmations, []);
  await save.click();
  await heading(0).waitFor();
  assert.deepEqual(confirmations[0], {
    target_match: matches[1].id,
    expected_revision: drafts[1].revision,
    previous_results: "v1",
    awards: ["team2"],
  });
  await save.click();
  await modal.getByText(/The match inputs changed/).waitFor();
  drafts[0].revision = crypto.randomUUID();
  await modal.getByRole("button", { name: "Reload saved draft" }).click();
  await heading(0).waitFor();
  await save.click();
  await modal.getByText("2 confirmed · 0 skipped · 4 total").waitFor();
  responses[2].resolve();
  await modal.getByText("Rate limit reached.").waitFor();
  await modal.getByRole("button", { name: "Retry matchup" }).click();
  await heading(2).waitFor();
  await modal.getByRole("button", { name: "Skip matchup" }).click();
  responses[3].resolve();
  await heading(3).waitFor();
  await save.click();
  await modal.getByText("3 confirmed · 1 skipped · 4 total").waitFor();
  await modal.getByRole("button", { name: "Done" }).click();
  assert.deepEqual([...calls].sort(), [0, 1, 2, 2, 3]);
  assert.equal(reads.filter((i) => i === 0).length, 2);
  assert.deepEqual(
    confirmations.map((c) => c.target_match),
    [matches[1].id, matches[0].id, matches[3].id],
  );
  assert.equal(confirmations[1].expected_revision, drafts[0].revision);
  assert.equal(await page.evaluate(() => window.refreshes), 3);

  // Stopping a new run while its first three requests are outstanding must
  // not schedule the fourth matchup or publish any additional scores.
  for (let i = 0; i < matches.length; i++) {
    responses[i] = Promise.withResolvers();
    started[i] = Promise.withResolvers();
  }
  await page.getByRole("button", { name: "Actions for Finals" }).click();
  await analyze.click();
  await Promise.all(started.slice(0, 3).map((r) => r.promise));
  await modal.getByRole("button", { name: "Stop round review" }).click();
  for (const response of responses) response.resolve();
  await modal.waitFor({ state: "detached" });
  assert.deepEqual(calls.slice(5).sort(), [0, 1, 2]);
  assert.equal(confirmations.length, 3);
});
