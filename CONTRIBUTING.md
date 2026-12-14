# Contributing

Thank you for helping a food bank value its donations well.

- **This repository is the Donation Inventory** (`donation/`). Run `node donation/build.mjs` after any change to its
  sources and commit the rebuilt `SEFB-Donation-Inventory.html` with them, with `VERSION` in `build.mjs` raised once
  for the pull request (3.1, then 3.2 and on); run `node --test donation/tests/*.test.mjs`
  and the browser checks in the [README](README.md#changing-the-donation-inventory) before a pull request. The `donation`
  workflow runs them all again on every pull request.
- **Merging to `main` updates the link.** A change to `donation/` that reaches `main` is deployed to
  https://sfb-value.forgetraining.workers.dev once every check passes.
- **Decisions live in [docs/DECISIONS.md](docs/DECISIONS.md)**, dated, and that file wins on conflict. A change to what
  the Donation Inventory shows, looks up or totals gets an entry there in the same pull request.
- **Never commit a secret**, the volunteers' username and password included: the repository is public, and `core.js`
  keeps only their salted hash. See [SECURITY.md](SECURITY.md).
- **Pull requests** are small and say what changes for a volunteer or an administrator, not only what changes in the code.
- **The barcode price app** lives in [sfb-barcode](https://github.com/v3vermillion/sfb-barcode); changes to it go there.
