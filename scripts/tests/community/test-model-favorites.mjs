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
 * onStateChange and onBeforeStateChange. A second page repeats upstream's own
 * component chain (host, selector, handlers); with tmp/ion-dist present the last
 * section checks that upstream's code still has those shapes.
 *
 * Exit codes follow the repo convention: 0 = PASS, 3 = SKIP, other = FAIL.
 */
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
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
  var refuse = false;
  var props = {
    catalog: catalog, state: { model: "sonnet" },
    onStateChange: function (next, action) {
      log.push(action.kind); props = Object.assign({}, props, { state: next }); wire();
    },
    onBeforeStateChange: function () { return !refuse; }
  };
  var trigger = document.getElementById("trigger");
  // Upstream's composer component: the one that knows the saved model.
  var HOST = { memoizedProps: { savedModel: "x", onModelPick: function () {}, onEffortPicked: function () {} }, return: null };
  function wire() {
    trigger["__reactFiber$test"] = { memoizedProps: {}, return: { memoizedProps: props, return: HOST } };
    trigger.setAttribute("aria-label", "Model: " + props.state.model);
  }
  wire();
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
    ok(JSON.parse(localStorage.getItem("cdbModelFavoritesCatalog")).length === 3, "offered models cached for the settings page");
    buttons()[0].click(); await later(400);
    ok(props.state.model === "opus" && pressed() === "Opus", "the first click after a start switches");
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
    document.getElementById("composer").style.width = "150px"; window.dispatchEvent(new Event("resize")); await later(600);
    ok(bar().nextElementSibling === document.getElementById("composer"), "narrow row moves the bar above");
    document.getElementById("composer").style.width = "900px";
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
    ok(parts === "Opus|cdb-mf-divider|Sonnet|cdb-mf-break|Haiku",
      "dividers and line breaks sit where listed, a divider at the end is left out: " + parts);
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
    var oldTop = { stateNode: root, child: oldSel }, newTop = { memoizedProps: HOST.memoizedProps, stateNode: root, child: newSel, alternate: oldTop };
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
            memoizedProps: { savedModel: "x",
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
    ok(picked.join() === "opus,high:true", "the menu was never open: model and effort still switch: " + picked);
    buttons()[1].click(); await later(400);
    ok(picked[2] === "low:true", "the menu was never open: an effort entry still switches: " + picked);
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

  // --- a second page, with fixtures shaped like upstream's code (v20.10192.1) ---
  // zed (the composer's host, savedModel) > zA (the Code selector) > Rm > Root.
  // onStateChange is Root's: it writes the default, then calls Rm's handlers.
  const real = `
  var out = [];
  function ok(c, n) { out.push((c ? "PASS " : "FAIL ") + n); }
  function later(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function $(id) { return document.getElementById(id); }
  var warnings = [], realWarn = console.warn;
  console.warn = function (line) { warnings.push(String(line)); };
  function said(text) { return warnings.filter(function (w) { return w.indexOf(text) !== -1; }).length; }
  var levels = [{ id: "low", name: "Low" }, { id: "high", name: "High" }, { id: "max", name: "Max" }];
  var MODELS = [
    { id: "claude-opus-5-6", name: "Opus 5.6", section: "main", thinking: { effort_options: levels } },
    { id: "claude-sonnet-5-6", name: "Sonnet 5.6", section: "main", thinking: { effort_options: levels } },
    { id: "claude-haiku-5-5", name: "Haiku 5.5", section: "main", thinking: { effort_options: levels } },
    { id: "claude-opus-4-6", name: "Claude Opus 4.6", section: "overflow", thinking: { effort_options: levels } }
  ];
  function upstreamEmpty() {}
  // One selector: s holds what the host component would.
  function selector(node, s) {
    s.log = []; s.saved = []; s.opened = !!s.opened; s.model = s.model || "claude-haiku-5-5"; s.effort = s.effort || "low";
    s.pickModel = s.pickModel || function (id) { s.model = id; s.draw(); };
    s.draw = function () {
      var host = {
        onModelPick: function (id) { s.log.push("model:" + id); s.pickModel(id); },
        onEffortPicked: function (effort, how) { s.log.push("effort:" + effort + ":" + how.defaultWritten); s.effort = effort; s.draw(); }
      };
      if (!s.form) { host.savedModel = s.model; host.sessionRef = { id: "local_1" }; }
      var held = !s.opened && !s.form && !s.children;
      var zA = { showEffortSection: true, placement: s.placement, skipEffortDefaultWrite: s.skip, effortOverride: s.effort,
        onModelPick: held ? upstreamEmpty : host.onModelPick, onEffortPicked: held ? upstreamEmpty : host.onEffortPicked };
      function skips(e) { return typeof s.skip === "function" ? s.skip(e) : !!s.skip; }
      var rm = { surface: "code", skipEffortDefaultWrite: s.skip, onModelPick: zA.onModelPick,
        onEffortPicked: function (e) { zA.onEffortPicked(e, { defaultWritten: !skips(e) }); } };
      var root = {
        catalog: { models: s.models || MODELS }, effortToggle: s.toggle,
        state: { model: s.model, thinking: { type: "effort", effort: s.effort } },
        onBeforeStateChange: s.before,
        onStateChange: function (next, action) {
          if (action.kind === "model") { rm.onModelPick(action.modelId); return; }
          if (!skips(action.effort)) s.saved.push(action.effort);
          rm.onEffortPicked(action.effort);
        }
      };
      function up(props, parent) { return { memoizedProps: props, return: parent }; }
      node["__reactFiber$x"] = up({}, up(root, up(rm, up(zA, up({ value: 1 }, up(host, null))))));
      node.setAttribute("aria-label", "Model: " + s.model + " " + s.effort);
    };
    s.draw();
    return s;
  }
  function buttons() { return Array.prototype.slice.call(document.querySelectorAll("[data-cdb-model-favorites] .cdb-mf-btn")); }
  function names() { return buttons().map(function (b) { return b.textContent; }).join("|"); }
  function parts() { return Array.prototype.map.call(document.querySelector(".cdb-mf").children, function (n) { return n.tagName === "BUTTON" ? n.textContent : n.className.slice(7); }).join("|"); }
  async function show(items, more) {
    window.__cdbModelFavorites.apply(Object.assign({ enabled: true, position: "above", mode: "selected", items: items }, more || {}));
    await later(300);
  }
  function dialog(role) { var d = document.createElement("div"); d.setAttribute("role", role || "alertdialog"); d.textContent = "Switch model?"; document.body.appendChild(d); return d; }
  function press(node) { node.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 2, clientY: 2 })); }
  function stored() { return JSON.parse(localStorage.getItem("cdbModelFavoritesCatalog") || "[]").map(function (m) { return m.id; }).join(); }
  (async function () {
    var t = $("trigger"), s = selector(t, {});
    var OPUS = [{ id: "claude-opus-5-6", effort: "high" }, { id: "claude-sonnet-5-6" }, { id: "effort:max" }, { id: "effort:low" }];
    await show(OPUS);
    buttons()[0].click(); await later(500);
    ok(s.log.join() === "model:claude-opus-5-6,effort:high:true" && s.saved.join() === "high",
      "menu never opened: the real handlers get the pick and the default is saved: " + s.log + " / " + s.saved);
    s.skip = function (e) { return e === "max"; }; s.log = []; s.saved = []; s.draw();
    buttons()[2].click(); await later(300); buttons()[3].click(); await later(300);
    ok(s.log.join() === "effort:max:false,effort:low:true" && s.saved.join() === "low",
      "menu never opened: a level upstream does not save as the default is not reported as saved: " + s.log + " / " + s.saved);
    s.skip = true; s.log = []; s.saved = []; s.draw();
    buttons()[2].click(); await later(300);
    ok(s.log.join() === "effort:max:false" && !s.saved.length, "menu never opened: skipEffortDefaultWrite as a boolean: " + s.log);
    s.skip = false; s.opened = true; s.log = []; s.saved = []; s.draw();
    buttons()[3].click(); await later(300);
    ok(s.log.join() === "effort:low:true" && s.saved.join() === "low", "menu opened before: one call each, nothing doubled: " + s.log);

    // The app asks before it switches: the model changes only when confirmed.
    var ask = null, asked = 0;
    s.pickModel = function (id) { asked++; ask = { node: dialog(), yes: function () { ask.node.remove(); setTimeout(function () { s.model = id; s.draw(); }, 100); } }; };
    s.model = "claude-haiku-5-5"; s.effort = "low"; s.log = []; s.draw(); await later(200);
    buttons()[0].click(); await later(6000);
    ok(asked === 1 && s.model === "claude-haiku-5-5" && s.effort === "low", "nothing is switched while the app asks");
    press(ask.node); ask.yes(); await later(500);
    ok(s.model === "claude-opus-5-6" && s.effort === "high", "confirmed after 6 s: the effort follows the model: " + s.model + " " + s.effort);
    s.model = "claude-haiku-5-5"; s.effort = "low"; s.log = []; s.draw(); await later(200);
    buttons()[0].click(); await later(400);
    ask.node.setAttribute("data-closed", ""); await later(100); ask.node.remove();
    press($("editor")); s.model = "claude-opus-5-6"; s.draw(); await later(1500);
    ok(s.effort === "low" && s.log.join() === "model:claude-opus-5-6", "cancelled, then the model chosen in the menu: the effort is left alone: " + s.log);
    s.model = "claude-haiku-5-5"; s.log = []; s.draw(); await later(200);
    buttons()[0].click(); await later(400); ask.node.remove(); await later(1600);
    s.model = "claude-opus-5-6"; s.draw(); await later(600);
    ok(s.effort === "low", "cancelled and left alone: the wanted effort is gone after a moment");
    s.model = "claude-haiku-5-5"; s.log = []; s.draw(); await later(200);
    buttons()[0].click(); await later(400); buttons()[2].click(); await later(300);
    var first = ask; first.yes(); await later(500);
    ok(s.model === "claude-opus-5-6" && s.effort === "max", "a newer click on the bar replaces the waiting effort: " + s.effort);
    ok(said("the model did not change") === 1 && said("the app's question was closed and the model did not change to claude-opus-5-6 (high)") === 1,
      "only the question closed without an answer in time is logged: " + warnings.join(" ; "));
    var toast = document.createElement("div"); toast.setAttribute("data-cds", "Toast"); document.body.appendChild(toast);
    s.pickModel = function () { toast.appendChild(dialog("alertdialog")); };
    s.model = "claude-haiku-5-5"; s.draw(); await later(200);
    buttons()[0].click(); await later(3000);
    ok(said("click: the model did not change to claude-opus-5-6 (high)") === 1, "a toast is no question: the pick is given up and logged");
    toast.remove(); s.pickModel = function (id) { s.model = id; s.draw(); };

    // A dialog that is no question, or upstream's menu, ends the wait.
    var pop, never = function () { pop = dialog("dialog"); };
    s.pickModel = never; s.model = "claude-haiku-5-5"; s.effort = "low"; s.log = []; s.draw(); await later(200);
    buttons()[0].click(); await later(3000);
    s.model = "claude-opus-5-6"; s.draw(); await later(400); pop.remove();
    ok(s.effort === "low", "a popover that opened after the click does not keep the pick waiting: " + s.log);
    s.pickModel = function () { ask = { node: dialog() }; };
    s.model = "claude-haiku-5-5"; s.log = []; s.draw(); await later(200);
    buttons()[0].click(); await later(300);
    t.setAttribute("aria-expanded", "true"); await later(200); t.setAttribute("aria-expanded", "false");
    s.model = "claude-opus-5-6"; s.draw(); await later(400); ask.node.remove();
    ok(s.effort === "low", "upstream's menu opened: the pick is over even with a dialog open: " + s.log);
    s.model = "claude-haiku-5-5"; s.log = []; s.draw(); await later(200);
    buttons()[0].click(); await later(300); press(t); await later(100);
    s.model = "claude-opus-5-6"; s.draw(); await later(400); ask.node.remove();
    ok(s.effort === "low", "so does a press on the model button: " + s.log);
    s.pickModel = function (id) { s.model = id; s.draw(); };
    t.setAttribute("aria-expanded", "true"); s.model = "claude-haiku-5-5"; s.log = []; s.draw(); await later(200);
    buttons()[0].click(); await later(100); t.setAttribute("aria-expanded", "false"); await later(400);
    ok(s.effort === "high", "a menu that was open at the click and closes does not: " + s.log);

    // Upstream saves no effort until its saved model has followed the shown one.
    function lagging(ms) {
      s.pickModel = function (id) {
        s.model = id; s.skip = true; s.draw();
        if (ms) setTimeout(function () { s.skip = function (e) { return e === "max"; }; s.draw(); }, ms);
      };
      s.skip = false; s.model = "claude-haiku-5-5"; s.effort = "low"; s.log = []; s.saved = []; s.draw();
    }
    var open = [true, false];
    for (var k = 0; k < 2; k++) {
      s.opened = open[k]; lagging(60); await later(200);
      buttons()[0].click(); await later(500);
      ok(s.log.join() === "model:claude-opus-5-6,effort:high:true" && s.saved.join() === "high",
        "the effort waits until upstream saves defaults again (menu opened: " + open[k] + "): " + s.log + " / " + s.saved);
    }
    s.opened = true; lagging(0); await later(200);
    buttons()[0].click(); await later(800);
    ok(s.log.join() === "model:claude-opus-5-6", "still not saving: it waits");
    await later(800);
    ok(s.log.join() === "model:claude-opus-5-6,effort:high:false" && !s.saved.length, "a model that is not the saved one: the effort goes out without the default: " + s.log);
    s.log = []; buttons()[3].click(); await later(100);
    ok(s.log.join() === "effort:low:false", "and a later effort pick there does not wait: " + s.log);
    lagging(60); await later(200); buttons()[0].click(); await later(30);
    s.model = "claude-sonnet-5-6"; s.draw(); await later(500);
    ok(s.effort === "low", "another model by the time it could be saved: the effort is dropped: " + s.log);
    s.skip = false; s.pickModel = function (id) { s.model = id; s.draw(); };

    // Superseded while the app is still deciding.
    var answer; s.before = function (n, a) { return a.modelId === "claude-opus-5-6" ? new Promise(function (r) { answer = r; }) : true; };
    s.model = "claude-haiku-5-5"; s.log = []; s.draw(); await later(200);
    buttons()[0].click(); await later(200); buttons()[1].click(); await later(300);
    answer(true); await later(400);
    ok(s.model === "claude-sonnet-5-6" && s.log.join() === "model:claude-sonnet-5-6", "a late answer to an older click changes nothing: " + s.log);
    s.before = undefined; s.draw();

    // Two composers: one goes away while its pick is waiting.
    var two = $("app").cloneNode(true); two.id = "app2"; Array.prototype.forEach.call(two.querySelectorAll("[data-cdb-model-favorites]"), function (b) { b.remove(); });
    document.body.insertBefore(two, $("out"));
    var t2 = two.querySelector('[data-cds="ModelSelector"]'), s2 = selector(t2, { opened: true }), give;
    s2.before = function () { return new Promise(function (r) { give = r; }); }; s2.draw();
    s.log = []; await later(400);
    ok(document.querySelectorAll("[data-cdb-model-favorites]").length === 2, "each composer has its bar");
    two.querySelector(".cdb-mf-btn").click(); await later(100);
    two.remove(); give(true); await later(400);
    ok(!s.log.length && !s2.log.length && said("the model button or its page is gone") === 1, "a composer that is gone: its pick goes nowhere, one log line: " + s.log + "/" + s2.log);

    // Scope: the same selector in a form.
    var before = stored();
    t.remove(); $("wrap").appendChild(t);
    selector(t, { form: true, placement: "row", skip: true, models: [{ id: "__default", name: "Default" }].concat(MODELS) });
    await later(400);
    ok(!document.querySelector("[data-cdb-model-favorites]") && stored() === before, "a form with the same selector: no bar, stored list untouched");
    s = selector(t, { placement: "chin", children: true }); await later(400);
    ok(buttons().length === 4, "the start page's composer has placement chin, and its bar");
    document.documentElement.setAttribute("data-cdb-test-path", "/epitaxy/project/p1");
    $("editor").focus(); t.setAttribute("aria-label", "x"); await later(400);
    ok(!buttons().length, "no bar on a project page");
    document.documentElement.setAttribute("data-cdb-test-path", "/epitaxy/local_1");
    t.setAttribute("aria-label", "y"); await later(400);
    ok(buttons().length === 4, "a session has it");

    // What the list holds.
    s.models = MODELS.concat([
      { id: "default", name: "Default (recommended)", section: "main" }, { id: "claude-opus-9", name: "Opus 9", section: "legacy" },
      { id: "claude-old", name: "Haiku 9", section: "deprecated" }, { id: "claude-x", name: "Anthropic: Haiku 9.5", section: "main" },
      { id: "claude-y", name: "OpenAI: GPT-5.4 Mini", section: "main" }, { id: "claude-z", name: "My Opus 9", section: "main" }]);
    s.draw(); await show([], { mode: "all" });
    ok(names() === "Opus 5.6|Sonnet 5.6|Haiku 5.5|Claude Opus 4.6|Anthropic: Haiku 9.5|OpenAI: GPT-5.4 Mini|My Opus 9", "all models: the rows of upstream's menu: " + names());
    ok(stored() === "claude-opus-5-6,claude-sonnet-5-6,claude-haiku-5-5,claude-opus-4-6,claude-x,claude-y,claude-z", "and the same are stored: " + stored());
    await show([{ id: "latest:opus" }, { id: "latest:haiku" }, { id: "claude-opus-9" }, { id: "default" }]);
    ok(names() === "Opus 5.6|Haiku 5.5", "latest entries skip custom, legacy and default rows: " + names());
    var plain = s.models;
    s.models = [{ id: "o1", name: "Opus 5.6 1M", section: "main", supports_1m_context: true }, MODELS[3],
      { id: "s1", name: "Sonnet 5.6 1\\u00a0jt", section: "main", supports_1m_context: true }, MODELS[1], { id: "c", name: "Haiku 9.5 1M", section: "main" }, MODELS[2]];
    s.draw(); await show([{ id: "latest:opus" }, { id: "latest:sonnet" }, { id: "latest:haiku" }]);
    ok(names() === "Opus 5.6 1M|Sonnet 5.6|Haiku 5.5", "latest: a 1M row counts, the plain row wins a tie: " + names());
    ok(JSON.parse(localStorage.getItem("cdbModelFavoritesCatalog"))[0].long === true, "the stored list says which rows are 1M rows");
    s.models = plain; s.draw(); await later(200);
    await show([{ id: "claude-x" }, { id: "claude-y" }, { id: "claude-opus-5-6" }], { position: "inline" });
    ok(buttons()[1].getAttribute("data-cdb-short") === "OpenAI: GPT-5.4 Mini" && buttons()[2].getAttribute("data-cdb-short") === "Opus", "short labels: a family for a family's model only");

    // Ultracode.
    var LIST = [{ id: "divider" }, { id: "claude-opus-5-6" }, { id: "divider" }, { id: "ultracode" }, { id: "divider" }, { id: "claude-haiku-5-5" }, { id: "divider" }, { id: "effort:none" }];
    s.models = undefined; s.draw(); await show(LIST);
    ok(parts() === "Opus 5.6|divider|Haiku 5.5", "no Ultracode here: the entry goes, one divider stays: " + parts());
    levels.push({ id: "ultracode", name: "Ultracode" }); s.log = []; s.draw(); await show(LIST);
    ok(parts() === "Opus 5.6|divider|Ultracode|divider|Haiku 5.5", "Ultracode as an effort level: " + parts());
    buttons()[1].click(); await later(300);
    ok(s.log.join() === "effort:ultracode:true" && buttons()[1].getAttribute("aria-pressed") === "true", "and it switches the effort: " + s.log);
    levels.pop(); s.effort = "low"; s.draw(); await show([{ id: "ultracode" }, { id: "break" }]);
    ok(!document.querySelector("[data-cdb-model-favorites]"), "a list with no button left draws no bar");

    // The mouse: only the buttons take it.
    await show([{ id: "claude-opus-5-6" }]);
    var bar = document.querySelector(".cdb-mf"), box = bar.getBoundingClientRect(), under = document.createElement("button");
    under.style.cssText = "position:fixed;left:" + (box.right - 40) + "px;top:" + box.top + "px;width:30px;height:20px";
    document.body.insertBefore(under, document.body.firstChild);
    ok(getComputedStyle(bar).pointerEvents === "none" && getComputedStyle(buttons()[0]).pointerEvents === "auto" &&
      document.elementFromPoint(box.right - 25, box.top + 5) === under, "the empty part of the bar lets the mouse through");
    under.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: box.right - 25, clientY: box.top + 5 }));
    ok(said("covered:") === 0, "a press there is no 'covered' warning");
    var b0 = buttons()[0].getBoundingClientRect(), at = { bubbles: true, clientX: b0.left + 5, clientY: b0.top + 5 };
    var over = dialog("dialog"), inner = over.appendChild(document.createElement("button"));
    inner.dispatchEvent(new PointerEvent("pointerdown", at)); over.remove();
    ok(said("covered:") === 0, "nor is a press in a dialog over the bar");
    under.dispatchEvent(new PointerEvent("pointerdown", at));
    ok(said("covered:") === 1, "a press on a button that lands elsewhere is one");
    under.remove();
    await show([{ id: "claude-opus-5-6" }], { position: "float" });
    var panel = document.querySelector(".cdb-mf-float"), edge = panel.getBoundingClientRect();
    ok(document.elementFromPoint(edge.left + 2, edge.top + edge.height / 2) === panel, "the floating panel is solid: a click on its edge stays on it");
    var grip = document.querySelector(".cdb-mf-grip"), g = grip.getBoundingClientRect();
    grip.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, clientX: g.left + 2, clientY: g.top + 2 }));
    document.dispatchEvent(new MouseEvent("mousemove", { clientX: 102, clientY: 82 }));
    document.dispatchEvent(new MouseEvent("mouseup", {}));
    ok(Math.abs(grip.getBoundingClientRect().left - 100) < 1, "and drags the panel");

    // Inline: the bar's own row grows and an outer row overflows.
    $("composer").style.width = "300px"; $("outer").style.cssText = "display:flex";
    $("row").style.cssText = "display:flex;flex:0 0 auto";
    await show([{ id: "claude-opus-5-6", effort: "high" }, { id: "claude-sonnet-5-6", effort: "high" }, { id: "claude-haiku-5-5", effort: "high" }, { id: "claude-opus-4-6", effort: "high" }], { position: "inline" });
    await later(500);
    ok(document.querySelector(".cdb-mf").getAttribute("data-cdb-model-favorites") === "above", "an outer row overflows: the bar goes above");
    $("composer").style.width = "1100px"; window.dispatchEvent(new Event("resize")); await later(300);
    ok(document.querySelector(".cdb-mf").parentNode === $("row"), "with room it goes back");
    var stray = $("composer").appendChild(document.createElement("div"));
    stray.style.cssText = "width:1500px;height:1px";
    await show([{ id: "claude-opus-5-6" }], { position: "inline" });
    ok(document.querySelector(".cdb-mf").parentNode === $("row"), "an overflow that is there without the bar does not move it");
    stray.remove();
    $("composer").style.width = "442px"; $("wide").style.cssText = "flex:0 0 600px";
    await show([{ id: "claude-opus-5-6" }], { position: "inline" });
    await later(500);
    var one = document.querySelector(".cdb-mf").getAttribute("data-cdb-model-favorites");
    ok(one === "above", "a bar that adds to an overflow counts too: " + one);
    ok(said("inline-narrow") === 1, "moving above is logged once");
    // Upstream shortens its own labels a moment after the row got too full.
    $("wide").style.cssText = "flex:0 0 380px"; await show([], {}); // no bar
    var watch = new MutationObserver(function () {
      if ($("row").querySelector(".cdb-mf")) setTimeout(function () { $("wide").style.cssText = "flex:0 0 100px"; }, 50);
    });
    watch.observe($("row"), { childList: true });
    var seen = [], eye = setInterval(function () { var m = document.querySelector(".cdb-mf"); if (m) seen.push(m.getAttribute("data-cdb-model-favorites") + (m.classList.contains("cdb-mf-compact") ? " short" : "")); }, 20);
    await show([{ id: "claude-opus-5-6", effort: "high" }], { position: "inline" }); await later(500);
    clearInterval(eye); watch.disconnect();
    seen = seen.filter(function (v, i) { return v !== seen[i - 1]; }).join();
    ok(seen === "inline", "a row that makes room a moment later keeps the bar, with full labels: " + seen);
    // A decision stands: more scans measure nothing.
    var styled = 0, realStyle = window.getComputedStyle, scanned = 0, realQuery = document.querySelectorAll;
    window.getComputedStyle = function (n, x) { styled++; return realStyle.call(window, n, x); };
    document.querySelectorAll = function (q) { if (q === '[data-cds="ModelSelector"]') scanned++; return realQuery.call(document, q); };
    for (var r = 0; r < 5; r++) { document.body.appendChild(document.createElement("i")); await later(130); }
    window.getComputedStyle = realStyle; delete document.querySelectorAll;
    ok(scanned >= 4 && styled === 0, "a settled inline bar is not measured again by later scans: " + scanned + "/" + styled);
    ok(said("no-composer") === 0 && said("switch-failed") === 0, "no other warnings: " + warnings.join(" ; "));
    $("out").textContent = out.join("\\n");
  })();`;
  const realHtml = `<!doctype html><html data-cdb-test-path="/epitaxy"><head><meta charset="utf-8"><style>
    body{font:13px sans-serif} #composer{width:600px} #row{display:flex;gap:4px} ${CSS}</style></head><body>
    <div id="app"><div id="composer"><div contenteditable="true" id="editor">x</div>
    <div id="outer"><span id="wide"></span><div id="row"><button>+</button><div id="wrap"><button data-cds="ModelSelector" id="trigger">Model</button></div></div></div></div></div>
    <pre id="out"></pre>
    <script>localStorage.clear(); var __CDB_MODEL_FAVORITES_OPTS={"enabled":true,"position":"above","mode":"selected","items":[]};</script>
    <script>${PAGE}</script><script>${real}</script></body></html>`;
  const realPath = join(dir, "real.html");
  writeFileSync(realPath, realHtml);
  R.section("page script on upstream's shapes");
  const realLines = readProbe(dumpDom(chromium, realPath, ["--virtual-time-budget=90000"]), "out");
  if (!realLines || !realLines[0]) R.ok(false, "the second page suite produced no result");
  else R.lines(realLines);
}

// --- upstream's shapes ------------------------------------------------------
// What the page script relies on, found by structure in the bundled claude.ai copy.
R.section("upstream shapes (tmp/ion-dist)");
const assets = join(ROOT, "tmp", "ion-dist", "assets", "v1");
if (!existsSync(assets)) {
  R.note("no tmp/ion-dist - shape checks skipped");
  skipped = true;
} else {
  const I = "[\\w$]+";
  // Follows a name through imports, exports and "a=b" to the function it stands for.
  const bodyOf = (file, name) => {
    const E = (n) => n.replace(/\$/g, "\\$&");
    for (let hop = 0; hop < 8; hop++) {
      const text = readFileSync(join(assets, file), "utf8"), at = "(?<![\\w$.])" + E(name);
      const fn = new RegExp("function " + E(name) + "\\(([^)]*)\\)\\{(.{0,40})").exec(text) ||
        new RegExp(at + "=\\(([^)]*)\\)=>\\{(.{0,40})").exec(text);
      if (fn) return fn[2];
      const same = new RegExp(at + "=(" + I + ")[,;]").exec(text);
      if (same) { name = same[1]; continue; }
      const from = [...text.matchAll(/import\{([^}]*)\}from"\.\/([^"]+)"/g)].map((m) => {
        const hit = m[1].split(",").map((x) => x.split(" as ")).find((x) => x[x.length - 1] === name);
        return hit && [m[2], hit[0]];
      }).find(Boolean);
      if (!from) return null;
      file = from[0];
      const list = /export\{([^}]*)\}/g, other = readFileSync(join(assets, file), "utf8");
      let local = from[1];
      for (const m of other.matchAll(list)) {
        const hit = m[1].split(",").map((x) => x.split(" as ")).find((x) => x[x.length - 1] === from[1]);
        if (hit) local = hit[0];
      }
      name = local;
    }
    return null;
  };
  const SHAPES = [
    ["both pick handlers are one empty function until the menu was opened", `!${I}&&!${I}\\.children&&\\{onModelPick:(${I}),onEffortPicked:\\1\\}`],
    ["the composer's host spreads them over the selector's props and overrides skipEffortDefaultWrite", `\\{\\.\\.\\.${I},onModelPick:${I},offersMax:${I},\\.\\.\\.${I},[^}]*skipEffortDefaultWrite:${I}`],
    ["only the composer's host knows the saved model", `startedHere:${I},savedModel:${I}\\.${I},composerModelConfig:`],
    ["the selector consults skipEffortDefaultWrite, writes the default, then reports the pick", `${I}\\(${I}\\.skipEffortDefaultWrite,${I}\\)\\|\\|${I}\\(${I},[^;]{0,60}\\),${I}\\.onEffortPicked\\?\\.\\(`],
    ["defaultWritten is the opposite of the skip", `\\{defaultWritten:!${I}\\(${I},${I}\\)\\}`],
    ["the skip is a function of the effort or a boolean", `function ${I}\\((${I}),(${I})\\)\\{return typeof \\1==.function.\\?\\1\\(\\2\\):!!\\1\\}`],
    ["a model pick is {kind:\"model\",modelId}", `\\{kind:.model.,modelId:${I}`],
    ["an effort pick is {kind:\"effort\",effort}", `\\{kind:.effort.,effort:${I}`],
    ["the trigger carries data-cds=\"ModelSelector\"", `.data-cds.:.ModelSelector.`],
    ["the host skips the default while its saved model is another one", `${I}=${I}\\|\\|${I}\\.skipEffortDefaultWrite,`],
    ["a 1M row gets its suffix in the selector, behind a blank", `\\.supports_1m_context\\)\\{let ${I}=${I}\\(${I},.1M.,.[^)]*\\);${I}\\(\\{name:\`\\$\\{${I}\\.name\\} \\$\\{${I}\\}\``],
    ["the confirmation dialog is data-cds=\"ConfirmationDialog\"", `.data-cds.:.ConfirmationDialog.`],
    ["the menu lists the sections main and overflow", `section:${I}\\}\\)=>${I}===.overflow.\\)`]
  ].map(([name, re]) => ({ name, re: new RegExp(re), hit: "" }));
  for (const f of readdirSync(assets).filter((n) => n.endsWith(".js"))) {
    const text = readFileSync(join(assets, f), "utf8");
    if (!/ModelSelector|onEffortPicked|skipEffortDefaultWrite|effort/.test(text)) continue;
    for (const s of SHAPES) if (!s.hit && s.re.test(text)) { s.hit = f; s.first = s.re.exec(text)[1]; }
  }
  for (const s of SHAPES) R.ok(!!s.hit, s.name + (s.hit ? " (" + s.hit + ")" : ""));
  const body = SHAPES[0].hit ? bodyOf(SHAPES[0].hit, SHAPES[0].first) : null;
  R.ok(body !== null && body.startsWith("}"), "and that function is empty: " + JSON.stringify(body && body.slice(0, 20)));
}

rmSync(dir, { recursive: true, force: true });
// A passing run that had to leave checks out reports SKIP, not PASS.
if (skipped) {
  R.note("some checks skipped");
  process.on("exit", (code) => { if (code === 0) process.exitCode = SKIP_EXIT; });
}
R.done();
