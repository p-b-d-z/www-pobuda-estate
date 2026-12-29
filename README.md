# Pobuda Estates

Marketing site for Pobuda Estates LLC — technical consulting for business and residence.
An Astro static site served as Cloudflare Workers static assets, with a small Worker
wrapper for first-party traffic analytics and the Access-gated `/admin` dashboard.

## Stack

- **Astro** (static output) → `wrangler deploy` to Cloudflare Workers assets
- **Worker wrapper** (`src/worker.ts`) for `/api/track` and `/admin*`, falling through to
  the `ASSETS` binding for everything else
- **Tailwind CSS v4** with a bespoke token layer
- **GSAP + Lenis** for scroll orchestration and inertial scrolling
- Self-hosted fonts: Fraunces (display), Hanken Grotesk (body), JetBrains Mono (labels)
- Design tokens are generated from `DESIGN.md` via the Google Labs DESIGN.md CLI

## Commands

```bash
npm run dev        # local Astro dev server (site only; no Worker routes)
npm run build      # static build to dist/ (includes public/track.js)
npm run preview    # preview the build
npm run check      # astro check + design lint
npm test           # vitest (worker routes, analytics, access, bot filter, rate limits)
npm run typecheck  # astro check + test TypeScript
npm run deploy     # astro build && wrangler deploy
```

For the full local stack (Worker routes + Astro build + local D1):

```bash
npm run build
./node_modules/.bin/wrangler d1 execute pobuda-estate-analytics --local --file=schema.sql
./node_modules/.bin/wrangler dev
```

`wrangler dev` infers the request hostname from the first configured route
(`pobuda.estate`) by default. Use `wrangler dev --host www.pobuda.estate` to exercise the
other hostname locally, or seed local rows with the matching `host`.

### Local `/admin` access

`/admin` is gated by Cloudflare Access in production. For local dashboard work, create a
git-ignored `.dev.vars` (already ignored by `.gitignore`):

```bash
BYPASS_AUTH=true
DEV_ADMIN_EMAIL=dev@localhost
```

Never set `BYPASS_AUTH` in `wrangler.jsonc` vars or production secrets. Without it (and
without a valid Access JWT), `/admin` redirects to `/admin/login` (which returns 404
when Access trust is not configured) and is refused.

## Design system

`DESIGN.md` is the source of truth (tokens + rationale). The Tailwind theme is
generated from it — never hand-edit hex values in components.

```bash
npm run design:lint     # validate tokens, refs, contrast, section order
npm run design:theme    # regenerate src/styles/theme.css from DESIGN.md
npm run design:diff     # compare two DESIGN.md versions
```

Reference: <https://github.com/google-labs-code/design.md>

## Analytics

First-party pageview tracking with no third-party scripts:

- `public/track.js` (copied to `dist/track.js` by the Astro build) is loaded on every
  page from `src/layouts/BaseLayout.astro` with `<script is:inline src="/track.js" defer>`.
  Its sessionStorage key is `pobuda-session`.
- `src/worker.ts` serves `POST /api/track` and `GET /api/track?optout=1`. Hits go to the
  `pobuda-estate-analytics` D1 database (`schema.sql`).
- Bot hits are stored with `bot_reason`, get no cookies, and are excluded from every
  dashboard number and chart (counted only in the Known Bots card).
- Sessions use `pobuda_sid` (30 min) and `pobuda_vid` (1 year) cookies. The opt-out
  cookie (`pobuda_optout=1`, one year) drops hits before touching D1.
- `/api/track` is rate-limited strictly per IP (60/min) and globally (1,000/min) by the
  `RateLimiter` Durable Object, checked before parsing the request body.

### Traffic dashboard (`/admin`)

`/admin` shows page views, sessions, median duration, bounce rate, known bots, a sessions
chart, top pages, traffic sources, country, new vs returning, city/state,
device/browser/OS/language, and known bots by reason, with Today/7d/30d/1yr presets and a
custom date range. All queries are scoped to the request hostname (`pobuda.estate` and
`www.pobuda.estate` have separate traffic in the shared D1 database). Day boundaries use
`America/Phoenix` (UTC-7, no DST). Dashboard styles use the site's "Copper Cathedral"
tokens from `DESIGN.md`.

#### Cloudflare Access setup

`ACCESS_TEAM_DOMAIN = "pbdz.cloudflareaccess.com"` is configured. `ACCESS_AUD` is
intentionally unset until the two self-hosted Access applications exist; while it is
unset the Worker refuses `/admin` (redirects to `/admin/login`, which 404s). Create these
two apps in Zero Trust -> Access -> Applications:

1. **Pobuda Estate Admin (pobuda.estate)** — domain `pobuda.estate/admin*`
2. **Pobuda Estate Admin (www.pobuda.estate)** — domain `www.pobuda.estate/admin*`

For each app: Self-hosted, session duration 24h, policy Action Allow ("Permit Google
Auth" pattern) including the owner emails `joe@pbdz.xyz` and `pobudz@gmail.com`, with the
account's Google login method required (`424eba98-23bd-49c1-b835-0678dacb99a9`). Copy
each app's Application Audience (AUD) tag into `wrangler.jsonc` as a comma-separated list:

```jsonc
"ACCESS_AUD": "<aud-pobuda-estate>,<aud-www-pobuda-estate>"
```

The Worker verifies the `Cf-Access-Jwt-Assertion` RS256 signature against
`https://pbdz.cloudflareaccess.com/cdn-cgi/access/certs`, plus issuer, audience (any
configured AUD), expiry, and a non-empty email (service tokens are refused). An optional
`ADMIN_ALLOWED_EMAILS` comma-separated allowlist is checked on every request for defense
in depth; when unset, the Access policy is the gate. Logout redirects to
`/cdn-cgi/access/logout` once Access is configured.

## Notes

- Static output plus the Worker wrapper; no Astro adapter. The Worker falls through to
  `env.ASSETS.fetch(request)` for all non-analytics paths.
- The worker routes are explicit hostnames (`pobuda.estate/*`, `www.pobuda.estate/*`),
  not `*pobuda.estate/*` / `*pobudz.net/*`, so `images.pobuda.estate` (R2) and the other
  `pobudz.net` subdomains are not captured by this Worker.
- Placeholder content that must be replaced before launch is marked `TODO` in the
  components (testimonial, service area).
