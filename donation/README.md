# Donation Inventory (item and price lookup)

Built to the food bank's specification of 12/04/26 ("Donation Inventory APP") and its price sheet of 11/1/2026.
One file, `SEFB-Donation-Inventory.html`: it runs on any PC by double-clicking it. No install, no internet.

## Setting up a PC
1. Copy `SEFB-Donation-Inventory.html` to the PC (Desktop or Documents). Keep it in one place: do not move or rename it later.
2. Double-click it. It opens in the PC's browser (Edge, Chrome or Firefox).
3. Click **Item list (administrator)** and choose the administrator password (Ursula and Debbie share it).
4. Optional: in the browser, bookmark the page or make it the home page.

## Using it (donation people, no password)
Start Donation → type the product name → choose the product → enter the quantity → Add. The running total is on
the screen the whole time. Finish shows the total to write in the donation log; Start Donation begins the next one.
A quantity over 25 asks "is that correct?". A wrong letter, a wrong product or a wrong line can each be taken back.

## The list (administrators, password)
Add, change or delete items; print the list; save it as a spreadsheet (opens in Excel); save or load a backup file.

## What to know
- The list and its changes are kept **on that PC, in that browser**. Another PC has its own copy: carry changes over with
  Save a backup → Load a backup. Clearing the browser's history ("cookies and site data") erases the changes, so save
  a backup after editing the list.
- The password keeps volunteers out of the list. It is a lock on a shared PC, not protection against someone technical.
- **If the password is forgotten:** open the file, click in the address bar, add `#reset-password` to the very end of
  the address and press Enter. Confirm, then choose a new password. The list is kept.

## For developers
- `core.js` rules (search, money, quantity, list editing, backup, password) · `ui.js` screens · `page.html`, `style.css` · `items.json` the starting list
- `node donation/build.mjs` rebuilds the single file (`--check` verifies it is current)
- `node --test donation/tests/*.test.mjs` · `node donation/tests/e2e.mjs` (Chromium, the built file opened from disk)
