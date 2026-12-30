#!/usr/bin/env node
/*
 * test-chat-export.mjs - "Export chat" on the page
 * (patches/community/add_feature_chat_export.nim -> js/chat_export_main.js +
 * js/chat_export_page.js; the formatter has its own harness,
 * test-chat-export-format.mjs).
 *
 *   A. the real main module in vm with the real chat page kit: both registration
 *      orders, on and off, hosts
 *   B. the compiled patch on a bundle-head fixture and on the pristine bundle
 *   C. the page half in headless Chromium on fake pages with both headers. Every
 *      fake says where its shape was measured; see baseline/CHAT_EXPORT_ANCHORS.md
 *   R. the same against upstream's own menu code from the pristine tree, with real keys and
 *      mouse events (../lib/real-menu-rig.mjs); skipped without the extract or Chromium
 *   D. only with --mutants: one mutant per guard, each has to fail a named check
 *
 * Exit codes follow the repo convention: 0 = PASS, 3 = SKIP, other = FAIL.
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import Module from "node:module";
import { findChromium, dumpDom, readProbe } from "../lib/theme-engine-harness.mjs";
import { findMenuCode, menuPage, startRig } from "../lib/real-menu-rig.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const at = (p) => join(ROOT, p);
const FILES = {
  main: "js/chat_export_main.js", page: "js/chat_export_page.js", format: "js/chat_export_format.js",
  kitMain: "js/chat_page_kit_main.js", kitPage: "js/chat_page_kit_page.js", guard: "js/sender_guard.js"
};
const PATCH_BIN = at("patches/community/add_feature_chat_export");
const PRISTINE = at("tmp/app.asar.contents/.vite/build/index.js");
const FIXTURE_DIR = at("scripts/tests/community/fixtures/chat-export");
const MARKER = "/*__CDB_CHAT_EXPORT__*/";
const PLACEHOLDER = "__CDB_CHAT_EXPORT_PAGE_SRC__";
const SKIP_EXIT = 3;

const missing = Object.values(FILES).filter((f) => !existsSync(at(f)));
if (missing.length) {
  console.log("  FAIL missing: " + missing.join(", ") + "\n\n0 passed, 1 failed");
  process.exit(1);
}
const SRC = Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, readFileSync(at(f), "utf8")]));

let pass = 0, fail = 0;
const skipped = [];
const ok = (c, name) => { if (c) { pass++; console.log("  PASS " + name); } else { fail++; console.log("  FAIL " + name); } };
const count = (s, part) => s.split(part).length - 1;
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const tmp = mkdtempSync(join(tmpdir(), "cdb-chat-export-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));

/** The page source as the patch puts it together; part B compares it with the real one. */
const pageSource = (page = SRC.page) => '(function (module) {\n"use strict";\n' + SRC.format + "\n" + page + "\n})();\n";

// ------------------------------------------------------------------ A. main module
const CHAT_URL = "https://claude.ai/chat/x";
function boot(o = {}) {
  const dir = mkdtempSync(join(tmp, "ud-"));
  const pages = [], app = {}, diags = [];
  let ready;
  const electron = {
    app: { getPath: () => dir, on: (ev, fn) => { app[ev] = fn; }, whenReady: () => new Promise((r) => { ready = r; }) },
    webContents: { getAllWebContents: () => pages.map((p) => p.wc) }
  };
  const readies = [];
  electron.app.whenReady = () => new Promise((r) => readies.push(r));
  ready = () => readies.forEach((r) => r());
  const sandbox = {
    require: (m) => (m === "electron" ? electron : Module.createRequire(import.meta.url)(m)),
    process: { platform: o.platform || "linux", env: {} }, setTimeout, clearTimeout
  };
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(SRC.guard, ctx);
  const feature = () => vm.runInContext(o.main || SRC.main, ctx), kit = () => vm.runInContext(SRC.kitMain, ctx);
  const t = { sandbox, diags, dir, ready: () => { sandbox.__cdbDiag = (l) => diags.push(String(l)); ready(); } };
  t.set = (v) => writeFileSync(join(dir, "claude-desktop-extra.json"), JSON.stringify(v === undefined ? {} : { chatExport: v }));
  if ("value" in o) t.set(o.value);
  if (o.kitFirst) { kit(); feature(); } else { feature(); kit(); }
  t.open = (url) => {
    const h = {}, p = { js: [], css: [], removed: [] };
    p.wc = {
      isDestroyed: () => false, getURL: () => url, on: (ev, fn) => { h[ev] = fn; },
      mainFrame: { url, executeJavaScript: (s) => { p.js.push(s); return Promise.resolve("started"); } },
      insertCSS: (c) => { p.css.push(c); return Promise.resolve("k" + p.css.length); },
      removeInsertedCSS: (k) => { p.removed.push(k); return Promise.resolve(); }
    };
    pages.push(p);
    if (app["web-contents-created"]) app["web-contents-created"]({}, p.wc);
    ["did-navigate", "dom-ready"].forEach((e) => h[e] && h[e]());
    p.runs = p.js.filter((s) => s.includes(PLACEHOLDER) && s.includes('k.apply("chat-export", {})')).length;
    return p;
  };
  return t;
}
async function mainPart(ok, main) {
  for (const kitFirst of [false, true]) {
    const t = boot({ kitFirst, value: true, main });
    const p = t.open(CHAT_URL);
    ok(p.runs === 2 && p.css.length === 1, `switch on, feature ${kitFirst ? "after" : "before"} the kit: page script and stylesheet reach the page`);
    t.ready(); await tick(20);
    ok(t.diags.filter((d) => d.startsWith("[chat-export]")).join() === "[chat-export] handed to the chat page kit" && !t.diags.some((d) => d.includes("refused")),
      `one log line about the registration, kept until the log exists (${kitFirst ? "after" : "before"} the kit)`);
    t.set(false);
    ok(t.sandbox.__cdbPageFeature.refresh("chat-export") === false, "refresh after switching off answers off");
    await tick();
    ok(p.removed.length === 1 && p.js.some((s) => s.includes('k.apply("chat-export", null)')), "switching off stops the page script and takes the stylesheet out");
  }
  for (const value of [undefined, false, "true", 1, {}, { enabled: true }]) {
    const p = boot({ value, main }).open(CHAT_URL);
    ok(p.js.length === 0 && p.css.length === 0, "nothing in the page with chatExport = " + JSON.stringify(value));
  }
  ok(boot({ value: true, main }).open("app://localhost/new").js.length === 0, "nothing in a 3P page (app://localhost)");
  const w = boot({ value: true, platform: "win32", main });
  ok(w.sandbox.__cdbPageFeatureQ === undefined, "win32: does not even register");
  ok(!/writeFile|ipcMain|console\./.test(main || SRC.main), "no config write, no IPC, no console in the main half");
}
console.log("\nA. Main module with the chat page kit");
await mainPart(ok);

// ------------------------------------------------------------------ B. compiled patch
console.log("\nB. Compiled patch");
if (!existsSync(PATCH_BIN)) {
  console.log("  SKIP patch binary not compiled: " + PATCH_BIN + " (cd patches && make)");
  skipped.push("patch-bin");
} else {
  const fixture = join(tmp, "index.js");
  const run = () => spawnSync(PATCH_BIN, [fixture], { encoding: "utf8" });
  const text = () => readFileSync(fixture, "utf8");
  writeFileSync(fixture, '"use strict";var upstream=1;');
  ok(run().status === 0, "applies on a bundle head");
  const once = text();
  ok(once.startsWith('"use strict";') && once.endsWith("var upstream=1;") && count(once, MARKER) === 1, "after the prologue, once, the rest untouched");
  const embedded = /\n    src: ("(?:[^"\\]|\\.)*"),/.exec(once);
  const page = embedded ? JSON.parse(embedded[1]) : "";
  ok(!once.includes(PLACEHOLDER) && page === pageSource(), "the embedded page source is formatter + page half in one closure (else: touch the .nim and make)");
  ok(count(page, SRC.format) === 1 && count(page, SRC.page) === 1 && page.indexOf(SRC.format) < page.indexOf(SRC.page) &&
    count(once, 'id: "chat-export"') === 1, "each of the three files is present once, the formatter before the page half");
  ok(spawnSync(process.execPath, ["--check", fixture]).status === 0, "the result passes node --check");
  ok(run().status === 0 && text() === once, "a second run changes nothing");
  const refuses = (s, what) => { writeFileSync(fixture, s); ok(run().status === 1 && text() === s, what); };
  refuses(once.replace("Reading the chat", "Loading the chat"), "a stale injection fails and writes nothing");
  refuses(once + once, "a double injection fails");
  refuses("var upstream=1;", 'a bundle without the "use strict" prologue fails and writes nothing');
  if (!existsSync(PRISTINE) || /__cdb/.test(readFileSync(PRISTINE, "latin1"))) console.log("  SKIP no pristine tmp/app.asar.contents");
  else {
    writeFileSync(fixture, readFileSync(PRISTINE));
    ok(run().status === 0 && run().status === 0 && count(text(), MARKER) === 1 && spawnSync(process.execPath, ["--check", fixture]).status === 0,
      "pristine bundle: applies once, idempotent, node --check");
  }
}

// ------------------------------------------------------------------ C. the page
const TITLE = 'Hostile "><img src=x onerror=window.__pwned=1> title';
const FAKES = `
var ORG = "11111111-2222-4333-8444-555555555555", ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", ID2 = "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee";
var $ = function (s, r) { return (r || document).querySelector(s); };
var $$ = function (s, r) { return Array.from((r || document).querySelectorAll(s)); };
var lines = [], said = [];
function ok(c, n) { lines.push((c ? "PASS " : "FAIL ") + n); }
function finish() { $("#out").textContent = lines.join("\\n"); }
window.onerror = function (m, s, l) { lines.push("FAIL uncaught: " + m + " @" + l); finish(); };
window.addEventListener("unhandledrejection", function (e) { lines.push("FAIL rejection: " + (e.reason && e.reason.stack)); finish(); });
["log", "info", "warn", "error", "debug"].forEach(function (k) { console[k] = function () { said.push(Array.from(arguments).join(" ")); }; });
window.cdbExtra = { diag: function (l) { said.push(l); return Promise.resolve(); } };
function warned(key) { return said.filter(function (w) { return w.indexOf("[cdb-chat-export] " + key + ":") === 0; }).length / 2; } // console and bridge
function wait(ms) { return new Promise(function (f) { setTimeout(f, ms); }); }
function route(p) { document.documentElement.setAttribute("data-cdb-test-path", p); }
function key(target, k, o) {
  var e = new KeyboardEvent("keydown", Object.assign({ key: k, bubbles: true, cancelable: true }, o));
  target.dispatchEvent(e); return e;
}
function hit(target) { target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); target.click(); }

// The exporter reads the clock: both sides of a comparison get the same one.
var RealDate = Date, FIXED = 1767000000000;
Date = class extends RealDate { constructor() { if (arguments.length) super(...arguments); else super(FIXED); } };

// Header. app: measured live 2026-12-30 in the desktop app 20.3155.2: the title button is in a
// DIV beside main[data-conv-id], nothing above it has the id. The box around both is ours.
// hub: measured live 2026-12-29 in a browser on one hub chat inside a project
// (measured in a browser): a HEADER inside main. bundled: read from code,
// c3547e30a-CiiioU5H.js (GE9 in session-title-split) of 20.3155.2.
function header(kind, id, title) {
  var label = "More options for " + title;
  var root = document.createElement("div");
  if (kind === "app") root.innerHTML = '<div data-pane><div data-testid="chat-header"><h2><button data-action="name">t</button></h2>' +
    '<button data-testid="chat-title-menu" data-action="title" aria-haspopup="menu" aria-expanded="false">...</button></div><main data-testid="chat-column"></main></div>';
  else root.innerHTML = kind === "hub" ?
    '<div data-engine="hub"><main data-testid="chat-column"><header role="toolbar" data-testid="chat-header"><div data-testid="chat-crumb">project</div>' +
    '<h2><button data-action="name">t</button></h2><button data-testid="chat-title-menu" data-action="title" aria-haspopup="menu" aria-expanded="false">...</button></header></main></div>' :
    '<div data-testid="session-title-split"><h2 data-title-menu-trigger="">t</h2><button data-testid="session-title-menu" aria-haspopup="menu" aria-expanded="false">...</button></div>';
  if (kind !== "bundled") $("main", root).setAttribute("data-conv-id", id);
  $("button[aria-haspopup]", root).setAttribute("aria-label", label);
  $("#root").appendChild(root);
  return { root: root, trigger: $("button[aria-haspopup]", root), label: label };
}
// Items and groups: ids measured live, their split into groups is approximate there.
var GROUPS = [["pin-session-trigger", "toggle-session-read-trigger", "rename-session-trigger"],
  ["move-into-project-trigger", "remove-from-project-trigger", "share-chat-trigger"], ["archive-session-trigger"], ["delete-session-trigger"]];
// The attributes of a row: the measured ones, and those upstream's row component sets beside
// them (read from code, UV in shared-frame-DZwuy5f1.js). "off-" / "aoff-" are disabled rows.
// One item as measured live: a font glyph for the icon, a Shortcut box only on items with a
// key. move-into-project opens a submenu (role and aria-haspopup from Base UI).
function itemHtml(id, i) {
  return '<div role="menuitem" class="cds-menu-row' + (/^a?off-/.test(id) ? " is-off" : /^delete/.test(id) ? " is-danger" : "") + '" style="order:0" data-testid="' + id + '" data-cds-icon-row="" data-cds-focus-by="pointer" tabindex="-1" id="base-ui-' + id + '"' +
    ' aria-keyshortcuts="z" data-cds-shortcut="z" data-cds-opens-dialog="" data-cds-focuses-nothing="" data-counted-row="x"' + (/^off-/.test(id) ? ' data-disabled=""' : "") + (/^aoff-/.test(id) ? ' aria-disabled="true"' : "") +
    (id === "move-into-project-trigger" ? ' aria-haspopup="menu" aria-expanded="false"' : "") + '><span><span data-cds="Icon" aria-hidden="true">\\ue001</span></span><span id="in-' + id + '" data-inner="1" aria-label="x">' + id + '</span>' +
    (/rename|remove-from/.test(id) ? '<span><span data-cds="Shortcut"><kbd>R</kbd></span></span>' : "") + '</div>';
}
// The open menu. Skeleton: measured live, as is "Escape on [role=menu] closes it and the
// focus returns to the trigger". Its keys: read from code, Base UI's list navigation (eG in
// vendor-frame-D-57CNVp.js): only registered items count; from an element in the popup that
// is none of them an arrow goes to the first or last item; an item's focus sets the
// position; the wrap is on. React listens on the portal container.
function openMenu(h, groups, o) {
  o = o || {};
  var portal = document.createElement("div"), m = { log: [], groups: groups || GROUPS };
  portal.setAttribute("data-base-ui-portal", "");
  portal.innerHTML = '<div data-cds-portal><div role="presentation"><div role="menu" tabindex="-1" data-open="" data-cds-overlay=""><div data-cds-sheet-scroll></div></div></div></div>';
  var menu = m.menu = $('[role="menu"]', portal), reg = [], pos = -1;
  m.portal = portal;
  if (o.label !== null) menu.setAttribute("aria-label", o.label || h.label);
  function light() { reg.forEach(function (n, i) { if (i === pos) n.setAttribute("data-highlighted", ""); else n.removeAttribute("data-highlighted"); }); }
  m.draw = function () {
    $("[data-cds-sheet-scroll]", menu).innerHTML = m.groups.map(function (g) { return '<div role="group">' + g.map(itemHtml).join("") + '</div>'; }).join('<div role="separator"></div>');
    reg = $$('[role="menuitem"]', menu); pos = -1;
    reg.forEach(function (n, i) { n.addEventListener("focus", function () { pos = i; light(); }); });
  };
  m.close = function () {
    if (!portal.isConnected) return;
    portal.remove(); h.trigger.setAttribute("aria-expanded", "false");
    setTimeout(function () { h.trigger.focus(); }, 20); // late, as an effect would
  };
  portal.addEventListener("click", function (e) { m.log.push("click"); });
  portal.addEventListener("keydown", function (e) {
    m.log.push(e.key);
    if (e.key === "Escape") return m.close();
    var a = document.activeElement, n = reg.length, step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (e.key === "Home") pos = 0; else if (e.key === "End") pos = n - 1; else if (!step) return;
    else if (menu.contains(a) && !reg.some(function (r) { return r.contains(a); })) pos = step > 0 ? 0 : n - 1;
    else pos = (pos + step + n) % n;
    e.preventDefault(); reg[pos].focus(); light();
  });
  m.draw();
  document.body.appendChild(portal);
  if (!o.late) h.trigger.setAttribute("aria-expanded", "true");
  menu.focus();
  return m;
}
function entry(m) { return $$("[data-cdb-chat-export]", m ? m.menu : document); }
function dialog() { return $("[data-cdb-chat-export-dialog]"); }
function control(name, value) { return $$('input[name="cdb-cx-' + name + '"]', dialog()).filter(function (i) { return !value || i.value === value; })[0]; }
function button(text) { return $$("button", dialog()).filter(function (b) { return b.textContent === text; })[0]; }
function errorText() { return $('[role="alert"]', dialog()).textContent; }
function clean() { $$("[data-base-ui-portal]").forEach(function (n) { n.remove(); }); $("#root").innerHTML = ""; }

// Network, downloads, page-wide listeners: recorders.
var reqs = [], answer, saves = [], revoked = [], blobs = {};
Object.defineProperty(document, "cookie", { configurable: true, get: function () { return cookie; } });
var cookie = "lastActiveOrg=" + ORG;
window.fetch = function (url, o) { reqs.push({ url: url, o: o }); return Promise.resolve().then(function () { return answer(); }); };
function gives(tree) { return function () { return { status: 200, json: function () { return Promise.resolve(tree); } }; }; }
function status(n) { return function () { return { status: n, json: function () { return Promise.reject(new SyntaxError("<html> secret body")); } }; }; }
// The text is kept beside the Blob: Blob.text() goes through the browser process, and virtual
// time runs away meanwhile.
window.Blob = class extends Blob { constructor(parts, o) { super(parts, o); this.kept = parts.join(""); } };
var create = URL.createObjectURL, revoke = URL.revokeObjectURL;
URL.createObjectURL = function (b) { var u = create.call(URL, b); blobs[u] = b; return u; };
URL.revokeObjectURL = function (u) { revoked.push(u); revoke.call(URL, u); };
var click = HTMLElement.prototype.click;
HTMLAnchorElement.prototype.click = function () { 
  saves.push({ name: this.download, url: this.href, blob: blobs[this.href], connected: this.isConnected });
  this.addEventListener("click", function (e) { e.preventDefault(); });
  this.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
};
var linkClicks = 0; document.addEventListener("click", function (e) { if (e.target.tagName === "A") linkClicks++; });
var listeners = 0, observers = 0;
var add = window.addEventListener, del = window.removeEventListener;
window.addEventListener = function (t) { if (t === "keydown") listeners++; return add.apply(window, arguments); };
window.removeEventListener = function (t) { if (t === "keydown") listeners--; return del.apply(window, arguments); };
var observe = MutationObserver.prototype.observe, disconnect = MutationObserver.prototype.disconnect;
MutationObserver.prototype.observe = function () { observers++; return observe.apply(this, arguments); };
MutationObserver.prototype.disconnect = function () { observers--; return disconnect.apply(this, arguments); };
`;
const SUITE = `
document.addEventListener("DOMContentLoaded", function () { setTimeout(async function () {
var k, x, m, h, d, e, F = (0, eval)("(function (module) {" + FORMAT + "; return chatExportFormat; })()");
var LOOK = 100, GIVEUP = 1600;
(0, eval)(KIT); k = window.__cdbChat;
(0, eval)(SRC);
ok(k.defined("chat-export") && observers === 0 && listeners === 0 && window.chatExportFormat === undefined, "the page source only defines the feature: no observer, no listener, no global");
// As Custom Shortcuts calls it; a refusal of the kit itself comes back whole.
function open() { var r = k.command("chat-export", "open"); return r.ok ? r.result : r; }
ok(open().reason === "off", "the command before the start: the kit says off");
function on() { return k.apply("chat-export", {}); }
function off() { return k.apply("chat-export", null); }
route("/chat/" + ID);
ok(on() === "started" && observers === 1 && listeners === 1, "started: one observer, one key listener");

// --- the entry, both headers
var kinds = { app: "desktop app header (measured live)", hub: "hub header in a browser (measured live)", bundled: "bundled header (read from code)" };
for (var kind in kinds) {
  clean(); h = header(kind, ID, TITLE);
  await wait(LOOK);
  m = openMenu(h); await wait(LOOK);
  e = entry(m)[0];
  ok(e && entry(m).length === 1 && e.previousElementSibling.dataset.testid === "share-chat-trigger", kinds[kind] + ": the entry appears once, after the share item");
  if (!e) { m.close(); continue; }
  hit(e); await wait(50);
  ok(!m.portal.isConnected && dialog() && dialog().open, kinds[kind] + ": a click closes the menu and opens the dialog");
  key(dialog(), "Escape"); await wait(50);
  ok(!dialog() && document.activeElement === h.trigger, kinds[kind] + ": the focus is back on the title button");
  x = open(); ok(x.opened && dialog(), kinds[kind] + ": the command opens it too"); key(dialog(), "Escape");
}
clean(); h = header("hub", ID, TITLE); m = openMenu(h); await wait(LOOK); e = entry(m)[0];
function names(n) { return Array.from(n.attributes).map(function (a) { return a.name; }).sort().join(); }
ok(e.getAttribute("role") === "menuitem" && names(e) === "aria-label,class,data-cdb-chat-export,data-cds-icon-row,role,style,tabindex" &&
  $$("*", e).filter(function (n) { return !n.closest("svg,[data-cdb-mark]"); }).every(function (n) { return names(n).split(",").every(function (a) { return ["", "class", "style", "data-cds", "aria-hidden"].indexOf(a) >= 0; }); }), "the entry looks like an item and has none of its identity: no other attribute on it or inside it");
ok(e.textContent === "\u2060Export chat" && !e.textContent.trimStart().toLowerCase().startsWith("e") && e.getAttribute("aria-label") === "Export chat" && $$("[data-cdb-mark]", e).length === 1 && $$('[data-cds="Icon"] svg', e).length === 1, "label, our own icon instead of the font glyph, one Extra mark; its text starts with a character no letter search finds");
x = $("[data-cdb-mark]", e); ok(x.getAttribute("aria-hidden") === "true" && !x.hasAttribute("role") && !x.hasAttribute("aria-label") && x.title, "the star is hidden from screen readers and keeps its tooltip");
document.body.appendChild(document.createElement("i")); openMenu(h, [["submenu-item"]], { label: "Move to project" }); await wait(LOOK);
ok(entry().length === 1 && entry(m).length === 1, "exactly one entry while a submenu opens beside it");
m.draw(); await wait(LOOK);
ok(entry(m).length === 1, "upstream draws its items again: the entry is back, once");
$('[data-testid="share-chat-trigger"]', m.menu).parentNode.innerHTML += ""; await wait(LOOK);
ok(entry(m).length === 1, "still one after a second redraw of its group");

// --- keyboard inside the menu
clean(); h = header("hub", ID, TITLE); m = openMenu(h); await wait(LOOK); e = entry(m)[0];
var item = function (id) { return $('[data-testid="' + id + '"]', m.menu); }, now = function () { return document.activeElement; };
key(m.menu, "ArrowDown"); ok(now() === item("pin-session-trigger"), "arrow keys: a step that does not touch the entry stays upstream's");
item("share-chat-trigger").focus(); m.log.length = 0; x = key(now(), "ArrowDown");
ok(now() === e && x.defaultPrevented && !m.log.length && e.hasAttribute("data-highlighted"), "ArrowDown from the item above reaches the entry, which is highlighted");
ok(getComputedStyle(item("share-chat-trigger")).backgroundColor === "rgba(0, 0, 0, 0)" && getComputedStyle(e).backgroundColor !== "rgba(0, 0, 0, 0)", "only the entry is lit, not the item upstream still counts as highlighted");
key(e, "ArrowDown"); ok(now() === item("archive-session-trigger") && !e.hasAttribute("data-highlighted"), "ArrowDown on the entry goes on to the item below, not back to the first");
key(now(), "ArrowDown"); ok(now() === item("delete-session-trigger"), "from there upstream's own steps go on");
item("archive-session-trigger").focus(); key(now(), "ArrowUp"); ok(now() === e, "ArrowUp from the item below reaches the entry");
key(e, "ArrowUp"); ok(now() === item("share-chat-trigger"), "ArrowUp on the entry goes to the item above");
e.focus(); key(e, "Home"); ok(now() === item("pin-session-trigger"), "Home on the entry"); e.focus(); key(e, "End"); ok(now() === item("delete-session-trigger"), "End on the entry");
item("share-chat-trigger").focus(); x = key(now(), "ArrowDown", { ctrlKey: true }); ok(now() !== e, "a key with Ctrl is not taken");
m.menu.focus(); e.dispatchEvent(new MouseEvent("mousemove", { bubbles: true })); ok(now() === e, "the pointer over the entry focuses it, as upstream's items do");
e.dispatchEvent(new MouseEvent("mouseleave")); ok(now() === m.menu, "leaving it gives the focus back to the menu");
item("share-chat-trigger").setAttribute("data-highlighted", "");
ok(getComputedStyle(item("share-chat-trigger")).backgroundColor === "rgba(0, 0, 0, 0)", "with the focus on the menu itself no item is lit");
item("share-chat-trigger").focus(); m.menu.focus(); ok(getComputedStyle(item("share-chat-trigger")).backgroundColor !== "rgba(0, 0, 0, 0)", "unless the pointer never was on the entry: then the highlight is upstream's business");
item("rename-session-trigger").focus(); ok(getComputedStyle(now()).backgroundColor !== "rgba(0, 0, 0, 0)", "upstream's own highlight is otherwise untouched"); e.dispatchEvent(new MouseEvent("mouseleave")); ok(now() === item("rename-session-trigger"), "leaving the entry without its focus moves nothing");
$("textarea.composer") || $("#root").insertAdjacentHTML("beforeend", '<textarea class="composer"></textarea>');
$("textarea.composer").focus(); x = ["ArrowUp", "ArrowDown", "Home", "End", "Enter"].map(function (q) { return key(now(), q).defaultPrevented; }); ok(x.indexOf(true) < 0, "keys typed outside the open menu are not taken");
m.groups = [["share-chat-trigger"]]; m.draw(); await wait(LOOK); $("textarea.composer").focus(); x = key(now(), "ArrowUp"); ok(!x.defaultPrevented && now().tagName === "TEXTAREA", "nor when the entry is the last row"); m.menu.focus(); key(now(), "ArrowUp"); ok(now() === entry(m)[0], "from the menu itself ArrowUp reaches an entry that is the last row");
for (var kk of ["Enter", " "]) {
  if (!m.portal.isConnected) { m = openMenu(h); await wait(LOOK); }
  e = entry(m)[0]; e.focus(); m.log.length = 0; x = key(e, kk);
  ok(x.defaultPrevented && m.log.join() === "Escape" && !m.portal.isConnected && dialog(), (kk === " " ? "Space" : kk) + " on the entry: upstream's menu sees only an Escape, the dialog opens");
  await wait(50); ok(dialog().contains(now()), "the menu's late return of the focus does not get out of the dialog (" + (kk === " " ? "Space" : kk) + ")");
  key(dialog(), "Escape");
}
m = openMenu(h); await wait(LOOK); m.log.length = 0; hit(entry(m)[0]);
ok(m.log.join() === "Escape", "a click on the entry does not reach upstream's menu"); key(dialog(), "Escape");
await wait(50); m = openMenu(h); await wait(LOOK); e = entry(m)[0]; e.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 })); ok(!dialog(), "a release right after the menu came is the click that opened it");
await wait(250); e.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 2 })); ok(!dialog(), "a release of another button does nothing"); e.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); e.dispatchEvent(new MouseEvent("mouseup", { bubbles: true })); ok(!dialog(), "a press on the entry waits for its click");
e.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 })); ok(dialog() && !m.portal.isConnected, "press on the title button, drag to the entry, release: the dialog opens"); key(dialog(), "Escape"); await wait(50);

// --- other places in the menu
clean(); h = header("hub", ID, TITLE);
m = openMenu(h, [GROUPS[0], ["rename-session-trigger", "move-into-project-trigger"], ["delete-session-trigger"]]); await wait(LOOK); e = entry(m)[0];
ok(e && e.previousElementSibling.dataset.testid === "move-into-project-trigger" && !e.nextElementSibling, "no share item: the entry ends the group before the one with the delete item");
ok(!e.hasAttribute("aria-haspopup") && !$$("kbd", e).length && e.textContent === "\u2060Export chat", "it is no copy of a submenu opener and has no shortcut hint");
for (var dis of ["off-row", "aoff-row"]) {
  clean(); h = header("hub", ID, TITLE); m = openMenu(h, [["pin-session-trigger"], [dis], ["delete-session-trigger"]]); await wait(LOOK); e = entry(m)[0];
  ok(e && e.previousElementSibling.dataset.testid === dis && !e.classList.contains("is-off"), "a disabled row is no model: " + dis);
}
clean(); h = header("hub", ID, TITLE); m = openMenu(h, null, { late: true }); await wait(400);
ok(!entry(m).length, "(the title button is not expanded yet)"); h.trigger.setAttribute("aria-expanded", "true"); await wait(GIVEUP);
ok(entry(m).length === 1 && !said.length, "a title button that turns expanded later is still found, without a warning");
clean(); h = header("hub", ID, TITLE); x = openMenu(h, [["star-chat-trigger"], ["delete-chat-trigger"]], { label: "More options for another", late: true }); await wait(GIVEUP);
ok(!entry().length && !said.length, "another menu (sidebar row) is left alone, without a warning");
m = openMenu(h); await wait(LOOK);
ok(entry(m).length === 1 && !entry(x).length, "with two menus open only the one of the title button gets the entry");

// --- stay away
clean(); route("/epitaxy/local_1"); h = header("bundled", ID, TITLE); m = openMenu(h); await wait(GIVEUP);
ok(!entry().length && !said.length, "Code tab: no entry, no warning");
route("/task/x"); m.draw(); await wait(GIVEUP); ok(!entry().length && !said.length, "a Cowork task: no entry, no warning");
route("/chat/" + ID);
clean(); h = header("hub", ID, TITLE); m = openMenu(h, [GROUPS[0], ["archive-session-trigger"]]); await wait(GIVEUP);
ok(!entry().length && warned("items") === 1, "neither the share item nor a delete group: no entry, one warning");
m.close(); await wait(50); m = openMenu(h, [["delete-session-trigger"]]); await wait(GIVEUP); ok(!entry().length && warned("items") === 1, "no group before the delete item: no entry, no second warning");
m.close(); await wait(50); m = openMenu(h, [["off-row"], ["delete-session-trigger"]]); await wait(GIVEUP); ok(!entry().length, "only a disabled and the delete row to copy: no entry");
clean(); h = header("hub", ID, TITLE); m = openMenu(h, null, { label: "Something else" }); await wait(GIVEUP); ok(!entry().length && warned("menu") === 1, "no menu with the label of the title button: one warning");
clean(); m = openMenu({ trigger: document.createElement("button"), label: "x" }); await wait(GIVEUP); ok(!entry().length && warned("trigger") === 1, "a title menu, but no known title button: one warning");

// --- does the page say for certain which chat it is? data-conv-id: live on one chat only
var notice = function () { var n = $("[data-cdb-chat-notice]"); return n ? n.textContent : ""; };
clean(); h = header("hub", ID2, TITLE); m = openMenu(h); await wait(GIVEUP);
ok(!entry().length && warned("pane") === 1, "one title button in a pane that names another chat than the address: no entry, one warning");
m.close(); await wait(50); x = open(); ok(x.opened === false && x.reason === "unclear-chat" && !dialog() && /not clear which chat/.test(notice()), "nor does the command guess: a refusal and a sentence");
$("main").setAttribute("data-conv-id", "draft"); m = openMenu(h); await wait(LOOK); ok(entry(m).length === 1, "a pane id that is no uuid counts as none: the address"); m.close(); await wait(50);
$("main").setAttribute("data-conv-id", ID.toUpperCase()); m = openMenu(h); await wait(LOOK); ok(entry(m).length === 1, "the same id in capitals is the same chat");
$("main").setAttribute("data-conv-id", ID2); hit(entry(m)[0]); await wait(50); ok(!dialog() && !m.portal.isConnected && /not clear which chat/.test(notice()), "the page moved on while the menu was open: a sentence instead of the dialog");
$("main").removeAttribute("data-conv-id"); x = header("hub", ID2, "hidden"); x.root.style.display = "none"; m = openMenu(h); await wait(LOOK); ok(entry(m).length === 1, "a title button on a hidden page does not count as a second chat");

// The desktop app: the id is beside the title button. The first case is the measured one
// (desktop app 20.3155.2, 2026-12-30, one chat); the others are what must not become a wrong chat.
clean(); h = header("app", ID, TITLE); m = openMenu(h); await wait(LOOK); ok(entry(m).length === 1, "app, one chat, as measured: the entry is there"); m.close(); await wait(50);
// Right after a change of chat the column still names the old one (seen 0 and 0.15 s after it, current at
// 0.4 s: measured in the desktop app on 2026-12-30, 15 changes).
$("main").setAttribute("data-conv-id", ID2); m = openMenu(h); await wait(LOOK); ok(!entry().length, "app, right after a change of chat: not while the column names the old chat"); await wait(300); $("main").setAttribute("data-conv-id", ID); await wait(GIVEUP);
ok(entry(m).length === 1, "app, right after a change of chat: the entry comes once the column has caught up, in the same menu"); m.close(); await wait(50);
$("main").setAttribute("data-conv-id", ID2); m = openMenu(h); await wait(GIVEUP); ok(!entry().length && open().reason === "unclear-chat", "app, the column beside the title names another chat than the address: no entry, the command refuses"); m.close(); await wait(50);
$("main").setAttribute("data-conv-id", ID); $("main").insertAdjacentHTML("beforeend", '<div data-conv-id="' + ID2 + '">quoted</div>'); m = openMenu(h); await wait(LOOK); ok(entry(m).length === 1, "app, another chat shown inside this one changes nothing"); m.close(); await wait(50);
$("main").insertAdjacentHTML("afterend", '<main data-conv-id="' + ID2 + '">two</main>'); m = openMenu(h); await wait(GIVEUP); ok(!entry().length, "app, one title button and two columns beside it: no entry"); m.close(); await wait(50);
clean(); h = header("app", ID, TITLE); h.root.style.display = "none"; h = header("app", ID2, "two"); m = openMenu(h); await wait(GIVEUP); ok(!entry().length, "app, only the other chat's title button is visible: no entry"); m.close(); await wait(50);

// --- two chats on screen: one address
// Never measured live. Each case: the ids beside the two titles, then which title gets an entry.
async function split(how) {
  var out = [];
  for (var i = 0; i < 2; i++) { m = openMenu(how[i]); await wait(GIVEUP); out.push(entry(m).length); m.close(); await wait(50); }
  return out.join();
}
clean(); var s1 = header("app", ID, "one"), s2 = header("app", ID2, "two"), mains = $$("main");
ok(await split([s1, s2]) === "1,1", "split view, each title beside its own column: both get an entry");
mains[1].removeAttribute("data-conv-id"); ok(await split([s1, s2]) === "1,0", "split view, one column without an id: only the other title gets an entry");
mains[1].setAttribute("data-conv-id", ID); ok(await split([s1, s2]) === "0,0", "split view, both columns name the same chat: no entry");
mains[0].setAttribute("data-conv-id", "cccccccc-bbbb-4ccc-8ddd-eeeeeeeeeeee"); mains[1].setAttribute("data-conv-id", ID2); ok(await split([s1, s2]) === "0,0", "split view, neither column names the chat of the address: no entry");
mains[0].removeAttribute("data-conv-id"); mains[0].innerHTML = '<div data-conv-id="' + ID + '">quoted</div>'; ok(await split([s1, s2]) === "0,0", "split view, a column without an id that shows another chat inside: no entry");
mains.forEach(function (n) { n.removeAttribute("data-conv-id"); n.innerHTML = ""; }); x = document.createElement("div"); x.setAttribute("data-conv-id", ID); $("#root").appendChild(x); x.appendChild(s1.root); x.appendChild(s2.root);
ok(await split([s1, s2]) === "0,0", "split view, one box with an id around both titles: no entry");
clean(); h = header("hub", ID, TITLE); var h2 = header("hub", ID2, "two");
$$("main").forEach(function (n) { n.insertAdjacentHTML("beforeend", '<div role="feed"><textarea></textarea></div>'); });
answer = gives(TREES.linear); reqs.length = 0;
m = openMenu(h2); await wait(LOOK); hit(entry(m)[0]); hit(button("Export")); await wait(50);
ok(reqs.length === 1 && reqs[0].url.indexOf(ID2) > 0, "split view: the entry exports the chat whose menu it is in, not the one in the address");
$$("textarea")[1].focus(); open(); hit(button("Export")); await wait(50); ok(reqs[1].url.indexOf(ID2) > 0, "split view: the command takes the pane with the focus");
clean(); header("app", ID, TITLE); h2 = header("app", ID2, "two"); await wait(LOOK); reqs.length = 0;
m = openMenu(h2); await wait(LOOK); if (entry(m)[0]) { hit(entry(m)[0]); hit(button("Export")); await wait(50); } else m.close();
ok(reqs.length === 1 && reqs[0].url.indexOf(ID2) > 0, "split view, id beside the title button (inferred, not seen live): the entry exports the chat of its own pane");
answer = gives(TREES.linear); $$("main")[1].removeAttribute("data-conv-id"); m = openMenu(h2); await wait(GIVEUP); ok(!entry().length, "split view, one pane without an id: it does not get the other one's"); m.close(); await wait(50);
x = header("app", ID, "hidden"); x.root.style.display = "none"; h2.root.appendChild(x.root);
m = openMenu(h2); await wait(GIVEUP); ok(!entry().length, "split view, the only id nearby is on a hidden page: no entry"); m.close(); await wait(50); x.root.remove(); $$("main")[1].setAttribute("data-conv-id", ID2);
$("[data-pane]", h2.root).insertAdjacentHTML("beforeend", '<main data-conv-id="' + ID + '">x</main>'); m = openMenu(h2); await wait(GIVEUP); ok(!entry().length, "split view, both ids in the title button's own box: no entry"); m.close(); await wait(50); $("[data-pane]", h2.root).lastChild.remove();
x = document.createElement("div"); $("#root").insertBefore(x, $("#root").firstChild); $$("[data-pane]").forEach(function (n) { while (n.firstChild) x.appendChild(n.firstChild); });
m = openMenu(h2); await wait(GIVEUP); ok(!entry().length, "split view, nothing says which id belongs to which title button: no entry"); m.close(); await wait(50);
clean(); h = header("hub", ID, TITLE); h2 = header("hub", ID2, "two"); $$("main").forEach(function (n) { n.insertAdjacentHTML("beforeend", '<div role="feed"><textarea></textarea></div>'); });
$$("main").forEach(function (n) { n.removeAttribute("data-conv-id"); });
m = openMenu(h2); await wait(GIVEUP); ok(!entry().length && warned("pane") === 1, "split view, panes without an id: no entry");
m.close(); await wait(50); x = open(); ok(x.opened === false && x.reason === "two-chats" && !dialog() && /Two chats are open/.test(notice()), "split view, panes without an id: the command refuses rather than guess, and says so");
$$("main").forEach(function (n) { n.setAttribute("data-conv-id", "draft"); }); ok(open().reason === "two-chats", "split view, pane ids that are no uuid: refused");

// --- the dialog
clean(); h = header("hub", ID, TITLE); localStorage.clear(); h.trigger.focus();
var late = 0; add.call(window, "keydown", function () { late++; }, true);
var pageKeys = 0; document.addEventListener("keydown", function () { pageKeys++; }, true);
x = open(); d = dialog();
ok(JSON.stringify(x) === '{"opened":true}' && d.open && d.parentNode === document.body, "command open: answers {opened: true}, the dialog is on the body");
ok(d.getAttribute("role") === "dialog" && d.getAttribute("aria-modal") === "true" && document.getElementById(d.getAttribute("aria-labelledby")).textContent === "Export chat" && /^Only reads this chat\\. Nothing is changed on your account\\.$/.test(document.getElementById(d.getAttribute("aria-describedby")).textContent), "role, aria-modal, name and the line of help");
ok($('[role="radiogroup"]', d) && $$('input[type="radio"]', d).length === 3 && now() === control("format", "markdown") && now().checked, "the focus is on the chosen format; Markdown is the default");
ok(!control("allVersions").checked && !control("thinking").checked && !control("tools").checked, "all options are off by default");
h.trigger.focus(); ok(d.contains(now()), "nothing outside the dialog can take the focus");
button("Export").focus(); x = key(now(), "Tab"); ok(x.defaultPrevented && now() === control("format", "markdown"), "Tab on the last control goes to the first");
x = key(now(), "Tab", { shiftKey: true }); ok(x.defaultPrevented && now() === button("Export"), "Shift+Tab on the first control goes to the last");
x = key(now(), "Tab", { shiftKey: true }); ok(!x.defaultPrevented, "Tab in between stays the browser's");
now().blur(); key(document.body, "Tab"); ok(now() === control("format", "markdown"), "Tab without a focus enters the dialog");
key(now(), "k", { ctrlKey: true }); ok(pageKeys === 0 && late === 0, "the page's own shortcuts do not see keys typed in the dialog, on window neither when added after ours");
x = document.createElement("dialog"); x.innerHTML = "<input>"; document.body.appendChild(x); x.showModal(); e = key(x.firstChild, "Tab"); var esc = key(x.firstChild, "Escape");
ok(!e.defaultPrevented && !esc.defaultPrevented && dialog() === d && pageKeys === 2, "a dialog of the page above ours keeps its keys"); x.close(); x.remove(); pageKeys = 0;
x = key(button("Export"), "Enter", { repeat: true }); ok(x.defaultPrevented, "a key held down since the menu presses no button");
d.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); d.click(); ok(!dialog() && now() === h.trigger, "a click on the backdrop closes it, the focus returns to where it was");
open(); d = dialog(); $("h2", d).dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); d.click(); ok(dialog() === d, "a press inside that is released on the backdrop does not close it");
d.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, detail: 2 })); d.click(); ok(dialog() === d, "the second press of a double click on the entry does not close it");
hit($(".cdb-cx-panel", d)); ok(dialog() === d, "a click inside does not close it");
open(); ok($$("[data-cdb-chat-export-dialog]").length === 1 && dialog() === d, "a second open keeps the one dialog");
hit(button("Cancel")); ok(!dialog() && now() === h.trigger, "Cancel closes it");
open(); ok(dialog().dispatchEvent(new Event("cancel", { cancelable: true })) === false && !dialog(), "the browser's own close request closes it");
h.trigger.focus(); open(); dialog().remove(); document.activeElement.blur(); pageKeys = 0; x = key(document.body, "x"); ok(pageKeys === 1 && !x.defaultPrevented, "a dialog that somebody else removed swallows no key");
open(); dialog().remove(); $("#root").insertAdjacentHTML("beforeend", "<input class=other>"); $(".other").focus(); key(now(), "x"); ok(now().className === "other", "nor does it take the focus from where the user is"); open(); ok(dialog() && dialog().open, "and the next open works"); key(dialog(), "Escape");
x = HTMLDialogElement.prototype.showModal; HTMLDialogElement.prototype.showModal = function () { throw new Error(TITLE); }; e = open(); HTMLDialogElement.prototype.showModal = x; pageKeys = 0; key(document.body, "x");
ok(e.opened === false && e.reason === "failed" && !dialog() && pageKeys === 1 && warned("dialog") === 1 && /could not be opened/.test(notice()), "a dialog that cannot be shown: gone, no key swallowed, a notice, a refusal"); open(); key(dialog(), "Escape"); h.trigger.focus();
x = h.trigger; m = openMenu(h); await wait(LOOK); hit(entry(m)[0]); h.root.remove(); h = header("hub", ID, TITLE); key(dialog(), "Escape"); ok(now() === h.trigger, "a title button that was drawn again meanwhile gets the focus");
m = openMenu(h); await wait(LOOK); open(); await wait(50); ok(!m.portal.isConnected && dialog(), "the command closes an open title menu first"); key(dialog(), "Escape"); ok(now() === h.trigger, "and returns to the title button");
open(); hit(control("format", "json"));
ok(control("thinking").disabled && control("tools").disabled && !control("allVersions").disabled && $("#cdb-cx-hint").textContent === "JSON always includes thinking and tool calls" && !$("#cdb-cx-hint").hidden && control("tools").getAttribute("aria-describedby") === "cdb-cx-hint", "JSON: thinking and tool calls are off limits, with the hint");
hit(control("format", "html")); ok(!control("thinking").disabled && $("#cdb-cx-hint").hidden && !control("tools").hasAttribute("aria-describedby"), "another format gives them back"); key(dialog(), "Escape");

// --- the export: what is saved equals the formatter's own output
async function same(name, o) {
  answer = gives(TREES[name]); saves.length = 0; reqs.length = 0;
  open(); hit(control("format", o.format));
  ["allVersions", "thinking", "tools"].forEach(function (n) { if (control(n).checked !== o[n]) { control(n).disabled ? (control(n).checked = o[n]) : hit(control(n)); } });
  hit(button("Export")); await wait(50);
  var want = F.formatChatExport(TREES[name], o), got = saves[0];
  return saves.length === 1 && got.connected && got.name === want.fileName && got.blob.type === want.mime && got.blob.kept === want.text && got.blob.size === new TextEncoder().encode(want.text).length;
}
function o(f, a, t, c) { return { format: f, allVersions: a, thinking: t, tools: c }; }
open(); ok(["status", "alert"].every(function (q) { var n = $('[role="' + q + '"]', dialog()); return !n.textContent && getComputedStyle(n).display !== "none" && !n.offsetHeight; }), "the empty message regions stay known to a screen reader and take no room"); key(dialog(), "Escape");
for (var c of [["linear", o("markdown", false, false, false)], ["retry", o("html", true, false, false)], ["branches", o("markdown", true, false, false)], ["blocks", o("markdown", false, true, true)], ["blocks", o("html", false, true, false)], ["branches", o("html", true, false, true)], ["attachments", o("html", false, false, false)], ["blocks", o("json", false, true, true)], ["branches", o("json", true, false, false)]]) {
  x = await same(c[0], c[1]);
  ok(x && !dialog() && notice() === "Chat ready to save", "export " + c[0] + " " + JSON.stringify(c[1]) + ": name, type and text are the formatter's; dialog closed, notice shown");
  ok(localStorage.getItem("cdb-chat-export") === JSON.stringify(c[1]) && (open(), control("format", c[1].format).checked && control("allVersions").checked === c[1].allVersions && control("thinking").checked === c[1].thinking && control("tools").checked === c[1].tools), "the choice is remembered"); key(dialog(), "Escape");
}
ok(reqs[0].url.indexOf("/api/organizations/" + ORG + "/chat_conversations/" + ID + "?") === 0 && !(reqs[0].o && reqs[0].o.method) && reqs.length === 1, "one request, a plain GET for this chat");
ok(!$$("a").length && linkClicks === 0, "the download link is gone and its click was not the page's");
ok(revoked.length === 0, "the object URL is not revoked at once"); x = saves[0].url; await wait(61000); ok(revoked.indexOf(x) >= 0, "it is revoked later");
for (var bad of ["{", "null", "7", '{"format":"exe","allVersions":true,"thinking":true,"tools":true}', '{"format":"__proto__","allVersions":true,"thinking":true,"tools":true}', '{"format":"html","allVersions":"yes","thinking":true,"tools":true}', '{"format":"html"}']) {
  localStorage.setItem("cdb-chat-export", bad); try { open(); } catch (err) {}
  ok(dialog() && control("format", "markdown").checked && !control("allVersions").checked && !control("thinking").checked, "a broken stored value means the defaults: " + bad); key(dialog() || document.body, "Escape");
}
localStorage.clear();

// --- notes: chat-derived text
x = await same("files", o("markdown", false, false, false)); ok(x && dialog() && $$("li", dialog()).length === 4 && $$("li", dialog())[0].textContent.indexOf("Include tool calls") > 0, "a file whose text is not in the chat data is named in the notes, with the option that shows the change"); key(dialog(), "Escape");
x = await same("hostile", o("markdown", false, true, true)); var want = F.formatChatExport(TREES.hostile, o("markdown", false, true, true)).stats.warnings; d = dialog();
ok(x && want.length > 1 && d && $('[role="status"]', d).textContent === "Chat ready to save, with " + want.length + " notes", "with notes the dialog stays and says how many");
ok($("details", d).open && JSON.stringify($$("li", d).map(function (n) { return n.textContent; })) === JSON.stringify(want) && !$$("li *", d).length, "the notes are listed as text, word for word");
ok(!$$("a").length, "no download link is left in the dialog");
ok(now() === button("Close") && !button("Export") && !$("input", d), "only Close is left, with the focus"); hit(button("Close")); ok(!dialog() && notice() === "Chat ready to save, with " + want.length + " notes", "closing it leaves the notice");
x = await same("markup", o("markdown", false, true, true)); ok($$("li", dialog()).some(function (n) { return n.textContent.indexOf("<img") >= 0; }) && !$$("li *", dialog()).length, "a note that holds markup is shown as text"); key(dialog(), "Escape");
x = await same("many", o("markdown", false, true, true)); ok(/with 60 notes$/.test($('[role="status"]', dialog()).textContent), "a shortened list of notes is counted in full"); key(dialog(), "Escape");
x = await same("one", o("markdown", false, true, true)); ok(/with 1 note$/.test($('[role="status"]', dialog()).textContent), "one note"); key(dialog(), "Escape");

// --- a reply that is still being written (row attributes as measured live, see test-chat-page-kit.mjs)
var EARLY = "A reply was still being written. The file holds what claude.ai had at that moment.";
async function during(attrs) { $$('[role="feed"]').forEach(function (n) { n.remove(); }); $("main").insertAdjacentHTML("beforeend", '<div role="feed"><div data-testid="assistant-message" data-turn-key="t-hub-reply" ' + attrs + '>text</div></div>'); return same("linear", o("markdown", false, false, false)); }
x = await during('data-is-streaming="true" data-busy=""'); ok(x && dialog() && $$("li", dialog()).map(function (n) { return n.textContent; }).join() === EARLY && /with 1 note$/.test($('[role="status"]', dialog()).textContent), "exported while a reply is being written: a note says so"); key(dialog(), "Escape");
answer = gives(TREES.many); open(); hit(control("format", "markdown")); hit(button("Export")); $("[data-is-streaming]").setAttribute("data-is-streaming", "false"); $("[data-busy]").removeAttribute("data-busy"); await wait(50); ok(/with 61 notes$/.test($('[role="status"]', dialog()).textContent), "it is read before the fetch and counted with the others"); key(dialog(), "Escape");
x = await during('data-is-streaming="false"'); ok(x && !dialog(), "a finished reply: no note"); x = await during(""); ok(x && !dialog(), "a reply that does not tell: no note"); $('[role="feed"]').remove();

// --- failures: a sentence in the dialog, never a silent close
var go2;
async function failing(how, re, what, format) {
  answer = how; saves.length = 0; open(); hit(control("format", format || "markdown")); hit(button("Export")); await wait(50);
  ok(dialog() && re.test(errorText()) && !saves.length && button("Export") && !button("Export").hasAttribute("aria-disabled") && !control("format", "html").disabled && now() === button("Export"), what);
}
await failing(status(413), /too large/, "413: too large"); answer = gives(TREES.linear); hit(button("Export")); await wait(50); ok(!dialog() && saves.length === 1, "after a failure a second try works");
await failing(status(413), /too large/, "(failed once)"); answer = function () { return new Promise(function (f) { go2 = f; }); }; hit(button("Export")); await wait(20); ok(errorText() === "", "a new try takes the old sentence away"); go2(status(500)()); await wait(50); key(dialog(), "Escape");
await failing(status(401), /signed in, then/, "401: signed out"); key(dialog(), "Escape"); await failing(status(403), /for the organization in use\. Switch back .* reload/, "403: names the organization in use");
key(dialog(), "Escape"); await failing(status(404), /in the organization in use\. .*switch back or reload.*may also have been deleted/, "404: wrong organization or deleted, both are said"); key(dialog(), "Escape"); await failing(status(429), /refusing/, "429"); key(dialog(), "Escape");
await failing(status(500), /HTTP 500/, "500: names the status"); key(dialog(), "Escape"); await failing(status(200), /cannot be read/, "malformed JSON"); key(dialog(), "Escape");
await failing(gives({ nope: 1 }), /cannot be read/, "JSON of another shape"); key(dialog(), "Escape");
await failing(function () { throw new TypeError("Failed to fetch"); }, /could not be reached/, "network error"); key(dialog(), "Escape");
cookie = ""; await failing(status(200), /do not seem to be signed in/, "no organization: signed out"); key(dialog(), "Escape"); cookie = "lastActiveOrg=" + ORG;
// A loop stands in for "nested too deeply": this engine writes 200000 levels without a stack overflow.
x = JSON.parse(JSON.stringify(TREES.linear)); x.deep = {}; x.deep.n = x.deep;
await failing(gives(x), /cannot be saved as JSON.*Choose Markdown or HTML/, "data JSON cannot carry: the formatter's exception becomes a sentence", "json"); key(dialog(), "Escape");
var createWas = URL.createObjectURL; URL.createObjectURL = function () { throw new Error(TITLE); }; await failing(gives(TREES.linear), /could not be exported/, "a download that cannot start"); URL.createObjectURL = createWas; key(dialog(), "Escape");

answer = function () { return new Promise(function () {}); }; saves.length = 0; open(); hit(button("Export")); await wait(50);
ok(dialog() && button("Exporting..."), "an answer that does not come: still busy"); await wait(61000);
ok(/in time/.test(errorText()) && button("Export") && !saves.length, "after a minute the kit gives up: a sentence, the button is back"); key(dialog(), "Escape");
await failing(function () { return { status: 200, json: function () { return Promise.reject(new TypeError("network error")); } }; }, /could not be reached/, "a connection that breaks in the middle of the answer"); key(dialog(), "Escape");

// --- busy, cancel, stop
function held() { var go; answer = function () { return new Promise(function (f) { go = function () { f(gives(TREES.linear)()); }; }); }; reqs.length = saves.length = 0; open(); hit(control("format", "markdown")); hit(button("Export")); return function () { go(); return wait(50); }; }
var go = held(), b = button("Exporting..."); await wait(20);
ok(b && b.getAttribute("aria-disabled") === "true" && b.getAttribute("aria-busy") === "true" && control("format", "html").matches(":disabled") && now() === b, "while it runs the button says so, the choices rest, the focus stays");
hit(b); hit(b); await wait(20); ok(reqs.length === 1, "a second press while it runs does nothing"); open(); ok(dialog() && button("Exporting..."), "nor does the command"); await go(); ok(saves.length === 1 && !dialog(), "one file");
go = held(); await wait(20); key(dialog(), "Escape"); await go(); ok(!saves.length && !dialog(), "cancelled while it runs: nothing is saved");
go = held(); await wait(20); key(dialog(), "Escape"); open(); await go(); ok(!saves.length && dialog() && button("Export"), "a late answer does not touch the next dialog"); key(dialog(), "Escape");
go = held(); await wait(20); $("[data-cdb-chat-notice]") && $("[data-cdb-chat-notice]").remove(); off(); ok(!dialog(), "switching off closes the dialog"); await go(); ok(!saves.length && !dialog() && !notice(), "an answer after switching off does nothing");

// --- moved on, switched off with notes
on(); open(); route("/chat/" + ID2); reqs.length = 0; answer = gives(TREES.linear); hit(button("Export")); await wait(50);
ok(!reqs.length && /moved to another chat/.test(errorText()) && button("Export"), "the page shows another chat by now: nothing is exported, a sentence"); route("/chat/" + ID); hit(button("Export")); await wait(50); ok(reqs.length === 1 && !dialog(), "back on it the export works");
await same("many", o("markdown", false, false, false)); $("[data-cdb-chat-notice]") && $("[data-cdb-chat-notice]").remove(); ok(!!dialog(), "(notes on screen)"); off(); ok(!dialog() && !notice(), "switching off closes them without a notice"); on();

// --- switching off and on
on(); m = openMenu(h); await wait(LOOK); ok(entry(m).length === 1, "(on again)");
ok(off() === "stopped" && open().reason === "off" && !entry().length && observers === 0 && listeners === 0, "switching off removes the entry, the observer and the listener");
m.draw(); await wait(LOOK); ok(!entry().length, "off: no entry any more"); m.close(); await wait(50);
on(); m = openMenu(h); await wait(20); off(); await wait(GIVEUP); ok(!entry().length, "switched off while a look was pending: no entry comes later"); m.close(); await wait(50);
m = openMenu(h); on(); await wait(LOOK); ok(entry(m).length === 1, "switched on while the menu is open: the entry appears"); m.close(); await wait(50);

// --- the command elsewhere
for (var p of ["/new", "/chat/not-a-uuid", "/epitaxy/local_1", "/recents"]) {
  route(p); x = open(); ok(JSON.stringify(x) === '{"opened":false,"reason":"no-chat"}' && !dialog() && notice() === "Export works in an open chat", "the command on " + p + ": no dialog, a notice");
}

// --- nothing from the chat gets out
var all = said.join("\\n");
ok(said.length > 0 && ["Hostile", "img", "__pwned", "secret", "herb", "<script", ID, ID2, "aaaaaaaa", "Something else", "More options"].every(function (w) { return all.indexOf(w) < 0; }), "no title, text or id in any log line");
ok(warned("export") === 1 && /\\] export: too-large 413$/m.test(all), "a failed export is reported once, by its reason");
ok(window.__pwned === undefined && !$$("img").length, "no markup from a chat became an element");
finish();
}, 0); });
`;

const chromium = findChromium();
const js = (s) => JSON.stringify(s).replace(/<\//g, "<\\/").replace(/<!--/g, "<\\!--");
const trees = Object.fromEntries(readdirSync(FIXTURE_DIR).filter((f) => f.endsWith(".json"))
  .map((f) => [f.slice(0, -5), JSON.parse(readFileSync(join(FIXTURE_DIR, f), "utf8"))]));
// Block types the formatter does not know: one note each, and the note quotes the type.
const odd = (types) => ({ uuid: "x", name: "Odd", current_leaf_message_uuid: "m1", chat_messages: [{ uuid: "m1", sender: "assistant", parent_message_uuid: "00000000-0000-4000-8000-000000000000", content: types.map((type) => ({ type })) }] });
trees.markup = odd(["<img src=x onerror=window.__pwned=1>", "b"]);
trees.many = odd(Array.from({ length: 60 }, (_, i) => "kind" + i));
trees.one = odd(["single"]);
const cssOf = (main) => {
  const defs = [];
  vm.runInNewContext("globalThis.__cdbPageFeatureQ = { push: (d) => out.push(d) }; globalThis.__cdbDiag = () => {};" + main, { out: defs, process: { platform: "linux" } });
  return defs[0].css;
};
let runs = 0;
function runPage(page, main = SRC.main) {
  const n = ++runs, file = join(tmp, `page${n}.html`), profile = join(tmp, "profile" + n);
  writeFileSync(file, `<!doctype html><html><head><meta charset="utf-8"><style>[role=menuitem][data-highlighted]{background:rgb(9,8,7)}</style><style>${cssOf(main)}</style></head><body><div id="root"></div><pre id="out"></pre><script>
var KIT = ${js(SRC.kitPage)}, SRC = ${js(pageSource(page))}, FORMAT = ${js(SRC.format)}, TREES = ${js(trees)}, TITLE = ${js(TITLE)};
${FAKES}
${SUITE}
</script></body></html>`);
  try { return readProbe(dumpDom(chromium, file, ["--user-data-dir=" + profile, "--virtual-time-budget=400000"]), "out") || []; }
  catch (e) { return ["FAIL " + e.message.split("\n")[0]]; }
  finally { rmSync(profile, { recursive: true, force: true }); rmSync(file, { force: true }); }
}

console.log("\nC. Page half in headless Chromium");
ok(!/[^\x00-\x7f]/.test(SRC.page + SRC.main), "both files are ASCII");
ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\b|DOMParser/.test(SRC.page), "the page half builds nothing from markup");
if (!chromium) {
  console.log("  SKIP no chromium/chrome on this machine");
  skipped.push("chromium");
} else {
  const out = runPage(SRC.page);
  if (!out[0]) ok(false, "the page wrote its results");
  else out.forEach((l) => ok(l.startsWith("PASS "), l.replace(/^(PASS|FAIL) /, "")));
  ok(out.some((l) => l.includes("no markup from a chat became an element")), "the page ran to its end");
}

// ------------------------------------------------------------------ R. upstream's real menu
console.log("\nR. Upstream's bundled menu code (that the live hub header uses the same code is an inference)");
const ASSETS = at("tmp/ion-dist/assets/v1");
if (!existsSync(ASSETS)) console.log("  SKIP no pristine tmp/ion-dist");
else if (!chromium) console.log("  SKIP no chromium/chrome on this machine");
else {
  let code = null, rig = null;
  try { code = findMenuCode(ASSETS); } catch (e) { console.log("  " + e.message); }
  ok(!!code, "the menu and its letter keys are found by content (else upstream changed them: read them again)");
  const chatId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  try {
    if (code) {
      rig = await startRig({ chromium, assets: ASSETS, html: menuPage(code, { css: cssOf(SRC.main), chatId }), path: "/chat/" + chatId, tmp });
      await realMenu(rig);
    }
  } catch (e) { ok(false, "the real menu run: " + e.message.split("\n")[0]); }
  if (rig) await rig.close();
}
async function realMenu(rig) {
  const OURS = "[data-cdb-chat-export]", TITLE_BUTTON = '[data-testid="chat-title-menu"]';
  const item = (id) => '[data-testid="' + id + '"]';
  const off = await rig.page();
  const on = await rig.page([SRC.kitPage, pageSource(), '__cdbChat.apply("chat-export", {})']);
  const look = (p) => p.js("look()"), focus = (p, s) => p.js(`document.querySelector(${JSON.stringify(s)}).focus()`);
  async function closed(p) {
    for (let i = 0; i < 4 && await p.js("look().menus > 0 || look().dialog"); i++) { await p.key("Escape"); await tick(40); }
    await p.js('acts.length = 0; document.querySelector("#composer").focus()');
  }
  async function opened(p) {
    await p.front(); await closed(p); await focus(p, TITLE_BUTTON); await p.key("Enter");
    // Upstream focuses the first row a moment after the menu came.
    return p.until("look().menus === 1 && /-trigger$/.test(look().focus) && look().focus !== 'chat-title-menu'" + (p === on ? ' && !!document.querySelector("' + OURS + '")' : ""));
  }
  const there = await opened(on);
  ok(there, "the entry appears in the real menu");
  if (!there) return; // everything below waits for it
  const ROWS = ["pin-session-trigger", "toggle-session-read-trigger", "rename-session-trigger", "move-into-project-trigger", "remove-from-project-trigger", "share-chat-trigger", "OURS", "archive-session-trigger", "delete-session-trigger"];
  for (const [k, want] of [["ArrowDown", ROWS], ["ArrowUp", [...ROWS].reverse()]]) {
    await focus(on, item(want[0]));
    const seen = [];
    let single = true;
    for (let i = 0; i < ROWS.length; i++) { const s = await look(on); seen.push(s.focus); single = single && s.lit === s.focus; await on.key(k); }
    ok(seen.join() === want.join() && (await look(on)).focus === want[0], k + " goes through the whole menu, the entry in its place, and around");
    ok(single, k + ": one row lit at every step");
  }
  for (const [k, want] of [["Home", ROWS[0]], ["End", ROWS[8]]]) {
    await focus(on, item("share-chat-trigger")); await on.key("ArrowDown"); await on.key(k);
    const s = await look(on);
    ok(s.focus === want && s.lit === want, k + " on the entry");
  }
  for (const k of ["Enter", " "]) {
    await opened(on); await focus(on, item("share-chat-trigger")); await on.key("ArrowDown"); await on.key(k);
    await tick(150);
    const s = await look(on);
    ok(s.dialog && !s.menus && !s.acts && await on.js('document.querySelector("dialog").contains(document.activeElement)'), (k === " " ? "Space" : k) + " on the entry: the menu is gone, the dialog has the focus, no action of upstream's ran");
    await on.key("Escape"); await tick(60);
    ok((await look(on)).focus === "chat-title-menu", "and Escape gives the focus back to the title button (" + (k === " " ? "Space" : k) + ")");
  }
  // Where a key can be typed: on a row, or on the menu itself once the pointer left a row.
  async function start(p, from) {
    if (from !== "pointer left") return focus(p, from);
    const [x, y] = await p.centre(item("rename-session-trigger"));
    await p.mouse("mouseMoved", x, y); await p.mouse("mouseMoved", x + 3, y); await p.until("look().focus === 'rename-session-trigger'");
    await p.mouse("mouseMoved", 900, 850); await p.until("look().focus === 'menu'");
  }
  // Every key sequence that does not aim at the entry ends as without it.
  const differ = [];
  let compared = 0;
  for (const from of [item("pin-session-trigger"), item("share-chat-trigger"), item("archive-session-trigger"), "pointer left"]) {
    for (const keys of [["e"], ["e", "r"], ["e", "a"], ["s"], ["d"], ["m"], ["p"], ["r"], ["a"], ["Backspace"], ["x", "r"], ["ArrowRight"], ["Home"], ["End"], ["Tab"]]) {
      const ends = [];
      for (const p of [off, on]) { await opened(p); await start(p, from); for (const k of keys) await p.key(k); await tick(60); ends.push(JSON.stringify(await look(p))); }
      compared++;
      if (ends[0] !== ends[1]) differ.push(from + " " + keys.join(" "));
    }
  }
  ok(!differ.length, compared + " key sequences, letters above all, end as in a menu without the entry" + (differ.length ? ": NOT " + differ.join("; ") : ""));
  // Pointer.
  await closed(on); await on.click(...await on.centre(TITLE_BUTTON)); await on.until('!!document.querySelector("' + OURS + '")');
  let at = await on.centre(item("move-into-project-trigger"));
  await on.mouse("mouseMoved", ...at); await on.mouse("mouseMoved", at[0] + 3, at[1]);
  ok(await on.until("look().menus === 2"), "(the submenu is open)");
  at = await on.centre(OURS); await on.mouse("mouseMoved", at[0], at[1]); await on.mouse("mouseMoved", at[0] + 3, at[1]); await on.until("look().focus === 'OURS'", 2000);
  let s = await look(on);
  ok(s.focus === "OURS" && s.lit === "OURS", "the pointer over the entry: the one lit row");
  await on.click(...at); await tick(150); s = await look(on);
  ok(s.dialog && !s.menus && !s.acts, "a click with a submenu open: both menus gone, the dialog there, no action of upstream's");
  await on.click(at[0], at[1], 2); ok((await look(on)).dialog, "the second press of a double click leaves the dialog open");
  await opened(on); await focus(on, item("share-chat-trigger")); await on.key("ArrowDown");
  at = await on.centre(OURS); await on.mouse("mouseMoved", ...at); await on.mouse("mouseMoved", at[0] + 3, at[1]); await on.mouse("mouseMoved", 900, 850); await tick(60);
  ok((await look(on)).lit === "", "reached by key, left by pointer: no row stays lit");
  await closed(on);
  at = await on.centre(TITLE_BUTTON); await on.mouse("mouseMoved", ...at); await on.mouse("mousePressed", ...at, { button: "left", buttons: 1, clickCount: 1 });
  await on.until('!!document.querySelector("' + OURS + '")'); await tick(300);
  at = await on.centre(OURS); await on.mouse("mouseMoved", at[0], at[1], { button: "left", buttons: 1 }); await on.mouse("mouseReleased", ...at, { button: "left", clickCount: 1 }); await tick(150);
  s = await look(on); ok(s.dialog && !s.menus && !s.acts, "press on the title button, drag to the entry, release: the dialog opens");
  // Upstream draws again; switching off with the focus on the entry.
  await opened(on); await focus(on, OURS); await on.js("rerender()"); await tick(120);
  ok((await look(on)).focus === "OURS" && await on.js('document.querySelectorAll("' + OURS + '").length') === 1, "upstream renders its menu again: the entry and its focus stay");
  await on.js('__cdbChat.apply("chat-export", null)'); await tick(60); await on.key("ArrowDown"); s = await look(on);
  ok(/-trigger$/.test(s.focus) && !await on.js('!!document.querySelector("' + OURS + '")'), "switched off in the open menu: upstream's keys go on");
}

// ------------------------------------------------------------------ D. mutants
// [what is broken, [[from, to], ...], the check that has to fail]
const PAGE_MUTANTS = [
  ["title button only in a <header>", [["TRIGGER = '[data-testid", "TRIGGER = 'header[data-testid"]], "desktop app header (measured live): the entry appears once"],
  ["id only above the title button", [["var columns = all(COLUMN, n).filter(kit.shown);", "var columns = [];"]], "app, the column beside the title names another chat"],
  ["split: same id for two titles", [[" && ids.indexOf(own) === ids.lastIndexOf(own)", ""]], "both columns name the same chat"],
  ["split: address not among the ids", [["ids.indexOf(id) >= 0 && ", ""]], "neither column names the chat of the address"],
  ["quoted chat taken for the column", [["var COLUMN = 'main[data-conv-id],", "var COLUMN = '[data-conv-id],"]], "shows another chat inside"],
  ["several columns taken as none", [["uuidOf(columns[0]) : null;", "uuidOf(columns[0]) : \"\";"]], "one title button and two columns"],
  ["split: id of the other pane taken", [["if (triggers().some(function (t) { return t !== node && n.contains(t); })) return \"\";", ""]], "only the other title gets an entry"],
  ["split: id of a hidden page taken", [["all(COLUMN, n).filter(kit.shown)", "all(COLUMN, n)"]], "a title button on a hidden page does not count"],
  ["split: first of two ids taken", [["columns.length === 1 ? uuidOf(columns[0]) : null", "uuidOf(columns[0])"]], "both ids in the title button's own box"],
  ["no re-insertion after a redraw", [["(menu && menu.contains(records[i].target)", "(false && menu.contains(records[i].target)"]], "draws its items again"],
  ["entry not recognised as present", [['if (found.querySelector("[" + ENTRY + "]")) return null;', ""]], "exactly one entry while a submenu"],
  ["no route gate", [["function onMutations(records) {\n    if (!kit.chatId()) return;", "function onMutations(records) {"], ["timer = 0;\n    if (!kit.chatId()) return;", "timer = 0;"]], "Code tab: no entry"],
  ["menu not matched to the title button", [['m.getAttribute("aria-label") === label', "true"]], "with two menus open"],
  ["collapsed title button accepted", [['t.getAttribute("aria-expanded") === "true"', "true"]], "another menu (sidebar row) is left alone"],
  ["one look only", [["LOOKS = [60, 250, 1000]", "LOOKS = [60]"]], "turns expanded later"],
  ["warning at every miss", [["if (looks < LOOKS.length) timer", "warn(miss[0], miss[1]); if (looks < LOOKS.length) timer"]], "without a warning"],
  ["identity of the copied item kept", [["if (KEEP.indexOf(a.name) < 0) n.removeAttribute(a.name);", ""]], "none of its identity"],
  ["shortcut hint kept", [["all('[data-cds=\"Shortcut\"],[data-cds=\"Badge\"],kbd', item).forEach(function (n) { n.remove(); });", ""]], "no shortcut hint"],
  ["submenu opener copied", [['!n.hasAttribute("aria-haspopup") && ', ""], ['["class", "style"', '["aria-haspopup", "class", "style"']], "no copy of a submenu opener"],
  ["event not stopped", [["ev.preventDefault();\n    ev.stopPropagation();", "ev.preventDefault();"]], "does not reach upstream's menu"],
  ["menu not closed", [["if (!menu || !menu.isConnected) return;\n    try", "return;\n    try"]], "a click closes the menu"],
  ["no step onto the entry", [["items[to] !== ours && at !== ours", "at !== ours"]], "ArrowDown from the item above"],
  ["no step off the entry", [["items[to] !== ours && at !== ours", "items[to] !== ours"]], "ArrowDown on the entry goes on"],
  ["keys with a modifier taken", [[" || e.ctrlKey || e.altKey || e.metaKey", ""]], "a key with Ctrl"],
  ["Enter and Space left to upstream", [['at === ours && (e.key === "Enter"', 'false && (e.key === "Enter"']], "Enter on the entry"],
  ["not modal", [["d.box.showModal()", "d.box.show()"]], "nothing outside the dialog can take the focus"],
  ["no focus trap", [['if (e.key !== "Tab") return;', "return;"]], "Tab on the last control"],
  ["keys pass to the page", [["e.stopImmediatePropagation(); // the page's", "// the page's"]], "shortcuts do not see keys"],
  ["keys of a dialog above taken", [["!d.box.contains(t)) return;", "false) return;"]], "above ours keeps its keys"],
  ["held key accepted", [["if (e.repeat && ", "if (false && "]], "a key held down"],
  ["Escape ignored", [['if (e.key === "Escape") { e.preventDefault(); close(d); return; }', ""]], "the focus is back on the title button"],
  ["backdrop ignored", [["if (pressed && e.target === d.box) close(d);", ""]], "a click on the backdrop"],
  ["release on the backdrop is enough", [["if (pressed && e.target", "if (e.target"]], "released on the backdrop"],
  ["focus not returned", [["if (!gone && back && back !== document.body && kit.shown(back)) focus(back);", "document.activeElement.blur();"]], "Cancel closes it"],
  ["redrawn title button not looked up", [["back = triggers()[0];", ";"]], "drawn again meanwhile"],
  ["second dialog", [["if (live && live.box.isConnected && live.id === id) { focus(stops(live)[0] || live.box); return true; }", ""]], "keeps the one dialog"],
  ["stored value not checked", [["if (FORMATS.some(function (f) { return f[0] === v.format; }) && typeof v.allVersions === \"boolean\" &&", "if (typeof v.allVersions === \"boolean\" &&"]], '"format":"exe"'],
  ["stored flags not checked", [['typeof v.allVersions === "boolean" &&', ""]], '"allVersions":"yes"'],
  ["choice not remembered", [["    save(o);\n", ""]], "the choice is remembered"],
  ["options stay on for JSON", [["c.disabled = json;", ""]], "JSON: thinking and tool calls"],
  ["second press accepted", [["if (d.busy || live !== d) return;", ""]], "a second press while it runs"],
  ["late answer accepted", [["if (live !== d) return; // cancelled", "// cancelled"]], "cancelled while it runs"],
  ["formatter exception not named", [["o.format === \"json\" ?\n", "false ?\n"]], "the formatter's exception"],
  ["failure not shown", [["d.error.textContent = text;", ""]], "413: too large"],
  ["exception outside the formatter lost", [["if (live === d) fail(d, \"unexpected\"", "if (false) fail(d, \"unexpected\""]], "a download that cannot start"],
  ["notes as markup", [["if (text !== undefined) n.textContent = text;", "if (text !== undefined) n.innerHTML = text;"]], "a note that holds markup"],
  ["notes dropped", [["if (!notes.length) { close(d); return; }", "close(d); return;"]], "is named in the notes"],
  ["shortened list miscounted", [["var n = more ?", "var n = false ?"]], "counted in full"],
  ["object URL kept", [["setTimeout(function () { URL.revokeObjectURL(url); }, REVOKE_MS);", ""]], "it is revoked later"],
  ["object URL revoked at once", [["REVOKE_MS = 60000", "REVOKE_MS = 0"]], "not revoked at once"],
  ["menu label logged", [["else if (miss[0]) warn(miss[0], miss[1]);", 'else warn(miss[0], miss[1] + (menu ? menu.getAttribute("aria-label") : ""));']], "in any log line"],
  ["address instead of the pane", [["    if (seen.length > 1) {\n", "    if (seen.length > 1) {\n      return id;\n"]], "exports the chat whose menu it is in"],
  ["command without a chat", [["if (!k.chatId()) {", "if (false) {"]], "the command on /new"],
  ["stop leaves the observer", [["if (observer) observer.disconnect();", ""]], "switching off removes"],
  ["stop leaves the key listener", [['window.removeEventListener("keydown", onKey, true);', ""]], "switching off removes"],
  ["stop leaves the entry", [['all("[" + ENTRY + "]").forEach(function (n) { n.remove(); });', ""]], "switching off removes"],
  ["stop leaves the dialog", [["if (live) close(live, true); // an answer", "// an answer"]], "switching off closes the dialog"],
  ["pending look not cancelled at stop", [["clearTimeout(timer);\n      timer = 0;\n      observer", "observer"]], "while a look was pending"],
  ["keys taken outside the menu", [["if (at !== menu && !menu.contains(at)) return;", ""]], "nor when the entry is the last row"],
  ["delete row as the model", [["&& !n.matches(DELETE) &&", "&&"]], "only a disabled and the delete row"],
  ["disabled row as the model", [['!n.hasAttribute("data-disabled") && ', ""]], "no model: off-row"],
  ["aria-disabled row as the model", [['n.getAttribute("aria-disabled") !== "true" && ', ""]], "no model: aoff-row"],
  ["shortcut attribute kept", [['["class", "style"', '["aria-keyshortcuts", "class", "style"']], "none of its identity"],
  ["found by a letter", [['UNFOUND = "\\u2060"', 'UNFOUND = ""']], "no letter search finds"],
  ["star spoken", [['star.setAttribute("aria-hidden", "true");', ""]], "hidden from screen readers"],
  ["hidden title button counted", [["return all(TRIGGER).filter(kit.shown);", "return all(TRIGGER);"]], "on a hidden page"],
  ["contradicting pane id ignored", [["return own === \"\" || own === id ? id : null;", "return id;"]], "names another chat than the address"],
  ["pane id not checked", [["return UUID.test(own) ? own.toLowerCase() : \"\";", "return own || \"\";"]], "no uuid"],
  ["silent refusal", [["    kit.notice(two ?", "    String(two ?"]], "a refusal and a sentence"],
  ["stopPropagation only", [["e.stopImmediatePropagation();", "e.stopPropagation();"]], "on window neither"],
  ["removed dialog keeps the keys", [["if (live && !live.box.isConnected) close(live, true);", ""]], "somebody else removed"],
  ["removed dialog takes the focus", [["if (!gone && back", "if (back"]], "nor does it take the focus"],
  ["failed dialog not cleaned up", [["      close(d, true);\n      warn(\"dialog\"", "      warn(\"dialog\""]], "cannot be shown"],
  ["double click closes", [["&& e.detail < 2", ""]], "second press of a double click"],
  ["no release after a drag", [["if (!pressed && e.button === 0 && Date.now() - born >= ARMED_MS) activate(e);", ""]], "drag to the entry"],
  ["release of the opening click taken", [[" && Date.now() - born >= ARMED_MS", ""]], "the click that opened it"],
  ["release of any button taken", [[" && e.button === 0", ""]], "another button"],
  ["leaving moves a foreign focus", [["if (!m || document.activeElement !== item) return;", ""]], "leaving the entry without its focus"],
  ["403 not named", [["if (code === 403) {", "if (false) {"]], "403: names"],
  ["404 blamed on a deletion only", [["does not find this chat in the organization in use. If the organization was changed in another \" +\n        \"window, switch back or reload the page, then try again. The chat may also have been deleted.", "does not find this chat. It may have been deleted."]], "404: wrong organization"],
  ["old sentence kept on a retry", [["    save(o);\n    d.error.textContent = \"\";", "    save(o);"]], "takes the old sentence away"],
  ["reply being written not told", [["isWriting(d.id) ? [WRITING] : []", "[]"]], "a note says so"],
  ["unknown taken as being written", [["reply.writing === true", "reply.writing !== false"]], "does not tell: no note"],
  ["other chat exported", [["if (!onScreen(d.id)) {", "if (false) {"]], "shows another chat by now"],
  ["notice after switching off", [["if (d.bye && !silent)", "if (d.bye)"]], "without a notice"],
  ["link left behind", [["    a.remove();\n", ""]], "no download link is left"],
  ["link click reaches the page", [['a.addEventListener("click", function (e) { e.stopPropagation(); });', ""]], "link is gone"],
  ["no look at start", [["schedule(); // a menu may be open already", ""]], "switched on while the menu is open"]
];
const CSS_MUTANTS = [
  ["css: two rows lit", [[":is([role=menu]:has([data-cdb-chat-export]:focus),[role=menu]:focus", ":is([role=menu]:focus"]], "only the entry is lit"],
  ["css: lit after the pointer left", [[",[role=menu]:focus:has([data-cdb-chat-export-left]))", ")"]], "with the focus on the menu itself"],
  ["css: every menu with the focus unlit", [[":has([data-cdb-chat-export-left])", ""]], "highlight is upstream's business"],
  ["css: empty regions hidden", [[".cdb-cx-say:empty{margin:0}", ".cdb-cx-say:empty{display:none}"]], "stay known to a screen reader"]
];
const MAIN_MUTANTS = [
  ["main: truthy switch", [["return value === true;", "return !!value;"]], "chatExport = 1"],
  ["main: 3P pages", [['hosts: "1p",', ""]], "3P page"],
  ["main: every platform", [[' || process.platform !== "linux"', ""]], "win32"],
  ["main: log line lost before ready", [["setTimeout(tell, 0);\n      setTimeout(tell, 3000);", ""]], "one log line"]
];
const mutate = (src, edits, name) => edits.reduce((s, [a, b]) => {
  if (count(s, a) !== 1) throw new Error(`mutant "${name}" no longer fits the source: ${a}`);
  return s.replace(a, () => b);
}, src);
let fits = true;
for (const [list, src] of [[PAGE_MUTANTS, SRC.page], [CSS_MUTANTS, SRC.main], [MAIN_MUTANTS, SRC.main]]) {
  for (const [name, edits] of list) { try { mutate(src, edits, name); } catch (e) { fits = false; console.log("  " + e.message); } }
}
ok(fits, `all ${PAGE_MUTANTS.length + CSS_MUTANTS.length + MAIN_MUTANTS.length} mutants of part D fit the source (run them with --mutants)`);
if (process.argv.includes("--mutants") && fits) {
  console.log("\nD. Mutants");
  const verdict = (name, want, failed) => {
    const hit = failed.find((f) => f.includes(want));
    ok(!!hit, `${name.padEnd(42)} fails ${String(failed.length).padStart(3)}: ${hit || "NOT the named check (" + want + "); " + (failed[0] || "nothing failed")}`);
  };
  for (const [name, edits, want] of MAIN_MUTANTS) {
    const failed = [];
    await mainPart((c, n) => { if (!c) failed.push(n); }, mutate(SRC.main, edits, name));
    verdict(name, want, failed);
  }
  if (!chromium) console.log("  SKIP page mutants: no chromium");
  else {
    const failing = (lines) => lines.filter((l) => l.startsWith("FAIL ")).map((l) => l.slice(5));
    for (const [name, edits, want] of PAGE_MUTANTS) verdict(name, want, failing(runPage(mutate(SRC.page, edits, name))));
    for (const [name, edits, want] of CSS_MUTANTS) verdict(name, want, failing(runPage(SRC.page, mutate(SRC.main, edits, name))));
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : skipped.length ? SKIP_EXIT : 0);
