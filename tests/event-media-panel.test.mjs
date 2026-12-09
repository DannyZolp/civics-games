import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { browserFixture } from "./browser-fixture.mjs";

test("each linked part can be deleted after confirmation, including unavailable and incomplete recordings", async (t) => {
  const mount = await browserFixture(
    "event-media-panel",
    `
    import { createRoot } from "react-dom/client";
    import { MantineProvider } from "@mantine/core";
    import "@mantine/core/styles.css";
    import { EventMedia } from "./src/pages/competitions/EventMedia";
    createRoot(document.getElementById("app")).render(<MantineProvider>
      <EventMedia eventId="event" refreshEvent={async () => { window.eventRefreshes++; }} />
    </MantineProvider>);
  `,
  );
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  let clips = ["ready", "pending", "failed", "unavailable"].map((status, index) => ({
    id: "recording-" + index,
    part: index + 1,
    status,
    hasTranscript: false,
  }));
  let failDelete = true;
  const requests = [];
  await page.route("https://app.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
  );
  await page.route("**/rpc/list_match_recording_links", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/functions/v1/event-media", (route) => {
    const request = route.request().postDataJSON();
    if (!request.action)
      return route.fulfill({
        json: {
          clips,
          unavailable: clips.filter((c) => c.status === "unavailable").length,
        },
      });
    requests.push(request);
    if (failDelete)
      return route.fulfill({
        status: 503,
        json: { error: "Storage is unavailable. Try again." },
      });
    clips = clips.filter((c) => c.id !== request.videoId);
    return route.fulfill({ json: { deleted: true } });
  });
  await page.goto("https://app.test/");
  await page.evaluate(() => {
    window.eventRefreshes = 0;
  });
  await mount(page);
  const media = page.getByRole("region", { name: "Media", exact: true });
  const confirmation = page.getByRole("dialog", {
    name: "Delete recording",
    exact: true,
  });
  for (const part of [1, 2, 3, 4]) {
    await media.getByRole("button", { name: "Delete recording part " + part }).click();
    await confirmation.getByText("part " + part, { exact: true }).waitFor();
    if (part === 1)
      await confirmation.getByRole("button", { name: "Cancel" }).press("Escape");
    else await confirmation.getByRole("button", { name: "Cancel" }).click();
  }
  assert.equal(requests.length, 0);
  await media.getByRole("button", { name: "Delete recording part 4" }).click();
  const submit = confirmation.getByRole("button", {
    name: "Delete recording",
    exact: true,
  });
  await submit.click();
  await confirmation
    .getByRole("alert")
    .getByText("Storage is unavailable. Try again.")
    .waitFor();
  failDelete = false;
  await submit.click();
  await media.getByText("3 recordings", { exact: true }).waitFor();
  assert.equal(
    await media.getByRole("button", { name: "Delete recording part 4" }).count(),
    0,
  );
  assert.deepEqual(
    requests,
    Array(2).fill({ eventId: "event", videoId: "recording-3", action: "delete" }),
  );
  assert.equal(await page.evaluate(() => window.eventRefreshes), 1);
});
