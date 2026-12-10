# Donation Inventory

**The Strongsville Emergency Food Bank's standard price for each donated item, and the total of each donation for the
donation log.** One file, [`donation/SEFB-Donation-Inventory.html`](donation/SEFB-Donation-Inventory.html), opened on the
food bank's PC by double-clicking it. Nothing to install and no internet needed. Built to the food bank's specification
of December 4, 2026 and its price sheet of November 1, 2026.

<table>
  <tr>
    <th>Home</th>
    <th>Typing a product</th>
  </tr>
  <tr>
    <td><img src="donation/screens/1-home.png" width="420" alt="Home screen on a new PC: the setup notice, Start Donation, the price list's date, Price list (administrators) and Help"></td>
    <td><img src="donation/screens/2-typing.png" width="420" alt="Typing pea: the three peanut butters, then Mixed Vegetables under Other matching products"></td>
  </tr>
  <tr>
    <th>A misspelling</th>
    <th>The running total</th>
  </tr>
  <tr>
    <td><img src="donation/screens/3-misspelling.png" width="420" alt="Typing spagetti: did you mean spaghetti, then the products for spaghetti"></td>
    <td><img src="donation/screens/4-running-total.png" width="420" alt="The running total and Finish at the top, every product added with its quantity, − and +, and Remove"></td>
  </tr>
  <tr>
    <th>The total to record</th>
    <th>The price list (administrators)</th>
  </tr>
  <tr>
    <td><img src="donation/screens/5-total.png" width="420" alt="Donation total: the total and item count, Record this total in the donation log, Start Donation, and the donation's lines"></td>
    <td><img src="donation/screens/6-price-list.png" width="420" alt="Price list: add, print, backup copies, Excel copy, password, and each item with its price, store and other names"></td>
  </tr>
</table>

<sub>Version 2.2ecb0a on a 1366 × 768 screen in Chrome, with the starting price list.</sub>

## How it is used

**Volunteers (no password).** Click *Start Donation*, start typing the product name, choose the product, type the
quantity, click *Add*. The running total and *Finish* stay at the top. *Finish* shows the total to write in the donation
log, and *Start Donation* begins the next donation.

- The list shows the products that begin with what was typed. Capitals do not matter.
- A misspelling is offered as a correction ("spagetti": did you mean **spaghetti**), and other names work ("jelly" finds
  Jam, "tp" finds Toilet Paper). A product the list does not have is said to be not on the price list, never led to a
  look-alike.
- A quantity over 25 must be confirmed. *Undo*, − and +, and *Remove* correct a mistake. A finished donation can be shown
  again and changed until the next donation has a product in it.

**Administrators (password).** *Price list (administrators)* opens the price list: add, change or delete items, give an
item other names, print the list, save and load a backup copy, make an Excel copy, change the password. The screen locks
itself after 10 minutes without use.

The full guide is [donation/README.md](donation/README.md): setting up the PC, what volunteers see, backup copies, a
forgotten password, a new version.

## Where it runs

- **On the PC, from the file.** Copy `SEFB-Donation-Inventory.html` to the PC, keep it in one place, double-click it.
  The price list, the password and the donations are kept by that browser on that PC, under that Windows sign-in, not
  in the file. Save a backup copy after every change to the price list and take it off the PC.
- **Online.** The same file is also served at <https://sfb-value.forgetraining.workers.dev> (version 2.2ecb0a on
  December 10, 2026). Opened there it needs the internet to open. A browser keeps a separate price list, password and
  donations for each address, so the list saved through the link is not the one saved through the file: use one of the
  two on the PC and keep to it. No workflow in this repository deploys the link; a new version of the file reaches it
  only when the file is uploaded there again.

## Privacy

Nothing leaves the PC. The file makes no network request: its content security policy (`default-src 'none'`) blocks
every one. The price list, the donations and a salted, repeated SHA-256 of the password are kept in the browser's own
storage on that PC. The password keeps volunteers out of the price list on a shared PC; it is a lock, not protection
against someone technical. The repository holds no names of the food bank's staff or volunteers.

## What is in this repository

| Where | What it is |
|---|---|
| `donation/` | The Donation Inventory: its sources (`core.js` rules, `ui.js` screens, `page.html`, `style.css`), the starting list `items.json`, the built file `SEFB-Donation-Inventory.html`, its tests and its [README](donation/README.md). |
| `docs/DECISIONS.md` | Every decision, dated. The Donation Inventory's start on 2026-12-05. |
| `app/`, `crawler/`, `pipeline/`, `data/`, `tests/`, the rest of `docs/`, `.github/` | The barcode price app (scan or type an item, see its Walmart price), copied from [sfb-barcode](https://github.com/v3vermillion/sfb-barcode) on October 26, 2026. Its live home is sfb-barcode, which runs its pipeline and, since December 10, 2026, serves it at <https://sfb-barcode.forgetraining.workers.dev>. Here it is kept but not run: every workflow in this repository is off. |

Keep this repository's `deploy-app` workflow off: it deploys `app/` to the `sfb-value` Worker, so it would replace the
Donation Inventory at the link with this old copy of the barcode app.

## Running the checks

```
node donation/build.mjs                    # after any change to donation/ sources: rebuilds the single file
node donation/build.mjs --check            # the committed file is current
node --test donation/tests/*.test.mjs      # rules, and the lookup against 540 typed entries
node donation/tests/e2e.mjs                # the built file opened from disk and driven in Chromium (209 checks)
BROWSER=firefox node donation/tests/e2e.mjs
node donation/tests/powercut.mjs           # the browser killed a moment after Add: the product must be there
```

The browser checks need Playwright. With every workflow off, nothing runs them on a push: run them before a commit.

## License

[MIT](LICENSE). The barcode app's third-party components keep their own licences (see sfb-barcode).
