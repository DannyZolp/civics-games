import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";
import { browserFixture } from "./browser-fixture.mjs";

const answer = "10000000-0000-4000-8000-000000000010";
const bank = "10000000-0000-4000-8000-000000000011";
const planId = "10000000-0000-4000-8000-000000000012";
const known = "Which branch interprets laws?";
const fresh = "What does the legislature do?";
const source =
  "Round one\n1. " + known + "\n2. " + fresh + "\nBackup questions\n3. " + known;
const candidate = {
  id: bank,
  text: known,
  answer_parts: [{ id: answer, text: "Judicial" }],
};
function draft(text, isBackup = false) {
  return {
    newCategory: null,
    notes: {},
    isBackup,
    input: {
      text,
      answer_parts: [{ id: answer, text: "Draft answer" }],
      answerEvaluationExpression: answer,
      categoryId: null,
      internalNotes: null,
      internalDifficulty: "low",
      internalDevelopingStoryRisk: "low",
      public: false,
    },
  };
}

let browser, bundle;
before(async () => {
  bundle = await browserFixture(
    "past-script-review",
    `
    import { createRoot } from "react-dom/client";
    import { MantineProvider } from "@mantine/core";
    import "@mantine/core/styles.css";
    import { Route } from "wouter";
    import { Planner } from "./src/pages/planner/Planner";
    createRoot(document.getElementById("app")).render(<MantineProvider>
      <Route path="/judge-scripts/:id?">{({ id }) => <Planner itemId={id} />}</Route>
    </MantineProvider>);`,
  );
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
});

async function open(
  t,
  {
    initialPlan,
    ambiguous = false,
    fail = false,
    parseFailure = false,
    drafts = [draft(known), draft(fresh), draft(known, true)],
  } = {},
) {
  const saves = [],
    ai = [],
    parsed = [],
    writes = [];
  const pairs = drafts.map(
    (d) =>
      `**${d.isBackup ? "Backup question" : "Question"}**\n\n${d.input.text}\n\n**Answer**\n\nDraft answer`,
  );
  let plan = initialPlan,
    questions = [];
  const page = await browser.newPage();
  t.after(() => page.close());
  page.setDefaultTimeout(6500);
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.hostname === "app.test")
      return route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' });
    const path = url.pathname.split("/").pop();
    if (
      ["POST", "PATCH", "DELETE"].includes(req.method()) &&
      !url.pathname.includes("/functions/") &&
      !["match_script_questions", "commit_imported_script"].includes(path)
    )
      writes.push(path);
    if (path === "planner_items") return route.fulfill({ json: plan ? [plan] : [] });
    if (path === "save_planner_item") {
      const { item, previous } = req.postDataJSON();
      assert.deepEqual(previous, plan);
      plan = item;
      return route.fulfill({ status: 204, body: "" });
    }
    if (path === "plans" && req.method() === "DELETE") {
      assert.equal(url.searchParams.get("id"), "eq." + plan.id);
      assert.equal(url.searchParams.get("name"), "eq." + plan.name);
      const deleted = { id: plan.id };
      plan = undefined;
      return route.fulfill({ json: [deleted] });
    }
    if (path === "planner_preferences") return route.fulfill({ json: { expanded: [] } });
    if (path === "questions") return route.fulfill({ json: questions });
    if (path === "categories") return route.fulfill({ json: [] });
    if (path === "parse-judge-script") {
      parsed.push(req.postData());
      if (parseFailure && parsed.length === 1)
        return route.fulfill({ status: 503, json: { error: "Parser unavailable" } });
      return route.fulfill({ json: pairs });
    }
    if (path === "question-import") {
      const payload = req.postDataJSON();
      ai.push(payload);
      return route.fulfill({ json: drafts[pairs.indexOf(payload.markdown)] });
    }
    if (path === "match_script_questions") {
      const matches = [candidate];
      if (ambiguous) {
        matches.push({
          ...candidate,
          id: "20000000-0000-4000-8000-000000000014",
          answer_parts: [{ id: answer, text: "Other answer" }],
        });
      }
      const { prompts } = req.postDataJSON();
      return route.fulfill({
        json: prompts.map((text) => (text === known ? matches : [])),
      });
    }
    if (path === "commit_imported_script") {
      const body = req.postDataJSON();
      saves.push(body);
      if (fail && saves.length === 1)
        return route.fulfill({ status: 503, json: { message: "Temporary failure" } });
      plan = {
        kind: "plan",
        id: body.script_id,
        name: body.script_name,
        parentId: body.parent_id,
        questionIds: body.entries.map((e) => e.id),
        backupQuestionIds: body.entries.filter((e) => e.isBackup).map((e) => e.id),
      };
      questions = body.entries.map((e) => ({
        ...draft(e.text).input,
        id: e.id,
        answer_parts: e.newQuestion?.answer_parts ?? candidate.answer_parts,
      }));
      return route.fulfill({ status: 204, body: "" });
    }
    return route.abort();
  });
  await page.goto("https://app.test/judge-scripts");
  await bundle(page);
  return { page, saves, ai, parsed, writes, pairs };
}

async function openReview(page) {
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByLabel("Script name").fill("Past round");
  await page.getByLabel("Script text").fill(source);
  await page.getByRole("button", { name: "Review questions" }).click();
}

test("pasted import saves an ordinary script with reviewed answers, order and backup roles on retry", async (t) => {
  const { page, saves, ai, parsed, writes, pairs } = await open(t, {
    fail: true,
    drafts: [
      draft(known),
      { ...draft(fresh), newCategory: "Constitution" },
      draft(known, true),
    ],
  });
  await openReview(page);
  await page.getByText("3 questions detected · 0 reviewed · 0 skipped").waitFor();
  await page.getByRole("button", { name: "Start review" }).click();
  await page.getByRole("button", { name: "Use this bank question" }).click();
  await page.getByText("3 questions detected · 1 reviewed · 0 skipped").waitFor();
  await page.getByRole("heading", { name: "Question 2 of 3" }).waitFor();
  assert.deepEqual(parsed, [source]);
  assert.deepEqual(ai.map((call) => call.markdown).sort(), [...pairs].sort());
  assert.deepEqual(writes, []);
  assert.deepEqual(saves, []);
  assert.equal(
    await page
      .getByPlaceholder("What are the three branches of government?")
      .inputValue(),
    fresh,
  );
  await page.getByRole("textbox", { name: /^Answer/ }).fill("Writes laws");
  await page.getByRole("button", { name: "Create new question" }).click();
  await page.getByRole("button", { name: "Use this bank question" }).click();
  assert.equal(
    await page.getByRole("button", { name: "Save script", exact: true }).isDisabled(),
    true,
  );
  await page.getByLabel("Include occurrence 1").uncheck();
  await page.getByRole("button", { name: "Save script", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "Temporary failure" }).waitFor();
  await page.getByRole("button", { name: "Save script", exact: true }).click();
  await page.getByRole("heading", { name: "Questions (2)" }).waitFor();
  await page.getByRole("button", { name: "Choose questions" }).waitFor();
  assert.deepEqual(writes, []);
  assert.equal(saves[1].script_name, "Past round");
  assert.equal(new URL(page.url()).pathname, "/judge-scripts/" + saves[1].script_id);
  assert.equal(saves.length, 2);
  assert.deepEqual(saves[0], saves[1]);
  const [next, backup] = saves[1].entries;
  assert.deepEqual(backup, { id: bank, text: known, isBackup: true });
  assert.equal(next.newQuestion.answer_parts[0].text, "Writes laws");
  assert.equal(next.newQuestion.text, fresh);
  assert.deepEqual(saves[1].new_categories, [
    { id: next.newQuestion.category_id, name: "Constitution" },
  ]);
});

test("script import asks which identical bank record to use and supports cancelling with no writes", async (t) => {
  const { page, saves } = await open(t, { ambiguous: true, drafts: [draft(known)] });
  await openReview(page);
  await page.getByRole("button", { name: "Start review" }).click();
  await page.getByText("Other answer", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(saves.length, 0);
  await openReview(page);
  await page.getByRole("button", { name: "Start review" }).click();
  await page.getByRole("button", { name: "Use this bank question" }).nth(1).click();
  await page.getByRole("button", { name: "Save script", exact: true }).click();
  await page.getByRole("heading", { name: "Questions (1)" }).waitFor();
  assert.equal(saves[0].entries[0].id, "20000000-0000-4000-8000-000000000014");
  assert.equal(saves[0].entries[0].newQuestion, undefined);
});

test("empty model result creates no script", async (t) => {
  const { page, saves } = await open(t, { drafts: [] });
  await openReview(page);
  await page.getByText("No competition questions were found in this script.").waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Save script", exact: true }).count(),
    0,
  );
  assert.equal(saves.length, 0);
});

test("script import opens the paste form immediately and cancelling clears the draft", async (t) => {
  const { page, ai } = await open(t);
  const start = page.getByRole("button", { name: "Import", exact: true });
  await start.click();
  const dialog = page.getByRole("dialog", { name: "Import script" });
  await dialog.getByLabel("Script text").waitFor();
  assert.equal(
    await dialog.getByRole("button", { name: /Upload File|Paste text|Back/i }).count(),
    0,
  );
  assert.equal(await dialog.locator('input[type="file"]').count(), 0);
  assert.equal(
    await dialog.getByRole("button", { name: "Review questions" }).isDisabled(),
    true,
  );
  await dialog.getByLabel("Script name").fill("Cancelled draft");
  await dialog.getByLabel("Script text").fill(source);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await start.click();
  assert.equal(await dialog.getByLabel("Script name").inputValue(), "");
  assert.equal(await dialog.getByLabel("Script text").inputValue(), "");
  assert.deepEqual(ai, []);
});

test("a bank prompt found only inside a longer source question requires review", async (t) => {
  const { page, saves } = await open(t, {
    drafts: [draft("branch interprets laws?")],
  });
  await page.route("**/rpc/match_script_questions", (route) =>
    route.fulfill({ json: [[{ ...candidate, text: "branch interprets laws?" }]] }),
  );
  await openReview(page);
  await page.getByRole("button", { name: "Start review" }).click();
  await page.getByRole("button", { name: "Use this bank question" }).waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Save script", exact: true }).count(),
    0,
  );
  assert.equal(saves.length, 0);
});

test("retrying a failed parse and cancelling after staging a topic writes nothing", async (t) => {
  const { page, saves, writes, parsed } = await open(t, {
    parseFailure: true,
    drafts: [{ ...draft(fresh), newCategory: "Constitution" }],
  });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByLabel("Script name").fill("Draft");
  await page.getByLabel("Script text").fill(source);
  await page.getByRole("button", { name: "Review questions" }).click();
  await page.getByRole("alert").getByText("Parser unavailable").waitFor();
  await page.getByRole("button", { name: "Try again" }).click();
  await page.getByRole("button", { name: "Start review" }).click();
  await page.getByRole("button", { name: "Create new question" }).click();
  await page.getByText("1 of 1 questions selected.").waitFor();
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  assert.deepEqual(parsed, [source, source]);
  assert.deepEqual(saves, []);
  assert.deepEqual(writes, []);
  await page.getByText("No judge scripts yet.").waitFor();
});

test("reviewer can create the parsed version of a close match and skip another question", async (t) => {
  const { page, saves } = await open(t, {
    drafts: [draft("Which branch interprets the laws?"), draft(fresh)],
  });
  await page.route("**/rpc/match_script_questions", (route) =>
    route.fulfill({ json: [[candidate], []] }),
  );
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByLabel("Script name").fill("Finals");
  await page.getByLabel("Script text").fill(source);
  await page.getByRole("button", { name: "Review questions" }).click();
  await page.getByRole("button", { name: "Start review" }).click();
  await page.getByText(known, { exact: true }).waitFor();
  await page.getByText("Judicial", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Create new question" }).click();
  await page.getByRole("button", { name: "Skip question" }).click();
  await page.getByText("2 questions detected · 2 reviewed · 1 skipped").waitFor();
  assert.deepEqual(saves, []);
  await page.getByRole("button", { name: "Save script", exact: true }).click();
  await page.getByRole("heading", { name: "Questions (1)" }).waitFor();
  const [entry] = saves[0].entries;
  assert.notEqual(entry.id, bank);
  assert.deepEqual(entry.reviewedMatchIds, [bank]);
  assert.equal(entry.newQuestion.text, "Which branch interprets the laws?");
  assert.equal(entry.newQuestion.answer_parts[0].text, "Draft answer");
});

test("judge script actions rename, cancel deletion and confirm deletion", async (t) => {
  const { page, writes } = await open(t, {
    initialPlan: {
      id: planId,
      kind: "plan",
      name: "Semifinal",
      parentId: null,
      questionIds: [bank],
      backupQuestionIds: [],
    },
  });
  await page.getByRole("button", { name: "Actions for Semifinal" }).click();
  await page.getByRole("menuitem", { name: "Rename script" }).click();
  await page.getByLabel("Script name").fill("Final");
  await page.getByRole("button", { name: "Save name" }).click();
  const actions = page.getByRole("button", { name: "Actions for Final" });
  await actions.click();
  await page.getByRole("menuitem", { name: "Delete script" }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.deepEqual(writes, ["save_planner_item"]);
  await actions.click();
  await page.getByRole("menuitem", { name: "Delete script" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete script" }).click();
  await page.getByText("No judge scripts yet.").waitFor();
  assert.deepEqual(writes, ["save_planner_item", "plans"]);
});
