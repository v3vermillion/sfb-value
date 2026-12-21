// What the browser's own print window puts on paper (docs/DECISIONS.md 2026-12-21). Edge and Chrome print the date and
// the page's title over every page and the file's location and the page number under it ("Headers and footers", ticked
// by default); the app's pages are printed without them (style.css, @page) and with half an inch of margin on every
// side of every page. e2e.mjs cannot see this: a PDF made by the test tool is not made by the print window.
// Here the app's own print buttons are clicked in a browser with a window, whose print window prints at once to
// "Save as PDF" with "Headers and footers" ticked (--kiosk-printing), and the PDF files are read.
//   node donation/tests/print.mjs                          (Chromium; on Linux without a screen it runs itself under xvfb-run)
//   PRINT_CHANNEL=msedge node donation/tests/print.mjs     (Microsoft Edge, the food bank's browser; "chrome" for Google Chrome)
// It needs Playwright and pdfjs-dist (to read the PDF files): npm install --no-save playwright pdfjs-dist
// The donation workflow runs it in Chromium and, on a Windows machine, in Microsoft Edge.
import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, rmSync, readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";

if (process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {   // the print window needs a browser with a window
  const r = spawnSync("xvfb-run", ["-a", process.execPath, ...process.argv.slice(1)], { stdio: "inherit" });
  if (r.error) { console.log("FAIL no screen, and xvfb-run could not be started: " + r.error.message); process.exit(1); }
  process.exit(r.status === null ? 1 : r.status);
}

const require = createRequire(import.meta.url);
const pw = require("playwright");
const pdfjs = await import(pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href);
const CHANNEL = process.env.PRINT_CHANNEL || "";
const NAME = CHANNEL || "chromium";
const file = new URL("../SEFB-Donation-Inventory.html", import.meta.url);
const LIST = JSON.parse(readFileSync(new URL("../items.json", import.meta.url), "utf8")).items;
const SIGNED_IN = () => { try { sessionStorage.setItem("sfbdi.signedIn", JSON.stringify({ g: 0, t: Date.now() })); } catch (e) { /* storage blocked */ } };   // the sign-in itself is checked in e2e.mjs
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MARGIN = 36;                                    // half an inch, in the PDF's points

const work = mkdtempSync(path.join(tmpdir(), "sfbdi-print-"));
const profile = path.join(work, "profile"), out = path.join(work, "printed");
mkdirSync(path.join(profile, "Default"), { recursive: true });
mkdirSync(out);
// The print window as it is on a new PC, but for its printer: "Save as PDF", into the folder read here.
writeFileSync(path.join(profile, "Default", "Preferences"), JSON.stringify({
  printing: { print_preview_sticky_settings: { appState: JSON.stringify({
    version: 2, recentDestinations: [{ id: "Save as PDF", origin: "local", account: "", capabilities: 0, displayName: "Save as PDF", extensionId: "", extensionName: "" }],
    isHeaderFooterEnabled: true, isCssBackgroundEnabled: false, marginsType: 0,
  }) } },
  savefile: { default_directory: out }, download: { default_directory: out, prompt_for_download: false },
}));
// A page of no one's design, for comparison: on it the browser's own lines must be found, or this file proves nothing.
const plain = path.join(work, "plain-page.html");
writeFileSync(plain, "<!doctype html><meta charset=\"utf-8\"><title>A plain page</title><h1>Nothing of the app</h1>" + "<p>a line of the page</p>".repeat(90));

const failed = [];
let done = 0;
async function check(name, fn) {
  done++;
  try { await fn(); console.log("ok   " + name); }
  catch (e) { failed.push(name); console.log("FAIL " + name + "\n       " + String((e && e.message) || e).split("\n").slice(0, 8).join("\n       ")); }
}

const ctx = await pw.chromium.launchPersistentContext(profile, { headless: false, ...(CHANNEL ? { channel: CHANNEL } : {}), args: ["--kiosk-printing"], viewport: { width: 1366, height: 630 } });
const page = ctx.pages()[0] || (await ctx.newPage());
console.log(NAME + " " + ctx.browser().version());

/**
 * Windows: a browser that asks where to save the PDF (a "Save As" window of Windows' own, which the page's tools do not
 * reach) is given the file's name by keyboard. `tell`: the windows on the screen are listed in the run's record.
 */
function saveAs(to, tell, press) {
  const keys = to.replace(/[+^%~(){}[\]]/g, "{$&}") + "{ENTER}";
  const script = `
Add-Type @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public class Win { public delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  public static List<string> All() { var r = new List<string>(); EnumWindows((h, l) => { if (IsWindowVisible(h)) { var t = new StringBuilder(300); GetWindowText(h, t, 300); var c = new StringBuilder(100); GetClassName(h, c, 100); if (t.Length > 0) r.Add(h.ToInt64() + "|" + c + "|" + t); } return true; }, IntPtr.Zero); return r; } }
"@
$all = [Win]::All()
if ($env:TELL -eq "1") { $all | ForEach-Object { Write-Output ("window: " + $_) } }
$dialog = $all | Where-Object { $_ -match "^\\d+\\|#32770\\|" } | Select-Object -First 1
if ($dialog) {
  [Win]::SetForegroundWindow([IntPtr][long]($dialog.Split("|")[0])) | Out-Null
  Start-Sleep -Milliseconds 400
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.SendKeys]::SendWait($env:KEYS)
  Write-Output ("typed the file's name into: " + $dialog)
} elseif ($env:PRESS -eq "1") {
  $edge = $all | Where-Object { $_ -match "\\|Chrome_WidgetWin_1\\|" } | Select-Object -First 1
  if ($edge) {
    [Win]::SetForegroundWindow([IntPtr][long]($edge.Split("|")[0])) | Out-Null
    Start-Sleep -Milliseconds 400
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.SendKeys]::SendWait("{ENTER}")
    Write-Output ("pressed Enter in: " + $edge)
  }
}
if ($env:TELL -eq "1") {
  Get-ChildItem -Path $env:USERPROFILE -Recurse -Filter *.pdf -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -gt (Get-Date).AddMinutes(-10) } | ForEach-Object { Write-Output ("a new PDF: " + $_.FullName) }
  Add-Type -AssemblyName System.Windows.Forms,System.Drawing
  $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $bmp = New-Object System.Drawing.Bitmap $b.Width,$b.Height
  $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left,$b.Top,0,0,$bmp.Size)
  $small = New-Object System.Drawing.Bitmap $bmp, ([int]($b.Width*0.6)), ([int]($b.Height*0.6))
  $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq "image/jpeg" }
  $q = New-Object System.Drawing.Imaging.EncoderParameters 1
  $q.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality, [long]35)
  $m = New-Object System.IO.MemoryStream; $small.Save($m, $codec, $q)
  Write-Output ("SCREENJPEG " + [Convert]::ToBase64String($m.ToArray()))
}`;
  const r = spawnSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8", env: { ...process.env, KEYS: keys, TELL: tell ? "1" : "0", PRESS: press ? "1" : "0" }, maxBuffer: 1 << 26 });
  const said = ((r.stdout || "") + (r.status === 0 ? "" : (r.stderr || r.error || ""))).trim();
  if (said) console.log(said.split(/\r?\n/).map((l) => "     (" + l.trim() + ")").join("\n"));
}
/** No PDF came: with PRINT_DEBUG=<folder>, a picture of the screen as it is now (Windows) is put there, for whoever reads the run. */
let pictures = 0;
async function evidence() {
  const dir = process.env.PRINT_DEBUG;
  if (!dir || process.platform !== "win32") return;
  mkdirSync(dir, { recursive: true });
  const to = path.resolve(dir, "screen-" + (++pictures) + ".png").replace(/'/g, "''");
  const r = spawnSync("powershell", ["-NoProfile", "-Command", "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left,$b.Top,0,0,$bmp.Size); $bmp.Save('" + to + "')"], { encoding: "utf8" });
  console.log("     (screen: " + (r.status === 0 ? to : "not taken: " + (r.stderr || r.error)) + ")");
}
/** The PDF the print window makes of what `print` prints: every page's size and its words, each with where it stands. */
async function printed(print) {
  for (const f of readdirSync(out)) rmSync(path.join(out, f), { force: true });
  Promise.resolve(print()).catch(() => {});           // print() holds the page until the print window has closed
  let pdf = "", size = -1;
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    const f = readdirSync(out).find((n) => /\.pdf$/i.test(n));
    if (!f && process.platform === "win32" && i >= 10 && i % 6 === 4) saveAs(path.join(out, "printed.pdf"), i === 10 && process.env.PRINT_DEBUG, i >= 16);
    if (!f) continue;
    const s = statSync(path.join(out, f)).size;
    if (s > 0 && s === size) { pdf = path.join(out, f); break; }                // written out: the same size twice
    size = s;
  }
  if (!pdf) await evidence();
  assert.ok(pdf, "the print window saved a PDF (in the folder: " + (readdirSync(out).join(", ") || "nothing") + ")");
  const reading = pdfjs.getDocument({ data: new Uint8Array(readFileSync(pdf)), verbosity: 0 }), doc = await reading.promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const p = await doc.getPage(n), [x0, y0, x1, y1] = p.view, t = await p.getTextContent();
    pages.push({ width: x1 - x0, height: y1 - y0, words: t.items.filter((it) => it.str.trim()).map((it) => ({ str: it.str, left: it.transform[4] - x0, right: it.transform[4] - x0 + it.width, y: it.transform[5] - y0 })) });
  }
  await reading.destroy();
  return pages;
}
const inMargin = (pg) => pg.words.filter((w) => w.y > pg.height - MARGIN || w.y < MARGIN);     // on a line in the top or bottom half inch
const all = (pages) => pages.map((pg) => pg.words.map((w) => w.str).join(" ")).join("\n");
const has = (text, words) => text.replace(/[^A-Za-z0-9]+/g, "").includes(words.replace(/[^A-Za-z0-9]+/g, ""));     // a PDF keeps a line in pieces, and not every sign of it: its letters and figures are compared
/** A page the app printed: nothing in its top and bottom margins, nothing of the browser's own anywhere, every word inside the side margins. */
function clean(pages, what) {
  pages.forEach((pg, i) => {
    const at = what + ", page " + (i + 1) + " of " + pages.length;
    assert.deepEqual(inMargin(pg).map((w) => w.str), [], at + ": nothing is printed in the top or bottom half inch");
    const side = pg.words.filter((w) => w.left < MARGIN - 1 || w.right > pg.width - MARGIN + 1);
    assert.deepEqual(side.map((w) => w.str), [], at + ": every word is inside the half inch at the sides");
    assert.ok(pg.words.length > 0, at + ": the page is not blank");
  });
  const text = all(pages);
  assert.ok(!/file:|https?:|\d{1,2}\/\d{1,2}\/\d{2,4}/.test(text) && !has(text, "SEFB-Donation-Inventory") && !has(text, ".html"), what + ": no address, no file name and no date in figures anywhere");
  assert.equal((text.match(/Donation Inventory/g) || []).length, 0, what + ": the page's title (“Donation Inventory”) is not printed");
}

await check("a plain page: the print window prints its own lines over and under every page (date, title, the file's location, the page number)", async () => {
  await page.goto(pathToFileURL(plain).href);
  const pages = await printed(() => page.evaluate(() => window.print()));
  assert.ok(pages.length >= 2, pages.length + " pages");
  pages.forEach((pg, i) => {
    const top = pg.words.filter((w) => w.y > pg.height - MARGIN).map((w) => w.str).join(" "), bottom = pg.words.filter((w) => w.y < MARGIN).map((w) => w.str).join(" ");
    assert.match(top, /A plain page/, "page " + (i + 1) + ": the title over it (" + top + ")");
    assert.match(top, /\d{1,2}\/\d{1,2}\/\d{2,4}/, "page " + (i + 1) + ": the date over it (" + top + ")");
    assert.match(bottom, /file:\/\//, "page " + (i + 1) + ": the file's location under it (" + bottom + ")");
    assert.match(bottom, new RegExp("\\b" + (i + 1) + "/" + pages.length + "\\b"), "page " + (i + 1) + ": its number under it (" + bottom + ")");
  });
});

await ctx.addInitScript(SIGNED_IN);
await page.goto(file.href).catch((e) => console.log("FAIL the app's file did not open: " + String(e.message).split("\n")[0]));
await check("“Print the list”: the price list alone on paper, half an inch of margin on every side of every page", async () => {
  await page.click("#admin-btn");
  const pages = await printed(() => page.click("#list-print", { noWaitAfter: true }));
  clean(pages, "the price list");
  const text = all(pages);
  assert.match(pages[0].words.map((w) => w.str).join(" "), /Strongsville Emergency Food Bank: Donation price list/, "its heading is on the first page");
  for (const it of [LIST[0], LIST[LIST.length - 1]]) assert.ok(has(text, it.name), "“" + it.name + "” is printed");
  assert.ok(pages.length <= 2, "on " + pages.length + " pages");
});
await check("“Print these instructions”: the same", async () => {
  await page.click("#guide-btn");
  const pages = await printed(() => page.click("#guide-print", { noWaitAfter: true }));
  clean(pages, "the instructions");
  assert.match(all(pages), /Keep a printed copy of this page in the office\./);
  assert.ok(pages.length <= 2, "on " + pages.length + " pages");
  await page.click("#guide-back");
  await page.click("#home-btn");
});
await check("“Print this donation”, a donation of 40 lines: the same on each of its pages, and its total once", async () => {
  await page.click("#start-btn");
  await page.evaluate((items) => {
    const d = JSON.parse(localStorage.getItem("sfbdi.donation.v2"));
    d.lines = items.map((it, i) => ({ key: i + 1, id: it.id, name: it.name, cents: it.cents, qty: 2 }));
    localStorage.setItem("sfbdi.donation.v2", JSON.stringify(d));
    localStorage.setItem("sfbdi.at.sfbdi.donation.v2", String(Date.now() + 5));
  }, LIST.slice(0, 40));
  await page.reload();
  await page.click("#resume-btn");
  await page.click("#finish-btn");
  const pages = await printed(() => page.click("#finish-print", { noWaitAfter: true }));
  clean(pages, "the donation");
  assert.ok(pages.length >= 2, "40 lines take more than one page (" + pages.length + ")");
  const text = all(pages);
  assert.match(pages[0].words.map((w) => w.str).join(" "), /Strongsville Emergency Food Bank: Donation/);
  assert.equal((text.match(/Donation total/g) || []).length, 1, "the total is printed once");
  for (const it of [LIST[0], LIST[39]]) assert.ok(has(text, it.name), "“" + it.name + "” is printed");
});

await ctx.close().catch(() => {});
if (failed.length && process.env.PRINT_DEBUG) {       // what the browser itself wrote down about its print window
  try { console.log("     (the browser's own record of printing: " + JSON.stringify(JSON.parse(readFileSync(path.join(profile, "Default", "Preferences"), "utf8")).printing) + ")"); } catch (e) { console.log("     (no record: " + e.message + ")"); }
}
try { rmSync(work, { recursive: true, force: true }); } catch (e) { /* nothing more to do */ }
console.log("\n" + NAME + ": " + (done - failed.length) + " of " + done + " checks passed");
if (failed.length) { console.log("failed:\n  " + failed.join("\n  ")); process.exit(1); }
