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
    categories = [{ id: category, name: "Civics", folder: null, folderId: null }],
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
  const inserts = [];
  let writes = 0;
  let deleted = false;
  let attempts = 0;
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === "app.test")
      return route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' });
    if (url.pathname.endsWith("/rpc/question_usage"))
      return route.fulfill({ json: { timesAsked: 0, scripts: [] } });
    if (url.pathname.endsWith("/categories") && request.method() === "POST") {
      const newCategory = {
        id: crypto.randomUUID(),
        name: request.postDataJSON().name,
        folder: null,
        folderId: null,
      };
      categories.push(newCategory);
      return route.fulfill({ status: 201, json: newCategory });
    }
    if (url.pathname.endsWith("/categories")) return route.fulfill({ json: categories });
    if (url.pathname.endsWith("/questions") && request.method() === "GET")
      return route.fulfill({
        json: deleted ? [] : [row],
        headers: {
          "content-range": deleted ? "*/0" : "0-0/1",
          "access-control-expose-headers": "content-range",
        },
      });
    if (url.pathname.endsWith("/questions") && request.method() === "DELETE") {
      assert.equal(url.searchParams.get("id"), "eq." + id);
      assert.equal(url.searchParams.get("updated_at"), "eq." + row.updatedAt);
      deleted = true;
      return route.fulfill({ json: { id } });
    }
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
  return { page, row, inserts, categories, writes: () => writes, deleted: () => deleted };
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
  assert.equal(await page.getByRole("button", { name: "Edit answer" }).count(), 0);
  await page.getByRole("textbox", { name: "Notes" }).waitFor();
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  assert.equal(await page.getByRole("button", { name: "Save changes" }).count(), 0);
  const question = page.getByRole("textbox", { name: "Question", exact: true });
  await question.fill("Edited question");
  await until(() => row.text === "Edited question");
  const answer = page.getByRole("textbox", { name: "Answer", exact: true });
  await answer.fill("Edited answer");
  assert.equal(row.answer_parts[0].text, "First answer");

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
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("heading", { name: "Edited question" }).waitFor();
  await page.getByRole("textbox", { name: "Notes" }).getByText("New notes").waitFor();
  assert.deepEqual(row.answer_parts, [{ id: part, text: "Edited answer" }]);
  assert.equal(row.answerEvaluationExpression, part);
  await page.getByRole("link", { name: "Question Bank" }).click();
  await page.getByRole("heading", { name: "Question Bank" }).waitFor();
  assert.equal(new URL(page.url()).search, "?limit=10");
});

test("the actions menu opens duplication and delete confirmation with the bank filters intact", async (t) => {
  const { page, deleted, inserts } = await open(t, "/questions/" + id + "?limit=10");
  const actions = page.getByRole("button", { name: "Question actions" });
  const edit = page.getByRole("link", { name: "Edit", exact: true });
  await edit.waitFor();
  const editBounds = await edit.boundingBox();
  const menuBounds = await actions.boundingBox();
  assert.ok(menuBounds.x >= editBounds.x + editBounds.width);
  assert.equal(editBounds.y, menuBounds.y);
  await actions.focus();
  await actions.press("Enter");
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await page.getByRole("heading", { name: "Duplicate question" }).waitFor();
  assert.equal(
    await page.getByRole("textbox", { name: "Question" }).inputValue(),
    "Original question",
  );
  assert.equal(new URL(page.url()).search, "?limit=10");
  assert.equal(inserts.length, 0);
  await page.getByRole("link", { name: "Question details" }).click();
  await actions.click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete question" }).waitFor();
  assert.equal(new URL(page.url()).search, "?limit=10");
  assert.equal(deleted(), false);
  await page.getByRole("link", { name: "Cancel" }).click();
  await page.getByRole("heading", { name: "Question Bank" }).waitFor();
  assert.equal(new URL(page.url()).search, "?limit=10");
  assert.equal(deleted(), false);
  await page.getByRole("link", { name: "Original question" }).click();
  await actions.click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete question" }).click();
  await page.getByRole("heading", { name: "Question Bank" }).waitFor();
  assert.equal(deleted(), true);
});

test("the editable heading wraps on narrow screens and blank text prevents finishing", async (t) => {
  const { page, row } = await open(t, "/questions/" + id);
  await page.setViewportSize({ width: 360, height: 800 });
  const font = await page
    .getByRole("heading", { name: "Original question" })
    .evaluate((el) => getComputedStyle(el).fontSize);
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  const title = page.getByRole("textbox", { name: "Question", exact: true });
  const style = await title.evaluate((el) => ({
    font: getComputedStyle(el).fontSize,
    border: getComputedStyle(el).borderBottomWidth,
  }));
  assert.equal(style.font, font);
  assert.notEqual(style.border, "0px");
  await page.addStyleTag({ content: "* { transition-duration: 0s !important; }" });
  for (const scheme of ["light", "dark"]) {
    await page.evaluate(
      (scheme) =>
        document.documentElement.setAttribute("data-mantine-color-scheme", scheme),
      scheme,
    );
    await page.getByRole("button", { name: "Done" }).focus();
    const resting = await title.evaluate((el) => getComputedStyle(el).borderBottomColor);
    const categoryBorder = await page
      .getByRole("combobox", { name: "Category" })
      .evaluate((el) => getComputedStyle(el).borderBottomColor);
    assert.equal(resting, categoryBorder);
    await title.focus();
    assert.notEqual(
      await title.evaluate((el) => getComputedStyle(el).borderBottomColor),
      resting,
    );
  }
  await title.fill("A question that wraps onto the next line. ".repeat(6));
  assert.ok((await title.boundingBox()).height > 50);
  await title.fill("");
  await page.getByText("Enter a question.").waitFor();
  assert.equal(await page.getByRole("button", { name: "Done" }).isDisabled(), true);
  await title.fill("New text");
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("heading", { name: "New text" }).waitFor();
  assert.equal(row.text, "New text");
});

test("the inline answer draft survives metadata refreshes and Done waits for queued writes", async (t) => {
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const { page, row, writes } = await open(t, "/questions/" + id + "/edit", {
    interceptPatch: async (attempt) => {
      if (attempt === 1) {
        started.resolve();
        await release.promise;
      }
    },
  });
  const notes = page.getByRole("textbox", { name: "Notes" });
  await notes.fill("Pending note");
  await started.promise;
  const input = page.getByRole("textbox", { name: "Answer", exact: true });
  await input.fill("Changed answer");
  await page.getByRole("button", { name: "Done" }).click();
  assert.equal(await input.inputValue(), "Changed answer");
  assert.equal(row.answer_parts[0].text, "First answer");
  release.resolve();
  await page.getByRole("link", { name: "Edit", exact: true }).waitFor();
  assert.equal(row.internalNotes, "Pending note");
  assert.equal(row.answer_parts[0].text, "Changed answer");
  assert.equal(writes(), 2);
});

test("a saved answer draft can recover from concurrent updates without overwriting metadata", async (t) => {
  const { page, row, writes } = await open(t, "/questions/" + id + "/edit");
  await page.getByRole("textbox", { name: "Answer", exact: true }).fill("My answer");
  row.updatedAt = "2026-04-12T00:00:00Z";
  row.answer_parts[0].text = "Remote answer";
  row.internalNotes = "New metadata";
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("alert").getByText("Answer not saved").waitFor();
  assert.equal(row.answer_parts[0].text, "Remote answer");
  await page.getByRole("button", { name: "Keep my edit" }).click();
  await until(() => row.answer_parts[0].text === "My answer");
  assert.equal(row.internalNotes, "New metadata");
  assert.equal(writes(), 1);
});

test("publishing needs confirmation and making a question private saves immediately", async (t) => {
  const { page, row, writes } = await open(t, "/questions/" + id + "/edit");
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
  const { page, row } = await open(t, "/questions/" + id + "/edit", {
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

test("direct edit links open the editor and preserve question-bank filters", async (t) => {
  const { page, row } = await open(t, `/questions/${id}/edit?limit=10`, {
    multipart: true,
  });
  await page.getByRole("textbox", { name: "Part A" }).waitFor();
  assert.equal(new URL(page.url()).pathname, "/questions/" + id + "/edit");
  assert.equal(new URL(page.url()).search, "?limit=10");
  await page.getByRole("textbox", { name: "Part A" }).fill("New first answer");
  const logic = page.getByRole("combobox", { name: "Answer logic" });
  await logic.focus();
  const suggestions = page.getByRole("listbox", {
    name: "Answer parts and logic operators",
  });
  await suggestions.waitFor();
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
  await page.getByRole("button", { name: "Done" }).click();
  await until(() => row.answerEvaluationExpression.includes("AND"));
  await page.getByRole("checkbox", { name: "New first answer" }).waitFor();
  assert.equal(row.answerEvaluationExpression, part + " AND " + row.answer_parts[1].id);
  assert.equal(row.answer_parts[1].text, "Second answer");
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: "Remove Part A" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await until(() => row.answer_parts.length === 1);
  await page.getByRole("link", { name: "Edit", exact: true }).waitFor();
  assert.equal(row.answer_parts.length, 1);
  assert.equal(row.answerEvaluationExpression, row.answer_parts[0].id);
});

test("concurrent edits to the same field allow recovering the latest stored version or keeping the draft", async (t) => {
  const { page, row, writes } = await open(t, "/questions/" + id + "/edit");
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
  const { page, row } = await open(t, "/questions/" + id + "/edit", {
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
  const question = page.getByRole("textbox", { name: "Question", exact: true });
  await question.fill("New wording");
  await page.getByRole("link", { name: "Question Bank" }).click();
  await page.getByRole("heading", { name: "Question Bank" }).waitFor();
  release.resolve();
  await until(() => row.text === "New wording" && row.internalNotes === "Latest notes");
});

test("a failed save retains the draft and retries safely over unrelated remote edits", async (t) => {
  const { page, row, writes } = await open(t, "/questions/" + id + "/edit", {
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
  assert.equal(
    await page.getByRole("textbox", { name: "Question", exact: true }).inputValue(),
    "Another editor’s wording",
  );
  assert.equal(writes(), 1);
});

test("notes render stored Markdown and legacy line breaks, with inert raw markup", async (t) => {
  const initialNotes =
    "Legacy first line\nLegacy second line\n\n**Bold** and *italic*\n\n- Listed item\n\n<script>ignored</script>\n\n[Untrusted](javascript:invalid)";
  const { page, row, writes } = await open(t, "/questions/" + id + "/edit", {
    initialNotes,
  });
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

test("notes on the details page autosave Markdown and clearing the editor removes the note", async (t) => {
  const { page, row, writes } = await open(t, "/questions/" + id);
  const notes = page.getByRole("textbox", { name: "Notes" });
  await notes.fill("Draft");
  await notes.fill("Important");
  assert.equal(writes(), 0);
  await until(() => row.internalNotes === "Important");
  assert.equal(writes(), 1);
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

test("an incomplete inline multipart answer keeps the editor open without saving", async (t) => {
  const { page, row, writes } = await open(t, "/questions/" + id + "/edit");
  await page.getByRole("button", { name: "Add Part" }).click();
  const newPart = page.getByRole("textbox", { name: "Part B" });
  await newPart.fill("Unreferenced draft");
  assert.equal(await page.getByRole("button", { name: "Done" }).isDisabled(), true);
  await page.getByRole("textbox", { name: "Notes" }).focus();
  assert.equal(await newPart.inputValue(), "Unreferenced draft");
  assert.deepEqual(row.answer_parts, [{ id: part, text: "First answer" }]);
  assert.equal(writes(), 0);
});

test("a single answer can gain another part, and a new category can be created inline", async (t) => {
  const { page, row } = await open(t, "/questions/" + id + "/edit");
  await page.getByRole("button", { name: "Add Part" }).click();
  await page.getByRole("textbox", { name: "Part B" }).fill("Alternate answer");
  const logic = page.getByRole("combobox", { name: "Answer logic" });
  await logic.click();
  await logic.press("End");
  await logic.pressSequentially(" OR Part B", { delay: 20 });
  await page.getByRole("option", { name: /^Part B/ }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await until(() => row.answer_parts.length === 2);
  await page.getByRole("checkbox", { name: "Alternate answer" }).waitFor();
  assert.equal(row.answerEvaluationExpression, part + " OR " + row.answer_parts[1].id);
  await page.getByRole("link", { name: "Edit", exact: true }).click();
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

test("answer suggestions receive clicks where they overlap Category", async (t) => {
  const { page, row } = await open(t, `/questions/${id}/edit`, { multipart: true });
  await page.setViewportSize({ width: 1200, height: 1100 });
  const logic = page.getByRole("combobox", { name: "Answer logic" });
  const categoryField = page.getByRole("combobox", { name: "Category" });
  await logic.focus();
  await logic.press("End");
  const suggestions = page.getByRole("listbox", {
    name: "Answer parts and logic operators",
  });
  await suggestions.waitFor();
  const field = await categoryField.boundingBox();
  const menu = await suggestions.boundingBox();
  const left = Math.max(field.x, menu.x);
  const right = Math.min(field.x + field.width, menu.x + menu.width);
  const top = Math.max(field.y, menu.y);
  const bottom = Math.min(field.y + field.height, menu.y + menu.height);
  assert.ok(right > left && bottom > top, "The suggestions must overlap Category");
  const point = { x: (left + right) / 2, y: (top + bottom) / 2 };
  assert.ok(
    await page.evaluate(
      ({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('[role="option"]')),
      point,
    ),
  );
  const original = await logic.innerText();
  await page.mouse.click(point.x, point.y);
  assert.notEqual(await logic.innerText(), original);
  await logic.press("Escape");
  await categoryField.click();
  await page.getByRole("option", { name: "Civics", exact: true }).click();
  await until(() => row.categoryId === category);
});

test("question forms search a folder by name and assign only the selected topic ID", async (t) => {
  const folder = { id: crypto.randomUUID(), name: "Judiciary" };
  const leaf = crypto.randomUUID();
  const categories = [
    { id: leaf, name: "Supreme Court", folderId: folder.id, folder },
    { id: category, name: "Constitution", folderId: null, folder: null },
  ];
  const { page, inserts, row } = await open(t, "/questions/new", { categories });
  await page
    .getByRole("textbox", { name: "Question", exact: true })
    .fill("Who hears appeals?");
  const next = page.getByRole("button", { name: "Next", exact: true });
  await next.click();
  await page.getByRole("textbox", { name: "Answer", exact: true }).fill("A court");
  await next.click();
  const picker = page.getByRole("combobox", { name: "Category" });
  const path = "Judiciary / Supreme Court";
  const group = page.getByRole("group", { name: "Judiciary", exact: true });
  const court = group.getByRole("option", { name: "Supreme Court", exact: true });
  await picker.click();
  const unfiled = page.getByRole("option", { name: "Constitution", exact: true });
  await unfiled.waitFor();
  await court.waitFor();
  await picker.fill("Judiciary");
  await court.waitFor();
  await unfiled.waitFor({ state: "hidden" });
  await picker.fill("Court");
  await court.click();
  assert.equal(await picker.inputValue(), "Supreme Court");
  await page.getByRole("button", { name: "Create Question" }).click();
  await until(() => inserts.length === 1);
  assert.equal(inserts[0].category_id, leaf);
  assert.equal(categories.length, 2);

  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await picker.fill(path);
  await court.waitFor();
  assert.equal(
    await page.getByRole("option", { name: /Create new category/ }).count(),
    0,
  );
  await court.click();
  assert.equal(await picker.inputValue(), "Supreme Court");
  await until(() => row.categoryId === leaf);
  await picker.fill("Constitution");
  await group.waitFor({ state: "hidden" });
  await unfiled.click();
  await until(() => row.categoryId === category);
});
