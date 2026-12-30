#!/usr/bin/env node
/*
 * test-prefs-presets.mjs - the instruction presets
 * (patches/community/add_feature_prefs_presets.nim -> js/prefs_presets_main.js +
 * js/prefs_presets_page.js), on top of the chat page kit.
 *
 *   A. the real main module with the real kit and sender guard in vm: both
 *      registration orders, off by default, hosts, what reaches the page of a
 *      hostile config
 *   B. the compiled patch on a bundle-head fixture and on the pristine bundle
 *   C. the page script in headless Chromium, driven through DevTools with REAL mouse
 *      and key events: only those move the focus as a user does. fetch is a recorder;
 *      no request leaves the page
 *   D. one mutant per guard of the page script; each must fail its named check
 *
 * THE FAKE SETTINGS PAGE IS READ FROM CODE except where it says "measured": the row, the
 * form, its save on blur, the submit button that exists only for a draft, the query
 * client above the field, the server's answers and the bridge CoworkMemory follow
 * 20.3155.2 (ion-dist chunks cbed0da89, ca70367aa, vendor-query; index.chunk-cd9rah4i.js).
 * Measured in the desktop app 20.3155.2 on 2026-12-30: the field does NOT load
 * again on visibilitychange. See baseline/PREFS_PRESETS_ANCHORS.md.
 *
 * Exit codes follow the repo convention: 0 = PASS, 3 = SKIP, other = FAIL.
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import Module from "node:module";
import { findChromium } from "../lib/theme-engine-harness.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const MAIN = join(ROOT, "js/prefs_presets_main.js");
const PAGE = join(ROOT, "js/prefs_presets_page.js");
const KIT_MAIN = join(ROOT, "js/chat_page_kit_main.js");
const KIT_PAGE = join(ROOT, "js/chat_page_kit_page.js");
const GUARD = join(ROOT, "js/sender_guard.js");
const PATCH_BIN = join(ROOT, "patches/community/add_feature_prefs_presets");
const PRISTINE = join(ROOT, "tmp/app.asar.contents/.vite/build/index.js");
const MARKER = "/*__CDB_PREFS_PRESETS__*/";
const PLACEHOLDER = "__CDB_PREFS_PRESETS_PAGE_SRC__";
const SKIP_EXIT = 3;

let pass = 0, fail = 0;
const skipped = [];
const ok = (c, n) => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log("  FAIL " + n); } };
const count = (s, part) => s.split(part).length - 1;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const absent = [MAIN, PAGE, KIT_MAIN, KIT_PAGE, GUARD].filter((f) => !existsSync(f));
if (absent.length) {
  absent.forEach((f) => console.log("  FAIL missing: " + f));
  console.log("\n0 passed, " + absent.length + " failed");
  process.exit(1);
}
const tmp = mkdtempSync(join(tmpdir(), "cdb-pp-"));
let browser = null;
process.on("exit", () => {
  if (browser) browser.kill("SIGKILL");
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

// ------------------------------------------------------------------------- A
let dirN = 0;
function boot(config, o = {}) {
  const dir = mkdtempSync(join(tmp, "ud" + ++dirN + "-"));
  const app = {}, diags = [], pages = [];
  const electron = {
    app: { getPath: () => dir, on: (ev, fn) => { app[ev] = fn; }, whenReady: () => Promise.resolve() },
    webContents: { getAllWebContents: () => pages }
  };
  const sandbox = {
    require: (m) => (m === "electron" ? electron : Module.createRequire(import.meta.url)(m)),
    process: { platform: o.platform || "linux", env: {} }, setTimeout, clearTimeout,
    __cdbDiag: (l) => diags.push(String(l))
  };
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  const run = (f) => vm.runInContext(readFileSync(f, "utf8"), ctx);
  const write = (v) => writeFileSync(join(dir, "claude-desktop-extra.json"), typeof v === "string" ? v : JSON.stringify(v));
  if (config !== undefined) write(config);
  run(GUARD);
  if (o.main) { vm.runInContext(o.main, ctx); run(KIT_MAIN); } else (o.after ? [KIT_MAIN, MAIN] : [MAIN, KIT_MAIN]).forEach(run);
  const open = (url) => {
    const h = {}, js = [];
    const wc = {
      isDestroyed: () => false, on: (ev, fn) => { h[ev] = fn; }, insertCSS: () => Promise.resolve("k"), removeInsertedCSS: () => Promise.resolve(),
      mainFrame: { url, executeJavaScript: (s) => { js.push(s); return Promise.resolve("started"); } }
    };
    pages.push(wc);
    app["web-contents-created"]({}, wc);
    h["did-navigate"](); h["dom-ready"]();
    return js;
  };
  // What the page's kit is handed, by running what was sent.
  const optsIn = (js) => {
    let opts = null;
    for (const src of js.filter((x) => x.includes('"prefs-presets"'))) {
      const box = { location: { protocol: "https:", host: new URL(pages[pages.length - 1].mainFrame.url).host } };
      box.window = { __cdbChat: { defined: () => true, apply: (id, o) => { opts = o; } } };
      vm.runInNewContext(src, box);
    }
    return opts && JSON.parse(JSON.stringify(opts));
  };
  // A page is opened (which logs what is left out); the list as the settings bridge answers it.
  const opts = () => { const o = optsIn(open("https://claude.ai/new")); return o && { ...o, presets: JSON.parse(JSON.stringify(sandbox.__cdbPrefsPresets.read().presets)) }; };
  return { sandbox, diags, open, write, optsIn, opts };
}
const P = (name, text) => ({ name, text });
const cfg = (presets, enabled = true) => ({ preferencePresets: { enabled, presets } });

console.log("\nA. Main module");
for (const after of [false, true]) {
  const t = boot(undefined, { after });
  await sleep(5);
  ok(t.diags.includes("[chat-kit] installed; prefs-presets=off") || after, "registers " + (after ? "after" : "before") + " the kit, off without a config");
  ok(t.open("https://claude.ai/new").length === 0, "off: the page gets nothing (" + (after ? "after" : "before") + ")");
  t.write(cfg([P("a", "A")]));
  ok(t.sandbox.__cdbPageFeature.refresh("prefs-presets") === true, "refresh sees the switch go on");
  const sent = t.open("https://claude.ai/new");
  ok(JSON.stringify(t.optsIn(sent)) === '{"rev":1}' && !sent.some((x) => x.includes('"A"')), "on: the page gets a number and no preset");
  t.open("https://claude.ai/new"); ok(JSON.stringify(t.optsIn(t.open("https://claude.ai/new"))) === '{"rev":1}', "the same list: the same number");
  t.write(cfg([P("a", "A2")])); ok(JSON.stringify(t.optsIn(t.open("https://claude.ai/new"))) === '{"rev":2}', "a changed text: another number");
}
{
  for (const [v, what] of [[cfg([], false), "enabled:false"], [cfg([], "true"), "enabled:\"true\""], [cfg([], 1), "enabled:1"], [{ preferencePresets: true }, "true"],
    [{ preferencePresets: [{ enabled: true }] }, "a list"], [{ preferencePresets: null }, "null"], ['{"preferencePresets":{"__proto__":{"enabled":true}}}', "enabled only on a prototype key"]]) {
    ok(boot(v).open("https://claude.ai/new").length === 0, "stays off: " + what);
  }
  const t = boot(cfg([P("a", "A")]));
  ok(t.open("app://localhost/new").length === 0, "3P (app://localhost) gets nothing: there is no such account text");
  ok(t.open("https://example.com/").length === 0, "another host gets nothing");
  ok(t.optsIn(t.open("https://claude.com/settings/personalization")) !== null, "claude.com gets it");
  ok(boot(cfg([P("a", "A")]), { platform: "win32" }).sandbox.__cdbPageFeatureQ === undefined, "win32: nothing is registered");
}
{
  const names = (v) => { const t = boot(v); const o = t.opts(); return { n: o && o.presets.map((p) => p.name), o, d: t.diags.filter((l) => l.startsWith("[prefs-presets]")) }; };
  let r = names(cfg([P("  a  ", " A\n"), P("a", "twice"), P("", "x"), P("   ", "x"), P("b", 5), P(7, "x"), P("c"), null, "str", ["d", "x"], 1, P("e", "")]));
  ok(r.n.join() === "a,e" && r.o.presets[0].text === " A\n", "names are trimmed and unique, texts stay as they are, an empty text is allowed, the rest is dropped");
  ok(r.d.length === 1 && r.d[0].startsWith("[prefs-presets] 10 of 12 presets left out"), "the dropped ones are counted in one line");
  r = names(cfg([P("n".repeat(80), "x"), P("\u{1F600}".repeat(80), "y"), P("n".repeat(81), "x"), P("\u{1F600}".repeat(81), "x")]));
  ok(r.n.length === 2, "a name has at most 80 characters, counted as code points");
  r = names(cfg([P("max", "x".repeat(32768)), P("wide", "\u{1F600}".repeat(32768)), P("over", "x".repeat(32769)), P("wide over", "\u{1F600}".repeat(32769)), P("huge", "x".repeat(3e6)), P("n".repeat(3e6), "x")]));
  ok(r.n.join() === "max,wide", "a text has at most 32768 characters, counted as code points; huge strings are dropped");
  r = names(cfg(Array.from({ length: 1e5 }, (_, i) => P("p" + i, "t"))));
  ok(r.n.length === 50 && r.n[49] === "p49", "of 100000 presets the first 50 are taken");
  r = names('{"preferencePresets":{"enabled":true,"presets":[{"name":"__proto__","text":"x"},{"name":"constructor","text":"y"},{"__proto__":{"name":"z","text":"z"}},{"name":"q","text":"q","extra":1}]}}');
  ok(r.n.join() === "__proto__,constructor,q" && Object.keys(r.o.presets[2]).join() === "name,text", "prototype names are plain names, inherited fields do not count, other keys are left out");
  r = names(cfg([P("<img src=x onerror=1>", "</script>\u2028")]));
  ok(r.o.presets[0].name === "<img src=x onerror=1>" && r.o.presets[0].text === "</script>\u2028", "markup reaches the page as the same string");
  for (const bad of [{}, "x", 5, null]) ok(JSON.stringify(names(cfg(bad)).o.presets) === '[]', "presets " + JSON.stringify(bad) + ": an empty list");
  r = names(cfg([P("zqname", 1), P("ok", "zqtext"), P("ok", "zqtext")]));
  ok(r.d.length === 1 && !/zq/.test(r.d.join()), "no name and no text in the log");
}

{
  // The rule and the reader for the settings page.
  const t = boot(cfg([P(" a ", "A"), P("", "x"), P("b", 5)]), { after: true }), api = t.sandbox.__cdbPrefsPresets;
  const J = JSON.stringify;
  ok(!!api && Object.isFrozen(api) && Object.keys(api).join() === "LIMITS,check,read" && J(api.LIMITS) === '{"presets":50,"name":80,"text":32768,"total":262144}', "the settings API: limits, check, read, and no writer");
  ok(J(api.read()) === '{"enabled":true,"presets":[{"name":"a","text":"A"}],"leftOut":2,"problem":null}', "read: what is set, and how many entries cannot be used");
  t.write({}); ok(J(api.read()) === '{"enabled":false,"presets":[],"leftOut":0,"problem":null}', "read: nothing set");
  for (const [v, problem] of [[[P("a", "A")], "not-an-object"], ["x", "not-an-object"], [null, "not-an-object"], [true, "not-an-object"], [{ enabled: true, presets: "x" }, "not-a-list"], [{ enabled: true, presets: null }, "not-a-list"]]) {
    t.write({ preferencePresets: v });
    const r = api.read();
    ok(r.problem === problem && r.leftOut === 1 && r.presets.length === 0, "read: " + J(v) + " is " + problem + ", not an empty store");
  }
  t.write({ preferencePresets: { enabled: true } }); ok(api.read().problem === null && api.read().leftOut === 0, "read: no list yet is an empty store");
  t.sandbox.__cdbPageFeature = undefined; ok(api.read().problem === "no-reader" && api.read().leftOut === 1, "read: without the kit it says that it could not read");
  ok(J(api.check([P(" a ", " A\n"), P("b", "")])) === '{"ok":true,"presets":[{"name":"a","text":" A\\n"},{"name":"b","text":""}]}', "check: names are trimmed, texts stay, an empty text is allowed");
  const many = Array.from({ length: 51 }, (_, i) => P("p" + i, "t"));
  for (const [list, index, field] of [["x", -1, "list"], [many, -1, "list"], [[P("a", "A"), null], 1, "entry"], [[P("  ", "A")], 0, "name"], [[P("n".repeat(81), "A")], 0, "name"], [[P("a", "A"), P(" a", "B")], 1, "name"], [[P("a", 1)], 0, "text"], [[P("a", "x".repeat(32769))], 0, "text"]]) {
    const r = api.check(list);
    ok(r.ok === false && r.index === index && r.field === field && typeof r.error === "string" && !/zq|xxx/.test(r.error), "check refuses: " + (r.error || "nothing"));
  }
  // All texts together.
  const full = (n) => Array.from({ length: n }, (_, i) => P("f" + i, (i % 2 ? "\u{1F600}" : "x").repeat(32768)));
  ok(api.check(full(8)).ok === true, "check: eight texts of full size, counted as code points");
  const over = api.check([...full(8), P("one more", "x")]);
  ok(over.ok === false && over.index === -1 && over.field === "list" && over.error === "the texts of all presets together can have at most 262144 characters (now 262145)", "check refuses more than that and names the limit");
  const v = boot(cfg([...full(8), P("too much", "x"), P("empty", "")]));
  ok(v.sandbox.__cdbPrefsPresets.read().leftOut === 1 && v.opts().presets.map((p) => p.name).slice(-2).join() === "f7,empty", "read and the page: an entry beyond the total is left out, one that still fits is not");
  ok(v.diags.some((l) => l.startsWith("[prefs-presets] 1 of 10 presets left out") && l.includes("all texts together over 262144")), "and counted in the log");
  const odd = boot('{"preferencePresets":{"enabled":true,"presets":[{"name":{"toString":1},"text":"a"},{"name":7,"text":"a"},{"name":["x"],"text":"a"},{"name":"7","text":"b"}]}}');
  ok(J(odd.sandbox.__cdbPrefsPresets.read()) === '{"enabled":true,"presets":[{"name":"7","text":"b"}],"leftOut":3,"problem":null}', "a name that is no text is an unusable entry, never a match for one that reads the same");
  ok(["name"].every((f) => [{ toString: 1 }, 7, ["x"], null].every((n) => api.check([{ name: n, text: "a" }]).field === f)), "check refuses such names");
  ok(J(api.check([{ name: "a", text: "A", note: "x" }]).presets) === '[{"name":"a","text":"A"}]', "check: other keys of an entry are dropped");
  const u = boot(cfg(api.check(many.slice(1)).presets)); ok(u.opts().presets.length === 50, "what check accepts, the page gets in full");
}

{
  // One mutant per guard of the rule and the reader; each must answer differently.
  const src = readFileSync(MAIN, "utf8"), big = [...Array.from({ length: 8 }, (_, i) => P("f" + i, "x".repeat(32768))), P("z", "x")];
  for (const [guard, from, to, config, ask, right] of [
    ["the total, for the page", "if (total + size > MAX_TOTAL) return;", "", cfg(big), (a) => a.read().leftOut, 1],
    ["the total, for a save", "if (total > MAX_TOTAL) return no(", "if (false) return no(", cfg([]), (a) => a.check(big).ok, false],
    ["a name must be a text", 'typeof p.name !== "string" || !p.name.trim()', "!String(p.name).trim()", cfg([]), (a) => { try { return a.check([P({ toString: 1 }, "x")]).field; } catch { return "threw"; } }, "name"],
    ["another kind of value", "if (!problem && v !== undefined && !isObject(v))", "if (false)", { preferencePresets: [P("a", "A")] }, (a) => a.read().problem, "not-an-object"],
    ["another kind of list", "if (!problem && !Array.isArray(list))", "if (false)", cfg("x"), (a) => a.read().problem, "not-a-list"],
    ["no reader", 'catch (e) { problem = "no-reader"; }', "catch (e) {}", cfg([]), (a, box) => { box.__cdbPageFeature = undefined; return a.read().problem; }, "no-reader"]
  ]) {
    const answer = (main) => { const t = boot(config, { main }); return ask(t.sandbox.__cdbPrefsPresets, t.sandbox); };
    ok(count(src, from) === 1 && answer(src) === right && answer(src.replace(from, () => to)) !== right, "mutant killed: " + guard);
  }
  for (const [guard, from, to] of [["the page is told of a change", "if (now !== last)", "if (!last)"], ["and of nothing else", "return { rev: rev };", "return { rev: rev, presets: JSON.parse(now) };"]]) {
    const answer = (main) => { const t = boot(cfg([P("a", "A")]), { main }), url = "https://claude.ai/new", a = t.optsIn(t.open(url)); t.write(cfg([P("a", "B")])); return JSON.stringify([a, t.optsIn(t.open(url))]); };
    ok(count(src, from) === 1 && answer(src) === '[{"rev":1},{"rev":2}]' && answer(src.replace(from, () => to)) !== answer(src), "mutant killed: " + guard);
  }
}

// ------------------------------------------------------------------------- B
console.log("\nB. Compiled patch");
if (!existsSync(PATCH_BIN)) {
  console.log("  SKIP patch binary not compiled: " + PATCH_BIN + " (cd patches && make)");
  skipped.push("patch-bin");
} else {
  const fixture = join(tmp, "index.js");
  const run = () => spawnSync(PATCH_BIN, [fixture], { encoding: "utf8" });
  writeFileSync(fixture, '"use strict";var upstream=1;');
  ok(run().status === 0, "applies");
  const once = readFileSync(fixture, "utf8");
  ok(once.startsWith('"use strict";') && once.endsWith("var upstream=1;") && count(once, MARKER) === 1 && !once.includes(PLACEHOLDER), "after the prologue, once, the rest untouched, no placeholder left");
  const embedded = /\n    src: ("(?:[^"\\]|\\.)*"),/.exec(once);
  ok(!!embedded && JSON.parse(embedded[1]) === readFileSync(PAGE, "utf8"), "the embedded page script equals js/prefs_presets_page.js (else: touch the .nim and make)");
  ok(once.replace(embedded ? embedded[1] : "", '"' + PLACEHOLDER + '"').includes(readFileSync(MAIN, "utf8")), "the main module is the current js/prefs_presets_main.js");
  ok(spawnSync(process.execPath, ["--check", fixture]).status === 0, "the result passes node --check");
  ok(run().status === 0 && readFileSync(fixture, "utf8") === once, "a second run changes nothing");
  const refuses = (text, what) => { writeFileSync(fixture, text); ok(run().status === 1 && readFileSync(fixture, "utf8") === text, what); };
  refuses(once.replace("MAX_PRESETS = 50", "MAX_PRESETS = 51"), "a stale injection fails and writes nothing");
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

// ------------------------------------------------------------------------- C
// Runs in the page before the kit. Every name and text of a user holds "zq", so a leak
// into a log line is one search.
function fakePage() {
  const H = window.H = { requests: [], warns: [], blurs: 0, writes: 0, saves: [], bridgeWrites: 0, early: 0, asks: 0, sets: 0, cancels: 0, slow: [], observers: 0, settingsEscapes: 0, errors: [] };
  window.onerror = (m) => { H.errors.push(String(m)); };
  window.addEventListener("unhandledrejection", (e) => H.errors.push(String(e.reason)));
  console.warn = (m) => H.warns.push(String(m));
  // claude-patches.log: the kit sends its warnings here as well.
  H.diags = [];
  // The settings bridge answers with the list of now (cdb-prefs-presets:read).
  H.listReads = 0; H.rev = 0;
  window.cdbExtra = {
    diag: (l) => { H.diags.push(String(l)); return Promise.resolve(); },
    prefsPresetsRead: async () => { H.listReads++; return { ok: true, enabled: true, presets: JSON.parse(JSON.stringify(H.list)), leftOut: 0, problem: "" }; }
  };
  // Clock: waits of half a second and more run only through H.fire and H.advance, so that
  // the gaps between quick presses do not depend on the machine.
  H.now = 0;
  const later = window.setTimeout, drop = window.clearTimeout;
  window.setTimeout = (fn, ms, ...a) => { if (!(ms >= 400) || H.realClock) return later(fn, ms, ...a); const s = { fn, ms, due: H.now + ms, id: 1e9 + H.slow.length }; H.slow.push(s); return s.id; };
  window.clearTimeout = (id) => { const s = H.slow.find((x) => x.id === id); if (s) s.fn = null; else drop(id); };
  H.fire = (ms) => { const due = H.slow.filter((s) => s.fn && s.ms === ms); due.forEach((s) => { const f = s.fn; s.fn = null; f(); }); return due.length; };
  H.advance = (ms) => { H.now += ms; H.slow.filter((s) => s.fn && s.due <= H.now && s.ms < 1000).forEach((s) => { const f = s.fn; s.fn = null; f(); }); };
  // Frames can be held back, as in a hidden window or one that is blocked.
  const frame = window.requestAnimationFrame.bind(window);
  H.frames = null;
  window.requestAnimationFrame = (f) => (H.frames ? H.frames.push(f) : frame(f));
  H.painted = () => new Promise((f) => frame(() => frame(() => frame(f))));
  // Presses that reach the page and not our menu.
  H.through = 0;
  document.addEventListener("click", (e) => { if (!e.target.closest("[data-cdb-prefs-presets]")) H.through++; }, true);
  // Observers that are connected.
  const MO = window.MutationObserver;
  window.MutationObserver = class extends MO {
    observe(...a) { if (!this.on) { this.on = true; H.observers++; } super.observe(...a); }
    disconnect() { if (this.on) { this.on = false; H.observers--; } super.disconnect(); }
  };
  // Every script write into a textarea is counted; the fake itself uses the native setter.
  const native = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
  Object.defineProperty(HTMLTextAreaElement.prototype, "value", { ...native, set(v) { H.writes++; native.set.call(this, v); } });
  const setRange = HTMLTextAreaElement.prototype.setRangeText;
  HTMLTextAreaElement.prototype.setRangeText = function (...a) { H.writes++; return setRange.apply(this, a); };

  // The server.
  H.profile = { conversation_preferences: "zq one" };
  H.answers = { GET: null, PUT: null };
  H.held = null;
  const json = (status, v) => new Response(typeof v === "string" ? v : JSON.stringify(v), { status });
  // Measured in the desktop app on 2026-12-30: the server stores a text without its trailing spaces
  // and answers with what it stored. Not measured: leading and inner blanks (kept here),
  // and whether it refuses an old base (H.checksBase; off is the worse case for us).
  // H.echo: it answers with the text as sent.
  H.store = (b) => {
    if (H.checksBase && b.base_conversation_preferences !== undefined && b.base_conversation_preferences !== (H.profile.conversation_preferences || "")) {
      return json(409, { error: { type: "conflict_error", details: { error_code: "instructions_changed_since_read", profile: H.profile } } });
    }
    H.profile = { ...H.profile, conversation_preferences: b.conversation_preferences.trimEnd() };
    return json(200, H.echo ? { ...H.profile, conversation_preferences: b.conversation_preferences } : H.profile);
  };
  window.fetch = async (url, o) => {
    const r = { url: String(url), method: (o && o.method) || "GET", body: o && o.body, headers: o && o.headers, credentials: o && o.credentials, cache: o && o.cache };
    H.requests.push(r);
    const a = H.answers[r.method];
    if (r.method === "PUT") H.owed = true;
    if (H.held) await new Promise((f) => H.held.push(f));
    if (a === "network") throw new TypeError("Failed to fetch");
    if (a === "silent") return new Promise(() => {});
    if (a) return json(a[0], a[1]);
    if (r.method === "PUT") return H.store(JSON.parse(r.body));
    return json(200, H.profile);
  };
  H.hold = () => { H.held = []; };
  H.release = () => { const h = H.held || []; H.held = null; h.forEach((f) => f()); };
  // In the page's own time: longer than the script's debounce, and past a hash.
  const digest = crypto.subtle.digest.bind(crypto.subtle);
  H.settle = async () => { for (let i = 0; i < 3; i++) { await digest("SHA-256", new Uint8Array(1)); await new Promise((f) => later(f, 40)); } if (!H.frames) await H.painted(); };
  H.puts = () => H.requests.filter((r) => r.method === "PUT" && !r.up);
  H.ups = () => H.requests.filter((r) => r.up);
  H.gets = () => H.requests.filter((r) => r.method === "GET" && !r.up).length;

  // The settings page. o: disabled, noField, noText, noTitle, noSubmit, noClient, byValue, deaf
  H.show = (o = {}) => {
    H.o = o;
    const row = (inner) => '<div role="group" data-settings-row data-has-below><div style="display:flex;justify-content:space-between" id="line">' +
      (o.noText ? "<div>Instructions for Claude</div>" : '<div data-settings-text id="text"><label for="conversation-preferences">Instructions for Claude</label><div data-settings-desc>Applies to all chats</div></div>') +
      "</div>" + inner + "</div>";
    document.getElementById("root").innerHTML = '<div role="dialog" id="dialog" style="position:fixed;inset:40px;overflow:auto"><ul><li data-testid="personalization-settings"><button id="nav"' + (o.otherPage ? "" : ' aria-current="page"') +
      ">Your Claude</button></li></ul><button id=elsewhere>elsewhere</button><section><div data-settings-group-header>" +
      (o.noTitle ? "<h3>Instructions</h3>" : '<h3 data-settings-group-title id="title">Instructions</h3>') + "</div>" +
      row(o.noField ? "" : '<form id="form"><textarea id="conversation-preferences" rows=3></textarea><span id="save"></span></form>') + "</section></div>";
    if (o.noField) return;
    const f = H.field = document.getElementById("conversation-preferences"), form = document.getElementById("form");
    H.query = H.profile.conversation_preferences || "";
    native.set.call(f, H.query);
    f.disabled = !!o.disabled;
    H.entry = H.newEntry();
    if (!o.noClient) H.hang(o.byValue ? { value: H.client } : { client: H.client });
    H.redraw = () => { document.getElementById("save").innerHTML = f.value !== H.query.replace(/\r\n?/g, "\n") && !o.noSubmit ? '<button type="submit">Save changes</button><button type="button">Discard</button>' : ""; };
    f.addEventListener("input", H.redraw);
    f.addEventListener("blur", () => H.blurs++);
    // Upstream's onBlur, literally (cbed0da89, Zz, M): not when the text is unchanged, a
    // conflict is shown or the focus stays in the form; an EMPTY text is saved too, unless
    // the field is still the active element (only the window lost the focus).
    form.addEventListener("focusout", (e) => {
      if (f.value === H.query.replace(/\r\n?/g, "\n") || o.conflict || form.contains(e.relatedTarget) || (!f.value.trim() && document.activeElement === f)) return;
      const v = f.value;
      H.saves.push(v);
      // With the text the draft started from as the base: the live page (2026-12-30) and the
      // bundle of 20.10192.0; the one of 20.3155.2 sent none.
      const b = { conversation_preferences: v, base_conversation_preferences: H.query };
      H.requests.push({ url: "/api/account_profile", method: "PUT", credentials: "same-origin", up: true, body: JSON.stringify(b) });
      const land = () => {
        const r = H.store(b);
        H.upStatus = r.status;
        if (r.status !== 200) return; // a conflict: the draft stays, upstream shows a notice
        H.entry.state.data = { ...H.profile }; H.query = H.profile.conversation_preferences;
        if (f.value === v) native.set.call(f, H.query);
        H.redraw();
      };
      if (H.upHeld) H.upHeld.push(land); else later(land, 5);
    });
    form.addEventListener("submit", (e) => e.preventDefault());
  };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") H.settingsEscapes++; });
  // The page's query client. Upstream's has staleTime 12 h and no reload on focus or
  // visibilitychange (measured), so the field changes only through these calls. o.deaf: the
  // client takes them, the field does not follow. o.noClient: none above the field.
  const lf = (v) => (v || "").replace(/\r\n?/g, "\n");
  H.render = () => {
    if (!H.field || !H.field.isConnected || H.o.deaf) return;
    const clean = H.field.value === lf(H.query);
    H.query = H.entry.state.data.conversation_preferences || "";
    if (clean) native.set.call(H.field, H.query);
    H.field.defaultValue = H.query; // React writes it as well: the one mutation a new text makes
    H.redraw();
  };
  H.follow = () => { H.o.deaf = false; H.render(); };
  // Another account's settings on the screen.
  H.account = (text) => { H.entry = H.newEntry(); H.entry.queryKey = ["account_profile", "u2"]; H.entry.state.data = { conversation_preferences: text }; H.render(); };
  H.hidden = false;
  Object.defineProperty(document, "visibilityState", { get: () => (H.hidden ? "hidden" : "visible") });
  H.newEntry = () => ({ queryKey: ["account_profile", "u1"], state: { data: { work_function: "zq kept", ...H.profile }, fetchStatus: "idle" }, isActive: () => true });
  const mine = (key) => key.length === 1 && key[0] === "account_profile";
  H.client = {
    getQueryCache: () => ({ findAll: ({ queryKey }) => (mine(queryKey) ? [H.entry, ...(H.more || [])] : []) }),
    setQueryData: (key, make) => { if (key !== H.entry.queryKey) throw new Error("another key"); H.sets++; H.entry.state.data = make(Object.freeze(H.entry.state.data)); later(H.render, 0); },
    cancelQueries: ({ queryKey }) => { if (mine(queryKey)) { H.cancels++; H.entry.state.fetchStatus = "idle"; } return Promise.resolve(); },
    invalidateQueries: ({ queryKey }) => {
      if (!mine(queryKey)) return Promise.resolve();
      H.asks++;
      H.requests.push({ url: "/api/account_profile", method: "GET", credentials: "same-origin", up: true });
      return new Promise((f) => later(() => { H.entry.state.data = { ...H.entry.state.data, ...H.profile }; H.render(); f(); }, 5));
    }
  };
  // What hangs over the field: its own fiber, then the provider's (component: client,
  // context: value).
  H.hang = (props) => { H.field["__reactFiber$t"] = { memoizedProps: {}, return: { memoizedProps: { children: null }, return: { memoizedProps: props, return: null } } }; };

  // The bridge to this computer's Cowork text: a string, null without a file, or it throws.
  H.bridge = (read) => { window["claude.web"] = { CoworkMemory: { readGlobalMemory: async () => read(), writeGlobalMemory: async () => { H.bridgeWrites++; return true; } } }; };
  document.addEventListener("pointerdown", (e) => { const b = e.target.closest && e.target.closest("button"); if (b && /^Replace/.test(b.textContent) && b.getAttribute("aria-disabled")) H.early++; }, true);

  const q = (s) => document.querySelector(s);
  H.button = () => q('[data-cdb-prefs-presets="button"]');
  H.popup = () => q('[data-cdb-prefs-presets="popup"]');
  H.items = () => (H.popup() ? [...H.popup().querySelectorAll("button")] : []);
  H.item = (name) => H.items().find((b) => b.firstChild.textContent === name);
  H.checked = () => H.items().filter((b) => b.getAttribute("aria-checked") === "true").map((b) => b.firstChild.textContent).join();
  H.notice = () => { const n = q("[data-cdb-chat-notice]"); return n ? n.textContent : ""; };
  H.text = () => (H.popup() ? H.popup().innerText : "");
  H.asked = () => H.text().includes("Replace the current instructions?");
  H.calm = () => H.asked() && H.items().every((b) => !b.style.opacity && !b.hasAttribute("aria-disabled"));
  H.waiting = () => H.items().length > 0 && H.items().every((b) => b.style.opacity === "0.5" && b.getAttribute("aria-disabled") === "true");
  // Lines with this key in either channel; main drops repeated ones.
  H.warned = (key) => new Set(H.diags.filter((w) => w.startsWith("[cdb-prefs-presets] " + key + ":"))).size;
  H.keys = (list) => [...new Set(list.filter((l) => l.startsWith("[cdb-prefs-presets] ")).map((l) => l.slice(20).split(":")[0]))];
  H.presets = [{ name: "zq One", text: "zq one" }, { name: "zq Two", text: "zq two" }, { name: "zq Off", text: "" }];
  // A write is over when its outcome is told, which waits for the field.
  new MO((rs) => { if (rs.some((r) => r.target.nodeType === 1 && r.target.matches("[data-cdb-chat-notice]"))) H.owed = false; }).observe(document.documentElement, { childList: true, subtree: true });
  H.list = H.presets;
  H.start = (presets) => {
    const was = JSON.stringify(H.list);
    H.list = presets || H.presets;
    if (!H.rev || JSON.stringify(H.list) !== was) H.rev++;
    return window.__cdbChat.apply("prefs-presets", { rev: H.rev });
  };
  H.stop = () => (H.owed = false, 0) || window.__cdbChat.apply("prefs-presets", null);
}

const TABS = 4; // scenarios side by side, each in a window with an emulated focus of its own
async function connect(chromium) {
  const profile = join(tmp, "chromium");
  browser = spawn(chromium, ["--headless", "--disable-gpu", "--no-sandbox", "--no-first-run",
    // The tabs behind the first one would get one timer a second.
    "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
    "--window-size=1000,800", "--remote-debugging-port=0",
    "--user-data-dir=" + profile, "about:blank"], { stdio: "ignore" });
  const portFile = join(profile, "DevToolsActivePort");
  for (let i = 0; i < 300 && !(existsSync(portFile) && readFileSync(portFile, "utf8").includes("\n")); i++) await sleep(50);
  const port = readFileSync(portFile, "utf8").split("\n")[0];
  return Promise.all(Array.from({ length: TABS }, (_, i) => openTab(port, i)));
}
async function openTab(port, i) {
  // A window of its own: a tab behind another one takes seconds to answer a press.
  const top = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl);
  await new Promise((r, j) => { top.onopen = r; top.onerror = () => j(new Error("no DevTools connection")); });
  const made = new Promise((r) => { top.onmessage = (m) => r(JSON.parse(m.data)); });
  top.send(JSON.stringify({ id: 1, method: "Target.createTarget", params: { url: "about:blank", newWindow: true, width: 1000, height: 800 } }));
  const id = (await made).result.targetId;
  top.close();
  const ws = new WebSocket(`ws://127.0.0.1:${port}/devtools/page/${id}`);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error("no DevTools connection")); });
  let n = 0;
  const waiting = new Map(), loads = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.method === "Page.loadEventFired") loads.splice(0).forEach((f) => f());
    if (!d.id) return;
    const w = waiting.get(d.id);
    waiting.delete(d.id);
    if (d.error) w[1](new Error(d.error.message)); else w[0](d.result);
  };
  const cdp = (method, params = {}) => new Promise((r, j) => { waiting.set(++n, [r, j]); ws.send(JSON.stringify({ id: n, method, params })); });
  await cdp("Page.enable");
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  return { cdp, loaded: () => new Promise((r) => loads.push(r)), html: join(tmp, "page" + i + ".html") };
}

function writePage(html, src) {
  const js = (s) => JSON.stringify(s).replace(/<\//g, "<\\/").replace(/<!--/g, "<\\!--");
  writeFileSync(html, `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script>
(${fakePage})();
(0, eval)(${js(readFileSync(KIT_PAGE, "utf8"))});
(0, eval)(${js(src)});
</script></body></html>`);
}

/** One scenario on a fresh page. Answers [[passed, name], ...]. */
async function play(link, name, src, patience) {
  const out = [];
  const loaded = link.loaded();
  writePage(link.html, src);
  await link.cdp("Page.navigate", { url: pathToFileURL(link.html).href });
  await loaded;
  const ev = async (code) => {
    const r = await link.cdp("Runtime.evaluate", { expression: code, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(code + " -> " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text).split("\n")[0]);
    return r.result.value;
  };
  const wait = async (code) => {
    for (const end = Date.now() + patience; ;) { if (await ev("!!(" + code + ")")) return true; if (Date.now() > end) return false; await sleep(15); }
  };
  const mouse = async (target) => {
    const at = await ev(`(() => { const n = ${target}; if (!n) return null; const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    if (!at) throw new Error("nothing to click: " + target);
    for (const type of ["mousePressed", "mouseReleased"]) await link.cdp("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
  };
  const key = async (k, o = {}) => {
    const code = { Escape: 27, Enter: 13, " ": 32, ArrowDown: 40, ArrowUp: 38, Delete: 46, Backspace: 8, Home: 36, End: 35, Tab: 9 }[k];
    const text = { Enter: "\r", " ": " " }[k];
    const e = { key: k, code: k === " " ? "Space" : k, windowsVirtualKeyCode: code, modifiers: o.shift ? 8 : 0 };
    const down = (autoRepeat) => link.cdp("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...e, ...(text ? { text } : {}), autoRepeat });
    await down(false);
    for (let i = 0; i < (o.repeats || 0); i++) { await ev("H.advance(40)"); await sleep(10); await down(true); }
    await link.cdp("Input.dispatchKeyEvent", { type: "keyUp", ...e });
  };
  const at = (target) => ev(`(() => { const r = ${target}.getBoundingClientRect(); return { x: r.left + r.width / 4, y: r.top + r.height / 2 }; })()`);
  /** Quick presses at one place, `gap` ms from press to press on the page's clock. */
  const presses = async (spot, n, gap, touch) => {
    for (let i = 1; i <= n; i++) {
      if (touch) {
        await link.cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [spot] });
        await link.cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } else for (const type of ["mousePressed", "mouseReleased"]) await link.cdp("Input.dispatchMouseEvent", { type, ...spot, button: "left", clickCount: i });
      if (i < n) { await ev("H.settle()"); await ev(`H.advance(${gap})`); }
    }
  };
  const t = {
    ev, wait, mouse, key, at, presses, cdp: link.cdp,
    settle: () => ev("H.settle()"),
    type: (text) => link.cdp("Input.insertText", { text }),
    ok: (c, n) => out.push([!!c, n]),
    is: async (code, n) => out.push([await ev("!!(" + code + ")"), n]),
    // Settings open, feature on, button there.
    up: async (o = {}, presets) => { await ev(`H.show(${JSON.stringify(o)}); H.start(${JSON.stringify(presets)})`); return wait("H.button()"); },
    // The same where no button is due.
    show: async (o) => { await ev(`H.show(${JSON.stringify(o)}); H.start()`); await t.settle(); },
    // A menu that was chosen from stays for the time of a double-click.
    after: () => ev("H.advance(600)"),
    open: async () => { await t.after(); if (!(await ev("!!H.popup()"))) await mouse("H.button()"); return wait("H.popup()"); },
    choose: async (n) => { await wait("!H.owed"); await t.open(); await mouse(`H.item(${JSON.stringify(n)})`); },
    // Answers the question as a user does who has read it.
    calm: async () => { if (!(await wait("H.asked()"))) throw new Error("no question"); await ev("H.painted().then(() => H.advance(600))"); if (!(await ev("H.calm()"))) throw new Error("the question does not take an answer after its wait"); },
    answer: async (n) => { await t.calm(); await mouse(`H.item(${JSON.stringify(n)})`); },
    // No write now, and none after everything has settled.
    noPut: async (n) => { await t.settle(); await t.is("H.puts().length === 0", n + ": no PUT"); }
  };
  try {
    await SCENARIOS[name](t);
    // True for every scenario.
    out.push([await ev("H.writes === 0 && H.bridgeWrites === 0 && H.errors.length === 0"), "nothing is written into the field or the bridge, no script error"]);
    const said = await ev("({ warns: H.keys(H.warns), diags: H.keys(H.diags) })");
    const loud = said.warns.filter((k) => !WARNINGS.includes(k)), quiet = said.diags.filter((k) => !said.warns.includes(k) && !NORMAL_KEYS.includes(k));
    out.push([!loud.length && !quiet.length, "each line is in its channel" + (loud.length ? "; normal but a warning: " + loud : "") + (quiet.length ? "; not a warning: " + quiet : "")]);
    out.push([await ev("!/zq/i.test(H.warns.join() + H.diags.join())"), "no name and no text in the log"]);
    out.push([await ev('H.requests.every((r) => r.url === "/api/account_profile" && r.credentials === "same-origin" && (r.up || r.cache === "no-store"))'), "requests go to the profile only, past the cache"]);
  } catch (e) { out.push([false, "scenario error: " + e.message]); }
  return out.map(([c, n]) => [c, name + ": " + n]);
}

/** All jobs over the tabs; the answers in the order of the jobs. */
async function playAll(links, jobs) {
  const out = [];
  let next = 0;
  await Promise.all(links.map(async (link) => {
    for (let i; (i = next++) < jobs.length;) out[i] = await play(link, jobs[i].scenario, jobs[i].src, jobs[i].patience);
  }));
  return out;
}

// Which keys may warn, pinned. A warning says that the page, the bridge or the server was
// not as expected; a normal event must not be one.
const WARNINGS = ["field", "place", "row-text", "page-client", "page-profile", "cowork-local", "cowork-set", "applied-outdated", "presets-unread", "refused-script", "ask-no-button", "error",
  "read-http", "read-shape", "refused-hash", "refused-other-text", "write-http", "write-refused", "write-shape"];
const NORMAL_KEYS = ["already-active", "applied", "applied-draft", "applied-elsewhere", "read-network", "read-none", "refused-account", "refused-busy", "refused-disabled",
  "refused-draft", "refused-no-field", "refused-too-long", "write-changed", "write-network"];

const NO_PUT = async (t, notice, key) => {
  t.ok(await t.wait(`H.notice().includes(${JSON.stringify(notice)})`), "says \"" + notice + "\"");
  await t.is(`H.warned(${JSON.stringify(key)}) === 1`, "logs " + key);
  await t.noPut(key);
};
const EIGHT = [["1"], ["2"], ["3"], ["4", ""], ["5"], ["6"], ["7"], ["8", ""]].map(([n, text]) => P("zq " + n, text === undefined ? "zq text " + n : text));
const SCENARIOS = {
  place: async (t) => {
    t.ok(await t.up(), "the button is there");
    await t.is('H.button().parentNode.id === "line" && H.button() === H.button().parentNode.lastChild', "last child of the text block's parent");
    await t.is('H.button().querySelector("[data-cdb-mark]") && H.button().title === "Instruction presets (Claude Desktop Extra)" && document.querySelectorAll("[data-cdb-prefs-presets]").length === 1', "one button with the Extra mark and the tooltip");
    await t.is("H.requests.length === 0", "drawing sends no request");
    await t.ev("H.button().remove()");
    t.ok(await t.wait("H.button()"), "back after a re-render that dropped it");
    await t.ev("H.show()");
    t.ok(await t.wait('H.button() && H.button().parentNode.id === "line"'), "back after a re-render of the whole page");
    await t.ev('document.getElementById("line").appendChild(document.createElement("i"))');
    t.ok(await t.wait("H.button() === H.button().parentNode.lastChild"), "last again when upstream adds a neighbour");
    await t.ev("H.field.disabled = true");
    t.ok(await t.wait("!H.button()"), "gone when the field gets disabled");
    await t.ev("H.field.disabled = false");
    t.ok(await t.wait("H.button()"), "back when it is enabled");
    await t.ev('document.getElementById("root").innerHTML = ""');
    t.ok(await t.wait("H.observers === 1 && !H.button()"), "Settings closed: only the outer observer is left");
    await t.is("H.warns.length === 0", "no warning");
  },
  "place-title": async (t) => {
    t.ok(await t.up({ noText: true }), "without [data-settings-text] the button is there");
    await t.is('H.button().previousSibling.id === "title" && H.warned("row-text") === 1', "right after the group title, logged once");
  },
  "place-none": async (t) => {
    await t.show({ noText: true, noTitle: true });
    await t.is("!H.button() && H.warns.length === 0 && H.fire(4000) === 1", "no place: nothing drawn, one check waits 4 s");
    await t.is('H.warned("place") === 1 && !H.button()', "then one warning");
  },
  "place-missing": async (t) => {
    await t.show({ noField: true });
    await t.is("!H.button() && H.warns.length === 0 && H.fire(4000) === 1", "no field on its page: nothing drawn, one check waits 4 s");
    await t.is('H.warned("field") === 1', "then one warning");
    await t.ev('document.getElementById("line").appendChild(document.createElement("i"))');
    await t.settle();
    await t.ev("H.fire(4000)");
    await t.is("H.warns.length === 1 && H.requests.length === 0", "only once, and no request");
  },
  // One of our Extra pages, opened from this one: the address stays, Anthropic's page is
  // hidden and not removed (js/extra_settings_page.js, show()). Seen as a false alarm live.
  "place-extra": async (t) => {
    await t.up(); await t.ev("H.extra = () => { document.querySelector('section').style.display = 'none'; const p = H.panel = document.createElement('div'); p.className = 'cdbx-panel'; p.textContent = 'Community Features'; document.getElementById('dialog').append(p); }; H.extra()");
    await t.settle(); await t.is("!H.button() && H.fire(4000) === 0 && H.warns.length === 0", "an Extra page over the settings page: no button, no check, no warning");
    await t.ev("document.querySelector('section').style.display = ''; H.panel.remove()"); t.ok(await t.wait("H.button()"), "back on Anthropic's page: the button is there");
    await t.ev("H.show({ noField: true })"); await t.settle(); await t.ev("H.extra()"); await t.settle(); await t.ev("H.fire(4000)");
    await t.is("H.warned('field') === 0", "left for an Extra page before the 4 s were over: no warning either");
    await t.ev("document.querySelector('section').style.display = ''; H.panel.remove()"); await t.settle(); await t.ev("H.fire(4000)");
    await t.is("H.warned('field') === 1", "back on a page that lacks the field: the warning comes");
  },
  "place-late": async (t) => {
    await t.show({ noField: true });
    await t.ev("H.show()");
    t.ok(await t.wait("H.button()"), "a field that comes later gets its button");
    await t.is("H.fire(4000) === 0 && H.warns.length === 0", "and no warning");
  },
  "place-other": async (t) => {
    await t.show({ noField: true, otherPage: true });
    await t.is("H.fire(4000) === 0 && H.warns.length === 0", "another settings page: no check, no warning");
  },
  locked: async (t) => {
    await t.show({ disabled: true });
    await t.settle();
    await t.is("!H.button() && H.requests.length === 0 && H.fire(4000) === 0 && H.warns.length === 0", "a field the organization locked: nothing drawn, sent or logged");
  },

  "focus-mouse": async (t) => {
    await t.up();
    await t.mouse("H.field"); await t.key("End"); await t.type(" zq draft");
    await t.is("document.activeElement === H.field && H.field.value === 'zq one zq draft' && document.querySelector('button[type=submit]')", "(a draft with the focus in the field)");
    await t.mouse("H.button()");
    t.ok(await t.wait("H.popup()"), "a mouse press opens the menu");
    await t.is("document.activeElement === H.field && H.blurs === 0", "opening by mouse leaves the focus in the field");
    await t.is("H.saves.length === 0", "opening by mouse does not trigger upstream's save");
    await t.mouse("H.popup().lastChild");
    await t.is("document.activeElement === H.field && H.blurs === 0 && H.popup()", "a press inside the menu leaves the focus in the field");
    await t.key("ArrowDown");
    await t.is("document.activeElement === H.field", "arrow keys stay with the field");
    await t.key("Escape");
    await t.is("!H.popup() && H.settingsEscapes === 0", "Escape closes the menu and does not reach Settings");
    await t.is("document.activeElement === H.field && H.blurs === 0 && H.saves.length === 0", "closing leaves the focus in the field");
    await t.key("Escape");
    await t.is("H.settingsEscapes === 1", "the next Escape is upstream's");
    await t.ev("H.button().click()");
    t.ok(await t.wait("H.popup()") && await t.ev("document.activeElement === H.field && H.blurs === 0"), "a click from a script opens the menu only, and leaves the focus as well");
    await t.mouse("H.field");
    await t.is("!H.popup() && H.blurs === 0", "a press outside closes the menu");
    await t.mouse("H.button()"); await t.wait("H.popup()"); await t.mouse("H.button()");
    await t.is("!H.popup()", "a second press on the button closes it");
    await t.mouse('document.getElementById("elsewhere")');
    await t.is("H.blurs === 1 && H.saves.length === 1", "(control: the fake does save when the focus leaves)");
  },
  "focus-emptied": async (t) => {
    await t.up(); await t.mouse("H.field"); await t.ev("H.field.select()"); await t.key("Delete");
    await t.is("H.field.value === '' && document.querySelector('button[type=submit]')", "(the user emptied the field)");
    await t.choose("zq Two");
    await NO_PUT(t, "Save or discard your changes first.", "refused-draft");
    await t.is("H.blurs === 0 && H.ups().length === 0 && H.profile.conversation_preferences === 'zq one'", "our menu does not make upstream save the empty text");
    await t.mouse('document.getElementById("elsewhere")');
    t.ok(await t.wait("H.ups().length === 1 && H.profile.conversation_preferences === ''"), "(control: upstream saves it when the focus moves elsewhere)");
  },
  "window-blur": async (t) => {
    await t.up(); await t.ev("H.upHeld = []"); await t.mouse("H.field"); await t.key("End"); await t.type(" zq draft");
    // What Chromium sends when only the window loses the focus: the field stays active.
    await t.ev("H.field.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }))");
    await t.is("H.ups().length === 1 && document.activeElement === H.field", "(the window lost the focus: upstream is saving the draft)");
    await t.choose("zq Two");
    await NO_PUT(t, "If they are being saved right now, wait a moment.", "refused-draft");
    await t.ev("H.upHeld.forEach((f) => f())"); await t.choose("zq Two");
    t.ok(await t.wait("H.asked()"), "once it has landed the user's draft is an unsaved text: the question");
    await t.noPut("asked about the saved draft");
    await t.is("H.profile.conversation_preferences === 'zq one zq draft'", "and the draft is what the account holds");
  },
  "focus-keys": async (t) => {
    await t.up();
    await t.ev("H.button().focus()"); await t.key("Enter");
    t.ok(await t.wait("H.popup() && document.activeElement === H.items()[0]"), "Enter on the button opens the menu with the focus on its first entry");
    await t.key("ArrowDown"); await t.is("document.activeElement === H.items()[1]", "ArrowDown");
    await t.key("End"); await t.is("document.activeElement === H.items()[2]", "End");
    await t.key("ArrowDown"); await t.is("document.activeElement === H.items()[0]", "wraps around");
    await t.key("Escape"); await t.is("!H.popup() && document.activeElement === H.button() && H.settingsEscapes === 0", "Escape gives the focus back to the button");
    await t.key("ArrowDown"); t.ok(await t.wait("H.popup() && document.activeElement === H.items()[0]"), "ArrowDown on the button opens it too");
    await t.key("Tab"); await t.is("!H.popup() && document.activeElement !== document.body", "Tab closes it and moves on from the button");
    await t.ev("H.profile.conversation_preferences = 'zq other'; H.show()"); await t.wait("H.button()");
    await t.ev("H.button().focus()"); await t.key("Enter"); await t.wait("H.popup()"); await t.key("Enter");
    t.ok(await t.wait("H.asked() && document.activeElement === H.item('Cancel')"), "the question starts on Cancel");
    await t.calm(); await t.key("Enter");
    await t.is("!H.popup() && document.activeElement === H.button()", "Enter there cancels");
    await t.noPut("cancelled by keyboard");
  },

  list: async (t) => {
    await t.up({}, [P("<img src=x onerror=H.errors.push(1)><b>zq</b>", "zq x"), P("zq One", "\n zq one\r\n")]);
    await t.open();
    await t.is("H.items()[0].firstChild.textContent === '<img src=x onerror=H.errors.push(1)><b>zq</b>' && !H.popup().querySelector('img,b')", "markup in a name stays text");
    t.ok(await t.wait("H.checked() === 'zq One'"), "the preset with the account's text has the check mark; outer blanks and line ends do not count");
    await t.is("!H.text().includes('not saved')", "no line about an unsaved text");
    await t.is("!H.text().includes('clears the text')", "(no preset here is empty)");
    await t.is("H.text().trim().endsWith('Edit presets in Settings -> Extra -> Community -> Chat')", "the last line says where presets are edited");
    await t.is("H.gets() === 1 && H.puts().length === 0", "opening reads once and writes nothing");
  },
  "list-unsaved": async (t) => {
    await t.ev("H.profile.conversation_preferences = 'zq hand written'");
    await t.up(); await t.open();
    t.ok(await t.wait("H.text().includes('Current text is not saved as a preset')"), "an unsaved text is named");
    await t.is("H.checked() === ''", "no check mark");
  },
  "list-empty": async (t) => {
    await t.up({}, []); await t.open(); await t.settle();
    await t.is("H.text().trim() === 'Edit presets in Settings -> Extra -> Community -> Chat' && H.requests.length === 0", "no presets: only the last line, no request");
  },
  "list-unread": async (t) => {
    await t.ev("H.answers.GET = [500, 'x']"); await t.up(); await t.open();
    t.ok(await t.wait("H.text().includes('The current text could not be read')") && await t.ev("H.warned('read-http') === 1"), "a failed read is said in the menu and logged");
  },
  "list-update": async (t) => {
    await t.up(); await t.open();
    await t.ev("H.start([{ name: 'zq New', text: 'zq new' }])");
    await t.is("!H.popup() && H.button()", "changed presets close an open menu");
    await t.open(); await t.is("H.items().length === 1 && H.item('zq New')", "the new list is shown");
  },
  "list-clears": async (t) => {
    await t.up({}, [P("zq Off", " \n"), P("zq Two", "zq two")]); await t.open();
    await t.is("H.item('zq Off').innerText.includes('clears the text') && !H.item('zq Two').innerText.includes('clears')", "an empty preset is marked as clearing the text");
  },
  // What a script of the page can find without asking the bridge itself.
  "list-private": async (t) => {
    await t.up(); await t.settle();
    await t.is("H.listReads === 0", "with the button on the screen the list has not been read");
    await t.is("!('_shared' in __cdbChat) && !Object.values(__cdbChat).some((v) => /zq/.test(JSON.stringify(v) || ''))", "the kit shows the page no record of the features and no preset");
    await t.open(); await t.is("H.listReads === 1 && H.items().length === 3", "opening the menu reads it");
    await t.is("!Object.values(__cdbChat).some((v) => /zq/.test(JSON.stringify(v) || ''))", "and still none");
    await t.key("Escape"); await t.ev("H.list = [{ name: 'zq New', text: 'zq new' }]"); await t.open();
    await t.is("H.listReads === 2 && H.item('zq New') && H.items().length === 1", "every opening shows the list of now");
  },
  "list-unreadable": async (t) => {
    await t.up();
    for (const [bridge, what] of [["cdbExtra.prefsPresetsRead = async () => { throw new Error('zq') }", "it throws"], ["cdbExtra.prefsPresetsRead = async () => ({ ok: false, error: 'zq' })", "it refuses"],
      ["cdbExtra.prefsPresetsRead = async () => ({ ok: true })", "no list"], ["cdbExtra.prefsPresetsRead = () => new Promise(() => {})", "no answer"], ["delete cdbExtra.prefsPresetsRead", "no such function"]]) {
      await t.ev(`document.querySelector("[data-cdb-chat-notice]")?.remove(); ${bridge}`); await t.mouse("H.button()");
      if (what === "no answer") { await t.settle(); await t.ev("H.fire(5000)"); }
      t.ok(await t.wait("H.notice() === 'Your presets could not be read. Nothing was changed.'") && await t.ev("!H.popup()"), what + ": said, and no menu");
    }
    await t.is("H.warned('presets-unread') > 0 && H.requests.length === 0", "logged, and no request");
  },
  "list-twice": async (t) => {
    await t.up(); await t.ev("H.answer = null; cdbExtra.prefsPresetsRead = () => new Promise((f) => { H.answer = () => f({ ok: true, presets: H.list }); })");
    await t.mouse("H.button()"); await t.mouse("H.button()"); await t.ev("H.answer()"); await t.settle(); await t.is("!H.popup()", "a second press while the list is read takes the first one back");
    await t.mouse("H.button()"); await t.ev("H.answer()"); t.ok(await t.wait("H.popup()"), "the next one opens the menu");
  },
  "list-late": async (t) => {
    await t.up(); await t.ev("H.answers.GET = [500, 'x']; H.hold()"); await t.open(); await t.key("Escape");
    await t.ev("H.release()"); await t.settle();
    await t.is("H.warns.length === 0 && !H.popup()", "an answer for a closed menu is dropped");
  },

  apply: async (t) => {
    await t.up(); await t.choose("zq Two");
    t.ok(await t.wait("H.puts().length === 1"), "a preset is written");
    await t.is(`H.puts()[0].body === '{"conversation_preferences":"zq two","base_conversation_preferences":"zq one"}'`, "the exact body without the union");
    await t.is(`JSON.stringify(H.puts()[0].headers) === '{"Content-Type":"application/json"}'`, "as JSON");
    await t.is("H.requests.map((r) => r.method).join() === 'GET,GET,PUT'", "the profile is read right before the write");
    t.ok(await t.wait("H.notice() === 'Saved. New chats use this text.'"), "says that it is saved");
    await t.is("H.sets === 1 && H.asks === 0 && H.warned('applied') === 1 && H.field.value === 'zq two'", "the page's own copy gets the saved text, and the field shows it");
    await t.is("H.waiting()", "the menu is still there, dimmed"); await t.after(); await t.is("!H.popup()", "and closed after the time of a double-click");
    await t.choose("zq One");
    t.ok(await t.wait("H.puts().length === 2 && H.profile.conversation_preferences === 'zq one'"), "and back");
  },
  "apply-empty": async (t) => {
    await t.up(); await t.choose("zq Off");
    t.ok(await t.wait("H.puts().length === 1 && JSON.parse(H.puts()[0].body).conversation_preferences === ''"), "an empty preset clears the text");
    await t.ev("H.show()"); await t.wait("H.button()"); await t.choose("zq Two");
    t.ok(await t.wait("H.puts().length === 2"), "an empty account text is replaced without a question");
  },
  "apply-null": async (t) => {
    await t.ev("H.profile.conversation_preferences = null"); await t.up(); await t.choose("zq Two");
    t.ok(await t.wait("H.puts().length === 1 && JSON.parse(H.puts()[0].body).base_conversation_preferences === ''"), "null counts as no text");
  },
  // After a save the page's copy is renewed, so upstream's save on blur has nothing old.
  renew: async (t) => {
    await t.up({ byValue: true }); await t.ev("H.entry.state.fetchStatus = 'fetching'; H.answers.PUT = [200, { conversation_preferences: 'zq two', cowork_instructions_union: true, cowork_global_instructions: '', other: 1 }]");
    await t.choose("zq Two"); t.ok(await t.wait("H.field.value === 'zq two'"), "a client found through the context is used as well");
    await t.is("H.cancels === 1", "a read that is under way is stopped first");
    await t.is("JSON.stringify(H.entry.state.data) === JSON.stringify({ work_function: 'zq kept', conversation_preferences: 'zq two', cowork_instructions_union: true, cowork_global_instructions: '' })", "the text and Cowork's two fields come from the answer, everything else stays");
    await t.ev("H.answers.PUT = null; H.profile.conversation_preferences = 'zq two'");
    await t.mouse("H.field"); await t.mouse('document.getElementById("elsewhere")'); await t.settle();
    await t.is("H.blurs > 0 && H.ups().length === 0 && H.profile.conversation_preferences === 'zq two'", "focus and leave the field: upstream sends nothing");
    await t.mouse("H.field"); await t.key("End"); await t.type("!"); await t.mouse('document.getElementById("elsewhere")');
    t.ok(await t.wait("H.profile.conversation_preferences === 'zq two!'"), "an edit starts from the preset, not from the old text");
  },
  "renew-draft": async (t) => {
    await t.up(); await t.open(); await t.wait("H.checked()"); await t.ev("H.sent = window.fetch; window.fetch = async (u, o) => { if (o.method === 'PUT') H.hold(); return H.sent(u, o); }");
    await t.choose("zq Two"); await t.wait("H.puts().length === 1"); await t.mouse("H.field"); await t.key("End"); await t.type(" zq draft"); await t.ev("H.release()");
    t.ok(await t.wait("H.notice() === 'Saved. But the field holds changes of yours: saving them would replace this preset. Discard them to keep it.'"), "typed while the preset was saved: the notice names the danger");
    await t.is("H.field.value === 'zq one zq draft' && H.warned('applied-draft') === 1 && H.ups().length === 0", "the draft stays and is not sent by us");
  },
  outdated: async (t) => {
    await t.up({ noClient: true }); await t.choose("zq Two");
    t.ok(await t.wait("H.notice() === 'Saved. But the field still shows the old text, and an edit there would replace this preset. Close and reopen Settings first.'"), "no client above the field: the notice says what the field shows and what to do");
    await t.is("H.warned('page-client') === 1 && H.warned('applied-outdated') === 1 && H.field.value === 'zq one'", "both are logged, the field is not touched");
    await t.is("H.button().textContent === 'Presets - reopen Settings' && H.button().title.startsWith('The field shows an old text.')", "the button goes on saying so");
    await t.mouse("H.field"); await t.mouse('document.getElementById("elsewhere")'); await t.settle();
    await t.is("H.ups().length === 0", "focus and leave it unchanged: upstream sends nothing");
    await t.ev("H.requests.length = 0"); await t.choose("zq Off");
    await NO_PUT(t, "Do not edit it. Close and reopen Settings, then choose again.", "refused-other-text");
    await t.mouse("H.field"); await t.key("End"); await t.type("!"); await t.settle();
    await t.is("H.button().textContent === 'Presets - reopen Settings'", "also while the user edits it");
    await t.key("Backspace"); await t.ev("H.show()"); await t.wait("H.button() && H.button().textContent === 'Presets'");
    await t.is("H.button().title === 'Instruction presets (Claude Desktop Extra)'", "Settings reopened: the button is as before");
    await t.choose("zq Off"); t.ok(await t.wait("H.puts().length === 1"), "and a choice works again");
  },
  "outdated-deaf": async (t) => {
    await t.up({ deaf: true }); await t.choose("zq Two"); await t.wait("H.sets === 1"); await t.settle();
    await t.is("H.notice() === '' && H.waiting()", "the client took the text, the field does not follow yet: nothing is claimed");
    await t.is("H.fire(3000) === 1", "the wait ends after 3 s without a sign");
    t.ok(await t.wait("H.notice().startsWith('Saved. But the field still shows the old text')") && await t.ev("H.button().textContent === 'Presets - reopen Settings'"), "the field decides, not the call");
    await t.ev("H.follow()"); t.ok(await t.wait("H.button().textContent === 'Presets'"), "the field follows later after all: the button takes it back");
  },
  "outdated-late": async (t) => {
    await t.up({ deaf: true }); await t.choose("zq Two"); await t.wait("H.sets === 1"); await t.settle(); await t.ev("H.follow()");
    t.ok(await t.wait("H.notice() === 'Saved. New chats use this text.'"), "a page that draws late: the change in the field ends the wait");
    await t.is("H.fire(3000) === 0 && H.warned('applied-outdated') === 0", "and nothing else is said");
  },
  "outdated-hidden": async (t) => {
    await t.up({ deaf: true }); await t.choose("zq Two"); await t.wait("H.sets === 1"); await t.ev("H.hidden = true; H.fire(3000)"); await t.settle();
    await t.is("H.notice() === ''", "a hidden window: 3 s are no verdict");
    await t.ev("H.hidden = false; document.dispatchEvent(new Event('visibilitychange'))"); await t.settle(); await t.is("H.notice() === ''", "shown again: the wait begins anew");
    await t.ev("H.fire(3000)"); t.ok(await t.wait("H.notice().startsWith('Saved. But the field still shows the old text')"), "and ends honestly");
  },
  "outdated-two": async (t) => {
    await t.up(); await t.ev("H.more = [H.newEntry()]"); await t.choose("zq Two");
    t.ok(await t.wait("H.notice() === 'Saved. New chats use this text.'"), "two profiles in use: the page is asked to load, and the field follows");
    await t.is("H.sets === 0 && H.asks === 1 && H.warned('page-profile') === 1", "neither is written to");
  },
  "outdated-broken": async (t) => {
    await t.up(); await t.ev("H.client.setQueryData = () => { throw new Error('zq') }"); await t.choose("zq Two");
    t.ok(await t.wait("H.notice() === 'Saved. New chats use this text.'") && await t.ev("H.asks === 1 && H.warned('page-profile') === 1"), "a client that throws: the same");
  },
  "account-save": async (t) => {
    await t.up(); await t.open(); await t.wait("H.checked()"); await t.ev("H.sent = window.fetch; window.fetch = async (u, o) => { if (o.method === 'PUT') H.hold(); return H.sent(u, o); }");
    await t.choose("zq Two"); await t.wait("H.puts().length === 1"); await t.ev("H.account('zq of the other'); H.release()");
    t.ok(await t.wait("H.notice() === 'Saved to the account that was open when you chose the preset. Another account is open now.'"), "another account appears during the save: said as it is");
    await t.settle(); await t.is("H.sets === 0 && H.asks === 0 && H.entry.state.data.conversation_preferences === 'zq of the other' && H.field.value === 'zq of the other'", "its entry is neither written nor loaded again");
    await t.is("H.button().textContent === 'Presets'", "and its field is not called old");
  },
  "account-choice": async (t) => {
    await t.ev("H.profile.conversation_preferences = ''"); await t.up(); await t.open(); await t.settle(); await t.ev("H.hold()"); await t.choose("zq Two"); await t.wait("H.gets() === 2");
    await t.ev("H.account(''); H.release()");
    await NO_PUT(t, "Another account is open now. Nothing was changed.", "refused-account");
  },
  "outdated-restart": async (t) => {
    await t.up({ noClient: true }); await t.choose("zq Two"); await t.wait("H.warned('applied-outdated')");
    await t.ev("H.stop(); H.start(); H.requests.length = 0"); await t.wait("H.button()"); await t.choose("zq Off");
    await NO_PUT(t, "Close and reopen Settings, then choose again.", "refused-other-text");
  },
  "cowork-never-set": async (t) => {
    // Three states of the account's Cowork field, and what is sent for each.
    const NONE = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    for (const [v, name, keys] of [["null", "null", ""], ["undefined", "missing", ""], ["''", "an empty text", `,"cowork_instructions_union":true,"cowork_global_instructions_sha256":"${NONE}"`]]) {
      await t.ev(`H.requests.length = 0; H.bridge(() => null); H.profile = { conversation_preferences: 'zq one', cowork_instructions_union: true, cowork_global_instructions: ${v} }`);
      await t.up(); await t.choose("zq Two"); await t.wait("H.puts().length === 1");
      t.ok(await t.ev("H.puts()[0] && H.puts()[0].body") === `{"conversation_preferences":"zq two","base_conversation_preferences":"zq one"${keys}}`, name + ": " + (keys ? "the union flag and the hash of the empty text" : "nothing about Cowork is sent"));
      await t.wait("!H.owed"); await t.ev("H.stop()");
    }
    await t.is("H.warned('cowork-set') === 0", "none of these answers changed Cowork's field");
    await t.ev("H.requests.length = 0; H.profile = { conversation_preferences: 'zq one', cowork_instructions_union: true, cowork_global_instructions: null }; H.answers.PUT = [200, { conversation_preferences: 'zq two', cowork_instructions_union: true, cowork_global_instructions: '' }]");
    await t.up(); await t.choose("zq Two"); t.ok(await t.wait("H.warned('cowork-set') === 1"), "an answer in which never set became a text is logged");
  },
  "apply-lines": async (t) => {
    await t.ev("H.profile.conversation_preferences = 'zq a\\r\\nzq b'");
    await t.up({}, [P("zq A", "zq a\nzq b"), P("zq B", "  zq c\r\nzq d \n")]); await t.choose("zq B");
    t.ok(await t.wait("H.puts().length === 1"), "a carriage return in the account's text is not a draft");
    await t.is("JSON.parse(H.puts()[0].body).conversation_preferences === '  zq c\\r\\nzq d \\n' && JSON.parse(H.puts()[0].body).base_conversation_preferences === 'zq a\\r\\nzq b'", "both texts go out exactly as they are stored");
  },
  // What the server does to the end of a text.
  "trim-end": async (t) => {
    for (const [end, what] of [["  ", "spaces"], ["\n", "a newline"], [" \r\n\n", "blank lines"]]) {
      await t.ev("H.stop(); H.requests.length = 0; H.profile = { conversation_preferences: 'zq one' }"); await t.up({}, [P("zq One", "zq one" + end), P("zq Two", "zq two" + end)]);
      await t.ev("document.querySelector('[data-cdb-chat-notice]')?.remove()"); await t.choose("zq Two");
      t.ok(await t.wait("H.notice() === 'Saved. New chats use this text.'"), what + ": saved, and the field follows with what was stored");
      await t.is(`JSON.parse(H.puts()[0].body).conversation_preferences === ${JSON.stringify("zq two" + end)} && H.profile.conversation_preferences === 'zq two' && H.field.value === 'zq two'`, what + ": sent as it is, stored without");
      await t.open(); t.ok(await t.wait("H.checked() === 'zq Two'"), what + ": the preset has the check mark");
      await t.choose("zq Two"); t.ok(await t.wait("H.notice() === 'Already active.'") && await t.ev("H.puts().length === 1"), what + ": chosen again it is active, no second PUT");
      await t.choose("zq One"); t.ok(await t.wait("H.puts().length === 2") && await t.ev("JSON.parse(H.puts()[1].body).base_conversation_preferences === 'zq two'"), what + ": the next switch asks nothing and sends the stored text as its base");
    }
    await t.is("H.warns.length === 0", "none of it is a warning");
  },
  "trim-echo": async (t) => {
    await t.ev("H.echo = true"); await t.up({}, [P("zq One", "zq one"), P("zq Two", "zq two  ")]); await t.choose("zq Two");
    t.ok(await t.wait("H.notice() === 'Saved. New chats use this text.'") && await t.ev("H.field.value === 'zq two  '"), "(an answer with the text as sent, while the account holds it trimmed)");
    await t.choose("zq One"); t.ok(await t.wait("H.puts().length === 2"), "trailing blanks in the field do not block the next choice");
  },
  // Not known of the real server: does it refuse an old base?
  "base-checked": async (t) => {
    await t.ev("H.checksBase = true"); await t.up({ noClient: true }, [P("zq One", "zq one"), P("zq Two", "zq two ")]); await t.choose("zq Two"); await t.wait("H.warned('applied-outdated')");
    await t.is("H.profile.conversation_preferences === 'zq two'", "our own base is accepted");
    await t.mouse("H.field"); await t.key("End"); await t.type("!"); await t.mouse('document.getElementById("elsewhere")'); await t.wait("H.upStatus");
    await t.is("H.upStatus === 409 && H.profile.conversation_preferences === 'zq two'", "an edit in an outdated field is refused, the preset stays");
    await t.ev("H.checksBase = false; H.field.focus()"); await t.type("?"); await t.mouse('document.getElementById("elsewhere")');
    t.ok(await t.wait("H.profile.conversation_preferences === 'zq one!?'"), "(a server that does not check: it is replaced, which is why the notice warns)");
  },
  "two-fields": async (t) => {
    const second = (inner, css) => `(() => { const d = document.createElement("div"); d.id = "second"; d.style.cssText = ${JSON.stringify(css)}; d.innerHTML = ${JSON.stringify("<form>" + inner + "</form>")}; document.body.insertBefore(d, /none/.test(d.style.display) ? document.body.firstChild : null); })()`;
    const draft = '<textarea id="conversation-preferences">zq second</textarea><button type="submit">Save</button>';
    await t.up(); await t.ev(second(draft, "display:none")); await t.choose("zq Two");
    t.ok(await t.wait("H.puts().length === 1"), "a field on a page behind this one does not count");
    await t.ev("H.requests.length = 0; document.getElementById('second').remove()");
    await t.ev(second(draft, "position:fixed;right:0;bottom:0;z-index:9")); await t.choose("zq Off");
    await NO_PUT(t, "Save or discard your changes first.", "refused-draft");
    await t.ev("document.getElementById('second').remove()");
    await t.ev(second('<textarea id="conversation-preferences" disabled>zq two</textarea>', "position:fixed;right:0;bottom:0;z-index:9")); await t.choose("zq Off");
    await NO_PUT(t, "These instructions cannot be changed here.", "refused-disabled");
  },
  fieldset: async (t) => {
    await t.up(); await t.ev("(() => { const s = document.createElement('fieldset'); s.disabled = true; H.field.before(s); s.append(H.field); })()"); await t.settle(); await t.choose("zq Two");
    await NO_PUT(t, "These instructions cannot be changed here.", "refused-disabled");
  },

  // The question and the presses that led to it. The account's text is saved nowhere.
  ...Object.fromEntries([["double", 2, 150], ["double-slow", 2, 400], ["triple", 3, 150], ["triple-slow", 3, 400], ["double-touch", 2, 150, true]].map(([name, n, gap, touch]) => ["press-" + name, async (t) => {
    if (touch) await t.cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
    await t.up({}, EIGHT);
    for (const p of EIGHT) {
      await t.ev("H.requests.length = 0; H.profile = { conversation_preferences: 'zq hand written' }; H.show()"); await t.wait("H.button()"); await t.open();
      await t.presses(await t.at(`H.item(${JSON.stringify(p.name)})`), n, gap, touch); await t.settle();
      await t.is("H.puts().length === 0 && H.profile.conversation_preferences === 'zq hand written'", p.name + ": no PUT");
      t.ok(await t.wait("H.asked()"), p.name + ": the question is still there to be read");
    }
    await t.is("H.early > 0", "(control: at least one of the presses fell on Replace)");
    if (touch) await t.cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  }])),
  // A control of the page under the menu, and the second click of a double-click.
  "press-through": async (t) => {
    await t.up(); await t.open(); await t.wait("H.checked()");
    const spot = await t.at("H.item('zq Two')");
    await t.ev(`{ const c = H.box = document.createElement("input"); c.type = "checkbox"; c.style.cssText = "position:fixed;margin:0;width:20px;height:20px;z-index:9;left:${spot.x - 10}px;top:${spot.y - 10}px"; document.body.append(c); H.through = 0; H.hold(); }`);
    await t.presses(spot, 3, 400);
    await t.is("!H.box.checked && H.through === 0 && H.waiting() && H.gets() === 2", "while the account is read nothing falls through the menu, and nothing else is chosen");
    await t.after(); await t.is("H.popup()", "it stays as long as the choice takes");
    await t.presses(spot, 1); await t.is("H.gets() === 2 && !H.box.checked", "also after the time of a double-click");
    await t.ev("H.release()"); await t.wait("H.warned('applied')"); await t.settle();
    await t.is("H.popup()", "the choice has ended, the last press was just now: still there");
    await t.presses(spot, 2, 400); await t.is("!H.box.checked && H.through === 0", "a quick press after the end does not fall through");
    await t.ev("H.advance(599)"); await t.is("H.popup()", "(599 ms)"); await t.ev("H.advance(1)"); await t.is("!H.popup()", "gone 600 ms after the last press");
    await t.presses(spot, 1); await t.is("H.box.checked && H.puts().length === 1", "(control: then the page gets the press)");
  },
  "choice-off": async (t) => {
    await t.up();
    for (const [how, what] of [[() => t.key("Escape"), "Escape"], [async () => { await t.after(); await t.presses({ x: 5, y: 5 }, 1); }, "a press outside"], [() => t.mouse("H.button()"), "our button"]]) {
      await t.ev("H.requests.length = 0"); await t.open(); await t.wait("H.checked()"); await t.ev("H.hold()"); await t.mouse("H.item('zq Two')"); await t.wait("H.gets() === 2");
      await how(); await t.is("!H.popup()", what + " closes the waiting menu"); await t.ev("H.release()");
      await t.noPut(what + " before the write calls the choice off"); await t.is("H.notice() === ''", "and says nothing");
    }
  },
  // Events a script makes. The mouse and the keys of every other scenario come through
  // DevTools' Input domain, which the page sees as trusted, like a user's.
  "press-script": async (t) => {
    await t.ev("H.profile.conversation_preferences = 'zq hand written'"); await t.up(); await t.open(); await t.wait("H.text().includes('not saved')");
    await t.ev("H.item('zq Two').click(); H.item('zq Two').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))");
    await t.settle(); await t.is("H.gets() === 1 && !H.asked() && !H.waiting()", "a click of a script on an entry: no choice, no read");
    await t.ev("H.item('zq Two').focus(); for (const type of ['keydown', 'keyup']) H.item('zq Two').dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }))");
    await t.settle(); await t.is("H.gets() === 1 && !H.asked() && !H.waiting()", "nor a key of a script");
    await t.noPut("script on an entry");
    await t.is("H.warned('refused-script') === 1", "logs refused-script");
    await t.mouse("H.item('zq Two')"); await t.calm();
    await t.ev("for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) H.item('Replace').dispatchEvent(new (type.startsWith('p') ? PointerEvent : MouseEvent)(type, { bubbles: true, button: 0, detail: 1 }))");
    await t.ev("H.item('Replace').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); H.item('Replace').click()");
    await t.settle(); await t.is("H.asked() && H.gets() === 2", "the same on Replace: the question stays"); await t.noPut("script on Replace");
    await t.answer("Replace"); t.ok(await t.wait("H.puts().length === 1"), "a press of the user's still works");
  },
  "press-script-half": async (t) => {
    await t.ev("H.profile.conversation_preferences = 'zq hand written'"); await t.up(); await t.choose("zq Two"); await t.wait("H.asked()"); await t.settle();
    // Early, so it counts for nothing; the script then tries to make it count.
    const spot = await t.at("H.item('Replace')");
    await t.cdp("Input.dispatchMouseEvent", { type: "mousePressed", ...spot, button: "left", clickCount: 1 }); await t.ev("H.advance(600)");
    await t.ev("H.item('Replace').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))"); await t.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", ...spot, button: "left", clickCount: 1 });
    await t.noPut("an early press of the user's that a script renews");
  },
  "change-choice": async (t) => {
    const NEW = "H.start([{ name: 'zq One', text: 'zq one' }, { name: 'zq Two', text: 'zq two, edited' }])";
    await t.up(); await t.open(); await t.wait("H.checked()"); await t.ev("H.hold()"); await t.choose("zq Two"); await t.wait("H.gets() === 2");
    await t.ev(NEW); await t.is("!H.popup()", "the list changes during the read: the menu goes"); await t.ev("H.release()");
    await t.noPut("the old text of a preset that was just edited"); await t.is("H.notice() === '' && !H.popup()", "no notice and no question, as when it is closed by hand");
    await t.choose("zq Two"); t.ok(await t.wait("H.puts().length === 1") && await t.ev("JSON.parse(H.puts()[0].body).conversation_preferences === 'zq two, edited'"), "chosen again it is the new text");
  },
  "change-choice-hidden": async (t) => {
    await t.up(); await t.open(); await t.wait("H.checked()"); await t.ev("H.hold()"); await t.choose("zq Two"); await t.wait("H.gets() === 2");
    // A re-render takes the menu away, the choice goes on without one.
    await t.ev("H.field.disabled = true"); await t.wait("!H.popup()"); await t.ev("H.field.disabled = false"); await t.wait("H.button()");
    await t.ev("H.start([{ name: 'zq One', text: 'zq one' }, { name: 'zq Two', text: 'zq two, edited' }]); H.release()");
    await t.noPut("also when the menu had gone before"); await t.is("H.notice() === '' && !H.popup()", "no question about the old text either");
  },
  "change-sent": async (t) => {
    await t.up(); await t.open(); await t.wait("H.checked()"); await t.ev("H.sent = window.fetch; window.fetch = async (u, o) => { if (o.method === 'PUT') H.hold(); return H.sent(u, o); }");
    await t.choose("zq Two"); await t.wait("H.puts().length === 1"); await t.ev("H.start([{ name: 'zq Two', text: 'zq two, edited' }]); H.release()");
    t.ok(await t.wait("H.notice() === 'Saved. New chats use this text.'") && await t.ev("H.puts().length === 1 && H.profile.conversation_preferences === 'zq two' && H.field.value === 'zq two'"), "a write that was sent already is finished and told");
    await t.ev("window.fetch = H.sent"); await t.open(); t.ok(await t.wait("H.text().includes('Current text is not saved as a preset')"), "the menu then says that the old text is no preset any more");
  },
  "change-question": async (t) => {
    await t.ev("H.profile.conversation_preferences = 'zq hand written'"); await t.up(); await t.choose("zq Two"); await t.wait("H.asked()");
    await t.ev("H.start([{ name: 'zq Two', text: 'zq two, edited' }])"); await t.is("!H.popup()", "a question about the old text goes"); await t.noPut("question gone");
  },
  "press-wait": async (t) => {
    await t.ev("H.profile.conversation_preferences = 'zq hand written'"); await t.up(); await t.choose("zq Two"); await t.wait("H.asked()"); await t.settle();
    await t.is("H.waiting()", "both buttons are dimmed and aria-disabled");
    await t.ev("H.advance(599)"); await t.is("H.waiting()", "599 ms: still waiting");
    await t.ev("H.advance(1)"); await t.is("H.calm()", "600 ms: neither dimmed nor aria-disabled");
  },
  // No frame is drawn: a hidden window, or a page that is blocked.
  "press-unpainted": async (t) => {
    await t.ev("H.profile.conversation_preferences = 'zq hand written'"); await t.up(); await t.open(); await t.ev("H.frames = []"); await t.choose("zq Two"); await t.wait("H.asked()");
    await t.ev("H.advance(5000)"); await t.is("H.waiting()", "5 s without a frame: the wait has not begun");
    await t.presses(await t.at("H.item('Replace')"), 1); await t.ev("H.advance(5000)");
    await t.is("H.waiting()", "an early press does not begin it either"); await t.presses(await t.at("H.item('Replace')"), 1); await t.noPut("unpainted");
    await t.ev("H.frames.shift()()"); await t.ev("H.advance(5000)"); await t.is("H.waiting()", "nor does the first frame, which is only being drawn");
    await t.ev("H.frames.shift()()"); await t.ev("H.advance(599)"); await t.is("H.waiting()", "it begins with the second");
    await t.ev("H.advance(1)"); await t.presses(await t.at("H.item('Replace')"), 1); await t.ev("H.frames = null"); t.ok(await t.wait("H.puts().length === 1"), "then Replace works");
  },
  // The same on the real clock: blocked for 700 ms from the insertion on, then a press at once.
  "press-blocked": async (t) => {
    await t.ev("H.profile.conversation_preferences = 'zq hand written'"); await t.up(); await t.open(); await t.wait("H.text().includes('not saved')");
    await t.ev("H.realClock = true; new MutationObserver((_, o) => { if (!H.asked()) return; o.disconnect(); const end = performance.now() + 700; while (performance.now() < end); H.unblocked = true; }).observe(document.body, { childList: true }); 0");
    await t.mouse("H.item('zq Two')"); await t.wait("H.unblocked"); await t.presses(await t.at("H.item('Replace')"), 1);
    await t.noPut("a press right after the first paint");
    t.ok(await t.wait("H.calm()"), "the wait then runs"); await t.presses(await t.at("H.item('Replace')"), 1); t.ok(await t.wait("H.puts().length === 1"), "and Replace works");
  },
  "press-early": async (t) => {
    await t.ev("H.profile.conversation_preferences = 'zq hand written'"); await t.up(); await t.choose("zq Two"); await t.wait("H.asked()");
    await t.presses(await t.at("H.item('Replace')"), 3, 400);
    await t.noPut("three presses 400 ms apart, the last one 800 ms after the question");
    await t.presses(await t.at("H.item('Cancel')"), 1); await t.is("H.asked()", "an early press on Cancel does not take the question away unread");
    await t.presses({ x: 5, y: 5 }, 1); await t.is("H.asked()", "nor does one beside it");
    await t.calm(); await t.ev("H.item('Replace').click()"); await t.noPut("a click without a press");
    await t.answer("Replace"); t.ok(await t.wait("H.puts().length === 1"), "a press after that replaces");
  },
  "press-held": async (t) => {
    for (const k of ["Enter", " "]) {
      const name = k === " " ? "Space" : k;
      await t.ev("H.requests.length = 0; H.profile = { conversation_preferences: 'zq hand written' }"); await t.up();
      await t.ev("H.button().focus()"); await t.key("Enter"); await t.wait("H.popup()");
      await t.key(k, { repeats: 25 }); await t.settle();
      t.ok(await t.wait("H.asked()") && await t.ev("H.gets() === 2"), "held " + name + ": one choice, and the question stays");
      await t.noPut("held " + name);
      await t.calm(); await t.key("ArrowUp"); await t.is("document.activeElement === H.item('Replace')", "(the focus is on Replace)");
      await t.ev("H.item('Replace').focus()");
      await t.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r", autoRepeat: true });
      await t.noPut("a repeat on Replace");
      await t.wait("!H.owed"); await t.ev("H.stop()");
    }
  },
  "press-held-wait": async (t) => {
    await t.ev("H.profile.conversation_preferences = 'zq hand written'"); await t.up();
    await t.ev("H.button().focus()"); await t.key("Enter"); await t.wait("H.text().includes('not saved')"); await t.ev("H.hold()");
    await t.key("Enter", { repeats: 5 });
    await t.is("H.waiting() && H.gets() === 2", "a key held while the account is read does nothing");
    await t.key("Escape"); await t.key("Enter", { repeats: 0 }); await t.wait("H.popup()"); await t.key("Escape");
    await t.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r", autoRepeat: true });
    await t.is("document.activeElement === H.button() && !H.popup()", "nor does it press our button");
    await t.ev("H.release()"); await t.settle(); await t.ev("H.hold()"); await t.key("Enter"); await t.wait("H.popup()"); await t.key("Enter", { repeats: 3 });
    await t.ev("H.release()"); t.ok(await t.wait("H.asked()"), "then the question comes"); await t.noPut("held during the read");
  },
  "press-keys": async (t) => {
    for (const k of ["Enter", " "]) {
      await t.ev("H.requests.length = 0; H.profile = { conversation_preferences: 'zq hand written' }"); await t.up();
      await t.ev("H.button().focus()"); await t.key("Enter"); await t.wait("H.popup()"); await t.key("Enter"); await t.wait("H.asked()");
      await t.settle(); await t.key("ArrowUp"); await t.ev("H.advance(400)"); await t.key(k); await t.noPut("an early " + JSON.stringify(k) + " on Replace");
      await t.ev("H.advance(400)"); await t.is("H.waiting()", "it starts the wait anew: " + JSON.stringify(k));
      await t.calm(); await t.key(k); t.ok(await t.wait("H.puts().length === 1"), JSON.stringify(k) + " on Replace after that replaces");
      await t.wait("!H.owed"); await t.ev("H.stop()");
    }
  },
  union: async (t) => {
    // SHA-256("abc") and SHA-256(""), FIPS 180-2.
    const ABC = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", NONE = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    const body = (next, base, hex) => JSON.stringify({ conversation_preferences: next, base_conversation_preferences: base, cowork_instructions_union: true, cowork_global_instructions_sha256: hex });
    await t.ev("H.bridge(() => null); H.profile = { conversation_preferences: 'zq abc', cowork_instructions_union: true, cowork_global_instructions: 'abc' }");
    await t.up({}, [P("zq A", "zq abc"), P("zq B", "zq b")]);
    await t.choose("zq B");
    t.ok(await t.wait("H.puts().length === 1"), "written");
    t.ok(await t.ev("H.puts()[0].body") === body("zq b", "zq abc", ABC), "the exact body with the union flag and the hash of Cowork's text");
    for (const v of ["''"]) {
      await t.ev(`H.requests.length = 0; H.profile = { conversation_preferences: 'zq b', cowork_instructions_union: true, cowork_global_instructions: ${v} }; H.show()`);
      await t.wait("H.button()"); await t.choose("zq A"); await t.wait("H.puts().length === 1");
      t.ok(await t.ev("H.puts()[0] && H.puts()[0].body") === body("zq abc", "zq b", NONE), "Cowork's text " + v + ": the hash of the empty text");
    }
    await t.ev("H.requests.length = 0; H.profile = { conversation_preferences: 'zq b', cowork_instructions_union: false, cowork_global_instructions: 'abc' }; H.show()");
    await t.wait("H.button()"); await t.choose("zq A"); await t.wait("H.puts().length === 1");
    await t.is("H.puts()[0] && !/cowork/.test(H.puts()[0].body)", "without the flag neither key is sent");
  },
  "union-risk": async (t) => {
    await t.ev("H.profile = { conversation_preferences: 'zq one', cowork_instructions_union: true, cowork_global_instructions: 'zq cowork only' }");
    await t.up(); await t.choose("zq Two");
    t.ok(await t.wait("H.text().includes('Your Cowork global instructions are not in them')"), "a Cowork text that is in neither text asks first");
    await t.noPut("asked about Cowork's text");
    await t.answer("Replace");
    t.ok(await t.wait("H.puts().length === 1"), "Replace writes");
  },
  "union-both": async (t) => {
    await t.ev("H.profile = { conversation_preferences: 'zq hand', cowork_instructions_union: true, cowork_global_instructions: 'zq cowork only' }");
    await t.up(); await t.choose("zq Off");
    t.ok(await t.wait("H.text().includes('This preset clears them. They are not saved as a preset. Your Cowork global instructions are not in them or in this preset and may be lost.')"), "both losses are named, and that the preset clears the text");
    await t.noPut("asked about both");
  },
  "union-contained": async (t) => {
    await t.ev("H.profile = { conversation_preferences: 'zq one', cowork_instructions_union: true, cowork_global_instructions: 'zq cowork\\r\\nonly' }");
    await t.up({}, [P("zq One", "zq one"), P("zq With", "zq x\nzq cowork\nonly")]); await t.choose("zq With");
    t.ok(await t.wait("H.puts().length === 1") && !(await t.ev("H.asked()")), "a Cowork text the new preset contains is no loss");
  },
  "union-moved": async (t) => {
    await t.ev("H.profile = { conversation_preferences: 'zq one', cowork_instructions_union: true, cowork_global_instructions: 'zq cowork only' }");
    await t.up(); await t.choose("zq Two"); await t.wait("H.asked()");
    await t.ev("H.profile = { ...H.profile, cowork_global_instructions: 'zq cowork from elsewhere' }"); await t.answer("Replace"); await t.wait("H.gets() === 3"); await t.settle();
    await t.is("H.asked()", "another Cowork text than the one agreed to asks again");
    await t.noPut("the agreement was for another Cowork text");
  },
  local: async (t) => {
    const NULL = "{ conversation_preferences: 'zq one', cowork_instructions_union: true, cowork_global_instructions: null }";
    await t.ev(`H.profile = ${NULL}; H.local = "zq local only"; H.bridge(() => H.local)`);
    await t.up(); await t.choose("zq Two");
    t.ok(await t.wait("H.text().includes('Your Cowork global instructions are not in them')"), "a Cowork text only this computer has asks first");
    await t.noPut("asked about the local text");
    await t.ev("H.local = 'zq local changed'"); await t.answer("Replace"); await t.wait("H.gets() === 3"); await t.settle();
    await t.is("H.asked()", "another local text than the one agreed to asks again"); await t.noPut("the agreement was for another local text");
    await t.answer("Replace"); t.ok(await t.wait("H.puts().length === 1"), "Replace writes");
    for (const [v, what] of [["null", "no file"], ["' \\n'", "a blank one"], ["'zq one'", "one that is in the current text"], ["'zq two'", "one that is in the preset"]]) {
      await t.ev(`H.requests.length = 0; H.profile = ${NULL}; H.local = ${v}; H.show()`); await t.wait("H.button()"); await t.choose("zq Two");
      t.ok(await t.wait("H.puts().length === 1") && !(await t.ev("H.asked()")), what + ": no question");
    }
    await t.is("H.warned('cowork-local') === 0", "none of these is a warning");
  },
  "local-unknown": async (t) => {
    for (const [bridge, what] of [["delete window['claude.web']", "no bridge"], ["window['claude.web'] = { CoworkMemory: {} }", "no such function"], ["H.bridge(() => { throw new Error('zq path') })", "it throws"],
      ["H.bridge(() => undefined)", "it answers undefined"], ["H.bridge(() => ({ content: 'zq' }))", "it answers an object"], ["H.bridge(() => new Promise(() => {}))", "it does not answer"]]) {
      await t.ev(`H.requests.length = 0; H.profile = { conversation_preferences: "zq one", cowork_instructions_union: true, cowork_global_instructions: null }; ${bridge}`);
      await t.up(); await t.choose("zq Two");
      if (what === "it does not answer") { await t.wait("H.gets() === 2"); await t.settle(); await t.ev("H.fire(5000)"); }
      t.ok(await t.wait("H.text().includes('The Cowork instructions on this computer could not be checked and may be lost.')"), what + ": asks and says that it could not check");
      await t.noPut(what);
      await t.wait("!H.owed"); await t.ev("H.stop()");
    }
    await t.is("H.warned('cowork-local') === 1", "logs cowork-local");
    await t.ev("H.bridge(() => 5)"); await t.up(); await t.choose("zq Two"); await t.answer("Replace");
    t.ok(await t.wait("H.puts().length === 1"), "Replace writes when it is still unknown");
  },
  "local-unasked": async (t) => {
    await t.ev("H.reads = 0; H.bridge(() => { H.reads++; return 'zq local' })"); await t.up(); await t.choose("zq Two");
    t.ok(await t.wait("H.puts().length === 1") && await t.ev("H.reads === 0"), "without the union flag the bridge is not asked");
    await t.ev("H.requests.length = 0; H.profile = { conversation_preferences: 'zq two', cowork_instructions_union: true, cowork_global_instructions: '' }; H.show()"); await t.wait("H.button()"); await t.choose("zq One");
    t.ok(await t.wait("H.puts().length === 1") && await t.ev("H.reads === 0"), "nor when the account holds a value, also an empty one");
  },
  "union-nohash": async (t) => {
    await t.ev("H.profile = { conversation_preferences: 'zq one', cowork_instructions_union: true, cowork_global_instructions: '' }; crypto.subtle.digest = () => Promise.reject(new Error('no'))");
    await t.up(); await t.choose("zq Two");
    await NO_PUT(t, "The change could not be prepared.", "refused-hash");
  },

  draft: async (t) => {
    await t.up(); await t.mouse("H.field"); await t.type("zq draft"); await t.choose("zq Two");
    await NO_PUT(t, "Save or discard your changes first.", "refused-draft");
    await t.is("H.gets() === 1", "a draft is refused before any further read");
    await t.is("H.saves.length === 0 && document.activeElement === H.field", "and the choice did not make upstream save it");
  },
  "draft-hidden": async (t) => {
    await t.up({ noSubmit: true }); await t.mouse("H.field"); await t.type("zq draft"); await t.choose("zq Two");
    await NO_PUT(t, "The field does not show your account's current text.", "refused-other-text");
  },
  "draft-during-read": async (t) => {
    await t.up(); await t.open(); await t.wait("H.checked()"); await t.ev("H.hold()"); await t.choose("zq Two"); await t.wait("H.gets() === 2");
    await t.mouse("H.field"); await t.type("zq draft"); await t.ev("H.release()");
    await NO_PUT(t, "Save or discard your changes first.", "refused-draft");
  },
  "draft-over-equal": async (t) => {
    await t.up(); await t.open(); await t.wait("H.checked()"); await t.ev("H.hold()"); await t.choose("zq One"); await t.wait("H.gets() === 2");
    await t.mouse("H.field"); await t.type("zq draft"); await t.ev("H.release()");
    await NO_PUT(t, "Save or discard your changes first.", "refused-draft");
    await t.is("H.warned('already-active') === 0", "a draft is not called active");
  },
  "draft-during-hash": async (t) => {
    await t.ev("H.profile = { conversation_preferences: 'zq one', cowork_instructions_union: true, cowork_global_instructions: '' }; { const d = crypto.subtle.digest.bind(crypto.subtle); crypto.subtle.digest = (...a) => new Promise((f) => { H.hash = () => f(d(...a)); }); }");
    await t.up(); await t.choose("zq Two"); await t.wait("H.hash");
    await t.mouse("H.field"); await t.type("zq draft"); await t.ev("H.hash()");
    await NO_PUT(t, "Save or discard your changes first.", "refused-draft");
  },
  "stop-during-hash": async (t) => {
    await t.ev("H.profile = { conversation_preferences: 'zq one', cowork_instructions_union: true, cowork_global_instructions: '' }; { const d = crypto.subtle.digest.bind(crypto.subtle); crypto.subtle.digest = (...a) => new Promise((f) => { H.hash = () => f(d(...a)); }); }");
    await t.up(); await t.choose("zq Two"); await t.wait("H.hash");
    await t.ev("H.stop(); H.start(); H.hash()");
    await t.noPut("off and on again during the hash");
    await t.is("H.notice() === ''", "no notice");
  },
  "disabled-late": async (t) => {
    await t.up(); await t.open(); await t.wait("H.checked()"); await t.ev("H.hold()"); await t.choose("zq Two"); await t.wait("H.gets() === 2");
    await t.ev("H.field.disabled = true; H.release()");
    await NO_PUT(t, "These instructions cannot be changed here.", "refused-disabled");
  },
  "field-gone": async (t) => {
    await t.up(); await t.open(); await t.wait("H.checked()"); await t.ev("H.hold()"); await t.choose("zq Two"); await t.wait("H.gets() === 2");
    await t.ev("document.getElementById('form').remove(); H.release()");
    await NO_PUT(t, "The Instructions field is not open.", "refused-no-field");
  },
  equal: async (t) => {
    await t.up(); await t.choose("zq One");
    await NO_PUT(t, "Already active.", "already-active");
  },
  "too-long": async (t) => {
    await t.ev("H.profile.conversation_preferences_cloud_max_chars = 5");
    await t.up({}, [P("zq One", "zq one"), P("zq Fits", " zq\u{1F600}\u{1F600} \n"), P("zq Long", "zq\u{1F600}\u{1F600}\u{1F600}\u{1F600}\u{1F600}")]);
    await t.choose("zq Long");
    await NO_PUT(t, "This preset is too long: 7 characters, 2 over your account's limit of 5.", "refused-too-long");
    await t.choose("zq Fits");
    t.ok(await t.wait("H.puts().length === 1"), "the limit counts code points of the trimmed text");
  },
  "limit-default": async (t) => {
    for (const v of ["undefined", "0", "'9'", "1.5"]) {
      await t.ev(`H.requests.length = 0; H.profile = { conversation_preferences: 'zq one', conversation_preferences_cloud_max_chars: ${v} }`);
      await t.up(); await t.choose("zq Two");
      t.ok(await t.wait("H.puts().length === 1"), "limit " + v + ": the default applies");
    }
    await t.ev("H.requests.length = 0; H.profile = { conversation_preferences: 'zq one' }");
    await t.up({}, [P("zq One", "zq one"), P("zq Big", "x".repeat(32769))]); await t.choose("zq Big");
    await NO_PUT(t, "This preset is too long: 32769 characters, 1 over your account's limit of 32768.", "refused-too-long");
  },
  unsaved: async (t) => {
    await t.ev("H.profile.conversation_preferences = 'zq hand written'");
    await t.up(); await t.choose("zq Two");
    t.ok(await t.wait("H.asked() && H.text().includes('Replace the current instructions? They are not saved as a preset. To keep the text, cancel and add it as a preset in Settings -> Extra -> Community -> Chat.')"), "an unsaved text is not replaced without a question, which says how to keep it");
    await t.noPut("asked");
    await t.answer("Cancel"); await t.is("!H.popup()", "Cancel closes it"); await t.noPut("cancelled");
    await t.choose("zq Two"); await t.wait("H.asked()"); await t.key("Escape"); await t.is("!H.popup()", "Escape closes it"); await t.noPut("escaped");
    await t.choose("zq Two"); await t.wait("H.asked()"); await t.ev("H.requests.length = 0"); await t.answer("Replace");
    t.ok(await t.wait("H.puts().length === 1") && await t.ev("H.requests.map((r) => r.method).join() === 'GET,PUT' && JSON.parse(H.puts()[0].body).base_conversation_preferences === 'zq hand written'"), "Replace reads again and writes");
  },
  "unsaved-moved": async (t) => {
    await t.ev("H.profile.conversation_preferences = 'zq hand written'");
    await t.up(); await t.choose("zq Two"); await t.wait("H.asked()");
    await t.ev("H.profile.conversation_preferences = 'zq from another device'; H.client.invalidateQueries({ queryKey: ['account_profile'] })");
    await t.is("H.asked() && H.field.value === 'zq from another device'", "(the question is open, the field shows a new text)");
    await t.answer("Replace"); await t.wait("H.gets() === 3"); await t.settle();
    await t.is("H.asked()", "another unsaved text than the one agreed to asks again");
    await t.noPut("the agreement was for another text");
  },
  busy: async (t) => {
    await t.up(); await t.open(); await t.wait("H.checked()"); await t.choose("zq Two"); await t.ev("H.hold()"); await t.settle();
    await t.ev("H.release()"); await t.wait("H.warned('applied')"); await t.settle();
    // Escape after the write was sent: the menu goes, the write goes on.
    await t.ev("H.requests.length = 0"); await t.open(); await t.wait("H.checked()"); await t.ev("H.sent = window.fetch; window.fetch = async (u, o) => { if (o.method === 'PUT') H.hold(); return H.sent(u, o); }");
    await t.choose("zq One"); await t.wait("H.puts().length === 1"); await t.key("Escape"); await t.is("!H.popup()", "(the menu was closed while the write was under way)");
    await t.ev("H.answers.GET = null"); await t.open(); await t.mouse("H.item('zq Off')");
    t.ok(await t.wait("H.notice() === 'A preset is being applied. Please wait.'") && await t.ev("H.warned('refused-busy') === 1"), "a second choice is refused");
    await t.ev("window.fetch = H.sent; H.release()"); await t.settle();
    await t.is("H.puts().length === 1 && JSON.parse(H.puts()[0].body).conversation_preferences === 'zq one'", "only the first choice is written");
    await t.is("H.notice().startsWith('Saved.')", "and its outcome is told");
    await t.choose("zq Off"); t.ok(await t.wait("H.puts().length === 2"), "then the menu works again");
  },
  "stop-during-read": async (t) => {
    await t.up(); await t.open(); await t.wait("H.checked()"); await t.ev("H.hold()"); await t.choose("zq Two"); await t.wait("H.gets() === 2");
    await t.ev("H.stop(); H.release()");
    await t.noPut("switched off during the read");
    await t.is("H.notice() === '' && !H.popup()", "no notice, no menu");
  },
  "restart-during-read": async (t) => {
    await t.ev("H.profile.conversation_preferences = 'zq hand written'");
    await t.up(); await t.open(); await t.wait("H.text().includes('not saved')"); await t.ev("H.hold()"); await t.choose("zq Two"); await t.wait("H.gets() === 2");
    await t.ev("H.stop(); H.start(); H.release()");
    await t.noPut("off and on again during the read");
    await t.is("!H.asked() && H.notice() === ''", "no question for the old choice");
  },
  "restart-during-failure": async (t) => {
    await t.up(); await t.open(); await t.wait("H.checked()"); await t.ev("H.answers.GET = [500, 'x']; H.hold()"); await t.choose("zq Two"); await t.wait("H.gets() === 2");
    await t.ev("H.stop(); H.start(); H.release()");
    await t.noPut("off and on again during a read that fails");
    await t.is("H.notice() === ''", "no notice for the old choice");
  },
  "restart-during-bridge": async (t) => {
    await t.ev("H.profile = { conversation_preferences: 'zq one', cowork_instructions_union: true, cowork_global_instructions: null }; H.bridge(() => new Promise((f) => { H.free = f; }))");
    await t.up(); await t.choose("zq Two"); await t.wait("H.free");
    await t.ev("H.stop(); H.start(); H.free('zq local')");
    await t.noPut("off and on again while the bridge answers");
    await t.is("!H.asked()", "no question for the old choice");
  },
  "stop-during-write": async (t) => {
    await t.up(); await t.open(); await t.wait("H.checked()");
    await t.ev("H.answers.PUT = 'silent'; H.show(); 0"); await t.wait("H.button()"); await t.choose("zq Two"); await t.wait("H.puts().length === 1");
    await t.ev("H.stop(); H.start(); H.fire(30000)"); await t.settle();
    await t.is("H.notice() === '' && H.asks === 0 && !H.popup() && H.warned('write-network') === 0", "off and on again during the write: no notice, nothing more happens");
  },
  stop: async (t) => {
    await t.ev("H.idle = H.observers"); await t.up(); await t.open(); await t.is("H.observers === H.idle + 2 && H.popup()", "(running with an open menu)");
    await t.ev("H.old = H.item('zq Two'); H.stop()");
    await t.is("!document.querySelector('[data-cdb-prefs-presets]')", "the button and the menu are gone");
    await t.is("H.observers === H.idle", "every observer is disconnected");
    await t.ev("H.old.click(); H.show()"); await t.settle();
    await t.is("!H.button() && H.notice() === ''", "nothing comes back");
    await t.noPut("a click on a kept entry");
    await t.ev("H.start()"); t.ok(await t.wait("H.button()"), "switching on again works");
  },

  "answer-changed": async (t) => {
    for (const [status, body] of [[409, { error: { type: "conflict_error", details: { error_code: "instructions_changed_since_read" } } }], [400, { type: "error", error: { type: "invalid_request_error", details: { error_code: "instructions_changed_since_read" } } }]]) {
      await t.ev(`H.requests.length = 0; document.querySelector("[data-cdb-chat-notice]")?.remove(); H.answers.PUT = ${JSON.stringify([status, body])}`);
      await t.up(); await t.choose("zq Two");
      t.ok(await t.wait("H.notice().startsWith('Your instructions were changed somewhere else in the meantime.')"), status + ": says that the text changed");
      await t.settle();
      await t.is("H.puts().length === 1 && H.popup() && H.item('zq Two')", status + ": not tried again, the menu is offered");
      await t.wait("!H.owed"); await t.ev("H.stop()");
    }
    await t.is("H.warned('write-changed') === 2", "logs write-changed with each status");
  },
  "again-changed": async (t) => {
    await t.up(); await t.ev("{ const f = window.fetch; window.fetch = async (u, o) => { if (o.method === 'PUT' && !H.once) { H.once = 1; await f(u, o); H.profile = { conversation_preferences: 'zq elsewhere' }; return new Response('{\"error\":{\"details\":{\"error_code\":\"instructions_changed_since_read\"}}}', { status: 409 }); } return f(u, o); }; }");
    await t.choose("zq Two"); await t.wait("H.warned('write-changed')"); await t.settle();
    await t.is("H.field.value === 'zq elsewhere' && H.popup()", "after a conflict the field follows, the menu is open");
    await t.choose("zq Two");
    t.ok(await t.wait("H.asked()"), "choosing again leads to the question about the new text, not to a refusal");
    await t.answer("Replace"); t.ok(await t.wait("H.puts().length === 2"), "and Replace writes");
  },
  "again-no-client": async (t) => {
    await t.ev("H.answers.PUT = [409, { error: { details: { error_code: 'instructions_changed_since_read' } } }]"); await t.up({ noClient: true }); await t.choose("zq Two");
    t.ok(await t.wait("H.notice() === 'Your instructions were changed somewhere else in the meantime. Nothing was replaced. Close and reopen Settings, then choose again.'"), "a conflict the page cannot be asked about sends the user to reopen Settings");
    await t.after(); await t.is("!H.popup() && H.puts().length === 1 && H.button().textContent === 'Presets - reopen Settings'", "no menu that could only refuse, and the button says it");
    await t.ev("H.answers.PUT = null; H.profile.conversation_preferences = 'zq elsewhere'; H.requests.length = 0"); await t.choose("zq Two");
    await NO_PUT(t, "Do not edit it. Close and reopen Settings, then choose again.", "refused-other-text");
    await t.ev("H.show()"); await t.wait("H.button()"); await t.choose("zq Two"); t.ok(await t.wait("H.asked()"), "reopened: the choice gets to the question about the new text");
  },
  "again-elsewhere": async (t) => {
    await t.up(); await t.ev("H.profile.conversation_preferences = 'zq elsewhere'"); await t.choose("zq Two");
    await NO_PUT(t, "The field does not show your account's current text.", "refused-other-text");
    await t.choose("zq Two"); t.ok(await t.wait("H.asked()"), "a text changed on another device: the second choice gets to the question");
  },
  "answer-refused": async (t) => {
    for (const [status, body] of [[403, "x"], [400, { error: { type: "permission_error" } }]]) {
      await t.ev(`H.requests.length = 0; document.querySelector("[data-cdb-chat-notice]")?.remove(); H.answers.PUT = ${JSON.stringify([status, body])}`);
      await t.up(); await t.choose("zq Two");
      t.ok(await t.wait("H.notice().startsWith('claude.ai refused the change.')"), status + ": says that it was refused");
      await t.settle(); await t.is("H.puts().length === 1 && H.asks === 0 && H.warned('write-refused') === 1", status + ": one try");
    }
  },
  "answer-http": async (t) => {
    await t.ev("H.answers.PUT = [418, 'zq']"); await t.up(); await t.choose("zq Two");
    t.ok(await t.wait("H.notice() === 'claude.ai refused the change (HTTP 418). Nothing was saved.'"), "a refusal with another status is named");
    await t.settle(); await t.is("H.puts().length === 1 && H.asks === 0 && H.warned('write-http') === 1", "one try");
  },
  // A 409 that is no conflict: the short form of our body could be refused like this.
  "answer-409": async (t) => {
    await t.ev("H.answers.PUT = [409, { error: { type: 'conflict_error', message: 'zq words', details: { error_code: 'cowork_union_required' } } }]"); await t.up(); await t.choose("zq Two");
    t.ok(await t.wait("H.notice() === 'claude.ai refused the change (HTTP 409). Nothing was saved.'"), "is not called a change somewhere else");
    await t.after(); await t.is("!H.popup() && H.puts().length === 1 && H.asks === 0", "one try, and no menu that invites to the next");
    await t.is("H.warns.includes('[cdb-prefs-presets] write-http: HTTP 409 cowork_union_required')", "the code is logged with the status");
  },
  "answer-code": async (t) => {
    await t.ev("H.answers.PUT = [409, { error: { type: 'Zq is a text, no code' } }]"); await t.up(); await t.choose("zq Two");
    t.ok(await t.wait("H.warns.includes('[cdb-prefs-presets] write-http: HTTP 409')"), "what does not look like a code is not logged");
  },
  "answer-5xx": async (t) => {
    for (const status of [500, 504]) {
      // The server has saved, the gateway fails.
      await t.ev(`H.requests.length = 0; H.asks = 0; H.profile = { conversation_preferences: "zq one" }; document.querySelector("[data-cdb-chat-notice]")?.remove(); H.answers.PUT = [${status}, "<html>"]`);
      await t.up(); await t.choose("zq Two"); await t.wait("H.puts().length === 1");
      t.ok(await t.wait("H.notice() === 'claude.ai did not answer as expected. Close and reopen Settings to see whether the text was saved.'"), status + ": claims neither outcome");
      await t.settle(); await t.is("H.puts().length === 1 && H.asks === 1", status + ": one try, the field is asked to load again");
    }
  },
  "answer-network": async (t) => {
    await t.ev("H.answers.PUT = 'network'"); await t.up(); await t.choose("zq Two");
    t.ok(await t.wait("H.notice().includes('to see whether the text was saved')"), "a lost connection claims neither outcome");
    await t.settle(); await t.is("H.puts().length === 1 && H.asks === 1 && H.warned('write-network') === 1", "one try, the field is asked to load again");
  },
  "answer-silent": async (t) => {
    await t.ev("H.answers.PUT = 'silent'"); await t.up(); await t.choose("zq Two"); await t.wait("H.puts().length === 1");
    await t.ev("H.fire(30000)");
    t.ok(await t.wait("H.notice().startsWith('claude.ai did not answer as expected.')"), "no answer for 30 s ends the wait");
    await t.ev("H.answers.PUT = null"); await t.choose("zq Two");
    t.ok(await t.wait("H.puts().length === 2"), "and the menu works again");
  },
  "answer-shape": async (t) => {
    for (const body of ["<html>", "[]", { ok: true }, { conversation_preferences: "zq something else" }]) {
      await t.ev(`H.requests.length = 0; document.querySelector("[data-cdb-chat-notice]")?.remove(); H.answers.PUT = ${JSON.stringify([200, body])}`);
      await t.up(); await t.choose("zq Two");
      t.ok(await t.wait("H.notice().startsWith('claude.ai did not confirm the new text.')"), "200 with " + JSON.stringify(body).slice(0, 30) + ": not called saved");
    }
    await t.is("H.asks === 4", "the field is asked to load again each time");
    await t.is("H.warned('write-shape') === 1 && H.warned('applied') === 0", "logs write-shape");
  },
  "read-fails": async (t) => {
    await t.up();
    for (const [answer, notice, key] of [["network", "claude.ai could not be reached.", "read-network"], [[401, "{}"], "claude.ai answered with HTTP 401.", "read-http"], [[404, "{}"], "Your account has no saved instructions yet. Save any text in the field once", "read-none"], [[200, "<html>"], "claude.ai sent your instructions in an unknown form.", "read-shape"],
      [[200, {}], "claude.ai sent your instructions in an unknown form.", "read-shape"], [[200, { conversation_preferences: 5 }], "claude.ai sent your instructions in an unknown form.", "read-shape"],
      [[200, { conversation_preferences: "zq one", cowork_instructions_union: true, cowork_global_instructions: 5 }], "claude.ai sent your instructions in an unknown form.", "read-shape"]]) {
      await t.ev(`document.querySelector("[data-cdb-chat-notice]")?.remove(); H.answers.GET = ${JSON.stringify(answer)}`);
      await t.choose("zq Two");
      await NO_PUT(t, notice, key);
    }
  }
};

// ------------------------------------------------------------------------- D
// [guard, original, mutated, scenario, the check that must fail]
const MUTANTS = [
  ["press on the button keeps the focus", 'b.addEventListener("mousedown", function (ev) { ev.preventDefault(); });', "", "focus-mouse", "opening by mouse leaves the focus in the field"],
  ["press in the menu keeps the focus", 'popup.addEventListener("mousedown", function (ev) { ev.preventDefault(); });', "", "focus-mouse", "a press inside the menu leaves the focus in the field"],
  ["focus() only from our own button", "if (first && document.activeElement === button) first.focus", "if (first) first.focus", "focus-mouse", "opening by mouse does not trigger upstream's save"],
  ["Escape stays in the menu", "ev.stopImmediatePropagation();", "", "focus-mouse", "Escape closes the menu and does not reach Settings"],
  ["field present", 'say("refused-no-field"', 'if (0) say("refused-no-field"', "field-gone", "logs refused-no-field"],
  ["field not disabled", 'if (fields.some(function (f) { return f.matches(":disabled"); }))', "if (false)", "disabled-late", "refused-disabled: no PUT"],
  ["locked field draws nothing", "field && !field.disabled ? placeFor(field) : null", "field ? placeFor(field) : null", "locked", "a field the organization locked: nothing drawn, sent or logged"],
  ["no draft (Save button)", "if (fields.some(hasSave))", "if (false)", "draft", "a draft is refused before any further read"],
  ["no draft (text differs)", "    return false;\n  }\n\n  // --- requests", "    return true;\n  }\n\n  // --- requests", "draft-hidden", "refused-other-text: no PUT"],
  ["checks after the read", "if (!field || !fieldMatches(field, profile.text)) return null;", "", "draft-over-equal", "a draft is not called active"],
  ["checks right before the write", "var now = fieldAllows(); // the reads and the hash took a moment\n      if (!now || !fieldMatches(now, profile.text)) return null;", "var now = findField();", "draft-during-hash", "refused-draft: no PUT"],
  ["one at a time", "if (busy) {", "if (false) {", "busy", "a second choice is refused"],
  ["free again after an answer", ".then(function () { busy = false; finish(c); })", ".then(function () { finish(c); })", "busy", "then the menu works again"],
  ["read succeeded", "if (!profile.ok) { say(profile.key, profile.say, profile.what); return null; }", "", "read-fails", "says \"claude.ai could not be reached.\""],
  ["HTTP status of the read", "if (r.status !== 200) return", "if (false) return", "read-fails", "logs read-http"],
  ["shape of the read", 'if (typeof text !== "string" ||', 'if (false ||', "read-fails", "logs read-shape"],
  ["same text is not sent", 'if (same(preset.text, profile.text)) {', "if (false) {", "equal", "already-active: no PUT"],
  ["length limit", "if (over > 0) {", "if (false) {", "too-long", "refused-too-long: no PUT"],
  ["length in code points", "Array.from(s.trim()).length", "s.trim().length", "too-long", "the limit counts code points of the trimmed text"],
  ["unsaved text asks first", "if (lost && agreed", "if (false && agreed", "unsaved", "asked: no PUT"],
  ["the agreement holds for one text", "if (lost && agreed !== stamp(profile, local))", "if (lost && !agreed)", "unsaved-moved", "the agreement was for another text: no PUT"],
  ["Cowork's own text asks first", 'out.push("Your Cowork global', 'void ("Your Cowork global', "union-risk", "asked about Cowork's text: no PUT"],
  ["base of the write", ", base_conversation_preferences: profile.text }", " }", "apply", "the exact body without the union"],
  ["union keys", "if (!profile.union || profile.coworkUnset) return Promise.resolve(body);", "return Promise.resolve(body);", "union", "the exact body with the union flag and the hash of Cowork's text"],
  ["no hash, no write", 'if (!gone(c)) say("refused-hash"', 'send("PUT", { conversation_preferences: preset.text }); if (!gone(c)) say("refused-hash"', "union-nohash", "refused-hash: no PUT"],
  ["off during the read", "if (gone(c)) return null;\n      if (!profile.ok)", "if (!profile.ok)", "restart-during-failure", "no notice for the old choice"],
  ["off while the bridge answers", "if (gone(c)) return null;\n        var lost", "var lost", "restart-during-bridge", "no question for the old choice"],
  ["off during the hash", "if (gone(c)) return null;\n      var now", "var now", "stop-during-hash", "off and on again during the hash: no PUT"],
  ["off during the write", "return off(c) ? null : written(", "return written(", "stop-during-write", "off and on again during the write: no notice, nothing more happens"],
  ["another 409 is no conflict", "r.status >= 400 && r.raw.indexOf(CHANGED) >= 0)", "r.status === 409 || r.raw.indexOf(CHANGED) >= 0)", "answer-409", "is not called a change somewhere else"],
  ["only codes are logged", '/^[a-z][a-z0-9_]{0,59}$/.test(code)', "true", "answer-code", "what does not look like a code is not logged"],
  ["changed, by the code", "r.status >= 400 && r.raw.indexOf(CHANGED) >= 0)", "false)", "answer-changed", "400: says that the text changed"],
  ["refused write", "r.status === 403 ||", "", "answer-refused", "403: says that it was refused"],
  ["other HTTP status", "} else if (r.status >= 400) {", "} else if (false) {", "answer-http", "a refusal with another status is named"],
  ["no answer to the write", "if (!r.status || r.status >= 500)", "if (r.status >= 500)", "answer-network", "a lost connection claims neither outcome"],
  ["5xx says nothing about the save", "if (!r.status || r.status >= 500)", "if (!r.status)", "answer-5xx", "504: claims neither outcome"],
  ["time limit", "stop.abort(); }, TIMEOUT_MS)", "stop.abort(); }, 1e9)", "answer-silent", "no answer for 30 s ends the wait"],
  ["the answer confirms the text", "|| !same(p.conversation_preferences, preset.text)", "", "answer-shape", "200 with {\"conversation_preferences\":\"z: not called saved"],
  ["names as text", "n.textContent = text", "n.innerHTML = text", "list", "markup in a name stays text"],
  ["teardown of the button", "    removeButton();\n  }\n  function look", "  }\n  function look", "stop", "the button and the menu are gone"],
  ["teardown of the observers", "if (outer) outer.disconnect();", "", "stop", "every observer is disconnected"],
  ["a press must begin on Replace", "if (!pressed) return;", "", "press-early", "three presses 400 ms apart, the last one 800 ms after the question: no PUT"],
  ["the question waits", "CALM_MS = 600", "CALM_MS = 0", "press-early", "three presses 400 ms apart, the last one 800 ms after the question: no PUT"],
  ["an early press starts the wait anew", "if (!calm || (held && popup.contains(ev.target))) unrest();", "", "press-early", "three presses 400 ms apart, the last one 800 ms after the question: no PUT"],
  ["only a calm press counts", 'b.addEventListener("pointerdown", function (ev) { pressed = calm && ev.isTrusted; });', 'b.addEventListener("pointerdown", function () { pressed = true; });', "press-early", "three presses 400 ms apart, the last one 800 ms after the question: no PUT"],
  ["an early press beside it", "    if (!calm) return;\n", "", "press-early", "nor does one beside it"],
  ["the wait is 600 ms", "CALM_MS = 600", "CALM_MS = 450", "press-wait", "599 ms: still waiting"],
  ["the dimming ends", "if (held) release(held); else dim(false);", "if (held) release(held);", "press-wait", "600 ms: neither dimmed nor aria-disabled"],
  ["aria-disabled while waiting", 'if (on) b.setAttribute("aria-disabled", "true");', "if (on) void 0;", "press-wait", "both buttons are dimmed and aria-disabled"],
  ["the wait begins on the screen", "openPopup([ask, row], no)) awaitPaint();", "openPopup([ask, row], no)) { dim(true); unrest(); }", "press-blocked", "a press right after the first paint: no PUT"],
  ["no early press begins it", "if (painted) calmTimer", "calmTimer", "press-unpainted", "5 s without a frame: the wait has not begun"],
  ["an early key starts it anew", "if (!ev.repeat) unrest();", "", "press-keys", "it starts the wait anew: \"Enter\""],
  ["the menu stays until the end", "if (popup) { held = c; dim(true); unrest(); }", "closePopup();", "press-through", "while the account is read nothing falls through the menu, and nothing else is chosen"],
  ["and for the time of a double-click", "if (!c.done || !calm) return;", "if (!c.done) return;", "press-through", "the choice has ended, the last press was just now: still there"],
  ["a late press keeps the menu too", "!calm || (held && popup.contains(ev.target))", "!calm", "press-through", "the choice has ended, the last press was just now: still there"],
  ["a waiting menu has no effect", "if (!held) run();", "run();", "press-through", "also after the time of a double-click"],
  ["closing it calls the choice off", "if (held) held.cancelled = true;", "", "choice-off", "Escape before the write calls the choice off: no PUT"],
  ["a held key is one press", "(ev.repeat || !calm)", "(!calm)", "press-held", "held Enter: one choice, and the question stays"],
  ["a held key on our button", "if (ev.repeat && isPressKey(ev)) ev.preventDefault();", "", "press-held-wait", "nor does it press our button"],
  ["an early key", "(ev.repeat || !calm)", "(ev.repeat)", "press-keys", "an early \"Enter\" on Replace: no PUT", ['b.addEventListener("keydown", function (ev) { pressed = calm && ev.isTrusted; });', 'b.addEventListener("keydown", function () { pressed = true; });']],
  ["local Cowork text is read", "profile.coworkUnset ? readLocalCowork() :", "false ? readLocalCowork() :", "local", "asked about the local text: no PUT"],
  ["unknown local text asks", "if (cowork === null) out.push(", "if (cowork === null) void (", "local-unknown", "it throws: no PUT"],
  ["another answer is unknown", 'else end(null, "answered with " + typeof v);', 'else end("");', "local-unknown", "it answers an object: no PUT"],
  ["bridge time limit", "end(null, \"no answer\"); }, BRIDGE_MS);", "}, 1e9);", "local-unknown", "it does not answer: asks and says that it could not check"],
  ["agreement holds the local text", "local === undefined ? 0 : local]", "0]", "local", "the agreement was for another local text: no PUT"],
  ["agreement holds the Cowork text", "[profile.text, profile.cowork, local", "[profile.text, local", "union-moved", "the agreement was for another Cowork text: no PUT"],
  ["Cowork text in the new preset", " && lines(next).indexOf(cowork) < 0", "", "union-contained", "a Cowork text the new preset contains is no loss"],
  ["conflict loads the field again", "var again = reloadOrMark(); // the field shows the old text, and choose() would refuse that", "var again = true;", "again-changed", "choosing again leads to the question about the new text, not to a refusal"],
  ["refusal loads the field again", "var asked = reload(); // so that the next choice can work", "var asked = true;", "again-elsewhere", "a text changed on another device: the second choice gets to the question"],
  ["hidden fields do not count", "querySelectorAll(FIELD), kit.shown)", "querySelectorAll(FIELD), function () { return true; })", "two-fields", "a field on a page behind this one does not count"],
  ["every shown field counts", "if (fields.some(hasSave))", "if (hasSave(fields[0]))", "two-fields", "refused-draft: no PUT"],
  ["a disabled fieldset", 'return f.matches(":disabled");', "return f.disabled;", "fieldset", "refused-disabled: no PUT"],
  ["the text goes out unchanged", "{ conversation_preferences: text,", "{ conversation_preferences: text.trim(),", "apply-lines", "both texts go out exactly as they are stored"],
  ["CR in the account's text", "lines(text).trimEnd(); }", "text.trimEnd(); }", "apply-lines", "a carriage return in the account's text is not a draft"],
  ["past the cache", ', cache: "no-store"', "", "apply", "requests go to the profile only, past the cache"],
  ["late answer of a closed menu", "if (!popup || mine !== opened) return;", "", "list-late", "an answer for a closed menu is dropped"],
  ["emptied field is a draft", "if (fields.some(hasSave))", "if (fields.some(function (f) { return f.value.trim() && hasSave(f); }))", "focus-emptied", "logs refused-draft"],
  ["the page's copy is renewed", "renew(p, c.account) || (!otherAccount(c.account) && reload())", "false", "renew", "a client found through the context is used as well"],
  ["a read under way is stopped", 'if (entry.state.fetchStatus !== "idle") client.cancelQueries({ queryKey: PROFILE_KEY });', "", "renew", "a read that is under way is stopped first"],
  ["the rest of the copy stays", "Object.assign({}, old)", "{}", "renew", "the text and Cowork's two fields come from the answer, everything else stays"],
  ["one profile only", "if (hits.length === 1) return", "if (hits.length) return", "outdated-two", "neither is written to"],
  ["the field itself is looked at", 'else if (last) end("no");', 'else end("yes");', "outdated-deaf", "the client took the text, the field does not follow yet: nothing is claimed"],
  ["a mutation ends the wait", "new MutationObserver(function () { look(false); })", "new MutationObserver(function () {})", "outdated-late", "a page that draws late: the change in the field ends the wait"],
  ["the wait has an end", "if (expected) wait();", "", "outdated-deaf", "the wait ends after 3 s without a sign"],
  ["no verdict in a hidden window", 'if (document.visibilityState !== "hidden") look(true);', "look(true);", "outdated-hidden", "a hidden window: 3 s are no verdict"],
  ["shown again it goes on", 'document.addEventListener("visibilitychange", wait);', "", "outdated-hidden", "and ends honestly"],
  ["the page is asked when it cannot be written", "renew(p, c.account) || (!otherAccount(c.account) && reload())", "renew(p, c.account)", "outdated-two", "two profiles in use: the page is asked to load, and the field follows"],
  ["only the account's own entry", "|| JSON.stringify(entry.queryKey) !== account) return false;", ") return false;", "account-save", "its entry is neither written nor loaded again"],
  ["the other account is left alone", "(!otherAccount(c.account) && reload())", "reload()", "account-save", "its entry is neither written nor loaded again"],
  ["another account is told", 'else if (otherAccount(c.account)) end("elsewhere");', "", "account-save", "another account appears during the save: said as it is"],
  ["no write for another account", "      if (otherAccount(c.account)) {", "      if (false) {", "account-choice", "refused-account: no PUT"],
  ["a draft typed meanwhile", 'else if (hasSave(field)) end("draft");', "", "renew-draft", "typed while the preset was saved: the notice names the danger"],
  ["the button names the old field", 'var text = old ? "Presets - reopen Settings" : "Presets";', 'var text = "Presets";', "outdated", "the button goes on saying so"],
  ["also while it is edited", "(lines(outdated.el.value) === outdated.was || hasSave(outdated.el))", "lines(outdated.el.value) === outdated.was", "outdated", "also while the user edits it"],
  ["an outdated field refuses", "    if (shows(field, text)) return true;\n", "    if (shows(field, text) || outdated) return true;\n", "outdated", "refused-other-text: no PUT"],
  ["no client: no second menu", "if (again) c.then = openMenu;", "c.then = openMenu;", "again-no-client", "no menu that could only refuse, and the button says it"],
  ["Cowork never set: nothing is said", "if (!profile.union || profile.coworkUnset) return", "if (!profile.union) return", "cowork-never-set", "null: nothing about Cowork is sent"],
  ["Cowork empty is not never set", "p.cowork_global_instructions === null || p.cowork_global_instructions === undefined)", "!p.cowork_global_instructions)", "cowork-never-set", "an empty text: the union flag and the hash of the empty text"],
  ["never set became a text", "if (profile.coworkUnset && typeof", "if (false && typeof", "cowork-never-set", "an answer in which never set became a text is logged"],
  ["a normal event is no warning", "if (NORMAL[key] !== 1) {", "if (true) {", "equal", "each line is in its channel; normal but a warning: already-active"],
  ["a moved anchor is one", "if (NORMAL[key] !== 1) {", "if (false) {", "place-title", "each line is in its channel; not a warning: row-text"],
  ["only a page on the screen can lack it", "onPage() && panelShown()", "onPage()", "place-extra", "an Extra page over the settings page: no button, no check, no warning"],
  ["trailing blanks in the field", "lines(field.value).trimEnd() === lines(text).trimEnd()", "lines(field.value) === lines(text)", "trim-echo", "trailing blanks in the field do not block the next choice"],
  ["trailing blanks of a preset", "lines(a).trim() === lines(b).trim()", "lines(a) === lines(b)", "trim-end", "spaces: saved, and the field follows with what was stored"],
  ["an entry takes the user's press only", 'if (!ev.isTrusted) { log("refused-script", "a press that no user made"); return; }', "", "press-script", "a click of a script on an entry: no choice, no read", ["pressed = calm && ev.isTrusted; });\n    b.addEventListener(\"keydown\"", "pressed = calm; });\n    b.addEventListener(\"keydown\""]],
  ["so does the start of an answer", 'function (ev) { pressed = calm && ev.isTrusted; });\n    b.addEventListener("keydown"', 'function (ev) { pressed = calm; });\n    b.addEventListener("keydown"', "press-script-half", "an early press of the user's that a script renews: no PUT"],
  ["a changed list calls the choice off", "if (current) current.cancelled = true;", "", "change-choice", "no notice and no question, as when it is closed by hand"],
  ["also without a menu", "if (current) current.cancelled = true;", "if (held) held.cancelled = true;", "change-choice-hidden", "no question about the old text either"],
  ["a sent write is still told", "return off(c) ? null : written(", "return gone(c) ? null : written(", "change-sent", "a write that was sent already is finished and told"],
  ["the list is read when the menu opens", "    if (mine !== opening) return; // pressed", "    if (false) return; // pressed", "list-twice", "a second press while the list is read takes the first one back"],
  ["an unreadable list is said", 'else say("presets-unread"', 'else void ("presets-unread"', "list-unreadable", "it refuses: said, and no menu"],
  ["and one that never comes", 'end({ why: "no answer" }); }, BRIDGE_MS);', "}, 1e9);", "list-unreadable", "no answer: said, and no menu"],
  ["missing field is reported", 'if (key === "field") log(', 'if (key === "field") void (', "place-missing", "then one warning"]
];

const chromium = findChromium();
console.log("\nC. Page script in headless Chromium");
ok(!/[^\x00-\x7f]/.test(readFileSync(PAGE, "utf8")), "the page script is ASCII");
{
  const src = readFileSync(PAGE, "utf8"), sorted = (a) => [...new Set(a)].sort().join();
  const used = [...src.matchAll(/(?:\b(?:say|log)\(|\bkey: |\? |: )"([a-z]+(?:-[a-z0-9]+)*)"(?=, |\)| :)/g)].map((m) => m[1]).filter((k) => WARNINGS.includes(k) || NORMAL_KEYS.includes(k) || src.includes('say("' + k + '"') || src.includes('log("' + k + '"') || src.includes('key: "' + k + '"'));
  const normal = Object.keys(vm.runInNewContext("(" + /var NORMAL = (\{[^}]*\});/.exec(src)[1] + ")"));
  ok(sorted(normal) === sorted(NORMAL_KEYS), "the normal keys of the page script are the pinned ones");
  ok(sorted(used) === sorted([...WARNINGS, ...NORMAL_KEYS]), "every key it sends is pinned to one channel" + (sorted(used) === sorted([...WARNINGS, ...NORMAL_KEYS]) ? "" : ": " + sorted(used)));
  ok((src.match(/\bwarn\(/g) || []).length === 1, "nothing goes around the function that picks the channel");
}
if (!chromium || typeof WebSocket !== "function") {
  console.log("  SKIP " + (chromium ? "this Node has no WebSocket" : "no chromium/chrome on this machine"));
  skipped.push("chromium");
} else {
  const src = readFileSync(PAGE, "utf8");
  const links = await connect(chromium);
  (await playAll(links, Object.keys(SCENARIOS).map((scenario) => ({ scenario, src, patience: 15000 })))).flat().forEach(([c, n]) => ok(c, n));

  console.log("\nD. Mutants");
  const jobs = MUTANTS.map(([, from, to, scenario, , more]) => ({ scenario, patience: 2500, src: [[from, to], ...(more ? [more] : [])].reduce((text, [a, b]) => (count(src, a) === 1 ? text.replace(a, () => b) : src), src) }));
  (await playAll(links, jobs)).forEach((results, i) => {
    const [guard, from, , scenario, check] = MUTANTS[i];
    const want = scenario + ": " + check, failed = results.filter(([c]) => !c).map(([, n]) => n);
    const why = count(src, from) !== 1 ? "the original text is there " + count(src, from) + " times" : "failed instead: " + (failed.join("; ") || "nothing");
    ok(failed.includes(want), guard.padEnd(38) + " -> " + want + (failed.includes(want) ? "" : "   (" + why + ")"));
  });
}

console.log(`\n${pass} passed, ${fail} failed${skipped.length ? ", skipped: " + skipped.join(", ") : ""}`);
process.exit(fail ? 1 : skipped.length ? SKIP_EXIT : 0);
