# Donation Inventory

**Looks up the Strongsville Emergency Food Bank's standard price for each donated item and totals each donation for the
donation log.** One file, `donation/SEFB-Donation-Inventory.html`, runs on the food bank's PC by double-clicking it.
Nothing to install and no internet needed. Built to the food bank's specification of December 4, 2026 and its price
sheet of November 1, 2026.

## Setting up the PC (once)

1. On the food bank's PC, open [`donation/SEFB-Donation-Inventory.html`](donation/SEFB-Donation-Inventory.html) on
   GitHub and click *Download raw file* (the download button at the top right of the file). Move the file from Downloads
   to the Desktop or Documents, and keep it there.
2. Double-click it. It opens in the PC's browser (Microsoft Edge or Google Chrome; Firefox works too). Always use the
   same browser and the same Windows sign-in: the price list is kept by that browser.
3. The Home screen says "Setup is not finished on this computer". Click *Price list (administrators)* and choose the
   administrator password.
4. On the Price list screen, click *Instructions* and print them for the office.
5. Close the browser, restart the PC and open the file again. If the setup notice is back, this PC clears the browser's
   data and cannot keep the price list.

## How it is used

**Volunteers (no password).** Click *Start Donation*, start typing the product name, choose the product, type the
quantity, click *Add*. The running total and *Finish* stay at the top. *Finish* shows the total to write in the donation
log, and *Start Donation* begins the next donation.

- The list shows the products that begin with what was typed. Capitals do not matter. Below them, under "Other matching
  products", come products with the words elsewhere in the name or under another name. When no product begins with what
  was typed, those are listed under "Products for" what was typed ("jelly" finds Jam, "tp" finds Toilet Paper).
- A misspelling is offered as a correction ("spagetti": did you mean **spaghetti**). A product that is not on the list
  is shown as not on the price list; the app never offers a similar product in its place, and the volunteer asks an
  administrator what to do.
- A quantity over 25 must be confirmed. *Undo*, − and +, and *Remove* correct a mistake.
- To correct a finished donation, click *← Change this donation* on its total screen (from the Home screen, click *Show
  it again* first). This works until the next donation has a product in it; after that, correct the donation log by
  hand.

**Administrators (password).** *Price list (administrators)* opens the Price list screen: *Add an item*, *Change* or
*Delete* beside an item, "Other names" for an item, *Print the list*, *Save a backup copy*, *Load a backup copy*, *Make
an Excel copy*, *Change password* and the printable *Instructions*. The price list locks itself after 10 minutes without
use.

The full guide is [donation/README.md](donation/README.md): what volunteers see, backup copies, a forgotten password, a
new version.

## Screens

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

<sub>Version 2.2ecb0a on a 1366 × 768 screen in Chrome, with the starting price list. Click or tap a screenshot to see it
full size.</sub>

## Keep the price list safe

- The price list, the password and the donations are kept by the browser on the PC, under that Windows sign-in. They
  are not in the file. Clearing the browser's history or "cookies and site data", another browser or sign-in, or a broken
  PC loses them.
- Click *Save a backup copy* after every change to the price list, then email the file to yourself or copy it to a USB
  drive.
- For a new version: click *Save a backup copy*, then put the new file where the old one was. In Edge and Chrome the
  list is kept; in another browser, load the backup copy.

## The link

The same app is also at <https://sfb-value.forgetraining.workers.dev>. It needs the internet to open.

- **Use the file or the link on the food bank's PC, never both.** The browser keeps a separate price list, password and
  donations for each, so a change saved through one is not there through the other. *Help* shows which one is open
  ("Opened from: a file on this computer." or "a web address.").
- To switch from one to the other: finish the donation in progress, click *Save a backup copy*, open the other one,
  click *Price list (administrators)*, type the administrator password (or choose one if it asks), and click *Load a
  backup copy*. Then remove the one no longer used from the PC (delete the file, or the link's bookmark), so no one
  opens its old list.
- Trying the link on another computer or a phone changes nothing on the food bank's PC.
- The link always serves the version on `main`: when a change to `donation/` reaches `main`, the `donation` workflow
  checks it and deploys it (see below). A PC using the link gets the new version the next time the page is opened;
  its price list and donations stay, as they do when the file is replaced in Edge or Chrome.
- The link also serves `sw.js` (`donation/deploy/sw.js`), which clears the old barcode app's offline copy from phones
  that installed it from this address; their Home Screen icon stays and now opens the Donation Inventory.

## Privacy

Nothing the app keeps leaves the PC. Once open, the page makes no network request: its code has none, and its content
security policy (`default-src 'none'`) would block one. Opened from the link, the browser fetches the page itself from
Cloudflare. The price list, the donations and a salted, repeated SHA-256 of the password are kept in the browser's own
storage on that PC. The password keeps volunteers out of the price list on a shared PC; it is a lock, not protection
against someone technical. The repository holds no names of the food bank's staff or volunteers.

## What is in this repository

| Where | What it is |
|---|---|
| `donation/` | The Donation Inventory: its sources (`core.js` rules, `ui.js` screens, `page.html`, `style.css`), the starting list `items.json`, the built file `SEFB-Donation-Inventory.html`, its tests, the screenshots above and its [README](donation/README.md). |
| `donation/deploy/` | What the link serves besides the page: `sw.js`, its `_headers` (`sw.js` is never cached), and `wrangler.toml` for the `sfb-value` Worker. |
| `.github/workflows/donation.yml` | The checks and the deploy (below). |
| `docs/DECISIONS.md` | Every decision, dated. The Donation Inventory's begin on 2026-12-05; the ones before are the barcode app's. |
| `data-store` branch | Price data of the barcode app, copied with it in October 2026. Nothing uses it. |

Until December 10, 2026 this repository also held a copy of the barcode price app (scan or type an item, see its
Walmart price). Its home is [sfb-barcode](https://github.com/v3vermillion/sfb-barcode), which runs it and serves it at
<https://sfb-barcode.forgetraining.workers.dev>; the copy is in this repository's history.

## Checks and deploy

The `donation` workflow runs on every pull request, and on `main` whenever `donation/` or the workflow changes:

1. the unit tests and `build.mjs --check`;
2. the browser checks, e2e and power cut, in Chromium and in Firefox;
3. on a pull request, a dry run of the deploy; on `main`, once every check has passed, the deploy to the link
   (`index.html` is the built file, with `donation/deploy/sw.js` and `_headers`), then a comparison of what the link
   serves with what was deployed.

A failed check stops the deploy, and the link keeps the version it had. The deploy uses the repository secrets
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. *Run workflow* on the Actions tab runs it by hand (on `main`, it
deploys).

## Changing the Donation Inventory

Edit the sources in `donation/` (`core.js` rules, `ui.js` screens, `page.html`, `style.css`, `items.json`), then:

```
node donation/build.mjs                         # rebuilds the single file; commit it with the sources
node donation/build.mjs --check                 # fails when the committed file is not what the sources build
node --test donation/tests/*.test.mjs           # rules, and the lookup against 540 typed entries
node donation/tests/e2e.mjs                     # the built file opened from disk and driven in Chromium (209 checks)
BROWSER=firefox node donation/tests/e2e.mjs     # the same in Firefox
node donation/tests/powercut.mjs                # the browser killed a moment after Add: the product must be there
BROWSER=firefox node donation/tests/powercut.mjs
```

The browser checks need Playwright where Node can find it, for example `npm install --no-save playwright` at the
repository root, then `npx playwright install chromium firefox`. The `donation` workflow runs all of them on every pull
request. Add a dated entry to [docs/DECISIONS.md](docs/DECISIONS.md) for every change in behaviour. Merging to `main`
updates the link; the food bank's PC gets a new version only when an administrator replaces the file (after *Save a
backup copy*).

## License

[MIT](LICENSE). The Donation Inventory bundles nothing from third parties. The Open Food Facts data on the `data-store`
branch is ODbL.
