#!/usr/bin/env node
/*
 * test-chat-settings.mjs - the main side of the "Chat" rows on the Community page
 * (issue #351), with the real chat page kit and the real feature modules around it.
 *
 *   1. the switches and the preset store in js/extra_settings_main.js: off = no key,
 *      the .jsonc wins, open pages hear of every change, nothing is lost on the way
 *   2. globalThis.__cdbAutoReadToggle() in js/auto_read_aloud_main.js, also through
 *      js/custom_shortcuts_main.js
 *   3. settings row, toggle and kit read the same two files the same way
 *   4. a preset text survives every other writer of the same file, and a reset
 *   5. one mutant per guard; each must fail its named check
 *
 * The page half and the bridge are in core/test-extra-settings-dom.mjs, the reset in
 * core/test-extra-reset-main.mjs.
 *
 * Usage: node scripts/tests/community/test-chat-settings.mjs
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { checkSettingsWriter } from "../lib/settings-writer.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const nodeRequire = createRequire(import.meta.url);
const base = mkdtempSync(join(tmpdir(), "cdb-chat-settings-"));
process.on("exit", () => rmSync(base, { recursive: true, force: true }));
let pass = 0, fail = 0;
// While a mutant runs, `failed` collects the labels instead.
let failed = null;
const ok = (c, n, extra) => {
  if (failed) { if (!c) failed.push(n); return; }
  if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log("  FAIL " + n + (extra === undefined ? "" : " -> " + extra)); }
};
const show = (v) => JSON.stringify(v);
const SRC = {};
const source = (name) => SRC[name] || readFileSync(join(ROOT, "js", name + ".js"), "utf8");
const MODULES = ["sender_guard", "chat_page_kit_main", "auto_read_aloud_main", "chat_export_main", "prefs_presets_main", "extra_settings_main"];

// One start of the app with one open chat page.
function boot({ dir = mkdtempSync(join(base, "ud-")), json, jsonc, platform = "linux", modules = MODULES } = {}) {
  const handlers = {}, ran = [], diags = [], win = { isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, webContents: {}, contentView: { children: [] } };
  const wc = { isDestroyed: () => false, on: () => {}, mainFrame: { url: "https://claude.ai/new", executeJavaScript: (s) => { ran.push(s); return Promise.resolve("same"); } },
    insertCSS: () => Promise.resolve("k"), removeInsertedCSS: () => Promise.resolve() };
  const electron = { app: { getPath: () => dir, on: () => {}, once: () => {}, whenReady: () => Promise.resolve() }, ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } },
    webContents: { getAllWebContents: () => [wc], fromId: () => null }, BrowserWindow: { fromWebContents: () => win, getAllWindows: () => [win] },
    dialog: { showMessageBox: () => Promise.resolve({ response: 1 }) }, nativeTheme: { on: () => {} }, safeStorage: {}, WebContentsView: class {}, session: { fromPartition: () => ({}) },
    globalShortcut: { register: () => true, unregister: () => {}, isRegistered: () => false }, shell: {}, nativeImage: {}, screen: { on: () => {} } };
  const sb = { require: (m) => (m === "electron" ? electron : nodeRequire(m)), process: { platform, env: {}, pid: process.pid, uptime: () => 1, on: () => {}, getuid: () => process.getuid() }, console: { log() {}, warn() {}, error() {} },
    setTimeout: () => 0, clearTimeout: () => {}, Buffer, URL };
  sb.globalThis = sb;
  sb.__cdbDiag = (l) => diags.push(String(l));
  const ctx = vm.createContext(sb);
  modules.forEach((f) => vm.runInContext(source(f), ctx));
  const put = (name, text) => { const p = join(dir, "claude-desktop-extra." + name); if (text === null) rmSync(p, { force: true }); else writeFileSync(p, typeof text === "string" ? text : show(text)); };
  if (json !== undefined) put("json", json);
  if (jsonc !== undefined) put("jsonc", jsonc);
  const path = join(dir, "claude-desktop-extra.json");
  const text = () => (existsSync(path) ? readFileSync(path, "utf8") : null);
  const ev = { sender: { getURL: () => "https://claude.ai/settings", isDestroyed: () => false }, senderFrame: { parent: null } };
  const call = async (ch, ...a) => (handlers[ch] ? handlers[ch](ev, ...a) : { ok: false, error: "no handler " + ch });
  // The last thing the open page was told about a feature: its options, null, or nothing.
  const told = (id) => { const s = ran.filter((x) => x.includes('k.apply("' + id + '", ')).at(-1); return s ? s.slice(s.lastIndexOf('k.apply("' + id + '", ')).replace(/^k\.apply\("[a-z-]+", ([\s\S]*?)\)(?:;| :)[\s\S]*$/, "$1") : undefined; };
  return { sb, dir, ran, diags, put, text, call, told, handlers, ev, file: () => JSON.parse(text() || "{}"), toggle: () => (sb.__cdbAutoReadToggle ? sb.__cdbAutoReadToggle() : Promise.resolve({ ok: false, reason: "no toggle" })) };
}

// The page is told only a number that goes up with every change of the preset list; the menu
// asks for the list itself (cdb-prefs-presets:read). 0 = not told, or told something else.
const rev = (t) => Number((/^\{"rev":([1-9]\d*)\}$/.exec(t.told("prefs-presets") || "") || [])[1] || 0);

async function switches() {
  for (const [ch, key, id] of [["cdb-auto-read", "autoReadAloud", "auto-read"], ["cdb-chat-export", "chatExport", "chat-export"], ["cdb-prefs-presets", "preferencePresets", "prefs-presets"]]) {
    const on = (v) => (key === "preferencePresets" ? show(v) === '{"enabled":true}' : v === true);
    let t = boot({ json: { keepMe: { a: 1 } } }), r = await t.call(ch + ":read");
    ok(r.ok === true && r.enabled === false && r.lockedByJsonc === null && t.text() === '{"keepMe":{"a":1}}' && t.ran.length === 0, key + ": off without the key, reading writes nothing", show(r));
    r = await t.call(ch + ":set", true);
    ok(r.ok === true && r.enabled === true && on(t.file()[key]) && show(t.file().keepMe) === '{"a":1}' && (await t.call(ch + ":read")).enabled === true, key + ": on is stored, other keys stay", t.text());
    ok(/^\{/.test(t.told(id) || ""), key + ": the open page starts it at once", t.told(id));
    r = await t.call(ch + ":set", false);
    ok(r.ok === true && r.enabled === false && show(t.file()) === '{"keepMe":{"a":1}}' && t.told(id) === "null", key + ": off removes the key and stops it in the page", t.text() + " " + t.told(id));
    for (const bad of ["yes", 1, null, undefined, {}]) ok((await t.call(ch + ":set", bad)).ok === false && show(t.file()) === '{"keepMe":{"a":1}}', key + ": set(" + show(bad) + ") is refused");
    t = boot({ json: {}, jsonc: "// mine\n" + show({ [key]: key === "preferencePresets" ? { enabled: true } : true }).replace(/\}$/, ",}") });
    r = await t.call(ch + ":read");
    const s = await t.call(ch + ":set", false);
    ok(r.enabled === true && r.lockedByJsonc === true && s.ok === false && s.lockedByJsonc === true && t.text() === "{}" && t.ran.length === 0, key + ": the .jsonc wins, locks and is not written against", show([r.enabled, s.error]));
    t = boot({ json: "{ broken" });
    r = await t.call(ch + ":set", true);
    ok(r.ok === false && t.text() === "{ broken" && t.ran.length === 0, key + ": a broken file is left alone", show(r));
    t = boot({ json: {}, platform: "win32" });
    const all = await Promise.all([t.call(ch + ":read"), t.call(ch + ":set", true)]);
    ok(all.every((x) => x.ok === false && /Linux only/.test(x.error)) && t.text() === "{}" && t.sb.__cdbAutoReadToggle === undefined, key + ": win32 answers Linux only");
    t = boot({ json: {} }); t.ev.sender.getURL = () => "https://evil.example/";
    ok((await t.call(ch + ":set", true)).ok === false && t.text() === "{}", key + ": a foreign sender is refused");
  }
}

async function presets() {
  const P = "cdb-prefs-presets:";
  // As the page does it: with the text it shows for the preset.
  const shownText = async (t, name) => ((await t.call(P + "read")).presets || []).find((p) => p.name === name)?.text ?? "";
  const save = async (t, was, name, text) => t.call(P + "save", { was, wasText: await shownText(t, was), name, text });
  const del = async (t, name) => t.call(P + "delete", name, await shownText(t, name));
  const stored = (t) => (t.file().preferencePresets || {}).presets;
  const MESSY = { enabled: true, note: "mine", presets: [{ name: "half" }, { name: " A ", text: "a", color: "red" }, 7, { name: "A", text: "twice" }, { name: "B", text: "b" }, { name: "x".repeat(81), text: "long" }] };
  let t = boot({ json: { keepMe: 1, preferencePresets: MESSY } }), r = await t.call(P + "read");
  ok(show(r.presets) === '[{"name":"A","text":"a"},{"name":"B","text":"b"}]' && r.leftOut === 4 && r.enabled === true && show(r.max) === '{"presets":50,"name":80,"text":32768,"total":262144}', "read: the usable presets, the others counted", show(r));
  const first = (await t.call(P + "set", true), rev(t));
  r = await save(t, "A", " A2 ", "new");
  const want = structuredClone(MESSY.presets);
  want[1] = { name: "A2", text: "new", color: "red" };
  ok(r.ok === true && show(stored(t)) === show(want) && t.file().preferencePresets.note === "mine", "a change touches its own entry only; what the feature leaves out stays in the file", show(stored(t)));
  ok(first > 0 && rev(t) > first && show((await t.call(P + "read")).presets) === show(r.presets), "the open page is told that the list changed, not what is in it, and reads the new one", t.told("prefs-presets"));
  // Renaming freed the name A, so the entry that was left out for it counts now.
  ok(show(r.presets.map((p) => p.name)) === '["A2","A","B"]' && show(JSON.parse(show(t.sb.__cdbPageFeature.read("preferencePresets"))).presets) === show(want), "and the answer is what the kit reads");
  r = await del(t, "B");
  want.splice(4, 1);
  ok(r.ok === true && show(stored(t)) === show(want), "delete takes that one entry", show(stored(t)));
  const was = t.text();
  for (const [name, args, re] of [["a used name", ["A2", "A", "x"], /used twice/], ["a used name, new", ["", "A2", "x"], /used twice/], ["no name", ["", "  ", "x"], /needs a name/],
    ["81 characters", ["", "\u{1F600}".repeat(81), "x"], /at most 80 characters/], ["a text over the limit", ["", "n", "\u{1F600}".repeat(32769)], /at most 32768 characters/], ["a preset that is gone", ["zzz", "n", "x"], /no longer in the file/],
    ["no text", ["", "n", null], /must be text/], ["no old name", [undefined, "n", "x"], /name the preset to change/]]) {
    r = await save(t, ...args);
    ok(r.ok === false && re.test(r.error) && t.text() === was, "refused, nothing written: " + name, show(r).slice(0, 200));
  }
  for (const bad of [null, "x", [1]]) ok((await t.call(P + "save", bad)).ok === false && (await t.call(P + "delete", bad === "x" ? "zzz" : bad, "x")).ok === false && (await t.call(P + "delete", "A2", bad === "x" ? undefined : bad)).ok === false && t.text() === was, "refused: " + show(bad));
  r = await save(t, "", "\u{1F600}".repeat(80), "\u{1F600}".repeat(32768));
  ok(r.ok === true && r.presets.length === 3 && r.presets.at(-1).text.length === 65536, "both limits count characters, not units", r.error);

  t = boot({ json: {} });
  r = await save(t, "", "Empty", "");
  ok(r.ok === true && show(t.file()) === '{"preferencePresets":{"presets":[{"name":"Empty","text":""}]}}' && r.enabled === false && t.told("prefs-presets") === undefined, "a preset can be made while the switch is off, and an empty text is a text; no page is told", t.text());
  await t.call(P + "set", true); await t.call(P + "set", false);
  ok(show(t.file()) === '{"preferencePresets":{"presets":[{"name":"Empty","text":""}]}}', "off keeps the presets");
  await del(t, "Empty");
  ok(show(t.file()) === "{}", "the last one gone leaves no key");

  t = boot({ json: { preferencePresets: { presets: Array.from({ length: 50 }, (_, i) => ({ name: "p" + i, text: "" })) } } });
  r = await save(t, "", "one more", "x");
  ok(r.ok === false && /at most 50 presets/.test(r.error) && stored(t).length === 50 && (await save(t, "p49", "last", "x")).ok === true, "50 at most; the 50th can still be changed", show(r.error));
  for (const odd of ["text", [], 5, null, { presets: "x" }, { presets: {} }]) {
    t = boot({ json: { preferencePresets: odd } });
    const all = [await t.call(P + "read"), await save(t, "", "n", "x"), await t.call(P + "set", true), await t.call(P + "delete", "n", "x")];
    ok(all[0].ok === true && all[0].presets.length === 0 && /unknown form/.test(all[0].problem) && all.slice(1).every((x) => x.ok === false && x.error === all[0].problem) && show(t.file().preferencePresets) === show(odd), "an unknown form is not overwritten: " + show(odd), show(all));
  }
  t = boot({ json: { preferencePresets: { presets: [{ name: "J", text: "j" }] } }, jsonc: { preferencePresets: { presets: [{ name: "C", text: "c" }] } } });
  r = await t.call(P + "read");
  const locked = [await save(t, "C", "n", "x"), await del(t, "C"), await save(t, "", "n", "x")];
  ok(show(r.presets) === '[{"name":"C","text":"c"}]' && r.lockedByJsonc === true && locked.every((x) => x.ok === false && x.lockedByJsonc === true && /is set in claude-desktop-extra\.jsonc/.test(x.error)) && stored(t)[0].name === "J", "presets in the .jsonc: shown, not changeable here");

  // Random lists: a change and a deletion hit the entry the page showed, and nothing else.
  const names = ["a", " a ", "b", "", "  ", 5, null, "x".repeat(80), "x".repeat(81), "\u{1F600}".repeat(81), "__proto__"], texts = ["", "t", 5, undefined, "y".repeat(32768), "y".repeat(32769)];
  let seed = 351, bad = "", rows = 0, told = "";
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  t = boot({ json: {} });
  const pp = t.sb.__cdbPrefsPresets, one = (e) => pp.check(vm.runInContext("(" + show([e]) + ")", t.sb)).ok;
  for (let i = 0; i < 200 && !bad; i++) {
    const list = JSON.parse(show(Array.from({ length: i % 9 === 0 ? 70 : rnd(9) }, (_, n) => (rnd(12) === 0 ? [null, 3, [], "s"][rnd(4)] : { name: i % 9 === 0 ? "n" + n : names[rnd(names.length)], text: texts[rnd(i % 9 === 0 ? 2 : texts.length)] }))));
    t.put("json", { preferencePresets: { enabled: true, presets: list } });
    const page = (await t.call(P + "read")).presets;
    if (!page.length) continue;
    rows++;
    const before = rev(t), { name } = page[rnd(page.length)], at = list.findIndex((e) => one(e) && e.name.trim() === name), change = i % 2 === 0;
    r = change ? await save(t, name, "zz", "new") : await del(t, name);
    if (change) list[at] = { ...list[at], name: "zz", text: "new" }; else list.splice(at, 1);
    if (!r.ok || show(stored(t) || []) !== show(list) || (rev(t) > before) !== (show(r.presets) !== told) || !rev(t) || show((await t.call(P + "read")).presets) !== show(r.presets)) bad = show([name, at, change, list, stored(t)]).slice(0, 300);
    told = show(r.presets);
  }
  ok(!bad && rows > 90, "random lists: the entry the page showed is changed or deleted, no other (" + rows + ")", bad);

  t = boot({ json: { preferencePresets: { presets: [{ name: "A", text: "a" }] } } });
  const real = t.sb.__cdbPrefsPresets;
  t.sb.__cdbPrefsPresets = { ...real, read: () => ({ enabled: false, presets: [{ name: "Z", text: "z" }], leftOut: 0, problem: null }) };
  r = await save(t, "Z", "Y", "y");
  ok(r.ok === false && r.changed === true && /file was changed elsewhere/.test(r.error) && stored(t)[0].name === "A", "the file changed between two reads: refused", show(r));

  t = boot({ json: { preferencePresets: { enabled: true, presets: [] } }, modules: MODULES.filter((m) => m !== "prefs_presets_main") });
  const gone = [await t.call(P + "read"), await t.call(P + "set", false), await save(t, "", "n", "x"), await t.call(P + "delete", "n", "x")];
  ok(gone.every((x) => x.ok === false && /not in this build/.test(x.error)) && t.file().preferencePresets.enabled === true, "without the feature's module: refused, nothing written");
}

async function stale() {
  const P = "cdb-prefs-presets:", A = (text) => ({ preferencePresets: { enabled: true, presets: [{ name: "A", text }, { name: "B", text: "b" }] } });
  const list = (t) => show((t.file().preferencePresets || {}).presets);
  // The page shows an older text.
  let t = boot({ json: A("newer") }), was = t.text(), r = await t.call(P + "save", { was: "A", wasText: "older", name: "A", text: "mine" });
  ok(r.ok === false && r.changed === true && /changed elsewhere/.test(r.error) && show(r.presets) === list(t) && t.text() === was, "a save from an older list is refused, the answer has the list of now", show(r));
  r = await t.call(P + "save", { was: "A", wasText: "older", name: "A9", text: "newer" });
  ok(r.ok === false && r.changed === true && t.text() === was, "a rename too", show(r));
  r = await t.call(P + "delete", "A", "older");
  ok(r.ok === false && r.changed === true && show(r.presets) === list(t) && t.text() === was, "a deletion too", show(r));
  r = await t.call(P + "delete", "gone", "x");
  ok(r.ok === false && r.changed === true && /no longer in the file/.test(r.error) && Array.isArray(r.presets), "a preset that is gone counts as changed", show(r));
  r = await t.call(P + "save", { was: "A", name: "A", text: "mine" });
  ok(r.ok === false && t.text() === was && /and its text/.test(r.error), "without the shown text nothing is replaced", show(r));
  r = await t.call(P + "save", { was: "A", wasText: "newer", name: "A", text: "mine" });
  ok(r.ok === true && list(t) === '[{"name":"A","text":"mine"},{"name":"B","text":"b"}]', "with the text of now it is saved");

  // Somebody saves the file before the n-th time it is read.
  const fs = nodeRequire("fs"), real = fs.readFileSync;
  for (const [what, args] of [["save", [P + "save", { was: "A", wasText: "a", name: "A", text: "mine" }]], ["new", [P + "save", { was: "", name: "C", text: "c" }]], ["delete", [P + "delete", "A", "a"]], ["switch", [P + "set", false]]]) {
    const lost = [];
    let refused = 0, reads = 0;
    for (let n = 1; n <= 12; n++) {
      t = boot({ json: A("a") });
      const theirs = { preferencePresets: { enabled: true, presets: [{ name: "A", text: "a" }, { name: "B", text: "b" }, { name: "NEW", text: "n" }] }, other: 1 };
      let k = 0;
      fs.readFileSync = function (p, ...x) {
        if (String(p) === join(t.dir, "claude-desktop-extra.json") && ++k === n) t.put("json", theirs);
        return real.call(this, p, ...x);
      };
      try { r = await t.call(...args); } finally { fs.readFileSync = real; }
      if (k < n) break;
      reads = n;
      const now = t.file();
      if (r.ok === false) refused++;
      if (now.other !== 1 || !(now.preferencePresets.presets || []).some((p) => p.name === "NEW") || (r.ok === false && show(now) !== show(theirs))) lost.push(n + ": " + show(r).slice(0, 80) + show(now));
    }
    ok(!lost.length && refused > 0 && reads >= 3, what + ": a preset added elsewhere before any of the reads is never lost (" + refused + " refusals, " + reads + " reads)", lost.join(" | "));
  }

  // One name twice in the file.
  t = boot({ json: { preferencePresets: { presets: [{ name: "A", text: "one" }, { name: "A", text: "two" }] } } });
  r = await t.call(P + "delete", "A", "one");
  ok(r.ok === true && show(r.presets) === '[{"name":"A","text":"two"}]' && r.leftOut === 0, "a name written twice: the used one goes, the other is shown now", show(r));
  // Hand-written names that are no text.
  t = boot({ json: { preferencePresets: { enabled: true, presets: [{ name: { toString: 1, valueOf: 1 }, text: "a" }, { name: 5, text: "a" }, { name: "5", text: "a" }] } } });
  r = await t.call(P + "delete", "5", "a");
  ok(r.ok === true && list(t) === '[{"name":{"toString":1,"valueOf":1},"text":"a"},{"name":5,"text":"a"}]' && (await t.call(P + "set", false)).ok === true && t.file().preferencePresets.enabled === undefined, "a name that is no text is not matched and stops nothing", show(r) + list(t));
  // All texts together.
  t = boot({ json: {} });
  const big = "x".repeat(32768);
  for (let i = 0; i < 8; i++) r = await t.call(P + "save", { was: "", name: "p" + i, text: big });
  const full = r.ok, over = await t.call(P + "save", { was: "", name: "p8", text: "y" });
  ok(full && over.ok === false && /all presets together can have at most 262144/.test(over.error) && t.file().preferencePresets.presets.length === 8, "over the total limit: refused with the reason", show(over).slice(0, 200));
  // A build without the kit.
  for (const [ch, key] of [["cdb-auto-read", "autoReadAloud"], ["cdb-chat-export", "chatExport"]]) {
    t = boot({ json: {}, modules: ["sender_guard", "extra_settings_main"] });
    const all = [await t.call(ch + ":read"), await t.call(ch + ":set", true)];
    ok(all.every((x) => x.ok === false && /not in this build/.test(x.error)) && t.text() === "{}", key + ": without the kit the row is unavailable, nothing is written", show(all));
  }
}

const reset = async (t, kind) => { const p = await t.call("cdb-extra:reset-preview", kind); return t.call("cdb-extra:reset", kind, p.token); };
async function resets() {
  const P = "cdb-prefs-presets:", J = { preferencePresets: { presets: [{ name: "J", text: "j" }] } };
  for (const [name, jsonc, want] of [["only the switch", '// mine\n{ "keep": 1, "preferencePresets": { "enabled": true } } // end', '// mine\n{ "keep": 1  } // end'],
    ["the switch and a comment", '{"preferencePresets": {\n  // on\n  "enabled": true,\n}, "keep": 1}', '{ "keep": 1}']]) {
    for (const kind of ["features", "all"]) {
      const t = boot({ json: J, jsonc }), r0 = await t.call(P + "read"), r = await reset(t, kind), now = await t.call(P + "read"), left = readFileSync(join(t.dir, "claude-desktop-extra.jsonc"), "utf8");
      ok(r0.lockedByJsonc === true && r0.presets.length === 0 && r.ok === true && !r.failed && now.lockedByJsonc === null && now.enabled === false && show(now.presets) === '[{"name":"J","text":"j"}]' && left === want,
        "reset (" + kind + "), .jsonc with " + name + ": not locked any more, the presets of the .json are there", show([r, now, left]));
      ok(show(t.sb.__cdbPageFeature.read("preferencePresets")) === show(J.preferencePresets) && (await t.call(P + "set", true)).ok === true && rev(t) > 0 && show((await t.call(P + "read")).presets) === show(J.preferencePresets.presets), "  the page part reads the same, and the switch works again");
    }
  }
  const t = boot({ json: J, jsonc: { preferencePresets: { enabled: true, presets: [{ name: "C", text: "c" }] } } });
  await reset(t, "features");
  const now = await t.call(P + "read");
  ok(now.lockedByJsonc === true && now.enabled === false && show(now.presets) === '[{"name":"C","text":"c"}]', "presets written into the .jsonc stay there, off", show(now));
}

async function otherWriters() {
  const TEXT = 'Answer as JSON, like [1, 2, ] or {"a": 1, }. Code: f(x,]) ,}\n// not a comment /* nor this */ "quoted" \\';
  const JIRA = ["adf", "client", "store", "prompt", "send", "view", "main"].map((n) => "jira_tracker_" + n);
  const WC = ["window_controls_pref", "window_controls_main"];
  const seed = (more) => JSON.stringify({ keep: [1], ...more, preferencePresets: { enabled: true, presets: [{ name: "P", text: TEXT }] } }, null, 2);
  const kept = (t) => t.file().preferencePresets.presets[0].text === TEXT;
  const flip = async (modules, ch, arg, back, more) => {
    const t = boot({ json: seed(more), modules: [...new Set([...MODULES, ...modules])] });
    t.sb.__cdbTrayRefresh = () => {};
    const a = await t.call(ch, arg), after = t.text(), b = await t.call(ch, back);
    ok(a.ok === true && b.ok === true && after !== seed(more), ch + ": the switch really writes the file", show([a, b]).slice(0, 300));
    ok(kept(t), ch + ": the preset text is untouched", show(t.file().preferencePresets));
  };
  for (const ch of ["cdb-auto-read:set", "cdb-chat-export:set", "cdb-github-alerts:set", "cdb-alert-icons:set", "cdb-sidebar-sessions:set", "cdb-system-info:set", "cdb-autofix-merge-ready:set", "cdb-session-start:set", "cdb-cu-esc:set", "cdb-cu-ax:set", "cdb-cu-wlr:set", "cdb-tray:set"]) await flip([], ch, true, false);
  await flip([], "cdb-code-instructions:set", "Be brief.", "");
  await flip(["transcript_limits_main"], "cdb-tlimits:pref-set", true, false);
  await flip(["files_quick_open_main"], "cdb-qopen:pref-set", true, false);
  await flip(["allow_non_anthropic_models"], "cdb-mb:pref-set", true, false);
  await flip(["window_transparency"], "cdb-wt:pref-set", true, false);
  await flip(["window_transparency"], "cdb-wt:level-set", 0.3, 0.4);
  await flip(WC, "cdb-wc:pref-set", true, false);
  await flip(WC, "cdb-wc:native-set", true, false);
  await flip(JIRA, "cdb-jira-pref:set", { enabled: true }, { enabled: false });
  await flip(["custom_shortcuts_main"], "cdb-shortcuts:pref-set", true, false);
  await flip(["ollama_probe", "custom_models_main"], "cdb-cm:pref-set", true, false, { customModels: { providers: [{ id: "ds", baseUrl: "https://api.example.com/v1", models: [{ id: "m" }] }] } });
  {
    const t = boot({ json: seed() });
    await t.toggle(); await t.toggle();
    ok(kept(t), "the read aloud toggle: the preset text is untouched");
  }
  const ALL = [...MODULES, "transcript_limits_main", "files_quick_open_main", "allow_non_anthropic_models", "window_transparency", ...WC, "custom_shortcuts_main", "ollama_probe", "custom_models_main"];
  const set = { autoReadAloud: true, githubAlerts: true, filesQuickOpen: true, transcriptLimits: true, windowTransparency: true, noWindowControls: true, customShortcuts: { enabled: true }, customModels: { enabled: true } };
  for (const kind of ["features", "all"]) {
    let t = boot({ json: seed(set), modules: ALL }), r = await reset(t, kind);
    ok(r.ok === true && t.file().autoReadAloud === undefined && kept(t), "reset (" + kind + ") without Jira: the preset text is untouched", show(r).slice(0, 300));
    t = boot({ json: seed({ ...set, jiraTracker: true }), modules: [...ALL, ...JIRA] }); r = await reset(t, kind);
    ok(r.ok === true && t.file().jiraTracker === undefined, "reset (" + kind + ") with Jira on goes through", show(r).slice(0, 300));
    ok(kept(t), "reset (" + kind + ") with Jira on: the preset text is untouched", show(t.file().preferencePresets));
  }
}

async function toggle() {
  let t = boot({ json: { keepMe: 1 } }), r = await t.toggle();
  ok(show(r) === '{"ok":true,"on":true}' && show(t.file()) === '{"keepMe":1,"autoReadAloud":true}' && t.told("auto-read") === "{}", "toggle: on, stored, the open page starts", show(r) + t.text());
  ok((await t.call("cdb-auto-read:read")).enabled === true, "the settings row shows it");
  r = await t.toggle();
  ok(show(r) === '{"ok":true,"on":false}' && show(t.file()) === '{"keepMe":1}' && t.told("auto-read") === "null", "toggle: off, the key is gone, the open page stops", show(r) + t.text());
  const two = await Promise.all([t.toggle(), t.toggle()]);
  ok(show(two.map((x) => x.on)) === "[true,false]" && show(t.file()) === '{"keepMe":1}', "two calls at once do not mix");
  t = boot({});
  ok((await t.toggle()).on === true && show(t.file()) === '{"autoReadAloud":true}', "no file yet: it is made");
  t = boot({ json: { autoReadAloud: "yes" } });
  ok((await t.toggle()).on === true && t.file().autoReadAloud === true, "a value that is not true counts as off");
  for (const v of ["true", "false", "null"]) {
    t = boot({ json: { autoReadAloud: false }, jsonc: '// mine\n{ "autoReadAloud": ' + v + ", }" });
    ok(show(await t.toggle()) === '{"ok":false,"reason":"locked"}' && show(t.file()) === '{"autoReadAloud":false}' && t.ran.length === 0, "set by hand to " + v + ": locked, nothing changed");
  }
  for (const text of ['{"token": SECRET', "[1]"]) {
    t = boot({ json: text }); r = await t.toggle();
    ok(r.ok === false && /not valid JSON/.test(r.reason) && !/SECRET/.test(r.reason + t.diags) && t.text() === text && t.diags.some((d) => d.startsWith("[auto-read] toggle: ")), "a file that is no JSON object is left alone, and logged without its text", show(r));
  }
  t = boot({ json: '{"a": "x,]//y", /* c */ "b": [1,],}' }); await t.toggle();
  ok(show(t.file()) === '{"a":"x,]//y","b":[1],"autoReadAloud":true}' && readFileSync(join(t.dir, "claude-desktop-extra.json.cdb-bak"), "utf8").includes("/* c */"), "comments and commas inside a string stay; a commented file is kept once", t.text());
  t = boot({ json: {}, modules: ["sender_guard", "auto_read_aloud_main"] }); r = await t.toggle();
  ok(r.ok === false && /chat page helper/.test(r.reason) && t.text() === "{}", "without the kit: refused, nothing written", show(r));
  {
    // A folder in the place of the temp file: that stops root as well, permissions do not.
    t = boot({ json: {} }); mkdirSync(join(t.dir, "claude-desktop-extra.json.cdb-tmp"));
    try { r = await t.toggle(); } catch (e) { r = { threw: e.message }; }
    ok(r.ok === false && r.reason === "claude-desktop-extra.json cannot be changed: EEXIST" && t.text() === "{}" && t.ran.length === 0, "a write that fails is an answer, not a rejection", show(r));
  }
  // What the shortcut really gets.
  t = boot({ json: {}, modules: [...MODULES, "custom_shortcuts_main"] });
  const cs = t.sb.__cdbCustomShortcuts;
  await t.call("cdb-shortcuts:pref-set", true);
  t.sb.setTimeout = setTimeout; t.sb.clearTimeout = clearTimeout;
  r = cs && await cs.trigger("auto-read-aloud", "socket");
  ok(!!r && r.ok === true && r.on === true && t.file().autoReadAloud === true, "the Custom Shortcuts action flips it", show(r));
}

async function parity() {
  const K = "autoReadAloud", on = `{"${K}":true}`;
  const shapes = [null, "", "{}", on, `{"${K}":false}`, `{"${K}":null}`, `{"${K}":"true"}`, on + " /*", `{"${K}":true /* }`, "{} /*", `{"${K}":true,}`, `// mine\n${on}`, `{/* a */"${K}":true}`, `{// "${K}":true\n}`,
    `{"note":"${K}: true /* // ,}"}`, `{"a":{"${K}":true}}`, "\uFEFF" + on, "{ oops", `["${K}"]`, `{"a":[1, /* x */ ], "${K}":true}`];
  const t = boot(), bad = [];
  for (const c of shapes) for (const j of shapes) {
    t.put("jsonc", c); t.put("json", j);
    const before = t.sb.__cdbPageFeature.read(K) === true, row = await t.call("cdb-auto-read:read"), r = await t.toggle(), after = t.sb.__cdbPageFeature.read(K) === true;
    const good = row.enabled === before && (r.reason === "locked") === (row.lockedByJsonc === true) && (r.ok ? r.on === !before && after === r.on : after === before);
    if (!good) bad.push(show([c, j, before, row.enabled, row.lockedByJsonc, r, after]));
  }
  ok(!bad.length, "row, toggle and kit agree on " + shapes.length ** 2 + " pairs of files", bad.slice(0, 4).join(" "));
}

console.log("1. Switches"); await switches();
console.log("\n1b. Presets"); await presets();
console.log("\n2. Toggle"); await toggle();
await checkSettingsWriter({ label: "toggle", ok, fresh: () => { const dir = mkdtempSync(join(base, "sw-")); return { dir, write: () => boot({ dir }).toggle() }; } });
await checkSettingsWriter({ label: "presets", ok, fresh: () => { const dir = mkdtempSync(join(base, "sw-")); return { dir, write: () => boot({ dir }).call("cdb-prefs-presets:save", { was: "", name: "n", text: "t" }) }; } });
console.log("\n3. Same files, same answer"); await parity();

console.log("\n3b. Stale pages and files changed in between"); await stale();
console.log("\n3c. Resets"); await resets();
console.log("\n4. Other writers of the file"); await otherWriters();

console.log("\n5. Mutants");
const E = "extra_settings_main", A = "auto_read_aloud_main";
for (const [name, file, from, to, run, label] of [
  ["a switch ignores the .jsonc", E, "if (__cdbEx_readFileKey(__cdbEx_paths().jsonc, key) !== undefined) return __cdbEx_setByHand(key);", "", switches, "autoReadAloud: the .jsonc wins"],
  ["a switch takes any value", E, "function __cdbEx_chatSwitchSet(key, id, enabled) {\n    if (typeof enabled !== \"boolean\")", "function __cdbEx_chatSwitchSet(key, id, enabled) {\n    if (false)", switches, 'autoReadAloud: set("yes")'],
  ["off stores false", E, "else delete cfg[key];", "else cfg[key] = false;", switches, "autoReadAloud: off removes"],
  ["no refresh after a switch", E, "    __cdbEx_pageFeature(id);\n", "", switches, "chatExport: the open page starts"],
  ["no refresh after a preset change", E, "    __cdbEx_pageFeature(\"prefs-presets\");\n    return Object", "    return Object", presets, "the open page is told that the list changed"],
  ["win32 is not refused", E, "(?:auto-read|chat-export|prefs-presets)", "(?:none)", switches, "win32 answers"],
  ["presets ignore the .jsonc", E, "if (shown.lockedByJsonc) return __cdbEx_setByHand(__cdbEx_PP_KEY);", "", presets, "presets in the .jsonc"],
  ["an unknown form is overwritten", E, "if (shown.problem) return no(shown.problem);", "", presets, "an unknown form"],
  ["the check's answer is ignored", E, "if (!checked.ok) return checked.error;", "if (!checked.ok) checked = { presets: next };", presets, "refused, nothing written: a used name"],
  ["a preset that is gone is added", E, "if (at < 0) return { changed: \"this preset is no longer in the file\" };", "if (at < 0) return usable.length;", presets, "refused, nothing written: a preset that is gone"],
  ["a change drops the entry's other fields", E, "Object.assign({}, cfg.presets[usable[at].at], checked", "Object.assign({}, checked", presets, "a change touches its own entry"],
  ["left-out entries are dropped", E, "    if (why) return no(why);\n", "    if (why) return no(why);\n    raw.presets = pp.read().presets;\n", presets, "a change touches its own entry"],
  ["a file that changed is written", E, " || usable.length !== shown.presets.length) return", ") return", presets, "the file changed between"],
  ["an entry is found by its name alone", E, " && x.text === e.text) usable", ") usable", presets, "random lists"],
  ["a build without the module writes", E, "if (!shown.ok) return shown;", "if (!shown.ok) shown = { presets: [] };", presets, "without the feature's module"],
  ["a stale text is replaced", E, "return usable[at].text === text ? at :", "return true ? at :", stale, "a save from an older list"],
  ["the shown text may be missing", E, "(f.was && typeof f.wasText !== \"string\")", "false", stale, "without the shown text"],
  ["the last read is not compared", E, "if (JSON.stringify(cfg[__cdbEx_PP_KEY]) !== before) return __cdbEx_NOT_NOW;", "", stale, "save: a preset added elsewhere"],
  ["a refused write is written", E, "if (extra === __cdbEx_NOT_NOW) return", "if (false) return", stale, "refusals"],
  ["a name that is no text is matched", E, "typeof x.name === \"string\" && x.name.trim()", "String(x.name).trim()", stale, "a name that is no text"],
  ["a switch works without the kit", E, "if (!globalThis.__cdbPageFeature) return __cdbEx_NO_KIT;\n    if (__cdbEx_readFileKey", "if (__cdbEx_readFileKey", stale, "autoReadAloud: without the kit"],
  ["a reset leaves an empty object", E, "after: \"prefsPresets\", whole: true", "after: \"prefsPresets\"", resets, "reset (features), .jsonc with only the switch"],
  ["the toggle ignores the .jsonc", A, "if (Object.prototype.hasOwnProperty.call(jsonc, PREF_KEY)) return", "if (false) return", toggle, "set by hand to true"],
  ["the toggle overwrites a broken file", A, "catch (e3) { return { ok: false, reason: \"claude-desktop-extra.json is not valid JSON; nothing was written\" }; }", "catch (e3) {}", toggle, "a file that is no JSON object"],
  ["the toggle runs without the kit", A, "if (!kit) return", "if (!kit) kit = { refresh: function () {} };\n    if (false) return", toggle, "without the kit"],
  ["the toggle does not refresh", A, "kit.refresh(ID);", "", toggle, "toggle: on, stored"],
  ["the toggle rejects", A, "catch (e) { r = {", "catch (e) { throw e; r = {", toggle, "a write that fails"],
  ["a comma inside a string is eaten", A, "/(\"(?:[^\"\\\\]|\\\\.)*\")|,(\\s*[}\\]])/g, function (m, str, end) { return str || end; }", "/,(\\s*[}\\]])/g, \"$1\"", toggle, "comments and commas inside a string"],
  ["an open comment is not understood", A, "(?:\\*\\/|$)", "\\*\\/", parity, "row, toggle and kit agree"]
]) {
  const good = readFileSync(join(ROOT, "js", file + ".js"), "utf8");
  const there = good.split(from).length === 2;
  let hit = [];
  if (there) {
    SRC[file] = good.replace(from, () => to);
    failed = [];
    try { await run(); } catch (e) { failed.push("threw: " + e.message); }
    hit = failed; failed = null; delete SRC[file];
  }
  ok(there && hit.some((n) => n.includes(label)), "mutant: " + name + " -> " + label, there ? hit.slice(0, 3).join(" | ") || "nothing failed" : "its line is not in the source");
}

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
