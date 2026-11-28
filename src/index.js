import { renderMarkdown } from "./render.js";

const HTML_CACHE_SECONDS = 60;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (request.method === "GET" && typeof caches !== "undefined") {
      const cached = await caches.default.match(request);
      if (cached) return cached;
    }

    if (pathname === "/") {
      return cacheResponse(ctx, request, await landingPage(env));
    }

    if (/^\/\d{4}\/?$/.test(pathname)) {
      return cacheResponse(
        ctx,
        request,
        await browsePage(env, pathname, url.searchParams.get("week")),
      );
    }

    const newsletterMatch = pathname.match(/^\/(\d{4})\/(\d+)\/?$/);
    if (newsletterMatch) {
      return cacheResponse(
        ctx,
        request,
        await newsletterPage(env, newsletterMatch[1], newsletterMatch[2]),
      );
    }

    const assetMatch = pathname.match(/^\/(\d{4})\/(\d+)\/(.+)$/);
    if (assetMatch) {
      return assetResponse(env, `${assetMatch[1]}/${assetMatch[2]}/${assetMatch[3]}`);
    }

    return notFoundPage();
  },
};

async function landingPage(env) {
  const years = await discoverYears(env.BUCKET);
  const yearOptions = years
    .map((year) => `<option value="${year}">${year}</option>`)
    .join("");

  return htmlResponse(`<!doctype html>
<html lang="en">
<head>
  ${head("CCARC Newsletter Archives")}
  <title>CCARC Newsletter Archives</title>
</head>
<body>
  ${header()}
  <main>
    <h1>CCARC Newsletter Archives</h1>
    ${workInProgressNote()}
    <div class="archive-controls">
      <div>
        <label for="year">Year</label>
        <select id="year" onchange="if (this.value) location.href='/'+this.value+'/'">
          <option value="" selected>--Year--</option>
          ${yearOptions}
        </select>
      </div>
      <div>
        <label for="week">Week</label>
        <select id="week" disabled>
          <option value="" selected>--Week--</option>
        </select>
      </div>
    </div>
    <section id="issue-pane" aria-live="polite" aria-label="Selected newsletter">
      <p class="loading">Choose a year, then a week to view a newsletter.</p>
    </section>
  </main>
</body>
</html>`);
}

async function browsePage(env, pathname, requestedWeek) {
  const years = await discoverYears(env.BUCKET);
  const currentYear = String(new Date().getUTCFullYear());
  const yearMatch = pathname.match(/^\/(\d{4})\/?$/);
  const requestedYear = yearMatch?.[1];
  const selectedYear =
    requestedYear && years.includes(requestedYear)
      ? requestedYear
      : years.includes(currentYear)
        ? currentYear
        : years[0] || currentYear;

  const issues = await discoverIssues(env.BUCKET, selectedYear);

  const yearOptions = years
    .sort((a, b) => Number(b) - Number(a))
    .map(
      (year) =>
        `<option value="${year}"${year === selectedYear ? " selected" : ""}>${year}</option>`,
    )
    .join("");

  const issueSet = new Set(issues);
  const weekOptions = await Promise.all(
    Array.from({ length: 56 }, (_, index) => String(56 - index)).map(
      async (week) => {
        const heading = issueSet.has(week)
          ? await readIssueHeading(env.BUCKET, selectedYear, week)
          : null;
        const available = heading !== null;
        const label = `Week ${week} · ${formatWeekDateRange(selectedYear, week)}`;
        return { week, label, available };
      },
    ),
  );
  const availableWeeks = weekOptions.filter((option) => option.available);
  const selectedWeek = availableWeeks.some(
    (option) => option.week === requestedWeek,
  )
    ? requestedWeek
    : "";

  return htmlResponse(`<!doctype html>
<html lang="en">
<head>
  ${head("Browse CCARC Newsletter Archives")}
  <title>Browse CCARC Newsletter Archives</title>
</head>
<body>
  ${header()}
  <main class="archive-browser">
    <h1>Browse newsletters</h1>
    ${workInProgressNote()}
    <div class="archive-controls">
      <div>
        <label for="year">Year</label>
        <select id="year" onchange="location.href='/'+this.value+'/'">
          ${yearOptions || `<option value="${selectedYear}" selected>${selectedYear}</option>`}
        </select>
      </div>
      <div>
        <label for="week">Week</label>
        <select id="week" aria-label="Choose newsletter week" onchange="loadIssue(this.value)">
          <option value="" selected>--Week--</option>
          ${availableWeeks.map(({ week, label }) => `<option value="${week}"${week === selectedWeek ? " selected" : ""}>${escapeHtml(label)}</option>`).join("")}
        </select>
      </div>
    </div>
    ${availableWeeks.length ? "" : `<p>No issues found for ${escapeHtml(selectedYear)}.</p>`}
    <section id="issue-pane" aria-live="polite" aria-label="Selected newsletter">
      <p class="loading">${selectedWeek ? `Loading week ${escapeHtml(selectedWeek)}...` : "Choose a week to view a newsletter."}</p>
    </section>
  </main>
  <script>
    const year = ${JSON.stringify(selectedYear)};

    async function loadIssue(issue) {
      if (!issue) {
        document.querySelector("#issue-pane").innerHTML =
          '<p class="loading">Choose a week to view a newsletter.</p>';
        document.querySelector("#archive-wip-note").hidden = false;
        document.querySelector("#select-newsletter").hidden = true;
        history.replaceState(null, '', '/' + year + '/');
        return;
      }
      const pane = document.querySelector("#issue-pane");
      pane.innerHTML = '<p class="loading">Loading issue ' + issue + '...</p>';
      document.querySelector("#select-newsletter").hidden = true;
      try {
        const response = await fetch('/' + year + '/' + issue + '/', { headers: { Accept: 'text/html' } });
        if (!response.ok) throw new Error('Issue unavailable');
        const documentHtml = await response.text();
        const parsed = new DOMParser().parseFromString(documentHtml, 'text/html');
        const newsletterView = parsed.querySelector('.newsletter-view');
        if (!newsletterView) throw new Error('Issue unavailable');
        pane.replaceChildren(newsletterView);
        document.querySelector("#archive-wip-note").hidden = true;
        document.querySelector("#select-newsletter").hidden = false;
        history.replaceState(null, '', '/' + year + '/?week=' + encodeURIComponent(issue));
      } catch (error) {
        pane.innerHTML = '<p>That newsletter could not be loaded.</p>';
        document.querySelector("#select-newsletter").hidden = true;
      }
    }

    ${selectedWeek ? `loadIssue(${JSON.stringify(selectedWeek)});` : ""}
  </script>
  ${newsletterActionsScript()}
</body>
</html>`);
}

function workInProgressNote() {
  return '<p id="archive-wip-note">This archive is a work in progress. I\'m working on getting back issues loaded in my spare time, so the collection will grow as I can add them.</p>';
}

async function newsletterPage(env, year, issue) {
  const key = `${year}/${issue}/newsletter.md`;
  const object = await env.BUCKET.get(key);
  if (!object) {
    return notFoundPage();
  }

  const markdown = await object.text();
  const issues = await discoverIssues(env.BUCKET, year);
  const position = issues.indexOf(issue);
  const previous = position >= 0 ? issues[position + 1] : null;
  const next = position >= 0 ? issues[position - 1] : null;
  const nav = (links) => `
    <nav class="issue-nav" aria-label="Issue navigation">
      ${previous ? `<a href="/${year}/${previous}/">&larr; Previous issue</a>` : '<span></span>'}
      ${next ? `<a href="/${year}/${next}/">Next issue &rarr;</a>` : '<span></span>'}
    </nav>`;

  return htmlResponse(`<!doctype html>
<html lang="en">
<head>
  ${head(`Clark County Amateur Radio Club - ${year} Issue ${issue}`)}
  <title>${escapeHtml(`Clark County Amateur Radio Club - ${year} Issue ${issue}`)}</title>
</head>
<body>
  ${header()}
  <main>
    ${nav()}
    ${newsletterView(renderMarkdown(markdown))}
    ${nav()}
  </main>
  ${newsletterActionsScript()}
</body>
</html>`);
}

function newsletterView(content) {
  return `<section class="newsletter-view">
    <article class="newsletter">${content}</article>
  </section>`;
}

function newsletterActionsScript() {
  return `<script>
    const selectNewsletterButton = document.querySelector("#select-newsletter");
    if (document.querySelector(".newsletter")) {
      selectNewsletterButton.hidden = false;
    }

    selectNewsletterButton.addEventListener("click", () => {
      const article = document.querySelector(".newsletter-view .newsletter");
      if (!article) return;
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(article);
      selection.removeAllRanges();
      selection.addRange(range);
      document.querySelector("#newsletter-status").textContent =
        "Newsletter selected. Press Ctrl+C or Command+C to copy.";
    });
  </script>`;
}

async function discoverYears(bucket) {
  const listed = await bucket.list({ delimiter: "/" });
  return (listed.delimitedPrefixes || [])
    .map((prefix) => prefix.replace(/\/$/, "").match(/^\d{4}$/)?.[0])
    .filter(Boolean)
    .sort((a, b) => Number(b) - Number(a));
}

async function discoverIssues(bucket, year) {
  const issues = [];
  let cursor;

  do {
    const listed = await bucket.list({
      prefix: `${year}/`,
      delimiter: "/",
      cursor,
    });
    for (const prefix of listed.delimitedPrefixes || []) {
      const match = prefix.match(new RegExp(`^${year}/(\\d+)/$`));
      if (match) issues.push(match[1]);
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);

  return [...new Set(issues)].sort((a, b) => Number(b) - Number(a));
}

async function readIssueHeading(bucket, year, issue) {
  const object = await bucket.get(`${year}/${issue}/newsletter.md`, {
    range: { offset: 0, length: 4096 },
  });
  if (!object) return null;
  const text = await object.text();
  return text.split(/\r?\n/)[0];
}

function formatWeekDateRange(year, week) {
  const start = getWeekStartDate(year, week);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);

  const startDate = formatMonthDay(start);
  const endDate = formatMonthDay(end);
  if (start.getUTCFullYear() !== end.getUTCFullYear()) {
    return `${startDate}, ${start.getUTCFullYear()}–${endDate}, ${end.getUTCFullYear()}`;
  }
  if (start.getUTCMonth() === end.getUTCMonth()) {
    return `${startDate}–${end.getUTCDate()}`;
  }
  return `${startDate}–${endDate}`;
}

function getWeekStartDate(year, week) {
  const start = new Date(Date.UTC(Number(year), 0, 1));
  const daysUntilMonday = (8 - start.getUTCDay()) % 7;
  start.setUTCDate(daysUntilMonday + (Number(week) - 1) * 7 + 1);
  return start;
}

function formatMonthDay(date) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

async function assetResponse(env, key) {
  const object = await env.BUCKET.get(key);
  if (!object) return notFoundPage();

  const headers = new Headers();
  headers.set("Content-Type", contentType(key));
  if (object.httpEtag) headers.set("ETag", object.httpEtag);
  headers.set("Cache-Control", "public, max-age=60");
  return new Response(object.body, { status: 200, headers });
}

function contentType(key) {
  const lower = key.toLowerCase();
  if (lower.endsWith(".md")) return "text/markdown; charset=utf-8";
  if (lower.endsWith(".html")) return "text/html; charset=utf-8";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".pdf")) return "application/pdf";
  return "application/octet-stream";
}

async function cacheResponse(ctx, request, response) {
  if (typeof caches !== "undefined") {
    const cache = caches.default;
    if (request.method === "GET") {
      const cached = await cache.match(request);
      if (cached) return cached;
      ctx.waitUntil(cache.put(request, response.clone()));
    }
  }
  return response;
}

function head(title) {
  return `<meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <script>
    try {
      const savedTheme = localStorage.getItem("ccarc-theme");
      if (savedTheme === "light" || savedTheme === "dark") {
        document.documentElement.dataset.theme = savedTheme;
      }
    } catch (_) {}
  </script>
  <style>
    :root { color-scheme: light; --background: #fff; --foreground: #111; --surface: #f3f4f6; --border: #718096; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    :root[data-theme="dark"] { color-scheme: dark; --background: #111827; --foreground: #f3f4f6; --surface: #1f2937; --border: #9ca3af; }
    :root[data-theme="light"] { color-scheme: light; }
    @media (prefers-color-scheme: dark) {
      :root:not([data-theme]) { color-scheme: dark; --background: #111827; --foreground: #f3f4f6; --surface: #1f2937; --border: #9ca3af; }
    }
    body { margin: 0; background: var(--background); color: var(--foreground); }
    .site-header { border-bottom: 1px solid currentColor; }
    .header-inner { display: flex; align-items: center; justify-content: space-between; max-width: 800px; margin: 0 auto; padding: 8px 16px; }
    .header-actions { display: flex; align-items: center; gap: 8px; }
    .site-header a { font-size: .875rem; text-decoration: none; color: inherit; }
    .browse-link { display: inline-block; padding: 10px 14px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface); color: inherit; text-decoration: none; }
    .theme-toggle { position: relative; display: block; flex: 0 0 auto; width: 68px; height: 40px; padding: 0; border: 1px solid var(--border); border-radius: 999px; background: var(--surface); color: var(--foreground); cursor: pointer; }
    .theme-toggle:focus-visible { outline: 3px solid #3182ce; outline-offset: 3px; }
    .select-newsletter { display: grid; width: 40px; height: 40px; place-items: center; padding: 0; border: 1px solid var(--border); border-radius: 50%; background: var(--surface); color: var(--foreground); cursor: pointer; }
    .select-newsletter[hidden] { display: none; }
    .select-newsletter:focus-visible { outline: 3px solid #3182ce; outline-offset: 3px; }
    .select-newsletter svg { width: 20px; height: 20px; }
    .visually-hidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
    .theme-toggle-icon { position: absolute; z-index: 1; top: 50%; display: grid; width: 18px; height: 18px; place-items: center; transform: translateY(-50%); }
    .theme-toggle-icon svg { width: 18px; height: 18px; }
    .theme-toggle-sun { left: 7px; }
    .theme-toggle-moon { right: 7px; }
    .theme-toggle-thumb { position: absolute; z-index: 0; top: 4px; left: 4px; width: 30px; height: 30px; border-radius: 50%; background: var(--background); box-shadow: 0 1px 4px #0005; transition: transform 180ms ease; }
    .theme-toggle[aria-checked="true"] .theme-toggle-thumb { transform: translateX(28px); }
    @media (prefers-reduced-motion: reduce) { .theme-toggle-thumb { transition: none; } }
    main { box-sizing: border-box; max-width: 800px; margin: 0 auto; padding: 24px 16px 48px; }
    h1, h5 { line-height: 1.35; }
    h5 { color: #315b87; }
    article.newsletter { line-height: 1.6; }
    article.newsletter div[markdown="1"] { border-left: 4px solid var(--border); padding: 10px 12px; background: var(--surface); }
    article.newsletter div[markdown="1"] > :first-child { margin-top: 0; }
    article.newsletter div[markdown="1"] > :last-child { margin-bottom: 0; }
    article.newsletter img, main img { max-width: 100%; height: auto; }
    .when-line { display: block; margin: 2px 0; }
    .issue-nav { display: flex; justify-content: space-between; gap: 16px; margin: 12px 0 24px; }
    .issue-nav a { color: inherit; }
    .issue-list { padding-left: 24px; line-height: 2; }
    .archive-controls { display: grid; grid-template-columns: minmax(0, .7fr) minmax(0, 1.3fr); gap: 8px; margin: 10px 0; }
    .archive-controls div { display: grid; gap: 6px; }
    select { box-sizing: border-box; width: 100%; min-height: 44px; padding: 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--background); color: var(--foreground); }
    #issue-pane { min-height: 0; padding-top: 8px; border-top: 1px solid var(--border); }
    .loading { color: var(--border); }
    #newsletter-status { font-size: .875rem; }
    @media (min-width: 600px) {
      .archive-controls { grid-template-columns: 160px minmax(0, 1fr); gap: 12px; margin: 16px 0; }
      #issue-pane { min-height: 160px; padding-top: 8px; }
    }
    @media (max-width: 599px) {
      .issue-list { display: none; }
      main { padding-top: 12px; }
      .archive-browser > h1 { display: none; }
    }
  </style>`;
}

function header() {
  return `<header class="site-header">
    <div class="header-inner">
      <a href="/">CCARC Newsletter Archives</a>
      <div class="header-actions">
      <button id="select-newsletter" class="select-newsletter" type="button" aria-label="Select all newsletter text" title="Select all newsletter text" hidden>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M8 4H5a1 1 0 0 0-1 1v3m12-4h3a1 1 0 0 1 1 1v3M4 16v3a1 1 0 0 0 1 1h3m12-4v3a1 1 0 0 1-1 1h-3"></path>
          <path d="M8 8h8v8H8z"></path>
        </svg>
      </button>
      <button class="theme-toggle" type="button" role="switch" aria-label="Dark theme" aria-checked="false">
        <span class="theme-toggle-icon theme-toggle-sun" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
            <circle cx="12" cy="12" r="4"></circle>
            <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"></path>
          </svg>
        </span>
        <span class="theme-toggle-icon theme-toggle-moon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M20.5 15.5A8.5 8.5 0 0 1 8.5 3.5 8.5 8.5 0 1 0 20.5 15.5Z"></path>
          </svg>
        </span>
        <span class="theme-toggle-thumb" aria-hidden="true"></span>
      </button>
      </div>
    </div>
    <span id="newsletter-status" class="visually-hidden" role="status" aria-live="polite"></span>
  </header>
  <script>
    const toggle = document.querySelector(".theme-toggle");
    function systemPrefersDark() {
      return matchMedia("(prefers-color-scheme: dark)").matches;
    }
    function syncThemeToggle() {
      const dark = document.documentElement.dataset.theme === "dark" ||
        (!document.documentElement.dataset.theme && systemPrefersDark());
      toggle.setAttribute("aria-checked", String(dark));
    }
    toggle.addEventListener("click", () => {
      const dark = document.documentElement.dataset.theme === "dark" ||
        (!document.documentElement.dataset.theme && systemPrefersDark());
      const theme = dark ? "light" : "dark";
      document.documentElement.dataset.theme = theme;
      try { localStorage.setItem("ccarc-theme", theme); } catch (_) {}
      syncThemeToggle();
    });
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      if (!document.documentElement.dataset.theme) syncThemeToggle();
    });
    syncThemeToggle();
  </script>`;
}

function htmlResponse(body) {
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": `public, max-age=${HTML_CACHE_SECONDS}`,
    },
  });
}

function notFoundPage() {
  return new Response(`<!doctype html>
<html lang="en">
<head>${head("Not Found")}</head>
<body>
  ${header()}
  <main><h1>404 - Not found</h1><p>The requested archive item could not be found.</p><p><a href="/">Browse the archives</a></p></main>
</body>
</html>`, {
    status: 404,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=60",
    },
  });
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
