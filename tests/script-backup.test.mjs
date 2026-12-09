import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { browserFixture } from "./browser-fixture.mjs";

test(
  "backup checkboxes animate immediately, queue the latest choice, and roll back a failed save",
  { timeout: 15000 },
  async (t) => {
    const mount = await browserFixture(
      "backup-question",
      `
    import { createRoot } from "react-dom/client";
    import { MantineProvider } from "@mantine/core";
    import "@mantine/core/styles.css";
    import { Notifications } from "@mantine/notifications";
    import { Planner } from "./src/pages/planner/Planner";
    createRoot(document.getElementById("app")).render(<MantineProvider>
      <Notifications/><Planner itemId="test-script"/>
    </MantineProvider>);
  `,
    );
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(4000);
    const id = "abc00001-0000-4000-8000-000000000001";
    const secondId = "abc00001-0000-4000-8000-000000000002";
    const plan = {
      id: "test-script",
      name: "Test script",
      kind: "plan",
      parentId: null,
      questionIds: [id, secondId],
      backupQuestionIds: [],
    };
    const writes = [];
    const controls = Array.from({ length: 3 }, () => ({
      started: Promise.withResolvers(),
      response: Promise.withResolvers(),
    }));
    const readDone = () =>
      page.waitForResponse((r) => r.url().includes("/rest/v1/planner_items"));
    const respond = async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.hostname === "app.test")
        return route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' });
      if (url.pathname.endsWith("/planner_items")) return route.fulfill({ json: [plan] });
      if (url.pathname.endsWith("/planner_preferences"))
        return route.fulfill({ json: { expanded: [] } });
      if (url.pathname.endsWith("/questions"))
        return route.fulfill({
          json: [
            { id, text: "Test question", answer_parts: [] },
            { id: secondId, text: "Second question", answer_parts: [] },
          ],
        });
      if (url.pathname.endsWith("/rpc/set_script_question_backup")) {
        assert.equal(request.method(), "POST");
        assert.equal(request.postDataJSON().script_id, "test-script");
        assert.equal(request.postDataJSON().target_question, id);
        const checked = request.postDataJSON().checked;
        const control = controls[writes.length];
        writes.push(checked);
        control.started.resolve();
        const ok = await control.response.promise;
        if (!ok)
          return route.fulfill({ status: 503, json: { message: "Fixture save failed" } });
        plan.backupQuestionIds = checked ? [id] : [];
        return route.fulfill({ status: 204, body: "" });
      }
      return route.abort();
    };
    await page.route("**/*", respond);
    await page.goto("https://app.test/judge-scripts/test-script");
    await mount(page);
    const handle = page.getByRole("button", { name: "Reorder question 1" });
    const question = page.getByText("Test question", { exact: false });
    const handleOpacity = () => handle.evaluate((el) => getComputedStyle(el).opacity);
    const questionColor = () => question.evaluate((el) => getComputedStyle(el).color);
    const normalColor = await questionColor();
    const bounds = await question.boundingBox();
    assert.equal(await handleOpacity(), "0");
    await question.hover();
    assert.equal(await handleOpacity(), "1");
    assert.deepEqual(await question.boundingBox(), bounds);
    await page.mouse.move(0, 0);
    await handle.focus();
    assert.equal(await handleOpacity(), "1");
    const menu = page.getByRole("button", { name: "Actions for question 1" });
    await menu.press("Enter");
    const checkbox = page.getByRole("menuitemcheckbox", { name: "Backup Question" });
    assert.equal(await checkbox.getAttribute("type"), "checkbox");
    await checkbox.press("Space");
    await controls[0].started.promise;
    assert.equal(await checkbox.isChecked(), true);
    await question.getByText("Backup ·").waitFor();
    assert.notEqual(await questionColor(), normalColor);
    assert.deepEqual(plan.backupQuestionIds, []);
    await checkbox.click();
    assert.equal(await checkbox.isChecked(), false);
    assert.equal(await questionColor(), normalColor);
    controls[0].response.resolve(true);
    await controls[1].started.promise;
    assert.equal(await checkbox.isChecked(), false);
    const refresh = readDone();
    controls[1].response.resolve(true);
    await refresh;
    assert.deepEqual(writes, [true, false]);
    assert.deepEqual(plan.backupQuestionIds, []);

    await checkbox.press("Enter");
    await controls[2].started.promise;
    assert.equal(await checkbox.isChecked(), true);
    controls[2].response.resolve(false);
    await page.getByText("Fixture save failed").waitFor();
    assert.equal(await checkbox.isChecked(), false);
    assert.equal(await questionColor(), normalColor);
    assert.equal(await checkbox.isVisible(), true);
    await checkbox.press("ArrowDown");
    assert.equal(
      await page
        .getByRole("menuitem", { name: "Remove from script" })
        .evaluate((item) => item === document.activeElement),
      true,
    );

    plan.backupQuestionIds = [id];
    const touchPage = await browser.newPage({
      hasTouch: true,
      viewport: { width: 390, height: 844 },
    });
    await touchPage.route("**/*", respond);
    await touchPage.goto("https://app.test/judge-scripts/test-script");
    await mount(touchPage);
    await touchPage.getByText("Backup ·").waitFor();
    assert.equal(
      await touchPage
        .getByRole("button", { name: "Reorder question 1" })
        .evaluate((el) => getComputedStyle(el).opacity),
      "1",
    );
  },
);
