import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const newsletter = `<h5>CLARK COUNTY AMATEUR RADIO CLUB 2026 WEEKLY UPDATE #48 - November 30, 2026 through December 6, 2026 --></h5>

The newsletter text.`;

function createBucket() {
  return {
    async list({ prefix = "" } = {}) {
      if (!prefix) return { delimitedPrefixes: ["2026/"] };
      return { delimitedPrefixes: ["2026/48/", "2026/47/", "2026/46/"] };
    },
    async get(key) {
      if (key === "2026/48/newsletter.md") {
        return new Response(newsletter);
      }
      if (key === "2026/47/newsletter.md") {
        return new Response(
          newsletter
            .replace("#48", "#47")
            .replace("November 30, 2026 through December 6", "November 23, 2026 through November 29"),
        );
      }
      return null;
    },
  };
}

async function fetchPage(path) {
  return worker.fetch(
    new Request(`https://archives.example${path}`),
    { BUCKET: createBucket() },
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
  assert.doesNotMatch(html, /class="newsletter"/);
  assert.doesNotMatch(html, /loadIssue\(/);
});

test("year archive offers issue picker and follows system theme by default", async () => {
  const response = await fetchPage("/2026/");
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
  assert.equal([...html.matchAll(/<option value="\d+"(?: disabled)?[^>]*>Week \d+/g)].length, 56);
  const weekNumbers = [...html.matchAll(/<option value="(\d+)"(?: disabled)?[^>]*>Week \d+/g)]
    .map(([, week]) => Number(week));
  assert.equal(weekNumbers[0], 56);
  assert.equal(weekNumbers.at(-1), 1);
  assert.ok(weekNumbers.every((week, index) => index === 0 || week < weekNumbers[index - 1]));
  assert.match(html, /<option value="1" disabled>Week 1 · Jan 5–11<\/option>/);
  assert.match(html, /<option value="46" disabled>Week 46 · Nov 16–22<\/option>/);
  assert.match(html, /<option value="47">Week 47 · Nov 23–29<\/option>/);
  assert.match(html, /<option value="48">Week 48 · Nov 30–Dec 6<\/option>/);
  assert.match(html, /<option value="52" disabled>Week 52 · Dec 28, 2026–Jan 3, 2027<\/option>/);
  assert.match(html, /:root:not\(\[data-theme\]\)/);
  assert.match(html, /prefers-color-scheme: dark/);
  assert.match(html, /role="switch" aria-label="Dark theme" aria-checked="false"/);
  assert.match(html, /theme-toggle-sun/);
  assert.match(html, /theme-toggle-moon/);
  assert.match(html, /theme-toggle-thumb/);
  assert.match(html, /\.theme-toggle-icon \{ position: absolute; z-index: 1;/);
  assert.match(html, /\.theme-toggle-thumb \{ position: absolute; z-index: 0;/);
  assert.doesNotMatch(html, />Theme<\/button>/);
});

test("year archive only preselects and loads a week when explicitly requested", async () => {
  const response = await fetchPage("/2026/?week=48");
  const html = await response.text();

  assert.match(html, /<option value="48" selected>Week 48/);
  assert.match(html, /loadIssue\("48"\)/);
});

test("year archive does not select a week folder without a newsletter target", async () => {
  const response = await fetchPage("/2026/?week=46");
  const html = await response.text();

  assert.match(html, /<option value="46" disabled>Week 46 · Nov 16–22<\/option>/);
  assert.doesNotMatch(html, /loadIssue\("46"\)/);
});

test("newsletter page offers select and copy controls for the rendered article", async () => {
  const response = await fetchPage("/2026/48/");
  const html = await response.text();

  assert.match(html, /class="newsletter-view"/);
  assert.match(html, /data-newsletter-action="select">Select newsletter/);
  assert.match(html, /data-newsletter-action="copy">Copy newsletter text/);
  assert.match(html, /navigator\.clipboard\.writeText\(article\.innerText\)/);
  assert.match(html, /The newsletter text\./);
});
