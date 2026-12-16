// A power cut, as near as a test can make one: the browser is killed outright a moment after a product is added, and
// the app is opened again in the same browser profile. The product must be there (docs/DECISIONS.md 2026-12-07,
// "A second copy"). Without the second copy the browser loses it: it writes its storage to the disk up to a minute late.
//   node donation/tests/powercut.mjs                      (Chromium, killed 300 ms, 50 ms and 0 ms after "Add")
// "0 ms" is 0 ms after the app's second copy (IndexedDB) holds the change: the app cannot keep a change through a cut
// that comes before it has written it, and a kill at once after the screen changed sometimes came first.
//   BROWSER=firefox node donation/tests/powercut.mjs
// The donation workflow runs it in Chromium and Firefox. Each browser starts signed in (the volunteers' sign-in, kept
// in sessionStorage for the window, as after "Sign in"): the sign-in itself is checked in e2e.mjs.
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execSync } from "node:child_process";

const pw = createRequire(import.meta.url)("playwright");
const BROWSER = process.env.BROWSER || "chromium";
const engine = pw[BROWSER];
const file = new URL("../SEFB-Donation-Inventory.html", import.meta.url);
const launch = BROWSER === "firefox" ? { firefoxUserPrefs: { "security.fileuri.strict_origin_policy": true } } : {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SIGNED_IN = () => { try { sessionStorage.setItem("sfbdi.signedIn", JSON.stringify({ g: 0, t: Date.now() })); } catch (e) { /* storage blocked */ } };   // never signed out here; localStorage is not read this early
let failed = 0;
/** The app's IndexedDB copy of the donation holds the product (what: "add") or its erasure ("erase"). */
const secondCopy = (page, what) => page.evaluate((what) => new Promise((done) => {
  const r = indexedDB.open("sfbdi", 1);
  r.onerror = () => done(false);
  r.onsuccess = () => {
    const db = r.result;
    let g;
    try { g = db.transaction("kv").objectStore("kv").get("sfbdi.donation.v2"); } catch (e) { db.close(); done(false); return; }
    g.onsuccess = () => {
      const v = g.result; db.close();
      if (what === "erase") done(!!v && v.text === null);
      else { try { done(!!v && typeof v.text === "string" && JSON.parse(v.text).lines.length > 0); } catch (e) { done(false); } }
    };
    g.onerror = () => { db.close(); done(false); };
  };
}), what);

async function once(gap, what) {
  const profile = mkdtempSync(path.join(tmpdir(), "sfbdi-cut-"));
  const name = BROWSER + ", killed " + gap + " ms after " + (gap === 0 ? "its second copy, after " : "") + (what === "erase" ? "“Yes, erase all entries”" : "“Add”");
  let ctx = null;
  try {
    ctx = await engine.launchPersistentContext(profile, launch);
    await ctx.addInitScript(SIGNED_IN);
    let page = ctx.pages()[0] || (await ctx.newPage());
    await page.goto(file.href);
    await page.click("#start-btn");
    await page.fill("#q", "corn"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
    await page.fill("#qty", "3"); await page.keyboard.press("Enter");
    await page.waitForSelector("#lines li");
    if (what === "erase") {                                    // the donation is erased: it must not come back either
      await sleep(1500);
      await page.click("#cancel-btn"); await page.click("#ask-yes");
      await page.waitForSelector("#s-home:not([hidden])");
    }
    if (gap === 0) {                                           // looking only: the second copy holds the change
      const t = Date.now();
      while (!(await secondCopy(page, what)) && Date.now() - t < 5000) await sleep(2);
      if (!(await secondCopy(page, what))) { console.log("FAIL " + name + ": the second copy never held the change (5 s)"); failed++; return; }
    }
    await sleep(gap);
    try { execSync("pkill -9 -f " + JSON.stringify(profile)); } catch (e) { /* pkill's exit code */ }
    await sleep(1500);
    try { await ctx.close(); } catch (e) { /* it is dead */ }
    ctx = await engine.launchPersistentContext(profile, launch);
    await ctx.addInitScript(SIGNED_IN);
    page = ctx.pages()[0] || (await ctx.newPage());
    await page.goto(file.href);
    await sleep(1000);
    const there = await page.locator("#resume-btn").isVisible();
    const info = there ? await page.locator("#resume-info").innerText() : "";
    const ok = what === "erase" ? !there : there && /^3 items, /.test(info);
    console.log((ok ? "ok   " : "FAIL ") + name + ": " + (what === "erase" ? "the donation stays erased" : there ? info : "the product is gone"));
    if (!ok) failed++;
  } catch (e) {                                                // a step that could not be done: this cut fails, the next one runs
    console.log("FAIL " + name + ": " + String((e && e.message) || e).split("\n")[0]);
    failed++;
  } finally {                                                  // the browser and its profile go whatever happened
    if (ctx) await ctx.close().catch(() => {});
    try { execSync("pkill -9 -f " + JSON.stringify(profile)); } catch (e) { /* nothing was left running */ }
    rmSync(profile, { recursive: true, force: true });
  }
}

for (const gap of [300, 50, 0]) await once(gap, "add");
for (const gap of [300, 0]) await once(gap, "erase");
console.log(failed ? failed + " failed" : BROWSER + ": every change made before the cut was there afterward");
process.exit(failed ? 1 : 0);
