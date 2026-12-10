// The lookup: the specification's "begins with" list, and under it the smart fill (word order, plurals, sizes,
// other names and brands, misspellings). Measured on entries nobody tuned the code to one by one:
//   tests/lookup-entries.json : 515 entries: the December 2026 audit (a first set and a second, held-out one), the
//                               entries the review of the second build found wrong ("review") and those of the
//                               mock shift of December 7 ("shift")
//   mechanical misspellings   : every leading word of every name, damaged once in each of four ways
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const C = require("../core.js");
const { items } = JSON.parse(readFileSync(new URL("../items.json", import.meta.url), "utf8"));
const entries = JSON.parse(readFileSync(new URL("./lookup-entries.json", import.meta.url), "utf8"));
const names = (list) => list.map((it) => it.name);
const find = (typed) => C.search(items, typed);
const sure = (r) => names(r.starts.concat(r.others));
const offered = (r) => names(r.starts.concat(r.others, ...r.fixes.map((f) => f.items), r.closest));

/** The rule of the first version, kept here to prove the first group never changes. */
function beginsWith(typed) {
  const q = C.norm(typed), lq = C.loose(typed);
  if (!q) return names(C.sortItems(items));
  return names(C.sortItems(items).filter((it) => C.norm(it.name).startsWith(q) || (lq && C.loose(it.name).startsWith(lq))));
}

test("spec example: 'cereal' or 'cer' shows the two cereals and nothing else", () => {
  for (const q of ["cereal", "cer", "CER", "Cereal", "  cer", "cErEaL"]) {
    const r = find(q);
    assert.deepEqual(names(r.starts), ["Cereal - family -18-24oz", "Cereal - small 8-12oz"], q);
    assert.equal(r.others.length + r.fixes.length + r.closest.length, 0, q);
  }
});

test("spec example: 'C' shows the thirteen items of the spec; every row begins with C; nothing else is listed", () => {
  const want = ["Carrots 1 lb", "Cereal - family -18-24oz", "Cereal - small 8-12oz", "Cheese - American 16 slices",
    "Cheese - American 24 slices", "Cheese - shredded 16 oz bag", "Cheese - Shredded Bag 8 oz", "Chicken - can - 12.5 oz",
    "Chicken Thighs 6/1lb", "Chicken Nugget", "Condiment", "Corn - 15 oz can", "Corn - 29 oz can"];
  for (const q of ["C", "c"]) {
    const r = find(q), got = names(r.starts);
    for (const w of want) assert.ok(got.includes(w), w);
    assert.ok(got.every((n) => /^c/i.test(n)));
    assert.equal(got.length, 16);                 // + Cleanser, Clothes Detergent, Conditioner from the sheet's hygiene rows
    assert.equal(r.others.length + r.fixes.length + r.closest.length, 0, "one letter lists only names that begin with it");
  }
});

test("the 'begins with' group is exactly the first version's rule, for every beginning of every name and of every test entry", () => {
  const inputs = new Set([""]);
  for (const it of items) for (const s of [it.name, C.loose(it.name)]) for (let i = 1; i <= s.length; i++) inputs.add(s.slice(0, i));
  for (const e of entries) for (let i = 1; i <= e.typed.length; i++) inputs.add(e.typed.slice(0, i));
  for (const q of inputs) assert.deepEqual(names(find(q).starts), beginsWith(q), JSON.stringify(q));
  assert.ok(inputs.size > 5000);
});

test("nothing typed lists everything in order; one item is never listed twice", () => {
  const all = find("");
  assert.deepEqual(names(all.starts), names(C.sortItems(items)));
  for (const e of entries) { const got = offered(find(e.typed)); assert.equal(new Set(got).size, got.length, e.typed); }
});

test("test entries: the right product is among the first three rows offered", () => {
  const score = {};
  for (const e of entries) {
    if (e.kind === "not-in-list" || e.kind === "brand-alone") continue;
    const k = e.set + "/" + e.kind, s = (score[k] = score[k] || { n: 0, ok: 0, miss: [] });
    s.n++;
    if (offered(find(e.typed)).slice(0, 3).some((n) => e.expected.includes(n))) s.ok++; else s.miss.push(e.typed);
  }
  assert.equal(score["gold/prefix"].ok, score["gold/prefix"].n, "a correct beginning always finds its product");
  for (const k of Object.keys(score)) assert.ok(score[k].ok / score[k].n >= 0.95, k + " " + score[k].ok + "/" + score[k].n + " missed: " + score[k].miss.join(", "));
});

test("a product that is not on the list is never shown as a match (at most as a labelled guess)", () => {
  for (const e of entries.filter((x) => x.kind === "not-in-list")) assert.deepEqual(sure(find(e.typed)), [], e.typed);
  for (const q of ["dog food", "coffee", "diapers", "sugar", "crackers", "cookies", "oil", "peanuts", "rice cakes", "corn starch"]) assert.deepEqual(offered(find(q)), [], q);
});

test("a real word for another product is never 'corrected' into a product of the list", () => {
  for (const q of ["flour", "beer", "sour cream", "spices", "sardines", "sweets", "pepper", "salt", "ham", "cherries", "cherry", "coke", "custard", "marinade", "fries", "eggo", "cash"]) {
    const r = find(q);
    assert.deepEqual(offered(r), [], q);                // flour is not floor, beer is not beef
    assert.ok(r.unlisted.length > 0, q);
  }
  assert.deepEqual(find("chocolate milk").unlisted, ["chocolate"]);
  assert.deepEqual(names(find("chocolate milk").closest), ["Milk 1/2 gallon", "Milk Gallon"], "the part the list does know is still offered, labelled");
  // the list always wins: once an item or an "also found by" word exists for it, it is found
  const more = items.concat([{ id: 900, name: "Flour 5 lb bag", cents: 250, store: "", also: "sugar" }]);
  assert.deepEqual(names(C.search(more, "flour").starts), ["Flour 5 lb bag"]);
  assert.deepEqual(names(C.search(more, "sugar").others), ["Flour 5 lb bag"]);
});

test("a brand that spans several kinds of product names no price: alone it finds nothing; with the product it finds the product", () => {
  for (const e of entries.filter((x) => x.kind === "brand-alone")) assert.deepEqual(sure(find(e.typed)), [], e.typed);
  for (const [q, want, ignored] of [["kraft mac and cheese", "Macaroni and Cheese 7.25 oz box", ["kraft"]], ["del monte green beans", "Green Beans - 15 oz can", ["del", "monte"]],
    ["kroger green beans", "Green Beans - 15 oz can", ["kroger"]], ["aldi peanut butter", "Peanut Butter - large - 50-65 oz", ["aldi"]], ["campbells tomato soup", "Soup - (Tomato-based) - 10.75 oz can", ["campbells"]],
    ["creamy peanut butter", "Peanut Butter - large - 50-65 oz", ["creamy"]], ["white bread", "Bread", ["white"]], ["chunk light tuna", "Tuna 5 oz can", ["chunk", "light"]]]) {
    const r = find(q);
    assert.deepEqual(sure(r), [], q + ": not a match");
    assert.deepEqual(r.fixes, [], q);
    assert.equal(names(r.closest)[0], want, q);
    assert.deepEqual(r.ignored, ignored, q);
  }
  assert.deepEqual(names(find("whole milk").closest), ["Milk 1/2 gallon", "Milk Gallon"], "a size word in the name does not hide the rest of the family");
  assert.deepEqual(names(find("foaming hand soap").closest), ["Hand (Liquid) Soap"]);
});

test("a number typed first is how many, not a size: it is left out of the lookup and reported", () => {
  const tuna = find("12 cans of tuna");
  assert.equal(tuna.count, "12");
  assert.deepEqual(sure(tuna), ["Tuna 5 oz can", "Tuna 12 oz can"], "both sizes, not only the one whose size is the count");
  const tp = find("6 rolls of toilet paper");
  assert.equal(tp.count, "6");
  assert.deepEqual(sure(tp), ["Toilet Paper /Roll", "Toilet Paper 6 Pack"]);
  assert.equal(sure(find("16 peanut butter")).length, 3);
  assert.equal(sure(find("12 applesauce")).length, 5);
  assert.deepEqual([find("18 eggs").count, sure(find("18 eggs")).length], ["18", 3], "a size without a unit is shown with the others; the volunteer chooses");
  // a unit after the number, a fraction, or a number that is one of the item's other names: a size, as before
  for (const [q, want] of [["12 oz tuna", ["Tuna 12 oz can"]], ["15oz corn", ["Corn - 15 oz can"]], ["15 ounce corn", ["Corn - 15 oz can"]], ["6 pack toilet paper", ["Toilet Paper 6 Pack"]],
    ["12 squeeze applesauce", ["Applesauce 12-Squeeze Pouch"]], ["1/2 gallon milk", ["Milk 1/2 gallon"]], ["80/20 ground beef", ["Ground Beef - 80/20 1lb"]], ["409 cleaner", ["Kitchen & Bath Cleaner"]],
    ["24 slices cheese", ["Cheese - American 24 slices"]], ["5 lb potatoes", ["Potatoes 5 lb bag"]], ["10 ct hot dogs", ["Hot Dogs (Beef) 10 ct", "Hot Dogs (Turkey & Pork) 10 ct."]]]) {
    const r = find(q);
    assert.equal(r.count, "", q);
    assert.deepEqual(sure(r), want, q);
  }
  for (const q of ["12 o", "12 ou", "12 oun", "12 pac", "12 c", "12 ca", "12"]) assert.equal(find(q).count, "", q + ": a unit may still be coming");
  assert.equal(find("corn 15").count, "", "a number after the product is a size");
});

test("what the item is decides what is offered for a partly known entry", () => {
  const close = (q) => names(find(q).closest);
  // a brand or a describing word in front of the product's own word
  assert.deepEqual(close("dial soap"), ["Bar of Soap", "Dish Soap", "Hand (Liquid) Soap"]);
  for (const q of ["frozen vegetables", "del monte vegetables"]) assert.deepEqual(close(q), ["Mixed Vegetables 15 oz can"], q + ": what “vegetables” alone finds");
  assert.deepEqual(close("gain detergent"), ["Clothes Detergent", "Dishwasher Detergent"]);
  assert.deepEqual(close("frozen chicken"), ["Chicken - can - 12.5 oz", "Chicken Nugget", "Chicken Thighs 6/1lb"]);
  assert.deepEqual(find("del monte green beans").rest, "green beans");
  assert.deepEqual(find("a jar of peanut butter").rest, "peanut butter");
  assert.deepEqual(find("Kraft mac and cheese").rest, "mac and cheese");
  // an item named by fewer of the words than another item's whole name is not close
  for (const q of ["creamy peanut butter", "chunky peanut butter", "a jar of peanut butter"]) assert.ok(!close(q).includes("Butter - Case 4/1lb packs"), q);
  assert.deepEqual(close("del monte green beans"), ["Green Beans - 15 oz can", "Green Beans 28 oz can"]);
  // the last word says what the product is: its rows come first
  assert.ok(close("chicken noodle soup").slice(0, 7).every((n) => /^Soup/.test(n)));
  assert.deepEqual(close("chicken ramen")[0], "Ramen Noodles 3oz");
  // ... and when that word is known as another product, nothing of the list is close
  for (const [q, said] of [["chicken gravy", ["gravy"]], ["peanut butter crackers", ["crackers"]], ["cheese crackers", ["crackers"]], ["corn syrup", ["syrup"]], ["canned sweet potatoes", ["sweet potatoes"]], ["philadelphia cream cheese", ["cream cheese"]]]) {
    const r = find(q);
    assert.deepEqual(offered(r), [], q);
    assert.deepEqual(r.unlisted, said, q);
  }
  assert.deepEqual([find("cream cheese").unlisted, find("cream cheese").allOther], [["cream cheese"], true], "a product of two words is named as one");
  assert.equal(find("sugar cookies").allOther, true);
  // but: "in" and "with" put the product first, "and" joins two, and "cups" is a packing word here
  assert.deepEqual(close("tuna in water"), ["Tuna 5 oz can", "Tuna 12 oz can"]);
  assert.deepEqual(find("tuna in water").rest, "tuna");
  assert.equal(close("chips and salsa").length, 6);
  assert.deepEqual(close("fruit cups"), ["Fruit 15 oz can", "Fruit 20 oz can"]);
  assert.deepEqual(find("peanut brittle").unlisted, [], "'peanut' is a word of the list: not called unlisted");
});

test("what the review of the second build found", () => {
  const first = (q) => sure(find(q));
  for (const q of ["tomatoes", "tomatos", "canned tomatoes", "can of tomatoes", "cans of tomatoes"]) assert.deepEqual(offered(find(q)), [], q + ": not the tomato soup");
  assert.equal(first("tomato").length, 2, "the soup's own word still finds it");
  assert.deepEqual([first("puddings"), first("broths")], [["Bakery (Jell-O /Pudding Mix) 3 oz"], ["Soup - (Broth-based) 32 oz carton"]]);
  assert.deepEqual(first("medium peanut butter"), ["Peanut Butter - med -28- 40 oz"], "'medium' is the sheet's 'med'");
  assert.deepEqual(first("pasta sauce medium"), ["Pasta sauce - med - 24-29 oz"]);
  assert.equal(first("medium").length, 6);
  assert.deepEqual(first("med").includes("OTC Medicine"), true, "'med' may still become 'medicine'");
  assert.deepEqual(first("medium").includes("OTC Medicine"), false);
  assert.deepEqual(first("chili with beans"), [], "canned chili is not silently Beans - misc");
  assert.deepEqual(names(find("chili with beans").closest), ["Beans - misc - 15 oz"]);
  assert.deepEqual(first("puffs"), [], "a word of cheese puffs and cocoa puffs names no tissue");
  assert.deepEqual(first("puffs tissues"), ["Kleenex"]);
  assert.deepEqual(find("toth paste").fixes.map((f) => f.text), ["toothpaste"]);
  assert.deepEqual(find("moth rinse").fixes.map((f) => f.text), ["mouth rinse"], "a misspelled word of a two-word name is corrected to that name");
});

test("an offered correction always finds products when it is accepted", () => {
  // every test entry, and every other name and beginning of a name with a letter dropped or doubled
  const typed = new Set(entries.map((e) => e.typed));
  for (const it of items) for (const p of String(it.also || "").split(",").concat(C.loose(it.name).split(" ").slice(0, 2).join(" "))) {
    const v = p.trim().toLowerCase();
    for (let i = 1; i < v.length; i++) if (v[i] !== " ") typed.add(i % 2 ? v.slice(0, i) + v.slice(i + 1) : v.slice(0, i) + v[i] + v.slice(i));
  }
  const checked = new Set();
  let n = 0;
  for (const q of typed) for (const f of find(q).fixes) {
    n++;
    if (checked.has(f.text)) continue;
    checked.add(f.text);
    assert.ok(sure(find(f.text)).length > 0, q + " -> " + f.text);
  }
  assert.ok(n > 1500 && checked.size > 300, "corrections checked: " + n + " offers, " + checked.size + " different");
});

test("a misspelling is offered as a correction, never as a match", () => {
  const r = find("ceral");
  assert.deepEqual(sure(r), []);
  assert.equal(r.fixes.length, 1);
  assert.equal(r.fixes[0].text, "cereal");
  assert.deepEqual(names(r.fixes[0].items), ["Cereal - family -18-24oz", "Cereal - small 8-12oz"]);
  assert.equal(find("gren beans").fixes[0].text, "green beans");
  assert.equal(find("penut butter").fixes[0].text, "peanut butter");
  assert.equal(find("great value chiken").fixes[0].text, "great value chicken", "words that were right are left as typed");
  const soop = find("soop");
  assert.deepEqual(soop.fixes.map((f) => f.text), ["soup", "soap"], "two equally close words are two choices");
  assert.deepEqual(find("jely").fixes.map((f) => f.text), ["jelly"], "a piece of a name ('jell' of Jell-O) is never offered");
  assert.deepEqual(find("shave").fixes.map((f) => f.text), ["shaving"]);
  assert.deepEqual(find("skipp").fixes.map((f) => f.text), ["skippy"], "most of a brand typed: offered, not assumed");
  for (const q of ["ceral", "soop", "jely", "tuan", "grean beans", "yougurt"]) assert.deepEqual(sure(find(q)), [], q);
});

test("other names and brands lead to the standard item; a word of the list outranks a spelling guess", () => {
  const first = (q) => sure(find(q));
  assert.deepEqual(first("jelly"), ["Jam - regular 30-32 oz", "Jam -small - 18 oz"]);          // not Jell-O, one letter away
  assert.deepEqual(find("jelly").fixes, []);
  assert.deepEqual(first("jif"), ["Peanut Butter - large - 50-65 oz", "Peanut Butter - med -28- 40 oz", "Peanut Butter -small -16 oz"]);
  assert.deepEqual(first("jiff"), first("jif"), "the usual misspelling of the brand, never the baking mix");
  assert.deepEqual(first("jiffy"), ["Bakery (box/bag)- Large", "Bakery (box/bag) - medium", "Bakery (box/bag) - small"]);
  assert.deepEqual(first("great value green beans"), ["Green Beans - 15 oz can", "Green Beans 28 oz can"]);
  assert.deepEqual(first("can of green beans"), ["Green Beans - 15 oz can", "Green Beans 28 oz can"]);
  assert.deepEqual(first("ketchup"), ["Condiment"]);
  assert.deepEqual(first("tissues"), ["Kleenex"]);
  assert.ok(first("granola bars").every((n) => /Snack/.test(n)) && first("granola bars").length === 6);
  const spaghetti = find("spaghetti");                 // the canned meals begin with it; the dry pasta is listed under them
  assert.deepEqual(names(spaghetti.starts), ["Spaghetti & Meatballs 15oz", "Spaghetti-O's 15 oz"]);
  assert.deepEqual(names(spaghetti.others), ["Pasta 16 oz", "Pasta 32 oz"]);
});

test("word order, plurals, joined words and sizes", () => {
  const first = (q) => sure(find(q));
  assert.deepEqual(first("tomato soup"), ["Soup - (Tomato-based) - 10.75 oz can", "Soup - (Chicken/-or-Tomato) Large"]);
  assert.deepEqual(first("soap"), ["Bar of Soap", "Dish Soap", "Hand (Liquid) Soap"]);
  assert.deepEqual(first("paper towels"), ["Paper Towel"]);
  assert.deepEqual(first("peanutbutter").length, 3);
  assert.deepEqual(first("tooth brush"), ["Toothbrush"]);
  assert.deepEqual(first("spaghettios"), ["Spaghetti-O's 15 oz"]);
  assert.deepEqual(first("Corn 15 ounce can"), ["Corn - 15 oz can"]);
  assert.deepEqual(first("corn 15oz"), ["Corn - 15 oz can"]);
  assert.deepEqual(first("Peanut butter, 16 ounces."), ["Peanut Butter -small -16 oz"]);
  assert.deepEqual(first("cereal 20 oz"), ["Cereal - family -18-24oz"], "a size inside the range written in the name");
});

test("what must never happen: part of a phrase, the beginning of a brand, a plural of a describing word, a guessed number, a corrected short word", () => {
  assert.deepEqual(offered(find("cream of")), names(find("cream").starts.concat(find("cream").others)), "'of' adds nothing");
  assert.deepEqual(sure(find("cocktail")), [], "'cocktail' alone is not 'fruit cocktail'");
  assert.deepEqual(sure(find("glad")), [], "'glad' is not 'glade'");
  assert.deepEqual(sure(find("frit")), [], "'frit' is not 'fritos'");
  assert.deepEqual(sure(find("cheer")), [], "'cheer' is not 'cheerios'");
  assert.deepEqual(offered(find("peanuts")), [], "peanuts are not peanut butter");
  assert.deepEqual(sure(find("soups")).length, 7, "but soups are soup");
  assert.deepEqual(sure(find("towels")), ["Paper Towel"]);
  assert.deepEqual(sure(find("corn 16")), [], "15 is never read as 16");
  assert.deepEqual(find("corn 16").fixes, []);
  assert.deepEqual(sure(find("milk 1")), ["Milk 1/2 gallon"], "a number still being typed may begin one");
  assert.deepEqual(offered(find("mlk")), [], "a word of three letters is never corrected");
  assert.deepEqual(sure(find("hormel")), []);
  const digits = find("12");
  assert.equal(digits.digits, true);                    // the screen does not let Enter take a row for a bare number
  assert.equal(find("corn 15").digits, false);
});

test("mechanical misspellings: one damaged letter still leads to the product", () => {
  const VOW = "aeiou";
  const kinds = [
    (w) => [...w].map((_, i) => w.slice(0, i) + w.slice(i + 1)),                                             // dropped letter
    (w) => [...w].map((c, i) => w.slice(0, i) + c + w.slice(i)),                                             // doubled letter
    (w) => [...w].slice(1).map((_, i) => w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2)),                  // swapped letters
    (w) => [].concat(...[...w].map((c, i) => (VOW.includes(c) ? [...VOW].filter((v) => v !== c).map((v) => w.slice(0, i) + v + w.slice(i + 1)) : []))),
  ];
  const STOP = new Set(["a", "an", "and", "or", "of", "the"]);
  const heads = new Map();                              // "green beans" -> the items that lead with those words
  for (const it of items) {
    const h = C.words(String(it.name).split(/\s-|-\s|[(/]|\d/)[0]).filter((w) => !STOP.has(w)).join(" ");
    if (h) heads.set(h, (heads.get(h) || []).concat(it.name));
  }
  const vocab = new Set([].concat(...items.map((it) => C.words(it.name))));
  let n = 0, right = 0, wrongSure = 0;
  for (const [h, expect] of heads) {
    const ws = h.split(" ");
    ws.forEach((w, k) => {
      if (w.length < 4) return;
      for (const gen of kinds) for (const v of new Set(gen(w))) {
        if (v === w || vocab.has(v)) continue;          // the damaged word is itself a word of the list
        const r = find(ws.map((x, i) => (i === k ? v : x)).join(" ")), rows = offered(r);
        n++;
        if (rows.slice(0, 3).some((x) => expect.includes(x))) right++;
        else if (sure(r).length) wrongSure++;
      }
    });
  }
  assert.ok(n > 2500, "entries " + n);
  assert.ok(right / n >= 0.97, "right " + right + " of " + n);
  assert.ok(wrongSure <= 5, "shown as a match for another product: " + wrongSure);
});

test("the administrators' own words: any item can be given other names", () => {
  const list = [{ id: 1, name: "Cat food - can", cents: 60, store: "", also: "friskies, fancy feast, wet cat food" }, { id: 2, name: "Rice 5 lb bag", cents: 350, store: "", also: "" }];
  assert.deepEqual(names(C.search(list, "friskies").others), ["Cat food - can"]);
  assert.deepEqual(names(C.search(list, "fancy").others), [], "all the words of a phrase are needed");
  assert.deepEqual(names(C.search(list, "fancy feast").others), ["Cat food - can"]);
  assert.deepEqual(names(C.search(list, "friskees").fixes[0].items), ["Cat food - can"]);
  list[1] = Object.assign({}, list[1], { also: "uncle bens" });
  assert.deepEqual(names(C.search(list, "uncle bens").others), ["Rice 5 lb bag"], "an edited item is read again");
  assert.deepEqual(names(C.search(list, "friski").others), [], "an added word counts whole, not from its beginning");
  assert.deepEqual(names(C.searchAll(list, "friski")), [], "and two letters short is not yet a guess: 'keep typing'");
  assert.deepEqual(names(C.search(list, "friskie").others), ["Cat food - can"], "singular or plural is the same word");
  assert.deepEqual(C.search(list, "friskes").fixes.map((f) => f.text), ["friskies"], "one letter short, it is offered as a correction");
  assert.deepEqual(names(C.searchAll(list, "fris")), []);
});

test("fast enough to run on every key", () => {
  const t0 = Date.now();
  for (const e of entries) find(e.typed);
  assert.ok((Date.now() - t0) / entries.length < 30, "ms per entry");
});

test("what the mock shift found: which row comes first, brands of several words, products that are not on the list", () => {
  const first = (q) => offered(find(q))[0];
  // a soup typed by its kind alone, as the label prints it, is read as that soup: the soups are offered, not pasta and canned chicken
  for (const q of ["chicken noodle", "Chicken Noodle", "campbells chicken noodle", "chicken noodles", "chicken & noodle"]) {
    const r = find(q);
    assert.deepEqual([names(r.starts), names(r.others), r.fixes.length], [[], [], 0], q + ": no row is put forward as certain (which row a regular can is, is the food bank's to say)");
    assert.deepEqual(names(r.closest).slice(0, 7).sort(), names(items).filter((n) => /^Soup/.test(n)).sort(), q);
    assert.match(r.rest, /soup$/, q + ": the screen says how it was read");
  }
  assert.deepEqual(names(find("ramen chicken noodle").closest)[0], "Ramen Noodles 3oz", "but not when the entry says what else it is");
  assert.deepEqual(names(find("chicken").starts), ["Chicken - can - 12.5 oz", "Chicken Nugget", "Chicken Thighs 6/1lb"]);
  assert.deepEqual(names(find("noodles").others), ["Ramen Noodles 3oz", "Pasta 16 oz", "Pasta 32 oz"]);
  // of the rows an entry fits equally: the one named exactly by the words typed, then the rows without a size word that was not typed
  assert.equal(first("tomato soup"), "Soup - (Tomato-based) - 10.75 oz can");
  assert.equal(first("Campbell's tomato soup"), "Soup - (Tomato-based) - 10.75 oz can");
  assert.equal(first("gallon of milk"), "Milk Gallon");
  assert.equal(first("half gallon of milk"), "Milk 1/2 gallon");
  assert.equal(first("potatos"), "Potatoes 5 lb bag");
  assert.equal(first("large soup"), "Soup - (Chicken/-or-Tomato) Large", "a size that was typed is the row asked for");
  // ... and nothing else moves: a family keeps the list's own order
  assert.deepEqual(sure(find("apple sauce")), sure(find("applesauce")));
  assert.deepEqual(sure(find("stew")), ["Beef Stew (Dinty Moore) 15 oz", "Beef Stew (Dinty Moore) 20 oz", "Beef Stew (Generic) 15 oz"]);
  assert.deepEqual(sure(find("chips")), ["Large Snack", "Snacks Individual", "Snacks Large", "Snacks Medium", "Snacks Small", "Snacks Xlarge"]);
  assert.deepEqual(names(find("whole milk").closest), ["Milk 1/2 gallon", "Milk Gallon"]);
  // the first word of a brand finds its products ...
  const cans = ["Beef-a-Roni 15oz can", "Ravioli 15oz can", "Spaghetti & Meatballs 15oz"], pouches = ["Applesauce 1-Squeeze Pouch", "Applesauce 12-Squeeze Pouch"];
  for (const q of ["chef", "boyardee", "chef boyardee", "Chef Boyardee"]) assert.deepEqual(sure(find(q)), cans, q);
  for (const q of ["gogo", "gogo squeeze", "gogo squeez"]) assert.deepEqual(sure(find(q)), pouches, q);
  // ... and where the list has only the whole brand, its first word is never "corrected" into another product (chef is not chex, a cereal)
  const plain = items.map((it) => (/boyardee/.test(it.also || "") ? Object.assign({}, it, { also: "chef boyardee" }) : it));
  assert.deepEqual(offered(C.search(plain, "chef")), []);
  assert.deepEqual(sure(C.search(plain, "chef boyardee")), cans);
  assert.deepEqual(find("shave").fixes.map((f) => f.text), ["shaving"], "a correction to the item the word belongs to is still offered");
  // a can of beans is also the row that does not say "can"; canned chicken is still only the can
  assert.ok(sure(find("canned beans")).includes("Beans - misc - 15 oz"));
  assert.ok(sure(find("can of beans")).includes("Beans - misc - 15 oz"));
  assert.deepEqual(sure(find("canned chicken")), ["Chicken - can - 12.5 oz"]);
  // other kinds of milk are other products: the milk rows are not offered for them
  for (const q of ["evaporated milk", "condensed milk", "powdered milk", "dry milk", "gatorade", "cranberry sauce", "protein bars", "pizza", "hand sanitizer"]) {
    const r = find(q);
    assert.deepEqual(offered(r), [], q);
    assert.ok(r.allOther, q);
  }
  assert.deepEqual(names(find("milk").starts), ["Milk 1/2 gallon", "Milk Gallon"]);
  // the words the screen quotes back are words that were typed
  assert.equal(find("medium bag of chips").rest, "medium chips");
  assert.equal(find("small bag of chips").rest, "small chips");
  assert.equal(find("Kraft mac and cheese").rest, "mac and cheese");
});

test("what the second round of the mock shift found: a correction lists what the corrected words list, a name typed in full comes first, extra large", () => {
  const first = (q) => offered(find(q))[0];
  // the products under "Did you mean" stand in the order the corrected words give: the same heading never shows two orders
  for (const [wrong, right] of [["tomatoe soup", "tomato soup"], ["tomatoe", "tomato"], ["spagetti", "spaghetti"], ["ceral", "cereal"], ["penut buter", "peanut butter"], ["tolet paper", "toilet paper"], ["chese", "cheese"]]) {
    const f = find(wrong).fixes.find((x) => x.text === right);
    assert.ok(f, wrong + " offers “" + right + "”");
    const typed = sure(find(right));
    assert.deepEqual(names(f.items), typed.filter((n) => names(f.items).includes(n)), wrong + ": the order of “" + right + "”");
  }
  assert.equal(first("tomatoe soup"), "Soup - (Tomato-based) - 10.75 oz can", "the ordinary can, not the large one at twice the price");
  // an other name of several words, typed in full, names its item before the rows that only share its words
  for (const q of ["canned beans", "can of beans", "cans of beans"]) assert.equal(sure(find(q))[0], "Beans - misc - 15 oz", q);
  assert.deepEqual(sure(find("toilet rolls")), ["Toilet Paper /Roll", "Toilet Paper 6 Pack"], "among such rows the one whose own name has the words stays first");
  assert.deepEqual(names(find("noodles").others), ["Ramen Noodles 3oz", "Pasta 16 oz", "Pasta 32 oz"], "one word is not a name typed in full: nothing moves");
  assert.deepEqual(sure(find("green beans")), ["Green Beans - 15 oz can", "Green Beans 28 oz can"]);
  // "extra large" is the list's Xlarge where a product is found for it; elsewhere the words stand as typed
  for (const q of ["extra large chips", "Extra Large Chips", "extra-large chips", "extra  large chips", "XL chips", "x-large chips", "xlarge chips"]) assert.deepEqual(sure(find(q)), ["Snacks Xlarge"], q);
  const bag = find("extra large bag of chips");
  assert.equal(names(bag.closest)[0], "Snacks Xlarge");
  assert.equal(bag.rest, "extra large chips", "the screen quotes the words that were typed");
  assert.deepEqual(find("extra large chps").fixes[0], { text: "extra large chips", items: bag.closest.slice(0, 1) });
  assert.equal(names(find("extra large eggs").closest)[0], "Eggs - 12dz Large", "the list has no Xlarge eggs: the Large ones are still offered first");
  assert.equal(find("extra large eggs").rest, "large eggs");
  assert.deepEqual(offered(find("extra large trash bags")), []);
  // chicken noodle with one slip of the hand is still the soup
  for (const q of ["chiken noodle", "chicken nodle", "chickin noodles", "chicken noodel"]) {
    assert.deepEqual(names(find(q).closest).slice(0, 7).sort(), names(items).filter((n) => /^Soup/.test(n)).sort(), q);
  }
  assert.deepEqual(sure(find("chicken nuggets")), ["Chicken Nugget"]);
  // more products that are not on the list are said to be so, and are not led to a look-alike
  for (const q of ["pizza rolls", "ensure", "Ensure", "jerky", "beef jerky", "purell", "Purell"]) {
    const r = find(q);
    assert.deepEqual(offered(r), [], q);
    assert.ok(r.unlisted.length, q);
  }
  assert.deepEqual(find("frozen pizza rolls").unlisted, ["pizza rolls"]);
  assert.deepEqual(offered(find("frozen pizza rolls")), [], "not Bread or Buns for the word “rolls”");
  assert.ok(sure(find("rolls")).includes("Bread or Buns"), "the word alone still finds it");
});

test("what the third round of the mock shift found: a misspelled chicken noodle gives the list of the right spelling; an other name typed with its ignored words names its item", () => {
  const right = find("chicken noodle");
  assert.equal(names(right.closest)[0], "Soup - (Chicken/-or-Tomato) Large");
  for (const q of ["chiken noodle", "chicken nodle", "chickin noodles", "chicken noodel", "chiken noodle soup", "Chiken Noodle", "chiken and noodles"]) {
    const r = find(q);
    assert.deepEqual(names(r.closest), names(right.closest), q + ": the same products in the same order");
    assert.equal(r.rest.toLowerCase().replace(" and ", " "), /noodles/.test(q) ? "chicken noodles soup" : "chicken noodle soup", q + ": the screen says which words the products are for");
  }
  assert.deepEqual(names(find("chicken noodle ramen").closest)[0], "Ramen Noodles 3oz", "ramen is not the soup");
  // "creme" is how some labels print cream
  for (const q of ["shaving creme", "shave creme", "Shaving Creme"]) assert.deepEqual(sure(find(q)), ["Shaving Cream"], q);
  assert.deepEqual(sure(find("creme")), sure(find("cream")));
  // A word of 5 to 7 letters with two letters left out (typed by its sound) is corrected like one with a single slip
  assert.deepEqual([C.near("chikn", "chicken"), C.near("spageti", "spaghetti"), C.near("deodrnt", "deodorant")], [2, 2, 2]);
  assert.deepEqual([C.near("pnut", "peanut"), C.near("hiken", "chicken"), C.near("chike", "chicken", false), C.near("tomts", "tomatoes"), C.near("chikn", "chicken", false, 1)], [0, 0, 0, 0, 0],
    "not under 5 letters, not with the first or last letter wrong, not three letters, not inside a pair of words joined");
  assert.deepEqual(find("chikn").fixes.map((f) => f.text), ["chicken"]);
  assert.deepEqual(find("deodrnt").fixes.map((f) => [f.text, names(f.items)]), [["deodorant", ["Deodorant"]]]);
  assert.deepEqual(names(find("chikn noodle").closest), names(right.closest), "two letters left out of chicken, the same list");
  for (const q of ["pants", "paste", "candy", "towel", "juice"]) assert.deepEqual(find(q).fixes.map((f) => f.text), find(q).fixes.map((f) => f.text).filter((t) => t.length <= q.length + 1), q + ": a real word is not read as a longer one");
  // An administrator's item whose other names hold words the lookup otherwise ignores (great, value, brand)
  const mine = { id: 900, name: "Cereal - store brand, assorted family-size boxes 18 to 24oz (Great Value/Kroger)", cents: 150, store: "", also: "store brand cereal, great value cereal, kroger cereal" };
  const list = items.concat([mine]), at = (q) => names(C.search(list, q).starts.concat(C.search(list, q).others));
  for (const q of ["great value cereal", "Great Value cereal", "GREAT VALUE CEREAL", "great value cereals"]) assert.equal(at(q)[0], mine.name, q + ": the other name typed in full comes first");
  for (const q of ["kroger cereal", "store brand cereal"]) assert.deepEqual(at(q), [mine.name], q);
  assert.deepEqual(at("cereal"), ["Cereal - family -18-24oz", "Cereal - small 8-12oz", mine.name], "the word alone keeps the sheet's order");
  assert.deepEqual(at("walmart cereal"), ["Cereal - family -18-24oz", "Cereal - small 8-12oz", mine.name], "an ignored word that is not in the other name moves nothing");
  // the starting list is unchanged by this: its other names with such words still find their items
  assert.deepEqual(sure(find("great value cereal")), ["Cereal - family -18-24oz", "Cereal - small 8-12oz"]);
});

test("what the review before the fourth round found: the soup's two words joined by a sign, a word of the list that looks like one of them, 'begins with' as typed, creme, an other name of ignored words", () => {
  const withItem = (name, also) => items.concat([{ id: 900, name, cents: 100, store: "", also: also || "" }]);
  const soups = offered(find("chicken noodle"));
  assert.match(soups[0], /^Soup/);
  // 1. "Chicken-Noodle" is the two words, as "chicken noodle" is
  for (const q of ["chicken-noodle", "Chicken-Noodle", "chicken/noodle", "chicken,noodle", "chicken&noodle", "chiken-noodle", "Chikn/Noodle", "campbell's chicken-noodle"]) {
    const r = find(q);
    assert.deepEqual(offered(r), soups, q);
    assert.match(r.rest, / soup$/, q);
    assert.equal(r.starts.length + r.others.length, 0, q + ": never a certain match");
  }
  // "soup" being typed after them changes nothing until the word is whole
  for (const q of ["chicken noodle s", "chicken noodle so", "chicken noodle sou", "chicken noodle soup"]) {
    const r = find(q);
    assert.deepEqual([offered(r), r.rest, r.ignored], [soups, "chicken noodle soup", []], q);
  }
  // 2. a word the list has is that word, not a slip of "chicken"
  const pea = find("chickpea noodles");
  assert.equal(pea.rest, "chickpea noodles");
  assert.deepEqual(offered(pea), ["Pasta 16 oz", "Pasta 32 oz", "Beans - misc - 15 oz"]);
  const peas = withItem("Chickpea Noodles 8 oz");
  for (const q of ["chickpea nood", "chickpea noodles", "Chickpea Noodles", "chickpea noodles 8 oz"]) assert.deepEqual(names(C.search(peas, q).starts), ["Chickpea Noodles 8 oz"], q);
  for (const q of ["chiken noodle", "chicken nodle", "chikn noodle", "chickens noodle", "chicken noodles", "chicken noodel", "chicken nodles", "chicken and nodles"]) assert.deepEqual(offered(find(q)), soups, q + ": the slips settled earlier are unchanged");
  // 3. "begins with" is asked of the entry as typed; a product found after a spelling was put right is offered, never a match
  const can = "Chicken Noodle Soup 10.75 oz can", one = withItem(can);
  for (const s of [can, can.toLowerCase(), C.loose(can)]) for (let i = 1; i <= s.length; i++) assert.ok(names(C.search(one, s.slice(0, i)).starts).includes(can), JSON.stringify(s.slice(0, i)) + ": the name begins with it");
  for (const q of ["chiken noodle", "chicken nodle soup", "Chikn Noodle", "chiken-noodle"]) {
    const r = C.search(one, q);
    assert.equal(r.starts.length + r.others.length, 0, q + ": a misspelling is not a match");
    assert.equal(r.fixes.length, 1, q);
    assert.match(r.fixes[0].text, /^chicken[ -]noodle( soup)?$/, q);
    assert.deepEqual(names(r.fixes[0].items), [can], q);
    assert.deepEqual(names(C.search(one, r.fixes[0].text).starts), [can], q + ": the correction, accepted, finds the product");
  }
  const amp = "Chicken & Noodles 15 oz can", two = withItem(amp);
  for (let i = 1; i <= amp.length; i++) assert.ok(names(C.search(two, amp.slice(0, i)).starts).includes(amp), JSON.stringify(amp.slice(0, i)));
  assert.deepEqual(sure(C.search(two, "chicken and noodles")), [amp], "the product the words name, not the soup");
  const slip = C.search(two, "chiken and noodles");
  assert.deepEqual([sure(slip), slip.fixes.map((f) => [f.text, names(f.items)])], [[], [["chicken and noodles", [amp]]]]);
  // 4. a name written "creme" keeps its beginnings and its corrections; "cream" and "creme" are one word
  const bars = "Cookies & Creme Bars", third = withItem(bars, "creme pies, oatmeal creme pies");
  for (const q of ["cookies and cre", "cookies and crem", "cookies and creme", "cookies and cream", "creme pies", "cream pies", "crem", "crea"]) assert.ok(names(C.search(third, q).others).includes(bars), q);
  assert.equal(C.search(third, "cookies and crme").fixes[0].text, "cookies and creme");
  assert.equal(C.search(third, "oatmeal crme pies").fixes[0].text, "oatmeal creme pies");
  const rinse = withItem("Creme Rinse");
  for (const q of ["crme rinse", "cremme rinse", "crene rinse", "ceme rinse"]) assert.deepEqual(C.search(rinse, q).fixes.map((f) => [f.text, names(f.items)]), [["creme rinse", ["Creme Rinse"]]], q);
  for (const q of ["crem rinse", "rinse crem", "cream rinse", "rinse creme"]) assert.deepEqual(names(C.search(rinse, q).others), ["Creme Rinse"], q);
  for (const q of ["shaving creme", "shave creme", "Shaving Creme", "shaving crem"]) assert.deepEqual(names(find(q).others), ["Shaving Cream"], q);
  assert.deepEqual(names(find("crem").others), ["Shaving Cream", "Soup - Cream - 10.75 oz can", "Soup - (Cream-based) 10.75 oz can"], "half of “creme”, as half of “cream” is");
  for (const q of ["ice creme", "creme cheese", "sour creme"]) { const r = find(q); assert.deepEqual(offered(r), [], q); assert.ok(r.allOther, q); }
  // 5. an other name made only of words the lookup ignores finds its item when the entry is exactly that name
  const pain = "Pain Reliever (store brand)", fourth = withItem(pain, "equate, great value, great value pain reliever");
  for (const q of ["equate", "great value", "Great Value", "EQUATE"]) { const r = C.search(fourth, q); assert.deepEqual([names(r.starts), names(r.others)], [[], [pain]], q); }
  for (const q of ["great", "value", "walmart brand", "walmart", "the great value"]) assert.deepEqual(offered(C.search(fourth, q)), [], q);
  assert.deepEqual(names(C.search(fourth, "great value corn").others), ["Corn - 15 oz can", "Corn - 29 oz can"]);
  assert.deepEqual(names(C.search(fourth, "equate soap").others), ["Bar of Soap", "Dish Soap", "Hand (Liquid) Soap"]);
  for (const q of ["equate", "great value", "walmart"]) assert.deepEqual(offered(find(q)), [], q + ": the starting list is unchanged");
});

test("what the lookup review of the closing round found: half a word that is also a misspelling, the soup's two words in a product they do not name, the order under a correction, extra large as typed, a plural of creme, a name that begins with a number", () => {
  const add = (...more) => items.concat(more.map((m, i) => ({ id: 900 + i, name: m[0], cents: 100, store: "", also: m[1] || "" })));
  const fixes = (r) => r.fixes.map((f) => [f.text, names(f.items)]);
  const cream = ["Soup - Cream - 10.75 oz can", "Soup - (Cream-based) 10.75 oz can"];
  // 1. "crem" is half of "cream" and also a misspelling of it: beside a word only an other name has, it is put right
  for (const [q, text, rows] of [["crem of mushroom", "cream of mushroom", cream], ["crem of chicken", "cream of chicken", cream], ["crem of celery", "cream of celery", cream],
    ["crem of chicken soup", "cream of chicken soup", cream], ["shave crem", "shave cream", ["Shaving Cream"]], ["crem shave", "cream shave", ["Shaving Cream"]]]) {
    const r = find(q);
    assert.deepEqual([sure(r), fixes(r)], [[], [[text, rows]]], q);
    assert.deepEqual(sure(find(text)), rows, text + ": accepted, it lists the same products");
  }
  for (const q of ["shaving crem", "crem", "shaving creme"]) assert.ok(names(find(q).others).includes("Shaving Cream"), q + ": half of the name's own word is still a match");
  // a correction is offered in one step: accepted, it finds products, never a second "Did you mean"
  for (const [q, text] of [["crem of mushroo", "cream of mushroom"], ["crem of chicke", "cream of chicken"], ["chiken brot", "chicken broth"], ["chikn brot", "chicken broth"]]) assert.deepEqual(fixes(find(q)).map((f) => f[0]), [text], q);
  for (const s of ["crem of mushroom", "crem of chicken soup", "shave creme", "chiken broth", "chikn noodle soup", "crem shave"]) {
    for (let i = 1; i <= s.length; i++) for (const f of find(s.slice(0, i)).fixes) assert.ok(sure(find(f.text)).length > 0, JSON.stringify(s.slice(0, i)) + " -> " + f.text);
  }
  // 2. a product that only has the soup's two words somewhere in its name is not named by them: the soups are still offered
  const soups = offered(find("chicken noodle"));
  for (const extra of [["Ramen Noodles - chicken flavor 3 oz", "ramen, top ramen"], ["Cup Noodles - chicken 2.25 oz", "cup of noodles"], ["Chicken Flavor Noodles 5 oz"]]) {
    const list = add(extra);
    for (const q of ["chicken noodle", "Chicken Noodle", "chicken-noodle", "chicken noodles", "chiken noodle", "chicken nodle", "chicken noodl", "chicken noodle s", "2 chicken noodle", "great value chicken noodle"]) {
      const r = C.search(list, q);
      assert.deepEqual([sure(r), r.fixes.length], [[], 0], extra[0] + ", " + q + ": that product is not shown as what was typed");
      assert.deepEqual(names(r.closest), soups, extra[0] + ", " + q + ": the soups, as on the starting list");
      assert.match(r.rest, / soup$/, q);
    }
    // it is found by its own words
    for (const q of [extra[0], extra[0].split(" - ")[0], "chicken " + extra[0].split(" ")[0]]) assert.ok(sure(C.search(list, q)).includes(extra[0]), extra[0] + ": " + q);
  }
  // an entry that names a product is still that product, with the other one that has its words
  const both = add(["Chicken & Noodles 15 oz can"], ["Ramen Noodles - chicken flavor 3 oz"]);
  for (const q of ["chicken noodle", "chicken noodles", "chicken and noodles", "chicken & noodles"]) assert.deepEqual(sure(C.search(both, q)), ["Chicken & Noodles 15 oz can", "Ramen Noodles - chicken flavor 3 oz"], q);
  assert.deepEqual(fixes(C.search(both, "chiken noodles")), [["chicken noodles", ["Chicken & Noodles 15 oz can", "Ramen Noodles - chicken flavor 3 oz"]]]);
  // 3. under a correction the products stand in the order the corrected words give when they are typed
  const two = add(["Chicken Noodle Soup - Large 19 oz"], ["Soup - Chicken Noodle 10.75 oz can"]);
  for (const q of ["chiken noodle", "chiken nood", "chikn noodle soup", "chicken nodle", "chiken-noodle", "Chikn Noodle"]) {
    const r = C.search(two, q);
    assert.equal(r.fixes.length, 1, q);
    const typed = C.search(two, r.fixes[0].text);
    assert.deepEqual(names(r.fixes[0].items), names(typed.starts.concat(typed.others)), q + ": as “" + r.fixes[0].text + "” lists them");
    assert.equal(names(r.fixes[0].items)[0], "Chicken Noodle Soup - Large 19 oz", q + ": the name that begins with the corrected words first");
  }
  // 4. "extra large": the entry as typed comes first; what the "xlarge" reading finds is never in the begins-with place
  const bags = "Extra Large Trash Bags 20 ct", eggs = "Eggs - extra large dozen", xl = add([bags], [eggs]);
  for (let i = 1; i <= bags.length; i++) assert.ok(names(C.search(xl, bags.slice(0, i)).starts).includes(bags), JSON.stringify(bags.slice(0, i)) + ": the name begins with it");
  for (const q of ["extra large", "Extra Large", "extra large ", "extra-large"]) { const r = C.search(xl, q); assert.deepEqual([names(r.starts), names(r.others)], [[bags], [eggs]], q); }
  assert.deepEqual(sure(C.search(xl, "extra large eggs")), [eggs]);
  assert.deepEqual(sure(C.search(xl, "extra large chips")), ["Snacks Xlarge"]);
  const lrge = C.search(xl, "extra lrge");
  assert.deepEqual(fixes(lrge), [["extra large", [bags, eggs]]]);
  assert.deepEqual(sure(C.search(xl, lrge.fixes[0].text)), [bags, eggs], "accepted, the correction lists what it showed");
  const gloves = add(["Xlarge Gloves 100 ct"]);
  for (const q of ["extra large gloves", "extra large glove"]) { const r = C.search(gloves, q); assert.deepEqual([names(r.starts), names(r.others)], [[], ["Xlarge Gloves 100 ct"]], q + ": found by a reading, so not the row that begins with the entry"); }
  for (const q of ["extra large", "extra large chips", "snacks extra large", "extra large snacks", "Extra Large"]) { const r = find(q); assert.deepEqual([names(r.starts), names(r.others)], [[], ["Snacks Xlarge"]], q + ": the starting list"); }
  assert.deepEqual([find("extra large eggs").rest, names(find("extra large eggs").closest)[0]], ["large eggs", "Eggs - 12dz Large"], "unchanged");
  // 5. a beginning of either spelling is a beginning of both, also of a plural
  const cremes = add(["Sandwich Cremes 13 oz"], ["Creams - assorted"]);
  for (const q of ["sandwich cre", "sandwich crea", "sandwich cream", "sandwich creams", "sandwich crem", "sandwich creme", "sandwich cremes"]) assert.deepEqual(sure(C.search(cremes, q)), ["Sandwich Cremes 13 oz"], q);
  for (const q of ["assorted cre", "assorted crea", "assorted cream", "assorted creams", "assorted crem", "assorted creme", "assorted cremes"]) assert.deepEqual(sure(C.search(cremes, q)), ["Creams - assorted"], q);
  // 6. a name that begins with the number typed: the number is part of the name, and nothing is said about it
  const nums = add(["2% Milk Gallon"], ["3 Musketeers Bar"], ["100% Juice 64 oz"]);
  for (const [q, first] of [["2% milk", "2% Milk Gallon"], ["2 % milk", "2% Milk Gallon"], ["3 mus", "3 Musketeers Bar"], ["3 musketeers", "3 Musketeers Bar"], ["100% juice", "100% Juice 64 oz"]]) {
    const r = C.search(nums, q);
    assert.deepEqual([names(r.starts), r.count], [[first], ""], q);
  }
  for (const [q, count] of [["3 bars of soap", "3"], ["12 cans of tuna", "12"], ["18 eggs", "18"], ["2 chicken noodle", "2"]]) assert.equal(C.search(nums, q).count, count, q + ": a count is still a count");
});

test("what the closing round's mock shift found: two typed words that are one word of an other name (dish washer soap)", () => {
  const add = (...more) => items.concat(more.map((m, i) => ({ id: 900 + i, name: m[0], cents: 100, store: "", also: m[1] || "" })));
  // "dishwasher soap" is an other name of Dishwasher Detergent: typed with the first word in two, it is still that name
  for (const q of ["dish washer soap", "Dish Washer Soap", "dish-washer soap", "dish washer pods", "dish washer tabs", "soap for the dish washer", "dish washer", "dish washer detergent", "dishwasher soap"]) {
    assert.deepEqual(sure(find(q)), ["Dishwasher Detergent"], q);
  }
  // letter by letter it is what "dishwasher soap" gives: a word of an other name counts once it is whole
  const s = "dish washer soap", one = "dishwasher soap", shape = (r) => [sure(r), r.fixes.map((f) => f.text), names(r.closest), r.unlisted];
  for (let i = "dish washer".length; i <= s.length; i++) assert.deepEqual(shape(find(s.slice(0, i))), shape(find(one.slice(0, i - 1))), JSON.stringify(s.slice(0, i)));
  for (let i = "dish wash".length; i <= "dish washer ".length; i++) assert.deepEqual(sure(find(s.slice(0, i))), ["Dishwasher Detergent"], JSON.stringify(s.slice(0, i)));
  // a single letter beside a word is not half of a word: the "s" left of "campbell's" does not make the razor brand "schick"
  for (const q of ["campbell s chick", "campbells chick", "campbell s chicken noodle"]) assert.ok(!offered(find(q)).includes("Razors"), q);
  assert.deepEqual(offered(find("campbell s chick")), offered(find("campbells chick")));
  // the two words are one word only where they stand side by side, in that order
  for (const q of ["washer dish soap", "dish soap washer"]) assert.ok(!sure(find(q)).includes("Dishwasher Detergent"), q);
  // the other product keeps its own entries
  for (const q of ["dish soap", "dish liquid", "dishwashing soap", "dish washing soap", "dish detergent"]) assert.equal(offered(find(q))[0], "Dish Soap", q);
  // two typed words put right to two words of a name are offered as two words, and accepted they find the product
  const fixes = (r) => r.fixes.map((f) => [f.text, names(f.items)]);
  assert.deepEqual(fixes(find("toilets paper")), [["toilet paper", ["Toilet Paper 6 Pack", "Toilet Paper /Roll"]]]);
  assert.deepEqual(sure(find("toilet paper")), ["Toilet Paper 6 Pack", "Toilet Paper /Roll"]);
  const ramen = add(["Ramen Noodle Soup - chicken 12 pack", "chicken ramen"], ["Cup Noodles - chicken", "cup o noodles"]);
  for (const q of ["chicken noodles soup", "chicken noodles", "chicken & noodles"]) {
    assert.deepEqual(fixes(C.search(ramen, q)), [["chicken noodle soup", ["Ramen Noodle Soup - chicken 12 pack"]]], q);
  }
  assert.deepEqual(sure(C.search(ramen, "chicken noodle soup")), ["Ramen Noodle Soup - chicken 12 pack"]);
  // a word typed in one piece is still put right in one piece
  assert.deepEqual(fixes(find("papertowl"))[0], ["papertowel", ["Paper Towel"]]);
  assert.deepEqual(fixes(find("tooth brsh")), [["toothbrush", ["Toothbrush"]]]);
  // the same for an other name an administrator adds
  const list = add(["Snack Cakes 6 ct", "cupcakes, hostess"], ["Bug Spray 6 oz", "insect repellent, mosquito spray"]);
  for (const [q, name] of [["cup cakes", "Snack Cakes 6 ct"], ["cup cake", "Snack Cakes 6 ct"], ["hostess cup cakes", "Snack Cakes 6 ct"], ["mosquito spray", "Bug Spray 6 oz"]]) assert.ok(sure(C.search(list, q)).includes(name), q);
});

test("the last check of the closing round: words run together, cream soups, dishwasher liquid, “apple juce”, “2% milk”", () => {
  const fixes = (r) => r.fixes.map((f) => f.text);
  // one word that is two or three words of the list run together: offered apart ("Did you mean"), never assumed
  for (const [q, text, want] of [["handsoap", "hand soap", "Hand (Liquid) Soap"], ["macncheese", "mac n cheese", "Macaroni and Cheese 7.25 oz box"],
    ["porkandbeans", "pork and beans", "Pork and Beans 15 oz can"], ["laundrydetergent", "laundry detergent", "Clothes Detergent"]]) {
    const r = find(q);
    assert.deepEqual(sure(r), [], q + ": not a match");
    assert.deepEqual(fixes(r), [text], q);
    assert.ok(sure(find(text)).includes(want), text + ": accepted, it finds the product");
  }
  // words run together that already found their product are unchanged
  for (const q of ["toiletpaper", "hotdog", "bodywash", "peanutbutter", "greenbeans"]) { const r = find(q); assert.ok(sure(r).length > 0 && !r.fixes.length, q); }
  // "cream of" a vegetable, as the can says it, is a cream soup; "cream of wheat" is a cereal, never a soup
  for (const q of ["cream of potato", "cream of broccoli", "cream of onion"]) assert.deepEqual(sure(find(q)), ["Soup - Cream - 10.75 oz can", "Soup - (Cream-based) 10.75 oz can"], q);
  assert.deepEqual(offered(find("cream of wheat")), []);
  assert.ok(sure(find("potatoes")).includes("Potatoes 5 lb bag"));
  // dishwasher liquid and gel; a word of an other name still counts only once it is whole
  for (const q of ["dishwasher liquid", "dishwasher gel", "dish washer gel", "dish washer liquid"]) assert.deepEqual(sure(find(q)), ["Dishwasher Detergent"], q);
  assert.deepEqual(sure(find("dishwasher liq")), []);
  assert.equal(offered(find("dish liquid"))[0], "Dish Soap");
  // a corrected word of the item's own name is not a correction to a brand: "apple juice" comes first
  assert.equal(fixes(find("apple juce"))[0], "apple juice");
  assert.equal(offered(find("apple juce"))[0], "Juice 64 oz");
  // "2% milk": the kind of milk, not a count; nothing is said about the number
  for (const q of ["2% milk", "1% milk", "2 % milk", "2%milk"]) { const r = find(q); assert.equal(r.count, "", q); assert.deepEqual(sure(r), ["Milk 1/2 gallon", "Milk Gallon"], q); }
  assert.equal(find("2 milk").count, "2");
});

test("the last check: an added can named by the soup's two words is found by them at every letter; a product known not to be on the list, typed without its space, is said to be not on it", () => {
  const add = (...more) => items.concat(more.map((m, i) => ({ id: 900 + i, name: m[0], cents: 100, store: "", also: m[1] || "" })));
  const cans = add(["Progresso Chicken Noodle 19 oz"], ["Campbell's Chicken Noodle 10.75 oz can", "campbells"]), bowl = add(["Homestyle Chicken Noodle Bowl"]);
  for (const [list, want] of [[cans, ["Campbell's Chicken Noodle 10.75 oz can", "Progresso Chicken Noodle 19 oz"]], [bowl, ["Homestyle Chicken Noodle Bowl"]]]) {
    for (const typed of ["chicken noodle", "Chicken Noodle", "chicken noodles", "Chicken-Noodle"]) {
      for (let i = "chicken n".length; i <= typed.length; i++) {
        const r = C.search(list, typed.slice(0, i));
        for (const w of want) assert.ok(sure(r).includes(w), JSON.stringify(typed.slice(0, i)) + ": " + w);
        assert.deepEqual(r.closest, [], JSON.stringify(typed.slice(0, i)) + ": never under “No product matches all the words”");
      }
    }
  }
  assert.deepEqual(sure(C.search(cans, "chicken noodle 10.75")), ["Campbell's Chicken Noodle 10.75 oz can"]);
  // the words standing apart in a name stay on the soup path decided before
  const ramen = add(["Ramen Noodles - chicken flavor 3 oz"]);
  assert.ok(!sure(C.search(ramen, "chicken noodle")).includes("Ramen Noodles - chicken flavor 3 oz"));
  // typed without its space, a product known not to be on the list is said to be, never led to a look-alike
  for (const q of ["sourcream", "creamcheese", "icecream"]) { const r = find(q); assert.deepEqual(offered(r), [], q); assert.equal(r.allOther, true, q); }
  for (const q of ["sourcrea", "buttermil"]) assert.ok(!find(q).fixes.some((f) => /soupcream|buttermed/.test(f.text)), q);
  // two typed words still find a pair across " - ", and a word typed in one piece is still put right in one piece
  assert.deepEqual(find("chicken cann").fixes.map((f) => f.text), ["chicken can"]);
  assert.deepEqual(find("papertowl").fixes.map((f) => f.text), ["papertowel"]);
});

test("the final review of the last check: a glued product an administrator added is found apart; only the chicken noodle soup is named by the soup's two words; “chickennoodlesoup”", () => {
  const add = (...more) => items.concat(more.map((m, i) => ({ id: 900 + i, name: m[0], cents: 100, store: "", also: m[1] || "" })));
  const fixes = (r) => r.fixes.map((f) => [f.text, names(f.items)]);
  // typed without its space, a product the list has is offered apart, never said to be not on the list
  const dairy = add(["Cheese - Cream 8 oz"], ["Dairy - misc", "sour cream, cream cheese"], ["Ice Creme Bars 6 ct"]);
  for (const [q, text, want] of [["creamcheese", "cream cheese", "Cheese - Cream 8 oz"], ["sourcream", "sour cream", "Dairy - misc"], ["icecream", "ice cream", "Ice Creme Bars 6 ct"]]) {
    const r = C.search(dairy, q);
    assert.equal(r.allOther, false, q);
    assert.deepEqual(r.unlisted, [], q);
    assert.equal(fixes(r).length, 1, q);
    assert.equal(fixes(r)[0][0], text, q);
    assert.ok(fixes(r)[0][1].includes(want), q + ": " + want);
  }
  // on the starting list they are still not on it
  for (const q of ["sourcream", "creamcheese", "icecream"]) assert.equal(find(q).allOther, true, q);
  // a baby food, a kit or a meal that has the two words after what it is: "chicken noodle" still offers the soups
  for (const name of ["Baby Food - Chicken Noodle Dinner 4 oz", "Hormel Compleats Chicken & Noodles 10 oz", "Dinner Kit - Chicken Noodle", "Frozen Meal - Chicken Noodle Bake"]) {
    const list = add([name]);
    for (const q of ["chicken noodle", "chicken noodles", "chicken noodle s"]) {
      const r = C.search(list, q), all = offered(r);
      assert.ok(all.includes("Soup - (Chicken/-or-Tomato) Large"), name + ", " + q + ": the soups are offered");
      assert.notDeepEqual(sure(r), [name], name + ", " + q + ": not the only product");
    }
  }
  // the soup under its label's words is still named, at every letter
  for (const name of ["Progresso Chicken Noodle 19 oz", "Homestyle Chicken Noodle Bowl", "Soup - Chicken Noodle"]) {
    const list = add([name]);
    for (const q of ["chicken noodl", "chicken noodle", "chicken noodles"]) assert.ok(sure(C.search(list, q)).includes(name), name + ", " + q);
  }
  // the soup's three words run together are the soup
  for (const q of ["chickennoodlesoup", "ChickenNoodleSoup"]) {
    assert.ok(offered(find(q)).includes("Soup - (Chicken/-or-Tomato) Large"), q);
    assert.deepEqual(offered(find(q)), offered(find("chicken noodle soup")), q + ": as with the spaces");
  }
});

test("the review of the delta: label words after “Chicken Noodle”; a kind before it; “soup” typed after it; a glued product's look-alikes; a correction lists what it shows; an administrator's slip", () => {
  const add = (...more) => items.concat(more.map((m, i) => ({ id: 950 + i, name: m[0], cents: 100, store: "", also: m[1] || "" })));
  // a soup named by its label with a word after the two words is still the soup, at every letter and with that word typed
  for (const name of ["Campbell's Chicken Noodle Condensed 10.75 oz", "Progresso Chicken Noodle Light 18.5 oz", "Swanson Chicken Noodle Family Size 22 oz",
    "Healthy Choice Chicken Noodle Low Sodium 15 oz", "Campbell's Chicken Noodle, Condensed, 10.75 oz"]) {
    const list = add([name]);
    for (const q of ["chicken noodl", "chicken noodle", "chickennoodle", "chicken noodle s", "chicken noodle soup"]) assert.ok(sure(C.search(list, q)).includes(name), name + ", " + q);
  }
  assert.deepEqual(sure(C.search(add(["Campbell's Chicken Noodle Condensed 10.75 oz"]), "chicken noodle condensed")), ["Campbell's Chicken Noodle Condensed 10.75 oz"]);
  // what stands before the two words says it is another product: the soups are offered
  for (const name of ["Baby Food Chicken Noodle 4 oz", "Dog Food Chicken Noodle 13 oz", "Hamburger Helper Chicken Noodle", "Knorr Pasta Sides Chicken Noodle 4.3 oz", "Gerber Chicken Noodle Dinner 6 oz"]) {
    const r = C.search(add([name]), "chicken noodle");
    assert.ok(offered(r).includes("Soup - (Chicken/-or-Tomato) Large"), name);
    assert.ok(!sure(r).includes(name), name);
  }
  // "soup" typed after the two words keeps the soup named by its label
  for (const name of ["Progresso Chicken Noodle 19 oz", "Homestyle Chicken Noodle Bowl"]) {
    const list = add([name]);
    for (const q of ["chicken noodle s", "chicken noodle so", "chicken noodle sou", "chicken noodle soup"]) assert.deepEqual(sure(C.search(list, q)), [name], name + ", " + q);
  }
  // every correction, accepted, lists the products shown under it (or offers them in one more correction)
  for (const name of ["Baby Food - Chicken Noodle Dinner 4 oz", "Hormel Compleats Chicken & Noodles 10 oz", "Progresso Chicken Noodle 19 oz", "Cottage Chese 24 oz"]) {
    const list = add([name]);
    for (const q of ["chickennoodleso", "chickennoodlesou", "chickenoodle", "chikennoodle", "chickennodle", "chickennoodel", "cottage cheese", "cottagecheese"]) {
      for (const f of C.search(list, q).fixes) {
        const back = C.search(list, f.text), got = offered(back).concat(...back.fixes.map((g) => names(g.items)));
        for (const it of names(f.items)) assert.ok(sure(back).includes(it) || (!sure(back).length && got.includes(it)), name + ", " + q + " -> " + f.text + ": " + it);
      }
    }
  }
  // the soup's word being typed after the two words run together is read as it is with the space
  for (const q of ["chickennoodleso", "chickennoodlesou"]) assert.deepEqual(offered(find(q)), offered(find("chicken noodle soup")), q);
  // a product known not to be on the list, typed without its space: only an item that IS it is offered
  const look = add(["Cream of Broccoli & Cheese Soup 10.5 oz"], ["Cottage Pie - Cheese Topping 12 oz"], ["Trash Can - Bags Included"], ["Sour Gummy Worms - Cream Filled"]);
  for (const q of ["creamcheese", "cottagecheese", "trashbags", "sourcream"]) assert.equal(C.search(look, q).allOther, true, q);
  const right = add(["Cheese - Cream 8 oz"], ["Food - Baby, Stage 2"], ["Sour Creme 16 oz"], ["Cheese, Cottage 16 oz"]);
  for (const [q, want] of [["creamcheese", "Cheese - Cream 8 oz"], ["babyfood", "Food - Baby, Stage 2"], ["sourcream", "Sour Creme 16 oz"], ["cottagecheese", "Cheese, Cottage 16 oz"]]) {
    assert.deepEqual(C.search(right, q).fixes.map((f) => names(f.items)), [[want]], q);
  }
  // an administrator's item with a slip in a word of such a product is offered as it is spelled, never as a match
  for (const [name, q, text] of [["Cottage Chese 24 oz", "cottage cheese", "cottage chese"], ["Sour Crem 16 oz", "sour cream", "sour crem"], ["Whiped Cream 7 oz", "whipped cream", "whiped cream"]]) {
    const r = C.search(add([name]), q);
    assert.deepEqual(sure(r), [], q);
    assert.deepEqual(r.fixes.map((f) => [f.text, names(f.items)]), [[text, [name]]], q);
  }
  // on the starting list nothing of this changes: "sour cream" is not "Soup - Cream", "flour" not Floor Cleaner
  for (const q of ["sour cream", "flour", "beer", "cream cheese", "sourcream", "pork chops"]) assert.equal(find(q).allOther, true, q);
});

test("the review of the merged fixes: a glued product's item in other styles; a ramen or pasta named like the soup; an administrator's slip with a count, a plural or run together; a slip in “soup”", () => {
  const add = (...more) => items.concat(more.map((m, i) => ({ id: 970 + i, name: m[0], cents: 100, store: "", also: m[1] || "" })));
  // an item that IS the product, with a word between, in the list's bracket style or with a describing word in its variety
  for (const [name, q, text] of [["Pork Loin Chops 1 lb", "porkchops", "pork chops"], ["Cheese (Cream) 8 oz", "creamcheese", "cream cheese"], ["Taco Hard Shells 12 ct", "tacoshells", "taco shells"],
    ["Bags - Kitchen Trash", "trashbags", "trash bags"], ["Food (Dog) 15 lb", "dogfood", "dog food"], ["Cream - Light Sour", "sourcream", "sour cream"], ["Plates/Bowls (Paper)", "paperplates", "paper plates"]]) {
    assert.deepEqual(C.search(add([name]), q).fixes.map((f) => [f.text, names(f.items)]), [[text, [name]]], name + ", " + q);
  }
  // a look-alike is still not offered: what it is ends with another word, or the words stand after "in" or "with"
  for (const [name, q] of [["Olive Tapenade in Oil", "oliveoil"], ["Cream of Broccoli & Cheese Soup 10.5 oz", "creamcheese"], ["Cottage Pie - Cheese Topping 12 oz", "cottagecheese"],
    ["Sour Patch Kids (Cream Soda)", "sourcream"], ["Dog Bowl - Food Grade", "dogfood"], ["Cream Sauce with Cheese", "creamcheese"], ["Trash Can - Bags Included", "trashbags"]]) {
    assert.equal(C.search(add([name]), q).allOther, true, name + ", " + q);
  }
  // a ramen, a pasta mix or a noodle cup named with "Chicken Noodle" is not the soup, also with a label word after the two words
  for (const name of ["Top Ramen Chicken Noodle Original 3 oz", "Maruchan Ramen Chicken Noodle Lite 3 oz", "Pasta Roni Chicken Noodle Classic 4 oz", "Rice-A-Roni Chicken Noodle Original",
    "Cup Noodles Chicken Noodle Light", "Ramen Chicken Noodle 3 oz"]) {
    for (const q of ["chicken noodle", "chicken noodle soup"]) {
      const r = C.search(add([name]), q);
      assert.ok(offered(r).includes("Soup - (Chicken/-or-Tomato) Large"), name + ", " + q);
      assert.ok(!sure(r).includes(name), name + ", " + q);
    }
  }
  assert.deepEqual(sure(C.search(add(["Campbell's Chicken Noodle Condensed 10.75 oz"]), "chicken noodle")), ["Campbell's Chicken Noodle Condensed 10.75 oz"]);
  // an administrator's slip is offered for the product typed with a count first, as a plural, or run together
  for (const [name, text, qs] of [["Cottage Chese 24 oz", "cottage chese", ["2 cottage cheese", "cottage cheeses", "2 cottagecheese"]], ["Sour Crem 16 oz", "sour crem", ["12 sour cream", "sour creams"]],
    ["Pork Chps 1 lb", "pork chps", ["porkchops"]], ["Baby Fodd 4 oz", "baby fodd", ["babyfood", "baby foods"]], ["Hand Sanitzer 8 oz", "hand sanitzer", ["handsanitizer", "2 hand sanitizer"]]]) {
    for (const q of qs) {
      const r = C.search(add([name]), q);
      assert.deepEqual(sure(r), [], q);
      assert.deepEqual(r.fixes.map((f) => [f.text, names(f.items)]), [[text, [name]]], q);
      assert.equal(r.count, /^\d/.test(q) ? q.split(" ")[0] : "", q);
    }
  }
  for (const q of ["2 pork chops", "pork chop", "porkchops", "2 cottage cheese", "cottage cheeses"]) assert.equal(find(q).allOther, true, q);
  // a slip in "soup" after the two words, and words after "soup", keep the soup named by its label
  const prog = add(["Progresso Chicken Noodle 19 oz"]);
  for (const q of ["chicken noodle soop", "chicken noodle soupe", "chicken noodle sopu", "chicken noodle sop", "chicken noodle sup", "chiken noodle soop", "progresso chicken noodle soop"]) {
    const r = C.search(prog, q);
    assert.deepEqual(sure(r), [], q);
    assert.deepEqual(r.fixes.map((f) => names(f.items)), [["Progresso Chicken Noodle 19 oz"]], q);
    for (const f of r.fixes) assert.deepEqual(sure(C.search(prog, f.text)), ["Progresso Chicken Noodle 19 oz"], q + " -> " + f.text);
  }
  for (const q of ["chicken noodle soup 19 oz", "chicken noodle soups 19 oz", "chicken noodle soup progresso"]) assert.deepEqual(sure(C.search(prog, q)), ["Progresso Chicken Noodle 19 oz"], q);
  assert.deepEqual(C.search(prog, "chicken noodle soop 19 oz").fixes.map((f) => [f.text, names(f.items)]), [["chicken noodle soup 19 oz", ["Progresso Chicken Noodle 19 oz"]]]);
  // every correction, accepted, lists what it shows, also beside a soup that only has the three words ("Chicken Ramen Noodle Soup")
  const both = add(["Progresso Chicken Noodle 19 oz"], ["Chicken Ramen Noodle Soup 3 oz"], ["Instant Noodle Soup - Chicken 12 pk"]);
  for (const q of ["chicken noodle soop", "chicken noodle sop", "chicken noodle soap", "chiken noodle suop", "chicken and noodle soupp"]) {
    const r = C.search(both, q);
    assert.ok(r.fixes.length, q);
    for (const f of r.fixes) { const back = sure(C.search(both, f.text)); for (const it of names(f.items)) assert.ok(back.includes(it), q + " -> " + f.text + ": " + it); }
  }
  // a word an administrator wrote in a product's name is that product's word, not a slip of "soup"
  const soupe = add(["Progresso Chicken Noodle 19 oz"], ["Chicken Noodle Soupe 10 oz"]);
  assert.deepEqual(sure(C.search(soupe, "chicken noodle soupe")), ["Chicken Noodle Soupe 10 oz"]);
  // without such a soup on the list nothing of this changes
  for (const q of ["chicken noodle soop", "chicken noodle soup 19 oz", "chicken noodle soap"]) assert.ok(!find(q).fixes.some((f) => /soup 19|soup$/.test(f.text) && f.text !== "chicken noodle soup"), q);
  assert.ok(offered(find("chicken noodle soop")).includes("Soup - (Chicken/-or-Tomato) Large"));
});

test("the second review of the merged fixes: a run-together product's first word in another product's brackets or variety is no match for it, and the administrator's slip is offered", () => {
  const add = (...more) => items.concat(more.map((m, i) => ({ id: 990 + i, name: m[0], cents: 100, store: "", also: m[1] || "" })));
  // what it is has another word before the last one, and the first word stands only in its brackets or variety: a look-alike
  for (const [name, q] of [["Shower Gel (Hair & Body) 18 oz", "hairgel"], ["Barbasol Shaving Cream - Arctic Ice 10 oz", "icecream"], ["Fruit Cups (Plastic) 4 ct", "plasticcups"],
    ["Cocoa Powder (Baking) 8 oz", "bakingpowder"], ["Shells & Cheese (Cream Sauce) 12 oz", "creamcheese"], ["Ice Cream (Sour Cherry) 48 oz", "sourcream"], ["Egg Rolls (Pizza) 6 ct", "pizzarolls"],
    ["Barbasol Shaving Cream - Arctic Ice 10 oz", "2 icecream"], ["Shower Gel (Hair & Body) 18 oz", "hairgels"]]) {
    assert.equal(C.search(add([name]), q).allOther, true, name + ", " + q);
  }
  // beside such a look-alike the administrator's item with a slip is offered as it is spelled
  for (const [other, name, q, text] of [["Barbasol Shaving Cream - Arctic Ice 10 oz", "Ice Craem 48 oz", "icecream", "ice craem"], ["Shells & Cheese (Cream Sauce) 12 oz", "Cream Chese 8 oz", "creamcheese", "cream chese"],
    ["Shower Gel (Hair & Body) 18 oz", "Hair Gell 8 oz", "hairgels", "hair gell"]]) {
    const r = C.search(add([other], [name]), q);
    assert.deepEqual(sure(r), [], q);
    assert.deepEqual(r.fixes.map((f) => [f.text, names(f.items)]), [[text, [name]]], q);
  }
  // what it is in one word with the others in its brackets or variety is still the product
  for (const [name, q, text] of [["Cheese (Cream) 8 oz", "creamcheese", "cream cheese"], ["Bags - Kitchen Trash", "trashbags", "trash bags"], ["Cups or Plates (Plastic) 50 ct", "plasticcups", "plastic cups"],
    ["Cream - Light Sour", "sourcream", "sour cream"], ["Plates/Bowls (Paper)", "paperplates", "paper plates"], ["Pork Loin Chops 1 lb", "porkchops", "pork chops"]]) {
    assert.deepEqual(C.search(add([name]), q).fixes.map((f) => [f.text, names(f.items)]), [[text, [name]]], name + ", " + q);
  }
});
