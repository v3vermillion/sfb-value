// The rules other than the lookup (tests/lookup.test.mjs): the original list, money, quantities, the donation,
// the list editing, files, the password and the volunteers' sign-in.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const C = require("../core.js");
const { items, listDate } = JSON.parse(readFileSync(new URL("../items.json", import.meta.url), "utf8"));
const names = (list) => list.map((it) => it.name);
const item = (name) => items.find((it) => it.name === name);

test("the original list: every item has a name and a price, no name twice, the sheet's spelling slips corrected", () => {
  assert.equal(items.length, 120);
  assert.match(listDate, /^\d{4}-\d{2}-\d{2}$/);
  const seen = new Set();
  for (const it of items) {
    assert.deepEqual(Object.keys(it), ["id", "name", "cents", "store", "also"], it.name);
    assert.ok(it.name && it.name === it.name.trim(), it.name);
    assert.ok(Number.isInteger(it.cents) && it.cents > 0, it.name);
    assert.ok(!seen.has(C.norm(it.name)), "twice: " + it.name);
    seen.add(C.norm(it.name));
    assert.equal(it.also, C.cleanAlso(it.also), it.name);
  }
  assert.deepEqual(items.map((it) => it.id), Array.from({ length: 120 }, (_, i) => i + 1));
  assert.ok(!/sqeeze|talapia|crazins|medice\b|mouthwsh|freshner|15 0z|moore \)/i.test(names(items).join("\n")));
  assert.deepEqual(Array.from(new Set(items.map((it) => it.store))).sort(), ["", "Amazon", "Costco", "Dollar Tree", "Donated", "Giant Eagle", "Grocery Outlet", "Marc's", "Walmart", "Walmart / Dollar Tree"]);
  // the readings of the sheet that are not whole cents were rounded half up
  assert.deepEqual([item("Chicken - can - 12.5 oz").cents, item("Hot Dogs (Beef) 10 ct").cents, item("Ramen Noodles 3oz").cents], [224, 425, 30]);
  assert.deepEqual(C.readList({ items, changed: listDate }, items).items, items, "the original list is a list the app accepts as it is");
});

test("sorting reads numbers as numbers", () => {
  const got = names(C.sortItems([{ name: "Corn - 29 oz can" }, { name: "corn - 15 oz can" }, { name: "Applesauce 48 oz" }, { name: "Applesauce 6-pack" }]));
  assert.deepEqual(got, ["Applesauce 6-pack", "Applesauce 48 oz", "corn - 15 oz can", "Corn - 29 oz can"]);
});

test("prices: a comma is only a thousands separator; extra decimals are rounded half up", () => {
  assert.equal(C.parsePrice("1.5"), 150);
  assert.equal(C.parsePrice("$1.50"), 150);
  assert.equal(C.parsePrice(" $ 1.50 "), 150);
  assert.equal(C.parsePrice("0.98"), 98);
  assert.equal(C.parsePrice(".5"), 50);
  assert.equal(C.parsePrice("1."), 100);
  assert.equal(C.parsePrice("10"), 1000);
  assert.equal(C.parsePrice("1,000.00"), 100000);
  assert.equal(C.parsePrice("0"), 0);
  assert.equal(C.parsePrice("4.247"), 425);            // the way the sheet shows Hot Dogs (Beef)
  assert.equal(C.parsePrice("2.820"), 282);
  assert.equal(C.parsePrice("0.2983"), 30);
  assert.equal(C.parsePrice("2.2425"), 224);
  assert.equal(C.parsePrice("1.005"), 101);
  assert.equal(C.parsePrice("0.994"), 99);
  assert.equal(C.parsePrice("999999.99"), 99999999);
  for (const bad of ["", " ", "abc", "-1", "1.2.3", "1e3", ".", "$", "1,25", "1,5", ",5", "1 50", "1,00", "12,34.5", "1,0000", "1000000", "1.5x", "+5"]) assert.equal(C.parsePrice(bad), null, JSON.stringify(bad));
  assert.equal(C.priceNeedsConfirm(0), true);
  assert.equal(C.priceNeedsConfirm(2500), false);
  assert.equal(C.priceNeedsConfirm(2501), true);
  assert.equal(C.priceNeedsConfirm(98), false);
  assert.equal(C.formatMoney(0), "$0.00");
  assert.equal(C.formatMoney(5), "$0.05");
  assert.equal(C.formatMoney(123456), "$1,234.56");
});

test("quantity: whole numbers from 1; above 25 asks for confirmation", () => {
  assert.equal(C.parseQty("1"), 1);
  assert.equal(C.parseQty(" 30 "), 30);
  assert.equal(C.parseQty("012"), 12);
  for (const bad of ["", "0", "-2", "1.5", "abc", "12345", "1e2", "1,000", "5 5"]) assert.equal(C.parseQty(bad), null, bad);
  assert.equal(C.needsConfirm(25), false);
  assert.equal(C.needsConfirm(26), true);
});

test("donation: running total, the same item adds to its line, edits and removal", () => {
  const corn = item("Corn - 15 oz can"), tuna = item("Tuna 5 oz can");   // 0.76, 0.98
  let d = C.addLine([], corn, 3);
  d = C.addLine(d, tuna, 2);
  assert.equal(C.donationTotal(d), 3 * 76 + 2 * 98);
  assert.equal(d[0].name, "Tuna 5 oz can");
  assert.equal(C.findLine(d, corn).qty, 3);
  d = C.addLine(d, corn, 1);
  assert.equal(d.length, 2);
  assert.deepEqual([d[0].name, d[0].qty], ["Corn - 15 oz can", 4]);
  assert.equal(C.donationCount(d), 6);
  assert.equal(new Set(d.map((l) => l.key)).size, 2);
  d = C.setLineQty(d, C.findLine(d, tuna).key, 10);
  assert.equal(C.donationTotal(d), 4 * 76 + 10 * 98);
  d = C.removeLine(d, C.findLine(d, corn).key);
  assert.equal(C.donationTotal(d), 980);
  assert.equal(C.donationTotal([]), 0);
  assert.equal(C.canAdd(C.addLine([], corn, 9000), corn, 999), true);
  assert.equal(C.canAdd(C.addLine([], corn, 9000), corn, 1000), false);
});

test("donation: a line is what it shows. A changed price or another product under a reused id is a new line", () => {
  // a line of another price is another line (the app first brings a donation under way to the list's prices: followPrices)
  const milk = { id: 52, name: "Milk Gallon", cents: 349 };
  let d = C.addLine([], milk, 2);
  d = C.addLine(d, Object.assign({}, milk, { cents: 399 }), 3);
  assert.deepEqual(d.map((l) => [l.name, l.qty, l.cents]), [["Milk Gallon", 3, 399], ["Milk Gallon", 2, 349]]);
  assert.equal(C.donationTotal(d), 3 * 399 + 2 * 349);
  // an item deleted and another added under the same id (found by the audit: $21.00 shown where $44.00 was right)
  let e = C.addLine([], { id: 121, name: "Rice 5 lb bag", cents: 350 }, 4);
  e = C.addLine(e, { id: 121, name: "Ham - whole", cents: 1500 }, 2);
  assert.deepEqual(e.map((l) => [l.name, l.qty, l.cents]), [["Ham - whole", 2, 1500], ["Rice 5 lb bag", 4, 350]]);
  assert.equal(C.donationTotal(e), 4400);
  // a backup that renumbered the list: ids mean nothing to a line
  let f = C.addLine([], { id: 51, name: "Milk 1/2 gallon", cents: 229 }, 2);
  f = C.addLine(f, { id: 51, name: "Milk Gallon", cents: 349 }, 1);
  assert.equal(C.donationTotal(f), 2 * 229 + 349);
  // the two lines that share an id are still corrected one at a time
  const top = d[0].key;
  assert.deepEqual(C.setLineQty(d, top, 1).map((l) => l.qty), [1, 2]);
  assert.deepEqual(C.removeLine(d, top).map((l) => l.cents), [349]);
  // the same product under a new id (the list was reinstated) still adds to its line
  assert.equal(C.addLine(C.addLine([], milk, 1), Object.assign({}, milk, { id: 7 }), 1).length, 1);
});

test("money never drifts: 0.10 added thirty times is 3.00", () => {
  let d = [];
  for (let i = 0; i < 30; i++) d = C.addLine(d, { id: 1, name: "x", cents: 10 }, 1);
  assert.equal(C.formatMoney(C.donationTotal(d)), "$3.00");
});

test("donation under way: a price corrected in the list is its price too, as one line; a deleted product keeps its price", () => {
  const list = [{ id: 1, name: "Bread", cents: 200 }, { id: 2, name: "Tuna 5 oz can", cents: 110 }, { id: 3, name: "Rice", cents: 350 }];
  const lines = [
    { key: 4, id: 1, name: "Bread", cents: 200, qty: 1 },          // added after the correction
    { key: 3, id: 2, name: "Tuna 5 oz can", cents: 98, qty: 2 },
    { key: 2, id: 1, name: "Bread", cents: 148, qty: 2 },          // added before it
    { key: 1, id: 9, name: "Ham - whole", cents: 1500, qty: 1 },   // deleted from the list since
  ];
  const r = C.followPrices(lines, list);
  assert.deepEqual(r.lines.map((l) => [l.key, l.name, l.cents, l.qty]), [[4, "Bread", 200, 3], [3, "Tuna 5 oz can", 110, 2], [1, "Ham - whole", 1500, 1]], "the first line of a product keeps its place and key");
  assert.deepEqual(r.prices, [{ name: "Tuna 5 oz can", from: 98, to: 110 }, { name: "Bread", from: 148, to: 200 }]);
  assert.deepEqual(r.gone, ["Ham - whole"]);
  assert.equal(C.donationTotal(r.lines), 600 + 220 + 1500);
  assert.deepEqual(lines.map((l) => l.cents), [200, 98, 148, 1500], "the lines given are not changed");
  const again = C.followPrices(r.lines, list);
  assert.equal(again.lines, r.lines, "nothing more to change: the same lines");
  assert.deepEqual([again.prices, again.gone], [[], ["Ham - whole"]]);
  // the same product under a new id (the list was reinstated): the id follows, nothing is said
  const id = C.followPrices([{ key: 1, id: 7, name: "Rice", cents: 350, qty: 1 }], list);
  assert.deepEqual([id.lines[0].id, id.prices], [3, []]);
  // two lines that would pass 9,999 together stay two
  const big = C.followPrices([{ key: 2, id: 1, name: "Bread", cents: 200, qty: 9000 }, { key: 1, id: 1, name: "Bread", cents: 148, qty: 1000 }], list);
  assert.deepEqual(big.lines.map((l) => [l.cents, l.qty]), [[200, 9000], [200, 1000]]);
  assert.deepEqual(C.followPrices([], list), { lines: [], prices: [], gone: [] });
});

test("prices that followed the list: said once per product, from the first price to the last, and kept with the donation", () => {
  let said = C.addRepriced(undefined, [{ name: "Bread", from: 148, to: 200 }]);
  assert.deepEqual(said, [{ name: "Bread", from: 148, to: 200 }]);
  said = C.addRepriced(said, [{ name: "Bread", from: 200, to: 250 }, { name: "Tuna 5 oz can", from: 98, to: 110 }]);
  assert.deepEqual(said, [{ name: "Bread", from: 148, to: 250 }, { name: "Tuna 5 oz can", from: 98, to: 110 }], "corrected twice: one change");
  assert.deepEqual(C.addRepriced(said, [{ name: "Bread", from: 250, to: 148 }]), [{ name: "Tuna 5 oz can", from: 98, to: 110 }], "corrected back: not said");
  assert.deepEqual(said[0], { name: "Bread", from: 148, to: 250 }, "what was said before is not changed");
  const line = { key: 1, id: 1, name: "Bread", cents: 250, qty: 1 };
  const d = C.readDonation({ lines: [line], started: "2026-12-14T10:00:00.000Z", repriced: [{ name: "Bread", from: 148, to: 250 }, { name: "", from: 1, to: 2 }, { name: "X", from: 5, to: 5 }, { name: "Y", from: -1, to: 2 }, null] });
  assert.deepEqual(d.repriced, [{ name: "Bread", from: 148, to: 250 }], "only what can be said is kept");
  assert.equal("repriced" in C.readDonation({ lines: [line], repriced: "Bread" }), false);
  assert.equal("repriced" in C.readDonation({ lines: [line] }), false);
});

test("a stored donation is checked; the first version's shape is still read", () => {
  const old = C.readDonation([{ id: 5, name: "Corn - 15 oz can", cents: 76, qty: 3 }, { id: 9, name: "Bread", cents: 148, qty: 1 }]);
  assert.deepEqual(old.lines.map((l) => l.key), [1, 2]);
  assert.equal(old.finished, null);
  const now = C.readDonation({ lines: [{ key: 4, id: 5, name: "Corn - 15 oz can", cents: 76, qty: 3 }], started: "2026-12-05T10:00:00.000Z", changed: "2026-12-05T10:02:00.000Z", finished: "2026-12-05T10:03:00.000Z", listDate: "2026-11-01" });
  assert.deepEqual(now.lines, [{ key: 4, id: 5, name: "Corn - 15 oz can", cents: 76, qty: 3 }]);
  assert.equal(now.finished, "2026-12-05T10:03:00.000Z");
  assert.deepEqual(C.readDonation({ lines: [] }).lines, []);
  for (const bad of [null, "x", 5, {}, { lines: "x" }, [{ name: "x", cents: 1.5, qty: 1 }], [{ name: "x", cents: 5, qty: 0 }], [{ name: "", cents: 5, qty: 1 }], [{ name: "x", cents: -5, qty: 1 }], [null]]) assert.equal(C.readDonation(bad), null, JSON.stringify(bad));
  assert.deepEqual(C.readDonation([{ key: 1, name: "a", cents: 1, qty: 1 }, { key: 1, name: "b", cents: 1, qty: 1 }]).lines.map((l) => l.key), [1, 2], "keys are never shared");
  // a donation opened again after it was finished keeps the total and the time it was finished with (it may be in the paper log)
  const again = { lines: [{ key: 1, id: 9, name: "Bread", cents: 148, qty: 2 }], started: "2026-12-07T10:00:00.000Z", changed: "2026-12-07T10:05:00.000Z", finished: null, listDate: "2026-11-01" };
  assert.deepEqual(C.readDonation(Object.assign({ was: { cents: 296, finished: "2026-12-07T10:03:00.000Z" } }, again)).was, { cents: 296, finished: "2026-12-07T10:03:00.000Z" });
  assert.equal("was" in C.readDonation(again), false);
  for (const bad of [{ cents: 2.5, finished: "2026-12-07T10:03:00.000Z" }, { cents: -1, finished: "2026-12-07T10:03:00.000Z" }, { cents: 296 }, { cents: 296, finished: "soon" }, "x", 5])
    assert.equal("was" in C.readDonation(Object.assign({ was: bad }, again)), false, JSON.stringify(bad));
  // corrected once and being changed again: the finish before the last one is kept too, while it is not finished
  const twice = { cents: 444, finished: "2026-12-07T10:13:00.000Z", before: { cents: 296, finished: "2026-12-07T10:03:00.000Z", before: { cents: 1, finished: "2026-12-07T09:00:00.000Z" } } };
  assert.deepEqual(C.readDonation(Object.assign({ was: twice }, again)).was, { cents: 444, finished: "2026-12-07T10:13:00.000Z", before: { cents: 296, finished: "2026-12-07T10:03:00.000Z" } });
  assert.deepEqual(C.readDonation(Object.assign({}, again, { was: twice, finished: "2026-12-07T10:20:00.000Z" })).was, { cents: 444, finished: "2026-12-07T10:13:00.000Z" }, "a finished donation carries one earlier total");
  assert.deepEqual(C.readDonation(Object.assign({ was: { cents: 444, finished: "2026-12-07T10:13:00.000Z", before: "x" } }, again)).was, { cents: 444, finished: "2026-12-07T10:13:00.000Z" });
});

test("list editing: add, modify, duplicates and bad prices are refused; other names are tidied", () => {
  const ok = C.validateItem({ name: "  Rice  5 lb ", price: "3.5", store: " Walmart ", also: "uncle  bens; Minute rice,, minute Rice\nbrown rice" }, items, -1);
  assert.deepEqual(ok.item, { name: "Rice 5 lb", cents: 350, store: "Walmart", also: "uncle bens, Minute rice, brown rice" });
  assert.ok(C.validateItem({ name: "", price: "1" }, items, -1).errors.name);
  assert.ok(C.validateItem({ name: "milk gallon", price: "1" }, items, -1).errors.name, "duplicate, any capitals");
  assert.ok(C.validateItem({ name: "New thing", price: "one" }, items, -1).errors.price);
  assert.ok(C.validateItem({ name: "New thing", price: "1,25" }, items, -1).errors.price, "not saved as $125.00");
  const milk = item("Milk Gallon");
  assert.ok(C.validateItem({ name: "Milk Gallon", price: "3.59" }, items, milk.id).item, "an item may keep its own name");
  assert.ok(C.cleanAlso("x".repeat(30) + "," + Array.from({ length: 40 }, (_, i) => "word" + i).join(",")).length <= 400);
  const cut = C.cleanAlso("peanut butter natural creamy no stir 16 oz jar, pb");
  assert.equal(cut, "peanut butter natural creamy no stir 16, pb", "a name cut at 40 characters keeps no space at its end");
  assert.equal(C.cleanAlso(cut), cut, "cleaning twice changes nothing, so a backup copy of the list loads as the same list");
});

test("ids are never used twice", () => {
  assert.equal(C.nextId(items), 121);
  assert.equal(C.nextId([]), 1);
  assert.equal(C.nextId(items.slice(0, 119), 122), 122, "the newest item was deleted: its id does not come back");
  assert.equal(C.nextId(items, 5), 121);
});

test("a stored list is checked; one saved by the first version keeps working and gains the search words", () => {
  const v1 = { items: [{ id: 1, name: "Applesauce 24 oz", type: "Staple", group: "Fruit", cents: 299, store: "Walmart" }, { id: 108, name: "Mouthwsh", type: "Hygiene", group: "Hygiene", cents: 198, store: "" }, { id: 121, name: "Rice 5 lb bag", type: "", group: "", cents: 350, store: "" }], changed: "2026-12-05" };
  const r = C.readList(v1, items);
  assert.deepEqual(r.items[0], { id: 1, name: "Applesauce 24 oz", cents: 299, store: "Walmart", also: item("Applesauce 24 oz").also }, "her price is kept, Type and Group go, the words arrive");
  assert.deepEqual(r.items[1], { id: 108, name: "Mouthwsh", cents: 198, store: "", also: "" }, "her spelling is hers: a renamed item takes no words");
  assert.equal(r.items[2].also, "");
  assert.equal(r.nextId, 122);
  assert.equal(r.dirty, false);
  const edited = C.readList({ items: [{ id: 1, name: "Applesauce 24 oz", cents: 299, store: "", also: "" }], changed: "2026-12-06", nextId: 130, backup: "2026-12-06T10:00:00.000Z", dirty: true }, items);
  assert.equal(edited.items[0].also, "", "words the administrator removed stay removed");
  assert.deepEqual([edited.nextId, edited.backup, edited.dirty], [130, "2026-12-06T10:00:00.000Z", true]);
  for (const bad of [null, "x", {}, { items: "x" }, { items: [{ id: 1, name: "a", cents: 1.5 }] }, { items: [{ id: 1, name: "", cents: 1 }] }, { items: [null] }, { items: [{ id: 1, name: "a", cents: 1 }, { id: 2, name: "A", cents: 2 }] }]) assert.equal(C.readList(bad, items), null, JSON.stringify(bad));
});

test("backup: what is saved loads back the same, ids and search words included; anything else is refused", () => {
  const back = C.parseBackup(C.makeBackup(items, listDate, 125));
  assert.equal(back.listDate, listDate);
  assert.equal(back.nextId, 125);
  assert.deepEqual(back.items, items);
  const gap = items.filter((it) => it.id !== 47);
  assert.deepEqual(C.parseBackup(C.makeBackup(gap, listDate)).items.map((it) => it.id), gap.map((it) => it.id), "ids are kept, not renumbered");
  const v1 = JSON.stringify({ app: "sfb-donation-inventory", version: 1, listDate: "2026-12-05", items: [{ id: 1, name: "Rice", type: "Staple", group: "Side", cents: 350, store: "Walmart" }] });
  assert.deepEqual(C.parseBackup(v1).items, [{ id: 1, name: "Rice", cents: 350, store: "Walmart", also: "" }], "a backup of the first version loads");
  assert.equal(C.parseBackup(v1).noWords, true, "and is marked as made before the other names existed (the screen then keeps the original list's words)");
  assert.equal(back.noWords, false);
  assert.ok(!isNaN(Date.parse(back.savedAt)) && Math.abs(Date.now() - Date.parse(back.savedAt)) < 60000, "a copy carries the time it was saved");
  assert.equal(C.parseBackup(v1).savedAt, "", "an earlier copy has none");
  assert.equal(C.parseBackup(C.makeBackup(items, listDate, 125).replace(/"savedAt":\s*"[^"]*"/, '"savedAt":"not a time"')).savedAt, "");
  assert.equal(C.parseBackup("hello").error, "That file is not a backup copy from this app. Choose another file.");
  // a copy of an emptied list would replace every item with nothing
  const none = C.parseBackup(C.makeBackup([], listDate, 125));
  assert.equal(none.error, "That backup copy has no items in it, so it was not loaded. The price list was not changed. Choose another backup copy.");
  assert.equal(none.items, undefined, "nothing to load is handed on");
  // a copy cut short (a failed download, a full USB drive) is called damaged: it is a backup copy, and it cannot be used
  assert.equal(C.parseBackup(C.makeBackup(items, listDate, 125).slice(0, 700)).error, "That backup copy is damaged and cannot be read. Choose another backup copy.");
  assert.ok(C.parseBackup("hello").error);
  assert.ok(C.parseBackup("{}").error);
  assert.ok(C.parseBackup("null").error);
  assert.ok(C.parseBackup(JSON.stringify({ app: "sfb-donation-inventory", items: [{ name: "x", cents: -5 }] })).error);
  assert.ok(C.parseBackup(JSON.stringify({ app: "sfb-donation-inventory", items: [{ name: "x", cents: "5" }] })).error);
  assert.ok(C.parseBackup(JSON.stringify({ app: "sfb-donation-inventory", items: [{ name: "a", cents: 1 }, { name: "A", cents: 2 }] })).error);
  assert.deepEqual(C.parseBackup(JSON.stringify({ app: "sfb-donation-inventory", items: [{ id: 3, name: "a", cents: 1 }, { id: 3, name: "b", cents: 2 }] })).items.map((it) => it.id), [1, 2], "ids that clash are renumbered");

});

test("backup: the question before loading names each kind of difference truly", () => {
  const a = [{ id: 1, name: "Applesauce 24 oz", cents: 282, store: "Walmart", also: "musselmans" }, { id: 2, name: "Rice", cents: 350, store: "", also: "" },
    { id: 3, name: "Beans", cents: 99, store: "", also: "" }, { id: 4, name: "Tuna", cents: 120, store: "", also: "" }];
  const b = [{ id: 1, name: "Applesauce 24 Oz", cents: 282, store: "Walmart", also: "musselmans" }, { id: 2, name: "Rice", cents: 399, store: "", also: "" },
    { id: 3, name: "Beans", cents: 99, store: "Aldi", also: "" }, { id: 5, name: "Corn", cents: 80, store: "", also: "" }];
  assert.deepEqual(C.listDiff(a, b), { price: 1, onlyA: 1, onlyB: 1, other: 1, caps: 1 }, "capitals alone are not called a different store or other names");
  assert.deepEqual(C.listDiff(a, a), { price: 0, onlyA: 0, onlyB: 0, other: 0, caps: 0 });
  const long = { id: 9, name: "Peanut butter", cents: 299, store: "", also: C.cleanAlso("peanut butter natural creamy no stir 16 oz jar, pb") };
  const again = C.parseBackup(C.makeBackup([long], listDate, 10)).items;
  assert.deepEqual(C.listDiff([long], again), { price: 0, onlyA: 0, onlyB: 0, other: 0, caps: 0 }, "a copy just saved loads as the same list");
});

test("SHA-256 is the standard one", () => {
  assert.equal(C.sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(C.sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(C.sha256Hex("a".repeat(200)), "c2a908d98f5df987ade41b5fce213067efbcc21ef2240212a41e54b5e7c28ae5");
});

test("the sign-in: one username (capitals and spaces do not matter) and one password (exact); only a hash is kept", () => {
  assert.equal(C.normUser("  Test   VOLUNTEERS "), "test volunteers");
  assert.equal(C.normUser(null), "");
  const rec = C.makeSignIn("Test Volunteers", "Pass word 1!", "00112233445566778899aabbccddeeff");
  assert.deepEqual(Object.keys(rec).sort(), ["hash", "rounds", "salt"]);
  assert.ok(!JSON.stringify(rec).toLowerCase().includes("test volunteers") && !JSON.stringify(rec).includes("Pass word 1!"));
  assert.equal(C.checkSignIn("Test Volunteers", "Pass word 1!", rec), true);
  assert.equal(C.checkSignIn(" test  VOLUNTEERS", "Pass word 1!", rec), true, "the username's capitals and spaces do not matter");
  assert.equal(C.checkSignIn("Test Volunteers", "pass word 1!", rec), false, "the password's capitals do");
  assert.equal(C.checkSignIn("Test Volunteers", "Pass word 1! ", rec), false, "nor is a space added to it");
  assert.equal(C.checkSignIn("Test Volunteer", "Pass word 1!", rec), false);
  assert.equal(C.checkSignIn("Test VolunteersPass word 1!", "", rec), false, "the username and password cannot run together");
  assert.equal(C.checkSignIn("", "", rec), false);
  assert.equal(C.checkSignIn(null, undefined, rec), false);
  assert.equal(C.checkSignIn("Test Volunteers", "Pass word 1!", null), false);
  assert.equal(C.checkSignIn("Test Volunteers", "Pass word 1!", { salt: 5, rounds: 2000, hash: rec.hash }), false);
  assert.notEqual(C.makeSignIn("Test Volunteers", "Pass word 1!", "ffeeddccbbaa99887766554433221100").hash, rec.hash, "another salt, another hash");
  // the food bank's own: in the repository only as this record (the repository is public), written out, never computed
  // from a username and password written in the file
  const src = readFileSync(new URL("../core.js", import.meta.url), "utf8");
  assert.match(src, /^  const SIGN_IN = \{ salt: "[0-9a-f]{32}", rounds: PW_ROUNDS, hash: "[0-9a-f]{64}" \};$/m);
  for (const f of ["../core.js", "../ui.js"]) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /makeSignIn\(\s*["'`]/, f + ": no sign-in made from written words");
  assert.match(C.SIGN_IN.salt, /^[0-9a-f]{32}$/);
  assert.match(C.SIGN_IN.hash, /^[0-9a-f]{64}$/);
  assert.equal(C.SIGN_IN.rounds, 2000);
  for (const [u, p] of [["", ""], ["admin", "admin"], ["Test Volunteers", "Pass word 1!"], ["volunteer", "password"], ["SEFBValue", ""], ["SEFBValue", "SEFBValue"], ["SEFB Value", "password"]]) assert.equal(C.checkSignIn(u, p, C.SIGN_IN), false, u + " / " + p);
});

test("the username of version 3.4 is one word: SEFBValue signs in, the earlier SEFB Value does not", () => {
  // (with a stand-in password: the real one is nowhere in the repository)
  const rec = C.makeSignIn("SEFBValue", "Pass word 1!", "00112233445566778899aabbccddeeff");
  for (const u of ["SEFBValue", "sefbvalue", "SEFBVALUE", "  SEFBValue "]) assert.equal(C.checkSignIn(u, "Pass word 1!", rec), true, JSON.stringify(u));
  for (const u of ["SEFB Value", "sefb value", "SEFB  Value", "SEFB-Value", "SEFB_Value", "SEFBValu", "SEFBValues"]) assert.equal(C.checkSignIn(u, "Pass word 1!", rec), false, JSON.stringify(u));
  assert.equal(C.checkSignIn("SEFBValue", "pass word 1!", rec), false);
  // the file's own sign-in is a new one: not the record of versions 3.1 to 3.3, whose username had the space
  assert.notEqual(C.SIGN_IN.hash, "faeeea1501f62d6f6b80f24513edaee8f0d31fd3060517ccd8d148e94564167d", "core.js still holds the sign-in of version 3.3");
  assert.notEqual(C.SIGN_IN.salt, "b64ae0902195d4f9be385b42c177e816", "a new sign-in has a new salt");
  // nor the record of versions 3.4 to 3.8: the owner chose a new password for 3.9 (the username stayed)
  assert.notEqual(C.SIGN_IN.hash, "02a84751a14d62273a097fd01950e40b917b93ff39a6ea72d26e864a889a30c8", "core.js still holds the sign-in of version 3.8");
  assert.notEqual(C.SIGN_IN.salt, "54fa7b8c6ed1036d60e2ac367dec91e0", "a new sign-in has a new salt");
});

test("one sign-in, and no other password: nothing in the app makes, keeps or reads one", () => {
  for (const gone of ["makeAuth", "checkPassword", "passwordProblem", "usernameProblem", "readSignIn", "isResetHash", "isResetText"]) assert.equal(C[gone], undefined, gone);
  const ui = readFileSync(new URL("../ui.js", import.meta.url), "utf8"), page = readFileSync(new URL("../page.html", import.meta.url), "utf8");
  // what earlier versions kept in the browser is named once, to be removed, and never read
  assert.equal(ui.split("sfbdi.auth.v1").length - 1, 1);
  assert.equal(ui.split("sfbdi.signin.v1").length - 1, 1);
  assert.match(ui, /const RETIRED = \["sfbdi\.auth\.v1", "sfbdi\.signin\.v1", "sfbdi\.locked"\];/);
  assert.doesNotMatch(ui, /KEY\.(auth|signin)\b/);
  assert.doesNotMatch(ui, /checkSignIn\((?![^)]*C\.SIGN_IN\))/, "the sign-in is checked against the file's own record only");
  assert.equal(page.split('type="password"').length - 1, 1, "one password box: the sign-in's");
  assert.doesNotMatch(page + ui + readFileSync(new URL("../core.js", import.meta.url), "utf8"), /administrator password|reset-password|Change password|Change volunteers/i);
});

test("a backup copy is the price list only: administrator or sign-in data in an old or altered copy is not read", () => {
  const copy = JSON.parse(C.makeBackup([{ id: 1, name: "Jam 18 oz", cents: 250, store: "Walmart", also: "jelly" }], "2026-12-01", 2, "2026-12-01T15:00:00.000Z"));
  assert.deepEqual(Object.keys(copy).sort(), ["app", "items", "listDate", "listStamp", "nextId", "savedAt", "version"]);
  const forged = C.makeSignIn("Someone Else", "Other pass 2", "ffeeddccbbaa99887766554433221100");
  Object.assign(copy, { auth: { salt: "salt1", rounds: 2000, hash: "00".repeat(32), set: "2026-12-05" }, signin: forged, SIGN_IN: forged, "sfbdi.signin.v1": forged, "sfbdi.auth.v1": forged });
  const r = C.parseBackup(JSON.stringify(copy));
  assert.deepEqual(Object.keys(r).sort(), ["items", "listDate", "listStamp", "nextId", "noWords", "savedAt"]);
  assert.deepEqual(r.items, [{ id: 1, name: "Jam 18 oz", cents: 250, store: "Walmart", also: "jelly" }]);
  assert.ok(!JSON.stringify(r).includes(forged.hash));
});
