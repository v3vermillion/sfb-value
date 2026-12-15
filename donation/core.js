// Donation Inventory: the rules of the app, with no screen code, so they can be tested on their own.
// Loaded as a plain script in the page (window.SFBCore) and as a module in the tests.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SFBCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const CONFIRM_OVER = 25;        // a quantity above this is confirmed with the user
  const MAX_QTY = 9999;
  const MAX_CENTS = 99999999;
  const PRICE_ASK_OVER = 2500;    // a price above $25.00 (or of $0.00) is confirmed with the administrator
  const ALSO_MAX = 400;

  /** Lower case, single spaces: "  Cereal -  Family " -> "cereal - family". */
  function norm(s) {
    return String(s == null ? "" : s).toLowerCase().replace(/\s+/g, " ").trim();
  }

  /** As norm, with punctuation read as spaces: "Cereal - family -18-24oz" -> "cereal family 18 24oz". */
  function loose(s) {
    return norm(s).replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  }

  const order = new Intl.Collator("en", { numeric: true });
  /** Alphabetical, numbers read as numbers: "Corn - 15 oz can" before "Corn - 29 oz can", "Applesauce 6-pack" before "Applesauce 24 oz". */
  function sortItems(items) {
    return items.map((it) => ({ it, k: loose(it.name) })).sort((a, b) => order.compare(a.k, b.k) || order.compare(a.it.name, b.it.name)).map((x) => x.it);
  }

  // ---- lookup -------------------------------------------------------------------------------------------------
  // What the volunteer sees for what has been typed, in this order (docs/DECISIONS.md 2026-12-05, second entry):
  //   starts  : names that BEGIN with the entry. The specification's rule; nothing else is ever mixed into it.
  //   others  : every typed word is a word of the name or one of the item's "also found by" words, in any order.
  //   fixes   : only when both are empty: the same after correcting a likely misspelling ("Did you mean").
  //   closest : only when all three are empty: items named by some of the words, the rest ignored
  //             ("kroger green beans": the brand is not in the list, the green beans are).
  // A whole number typed first is how many, not a size ("12 cans of tuna"): it is left out and reported as `count`.
  // Nothing here chooses an item: the screen offers rows and the volunteer picks one.

  /** Words that say nothing about the product; ignored when anything else was typed. */
  const STOP = new Set("a an and or of the with in n for great value brand walmart equate".split(" "));
  /** Words of size and packing: they tell items of one family apart, they do not say what the product is. */
  const SIZE = new Set("gallon large small medium med xlarge case pack packs roll container box bag can carton jar bottle individual regular family misc packets slices".split(" "));
  /**
   * Things people donate that are correctly spelled and are not misspellings of anything: a word here is never
   * "corrected" into a product of the list (flour is not floor, beer is not beef). It only stops a guess: when the
   * list has an item or an "also found by" word for it, that match comes first and this list is never consulted.
   */
  const OTHER = ("flour, sugar, coffee, tea, salt, pepper, spice, spices, seasoning, oil, vinegar, shortening, yeast, cocoa, honey, syrup, molasses, " +
    "beer, wine, liquor, soda, pop, cola, water, lemonade, sardines, salmon, spam, ham, bacon, sausage, steak, ribs, roast, lamb, shrimp, crab, " +
    "crackers, saltines, cookies, candy, sweets, chocolate, gum, mints, brownies, pancake, pancakes, waffles, grits, cornmeal, tortillas, croutons, " +
    "pickles, olives, salsa, gravy, bouillon, tomatoes, beets, spinach, sauerkraut, mushrooms, asparagus, pumpkin, yams, lentils, " +
    "peanuts, almonds, cashews, walnuts, nuts, seeds, popsicles, margarine, creamer, formula, diapers, litter, batteries, foil, napkins, plates, cups, " +
    "utensils, forks, spoons, straws, sponges, bleach, pads, tampons, sunscreen, chapstick, perfume, cologne, comb, brush, socks, gloves, blanket, " +
    "sour cream, cream cheese, cottage cheese, ice cream, whipped cream, baby food, pet food, dog food, cat food, cat litter, bird seed, tomato paste, " +
    "sweet potatoes, pork chops, pop tarts, rice cakes, taco shells, trash bags, garbage bags, sandwich bags, paper plates, plastic cups, light bulbs, " +
    "cotton balls, hair spray, hair gel, nail polish, pull ups, corn starch, cornstarch, baking soda, baking powder, olive oil, " +
    "cherries, cherry, coke, custard, marinade, fries, glad, eggo, cash, evaporated milk, condensed milk, powdered milk, dry milk, " +
    "gatorade, hand sanitizer, cranberry sauce, protein bars, pizza, pizza rolls, ensure, jerky, purell").split(", ");

  /** What makes a number typed first a size and not a count ("12 oz tuna", "6 pack toilet paper"), also while it is still being typed. */
  const UNITS = "oz ounce ounces lb lbs pound pounds ct count dz dozen pack packs pk gallon gallons slice slices squeeze".split(" ");

  /** Spellings brought to the list's own. */
  const SAME = { ounce: "oz", ounces: "oz", pound: "lb", pounds: "lb", lbs: "lb", canned: "can", cans: "can", dozen: "dz", count: "ct" };
  /**
   * Two spellings of one word. A word of the list stays as it is written there; typed either way it is found
   * ("shaving creme" is Shaving Cream, and an item named "Creme Rinse" is found by "cream rinse").
   */
  const TWIN = { creme: "cream", cream: "creme" };

  /** The words of a text. "15oz" -> 15, oz; "12.5" and "1/2" stay whole; "0z" (a zero) is read as oz. */
  function words(s) {
    const t = norm(s).replace(/['’]/g, "").replace(/\b0z\b/g, "oz").replace(/(\d)([a-z])/g, "$1 $2").replace(/([a-z])(\d)/g, "$1 $2");
    return (t.match(/\d+(?:[./]\d+)?|[a-z]+/g) || []).map((w) => SAME[w] || w);
  }

  /** Singular form, for comparing whole words: beans -> bean, peaches -> peach, potatoes -> potato. */
  function stem(w) {
    if (w.length > 4 && /(ch|sh|ss|x|o)es$/.test(w)) return w.slice(0, -2);
    if (w.length > 3 && /[^s]s$/.test(w)) return w.slice(0, -1);
    return w;
  }
  const same = (a, b) => a === b || stem(a) === stem(b) || TWIN[stem(a)] === stem(b);
  /** x begins with t, in either spelling ("crem" is a beginning of "creme", so of Cream). */
  const begins = (x, t) => { const s = stem(x), tw = TWIN[s]; return x.startsWith(t) || (tw !== undefined && (tw + x.slice(s.length)).startsWith(t)); };

  /**
   * Edits from a to b: a letter added, dropped or changed, or two neighbours swapped, count 1 each.
   * With `start`, also the edits to the beginning of b (the word is still being typed).
   */
  function edits(a, b, max, start) {
    const n = a.length, m = Math.min(b.length, n + max);
    let prev2 = null, prev = Array.from({ length: m + 1 }, (_, j) => j), cur;
    for (let i = 1; i <= n; i++) {
      cur = [i];
      for (let j = 1; j <= m; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], prev2[j - 2] + 1);
      }
      prev2 = prev; prev = cur;
    }
    const whole = b.length <= m ? prev[b.length] : max + 1;
    return Math.min(whole, start && n >= 5 ? Math.min.apply(null, prev.slice(Math.max(0, n - max))) : max + 1);
  }

  /**
   * 0 when t is not a likely misspelling of w, otherwise the number of edits.
   * Words under 4 letters and numbers are never corrected; 4 to 7 letters allow one edit, 8 or more allow two;
   * the first letter must be right in a word under 5 letters and whenever two edits are needed.
   * A word of 5 to 7 letters is also the word it is with two letters left out, its first and last letter in place
   * ("chikn" is chicken, "spageti" spaghetti): typed by its sound, a word loses letters more often than it gains them.
   */
  function near(t, w, start, cap) {
    if (t.length < 4 || w.length < 4 || /\d/.test(t + w)) return 0;
    const max = Math.min(cap || 2, t.length >= 8 ? 2 : 1), d = edits(t, w, max, start);
    if (d > max && max === 1 && cap !== 1 && t.length >= 5 && leftOut(t, w)) return 2;
    return d > max || ((t.length < 5 || d === 2) && t[0] !== w[0]) ? 0 : d;
  }
  /** t is w without two of its letters, the first and the last letter being the same. */
  function leftOut(t, w) {
    if (w.length !== t.length + 2 || t[0] !== w[0] || t[t.length - 1] !== w[w.length - 1]) return false;
    let i = 0;
    for (let j = 0; j < w.length && i < t.length; j++) if (t[i] === w[j]) i++;
    return i === t.length;
  }

  const indexed = new WeakMap();
  function index(it) {
    const had = indexed.get(it);
    if (had && had.of === it.name + "\n" + (it.also || "")) return had;
    const name = words(it.name), joined = [];
    for (const c of norm(it.name).replace(/['’]/g, "").match(/[a-z]+(?:-[a-z]+)+/g) || []) joined.push({ w: c.replace(/-/g, ""), at: c.indexOf("-") });   // Beef-a-Roni -> beefaroni
    // Paper Towel -> papertowel. Two words a " - " or "/" stands between ("Soup - Cream", "Peanut Butter - med") are joined only
    // for two typed words ("chicken cann": "chicken can"); one typed word is never put right to them ("sourcream" is not "soupcream").
    const inside = new Set();
    for (const part of String(it.name).split(/\s+-|-\s+|\//)) { const pw = words(part); for (let i = 0; i + 1 < pw.length; i++) inside.add(pw[i] + pw[i + 1]); }
    for (let i = 0; i + 1 < name.length; i++) if (/^[a-z]+$/.test(name[i] + name[i + 1])) joined.push({ w: name[i] + name[i + 1], at: name[i].length, two: true, apart: !inside.has(name[i] + name[i + 1]) });
    const whole = String(it.also || "").split(",").map((p) => words(p)).filter((p) => p.length);     // each other name, every word of it
    const phrases = whole.map((p) => p.filter((w) => !STOP.has(w))).filter((p) => p.length);
    const ranges = [];
    String(it.name).replace(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/g, (all, lo, hi) => { if (+lo < +hi) ranges.push([+lo, +hi]); return all; });
    // What the item IS, without sizes and remarks: "Green Beans - 15 oz can" -> green, beans; "Hand (Liquid) Soap" -> hand, soap;
    // "Milk Gallon" -> milk. A name that offers a choice is each of them: "Large Potato/Rice" -> potato | rice; "Bread or Buns" -> bread | buns.
    const heads = String(it.name).replace(/\([^)]*\)/g, " ").split(/\s-|-\s|\d/)[0].split(/\/|\sor\s/i)
      .map((part) => words(part).filter((w) => !STOP.has(w) && !SIZE.has(w))).filter((h) => h.length);
    const head = [].concat.apply([], heads), lasts = new Set(heads.map((h) => h[h.length - 1]));
    // Short pieces of a hyphenated name ("jell" of Jell-O, "roni" of Beef-a-Roni) are not words anyone means: never offered as a correction
    const pieces = new Set();
    for (const c of norm(it.name).replace(/['’]/g, "").match(/[a-z]+(?:-[a-z]+)+/g) || []) for (const w of c.split("-")) if (w.length < 5) pieces.add(w);
    const ix = { of: it.name + "\n" + (it.also || ""), name, joined, phrases, whole, ranges, head, heads, lasts, pieces };
    indexed.set(it, ix);
    return ix;
  }

  /**
   * A typed word against a word of the name, as the same word. A plural names the thing itself, so a typed plural
   * fits a singular only when that word is what the item is ("soups" is Soup; "peanuts" is not Peanut Butter),
   * and never when the plural is itself known as another product ("tomatoes" is not the soup "(Tomato-based)").
   */
  function sameIn(x, t, ix) {
    if (x === t) return true;
    if (stem(x) !== stem(t) && TWIN[stem(t)] !== stem(x)) return false;
    return t.length <= x.length || !ix.head.length || ix.lasts.has(x) || (!ix.head.includes(x) && !otherOne.has(stem(t)));
  }

  /** How a typed word fits the item's NAME: c 3 = one of its words (whole, or its beginning), 1 = a likely misspelling, 0 = no. */
  function fitName(t, ix, last, opt, pair) {
    const num = /^\d/.test(t);
    const whole = ix.name.find((x) => sameIn(x, t, ix) || (x === "med" && t === "medium"));   // the sheet writes "med" on two items
    if (whole) return { c: 3, w: whole, d: 0, whole: true };
    const w = ix.name.find((x) => (num ? last : t.length >= 2 || last) && begins(x, t)) || ix.joined.find((x) => same(x.w, t) || (t.length >= x.at + 2 && x.w.startsWith(t)));
    if (w) return { c: 3, w: w.w || w, d: 0 };
    if (num) return ix.ranges.some((r) => +t >= r[0] && +t <= r[1]) ? { c: 3, w: t, d: 0 } : { c: 0 };   // "20" fits "18-24oz"; a number is never corrected
    let best = { c: 0 };
    if (opt.fuzzy !== false) {
      for (const x of ix.name) {
        if (ix.pieces.has(x) || stem(x) === stem(t) || TWIN[stem(t)] === stem(x)) continue;       // not a piece of a name, and not a plural the rule above refused
        const d = near(t, x, !pair);
        if (d && (!best.c || d < best.d)) best = { c: 1, w: x, d };
      }
      for (const x of ix.joined) { if (x.apart && !pair) continue; const d = near(t, x.w, false, pair ? 1 : 2); if (d && (!best.c || d < best.d)) best = { c: 1, w: x.w, d, at: x.two ? x.at : 0 }; }
    }
    return best;
  }

  /**
   * How a typed word fits one "also found by" word: 2 = that word, whole (never its beginning: "jiff" is not "jiffy",
   * "glad" is not "glade"), 1 = a likely misspelling of it.
   */
  function fitAlso(t, w, opt) {
    if (same(w, t)) return { c: 2, w, d: 0 };
    const d = opt.fuzzy === false ? 0 : near(t, w, false);
    return d ? { c: 1, w, d, also: true } : { c: 0 };
  }

  /** Every typed word against one item. An "also" phrase counts only when ALL of its words were typed ("soda" alone is not "soda crackers"). */
  function fitItem(toks, ix, opt) {
    const exact = { fuzzy: false }, keep = opt.keep || [], solid = opt.solid || [];   // keep[i]: word i is never corrected; solid[i]: not by itself, for this item
    const end = toks.length - 1, fits = toks.map((t, i) => fitName(t, ix, i === end, keep[i] || solid[i] ? exact : opt));
    for (let i = 0; i < end; i++) {                                    // "tooth brush" -> Toothbrush, "apple sauce" -> Applesauce
      if (!/^[a-z]+$/.test(toks[i] + toks[i + 1])) continue;
      const j = fitName(toks[i] + toks[i + 1], ix, i + 1 === end, keep[i] || keep[i + 1] ? exact : opt, true);
      if (j.c > Math.min(fits[i].c, fits[i + 1].c) && (j.c > 1 || Math.min(toks[i].length, toks[i + 1].length) >= 3)) {
        // two typed words put right to two words of the name are written as two words ("noodles soup": "noodle soup", not "noodlesoup")
        if (j.c === 1 && j.at) { fits[i] = Object.assign({}, j, { w: j.w.slice(0, j.at) }); fits[i + 1] = Object.assign({}, j, { w: j.w.slice(j.at) }); }
        else { fits[i] = j; fits[i + 1] = j; }
        i++;
      }
    }
    let phrase = false;
    for (const p of ix.phrases) {
      const m = p.map((w) => {
        const one = toks.map((t, i) => Object.assign({ i }, fitAlso(t, w, keep[i] || solid[i] ? exact : opt))).sort((a, b) => b.c - a.c)[0];
        if (one.c === 2) return one;
        // two typed words that are one word of the other name ("dish washer soap" is "dishwasher soap"), as for the item's own name above;
        // not a single letter beside a word ("campbell s chick" is not the razor brand "schick")
        for (let i = 0; i < end; i++) if (Math.min(toks[i].length, toks[i + 1].length) > 1 && /^[a-z]+$/.test(toks[i] + toks[i + 1]) && same(w, toks[i] + toks[i + 1])) return { i, two: true, c: 2, w, d: 0 };
        return one;
      });
      if (!m.every((x) => x.c)) continue;
      if (m.every((x) => x.c === 2)) phrase = true;
      // a misspelled word of a name of several words is corrected to that name ("mout rinse" is "mouth rinse", not "mouthwash rinse")
      const rest = p.length > 1 && m.some((x) => x.c === 2);
      for (const x of m) for (const i of x.two ? [x.i, x.i + 1] : [x.i]) if (x.c > fits[i].c || (rest && x.c === 1 && (fits[i].c === 1 || !fits[i].whole))) fits[i] = x;
    }
    return { fits, phrase };
  }

  const otherOne = new Set(), otherMany = [], otherSaid = new Set();
  for (const p of OTHER) { const w = words(p); if (w.length === 1) { otherOne.add(stem(w[0])); otherSaid.add(w[0]); } else otherMany.push(w.map(stem)); }
  /**
   * The typed words that are (part of) a product known not to be a misspelling:
   * { keep: one true/false per word (never corrected), named: the same, but only where the product itself was typed
   *   ("peanuts", "sweet potatoes"; not "peanut" or "tomato", which are also words of names in the list `vocab`),
   *   names: those products as typed, two-word ones as one ("cream cheese") }.
   */
  function known(toks, vocab) {
    const st = toks.map((t) => (stem(t) === "creme" ? "cream" : stem(t))), keep = st.map(() => false), named = st.map(() => false), names = [];
    for (let i = 0; i < st.length; i++) {
      const many = otherMany.filter((p) => i + p.length <= st.length && p.every((w, j) => st[i + j] === w)).sort((x, y) => y.length - x.length)[0];
      const glued = !many && otherMany.some((p) => p.join("") === st[i]);      // typed without its space: "sourcream" is sour cream
      const n = many ? many.length : glued || otherOne.has(st[i]) ? 1 : 0;
      if (!n) continue;
      const said = !!many || glued || otherSaid.has(toks[i]) || !vocab.has(toks[i]);
      for (let j = 0; j < n; j++) { keep[i + j] = true; named[i + j] = said; }
      if (said) names.push(toks.slice(i, i + n).join(" "));
      i += n - 1;
    }
    return { keep, named, names };
  }
  const isSize = (w) => /^\d/.test(w) || SIZE.has(w) || UNITS.includes(w) || w === "cup" || w === "cups";   // "fruit cups" are fruit
  const JOIN = new Set(["and", "or", "n"]), PREP = new Set(["in", "with", "for"]);
  /** Words that single out one size or kind of a family. */
  const VARIANT = new Set("large xlarge medium med small family case individual regular".split(" "));
  /**
   * Of the items an entry fits equally, which comes first. 0: the name is exactly the words typed ("gallon of milk" is
   * Milk Gallon, not Milk 1/2 gallon). Otherwise 1 + the size words of the name that were not typed: a row for one
   * size comes after the rows without one ("tomato soup": the 10.75 oz can before "... Large"; "potatoes": the bag
   * before "Large Potato/Rice"). Rows that tie stay in the list's own order.
   */
  function apart(it, toks) {
    const ix = index(it), left = ix.name.filter((x) => !STOP.has(x) && !toks.some((t) => sameIn(x, t, ix) || (x === "med" && t === "medium")));
    return left.length ? 1 + left.filter((x) => VARIANT.has(x)).length : 0;
  }

  /**
   * What to show for an entry:
   *   { starts, others, fixes: [{ text, items }], closest, rest, ignored, unlisted, allOther, count, digits }
   * With `closest`: rest is the part of the entry the rows were found for, ignored the typed words that were left out.
   * unlisted: the typed products known to be other products (allOther: the whole entry is). count: a whole number
   * typed first, left out of the lookup. digits: the entry is only a number.
   */
  /** Words a label puts after "Chicken Noodle" on a soup ("Condensed", "Light", "Family Size", "Low Sodium", "On The Go"). */
  const SOUP_AFTER = /^(soups?|bowls?|cups?|can|condensed|light|lite|low|reduced|less|sodium|salt|fat|free|size|microwavable|lg|ready|to|serve|on|go|hearty|classic|original|homestyle|organic|healthy|request)$/;
  /** Words before "Chicken Noodle" that say the item is another kind of product ("Baby Food", "Dog Food", "Hamburger Helper", "Pasta Sides",
   *  "Top Ramen", "Pasta Roni", "Cup Noodles"). */
  const SOUP_NOT = /^(foods?|helpers?|sides?|kits?|meals?|dinners?|entrees?|casseroles?|skillets?|ramen|roni|pasta|noodles)$/;
  /**
   * A soup typed by its kind alone, as the label prints it largest ("Chicken Noodle"): it is read with the word "soup",
   * so the soups are offered. Without it the two words belong to other products (canned chicken, pasta).
   * null when the entry is not those two words; otherwise { fixed: the entry with a slip in the two words put right,
   * read: that with the word "soup" }.
   */
  function impliedSoup(typed, listed) {
    // the words as typed, and what stands between them: "Chicken-Noodle" and "chicken/noodle" are the two words as well
    // ("chickennoodle" run together is the two words too)
    const parts = String(typed == null ? "" : typed).trim().replace(/\b(chicken)(noodles?)(soups?|sou?)?\b/gi, (m, a, b, c) => a + " " + b + (c ? " " + c : "")).split(/([^A-Za-z0-9'’]+)/), at = [];
    parts.forEach((p, j) => { if (j % 2 === 0 && p) at.push(j); });
    const ws = at.map((j) => loose(parts[j]));
    // also one slip of the hand ("chiken noodle", "chicken nodle"); a word the price list has is that word, not a slip ("chickpea")
    const slip = (w, x) => near(w, x, false) > 0 && !listed(w);
    const like = (w, x) => w === x || stem(w) === x || slip(w, x);
    const skip = (w) => !w || w === "and" || w === "n";
    for (let i = 0; i < ws.length; i++) {
      if (!like(ws[i], "chicken")) continue;
      let k = i + 1;
      while (k < ws.length && skip(ws[k])) k++;
      if (k >= ws.length || !(like(ws[k], "noodle") || slip(ws[k], "noodles"))) continue;
      // the two words are read as spelled right, so a slip gives the list the right spelling gives
      const as = (was, w) => (/^[A-Z]/.test(was) ? w[0].toUpperCase() + w.slice(1) : w);     // a capital stays a capital
      if (ws[i] !== "chicken") parts[at[i]] = as(parts[at[i]], "chicken");
      if (ws[k] !== "noodle" && ws[k] !== "noodles") parts[at[k]] = as(parts[at[k]], /s$/.test(ws[k]) ? "noodles" : "noodle");
      const fixed = parts.join(""), end = ws.length - 1;
      if (ws.some((w) => /^(soups?|ramen|cup|cups|bowl|bowls|instant)$/.test(w))) return { fixed, read: fixed };
      // "soup" being typed after the two words ("chicken noodle so") is read as typed out: the list stays as it is until the word is whole
      if (k < end && /^s(ou?)?$/.test(ws[end])) { parts[at[end]] = "soup"; return { fixed, read: parts.join("") }; }
      return { fixed, read: fixed + " soup" };
    }
    return null;
  }

  /**
   * One typed word of 6 letters or more that is two (else three) words of the list run together ("handsoap",
   * "macncheese", "porkandbeans"): the entry with those words apart, or null. The words are those of the names and
   * other names, with "and", "n" and "of".
   */
  function runApart(items, entry) {
    const vocab = new Set(["and", "n", "of"]);
    for (const it of items) { const ix = index(it); for (const w of ix.name.concat([].concat.apply([], ix.whole))) if (/^[a-z]{2,}$/.test(w)) { vocab.add(w); vocab.add(stem(w)); } }
    const ok = (w) => vocab.has(w) || vocab.has(stem(w));
    const cut = (t, n) => {
      if (n === 1) return ok(t) ? [t] : null;
      for (let i = 1; i <= t.length - 2; i++) { const a = t.slice(0, i); if (!vocab.has(a)) continue; const b = cut(t.slice(i), n - 1); if (b) return [a].concat(b); }
      return null;
    };
    let changed = false;
    const out = String(entry == null ? "" : entry).trim().split(/\s+/).map((raw) => {
      const t = norm(raw);
      if (!/^[a-z]{6,}$/.test(t) || ok(t)) return raw;
      const parts = cut(t, 2) || cut(t, 3);
      if (!parts) return raw;
      changed = true;
      return parts.join(" ");
    });
    return changed ? out.join(" ") : null;
  }
  /**
   * The item is the product the words name, not one that merely has them: an other name of it is those words, they stand
   * side by side in its name ("Sour Creme 16 oz", "Ice Creme Bars"), they are all that it is ("Cheese, Cottage"), or it is
   * written in the list's own "Kind - variety" style ("Cheese - Cream 8 oz", "Food - Baby", "Plates - Paper"). Creme is cream.
   */
  function isProduct(it, text) {
    const cm = (w) => (stem(w) === "creme" ? "cream" : stem(w)), W = words(text).filter((w) => !STOP.has(w) && !/^\d/.test(w)).map(cm);
    const all = (a) => a.length === W.length && W.every((w) => a.includes(w));
    const ix = index(it), n = ix.name.filter((w) => !STOP.has(w)).map(cm);
    if (!W.length || ix.phrases.some((p) => all(p.map(cm))) || ix.heads.some((h) => all(h.map(cm)))) return W.length > 0;
    for (let i = 0; i + W.length <= n.length; i++) if (W.every((w, j) => n[i + j] === w)) return true;
    const parts = String(it.name).split(/\s+-\s+/), v = parts.length > 1 ? words(parts[1]).filter((w) => !STOP.has(w) && !SIZE.has(w) && !/^\d/.test(w)).map(cm) : [];
    if (W.length === 2 && v[0] === W[0] && ix.heads.some((h) => cm(h[h.length - 1]) === W[1])) return true;
    // What it is ends with the last word, and the other words stand in what it is, in its variety or in its brackets
    // ("Pork Loin Chops", "Taco Hard Shells", "Cheese (Cream) 8 oz", "Bags - Kitchen Trash", "Food (Dog) 15 lb"). What it is:
    // the name up to " - ", "(" or a digit, and up to "in", "with" or "for" ("Olive Tapenade in Oil" is a tapenade, "Cottage
    // Pie - Cheese Topping" a pie, "Cream of Broccoli & Cheese Soup" a soup); with a choice ("Plates/Bowls (Paper)") each choice too.
    const kind = String(it.name).split(/\s-|-\s|\(|\d/)[0], more = v.concat(words((String(it.name).match(/\([^)]*\)/g) || []).join(" ")).filter((w) => !STOP.has(w)).map(cm));
    const ends = (text) => {
      const raw = words(text), cut = raw.findIndex((w, i) => i > 0 && PREP.has(w)), k = (cut > 0 ? raw.slice(0, cut) : raw).filter((w) => !STOP.has(w) && !SIZE.has(w)).map(cm);
      // a word in its variety or brackets counts only where what it is is the last word alone ("Cheese (Cream)", "Bags - Kitchen
      // Trash"): "Shower Gel (Hair & Body)" is a shower gel, "Fruit Cups (Plastic)" fruit, "Shaving Cream - Arctic Ice" a shaving cream
      return k.length > 0 && k[k.length - 1] === W[W.length - 1] && W.slice(0, -1).every((w) => k.includes(w) || (k.length === 1 && more.includes(w)));
    };
    return W.length >= 2 && [kind].concat(kind.split(/\/|\sor\s/i)).some(ends);
  }
  /**
   * The words of a product of two words or more found in an item's name with one of them one letter off: { text: the
   * words as the item spells them, items } or null. Only side by side in one part of the name (never across " - " or "/":
   * "sour cream" is not "Soup - Cream"), every other word as typed, and the slipped word on no other item of the list
   * (a slip of the list, not a word of it: "flour" is never Floor, which is never a slip of a two-word product anyway).
   */
  function slipped(items, entry) {
    let toks = words(entry).filter((w) => !STOP.has(w));
    const cm = (w) => (stem(w) === "creme" ? "cream" : stem(w));
    // a count typed first is how many, as everywhere ("2 cottage cheese")
    if (toks.length > 1 && /^\d+$/.test(toks[0]) && /^[a-z]{3,}$/.test(toks[1])) toks = toks.slice(1);
    // the product typed without its space, one of its words on no item of the list ("porkchops" with "Pork Chps 1 lb"):
    // its words as the product is known
    if (toks.length === 1) {
      const t = toks[0], p = otherMany.find((p) => p.join("") === cm(t) && t.startsWith(p.slice(0, -1).join("")));
      if (p) { const out = []; let k = 0; for (const w of p.slice(0, -1)) { out.push(t.slice(k, k + w.length)); k += w.length; } out.push(t.slice(k)); toks = out; }
    }
    if (toks.length < 2 || toks.some((t) => /^\d/.test(t))) return null;
    const T = toks.map(cm), used = new Map();
    for (const it of items) for (const w of new Set(index(it).name)) used.set(w, (used.get(w) || 0) + 1);
    let text = null;
    const found = [];
    for (const it of items) {
      for (const part of String(it.name).split(/\s-|-\s|\//)) {
        const pw = words(part).filter((w) => !STOP.has(w));
        for (let i = 0; i + T.length <= pw.length; i++) {
          let off = -1, ok = true;
          for (let j = 0; j < T.length && ok; j++) {
            const x = pw[i + j];
            if (cm(x) === T[j]) continue;
            // the word as typed or its singular ("cottage cheeses": "Cottage Chese")
            if (off < 0 && /^[a-z]+$/.test(x) && (near(toks[j], x, false, 1) === 1 || near(T[j], x, false, 1) === 1) && used.get(x) === 1) off = j; else ok = false;
          }
          if (!ok || off < 0) continue;
          const t = toks.slice(); t[off] = pw[i + off];
          if (text === null) text = t.join(" ");
          if (t.join(" ") === text && !found.includes(it)) found.push(it);
        }
      }
    }
    return found.length ? { text, items: found } : null;
  }
  function search(items, entry) {
    const r = look(items, entry);
    // Nothing at all is found, and a word is words of the list run together: they are offered apart ("Did you mean:
    // hand soap"), only when that finds products for certain. Never assumed: the volunteer accepts it.
    // A product known not to be on the list typed without its space ("creamcheese") is that only when the words apart
    // find nothing: an item an administrator added for them ("Cheese - Cream 8 oz", other name "cream cheese") is offered.
    if (!r.starts.length && !r.others.length && !r.fixes.length && !r.closest.length) {
      const text = runApart(items, entry);
      if (text) {
        const s = look(items, text);
        // a product known not to be on the list: only an item that IS it, not one that merely has its two words
        // ("Cream of Broccoli & Cheese Soup" is not cream cheese)
        const got = s.starts.concat(s.others).filter((it) => !r.allOther || isProduct(it, text));
        if (got.length) { r.fixes = [{ text, items: got }]; r.allOther = false; r.unlisted = []; }
      }
      // A product known not to be on the list, typed in full, that an administrator added with a slip in one of its words
      // ("Cottage Chese 24 oz" for cottage cheese): offered as the item spells it, never as a match.
      if (r.allOther && !r.fixes.length) {
        const f = slipped(items, text || entry);
        if (f) { r.fixes = [f]; r.allOther = false; r.unlisted = []; }
      }
    }
    if (!r.fixes.length) return r;
    // A correction that would itself be corrected once it is accepted ("crem of mushroo": "crem of mushroom", and then
    // "cream of mushroom") is offered in one step: every correction on the screen finds products when it is accepted.
    const fixes = [];
    for (const f of r.fixes) {
      const sure = find(items, f.text, true), next = sure.starts.length || sure.others.length ? null : look(items, f.text);
      // and one that, accepted, would not list the products shown under it ("chickennoodle" for a baby food, which the
      // soup's two words do not name) is not offered
      if (next && !next.starts.length && !next.others.length && !next.fixes.length) continue;
      for (const g of next && !next.starts.length && !next.others.length && next.fixes.length ? next.fixes : [f]) if (!fixes.some((x) => x.text === g.text)) fixes.push(g);
    }
    r.fixes = fixes.slice(0, 3);
    return r;
  }
  function look(items, entry) {
    // "extra large" is how the list's "Xlarge" is said. It is read that way when a product is then found for it
    // ("extra large chips" is Snacks Xlarge); otherwise the entry stands as typed ("extra large eggs": the Large eggs).
    const said = String(entry == null ? "" : entry), xl = said.replace(/\bextra[\s-]+large\b/gi, "xlarge");
    if (xl !== said) {
      // The entry as typed comes first: the products that begin with it or have its words ("Extra Large Trash Bags").
      const typed = find(items, entry, true);
      if (typed.starts.length || typed.others.length) return typed;
      const r = find(items, xl, false), back = (t) => t.replace(/\bxlarge\b/gi, "extra large");     // what the screen quotes is what was typed
      if (r.starts.length || r.others.length || r.fixes.some((f) => /\bxlarge\b/i.test(f.text)) || (r.closest.length && !r.ignored.includes("xlarge"))) {
        r.others = r.starts.concat(r.others); r.starts = [];       // found by a reading of the entry: never in the begins-with place
        r.rest = back(r.rest);
        r.fixes = r.fixes.map((f) => ({ text: back(f.text), items: f.items }));
        return r;
      }
    }
    return find(items, entry, false);
  }
  /** certain: only the products found for certain (starts, others); corrections and partial matches are not looked for. */
  function find(items, entry, certain) {
    // a word of the list: of a name or an other name, or a product known not to be on it
    const listed = (w) => otherOne.has(stem(w)) || items.some((it) => { const ix = index(it); return ix.name.some((x) => same(x, w)) || ix.whole.some((p) => p.some((x) => same(x, w))); });
    const soup = impliedSoup(entry, listed);
    if (!soup) return match(items, entry, entry, certain);
    // What was typed names a product of the list as it stands ("chicken and noodles" with an item "Chicken & Noodles 15 oz can"
    // on it): it is that product, not the soup. The same with a slip in the two words put right ("chiken and noodles").
    // A product that only has the two words somewhere in its name ("Ramen Noodles - chicken flavor") is not named by them:
    // the entry names a product when a name begins with it, or when what a found product IS (or an other name of it) is all in it.
    // A name that has the two words side by side, in that order ("Progresso Chicken Noodle 19 oz", "Campbell's Chicken Noodle 10.75 oz can")
    // is the soup itself under its label's words, and is named by them as well.
    // Only when what the item IS says so: what it is ends with the two words ("Homestyle Chicken Noodle Bowl": a bowl, cup,
    // can or soup may follow, and the words a label puts after them: "Campbell's Chicken Noodle Condensed", "Progresso Chicken
    // Noodle Light", "Swanson Chicken Noodle Family Size"), or it is a soup that has them side by side ("Soup - Chicken Noodle").
    // Not a baby food, a kit or a meal that has them after its kind ("Baby Food - Chicken Noodle Dinner", "Dog Food Chicken
    // Noodle", "Hamburger Helper Chicken Noodle"), nor "Chicken & Noodles", a dish of its own. (A brand alone, "Gerber Chicken
    // Noodle", cannot be told from a soup's.)
    const pair = (ix) => {
      const n = ix.name.filter((w) => !STOP.has(w)), side = n.some((x, i) => i + 1 < n.length && same(x, "chicken") && n[i + 1] === "noodle");
      return side && ix.heads.some((h) => {
        if (h.some((w) => /^soups?$/.test(w))) return true;
        const at = h.findIndex((w, i) => i + 1 < h.length && same(w, "chicken") && h[i + 1] === "noodle");
        return at >= 0 && !h.slice(0, at).some((w) => SOUP_NOT.test(w)) && h.slice(at + 2).every((w) => SOUP_AFTER.test(w) || VARIANT.has(w));
      });
    };
    const named = (r, text) => {
      const tw = words(text).filter((w) => !STOP.has(w)), has = (p) => p.every((x) => tw.some((w) => same(x, w)));
      return r.starts.length > 0 || r.others.some((it) => { const ix = index(it); return ix.heads.some(has) || ix.phrases.some(has) || pair(ix); });
    };
    // A product found only after a spelling was put right is offered as a correction ("Did you mean"), never shown as a match.
    // Under it the products stand in the order the corrected words give when they are typed.
    // (the two words still being typed, "chicken noodl", are no slip: the list for the whole words is shown as it is)
    // "soup" typed after the two words, or being typed ("chicken noodle s", "chicken noodle soup"): the soup named by its
    // label's words ("Progresso Chicken Noodle 19 oz") stays listed, as it is for the two words, and the soups of the
    // list are not offered in its place.
    const sw = words(soup.fixed);
    let soupWord = sw.length >= 3 && /^s(o(u(ps?)?)?)?$/.test(sw[sw.length - 1]), fixed = soup.fixed, soupSlip = false;
    let two = soupWord ? soup.fixed.replace(/[^A-Za-z0-9'’]*[A-Za-z]+[^A-Za-z0-9'’]*$/, "") : "";
    if (!soupWord) {
      // The same with a slip in "soup" ("chicken noodle soop": offered as "chicken noodle soup", as a slip in the two words
      // is), and with more words after it ("chicken noodle soup 19 oz"): the label's soup is judged on the other words.
      const ps = soup.fixed.split(/([^A-Za-z0-9'’]+)/), at = [];
      ps.forEach((p, j) => { if (j % 2 === 0 && p) at.push(j); });
      const lw = at.map((j) => loose(ps[j])), nd = lw.findIndex((w, q) => /^noodles?$/.test(w) && lw.slice(0, q).includes("chicken"));
      const w = nd >= 0 && nd + 1 < lw.length ? lw[nd + 1] : "", whole = /^soups?$/.test(w);
      // (one letter off "soup", as the two words already read it: "chicken noodle sop" and "soap" are offered "chicken noodle soup")
      const slipS = !whole && /^s[a-z]{2,}$/.test(w) && Math.min(edits(w, "soup", 1), edits(w, "soups", 1)) === 1;
      if (whole || slipS) {
        const q = ps.slice(), cut = ps.slice();
        q[at[nd + 1]] = whole ? ps[at[nd + 1]] : "soup";
        cut.splice(at[nd + 1] - 1, 2);
        soupWord = true; soupSlip = slipS; fixed = q.join(""); two = cut.join("");
      }
    }
    const label = soupWord ? ((t) => t.starts.concat(t.others))(match(items, two, two, true)).filter((it) => pair(index(it))) : [];
    if (!label.length) fixed = soup.fixed;
    const slip = !loose(fixed).startsWith(loose(entry));
    const withLabel = (r) => { for (const it of label) if (!r.starts.includes(it) && !r.others.includes(it)) r.others.push(it); return r; };
    let r = match(items, entry, entry, true);
    // (a word read as a slip of "soup" that names a product as typed, "Chicken Noodle Soupe 10 oz", is that product's word)
    if (named(r, entry)) return soupSlip ? r : withLabel(r);
    if (label.length && !slip) return withLabel(Object.assign(r, { others: [] }));
    const offer = (r, text) => {
      if (slip && !certain && !r.starts.length && r.others.length) {
        const as = find(items, norm(text), true), order = as.starts.concat(as.others), at = (it) => { const k = order.indexOf(it); return k < 0 ? order.length : k; };
        r.fixes = [{ text: norm(text), items: r.others.map((it, i) => ({ it, k: at(it), i })).sort((x, y) => x.k - y.k || x.i - y.i).map((x) => x.it) }];
        r.others = [];
      }
      return r;
    };
    if (slip) {
      r = match(items, entry, fixed, true);
      if (label.length) return offer(withLabel(named(match(items, fixed, fixed, true), fixed) ? r : Object.assign(r, { others: [] })), fixed);
      if (r.others.length && named(match(items, fixed, fixed, true), fixed)) return offer(r, fixed);
    }
    return offer(match(items, entry, soup.read, certain), soup.read);
  }
  /** entry: what was typed; typed: what it is read as (the soup named by its kind, a slip in those two words put right). */
  function match(items, entry, typed, certain) {
    // "Begins with" is asked of the entry exactly as typed: a reading of it is never a beginning
    const sorted = sortItems(items), q = norm(entry), lq = loose(entry);
    const out = { starts: [], others: [], fixes: [], closest: [], rest: "", ignored: [], unlisted: [], allOther: false, count: "", digits: /^[\d\s./-]+$/.test(q) };
    if (!q) { out.starts = sorted; return out; }
    // every typed word with the words it is read as ("15oz" -> 15, oz); `all` is every word read, each knowing the typed word it came from
    const raws = String(typed).trim().split(/\s+/), all = [];
    raws.forEach((raw, r) => { for (const w of words(raw)) all.push({ w, r }); });
    // A count typed first ("12 cans of tuna", "6 rolls of toilet paper") is how many, not a size: it is left out, unless a
    // unit follows it ("12 oz tuna", "6 pack toilet paper") or it is a word of an "also found by" name ("409 cleaner").
    if (all.length > 1 && /^\d+$/.test(all[0].w) && /^[a-z]{3,}$/.test(all[1].w) && !UNITS.some((u) => u.startsWith(all[1].w)) &&
        !items.some((it) => index(it).phrases.some((p) => p.includes(all[0].w)))) {
      const n = all.shift().w;
      if (!/^\d+\s*%/.test(String(typed).trim())) out.count = n;      // "2% milk": the kind of milk, not how many; left out, and nothing is said
    }
    const kept = all.filter((t) => !STOP.has(t.w)), used = kept.length ? kept : all, toks = used.map((t) => t.w);   // "or" alone is still a word
    const rest = [];
    for (const it of sorted) {
      const n = norm(it.name), ln = loose(it.name);
      if (n.startsWith(q) || (lq && ln.startsWith(lq))) out.starts.push(it);                   // the specification's rule, unchanged
      else rest.push(it);
    }
    if (out.starts.length) out.count = "";               // a name begins with the number typed ("2% Milk Gallon"): the number was used, and nothing is said about it
    if (lq.length < 2 || !toks.length) return out;
    const byKey = (a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2];
    // First the certain matches. Misspellings are looked for only when there are none (a guess never sits beside a match).
    const others = [];
    rest.forEach((it, i) => {
      const ix = index(it), worst = Math.min.apply(null, fitItem(toks, ix, { fuzzy: false }).fits.map((f) => f.c));
      // An other name made only of words the lookup ignores ("equate", "great value") names its item when the entry is exactly that
      const brand = worst < 2 && !kept.length && ix.whole.some((p) => p.length === all.length && p.every((w, j) => same(w, all[j].w)));
      if (worst < 2 && !brand) return;
      // An other name of several words typed in full names the item as surely as its own name does ("canned beans" is
      // Beans - misc, although "can" and "beans" are also words of Green Beans - 15 oz can).
      // So does one typed with its ignored words ("great value cereal", entered by an administrator, is that item: without
      // "great value" it would be any cereal).
      const named = brand || (toks.length > 1 && ix.phrases.some((p) => p.length === toks.length && p.every((w, j) => same(w, toks[j]))))
        || (all.length > 1 && all.length > toks.length && ix.whole.some((p) => p.length === all.length && p.every((w, j) => same(w, all[j].w))));
      // Among rows that tie, one whose own name has the words comes before one found by an other name ("toilet rolls": the roll before the 6 pack).
      others.push({ it, key: [named ? -1 : 3 - worst, apart(it, toks) * 10 + 3 - worst, i] });
    });
    out.others = others.sort(byKey).map((x) => x.it);
    if (out.starts.length || out.others.length || certain) return out;
    const vocab = new Set();
    for (const it of items) for (const w of index(it).name) vocab.add(w);
    const other = known(toks, vocab), keep = other.keep, named = other.named, fixes = new Map(), closest = [];
    out.unlisted = other.names;
    out.allOther = keep.every(Boolean);
    // A word of an item's other name of several words is correctly spelled: "chef" (of "chef boyardee") is never corrected
    // into a word of ANOTHER item ("chex", a cereal). Alone it finds nothing, and the screen says to keep typing.
    const owners = toks.map((t) => items.filter((it) => index(it).phrases.some((p) => p.length > 1 && p.includes(t))));
    // What a product IS comes last ("chicken gravy" is gravy, "peanut butter cookies" are cookies) or before "in" and
    // "with" ("tuna in water" is tuna): when that word is known as another product, nothing of the list is "close".
    // Two things joined by "and" are left alone ("chips and salsa").
    let noun = -1;
    if (!all.some((t) => JOIN.has(t.w))) {
      const prep = all.findIndex((t, a) => a > 0 && PREP.has(t.w));
      used.forEach((t, j) => { if ((prep < 0 || all.indexOf(t) < prep) && !isSize(t.w)) noun = j; });
    }
    const elsewhere = out.allOther || (noun >= 0 && named[noun]);
    rest.forEach((it, i) => {
      const ix = index(it), r = fitItem(toks, ix, { keep, solid: owners.map((o) => o.length > 0 && !o.includes(it)) }), fits = r.fits;
      if (Math.min.apply(null, fits.map((f) => f.c)) === 1) {
        let k = 0;                                     // the entry as typed, with only the misspelled words replaced
        const said = all.map((t) => (kept.length && STOP.has(t.w) ? t.w : fits[k].c === 1 ? fits[k++].w : toks[k++]));
        const text = said.filter((w, j) => w !== said[j - 1]).join(" "), d = fits.reduce((sum, f) => sum + (f.d || 0), 0);
        // a correction to a word of a name comes before one to a brand; a word of the item's own name is never a brand
        // ("apple juce": "juice" is a word of Juice 64 oz, although it was put right through the other name "apple juice")
        const brand = fits.some((f) => f.c === 1 && f.also && !ix.name.includes(f.w)) ? 1 : 0;
        if (!fixes.has(text)) fixes.set(text, { text, d, brand, items: [] });
        const f = fixes.get(text);
        f.brand = Math.min(f.brand, brand);
        f.items.push(it);
      } else if (!elsewhere) {
        // Offered when the entry says what the item IS: all the words of its name's head, or one of its other names.
        // A word known as another product supports nothing ("canned sweet potatoes" is not Potatoes).
        const whole = (j) => fits[j].whole && !named[j];
        const head = ix.heads.find((h) => h.every((x) => fits.some((f, j) => whole(j) && same(f.w, x))));
        if (!r.phrase && !head) return;
        const hit = fits.map((f, j) => f.c >= 2 && !named[j]);
        closest.push({ it, hit, n: hit.filter(Boolean).length, i, head: head ? fits.map((f, j) => whole(j) && head.some((x) => same(f.w, x))) : null });
      }
    });
    // The products under a correction stand in the order the corrected words give when typed ("tomatoe soup" lists
    // what "tomato soup" lists, the 10.75 oz can first): the same heading never shows two orders.
    const asTyped = (f) => {
      const r = find(items, f.text, true), order = r.starts.concat(r.others), at = (it) => { const k = order.indexOf(it); return k < 0 ? order.length : k; };
      return f.items.map((it, i) => ({ it, k: at(it), i })).sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.it);
    };
    out.fixes = Array.from(fixes.values()).sort((a, b) => a.brand - b.brand || a.d - b.d || b.items.length - a.items.length || a.text.localeCompare(b.text)).slice(0, 3)
      .map((f) => ({ text: f.text, items: asTyped(f) }));
    if (!out.fixes.length && closest.length) {
      // An item named by fewer of the words than another item's whole name is not close ("creamy peanut butter" is not Butter).
      const live = closest.filter((x) => !closest.some((y) => y.head && y.head.filter(Boolean).length > x.n && x.hit.every((h, j) => !h || y.head[j])));
      // The rows for the last word that found anything come first: that word is what the product is ("potato chips" are chips).
      let last = toks.length - 1;
      while (last >= 0 && (isSize(toks[last]) || !live.some((x) => x.hit[last]))) last--;
      for (const x of live) x.key = [last >= 0 && x.hit[last] ? 0 : 1, -x.n * 100 + apart(x.it, toks), x.i];
      out.closest = live.sort(byKey).map((x) => x.it);
      const found = toks.map((w, j) => live.some((x) => x.hit[j]));
      out.ignored = toks.filter((w, j) => !found[j]);
      // the entry as typed, without the words left out
      const on = raws.map(() => false), filler = raws.map(() => false);
      used.forEach((t, j) => { if (found[j]) on[t.r] = true; });
      if (kept.length) all.forEach((t) => { if (STOP.has(t.w)) filler[t.r] = true; });
      raws.forEach((raw, r) => { if (!words(raw).length) filler[r] = true; });          // "&"
      const first = on.indexOf(true), end = on.lastIndexOf(true);
      // a filler word stays only between two words that were used ("mac and cheese"; not the "of" of "medium bag of chips")
      out.rest = raws.filter((w, r) => on[r] || (filler[r] && r > first && r < end && on[r - 1] && on[r + 1])).join(" ");
    }
    return out;
  }

  /** Every item the lookup would offer for the entry, as one list (the administrator's Find box). */
  function searchAll(items, typed) {
    const r = search(items, typed), seen = new Set(), out = [];
    for (const it of r.starts.concat(r.others, [].concat.apply([], r.fixes.map((f) => f.items)), r.closest)) if (!seen.has(it)) { seen.add(it); out.push(it); }
    return out;
  }

  // ---- money and quantity -----------------------------------------------------------------------------------------
  /**
   * "1.5", "$1.50", "1,000.00", "2.820" -> cents (more than two decimals are rounded half up, as the starting list was);
   * null when it is not a price. A comma is only a thousands separator: "1,25" is refused, not read as 125.00.
   */
  function parsePrice(text) {
    const t = String(text == null ? "" : text).trim().replace(/^\$\s*/, "");
    if (!/^(\d{1,3}(,\d{3})+|\d+)?(\.\d*)?$/.test(t) || !/\d/.test(t)) return null;
    const parts = t.replace(/,/g, "").split("."), d = parts[0] || "0", c = (parts[1] || "") + "000";
    if (d.length > 8) return null;
    const cents = Number(d) * 100 + Number(c.slice(0, 2)) + (c[2] >= "5" ? 1 : 0);
    return cents <= MAX_CENTS ? cents : null;
  }
  function priceNeedsConfirm(cents) { return cents === 0 || cents > PRICE_ASK_OVER; }

  function formatMoney(cents) {
    const n = Math.round(Number(cents) || 0), neg = n < 0, a = Math.abs(n);
    const dollars = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return (neg ? "-$" : "$") + dollars + "." + String(a % 100).padStart(2, "0");
  }

  /** A whole number from 1 to 9999; null otherwise. */
  function parseQty(text) {
    const t = String(text == null ? "" : text).trim();
    if (!/^\d{1,4}$/.test(t)) return null;
    const n = Number(t);
    return n >= 1 && n <= MAX_QTY ? n : null;
  }

  function needsConfirm(qty) { return qty > CONFIRM_OVER; }

  // ---- the donation ---------------------------------------------------------------------------------------------
  // A line keeps the name and price it was added with, so the total always equals the lines on screen. A line is what
  // it shows: the same product is added to a line only when its name AND price are the line's; anything else is a new
  // line. Lines are addressed by their own key, never by the item's id (an id can come back after a delete, a loaded
  // backup or a reset). A donation under way that was never finished follows a price corrected in the list
  // (followPrices, docs/DECISIONS.md 2026-12-14); a finished one keeps the prices its total was recorded with.

  function findLine(lines, item) { return lines.find((l) => l.name === item.name && l.cents === item.cents) || null; }

  /** Adds to the donation; the line added to (or the new one) moves to the top. */
  function addLine(lines, item, qty) {
    const old = findLine(lines, item);
    const key = old ? old.key : lines.reduce((m, l) => Math.max(m, l.key), 0) + 1;
    return [{ key, id: item.id, name: item.name, cents: item.cents, qty: (old ? old.qty : 0) + qty }].concat(lines.filter((l) => l !== old));
  }
  /** False when the line would pass 9,999. */
  function canAdd(lines, item, qty) { const old = findLine(lines, item); return (old ? old.qty : 0) + qty <= MAX_QTY; }
  function setLineQty(lines, key, qty) { return lines.map((l) => (l.key === key ? Object.assign({}, l, { qty }) : l)); }
  function removeLine(lines, key) { return lines.filter((l) => l.key !== key); }
  /**
   * The lines priced as the list prices them now: a line takes the price (and id) of the product of its name. Lines
   * that then are the same product at the same price become one, as adding would have made them (the first keeps its
   * place and key), unless that passes 9,999. A line whose name is not on the list (deleted or renamed) keeps its price.
   * Returns { lines, prices: [{ name, from, to }] (each change once), gone: [names] }; `lines` is the same array when
   * nothing changes.
   */
  function followPrices(lines, items) {
    const byName = new Map(items.map((it) => [it.name, it]));
    const out = [], prices = [], gone = [];
    let changed = false;
    for (const l of lines) {
      const it = byName.get(l.name);
      if (!it) { if (!gone.includes(l.name)) gone.push(l.name); out.push(l); continue; }
      if (it.cents !== l.cents && !prices.some((p) => p.name === l.name && p.from === l.cents)) prices.push({ name: l.name, from: l.cents, to: it.cents });
      const same = out.find((o) => o.name === it.name && o.cents === it.cents && byName.get(o.name) === it && o.qty + l.qty <= MAX_QTY);
      if (same) { same.qty += l.qty; changed = true; continue; }
      if (it.cents !== l.cents || it.id !== l.id) { out.push(Object.assign({}, l, { id: it.id, cents: it.cents })); changed = true; }
      else out.push(Object.assign({}, l));
    }
    return { lines: changed ? out : lines, prices, gone };
  }
  function lineTotal(l) { return l.cents * l.qty; }
  function donationTotal(lines) { return lines.reduce((s, l) => s + lineTotal(l), 0); }
  function donationCount(lines) { return lines.reduce((s, l) => s + l.qty, 0); }

  const isTime = (v) => typeof v === "string" && v.length <= 40;
  /**
   * A stored donation, checked: { lines, started, changed, finished, listDate, was? } or null.
   * Also reads the first version's shape (a bare list of lines without keys).
   */
  function readDonation(v) {
    const raw = Array.isArray(v) ? { lines: v } : v;
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.lines) || raw.lines.length > 5000) return null;
    const lines = [], keys = new Set();
    for (const l of raw.lines) {
      if (!l || typeof l.name !== "string" || !l.name || !Number.isInteger(l.cents) || l.cents < 0 || l.cents > MAX_CENTS || !Number.isInteger(l.qty) || l.qty < 1 || l.qty > MAX_QTY) return null;
      let key = Number.isInteger(l.key) && l.key > 0 && !keys.has(l.key) ? l.key : 0;
      if (!key) { key = 1; while (keys.has(key) || raw.lines.some((x) => x && x.key === key)) key++; }
      keys.add(key);
      lines.push({ key, id: Number.isInteger(l.id) ? l.id : 0, name: l.name.slice(0, 80), cents: l.cents, qty: l.qty });
    }
    const d = { lines, started: isTime(raw.started) ? raw.started : "", changed: isTime(raw.changed) ? raw.changed : "",
      finished: isTime(raw.finished) && raw.finished ? raw.finished : null, listDate: isTime(raw.listDate) ? raw.listDate : "" };
    // was: the total and time this donation was finished with before it was opened again (it may be in the paper log)
    const w = raw.was;
    const record = (x) => (x && typeof x === "object" && Number.isInteger(x.cents) && x.cents >= 0 && isTime(x.finished) && !isNaN(Date.parse(x.finished)) ? { cents: x.cents, finished: x.finished } : null);
    const was = record(raw.was);
    if (was) {
      d.was = was;
      // before: a donation corrected once and being changed again also keeps the finish before the last one
      const before = d.finished ? null : record(raw.was.before);
      if (before) d.was.before = before;
    }
    // repriced: the prices that followed the price list while it was under way, said on its screen in every window
    // until it is next changed (followPrices)
    if (Array.isArray(raw.repriced)) {
      const r = raw.repriced.filter((x) => x && typeof x.name === "string" && x.name && Number.isInteger(x.from) && x.from >= 0 && x.from <= MAX_CENTS
        && Number.isInteger(x.to) && x.to >= 0 && x.to <= MAX_CENTS && x.from !== x.to).slice(0, 200).map((x) => ({ name: x.name.slice(0, 80), from: x.from, to: x.to }));
      if (r.length) d.repriced = r;
    }
    return d;
  }
  /**
   * What a donation says about the prices that followed the list (followPrices' `prices`), added to what it already
   * said: a price corrected twice is one change from the first price to the last, and one corrected back is not said.
   */
  function addRepriced(said, prices) {
    const out = (said || []).map((x) => Object.assign({}, x));
    for (const p of prices) {
      const e = out.find((x) => x.name === p.name && x.to === p.from);
      if (e) e.to = p.to; else out.push({ name: p.name, from: p.from, to: p.to });
    }
    return out.filter((x) => x.from !== x.to).slice(0, 200);
  }

  // ---- the price list ---------------------------------------------------------------------------------------------
  const clean = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim();

  /** "Jelly,  preserves; Smuckers" -> "Jelly, preserves, Smuckers": the item's other names, brands and spellings. */
  function cleanAlso(text) {
    const seen = new Set(), out = [];
    for (const p of String(text == null ? "" : text).split(/[,;\n]/)) {
      const w = clean(p).slice(0, 40).trim();          // trimmed again: a cut at a space must not leave one behind
      if (w && !seen.has(norm(w))) { seen.add(norm(w)); out.push(w); }
    }
    let s = out.join(", ");
    while (s.length > ALSO_MAX) { out.pop(); s = out.join(", "); }
    return s;
  }

  /** Checks one entry of the list (add or modify). Returns { item } or { errors: {field: message} }. */
  function validateItem(input, items, editingId) {
    const errors = {};
    const name = clean(input.name);
    if (!name) errors.name = "Type a description.";
    else if (name.length > 80) errors.name = "The description is too long. Use 80 characters or fewer.";
    else if (items.some((it) => it.id !== editingId && norm(it.name) === norm(name))) errors.name = "Another item already has this description.";
    const cents = parsePrice(input.price);
    if (cents == null) errors.price = "Type the price as a number, for example 1.25.";
    if (Object.keys(errors).length) return { errors };
    return { item: { name, cents, store: clean(input.store).slice(0, 60), also: cleanAlso(input.also) } };
  }

  /** The id for a new item: never one that was used before on this list. */
  function nextId(items, counter) { return Math.max(Number.isInteger(counter) ? counter : 0, items.reduce((m, it) => Math.max(m, it.id), 0) + 1); }

  function readItems(rawItems, keepIds) {
    if (!Array.isArray(rawItems) || rawItems.length > 5000) return null;
    const ids = new Set(rawItems.map((it) => it && it.id));
    const idsOk = keepIds && ids.size === rawItems.length && rawItems.every((it) => it && Number.isInteger(it.id) && it.id > 0);
    const items = [];
    for (const raw of rawItems) {
      if (!raw || typeof raw !== "object" || typeof raw.name !== "string" || !Number.isInteger(raw.cents) || raw.cents < 0 || raw.cents > MAX_CENTS) return { bad: raw && typeof raw.name === "string" ? raw.name : "" };
      const name = clean(raw.name);
      if (!name || name.length > 80 || items.some((it) => norm(it.name) === norm(name))) return { bad: name };
      const it = { id: idsOk ? raw.id : items.length + 1, name, cents: raw.cents, store: clean(raw.store).slice(0, 60) };
      if (typeof raw.also === "string") it.also = cleanAlso(raw.also);
      items.push(it);
    }
    return { items };
  }

  /**
   * A stored list, checked: { items, changed, stamp, nextId, backup, dirty } or null when it cannot be used
   * (changed: the day of the last change; stamp: its exact time, "" when the list was saved before times were kept).
   * An item saved before the search words existed takes the starting list's words when it is still that item.
   */
  function readList(v, seed) {
    if (!v || typeof v !== "object") return null;
    const r = readItems(v.items, true);
    if (!r || !r.items) return null;
    const bySeed = new Map((seed || []).map((it) => [it.id, it]));
    for (const it of r.items) {
      if (it.also !== undefined) continue;
      const s = bySeed.get(it.id);
      it.also = s && norm(s.name) === norm(it.name) ? s.also || "" : "";
    }
    return { items: r.items, changed: isTime(v.changed) ? v.changed.slice(0, 10) : "", stamp: isTime(v.stamp) ? v.stamp : "", nextId: nextId(r.items, v.nextId),
      backup: isTime(v.backup) ? v.backup : "", dirty: v.dirty === true };
  }

  function makeBackup(items, listDate, counter, stamp) {
    return JSON.stringify({ app: "sfb-donation-inventory", version: 2, savedAt: new Date().toISOString(), listDate: listDate || "", listStamp: stamp || "", nextId: nextId(items, counter),
      items: items.map((it) => ({ id: it.id, name: it.name, cents: it.cents, store: it.store || "", also: it.also || "" })) }, null, 1);
  }

  /** Reads a backup file. Returns { items, noWords, listDate, listStamp, savedAt, nextId } or { error }. Nothing in it is trusted. */
  function parseBackup(text) {
    let data;
    try { data = JSON.parse(text); } catch (e) {
      // a backup copy that was opened and changed by hand, or cut short: it is one of ours, and it cannot be read
      if (String(text).indexOf("sfb-donation-inventory") >= 0) return { error: "That backup copy is damaged and cannot be read. Choose another backup copy." };
      return { error: "That file is not a backup copy from this app. Choose another file." };
    }
    if (!data || data.app !== "sfb-donation-inventory" || !Array.isArray(data.items)) return { error: "That file is not a backup copy from this app. Choose another file." };
    if (data.items.length > 5000) return { error: "That backup copy has too many items to load." };
    const r = readItems(data.items, true);
    if (!r || !r.items) return { error: "That backup copy is damaged" + (r && r.bad ? " at “" + String(r.bad).slice(0, 40) + "”." : ".") + " Choose another backup copy." };
    const noWords = r.items.length > 0 && r.items.every((it) => it.also === undefined);   // made before "Other names" existed
    for (const it of r.items) if (it.also === undefined) it.also = "";
    return { items: r.items, noWords, listDate: typeof data.listDate === "string" ? data.listDate.slice(0, 10) : "", listStamp: isTime(data.listStamp) ? data.listStamp : "",
      savedAt: isTime(data.savedAt) && !isNaN(Date.parse(data.savedAt)) ? data.savedAt : "", nextId: nextId(r.items, data.nextId) };
  }

  /** How list b differs from list a, item by item (by name): how many prices differ, how many items only one of them has. */
  function listDiff(a, b) {
    const A = new Map(a.map((it) => [norm(it.name), it])), B = new Map(b.map((it) => [norm(it.name), it]));
    const d = { price: 0, onlyA: 0, onlyB: 0, other: 0, caps: 0 };
    for (const [k, x] of A) {
      const y = B.get(k);
      if (!y) d.onlyA++;
      else if (x.cents !== y.cents) d.price++;
      else if ((x.store || "") !== (y.store || "") || (x.also || "") !== (y.also || "")) d.other++;
      else if (x.name !== y.name) d.caps++;          // the same description but for its capitals ("Applesauce 24 oz", "Applesauce 24 Oz")
    }
    for (const k of B.keys()) if (!A.has(k)) d.onlyB++;
    return d;
  }
  /**
   * Is the list of time/day "a" older than the one of "b"? true / false, or null when it cannot be told
   * (the exact times are compared when both are known, otherwise the days; the same day without times says nothing).
   */
  function isOlder(aStamp, aDate, bStamp, bDate) {
    if (aStamp && bStamp) return aStamp < bStamp;
    if (!aDate || !bDate || aDate === bDate) return null;
    return aDate < bDate;
  }

  // ---- administrator password: only a salted, repeated SHA-256 of it is kept ----
  const K = new Uint32Array(64);
  (function () {
    let n = 0;
    for (let c = 2; n < 64; c++) {
      let prime = true;
      for (let d = 2; d * d <= c; d++) if (c % d === 0) { prime = false; break; }
      if (prime) K[n++] = (Math.cbrt(c) % 1) * 4294967296;
    }
  })();

  function sha256Bytes(bytes) {
    const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const len = bytes.length, total = ((len + 9 + 63) >> 6) << 6;
    const m = new Uint8Array(total);
    m.set(bytes); m[len] = 0x80;
    const dv = new DataView(m.buffer);
    dv.setUint32(total - 8, Math.floor(len / 536870912)); dv.setUint32(total - 4, (len << 3) >>> 0);
    const w = new Uint32Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < total; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      let [a, b, c, d, e, f, g, hh] = h;
      for (let i = 0; i < 64; i++) {
        const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
    }
    const out = new Uint8Array(32), odv = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) odv.setUint32(i * 4, h[i]);
    return out;
  }

  function utf8(s) {
    const e = unescape(encodeURIComponent(String(s)));
    const b = new Uint8Array(e.length);
    for (let i = 0; i < e.length; i++) b[i] = e.charCodeAt(i);
    return b;
  }
  function hex(bytes) { return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(""); }
  function sha256Hex(s) { return hex(sha256Bytes(utf8(s))); }

  const PW_ROUNDS = 2000, PW_MIN = 4;

  function hashPassword(password, salt, rounds) {
    let d = sha256Bytes(utf8(salt + ":" + password));
    const tail = utf8(salt);
    for (let i = 1; i < (rounds || PW_ROUNDS); i++) {
      const m = new Uint8Array(d.length + tail.length);
      m.set(d); m.set(tail, d.length);
      d = sha256Bytes(m);
    }
    return hex(d);
  }

  /** What is kept of the password: never the password itself. `set` is when it was chosen (a time; a day in records of earlier versions), shown to the administrators. */
  function makeAuth(password, salt, set) { return { salt, rounds: PW_ROUNDS, hash: hashPassword(password, salt, PW_ROUNDS), set: set || "" }; }

  function checkPassword(password, auth) {
    if (!auth || typeof auth.salt !== "string" || typeof auth.hash !== "string") return false;
    const got = hashPassword(password, auth.salt, auth.rounds);
    let diff = got.length ^ auth.hash.length;
    for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ auth.hash.charCodeAt(i % auth.hash.length);
    return diff === 0;
  }

  // ---- the volunteers' sign-in: one username and password shared by everyone who totals donations ----
  /** The username as it is compared: capitals and extra spaces do not matter. The password is compared exactly. */
  function normUser(user) { return String(user == null ? "" : user).trim().replace(/\s+/g, " ").toLowerCase(); }
  /** What is kept of a sign-in: a salted, repeated SHA-256 of the username and the password together, never either of them. */
  function makeSignIn(user, password, salt) { return { salt, rounds: PW_ROUNDS, hash: hashPassword(normUser(user) + "\n" + password, salt, PW_ROUNDS) }; }
  function checkSignIn(user, password, rec) { return checkPassword(normUser(user) + "\n" + String(password == null ? "" : password), rec); }
  /**
   * The food bank's sign-in as the file comes: the owner's username of 2026-12-10 and, since 2026-12-14, a long random
   * password the owner chose (the hash is public and can be tried offline: docs/DECISIONS.md, 2026-12-14). The repository
   * is public, so only this is in it. The administrators can choose another one on the computer (the price list, "Change volunteers' sign-in"): that
   * one is kept by the browser, made the same way, and read with readSignIn.
   */
  const SIGN_IN = { salt: "b64ae0902195d4f9be385b42c177e816", rounds: PW_ROUNDS, hash: "faeeea1501f62d6f6b80f24513edaee8f0d31fd3060517ccd8d148e94564167d" };
  const USER_MIN = 3;
  /** A sign-in chosen on the computer, as the browser kept it ({ salt, rounds, hash, set, base }), or null. */
  function readSignIn(rec, builtIn) {
    if (!rec || typeof rec !== "object" || !builtIn) return null;
    if (typeof rec.salt !== "string" || !/^[0-9a-f]{32}$/.test(rec.salt) || typeof rec.hash !== "string" || !/^[0-9a-f]{64}$/.test(rec.hash) || rec.rounds !== PW_ROUNDS) return null;
    // It replaced the sign-in this file comes with. A new version of the file with another one of its own starts from
    // that one: the way back when both the volunteers' sign-in and the administrator password are forgotten.
    return rec.base === builtIn.hash ? rec : null;
  }
  /** Why a new username cannot be used ("" when it can). The password follows passwordProblem. */
  function usernameProblem(user) {
    const u = normUser(user);
    if (!u) return "Type the new username.";
    if (u.length < USER_MIN) return "Use at least " + USER_MIN + " characters in the username.";
    return "";
  }

  function passwordProblem(pw, again) {
    if (String(pw).length < PW_MIN) return "Use at least " + PW_MIN + " characters.";
    if (isResetText(pw)) return "Those words clear a forgotten password. Choose others.";   // one line: "Save password" does not move
    if (pw !== again) return "The passwords do not match. Type both again.";
    return "";
  }

  /** The end of the file's address that clears a forgotten password, however it was typed: #reset-password, #Reset Password ... */
  function isResetHash(hash) {
    let h = String(hash || "");
    try { h = decodeURIComponent(h); } catch (e) { /* as typed */ }
    return /^#\s*reset[\s_-]*password\s*$/i.test(h);
  }

  /** The same words typed in the password box of the sign-in screen: with or without the #. */
  function isResetText(text) { return /^\s*#?\s*reset[\s_-]*password\s*$/i.test(String(text == null ? "" : text)); }

  return {
    CONFIRM_OVER, MAX_QTY, PRICE_ASK_OVER, norm, loose, sortItems, words, stem, edits, near, search, searchAll,
    parsePrice, priceNeedsConfirm, formatMoney, parseQty, needsConfirm,
    findLine, addLine, canAdd, setLineQty, removeLine, followPrices, addRepriced, lineTotal, donationTotal, donationCount, readDonation,
    cleanAlso, validateItem, nextId, readList, makeBackup, parseBackup, listDiff, isOlder,
    sha256Hex, hashPassword, makeAuth, checkPassword, passwordProblem, isResetHash, isResetText,
    normUser, makeSignIn, checkSignIn, SIGN_IN, readSignIn, usernameProblem,
  };
});
