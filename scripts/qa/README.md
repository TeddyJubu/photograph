# Browserbase QA harness

Cloud-browser QA for the production build, using Browserbase sessions instead
of local Playwright browser binaries. The scripts connect to a Browserbase
session over CDP with `playwright-core` and read the API key from
`~/.config/browserbase/env` (or `BROWSERBASE_API_KEY`). Never commit that file.

## Requirements

- `BROWSERBASE_API_KEY` in `~/.config/browserbase/env`
- A built frontend (`corepack pnpm build`)
- A reachable URL for the build. For a local preview, serve `dist/` and expose
  it through a tunnel:

```sh
node scripts/qa/serve.mjs                # http://127.0.0.1:4173
# optional: HOST=0.0.0.0 PORT=4173 node scripts/qa/serve.mjs
npx localtunnel --port 4173 --subdomain photograph-preview-7f3a
export QA_URL=https://photograph-preview-7f3a.loca.lt
```

The harness sends `bypass-tunnel-reminder: 1` so localtunnel does not show its
interstitial to the cloud browser.

## Scripts

- `lib.mjs` — `withBrowser({ width, height, prefix, outDir }, run)` opens a
  Browserbase session, hands you a CDP `page` plus `shot(name, { fullPage })`,
  closes the session, and collects console errors. `writeReport(name, data)`
  writes JSON under `qa-artifacts/` (gitignored).
- `smoke.mjs` — loads home and opens the editor at desktop + mobile.
  ```sh
  QA_URL=... node scripts/qa/smoke.mjs
  ```
- `audit.mjs` — scenario + viewport audit across `home,editor,pro,assistant,export`
  and light/dark themes, reporting overflow, clipped text, tiny targets,
  missing accessible names, image dimensions, and console errors.
  ```sh
  QA_URL=... QA_SIZES="small:320x568,phone:390x844,tablet:768x1024,desktop:1440x900" \
    QA_THEMES="light,dark" QA_PREFIX=final node scripts/qa/audit.mjs
  ```
  Output goes to `qa-artifacts/<prefix>.json` plus PNG screenshots.

For one-off checks, write a small script that imports `withBrowser` from
`./lib.mjs`. Set `photograph.theme` in `localStorage` via `addInitScript` to
force a theme.
