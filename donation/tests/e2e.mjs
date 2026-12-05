// The built file, opened the way a PC opens it (double-click: a file:// address), driven through the whole spec.
//   node donation/tests/e2e.mjs [folder for screenshots]
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const file = new URL("../SEFB-Donation-Inventory.html", import.meta.url);
const shots = process.argv[2];
const profile = mkdtempSync(path.join(tmpdir(), "sfbdi-"));
const steps = [];
const step = (name) => { steps.push(name); console.log("ok  " + name); };

let ctx = await chromium.launchPersistentContext(profile, { viewport: { width: 1366, height: 768 }, acceptDownloads: true });
let page = ctx.pages()[0] || (await ctx.newPage());
const problems = [];
const watch = (p) => { p.on("pageerror", (e) => problems.push(String(e))); p.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); }); p.on("request", (r) => { if (!r.url().startsWith("file:") && !r.url().startsWith("blob:")) problems.push("network: " + r.url()); }); };
watch(page);
const shot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, name + ".png") }); };
const text = (sel) => page.locator(sel).innerText();
const results = () => page.locator("#results .result span:first-child").allInnerTexts();

await page.goto(file.href);
assert.equal(await page.locator("#storage-warning").isHidden(), true);
assert.match(await text("#home-list-info"), /^120 items/);
await shot("1-home");
step("opens from a file with no errors and no network");

// --- lookup flow ---
await page.click("#start-btn");
await page.keyboard.type("cer");                       // the search box already has the cursor
assert.deepEqual(await results(), ["Cereal - family -18-24oz", "Cereal - small 8-12oz"]);
await page.fill("#q", "CEREAL");
assert.deepEqual(await results(), ["Cereal - family -18-24oz", "Cereal - small 8-12oz"]);
step("'cer' / 'CEREAL' list the two cereals, capitals do not matter");

await page.fill("#q", "C");
const c = await results();
assert.equal(c.length, 16);                           // the 13 of the spec + Cleanser, Clothes Detergent, Conditioner from the sheet
assert.deepEqual(c.slice(0, 3), ["Carrots 1 lb", "Cereal - family -18-24oz", "Cereal - small 8-12oz"]);
assert.equal(c.at(-1), "Corn - 29 oz can");
await shot("2-typed-c");
step("'C' lists every item beginning with C");

await page.fill("#q", "cx");
assert.match(await text("#results"), /No product begins with/);
await page.keyboard.press("Backspace");                // backtrack a wrong letter
assert.equal((await results()).length, 16);
step("a wrong letter can be taken back");

await page.fill("#q", "corn");
await page.keyboard.press("Enter");                    // first match: Corn - 15 oz can
assert.equal(await text("#pick-name"), "Corn - 15 oz can");
await page.click("#pick-back");                        // wrong item: back to the list, text kept
assert.equal(await page.inputValue("#q"), "corn");
await page.keyboard.press("ArrowDown");
await page.keyboard.press("Enter");
assert.equal(await text("#pick-name"), "Corn - 29 oz can");
await page.keyboard.type("3");                         // the quantity is selected, typing replaces it
await shot("3-quantity");
await page.keyboard.press("Enter");
assert.equal(await text("#running-total"), "$3.48");   // 3 x 1.16
assert.equal(await page.evaluate(() => document.activeElement.id), "q");
assert.equal(await page.inputValue("#q"), "");
step("choose, go back, choose another, quantity, Add: running total shown and ready for the next product");

await page.fill("#q", "tuna 5");
await page.click("#results .result");
await page.fill("#qty", "30");
await page.click("#add-btn");
assert.equal(await page.locator("#ask").evaluate((d) => d.open), true);
assert.match(await text("#ask-title"), /Is 30 correct\?/);
await shot("4-confirm-over-25");
await page.click("#ask-no");
assert.equal(await text("#running-total"), "$3.48");
await page.fill("#qty", "26");
await page.click("#add-btn");
await page.click("#ask-yes");
assert.equal(await text("#running-total"), "$28.96");  // + 26 x 0.98
step("a quantity over 25 asks first; No changes nothing, Yes adds");

await page.fill("#q", "milk g");
await page.keyboard.press("Enter");
await page.fill("#qty", "25");
await page.keyboard.press("Enter");
assert.equal(await page.locator("#ask").evaluate((d) => d.open), false);
assert.equal(await text("#running-total"), "$116.21"); // + 25 x 3.49
step("exactly 25 does not ask");

for (const bad of ["0", "abc", "1.5", ""]) {
  await page.fill("#q", "bread");
  await page.keyboard.press("Enter");
  await page.fill("#qty", bad);
  await page.keyboard.press("Enter");
  assert.match(await text("#qty-error"), /whole number/);
  await page.keyboard.press("Escape");
}
assert.equal(await text("#running-total"), "$116.21");
step("a quantity that is not a whole number is refused");

await page.click('#lines button[aria-label="One less Milk Gallon"]');
assert.equal(await text("#running-total"), "$112.72");
await page.click('#lines button[aria-label="Remove Milk Gallon"]');
assert.equal(await text("#running-total"), "$28.96");
await shot("5-donation");
step("a line can be corrected or removed");

// --- survives closing the window; finish; start over ---
await ctx.close();
ctx = await chromium.launchPersistentContext(profile, { viewport: { width: 1366, height: 768 }, acceptDownloads: true });
page = ctx.pages()[0] || (await ctx.newPage());
watch(page);
await page.goto(file.href);
assert.match(await text("#resume-btn"), /\$28\.96/);
await page.click("#resume-btn");
await page.click("#finish-btn");
assert.equal(await text("#finish-total"), "$28.96");
assert.equal(await text("#finish-count"), "29 items");
await shot("6-finish");
await page.click("#finish-back");
assert.equal(await text("#running-total"), "$28.96");
await page.click("#finish-btn");
await page.click("#again-btn");
assert.equal(await text("#running-total"), "$0.00");
assert.equal(await page.locator("#lines-empty").isVisible(), true);
step("a closed window keeps the donation; Finish shows the total; Start Donation starts clean");

// --- administrator ---
await page.click("#home-btn");
await page.click("#admin-btn");
assert.match(await text("#login-title"), /Create/);
await page.fill("#pw", "food"); await page.fill("#pw2", "fooo");
await page.click("#login-submit");
assert.match(await text("#login-error"), /do not match/);
await page.fill("#pw2", "food");
await page.click("#login-submit");
assert.equal(await page.locator("#s-admin").isVisible(), true);
assert.equal(await page.evaluate(() => localStorage.getItem("sfbdi.auth.v1").includes("food")), false);
step("the first visit creates the password; it is not stored as typed");

await page.click("#admin-lock");
await page.click("#admin-btn");
assert.match(await text("#login-title"), /^Administrator$/);
await page.fill("#pw", "wrong"); await page.click("#login-submit");
assert.match(await text("#login-error"), /not right/);
assert.equal(await page.locator("#s-admin").isHidden(), true);
await page.fill("#pw", "food"); await page.click("#login-submit");
assert.equal(await page.locator("#s-admin").isVisible(), true);
step("a wrong password stays out, the right one opens the list");

await page.click("#item-add");
await page.fill("#e-name", "milk gallon"); await page.fill("#e-price", "2");
await page.click('#edit-form button[type="submit"]');
assert.match(await text("#e-name-error"), /already in the list/);
await page.fill("#e-name", "Rice 5 lb bag"); await page.fill("#e-price", "abc");
await page.click('#edit-form button[type="submit"]');
assert.match(await text("#e-price-error"), /price/);
await page.fill("#e-price", "3.5"); await page.fill("#e-type", "Staple"); await page.fill("#e-group", "Side"); await page.fill("#e-store", "Walmart");
await page.click('#edit-form button[type="submit"]');
assert.match(await text("#admin-info"), /^121 items/);
step("add an item (a duplicate or a bad price is refused)");

await page.fill("#admin-q", "milk g");
await page.click('#admin-table button[aria-label="Change Milk Gallon"]');
await page.fill("#e-price", "3.59");
await page.click('#edit-form button[type="submit"]');
assert.match(await text("#admin-table tbody"), /\$3\.59/);
await page.fill("#admin-q", "floss");
await page.click('#admin-table button[aria-label="Delete Floss"]');
await page.click("#ask-yes");
assert.match(await text("#admin-info"), /^120 items/);
await page.fill("#admin-q", "");
await shot("7-admin");
step("modify and delete");

const [csv] = await Promise.all([page.waitForEvent("download"), page.click("#list-csv")]);
assert.match(csv.suggestedFilename(), /^SEFB-price-list-\d{4}-\d{2}-\d{2}\.csv$/);
const csvText = readFileSync(await csv.path(), "utf8");
assert.ok(csvText.includes("Rice 5 lb bag,Staple,Side,3.50,Walmart") && csvText.includes("Milk Gallon,Perishable,Milk,3.59,"));
const [bak] = await Promise.all([page.waitForEvent("download"), page.click("#list-backup")]);
const bakPath = await bak.path();
step("spreadsheet and backup files download");

await page.evaluate(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; });
await page.click("#list-print");
await page.emulateMedia({ media: "print" });
assert.equal(await page.evaluate(() => window.__printed), 1);
assert.equal(await page.locator("#print-area tbody tr").count(), 120);
assert.equal(await page.locator("#print-area").isVisible(), true);
assert.equal(await page.locator("main").isVisible(), false);
if (shots) await page.pdf({ path: path.join(shots, "price-list.pdf"), format: "Letter", margin: { top: "0.5in", bottom: "0.5in", left: "0.5in", right: "0.5in" } }).catch(() => {});
await shot("8-print-list");
await page.emulateMedia({ media: "screen" });
step("the list prints on its own: every item, nothing else on the page");

await page.click("#list-reset"); await page.click("#ask-yes");
assert.match(await text("#admin-info"), /^120 items/);
await page.fill("#admin-q", "rice 5");
assert.equal(await page.locator("#admin-table tbody tr").count(), 0);
await page.setInputFiles("#restore-file", bakPath);
await page.click("#ask-yes");
await page.fill("#admin-q", "rice 5");
assert.equal(await page.locator("#admin-table tbody tr").count(), 1);
step("the original list can be put back, and a backup loaded");

await page.click("#admin-lock");
await page.click("#start-btn");
await page.fill("#q", "rice");
assert.deepEqual(await results(), ["Rice 5 lb bag", "Large Potato/Rice"]);   // begins with it first, then the other product with that word
await page.fill("#q", "floss");
assert.equal((await results()).length, 0);
await page.fill("#q", "milk g");
assert.match(await text("#results"), /\$3\.59/);
step("the donation form uses the changed list");

await page.setViewportSize({ width: 390, height: 800 });
assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
await page.setViewportSize({ width: 1366, height: 768 });
const sizes = await page.evaluate(() => ["#q", ".result", "#running-total", "#finish-btn"].map((s) => parseFloat(getComputedStyle(document.querySelector(s)).fontSize)));
assert.ok(sizes.every((px) => px >= 20), "font sizes " + sizes);
step("large type (20 px or more); nothing runs off a narrow screen");

await page.goto(file.href + "#reset-password");
await page.click("#ask-yes");
await page.click("#admin-btn");
assert.match(await text("#login-title"), /Create/);
step("a forgotten password can be cleared by the person who set the PC up; the list is kept");

await ctx.close();
assert.deepEqual(problems, []);
console.log("\n" + steps.length + " checks passed");
