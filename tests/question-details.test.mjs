import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";
import { browserFixture } from "./browser-fixture.mjs";

const id = "10000000-0000-4000-8000-000000000001";
const part = "20000000-0000-4000-8000-000000000001";
const category = "30000000-0000-4000-8000-000000000001";
let browser;
let mount;
before(async () => {
  mount = await browserFixture(
    "question-details",
    `
    import { createRoot } from "react-dom/client";
    import { MantineProvider } from "@mantine/core";
    import { Notifications } from "@mantine/notifications";
    import "@mantine/core/styles.css";
    import "@mantine/tiptap/styles.css";
    import { Route, Switch } from "wouter";
    import { CreateQuestionPage, ExistingQuestionPage } from "./src/pages/questions/QuestionPage";
    import { QuestionBank } from "./src/pages/questions/questions";
    createRoot(document.getElementById("app")).render(<MantineProvider><Notifications /><Switch>
      <Route path="/questions" component={QuestionBank}/>
      <Route path="/questions/new"><CreateQuestionPage /></Route>
      <Route path="/questions/:id/:action?">{params => <ExistingQuestionPage {...params}/>}</Route>
    </Switch></MantineProvider>);
  `,
  );
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
});

async function open(
  t,
  path,
  {
    multipart = false,
    interceptPatch,
    failFirstInsert = false,
    initialNotes = null,
    answerText = "First answer",
  } = {},
) {
  const page = await browser.newPage();
  t.after(() => page.close());
  page.setDefaultTimeout(5000);
  const row = {
    id,
    text: "Original question",
    public: false,
    categoryId: null,
    internalDifficulty: "low",
    internalDevelopingStoryRisk: "medium",
    internalNotes: initialNotes,
    updatedAt: "2026-01-01T00:00:00Z",
    createdAt: "2026-01-01T00:00:00Z",
    answer_parts: [{ id: part, text: answerText }],
    answerEvaluationExpression: part,
  };
  if (multipart) {
    const second = crypto.randomUUID();
    row.answer_parts.push({ id: second, text: "Second answer" });
    row.answerEvaluationExpression += " OR " + second;
  }
  const categories = [{ id: category, name: "Civics" }];
  const inserts = [];
  let writes = 0;
  let attempts = 0;
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === "app.test")
      return route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' });
    if (url.pathname.endsWith("/rpc/question_usage"))
      return route.fulfill({ json: { timesAsked: 0, scripts: [] } });
    if (url.pathname.endsWith("/categories") && request.method() === "POST") {
      const newCategory = { id: crypto.randomUUID(), name: request.postDataJSON().name };
      categories.push(newCategory);
      return route.fulfill({ status: 201, json: newCategory });
    }
    if (url.pathname.endsWith("/categories")) return route.fulfill({ json: categories });
    if (url.pathname.endsWith("/questions") && request.method() === "GET")
      return route.fulfill({
        json: [row],
        headers: {
          "content-range": "0-0/1",
          "access-control-expose-headers": "content-range",
        },
      });
    if (url.pathname.endsWith("/questions") && request.method() === "POST") {
      inserts.push(request.postDataJSON());
      if (failFirstInsert && inserts.length === 1)
        return route.fulfill({ status: 403, json: { message: "Question save failed" } });
      return route.fulfill({ status: 201, json: { id } });
    }
    if (url.pathname.endsWith("/questions") && request.method() === "PATCH") {
      assert.equal(url.searchParams.get("id"), "eq." + id);
      const failure = await interceptPatch?.(++attempts);
      if (failure) return route.fulfill({ status: 403, json: { message: failure } });
      if (url.searchParams.get("updated_at") !== "eq." + row.updatedAt)
        return route.fulfill({ json: [] });
      const body = request.postDataJSON();
      writes++;
      Object.assign(row, {
        text: body.text,
        public: body.public,
        answer_parts: body.answer_parts,
        answerEvaluationExpression: body.answer_evaluation_expression,
        categoryId: body.category_id,
        internalDifficulty: body.internal_difficulty,
        internalNotes: body.internal_notes,
        internalDevelopingStoryRisk: body.internal_developing_story_risk,
        updatedAt: new Date(2e12 + writes).toISOString(),
      });
      return route.fulfill({ json: [row] });
    }
    return route.abort();
  });
  await page.goto("https://app.test" + path);
  await mount(page);
  return { page, row, inserts, categories, writes: () => writes };
}

async function until(check) {
  const end = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > end) assert.ok(check(), "Timed out waiting for saved state");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

test("text and metadata autosave while answers save explicitly", async (t) => {
  const { page, row } = await open(t, "/questions?limit=10");
  await page.getByRole("link", { name: "Original question" }).click();
  await page.getByRole("heading", { name: "Original question", level: 1 }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "Question details" }).count(), 0);
  await page.getByRole("button", { name: /^Edit question text/ }).click();
  assert.equal(await page.getByRole("button", { name: "Save changes" }).count(), 0);
  const question = page.getByRole("textbox", { name: "Question", exact: true });
  await question.fill("Edited question");
  await until(() => row.text === "Edited question");
  await question.press("Escape");
  await page.getByRole("heading", { name: "Edited question" }).waitFor();

  const answer = page.getByRole("button", { name: "Edit answer", exact: true });
  const pencil = answer.locator("svg");
  const answerText = answer.locator(":scope > span");
  const underline = () =>
    answerText.evaluate((element) => getComputedStyle(element).textDecorationLine);
  const restingSize = await answer.boundingBox();
  assert.equal(
    await pencil.evaluate((element) => getComputedStyle(element).opacity),
    "1",
  );
  assert.equal(await underline(), "none");
  await page.getByRole("button", { name: /^Edit question text/ }).focus();
  await page.keyboard.press("Tab");
  assert.equal(
    await answer.evaluate((element) => element.matches(":focus-visible")),
    true,
  );
  assert.equal(await underline(), "underline");
  await page.keyboard.press("Tab");
  assert.equal(await underline(), "none");
  await answer.getByText("First answer").hover();
  assert.deepEqual(await answer.boundingBox(), restingSize);
  assert.equal(await underline(), "underline");
  assert.ok(
    (await pencil.boundingBox()).x >=
      (await answerText.boundingBox()).x + (await answerText.boundingBox()).width,
  );
  await answer.click();
  const dialog = page.getByRole("dialog", { name: "Edit answer" });
  const answerInput = dialog.getByRole("textbox", { name: "Answer", exact: true });
  await answerInput.fill("Edited answer");
  await page.getByRole("button", { name: "Save answer" }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(
    await answer.evaluate((element) => document.activeElement === element),
    true,
  );
  await page.getByText("Edited answer", { exact: true }).waitFor();
  await until(() => row.answer_parts[0].text === "Edited answer");
  assert.deepEqual(row.answer_parts, [{ id: part, text: "Edited answer" }]);
  assert.equal(row.answerEvaluationExpression, part);

  await page.getByRole("combobox", { name: "Category" }).click();
  await page.getByRole("option", { name: "Civics" }).click();
  const hard = await page
    .getByRole("radio", { name: "Hard", exact: true })
    .getAttribute("id");
  await page.locator(`label[for="${hard}"]`).click();
  await page.getByRole("slider", { name: "Developing story risk" }).press("ArrowRight");
  const notes = page.getByRole("textbox", { name: "Notes" });
  await notes.fill("New notes");
  await notes.press("Escape");
  assert.equal(
    await notes.evaluate((element) => element === document.activeElement),
    false,
  );
  await until(() => row.internalNotes === "New notes");
  assert.deepEqual(
    [row.categoryId, row.internalDifficulty, row.internalDevelopingStoryRisk],
    [category, "hard", "hard"],
  );
  await page.goBack();
  await page.getByRole("heading", { name: "Question Bank" }).waitFor();
  assert.equal(new URL(page.url()).search, "?limit=10");
});

test("wrapped answers keep a visible pencil on the right and open the editor from the text", async (t) => {
  const answerText = "Anyone may attend and speak for or against the bill. "
    .repeat(6)
    .trim();
  const { page } = await open(t, "/questions/" + id, { answerText });
  await page.setViewportSize({ width: 360, height: 800 });
  const answer = page.getByRole("button", { name: "Edit answer", exact: true });
  const text = answer.getByText(answerText, { exact: true });
  const lines = await text.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return [...range.getClientRects()].map((rect) => rect.right);
  });
  const icon = await answer.locator("svg").boundingBox();
  assert.ok(lines.length > 1);
  assert.ok(icon.x >= Math.max(...lines));
  assert.ok(icon.x + icon.width <= 360);
  await text.hover();
  assert.equal(
    await text.locator("..").evaluate((el) => getComputedStyle(el).textDecorationLine),
    "underline",
  );
  await text.click();
  assert.equal(
    await page
      .getByRole("dialog")
      .getByRole("textbox", { name: "Answer", exact: true })
      .inputValue(),
    answerText,
  );
});

test("the answer modal traps focus, isolates drafts from in-flight autosaves and discards on Escape or Cancel", async (t) => {
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const { page, row, writes } = await open(t, "/questions/" + id, {
    interceptPatch: async (attempt) => {
      if (attempt === 1) {
        started.resolve();
        await release.promise;
      }
    },
  });
  const notes = page.getByRole("textbox", { name: "Notes" });
  await notes.fill("Notes can save separately");
  await started.promise;

  const answer = page.getByRole("button", { name: "Edit answer" });
  await answer.locator("svg").waitFor();
  await answer.click();
  const dialog = page.getByRole("dialog", { name: "Edit answer" });
  const input = dialog.getByRole("textbox", { name: "Answer", exact: true });
  const cancel = dialog.getByRole("button", { name: "Cancel" });
  assert.equal(await dialog.getAttribute("aria-modal"), "true");
  await page.waitForFunction(() =>
    document.activeElement?.matches("input[data-autofocus]"),
  );
  assert.equal(
    await dialog.getByRole("button", { name: "Save answer" }).isDisabled(),
    true,
  );
  await input.fill("Not yet saved");
  await cancel.focus();
  await page.keyboard.press("Tab");
  assert.equal(
    await dialog.evaluate((element) => element.contains(document.activeElement)),
    true,
  );
  release.resolve();
  await until(() => row.internalNotes === "Notes can save separately");
  assert.equal(row.answer_parts[0].text, "First answer");
  assert.equal(await input.inputValue(), "Not yet saved");
  await input.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(
    await answer.evaluate((element) => document.activeElement === element),
    true,
  );
  await answer.press("Enter");
  assert.equal(await input.inputValue(), "First answer");
  await input.fill("Also discarded");
  await cancel.click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(
    await answer.evaluate((element) => document.activeElement === element),
    true,
  );
  assert.equal(writes(), 1);
});

test("a saved answer draft can recover from concurrent updates without overwriting metadata", async (t) => {
  const { page, row, writes } = await open(t, "/questions/" + id);
  await page.getByRole("button", { name: "Edit answer" }).click();
  await page.getByRole("textbox", { name: "Answer", exact: true }).fill("My answer");
  row.updatedAt = "2026-04-12T00:00:00Z";
  row.answer_parts[0].text = "Remote answer";
  row.internalNotes = "New metadata";
  await page.getByRole("button", { name: "Save answer" }).click();
  await page.getByRole("alert").getByText("Answer not saved").waitFor();
  assert.equal(row.answer_parts[0].text, "Remote answer");
  await page.getByRole("button", { name: "Keep my edit" }).click();
  await until(() => row.answer_parts[0].text === "My answer");
  assert.equal(row.internalNotes, "New metadata");
  assert.equal(writes(), 1);
});

test("publishing needs confirmation and making a question private saves immediately", async (t) => {
  const { page, row, writes } = await open(t, "/questions/" + id);
  const visibility = page.getByRole("switch", { name: "Public visibility" });
  const dialog = page.getByRole("dialog", {
    name: "Are you sure you want to make this visible?",
  });
  await visibility.press("Space");
  await dialog.getByText("Are you sure you want to make this visible?").waitFor();
  assert.equal(writes(), 0);
  assert.equal(await visibility.isChecked(), false);
  await page.getByText("Private", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "hidden" });
  await visibility.click();
  await dialog.getByRole("button", { name: "Cancel" }).press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(writes(), 0);
  await visibility.press("ArrowRight");
  const publish = dialog.getByRole("button", { name: "Make public" });
  assert.match(await publish.getAttribute("style"), /--mantine-color-red-filled/);
  await publish.click();
  await until(() => row.public);
  assert.equal(await visibility.isChecked(), true);
  await page.getByText("Public", { exact: true }).waitFor();
  await visibility.press("ArrowLeft");
  await until(() => !row.public);
  assert.equal(writes(), 2);
});

test("visibility switch shows failed saves and supports discard and retry", async (t) => {
  const { page, row } = await open(t, "/questions/" + id, {
    interceptPatch: (attempt) => (attempt <= 2 ? "Could not change visibility." : null),
  });
  const visibility = page.getByRole("switch", { name: "Public visibility" });
  const publish = async () => {
    await visibility.click();
    await page.getByRole("dialog").getByRole("button", { name: "Make public" }).click();
    await page.getByText("Public (unsaved)", { exact: true }).waitFor();
  };
  await publish();
  assert.equal(row.public, false);
  await page.getByRole("button", { name: "Discard edit" }).click();
  await page.getByText("Private", { exact: true }).waitFor();
  assert.equal(await visibility.isChecked(), false);
  await publish();
  await page.getByRole("button", { name: "Retry" }).click();
  await until(() => row.public);
  await page.getByText("Public", { exact: true }).waitFor();
});

test("legacy edit links open the detail page and multipart logic can be edited there", async (t) => {
  const { page, row } = await open(t, `/questions/${id}/edit?limit=10`, {
    multipart: true,
  });
  const answer = page.getByRole("button", { name: "Edit answer" });
  await answer.waitFor();
  assert.equal(new URL(page.url()).pathname, "/questions/" + id);
  assert.equal(new URL(page.url()).search, "?limit=10");
  await answer.focus();
  await answer.press("Enter");
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "Part A",
  );
  await page.getByRole("textbox", { name: "Part A" }).fill("New first answer");
  const logic = page.getByRole("combobox", { name: "Answer logic" });
  await logic.focus();
  const suggestions = page.getByRole("listbox", {
    name: "Answer parts and logic operators",
  });
  await suggestions.waitFor();
  const menuBounds = await suggestions.boundingBox();
  const dialogBounds = await page
    .getByRole("dialog", { name: "Edit answer" })
    .boundingBox();
  assert.ok(
    menuBounds.y >= dialogBounds.y &&
      menuBounds.y + menuBounds.height <= dialogBounds.y + dialogBounds.height + 1,
    "Suggestions should fit inside the dialog without adding scroll space",
  );
  await logic.evaluate((element) => {
    const op = Array.from(element.querySelector("p").childNodes).find((node) =>
      node.textContent.includes("OR"),
    );
    const range = document.createRange();
    range.selectNodeContents(op);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
  });
  await page.keyboard.insertText(" AND ");
  await page.getByRole("button", { name: "Save answer" }).click();
  await until(() => row.answerEvaluationExpression.includes("AND"));
  await page.getByRole("checkbox", { name: "New first answer" }).waitFor();
  assert.equal(row.answerEvaluationExpression, part + " AND " + row.answer_parts[1].id);
  assert.equal(row.answer_parts[1].text, "Second answer");
  await answer.click();
  await page.getByRole("button", { name: "Remove Part A" }).click();
  await page.getByRole("button", { name: "Save answer" }).click();
  await until(() => row.answer_parts.length === 1);
  await page.getByText("Second answer", { exact: true }).waitFor();
  assert.equal(row.answer_parts.length, 1);
  assert.equal(row.answerEvaluationExpression, row.answer_parts[0].id);
});

test("concurrent edits to the same field allow recovering the latest stored version or keeping the draft", async (t) => {
  const { page, row, writes } = await open(t, "/questions/" + id);
  const notes = page.getByRole("textbox", { name: "Notes" });
  await notes.fill("My draft");
  row.updatedAt = "2026-04-12T00:00:00Z";
  row.internalNotes = "Another editor’s notes";
  await notes.press("Escape");
  await page.getByRole("alert").waitFor();
  assert.equal(await notes.innerText(), "My draft");
  assert.equal(writes(), 0);
  await page.getByRole("button", { name: "Use latest version" }).click();
  assert.equal(await notes.innerText(), row.internalNotes);
  await notes.fill("Reconciled notes");
  row.updatedAt = "2026-05-12T00:00:00Z";
  row.internalNotes = "Third version";
  await notes.press("Escape");
  await page.getByRole("button", { name: "Keep my edit" }).click();
  await until(() => row.internalNotes === "Reconciled notes");
  assert.equal(writes(), 1);
});

test("delayed writes preserve newer edits to the same field and other fields across navigation", async (t) => {
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const { page, row } = await open(t, "/questions/" + id, {
    interceptPatch: async (attempt) => {
      if (attempt === 1) {
        started.resolve();
        await release.promise;
      }
    },
  });
  const notes = page.getByRole("textbox", { name: "Notes" });
  await notes.fill("First edit");
  await started.promise;
  await notes.fill("Latest notes");
  await page.getByRole("button", { name: /^Edit question text/ }).click();
  const question = page.getByRole("textbox", { name: "Question", exact: true });
  await question.fill("New wording");
  await page.getByRole("link", { name: "Question Bank" }).click();
  await page.getByRole("heading", { name: "Question Bank" }).waitFor();
  release.resolve();
  await until(() => row.text === "New wording" && row.internalNotes === "Latest notes");
});

test("a failed save retains the draft and retries safely over unrelated remote edits", async (t) => {
  const { page, row, writes } = await open(t, "/questions/" + id, {
    interceptPatch: (attempt) => (attempt === 1 ? "Database unavailable" : undefined),
  });
  const notes = page.getByRole("textbox", { name: "Notes" });
  await notes.fill("Keep this draft");
  await notes.press("Escape");
  await page.getByRole("alert").getByText("Database unavailable").waitFor();
  assert.equal(await notes.innerText(), "Keep this draft");
  row.text = "Another editor’s wording";
  row.updatedAt = "2026-06-12T00:00:00Z";
  await page.getByRole("button", { name: "Retry" }).click();
  await until(() => row.internalNotes === "Keep this draft");
  await page.getByRole("heading", { name: "Another editor’s wording" }).waitFor();
  assert.equal(writes(), 1);
});

test("notes render stored Markdown and legacy line breaks, with inert raw markup", async (t) => {
  const initialNotes =
    "Legacy first line\nLegacy second line\n\n**Bold** and *italic*\n\n- Listed item\n\n<script>ignored</script>\n\n[Untrusted](javascript:invalid)";
  const { page, row, writes } = await open(t, "/questions/" + id, { initialNotes });
  const notes = page.getByRole("textbox", { name: "Notes" });
  await notes.locator("strong").getByText("Bold", { exact: true }).waitFor();
  assert.equal(await notes.locator("em").innerText(), "italic");
  assert.equal(await notes.locator("li").innerText(), "Listed item");
  assert.match(await notes.innerText(), /Legacy first line\nLegacy second line/);
  assert.equal(
    await notes
      .locator("script, iframe, [onload], [onclick], a[href^='javascript:']")
      .count(),
    0,
  );
  await notes.focus();
  await notes.press("Escape");
  assert.equal(row.internalNotes, initialNotes);
  assert.equal(writes(), 0);
});

test("the notes toolbar autosaves Markdown and clearing the editor removes the note", async (t) => {
  const { page, row } = await open(t, "/questions/" + id);
  const notes = page.getByRole("textbox", { name: "Notes" });
  await notes.fill("Important");
  await notes.press("ControlOrMeta+a");
  await page.getByRole("button", { name: "Bold", exact: true }).click();
  await until(() => row.internalNotes === "**Important**");
  await notes.locator("strong").waitFor();
  await notes.press("ControlOrMeta+a");
  await notes.evaluate((element) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "- First item\n- Second item");
    element.dispatchEvent(
      new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }),
    );
  });
  await notes.getByRole("listitem").nth(1).waitFor();
  await until(() => row.internalNotes?.includes("Second item"));
  assert.match(row.internalNotes.trim(), /^[-*] First item\n+[-*] Second item$/);
  await notes.fill("");
  await notes.press("Escape");
  await until(() => row.internalNotes === null);
});

for (const duplicate of [false, true]) {
  test(`${duplicate ? "duplicate" : "new"} question submits notes as Markdown`, async (t) => {
    const { page, inserts } = await open(
      t,
      duplicate ? "/questions/" + id + "/duplicate" : "/questions/new",
      {
        initialNotes: "**Original note**",
      },
    );
    if (!duplicate)
      await page
        .getByPlaceholder("What are the three branches of government?")
        .fill("New question");
    const next = page.getByRole("button", { name: "Next", exact: true });
    await next.click();
    if (!duplicate)
      await page.getByRole("textbox", { name: "Answer", exact: true }).fill("An answer");
    await next.click();
    const notes = page.getByRole("textbox", { name: "Notes" });
    if (duplicate) await notes.locator("strong").waitFor();
    else {
      await notes.fill("Created note");
      await notes.press("ControlOrMeta+a");
      await page.getByRole("button", { name: "Bold", exact: true }).click();
    }
    await page.getByRole("button", { name: "Create Question" }).click();
    await until(() => inserts.length === 1);
    assert.equal(
      inserts[0].internal_notes,
      duplicate ? "**Original note**" : "**Created note**",
    );
  });
}

test("the new-question wizard reuses a newly created category when the question save is retried", async (t) => {
  const { page, categories, inserts } = await open(t, "/questions/new", {
    failFirstInsert: true,
  });
  await page
    .getByPlaceholder("What are the three branches of government?")
    .fill("What is a town meeting?");
  const next = page.getByRole("button", { name: "Next", exact: true });
  await next.click();
  await page
    .getByRole("textbox", { name: "Answer", exact: true })
    .fill("A local assembly");
  await next.click();
  await page.getByRole("combobox", { name: "Category" }).fill("Local government");
  await page
    .getByRole("option", { name: "Create new category “Local government”" })
    .click();
  const submit = page.getByRole("button", { name: "Create Question" });
  await submit.click();
  await page.getByText("Question save failed", { exact: true }).waitFor();
  assert.equal(
    await page.getByRole("combobox", { name: "Category" }).inputValue(),
    "Local government",
  );
  await submit.click();
  await page.waitForURL("**/questions/" + id);
  const created = categories.filter(({ name }) => name === "Local government");
  assert.equal(created.length, 1);
  assert.deepEqual(
    inserts.map((row) => row.category_id),
    [created[0].id, created[0].id],
  );
});

test("clearing a multipart answer in the new-question wizard keeps the other answer and its focus", async (t) => {
  const { page, inserts } = await open(t, "/questions/new");
  await page
    .getByPlaceholder("What are the three branches of government?")
    .fill("Name a branch of government.");
  const next = page.getByRole("button", { name: "Next", exact: true });
  await next.click();
  const answer = page.getByRole("textbox", { name: "Answer", exact: true });
  await answer.fill("Judicial");
  await page.getByRole("button", { name: "Add Part" }).click();
  await page.getByRole("textbox", { name: "Part B" }).fill("Legislative");
  await page.getByRole("textbox", { name: "Part A" }).fill("");
  await answer.waitFor();
  await page.waitForFunction(() => document.activeElement?.value === "Legislative");
  assert.equal(await answer.inputValue(), "Legislative");
  await next.click();
  await page.getByRole("button", { name: "Create Question" }).click();
  await page.waitForURL("**/questions/" + id);
  assert.equal(inserts[0].answer_parts.length, 1);
  assert.equal(inserts[0].answer_parts[0].text, "Legislative");
  assert.equal(inserts[0].answer_evaluation_expression, inserts[0].answer_parts[0].id);
});

test("an incomplete multipart answer cannot be saved and Escape discards the draft", async (t) => {
  const { page, row, writes } = await open(t, "/questions/" + id);
  const answer = page.getByRole("button", { name: "Edit answer" });
  await answer.click();
  await page.getByRole("button", { name: "Add Part" }).click();
  const newPart = page.getByRole("textbox", { name: "Part B" });
  await newPart.fill("Unreferenced draft");
  assert.equal(
    await page.getByRole("button", { name: "Save answer" }).isDisabled(),
    true,
  );
  await newPart.press("Escape");
  await page.getByText("First answer", { exact: true }).waitFor();
  await answer.click();
  assert.equal(
    await page.getByRole("textbox", { name: "Answer", exact: true }).inputValue(),
    "First answer",
  );
  assert.deepEqual(row.answer_parts, [{ id: part, text: "First answer" }]);
  assert.equal(writes(), 0);
});

test("a single answer can gain another part, and a new category can be created inline", async (t) => {
  const { page, row } = await open(t, "/questions/" + id);
  await page.getByRole("button", { name: "Edit answer" }).click();
  await page.getByRole("button", { name: "Add Part" }).click();
  await page.getByRole("textbox", { name: "Part B" }).fill("Alternate answer");
  const logic = page.getByRole("combobox", { name: "Answer logic" });
  await logic.click();
  await logic.press("End");
  await logic.pressSequentially(" OR Part B", { delay: 20 });
  await page.getByRole("option", { name: /^Part B/ }).click();
  await page.getByRole("button", { name: "Save answer" }).click();
  await page.getByRole("dialog", { name: "Edit answer" }).waitFor({ state: "hidden" });
  await until(() => row.answer_parts.length === 2);
  await page.getByRole("checkbox", { name: "Alternate answer" }).waitFor();
  assert.equal(row.answerEvaluationExpression, part + " OR " + row.answer_parts[1].id);
  await page.getByRole("combobox", { name: "Category" }).fill("City government");
  await page
    .getByRole("option", { name: "Create new category “City government”" })
    .click();
  await until(() => row.categoryId);
  assert.equal(
    await page.getByRole("combobox", { name: "Category" }).inputValue(),
    "City government",
  );
});
