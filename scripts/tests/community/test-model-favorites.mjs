#!/usr/bin/env node
/*
 * test-model-favorites.mjs - the "Model favorites" community switch
 * (patches/community/add_feature_model_favorites.nim ->
 * js/model_favorites_main.js + js/model_favorites_page.js +
 * js/model_favorites.css).
 *
 * Runs the real main module with electron shimmed and a temporary userData dir
 * (off by default, .jsonc precedence, option clean-up), checks the Extra
 * settings wiring, runs the compiled patch on a bundle-head fixture, then drives
 * the real page script in a headless Chromium on a composer shaped like the
 * Code tab's: a model selector whose React props carry catalog, state,
 * onStateChange and onBeforeStateChange.
 *
 * Exit codes follow the repo convention: 0 = PASS, 3 = SKIP, other = FAIL.
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import Module from "node:module";
import { ROOT, SKIP_EXIT, findChromium, dumpDom, readProbe, reporter } from "../lib/theme-engine-harness.mjs";

const read = (p) => readFileSync(join(ROOT, p), "utf8");
const MAIN = read("js/model_favorites_main.js");
const PAGE = read("js/model_favorites_page.js");
const CSS = read("js/model_favorites.css");
const PATCH_BIN = join(ROOT, "patches", "community", "add_feature_model_favorites");
const R = reporter("model favorites");
const dir = mkdtempSync(join(tmpdir(), "cdb-model-favorites-"));
let skipped = false;

// --- main module ------------------------------------------------------------
R.section("main module");
const runs = [];
const wc = {
  isDestroyed: () => false,
  getURL: () => "https://claude.ai/epitaxy",
  insertCSS: () => Promise.resolve("key"),
  removeInsertedCSS: () => Promise.resolve(),
  executeJavaScript: (src) => { runs.push(src); return Promise.resolve(); }
};
const electron = {
  app: { getPath: () => dir, on: () => {}, whenReady: () => Promise.resolve() },
  webContents: { getAllWebContents: () => [wc] }
};
const sandbox = {
  require: (m) => (m === "electron" ? electron : Module.createRequire(import.meta.url)(m)),
  process: { platform: "linux", env: {} }, console, setTimeout, clearTimeout,
  __cdbDiag: () => {}
};
sandbox.globalThis = sandbox;
vm.runInContext(MAIN, vm.createContext(sandbox));
const optsOf = (src) => JSON.parse(/^var __CDB_MODEL_FAVORITES_OPTS=(.*);\n/.exec(src)[1]);

sandbox.__cdbModelFavoritesRefresh();
R.ok(runs.length === 0, "off by default: no page script");
writeFileSync(join(dir, "claude-desktop-extra.json"), JSON.stringify({
  modelFavorites: true, modelFavoritesView: { position: "nowhere", mode: "selected", items: [{ id: "a" }] }
}));
sandbox.__cdbModelFavoritesRefresh();
const first = runs.length ? optsOf(runs[0]) : {};
R.ok(first.enabled === true && first.mode === "selected" && first.items.length === 1, "switch and view reach the page");
R.ok(first.position === "above", "an unknown position falls back to above");
writeFileSync(join(dir, "claude-desktop-extra.json"), JSON.stringify({ modelFavorites: true }));
sandbox.__cdbModelFavoritesRefresh();
const fresh = optsOf(runs[runs.length - 1]);
R.ok(fresh.mode === "selected" && fresh.items.length === 4 && fresh.items[0].id === "latest:opus",
  "without a saved view only the newest of each family shows");
writeFileSync(join(dir, "claude-desktop-extra.jsonc"), '{ "modelFavorites": false, // off\n }');
sandbox.__cdbModelFavoritesRefresh();
R.ok(optsOf(runs[runs.length - 1]).enabled === false, ".jsonc wins and runs the teardown");

// --- Extra settings wiring ----------------------------------------------------
R.section("settings wiring");
const exMain = read("js/extra_settings_main.js");
const exBridge = read("js/extra_settings_bridge.js");
const exPage = read("js/extra_settings_page.js");
for (const ch of ["cdb-model-favorites:read", "cdb-model-favorites:set", "cdb-model-favorites:view-set"]) {
  R.ok(exMain.includes('"' + ch + '"') && exBridge.includes('"' + ch + '"'), "handler and bridge: " + ch);
}
R.ok(exPage.includes("      renderModelFavoritesRow,"), "row listed on Community Features");

// --- patch ------------------------------------------------------------------
R.section("patch");
if (!existsSync(PATCH_BIN)) {
  R.note("patch binary not compiled - patch checks skipped");
  skipped = true;
} else {
  const fixture = join(dir, "index.js");
  writeFileSync(fixture, '"use strict";const a=1;');
  const one = spawnSync(PATCH_BIN, [fixture]);
  const patched = readFileSync(fixture, "utf8");
  R.ok(one.status === 0 && patched.includes("__CDB_MODEL_FAVORITES__"), "patch injects");
  R.ok(spawnSync(process.execPath, ["--check", fixture]).status === 0, "patched bundle parses");
  R.ok(spawnSync(PATCH_BIN, [fixture]).status === 0 && readFileSync(fixture, "utf8") === patched, "rerun changes nothing");
}

// --- page script ------------------------------------------------------------
R.section("page script");
const chromium = findChromium();
if (!chromium) {
  R.note("no headless Chromium - DOM checks skipped");
  skipped = true;
} else {
  const suite = `
  var out = [], log = [];
  function ok(c, n) { out.push((c ? "PASS " : "FAIL ") + n); }
  var efforts = [{ id: "low", name: "Low" }, { id: "high", name: "High" }];
  var catalog = { models: [
    { id: "opus", name: "Opus", thinking: { effort_options: efforts } },
    { id: "sonnet", name: "Sonnet", thinking: { effort_options: efforts } },
    { id: "haiku", name: "Haiku" },
    { id: "old", name: "Old", section: "deprecated" }
  ] };
  var refuse = false, reached = false;
  var props = {
    catalog: catalog, state: { model: "sonnet" },
    onStateChange: function (next, action) {
      // Upstream drops the pick until the pointer has been on its selector.
      if (!reached) return;
      log.push(action.kind); props = Object.assign({}, props, { state: next }); wire();
    },
    onBeforeStateChange: function () { return !refuse; }
  };
  var trigger = document.getElementById("trigger");
  function wire() {
    trigger["__reactFiber$test"] = { memoizedProps: {}, return: { memoizedProps: props, return: null } };
    trigger.setAttribute("aria-label", "Model: " + props.state.model);
  }
  wire();
  trigger.addEventListener("pointerover", function () { setTimeout(function () { reached = true; }, 20); });
  function bar() { return document.querySelector("[data-cdb-model-favorites]"); }
  function buttons() { return Array.prototype.slice.call(document.querySelectorAll("[data-cdb-model-favorites] .cdb-mf-btn")); }
  function names() { return buttons().map(function (b) { return b.textContent; }).join("|"); }
  function pressed() { return buttons().filter(function (b) { return b.getAttribute("aria-pressed") === "true"; }).map(function (b) { return b.textContent; }).join("|"); }
  function api() { return window.__cdbModelFavorites; }
  function later(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  (async function () {
    await later(400);
    ok(!!bar() && names() === "Opus|Sonnet|Haiku", "all mode lists offered models without deprecated ones: " + names());
    ok(bar().nextElementSibling === document.getElementById("composer"), "bar sits above the composer");
    ok(pressed() === "Sonnet", "active model is marked");
    ok(JSON.parse(localStorage.getItem("cdbModelFavoritesCatalog")).length === 4, "catalog cached for the settings page");
    buttons()[0].click(); await later(400);
    ok(props.state.model === "opus" && pressed() === "Opus", "the first click after a start wakes the selector and switches");
    refuse = true; buttons()[2].click(); await later(400);
    ok(props.state.model === "opus", "a refusing onBeforeStateChange keeps the model");
    refuse = false;
    api().apply({ enabled: true, position: "above", mode: "selected",
      items: [{ id: "haiku" }, { id: "sonnet", effort: "high" }, { id: "opus", selected: false }] });
    await later(400);
    ok(names() === "Haiku|Sonnet High", "selected mode keeps order, effort label and hides unchecked: " + names());
    log.length = 0; buttons()[1].click(); await later(800);
    ok(props.state.model === "sonnet" && props.state.thinking && props.state.thinking.effort === "high" &&
      log.join() === "model,effort", "favorite with effort sets model then effort");
    api().apply({ enabled: true, position: "inline", mode: "all", items: [] });
    await later(400);
    var row = document.getElementById("row");
    ok(bar().parentNode === row, "inline sits next to the model button");
    row.style.width = "150px"; window.dispatchEvent(new Event("resize")); await later(400);
    ok(bar().nextElementSibling === document.getElementById("composer"), "narrow row moves the bar above");
    row.style.width = ""; document.getElementById("composer").style.width = "900px";
    window.dispatchEvent(new Event("resize")); await later(400);
    ok(bar().parentNode === row, "wide again moves it back");
    var wrap = document.getElementById("wrap");
    wrap.appendChild(trigger); row.appendChild(wrap);
    api().apply({ enabled: true, position: "inline", mode: "all", items: [] });
    await later(400);
    ok(bar().parentNode === row && bar().nextElementSibling === wrap, "inline climbs out of a block wrapper into the row");
    catalog.models.push({ id: "opus2", name: "Opus 9.1" },
      { id: "locked", name: "Locked 9", disabled: true, disabled_reason: { message: "Needs a higher plan" } });
    catalog.models[0].name = "Opus 5.6";
    api().apply({ enabled: true, position: "above", mode: "selected",
      items: [{ id: "latest:opus" }, { id: "opus2" }, { id: "locked" }] });
    await later(400);
    ok(names() === "Opus 9.1|Locked 9", "latest entry picks the newest of the family, once: " + names());
    api().apply({ enabled: true, position: "above", mode: "selected",
      items: [{ id: "sonnet", effort: "low" }, { id: "sonnet", effort: "high" }, { id: "sonnet" }] });
    await later(400);
    ok(names() === "Sonnet Low|Sonnet High|Sonnet", "a model can be a favorite once per effort: " + names());
    buttons()[0].click(); await later(800);
    ok(pressed() === "Sonnet Low", "only the entry with the current effort is marked: " + pressed());
    api().apply({ enabled: true, position: "above", mode: "selected",
      items: [{ id: "latest:opus" }, { id: "opus2" }, { id: "locked" }] });
    await later(400);
    log.length = 0; buttons()[1].click(); await later(400);
    ok(log.length === 0 && buttons()[1].getAttribute("aria-disabled") === "true" &&
      buttons()[1].title === "Locked 9: Needs a higher plan", "an unavailable model says why on hover and ignores clicks");
    catalog.models.splice(4, 2); catalog.models[0].name = "Opus";
    props.state = { model: "sonnet" };
    props.effortToggle = { label: "Ultracode", checked: false, onCheckedChange: function (on) {
      props = Object.assign({}, props, { effortToggle: Object.assign({}, props.effortToggle, { checked: on }) }); wire();
    } };
    wire();
    api().apply({ enabled: true, position: "above", mode: "selected",
      items: [{ id: "sonnet" }, { id: "effort:low" }, { id: "ultracode" }] });
    await later(400);
    ok(names() === "Sonnet|Low|Ultracode", "effort levels and Ultracode are entries of their own: " + names());
    buttons()[1].click(); await later(400);
    ok(props.state.model === "sonnet" && props.state.thinking.effort === "low" && pressed() === "Sonnet|Low",
      "an effort entry changes only the effort: " + pressed());
    buttons()[2].click(); await later(700);
    ok(props.effortToggle.checked === true && pressed() === "Sonnet|Low|Ultracode", "Ultracode switches on: " + pressed());
    buttons()[2].click(); await later(700);
    ok(props.effortToggle.checked === false, "and off again");
    api().apply({ enabled: true, position: "above", mode: "all", items: [] });
    await later(400);
    ok(names() === "Opus|Sonnet|Haiku", "effort and Ultracode only show when listed: " + names());
    api().apply({ enabled: true, position: "above", mode: "selected",
      items: [{ id: "opus" }, { id: "divider" }, { id: "sonnet" }, { id: "break" }, { id: "haiku" }, { id: "divider" }] });
    await later(400);
    var parts = Array.prototype.map.call(document.querySelector(".cdb-mf").children, function (n) {
      return n.tagName === "BUTTON" ? n.textContent : n.className;
    }).join("|");
    ok(parts === "Opus|cdb-mf-divider|Sonnet|cdb-mf-break|Haiku|cdb-mf-divider",
      "dividers and line breaks sit where listed, also twice: " + parts);
    var asked = 0, real = props.onBeforeStateChange;
    props.onBeforeStateChange = function () { asked++; return asked === 1 ? new Promise(function () {}) : true; };
    wire();
    api().apply({ enabled: true, position: "above", mode: "all", items: [] });
    await later(400);
    buttons()[0].click(); await later(300); buttons()[2].click(); await later(600);
    ok(props.state.model === "haiku", "a switch the app never answers does not block the next click");
    props.onBeforeStateChange = real; wire();
    buttons()[1].click(); await later(600);
    // React keeps two versions of each fiber; the DOM node holds the one from
    // its first render, which can be the outdated one.
    var root = {};
    var dead = { catalog: catalog, state: { model: "sonnet" }, onStateChange: function () {} };
    var oldSel = { memoizedProps: dead }, newSel = { get memoizedProps() { return props; }, alternate: oldSel };
    var oldHost = { memoizedProps: {}, return: oldSel }, newHost = { memoizedProps: {}, return: newSel, alternate: oldHost };
    var oldTop = { stateNode: root, child: oldSel }, newTop = { stateNode: root, child: newSel, alternate: oldTop };
    oldSel.alternate = newSel; oldSel.child = oldHost; oldSel.return = oldTop;
    newSel.child = newHost; newSel.return = newTop;
    oldHost.alternate = newHost; oldTop.alternate = newTop; root.current = newTop;
    trigger["__reactFiber$test"] = oldHost;
    api().apply({ enabled: true, position: "above", mode: "all", items: [] });
    await later(400);
    buttons()[0].click(); await later(600);
    ok(props.state.model === "opus" && pressed() === "Opus",
      "a stale fiber on the DOM node: the click reaches the live picker: " + pressed());
    // Before its menu was open once, upstream's selector gets one empty function
    // as both pick handlers; the working ones sit in the props above it.
    var empty = function () {}, picked = [];
    var opened = { model: "sonnet" };
    function closed() {
      props = { catalog: catalog, state: opened, onStateChange: empty };
      trigger["__reactFiber$test"] = { memoizedProps: {}, return: { memoizedProps: props, return: {
        memoizedProps: { onModelPick: empty, onEffortPicked: function () { empty(); } }, return: {
          memoizedProps: { onModelPick: empty, onEffortPicked: empty }, return: { memoizedProps: { children: [] }, return: {
            memoizedProps: {
              onModelPick: function (id) { picked.push(id); opened = { model: id }; closed(); },
              onEffortPicked: function (effort, how) {
                picked.push(effort + ":" + how.defaultWritten);
                opened = { model: opened.model, thinking: { type: "effort", effort: effort } }; closed();
              }
            }, return: null } } } } } };
    }
    closed();
    api().apply({ enabled: true, position: "above", mode: "selected",
      items: [{ id: "opus", effort: "high" }, { id: "effort:low" }] });
    await later(400);
    buttons()[0].click(); await later(600);
    ok(picked.join() === "opus,high:false", "the menu was never open: model and effort still switch: " + picked);
    buttons()[1].click(); await later(400);
    ok(picked[2] === "low:false", "the menu was never open: an effort entry still switches: " + picked);
    props = { catalog: catalog, state: { model: "opus" }, onBeforeStateChange: function () { return !refuse; },
      onStateChange: function (next, action) { log.push(action.kind); props = Object.assign({}, props, { state: next }); wire(); } };
    wire();
    api().apply({ enabled: true, position: "above", mode: "all", items: [] });
    await later(400);
    buttons()[1].click(); await later(600);
    api().apply({ enabled: true, position: "float", mode: "all", items: [] });
    await later(400);
    ok(bar().parentNode === document.body && buttons().length === 3, "float panel lists the favorites");
    document.querySelector(".cdb-mf-fold").click(); await later(400);
    ok(names() === "Sonnet", "collapsed float shows the active model only");
    api().apply({ enabled: true, position: "above", mode: "all", items: [] });
    var mascot = document.createElement("div");
    mascot.setAttribute("data-page-clawd", "resident");
    document.body.appendChild(mascot); await later(300);
    var unasked = getComputedStyle(bar()).paddingRight;
    api().apply({ enabled: true, position: "above", mode: "all", clawdSpace: true, items: [] });
    await later(400);
    var asked = getComputedStyle(bar()).paddingRight;
    mascot.remove(); await later(300);
    ok(unasked !== "80px" && asked === "80px" && getComputedStyle(bar()).paddingRight === unasked,
      "the bar leaves room for the mascot only when asked to: " + unasked + "/" + asked);
    // An answer streaming in must not cost a scan; the selector's own text must.
    var scans = 0, query = document.querySelectorAll;
    var chat = document.body.appendChild(document.createElement("p")).appendChild(document.createTextNode(""));
    var label = trigger.appendChild(document.createTextNode("a"));
    await later(400);
    document.querySelectorAll = function (q) { if (q === '[data-cds="ModelSelector"]') scans++; return query.call(document, q); };
    for (var n = 0; n < 20; n++) { chat.data += "word "; await later(20); }
    await later(300);
    var idle = scans;
    label.data = "b"; await later(300);
    delete document.querySelectorAll;
    ok(idle === 0 && scans > 0, "streaming text costs no scan, the selector's text does: " + idle + "/" + scans);
    api().apply({ enabled: false }); await later(300);
    ok(!bar(), "switching off removes the bar");
    document.getElementById("out").textContent = out.join("\\n");
  })();`;
  const html = `<!doctype html><html data-cdb-test-path="/epitaxy"><head><meta charset="utf-8"><style>
    body{font:13px sans-serif} #composer{width:600px} #row{display:flex;gap:4px} ${CSS}</style></head><body>
    <div id="app"><div id="composer"><div contenteditable="true">x</div>
    <div id="row"><button>+</button><span style="flex:1"></span><div id="wrap"><button data-cds="ModelSelector" id="trigger">Model</button></div></div></div></div>
    <pre id="out"></pre>
    <script>localStorage.clear(); var __CDB_MODEL_FAVORITES_OPTS={"enabled":true,"position":"above","mode":"all","items":[]};</script>
    <script>${PAGE}</script><script>${suite}</script></body></html>`;
  const htmlPath = join(dir, "page.html");
  writeFileSync(htmlPath, html);
  const lines = readProbe(dumpDom(chromium, htmlPath, ["--virtual-time-budget=40000"]), "out");
  if (!lines || !lines[0]) R.ok(false, "page suite produced no result");
  else R.lines(lines);
}

rmSync(dir, { recursive: true, force: true });
// A passing run that had to leave checks out reports SKIP, not PASS.
if (skipped) {
  R.note("some checks skipped");
  process.on("exit", (code) => { if (code === 0) process.exitCode = SKIP_EXIT; });
}
R.done();
