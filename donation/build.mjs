// Puts the app together as ONE file that runs by double-clicking it on any PC: no install, no internet.
//   node donation/build.mjs            writes donation/SEFB-Donation-Inventory.html
//   node donation/build.mjs --check    fails when the committed file is not what the sources build
import { readFileSync, writeFileSync } from "node:fs";

const here = (name) => new URL(name, import.meta.url);
const read = (name) => readFileSync(here(name), "utf8");
const OUT = "SEFB-Donation-Inventory.html";

const data = JSON.parse(read("items.json"));
const inScript = (js) => js.replace(/<\/script/gi, "<\\/script");
const parts = {
  "/*CSS*/": read("style.css").replace(/<\/style/gi, "<\\/style"),
  "/*DATA*/": JSON.stringify(data).replace(/</g, "\\u003c"),
  "/*CORE*/": inScript(read("core.js")),
  "/*UI*/": inScript(read("ui.js")),
};
let html = read("page.html");
for (const [mark, text] of Object.entries(parts)) {
  if (html.split(mark).length !== 2) throw new Error("page.html must hold " + mark + " exactly once");
  html = html.replace(mark, () => text);
}

if (process.argv.includes("--check")) {
  if (read(OUT) !== html) { console.error(OUT + " is out of date: run node donation/build.mjs"); process.exit(1); }
  console.log(OUT + " is up to date");
} else {
  writeFileSync(here(OUT), html);
  console.log("wrote " + OUT + " (" + Math.round(html.length / 1024) + " KB, " + data.items.length + " items)");
}
