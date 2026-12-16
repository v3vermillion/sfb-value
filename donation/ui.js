// Donation Inventory: the screens. The rules live in core.js (SFBCore).
(function () {
  "use strict";
  const C = window.SFBCore;
  const $ = (id) => document.getElementById(id);
  const KEY = {
    list: "sfbdi.list.v1", auth: "sfbdi.auth.v1", donation: "sfbdi.donation.v2", donationV1: "sfbdi.donation.v1",
    last: "sfbdi.last.v1", damaged: "sfbdi.list.damaged", before: "sfbdi.list.before", signin: "sfbdi.signin.v1",
  };
  const IDLE_MS = 10 * 60 * 1000;      // the price list locks itself after this long without use
  const VERSION = document.body.getAttribute("data-version") || "";
  $("no-start").remove();              // the page's own "could not start" line: the script is running

  function el(tag, props, kids) {
    const n = document.createElement(tag);
    if (props) for (const k in props) { if (k === "class") n.className = props[k]; else if (k === "text") n.textContent = props[k]; else n.setAttribute(k, props[k]); }
    for (const kid of kids || []) n.appendChild(typeof kid === "string" ? document.createTextNode(kid) : kid);
    return n;
  }

  // ---- messages that stay at the top of the window ----
  const warnings = new Map();
  let jumped = -Infinity;      // when the warning last appeared, went away or changed its height: the page under it moved (slips of the hand)
  function drawWarnings() {
    const w = $("warning"), high = () => (w.hidden ? 0 : w.getBoundingClientRect().height), was = high();
    w.textContent = "";
    for (const t of warnings.values()) w.appendChild(el("span", { text: t }));
    w.hidden = !warnings.size;
    if (high() !== was) jumped = performance.now();
  }
  function warn(id, text) { if (warnings.get(id) !== text) { warnings.set(id, text); drawWarnings(); } }
  function unwarn(id) { if (warnings.delete(id)) drawWarnings(); }

  // ---- storage: this browser on this computer. A value that could not be written is kept in memory, with a warning. ----
  const memory = {}, unsaved = new Set();
  let storageOk = true;
  let seen = null;             // what storage held when this window last read or wrote it (see reread)
  const failed = new Set();    // what could not be saved: a key, or "all" when the browser saves nothing
  /** key: the value that could not be written; none when nothing can be. The warning says which. */
  /**
   * "donation" or "list" when only that part could not be saved, "undo" when only the list kept for the one Undo of a
   * replaced list could not be (the list itself is saved), otherwise "all". Beside another part the Undo copy is the
   * lesser loss: the warning names the other part.
   */
  function failedPart() {
    const kinds = new Set(Array.from(failed, (k) => (k === "all" ? "all" : /donation|last/.test(k) ? "donation" : k === KEY.before ? "undo" : k === KEY.signin ? "signin" : "list")));
    if (kinds.size > 1) { kinds.delete("undo"); kinds.delete("signin"); }
    return kinds.size === 1 ? Array.from(kinds)[0] : "all";
  }
  function storageFailed(key) {
    failed.add(key || "all");
    storageOk = false;
    warnStorage();
  }
  function warnStorage() {
    const part = failedPart();
    warn("storage", part === "donation" ? "This browser could not save the donation. It will be lost when this window is closed. Write down its total, then tell an administrator."
      : part === "list" ? "This browser could not save the last change to the price list or its password. It will be lost when this window is closed. Save a backup copy, then tell an administrator."
      : part === "undo" ? "This browser could not save the previous list. “Undo” works only until this window is closed. The price list itself is saved."
      : part === "signin" ? "This browser could not save the volunteers’ new username and password. The earlier ones apply again when this window is closed."
      : "This browser is not saving anything. The donation and any changes to the price list will be lost when this window is closed. Tell an administrator.");
  }
  /**
   * The value was written (wrote) or removed after all: its part of the warning no longer holds. A value that was
   * written also shows that the browser is saving again, where at the start it saved nothing: from then on the warning
   * names only what could not be written since.
   */
  function storageWorked(key, wrote) {
    const one = failed.delete(key), all = wrote && failed.delete("all");
    if (!one && !all) return;
    if (failed.size) warnStorage(); else { storageOk = true; unwarn("storage"); }
  }
  function rawGet(key) {
    if (!unsaved.has(key)) { try { return localStorage.getItem(key); } catch (e) { storageFailed(); } }
    return key in memory ? memory[key] : null;
  }
  function load(key) {
    const t = rawGet(key);
    if (t == null) return null;
    try { return JSON.parse(t); } catch (e) { return null; }
  }
  let unsavedDon = "";          // the start of the donation this window last could not write (its own, see othersDon)
  let donClock = -1;            // the clock (mirror) of the donation on the disk when this window last read, wrote or removed it
  /**
   * This window's donation could not be saved, and its copy went from the disk (below): another window, which then showed
   * no donation, may have started one and saved it. This window cannot see that one (rawGet reads its memory), so it is
   * never overwritten or removed from here; one with nothing in it may be. started: the donation about to be written ("": none).
   */
  function othersDon(started) {
    if (!unsaved.has(KEY.donation)) return false;
    try {
      // Nothing was written or removed there since this window last read, wrote or removed it: what is there is this
      // window's own, also the finished donation it was starting a new one over (read at the start, or written here).
      if (clockOf(KEY.donation) === donClock) return false;
      const d = C.readDonation(JSON.parse(localStorage.getItem(KEY.donation)));
      return !!(d && d.started !== started && d.started !== unsavedDon && (d.lines.length || d.was || d.finished));
    } catch (e) { return false; }
  }
  function save(key, value) {
    const text = JSON.stringify(value), late = unsaved.has(key);
    try {
      if (key === KEY.donation && othersDon(value.started)) throw new Error("another window's donation");   // kept here, with the warning
      localStorage.setItem(key, text); unsaved.delete(key); delete memory[key]; storageWorked(key, true); mirror(key, text);
      // A list written while the copy kept for its one Undo is in this window only: a copy kept on the disk from an
      // earlier replacement must not stand in for it once this window is closed (an Undo that would put back an older list).
      // Only a list this window could not write before (the copy on the disk then still belongs to the list it replaces);
      // a list written again as it was (a backup copy saved) leaves another window's Undo copy alone.
      if (key === KEY.list && late && unsaved.has(KEY.before)) { try { localStorage.removeItem(KEY.before); mirror(KEY.before, null); } catch (e2) { /* nothing can be removed either */ } }
    }
    catch (e) {
      memory[key] = text; unsaved.add(key); storageFailed(key);
      // The donation could not be written, and the warning says it will be lost: an older copy of it left on the disk
      // must not come back at the next start as the donation in progress, with a total the volunteer did not record.
      // A finished donation stays (it may be the one "Show it again" offers); removing frees room, so it normally works.
      if (key === KEY.donation) {
        unsavedDon = value.started;
        try {
          const old = C.readDonation(JSON.parse(localStorage.getItem(key)));
          // only an older copy of this same donation: one that another window started and saved is not this one's
          if (old && !old.finished && old.started === value.started) { localStorage.removeItem(key); mirror(key, null); }
          // Finished, or finished before and changed: its total is in the log. The donation kept as the last one is the
          // one before it, which a window opened later must not name as the last donation (as in startFresh), also when
          // the copy of this one already went at an earlier change that could not be saved.
          // Never a donation another window finished after this one was started: that one is not the one before.
          if (value.finished || value.was) {
            const l = C.readDonation(JSON.parse(localStorage.getItem(KEY.last)));
            // (finished before this one was started: one started before it but finished after it in another window is not either)
            if (l && (l.finished || l.started) < value.started) { localStorage.removeItem(KEY.last); mirror(KEY.last, null); }
          }
        } catch (err) { /* nothing can be removed either */ }
      }
    }
    if (key === KEY.list) unwarn("damaged");        // a list was written: the message about the unreadable one no longer holds
    remember();
  }
  /** The finished copy on the disk under the donation is this window's last donation, which it could not write as the last one: the only copy of it there. */
  function ownLastCopy() {
    if (!unsaved.has(KEY.donation) || !unsaved.has(KEY.last) || !last || !last.finished) return false;
    try { const d = C.readDonation(JSON.parse(localStorage.getItem(KEY.donation))); return !!(d && d.finished && d.started === last.started && d.finished === last.finished); } catch (e) { return false; }
  }
  function drop(key) {
    // erased here: another window's donation on the disk stays (othersDon), and is the one this window shows from now on (saveDon);
    // so does this window's last donation where it is the only copy of it on the disk
    if (key === KEY.donation && (othersDon("") || ownLastCopy())) { delete memory[key]; unsaved.delete(key); storageWorked(key, false); remember(); return; }
    try { localStorage.removeItem(key); unsaved.delete(key); delete memory[key]; storageWorked(key, false); mirror(key, null); }
    catch (e) { delete memory[key]; unsaved.add(key); storageFailed(key); }
    remember();
  }
  const KEPT = [KEY.list, KEY.auth, KEY.donation, KEY.donationV1, KEY.last, KEY.before, KEY.signin];
  const stored = () => KEPT.map(rawGet).join("\u0001");
  function remember() { if (seen !== null) seen = stored(); }
  try { localStorage.setItem("sfbdi.probe", "1"); localStorage.removeItem("sfbdi.probe"); } catch (e) { storageFailed(); }

  // ---- a second copy that survives a power cut ----
  // The browser writes the storage above to the disk up to a minute late: a power cut or a crash loses what was done
  // in that minute. Every value is therefore also written, at once and with the time of the write, to the browser's
  // database (IndexedDB, "strict": on the disk before it reports done). The same time is kept beside the value in the
  // storage above (CLOCK + key). At start, a value the database has with a later time is brought back (openVault).
  // Where the browser has no database, nothing changes: the app works as it did without the second copy.
  const CLOCK = "sfbdi.at.";
  let vault = null, opening = false;   // the open database; true while it is being opened
  const waiting = new Map();           // written while the database was not open: key -> { t, text }
  function clockOf(key) { try { return Number(localStorage.getItem(CLOCK + key)) || 0; } catch (e) { return 0; } }
  function vaultPut(key, rec) {
    try { vault.transaction("kv", "readwrite", { durability: "strict" }).objectStore("kv").put(rec, key); }
    catch (e) { vault = null; waiting.set(key, rec); }           // the browser closed the database: it is opened again at the next write
  }
  /** text: the value as stored, or null when it was removed. */
  function mirror(key, text) {
    const t = Math.max(Date.now(), clockOf(key) + 1);
    try { localStorage.setItem(CLOCK + key, String(t)); } catch (e) { return; }
    if (key === KEY.donation) donClock = t;
    if (vault) vaultPut(key, { t, text }); else { waiting.set(key, { t, text }); openVault(); }
  }
  function openVault() {
    if (vault || opening || !storageOk) return;
    let req;
    try { req = indexedDB.open("sfbdi", 1); } catch (e) { return; }
    opening = true;
    req.onupgradeneeded = () => { req.result.createObjectStore("kv"); };
    req.onerror = (e) => { opening = false; e.preventDefault(); };
    req.onsuccess = () => {
      const db = req.result, gone = () => { if (vault === db) vault = null; };
      db.onversionchange = () => { db.close(); gone(); };        // the browsing data is being cleared
      db.onclose = gone;
      let tx, keys, recs;
      try { tx = db.transaction("kv", "readonly"); keys = tx.objectStore("kv").getAllKeys(); recs = tx.objectStore("kv").getAll(); } catch (e) { opening = false; return; }
      tx.onabort = () => { opening = false; };
      tx.oncomplete = () => {
        let back = false;
        keys.result.forEach((key, i) => {
          const rec = recs.result[i];
          if (!KEPT.includes(key) || waiting.has(key) || !rec || typeof rec.t !== "number" || !(rec.text === null || typeof rec.text === "string")) return;
          if (rec.t <= clockOf(key)) return;             // the storage above is as new: the usual case
          try {
            if (rec.text === null) localStorage.removeItem(key); else localStorage.setItem(key, rec.text);
            localStorage.setItem(CLOCK + key, String(rec.t));
            back = true;
          } catch (e) { /* cannot be written here: left as it is */ }
        });
        vault = db; opening = false;
        const late = Array.from(waiting);
        waiting.clear();
        for (const [key, rec] of late) vaultPut(key, rec);
        if (back) reread();                              // shown the way a change made in another window is
      };
    };
  }

  // ---- dates ----
  const p2 = (n) => String(n).padStart(2, "0");
  const nowISO = () => new Date().toISOString();
  function today() { const d = new Date(); return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()); }
  /** "2026-11-01" -> "November 1, 2026" */
  function longDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    if (!m) return "";
    return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  }
  /** A saved moment in words: "today at 3:42 PM", "yesterday at 9:05 AM", "December 4, 2026 at 3:42 PM". */
  function when(iso) {
    const d = new Date(iso || "");
    if (isNaN(d.getTime())) return "";
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const days = Math.round((day(new Date()) - day(d)) / 86400000);
    const t = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    if (days === 0) return "today at " + t;
    if (days === 1) return "yesterday at " + t;
    return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }) + " at " + t;
  }
  /** When the password was chosen: a time, or only the day in a record of an earlier version. "" when it was not recorded. words: "today at 3:42 PM". */
  function pwSet(auth, words) {
    const s = auth && typeof auth.set === "string" ? auth.set : "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return longDate(s);
    const d = new Date(s);
    return !s || isNaN(d.getTime()) ? "" : words ? when(s) : d.toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" });
  }
  const num = (n) => n.toLocaleString("en-US");                 // 1,200: a quantity or a count, as it is shown
  const items = (n) => num(n) + (n === 1 ? " item" : " items");

  // ---- state ----
  const original = JSON.parse($("default-list").textContent);
  const startingList = () => ({ items: original.items.map((it) => Object.assign({}, it)), changed: original.listDate, stamp: "", nextId: C.nextId(original.items, 0), backup: "", dirty: false });
  let listStored = false;      // false: nothing is saved on this computer yet, the starting list is shown
  function readListNow() {
    const text = rawGet(KEY.list);
    if (text == null) { listStored = false; unwarn("damaged"); return startingList(); }
    let l = null;
    try { l = C.readList(JSON.parse(text), original.items); } catch (e) { l = null; }
    if (!l) {
      listStored = false;
      if (rawGet(KEY.damaged) == null) { try { localStorage.setItem(KEY.damaged, text); } catch (e) { /* kept where it is */ } }
      warn("damaged", "The price list saved on this computer could not be read. The starting list dated " + longDate(original.listDate) + ", is shown instead. Tell an administrator. A backup copy can be loaded. The unreadable list was kept.");
      return startingList();
    }
    listStored = true;
    unwarn("damaged");
    return l;
  }
  function readDonNow() {
    if (!unsaved.has(KEY.donation)) donClock = clockOf(KEY.donation);   // what is on the disk now, read by this window (othersDon)
    const d = C.readDonation(load(KEY.donation));
    if (d) return d;
    if (rawGet(KEY.donationV1) == null) return null;
    const old = C.readDonation(load(KEY.donationV1));          // a donation left by the first version of the app
    drop(KEY.donationV1);
    if (!old || !old.lines.length) return null;
    old.started = old.changed = nowISO();
    old.listDate = list.changed;
    save(KEY.donation, old);
    return old;
  }
  let list = readListNow();
  let don = readDonNow();                       // the donation under way, or the one just finished; null when there is none
  /**
   * The donation finished before the current one. Two values are never written at once: while the last donation is
   * being made the current one again (or the other way), both hold it for a moment. It is then the current one.
   */
  function readLast() {
    const l = C.readDonation(load(KEY.last));
    return l && don && l.started && l.started === don.started ? null : l;
  }
  let last = readLast();
  if (!last && don && rawGet(KEY.last) != null && C.readDonation(load(KEY.last))) drop(KEY.last);   // the window was closed, or the power went, in that moment
  // The volunteers' sign-in holds for this window (sessionStorage) until it is closed or "Sign out" is clicked. Edge and
  // Chrome bring a window's sessionStorage back when they reopen the tabs of a browser that was closed ("Continue where
  // you left off"): a window brought back that way (a "back_forward" start), or one last seen more than a few minutes
  // ago, asks again. A reload keeps the sign-in.
  // "Sign out" in one window signs out every window of the app: SIGNED_OUT (localStorage) counts the sign-outs, and a
  // window is signed in only under the count it signed in with.
  const SIGNED = "sfbdi.signedIn";      // in sessionStorage: { g: the count it signed in under, t: when it was last seen signed in, v: a salted hash of the volunteers' password it signed in with }
  const SIGNED_OUT = "sfbdi.signedOut";
  const SIGNED_GAP = 3 * 60 * 1000;
  const signOuts = () => { try { return Number(localStorage.getItem(SIGNED_OUT)) || 0; } catch (e) { return 0; } };
  let signedIn = false, signedUnder = 0;
  let signedPw = null;        // a salted hash of the volunteers' password this window signed in with (null for an administrator who came in with the password)
  try {
    const nav = performance.getEntriesByType ? performance.getEntriesByType("navigation")[0] : null;
    const rec = JSON.parse(sessionStorage.getItem(SIGNED) || "null");
    signedIn = !(nav && nav.type === "back_forward") && !!rec && typeof rec.t === "number" && Math.abs(Date.now() - rec.t) < SIGNED_GAP && rec.g === signOuts();
    signedUnder = signedIn ? rec.g : 0;
    signedPw = signedIn && rec.v && typeof rec.v.salt === "string" && typeof rec.v.hash === "string" ? { salt: rec.v.salt, rounds: rec.v.rounds, hash: rec.v.hash } : null;
    if (!signedIn) sessionStorage.removeItem(SIGNED);
  } catch (e) { signedIn = false; }      // not kept, or unreadable: sign in again
  function seenSignedIn() { if (signedIn) { try { sessionStorage.setItem(SIGNED, JSON.stringify({ g: signedUnder, t: Date.now(), v: signedPw || undefined })); } catch (e) { /* this window stays signed in until it is closed */ } } }
  seenSignedIn();
  setInterval(seenSignedIn, 30000);
  window.addEventListener("pagehide", seenSignedIn);
  // The browser's Back arrow can bring the window back as it was left (the back/forward cache), without starting it
  // again: it then starts again, signed out, like a window brought back the other way. A donation in progress is kept.
  window.addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
    signedIn = false;                  // not written back as the window goes ("pagehide")
    try { sessionStorage.removeItem(SIGNED); } catch (err) { /* it is refused anyway: a back_forward start */ }
    location.reload();
  });
  let unlocked = false;        // the administrator area; never kept past this window
  let adminDoor = false;       // the administrator password screen was opened from the sign-in screen (not signed in)
  let picked = null;           // the item chosen, waiting for its quantity
  let shown = [];              // the items listed under the search box, in order
  let active = -1;             // the one Enter would choose; -1: none
  let onlyFix = "";            // the single spelling correction on offer, which Enter writes into the box
  let noAuto = false;          // a correction was just accepted: nothing is marked until the volunteer points or types
  let undo = null;             // { lines }: the donation as it was before the last change
  let viewLast = false;        // the Finish screen shows the donation before the current one
  let shownAgain = false;      // the Finish screen shows a donation finished earlier ("Show it again"), not one finished just now
  let finishNote = "";         // said on the Finish screen: another window finished the donation while a product was chosen here
  let homeNote = "";
  let moved = "";              // said on the donation screen until the volunteer acts: another window started a new donation
  const CHANGED = "This donation was changed in another window. Its total is no longer on this screen.";
  const STARTED = "A new donation was started in another window.";
  let current = "home";

  // Under way: it has products, or it was finished, opened again and emptied (its first total may be in the log).
  const inProgress = () => !!(don && !don.finished && (don.lines.length || don.was));
  /** "It was finished today at 3:42 PM with a total of $12.00." for a donation that was finished, whether or not it was changed since; "" otherwise. */
  function finishedAs(d) {
    const f = d && (d.finished ? { cents: C.donationTotal(d.lines), finished: d.finished } : d.was);
    return f ? "It was finished " + when(f.finished) + " with a total of " + C.formatMoney(f.cents) + "." : "";
  }
  const LOG = " If that total is in the donation log, correct the log.";
  const lastDone = () => (don && don.finished ? don : last);
  let reopened = "";           // the last donation made the current one again ("Show it again") while it could not be written: its copy as the last one is still on the disk
  function saveDon() {
    // (also this window's last donation kept on the disk as its only copy (drop): the window shows that copy from now on,
    // so that the next "Start Donation" writes it as the last one, not a new donation over it)
    const theirs = !don && (othersDon("") || ownLastCopy());
    if (don) save(KEY.donation, don); else drop(KEY.donation);
    // The donation reopened from the last one is written now, or removed (erased, ended): its copy as the last one goes
    // too, unless it is the last donation again.
    if (reopened && (!unsaved.has(KEY.donation) || !don || don.started !== reopened)) {   // written, removed, or erased for a new one
      const l = C.readDonation(load(KEY.last));
      if (l && l.started === reopened && !(last && last.started === reopened)) drop(KEY.last);
      reopened = "";
    }
    if (theirs) { don = readDonNow(); last = readLast(); remember(); }
  }
  /** An edit of the list (add, change, delete). The one-step "Undo" of a replaced list ends here. */
  function saveList() { list.changed = today(); list.stamp = nowISO(); list.dirty = true; save(KEY.list, list); listStored = true; drop(KEY.before); }
  /** The whole list is about to be replaced (a backup copy loaded, the starting list put back): what it was is kept for one Undo. */
  function keepBefore(how) {
    let old = null;                    // the copy kept on the disk from an earlier replacement, read before the new one is written
    try { old = localStorage.getItem(KEY.before); } catch (e) { old = null; }
    save(KEY.before, { items: list.items, changed: list.changed, stamp: list.stamp, nextId: list.nextId, backup: list.backup, dirty: list.dirty, how, at: nowISO() });
    // Not written (it stays in this window for the one Undo): a copy kept from an earlier replacement must not stand in
    // for it once this window is closed, as an Undo that would put back an older list. It is taken off the disk now,
    // which also makes room for the new list, and put back if the new list cannot be written either (keptBack).
    const wrote = !unsaved.has(KEY.before);
    if (!wrote && old != null) { try { localStorage.removeItem(KEY.before); mirror(KEY.before, null); } catch (e) { /* nothing can be removed either */ } }
    return { old, wrote };
  }
  /** After the new list was saved: not written either, the list on the disk is still the one the earlier copy belongs to, and that copy is its one Undo again. */
  function keptBack(k) {
    if (!k || !unsaved.has(KEY.list)) return;
    if (k.wrote) {
      // the new copy was written but the new list was not: it stays in this window for the one Undo, and the list on the
      // disk gets its own earlier copy back (or none), never a copy of itself
      let mine = null;
      try { mine = localStorage.getItem(KEY.before); } catch (e) { mine = null; }
      if (mine != null) { memory[KEY.before] = mine; unsaved.add(KEY.before); storageFailed(KEY.before); }
    }
    try {
      if (k.old != null) { localStorage.setItem(KEY.before, k.old); mirror(KEY.before, k.old); }
      else if (k.wrote) { localStorage.removeItem(KEY.before); mirror(KEY.before, null); }
    } catch (e) { try { if (k.wrote) { localStorage.removeItem(KEY.before); mirror(KEY.before, null); } } catch (e2) { /* nothing can be removed either */ } }
    remember();
  }
  const readBefore = () => C.readList(load(KEY.before), original.items);

  // ---- passwords: the eye at the end of each password box shows what was typed, and hides it again ----
  // As on most sign-in pages. A password on show is hidden again whenever a form is sent, the screen changes or a box
  // closes, so the next person never finds one on the screen. Edge's own eye is not drawn (style.css): one eye per box.
  // Shown, a password is never checked for spelling (a browser may send the words it checks to its spelling service).
  // The icon is drawn in page.html (a template): the file names no web address, not even SVG's own (e2e.mjs checks).
  const eyeIcon = () => $("eye-icon").content.firstElementChild.cloneNode(true);
  const eyes = [];
  /** Shows or hides the password in the eye's box; the text cursor and a selection stay where they were. */
  function showPassword(eye, on) {
    const box = $(eye.getAttribute("aria-controls"));
    eye.setAttribute("aria-pressed", on ? "true" : "false");
    eye.title = on ? "Hide password" : "Show password";               // what a click does now, for a pointer resting on the eye
    if ((box.type === "text") === on) return;
    const a = box.selectionStart, b = box.selectionEnd, dir = box.selectionDirection;
    box.type = on ? "text" : "password";
    try { if (a !== null) box.setSelectionRange(a, b, dir || "none"); } catch (e) { /* the browser keeps its own */ }
  }
  function hidePasswords() { for (const eye of eyes) showPassword(eye, false); }
  for (const box of document.querySelectorAll('input[type="password"]')) {
    box.spellcheck = false;
    box.setAttribute("autocapitalize", "off"); box.setAttribute("autocorrect", "off");
    const wrap = el("span", { class: "pw-box" });
    box.replaceWith(wrap);
    const eye = el("button", { type: "button", class: "pw-eye", "aria-controls": box.id, "aria-label": "Show password", "aria-pressed": "false", title: "Show password" }, [eyeIcon()]);
    wrap.append(box, eye);
    eyes.push(eye);
    eye.addEventListener("mousedown", (e) => e.preventDefault());       // a click leaves the keyboard in the box
    eye.addEventListener("click", () => {
      showPassword(eye, box.type === "password");
      if (document.activeElement !== eye) box.focus();                 // clicked: typing goes on in the box (Space or Enter on the eye keeps it there)
    });
  }
  document.addEventListener("submit", hidePasswords, true);           // before the form's own handler reads the box
  for (const d of document.querySelectorAll("dialog")) d.addEventListener("close", hidePasswords);

  // ---- screens ----
  const screens = ["signin", "home", "donation", "finish", "login", "admin", "guide", "help"];
  function show(name) {
    // Every screen is behind the volunteers' sign-in, whatever asked for it. The one exception: the administrator password
    // screen, reached from the sign-in screen's "Administrators: forgot the username or password?" while an administrator
    // password is set (never the screen that chooses one).
    if (!signedIn && !(name === "login" && adminDoor && load(KEY.auth))) {
      if (current === "signin") return;  // already there: what is being typed stays
      name = "signin";
    }
    if (name !== "login") adminDoor = false;
    current = name;
    document.body.setAttribute("data-screen", name);     // the sign-in screen is laid out in the whole window (style.css)
    hidePasswords();
    for (const s of screens) $("s-" + s).hidden = s !== name;
    $("home-btn").hidden = name === "home" || name === "signin";
    if (name !== "admin" && name !== "guide") unlocked = false;
    if (name !== "home") homeNote = "";
    if (name !== "donation") moved = "";
    if (name !== "finish") finishNote = "";
    window.scrollTo(0, 0);
    if (name === "home" || name === "donation") followPrices();
    if (name === "home") renderHome();
    if (name === "donation") { renderLines(); renderOpened(); backToSearch(false); }
    if (name === "finish") { renderFinish(); $("finish-title").focus(); }    // never a button: a stray Enter or Space must do nothing here
    if (name === "signin") renderSignin();
    if (name === "login") renderLogin();
    if (name === "admin") { renderAdmin(); $("admin-q").focus(); }
    if (name === "guide") { facts($("guide-computer")); $("guide-back").focus(); }
    if (name === "help") { facts($("help-computer")); $("help-back").focus(); }
  }

  // ---- questions ("No, ..." / "Yes, ...") ----
  let askDone = null;
  /**
   * opts: { title, text, yes, no, danger, focus: "yes" } -> Promise of true (yes), false (no) or null (Esc: not answered).
   * Enter answers the button in focus: "No" unless focus says otherwise. Esc changes nothing: every caller reads null as
   * "No", except "Save a backup copy first?", which then stays on the price list.
   */
  function ask(opts) {
    answer(false);
    $("ask-title").textContent = opts.title;
    $("ask-text").textContent = opts.text || "";
    $("ask-yes").textContent = opts.yes;
    $("ask-no").textContent = opts.no;
    $("ask-yes").className = (opts.danger ? "danger" : "primary") + " big";
    return new Promise((resolve) => {
      askDone = resolve;
      $("ask").showModal();
      $("ask").scrollTop = 0;            // at its heading, never where an earlier question was rolled to (a zoomed page)
      $(opts.focus === "yes" ? "ask-yes" : "ask-no").focus({ preventScroll: window.innerHeight <= 180 });   // there (style.css) the question is read first
    });
  }
  function answer(v) { const f = askDone; askDone = null; if ($("ask").open) $("ask").close(); if (f) f(v); }
  $("ask-yes").addEventListener("click", () => answer(true));
  $("ask-no").addEventListener("click", () => answer(false));
  $("ask").addEventListener("close", () => { if (!$("ask").open) answer(null); });    // Esc; not the close of an earlier question that arrives late
  function closeDialogs() { answer(false); for (const d of document.querySelectorAll("dialog[open]")) d.close(); }

  // ---- slips of the hand ----
  // A second mouse click in the same place lands on whatever the first one put under the pointer: it is never an order.
  // "Second" is what the browser counts as a double-click, and also any click within 0.8 s and 15 px of the last click
  // that was acted on (a double-click with an unsteady hand arrives as two single clicks). Only the same + or − may be
  // pressed again and again. A button pressed with the keyboard is not a click here (its detail is 0).
  let lastClick = null;
  document.addEventListener("click", (e) => {
    if (!e.target.closest) return;
    if (e.detail > 0) {
      const b = e.target.closest("button,label"), was = lastClick;
      const step = b && b.matches('[data-act="plus"],[data-act="minus"]') ? b.getAttribute("data-act") + b.getAttribute("data-key") : "";
      const near = was && e.timeStamp - was.t < 800 && Math.abs(e.clientX - was.x) <= 15 && Math.abs(e.clientY - was.y) <= 15;
      // The warning at the top appeared or went away after the last click and moved the page under the pointer: a click
      // in that same place within 1.5 s is a second click too (another line's − may now be there).
      const moved = b && was && jumped > was.t && e.timeStamp - was.t < 1500 && Math.abs(e.clientX - was.x) <= 15 && Math.abs(e.clientY - was.y) <= 15;
      const box = e.target.closest("input,textarea,select");
      // A box that the first click, on a button, put under the pointer: its press was not taken (mousedown below), and
      // it is not a new click either, so a third press is not taken as well.
      if (!b && box && (e.detail >= 2 || near) && was && was.order && was.box !== box) { /* nothing */ }
      else if (b && (e.detail >= 2 || near || moved) && !(step && was && was.step === step)) {
        e.preventDefault(); e.stopPropagation();
        // the row or the line's button came up under the pointer: Enter must not choose it or press it
        if (current === "donation" && (b.classList.contains("result") || b.closest("#lines"))) focusBox();
      }
      else lastClick = { t: e.timeStamp, x: e.clientX, y: e.clientY, step, order: Boolean(b), box };
    }
    // a click beside the controls takes the cursor out of the box: the keys the screen asks for would go nowhere
    if (current === "donation" && !document.querySelector("dialog[open]") && !e.target.closest("input,button,label")) focusBox();
  }, true);
  // The press itself (mousedown) of such a second click would still take the keyboard: to the button that came up under
  // the pointer (Enter would then press it), or to nothing at all where a box has just opened or a question has just
  // closed (what is typed next would be lost), and it would select the word under it. In a text box it is left alone:
  // there a double-click selects a word. Not so in a box that the first click, on a button, has only just put under the
  // pointer ("Change password" on a zoomed page): the keyboard stays in the box the button gave it to.
  document.addEventListener("mousedown", (e) => {
    if (e.button !== 0 || !e.target.closest) return;
    const was = lastClick, box = e.target.closest("input,textarea,select");
    const same = was && Math.abs(e.clientX - was.x) <= 15 && Math.abs(e.clientY - was.y) <= 15;
    const second = e.detail >= 2 || (same && e.timeStamp - was.t < 800) || (same && !box && jumped > was.t && e.timeStamp - was.t < 1500);
    if (second && !(box && was && (was.box === box || !was.order))) e.preventDefault();
  }, true);
  // A key held down repeats; a repeated Enter is never an order either.
  document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.repeat) { e.preventDefault(); e.stopPropagation(); } }, true);
  // Typing with the pointer parked somewhere else goes to the box that is waiting for it.
  document.addEventListener("keydown", (e) => {
    if (current !== "donation" || document.querySelector("dialog[open]") || e.ctrlKey || e.altKey || e.metaKey) return;
    const t = e.target, tag = t && t.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.key === "Backspace" || (e.key.length === 1 && !(e.key === " " && tag === "BUTTON"))) focusBox();
  });

  // ---- volunteers: sign in ----
  // One username and password shared by everyone who totals donations (the specification: "All donation people will
  // share one login/password"); only a salted hash of them is in the file (core.js, SIGN_IN). Signing in lasts for this
  // window until it is closed or "Sign out" is clicked (which signs out every window); a window the browser brings back,
  // one reached with the Back arrow, or one long unseen asks again (sessionStorage, below). The price list still
  // needs the administrator password as well. The administrators can choose another username and password on this
  // computer (the price list, "Change volunteers' sign-in"); the browser keeps only its hash, like the file's own.
  /** The sign-in that applies: the one chosen on this computer, else the one this file comes with. */
  function signInRecord() { return C.readSignIn(load(KEY.signin), C.SIGN_IN) || C.SIGN_IN; }
  function chosenSignIn() { return C.readSignIn(load(KEY.signin), C.SIGN_IN); }
  /** The boxes a refused sign-in is about are framed in red (style.css) and said to be invalid, until either is changed. */
  function signinWrong(user, pw) {
    for (const [id, on] of [["si-user", user], ["si-pw", pw]]) { if (on) $(id).setAttribute("aria-invalid", "true"); else $(id).removeAttribute("aria-invalid"); }
  }
  function renderSignin() {
    $("si-user").value = ""; $("si-pw").value = ""; $("signin-error").textContent = ""; signinWrong(false, false);
    $("signin-admin-row").hidden = !load(KEY.auth);      // the way in for an administrator who forgot them: only with a password to type
    $("signin-version").textContent = VERSION ? "Version " + VERSION : "";
    $("si-user").focus();
  }
  $("signin-admin").addEventListener("click", () => {
    if (signedIn || !load(KEY.auth)) { renderSignin(); return; }
    adminDoor = true;
    show("login");
  });
  $("signin-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (signedIn) return;
    const user = $("si-user").value, pw = $("si-pw").value;
    // the reason and the box the keyboard goes to are both in view on a zoomed page
    if (!user.trim() || !pw) {
      $("signin-error").textContent = "Type the username and the password.";
      signinWrong(!user.trim(), !pw);
      seeRefusal($(user.trim() ? "si-pw" : "si-user"), $("signin-error"));
      return;
    }
    if (!C.checkSignIn(user, pw, signInRecord())) {
      $("signin-error").textContent = "The username or password is incorrect. Try again.";
      signinWrong(true, true);                                   // either may be the wrong one
      $("si-pw").value = ""; seeRefusal($("si-pw"), $("signin-error"));
      return;
    }
    signIn(pw);
    $("si-user").value = ""; $("si-pw").value = ""; $("signin-error").textContent = ""; signinWrong(false, false);
    reread();
    show("home");
    resetAsked();                      // #reset-password at the end of the address waited for the sign-in
  });
  function signIn(pw) { signedIn = true; signedUnder = signOuts(); signedPw = pw ? pwRecord(pw) : null; seenSignedIn(); }
  /** A salted hash of the volunteers' password, kept with the window's sign-in: neither the username nor the password is kept. */
  function pwRecord(pw) { const a = C.makeAuth(pw, newSalt(), ""); return { salt: a.salt, rounds: a.rounds, hash: a.hash }; }
  /** The volunteers' password, typed as an administrator password: refused, or the volunteers' sign-in would open the
   *  price list too. Known in a window signed in with it, or where it was chosen. */
  function volunteersPassword(pw) { return !!signedPw && C.checkPassword(pw, signedPw); }
  const VOLUNTEERS_PW = "Choose a password the volunteers do not use.";    // one line: "Save password" does not move
  /** Back to the sign-in screen: what was open closes (a price list locks), a donation in progress is kept. */
  function signOutHere() {
    closeDialogs();
    signedIn = false; signedPw = null;
    try { sessionStorage.removeItem(SIGNED); } catch (err) { /* nothing was kept */ }
    show("signin");
  }
  /** "Sign out" clicked in another window signs this one out too. */
  function signedOutElsewhere() { if (signedIn && signOuts() !== signedUnder) signOutHere(); }
  window.addEventListener("storage", (e) => { if (e.key === SIGNED_OUT || e.key === null) signedOutElsewhere(); });
  window.addEventListener("focus", signedOutElsewhere);

  // ---- Caps Lock ----
  // The volunteers' password is told apart by its capitals, and a shared keyboard is often left with Caps Lock on: the
  // sign-in screen says so beside the Password box's name while the keyboard is in that box (also beside a reason:
  // Caps Lock is the likeliest cause of a refused sign-in). A browser tells whether Caps Lock is on only with a key or
  // a mouse button, so what the last of them said is kept: a box the keyboard is then moved to (Tab, a click, a
  // refused sign-in) says it at once. The Caps Lock key's own press tells the earlier state in some browsers
  // (Firefox); its release tells the new one in all of them, so both are heard.
  let capsOn = false;
  function drawCaps() {
    const say = capsOn && current === "signin" && document.activeElement === $("si-pw") ? "Caps Lock is on" : "";
    if ($("signin-caps").textContent !== say) $("signin-caps").textContent = say;
  }
  for (const type of ["keydown", "keyup", "mousedown", "mouseup"]) {
    document.addEventListener(type, (e) => {
      if (typeof e.getModifierState !== "function") return;
      capsOn = e.getModifierState("CapsLock");
      drawCaps();
    }, true);
  }
  $("si-pw").addEventListener("focus", drawCaps);
  $("si-pw").addEventListener("blur", () => { $("signin-caps").textContent = ""; });
  $("signout-btn").addEventListener("click", () => {
    try { localStorage.setItem(SIGNED_OUT, String(signOuts() + 1)); } catch (err) { /* other windows stay signed in */ }
    signOutHere();
  });

  // ---- home ----
  function renderHome() {
    const auth = load(KEY.auth), note = $("setup-notice");
    note.hidden = !!auth;
    if (!auth) {
      note.textContent = listStored
        ? "No administrator password is set on this computer. An administrator needs to open the price list and choose one."
        : "Setup is not finished on this computer. No administrator password for the price list is set, and the price list is the starting list dated " + longDate(original.listDate) + ", with no later changes. Tell an administrator before totaling donations. Until setup is finished, totals use the starting list’s prices.";
    }
    $("home-note").hidden = !homeNote;
    $("home-note").textContent = homeNote;
    const going = inProgress();
    $("resume-btn").hidden = !going;
    $("start-btn").className = going ? "secondary big" : "primary huge";
    if (going) $("resume-info").textContent = items(C.donationCount(don.lines)) + ", " + C.formatMoney(C.donationTotal(don.lines)) + (don.changed ? ", last changed " + when(don.changed) : "")
      + (don.was ? ". " + finishedAs(don).replace(/\.$/, "") + " and changed afterward." : "");
    const d = lastDone();
    $("home-last").hidden = !(d && d.lines.length);
    if (d && d.lines.length) $("home-last-text").textContent = "Last donation: " + C.formatMoney(C.donationTotal(d.lines)) + (d.finished ? ", finished " + when(d.finished) : "") + ".";
    $("home-list-info").textContent = "Price list: " + items(list.items.length) + " · last changed " + longDate(list.changed);
    $("home-version").textContent = VERSION ? "Version " + VERSION : "";
  }
  function startFresh() {
    const erased = inProgress() ? don.started : "";      // the donation the question said will be erased (also one shown again and changed: it has "was"; never an empty one, which no question named)
    const moved = don && don.finished && don.lines.length ? don.started : "";      // the finished donation that becomes the last one
    if (don && don.finished && don.lines.length) {
      last = don; save(KEY.last, last);
      // Not written (it stays in this window, with the warning): the donation kept on the disk as the last one is the one
      // before it, which a window opened later must not name as the last donation and offer to change.
      // (The same donation in an earlier state, a reopened one that was changed, stays: as after "Show it again".)
      if (unsaved.has(KEY.last)) {
        try { const s = C.readDonation(JSON.parse(localStorage.getItem(KEY.last))); if (s && s.started !== last.started) { localStorage.removeItem(KEY.last); mirror(KEY.last, null); } } catch (e) { /* nothing can be removed either */ }
        remember();
      }
    }
    const t = nowISO();
    don = { lines: [], started: t, changed: t, finished: null, listDate: list.changed };
    saveDon();
    // The new one could not be written in its place: the erased one's copy on the disk goes all the same (removing needs
    // no room), also a finished copy of it that was shown again and changed. Only after the write, so that another
    // window sees the new donation, not an erased one, whenever the write works. So does the finished one's copy once it
    // is written as the last one: left there, a window opened later would name it as the last donation, not a newer one.
    const gone = erased || (moved && !unsaved.has(KEY.last) ? moved : "");
    if (gone && unsaved.has(KEY.donation)) {
      try { const s = C.readDonation(JSON.parse(localStorage.getItem(KEY.donation))); if (s && s.started === gone) { localStorage.removeItem(KEY.donation); mirror(KEY.donation, null); } } catch (e) { /* nothing can be removed either */ }
      remember();
    }
    undo = null; viewLast = false; shownAgain = false;
    say("");
    show("donation");
  }
  $("start-btn").addEventListener("click", async () => {
    reread();
    const asked = inProgress() ? don.started + " " + C.donationTotal(don.lines) + " " + C.donationCount(don.lines) : "";
    if (inProgress() && !(await ask({
      title: "Start a new donation?",
      text: "The donation in progress (" + items(C.donationCount(don.lines)) + ", " + C.formatMoney(C.donationTotal(don.lines)) + ") will be erased."
        + (don.was ? "\n" + finishedAs(don).replace(/\.$/, "") + " and changed afterward." + LOG : ""),
      yes: "Yes, start a new one", no: "No, keep it", danger: true }))) return;
    if (current !== "home") return;
    // changed in another window while the question was open: the question named another count and total
    if (asked && asked !== (inProgress() ? don.started + " " + C.donationTotal(don.lines) + " " + C.donationCount(don.lines) : "")) {
      homeNote = inProgress() ? "The donation in progress was changed in another window. Nothing was erased." : "The donation in progress was finished or erased in another window. No new donation was started.";
      renderHome();
      return;
    }
    startFresh();
  });
  $("resume-btn").addEventListener("click", () => { reread(); if (inProgress()) show("donation"); else renderHome(); });
  function showLast() {
    reread();
    if (don && don.finished && current !== "donation") { viewLast = false; shownAgain = true; show("finish"); return; }
    if (!last) { if (current === "home") renderHome(); return; }
    // A donation is under way: the last one is only shown, and its screen says that it can no longer be changed here.
    // A donation that was started and left empty is not one, on the Home screen or on its own: it is closed.
    if (inProgress()) { viewLast = true; shownAgain = true; show("finish"); return; }
    don = last; last = null;                                   // nothing is under way: the last one is the current one again
    saveDon(); if (!unsaved.has(KEY.donation)) drop(KEY.last); else reopened = don.started; // in this order, and only once it is written: at no moment is it in neither place (another window, a power cut, a browser that cannot save)
    undo = null; say("");                                      // an Undo left from the donation that was on screen is not this one's
    viewLast = false; shownAgain = true;
    show("finish");
  }
  $("home-last-show").addEventListener("click", showLast);
  $("don-last-show").addEventListener("click", async () => { if (await pendingOk("Leave")) showLast(); else $("qty").focus(); });
  $("home-btn").addEventListener("click", async () => {
    if (!signedIn) { show("signin"); return; }          // from the administrator password screen reached from the sign-in
    if (current === "admin" || current === "guide") { leaveAdmin(); return; }
    if (current === "donation" && !(await pendingOk("Leave"))) { $("qty").focus(); return; }
    if (don && !don.finished && !don.lines.length && !don.was) { don = null; saveDon(); }   // a donation with nothing in it is not kept
    show("home");
  });
  $("help-btn").addEventListener("click", () => show("help"));
  $("help-back").addEventListener("click", () => show("home"));
  $("help-back2").addEventListener("click", () => show("home"));

  // ---- donation: find the product ----
  function resultRow(it, i) {
    return el("button", { type: "button", class: "result", role: "option", id: "r-" + i, tabindex: "-1", "aria-selected": "false", "data-i": String(i) },
      [el("span", { text: it.name }), el("span", { class: "price", text: C.formatMoney(it.cents) })]);
  }
  function markActive() {
    const box = $("results");
    for (const b of box.querySelectorAll(".result")) {
      const on = Number(b.getAttribute("data-i")) === active;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    }
    if (active >= 0) $("q").setAttribute("aria-activedescendant", "r-" + active); else $("q").removeAttribute("aria-activedescendant");
  }
  let heldAt = 0;                    // where the page is kept while a name is typed (hold); 0: at its top
  let shortened = false;             // the list was cut at the window's edge for the arrow keys (moveActive)
  /** What lies under the list: the bottom of its column, and of the page under the donation screen. */
  function underList() {
    const sec = $("s-donation"), col = getComputedStyle($("results").closest(".col"));
    const under = parseFloat(col.paddingBottom) + parseFloat(col.borderBottomWidth) + parseFloat(getComputedStyle(sec).marginBottom) + parseFloat(getComputedStyle(sec.parentNode).paddingBottom);
    return under > 0 ? Math.ceil(under) : 14;
  }
  /**
   * The list, with what lies under it, ends at the bottom of the window: the page itself does not have to scroll to
   * read it, and the list alone never makes the page longer than the window (a scrollbar of the page would come and
   * go with every name typed). A window too short for 220 px of list (a zoomed page) lets the list go on under its
   * edge: there the wheel, at the list's end, moves the page on.
   */
  function fitResults() {
    const box = $("results");
    if ($("s-donation").hidden || $("find").hidden) return;
    const room = window.innerHeight - (box.getBoundingClientRect().top + window.scrollY - heldAt) - underList();
    box.style.maxHeight = Math.max(220, room) + "px";
    box.style.overscrollBehavior = room < 220 ? "auto" : "";
    shortened = false;
  }
  const PICK_HELP = "Click the product, or press ↓ to highlight it, then Enter.";
  let helpText = "", helpFix = false;   // what the line under the box says, and whether a correction is offered
  /** The line under the box. A short window (200% in a small window, 300%): the line would push the correction out of
   *  the window, and the correction says "Press Enter or click" itself; after Enter (the line grows) it is said. Decided
   *  again when the window changes size (a zoom), as after a letter. */
  function setHelp() { const h = $("q-help"); h.textContent = helpFix && !h.classList.contains("nudge") && window.innerHeight < 330 ? "" : helpText; }
  function renderResults() {
    $("find").classList.remove("keyed");                         // nothing is highlighted in a list drawn anew
    const box = $("results"), typed = $("q").value, said = typed.trim().replace(/\s+/g, " ");
    box.textContent = "";
    shown = []; onlyFix = "";
    // The products under one line (or at the top) are one list, named by that line when it says what they are ("Other
    // matching products:"): the lines that say why and the corrections offered are never inside a list of products.
    let group = null, heading = null;
    const note = (text, amber) => { group = null; heading = box.appendChild(el("p", { class: "results-note" + (amber ? " amber" : ""), id: "rn-" + box.childElementCount, text })); return heading; };
    const rows = (list) => {
      if (!group) group = box.appendChild(el("div", heading && heading.textContent.endsWith(":") ? { class: "result-group", role: "listbox", "aria-labelledby": heading.id } : { class: "result-group", role: "listbox", "aria-label": "Products" }));
      for (const it of list) { group.appendChild(resultRow(it, shown.length)); shown.push(it); }
    };
    const quoted = (list) => list.map((w) => "“" + w + "”").join(", ");
    if (!list.items.length) { note("The price list is empty. An administrator can add items."); active = -1; markActive(); return; }
    // An empty box lists nothing: the products are listed from the first letter typed, and go when the box is emptied
    // (the owner, 2026-12-14). Nobody looks for a product by reading the whole list, and on a zoomed page it stood
    // between the box and the donation and took the mouse wheel.
    if (!said) { active = -1; helpText = "Type the product name."; helpFix = false; $("q-help").classList.remove("nudge"); setHelp(); markActive(); return; }
    const r = C.search(list.items, typed);
    const sure = r.starts.length + r.others.length;
    if (r.digits) note("That looks like a quantity. Choose the product first, then type the quantity.", true);
    if (r.count) note("“" + r.count + "” was not used to find the product. Choose the product first, then type the quantity.", true);
    if (r.starts.length) rows(r.starts);
    if (r.others.length) { note(r.starts.length ? "Other matching products:" : "Products for “" + said + "”:"); rows(r.others); }
    if (!sure && r.fixes.length) {
      // Corrections are offered, never assumed: all of them stay in view at the top, and none is a chosen product.
      note("No product matches “" + said + "”. Did you mean:", true);
      if (r.fixes.length === 1) onlyFix = r.fixes[0].text;
      const bar = box.appendChild(el("div", { class: "fixes" })); group = null;
      for (const f of r.fixes) {
        bar.appendChild(el("button", { type: "button", class: "fix", tabindex: "-1", "data-fix": f.text }, [el("span", { class: "fix-text", text: f.text }), el("span", { class: "fix-hint", text: onlyFix ? "Press Enter or click" : "Click to use it" })]));
      }
      for (const f of r.fixes) { note("Products for “" + f.text + "”:"); rows(f.items); }
    } else if (!sure && r.closest.length) {
      // No product has everything that was typed (a brand, a flavour, a packing word): the products for the rest are
      // offered, and the screen says for which words. It never says a word "is not in the price list": it may be, elsewhere.
      note("No product matches all the words in “" + said + "”. Products for " + (r.rest && r.rest !== said ? "“" + r.rest + "”:" : "some of the words:"), true);
      rows(r.closest);
    } else if (!sure && !r.digits) {
      if (r.allOther) note("“" + said + "” is not on the price list.", true);       // the entry as typed, never word by word ("cream", "cheese")
      else if (r.unlisted.length) note(quoted(r.unlisted) + (r.unlisted.length > 1 ? " are" : " is") + " not on the price list.", true);
      else note("No product matches “" + said + "”. Check the spelling. Type what the product is (“green beans”), not its brand.");
      note("If the product is not on the price list, ask an administrator what to do.");
    }
    // Enter alone chooses a product only when there is no choice to make: exactly one product begins with what was
    // typed and nothing else is listed. Never the first of several (that is the largest size), never a guess,
    // never right after a correction was accepted. Otherwise the volunteer points: a click, or the arrow keys.
    const single = Boolean(said) && !r.digits && !noAuto && r.starts.length === 1 && shown.length === 1;
    if (active >= shown.length) active = -1;
    if (active < 0 && single) active = 0;
    helpText = !shown.length ? (said ? "" : "Type the product name.")      // typed, and nothing to choose: the list says why
      : active === 0 && single ? "Press Enter or click to choose this product."
      : PICK_HELP;
    helpFix = !sure && r.fixes.length > 0;
    $("q-help").classList.remove("nudge");
    setHelp();
    markActive();
    fitResults();
    box.scrollTop = 0;         // drawn anew, the list starts at its first product, wherever the last one was scrolled to
  }
  function moveActive(step) {
    if (!shown.length) return;
    active = active < 0 ? (step > 0 ? 0 : shown.length - 1) : (active + step + shown.length) % shown.length;
    markActive();
    $("find").classList.add("keyed");   // a window 240 px tall or less (400%): the line under the box gives way to the product (style.css)
    // The list scrolls, not the page: the box that has the keyboard stays where it is. The highlighted product is
    // brought into the part of the list that is in the window (a zoomed page shows only a part of it).
    const box = $("results"), a = box.querySelector(".active");
    if (!a) return;
    const view = window.innerHeight, row = a.getBoundingClientRect().height, room = () => view - box.getBoundingClientRect().top;
    // Only a window that holds less of the list than the highlighted product (a zoomed page) moves the page on: as far
    // as a typed name does, or as that product needs, and never further than the box that has the keyboard can go and
    // still be whole under the total bar.
    if (room() < row) {
      const y = window.scrollY, most = y + Math.floor($("q").getBoundingClientRect().top - barCover() - 6);
      const to = Math.min(most, Math.max(y + Math.ceil(row - room()), $("q-label").getBoundingClientRect().top + y - barCover() - 6));
      if (to > y + 1) { hold(to); scrollPage(to); }
    }
    // A list that goes on under the window's edge ends at that edge from here on, so that its last products can be
    // scrolled into the window too. The next letter typed gives it its height back (fitResults).
    if (shortened || box.getBoundingClientRect().bottom > view + 0.5) {
      fitResults();
      if (box.getBoundingClientRect().bottom > view + 0.5 && room() >= row / 2) { box.style.maxHeight = Math.floor(room()) + "px"; shortened = true; }
    }
    if (active === 0) box.scrollTop = 0;                       // back at the first product: with what is said above it
    const b = box.getBoundingClientRect(), top = Math.max(b.top, barCover()), bottom = Math.min(b.bottom, view);
    let r = a.getBoundingClientRect();
    // by whole pixels (a list scrolls by whole pixels in some browsers): the row never ends half a pixel under the edge
    if (bottom - top >= 1) {
      if (r.top < top) box.scrollTop -= Math.ceil(top - r.top);
      else if (r.bottom > bottom) box.scrollTop += Math.max(0, Math.min(Math.ceil(r.bottom - bottom), Math.floor(r.top - top)));    // a row taller than that part: its top is shown
      r = a.getBoundingClientRect();
    }
    // a page the volunteer scrolled until the list's first products lie under the total bar: it moves back for them
    if (r.top < barCover() - 0.5) window.scrollBy(0, -Math.ceil(barCover() - r.top));
  }
  function showHave() {
    const have = picked && don ? C.findLine(don.lines, picked) : null;
    $("pick-have").hidden = !have;
    if (have) $("pick-have").textContent = "Already in this donation: " + num(have.qty) + ". The quantity you type will be added to it.";
  }
  function pick(it) {
    if (!it || !don) return;
    picked = it;
    $("find").hidden = true;
    $("pick").hidden = false;
    $("pick-name").textContent = it.name;
    $("pick-price").textContent = C.formatMoney(it.cents) + " each";
    $("qty-error").textContent = "";
    $("qty").value = "";                 // empty, so a number typed is the whole quantity and not added to a "1" already there
    showHave();
    $("qty").focus({ preventScroll: true });
    seeQty();
  }
  function backToSearch(keepText) {
    picked = null;
    $("pick").hidden = true;
    $("find").hidden = false;
    if (!keepText) $("q").value = "";
    active = -1; noAuto = false;
    renderResults();
    if (keepText) seeList(); else seeBox();
    $("q").focus({ preventScroll: true });
    renderDonLast();
  }
  function focusBox() { (picked ? $("qty") : $("q")).focus({ preventScroll: true }); }
  /** The left column takes the work (typing, choosing, adding): the page goes back to its top, so the box, its list and the message are in view. */
  function toTop() { if (window.scrollY) window.scrollTo(0, 0); }
  /** What the total bar covers at the top of the window: its height while it stays there, 0 where it scrolls with the page. */
  function barCover() { const bar = $("total-bar"); return getComputedStyle(bar).position === "sticky" ? bar.getBoundingClientRect().height : 0; }
  function scrollPage(y) { if (Math.abs(y - window.scrollY) > 1) window.scrollTo(0, Math.max(0, y)); }
  /** The page is kept tall enough to stay at y while the list under the box gets shorter; 0 lets it go. */
  function hold(y) {
    const sec = $("s-donation"), to = y > 0 ? y : 0;
    sec.style.minHeight = to ? Math.ceil(to + window.innerHeight - (sec.getBoundingClientRect().top + window.scrollY)) + "px" : "";
    if (to !== heldAt) { heldAt = to; fitResults(); }          // the list reaches the window's edge from where the page now is
  }
  /**
   * The same for the quantity step. In a window too short to show "Add" from the top (a zoomed page), the page moves
   * only as far as "Add" (and what is said under it) needs, so the chosen product's name and price stay in view above
   * the box; never further than "Quantity" just under the total bar.
   */
  function seeQty() {
    hold(0);
    const y = window.scrollY, view = window.innerHeight, err = $("qty-error"), have = $("pick-have");
    const top = (elm) => elm.getBoundingClientRect().top + y - barCover() - 6, bottom = (elm) => elm.getBoundingClientRect().bottom + y;
    const need = Math.max(bottom($("add-btn")), err.textContent ? bottom(err) : 0);        // Add, and what is said about the quantity
    // and the note under them (already in this donation); with a quantity that is refused, also the way back to the list
    const all = Math.max(need, have.hidden ? 0 : bottom(have), err.textContent ? bottom($("pick-back")) : 0);
    if (all <= view) { toTop(); return; }
    // Where the name and Add fit together the name stays in view, and the note as far as there is room; where they do
    // not (300% zoom), "Quantity" goes just under the total bar.
    const least = need - view + 8, name = top($("pick-name"));
    scrollPage(least <= name ? Math.min(all - view + 8, name) : Math.min(least, top($("qty-label"))));
  }
  /**
   * The same where the keyboard returns to the box. In a window too short to hold the box from the top of the page (a
   * zoomed page, under the line about a finished donation), the page moves down only as far as the box needs.
   */
  function seeBox() {
    if (picked) { seeQty(); return; }
    hold(0);
    const y = window.scrollY, need = $("q").getBoundingClientRect().bottom + y - window.innerHeight + 8;
    scrollPage(need > 0 ? Math.min(need, $("q-label").getBoundingClientRect().top + y - barCover() - 6) : 0);
  }
  /**
   * The same while typing the name. A window that cannot hold three products under the box (a zoomed page) gets the box
   * just under the total bar at the first letter, and it stays there. A window of full size holds them, and nothing
   * moves there: also under a note of two lines ("Did you mean") the line about the last Add, with its Undo, stays in
   * view while the next name is typed. Only where such a note leaves less than two products in view does the page move.
   */
  function seeList() {
    if (!$("q").value.trim()) { seeBox(); return; }   // emptied (Backspace), or only spaces left (nothing is listed): as after Escape
    const y = window.scrollY, rows = $("results").querySelectorAll(".result"), top = $("results").getBoundingClientRect().top + y;
    const roomy = rows.length > 0 && top + 3 * rows[0].getBoundingClientRect().height <= window.innerHeight;
    const mark = rows[Math.min(roomy ? 1 : 2, rows.length - 1)] || $("results").lastElementChild;
    const under = $("q-label").getBoundingClientRect().top + y - barCover() - 6;
    // In view from the top of the page: above the window's edge, and above the list's own (the list scrolls inside it).
    const edge = Math.min(window.innerHeight, top + Math.max(220, window.innerHeight - top - underList()));
    // The furthest the page goes for an entry: the box itself under the total bar (its label gives way). It goes there
    // only where not even the first product would otherwise be whole in the window (300%, or 200% in a small window).
    const most = $("q").getBoundingClientRect().top + y - barCover() - 6, held = y > under + 1 && y <= most + 1;
    if (mark && mark.getBoundingClientRect().bottom + y > edge + 0.5) {
      const to = rows.length > 0 && rows[0].getBoundingClientRect().bottom + y - under > window.innerHeight + 0.5 ? most : under;
      if (!(held && to < y)) { hold(to); scrollPage(to); }     // for the same entry the page does not go back up as the list changes
      return;
    }
    // They fit from the top of the page. A page already moved for this entry stays where it is: it does not jump back as the list gets shorter.
    if (y > 0 && y <= most + 1) return;
    seeBox();
  }
  function useFix(text) {
    $("q").value = text;
    active = -1;
    noAuto = true;                       // the words are now the app's, not the volunteer's: nothing is marked until they point
    renderResults();
    $("q").focus();
  }
  $("q").addEventListener("input", () => { active = -1; noAuto = false; renderResults(); seeList(); });
  $("q").addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); moveActive(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); moveActive(-1); }
    else if (e.key === "Enter") {
      e.preventDefault();
      if (e.repeat) return;
      if (active >= 0 && shown[active]) pick(shown[active]);
      else if (onlyFix) useFix(onlyFix);       // a correction is put in the box; it never chooses an item by itself
      else if (shown.length) { helpText = PICK_HELP; $("q-help").classList.add("nudge"); setHelp(); fitResults(); seeList(); }   // several products: Enter does not choose for the volunteer (the line under the box grows, the list lies lower)
    }
    else if (e.key === "Escape" && $("q").value) { e.preventDefault(); backToSearch(false); }
  });
  $("q-clear").addEventListener("click", () => backToSearch(false));
  $("results").addEventListener("click", (e) => {
    const f = e.target.closest(".fix");
    if (f) { useFix(f.getAttribute("data-fix")); return; }
    const b = e.target.closest(".result");
    if (b) pick(shown[Number(b.getAttribute("data-i"))]);
  });
  window.addEventListener("resize", () => {
    hold(0);
    if (current === "donation" && !picked && !$("q").value.trim()) renderResults();
    else { if (current === "donation") setHelp(); fitResults(); if (current === "donation" && !picked) seeList(); }      // a name is in the box: as after its last letter
  });

  // ---- donation: quantity and add ----
  function say(text) {
    $("added").textContent = text || "";
    $("undo-btn").hidden = !undo;
  }
  /** Every change to the donation goes through here: it is saved, shown, and can be taken back once. */
  function setLines(lines, text) {
    moved = "";
    delete don.repriced;                // the prices that followed the list are said until the next change
    undo = { lines: don.lines, finished: don.finished, was: don.was };
    // A finished donation opened again stays finished until something in it is changed: looking at it changes nothing.
    // Corrected before, it carries the finish before that one too (before): changed back, it is that corrected donation again.
    if (don.finished) {
      const earlier = don.was ? { cents: don.was.cents, finished: don.was.finished } : null;
      don.was = { cents: C.donationTotal(don.lines), finished: don.finished };
      if (earlier) don.was.before = earlier;
      don.finished = null;
    }
    don.lines = lines;
    // Changed back to the total it was finished with (a + and then a −): it is that finished donation again, as "Finish"
    // and "Undo" already treat it. Home, "Start Donation", a reload and another window then see the finished donation,
    // not one "changed afterward" whose log entry needs correcting. A donation emptied of $0.00 items is not this case.
    if (don.was && lines.length && don.was.cents === C.donationTotal(lines)) {
      don.finished = don.was.finished;
      if (don.was.before) don.was = don.was.before; else delete don.was;
    }
    don.changed = nowISO();
    saveDon();
    renderLines();
    renderOpened();
    say(text);
  }
  /**
   * A donation under way that was never finished follows the price list: a price corrected while it is open is its
   * price too, and lines that become the same product at the same price are one (the owner's review of 2026-12-14; a
   * line kept its price, without a word, and the same product added again made a second line). A finished donation,
   * also one opened again, keeps the prices its total was recorded with. Done where the donation is shown (Home, the
   * donation screen) and when another window changes the list; the screen says what changed until the next change.
   */
  function followPrices() {
    if (!don) return;
    // A list this window could not save is not the list: another window follows the saved one, and the two would
    // reprice the donation back and forth.
    if (unsaved.has(KEY.list)) return;
    // "Undo" must never put a line back at a price the list no longer has
    if (undo && !undo.finished && !undo.was && C.followPrices(undo.lines, list.items).lines !== undo.lines) { undo = null; say(""); }
    if (don.finished || don.was || !don.lines.length) return;
    const r = C.followPrices(don.lines, list.items);
    if (r.lines === don.lines) return;
    don.lines = r.lines;
    if (!r.gone.length) don.listDate = list.changed;           // every line is priced from the list as it is now
    else don.listDate = "";
    if (r.prices.length) { const said = C.addRepriced(don.repriced, r.prices); if (said.length) don.repriced = said; else delete don.repriced; }
    don.changed = nowISO();
    saveDon();
    undo = null; say("");                                       // "Undo" would put the old prices back
  }
  /** What the donation on screen says about prices that followed the list (saved with it, so every window says it). */
  function priceNote() {
    const r = don && !don.finished && !don.was && don.repriced;
    if (!r || !r.length) return "";
    return "The price list was changed while this donation was open: " + r.map((p) => p.name + " is now " + C.formatMoney(p.to) + " each (it was " + C.formatMoney(p.from) + ")").join("; ")
      + ". The total uses the new " + (r.length > 1 ? "prices." : "price.");
  }
  /** Lines of a donation under way whose product is no longer on the price list (deleted, or renamed): they keep their price. */
  function goneNote() {
    if (!don || don.finished || don.was) return "";
    const names = [...new Set(don.lines.filter((l) => !list.items.some((it) => it.name === l.name)).map((l) => "“" + l.name + "”"))];
    if (!names.length) return "";
    return names.length === 1 ? names[0] + " is not on the price list now. It stays in this donation at its earlier price: click “Remove” on its line if it should not be counted."
      : names.slice(0, -1).join(", ") + " and " + names[names.length - 1] + " are not on the price list now. They stay in this donation at their earlier prices: click “Remove” on a line that should not be counted.";
  }
  /** The line under the total bar: a donation that was finished (and perhaps changed since), or prices that changed. */
  function renderOpened() {
    const box = $("don-note"), text = !don ? "" : !don.finished && !don.was ? [priceNote(), goneNote()].filter(Boolean).join(" ") : don.finished ? "This donation was finished " + when(don.finished) + ". Its total was " + C.formatMoney(C.donationTotal(don.lines)) + ". If you change it, click “Finish” again for the new total."
      // changed and changed back (a + and a −): the total is the recorded one again, and "Finish" shows no new total
      : don.was && don.was.cents === C.donationTotal(don.lines) ? "This donation was finished " + when(don.was.finished) + ". Its total is " + C.formatMoney(don.was.cents) + " again. Click “Finish” when you are done."
      : don.was ? "This donation was finished " + when(don.was.finished) + " with a total of " + C.formatMoney(don.was.cents) + " and changed afterward. Click “Finish” for the new total." : "";
    box.hidden = !text;
    box.textContent = text;
    renderDonLast();                                             // "Last donation" is not offered beside the last donation itself
  }
  $("pick-back").addEventListener("click", () => backToSearch(true));
  $("qty").addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); backToSearch(true); } });
  const QTY_WHOLE = "Type a whole number from 1 to 9,999.", QTY_LIMIT = "The limit is 9,999 of one product in a donation. Type a smaller quantity.";
  /**
   * What is wrong with the quantity as it stands in the box; "" while it is a number that can still become one.
   * What was typed stays in the box as typed, and "Add" refuses it until it is a whole number: "2.5" is never read
   * as 25, "-3" never as 3.
   */
  function qtyProblem(v) {
    if (!v || /^\d{1,4}$/.test(v)) return "";
    if (/^\d+$/.test(v)) return QTY_LIMIT;
    return QTY_WHOLE + (/^[-−–]/.test(v) && picked && don && C.findLine(don.lines, picked) ? " To lower a quantity, click − on the product’s line." : "");
  }
  $("qty").addEventListener("input", () => { $("qty-error").textContent = qtyProblem($("qty").value.trim()); seeQty(); });   // first the line, then the page: the line is in view when it appears
  let adding = false;
  $("pick").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!picked || !don || adding) return;
    let item = picked;
    const text = $("qty").value.trim(), qty = C.parseQty(text);
    const retry = (message) => { $("qty-error").textContent = message; $("qty").focus({ preventScroll: true }); $("qty").select(); seeQty(); };
    if (qty == null) { retry(!text ? "Type the quantity, for example 3." : qtyProblem(text) || QTY_WHOLE); return; }
    if (!C.canAdd(don.lines, item, qty)) { retry(QTY_LIMIT); return; }
    if (C.needsConfirm(qty)) {
      adding = true;
      const ok = await ask({ title: "Is " + num(qty) + " correct?", text: "You typed a quantity of " + num(qty) + " for “" + item.name + "”.", yes: "Yes, add " + num(qty), no: "No, change it" });
      adding = false;
      // Another window may have changed the donation or the price list meanwhile. The product was read again (reread):
      // it is the same product when its name is, and it is added to the donation as it now is. A product or a donation
      // that is gone took the question with it, and the screen says what happened.
      if (!picked || picked.id !== item.id || picked.name !== item.name || !don || current !== "donation") return;
      item = picked;
      if (!ok) { retry(""); return; }
      if (!C.canAdd(don.lines, item, qty)) { retry(QTY_LIMIT); return; }
    }
    const had = C.findLine(don.lines, item);
    const money = C.formatMoney(item.cents * qty);
    if (!don.lines.length) don.listDate = list.changed;         // the first product: this is the list the donation is priced from
    else if (don.listDate !== list.changed) don.listDate = "";  // priced from two states of the list: it is "the price list of" neither
    setLines(C.addLine(don.lines, item, qty), had
      ? "Added " + num(qty) + " × " + item.name + " (" + money + "). Now " + num(had.qty + qty) + " in this donation."
      : "Added " + num(qty) + " × " + item.name + " (" + money + ").");
    backToSearch(false);
  });
  $("undo-btn").addEventListener("click", () => {
    if (!undo || !don) return;
    const before = undo;
    undo = null;
    don.lines = before.lines;
    delete don.repriced;
    don.finished = before.finished || null;                    // the first change to a finished donation taken back: it is finished again
    if (before.was) don.was = before.was; else delete don.was;
    don.changed = nowISO();
    saveDon();
    renderLines();
    renderOpened();
    say("Last change undone.");
    showHave();
    seeBox();
    focusBox();
  });

  // ---- donation: the lines and the running total ----
  function renderLines() {
    const box = $("lines"), lines = don ? don.lines : [];
    box.textContent = "";
    for (const l of lines) {
      const minus = el("button", { type: "button", class: "secondary", "data-act": "minus", "data-key": String(l.key), "aria-label": "One less " + l.name, text: "−" });
      const plus = el("button", { type: "button", class: "secondary", "data-act": "plus", "data-key": String(l.key), "aria-label": "One more " + l.name, text: "+" });
      // At its limit a button is dimmed and does nothing, but it is not taken away from the keyboard: Enter pressed once
      // too often on − stops at 1 (it used to land on +, and raise the quantity again).
      if (l.qty <= 1) minus.setAttribute("aria-disabled", "true");
      if (l.qty >= C.MAX_QTY) plus.setAttribute("aria-disabled", "true");
      box.appendChild(el("li", null, [
        el("div", { class: "line-name", text: l.name }),
        el("div", { class: "line-row" }, [
          el("span", { class: "qty-ctl" }, [minus, el("span", { class: "line-qty", text: num(l.qty) }), plus]),
          el("span", { class: "line-math" }, ["× " + C.formatMoney(l.cents) + " = ", el("b", { text: C.formatMoney(C.lineTotal(l)) })]),
          el("button", { type: "button", class: "secondary", "data-act": "remove", "data-key": String(l.key), "aria-label": "Remove " + l.name, text: "Remove" }),
        ]),
      ]));
    }
    $("lines-empty").hidden = !!lines.length;
    $("cancel-btn").hidden = !lines.length;                    // nothing to erase yet: Home leaves an empty donation
    $("running-total").textContent = C.formatMoney(C.donationTotal(lines));
    const n = C.donationCount(lines);
    $("running-count").textContent = n ? items(n) : "";
    fitResults();
  }
  function renderDonLast() {
    $("don-last").hidden = !(last && last.lines.length) || !!(don && don.finished);   // not beside a finished donation opened for changes
    if (last && last.lines.length) $("don-last-text").textContent = "Last donation: " + C.formatMoney(C.donationTotal(last.lines)) + (last.finished ? ", finished " + when(last.finished) : "") + ".";
  }
  $("lines").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b || !don) return;
    const key = Number(b.getAttribute("data-key")), l = don.lines.find((x) => x.key === key), act = b.getAttribute("data-act");
    if (!l) return;
    if (act === "remove") setLines(C.removeLine(don.lines, key), "Removed " + num(l.qty) + " × " + l.name + ".");
    else if (act === "plus" && l.qty < C.MAX_QTY) setLines(C.setLineQty(don.lines, key, l.qty + 1), l.name + ": now " + num(l.qty + 1) + ".");
    else if (act === "minus" && l.qty > 1) setLines(C.setLineQty(don.lines, key, l.qty - 1), l.name + ": now " + num(l.qty - 1) + ".");
    else return;
    showHave();
    if (e.detail === 0) {              // pressed with the keyboard: stay on the same button
      const same = $("lines").querySelector('button[data-act="' + act + '"][data-key="' + key + '"]');
      if (same) { same.focus(); return; }
    }
    if (act === "remove") seeBox();    // the line is gone: "Removed ... Undo" is at the top of the page, and so is the box
    focusBox();                        // clicked with the mouse: the next key typed belongs to the box, not to this button
  });
  $("lines").addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); seeBox(); focusBox(); } });
  /** An item was chosen but never added: leaving the step is asked about. True when it is fine to go on. */
  let pending = false;               // "Finish without …?" or "Leave without …?" is open
  async function pendingOk(verb) {
    if (!picked || current !== "donation") return true;
    const typed = $("qty").value.trim();
    pending = true;
    const ok = await ask({ title: verb + " without “" + picked.name + "”?", text: "This product was chosen but not added to the donation. " + (typed ? "The quantity “" + typed + "” was typed, but “Add” was not clicked." : "No quantity was typed."),
      yes: "Yes, " + verb.toLowerCase() + " without it", no: "No, go back to it" });
    pending = false;
    return ok;
  }
  $("cancel-btn").addEventListener("click", async (e) => {
    if (!don) { show("home"); return; }
    const asked = don.started, askedCents = C.donationTotal(don.lines), askedCount = C.donationCount(don.lines);
    if (don.lines.length && !(await ask({
      title: "Erase all entries?",
      text: "This donation’s " + items(C.donationCount(don.lines)) + " (" + C.formatMoney(C.donationTotal(don.lines)) + ") will be erased.\nThis cannot be undone."
        + (finishedAs(don) ? "\n" + finishedAs(don) + LOG : ""),
      yes: "Yes, erase them", no: "No, keep them", danger: true }))) { if (e.detail === 0) $("cancel-btn").focus(); else focusBox(); return; }   // the keyboard stays where it was
    if (!don || current !== "donation") { if (!don) show("home"); return; }
    // changed in another window while the question was open: the question named another count and total
    if (don.started !== asked || C.donationTotal(don.lines) !== askedCents || C.donationCount(don.lines) !== askedCount) { say("The donation was changed in another window. Nothing was erased."); focusBox(); return; }
    const had = don.lines.length, fin = finishedAs(don);
    don = null; saveDon();
    undo = null; say("");
    show("home");
    if (had) { homeNote = "All entries for that donation were erased." + (fin ? " " + fin + LOG : ""); renderHome(); }
  });
  $("finish-btn").addEventListener("click", async () => {
    if (!don) { show("home"); return; }
    if (!(await pendingOk("Finish"))) { $("qty").focus(); return; }
    if (!don || current !== "donation") return;
    if (don.finished) {                                          // opened again and not changed: it is still the donation that was finished
      undo = null; viewLast = false; shownAgain = true;
      say("");
      show("finish");
      return;
    }
    if (!don.lines.length) {
      const fin = finishedAs(don);                               // finished once, opened again and emptied
      const asked = don.started;
      const end = await ask({ title: "End this donation?", text: fin ? "Everything in it was removed. " + fin + LOG : "Nothing was added to it.", yes: "Yes, end it", no: "No, keep going" });
      if (!don || current !== "donation" || don.started !== asked || don.lines.length) return;   // changed in another window meanwhile: its lines are on the screen
      if (end) {
        don = null; saveDon();
        undo = null; say("");
        show("home");
        if (fin) { homeNote = "That donation was ended with nothing in it. " + fin + LOG; renderHome(); }
      }
      else focusBox();
      return;
    }
    // Changed and changed back (or to the same total): it is the total that was recorded, finished when it was. Nothing
    // new to write in the log, and a later correction names that time.
    const same = don.was && don.was.cents === C.donationTotal(don.lines);
    if (same) {
      const earlier = don.was.before;
      don.finished = don.was.finished;
      if (earlier) don.was = earlier; else delete don.was;       // a donation corrected before still says what its total replaced
    } else {
      don.finished = nowISO();
      if (don.was) delete don.was.before;                        // the new total replaces the last one recorded
    }
    saveDon();
    undo = null; viewLast = false; shownAgain = !!same;
    say("");
    show("finish");
  });

  // ---- finished ----
  function renderFinish() {
    const d = viewLast ? last : don;
    if (!d) return;
    const again = shownAgain;                                    // not the screen that follows "Finish"
    $("finish-title").textContent = again ? "Last donation" : "Donation total";
    // The last donation with nothing under way (a donation another window started and left empty is not): it can still be
    // changed, as "Show it again" would offer it. The screen is the one that follows "Finish".
    const open = viewLast && !inProgress() && !(don && don.finished);
    $("finish-note").hidden = !finishNote || (open && finishNote === STARTED);    // a product chosen here and not added is still said
    $("finish-note").textContent = finishNote;
    $("finish-total").textContent = C.formatMoney(C.donationTotal(d.lines));
    // a total longer than "$99,999.99" is made smaller to fit (style.css); up to that length 16vw fits it and it keeps that size
    const len = $("finish-total").textContent.length;
    $("finish-total").style.setProperty("--n", String(len > 10 ? len : 1));
    $("finish-count").textContent = items(C.donationCount(d.lines));
    // opened again after it was finished, and changed: the first total may already be in the paper log
    const sum = C.donationTotal(d.lines), was = d.was && d.was.cents !== sum ? d.was : null;
    $("finish-record").textContent = !again ? "Record this total in the donation log." + (was ? " It replaces the earlier total, " + C.formatMoney(was.cents) + "." : "")
      : was ? "This donation was finished earlier and corrected. The donation log should show " + C.formatMoney(sum) + ", not " + C.formatMoney(was.cents) + "."
      : "This donation was finished earlier. Record its total only if it is not in the donation log yet.";
    $("finish-only").hidden = !(viewLast && inProgress());       // why there is no "Change this donation" (the sentence is in the page)
    $("again-btn").hidden = viewLast && !open;
    $("finish-back").textContent = !viewLast || open ? "← Change this donation" : inProgress() ? "← Back to the donation in progress" : "← Home";
    const body = $("finish-lines").tBodies[0];
    body.textContent = "";
    for (const l of d.lines) body.appendChild(el("tr", null, [el("td", { text: l.name }), el("td", { class: "num", text: num(l.qty) }), el("td", { class: "num", text: C.formatMoney(l.cents) }), el("td", { class: "num", text: C.formatMoney(C.lineTotal(l)) })]));
    $("finish-list").textContent = [d.finished ? "Finished " + when(d.finished) : "", d.listDate ? "price list dated " + longDate(d.listDate) : ""].filter(Boolean).join(" · ");
  }
  $("finish-back").addEventListener("click", () => {
    reread();                                                  // what another window did in the meantime comes first
    if (current !== "finish") return;
    if (viewLast) {
      if (inProgress() || (don && don.finished) || !last) { viewLast = false; show(inProgress() ? "donation" : "home"); return; }
      don = last; last = null;                                 // nothing is under way: the last one is the current one again (as in showLast)
      saveDon(); if (!unsaved.has(KEY.donation)) drop(KEY.last); else reopened = don.started;
      viewLast = false;
    }
    if (!don) { show("home"); return; }
    undo = null; say("");
    show("donation");                                          // it stays finished until something in it is changed (setLines)
  });
  $("again-btn").addEventListener("click", () => {
    reread();
    if (current !== "finish") return;
    if (!viewLast) startFresh();
    else if (don && !don.finished && !inProgress()) { viewLast = false; show("donation"); }     // the donation another window started, still empty
    else if (!don) startFresh();
  });
  $("finish-print").addEventListener("click", (e) => printNow("donation", e));

  // ---- printing: the page to print is made when printing starts (also from Ctrl+P) and removed afterwards ----
  let printJob = "";
  function fillPrint() {
    const area = $("print-area");
    area.textContent = "";
    const job = printJob || { admin: "list", guide: "guide", finish: "donation", donation: "donation" }[current] || "";
    const head = (title, sub) => { area.appendChild(el("h1", { text: "Strongsville Emergency Food Bank: " + title })); area.appendChild(el("p", { text: sub })); };
    if (job === "list" && unlocked) {
      head("Donation price list", items(list.items.length) + " · last changed " + longDate(list.changed) + " · printed " + longDate(today()));
      area.appendChild(el("div", { class: "plist" }, C.sortItems(list.items).map((it) => el("div", { class: "prow" }, [el("span", { text: it.name }), el("span", { class: "num", text: C.formatMoney(it.cents) })]))));
    } else if (job === "guide" && unlocked) {
      facts($("guide-computer"));                            // as it is now (another window may have saved a backup copy)
      area.appendChild($("guide-text").cloneNode(true));
      for (const n of area.querySelectorAll("[id]")) n.removeAttribute("id");
    } else if (job === "donation") {
      const d = current === "finish" && viewLast ? last : don;
      if (d && d.lines.length) {
        head(d.finished ? "Donation" : "Donation in progress", [d.finished ? "Finished " + new Date(d.finished).toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" }) : "Not finished · printed " + new Date().toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" }), d.listDate ? "price list dated " + longDate(d.listDate) : ""].filter(Boolean).join(" · "));
        const cell = (tag, text, num) => el(tag, num ? { class: "num", text } : { text });
        area.appendChild(el("table", null, [
          el("thead", null, [el("tr", null, [cell("th", "Product"), cell("th", "Quantity", 1), cell("th", "Each", 1), cell("th", "Total", 1)])]),
          el("tbody", null, d.lines.map((l) => el("tr", null, [cell("td", l.name), cell("td", num(l.qty), 1), cell("td", C.formatMoney(l.cents), 1), cell("td", C.formatMoney(C.lineTotal(l)), 1)]))),
          el("tfoot", null, [el("tr", null, [cell("td", "Donation total"), cell("td", num(C.donationCount(d.lines)), 1), cell("td", ""), cell("td", C.formatMoney(C.donationTotal(d.lines)), 1)])]),
        ]));
      }
    }
    document.body.classList.toggle("print-job", area.childNodes.length > 0);   // nothing made: the screen prints as it is
  }
  window.addEventListener("beforeprint", fillPrint);
  window.addEventListener("afterprint", () => { printJob = ""; $("print-area").textContent = ""; document.body.classList.remove("print-job"); });
  // The browser's print window holds the page until it closes. A click made while it was opening or open (the button
  // clicked again because nothing seemed to happen) waits until then and would open a second one: it is not taken.
  let printClosed = -1, printing = false;
  function printNow(job, e) {
    if (printing || (e && e.timeStamp <= printClosed)) return;
    printJob = job; fillPrint();
    printing = true;
    try { window.print(); } finally { printing = false; printClosed = performance.now(); }
  }

  // ---- this computer (Help, and the administrator instructions) ----
  function facts(box) {
    const ua = navigator.userAgent, auth = load(KEY.auth);
    const browser = /Edg\//.test(ua) ? "Microsoft Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Google Chrome" : /Safari\//.test(ua) ? "Safari" : "another browser";
    const lines = [
      "Browser: " + browser + ".",
      // the same parts as the warning at the top: an administrator reads here whether the price changes have to be entered again
      "Saving on this computer: " + (storageOk ? "working." : failedPart() === "donation" ? "not working for the donation. It will be lost when this window is closed. No change to the price list has failed to save."
        : failedPart() === "list" ? "not working for the last change to the price list or its password. It will be lost when this window is closed. No donation has failed to save."
        : failedPart() === "undo" ? "not working for the previous list. “Undo” works only until this window is closed."
        : failedPart() === "signin" ? "not working for the volunteers’ new username and password. The earlier ones apply again when this window is closed. The price list and donations are saved."
        : "not working. Nothing is kept when this window is closed."),
      "Price list: " + items(list.items.length) + ", last changed " + longDate(list.changed) + (listStored ? "." : ". This is the starting list. No changes to it are saved on this computer."),
      "Last backup copy: " + (list.backup ? new Date(list.backup).toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" }) + (list.dirty ? ". The list has changed since then." : ".") : "never."),
      "Administrator password: " + (auth ? (pwSet(auth) ? "set " + pwSet(auth) + "." : "set.") : "not set."),
      "Opened from: " + (location.protocol === "file:" ? "a file on this computer." : "a web address.") + (VERSION ? " Version " + VERSION + "." : ""),
    ];
    box.textContent = "";
    lines.forEach((t, i) => { if (i) box.appendChild(el("br")); box.appendChild(document.createTextNode(t)); });
  }

  // ---- administrator: sign in ----
  let wrong = 0, lockedUntil = 0, lockTimer = 0, lockSaid = "";
  let waitHash = "";           // the administrator password the incorrect ones, and the wait, are about
  /** The incorrect passwords and the wait belong to one administrator password: when it is cleared or another is
   *  chosen (here or in another window), they end, and the reason line is read aloud again. */
  function samePassword(auth) {
    const h = auth && typeof auth.hash === "string" ? auth.hash : "";
    if (h === waitHash) return;
    waitHash = h; wrong = 0; lockedUntil = 0; clearInterval(lockTimer); lockTimer = 0;
    $("login-error").removeAttribute("aria-live");
  }
  /** The wait after five incorrect passwords, counted down on the screen. It is read aloud once, not every second. */
  function lockShow(tick) {
    const wait = Math.ceil((lockedUntil - Date.now()) / 1000), box = $("login-error");
    if (current !== "login" || wait <= 0) {
      clearInterval(lockTimer); lockTimer = 0;
      box.removeAttribute("aria-live");
      if (current === "login") box.textContent = tick ? "You can try again now." : "";
      return;
    }
    if (tick) box.setAttribute("aria-live", "off"); else box.removeAttribute("aria-live");
    box.textContent = lockSaid + " Try again in " + wait + (wait === 1 ? " second." : " seconds.");
  }
  function lockWait(text) {
    lockSaid = text;
    lockShow(false);
    if (!lockTimer && lockedUntil > Date.now()) lockTimer = setInterval(() => lockShow(true), 1000);
  }
  function renderLogin() {
    const first = !load(KEY.auth);
    samePassword(load(KEY.auth));
    const door = !signedIn;                                       // reached from the sign-in screen: the password also signs in
    $("login-title").textContent = first ? "Choose the administrator password" : "Administrator";
    const set = first ? "" : pwSet(load(KEY.auth), true);       // seen before the password is typed: a password someone else chose shows here
    $("login-lead").textContent = door ? "Type the administrator password. The price list opens, and “Change volunteers’ sign-in” there sets a new username and password."
      : !first ? "Type the administrator password to change or print the price list." + (set ? " The password was set " + (/^[A-Z]/.test(set) ? "on " : "") + set + "." : "")
      : listStored ? "The administrator password was cleared. The price list was kept. Choose a new password and keep it somewhere safe."
      : "The price list can only be changed with this password. Choose one now and keep it somewhere safe. If the food bank already used the app on this computer, its saved price list is missing: choose a password, then click “Load a backup copy” to get it back.";
    $("pw2-wrap").hidden = !first;
    $("login-submit").textContent = first ? "Save password" : "Open the price list";
    $("login-forgot").hidden = first || door;
    $("pw-hint").hidden = !first; $("pw-hint").style.visibility = "";
    $("pw").value = ""; $("pw2").value = ""; $("login-error").textContent = "";
    if (!first && lockedUntil > Date.now()) lockWait("Too many incorrect passwords.");
    $("pw").focus();
  }
  function newSalt() {
    const b = new Uint8Array(16);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(b); else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  }
  $("admin-btn").addEventListener("click", () => show("login"));
  $("login-form").addEventListener("submit", (e) => {
    e.preventDefault();
    reread();
    const auth = load(KEY.auth), pw = $("pw").value;
    if (!signedIn && !auth) { $("pw").value = ""; show("signin"); return; }   // the password was cleared meanwhile: there is nothing to type
    if (!auth) {
      if ($("pw2-wrap").hidden) { renderLogin(); return; }       // the password was cleared in the meantime: show the right form
      const problem = C.passwordProblem(pw, $("pw2").value) || (volunteersPassword(pw) ? VOLUNTEERS_PW : "");
      if (problem) {
        $("login-error").textContent = problem; $("pw").value = ""; $("pw2").value = ""; $("pw").focus();   // both are typed again: neither box shows what it holds
        $("pw-hint").style.visibility = problem === $("pw-hint").textContent ? "hidden" : "";   // the rule is not said twice; its line stays (nothing moves)
        $("login-submit").scrollIntoView({ block: "nearest" });         // the line that was added does not push the button out of the window
        (document.querySelector("label[for=pw]") || $("pw")).scrollIntoView({ block: "nearest" });   // nor, on a zoomed page, the box the keyboard is in (with its name)
        return;
      }
      save(KEY.auth, C.makeAuth(pw, newSalt(), nowISO()));
      save(KEY.list, list); listStored = true;                   // from now on the list and the password are kept together
    } else {
      if (!$("pw2-wrap").hidden) { renderLogin(); return; }      // a password was chosen in another window meanwhile
      if (C.isResetText(pw)) {                                   // the forgotten-password words, typed where the password goes
        $("pw").value = "";
        if (!signedIn) { $("login-error").textContent = "Sign in first to clear the password."; $("pw").focus(); return; }
        askReset(true); return;
      }
      samePassword(auth);
      if (lockedUntil > Date.now()) { $("pw").value = ""; lockWait("Too many incorrect passwords."); return; }   // typed again after the wait, like every refused password
      if (!C.checkPassword(pw, auth)) {
        wrong++;
        if (wrong >= 5) { lockedUntil = Date.now() + 30000; wrong = 0; lockWait("That password is incorrect."); }   // the fifth in a row starts the wait, and the message says so
        else $("login-error").textContent = "That password is incorrect. Try again.";
        $("pw").value = ""; $("pw").focus();
        return;
      }
      wrong = 0;
      if (!signedIn) signIn();                                  // an administrator who came from the sign-in screen
    }
    $("pw").value = ""; $("pw2").value = "";
    unlocked = true; unlockedUnder = locks();
    lastUse = Date.now();
    $("admin-q").value = ""; said("");
    show("admin");
    keepStorage();
  });
  // Ask the browser to keep what this app saves even when the disk runs low ("persistent storage"), once the
  // administrator password is chosen, and again when the price list is opened while it is not kept yet (a computer set
  // up before this version). Edge and Chrome answer by themselves; Firefox may ask once. At most once per window.
  let storageAsked = false;
  function keepStorage() {
    if (storageAsked) return;
    storageAsked = true;
    try {
      const st = navigator.storage;
      if (st && st.persist && st.persisted) st.persisted().then((kept) => kept || st.persist()).catch(() => {});
    } catch (e) { /* not offered by this browser */ }
  }

  // A red reason goes as soon as a box it is about is changed: a corrected entry never looks still wrong. (The wait
  // after too many incorrect passwords stays: it counts down by itself.)
  for (const [boxes, why] of [[["si-user", "si-pw"], "signin-error"], [["pw", "pw2"], "login-error"],
    [["p-old", "p-new", "p-new2"], "pwd-error"], [["v-admin", "v-user", "v-new", "v-new2"], "vsi-error"]]) {
    for (const b of boxes) $(b).addEventListener("input", () => {
      if (why === "login-error" && lockedUntil > Date.now()) return;
      $(why).textContent = "";
      if (why === "signin-error") signinWrong(false, false);             // and so do the red frames of the sign-in's boxes
      if (why === "login-error") $("pw-hint").style.visibility = "";     // the rule it stood in for is shown again
    });
  }
  // "Add an item" and "Change": the description's or the price's reason goes as soon as that box is right by the rules
  // "Save" uses. While it is still wrong its reason stays, and says what is wrong now (a description typed in, but one
  // another item has). A box that shows no reason gets none before "Save".
  // Only such a reason: a note about another window under the description stays until "Save" or "Cancel".
  for (const [box, why, part] of [["e-name", "e-name-error", "name"], ["e-price", "e-price-error", "price"]]) {
    $(box).addEventListener("input", () => {
      if (!$(why).textContent || $(why).textContent !== itemWhy[part]) return;
      const v = C.validateItem({ name: $("e-name").value, price: $("e-price").value, store: "", also: "" }, list.items, editingId);
      $(why).textContent = itemWhy[part] = (v.errors && v.errors[part]) || "";
    });
  }

  // ---- administrator: the list ----
  function renderAdmin() {
    const body = $("admin-table").tBodies[0], auth = load(KEY.auth);
    body.textContent = "";
    const found = C.searchAll(list.items, $("admin-q").value);
    for (const it of found) {
      body.appendChild(el("tr", null, [
        el("td", { text: it.name }), el("td", { class: "num", text: C.formatMoney(it.cents) }), el("td", { text: it.store || "" }), el("td", { class: "also", text: it.also || "" }),
        el("td", { class: "acts" }, [
          el("button", { type: "button", class: "secondary", "data-act": "edit", "data-id": String(it.id), "aria-label": "Change " + it.name, text: "Change" }),
          el("button", { type: "button", class: "danger", "data-act": "delete", "data-id": String(it.id), "aria-label": "Delete " + it.name, text: "Delete" }),
        ]),
      ]));
    }
    if (!found.length) body.appendChild(el("tr", null, [el("td", { colspan: "5", text: list.items.length ? "No item matches." : "The price list is empty." })]));
    $("admin-info").textContent = items(list.items.length) + " · last changed " + longDate(list.changed) + " · last backup copy: " + (list.backup ? when(list.backup) : "never")
      + " · password set " + (pwSet(auth, true) || "(date not recorded)")
      + (chosenSignIn() ? " · volunteers’ sign-in changed " + (pwSet(chosenSignIn(), true) || "(date not recorded)") : "");
    $("admin-backup").hidden = !list.dirty;
    const was = readBefore(), kept = was ? load(KEY.before) || {} : {};
    $("list-undo-row").hidden = !was;
    $("list-undo-text").textContent = (kept.how === "load" ? "A backup copy was loaded" : kept.how === "reset" ? "The starting list was put back" : "The whole list was replaced") + (when(kept.at) ? " " + when(kept.at) : "") + ".";
    $("reset-date").textContent = longDate(original.listDate);
    const dl = $("stores");
    dl.textContent = "";
    for (const v of Array.from(new Set(list.items.map((it) => it.store).filter(Boolean))).sort()) dl.appendChild(el("option", { value: v }));
  }
  /** The line above the list. bad: something could not be done. */
  function said(text, bad) { const box = $("admin-status"); box.textContent = text; box.className = bad ? "error" : "added"; }
  /** The browser could not write that value just now (the red warning at the top says so): the line here never says "Saved". */
  const NO_UNDO = " This browser could not save the previous list, so “Undo” works only until this window is closed.";
  const notSaved = (key) => unsaved.has(key);
  const ONLY_HERE = " in this window only. This browser could not save it.";
  $("admin-q").addEventListener("input", renderAdmin);

  let editingId = -1, saving = false;
  let opened = null;           // the item as the box showed it when it was opened; null for a new item
  const sameItem = (a, b) => a.name === b.name && a.cents === b.cents && (a.store || "") === (b.store || "") && (a.also || "") === (b.also || "");
  /** The box holds something that "Save" would have kept. */
  function editTyped() {
    if (!$("edit").open) return false;
    if (!opened) return [$("e-name"), $("e-price"), $("e-store"), $("e-also")].some((box) => box.value.trim());
    return $("e-name").value !== opened.name || $("e-price").value !== (opened.cents / 100).toFixed(2) || $("e-store").value !== (opened.store || "") || $("e-also").value !== (opened.also || "");
  }
  /** A form's Save refused: the keyboard back in the box, and the box and the reason under it both in view on a zoomed page. */
  function seeRefusal(box, why) {
    box.focus({ preventScroll: true });
    const see = () => { why.scrollIntoView({ block: "nearest" }); box.scrollIntoView({ block: "nearest" }); };
    see(); requestAnimationFrame(see);     // again once the page is laid out (a scroll still under way from the Tab key, in Firefox)
  }
  const itemWhy = { name: "", price: "" };     // the reasons of the rules shown under the two boxes (not a note about another window)
  function openEdit(it) {
    editingId = it ? it.id : -1;
    opened = it ? Object.assign({}, it) : null;
    $("edit-title").textContent = it ? "Change an item" : "Add an item";
    $("e-name").value = it ? it.name : "";
    $("e-price").value = it ? (it.cents / 100).toFixed(2) : "";
    $("e-store").value = it ? it.store || "" : "";
    $("e-also").value = it ? it.also || "" : "";
    $("e-name-error").textContent = ""; $("e-price-error").textContent = "";
    $("edit").showModal();
    $("edit").scrollTop = 0;
    $("e-name").focus();
    // at its heading: Firefox rolls the form to the box a moment later (not once the keyboard has gone on to another box)
    requestAnimationFrame(() => { if (document.activeElement === $("e-name")) $("edit").scrollTop = 0; });
  }
  $("item-add").addEventListener("click", () => { if (unlocked) openEdit(null); });
  $("edit-cancel").addEventListener("click", () => $("edit").close());
  $("edit-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!unlocked || saving) return;
    reread();                                           // another window may have changed the list: the change is made to the list as it is now
    if (!unlocked) return;
    const v = C.validateItem({ name: $("e-name").value, price: $("e-price").value, store: $("e-store").value, also: $("e-also").value }, list.items, editingId);
    $("e-name-error").textContent = itemWhy.name = (v.errors && v.errors.name) || "";
    $("e-price-error").textContent = itemWhy.price = (v.errors && v.errors.price) || "";
    if (v.errors) { seeRefusal($(v.errors.name ? "e-name" : "e-price"), $(v.errors.name ? "e-name-error" : "e-price-error")); return; }
    if (editingId !== -1 && !list.items.some((it) => it.id === editingId)) { $("e-name-error").textContent = "This item was deleted in another window. Click “Cancel”."; return; }
    const price = C.formatMoney(v.item.cents), old = list.items.find((it) => it.id === editingId);
    if (old && opened && !sameItem(old, opened)) {       // changed in another window while this box was open: said once, then "Save" replaces it
      opened = Object.assign({}, old);
      $("e-name-error").textContent = "This item was changed in another window. It is now “" + old.name + "” at " + C.formatMoney(old.cents) + ". Click “Save” again to replace it.";
      return;
    }
    if (old && sameItem(old, v.item)) {
      $("edit").close();                                // nothing differs: the list keeps its date, its backup state and its Undo
      said("Nothing was changed.");
      return;
    }
    const names = v.item.also ? v.item.also.split(", ") : [];
    const found = names.length ? " " + (names.length === 1 ? "1 other name: " : names.length + " other names: ") + names.join(" · ") + "." : "";
    // A price with more than two digits after the point is rounded to the cent (the sheet has some): the result is asked about.
    const typed = $("e-price").value.trim().replace(/^\$\s*/, ""), why = [];
    if (/\.\d\d\d*[1-9]\d*$/.test(typed)) why.push("You typed " + typed + ". Prices are kept to the cent.");
    if (v.item.cents === 0) why.push("At $0.00 the item adds nothing to a donation’s total.");
    else if (C.priceNeedsConfirm(v.item.cents)) why.push("That is more than $25.00 for one “" + v.item.name + "”.");
    if (why.length) {
      saving = true;
      const ok = await ask({ title: "Is " + price + " each correct?", text: why.join("\n"), yes: "Yes, save it", no: "No, change it" });
      saving = false;
      if (!unlocked || !$("edit").open) return;
      if (!ok) { $("e-price").focus(); $("e-price").select(); return; }
    }
    if (editingId === -1) {
      const id = C.nextId(list.items, list.nextId);
      list.items.push(Object.assign({ id }, v.item));
      list.nextId = id + 1;
      saveList();
      if (notSaved(KEY.list)) said("Added “" + v.item.name + "” at " + price + ONLY_HERE + found, true);
      else said("Added “" + v.item.name + "” at " + price + "." + found);
    } else {
      list.items = list.items.map((it) => (it.id === editingId ? Object.assign({ id: it.id }, v.item) : it));
      saveList();
      if (notSaved(KEY.list)) said("Changed “" + v.item.name + "” to " + price + ONLY_HERE + found, true);
      else said("Saved “" + v.item.name + "” at " + price + "." + found);
    }
    $("edit").close();
    renderAdmin();
    $("admin-q").focus();                               // the row's buttons were drawn again: the keyboard is not left on nothing
    $("admin-q").select();                              // the words that found this item are replaced by the next ones typed
  });
  $("admin-table").addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b || !unlocked) return;
    const id = Number(b.getAttribute("data-id")), it = list.items.find((x) => x.id === id);
    if (!it) return;
    if (b.getAttribute("data-act") === "edit") { openEdit(it); return; }
    if (!(await ask({ title: "Delete this item?", text: "“" + it.name + "” (" + C.formatMoney(it.cents) + ") will be deleted from the price list.", yes: "Yes, delete it", no: "No, keep it", danger: true }))) return;
    if (!unlocked) return;
    reread();
    if (!unlocked) return;
    if (!list.items.some((x) => x.id === id)) { renderAdmin(); return; }
    list.items = list.items.filter((x) => x.id !== id);
    saveList();
    renderAdmin();
    if (notSaved(KEY.list)) said("Deleted “" + it.name + "”" + ONLY_HERE, true);
    else said("Deleted “" + it.name + "”.");
    $("admin-q").focus();
    $("admin-q").select();                              // the words that found the deleted item are replaced by the next ones typed
  });

  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = el("a", { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  const AWAY = "Now move it from the Downloads folder to Documents or OneDrive. A copy in OneDrive is kept even if this computer breaks.";
  function saveBackup() {
    const d = new Date();                // the time is in the name, so two copies of one day can be told apart
    download("SEFB-price-list-backup-" + today() + "-" + p2(d.getHours()) + p2(d.getMinutes()) + ".json", C.makeBackup(list.items, list.changed, list.nextId, list.stamp), "application/json");
    list.backup = nowISO();
    list.dirty = false;
    save(KEY.list, list); listStored = true;
  }
  $("list-print").addEventListener("click", (e) => { if (unlocked) printNow("list", e); });
  $("list-backup").addEventListener("click", () => { if (!unlocked) return; reread(); if (!unlocked) return; saveBackup(); renderAdmin(); said("Saved a backup copy in the Downloads folder. " + AWAY); });
  $("list-restore").addEventListener("click", () => { if (unlocked) { said(""); $("restore-file").value = ""; $("restore-file").click(); } });
  const differs = (d) => d.price + d.onlyA + d.onlyB + d.other + d.caps > 0;
  $("restore-file").addEventListener("change", () => {
    const f = $("restore-file").files[0];
    if (!f || !unlocked) return;
    if (f.size > 2000000) { said("That file is too large to be a backup copy.", true); return; }
    const reader = new FileReader();
    reader.onload = async () => {
      const r = C.parseBackup(String(reader.result));
      if (r.error) { said(r.error, true); return; }
      reread();
      if (!unlocked) return;
      if (r.noWords) {                                  // a copy made before "Other names" existed: an item of the starting list keeps the starting words
        const seed = new Map(original.items.map((it) => [it.id, it]));
        for (const it of r.items) { const o = seed.get(it.id); if (o && C.norm(o.name) === C.norm(it.name)) it.also = o.also || ""; }
      }
      // Both lists are described, so a copy picked by mistake (an older one among look-alike files) is seen before it replaces anything.
      const diff = C.listDiff(list.items, r.items), older = C.isOlder(r.listStamp, r.listDate, list.stamp, list.changed);
      const parts = [];
      if (diff.price) parts.push(items(diff.price) + " with a different price");
      if (diff.onlyB) parts.push(items(diff.onlyB) + " only in the backup copy");
      if (diff.onlyA) parts.push(items(diff.onlyA) + " only on the current list (" + (diff.onlyA === 1 ? "it" : "they") + " will be removed)");
      if (diff.other) parts.push(items(diff.other) + " with a different store or other names");
      if (diff.caps) parts.push(items(diff.caps) + " whose description differs only in capitals");
      // the time of day is given when both are known: two copies of one day are otherwise told apart by nothing
      const both = r.listStamp && list.stamp, changed = (stamp, date) => (both ? when(stamp) : longDate(date));
      const text = (older && parts.length ? "This backup copy is older than the current list. Loading it will undo the changes made since.\n" : "")
        + "Backup copy: " + items(r.items.length) + (r.listDate ? ", last changed " + changed(r.listStamp, r.listDate) : "") + ".\n"
        + "Current list: " + items(list.items.length) + ", last changed " + changed(list.stamp, list.changed) + ".\n"
        + (parts.length ? "Differences: " + parts.join("; ") + "." : "The two lists are the same. Loading will change nothing.")
        + (list.dirty && parts.length ? "\nThe current list has changes that are not in a backup copy. A backup copy of it will be saved in the Downloads folder first." : "");
      if (!(await ask({ title: older && parts.length ? "Load this older backup copy?" : "Load this backup copy?", text, yes: "Yes, replace the list", no: "No, keep the list", danger: true }))) return;
      if (!unlocked) return;
      reread();
      if (!unlocked) return;
      // "Undo" ends with the next change to the list: changes that are in no backup copy are put in one before they are replaced
      const safety = list.dirty && differs(C.listDiff(list.items, r.items));
      if (safety) saveBackup();
      const old = keepBefore("load");
      list.items = r.items;
      list.nextId = Math.max(list.nextId, r.nextId);          // an id is never given twice, whatever was loaded
      list.changed = r.listDate || today();                   // the backup's own date: the list is as old as the copy is
      list.stamp = r.listStamp;
      list.backup = r.savedAt || r.listStamp || nowISO();     // when the copy now on screen was saved, not when it was loaded
      list.dirty = false;
      save(KEY.list, list); listStored = true; keptBack(old);
      $("admin-q").value = "";
      renderAdmin();
      said("Loaded the backup copy: " + items(r.items.length) + ", last changed " + longDate(list.changed) + "." + (safety ? " A backup copy of the previous list is in the Downloads folder." : "") + " If this is the wrong copy, click “Undo” below."
        + (notSaved(KEY.list) ? " This browser could not save the loaded list. It is in this window only." : notSaved(KEY.before) ? NO_UNDO : ""), notSaved(KEY.list) || notSaved(KEY.before));
      $("admin-q").focus({ preventScroll: true });           // as after Undo and the starting list: the next thing typed looks an item up
    };
    reader.onerror = () => said("That file could not be read.", true);
    reader.readAsText(f);
  });
  $("list-reset").addEventListener("click", async () => {
    if (!unlocked) return;
    if (!(await ask({ title: "Put back the starting list?", text: "The starting list dated " + longDate(original.listDate) + ", will replace the current list. Every change made since then will be removed.\nA backup copy of the current list will be saved in the Downloads folder first.", yes: "Yes, put it back", no: "No, keep the list", danger: true }))) return;
    if (!unlocked) return;
    reread();
    if (!unlocked) return;
    saveBackup();
    const old = keepBefore("reset");
    const s = startingList();
    list.items = s.items;
    list.nextId = Math.max(list.nextId, s.nextId);
    list.changed = s.changed;
    list.stamp = "";
    list.dirty = false;
    save(KEY.list, list); listStored = true; keptBack(old);
    $("admin-q").value = "";
    renderAdmin();
    said("The starting list is back. A backup copy of the previous list is in the Downloads folder." + (notSaved(KEY.list) ? " This browser could not save the change. It is in this window only." : notSaved(KEY.before) ? NO_UNDO : ""), notSaved(KEY.list) || notSaved(KEY.before));
    window.scrollTo(0, 0);                                     // the link is under the last row: show the line above and the Undo beside it
    $("admin-q").focus({ preventScroll: true });
  });
  /** "121 items, last changed today at 3:42 PM" (the time of day when the list has one, otherwise the day). */
  const listFacts = (l) => items(l.items.length) + ", last changed " + (l.stamp ? when(l.stamp) : longDate(l.changed));
  $("list-undo").addEventListener("click", async () => {
    if (!unlocked) return;
    reread();
    if (!unlocked) return;
    const was = readBefore(), kept = load(KEY.before) || {};
    if (!was) { renderAdmin(); return; }
    const diff = C.listDiff(list.items, was.items), parts = [];
    if (diff.price) parts.push(items(diff.price) + " with a different price");
    if (diff.onlyB) parts.push(items(diff.onlyB) + " only on the previous list");
    if (diff.onlyA) parts.push(items(diff.onlyA) + " only on the current list (" + (diff.onlyA === 1 ? "it" : "they") + " will be removed)");
    if (diff.other) parts.push(items(diff.other) + " with a different store or other names");
    if (diff.caps) parts.push(items(diff.caps) + " whose description differs only in capitals");
    const how = kept.how === "load" ? "A backup copy was loaded" : kept.how === "reset" ? "The starting list was put back" : "The whole list was replaced";
    const again = kept.how === "load" ? "load that backup copy again" : kept.how === "reset" ? "click “Put back the starting list”" : "load a backup copy";
    const text = how + (when(kept.at) ? " " + when(kept.at) : "") + ".\n"
      + "Current list: " + listFacts(list) + ".\n"
      + "Previous list: " + listFacts(was) + ".\n"
      + (parts.length ? "Differences: " + parts.join("; ") + "." : "The two lists are the same. Nothing will change.")
      + "\nTo get the current list back afterward, " + again + ".";
    if (!(await ask({ title: "Put back the previous list?", text, yes: "Yes, put it back", no: "No, keep the current list", danger: true }))) return;
    if (!unlocked) return;
    reread();
    if (!unlocked) return;
    const b = readBefore();
    if (!b) { renderAdmin(); return; }
    b.nextId = Math.max(list.nextId, b.nextId);
    list = b;
    save(KEY.list, list); listStored = true;
    drop(KEY.before);
    $("admin-q").value = "";
    renderAdmin();
    said("The previous list is back: " + listFacts(list) + ". To get the other list back, " + again + "." + (notSaved(KEY.list) ? " This browser could not save the change. It is in this window only." : ""), notSaved(KEY.list));
    $("admin-q").focus();                                      // "Undo" is gone from the screen: the keyboard is not left on nothing
  });
  async function leaveAdmin() {
    let note = "";
    if (unlocked && list.dirty) {
      const a = await ask({
        title: "Save a backup copy first?",
        text: "The price list has changes that are not in a backup copy. Without one, they will be lost if this computer breaks or its browsing data is cleared.",
        yes: "Yes, save one", no: "No, leave without one", focus: "yes" });
      if (a === null && unlocked) return;                // Esc is neither answer: the price list stays open
      if (a && unlocked) { saveBackup(); note = "Saved a backup copy in the Downloads folder. " + AWAY; }
    }
    if (unlocked) { try { localStorage.setItem(LOCKS, String(locks() + 1)); } catch (err) { /* other windows lock after 10 minutes */ } }
    show("home");
    if (note) { homeNote = note; renderHome(); }
  }
  $("guide-btn").addEventListener("click", () => { if (unlocked) show("guide"); });
  $("guide-back").addEventListener("click", () => { if (unlocked) show("admin"); else show("home"); });
  $("guide-print").addEventListener("click", (e) => { if (unlocked) printNow("guide", e); });

  $("pw-change").addEventListener("click", () => {
    if (!unlocked) return;
    $("p-old").value = ""; $("p-new").value = ""; $("p-new2").value = ""; $("pwd-error").textContent = "";
    $("pwd").showModal(); $("pwd").scrollTop = 0; $("p-old").focus();
    requestAnimationFrame(() => { if (document.activeElement === $("p-old")) $("pwd").scrollTop = 0; });    // at its heading, as in openEdit
  });
  $("pwd-cancel").addEventListener("click", () => $("pwd").close());
  /** Why the change was refused, right under the box the keyboard goes back to (a reason about the new password never
   *  under "Current password"): both in view on a zoomed page. */
  // A reason goes under its box, and under the eye of a password box: never inside the box's frame (span.pw-box).
  function pwdError(box, text) { (box.closest(".pw-box") || box).after($("pwd-error")); $("pwd-error").textContent = text; seeRefusal(box, $("pwd-error")); }
  $("pwd-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!unlocked) return;
    if (!C.checkPassword($("p-old").value, load(KEY.auth))) { $("p-old").value = ""; pwdError($("p-old"), "The current password is incorrect."); return; }
    const problem = C.passwordProblem($("p-new").value, $("p-new2").value) || (volunteersPassword($("p-new").value) ? VOLUNTEERS_PW : "");
    if (problem) { $("p-new").value = ""; $("p-new2").value = ""; pwdError($("p-new"), problem); return; }
    save(KEY.auth, C.makeAuth($("p-new").value, newSalt(), nowISO()));
    $("pwd").close();
    renderAdmin();
    if (notSaved(KEY.auth)) {
      let kept = null;                                          // what the browser holds: the password that applies once this window is closed
      try { kept = localStorage.getItem(KEY.auth); } catch (err) { /* nothing is held */ }
      said("The password was changed in this window only. This browser could not save it. After this window is closed, " + (kept ? "the earlier password applies." : "no password is set. The next person who opens the price list chooses one."), true);
    }
    else said("The password was changed.");
  });

  // The volunteers' sign-in, chosen again by an administrator. The browser keeps only its salted hash (as core.js keeps
  // the file's own), with the sign-in it replaced: a new version of the file with another sign-in of its own starts
  // from that one. Nothing is said to have changed unless the new username and password now open the sign-in.
  $("signin-change").addEventListener("click", () => {
    if (!unlocked) return;
    for (const id of ["v-admin", "v-user", "v-new", "v-new2"]) $(id).value = "";
    $("vsi-error").textContent = "";
    $("vsi").showModal(); $("vsi").scrollTop = 0; $("v-admin").focus();
    requestAnimationFrame(() => { if (document.activeElement === $("v-admin")) { $("vsi").scrollTop = 0; $("v-admin").scrollIntoView({ block: "nearest" }); } });
  });
  $("vsi-cancel").addEventListener("click", () => $("vsi").close());
  function vsiError(box, text) { (box.closest(".pw-box") || box).after($("vsi-error")); $("vsi-error").textContent = text; seeRefusal(box, $("vsi-error")); }
  $("vsi-form").addEventListener("submit", (e) => {
    e.preventDefault();
    reread();
    if (!unlocked) return;
    const auth = load(KEY.auth), user = $("v-user").value, pw = $("v-new").value;
    if (!C.checkPassword($("v-admin").value, auth)) { $("v-admin").value = ""; vsiError($("v-admin"), "The administrator password is incorrect."); return; }
    const userProblem = C.usernameProblem(user);
    if (userProblem) { vsiError($("v-user"), userProblem); return; }
    const problem = C.passwordProblem(pw, $("v-new2").value)
      || (C.checkPassword(pw, auth) ? "This is the administrator password. Choose a different password for the volunteers." : "");
    if (problem) { $("v-new").value = ""; $("v-new2").value = ""; vsiError($("v-new"), problem); return; }
    let kept = null;                                            // what the browser holds now: what applies if this cannot be saved
    try { kept = localStorage.getItem(KEY.signin); } catch (err) { /* nothing is held */ }
    save(KEY.signin, Object.assign(C.makeSignIn(user, pw, newSalt()), { set: nowISO(), base: C.SIGN_IN.hash }));
    if (!C.checkSignIn(user, pw, signInRecord())) {             // never "changed" unless it is
      vsiError($("v-new"), "The sign-in could not be changed. Try again."); return;
    }
    if (!notSaved(KEY.signin)) {                                // the app's other windows ask for the new ones (as after "Sign out"); this one stays signed in
      try { localStorage.setItem(SIGNED_OUT, String(signOuts() + 1)); } catch (err) { /* they ask when they are next opened */ }
      signedUnder = signOuts();
    }
    signedPw = pwRecord(pw); seenSignedIn();                     // the volunteers' password from now on
    for (const id of ["v-admin", "v-user", "v-new", "v-new2"]) $(id).value = "";
    $("vsi").close();
    renderAdmin();
    if (notSaved(KEY.signin)) {
      said("The volunteers’ username and password were changed in this window only. This browser could not save them. After this window is closed, " + (C.readSignIn(JSON.parse(kept || "null"), C.SIGN_IN) ? "the earlier ones apply." : "the ones the app came with apply."), true);
    }
    else said("The volunteers’ username and password were changed. From now on, everyone signs in with the new ones in this browser, which keeps them with the price list.");
  });

  // An unattended price list locks itself: checked every 15 seconds, and at the first use after the time is up (the
  // check may not have run yet: up to 15 seconds, or a minute in a window in the background), which locks instead of
  // counting as use.
  let lastUse = Date.now();
  for (const ev of ["pointerdown", "pointermove", "keydown", "input", "wheel"]) document.addEventListener(ev, () => { idleLock(); lastUse = Date.now(); }, true);
  let dayShown = today();
  setInterval(() => {
    const day = today();
    if (day !== dayShown) {                             // a window left open overnight: "today at 3:42 PM" is now yesterday
      dayShown = day;
      if (current === "home") renderHome();
      else if (current === "donation") { renderDonLast(); renderOpened(); }
      else if (current === "finish") renderFinish();
      else if (current === "admin" && !document.querySelector("dialog[open]")) renderAdmin();
    }
    idleLock();
  }, 15000);
  function idleLock() { if (unlocked && Date.now() - lastUse >= IDLE_MS) lockNow("The price list was locked after 10 minutes without use."); }
  // "Home" from the price list locks it in every window of the app, as "Sign out" signs out every window: LOCKS
  // (localStorage) counts the times it was clicked, and a window's price list stays open only under the count it was
  // opened with.
  const LOCKS = "sfbdi.locked";
  const locks = () => { try { return Number(localStorage.getItem(LOCKS)) || 0; } catch (e) { return 0; } };
  let unlockedUnder = 0;
  function lockedElsewhere() { if (unlocked && locks() > unlockedUnder) lockNow("The price list was locked by “Home” in another window."); }   // not when the count went (the browser's data cleared: said otherwise)
  window.addEventListener("storage", (e) => { if (e.key === LOCKS) lockedElsewhere(); });
  window.addEventListener("focus", lockedElsewhere);
  /** The price list closes (what was typed in a box is said to be lost) and Home says why. */
  function lockNow(why) {
    const lost = editTyped() ? (opened ? "The change to “" + opened.name + "” was not saved." : "The new item was not saved.")
      : $("pwd").open && ($("p-new").value || $("p-new2").value) ? "The password was not changed."
      : $("vsi").open && ($("v-user").value || $("v-new").value || $("v-new2").value) ? "The volunteers’ sign-in was not changed." : "";
    closeDialogs();
    show("home");
    homeNote = why + (lost ? " " + lost : "");
    renderHome();
  }

  // ---- the same file open in a second window, or changed while this one was in the background ----
  function reread() {
    const now = stored();
    if (now === seen) return;
    const from = current;
    const looking = current === "donation" && don && (don.finished || don.was) ? don.started : "";   // a finished donation, opened here for changes (and perhaps changed)
    const lookedAt = looking ? don.finished || don.was.finished : "";                   // when it was finished, as this window knows it
    const mine = don && (!don.finished || looking) ? don.started : "";                  // the donation this window was working on
    const had = current === "donation" && don ? don.lines.length : 0;
    const shown = current === "finish" ? (viewLast ? last : don) : null;                // the donation whose total is on this screen
    const idOf = (d) => (d ? d.started || "finished " + d.finished : "");
    const onShow = idOf(shown), wasLast = viewLast, hadDon = don ? don.started : "";
    list = readListNow();
    don = readDonNow();
    // This window's last donation could not be written as the last one, and another window has since written one
    // finished after it there: that one is the last donation now, in this window too (as it would be, had there been room).
    if (unsaved.has(KEY.last) && KEY.last in memory) {
      try {
        const d = C.readDonation(JSON.parse(localStorage.getItem(KEY.last))), m = C.readDonation(JSON.parse(memory[KEY.last]));
        if (d && d.finished && m && m.finished && d.finished > m.finished) { unsaved.delete(KEY.last); delete memory[KEY.last]; storageWorked(KEY.last, false); }
      } catch (e) { /* left as it is */ }
    }
    last = readLast();
    undo = null; say("");
    if (current === "home" || current === "donation") followPrices();   // a price changed in another window (written here before it is seen)
    seen = stored();
    // Another window erased that donation and started a new one: nothing chosen or typed for the old one goes into it.
    const other = Boolean(mine && don && !don.finished && don.started !== mine);
    // That donation is finished as it was (untouched, or its first change was undone in another window): it stays on
    // screen. Finished anew in another window, it is shown as a total, like any donation finished elsewhere.
    const still = Boolean(looking && don && don.finished && don.started === looking && don.finished === lookedAt);
    let lost = "", gone = "";
    if (picked) {                                       // the chosen item, as the list has it now
      const fresh = list.items.find((it) => it.id === picked.id && it.name === picked.name);
      if (fresh && don && (!don.finished || still) && !other) { picked = fresh; $("pick-price").textContent = C.formatMoney(fresh.cents) + " each"; }
      else {
        lost = picked.name;
        if (!fresh) gone = list.items.some((it) => it.id === picked.id) ? "“" + picked.name + "” was changed in the price list in another window. Choose it again."
          : "“" + picked.name + "” was deleted from the price list in another window. Choose another product.";
        picked = null;
      }
    }
    if (current === "home") renderHome();
    else if (current === "donation") {
      if (!don || (don.finished && mine && !looking && don.started !== mine)) { show("home"); homeNote = had ? "The donation was erased in another window." : "The donation was closed in another window."; renderHome(); }
      else if (don.finished && !still) {
        viewLast = false; shownAgain = true;
        show("finish");
        if (lost) { finishNote = "This donation was finished in another window. “" + lost + "” was chosen here but not added to it."; renderFinish(); }
      }
      else {
        renderLines();
        renderOpened();
        if (picked) showHave(); else backToSearch(!other);
        if (other) moved = "A new donation was started in another window. This screen now shows that donation.";
        else if (gone) moved = gone;
        else if (still && moved === CHANGED) moved = "";    // changed back there: it is finished as it was, and the line above the products says so
        if (moved) say(moved);                              // it stays through that window's next changes, until this one acts
      }
    } else if (current === "finish") {
      if (onShow && idOf(don) === onShow) {
        // it is the current donation (again): finished, its total stays; changed in another window, it is in progress
        viewLast = false;
        if (don.finished) { if (wasLast && finishNote === STARTED) finishNote = ""; renderFinish(); }
        else { show("donation"); moved = CHANGED; say(moved); }
      }
      else if (onShow && idOf(last) === onShow) {
        // it is the last donation (now): the total stays, for whoever is copying it into the log
        if (!wasLast && !finishNote) finishNote = STARTED;     // never in place of the note about a product that was not added
        viewLast = true;
        renderFinish();
      }
      else {
        // it is gone: erased, or a newer donation took its place as the last one. No other total is shown in its place.
        // (finished after it: a donation of another window, whose own could not be saved, may have been started before it)
        const newer = [don, last].some((d) => d && d.finished && shown && (d.started > shown.started || (shown.finished && d.finished > shown.finished)));
        viewLast = false;
        show("home");
        // a new donation started in another window in place of the finished one shown here, whose copy as the last one
        // could not be written there (the disk is full): it was not erased
        const replaced = !newer && shown && shown.finished && don && !don.finished && don.started !== hadDon && don.started > shown.finished;
        homeNote = newer ? "A newer donation was finished in another window. The total that was on this screen is no longer kept."
          : replaced ? "A new donation was started in another window. The total that was on this screen is no longer kept." : "The donation was erased in another window.";
        renderHome();
      }
    } else if (current === "admin" || current === "guide") {
      // what the line said (“click Undo below”) may no longer hold; an Undo that was offered here and is gone is said
      const hadUndo = !$("list-undo-row").hidden;
      said(""); renderAdmin();
      if (current === "guide") facts($("guide-computer"));    // "This computer" as it is now, on the screen and on paper
      if (hadUndo && $("list-undo-row").hidden) said("The price list was changed in another window, so “Undo” is no longer offered here.");
    }
    // A question asked on the donation screen goes with what it was about, answered "No": one about the chosen product
    // ("Is 30 correct?", "Finish without …?", "Leave without …?") when that product is no longer chosen, and any of them
    // ("Erase all entries?", "End this donation?") when this window is no longer on the donation. The screen says why.
    if ($("ask").open && from === "donation" && (current !== "donation" || ((adding || pending) && !picked))) {
      answer(false);
      // The question had the keyboard: it goes where the screen puts it. Twice: with the other window in front, Firefox
      // only takes the keyboard out of the closed question at the first call.
      const to = current === "finish" ? $("finish-title") : current === "donation" ? $(picked ? "qty" : "q") : null;
      if (to) { to.focus({ preventScroll: true }); if (document.activeElement !== to) to.focus({ preventScroll: true }); }
    }
    if (current === "signin") $("signin-admin-row").hidden = !load(KEY.auth);
    if (current === "login" && !signedIn && !load(KEY.auth)) show("signin");      // the password went: the administrators' way in goes with it
    if (current === "login") {
      const a = load(KEY.auth);
      if (!!a === !$("pw2-wrap").hidden || (lockedUntil > Date.now() && (a ? a.hash : "") !== waitHash)) renderLogin();   // another password chosen meanwhile: the wait ends here too
    }
    if (unlocked && !load(KEY.auth)) {                  // the password is gone under an open price list: it does not stay open
      closeDialogs();
      show("home");
      homeNote = "The price list was closed. The administrator password is no longer saved on this computer.";
      renderHome();
    }
  }
  window.addEventListener("storage", reread);
  window.addEventListener("focus", reread);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) reread(); });

  // ---- a forgotten password ----
  // #reset-password typed in the password box, or at the end of the file's address, clears the password and keeps
  // the list (the steps are in the administrator instructions and in the README).
  function resetAsked() {
    if (!C.isResetHash(location.hash) || !signedIn) return;      // before the sign-in, the words wait in the address
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { location.hash = ""; }
    askReset();
  }
  async function askReset(fromLogin) {
    closeDialogs();
    const stay = fromLogin === true && current === "login";     // typed in the password box: "No" leaves the administrator there
    if (!stay) show("home");
    if (!load(KEY.auth)) { show("home"); homeNote = "There is no password to clear."; renderHome(); return; }
    if (await ask({ title: "Clear the administrator password?", text: "The price list will be kept. The next person to open the price list will choose a new password.", yes: "Yes, clear it", no: "No, keep it", danger: true })) {
      drop(KEY.auth);
      show("home");
      homeNote = "The administrator password was cleared. The price list was kept.";
      renderHome();
    } else if (stay && current === "login") { $("pw").blur(); $("pw").focus(); }   // Chromium: after the question is closed by a mouse click, focus alone leaves the box marked but not taking keys
  }
  window.addEventListener("hashchange", resetAsked);

  // ---- start ----
  seen = stored();
  show("home");
  resetAsked();
  openVault();
})();
