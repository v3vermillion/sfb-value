# Donation Inventory (item and price lookup)

Built to the food bank's specification of 12/04/26 ("Donation Inventory APP") and its price sheet of 11/1/2026:
look up the standard price of each donated product and keep a running total for the donation log.
One file, `SEFB-Donation-Inventory.html`. It runs on the food bank's one PC by double-clicking it: no install, no internet.
The same file is also served at https://sfb-value.forgetraining.workers.dev ("What to know" says what that changes).
The sign-in screen and the Home screen show its version (for example `Version 4.3`). Each update raises it (4.4, 4.5
and on); the checks refuse an update that changes the file without raising it, so a version always names one file.

## Setting up the PC (once)
1. Download `SEFB-Donation-Inventory.html` (on GitHub, open the file and click **Download raw file**), put it on the PC
   (Desktop or Documents) and keep it in that one place.
2. Double-click it. It opens in the PC's browser (Edge or Chrome; Firefox works too). Always use the same browser
   and the same Windows sign-in: the price list is kept by that browser.
3. Sign in with the username and password (the owner has them). It is the only password in the app; there is nothing
   else to set up.
4. Click **Price list**, then **Instructions**, and print them for the office: backup, restoring the list, a new
   version.
5. Check that the list survives: after the first change to the price list (or after **Load a backup copy**), close the
   browser, restart the PC, open the file. **Help** must not say "This is the original list" under "This
   computer". (A PC that wipes browsing data at shutdown cannot keep the list.)

## Signing in (everyone)
The app opens on a sign-in screen: one username and password shared by everyone who uses the app (the specification:
"All donation people will share one login/password"). Since version 3.4 it is the only password in the app: anyone who is
signed in can open the price list. The username is one word; capitals and spaces at its ends do not matter in it, a
space inside it does. Capitals matter in the password, so the screen says "Caps Lock is on"
beside the Password box while the keyboard is in it. The eye in that box shows what was typed. A sign-in that is
refused says why under the boxes and frames in red the boxes it is about; room for two lines of that reason is
always kept, so nothing moves when it appears, whatever font the computer has. Signing in lasts for that window until
it is closed or **Sign out** on the Home screen is clicked, which signs out every window of the app; a donation in
progress is kept and offered again after the next sign-in. A new window asks again, and so does a browser that reopens
its tabs after it was closed (Edge and Chrome's "Continue where you left off"). The password is not in this repository
(it is public): the file holds only a salted, repeated SHA-256 of the username and the password together (`SIGN_IN` in
`core.js`). The sign-in is a lock on a shared PC.

- **Five incorrect tries in a row:** the app asks for a 30-second wait in that window and counts the seconds down;
  what is typed during the wait is not checked. A blank box does not count as a try.
- **Fixed in the file:** the username and password cannot be changed on the PC, and nothing the browser keeps or a
  backup copy holds can change them (a backup copy is the price list only). To change them, the developer makes a
  new version of the file with another `SIGN_IN` (`makeSignIn`, a new salt).
- **Forgotten:** the sign-in screen says "For sign-in assistance, contact the developer."

## Using it (volunteers)
Start Donation → type the product name → choose the product → type the quantity → Add. The running total and
Finish stay at the top. Finish shows the total to write in the donation log; Start Donation begins the next one.

- The list shows the products that begin with what was typed (capitals do not matter). Under them, apart: products
  that have the words anywhere in the name or under another name ("jelly" finds Jam, "tp" finds Toilet Paper).
- A misspelling is offered as a correction ("ceral": did you mean **cereal**; also a word with two letters left out,
  "chikn"), never taken for a product. The products that begin with what was typed are always judged on the entry
  exactly as it was typed.
- When no product has every word that was typed (a brand, a flavour), the products for the rest are offered under a
  label that says so ("del monte green beans": products for "green beans"; "dial soap": products for "soap").
- A product the list does not have is said to be not on the price list ("flour", "cream cheese", "canned tomatoes"),
  never led to a look-alike.
- A number typed before the product is the quantity, not a size: "12 cans of tuna" lists both tunas and says the 12 was
  not used ("12 oz tuna" is the 12 oz can).
- Enter chooses a product by itself only when exactly one product begins with what was typed. Otherwise the
  volunteer clicks the product or uses the ↓ key: the app never picks between sizes.
- The quantity is a whole number from 1 to 9,999. What is typed stays in the box as typed: "2.5" or "-3" is refused in
  words, never turned into 25 or 3. A quantity over 25 must be confirmed. The last change can be undone with Undo; a
  line can be changed with − and + or removed.
- A donation survives closing the window. The last finished donation can be shown again, and its total screen has
  **← Change this donation** until the next donation has a product in it. After that it is only shown, and a
  correction goes into the donation log by hand. Looking into it changes
  nothing (it stays the last donation); the first change makes it a donation in progress, a line under the total says
  which total it was finished with, and after Finish the total screen says which total the new one replaces
  (finished again with the same total, it is still the donation that was finished).
  **Print this donation** on the total screen prints its lines and total. The screen and the paper say when it was
  finished and which prices it was valued with ("Prices from the price list of November 1, 2026."; on paper, under
  the total). In Edge and Chrome the paper has the app's
  page only: the browser's own date, title, file location and page number are not printed on it (nor on the price list
  or the Instructions).
- A second mouse click in the same place within a moment (a double-click, also a slow or unsteady one, and for 1.5 s
  after the red warning at the top appeared or went away and moved the page) is not acted on, so it never presses what
  the first click put under the pointer. Only − and + can be clicked again and again.

## The price list (administrators)
**Price list** on the Home screen opens it for anyone who is signed in; there is no second password and it does not lock
itself. Add, change or delete items; give an item other names ("Other names"); print the list (description and
price); save a backup copy; load a backup copy; print the instructions.
*Home* leaves it and offers a backup copy first when the list has changes that are in none ("Save a backup copy
first?").

## What to know
- The list and its changes are kept **on that PC, in that browser, under that Windows sign-in**, not in the file and
  not on the internet. Clearing the browser's history ("cookies and site data"), another browser or sign-in, or a failed
  computer loses them. The app then shows the original list dated November 1, 2026, and **Help** says "This is the original
  list" under "This computer". **To restore the list: sign in, click Price list, click Load a backup copy.**
- So: **save a backup copy after a batch of changes and move it from the Downloads folder to Documents or OneDrive**
  (OneDrive keeps it if the PC fails). When the price list is opened, the app asks the browser to keep
  its data even when the disk runs low (persistent storage; Edge and Chrome decide by themselves). The app asks for a backup when
  the price list is left with changes not backed up. Load a backup copy describes both lists before it replaces
  anything and says when the copy is older; when the current list has changes that are in no backup copy, it saves one
  first; one Undo (it asks first, and says how the two lists differ) reinstates the previous list.
- A power cut or a browser closed by force loses nothing that was on the screen: every change is written twice, and the
  second copy is on the disk at once (a browser writes its ordinary storage up to a minute late). When the app is
  opened again it restores what the first copy lost. Both copies are in the same browser: clearing its data, or a
  failed computer, still loses them.
- **The link and the file keep separate lists.** Opened from https://sfb-value.forgetraining.workers.dev, the app needs
  the internet to open, and the browser keeps a separate price list and donations for it. Use only one of the
  two on the PC. Help shows which one is open ("Opened from: a file on this computer." or "a web address."). To switch,
  finish the donation in progress, click **Save a backup copy**, open the other one, sign in, click **Price
  list** and click **Load a backup copy**; then remove the one
  no longer used from the PC (the file, or the link's bookmark). A change merged into the repository reaches the
  link once its checks pass (if a check fails, the link keeps its version), and the list and donations kept for the
  link stay.
- The sign-in keeps others out of the app, the price list included. It is a lock on a shared PC, not protection
  against someone technical.
- What earlier versions kept in the browser for the administrator password and for a sign-in changed on the PC is
  removed when version 3.4 or later starts, and is never read.
- A newer version: save a backup copy, then put the new file where the old one was. In Edge and Chrome the list is
  kept; in another browser, load the backup copy.

## The original list
`items.json`: the 120 priced rows of the sheet's "Product list" with its "Low price" column, rounded to the cent.
Eleven names and four store names with certain spelling slips are corrected ("Talapia" → "Tilapia"); Type and Group
are not carried. Not included: the 13 "PPP-" Power Pack rows (the food bank decides). "Other names" holds other
names for an item and brands that sell one kind of product; a brand that sells several kinds (Kraft, Crest) and a
product the list has no item for (flour, crackers) are left out on purpose: those are the food bank's rulings.

## For developers
- `core.js` rules (lookup, money, quantity, donation lines, list editing, backup, the sign-in's hash) · `ui.js` screens ·
  `page.html`, `style.css` · `items.json` the original list
- `node donation/build.mjs` rebuilds the single file (`--check` verifies it is current; the `donation` workflow checks
  it on every pull request, and that a changed file has a version above every one main has had: `VERSION` in
  `build.mjs`)
- `node --test donation/tests/*.test.mjs`: rules, and the lookup against `tests/lookup-entries.json` (540 typed entries:
  beginnings, misspellings, plurals, word order, other names, brands, dictated entries, products not on the list)
- `node donation/tests/e2e.mjs [folder for screenshots]`: the built file opened from disk in Chromium and driven through
  the specification, every slip of the hand, every one-computer fault the audit reproduced and every fault the mock
  shifts and the reviews found, and the sign-in (271 checks; `BROWSER=firefox` for Firefox; needs Playwright; the `donation` workflow runs it in both)
- `node donation/tests/powercut.mjs`: the browser is killed outright a moment after "Add" and the app opened again;
  the product must be there (`BROWSER=firefox` for Firefox; the `donation` workflow runs it in both)
- `node donation/tests/print.mjs`: the app's print buttons clicked in a browser whose print window saves a PDF with
  "Headers and footers" ticked; the PDF has the app's pages only (no date, title, file location or page number of the
  browser's) with half an inch of margin on every side of every page (`PRINT_CHANNEL=msedge` for Microsoft Edge; needs
  Playwright and `pdfjs-dist`; the `donation` workflow runs it in Chromium and, on Windows, in Edge)
