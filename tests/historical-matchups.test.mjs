import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { browserFixture } from "./browser-fixture.mjs";

test("historical Matchups navigates saved rounds, scores and matches within the season", async (t) => {
  const season = crypto.randomUUID();
  const event = {
    id: crypto.randomUUID(),
    name: "Winter tournament",
    date: "2025-02-08",
    teams: ["North", "South", "East", "West"],
    questions: [],
    roundNames: { 1: "Opening", 2: "Consolation", 3: "Finals" },
    matches: [
      {
        id: "late",
        round: 3,
        name: "Late match",
        teams: ["East", "West"],
        status: "Finished",
        start: "11:00",
        room: "B",
        awards: [null],
      },
      { id: "opening", teams: ["North", "South"], status: "Finished" },
      {
        id: "early",
        round: 3,
        name: "Championship",
        teams: ["North", "East"],
        status: "Finished",
        start: "09:00",
        room: "A",
        awards: ["North", null, "North", "East"],
      },
      { id: "legacy", teams: ["East", "West"] },
    ],
  };
  const base = "/competitions/" + season + "/" + event.id;
  const mount = await browserFixture(
    "historical-matchups",
    `
    import { createRoot } from "react-dom/client";
    import { MantineProvider } from "@mantine/core";
    import "@mantine/core/styles.css";
    import { Route, Switch } from "wouter";
    import { CompetitionEvent } from "./src/pages/competitions/CompetitionEvent";
    import { MatchupDetails } from "./src/pages/competitions/MatchupDetails";
    createRoot(document.getElementById("app")).render(<MantineProvider><Switch>
      <Route path="/competitions/:season/:slug/rounds/:round/matches/:match">{props=><MatchupDetails {...props}/>}</Route>
      <Route path="/competitions/:season/:slug">{props=><CompetitionEvent {...props}/>}</Route>
    </Switch></MantineProvider>);`,
  );
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(5000);
  await page.route("https://app.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
  );
  await page.route("**/rest/v1/competitions?**", (route) =>
    route.fulfill({ json: [{ id: season, name: "2025 Season" }] }),
  );
  await page.route("**/rest/v1/competition_results?**", (route) =>
    route.fulfill({ json: [{ competition_id: season, event_snapshot: event }] }),
  );
  await page.goto("https://app.test" + base);
  await mount(page);
  const tab = page.getByRole("tab", { name: "Matchups", exact: true });
  await tab.click();
  const panel = page.getByRole("tabpanel", { name: "Matchups", exact: true });
  const nav = panel.getByRole("navigation", { name: "Event rounds" });
  await panel.getByRole("heading", { name: "Opening matchups" }).waitFor();
  assert.equal(await nav.getByRole("link").count(), 3);
  await panel.getByRole("link", { name: "East vs. West" }).waitFor();
  await nav.getByRole("link", { name: "Consolation" }).click();
  await panel.getByText("No matchups in this round.").waitFor();
  assert.equal(await panel.getByRole("link", { name: "Round Configuration" }).count(), 0);
  await nav.getByRole("link", { name: "Finals" }).click();
  assert.equal(
    await nav.getByRole("link", { name: "Finals" }).getAttribute("aria-current"),
    "page",
  );
  const direct = base + "?tab=matchups&round=3";
  await page.waitForURL("https://app.test" + direct);
  await page.reload();
  await mount(page);
  assert.equal(await tab.getAttribute("aria-selected"), "true");
  const card = panel.getByRole("link", { name: "North vs. East" });
  await card.getByText("Championship").waitFor();
  await card.getByText("Finished").waitFor();
  assert.match(await card.innerText(), /North\s+2\s+East\s+1/);
  assert.equal(
    await card.getAttribute("href"),
    base + "/rounds/3/matches/1?tab=matchups",
  );
  await card.click();
  await page.getByRole("heading", { name: "Championship", exact: true }).waitFor();
  const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
  assert.equal(
    await crumbs.getByRole("link", { name: "2025 Season" }).getAttribute("href"),
    "/competitions/" + season,
  );
  const parent = crumbs.getByRole("link", { name: event.name });
  assert.equal(await parent.getAttribute("href"), direct);
  await page.goBack();
  await panel.getByRole("heading", { name: "Finals matchups" }).waitFor();
  await card.click();
  await parent.click();
  await panel.getByRole("heading", { name: "Finals matchups" }).waitFor();

  event.matches = [];
  event.roundCount = 0;
  await page.reload();
  await mount(page);
  await panel.getByText("No rounds yet.").waitFor();
});
