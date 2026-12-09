import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { browserFixture } from "./browser-fixture.mjs";

test("event setup saves inline and keeps drafts across refreshes and conflicting writes", async (t) => {
  const id = crypto.randomUUID();
  const season = crypto.randomUUID();
  const event = {
    id,
    name: "Regional",
    date: "2026-03-04",
    venue: "Hall",
    matches: [],
    rooms: [],
    teams: [],
    questions: [],
  };
  const mount = await browserFixture(
    "event-setup",
    `
    import { createRoot } from "react-dom/client";
    import { MantineProvider } from "@mantine/core";
    import { Notifications } from "@mantine/notifications";
    import "@mantine/core/styles.css";
    import { EventPage } from "./src/pages/events/Events";
    import { CompetitionEvent } from "./src/pages/competitions/CompetitionEvent";
    createRoot(document.getElementById("app")).render(<MantineProvider><Notifications />
      {location.pathname.startsWith("/events/") ? <EventPage eventId="${id}"/> : <CompetitionEvent season="${season}" slug="${id}"/>}
    </MantineProvider>);
  `,
  );
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.routeWebSocket("**/realtime/**", () => {});
  await page.route("https://app.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
  );
  await page.route("**/rest/v1/**", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const resource = url.pathname.split("/").pop();
    if (resource === "events") {
      if (req.method() === "PATCH") {
        if (url.searchParams.get("name") !== "eq." + event.name)
          return route.fulfill({ json: [] });
        Object.assign(event, req.postDataJSON());
        return route.fulfill({ json: [{ id }] });
      }
      return route.fulfill({ json: event });
    }
    if (resource === "update_season_event") {
      assert.deepEqual(req.postDataJSON(), {
        target: id,
        previous: { name: event.name, date: event.date, venue: event.venue },
        title: "Past regional",
        event_date: "2026-04-09",
        location: "South Hall",
      });
      Object.assign(event, {
        name: "Past regional",
        date: "2026-04-09",
        venue: "South Hall",
      });
      return route.fulfill({ status: 204, body: "" });
    }
    if (resource === "hosted_events") return route.fulfill({ json: [{ event }] });
    if (resource === "competitions")
      return route.fulfill({ json: [{ id: season, name: "Season" }] });
    if (resource === "competition_results")
      return route.fulfill({ json: [{ competition_id: season, event_snapshot: event }] });
    return route.fulfill({ json: [] });
  });
  await page.goto("https://app.test/events/" + id);
  await mount(page);
  await page.getByRole("tab", { name: "Event setup" }).click();
  assert.equal(await page.getByRole("button", { name: "Edit event" }).count(), 0);
  const name = page.getByLabel("Event name");
  await name.fill("My draft");
  const roomName = page.getByLabel("Room name");
  await roomName.fill("West Hall");
  await page.getByRole("tab", { name: "Round Configuration", exact: true }).click();
  await page.getByRole("tab", { name: "Event setup" }).click();
  assert.equal(await name.inputValue(), "My draft");
  assert.equal(await roomName.inputValue(), "West Hall");
  event.name = "Another organizer’s edit";
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.getByRole("heading", { name: event.name }).waitFor();
  assert.equal(await name.inputValue(), "My draft");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page
    .getByText("The event details changed. Cancel your edits to see the latest values.")
    .waitFor();
  assert.equal(await name.inputValue(), "My draft");
  await page.getByRole("button", { name: "Cancel" }).click();
  assert.equal(await name.inputValue(), event.name);
  await name.fill("Edited regional");
  await page.getByLabel("Event date").fill("2026-04-08");
  await page.getByLabel("Venue").fill("City Hall");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("heading", { name: "Edited regional" }).waitFor();
  assert.deepEqual(
    [event.name, event.date, event.venue],
    ["Edited regional", "2026-04-08", "City Hall"],
  );
  await page.goto(`https://app.test/competitions/${season}/${id}`);
  await mount(page);
  await page.getByRole("tabpanel", { name: "Overview" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Edit event" }).count(), 0);
  await page.getByRole("tab", { name: "Event Details" }).click();
  assert.equal(new URL(page.url()).searchParams.get("tab"), "details");
  const details = page.getByRole("tabpanel", { name: "Event Details" });
  assert.equal(await details.getByLabel("Event name").inputValue(), "Edited regional");
  await details.getByLabel("Event name").fill("Past regional");
  await details.getByLabel("Event date").fill("2026-04-09");
  await details.getByLabel("Venue").fill("South Hall");
  await details.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("heading", { name: "Past regional" }).waitFor();
  await page.getByText("April 9, 2026").waitFor();
  await page.getByText("· South Hall").waitFor();
  await page.reload();
  await mount(page);
  assert.equal(await details.getByLabel("Event name").inputValue(), "Past regional");
});

test("event teams can be created, edited and removed from their own menu, and rounds use script questions", async (t) => {
  const event = {
    id: crypto.randomUUID(),
    name: "Regional",
    date: "2026-03-04",
    venue: "",
    matches: [],
    rooms: ["Hall"],
    teams: ["North", "South"],
    checkedInTeams: ["North", "South"],
    questions: [
      { id: "old", text: "Previously imported question" },
      { id: "scripted", text: "Round question" },
    ],
    roundPlans: {},
  };
  const mount = await browserFixture(
    "event-roster-and-script",
    `
    import { createRoot } from "react-dom/client";
    import { MantineProvider } from "@mantine/core";
    import "@mantine/core/styles.css";
    import { EventPage } from "./src/pages/events/Events";
    createRoot(document.getElementById("app")).render(<MantineProvider><EventPage eventId="${event.id}" /></MantineProvider>);
  `,
  );
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.routeWebSocket("**/realtime/**", () => {});
  await page.route("https://app.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
  );
  await page.route("**/rest/v1/**", (route) => {
    const resource = new URL(route.request().url()).pathname.split("/").pop();
    if (resource === "hosted_events") return route.fulfill({ json: [{ event }] });
    if (resource === "teams")
      return route.fulfill({ json: [{ id: "east", name: "East" }] });
    if (resource === "planner_items")
      return route.fulfill({
        json: [{ id: "plan", name: "Round script", kind: "plan", parentId: null }],
      });
    if (resource === "set_round_plan")
      event.roundPlans[1] = { planId: "plan", questionIds: ["scripted"] };
    if (resource === "rename_roster_team") {
      const { original, replacement } = route.request().postDataJSON();
      event.teams = event.teams.map((team) => (team === original ? replacement : team));
      event.checkedInTeams = event.checkedInTeams.map((team) =>
        team === original ? replacement : team,
      );
    }
    if (resource === "set_event_roster") {
      const { previous, names } = route.request().postDataJSON();
      assert.deepEqual(previous, event.teams);
      event.teams = names;
    }
    return route.fulfill({ json: [] });
  });
  await page.goto(`https://app.test/events/${event.id}/rounds/1`);
  await mount(page);
  const schedule = page.getByRole("button", { name: "Schedule matchup" });
  assert.equal(await schedule.isDisabled(), true);
  await page.getByRole("combobox", { name: "Round judge script" }).click();
  await page.getByRole("option", { name: "Round script" }).click();
  await schedule.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: /Questions/ }).click();
  assert.equal(
    (await dialog.getByText("Round question", { exact: true }).count()) > 0,
    true,
  );
  assert.equal(await page.getByText("Previously imported question").count(), 0);
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  const teamFilter = page.getByRole("combobox", { name: "Filter by team" });
  await teamFilter.click();
  await page.getByRole("option", { name: "North", exact: true }).click();
  await page.getByRole("tab", { name: "Event setup" }).click();
  assert.equal(await page.getByText("Event questions", { exact: true }).count(), 0);

  await page.getByRole("tab", { name: /Teams/ }).click();
  const create = page.getByRole("button", { name: "Create", exact: true });
  assert.ok(await create.locator("svg.tabler-icon-plus").isVisible());
  await create.click();
  await dialog.getByRole("combobox", { name: /Team name/ }).fill("East");
  await page.getByRole("option", { name: "East" }).click();
  await dialog.getByRole("button", { name: "Create team" }).click();
  await page.getByRole("checkbox", { name: "Check in East" }).waitFor();
  await page.getByRole("button", { name: "Actions for North" }).click();
  await page.getByRole("menuitem", { name: "Edit team" }).click();
  await dialog.getByRole("textbox", { name: /Team name/ }).fill("North High");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  assert.equal(
    await page.getByRole("checkbox", { name: "Check in North High" }).isChecked(),
    true,
  );
  await page.getByRole("tab", { name: "Round Configuration", exact: true }).click();
  assert.equal(await teamFilter.inputValue(), "North High");
  await page.getByRole("tab", { name: /Teams/ }).click();
  const eastActions = page.getByRole("button", { name: "Actions for East" });
  await eastActions.click();
  await page.getByRole("menuitem", { name: "Delete team" }).click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await eastActions.click();
  await page.getByRole("menuitem", { name: "Delete team" }).click();
  await dialog.getByRole("button", { name: "Delete team" }).click();
  await eastActions.waitFor({ state: "detached" });
  assert.deepEqual(event.teams, ["North High", "South"]);
});
