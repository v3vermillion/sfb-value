# CLAUDE.md — read this first

## What this is
The Strongsville Emergency Food Bank's Donation Inventory: one HTML file that looks up the food bank's own standard
price for each donated item and totals the donation for its donation log, run on its one PC from disk (donation/,
donation/README.md, docs/DECISIONS.md from 2026-12-05). The same file is served at https://sfb-value.forgetraining.workers.dev,
deployed by `.github/workflows/donation.yml` whenever a change to donation/ reaches main.
Until 2026-12-10 this repository also held a copy of the barcode price app (Walmart prices); it was removed then and
lives on in v3vermillion/sfb-barcode and in this repository's history (docs/DECISIONS.md 2026-12-10, "the repository's roles").
Work on the barcode app belongs in sfb-barcode.

## Rules
- Changes go through pull requests that the owner merges. Merging a change to donation/ deploys it to the link.
- Proposed first, never done unilaterally: anything touching secrets or the Cloudflare account (that includes what the
  deploy uploads or where: donation/deploy/ and the deploy job), and work outside the Donation Inventory. A pushed
  branch's own copy of the workflow runs with the repository's Cloudflare secrets (SECURITY.md, "The deploy"), so a
  change to the deploy job is proposed before it is pushed.
- docs/DECISIONS.md is the source of truth; append a dated entry for every new decision, under "## Donation Inventory".
- Never commit secrets. The deploy's `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are GitHub Actions secrets.
- The owner works from a phone. Anything that must run goes through GitHub Actions or Cloudflare.
- Never put names of the food bank's staff or volunteers in the repository or the app.
- Never write the app's password in the repository (it is public), nor anything about what it looks like: `core.js`
  `SIGN_IN` holds only a salted hash of the username and the password (`makeSignIn`, new salt), and the tests use a
  stand-in record and a stand-in password. The username (one word since 3.4) is named in the tests by the owner's
  decision; keep it out of the app's screens and the README files. The sign-in is the only password in the app and is
  fixed in the file: nothing in the browser and no backup copy changes it (docs/DECISIONS.md 2026-12-16, "one
  sign-in").

## The Donation Inventory
- donation/: the food bank's own fixed price list and donation total, one file that runs on its one PC from disk,
  behind the one shared sign-in (sessionStorage: per window, until it is closed or "Sign out", which signs out
  every window; a restored or long-unseen window asks again; five incorrect tries in a row mean a 30-second wait; the
  price list opens for anyone who is signed in);
  lookup with corrections and other names (`core.js`; expectations in `tests/lookup-entries.json`), screens `ui.js`,
  `page.html`, `style.css`, original list `items.json`, the food bank's logo `logo.png` (its own file, unchanged; the
  build puts it inside the page), README screenshots `screens/`.
- `node donation/build.mjs` after any source change, and commit the rebuilt `SEFB-Donation-Inventory.html` with it
  (`--check` verifies the committed file is current).
- The version the app shows is `VERSION` in `build.mjs` (4.2 on 2026-12-21). Raise it once for each update that reaches
  main (4.3, 4.4 and on). A version names one file, ever: the `donation` workflow (`build.mjs --check --since`, with
  main's whole history) refuses a changed file whose version is not above every version main has had, and a version
  another file already had; a revert to a file main had before keeps its version. It checks a pull request against the
  main it merges into, and main against the commit it replaced (that stops the deploy). Locally `--since` needs a clone
  with its whole history (not a shallow one).
- Tests: `node --test donation/tests/*.test.mjs` (unit); `node donation/tests/e2e.mjs` and
  `node donation/tests/powercut.mjs` (browser checks, need Playwright; `BROWSER=firefox` for Firefox);
  `node donation/tests/print.mjs` (what the print window puts on paper; needs Playwright and `pdfjs-dist`;
  `PRINT_CHANNEL=msedge` for Edge). Run all of them
  before a commit; the `donation` workflow runs them again on every pull request.
- The link: donation/deploy/ holds `wrangler.toml` (the `sfb-value` Worker, static assets only), `sw.js` and `_headers`.
  `sw.js` retires the barcode app's offline copy on phones that had it from this address and is never cached; every
  deploy must keep it. The deploy job puts the built file there as `index.html`, deploys, and compares what the link
  serves with what it deployed.
- The link and the file keep separate price lists in the browser (storage is per address): the PC uses one of them.

## Commands
- `node donation/build.mjs` (`--check`; `--check --since origin/main` for the version, in a clone with its whole history)
- `node --test donation/tests/*.test.mjs`
- `node donation/tests/e2e.mjs`, `node donation/tests/powercut.mjs` (`BROWSER=firefox` for Firefox), `node donation/tests/print.mjs`
- `cd donation/deploy && mkdir -p dist && cp ../SEFB-Donation-Inventory.html dist/index.html && cp sw.js _headers dist/ && npx wrangler@4.168.0 deploy --dry-run`

## Layout
- donation/ — sources, `build.mjs`, the built `SEFB-Donation-Inventory.html`, `tests/`, `screens/`, `deploy/`, README.md
- .github/workflows/donation.yml — checks (unit, `--check`, the version raised), browser checks (Chromium and Firefox; the print window in Chromium and in Edge on Windows), dry run on pull
  requests, deploy and live comparison on main
- docs/DECISIONS.md — every decision of the Donation Inventory (the barcode app's are in sfb-barcode)
