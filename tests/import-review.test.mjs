// Install the test browser once with pnpm exec playwright-core install chromium.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { browserFixture } from "./browser-fixture.mjs";
import { chromium } from "playwright-core";

const partA = "10000000-0000-4000-8000-000000000001";
const partB = "10000000-0000-4000-8000-000000000002";
const category = "20000000-0000-4000-8000-000000000001";
const folder = { id: "20000000-0000-4000-8000-000000000003", name: "Government" };
const otherCategory = "20000000-0000-4000-8000-000000000002";
const initial = {
  text: "Question from source",
  answer_parts: [
    { id: partA, text: "First source answer" },
    { id: partB, text: "Second source answer" },
  ],
  answerEvaluationExpression: `${partA} OR ${partB}`,
  public: false,
  categoryId: category,
  internalNotes: "Notes from source",
  internalDifficulty: "medium",
  internalDevelopingStoryRisk: "low",
};
let browser;
let bundle;

before(async () => {
  // Exercise production React compilation and the complete import route with fixture-only network requests.
  bundle = await browserFixture(
    "import-review",
    `
        import { createRoot } from "react-dom/client";
        import { MantineProvider } from "@mantine/core";
        import "@mantine/core/styles.css";
        import "@mantine/tiptap/styles.css";
        import { Route } from "wouter";
        import { Notifications } from "@mantine/notifications";
        import { QuestionBank } from "./src/pages/questions/questions";
        import { ImportQuestionPage } from "./src/pages/questions/ImportQuestion/ImportQuestionPage";
        createRoot(document.getElementById("app")).render(<MantineProvider><Notifications/>
          <Route path="/questions" component={QuestionBank}/>
          <Route path="/questions/import/:step?">{({step}) => <ImportQuestionPage step={step}/>}</Route>
        </MantineProvider>);
      `,
  );
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
});

async function openImport(
  t,
  {
    path = "/questions/import/text",
    failFirstSave = false,
    draft = { input: initial, notes: {}, newCategory: null },
  } = {},
) {
  const page = await browser.newPage();
  t.after(() => page.close());
  page.setDefaultTimeout(5000);
  const saves = [];
  const newCategories = [];
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === "app.test")
      return route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' });
    if (url.pathname === "/functions/v1/question-import")
      return route.fulfill({ json: draft });
    if (url.pathname === "/rest/v1/categories" && request.method() === "POST") {
      const row = request.postDataJSON();
      newCategories.push(row.name);
      return route.fulfill({
        status: 201,
        json: { id: otherCategory, name: row.name, folderId: null, folder: null },
      });
    }
    if (url.pathname === "/rest/v1/categories")
      return route.fulfill({
        json: [
          { id: category, name: "History", folderId: null, folder: null },
          { id: otherCategory, name: "Civics", folderId: folder.id, folder },
        ],
      });
    if (url.pathname === "/rest/v1/questions" && request.method() === "POST") {
      saves.push(request.postDataJSON());
      if (failFirstSave && saves.length === 1)
        return route.fulfill({ status: 503, json: { message: "Fixture save failed" } });
      return route.fulfill({
        status: 201,
        json: { id: "30000000-0000-4000-8000-000000000001" },
      });
    }
    if (url.pathname === "/rest/v1/questions")
      return route.fulfill({
        headers: {
          "content-range": "0-0/30",
          "access-control-expose-headers": "Content-Range",
        },
        json: [{ ...initial, id: "30000000-0000-4000-8000-000000000001" }],
      });
    return route.abort();
  });
  await page.goto("https://app.test" + path);
  await bundle(page);
  return { page, saves, newCategories };
}

async function review(t, options) {
  const result = await openImport(t, options);
  const { page } = result;
  await page.getByLabel("Source text or Markdown").fill("Fixture source");
  await page.getByRole("button", { name: "Prepare draft" }).click();
  await page.getByLabel("Part A", { exact: true }).waitFor();
  return result;
}

test("text entry stays in a modal and review returns to the filtered bank page", async (t) => {
  const path = "/questions?page=2&limit=10&visibility=private";
  const { page } = await openImport(t, { path });
  await page.getByRole("link", { name: "Import", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Import questions" });
  await picker.getByRole("button", { name: "Input Question Text" }).click();
  const text = page
    .getByRole("dialog", { name: "Input Question Text" })
    .getByLabel("Source text or Markdown");
  await text.fill("A pasted question");
  assert.equal(await page.locator("h1").textContent(), "Question Bank");
  await page.goBack();
  await picker.getByRole("button", { name: "Input Question Text" }).click();
  assert.equal(await text.inputValue(), "A pasted question");
  await page.getByRole("button", { name: "Prepare draft" }).click();
  await page.getByRole("heading", { name: "Review import" }).waitFor();
  assert.equal(await page.getByRole("dialog").count(), 0);
  await page.getByRole("button", { name: "Save question" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await page.waitForURL("https://app.test" + path);
  await page.getByRole("heading", { name: "Question Bank" }).waitFor();
});

test("a CSV selected in the modal opens the file review and supports cancel", async (t) => {
  const { page } = await openImport(t, { path: "/questions" });
  await page.getByRole("link", { name: "Import", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Import questions" });
  await picker.locator('input[type="file"]').setInputFiles({
    name: "regional.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Question,Answer\nWho votes?,Citizens"),
  });
  await page.waitForURL("**/questions/import/review");
  await page.getByText("regional.csv", { exact: true }).waitFor();
  await page.getByText("0 imported · 0 skipped · 1 total").waitFor();
  assert.equal(await page.getByRole("dialog").count(), 0);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.waitForURL("https://app.test/questions");
  await page.getByRole("link", { name: "Import", exact: true }).click();
  await page.getByRole("dialog", { name: "Import questions" }).waitFor();
  await page.keyboard.press("Escape");
  await page.waitForURL("https://app.test/questions");
});

test("opening review without a source returns to the picker and closes to the bank", async (t) => {
  const { page } = await openImport(t, {
    path: "/questions/import/review?visibility=private",
  });
  await page.getByRole("dialog", { name: "Import questions" }).waitFor();
  await page.waitForURL("https://app.test/questions/import?visibility=private");
  await page.keyboard.press("Escape");
  await page.waitForURL("https://app.test/questions?visibility=private");
});

test("saving a partial edit retains the extracted fields", async (t) => {
  const { page, saves } = await review(t);
  await page
    .getByPlaceholder("What are the three branches of government?")
    .fill("Revised question");
  await page.getByRole("button", { name: "Save question" }).click();
  await page.getByRole("button", { name: "Done" }).waitFor();
  assert.deepEqual(saves, [
    {
      text: "Revised question",
      answer_parts: initial.answer_parts,
      answer_evaluation_expression: initial.answerEvaluationExpression,
      public: false,
      category_id: category,
      internal_notes: "Notes from source",
      internal_difficulty: "medium",
      internal_developing_story_risk: "low",
    },
  ]);
});

test("saving edits to answers, logic and metadata preserves them on retry", async (t) => {
  const { page, saves } = await review(t, { failFirstSave: true });
  const first = page.getByLabel("Part A", { exact: true });
  await first.fill("");
  await first.fill("Revised first answer");
  const editor = page.getByRole("combobox", { name: "Answer logic" });
  await editor.focus();
  await editor.evaluate((element) => {
    const text = Array.from(element.querySelector("p").childNodes).find((node) =>
      node.textContent.includes("OR"),
    );
    const range = document.createRange();
    range.selectNodeContents(text);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
  });
  await page.keyboard.insertText(" AND ");
  await page.getByRole("combobox", { name: "Category", exact: true }).fill("Government");
  await page
    .getByRole("group", { name: "Government", exact: true })
    .getByRole("option", { name: "Civics", exact: true })
    .click();
  await page.getByRole("button", { name: "Private" }).click();
  const notes = page.getByRole("textbox", { name: "Notes", exact: true });
  await notes.fill("Reviewer notes");
  await notes.press("ControlOrMeta+a");
  await page.getByRole("button", { name: "Bold", exact: true }).click();
  const hard = await page
    .getByRole("radio", { name: "3 stars: Hard" })
    .getAttribute("id");
  await page.locator(`label[for="${hard}"]`).click();
  const risk = page.getByRole("slider", { name: "Developing story risk" });
  await risk.focus();
  await risk.press("ArrowRight");
  const save = page.getByRole("button", { name: "Save question" });
  await save.click();
  await page.getByText("Fixture save failed").waitFor();
  await save.click();
  await page.getByRole("button", { name: "Done" }).waitFor();
  const expected = {
    text: initial.text,
    answer_parts: [{ id: partA, text: "Revised first answer" }, initial.answer_parts[1]],
    answer_evaluation_expression: `${partA} AND ${partB}`,
    public: true,
    category_id: otherCategory,
    internal_notes: "**Reviewer notes**",
    internal_difficulty: "hard",
    internal_developing_story_risk: "medium",
  };
  assert.deepEqual(saves, [expected, expected]);
});

test("intentional removal and a suggested new category survive a retry", async (t) => {
  const draft = {
    input: { ...initial, categoryId: null },
    newCategory: "Local government",
    notes: {},
  };
  const { page, saves, newCategories } = await review(t, { draft, failFirstSave: true });
  await page.getByRole("button", { name: "Remove Part A" }).click();
  const save = page.getByRole("button", { name: "Save question" });
  await save.click();
  await page.getByText("Fixture save failed").waitFor();
  await save.click();
  await page.getByRole("button", { name: "Done" }).waitFor();
  assert.deepEqual(newCategories, ["Local government"]);
  assert.equal(saves.length, 2);
  for (const row of saves) {
    assert.deepEqual(row.answer_parts, [initial.answer_parts[1]]);
    assert.equal(row.answer_evaluation_expression, partB);
    assert.equal(row.category_id, otherCategory);
  }
});
