// Puts the app together as ONE file that runs by double-clicking it on a PC: no install, no internet.
//   node donation/build.mjs            writes donation/SEFB-Donation-Inventory.html
//   node donation/build.mjs --check    fails when the committed file is not what the sources build
//   node donation/build.mjs --check --since <git ref>
//                                      also fails when the file differs from the one at <git ref> and VERSION is not
//                                      higher than that file's, or when the file is the same and VERSION differs
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const here = (name) => new URL(name, import.meta.url);
const read = (name) => readFileSync(here(name), "utf8");
const OUT = "SEFB-Donation-Inventory.html";
// The version shown on the sign-in screen, Home and Help. Raise it once for each update that reaches main: 3.1, then
// 3.2, 3.3 and on (4.1 for a new release). The donation workflow checks it with --since: a pull request against the
// main it would merge into, and main against the commit it replaced (a failure there stops the deploy).
const VERSION = "3.1";

const sources = ["page.html", "style.css", "items.json", "core.js", "ui.js"].map(read);
const data = JSON.parse(sources[2]);
if (!/^[1-9]\d*\.[1-9]\d*$/.test(VERSION)) throw new Error("VERSION must be two numbers, like 3.1");
const version = VERSION;
// where the version is in the built file; --since reads it there (also in the file at an earlier commit)
const MARK = /<body\b[^>]*?\sdata-version="([^"]*)"[^>]*>/;
const inScript = (js) => js.replace(/<\/script/gi, "<\\/script");
const parts = {
  "/*VERSION*/": version,
  "/*CSS*/": sources[1].replace(/<\/style/gi, "<\\/style"),
  "/*DATA*/": JSON.stringify(data).replace(/</g, "\\u003c"),
  "/*CORE*/": inScript(sources[3]),
  "/*UI*/": inScript(sources[4]),
};
for (const [i, name] of [[1, "style.css"], [2, "items.json"], [3, "core.js"], [4, "ui.js"]]) {
  for (const mark of Object.keys(parts)) if (sources[i].includes(mark)) throw new Error(name + " must not contain " + mark);
}
let html = sources[0];
for (const [mark, text] of Object.entries(parts)) {
  if (html.split(mark).length !== 2) throw new Error("page.html must hold " + mark + " exactly once");
  html = html.replace(mark, () => text);
}
if ((html.match(MARK) || [])[1] !== version) throw new Error("page.html must put the version in <body data-version=\"/*VERSION*/\">");

if (process.argv.includes("--check")) {
  if (read(OUT) !== html) { console.error(OUT + " is out of date: run node donation/build.mjs"); process.exit(1); }
  console.log(OUT + " is up to date (version " + version + ")");
  const at = process.argv.indexOf("--since");
  if (at > 0) sinceCheck(process.argv[at + 1]);
} else {
  writeFileSync(here(OUT), html);
  console.log("wrote " + OUT + " (version " + version + ", " + Math.round(html.length / 1024) + " KB, " + data.items.length + " items)");
}

/** A changed file has a higher version than the one at `ref`; an unchanged one keeps it. Fails closed: a file at `ref`
 *  whose version cannot be read, or a git error other than "no such file there", stops the check. */
function sinceCheck(ref) {
  if (!ref) { console.error("--since needs a git ref"); process.exit(1); }
  const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
  try { git("rev-parse", "--verify", "--quiet", ref + "^{commit}"); }
  catch (err) { console.error("--since: no commit " + ref); process.exit(1); }
  let old;
  try { old = git("show", ref + ":donation/" + OUT); }
  catch (err) {
    if (/does not exist in|exists on disk, but not in/.test(String(err.stderr))) { console.log("no " + OUT + " at " + ref + ": nothing to compare"); return; }
    console.error("--since: could not read " + OUT + " at " + ref + ": " + String(err.stderr || err.message).trim()); process.exit(1);
  }
  const was = (old.match(MARK) || [])[1];
  if (was === undefined) { console.error("--since: no version found in " + OUT + " at " + ref); process.exit(1); }
  const blank = (f) => f.replace(MARK, (tag, v) => tag.replace('data-version="' + v + '"', 'data-version=""'));
  if (blank(old) === blank(html)) {
    if (was !== version) { console.error("The file is the same as at " + ref + ": keep its version, " + was + " (VERSION in build.mjs)."); process.exit(1); }
    console.log("the same file as at " + ref + " (version " + was + ")");
    return;
  }
  const num = (v) => (/^\d+\.\d+$/.test(v) ? v.split(".").map(Number) : null);
  const a = num(was), b = num(version);
  // before 3.1 a version was a release number and six letters and digits of the sources (3.172b48): any number is newer
  if (!a && !/^\d+\.[0-9a-f]{6}$/.test(was)) { console.error("--since: the version at " + ref + " (" + was + ") is neither 3.1-style nor the old kind"); process.exit(1); }
  const higher = a ? b[0] > a[0] || (b[0] === a[0] && b[1] > a[1]) : true;
  if (!higher) { console.error("The file changed since " + ref + " (version " + was + "): raise VERSION in build.mjs above " + was + "."); process.exit(1); }
  console.log("changed since " + ref + ": version " + was + " -> " + version);
}
