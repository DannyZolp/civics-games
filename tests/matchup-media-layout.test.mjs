import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { browserFixture } from "./browser-fixture.mjs";

test("match recordings precede the collapsed transcription and score, and keep playing when toggled", async (t) => {
  const eventId = crypto.randomUUID();
  const seasonId = crypto.randomUUID();
  const src = "https://app.test/recording.wav";
  const recording = { kind: "video", src, captions: "https://app.test/captions.vtt" };
  const match = {
    id: crypto.randomUUID(),
    round: 1,
    teams: ["North", "South"],
    status: "Finished",
    awards: ["North"],
    questionIds: [],
    review: {
      recording,
      questions: [{ start: 1, text: "Which branch interprets laws?", attempts: [] }],
    },
  };
  const clips = [
    {
      id: crypto.randomUUID(),
      part: 1,
      playable: true,
      startMs: 12500,
      endMs: 30000,
      lines: [{ number: 1, startMs: 15000, text: "The judicial branch." }],
    },
    {
      id: crypto.randomUUID(),
      part: 2,
      playable: true,
      startMs: 0,
      endMs: 5000,
      lines: [],
    },
  ];
  const mount = await browserFixture(
    "matchup-media-layout",
    `import { createRoot } from "react-dom/client";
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
  await page.route("https://app.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
  );
  // Four seconds of mono PCM silence for a real, seekable native media element.
  const wave = Buffer.alloc(44 + 32000, 128);
  Buffer.from(
    "524946460000000057415645666d74201000000001000100401f0000401f0000010008006461746100000000",
    "hex",
  ).copy(wave);
  wave.writeUInt32LE(wave.length - 8, 4);
  wave.writeUInt32LE(wave.length - 44, 40);
  await page.route(src, (route) =>
    route.fulfill({ contentType: "audio/wav", body: wave }),
  );
  await page.route(recording.captions, (route) =>
    route.fulfill({ contentType: "text/vtt", body: "WEBVTT\n\n" }),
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
  let transcriptionRequests = 0;
  await page.route("**/rpc/matchup_transcription", (route) => {
    transcriptionRequests++;
    return route.fulfill({ json: clips });
  });
  await page.route("**/rpc/match_analysis_review", (route) =>
    route.fulfill({
      json: { hasScript: false, hasTranscript: true, analysis: null, official: null },
    }),
  );
  await page.route("**/functions/v1/event-media", (route) =>
    route.fulfill({
      json: {
        playerUrl: "https://player.test/" + route.request().postDataJSON().videoId,
      },
    }),
  );
  await page.route("https://player.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "" }),
  );
  await page.goto("https://app.test/");
  await mount(page);

  const control = page.getByRole("button", { name: "Transcription", exact: true });
  const line = page.getByText("The judicial branch.", { exact: true });
  const player = page.getByLabel("Full matchup recording");
  const first = page.getByTitle("Recording part 1");
  const second = page.getByTitle("Recording part 2");
  const scoreboard = page.getByRole("region", { name: "Matchup scoreboard" });
  await second.waitFor();
  assert.equal(await player.evaluate((video) => video.controls), true);
  assert.equal(
    await player.locator('track[kind="captions"]').getAttribute("src"),
    recording.captions,
  );
  assert.equal(
    new URL(await first.getAttribute("src")).searchParams.get("startTime"),
    "12.5",
  );
  assert.equal(await control.getAttribute("aria-expanded"), "false");
  assert.equal(await line.isVisible(), false);
  const boxes = await Promise.all(
    [
      page.getByRole("heading", { level: 1 }),
      player,
      first,
      second,
      control,
      scoreboard,
    ].map((item) => item.boundingBox()),
  );
  assert.ok(
    boxes.every(
      (box, i) => box && (!i || box.y >= boxes[i - 1].y + boxes[i - 1].height - 1),
    ),
  );

  const originalFrame = await first.elementHandle();
  await control.click();
  await line.waitFor();
  await page.getByText("No transcript lines fall within this match.").waitFor();
  await control.press("Enter");
  await line.waitFor({ state: "hidden" });
  assert.equal(await originalFrame.evaluate((node) => node.isConnected), true);
  await page.getByRole("button", { name: "Play at 0:01" }).click();
  await page.waitForFunction(() => document.querySelector("video").currentTime >= 1);

  // Older snapshot matches have display IDs and no database recording parts.
  match.id = "match-1";
  match.review = undefined;
  await page.reload();
  await mount(page);
  await control.waitFor();
  assert.equal(await control.getAttribute("aria-expanded"), "false");
  assert.equal(await page.locator("video, audio, iframe").count(), 0);
  const empty = page.getByText("No transcription is available for this match.");
  assert.equal(await empty.isVisible(), false);
  await control.press("Space");
  await empty.waitFor();
  assert.equal(await scoreboard.isVisible(), true);
  assert.equal(transcriptionRequests, 1);
});
