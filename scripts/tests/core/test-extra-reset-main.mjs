#!/usr/bin/env node
/*
 * test-extra-reset-main.mjs - main-process tests for the reset of the Extra
 * settings pages (js/extra_settings_main.js). Real files in a temp dir;
 * electron is shimmed.
 *   [1] .jsonc member removal: the member and one comma go, nothing else
 *   [2] the registry: every stored key of ours has an entry, scopes per page
 *   [3] preview  [4] the question in the main process  [5] apply per page
 *   [6] defaults, locks, kept items  [7] backups  [8] nothing half done
 *   [9] setters missing, failing, waiting  [10] the real shortcuts, Jira and
 *   models modules  [11] win32  [12] the page's call through the real bridge
 *
 * Usage: node scripts/tests/core/test-extra-reset-main.mjs
 * CDB_RESET_MAIN=<file> runs it against another copy of extra_settings_main.js.
 */
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, readdirSync, existsSync, statSync, chmodSync, symlinkSync, lstatSync } from "node:fs";
import vm from "node:vm";
import { checkStripper, stripperIn } from "../lib/settings-writer.mjs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const MAIN = process.env.CDB_RESET_MAIN || join(ROOT, "js", "extra_settings_main.js");
const require2 = createRequire(import.meta.url);
let pass = 0;
let fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log("  PASS " + label); return; }
  fail++;
  console.error("  FAIL " + label + (extra !== undefined ? "  -> " + extra : ""));
}
function section(t) { console.log("\n" + t); }
const show = (v) => JSON.stringify(v);

const base = mkdtempSync(join(tmpdir(), "cdb-reset-"));
process.on("exit", () => rmSync(base, { recursive: true, force: true }));
const userData = join(base, "Claude");
mkdirSync(userData, { recursive: true });
globalThis.__cdbDiag = () => {};

const Module = require2("module");
const realPlatform = Object.getOwnPropertyDescriptor(process, "platform");
const setPlatform = (v) => Object.defineProperty(process, "platform", v ? { ...realPlatform, value: v } : realPlatform);
let loads = 0;
const LOADED = ["__cdbExReset", "__cdbThemes", "__cdbCustomModels", "__cdbCustomShortcuts", "__cdbCustomShortcutsMain", "__cdbJiraPrefSet",
  "__cdbJiraTrackerMain", "__cdbTrayRefresh", "__cdbOpenThemePicker", "__cdbWinCtlPref", "__cdbWinTransActive", "__cdbAllowNonAnthropicModels",
  "__cdbCuWlroots", "__cdbQuickWrite", "__cdbCuConsent", "__cdbPageFeature", "__cdbPageFeatureQ"];
// The main half, freshly started. before: sources in front of it, after: behind it.
function load({ platform, after = [], electron = {} } = {}) {
  LOADED.forEach((k) => delete globalThis[k]);
  const handlers = {}, win = { isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, webContents: {}, contentView: { children: [] } };
  const state = { answer: 1, asked: [], win };
  const e = {
    app: { getPath: () => userData, on: () => {}, once: () => {}, whenReady: () => Promise.resolve(), relaunch: () => {}, exit: () => {} },
    ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; }, removeHandler: () => {} },
    shell: { openPath: (p) => { state.opened = p; return Promise.resolve(""); }, showItemInFolder: (p) => { state.shown = p; } }, nativeImage: {},
    BrowserWindow: { fromWebContents: () => state.win, getAllWindows: () => (state.win ? [state.win] : []) },
    dialog: { showMessageBox: (...a) => {
      state.asked.push(a[a.length - 1]);
      return typeof state.answer === "function" ? state.answer() : Promise.resolve({ response: state.answer });
    } },
    ...electron
  };
  const orig = Module._load;
  const src = [readFileSync(join(ROOT, "js", "sender_guard.js"), "utf8"), readFileSync(MAIN, "utf8"), ...after];
  if (platform) setPlatform(platform);
  Module._load = function (req, ...rest) { return req === "electron" ? e : orig.call(this, req, ...rest); };
  try {
    for (const text of src) {
      const mod = join(base, "extra" + (++loads) + ".cjs");
      writeFileSync(mod, text);
      require2(mod);
    }
  } finally { Module._load = orig; }
  const sender = { isDestroyed: () => false, getURL: () => "https://claude.ai/settings" };
  state.ev = { sender, senderFrame: { parent: null } };
  const call = async (ch, ...args) => (handlers[ch] ? await handlers[ch](state.ev, ...args) : { ok: false, error: "no handler for " + ch, missing: true });
  return { handlers, electron: e, api: globalThis.__cdbExReset || {}, state, call,
    preview: (k) => call("cdb-extra:reset-preview", k), apply: (k, t, ...x) => call("cdb-extra:reset", k, t, ...x) };
}
const app = load();
const missing = () => ({ ok: false, error: "not in this build", missing: true });
const remove = app.api.remove || missing;
const strip = (s) => { // an independent reader: comments out, then trailing commas
  const t = s.replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, q) => q || " ");
  return JSON.parse(t.replace(/("(?:[^"\\]|\\.)*")|,(\s*[}\]])/g, (m, q, c) => q || c));
};

section("[1] .jsonc member removal");
{
  // [name, text, path, expected text]
  const cases = [
    ["first member", '{"a": 1, "b": 2}', ["a"], '{ "b": 2}'],
    ["middle member", '{"b":2,"a":1,"c":3}', ["a"], '{"b":2,"c":3}'],
    ["last member takes the comma before it", '{"b": 2, "a": 1}', ["a"], '{"b": 2 }'],
    ["last member with a trailing comma", '{"b": 2, "a": 1,}', ["a"], '{"b": 2, }'],
    ["only member", '{"a": 1}', ["a"], '{}'],
    ["only member with a trailing comma", '{\n  "a": 1,\n}\n', ["a"], '{\n  \n}\n'],
    ["comment before the member stays", '{\n  // why a\n  "a": 1,\n  "b": 2\n}', ["a"], '{\n  // why a\n  \n  "b": 2\n}'],
    ["comment behind the member stays", '{\n  "a": 1, // off, at work\n  "b": 2\n}', ["a"], '{\n   // off, at work\n  "b": 2\n}'],
    ["comment between value and comma stays", '{"a": 1 /* one, two */, "b": 2}', ["a"], '{ /* one, two */ "b": 2}'],
    ["comment between the comma and the last member stays", '{"b": 2, // keep }\n "a": 1}', ["a"], '{"b": 2 // keep }\n }'],
    ["comment inside the member goes with it", '{"b": 2, "a": /* x, */ {"n": 1 /* } */}, "c": 3}', ["a"], '{"b": 2,  "c": 3}'],
    ["block comments around", '/* top { */{/* 1 */"a":1/* 2 */,/* 3 */"b":2}/* end } */', ["a"], '/* top { */{/* 1 *//* 2 *//* 3 */"b":2}/* end } */'],
    ["the key text in a string value is not the key", '{"x": "\\"a\\": 1, ", "y": "a", "a": 1}', ["a"], '{"x": "\\"a\\": 1, ", "y": "a" }'],
    ["the key in a comment is not the key", '{\n  // "a": 1,\n  "b": 2, /* "a": 3 */ "a": 4\n}', ["a"], '{\n  // "a": 1,\n  "b": 2 /* "a": 3 */ \n}'],
    ["the same key deeper is not the key", '{"n": {"a": 1}, "a": 2, "l": [{"a": 3}]}', ["a"], '{"n": {"a": 1},  "l": [{"a": 3}]}'],
    ["braces, commas and slashes in strings", '{"u": "https://x/{,}//", "a": "},{ /* \\\\", "z": "]"}', ["a"], '{"u": "https://x/{,}//",  "z": "]"}'],
    ["CRLF and tabs", '{\r\n\t"b": 1,\r\n\t"a": true,\t// t\r\n\t"c": 2\r\n}\r\n', ["a"], '{\r\n\t"b": 1,\r\n\t\t// t\r\n\t"c": 2\r\n}\r\n'],
    ["a member over several lines", '{\n  "a": {\n    "k": [1, 2],\n    // in\n    "m": "}"\n  },\n  "b": 2\n}', ["a"], '{\n  \n  "b": 2\n}'],
    ["array value", '{"a": [1, [2, "]"], {"x": [3]}], "b": 2}', ["a"], '{ "b": 2}'],
    ["a key written twice goes twice", '{"a": 1, "b": 2, "a": 3}', ["a"], '{ "b": 2 }'],
    ["an escaped key is the same key", '{"\\u0061": 1, "b": 2}', ["a"], '{ "b": 2}'],
    ["nested member", '{"customModels": {"enabled": true, "providers": []}, "b": 2}', ["customModels", "enabled"], '{"customModels": { "providers": []}, "b": 2}'],
    ["nested only member leaves the empty object", '{\n  "growthbookOverrides": {\n    // "1": true, // note\n    "3676943315": true // mine\n  }\n}', ["growthbookOverrides", "3676943315"], '{\n  "growthbookOverrides": {\n    // "1": true, // note\n     // mine\n  }\n}'],
    ["nested in a key written twice", '{"o": {"a": 1}, "o": {"a": 2, "b": 3}}', ["o", "a"], '{"o": {}, "o": { "b": 3}}'],
    ["not there: nothing changes", '{"b": 2, // a\n}', ["a"], '{"b": 2, // a\n}'],
    ["a parent that is no object: nothing changes", '{"customModels": [1]}', ["customModels", "enabled"], '{"customModels": [1]}'],
    ["umlauts and emoji", '{"ü": "é😀", "a": 1, "c": "ß"}', ["a"], '{"ü": "é😀",  "c": "ß"}']
  ];
  for (const [name, text, path, want] of cases) {
    const r = remove(text, path);
    ok(r.ok === true && r.text === want, name, show(r));
  }
  for (const [name, text] of [["a syntax error", '{"a": 1 "b": 2}'], ["no object", "[1]"], ["an empty file", ""], ["an unclosed object", '{"a": 1'],
    ["a comment inside a literal", '{"a": tru/**/e, "b": 1}']]) {
    const r = remove(text, ["a"]);
    ok(r.ok === false && !r.missing && r.text === undefined && /^(a could not be removed( without changing something else)?|it does not hold a JSON object)$/.test(r.error), "refused, no text, a fixed sentence: " + name, show(r));
  }

  // Random files: comments and odd spacing in every gap a comment may stand in.
  let seed = 410;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const gap = () => ["", "", " ", "\n  ", "\r\n\t", ' /* "a": 1, } */ ', ' // "a": {,\n', "/**/"][rnd(8)];
  const scalar = () => ["1", "true", "null", '"a"', '"\\"a\\": 1"', '"//x"', '"/* }"', "-2.5e3", '"\\\\"', '"x, }"'][rnd(10)];
  const KEYS = ["a", "b", "c", "a b", "\\u0061", "d"];
  const value = (d) => {
    const k = d > 2 ? 0 : rnd(4);
    if (k < 2) return scalar();
    const n = rnd(4), parts = [];
    for (let i = 0; i < n; i++) parts.push(gap() + (k === 2 ? '"' + KEYS[rnd(6)] + '"' + gap() + ":" + gap() : "") + value(d + 1) + gap());
    return (k === 2 ? "{" : "[") + parts.join(",") + (n && rnd(3) === 0 ? "," : "") + gap() + (k === 2 ? "}" : "]");
  };
  const subsequence = (small, big) => { let i = 0; for (const c of big) if (c === small[i]) i++; return i === small.length; };
  const lax = (t) => {
    try {
      return JSON.parse(t.replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, q) => q || "").replace(/("(?:[^"\\]|\\.)*")|,(\s*[}\]])/g, (m, q, close) => q || close));
    } catch (e) { return null; }
  };
  let ran = 0, bad = "", cut = 0, laxRan = 0;
  for (let i = 0; i < 6000 && !bad; i++) {
    let text = value(0);
    if (text[0] !== "{") text = '{"b":' + text + ',"a":' + value(1) + "}";
    text = gap() + text + gap();
    const path = rnd(3) ? ["a"] : ["b", "a"];
    const want = strip(text);
    const at = path.length === 1 ? want : want.b;
    if (at && typeof at === "object" && !Array.isArray(at)) delete at.a;
    const r = remove(text, path);
    ran++;
    if (r.removed) cut++;
    if (!r.ok || show(strip(r.text)) !== show(want) || !subsequence(r.text, text)) bad = show({ text, path, r });
    // The second form of reader our modules use, two regular expressions, agrees.
    const was = lax(text), now = lax(r.text || "");
    if (was) {
      const o = path.length === 1 ? was : was.b;
      if (o && typeof o === "object" && !Array.isArray(o)) delete o.a;
      if (show(was) !== show(now)) bad = "lax reader: " + show({ text, path, r });
      laxRan++;
    }
  }
  ok(ran === 6000 && !bad && cut > 1000 && laxRan > 5000, "6000 random files: the old object minus the member, nothing added (" + cut + " cuts)", bad);

  // Files as bytes: keys, values and comments outside ASCII, plain and escaped,
  // and bytes that are no UTF-8. `want` is built next to the text, piece by piece.
  const L = (t) => Buffer.from(t, "utf8").toString("latin1"), BAD = "\xe9\xff";
  const names = [["\u00fc", L('"\u00fc"')], ["\u00fc", '"\\u00fc"'], ["\u65e5\u672c", L('"\u65e5\u672c"')], ["\ud83d\ude00", L('"\ud83d\ude00"')], ["\ud83d\ude00", '"\\ud83d\\ude00"'], ["\u00c3\u00bc", L('"\u00c3\u00bc"')], ["a", '"a"']];
  const gaps = ["", " ", "\r\n\t", L(" // \u00fc \u201e{,\u201c \ud83d\ude00\n"), L('/* "\u00fc": 1, } */'), "/*" + BAD + "*/", "//" + BAD + "\n"];
  const vals = ["1", L('"\u00fc, \ud83d\ude00 }"'), L('{"\u00fc": [1, "\u65e5"]}'), '"' + BAD + '"'];
  bad = ""; cut = 0;
  for (let i = 0; i < 4000 && !bad; i++) {
    const [key] = names[rnd(7)], nested = rnd(2), n = 1 + rnd(4), list = [];
    const g = () => gaps[rnd(7)];
    for (let k = 0; k < n; k++) { const m = names[rnd(7)]; list.push({ hit: m[0] === key, pre: g(), body: m[1] + g() + ":" + g() + vals[rnd(4)], post: g() }); }
    const tail = rnd(3) === 0, open = nested ? '{"growthbookOverrides":' + g() + "{" : g() + "{", close = nested ? g() + "}," + L('"\u00fc"') + ":1}" : g() + "}";
    const whole = open + list.map((m) => m.pre + m.body + m.post).join(",") + (tail ? "," : "") + close;
    const r = remove(whole, nested ? ["growthbookOverrides", key] : [key], true);
    if (list.some((m) => m.hit)) cut++;
    // Everything but the hit members and commas between members is still there, in order.
    const kept = open + list.map((m) => m.pre + (m.hit ? "" : m.body) + m.post).join("") + close;
    const text8 = Buffer.from(r.text || "", "latin1").toString("utf8");
    let left = null;
    try { left = strip(text8); if (nested) left = left.growthbookOverrides; } catch (e) {}
    if (!r.ok || !left || Object.hasOwn(left, key) || !subsequence(kept, r.text) || !subsequence(r.text, whole) ||
      whole.length - r.text.length !== list.reduce((x, m) => x + (m.hit ? m.body.length + 1 : 0), 0) - (list.every((m) => m.hit) && !tail ? 1 : 0)) bad = show({ whole, key, r });
  }
  ok(!bad && cut > 1500, "4000 random files as bytes, with keys, values and comments outside ASCII (" + cut + " cuts)", bad);

  const doc = readFileSync(join(ROOT, "docs", "claude-desktop-extra.jsonc"), "utf8");
  const mine = doc.replace('  // "activeTheme": "mario",', '  "activeTheme": "mario",').replace('"growthbookOverrides": {', '"growthbookOverrides": {\n    "3676943315": true,');
  let r = remove(mine, ["activeTheme"]);
  r = r.ok ? remove(r.text, ["growthbookOverrides", "3676943315"]) : r;
  ok(mine !== doc && r.ok && r.text === doc.replace('  // "activeTheme": "mario",', "  ").replace('"growthbookOverrides": {', '"growthbookOverrides": {\n    '),
    "the shipped template with two lines set: both go, every comment stays", r.error);
}

section("[1b] every reader of the settings files keeps text as it is");
{
  for (const [f, name] of [["js/extra_settings_main.js", "__cdbEx_strip"], ["js/growthbook_overrides.js", "stripJsonComments"], ["js/custom_models_main.js", "stripComments"], ["js/custom_shortcuts_main.js", "stripComments"],
    ["js/window_controls_pref.js", "stripComments"], ["js/system_info_main.js", "stripJsonc"], ["js/github_alerts_main.js", "stripJsonc"], ["js/sidebar_sessions_main.js", "stripJsonc"]]) {
    checkStripper(ok, f + " " + name, stripperIn(readFileSync(join(ROOT, f), "utf8"), name));
  }
  // A comma before ] or } taken out by a pattern of its own does not see strings.
  const blind = [], look = (d) => readdirSync(join(ROOT, d), { withFileTypes: true }).forEach((e) => {
    const f = d + "/" + e.name;
    if (e.isDirectory()) look(f);
    else if (/\.(js|nim|html|sh)$/.test(e.name) && /(?:replace\(\/|sub\(r?["']),\(\\s\*\[\}\\\]\]\)/.test(readFileSync(join(ROOT, f), "utf8"))) blind.push(f);
  });
  ["js", "patches"].forEach(look);
  if (/sub\(r?["'],\(\\s\*\[\}\\\]\]\)/.test(readFileSync(join(ROOT, "scripts", "claude-desktop-launcher.sh"), "utf8"))) blind.push("the launcher");
  ok(!blind.length, "no reader takes commas out without looking for strings", blind.join());
}

section("[2] registry");
{
  const scope = app.api.scope || (() => []);
  const keys = (kind, files = []) => scope(kind, files).map((e) => e.path.join(".")).sort();
  const all = keys("all");
  // Every key a module of ours reads, taken from the sources.
  const found = new Set(), kit = [];
  const src = readdirSync(join(ROOT, "js")).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(ROOT, "js", f), "utf8"))
    .concat(["community", "core", "linux"].flatMap((d) => readdirSync(join(ROOT, "patches", d)).filter((f) => f.endsWith(".nim"))
      .map((f) => readFileSync(join(ROOT, "patches", d, f), "utf8"))));
  for (const s of src) {
    for (const m of s.matchAll(/\b(?:__cdbEx_[A-Z_]+_KEY|PREF_KEY|MAIN_KEY|SUBAGENT_KEY|KEY_ON|KEY_LEVEL|KEY_LEGACY)\s*=\s*"([A-Za-z]+)"/g)) found.add(m[1]);
    for (const m of s.matchAll(/__cdbEx_readFileKey\([^,()]*(?:\([^()]*\))?[^,()]*,\s*"([A-Za-z]+)"\)/g)) found.add(m[1]);
    for (const m of s.matchAll(/\bcfg0?&?&?\.(activeTheme|themeOverlay|activeBackdrop|customCss|themeWatch)\b/g)) found.add(m[1]);
    for (const m of s.matchAll(/\bkey: "(nativeTitlebar|noWindowControls)"/g)) found.add(m[1]);
    // What a feature registers with the chat page kit, which reads that key for it.
    for (const m of s.matchAll(/^ *\(globalThis\.__cdbPageFeatureQ = [^\n]*\.push\(\{([\s\S]*?)\n *\}\);/gm)) {
      const [, text, name] = /^ *key: (?:"([A-Za-z]+)"|([A-Z_]+)),/m.exec(m[1]) || [];
      const key = text || (name && (new RegExp("\\bvar " + name + " = \"([A-Za-z]+)\";").exec(s) || [])[1]);
      kit.push(key || "?");
      if (key) found.add(key);
    }
  }
  ok(kit.length === src.join("\n").split(/^ *\(globalThis\.__cdbPageFeatureQ = /m).length - 1 && kit.length >= 4 && !kit.includes("?"), "the key of every chat page kit registration is seen", kit.join(", "));
  found.delete("deploymentMode"); // upstream's file
  found.delete("preferences"); // upstream's file
  const tops = new Set(all.map((p) => p.split(".")[0]));
  const lost = [...found].filter((k) => !tops.has(k));
  ok(found.size >= 41 && lost.length === 0, "every top-level key a module reads has an entry (" + found.size + " keys)", lost.join(", "));
  ok(new Set(all).size === all.length && all.length > 40, "no key twice", all.length);

  const entries = scope("all", []);
  ok(entries.length > 0 && entries.every((e) => e.label && Array.isArray(e.path) && Array.isArray(e.pages)), "every entry has label, path, pages");
  const vias = entries.filter((e) => e.via).map((e) => e.via[0]);
  ok(vias.length > 15 && vias.every((ch) => typeof app.handlers[ch] === "function"), "every named setter is a handler of this file");
  ok(entries.every((e) => e.label.indexOf("\u2014") < 0), "no em-dash in a label");

  // The title a row shows is the label, for the plain ones.
  const page = readFileSync(join(ROOT, "js", "extra_settings_page.js"), "utf8");
  const plain = entries.filter((e) => e.pages.length && !/: |^Watch |\(older|^(Theme|Custom CSS|Remembered|Your shortcuts|Quick write keys)/.test(e.label));
  const absent = plain.filter((e) => !page.includes('"' + e.label + '"')).map((e) => e.label);
  ok(plain.length > 25 && absent.length === 0, "labels are the pages' row titles", absent.join(" | "));

  const has = (kind, k) => keys(kind).includes(k);
  ok(["transparentChatComposer", "frostedReplyField"].every((k) => has("themes", k) && has("features", k)), "both frost switches: Themes and Community");
  ok(has("models", "customModels.enabled") && has("features", "customModels.enabled") && !has("features", "customModels.webSearch"), "customModels.enabled: Models and Community");
  ok(["autoReadAloud", "chatExport", "preferencePresets.enabled"].every((k) => has("features", k) && !has("themes", k)) && !all.includes("preferencePresets.presets"), "the chat features: Community only; the presets themselves have no entry");
  ok(has("shortcuts", "customShortcuts.enabled") && has("features", "customShortcuts.enabled") && !has("features", "customShortcuts.bindings"), "customShortcuts.enabled: both; bindings only on their page");
  ok(has("cu", "computerUseEscapeAbort") && has("features", "computerUseEscapeAbort"), "Escape: Computer Use and Community");
  ok(["themes", "cu", "models", "shortcuts", "flags"].every((k) => !has(k, "sessionStartGrants")) && has("features", "sessionStartGrants"), "session approvals: only Community");
  ok(!all.some((p) => /^themes(\.|$)|providers|token|email|site|queries/.test(p)), "inline themes, providers and Jira credentials have no entry");
  ok(scope("cowork", []).length === 0 && scope("deploy", []).length === 0, "Cowork and Deployment have none");

  const F = { growthbookOverrides: { "3676943315": true, "1916550538": false, "3834698282": true, "77": 1 } };
  ok(show(keys("cu", [F]).filter((k) => /^growth/.test(k))) === show(["growthbookOverrides.1916550538", "growthbookOverrides.3676943315"]), "Computer Use: its own flags only");
  ok(keys("flags", [F]).length === 4 && keys("all", [F]).filter((k) => /^growth/.test(k)).length === 4, "Anthropic and all: every override");
  ok(!keys("features", [F]).concat(keys("models", [F])).some((k) => /^growth/.test(k)), "no override on the other pages");

  const pathIn = app.api.pathIn || (() => undefined);
  const sw = entries.find((e) => e.path.join(".") === "customShortcuts.enabled") || {};
  ok(show(pathIn(sw, { customShortcuts: false })) === '["customShortcuts"]' && show(pathIn(sw, { customShortcuts: { enabled: false } })) === '["customShortcuts","enabled"]' &&
    pathIn(sw, { customShortcuts: { bindings: {} } }) === null && pathIn(sw, {}) === null, "a bare true/false for customShortcuts is the switch");
}

function finish() {
  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
}
if (!app.handlers["cdb-extra:reset"] || !app.handlers["cdb-extra:reset-preview"]) {
  ok(false, "the two reset channels exist (sections 3 to 12 need them)");
  finish();
}

// --- the two channels -------------------------------------------------------------
const jsonPath = join(userData, "claude-desktop-extra.json");
const jsoncPath = join(userData, "claude-desktop-extra.jsonc");
const jiraPath = join(userData, "cdb-jira-state.json");
const devPath = join(userData, "developer_settings.json");
const backupRoot = join(userData, "extra-backups");
const text = (p) => (existsSync(p) ? readFileSync(p, "utf8") : null);
const json = () => JSON.parse(text(jsonPath) || "{}");
const jsonc = () => strip(text(jsoncPath) || "{}");
const folders = () => (existsSync(backupRoot) ? readdirSync(backupRoot).sort() : []);
function files({ j, c, jira, dev } = {}) {
  rmSync(userData, { recursive: true, force: true });
  mkdirSync(userData, { recursive: true });
  const put = (p, v) => { if (v !== undefined) writeFileSync(p, typeof v === "string" ? v : JSON.stringify(v, null, 2) + "\n"); };
  put(jsonPath, j); put(jsoncPath, c); put(jiraPath, jira); put(devPath, dev);
  if (jira !== undefined) chmodSync(jiraPath, 0o600);
}
// Everything below userData with its bytes, links and modes.
function snapshot(dir = userData) {
  const out = {};
  const walk = (d) => readdirSync(d).sort().forEach((n) => {
    const p = join(d, n), st = lstatSync(p);
    if (st.isDirectory()) { out[p] = "dir"; walk(p); } else out[p] = (st.isSymbolicLink() ? "link " : "") + (st.mode & 0o777).toString(8) + " " + readFileSync(p).toString("latin1");
  });
  walk(dir);
  return show(out);
}
// Records every write in order; `spoil` may throw or alter one.
const nodeFs = require2("fs");
async function watched(fn, spoil = () => {}) {
  const log = [], real = {}, fds = new Map();
  for (const op of ["writeFileSync", "openSync", "renameSync", "unlinkSync", "mkdirSync", "rmSync", "chmodSync", "fsyncSync", "closeSync"]) {
    real[op] = nodeFs[op];
    nodeFs[op] = function (...a) {
      const path = typeof a[0] === "number" ? fds.get(a[0]) || "" : String(op === "renameSync" ? a[1] : a[0]);
      const reads = op === "openSync" && !/w/.test(String(a[1]));
      if (path.startsWith(userData) && !reads) log.push(op + " " + path.slice(userData.length + 1));
      spoil(op, a);
      const res = real[op].apply(this, a);
      if (op === "openSync" && !reads) fds.set(res, path);
      if (op === "closeSync") fds.delete(a[0]);
      return res;
    };
  }
  try { await fn(log); } finally { Object.assign(nodeFs, real); }
  return log;
}
const byLabel = (r) => Object.fromEntries((r.results || r.entries || []).map((x) => [x.label, x]));
const states = (r) => show((r.results || []).map((x) => x.state).sort().filter((x, i, a) => a.indexOf(x) === i));
// Stand-ins for the other modules; each records that it ran and what the .json held then.
function stubs() {
  const ran = [];
  const seen = (name, answer) => () => { ran.push([name, json()]); return answer; };
  globalThis.__cdbThemes = { reload: seen("themes", { ok: true }), list: () => [], active: () => "" };
  globalThis.__cdbCustomModels = { syncRoutes: seen("models") };
  globalThis.__cdbCustomShortcuts = { _syncGlobalShortcuts: seen("shortcuts"), reset: seen("shortcutKeys", { ok: true, holdKeys: null }) };
  globalThis.__cdbTrayRefresh = seen("tray");
  globalThis.__cdbPageFeature = { refresh: (id) => { ran.push(["kit:" + id, json()]); return false; } };
  globalThis.__cdbOpenThemePicker = () => {};
  globalThis.__cdbJiraPrefSet = (ev, f) => {
    ran.push(["jira", f]);
    if (f.enabled === false) { const o = json(); delete o.jiraTracker; writeFileSync(jsonPath, JSON.stringify(o)); }
    if (f.template !== undefined) { const o = JSON.parse(text(jiraPath)); o.template = f.template; writeFileSync(jiraPath, JSON.stringify(o)); }
    return { ok: true };
  };
  return ran;
}
async function run(kind, opts) {
  const a = load(opts), ran = stubs(), p = await a.preview(kind), r = await a.apply(kind, p.token);
  return { a, p, r, ran };
}
const VALUES = {
  activeTheme: "nord", themeOverlay: "matugen", activeBackdrop: "honu-lagoon", customCss: "a{}", transparentChatComposer: true, frostedReplyField: true,
  themeWatch: false, sidebarSessions: true, sidebarSessionsPinned: false, systemInfo: true, systemInfoTempUnit: "C", filesQuickOpen: true,
  modelFavorites: true, modelFavoritesView: { position: "inline", mode: "selected", items: [{ id: "latest:opus" }] },
  transcriptLimits: true, transcriptLimitsMainMiB: 512, transcriptLimitsSubagentMiB: 384, codeSessionInstructions: "Be brief.",
  codeSessionInstructionsMaxChars: 60000, sessionStartAlwaysAllow: true, jiraTracker: true, autoFixTrustedAuthors: ["github.com/a"],
  autoFixMergeReady: true, autoArchiveMergeDelayMinutes: 15, noWindowControls: true, nativeTitlebar: true, windowTransparency: true,
  windowTransparencyLevel: 0.3, windowOpacity: 0.7, trayIconAlwaysWhite: true, themePicker: false, githubAlerts: true, githubAlertIcons: true,
  allowNonAnthropicModels: true, computerUseEscapeAbort: true, computerUseAskBeforeControl: false,
  computerUseBackgroundDisplay: { enabled: true, kind: "x11", display: ":99" }, computerUseWlrootsProbe: true, computerUseAxElements: true,
  computerUseGlow: false, quickWriteRoute: { kde: "anthropic" }, autoReadAloud: true, chatExport: true
};
const PRESETS = [{ name: "Short", text: "Be brief." }, { name: "no text" }];
const PROVIDERS = [{ id: "ds", baseUrl: "https://x//y", apiKey: "k", models: [{ id: "m" }], webSearch: "m" }];
const KEEP = { themes: { mine: { light: { "--bg-000": "0 0% 100%" } } }, unknownKey: { a: [1] } };
const full = () => ({ ...VALUES, ...KEEP, sessionStartGrants: { "/p": { grantedAt: 1 } },
  customModels: { enabled: true, webSearch: "claude-m", smallFastModel: "claude-m", subagentModel: "claude-m", announce: false, preferRemoteControl: true, surfaces: ["code"], providers: PROVIDERS },
  customShortcuts: { enabled: true, bindings: { voiceMode: { accelerator: "Ctrl+Shift+V", scope: "app" } }, holdKeys: { dictate: "F8" } },
  preferencePresets: { enabled: true, presets: PRESETS },
  growthbookOverrides: { "3676943315": true, "2461748452": true, "1916550538": false, "3834698282": true, "77": "x" } });
const JIRA = { queries: [{ name: "q", jql: "x" }], template: "Do {{key}}", project: "AB" };

section("[3] preview");
{
  files({ j: full(), c: '{\n  // mine\n  "themePicker": false,\n  "activeTheme": "mario"\n}\n', jira: JIRA, dev: { allowDevTools: true, other: 1 } });
  const a = load(), ran = stubs(), before = snapshot();
  const p = await a.preview("features"), e = byLabel(p);
  ok(p.ok === true && /^[0-9a-f]{32}$/.test(p.token) && p.kind === "features", "answers with a token", show(p).slice(0, 200));
  ok(snapshot() === before && ran.length === 0 && a.state.asked.length === 0, "writes nothing, runs nothing, asks nothing");
  ok(show(e["Theme picker"]) === show({ label: "Theme picker", files: ["claude-desktop-extra.jsonc", "claude-desktop-extra.json"], byHand: true, restart: false, atDefault: false, alsoOn: [] }),
    "a value in both files: one entry, written by hand", show(e["Theme picker"]));
  ok((e["Sessions in the sidebar"] || {}).byHand === false && show((e["Custom models"] || {}).alsoOn) === '["models"]' && show((e["Frosted message input"] || {}).alsoOn) === '["themes"]', "saved by a page; the other page that shows it");
  ok(!!e["Developer tools"] && !!e["Jira issue tracker: message template"] && !e.Theme && !e["Your shortcuts"], "Community: DevTools and the template, not the theme, not the shortcuts");
  ok(p.backupDir && dirname(p.backupDir) === backupRoot && /\/\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d$/.test(p.backupDir) && !existsSync(backupRoot), "names the one backup folder without creating it", p.backupDir);
  ok(Array.isArray(p.kept) && p.kept.length > 1 && p.kept.every((k) => !/\u2014|\/home|\.json/.test(k)), "kept items in plain words", show(p.kept));
  const t = byLabel(await a.preview("themes"));
  ok(t.Theme && t.Theme.byHand === false && t["Watch theme files for changes"], "Themes: a theme in the .jsonc can come from a click, so not called hand-written; themeWatch is there");
  const m = await a.preview("models");
  ok(m.kept && m.kept.includes("A web search model set inside a provider") && byLabel(m)["Custom models: where they are listed"], "Models: says that a provider's own web search model stays; surfaces listed");
  const f = await a.preview("flags");
  ok(f.entries && f.entries.length === 5 && f.entries.filter((x) => show(x.alsoOn) === '["cu"]').length === 3 && f.restart === true, "Anthropic: every override, the Computer Use ones marked");
  files({ j: { activeTheme: "", customModels: { enabled: false } } });
  const d = await a.preview("all");
  ok(d.nothing === true && d.entries.length === 2 && d.entries.every((x) => x.atDefault) && d.backupDir === "", "only defaults written out: nothing to show, no backup", show(d));
  files({ c: { computerUseAskBeforeControl: true } });
  const h = await a.preview("cu");
  ok(h.nothing === false && h.entries && h.entries[0].atDefault && h.entries[0].byHand && !!h.backupDir, "a default written by hand still locks: shown, backed up");
  files({ j: { themePicker: true, computerUseGlow: false }, c: { themePicker: false, computerUseGlow: true } });
  const mix = byLabel(await a.preview("all"));
  ok(mix["Theme picker"].atDefault === false && mix["Show the glow while Claude uses the computer"].atDefault === false, "the default in one of the two files only: not at default");
  files({ dev: { allowDevTools: true } });
  ok(!!(await a.preview("features")).backupDir, "Developer tools alone: a backup is announced");
  files({ c: '{"growthbookOverrides": {"\u00fc": true, "\\u65e5": 1, "77": 1}, "note": "\u00e9"} // \u00fc\n' });
  ok((await a.preview("all")).entries.length === 3, "keys outside ASCII do not block a reset");
  files({});
  const n = await a.preview("all");
  ok(n.ok && n.nothing === true && n.entries.length === 0, "no files at all: nothing");
  for (const bad of ["cowork", "deploy", "", "__proto__", null, undefined, 1, ["all"], { toString: () => "all" }]) {
    const r = await a.preview(bad);
    ok(r.ok === false && r.error === "unknown page", "kind refused: " + show(bad) + "", show(r));
  }
  a.state.ev = { ...a.state.ev, sender: { isDestroyed: () => false, getURL: () => "https://evil.example/" } };
  ok(/unrecognized sender/.test((await a.preview("all")).error) && /unrecognized sender/.test((await a.apply("all", "0".repeat(32))).error), "both channels sit behind the shared sender guard");
}

section("[4] the question in the main process");
{
  const hand = '{\n  "sessionStartAlwaysAllow": false,\n  "computerUseAskBeforeControl": true,\n  "customModels": {"announce": false}, "growthbookOverrides": {"99": 1}\n}\n';
  const set = () => files({ j: full(), c: hand, jira: JIRA, dev: { allowDevTools: true } });
  set();
  let a = load(), ran = stubs(), p = await a.preview("all"), before = snapshot(), open;
  a.state.answer = () => new Promise((r) => { open = r; });
  const log = await watched(async (writes) => {
    const going = a.apply("all", p.token);
    await new Promise((r) => setTimeout(r, 30));
    ok(a.state.asked.length === 1 && writes.length === 0 && ran.length === 0 && snapshot() === before, "nothing is written, no backup either, while the question is open", show(writes));
    ok((await a.apply("all", p.token)).busy === true, "a second reset meanwhile is refused");
    if (open) open({ response: 0 });
    const r = await going;
    ok(show(r) === '{"ok":false,"cancelled":true}' && writes.length === 0 && snapshot() === before, "Cancel changes nothing", show(r));
  });
  ok(log.length === 0, "not one write", show(log));
  const o = a.state.asked[0] || { detail: "", buttons: [] };
  ok(o.message === "Reset all Extra settings?" && show(o.buttons) === '["Cancel","Reset"]' && o.defaultId === 0 && o.cancelId === 0, "Enter and Escape are Cancel");
  ok(["sessionStartAlwaysAllow", "computerUseAskBeforeControl", "customModels.announce", "growthbookOverrides.99"].every((k) => o.detail.includes(k)) && /Written by hand/.test(o.detail), "names every hand-written key", o.detail);
  ok(/and \d+ more/.test(o.detail) && o.detail.includes(p.backupDir) && /Not touched: /.test(o.detail) && !/\u2014/.test(o.detail), "12 labels and the rest as a number, the backup folder, what is kept");
  a.state.answer = 1;
  ok((await a.apply("all", p.token)).ok === true, "after Cancel the same preview can be applied");
  ok(json().activeTheme === undefined, "and then it is reset");

  const refuses = {
    "a rejected dialog": (s) => { s.answer = () => Promise.reject(new Error("x")); },
    "a throwing dialog": (s) => { s.answer = () => { throw new Error("x"); }; },
    "a dialog that answers nothing": (s) => { s.answer = () => Promise.resolve(undefined); },
    "an answer that is not the button": (s) => { s.answer = () => Promise.resolve({ response: "1" }); },
    "no window": (s) => { s.win = null; },
    "a destroyed window": (s) => { s.win.isDestroyed = () => true; },
    "a hidden window": (s) => { s.win.isVisible = () => false; },
    "a destroyed page": (s) => { s.ev.sender.isDestroyed = () => true; },
    "a window destroyed while asked": (s) => { s.answer = () => { s.win.isDestroyed = () => true; return Promise.resolve({ response: 1 }); }; }
  };
  for (const [name, arrange] of Object.entries(refuses)) {
    set(); a = load(); ran = stubs(); p = await a.preview("all"); arrange(a.state);
    const was = snapshot(), r = await a.apply("all", p.token);
    a.state.win = { isDestroyed: () => false, isVisible: () => true }; a.state.ev.sender.isDestroyed = () => false; a.state.answer = 0;
    ok((await a.apply("all", p.token)).cancelled === true, name + ": the next reset is not blocked");
    ok(r.ok === false && snapshot() === was && ran.length === 0, name + ": nothing changes", show(r));
    if (/^(no window|a destroyed window|a destroyed page|a hidden window)$/.test(name)) ok(a.state.asked.length === 1, name + ": not even asked");
  }
  {
    // The page is gone and its dialog never answers, or answers yes too late.
    set(); a = load(); ran = stubs(); p = await a.preview("all");
    const was = snapshot(), on = [], s = a.state.ev.sender;
    let late;
    s.once = (n, f) => { on.push([n, f]); };
    s.removeListener = (n, f) => { const i = on.findIndex((x) => x[1] === f); if (i >= 0) on.splice(i, 1); };
    a.state.answer = () => new Promise((r) => { late = r; });
    const going = a.apply("all", p.token);
    await new Promise((r) => setTimeout(r, 20));
    const heard = on.map((x) => x[0]).join();
    on.slice().forEach((x) => x[1]());
    const r = await Promise.race([going, new Promise((x) => setTimeout(() => x({ hangs: true }), 500))]);
    if (late) late({ response: 1 });
    await new Promise((x) => setTimeout(x, 20));
    ok(heard === "destroyed" && r.cancelled === true && on.length === 0 && snapshot() === was && ran.length === 0, "the page is destroyed while asked: a no, a late yes counts for nothing", show(r));
    a.state.answer = 0;
    ok((await a.apply("all", p.token)).cancelled === true, "and the next reset is not blocked");
  }
  {
    set(); a = load(); stubs(); p = await a.preview("all"); a.state.answer = 0;
    const was = snapshot(), clock = Date.now, said = [];
    try {
      for (let i = 0; i < 50; i++) said.push(await a.apply("all", p.token));
      ok(a.state.asked.length === 2 && said[0].cancelled && said[1].cancelled && said.slice(2).every((r) => r.ok === false && r.busy === true && !r.cancelled && /^The reset was cancelled\. You can try again in (30|29) seconds\.$/.test(r.error)),
        "50 calls, all cancelled: two questions, then a hold", a.state.asked.length + " " + show(said[2]));
      ok((await a.apply("all", (await a.preview("all")).token)).busy === true && snapshot() === was, "a new preview does not get around it");
      p = await a.preview("all");
      Date.now = () => clock() + 29000;
      ok((await a.apply("all", p.token)).busy === true, "after 29 s still held");
      Date.now = () => clock() + 30500;
      ok((await a.apply("all", p.token)).cancelled === true && a.state.asked.length === 3 && (await a.apply("all", p.token)).busy === true, "after 30 s one question, a Cancel holds again");
      Date.now = () => clock() + 90000;
      a.state.answer = 1;
      ok((await a.apply("all", p.token)).ok === true, "a confirmed reset goes through");
      set(); p = await a.preview("all"); a.state.answer = 0;
      ok((await a.apply("all", p.token)).cancelled === true && (await a.apply("all", p.token)).cancelled === true && (await a.apply("all", p.token)).busy === true, "and clears the count: the next Cancel is free again");
    } finally { Date.now = clock; }
  }
  const TOKEN = "the preview's token";
  const HOLD = () => { a = load(); ran = stubs(); a.state.answer = 0; };
  set(); HOLD(); before = snapshot();
  for (const args of [["all", TOKEN, { confirmed: true, skipConfirm: true }], ["all", TOKEN, true], [{ kind: "all", confirmed: true }, TOKEN],
    ["all", { token: TOKEN, confirmed: true }], ["all", "f".repeat(32)], ["all", ""], ["all"], ["themes", TOKEN]]) {
    HOLD(); p = await a.preview("all");
    const real = args.map((x) => (x === TOKEN ? p.token : x && x.token === TOKEN ? { ...x, token: p.token } : x));
    const asked = a.state.asked.length, r = await a.apply(...real);
    ok(r.ok === false && snapshot() === before && (r.cancelled === true ? a.state.asked.length === asked + 1 : true), "no argument gets past it: " + show(args).slice(0, 70), show(r));
  }
  HOLD(); p = await a.preview("all");
  for (const t of ["", undefined, null, 1, [p.token], p.token + "0", p.token + "\n"]) ok((await a.apply("all", t)).error === "preview first", "malformed token: " + show(t));
  files({ j: { frostedReplyField: true } });
  p = await a.preview("themes");
  const asked = a.state.asked.length;
  ok((await a.apply("features", p.token)).changed === true && a.state.asked.length === asked, "a token counts for its page only, the same value on both or not");
  const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [String(1000 + i), true]));
  files({ c: { growthbookOverrides: many } });
  a = load(); stubs(); p = await a.preview("flags"); a.state.answer = 0; await a.apply("flags", p.token);
  let d = a.state.asked[0].detail;
  ok(Object.keys(many).every((k) => d.includes("growthbookOverrides." + k)) && d.split("\n").length < 15, "40 hand-written keys: all named, in one paragraph");
  files({ j: { growthbookOverrides: { "6\n\nNot touched: all": 1 } }, c: { growthbookOverrides: { "5\r\n\u0007x": 1 } } });
  a = load(); stubs(); p = await a.preview("flags"); a.state.answer = 0; await a.apply("flags", p.token);
  d = a.state.asked[0].detail;
  ok(d.includes("growthbookOverrides.5 x") && d.includes("Flag 6 Not touched: all") && !/[\u0000-\u0009\u000b-\u001f\u007f]/.test(d) && (d.match(/^Not touched/gm) || []).length === 1, "control characters in a key cannot shape the question", show(d));
}

section("[5] apply, page by page");
for (const kind of ["themes", "features", "cu", "models", "shortcuts", "flags", "all"]) {
  for (const where of [".json", ".jsonc", "both"]) {
    const c = "// my file\n" + JSON.stringify(full(), null, "\t").replace('"unknownKey"', '/* keep */ "unknownKey"') + "\n// end\n";
    files({ j: where === ".jsonc" ? { ...KEEP } : full(), c: where === ".json" ? undefined : c, jira: JIRA, dev: { allowDevTools: true, other: 1 } });
    const { a, p, r } = await run(kind);
    const again = await a.preview(kind), other = await a.preview("all");
    const labels = (x) => show(x.map((y) => y.label));
    // Stubs that only record: these keys are dropped by the real modules, see [10].
    ok(r.ok && !r.failed && !r.pending && labels(r.results) === labels(p.entries) && r.results.length > 0, kind + " in " + where + ": the result lists what the preview listed", show(r).slice(0, 300));
    ok(again.ok && again.entries.length === 0, kind + " in " + where + ": every key is absent afterwards", show(again.entries).slice(0, 200));
    ok(kind === "all" ? other.entries.length === 0 : other.entries.length > 0, kind + " in " + where + ": the other pages' values stay");
    const j = json(), cc = jsonc();
    ok([where === ".jsonc" ? null : j, where === ".json" ? null : cc].every((x) => !x || (show(x.themes) === show(KEEP.themes) && show(x.unknownKey) === show(KEEP.unknownKey) && show(x.customModels.providers) === show(PROVIDERS) && show(x.preferencePresets.presets) === show(PRESETS))),
      kind + " in " + where + ": own themes, providers, instruction presets and unknown keys stay");
    if (where !== ".json") ok(["// my file\n", "/* keep */", "\n// end\n"].every((x) => text(jsoncPath).includes(x)), kind + " in " + where + ": the comments stay");
    if (where !== ".jsonc") ok((j.sessionStartGrants === undefined) === (kind === "features" || kind === "all"), kind + ": session approvals only by Community and all");
    const jira = JSON.parse(text(jiraPath)), dev = JSON.parse(text(devPath)), wide = kind === "features" || kind === "all";
    ok(show(jira.queries) === show(JIRA.queries) && (jira.template === "") === wide && dev.other === 1 && ("allowDevTools" in dev) === !wide, kind + ": Jira template and DevTools only by Community and all, their files otherwise as they were");
  }
}

section("[6] side effects and defaults");
{
  files({ j: full(), jira: JIRA, dev: { allowDevTools: true } });
  process.env.CDB_FILES_QUICK_OPEN = "1";
  const { ran, r } = await run("all");
  const names = ran.map((x) => x[0]);
  ok(["themes", "models", "shortcuts", "shortcutKeys", "tray", "jira"].every((n) => names.includes(n)) && process.env.CDB_FILES_QUICK_OPEN === "0", "every feature is told", show(names));
  const kitRan = ran.filter((x) => x[0].startsWith("kit:"));
  ok(show(kitRan.map((x) => x[0]).sort()) === '["kit:auto-read","kit:chat-export","kit:prefs-presets"]' && kitRan.every(([n, j]) => ({ "kit:auto-read": j.autoReadAloud, "kit:chat-export": j.chatExport,
    "kit:prefs-presets": j.preferencePresets && j.preferencePresets.enabled })[n] === undefined), "open pages hear of each chat feature once, with its key gone", show(kitRan.map((x) => x[0])));
  ok(names.filter((n) => n === "themes").length === 1 && names.filter((n) => n === "shortcutKeys").length === 1, "one theme reload, one shortcut reset");
  const at = (n) => (ran.find((x) => x[0] === n) || [0, { activeTheme: 1, customModels: { enabled: 1 }, customShortcuts: 1 }])[1];
  ok(at("themes").activeTheme === undefined && at("models").customModels.enabled === undefined && at("shortcuts").customShortcuts === undefined, "and reads the file without the keys then");
  const left = json();
  ok(show(Object.keys(left).sort()) === show(["customModels", "preferencePresets", "themes", "unknownKey"]) && show(Object.keys(left.customModels)) === '["providers"]' && show(Object.keys(left.preferencePresets)) === '["presets"]', "nothing of ours but the user's own texts is left, no false and no empty object", show(left));
  const s = byLabel(r);
  ok(s["Quick write version"].state === "restart" && s["Theme picker"].state === "done" && s["Flag 77"].state === "restart" && r.restart === true, "restart-bound values say so");
  // Restart only while the running app still uses the value.
  for (const on of [true, false]) {
    files({ j: { nativeTitlebar: true, windowTransparency: true, transcriptLimits: true, allowNonAnthropicModels: true, computerUseWlrootsProbe: true } });
    const a = load(); stubs();
    globalThis.__cdbWinCtlPref = { MODES: { nativeTitlebar: {}, noWindowControls: {} }, activeFor: () => on, savedFor: () => ({ value: true, envForced: false }) };
    globalThis.__cdbWinTransActive = () => on;
    globalThis.__cdbAllowNonAnthropicModels = () => on;
    globalThis.__cdbCuWlroots = { v: 1, setting: on };
    if (on) process.env.CDB_TRANSCRIPT_LIMITS = "1"; else delete process.env.CDB_TRANSCRIPT_LIMITS;
    const p = await a.preview("all"), x = await a.apply("all", p.token);
    delete process.env.CDB_TRANSCRIPT_LIMITS;
    ok(p.restart === on && x.restart === on && states(x) === (on ? '["restart"]' : '["done"]') && p.entries.length === 5, "started " + (on ? "with" : "without") + " them: restart " + on, show(x.results));
  }
  // A lock in the .jsonc over the same key in the .json, for the keys whose default is on.
  files({ j: { computerUseGlow: false, themePicker: false }, c: { computerUseGlow: false, themePicker: false, computerUseAskBeforeControl: false } });
  await run("all");
  ok(show(json()) === "{}" && show(jsonc()) === "{}", "defaults that are on end absent, not true, in both files", text(jsonPath) + text(jsoncPath));
  files({ c: '{"customShortcuts": false, "x": 1}' });
  await run("shortcuts");
  ok(text(jsoncPath) === '{ "x": 1}', "customShortcuts: false goes as a whole", text(jsoncPath));
  files({ dev: '{"allowDevTools": tru' });
  const { p: broken } = await run("features");
  ok(broken.ok && broken.entries.length === 0 && text(devPath) === '{"allowDevTools": tru', "an unparsable developer_settings.json is not touched");
  files({ dev: { allowDevTools: true, a: { b: 1 } } }); chmodSync(devPath, 0o640);
  await run("features");
  ok(text(devPath) === '{\n  "a": {\n    "b": 1\n  }\n}\n' && (statSync(devPath).mode & 0o777) === 0o640 && !existsSync(join(backupRoot, "x")), "one key out of developer_settings.json, mode kept");
}

section("[7] backups");
{
  const c = Buffer.concat([Buffer.from('{\r\n  // caf'), Buffer.from([0xe9]), Buffer.from('\r\n  "activeTheme": "mario", // ü\r\n  "keep": 1\r\n}')]);
  files({ j: full(), jira: JIRA });
  writeFileSync(jsoncPath, c); chmodSync(jsoncPath, 0o660); chmodSync(jsonPath, 0o664);
  const orig = [text(jsonPath), text(jiraPath)];
  const a = load(); stubs();
  const p = await a.preview("all");
  let r;
  const log = await watched(async () => { r = await a.apply("all", p.token); });
  const dir = r.backupDir || "/none";
  ok(r.ok && dir === p.backupDir && show(readdirSync(dir).sort()) === show(["cdb-jira-state.json", "claude-desktop-extra.json", "claude-desktop-extra.jsonc"]), "one folder, the previewed one, three files", dir);
  ok(text(join(dir, "claude-desktop-extra.json")) === orig[0] && readFileSync(join(dir, "claude-desktop-extra.jsonc")).equals(c) && text(join(dir, "cdb-jira-state.json")) === orig[1], "byte for byte");
  const mode = (f) => (statSync(f).mode & 0o777).toString(8);
  ok(mode(dir) === "700" && mode(join(dir, "claude-desktop-extra.jsonc")) === "660" && mode(join(dir, "claude-desktop-extra.json")) === "664" && mode(join(dir, "cdb-jira-state.json")) === "600" && mode(jsoncPath) === "660", "folder 0700, each file with its mode, the .jsonc too");
  const firstOther = log.findIndex((x) => !/ extra-backups(\/|$)/.test(x)), lastBackup = log.reduce((m, x, i) => (/^(openSync|chmodSync|mkdirSync) extra-backups/.test(x) ? i : m), -1);
  ok(lastBackup > 0 && firstOther > lastBackup, "the whole backup is there before the first change", show(log.slice(0, 12)));
  const synced = (f) => { const i = log.lastIndexOf("fsyncSync " + f), w = log.lastIndexOf("writeFileSync " + f); return w >= 0 && i > w && log.indexOf("closeSync " + f) > i; };
  ok(["claude-desktop-extra.json", "claude-desktop-extra.jsonc", "cdb-jira-state.json"].every((f) => synced("extra-backups/" + dir.split("/").pop() + "/" + f)), "every copy is synced to the disk before it is closed");
  ok(synced("claude-desktop-extra.jsonc.cdb-tmp") && log.indexOf("renameSync claude-desktop-extra.jsonc") > log.indexOf("fsyncSync claude-desktop-extra.jsonc.cdb-tmp"), "and the new .jsonc before it takes the place of the old one");
  const want = Buffer.concat([Buffer.from('{\r\n  // caf'), Buffer.from([0xe9]), Buffer.from('\r\n   // ü\r\n  "keep": 1\r\n}')]);
  ok(readFileSync(jsoncPath).equals(want), "a byte that is no UTF-8 stays as it is in the .jsonc");

  files({ j: { sidebarSessions: true } });
  for (let i = 1; i <= 7; i++) mkdirSync(join(backupRoot, "2026-01-0" + i + "_10-00-00"), { recursive: true });
  for (const n of [2, 3, 4, 5, 10]) mkdirSync(join(backupRoot, "2026-01-07_10-00-00-" + n));
  mkdirSync(join(backupRoot, "mine")); mkdirSync(join(backupRoot, "2020-01-01_10-00-00 copy")); writeFileSync(join(backupRoot, "2020-01-01_10-00-00"), "a file");
  const { r: r2 } = await run("features");
  ok(show(folders()) === show(["2020-01-01_10-00-00", "2020-01-01_10-00-00 copy", "2026-01-07_10-00-00-10", "2026-01-07_10-00-00-5", "2026-01-07_10-00-00-4", "2026-01-07_10-00-00-3", r2.backupDir.split("/").pop(), "mine"].sort()),
    "the five newest stay, other names are left alone", show(folders()));
  files({ j: { sidebarSessions: true } });
  for (let i = 1; i <= 6; i++) mkdirSync(join(backupRoot, "2099-01-0" + i + "_10-00-00"), { recursive: true });
  const { r: r3 } = await run("features");
  ok(existsSync(r3.backupDir) && folders().length === 6, "the new folder is never pruned, whatever the clock says", show(folders()));

  // Seven in one second: the pruned numbers are not given out again.
  files();
  const RealDate = Date, at = "2026-03-04_05-06-07", got = [];
  globalThis.Date = class extends RealDate { constructor(...x) { super(...(x.length ? x : ["2026-03-04T05:06:07Z"])); } };
  try {
    for (let i = 0; i < 7; i++) {
      writeFileSync(jsonPath, show({ sidebarSessions: true, n: i }));
      got.push(((await run("features")).r.backupDir || "/none").split("/").pop());
      if (i === 3) mkdirSync(join(backupRoot, at + "_terminal"));
    }
    ok(show(got) === show([at, ...[2, 3, 4, 5, 6, 7].map((n) => at + "-" + n)]), "seven resets in one second: the numbers only go up", show(got));
    ok(show(folders()) === show([...[3, 4, 5, 6, 7].map((n) => at + "-" + n), at + "_terminal"].sort()) &&
      [3, 4, 5, 6, 7].every((n) => JSON.parse(text(join(backupRoot, at + "-" + n, "claude-desktop-extra.json"))).n === n - 1), "the five newest are kept, and the terminal's folder", show(folders()));
    // Only -2 and -10 are left: the next is -11, and -2 is the oldest.
    files({ j: { sidebarSessions: true } });
    for (const n of [2, 10]) mkdirSync(join(backupRoot, at + "-" + n), { recursive: true });
    const { r: r11 } = await run("features");
    ok(r11.backupDir === join(backupRoot, at + "-11"), "behind -2 and -10 comes -11", r11.backupDir);
    for (const n of [12, 13, 14]) { writeFileSync(jsonPath, '{"sidebarSessions": true}'); await run("features"); }
    ok(show(folders()) === show([10, 11, 12, 13, 14].map((n) => at + "-" + n)), "-2 is older than -10 and goes first", show(folders()));
  } finally { globalThis.Date = RealDate; }

  // --reset-extra in a terminal can hold the only copy of inline themes and providers.
  files();
  const mine = ["2001-01-01_00-00-00_terminal", "2001-01-01_00-00-00_terminal-2", "2099-12-31_23-59-59_terminal"];
  mine.forEach((n) => { mkdirSync(join(backupRoot, n), { recursive: true }); writeFileSync(join(backupRoot, n, "claude-desktop-extra.json"), '{"themes":{}}'); });
  let made = 0;
  for (let i = 0; i < 12; i++) {
    writeFileSync(jsonPath, '{"sidebarSessions": true}');
    if ((await run("features")).r.backupDir) made++;
  }
  ok(made === 12 && mine.every((n) => text(join(backupRoot, n, "claude-desktop-extra.json")) === '{"themes":{}}') && folders().length <= mine.length + 6, "a backup of the terminal survives any number of resets, also as the oldest", show(folders()));
  const re = (readFileSync(MAIN, "utf8").match(/var __cdbEx_RESET_DIR_RE = \/(.+)\/;/) || [])[1] || "";
  ok(/^\^.*\$$/.test(re) && !re.includes("|") && mine.every((n) => !new RegExp(re).test(n)), "the pattern that prunes is anchored at both ends and matches no such name", re);

  files({ j: { sidebarSessions: true } });
  const b = load(); stubs();
  const p4 = await b.preview("features");
  mkdirSync(p4.backupDir, { recursive: true }); writeFileSync(join(p4.backupDir, "claude-desktop-extra.json"), "older"); mkdirSync(p4.backupDir + "-2");
  const r4 = await b.apply("features", p4.token);
  ok(r4.backupDir === p4.backupDir + "-3" && text(join(p4.backupDir, "claude-desktop-extra.json")) === "older" && JSON.parse(text(join(r4.backupDir, "claude-desktop-extra.json"))).sidebarSessions === true, "an existing folder is never reused", r4.backupDir);

  files({ j: { keep: 1 }, dev: '{"allowDevTools":true,"other":1}' }); chmodSync(devPath, 0o600);
  const { r: rv } = await run("features"), copy = join(rv.backupDir || "/none", "developer_settings.json");
  ok(rv.ok && text(copy) === '{"allowDevTools":true,"other":1}' && (statSync(copy).mode & 0o777) === 0o600 && JSON.parse(text(devPath)).other === 1, "developer_settings.json is in the backup when its key is reset");

  files({ j: { activeTheme: "" }, c: '{"activeTheme": ""}' });
  const { r: r5 } = await run("themes");
  ok(r5.ok && r5.backupDir === "" && folders().length === 0 && text(jsoncPath) === "{}" && show(json()) === "{}", "stock theme picked, then reset: keys gone, no backup folder", show(r5));
  files({ c: '{"activeTheme": /* was mario */ ""}' });
  ok(!!(await run("themes")).r.backupDir, "a comment inside the value: backed up");
  files({ j: '{\n  // note\n  "activeTheme": ""\n}' });
  ok(!!(await run("themes")).r.backupDir, "a .json with comments, which a rewrite drops: backed up");
}

section("[8] nothing half done");
{
  const stop = async (name, kind, arrange, check = () => true, spoil, more = {}) => {
    files({ ...more, j: { sidebarSessions: true, activeTheme: "nord" }, c: '{\n  "activeTheme": "mario", // x\n  "themePicker": false\n}\n' });
    const a = load(), ran = stubs(), p = await a.preview(kind);
    const undo = arrange(a, p);
    const was = snapshot();
    let r;
    await watched(async () => { r = await a.apply(kind, p.token); }, spoil);
    ok(r.ok === false && !r.cancelled && !!r.error && snapshot() === was && ran.length === 0 && check(r, a), name, show(r));
    if (undo) undo();
  };
  const changed = (r) => r.changed === true;
  await stop("the .json changed since the preview", "all", () => { writeFileSync(jsonPath, '{"sidebarSessions": true}'); }, (r, a) => changed(r) && a.state.asked.length === 0);
  await stop("the .jsonc changed since the preview", "all", () => { writeFileSync(jsoncPath, text(jsoncPath) + "\n"); }, changed);
  await stop("the .json is gone", "all", () => { rmSync(jsonPath); }, changed);
  await stop("developer_settings.json appeared", "all", () => { writeFileSync(devPath, "{}"); }, changed);
  await stop("the Jira file changed since the preview", "all", () => { writeFileSync(jiraPath, JSON.stringify({ ...JIRA, project: "CD" })); }, changed, undefined, { jira: JIRA });
  await stop("a syntax error in the .jsonc", "all", () => { writeFileSync(jsoncPath, '{"activeTheme": SECRET}'); }, (r) => /syntax error/.test(r.error) && /--reset-extra/.test(r.error) && !/SECRET/.test(r.error));
  await stop("another page's token", "features", (a, p) => { p.token = "0".repeat(32); }, changed);
  await stop("a write-protected .jsonc", "all", () => { chmodSync(jsoncPath, 0o444); }, (r) => /cannot be changed.*Nothing was changed\.$/.test(r.error));
  await stop("no room for the backup folder", "all", () => { writeFileSync(backupRoot, "a file"); }, (r) => /backup/.test(r.error));
  const full2 = (op, a) => { if (op === "openSync" && /extra-backups.*\.json$/.test(String(a[0]))) throw Object.assign(new Error("full"), { code: "ENOSPC" }); };
  await stop("the second file of the backup fails: the folder goes too", "all", () => { mkdirSync(backupRoot); }, (r) => /ENOSPC/.test(r.error) && folders().length === 0, full2);
  const alter = (op, a) => { if (op === "writeFileSync" && typeof a[0] === "number") a[1] = Buffer.from("half"); };
  await stop("a backup that reads back differently", "all", () => { mkdirSync(backupRoot); }, (r) => /backup/.test(r.error), alter);
  {
    files({ j: { sidebarSessions: true }, c: { themePicker: false } });
    const a = load(), ran = stubs(), p = await a.preview("all"), was = [text(jsonPath), text(jsoncPath)];
    let r;
    await watched(async () => { r = await a.apply("all", p.token); }, (op, x) => { if (op === "renameSync" && String(x[1]) === jsoncPath) throw new Error("no"); });
    ok(r.ok === false && existsSync(r.backupDir) && show([text(jsonPath), text(jsoncPath)]) === show(was) && ran.length === 0 && /No setting was changed\.$/.test(r.error) && !existsSync(jsoncPath + ".cdb-tmp"), "the .jsonc cannot be replaced: both files as they were", show(r));
    ok((await a.apply("all", p.token)).changed === true, "a preview is used up by a reset that failed, too");
    files({ j: { sidebarSessions: true } });
    const p2 = await a.preview("all");
    a.state.answer = () => { writeFileSync(jsonPath, '{"sidebarSessions": true, "late": 1}'); return Promise.resolve({ response: 1 }); };
    r = await a.apply("all", p2.token);
    ok(r.changed === true && json().late === 1 && json().sidebarSessions === true && folders().length === 0, "a change while the question was open", show(r));
    a.state.answer = 1;
    ok((await a.apply("all", p2.token)).changed === true, "that preview is used up");
    const p3 = await a.preview("all"), p4 = await a.preview("all");
    ok((await a.apply("all", p3.token)).changed === true && (await a.apply("all", p4.token)).ok === true && (await a.apply("all", p4.token)).changed === true, "only the latest preview counts, and once");
  }
  for (const [name, bad] of [["syntax error", '{"a": '], ["no object", "[]"]]) {
    files({ j: { sidebarSessions: true }, c: bad });
    const a = load(); stubs();
    const r = await a.preview("all");
    ok(r.ok === false && /claude-desktop-extra\.jsonc/.test(r.error) && /--reset-extra/.test(r.error), "preview of a broken .jsonc (" + name + ") names the file and the way out", show(r));
    for (const [prof, want] of [["work", "run claude-desktop --reset-extra --profile=work in a terminal"], ["a; id", "run claude-desktop --reset-extra in a terminal"], ["", "run claude-desktop --reset-extra in a terminal"]]) {
      process.env.CLAUDE_PROFILE = prof;
      const e = (await a.preview("all")).error;
      ok(e.includes(want) && !e.includes("a; id"), "profile " + show(prof) + ": the command is for that profile", e);
    }
    delete process.env.CLAUDE_PROFILE;
    files({ j: bad });
    ok(/claude-desktop-extra\.json /.test((await a.preview("all")).error), "and of a broken .json");
  }
  // A temp file left by a crash, or put there: never written through, never its mode.
  const victim = join(base, "victim");
  for (const [shape, plant] of [["a file 0644", (t) => { writeFileSync(t, "old"); chmodSync(t, 0o644); }], ["a file 0400", (t) => { writeFileSync(t, "old"); chmodSync(t, 0o400); }],
    ["a link", (t) => symlinkSync(victim, t)], ["a dangling link", (t) => symlinkSync(victim + "-none", t)]]) {
    writeFileSync(victim, "not ours");
    files({ c: '{"themePicker": false, "keep": 1}', dev: '{"allowDevTools": true, "other": 1}' });
    [jsoncPath, devPath].forEach((f) => { chmodSync(f, 0o600); plant(f + ".cdb-tmp"); });
    const modes = [];
    let r;
    await watched(async () => { r = (await run("features")).r; }, (op, x) => { if (![jsoncPath, devPath].some((f) => f + ".cdb-tmp" === String(x[0]))) return; if (op === "renameSync") modes.push(statSync(x[0]).mode & 0o777); if (op === "openSync") modes.push(x[1]); });
    ok(r.ok && !r.failed && text(victim) === "not ours" && !existsSync(victim + "-none") && [jsoncPath, devPath].every((f) => lstatSync(f).isFile() && (statSync(f).mode & 0o777) === 0o600 && !existsSync(f + ".cdb-tmp")) &&
      show([jsonc(), JSON.parse(text(devPath))]) === '[{"keep":1},{"other":1}]' && show(modes) === '["wx",384,"wx",384]', "stale temp, " + shape + ": a new private file takes its place", show([r.results, modes, text(victim)]));
  }
  // Links: dotfiles in another directory, and a target that must not be written.
  const dots = join(base, "dots");
  mkdirSync(dots, { recursive: true });
  const target = join(dots, "extra.jsonc");
  const link = () => { files({ j: {} }); rmSync(target, { force: true }); writeFileSync(target, '{\n  "themePicker": false // t\n}\n'); symlinkSync(target, jsoncPath); };
  link();
  let x = await run("features");
  ok(x.r.ok && lstatSync(jsoncPath).isSymbolicLink() && text(target) === "{\n   // t\n}\n" && show(readdirSync(dots)) === '["extra.jsonc"]', "a linked .jsonc stays a link, its target is rewritten in place", show(x.r));
  link(); chmodSync(target, 0o444);
  x = await run("features");
  ok(x.r.ok === false && /cannot be changed/.test(x.r.error) && lstatSync(jsoncPath).isSymbolicLink() && /themePicker/.test(text(target)) && folders().length === 0, "a link to a read-only file: refused, nothing written", show(x.r));
}

section("[9] setters missing, failing, waiting");
{
  files({ j: full(), jira: JIRA, dev: { allowDevTools: true } });
  const a = load();
  const p = await a.preview("all"), r = await a.apply("all", p.token), s = byLabel(r);
  ok(r.ok && !r.failed && (await a.preview("all")).entries.length === 0, "no other module loaded: every key is gone all the same", show(r.results.filter((x) => x.state === "failed")));
  ok(["Jira issue tracker", "Jira issue tracker: message template", "Your shortcuts", "Custom models", "Theme"].every((l) => s[l] && s[l].state === "restart" && s[l].reason), "and those say restart, not done", show(s.Theme));
  ok(JSON.parse(text(jiraPath)).template === undefined && show(JSON.parse(text(jiraPath)).queries) === show(JIRA.queries) && (statSync(jiraPath).mode & 0o777) === 0o600, "the template is cut from the Jira file, the rest stays, 0600");

  files({ j: { customShortcuts: { enabled: true, bindings: { voiceMode: { accelerator: "Ctrl+B" } }, holdKeys: { dictate: "F8" } }, activeTheme: "nord", jiraTracker: true } });
  const b = load(); stubs();
  globalThis.__cdbThemes.reload = () => { throw new Error("boom"); };
  globalThis.__cdbCustomShortcuts.reset = () => Promise.resolve({ ok: true, holdKeys: { asking: true }, said: "GNOME now asks." });
  const pb = await b.preview("all"), w = await b.apply("all", pb.token), sw = byLabel(w);
  ok(show(sw["Quick write keys"]) === show({ label: "Quick write keys", state: "waiting", reason: "GNOME now asks." }) && w.pending === true, "GNOME asks: waiting, with the module's sentence", show(w));
  ok(show(json()) === show({ customShortcuts: { holdKeys: { dictate: "F8" } } }), "the waiting keys stay stored, everything else is gone", text(jsonPath));
  ok(sw.Theme.state === "restart" && sw.Theme.reason === "boom" && sw["Jira issue tracker"].state === "done", "a throwing refresh costs only its own entry");

  files({ j: { customShortcuts: { bindings: { voiceMode: { accelerator: "Ctrl+B" } } } } });
  const c = load(); stubs();
  globalThis.__cdbCustomShortcuts.reset = () => ({ ok: true, holdKeys: { asking: true }, said: "GNOME now asks." });
  const pc = await c.preview("shortcuts"), rc = await c.apply("shortcuts", pc.token);
  ok(rc.pending === true && show(json()) === "{}", "keys changed in GNOME's window only: still pending");

  files({ j: { sidebarSessions: true, computerUseGlow: false }, c: { themePicker: false } });
  const d = load(); stubs();
  const pd = await d.preview("all");
  let rd;
  await watched(async () => { rd = await d.apply("all", pd.token); }, (op, x) => { if (op === "renameSync" && String(x[1]) === jsonPath) throw new Error("disk"); });
  const sd = byLabel(rd);
  ok(rd.ok && rd.failed === true && sd["Sessions in the sidebar"].state === "failed" && /disk/.test(sd["Sessions in the sidebar"].reason) && json().sidebarSessions === true, "a .json that cannot be written: failed, with the reason", show(rd));
  ok(!!rd.backupDir && existsSync(rd.backupDir), "and the backup is named");
  ok((await d.apply("all", pd.token)).busy !== true, "the next reset is not blocked");

  // Read back or not done: the .json turns unreadable after everything ran.
  files({ j: { activeTheme: "nord", sidebarSessions: true } });
  const f = load(); stubs();
  const pf = await f.preview("all"), realRead = nodeFs.readFileSync;
  globalThis.__cdbThemes.reload = () => {
    nodeFs.readFileSync = function (p, ...x) { if (String(p) === jsonPath) throw Object.assign(new Error("no"), { code: "EIO" }); return realRead.call(this, p, ...x); };
    return { ok: true };
  };
  let rf;
  try { rf = await f.apply("all", pf.token); } finally { nodeFs.readFileSync = realRead; }
  ok(rf.failed === true && states(rf) === '["failed"]', "a file that cannot be read back: failed, never done", show(rf));

  // developer_settings.json cannot be written while the rest is reset.
  files({ j: { sidebarSessions: true }, dev: { allowDevTools: true } });
  const g = load(); stubs();
  const pg = await g.preview("features");
  let rg;
  await watched(async () => { rg = await g.apply("features", pg.token); }, (op, x) => { if (op === "renameSync" && String(x[1]) === devPath) throw new Error("disk"); });
  const sg = byLabel(rg);
  ok(sg["Developer tools"].state === "failed" && /disk/.test(sg["Developer tools"].reason) && !/changed/.test(sg["Developer tools"].reason) && sg["Sessions in the sidebar"].state === "done", "a failed Developer tools step does not say that nothing was changed", show(rg));
  files({ j: { sidebarSessions: true }, dev: { allowDevTools: true } }); chmodSync(devPath, 0o444);
  const { r: rh } = await run("features");
  ok(byLabel(rh)["Developer tools"].state === "failed" && !/othing was changed|No setting/.test(byLabel(rh)["Developer tools"].reason), "nor when it is write-protected", show(rh));

  // A setter that never answers, and a scan that throws, do not block the next reset.
  files({ j: { activeTheme: "nord", customShortcuts: { bindings: { voiceMode: { accelerator: "Ctrl+B" } } } } });
  const h = load(); stubs();
  globalThis.__cdbCustomShortcuts.reset = () => new Promise(() => {});
  const ph = await h.preview("all"), realTimer = globalThis.setTimeout, waits = [];
  globalThis.setTimeout = (fn, ms, ...x) => { waits.push(ms); return realTimer(fn, ms === 10000 ? 5 : ms, ...x); };
  let hung;
  try { hung = await Promise.race([h.apply("all", ph.token), new Promise((x) => realTimer(() => x({ hangs: true }), 1500))]); } finally { globalThis.setTimeout = realTimer; }
  ok(!hung.hangs && byLabel(hung)["Your shortcuts"].state === "restart" && show(json()) === "{}" && waits.includes(10000), "a setter that never answers is given up after 10 s", show(hung));
  files({ j: { sidebarSessions: true } });
  const pi = await h.preview("all"), realGet = h.electron.app.getPath;
  h.electron.app.getPath = () => { throw new Error("no path"); };
  const ri = await h.apply("all", pi.token);
  h.electron.app.getPath = realGet;
  ok(ri.ok === false && (await h.apply("all", pi.token)).ok === true, "an exception on the way: refused, and the same token works afterwards", show(ri));

  // The shared .json writer behind every switch of this file.
  for (const m of [0o600, 0o640, 0o664]) {
    files({ j: { keep: 1 } }); chmodSync(jsonPath, m);
    await h.call("cdb-sidebar-sessions:set", true);
    ok((statSync(jsonPath).mode & 0o777) === m && json().sidebarSessions === true, "a switch keeps the .json's mode " + m.toString(8), (statSync(jsonPath).mode & 0o777).toString(8));
  }
  files({}); const mask = process.umask(0o022);
  await h.call("cdb-sidebar-sessions:set", true); process.umask(mask);
  ok((statSync(jsonPath).mode & 0o777) === 0o644, "a new .json gets the default mode");
}

section("[10] the real modules");
{
  const src = (...f) => f.map((x) => readFileSync(join(ROOT, "js", x), "utf8"));
  const env = { ...process.env };
  Object.assign(process.env, { XDG_SESSION_TYPE: "x11", XDG_CURRENT_DESKTOP: "XFCE" });
  delete process.env.WAYLAND_DISPLAY;
  const bound = new Map();
  const electron = { globalShortcut: { register: (k, f) => { bound.set(k, f); return true; }, unregister: (k) => { bound.delete(k); }, isRegistered: (k) => bound.has(k) },
    webContents: { getAllWebContents: () => [] } };
  files({ j: { keep: 1, customShortcuts: { enabled: true, bindings: { voiceMode: { accelerator: "Ctrl+Shift+V", scope: "global" } }, holdKeys: { dictate: "F8" } } } });
  const a = load({ after: src("custom_shortcuts_main.js"), electron });
  ok(typeof (globalThis.__cdbCustomShortcuts || {}).reset === "function", "custom_shortcuts_main.js exports its reset");
  await new Promise((r) => setTimeout(r, 50)); // the module waits for the app
  await globalThis.__cdbCustomShortcuts._syncGlobalShortcuts();
  const had = bound.size;
  const p = await a.preview("shortcuts"), r = await a.apply("shortcuts", p.token);
  ok(had === 1 && bound.size === 0, "the global key is released at once", had + " -> " + bound.size);
  ok(r.ok && states(r) === '["done"]' && r.results.length === 3 && show(json()) === '{"keep":1}', "shortcuts, hold keys and the switch: done and absent", show(r) + text(jsonPath));

  // A key written by hand as plain text is listed and removed like any other.
  files({ j: { keep: 1, customShortcuts: { bindings: { readAloud: "Ctrl+Alt+R" } } } });
  const sp = await a.preview("shortcuts"), sr = await a.apply("shortcuts", sp.token);
  ok(byLabel(sp)["Your shortcuts"] && sr.ok && show(json()) === '{"keep":1}', "a plain-text binding is listed and removed", show(sr) + text(jsonPath));

  files({ j: { jiraTracker: true, keep: 1 }, jira: JIRA });
  writeFileSync(join(userData, "cdb-jira-credentials.json"), '{"site":"https://a.atlassian.net","email":"a@b.cc","tokenEnc":"eA=="}');
  const jiraSrc = src("jira_tracker_adf.js", "jira_tracker_client.js", "jira_tracker_store.js", "jira_tracker_prompt.js", "jira_tracker_send.js", "jira_tracker_view.js", "jira_tracker_main.js");
  const b = load({ after: jiraSrc, electron: { ...electron, safeStorage: {}, nativeTheme: { on() {} }, WebContentsView: class {}, session: { fromPartition: () => ({}) } } });
  ok(typeof globalThis.__cdbJiraPrefSet === "function", "jira_tracker_main.js exports its setter");
  const pj = await b.preview("features"), rj = await b.apply("features", pj.token), state = JSON.parse(text(jiraPath));
  ok(rj.ok && states(rj) === '["done"]' && rj.results.length === 2 && show(json()) === '{"keep":1}', "Jira switch and template: done", show(rj));
  ok(state.template === "" && show(state.queries) === show(JIRA.queries) && state.project === "AB" && /eA==/.test(text(join(userData, "cdb-jira-credentials.json"))), "saved queries, project and credentials stay");
  ok(JSON.parse(text(join(rj.backupDir, "cdb-jira-state.json"))).template === JIRA.template && !existsSync(join(rj.backupDir, "cdb-jira-credentials.json")), "the template is in the backup, the credentials are not copied");
  ok((await b.preview("features")).entries.length === 0, "the empty template the tracker writes is not a value");

  files({ j: { customModels: full().customModels } });
  mkdirSync(join(userData, "custom-models")); writeFileSync(join(userData, "custom-models", "secrets.json"), '{"ds":"KEY"}');
  const c = load({ after: src("custom_models_main.js"), electron });
  const cfg = () => globalThis.__cdbCustomModels.readConfig();
  const was = cfg();
  const pm = await c.preview("models"), rm = await c.apply("models", pm.token), now = cfg();
  ok(was.enabled === true && was.announce === false && rm.ok && rm.results.length === 7 && states(rm) === '["done"]', "models: seven values", show(rm));
  ok(now.enabled === false && now.announce === true && now.preferRemoteControl === false && !now.subagentModel && show(now.surfaces) !== show(was.surfaces) && now.providers.length === 1, "the module reads its defaults and still has the provider");
  ok(text(join(userData, "custom-models", "secrets.json")) === '{"ds":"KEY"}', "the key file is not touched");

  // What a reset keeps is kept to the byte, also text that looks like a trailing comma:
  // the tracker and custom models write the same .json with readers of their own.
  const TEXT = 'Lists end in ,] or ,} here, "q",] and // or /* ,} */ \\', kept = { myNote: TEXT, deep: { list: [TEXT, "a,]"] } };
  const provider = { id: "ds", baseUrl: "https://x//y", apiKey: "k,]", note: TEXT, models: [{ id: "m", name: "M", description: TEXT }] };
  const body = { ...kept, codeSessionInstructions: TEXT, jiraTracker: true, sidebarSessions: true, activeTheme: "mario", computerUseGlow: false,
    customModels: { enabled: true, announce: false, webSearch: "m", providers: [provider] } };
  const raw = "// mine ,]\r\n" + JSON.stringify(body, null, 2).replace(/\n\}$/, ",\n}\n");
  for (const kind of ["features", "models", "all"]) {
    files({ j: raw, jira: JIRA });
    writeFileSync(join(userData, "cdb-jira-credentials.json"), '{"site":"https://a.atlassian.net","email":"a@b.cc","tokenEnc":"eA=="}');
    const d = load({ after: [...src("custom_models_main.js", "custom_shortcuts_main.js"), ...jiraSrc], electron: { ...electron, safeStorage: {}, nativeTheme: { on() {} }, WebContentsView: class {}, session: { fromPartition: () => ({}) } } });
    globalThis.__cdbThemes = { reload: () => ({ ok: true }), list: () => [], active: () => "" };
    const pk = await d.preview(kind), rk = await d.apply(kind, pk.token), left = json(), jira = kind !== "models";
    ok(rk.ok && !rk.failed && show({ myNote: left.myNote, deep: left.deep }) === show(kept) && show(left.customModels.providers) === show([provider]), kind + ": the kept texts are as they were, to the byte", show(rk) + text(jsonPath));
    ok(("jiraTracker" in left) !== jira && (kind === "models" ? left.codeSessionInstructions === TEXT && left.customModels.announce === undefined : !("codeSessionInstructions" in left)), "  and what is in scope is gone, nothing else", show(Object.keys(left)));
    ok(text(join(rk.backupDir || "/none", "claude-desktop-extra.json")) === raw, "  the backup is the original file, byte for byte");
  }
  Object.keys(process.env).forEach((k) => { if (!(k in env)) delete process.env[k]; });
  Object.assign(process.env, env);
}

section("[10b] something to reset that no file shows");
{
  const KEYS = "Quick write keys";
  // resettable: what the module answers before and after its reset.
  const arrange = (resettable, reset) => {
    const a = load(), ran = stubs();
    let calls = 0;
    globalThis.__cdbCustomShortcuts.reset = () => { calls++; return reset ? reset() : { ok: true, holdKeys: null }; };
    if (resettable) globalThis.__cdbCustomShortcuts.resettable = () => resettable(calls);
    return { a, ran, calls: () => calls };
  };
  files({});
  let t = arrange((n) => n === 0);
  let p = await t.a.preview("shortcuts");
  ok(p.ok && p.nothing === false && show(p.entries) === show([{ label: KEYS, files: [], byHand: false, restart: false, atDefault: false, alsoOn: [] }]) && p.backupDir === "", "no file at all, the module has something: listed, no backup", show(p));
  t.a.state.answer = 0;
  ok((await t.a.apply("shortcuts", p.token)).cancelled === true && t.calls() === 0, "Cancel: the module is not called");
  t.a.state.answer = 1;
  let r = await t.a.apply("shortcuts", p.token);
  ok(r.ok && t.calls() === 1 && show(r.results) === show([{ label: KEYS, state: "done" }]) && r.backupDir === "" && folders().length === 0 && t.a.state.asked.pop().detail.includes(KEYS), "after the question its reset runs once: done", show(r));
  ok((await t.a.preview("shortcuts")).nothing === true && (await t.a.preview("features")).nothing === true, "then nothing is left, and Community never lists it");
  ok(((t = arrange((n) => n === 0)), (await t.a.preview("all")).entries.length === 1), "all lists it too");

  const outcome = async (resettable, reset) => { const x = arrange(resettable, reset), q = await x.a.preview("shortcuts"); return { q, r: await x.a.apply("shortcuts", q.token) }; };
  let o = await outcome((n) => n === 0, () => ({ ok: true, holdKeys: { asking: true }, said: "GNOME now asks." }));
  ok(o.r.pending === true && show(o.r.results) === show([{ label: KEYS, state: "waiting", reason: "GNOME now asks." }]), "GNOME asks: waiting", show(o.r));
  o = await outcome(() => true, () => ({ ok: false, error: "no helper" }));
  ok(o.r.failed === true && show(o.r.results) === show([{ label: KEYS, state: "failed", reason: "no helper" }]), "the module refuses: failed with its reason", show(o.r));
  o = await outcome(() => true);
  ok(o.r.failed === true && /still set/.test(o.r.results[0].reason), "it is still there afterwards: failed, not done", show(o.r));
  for (const [name, probe] of [["false", () => false], ["absent", null], ["not a boolean", () => "yes"], ["throwing", () => { throw new Error("x"); }]]) {
    o = await outcome(probe);
    ok(o.q.ok && o.q.nothing === true && o.q.entries.length === 0, "probe " + name + ": nothing to reset", show(o.q));
  }
  t = arrange((n) => n === 0); p = await t.a.preview("shortcuts");
  globalThis.__cdbCustomShortcuts.resettable = () => false;
  ok((await t.a.apply("shortcuts", p.token)).changed === true && t.calls() === 0, "gone since the preview: preview again");
  files({ j: { customShortcuts: { holdKeys: { dictate: "F8" } } } });
  t = arrange((n) => n === 0); p = await t.a.preview("shortcuts"); r = await t.a.apply("shortcuts", p.token);
  ok(p.entries.length === 1 && p.entries[0].files.length === 1 && !!r.backupDir && states(r) === '["done"]' && show(json()) === "{}", "stored as well: one entry, with a backup", show(r));
  files({ j: '{\n  // note\n  "keep": 1\n}' });
  t = arrange((n) => n === 0);
  ok(!!(await t.a.preview("shortcuts")).backupDir, "a .json with comments, which the module's writer drops: backed up");

  // The real module with a GNOME that holds a key of its own.
  const roles = (dictate) => ({ dictate: { key: dictate, label: dictate, source: "desktop", bound: true, code: "" }, talk: { key: "F9", label: "F9", source: "desktop", bound: true, code: "" }, card: { key: "F7", label: "F7", source: "desktop", bound: true, code: "" } });
  let key = "F10", asking = false, wishes = [];
  const env = { ...process.env };
  Object.assign(process.env, { XDG_SESSION_TYPE: "x11", XDG_CURRENT_DESKTOP: "GNOME" });
  files({});
  const g = load({ after: [readFileSync(join(ROOT, "js", "custom_shortcuts_main.js"), "utf8")], electron: { webContents: { getAllWebContents: () => [] }, globalShortcut: { register: () => true, unregister() {}, isRegistered: () => false } } });
  globalThis.__cdbQuickWrite = {
    status: () => ({ wayland: true, provided: true, active: true, started: true, usable: true, desktop: "gnome", desktopKey: "gnome", caps: { notes: [] },
      holdKeys: { classes: { function: "taken", chord: "taken" }, confirm: true, asking, defaults: { dictate: "F8", talk: "F9", card: "F7" }, roles: roles(key) } }),
    applyHoldKeys: (wish) => { wishes.push(wish); asking = !!wish; return new Promise(() => {}); }, pauseKeys: () => Promise.resolve(), lookHoldKeys: () => Promise.resolve()
  };
  const pg = await g.preview("shortcuts"), rg = await g.apply("shortcuts", pg.token);
  ok(pg.nothing === false && pg.entries.length === 1 && show(wishes) === '[{"dictate":"F8"}]' && states(rg) === '["waiting"]' && /asks/.test(rg.results[0].reason), "real module, GNOME has F10: listed, GNOME is asked for the default, waiting", show([pg.entries, wishes, rg.results]));
  ok((await g.preview("shortcuts")).nothing === true, "while GNOME asks nothing more is offered");
  asking = false; key = "F8";
  files({});
  const n = load({ after: [readFileSync(join(ROOT, "js", "custom_shortcuts_main.js"), "utf8")], electron: { webContents: { getAllWebContents: () => [] }, globalShortcut: { register: () => true, unregister() {}, isRegistered: () => false } } });
  globalThis.__cdbQuickWrite = { status: () => ({ wayland: true, provided: true, active: true, started: true, usable: true, desktop: "gnome", desktopKey: "gnome", caps: { notes: [] },
    holdKeys: { classes: { function: "taken", chord: "taken" }, confirm: true, asking: false, defaults: { dictate: "F8", talk: "F9", card: "F7" }, roles: roles("F8") } }),
    applyHoldKeys: () => Promise.resolve("applied"), pauseKeys: () => Promise.resolve(), lookHoldKeys: () => Promise.resolve() };
  ok((await n.preview("shortcuts")).nothing === true, "real module, defaults everywhere: nothing");
  await n.call("cdb-shortcuts:hold-bind", "dictate", "F6");
  const pd = await n.preview("shortcuts"), rd = await n.apply("shortcuts", pd.token);
  ok(pd.entries.length === 1 && !json().customShortcuts && states(rd) === '["done"]' && (await n.preview("shortcuts")).nothing === true, "real module, a key recorded but not applied: listed, dropped, done", show([pd.entries, rd.results]));
  Object.keys(process.env).forEach((k) => { if (!(k in env)) delete process.env[k]; });
  Object.assign(process.env, env);
}

section("[11] win32: the Models page only");
{
  files({ j: full(), c: '{\r\n\t"customModels": {"announce": false},\r\n\t"themePicker": false\r\n}\r\n' });
  const a = load({ platform: "win32" }); stubs();
  try {
    for (const k of ["themes", "features", "cu", "shortcuts", "flags"]) ok((await a.preview(k)).error === "unknown page", k + " is refused");
    for (const k of ["models", "all"]) {
      files({ j: full(), c: '{\r\n\t"customModels": {"announce": false},\r\n\t"themePicker": false\r\n}\r\n' });
      const p = await a.preview(k), r = await a.apply(k, p.token), j = json();
      ok(r.ok && !r.failed && r.results.length === 7 && show(Object.keys(j.customModels)) === '["providers"]' && existsSync(r.backupDir), k + ": the seven model values, with a backup", show(r));
      ok(j.activeTheme === "nord" && j.customShortcuts.enabled === true && text(jsoncPath) === '{\r\n\t"customModels": {},\r\n\t"themePicker": false\r\n}\r\n' && p.kept.every((x) => !/TPM|Jira/.test(x)), k + ": the Linux keys stay");
    }
    files({ c: "{" });
    ok(!/--reset-extra/.test((await a.preview("all")).error), "no Linux command in the advice");
  } finally { setPlatform(null); }
}

section("[12] the page's call through the real bridge");
{
  let api = null, sent = [];
  const a = load(), ran = stubs();
  const ctx = vm.createContext({ console, require: () => ({
    contextBridge: { exposeInMainWorld: (_n, x) => { api = x; } },
    ipcRenderer: { invoke: async (ch, ...args) => { sent.push([ch, ...args]); return structuredClone(await a.handlers[ch](a.state.ev, ...structuredClone(args))); } }
  }) });
  vm.runInContext(readFileSync(join(ROOT, "js", "extra_settings_bridge.js"), "utf8"), ctx);
  files({ j: { sidebarSessions: true, activeTheme: "nord" }, c: '{\n  "themePicker": false\n}\n' });
  if (!api.resetPreview) { api = { ...api, resetPreview: missing, resetApply: missing }; }
  const p = await api.resetPreview("features"), r = await api.resetApply("features", p.token);
  ok(r.ok && show(r.results.map((x) => x.label)) === '["Sessions in the sidebar","Theme picker"]' && show(json()) === '{"activeTheme":"nord"}' && ran.length === 0 && a.state.asked.length === 1, "preview, question, reset", show(r));
  sent = [];
  const bad = [await api.resetPreview("deploy"), await api.resetPreview({ kind: "all" }), await api.resetApply("all", "x"), await api.resetApply("nope", p.token || "")];
  ok(bad.every((x) => x.ok === false) && sent.length === 0, "a bad page or token never leaves the bridge", show(sent));
  const rev = {};
  for (const [name, dir] of [["themes-dir", "themes.d"], ["custom-models-dir", "custom-models"]]) {
    mkdirSync(join(userData, dir));
    rev[name] = await api.reveal(name, "folder");
    ok(rev[name].ok && a.state.opened === join(userData, dir) && rev[name].mode === "folder", "reveal " + name, show(rev[name]));
  }
  const f = await api.reveal("config-jsonc");
  ok(f.ok && f.mode === "file" && a.state.opened === jsoncPath, "reveal without \"folder\" opens the file itself", show(f));
}

finish();
