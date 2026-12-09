import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { browserFixture } from "./browser-fixture.mjs";

test("the matchup scoreboard runs analysis and shows saved rulings and points after reopening", async (t) => {
  const matchId = crypto.randomUUID();
  const seasonId = crypto.randomUUID();
  const eventId = crypto.randomUUID();
  const revision = crypto.randomUUID();
  const bills = { id: crypto.randomUUID(), text: "Who signs federal bills?" };
  const courts = { id: crypto.randomUUID(), text: "Who interprets laws?" };
  const unused = { id: crypto.randomUUID(), text: "Who ratifies treaties?" };
  const extra = { id: crypto.randomUUID(), text: "Who chairs the hearing?" };
  const script = {
    planId: crypto.randomUUID(),
    questionIds: [bills.id, courts.id, unused.id],
    backupQuestionIds: [courts.id, unused.id],
  };
  const match = {
    id: matchId,
    round: 1,
    teams: ["North", "South"],
    status: "Finished",
    awards: ["North", null],
    start: "",
    room: "",
    questionIds: [courts.id, bills.id, extra.id],
    backupQuestionIds: [courts.id],
    review: {
      recording: null,
      questions: [
        {
          start: null,
          text: courts.text,
          attempts: [{ team: 0, speaker: "Avery", text: "The courts", correct: true }],
        },
        {
          start: null,
          text: bills.text,
          attempts: [{ team: 1, speaker: "Blair", text: "A senator", correct: false }],
        },
        { start: null, text: extra.text, attempts: [] },
      ],
    },
  };
  const mount = await browserFixture(
    "match-analysis-page",
    `
    import { createRoot } from "react-dom/client";
    import { MantineProvider } from "@mantine/core";
    import "@mantine/core/styles.css";
    import { MatchupDetails } from "./src/pages/competitions/MatchupDetails";
    createRoot(document.getElementById("app")).render(<MantineProvider>
      <MatchupDetails season="${seasonId}" slug="${eventId}" round="1" match="1" />
    </MantineProvider>);`,
  );
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const review = {
    hasScript: false,
    hasTranscript: false,
    analysis: null,
    official: null,
    resultVersion: "original",
  };
  const posts = [];
  await page.route("https://app.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
  );
  await page.route("**/rest/v1/competitions?**", (route) =>
    route.fulfill({ json: [{ id: seasonId, name: "Season" }] }),
  );
  await page.route("**/rest/v1/competition_results?**", (route) =>
    route.fulfill({
      json: [
        {
          competition_id: seasonId,
          event_snapshot: {
            id: eventId,
            name: "Tournament",
            date: "2026-12-08",
            roundCount: 1,
            roundPlans: review.hasScript ? { 1: script } : {},
            matches: [
              review.hasScript
                ? match
                : {
                    ...match,
                    questionIds: [],
                    backupQuestionIds: [],
                    awards: [],
                    review: undefined,
                  },
            ],
            teams: match.teams,
            questions: review.hasScript ? [courts, bills, unused, extra] : [],
          },
        },
      ],
    }),
  );
  await page.route("**/rpc/matchup_transcription", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/rpc/match_analysis_review", (route) =>
    route.fulfill({ json: review }),
  );
  await page.route("**/functions/v1/analyze-match", (route) => {
    posts.push(route.request().postDataJSON());
    review.analysis = {
      revision,
      analyzedAt: "2026-12-08T11:22:30Z",
      teams: ["North", "South"],
      outdated: false,
      questions: [
        {
          startMs: 21000,
          part: 2,
          prompt: "Which branch interprets laws?",
          script: { ...courts, backup: true },
          award: "team2",
          rebound: "offered",
          attempts: [
            {
              team: "team1",
              ruling: "rejected",
              answer: "Congress",
              judgeWords: "Incorrect.",
            },
            {
              team: "team2",
              ruling: "accepted",
              answer: "Judicial",
              judgeWords: "That's right.",
            },
          ],
          judgeRuling: null,
        },
        {
          part: 2,
          startMs: 60000,
          prompt: extra.text,
          script: null,
          award: "unclear",
          rebound: "unclear",
          attempts: [],
          judgeRuling: null,
        },
      ],
    };
    return route.fulfill({ json: { questionCount: 2 } });
  });
  const confirmations = [];
  await page.route("**/rpc/confirm_match_analysis", (route) => {
    const body = route.request().postDataJSON();
    confirmations.push(body);
    review.official = {
      ...review.analysis,
      confirmedAt: review.analysis.analyzedAt,
      questions: review.analysis.questions.map((q, i) => ({
        ...q,
        award: body.awards[i],
      })),
    };
    match.awards = ["South", null];
    match.questionIds = [courts.id, extra.id];
    match.review.questions = review.official.questions.map((question) => ({
      text: question.script?.text ?? question.prompt,
      start: null,
      attempts: question.attempts.map((attempt) => ({
        team: attempt.team === "team1" ? 0 : 1,
        speaker: "Unidentified speaker",
        text: attempt.answer,
        correct: attempt.ruling === "accepted",
      })),
    }));
    return route.fulfill({ status: 204 });
  });
  await page.goto("https://app.test/");
  const analysisLoaded = page.waitForResponse("**/rpc/match_analysis_review");
  await mount(page);
  const scoreboard = page.getByRole("region", { name: "Matchup scoreboard" });
  await analysisLoaded;
  await scoreboard.getByLabel("Loading data").waitFor({ state: "hidden" });
  assert.equal(
    await scoreboard
      .getByText(/Assign a judge script|Analysis requires a recording/)
      .count(),
    0,
  );
  assert.equal(
    await scoreboard.getByRole("button", { name: "Analyze match" }).count(),
    0,
  );
  assert.equal(await scoreboard.locator(":scope > *").count(), 1);
  review.hasScript = true;
  review.hasTranscript = true;
  await page.reload();
  await mount(page);
  const history = scoreboard.getByRole("region", { name: "Judge script questions" });
  assert.equal(
    await history.getByRole("heading", { name: "Judge script questions" }).count(),
    0,
  );
  const articles = history.getByRole("article");
  const billRow = articles.filter({ hasText: bills.text });
  const courtRow = articles.filter({ hasText: courts.text });
  const backupRow = articles.filter({ hasText: unused.text });
  const extraRow = articles.filter({ hasText: extra.text });
  await extraRow.waitFor();
  const scoreBackground = await scoreboard
    .locator(":scope > :first-child")
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  const badge = await scoreboard
    .getByText("Finished", { exact: true })
    .evaluate((label) => {
      const { backgroundColor, borderTopStyle, borderTopWidth, borderTopColor } =
        getComputedStyle(label.parentElement);
      return {
        backgroundColor,
        borderTopStyle,
        borderTopWidth,
        borderTopColor,
        textColor: getComputedStyle(label).color,
      };
    });
  function luminance(rgb) {
    const channels = rgb.match(/\d+/g).map((value) => {
      const s = Number(value) / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  }
  assert.equal(badge.backgroundColor, "rgba(0, 0, 0, 0)");
  assert.equal(badge.borderTopStyle, "solid");
  assert.ok(parseFloat(badge.borderTopWidth) >= 1);
  assert.equal(badge.borderTopColor, badge.textColor);
  assert.ok(
    (luminance(badge.textColor) + 0.05) / (luminance(scoreBackground) + 0.05) >= 4.5,
  );
  assert.equal(
    await scoreboard.evaluate((el) => getComputedStyle(el).backgroundColor),
    scoreBackground,
  );
  assert.equal(
    await extraRow.evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgba(0, 0, 0, 0)",
  );
  assert.equal(
    await extraRow.getByRole("heading").evaluate((el) => getComputedStyle(el).color),
    "rgb(255, 255, 255)",
  );
  assert.equal(
    await backupRow
      .getByText("No recorded use")
      .evaluate((el) => getComputedStyle(el).color),
    "rgb(210, 224, 231)",
  );
  const prompts = [bills, courts, unused, extra].map((q) => q.text);
  assert.equal(await articles.count(), prompts.length);
  for (const [index, prompt] of prompts.entries()) {
    await articles.nth(index).getByText(prompt, { exact: true }).waitFor();
  }
  await courtRow.getByText("Correct · North", { exact: true }).waitFor();
  assert.match(await courtRow.innerText(), /Avery/);
  assert.match(await courtRow.innerText(), /The courts/);
  await billRow.getByText("No point awarded", { exact: true }).waitFor();
  assert.match(await billRow.innerText(), /Blair/);
  assert.match(await billRow.innerText(), /South/);
  assert.match(await billRow.innerText(), /Incorrect/);
  assert.match(await billRow.innerText(), /A senator/);
  await backupRow.getByText("No recorded use", { exact: true }).waitFor();
  assert.match(await backupRow.innerText(), /Backup/i);
  await extraRow.getByText("No ruling recorded", { exact: true }).waitFor();
  await scoreboard.getByRole("button", { name: "Analyze match" }).click();
  await courtRow.getByText("Unconfirmed transcript review", { exact: true }).waitFor();
  assert.match(await courtRow.innerText(), /Congress/);
  assert.match(await courtRow.innerText(), /Judicial/);
  assert.match(await courtRow.innerText(), /That's right/);
  await courtRow.getByText("Correct · North", { exact: true }).waitFor();
  await page.reload();
  await mount(page);
  assert.equal(await page.getByRole("region", { name: "AI match analysis" }).count(), 0);
  for (const label of [
    "Part 2 · 0:21",
    "Which branch interprets laws?",
    "Backup script question",
    "Attempt 1 · North · Rejected",
    "Congress",
    "Incorrect.",
    "Attempt 2 · South · Accepted",
    "Judicial",
    "That's right.",
    "Rebound · Offered",
    "Points identified in the transcript · North 0 · South 1",
  ]) {
    await scoreboard.getByText(label).first().waitFor();
  }
  await scoreboard.getByRole("button", { name: "Analyze again" }).waitFor();
  const confirm = scoreboard.getByRole("button", { name: "Confirm official results" });
  await confirm.click();
  const dialog = page.getByRole("dialog", { name: "Confirm official results" });
  const save = dialog.getByRole("button", { name: "Save official results" });
  assert.equal(await save.isDisabled(), true);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  assert.deepEqual(confirmations, []);
  await confirm.click();
  await dialog.getByLabel(`Question 2 · ${extra.text}`).selectOption("none");
  await save.click();
  await scoreboard.getByText("Official results confirmed", { exact: false }).waitFor();
  await courtRow.getByText("Confirmed transcript review", { exact: true }).waitFor();
  await courtRow.getByText("Correct · South", { exact: true }).waitFor();
  await extraRow.getByText("No point awarded", { exact: true }).first().waitFor();
  await billRow.getByText("No recorded use", { exact: true }).waitFor();
  assert.deepEqual(await scoreboard.locator("strong").allTextContents(), ["0", "1"]);
  await page.reload();
  await mount(page);
  await scoreboard.getByText("Confirmed points · North 0 · South 1").waitFor();
  assert.equal(await confirm.count(), 0);
  assert.deepEqual(confirmations, [
    {
      target_match: matchId,
      expected_revision: revision,
      previous_results: "original",
      awards: ["team2", "none"],
    },
  ]);
  assert.deepEqual(posts, [{ matchId }]);

  // Corrections apply to individual official decisions, including unused script items.
  const writes = [];
  await page.route("**/rpc/save_historical_ruling", (route) => {
    const body = route.request().postDataJSON();
    writes.push(body);
    assert.deepEqual(body.previous_match, match);
    assert.equal(body.target_event, eventId);
    assert.equal(body.target_match, matchId);
    assert.equal(body.transcript_source, null);
    let position = match.questionIds.indexOf(body.target_question);
    assert.equal(body.previous_position, position < 0 ? null : position);
    if (position < 0) {
      position = match.questionIds.length;
      match.questionIds.push(body.target_question);
    }
    match.awards[position] =
      body.point_to === "none" ? null : match.teams[body.point_to === "team1" ? 0 : 1];
    match.overruledQuestionIds = (match.overruledQuestionIds ?? []).filter(
      (id) => id !== body.target_question,
    );
    if (body.mark_overruled) match.overruledQuestionIds.push(body.target_question);
    if (review.official.questions[position])
      review.official.questions[position].award = body.point_to;
    return route.fulfill({ status: 204 });
  });
  const actions = courtRow.getByRole("button", { name: "Actions for " + courts.text });
  const opacity = () => actions.evaluate((node) => getComputedStyle(node).opacity);
  await page.mouse.move(0, 0);
  assert.equal(await opacity(), "0");
  await courtRow.hover();
  assert.equal(await opacity(), "1");
  const [rowBox, menuBox] = await Promise.all([
    courtRow.boundingBox(),
    actions.boundingBox(),
  ]);
  assert.ok(Math.abs(rowBox.x + rowBox.width - menuBox.x - menuBox.width) <= 1);
  await page.mouse.move(0, 0);
  await actions.focus();
  assert.equal(await opacity(), "1");
  await actions.press("Enter");
  const edit = page.getByRole("menuitem", { name: "Edit ruling" });
  await edit.waitFor();
  await page.waitForFunction(() => document.activeElement?.closest('[role="menu"]'));
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const ruling = page.getByRole("dialog", { name: "Edit ruling" });
  const award = ruling.getByRole("combobox", { name: "Award point to" });
  const overruled = ruling.getByRole("checkbox", {
    name: "Mark as overruled after review",
  });
  const saveRuling = ruling.getByRole("button", { name: "Save ruling" });
  assert.equal(await award.inputValue(), "team2");
  assert.equal(await saveRuling.isDisabled(), true);
  await award.selectOption("team1");
  await overruled.check();
  await saveRuling.click();
  await ruling.waitFor({ state: "hidden" });
  await courtRow.getByText("Correct · North", { exact: true }).waitFor();
  await courtRow.getByText("Overruled", { exact: true }).waitFor();
  await scoreboard.getByText("Confirmed points · North 1 · South 0").waitFor();
  assert.deepEqual(await scoreboard.locator("strong").allTextContents(), ["1", "0"]);

  await backupRow.hover();
  await backupRow.getByRole("button", { name: "Actions for " + unused.text }).click();
  await edit.click();
  assert.equal(await award.inputValue(), "");
  assert.equal(await saveRuling.isDisabled(), true);
  await award.selectOption("team2");
  await saveRuling.click();
  await ruling.waitFor({ state: "hidden" });
  await backupRow.getByText("Correct · South", { exact: true }).waitFor();
  assert.equal(await backupRow.getByText("Overruled", { exact: true }).count(), 0);
  await scoreboard.getByText("Confirmed points · North 1 · South 1").waitFor();

  await courtRow.hover();
  await actions.click();
  await edit.click();
  await ruling.getByText(courts.text, { exact: true }).waitFor();
  assert.equal(await overruled.isChecked(), true);
  await award.selectOption("none");
  await overruled.uncheck();
  await saveRuling.click();
  await ruling.waitFor({ state: "hidden" });
  await courtRow.getByText("No point awarded", { exact: true }).first().waitFor();
  await page.reload();
  await mount(page);
  await scoreboard.getByText("Confirmed points · North 0 · South 1").waitFor();
  assert.equal(await courtRow.getByText("Overruled", { exact: true }).count(), 0);
  await backupRow.getByText("Correct · South", { exact: true }).waitFor();
  assert.equal(writes.length, 3);

  // A transcript can repeat a skipped script question before either occurrence has a recorded ruling.
  const repeatRevision = crypto.randomUUID();
  const repeat = { ...review.analysis.questions[0], prompt: bills.text, script: bills };
  review.analysis = {
    ...review.analysis,
    revision: repeatRevision,
    questions: [
      { ...repeat, startMs: 5000 },
      { ...repeat, startMs: 45000 },
    ],
  };
  await page.reload();
  await mount(page);
  const repeats = billRow.getByRole("button", { name: "Actions for " + bills.text });
  await billRow.hover();
  await repeats.click();
  await edit.click();
  const occurrence = ruling.getByRole("combobox", { name: "Question occurrence" });
  await occurrence.selectOption({ label: "Transcript part 2 · 0:45" });
  await award.selectOption("team1");
  await page.route("**/rpc/save_historical_ruling", (route) => {
    const body = route.request().postDataJSON();
    assert.equal(body.target_question, bills.id);
    assert.equal(body.previous_position, null);
    assert.deepEqual(body.transcript_source, { revision: repeatRevision, index: 1 });
    const id = crypto.randomUUID();
    match.questionIds.push(id);
    match.awards.push("North");
    match.rulingSources = { [id]: body.transcript_source };
    return route.fulfill({ status: 204 });
  });
  await saveRuling.click();
  await ruling.waitFor({ state: "hidden" });
  await billRow.getByText("Correct · North", { exact: true }).waitFor();
  await billRow.hover();
  await repeats.click();
  await edit.click();
  assert.deepEqual(await occurrence.locator("option").allTextContents(), [
    "Match question 4",
    "Transcript part 2 · 0:05",
  ]);
  await ruling.getByRole("button", { name: "Cancel" }).click();

  const protocol = await page.context().newCDPSession(page);
  await protocol.send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 1,
  });
  await page.waitForFunction(() => matchMedia("(hover: none)").matches);
  assert.equal(await opacity(), "1");

  match.questionIds = [courts.id, extra.id, unused.id];
  match.awardQuestionIds = [unused.id];
  match.awards = ["South"];
  match.rulingSources = {};
  review.official = null;
  review.analysis = null;
  review.hasTranscript = false;
  await page.reload();
  await mount(page);
  await extraRow.getByText("No ruling recorded", { exact: true }).waitFor();
  await backupRow.getByText("Correct · South", { exact: true }).waitFor();
  const sparseAction = extraRow.getByRole("button", {
    name: "Actions for " + extra.text,
  });
  await sparseAction.click();
  await edit.click();
  assert.equal(await award.inputValue(), "");
  await award.selectOption("none");
  let attempts = 0;
  await page.route("**/rpc/save_historical_ruling", (route) => {
    const body = route.request().postDataJSON();
    assert.equal(body.previous_position, 1);
    assert.equal(body.target_question, extra.id);
    assert.equal(body.point_to, "none");
    if (++attempts === 1)
      return route.fulfill({
        status: 503,
        json: { message: "Save unavailable. Try again." },
      });
    match.awards.push(null);
    match.awardQuestionIds.push(extra.id);
    return route.fulfill({ status: 204 });
  });
  await saveRuling.click();
  await ruling.getByRole("alert").waitFor();
  assert.equal(await award.inputValue(), "none");
  await saveRuling.click();
  await ruling.waitFor({ state: "hidden" });
  await extraRow.getByText("No point awarded", { exact: true }).waitFor();
  await courtRow.getByText("No point decision recorded", { exact: true }).waitFor();
  await backupRow.getByText("Correct · South", { exact: true }).waitFor();
});
