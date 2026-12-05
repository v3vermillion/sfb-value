// Donation Inventory: the screens. The rules live in core.js (SFBCore).
(function () {
  "use strict";
  const C = window.SFBCore;
  const $ = (id) => document.getElementById(id);
  const KEY = { list: "sfbdi.list.v1", auth: "sfbdi.auth.v1", donation: "sfbdi.donation.v1" };

  // ---- storage: this browser on this computer; falls back to memory (with a warning) when it is blocked ----
  const memory = {};
  let storageOk = true;
  function load(key) {
    try { const v = localStorage.getItem(key); return v == null ? null : JSON.parse(v); }
    catch (e) { return key in memory ? JSON.parse(memory[key]) : null; }
  }
  function save(key, value) {
    const text = JSON.stringify(value);
    memory[key] = text;
    try { localStorage.setItem(key, text); } catch (e) { storageOk = false; $("storage-warning").hidden = false; }
  }
  function drop(key) { delete memory[key]; try { localStorage.removeItem(key); } catch (e) { /* nothing kept */ } }
  try { localStorage.setItem("sfbdi.probe", "1"); localStorage.removeItem("sfbdi.probe"); }
  catch (e) { storageOk = false; $("storage-warning").hidden = false; }

  // ---- state ----
  const original = JSON.parse($("default-list").textContent);
  function validList(v) {
    return v && Array.isArray(v.items) && v.items.every((it) => it && Number.isInteger(it.id) && typeof it.name === "string" && Number.isInteger(it.cents));
  }
  let list = load(KEY.list);
  if (!validList(list)) list = { items: original.items.slice(), changed: original.listDate };
  let lines = load(KEY.donation);
  if (!Array.isArray(lines) || !lines.every((l) => l && Number.isInteger(l.id) && typeof l.name === "string" && Number.isInteger(l.cents) && Number.isInteger(l.qty))) lines = [];
  let unlocked = false;       // the administrator area; never kept past this window
  let picked = null;          // the item chosen, waiting for its quantity
  let shown = [];             // the items listed under the search box, in order
  let active = 0;             // the highlighted one

  function today() {
    const d = new Date(), p = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }
  function longDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    if (!m) return "";
    return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  }
  function saveList() { list.changed = today(); save(KEY.list, list); }
  function saveLines() { if (lines.length) save(KEY.donation, lines); else drop(KEY.donation); }

  function el(tag, props, kids) {
    const n = document.createElement(tag);
    if (props) for (const k in props) { if (k === "class") n.className = props[k]; else if (k === "text") n.textContent = props[k]; else n.setAttribute(k, props[k]); }
    for (const kid of kids || []) n.appendChild(typeof kid === "string" ? document.createTextNode(kid) : kid);
    return n;
  }

  // ---- screens ----
  const screens = ["home", "donation", "finish", "login", "admin"];
  let current = "home";
  function show(name) {
    current = name;
    for (const s of screens) $("s-" + s).hidden = s !== name;
    $("home-btn").hidden = name === "home";
    if (name !== "admin") unlocked = false;
    window.scrollTo(0, 0);
    if (name === "home") renderHome();
    if (name === "donation") { renderLines(); backToSearch(false); }
    if (name === "finish") renderFinish();
    if (name === "login") renderLogin();
    if (name === "admin") { $("admin-q").value = ""; $("admin-status").textContent = ""; renderAdmin(); }
  }

  // ---- questions (Yes / No) ----
  let askDone = null;
  function ask(title, text, yes, no, danger) {
    $("ask-title").textContent = title;
    $("ask-text").textContent = text;
    $("ask-yes").textContent = yes;
    $("ask-no").textContent = no;
    $("ask-yes").className = (danger ? "danger" : "primary") + " big";
    return new Promise((resolve) => {
      askDone = resolve;
      $("ask").showModal();
      $("ask-no").focus();
    });
  }
  function answer(v) { const f = askDone; askDone = null; if ($("ask").open) $("ask").close(); if (f) f(v); }
  $("ask-yes").addEventListener("click", () => answer(true));
  $("ask-no").addEventListener("click", () => answer(false));
  $("ask").addEventListener("close", () => answer(false));

  // ---- home ----
  function renderHome() {
    const r = $("resume-btn");
    r.hidden = !lines.length;
    if (lines.length) r.textContent = "Continue the donation in progress (" + C.formatMoney(C.donationTotal(lines)) + ")";
    $("home-list-info").textContent = list.items.length + " items in the price list · last changed " + longDate(list.changed);
  }
  $("start-btn").addEventListener("click", async () => {
    if (lines.length && !(await ask("Start a new donation?", "A donation of " + C.formatMoney(C.donationTotal(lines)) + " is still in progress. Starting a new one clears it.", "Start new", "Keep it"))) return;
    lines = []; saveLines();
    show("donation");
  });
  $("resume-btn").addEventListener("click", () => show("donation"));
  $("home-btn").addEventListener("click", () => show("home"));

  // ---- donation: find the product ----
  function renderResults() {
    const box = $("results");
    box.textContent = "";
    const r = C.search(list.items, $("q").value);
    shown = r.starts.concat(r.words);
    if (active >= shown.length) active = 0;
    if (!shown.length) {
      box.appendChild(el("p", { class: "results-none", text: list.items.length ? "No product begins with “" + $("q").value.trim() + "”. Check the spelling, or press Clear." : "The price list is empty." }));
      return;
    }
    const row = (it, i) => {
      const b = el("button", { type: "button", class: "result" + (i === active ? " active" : ""), role: "option", "aria-selected": i === active ? "true" : "false", "data-i": String(i) },
        [el("span", { text: it.name }), el("span", { class: "price", text: C.formatMoney(it.cents) })]);
      box.appendChild(b);
    };
    if (!r.starts.length) box.appendChild(el("p", { class: "results-note", text: "No product begins with “" + $("q").value.trim() + "”. Products with that word:" }));
    r.starts.forEach((it, i) => row(it, i));
    if (r.starts.length && r.words.length) box.appendChild(el("p", { class: "results-note", text: "Other products with that word" }));
    r.words.forEach((it, i) => row(it, r.starts.length + i));
  }
  function moveActive(step) {
    if (!shown.length) return;
    active = (active + step + shown.length) % shown.length;
    renderResults();
    const a = $("results").querySelector(".active");
    if (a && a.scrollIntoView) a.scrollIntoView({ block: "nearest" });
  }
  function pick(it) {
    picked = it;
    $("find").hidden = true;
    $("pick").hidden = false;
    $("pick-name").textContent = it.name;
    $("pick-price").textContent = C.formatMoney(it.cents) + " each";
    $("qty-error").textContent = "";
    $("qty").value = "1";
    $("qty").focus();
    $("qty").select();
  }
  function backToSearch(keepText) {
    picked = null;
    $("pick").hidden = true;
    $("find").hidden = false;
    if (!keepText) { $("q").value = ""; active = 0; }
    renderResults();
    $("q").focus();
  }
  $("q").addEventListener("input", () => { active = 0; $("added").textContent = ""; renderResults(); });
  $("q").addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); moveActive(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); moveActive(-1); }
    else if (e.key === "Enter") { e.preventDefault(); if (shown[active]) pick(shown[active]); }
    else if (e.key === "Escape") { e.preventDefault(); backToSearch(false); }
  });
  $("q-clear").addEventListener("click", () => backToSearch(false));
  $("results").addEventListener("click", (e) => {
    const b = e.target.closest(".result");
    if (b) pick(shown[Number(b.getAttribute("data-i"))]);
  });

  // ---- donation: quantity and add ----
  $("pick-back").addEventListener("click", () => backToSearch(true));
  $("qty").addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); backToSearch(true); } });
  $("pick").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!picked) return;
    const item = picked, qty = C.parseQty($("qty").value);
    if (qty == null) {
      $("qty-error").textContent = "Enter a whole number, 1 or more.";
      $("qty").focus(); $("qty").select();
      return;
    }
    if (C.needsConfirm(qty) && !(await ask("Is " + qty + " correct?", "You entered a quantity of " + qty + " for " + item.name + ".", "Yes, add " + qty, "No, change it"))) {
      $("qty").focus(); $("qty").select();
      return;
    }
    lines = C.addLine(lines, item, qty);
    saveLines();
    renderLines();
    backToSearch(false);
    $("added").textContent = "Added " + qty + " × " + item.name + " (" + C.formatMoney(item.cents * qty) + ")";
  });

  // ---- donation: the lines and the running total ----
  function renderLines() {
    const body = $("lines").tBodies[0];
    body.textContent = "";
    for (const l of lines) {
      const minus = el("button", { type: "button", class: "secondary", "data-act": "minus", "data-id": String(l.id), "aria-label": "One less " + l.name, text: "−" });
      const plus = el("button", { type: "button", class: "secondary", "data-act": "plus", "data-id": String(l.id), "aria-label": "One more " + l.name, text: "+" });
      if (l.qty <= 1) minus.disabled = true;
      body.appendChild(el("tr", null, [
        el("td", { text: l.name }),
        el("td", { class: "num" }, [el("span", { class: "qty-ctl" }, [minus, el("span", { text: String(l.qty) }), plus])]),
        el("td", { class: "num", text: C.formatMoney(l.cents) }),
        el("td", { class: "num", text: C.formatMoney(C.lineTotal(l)) }),
        el("td", null, [el("button", { type: "button", class: "secondary small", "data-act": "remove", "data-id": String(l.id), "aria-label": "Remove " + l.name, text: "Remove" })]),
      ]));
    }
    $("lines").hidden = !lines.length;
    $("lines-empty").hidden = !!lines.length;
    $("running-total").textContent = C.formatMoney(C.donationTotal(lines));
    const n = C.donationCount(lines);
    $("running-count").textContent = n ? n + (n === 1 ? " item" : " items") : "";
  }
  $("lines").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    const id = Number(b.getAttribute("data-id")), l = lines.find((x) => x.id === id);
    if (!l) return;
    const act = b.getAttribute("data-act");
    if (act === "remove") lines = C.removeLine(lines, id);
    else if (act === "plus" && l.qty < C.MAX_QTY) lines = C.setLineQty(lines, id, l.qty + 1);
    else if (act === "minus" && l.qty > 1) lines = C.setLineQty(lines, id, l.qty - 1);
    saveLines();
    renderLines();
    $("added").textContent = "";
  });
  $("cancel-btn").addEventListener("click", async () => {
    if (lines.length && !(await ask("Cancel this donation?", "Everything added so far (" + C.formatMoney(C.donationTotal(lines)) + ") will be cleared.", "Cancel donation", "Keep going", true))) return;
    lines = []; saveLines();
    show("home");
  });
  $("finish-btn").addEventListener("click", async () => {
    if (!lines.length) {
      if (await ask("Nothing was added", "End this donation with no items?", "End it", "Keep going")) show("home");
      return;
    }
    show("finish");
  });

  // ---- finished ----
  function renderFinish() {
    $("finish-total").textContent = C.formatMoney(C.donationTotal(lines));
    const n = C.donationCount(lines);
    $("finish-count").textContent = n + (n === 1 ? " item" : " items");
    const body = $("finish-lines").tBodies[0];
    body.textContent = "";
    for (const l of lines) body.appendChild(el("tr", null, [el("td", { text: l.name }), el("td", { class: "num", text: String(l.qty) }), el("td", { class: "num", text: C.formatMoney(l.cents) }), el("td", { class: "num", text: C.formatMoney(C.lineTotal(l)) })]));
    $("again-btn").focus();
  }
  $("finish-back").addEventListener("click", () => show("donation"));
  $("again-btn").addEventListener("click", () => { lines = []; saveLines(); show("donation"); });
  $("finish-print").addEventListener("click", () => {
    const rows = lines.map((l) => [l.name, String(l.qty), C.formatMoney(l.cents), C.formatMoney(C.lineTotal(l))]);
    printTable("Donation", new Date().toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" }), ["Item", "Qty", "Each", "Total"], rows, [1, 2, 3],
      ["Donation total", String(C.donationCount(lines)), "", C.formatMoney(C.donationTotal(lines))]);
  });

  // ---- printing ----
  function printTable(title, sub, heads, rows, numCols, foot) {
    const area = $("print-area");
    area.textContent = "";
    const cell = (tag, text, i) => el(tag, numCols.includes(i) ? { class: "num", text } : { text });
    area.appendChild(el("h1", { text: "Strongsville Emergency Food Bank — " + title }));
    area.appendChild(el("p", { text: sub }));
    const t = el("table", null, [el("thead", null, [el("tr", null, heads.map((h, i) => cell("th", h, i)))]), el("tbody", null, rows.map((r) => el("tr", null, r.map((v, i) => cell("td", v, i)))))]);
    if (foot) t.appendChild(el("tfoot", null, [el("tr", null, foot.map((v, i) => cell("td", v, i)))]));
    area.appendChild(t);
    window.print();
  }

  // ---- administrator: sign in ----
  let wrong = 0, lockedUntil = 0;
  function renderLogin() {
    const first = !load(KEY.auth);
    $("login-title").textContent = first ? "Create the administrator password" : "Administrator";
    $("login-lead").textContent = first ? "The item list can only be changed with this password. Choose one now and keep it somewhere safe." : "Enter the administrator password to change or print the item list.";
    $("pw2-wrap").hidden = !first;
    $("login-submit").textContent = first ? "Save password and open the list" : "Open the item list";
    $("login-forgot").hidden = first;
    $("pw").value = ""; $("pw2").value = ""; $("login-error").textContent = "";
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
    const auth = load(KEY.auth), pw = $("pw").value;
    if (!auth) {
      const problem = C.passwordProblem(pw, $("pw2").value);
      if (problem) { $("login-error").textContent = problem; return; }
      save(KEY.auth, C.makeAuth(pw, newSalt()));
    } else {
      const wait = Math.ceil((lockedUntil - Date.now()) / 1000);
      if (wait > 0) { $("login-error").textContent = "Too many wrong tries. Wait " + wait + " seconds."; return; }
      if (!C.checkPassword(pw, auth)) {
        wrong++;
        if (wrong >= 5) { lockedUntil = Date.now() + 30000; wrong = 0; }
        $("login-error").textContent = "That password is not right.";
        $("pw").value = ""; $("pw").focus();
        return;
      }
      wrong = 0;
    }
    $("pw").value = ""; $("pw2").value = "";
    show("admin");
    unlocked = true;
  });

  // ---- administrator: the list ----
  function renderAdmin() {
    const body = $("admin-table").tBodies[0];
    body.textContent = "";
    const r = C.search(list.items, $("admin-q").value);
    for (const it of r.starts.concat(r.words)) {
      body.appendChild(el("tr", null, [
        el("td", { text: it.name }), el("td", { text: it.type || "" }), el("td", { text: it.group || "" }),
        el("td", { class: "num", text: C.formatMoney(it.cents) }), el("td", { text: it.store || "" }),
        el("td", null, [
          el("button", { type: "button", class: "secondary small", "data-act": "edit", "data-id": String(it.id), "aria-label": "Change " + it.name, text: "Change" }), " ",
          el("button", { type: "button", class: "danger small", "data-act": "delete", "data-id": String(it.id), "aria-label": "Delete " + it.name, text: "Delete" }),
        ]),
      ]));
    }
    $("admin-info").textContent = list.items.length + " items · last changed " + longDate(list.changed);
    const fill = (id, key) => {
      const dl = $(id); dl.textContent = "";
      for (const v of Array.from(new Set(list.items.map((it) => it[key]).filter(Boolean))).sort()) dl.appendChild(el("option", { value: v }));
    };
    fill("types", "type"); fill("groups", "group"); fill("stores", "store");
  }
  function said(text) { $("admin-status").textContent = text; }
  $("admin-q").addEventListener("input", renderAdmin);

  let editingId = -1;
  function openEdit(it) {
    editingId = it ? it.id : -1;
    $("edit-title").textContent = it ? "Change an item" : "Add an item";
    $("e-name").value = it ? it.name : "";
    $("e-price").value = it ? (it.cents / 100).toFixed(2) : "";
    $("e-type").value = it ? it.type || "" : "";
    $("e-group").value = it ? it.group || "" : "";
    $("e-store").value = it ? it.store || "" : "";
    $("e-name-error").textContent = ""; $("e-price-error").textContent = "";
    $("edit").showModal();
    $("e-name").focus();
  }
  $("item-add").addEventListener("click", () => { if (unlocked) openEdit(null); });
  $("edit-cancel").addEventListener("click", () => $("edit").close());
  $("edit-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!unlocked) return;
    const v = C.validateItem({ name: $("e-name").value, price: $("e-price").value, type: $("e-type").value, group: $("e-group").value, store: $("e-store").value }, list.items, editingId);
    $("e-name-error").textContent = (v.errors && v.errors.name) || "";
    $("e-price-error").textContent = (v.errors && v.errors.price) || "";
    if (v.errors) { $(v.errors.name ? "e-name" : "e-price").focus(); return; }
    if (editingId === -1) { list.items.push(Object.assign({ id: C.nextId(list.items) }, v.item)); said("Added " + v.item.name + "."); }
    else { list.items = list.items.map((it) => (it.id === editingId ? Object.assign({ id: it.id }, v.item) : it)); said("Saved " + v.item.name + "."); }
    saveList();
    $("edit").close();
    renderAdmin();
  });
  $("admin-table").addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b || !unlocked) return;
    const it = list.items.find((x) => x.id === Number(b.getAttribute("data-id")));
    if (!it) return;
    if (b.getAttribute("data-act") === "edit") { openEdit(it); return; }
    if (!(await ask("Delete this item?", it.name + " (" + C.formatMoney(it.cents) + ") will be removed from the list.", "Delete", "Keep it", true))) return;
    list.items = list.items.filter((x) => x.id !== it.id);
    saveList(); renderAdmin(); said("Deleted " + it.name + ".");
  });

  $("list-print").addEventListener("click", () => {
    const rows = C.sortItems(list.items).map((it) => [it.name, it.type || "", it.group || "", C.formatMoney(it.cents), it.store || ""]);
    printTable("Donation price list", list.items.length + " items · last changed " + longDate(list.changed), ["Description", "Type", "Group", "Price", "Store"], rows, [3]);
  });
  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = el("a", { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  $("list-csv").addEventListener("click", () => { download("SEFB-price-list-" + today() + ".csv", "﻿" + C.toCSV(list.items), "text/csv"); said("Saved the list as a spreadsheet file (look in Downloads)."); });
  $("list-backup").addEventListener("click", () => { download("SEFB-price-list-backup-" + today() + ".json", C.makeBackup(list.items, list.changed), "application/json"); said("Saved a backup file (look in Downloads)."); });
  $("list-restore").addEventListener("click", () => { if (unlocked) { $("restore-file").value = ""; $("restore-file").click(); } });
  $("restore-file").addEventListener("change", () => {
    const f = $("restore-file").files[0];
    if (!f || !unlocked) return;
    if (f.size > 2000000) { said("That file is too large to be a backup."); return; }
    const reader = new FileReader();
    reader.onload = async () => {
      const r = C.parseBackup(String(reader.result));
      if (r.error) { said(r.error); return; }
      if (!(await ask("Load this backup?", "The list on this computer (" + list.items.length + " items) will be replaced by the backup (" + r.items.length + " items).", "Replace the list", "Cancel", true))) return;
      list.items = r.items; saveList(); renderAdmin(); said("Loaded the backup: " + r.items.length + " items.");
    };
    reader.onerror = () => said("That file could not be read.");
    reader.readAsText(f);
  });
  $("list-reset").addEventListener("click", async () => {
    if (!unlocked) return;
    if (!(await ask("Put back the original list?", "Every change made on this computer will be lost. Save a backup first if unsure.", "Put it back", "Cancel", true))) return;
    list.items = original.items.slice(); saveList(); list.changed = original.listDate; save(KEY.list, list);
    renderAdmin(); said("The original list is back.");
  });
  $("admin-lock").addEventListener("click", () => show("home"));

  $("pw-change").addEventListener("click", () => {
    if (!unlocked) return;
    $("p-old").value = ""; $("p-new").value = ""; $("p-new2").value = ""; $("pwd-error").textContent = "";
    $("pwd").showModal(); $("p-old").focus();
  });
  $("pwd-cancel").addEventListener("click", () => $("pwd").close());
  $("pwd-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!unlocked) return;
    if (!C.checkPassword($("p-old").value, load(KEY.auth))) { $("pwd-error").textContent = "The current password is not right."; return; }
    const problem = C.passwordProblem($("p-new").value, $("p-new2").value);
    if (problem) { $("pwd-error").textContent = problem; return; }
    save(KEY.auth, C.makeAuth($("p-new").value, newSalt()));
    $("pwd").close(); said("The password was changed.");
  });

  // ---- start ----
  // The person who set this computer up can clear a forgotten password by opening the file with #reset-password
  // at the end of its address. The list is kept. (See the instructions.)
  async function resetAsked() {
    if (location.hash !== "#reset-password") return;
    history.replaceState(null, "", location.pathname + location.search);
    if (!load(KEY.auth)) return;
    show("home");
    if (await ask("Clear the administrator password?", "The item list is kept. The next person to open the item list chooses a new password.", "Clear it", "Cancel", true)) drop(KEY.auth);
  }
  window.addEventListener("hashchange", resetAsked);
  show("home");
  resetAsked();
})();
