# Contributing

Thank you for helping a food bank value its donations well.

- **This repository is the Donation Inventory** (`donation/`). Run `node donation/build.mjs` after any change to its
  sources and commit the rebuilt `SEFB-Donation-Inventory.html` with them; run `node --test donation/tests/*.test.mjs`
  and the browser checks in [donation/README.md](donation/README.md) before a pull request. Every workflow in this
  repository is off, so nothing runs them for you.
- **The barcode app** (`app/`, `crawler/`, `pipeline/`, `data/`, `tests/`) is a copy here. Changes to it belong in
  [sfb-barcode](https://github.com/v3vermillion/sfb-barcode), its live home; the points below describe how that
  repository works.

- **Decisions live in [docs/DECISIONS.md](docs/DECISIONS.md)**, dated, and that file wins on conflict. A change that alters
  what the app shows, what is crawled or how a snapshot is judged gets an entry there in the same pull request.
- **Scope and rules are data**: `data/categories.json` (departments, categories), `data/sentinels.json` (items every
  snapshot must contain), `data/gates.json` (acceptance thresholds), `data/schedule.json` (cadence). Editing them is a
  pull request like any other; the pipeline re-evaluates a held snapshot when they change.
- **Tests must pass**: `python -m unittest discover tests` and `cd app && npm test`. A change to the crawler must resume
  the live crawl fixture (`tests/fixtures/run-live.json`); a change to the category rules is measured against the
  hand-labelled gold set.
- **Never commit a secret.** Keys live outside the repository; see [SECURITY.md](SECURITY.md).
- **Pull requests** are small and say what changes for a volunteer or for the pipeline, not only what changes in the code.
  Operational pull requests are opened by the automation itself and reviewed by the repository owner.
