import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { browserFixture } from "./browser-fixture.mjs";

test("organizes events in season folders and keeps finished published events in Past Seasons", async (t) => {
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
  const folders = [{ id: season, name: "Past season", directory_position: null }];
  const records = [...saved, unsaved].map((event) => ({
    event,
    season_id: saved.includes(event) ? season : null,
    published: saved.includes(event),
    directory_position: null,
  }));
  await page.route("**/event_directory?*", (route) => route.fulfill({ json: records }));
  await page.route("**/teams?*", (route) => route.fulfill({ json: [] }));
  await page.route("**/competitions?*", (route) => {
    if (route.request().method() === "POST") {
      const folder = {
        id: crypto.randomUUID(),
        ...route.request().postDataJSON(),
        directory_position: null,
      };
      folders.push(folder);
      return route.fulfill({ json: folder });
    }
    return route.fulfill({ json: folders });
  });
  await page.route("**/rpc/create_hosted_event", (route) => {
    const { target, title, event_date } = route.request().postDataJSON();
    records.push({
      event: { ...event(title, []), date: event_date, id: target },
      season_id: null,
      published: false,
      directory_position: null,
    });
    return route.fulfill({ status: 204 });
  });
  await page.route("**/rpc/move_event_directory_item", (route) => {
    const { target, destination, previous_season, item_kind, before_id } = route
      .request()
      .postDataJSON();
    if (item_kind === "season") {
      assert.equal(destination, null);
      assert.equal(target, folders[1].id);
      assert.equal(before_id, season);
      folders[1].directory_position = 1;
      folders[0].directory_position = 2;
      return route.fulfill({ status: 204 });
    }
    assert.equal(item_kind, "event");
    const row = records.find(({ event }) => event.id === target);
    assert.equal(row.season_id, previous_season);
    row.season_id = destination;
    return route.fulfill({ status: 204 });
  });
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
  assert.deepEqual(await list.getByRole("link").allTextContents(), [unsaved.name]);
  await list.getByRole("button", { name: "Past season", exact: true }).click();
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
  await page.getByRole("menuitem", { name: "New Season" }).click();
  const seasonDialog = page.getByRole("dialog", { name: "New Season" });
  await seasonDialog.getByLabel("Season name").fill("Spring season");
  await seasonDialog.getByRole("button", { name: "Create season" }).click();
  const spring = list.getByRole("button", { name: "Spring season", exact: true });
  await spring.waitFor();
  const past = list.getByRole("button", { name: "Past season", exact: true });
  await list
    .getByRole("button", { name: "Move Spring season" })
    .dragTo(past, { targetPosition: { x: 8, y: 1 } });
  await list
    .getByRole("listitem")
    .first()
    .getByRole("button", { name: "Spring season", exact: true })
    .waitFor();
  await create.click();
  await page.getByRole("menuitem", { name: "New Event" }).click();
  const dialog = page.getByRole("dialog", { name: "Create event" });
  await dialog.getByLabel("Event name").fill("Regional");
  await dialog.getByLabel("Event date").fill("2027-03-01");
  await dialog.getByRole("button", { name: "Create event" }).click();
  const handle = list.getByRole("button", { name: "Move Regional" });
  await handle.dragTo(spring);
  const contents = list.getByRole("list", { name: "Events in Spring season" });
  await contents.getByRole("link", { name: "Regional" }).waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
  );
  await page.reload();
  await mount(page);
  await spring.click();
  await contents.getByRole("button", { name: "Move Regional" }).press("Enter");
  await page.getByRole("menuitem", { name: "No season" }).press("Enter");
  await contents.getByText("No events in this season.").waitFor();
  await list.getByRole("link", { name: "Regional" }).waitFor();
  await page.goto("https://app.test/competitions/" + season);
  await mount(page);
  const link = page.getByRole("link", { name: archived.name });
  assert.equal(
    await link.getAttribute("href"),
    "/competitions/" + season + "/" + archived.id,
  );
  assert.deepEqual(eventsGaps, await headerGaps());
});
