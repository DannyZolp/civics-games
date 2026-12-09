import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { browserFixture } from "./browser-fixture.mjs";

test("school directory creates a school, groups school teams, and links existing roster teams by ID", async (t) => {
  const mount = await browserFixture(
    "schools",
    `
    import { createRoot } from "react-dom/client";
    import { MantineProvider } from "@mantine/core";
    import "@mantine/core/styles.css";
    import { Route } from "wouter";
    import { NavbarSimple } from "./src/components/NavbarSimple/NavbarSimple";
    import { Schools, SchoolDetails } from "./src/pages/schools/Schools";
    createRoot(document.getElementById("app")).render(<MantineProvider>
      <NavbarSimple/><Route path="/schools" component={Schools}/>
      <Route path="/schools/:id">{({id}) => <SchoolDetails id={id}/>}</Route>
    </MantineProvider>);
  `,
  );
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(4000);
  const schoolId = "12345678-0000-4000-8000-000000000001";
  const oldTeam = "12345678-0000-4000-8000-000000000002";
  const newTeam = "12345678-0000-4000-8000-000000000003";
  const eventId = "12345678-0000-4000-8000-000000000004";
  const seasonId = "12345678-0000-4000-8000-000000000005";
  const archived = "12345678-0000-4000-8000-000000000006";
  let school;
  let linked = false;
  const members = [];
  const writes = [];
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.hostname === "app.test")
      return route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' });
    const resource = url.pathname.split("/").pop();
    if (resource === "schools") {
      if (req.method() === "POST") {
        school = { id: schoolId, name: req.postDataJSON().name };
        return route.fulfill({ json: { id: schoolId } });
      }
      return route.fulfill({
        json: school ? [{ ...school, teams: [{ count: members.length }] }] : [],
      });
    }
    if (resource === "school_teams") return route.fulfill({ json: members });
    if (resource === "teams") {
      if (req.method() === "PATCH") {
        assert.equal(url.searchParams.get("school_id"), "eq." + schoolId);
        assert.equal(url.searchParams.get("id"), "eq." + oldTeam);
        assert.equal(req.postDataJSON().school_id, null);
        members.splice(
          members.findIndex((m) => m.id === oldTeam),
          1,
        );
        linked = false;
        return route.fulfill({ json: { id: oldTeam } });
      }
      return route.fulfill({
        json: [
          {
            id: oldTeam,
            name: "Existing roster team",
            school_id: linked ? schoolId : null,
          },
        ],
      });
    }
    if (resource === "competitions")
      return route.fulfill({ json: [{ id: seasonId, name: "2025 Season" }] });
    if (resource === "events")
      return route.fulfill({
        json: [
          {
            id: eventId,
            name: "Regionals",
            date: "2027-03-01",
            competition_results: null,
          },
          {
            id: archived,
            name: "Archived event",
            date: "2025-01-01",
            competition_results: { event_id: archived },
          },
        ],
      });
    if (resource === "add_school_team") {
      const args = req.postDataJSON();
      writes.push(args);
      if (args.existing_team) {
        linked = true;
        members.push({
          id: oldTeam,
          name: "Existing roster team",
          placements: [
            { seasonId, seasonName: "2025 Season", eventId: null, eventName: null },
            {
              seasonId,
              seasonName: "2025 Season",
              eventId: archived,
              eventName: "Archived event",
            },
          ],
        });
      } else {
        members.push({
          id: newTeam,
          name: "Lincoln Team #1",
          placements: [
            { seasonId: null, seasonName: null, eventId, eventName: "Regionals" },
          ],
        });
      }
      return route.fulfill({ json: args.existing_team ?? newTeam });
    }
    return route.abort();
  });
  await page.goto("https://app.test/");
  await mount(page);
  await page.getByRole("link", { name: "Schools" }).click();
  await page.getByRole("button", { name: "Create", exact: true }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("School name").fill("Lincoln");
  await dialog.getByRole("button", { name: "Create school" }).click();
  await page.getByRole("heading", { name: "Lincoln" }).waitFor();
  await page.getByRole("button", { name: "Add team" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Season or event" }).click();
  assert.equal(await page.getByRole("option", { name: /Archived event/ }).count(), 0);
  await page.getByRole("option", { name: /Regionals/ }).click();
  await dialog.getByRole("button", { name: "Add team" }).click();
  await page.getByText("Lincoln Team #1", { exact: true }).waitFor();
  assert.equal(
    await page.getByRole("link", { name: "Regionals" }).getAttribute("href"),
    "/events/" + eventId,
  );
  await page.getByRole("button", { name: "Add team" }).click();
  await page.getByText("Existing team", { exact: true }).click();
  await dialog.getByRole("combobox", { name: "Team", exact: true }).click();
  await page.getByRole("option", { name: "Existing roster team" }).click();
  await dialog.getByRole("combobox", { name: "Season or event" }).click();
  await page.getByRole("option", { name: "2025 Season" }).click();
  await dialog.getByRole("button", { name: "Add team" }).click();
  await page.getByRole("link", { name: "2025 Season" }).waitFor();
  assert.equal(await page.getByText("Existing roster team", { exact: true }).count(), 1);
  assert.equal(
    await page.getByRole("link", { name: "Archived event" }).getAttribute("href"),
    "/competitions/" + seasonId + "/" + archived,
  );
  assert.deepEqual(writes, [
    {
      target_school: schoolId,
      existing_team: null,
      target_event: eventId,
      target_season: null,
    },
    {
      target_school: schoolId,
      existing_team: oldTeam,
      target_event: null,
      target_season: seasonId,
    },
  ]);
  await page
    .getByRole("button", { name: "Unlink Existing roster team from school" })
    .click();
  await dialog.getByRole("button", { name: "Unlink team" }).click();
  await page.getByRole("link", { name: "2025 Season" }).waitFor({ state: "detached" });
  await page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("link", { name: "Schools" })
    .click();
  await page.getByRole("link", { name: "Lincoln 1 team" }).waitFor();
});
