import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const C = require("../core.js");
const { items, listDate } = JSON.parse(readFileSync(new URL("../items.json", import.meta.url), "utf8"));
const names = (list) => list.map((it) => it.name);

test("the starting list: every item has a name and a price, no name twice", () => {
  assert.equal(items.length, 120);
  assert.match(listDate, /^\d{4}-\d{2}-\d{2}$/);
  const seen = new Set();
  for (const it of items) {
    assert.ok(it.name && it.name === it.name.trim(), it.name);
    assert.ok(Number.isInteger(it.cents) && it.cents > 0, it.name);
    assert.ok(!seen.has(C.norm(it.name)), "twice: " + it.name);
    seen.add(C.norm(it.name));
  }
  assert.equal(new Set(items.map((it) => it.id)).size, items.length);
});

test("spec example: 'cereal' or 'cer' shows the two cereals", () => {
  for (const q of ["cereal", "cer", "CER", "Cereal", "  cer"]) {
    assert.deepEqual(names(C.search(items, q).starts), ["Cereal - family -18-24oz", "Cereal - small 8-12oz"], q);
  }
});

test("spec example: 'C' shows the thirteen items of the spec and nothing else", () => {
  const want = ["Carrots 1 lb", "Cereal - family -18-24oz", "Cereal - small 8-12oz", "Cheese - American 16 slices",
    "Cheese - American 24 slices", "Cheese - shredded 16 oz bag", "Cheese - Shredded Bag 8 oz", "Chicken - can - 12.5 oz",
    "Chicken Thighs 6/1lb", "Chicken Nugget", "Condiment", "Corn - 15 oz can", "Corn - 29 oz can"];
  for (const q of ["C", "c"]) {
    const r = C.search(items, q);
    const got = names(r.starts);
    for (const w of want) assert.ok(got.includes(w), w);
    assert.ok(got.every((n) => /^c/i.test(n)));
    assert.deepEqual(r.words, [], "one letter never lists other words");
  }
});

test("search: nothing typed lists everything in order; punctuation is not needed; later words are listed apart", () => {
  const all = C.search(items, "");
  assert.equal(all.starts.length, items.length);
  assert.deepEqual(names(all.starts), names(C.sortItems(items)));
  assert.deepEqual(names(C.search(items, "cereal family").starts), ["Cereal - family -18-24oz"]);
  assert.deepEqual(names(C.search(items, "spaghetti os").starts), ["Spaghetti-O's 15 oz"]);
  const soap = C.search(items, "soap");
  assert.deepEqual(soap.starts, []);
  assert.deepEqual(names(soap.words), ["Bar of Soap", "Dish Soap", "Hand (Liquid) Soap"]);
  const beans = C.search(items, "beans");
  assert.deepEqual(names(beans.starts), ["Beans - misc - 15 oz"]);
  assert.ok(names(beans.words).includes("Green Beans - 15 oz can"));
  assert.deepEqual(C.search(items, "zzz"), { starts: [], words: [] });
});

test("sorting reads numbers as numbers", () => {
  const got = names(C.sortItems([{ name: "Corn - 29 oz can" }, { name: "corn - 15 oz can" }, { name: "Applesauce 48 oz" }, { name: "Applesauce 6-pack" }]));
  assert.deepEqual(got, ["Applesauce 6-pack", "Applesauce 48 oz", "corn - 15 oz can", "Corn - 29 oz can"]);
});

test("prices", () => {
  assert.equal(C.parsePrice("1.5"), 150);
  assert.equal(C.parsePrice("$1.50"), 150);
  assert.equal(C.parsePrice("0.98"), 98);
  assert.equal(C.parsePrice(".5"), 50);
  assert.equal(C.parsePrice("10"), 1000);
  assert.equal(C.parsePrice("1,000.00"), 100000);
  assert.equal(C.parsePrice("0"), 0);
  for (const bad of ["", "abc", "1.234", "-1", "1.2.3", "1e3", "."]) assert.equal(C.parsePrice(bad), null, bad);
  assert.equal(C.formatMoney(0), "$0.00");
  assert.equal(C.formatMoney(5), "$0.05");
  assert.equal(C.formatMoney(123456), "$1,234.56");
});

test("quantity: whole numbers from 1; above 25 asks for confirmation", () => {
  assert.equal(C.parseQty("1"), 1);
  assert.equal(C.parseQty(" 30 "), 30);
  for (const bad of ["", "0", "-2", "1.5", "abc", "12345", "1e2"]) assert.equal(C.parseQty(bad), null, bad);
  assert.equal(C.needsConfirm(25), false);
  assert.equal(C.needsConfirm(26), true);
});

test("donation: running total, same item adds to its line, edits and removal", () => {
  const corn = items.find((it) => it.name === "Corn - 15 oz can");       // 0.76
  const tuna = items.find((it) => it.name === "Tuna 5 oz can");          // 0.98
  let d = C.addLine([], corn, 3);
  d = C.addLine(d, tuna, 2);
  assert.equal(C.donationTotal(d), 3 * 76 + 2 * 98);
  assert.equal(d[0].name, "Tuna 5 oz can");
  d = C.addLine(d, corn, 1);
  assert.equal(d.length, 2);
  assert.deepEqual([d[0].name, d[0].qty], ["Corn - 15 oz can", 4]);
  assert.equal(C.donationCount(d), 6);
  d = C.setLineQty(d, tuna.id, 10);
  assert.equal(C.donationTotal(d), 4 * 76 + 10 * 98);
  d = C.removeLine(d, corn.id);
  assert.equal(C.donationTotal(d), 980);
  assert.equal(C.donationTotal([]), 0);
});

test("donation: a price changed in the list does not change a donation under way", () => {
  const item = { id: 1, name: "Milk Gallon", cents: 349 };
  let d = C.addLine([], item, 1);
  d = C.addLine(d, Object.assign({}, item, { cents: 999 }), 1);
  assert.equal(C.donationTotal(d), 698);
});

test("money never drifts: 0.10 added thirty times is 3.00", () => {
  let d = [];
  for (let i = 0; i < 30; i++) d = C.addLine(d, { id: 1, name: "x", cents: 10 }, 1);
  assert.equal(C.formatMoney(C.donationTotal(d)), "$3.00");
});

test("list editing: add, modify, duplicates and bad prices are refused", () => {
  const ok = C.validateItem({ name: "  Rice  5 lb ", type: "Staple", group: "Side", price: "3.5", store: "Walmart" }, items, -1);
  assert.deepEqual(ok.item, { name: "Rice 5 lb", type: "Staple", group: "Side", cents: 350, store: "Walmart" });
  assert.ok(C.validateItem({ name: "", price: "1" }, items, -1).errors.name);
  assert.ok(C.validateItem({ name: "milk gallon", price: "1" }, items, -1).errors.name, "duplicate, any capitals");
  assert.ok(C.validateItem({ name: "New thing", price: "one" }, items, -1).errors.price);
  const milk = items.find((it) => it.name === "Milk Gallon");
  assert.ok(C.validateItem({ name: "Milk Gallon", price: "3.59" }, items, milk.id).item, "an item may keep its own name");
  assert.equal(C.nextId(items), 121);
  assert.equal(C.nextId([]), 1);
});

test("spreadsheet export quotes what needs quoting", () => {
  const csv = C.toCSV([{ name: 'Soup, "big"', type: "Staple", group: "Soup", cents: 172, store: "Walmart" }]);
  assert.equal(csv, 'Description,Type,Group,Price,Store\r\n"Soup, ""big""",Staple,Soup,1.72,Walmart\r\n');
});

test("backup: what is saved loads back the same; anything else is refused", () => {
  const back = C.parseBackup(C.makeBackup(items, listDate));
  assert.equal(back.listDate, listDate);
  assert.deepEqual(back.items.map((it) => [it.name, it.cents, it.type, it.group, it.store]), items.map((it) => [it.name, it.cents, it.type, it.group, it.store]));
  assert.ok(C.parseBackup("hello").error);
  assert.ok(C.parseBackup("{}").error);
  assert.ok(C.parseBackup(JSON.stringify({ app: "sfb-donation-inventory", items: [{ name: "x", cents: -5 }] })).error);
  assert.ok(C.parseBackup(JSON.stringify({ app: "sfb-donation-inventory", items: [{ name: "a", cents: 1 }, { name: "A", cents: 2 }] })).error);
});

test("password: SHA-256 is the standard one; only the right password opens", () => {
  assert.equal(C.sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(C.sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(C.sha256Hex("a".repeat(200)), "c2a908d98f5df987ade41b5fce213067efbcc21ef2240212a41e54b5e7c28ae5");
  const auth = C.makeAuth("pantry2026", "salt1");
  assert.ok(!JSON.stringify(auth).includes("pantry2026"));
  assert.equal(C.checkPassword("pantry2026", auth), true);
  assert.equal(C.checkPassword("Pantry2026", auth), false);
  assert.equal(C.checkPassword("", auth), false);
  assert.equal(C.checkPassword("pantry2026", null), false);
  assert.notEqual(C.makeAuth("pantry2026", "salt2").hash, auth.hash);
  assert.ok(C.passwordProblem("abc", "abc"));
  assert.ok(C.passwordProblem("abcd", "abce"));
  assert.equal(C.passwordProblem("abcd", "abcd"), "");
});
