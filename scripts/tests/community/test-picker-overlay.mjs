#!/usr/bin/env node
/*
 * test-picker-overlay.mjs - headless-Chromium tests for the theme picker page's
 * OVERLAY bar (js/theme_picker_page.html, delivered by
 * patches/community/add_feature_theme_picker.nim).
 *
 * `themeOverlay` merges one theme's tokens over whatever theme is picked, which the
 * grid alone cannot show: the picked card looks active while something else
 * recolors the app. The page therefore carries a bar between the header and the
 * sections, and the active card a badge. Pinned here:
 *   - overlay active   -> bar names it, offers "Turn off", active card says "overlay"
 *   - Turn off         -> the bar switches to the select + Apply form, badge gone
 *   - pick + Apply     -> back to the active form with the new name
 *   - nothing active and nothing to pick -> no bar at all
 *   - a bridge WITHOUT the overlay calls (older preload, or the gaming harness's
 *     stub) -> no bar, and the page still renders
 * plus two source assertions: the preload exposes the three calls and the patch
 * registers the three channels they invoke.
 *
 * Ahead of those, and without a browser: the injected Ctrl+Shift+T handler runs
 * against a stub Electron. Switch on -> the picker opens and the event is
 * default-prevented (upstream's reopen shortcut never sees the key); switch off
 * -> untouched; the picker's own window -> untouched.
 *
 * The same module's start-up log line has to reach claude-patches.log, whose sink
 * only exists after "ready".
 *
 * The page is used verbatim; only the bridge is a stub with mutable state.
 *
 * Usage: node scripts/tests/community/test-picker-overlay.mjs [--keep]
 *        (exit 3 = SKIP, 1 = FAIL)
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import vm from "node:vm";
import { ROOT, Skip, findChromium, dumpDom, readProbe, reporter, runSuite } from "../lib/theme-engine-harness.mjs";
import { checkStripper, stripperIn } from "../lib/settings-writer.mjs";
import { startupLogChecks } from "../lib/startup-log.mjs";

const argv = process.argv.slice(2);
const KEEP = argv.includes("--keep");

const V = (bg, fg, ac) => ({ "--bg-000": bg, "--bg-100": bg, "--text-000": fg, "--accent-brand": ac });
const ENTRIES = [
  { name: "mario", displayName: "Mario", source: "builtin", category: "gaming", light: V("204 100% 96%", "222 66% 13%", "1 79% 49%"), dark: V("20 36% 11%", "40 60% 96%", "6 90% 44%") },
  { name: "nord", displayName: "Nord", source: "builtin", category: "", light: V("0 0% 100%", "220 16% 22%", "213 32% 48%"), dark: V("220 16% 22%", "218 27% 94%", "193 43% 68%") },
  { name: "mine", displayName: "Mine", source: "custom", category: "", light: V("0 0% 100%", "0 0% 10%", "20 90% 50%"), dark: V("0 0% 8%", "0 0% 96%", "20 90% 60%") },
];
// What __cdbThemes.overlays() answers: user/generator themes, hidden first. The
// hidden one is the matugen template, which the grid never lists.
const OVERLAYS = [
  { name: "wallpaper-accent", displayName: "Wallpaper accent", hidden: true, source: "custom" },
  { name: "mine", displayName: "Mine", hidden: false, source: "custom" },
];
const ACTIVE = "mario";

// One bridge, mutable: setOverlay() records the call and flips what overlay()
// answers next, exactly like the engine.
function bridge(overlay, overlays, withOverlayApi) {
  return `<script>
window.__setCalls = [];
window.__overlay = ${JSON.stringify(overlay)};
window.cdbThemes = {
  list: function () { return Promise.resolve({ ok: true, entries: ${JSON.stringify(ENTRIES)} }); },
  active: function () { return Promise.resolve({ ok: true, name: ${JSON.stringify(ACTIVE)} }); },
  apply: function () { return Promise.resolve({ ok: true, saved: "claude-desktop-extra.jsonc" }); },
  close: function () {}
};
${withOverlayApi ? `
window.cdbThemes.overlay = function () { return Promise.resolve({ ok: true, overlay: window.__overlay }); };
window.cdbThemes.overlays = function () { return Promise.resolve({ ok: true, entries: ${JSON.stringify(overlays)} }); };
window.cdbThemes.setOverlay = function (name) {
  window.__setCalls.push(name);
  window.__overlay = name || null;
  return Promise.resolve({ ok: true, overlay: window.__overlay, changed: true, saved: "claude-desktop-extra.jsonc" });
};` : ""}
</script>
<pre id="probe" style="position:fixed;left:-9999px"></pre>
`;
}

const PROBE_HEAD = `<script>
var lines = [];
function ok(c, label, extra) { lines.push((c ? "PASS " : "FAIL ") + label + (extra ? "  -> " + extra : "")); }
function $(id) { return document.getElementById(id); }
function activeCard() { return document.querySelector('.card[aria-pressed="true"]'); }
function badgeShown() {
  var c = activeCard();
  var b = c && c.querySelector(".card-ov");
  return !!b && getComputedStyle(b).display !== "none";
}
function waitFor(cond, next, tries) {
  tries = (tries === undefined) ? 60 : tries;
  if (cond() || tries <= 0) { next(); return; }
  setTimeout(function () { waitFor(cond, next, tries - 1); }, 25);
}
function finish() { $("probe").textContent = lines.join("\\n"); }
`;

// Scenario A: an overlay is active, then it is turned off, then another is applied.
const PROBE_FLOW = PROBE_HEAD + `
function stepActive() {
  var bar = $("overlay-bar");
  ok(!bar.hidden, "the bar is shown while an overlay is active");
  ok(bar.querySelector(".overlay-k") && bar.querySelector(".overlay-k").textContent === "Overlay", "it is labelled Overlay");
  ok(bar.querySelector(".overlay-name") && bar.querySelector(".overlay-name").textContent === "Wallpaper accent",
     "it names the overlay by display name, resolved from overlays() even though the grid never lists a hidden theme",
     bar.querySelector(".overlay-name") && bar.querySelector(".overlay-name").textContent);
  ok(/merges its colors over every theme you pick/.test(bar.textContent), "it says what the overlay does");
  ok(!!$("overlay-off") && $("overlay-off").textContent === "Turn off", "it offers Turn off");
  ok(!$("overlay-pick"), "no select while one is active");
  ok(activeCard() && activeCard().dataset.name === "mario", "the picked theme is still the active card");
  ok(badgeShown(), "the active card carries the overlay badge");
  ok(activeCard().querySelector(".card-ov").textContent === "overlay", "the badge reads overlay");
  var others = [].slice.call(document.querySelectorAll('.card[aria-pressed="false"] .card-ov'))
    .filter(function (b) { return getComputedStyle(b).display !== "none"; });
  ok(others.length === 0, "no other card shows the badge");
  ok(document.querySelector("main > section").id === "sec-stock" && $("overlay-bar").nextElementSibling === $("main"),
     "the bar sits between the header and the sections");
  $("overlay-off").click();
  waitFor(function () { return !!$("overlay-pick"); }, stepOff);
}
function stepOff() {
  var bar = $("overlay-bar");
  ok(window.__setCalls.join(",") === "", 'Turn off called setOverlay("")', JSON.stringify(window.__setCalls));
  ok(!bar.hidden, "the bar stays, now as the picker form, because there are candidates");
  var sel = $("overlay-pick");
  ok(!!sel, "it has a select");
  var opts = sel ? [].slice.call(sel.options).map(function (o) { return o.value + "=" + o.textContent; }).join("|") : "";
  ok(opts === "=none|wallpaper-accent=Wallpaper accent|mine=Mine",
     "the select lists none first, then every candidate in engine order (hidden first)", opts);
  ok(!!$("overlay-apply") && $("overlay-apply").textContent === "Apply", "it offers Apply");
  ok($("overlay-apply").disabled, "Apply is disabled while none is selected");
  ok(!$("overlay-off"), "no Turn off while nothing is active");
  ok(!badgeShown(), "the badge left the active card");
  ok(activeCard() && activeCard().dataset.name === "mario", "the picked theme did not change");
  sel.value = "mine";
  sel.dispatchEvent(new Event("change"));
  ok(!$("overlay-apply").disabled, "choosing a candidate enables Apply");
  $("overlay-apply").click();
  waitFor(function () { return !!$("overlay-off"); }, stepReapplied);
}
function stepReapplied() {
  ok(window.__setCalls.join(",") === ",mine", "Apply called setOverlay with the chosen name", JSON.stringify(window.__setCalls));
  var name = $("overlay-bar").querySelector(".overlay-name");
  ok(!!name && name.textContent === "Mine", "the bar now names the new overlay", name && name.textContent);
  ok(badgeShown(), "the badge is back on the active card");
  ok($("toast").textContent.indexOf("Overlay Mine on") === 0, "the toast confirms it", $("toast").textContent);
  finish();
}
window.addEventListener("load", function () {
  waitFor(function () { return document.querySelectorAll(".card").length > 0 && !$("overlay-bar").hidden; }, stepActive);
});
</script>`;

// Scenario B: nothing active, nothing to pick -> no bar.
const PROBE_EMPTY = PROBE_HEAD + `
window.addEventListener("load", function () {
  waitFor(function () { return document.querySelectorAll(".card").length > 0; }, function () {
    var bar = $("overlay-bar");
    ok(!!bar && bar.hidden, "no bar when nothing is active and nothing could be");
    ok(bar.childNodes.length === 0, "and it is empty");
    ok(!badgeShown(), "no badge on the active card");
    ok(activeCard() && activeCard().dataset.name === "mario", "the grid rendered normally");
    finish();
  });
});
</script>`;

// Scenario C: a bridge without the overlay calls -> no bar, page still works.
const PROBE_NOAPI = PROBE_HEAD + `
window.addEventListener("load", function () {
  waitFor(function () { return document.querySelectorAll(".card").length > 0; }, function () {
    ok($("overlay-bar").hidden, "a bridge without overlay()/overlays()/setOverlay() draws no bar");
    ok(document.querySelectorAll(".card").length === ${ENTRIES.length + 1}, "every card still renders", String(document.querySelectorAll(".card").length));
    ok(activeCard() && activeCard().dataset.name === "mario", "the active card is still marked");
    ok(!badgeShown(), "no badge without an overlay");
    finish();
  });
});
</script>`;

// The injected main-process module, assembled from the patch source the way the
// patch does it, run against a stub Electron with a throwaway userData.
// Returns the number of failed checks, so a missing browser cannot turn a failure
// here into a SKIP.
async function mainChecks(report) {
  let fails = 0;
  const r = { ok: (cond, label, extra) => { if (!cond) fails++; report.ok(cond, label, extra); } };
  report.section("Ctrl+Shift+T handler");
  const patch = readFileSync(join(ROOT, "patches/community/add_feature_theme_picker.nim"), "utf8");
  const part = (name) => patch.match(new RegExp("const " + name + ' =\\s*"""([\\s\\S]*?)"""'))[1];
  const literal = (file) => JSON.stringify(readFileSync(join(ROOT, "js", file), "utf8"));
  const source = part("PICKER_JS_HEAD") + literal("theme_picker_page.html") + part("PICKER_JS_MID") +
    literal("theme_picker_preload.js") + part("PICKER_JS_TAIL");

  const userData = mkdtempSync(join(tmpdir(), "cdb-picker-key-"));
  const windows = [];
  let attempt = 0;
  let created;
  class BrowserWindow {
    constructor() {
      this.webContents = { id: 100 + windows.length, on() {} };
      this.focused = 0;
      windows.push(this);
    }
    setMenuBarVisibility() {}
    on() {}
    loadFile() { return Promise.resolve(); }
    isDestroyed() { return false; }
    isMinimized() { return false; }
    show() {}
    focus() { this.focused++; }
  }
  const electron = {
    app: { on: (name, fn) => { if (name === "web-contents-created") created = fn; }, getPath: () => userData },
    BrowserWindow,
    ipcMain: { removeHandler() {}, handle() {} },
    session: { fromPartition: () => ({ setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, on() {} }) },
  };
  const realRequire = createRequire(import.meta.url);
  vm.runInNewContext(source, {
    require: (m) => (m === "electron" ? electron : realRequire(m)),
    process: { platform: "linux" },
    console: { log() {} },
    setTimeout,
    __cdbCustomShortcuts: { isRecording: () => recording },
  });

  // One webContents as the app sees it; returns whether the key was taken.
  const attach = (id) => {
    let handler;
    created({}, { id, on: (name, fn) => { if (name === "before-input-event") handler = fn; } });
    return (over) => {
      let prevented = false;
      handler({ preventDefault: () => { prevented = true; } },
        { type: "keyDown", control: true, shift: true, alt: false, meta: false, key: "T", ...over });
      return prevented;
    };
  };
  const app = attach(1);
  let recording = false;
  const cfg = join(userData, "claude-desktop-extra.jsonc");

  writeFileSync(cfg, '{ "themePicker": false }');
  r.ok(app() === false, "switch off: the event is left to upstream");
  r.ok(windows.length === 0, "switch off: no picker opens");

  writeFileSync(cfg, '{ "themePicker": true }');
  r.ok(app({ shift: false }) === false && app({ key: "r" }) === false && app({ type: "keyUp" }) === false,
    "switch on: other chords and keyUp are left alone");
  recording = true;
  r.ok(app() === false && windows.length === 0, "while Custom Shortcuts records a key: the chord goes to its field, no picker");
  recording = false;
  r.ok(app() === true, "switch on: the event is default-prevented");
  r.ok(windows.length === 1, "switch on: the picker opens");
  r.ok(app() === true && windows.length === 1 && windows[0].focused === 1,
    "pressed again in the app: focuses the open picker, still prevented");

  const own = attach(windows[0].webContents.id);
  r.ok(own() === false, "the picker's own window: the event reaches its page, which closes on it");
  r.ok(windows.length === 1 && windows[0].focused === 1, "the picker's own window: nothing is opened or focused");

  report.section("start-up log line");
  await startupLogChecks(r.ok, {
    label: "picker", source, startup: [/^\[ThemePicker\] Ctrl\+Shift\+T armed/],
    electron: () => ({
      ...electron,
      BrowserWindow: class { constructor() { throw new Error("window " + attempt + ";"); } },
    }),
    trigger: (b, n) => { attempt = n; b.ctx.__cdbOpenThemePicker(); },
    line: (n) => "could not open the picker: window " + n + ";",
  });

  rmSync(userData, { recursive: true, force: true });
  return fails;
}

await runSuite(async () => {
  const r = reporter("Theme picker: overlay bar (headless Chromium)");
  const mainFails = await mainChecks(r);
  const chromium = findChromium();
  if (!chromium) {
    if (mainFails) r.done();
    throw new Skip("no chromium/chrome on this machine");
  }

  const html = readFileSync(join(ROOT, "js/theme_picker_page.html"), "utf8");
  const out = mkdtempSync(join(tmpdir(), "cdb-picker-ov-"));

  const scenarios = [
    ["active-then-off-then-apply", bridge("wallpaper-accent", OVERLAYS, true), PROBE_FLOW],
    ["nothing-to-show", bridge(null, [], true), PROBE_EMPTY],
    ["bridge-without-overlay-api", bridge(null, [], false), PROBE_NOAPI],
  ];
  for (const [name, br, probe] of scenarios) {
    r.section(name);
    const pagePath = join(out, name + ".html");
    writeFileSync(pagePath, html.replace("<body>", "<body>" + br).replace("</body>", probe + "</body>"));
    const dom = dumpDom(chromium, pagePath, ["--window-size=1100,900"]);
    const lines = readProbe(dom, "probe");
    if (!lines || lines.length === 1 && lines[0] === "") {
      r.ok(false, "the page never wrote its results");
      console.log(dom.slice(0, 2000));
      continue;
    }
    r.lines(lines);
  }

  // Source assertions: the bridge and the channels the page relies on.
  r.section("preload + patch");
  const preload = readFileSync(join(ROOT, "js/theme_picker_preload.js"), "utf8");
  const patch = readFileSync(join(ROOT, "patches/community/add_feature_theme_picker.nim"), "utf8");
  for (const [fn, ch] of [
    ["overlay", "cdb-themes:overlay"], ["overlays", "cdb-themes:overlays"], ["setOverlay", "cdb-themes:set-overlay"],
    ["backdrop", "cdb-themes:backdrop"], ["backdrops", "cdb-themes:backdrops"], ["setBackdrop", "cdb-themes:set-backdrop"]
  ]) {
    r.ok(new RegExp("\\b" + fn + ": function").test(preload) && preload.includes('"' + ch + '"'),
         "the preload exposes " + fn + "() over " + ch);
    r.ok(patch.includes('"' + ch + '":function'), "the patch registers the " + ch + " handler");
  }
  checkStripper(r.ok, "the settings reader of the hotkey", stripperIn(patch, "__cdbPk_strip"));
  r.ok(patch.includes('"not supported by this build"'), "the patch guards an engine without overlay support");
  r.ok(patch.includes('"\\"cdb-themes:set-overlay\\""'), "set-overlay is an end-state marker of the patch");
  r.ok(patch.includes('"\\"cdb-themes:set-backdrop\\""'), "set-backdrop is an end-state marker of the patch");

  if (KEEP) r.note("pages kept at " + out);
  else rmSync(out, { recursive: true, force: true });
  r.done();
});
