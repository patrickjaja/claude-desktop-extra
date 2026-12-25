#!/usr/bin/env node
/*
 * test-sidebar-sessions.mjs - the "Sessions in the sidebar" community switch
 * (patches/community/add_feature_sidebar_sessions.nim ->
 * js/sidebar_sessions_main.js + js/sidebar_sessions_page.js +
 * js/sidebar_sessions.css).
 *
 * Runs the real main module with electron shimmed and a temporary userData dir
 * (off by default, 1P + 3P routing, .jsonc precedence, the teardown run on
 * refresh), checks the Extra settings wiring, runs the compiled patch on a
 * bundle-head fixture, then drives a headless Chromium DOM suite against the
 * real page script on a sidebar shaped like claude.ai's (v18.35363.2, see
 * baseline/SIDEBAR_SESSIONS_ANCHORS.md): placement after Search, the cloned
 * row's cleanup, router navigation, the active state, re-insertion after a
 * re-render, the Code-tab gate and the switch-off teardown.
 *
 * Exit codes follow the repo convention: 0 = PASS, 3 = SKIP, other = FAIL.
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync, accessSync, constants } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import Module from "node:module";
import { findChromium, dumpDom, readProbe } from "../lib/theme-engine-harness.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const MODULE_PATH = join(ROOT, "js/sidebar_sessions_main.js");
const PAGE_PATH = join(ROOT, "js/sidebar_sessions_page.js");
const CSS_PATH = join(ROOT, "js/sidebar_sessions.css");
const PATCH_BIN = join(ROOT, "patches", "community", "add_feature_sidebar_sessions");
const PRISTINE = join(ROOT, "tmp", "app.asar.contents", ".vite", "build", "index.js");
const MARKER = "/*__CDB_SIDEBAR_SESSIONS__*/";
const SKIP_EXIT = 3;

let pass = 0, fail = 0;
const skippedTools = [];
const ok = (c, n) => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log("  FAIL " + n); } };

if (!existsSync(MODULE_PATH) || !existsSync(PAGE_PATH) || !existsSync(CSS_PATH)) {
  console.log("  FAIL js/sidebar_sessions_* asset(s) missing");
  process.exit(1);
}

function load(dir, opts = {}) {
  const created = [];
  const appHandlers = {};
  const diags = [];
  const electron = {
    app: {
      getPath: () => { if (dir === null) throw new Error("no userData"); return dir; },
      on: (ev, fn) => { appHandlers[ev] = fn; },
      whenReady: () => Promise.resolve()
    },
    webContents: { getAllWebContents: () => created }
  };
  const sandbox = {
    require: (m) => (m === "electron" ? electron : Module.createRequire(import.meta.url)(m)),
    process: { platform: opts.platform || "linux", env: {}, pid: process.pid },
    console, setTimeout, clearTimeout
  };
  sandbox.__cdbDiag = (line) => diags.push(String(line));
  sandbox.globalThis = sandbox;
  vm.runInContext(readFileSync(MODULE_PATH, "utf8"), vm.createContext(sandbox));
  const t = { created, appHandlers, sandbox, diags };
  t.open = (url) => {
    const rec = { css: [], js: [], removed: [] };
    const wcHandlers = {};
    let keyN = 0;
    const wc = {
      getURL: () => url,
      isDestroyed: () => false,
      on: (ev, fn) => { wcHandlers[ev] = fn; },
      insertCSS: (css) => { rec.css.push(css); return Promise.resolve("k" + (++keyN)); },
      removeInsertedCSS: (k) => { rec.removed.push(k); return Promise.resolve(); },
      executeJavaScript: (src) => { rec.js.push(src); return Promise.resolve(); }
    };
    created.push(wc);
    if (appHandlers["web-contents-created"]) appHandlers["web-contents-created"]({}, wc);
    rec.domReady = () => wcHandlers["dom-ready"] && wcHandlers["dom-ready"]();
    rec.domReady();
    return rec;
  };
  return t;
}
const wait = () => new Promise((r) => setTimeout(r, 0));

console.log("\nA. Main module: off by default, routing, .jsonc precedence, teardown");
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-sbs-"));
  const t = load(dir);
  const p = t.open("https://claude.ai/epitaxy");
  await wait();
  ok(p.js.length === 0 && p.css.length === 0, "no config: nothing injected");
  ok(t.diags.includes("[sidebar-sessions] installed (main); sidebarSessions=false"), "startup diagnostic through __cdbDiag");

  writeFileSync(join(dir, "claude-desktop-extra.json"), '{"sidebarSessions": true}\n');
  const on = t.open("https://claude.ai/epitaxy");
  const on3p = t.open("app://localhost/epitaxy");
  const setup = t.open("app://localhost/setup-desktop-3p");
  const other = t.open("https://example.com/");
  await wait();
  ok(on.js.length === 1 && /var __CDB_SIDEBAR_SESSIONS_OPTS=\{"enabled":true,"pinned":true\};/.test(on.js[0]), "1P page: page script runs with enabled:true and pinned:true");
  ok(on.css.length === 1, "1P page: stylesheet inserted");
  ok(on3p.js.length === 1, "3P app://localhost page is injected");
  ok(setup.js.length === 0 && other.js.length === 0, "3P setup page and foreign hosts are skipped");

  writeFileSync(join(dir, "claude-desktop-extra.json"), '{"sidebarSessions": true, "sidebarSessionsPinned": false}\n');
  t.sandbox.__cdbSidebarSessionsRefresh();
  await wait();
  ok(on.js.length === 2 && /"pinned":false/.test(on.js[1]), "sidebarSessionsPinned:false forwards pinned:false on refresh");

  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), '// off here\n{"sidebarSessions": false,}\n');
  t.sandbox.__cdbSidebarSessionsRefresh();
  await wait();
  ok(on.js.length === 3 && /"enabled":false/.test(on.js[2]), "refresh with the .jsonc off sends the teardown run");
  ok(on.removed.length === 2, "refresh off drops the stylesheet");
  ok(other.js.length === 0, "a page that never had the script gets no teardown run");
  ok(t.diags.includes("[sidebar-sessions] refresh: sidebarSessions=false"), "refresh logs the switch state");
  rmSync(dir, { recursive: true });

  const w = load(mkdtempSync(join(tmpdir(), "cdb-sbs-")), { platform: "win32" });
  ok(!w.appHandlers["web-contents-created"], "win32: the module installs nothing");
}

console.log("\nB. Extra settings wiring");
{
  const pageSrc = readFileSync(join(ROOT, "js/extra_settings_page.js"), "utf8");
  const bridge = readFileSync(join(ROOT, "js/extra_settings_bridge.js"), "utf8");
  const main = readFileSync(join(ROOT, "js/extra_settings_main.js"), "utf8");
  ok(/var FEATURE_GROUPS = [\s\S]*?title:\s*"Code"[\s\S]*?renderSidebarSessionsRow/.test(pageSrc), "row listed in the Code group");
  ok(/"cdb-sidebar-sessions:read"[\s\S]*?"cdb-sidebar-sessions:set"[\s\S]*?"cdb-sidebar-sessions:pinned-read"[\s\S]*?"cdb-sidebar-sessions:pinned-set"/.test(main), "all four handlers exist");
  ok(/__cdbSidebarSessionsRefresh\(\)/.test(main), "the set handler refreshes open pages");
  ok(/sidebarSessionsRead[\s\S]*?sidebarSessionsSet[\s\S]*?sidebarSessionsPinnedRead[\s\S]*?sidebarSessionsPinnedSet/.test(bridge), "the bridge exposes all four methods");
}

let patchBinOk = false;
console.log("\nC. Compiled patch on a bundle-head fixture");
try {
  accessSync(PATCH_BIN, constants.X_OK);
  patchBinOk = true;
  const dir = mkdtempSync(join(tmpdir(), "cdb-sbs-"));
  const fixture = join(dir, "index.js");
  writeFileSync(fixture, `"use strict";var upstream=1;`);
  const run = () => spawnSync(PATCH_BIN, [fixture], { encoding: "utf8" });
  ok(run().status === 0, "first run exits 0");
  const patched = readFileSync(fixture, "utf8");
  ok(patched.startsWith(`"use strict";`), "bundle still starts with the strict directive");
  ok(patched.split(MARKER).length - 1 === 1, "marker present once");
  ok(/data-cdb-sessions-row/.test(patched) && /cdb-sessions-row-active\s*\{|cdb-sessions-row-active \{/.test(patched),
    "page script and stylesheet are embedded");
  ok(!/__CDB_SIDEBAR_SESSIONS_PAGE_SRC__|__CDB_SIDEBAR_SESSIONS_CSS__/.test(patched), "no placeholder left");
  ok(spawnSync(process.execPath, ["--check", fixture]).status === 0, "patched bundle passes node --check");
  ok(run().status === 0 && readFileSync(fixture, "utf8") === patched, "second run is idempotent");
  writeFileSync(fixture, patched.replace("data-cdb-sessions-row", "data-cdb-stale-row"));
  ok(run().status !== 0, "a stale injection fails loud instead of reporting success");
  rmSync(dir, { recursive: true });
} catch {
  console.log("  SKIP patch binary not compiled: " + PATCH_BIN + " (cd patches && make)");
  skippedTools.push("patch-bin");
}

console.log("\nD. Headless Chromium DOM suite");
{
  const chromium = findChromium();
  if (!chromium) {
    console.log("  SKIP no chromium/chrome on this machine");
    skippedTools.push("chromium");
  } else {
    const pageJs = readFileSync(PAGE_PATH, "utf8");
    const pageCss = readFileSync(CSS_PATH, "utf8");
    const dir = mkdtempSync(join(tmpdir(), "cdb-sbs-dom-"));
    const htmlPath = join(dir, "sidebar.html");
    // Row markup after the v18.35363.2 1P sidebar: text-only buttons with the
    // class w-full shrink-0, per-row wrappers (div.group.hit-row with a 24x24
    // control button), a <kbd> on Search, a Badge on Projects.
    const html = `<!doctype html>
<html data-cdb-test-path="/epitaxy/local_abc">
<meta charset="utf-8">
<style>${pageCss}</style>
<body>
<div data-testid="sidebar" id="side">
  <div id="nav">
    <div class="group hit-row" id="w-new"><button class="w-full shrink-0 border-none"><svg class="ico" viewBox="0 0 20 20"></svg>New<kbd>Ctrl+N</kbd></button></div>
    <div class="group hit-row" id="w-search"><button class="w-full shrink-0 border-none" aria-keyshortcuts="Control+Shift+K"><svg class="ico" viewBox="0 0 20 20"></svg>Search<kbd>Ctrl+Shift+K</kbd></button></div>
    <div class="group hit-row" id="w-projects"><button class="w-full shrink-0 border-none"><svg class="ico" viewBox="0 0 20 20"></svg>Projects<span data-cds="Badge">Beta</span></button></div>
    <div class="group hit-row" id="w-artifacts" data-nav-item="epitaxy-apps"><button class="w-full shrink-0 border-none" id="art"><svg class="ico" viewBox="0 0 20 20"></svg>Artifacts</button><button aria-label="New from a template" class="ctl"><svg viewBox="0 0 20 20"></svg></button></div>
    <div class="group hit-row" id="w-plugins"><button class="w-full shrink-0 border-none" aria-current="page"><svg class="ico" viewBox="0 0 20 20"></svg>Plugins</button></div>
    <div class="group hit-row" id="w-more" data-nav-item="more"><button class="w-full shrink-0 border-none"><svg class="ico" viewBox="0 0 20 20"></svg>More</button></div>
  </div>
</div>
<div role="dialog" id="edit-dlg">
  <h2>Edit sidebar</h2>
  <div role="group" aria-label="Choose which items appear in your sidebar.">
    <div id="er-projects"><span role="checkbox" aria-checked="true" data-checked=""></span><span class="lbl"><svg viewBox="0 0 20 20"></svg>Projects</span></div>
    <div id="er-plugins"><span role="checkbox" aria-checked="true" data-checked=""></span><span class="lbl"><svg viewBox="0 0 20 20"></svg>Plugins</span></div>
  </div>
</div>
<div role="menu" id="more-menu">
  <div role="menuitem" id="mm-plugins"><svg viewBox="0 0 20 20"></svg>Plugins</div>
  <div role="separator"></div>
  <div role="menuitem" id="mm-edit"><svg viewBox="0 0 20 20"></svg>Edit sidebar</div>
</div>
<pre id="out"></pre>
<script>
var lines = [];
window.onerror = function (m, src, line) { lines.push("FAIL uncaught: " + m + " @" + line); document.getElementById("out").textContent = lines.join("\\n"); };
function ok(c, n) { lines.push((c ? "PASS " : "FAIL ") + n); }
var navs = [], pinnedCalls = [];
window.cdbExtra = {
  sidebarSessionsPinnedSet: function (v) { pinnedCalls.push(v); return Promise.resolve({ ok: true, pinned: v }); }
};
var router = { navigate: function (o) { navs.push(o); return Promise.resolve(); }, buildLocation: function () {}, history: { push: function () {} } };
var sideFiber = { memoizedProps: { frameMode: "code" }, child: null, return: { memoizedProps: { children: 1 }, return: { memoizedProps: { router: router }, return: null } } };
document.getElementById("side")["__reactFiber$test"] = sideFiber;
var warns = [];
var origWarn = console.warn;
console.warn = function (m) { warns.push(String(m)); };
var PAGE = ${JSON.stringify(pageJs)};
function run(enabled) { (0, eval)("var __CDB_SIDEBAR_SESSIONS_OPTS=" + JSON.stringify({ enabled: enabled }) + ";\\n" + PAGE); }
function rowEl() { return document.querySelectorAll("[data-cdb-sessions-row]"); }
function later(fn) { setTimeout(fn, 300); }
function searchWarned() { return warns.some(function (w) { return w.indexOf("[cdb-sidebar-sessions] anchor:search") === 0; }); }
// n scans of the page script, one per DOM change.
function sweeps(n, fn) {
  if (!n) { fn(); return; }
  document.getElementById("nav").appendChild(document.createElement("i"));
  setTimeout(function () { sweeps(n - 1, fn); }, 110);
}

run(true);
later(function step1() {
  var rs = rowEl(), r = rs[0];
  ok(rs.length === 1, "D1: one Sessions row inserted on the Code tab");
  ok(r && r.previousElementSibling && r.previousElementSibling.id === "w-search", "D1: the row sits right after Search's wrapper");
  var b = r && r.querySelector("button");
  ok(b && b.textContent.trim() === "Sessions" && b.getAttribute("aria-label") === "Sessions", "D1: label and aria-label are Sessions");
  ok(r && r.querySelectorAll("button").length === 1, "D1: the model's nested control button is removed");
  ok(r && !r.querySelector("kbd,[data-cds=Badge],[id],[aria-current],[data-nav-item]"), "D1: no kbd, badge, id, aria-current or data-nav-item carried over");
  ok(r && r.querySelectorAll("svg").length === 1 && r.querySelector("svg").getAttribute("class") === "ico", "D1: one icon, with the model icon's class");
  ok(document.getElementById("art").textContent === "Artifacts", "D1: the model row itself is untouched");
  ok(!b.classList.contains("cdb-sessions-row-active") && !b.hasAttribute("aria-current"), "D1: inactive off the sessions page");

  b.click();
  ok(navs.length === 1 && navs[0].to === "/epitaxy/sessions", "D2: click navigates via the router to /epitaxy/sessions");

  document.documentElement.setAttribute("data-cdb-test-path", "/epitaxy/sessions");
  document.getElementById("nav").appendChild(document.createElement("i"));
  later(step3);
});
function step3() {
  var r = rowEl()[0], b = r.querySelector("button");
  ok(b.getAttribute("aria-current") === "page" && b.classList.contains("cdb-sessions-row-active"), "D3: active on /epitaxy/sessions");
  ok(getComputedStyle(b).backgroundColor !== "rgba(0, 0, 0, 0)", "D3: the stylesheet paints the active row");

  document.documentElement.setAttribute("data-cdb-test-path", "/code/sessions");
  b.click();
  ok(navs.length === 2 && navs[1].to === "/code/sessions", "D4: on /code routes the click goes to /code/sessions");

  // React re-render: Search's wrapper is replaced, our row moves to the end.
  var nav = document.getElementById("nav");
  var ws = document.getElementById("w-search"), fresh = ws.cloneNode(true);
  nav.replaceChild(fresh, ws);
  nav.appendChild(r);
  later(step5);
}
function step5() {
  var rs = rowEl();
  ok(rs.length === 1 && rs[0].previousElementSibling && rs[0].previousElementSibling.id === "w-search", "D5: after a re-render the row is moved back after Search, not duplicated");

  rs[0].remove();
  later(function () {
    ok(rowEl().length === 1, "D6: a removed row is re-inserted");
    sideFiber.memoizedProps.frameMode = "chat";
    document.documentElement.setAttribute("data-cdb-test-path", "/new");
    document.getElementById("nav").appendChild(document.createElement("i"));
    later(step7);
  });
}
function step7() {
  ok(rowEl().length === 1, "D7: row stays present on the Chat tab");
  rowEl()[0].querySelector("button").click();
  ok(navs.length === 3 && navs[2].to === "/recents", "D7: clicking on Chat tab navigates to /recents");
  document.documentElement.setAttribute("data-cdb-test-path", "/recents");
  document.getElementById("nav").appendChild(document.createElement("i"));
  later(function () {
    var cb = rowEl()[0] && rowEl()[0].querySelector("button");
    ok(cb && cb.getAttribute("aria-current") === "page" && cb.classList.contains("cdb-sessions-row-active"), "D7: active on /recents");
    document.documentElement.setAttribute("data-cdb-test-path", "/code/artifact/abc");
    document.getElementById("nav").appendChild(document.createElement("i"));
    later(function () {
      ok(rowEl().length === 0, "D7: hidden on /code/artifact views");
      sideFiber.memoizedProps.frameMode = "code";
      document.documentElement.setAttribute("data-cdb-test-path", "/code/sessions");
      document.getElementById("nav").appendChild(document.createElement("i"));
      later(function () {
        ok(rowEl().length === 1, "D7: back on the Code tab the row returns");
        run(true);
        later(step8);
      });
    });
  });
}
function step8() {
  ok(rowEl().length === 1, "D8: a second enabled run does not duplicate the row");
  var search = document.querySelector("#w-search");
  search.parentNode.removeChild(search);
  later(function () {
    var r = rowEl()[0];
    ok(r && r.nextElementSibling && r.nextElementSibling.id === "w-more", "D8: without Search the row goes before More");
    ok(!searchWarned(), "D8: a Search row missing for a moment is not logged");
    sweeps(32, function () {
      ok(searchWarned(), "D8: a Search row that stays missing is logged");
      step8b();
    });
  });
}
function step8b() {

    // Edit sidebar & More menu: unchecking hides the sidebar row and adds a More menu item.
    var editRow = document.querySelector("[data-cdb-sessions-edit-row]");
    ok(!!editRow && editRow.querySelector('[role="checkbox"]').getAttribute("aria-checked") === "true", "D8b: Edit sidebar gets checked Sessions row");
    ok(!document.querySelector("[data-cdb-sessions-more-item]"), "D8b: no More item while pinned");
    editRow.click();
    ok(pinnedCalls.length === 1 && pinnedCalls[0] === false, "D8b: unchecking persists pinned=false");
    ok(rowEl().length === 0 && editRow.querySelector('[role="checkbox"]').getAttribute("aria-checked") === "false", "D8b: unchecking removes sidebar row and updates checkbox");
    var moreItem = document.querySelector("[data-cdb-sessions-more-item]");
    ok(!!moreItem && moreItem.textContent.trim() === "Sessions" && moreItem.nextElementSibling && moreItem.nextElementSibling.getAttribute("role") === "separator", "D8b: More menu gets Sessions item before separator");
    moreItem.click();
    ok(navs.length === 4 && navs[3].to === "/code/sessions", "D8b: clicking More item navigates to /code/sessions");
    editRow.click();
    ok(pinnedCalls.length === 2 && pinnedCalls[1] === true && rowEl().length === 1 && !document.querySelector("[data-cdb-sessions-more-item]"), "D8b: re-checking restores sidebar row and removes More item");
    editRow.click();
    ok(!!document.querySelector("[data-cdb-sessions-more-item]"), "D8b: uncheck again before teardown");

    run(false);
    ok(rowEl().length === 0 && !document.querySelector("[data-cdb-sessions-edit-row]") && !document.querySelector("[data-cdb-sessions-more-item]") && !window.__cdbSidebarSessions, "D9: enabled:false removes the row, edit row, more item, and the instance");
    document.getElementById("nav").appendChild(document.createElement("i"));
    later(step10);
}
function step10() {
  ok(rowEl().length === 0, "D9: nothing comes back after teardown");
  run(false);
  ok(rowEl().length === 0 && !window.__cdbSidebarSessions, "D9: a disabled run on a clean page installs nothing");
  // No router reachable from the sidebar: the history fallback is used and logged.
  sideFiber.return = null;
  run(true);
  later(function () {
    var b = rowEl()[0] && rowEl()[0].querySelector("button");
    var threw = false;
    try { b.click(); } catch (e) { threw = true; }
    ok(!threw && warns.some(function (w) { return w.indexOf("[cdb-sidebar-sessions] anchor:router") === 0; }), "D10: no router: fallback runs without throwing and logs anchor:router");
    step11();
  });
}
function step11() {
  var nav = document.getElementById("nav");
  sideFiber.memoizedProps.frameMode = "chat";
  document.documentElement.setAttribute("data-cdb-test-path", "/recents");
  rowEl().forEach(function (n) { n.remove(); });
  nav.innerHTML =
    '<div id="w-search"><button data-action="search">Search</button></div>' +
    '<div data-row class="hit-row">' +
      '<span class="df-leading-slot"><span data-cds="Icon">&#xE017;</span></span>' +
      '<a href="/artifacts"><span>Artifacts</span></a>' +
      '<div data-row-controls><button type="button">+</button></div>' +
    '</div>';
  later(function () {
    var r = rowEl()[0];
    ok(!!r && r.querySelectorAll("svg").length === 1, "D11 shape1: exactly one svg in Chat-tab sibling-slot row");
    ok(!!r && r.querySelector(".df-leading-slot svg") === r.querySelector("svg"), "D11 shape1: svg sits inside .df-leading-slot");
    ok(!!r && r.querySelectorAll('[data-cds="Icon"]').length === 0 && !/\\p{Co}/u.test(r.textContent), "D11 shape1: no leftover [data-cds=Icon] or PUA glyph");
    ok(!!r && r.textContent.trim() === "Sessions", "D11 shape1: textContent is Sessions");
    ok(!!r && getComputedStyle(r).backgroundColor !== "rgba(0, 0, 0, 0)", "D11 shape1: data-row wrapper paints active background on /recents");

    rowEl().forEach(function (n) { n.remove(); });
    nav.innerHTML =
      '<div id="w-search"><button data-action="search">Search</button></div>' +
      '<a data-row href="/artifacts">' +
        '<span class="df-leading-slot"><span data-cds="Icon">&#xE017;</span></span>' +
        '<span>Artifacts</span>' +
        '<svg class="extra"></svg>' +
      '</a>';
    later(function () {
      var r2 = rowEl()[0];
      ok(!!r2 && r2.querySelectorAll("svg").length === 1, "D11 shape2: exactly one svg when trailing svg existed");
      ok(!!r2 && r2.querySelector(".df-leading-slot svg") === r2.querySelector("svg"), "D11 shape2: svg sits inside .df-leading-slot");
      ok(!!r2 && r2.querySelectorAll('[data-cds="Icon"]').length === 0 && !/\\p{Co}/u.test(r2.textContent), "D11 shape2: no leftover [data-cds=Icon] or PUA glyph");
      ok(!!r2 && r2.textContent.trim() === "Sessions", "D11 shape2: textContent is Sessions");
      ok(!!r2 && getComputedStyle(r2).backgroundColor !== "rgba(0, 0, 0, 0)", "D11 shape2: data-row anchor paints active background on /recents");
      step12();
    });
  });
}
function step12() {
  var nav = document.getElementById("nav");
  sideFiber.memoizedProps.frameMode = "chat";
  document.documentElement.setAttribute("data-cdb-test-path", "/recents");
  nav.innerHTML =
    '<div id="w-search"><button data-action="search">Search</button></div>' +
    '<div data-row="" data-testid="sidebar-edit-header"><h2>Edit sidebar</h2><button type="button">Done</button></div>' +
    '<div data-testid="sidebar-edit-rows">' +
      '<div data-edit-room="shown"></div>' +
      '<div data-row="" data-edit-box="projects">' +
        '<span class="df-leading-slot"><span data-cds="Icon">&#xE017;</span></span>' +
        '<span class="min-w-0 flex-1"><span>Projects</span></span>' +
        '<button type="button" data-edit-item="projects" aria-label="Hide Projects"><svg class="grip"></svg></button>' +
      '</div>' +
      '<div data-row="" data-edit-box="line" data-edit-line=""><div data-edit-slot=""><span>Drag here to hide</span></div></div>' +
      '<div data-edit-room="more"></div>' +
      '<div><button type="button">Reset</button></div>' +
    '</div>';
  later(function () {
    ok(rowEl().length === 0, "D12: normal Sessions nav row is hidden while inline Edit sidebar is open");
    var container = document.querySelector('[data-testid="sidebar-edit-rows"]');
    var inlineRow = container && container.querySelector('[data-cdb-sessions-inline-edit]');
    var line = container && container.querySelector('[data-edit-line]');
    ok(!!inlineRow && !inlineRow.hasAttribute("data-in-more"), "D12: inline Edit row inserted as shown (no data-in-more)");
    ok(!!inlineRow && !!line && (inlineRow.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0, "D12: inline Edit row sits before [data-edit-line]");
    ok(!!inlineRow && inlineRow.textContent.trim() === "Sessions", "D12: inline Edit row label is Sessions");
    ok(!!inlineRow && !!inlineRow.querySelector(".df-leading-slot svg") && !!inlineRow.querySelector("button svg.grip") && inlineRow.querySelectorAll("svg").length === 2 && inlineRow.querySelectorAll('[data-cds="Icon"]').length === 0, "D12: inline Edit row replaces leading icon and preserves grip svg");

    var beforePinned = pinnedCalls.length;
    inlineRow.click();
    ok(pinnedCalls.length === beforePinned + 1 && pinnedCalls[pinnedCalls.length - 1] === false, "D12: clicking inline Edit row persists pinned=false");
    ok(inlineRow.hasAttribute("data-in-more") && (line.compareDocumentPosition(inlineRow) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0, "D12: unpinned inline Edit row moves after [data-edit-line] with data-in-more");
    ok(inlineRow.querySelector("button").getAttribute("aria-label") === "Show Sessions", "D12: grip aria-label updates to Show Sessions");

    var resetBtn = Array.prototype.filter.call(container.querySelectorAll("button"), function (b) { return b.textContent.trim() === "Reset"; })[0];
    resetBtn.click();
    ok(pinnedCalls.length === beforePinned + 2 && pinnedCalls[pinnedCalls.length - 1] === true, "D12: clicking Reset restores pinned=true");
    ok(!inlineRow.hasAttribute("data-in-more") && (inlineRow.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0, "D12: Reset moves inline Edit row back before [data-edit-line]");

    nav.innerHTML =
      '<div id="w-search"><button data-action="search">Search</button></div>' +
      '<div data-row class="hit-row"><span class="df-leading-slot"><span data-cds="Icon">&#xE017;</span></span><a href="/artifacts"><span>Artifacts</span></a></div>';
    later(function () {
      ok(rowEl().length === 1 && !document.querySelector('[data-cdb-sessions-inline-edit]'), "D12: closing inline Edit sidebar restores normal Sessions row");
      step13();
    });
  });
}
// The rows as measured on claude.ai (v20.3155.1, 2026-12-25): the shortcut hint is
// a data-cds="Shortcut" box with a "+" between two <kbd> caps. Code tab rows are
// ul > li > button, with Search alone in its ul, Chat tab rows are the button or link itself.
var HINT = '<span class="flex shrink-0 items-center grow"><span aria-hidden="true" data-cds="Shortcut" data-variant="text"><kbd>Ctrl</kbd><span>+</span><kbd>K</kbd></span></span>';
var ICON = '<span data-cds="Icon" aria-hidden="true">&#xE017;</span>';
function codeRow(id, attrs, label, hint) {
  return '<ul role="none" data-look="hub" id="' + id + '"><li class="sb-row group hit-row" data-row=""><button type="button" data-row-nav="" data-row-main-button="" ' + attrs + ' class="sb-row-main hit-row-main">' +
    '<span class="sb-row-title"><span data-row-label=""><span data-cds="OverflowTooltip"><span class="cds-fade-words">' + label + '</span></span>' + hint + '</span>' +
    '<span class="df-leading-slot order-first">' + ICON + '</span></span></button></li></ul>';
}
function chatRow(id, tag, attrs, label) {
  return '<' + tag + ' id="' + id + '" ' + attrs + ' class="sb-row group" data-row="" data-row-nav="" data-row-main-button="">' + ICON + '<span>' + label + '</span><i class="contents">' + HINT + '</i></' + tag + '>';
}
function fresh(mode, path, html) {
  run(false);
  warns.length = 0;
  sideFiber.memoizedProps.frameMode = mode;
  document.documentElement.setAttribute("data-cdb-test-path", path);
  document.getElementById("nav").innerHTML = html;
  run(true);
}
function step13() {
  fresh("code", "/epitaxy", codeRow("w-new", 'aria-keyshortcuts="Control+n"', "New", HINT) + codeRow("w-search", 'data-action="search" aria-keyshortcuts="Control+k"', "Search", HINT) +
    codeRow("w-projects", 'data-nav-item="epitaxy-projects"', "Projects", "") + codeRow("w-more", 'data-nav-item="more" aria-label="More navigation items"', "More", ""));
  sweeps(32, function () {
    var r = rowEl()[0];
    ok(rowEl().length === 1 && r.previousElementSibling.id === "w-search", "D13: Code tab, measured rows: the row sits right after Search");
    ok(!searchWarned(), "D13: Code tab, measured rows: a Search row with a shortcut hint is not logged as missing");
    fresh("chat", "/new", chatRow("w-new", "a", 'href="/new" data-action="new" aria-keyshortcuts="Control+n"', "New") + chatRow("w-search", "button", 'data-action="search" aria-keyshortcuts="Control+k"', "Search") +
      '<div id="w-projects" class="sb-row group" data-row="" data-nav-item="projects">' + ICON + '<a href="/projects"><span>Projects</span></a></div>');
    // As many scans as a warning needs, or this check could pass by being early.
    sweeps(32, function () {
      ok(rowEl().length === 1 && rowEl()[0].previousElementSibling.id === "w-search", "D13: Chat tab, measured rows: the row sits right after Search");
      ok(!searchWarned(), "D13: Chat tab, measured rows: no anchor:search line");
      // Only New and Search to copy from, and no data-action: found by label alone.
      fresh("code", "/epitaxy", codeRow("w-new", "", "New", HINT) + codeRow("w-search", "", "Search", HINT));
      later(function () {
        var r3 = rowEl()[0];
        ok(!!r3 && r3.previousElementSibling.id === "w-search", "D13: a Search row with a shortcut hint is found by its label");
        ok(!!r3 && r3.textContent.trim() === "Sessions" && !r3.querySelector('kbd,[data-cds="Shortcut"]'), "D13: a row copied from Search carries no shortcut hint");
        // No Search, no More, and a New row that only its data-action names.
        fresh("chat", "/new", chatRow("w-new", "a", 'href="/new" data-action="new"', "Start") +
          '<div id="w-projects" class="sb-row group" data-row="" data-nav-item="projects">' + ICON + '<a href="/projects"><span>Projects</span></a></div>');
        later(function () {
          ok(rowEl().length === 1 && rowEl()[0].previousElementSibling.id === "w-new", "D13: without Search and More, New is found by its data-action and the row goes after it");
          console.warn = origWarn;
          document.getElementById("out").textContent = lines.join("\\n");
        });
      });
    });
  });
}
</script>
</body>
</html>`;
    writeFileSync(htmlPath, html, "utf8");
    // The steps that repeat a scan until it counts as settled need more than the default 5 s.
    const dom = dumpDom(chromium, htmlPath, ["--virtual-time-budget=20000"]);
    const probeLines = readProbe(dom, "out");
    if (!probeLines || !probeLines.length || (probeLines.length === 1 && probeLines[0] === "")) {
      ok(false, "Chromium DOM suite wrote results into #out");
    } else {
      for (const l of probeLines) ok(l.startsWith("PASS "), l.replace(/^(PASS|FAIL)\s+/, ""));
    }
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log("\nE. Pristine tmp/app.asar.contents bundle check");
{
  if (!patchBinOk) {
    console.log("  SKIP patch binary not compiled");
  } else if (!existsSync(PRISTINE) || /__cdb/.test(readFileSync(PRISTINE, "utf8"))) {
    console.log("  SKIP tmp/app.asar.contents/.vite/build/index.js missing or already patched");
  } else {
    const dir = mkdtempSync(join(tmpdir(), "cdb-sbs-pristine-"));
    const copy = join(dir, "index.js");
    writeFileSync(copy, readFileSync(PRISTINE));
    ok(spawnSync(PATCH_BIN, [copy], { encoding: "utf8" }).status === 0, "pristine bundle: first patch run exits 0");
    const after1 = readFileSync(copy, "utf8");
    ok(after1.split(MARKER).length - 1 === 1, "pristine bundle: marker present once");
    ok(spawnSync(PATCH_BIN, [copy], { encoding: "utf8" }).status === 0 && readFileSync(copy, "utf8") === after1,
      "pristine bundle: second run is idempotent");
    ok(spawnSync(process.execPath, ["--check", copy]).status === 0, "pristine bundle: passes node --check");
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
if (skippedTools.length > 0) process.exit(SKIP_EXIT);
process.exit(0);
