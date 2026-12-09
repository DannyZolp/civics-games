import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { browserFixture } from "./browser-fixture.mjs";

test("the navbar footer displays the signed-in account and offers local sign-out", async (t) => {
  const mount = await browserFixture(
    "navbar-profile",
    `
    import { createRoot } from "react-dom/client";
    import App from "./src/App";
    createRoot(document.getElementById("app")).render(<App />);
    `,
  );
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const email = "riley@example.org";
  const avatar = "https://app.test/avatar.png";
  for (const [width, height, user, label] of [
    [
      1280,
      800,
      { email, user_metadata: { full_name: "Riley Evans", avatar_url: avatar } },
      "Riley Evans",
    ],
    [390, 350, { email }, email],
    [390, 844, { user_metadata: { display_name: " ", name: 7 } }, "Signed-in user"],
  ]) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.setDefaultTimeout(5000);
    let signOutRequests = 0;
    await page.route("https://app.test/**", (route) =>
      route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
    );
    await page.route(avatar, (route) =>
      route.fulfill({
        contentType: "image/png",
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNKkAAAAASUVORK5CYII=",
          "base64",
        ),
      }),
    );
    await page.route("**/auth/v1/logout**", (route) => {
      assert.equal(new URL(route.request().url()).searchParams.get("scope"), "local");
      signOutRequests++;
      return route.fulfill({ status: 204 });
    });
    // A missing route still renders the actual authenticated admin shell.
    await page.goto("https://app.test/missing-page");
    await page.evaluate((user) => {
      localStorage.setItem(
        "sb-supabase-auth-token",
        JSON.stringify({
          access_token: "test-token",
          refresh_token: "test-refresh",
          expires_at: Date.now() / 1000 + 3600,
          user: { id: "test-user", ...user },
        }),
      );
    }, user);
    await mount(page);
    if (width < 768) await page.getByRole("button", { name: "Open navigation" }).click();
    const nav = page.getByRole("navigation", { name: "Admin navigation" });
    const profile = nav.getByRole("button", {
      name: "Account menu for " + label,
      exact: true,
    });
    await profile.getByText(label, { exact: true }).waitFor();
    if (label === "Riley Evans") {
      await profile.getByText(email, { exact: true }).waitFor();
      await profile.locator('img[src="' + avatar + '"]').waitFor();
    }
    const navBox = await nav.boundingBox();
    const button = await profile.boundingBox();
    const bottom = button.y + button.height;
    assert.ok(bottom <= height && navBox.y + navBox.height - bottom < 18);
    assert.ok(button.height >= 44);
    await profile.press("Enter");
    const signOut = page.getByRole("menuitem", { name: "Sign out" });
    await signOut.waitFor();
    await signOut.press("Escape");
    await signOut.waitFor({ state: "hidden" });
    await profile.click();
    await signOut.click();
    await page.waitForURL("https://app.test/sign-in");
    await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
    assert.equal(signOutRequests, 1);
    await page.close();
  }
});
