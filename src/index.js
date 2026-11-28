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

    if (pathname === "/" || /^\/\d{4}\/?$/.test(pathname)) {
      return cacheResponse(
        ctx,
        request,
        await browsePage(env, pathname),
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

async function browsePage(env, pathname) {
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

  const issueLinks = await Promise.all(
    issues.map(async (issue) => {
      const heading = await readIssueHeading(env.BUCKET, selectedYear, issue);
      const dateRange = parseDateRange(heading);
      const label = dateRange
        ? `Issue ${issue} - ${dateRange}`
        : `Issue ${issue}`;
      return `<li><a href="/${selectedYear}/${issue}/">${escapeHtml(label)}</a></li>`;
    }),
  );

  return htmlResponse(`<!doctype html>
<html lang="en">
<head>
  ${head("Browse the Archives")}
  <title>Browse the Archives</title>
</head>
<body>
  ${header()}
  <main>
    <h1>Browse the archives</h1>
    <label for="year">Year</label>
    <select id="year" onchange="location.href='/'+this.value+'/'">
      ${yearOptions || `<option value="${selectedYear}" selected>${selectedYear}</option>`}
    </select>
    ${issueLinks.length ? `<ol class="issue-list">${issueLinks.join("")}</ol>` : `<p>No issues found for ${escapeHtml(selectedYear)}.</p>`}
  </main>
</body>
</html>`);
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
    <article class="newsletter">${renderMarkdown(markdown)}</article>
    ${nav()}
  </main>
</body>
</html>`);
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
  if (!object) return "";
  const text = await object.text();
  return text.split(/\r?\n/)[0];
}

function parseDateRange(heading) {
  const match = heading.match(/#\d+\s*-\s*(.+)$/);
  return match ? match[1].trim() : "";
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
  <style>
    :root { color-scheme: light dark; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    body { margin: 0; background: Canvas; color: CanvasText; }
    .site-header { border-bottom: 1px solid currentColor; }
    .site-header a { display: block; max-width: 800px; margin: 0 auto; padding: 12px 16px; font-size: .875rem; text-decoration: none; color: inherit; }
    main { box-sizing: border-box; max-width: 800px; margin: 0 auto; padding: 24px 16px 48px; }
    h1, h5 { line-height: 1.35; }
    h5 { color: #315b87; }
    article.newsletter { line-height: 1.6; }
    article.newsletter div[markdown="1"] { border-left: 4px solid #718096; padding: 10px 12px; background: color-mix(in srgb, Canvas 94%, CanvasText 6%); }
    article.newsletter div[markdown="1"] > :first-child { margin-top: 0; }
    article.newsletter div[markdown="1"] > :last-child { margin-bottom: 0; }
    article.newsletter img, main img { max-width: 100%; height: auto; }
    .when-line { display: block; margin: 2px 0; }
    .issue-nav { display: flex; justify-content: space-between; gap: 16px; margin: 12px 0 24px; }
    .issue-nav a { color: inherit; }
    .issue-list { padding-left: 24px; line-height: 2; }
    select { margin: 8px 0 16px; }
  </style>`;
}

function header() {
  return '<header class="site-header"><a href="/">Clark County Amateur Radio Club</a></header>';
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
