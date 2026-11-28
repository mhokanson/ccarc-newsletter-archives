import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const newsletter = `<h5>CLARK COUNTY AMATEUR RADIO CLUB 2020 WEEKLY UPDATE #48 - November 30, 2020 through December 6, 2020 --></h5>

The newsletter text.`;

function createBucket(year = "2020", availableIssues = ["48", "47"]) {
  const issues = [...new Set(["48", "47", "46", ...availableIssues])];
  return {
    async list({ prefix = "" } = {}) {
      if (!prefix) return { delimitedPrefixes: [`${year}/`] };
      return {
        delimitedPrefixes: issues.map((issue) => `${year}/${issue}/`),
      };
    },
    async get(key) {
      const match = key.match(new RegExp(`^${year}/(\\d+)/newsletter\\.md$`));
      if (!match || !availableIssues.includes(match[1])) return null;
      return new Response(newsletter.replace("#48", `#${match[1]}`));
    },
  };
}

async function fetchPage(path, bucket = createBucket()) {
  return worker.fetch(
    new Request(`https://archives.example${path}`),
    { BUCKET: bucket },
    { waitUntil() {} },
  );
}

test("landing page shows the work-in-progress note and placeholder year/week pickers", async () => {
  const response = await fetchPage("/");
  const html = await response.text();

  assert.match(html, /CCARC Newsletter Archives/);
  assert.match(html, /work in progress/i);
  assert.match(html, /back issues loaded in my spare time/i);
  assert.match(html, /<option value="" selected>--Year--<\/option>/);
  assert.match(html, /<option value="" selected>--Week--<\/option>/);
  assert.match(html, /<select id="week" disabled>/);
  assert.match(html, /Choose a year, then a week to view a newsletter/);
  assert.match(html, /id="select-newsletter"[^>]+aria-label="Select all newsletter text"[^>]+hidden/);
  assert.doesNotMatch(html, /class="newsletter"/);
  assert.doesNotMatch(html, /loadIssue\(/);
});

test("year archive lists available issues in descending order with dates", async () => {
  const response = await fetchPage("/2020/");
  const html = await response.text();

  assert.match(html, /id="year"/);
  assert.match(html, /<option value="" selected>--Week--<\/option>/);
  assert.match(html, /Choose a week to view a newsletter/);
  assert.match(html, /id="archive-wip-note"/);
  assert.match(html, /archive-wip-note"\)\.hidden = true/);
  assert.match(html, /archive-wip-note"\)\.hidden = false/);
  assert.doesNotMatch(html, /loadIssue\(document\.querySelector/);
  assert.match(html, /value="48">Week 48 · Nov 30–Dec 6<\/option>/);
  assert.match(html, /value="47">Week 47 · Nov 23–29<\/option>/);
  assert.doesNotMatch(html, /Dec 6 --&gt;/);
  const weekNumbers = [...html.matchAll(/<option value="(\d+)"[^>]*>Week \d+/g)]
    .map(([, week]) => Number(week));
  assert.deepEqual(weekNumbers, [48, 47]);
  assert.ok(weekNumbers.every((week, index) => index === 0 || week < weekNumbers[index - 1]));
  assert.doesNotMatch(html, /value="46"/);
  assert.doesNotMatch(html, /disabled>Week/);
  assert.match(html, /<option value="47">Week 47 · Nov 23–29<\/option>/);
  assert.match(html, /<option value="48">Week 48 · Nov 30–Dec 6<\/option>/);
  assert.doesNotMatch(html, /Week 52 · Dec 28, 2020–Jan 3, 2021/);
  assert.match(html, /:root:not\(\[data-theme\]\)/);
  assert.match(html, /prefers-color-scheme: dark/);
  assert.match(html, /<main class="archive-browser">\s*<h1>Browse newsletters<\/h1>/);
  assert.match(html, /\.archive-browser > h1 \{ display: none; \}/);
  assert.match(html, /id="select-newsletter" class="select-newsletter"[^>]+aria-label="Select all newsletter text"/);
  assert.match(html, /selectNewsletterButton\.hidden = false/);
  assert.match(html, /document\.querySelector\("#select-newsletter"\)\.hidden = true/);
  assert.match(html, /selectNodeContents\(article\)/);
  assert.match(html, /id="newsletter-status"[^>]+role="status"/);
  assert.match(html, /role="switch" aria-label="Dark theme" aria-checked="false"/);
  assert.match(html, /theme-toggle-sun/);
  assert.match(html, /theme-toggle-moon/);
  assert.ok(html.indexOf('id="select-newsletter"') < html.indexOf('class="theme-toggle"'));
  assert.match(html, /theme-toggle-thumb/);
  assert.match(html, /\.theme-toggle-icon \{ position: absolute; z-index: 1;/);
  assert.match(html, /\.theme-toggle-thumb \{ position: absolute; z-index: 0;/);
  assert.match(html, /grid-template-columns: minmax\(0, \.7fr\) minmax\(0, 1\.3fr\)/);
  assert.match(html, /\.select-newsletter\[hidden\] \{ display: none; \}/);
  assert.doesNotMatch(html, /Copy newsletter text/);
  assert.doesNotMatch(html, />Theme<\/button>/);
});

test("year archive only preselects and loads a week when explicitly requested", async () => {
  const response = await fetchPage("/2020/?week=48");
  const html = await response.text();

  assert.match(html, /<option value="48" selected>Week 48/);
  assert.match(html, /loadIssue\("48"\)/);
});

test("year archive hides a week folder without a newsletter target", async () => {
  const response = await fetchPage("/2020/?week=46");
  const html = await response.text();

  assert.doesNotMatch(html, /value="46"/);
  assert.doesNotMatch(html, /loadIssue\("46"\)/);
});

test("year archive shows future weeks when their newsletter exists", async () => {
  const year = String(new Date().getUTCFullYear());
  const firstMonday = new Date(Date.UTC(Number(year), 0, 1));
  firstMonday.setUTCDate(
    ((8 - firstMonday.getUTCDay()) % 7) + 1,
  );
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const expectedCurrentWeek =
    today < firstMonday
      ? 0
      : Math.min(
          56,
          Math.floor((today - firstMonday) / (7 * 24 * 60 * 60 * 1000)) + 1,
        );
  const nextWeek = expectedCurrentWeek + 1;
  const response = await fetchPage(
    `/${year}/`,
    createBucket(year, [String(nextWeek)]),
  );
  const html = await response.text();
  const optionWeeks = [...html.matchAll(/<option value="(\d+)"(?: disabled)?[^>]*>Week \d+/g)]
    .map(([, week]) => Number(week));

  assert.deepEqual(optionWeeks, [nextWeek]);
  assert.match(html, new RegExp(`<option value="${nextWeek}">Week ${nextWeek} ·`));
  assert.doesNotMatch(html, /disabled>Week/);
});

test("newsletter page exposes the header select control without a copy button", async () => {
  const response = await fetchPage("/2020/48/");
  const html = await response.text();

  assert.match(html, /class="newsletter-view"/);
  assert.match(html, /id="select-newsletter" class="select-newsletter"/);
  assert.match(html, /Select all newsletter text/);
  assert.doesNotMatch(html, /Copy newsletter text/);
  assert.match(html, /The newsletter text\./);
});
