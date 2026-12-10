# Contributing

Thank you for helping a food bank value its donations well.

- **This repository is the Donation Inventory** (`donation/`). Run `node donation/build.mjs` after any change to its
  sources and commit the rebuilt `SEFB-Donation-Inventory.html` with them; run `node --test donation/tests/*.test.mjs`
  and the browser checks in the [README](README.md#changing-the-donation-inventory) before a pull request. Every workflow
  in this repository is off, so nothing runs them for you.
- **Decisions live in [docs/DECISIONS.md](docs/DECISIONS.md)**, dated, and that file wins on conflict. A change to what
  the Donation Inventory shows, looks up or totals gets an entry there in the same pull request.
- **Never commit a secret.** Keys live outside the repository; see [SECURITY.md](SECURITY.md).
- **Pull requests** are small and say what changes for a volunteer or an administrator, not only what changes in the code.

## The barcode app (changes go to sfb-barcode)

`app/`, `crawler/`, `pipeline/`, `data/` and `tests/` are a copy here. Changes to them belong in
[sfb-barcode](https://github.com/v3vermillion/sfb-barcode), its live home, where:

- **Scope and rules are data**: `data/categories.json` (departments, categories), `data/sentinels.json` (items every
  snapshot must contain), `data/gates.json` (acceptance thresholds), `data/schedule.json` (cadence). Editing them is a
  pull request like any other; the pipeline re-evaluates a held snapshot when they change.
- **Tests must pass**: `python -m unittest discover tests` and `cd app && npm test`. A change to the crawler must resume
  the live crawl fixture (`tests/fixtures/run-live.json`); a change to the category rules is measured against the
  hand-labelled gold set.
- A change to what the app shows, what is crawled or how a snapshot is judged gets a DECISIONS entry in the same pull
  request; operational pull requests are opened by the automation itself and reviewed by the repository owner.
