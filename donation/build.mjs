// Puts the app together as ONE file that runs by double-clicking it on a PC: no install, no internet.
//   node donation/build.mjs            writes donation/SEFB-Donation-Inventory.html
//   node donation/build.mjs --check    fails when the committed file is not what the sources build
//   node donation/build.mjs --check --since <git ref>
//                                      also fails when VERSION does not name this file alone: see sinceCheck (needs
//                                      the whole git history, not a shallow clone)
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const here = (name) => new URL(name, import.meta.url);
const read = (name) => readFileSync(here(name), "utf8");
const OUT = "SEFB-Donation-Inventory.html";
// The version shown on the sign-in screen, Home and Help. Raise it once for each update that reaches main: 3.1, then
// 3.2, 3.3 and on (4.1 for a new release). The donation workflow checks it with --since: a pull request against the
// main it would merge into, and main against the commit it replaced, each with main's history (a failure on main
// stops the deploy).
const VERSION = "3.8";

const sources = ["page.html", "style.css", "items.json", "core.js", "ui.js"].map(read);
// The food bank's logo: its own file (the header of strongsvillefoodbank.org), byte for byte, carried inside the page.
const logo = "data:image/png;base64," + readFileSync(here("logo.png")).toString("base64");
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
  "/*LOGO*/": logo,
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

/**
 * A version names one file, ever. Checked against `ref` and every earlier state of the file on its first-parent line
 * (main's own history, the files that were deployed):
 * - the same file as at `ref` keeps its version (the same file with another version is another file);
 * - a file that was there before, byte for byte, may come back under its own version (a revert, a rollback);
 * - any other file needs a version higher than every version the file has had (also one whose version alone was raised);
 * - and no other file ever had this version (two pull requests that raised it to the same number: the second one fails
 *   here, on its merge and on every later run, until its version is raised).
 * Fails closed: a shallow clone (its history is cut), a file at `ref` whose version cannot be read, or a git error
 * other than "no such file there", stops the check.
 */
function sinceCheck(ref) {
  if (!ref) { console.error("--since needs a git ref"); process.exit(1); }
  const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
  try { git("rev-parse", "--verify", "--quiet", ref + "^{commit}"); }
  catch (err) { console.error("--since: no commit " + ref); process.exit(1); }
  if (git("rev-parse", "--is-shallow-repository").trim() !== "false") {
    console.error("--since needs the whole history (a shallow clone cuts it): git fetch --unshallow, or check out with fetch-depth: 0");
    process.exit(1);
  }
  const fileAt = (commit) => {
    try { return git("show", commit + ":donation/" + OUT); }
    catch (err) {
      if (/does not exist in|exists on disk, but not in/.test(String(err.stderr))) return null;
      console.error("--since: could not read " + OUT + " at " + commit + ": " + String(err.stderr || err.message).trim()); process.exit(1);
    }
  };
  const versionOf = (f, at) => {
    const v = (f.match(MARK) || [])[1];
    if (v === undefined) { console.error("--since: no version found in " + OUT + " at " + at); process.exit(1); }
    return v;
  };
  // before 3.1 a version was a release number and six letters and digits of the sources (3.172b48): older than any 3.1-style one
  const num = (v) => (/^\d+\.\d+$/.test(v) ? v.split(".").map(Number) : null);
  const older = (v) => {
    if (num(v)) return false;
    if (/^\d+\.[0-9a-f]{6}$/.test(v)) return true;
    console.error("--since: a version (" + v + ") is neither 3.1-style nor the old kind"); process.exit(1);
  };
  const above = (b, a) => b[0] > a[0] || (b[0] === a[0] && b[1] > a[1]);
  // every state of the file on the first-parent line up to `ref`, newest first
  const commits = git("log", "--first-parent", "--format=%H", ref, "--", ":(top)donation/" + OUT).split("\n").filter(Boolean);
  const states = commits.map((c) => ({ c: c.slice(0, 12), f: fileAt(c) })).filter((x) => x.f !== null).map((x) => Object.assign(x, { v: versionOf(x.f, x.c) }));
  const old = fileAt(ref);
  if (old === null && !states.length) { console.log("no " + OUT + " at " + ref + " or before it: nothing to compare"); return; }
  const was = old === null ? "" : versionOf(old, ref);
  const top = states.map((x) => x.v).filter((v) => !older(v)).map(num).reduce((m, v) => (!m || above(v, m) ? v : m), null);
  const raise = top ? "raise VERSION in build.mjs above " + top.join(".") + ", the highest version it has had." : "raise VERSION in build.mjs.";
  const other = states.find((x) => x.v === version && x.f !== html);
  if (other) { console.error("Version " + version + " already named another file (at " + other.c + "): " + raise); process.exit(1); }
  if (old === html) { console.log("the same file as at " + ref + " (version " + was + ")"); return; }
  const same = states.find((x) => x.f === html);
  if (same) { console.log("the file at " + same.c + " (version " + version + ") again: a rollback"); return; }
  // changed, or only its version raised (a version that named two files is mended so)
  if (top && !above(num(version), top)) { console.error("The file changed since " + ref + (was ? " (version " + was + ")" : "") + ": " + raise); process.exit(1); }
  console.log("changed since " + ref + ": version " + (was || "none") + " -> " + version);
}
