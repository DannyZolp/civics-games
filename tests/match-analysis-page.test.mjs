import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { browserFixture } from "./browser-fixture.mjs";

test("the matchup scoreboard runs analysis and shows saved rulings and points after reopening", async (t) => {
  const matchId = crypto.randomUUID();
  const seasonId = crypto.randomUUID();
  const eventId = crypto.randomUUID();
  const revision = crypto.randomUUID();
  const match = {
    id: matchId,
    round: 1,
    teams: ["North", "South"],
    status: "Finished",
    awards: [],
    start: "",
    room: "",
    questionIds: [],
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
    hasScript: true,
    hasTranscript: true,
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
            matches: [match],
            teams: match.teams,
            questions: [],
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
          script: { text: "Who interprets laws?", backup: true },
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
          prompt: "Who signs bills?",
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
    return route.fulfill({ status: 204 });
  });
  await page.goto("https://app.test/");
  await mount(page);
  const scoreboard = page.getByRole("region", { name: "Matchup scoreboard" });
  await scoreboard.getByRole("button", { name: "Analyze match" }).click();
  await scoreboard.getByText("Point to South", { exact: true }).waitFor();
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
  await dialog.getByLabel("Question 2 · Who signs bills?").selectOption("none");
  await save.click();
  await scoreboard.getByText("Official results confirmed", { exact: false }).waitFor();
  await scoreboard.getByText("Latest decision · Q2 · No award").waitFor();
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
});
