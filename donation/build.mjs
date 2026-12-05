// Puts the app together as ONE file that runs by double-clicking it on a PC: no install, no internet.
//   node donation/build.mjs            writes donation/SEFB-Donation-Inventory.html
//   node donation/build.mjs --check    fails when the committed file is not what the sources build
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const here = (name) => new URL(name, import.meta.url);
const read = (name) => readFileSync(here(name), "utf8");
const OUT = "SEFB-Donation-Inventory.html";
const RELEASE = "2";      // raise it when a new file is handed to the food bank

const sources = ["page.html", "style.css", "items.json", "core.js", "ui.js"].map(read);
const data = JSON.parse(sources[2]);
// The version shown on the first screen: the release number and a mark of exactly these sources,
// so two files that differ never show the same version (and the same sources always build the same file).
const version = RELEASE + "." + createHash("sha256").update(sources.join("\u0000")).digest("hex").slice(0, 6);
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

if (process.argv.includes("--check")) {
  if (read(OUT) !== html) { console.error(OUT + " is out of date: run node donation/build.mjs"); process.exit(1); }
  console.log(OUT + " is up to date (version " + version + ")");
} else {
  writeFileSync(here(OUT), html);
  console.log("wrote " + OUT + " (version " + version + ", " + Math.round(html.length / 1024) + " KB, " + data.items.length + " items)");
}
