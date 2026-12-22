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
3. Sign in with the username and password (the owner has them). It is the only password in the app.
4. Click *Price list*, then *Instructions*, and print them for the office.
5. After the first change to the price list (or after *Load a backup copy*), close the browser, restart the PC and open
   the file again. If *Help* then says "This is the original list" under "This computer", this PC clears the
   browser's data and cannot keep the price list.

## How it is used

**Everyone signs in first** with one username and password, shared by everyone who uses the app. It is the only
password in the app. Capitals do not matter in the username; they do in the password. Signing in lasts for that window
until it is closed or someone clicks *Sign out* on the Home screen, which signs out every window of the app; a new
window asks again, and so does a browser that reopens its tabs after it was closed. A donation in progress is kept.
After five incorrect tries in a row the app asks for a 30-second wait. The username and password are fixed in the
file: they cannot be changed on the PC, and a new version of the file is the only way to change them. Anyone who has
forgotten them contacts the developer.

**Volunteers.** Click *Start Donation*, start typing the product name, choose the product, type the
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
  last donation* first). This works until the next donation has a product in it; after that, correct the donation log by
  hand.

**Administrators.** *Price list* on the Home screen opens the Price list screen for anyone who is signed in, with no
second password: *Add an item*, *Change* or *Delete* beside an item, "Other names" for an item, *Print the list*,
*Save a backup copy*, *Load a backup copy* and the printable *Instructions*. *Home* leaves it (it offers a backup copy
first when one is needed).

The full guide is [donation/README.md](donation/README.md): what volunteers see, backup copies, restoring the list,
a new version.

## Screens

<table>
  <tr>
    <th>Signing in</th>
    <th>Home</th>
  </tr>
  <tr>
    <td><img src="donation/screens/1-sign-in.png" width="420" alt="The sign-in screen: one white card with the food bank's logo over the app's name, Username, Password and Sign in, and in its foot whom to contact for sign-in assistance and the version"></td>
    <td><img src="donation/screens/2-home.png" width="420" alt="Home screen on a new PC: Start Donation, the price list's size and date, Price list, Help and Sign out"></td>
  </tr>
  <tr>
    <th>Typing a product</th>
    <th>A misspelling</th>
  </tr>
  <tr>
    <td><img src="donation/screens/3-typing.png" width="420" alt="Typing pea: the three peanut butters, then Mixed Vegetables under Other matching products"></td>
    <td><img src="donation/screens/4-misspelling.png" width="420" alt="Typing spagetti: did you mean spaghetti, then the products for spaghetti"></td>
  </tr>
  <tr>
    <th>The running total</th>
    <th>The total to record</th>
  </tr>
  <tr>
    <td><img src="donation/screens/5-running-total.png" width="420" alt="The running total and Finish at the top, every product added with its quantity, − and +, and Remove"></td>
    <td><img src="donation/screens/6-total.png" width="420" alt="Donation total: the total and item count, Record this total in the donation log, Start Donation, and the donation's lines"></td>
  </tr>
  <tr>
    <th>The price list</th>
    <th>Help</th>
  </tr>
  <tr>
    <td><img src="donation/screens/7-price-list.png" width="420" alt="Price list: add, print, backup copies, instructions, and each item with its price, store and other names"></td>
    <td><img src="donation/screens/8-help.png" width="420" alt="Help: how to total a donation, step by step"></td>
  </tr>
</table>

<sub>Version 4.3 on a 1366 × 768 screen in Chrome, with the original price list. Click or tap a screenshot to see it
full size.</sub>

## Keep the price list safe

- The price list and the donations are kept by the browser on the PC, under that Windows sign-in. They are not in the
  file. Clearing the browser's history or "cookies and site data", another browser or sign-in, or a failed computer loses
  them. The app then shows the original list, and *Help* says "This is the original list" under "This computer". To restore the list: sign
  in, click *Price list*, click *Load a backup copy*.
- Click *Save a backup copy* after a batch of changes to the price list, then move the file from the Downloads folder to
  Documents or OneDrive.
- For a new version: click *Save a backup copy*, then put the new file where the old one was. In Edge and Chrome the
  list is kept; in another browser, load the backup copy.

## The link

The same app is also at <https://sfb-value.forgetraining.workers.dev>. It needs the internet to open.

- **Use the file or the link on the food bank's PC, never both.** The browser keeps a separate price list and
  donations for each, so a change saved through one is not there through the other. *Help* shows which one is open
  ("Opened from: a file on this computer." or "a web address.").
- To switch from one to the other: finish the donation in progress, click *Save a backup copy*, open the other one,
  sign in, click *Price list*, and click *Load a backup copy*. Then remove the one no longer used from the PC (delete the file, or the link's bookmark), so no one
  opens its old list.
- Trying the link on another computer or a phone changes nothing on the food bank's PC.
- The link serves the version on `main`: when a change to `donation/` reaches `main`, the `donation` workflow checks
  it and deploys it, usually within half an hour. If a check fails or the upload does not go through, the link keeps
  the version it had (see below). A PC using the link gets the new version the next time the page is opened; its price
  list and donations stay, as they do when the file is replaced in Edge or Chrome.
- The link also serves `sw.js` (`donation/deploy/sw.js`), which clears the old barcode app's offline copy from phones
  that installed it from this address; their Home Screen icon stays and now opens the Donation Inventory.

## Privacy

Nothing the app keeps leaves the PC. The password is not in the file or in this repository, which is public: the file
holds only a salted, repeated SHA-256 of the username and the password together. Once open, the page makes no network
request: its code has none, and its content security policy (`default-src 'none'`) would block one (the only picture, the food bank's logo, is inside the file). Opened from the
link, the browser fetches the page itself from Cloudflare. The price list and the donations are kept in the browser's
own storage on that PC. The sign-in keeps others out of the app on a shared PC; it is a lock, not protection against
someone technical. The repository holds no names of the food bank's staff or volunteers.

## What is in this repository

| Where | What it is |
|---|---|
| `donation/` | The Donation Inventory: its sources (`core.js` rules, `ui.js` screens, `page.html`, `style.css`), the original list `items.json`, the built file `SEFB-Donation-Inventory.html`, its tests, the screenshots above and its [README](donation/README.md). |
| `donation/deploy/` | What the link serves besides the page: `sw.js`, its `_headers` (`sw.js` is never cached), and `wrangler.toml` for the `sfb-value` Worker. |
| `.github/workflows/donation.yml` | The checks and the deploy (below). |
| `docs/DECISIONS.md` | Every decision about the Donation Inventory, dated, from December 5, 2026. |

Until December 10, 2026 this repository also held a copy of the barcode price app (scan or type an item, see its
Walmart price). Its home is [sfb-barcode](https://github.com/v3vermillion/sfb-barcode), which runs it and serves it at
<https://sfb-barcode.forgetraining.workers.dev>; the copy is in this repository's history.

## Checks and deploy

The `donation` workflow runs on every pull request, and on `main` whenever `donation/` or the workflow changes:

1. the unit tests and `build.mjs --check`, and that the version names this file alone (`VERSION` in `build.mjs`: a changed
   file needs a version above every one main has had; a revert to an earlier file keeps that file's version);
2. the browser checks, e2e and power cut, in Chromium and in Firefox, and what the print window puts on paper
   (`print.mjs`) in Chromium; the same in Microsoft Edge on a Windows machine, which the deploy does not wait for;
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
node donation/build.mjs --check --since origin/main  # also fails when VERSION was not raised (needs the whole git history)
node --test donation/tests/*.test.mjs           # rules, and the lookup against 540 typed entries
node donation/tests/e2e.mjs                     # the built file opened from disk and driven in Chromium (271 checks)
BROWSER=firefox node donation/tests/e2e.mjs     # the same in Firefox
node donation/tests/powercut.mjs                # the browser killed a moment after Add: the product must be there
BROWSER=firefox node donation/tests/powercut.mjs
node donation/tests/print.mjs                   # the print window's own PDF: the app's pages only, half an inch of margin
```

The browser checks need Playwright where Node can find it, for example `npm install --no-save playwright pdfjs-dist` at the
repository root, then `npx playwright install chromium firefox`. The `donation` workflow runs all of them on every pull
request. Add a dated entry to [docs/DECISIONS.md](docs/DECISIONS.md) for every change in behaviour. Merging to `main`
updates the link, and a PC using the link gets the new version the next time it opens the page; a PC using the file
gets it only when an administrator replaces the file (after *Save a backup copy*).

## License

[MIT](LICENSE). The Donation Inventory bundles nothing from third parties. A branch copied with the barcode app keeps
that app's licences (the Open Food Facts data on `data-store` is ODbL).
