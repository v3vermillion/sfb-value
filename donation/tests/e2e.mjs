// The built file, opened the way the PC opens it (double-click: a file:// address) and driven through the specification,
// then through every slip of the hand and every one-computer fault the audit reproduced (docs/DECISIONS.md 2026-12-05),
// and every fault the mock shifts found (docs/DECISIONS.md 2026-12-07, "the mock shift", and 2026-12-08, its later rounds).
//   node donation/tests/e2e.mjs [folder for screenshots]
//   BROWSER=firefox node donation/tests/e2e.mjs        (Chromium by default)
import { createRequire } from "node:module";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const pw = require("playwright");
const BROWSER = process.env.BROWSER || "chromium";
const engine = pw[BROWSER];
const file = new URL("../SEFB-Donation-Inventory.html", import.meta.url);
const LIST = JSON.parse(readFileSync(new URL("../items.json", import.meta.url), "utf8")).items;
const cents = (name) => LIST.find((it) => it.name === name).cents;
const money = (c) => "$" + (c / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const shots = process.argv[2];
const SIZE = { width: 1366, height: 630 };          // a 1366 x 768 screen, less the browser's own bars
const PASSWORD = "pantry-2026";
// Every screen is behind the volunteers' sign-in. The real username and password are not in the repository (only their
// salted hash is, core.js SIGN_IN), so the sign-in screen is driven with these, put in place of SIGN_IN on the page.
const TEST_USER = "Test Volunteers", TEST_PW = "Test-pass 2026!";
/**
 * This window has signed in, as after "Sign in" (sessionStorage); a browser that blocks storage signs in on the screen.
 * g: the number of sign-outs it signed in under, 0: the browsers given this never click "Sign out" (sections 0 and 0b,
 * which do, start signed out). It does not read localStorage: read this early, Chromium can give the page an older copy.
 */
const SIGNED_IN = () => { try { sessionStorage.setItem("sfbdi.signedIn", JSON.stringify({ g: 0, t: Date.now() })); } catch (e) { /* storage blocked */ } };
/**
 * The same for a page whose clock is faked (page.clock): the faked clock is put in place after the scripts above run, and
 * a page reloaded after the clock was moved on would find its sign-in minutes old. Its time is the page's own, read when
 * the app first asks for it.
 */
const SIGNED_IN_FAKED_CLOCK = () => {
  const get = Storage.prototype.getItem;
  Storage.prototype.getItem = function (k) {
    if (k === "sfbdi.signedIn" && this === window.sessionStorage) { Storage.prototype.getItem = get; return JSON.stringify({ g: 0, t: Date.now() }); }
    return get.call(this, k);
  };
};
const signedRecord = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem("sfbdi.signedIn") || "null"));

const problems = [];
function watch(p) {
  p.on("pageerror", (e) => problems.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  p.on("request", (r) => { if (!r.url().startsWith("file:") && !r.url().startsWith("blob:")) problems.push("network: " + r.url()); });
}
const open = [];
/**
 * A new browser profile in the temporary folder. It is removed once its browser has closed (ctx.close() resolved: Firefox
 * still writes it while the "close" event is sent), and any left then at the end of the run (a Firefox profile is about
 * 30 MB, and a run makes over 80).
 */
const profiles = new Set();
function newProfile() { const p = mkdtempSync(path.join(tmpdir(), "sfbdi-")); profiles.add(p); return p; }
function removeOnClose(ctx, profile) {
  const close = ctx.close.bind(ctx);
  ctx.close = async (...args) => {
    try { await close(...args); }
    finally { try { rmSync(profile, { recursive: true, force: true }); profiles.delete(profile); } catch (e) { /* at the end of the run */ } }
  };
}
/** A browser with nothing saved in it, signed in (unless opts.signedOut), on the app's first screen. */
async function fresh(opts = {}) {
  const profile = newProfile();
  const launch = { viewport: opts.viewport || SIZE, acceptDownloads: true };
  if (BROWSER === "firefox") launch.firefoxUserPrefs = { "security.fileuri.strict_origin_policy": true };
  if (opts.launch) Object.assign(launch, opts.launch);
  const ctx = await engine.launchPersistentContext(profile, launch);
  removeOnClose(ctx, profile);
  open.push(ctx);
  if (!opts.signedOut) await ctx.addInitScript(SIGNED_IN);
  const page = person(ctx.pages()[0] || (await ctx.newPage()));
  watch(page);
  if (opts.clock) {
    await page.clock.install();
    if (!opts.signedOut) await page.addInitScript(SIGNED_IN_FAKED_CLOCK);
  }
  await page.goto(file.href);
  return { ctx, page };
}
/**
 * The app does not act on a mouse click within 0.8 s and 15 px of the last click it acted on (the second click of a
 * double-click, even a slow or unsteady one, is never an order). A person who means two clicks in one place takes
 * longer than that, so the script waits there too; everywhere else it clicks as fast as it can.
 */
function person(page) {
  let was = null;
  const pace = async (sel, o) => {
    const target = page.locator(sel).first();
    await target.waitFor({ state: "visible" });
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    const at = { x: box.x + (o && o.position ? o.position.x : box.width / 2), y: box.y + (o && o.position ? o.position.y : box.height / 2) };
    if (was && Math.abs(at.x - was.x) <= 20 && Math.abs(at.y - was.y) <= 20) { const left = 900 - (Date.now() - was.t); if (left > 0) await page.waitForTimeout(left); }
    return at;
  };
  for (const name of ["click", "dblclick"]) {
    const act = page[name].bind(page);
    page[name] = async (sel, o) => { const at = await pace(sel, o); await act(sel, o); was = Object.assign(at, { t: Date.now() }); };
  }
  page.rest = () => page.waitForTimeout(900);          // before a click made some other way (a locator, the mouse)
  return page;
}
const failed = [];
let done = 0;
async function check(name, fn) {
  done++;
  try { await fn(); console.log("ok   " + name); }
  catch (e) { failed.push(name); console.log("FAIL " + name + "\n       " + String((e && e.message) || e).split("\n").slice(0, 8).join("\n       ")); }
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, BROWSER + "-" + name + ".png") }); };

// ---- what a person does and sees ----
const text = (page, sel) => page.locator(sel).innerText();
const rows = (page) => page.locator("#results .result span:first-child").allInnerTexts();
const activeRow = async (page) => ((await page.locator("#results .result.active").count()) ? page.locator("#results .result.active span:first-child").innerText() : null);
const lines = (page) => page.evaluate(() => Array.from(document.querySelectorAll("#lines li")).map((li) => li.querySelector(".line-name").textContent + " x" + li.querySelector(".line-qty").textContent));
const total = (page) => text(page, "#running-total");
const visible = (page, sel) => page.locator(sel).isVisible();
const stored = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
/** What "Clear browsing data" does to the app: the browser's storage for the file goes, and so does the app's second copy of it. */
const wipe = (page) => page.evaluate(() => new Promise((done) => {
  localStorage.clear();
  const r = indexedDB.deleteDatabase("sfbdi");
  r.onsuccess = r.onerror = () => done();
  setTimeout(done, 3000);
}));
const focusId = (page) => page.evaluate(() => document.activeElement && document.activeElement.id);
/**
 * Adds a product by keyboard the way a volunteer does: type, point at the row (Enter alone when the one product is
 * already marked, otherwise the ↓ key to the first row), Enter, the quantity, Enter.
 */
async function choose(page, typed) {
  await page.fill("#q", typed);
  if (!(await activeRow(page))) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
}
async function add(page, typed, qty) {
  await choose(page, typed);
  assert.equal(await visible(page, "#pick"), true, "“" + typed + "”: a product was chosen");
  await page.keyboard.type(String(qty));
  await page.keyboard.press("Enter");
}
/** The volunteers' sign-in, typed on its screen with the stand-in username and password (TEST_USER, TEST_PW). */
const useTestSignIn = (page) => page.evaluate(([u, p]) => { window.SFBCore.SIGN_IN = window.SFBCore.makeSignIn(u, p, "0123456789abcdef0123456789abcdef"); }, [TEST_USER, TEST_PW]);
async function volunteerSignIn(page, user = TEST_USER, password = TEST_PW) {
  await useTestSignIn(page);
  await page.fill("#si-user", user);
  await page.fill("#si-pw", password);
  await page.click("#signin-submit");
}
async function signIn(page, password = PASSWORD) {
  await page.click("#admin-btn");
  await page.fill("#pw", password);
  if (await visible(page, "#pw2")) await page.fill("#pw2", password);
  await page.click("#login-submit");
  assert.equal(await visible(page, "#s-admin"), true, "the price list opens");
}
/** Loads a file as a backup copy and waits for the question about it. */
async function loadBackup(page, f) {
  await page.setInputFiles("#restore-file", { name: f.name, mimeType: "application/json", buffer: f.buffer });
  await page.waitForSelector("#ask[open]");
}
const yes = (page) => page.click("#ask-yes");
const no = (page) => page.click("#ask-no");
async function download(page, action) {
  const [d] = await Promise.all([page.waitForEvent("download"), action()]);
  return { name: d.suggestedFilename(), path: await d.path() };
}
/** Text on screen smaller than 20 px, as "size tag text". */
const smallText = (page) => page.evaluate(() => {
  const bad = [], seenEl = new Set();
  const see = (elm, sample) => {
    if (!elm || seenEl.has(elm) || elm.closest("script,style,datalist,#print-area")) return;
    seenEl.add(elm);
    if (!elm.checkVisibility({ checkVisibilityCSS: true })) return;
    const px = parseFloat(getComputedStyle(elm).fontSize);
    if (px < 19.99) bad.push(px + "px " + elm.tagName.toLowerCase() + (elm.id ? "#" + elm.id : "") + " “" + sample.trim().slice(0, 30) + "”");
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.nodeValue.trim()) see(n.parentElement, n.nodeValue);
  for (const f of document.querySelectorAll("input:not([type=file]),textarea")) see(f, f.value || "(field)");
  return bad;
});
const sideways = (page) => page.evaluate(() => Math.round(document.documentElement.scrollWidth - document.documentElement.getBoundingClientRect().width));
const inWindow = (page, sel) => page.evaluate((s) => {
  const r = document.querySelector(s).getBoundingClientRect();
  return r.width > 0 && r.top >= 0 && r.left >= 0 && r.bottom <= window.innerHeight + 0.5 && r.right <= window.innerWidth + 0.5;
}, sel);

// =====================================================================================================================
// 0. The volunteers' sign-in (docs/DECISIONS.md 2026-12-10, "the volunteers' sign-in")
// =====================================================================================================================
{
  const { ctx, page } = await fresh({ signedOut: true });
  await check("sign-in: the app opens on the sign-in screen and shows nothing else", async () => {
    assert.equal(await visible(page, "#s-signin"), true);
    for (const s of ["home", "donation", "finish", "login", "admin", "guide", "help"]) assert.equal(await visible(page, "#s-" + s), false, s + " is hidden");
    assert.equal(await visible(page, "#home-btn"), false, "no Home link");
    assert.equal(await focusId(page), "si-user", "the cursor is in the Username box");
    assert.match(await text(page, "#signin-version"), /^Version \d+\.\d+$/);
    assert.deepEqual(await smallText(page), [], "no text under 20 px");
    assert.equal(await sideways(page), 0);
    await shot(page, "00-signin");
  });
  await check("sign-in: the file's own sign-in is a salted hash record (core.test.mjs checks it is written out, not computed)", async () => {
    const rec = await page.evaluate(() => window.SFBCore.SIGN_IN);
    assert.match(rec.salt, /^[0-9a-f]{32}$/);
    assert.match(rec.hash, /^[0-9a-f]{64}$/);
    assert.equal(rec.rounds, 2000);
  });
  await check("sign-in: empty boxes, a wrong password or a wrong username are refused, and nothing opens", async () => {
    await page.click("#signin-submit");
    assert.equal(await text(page, "#signin-error"), "Type the username and the password.");
    assert.equal(await focusId(page), "si-user");
    await useTestSignIn(page);
    await page.fill("#si-user", TEST_USER);
    await page.keyboard.press("Enter");
    assert.equal(await text(page, "#signin-error"), "Type the username and the password.");
    assert.equal(await focusId(page), "si-pw", "the empty box gets the cursor");
    await page.keyboard.type(TEST_PW.toLowerCase());              // the password's capitals matter
    await page.keyboard.press("Enter");
    assert.equal(await text(page, "#signin-error"), "The username or password is incorrect. Try again.");
    assert.equal(await page.inputValue("#si-pw"), "", "the password is typed again");
    assert.equal(await page.inputValue("#si-user"), TEST_USER, "the username stays");
    assert.equal(await focusId(page), "si-pw");
    await page.fill("#si-user", "Test Volunteer");
    await page.fill("#si-pw", TEST_PW);
    await page.keyboard.press("Enter");
    assert.equal(await text(page, "#signin-error"), "The username or password is incorrect. Try again.");
    assert.equal(await visible(page, "#s-signin"), true);
    assert.equal(await visible(page, "#s-home"), false);
    assert.equal(await page.evaluate(() => sessionStorage.getItem("sfbdi.signedIn")), null);
  });
  await check("sign-in: the right username (capitals and spaces do not matter) and password open the Home screen", async () => {
    await page.fill("#si-user", "  test   VOLUNTEERS ");
    await page.fill("#si-pw", TEST_PW);
    await page.keyboard.press("Enter");
    assert.equal(await visible(page, "#s-home"), true);
    assert.equal(await visible(page, "#s-signin"), false);
    assert.match(await text(page, "#setup-notice"), /Setup is not finished on this computer/);
    const rec = await signedRecord(page);
    assert.ok(rec && typeof rec.t === "number" && Math.abs(rec.t - (await page.evaluate(() => Date.now()))) < 5000 && rec.g === 0, JSON.stringify(rec));
    const kept = await page.evaluate(() => JSON.stringify(Object.assign({}, localStorage, sessionStorage)));
    assert.ok(!kept.includes(TEST_PW) && !kept.toLowerCase().includes("test volunteers"), "neither the username nor the password is kept");
    assert.equal(await page.inputValue("#si-pw"), "", "the password box is emptied");
  });
  await check("sign-in: it lasts while the window is open (a reload); a new window asks again", async () => {
    await page.click("#start-btn");
    await add(page, "corn", 2);
    await page.reload();
    assert.equal(await visible(page, "#s-home"), true, "no sign-in after a reload");
    assert.equal(await visible(page, "#resume-btn"), true);
    const b = person(await ctx.newPage());
    watch(b);
    await b.goto(file.href);
    assert.equal(await visible(b, "#s-signin"), true, "a new window asks for the sign-in");
    assert.equal(await visible(b, "#s-home"), false);
    await b.close();
  });
  await check("sign-in: a window the browser brings back after it was closed (its tabs reopened) asks again, as does one last seen minutes ago", async () => {
    // Edge and Chrome keep a window's sessionStorage when they reopen the tabs of a closed browser; such a start is a
    // "back_forward" one. A window left for long (a computer asleep) is the other case.
    const b = person(await ctx.newPage());
    watch(b);
    await b.addInitScript(() => {
      sessionStorage.setItem("sfbdi.signedIn", JSON.stringify({ g: 0, t: Date.now() }));
      const real = performance.getEntriesByType.bind(performance);
      performance.getEntriesByType = (t) => (t === "navigation" ? [{ type: "back_forward" }] : real(t));
    });
    await b.goto(file.href);
    assert.equal(await visible(b, "#s-signin"), true, "brought back: the sign-in is asked");
    assert.equal(await b.evaluate(() => sessionStorage.getItem("sfbdi.signedIn")), null);
    await b.close();
    const c = person(await ctx.newPage());
    watch(c);
    // set by the page, not by a script run as the page starts: in Chromium, storage written that early is now and then
    // missing after the page's own sign-in and a reload (never so without such a script)
    await c.goto(file.href);
    await c.evaluate(() => sessionStorage.setItem("sfbdi.signedIn", JSON.stringify({ g: 0, t: Date.now() - 4 * 60 * 1000 })));
    await c.reload();
    assert.equal(await visible(c, "#s-signin"), true, "last seen 4 minutes ago: the sign-in is asked");
    await volunteerSignIn(c);
    assert.equal(await visible(c, "#s-home"), true);
    await c.reload();
    assert.equal(await visible(c, "#s-home"), true, "a reload right after keeps it");
    await c.close();
  });
  await check("sign-in at 200%: the reason and the box the keyboard is in are in the window", async () => {
    const b = person(await ctx.newPage());
    watch(b);
    await b.setViewportSize({ width: 683, height: 315 });
    await b.goto(file.href);
    await useTestSignIn(b);
    const seen = async (what) => {
      const r = await b.evaluate(() => ["signin-error", document.activeElement.id].map((id) => { const x = document.getElementById(id).getBoundingClientRect(); return [id, x.top, x.bottom]; }));
      for (const [id, top, bottom] of r) assert.ok(top >= 0 && bottom <= 315 + 0.5, what + ": " + id + " at " + Math.round(top) + "-" + Math.round(bottom));
    };
    await b.keyboard.press("Enter");
    assert.equal(await text(b, "#signin-error"), "Type the username and the password.");
    await seen("empty boxes");
    await b.fill("#si-user", TEST_USER); await b.fill("#si-pw", "wrong"); await b.keyboard.press("Enter");
    assert.equal(await text(b, "#signin-error"), "The username or password is incorrect. Try again.");
    assert.equal(await focusId(b), "si-pw");
    await seen("a wrong pair");
    await b.close();
  });
  await check("sign-out in one window signs out every window of the app; signing in again in one does not open the others", async () => {
    const b = person(await ctx.newPage());
    watch(b);
    await b.goto(file.href);
    await volunteerSignIn(b);
    assert.equal(await visible(b, "#s-home"), true);
    await b.click("#help-btn");
    await page.click("#signout-btn");
    await b.waitForSelector("#s-signin:not([hidden])");
    assert.equal(await visible(b, "#s-help"), false, "the other window is back on the sign-in screen");
    assert.equal(await b.evaluate(() => sessionStorage.getItem("sfbdi.signedIn")), null);
    await b.reload();
    assert.equal(await visible(b, "#s-signin"), true, "also after a reload");
    await volunteerSignIn(page);
    assert.equal(await visible(page, "#s-home"), true);
    await b.bringToFront(); await b.waitForTimeout(300);
    assert.equal(await visible(b, "#s-signin"), true, "signing in again in one window does not open the other");
    await b.close();
  });
  await check("sign-out: back to the sign-in screen, also after a reload; the donation in progress is kept", async () => {
    await page.click("#signout-btn");
    assert.equal(await visible(page, "#s-signin"), true);
    assert.equal(await visible(page, "#home-btn"), false);
    assert.equal(await page.evaluate(() => sessionStorage.getItem("sfbdi.signedIn")), null);
    assert.equal(await page.inputValue("#si-user"), "");
    await page.reload();
    assert.equal(await visible(page, "#s-signin"), true, "and after a reload");
    await volunteerSignIn(page);
    assert.equal(await visible(page, "#resume-btn"), true);
    await page.click("#resume-btn");
    assert.deepEqual(await lines(page), ["Corn - 15 oz can x2"]);
  });
  await check("sign-in: #reset-password in the address waits for the sign-in, then asks", async () => {
    await page.click("#home-btn");
    await signIn(page);                                            // the administrator password is chosen
    await page.click("#home-btn");
    await page.click("#signout-btn");
    await page.goto(file.href + "#reset-password");
    await page.waitForTimeout(300);
    assert.equal(await visible(page, "#s-signin"), true);
    assert.equal(await page.locator("#ask[open]").count(), 0, "no question before the sign-in");
    await volunteerSignIn(page);
    await page.waitForSelector("#ask[open]");
    assert.equal(await text(page, "#ask-title"), "Clear the administrator password?");
    await no(page);
    assert.equal(await visible(page, "#s-home"), true);
    assert.ok(await stored(page, "sfbdi.auth.v1"), "the password is kept");
  });
  await check("sign-in: a change made in another window does not open anything here", async () => {
    await page.click("#signout-btn");
    const b = person(await ctx.newPage());
    watch(b);
    await b.goto(file.href);
    await volunteerSignIn(b);
    await b.click("#resume-btn");
    await add(b, "tuna 5", 1);
    await b.click("#finish-btn");
    await b.close();
    await page.bringToFront();
    await page.waitForTimeout(500);
    assert.equal(await visible(page, "#s-signin"), true);
    for (const s of ["home", "donation", "finish"]) assert.equal(await visible(page, "#s-" + s), false, s + " stays hidden");
  });
  await ctx.close();
}

// =====================================================================================================================
// 0b. The volunteers' sign-in changed by an administrator, and the administrators' way in when it is forgotten
// =====================================================================================================================
{
  const { ctx, page } = await fresh({ signedOut: true });
  const NEW_USER = "Front Desk", NEW_PW = "Desk-pass 1";
  /** The screen's own sign-in, typed: the username and password given (the file's own is the stand-in, TEST_USER). */
  const typeSignIn = async (p, user, password) => { await useTestSignIn(p); await p.fill("#si-user", user); await p.fill("#si-pw", password); await p.keyboard.press("Enter"); };
  const change = async (adminPw, user, pw, again = pw) => {
    await page.fill("#v-admin", adminPw); await page.fill("#v-user", user); await page.fill("#v-new", pw); await page.fill("#v-new2", again);
    await page.click("#vsi-form button[type=submit]");
  };
  const under = (id) => page.evaluate((b) => { const n = document.getElementById(b), at = n.closest(".pw-box") || n; return at.nextElementSibling && at.nextElementSibling.id; }, id);
  await check("sign-in screen: the boxes and the button only; no way in for administrators before an administrator password is set", async () => {
    assert.equal(await page.locator("#s-signin .lead").count(), 0, "no line of instructions above the boxes");
    assert.deepEqual(await page.locator("#s-signin p.quiet").evaluateAll((ps) => ps.map((p) => p.id + ": " + p.textContent.replace(/[\d.]+$/, "N"))), ["signin-sub: Sign in to continue", "signin-version: Version N"],
      "the grey lines: the one under the name and the version (no line about who has the username and password)");
    assert.equal(await visible(page, "#signin-admin"), false);
    await page.evaluate(() => document.getElementById("signin-admin").click());   // even pressed by a script: the screen that chooses a password is never shown
    assert.equal(await visible(page, "#s-signin"), true);
    assert.equal(await visible(page, "#s-login"), false);
  });
  await check("choosing the administrator password: “Save password” stands clear of the box above it and stays put when a reason appears; the reason goes when a box is typed in", async () => {
    await typeSignIn(page, TEST_USER, TEST_PW);
    await page.click("#admin-btn");
    const at = () => page.evaluate(() => { const b = document.getElementById("login-submit").getBoundingClientRect(), p = document.getElementById("pw2").getBoundingClientRect(); return { gap: Math.round(b.top - p.bottom), top: Math.round(b.top + scrollY) }; });
    const was = await at();
    assert.ok(was.gap >= 24, "the button is " + was.gap + " px under the box");
    for (const [a, b, said] of [["abc", "abc", "Use at least 4 characters."], ["pantry-1", "pantry-2", "The passwords do not match. Type both again."]]) {
      await page.fill("#pw", a); await page.fill("#pw2", b); await page.keyboard.press("Enter");
      assert.equal(await text(page, "#login-error"), said);
      assert.equal((await at()).top, was.top, "“" + said + "”: the button did not move");
      await page.keyboard.type("p");
      assert.equal(await text(page, "#login-error"), "", "typing again takes the reason away");
    }
    await page.fill("#pw", PASSWORD); await page.fill("#pw2", PASSWORD); await page.keyboard.press("Enter");
    assert.equal(await visible(page, "#s-admin"), true);
  });
  await check("“Add an item” and “Change”: a red reason stays while its box is still wrong and goes as soon as it is right", async () => {
    await page.click("#item-add");
    await page.fill("#e-price", "abc");
    await page.click("#edit button[type=submit]");
    assert.equal(await text(page, "#e-name-error"), "Type a description.");
    assert.equal(await text(page, "#e-price-error"), "Type the price as a number, for example 1.25.");
    await page.fill("#e-price", "1.2x");
    assert.equal(await text(page, "#e-price-error"), "Type the price as a number, for example 1.25.", "still not a price");
    await page.fill("#e-store", "Aldi");
    assert.equal(await text(page, "#e-price-error"), "Type the price as a number, for example 1.25.", "another box changes nothing");
    await page.fill("#e-price", "1.25");
    assert.equal(await text(page, "#e-price-error"), "", "the price is right");
    assert.equal(await text(page, "#e-name-error"), "Type a description.", "the description is still missing");
    await page.fill("#e-name", "bread");
    assert.equal(await text(page, "#e-name-error"), "Another item already has this description.", "typed, but another item's: what is wrong now");
    await page.fill("#e-name", "Test soup");
    assert.equal(await text(page, "#e-name-error"), "", "the description is right");
    await page.fill("#e-name", "bread");
    assert.equal(await text(page, "#e-name-error"), "", "no reason before “Save” for a box that showed none");
    await page.click("#edit-cancel");
    if (await page.locator("#ask[open]").count()) await page.click("#ask-yes");
    await page.fill("#admin-q", "bread");
    await page.click("#admin-table [data-act=edit]");
    await page.fill("#e-price", "");
    await page.click("#edit button[type=submit]");
    assert.equal(await text(page, "#e-price-error"), "Type the price as a number, for example 1.25.");
    await page.fill("#e-price", "1.48");
    assert.equal(await text(page, "#e-price-error"), "", "the same in “Change”");
    await page.click("#edit-cancel");
    await page.fill("#admin-q", "");
    if (await page.locator("#ask[open]").count()) await page.click("#ask-yes");
    assert.equal(await page.locator("#edit[open]").count(), 0);
  });
  await check("“Change volunteers’ sign-in”: refused without the administrator password, for a short username, a short or mismatched password, or the administrator password; each reason under its box, gone once it is typed in", async () => {
    await page.click("#signin-change");
    assert.equal(await page.locator("#vsi[open]").count(), 1);
    assert.equal(await focusId(page), "v-admin");
    await change("wrong", NEW_USER, NEW_PW);
    assert.equal(await text(page, "#vsi-error"), "The administrator password is incorrect.");
    assert.equal(await under("v-admin"), "vsi-error");
    assert.equal(await focusId(page), "v-admin");
    await page.keyboard.type("x");
    assert.equal(await text(page, "#vsi-error"), "", "typing again takes the reason away");
    await change(PASSWORD, " ab ", NEW_PW);
    assert.equal(await text(page, "#vsi-error"), "Use at least 3 characters in the username.");
    assert.equal(await under("v-user"), "vsi-error");
    await change(PASSWORD, NEW_USER, "abc");
    assert.equal(await text(page, "#vsi-error"), "Use at least 4 characters.");
    assert.equal(await under("v-new"), "vsi-error");
    assert.equal(await page.inputValue("#v-new"), "", "both new passwords are typed again");
    await change(PASSWORD, NEW_USER, NEW_PW, NEW_PW + "x");
    assert.equal(await text(page, "#vsi-error"), "The passwords do not match. Type both again.");
    await change(PASSWORD, NEW_USER, PASSWORD);
    assert.equal(await text(page, "#vsi-error"), "This is the administrator password. Choose a different password for the volunteers.");
    assert.equal(await stored(page, "sfbdi.signin.v1"), null, "nothing was kept");
    await page.click("#vsi-cancel");
    assert.equal(await page.locator("#vsi[open]").count(), 0);
  });
  await check("“Change volunteers’ sign-in” works: the new username and password open the app, the earlier ones do not, in this window, a new window and after a reload; only a hash is kept", async () => {
    await page.click("#signin-change");
    await change(PASSWORD, NEW_USER, NEW_PW);
    assert.equal(await page.locator("#vsi[open]").count(), 0);
    assert.equal(await text(page, "#admin-status"), "The volunteers’ username and password were changed. From now on, everyone signs in with the new ones in this browser, which keeps them with the price list.");
    assert.match(await text(page, "#admin-info"), / · volunteers’ sign-in changed today at \d{1,2}:\d{2}\s[AP]M$/);
    const rec = await stored(page, "sfbdi.signin.v1");
    assert.deepEqual(Object.keys(rec).sort(), ["base", "hash", "rounds", "salt", "set"]);
    const kept = await page.evaluate(() => JSON.stringify(Object.assign({}, localStorage)));
    assert.ok(!kept.includes(NEW_PW) && !kept.toLowerCase().includes("front desk"), "neither the username nor the password is kept");
    await page.click("#home-btn");
    if (await page.locator("#ask[open]").count()) await page.click("#ask-no");
    assert.equal(await visible(page, "#s-home"), true, "whoever changed it stays signed in");
    await page.click("#signout-btn");
    await typeSignIn(page, TEST_USER, TEST_PW);
    assert.equal(await text(page, "#signin-error"), "The username or password is incorrect. Try again.", "the earlier sign-in no longer opens the app");
    await typeSignIn(page, "  front   DESK ", NEW_PW);
    assert.equal(await visible(page, "#s-home"), true, "the new one does (capitals and spaces in the username do not matter)");
    await page.click("#signout-btn");
    await typeSignIn(page, NEW_USER, NEW_PW.toLowerCase());
    assert.equal(await text(page, "#signin-error"), "The username or password is incorrect. Try again.", "capitals in the password do");
    const b = person(await ctx.newPage());
    watch(b);
    await b.goto(file.href);
    assert.equal(await visible(b, "#s-signin"), true, "a new window asks");
    await typeSignIn(b, TEST_USER, TEST_PW);
    assert.equal(await visible(b, "#s-home"), false);
    await typeSignIn(b, NEW_USER, NEW_PW);
    assert.equal(await visible(b, "#s-home"), true);
    await b.close();
    await page.reload();
    await typeSignIn(page, NEW_USER, NEW_PW);
    assert.equal(await visible(page, "#s-home"), true, "after a reload");
  });
  await check("the new sign-in survives a lost copy in the browser's ordinary storage (the second copy brings it back)", async () => {
    await page.click("#signout-btn");
    await page.evaluate(() => { localStorage.removeItem("sfbdi.signin.v1"); localStorage.removeItem("sfbdi.at.sfbdi.signin.v1"); });
    await page.reload();
    await page.waitForFunction(() => localStorage.getItem("sfbdi.signin.v1") !== null);
    await typeSignIn(page, TEST_USER, TEST_PW);
    assert.equal(await visible(page, "#s-home"), false, "not the earlier one");
    await typeSignIn(page, NEW_USER, NEW_PW);
    assert.equal(await visible(page, "#s-home"), true);
  });
  await check("a new version of the file with another sign-in of its own: that one applies, not the one chosen for the earlier version", async () => {
    await page.click("#signout-btn");
    await page.evaluate(() => { window.SFBCore.SIGN_IN = window.SFBCore.makeSignIn("Next Team", "Next pass 4", "fedcba9876543210fedcba9876543210"); });
    for (const [u, p] of [[NEW_USER, NEW_PW], [TEST_USER, TEST_PW]]) {
      await page.fill("#si-user", u); await page.fill("#si-pw", p); await page.keyboard.press("Enter");
      assert.equal(await visible(page, "#s-home"), false, u);
    }
    await page.fill("#si-user", "next team"); await page.fill("#si-pw", "Next pass 4"); await page.keyboard.press("Enter");
    assert.equal(await visible(page, "#s-home"), true);
    await page.click("#signout-btn");
    await typeSignIn(page, NEW_USER, NEW_PW);                    // the stand-in again: the chosen one applies again
    assert.equal(await visible(page, "#s-home"), true);
    await page.click("#signout-btn");
  });
  await check("administrators who forgot the username or password: the administrator password opens the price list and signs in; the forgotten-password words do nothing there", async () => {
    await useTestSignIn(page);
    assert.equal(await visible(page, "#signin-admin"), true);
    await page.click("#signin-admin");
    assert.equal(await visible(page, "#s-login"), true);
    assert.equal(await text(page, "#login-title"), "Administrator");
    assert.match(await text(page, "#login-lead"), /^Type the administrator password\. The price list opens/);
    assert.equal(await visible(page, "#pw2"), false);
    assert.equal(await visible(page, "#login-forgot"), false);
    assert.equal(await focusId(page), "pw");
    await page.fill("#pw", "#reset-password"); await page.keyboard.press("Enter");
    assert.equal(await text(page, "#login-error"), "Sign in first to clear the password.");
    assert.equal(await page.locator("#ask[open]").count(), 0);
    assert.ok(await stored(page, "sfbdi.auth.v1"), "the password is kept");
    await page.fill("#pw", "wrong"); await page.keyboard.press("Enter");
    assert.equal(await text(page, "#login-error"), "That password is incorrect. Try again.");
    assert.equal(await page.evaluate(() => sessionStorage.getItem("sfbdi.signedIn")), null);
    await page.click("#home-btn");
    assert.equal(await visible(page, "#s-signin"), true, "Home leads back to the sign-in");
    for (const s of ["home", "login", "admin"]) assert.equal(await visible(page, "#s-" + s), false, s);
    await page.click("#signin-admin");
    await page.fill("#pw", PASSWORD); await page.keyboard.press("Enter");
    assert.equal(await visible(page, "#s-admin"), true);
    assert.ok(await signedRecord(page), "signed in");
    await page.click("#signin-change");
    await change(PASSWORD, "Second Desk", "Second-pass 2");
    assert.match(await text(page, "#admin-status"), /^The volunteers’ username and password were changed\./);
    await page.click("#home-btn");
    if (await page.locator("#ask[open]").count()) await page.click("#ask-no");
    assert.equal(await visible(page, "#s-home"), true, "still signed in after leaving the price list");
    await page.click("#signout-btn");
    await typeSignIn(page, "second desk", "Second-pass 2");
    assert.equal(await visible(page, "#s-home"), true);
    await page.click("#signout-btn");
  });
  await check("the administrators' way in goes when the administrator password does (cleared in another window)", async () => {
    await page.click("#signin-admin");
    assert.equal(await visible(page, "#s-login"), true);
    await page.evaluate(() => { localStorage.removeItem("sfbdi.auth.v1"); window.dispatchEvent(new Event("focus")); });
    assert.equal(await visible(page, "#s-signin"), true);
    assert.equal(await visible(page, "#signin-admin"), false);
    assert.equal(await visible(page, "#pw2"), false, "the screen that chooses a password is not shown");
  });
  await check("a sign-in that could not be saved: the line and the warning say so, it works in this window, and the earlier one applies after a reload", async () => {
    await typeSignIn(page, "Second Desk", "Second-pass 2");
    await page.click("#admin-btn");
    await page.fill("#pw", PASSWORD); await page.fill("#pw2", PASSWORD); await page.keyboard.press("Enter");     // a password again
    await page.evaluate(() => {
      const set = Storage.prototype.setItem;
      window.putBack = () => { Storage.prototype.setItem = set; };
      Storage.prototype.setItem = function (k, v) { if (k === "sfbdi.signin.v1") throw new Error("full"); return set.call(this, k, v); };
    });
    await page.click("#signin-change");
    await change(PASSWORD, "Third Desk", "Third-pass 3");
    assert.equal(await text(page, "#admin-status"), "The volunteers’ username and password were changed in this window only. This browser could not save them. After this window is closed, the earlier ones apply.");
    assert.equal(await page.getAttribute("#admin-status", "class"), "error");
    assert.equal(await text(page, "#warning"), "This browser could not save the volunteers’ new username and password. The earlier ones apply again when this window is closed.");
    await page.click("#guide-btn");
    assert.match(await text(page, "#guide-computer"), /Saving on this computer: not working for the volunteers’ new username and password\. The earlier ones apply again when this window is closed\. The price list and donations are saved\./);
    await page.click("#guide-back");
    await page.click("#home-btn");
    if (await page.locator("#ask[open]").count()) await page.click("#ask-no");
    await page.click("#signout-btn");
    await typeSignIn(page, "Third Desk", "Third-pass 3");
    assert.equal(await visible(page, "#s-home"), true, "in this window");
    await page.click("#signout-btn");
    await page.reload();
    await typeSignIn(page, "Third Desk", "Third-pass 3");
    assert.equal(await visible(page, "#s-home"), false, "not after the window is gone");
    await typeSignIn(page, "Second Desk", "Second-pass 2");
    assert.equal(await visible(page, "#s-home"), true);
  });
  await ctx.close();
}

// =====================================================================================================================
// 0c. The final pass before launch (docs/DECISIONS.md 2026-12-10, "the final pass"): the Price list's buttons, printing
// once, the starting list asked about, the backup's place, persistent storage, and the sign-in on PC screens
// =====================================================================================================================
{
  const { ctx, page } = await fresh();
  const buttons = () => page.locator("#s-admin .row.wrap button").allInnerTexts();
  await check("Price list: no “Make an Excel copy” and no “Lock and leave”; Home closes the price list, and it asks for the password again", async () => {
    await signIn(page);
    assert.deepEqual(await buttons(), ["Add an item", "Print the list", "Save a backup copy", "Load a backup copy", "Change password", "Change volunteers’ sign-in", "Instructions"]);
    assert.equal(await page.locator("#list-csv, #admin-lock").count(), 0);
    await page.click("#home-btn");
    if (await page.locator("#ask[open]").count()) await page.click("#ask-no");
    assert.equal(await visible(page, "#s-home"), true);
    await page.click("#admin-btn");
    assert.equal(await visible(page, "#s-login"), true, "locked: the password is asked for");
    assert.equal(await visible(page, "#s-admin"), false);
    await page.fill("#pw", PASSWORD);
    await page.click("#login-submit");
    assert.equal(await visible(page, "#s-admin"), true);
  });
  await check("the backup notice and the message after saving say to move the copy to Documents or OneDrive, after a batch of changes", async () => {
    await page.fill("#admin-q", "bread");
    await page.click("#admin-table [data-act=edit]");
    await page.fill("#e-price", "1.49");
    await page.click("#edit button[type=submit]");
    await page.fill("#admin-q", "");
    assert.equal(await text(page, "#admin-backup"), "The price list has changes that are not in a backup copy. When you finish your changes, save a backup copy. Then move it from the Downloads folder to Documents or OneDrive.");
    assert.ok(!/\b(e-?mail|USB)\b/i.test(await page.evaluate(() => document.body.innerText + " " + document.getElementById("s-guide").textContent)), "email and USB are not suggested on the screen or in the instructions");
    await download(page, () => page.click("#list-backup"));
    assert.equal(await text(page, "#admin-status"), "Saved a backup copy in the Downloads folder. Now move it from the Downloads folder to Documents or OneDrive. A copy in OneDrive is kept even if this computer breaks.");
    assert.equal(await visible(page, "#admin-backup"), false);
  });
  /** window.print as the browser's print window: it holds the page, and a click made meanwhile is handled after it closes. */
  const printWindow = (id) => page.evaluate((b) => {
    window.prints = 0;
    window.print = () => {
      window.prints++;
      const late = new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, clientX: 3, clientY: 3 });   // made while it is open
      document.getElementById(b).click();                    // and one handled while it is open
      setTimeout(() => document.getElementById(b).dispatchEvent(late), 0);
      window.dispatchEvent(new Event("afterprint"));
    };
  }, id);
  await check("Print the list and the instructions' print: one print window per click; a click made while it is open is not taken; the next click prints again", async () => {
    await printWindow("list-print");
    await page.click("#list-print");
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => window.prints), 1, "one print window");
    await page.click("#list-print");
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => window.prints), 2, "a click after it closed prints again");
    await page.click("#guide-btn");
    await printWindow("guide-print");
    await page.click("#guide-print");
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => window.prints), 1);
    await page.click("#guide-back");
    assert.equal(await visible(page, "#s-admin"), true);
  });
  await check("the printed list: a description with no space in it wraps, and every price stays in its own column", async () => {
    await page.click("#item-add");
    await page.fill("#e-name", "Soup/Beans/Corn/Peas/Carrots/Potatoes/Rice/Pasta/Oats");
    await page.fill("#e-price", "9.99");
    await page.click("#edit button[type=submit]");
    await page.evaluate(() => { window.print = () => {}; });   // the printout stays made, as while the print window is open
    await page.rest();
    await page.click("#list-print");
    const size = page.viewportSize();
    await page.setViewportSize({ width: 739, height: 990 });     // a Letter page less 0.4 in margins, as the print window lays it out
    await page.emulateMedia({ media: "print" });
    const out = await page.evaluate(() => Array.from(document.querySelectorAll("#print-area .prow")).filter((r) => {
      const row = r.getBoundingClientRect(), price = r.lastElementChild.getBoundingClientRect(), col = r.parentElement.getBoundingClientRect();
      return price.right > row.right + 0.5 || price.left < row.left || row.right > col.right + 0.5 || price.width === 0;
    }).map((r) => r.textContent));
    await page.emulateMedia({ media: "screen" });
    await page.setViewportSize(size);
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    assert.deepEqual(out, []);
  });
  await check("the instructions' print: “This computer” is as it is now, after another window saved a backup copy", async () => {
    await page.click("#guide-btn");
    assert.match(await text(page, "#guide-computer"), /Last backup copy: .*The list has changed since then\./);
    const b = person(await ctx.newPage());
    watch(b);
    await b.goto(file.href);
    await b.click("#admin-btn"); await b.fill("#pw", PASSWORD); await b.click("#login-submit");
    await download(b, () => b.click("#list-backup"));
    await b.close();
    await page.bringToFront();
    await page.evaluate(() => { window.printed = ""; window.print = () => { window.printed = document.getElementById("print-area").innerText; window.dispatchEvent(new Event("afterprint")); }; });
    await page.click("#guide-print");
    const printed = await page.evaluate(() => window.printed);
    assert.match(printed, /Last backup copy: [^\n]*\d{4} at [^\n]*\.\n/, "a backup copy is there");
    assert.ok(!/The list has changed since then/.test(printed), "and the list has not changed since");
    await page.click("#guide-back");
  });
  await check("“Put back the starting list” asks first: No and Esc keep the list; Yes saves a backup copy, then puts it back", async () => {
    const price = async () => { await page.fill("#admin-q", "bread"); const t = await page.locator("#admin-table tbody tr").first().innerText(); await page.fill("#admin-q", ""); return t; };
    await page.fill("#admin-q", "bread");
    await page.click("#admin-table [data-act=edit]");
    await page.fill("#e-price", "1.99");
    await page.click("#edit button[type=submit]");
    assert.match(await price(), /\$1\.99/);
    await page.click("#list-reset");
    assert.equal(await text(page, "#ask-title"), "Put back the starting list?");
    assert.match(await text(page, "#ask-text"), /Every change made since then will be removed\./);
    await page.click("#ask-no");
    assert.match(await price(), /\$1\.99/, "No keeps it");
    await page.click("#list-reset");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#ask[open]").count(), 0);
    assert.match(await price(), /\$1\.99/, "Esc keeps it");
    const d = await download(page, async () => { await page.click("#list-reset"); await yes(page); });
    assert.equal(JSON.parse(readFileSync(d.path, "utf8")).items.find((x) => x.name === "Bread").cents, 199, "the copy saved first holds the list it replaced");
    assert.match(await price(), /\$1\.48/, "the starting price is back");
  });
  await ctx.close();
}
await check("persistent storage: asked for once the administrator password is chosen, and when the price list is opened while it is not kept; once per window", async () => {
  const { ctx, page } = await fresh();
  await ctx.addInitScript(() => {
    window.persistCalls = 0;
    StorageManager.prototype.persisted = () => Promise.resolve(window.name === "kept");     // window.name: kept over a reload of this tab
    StorageManager.prototype.persist = () => { window.persistCalls++; return Promise.resolve(false); };
  });
  await page.reload();
  const calls = async () => { await page.waitForTimeout(300); return page.evaluate(() => window.persistCalls); };
  await signIn(page);                                          // the administrator password chosen
  assert.equal(await calls(), 1);
  await page.click("#home-btn");
  if (await page.locator("#ask[open]").count()) await page.click("#ask-no");
  await signIn(page);
  assert.equal(await calls(), 1, "once per window");
  await page.reload();
  await signIn(page);
  assert.equal(await calls(), 1, "opened again in a new window, while it is not kept: asked again");
  await page.evaluate(() => { window.name = "kept"; });
  await page.reload();
  await signIn(page);
  assert.equal(await calls(), 0, "already kept: not asked");
  await ctx.close();
});
{
  // Found by the check of each button (docs/DECISIONS.md 2026-12-10, "the final pass")
  const { ctx, page } = await fresh({ signedOut: true });
  const VOL = "Choose a password the volunteers do not use.";
  await check("the volunteers’ password is refused as the administrator password: when it is chosen, and by “Change password”, also after a reload and after the volunteers’ sign-in is changed", async () => {
    await volunteerSignIn(page);
    assert.equal(await visible(page, "#s-home"), true);
    await page.click("#admin-btn");
    const top = async () => (await page.locator("#login-submit").boundingBox()).y;
    const before = await top();
    await page.fill("#pw", TEST_PW); await page.fill("#pw2", TEST_PW);
    await page.click("#login-submit");
    assert.equal(await text(page, "#login-error"), VOL);
    assert.equal(await top(), before, "“Save password” does not move: the reason is one line");
    await page.fill("#pw", "reset password"); await page.fill("#pw2", "reset password");
    await page.click("#login-submit");
    assert.equal(await text(page, "#login-error"), "Those words clear a forgotten password. Choose others.");
    assert.equal(await top(), before, "nor for the forgotten-password words");
    assert.equal(await stored(page, "sfbdi.auth.v1"), null, "nothing was kept");
    await page.fill("#pw", PASSWORD);
    assert.equal(await text(page, "#login-error"), "", "typing takes the reason away");
    await page.fill("#pw2", PASSWORD);
    await page.click("#login-submit");
    assert.equal(await visible(page, "#s-admin"), true);
    const changePw = async (pw) => {
      await page.click("#pw-change");
      await page.fill("#p-old", PASSWORD); await page.fill("#p-new", pw); await page.fill("#p-new2", pw);
      await page.click("#pwd-form button[type=submit]");
    };
    assert.equal(await text(page, "#p-hint"), "Use at least 4 characters. Do not use the volunteers’ password.");
    await changePw(TEST_PW);
    assert.equal(await text(page, "#pwd-error"), VOL);
    await page.click("#pwd-cancel");
    await page.reload();                                        // still signed in, as the same username
    await useTestSignIn(page);                                  // the stand-in for the file's own sign-in, put in place again
    await signIn(page);
    await changePw(TEST_PW);
    assert.equal(await text(page, "#pwd-error"), VOL, "after a reload");
    await page.click("#pwd-cancel");
    await page.click("#signin-change");
    await page.fill("#v-admin", PASSWORD); await page.fill("#v-user", "Front Desk"); await page.fill("#v-new", "Desk-pass 1"); await page.fill("#v-new2", "Desk-pass 1");
    await page.click("#vsi-form button[type=submit]");
    assert.equal(await text(page, "#admin-status"), "The volunteers’ username and password were changed. From now on, everyone signs in with the new ones in this browser, which keeps them with the price list.");
    await changePw("Desk-pass 1");
    assert.equal(await text(page, "#pwd-error"), VOL, "the new volunteers’ password");
    await page.click("#pwd-cancel");
    await changePw("Another-pass 3");
    assert.equal(await text(page, "#admin-status"), "The password was changed.", "any other password is taken");
  });
  await check("“Change volunteers’ sign-in” signs out the app’s other windows (they ask for the new ones); the window that changed it stays signed in", async () => {
    const b = person(await ctx.newPage()); watch(b);
    await b.goto(file.href);
    await volunteerSignIn(b, "Front Desk", "Desk-pass 1");     // the pair chosen above
    assert.equal(await visible(b, "#s-home"), true);
    await page.bringToFront();
    await page.click("#signin-change");
    await page.fill("#v-admin", "Another-pass 3"); await page.fill("#v-user", "Back Room"); await page.fill("#v-new", "Room-pass 9"); await page.fill("#v-new2", "Room-pass 9");
    await page.click("#vsi-form button[type=submit]");
    assert.match(await text(page, "#admin-status"), /^The volunteers’ username and password were changed\./);
    await b.bringToFront();
    await b.waitForFunction(() => !!document.getElementById("s-signin").offsetParent);
    assert.equal(await visible(b, "#s-signin"), true, "the other window asks");
    await page.bringToFront();
    await page.waitForTimeout(300);
    assert.equal(await visible(page, "#s-admin"), true, "this one stays signed in, its price list open");
    await b.fill("#si-user", "Back Room"); await b.fill("#si-pw", "Room-pass 9"); await b.click("#signin-submit");
    assert.equal(await visible(b, "#s-home"), true);
    await b.click("#admin-btn"); await b.fill("#pw", "Another-pass 3"); await b.click("#login-submit");
    await b.click("#pw-change");
    await b.fill("#p-old", "Another-pass 3"); await b.fill("#p-new", "Room-pass 9"); await b.fill("#p-new2", "Room-pass 9");
    await b.click("#pwd-form button[type=submit]");
    assert.equal(await text(b, "#pwd-error"), VOL, "the new volunteers’ password, refused there too");
    await b.click("#pwd-cancel");
    await b.close();
  });
  await check("Load a backup copy: a description changed only in its capitals is said to be that, not a different store or other names", async () => {
    const copy = await download(page, () => page.click("#list-backup"));
    await page.fill("#admin-q", "applesauce 24");
    await page.click("#admin-table [data-act=edit]");
    await page.fill("#e-name", "Applesauce 24 Oz");
    await page.click("#edit button[type=submit]");
    await page.fill("#admin-q", "");
    await loadBackup(page, { name: copy.name, buffer: readFileSync(copy.path) });
    assert.match(await text(page, "#ask-text"), /Differences: 1 item whose description differs only in capitals\./);
    await no(page);
  });
  await ctx.close();
}
await check("the password cleared during the wait after five incorrect ones: the next person chooses one with no wait, and a reason goes when a box is typed in", async () => {
  const { ctx, page } = await fresh();
  await signIn(page);
  await page.click("#home-btn");
  if (await page.locator("#ask[open]").count()) await page.click("#ask-no");
  await page.click("#admin-btn");
  for (let i = 0; i < 5; i++) { await page.fill("#pw", "wrong " + i); await page.keyboard.press("Enter"); }
  assert.match(await text(page, "#login-error"), /Try again in \d+ seconds?\./);
  await page.fill("#pw", "#reset-password"); await page.keyboard.press("Enter");
  await yes(page);
  assert.equal(await visible(page, "#s-home"), true);
  await page.click("#admin-btn");
  assert.equal(await text(page, "#login-title"), "Choose the administrator password");
  await page.waitForTimeout(1200);
  assert.equal(await text(page, "#login-error"), "", "no countdown");
  await page.fill("#pw", "abc"); await page.fill("#pw2", "abc"); await page.keyboard.press("Enter");
  assert.equal(await text(page, "#login-error"), "Use at least 4 characters.");
  await page.keyboard.type("d");
  assert.equal(await text(page, "#login-error"), "", "typing takes the reason away");
  assert.equal(await visible(page, "#pw-hint"), true, "and the rule is back");
  await page.fill("#pw", PASSWORD); await page.fill("#pw2", PASSWORD); await page.keyboard.press("Enter");
  assert.equal(await visible(page, "#s-admin"), true);
  await ctx.close();
});
await check("the wait after five incorrect passwords belongs to that password: cleared and chosen again in another window, it ends in this one, which then announces its reasons again", async () => {
  const { ctx, page } = await fresh();
  await signIn(page);
  await page.click("#home-btn");
  if (await page.locator("#ask[open]").count()) await page.click("#ask-no");
  const b = person(await ctx.newPage()); watch(b);
  await b.goto(file.href);
  await page.bringToFront();
  await page.click("#admin-btn");
  for (let i = 0; i < 5; i++) { await page.fill("#pw", "wrong " + i); await page.keyboard.press("Enter"); }
  await page.waitForTimeout(1200);
  assert.equal(await page.getAttribute("#login-error", "aria-live"), "off", "the countdown is not read aloud every second");
  await b.bringToFront();
  await b.click("#admin-btn");
  await b.fill("#pw", "#reset-password"); await b.keyboard.press("Enter");
  await yes(b);
  await page.bringToFront();
  await page.waitForFunction(() => document.getElementById("login-title").textContent === "Choose the administrator password");
  assert.equal(await page.getAttribute("#login-error", "aria-live"), null, "the wait ended: its reasons are read aloud again");
  await page.fill("#pw", "fresh-pass 5"); await page.fill("#pw2", "fresh-pass 5"); await page.keyboard.press("Enter");
  assert.equal(await visible(page, "#s-admin"), true);
  await page.click("#home-btn");
  if (await page.locator("#ask[open]").count()) await page.click("#ask-no");
  await page.click("#admin-btn");
  for (let i = 0; i < 5; i++) { await page.fill("#pw", "wrong " + i); await page.keyboard.press("Enter"); }
  assert.match(await text(page, "#login-error"), /Try again in \d+ seconds?\./);
  await page.click("#home-btn");                               // this window waits on Home ...
  await b.bringToFront();
  await b.click("#admin-btn");                                 // ... while the other one clears the password and chooses another
  await b.fill("#pw", "#reset-password"); await b.keyboard.press("Enter");
  await yes(b);
  await b.click("#admin-btn");
  await b.fill("#pw", "third-pass 7"); await b.fill("#pw2", "third-pass 7"); await b.keyboard.press("Enter");
  assert.equal(await visible(b, "#s-admin"), true);
  await page.bringToFront();
  await page.click("#admin-btn");
  assert.equal(await text(page, "#login-error"), "", "no countdown left from the earlier password");
  await page.fill("#pw", "third-pass 7"); await page.keyboard.press("Enter");
  assert.equal(await visible(page, "#s-admin"), true, "the new password opens it at once");
  await ctx.close();
});
await check("choosing the password at 200%: after a refusal the box the keyboard is in, and the reason, are in the window", async () => {
  const { ctx, page } = await fresh({ viewport: { width: 683, height: 315 } });
  await page.click("#admin-btn");
  for (const [a, b] of [["abc", "abc"], ["pantry-1", "pantry-2"]]) {
    await page.fill("#pw", a); await page.fill("#pw2", b); await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    assert.equal(await focusId(page), "pw");
    for (const sel of ["label[for=pw]", "#pw", "#login-error"]) {
      const r = await page.locator(sel).boundingBox();
      assert.ok(r.y >= -1 && r.y + r.height <= 315 + 1, a + ": " + sel + " at " + r.y + ".." + (r.y + r.height));
    }
  }
  await ctx.close();
});
await check("an unattended price list: the first use after the 10 minutes locks it (before the check every 15 seconds has run)", async () => {
  const { ctx, page } = await fresh({ clock: true });
  await signIn(page);
  await page.clock.setSystemTime(await page.evaluate(() => Date.now()) + 30 * 60 * 1000);     // the clock moves on, no timer runs
  const box = await page.locator("#item-add").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);   // the pointer moves to the button, then clicks there
  await page.mouse.down(); await page.mouse.up();
  assert.equal(await visible(page, "#s-home"), true, "locked, not counted as use");
  assert.equal(await page.locator("#edit[open]").count(), 0, "and the click opens nothing");
  assert.equal(await text(page, "#home-note"), "The price list was locked after 10 minutes without use.");
  await ctx.close();
});
await check("Home locks the price list in every window: a second window with it open closes it and says what was not saved", async () => {
  const { ctx, page } = await fresh();
  await signIn(page);                                          // window A chooses the password
  const b = person(await ctx.newPage()); watch(b);
  await b.goto(file.href);
  await signIn(b);                                             // window B opens the price list too
  await b.fill("#admin-q", "applesauce 48");
  await b.click("#admin-table [data-act=edit]");
  await b.fill("#e-price", "0.01");                            // typed, not saved
  await page.bringToFront();
  await page.click("#home-btn");
  if (await page.locator("#ask[open]").count()) await page.click("#ask-no");
  assert.equal(await visible(page, "#s-home"), true);
  await b.bringToFront();
  await b.waitForFunction(() => !document.getElementById("s-admin").offsetParent);
  assert.equal(await visible(b, "#s-home"), true, "B is locked too");
  assert.equal(await b.locator("#edit[open]").count(), 0);
  assert.equal(await text(b, "#home-note"), "The price list was locked by “Home” in another window. The change to “Applesauce 48 oz” was not saved.");
  assert.notEqual((await stored(b, "sfbdi.list.v1")).items.find((x) => x.name === "Applesauce 48 oz").cents, 1, "nothing was saved");
  await b.click("#admin-btn");
  assert.equal(await visible(b, "#s-login"), true, "the password is asked for again");
  await b.fill("#pw", PASSWORD); await b.click("#login-submit");
  assert.equal(await visible(b, "#s-admin"), true);
  await page.bringToFront();
  await b.bringToFront();
  await b.waitForTimeout(300);
  assert.equal(await visible(b, "#s-admin"), true, "opened again after that Home, it stays open");
  await ctx.close();
});
await check("a window the browser brings back from its back/forward cache asks for the sign-in; a donation in progress is kept", async () => {
  const { ctx, page } = await fresh({ signedOut: true });
  await volunteerSignIn(page);
  await page.click("#start-btn");
  await add(page, "corn", 2);
  await Promise.all([page.waitForEvent("load"), page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })))]);
  assert.equal(await visible(page, "#s-signin"), true);
  assert.equal((await stored(page, "sfbdi.donation.v2")).lines.length, 1, "the donation is kept");
  await volunteerSignIn(page);
  assert.equal(await visible(page, "#s-home"), true);
  await ctx.close();
});
await check("“Change volunteers’ sign-in” at 100% to 300%: the box the keyboard is in, and a refusal's reason, are never under the buttons", async () => {
  const { ctx, page } = await fresh();
  await signIn(page);
  const inForm = (id) => page.evaluate((id) => {
    const dr = document.getElementById("vsi").getBoundingClientRect(), r = document.getElementById(id).getBoundingClientRect();
    const f = document.querySelector("#vsi .foot"), fr = f.getBoundingClientRect();
    const bottom = Math.min(dr.bottom, innerHeight, getComputedStyle(f).position === "sticky" ? fr.top : Infinity);
    return r.height > 0 && r.top >= Math.max(dr.top, 0) - 0.5 && r.bottom <= bottom + 4 ? true : JSON.stringify({ top: r.top, bottom: r.bottom, area: [dr.top, bottom] });
  }, id);
  for (const [w, h] of [[1366, 630], [1093, 504], [911, 420], [781, 360], [683, 315], [455, 210]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(100);
    await page.click("#signin-change");
    await page.waitForSelector("#vsi[open]");
    await page.waitForTimeout(200);
    assert.equal(await inForm("v-admin"), true, w + " x " + h + ", opened: v-admin");
    for (const id of ["v-user", "v-new", "v-new2"]) {
      await page.keyboard.press("Tab");
      if (await page.evaluate(() => document.activeElement.className === "pw-eye")) await page.keyboard.press("Tab");   // the eye of the box before
      await page.waitForTimeout(200); assert.equal(await focusId(page), id); assert.equal(await inForm(id), true, w + " x " + h + ": " + id);
    }
    await page.fill("#v-admin", "wrong"); await page.fill("#v-user", "Some Desk"); await page.fill("#v-new", "Some pass 1"); await page.fill("#v-new2", "Some pass 1");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    assert.equal(await text(page, "#vsi-error"), "The administrator password is incorrect.");
    for (const id of ["vsi-error", "v-admin"]) assert.equal(await inForm(id), true, w + " x " + h + ", refused: " + id);
    await page.click("#vsi-cancel");
  }
  await ctx.close();
});
for (const [w, h, what] of [[1366, 630, "1366 x 768"], [1280, 587, "1280 x 720"], [1536, 730, "1536 x 864 (a laptop at 125%)"], [1920, 947, "1920 x 1080"]]) {
  await check("a PC screen, " + what + ": the sign-in, Home, the Price list's buttons and “Change volunteers’ sign-in” fit, and the change works", async () => {
    const { ctx, page } = await fresh({ signedOut: true, viewport: { width: w, height: h } });
    assert.equal(await sideways(page), 0);
    for (const id of ["#si-user", "#si-pw", "#signin-submit"]) assert.equal(await inWindow(page, id), true, id);
    await volunteerSignIn(page);
    assert.equal(await visible(page, "#s-home"), true);
    await signIn(page);
    assert.equal(await sideways(page), 0);
    for (const id of ["item-add", "list-print", "list-backup", "list-restore", "pw-change", "signin-change", "guide-btn"]) assert.equal(await inWindow(page, "#" + id), true, id + " in the window without scrolling");
    await page.click("#signin-change");
    for (const id of ["#v-admin", "#v-user", "#v-new", "#v-new2", "#vsi-form button[type=submit]"]) {
      await page.locator(id).scrollIntoViewIfNeeded();
      assert.equal(await inWindow(page, id), true, id);
    }
    await page.fill("#v-admin", PASSWORD); await page.fill("#v-user", "Desk " + w); await page.fill("#v-new", "Long pass " + w); await page.fill("#v-new2", "Long pass " + w);
    await page.click("#vsi-form button[type=submit]");
    assert.match(await text(page, "#admin-status"), /^The volunteers’ username and password were changed\./);
    await page.click("#home-btn");
    if (await page.locator("#ask[open]").count()) await page.click("#ask-no");
    await page.click("#signout-btn");
    await page.fill("#si-user", TEST_USER); await page.fill("#si-pw", TEST_PW); await page.click("#signin-submit");
    assert.equal(await visible(page, "#s-home"), false, "the earlier pair is refused");
    await page.fill("#si-user", "desk " + w); await page.fill("#si-pw", "Long pass " + w); await page.click("#signin-submit");
    assert.equal(await visible(page, "#s-home"), true, "the new pair signs in");
    await ctx.close();
  });
}

// =====================================================================================================================
// 0d. The owner's review of 2026-12-14 (docs/DECISIONS.md, that date): the eye on a password box, the product list
//     only while a name is typed, and a price corrected while a donation is open
// =====================================================================================================================
{
  const { ctx, page } = await fresh({ signedOut: true });
  const eyeOf = (id) => "#" + id + " + .pw-eye";
  await check("every password box has an eye: it shows what was typed and hides it again; the keyboard stays in the box", async () => {
    const boxes = await page.evaluate(() => Array.from(document.querySelectorAll(".pw-box")).map((w) => {
      const i = w.querySelector("input"), e = w.querySelector(".pw-eye");
      return [i.id, i.type, i.spellcheck, e.getAttribute("aria-controls"), e.getAttribute("aria-label"), e.getAttribute("aria-pressed"), e.type, e.title];
    }));
    assert.deepEqual(boxes.map((b) => b[0]), ["si-pw", "pw", "pw2", "p-old", "p-new", "p-new2", "v-admin", "v-new", "v-new2"]);
    for (const b of boxes) assert.deepEqual(b.slice(1), ["password", false, b[0], "Show password", "false", "button", "Show password"], b[0]);
    assert.equal(await page.evaluate(() => document.querySelectorAll('input[type="password"]').length), 9, "no password box without its eye");
    await page.fill("#si-user", TEST_USER);
    await page.fill("#si-pw", "abc");
    await page.click(eyeOf("si-pw"));
    assert.equal(await page.getAttribute("#si-pw", "type"), "text", "shown");
    assert.equal(await page.getAttribute(eyeOf("si-pw"), "aria-pressed"), "true");
    assert.equal(await page.getAttribute(eyeOf("si-pw"), "title"), "Hide password", "the pointer resting on it is told what a click does now");
    assert.equal(await focusId(page), "si-pw", "typing goes on in the box");
    await page.keyboard.type("d");
    assert.equal(await page.inputValue("#si-pw"), "abcd", "at the end of what was typed");
    await page.click(eyeOf("si-pw"));
    assert.equal(await page.getAttribute("#si-pw", "type"), "password", "hidden again");
    assert.equal(await page.getAttribute(eyeOf("si-pw"), "aria-pressed"), "false");
    assert.equal(await page.getAttribute(eyeOf("si-pw"), "title"), "Show password");
    await page.focus("#si-pw");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.className), "pw-eye", "the eye is reached with Tab");
    await page.keyboard.press("Space");
    assert.equal(await page.getAttribute("#si-pw", "type"), "text", "and pressed with Space");
    assert.equal(await page.evaluate(() => document.activeElement.className), "pw-eye", "the keyboard stays on the eye");
    await page.keyboard.press("Enter");
    assert.equal(await page.getAttribute("#si-pw", "type"), "password");
    const r = await page.evaluate(() => { const i = document.getElementById("si-pw").getBoundingClientRect(), e = document.querySelector("#si-pw + .pw-eye").getBoundingClientRect(); return [e.left >= i.left, e.right <= i.right, e.top >= i.top, e.bottom <= i.bottom, e.width >= 36, e.height >= 36]; });
    assert.deepEqual(r, [true, true, true, true, true, true], "the eye is inside the box, and big enough to hit");
    assert.ok(readFileSync(file, "utf8").includes("input::-ms-reveal { display: none; }"), "Edge does not draw its own eye beside it");
  });
  await check("a password on show is hidden again when the form is sent, when the screen changes and when a box closes", async () => {
    await page.fill("#si-pw", "wrong pass");
    await page.click(eyeOf("si-pw"));
    await page.press("#si-pw", "Enter");
    assert.equal(await text(page, "#signin-error"), "The username or password is incorrect. Try again.");
    assert.equal(await page.getAttribute("#si-pw", "type"), "password", "a refused password is not left on show");
    await useTestSignIn(page);
    await page.fill("#si-pw", TEST_PW);
    await page.click(eyeOf("si-pw"));
    await page.press("#si-pw", "Enter");
    assert.equal(await visible(page, "#s-home"), true);
    assert.equal(await page.getAttribute("#si-pw", "type"), "password", "signed in: hidden for the next person");
    await page.click("#admin-btn");
    await page.fill("#pw", PASSWORD);
    await page.click(eyeOf("pw"));
    await page.fill("#pw2", PASSWORD);
    await page.click(eyeOf("pw2"));
    assert.deepEqual([await page.getAttribute("#pw", "type"), await page.getAttribute("#pw2", "type")], ["text", "text"], "each box has its own eye");
    await page.click("#home-btn");
    await page.click("#admin-btn");
    assert.deepEqual([await page.getAttribute("#pw", "type"), await page.getAttribute("#pw2", "type")], ["password", "password"], "another screen: hidden");
    await page.fill("#pw", PASSWORD); await page.fill("#pw2", PASSWORD); await page.click("#login-submit");
    assert.equal(await visible(page, "#s-admin"), true);
    await page.click("#pw-change");
    await page.fill("#p-new", "new pass 1");
    await page.click(eyeOf("p-new"));
    assert.equal(await page.getAttribute("#p-new", "type"), "text");
    await page.click("#pwd-cancel");
    await page.click("#pw-change");
    assert.equal(await page.getAttribute("#p-new", "type"), "password", "the box closed: hidden");
    await page.click("#pwd-cancel");
    await page.click("#signin-change");
    await page.fill("#v-new", "abcd");
    await page.click(eyeOf("v-new"));
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#vsi[open]").count(), 0);
    await page.waitForFunction(() => document.getElementById("v-new").type === "password", null, { timeout: 2000 }).catch(() => {});   // a dialog's "close" comes a moment after it closes
    assert.equal(await page.getAttribute("#v-new", "type"), "password", "closed with Esc: hidden");
    await page.click("#home-btn");
  });
  await check("the search box lists nothing until a letter is typed, and nothing again once it is emptied", async () => {
    await page.click("#start-btn");
    const listed = () => page.evaluate(() => document.querySelectorAll("#results .result").length);
    assert.equal(await listed(), 0, "an empty box: no list");
    assert.equal(await visible(page, "#results"), false);
    assert.equal(await text(page, "#q-help"), "Type the product name.");
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.evaluate(() => document.querySelectorAll("#results .active").length), 0, "↓ in an empty box highlights nothing");
    await page.keyboard.type("p");
    assert.ok((await listed()) > 0, "the first letter lists the products");
    await page.keyboard.press("Backspace");
    assert.equal(await listed(), 0, "emptied with Backspace: no list");
    await page.keyboard.type("corn");
    assert.ok((await listed()) > 0);
    await page.click("#q-clear");
    assert.equal(await listed(), 0, "“Clear”: no list");
    await add(page, "corn", 2);
    assert.equal(await page.inputValue("#q"), "");
    assert.equal(await listed(), 0, "after a product is added: no list");
    assert.equal(await text(page, "#q-help"), "Type the product name.");
  });
  await check("products are in a list of products only: no empty list, and the reasons and corrections are never in one", async () => {
    const shape = () => page.evaluate(() => ({
      lists: Array.from(document.querySelectorAll("#results [role=listbox]")).map((l) => l.querySelectorAll("[role=option]").length),
      outside: document.querySelectorAll("#results [role=option]").length - document.querySelectorAll("#results [role=listbox] [role=option]").length,
      inside: document.querySelectorAll("#results [role=listbox] :is(.results-note, .fix, .fixes)").length,
      results: document.getElementById("results").getAttribute("role"),
    }));
    await page.fill("#q", "pea");
    let s = await shape();
    assert.ok(s.lists.length >= 2 && s.lists.every((n) => n > 0), "one list for the best matches, one under “Other matching products:”");
    assert.deepEqual([s.outside, s.inside, s.results], [0, 0, null]);
    assert.equal(await page.evaluate(() => document.querySelector("#results [aria-labelledby]") && document.getElementById(document.querySelector("#results [aria-labelledby]").getAttribute("aria-labelledby")).textContent), "Other matching products:");
    await page.fill("#q", "zzzzq");
    s = await shape();
    assert.deepEqual(s.lists, [], "nothing matches: no list at all");
    assert.match(await text(page, "#results"), /“zzzzq” is not on the price list\.|No product matches/);
    await page.fill("#q", "spagetti");
    s = await shape();
    assert.ok(s.lists.length >= 1 && await page.locator("#results .fix").count() >= 1);
    assert.deepEqual([s.outside, s.inside], [0, 0], "the correction offered is not a product");
    await page.click("#q-clear");
  });
  /** Home, from the price list: a list changed since its last backup copy asks first ("No, leave without one"). */
  const home = async () => { await page.click("#home-btn"); if (await page.locator("#ask[open]").count()) await page.click("#ask-no"); };
  await check("a price corrected while a donation is open is the donation's price too, and the screen says so; a second line is never made", async () => {
    await add(page, "bread", 2);
    const before = cents("Bread");
    await home();
    await signIn(page);
    await page.fill("#admin-q", "bread");
    await page.click("#admin-table tbody tr:first-child [data-act=edit]");
    assert.equal(await page.inputValue("#e-name"), "Bread");
    await page.fill("#e-price", "2.00");
    await page.click("#edit button[type=submit]");
    await home();
    assert.match(await text(page, "#resume-info"), new RegExp(money(200 * 2 + 2 * cents("Corn - 15 oz can")).replace("$", "\\$")), "Home already shows the new total");
    await page.click("#resume-btn");
    assert.equal(await text(page, "#don-note"), "The price list was changed while this donation was open: Bread is now $2.00 each (it was " + money(before) + "). The total uses the new price.");
    assert.equal(await total(page), money(400 + 2 * cents("Corn - 15 oz can")));
    assert.equal(await visible(page, "#undo-btn"), false, "“Undo” would put the old price back: not offered");
    await add(page, "bread", 1);
    assert.deepEqual(await lines(page), ["Bread x3", "Corn - 15 oz can x2"], "the same product at its one price: one line");
    assert.equal(await total(page), money(600 + 2 * cents("Corn - 15 oz can")));
    assert.equal(await visible(page, "#don-note"), false, "said until the donation is next changed");
    assert.equal((await stored(page, "sfbdi.donation.v2")).lines.find((l) => l.name === "Bread").cents, 200, "saved so");
  });
  await check("a product deleted from the price list while a donation is open is said, and stays at its price until it is removed", async () => {
    await home();
    await signIn(page);
    await page.click("#item-add");
    await page.fill("#e-name", "Test C"); await page.fill("#e-price", "1.25"); await page.click("#edit button[type=submit]");
    await home();
    await page.click("#resume-btn");
    await add(page, "test c", 4);
    await home();
    await signIn(page);
    await page.fill("#admin-q", "test c");
    await page.click("#admin-table [data-act=delete]"); await yes(page);
    await home();
    await page.click("#resume-btn");
    assert.equal(await text(page, "#don-note"), "“Test C” is not on the price list now. It stays in this donation at its earlier price: click “Remove” on its line if it should not be counted.");
    assert.equal(await total(page), money(500 + 600 + 2 * cents("Corn - 15 oz can")));
    await page.click("#lines [data-act=remove][aria-label='Remove Test C']");
    assert.equal(await visible(page, "#don-note"), false, "removed: nothing to say");
  });
  await check("a finished donation keeps the prices its total was recorded with, also when it is opened again", async () => {
    await page.click("#finish-btn");
    const recorded = await text(page, "#finish-total");
    await home();
    await signIn(page);
    await page.fill("#admin-q", "bread");
    await page.click("#admin-table tbody tr:first-child [data-act=edit]");
    await page.fill("#e-price", "2.50");
    await page.click("#edit button[type=submit]");
    await home();
    assert.match(await text(page, "#home-last-text"), new RegExp("^Last donation: " + recorded.replace("$", "\\$")));
    await page.click("#home-last-show");
    await page.click("#finish-back");
    assert.equal(await total(page), recorded, "opened again: the recorded prices");
    assert.doesNotMatch(await text(page, "#don-note"), /price list was changed/);
    assert.equal((await stored(page, "sfbdi.donation.v2")).lines.find((l) => l.name === "Bread").cents, 200);
  });
  await ctx.close();
}

// =====================================================================================================================
// 0e. What the review of those changes found (docs/DECISIONS.md 2026-12-14)
// =====================================================================================================================
{
  const { ctx, page: a } = await fresh();
  const b = person(await ctx.newPage());
  watch(b);
  await b.goto(file.href);
  /** Home, from the price list: a list changed since its last backup copy asks first ("No, leave without one"). */
  const home = async (p) => { await p.click("#home-btn"); if (await p.locator("#ask[open]").count()) await p.click("#ask-no"); };
  const setPrice = async (p, typed, name, price) => {
    await signIn(p);
    await p.fill("#admin-q", typed);
    await p.click("#admin-table tbody tr:first-child [data-act=edit]");
    assert.equal(await p.inputValue("#e-name"), name);
    await p.fill("#e-price", price);
    await p.click("#edit button[type=submit]");
  };
  const NOTE = "The price list was changed while this donation was open: Bread is now $2.00 each (it was " + money(cents("Bread")) + "). The total uses the new price.";
  await check("“Undo” never puts a line back at a price the price list no longer has", async () => {
    await a.click("#start-btn");
    await add(a, "bread", 1);
    await add(a, "corn", 2);
    assert.deepEqual(await lines(a), ["Corn - 15 oz can x2", "Bread x1"]);
    await a.click("#lines li:first-child [data-act=remove]");
    assert.equal(await visible(a, "#undo-btn"), true);
    await home(a);
    await setPrice(a, "corn", "Corn - 15 oz can", "5.00");
    await home(a);
    await a.click("#resume-btn");
    assert.equal(await visible(a, "#undo-btn"), false, "the removed line had the old price: no Undo");
    assert.deepEqual(await lines(a), ["Bread x1"]);
    assert.equal(await total(a), money(cents("Bread")));
  });
  await check("a price that followed the list is said in every window, also one that was elsewhere then, until the donation is next changed", async () => {
    await home(a);
    await a.click("#help-btn");                                  // this window is on Help while the other corrects the price
    await setPrice(b, "bread", "Bread", "2.00");
    await home(b);                                               // the other window reprices the donation and saves it
    await b.click("#resume-btn");
    assert.equal(await text(b, "#don-note"), NOTE);
    await a.click("#help-back");
    assert.match(await text(a, "#resume-info"), new RegExp("^1 item, \\$2\\.00"));
    await a.click("#resume-btn");
    assert.equal(await text(a, "#don-note"), NOTE, "said here too");
    await add(b, "tuna", 1);                                     // the next change, in either window, ends it in both
    await a.waitForFunction(() => document.querySelectorAll("#lines li").length === 2);
    assert.equal(await visible(a, "#don-note"), false);
    assert.equal(await visible(b, "#don-note"), false);
    assert.equal((await stored(a, "sfbdi.donation.v2")).repriced, undefined);
  });
  await check("a window whose price list could not be saved does not reprice the donation: no window rewrites it over and over", async () => {
    await a.evaluate(() => { window.donWrites = 0; addEventListener("storage", (e) => { if (e.key === "sfbdi.donation.v2") window.donWrites++; }); });
    await b.evaluate(() => {
      const set = (window.realSet = Storage.prototype.setItem);
      Storage.prototype.setItem = function (k, v) { if (k === "sfbdi.list.v1") throw new DOMException("full", "QuotaExceededError"); return set.call(this, k, v); };
    });
    await home(b);
    await setPrice(b, "tuna", "Tuna 5 oz can", "3.00");
    await home(b);                                               // its list is in this window only: the saved one still says the old price
    await b.waitForTimeout(1500);
    assert.ok((await a.evaluate(() => window.donWrites)) <= 1, "written " + (await a.evaluate(() => window.donWrites)) + " times");
    assert.equal(await total(a), money(200 + cents("Tuna 5 oz can")), "the saved price list's prices");
    await b.evaluate(() => { Storage.prototype.setItem = window.realSet; });
  });
  await check("125%: a box with only spaces left in it is an empty box: the page goes back to its top", async () => {
    await a.setViewportSize({ width: 1093, height: 504 });
    await a.focus("#q");
    await a.keyboard.type(" p");
    assert.ok((await rows(a)).length > 0);
    await a.keyboard.press("Backspace");
    assert.equal(await a.inputValue("#q"), " ");
    assert.equal((await rows(a)).length, 0);
    assert.equal(await a.evaluate(() => Math.round(window.scrollY)), 0, "as for an empty box");
    await a.keyboard.press("Backspace");
    await a.setViewportSize(SIZE);
  });
  await ctx.close();
}

// =====================================================================================================================
// 0f. The sign-in screen as one card (docs/DECISIONS.md 2026-12-15): its layout in every window, the boxes of a refused
//     sign-in, "Caps Lock is on"
// =====================================================================================================================
{
  const { ctx, page } = await fresh({ signedOut: true });
  const RED = "rgb(163, 38, 29)";
  const rect = (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; }, sel);
  const at = async (sel) => { const r = await rect(sel); return [r.left, r.top, r.width, r.height].map(Math.round).join(" "); };
  const scrollsDown = () => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  const invalid = () => page.evaluate(() => ["si-user", "si-pw"].map((id) => { const b = document.getElementById(id); return [b.getAttribute("aria-invalid"), getComputedStyle(b).borderTopColor]; }));
  /** What a key tells the page about Caps Lock (the browsers under test have no keyboard whose Caps Lock is on). */
  const capsKey = (on, type = "keyup") => page.evaluate(([o, t]) => { document.activeElement.dispatchEvent(new KeyboardEvent(t, { key: "CapsLock", bubbles: true, modifierCapsLock: o })); }, [on, type]);
  const wrongPair = async () => { await page.fill("#si-user", "Somebody"); await page.fill("#si-pw", "not the password"); await page.keyboard.press("Enter"); };
  await check("the sign-in card: everything on one left edge, the button as wide and as tall as a box, the version on the name's line", async () => {
    assert.equal(await page.evaluate(() => document.body.getAttribute("data-screen")), "signin");
    const r = {};
    for (const [name, sel] of [["card", ".signin-card"], ["title", ".signin-card h1"], ["sub", "#signin-sub"], ["userName", "label[for=si-user]"], ["user", "#si-user"], ["pwName", "label[for=si-pw]"], ["pw", ".signin-card .pw-box"], ["button", "#signin-submit"], ["version", "#signin-version"]]) r[name] = await rect(sel);
    for (const name of ["title", "sub", "userName", "pwName", "pw", "button"]) assert.equal(Math.round(r[name].left), Math.round(r.user.left), name + " starts where the Username box starts");
    for (const name of ["pw", "button", "version"]) assert.equal(Math.round(r[name].right), Math.round(r.user.right), name + " ends where the Username box ends");
    assert.equal(Math.round(r.button.height), Math.round(r.user.height), "the button is as tall as a box");
    assert.equal(Math.round(r.button.top - r.pw.bottom), Math.round(r.pw.top - r.user.bottom), "and as far under the Password box as that box is under the Username box");
    assert.ok(r.version.top >= r.title.top - 1 && r.version.bottom <= r.title.bottom + 1 && r.version.left > r.title.left + 200, "the version stands at the right of the name, on its line");
    assert.equal(Math.round(r.user.left - r.card.left), Math.round(r.card.right - r.user.right), "the same room at both sides of the card");
    assert.ok(r.card.width <= 600.5 && r.card.width >= 560, "the card is about as wide as the form was: " + r.card.width);
    assert.equal(await visible(page, "#signin-admin-row"), false, "no administrator password yet: the card ends under the button");
    assert.ok(r.card.bottom - r.button.bottom >= 20 && r.card.bottom - r.button.bottom <= 40, "with room under it");
    assert.equal(await visible(page, "#signin-caps"), false, "nothing is said about Caps Lock");
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("signin-version")).color), "rgb(99, 110, 102)", "the version a shade lighter than the line under the name");
    await shot(page, "0f-signin-card");
  });
  await check("a refused sign-in frames in red the boxes it is about, and says they are invalid, until a box is changed", async () => {
    assert.deepEqual((await invalid()).map((b) => b[0]), [null, null]);
    await page.keyboard.press("Enter");                            // both empty
    assert.deepEqual(await invalid(), [["true", RED], ["true", RED]]);
    await page.keyboard.type("S");
    assert.deepEqual((await invalid()).map((b) => b[0]), [null, null], "a letter typed: no box is marked");
    assert.equal(await text(page, "#signin-error"), "");
    await page.keyboard.press("Enter");                            // the password is missing
    assert.deepEqual((await invalid()).map((b) => b[0]), [null, "true"], "only the empty box");
    assert.equal(await focusId(page), "si-pw");
    await wrongPair();
    assert.deepEqual(await invalid(), [["true", RED], ["true", RED]], "a wrong pair: either may be the wrong one");
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("si-user")).boxShadow !== "none"), true, "the frame is heavier too, not only red");
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("si-pw")).boxShadow), "none", "the box the keyboard is in: its red border inside the ring, no third line");
    await page.fill("#si-user", "Somebody else");
    assert.deepEqual((await invalid()).map((b) => b[0]), [null, null], "the username changed: both marks go with the reason");
    assert.notEqual((await invalid())[0][1], RED);
    await page.keyboard.press("Enter");
    assert.deepEqual((await invalid()).map((b) => b[0]), [null, "true"]);
    await page.reload();
    assert.deepEqual((await invalid()).map((b) => b[0]), [null, null], "the screen drawn anew: nothing is marked");
  });
  await check("“Caps Lock is on” beside the Password box's name while the keyboard is in that box; nothing moves when it comes or goes", async () => {
    await page.fill("#si-user", "Somebody");
    await capsKey(true);
    assert.equal(await visible(page, "#signin-caps"), false, "the keyboard is in the Username box (capitals do not matter there)");
    await page.focus("#si-pw");
    assert.equal(await text(page, "#signin-caps"), "Caps Lock is on", "said as soon as the keyboard is in the Password box");
    assert.equal(await page.getAttribute("#signin-caps", "role"), "status");
    const caps = await rect("#signin-caps"), name = await rect("label[for=si-pw]"), box = await rect(".signin-card .pw-box");
    assert.ok(caps.left > name.right && Math.round(caps.right) === Math.round(box.right) && Math.abs((caps.top + caps.bottom) - (name.top + name.bottom)) <= 2, "at the right of the box's name, on its line");
    assert.ok(box.top - caps.bottom >= 7, "clear of the ring round the box the keyboard is in (" + (box.top - caps.bottom) + " px above the box)");
    assert.deepEqual(await smallText(page), [], "no text under 20 px");
    const said = [await at("#si-pw"), await at("#signin-submit"), await at(".signin-card")];
    await capsKey(false);
    assert.equal(await visible(page, "#signin-caps"), false, "Caps Lock off: the line goes");
    assert.deepEqual([await at("#si-pw"), await at("#signin-submit"), await at(".signin-card")], said, "nothing moved");
    await capsKey(true, "keydown");
    assert.equal(await text(page, "#signin-caps"), "Caps Lock is on", "a key pressed tells it too");
    await page.focus("#si-user");
    assert.equal(await visible(page, "#signin-caps"), false, "the keyboard left the Password box");
    await page.focus("#si-pw");
    assert.equal(await visible(page, "#signin-caps"), true, "and came back");
    await page.keyboard.type("x");                                 // a key of this browser: its Caps Lock is off
    assert.equal(await visible(page, "#signin-caps"), false);
    await wrongPair();
    assert.equal(await text(page, "#signin-error"), "The username or password is incorrect. Try again.");
    await capsKey(true);
    assert.equal(await visible(page, "#signin-caps"), true, "beside a reason too: Caps Lock is the likeliest cause of it");
    assert.equal(await visible(page, "#signin-error"), true);
    assert.deepEqual([await at("#si-pw"), await at("#signin-submit"), await at(".signin-card")], said, "nothing moved");
    await shot(page, "0f-signin-caps-and-reason");
    await useTestSignIn(page);
    await page.fill("#si-user", TEST_USER); await page.fill("#si-pw", TEST_PW);
    await capsKey(true);
    await page.click("#signin-submit");
    assert.equal(await visible(page, "#s-home"), true);
    assert.equal(await page.evaluate(() => [document.body.getAttribute("data-screen"), getComputedStyle(document.body).display, document.getElementById("signin-caps").textContent].join("|")), "home|block|", "signed in: the line is gone, and only the sign-in screen is laid out in the whole window");
  });
  await check("every PC screen, and one zoomed to 125%: the whole card is in the window with the administrators' way in and a reason, under the green bar with room above it; the button stays put", async () => {
    if (!(await visible(page, "#s-home"))) await volunteerSignIn(page);
    await signIn(page);                                            // the administrator password is chosen: the sign-in screen offers the administrators' way in
    await page.click("#home-btn");
    await page.click("#signout-btn");
    assert.equal(await visible(page, "#signin-admin"), true);
    for (const [w, h, what] of [[1366, 630, "1366 x 768"], [1280, 587, "1280 x 720"], [1536, 730, "1536 x 864"], [1920, 947, "1920 x 1080"], [1093, 504, "1366 x 768 at 125%"]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.reload();
      const bar = await rect(".top"), card = await rect(".signin-card"), foot = await rect("#signin-admin-row"), button = await at("#signin-submit");
      assert.ok(await scrollsDown() <= 0, what + ": the page is no taller than the window");
      assert.equal(await sideways(page), 0, what);
      assert.ok(card.top - bar.bottom >= 8 && card.bottom <= h - 8, what + ": the card at " + Math.round(card.top) + " to " + Math.round(card.bottom) + " of " + h);
      assert.ok(card.top - bar.bottom <= (h - card.bottom) + 1, what + ": never more room above the card than below it");
      assert.ok(Math.abs(foot.bottom - card.bottom) <= 1.5 && Math.abs(foot.left - card.left) <= 1.5 && Math.abs(foot.right - card.right) <= 1.5, what + ": the administrators' way in is the card's foot");
      assert.equal(Math.round((await rect("#signin-admin")).left + parseFloat(await page.evaluate(() => getComputedStyle(document.getElementById("signin-admin")).paddingLeft))), Math.round((await rect("#si-user")).left), what + ": its words start at the boxes' left edge");
      await wrongPair();
      assert.equal(await visible(page, "#signin-error"), true);
      const reason = await rect("#signin-error");
      assert.ok(reason.height < 30, what + ": the reason takes one line (" + reason.height + ")");
      assert.equal(await at("#signin-submit"), button, what + ": the button did not move when the reason appeared");
      assert.ok(await scrollsDown() <= 0, what + ": still no taller than the window");
      await page.keyboard.type("x");
      assert.equal(await at("#signin-submit"), button, what + ": nor when it went");
    }
    await page.setViewportSize(SIZE);
  });
  await check("the sign-in card in narrow windows (a phone, a page zoomed to 300% and 400%): nothing sideways, the version under the button, two lines kept for a reason, “Caps Lock is on” fits", async () => {
    for (const [w, h, what, framed] of [[390, 664, "a phone", true], [455, 210, "300%", true], [342, 158, "400%", false]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.reload();
      assert.equal(await sideways(page), 0, what);
      const title = await rect(".signin-card h1"), version = await rect("#signin-version"), user = await rect("#si-user");
      assert.ok(title.height < 80, what + ": the name is not broken inside a word (" + title.height + ")");
      assert.ok(version.top >= (await rect("#signin-submit")).bottom, what + ": the version stands under the button");
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".signin-card")).borderTopWidth) !== "0px", framed, what + (framed ? ": the card keeps its frame" : ": no frame, the boxes take the window's width"));
      assert.ok(user.width >= 280, what + ": the boxes are " + Math.round(user.width) + " px wide");
      const gap = async () => Math.round((await rect("#signin-submit")).top - (await rect(".signin-card .pw-box")).bottom);
      const before = await gap();
      await wrongPair();
      assert.ok((await rect("#signin-error")).height <= 55, what + ": the reason takes two lines at most");
      assert.equal(await gap(), before, what + ": the button did not move under the box when the reason appeared");
      const name = await at("label[for=si-pw]"), box = (await rect("#si-pw")).top - (await rect("label[for=si-pw]")).top;
      await capsKey(true);
      assert.equal(await visible(page, "#signin-caps"), true, what);
      assert.equal(await sideways(page), 0, what + ": “Caps Lock is on” does not stick out sideways");
      assert.equal(await at("label[for=si-pw]"), name, what + ": it stands beside the box's name");
      assert.equal((await rect("#si-pw")).top - (await rect("label[for=si-pw]")).top, box, what + ": the box did not move under its name");
      assert.deepEqual(await smallText(page), [], what + ": no text under 20 px");
    }
    await page.setViewportSize(SIZE);
    await page.reload();
  });
  await check("Windows high contrast: the sign-in card, the red boxes' reason and “Caps Lock is on” do not depend on colours", async () => {
    await page.emulateMedia({ forcedColors: "active" });
    if (await page.evaluate(() => matchMedia("(forced-colors: active)").matches)) {
      await wrongPair();
      await capsKey(true);
      const frames = await page.evaluate(() => [".signin-card", "#signin-caps", "#signin-admin-row"].map((s) => { const c = getComputedStyle(document.querySelector(s)); return c.borderTopStyle + " " + c.borderTopWidth; }));
      assert.deepEqual(frames, ["solid 1px", "solid 1px", "solid 1px"], "the card, the Caps Lock line and the card's foot keep their frames");
      assert.deepEqual(await page.evaluate(() => ["si-user", "si-pw"].map((id) => getComputedStyle(document.getElementById(id)).borderTopStyle)), ["dashed", "dashed"], "the boxes a refusal is about have a broken frame (there is no red)");
      assert.equal(await text(page, "#signin-error"), "The username or password is incorrect. Try again.", "the refusal is said in words");
      await page.fill("#si-user", "Somebody else");
      assert.deepEqual(await page.evaluate(() => ["si-user", "si-pw"].map((id) => getComputedStyle(document.getElementById(id)).borderTopStyle)), ["solid", "solid"], "until a box is changed");
    }
    await page.emulateMedia({ forcedColors: "none" });
  });
  await ctx.close();
}

// =====================================================================================================================
// 1. The specification, start to finish
// =====================================================================================================================
{
  const { ctx, page } = await fresh();
  await check("opens from a file: no error, no network, 120 items, a version, and the set-up notice", async () => {
    assert.equal(await page.locator("#no-start").count(), 0);
    assert.equal(await visible(page, "#warning"), false);
    assert.match(await text(page, "#home-list-info"), /^Price list: 120 items · last changed November 1, 2026$/);
    assert.match(await text(page, "#home-version"), /^Version \d+\.\d+$/);
    assert.match(await text(page, "#setup-notice"), /Setup is not finished on this computer.*starting list dated November 1, 2026/);
    assert.equal(await focusId(page), "", "nothing has the focus: a stray Enter does nothing");
    await shot(page, "01-home");
  });
  await check("spec: 'cer' and 'CEREAL' list the two cereals; capitals do not matter", async () => {
    await page.click("#start-btn");
    await page.keyboard.type("cer");                           // the search box already has the cursor
    assert.deepEqual(await rows(page), ["Cereal - family -18-24oz", "Cereal - small 8-12oz"]);
    await page.fill("#q", "CEREAL");
    assert.deepEqual(await rows(page), ["Cereal - family -18-24oz", "Cereal - small 8-12oz"]);
    assert.equal(await page.locator("#results .results-note").count(), 0, "nothing but the two rows");
  });
  await check("spec: 'C' lists every item that begins with C", async () => {
    await page.fill("#q", "C");
    const c = await rows(page);
    assert.equal(c.length, 16);                                // the 13 of the specification's example + Cleanser, Clothes Detergent, Conditioner of the sheet
    assert.deepEqual(c.slice(0, 3), ["Carrots 1 lb", "Cereal - family -18-24oz", "Cereal - small 8-12oz"]);
    assert.equal(c.at(-1), "Corn - 29 oz can");
    assert.ok(c.every((n) => /^c/i.test(n)));
    await shot(page, "02-typed-c");
  });
  await check("spec: a wrong letter can be taken back", async () => {
    await page.fill("#q", "cx");
    assert.match(await text(page, "#results"), /No product matches “cx”\. Check the spelling\. Type what the product is \(“green beans”\), not its brand\./);
    await page.keyboard.press("Backspace");
    assert.equal((await rows(page)).length, 16);
    await page.keyboard.press("Escape");                       // and the whole entry
    assert.equal(await page.inputValue("#q"), "");
  });
  await check("spec: choose the product, enter the quantity, Add, running total", async () => {
    await page.fill("#q", "corn");
    assert.deepEqual(await rows(page), ["Corn - 15 oz can", "Corn - 29 oz can"]);
    assert.equal(await activeRow(page), null, "two sizes: the volunteer chooses, the app marks neither");
    await page.click("#results .result >> nth=0");             // "choose the product"
    assert.equal(await text(page, "#pick-name"), "Corn - 15 oz can");
    assert.equal(await text(page, "#pick-price"), money(cents("Corn - 15 oz can")) + " each");
    assert.equal(await page.inputValue("#qty"), "", "the quantity box starts empty");
    assert.equal(await visible(page, "#cancel-btn"), false, "nothing added yet: no Erase all entries");
    await page.click("#pick-back");                            // the wrong one: back to the list, the entry kept
    assert.equal(await page.inputValue("#q"), "corn");
    await page.keyboard.press("ArrowDown");                    // the same by keyboard: down to the row, Enter
    await page.keyboard.press("ArrowDown");
    assert.equal(await activeRow(page), "Corn - 29 oz can");
    await page.keyboard.press("Enter");
    assert.equal(await text(page, "#pick-name"), "Corn - 29 oz can");
    await page.keyboard.type("3");
    await page.click("#add-btn");
    assert.deepEqual(await lines(page), ["Corn - 29 oz can x3"]);
    assert.equal(await visible(page, "#cancel-btn"), true, "something to erase: the button is there");
    assert.equal(await total(page), money(3 * cents("Corn - 29 oz can")));
    assert.equal(await text(page, "#added"), "Added 3 × Corn - 29 oz can (" + money(3 * cents("Corn - 29 oz can")) + ").");
    assert.equal(await focusId(page), "q", "ready for the next product");
    assert.equal(await page.inputValue("#q"), "");
  });
  await check("spec: a quantity over 25 is asked about; No is the default; a letter typed ahead never answers", async () => {
    await choose(page, "cereal");
    await page.keyboard.type("25");
    await page.keyboard.press("Enter");
    assert.equal(await visible(page, "#ask"), false, "25 is not asked about");
    assert.deepEqual((await lines(page))[0], "Cereal - family -18-24oz x25");
    await choose(page, "tuna");
    await page.keyboard.type("26");
    await page.keyboard.press("Enter");
    assert.equal(await text(page, "#ask-title"), "Is 26 correct?");
    assert.equal(await focusId(page), "ask-no");
    await page.keyboard.press("Enter");                        // Enter again: the default answer is No
    assert.equal(await visible(page, "#ask"), false);
    assert.equal((await lines(page)).length, 2, "nothing was added");
    assert.equal(await focusId(page), "qty");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(600);
    await page.keyboard.type("yogurtmayon");                   // the next product typed without looking: its letters answer nothing
    assert.equal(await visible(page, "#ask"), true, "the question is still waiting");
    assert.equal((await lines(page)).length, 2);
    assert.deepEqual([await page.inputValue("#q"), await page.inputValue("#qty")], ["tuna", "26"], "and nothing typed went anywhere");
    await page.keyboard.press("Tab");                          // Yes is a click, or Tab and Enter
    assert.equal(await focusId(page), "ask-yes");
    await page.keyboard.press("Enter");
    assert.equal((await lines(page))[0], "Tuna 5 oz can x26");
    await shot(page, "03-donation");
  });
  const sum = 3 * cents("Corn - 29 oz can") + 25 * cents("Cereal - family -18-24oz") + 26 * cents("Tuna 5 oz can");
  await check("spec: Finish shows the total to record; Start Donation begins the next one, empty, with no question", async () => {
    assert.equal(await total(page), money(sum));
    assert.equal(await text(page, "#running-count"), "54 items");
    await page.click("#finish-btn");
    assert.equal(await text(page, "#finish-total"), money(sum));
    assert.equal(await text(page, "#finish-count"), "54 items");
    assert.equal(await text(page, "#finish-record"), "Record this total in the donation log.");
    assert.match(await text(page, "#finish-list"), /^Finished today at .* · price list dated November 1, 2026$/);
    assert.equal(await inWindow(page, "#again-btn"), true, "Start Donation is in view without scrolling");
    await shot(page, "04-finish");
    await page.click("#again-btn");
    assert.equal(await visible(page, "#ask"), false);
    assert.deepEqual(await lines(page), []);
    assert.equal(await total(page), "$0.00");
    assert.equal(await text(page, "#added"), "");
    assert.match(await text(page, "#don-last-text"), new RegExp("^Last donation: \\" + money(sum) + ", finished today at"));
  });
  await check("the finished donation can be shown again: it can be changed until the next donation has a product, and is only shown after that", async () => {
    await page.click("#don-last-show");                        // a new donation with nothing in it is closed: the last one can still be changed
    assert.equal(await text(page, "#finish-title"), "Last donation");
    assert.equal(await text(page, "#finish-total"), money(sum));
    assert.equal(await text(page, "#finish-back"), "← Change this donation");
    assert.equal(await visible(page, "#again-btn"), true);
    assert.equal((await stored(page, "sfbdi.donation.v2")).lines.length, 3, "it is the current donation again");
    await page.click("#again-btn");
    assert.deepEqual(await lines(page), [], "the next donation, empty");
    await add(page, "wipes", 1);
    assert.deepEqual(await lines(page), ["Wipes x1"], "what is added now is in the new donation, never in the one whose total was recorded");
    assert.equal(await total(page), money(cents("Wipes")));
    await page.click("#lines li:first-child [data-act=remove]");
    await page.click("#home-btn");                             // nothing in it: Home leaves it, and now the last one can be opened again
    await page.click("#home-last-show");
    const EARLIER = "This donation was finished earlier. Record its total only if it is not in the donation log yet.";
    assert.equal(await text(page, "#finish-title"), "Last donation", "shown again: not a total that was just made");
    assert.equal(await text(page, "#finish-record"), EARLIER);
    assert.equal(await text(page, "#finish-total"), money(sum));
    assert.equal(await text(page, "#finish-back"), "← Change this donation");
    await page.click("#finish-back");
    assert.equal((await lines(page)).length, 3);
    assert.match(await text(page, "#don-note"), new RegExp("^This donation was finished today at .*\\. Its total was \\" + money(sum) + "\\. If you change it, click “Finish” again for the new total\\.$"));
    assert.equal(await visible(page, "#don-last"), false, "it is the last donation: it is not offered beside itself");
    await page.click("#finish-btn");                           // nothing was changed: it is still the donation that was finished
    assert.equal(await text(page, "#finish-title"), "Last donation");
    assert.equal(await text(page, "#finish-record"), EARLIER, "finished again with nothing changed: nothing new to record");
    await page.click("#again-btn");
    await add(page, "bread", 1);
    await page.click("#don-last-show");                        // now one is under way: the last one is shown, not changed
    assert.equal(await text(page, "#finish-title"), "Last donation");
    assert.equal(await text(page, "#finish-record"), "This donation was finished earlier. Record its total only if it is not in the donation log yet.");
    assert.equal(await visible(page, "#finish-only") && (await text(page, "#finish-only")), "A newer donation is in progress, so this one can be corrected only in the donation log.");
    assert.equal(await visible(page, "#again-btn"), false);
    assert.equal(await text(page, "#finish-back"), "← Back to the donation in progress");
    await page.click("#finish-back");
    assert.deepEqual(await lines(page), ["Bread x1"]);
  });
  await check("a donation under way survives closing the window", async () => {
    await page.reload();
    assert.equal(await visible(page, "#resume-btn"), true);
    assert.match(await text(page, "#resume-info"), /^1 item, \$1\.48, last changed today at /);
    assert.match(await text(page, "#home-last-text"), /^Last donation: /);
    await shot(page, "05-home-in-progress");
    await page.click("#start-btn");                            // starting over is asked about, and No keeps it
    assert.equal(await text(page, "#ask-title"), "Start a new donation?");
    await page.keyboard.press("Enter");
    assert.equal(await visible(page, "#s-home"), true);
    await page.click("#resume-btn");
    assert.deepEqual(await lines(page), ["Bread x1"]);
  });
  await ctx.close();
}

// =====================================================================================================================
// 2. Autocorrect and smart fill
// =====================================================================================================================
{
  const { ctx, page } = await fresh();
  await page.click("#start-btn");
  await check("a misspelling is corrected: 'ceral' offers 'cereal'; Enter puts it in the box and chooses nothing", async () => {
    await page.fill("#q", "ceral");
    assert.deepEqual(await page.locator("#results .results-note").allInnerTexts(), ["No product matches “ceral”. Did you mean:", "Products for “cereal”:"]);
    assert.deepEqual(await page.locator("#results .fix-text").allInnerTexts(), ["cereal"]);
    assert.deepEqual(await rows(page), ["Cereal - family -18-24oz", "Cereal - small 8-12oz"]);
    assert.equal(await activeRow(page), null, "a guess is never the row Enter chooses");
    await shot(page, "06-did-you-mean");
    await page.keyboard.press("Enter");
    assert.equal(await page.inputValue("#q"), "cereal");
    assert.equal(await visible(page, "#pick"), false);
    assert.equal(await activeRow(page), null, "two cereals: the volunteer still chooses");
    await page.keyboard.press("Enter");
    assert.equal(await visible(page, "#pick"), false, "Enter again chooses nothing");
    await page.click("#results .result >> nth=1");
    assert.equal(await text(page, "#pick-name"), "Cereal - small 8-12oz");
    await page.click("#pick-back");
  });
  await check("after a correction is accepted nothing is marked, even one product alone, until the volunteer points or types", async () => {
    await page.fill("#q", "yougurt");
    assert.deepEqual(await page.locator("#results .fix-text").allInnerTexts(), ["yogurt"]);
    await page.keyboard.press("Enter");
    assert.equal(await page.inputValue("#q"), "yogurt");
    assert.deepEqual(await rows(page), ["Yogurt 32 oz"]);
    assert.equal(await activeRow(page), null);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    assert.equal(await visible(page, "#pick"), false, "three Enters in a row never reach a product");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    assert.equal(await text(page, "#pick-name"), "Yogurt 32 oz");
    await page.click("#pick-back");
    await page.fill("#q", "yogurt");                           // typed by the volunteer: the one product is marked
    assert.equal(await activeRow(page), "Yogurt 32 oz");
  });
  await check("two possible corrections are offered to click: 'soop' is soup or soap, and Enter does nothing", async () => {
    await page.fill("#q", "soop");
    assert.deepEqual(await page.locator("#results .fix-text").allInnerTexts(), ["soup", "soap"]);
    assert.equal(await inWindow(page, "#results .fixes .fix:nth-child(1)"), true);
    assert.equal(await inWindow(page, "#results .fixes .fix:nth-child(2)"), true, "both corrections are in view at the top, before any product");
    assert.equal(await page.evaluate(() => document.querySelector("#results .fixes").compareDocumentPosition(document.querySelector("#results .result")) & 4), 4);
    await page.keyboard.press("Enter");
    assert.equal(await page.inputValue("#q"), "soop");
    assert.equal(await visible(page, "#pick"), false);
    await page.click("#results .fix >> nth=1");
    assert.equal(await page.inputValue("#q"), "soap");
    assert.ok((await rows(page)).length > 0);
  });
  await check("more misspellings: letters swapped, dropped, doubled, and a wrong word among right ones", async () => {
    for (const [typed, want] of [["tuan", "tuna"], ["spagetti", "spaghetti"], ["peanutt butter", "peanut butter"], ["grean beans", "green beans"], ["toothpaset", "toothpaste"], ["shanpoo", "shampoo"], ["yougurt", "yogurt"], ["deoderant", "deodorant"]]) {
      await page.fill("#q", typed);
      const fixes = await page.locator("#results .fix-text").allInnerTexts();
      assert.ok(fixes.includes(want), "“" + typed + "” offers “" + want + "” (got " + JSON.stringify(fixes) + ", rows " + JSON.stringify((await rows(page)).slice(0, 3)) + ")");
    }
  });
  await check("other names and brands find the item: jif, tissues, tp, jelly, spaghetti sauce, mac and cheese, ketchup, tide", async () => {
    for (const [typed, want] of [["jif", /^Peanut Butter/], ["tissues", /^Kleenex$/], ["tp", /^Toilet Paper/], ["jelly", /^Jam/], ["spaghetti sauce", /^Pasta sauce/], ["mac and cheese", /^Macaroni and Cheese/], ["ketchup", /^Condiment$/], ["tide", /^Clothes Detergent$/], ["great value green beans", /^Green Beans/]]) {
      await page.fill("#q", typed);
      const got = await rows(page);
      assert.ok(got.length && want.test(got[0]), "“" + typed + "” finds " + want + " (got " + JSON.stringify(got.slice(0, 3)) + ")");
      assert.equal(await activeRow(page), null, "found by another name: shown, and the volunteer chooses");
    }
  });
  await check("Enter alone chooses only when exactly one product begins with what was typed", async () => {
    for (const typed of ["yogurt", "wipes", "bagel", "carrots"]) {
      await page.fill("#q", typed);
      assert.equal((await rows(page)).length, 1, typed);
      assert.equal(await activeRow(page), (await rows(page))[0], typed);
      assert.equal(await text(page, "#q-help"), "Press Enter or click to choose this product.");
    }
    for (const typed of ["peanut butter", "bread", "milk", "butter", "tissues", "c", "green beans"]) {   // several rows, or one found by another name
      await page.fill("#q", typed);
      assert.equal(await activeRow(page), null, typed);
      await page.keyboard.press("Enter");
      await page.keyboard.press("Enter");
      assert.equal(await visible(page, "#pick"), false, typed + ": Enter, Enter chooses nothing (never the first and largest size)");
      assert.equal(await page.locator("#q-help.nudge").count(), 1, "and the line that says how to choose stands out");
      assert.equal(await text(page, "#q-help"), "Click the product, or press ↓ to highlight it, then Enter.");
    }
    assert.deepEqual(await lines(page), []);
    assert.equal(await total(page), "$0.00");
  });
  await check("a brand or a describing word no product has: the products for the rest are offered, and the screen says for which words", async () => {
    for (const [typed, note, first] of [["creamy peanut butter", "No product matches all the words in “creamy peanut butter”. Products for “peanut butter”:", "Peanut Butter - large - 50-65 oz"],
      ["del monte green beans", "No product matches all the words in “del monte green beans”. Products for “green beans”:", "Green Beans - 15 oz can"],
      ["chocolate milk", "No product matches all the words in “chocolate milk”. Products for “milk”:", "Milk 1/2 gallon"],
      ["dial soap", "No product matches all the words in “dial soap”. Products for “soap”:", "Bar of Soap"],
      ["gain detergent", "No product matches all the words in “gain detergent”. Products for “detergent”:", "Clothes Detergent"]]) {
      await page.fill("#q", typed);
      assert.equal(await text(page, "#results .results-note >> nth=0"), note);
      assert.equal((await rows(page))[0], first);
      assert.equal(await activeRow(page), null);
      await page.keyboard.press("Enter");
      assert.equal(await visible(page, "#pick"), false, typed);
    }
    await shot(page, "07-some-of-the-words");
  });
  await check("word order, plurals and sizes: 'beans green', 'peach', '15 oz corn'", async () => {
    await page.fill("#q", "beans green");
    assert.match((await rows(page))[0], /^Green Beans/);
    await page.fill("#q", "peach");
    assert.match((await rows(page))[0], /^Fruit 15 oz can$/);
    await page.fill("#q", "15 oz corn");
    assert.equal((await rows(page))[0], "Corn - 15 oz can");
  });
  await check("a product that is not on the list: says so, says what to do, and Enter chooses nothing", async () => {
    for (const typed of ["zzzz", "oil", "dog food", "flour", "beer", "kraft", "rice cakes"]) {
      await page.fill("#q", typed);
      assert.match(await text(page, "#results"), /No product matches “[^”]+”\. Check the spelling\. Type what the product is \(“green beans”\), not its brand\.|(is|are) not on the price list\./, typed);
      assert.match(await text(page, "#results"), /If the product is not on the price list, ask an administrator what to do\./, typed);
      assert.deepEqual(await rows(page), [], typed + ": no product is shown, so none can be taken by mistake");
      for (let i = 0; i < 3; i++) await page.keyboard.press("Enter");
      assert.equal(await visible(page, "#pick"), false, typed);
    }
    await page.fill("#q", "flour");
    assert.equal(await text(page, "#results .results-note >> nth=0"), "“flour” is not on the price list.");
    for (const typed of ["cream cheese", "sweet potatoes", "canned tomatoes"]) {      // never word by word: cheese and potatoes are on the list
      await page.fill("#q", typed);
      assert.equal(await text(page, "#results .results-note >> nth=0"), typed === "canned tomatoes" ? "“tomatoes” is not on the price list." : "“" + typed + "” is not on the price list.");
      assert.deepEqual(await rows(page), [], typed);
    }
    assert.deepEqual(await lines(page), []);
    assert.equal(await total(page), "$0.00", "“flour” and three Enters leave the total at $0.00");
  });
  await check("a number typed in the product box is taken for a quantity: no row is chosen", async () => {
    for (const typed of ["12", "3"]) {
      await page.fill("#q", typed);
      assert.match(await text(page, "#results .results-note >> nth=0"), /^That looks like a quantity\. Choose the product first, then type the quantity\.$/);
      assert.equal(await activeRow(page), null);
      await page.keyboard.press("Enter");
      assert.equal(await visible(page, "#pick"), false);
    }
    await page.fill("#q", "12 cans of tuna");                  // a number typed before the product is how many, not its size
    assert.equal(await text(page, "#results .results-note >> nth=0"), "“12” was not used to find the product. Choose the product first, then type the quantity.");
    assert.deepEqual(await rows(page), ["Tuna 5 oz can", "Tuna 12 oz can"], "both sizes, not only the 12 oz can");
    await page.keyboard.press("Enter");
    assert.equal(await visible(page, "#pick"), false);
    await page.fill("#q", "12 oz tuna");                       // with its unit it is a size
    assert.deepEqual(await rows(page), ["Tuna 12 oz can"]);
  });
  await check("the browser's own spelling and fill-in helpers are off in the product box", async () => {
    const a = await page.evaluate(() => { const q = document.getElementById("q"); return [q.getAttribute("spellcheck"), q.getAttribute("autocomplete"), q.getAttribute("list")]; });
    assert.deepEqual(a, ["false", "off", null]);
  });
  await ctx.close();
}

// =====================================================================================================================
// 3. Slips of the hand (each one was reproduced on the first version)
// =====================================================================================================================
{
  const { ctx, page } = await fresh();
  await page.click("#start-btn");
  await check("an empty product box: nothing is listed or marked, and Enter and the arrow keys do nothing", async () => {
    assert.equal((await rows(page)).length, 0, "the products are listed once something is typed (docs/DECISIONS.md 2026-12-14)");
    assert.equal(await activeRow(page), null);
    await page.keyboard.press("Enter");
    assert.equal(await visible(page, "#pick"), false);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowUp");
    assert.equal(await activeRow(page), null);
    await page.keyboard.press("Enter");
    assert.equal(await visible(page, "#pick"), false);
    await page.keyboard.type("y");
    await page.keyboard.press("ArrowDown");                    // the arrow keys reach the list
    assert.equal(await activeRow(page), (await rows(page))[0]);
    await page.keyboard.press("Backspace");
    assert.equal(await activeRow(page), null);
    assert.equal((await rows(page)).length, 0);
  });
  await check("Enter held down chooses the item once: no error appears and nothing is added", async () => {
    await page.fill("#q", "wipes");
    await page.keyboard.down("Enter");
    for (let i = 0; i < 5; i++) await page.keyboard.down("Enter");      // the keyboard repeating
    await page.keyboard.up("Enter");
    assert.equal(await text(page, "#pick-name"), "Wipes");
    assert.equal(await page.locator("#qty-error").innerText(), "");
    assert.deepEqual(await lines(page), []);
    await page.click("#pick-back");
  });
  await check("a double-click on a product chooses it once and touches nothing else", async () => {
    await page.fill("#q", "c");
    await page.dblclick("#results .result >> nth=3");
    assert.equal(await visible(page, "#pick"), true);
    assert.equal(await page.locator("#qty-error").innerText(), "");
    assert.deepEqual(await lines(page), []);
    assert.equal(await focusId(page), "qty");
  });
  await check("the quantity box is empty: typing 2 gives 2; what is typed stays as typed, and only a whole number is added", async () => {
    await page.click("#qty");
    await page.keyboard.type("2");
    assert.equal(await page.inputValue("#qty"), "2");
    await page.keyboard.type("x");
    assert.equal(await page.inputValue("#qty"), "2x", "never rewritten into another number");
    assert.equal(await text(page, "#qty-error"), "Type a whole number from 1 to 9,999.");
    await page.keyboard.press("Enter");
    assert.deepEqual(await lines(page), []);
    const WHOLE = "Type a whole number from 1 to 9,999.";
    for (const [typed, said] of [["2.5", WHOLE], ["-3", WHOLE], ["3 4", WHOLE], ["12345", "The limit is 9,999 of one product in a donation. Type a smaller quantity."]]) {
      await page.fill("#qty", typed);
      assert.equal(await page.inputValue("#qty"), typed);
      assert.equal(await text(page, "#qty-error"), said, typed + ": said while it is typed");
      await page.keyboard.press("Enter");
      assert.equal(await text(page, "#qty-error"), said, typed + ": and when Add is pressed");
      assert.equal(await visible(page, "#ask"), false, typed);
      assert.equal(await visible(page, "#pick"), true, typed);
      assert.deepEqual(await lines(page), [], typed + " adds nothing: 2.5 is never 25, -3 is never 3");
    }
    await page.fill("#qty", "");
    await page.click("#add-btn");
    assert.equal(await text(page, "#qty-error"), "Type the quantity, for example 3.");
    await page.fill("#qty", "0");
    await page.keyboard.press("Enter");
    assert.equal(await text(page, "#qty-error"), "Type a whole number from 1 to 9,999.");
    assert.deepEqual(await lines(page), []);
  });
  await check("a double-click on Add adds once and does not choose the row that lands under the pointer", async () => {
    await page.fill("#qty", "2");
    await page.dblclick("#add-btn");
    assert.equal((await lines(page)).length, 1);
    assert.match((await lines(page))[0], / x2$/);
    assert.equal(await visible(page, "#pick"), false);
  });
  await check("a double-click on Remove removes one line, not two", async () => {
    await add(page, "bread", 1);
    await add(page, "milk", 1);
    const before = await lines(page);
    assert.equal(before.length, 3);
    await page.dblclick("#lines li:first-child [data-act=remove]");
    assert.deepEqual(await lines(page), before.slice(1));
  });
  await check("a slow or unsteady double-click is two clicks in one place: the second one is not acted on", async () => {
    await add(page, "corn", 1);
    const before = await lines(page);
    assert.equal(before.length, 3);
    const box = await page.locator("#lines li:first-child [data-act=remove]").boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.rest();
    await page.mouse.click(x, y);
    await page.waitForTimeout(350);                             // too slow, or too shaky, for the browser to call it a double-click
    await page.mouse.click(x + 3, y + 2);                       // the next line's Remove is under the pointer by now
    assert.deepEqual(await lines(page), before.slice(1), "one line was removed, not two");
    assert.equal(await text(page, "#added"), "Removed 1 × Corn - 15 oz can.");
    await page.rest();
    await page.mouse.click(x, y);                               // a click meant as a new one, a moment later, counts
    assert.deepEqual(await lines(page), before.slice(2));
    await page.click("#undo-btn");
    assert.deepEqual(await lines(page), before.slice(1));
  });
  await check("plus and minus: quick clicks all count, minus stops at 1, and they never ask", async () => {
    const plus = page.locator("#lines li:first-child [data-act=plus]");
    await plus.dblclick();
    await plus.click({ clickCount: 3 });
    assert.match((await lines(page))[0], / x6$/);
    for (let i = 0; i < 30; i++) await plus.click();
    assert.match((await lines(page))[0], / x36$/);
    assert.equal(await visible(page, "#ask"), false);
    assert.equal(await focusId(page), "q", "after a click the next key belongs to the product box");
    await page.fill("#q", "");
    const minus = page.locator("#lines li:last-child [data-act=minus]");
    for (let i = 0; i < 3 && (await minus.isEnabled()); i++) await minus.click();
    assert.equal(await minus.isDisabled(), true);
    assert.match((await lines(page)).at(-1), / x1$/);
    await plus.focus();                                         // with the keyboard the button keeps the focus
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    assert.match((await lines(page))[0], / x38$/);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("data-act")), "plus");
  });
  await check("a double-click on a question's button, or on the button that continues the donation, changes no line", async () => {
    const before = await lines(page), was = await total(page), message = await text(page, "#added");
    assert.ok(before.length >= 2);
    await page.click("#cancel-btn");                            // the question opens over the lines and their + and − buttons
    await page.dblclick("#ask-no");
    assert.deepEqual(await lines(page), before);
    await choose(page, "wipes");
    await page.keyboard.type("30");
    await page.keyboard.press("Enter");
    assert.equal(await text(page, "#ask-title"), "Is 30 correct?");
    await page.dblclick("#ask-no");
    assert.deepEqual(await lines(page), before);
    await page.click("#pick-back");
    for (const part of [0.5, 0.54, 0.6, 0.66]) {                // the − and + of a line come up under this button
      await page.click("#home-btn");
      const b = await page.locator("#resume-btn").boundingBox();
      await page.dblclick("#resume-btn", { position: { x: b.width * part, y: b.height * 0.6 } });
      assert.equal(await visible(page, "#s-donation"), true);
      assert.deepEqual(await lines(page), before, "double-click at " + part + " of the button");
    }
    await page.click("#home-btn");
    const b = await page.locator("#resume-btn").boundingBox();
    await page.rest();
    await page.mouse.click(b.x + b.width * 0.54, b.y + b.height * 0.6);
    await page.waitForTimeout(120);
    await page.mouse.click(b.x + b.width * 0.54 + 3, b.y + b.height * 0.6);        // an unsteady hand: two single clicks
    assert.deepEqual(await lines(page), before);
    assert.equal(await total(page), was);
    assert.equal(await text(page, "#added"), message, "no line was touched: the message is the one from before");
  });
  await check("typing with the pointer parked elsewhere goes to the box that is waiting", async () => {
    await page.fill("#q", "corn");
    await page.click(".tally h2");                              // a click beside the controls: the keys the screen asks for still work
    assert.equal(await focusId(page), "q");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    assert.equal(await text(page, "#pick-name"), "Corn - 15 oz can");
    await page.click("#pick-name");
    assert.equal(await focusId(page), "qty");
    await page.keyboard.press("Escape");
    await page.fill("#q", "");
    await page.click("#running-total");                         // a click on nothing
    await page.keyboard.type("mi");
    assert.equal(await page.inputValue("#q"), "mi");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.click("#pick-name");
    await page.keyboard.type("4");
    assert.equal(await page.inputValue("#qty"), "4");
    await page.keyboard.press("Enter");
    assert.match((await lines(page))[0], /^Milk.* x4$/);
  });
  await check("the same product again is added to its line, and the screen says so before and after", async () => {
    await add(page, "cereal", 3);
    await choose(page, "cereal");
    assert.equal(await text(page, "#pick-have"), "Already in this donation: 3. The quantity you type will be added to it.");
    await page.keyboard.type("12");
    await page.keyboard.press("Enter");
    assert.equal(await text(page, "#added"), "Added 12 × Cereal - family -18-24oz (" + money(12 * cents("Cereal - family -18-24oz")) + "). Now 15 in this donation.");
    assert.equal((await lines(page))[0], "Cereal - family -18-24oz x15");
  });
  await check("Undo takes the last change back, once", async () => {
    const before = await lines(page), was = await total(page);
    await add(page, "tuna", 7);
    assert.notEqual(await total(page), was);
    await page.click("#undo-btn");
    assert.deepEqual(await lines(page), before);
    assert.equal(await total(page), was);
    assert.equal(await visible(page, "#undo-btn"), false);
    await page.click("#lines li:first-child [data-act=remove]");
    assert.equal((await lines(page)).length, before.length - 1);
    await page.click("#undo-btn");
    assert.deepEqual(await lines(page), before);
  });
  await check("a line cannot pass 9,999: the add is refused in words", async () => {
    await add(page, "pasta", 9999);
    await yes(page);
    assert.match((await lines(page))[0], / x9,999$/);
    await choose(page, "pasta");
    await page.keyboard.type("1");
    await page.keyboard.press("Enter");
    assert.match(await text(page, "#qty-error"), /^The limit is 9,999 of one product in a donation/);
    assert.equal(await page.locator("#lines li:first-child [data-act=plus]").isDisabled(), true);
    await page.click("#lines li:first-child [data-act=remove]");
    await page.click("#pick-back");
  });
  await check("Finish with an item chosen but not added: asked, and the default goes back to it", async () => {
    await page.fill("#q", "yogurt");
    await page.keyboard.press("Enter");
    await page.click("#finish-btn");
    assert.equal(await text(page, "#ask-title"), "Finish without “Yogurt 32 oz”?");
    assert.equal(await text(page, "#ask-text"), "This product was chosen but not added to the donation. No quantity was typed.");
    await page.keyboard.press("Enter");
    await page.keyboard.type("3");                              // a quantity typed but Add not pressed: the question says that
    await page.click("#finish-btn");
    assert.equal(await text(page, "#ask-text"), "This product was chosen but not added to the donation. The quantity “3” was typed, but “Add” was not clicked.");
    await page.keyboard.press("Enter");
    await page.fill("#qty", "");
    assert.equal(await visible(page, "#s-donation"), true);
    assert.equal(await focusId(page), "qty");
    await page.click("#home-btn");                              // the same for leaving
    assert.equal(await text(page, "#ask-title"), "Leave without “Yogurt 32 oz”?");
    await no(page);
    await page.click("#finish-btn");
    await yes(page);
    assert.equal(await visible(page, "#s-finish"), true);
  });
  await check("on the total screen Enter and Space start nothing: the total stays until Start Donation is clicked", async () => {
    const was = await text(page, "#finish-total");
    assert.equal(await focusId(page), "finish-title");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Space");
    await page.keyboard.type("corn");
    assert.equal(await visible(page, "#s-finish"), true);
    assert.equal(await text(page, "#finish-total"), was);
    await page.click("#home-btn");                              // Home keeps it too
    assert.match(await text(page, "#home-last-text"), new RegExp("^Last donation: \\" + was));
    await page.click("#home-last-show");
    assert.equal(await text(page, "#finish-total"), was);
  });
  await check("a double-click on Start Donation starts the donation and chooses no product", async () => {
    await page.click("#home-btn");
    await page.dblclick("#start-btn", { position: { x: 12, y: 70 } });
    assert.equal(await visible(page, "#s-donation"), true);
    assert.equal(await visible(page, "#pick"), false);
    assert.deepEqual(await lines(page), []);
  });
  await check("an empty donation: Finish asks, and erasing what was entered asks", async () => {
    await page.click("#finish-btn");
    assert.equal(await text(page, "#ask-title"), "End this donation?");
    await no(page);
    await add(page, "jam", 2);
    await page.click("#cancel-btn");
    assert.equal(await text(page, "#cancel-btn"), "Erase all entries");
    assert.equal(await text(page, "#ask-title"), "Erase all entries?");
    assert.match(await text(page, "#ask-text"), /^This donation’s 2 items \(\$\d+\.\d\d\) will be erased\.\nThis cannot be undone\.$/);
    await page.keyboard.press("Enter");                         // No is the default
    assert.equal((await lines(page)).length, 1);
    await page.click("#cancel-btn");
    await yes(page);
    assert.equal(await text(page, "#home-note"), "All entries for that donation were erased.");
    assert.equal(await visible(page, "#resume-btn"), false);
  });
  await check("the row under the pointer does not look like the row Enter chooses", async () => {
    await page.click("#start-btn");
    await page.fill("#q", "c");
    await page.keyboard.press("ArrowDown");
    await page.hover("#results .result >> nth=2");
    const look = await page.evaluate(() => { const r = document.querySelectorAll("#results .result"); const s = (n) => { const c = getComputedStyle(n); return c.backgroundColor + "|" + c.fontWeight + "|" + c.boxShadow; }; return [s(r[0]), s(r[2]), s(r[4])]; });
    assert.notEqual(look[0], look[1], "chosen row and pointed-at row");
    assert.notEqual(look[1], look[2], "pointed-at row and plain row");
    assert.equal(await activeRow(page), "Carrots 1 lb", "pointing changes nothing");
  });
  await ctx.close();
}

// =====================================================================================================================
// 4. Screen sizes and reading size
// =====================================================================================================================
{
  const { ctx, page } = await fresh();
  const many = LIST.slice().sort((a, b) => b.name.length - a.name.length).slice(0, 15).map((it, i) => ({ key: i + 1, id: it.id, name: it.name, cents: it.cents, qty: i === 0 ? 9999 : i + 1 }));
  await page.evaluate((l) => localStorage.setItem("sfbdi.donation.v2", JSON.stringify({ lines: l, started: new Date().toISOString(), changed: new Date().toISOString(), finished: null, listDate: "2026-11-01" })), many);
  await page.reload();
  await page.click("#resume-btn");
  for (const width of [683, 853, 1024, 1093, 1366, 1920]) {
    await check("15 long lines at " + width + " px wide: nothing runs off the side, the total and Finish stay in the window", async () => {
      await page.setViewportSize({ width, height: 630 });
      assert.equal(await sideways(page), 0);
      assert.equal((await lines(page)).length, 15);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      assert.equal(await inWindow(page, "#running-total"), true);
      assert.equal(await inWindow(page, "#finish-btn"), true);
      const off = await page.evaluate(() => Array.from(document.querySelectorAll("#lines li *")).filter((n) => { const r = n.getBoundingClientRect(); return r.right > window.innerWidth + 0.5 || r.left < 0; }).length);
      assert.equal(off, 0, "every part of every line is inside the window");
      if (width === 683 || width === 1093) await shot(page, "07-lines-" + width);
      await page.evaluate(() => window.scrollTo(0, 0));
    });
  }
  await check("the product list ends inside the window, and the + and - buttons are full size", async () => {
    await page.setViewportSize(SIZE);
    await page.fill("#q", "c");                                  // the list shows only while a name is typed
    assert.ok((await rows(page)).length >= 10);
    const box = await page.evaluate(() => { const r = document.getElementById("results").getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: window.innerHeight }; });
    assert.ok(box.bottom <= box.h, "bottom " + box.bottom + " of " + box.h);
    assert.ok(box.bottom - box.top >= 220, "at least five rows show");
    const b = await page.evaluate(() => Array.from(document.querySelectorAll(".qty-ctl button")).map((n) => { const r = n.getBoundingClientRect(); return [r.width, r.height]; }));
    assert.ok(b.every(([w, h]) => w >= 48 && h >= 44), JSON.stringify(b[0]));
    await page.fill("#q", "");
  });
  await check("no text on any screen is smaller than 20 px", async () => {
    const seen = {};
    const look = async (name) => { const bad = await smallText(page); if (bad.length) seen[name] = bad; };
    await look("donation");
    await page.fill("#q", "ceral"); await look("did you mean");
    await page.fill("#q", "zzzz"); await look("nothing found");
    await page.fill("#q", "del monte green beans"); await look("some of the words");
    await page.fill("#q", "flour"); await look("not on the list");
    await page.fill("#q", "cereal"); await page.keyboard.press("Enter"); await look("how to choose");
    await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter"); await look("quantity");
    await page.keyboard.type("x"); await look("quantity refused");
    await page.fill("#qty", "30"); await page.keyboard.press("Enter"); await look("question");
    await no(page);
    await page.click("#finish-btn"); await yes(page); await look("total");
    await page.click("#home-btn"); await look("home");
    await page.click("#help-btn"); await look("help");
    await page.click("#help-back");
    await page.click("#admin-btn"); await look("choose password");
    await page.fill("#pw", "a"); await page.click("#login-submit"); await look("password error");
    await page.fill("#pw", PASSWORD); await page.fill("#pw2", PASSWORD); await page.click("#login-submit"); await look("price list");
    await page.click("#item-add"); await page.click("#edit button[type=submit]"); await look("add an item");
    await page.click("#edit-cancel");
    await page.click("#pw-change"); await look("change password");
    await page.click("#pwd-cancel");
    await page.click("#guide-btn"); await look("instructions");
    assert.deepEqual(seen, {});
  });
  await check("the price list screen and the Add an item window fit a short or narrow window", async () => {
    await page.click("#guide-back");
    for (const size of [{ width: 683, height: 630 }, { width: 1024, height: 630 }, { width: 1366, height: 630 }, { width: 1366, height: 420 }]) {
      await page.setViewportSize(size);
      assert.equal(await sideways(page), 0, "price list at " + size.width);
      await page.click("#item-add");
      assert.equal(await inWindow(page, "#edit button[type=submit]"), true, "Save in view at " + size.width + " x " + size.height);
      assert.equal(await inWindow(page, "#edit-cancel"), true);
      if (size.height === 630 && size.width === 1366) { assert.equal(await inWindow(page, "#e-also"), true, "the whole form shows at 1366 x 630"); await shot(page, "08-add-item"); }
      await page.click("#edit-cancel");
    }
    await page.setViewportSize(SIZE);
  });
  await ctx.close();
}

{
  const { ctx, page } = await fresh();
  await check("an Undo left over from another donation is not offered on a finished donation that is shown again", async () => {
    await page.click("#start-btn");
    await add(page, "bread", 2); await add(page, "yogurt", 4);
    await page.click("#finish-btn");
    const was = await text(page, "#finish-total");
    await page.click("#again-btn");
    await add(page, "wipes", 1);
    await page.click("#lines li:first-child [data-act=remove]");
    assert.equal(await text(page, "#added"), "Removed 1 × Wipes.");
    assert.equal(await visible(page, "#undo-btn"), true);
    await page.click("#home-btn");                              // the new donation has nothing in it: Home leaves it
    await page.click("#home-last-show");                        // nothing is under way now: the finished one comes back
    await page.click("#finish-back");
    assert.deepEqual(await lines(page), ["Yogurt 32 oz x4", "Bread x2"]);
    assert.equal(await text(page, "#added"), "", "the other donation's message is gone");
    assert.equal(await visible(page, "#undo-btn"), false, "and its Undo, which would have replaced these lines with Wipes");
    assert.equal(await total(page), was);
  });
  await check("typing, choosing or adding brings a scrolled page back to its top, so the box and the message are in view", async () => {
    for (const name of ["corn", "tuna", "jam", "wipes", "rice", "pasta", "cereal", "soup", "juice"]) await add(page, name, 1);
    const scrolled = async () => { await page.evaluate(() => window.scrollTo(0, 400)); return page.evaluate(() => window.scrollY); };
    assert.ok((await scrolled()) > 50, "the page is long enough to scroll");
    await page.keyboard.type("mil");
    assert.equal(await page.evaluate(() => window.scrollY), 0, "typing");
    assert.equal(await inWindow(page, "#q"), true);
    await scrolled();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    assert.equal(await page.evaluate(() => window.scrollY), 0, "choosing");
    assert.equal(await inWindow(page, "#pick-name"), true);
    await scrolled();
    await page.keyboard.type("2");
    await page.keyboard.press("Enter");
    assert.equal(await page.evaluate(() => window.scrollY), 0, "adding");
    assert.equal(await inWindow(page, "#added"), true);
    await scrolled();                                           // the + of a lower line does not move the page
    await page.locator("#lines li:last-child [data-act=plus]").click();
    assert.ok((await page.evaluate(() => window.scrollY)) > 50);
    await page.locator("#lines li:last-child [data-act=remove]").click();   // Remove takes the line away: its message and Undo are at the top
    assert.equal(await page.evaluate(() => window.scrollY), 0, "removing");
    assert.equal(await inWindow(page, "#undo-btn"), true);
    assert.equal(await focusId(page), "q");
  });
  await ctx.close();
}

// =====================================================================================================================
// 5. Administrators
// =====================================================================================================================
{
  const { ctx, page } = await fresh();
  await check("choosing the password: the first-time warning, the two entries must agree, then the list opens", async () => {
    await page.click("#admin-btn");
    assert.equal(await text(page, "#login-title"), "Choose the administrator password");
    assert.equal(await text(page, "#login-lead"), "The price list can only be changed with this password. Choose one now and keep it somewhere safe. If the food bank already used the app on this computer, its saved price list is missing: choose a password, then click “Load a backup copy” to get it back.");
    assert.equal(await page.locator("#s-login .notice").count(), 0, "no yellow box: the Home screen already says that setup is not finished");
    assert.equal(await text(page, "#pw-hint"), "Use at least 4 characters.", "the one rule is on the screen before it is broken");
    await page.fill("#pw", PASSWORD); await page.fill("#pw2", PASSWORD + "x");
    await page.click("#login-submit");
    assert.equal(await text(page, "#login-error"), "The passwords do not match. Type both again.");
    assert.deepEqual([await page.inputValue("#pw"), await page.inputValue("#pw2")], ["", ""], "both boxes are emptied: dots do not show what they hold");
    assert.equal(await focusId(page), "pw");
    await page.fill("#pw", "abc"); await page.fill("#pw2", "abc");
    await page.click("#login-submit");
    assert.equal(await text(page, "#login-error"), "Use at least 4 characters.");
    await page.fill("#pw", PASSWORD); await page.fill("#pw2", PASSWORD);
    await page.click("#login-submit");
    assert.equal(await visible(page, "#s-admin"), true);
    const auth = await stored(page, "sfbdi.auth.v1");
    assert.deepEqual(Object.keys(auth).sort(), ["hash", "rounds", "salt", "set"]);
    assert.match(auth.set, /^\d{4}-\d\d-\d\dT\d\d:\d\d/, "when it was chosen, to the minute");
    assert.equal(await focusId(page), "admin-q", "the price list opens with the keyboard in the Find box");
    assert.ok(!JSON.stringify(auth).includes(PASSWORD), "the password itself is not kept");
    assert.equal((await stored(page, "sfbdi.list.v1")).items.length, 120, "the list is kept with it from now on");
  });
  await check("the list: description, price, store, other names; no Type or Group; when the password was set", async () => {
    assert.deepEqual(await page.locator("#admin-table thead th").allInnerTexts(), ["Description", "Price", "Store", "Other names", "Actions"]);
    assert.equal(await page.locator("#admin-table tbody tr").count(), 120);
    assert.match(await text(page, "#admin-info"), /^120 items · last changed November 1, 2026 · last backup copy: never · password set today at \d+:\d\d [AP]M$/);
    assert.equal(await visible(page, "#admin-backup"), false);
    await shot(page, "09-price-list");
  });
  await check("Find uses the same matcher as the lookup, misspellings included", async () => {
    await page.fill("#admin-q", "jif");
    assert.ok((await page.locator("#admin-table tbody tr td:first-child").allInnerTexts()).every((n) => /^Peanut Butter/.test(n)));
    await page.fill("#admin-q", "ceral");
    assert.deepEqual(await page.locator("#admin-table tbody tr td:first-child").allInnerTexts(), ["Cereal - family -18-24oz", "Cereal - small 8-12oz"]);
    await page.fill("#admin-q", "");
  });
  await check("Add an item: bad prices are refused, a price over $25 is asked about, the saved price is repeated", async () => {
    await page.click("#item-add");
    await page.fill("#e-name", "Z".repeat(81)); await page.fill("#e-price", "1");
    await page.click("#edit button[type=submit]");
    assert.equal(await text(page, "#e-name-error"), "The description is too long. Use 80 characters or fewer.", "said, not cut off without a word");
    await page.fill("#e-name", "Zebra Cakes box");
    for (const bad of ["", "1,25", "abc", "1 25", "-1"]) {
      await page.fill("#e-price", bad);
      await page.click("#edit button[type=submit]");
      assert.equal(await text(page, "#e-price-error"), "Type the price as a number, for example 1.25.", JSON.stringify(bad));
    }
    await page.fill("#e-price", "1.999");                       // a slip of one key: the price it would be saved at is asked about
    await page.click("#edit button[type=submit]");
    assert.equal(await text(page, "#ask-title"), "Is $2.00 each correct?");
    assert.equal(await text(page, "#ask-text"), "You typed 1.999. Prices are kept to the cent.");
    await page.keyboard.press("Enter");                         // No is the default
    assert.equal(await visible(page, "#edit"), true);
    assert.equal(await focusId(page), "e-price");
    await page.fill("#e-price", "31.50");
    await page.fill("#e-also", "little debbie, snack cakes; zebras");
    await page.click("#edit button[type=submit]");
    assert.equal(await text(page, "#ask-title"), "Is $31.50 each correct?");
    await page.keyboard.press("Enter");                         // No is the default
    assert.equal(await visible(page, "#edit"), true);
    await page.fill("#e-price", "$2.50");
    await page.click("#edit button[type=submit]");
    assert.equal(await visible(page, "#edit"), false);
    assert.equal(await text(page, "#admin-status"), "Added “Zebra Cakes box” at $2.50. 3 other names: little debbie · snack cakes · zebras.", "the names are shown as they were read");
    assert.equal(await focusId(page), "admin-q", "after Save the keyboard is in the Find box, not on nothing");
    const it = (await stored(page, "sfbdi.list.v1")).items.find((x) => x.name === "Zebra Cakes box");
    assert.deepEqual(it, { id: 121, name: "Zebra Cakes box", cents: 250, store: "", also: "little debbie, snack cakes, zebras" });
    assert.equal(await visible(page, "#admin-backup"), true, "changed since the last backup copy");
    await page.click("#item-add");                              // the same name twice is refused
    await page.fill("#e-name", "zebra cakes BOX"); await page.fill("#e-price", "1");
    await page.click("#edit button[type=submit]");
    assert.equal(await text(page, "#e-name-error"), "Another item already has this description.");
    await page.click("#edit-cancel");
  });
  await check("Change and Delete; a price of $0.00 is asked about; a deleted item's number is never given again", async () => {
    await page.fill("#admin-q", "zebra");
    await page.click("#admin-table [data-act=edit]");
    assert.equal(await page.inputValue("#e-price"), "2.50");
    await page.fill("#e-price", "0");
    await page.click("#edit button[type=submit]");
    assert.equal(await text(page, "#ask-title"), "Is $0.00 each correct?");
    await no(page);
    await page.fill("#e-price", "3");
    await page.click("#edit button[type=submit]");
    assert.equal(await text(page, "#admin-status"), "Saved “Zebra Cakes box” at $3.00. 3 other names: little debbie · snack cakes · zebras.");
    const info = await text(page, "#admin-info"), kept = JSON.stringify(await stored(page, "sfbdi.list.v1"));
    await page.click("#admin-table [data-act=edit]");           // Save with nothing changed is not a change
    await page.click("#edit button[type=submit]");
    assert.equal(await visible(page, "#edit"), false);
    assert.equal(await text(page, "#admin-status"), "Nothing was changed.");
    assert.equal(await text(page, "#admin-info"), info);
    assert.equal(JSON.stringify(await stored(page, "sfbdi.list.v1")), kept);
    await page.click("#admin-table [data-act=edit]");           // words without commas are one name, and the screen shows it
    await page.fill("#e-also", "little debbie snack cakes");
    await page.click("#edit button[type=submit]");
    assert.equal(await text(page, "#admin-status"), "Saved “Zebra Cakes box” at $3.00. 1 other name: little debbie snack cakes.");
    await page.click("#admin-table [data-act=delete]");
    assert.equal(await text(page, "#ask-title"), "Delete this item?");
    await page.keyboard.press("Enter");
    assert.equal(await page.locator("#admin-table tbody tr td:first-child").innerText(), "Zebra Cakes box", "No is the default");
    await page.click("#admin-table [data-act=delete]");
    await yes(page);
    assert.equal(await text(page, "#admin-status"), "Deleted “Zebra Cakes box”.");
    await page.fill("#admin-q", "");
    await page.click("#item-add");
    await page.fill("#e-name", "Yak Milk 1 qt"); await page.fill("#e-price", "4"); await page.fill("#e-also", "yak");
    await page.click("#edit button[type=submit]");
    const l = await stored(page, "sfbdi.list.v1");
    assert.equal(l.items.find((x) => x.name === "Yak Milk 1 qt").id, 122);
    assert.equal(l.items.length, 121);
  });
  let backup;
  await check("Save a backup copy: the file holds the list, the screen says to take it off this computer", async () => {
    backup = await download(page, () => page.click("#list-backup"));
    assert.match(backup.name, /^SEFB-price-list-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
    backup.buffer = readFileSync(backup.path);                  // the file itself goes away with this browser
    const data = JSON.parse(backup.buffer.toString("utf8"));
    assert.equal(data.app, "sfb-donation-inventory");
    assert.equal(data.version, 2);
    assert.equal(data.items.length, 121);
    assert.equal(data.nextId, 123);
    assert.deepEqual(Object.keys(data.items[0]), ["id", "name", "cents", "store", "also"]);
    assert.match(await text(page, "#admin-status"), /^Saved a backup copy in the Downloads folder\. Now move it from the Downloads folder to Documents or OneDrive\./);
    assert.equal(await visible(page, "#admin-backup"), false);
    assert.match(await text(page, "#admin-info"), /last backup copy: today at /);
  });
  await check("leaving with changes not backed up is asked about, and Yes (the default) saves the copy", async () => {
    await page.fill("#admin-q", "yak");
    await page.click("#admin-table [data-act=edit]");
    await page.fill("#e-price", "5");
    await page.click("#edit button[type=submit]");
    assert.equal(await visible(page, "#admin-backup"), true);
    await page.click("#home-btn");
    assert.equal(await text(page, "#ask-title"), "Save a backup copy first?");
    await page.keyboard.press("Escape");                        // neither answer
    assert.equal(await visible(page, "#ask"), false);
    assert.equal(await visible(page, "#s-admin"), true, "Esc leaves the price list open: it is not “No, leave without one”");
    await page.click("#home-btn");
    assert.equal(await text(page, "#ask-title"), "Save a backup copy first?");
    assert.equal(await focusId(page), "ask-yes");
    const d = await download(page, () => page.keyboard.press("Enter"));
    assert.equal(JSON.parse(readFileSync(d.path, "utf8")).items.find((x) => x.name === "Yak Milk 1 qt").cents, 500);
    assert.equal(await visible(page, "#s-home"), true);
    assert.match(await text(page, "#home-note"), /^Saved a backup copy in the Downloads folder\./);
    assert.equal(await visible(page, "#setup-notice"), false, "set-up is finished");
  });
  await check("an item's own 'also found by' words work in the lookup; the price list is closed to volunteers", async () => {
    await page.click("#start-btn");
    await page.fill("#q", "yak");
    assert.deepEqual(await rows(page), ["Yak Milk 1 qt"]);
    await page.fill("#q", "yaks milk");
    assert.equal((await rows(page))[0], "Yak Milk 1 qt");
    await page.click("#home-btn");
    await page.click("#admin-btn");
    assert.equal(await text(page, "#login-title"), "Administrator");
    assert.equal(await visible(page, "#pw2"), false);
    assert.equal(await visible(page, "#s-admin"), false);
  });
  await check("a wrong password is refused; five wrong tries bring a wait", async () => {
    for (let i = 0; i < 5; i++) {
      await page.fill("#pw", "wrong" + i);
      await page.click("#login-submit");
      assert.equal(await text(page, "#login-error"), i < 4 ? "That password is incorrect. Try again." : "That password is incorrect. Try again in 30 seconds.", "the fifth one says that the wait began");
    }
    await page.fill("#pw", PASSWORD);
    await page.click("#login-submit");
    assert.match(await text(page, "#login-error"), /^Too many incorrect passwords\. Try again in \d+ seconds\.$/);
    assert.equal(await visible(page, "#s-admin"), false);
    const left = () => page.evaluate(() => Number((/in (\d+) second/.exec(document.getElementById("login-error").textContent) || [0, 99])[1]));
    const was = await left();
    await page.waitForFunction((n) => Number((/in (\d+) second/.exec(document.getElementById("login-error").textContent) || [0, 99])[1]) < n, was);
    assert.ok((await left()) < was, "the wait is counted down on the screen");
  });
  await check("a forgotten password: #reset-password typed in the password box asks, even during the wait; No keeps the password", async () => {
    await page.fill("#pw", "#reset-password");
    await page.click("#login-submit");
    assert.equal(await text(page, "#ask-title"), "Clear the administrator password?");
    assert.equal(await focusId(page), "ask-no");
    await page.keyboard.press("Enter");                         // No is the default
    assert.ok(await stored(page, "sfbdi.auth.v1"));
    assert.equal(await visible(page, "#s-login"), true, "No leaves the administrator on the password screen");
    assert.equal(await focusId(page), "pw");
    await page.fill("#pw", "Reset Password");                   // capitals, a space, no #: the same words
    await page.keyboard.press("Enter");
    assert.equal(await text(page, "#ask-title"), "Clear the administrator password?");
    await no(page);
    assert.ok(await stored(page, "sfbdi.auth.v1"));
  });
  await ctx.close();

  // A second computer (or this one after a repair): the backup copy brings the list back.
  const { ctx: ctx2, page: p2 } = await fresh();
  await signIn(p2);
  await check("Load a backup copy: asked first, then the list is the backup's; a file that is not a backup is refused", async () => {
    await p2.setInputFiles("#restore-file", { name: "notes.json", mimeType: "application/json", buffer: Buffer.from("{\"hello\":1}") });
    await p2.waitForFunction(() => document.getElementById("admin-status").textContent !== "");
    assert.equal(await text(p2, "#admin-status"), "That file is not a backup copy from this app. Choose another file.");
    assert.equal(await p2.getAttribute("#admin-status", "class"), "error", "what could not be done is in the error colour");
    await p2.setInputFiles("#restore-file", { name: "cut.json", mimeType: "application/json", buffer: backup.buffer.subarray(0, 900) });
    await p2.waitForFunction(() => /damaged/.test(document.getElementById("admin-status").textContent));
    assert.equal(await text(p2, "#admin-status"), "That backup copy is damaged and cannot be read. Choose another backup copy.");
    await loadBackup(p2, backup);
    assert.equal(await text(p2, "#ask-title"), "Load this backup copy?");
    assert.match(await text(p2, "#ask-text"), /^Backup copy: 121 items, last changed \w+ \d+, \d{4}\.\nCurrent list: 120 items, last changed November 1, 2026\.\nDifferences: 1 item only in the backup copy\.$/);
    await yes(p2);
    assert.match(await text(p2, "#admin-status"), /^Loaded the backup copy: 121 items, last changed \w+ \d+, \d{4}\. If this is the wrong copy, click “Undo” below\.$/);
    const l = await stored(p2, "sfbdi.list.v1");
    assert.equal(l.items.find((x) => x.name === "Yak Milk 1 qt").id, 122, "items keep their numbers");
    assert.equal(l.nextId, 123);
    assert.equal(l.dirty, false);
    assert.equal(l.changed, JSON.parse(backup.buffer.toString("utf8")).listDate, "the list is as old as the copy is, not 'changed today'");
    assert.equal(l.backup, JSON.parse(backup.buffer.toString("utf8")).savedAt, "and its last backup copy is when that copy was saved, not when it was loaded");
    assert.equal(await p2.getAttribute("#admin-status", "class"), "added");
  });
  await check("Load a backup copy: an OLDER copy is called older and the differences are counted; the same list says so", async () => {
    await loadBackup(p2, backup);
    assert.match(await text(p2, "#ask-text"), /The two lists are the same\. Loading will change nothing\.$/);
    await no(p2);
    await p2.fill("#admin-q", "bread");
    await p2.click("#admin-table [data-act=edit] >> nth=0");
    await p2.fill("#e-price", "1.99");
    await p2.click("#edit button[type=submit]");
    await p2.fill("#admin-q", "yak");
    await p2.click("#admin-table [data-act=delete]");
    await yes(p2);
    await p2.fill("#admin-q", "");
    assert.equal(await visible(p2, "#list-undo"), false, "the Undo of a replaced list ends at the next edit");
    await loadBackup(p2, backup);
    assert.equal(await text(p2, "#ask-title"), "Load this older backup copy?");
    assert.match(await text(p2, "#ask-text"), /^This backup copy is older than the current list\. Loading it will undo the changes made since\.\nBackup copy: 121 items, last changed today at \d+:\d\d [AP]M\.\nCurrent list: 120 items, last changed today at \d+:\d\d [AP]M\.\n/, "the time of day tells two copies of one day apart");
    assert.match(await text(p2, "#ask-text"), /\nCurrent list: 120 items, last changed today at \d+:\d\d [AP]M\.\nDifferences: 1 item with a different price; 1 item only in the backup copy\.\nThe current list has changes that are not in a backup copy\. A backup copy of it will be saved in the Downloads folder first\.$/);
    assert.equal(await focusId(p2), "ask-no");
    await shot(p2, "10-load-older-backup");
    await p2.keyboard.press("Enter");                          // No is the default
    assert.equal((await stored(p2, "sfbdi.list.v1")).items.find((x) => x.name === "Bread").cents, 199);
  });
  await check("a list replaced by mistake comes back with one Undo: after Load a backup copy and after Put back the starting list", async () => {
    // the current list has changes that are in no backup copy: they are saved in one before the list is replaced
    const safety = await download(p2, async () => { await loadBackup(p2, backup); await yes(p2); });
    const kept = JSON.parse(readFileSync(safety.path, "utf8"));
    assert.equal(kept.items.length, 120);
    assert.equal(kept.items.find((x) => x.name === "Bread").cents, 199, "the copy holds the list as it was, Bread at $1.99");
    assert.match(await text(p2, "#admin-status"), /^Loaded the backup copy: 121 items, last changed .*\. A backup copy of the previous list is in the Downloads folder\. If this is the wrong copy, click “Undo” below\.$/);
    assert.equal((await stored(p2, "sfbdi.list.v1")).items.find((x) => x.name === "Bread").cents, cents("Bread"));
    assert.equal(await text(p2, "#list-undo"), "Undo");
    assert.equal(await p2.getAttribute("#list-undo", "aria-label"), "Undo: put back the previous list");
    assert.match(await text(p2, "#list-undo-text"), /^A backup copy was loaded today at \d+:\d\d [AP]M\.$/, "on its own line, saying what it would undo");
    await p2.reload();                                          // it survives closing the window
    await signIn(p2);
    await p2.click("#list-undo");                               // it replaces every price, so it asks first and says how the lists differ
    assert.equal(await text(p2, "#ask-title"), "Put back the previous list?");
    assert.match(await text(p2, "#ask-text"), /^A backup copy was loaded today at \d+:\d\d [AP]M\.\nCurrent list: 121 items, last changed today at \d+:\d\d [AP]M\.\nPrevious list: 120 items, last changed today at \d+:\d\d [AP]M\.\nDifferences: 1 item with a different price; 1 item only on the current list \(it will be removed\)\.\nTo get the current list back afterward, load that backup copy again\.$/);
    assert.equal(await focusId(p2), "ask-no");
    await p2.keyboard.press("Enter");                          // No is the default
    assert.equal((await stored(p2, "sfbdi.list.v1")).items.find((x) => x.name === "Bread").cents, cents("Bread"), "No changes nothing");
    assert.equal(await visible(p2, "#list-undo"), true);
    await p2.click("#list-undo");
    await yes(p2);
    let l = await stored(p2, "sfbdi.list.v1");
    assert.equal(l.items.find((x) => x.name === "Bread").cents, 199);
    assert.equal(l.items.length, 120);
    assert.equal(l.dirty, false, "the list that came back is the one in the backup copy saved before the load");
    assert.match(await text(p2, "#admin-status"), /^The previous list is back: 120 items, last changed today at \d+:\d\d [AP]M\. To get the other list back, load that backup copy again\.$/);
    assert.equal(await visible(p2, "#list-undo"), false);
    await download(p2, async () => { await p2.click("#list-reset"); await yes(p2); });
    assert.equal((await stored(p2, "sfbdi.list.v1")).items.find((x) => x.name === "Bread").cents, cents("Bread"));
    assert.match(await text(p2, "#list-undo-text"), /^The starting list was put back today at /);
    await p2.click("#list-undo");
    assert.match(await text(p2, "#ask-text"), /^The starting list was put back today at \d+:\d\d [AP]M\.\nCurrent list: /);
    await yes(p2);
    assert.match(await text(p2, "#admin-status"), /To get the other list back, click “Put back the starting list”\.$/);
    l = await stored(p2, "sfbdi.list.v1");
    assert.equal(l.items.find((x) => x.name === "Bread").cents, 199);
    await loadBackup(p2, backup);   // back to the backup's list for what follows
    await yes(p2);
    assert.equal((await stored(p2, "sfbdi.list.v1")).items.length, 121);
  });
  await check("Put back the starting list: a backup copy of the current list is saved first", async () => {
    const d = await download(p2, async () => { await p2.click("#list-reset"); await yes(p2); });
    assert.equal(JSON.parse(readFileSync(d.path, "utf8")).items.length, 121);
    const l = await stored(p2, "sfbdi.list.v1");
    assert.equal(l.items.length, 120);
    assert.equal(l.changed, "2026-11-01");
    assert.equal(l.nextId, 123, "numbers already used stay used");
    assert.match(await text(p2, "#admin-status"), /^The starting list is back\./);
    assert.equal(await p2.evaluate(() => window.scrollY), 0, "the link is under the last row: the screen goes back to the top, where the line and the Undo are");
    assert.equal(await p2.evaluate(() => { const r = document.getElementById("list-undo").getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; }), true, "the Undo is in view");
  });
  await check("a backup copy made by the first version (no other names in it) keeps the starting list's names for the same items", async () => {
    const v1 = { app: "sfb-donation-inventory", version: 1, listDate: "2026-11-01", items: LIST.map((it) => ({ id: it.id, name: it.name, type: "", group: "", cents: it.cents, store: it.store || "" })) };
    await loadBackup(p2, { name: "old.json", buffer: Buffer.from(JSON.stringify(v1)) });
    assert.match(await text(p2, "#ask-text"), /The two lists are the same\. Loading will change nothing\.$/, "no “different other names”: the words were not dropped");
    await yes(p2);
    assert.equal((await stored(p2, "sfbdi.list.v1")).items.find((x) => x.name === "Jam -small - 18 oz").also, LIST.find((x) => x.name === "Jam -small - 18 oz").also);
  });
  await check("Change password: the current one is needed, the new one works, the old one does not", async () => {
    await p2.click("#pw-change");
    await p2.fill("#p-old", "nope"); await p2.fill("#p-new", "second-2026"); await p2.fill("#p-new2", "second-2026");
    await p2.click("#pwd button[type=submit]");
    assert.equal(await text(p2, "#pwd-error"), "The current password is incorrect.");
    await p2.fill("#p-old", PASSWORD);
    await p2.click("#pwd button[type=submit]");
    assert.equal(await text(p2, "#admin-status"), "The password was changed.");
    await p2.click("#home-btn");
    if (await visible(p2, "#ask")) await no(p2);
    await p2.click("#admin-btn");
    await p2.fill("#pw", PASSWORD); await p2.click("#login-submit");
    assert.equal(await text(p2, "#login-error"), "That password is incorrect. Try again.");
    await p2.fill("#pw", "second-2026"); await p2.click("#login-submit");
    assert.equal(await visible(p2, "#s-admin"), true);
  });
  await check("the instructions are inside the price list screen, with this computer's facts", async () => {
    await p2.click("#guide-btn");
    assert.match(await text(p2, "#guide-text"), /If the password is forgotten[\s\S]*#reset-password/);
    const f = await text(p2, "#guide-computer");
    assert.match(f, /Saving on this computer: working\./);
    assert.match(f, /Price list: 120 items, last changed November 1, 2026\./);
    assert.match(f, /Administrator password: set \w+ \d+, \d{4} at \d+:\d\d [AP]M\./);
    assert.match(await text(p2, "#guide-text"), /If the app says “This browser is not saving anything”/);
    assert.match(f, /Opened from: a file on this computer\. Version \d+\.\d+\./);
    await p2.click("#guide-back");
    assert.equal(await visible(p2, "#s-admin"), true);
  });
  await check("printing: the list is two columns of description and price; made when printing starts, gone after", async () => {
    await p2.evaluate(() => { window.print = () => { window.printed = [document.body.className, document.querySelectorAll("#print-area .prow").length, document.querySelector("#print-area h1").textContent, document.querySelector("#print-area p").textContent]; window.dispatchEvent(new Event("afterprint")); }; });
    await p2.click("#list-print");
    const [cls, n, h1, sub] = await p2.evaluate(() => window.printed);
    assert.equal(cls, "print-job");
    assert.equal(n, 120);
    assert.equal(h1, "Strongsville Emergency Food Bank: Donation price list");
    assert.match(sub, /^120 items · last changed November 1, 2026 · printed \w+ \d+, \d{4}$/);
    assert.equal(await p2.locator("#print-area *").count(), 0, "nothing is left behind");
    await p2.evaluate(() => window.dispatchEvent(new Event("beforeprint")));           // Ctrl+P on this screen prints the same
    assert.equal(await p2.locator("#print-area .prow").count(), 120);
    assert.deepEqual(await p2.locator("#print-area .prow >> nth=0").locator("span").allTextContents(), ["Air freshener", "$1.50"]);
    await p2.emulateMedia({ media: "print" });
    assert.equal(await visible(p2, "#print-area"), true);
    assert.equal(await visible(p2, "#s-admin"), false);
    assert.equal(await p2.evaluate(() => getComputedStyle(document.querySelector(".plist")).columnCount), "2");
    if (BROWSER === "chromium") {
      const pdf = (await p2.pdf({ format: "Letter", margin: { top: "0.5in", bottom: "0.5in", left: "0.5in", right: "0.5in" } })).toString("latin1");
      const pages = (pdf.match(/\/Type\s*\/Page\b(?!s)/g) || []).length;
      assert.ok(pages >= 1 && pages <= 2, "the list prints on " + pages + " pages");
      await p2.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    }
    await p2.emulateMedia({ media: null });
    await p2.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    assert.equal(await p2.locator("#print-area *").count(), 0);
    assert.equal(await p2.evaluate(() => document.body.className), "");
  });
  await check("printing elsewhere: the total screen prints the donation; the first screen prints as it is; never the list", async () => {
    await p2.click("#home-btn");
    if (await visible(p2, "#ask")) await no(p2);
    await p2.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    assert.equal(await p2.locator("#print-area *").count(), 0);
    assert.equal(await p2.evaluate(() => document.body.className), "");
    await p2.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await p2.click("#start-btn");
    await add(p2, "corn", 2); await add(p2, "milk", 1);
    await p2.click("#finish-btn");
    await p2.evaluate(() => { window.print = () => { window.printed = document.getElementById("print-area").innerText; window.dispatchEvent(new Event("afterprint")); }; });
    await p2.click("#finish-print");
    const out = await p2.evaluate(() => window.printed);
    assert.match(out, /Strongsville Emergency Food Bank: Donation/);
    assert.match(out, /Finished .* · price list dated November 1, 2026/);
    assert.match(out, /Donation total\s*3\s*\$3\.81$/);
    assert.equal(await p2.locator("#print-area *").count(), 0);
  });
  await check("a forgotten password: #Reset Password (any capitals or spacing) clears it after a question; the list is kept", async () => {
    await p2.click("#home-btn");
    await p2.goto(file.href + "#Reset%20Password");
    assert.equal(await text(p2, "#ask-title"), "Clear the administrator password?");
    await p2.keyboard.press("Enter");                           // No is the default
    assert.ok(await stored(p2, "sfbdi.auth.v1"));
    assert.ok(!p2.url().includes("#"), "the address is clean again");
    await p2.goto(file.href + "#reset-password");
    await yes(p2);
    assert.equal(await stored(p2, "sfbdi.auth.v1"), null);
    assert.equal((await stored(p2, "sfbdi.list.v1")).items.length, 120);
    assert.match(await text(p2, "#home-note"), /^The administrator password was cleared\./);
    assert.match(await text(p2, "#setup-notice"), /^No administrator password is set on this computer\./);
    await p2.click("#admin-btn");
    assert.equal(await text(p2, "#login-title"), "Choose the administrator password");
    assert.equal(await text(p2, "#login-lead"), "The administrator password was cleared. The price list was kept. Choose a new password and keep it somewhere safe.");
    await p2.fill("#pw", "reset-password"); await p2.fill("#pw2", "reset-password");
    await p2.click("#login-submit");
    assert.equal(await text(p2, "#login-error"), "Those words clear a forgotten password. Choose others.");
  });
  await check("the password gone under an open price list (the browser's data cleared): the list closes and says why", async () => {
    await p2.fill("#pw", "third-2026"); await p2.fill("#pw2", "third-2026");
    await p2.click("#login-submit");
    assert.equal(await visible(p2, "#s-admin"), true);
    await p2.click("#item-add");
    await wipe(p2);
    await p2.evaluate(() => window.dispatchEvent(new Event("focus")));
    assert.equal(await visible(p2, "#s-home"), true);
    assert.equal(await visible(p2, "#edit"), false);
    assert.equal(await text(p2, "#home-note"), "The price list was closed. The administrator password is no longer saved on this computer.");
    assert.match(await text(p2, "#setup-notice"), /^Setup is not finished on this computer/);
    assert.equal(await stored(p2, "sfbdi.list.v1"), null, "nothing was written over the emptied storage");
  });
  await ctx2.close();
}

// =====================================================================================================================
// 6. One computer: the same file open twice, and what the browser keeps
// =====================================================================================================================
{
  const { ctx, page: a } = await fresh();
  const b = person(await ctx.newPage());
  watch(b);
  await b.goto(file.href);
  await check("two windows: a donation built in one shows in the other, both ways, and Finish in one ends it in both", async () => {
    await a.click("#start-btn");
    await add(a, "corn", 2);
    await b.waitForFunction(() => !document.getElementById("resume-btn").hidden);
    await b.click("#resume-btn");
    assert.deepEqual(await lines(b), ["Corn - 15 oz can x2"]);
    await add(b, "tuna", 1);
    await a.waitForFunction(() => document.querySelectorAll("#lines li").length === 2);
    assert.equal(await total(a), await total(b));
    await a.click("#lines li:last-child [data-act=plus]");
    await b.waitForFunction(() => document.querySelector("#lines li:last-child .line-qty").textContent === "3");
    await b.click("#finish-btn");
    await a.waitForFunction(() => !document.getElementById("s-finish").hidden);
    assert.equal(await text(a, "#finish-total"), await text(b, "#finish-total"));
    await a.click("#again-btn");
    await b.waitForFunction(() => document.getElementById("finish-note").textContent === "A new donation was started in another window.");
    assert.equal(await visible(b, "#s-finish"), true, "the total stays on that screen");
    // the new donation is still empty: this screen is as it was after Finish, and “Start Donation” goes to that donation
    assert.equal(await visible(b, "#finish-note"), false);
    assert.equal(await text(b, "#finish-back"), "← Change this donation");
    await b.click("#again-btn");
    assert.deepEqual(await lines(b), []);
    assert.equal(await a.evaluate(() => JSON.parse(localStorage.getItem("sfbdi.donation.v2")).started), await b.evaluate(() => JSON.parse(localStorage.getItem("sfbdi.donation.v2")).started), "the same new donation, not another one");
  });
  await check("two windows: a price changed in one is the price in the other at once, also of the lines already added (said there)", async () => {
    await add(a, "bread", 2);                                    // Bread at the old price
    await b.click("#home-btn");
    await signIn(b);
    await b.fill("#admin-q", "bread");
    await b.click("#admin-table tbody tr:first-child [data-act=edit]");
    assert.equal(await b.inputValue("#e-name"), "Bread");
    await b.fill("#e-price", "2.00");
    await b.click("#edit button[type=submit]");
    await a.waitForFunction(() => /^The price list was changed while this donation was open: Bread is now \$2\.00 each/.test(document.getElementById("don-note").textContent));
    assert.deepEqual(await lines(a), ["Bread x2"]);
    assert.equal(await total(a), money(400), "the line already added has the new price");
    await a.fill("#q", "bread");
    await a.waitForFunction(() => document.querySelector("#results .result .price").textContent === "$2.00");
    await a.keyboard.press("ArrowDown");
    await a.keyboard.press("Enter");
    await a.keyboard.type("1");
    await a.keyboard.press("Enter");
    assert.deepEqual(await lines(a), ["Bread x3"], "added to its line: one product, one price");
    assert.equal(await total(a), money(600));
  });
  await check("an item deleted and another added in its place never joins the old line", async () => {
    await b.fill("#admin-q", "");
    await b.click("#item-add");
    await b.fill("#e-name", "Test A"); await b.fill("#e-price", "1"); await b.click("#edit button[type=submit]");
    await a.fill("#q", "test a");
    await a.waitForFunction(() => document.querySelectorAll("#results .result").length === 1);
    await a.keyboard.press("Enter"); await a.keyboard.type("21"); await a.keyboard.press("Enter");
    await b.fill("#admin-q", "test a");
    await b.click("#admin-table [data-act=delete]"); await yes(b);
    await b.click("#item-add");
    await b.fill("#e-name", "Test B"); await b.fill("#e-price", "23"); await b.click("#edit button[type=submit]");
    await a.fill("#q", "test b");
    await a.waitForFunction(() => document.querySelectorAll("#results .result").length === 1);
    await a.keyboard.press("Enter"); await a.keyboard.type("1"); await a.keyboard.press("Enter");
    assert.deepEqual((await lines(a)).slice(0, 2), ["Test B x1", "Test A x21"]);
    assert.equal(await total(a), money(2300 + 2100 + 600));
    const ids = (await stored(a, "sfbdi.list.v1")).items.filter((x) => /^Test/.test(x.name)).map((x) => x.id);
    assert.deepEqual(ids, [122]);
  });
  await check("the browser's data cleared: the first screen says the list is the starting one, before anyone goes on", async () => {
    await a.click("#home-btn");
    assert.equal(await visible(a, "#setup-notice"), false);
    await wipe(a);
    await a.reload();
    assert.match(await text(a, "#setup-notice"), /^Setup is not finished on this computer\. No administrator password for the price list is set, and the price list is the starting list dated November 1, 2026, with no later changes\. Tell an administrator before totaling donations\. Until setup is finished, totals use the starting list’s prices\.$/);
    assert.match(await text(a, "#home-list-info"), /^Price list: 120 items/);
    await a.click("#admin-btn");
    assert.match(await text(a, "#login-lead"), /its saved price list is missing: choose a password, then click “Load a backup copy” to get it back\.$/);
    await a.click("#home-btn");
  });
  await check("a saved list that cannot be read is kept aside and said, not silently replaced; the message goes once a list is loaded", async () => {
    await signIn(a);                                            // a password, so the computer is set up
    await a.click("#home-btn");
    await a.evaluate(() => localStorage.setItem("sfbdi.list.v1", "{\"items\":[{\"id\":1,\"name\":\"Broken\"}]}"));
    await a.reload();
    assert.match(await text(a, "#warning"), /^The price list saved on this computer could not be read\. The starting list dated November 1, 2026, is shown instead\./);
    assert.equal(await a.evaluate(() => localStorage.getItem("sfbdi.list.damaged")), "{\"items\":[{\"id\":1,\"name\":\"Broken\"}]}");
    assert.equal(await a.evaluate(() => localStorage.getItem("sfbdi.list.v1")), "{\"items\":[{\"id\":1,\"name\":\"Broken\"}]}", "left where it was");
    await signIn(a);
    assert.equal(await visible(a, "#warning"), true, "signing in repairs nothing");
    await loadBackup(a, { name: "copy.json", buffer: Buffer.from(JSON.stringify({ app: "sfb-donation-inventory", version: 2, listDate: "2026-11-01", items: LIST })) });
    await yes(a);
    assert.equal(await visible(a, "#warning"), false, "a list is saved again, so the message is gone, here and on the volunteers' screens");
    assert.equal((await stored(a, "sfbdi.list.v1")).items.length, 120);
    await a.click("#home-btn");
    await wipe(a);
  });
  await check("what the first version saved is still read: its list (without search words) and its donation", async () => {
    await a.evaluate((seed) => {
      localStorage.setItem("sfbdi.list.v1", JSON.stringify({ items: seed.map((it) => ({ id: it.id, name: it.name, type: "Food", group: "Other", cents: it.id === 1 ? 999 : it.cents, store: it.store })), changed: "2026-12-01" }));
      localStorage.setItem("sfbdi.donation.v1", JSON.stringify([{ id: 1, name: seed[0].name, cents: 999, qty: 2 }]));
      localStorage.setItem("sfbdi.auth.v1", JSON.stringify({ salt: "00", rounds: 2000, hash: "00" }));
    }, LIST);
    await a.reload();
    assert.equal(await visible(a, "#warning"), false);
    assert.match(await text(a, "#home-list-info"), /^Price list: 120 items · last changed December 1, 2026$/);
    assert.match(await text(a, "#resume-info"), /^2 items, \$19\.98/);
    await a.click("#resume-btn");
    await a.fill("#q", "jif");
    assert.match((await rows(a))[0], /^Peanut Butter/, "the starting list's search words are given to the items that are still the same");
    assert.equal(await a.evaluate(() => localStorage.getItem("sfbdi.donation.v1")), null);
    await a.click("#home-btn");
  });
  await check("Help: the steps, and whether this computer is keeping what is saved", async () => {
    await a.click("#help-btn");
    assert.match(await text(a, "#s-help"), /Click Start Donation\./);
    assert.match(await text(a, "#help-computer"), /Saving on this computer: working\./);
    assert.match(await text(a, "#help-computer"), /Last backup copy: never\./);
    assert.doesNotMatch(await text(a, "#s-help"), /reset-password/i, "how to clear the password is not told to everyone");
    await a.click("#help-back");
    assert.equal(await visible(a, "#s-home"), true);
    await a.click("#help-btn");
    await a.click("#help-back2");                               // Back at the bottom of the page too
    assert.equal(await visible(a, "#s-home"), true);
  });
  await ctx.close();
}
{
  const { ctx, page } = await fresh({ clock: true });
  await check("an unattended price list locks itself after 10 minutes", async () => {
    await signIn(page);
    await page.click("#item-add");
    await page.clock.fastForward(9 * 60 * 1000);
    assert.equal(await visible(page, "#s-admin"), true);
    await page.mouse.move(300, 300);                            // still in use
    await page.clock.fastForward(9 * 60 * 1000);
    assert.equal(await visible(page, "#s-admin"), true);
    await page.clock.fastForward(11 * 60 * 1000);
    assert.equal(await visible(page, "#s-home"), true);
    assert.equal(await visible(page, "#edit"), false);
    assert.equal(await text(page, "#home-note"), "The price list was locked after 10 minutes without use.");
    await page.click("#admin-btn");
    assert.equal(await text(page, "#login-title"), "Administrator");
  });
  await check("the lock says what it did not save: a change being typed, a new item being typed", async () => {
    await page.fill("#pw", PASSWORD); await page.click("#login-submit");
    await page.fill("#admin-q", "bread");
    await page.click("#admin-table tbody tr:first-child [data-act=edit]");
    await page.fill("#e-price", "9.99");
    await page.clock.fastForward(11 * 60 * 1000);
    assert.equal(await text(page, "#home-note"), "The price list was locked after 10 minutes without use. The change to “Bread” was not saved.");
    assert.equal((await stored(page, "sfbdi.list.v1")).items.find((x) => x.name === "Bread").cents, cents("Bread"));
    await signIn(page);
    await page.click("#item-add");
    await page.fill("#e-name", "Half typed");
    await page.clock.fastForward(11 * 60 * 1000);
    assert.equal(await text(page, "#home-note"), "The price list was locked after 10 minutes without use. The new item was not saved.");
  });
  await check("the wait after five incorrect passwords counts down to nothing, and then the password works", async () => {
    await page.click("#admin-btn");
    for (let i = 0; i < 5; i++) { await page.fill("#pw", "wrong" + i); await page.click("#login-submit"); }
    assert.equal(await text(page, "#login-error"), "That password is incorrect. Try again in 30 seconds.");
    await page.clock.fastForward(12000);
    assert.equal(await text(page, "#login-error"), "That password is incorrect. Try again in 18 seconds.");
    assert.equal(await page.getAttribute("#login-error", "aria-live"), "off", "read aloud once, not every second");
    await page.clock.fastForward(17000);
    assert.equal(await text(page, "#login-error"), "That password is incorrect. Try again in 1 second.");
    await page.clock.fastForward(1000);
    assert.equal(await text(page, "#login-error"), "You can try again now.", "the wait ends in words, not in an empty line");
    assert.equal(await page.getAttribute("#login-error", "aria-live"), null);
    assert.equal(await page.inputValue("#pw"), "", "the refused password is not left in the box");
    await page.fill("#pw", PASSWORD); await page.click("#login-submit");
    assert.equal(await visible(page, "#s-admin"), true);
    await page.click("#home-btn");
  });
  await check("a window left open overnight: “today at” becomes “yesterday at” without a click", async () => {
    await page.click("#start-btn");
    await add(page, "corn", 2);
    await page.click("#finish-btn");
    assert.match(await text(page, "#finish-list"), /^Finished today at /);
    await page.clock.fastForward(24 * 60 * 60 * 1000);
    assert.match(await text(page, "#finish-list"), /^Finished yesterday at /);
    await page.click("#home-btn");
    assert.match(await text(page, "#home-last-text"), /finished yesterday at /);
    await page.clock.fastForward(24 * 60 * 60 * 1000);
    assert.match(await text(page, "#home-last-text"), /finished \w+ \d+, \d{4} at /);
  });
  await ctx.close();
}
{
  // A browser that keeps nothing (storage blocked): the app works for the donation at hand and says so.
  const profile = newProfile();
  const launch = { viewport: SIZE };
  if (BROWSER === "firefox") launch.firefoxUserPrefs = { "security.fileuri.strict_origin_policy": true };
  const ctx = await engine.launchPersistentContext(profile, launch);
  removeOnClose(ctx, profile);
  const page = person(ctx.pages()[0] || (await ctx.newPage()));
  watch(page);
  await page.addInitScript(() => { const fail = () => { throw new Error("blocked"); }; Storage.prototype.getItem = fail; Storage.prototype.setItem = fail; Storage.prototype.removeItem = fail; });
  await page.goto(file.href);
  await check("a browser that saves nothing: said at the top, and a donation can still be totalled", async () => {
    assert.match(await text(page, "#warning"), /^This browser is not saving anything/);
    assert.equal(await visible(page, "#s-signin"), true, "the sign-in is not kept either: it is asked for");
    await volunteerSignIn(page);
    assert.equal(await visible(page, "#s-home"), true, "signed in for as long as this window is open");
    await page.click("#start-btn");
    await add(page, "corn", 2); await add(page, "corn", 3);
    assert.deepEqual(await lines(page), ["Corn - 15 oz can x5"]);
    await page.click("#finish-btn");
    assert.equal(await text(page, "#finish-total"), money(5 * cents("Corn - 15 oz can")));
    await page.click("#home-btn"); await page.click("#help-btn");
    assert.match(await text(page, "#help-computer"), /Saving on this computer: not working\./);
  });
  await ctx.close();
}

// =====================================================================================================================
// 7. What the mock shift of December 7 found (docs/DECISIONS.md 2026-12-07)
// =====================================================================================================================
/** What the app's second copy (the browser's database) holds for a key: { t, text }, or null. */
const vault = (page, key) => page.evaluate((k) => new Promise((done) => {
  const r = indexedDB.open("sfbdi");
  r.onerror = () => done(null);
  r.onsuccess = () => {
    const db = r.result;
    if (!db.objectStoreNames.contains("kv")) { db.close(); done(null); return; }
    const g = db.transaction("kv").objectStore("kv").get(k);
    g.onsuccess = () => { db.close(); done(g.result || null); };
    g.onerror = () => { db.close(); done(null); };
  };
}), key);
{
  const { ctx, page } = await fresh();
  await check("Help on a new computer says the price list is the starting one, without saying nothing is saved", async () => {
    await page.click("#help-btn");
    assert.match(await text(page, "#help-computer"), /Price list: 120 items, last changed November 1, 2026\. This is the starting list\. No changes to it are saved on this computer\./);
    await page.click("#help-back2");
  });
  await check("a finished donation opened again and changed says which total the new one replaces", async () => {
    await page.click("#start-btn");
    await add(page, "bread", 2);
    await page.click("#finish-btn");
    const first = await text(page, "#finish-total");
    await page.click("#finish-back");
    await add(page, "corn", 1);
    await page.click("#finish-btn");
    assert.equal(await text(page, "#finish-total"), money(2 * cents("Bread") + cents("Corn - 15 oz can")));
    assert.match(await text(page, "#finish-record"), new RegExp("^Record this total in the donation log\\. It replaces the earlier total, \\" + first + "\\.$"));
    assert.equal(await text(page, "#finish-title"), "Donation total", "changed and finished again: a new total to record");
    await page.reload();                                       // kept with the donation
    await page.click("#home-last-show");
    assert.equal(await text(page, "#finish-title"), "Last donation");
    assert.match(await text(page, "#finish-record"), /^This donation was finished earlier and corrected\. The donation log should show \$[\d.,]+, not \$[\d.,]+\.$/);
    await page.click("#again-btn");
  });
  await check("when nothing begins with what was typed, the list is headed “Products for …”, not “No product begins with …”", async () => {
    await page.fill("#q", "jelly");
    assert.equal(await text(page, "#results .results-note >> nth=0"), "Products for “jelly”:");
    assert.match((await rows(page))[0], /^Jam/);
    await page.fill("#q", "");
  });
  await check("Esc on a line's button gives the keyboard back to the product box; Erase asked by keyboard and refused stays on Erase", async () => {
    await add(page, "tuna", 2);
    await page.focus("#lines li:first-child [data-act=plus]");
    await page.keyboard.press("Escape");
    assert.equal(await focusId(page), "q");
    await page.focus("#cancel-btn");
    await page.keyboard.press("Enter");
    assert.equal(await text(page, "#ask-title"), "Erase all entries?");
    await page.keyboard.press("Escape");
    assert.equal(await focusId(page), "cancel-btn", "a keyboard user is not sent to the other end of the page");
    assert.equal((await lines(page)).length, 1);
    await page.click("#cancel-btn");
    await no(page);
    assert.equal(await focusId(page), "q", "with the mouse, the next key typed belongs to the box");
  });
  await check("a question is announced with its title and its text; a link is easier to hit than its letters", async () => {
    assert.equal(await page.getAttribute("#ask", "aria-labelledby"), "ask-title");
    assert.equal(await page.getAttribute("#ask", "aria-describedby"), "ask-text");
    await page.click("#lines li:first-child [data-act=remove]");
    const hit = await page.evaluate(() => { const b = document.getElementById("undo-btn"), r = b.getBoundingClientRect(); return [document.elementFromPoint(r.left + r.width / 2, r.top - 3) === b, document.elementFromPoint(r.left + r.width / 2, r.bottom + 3) === b]; });
    assert.deepEqual(hit, [true, true], "3 px above and below the word still press it");
    await page.click("#undo-btn");
  });
  await check("a short window (a zoomed page): the quantity box and Add are in view as soon as a product is chosen", async () => {
    for (const size of [{ width: 683, height: 315 }, { width: 455, height: 210 }]) {       // 1366 x 630 at 200% and 300%
      await page.setViewportSize(size);
      await choose(page, "bread");
      assert.equal(await visible(page, "#pick"), true);
      assert.equal(await inWindow(page, "#qty"), true, "the quantity box at " + size.width + " x " + size.height);
      assert.equal(await page.evaluate(() => document.getElementById("qty").getBoundingClientRect().top >= document.getElementById("total-bar").getBoundingClientRect().bottom), true, "and not under the total bar");
      assert.equal(await inWindow(page, "#add-btn"), true, "Add at " + size.width + " x " + size.height);
      await page.keyboard.type("1");
      assert.equal(await inWindow(page, "#qty"), true, "and while typing");
      await page.keyboard.press("Enter");
    }
    await page.setViewportSize(SIZE);
    assert.equal((await lines(page)).find((l) => /^Bread/.test(l)), "Bread x2");
  });
  await check("Windows high contrast: the row Enter chooses is still marked", async () => {
    await page.emulateMedia({ forcedColors: "active" });
    if (await page.evaluate(() => matchMedia("(forced-colors: active)").matches)) {
      await page.fill("#q", "c");
      await page.keyboard.press("ArrowDown");
      const [on, off] = await page.evaluate(() => [".result.active", ".result:not(.active)"].map((s) => { const c = getComputedStyle(document.querySelector(s)); return c.outlineStyle + " " + c.outlineWidth; }));
      assert.equal(on, "solid 2px");
      assert.notEqual(off, on);
      await page.fill("#q", "");
      await page.click("#cancel-btn");                         // a question: its frame is drawn, so it does not melt into the page behind it
      assert.equal(await page.evaluate(() => { const c = getComputedStyle(document.getElementById("ask")); return c.borderTopStyle + " " + c.borderTopWidth; }), "solid 2px");
      await no(page);
    }
    await page.emulateMedia({ forcedColors: "none" });
  });
  await check("a second copy of everything saved is written at once, and brings back what the browser's own storage lost", async () => {
    const don = await stored(page, "sfbdi.donation.v2");
    let copy = null;
    for (let i = 0; i < 50 && !(copy && copy.text === JSON.stringify(don)); i++) { if (i) await page.waitForTimeout(100); copy = await vault(page, "sfbdi.donation.v2"); }
    assert.equal(copy.text, JSON.stringify(don), "the donation, as it stands, is in the second copy");
    assert.equal(copy.t, await page.evaluate(() => Number(localStorage.getItem("sfbdi.at.sfbdi.donation.v2"))), "with the time kept beside the first one");
    const before = await lines(page);
    await page.evaluate(() => localStorage.clear());           // a power cut: the browser had not written its storage to the disk yet
    await page.reload();
    await page.waitForFunction(() => !document.getElementById("resume-btn").hidden);
    await page.click("#resume-btn");
    assert.deepEqual(await lines(page), before, "the donation is back, line for line");
    assert.deepEqual(await stored(page, "sfbdi.donation.v2"), don);
    // the other way round: what the browser's storage holds with a later time is never replaced by the copy
    await page.evaluate(() => {
      const d = JSON.parse(localStorage.getItem("sfbdi.donation.v2"));
      d.lines = d.lines.slice(0, 1);
      localStorage.setItem("sfbdi.donation.v2", JSON.stringify(d));
      localStorage.setItem("sfbdi.at.sfbdi.donation.v2", String(Date.now() + 5));
    });
    await page.reload();
    await page.waitForTimeout(600);
    await page.click("#resume-btn");
    assert.equal((await lines(page)).length, 1);
    // a donation that was erased stays erased: the copy holds the erasing too
    await page.click("#cancel-btn"); await yes(page);
    let gone = null;
    for (let i = 0; i < 50 && !(gone && gone.text === null); i++) { if (i) await page.waitForTimeout(100); gone = await vault(page, "sfbdi.donation.v2"); }
    assert.equal(gone.text, null);
    await page.evaluate((d) => { localStorage.setItem("sfbdi.donation.v2", JSON.stringify(d)); localStorage.setItem("sfbdi.at.sfbdi.donation.v2", "1"); }, don);   // the erasing was lost with the power
    await page.reload();
    await page.waitForFunction(() => localStorage.getItem("sfbdi.donation.v2") === null);
    assert.equal(await visible(page, "#resume-btn"), false);
  });
  await ctx.close();
}
{
  const { ctx, page: a } = await fresh();
  const b = person(await ctx.newPage());
  watch(b);
  await b.goto(file.href);
  await check("two windows: a product chosen for a donation another window erased is never added to that window's new donation", async () => {
    await a.click("#start-btn");
    await add(a, "corn", 2);
    await choose(a, "tuna");
    await a.keyboard.type("1");                                  // chosen, the quantity typed, Add not pressed
    await b.waitForFunction(() => !document.getElementById("resume-btn").hidden);
    await b.click("#start-btn");
    assert.equal(await text(b, "#ask-title"), "Start a new donation?");
    await yes(b);
    await add(b, "bread", 1);
    await a.waitForFunction(() => /another window/.test(document.getElementById("added").textContent));
    assert.equal(await text(a, "#added"), "A new donation was started in another window. This screen now shows that donation.");
    assert.equal(await visible(a, "#pick"), false, "the product chosen for the erased donation is dropped");
    assert.equal(await a.inputValue("#q"), "");
    assert.deepEqual(await lines(a), ["Bread x1"]);
    await a.keyboard.press("Enter");
    await a.keyboard.type("1");
    await a.keyboard.press("Enter");
    assert.deepEqual(await lines(b), ["Bread x1"], "nothing from the first window went into it");
    assert.equal(await total(b), money(cents("Bread")));
    await a.fill("#q", "");
    // the same donation changed in the other window (a line added) keeps the product that was chosen here
    await choose(a, "tuna");
    await add(b, "corn", 1);
    await a.waitForFunction(() => document.querySelectorAll("#lines li").length === 2);
    assert.equal(await visible(a, "#pick"), true);
    assert.match(await text(a, "#added"), /^A new donation was started in another window\./, "the note stays until this window adds something");
    await a.keyboard.type("1");
    await a.keyboard.press("Enter");
    assert.match(await text(a, "#added"), /^Added 1 × Tuna/);
    assert.equal((await lines(a)).length, 3);
  });
  await check("two windows: an item changed in one while its Change box is open in the other is said before it is replaced", async () => {
    await a.click("#home-btn");
    await signIn(a);
    await b.click("#home-btn");
    await signIn(b);
    await b.fill("#admin-q", "bread");
    await b.click("#admin-table tbody tr:first-child [data-act=edit]");
    await a.fill("#admin-q", "bread");
    await a.click("#admin-table tbody tr:first-child [data-act=edit]");
    await a.fill("#e-price", "2.00");
    await a.click("#edit button[type=submit]");
    await b.fill("#e-price", "2.50");
    await b.click("#edit button[type=submit]");
    assert.equal(await text(b, "#e-name-error"), "This item was changed in another window. It is now “Bread” at $2.00. Click “Save” again to replace it.");
    await b.fill("#e-name", "Bread ");                         // typing in the description does not take the note away
    assert.equal(await text(b, "#e-name-error"), "This item was changed in another window. It is now “Bread” at $2.00. Click “Save” again to replace it.");
    assert.equal((await stored(b, "sfbdi.list.v1")).items.find((x) => x.name === "Bread").cents, 200, "not replaced without a word");
    await b.click("#edit button[type=submit]");
    assert.equal((await stored(b, "sfbdi.list.v1")).items.find((x) => x.name === "Bread").cents, 250);
    await a.waitForFunction(() => document.getElementById("admin-status").textContent === "");   // the other window's line about its own save no longer stands
  });
  await ctx.close();
}

// =====================================================================================================================
// 8. What the second round of the mock shift found (docs/DECISIONS.md 2026-12-08)
// =====================================================================================================================
{
  const { ctx, page } = await fresh();
  const KEYD = "sfbdi.donation.v2", LOG = " If that total is in the donation log, correct the log.";
  let first = 0;
  await check("looking into a finished donation changes nothing: it is still the last donation, on Home and after the window is closed", async () => {
    await page.click("#start-btn");
    await add(page, "bread", 2); await add(page, "corn", 1);
    await page.click("#finish-btn");
    first = 2 * cents("Bread") + cents("Corn - 15 oz can");
    assert.equal(await text(page, "#finish-title"), "Donation total");
    assert.equal(await text(page, "#finish-back"), "← Change this donation");
    const was = await stored(page, KEYD);
    await page.click("#finish-back");                          // only to look
    assert.match(await text(page, "#don-note"), new RegExp("^This donation was finished today at \\d+:\\d\\d [AP]M\\. Its total was \\" + money(first) + "\\. If you change it, click “Finish” again for the new total\\.$"));
    assert.equal(await inWindow(page, "#don-note"), true);
    assert.deepEqual(await stored(page, KEYD), was, "looking writes nothing");
    await shot(page, "30-finished-opened");
    await page.click("#home-btn");
    assert.equal(await visible(page, "#resume-btn"), false, "it is not a donation in progress");
    assert.match(await text(page, "#home-last-text"), new RegExp("^Last donation: \\" + money(first) + ", finished today at "));
    await page.reload();
    assert.equal(await visible(page, "#resume-btn"), false);
    assert.match(await text(page, "#home-last-text"), new RegExp("^Last donation: \\" + money(first) + ", finished today at "));
    assert.deepEqual(await stored(page, KEYD), was);
  });
  await check("the first change makes it a donation in progress and says what its total was; Undo makes it the finished one again", async () => {
    await page.click("#home-last-show");
    assert.equal(await text(page, "#finish-title"), "Last donation");
    await page.click("#finish-back");
    await add(page, "tuna", 1);
    const CHANGED = new RegExp("^This donation was finished today at \\d+:\\d\\d [AP]M with a total of \\" + money(first) + " and changed afterward\\. Click “Finish” for the new total\\.$");
    assert.match(await text(page, "#don-note"), CHANGED);
    let d = await stored(page, KEYD);
    assert.equal(d.finished, null);
    assert.equal(d.was.cents, first);
    await shot(page, "31-finished-changed");
    await page.click("#undo-btn");
    assert.match(await text(page, "#don-note"), /^This donation was finished today at .*\. Its total was /);
    assert.equal(await visible(page, "#don-last"), false, "it is the last donation again: no other one is offered beside it");
    d = await stored(page, KEYD);
    assert.ok(d.finished, "finished again, at the time it was finished");
    assert.equal(d.was, undefined);
    assert.equal(d.lines.length, 2);
    await page.click("#home-btn");
    assert.equal(await visible(page, "#resume-btn"), false);
    await page.click("#home-last-show");
    await page.click("#finish-back");
    await page.click("#lines li:first-child [data-act=plus]");  // changed for good this time
    assert.match(await text(page, "#don-note"), CHANGED);
    await page.click("#home-btn");
    assert.equal(await visible(page, "#resume-btn"), true);
    const now = first + cents("Corn - 15 oz can");
    assert.match(await text(page, "#resume-info"), new RegExp("^4 items, \\" + money(now) + ", last changed today at \\d+:\\d\\d [AP]M\\. It was finished today at \\d+:\\d\\d [AP]M with a total of \\" + money(first) + " and changed afterward\\.$"));
    assert.equal(await visible(page, "#home-last"), false, "no other donation is called the last one meanwhile");
    await page.click("#start-btn");
    assert.equal(await text(page, "#ask-title"), "Start a new donation?");
    assert.match(await text(page, "#ask-text"), new RegExp("^The donation in progress \\(4 items, \\" + money(now) + "\\) will be erased\\.\\nIt was finished today at \\d+:\\d\\d [AP]M with a total of \\" + money(first) + " and changed afterward\\. If that total is in the donation log, correct the log\\.$"));
    await no(page);
    await page.reload();                                       // closing the window keeps it as it stands
    assert.equal(await visible(page, "#resume-btn"), true);
    await page.click("#resume-btn");
    assert.match(await text(page, "#don-note"), CHANGED);
  });
  await check("erasing or emptying a donation that was finished once says which total may be in the log", async () => {
    const FIN = "It was finished today at \\d+:\\d\\d [AP]M with a total of \\" + money(first) + "\\. If that total is in the donation log, correct the log\\.";
    await page.click("#cancel-btn");
    assert.match(await text(page, "#ask-text"), new RegExp("^This donation’s 4 items \\(\\$[\\d.]+\\) will be erased\\.\\nThis cannot be undone\\.\\n" + FIN + "$"));
    await no(page);
    while ((await lines(page)).length) await page.click("#lines li:first-child [data-act=remove]");
    await page.click("#home-btn");                             // emptied, but its first total may be in the log: it is not dropped silently
    assert.equal(await visible(page, "#resume-btn"), true);
    assert.match(await text(page, "#resume-info"), /^0 items, \$0\.00, last changed today at .* and changed afterward\.$/);
    await page.click("#resume-btn");
    await page.click("#finish-btn");
    assert.equal(await text(page, "#ask-title"), "End this donation?");
    assert.match(await text(page, "#ask-text"), new RegExp("^Everything in it was removed\\. " + FIN + "$"));
    await yes(page);
    assert.equal(await visible(page, "#s-home"), true);
    assert.match(await text(page, "#home-note"), new RegExp("^That donation was ended with nothing in it\\. " + FIN + "$"));
    assert.equal(await stored(page, KEYD), null);
    assert.equal(await visible(page, "#resume-btn"), false);
    // the same from "Erase all entries"
    await page.click("#start-btn");
    await add(page, "bread", 1);
    await page.click("#finish-btn");
    await page.click("#finish-back");
    await page.click("#lines li:first-child [data-act=plus]");
    await page.click("#cancel-btn");
    await yes(page);
    assert.match(await text(page, "#home-note"), new RegExp("^All entries for that donation were erased\\. It was finished today at \\d+:\\d\\d [AP]M with a total of \\" + money(cents("Bread")) + "\\. If that total is in the donation log, correct the log\\.$"));
  });
  await check("the hint about − is given only when the product has a line; − pressed down to 1 by keyboard stays on −", async () => {
    const WHOLE = "Type a whole number from 1 to 9,999.";
    await page.click("#start-btn");
    await choose(page, "bread");
    await page.fill("#qty", "-1");
    assert.equal(await text(page, "#qty-error"), WHOLE, "no line to lower yet");
    await page.fill("#qty", "2");
    await page.keyboard.press("Enter");
    await choose(page, "bread");
    await page.fill("#qty", "-1");
    assert.equal(await text(page, "#qty-error"), WHOLE + " To lower a quantity, click − on the product’s line.");
    await page.keyboard.press("Escape");
    await page.focus("#lines li:first-child [data-act=minus]");
    await page.keyboard.press("Enter");
    assert.deepEqual(await lines(page), ["Bread x1"]);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("data-act")), "minus", "− is at its limit: the keyboard stays on it, on the line, not in the product box");
    await page.keyboard.press("Enter");
    assert.deepEqual(await lines(page), ["Bread x1"], "pressed once too often: still 1");
    await page.focus("#lines li:first-child [data-act=plus]");
    await page.keyboard.press("Enter");
    assert.deepEqual(await lines(page), ["Bread x2"]);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("data-act")), "plus");
  });
  await check("a zoomed page (150%, 200%, 300%): no list under an empty box, the list is in view while typing, the product’s name and price stay in view with Quantity and Add", async () => {
    const under = (sel) => page.evaluate((s) => document.querySelector(s).getBoundingClientRect().top >= document.getElementById("total-bar").getBoundingClientRect().bottom - 0.5, sel);
    for (const size of [{ width: 911, height: 420 }, { width: 683, height: 315 }, { width: 455, height: 210 }]) {
      const at = " at " + size.width + " x " + size.height;
      await page.setViewportSize(size);
      await page.fill("#q", "");
      assert.deepEqual(await rows(page), [], "one column: the whole list is not laid under an empty box" + at);
      assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("results")).overscrollBehaviorY), "auto", "the wheel moves the page when the list is at its end" + at);
      await page.keyboard.type("c");
      assert.ok((await rows(page)).length > 10);
      assert.equal(await inWindow(page, "#q"), true, "the box" + at);
      assert.equal(await under("#q"), true, "not under the total bar" + at);
      assert.equal(await page.evaluate(() => document.querySelector("#results .result").getBoundingClientRect().top < window.innerHeight), true, "the first product" + at);
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      assert.equal(await inWindow(page, "#qty"), true, "the quantity box" + at);
      assert.equal(await under("#qty"), true);
      assert.equal(await inWindow(page, "#add-btn"), true, "Add" + at);
      if (size.height >= 315) {
        assert.equal(await inWindow(page, "#pick-name"), true, "the chosen product’s name" + at);
        assert.equal(await under("#pick-name"), true, "and not under the total bar" + at);
        assert.equal(await inWindow(page, "#pick-price"), true, "its price" + at);
      }
      await page.keyboard.type("2.5");
      assert.equal(await inWindow(page, "#qty-error"), true, "what is said about the quantity" + at);
      assert.equal(await inWindow(page, "#qty"), true);
      if (size.width === 683) await shot(page, "32-zoom-200");
      await page.keyboard.press("Escape");
      // a product that is already in the donation: the note about it is under Quantity and Add, and does not push the name out of view
      await choose(page, "bread");
      assert.equal(await text(page, "#pick-name"), "Bread");
      assert.match(await text(page, "#pick-have"), /^Already in this donation: 2\./);
      assert.equal(await inWindow(page, "#qty"), true, "the quantity box, product already added" + at);
      assert.equal(await inWindow(page, "#add-btn"), true, "Add, product already added" + at);
      if (size.height >= 315) {
        assert.equal(await inWindow(page, "#pick-name"), true, "the name of a product already added" + at);
        assert.equal(await under("#pick-name"), true, "and not under the total bar" + at);
      }
      if (size.height >= 420) assert.equal(await inWindow(page, "#pick-have"), true, "the note" + at);
      if (size.width === 683) await shot(page, "33-zoom-200-already");
      await page.keyboard.press("Escape");
      await page.fill("#q", "");
    }
    await page.setViewportSize(SIZE);
    await page.fill("#q", "");
    await page.waitForTimeout(300);                              // the page hears of its new size a moment later
    assert.deepEqual(await rows(page), [], "two columns: an empty box lists nothing either");
    await page.keyboard.type("c");
    assert.ok((await rows(page)).length > 10, "two columns: typing shows the list beside the box");
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("results")).overscrollBehaviorY), "contain");
    await page.fill("#q", "");
    assert.deepEqual(await lines(page), ["Bread x2"], "nothing was added on the way");
  });
  await check("a double-click on Add leaves the keyboard in the product box", async () => {
    await choose(page, "corn");
    await page.fill("#qty", "1");
    await page.dblclick("#add-btn");
    assert.equal(await visible(page, "#pick"), false);
    assert.equal(await focusId(page), "q");
    await page.keyboard.type("tu");
    assert.equal(await page.inputValue("#q"), "tu");
    await page.fill("#q", "");
  });
  await check("one value the browser could not save: the warning says which, and goes when it is saved after all", async () => {
    await page.evaluate(() => { const set = Storage.prototype.setItem; window.putBack = () => { Storage.prototype.setItem = set; }; Storage.prototype.setItem = function (k, v) { if (k === "sfbdi.donation.v2") throw new Error("full"); return set.call(this, k, v); }; });
    await add(page, "milk", 1);
    assert.equal(await text(page, "#warning"), "This browser could not save the donation. It will be lost when this window is closed. Write down its total, then tell an administrator.");
    assert.equal((await lines(page)).length, 3, "the donation goes on in this window");
    await page.click("#home-btn"); await page.click("#help-btn");       // Help says the same, not "Nothing is kept"
    assert.match(await text(page, "#help-computer"), /Saving on this computer: not working for the donation\. It will be lost when this window is closed\. No change to the price list has failed to save\.\n/);
    await page.click("#help-back"); await page.click("#resume-btn");
    await page.evaluate(() => window.putBack());
    await add(page, "milk", 1);
    assert.equal(await visible(page, "#warning"), false);
    assert.equal((await stored(page, "sfbdi.donation.v2")).lines.length, 3);
    await page.click("#finish-btn");
    await page.click("#home-btn");
    await signIn(page);
    await page.evaluate(() => { const set = Storage.prototype.setItem; window.putBack = () => { Storage.prototype.setItem = set; }; Storage.prototype.setItem = function (k, v) { if (k === "sfbdi.list.v1") throw new Error("full"); return set.call(this, k, v); }; });
    await page.fill("#admin-q", "bread");
    await page.click("#admin-table tbody tr:first-child [data-act=edit]");
    await page.fill("#e-price", "1.75");
    await page.click("#edit button[type=submit]");
    assert.equal(await text(page, "#warning"), "This browser could not save the last change to the price list or its password. It will be lost when this window is closed. Save a backup copy, then tell an administrator.");
    // the line under Find does not say "Saved" beside that warning
    assert.match(await text(page, "#admin-status"), /^Changed “Bread” to \$1\.75 in this window only\. This browser could not save it\./);
    assert.equal(await page.getAttribute("#admin-status", "class"), "error");
    await page.click("#guide-btn");
    assert.match(await text(page, "#guide-computer"), /Saving on this computer: not working for the last change to the price list or its password\. It will be lost when this window is closed\. No donation has failed to save\.\n/);
    await page.click("#guide-back");
    await page.evaluate(() => window.putBack());
    await page.click("#admin-table tbody tr:first-child [data-act=edit]");
    await page.fill("#e-price", "1.80");
    await page.click("#edit button[type=submit]");
    assert.equal(await visible(page, "#warning"), false);
    assert.match(await text(page, "#admin-status"), /^Saved “Bread” at \$1\.80\./);
    assert.equal(await page.getAttribute("#admin-status", "class"), "added");
    assert.equal((await stored(page, "sfbdi.list.v1")).items.find((x) => x.name === "Bread").cents, 180);
  });
  await check("after the whole list is replaced, Find is empty and has the keyboard", async () => {
    await page.fill("#admin-q", "bread");
    await download(page, async () => { await page.click("#list-reset"); await yes(page); });
    assert.equal(await page.inputValue("#admin-q"), "");
    assert.equal(await focusId(page), "admin-q");
    assert.equal(await page.locator("#admin-table tbody tr").count(), 120);
    await page.fill("#admin-q", "corn");
    await page.click("#list-undo");
    await yes(page);
    assert.equal(await page.inputValue("#admin-q"), "");
    assert.equal(await focusId(page), "admin-q");
    assert.equal((await stored(page, "sfbdi.list.v1")).items.find((x) => x.name === "Bread").cents, 180);
    // a backup copy loaded: the same, by mouse and by keyboard
    const copy = await download(page, () => page.click("#list-backup"));
    for (const how of ["mouse", "keyboard"]) {
      await page.fill("#admin-q", "corn");
      await loadBackup(page, { name: copy.name, buffer: readFileSync(copy.path) });
      if (how === "mouse") await yes(page); else { await page.focus("#ask-yes"); await page.keyboard.press("Enter"); }
      await page.waitForFunction(() => /^Loaded the backup copy/.test(document.getElementById("admin-status").textContent));
      assert.equal(await page.inputValue("#admin-q"), "", how);
      assert.equal(await focusId(page), "admin-q", how);
      await page.keyboard.type("milk");
      assert.equal(await page.inputValue("#admin-q"), "milk", "what is typed next goes to Find, " + how);
      await page.fill("#admin-q", "");
    }
  });
  await check("the password screen says when the password was set; “No, keep it” by mouse leaves the box taking keys; Help says how to correct a finished donation", async () => {
    await page.click("#home-btn");
    if (await visible(page, "#ask")) await no(page);
    await page.click("#admin-btn");
    assert.match(await text(page, "#login-lead"), /^Type the administrator password to change or print the price list\. The password was set today at \d+:\d\d [AP]M\.$/);
    await page.fill("#pw", "#reset-password");
    await page.click("#login-submit");
    assert.equal(await text(page, "#ask-title"), "Clear the administrator password?");
    await no(page);
    await page.keyboard.type("abc");
    assert.equal(await page.inputValue("#pw"), "abc", "what is typed next goes into the password box");
    await page.fill("#pw", "");
    await page.click("#home-btn");
    await page.click("#help-btn");
    const help = await text(page, "#s-help");
    assert.match(help, /To correct a finished donation, click ← Change this donation on its total screen\. From the Home screen, click Show it again first\. Make the correction, click Finish, and correct the total in the donation log\. After a product is added to the next donation, the earlier donation can be corrected only in the donation log\./);
    assert.ok(!/finish it first/.test(help), "Help does not promise what the app cannot do");
    assert.match(help, /Closing the window does not lose a donation\. Open the app again and click Continue the donation in progress\./);
    await page.click("#help-back2");
  });
  await check("printing: a long donation prints its total once, at the end; the instructions’ numbered steps are not split across pages", async () => {
    await page.click("#start-btn");
    const names = LIST.slice(0, 40).map((it) => it.name);
    await page.evaluate((ns) => {
      const d = JSON.parse(localStorage.getItem("sfbdi.donation.v2")), list = JSON.parse(localStorage.getItem("sfbdi.list.v1")).items;
      d.lines = ns.map((n, i) => { const it = list.find((x) => x.name === n); return { key: i + 1, id: it.id, name: it.name, cents: it.cents, qty: 2 }; });
      localStorage.setItem("sfbdi.donation.v2", JSON.stringify(d));
      localStorage.setItem("sfbdi.at.sfbdi.donation.v2", String(Date.now() + 5));
    }, names);
    await page.reload();
    await page.click("#resume-btn");
    assert.equal((await lines(page)).length, 40);
    await page.click("#finish-btn");
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await page.emulateMedia({ media: "print" });
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#print-area tfoot")).display), "table-row-group", "not a footer group, which is printed again at the bottom of every page");
    if (BROWSER === "chromium") {
      const pdf = await page.pdf({ format: "Letter", margin: { top: "0.5in", bottom: "0.5in", left: "0.5in", right: "0.5in" } });
      assert.ok((pdf.toString("latin1").match(/\/Type\s*\/Page\b(?!s)/g) || []).length >= 2, "40 lines take more than one page");
      await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    }
    await page.emulateMedia({ media: null });
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await page.click("#home-btn");
    await signIn(page);
    await page.click("#guide-btn");
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await page.emulateMedia({ media: "print" });
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#print-area ol")).breakInside), "avoid");
    if (BROWSER === "chromium") {
      const pdf = await page.pdf({ format: "Letter", margin: { top: "0.5in", bottom: "0.5in", left: "0.5in", right: "0.5in" } });
      assert.equal((pdf.toString("latin1").match(/\/Type\s*\/Page\b(?!s)/g) || []).length, 2, "the instructions print on two pages");
      await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    }
    await page.emulateMedia({ media: null });
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await page.click("#guide-back");
    await page.click("#home-btn");
    if (await visible(page, "#ask")) await no(page);
  });
  await ctx.close();
}
{
  const { ctx, page: a } = await fresh();
  const b = person(await ctx.newPage());
  watch(b);
  await b.goto(file.href);
  const noted = (p, id, re) => p.waitForFunction(([i, r]) => new RegExp(r).test(document.getElementById(i).textContent), [id, re]);
  await check("two windows: Finish in one while a product is chosen in the other shows the total there and says the product was not added", async () => {
    await a.click("#start-btn");
    await add(a, "corn", 2);
    await choose(a, "tuna");
    await a.keyboard.type("3");
    await b.waitForFunction(() => !document.getElementById("resume-btn").hidden);
    await b.click("#resume-btn");
    await b.click("#finish-btn");
    await a.waitForSelector("#s-finish:not([hidden])");
    assert.equal(await text(a, "#finish-title"), "Last donation");
    assert.equal(await text(a, "#finish-note"), "This donation was finished in another window. “Tuna 5 oz can” was chosen here but not added to it.");
    assert.equal(await text(a, "#finish-total"), money(2 * cents("Corn - 15 oz can")));
    await a.click("#finish-back");
    await a.click("#home-btn");
    await a.click("#home-last-show");
    assert.equal(await visible(a, "#finish-note"), false, "said once, not every time the total is shown");
  });
  await check("two windows: a finished donation being looked at in one while the other starts a new one or changes it", async () => {
    await a.click("#finish-back");                             // a looks into the finished donation
    await choose(a, "bread");
    await b.click("#finish-back");
    await b.click("#lines li:first-child [data-act=plus]");    // b changes it
    await noted(a, "don-note", "changed afterward");
    assert.equal(await visible(a, "#pick"), true, "the same donation: the product chosen here stays chosen");
    assert.deepEqual(await lines(a), ["Corn - 15 oz can x3"]);
    await b.click("#undo-btn");                                // b takes the change back: finished again, and a stays where it is
    await noted(a, "don-note", "Its total was");
    assert.equal(await visible(a, "#s-donation"), true, "nobody clicked Finish: this window is not sent to the total screen");
    assert.equal(await visible(a, "#pick"), true);
    assert.deepEqual(await lines(a), ["Corn - 15 oz can x2"]);
    await b.click("#lines li:first-child [data-act=plus]");    // and changes it again
    await noted(a, "don-note", "changed afterward");
    await b.click("#finish-btn");                              // b finishes it again
    await a.waitForSelector("#s-finish:not([hidden])");
    assert.equal(await text(a, "#finish-note"), "This donation was finished in another window. “Bread” was chosen here but not added to it.");
    assert.match(await text(a, "#finish-record"), /^This donation was finished earlier and corrected\. The donation log should show \$[\d.,]+, not \$[\d.,]+\.$/);
    await a.click("#finish-back");                             // a looks into it again
    await b.click("#again-btn");                               // b starts the next donation
    await add(b, "milk", 1);
    await noted(a, "added", "another window");
    assert.equal(await text(a, "#added"), "A new donation was started in another window. This screen now shows that donation.");
    assert.equal(await visible(a, "#don-note"), false);
    assert.equal((await lines(a)).length, 1);
    assert.match((await lines(a))[0], /^Milk/);
  });
  await check("two windows: a donation erased or closed in the other window is said on the first screen", async () => {
    await b.click("#cancel-btn");
    await yes(b);
    await a.waitForSelector("#s-home:not([hidden])");
    assert.equal(await text(a, "#home-note"), "The donation was erased in another window.");
    await a.click("#start-btn");                               // a: a new, empty donation
    await b.click("#start-btn");                               // b: another one in its place, also empty
    await noted(a, "added", "another window");
    await a.click("#home-btn");                                // nothing in it: Home closes it
    await b.waitForSelector("#s-home:not([hidden])");
    assert.equal(await text(b, "#home-note"), "The donation was closed in another window.");
  });
  await check("two windows: a product chosen in one and deleted or renamed in the other is said, and is not added", async () => {
    await a.click("#start-btn");
    await add(a, "corn", 1);
    await choose(a, "wipes");
    await signIn(b);
    await b.fill("#admin-q", "wipes");
    await b.click("#admin-table tbody tr:first-child [data-act=edit]");
    await b.fill("#e-price", "9.99");
    await b.click("#edit button[type=submit]");                // only its price: the product stays chosen, at the new price
    await a.waitForFunction(() => document.getElementById("pick-price").textContent === "$9.99 each");
    assert.equal(await visible(a, "#pick"), true);
    await b.click("#admin-table tbody tr:first-child [data-act=edit]");
    await b.fill("#e-name", "Baby wipes");
    await b.click("#edit button[type=submit]");
    await noted(a, "added", "another window");
    assert.equal(await text(a, "#added"), "“Wipes” was changed in the price list in another window. Choose it again.");
    assert.equal(await visible(a, "#pick"), false);
    await choose(a, "baby wipes");
    assert.equal(await text(a, "#pick-name"), "Baby wipes");
    await b.fill("#admin-q", "baby wipes");
    await b.click("#admin-table tbody tr:first-child [data-act=delete]");
    await yes(b);
    await noted(a, "added", "deleted");
    assert.equal(await text(a, "#added"), "“Baby wipes” was deleted from the price list in another window. Choose another product.");
    assert.equal(await visible(a, "#pick"), false);
    await a.keyboard.press("Enter");
    await a.keyboard.type("1");
    await a.keyboard.press("Enter");
    assert.deepEqual(await lines(a), ["Corn - 15 oz can x1"], "nothing of it was added");
  });
  await ctx.close();
}

// =====================================================================================================================
// 9. What the third round of the mock shift found (docs/DECISIONS.md 2026-12-08)
// =====================================================================================================================
{
  const { ctx, page } = await fresh({ clock: true });
  const KEYD = "sfbdi.donation.v2", EARLIER = "This donation was finished earlier. Record its total only if it is not in the donation log yet.";
  await check("changed and changed back, then Finish: it is still the donation that was finished, and a later correction names the time of the total in the log", async () => {
    await page.click("#start-btn");
    await add(page, "bread", 2); await add(page, "corn", 1);
    await page.click("#finish-btn");
    const first = 2 * cents("Bread") + cents("Corn - 15 oz can");
    const at = /^Finished today at (\d+:\d\d [AP]M)/.exec(await text(page, "#finish-list"))[1], was = await stored(page, KEYD);
    await page.clock.fastForward(3 * 60 * 1000);
    await page.click("#finish-back");
    await page.click("#lines li:first-child [data-act=plus]");   // a slip, and put back
    await page.click("#lines li:first-child [data-act=minus]");
    assert.equal(await text(page, "#don-note"), "This donation was finished today at " + at + ". Its total was " + money(first) + ". If you change it, click “Finish” again for the new total.", "the total it was finished with: it is that finished donation again");
    await page.click("#finish-btn");
    assert.equal(await text(page, "#finish-title"), "Last donation", "the same total: not a new one to record");
    assert.equal(await text(page, "#finish-record"), EARLIER);
    assert.equal(await text(page, "#finish-total"), money(first));
    assert.match(await text(page, "#finish-list"), new RegExp("^Finished today at " + at + " "), "finished when it was finished");
    let d = await stored(page, KEYD);
    assert.equal(d.finished, was.finished);
    assert.equal(d.was, undefined);
    await page.click("#home-btn");
    assert.equal(await visible(page, "#resume-btn"), false);
    await page.clock.fastForward(2 * 60 * 1000);
    await page.click("#home-last-show");
    await page.click("#finish-back");
    await page.click("#lines li:last-child [data-act=remove]");   // a real correction
    await page.click("#finish-btn");
    assert.equal(await text(page, "#finish-title"), "Donation total");
    assert.equal(await text(page, "#finish-record"), "Record this total in the donation log. It replaces the earlier total, " + money(first) + ".");
    // shown again beside the next donation, it still says which total it replaces
    await page.click("#again-btn");
    await add(page, "milk", 1);
    await page.click("#don-last-show");
    assert.equal(await text(page, "#finish-title"), "Last donation");
    assert.equal(await text(page, "#finish-record"), "This donation was finished earlier and corrected. The donation log should show " + (await text(page, "#finish-total")) + ", not " + money(first) + ".");
    assert.equal(await visible(page, "#finish-only") && (await text(page, "#finish-only")), "A newer donation is in progress, so this one can be corrected only in the donation log.", "and why there is no “Change this donation” now");
    assert.equal(await text(page, "#finish-back"), "← Back to the donation in progress");
    await page.click("#finish-back");
    await page.click("#finish-btn");
  });
  await check("a new donation left empty when the window was closed does not stand in the way of correcting the last one", async () => {
    const lastTotal = await text(page, "#finish-total");
    await page.click("#again-btn");                             // the next donation, nothing added
    await page.reload();
    assert.equal(await visible(page, "#resume-btn"), false);
    await page.click("#home-last-show");
    assert.equal(await text(page, "#finish-total"), lastTotal);
    assert.equal(await text(page, "#finish-back"), "← Change this donation", "as Help says");
    assert.equal(await visible(page, "#again-btn"), true);
    assert.ok((await stored(page, KEYD)).finished, "the empty donation is gone; the last one is the donation again");
    await page.click("#again-btn");
    // on the donation screen too: a new donation with nothing in it is closed, and the last one can be changed
    await page.click("#don-last-show");
    assert.equal(await text(page, "#finish-total"), lastTotal);
    assert.equal(await text(page, "#finish-back"), "← Change this donation");
    assert.ok((await stored(page, KEYD)).finished);
    await page.click("#again-btn");
  });
  await check("typed and nothing to choose: the line under the box does not say “Type the product name.”", async () => {
    await page.fill("#q", "diapers");
    assert.match(await text(page, "#results"), /“diapers” is not on the price list\./);
    assert.equal((await text(page, "#q-help")).trim(), "");
    await page.fill("#q", "zzzz");
    assert.equal((await text(page, "#q-help")).trim(), "");
    await page.fill("#q", "");
    assert.equal(await text(page, "#q-help"), "Type the product name.", "an empty box: no list, and the line says what to do");
    assert.equal(await page.locator("#results .result").count(), 0);
  });
  await check("Enter pressed once too often on − stops at 1 and never raises the quantity; a double-click on Remove leaves the keyboard in the product box", async () => {
    await add(page, "tuna", 2);
    await page.focus("#lines li:first-child [data-act=minus]");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    assert.deepEqual(await lines(page), ["Tuna 5 oz can x1"]);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("data-act")), "minus", "the keyboard stays on −");
    assert.equal(await page.getAttribute("#lines li:first-child [data-act=minus]", "aria-disabled"), "true");
    // dimmed like a button that cannot be pressed, but it holds the keyboard: its focus ring is not dimmed with it
    assert.deepEqual(await page.evaluate(() => { const s = getComputedStyle(document.querySelector("#lines [data-act=minus]")); return [s.opacity, s.color, s.outlineStyle !== "none"]; }), ["1", "rgb(141, 150, 143)", true]);
    await page.locator("#lines li:first-child [data-act=minus]").click({ force: true });   // and by mouse it does nothing either
    assert.deepEqual(await lines(page), ["Tuna 5 oz can x1"]);
    await add(page, "corn", 3); await add(page, "milk", 1);
    await page.dblclick("#lines li:first-child [data-act=remove]");
    assert.equal((await lines(page)).length, 2, "one line removed");
    assert.equal(await focusId(page), "q", "not on the Remove button of the line that moved up");
    await page.keyboard.press("Enter");
    assert.equal((await lines(page)).length, 2, "Enter removes nothing");
    await page.click("#cancel-btn"); await yes(page);
  });
  await check("choosing the password: a problem does not push “Save password” out of the window, and the rule is not said twice", async () => {
    await page.click("#admin-btn");
    assert.equal(await inWindow(page, "#login-submit"), true);
    await page.fill("#pw", "sfb"); await page.fill("#pw2", "sfb");
    await page.keyboard.press("Enter");
    assert.equal(await text(page, "#login-error"), "Use at least 4 characters.");
    assert.equal(await visible(page, "#pw-hint"), false);
    assert.equal(await inWindow(page, "#login-submit"), true);
    await page.keyboard.type("p");
    assert.equal(await text(page, "#login-error"), "", "typing takes the reason away");
    assert.equal(await visible(page, "#pw-hint"), true, "and the rule it stood in for is shown again");
    await page.fill("#pw", "pantry-1"); await page.fill("#pw2", "pantry-2");
    await page.keyboard.press("Enter");
    assert.equal(await text(page, "#login-error"), "The passwords do not match. Type both again.");
    assert.equal(await visible(page, "#pw-hint"), true);
    assert.equal(await inWindow(page, "#login-submit"), true, "the whole button, after the line that was added");
    assert.equal(await focusId(page), "pw");
    await page.fill("#pw", PASSWORD); await page.fill("#pw2", PASSWORD);
    await page.keyboard.press("Enter");
    assert.equal(await visible(page, "#s-admin"), true);
  });
  await check("a double-click on Add an item, Change, Delete, Save or “Yes, delete it” leaves the keyboard where one click leaves it", async () => {
    await page.dblclick("#item-add");
    assert.equal(await visible(page, "#edit"), true);
    assert.equal(await focusId(page), "e-name");
    await page.keyboard.type("Paper plates");
    assert.equal(await page.inputValue("#e-name"), "Paper plates", "what is typed next goes into Description");
    assert.equal(await page.evaluate(() => String(getSelection())), "", "and no word of the box is selected");
    await page.fill("#e-price", "1.25");
    await page.dblclick("#edit button[type=submit]");
    assert.equal(await visible(page, "#edit"), false);
    assert.equal(await focusId(page), "admin-q");
    assert.equal((await stored(page, "sfbdi.list.v1")).items.filter((x) => x.name === "Paper plates").length, 1, "saved once");
    await page.fill("#admin-q", "paper plates");
    await page.dblclick("#admin-table tbody tr:first-child [data-act=edit]");
    assert.equal(await visible(page, "#edit"), true);
    assert.equal(await focusId(page), "e-name");
    await page.click("#edit-cancel");
    await page.dblclick("#admin-table tbody tr:first-child [data-act=delete]");
    assert.equal(await text(page, "#ask-title"), "Delete this item?");
    assert.equal(await focusId(page), "ask-no", "No is still the answer Enter gives");
    await page.dblclick("#ask-yes");
    assert.equal(await visible(page, "#ask"), false);
    assert.equal(await focusId(page), "admin-q");
    assert.equal((await stored(page, "sfbdi.list.v1")).items.filter((x) => x.name === "Paper plates").length, 0);
    await page.keyboard.type("bread");
    assert.equal(await page.inputValue("#admin-q"), "bread", "the next Find word is typed without a click");
    // in a text box a double-click still selects a word
    await page.dblclick("#admin-q");
    assert.equal(await page.evaluate(() => { const q = document.getElementById("admin-q"); return q.value.slice(q.selectionStart, q.selectionEnd); }), "bread");
    await page.click("#home-btn");
    if (await visible(page, "#ask")) await no(page);
  });
  await ctx.close();
}
{
  const { ctx, page: a } = await fresh();
  const b = person(await ctx.newPage());
  watch(b);
  await b.goto(file.href);
  await check("two windows: a total on screen stays when another window starts the next donation, and says so", async () => {
    await a.click("#start-btn");
    await add(a, "corn", 2);
    await a.click("#finish-btn");
    const sum = await text(a, "#finish-total");
    await b.waitForFunction(() => !document.getElementById("home-last").hidden);
    await b.click("#start-btn");
    await add(b, "milk", 1);
    await a.waitForFunction(() => !document.getElementById("finish-note").hidden);
    assert.equal(await visible(a, "#s-finish"), true, "still the total, for whoever is copying it into the log");
    assert.equal(await text(a, "#finish-total"), sum);
    assert.equal(await text(a, "#finish-title"), "Donation total");
    assert.equal(await text(a, "#finish-record"), "Record this total in the donation log.");
    assert.equal(await visible(a, "#finish-only") && (await text(a, "#finish-only")), "A newer donation is in progress, so this one can be corrected only in the donation log.");
    assert.equal(await text(a, "#finish-note"), "A new donation was started in another window.");
    assert.equal(await visible(a, "#again-btn"), false);
    assert.equal(await text(a, "#finish-back"), "← Back to the donation in progress");
    await a.click("#finish-back");
    assert.equal((await lines(a)).length, 1);
    assert.match((await lines(a))[0], /^Milk/);
  });
  await check("two windows: a total on screen whose donation is erased in another window is said on the Home screen", async () => {
    await a.click("#finish-btn");                               // a: the total of the donation with milk
    await b.waitForFunction(() => !document.getElementById("home-last").hidden || !document.getElementById("s-finish").hidden);
    if (!(await visible(b, "#s-home"))) await b.click("#home-btn");
    await b.click("#home-last-show");
    await b.click("#finish-back");
    await b.click("#cancel-btn");
    await yes(b);
    await a.waitForSelector("#s-home:not([hidden])");
    assert.equal(await text(a, "#home-note"), "The donation was erased in another window.");
    await a.click("#start-btn");
    await add(a, "corn", 1);
  });
  await check("two windows: an empty donation open in one is closed when the other opens the last donation again from Home", async () => {
    await a.click("#finish-btn");
    await a.click("#again-btn");                                // a: the next donation, empty, on screen
    await b.waitForSelector("#s-home:not([hidden])").catch(() => {});
    if (!(await visible(b, "#s-home"))) await b.click("#home-btn");
    await b.click("#home-last-show");                           // b, from Home: nothing is under way, so the last one is opened again
    assert.equal(await text(b, "#finish-back"), "← Change this donation");
    await a.waitForSelector("#s-home:not([hidden])");
    assert.equal(await text(a, "#home-note"), "The donation was closed in another window.");
  });
  await ctx.close();
}
{
  const { ctx, page } = await fresh();
  await page.click("#start-btn");
  await check("spelling: 'shaving creme' is Shaving Cream; a word with two letters left out is offered corrected ('chikn', 'deodrnt'); 'chikn noodle' lists what 'chicken noodle' lists", async () => {
    await page.fill("#q", "shaving creme");
    assert.deepEqual(await rows(page), ["Shaving Cream"]);
    assert.deepEqual(await page.locator("#results .fix-text").allInnerTexts(), []);
    await page.fill("#q", "chikn");
    assert.deepEqual(await page.locator("#results .results-note").allInnerTexts(), ["No product matches “chikn”. Did you mean:", "Products for “chicken”:"]);
    assert.deepEqual(await page.locator("#results .fix-text").allInnerTexts(), ["chicken"]);
    assert.equal(await activeRow(page), null, "a guess is never the row Enter chooses");
    await page.fill("#q", "deodrnt");
    assert.deepEqual(await page.locator("#results .fix-text").allInnerTexts(), ["deodorant"]);
    assert.deepEqual(await rows(page), ["Deodorant"]);
    await page.fill("#q", "chicken noodle");
    const right = await rows(page), note = await page.locator("#results .results-note").allInnerTexts();
    assert.equal(right[0], "Soup - (Chicken/-or-Tomato) Large");
    for (const typed of ["chikn noodle", "chiken noodle"]) {
      await page.fill("#q", typed);
      assert.deepEqual(await rows(page), right, typed);
      assert.deepEqual(await page.locator("#results .results-note").allInnerTexts(), note.map((t) => t.replace("in “chicken noodle”", "in “" + typed + "”")), typed);
    }
  });
  await ctx.close();
}
{
  const { ctx, page } = await fresh();
  const under = (sel) => page.evaluate((x) => document.querySelector(x).getBoundingClientRect().top >= document.getElementById("total-bar").getBoundingClientRect().bottom - 0.5, sel);
  const scrolled = () => page.evaluate(() => Math.round(window.scrollY));
  await check("a zoomed page (150%): while typing, the first three products are in view; the page does not jump back as the list gets shorter; an emptied box puts it back", async () => {
    await page.setViewportSize({ width: 911, height: 420 });
    await page.click("#start-btn");                             // no “Added …” line above the box
    assert.equal(await scrolled(), 0);
    await page.keyboard.type("peanut butter");
    const fit = () => page.evaluate(() => Array.from(document.querySelectorAll("#results .result")).slice(0, 3).every((e) => e.getBoundingClientRect().bottom <= window.innerHeight + 0.5));
    assert.equal((await rows(page)).length, 3);
    assert.equal(await fit(), true, "the three peanut butters are all in the window");
    assert.equal(await inWindow(page, "#q"), true);
    assert.equal(await under("#q"), true, "the box is not under the total bar");
    const y = await scrolled();
    assert.ok(y > 0, "the page moved for the list");
    await page.keyboard.type(" sm");
    assert.deepEqual(await rows(page), ["Peanut Butter -small -16 oz"]);
    assert.equal(await scrolled(), y, "one product left: the page stays where it is");
    await page.keyboard.press("Escape");
    assert.equal(await page.inputValue("#q"), "");
    assert.equal(await scrolled(), 0, "the box emptied: the page is back at its top");
    await page.keyboard.type("soup");
    assert.equal((await rows(page)).length, 7);
    assert.equal(await fit(), true, "the first three soups");
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowDown");
    assert.equal(await inWindow(page, "#results .result.active"), true, "the row the arrows point at is in the window");
    await page.keyboard.press("Escape");
    await page.setViewportSize(SIZE);
  });
  await check("a zoomed page (200%), a finished donation opened again: the box that has the keyboard is in the window, also after Remove, Undo and Escape by keyboard and after Continue", async () => {
    await add(page, "toothpaste", 2);
    await add(page, "tuna", 1);
    await page.click("#finish-btn");
    await page.click("#home-btn");
    await page.setViewportSize({ width: 683, height: 315 });
    await page.click("#home-last-show");
    await page.click("#finish-back");
    const seen = async (what) => {
      assert.equal(await focusId(page), "q", what);
      assert.equal(await inWindow(page, "#q"), true, what + ": the box is in the window");
      assert.equal(await under("#q"), true, what + ": and not under the total bar");
    };
    await seen("opened again");
    assert.match(await text(page, "#don-note"), /^This donation was finished today at /);
    assert.equal(await inWindow(page, "#don-note"), true, "the line about the finished donation is still in view");
    assert.equal(await under("#don-note"), true);
    await shot(page, "34-zoom-200-opened-again");
    await page.focus("#lines li:first-child [data-act=remove]");
    await page.keyboard.press("Enter");
    await seen("Remove by keyboard");
    assert.equal(await inWindow(page, "#undo-btn"), true, "“Removed … Undo” is in view with it");
    await page.focus("#undo-btn");
    await page.keyboard.press("Enter");
    await seen("Undo by keyboard");
    await page.focus("#lines li:first-child [data-act=plus]");
    await page.keyboard.press("Escape");
    await seen("Escape on a line");
    await page.focus("#lines li:first-child [data-act=plus]");
    await page.keyboard.press("Enter");                         // changed: it is a donation in progress again
    await page.click("#home-btn");
    await page.click("#resume-btn");
    await seen("Continue the donation in progress");
    await page.setViewportSize(SIZE);
    await page.click("#finish-btn");
  });
  await check("a zoomed page (200%): what is said about the quantity is in the window as soon as it is said (Enter on an empty box, one wrong key)", async () => {
    await page.click("#again-btn");
    await page.setViewportSize({ width: 683, height: 315 });
    await choose(page, "soup - (chicken");
    assert.equal(await text(page, "#pick-name"), "Soup - (Chicken/-or-Tomato) Large");
    await page.keyboard.press("Enter");
    assert.equal(await text(page, "#qty-error"), "Type the quantity, for example 3.");
    for (const sel of ["#qty-error", "#qty", "#add-btn"]) assert.equal(await inWindow(page, sel), true, sel + " after Enter on an empty box");
    await page.keyboard.type("x");
    assert.equal(await text(page, "#qty-error"), "Type a whole number from 1 to 9,999.");
    for (const sel of ["#qty-error", "#qty", "#add-btn"]) assert.equal(await inWindow(page, sel), true, sel + " after one wrong key");
    await page.keyboard.press("Backspace");
    await page.keyboard.type("1");
    await page.keyboard.press("Enter");
    assert.deepEqual(await lines(page), ["Soup - (Chicken/-or-Tomato) Large x1"]);
    await page.setViewportSize(SIZE);
    await page.click("#finish-btn");
  });
  await ctx.close();
}

// =====================================================================================================================
// 10. What the review of the third round's changes found (docs/DECISIONS.md 2026-12-08, the review)
// =====================================================================================================================
{
  const { ctx, page } = await fresh();
  await page.click("#start-btn");
  const listAt = () => page.evaluate(() => { const box = document.getElementById("results"), first = box.querySelector(".result"); return { top: box.scrollTop, firstInView: !!first && first.getBoundingClientRect().top >= box.getBoundingClientRect().top - 1 }; });
  const wheelList = async (by) => {
    await page.hover("#results");
    await page.mouse.wheel(0, by);
    await page.waitForFunction(() => document.getElementById("results").scrollTop > 0, null, { timeout: 2000 }).catch(() => page.evaluate((y) => { document.getElementById("results").scrollTop = y; }, by));
    assert.ok((await listAt()).top > 0, "the list was scrolled");
  };
  await check("a list drawn anew starts at its first product, wherever the last one was scrolled to", async () => {
    await page.fill("#q", "s");
    await wheelList(300);
    await page.focus("#q");
    await page.keyboard.type("o");
    assert.deepEqual(await listAt(), { top: 0, firstInView: true }, "typed on after the list was scrolled");
    assert.equal((await rows(page))[0], "Soup - (Broth-based) 32 oz carton");
    await page.fill("#q", "s");                                 // a long list (19 products), wheeled to its end, the last one clicked and added
    await wheelList(3600);
    await page.rest();
    await page.locator("#results .result", { hasText: "Spaghetti-O's" }).first().click();
    await page.keyboard.type("1");
    await page.keyboard.press("Enter");
    assert.equal((await lines(page)).length, 1);
    assert.equal(await page.locator("#results .result").count(), 0, "after Add the box is empty: no list");
    assert.equal((await listAt()).top, 0);
    await page.fill("#q", "soup");
    assert.deepEqual(await listAt(), { top: 0, firstInView: true });
    await page.fill("#q", "s");                                 // the arrow keys still bring the highlighted product into view
    for (let i = 0; i < 9; i++) await page.keyboard.press("ArrowDown");
    assert.ok((await listAt()).top > 0);
    assert.equal(await page.evaluate(() => { const b = document.getElementById("results").getBoundingClientRect(), a = document.querySelector("#results .active").getBoundingClientRect(); return a.top >= b.top - 1 && a.bottom <= b.bottom + 1; }), true);
    await page.keyboard.type("o");
    assert.deepEqual(await listAt(), { top: 0, firstInView: true });
    await page.fill("#q", "");
  });
  await check("100%: a note above the products (“Did you mean”) moves nothing: the line about the last Add stays in view, the first two products are whole and the list ends at the window’s edge", async () => {
    const whole = (i) => page.evaluate((n) => {
      const box = document.getElementById("results").getBoundingClientRect(), row = document.querySelectorAll("#results .result")[n].getBoundingClientRect();
      return row.top >= box.top - 1 && row.bottom <= Math.min(box.bottom, window.innerHeight) + 1;
    }, i);
    const reach = () => page.evaluate(() => { const b = document.getElementById("results"); return Math.round(b.getBoundingClientRect().top + parseFloat(b.style.maxHeight)); });   // how far down the list may grow
    const said = await text(page, "#added");
    assert.match(said, /^Added 1 × Spaghetti-O's 15 oz/);
    for (const typed of ["spageti", "chiken noodle", "peanutbuter"]) {
      await page.focus("#q");
      for (const ch of typed) {
        await page.keyboard.type(ch);
        assert.equal(await page.evaluate(() => Math.round(window.scrollY)), 0, JSON.stringify(typed) + " at “" + ch + "”: the page stays where it is");
      }
      assert.ok((await rows(page)).length >= 2, typed);
      for (const i of [0, 1]) assert.equal(await whole(i), true, typed + ": product " + (i + 1) + " is whole in the list and in the window");
      assert.ok((await reach()) <= 630 && (await reach()) >= 600, typed + ": the list may reach the window’s edge (" + (await reach()) + ")");
      for (const sel of ["#q", "#q-label", "#added", "#undo-btn"]) assert.equal(await inWindow(page, sel), true, typed + ": " + sel);
      assert.equal(await text(page, "#added"), said);
      await page.keyboard.press("Escape");
      assert.equal(await page.evaluate(() => Math.round(window.scrollY)), 0);
    }
  });
  await check("100%: a refused quantity for a product that is already in the donation leaves “Choose a different product” whole in the window", async () => {
    const before = (await lines(page)).length;
    await add(page, "bar of soap", 3);
    await choose(page, "bar of soap");
    await page.keyboard.type("-2");
    assert.equal(await text(page, "#qty-error"), "Type a whole number from 1 to 9,999. To lower a quantity, click − on the product’s line.");
    assert.equal(await text(page, "#pick-have"), "Already in this donation: 3. The quantity you type will be added to it.");
    for (const sel of ["#pick-name", "#qty", "#add-btn", "#qty-error", "#pick-have", "#pick-back"]) assert.equal(await inWindow(page, sel), true, sel);
    await page.keyboard.press("Backspace");                     // the quantity is acceptable again: the page is back at its top
    await page.keyboard.press("Backspace");
    assert.equal(await page.evaluate(() => Math.round(window.scrollY)), 0);
    await page.keyboard.press("Escape");
    await page.locator("#lines li", { hasText: "Bar of Soap" }).locator("[data-act=remove]").click();
    assert.equal((await lines(page)).length, before);
    await page.focus("#q");
  });
  await check("a zoomed page (125%, two columns): the box moves once, when the first letter is typed, and stays there while the list gets shorter", async () => {
    await page.setViewportSize({ width: 1093, height: 504 });
    await page.waitForFunction(() => window.innerWidth === 1093 && document.querySelectorAll("#results .result").length === 120, null, { timeout: 5000 }).catch(() => {});
    const boxTop = () => page.evaluate(() => Math.round(document.getElementById("q").getBoundingClientRect().top));
    const held = () => page.evaluate(() => document.getElementById("s-donation").style.minHeight);
    const rest = await boxTop();
    for (const word of ["corn", "tuna", "peanut butter"]) {
      await page.focus("#q");
      const seen = [];
      for (const ch of word) { await page.keyboard.type(ch); seen.push(await boxTop()); }
      assert.equal(new Set(seen).size, 1, word + ": the box was at " + seen.join(", "));
      assert.ok(seen[0] < rest, word + ": the page moved for the first letter");
      await page.keyboard.press("Escape");
      assert.equal(await boxTop(), rest, word + ": an emptied box puts the page back");
      assert.equal(await held(), "");
    }
    await page.keyboard.type("co");                             // emptied with Backspace: the same
    for (let i = 0; i < 2; i++) await page.keyboard.press("Backspace");
    assert.equal(await page.inputValue("#q"), "");
    assert.equal(await boxTop(), rest, "Backspace to an empty box puts the page back, as Escape does");
    assert.equal(await held(), "");
    await page.keyboard.type("corn");                           // a product chosen: the page is let go
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    assert.equal(await visible(page, "#pick"), true);
    assert.equal(await held(), "");
    for (const sel of ["#pick-name", "#qty", "#add-btn"]) assert.equal(await inWindow(page, sel), true, sel);
    await page.keyboard.press("Escape");
    await page.setViewportSize(SIZE);
  });
  await ctx.close();
}
{
  const { ctx, page } = await fresh();
  await check("first-time setup: a double-click on “Price list (administrators)” leaves the keyboard in “Password”, wherever on the link it lands", async () => {
    for (const dy of [0, 8, 13]) {
      const box = await page.locator("#admin-btn").boundingBox();
      await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2 + dy);
      assert.equal(await visible(page, "#s-login"), true);
      assert.equal(await focusId(page), "pw", "a double-click " + dy + " px below the middle of the link");
      await page.keyboard.type("pantry-2026");
      assert.equal(await page.inputValue("#pw"), "pantry-2026");
      await page.click("#home-btn");
      await page.waitForTimeout(900);
    }
    await page.click("#admin-btn");                             // one click on a label still puts the keyboard in its box
    await page.rest();
    await page.locator("label[for=pw2]").click();
    assert.equal(await focusId(page), "pw2");
    await page.click("#home-btn");
  });
  await check("two values the browser could not save, then one saved after all: the warning names what is still failing", async () => {
    await signIn(page);
    await page.evaluate(() => { const set = Storage.prototype.setItem; window.broken = new Set(["sfbdi.donation.v2", "sfbdi.list.v1"]); window.putBack = () => { Storage.prototype.setItem = set; }; Storage.prototype.setItem = function (k, v) { if (window.broken.has(k)) throw new Error("full"); return set.call(this, k, v); }; });
    const price = async (p) => {
      await page.fill("#admin-q", "bread");
      await page.click("#admin-table tbody tr:first-child [data-act=edit]");
      await page.fill("#e-price", p);
      await page.click("#edit button[type=submit]");
    };
    const leave = async () => { await page.click("#home-btn"); if (await visible(page, "#ask")) await no(page); };   // “Save a backup copy first?”
    await price("1.75");
    assert.match(await text(page, "#warning"), /^This browser could not save the last change to the price list or its password\./);
    await leave();
    await page.click("#start-btn");
    await add(page, "milk", 1);
    assert.equal(await text(page, "#warning"), "This browser is not saving anything. The donation and any changes to the price list will be lost when this window is closed. Tell an administrator.");
    await page.evaluate(() => window.broken.delete("sfbdi.list.v1"));
    await page.click("#home-btn");
    await signIn(page);
    await price("1.80");                                        // the list is saved after all: only the donation is still failing
    assert.equal(await text(page, "#warning"), "This browser could not save the donation. It will be lost when this window is closed. Write down its total, then tell an administrator.");
    await page.click("#guide-btn");
    assert.match(await text(page, "#guide-computer"), /Saving on this computer: not working for the donation\. It will be lost when this window is closed\. No change to the price list has failed to save\.\n/);
    await page.click("#guide-back");
    await page.evaluate(() => window.putBack());
    await leave();
    await page.click("#resume-btn");
    await add(page, "milk", 1);
    assert.equal(await visible(page, "#warning"), false);
    assert.equal((await stored(page, "sfbdi.donation.v2")).lines[0].qty, 2);
  });
  await ctx.close();
}
{
  const { ctx, page } = await fresh({ clock: true });
  const KEYD = "sfbdi.donation.v2", EARLIER = "This donation was finished earlier. Record its total only if it is not in the donation log yet.";
  const finishedAt = async () => /^Finished today at (\d+:\d\d [AP]M)/.exec(await text(page, "#finish-list"))[1];
  await check("a corrected donation changed and changed back still says which total it replaced; changed for good, the new total replaces the last one", async () => {
    await page.click("#start-btn");
    await add(page, "corn", 2); await add(page, "tuna", 1);
    await page.click("#finish-btn");
    const first = await text(page, "#finish-total"), at1 = await finishedAt();
    await page.clock.fastForward(10 * 60 * 1000);
    await page.click("#finish-back");
    await add(page, "bread", 1);                                 // a correction
    await page.click("#finish-btn");
    const second = await text(page, "#finish-total"), at2 = await finishedAt(), corrected = await stored(page, KEYD);
    assert.notEqual(at1, at2);
    const REPLACES = " It replaces the earlier total, " + first + ".";
    assert.equal(await text(page, "#finish-record"), "Record this total in the donation log." + REPLACES);
    await page.clock.fastForward(5 * 60 * 1000);
    await page.click("#finish-back");
    await page.click("#lines li:first-child [data-act=plus]");   // a slip, and put back
    await page.click("#lines li:first-child [data-act=minus]");
    let d = await stored(page, KEYD);
    assert.equal(d.finished, corrected.finished, "back at the corrected total: it is the corrected donation again");
    assert.deepEqual(d.was, corrected.was);
    await page.click("#finish-btn");
    assert.equal(await text(page, "#finish-title"), "Last donation", "the same total: not a new one to record");
    assert.equal(await text(page, "#finish-total"), second);
    const CORRECTED = "This donation was finished earlier and corrected. The donation log should show " + second + ", not " + first + ".";
    assert.equal(await text(page, "#finish-record"), CORRECTED, "the log may still hold the first total");
    assert.equal(await finishedAt(), at2);
    d = await stored(page, KEYD);
    assert.equal(d.finished, corrected.finished);
    assert.deepEqual(d.was, corrected.was);
    await page.click("#home-btn");
    await page.click("#home-last-show");
    assert.equal(await text(page, "#finish-record"), CORRECTED, "also when it is shown again from the Home screen");
    // the first change taken back with Undo: the same
    await page.click("#finish-back");
    await page.click("#lines li:first-child [data-act=plus]");
    await page.click("#undo-btn");
    assert.deepEqual(await stored(page, KEYD).then((x) => [x.finished, x.was]), [corrected.finished, corrected.was]);
    // changed for good: the new total replaces the last one recorded, and nothing older is carried along
    await page.clock.fastForward(5 * 60 * 1000);
    await page.click("#lines li:first-child [data-act=plus]");
    await page.click("#finish-btn");
    assert.equal(await text(page, "#finish-title"), "Donation total");
    assert.equal(await text(page, "#finish-record"), "Record this total in the donation log. It replaces the earlier total, " + second + ".");
    d = await stored(page, KEYD);
    assert.deepEqual(Object.keys(d.was).sort(), ["cents", "finished"]);
    assert.equal(d.was.finished, corrected.finished);
  });
  await ctx.close();
}
{
  const { ctx, page: a } = await fresh();
  const b = person(await ctx.newPage());
  watch(b);
  await b.goto(file.href);
  const KEYD = "sfbdi.donation.v2", EARLIER = "This donation was finished earlier. Record its total only if it is not in the donation log yet.";
  const NEWER = "A newer donation was finished in another window. The total that was on this screen is no longer kept.";
  const backSays = (p, t) => p.waitForFunction((x) => document.getElementById("finish-back").textContent === x && !document.getElementById("s-finish").hidden, t);
  const count = (p, n) => p.waitForFunction((x) => document.querySelectorAll("#lines li").length === x && !document.getElementById("s-donation").hidden, n);
  await check("two windows: a total on screen is never swapped for another donation’s total", async () => {
    await a.click("#start-btn");
    await add(a, "corn", 2);
    await a.click("#finish-btn");
    const sum = await text(a, "#finish-total");
    await b.waitForFunction(() => !document.getElementById("home-last").hidden);
    await b.click("#start-btn");
    await add(b, "milk", 1); await add(b, "bread", 2);
    await b.click("#finish-btn");
    const next = await text(b, "#finish-total");
    await backSays(a, "← Home");
    assert.equal(await text(a, "#finish-total"), sum, "the other window finished its donation: the total on this screen is still this window’s");
    assert.equal(await text(a, "#finish-title"), "Donation total");
    assert.equal(await text(a, "#finish-record"), "Record this total in the donation log.");
    assert.equal(await visible(a, "#again-btn"), false);
    await b.click("#again-btn");                                // the donation after that: the first total is no longer kept
    await a.waitForSelector("#s-home:not([hidden])");
    assert.equal(await text(a, "#home-note"), NEWER);
    assert.ok((await text(a, "#home-last-text")).startsWith("Last donation: " + next + ", finished "));
    // looked at with “Show it again” beside a donation in progress: the same
    await a.click("#start-btn");
    await add(a, "corn", 1);
    await a.click("#don-last-show");
    assert.equal(await text(a, "#finish-total"), next);
    assert.equal(await text(a, "#finish-record"), EARLIER);
    assert.equal(await visible(a, "#finish-only") && (await text(a, "#finish-only")), "A newer donation is in progress, so this one can be corrected only in the donation log.");
    await count(b, 1);
    await b.click("#finish-btn");
    await backSays(a, "← Home");
    assert.equal(await text(a, "#finish-total"), next);
    assert.equal(await text(a, "#finish-title"), "Last donation");
    assert.equal(await text(a, "#finish-record"), EARLIER);
    await b.click("#again-btn");
    await a.waitForSelector("#s-home:not([hidden])");
    assert.equal(await text(a, "#home-note"), NEWER);
  });
  await check("two windows: a total on screen can still be changed while the other window’s new donation is empty, and not once it has a product", async () => {
    const noticed = () => a.waitForFunction(() => document.getElementById("finish-note").textContent === "A new donation was started in another window.");
    const settled = (p) => p.evaluate(() => new Promise((done) => setTimeout(done, 150)));
    const key = (p) => p.evaluate(() => { const d = JSON.parse(localStorage.getItem("sfbdi.donation.v2")); return d ? d.started : null; });
    await a.click("#start-btn");
    await add(a, "tuna", 2);
    await a.click("#finish-btn");
    const sum = await text(a, "#finish-total"), mine = await key(a);
    await b.waitForFunction(() => !document.getElementById("s-finish").hidden || !document.getElementById("s-home").hidden);
    if (!(await visible(b, "#s-home"))) await b.click("#home-btn");
    await b.click("#start-btn");                                // b: the next donation, nothing added
    await noticed();
    const asAfterFinish = async (why) => {
      assert.equal(await text(a, "#finish-back"), "← Change this donation", why);
      assert.equal(await visible(a, "#again-btn"), true, why);
      assert.equal(await visible(a, "#finish-note"), false, why);
      assert.equal(await visible(a, "#finish-only"), false, why);
      assert.equal(await text(a, "#finish-total"), sum, why);
    };
    await asAfterFinish("the other window’s donation is empty");
    await add(b, "corn", 1);                                    // it has a product: this one is only shown
    await backSays(a, "← Back to the donation in progress");
    assert.equal(await visible(a, "#finish-note") && (await text(a, "#finish-note")), "A new donation was started in another window.");
    assert.equal(await visible(a, "#finish-only"), true);
    assert.equal(await visible(a, "#again-btn"), false);
    assert.equal(await text(a, "#finish-total"), sum);
    await b.click("#undo-btn");                                 // taken back: changeable again
    await backSays(a, "← Change this donation");
    await asAfterFinish("the product was taken back");
    await a.click("#finish-back");                              // the empty donation is closed, here and there
    assert.match((await lines(a)).join("|"), /^Tuna [^|]* x2$/);
    assert.match(await text(a, "#don-note"), new RegExp("Its total was \\" + sum + "\\."));
    assert.equal(await key(a), mine);
    await b.waitForSelector("#s-home:not([hidden])");
    assert.equal(await text(b, "#home-note"), "The donation was closed in another window.");
    await a.click("#finish-btn");                               // nothing changed
    assert.equal(await text(a, "#finish-title"), "Last donation");
    // the other window starts a donation and leaves it without a product (Home): nothing is under way
    await b.click("#start-btn");
    await noticed();
    await b.click("#home-btn");
    await a.waitForFunction(() => localStorage.getItem("sfbdi.donation.v2") === null);
    await settled(a);
    await asAfterFinish("the other window left its donation empty");
    await a.click("#again-btn");                                // “Start Donation” starts one; the total is the last donation
    assert.deepEqual(await lines(a), []);
    assert.ok((await text(a, "#don-last-text")).startsWith("Last donation: " + sum));
    await a.click("#don-last-show");
    assert.equal(await text(a, "#finish-back"), "← Change this donation");
    assert.equal(await key(a), mine);
    await b.click("#home-last-show");                           // both windows on its total
    assert.equal(await text(b, "#finish-back"), "← Change this donation");
    await settled(a);
    await asAfterFinish("the other window shows the same donation");
    assert.equal(await text(a, "#finish-record"), "This donation was finished earlier. Record its total only if it is not in the donation log yet.");
  });
  await check("two windows: a total on screen that the other window changes becomes the donation, and this window says why", async () => {
    const sum = await text(a, "#finish-total");
    await b.click("#finish-back");
    await b.click("#lines li:first-child [data-act=plus]");
    await a.waitForSelector("#s-donation:not([hidden])");
    assert.equal(await text(a, "#added"), "This donation was changed in another window. Its total is no longer on this screen.");
    assert.match(await text(a, "#don-note"), new RegExp("^This donation was finished today at \\d+:\\d\\d [AP]M with a total of \\" + sum + " and changed afterward\\. Click “Finish” for the new total\\.$"));
    await b.click("#undo-btn");                                 // changed back there: finished as it was, and the line above the products says so
    await a.waitForFunction(() => /Its total was/.test(document.getElementById("don-note").textContent));
    assert.equal(await text(a, "#added"), "");
    assert.match((await lines(a)).join("|"), /^Tuna [^|]* x2$/);
    await b.click("#lines li:first-child [data-act=plus]");
    await a.waitForFunction(() => /changed afterward/.test(document.getElementById("don-note").textContent));
    await b.click("#finish-btn");
    const next = await text(b, "#finish-total");
    await a.waitForSelector("#s-finish:not([hidden])");
    assert.equal(await text(a, "#finish-title"), "Last donation");
    assert.equal(await text(a, "#finish-total"), next);
    assert.equal(await text(a, "#finish-record"), "This donation was finished earlier and corrected. The donation log should show " + next + ", not " + sum + ".");
    assert.equal(await visible(a, "#again-btn"), true);
  });
  await check("two windows: “Yes, add 30” adds to the donation as the other window left it; a question about a product that is gone is closed", async () => {
    await a.click("#again-btn");
    await add(a, "corn", 2);
    await backSays(b, "← Back to the donation in progress");
    await b.click("#finish-back");
    assert.deepEqual(await lines(b), ["Corn - 15 oz can x2"]);
    await choose(a, "tuna");
    const name = await text(a, "#pick-name");
    await a.keyboard.type("30");
    await a.keyboard.press("Enter");
    assert.equal(await text(a, "#ask-title"), "Is 30 correct?");
    await add(b, "bread", 1);
    await count(a, 2);
    assert.equal(await visible(a, "#ask"), true, "the question stays: it is about the quantity typed here");
    await yes(a);
    assert.ok((await lines(a)).includes(name + " x30"), "added");
    assert.equal((await lines(a)).length, 3);
    assert.match(await text(a, "#added"), /^Added 30 × /);
    assert.equal((await stored(a, KEYD)).lines.length, 3);
    await count(b, 3);
    await choose(a, "milk");
    await a.keyboard.type("40");
    await a.keyboard.press("Enter");
    assert.equal(await visible(a, "#ask"), true);
    await b.click("#cancel-btn");
    await yes(b);
    await a.waitForSelector("#s-home:not([hidden])");
    assert.equal(await visible(a, "#ask"), false, "no question is left over a screen it is not about");
    assert.equal(await text(a, "#home-note"), "The donation was erased in another window.");
  });
  await check("two windows: a question that names a count and a total erases nothing else", async () => {
    await a.click("#start-btn");
    await add(a, "corn", 1);
    await b.waitForFunction(() => !document.getElementById("resume-btn").hidden && !document.getElementById("s-home").hidden);
    await b.click("#resume-btn");
    await a.click("#cancel-btn");
    assert.equal(await text(a, "#ask-title"), "Erase all entries?");
    await add(b, "milk", 2);
    await count(a, 2);
    await yes(a);
    assert.equal(await text(a, "#added"), "The donation was changed in another window. Nothing was erased.");
    assert.equal((await lines(a)).length, 2);
    assert.equal((await stored(a, KEYD)).lines.length, 2);
    await a.click("#home-btn");                                 // the same for “Start a new donation?” on the Home screen
    await a.click("#start-btn");
    assert.equal(await text(a, "#ask-title"), "Start a new donation?");
    await add(b, "bread", 1);
    await a.waitForFunction(() => /^4 items/.test(document.getElementById("resume-info").textContent));
    await yes(a);
    assert.equal(await visible(a, "#s-home"), true);
    assert.equal(await text(a, "#home-note"), "The donation in progress was changed in another window. Nothing was erased.");
    assert.equal((await stored(a, KEYD)).lines.length, 3);
    await a.click("#start-btn");                                // asked again, it names what is there now
    assert.match(await text(a, "#ask-text"), /^The donation in progress \(4 items, /);
    await yes(a);
    assert.deepEqual(await lines(a), []);
    await count(b, 0);
    await a.click("#finish-btn");                               // “End this donation?”, and the other window adds a product meanwhile
    assert.equal(await text(a, "#ask-title"), "End this donation?");
    await add(b, "corn", 3);
    await count(a, 1);
    await yes(a);
    assert.deepEqual(await lines(a), ["Corn - 15 oz can x3"], "it has a product now: it is not ended");
    assert.equal((await stored(a, KEYD)).lines.length, 1);
  });
  await ctx.close();
}

// =====================================================================================================================
// 10. What the reviewers of the closing round found (docs/DECISIONS.md 2026-12-09)
// =====================================================================================================================
{
  // The browser draws its scrollbars here, as Edge and Chrome on Windows do (every other run hides them).
  const { ctx, page } = await fresh({ launch: BROWSER === "chromium" ? { ignoreDefaultArgs: ["--hide-scrollbars"] } : {} });
  const frame = () => page.evaluate(() => ({ wide: document.documentElement.getBoundingClientRect().width, tall: Math.max(0, document.documentElement.scrollHeight - window.innerHeight), finish: document.getElementById("finish-btn").getBoundingClientRect().left, y: window.scrollY }));
  await check("100% with the scrollbars drawn: the page is no longer than the window while names are typed, and nothing shifts sideways", async () => {
    await page.click("#start-btn");
    const first = await frame();
    assert.equal(first.tall, 0, "the whole list beside an empty box: the page ends with the window");
    for (const typed of ["c", "ce", "cer", "ceral", "tu", "soop"]) {
      await page.fill("#q", typed);
      const f = await frame();
      assert.equal(f.wide, first.wide, typed + ": the page keeps its width");
      assert.equal(f.finish, first.finish, typed + ": Finish stays where it is");
      await page.keyboard.press("Escape");
      assert.deepEqual(await frame(), first, typed + ", then Escape");
    }
    for (const name of ["corn", "tuna", "rice", "bagels", "milk", "bread", "ramen", "carrots", "cereal", "soup", "peanut", "pasta"]) await add(page, name, 1);
    const long = await frame();
    assert.ok(long.tall > 0, "twelve lines: the page itself scrolls now");
    assert.equal(long.wide, first.wide, "its scrollbar came, and nothing moved sideways");
    assert.equal(long.finish, first.finish);
  });
  await ctx.close();
}
/** After ↓ or ↑: where the page is, whether the product box is in the window, and how much of the highlighted product is. */
const arrowLook = (page) => page.evaluate(() => {
  const q = document.getElementById("q").getBoundingClientRect(), bar = document.getElementById("total-bar");
  const cover = getComputedStyle(bar).position === "sticky" ? bar.getBoundingClientRect().bottom : 0;
  const el = document.querySelector("#results .active"), a = el.getBoundingClientRect(), box = document.getElementById("results").getBoundingClientRect();
  const from = Math.max(box.top, cover) - 0.6, to = Math.min(box.bottom, window.innerHeight) + 0.6;
  return { y: Math.round(window.scrollY), i: Number(el.getAttribute("data-i")), box: q.top >= cover - 0.5 && q.bottom <= window.innerHeight + 0.5,
    begins: a.top >= from && a.top < window.innerHeight, whole: a.top >= from && a.bottom <= to, rows: document.querySelectorAll("#results .result").length };
});
for (const [w, h, zoom, typed] of [[683, 315, "200%", "c"], [683, 315, "200%", "chili with beans"], [911, 420, "150%", "ceeal"], [1093, 504, "125%", "s"]]) {
  await check(zoom + ", “" + typed + "”: the ↓ key reaches every product of the list, each whole in the window, and the page stays where it is", async () => {
    const { ctx, page } = await fresh({ viewport: { width: w, height: h } });
    await page.click("#start-btn");
    await page.keyboard.type(typed);
    const at = await page.evaluate(() => Math.round(window.scrollY));
    const rows = await page.locator("#results .result").count();
    assert.ok(rows > 0);
    for (let i = 1; i <= rows + 2; i++) {                        // to the last product, then round to the first two again
      await page.keyboard.press("ArrowDown");
      const s = await arrowLook(page);
      assert.equal(s.i, (i - 1) % rows, "↓ " + i);
      assert.equal(s.y, at, "↓ " + i + ": the page stays where it is");
      assert.equal(s.box, true, "↓ " + i + ": the product box is in the window");
      assert.equal(s.whole, true, "↓ " + i + ": the highlighted product is whole in the window");
    }
    for (let i = 1; i <= 3; i++) {                               // ↑ from there: round to the last product
      await page.keyboard.press("ArrowUp");
      const s = await arrowLook(page);
      assert.equal(s.y, at, "↑ " + i + ": the page stays where it is");
      assert.equal(s.whole, true, "↑ " + i + ": the highlighted product is whole in the window");
    }
    const chosen = await page.locator("#results .active").innerText();
    await page.keyboard.press("Enter");                          // and it is that product that Enter chooses
    assert.equal(await visible(page, "#pick"), true);
    assert.ok(chosen.includes(await text(page, "#pick-name")), chosen);
    await ctx.close();
  });
}
await check("300%: the ↓ key keeps the product box in the window, and every highlighted product begins in it", async () => {
  const { ctx, page } = await fresh({ viewport: { width: 455, height: 210 } });
  await page.click("#start-btn");
  await page.keyboard.type("c");
  const at = await page.evaluate(() => Math.round(window.scrollY));
  const rows = await page.locator("#results .result").count();
  for (let i = 1; i <= rows + 1; i++) {
    await page.keyboard.press("ArrowDown");
    const s = await arrowLook(page);
    assert.equal(s.box, true, "↓ " + i + ": the product box is in the window");
    assert.equal(s.begins, true, "↓ " + i + ": the highlighted product begins in the window");
    assert.ok(s.y - at <= 40, "↓ " + i + ": the page moved no further than the box allows (" + (s.y - at) + " px)");
  }
  await page.keyboard.type("h");                                 // the next letter: the page is where a typed name has it
  assert.equal(await page.evaluate(() => Math.round(window.scrollY)), at);
  await ctx.close();
});
await check("a finished donation opened again in a window 30 px shorter: the ↓ key reaches the last product, whole, and the page stays", async () => {
  const { ctx, page } = await fresh({ viewport: { width: 1280, height: 600 } });
  await page.click("#start-btn");
  for (const name of ["corn", "tuna", "rice"]) await add(page, name, 1);
  await page.click("#finish-btn");
  await page.waitForTimeout(900);
  await page.click("#finish-back");
  await page.keyboard.type("s");
  const at = await page.evaluate(() => Math.round(window.scrollY));
  const rows = await page.locator("#results .result").count();
  const past = await page.evaluate(() => document.getElementById("results").getBoundingClientRect().bottom - window.innerHeight);
  assert.ok(past > 0, "the list goes on under the window’s edge here (" + past + " px): what the check is about");
  for (let i = 1; i <= rows; i++) {
    await page.keyboard.press("ArrowDown");
    const s = await arrowLook(page);
    assert.equal(s.y, at, "↓ " + i + ": the page stays where it is");
    assert.equal(s.whole, true, "↓ " + i + ": the highlighted product is whole in the window");
  }
  await page.keyboard.type("o");                                 // the next letter gives the list its height back
  assert.ok(await page.evaluate(() => parseFloat(document.getElementById("results").style.maxHeight)) >= 220);
  await ctx.close();
});
await check("125%: at the end of the list the mouse wheel moves the page on, so its last products can be read", async () => {
  const { ctx, page } = await fresh({ viewport: { width: 1093, height: 504 } });
  await page.click("#start-btn");
  await page.keyboard.type("s");                                 // a long list (19 products): the list shows only while a name is typed
  assert.ok((await page.locator("#results .result").count()) >= 15);
  const box = await page.locator("#results").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 40);
  // to the list's end, then on: a browser hands the wheel to the page only after a pause (Firefox: a second and a half)
  for (let i = 0; i < 70; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(15); }
  for (let round = 0; round < 2; round++) { await page.waitForTimeout(1700); for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(15); } }
  const end = await page.evaluate(() => { const r = Array.from(document.querySelectorAll("#results .result")).at(-1).getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), view: window.innerHeight }; });
  assert.ok(end.top >= 0 && end.bottom <= end.view, "the last product is in the window: " + JSON.stringify(end));
  await ctx.close();
});
await check("100%: under a note of two corrections the first two products are whole, never cut off at the list’s edge", async () => {
  const { ctx, page } = await fresh();
  await page.click("#start-btn");
  for (const typed of ["celanser", "bisquits", "soop", "fist", "ceral"]) {
    await page.fill("#q", typed);
    const whole = await page.evaluate(() => {
      const box = document.getElementById("results").getBoundingClientRect(), edge = Math.min(window.innerHeight, box.bottom), bar = document.getElementById("total-bar").getBoundingClientRect().bottom;
      return Array.from(document.querySelectorAll("#results .result")).slice(0, 2).map((r) => r.getBoundingClientRect()).map((r) => r.top >= bar - 0.5 && r.bottom <= edge + 0.5);
    });
    assert.ok(whole.length >= 1 && whole.every(Boolean), typed + ": " + JSON.stringify(whole));
    await page.keyboard.press("Escape");
  }
  await ctx.close();
});
// two windows: the checks of the second reviewer of the closing round
{
  const { ctx, page: a } = await fresh();
  const b = person(await ctx.newPage());
  watch(b);
  await b.goto(file.href);
  const backSays = (p, t) => p.waitForFunction((x) => document.getElementById("finish-back").textContent === x && !document.getElementById("s-finish").hidden, t);
  const settled = (p) => p.evaluate(() => new Promise((done) => setTimeout(done, 150)));
  const key = (p) => p.evaluate(() => { const d = JSON.parse(localStorage.getItem("sfbdi.donation.v2")); return d ? d.started : null; });
  await check("two windows: the product that was not added is still named while the other window starts the next donation, adds to it and takes it back", async () => {
    const NOT_ADDED = "This donation was finished in another window. “Tuna 5 oz can” was chosen here but not added to it.";
    const named = async (why) => assert.equal(await visible(a, "#finish-note") && (await text(a, "#finish-note")), NOT_ADDED, why);
    await a.click("#start-btn");
    await add(a, "corn", 2);
    await choose(a, "tuna");
    await a.keyboard.type("3");
    await b.waitForFunction(() => !document.getElementById("resume-btn").hidden);
    await b.click("#resume-btn");
    await b.click("#finish-btn");
    await a.waitForSelector("#s-finish:not([hidden])");
    const mine = await key(a);
    await named("after Finish in the other window");
    await b.click("#again-btn");                                // b: the next donation, nothing in it
    await a.waitForFunction((k) => { const d = JSON.parse(localStorage.getItem("sfbdi.donation.v2")); return d && d.started !== k; }, mine);
    await settled(a);
    assert.equal(await text(a, "#finish-back"), "← Change this donation");
    assert.equal(await visible(a, "#again-btn"), true);
    await named("the other window started the next donation: this one can still be changed here");
    await add(b, "milk", 1);                                    // it has a product: this one is only shown
    await backSays(a, "← Back to the donation in progress");
    assert.equal(await visible(a, "#finish-only"), true);
    await named("the other window's donation has a product");
    await b.click("#undo-btn");
    await backSays(a, "← Change this donation");
    await named("the product was taken back");
    await b.click("#don-last-show");                            // b closes its empty donation: this one is the current one again
    await a.waitForFunction((k) => { const d = JSON.parse(localStorage.getItem("sfbdi.donation.v2")); return d && d.started === k; }, mine);
    await settled(a);
    await named("the other window closed its empty donation");
    await a.click("#finish-back");                              // what the line is for: the product is added after all
    await add(a, "tuna", 3);
    await a.click("#finish-btn");
    assert.equal(await text(a, "#finish-total"), money(2 * cents("Corn - 15 oz can") + 3 * cents("Tuna 5 oz can")));
    assert.equal(await visible(a, "#finish-note"), false, "the line went with the screen it was on");
  });
  await ctx.close();
}
{
  const { ctx, page: a } = await fresh();
  const b = person(await ctx.newPage());
  watch(b);
  await b.goto(file.href);
  const backSays = (p, t) => p.waitForFunction((x) => document.getElementById("finish-back").textContent === x && !document.getElementById("s-finish").hidden, t);
  await check("two windows: a question on the donation screen is closed when the other window closes or finishes that donation", async () => {
    // a: the next donation, empty, a product chosen; b: the last total, which can still be changed there
    await a.click("#start-btn");
    await add(a, "corn", 2);
    await a.click("#finish-btn");
    await b.waitForFunction(() => !document.getElementById("home-last").hidden);
    await b.click("#home-last-show");
    await a.click("#again-btn");
    await b.waitForFunction(() => document.getElementById("finish-back").textContent === "← Change this donation" && !document.getElementById("again-btn").hidden);
    const closes = async (ask, title) => {
      await ask();
      assert.equal(await text(a, "#ask-title"), title);
      await b.click("#finish-back");                            // b: “← Change this donation” closes a's empty donation
      await a.waitForSelector("#s-home:not([hidden])");
      assert.equal(await text(a, "#home-note"), "The donation was closed in another window.");
      assert.equal(await visible(a, "#ask"), false, title + " is not left over the Home screen");
      await b.click("#finish-btn");                             // nothing changed there: its total again
      await a.click("#start-btn");                              // and the next donation again
      assert.deepEqual(await lines(a), []);
      await b.waitForFunction(() => document.getElementById("finish-back").textContent === "← Change this donation" && !document.getElementById("s-finish").hidden);
    };
    await closes(async () => { await choose(a, "tuna"); await a.click("#finish-btn"); }, "Finish without “Tuna 5 oz can”?");
    await closes(async () => { await choose(a, "tuna"); await a.click("#home-btn"); }, "Leave without “Tuna 5 oz can”?");
    await closes(async () => { await a.click("#finish-btn"); }, "End this donation?");
    // the donation the question is about is finished in the other window: the total says what was not added, and the keyboard is on it
    await add(a, "corn", 1);
    await backSays(b, "← Back to the donation in progress");
    await b.click("#finish-back");
    await choose(a, "tuna");
    await a.click("#finish-btn");
    assert.equal(await text(a, "#ask-title"), "Finish without “Tuna 5 oz can”?");
    await b.click("#finish-btn");
    await a.waitForSelector("#s-finish:not([hidden])");
    assert.equal(await visible(a, "#ask"), false, "the question went with the donation screen");
    assert.equal(await text(a, "#finish-note"), "This donation was finished in another window. “Tuna 5 oz can” was chosen here but not added to it.");
    assert.equal(await focusId(a), "finish-title");
    // “Erase all entries?” the same; one that the other window only changed stays and erases nothing (as before)
    await a.click("#finish-back");
    await b.click("#finish-back");
    await a.click("#cancel-btn");
    assert.equal(await text(a, "#ask-title"), "Erase all entries?");
    await b.click("#lines li:first-child [data-act=plus]");
    await a.waitForFunction(() => document.querySelector("#lines li:first-child .line-qty").textContent === "2");
    assert.equal(await visible(a, "#ask"), true, "changed there: the donation is still on this screen, and the question with it");
    await b.click("#finish-btn");
    await a.waitForSelector("#s-finish:not([hidden])");
    assert.equal(await visible(a, "#ask"), false);
    assert.equal(await focusId(a), "finish-title");
  });
  await check("two windows: a question about the chosen product is closed when that product is deleted; “Erase all entries?” is not", async () => {
    await a.click("#finish-back");
    await choose(a, "wipes");
    await a.click("#finish-btn");
    assert.equal(await text(a, "#ask-title"), "Finish without “Wipes”?");
    await b.click("#home-btn");
    await signIn(b);
    await b.fill("#admin-q", "wipes");
    await b.click("#admin-table tbody tr:first-child [data-act=delete]");
    await yes(b);
    await a.waitForFunction(() => /deleted from the price list/.test(document.getElementById("added").textContent));
    assert.equal(await visible(a, "#ask"), false, "the product it asked about is no longer chosen");
    assert.equal(await visible(a, "#s-donation"), true, "nothing was finished");
    assert.equal(await focusId(a), "q");
    await choose(a, "tuna");
    await a.click("#cancel-btn");
    assert.equal(await text(a, "#ask-title"), "Erase all entries?");
    await b.fill("#admin-q", "tuna 5");
    await b.click("#admin-table tbody tr:first-child [data-act=delete]");
    await yes(b);
    await a.waitForFunction(() => /^“Tuna 5 oz can” was deleted from the price list/.test(document.getElementById("added").textContent));
    assert.equal(await visible(a, "#ask"), true, "it is about the donation, which is as it was");
    await yes(a);
    assert.equal(await visible(a, "#s-home"), true);
    assert.match(await text(a, "#home-note"), /^All entries for that donation were erased\./);
  });
  await ctx.close();
}
{
  const breakSaving = (page, keys) => page.evaluate((ks) => {
    const set = Storage.prototype.setItem;
    window.putBack = () => { Storage.prototype.setItem = set; };
    Storage.prototype.setItem = function (k, v) { if (ks.includes(k)) throw new Error("full"); return set.call(this, k, v); };
  }, keys);
  const editBread = async (page, price) => {
    await page.fill("#admin-q", "bread");
    await page.click("#admin-table tbody tr:first-child [data-act=edit]");
    await page.fill("#e-price", price);
    await page.click("#edit button[type=submit]");
  };
  await check("a browser that saved nothing at the start and then saves again: the line says “Saved”, and the warning goes", async () => {
    const { ctx, page } = await fresh();
    await signIn(page);                                          // a password, saved
    await ctx.addInitScript(() => { const set = Storage.prototype.setItem; window.putBack = () => { Storage.prototype.setItem = set; }; Storage.prototype.setItem = function () { throw new Error("full"); }; });
    await page.reload();                                         // opened with storage full
    assert.match(await text(page, "#warning"), /^This browser is not saving anything\./);
    await page.evaluate(() => window.putBack());                 // there is room again
    await signIn(page);
    await editBread(page, "1.75");
    assert.match(await text(page, "#admin-status"), /^Saved “Bread” at \$1\.75\./);
    assert.equal(await page.getAttribute("#admin-status", "class"), "added");
    assert.equal((await stored(page, "sfbdi.list.v1")).items.find((x) => x.name === "Bread").cents, 175);
    assert.equal(await visible(page, "#warning"), false, "a value was written: the browser is saving again");
    await page.click("#guide-btn");
    assert.match(await text(page, "#guide-computer"), /Saving on this computer: working\./);
    await ctx.close();
  });
  const { ctx, page } = await fresh();
  await check("a password that could not be saved: the line says which password applies once the window is closed", async () => {
    await breakSaving(page, ["sfbdi.auth.v1"]);
    await signIn(page);                                          // the first password, in this window only
    const change = async (old, next) => {
      await page.click("#pw-change");
      await page.fill("#p-old", old); await page.fill("#p-new", next); await page.fill("#p-new2", next);
      await page.click("#pwd-form button[type=submit]");
    };
    await change(PASSWORD, "second-2026");
    assert.equal(await text(page, "#admin-status"), "The password was changed in this window only. This browser could not save it. After this window is closed, no password is set. The next person who opens the price list chooses one.");
    await page.evaluate(() => window.putBack());
    await change("second-2026", "third-2026");
    assert.equal(await text(page, "#admin-status"), "The password was changed.");
    assert.equal(await visible(page, "#warning"), false);
    await breakSaving(page, ["sfbdi.auth.v1"]);
    await change("third-2026", PASSWORD);
    assert.equal(await text(page, "#admin-status"), "The password was changed in this window only. This browser could not save it. After this window is closed, the earlier password applies.");
    await page.evaluate(() => window.putBack());
    await change(PASSWORD, PASSWORD + "!");
    await change(PASSWORD + "!", PASSWORD);
    assert.equal(await visible(page, "#warning"), false);
  });
  await check("only the list kept for “Undo” could not be saved: the line and the warning say that, not that the change is lost", async () => {
    await editBread(page, "1.75");
    const copy = await download(page, () => page.click("#list-backup"));
    await editBread(page, "1.80");
    await loadBackup(page, { name: copy.name, buffer: readFileSync(copy.path) });        // once with saving working: the list before it is kept on the disk
    await yes(page);
    await page.waitForFunction(() => /^Loaded the backup copy/.test(document.getElementById("admin-status").textContent));
    assert.ok(await page.evaluate(() => localStorage.getItem("sfbdi.list.before")));
    await breakSaving(page, ["sfbdi.list.before"]);
    await loadBackup(page, { name: copy.name, buffer: readFileSync(copy.path) });
    await yes(page);
    await page.waitForFunction(() => /only until this window is closed/.test(document.getElementById("admin-status").textContent));
    assert.equal(await page.evaluate(() => localStorage.getItem("sfbdi.list.before")), null, "the copy from the load before does not stand in for it");
    assert.equal(await visible(page, "#list-undo"), true, "in this window Undo is still offered");
    assert.match(await text(page, "#admin-status"), /click “Undo” below\. This browser could not save the previous list, so “Undo” works only until this window is closed\.$/);
    assert.equal(await page.getAttribute("#admin-status", "class"), "error");
    assert.equal(await text(page, "#warning"), "This browser could not save the previous list. “Undo” works only until this window is closed. The price list itself is saved.");
    assert.equal((await stored(page, "sfbdi.list.v1")).items.find((x) => x.name === "Bread").cents, 175, "the loaded list itself is saved");
    await page.click("#guide-btn");
    assert.match(await text(page, "#guide-computer"), /Saving on this computer: not working for the previous list\. “Undo” works only until this window is closed\.\n/);
    await page.click("#guide-back");
    await page.evaluate(() => window.putBack());
    await editBread(page, "1.85");                               // an edit ends the one Undo: nothing is left unsaved
    assert.equal(await visible(page, "#warning"), false);
    assert.match(await text(page, "#admin-status"), /^Saved “Bread” at \$1\.85\./);
  });
  await check("“Show it again” while the donation cannot be saved does not remove the saved last donation", async () => {
    await page.click("#home-btn");
    if (await visible(page, "#ask")) await no(page);
    await page.click("#start-btn");
    await add(page, "bagels", 2);
    await page.click("#finish-btn");
    const sum = await text(page, "#finish-total");
    await page.click("#again-btn");                              // the next donation, left empty
    await page.click("#home-btn");
    await breakSaving(page, ["sfbdi.donation.v2"]);
    await page.click("#home-last-show");
    assert.equal(await text(page, "#finish-total"), sum);
    assert.match(await text(page, "#warning"), /^This browser could not save the donation\./);
    assert.ok(await page.evaluate(() => localStorage.getItem("sfbdi.last.v1")), "the last donation is still on the disk");
    await page.reload();                                         // the window closed and opened again
    assert.equal(await visible(page, "#home-last-show"), true, "and still offered");
    await page.click("#home-last-show");
    assert.equal(await text(page, "#finish-total"), sum);
  });
  await ctx.close();
}
for (const [w, h, zoom, button, words, first, later] of [[1093, 504, "125%", "#pw-change", "Change password", "p-old", "#p-new"], [911, 420, "150%", "#item-add", "Add an item", "e-name", "#e-price"]]) {
  await check(zoom + ": a double-click on “" + words + "” leaves the keyboard in the first box of what it opens", async () => {
    const { ctx, page } = await fresh({ viewport: { width: w, height: h } });
    await signIn(page);
    await page.locator(button).scrollIntoViewIfNeeded();
    const b = await page.locator(button).boundingBox();
    await page.click(button);
    const o = await page.locator(later).boundingBox();           // a later box of the window that opens, where the button was
    await page.keyboard.press("Escape");
    const x = Math.max(b.x, o.x) + 6, y = Math.max(b.y, o.y) + 6;
    assert.ok(x < Math.min(b.x + b.width, o.x + o.width) && y < Math.min(b.y + b.height, o.y + o.height), "the button lies over that box: " + JSON.stringify([b, o]));
    await page.rest();
    await page.mouse.dblclick(x, y);
    assert.equal(await focusId(page), first);
    await page.keyboard.type("ab");
    assert.equal(await page.inputValue("#" + first), "ab", "what is typed goes into the first box");
    assert.equal(await page.inputValue(later), "");
    await page.mouse.click(x, y, { clickCount: 3 });             // a third press right away is not taken either
    assert.equal(await focusId(page), first);
    await page.keyboard.type("c");
    assert.equal(await page.inputValue("#" + first), "abc");
    await page.rest();                                           // a later click in that other box is an order again
    await page.mouse.click(x, y);
    assert.equal("#" + (await focusId(page)), later);
    await ctx.close();
  });
}

await check("a finished donation changed and changed back with + and −: it is the finished donation again, on Home, after a reload and at “Start Donation”", async () => {
  const { ctx, page } = await fresh();
  await page.click("#start-btn");
  await add(page, "bagels", 2);
  await add(page, "tuna", 3);
  const sum = await total(page);
  await page.click("#finish-btn");
  const at = /^Finished today at (\d+:\d\d [AP]M)/.exec(await text(page, "#finish-list"))[1];
  await page.click("#finish-back");
  const WAS = "This donation was finished today at " + at + ". Its total was " + sum + ". If you change it, click “Finish” again for the new total.";
  const LAST = "Last donation: " + sum + ", finished today at " + at + ".";
  assert.equal(await text(page, "#don-note"), WAS);
  await page.click("#lines li:first-child [data-act=plus]");
  assert.match(await text(page, "#don-note"), /and changed afterward\. Click “Finish” for the new total\.$/);
  await page.rest();
  await page.click("#lines li:first-child [data-act=minus]");
  assert.equal(await total(page), sum);
  assert.equal(await text(page, "#don-note"), WAS, "the total it was finished with: it is that finished donation again");
  await page.click("#home-btn");
  assert.equal(await visible(page, "#resume-btn"), false, "not a donation in progress");
  assert.equal(await text(page, "#home-last-text"), LAST);
  await page.reload();                                           // the window closed and opened again: the same
  assert.equal(await visible(page, "#resume-btn"), false);
  assert.equal(await text(page, "#home-last-text"), LAST);
  await page.click("#home-last-show");
  assert.equal(await text(page, "#finish-title"), "Last donation");
  assert.equal(await text(page, "#finish-total"), sum);
  assert.match(await text(page, "#finish-record"), /^This donation was finished earlier\./);
  await page.click("#home-btn");
  await page.click("#start-btn");                                // nothing is erased, so nothing is asked
  assert.equal(await visible(page, "#ask"), false);
  assert.equal(await visible(page, "#s-donation"), true);
  assert.equal(await text(page, "#don-last-text"), LAST, "it is kept as the last donation");
  await ctx.close();
});

for (const [w, h, zoom, adds] of [[683, 315, "200%", [["peanut", 25], ["tuna", 25], ["cereal", 25], ["milk", 25], ["rice", 13]]], [512, 288, "200% in a 1024 x 576 window", [["peanut", 4], ["tuna", 6], ["cereal", 3]]], [455, 210, "300%", [["peanut", 4], ["tuna", 6], ["cereal", 3]]]]) {
  await check(zoom + ": the total and Finish stay on one line, and the first product is in the window while a name is typed", async () => {
    const { ctx, page } = await fresh({ viewport: { width: w, height: h } });
    await page.click("#start-btn");
    for (const [name, qty] of adds) { await add(page, name, qty); if (qty > 25) await yes(page); }
    await page.fill("#q", "");
    const bar = () => page.evaluate(() => {
      const r = (id) => document.getElementById(id).getBoundingClientRect(), b = r("total-bar"), a = r("running-total"), f = r("finish-btn");
      return { height: Math.round(b.height), oneLine: f.top < a.bottom && f.bottom > a.top, inside: f.right <= b.right + 0.5 && a.left >= b.left - 0.5 };
    });
    let m = await bar();
    assert.ok(m.oneLine && m.inside && m.height <= 80, "the bar with " + (await total(page)) + ", " + (await text(page, "#running-count")) + ": " + JSON.stringify(m));
    assert.equal(await sideways(page), 0, "nothing sticks out sideways");
    for (const ch of "pea") await page.keyboard.type(ch);
    const look = () => page.evaluate(() => {
      const bar = document.getElementById("total-bar"), cover = getComputedStyle(bar).position === "sticky" ? bar.getBoundingClientRect().bottom : 0;
      const q = document.getElementById("q").getBoundingClientRect(), row = document.querySelector("#results .result"), r = row.getBoundingClientRect(), pad = parseFloat(getComputedStyle(row).paddingBottom);
      return { y: Math.round(window.scrollY), box: q.top >= cover - 0.5 && q.bottom <= window.innerHeight, text: r.top >= q.bottom && r.bottom - pad <= window.innerHeight + 0.5, row: [Math.round(r.top), Math.round(r.bottom)], view: window.innerHeight };
    });
    m = await look();
    assert.ok(m.box, "the box is in the window, not under the total bar: " + JSON.stringify(m));
    assert.ok(m.text, "the first product’s name and price are in the window: " + JSON.stringify(m));
    const at = m.y;
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowDown");
    m = await look();
    assert.ok(m.box, "after ↓: the box is still in the window: " + JSON.stringify(m));
    if (w > 500) assert.equal(m.y, at, "and the page stays where the typing put it");
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => Math.round(window.scrollY)) <= at, true);
    await ctx.close();
  });
}

await check("125%: a double-click on a row’s “Change” leaves the keyboard in “Description”, also where another box of the form comes up under the pointer", async () => {
  const { ctx, page } = await fresh({ viewport: { width: 1093, height: 504 } });
  await signIn(page);
  let tried = 0;
  for (let n = 1; n <= 12 && tried < 3; n++) {
    const sel = "#admin-table tbody tr:nth-child(" + n + ") [data-act=edit]";
    await page.locator(sel).scrollIntoViewIfNeeded();
    const b = await page.locator(sel).boundingBox();
    await page.click(sel);
    const boxes = [];
    for (const id of ["#e-price", "#e-store", "#e-also"]) boxes.push(await page.locator(id).boundingBox());
    await page.keyboard.press("Escape");
    await page.rest();
    const o = boxes.find((o) => o && Math.max(b.x, o.x) + 6 < Math.min(b.x + b.width, o.x + o.width) && Math.max(b.y, o.y) + 6 < Math.min(b.y + b.height, o.y + o.height));
    if (!o) continue;
    tried++;
    const name = await page.locator("#admin-table tbody tr:nth-child(" + n + ") td:first-child").innerText();
    await page.mouse.dblclick(Math.max(b.x, o.x) + 6, Math.max(b.y, o.y) + 6);
    assert.equal(await focusId(page), "e-name", "row " + n);
    await page.keyboard.press("Escape");
    assert.equal(await visible(page, "#edit"), false);
    assert.equal(await page.locator("#admin-table tbody tr:nth-child(" + n + ") td:first-child").innerText(), name, "nothing was changed");
    await page.rest();
  }
  assert.ok(tried > 0, "a row whose “Change” lies over a later box of the form was found");
  await ctx.close();
});

// =====================================================================================================================
// 11. The last check of the closing round (docs/DECISIONS.md 2026-12-09, "the last check")
// =====================================================================================================================
{
  // The last check's administrator-recovery shift: two windows of the price list, and a donation that cannot be saved.
  const breakDonation = (page) => page.evaluate(() => {
    const set = Storage.prototype.setItem;
    window.putBack = () => { Storage.prototype.setItem = set; };
    Storage.prototype.setItem = function (k, v) { if (k === "sfbdi.donation.v2") throw new Error("full"); return set.call(this, k, v); };
  });
  await check("two windows of the price list: a backup copy loaded in one, an item saved in the other; the first says that “Undo” is no longer offered there", async () => {
    const { ctx, page: a } = await fresh();
    const b = person(await ctx.newPage());
    watch(b);
    await b.goto(file.href);
    const editBread = async (page, price) => {
      await page.fill("#admin-q", "bread");
      await page.click("#admin-table tbody tr:first-child [data-act=edit]");
      await page.fill("#e-price", price);
      await page.click("#edit button[type=submit]");
    };
    await signIn(a);
    await editBread(a, "1.75");
    const copy = await download(a, () => a.click("#list-backup"));
    await editBread(a, "1.80");                                   // a change that is not in the backup copy
    await signIn(b);
    await loadBackup(a, { name: copy.name, buffer: readFileSync(copy.path) });
    await yes(a);
    assert.match(await text(a, "#admin-status"), /click “Undo” below\.$/);
    assert.equal(await visible(a, "#list-undo-row"), true);
    await editBread(b, "1.66");
    assert.match(await text(b, "#admin-status"), /^Saved “Bread” at \$1\.66\./);
    await a.waitForFunction(() => document.getElementById("list-undo-row").hidden);
    assert.equal(await text(a, "#admin-status"), "The price list was changed in another window, so “Undo” is no longer offered here.");
    await editBread(b, "1.70");                                   // a later change, with no Undo offered: nothing more is said
    await a.waitForFunction(() => document.querySelector("#admin-table").textContent.includes("$1.70"));
    assert.equal(await text(a, "#admin-status"), "");
    await ctx.close();
  });
  await check("a donation that could not be saved: an older copy of it does not come back as the donation in progress; a finished one stays", async () => {
    const { ctx, page } = await fresh();
    await page.click("#start-btn");
    await add(page, "tuna 5", 2);
    const before = await total(page);
    await breakDonation(page);                                    // the browser's storage is full from here on
    await add(page, "milk gallon", 1);
    assert.match(await text(page, "#warning"), /could not save the donation\. It will be lost when this window is closed\./);
    assert.notEqual(await total(page), before);
    assert.equal(await stored(page, "sfbdi.donation.v2"), null, "the copy with two products is not left on the disk");
    await page.reload();
    assert.equal(await visible(page, "#resume-btn"), false, "no donation in progress is offered");
    // a finished donation, opened again and changed while it cannot be saved: the finished one stays
    await page.click("#start-btn");
    await add(page, "corn", 3);
    const done = await total(page);
    await page.click("#finish-btn");
    await page.click("#finish-back");
    await breakDonation(page);
    await page.locator("#lines li:first-child [data-act=plus]").click();
    assert.match(await text(page, "#warning"), /could not save the donation/);
    assert.equal((await stored(page, "sfbdi.donation.v2")).finished !== null, true, "the finished donation is still on the disk");
    await page.reload();
    assert.equal(await visible(page, "#resume-btn"), false);
    assert.ok((await text(page, "#home-last-text")).startsWith("Last donation: " + done + ", finished today at "), "the finished donation is offered: " + (await text(page, "#home-last-text")));
    await ctx.close();
  });
}
{
  const box = (page, sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height }; }, sel);
  for (const [w, h, zoom] of [[455, 210, "300%"], [512, 288, "200% in a 1024 x 576 window"]]) {
    await check(zoom + ": a question shows its heading and what it says above its buttons, and opens at its heading", async () => {
      const { ctx, page } = await fresh({ viewport: { width: w, height: h } });
      await page.click("#start-btn");
      await add(page, "bread", 2);
      await choose(page, "corn");
      await page.keyboard.type("40");
      await page.keyboard.press("Enter");
      await page.waitForSelector("#ask[open]");
      assert.equal(await text(page, "#ask-title"), "Is 40 correct?");
      const foot = await box(page, "#ask .foot"), title = await box(page, "#ask-title"), said = await box(page, "#ask-text");
      assert.ok(title.top >= 0 && title.bottom <= foot.top + 0.5, "the heading is above the buttons: " + JSON.stringify({ title, foot }));
      assert.ok(said.bottom <= foot.top + 0.5, "the whole sentence is above the buttons: " + JSON.stringify({ said, foot }));
      const yesB = await box(page, "#ask-yes"), noB = await box(page, "#ask-no");
      assert.ok(Math.abs(yesB.top - noB.top) < 1, "the two answers side by side");
      await page.mouse.move(w / 2, (title.top + foot.top) / 2);
      await page.mouse.wheel(0, 300);                               // rolled down, then answered
      await page.waitForTimeout(200);
      await page.keyboard.press("Enter");                           // "No, change it"
      await page.keyboard.press("Enter");                           // the same quantity again: the question again
      await page.waitForSelector("#ask[open]");
      assert.equal(await page.evaluate(() => document.getElementById("ask").scrollTop), 0, "the question opens at its heading");
      await ctx.close();
    });
  }
  await check("200% in a 1024 x 576 window: a misspelling shows its correction in the window", async () => {
    const { ctx, page } = await fresh({ viewport: { width: 512, height: 288 } });
    await page.click("#start-btn");
    await page.click("#q");
    await page.keyboard.type("peanut buter", { delay: 20 });
    await page.waitForSelector("#results .fix");
    const fix = await box(page, "#results .fix"), bar = await box(page, "#total-bar");
    assert.ok(fix.top >= bar.bottom - 0.5 && fix.bottom <= 288 + 0.5, "the correction is whole in the window: " + JSON.stringify({ fix, bar }));
    await page.keyboard.press("Enter");                             // "Press Enter or click"
    assert.equal(await page.inputValue("#q"), "peanut butter");
    await ctx.close();
  });
  await check("300%: a total of $1,000 or more is on one line on the total screen", async () => {
    const { ctx, page } = await fresh({ viewport: { width: 455, height: 210 } });
    await page.click("#start-btn");
    await add(page, "chicken thighs", 59);
    await yes(page);
    await add(page, "tuna 12", 1);
    await page.click("#finish-btn");
    const sum = 59 * cents("Chicken Thighs 6/1lb") + cents("Tuna 12 oz can");
    assert.equal(await text(page, "#finish-total"), money(sum));
    const tops = await page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById("finish-total")); return new Set(Array.from(r.getClientRects()).map((x) => Math.round(x.top))).size; });
    assert.equal(tops, 1, "one line");
    assert.ok((await box(page, "#finish-total")).right <= 455, "inside the window");
    await ctx.close();
  });
  await check("400%: the product the arrow keys highlight is in the window", async () => {
    const { ctx, page } = await fresh({ viewport: { width: 341, height: 158 } });
    await page.click("#start-btn");
    await page.click("#q");
    await page.keyboard.type("cer", { delay: 20 });
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("ArrowDown");
      const a = await box(page, "#results .result.active"), q = await box(page, "#q");
      assert.ok(a.top < 158 - 20 && a.bottom > 20, "press " + (i + 1) + ": the highlighted product is in view: " + JSON.stringify(a));
      assert.ok(q.top >= 0 && q.bottom <= 158, "the box is whole");
    }
    const name = await activeRow(page);
    await page.keyboard.press("Enter");
    assert.equal(await text(page, "#pick-name"), name, "Enter chose the highlighted product");
    await ctx.close();
  });
  await check("a total of $12,000 or more: the bar keeps Finish inside it and the window, on one line from 640 px up", async () => {
    const { ctx, page } = await fresh();
    await page.click("#start-btn");
    await add(page, "chicken thighs", 705);
    await yes(page);
    assert.equal(await total(page), money(705 * cents("Chicken Thighs 6/1lb")));
    const bad = [];
    for (const width of [425, 430, 445, 452, 605, 610, 620, 639, 650, 705, 720, 740, 760, 786, 800]) {
      await page.setViewportSize({ width, height: 600 });
      await page.waitForTimeout(50);
      const m = await page.evaluate(() => {
        const r = (id) => document.getElementById(id).getBoundingClientRect(), b = r("total-bar"), f = r("finish-btn"), a = r("running-total");
        return { finishIn: f.right <= b.right + 0.5, barIn: b.right <= document.documentElement.clientWidth + 0.5, sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth + 0.5, oneLine: f.top < a.bottom && f.bottom > a.top, h: Math.round(b.height) };
      });
      if (!m.finishIn || !m.barIn || m.sideways || (width >= 640 && !m.oneLine)) bad.push(width + ": " + JSON.stringify(m));
    }
    assert.deepEqual(bad, []);
    await ctx.close();
  });
}
{
  // The last check's saving review: the browser's storage full, or one value that cannot be written.
  const stub = (page, keys) => page.evaluate((keys) => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { if (keys.includes(k)) throw new DOMException("full", "QuotaExceededError"); return set.call(this, k, v); };
  }, keys);
  /** Full from here on: nothing more fits than is stored now (a value may be replaced by one no longer). `never`: never written at all. */
  const full = (page, never) => page.evaluate((never) => {
    const set = Storage.prototype.setItem, size = () => { let n = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); n += k.length + localStorage.getItem(k).length; } return n; };
    const limit = size();
    Storage.prototype.setItem = function (k, v) {
      const had = this.getItem(k);
      if (never.includes(k) || size() - (had == null ? 0 : k.length + had.length) + k.length + String(v).length > limit) throw new DOMException("full", "QuotaExceededError");
      return set.call(this, k, v);
    };
  }, never || []);
  await check("a donation shown again while it cannot be saved, then erased: it does not come back as the last donation", async () => {
    const { ctx, page } = await fresh();
    await page.click("#start-btn");
    await add(page, "corn", 3);
    await page.click("#finish-btn");
    await page.click("#again-btn");
    await page.click("#home-btn");                                // the empty new donation is not kept
    assert.equal(await stored(page, "sfbdi.donation.v2"), null);
    await stub(page, ["sfbdi.donation.v2"]);
    await page.click("#home-last-show");
    assert.match(await text(page, "#warning"), /could not save the donation/);
    await page.click("#finish-back");                             // ← Change this donation
    await page.click("#cancel-btn");
    await yes(page);
    assert.match(await text(page, "#home-note"), /^All entries for that donation were erased\./);
    assert.equal(await stored(page, "sfbdi.last.v1"), null, "its copy as the last donation went too");
    await page.reload();
    assert.equal(await visible(page, "#home-last"), false, "it is not offered again");
    await ctx.close();
  });
  await check("Start Donation while the last donation cannot be saved: the donation before it is not named as the last one later", async () => {
    const { ctx, page } = await fresh();
    await page.click("#start-btn");
    await add(page, "corn", 3);
    await page.click("#finish-btn");
    await page.click("#again-btn");
    await add(page, "tuna 5", 1); await add(page, "bread", 2);
    await page.click("#finish-btn");
    await page.click("#home-btn");
    await stub(page, ["sfbdi.last.v1"]);
    await page.click("#start-btn");
    assert.match(await text(page, "#warning"), /could not save the donation/);
    assert.equal(await stored(page, "sfbdi.last.v1"), null, "the donation before it is not left as the last one");
    await page.reload();
    assert.equal(await visible(page, "#home-last"), false, "no older donation is offered as the last one");
    await ctx.close();
  });
  await check("a backup copy loaded while nothing more can be saved: the earlier Undo stays with the list on the disk", async () => {
    const { ctx, page } = await fresh();
    await signIn(page);
    const addItem = async (name) => { await page.click("#item-add"); await page.fill("#e-name", name); await page.fill("#e-price", "1"); await page.click("#edit button[type=submit]"); };
    await addItem("Zebra Cakes box");
    const a = await download(page, () => page.click("#list-backup"));          // 121 items
    await addItem("Yak Milk 1 qt");
    const b = await download(page, () => page.click("#list-backup"));          // 122 items
    for (const q of ["Zebra Cakes", "Yak Milk", "Bagels"]) { await page.fill("#admin-q", q); await page.click("#admin-table [data-act=delete]"); await yes(page); }
    await page.fill("#admin-q", "");
    assert.equal((await stored(page, "sfbdi.list.v1")).items.length, 119);
    await loadBackup(page, { name: a.name, buffer: readFileSync(a.path) });
    await yes(page);
    assert.equal((await stored(page, "sfbdi.list.before")).items.length, 119);
    await full(page, ["sfbdi.list.v1"]);                          // full, and the list itself cannot be written either
    await loadBackup(page, { name: b.name, buffer: readFileSync(b.path) });
    await yes(page);
    assert.match(await text(page, "#admin-status"), /could not save the loaded list/);
    assert.equal((await stored(page, "sfbdi.list.v1")).items.length, 121, "the list on the disk is still the first copy");
    assert.equal((await stored(page, "sfbdi.list.before")).items.length, 119, "and its Undo copy is still there");
    await page.reload();
    await signIn(page);
    assert.equal(await visible(page, "#list-undo-row"), true, "Undo is offered for the list on the disk");
    await ctx.close();
  });
}
// =====================================================================================================================
// 12. What the final review of the last check found (docs/DECISIONS.md 2026-12-09, "the last check")
// =====================================================================================================================
{
  /** One value (or several) that this window cannot write from here on; putBack() writes again. Another window is not affected. */
  const stub = (page, keys) => page.evaluate((keys) => {
    const set = window.realSet || (window.realSet = Storage.prototype.setItem);
    window.putBack = () => { Storage.prototype.setItem = set; };
    Storage.prototype.setItem = function (k, v) { if (keys.includes(k)) throw new DOMException("full", "QuotaExceededError"); return set.call(this, k, v); };
  }, keys);
  const putBack = (page) => page.evaluate(() => window.putBack());
  const second = async (ctx) => { const b = person(await ctx.newPage()); watch(b); await b.goto(file.href); return b; };
  const editBread = async (page, price) => {
    await page.fill("#admin-q", "bread");
    await page.click("#admin-table tbody tr:first-child [data-act=edit]");
    await page.fill("#e-price", price);
    await page.click("#edit button[type=submit]");
  };
  await check("two windows, storage full: a donation that cannot be saved in one window never erases the donation the other window started", async () => {
    const { ctx, page: a } = await fresh();
    const b = await second(ctx);
    await a.bringToFront();
    await a.click("#start-btn");
    await add(a, "corn", 3);
    await stub(a, ["sfbdi.donation.v2"]);
    await add(a, "tuna 5", 1);
    assert.match(await text(a, "#warning"), /could not save the donation/);
    await b.bringToFront();
    await b.waitForTimeout(300);
    await b.click("#start-btn");
    await add(b, "bread", 2);
    const kept = await total(b);
    assert.deepEqual((await stored(b, "sfbdi.donation.v2")).lines.length, 1);
    await a.bringToFront();
    await add(a, "milk gallon", 1);                               // cannot be saved again in the first window
    const d = await stored(a, "sfbdi.donation.v2");
    assert.ok(d && d.lines.length === 1, "the other window's donation is still on the disk: " + JSON.stringify(d));
    await b.bringToFront();
    await b.waitForTimeout(300);
    assert.equal(await visible(b, "#s-donation"), true, "the other window is still on its donation");
    assert.equal(await total(b), kept);
    await ctx.close();
  });
  await check("a Finish that cannot be saved: a window opened later names no earlier donation as the last one; an add that cannot be saved leaves it", async () => {
    const { ctx, page } = await fresh();
    await page.click("#start-btn");
    await add(page, "corn", 3);
    await page.click("#finish-btn");
    await page.click("#again-btn");
    await add(page, "tuna 5", 4);
    await stub(page, ["sfbdi.donation.v2"]);
    await add(page, "bread", 1);                                  // not finished: the donation before it is still the last one
    assert.ok(await stored(page, "sfbdi.last.v1"), "an add that cannot be saved leaves the last donation");
    await page.click("#finish-btn");
    assert.match(await text(page, "#warning"), /could not save the donation/);
    assert.equal(await stored(page, "sfbdi.last.v1"), null, "the donation before the finished one is not left as the last one");
    await page.reload();
    assert.equal(await visible(page, "#home-last"), false, "no earlier donation is offered as the last one");
    assert.equal(await visible(page, "#resume-btn"), false, "no donation in progress is offered");
    await ctx.close();
  });
  await check("two windows of the price list: “Save a backup copy” in one leaves the other window’s Undo", async () => {
    const { ctx, page: a } = await fresh();
    const b = await second(ctx);
    await a.bringToFront();
    await signIn(a);
    const addItem = async (name) => { await a.click("#item-add"); await a.fill("#e-name", name); await a.fill("#e-price", "1"); await a.click("#edit button[type=submit]"); };
    await addItem("Zebra Cakes box");
    const x = await download(a, () => a.click("#list-backup"));                // 121 items
    await addItem("Yak Milk 1 qt");
    const y = await download(a, () => a.click("#list-backup"));                // 122 items
    await stub(a, ["sfbdi.list.before"]);                         // this window's Undo copy cannot be written
    await loadBackup(a, { name: x.name, buffer: readFileSync(x.path) });
    await yes(a);
    await putBack(a);
    await b.bringToFront();
    await signIn(b);
    await loadBackup(b, { name: y.name, buffer: readFileSync(y.path) });
    await yes(b);
    assert.equal(await visible(b, "#list-undo-row"), true);
    await a.bringToFront();
    await download(a, () => a.click("#list-backup"));            // writes the list as it is
    await b.bringToFront();
    await b.waitForTimeout(300);
    assert.equal(await visible(b, "#list-undo-row"), true, "the other window still offers Undo");
    assert.doesNotMatch(await text(b, "#admin-status"), /changed in another window/);
    assert.equal((await stored(b, "sfbdi.list.before")).items.length, 121, "its Undo copy is still on the disk");
    await ctx.close();
  });
  await check("a donation shown again while it cannot be saved, changed, then erased by “Start Donation”: it does not come back as the last donation", async () => {
    const { ctx, page } = await fresh();
    await page.click("#start-btn");
    await add(page, "corn", 3);
    await page.click("#finish-btn");
    await page.click("#again-btn");
    await page.click("#home-btn");                                // the empty new donation is not kept
    await stub(page, ["sfbdi.donation.v2"]);
    await page.click("#home-last-show");
    await page.click("#finish-back");                             // ← Change this donation
    await page.locator("#lines li:first-child [data-act=plus]").click();
    await page.click("#home-btn");
    await page.click("#start-btn");
    await page.waitForSelector("#ask[open]");
    assert.match(await text(page, "#ask-text"), /will be erased\./);
    await yes(page);
    assert.equal(await stored(page, "sfbdi.last.v1"), null, "its copy as the last donation went too");
    await page.reload();
    assert.equal(await visible(page, "#home-last"), false, "it is not offered again");
    await ctx.close();
  });
  await check("a backup copy whose list cannot be saved while its Undo copy can: the list on the disk keeps its own Undo, and this window’s Undo is the list it showed", async () => {
    const { ctx, page } = await fresh();
    await signIn(page);
    const addItem = async (name) => { await page.click("#item-add"); await page.fill("#e-name", name); await page.fill("#e-price", "1"); await page.click("#edit button[type=submit]"); };
    await addItem("Zebra Cakes box");
    const a = await download(page, () => page.click("#list-backup"));          // 121 items
    await addItem("Yak Milk 1 qt");
    const b = await download(page, () => page.click("#list-backup"));          // 122 items
    for (const q of ["Zebra Cakes", "Yak Milk", "Bagels"]) { await page.fill("#admin-q", q); await page.click("#admin-table [data-act=delete]"); await yes(page); }
    await page.fill("#admin-q", "");
    await loadBackup(page, { name: a.name, buffer: readFileSync(a.path) });
    await yes(page);
    assert.equal((await stored(page, "sfbdi.list.before")).items.length, 119);
    await stub(page, ["sfbdi.list.v1"]);                          // the list cannot be written; its Undo copy can
    await loadBackup(page, { name: b.name, buffer: readFileSync(b.path) });
    await yes(page);
    assert.match(await text(page, "#admin-status"), /could not save the loaded list/);
    assert.equal((await stored(page, "sfbdi.list.v1")).items.length, 121);
    assert.equal((await stored(page, "sfbdi.list.before")).items.length, 119, "the list on the disk keeps its own Undo copy");
    await page.click("#list-undo");
    await page.waitForSelector("#ask[open]");
    assert.match(await text(page, "#ask-text"), /Previous list: 121 items/, "this window’s Undo puts back the list it showed");
    await no(page);
    await page.reload();
    await signIn(page);
    await page.click("#list-undo");
    await page.waitForSelector("#ask[open]");
    assert.match(await text(page, "#ask-text"), /Current list: 121 items[^]*Previous list: 119 items/, "after a reopen Undo puts back the list before");
    await no(page);
    await ctx.close();
  });
  await check("Instructions open while another window changes the price list: back on it, it says that “Undo” is no longer offered", async () => {
    const { ctx, page: a } = await fresh();
    const b = await second(ctx);
    await a.bringToFront();
    await signIn(a);
    await editBread(a, "1.75");
    const copy = await download(a, () => a.click("#list-backup"));
    await editBread(a, "1.80");
    await loadBackup(a, { name: copy.name, buffer: readFileSync(copy.path) });
    await yes(a);
    assert.match(await text(a, "#admin-status"), /click “Undo” below\.$/);
    await a.click("#guide-btn");
    await b.bringToFront();
    await signIn(b);
    await editBread(b, "1.66");
    await a.bringToFront();
    await a.waitForTimeout(300);
    await a.click("#guide-back");
    assert.equal(await visible(a, "#list-undo-row"), false);
    assert.equal(await text(a, "#admin-status"), "The price list was changed in another window, so “Undo” is no longer offered here.");
    await ctx.close();
  });
}
{
  const box = (page, sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; }, sel);
  await check("a total of $100,000 or more on the total screen: one line, whole in the window at 200% in a small window, 300% and 400%", async () => {
    const { ctx, page } = await fresh();
    await page.click("#start-btn");
    await add(page, "chicken thighs", 9999);
    await yes(page);
    await page.click("#finish-btn");
    assert.equal(await text(page, "#finish-total"), money(9999 * cents("Chicken Thighs 6/1lb")));
    for (const [w, h] of [[512, 288], [455, 210], [341, 158]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(100);
      // the digits themselves, not the paragraph's box (which spans the column whether or not the digits run past it)
      const { tops, r } = await page.evaluate(() => {
        const g = document.createRange(); g.selectNodeContents(document.getElementById("finish-total"));
        const t = g.getBoundingClientRect();
        return { tops: new Set(Array.from(g.getClientRects()).map((x) => Math.round(x.top))).size, r: { left: t.left, right: t.right } };
      });
      assert.equal(tops, 1, w + " x " + h + ": one line");
      const edge = await page.evaluate(() => document.documentElement.clientWidth);   // not under the page's scrollbar either
      assert.ok(r.left >= 0 && r.right <= edge + 0.5, w + " x " + h + ": its last digit inside the window: " + JSON.stringify(r) + ", window " + edge);
    }
    await ctx.close();
  });
  await check("a correction at 300%, then the window back to 100% and to 300% again: the line under the box follows at once", async () => {
    const { ctx, page } = await fresh({ viewport: { width: 455, height: 210 } });
    await page.click("#start-btn");
    await page.click("#q");
    await page.keyboard.type("ceral", { delay: 20 });
    await page.waitForSelector("#results .fix");
    assert.equal(await text(page, "#q-help"), "", "300%: the correction says “Press Enter or click” itself");
    await page.setViewportSize(SIZE);
    await page.waitForTimeout(150);
    assert.equal(await text(page, "#q-help"), "Click the product, or press ↓ to highlight it, then Enter.", "100%: the line is back");
    await page.setViewportSize({ width: 455, height: 210 });
    await page.waitForTimeout(150);
    assert.equal(await text(page, "#q-help"), "", "300% again: it gives way to the correction");
    const f = await box(page, "#results .fix");
    assert.ok(f.top >= 0 && f.bottom <= 210 + 0.5, "the correction is whole in the window: " + JSON.stringify(f));
    await ctx.close();
  });
  await check("400%: a question opens at its heading; Enter answers “No”", async () => {
    const { ctx, page } = await fresh();
    await page.click("#start-btn");
    await add(page, "bread", 2);
    await page.setViewportSize({ width: 341, height: 158 });
    await page.waitForTimeout(100);
    await page.click("#cancel-btn");
    await page.waitForSelector("#ask[open]");
    const t = await box(page, "#ask-title");
    assert.ok(t.top >= 0 && t.bottom <= 158, "the heading is in the window: " + JSON.stringify(t));
    const covered = await page.evaluate(() => { const t = document.getElementById("ask-title").getBoundingClientRect(), f = document.querySelector("#ask .foot").getBoundingClientRect(); return t.bottom > f.top && t.top < f.bottom; });
    assert.equal(covered, false, "the answers do not cover it");
    await page.keyboard.press("Enter");
    assert.deepEqual(await lines(page), ["Bread x2"], "nothing was erased");
    await ctx.close();
  });
  for (const [w, h, zoom] of [[455, 210, "300%"], [512, 288, "200% in a 1024 x 576 window"]]) {
    await check(zoom + ": two corrections (“soop”: soup or soap) are both in the window", async () => {
      const { ctx, page } = await fresh({ viewport: { width: w, height: h } });
      await page.click("#start-btn");
      await page.click("#q");
      await page.keyboard.type("soop", { delay: 20 });
      await page.waitForFunction(() => document.querySelectorAll("#results .fix").length === 2);
      const words = await page.evaluate(() => Array.from(document.querySelectorAll("#results .fix .fix-text")).map((s) => { const r = s.getBoundingClientRect(); return { text: s.textContent, top: r.top, bottom: r.bottom, left: r.left, right: r.right }; }));
      assert.deepEqual(words.map((x) => x.text).sort(), ["soap", "soup"]);
      for (const x of words) assert.ok(x.top >= 0 && x.bottom <= h + 0.5 && x.left >= 0 && x.right <= w, "“" + x.text + "” is whole in the window: " + JSON.stringify(x));
      await ctx.close();
    });
  }
  await check("300%: “Change password” with the current password typed wrong: the reason and the box the keyboard is in are in view", async () => {
    const { ctx, page } = await fresh();
    await signIn(page);
    await page.setViewportSize({ width: 455, height: 210 });
    await page.waitForTimeout(100);
    await page.click("#pw-change");
    await page.waitForSelector("#pwd[open]");
    assert.equal(await focusId(page), "p-old");
    await page.keyboard.type("wrong-one");
    await page.keyboard.press("Tab"); await page.keyboard.type("new-pass-1");
    await page.keyboard.press("Tab"); await page.keyboard.type("new-pass-1");
    await page.keyboard.press("Enter");
    assert.equal(await text(page, "#pwd-error"), "The current password is incorrect.");
    await page.waitForTimeout(150);
    assert.equal(await focusId(page), "p-old");
    const e = await box(page, "#pwd-error"), o = await box(page, "#p-old");
    for (const [n, r] of [["the reason", e], ["the box", o]]) assert.ok(r.top >= 0 && r.bottom <= 210 + 0.5, n + " is in the window: " + JSON.stringify(r));
    const covered = await page.evaluate(() => { const f = document.querySelector("#pwd .foot").getBoundingClientRect(); return ["pwd-error", "p-old"].some((id) => { const r = document.getElementById(id).getBoundingClientRect(); return r.bottom > f.top + 0.5 && r.top < f.bottom; }); });
    assert.equal(covered, false, "the answers cover neither");
    await ctx.close();
  });
}
// =====================================================================================================================
// 13. What the review of the last check's fixes found (the delta review): saving, the shift, the screens
// =====================================================================================================================
{
  const stub = (page, keys) => page.evaluate((keys) => {
    const set = window.realSet || (window.realSet = Storage.prototype.setItem);
    Storage.prototype.setItem = function (k, v) { if (keys.includes(k)) throw new DOMException("full", "QuotaExceededError"); return set.call(this, k, v); };
  }, keys);
  await check("“Start Donation” over a donation that cannot be saved: the donation it said will be erased is not offered after a reopen", async () => {
    const { ctx, page } = await fresh();
    await page.click("#start-btn");
    await add(page, "tuna 5", 4);
    await add(page, "corn 15", 2);
    await stub(page, ["sfbdi.donation.v2"]);
    await page.click("#home-btn");
    await page.click("#start-btn");
    await page.waitForSelector("#ask[open]");
    assert.match(await text(page, "#ask-text"), /will be erased\./);
    await yes(page);
    assert.match(await text(page, "#warning"), /could not save the donation/);
    assert.equal(await stored(page, "sfbdi.donation.v2"), null, "the erased donation is not left on the disk");
    await page.reload();
    assert.equal(await visible(page, "#resume-btn"), false, "it is not offered as the donation in progress");
    await ctx.close();
  });
  await check("a finished donation shown again and saved, changed while it cannot be saved, then erased by “Start Donation”: not the last donation after a reopen", async () => {
    const { ctx, page } = await fresh();
    await page.click("#start-btn");
    await add(page, "corn 15", 3);
    await page.click("#finish-btn");
    await page.click("#again-btn");
    await page.click("#home-btn");
    await page.click("#home-last-show");                         // written: storage still works
    await page.click("#finish-back");
    await stub(page, ["sfbdi.donation.v2"]);
    await page.locator("#lines li:first-child [data-act=plus]").click();
    await page.click("#home-btn");
    await page.click("#start-btn");
    await page.waitForSelector("#ask[open]");
    assert.match(await text(page, "#ask-text"), /changed afterward\. If that total is in the donation log, correct the log\./);
    await yes(page);
    await page.reload();
    assert.equal(await visible(page, "#home-last"), false, "it is not offered as the last donation");
    assert.equal(await visible(page, "#resume-btn"), false);
    await ctx.close();
  });
  await check("“Start Donation” over a finished donation whose new donation cannot be written: the donation finished after it is the last one, in this window and after a reopen", async () => {
    const { ctx, page } = await fresh();
    await page.click("#start-btn");
    await add(page, "carrots", 3);
    await page.click("#finish-btn");                              // $3.96, saved
    await stub(page, ["sfbdi.donation.v2"]);
    await page.click("#again-btn");
    await add(page, "tuna 5", 4);
    await page.click("#finish-btn");
    assert.equal(await text(page, "#finish-total"), "$3.92");
    await page.click("#again-btn");
    await page.click("#home-btn");
    assert.match(await text(page, "#home-last-text"), /^Last donation: \$3\.92,/, "this window names the donation finished last");
    await page.click("#home-last-show");
    assert.equal(await text(page, "#finish-total"), "$3.92");
    await page.click("#home-btn");
    await page.reload();                                          // closed while it still cannot save
    assert.match(await text(page, "#home-last-text"), /^Last donation: \$3\.92,/, "a window opened later names it too, not the donation before it");
    await ctx.close();
  });
  await check("“Start Donation” over a finished donation whose new donation cannot be written, closed while the next donation is under way: a window opened later names the donation finished last", async () => {
    const { ctx, page } = await fresh();
    await page.click("#start-btn");
    await add(page, "carrots", 3);
    await page.click("#finish-btn");                              // $3.96, saved
    await stub(page, ["sfbdi.donation.v2"]);
    await page.click("#again-btn");
    await add(page, "tuna 5", 4);
    await page.click("#finish-btn");                              // $3.92, not saved
    await page.click("#again-btn");                               // written as the last donation
    await add(page, "corn 15", 2);
    await page.reload();                                          // closed while it still cannot save
    assert.match(await text(page, "#home-last-text"), /^Last donation: \$3\.92,/, "not the donation before it");
    await page.click("#home-last-show");
    assert.equal(await text(page, "#finish-total"), "$3.92");
    await ctx.close();
  });
  for (const keys of [["sfbdi.donation.v2"], ["sfbdi.donation.v2", "sfbdi.last.v1"]]) {
    await check("“Start Donation” over a finished donation whose new donation could not be written (" + keys.join(", ") + "): once the browser saves again, the next change is saved", async () => {
      const { ctx, page } = await fresh();
      await page.click("#start-btn");
      await add(page, "carrots", 3);
      await page.click("#finish-btn");
      await stub(page, keys);
      await page.click("#again-btn");
      assert.match(await text(page, "#warning"), /could not save the donation/);
      await stub(page, []);                                        // saving works again
      await add(page, "tuna 5", 4);
      // (the last donation, if it could not be written either, is still only in this window, and the warning says so)
      if (keys.length === 1) assert.equal(await visible(page, "#warning"), false, "the warning goes");
      assert.deepEqual((await stored(page, "sfbdi.donation.v2")).lines.map((l) => l.name + " x" + l.qty), ["Tuna 5 oz can x4"], "the donation is saved");
      await page.reload();
      assert.match(await text(page, "#resume-info"), /^4 items, \$3\.92/, "offered after a reopen");
      await ctx.close();
    });
  }
  await check("nothing can be saved at “Start Donation” over a finished donation, then Home with nothing added: a window opened later still names the finished donation", async () => {
    const { ctx, page } = await fresh();
    await page.click("#start-btn");
    await add(page, "carrots", 3);
    await page.click("#finish-btn");                              // $3.96, saved
    await stub(page, ["sfbdi.donation.v2", "sfbdi.last.v1"]);
    await page.click("#again-btn");                               // not written as the last one either: its copy as the current one stays
    await page.click("#home-btn");
    assert.match(await text(page, "#home-last-text"), /^Last donation: \$3\.96,/);
    await page.reload();
    assert.match(await text(page, "#home-last-text"), /^Last donation: \$3\.96,/, "its only copy on the disk was kept");
    await ctx.close();
  });
  await check("125%: the red warning appears at a click on −: a second click in the same place a second later lowers no other line", async () => {
    const { ctx, page } = await fresh({ viewport: { width: 1093, height: 504 } });
    await page.click("#start-btn");
    for (const q of ["corn 15", "tuna 5", "bagels", "carrots"]) await add(page, q, 5);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.rest();
    await stub(page, ["sfbdi.donation.v2"]);
    const b = await page.locator("#lines li").nth(1).locator("[data-act=minus]").boundingBox();
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    assert.match(await text(page, "#warning"), /could not save the donation/);
    await page.waitForTimeout(1000);
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(200);
    assert.deepEqual(await lines(page), ["Carrots 1 lb x5", "Bagels x4", "Tuna 5 oz can x5", "Corn - 15 oz can x5"]);
    await ctx.close();
  });
  await check("“Change password” refused for the new password: the reason stands under the new password, not under “Current password”", async () => {
    const { ctx, page } = await fresh();
    await signIn(page);
    for (const [a, b, why] of [["ab", "ab", "Use at least 4 characters."], ["new-pass-1", "new-pass-2", "The passwords do not match. Type both again."]]) {
      await page.click("#pw-change");
      await page.waitForSelector("#pwd[open]");
      await page.keyboard.type(PASSWORD);
      await page.keyboard.press("Tab"); await page.keyboard.type(a);
      await page.keyboard.press("Tab"); await page.keyboard.type(b);
      await page.keyboard.press("Enter");
      assert.equal(await text(page, "#pwd-error"), why);
      assert.equal(await focusId(page), "p-new");
      const at = await page.evaluate(() => { const y = (id) => document.getElementById(id).getBoundingClientRect(); return { old: y("p-old").bottom, label: y("p-new").top, error: y("pwd-error").top }; });
      assert.ok(at.error > at.label, why + ": below the new password, not between it and “Current password”: " + JSON.stringify(at));
      await page.click("#pwd-cancel");
    }
    await ctx.close();
  });
  await check("400%: the total screen's lines are whole in the window", async () => {
    const { ctx, page } = await fresh();
    await page.click("#start-btn");
    await add(page, "corn 15", 3);
    await add(page, "tuna 5", 2);
    await add(page, "peanut butter s", 1);
    await page.click("#finish-btn");
    for (const [w, h] of [[341, 158], [341, 192]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(100);
      const out = await page.evaluate(() => { const de = document.documentElement, edge = Math.min(de.clientWidth, de.getBoundingClientRect().width); return Array.from(document.querySelectorAll("#finish-lines th, #finish-lines td")).filter((c) => c.getClientRects().length && c.getBoundingClientRect().right > edge + 0.5).map((c) => c.textContent); });
      assert.deepEqual(out, [], w + " x " + h + ": nothing past the window's edge");
      assert.equal(await sideways(page), 0, w + " x " + h + ": no sideways scrolling");
    }
    await ctx.close();
  });
  await check("a product with a long word (“Conditioner”, “Applesauce”): the line totals are whole in the window at 250% and 300% in a 1024 x 576 window, 240% in Firefox, 300% and 400%", async () => {
    const { ctx, page } = await fresh();
    await page.click("#start-btn");
    await add(page, "conditioner", 2);
    await add(page, "applesauce 12", 24);
    await add(page, "chicken thighs", 600);
    await yes(page);
    await page.click("#finish-btn");
    assert.equal(await text(page, "#finish-total"), money(2 * cents("Conditioner") + 24 * cents("Applesauce 12-Squeeze Pouch") + 600 * cents("Chicken Thighs 6/1lb")));
    // 320 x 180 (400% in a 1280 window) only where no scrollbar takes its room: there a line of $10,000 may stick out (DECISIONS 2026-12-10)
    for (const [w, h] of [[410, 230], [427, 240], [455, 210], [341, 192], [341, 158]].concat(BROWSER === "firefox" ? [[320, 180]] : [])) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(100);
      // the words and amounts themselves, against the window's edge (not under the page's scrollbar either: Chromium keeps
      // its room, and clips there, even while it hides it, so the edge is the page's own width)
      const out = await page.evaluate(() => {
        const de = document.documentElement, edge = Math.min(de.clientWidth, de.getBoundingClientRect().width);
        return Array.from(document.querySelectorAll("#finish-lines th, #finish-lines td")).filter((c) => c.getClientRects().length).map((c) => {
          const g = document.createRange(); g.selectNodeContents(c); const r = g.getBoundingClientRect();
          return r.right > edge + 0.5 ? c.textContent + " ends at " + Math.round(r.right) + " in " + edge : null;
        }).filter(Boolean);
      });
      assert.deepEqual(out, [], w + " x " + h + ": nothing cut at the window's edge");
    }
    await ctx.close();
  });
  await check("300% and 400%: a product's word on the total screen stays whole where its line fits in the window (“Applesauce” beside $156.00)", async () => {
    const { ctx, page } = await fresh();
    await page.click("#start-btn");
    for (const [typed, qty] of [["corn 15", 3], ["tuna 5", 2], ["peanut butter s", 1], ["jell", 12], ["applesauce 12", 24]]) {
      await add(page, typed, qty);
      await page.waitForTimeout(150);
      if (await page.locator("#ask[open]").count()) await yes(page);
    }
    await page.click("#finish-btn");
    assert.equal(await text(page, "#finish-total"), money(3 * cents("Corn - 15 oz can") + 2 * cents("Tuna 5 oz can") + cents("Peanut Butter -small -16 oz") + 12 * cents("Bakery (Jell-O /Pudding Mix) 3 oz") + 24 * cents("Applesauce 12-Squeeze Pouch")));
    for (const [w, h] of [[455, 210], [341, 192], [341, 158]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(100);
      const broken = await page.evaluate(() => {
        const out = [];
        for (const c of document.querySelectorAll("#finish-lines td:first-child")) {
          const t = c.firstChild, re = /[A-Za-z]{2,}/g; let m;
          while ((m = re.exec(t.textContent))) {
            const r = document.createRange(); r.setStart(t, m.index); r.setEnd(t, m.index + m[0].length);
            if (new Set(Array.from(r.getClientRects(), (x) => Math.round(x.top))).size > 1) out.push(m[0]);
          }
        }
        return out;
      });
      assert.deepEqual(broken, [], w + " x " + h + ": no word broken between two letters");
      assert.equal(await sideways(page), 0, w + " x " + h + ": no sideways scrolling");
    }
    await ctx.close();
  });
}
// 13, saving: two windows, one of them unable to save its donation
{
  const stub = (page, keys) => page.evaluate((keys) => {
    const set = window.realSet || (window.realSet = Storage.prototype.setItem);
    Storage.prototype.setItem = function (k, v) { if (keys.includes(k)) throw new DOMException("full", "QuotaExceededError"); return set.call(this, k, v); };
  }, keys);
  const second = async (ctx) => { const b = person(await ctx.newPage()); watch(b); await b.goto(file.href); return b; };
  await check("two windows: a Finish that cannot be saved in one window leaves the last donation the other window finished after it", async () => {
    const { ctx, page: a } = await fresh();
    const b = await second(ctx);
    await a.bringToFront();
    await a.click("#start-btn");
    await add(a, "carrots", 3);
    await a.click("#finish-btn");
    await a.click("#again-btn");
    await add(a, "tuna 5", 4);
    await stub(a, ["sfbdi.donation.v2"]);
    await add(a, "bagels", 1);                                    // not saved: its copy goes from the disk
    await b.bringToFront();
    await b.waitForTimeout(300);
    await b.click("#start-btn");
    await add(b, "corn 15", 1);
    await b.click("#finish-btn");
    const kept = await text(b, "#finish-total");
    await b.click("#again-btn");
    await add(b, "bread", 1);
    await b.click("#don-last-show");                              // the other window looks at the donation it finished
    await a.bringToFront();
    await a.click("#finish-btn");
    assert.match(await text(a, "#warning"), /could not save the donation/);
    assert.ok(await stored(a, "sfbdi.last.v1"), "the other window's last donation is still on the disk");
    await b.bringToFront();
    await b.waitForTimeout(300);
    assert.equal(await visible(b, "#s-finish"), true, "the other window is still on that total");
    assert.equal(await text(b, "#finish-total"), kept);
    await ctx.close();
  });
  await check("two windows, one unable to save its donation: the other window shows its last donation again and changes it; once the first saves again, it never writes over that change", async () => {
    const { ctx, page: a } = await fresh();
    const b = await second(ctx);
    await a.bringToFront();
    await a.click("#start-btn");
    await add(a, "carrots", 3);
    await a.click("#finish-btn");
    await a.click("#again-btn");
    await add(a, "tuna 5", 4);
    await stub(a, ["sfbdi.donation.v2"]);
    await add(a, "corn 15", 2);                                   // not saved: its copy goes from the disk
    await b.bringToFront();
    await b.waitForTimeout(300);
    await b.click("#home-last-show");
    await b.click("#finish-back");
    await b.locator("#lines li:first-child [data-act=plus]").click();
    const theirs = await total(b);
    await a.bringToFront();
    await a.evaluate(() => { Storage.prototype.setItem = window.realSet; });   // saving works again in this window
    await add(a, "bagels", 1);
    assert.match(await text(a, "#warning"), /could not save the donation/);
    assert.deepEqual((await stored(a, "sfbdi.donation.v2")).lines.map((l) => l.name + " x" + l.qty), ["Carrots 1 lb x4"], "the other window's corrected donation is still on the disk");
    await b.bringToFront();
    await b.waitForTimeout(300);
    assert.equal(await total(b), theirs);
    await ctx.close();
  });
  for (const act of ["erase", "start", "smaller"]) {
    await check("two windows, one unable to save its donation: its " + act + " never removes or replaces the donation the other window started", async () => {
      const { ctx, page: a } = await fresh();
      const b = await second(ctx);
      await a.bringToFront();
      await a.click("#start-btn");
      await add(a, "tuna 5", 4);
      await add(a, "corn 15", 2);
      await stub(a, ["sfbdi.donation.v2"]);
      await add(a, "bagels", 1);                                  // not saved: its copy goes from the disk
      await b.bringToFront();
      await b.waitForTimeout(300);
      assert.equal(await visible(b, "#resume-btn"), false);
      await b.click("#start-btn");
      await add(b, "carrots", 2);
      const theirs = await total(b);
      await a.bringToFront();
      await a.evaluate(() => { Storage.prototype.setItem = window.realSet; });   // saving works again in this window
      if (act === "erase") {
        await a.click("#cancel-btn");
        await yes(a);
        assert.match(await text(a, "#resume-info"), /^2 items, \$2\.64/, "this window now shows the other window's donation");
      } else if (act === "start") {
        await a.click("#home-btn");
        await a.click("#start-btn");
        await yes(a);
        assert.match(await text(a, "#warning"), /could not save the donation/, "the new donation is in this window only, and it says so");
      } else {
        await a.locator("#lines li:first-child [data-act=remove]").click();   // a smaller donation that would fit
        assert.match(await text(a, "#warning"), /could not save the donation/);
      }
      assert.deepEqual((await stored(a, "sfbdi.donation.v2")).lines.map((l) => l.name), ["Carrots 1 lb"], "the other window's donation is still on the disk");
      await b.bringToFront();
      await b.waitForTimeout(300);
      assert.equal(await visible(b, "#s-donation"), true, "the other window is still on its donation");
      assert.equal(await total(b), theirs);
      assert.deepEqual(await lines(b), ["Carrots 1 lb x2"]);
      await ctx.close();
    });
  }
}
// 13, screens: two corrections 410-450 px wide, the total, the two forms
{
  /** The element is inside the dialog's scroll area and not under its answers (when they stay in view); a few pixels of
   *  its lower border may be under the white space above the answers (Firefox brings a box into view only when it is not
   *  in the area at all). */
  const inForm = (page, dlg, id) => page.evaluate(([d, id]) => {
    const dr = document.getElementById(d).getBoundingClientRect(), r = document.getElementById(id).getBoundingClientRect();
    const f = document.querySelector("#" + d + " .foot"), fr = f.getBoundingClientRect();
    const bottom = Math.min(dr.bottom, innerHeight, getComputedStyle(f).position === "sticky" ? fr.top : Infinity);
    return r.height > 0 && r.top >= Math.max(dr.top, 0) - 0.5 && r.bottom <= bottom + 4 ? true : JSON.stringify({ top: r.top, bottom: r.bottom, area: [dr.top, bottom] });
  }, [dlg, id]);
  await check("two corrections in a window too narrow for them side by side (410-450 px): each stays one row, as before, not a column twice as tall", async () => {
    const { ctx, page } = await fresh({ viewport: { width: 420, height: 236 } });
    await page.click("#start-btn");
    await page.click("#q");
    await page.keyboard.type("candi", { delay: 20 });
    await page.waitForFunction(() => document.querySelectorAll("#results .fix").length === 2);
    for (const [w, h] of [[420, 236], [450, 253]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(100);
      const f = await page.evaluate(() => Array.from(document.querySelectorAll("#results .fix")).map((x) => ({ dir: getComputedStyle(x).flexDirection, h: x.getBoundingClientRect().height })));
      assert.deepEqual(f.map((x) => x.dir), ["row", "row"], w + " px");
      assert.ok(f.every((x) => x.h < 70), w + " px: one row each: " + JSON.stringify(f));
    }
    await ctx.close();
  });
  await check("a total of $10,000 to $99,999.99 keeps its size at 300% and 400%; only a longer one is made smaller", async () => {
    const { ctx, page } = await fresh();
    await page.click("#start-btn");
    await add(page, "bagels", 9999);
    await yes(page);
    await page.click("#finish-btn");
    assert.equal(await text(page, "#finish-total"), money(9999 * cents("Bagels")));
    for (const [w, h] of [[455, 210], [341, 158]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(100);
      const m = await page.evaluate(() => {
        const e = document.getElementById("finish-total"), probe = document.createElement("div");
        probe.style.fontSize = "min(4rem, 16vw)"; document.body.appendChild(probe);
        const want = parseFloat(getComputedStyle(probe).fontSize); probe.remove();
        const r = document.createRange(); r.selectNodeContents(e);
        return { got: parseFloat(getComputedStyle(e).fontSize), want, right: r.getBoundingClientRect().right, edge: document.documentElement.clientWidth };
      });
      assert.ok(Math.abs(m.got - m.want) < 0.2, w + " x " + h + ": the size of a total that fits: " + JSON.stringify(m));
      assert.ok(m.right <= m.edge + 0.5, w + " x " + h + ": inside the window: " + JSON.stringify(m));
    }
    await ctx.close();
  });
  await check("300% and 400%: “Add an item” and “Change an item” open at their heading with the Description box whole; a refused Save shows the reason and the box", async () => {
    const { ctx, page } = await fresh();
    await signIn(page);
    for (const [w, h] of [[455, 210], [341, 192]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(100);
      for (const opener of ["#item-add", "#admin-table tbody tr:first-child [data-act=edit]"]) {
        await page.click(opener);
        await page.waitForSelector("#edit[open]");
        await page.waitForTimeout(300);
        assert.equal(await focusId(page), "e-name");
        assert.equal(await inForm(page, "edit", "edit-title"), true, w + " x " + h + " " + opener + ": the heading");
        assert.equal(await inForm(page, "edit", "e-name"), true, w + " x " + h + " " + opener + ": the box");
        await page.keyboard.press("Escape");
        if (await page.locator("#ask[open]").count()) await no(page);
      }
      await page.click("#item-add");
      await page.waitForSelector("#edit[open]");
      await page.keyboard.press("Enter");                               // nothing typed
      await page.waitForTimeout(300);
      assert.equal(await text(page, "#e-name-error"), "Type a description.");
      for (const id of ["e-name-error", "e-name"]) assert.equal(await inForm(page, "edit", id), true, w + " x " + h + ", nothing typed: " + id);
      await page.keyboard.type("Zebra Cakes box");
      await page.keyboard.press("Tab");
      await page.keyboard.type("1,25");
      await page.keyboard.press("Enter");                               // not a price
      await page.waitForTimeout(300);
      assert.equal(await focusId(page), "e-price");
      assert.notEqual(await text(page, "#e-price-error"), "");
      for (const id of ["e-price-error", "e-price"]) assert.equal(await inForm(page, "edit", id), true, w + " x " + h + ", a wrong price: " + id);
      await page.keyboard.press("Escape");
      if (await page.locator("#ask[open]").count()) await yes(page);
    }
    await ctx.close();
  });
  await check("150% and 175%: the box the Tab key goes to in the two forms is not under their answers", async () => {
    const { ctx, page } = await fresh();
    await signIn(page);
    for (const [w, h] of [[911, 420], [781, 360]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(100);
      await page.click("#pw-change");
      await page.waitForSelector("#pwd[open]");
      for (const id of ["p-new", "p-new2"]) {
        await page.keyboard.press("Tab");
        if (await page.evaluate(() => document.activeElement.className === "pw-eye")) await page.keyboard.press("Tab");   // the eye of the box before
        await page.waitForTimeout(200); assert.equal(await focusId(page), id); assert.equal(await inForm(page, "pwd", id), true, w + " x " + h + ": " + id);
      }
      await page.click("#pwd-cancel");
      await page.click("#item-add");
      await page.waitForSelector("#edit[open]");
      for (const id of ["e-price", "e-store", "e-also"]) { await page.keyboard.press("Tab"); await page.waitForTimeout(200); assert.equal(await focusId(page), id); assert.equal(await inForm(page, "edit", id), true, w + " x " + h + ": " + id); }
      await page.click("#edit-cancel");
    }
    await ctx.close();
  });
}
// =====================================================================================================================
// 14. What the review of the merged fixes found: saving (docs/DECISIONS.md 2026-12-10)
// =====================================================================================================================
{
  const stub = (page, keys) => page.evaluate((keys) => {
    const set = window.realSet || (window.realSet = Storage.prototype.setItem);
    Storage.prototype.setItem = function (k, v) { if (keys.includes(k)) throw new DOMException("full", "QuotaExceededError"); return set.call(this, k, v); };
  }, keys);
  const works = (page) => page.evaluate(() => { if (window.realSet) Storage.prototype.setItem = window.realSet; });
  const second = async (ctx) => { const b = person(await ctx.newPage()); watch(b); await b.goto(file.href); return b; };
  for (const how of ["on the total screen", "in a window opened after that Finish"]) {
    await check("a new donation that could not be written over the finished one is saved once the browser saves again (" + how + ")", async () => {
      const { ctx, page } = await fresh();
      await page.click("#start-btn");
      await add(page, "carrots", 3);
      await add(page, "bagels", 2);
      await page.click("#finish-btn");
      if (how === "on the total screen") { await stub(page, ["sfbdi.donation.v2"]); await page.click("#again-btn"); }
      else { await page.reload(); await stub(page, ["sfbdi.donation.v2"]); await page.click("#start-btn"); }
      await add(page, "tuna 5", 4);
      assert.match(await text(page, "#warning"), /could not save the donation/);
      await works(page);
      await add(page, "corn 15", 2);
      assert.equal(await visible(page, "#warning"), false, "saved: the warning is gone");
      assert.deepEqual((await stored(page, "sfbdi.donation.v2")).lines.map((l) => l.name + " x" + l.qty), ["Corn - 15 oz can x2", "Tuna 5 oz can x4"]);
      await page.click("#finish-btn");
      await page.click("#again-btn");
      await add(page, "ramen", 5);
      await page.reload();
      assert.match(await text(page, "#resume-info"), /^5 items, \$1\.50/, "the donation in progress comes back");
      assert.match(await text(page, "#home-last-text"), /^Last donation: \$5\.44/, "the last donation is the one recorded");
      await ctx.close();
    });
  }
  await check("two windows: a Finish that cannot be saved keeps the last donation the other window started before it but finished after it", async () => {
    const { ctx, page: a } = await fresh();
    const b = await second(ctx);
    await a.bringToFront();
    await a.click("#start-btn");
    await add(a, "carrots", 3);
    await a.click("#finish-btn");
    await a.click("#again-btn");
    await add(a, "tuna 5", 4);
    await stub(a, ["sfbdi.donation.v2"]);
    await add(a, "ramen", 5);                                     // not saved: its copy goes from the disk
    await b.bringToFront();
    await b.waitForTimeout(300);
    await b.click("#start-btn");
    await add(b, "carrots", 1);                                   // D3, saved
    await a.bringToFront();
    await a.click("#home-btn");
    await a.click("#start-btn");
    await yes(a);
    await add(a, "peanut butter l", 1);                           // started after D3, in this window only
    await b.bringToFront();
    await b.waitForTimeout(300);
    await b.click("#finish-btn");                                 // D3 finished after it
    const kept = await text(b, "#finish-total");
    await b.click("#again-btn");
    await add(b, "corn 15", 1);
    await b.click("#don-last-show");                              // looks at D3
    await a.bringToFront();
    await a.click("#finish-btn");
    assert.match(await text(a, "#warning"), /could not save the donation/);
    assert.ok(await stored(a, "sfbdi.last.v1"), "the other window's last donation is still on the disk");
    await b.bringToFront();
    await b.waitForTimeout(300);
    assert.equal(await visible(b, "#s-finish"), true, "the other window is still on that total");
    assert.equal(await text(b, "#finish-total"), kept);
    await ctx.close();
  });
  await check("two windows: “Start Donation” that cannot be saved leaves the empty donation of the other window, where a product is chosen", async () => {
    const { ctx, page: a } = await fresh();
    const b = await second(ctx);
    await a.bringToFront();
    await a.click("#start-btn");
    await choose(a, "carrots");
    await a.keyboard.type("3");                                   // chosen, not added: the donation is still empty
    await b.bringToFront();
    await b.waitForTimeout(300);
    await stub(b, ["sfbdi.donation.v2"]);
    await b.click("#start-btn");
    assert.match(await text(b, "#warning"), /could not save the donation/);
    await a.bringToFront();
    await a.waitForTimeout(300);
    assert.equal(await visible(a, "#s-donation"), true, "the window stays on its donation");
    assert.equal(await visible(a, "#pick"), true, "with the product it chose");
    await a.keyboard.press("Enter");
    assert.equal(await total(a), money(3 * cents("Carrots 1 lb")));
    await ctx.close();
  });
  await check("two windows: a finished donation whose copy as the last one cannot be written, replaced by a new one: the window showing it is not told it was erased", async () => {
    const { ctx, page: a } = await fresh();
    const b = await second(ctx);
    await a.bringToFront();
    await a.click("#start-btn");
    await add(a, "carrots", 3);
    await a.click("#finish-btn");
    await b.bringToFront();
    await b.waitForTimeout(300);
    await b.click("#home-last-show");                             // looks at it
    await a.bringToFront();
    await stub(a, ["sfbdi.last.v1"]);                             // as when the disk is full: the new, empty donation still fits
    await a.click("#again-btn");
    await b.bringToFront();
    await b.waitForTimeout(300);
    assert.equal(await text(b, "#home-note"), "A new donation was started in another window. The total that was on this screen is no longer kept.");
    await ctx.close();
  });
  for (const then of ["Home with nothing added", "Erase all entries", "End with nothing added"]) {
    await check("nothing can be saved at “Start Donation” over a finished donation, then " + then + ", then the browser saves again: the next donation keeps the finished one as the last one", async () => {
      const { ctx, page } = await fresh();
      const b = await second(ctx);
      await page.bringToFront();
      await page.click("#start-btn");
      await add(page, "carrots", 3);
      await page.click("#finish-btn");                            // $3.96, saved
      await stub(page, ["sfbdi.donation.v2", "sfbdi.last.v1"]);
      await page.click("#again-btn");                             // its only copy on the disk is the one under the donation
      if (then === "Home with nothing added") await page.click("#home-btn");
      else if (then === "Erase all entries") { await add(page, "bagels", 1); await page.click("#cancel-btn"); await yes(page); }
      else { await page.click("#finish-btn"); await yes(page); }
      await works(page);
      await page.click("#start-btn");
      await add(page, "tuna 5", 4);
      assert.equal(await visible(page, "#warning"), false, "everything is saved: the warning is gone");
      assert.deepEqual((await stored(page, "sfbdi.last.v1")).lines.map((l) => l.name + " x" + l.qty), ["Carrots 1 lb x3"], "written as the last donation");
      await b.bringToFront();
      await b.waitForTimeout(300);
      assert.match(await text(b, "#home-last-text"), /^Last donation: \$3\.96,/, "the other window still names it");
      await page.reload();
      assert.match(await text(page, "#home-last-text"), /^Last donation: \$3\.96,/, "a window opened later names it");
      assert.match(await text(page, "#resume-info"), /^4 items, \$3\.92/);
      await ctx.close();
    });
  }
  await check("two windows: this window's finished donation could not be written as the last one; the other window writes the total on this screen as the last one: it stays, and is the last donation here too", async () => {
    const { ctx, page: a } = await fresh();
    const b = await second(ctx);
    await a.bringToFront();
    await a.click("#start-btn");
    await add(a, "carrots", 3);
    await a.click("#finish-btn");
    await a.click("#again-btn");
    await add(a, "peanut butter l", 3);
    await a.click("#finish-btn");                                 // $19.41
    await stub(a, ["sfbdi.last.v1"]);                             // as when the disk is full: the new, empty donation still fits
    await a.click("#again-btn");
    assert.match(await text(a, "#warning"), /could not save the donation/);
    await add(a, "tuna 5", 4);
    await a.click("#finish-btn");                                 // $3.92, saved
    await b.bringToFront();
    await b.waitForTimeout(300);
    await b.click("#start-btn");                                  // writes $3.92 as the last donation
    assert.match(await text(b, "#don-last-text"), /^Last donation: \$3\.92,/);
    await a.bringToFront();
    await a.waitForTimeout(300);
    assert.equal(await visible(a, "#s-finish"), true, "the total stays on screen");
    assert.equal(await text(a, "#finish-total"), "$3.92");
    assert.equal(await visible(a, "#warning"), false, "the donation that could not be written is no longer the last one");
    await a.click("#home-btn");
    assert.match(await text(a, "#home-last-text"), /^Last donation: \$3\.92,/, "not the donation before it");
    await ctx.close();
  });
}
await check("the page is closed to the outside: its own rules allow no network, images or forms; nothing was requested; no errors", async () => {
  const html = readFileSync(file, "utf8");
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html)[1];
  assert.equal(csp, "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'");
  assert.ok(!/https?:\/\//.test(html.replace(/<!--[\s\S]*?-->/g, "")), "no web address anywhere in the file");
  assert.deepEqual(problems, []);
});

for (const c of open) await c.close().catch(() => {});
for (const p of profiles) { try { rmSync(p, { recursive: true, force: true }); } catch (e) { /* nothing more to do */ } }
console.log("\n" + BROWSER + ": " + (done - failed.length) + " of " + done + " checks passed");
if (failed.length) { console.log("failed:\n  " + failed.join("\n  ")); process.exit(1); }
