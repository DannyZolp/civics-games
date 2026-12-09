import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { browserFixture } from "./browser-fixture.mjs";

test("finished events saved to a season appear only in the season listing", async (t) => {
  const season = crypto.randomUUID();
  const mount = await browserFixture(
    "events-list",
    `
    import { createRoot } from "react-dom/client";
    import { MantineProvider } from "@mantine/core";
    import "@mantine/core/styles.css";
    import { Events } from "./src/pages/events/Events";
    import { CompetitionDetails } from "./src/pages/competitions/CompetitionDetails";
    createRoot(document.getElementById("app")).render(<MantineProvider>
      {location.pathname === "/events" ? <Events /> : <CompetitionDetails season="${season}" />}
    </MantineProvider>);
  `,
  );
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  function event(name, statuses) {
    return {
      id: crypto.randomUUID(),
      name,
      date: "2026-01-01",
      teams: ["North", "South"],
      matches: statuses.map((status) => ({
        id: crypto.randomUUID(),
        status,
        teams: ["North", "South"],
        room: "",
        start: "",
        end: "",
      })),
    };
  }
  const archived = event("Saved final", ["Finished"]);
  const unsaved = event("Unsaved final", ["Finished"]);
  const active = event("Saved live event", ["Finished", "Live"]);
  const empty = event("Saved empty event", []);
  const saved = [archived, active, empty];
  await page.route("https://app.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
  );
  await page.routeWebSocket("**/realtime/**", () => {});
  await page.route("**/hosted_events?*", (route) =>
    route.fulfill({ json: [...saved, unsaved].map((event) => ({ event })) }),
  );
  await page.route("**/competitions?*", (route) =>
    route.fulfill({ json: [{ id: season, name: "Past season" }] }),
  );
  await page.route("**/competition_results?*", (route) =>
    route.fulfill({
      json: saved.map((event) => ({
        event_id: event.id,
        competition_id: season,
        event_snapshot: event,
      })),
    }),
  );
  await page.goto("https://app.test/events");
  await mount(page);
  const list = page.getByRole("region", { name: "All events" });
  await list.getByRole("link", { name: unsaved.name }).waitFor();
  assert.deepEqual(
    (await list.getByRole("link").allTextContents()).sort(),
    [unsaved.name, active.name, empty.name].sort(),
  );
  await page.getByRole("heading", { name: "Live matchups" }).waitFor();
  const widths = [1280, 390];
  async function headerGaps() {
    const gaps = [];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 });
      const breadcrumbs = await page
        .getByRole("navigation", { name: "Breadcrumb" })
        .boundingBox();
      const title = await page.getByRole("heading", { level: 1 }).boundingBox();
      gaps.push(title.y - (breadcrumbs.y + breadcrumbs.height));
    }
    return gaps;
  }
  const eventsGaps = await headerGaps();
  const create = page.getByRole("button", { name: "Create", exact: true });
  await create.locator("svg.tabler-icon-plus").waitFor();
  await create.click();
  await page.getByRole("dialog", { name: "Create event" }).waitFor();
  await page.goto("https://app.test/competitions/" + season);
  await mount(page);
  const link = page.getByRole("link", { name: archived.name });
  assert.equal(
    await link.getAttribute("href"),
    "/competitions/" + season + "/" + archived.id,
  );
  assert.deepEqual(eventsGaps, await headerGaps());
});
