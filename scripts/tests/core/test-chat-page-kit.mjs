#!/usr/bin/env node
/*
 * test-chat-page-kit.mjs - the shared plumbing of the chat features
 * (patches/core/add_feature_chat_page_kit.nim -> js/chat_page_kit_main.js +
 * js/chat_page_kit_page.js).
 *
 *   A. the real main module in vm with a fake electron: registration in both
 *      orders, nothing injected while every feature is off, host filter (through
 *      the real js/sender_guard.js), .jsonc precedence, refresh on and off,
 *      stylesheets, one document after another, faults of one feature
 *   B. the JSONC reader against js/extra_settings_main.js's
 *   C. the compiled patch on a bundle-head fixture and on the pristine bundle
 *   D. the page helper in headless Chromium on fake pages. Every fake says where
 *      its shape was measured; see baseline/CHAT_FEATURES_ANCHORS.md
 *
 * Exit codes follow the repo convention: 0 = PASS, 3 = SKIP, other = FAIL.
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import Module from "node:module";
import { findChromium, dumpDom, readProbe } from "../lib/theme-engine-harness.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const MAIN = join(ROOT, "js/chat_page_kit_main.js");
const PAGE = join(ROOT, "js/chat_page_kit_page.js");
const GUARD = join(ROOT, "js/sender_guard.js");
const PATCH_BIN = join(ROOT, "patches/core/add_feature_chat_page_kit");
const PRISTINE = join(ROOT, "tmp/app.asar.contents/.vite/build/index.js");
const MARKER = "globalThis.__cdbPageFeature = Object.freeze(";
const HELPER = "__CDB_CHAT_PAGE_KIT_PAGE_SRC__"; // what the unpatched main module sends as the helper
const SKIP_EXIT = 3;

let pass = 0, fail = 0;
const skipped = [];
const ok = (c, n) => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log("  FAIL " + n); } };
const count = (s, part) => s.split(part).length - 1;

if (!existsSync(MAIN) || !existsSync(PAGE)) {
  console.log("  FAIL js/chat_page_kit_* missing");
  console.log("\n0 passed, 1 failed");
  process.exit(1);
}

const tmp = mkdtempSync(join(tmpdir(), "cdb-kit-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
let dirN = 0;

/** Boot the real module. o: { before: defs queued first, json, jsonc, guard: false, platform, noDiag } */
function boot(o = {}) {
  const dir = mkdtempSync(join(tmp, "ud" + ++dirN + "-"));
  const pages = [], app = {}, diags = [];
  const electron = {
    app: { getPath: () => dir, on: (ev, fn) => { app[ev] = fn; }, whenReady: () => Promise.resolve() },
    webContents: { getAllWebContents: () => pages.map((p) => p.wc) }
  };
  const sandbox = {
    require: (m) => (m === "electron" ? electron : Module.createRequire(import.meta.url)(m)),
    process: { platform: o.platform || "linux", env: {} }, setTimeout, clearTimeout
  };
  sandbox.globalThis = sandbox;
  if (!o.noDiag) sandbox.__cdbDiag = (l) => diags.push(String(l));
  const ctx = vm.createContext(sandbox);
  if (o.guard !== false) vm.runInContext(readFileSync(GUARD, "utf8"), ctx);
  const t = { sandbox, diags, app, pages, dir };
  t.write = (name, text) => writeFileSync(join(dir, "claude-desktop-extra." + name), text);
  if (o.json) t.write("json", o.json);
  if (o.jsonc) t.write("jsonc", o.jsonc);
  // The line a feature runs, whichever side of the kit it is on.
  t.feature = (def) => {
    sandbox.__def = def;
    return vm.runInContext("(globalThis.__cdbPageFeatureQ = globalThis.__cdbPageFeatureQ || []).push(__def)", ctx);
  };
  (o.before || []).forEach(t.feature);
  t.load = () => vm.runInContext(readFileSync(MAIN, "utf8"), ctx);
  t.load();
  t.api = sandbox.__cdbPageFeature;
  // Order as in Electron: created, did-navigate (document committed), dom-ready.
  t.open = (url, step = "ready", more = {}) => {
    const h = {}, p = { js: [], css: [], removed: [], url, dead: false };
    let n = 0;
    p.wc = {
      isDestroyed: () => p.dead, getURL: () => more.wcUrl || p.url, on: (ev, fn) => { h[ev] = fn; },
      mainFrame: {
        isDestroyed: () => more.frameGone === true,
        get url() { return p.url; },
        executeJavaScript: (src) => { p.js.push(src); return p.reject ? Promise.reject(new Error("boom")) : Promise.resolve(more.answer === undefined ? "started" : more.answer); }
      },
      executeJavaScript: () => { throw new Error("must go through the frame"); },
      insertCSS: (css) => { p.css.push(css); if (p.cssFails) return Promise.reject(new Error("css")); const k = "k" + ++n; return p.slowCss ? new Promise((r) => { p.finishCss = () => r(k); }) : Promise.resolve(k); },
      removeInsertedCSS: (k) => { p.removed.push(k); return Promise.resolve(); }
    };
    pages.push(p);
    if (app["web-contents-created"]) app["web-contents-created"]({}, p.wc);
    p.fire = (ev) => h[ev] && h[ev]();
    p.navigate = (u) => { p.url = u; p.fire("did-navigate"); p.fire("dom-ready"); };
    if (step !== "created") p.fire("did-navigate");
    if (step === "ready") p.fire("dom-ready");
    p.runs = (id) => p.js.filter((s) => s.includes('k.apply("' + id + '"') && !s.includes(", null)")).length;
    p.stops = (id) => p.js.filter((s) => s.includes('k.apply("' + id + '", null)')).length;
    return p;
  };
  return t;
}
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const A = (x = {}) => ({ id: "alpha", key: "alphaKey", src: "/*alpha-src*/", ...x });
const B = (x = {}) => ({ id: "beta", key: "betaKey", src: "/*beta-src*/", ...x });
const CHAT = "https://claude.ai/chat/x";

console.log("\nA. Main module");
{
  const t = boot({ before: [A()] });
  ok(t.feature(B()) === true, "a feature after the kit registers through the same line");
  await tick();
  ok(t.diags.includes("[chat-kit] installed; alpha=off beta=off"), "both registration orders are taken; the start line names the states");
  const p = t.open(CHAT);
  await tick();
  ok(p.js.length === 0 && p.css.length === 0, "every feature off: nothing is injected, not even the helper");
  ok(["web-contents-created", "did-navigate", "dom-ready"].every((h) => t.diags.includes("[chat-kit] hook " + h + " seen")), "each hook logs its first call before any early return");
  t.write("json", '{"alphaKey": true}');
  ok(t.api.refresh("alpha") === true && p.js.length === 2, "refresh switches a feature on in an open page, without a reload");
  ok(p.js[0].includes(HELPER) && p.js[1].includes("/*alpha-src*/") && !p.js.join().includes("beta-src"), "the helper goes first, then only the feature that is on");
  const told = (s) => s.split('k.changed("alpha")').length - 1;
  ok(told(p.js[1]) === 1 && p.js[1].indexOf("k.apply(") < p.js[1].indexOf("k.changed("), "a refresh tells the page after the change was applied");
  t.write("json", '{"alphaKey": false}');
  ok(t.api.refresh("alpha") === false && p.stops("alpha") === 1 && p.js.length === 3, "refresh switches it off: one stop run, no helper");
  ok(told(p.js[2]) === 1, "switching off tells it as well");
  { const q = boot({ json: '{"alphaKey": true}', before: [A()] }).open(CHAT); ok(q.js.length > 0 && !q.js.some((c) => told(c)), "a page that is only loaded is told nothing"); }
  t.api.refresh("alpha");
  ok(p.js.length === 3, "a page that does not have the feature gets no stop run");
  ok(t.api.refresh("nobody") === false && t.diags.some((d) => d.includes("refresh nobody: not registered")), "refresh of an unknown id says so");
}
{
  const t = boot({ before: [A({ css: ".a{}" }), B({ hosts: "1p" })], json: '{"alphaKey": true, "betaKey": {"enabled": true}}' });
  const p = t.open(CHAT);
  ok(p.runs("alpha") === 2 && p.runs("beta") === 2, "did-navigate and dom-ready each make one pass; {enabled:true} counts as on");
  await tick();
  ok(p.css.length === 1, "the stylesheet goes in once per document");
  const nav = t.open(CHAT, "navigated");
  ok(nav.runs("alpha") === 1 && nav.css.length === 0, "the script runs at did-navigate; the stylesheet waits for dom-ready");
  for (const [url, a, b, what] of [
    ["app://localhost/new", 2, 0, "3P: hosts \"1p\" keeps a feature out, the default lets it in"],
    ["https://claude.com/chat/x", 2, 2, "claude.com is allowed"],
    ["https://preview.claude.ai/chat/x", 2, 2, "preview.claude.ai is allowed"],
    ["app://localhost/setup-desktop-3p", 0, 0, "the 3P setup wizard is skipped"],
    ["app://localhost/setup-desktop-3p?x=1", 0, 0, "the 3P setup wizard with a query is skipped"],
    ["app://localhost//setup-desktop-3p", 0, 0, "... with two slashes"],
    ["app://localhost/%73etup-desktop-3p/", 0, 0, "... percent-encoded"],
    ["app://localhost/device-code-verify", 0, 0, "the 3P device code page is skipped"],
    ["app://localhost/gateway-admin-3p#x", 0, 0, "the 3P gateway page is skipped"],
    ["app://localhost/setup-desktop-3pages", 2, 0, "a page whose name only begins alike is not"],
    ["blob:https://claude.ai/1-2", 0, 0, "a blob: document is skipped"],
    ["https://claude.ai/login", 2, 2, "the login page is let in (stated in the contract)"],
    ["about:blank", 0, 0, "a pop-out (about:blank) is left alone"],
    ["https://claude.ai.example.com/chat/x", 0, 0, "a lookalike host is skipped"],
    ["https://evil.claude.ai/chat/x", 0, 0, "a subdomain the sender guard does not list is skipped"],
    ["http://claude.ai/chat/x", 0, 0, "plain http is skipped"]
  ]) {
    const q = t.open(url);
    ok(q.runs("alpha") === a && q.runs("beta") === b && (a || q.js.length === 0) && (a || q.css.length === 0), what);
  }
  p.navigate("https://example.com/");
  const before = p.js.length;
  t.write("json", "{}");
  t.api.refresh();
  await tick();
  ok(p.js.length === before && p.removed.length === 0, "a page that went elsewhere gets neither a stop run nor a stylesheet removal");
  ok(nav.stops("alpha") === 1 && nav.stops("beta") === 1, "refresh without an id covers every feature");
}
{
  const t = boot({ before: [A({ css: ".a{}" })], json: '{"alphaKey": true}' });
  const p = t.open(CHAT);
  await tick();
  p.navigate(CHAT);
  await tick();
  ok(p.css.length === 2 && p.removed.length === 0, "a new document gets the stylesheet again; the old key is forgotten with its document");
  p.fire("dom-ready"); await tick();
  ok(p.css.length === 3 && p.removed.join() === "k2", "a second dom-ready without a navigation: the sheet is put in again and the one before taken out");
  t.write("json", "{}");
  const q = t.open(CHAT); // off: nothing
  p.fire("did-navigate"); p.fire("dom-ready");
  ok(q.js.length === 0 && p.stops("alpha") === 0 && p.removed.length === 1, "a navigation after the switch went off sends no stop run into the new document");
  t.write("json", '{"alphaKey": true}'); p.navigate(CHAT); await tick();
  t.write("json", "{}"); t.api.refresh("alpha");
  await tick();
  ok(p.removed.join() === "k2,k4", "switching off removes the stylesheet of the live document");
  t.write("json", '{"alphaKey": true}');
  p.slowCss = true; t.api.refresh("alpha");
  t.write("json", "{}"); t.api.refresh("alpha");
  ok(p.removed.length === 2, "(the insert is still under way)");
  p.finishCss(); await tick();
  ok(p.removed.join() === "k2,k4,k5", "a stylesheet that arrives after the switch went off is removed");
  p.slowCss = false; p.cssFails = true; t.write("json", '{"alphaKey": true}'); t.api.refresh("alpha"); await tick();
  p.cssFails = false; const tried = p.css.length; t.api.refresh("alpha"); await tick();
  ok(p.css.length === tried + 1 && t.diags.some((d) => d.includes("alpha: stylesheet failed: css")), "a stylesheet that failed is tried again at the next pass");
  p.dead = true;
  t.write("json", '{"alphaKey": true}');
  const n = p.js.length;
  t.api.refresh("alpha");
  ok(p.js.length === n, "a destroyed page is skipped");
}
{
  const t = boot({ before: [A()], json: '{"alphaKey": true}', jsonc: '// mine\n{ "alphaKey": false, /* x */ }' });
  const p = t.open(CHAT);
  ok(p.js.length === 0 && t.api.read("alphaKey") === false, "the .jsonc wins over the .json, comments and trailing comma included");
  t.write("jsonc", '{"other": 1}');
  ok(t.api.refresh("alpha") === true && t.api.read("alphaKey") === true && t.api.read("none") === undefined, "a key the .jsonc does not hold comes from the .json; unset is undefined");
  t.write("jsonc", '{"alphaKey": fal');
  ok(t.api.refresh("alpha") === true && t.diags.includes("[chat-kit] claude-desktop-extra.jsonc cannot be parsed, ignored"), "a broken .jsonc is ignored and named in the log");
}
{
  const t = boot({ json: '{"alphaKey": {"mode": "x"}, "betaKey": true, "gammaKey": true}' });
  t.feature(A({ isOn: (v) => !!v && v.mode === "x", opts: (v) => ({ mode: v.mode, text: '"</script>\u2028' }) }));
  t.feature(B({ opts: () => { throw new Error("bad opts"); } }));
  const p = t.open(CHAT);
  ok(p.js.some((s) => s.includes('k.apply("alpha", {"mode":"x","text":')), "isOn and opts get the raw config value; opts reach the page as JSON");
  ok(p.js.every((s) => { new vm.Script(s); return true; }), "what is sent parses as a script");
  ok(p.runs("beta") === 0 && t.diags.some((d) => d.includes("beta: settings callback failed: bad opts")), "a feature whose callback throws stays off, the others run");
  ok(t.feature({ id: "gamma", key: "gammaKey", src: "/*g*/" }) === true && p.runs("gamma") === 1, "a feature that registers after a page is open reaches that page");
  const bad = [[{}, "bad id"], [A(), "id already registered"], [{ id: "x", src: "1" }, "no key"], [{ id: "x", key: "k" }, "no src"], [{ id: "x", key: "k", src: "1", hosts: ["https://claude.ai"] }, "hosts must be"]];
  ok(bad.every(([d, why]) => t.feature(d) === false && t.diags.some((l) => l.includes("registration refused") && l.includes(why))), "faulty and duplicate definitions are refused with the reason");
  p.reject = true; t.api.refresh("alpha"); await tick();
  ok(t.diags.some((d) => /alpha in https:\/\/claude\.ai at refresh: script failed: boom/.test(d)), "a failing script is logged with the origin only");
  ok(!t.diags.join().includes("/chat/"), "no page path reaches the log");
  const api = t.api; t.load();
  ok(t.sandbox.__cdbPageFeature === api && Object.isFrozen(api), "a second evaluation keeps the first, frozen API");
}
{
  const t = boot({ before: [A()], json: '{"alphaKey": true}', guard: false });
  ok(t.open(CHAT).js.length === 0 && t.diags.some((d) => d.includes("no sender guard")), "without the sender guard no page is accepted");
  const on = { before: [A()], json: '{"alphaKey": true}' };
  const f = boot(on);
  ok(f.open(CHAT, "ready", { wcUrl: "https://example.com/" }).runs("alpha") === 2 && f.open("https://example.com/", "ready", { wcUrl: CHAT }).js.length === 0, "the frame's own URL is judged, not the webContents'");
  ok(f.open(CHAT, "ready", { frameGone: true }).js.length === 0, "a frame that is gone is skipped");
  const guarded = f.open(CHAT).js, runAt = (src, protocol, host) => { let hit = 0; const g = { location: { protocol, host }, window: { __cdbChat: { defined: () => true, apply: () => { hit++; return "x"; } } } }; vm.runInNewContext(src, g); return hit; };
  ok(runAt(guarded[1], "https:", "claude.ai") === 1 && runAt(guarded[1], "https:", "evil.example") === 0 && guarded.every((s) => s.startsWith('if (location.protocol + "//" + location.host === "https://claude.ai")')), "the page compares its origin once more before anything runs");
  f.open(CHAT, "ready", { answer: "x\n[quick-entry] forged\u2028" + "A".repeat(1e5) }); await tick();
  ok(f.diags.every((d) => d.length < 400 && !/[\n\u2028]/.test(d)) && f.diags.some((d) => d.includes("x [quick-entry] forged")), "a page's answer is one cut line in the log");
  for (let i = 0; i < 300; i++) f.open(CHAT, "navigated", { answer: "answer " + i });
  await tick(); ok(f.diags.length < 260, "the number of distinct lines is capped (" + f.diags.length + ")");
  ok(boot({ ...on, before: [A({ isOn: (v) => v && 1 })] }).open(CHAT).js.length === 0, "isOn has to answer true itself");
  for (const v of [false, 0, "", "x", [1], () => 1]) {
    const b = boot({ ...on, before: [A({ opts: () => v })] });
    if (b.open(CHAT).js.length || !b.diags.some((d) => d.includes("opts must return an object"))) ok(false, "opts returning " + String(v) + " is refused");
  }
  ok(boot({ ...on, before: [A({ opts: () => null })] }).open(CHAT).js[1].includes('k.apply("alpha", {})'), "opts: only an object is taken, nothing is {}");
  const cap = boot({ ...on, noDiag: true });
  for (let i = 0; i < 400; i++) cap.api.refresh("nobody" + i);
  cap.sandbox.__cdbDiag = (x) => cap.diags.push(x); cap.api.refresh("alpha");
  ok(cap.diags.length === 200, "lines that wait for the log sink are capped (" + cap.diags.length + ")");
  const w = boot({ before: [A()], platform: "win32" });
  ok(!w.app["web-contents-created"] && !w.api, "win32: nothing is installed");
  const l = boot({ before: [A()], noDiag: true });
  await tick();
  l.sandbox.__cdbDiag = (x) => l.diags.push(x);
  l.api.refresh("alpha");
  ok(l.diags[0] === "[chat-kit] installed; alpha=off", "lines from before the log sink exists are kept and come first");
}

console.log("\nB. JSONC reader parity with js/extra_settings_main.js");
{
  const cut = (file, name) => {
    const m = new RegExp("\\n( *)function " + name + "\\(s\\) ?\\{[\\s\\S]*?\\n\\1\\}\\n").exec(readFileSync(join(ROOT, file), "utf8"));
    return m && vm.runInNewContext("(" + m[0].trim() + ")");
  };
  const ours = cut("js/chat_page_kit_main.js", "stripJsonc"), theirs = cut("js/extra_settings_main.js", "__cdbEx_strip");
  const inputs = ['{"a":1,}', '{"a":"//x",/*c*/"b":[1,2,],}', '{"a":"\\"/*",// t\n}', '{"a":1, // x\n /* y */ }', "{", '{"u":"http://x"}/*', '{"a":",}"}', "", "[1,,]"];
  ok(!!ours && !!theirs && inputs.every((s) => ours(s) === theirs(s)), "both readers strip " + inputs.length + " inputs alike");
}

console.log("\nC. Compiled patch");
if (!existsSync(PATCH_BIN)) {
  console.log("  SKIP patch binary not compiled: " + PATCH_BIN + " (cd patches && make)");
  skipped.push("patch-bin");
} else {
  const fixture = join(tmp, "index.js");
  const run = () => spawnSync(PATCH_BIN, [fixture], { encoding: "utf8" });
  const consumer = "(globalThis.__cdbPageFeatureQ=globalThis.__cdbPageFeatureQ||[]).push({});if(globalThis.__cdbPageFeature){}";
  writeFileSync(fixture, '"use strict";' + consumer + "var upstream=1;");
  ok(run().status === 0, "applies on a bundle in which a consumer already names the global");
  const once = readFileSync(fixture, "utf8");
  ok(once.startsWith('"use strict";') && once.endsWith(consumer + "var upstream=1;") && count(once, MARKER) === 1, "after the prologue, once, the rest untouched");
  ok(!once.includes(HELPER) && once.includes("window.__cdbChat = Object.freeze(kit);"), "the page helper is embedded, no placeholder left");
  const embedded = /var HELPER_SRC = ("(?:[^"\\]|\\.)*");/.exec(once);
  ok(!!embedded && JSON.parse(embedded[1]) === readFileSync(PAGE, "utf8"), "the embedded helper equals js/chat_page_kit_page.js (else: touch the .nim and make)");
  ok(spawnSync(process.execPath, ["--check", fixture]).status === 0, "the result passes node --check");
  ok(run().status === 0 && readFileSync(fixture, "utf8") === once, "a second run changes nothing");
  const refuses = (text, what) => { writeFileSync(fixture, text); ok(run().status === 1 && readFileSync(fixture, "utf8") === text, what); };
  refuses(once.replace("no sender guard", "no guard"), "a stale injection fails and writes nothing");
  refuses(once + once, "a double injection fails");
  refuses("var upstream=1;", "a bundle without the \"use strict\" prologue fails");
  if (!existsSync(PRISTINE) || /__cdb/.test(readFileSync(PRISTINE, "latin1"))) {
    console.log("  SKIP no pristine tmp/app.asar.contents");
  } else {
    writeFileSync(fixture, readFileSync(PRISTINE));
    ok(run().status === 0 && run().status === 0 && count(readFileSync(fixture, "utf8"), MARKER) === 1 &&
      spawnSync(process.execPath, ["--check", fixture]).status === 0, "pristine bundle: applies once, idempotent, node --check");
  }
}

// ---------------------------------------------------------------------- the page
// Shapes. "app" = measured in the desktop app 20.3155.2, "browser" = measured on claude.ai in
// Chrome, both on 2026-12-29 where no other date is given; "static" = read in that build's ion-dist.
const FIXTURES = `
var ORG = "11111111-2222-4333-8444-555555555555", CHATID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
var $ = function (id) { return document.getElementById(id); };
var lines = [], warns = [], clicks = [];
function ok(c, n) { lines.push((c ? "PASS " : "FAIL ") + n); }
window.onerror = function (m, s, l) { lines.push("FAIL uncaught: " + m + " @" + l); finish(); };
window.addEventListener("unhandledrejection", function (e) { lines.push("FAIL rejection: " + (e.reason && e.reason.stack)); finish(); });
function finish() { $("out").textContent = lines.join("\\n"); }
var nativeWarn = console.warn;
console.warn = function (m) { warns.push(String(m)); };
function warned(key) { return warns.filter(function (w) { return w.indexOf("[cdb-chat-kit] " + key + ":") === 0; }).length; }
document.addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) clicks.push(b.id); }, true);
function route(p) { document.documentElement.setAttribute("data-cdb-test-path", p); }
// The list numbers its rows (data-rs-index: app), marks the last one
// (data-last-message: live Code tab of 6.28899.6, issue #359; static, caeeae807) and puts a
// position on each article (static, caeeae807), on the first row of a turn only.
// n: { from, total } = which part of a longer list is drawn; marks: "" none, "articles", "last".
function page(html, n) {
  $("root").innerHTML = html; clicks.length = 0;
  n = n || {};
  Array.prototype.forEach.call($("root").querySelectorAll('[data-testid="epitaxy-virtual-transcript"],[role="feed"]'), function (t) {
    if (t.parentElement.closest('[data-testid="epitaxy-virtual-transcript"],[role="feed"]')) return;
    var list = t.querySelectorAll('[data-testid="transcript-row"]'), from = n.from || 0, total = n.total || from + list.length, seen = {};
    Array.prototype.forEach.call(list, function (r, i) {
      var a = r.querySelector('[role="article"]'), row = r.querySelector("[data-turn-key]"), key = row && row.getAttribute("data-turn-key");
      r.removeAttribute("data-rs-index");
      if (n.marks === "") return;
      if (n.marks !== "articles") { r.setAttribute("data-rs-index", from + i); if (from + i === total - 1) r.setAttribute("data-last-message", "true"); }
      if (n.marks === "last") return;
      if (key && seen[key]) { a.removeAttribute("role"); return; }
      if (key) seen[key] = true;
      a.setAttribute("data-message-position", from + i + 1); a.setAttribute("data-message-count", total);
    });
  });
}
// Chat composer: a holder (browser; data-dictating / data-voice-call absent when idle, the
// data-voice-call set static, chunk shared-21) around the ChatComposer with data-busy.
function composerHtml(attrs, busy) { return '<div data-composer-card-holder ' + (attrs || "") + '><div data-cds="ChatComposer"' + (busy ? ' data-busy=""' : "") + '><textarea id="field"></textarea></div></div>'; }
// Chat while it dictates (app, 2026-12-30): data-dictating on the
// holder, a dictation-finish button and the waveform component, all three. The Code composer
// has the waveform only. dictation-cancel is in the bundle (shared-21) and was in neither.
var WAVE = '<div data-cds="ChatComposerDictation"></div>', FINISH = '<button data-testid="dictation-finish">f</button>';
// Code composer: NO holder (app: 2 composers, 1 holder on the Code tab with the Chat
// page mounted behind it); the session id is on the prompt box (static, chunk c33aef3f6;
// app, 2026-12-30: equal to the transcript's sessionId prop, missing for about 0.7 s in a new session).
function promptHtml(sid, busy, inner) { return '<div class="epitaxy-prompt" data-session-id="' + sid + '"><div data-cds="ChatComposer"' + (busy ? ' data-busy=""' : "") + '>' + (inner || "") + '<textarea></textarea></div></div>'; }
// Hub chat. Rows and buttons: browser and app. Turn keys end in "-hub-reply". The
// newest reply's button has data-state; older rows after a load carry a placeholder with
// data-press-renders-now and no data-state (app). While a reply is written its row is
// "true" with data-busy and has NO button (browser). Nesting transcript-row > article
// > assistant-message > MessageActions: static, chunks caeeae807 and cfad05426.
function row(inner) { return '<div data-testid="transcript-row" data-rs-index="0"><div role="article">' + inner + '</div></div>'; }
function chatRow(key, streaming, button) {
  return row('<div id="row-' + key + '" data-testid="assistant-message" data-cds="AssistantMessage" data-turn-key="' + key + '-hub-reply" data-is-streaming="' + streaming + '"' +
    (streaming === "true" ? ' data-busy=""' : "") + '>text of ' + key + (button === undefined ? "" : '<div data-cds="MessageActions" data-testid="message-actions"><button aria-label="Copy">c</button>' + button + '</div>') + '</div>');
}
function chatButton(id, state, extra) {
  return '<button id="' + id + '" data-testid="action-bar-read-aloud" aria-label="Read aloud" ' + (state ? 'data-state="' + state + '"' : 'data-press-renders-now=""') + ' ' + (extra || "") + '>r</button>';
}
function human() { return row('<div data-testid="user-message">question</div>'); }
function feed(html, id) { return '<div data-autoscroll-container><div role="feed" data-find-provider-scope="" id="' + (id || "feed") + '">' + html + '</div></div>'; }
// Code transcript with the tail outlet: app: one turn
// is several rows with one key, only the first has data-is-streaming; the outlet is empty
// while the turn runs and holds five buttons at its end. The skeleton around it is the one
// of issue #359, see baseline/CUSTOM_SHORTCUTS_ANCHORS.md.
function codeRow(key, attrs, inner) {
  return row('<div data-testid="assistant-message" data-cds="AssistantMessage" data-turn-key="' + key + '" ' + attrs + '>step' + (inner || "") + '</div>');
}
function codeButton(id, label, extra) { return '<button id="' + id + '" data-testid="epitaxy-read-aloud" aria-label="' + label + '" ' + (extra || "") + '>r</button>'; }
function code(rows, tail, id) {
  return '<div data-testid="epitaxy-virtual-transcript" id="' + (id || "code") + '"><div role="feed"><div data-testid="transcript-rows">' + rows + '</div>' +
    '<div data-testid="transcript-after-rows"><div data-transcript-tail><div data-transcript-tail-turn>' +
    '<div data-testid="transcript-tail-actions" data-transcript-last-row-controls id="tail">' + tail + '</div></div></div></div></div></div>';
}
// React fibers: a host node points at one copy, the root's stateNode.current leads to the
// current one (app). chain(node, props...) hangs nearest-first props over a
// node; the node points at the stale copies, which can say something else (stale).
var hostRoot = { memoizedProps: {}, child: null, sibling: null, return: null, alternate: null };
hostRoot.stateNode = { current: hostRoot };
function hang(parent, props, stale) {
  var now = { memoizedProps: props, child: null, sibling: parent.child, return: parent };
  now.alternate = { memoizedProps: stale || props, child: null, sibling: null, return: parent.alternate || parent, alternate: now };
  parent.child = now;
  return now;
}
function chain(node, list) {
  var at = hostRoot;
  for (var i = list.length - 1; i >= 0; i--) at = hang(at, list[i].now, list[i].stale);
  node["__reactFiber$t"] = hang(at, {}).alternate;
}
function noFibers() { hostRoot.child = null; }
`;
const SUITE = `
var k = window.__cdbChat, ra = k.readAloud, r, b, x;
ok(before.kind === "other" && before.reply === null && before.newest === null && before.items === null && before.notice === false && before.composer.known === false,
  "before the document has a body every lookup answers null or false");
ok(before.apply === "waiting for the document" && early.join() === "start:1", "a feature applied that early starts once, when the document is there");

ok(["/new", "/chat/" + CHATID, "/cowork/local_1", "/task/new", "/epitaxy", "/epitaxy/local_1", "/code/x", "/code/artifact/1", "/", "/recents", "/newsletter"].map(function (p) { route(p); return k.routeKind(); }).join() ===
  "chat,chat,cowork,cowork,code,code,code,other,other,other,other", "routeKind");
route("/chat/" + CHATID.toUpperCase()); ok(k.chatId() === CHATID, "chatId is the lower-case id");
route("/new"); ok(k.chatId() === null, "no chatId on /new");

// --- hub chat
route("/chat/" + CHATID);
page(feed(human() + chatRow("a", "false", chatButton("pa")) + human() + chatRow("b", "false", chatButton("bb", "idle"))) + composerHtml());
x = ra.newest();
ok(x.reply.key === "b-hub-reply" && x.reply.surface === "chat" && !x.reply.writing && x.button === $("bb"), "hub chat: the newest reply and its button");
ok(ra.state($("bb")) === "idle" && ra.state($("pa")) === "unavailable" && ra.info($("pa")).reason === "not-drawn", "hub chat: idle on the newest, a placeholder on an older row is unavailable");
r = k.replyOf($("row-a"));
ok(r.key === "a-hub-reply" && !r.newest && ra.find(r) === $("pa"), "hub chat: the button of a given reply");
ok(ra.press($("pa")).reason === "not-drawn" && clicks.length === 0, "a placeholder is not pressed");
x = ra.press($("bb"));
ok(x.pressed && x.reason === "" && clicks.join() === "bb", "press presses an idle button once and says so");
["playing", "paused", "loading", "loading_pause_ends_read"].forEach(function (s) {
  $("bb").setAttribute("data-state", s); x = ra.press($("bb"));
  ok(!x.pressed && x.reason === "not-idle" && x.state === s.split("_")[0], "a " + s + " button is not pressed");
});
ok(ra.active() === $("bb"), "active() finds the control that is loading");
$("bb").setAttribute("data-state", "odd"); ok(ra.info($("bb")).reason === "unknown" && ra.press($("bb")).reason === "unknown" && warned("read-aloud-state") === 1, "an unknown state is unavailable and reported");
$("bb").setAttribute("data-state", "idle"); $("bb").disabled = true; ok(ra.info($("bb")).reason === "disabled", "a disabled button is unavailable");
ok(ra.active() === null && clicks.length === 1 && ra.state(null) === "unavailable" && ra.press(null).reason === "missing", "nothing plays: active() is null; no button: missing");

page(feed(chatRow("a", "false", chatButton("ba", "idle")) + human() + chatRow("b", "true")) + composerHtml());
x = ra.newest();
ok(x.reply.key === "b-hub-reply" && x.reply.writing && x.button === null, "hub chat: a reply that is being written has no button");
ok(ra.newest({ finished: true }).button === $("ba"), "finished: true goes to the reply before it");
r = k.replyOf($("row-b"));
page(feed(chatRow("b", "true")) + composerHtml());
ok(ra.newest({ finished: true }) === null && ra.find(r) === null, "only a reply being written: no finished one; a reply that left the page has no button");
page(feed(chatRow("b", "false")) + composerHtml());
r = k.newestReply(); $("row-b").setAttribute("data-is-streaming", "true"); $("row-b").insertAdjacentHTML("beforeend", chatButton("bz", "idle"));
ok(r.writing === false && ra.find(r) === null, "find looks again: a reply that is written once more gives no button");

// Whether the action bar is inside the row element or beside it was not recorded live, so
// both are taken; a bar is never taken from the reply next to it.
page(feed('<div><div>' + chatRow("a", "false") + chatButton("oa", "idle") + '</div><div>' + chatRow("b", "false") + '</div>' + chatButton("stray", "idle") + '</div>') + composerHtml());
ok(ra.find(k.replyOf($("row-a"))) === $("oa") && k.replyOf($("oa")).key === "a-hub-reply" && ra.newest().button === null, "a bar beside its row is found, never the one of the reply next to it");
ok(k.replyOf($("stray")) === null && ra.press($("stray")).reason === "no-reply" && clicks.length === 0, "a button that belongs to no single reply is not pressed");

// --- classic chat: static only (chunks c3547e30a, cfad05426), never seen live. The button is
// there while the reply is written, in a bar of class "invisible"; at first the row has
// data-busy and no data-is-streaming.
function classic(attrs) {
  page(feed(row('<div data-testid="assistant-message" data-cds="AssistantMessage" data-turn-key="u1" ' + attrs + '>text<div style="visibility:hidden"><div data-cds="MessageActions">' + chatButton("bc", "idle") + '</div></div></div>')) + composerHtml());
}
function show() { $("bc").parentNode.parentNode.style.visibility = ""; }
classic('data-busy=""');
ok(ra.info($("bc")).reason === "hidden", "classic chat: a button in an invisible bar is hidden"); show();
ok(k.newestReply().writing && ra.newest().button === null && ra.press($("bc")).reason === "writing", "classic chat: busy without data-is-streaming is being written");
classic('data-is-streaming="true" data-busy=""'); show();
ok(ra.newest().button === null && ra.press($("bc")).reason === "writing" && clicks.length === 0, "classic chat: the button of a reply being written is neither found nor pressed");
classic('data-is-streaming="false"'); show();
ok(ra.newest().button === $("bc") && ra.press($("bc")).pressed, "classic chat: found and pressed once it is finished");

// --- pages behind another tab stay mounted without a box: app (two rows behind Code)
page(feed(chatRow("a", "false", chatButton("s1", "idle"))) + composerHtml() +
  '<div style="display:none" id="behind">' + feed(chatRow("a", "false", chatButton("h1", "playing")) + chatRow("z", "true"), "hiddenfeed") + composerHtml() + '</div>');
x = ra.newest();
ok(x.reply.key === "a-hub-reply" && x.reply.rows.length === 1 && x.button === $("s1") && k.transcript() === $("feed"), "a hidden page with the same key and a reply being written is ignored");
ok(ra.info($("h1")).reason === "hidden" && k.replyOf($("h1")) === null && ra.active() === null && ra.active({ hidden: true }) === $("h1"), "a hidden button is unavailable; active({hidden:true}) still finds what plays there");

// --- voice call: static (c3547e30a, shared-21), not measured live
page(feed(chatRow("a", "false", chatButton("v1", "idle", 'aria-disabled="true"'))) + composerHtml());
x = ra.press($("v1"));
ok(ra.state($("v1")) === "unavailable" && !$("v1").disabled && !x.pressed && x.reason === "voice-call" && clicks.length === 0 && k.composer().voiceCall, "voice call: aria-disabled is unavailable and not pressed");
page(feed(chatRow("a", "false", chatButton("v2", "idle"))) + composerHtml('data-voice-call=""'));
ok(k.composer().voiceCall && ra.press($("v2")).reason === "voice-call" && clicks.length === 0, "voice call shown by the composer alone also refuses");
// --- dictation: the three marks of Chat together, app, 2026-12-30 (WAVE and FINISH above)
page(feed(chatRow("a", "false", chatButton("v3", "idle"))) + composerHtml('data-dictating=""') + FINISH + WAVE);
x = k.composer(); ok(x.known && x.dictating === true && !x.voiceCall, "Chat: a dictation as it is live");
// Each of them alone never occurred; any one is enough, so that losing two is no harm.
ok([['data-dictating=""', ""], ["", FINISH], ["", WAVE]].every(function (m) { page(feed("") + composerHtml(m[0]) + m[1]); return k.composer().dictating === true; }), "Chat: any one of the three marks is enough");
page(feed("") + composerHtml()); x = k.composer(); ok(x.known && !x.dictating && !x.voiceCall, "an idle composer");
ok(warned("composer") === 0, "no composer warning so far");
page(feed(chatRow("a", "false"))); ok(!k.composer().known && warned("composer") === 1, "a reply without any composer is reported");

// --- Code
route("/epitaxy/local_1");
var DONE = codeRow("m1", 'data-is-streaming="false"') + codeRow("m1", "") + codeRow("m1", "");
function turn(id, key, stale) { chain($(id), [{ now: { label: $(id).getAttribute("aria-label"), icon: "Speaker" } }, { now: { messageUuid: "entry-" + key } }, { now: { turn: { key: key } }, stale: { turn: { key: stale || key } } }]); }
page(code(DONE, '<button id="cp">c</button>' + codeButton("c1", "Read aloud")) + composerHtml()); turn("c1", "m1");
x = ra.newest();
ok(x.reply.surface === "code" && x.reply.rows.length === 3 && x.reply.key === "m1" && x.button === $("c1"), "Code: three rows are one reply, its button is in the tail outlet");
ok(k.replyOf($("c1")).key === "m1" && ra.press($("c1")).pressed && clicks.join() === "c1", "Code: the outlet's button belongs to that reply and can be pressed");
page(code(DONE + codeRow("m2", 'data-is-streaming="false"') + codeRow("m2", ""), "") + composerHtml());
ok(k.newestReply().key === "m2" && k.newestReply().writing && ra.newest().button === null, "Code: \\"false\\" between two API messages with an empty outlet is still being written");
page(code(codeRow("m1", 'data-is-streaming="false"') + codeRow("m1", "", codeButton("c2", "Read aloud")) + codeRow("m2", 'data-is-streaming="true" data-busy=""') + codeRow("m2", 'data-busy=""'), "") + composerHtml());
ok(ra.newest().button === null && ra.newest({ finished: true }).button === $("c2") && ra.newest({ finished: true }).reply.key === "m1", "Code: while a turn runs the finished reply before it has its button inline");
page(code(codeRow("m1", 'data-is-streaming="false"', codeButton("c3", "Read aloud")), "") + composerHtml());
ok(ra.newest().button === $("c3") && !ra.newest().reply.writing, "Code: a prompt just sent (outlet empty, no new row) leaves the last reply finished");
page(code(DONE + codeRow("m2", 'data-is-streaming="false"'), codeButton("c4", "Read aloud")) + composerHtml()); noFibers(); turn("c4", "m1", "m2");
ok(ra.newest().button === null && k.replyOf($("c4")).key === "m1", "Code: an outlet that names another turn is refused; the stale fiber copy is not believed");
noFibers(); turn("c4", "m2", "m1");
ok(ra.newest().button === $("c4") && ra.find(k.replyOf(document.querySelector('[data-turn-key="m1"]'))) === null, "Code: the stale copy naming the turn before does not give it the newest button");
page(code(DONE + codeRow("m2", 'data-is-streaming="false"'), codeButton("c5", "Read aloud")) + composerHtml()); noFibers();
ok(ra.newest().button === $("c5"), "Code: without any fiber data the outlet is the newest reply's");
// The label is all the DOM shows (app); icon and label reach the component together (static, cc341cf64).
page(code(DONE, codeButton("c6", "Anhalten")) + composerHtml()); noFibers();
chain($("c6"), [{ now: { label: "Anhalten", icon: "Pause" }, stale: { label: "Vorlesen", icon: "Speaker" } }, { now: { turn: { key: "m1" } } }]);
ok(ra.state($("c6")) === "playing" && ra.active() === $("c6") && ra.press($("c6")).reason === "not-idle", "Code: playing is recognised in a translated page, from the current copy");
ok(warned("code-state") === 0, "no code-state warning while the props are there");
noFibers(); delete $("c6")["__reactFiber$t"];
clicks.length = 0; x = ra.press($("c6"));
ok(ra.info($("c6")).reason === "unknown" && !x.pressed && x.reason === "unknown" && ra.active() === null && !clicks.length && warned("code-state") === 1, "Code: without props a translated label is unknown, never idle, and is not pressed");
x = ra.press($("c6"), { manual: true }); ok(x.pressed && x.reason === "unknown" && clicks.join() === "c6", "manual: a press the user asked for goes to an unknown control");
$("c6").removeAttribute("aria-label"); ok(ra.info($("c6")).reason === "unknown", "Code: a control without a label is unknown");
$("c6").setAttribute("aria-label", "read aloud"); ok(ra.info($("c6")).reason === "unknown", "Code: only the exact English labels count");
chain($("c6"), [{ now: {}, stale: { label: "read aloud", icon: "Speaker" } }, { now: { turn: { key: "m1" } } }]); ok(ra.info($("c6")).reason === "unknown", "Code: props that only a stale copy has are not believed"); noFibers(); delete $("c6")["__reactFiber$t"];
$("c6").setAttribute("aria-label", "Pause"); ok(ra.state($("c6")) === "playing" && !ra.press($("c6"), { manual: true }).pressed, "Code: without props the English label decides; manual presses nothing but the unknown");
$("c6").setAttribute("aria-label", "Resume"); ok(ra.state($("c6")) === "paused", "Code: paused");
chain($("c6"), [{ now: { label: "Resume", icon: "Speaker" } }, { now: { turn: { key: "m1" } } }]); x = ra.press($("c6"));
ok(ra.state($("c6")) === "paused" && !x.pressed && x.reason === "not-idle", "Code: an English Resume is paused with the props as well, and not pressed"); noFibers(); delete $("c6")["__reactFiber$t"];
$("c6").setAttribute("aria-label", "Read aloud"); $("c6").setAttribute("aria-disabled", "true"); ok(ra.info($("c6")).reason === "voice-call", "Code: voice call");
$("c6").removeAttribute("aria-disabled"); $("c6").setAttribute("data-press-renders-now", ""); ok(ra.info($("c6")).reason === "not-drawn", "Code: placeholder");

// --- split view: the status element exists only in the active pane (app)
var ANN = '<div role="status" data-testid="response-status-announcer">Claude finished the response</div>';
page('<div id="p1">' + code(codeRow("l", 'data-is-streaming="false"', codeButton("sl", "Read aloud")), "", "left") + '<div id="a1"></div>' + '<textarea id="f1"></textarea></div><div id="p2">' + code(codeRow("r", 'data-is-streaming="false"', codeButton("sr", "Read aloud")), "", "right") + '<div id="a2"></div><textarea id="f2"></textarea></div>');
$("a1").innerHTML = ANN; $("f2").focus(); ok(k.transcript() === $("left") && ra.newest().button === $("sl"), "split view: the pane with the status element");
$("a1").innerHTML = ""; ok(k.transcript() === $("right"), "split view: without one, the pane with the focus");
$("f1").focus(); ok(k.transcript() === $("left"), "split view: the focus moves");
document.activeElement.blur(); ok(k.transcript() === $("right") && k.newestReply({ root: $("left") }).key === "l", "split view: neither, the last one; a root can be given");

// --- version 4: what is drawn is not all there is. Code draws only what is near the view
// (static, cd220076c: no pin for the last reply), so the last drawn row can be an old one. In the
// app (2026-12-30, 9,500 px away) the newest row stayed; these cases are for a list that changes.
var OLD = codeRow("m3", 'data-is-streaming="false"', codeButton("o3", "Read aloud"));
page(code(OLD, ""), { from: 2, total: 20 }); noFibers(); x = ra.newest({ finished: true });
ok(x.reply.key === "m3" && x.reply.newest === false && x.reply.newestDrawn === false && x.button === $("o3"), "Code, scrolled up: the last drawn reply is not called the newest");
page(code(codeRow("m3", 'data-is-streaming="false"'), codeButton("t20", "Read aloud")), { from: 2, total: 20 });
x = ra.newest(); ok(x.button === null && x.reply.writing === null && k.replyOf($("t20")) === null && ra.press($("t20")).reason === "no-reply", "Code, scrolled up: the outlet without names is not given to a drawn old reply");
page(code(codeRow("m3", 'data-is-streaming="false"'), ""), { from: 2, total: 20 }); ok(k.newestReply().writing === null, "Code, scrolled up: an empty outlet says nothing about a drawn old reply");
page(code(human() + codeRow("m3", 'data-is-streaming="false"') + human(), ""), { from: 0, total: 3 });
ok(k.newestReply().newest && k.newestReply().writing === true, "Code: a prompt below the newest reply does not make it old");
page(code(OLD + human(), ""), { from: 2, total: 4 }); $("root").querySelectorAll("[data-rs-index]")[1].setAttribute("data-rs-index", "9");
ok(k.newestReply().newestDrawn === false && k.newestReply().newest === false, "Code: the last prompt is drawn but rows before it are not: not the newest");
page(code(codeRow("m", 'data-is-streaming="false"') + codeRow("m", "") + codeRow("m", ""), codeButton("tl", "Read aloud"))); $("root").querySelector('[data-testid="transcript-row"]').remove();
x = ra.newest(); ok(x.reply.newest && x.reply.writing === false && x.button === $("tl"), "Code: a long turn whose first row is scrolled away is still the newest, finished once its actions are there");
page(code(OLD, ""), { from: 2, total: 20, marks: "articles" }); ok(k.newestReply().newestDrawn === false, "articles alone: position below count is not the end");
page(code(OLD, ""), { from: 2, total: 3, marks: "articles" }); ok(k.newestReply().newest === true, "articles alone: position = count is the end");
page(code(OLD + human(), ""), { from: 2, total: 4, marks: "articles" }); ok(k.newestReply().newest === true, "articles alone: a drawn prompt after it");
ok(warned("newest-mark") === 0, "no newest-mark warning so far");
page(code(codeRow("m", 'data-is-streaming="false"'), codeButton("nm", "Read aloud")), { marks: "" }); x = k.newestReply();
ok(x.newest === false && x.newestDrawn === null && x.writing === null && ra.newest().button === null && ra.press($("nm")).reason === "no-reply" && warned("newest-mark") === 1, "no mark at all: unknown, not the newest, not pressed, reported");

// version 5: the outlet's control while its reply is scrolled away. The marks isTurnTail,
// isLast and isLatestTurn in turn.annotations.code: static, cc341cf64; in the app (2026-12-30) the
// outlet's control was there only after the turn's end, with isTurnTail and one of the other two.
function tailTurn(marks, stale) { noFibers(); chain($("tt"), [{ now: { turn: { key: "m20", annotations: { code: marks } } }, stale: { turn: { key: "m20", annotations: { code: stale || marks } } } }]); }
function tailCase() { var t = ra.tail(); return t && [t.button === $("tt"), t.turnKey, t.newest].join(); }
page(code(OLD, codeButton("tt", "Read aloud")), { from: 2, total: 20 }); noFibers();
ok(tailCase() === "true,,false" && ra.press($("tt"), { manual: true }).reason === "no-reply", "tail: an outlet that names no turn is not the newest, manual or not");
tailTurn({ isTurnTail: true }); ok(tailCase() === "true,m20,false" && !ra.press($("tt"), { manual: true }).pressed, "tail: a finished turn that does not say it is the latest is not taken");
tailTurn({ isLast: true }); ok(tailCase() === "true,m20,false", "tail: nor the latest one that is not finished");
tailTurn({}, { isTurnTail: true, isLast: true }); ok(tailCase() === "true,m20,false", "tail: nor one that only a stale copy calls so");
noFibers(); chain($("tt"), [{ now: {}, stale: { turn: { key: "m20", annotations: { code: { isTurnTail: true, isLast: true } } } } }]);
ok(tailCase() === "true,,false" && !ra.press($("tt"), { manual: true }).pressed, "tail: nor one that names its turn on a stale copy only");
page(code(OLD, codeButton("tt", "Read aloud") + codeButton("t2", "Read aloud")), { from: 2, total: 20 }); tailTurn({ isTurnTail: true, isLast: true });
ok(ra.tail() === null && !ra.press($("tt"), { manual: true }).pressed, "tail: with two controls in the outlet neither is taken");
page(code(OLD, codeButton("tt", "Read aloud")), { from: 2, total: 20 });
tailTurn({ isTurnTail: true, isLatestTurn: true }); clicks.length = 0;
ok(tailCase() === "true,m20,true" && ra.press($("tt")).reason === "no-reply" && !clicks.length, "tail: the newest turn's control; without manual it is still not pressed");
ok(ra.press($("tt"), { manual: true }).pressed && clicks.join() === "tt", "tail: a press the user asked for goes to it");
tailTurn({ isTurnTail: true, isLast: true }); $("tt").setAttribute("aria-disabled", "true"); ok(ra.press($("tt"), { manual: true }).reason === "voice-call", "tail: a voice call still refuses");
page(code(OLD, ""), { from: 2, total: 20 }); ok(ra.tail() === null, "tail: null for an empty outlet");
// readAloud.pressTail of version 7 is gone: the page keeps the newest row drawn however far away
// it is (app, 2026-12-30), so it was never needed nor seen at work.
ok(ra.pressTail === undefined && KIT.indexOf("pressTail") < 0, "nothing presses the outlet's control without being asked by hand");

noFibers();

// what "being written" says when it cannot know
page(code(codeRow("m", 'data-is-streaming="false"'), "").replace("transcript-tail-actions", "renamed")); ok(k.newestReply().writing === null && warned("code-outlet") === 1, "Code: no outlet: writing is unknown, reported");
page(code(codeRow("m", 'data-is-streaming="false"'), "<button>Jump to bottom</button>")); ok(k.newestReply().writing === true, "Code: some other button in the outlet is no end");
page(code(codeRow("m", 'data-is-streaming="false"'), '<div data-cds="MessageActions"><button>c</button></div>')); ok(k.newestReply().writing === false && ra.newest().button === null, "Code: actions without a Read aloud control are an end as well");
page(code(codeRow("m", 'data-is-streaming="false"'), '<div data-cds="MessageActions" data-deferred=""><i>c</i></div>')); ok(k.newestReply().writing === false, "Code: so are actions that are not drawn yet");
page(code(codeRow("m", 'data-is-streaming="false"'), '<div data-message-actions=""><button class="sr-only">s</button></div>')); ok(k.newestReply().writing === false, "Code: and in the Code tab's own form (static, c39f31ec0 and cd220076c)");
page(code(codeRow("m1", 'data-is-streaming="false"') + codeRow("m2", 'data-is-streaming="false"'), codeButton("s1", "Read aloud"))); chain($("s1"), [{ now: { turn: { key: "m1" } } }]);
ok(k.newestReply().writing === null && ra.newest({ finished: true }).button === null && k.replyOf(document.querySelector('[data-turn-key="m1"]')).writing === false, "Code: the outlet still holds the turn before: the newest one is unknown and not skipped, the one before is finished"); noFibers();
page(code(codeRow("m1", 'data-is-streaming="false"') + codeRow("m2", 'data-is-streaming="true"'), "")); ok(k.replyOf(document.querySelector('[data-turn-key="m1"]')).writing === false, "Code: a turn with another one after it is finished, whatever the outlet says");
route("/chat/" + CHATID); ok(warned("streaming-mark") === 0, "no streaming-mark warning so far");
["", 'data-is-streaming="pending"'].forEach(function (a) {
  page(feed(row('<div data-testid="assistant-message" data-turn-key="u" ' + a + '>part' + chatButton("sm", "idle") + '</div>')) + composerHtml()); x = ra.press($("sm"));
  ok(k.newestReply().writing === null && ra.newest().button === null && !x.pressed && x.reason === "writing-unknown" && !ra.press($("sm"), { manual: true }).pressed, "chat: a row with " + (a || "no mark") + ": unknown, never pressed");
});
ok(warned("streaming-mark") === 1, "... and reported once");
page(feed(chatRow("a", "false", chatButton("t1", "idle") + chatButton("t2", "idle"))) + composerHtml()); ok(ra.newest().button === null && warned("read-aloud-two") === 1, "two controls in one reply: neither is chosen");
x = document.createElement("button"); x.setAttribute("data-testid", "action-bar-read-aloud"); x.setAttribute("data-state", "idle"); ok(ra.info(x).reason === "missing" && !k.shown(x), "a control outside the document is missing");

// --- version 2: panes. Code ids: props of the drawing component (static, cd220076c; app, both
// panes, 2026-12-30), else the prompt box (app, 2026-12-30), else the address of a single pane
// (app). Chat ids: the status element's conversationUuid (browser), else the address of a single pane.
function ids() { return k.transcripts().map(function (t) { return t.surface + ":" + t.id; }).join(); }
function pane(id, body) { return '<div id="' + id + '">' + body + '</div>'; }
var DONE1 = codeRow("m", 'data-is-streaming="false"');
noFibers(); route("/epitaxy/local_addr"); page(code(DONE1, "") + '<div data-cds="ChatComposer" data-cds-copy=""></div>');
ok(ids() === "code:local_addr" && k.transcripts()[0].root === $("code"), "one Code pane: the address is used when the pane says nothing");
page(code(DONE1, "") + promptHtml("local_box")); ok(ids() === "code:local_box", "Code pane: the prompt box names the session");
chain($("code"), [{ now: { sessionId: "local_props", entries: [] }, stale: { sessionId: "local_old", entries: [] } }]);
ok(ids() === "code:local_props", "Code pane: the current props of the transcript come first");
noFibers(); chain($("code"), [{ now: {}, stale: { sessionId: "local_old", entries: [] } }]);
ok(ids() === "code:local_box", "Code pane: an id that only a stale copy has is not taken");
var SPLIT = pane("L", code(DONE1, "", "left") + promptHtml("local_l", true)) + pane("R", code(DONE1, codeButton("rb", "Read aloud"), "right") + promptHtml("", false)) + '<div style="display:none">' + feed("", "behindfeed") + composerHtml("", true) + '</div>';
noFibers(); page(SPLIT);
ok(ids() === "code:local_l,code:null", "split view: a pane that does not name its session is null, never the address; a hidden page is no pane");
ok(k.transcripts()[0].pane === $("L") && k.transcripts()[1].pane === $("R"), "split view: the box of each pane");
route("/epitaxy"); page(code("", "") + promptHtml("")); ok(ids() === "code:null", "a new Code session (measured: about 1 s without an id and without a reply): null");
page(code(DONE1, "")); ok(ids() === "code:null", "one Code pane without an id in the address: null");
page(code(DONE1, "") + '<div style="display:none">' + feed(chatRow("z", "true"), "behindfeed") + '</div>'); ok(ids() === "code:null" && warned("pane-id") === 0, "... and nothing of it is reported while no reply is being written in that pane");
page(code(codeRow("m", 'data-is-streaming="true"'), "")); ok(ids() === "code:null" && ids() === "code:null" && warned("pane-id") === 1, "a reply being written in a pane without an id is reported, once");
route("/epitaxy/sessions"); ok(ids() === "code:null", "an address part that is no session id is not taken");
var OTHER = "99999999-bbbb-4ccc-8ddd-eeeeeeeeeeee";
var STATUS = '<div role="status" id="st" data-testid="response-status-announcer">x</div>';
noFibers(); route("/chat/" + CHATID); page(feed(chatRow("a", "false")) + STATUS); ok(ids() === "chat:" + CHATID, "chat: the address until the status element says more");
chain($("st"), [{ now: { isStreaming: false, conversationUuid: OTHER.toUpperCase() }, stale: { isStreaming: true, conversationUuid: ORG } }]);
ok(ids() === "chat:" + OTHER, "chat: the status element's current props");
noFibers(); chain($("st"), [{ now: { isStreaming: false, conversationUuid: "draft" } }]); ok(ids() === "chat:" + CHATID, "chat: a conversationUuid that is no uuid is not taken");
route("/new"); ok(ids() === "chat:new", "a chat without an id is new");
route("/cowork/local_c"); page(feed(chatRow("a", "false"))); ok(ids() === "cowork:local_c", "Cowork: the address of the only pane");
// What Cowork draws was never seen. Drawn as in the Code tab (its ids are local_... as well), it is
// still Cowork, for replies, panes and the Read aloud control.
noFibers(); page(code(DONE1, codeButton("cw", "Read aloud"))); route("/cowork/local_c");
ok(ids() === "cowork:local_c" && k.newestReply().surface === "cowork" && ra.newest().reply.surface === "cowork", "Cowork with a transcript of the Code tab's kind: the address decides");
route("/task/x"); ok(k.transcripts()[0].surface === "cowork", "... also at /task"); route("/epitaxy/local_c"); ok(k.transcripts()[0].surface === "code", "... and the same page is code at a Code address");
route("/chat/" + CHATID); page(pane("L", feed(chatRow("a", "false"), "f1x")) + pane("R", feed(chatRow("b", "false"), "f2x"))); ok(ids() === "chat:null,chat:null", "two chat panes that name nobody: null, null");
page(""); ok(k.transcripts().length === 0, "no transcript: an empty list");

// --- version 2: composer per pane, three-valued
route("/epitaxy/local_1"); noFibers(); page(SPLIT);
x = k.composer({ root: $("left") }); r = k.composer({ root: $("right") });
ok(x.busy === true && r.busy === false && x.known && r.known, "busy is read from the pane's own composer, not from the other pane or a hidden page");
ok(ra.newest({ root: $("right") }).button === $("rb") && ra.newest({ root: $("left") }).button === null, "newest takes the pane");
ok(x.dictating === false && x.voiceCall === false, "Code: a composer without a waveform is not dictating; an idle button without aria-disabled is no call");
page(code(DONE1, "") + promptHtml("local_1", false) + '<div class="epitaxy-side-chat">' + promptHtml("local_side", true) + '</div>');
x = k.composer(); ok(x.busy === false && x.voiceCall === null, "Code: a side chat's composer is left out; with no drawn button a call cannot be ruled out: null");
page(code(DONE1, "") + promptHtml("local_1", false) + '<div style="display:none">' + composerHtml("", true) + '</div>'); ok(k.composer().busy === false, "Code: the hidden Chat page's busy composer is not this pane's");
page(code(DONE1, "") + '<div data-cds="ChatComposer" data-cds-copy="">x</div>'); ok(k.composer({ root: $("code") }).known === false, "an inert stand-in is no composer");
page(code(DONE1, "") + promptHtml("local_1", false, WAVE)); ok(k.composer().dictating === true, "Code: the waveform alone is dictation, as it is live");
page(code(DONE1, "") + promptHtml("local_1", false, '<div data-mic-silent-short="No mic sound" style="display:none"></div>')); ok(k.composer().dictating === true, "Code: also in its other form, and when a narrow pane hides it");
page(code(DONE1, "")); x = k.composer({ root: $("code") }); ok(x.known === false && x.busy === null && x.voiceCall === null && x.dictating === null, "no composer (a card took its place): unknown, not false");
page(code(DONE1, codeButton("p1", "Read aloud"), "left") + pane("R", code(DONE1, codeButton("p2", "Pause"), "right")));
ok(ra.active({ root: $("left") }) === null && ra.active({ root: $("right") }) === $("p2"), "active takes the pane");
route("/chat/" + CHATID); page(feed("") + composerHtml("", true)); ok(k.composer().busy === true && k.composer().voiceCall === false, "chat: busy and an idle holder");

// --- version 2: fiberProps with detail
page(feed(chatRow("a", "false", chatButton("d", "idle")))); noFibers();
chain($("d"), [{ now: { v: 1 }, stale: { v: 2 } }, { now: { v: 3 }, stale: { v: 3 } }]);
x = k.fiberProps($("d"), function (p) { return !!p.v; }, 0, { detail: true });
ok(x.map(function (h) { return h.props.v + ":" + h.current; }).join() === "1:true,3:true,2:false,3:false", "fiberProps detail: current hits first and marked, stale ones after");
ok(k.fiberProps($("d"), function (p) { return !!p.v; })[0].v === 1, "fiberProps without detail is as before");
hostRoot.stateNode = null; x = k.fiberProps($("d"), function (p) { return !!p.v; }, 40, { detail: true });
ok(x.length > 0 && x.every(function (h) { return h.current === false; }), "fiberProps detail: without a current tree nothing counts as current"); hostRoot.stateNode = { current: hostRoot };

// --- version 2: the mark
x = k.mark({ tip: "Added by <claude-desktop-extra>" }); document.body.appendChild(x);
ok(x.title === "Added by <claude-desktop-extra>" && x.getAttribute("aria-label") === x.title && x.getAttribute("role") === "img" && x.getBoundingClientRect().width === 12, "mark: a 12 px image with its tip");
ok(/linear-gradient/.test(getComputedStyle(x).backgroundImage) && /polygon/.test(getComputedStyle(x).clipPath), "mark: brings its own look");
ok(MARK.colours.every(function (c) { return KIT.indexOf('"' + c + '"') > 0; }) && KIT.indexOf(MARK.star) > 0, "mark: the colours and the star of js/quick_write_settings_icon_main.js"); x.remove();
ok(k.mark().getAttribute("aria-hidden") === "true" && !k.mark().title, "mark: without a tip it is decoration");

// --- version 2: the limit notice, by its key in upstream's queue (static, shared-0 and c3547e30a)
noFibers(); page(feed(chatRow("a", "false"))); $("root")["__reactContainer$t"] = hostRoot;
var realNow = performance.now.bind(performance), shift = 0; performance.now = function () { return realNow() + shift; };
ok(ra.limitNotice() === null && warned("notice-queue") === 1, "limit notice: without the queue null, reported");
var toasts = []; hang(hostRoot, { value: { getToasts: function () { return toasts; }, subscribe: function () {} } });
ok(ra.limitNotice() === null, "limit notice: after a miss the tree is not walked again at once"); shift = 11000;
ok(ra.limitNotice().id === null, "limit notice: an empty queue");
toasts = [{ id: 0, uniqueKey: "read-aloud-rate-limited" }, { id: 1, uniqueKey: "x", message: "You've reached a Read Aloud limit" }];
ok(ra.limitNotice().id === "0", "limit notice: found by its key, not by its text; id 0 counts");
toasts = [{ id: 0, uniqueKey: "read-aloud-rate-limited" }, { id: 5, uniqueKey: "read-aloud-rate-limited" }]; ok(ra.limitNotice().id === "5", "limit notice: a new one has a new id");
var walks = 0, finder = hostRoot.child; Object.defineProperty(finder, "sibling", { configurable: true, get: function () { walks++; return null; } });
ra.limitNotice(); ra.limitNotice(); ok(walks === 0, "limit notice: the queue is remembered, not searched for again");
finder.return = null; hostRoot.child = null; hang(hostRoot, { value: { getToasts: function () { return [{ id: 9, uniqueKey: "read-aloud-rate-limited" }]; }, subscribe: function () {} } });
ok(ra.limitNotice().id === "9", "limit notice: a queue whose place left the tree is searched for again");
toasts = { length: 0 }; hostRoot.child.memoizedProps.value.getToasts = function () { return toasts; }; ok(ra.limitNotice() === null, "limit notice: a queue that answers nonsense is null"); delete performance.now; delete $("root")["__reactContainer$t"];

// --- row API: app; matching as in upstream's own code (static)
route("/chat/" + CHATID); noFibers();
page('<div style="display:none">' + feed("", "oldfeed") + '</div>' + feed(chatRow("a", "false", chatButton("q", "idle"))) + composerHtml());
var jumps = [];
function api(scope, ids) {
  return { items: ids.map(function (u) { return { chain: { messageUuids: u } , lastMessage: { sender: "human" } }; }),
    scrollToIndex: function (i, o) { jumps.push([scope, i, o.align].join()); },
    getHighlightElements: function (i) { return { scope: $(scope), active: i === 1 ? $("row-a") : null }; } };
}
ok(k.rows.list() === null && warned("fiber") === 1, "row API: no React root is reported");
$("root")["__reactContainer$t"] = hostRoot;
ok(k.rows.list() === null && k.rows.scrollTo("m1").reason === "no-rows" && warned("row-api") === 1, "row API: not found is null, reported once");
var shell = hang(hostRoot, {});
var live = hang(shell, { api: api("feed", [["M0"], ["m1", "M2"], ["m3"]]) }, { api: api("feed", [["stale"]]) });
hang(shell, { api: api("oldfeed", [["x"], ["m2"]]) });
hang(shell, { api: { items: ["line"], scrollToIndex: function () {}, getHighlightElements: function () { return { scope: $("feed") }; } } });
ok(k.rows.list().length === 3, "row API: the visible transcript's, not a hidden page's, a stale copy's or a file viewer's");
ok(k.rows.scrollTo("m2").ok && k.rows.scrollTo("m3", { align: "center" }).ok && jumps.join("|") === "feed,1,start|feed,2,center", "row API: scrolls by message id, whatever its case");
ok(k.rows.list()[1].el === $("row-a") && k.rows.list()[0].el === null, "row API: the drawn row, null when not drawn");
live.memoizedProps = { api: api("feed", [["e1"], ["e2"], ["m0"], ["m1", "m2"]]) }; jumps.length = 0;
ok(k.rows.scrollTo("m2").ok && jumps.join() === "feed,3,start", "row API: older messages loaded, the index is looked up again");
ok(k.rows.scrollTo("gone").reason === "not-loaded" && k.rows.scrollTo("").reason === "not-loaded" && jumps.length === 1, "row API: a message that is not loaded");
ok(k.fiberProps($("q"), function () { return true; }).length === 0, "fiberProps of a node without a fiber is empty");

// version 2: list and top. received_message, scroller and line: read in the bundled page copy of 20.3155.2.
$("feed").innerHTML = '<div data-rs-index="0" style="height:50px"></div><div data-rs-index="1" id="row-a" style="height:100px"></div><div data-rs-index="2" style="height:900px"></div>';
var scroller = $("feed").parentNode; scroller.style.cssText = "height:200px;overflow:auto;scroll-padding-top:45px";
live.memoizedProps = { api: api("feed", [["e1"], ["e2", "e3"], ["e4"]]) };
live.memoizedProps.api.items[1].lastMessage.sender = "assistant"; live.memoizedProps.api.items[2].lastMessage.metadata = { received_message: {} };
ok(JSON.stringify(k.rows.list().map(function (r) { return [r.ids, r.sender, r.el && r.el.id]; })) === '[[["e1"],"human",null],[["e2","e3"],"assistant","row-a"],[["e4"],null,null]]', "rows.list: ids, sender and the drawn element; a message received from elsewhere is nobody's");
var tops = [0, 3, 5, 6, 103, 105].map(function (y) { scroller.scrollTop = y; return k.rows.top(); });
ok(tops.join() === "0,0,1,1,1,2", "rows.top: the row below the scroll padding, one that ends on the line is past (" + tops + ")");
page(feed("") + composerHtml()); ok(k.rows.top() === null, "rows.top: no row, null");
page(""); ok(k.rows.list() === null && k.rows.top() === null, "rows.list and rows.top: null without a transcript");

// version 4: the page's own objects cannot make the helper throw
function bad(props) { noFibers(); hang(hostRoot, props); }
function tries() { return [k.rows.list(), k.rows.top(), k.rows.scrollTo("m").reason].map(String).join(); }
page(feed(chatRow("a", "false")) + composerHtml());
x = {}; ["api", "value"].forEach(function (n) { Object.defineProperty(x, n, { get: function () { throw new Error("getter"); } }); }); bad(x);
ok(tries() === "null,null,no-rows", "row API: props with a throwing getter are no match");
x = Proxy.revocable({}, {}); x.revoke(); bad({ api: x.proxy, value: x.proxy }); ok(tries() === "null,null,no-rows", "row API: nor a revoked proxy");
x = api("feed", [["m1"]]); x.items.push(null); x.scrollToIndex = function () { throw new Error("scroll"); }; bad({ api: x });
ok(k.rows.list().length === 2 && k.rows.scrollTo("gone").reason === "not-loaded", "row API: an empty item");
ok(k.rows.scrollTo("m1").reason === "failed" && warned("row-scroll") === 1, "row API: a scroll that throws is failed, not ok");

// a child that is not in the current tree: nothing counts as current
noFibers(); page(feed(chatRow("a", "false", chatButton("pc", "idle")))); chain($("pc"), [{ now: { v: 1 } }, { now: { v: 2 } }]); hostRoot.child.child = null;
ok(k.fiberProps($("pc"), function (p) { return p.v; }, 40, { detail: true }).every(function (h) { return !h.current; }), "fiberProps: a chain that is not all in the current tree is not current");

// --- notice
ok(k.notice("<b>one</b>") && k.notice("<b>two</b>", { ms: 50 }) && document.querySelectorAll("[data-cdb-chat-notice]").length === 1 &&
  document.querySelector("[data-cdb-chat-notice]").textContent === "<b>two</b>", "notice: one line, plain text, the new one replaces the old one");

// --- features
var log = [];
var def = { start: function (kit, o) { log.push("start" + o.n + (kit === k)); }, update: function (kit, o) { log.push("update" + o.n); }, stop: function () { log.push("stop"); } };
ok(k.define("f", def) && k.define("f", def) === false && k.defined("f") && !k.defined("toString"), "define takes a feature once");
ok([k.apply("f", { n: 1 }), k.apply("f", { n: 1 }), k.apply("f", { n: 2 }), k.apply("f", null), k.apply("f", null), k.apply("f", { n: 2 })].join() === "started,same,updated,stopped,same,started" &&
  log.join() === "start1true,update2,stop,start2true", "apply: start, update and stop once per change");
k.define("g", { start: function (kit, o) { log.push("g" + o.n); if (o.n === 3) throw new Error("x"); }, stop: function () { log.push("gstop"); } }); log.length = 0;
ok([k.apply("g", { n: 1 }), k.apply("g", { n: 2 }), k.apply("g", { n: 3 }), k.apply("g", { n: 3 }), k.apply("g", null), k.apply("g", { n: 3 })].join() === "started,started,start failed,same,same,start failed" && log.join() === "g1,gstop,g2,gstop,g3,g3" && warned("feature:g") === 1, "without update: stop and start; a start that throws is reported, counts as not running and is not tried again until the switch or the options change");
ok(k.apply("nobody", {}) === "page script defined nothing" && k.apply("nobody", null) === "same" && k.define("h", { start: function () {} }) === false, "a page script that defined nothing is named; stop is required");
// version 3: commands
var cmds = { open: function (kit, arg) { log.push("open" + arg + (kit === k)); return { opened: arg }; }, quiet: function () {}, boom: function () { throw new Error("no"); },
  promised: function () { return Promise.reject(new Error("late")); }, odd: function () { return function () {}; }, loop: function () { var o = {}; o.o = o; return o; }, self: function () { return this === cmdDef; }, num: 5 };
var cmdDef = { start: function () {}, stop: function () {}, commands: cmds };
function cmd(name, arg) { return JSON.stringify(k.command("cmd", name, arg)); }
log.length = 0; k.define("cmd", cmdDef);
ok(JSON.stringify(k.command("nobody", "open")) === '{"ok":false,"reason":"off"}' && cmd("open", 1) === '{"ok":false,"reason":"off"}' && !log.length, "command: off for an unknown feature and for one that does not run");
k.apply("cmd", {});
ok(cmd("open", 7) === '{"ok":true,"result":{"opened":7}}' && log.join() === "open7true" && cmd("quiet") === '{"ok":true,"result":null}' && cmd("self") === '{"ok":true,"result":true}', "command: runs with the kit and the argument; no answer is null");
ok(["none", "toString", "num"].every(function (n) { return cmd(n) === '{"ok":false,"reason":"unknown-command"}'; }), "command: an unknown name");
ok(["boom", "promised", "odd", "loop"].every(function (n) { return cmd(n) === '{"ok":false,"reason":"failed"}'; }), "command: a throw, a promise and what JSON cannot carry are failed");
cmds.weird = function () { throw { get message() { throw new Error("m"); }, toString: function () { throw new Error("t"); } }; }; cmds.long = function () { return "x".repeat(70000); }; cmds.fits = function () { return "x".repeat(60000); };
ok(cmd("weird") === '{"ok":false,"reason":"failed"}' && k.command({ toString: function () { throw new Error("id"); } }, "open").reason === "off" && k.command("cmd", { toString: function () { throw new Error("n"); } }).ok === false, "command: what cannot be turned into text makes nothing throw");
ok(cmd("long") === '{"ok":false,"reason":"failed"}' && k.command("cmd", "fits").ok, "command: an answer over 64 KB is failed");
ok(warns.filter(function (w) { return w === "[cdb-cmd] command:boom: no"; }).length === 1, "command: a failure is reported under the feature's own name");
k.apply("cmd", null); ok(cmd("open", 1) === '{"ok":false,"reason":"off"}', "command: off again once the feature stopped");
k.define("plain", { start: function () {}, stop: function () {} }); k.apply("plain", {}); ok(k.command("plain", "open").reason === "unknown-command", "command: a feature that offers none");
k.warner("demo")("key", "a"); k.warner("demo")("key", "b"); ok(warns.filter(function (w) { return w.indexOf("[cdb-demo] key: ") === 0; }).length === 1 && diags.indexOf("[cdb-demo] key: a") >= 0, "warner: once per key, also through cdbExtra.diag");
warns.length = 0; diags.length = 0; var note = k.noter("demo"), loud = k.warner("demo"); note("event", "one\\n line"); note("event", "two"); note("later", "a"); loud("later", "b");
ok(diags.join("|") === "[cdb-demo] event: one line|[cdb-demo] later: a|[cdb-demo] later: b", "noter: once per key, to our log only; a note does not use up the warning of that key");
ok(warns.join() === "[cdb-demo] later: b", "noter: nothing in the page's console");
x = window.cdbExtra; window.cdbExtra = { diag: function () { throw new Error("d"); } }; note("gone", "a"); delete window.cdbExtra; note("gone2", "a"); window.cdbExtra = x; ok(warns.length === 1, "noter: without our bridge, or with a broken one, nothing happens");
var heard = []; window.addEventListener("cdb-chat-refresh", function (e) { heard.push(typeof e.detail + ":" + e.detail); });
k.changed("f"); k.apply("nobody", null); ok(heard.join() === "string:f", "changed: one event on window with the feature's id, and only when it is called");
window.addEventListener("cdb-chat-refresh", function () { throw new Error("listener"); }, { once: true }); x = window.onerror; window.onerror = null; k.changed("f"); window.onerror = x; ok(heard.length === 2, "changed: a listener that throws does no harm");
run(KIT); ok(window.__cdbChat === k, "a second run of the same helper keeps the first");
run(KIT.replace("var VERSION = 9;", "var VERSION = 99;")); ok(window.__cdbChat === k && k.version === 9 && k.apply("f", { n: 2 }) === "same", "nor does another version: a document keeps the helper it started with");
// What the page can find of the features: their names only through defined(), never their options.
k.define("private", { start: function () {}, stop: function () {} }); k.apply("private", { secret: "zq-secret" });
(function () {
  var seen = [], found = [];
  (function walk(v, path) {
    if (v === null || (typeof v !== "object" && typeof v !== "function") || seen.indexOf(v) >= 0) { if (typeof v === "string" && v.indexOf("zq-secret") >= 0) found.push(path); return; }
    seen.push(v); Object.getOwnPropertyNames(v).forEach(function (n) { if (n !== "caller" && n !== "arguments" && n !== "callee") try { walk(v[n], path + "." + n); } catch (e) {} });
  })(k, "kit");
  ok(!found.length && !("_shared" in k) && Object.isFrozen(k) && Object.isFrozen(k.sel), "no option of a feature is readable through the helper " + found.join());
})();
k.apply("private", null);

// --- tree: the request and its answer, app (HTTP 200 on four chats); 413 is static (c18981515)
var reqs = [], cookie = "", answer;
Object.defineProperty(document, "cookie", { configurable: true, get: function () { return cookie; } });
window.fetch = function (u, o) { reqs.push([u, JSON.stringify({ credentials: o.credentials, method: o.method }), o.signal]); return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer); };
function reply(status, body) { return { status: status, json: function () { return body === undefined ? Promise.reject(new SyntaxError("no json")) : Promise.resolve(body); } }; }
(async function () {
  x = await k.fetchTree(CHATID); ok(!x.ok && x.reason === "no-org" && warned("org-cookie") === 1, "tree: no organization cookie");
  cookie = "lastActiveOrg=..%2F..%2Fx"; x = await k.fetchTree(CHATID); ok(x.reason === "no-org" && reqs.length === 0, "tree: an organization that is no uuid is not sent");
  cookie = "a=1; lastActiveOrg=" + ORG + "; b=2";
  x = await k.fetchTree("../../account"); ok(x.reason === "bad-id" && reqs.length === 0, "tree: only a chat id is sent");
  answer = reply(200, { chat_messages: [1] }); x = await k.fetchTree(CHATID);
  ok(x.ok && x.tree.chat_messages.length === 1 && reqs[0][0] === "/api/organizations/" + ORG + "/chat_conversations/" + CHATID + "?tree=True&rendering_mode=messages&render_all_tools=true&consistency=strong" && reqs[0][1] === '{"credentials":"same-origin"}', "tree: the page's own request, a plain GET");
  answer = reply(413, {}); x = await k.fetchTree(CHATID); ok(!x.ok && x.reason === "too-large" && x.status === 413, "tree: 413 is too large");
  answer = reply(500, {}); x = await k.fetchTree(CHATID); ok(x.reason === "http" && x.status === 500 && /500/.test(x.message), "tree: another status is named");
  answer = reply(200, {}); x = await k.fetchTree(CHATID); ok(x.reason === "bad-answer" && warned("tree-shape") === 1, "tree: an answer without messages");
  answer = reply(200); x = await k.fetchTree(CHATID); ok(x.reason === "bad-answer", "tree: an answer that is not JSON");
  answer = new Error("offline"); x = await k.fetchTree(CHATID); ok(x.reason === "network" && x.status === 0, "tree: no connection");
  answer = { status: 200, json: function () { return Promise.reject(new TypeError("network error")); } }; x = await k.fetchTree(CHATID); ok(x.reason === "network", "tree: a connection that breaks while the body comes in is network, not a bad answer");
  answer = undefined; x = await k.fetchTree(CHATID); ok(!x.ok && x.reason === "bad-answer", "tree: a fetch that answers nothing still resolves");
  var slow = window.fetch; window.fetch = function (u, o) { reqs.push([u, "", o.signal]); return new Promise(function () {}); };
  x = await k.fetchTree(CHATID); ok(x.reason === "timeout" && reqs[reqs.length - 1][2].aborted, "tree: no answer within a minute is timeout, and the request is given up"); window.fetch = slow;

  // --- a Code turn that ended in an error, measured in the desktop app 20.3155.2 on
  // 2026-12-30 (the app's own CLI process was killed): the row says "false", the turn is
  // "incomplete" with end.reason "error", and there is no Read aloud control. That the outlet
  // holds other actions is inferred from the helper's own writing: false in that case.
  function errorTurn(now, stale) {
    noFibers(); page(code(codeRow("e1", 'data-is-streaming="false"'), '<div data-cds="MessageActions"><button>c</button></div>'));
    chain($("root").querySelector('[data-turn-key="e1"]'), [{ now: { turn: Object.assign({ key: "e1" }, now) }, stale: { turn: Object.assign({ key: "e1" }, stale) } }]);
  }
  route("/epitaxy/local_1"); errorTurn({ status: "incomplete", end: { reason: "error" } }, { status: "complete" });
  x = k.readAloud.newest(); ok(x.reply.writing === false && x.button === null, "a turn that ended in an error: finished, without a control");
  await new Promise(function (f) { setTimeout(f, 3500); }); ok(warned("read-aloud") === 0, "... which is no moved anchor and is not reported");
  noFibers();

  // --- a control that stays away (signed out, 3P): one line, and only after it had time to come
  route("/new"); page(feed(chatRow("a", "false")) + composerHtml()); k.readAloud.newest();
  ok(warned("read-aloud") === 0, "a missing control is not reported at once");
  await new Promise(function (f) { setTimeout(f, 1000); });
  $("row-a").insertAdjacentHTML("beforeend", chatButton("late", "idle"));
  await new Promise(function (f) { setTimeout(f, 3000); }); ok(warned("read-aloud") === 0, "a control that comes 1 s later is never reported");
  $("late").remove(); var timers = 0, realTimeout = window.setTimeout; window.setTimeout = function (f, ms) { if (ms === 3000) timers++; return realTimeout.call(window, f, ms); };
  for (var q = 0; q < 50; q++) k.readAloud.newest();
  window.setTimeout = realTimeout; ok(timers === 1, "one timer for any number of calls");
  await new Promise(function (f) { setTimeout(f, 3500); }); ok(warned("read-aloud") === 1, "a control that stays away is reported once");
  delete window.__cdbChat; run(KIT); k = window.__cdbChat; warns.length = 0; // nothing reported so far
  route("/epitaxy/local_1"); errorTurn({ status: "incomplete", end: { reason: "interrupted" } }, { status: "incomplete", end: { reason: "error" } }); k.readAloud.newest();
  await new Promise(function (f) { setTimeout(f, 3500); }); ok(warned("read-aloud") === 1, "a stopped Code turn has a control (measured), so without one it is reported, whatever a stale copy says");
  ok(!document.querySelector("[data-cdb-chat-notice]"), "the notice has gone");
  finish();
})();
`;

console.log("\nD. Page helper in headless Chromium");
{
  const chromium = findChromium();
  if (!chromium) {
    console.log("  SKIP no chromium/chrome on this machine");
    skipped.push("chromium");
  } else {
    const kitSrc = readFileSync(PAGE, "utf8");
    ok(!/[^\x00-\x7f]/.test(kitSrc), "the helper is ASCII");
    const js = (s) => JSON.stringify(s).replace(/<\//g, "<\\/");
    const qw = readFileSync(join(ROOT, "js/quick_write_settings_icon_main.js"), "utf8");
    const mark = { colours: /"linear-gradient\(90deg," \+ \[([^\]]*)\]/.exec(qw)[1].match(/#[0-9a-f]{6}/g), star: /clip-path:(polygon\([^)]*\))/.exec(qw)[1] };
    const file = join(tmp, "page.html");
    writeFileSync(file, `<!doctype html><html><head><meta charset="utf-8"><script>
var KIT = ${js(kitSrc)}, MARK = ${js(mark)}, early = [], diags = [];
window.cdbExtra = { diag: function (l) { diags.push(l); return Promise.resolve(); } };
function run(src) { (0, eval)(src); }
run(KIT);
var before = { kind: __cdbChat.routeKind(), reply: __cdbChat.newestReply(), newest: __cdbChat.readAloud.newest(), items: __cdbChat.rows.list(), notice: __cdbChat.notice("x"), composer: __cdbChat.composer() };
__cdbChat.define("early", { start: function (k, o) { early.push("start:" + o.n + (document.body ? "" : " without a body")); }, stop: function () {} });
before.apply = __cdbChat.apply("early", { n: 0 }); __cdbChat.apply("early", { n: 1 });
</script></head><body><div id="root"></div><pre id="out"></pre><script>
${FIXTURES.replace(/<\/script/g, "<\\/script")}
document.addEventListener("DOMContentLoaded", function () { setTimeout(function () {
${SUITE}
}, 0); });
</script></body></html>`);
    let out = null;
    try { out = readProbe(dumpDom(chromium, file, ["--user-data-dir=" + join(tmp, "profile"), "--virtual-time-budget=120000"]), "out"); } catch (e) { console.log("  " + e.message.split("\n")[0]); }
    if (!out || !out[0]) ok(false, "the page wrote its results");
    else out.forEach((l) => ok(l.startsWith("PASS "), l.replace(/^(PASS|FAIL) /, "")));
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : skipped.length ? SKIP_EXIT : 0);
