// Donation Inventory: the rules of the app, with no screen code, so they can be tested on their own.
// Loaded as a plain script in the page (window.SFBCore) and as a module in the tests.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SFBCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const CONFIRM_OVER = 25;      // a quantity above this is confirmed with the user
  const MAX_QTY = 9999;
  const MAX_CENTS = 99999999;

  /** Lower case, single spaces: "  Cereal -  Family " -> "cereal - family". */
  function norm(s) {
    return String(s == null ? "" : s).toLowerCase().replace(/\s+/g, " ").trim();
  }

  /** As norm, with punctuation read as spaces: "Cereal - family -18-24oz" -> "cereal family 18 24oz". */
  function loose(s) {
    return norm(s).replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  }

  function sortItems(items) {
    return items.slice().sort((a, b) =>
      loose(a.name).localeCompare(loose(b.name), "en", { numeric: true }) || a.name.localeCompare(b.name));
  }

  /**
   * Items for what has been typed. `starts`: names beginning with the entry (the list the volunteer chooses from).
   * `words`: from the second letter on, other names in which a later word begins with it ("soap" -> Bar of Soap).
   * Nothing typed: the whole list.
   */
  function search(items, typed) {
    const sorted = sortItems(items);
    const q = norm(typed), lq = loose(typed);
    if (!q) return { starts: sorted, words: [] };
    const starts = [], words = [];
    for (const it of sorted) {
      const n = norm(it.name), ln = loose(it.name);
      if (n.startsWith(q) || (lq && ln.startsWith(lq))) starts.push(it);
      else if (lq.length >= 2 && (" " + ln).includes(" " + lq)) words.push(it);
    }
    return { starts, words };
  }

  /** "1.5", "$1.50", "1,000" -> cents; null when it is not a price. */
  function parsePrice(text) {
    const t = String(text == null ? "" : text).replace(/[$,\s]/g, "");
    if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(t)) return null;
    const [d, c = ""] = t.split(".");
    const cents = Number(d || "0") * 100 + Number((c + "00").slice(0, 2));
    return cents <= MAX_CENTS ? cents : null;
  }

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

  /**
   * Adds to the donation. The line keeps the name and price as they were when added, so a later edit of the
   * list never changes a donation already under way. The same item again adds to its line, which moves to the top.
   */
  function addLine(lines, item, qty) {
    const rest = lines.filter((l) => l.id !== item.id);
    const old = lines.find((l) => l.id === item.id);
    const total = Math.min(MAX_QTY, (old ? old.qty : 0) + qty);
    return [{ id: item.id, name: item.name, cents: old ? old.cents : item.cents, qty: total }].concat(rest);
  }

  function setLineQty(lines, id, qty) { return lines.map((l) => (l.id === id ? Object.assign({}, l, { qty }) : l)); }
  function removeLine(lines, id) { return lines.filter((l) => l.id !== id); }
  function lineTotal(l) { return l.cents * l.qty; }
  function donationTotal(lines) { return lines.reduce((s, l) => s + lineTotal(l), 0); }
  function donationCount(lines) { return lines.reduce((s, l) => s + l.qty, 0); }

  /** Checks one entry of the list (add or modify). Returns { item } or { errors: {field: message} }. */
  function validateItem(input, items, editingId) {
    const clean = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim();
    const errors = {};
    const name = clean(input.name);
    if (!name) errors.name = "Enter the item's description.";
    else if (name.length > 80) errors.name = "Keep the description under 80 characters.";
    else if (items.some((it) => it.id !== editingId && norm(it.name) === norm(name))) errors.name = "This item is already in the list.";
    const cents = parsePrice(input.price);
    if (cents == null) errors.price = "Enter a price such as 1.25";
    if (Object.keys(errors).length) return { errors };
    return { item: { name, type: clean(input.type).slice(0, 40), group: clean(input.group).slice(0, 40), cents, store: clean(input.store).slice(0, 60) } };
  }

  function nextId(items) { return items.reduce((m, it) => Math.max(m, it.id), 0) + 1; }

  function csvCell(v) {
    const s = String(v == null ? "" : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  /** The list as a spreadsheet file (opens in Excel). */
  function toCSV(items) {
    const rows = [["Description", "Type", "Group", "Price", "Store"]];
    for (const it of sortItems(items)) rows.push([it.name, it.type, it.group, (it.cents / 100).toFixed(2), it.store]);
    return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  function makeBackup(items, listDate) {
    return JSON.stringify({ app: "sfb-donation-inventory", version: 1, listDate: listDate || "", items }, null, 1);
  }

  /** Reads a backup file. Returns { items, listDate } or { error }. Nothing in it is trusted. */
  function parseBackup(text) {
    let data;
    try { data = JSON.parse(text); } catch (e) { return { error: "This is not a backup file from this app." }; }
    if (!data || data.app !== "sfb-donation-inventory" || !Array.isArray(data.items)) return { error: "This is not a backup file from this app." };
    if (data.items.length > 5000) return { error: "This backup holds too many items." };
    const items = [];
    for (const raw of data.items) {
      if (!raw || typeof raw !== "object") return { error: "The backup file is damaged." };
      const v = validateItem({ name: raw.name, type: raw.type, group: raw.group, store: raw.store, price: Number.isInteger(raw.cents) && raw.cents >= 0 ? (raw.cents / 100).toFixed(2) : "x" }, items, -1);
      if (v.errors) return { error: "The backup file is damaged (" + String(raw.name || "an item").slice(0, 40) + ")." };
      items.push(Object.assign({ id: items.length + 1 }, v.item));
    }
    return { items, listDate: typeof data.listDate === "string" ? data.listDate.slice(0, 10) : "" };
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

  function makeAuth(password, salt) { return { salt, rounds: PW_ROUNDS, hash: hashPassword(password, salt, PW_ROUNDS) }; }

  function checkPassword(password, auth) {
    if (!auth || typeof auth.salt !== "string" || typeof auth.hash !== "string") return false;
    const got = hashPassword(password, auth.salt, auth.rounds);
    let diff = got.length ^ auth.hash.length;
    for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ auth.hash.charCodeAt(i % auth.hash.length);
    return diff === 0;
  }

  function passwordProblem(pw, again) {
    if (String(pw).length < PW_MIN) return "Use at least " + PW_MIN + " characters.";
    if (pw !== again) return "The two entries do not match.";
    return "";
  }

  return {
    CONFIRM_OVER, MAX_QTY, norm, loose, sortItems, search, parsePrice, formatMoney, parseQty, needsConfirm,
    addLine, setLineQty, removeLine, lineTotal, donationTotal, donationCount, validateItem, nextId,
    toCSV, makeBackup, parseBackup, sha256Hex, hashPassword, makeAuth, checkPassword, passwordProblem,
  };
});
