#!/usr/bin/env node
/*
 * test-chat-features-together.mjs - tests the pieces TOGETHER: the chat page kit,
 * Custom Shortcuts and the three chat features (read replies aloud, export chat,
 * instruction presets). What each piece does on its own is in its own harness.
 *
 *   1. main side in vm: js/sender_guard.js, the kit, js/custom_shortcuts_main.js and the
 *      three feature main files, loaded in two orders
 *   2. page side in headless Chromium: the kit helper and the three page scripts on one
 *      fake chat page, keys and clicks sent through DevTools (trusted events)
 *
 * Where the fakes come from:
 *   - the page scripts and the kit helper are what the compiled patches inject: each patch
 *     runs on a bundle-head fixture and the result is evaluated in vm
 *   - the fake electron follows test-chat-page-kit.mjs and test-custom-shortcuts.mjs
 *   - the chat page's rows, buttons and composer are the shapes of
 *     test-chat-page-kit.mjs (hub chat), which names their sources; the stop button is
 *     the selector js/auto_read_aloud_page.js looks for
 *   - the browser is driven by scripts/tests/lib/real-menu-rig.mjs (no upstream code is
 *     loaded here); the page is served from 127.0.0.1 under a /chat/<id> path
 *
 * Exit codes: 0 = PASS, 3 = SKIP (no Chromium or no compiled patch), other = FAIL.
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import Module from "node:module";
import { findChromium } from "../lib/theme-engine-harness.mjs";
import { startRig } from "../lib/real-menu-rig.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const JS = (name) => join(ROOT, "js", name);
const CHATID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const FEATURES = [
  { id: "auto-read", key: "autoReadAloud", value: true, patch: "community/add_feature_auto_read_aloud", main: "auto_read_aloud_main.js" },
  { id: "chat-export", key: "chatExport", value: true, patch: "community/add_feature_chat_export", main: "chat_export_main.js" },
  { id: "prefs-presets", key: "preferencePresets", value: { enabled: true, presets: [{ name: "a", text: "b" }] }, patch: "community/add_feature_prefs_presets", main: "prefs_presets_main.js" }
];
const SHORTCUTS = { id: "custom-shortcuts", key: "customShortcuts", value: { enabled: true } };
const ALL = [...FEATURES, SHORTCUTS];

let pass = 0, fail = 0;
const ok = (c, n, extra) => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log("  FAIL " + n + (extra === undefined ? "" : "  -> " + extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = mkdtempSync(join(tmpdir(), "cdb-together-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));

const bins = ["core/add_feature_chat_page_kit", ...FEATURES.map((f) => f.patch)].map((p) => join(ROOT, "patches", p));
const missing = bins.filter((b) => !existsSync(b));
if (missing.length) {
  console.log("  SKIP patch binary not compiled (cd patches && make): " + missing.join(", "));
  process.exit(3);
}
// The bytes each patch injects, cut out of a fixture.
const injected = (bin, n) => {
  const file = join(tmp, "bundle" + n + ".js");
  writeFileSync(file, '"use strict";var upstream=1;');
  const r = spawnSync(bin, [file], { encoding: "utf8" });
  if (r.status !== 0) throw new Error("patch failed: " + bin + "\n" + r.stdout + r.stderr);
  return readFileSync(file, "utf8").slice('"use strict";'.length, -"var upstream=1;".length);
};
const [kitMain, ...featureMains] = bins.map(injected);
const MAINS = {
  kit: kitMain,
  "custom-shortcuts": readFileSync(JS("custom_shortcuts_main.js"), "utf8"),
  ...Object.fromEntries(FEATURES.map((f, i) => [f.id, featureMains[i]]))
};

let dirN = 0;
function boot(order, config) {
  const dir = mkdtempSync(join(tmp, "ud" + ++dirN + "-"));
  const write = (cfg) => writeFileSync(join(dir, "claude-desktop-extra.json"), JSON.stringify(cfg));
  write(config);
  const listeners = {}, diags = [], pages = [], shortcutCalls = [];
  const electron = {
    app: { getPath: () => dir, on: (ev, fn) => (listeners[ev] = listeners[ev] || []).push(fn), whenReady: () => Promise.resolve() },
    ipcMain: { handle() {}, removeHandler() {}, on() {} },
    BrowserWindow: { fromWebContents: () => null, getAllWindows: () => [], getFocusedWindow: () => null },
    webContents: { getAllWebContents: () => pages.map((p) => p.wc) },
    globalShortcut: { isRegistered: () => false, register: (a) => { shortcutCalls.push(a); return true; }, unregister() {} }
  };
  const sandbox = {
    require: (m) => (m === "electron" ? electron : Module.createRequire(import.meta.url)(m)),
    process: { platform: "linux", env: { XDG_SESSION_TYPE: "x11", DISPLAY: ":0", XDG_CURRENT_DESKTOP: "XFCE", HOME: dir, PATH: "" }, pid: process.pid, execPath: "/nonexistent", resourcesPath: dir, getuid: () => 1000, on() {} },
    setTimeout, clearTimeout, setInterval, clearInterval, Buffer, URL,
    __cdbDiag: (l) => diags.push(String(l)),
    __cdbToolPath: { which: () => null }
  };
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(readFileSync(JS("sender_guard.js"), "utf8"), ctx);
  for (const name of order) vm.runInContext(MAINS[name], ctx, { filename: name });
  const open = () => {
    const h = {}, p = { frame: [], own: [], css: [], removed: [] };
    const url = "https://claude.ai/chat/" + CHATID;
    let n = 0;
    p.wc = {
      id: 1, isDestroyed: () => false, getURL: () => url, on: (ev, fn) => (h[ev] = h[ev] || []).push(fn),
      mainFrame: { url, executeJavaScript: (s) => { p.frame.push(s); return Promise.resolve("started"); } },
      executeJavaScript: (s) => { p.own.push(s); return Promise.resolve("custom-shortcuts: installed"); },
      insertCSS: (s) => { p.css.push(s); return Promise.resolve("k" + ++n); },
      removeInsertedCSS: (k) => { p.removed.push(k); return Promise.resolve(); },
      focus() {}
    };
    pages.push(p);
    const fire = (ev) => (h[ev] || []).forEach((fn) => fn({}));
    (listeners["web-contents-created"] || []).forEach((fn) => fn({}, p.wc));
    fire("did-navigate"); fire("dom-ready");
    return p;
  };
  return { api: sandbox.__cdbPageFeature, sandbox, diags, write, open, shortcutCalls };
}

console.log("\n1. Main side, four registrations in one bundle");
const applied = (p, id) => p.frame.filter((s) => s.includes('k.apply("' + id + '"') && !s.includes('k.apply("' + id + '", null)')).length;
const stopped = (p, id) => p.frame.filter((s) => s.includes('k.apply("' + id + '", null)')).length;
const srcs = {};
for (const [label, order] of [
  ["kit first", ["kit", "custom-shortcuts", "auto-read", "chat-export", "prefs-presets"]],
  ["features first, kit last", ["prefs-presets", "chat-export", "auto-read", "custom-shortcuts", "kit"]]
]) {
  const t = boot(order, {});
  const p = t.open();
  await sleep(20);
  const line = t.diags.find((d) => d.startsWith("[chat-kit] installed; ")) || "";
  ok(ALL.every((f) => line.includes(f.id + "=off")) && line.split("=").length === 5 && !t.diags.some((d) => d.includes("registration refused")),
    label + ": four registrations, none refused", line);
  ok(p.frame.length === 0 && p.own.length === 0 && p.css.length === 0 && t.shortcutCalls.length === 0, label + ": everything off, nothing is injected");
  for (const f of ALL) {
    t.write({ [f.key]: f.value });
    const at = p.frame.length;
    const on = t.api.refresh(f.id);
    ALL.filter((o) => o !== f).forEach((o) => t.api.refresh(o.id));
    ok(on === true && applied({ frame: p.frame.slice(at) }, f.id) === 1 && ALL.every((o) => o === f || applied({ frame: p.frame.slice(at) }, o.id) === 0),
      label + ": " + f.id + " switches on alone");
    t.write({});
    const off = t.api.refresh(f.id);
    ALL.filter((o) => o !== f).forEach((o) => t.api.refresh(o.id));
    ok(off === false && stopped(p, f.id) === 1, label + ": " + f.id + " switches off with one stop run");
  }
  t.write(Object.fromEntries(ALL.map((f) => [f.key, f.value])));
  const all = t.open();
  await sleep(20);
  ok(ALL.every((f) => applied(all, f.id) === 2), label + ": everything on, each feature runs once per pass");
  ok(all.css.length === 1, label + ": one stylesheet, the export's");
  for (const f of FEATURES) {
    const run = all.frame.find((s) => s.includes('k.apply("' + f.id + '"'));
    srcs[f.id] = run.slice(run.indexOf("(function () {\n", 20), run.lastIndexOf("\n})(); }\nreturn k.apply(")) + "\n})();";
  }
}

console.log("\n2. Page side, the kit and three page scripts on one chat page");
const chromium = findChromium();
if (!chromium) {
  console.log("  SKIP no Chromium");
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 3);
}
const helperSrc = JSON.parse(/var HELPER_SRC = ("(?:[^"\\]|\\.)*");/.exec(kitMain)[1]);
// Counts what is still listening, pending and observing.
const PROBE = `
window.warns = []; console.warn = (m) => warns.push(String(m));
window.errors = []; addEventListener("error", (e) => errors.push(e.message)); addEventListener("unhandledrejection", (e) => errors.push(String(e.reason)));
window.diagLines = []; window.cdbExtra = { diag: (l) => { diagLines.push(String(l)); return Promise.resolve(); } };
window.fetches = []; window.fetch = (u) => { fetches.push(String(u)); return Promise.reject(new Error("no network here")); };
window.listening = new Map();
for (const [target, name] of [[window, "window"], [document, "document"]]) {
  const add = target.addEventListener.bind(target), remove = target.removeEventListener.bind(target);
  const ids = new WeakMap(); let n = 0;
  const key = (type, fn, o) => { if (!ids.has(fn)) ids.set(fn, ++n); return name + " " + type + " " + ids.get(fn) + " " + !!(o === true || (o && o.capture)); };
  target.addEventListener = (type, fn, o) => { if (fn) listening.set(key(type, fn, o), 1); add(type, fn, o); };
  target.removeEventListener = (type, fn, o) => { if (fn) listening.delete(key(type, fn, o)); remove(type, fn, o); };
}
if (window.navigation) {
  const add = navigation.addEventListener.bind(navigation), remove = navigation.removeEventListener.bind(navigation), held = new Set();
  navigation.addEventListener = (t, f, o) => { held.add(f); listening.set("navigation " + held.size, f); add(t, f, o); };
  navigation.removeEventListener = (t, f, o) => { for (const [k, v] of listening) if (v === f) listening.delete(k); remove(t, f, o); };
}
window.observing = new Set();
const Native = MutationObserver;
window.MutationObserver = class extends Native { observe(t, o) { observing.add(this); super.observe(t, o); } disconnect() { observing.delete(this); super.disconnect(); } };
window.timers = new Set();
const st = setTimeout.bind(window), ct = clearTimeout.bind(window);
window.setTimeout = (fn, ms, ...a) => { const t = st(() => { timers.delete(t); fn(...a); }, ms); timers.add(t); return t; };
window.clearTimeout = (t) => { timers.delete(Number(t)); ct(t); }; // like the real one it also takes "12"
window.intervals = new Set();
const si = setInterval.bind(window), ci = clearInterval.bind(window);
window.setInterval = (...a) => { const t = si(...a); intervals.add(t); return t; };
window.clearInterval = (t) => { intervals.delete(t); ci(t); };
`;
const row = (inner, i) => `<div data-testid="transcript-row" data-rs-index="${i}"><div role="article">${inner}</div></div>`;
const reply = (key, streaming, i) => row(`<div data-testid="assistant-message" data-cds="AssistantMessage" data-turn-key="${key}-hub-reply" data-is-streaming="${streaming}"${streaming ? ' data-busy=""' : ""}>text of ${key}` +
  (streaming ? "" : '<div data-cds="MessageActions" data-testid="message-actions"><button data-testid="action-bar-read-aloud" aria-label="Read aloud" data-state="idle">r</button></div>') + "</div>", i);
// The list marks its last row, and each reply has its turn in the React props behind it
// (hang / chain: test-chat-page-kit.mjs, which names their source). Measured in the
// desktop app 20.3155.2 on 2026-12-30: a normal end is "complete" with
// annotations.chat.stopReason "end_turn" and NO end; a stopped reply is "incomplete",
// "user_canceled", end {reason: "interrupted"}. Not repeated here: the stop reason comes 0.1 to
// 0.2 s before the row turns "false", and a stopped row looks "complete" for its first 0.5 s.
const mark = `
var hostRoot = { memoizedProps: {}, child: null, sibling: null, return: null, alternate: null };
hostRoot.stateNode = { current: hostRoot };
function hang(parent, props) {
  var now = { memoizedProps: props, child: null, sibling: parent.child, return: parent };
  now.alternate = { memoizedProps: props, child: null, sibling: null, return: parent.alternate || parent, alternate: now };
  parent.child = now;
  return now;
}
window.mark = () => {
  const rows = document.querySelectorAll('[data-testid="transcript-row"]');
  rows.forEach((r, i) => i === rows.length - 1 ? r.setAttribute("data-last-message", "true") : r.removeAttribute("data-last-message"));
  document.querySelectorAll('[data-testid="assistant-message"]').forEach((el) => {
    const busy = el.getAttribute("data-is-streaming") === "true";
    const key = el.getAttribute("data-turn-key"), stopped = key === window.stoppedTurn;
    const turn = busy ? { key, status: "streaming", annotations: { chat: {} } }
      : stopped ? { key, status: "incomplete", annotations: { chat: { stopReason: "user_canceled" } }, end: { reason: "interrupted" } }
      : { key, status: "complete", annotations: { chat: { stopReason: "end_turn" } } };
    el["__reactFiber$t"] = hang(hang(hostRoot, { turn }), {}).alternate;
  });
};`;
// The chat header of the desktop app: a DIV beside the column that carries the chat's id, not
// a HEADER in it as in a browser (measured in the desktop app 20.3155.2 on 2026-12-30). A control that is
// pressed plays (measured there as well).
const HTML = `<!doctype html><meta charset=utf-8><body><div data-testid="chat-header"><button data-testid="chat-title-menu" aria-label="Chat title">title</button></div>
<main data-testid="chat-column" data-conv-id="${CHATID}"><div data-autoscroll-container><div role="feed" data-find-provider-scope="">${row('<div data-testid="user-message">question</div>', 0)}${reply("a", false, 1)}</div></div>
<div data-composer-card-holder><div data-cds="ChatComposer"><textarea id="field"></textarea><button id="stop" data-testid="chat-input-stop">stop</button></div></div></main>
<script>window.presses = []; document.addEventListener("click", (e) => { const b = e.target.closest('[data-testid="action-bar-read-aloud"]'); if (b) { presses.push(b.closest("[data-turn-key]").getAttribute("data-turn-key")); b.setAttribute("data-state", "playing"); } });
${mark}mark();${PROBE}window.ready = true;</script>`;
const rig = await startRig({ chromium, assets: tmp, html: HTML, path: "/chat/" + CHATID, tmp });
try {
  const page = await rig.page([helperSrc]);
  const { js } = page;
  const snap = () => js(`({ elements: document.querySelectorAll("*").length, listening: listening.size, observing: observing.size, timers: timers.size, intervals: intervals.size })`);
  const before = await snap();
  for (const f of FEATURES) {
    const opts = f.id === "prefs-presets" ? { rev: 1 } : {};
    const answer = await js(`(() => { ${srcs[f.id]}\n return __cdbChat.apply(${JSON.stringify(f.id)}, ${JSON.stringify(opts)}); })()`);
    ok(answer === "started", f.id + " starts", answer);
  }
  await sleep(1200);
  const warns = await js("warns");
  const starting = warns.filter((w) => !w.startsWith("[cdb-auto-read] start:"));
  ok(starting.length === 0 && (await js("errors.length")) === 0, "starting all three: no error and no warning key (auto-read's start line aside)", JSON.stringify([starting, await js("errors")]));
  ok((await js("fetches.length")) === 0 && (await js(`document.querySelectorAll("*").length`)) === before.elements,
    "the presets script stays idle on a chat page: no request, no element from anyone", JSON.stringify(await js("fetches")));

  const status = () => js(`(() => { const s = __cdbChat.command("auto-read", "status").result; delete s.looks; return JSON.stringify(s); })()`);
  const opened = await js(`__cdbChat.command("chat-export", "open")`);
  ok(opened.ok === true && opened.result.opened === true && (await js(`!!document.querySelector("dialog[open]")`)), "export's open command opens the dialog while auto-read runs", JSON.stringify(opened));
  // A reply is being written while the dialog is open and Escape closes it.
  await js(`document.querySelector('[role="feed"]').insertAdjacentHTML("beforeend", ${JSON.stringify(reply("b", true, 2))}); mark()`);
  await sleep(600);
  const held = await status();
  await page.key("Escape");
  await sleep(600);
  ok(!(await js(`!!document.querySelector("dialog")`)), "Escape closes the dialog");
  ok((await status()) === held, "auto-read's status counts no stop or Escape input for it", held + " / " + (await status()));
  const finish = (key, i) => js(`document.querySelector('[data-turn-key="${key}-hub-reply"]').closest('[data-testid="transcript-row"]').outerHTML = ${JSON.stringify(reply(key, false, i))}; mark()`);
  await finish("b", 2);
  await sleep(4500);
  const afterB = JSON.parse(await status());
  ok(!Object.keys(afterB.silent).some((k) => /stop|escape/.test(k)), "the reply that was being written is not held to be stopped", JSON.stringify(afterB));
  ok((await js("presses.join()")) === "b-hub-reply" && afterB.pressed === 1, "it ended normally and is read once; the older reply is not", JSON.stringify([await js("presses"), afterB]));
  // Control: a press of the page's stop button is counted, so the check above could have failed.
  await js(`document.querySelector('[role="feed"]').insertAdjacentHTML("beforeend", ${JSON.stringify(reply("c", true, 3))}); mark()`);
  await sleep(600);
  await page.click(...await page.centre("#stop"));
  await sleep(300);
  await js(`window.stoppedTurn = "c-hub-reply"`);
  await finish("c", 3);
  await sleep(4500);
  const afterC = JSON.parse(await status());
  ok(Object.keys(afterC.silent).some((k) => /stop/.test(k)), "control: a real stop press is counted by auto-read", JSON.stringify(afterC));
  ok((await js("presses.length")) === 1, "and the stopped reply is not read");

  ok((await js(`__cdbChat.apply("chat-export", null)`)) === "stopped", "export stops");
  ok((await js(`__cdbChat.command("auto-read", "status").ok`)) === true && (await js(`__cdbChat.command("chat-export", "open").reason`)) === "off",
    "the others keep running without it");
  ok((await js(`__cdbChat.apply("auto-read", null)`)) === "stopped" && (await js(`__cdbChat.command("auto-read", "status").reason`)) === "off", "auto-read stops");
  ok((await js(`__cdbChat.apply("prefs-presets", null)`)) === "stopped", "presets stop");
  await sleep(9000); // the kit's notice and pending looks run out
  const after = await snap();
  ok((await js(`document.querySelectorAll("[data-cdb-chat-export],[data-cdb-chat-notice],dialog,[data-cdb-prefs]").length`)) === 0, "all stopped: no element of ours");
  ok(after.listening === before.listening && after.observing === before.observing && after.timers === before.timers && after.intervals === before.intervals,
    "all stopped: listeners, observers and timers as before the start", JSON.stringify([before, after, await js("[...listening.keys()]")]));
  ok((await js("errors.length")) === 0, "no error in the whole run", JSON.stringify(await js("errors")));

  // Cowork, drawn as in the Code tab. What Cowork really draws was never seen, so this is the
  // shape in which the element alone would pass for Code: its transcript, its outlet for the
  // actions and a local_... id. Nothing may happen there, whatever is switched on.
  const co = await rig.page([helperSrc]), cj = co.js;
  const coRow = (key, busy) => row(`<div data-testid="assistant-message" data-cds="AssistantMessage" data-turn-key="${key}" data-is-streaming="${busy}"${busy ? ' data-busy=""' : ""}>text</div>`, 1);
  const coPage = (key, busy) => `history.replaceState(null, "", "/cowork/local_1"); document.querySelector('[data-testid="chat-column"]').outerHTML = ${JSON.stringify(`<main data-testid="chat-column"><div data-testid="epitaxy-virtual-transcript"><div role="feed" data-autoscroll-container>${row('<div data-testid="user-message">question</div>', 0)}`)} + ${JSON.stringify(coRow(key, busy))} + ${JSON.stringify(`</div><div data-testid="transcript-tail-actions">${busy ? "" : '<button data-testid="epitaxy-read-aloud" aria-label="Read aloud">r</button>'}</div></div><div role="status" data-testid="response-status-announcer">x</div><div data-session-id="local_1"><div data-cds="ChatComposer"><textarea></textarea></div></div></main>`)}; mark()`;
  await cj(coPage("w1", true));
  await cj(readFileSync(JS("custom_shortcuts_page.js"), "utf8"));
  for (const f of FEATURES) await cj(`(() => { ${srcs[f.id]}\n return __cdbChat.apply(${JSON.stringify(f.id)}, ${f.id === "prefs-presets" ? '{"rev":1}' : "{}"}); })()`);
  await sleep(600);
  await cj(coPage("w1", false));
  await sleep(6000);
  const coStatus = await cj(`__cdbChat.command("auto-read", "status").result`);
  ok((await cj("__cdbChat.transcripts()[0].surface")) === "cowork" && (await cj("presses.length")) === 0 && coStatus.pressed === 0 && coStatus.unknown["cowork-not-measured"] > 0,
    "Cowork drawn like Code: auto-read reads nothing", JSON.stringify(coStatus));
  const coLines = (await cj("diagLines")).filter((l) => l.startsWith("[cdb-auto-read]") && !l.includes("] start:"));
  ok(coLines.length === 1 && coLines[0].includes("cowork-not-measured") && !(await cj("warns")).some((l) => l.startsWith("[cdb-auto-read]")), "... and says so once", JSON.stringify([coLines, await cj("warns")]));
  const coOpen = await cj(`__cdbChat.command("chat-export", "open")`);
  await co.click(...await co.centre('[data-testid="chat-title-menu"]'));
  await cj(`document.body.insertAdjacentHTML("beforeend", '<div role="menu" aria-label="Chat title"><div role="menuitem" data-testid="share-chat-trigger">Share</div><div role="menuitem">Delete</div></div>')`);
  await sleep(1300);
  ok(coOpen.ok === true && coOpen.result.opened === false && coOpen.result.reason === "no-chat" && !(await cj(`!!document.querySelector("dialog,[data-cdb-chat-export]")`)) && (await cj("fetches.length")) === 0,
    "... export: no dialog, no menu entry, no request", JSON.stringify(coOpen));
  const coJumps = [await cj(`__cdbCustomShortcuts.trigger("prevOwnMessage")`), await cj(`__cdbCustomShortcuts.trigger("nextOwnMessage")`)];
  ok(coJumps.every((r) => r.ok === false && r.reason === "not-a-chat"), "... the jump keys: nothing moves, a notice", JSON.stringify(coJumps));
  ok((await cj("errors.length")) === 0, "... no error", JSON.stringify(await cj("errors")));
} finally {
  await rig.close();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
