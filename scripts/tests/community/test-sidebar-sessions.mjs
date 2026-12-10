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
  ok(on.js.length === 1 && /var __CDB_SIDEBAR_SESSIONS_OPTS=\{"enabled":true\};/.test(on.js[0]), "1P page: page script runs with enabled:true");
  ok(on.css.length === 1, "1P page: stylesheet inserted");
  ok(on3p.js.length === 1, "3P app://localhost page is injected");
  ok(setup.js.length === 0 && other.js.length === 0, "3P setup page and foreign hosts are skipped");

  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), '// off here\n{"sidebarSessions": false,}\n');
  t.sandbox.__cdbSidebarSessionsRefresh();
  await wait();
  ok(on.js.length === 2 && /"enabled":false/.test(on.js[1]), "refresh with the .jsonc off sends the teardown run");
  ok(on.removed.length === 1, "refresh off drops the stylesheet");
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
  ok(/var FEATURE_GROUPS = [\s\S]*?renderJiraTrackerRow,\s*renderSidebarSessionsRow/.test(pageSrc), "row listed in the Code group");
  ok(/"cdb-sidebar-sessions:read"[\s\S]*?"cdb-sidebar-sessions:set"/.test(main), "both handlers exist");
  ok(/__cdbSidebarSessionsRefresh\(\)/.test(main), "the set handler refreshes open pages");
  ok(/sidebarSessionsRead[\s\S]*?sidebarSessionsSet/.test(bridge), "the bridge exposes the pair");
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
<pre id="out"></pre>
<script>
var lines = [];
window.onerror = function (m, src, line) { lines.push("FAIL uncaught: " + m + " @" + line); document.getElementById("out").textContent = lines.join("\\n"); };
function ok(c, n) { lines.push((c ? "PASS " : "FAIL ") + n); }
var navs = [];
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
    document.getElementById("nav").appendChild(document.createElement("i"));
    later(step7);
  });
}
function step7() {
  ok(rowEl().length === 0, "D7: no row on the Chat tab");
  sideFiber.memoizedProps.frameMode = "code";
  document.getElementById("nav").appendChild(document.createElement("i"));
  later(function () {
    ok(rowEl().length === 1, "D7: back on the Code tab the row returns");
    run(true);
    later(step8);
  });
}
function step8() {
  ok(rowEl().length === 1, "D8: a second enabled run does not duplicate the row");
  var search = document.querySelector("#w-search");
  search.parentNode.removeChild(search);
  later(function () {
    var r = rowEl()[0];
    ok(r && r.nextElementSibling && r.nextElementSibling.id === "w-more", "D8: without Search the row goes before More");
    ok(warns.some(function (w) { return w.indexOf("[cdb-sidebar-sessions] anchor:search") === 0; }), "D8: the missing Search anchor is logged");
    run(false);
    ok(rowEl().length === 0 && !window.__cdbSidebarSessions, "D9: enabled:false removes the row and the instance");
    document.getElementById("nav").appendChild(document.createElement("i"));
    later(step10);
  });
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
    console.warn = origWarn;
    document.getElementById("out").textContent = lines.join("\\n");
  });
}
</script>
</body>
</html>`;
    writeFileSync(htmlPath, html, "utf8");
    const dom = dumpDom(chromium, htmlPath);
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
