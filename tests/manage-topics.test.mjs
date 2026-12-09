import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { browserFixture } from "./browser-fixture.mjs";

test("Manage Topics organizes topics in single-level folders from the mobile sidebar", async (t) => {
  const mount = await browserFixture(
    "manage-topics",
    `
    import { createRoot } from "react-dom/client";
    import App from "./src/App";
    createRoot(document.getElementById("app")).render(<App />);
  `,
  );
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(5000);
  const civics = { id: crypto.randomUUID(), name: "Civics" };
  let folders = [civics];
  const courts = { id: crypto.randomUUID(), name: "Courts", folderId: civics.id };
  const history = { id: crypto.randomUUID(), name: "History", folderId: null };
  let topics = [courts, history];
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === "app.test")
      return route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' });
    if (url.pathname.endsWith("/topic_folders")) {
      if (request.method() === "POST") {
        const { name } = request.postDataJSON();
        const folder = { id: crypto.randomUUID(), name };
        folders.push(folder);
        return route.fulfill({ status: 201, json: folder });
      }
      if (request.method() === "PATCH" || request.method() === "DELETE") {
        const folder = folders.find(
          (item) => "eq." + item.id === url.searchParams.get("id"),
        );
        assert.equal(url.searchParams.get("name"), "eq." + folder.name);
        if (request.method() === "PATCH") Object.assign(folder, request.postDataJSON());
        else {
          folders = folders.filter((item) => item !== folder);
          for (const topic of topics)
            if (topic.folderId === folder.id) topic.folderId = null;
        }
        return route.fulfill({ json: [{ id: folder.id }] });
      }
      return route.fulfill({ json: folders });
    }
    if (url.pathname.endsWith("/categories")) {
      if (request.method() === "POST") {
        const { name, folder_id } = request.postDataJSON();
        const row = { id: crypto.randomUUID(), name, folderId: folder_id };
        topics.push(row);
        return route.fulfill({ status: 201, json: row });
      }
      if (request.method() === "PATCH" || request.method() === "DELETE") {
        const original = topics.find(
          (item) => "eq." + item.id === url.searchParams.get("id"),
        );
        assert.equal(url.searchParams.get("name"), "eq." + original.name);
        assert.equal(
          url.searchParams.get("folder_id"),
          original.folderId ? "eq." + original.folderId : "is.null",
        );
        if (request.method() === "PATCH") {
          const { name, folder_id } = request.postDataJSON();
          Object.assign(original, { name, folderId: folder_id });
        } else topics = topics.filter((item) => item !== original);
        return route.fulfill({ json: [{ id: original.id }] });
      }
      return route.fulfill({
        json: topics.map((topic) => ({
          ...topic,
          folder: folders.find((folder) => folder.id === topic.folderId) ?? null,
        })),
      });
    }
    if (
      url.pathname.endsWith("/questions") ||
      url.pathname.endsWith("/questions_in_topic")
    ) {
      return route.fulfill({
        json: [],
        headers: {
          "content-range": "*/0",
          "access-control-expose-headers": "content-range",
        },
      });
    }
    return route.abort();
  });
  await page.goto("https://app.test/questions?limit=10&topic=" + courts.id);
  await page.evaluate(() => {
    localStorage.setItem(
      "sb-supabase-auth-token",
      JSON.stringify({
        access_token: "fixture-token",
        refresh_token: "test-refresh",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: "test-user" },
      }),
    );
  });
  await mount(page);
  await page.getByRole("heading", { name: "Question Bank" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Manage Topics" }).count(), 0);
  await page.getByRole("button", { name: "Open navigation" }).click();
  const nav = page.getByRole("navigation", { name: "Admin navigation" });
  const child = nav
    .getByRole("list", { name: "Question Bank" })
    .getByRole("link", { name: "Manage Topics", exact: true });
  const tag = child.locator('svg.tabler-icon-tag[aria-hidden="true"]');
  await tag.waitFor();
  const [tagBox, textBox, parentIcon] = await Promise.all([
    tag.boundingBox(),
    child.getByText("Manage Topics", { exact: true }).boundingBox(),
    nav
      .getByRole("link", { name: "Question Bank", exact: true })
      .locator("svg")
      .boundingBox(),
  ]);
  assert.equal(tagBox.width, parentIcon.width);
  assert.ok(tagBox.x + tagBox.width < textBox.x);
  assert.ok(
    Math.abs(tagBox.y + tagBox.height / 2 - (textBox.y + textBox.height / 2)) <= 1,
  );
  await child.press("Enter");
  await page.getByRole("heading", { name: "Manage Topics" }).waitFor();
  assert.equal(new URL(page.url()).pathname, "/questions/topics");
  assert.equal(
    await page
      .getByRole("button", { name: "Open navigation" })
      .getAttribute("aria-expanded"),
    "false",
  );
  await page.getByRole("button", { name: "Open navigation" }).click();
  assert.equal(await child.getAttribute("aria-current"), "page");
  await page.getByRole("button", { name: "Close navigation" }).click();
  const search = page.getByRole("textbox", { name: "Search topics" });
  const dialog = page.getByRole("dialog");
  const create = page.getByRole("button", { name: "Create", exact: true });
  const civicsButton = page.getByRole("button", { name: "Civics", exact: true });
  assert.equal(await civicsButton.getAttribute("aria-expanded"), "false");
  const directory = page.getByRole("list", { name: "Folders and topics" });
  await directory.getByText("History", { exact: true }).waitFor();
  const folderContents = (name) =>
    page.getByRole("list", { name: "Topics in " + name, exact: true });
  const topicActions = (name) =>
    page.getByRole("button", { name: "Actions for topic " + name, exact: true });
  const folderActions = (name) =>
    page.getByRole("button", { name: "Actions for folder " + name, exact: true });
  await folderActions("Civics").locator("svg.tabler-icon-dots-vertical").waitFor();
  await topicActions("History").locator("svg.tabler-icon-dots-vertical").waitFor();

  await create.locator('[data-position="right"] svg.tabler-icon-chevron-down').waitFor();
  await create.click();
  await page.getByRole("menuitem", { name: "New Topic", exact: true }).waitFor();
  await page.getByRole("menuitem", { name: "New Folder", exact: true }).click();
  assert.equal(await dialog.getByRole("combobox").count(), 0);
  await dialog.getByLabel("Folder name").fill("Civics");
  assert.equal(
    await dialog.getByRole("button", { name: "Create folder" }).isDisabled(),
    true,
  );
  await dialog.getByLabel("Folder name").fill("History");
  await dialog.getByRole("button", { name: "Create folder" }).click();
  await folderActions("History").press("Enter");
  await page.getByRole("menuitem", { name: "Edit folder" }).click();
  await dialog.getByLabel("Folder name").fill("Government");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  const government = page.getByRole("button", { name: "Government", exact: true });
  await government.click();
  await folderContents("Government").getByText("No topics in this folder.").waitFor();
  await folderContents("Government").getByRole("button", { name: "Add topic" }).click();
  assert.equal(
    await dialog.getByRole("combobox", { name: "Folder" }).inputValue(),
    "Government",
  );
  await dialog.getByLabel("Topic name").fill("Federalism");
  await dialog.getByRole("button", { name: "Create topic" }).click();
  await folderContents("Government").getByText("Federalism", { exact: true }).waitFor();

  await search.fill("court");
  const civicsContents = folderContents("Civics");
  await civicsContents.getByText("Courts", { exact: true }).waitFor();
  assert.equal(await topicActions("History").count(), 0);
  assert.equal(await directory.getByRole("button", { name: /^Edit/ }).count(), 0);
  const topicMenu = topicActions("Courts");
  const [labelBox, menuBox] = await Promise.all([
    civicsContents.getByText("Courts", { exact: true }).boundingBox(),
    topicMenu.boundingBox(),
  ]);
  assert.ok(menuBox.x >= labelBox.x + labelBox.width);
  await topicMenu.focus();
  await page.keyboard.press("Enter");
  const edit = page.getByRole("menuitem", { name: "Edit topic" });
  await edit.waitFor();
  await page.waitForFunction(() => document.activeElement?.closest('[role="menu"]'));
  await page.keyboard.press("ArrowDown");
  await page.waitForFunction(() => document.activeElement?.textContent === "Edit topic");
  await page.keyboard.press("Enter");
  const name = dialog.getByRole("textbox", { name: "Topic name" });
  assert.equal(await name.inputValue(), "Courts");
  await name.fill("HISTORY");
  assert.equal(
    await dialog.getByRole("button", { name: "Save changes" }).isDisabled(),
    true,
  );
  await name.fill("Court history");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await topicActions("Court history").click();
  await page.getByRole("menuitem", { name: "Move topic" }).click();
  await dialog.getByRole("combobox").click();
  await page.getByRole("option", { name: "Government", exact: true }).click();
  await dialog.getByRole("button", { name: "Move topic", exact: true }).click();
  await folderContents("Government")
    .getByText("Court history", { exact: true })
    .waitFor();
  await search.fill("");

  await create.click();
  await page.getByRole("menuitem", { name: "New Topic", exact: true }).click();
  assert.equal(
    await dialog.getByRole("combobox", { name: "Folder" }).inputValue(),
    "No folder",
  );
  await name.fill("Amendments");
  await dialog.getByRole("button", { name: "Create topic" }).click();
  await directory.getByText("Amendments", { exact: true }).waitFor();
  await directory.getByTitle("Drag Amendments").dragTo(government);
  await folderContents("Government").getByText("Amendments", { exact: true }).waitFor();
  await folderActions("Government").click();
  await page.getByRole("menuitem", { name: "Delete folder" }).click();
  await dialog.getByText(/move to the top level/).waitFor();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await folderActions("Government").click();
  await page.getByRole("menuitem", { name: "Delete folder" }).click();
  await dialog.getByRole("button", { name: "Delete folder" }).click();
  await government.waitFor({ state: "hidden" });
  await directory.getByText("Amendments", { exact: true }).waitFor();
  await topicActions("Court history").click();
  await page.getByRole("menuitem", { name: "Delete topic" }).click();
  await dialog.getByText(/uncategorized/).waitFor();
  await dialog.getByRole("button", { name: "Delete topic" }).click();
  await topicActions("Court history").waitFor({ state: "hidden" });
  await page.goBack();
  await page.getByRole("heading", { name: "Question Bank" }).waitFor();
  await page.waitForURL("**/questions?limit=10");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await nav.getByRole("link", { name: "Dashboard" }).click();
  await page.waitForURL("https://app.test/");
  await page.getByRole("button", { name: "Open navigation" }).click();
  assert.equal(await child.count(), 0);
  await nav.getByRole("link", { name: "Question Bank", exact: true }).click();
  await page.getByRole("heading", { name: "Question Bank" }).waitFor();
  await page.getByRole("button", { name: "Open navigation" }).click();
  await child.waitFor();
});
