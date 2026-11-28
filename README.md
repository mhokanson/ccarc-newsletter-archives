# ccarc-newsletter-archives
# CCARC Newsletter Archives

A Cloudflare Worker that serves the Clark County Amateur Radio Club weekly newsletter archive from R2.

## Development

```sh
npm install
npm test
npm run dev
```

## Configuration

The Worker expects an R2 bucket binding named `BUCKET` with bucket name `ccarc`. The R2 object layout is:

```text
2026/48/newsletter.md
2026/48/events.png
2026/48/events.html
2026/48/photos/example.jpg
```

No custom hostname route is configured in `wrangler.toml`. After testing on the generated `workers.dev` URL, attach `ccarc.hokanson.dev/*` to the Worker manually in the Cloudflare dashboard.

## Deploy

```sh
npm run deploy
```