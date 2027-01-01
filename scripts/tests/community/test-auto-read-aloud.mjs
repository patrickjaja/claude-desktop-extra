#!/usr/bin/env node
/*
 * test-auto-read-aloud.mjs - "Read replies aloud" (issue #351), everything around the
 * rules: js/auto_read_aloud_main.js, js/auto_read_aloud_page.js and the compiled patch
 * patches/community/add_feature_auto_read_aloud.nim. The rules themselves have their own
 * harness, test-auto-read-rules.mjs.
 *
 *   1. the main module in vm with the real chat page kit
 *   2. the compiled patch on a bundle-head fixture
 *   3. the page script with the real kit and the real rules in headless Chromium. Fake
 *      pages are driven through the orders of fixtures/auto-read/*.jsonl: each step is
 *      painted into the DOM and into fake React fibers, a person's click and Escape are
 *      trusted events sent through DevTools. Asserted: what was pressed and when, the
 *      reason that was counted, and that the facts the page script read are the facts
 *      that were painted
 *   4. one mutant per guard of the page script; each must fail its named case
 *
 * The heads of the fixtures say where and when they were measured, and what is derived or
 * was never measured. Pauses above CAP ms are shortened. The shapes of the fake pages are
 * those of scripts/tests/core/test-chat-page-kit.mjs, which names their sources too.
 *
 * Exit codes: 0 = PASS, 3 = SKIP (no Chromium or no compiled patch), other = FAIL.
 */
import { readFileSync, writeFileSync, mkdtempSync, readdirSync, rmSync, existsSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import Module from "node:module";
import { findChromium } from "../lib/theme-engine-harness.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..", "..");
const JS = (name) => join(ROOT, "js", name);
const MAIN = JS("auto_read_aloud_main.js"), PAGE = JS("auto_read_aloud_page.js"), RULES = JS("auto_read_aloud_rules.js");
const PATCH_BIN = join(ROOT, "patches/community/add_feature_auto_read_aloud");
const MARKER = "/*__CDB_AUTO_READ_ALOUD__*/", PLACEHOLDER = "__CDB_AUTO_READ_ALOUD_PAGE_SRC__";
const SKIP_EXIT = 3;

let pass = 0, fail = 0;
const skipped = [];
const ok = (c, n) => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log("  FAIL " + n); } };
const count = (s, part) => s.split(part).length - 1;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Waits until test() holds, at most ms: a stalled runner gets more time, a passing run none.
const until = async (test, ms = 3000) => { for (const end = Date.now() + ms; Date.now() < end && !(await test()); ) await sleep(25); };

const missing = [MAIN, PAGE, RULES].filter((f) => !existsSync(f));
if (missing.length) {
  missing.forEach((f) => console.log("  FAIL missing: " + f));
  console.log(`\n0 passed, ${missing.length} failed`);
  process.exit(1);
}
const tmp = mkdtempSync(join(tmpdir(), "cdb-auto-read-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
const rulesSrc = readFileSync(RULES, "utf8"), pageSrc = readFileSync(PAGE, "utf8"), kitSrc = readFileSync(JS("chat_page_kit_page.js"), "utf8");

// ------------------------------------------------------------------------------ 1
console.log("\n1. Main module, with the real chat page kit");
{
  let n = 0;
  const boot = (o) => {
    const dir = mkdtempSync(join(tmp, "ud" + ++n + "-")), app = {}, diags = [];
    const electron = { app: { getPath: () => dir, on: (ev, fn) => { app[ev] = fn; }, whenReady: () => Promise.resolve() }, webContents: { getAllWebContents: () => pages } };
    const pages = [], sent = [];
    const box = { require: (m) => (m === "electron" ? electron : Module.createRequire(import.meta.url)(m)), process: { platform: o.platform || "linux", env: {} }, setTimeout, clearTimeout, __cdbDiag: (l) => diags.push(String(l)) };
    box.globalThis = box;
    const ctx = vm.createContext(box);
    const write = (name, text) => writeFileSync(join(dir, "claude-desktop-extra." + name), text);
    if (o.json) write("json", o.json);
    if (o.jsonc) write("jsonc", o.jsonc);
    const load = (f) => vm.runInContext(readFileSync(f, "utf8"), ctx);
    load(JS("sender_guard.js"));
    (o.kitFirst ? [JS("chat_page_kit_main.js"), MAIN] : [MAIN, JS("chat_page_kit_main.js")]).forEach(load);
    const open = (url) => {
      const h = {}, js = [];
      const wc = { isDestroyed: () => false, on: (ev, fn) => { h[ev] = fn; }, mainFrame: { url, executeJavaScript: (s) => { js.push(s); return Promise.resolve("started"); } }, insertCSS: () => Promise.reject(new Error("no css expected")) };
      pages.push(wc);
      app["web-contents-created"]({}, wc);
      h["did-navigate"](); h["dom-ready"]();
      sent.push(js);
      return js;
    };
    const disk = () => readdirSync(dir).sort().map((f) => f + "=" + readFileSync(join(dir, f), "utf8")).join("|");
    return { box, diags, open, write, disk, refresh: () => box.__cdbPageFeature.refresh("auto-read") };
  };
  const runs = (js) => js.filter((s) => s.includes('k.apply("auto-read", {})')).length;
  const CHAT = "https://claude.ai/chat/x";
  for (const kitFirst of [false, true]) {
    const t = boot({ kitFirst, json: '{"autoReadAloud": true}' }), js = t.open(CHAT);
    ok(runs(js) === 2 && js.some((s) => s.includes(PLACEHOLDER)), (kitFirst ? "after" : "before") + " the kit: registered, on, the page script is sent with empty options");
    await sleep(10);
    ok(t.diags.filter((d) => d.startsWith("[auto-read] ")).join() === "[auto-read] registered", "... one log line");
  }
  const off = boot({});
  ok(off.open(CHAT).length === 0, "not set: nothing reaches the page");
  for (const v of ['"yes"', "1", '{"enabled": true}', "false", "null"]) {
    ok(boot({ json: `{"autoReadAloud": ${v}}` }).open(CHAT).length === 0, `autoReadAloud: ${v} is off`);
  }
  ok(boot({ json: '{"autoReadAloud": true}', jsonc: '// mine\n{"autoReadAloud": false,}' }).open(CHAT).length === 0, "the .jsonc wins over the .json: off");
  ok(runs(boot({ json: '{"autoReadAloud": false}', jsonc: '{"autoReadAloud": true}' }).open(CHAT)) === 2, "the .jsonc wins over the .json: on");
  const live = off.open(CHAT);
  off.write("json", '{"autoReadAloud": true}');
  ok(off.refresh() === true && runs(live) === 1, "refresh switches it on in an open page");
  off.write("json", "{}");
  ok(off.refresh() === false && live.at(-1).includes('k.apply("auto-read", null)'), "refresh switches it off again");
  ok(boot({ json: '{"autoReadAloud": true}' }).open("app://localhost/new").length === 0, "3P mode (app://localhost) gets nothing");
  const win = boot({ platform: "win32", json: '{"autoReadAloud": true}' });
  ok(!win.box.__cdbPageFeatureQ && win.diags.length === 0, "win32: not even registered");
  const src = readFileSync(MAIN, "utf8");
  ok(!/ipcMain|console\.log/.test(src) && !/(?:var|let|const|function)\s+__cdb/.test(src + pageSrc), "no IPC, no console.log, no lexical __cdb name");
  // The one config write is that of globalThis.__cdbAutoReadToggle(), tested in
  // scripts/tests/community/test-chat-settings.mjs. Nothing else here may write.
  const toggle = /\n  function toggle\(\) \{[\s\S]*?\n  \}\n/.exec(src), calls = (name) => count(src, name + "(") - count(src, "function " + name + "(");
  ok(!!toggle && calls("writeKeeping") === 1 && toggle[0].includes("writeKeeping(") && calls("keepOriginal") === 1 && toggle[0].includes("keepOriginal(") && calls("toggle") === 1 &&
    count(src, "writeFileSync(") === 2 && !/writeFile|require\(/.test(rulesSrc + pageSrc), "one place writes the config, the toggle; the page's half writes nothing");
  const still = boot({ json: '{"autoReadAloud": true} // mine', jsonc: "{}" }), was = still.disk();
  still.open(CHAT); still.refresh(); await sleep(10);
  ok(still.disk() === was && was.includes("// mine"), "registering, opening a page and a refresh leave the settings files as they are");
}

// ------------------------------------------------------------------------------ 2
console.log("\n2. Compiled patch");
if (!existsSync(PATCH_BIN)) {
  console.log("  SKIP not compiled: " + PATCH_BIN + " (cd patches && make)");
  skipped.push("patch");
} else {
  const file = join(tmp, "index.js"), run = () => spawnSync(PATCH_BIN, [file], { encoding: "utf8" });
  const text = () => readFileSync(file, "utf8");
  writeFileSync(file, '"use strict";var upstream=1;');
  ok(run().status === 0, "applies on a bundle head");
  const once = text();
  ok(once.startsWith('"use strict";') && once.endsWith("var upstream=1;") && count(once, MARKER) === 1 && !once.includes(PLACEHOLDER), "after the prologue, once, no placeholder left");
  ok(count(once, "function createAutoReadRules(") === 1 && count(once, "window.__cdbChat.define(ID, {") === 1, "the rules and the page script are both there once");
  const embedded = /\n    src: ("(?:[^"\\]|\\.)*"),/.exec(once);
  ok(!!embedded && JSON.parse(embedded[1]) === rulesSrc + "\n" + pageSrc, "embedded: the current rules, then the current page script (else: touch the .nim and make)");
  ok(spawnSync(process.execPath, ["--check", file]).status === 0, "the result passes node --check");
  ok(run().status === 0 && text() === once, "a second run changes nothing");
  const refuses = (input, what) => { writeFileSync(file, input); ok(run().status === 1 && text() === input, what); };
  refuses("var upstream=1;", "a bundle without the \"use strict\" prologue fails and stays as it is");
  refuses(once.replace("var GAP_MS = 100", "var GAP_MS = 101"), "a stale injection fails");
  refuses(once + once, "a double injection fails");
}

// ------------------------------------------------------------------------------ random runs
// The real page script and the real rules on a stub page: one or two Code panes, every source of
// the "was it stopped?" fact there, missing or odd, a turn armed by data-is-streaming or by
// data-busy alone, stopped by the button, by Escape in the message box, by Escape elsewhere or on
// another device, panes that become active and inactive, a card in place of the composer.
//   Invariant: a Code turn is read only when { isStreaming: false, userStopped: false } was read
//   for its pane, from the pane's own status element or from the component behind it.
// The end of a stopped turn is the one measured in the desktop app 20.3155.2 on 2026-12-30: "false", complete, no end
// mark, control idle, as at a normal end.
function stubNode(attrs = {}, parent = null, box = true) {
  const has = (sel) => sel.split(",").some((one) => ![...one.matchAll(/:not\(\[([\w-]+)\]\)/g)].some(([, a]) => a in attrs) && [...one.replace(/:not\([^)]*\)/g, "").matchAll(/\[([\w-]+)(?:="([^"]*)")?\]|\.([\w-]+)/g)].every(([, a, v, c]) => (c ? attrs.class === c : a in attrs && (v === undefined || attrs[a] === v))));
  const n = { nodeType: 1, attrs, parent, box, isConnected: true, props: [], getAttribute: (k) => (k in attrs ? attrs[k] : null), hasAttribute: (k) => k in attrs, matches: has, querySelector: () => null,
    closest: (sel) => { for (let x = n; x; x = x.parent) if (x.matches(sel)) return x; return null; }, contains: (x) => { for (; x; x = x.parent) if (x === n) return true; return false; } };
  return n;
}
// The selectors are the kit's own.
const KIT_SEL = (() => { const w = { document: {} }; new Function("window", "document", kitSrc)(w, {}); return w.__cdbChat.sel; })();
async function randomRuns(rulesText, pageText, runs, first = 1) {
  const globals = ["window", "document", "MutationObserver", "performance", "navigator", "setTimeout", "clearTimeout"], boot = new Function(...globals, rulesText + "\n" + pageText);
  const sum = { runs, read: 0, wrong: [], calm: 0, unread: [], stopped: 0, seen: {} };
  for (let seed = first; seed < first + runs; seed++) {
    let r = seed * 7919;
    const rnd = () => { r = (r + 0x6d2b79f5) | 0; let x = Math.imul(r ^ (r >>> 15), 1 | r); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
    const chance = (q) => rnd() < q, pick = (list) => list[Math.floor(rnd() * list.length)], flush = async () => { for (let i = 0; i < 8; i++) await null; };
    let now = 1000, timers = [], ids = 0, observer = null;
    const events = {}, truth = {}, doc = stubNode({}), late = chance(0.3);
    const fault = {
      element: pick(["ok", "ok", "ok", "gone", "boxless", "other session", "unnamed", "stale"]),
      silent: pick(["ok", "ok", "ok", "missing", "other session", "other shape"]),
      composer: pick(["ok", "ok", "ok", "unnamed", "other name"]), busyOnly: chance(0.25)
    };
    const panes = ["local_1", "local_2"].slice(0, chance(0.6) ? 2 : 1).map((id) => {
      const pane = stubNode({}, doc), root = stubNode({ "data-testid": "epitaxy-virtual-transcript" }, pane), tail = stubNode({ "data-testid": "transcript-tail-actions" }, root);
      return { id, pane, root, tail, key: null, running: false, control: null, responding: false, stopped: false, busy: false, card: false };
    });
    let active = panes[0], pressedAt = -Infinity;
    const name = (p) => (fault.composer === "ok" ? { "data-session-id": p.id } : fault.composer === "other name" ? { "data-session-id": "session_" + p.id } : {});
    for (const p of panes) { p.box = stubNode(name(p), p.pane); p.composer = stubNode({ "data-cds": "ChatComposer" }, p.box); p.stop = stubNode({ "data-testid": "code-prompt-stop" }, p.composer); }
    // What the page draws now.
    const status = (p) => ({ isStreaming: p.responding, userStopped: p.stopped });
    const element = (p) => {
      if (p !== active || fault.element === "gone") return null;
      const a = stubNode({ "data-testid": "response-status-announcer" }, p.pane, fault.element !== "boxless"), good = status(p), current = fault.element !== "stale";
      a.props = [{ props: current ? good : { isStreaming: false, userStopped: false }, current }];
      if (fault.element !== "unnamed") a.props.push({ props: { speaks: true, sessionId: fault.element === "other session" ? "session_" + p.id : p.id, isStreaming: p.responding }, current: true });
      return a;
    };
    const component = (p) => {
      if (p === active || fault.silent === "missing") return null;
      const inner = fault.silent === "other shape" ? { isStreaming: p.responding } : status(p);
      return [{ speaks: false, sessionId: fault.silent === "other session" ? "session_" + p.id : p.id, isStreaming: p.responding }, { child: { memoizedProps: { speaks: false, children: { props: inner } } } }];
    };
    const rows = (p) => {
      if (!p.key) return [];
      const row = stubNode({ "data-testid": "assistant-message", "data-turn-key": p.key, ...(p.streaming ? { "data-is-streaming": p.streaming } : {}), ...(p.running ? { "data-busy": "" } : {}) }, p.root);
      row.props = [{ props: { turn: { key: p.key, status: p.running ? "streaming" : "complete", annotations: { code: {} } } }, current: true }];
      return [row];
    };
    const reply = (p) => { const list = rows(p); return list.length ? { key: p.key, rows: list, el: list[0], root: p.root, surface: "code", newest: true, newestDrawn: true, writing: !p.control } : null; };
    const paneOf = (root) => panes.find((p) => p.root === root);
    const readable = (p) => { const s = status(p); return !s.isStreaming && !s.userStopped && (p === active ? ["ok", "unnamed"].includes(fault.element) : fault.silent === "ok"); };
    const press = (b) => {
      const p = b.owner, t = truth[p.key];
      sum.read++;
      const what = `seed ${seed} ${p.key}: ${JSON.stringify(fault)} ${p === active ? "active" : "inactive"}`;
      if (!readable(p)) sum.wrong.push(what + " without a status");
      if (t.stopped) sum.wrong.push(`${what} stopped by ${t.stopped}`);
      if (!t.done || t.read) sum.wrong.push(what + (t.read ? " twice" : " unfinished"));
      t.read = true; p.playing = true;
      return { pressed: true, reason: "", state: "idle" };
    };
    const kit = {
      warner: () => () => {}, noter: () => () => {}, notice() {}, routeKind: () => "code", shown: (n) => n.box !== false,
      transcripts: () => panes.map((p) => ({ root: p.root, pane: panes.length > 1 ? p.pane : doc, surface: "code", id: p.id })),
      composer: ({ root }) => { const p = paneOf(root); return { known: !p.card, voiceCall: panes.some((x) => x.control) ? false : null, dictating: panes.some((x) => !x.card) ? false : null, busy: p.card ? null : p.busy }; },
      newestReply: ({ root }) => reply(paneOf(root)),
      readAloud: { newest: ({ root }) => { const p = paneOf(root), x = reply(p); return x && { reply: x, button: p.control }; }, info: (b) => ({ state: b.owner.playing ? "playing" : "idle", reason: "" }), find: (x) => paneOf(x.root).control, press, limitNotice: () => ({ id: null }) },
      fiberProps: (n, test) => n.props.filter((x) => test(x.props)).sort((a, b) => b.current - a.current),
      fiberFind: (test) => { for (const c of panes.map(component)) { const hit = c && test(c[0], c[1]); if (hit) return hit; } return null; }
    };
    const all = (sel) => [...panes.flatMap(rows), ...panes.map(element).filter(Boolean), ...panes.filter((p) => !p.card).map((p) => p.composer), ...panes.map((p) => p.control).filter(Boolean)].filter((n) => n.matches(sel));
    let def = null;
    const win = { __cdbChat: { sel: KIT_SEL, define: (_id, d) => { def = d; } }, addEventListener: (e, f) => { events[e] = f; }, removeEventListener() {} };
    boot(win, { querySelectorAll: all, hidden: false }, class { constructor(f) { observer = f; } observe() {} disconnect() {} }, { now: () => now }, {},
      (f, ms) => { timers.push({ id: ++ids, at: now + (ms || 0), f }); return ids; }, (id) => { timers = timers.filter((t) => t.id !== Number(id)); });
    def.start(kit, {});
    const changed = async () => { observer([{ type: "childList", addedNodes: panes.flatMap(rows), removedNodes: [], target: doc }]); await flush(); };
    const pass = async (ms) => {
      for (const end = now + ms; ;) {
        const t = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!t) { now = end; return; }
        timers = timers.filter((x) => x !== t); now = Math.max(now, t.at); t.f(); await flush();
      }
    };
    await changed();
    for (let n = 1; n <= 4; n++) {
      const p = pick(panes), again = p.key && chance(0.1) && !truth[p.key].read, key = again ? p.key : "turn-" + n;
      const t = truth[key] = truth[key] || { stopped: "", done: false, read: false };
      // A press in a box that does not name its session silences whatever shows up for 5 s.
      let calm = !again && !late && (fault.composer === "ok" || now - pressedAt > 6000);
      if (chance(0.7)) { active = p; await changed(); await pass(500); }
      const move = async () => { calm = false; active = pick(panes); await changed(); };
      Object.assign(p, { control: null, playing: false, responding: true, stopped: false }); await changed(); await pass(150);
      p.busy = true; await changed(); await pass(600);
      t.done = false; t.stopped = "";
      const on = () => Object.assign(p, { key, running: true, streaming: fault.busyOnly ? null : "true" }), off = () => Object.assign(p, { running: false, streaming: fault.busyOnly ? null : "false" });
      on(); await changed(); await pass(300 + rnd() * 2000);
      if (chance(0.25)) await move();
      for (let i = Math.floor(rnd() * 3); i > 0; i--) {
        off(); p.card = chance(0.3); await changed(); await pass(rnd() * 7000);
        if (chance(0.2)) await move();
        p.card = false; on(); await changed(); await pass(400);
      }
      const how = chance(0.45) ? pick(["button", "Escape", "Escape elsewhere", "another device"]) : "";
      if (how) {
        sum.stopped++; calm = false; t.stopped = how;
        if (how === "button") { active = p; events.click({ isTrusted: true, target: p.stop }); await flush(); }
        if (how === "Escape") { active = p; events.keydown({ isTrusted: true, key: "Escape", target: p.composer }); await flush(); }
        if (how === "button" || how === "Escape") pressedAt = now;
        await pass(rnd() * 1700);
      } else { p.busy = false; await changed(); await pass(300 + rnd() * 700); }
      if (chance(0.2)) await move();
      const control = stubNode({ "data-testid": "epitaxy-read-aloud" }, p.tail);
      control.owner = p;
      off(); Object.assign(p, { busy: false, responding: false, stopped: !!how }); t.done = true;
      if (late) { await changed(); await pass(rnd() * 200); }
      p.control = control; await changed();
      if (chance(0.15)) await move();
      await pass(200 + rnd() * 6500);
      if (chance(0.3)) { await move(); await pass(300); }
      if (calm && ["ok", "unnamed"].includes(fault.element) && fault.silent === "ok") { sum.calm++; if (!t.read) sum.unread.push(`seed ${seed} ${key} ${JSON.stringify(fault)}`); }
    }
    for (const [why, k] of Object.entries(def.commands.status().silent)) sum.seen[why] = (sum.seen[why] || 0) + k;
    def.stop();
  }
  return sum;
}
console.log("\nRandom runs: page script and rules on a stub page");
{
  const runs = Number(process.env.FUZZ || 3000), sum = await randomRuns(rulesSrc, pageSrc, runs);
  if (process.env.FUZZ) console.log("  " + JSON.stringify({ ...sum, wrong: sum.wrong.length, unread: sum.unread.length }));
  ok(sum.read > runs / 2 && sum.stopped > runs && !sum.wrong.length, `${runs} runs, ${sum.stopped} stopped turns: ${sum.read} read, each with a status that was read, none stopped, none twice` + (sum.wrong.length ? ` - ${sum.wrong.length} wrong: ${sum.wrong.slice(0, 3).join("; ")}` : ""));
  ok(sum.calm > runs / 10 && !sum.unread.length, `all ${sum.calm} undisturbed replies with a readable status are read` + (sum.unread.length ? ` - ${sum.unread.length} not: ${sum.unread.slice(0, 3).join("; ")}` : ""));
  // Two guards stand behind the invariant: the page script says "unknown", the rules want a status.
  const page = pageSrc.replace("if (known.p) return { isStreaming: known.p.isStreaming, userStopped: known.p.userStopped };", "return known.p ? { isStreaming: known.p.isStreaming, userStopped: known.p.userStopped } : null;");
  const rules = rulesSrc.replace("if ((view.announcer !== null || buttonOf(view, row.turnKey)) &&", "if (view.announcer !== null &&");
  ok(page !== pageSrc && rules !== rulesSrc && !(await randomRuns(rulesSrc, page, 600)).wrong.length && !(await randomRuns(rules, pageSrc, 600)).wrong.length, "one of the two guards is enough");
  const both = (await randomRuns(rules, page, 600)).wrong;
  ok(both.some((w) => w.includes("another device")) && both.some((w) => w.includes("Escape elsewhere")), `without both the runs find stopped turns that are read (${both.length})`);
}

// ------------------------------------------------------------------------------ 3
// The fake page. F.paint(step) turns one observation of a fixture into DOM and fibers, all in
// one go as a React commit does.
const FAKE = String.raw`
(() => {
  const F = window.F = { clicks: [], raf: 0, opts: {}, toasts: [], listeners: 0 };
  // Never answers, as in a hidden window: nothing may depend on it.
  window.requestAnimationFrame = () => { F.raf++; return 0; };
  const add = window.addEventListener, rem = window.removeEventListener;
  window.addEventListener = function (...a) { F.listeners++; return add.apply(this, a); };
  window.removeEventListener = function (...a) { F.listeners--; return rem.apply(this, a); };
  if (window.navigation) for (const [name, d] of [["addEventListener", 1], ["removeEventListener", -1]]) { const f = navigation[name].bind(navigation); navigation[name] = (...a) => { F.listeners += d; return f(...a); }; }
  const Native = window.MutationObserver; F.observers = 0;
  window.MutationObserver = class extends Native { constructor(f) { super(f); F.observers++; } disconnect() { F.observers--; super.disconnect(); } };
  // Warnings go to both channels, notes of normal events to the second one only.
  F.warns = []; console.warn = (m) => F.warns.push(String(m));
  F.diags = []; window.cdbExtra = { diag: (m) => { F.diags.push(String(m)); return Promise.resolve(true); } };
  // Time under the test's control: nothing passes but by F.advance(ms), so a slow machine
  // changes nothing. held: timers never fire (a hidden window is late with them).
  F.breathe = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
  F.virtual = (held) => {
    let now = performance.now(), q = [], n = 1e6;
    performance.now = () => now;
    window.setTimeout = (f, ms, ...a) => { q.push({ id: ++n, at: now + (Number(ms) || 0), f, a }); return n; };
    window.clearTimeout = (id) => { q = q.filter((t) => t.id !== Number(id)); };
    F.advance = async (ms) => {
      await F.breathe(); // what was just painted is seen before any time passes
      const end = now + ms;
      for (;;) {
        const t = held ? null : q.filter((x) => x.at <= end).sort((x, y) => x.at - y.at)[0];
        if (!t) break;
        q = q.filter((x) => x !== t); now = Math.max(now, t.at); t.f(...t.a); await F.breathe();
      }
      now = end; await F.breathe();
    };
    // Every lock asked for so far is answered before a later question to the lock manager is.
    F.settle = async () => { for (let i = 0; i < 3; i++) { await navigator.locks.query(); await F.breathe(); await F.breathe(); } };
  };
  const el = (html) => { const t = document.createElement("template"); t.innerHTML = html; return t.content.firstElementChild; };
  const uuid = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  F.realId = (id) => id.startsWith("chat-") ? uuid(id.slice(5)) : id === "new" ? "new" : "local_" + id;
  const pathOf = (v) => v.kind === "chat" ? (v.id === "new" ? "/new" : "/chat/" + F.realId(v.id)) : v.kind === "cowork" ? "/cowork/" + F.realId(v.id) : "/epitaxy/" + F.realId(v.id);

  // --- fibers: a DOM node points at the STALE copy; the current one is reached from the
  // root's stateNode.current (measured in the desktop app on 2026-12-29).
  let hostRoot, turns = new Map();
  function hang(parent, now, stale) {
    const f = { memoizedProps: now, child: null, sibling: parent.child, return: parent };
    f.alternate = { memoizedProps: stale || now, child: null, sibling: null, return: parent.alternate || parent, alternate: f };
    parent.child = f;
    return f;
  }
  function chain(node, list, lost) {
    let at = hostRoot;
    for (const [now, stale] of [...list].reverse()) at = hang(at, now, stale);
    const leaf = hang(at, {});
    node.__reactFiber$t = leaf.alternate;
    if (lost) hostRoot.child = hostRoot.child.sibling; // the way down from the root is gone
  }

  // --- panes
  const panes = [];
  const SHELL = {
    chat: '<div class="pane"><div data-autoscroll-container><div role="feed" data-find-provider-scope=""></div></div><div class="say"></div><div class="box"></div></div>',
    code: '<div class="pane"><div data-testid="epitaxy-virtual-transcript"><div role="feed"><div data-testid="transcript-rows"></div><div data-testid="transcript-after-rows"><div data-transcript-tail><div data-transcript-tail-turn>' +
      '<div data-testid="transcript-tail-actions" data-transcript-last-row-controls></div></div></div></div></div></div><div class="say"></div><div class="box"></div></div>'
  };
  const BOX = {
    chat: '<div data-composer-card-holder><div data-cds="ChatComposer"><textarea></textarea><button data-testid="chat-input-stop">stop</button></div></div>',
    code: '<div class="epitaxy-prompt"><div data-cds="ChatComposer"><textarea></textarea><button data-testid="code-prompt-stop">stop</button></div></div>'
  };
  const wrapRow = (inner) => el('<div data-testid="transcript-row" data-rs-index="0"><div role="article">' + inner + '</div></div>');
  function pane(i, kind) {
    const shape = kind === "code" ? "code" : "chat";
    let p = panes[i];
    if (p && p.shape !== shape) { p.box.remove(); p = null; }
    if (!p) {
      p = panes[i] = { shape, box: el(SHELL[shape]), turns: [], id: null };
      document.getElementById("root").append(p.box);
      p.feed = p.box.querySelector(shape === "code" ? '[data-testid="transcript-rows"]' : '[role="feed"]');
      p.tail = p.box.querySelector('[data-testid="transcript-tail-actions"]');
      p.root = p.box.querySelector(shape === "code" ? '[data-testid="epitaxy-virtual-transcript"]' : '[role="feed"]');
      p.say = p.box.querySelector(".say"); p.composer = p.box.querySelector(".box");
      p.composer.append(el(BOX[shape]));
    }
    return p;
  }
  const rowHtml = (key, first) => '<div data-testid="assistant-message" data-cds="AssistantMessage" data-turn-key="' + key + '"' + (first ? ' data-is-streaming="true"' : "") + '>SECRET words</div>';
  function turnOf(p, key) {
    let t = p.turns.find((x) => x.key === key);
    if (!t) {
      p.feed.append(wrapRow('<div data-testid="user-message">question</div>'));
      const w = wrapRow(rowHtml(key, true));
      t = { key, rows: [w.querySelector("[data-turn-key]")], streaming: null, control: null };
      p.feed.append(w);
      p.turns.push(t);
    }
    return t;
  }
  function setAttr(n, name, value) { if (value === null) { if (n.hasAttribute(name)) n.removeAttribute(name); } else if (n.getAttribute(name) !== value) n.setAttribute(name, value); }

  // The control plays 60 ms after a press (measured: 45 to 70 ms).
  function control(p, t) {
    const code = p.shape === "code";
    const b = el('<button data-testid="' + (code ? "epitaxy-read-aloud" : "action-bar-read-aloud") + '">r</button>');
    b.addEventListener("click", (e) => {
      F.clicks.push({ key: t.key, at: performance.now(), trusted: e.isTrusted, writing: t.rows.some((r) => r.dataset.isStreaming === "true") });
      setTimeout(() => { panes.forEach((q) => q && q.turns.forEach((x) => { x.play = null; })); t.play = "playing"; drawAll(); }, 60);
    });
    return b;
  }
  const LABEL = { idle: "Read aloud", playing: "Pause", paused: "Resume" };
  function draw(p, t) {
    const b = t.control, s = t.play || t.button.state;
    if (p.shape === "code") setAttr(b, "aria-label", F.opts.german ? "Vorlesen" : LABEL[s] || "Read aloud");
    else { setAttr(b, "aria-label", "Read aloud"); setAttr(b, "data-state", s); }
    setAttr(b, "data-press-renders-now", s === null ? "" : null);
    setAttr(b, "aria-disabled", t.button.disabled ? "true" : null);
    b.dataset.s = s || "";
  }
  function drawAll() { panes.forEach((p) => p && p.turns.forEach((t) => t.control && draw(p, t))); fibers(); }

  function paintRow(p, v) {
    const r = v.row;
    // The reply goes on under another key (an error turn, see CASES).
    if (F.opts.rekey && r && r.turnKey === F.opts.rekey) { const t = p.turns.at(-1); t.key = r.turnKey; t.rows.forEach((x) => { x.dataset.turnKey = t.key; }); }
    if (!r) { p.feed.replaceChildren(); p.turns = []; if (p.tail) p.tail.replaceChildren(); return; }
    // Another chat: its rows replace the old ones.
    if (p.rowsOf !== v.id && p.turns.length && !p.turns.some((t) => t.key === r.turnKey)) { p.feed.replaceChildren(); p.turns = []; }
    p.rowsOf = v.id;
    const fresh = !p.turns.some((t) => t.key === r.turnKey), t = turnOf(p, r.turnKey);
    // Code: the next API message of a turn is another row with the same key and no streaming attribute.
    if (p.shape === "code" && !fresh && r.streaming === "true" && t.streaming === "false") {
      const w = wrapRow(rowHtml(t.key, false)); p.feed.append(w); t.rows.push(w.querySelector("[data-turn-key]"));
    }
    setAttr(t.rows[0], "data-is-streaming", r.streaming);
    t.rows.forEach((x) => setAttr(x, "data-busy", r.busy ? "" : null));
    t.streaming = r.streaming;
    t.old = t.turn;
    t.turn = { key: F.opts.otherTurn ? "turn-other" : t.key, status: r.status, annotations: p.shape === "code" ? { code: {} } : { chat: r.stopReason ? { stopReason: r.stopReason } : {} } };
    if (r.end) t.turn.end = r.end === "unknown" ? { raw: "x" } : { reason: r.end, raw: "x" };
    // Actions. Code: the newest turn's are in the tail outlet, older ones move to their last row.
    if (p.tail) {
      const before = p.turns.at(-2) || (v.button ? null : t);
      if (before && before.control && p.tail.contains(before.control)) before.rows.at(-1).append(before.control);
      if (!v.button) p.tail.replaceChildren();
    }
    if (p.tail && r.end === "error") p.tail.replaceChildren(el('<div data-cds="MessageActions"><button>copy</button></div>'));
    if (!v.button) { if (t.control && p.shape === "chat") { t.control.closest('[data-cds="MessageActions"]').parentNode.remove(); t.control = null; } return; }
    t.button = v.button;
    if (!t.control) {
      t.control = control(p, t);
      if (p.tail) p.tail.replaceChildren(el("<button>copy</button>"), t.control);
      else { const bar = el('<div><div data-cds="MessageActions" data-testid="message-actions"><button>copy</button></div></div>'); bar.firstChild.append(t.control); t.rows[0].append(bar); }
    } else if (p.tail && !p.tail.contains(t.control)) p.tail.replaceChildren(el("<button>copy</button>"), t.control);
    if (!p.tail) t.control.closest('[data-cds="MessageActions"]').parentNode.className = v.button.visible ? "" : "invisible";
    draw(p, t);
  }

  // The status element: text in place, as React does. In Chat its props name the chat.
  function paintStatus(p, v) {
    // The end text comes with the stop reason, before the row turns "false": 106 to 291 ms
    // (browser on claude.ai, 2026-12-29), 100 to 195 ms in the desktop app (2026-12-30).
    const running = !!v.row && v.row.streaming === "true" && !v.row.stopReason;
    const a = p.shape === "code" ? v.announcer : { isStreaming: running, userStopped: false };
    p.status = a;
    if (!a) { if (p.ann) { p.ann.remove(); p.ann = null; } return; }
    if (!p.ann) {
      p.ann = el('<div role="status" class="sr-only" data-testid="response-status-announcer"><span>x</span></div>');
      if (F.opts.renamedStatus) p.ann.dataset.testid = "renamed";
      (F.opts.looseStatus ? document.getElementById("aside") : p.say).append(p.ann);
    }
    const text = p.ann.firstChild.firstChild, want = a.isStreaming ? "Claude is responding" : a.userStopped ? "interrupted" : "Claude finished the response";
    if (text.nodeValue !== want) text.nodeValue = want;
  }
  function paintComposer(p, v, step) {
    if (p.shape === "code") {
      const card = v.composerBusy === null;
      if (card !== !!p.card) { p.card = card; p.composer.replaceChildren(el(card ? '<div data-approval-card-root><button>Allow</button></div>' : BOX.code)); }
      if (card) return;
      p.composer.firstElementChild.setAttribute("data-session-id", F.opts.composerAs || F.realId(v.id));
    }
    const c = p.composer.querySelector('[data-cds="ChatComposer"]');
    setAttr(c, "data-busy", (p.shape === "code" ? v.composerBusy : !!v.row && v.row.busy) ? "" : null);
    const holder = p.composer.querySelector("[data-composer-card-holder]");
    // Dictation, measured in the desktop app 20.3155.2 on 2026-12-30 (fake microphone): Chat sets the holder's
    // attribute, the finish button and the waveform; Code the waveform only. No cancel button.
    if (holder) { setAttr(holder, "data-voice-call", step.voiceCall ? "" : null); setAttr(holder, "data-dictating", step.dictation ? "" : null); }
    if (!!step.dictation !== !!c.querySelector('[data-cds="ChatComposerDictation"]')) {
      if (!step.dictation) c.querySelectorAll('[data-cds="ChatComposerDictation"],[data-testid="dictation-finish"]').forEach((n) => n.remove());
      else { c.append(el('<div data-cds="ChatComposerDictation">~</div>')); if (holder) c.append(el('<button data-testid="dictation-finish">ok</button>')); }
    }
  }
  // The transcript's props, measured in the desktop app 20.3155.2 on 2026-12-30:
  // isResponding turns false in the commit that brings the new tail control. An assistant
  // entry's id is the turn key; provisionalMessageId while one of its messages is written;
  // turnEnded at every end; turnClosedByClaude at a normal end and not after a stop.
  function entries(p) {
    const out = [];
    p.turns.forEach((t, i) => {
      const last = i === p.turns.length - 1, over = !last || !p.responding || t.over;
      if (last && over && !p.responding) t.over = true;
      out.push({ id: "own-" + t.key, author: "user", items: [{}], timestamp: "x" });
      const bad = t.stopped || (last && p.stopped);
      if (last && p.stopped && over) t.stopped = true;
      out.push({ id: t.key, author: "assistant", items: t.rows.map(() => ({})), ...(t.streaming === "true" ? { provisionalMessageId: t.key } : { sourceUuid: "s", timestamp: "x" }),
        ...(over && t.streaming !== "true" ? { turnEnded: true, ...(bad ? {} : { turnClosedByClaude: true }) } : {}) });
    });
    if (p.responding && p.turns.length && p.turns.at(-1).over) out.push({ id: "own-next", author: "user", items: [{}] });
    return out;
  }
  // Every stale copy says the opposite of the current one or names what was before.
  function fibers() {
    hostRoot = { memoizedProps: {}, child: null, sibling: null, return: null, alternate: null };
    hostRoot.stateNode = { current: hostRoot };
    hang(hostRoot, { value: { getToasts: () => F.toasts, subscribe() {} } });
    for (const p of panes) {
      if (!p || !p.id) continue;
      if (p.shape === "code" && !F.opts.noSessionProps) {
        const list = entries(p);
        chain(p.root, [[{ sessionId: F.realId(p.id), entries: list, isResponding: p.responding }, { sessionId: "local_old", entries: list.map((e) => ({ ...e, turnEnded: true, turnClosedByClaude: true })), isResponding: !p.responding }]]);
      }
      else chain(p.root, []);
      for (const t of p.turns) {
        t.rows.forEach((r) => t.turn && chain(r, [[{ turn: t.turn }, { turn: t.old || { ...t.turn, status: "streaming" } }]], F.opts.lostTurn));
        if (t.control) {
          const s = t.control.dataset.s, label = t.control.getAttribute("aria-label");
          chain(t.control, [[p.shape === "code" && !F.opts.german ? { label, icon: s === "playing" ? "Pause" : "Speaker" } : {}], [{ messageUuid: "entry" }],
            [{ turn: { key: t.key, annotations: { code: p.shape === "code" ? { isTurnTail: true, ...(t === p.turns.at(-1) ? { isLast: true, isLatestTurn: true } : {}) } : undefined } } }]]);
        }
      }
      // An inactive Code pane: the component around the status element is there without a DOM
      // node, and the element it would draw hangs in the props of its child (static, cf74bc599;
      // its values: measured in the desktop app on 2026-12-30).
      if (p.shape === "code" && !p.ann && !F.opts.noSilent) {
        const q = { isStreaming: p.responding, userStopped: p.stopped };
        hang(hang(hostRoot, { speaks: false, sessionId: F.realId(p.id), stopRow: undefined, isStreaming: q.isStreaming }, { speaks: false, sessionId: F.realId(p.id), isStreaming: !q.isStreaming }),
          { speaks: false, children: { props: q } }, { speaks: false, children: { props: { isStreaming: !q.isStreaming, userStopped: !q.userStopped } } });
      }
      if (F.opts.foreign && !p.ann) {
        if (!p.foreign) { p.foreign = el('<div role="status" class="sr-only" data-testid="response-status-announcer"><span>x</span></div>'); p.say.append(p.foreign); }
        chain(p.foreign, [[{ isStreaming: false, userStopped: true, conversationUuid: "" }], [{ speaks: true, sessionId: "local_new", isStreaming: false }]]);
      }
      if (p.ann) {
        const a = p.status, conv = p.shape === "code" ? "" : p.id === "new" ? "draft" : F.realId(p.id);
        chain(p.ann, [[{ isStreaming: a.isStreaming, userStopped: a.userStopped, conversationUuid: conv }, { isStreaming: !a.isStreaming, userStopped: !a.userStopped, conversationUuid: "" }],
          ...(p.shape === "code" && !F.opts.unnamedStatus ? [[{ speaks: true, sessionId: F.opts.statusOf || F.realId(p.id), isStreaming: a.isStreaming }]] : [])], F.opts.lostStatus);
      }
    }
  }

  F.paint = (step) => {
    if (step.views[0] && location.pathname !== pathOf(step.views[0])) history.pushState(null, "", pathOf(step.views[0]));
    step.views.forEach((v, i) => {
      const p = pane(i, v.kind);
      p.id = v.id; p.box.style.display = "";
      const key = v.row && v.row.turnKey;
      if (p.key !== key) { p.key = key; p.stopped = false; }
      if (v.stopPressed || v.escape) p.pressed = key;
      F.painted = (F.painted || 0) + (i ? 0 : 1);
      p.responding = v.announcer ? v.announcer.isStreaming === true : !!v.row && !v.button;
      if (v.announcer) p.stopped = v.announcer.userStopped === true;
      else if (!p.responding && (p.pressed === key || (F.opts.stoppedElsewhere && key === F.opts.stoppedElsewhere) || (F.opts.stoppedFrom && key === "turn-B" && F.painted > F.opts.stoppedFrom))) p.stopped = true;
      paintRow(p, v); paintStatus(p, v); paintComposer(p, v, step);
    });
    panes.forEach((p, i) => { if (p && i >= step.views.length) p.box.style.display = "none"; });
    if (step.limitNotice) { F.toasts.push({ id: "toast-" + F.toasts.length, uniqueKey: "read-aloud-rate-limited" }); panes.forEach((p) => p && p.turns.forEach((t) => { t.play = null; t.control && draw(p, t); })); }
    // Upstream numbers the articles of a transcript (static, chunks caeeae807 and cf74bc599).
    panes.forEach((p) => { const list = p ? [...p.feed.querySelectorAll('[role="article"]')] : []; const away = p && F.opts.unmounted ? p.turns.at(-1).rows.filter((r) => !r.isConnected).length : 0; list.forEach((a, i) => { a.dataset.messagePosition = i + 1; a.dataset.messageCount = list.length + away; }); });
    if (F.opts.noEndMark) document.querySelectorAll("[data-message-count]").forEach((n) => { delete n.dataset.messageCount; delete n.dataset.messagePosition; });
    // Scrolled far up, measured in the desktop app 20.3155.2 on 2026-12-30 (9,500 px, the view at
    // the top): the list keeps the newest row however far away it is; a turn of several rows
    // loses the others, and data-is-streaming with the first of them.
    if (F.opts.farUp) panes.forEach((p) => p && p.turns.at(-1).rows.slice(0, -1).forEach((r) => r.isConnected && r.closest('[data-testid="transcript-row"]').remove()));
    // The newest row itself out of the page: not seen live, kept as the case of a changed list.
    if (F.opts.unmounted) panes.forEach((p) => p && p.turns.at(-1).rows.forEach((r) => r.closest('[data-testid="transcript-row"]').remove()));
    if (F.opts.noTail) panes.forEach((p) => { const n = p && p.box.querySelector('[data-testid="transcript-tail-actions"]'); if (n) n.dataset.testid = "renamed"; });
    fibers();
    F.paintedAt = performance.now();
  };
  // The Chat page stays mounted, without a box, behind the Code tab (measured in the desktop app on 2026-12-29).
  F.behind = () => {
    const d = el('<div style="display:none"><div role="feed">' + rowHtml("turn-hidden", true) + '</div><div role="status" data-testid="response-status-announcer">Claude is responding</div>' + BOX.chat + '</div>');
    d.querySelector('[data-cds="ChatComposer"]').setAttribute("data-busy", "");
    d.querySelector("[data-turn-key]").setAttribute("data-busy", "");
    document.body.append(d);
  };
  F.spot = (i, sel) => { const n = panes[i].box.querySelector(sel); n.focus(); const r = n.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  F.command = () => {
    return window.__cdbChat.command("auto-read", "status").result ?? null;
  };
})();`;
// Answers of the kit that say "cannot be told", at a moment a case chooses: F.shim is
// { newest: false }, { writing: null } or { state: "unknown" }.
const SHIM = String.raw`(() => {
  const real = window.__cdbChat, S = () => F.shim || {};
  const reply = (r) => { if (!r) return r; const o = { ...r }; for (const k of ["newest", "writing"]) if (k in S()) o[k] = S()[k]; return o; };
  const kit = { ...real, newestReply: (o) => reply(real.newestReply(o)) };
  kit.readAloud = { ...real.readAloud, newest: (o) => { const n = real.readAloud.newest(o); return n && { ...n, reply: reply(n.reply) }; },
    info: (b) => S().state === "unknown" ? { state: "unavailable", reason: "unknown" } : real.readAloud.info(b) };
  kit.define = (id, d) => real.define(id, { ...d, start: (_k, o) => d.start(kit, o), stop: () => d.stop(kit) });
  window.__cdbChat = kit;
})();0`;
// The outlet's control is never pressed for a reply that is not in the page (measured 2026-12-30: it always is).
if (/pressTail/.test(kitSrc + pageSrc)) throw new Error("pressTail was taken out on 2026-12-30, see baseline/AUTO_READ_ANCHORS.md");
const HTML = `<!doctype html><html><head><meta charset="utf-8"><style>.invisible{visibility:hidden}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden}.pane{border:1px solid}</style></head>
<body><div id="root"></div><div id="aside"></div><script>${FAKE}</script></body></html>`;

// What the page script tells the rules, kept for the comparison with what was painted.
const SPY = `
;(function () { var real = createAutoReadRules; window.__seen = [];
createAutoReadRules = function (o) { var r = real(o); return { state: r.state, observe: function (x) { window.__seen.push(JSON.parse(JSON.stringify(x, function (k, v) { return v === undefined ? "undefined" : v; }))); return r.observe(x); } }; }; })();
`;
// Rules under the control of a test: answers whatever window.__next holds.
const PUPPET = `
function createAutoReadRules() { window.__seen = []; window.__next = []; return {
  observe: function (o) { window.__seen.push(o && JSON.parse(JSON.stringify(o, function (k, v) { return v === undefined ? "undefined" : v; }))); return window.__next.splice(0); }, state: function () { return { paused: false }; } }; }
`;
const withRules = (page = pageSrc) => rulesSrc + SPY + page;
const withPuppet = (page = pageSrc) => PUPPET + page;

const fixture = (name) => readFileSync(join(HERE, "fixtures/auto-read", name + ".jsonl"), "utf8").split("\n")
  .filter((l) => l.trim() && !l.startsWith("//")).map((l) => JSON.parse(l));

// --- DevTools over its WebSocket
class Browser {
  static async start(bin) {
    const b = new Browser();
    b.server = createServer((_q, r) => { r.setHeader("Content-Type", "text/html"); r.end(HTML); });
    await new Promise((r) => b.server.listen(0, "127.0.0.1", r));
    b.origin = "http://127.0.0.1:" + b.server.address().port;
    b.proc = spawn(bin, ["--headless", "--disable-gpu", "--no-sandbox", "--no-first-run", "--mute-audio", "--window-size=900,700",
      "--user-data-dir=" + join(tmp, "profile"), "--remote-debugging-port=0", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
    b.closed = new Promise((r) => b.proc.on("exit", r));
    process.on("exit", () => b.proc.kill("SIGKILL"));
    const url = await new Promise((res, rej) => {
      let err = "";
      b.proc.stderr.on("data", (d) => { err += d; const m = /DevTools listening on (ws:\S+)/.exec(err); if (m) res(m[1]); });
      b.proc.on("exit", () => rej(new Error("Chromium ended: " + err.slice(-300))));
      setTimeout(() => rej(new Error("Chromium did not start")), 120000).unref();
    });
    b.ws = new WebSocket(url);
    await new Promise((r, j) => { b.ws.onopen = r; b.ws.onerror = j; });
    b.n = 0; b.waiting = new Map(); b.events = [];
    b.ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (!d.id) { b.events.forEach((f) => f(d)); return; }
      const w = b.waiting.get(d.id); b.waiting.delete(d.id);
      if (d.error) w.rej(new Error(w.method + ": " + d.error.message)); else w.res(d.result);
    };
    return b;
  }
  send(method, params = {}, sessionId) {
    return new Promise((res, rej) => { const id = ++this.n; this.waiting.set(id, { res, rej, method }); this.ws.send(JSON.stringify({ id, method, params, sessionId })); });
  }
  context() { return this.send("Target.createBrowserContext").then((r) => r.browserContextId); }
  async page(context, path = "/") {
    const { targetId } = await this.send("Target.createTarget", { url: this.origin + path, browserContextId: context, newWindow: true });
    const { sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true });
    const send = (m, p) => this.send(m, p, sessionId);
    const p = {
      send, targetId,
      eval: async (expression) => {
        const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description || r.exceptionDetails.text) + "\n in " + expression.slice(0, 80));
        return r.result.value;
      },
      ready: async () => { for (let i = 0; i < 200; i++) { if (await p.eval("!!window.F && document.readyState === 'complete'").catch(() => false)) return; await sleep(25); } throw new Error("page did not load"); },
      inject: async (src) => {
        // Walks through the whole React tree are counted.
        await p.eval(kitSrc.replace("function fiberFind(test) {", "function fiberFind(test) { if (window.F) F.walked = (F.walked || 0) + 1;") + "\n;0");
        if (await p.eval("!!F.opts.shim")) await p.eval(SHIM);
        // As featureCode() in js/chat_page_kit_main.js.
        return p.eval('(function () { var k = window.__cdbChat; if (!k.defined("auto-read")) { (function () {\n' + src + '\n})(); }\nreturn k.apply("auto-read", {}); })()');
      },
      off: () => p.eval('__cdbChat.apply("auto-read", null)'), on: () => p.eval('__cdbChat.apply("auto-read", {})'),
      paint: (step) => p.eval("F.paint(" + JSON.stringify(step) + ")"),
      click: async (sel, pane = 0) => {
        const [x, y] = await p.eval(`F.spot(${pane}, ${JSON.stringify(sel)})`);
        for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      },
      escape: async (sel, pane = 0) => {
        await p.eval(`F.spot(${pane}, ${JSON.stringify(sel)})`);
        for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      }
    };
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await p.ready();
    return p;
  }
  async stop() { try { await this.send("Browser.close"); } catch {} await Promise.race([this.closed, sleep(5000)]); this.proc.kill("SIGKILL"); this.server.close(); }
}

// What the rules must be told for a painted step. The kit gives no control of a reply that is
// being written (classic chats draw one, invisible).
const facts = (step) => step.views.map((v) => ({
  kind: v.kind, id: v.id, row: v.row,
  button: v.row && (v.row.busy || v.row.streaming === "true") ? null : v.button,
  announcer: v.announcer, composerBusy: v.composerBusy
}));
const sorted = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));

const STOP = '[data-testid="chat-input-stop"],[data-testid="code-prompt-stop"]';
// Plays the steps; returns what happened. o.cap: longest pause; o.at: { index: (page) => ... } before a step.
// stall: by how much the slowest step came late. The rules' own times are real ones.
async function play(p, steps, o = {}) {
  const wrong = [];
  let compared = 0, stall = 0;
  for (let i = 0; i < steps.length; i++) {
    const from = Date.now(), s = steps[i], next = steps[i + 1], gap = next ? Math.min(next.now - s.now, o.cap || 260) : 0;
    if (o.at && o.at[i]) await o.at[i](p);
    if (s.enabled === false) await p.off(); else if (i && steps[i - 1].enabled === false) await p.on();
    await p.paint(s);
    for (let v = 0; v < s.views.length; v++) {
      if (s.views[v].stopPressed) await p.click(STOP, v);
      if (s.views[v].escape) await p.escape("textarea", v);
    }
    await sleep(gap);
    stall = Math.max(stall, Date.now() - from - gap);
    // Enough time for the shared look: the picture must be the painted one.
    if (!o.loose && s.enabled !== false && gap >= 200) {
      compared++;
      const seen = await p.eval("(function () { var o = __seen[__seen.length - 1]; return { views: o.views, voiceCall: o.voiceCall, dictation: o.dictation, ids: " + JSON.stringify(s.views.map((v) => v.id)) + ".map(F.realId) }; })()");
      const got = seen.views.map((v) => ({ kind: v.kind, id: s.views[seen.ids.indexOf(v.id)]?.id, row: v.row, button: v.button, announcer: v.announcer, composerBusy: v.composerBusy }));
      // At the end of a turn in an inactive pane its status comes from another place.
      got.forEach((g, n) => { if (g.kind === "code" && s.views[n] && !s.views[n].announcer && g.button && sorted(g.announcer) === '{"isStreaming":false,"userStopped":false}') g.announcer = null; });
      // A control that was pressed plays by now.
      const a = sorted(got).replaceAll('"state":"playing"', '"state":"idle"'), b = sorted(facts(s)).replaceAll('"state":"playing"', '"state":"idle"');
      if (a !== b) wrong.push(`step ${i}: read ${a} painted ${b}`);
    }
  }
  await sleep(o.after || 350);
  const r = await p.eval("({ clicks: F.clicks, paintedAt: F.paintedAt, raf: F.raf, warns: F.warns, diags: F.diags, status: F.command(), off: __cdbChat.command('auto-read', 'status').reason === 'off' })");
  return { ...r, wrong, compared, stall };
}

const S = (name, edit) => { const s = fixture(name); return edit ? edit(s) : s; };
const each = (f) => (s) => s.map((o, i) => ({ ...o, views: o.views.map((v) => f(v, i, o)) }));
const idle = (id, ann) => ({ kind: "code", id, row: { turnKey: "turn-X", streaming: "false", busy: false, status: "complete", stopReason: null, end: null }, button: { turnKey: "turn-X", state: "idle", disabled: false, visible: true }, announcer: ann ? { isStreaming: false, userStopped: false } : null, composerBusy: false });
// The recording kept only the pane whose turn ran; the other one is idle here and gets the
// status element when it is clicked.
const beside = (s) => s.map((o) => ({ ...o, views: [idle("code-2", !o.views[0].announcer), ...o.views] }));

// [name, { steps, spoken: turn keys, silent: { reason: n }, ... }]
const CASES = {
  "chat: normal end, the id arrives on the way": { steps: S("chat-normal-end"), spoken: ["turn-A"] },
  "chat: stop button, 0.6 s without a mark": { steps: S("chat-stop-button"), cap: 700, silent: { "stop-pressed": 1 } },
  "chat: stopped elsewhere, 0.6 s without a mark": { steps: S("chat-stopped-elsewhere"), cap: 700, silent: { "end:interrupted": 1 } },
  "chat: Escape does not stop it": { steps: S("chat-escape"), spoken: ["turn-A"] },
  "chat: opened from history, five switches": { steps: S("chat-history-switches"), cap: 350 },
  "chat: /new and back": { steps: S("chat-new-and-back"), cap: 400 },
  "chat: short reply": { steps: S("chat-short-reply"), spoken: ["turn-A"] },
  "chat: first reply in the app": { steps: S("chat-first-reply-app"), spoken: ["turn-A"] },
  "chat: stop button in the app, 477 ms without a mark": { steps: S("chat-stop-button-app"), cap: 500, silent: { "stop-pressed": 1 } },
  "code: first turn of a session in the app": { steps: S("code-first-turn-app"), cap: 300, spoken: ["turn-A"] },
  "code: stop while a tool runs, in the app": { steps: S("code-stop-in-tool-app"), cap: 300, silent: { "stop-pressed": 1 } },
  "chat: classic shape (not measured live)": { steps: S("chat-classic-shape"), spoken: ["turn-A"], loose: true },
  "chat: stopped at the length limit": { steps: S("chat-length-limit"), silent: { "stop-reason:max_tokens": 1 } },
  "chat: voice call": { steps: S("chat-voice-call"), silent: { "voice-call": 1 } },
  "chat: dictation at the moment of speaking": { steps: S("chat-dictation"), silent: { dictation: 1 } },
  "chat: a control that refuses (voice call)": { steps: S("chat-button-disabled"), silent: { "voice-call": 1 } },
  "chat: the user was faster": { steps: S("chat-user-was-faster"), silent: { "already-playing": 1 } },
  "chat: leave and return": { steps: S("chat-leave-and-return"), silent: { "left-view": 1 } },
  "chat: the turn cannot be read": { steps: S("chat-short-reply"), opts: { lostTurn: true }, loose: true, after: 5600, silent: { "timeout:end-unknown": 1 }, warned: ["unknown-turn"] },
  "cowork: not measured, so silent by code, even with a normal stop reason": { steps: S("chat-short-reply", each((v) => ({ ...v, kind: "cowork", id: "cw" }))), loose: true, unknown: ["cowork-not-measured"], noted: ["cowork-not-measured"] },
  "chat: the page marks no end of the transcript": { steps: S("chat-short-reply"), opts: { noEndMark: true }, loose: true, unknown: ["newest"], warned: ["unknown-newest"] },
  "code: tool run with false ends, every stale copy lies": { steps: S("code-tool-run"), cap: 300, spoken: ["turn-B"] },
  "code: stop button": { steps: S("code-stop-button"), cap: 300, silent: { "stop-pressed": 1 } },
  "code: stop button before the row exists": { steps: S("code-stop-before-row"), cap: 300, silent: { "stop-pressed": 1 } },
  "code: Escape": { steps: S("code-escape"), cap: 300, silent: { "escape-pressed": 1 } },
  "code: stopped elsewhere, only the current copy tells": { steps: S("code-stopped-elsewhere"), cap: 300, silent: { "user-stopped": 1 } },
  "code: permission prompt": { steps: S("code-permission-prompt"), cap: 600, spoken: ["turn-B"] },
  "code: merged second message": { steps: S("code-merged-second-message"), cap: 300, spoken: ["turn-C"], silent: { superseded: 1 } },
  "code: inactive pane of a split view": { steps: S("code-inactive-pane", beside), cap: 300, spoken: ["turn-B"] },
  "code: stop press, then the other pane": { steps: S("code-inactive-pane-stopped", beside), cap: 300, silent: { "stop-pressed": 1 } },
  "code: split view, status outside both panes, named by its session": { steps: S("code-inactive-pane", beside), opts: { looseStatus: true }, cap: 300, spoken: ["turn-B"] },
  "code: split view, status outside both panes, nobody named": { steps: S("code-inactive-pane", beside), opts: { looseStatus: true, unnamedStatus: true }, cap: 300, loose: true, after: 5600, silent: { "timeout:announcer-unknown": 1 } },
  "code: the current announcer copy cannot be told": { steps: S("code-tool-run"), opts: { lostStatus: true }, cap: 300, loose: true, after: 5600, silent: { "timeout:announcer-unknown": 1 } },
  "code: the newest reply is not drawn at its end (newest: false)": { steps: S("code-tool-run"), opts: { shim: true }, at: { 7: (p) => p.eval("F.shim = { newest: false }") }, cap: 300, loose: true, after: 5600, silent: { "out-of-sight": 1 } },
  "code: scrolled up, the newest reply left the page before its end": { steps: S("code-tool-run"), at: { 7: (p) => p.eval("F.opts.unmounted = true") }, cap: 300, loose: true, after: 5600, silent: { "out-of-sight": 1 } },
  "code: no tail outlet, so whether it is being written cannot be told": { steps: S("code-tool-run"), opts: { noTail: true }, cap: 300, loose: true, after: 5600, silent: { "timeout:row-unknown": 1 } },
  "code: a control of unknown state (German page, no component props)": { steps: S("code-tool-run"), opts: { german: true }, cap: 300, loose: true, after: 5600, silent: { "timeout:button-not-idle": 1 } },
  "code: scrolled far up, a turn of several rows": { steps: S("code-tool-run"), opts: { farUp: true }, cap: 300, loose: true, spoken: ["turn-B"] },
  "code: scrolled far up, stopped by Escape": { steps: S("code-escape"), opts: { farUp: true }, cap: 300, loose: true, silent: { "escape-pressed": 1 } },
  // Measured in the desktop app 20.3155.2 on 2026-12-30: the app's own CLI process was
  // killed. The row gets a new key in the commit of the end: incomplete, end "error", no control,
  // not stopped by the user. That the outlet holds other actions is inferred, see test-chat-page-kit.mjs.
  "code: a turn that ends in an error, under a new key": { steps: S("code-tool-run", (s) => [...s.slice(0, 7), { ...s[7], views: [{ ...s[7].views[0], button: null, row: { ...s[7].views[0].row, turnKey: "turn-E", status: "incomplete", end: "error" } }] }]), opts: { rekey: "turn-E" }, cap: 300, after: 5600, silent: { "end:error": 1 } },
  "code: a reply that vanishes for another one without an end mark": { steps: S("code-tool-run", (s) => [...s.slice(0, 7), { ...s[7], views: [{ ...s[7].views[0], button: null, row: { ...s[7].views[0].row, turnKey: "turn-E" } }] }]), opts: { rekey: "turn-E" }, cap: 300, after: 5600, silent: { "out-of-sight": 1 } },
  "code: stopped on another device, its pane inactive": { steps: S("code-inactive-pane", beside), opts: { stoppedElsewhere: "turn-B" }, cap: 300, silent: { "user-stopped": 1 } },
  "code: inactive pane, its status is not where it was": { steps: S("code-inactive-pane", beside), opts: { noSilent: true }, cap: 300, loose: true, after: 5600, silent: { "timeout:announcer-unknown": 1 } },
  // A new pane without a transcript: its status element lies in the box around the only transcript.
  "code: another session's status in this pane's box": { steps: S("code-inactive-pane"), opts: { foreign: true }, cap: 300, loose: true, spoken: ["turn-B"] },
  "code: its status element is gone, the turn ends normally": { steps: S("code-tool-run"), opts: { renamedStatus: true }, cap: 300, loose: true, after: 5600, silent: { "timeout:announcer-unknown": 1 } },
  "code: its status element is gone, stopped elsewhere": { steps: S("code-stopped-elsewhere"), opts: { renamedStatus: true }, cap: 300, loose: true, after: 5600, silent: { "timeout:announcer-unknown": 1 } },
  // Several rows, the first one out of the page: no data-is-streaming at all, only data-busy.
  "code: armed by data-busy alone, stopped on another device, its pane inactive": { steps: S("code-inactive-pane", (s) => beside(s.map((o) => ({ ...o, views: o.views.map((v) => (v.row.turnKey === "turn-B" ? { ...v, row: { ...v.row, streaming: null } } : v)) })))), opts: { stoppedElsewhere: "turn-B" }, cap: 300, silent: { "user-stopped": 1 } },
  "code: armed by data-busy alone, a normal end": { steps: S("code-inactive-pane", (s) => beside(s.map((o) => ({ ...o, views: o.views.map((v) => (v.row.turnKey === "turn-B" ? { ...v, row: { ...v.row, streaming: null } } : v)) })))), cap: 300, spoken: ["turn-B"] },
  // The status of a turn that was over is known; then the same turn goes on and is stopped.
  "code: inactive pane, a turn that was over goes on and is stopped elsewhere": { steps: S("code-inactive-pane", (s) => beside([{ ...s[8], now: 0 }, { ...s[4], now: 300, views: [{ ...s[4].views[0], announcer: null }] }, { ...s[8], now: 600 }])), opts: { stoppedFrom: 2 }, cap: 300, silent: { "user-stopped": 1 } },
  // A permission card in an inactive pane: 18 s in the desktop app (2026-12-29), here 5.6 s, longer
  // than the rules wait for anything.
  "code: inactive pane, a card for longer than 5 s": { steps: S("code-inactive-pane", (s) => beside(s.map((o, i) => (i === 5 ? { ...o, views: [{ ...o.views[0], composerBusy: null }] } : o)))), cap: 300, at: { 6: () => sleep(5600) }, spoken: ["turn-B"] },
  "code: whether it is being written cannot be told": { steps: S("code-tool-run"), opts: { shim: true }, at: { 7: (p) => p.eval("F.shim = { writing: null }") }, cap: 300, loose: true, after: 5600, silent: { "timeout:row-unknown": 1 } },
  "code: the state of the control cannot be told": { steps: S("code-tool-run"), opts: { shim: true }, at: { 7: (p) => p.eval("F.shim = { state: 'unknown' }") }, cap: 300, loose: true, after: 5600, silent: { "timeout:button-not-idle": 1 } },
  "code: a card in place of the composer at the end": { steps: S("code-tool-run", (s) => s.map((o, i) => (i < s.length - 1 ? o : { ...o, views: [{ ...o.views[0], composerBusy: null }] }))), cap: 300, after: 5600, silent: { "timeout:composer-unknown": 1 } },
  "limit notice: pause, one notice, off and on ends it": {
    steps: S("chat-rate-limit"), cap: 600, spoken: ["turn-A", "turn-D"], silent: { paused: 1 }, noted: ["limit"], freshStatus: true, after: 1700,
    // The switch goes off and on after the second reply, so ask before that.
    at: { 5: async (p) => { await sleep(900); p.notice = await p.eval("(document.querySelector('[data-cdb-chat-notice]')||{}).textContent"); }, 9: async (p) => { p.before = await p.eval("F.command()"); } }
  }
};

// Checks of one case; -> [[passed, text]]. Played again when the machine stood still in between.
async function check(browser, name, page = pageSrc) {
  for (let i = 0; ; i++) { const out = await once(browser, name, page); if (out.stall < 1000 || i === 4) return out; }
}
async function once(browser, name, page) {
  const c = CASES[name], out = [], say = (good, text) => out.push([!!good, text]);
  const context = await browser.context();
  const p = await browser.page(context);
  await p.eval("F.opts = " + JSON.stringify(c.opts || {}));
  if (c.steps[0].views[0].kind === "code") await p.eval("F.behind()");
  await p.paint(c.steps[0]);
  await p.inject(withRules(page));
  const r = await play(p, c.steps, c), want = c.spoken || [];
  say(r.clicks.map((k) => k.key).join() === want.join(), `pressed ${want.length ? want.join(", ") + ", once each" : "nothing"}` + (r.clicks.map((k) => k.key).join() === want.join() ? "" : ` (was: ${r.clicks.map((k) => k.key)})`));
  if (want.length) say(r.clicks.length > 0 && r.clicks.every((k) => !k.trusted && !k.writing) && r.clicks.at(-1).at - r.paintedAt < 500 && r.clicks.at(-1).at >= r.paintedAt, "... right after the end, never while it is written");
  const st = c.freshStatus ? p.before : r.status, silent = c.silent || {};
  say(sorted(st.silent) === sorted(silent), "counted: " + sorted(silent) + (sorted(st.silent) === sorted(silent) ? "" : " (was " + sorted(st.silent) + ")"));
  if (c.unknown) say(Object.keys(st.unknown).join() === c.unknown.join(), "counted: " + c.unknown.join());
  // A warning line is for what is not as measured. Normal events are notes in the other channel.
  const lines = (list) => [...new Set(list.map((w) => /^\[cdb-auto-read\] (.+?): /.exec(w)).filter(Boolean).map((m) => m[1]))].sort();
  const alarms = [...Object.keys(silent).filter((w) => /^timeout:/.test(w)), ...(c.warned || [])].sort(), notes = ["start", ...Object.keys(silent).filter((w) => !/^timeout:/.test(w)), ...(c.noted || [])].sort();
  const quiet = lines(r.diags).filter((k) => !lines(r.warns).includes(k));
  say(lines(r.warns).join() === alarms.join(), `warnings: ${alarms.join(", ") || "none"}` + (lines(r.warns).join() === alarms.join() ? "" : ` (was: ${lines(r.warns)})`));
  say(quiet.join() === notes.join(), `notes: ${notes.join(", ")}` + (quiet.join() === notes.join() ? "" : ` (was: ${quiet})`));
  if (!c.loose) say(!r.wrong.length && r.compared, `the ${r.compared} pictures sent are the painted ones` + (r.wrong.length ? ": " + r.wrong[0] : ""));
  say(!r.raf && !r.warns.some((w) => /SECRET|local_|0000-4000/.test(w)) && !r.warns.some((w) => w.includes("[cdb-auto-read] error")), "no animation frame asked for, no text or id in the log, no error");
  if (c.freshStatus) {
    say(p.before.paused && p.before.last.some((d) => d.what === "paused") && /limit was reached/.test(p.notice || ""), "paused, with a notice");
    say(!r.status.paused, "not paused after off and on, though the notice is still there");
  }
  out.stall = r.stall; out.looks = r.status.looks; out.unknown = r.status.unknown;
  await browser.send("Target.disposeBrowserContext", { browserContextId: context });
  return out;
}

// Cases that are more than a replay.
const short = S("chat-short-reply");
const SPECIAL = {
  "reload while the reply is written": async (b, say, page) => {
    const p = await b.page(await b.context()), before = S("chat-normal-end").slice(0, 3), after = S("chat-reload-mid-reply");
    await p.paint(before[0]); await p.inject(withRules(page));
    for (const s of before.slice(1)) { await p.paint(s); await sleep(120); }
    await p.eval("window.F = null; setTimeout(() => location.reload(), 0)"); await p.ready();
    await p.inject(withRules(page));
    const r = await play(p, after);
    say(r.clicks.map((c) => c.key).join() === "turn-A", "read once, in the new document");
  },
  "two windows on one chat": async (b, say, page) => {
    const c = await b.context(), [p, q] = [await b.page(c), await b.page(c)];
    for (const x of [p, q]) { await x.paint(short[0]); await x.inject(withRules(page)); }
    const [r, s] = await Promise.all([play(p, short), play(q, short)]);
    say(r.clicks.length + s.clicks.length === 1, `one press in both together (${r.clicks.length} + ${s.clicks.length})`);
    say((r.status.silent["claimed-elsewhere"] || 0) + (s.status.silent["claimed-elsewhere"] || 0) === 1, "the other one counts claimed-elsewhere");
    say((await p.eval("navigator.locks.query().then(q => q.held.length)")) === 1, "the claim is held");
    await p.off(); await q.off(); await sleep(50);
    say((await p.eval("navigator.locks.query().then(q => q.held.length)")) === 0, "switching off gives it back");
  },
  "no Web Locks": async (b, say, page) => {
    const p = await b.page(await b.context());
    await p.eval("Object.defineProperty(navigator, 'locks', { value: undefined })");
    await p.paint(short[0]); await p.inject(withRules(page));
    const r = await play(p, short);
    say(r.clicks.length === 1 && r.warns.filter((w) => w.includes("[cdb-auto-read] locks:")).length === 1, "read all the same, logged once");
  },
  "switched off while the reply is written": async (b, say, page) => {
    const p = await b.page(await b.context()), listeners = await p.eval("F.listeners");
    await p.paint(short[0]); await p.inject(withRules(page));
    say((await p.eval("F.listeners")) > listeners, "(it listens)");
    const r = await play(p, short, { at: { 1: (x) => x.off() }, loose: true });
    say(r.clicks.length === 0 && r.off && r.status === null, "nothing is pressed");
    say((await p.eval("F.listeners")) === listeners && (await p.eval("F.observers")) === 0, "no listener and no observer is left");
    const n = await p.eval("__seen.length");
    await p.paint(short[0]); await p.click(STOP); await p.eval("history.pushState(null, '', '/new')"); await sleep(700);
    say((await p.eval("__seen.length")) === n, "nothing in the page wakes it");
  },
  "switched off while a decision waits": async (b, say, page) => {
    // The end without its stop reason: the rules wait 5 s for it.
    const p = await b.page(await b.context()), end = structuredClone(short[2]); end.views[0].row.stopReason = null;
    await p.paint(short[0]);
    // The rules' 5 s are the only timer of that length.
    await p.eval("(() => { const st = window.setTimeout, ct = window.clearTimeout; F.long = new Set(); window.setTimeout = (f, ms, ...a) => { const t = st(f, ms, ...a); if (ms > 4000 && ms < 5500) F.long.add(t); return t; }; window.clearTimeout = (t) => { F.long.delete(Number(t)); ct(t); }; })()");
    await p.inject(withRules(page)); await p.paint(end); await sleep(200);
    say((await p.eval("F.command().waiting")) === 1 && (await p.eval("F.long.size")) >= 1, "(it waits)");
    await p.off();
    say((await p.eval("F.long.size")) === 0, "its timer is gone");
  },
  "window hidden": async (b, say, page) => {
    const p = await b.page(await b.context());
    await p.paint(short[0]); await p.inject(withRules(page));
    // What a hidden window is for a page: the flag, no frames (never here), late timers. Here
    // they never fire and the clock stands still, so the press can only come from the change itself.
    // The end comes 45 ms after another change that was looked at.
    const r = await p.eval(`(async () => { Object.defineProperty(document, "hidden", { value: true }); F.virtual(true); await F.advance(5000);
      F.paint(${JSON.stringify(short[1])}); await F.advance(45); F.paint(${JSON.stringify(short[2])}); await F.breathe(); await F.settle(); return { clicks: F.clicks.length, late: F.clicks[0] && F.clicks[0].at - F.paintedAt }; })()`);
    say(r.clicks === 1, "read once, without waiting for a timer");
    say(r.late === 0, "... in the moment of the change");
  },
  "10,000 mutations while a reply is written": async (b, say, page) => {
    // CPU time of the renderer's main thread, from DevTools, with and without the feature.
    const cost = async (withIt) => {
      const p = await b.page(await b.context());
      await p.paint(short[0]);
      if (withIt) await p.inject(withRules(page));
      await sleep(300);
      await p.send("Performance.enable", { timeDomain: "threadTicks" });
      const cpu = async () => (await p.send("Performance.getMetrics")).metrics.find((m) => m.name === "TaskDuration").value * 1000;
      const looks = () => p.eval("window.__seen ? __seen.length : 0");
      const burst = async (body) => {
        const [c, n, t] = [await cpu(), await looks(), Date.now()];
        await p.eval(`new Promise((done) => { let i = 0; const row = document.querySelector("[data-turn-key]"), host = document.body.appendChild(document.createElement("div")); host.style.display = "none"; // no layout of its own
          const ch = new MessageChannel();
          ch.port1.onmessage = () => { for (let j = 0; j < 10; j++, i++) { ${body} } if (i < 10000) ch.port2.postMessage(0); else done(); }; ch.port2.postMessage(0); })`);
        return { cpu: (await cpu()) - c, looks: (await looks()) - n, ms: Date.now() - t };
      };
      return { idle: await burst('const s = document.createElement("span"); s.textContent = i; s.setAttribute("aria-label", i); s.dataset.state = i; host.append(s); if (i % 3 === 0) host.firstChild.remove(); if (i % 5 === 0) host.className = "c" + i;'), hot: await burst('row.toggleAttribute("data-busy")') };
    };
    const on = await cost(true), off = await cost(false);
    say(on.idle.looks === 0, "unrelated ones: not one look at the page");
    say(on.idle.cpu - off.idle.cpu < 250, `... for ${Math.round(on.idle.cpu - off.idle.cpu)} ms of CPU time (limit 250)`);
    say(on.hot.looks >= 1 && on.hot.looks <= on.hot.ms / 100 + 3, `10,000 relevant ones: ${on.hot.looks} looks in ${on.hot.ms} ms`);
    say(on.hot.cpu - off.hot.cpu < 400, `... for ${Math.round(on.hot.cpu - off.hot.cpu)} ms of CPU time (limit 400)`);
  },
  "carrying out actions": async (b, say, page) => {
    const p = await b.page(await b.context()), end = short[2], id = await p.eval("F.realId('chat-1')");
    await p.paint(end); await p.inject(withPuppet(page));
    const speak = (turnKey = "turn-A") => p.eval(`__next = [{ type: "speak", key: "k", view: "${id}", turnKey: "${turnKey}", replaces: null }]; F.opts.n = (F.opts.n || 0) + 1; document.querySelector("[data-turn-key]").setAttribute("data-is-streaming", "false"); new Promise((r) => setTimeout(() => r([F.clicks.length, F.command()]), 250))`);
    let [n, s] = await speak("turn-Z");
    say(n === 0 && s.refused["no-control"] === 1, "speak for a turn that is not the newest: not pressed");
    await p.paint({ ...end, dictation: true }); [n, s] = await speak();
    say(n === 0 && s.refused.dictation === 1, "speak while a dictation runs: not pressed");
    await p.paint({ ...end, views: [{ ...end.views[0], button: { ...end.views[0].button, state: "playing" } }] }); [n, s] = await speak();
    say(n === 0 && s.refused["not-idle"] === 1, "speak for a control that plays: not pressed (it would pause)");
    await p.paint(end); [n, s] = await speak();
    say(n === 1 && s.pressed === 1 && s.spoken === 1 && s.last.at(-1).what === "spoken" && s.last.at(-1).where === "chat", "speak: pressed, seen playing, among the last decisions");
    say(!/local_|0000-4000|turn-|SECRET/.test(JSON.stringify(s)), "the status holds no id and no text");
    await sleep(700);
    await p.eval('F.toasts.push({ id: "t1", uniqueKey: "read-aloud-rate-limited" }); __seen.length = 0'); await sleep(1200);
    await p.eval('F.toasts.push({ id: "t2", uniqueKey: "read-aloud-rate-limited" })'); await sleep(2800);
    say((await p.eval("__seen.filter((o) => o.limitNotice === true).length")) === 2, "a limit notice after our press is found although nothing else changes, also a late one, each told once");
    const looks = () => p.eval("__seen.length");
    await sleep(4300);
    const before = await looks();
    await p.eval(`__next = [1, 2, 3].map(() => ({ type: "wake", at: performance.now() + 400, key: "k", view: "v" })); document.querySelector("[data-turn-key]").setAttribute("data-is-streaming", "true"); __at = performance.now() + 400; 0`);
    await sleep(700);
    const times = await p.eval(`__seen.slice(${before}).map((o) => o.now - __at)`);
    say(times.length === 2 && times[1] >= 20 && times[1] < 200, `wake: one look, just after the time (${times.map(Math.round)})`);
    await p.eval(`__next = [{ type: "wake", at: performance.now() + 900, key: "k", view: "v" }]; document.querySelector("[data-turn-key]").setAttribute("data-is-streaming", "false"); 0`);
    await sleep(120);
    await p.eval(`__next = [{ type: "log", key: "k", view: "v", why: "x" }]; document.querySelector("[data-turn-key]").setAttribute("data-is-streaming", "true"); 0`);
    await sleep(120);
    const claims = () => p.eval("JSON.stringify(__seen.at(-1).claims)"), ask = () => p.eval('__next = [{ type: "claim", key: "c", view: "v" }]; document.querySelector("[data-turn-key]").toggleAttribute("data-busy"); 0');
    const settled = await looks(); await sleep(1000);
    say((await looks()) === settled, "a decision that is made takes its wake with it");
    await ask(); await sleep(150); await until(async () => (await claims()) === '{"c":true}');
    const first = await claims();
    const seenBefore = await looks();
    await p.eval('__next = [{ type: "log", key: "c", view: "v", why: "x" }]; document.querySelector("[data-turn-key]").toggleAttribute("data-busy"); 0'); await sleep(150); await until(async () => (await looks()) > seenBefore);
    await p.eval('document.querySelector("[data-turn-key]").toggleAttribute("data-busy"); 0'); await sleep(150); await until(async () => (await claims()) === "{}");
    const between = await claims(); await ask(); await sleep(150); await until(async () => (await claims()) === '{"c":true}');
    say(first === '{"c":true}' && between === "{}" && (await claims()) === '{"c":true}', "asked again for a reply it holds itself: yes");
    await p.off(); await p.on(); await sleep(200);
    await p.eval(`__next = [{ type: "claim", key: "late", view: "v" }]; document.querySelector("[data-turn-key]").toggleAttribute("data-busy"); Promise.resolve().then(() => Promise.resolve()).then(() => __cdbChat.apply("auto-read", null))`);
    await sleep(200);
    say((await p.eval("navigator.locks.query().then((q) => q.held.length)")) === 0, "a claim granted after the switch went off is not kept");
    // Two panes: a card stands in place of this one's composer, the other one, active, has its own.
    const two = await b.page(await b.context()); await two.paint({ ...end, views: [{ ...idle("code-1", false), composerBusy: null }, idle("code-2", true)] }); await two.inject(withPuppet(page)); await sleep(150);
    await two.eval(`__next = [{ type: "speak", key: "k", view: "local_code-1", turnKey: "turn-X", replaces: null }]; document.querySelector("[data-turn-key]").setAttribute("data-is-streaming", "false"); 0`); await sleep(150);
    say((await two.eval("[F.clicks.length, F.command().refused.dictation].join()")) === "0,1", "speak: whether a dictation runs is asked of this reply's own pane");
    // Upstream takes the press and nothing plays.
    const mute = await b.page(await b.context()); await mute.eval("window.setTimeout = ((st) => (f, ms, ...a) => ms === 60 ? 0 : st(f, ms, ...a))(window.setTimeout)"); await mute.paint(end); await mute.inject(withPuppet(page)); await sleep(150);
    await mute.eval(`__next = [{ type: "speak", key: "k", view: "${id}", turnKey: "turn-A", replaces: null }]; document.querySelector("[data-turn-key]").setAttribute("data-is-streaming", "false"); 0`); await sleep(5000);
    say((await mute.eval("[F.clicks.length, F.command().pressed, F.command().spoken, F.command().refused['no-playback'], F.warns.filter((w) => w.includes('no-playback')).length].join()")) === "1,1,0,1,1", "a press after which nothing plays is counted and logged once, not repeated");
    // Code: the reply before, whose control sits in its row once a prompt was sent.
    const q = await b.page(await b.context()), code = S("code-tool-run"); await q.paint(code[0]); await q.inject(withPuppet(page)); await q.paint(code[1]); await sleep(150);
    await q.eval(`__next = [{ type: "speak", key: "k", view: "local_code-1", turnKey: "turn-A", replaces: null }]; document.querySelector("[data-turn-key]").setAttribute("data-is-streaming", "false"); 0`); await sleep(150);
    say((await q.eval("[F.clicks.length, F.command().refused['no-control']].join()")) === "0,1", "Code: a control outside the tail outlet is not pressed");
  },
  "inputs": async (b, say, page) => {
    const p = await b.page(await b.context(), "/epitaxy"), code = S("code-tool-run"), stopSel = STOP;
    await p.inject(withPuppet(page));
    const seen = (f) => p.eval(`__seen.map((o) => o.views.map((v) => ${f})).flat()`);
    // A session that has nothing on screen yet: a composer, no transcript.
    await p.eval(`document.getElementById("root").insertAdjacentHTML("beforebegin", '<div id="early"><button data-testid="code-prompt-stop">s</button></div>'); F.at = (id) => { const r = document.querySelector(id).getBoundingClientRect(); return [r.x + 5, r.y + 5]; }; 0`);
    const [x, y] = await p.eval('F.at("#early button")');
    for (const type of ["mousePressed", "mouseReleased"]) await p.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    await p.eval('document.getElementById("early").remove()');
    await p.paint(code[3]); await sleep(150);
    say((await seen("v.stopPressed")).join().startsWith("true"), "a stop press before the session has a transcript reaches the first picture that shows one");
    await p.eval("__seen.length = 0"); await p.paint(code[4]); await sleep(150);
    say(/^false(,false)*$/.test((await seen("v.stopPressed")).join()), "... once");
    await p.eval(`__seen.length = 0; document.querySelector('${stopSel}').click(); document.querySelector("textarea").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`); await sleep(150);
    say(!(await seen("v.stopPressed || v.escape")).includes(true), "a click and an Escape made by a script are not a person's");
    await p.eval(`__seen.length = 0; document.querySelector(".pane .box").insertAdjacentHTML("beforeend", '<div id="nest" data-session-id="local_code-1"><button data-testid="code-prompt-stop-nested">n</button></div>'); 0`);
    await p.click("#nest button"); await sleep(150);
    say((await seen("v.stopPressed")).includes(true), "the nested stop button counts as one (what it stops was not measured)");
    await p.eval('document.getElementById("nest").remove(); __seen.length = 0');
    await p.eval("document.querySelector('textarea').blur(); const o = document.body.appendChild(document.createElement('input')); o.focus(); __seen.length = 0");
    await p.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(120);
    say(!(await seen("v.escape")).includes(true), "Escape outside a composer is no stop");
    await p.paint({ ...code[4], views: [code[4].views[0], idle("code-2", false)] }); await sleep(150); await p.eval("__seen.length = 0");
    await p.click(STOP, 1); await sleep(150);
    say((await p.eval("JSON.stringify(__seen.filter((o) => o.views.some((v) => v.stopPressed)).map((o) => o.views.map((v) => v.stopPressed)))")) === "[[false,true]]", "a press belongs to its own pane, for one picture");
    await p.eval(`document.querySelectorAll(".pane .box")[0].insertAdjacentHTML("beforeend", '<div class="epitaxy-side-chat"><div data-cds="ChatComposer"><textarea id="side"></textarea><button id="sidestop" data-testid="code-prompt-stop">s</button></div></div>'); __seen.length = 0`);
    await p.click("#sidestop"); await p.escape("#side"); await sleep(150);
    say(!(await seen("v.stopPressed || v.escape")).includes(true), "a side chat's stop button and Escape are not the session's");
    await sleep(300); await p.eval("__seen.length = 0; history.pushState(null, '', '/epitaxy/local_other')"); await sleep(120);
    const soon = await p.eval("__seen.length"); await sleep(650);
    say(soon === 1 && (await p.eval("__seen.length")) === 2, "a change of the address alone: one look now, one when the rows have followed");
    // Two chats side by side, the second without a transcript so far.
    const chats = await b.page(await b.context()), second = { ...short[0].views[0], id: "chat-2", row: { ...short[0].views[0].row, turnKey: "turn-B" } };
    await chats.paint(short[0]); await chats.inject(withPuppet(page)); await sleep(150);
    await chats.eval(`document.body.insertAdjacentHTML("afterbegin", '<div id="B"><div data-composer-card-holder><div data-cds="ChatComposer"><textarea></textarea><button data-testid="chat-input-stop">s</button></div></div></div>'); 0`);
    await pressIn(chats, "#B", "stop"); await chats.eval("document.getElementById('B').remove(); __seen.length = 0"); await sleep(120);
    await chats.paint({ ...short[0], views: [short[0].views[0], second] }); await sleep(200);
    say(await chats.eval("__seen.some((o) => o.views.length === 2 && o.views[1].stopPressed && !o.views[0].stopPressed)"), "Chat: a press in a composer beside another one is kept for the pane that comes, and not told twice");
    const late = await b.page(await b.context(), "/epitaxy"); await late.inject(withPuppet(page));
    await late.eval(`document.getElementById("root").insertAdjacentHTML("beforebegin", '<div id="early"><button data-testid="code-prompt-stop" style="position:fixed;left:0;top:0;width:40px;height:40px">s</button></div>'); 0`);
    for (const type of ["mousePressed", "mouseReleased"]) await late.send("Input.dispatchMouseEvent", { type, x: 9, y: 9, button: "left", clickCount: 1 });
    await late.eval('document.getElementById("early").remove()'); await sleep(5200); await late.paint(code[3]); await sleep(150);
    say((await late.eval("__seen.length > 1 && !__seen.some((o) => o.views.some((v) => v.stopPressed))")), "a stop press that found no pane is forgotten after 5 s");
    say((await late.eval("F.command().unknown.press")) === 1, "... and counted");
    await p.eval("window.F2 = Element.prototype.getClientRects; Element.prototype.getClientRects = () => { throw new Error('boom'); }; __seen.length = 0"); await p.click(STOP, 1).catch(() => {});
    await p.eval(`document.querySelector("[data-turn-key]").setAttribute("data-is-streaming", "true"); 0`); await sleep(200);
    say((await p.eval("__seen.includes(null)")) && (await p.eval("F.warns.filter((w) => w.includes('[cdb-auto-read] error')).length")) === 1, "a picture that cannot be taken is told as such: the rules give up what is pending");
  }
};

SPECIAL["facts that no recording shows"] = async (b, say, page) => {
  const p = await b.page(await b.context()), end = short[2], v = end.views[0];
  await p.paint(short[0]); await p.inject(withPuppet(page));
  const pic = async (step, opts = {}) => { await p.eval("F.opts = " + JSON.stringify(opts)); await p.paint(step); await sleep(180); await p.eval("document.querySelector('[data-turn-key]').setAttribute('data-is-streaming', document.querySelector('[data-turn-key]').getAttribute('data-is-streaming'))"); await sleep(180); return p.eval("__seen.at(-1)"); };
  const only = (over) => ({ ...end, views: [{ ...v, ...over }] });
  let o = await pic(end, { otherTurn: true });
  say([o.views[0].row.status, o.views[0].row.stopReason, o.views[0].row.end].join() === "undefined,undefined,undefined", "a turn with another key is unknown, not taken");
  o = await pic(only({ row: { ...v.row, end: "unknown" } }));
  say(o.views[0].row.end === "unknown", "an end without a reason is still an end");
  o = await pic(only({ button: { ...v.button, visible: false } }));
  say(o.views[0].button.visible === false && o.views[0].button.state === null, "a control that is not drawn yet is not visible");
  o = await pic(only({ button: { ...v.button, state: null } }));
  say(o.views[0].button.visible === true && o.views[0].button.state === null && !o.views[0].button.disabled, "a placeholder has no state");
  await p.eval('document.querySelector("[data-testid=action-bar-read-aloud]").disabled = true');
  o = await pic(end);
  say(o.views[0].button.disabled === true && o.views[0].button.state === "idle", "a disabled control is idle and refuses");
  o = await pic({ ...end, voiceCall: true, dictation: true });
  say(o.voiceCall === true && o.dictation === true, "a call and a dictation are told");
  await p.eval('F.toasts.push({ id: "t0", uniqueKey: "read-aloud-rate-limited" }); __seen.length = 0');
  await pic(end);
  say(await p.eval("__seen.length > 0 && __seen.every((o) => o.limitNotice === false)"), "a limit notice without a press of ours is not told");
  o = await pic({ ...end, views: [{ ...idle("code-1", true), composerBusy: null }, idle("code-2", false)] });
  say(o.views.length === 2 && o.dictation === false && o.voiceCall === false, "one pane can tell that nobody dictates, the other cannot: nobody does");
  o = await pic({ ...end, views: [idle("code-1", true)] }, { unnamedStatus: true });
  const one = JSON.stringify(o.views[0].announcer);
  const again = async (js) => { await p.eval(js + "; __seen.length = 0; document.querySelector('[data-turn-key]').setAttribute('data-is-streaming', 'false')"); await sleep(180); return p.eval("__seen.at(-1)"); };
  o = await again(`document.querySelector(".pane .box").insertAdjacentHTML("beforeend", '<div class="epitaxy-side-chat" id="sc"><div role="status" data-testid="response-status-announcer">x</div></div>')`);
  say(one === '{"isStreaming":false,"userStopped":false}' && JSON.stringify(o.views[0].announcer) === one, "a side chat's status is not the session's");
  o = await again(`document.getElementById("sc").className = ""`);
  say(JSON.stringify(o.views[0].announcer) === '{"isStreaming":null,"userStopped":null}', "two status elements in one pane: unknown");
  await p.eval('document.getElementById("sc").remove()');
  o = await pic({ ...end, views: [idle("code-1", true)] }, { statusOf: "local_elsewhere" });
  say(JSON.stringify(o.views[0].announcer) === '{"isStreaming":null,"userStopped":null}' && (await p.eval("F.command().unknown['announcer-session']")) >= 1, "a status with a name that no pane carries, in a pane with one composer: there, but unknown");
  o = await again(`document.querySelector(".pane .box").insertAdjacentHTML("beforeend", '<div id="sc" data-cds="ChatComposer">second</div>')`);
  say(JSON.stringify(o.views[0].announcer) === '{"isStreaming":null,"userStopped":null}' && (await p.eval("F.command().unknown.announcer")) >= 1, "... in a pane with two composers it can be somebody else's: this pane's own is not found, so unknown");
  await p.eval('document.getElementById("sc").remove()');
  o = await pic({ ...end, views: [idle("code-1", true), idle("code-1", false)] });
  say(o.views.length === 1 && o.views[0].announcer !== null, "one session drawn twice is one view");
  o = await pic({ ...end, views: [idle("code-3", true)] });
  const whole = o.views[0].row.turnKey;
  await p.eval('document.querySelector("[data-turn-key]").closest("[role=article]").dataset.messageCount = 9; __seen.length = 0; document.querySelector("[data-turn-key]").setAttribute("data-is-streaming", "false")'); await sleep(180);
  o = await p.eval("__seen.at(-1)");
  say(whole === "turn-X" && o.views[0].row === null && o.views[0].button === null, "the last drawn reply is not the newest: no row and no control");
  await p.eval('document.querySelectorAll("[data-session-id]").forEach((n) => n.remove())');
  o = await pic({ ...end, views: [{ ...idle("code-1", true), composerBusy: null }, { ...idle("code-2", false), composerBusy: null }] }, { noSessionProps: true });
  say(o.views.length === 0 && o.dictation === null && (await p.eval("F.command().unknown.pane")) >= 2, "panes that do not name their session are left out");
};

// What happens in normal use while a page is built. Each of these gave a warning in the app
// (2026-12-30) or would have.
SPECIAL["no false alarm"] = async (b, say, page) => {
  const auto = (p) => p.eval("F.warns.filter((w) => w.startsWith('[cdb-auto-read]'))"), code = S("code-tool-run"), over = (st, o) => ({ ...st, views: [{ ...st.views[0], ...o }] });
  const p = await b.page(await b.context(), "/epitaxy"); await p.inject(withRules(page));
  // A Code session is opened: composer and status element are there, the transcript is not.
  await p.eval(`F.opts = {}; F.paint(${JSON.stringify(over(code[0], { row: null, button: null }))}); document.querySelector('[data-testid="epitaxy-virtual-transcript"]').style.display = "none"; 0`); await sleep(250);
  say(!(await auto(p)).length && (await p.eval("F.command().unknown['announcer-session'] || 0")) >= 1, "a status before its transcript: counted, no line");
  // A new session: no id for a second, no reply on screen.
  const q = await b.page(await b.context(), "/epitaxy"); await q.eval("F.opts = { noSessionProps: true }"); await q.inject(withRules(page));
  const bare = `document.querySelectorAll("[data-session-id]").forEach((n) => n.removeAttribute("data-session-id")); history.replaceState(null, "", "/epitaxy"); 0`;
  await q.paint(over(code[0], { row: null, button: null })); await q.eval(bare); await sleep(700);
  await q.eval("__seen.length = 0; document.querySelector('[data-cds=ChatComposer]').setAttribute('data-busy', '')"); await sleep(250);
  say(!(await auto(q)).length && (await q.eval("F.command().unknown.pane")) >= 1, "a new session without an id: counted, no line");
  await q.paint(code[3]); await q.eval(bare + "; document.querySelector('[data-turn-key]').toggleAttribute('data-busy')"); await sleep(700);
  say((await auto(q)).join().includes("unknown-pane: a reply is being written"), "... a pane without an id in which a reply is written: a warning");
  // Escape in the message box of an empty page.
  const e = await b.page(await b.context(), "/new"); await e.inject(withRules(page));
  await e.eval(`document.body.insertAdjacentHTML("afterbegin", '<div id="B"><div data-composer-card-holder><div data-cds="ChatComposer"><textarea></textarea></div></div></div>'); 0`);
  await pressIn(e, "#B", "escape"); await sleep(5300); await e.paint(short[2]); await sleep(300);
  say(!(await auto(e)).length && (await e.eval("F.command().unknown.press")) === 1, "an Escape on an empty page: counted, no line");
  // A finished chat without end marks is no alarm; one that is written is (case above).
  const f = await b.page(await b.context()); await f.eval("F.opts = { noEndMark: true }"); await f.paint(short[2]); await f.inject(withRules(page)); await sleep(250);
  say(!(await auto(f)).length, "no end mark beside a finished reply: no line");
  const t = await b.page(await b.context()); await t.eval("F.opts = { statusOf: 'local_other' }"); await t.paint(code[2]); await t.inject(withRules(page));
  for (const x of code.slice(3)) { await t.paint(x); await sleep(150); } await sleep(5500);
  say((await auto(t)).join() === "[cdb-auto-read] timeout:announcer-unknown: a reply was not read (code): a status names another session, its status could not be read", "a reply that is not read for it: one line, with the fact that was missing");
  say((await p.eval("F.diags.filter((d) => d.startsWith('[cdb-auto-read] start:')).length")) === 1, "the start is a note, not a warning");
};
// A press at (x, y) of a stop button or an Escape in a composer that is in none of the fake panes.
async function pressIn(p, sel, how) {
  const [x, y] = await p.eval(`(() => { const n = document.querySelector(${JSON.stringify(sel + (how === "stop" ? " button" : " textarea"))}); n.focus(); const r = n.getBoundingClientRect(); return [r.x + 5, r.y + 5]; })()`);
  if (how === "stop") for (const type of ["mousePressed", "mouseReleased"]) await p.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  else for (const type of ["rawKeyDown", "keyUp"]) await p.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
}
// Pane A works. In a new pane B, which has no transcript yet, the turn is stopped; B's rows come
// 200 ms later, the user is back in A (no status element for B) and B's turn ends with a control.
// The composer names its session once that exists (static, c33aef3f6: data-session-id is the
// session's id, absent before).
SPECIAL["code: stopped in a new pane beside a running one"] = async (b, say, page) => {
  const seq = S("code-inactive-pane"), run = seq[3], A = run.views[0], endA = { ...seq[8].views[0], announcer: { isStreaming: false, userStopped: false } };
  const B = (v) => ({ ...v, id: "code-2", announcer: null, row: { ...v.row, turnKey: "turn-STOPPED" }, button: v.button && { ...v.button, turnKey: "turn-STOPPED" } });
  for (const [how, session, what, wantA] of [
    ["stop", 'data-session-id="local_code-2"', "Stop, its composer names the session", true],
    ["escape", 'data-session-id="local_code-2"', "Escape, its composer names the session", true],
    ["stop", "", "Stop, the session has no id yet", false],
    ["escape", 'data-session-id="epitaxy-pane-draft-1"', "Escape, only a draft's name", false],
    ["stop", "", "Stop, no id yet, while a card stands in place of the other pane's composer", false],
    // One composer in A's box, and it is B's: both can be meant.
    ["stop", 'data-session-id="local_code-2"', "Stop, its composer names the session, a card in the other pane", false],
    ["stop", 'data-session-id="local_code-2"', "Stop, its composer names the session, its rows come 5.5 s later", true]
  ]) {
    const p = await b.page(await b.context());
    await p.paint(seq[0]); await p.inject(withRules(page));
    for (const s of seq.slice(1, 4)) { await p.paint(s); await sleep(150); }
    await p.eval(`document.body.insertAdjacentHTML("afterbegin", '<div id="B" ${session}><div data-cds="ChatComposer"><textarea></textarea><button data-testid="code-prompt-stop">s</button></div></div>'); 0`);
    if (what.includes("card")) await p.paint({ ...run, views: [{ ...A, composerBusy: null }] });
    await pressIn(p, "#B", how); await sleep(200);
    await p.eval('document.getElementById("B").remove()');
    if (what.includes("5.5 s")) await sleep(5300);
    await p.paint({ ...run, views: [A, B(A)] }); await sleep(300);
    await p.paint({ ...run, views: [A, B(seq[8].views[0])] }); await sleep(400);
    await p.paint({ ...run, views: [endA, B(seq[8].views[0])] }); await sleep(400);
    const [clicks, silent] = await p.eval("[F.clicks.map((c) => c.key), F.command().silent]");
    say(!clicks.includes("turn-STOPPED"), `${what}: the stopped reply is not read`);
    // Without a session nobody can tell whose press it was: both stay silent.
    say(clicks.includes("turn-B") === wantA && Object.values(silent).reduce((x, y) => x + y, 0) === (wantA ? 1 : 2), `... the other one is ${wantA ? "read" : "silent too"} (${clicks}; ${JSON.stringify(silent)})`);
  }
};
// Composer, status element and transcript name one session in different forms (never seen; one
// variable feeds the last two, static, cf74bc599). The turn is stopped: by a press here or elsewhere.
SPECIAL["code: one session under two names"] = async (b, say, page) => {
  const seq = S("code-inactive-pane"), end = (announcer) => ({ ...seq[8], views: [{ ...seq[8].views[0], announcer }] }), stopped = { isStreaming: false, userStopped: true };
  for (const [opts, how, last, what] of [
    [{ composerAs: "session_X" }, "stop", stopped, "the composer's differs, Stop"],
    [{ composerAs: "session_X" }, "stop", null, "the composer's differs, Stop, then the other pane is clicked"],
    [{ composerAs: "session_X" }, "escape", null, "the composer's differs, Escape, then the other pane is clicked"],
    [{ composerAs: "session_X", statusOf: "session_X" }, "stop", stopped, "the transcript's differs, Stop"],
    [{ statusOf: "session_X" }, "", stopped, "the status element's differs, stopped elsewhere"]
  ]) {
    const p = await b.page(await b.context());
    await p.eval("F.opts = " + JSON.stringify(opts)); await p.paint(seq[0]); await p.inject(withRules(page));
    for (const s of seq.slice(1, 4)) { await p.paint(s); await sleep(130); }
    if (how) await pressIn(p, ".pane .box", how);
    await sleep(150); await p.paint(end(last)); await sleep(400);
    const [clicks, silent] = await p.eval("[F.clicks.length, F.command().silent]");
    say(clicks === 0, `${what}: not read (${JSON.stringify(silent)})`);
  }
};
// No reply on screen before it, so nothing but its own control can rule out a voice call.
SPECIAL["code: first reply of a session, its control comes late"] = async (b, say, page) => {
  const code = S("code-tool-run"), over = (st, o) => ({ ...st, views: [{ ...st.views[0], ...o }] }), end = code[7];
  for (const [ms, first, what] of [[0, null, "in the same commit"], [10, over(end, { button: null }), "10 ms later"], [150, over(end, { button: null }), "150 ms later"], [300, over(end, { button: { ...end.views[0].button, state: null } }), "as a placeholder first"]]) {
    const p = await b.page(await b.context());
    await p.paint(over(code[0], { row: null, button: null })); await p.inject(withRules(page));
    for (const s of code.slice(3, 7)) { await p.paint(s); await sleep(150); }
    await p.eval(`(async () => { ${first ? `F.paint(${JSON.stringify(first)}); await new Promise((r) => setTimeout(r, ${ms}));` : ""} F.paint(${JSON.stringify(end)}); })()`);
    await sleep(500); await until(() => p.eval("F.clicks.length > 0"));
    const clicked = await p.eval("F.clicks.map((c) => c.key).join()");
    say(clicked === "turn-B", what + ": read" + (clicked === "turn-B" ? "" : ` (clicks "${clicked}" ${JSON.stringify(await p.eval("({ status: F.command(), warns: F.warns })"))})`));
  }
};
// The same orders at 1/50 of their pauses, on a clock of the test's own.
SPECIAL["fifty times as fast"] = async (b, say, page) => {
  for (const [name, want] of [["chat-normal-end", "turn-A"], ["chat-short-reply", "turn-A"], ["chat-classic-shape", "turn-A"], ["code-tool-run", "turn-B"], ["code-merged-second-message", "turn-C"], ["code-permission-prompt", "turn-B"], ["chat-stopped-elsewhere", ""], ["code-stopped-elsewhere", ""]]) {
    // The first picture comes after the start: it is looked at, and what follows falls into the gap.
    const steps = S(name), p = await b.page(await b.context());
    await p.paint({ ...steps[0], views: [{ ...steps[0].views[0], row: null, button: null }] }); await p.inject(withRules(page));
    await p.eval(`(async () => { F.virtual(); await F.advance(1000); F.paint(${JSON.stringify(steps[0])}); await F.breathe(); for (const [s, gap] of ${JSON.stringify(steps.slice(1).map((s, i) => [s, Math.min(2000, (steps[i + 2] || s).now - s.now) / 50]))}) { F.paint(s); await F.advance(gap); }
      for (let i = 0; i < 4; i++) { await F.advance(120); await F.settle(); } })()`);
    const got = await p.eval("F.clicks.map((c) => c.key).join()");
    say(got === want, `${name}: ${want || "nothing"} (${got})`);
  }
  // Hidden: "true" comes 5 ms after a look, "false" 700 ms later, timers are 1 s late.
  const p = await b.page(await b.context()), none = { ...short[0], views: [{ ...short[0].views[0], row: null }] };
  await p.paint(none); await p.inject(withRules(page)); await sleep(200);
  await p.eval(`(async () => { Object.defineProperty(document, "hidden", { value: true }); F.virtual(true); await F.advance(1000);
    document.querySelector("[data-cds]").toggleAttribute("data-busy"); await F.advance(5); F.paint(${JSON.stringify(short[0])}); await F.advance(700); F.paint(${JSON.stringify(short[2])}); await F.breathe(); await F.settle(); })()`);
  say((await p.eval("F.clicks.length")) === 1, "hidden, written for 700 ms right after a look: read");
};
SPECIAL["what the page script looks at"] = async (b, say, page) => {
  const p = await b.page(await b.context()); await p.paint(short[2]); await p.inject(withPuppet(page)); await sleep(700);
  const looks = async (js) => { await sleep(130); const n = await p.eval("__seen.length"); await p.eval(js + "; 0"); await sleep(60); return (await p.eval("__seen.length")) - n; };
  const attr = (sel, name) => looks(`document.querySelector('${sel}').setAttribute("${name}", String(Math.random()))`), control = '[data-testid="action-bar-read-aloud"]', holder = "[data-composer-card-holder]";
  const missed = [];
  for (const [sel, name] of [[holder, "data-dictating"], [holder, "data-voice-call"], [control, "aria-disabled"], [control, "data-state"], [control, "aria-label"], [control, "data-press-renders-now"], [control, "disabled"], ["[data-turn-key]", "data-busy"], ["[data-turn-key]", "data-is-streaming"], ["[data-turn-key]", "data-turn-key"], ['[data-cds="ChatComposer"]', "data-busy"]]) if ((await attr(sel, name)) !== 1) missed.push(sel + " " + name);
  say(!missed.length, "each fact's attribute gives one look" + (missed.length ? ", not: " + missed.join("; ") : ""));
  say((await attr("#aside", "data-state")) + (await attr("#aside", "aria-label")) + (await attr("#aside", "class")) === 0, "the same attributes elsewhere give none");
  // A lookup that fails while the press is handled.
  await p.eval("F.rects = Element.prototype.getClientRects; F.at = (() => { const r = document.querySelector('[data-testid=chat-input-stop]').getBoundingClientRect(); return [r.x + 3, r.y + 3]; })(); window.__cdbReal = document.querySelectorAll; 0");
  const [x, y] = await p.eval("F.at");
  await p.eval("Element.prototype.getClientRects = () => { throw new Error('boom'); }; __seen.length = 0");
  for (const type of ["mousePressed", "mouseReleased"]) await p.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  await p.eval("Element.prototype.getClientRects = F.rects; document.querySelector('[data-turn-key]').toggleAttribute('data-busy')"); await sleep(200);
  say(await p.eval("__seen.some((o) => o && o.views.some((v) => v.stopPressed))"), "a press during which a lookup failed is still told");
};
SPECIAL["a claim is given back after its time"] = async (b, say, page = pageSrc) => {
  if (count(page, "var HOLD_MS = 60000;") !== 1) return say(false, "HOLD_MS is where the test expects it");
  const p = await b.page(await b.context()); await p.paint(short[2]); await p.inject(withPuppet(page.replace("var HOLD_MS = 60000;", "var HOLD_MS = 500;"))); await sleep(150);
  const held = () => p.eval("navigator.locks.query().then((q) => q.held.length)");
  await p.eval(`__next = [{ type: "claim", key: "c", view: "v" }]; document.querySelector("[data-turn-key]").toggleAttribute("data-busy"); 0`); await sleep(150);
  const before = await held(); await sleep(700);
  say(before === 1 && (await held()) === 0, "held, then free");
};
SPECIAL["words of the page"] = async (b, say, page) => {
  const p = await b.page(await b.context()), row = short[2].views[0].row;
  await p.paint(short[0]); await p.inject(withRules(page));
  for (let i = 0; i < 45; i++) {
    const turnKey = "t" + i, end = i < 3 ? "Free text " + i : "w" + "_".repeat(i % 26) + String.fromCharCode(97 + (i % 26)) + (i > 25 ? "z" : "");
    await p.paint({ ...short[0], views: [{ ...short[0].views[0], row: { ...short[0].views[0].row, turnKey } }] }); await sleep(5);
    await p.paint({ ...short[2], views: [{ ...short[2].views[0], button: null, row: { ...row, turnKey, end } }] }); await sleep(105);
  }
  await p.paint({ ...short[0], views: [{ ...short[0].views[0], row: { ...short[0].views[0].row, turnKey: "last" } }] }); await sleep(110);
  await p.paint({ ...short[2], views: [{ ...short[2].views[0], button: null, row: { ...row, turnKey: "last", stopReason: "Dear reader" } }] }); await sleep(200);
  const r = await p.eval("({ s: F.command(), w: F.warns, d: F.diags, c: F.clicks.length })"), names = Object.keys(r.s.silent);
  say(r.s.silent["end:other"] === 3 && !/Free|Dear/.test(JSON.stringify(r)), "an end reason that is no plain word is \"other\", in the counts, the log and the last decisions");
  say(names.length <= 41 && r.s.silent.more >= 1 && r.d.filter((w) => w.startsWith("[cdb-auto-read]")).length <= 43, `not more than 40 names, the rest is "more" (${names.length} names, ${r.d.length} lines)`);
  say(r.c === 0, "and none is read");
};

const factsInactive = async (b, say, page) => {
  const q = await b.page(await b.context()), seq = S("code-inactive-pane"); await q.eval("F.opts = { stoppedElsewhere: 'turn-X' }");
  const trio = (x) => ({ ...x, views: [idle("code-2", false), { ...x.views[0], announcer: null }, idle("code-3", false)] });
  await q.paint(trio(seq[4])); await q.inject(withPuppet(page)); await sleep(150); await q.paint(trio(seq[8])); await sleep(200);
  const v = (await q.eval("__seen.at(-1)")).views;
  say(JSON.stringify(v.map((x) => x.announcer)) === '[{"isStreaming":false,"userStopped":true},{"isStreaming":false,"userStopped":false},{"isStreaming":false,"userStopped":true}]', "an inactive pane's status is that of its own session");
  // The same turn goes on and is stopped on another device: what was known of it is forgotten.
  const again = async (step) => { await q.paint(trio(step)); await sleep(180); return (await q.eval("__seen.at(-1)")).views[1].announcer; };
  const live = await again(seq[4]); await q.eval("F.opts.stoppedFrom = 1"); const over = await again(seq[8]);
  say(live === null && over.userStopped === true, "an inactive pane's turn that goes on is asked for anew");
  // The search walks the page's React tree: not again and again for replies that are over.
  const walks = await q.eval(`(async () => { let n = 0; const k = __cdbChat, f = k.fiberFind; return await new Promise((done) => { const row = document.querySelector("[data-turn-key]"); F.walked = 0; let i = 0; const t = setInterval(() => { row.toggleAttribute("data-odd"); row.setAttribute("data-turn-key", row.getAttribute("data-turn-key")); if (++i === 8) { clearInterval(t); done(F.walked); } }, 120); }); })()`);
  say(walks === 0, "... and is asked for once per finished turn (" + walks + " more walks in 8 looks)");
};
{ const facts = SPECIAL["facts that no recording shows"]; SPECIAL["facts that no recording shows"] = async (b, say, page) => { await facts(b, say, page); await factsInactive(b, say, page); }; }

SPECIAL["the anchor of the replies is gone"] = async (b, say, page) => {
  const lines = (p) => p.eval("F.warns.filter((w) => w.includes('no-reply-found')).length"), code = S("code-tool-run");
  const open = async (path, first) => { const p = await b.page(await b.context(), path); if (first) await p.paint(first); await p.inject(withRules(page)); return p; };
  // After every picture the row's or the transcript's test id is another one.
  const lose = (what) => `const f = F.paint; F.paint = (s) => { f(s); document.querySelectorAll('${what}').forEach((n) => { n.removeAttribute("data-testid"); n.removeAttribute("role"); }); }; 0`;
  const ROWS = '[data-testid="assistant-message"]', LIST = '[data-testid="epitaxy-virtual-transcript"],[role="feed"]';
  for (const [what, sel, steps] of [["Chat, the rows", ROWS, short], ["Chat, the transcript", LIST, short], ["Code, the rows", ROWS, code.slice(3)], ["Code, the transcript", LIST, code.slice(3)]]) {
    const p = await b.page(await b.context()); await p.eval(lose(sel)); await p.paint(steps[0]); await p.inject(withRules(page));
    for (const s of steps.slice(1)) { await p.paint(s); await sleep(130); } await sleep(200);
    say((await lines(p)) === 1 && !(await p.eval("F.clicks.length")), what + ": nothing is read, one warning");
  }
  // A reply that brings no control either: only the status tells that there was one.
  const status = (streaming, more = {}) => `F.paint(${JSON.stringify({ ...short[0], views: [{ ...short[0].views[0], row: null }] })}); (() => { const a = document.querySelector('[data-testid="response-status-announcer"]'); const f = a.__reactFiber$t.alternate.return; f.memoizedProps = { isStreaming: ${streaming}, userStopped: false, conversationUuid: "", ...${JSON.stringify(more)} }; a.firstChild.firstChild.nodeValue = "${streaming}" + Math.random(); })(); 0`;
  const run = async (more, between) => { const p = await open("/new"); await p.eval(status(true)); await sleep(150); if (between) await between(p); await p.eval(status(false, more)); await sleep(250); return lines(p); };
  say((await run({})) === 1, "the status says that a reply ended well, and there was no row: a warning");
  say((await run({ userStopped: true })) === 0 && (await run({ replyFailed: true })) === 0, "... stopped or failed before the first row: normal");
  say((await run({}, async (p) => { await p.eval(`document.body.insertAdjacentHTML("beforeend", '<div id="x"><div data-testid="assistant-message" data-turn-key="t">x</div></div>')`); await sleep(150); await p.eval('document.getElementById("x").remove()'); await sleep(150); })) === 0, "... with a row in between: normal");
  // Pages without a reply.
  const empty = await open("/new", { ...short[0], views: [{ ...short[0].views[0], id: "new", row: null }] }); await empty.eval("document.querySelector('[data-cds]').toggleAttribute('data-busy')"); await sleep(250);
  const list = await open("/recents"); await list.eval(`document.body.insertAdjacentHTML("beforeend", '<button data-testid="action-bar-read-aloud" data-state="idle">r</button>')`); await sleep(250);
  const fine = await open("/", short[2]); await sleep(250);
  say(!(await lines(empty)) && !(await lines(list)) && !(await lines(fine)), "an empty chat, another page and a finished chat: no line");
};

async function pool(jobs, size) {
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: size }, async () => { while (i < jobs.length) { const n = i++; out[n] = await jobs[n](); } }));
  return out;
}
const safely = async (f) => { try { return await f(); } catch (e) { return [[false, "ran to its end: " + String(e.message).split("\n")[0]]]; } };
const special = (browser, name, page) => safely(async () => { const out = []; await SPECIAL[name](browser, (g, t) => out.push([!!g, t]), page); return out; });
const anyCase = (browser, name, page) => (CASES[name] ? safely(() => check(browser, name, page)) : special(browser, name, page));

// ------------------------------------------------------------------------------ 4
// [guard, text in js/auto_read_aloud_page.js, replacement, the case that must fail]
const TOOLS = "code: tool run with false ends, every stale copy lies", FACTS = "facts that no recording shows", ACTIONS = "carrying out actions", WATCHED = "what the page script looks at",
  NEWPANE = "code: stopped in a new pane beside a running one", WORDS = "words of the page", NAMES = "code: one session under two names", ALARM = "no false alarm", CANARY = "the anchor of the replies is gone";
const MUTANTS = [
  ["only the current copy counts", "return hit && hit.current ? hit.props : null;", "return hit ? hit.props : null;", "code: the current announcer copy cannot be told"],
  ["the turn must be the row's", "if (!turn || turn.key !== reply.key) {", "if (!turn) {", FACTS],
  ["no stop reason is null", "? word(chat.stopReason) : null;", "? word(chat.stopReason) : undefined;", TOOLS],
  ["no end is null", ': "unknown") : null;', ': "unknown") : undefined;', "chat: short reply"],
  ["an end without a reason", ': "unknown") : null;', ": null) : null;", FACTS],
  ["all rows of a turn", "reply.rows.forEach(", "[reply.el].forEach(", TOOLS],
  ["Code: control in the tail outlet", '!b || (surface === "code" && !b.closest(TAIL)) ? null', "!b ? null", TOOLS],
  ["a refusing control", "disabled: refused,", "disabled: false,", FACTS],
  ["a control not drawn yet", 'visible: i.reason !== "hidden"', "visible: true", FACTS],
  ["status of a hidden page", "!kit.shown(a) || a", "a", TOOLS],
  ["status named by its session", "return named ? t.id === named : t.pane.contains(a);", "return t.pane.contains(a);", "code: split view, status outside both panes, named by its session"],
  ["status that is nobody's", "list.every(function (a) { return a.pane; })", "true", "code: split view, status outside both panes, nobody named"],
  ["a call or dictation in any pane", "values.indexOf(true) >= 0 ? true : ", "", FACTS],
  ["one pane that can tell", "values.indexOf(false) >= 0 ? false : null", "values.indexOf(null) >= 0 ? null : false", FACTS],
  ["limit only after our press", "if (!limitDue) return false;", "", FACTS],
  ["a limit notice counts once", "|| n.id === seenLimit", "", "limit notice: pause, one notice, off and on ends it"],
  ["looks for a limit notice", "limitDue = mine.due = true; look();", "", ACTIONS],
  ["the pause is shown", "kit.notice(PAUSED, { ms: 8000 });", "", "limit notice: pause, one notice, off and on ends it"],
  ["a pane without an id", "if (!t.id) {", "if (false) {", FACTS],
  ["one session drawn twice", "rootsOf[t.id].push(t.root); return; }", "}", FACTS],
  ["stop press before the transcript", "!i.session && (!i.root || !i.root.isConnected)", "false", "inputs"],
  ["a stop press is told once", "if (i.told[v.id] || !(open", "if (!(open", "inputs"],
  ["a stop press grows old", "if (now - i.at > (i.session ? NAMED_INPUT_MS : INPUT_MS)) {", "if (false) {", "inputs"],
  ["... with a trace", 'unknown("press");', "", "inputs"],
  ["a press goes to its session only", "!(open || named || around)", "!(open || i.session || around)", NEWPANE],
  ["a press under another name reaches the pane around it", "if (box && !panes.some(function (t) { return t.id === i.session; })) i.root = box.root;", "", NAMES],
  ["... but still waits for its session", "if (named || (around && !i.session)) done = true;", "if (named || around) done = true;", NEWPANE],
  ["... and only when nobody else can be meant", "return t.pane.contains(node) && oneComposer(t);", "return t.pane.contains(node);", NEWPANE],
  ["a press with a session waits longer", "i.session ? NAMED_INPUT_MS : INPUT_MS", "INPUT_MS", NEWPANE],
  ["a press waits for its session", "return !done;", "return false;", NEWPANE],
  ["a session's name comes first", "if (SESSION_ID.test(id)) i.session = id;", "", NEWPANE],
  ["a pane counts only with one composer", "}).length < 2;", "}).length < 9;", "inputs"],
  ["a draft's name is no session", "SESSION_ID.test(id)", "id", NEWPANE],
  ["a Code composer without a session has no pane", 'box && box.surface !== "code" && closest(node, CHAT_COMPOSER)', "box", NEWPANE],
  ["a press without a pane is told to every view", "if (named || (around && !i.session)) done = true;", "done = true;", NEWPANE],
  ["a lookup that fails during a press", "} catch (e) {}\n      inputs", "} catch (e) { return; }\n      inputs", WATCHED],
  ["no end mark leaves a trace", 'if (n && n.reply.newestDrawn === null) unknown(', "if (false) unknown(", "chat: the page marks no end of the transcript"],
  ["... only for a reply being written", 'unknown("newest", n.reply.rows.some(function (r) { return r.matches(LIVE); }));', 'unknown("newest", true);', ALARM],
  ["a pane without an id: only then too", 'unknown("pane", !!first && first.rows.some(function (r) { return r.matches(LIVE); }));', 'unknown("pane", true);', ALARM],
  ["... but then", 'unknown("pane", !!first && first.rows.some(function (r) { return r.matches(LIVE); }));', 'unknown("pane");', ALARM],
  ["normal events are notes", "(odd(name) ? warn : note)(name", "warn(name", "code: Escape"],
  ["anomalies are warnings", "(odd(name) ? warn : note)(name", "note(name", "code: the current announcer copy cannot be told"],
  ["the line names what was missing", "(odd(name) ? lacks() : \"\")", '""', ALARM],
  ["the start is a note", 'note("start"', 'warn("start"', ALARM],
  ["an error under another key is named", 'if (row && row.end) why = "end:" + row.end;', "", "code: a turn that ends in an error, under a new key"],
  ["... and only an end", "if (row && row.end) why", "if (row) why", "code: a reply that vanishes for another one without an end mark"],
  ["an inactive pane's status", "p: silentStatus(t), at: now };", "p: null, at: now };", "code: stopped on another device, its pane inactive"],
  ["... of that session", "p.speaks !== false || p.sessionId !== t.id ||", "p.speaks !== false ||", FACTS],
  ["... not found is unknown, not none", "if (known.p) return { isStreaming: known.p.isStreaming, userStopped: known.p.userStopped };", "return known.p ? { isStreaming: known.p.isStreaming, userStopped: known.p.userStopped } : null;", FACTS],
  ["... asked for however the turn was armed", "if (!row || !button || row.streaming === \"true\" || row.busy)", "if (!row || !button || row.streaming !== \"false\" || row.busy)", "code: armed by data-busy alone, a normal end"],
  ["... forgotten when the turn goes on", "{ delete quiet[t.id]; return null; }", "return null;", FACTS],
  ["... once for a turn that is over", "(known.p ? waiting || known.p.isStreaming :", "(known.p ? true :", FACTS],
  ["the canary: a control without a reply", "if ((!rows || !panes.length) && all(CONTROL).some(kit.shown))", "if (false)", CANARY],
  ["... or without its transcript", "(!rows || !panes.length)", "(!rows)", CANARY],
  ["... a good end without a row", "else if (ended && !sawRow)", "else if (false)", CANARY],
  ["... not if a row was there", "ended && !sawRow", "ended", CANARY],
  ["... not after a stop or a failure", "!!p && !p.userStopped && !p.replyFailed;", "!!p;", CANARY],
  ["the nested stop button counts", ",' +\n    '[data-testid=\"code-prompt-stop-nested\"]'", "'", "inputs"],
  ["a reply begins: attribute", 'return r.attributeName === "data-is-streaming" && r.oldValue !== "true" && r.target.matches(LIVE);', "return false;", "fifty times as fast"],
  ["a reply begins: row", "return n.nodeType === 1 && (n.matches(LIVE) || !!n.querySelector(LIVE));", "return false;", "fifty times as fast"],
  ["end reasons are words", "? word(turn.end.reason) :", "? turn.end.reason :", WORDS],
  ["stop reasons are words", "? word(chat.stopReason) :", "? chat.stopReason :", WORDS],
  ["names are limited", 'name = "more";', ";", WORDS],
  ["Cowork is silent", "|| COWORK_MEASURED); }", "|| true); }", "cowork: not measured, so silent by code, even with a normal stop reason"],
  ["Cowork leaves a trace", 'note("cowork-not-measured", "replies in Cowork are not read yet");', "", "cowork: not measured, so silent by code, even with a normal stop reason"],
  ["two status elements", "own.length === 1 ?", "own.length ?", FACTS],
  ["a side chat's status", " || a.closest(SIDE_CHAT)) return;", ") return;", FACTS],
  ["a status of a session elsewhere", "return named ? t.id === named : t.pane.contains(a);", "return named && t.id === named || t.pane.contains(a);", FACTS],
  ["watched: dictation, voice call", '"data-dictating": "", "data-voice-call": "",', "", WATCHED],
  ["watched: aria-disabled", '"aria-disabled": CONTROL, ', "", WATCHED],
  ["speak: dictation asked of its own pane", "kit.composer({ root: root }).dictating", "kit.composer().dictating", ACTIONS],
  ["the late limit look", "[1200, 4000]", "[1200]", ACTIONS],
  ["nothing plays", 'add(counts.refused, "no-playback");', "", ACTIONS],
  ["spoken only when it plays", 'if (b && b.state && b.state !== "idle") {', "if (b) {", ACTIONS],
  ["a claim ends", "later(HOLD_MS, function () { delete locks[key]; release(); });", "", "a claim is given back after its time"],
  ["stop: address", 'if (routes) routes.removeEventListener("currententrychange", onRoute);', "", "switched off while the reply is written"],
  ["trusted clicks", "e.isTrusted ? closest(e.target, STOP) : null", "closest(e.target, STOP)", "inputs"],
  ["trusted Escape", 'e.isTrusted && e.key === "Escape"', 'e.key === "Escape"', "inputs"],
  ["Escape in a composer", "closest(e.target, COMPOSER) : null", "document.querySelector(COMPOSER) : null", "inputs"],
  ["side chat: stop", "if (b && !b.closest(SIDE_CHAT))", "if (b)", "inputs"],
  ["side chat: Escape", "if (box && !box.closest(SIDE_CHAT))", "if (box)", "inputs"],
  ["Escape is heard", 'input("escape", box)', "void 0", "code: Escape"],
  ["stop is heard", 'input("stopPressed", b)', "void 0", "code: stop button before the row exists"],
  ["bursts share a look", "if (left <= 0) look();", "if (true) look();", "10,000 mutations while a reply is written"],
  ["hidden window", "document.hidden ? HIDDEN_GAP_MS : GAP_MS", "GAP_MS", "window hidden"],
  ["unrelated changes", "else if (known || Object.keys(waits).length) soon();", "else soon();", "10,000 mutations while a reply is written"],
  ["any change while a decision waits", "(known || Object.keys(waits).length)", "(known)", "chat: classic shape (not measured live)"],
  ["the status text", "        watch(a);\n", "", "chat: short reply"],
  ["address, now", "Promise.resolve().then(soon);", "", "inputs"],
  ["address, later", "routeTimer = later(ROUTE_MS, look);", "", "inputs"],
  ["wake after the time", " + WAKE_LATE_MS, function", ", function", ACTIONS],
  ["one timer per decision", "if (waits[a.key]) cancel(waits[a.key]);", "", ACTIONS],
  ["no wake for a made decision", "if (waits[key]) cancel(waits[key]);", "", ACTIONS],
  ["another window has it", "if (!lock) { answer(false); return undefined; }", "if (!lock) { answer(true); return undefined; }", "two windows on one chat"],
  ["its own claim", "if (locks[key]) return answer(true);", "", ACTIONS],
  ["a claim granted too late", "          if (run !== me) return undefined;\n", "", ACTIONS],
  ["no Web Locks", 'return without("no Web Locks");', "return;", "no Web Locks"],
  ["speak: that turn only", "!!reply && isNewest(reply) && reply.key === a.turnKey ?", "!!reply ?", ACTIONS],
  ["speak: tail outlet", '(!b || (reply.surface === "code" && !b.closest(TAIL)))', "!b", ACTIONS],
  ["speak: dictation", 'else if (kit.composer({ root: root }).dictating !== false) why = "dictation";', "", ACTIONS],
  ["a failed picture", "act(rules.observe(null));", "", "inputs"],
  ["the last drawn row is not the newest", "if (n && !isNewest(n.reply)) n = null;", "", FACTS],
  ["writing cannot be told", "row.streaming = undefined;", "", "code: whether it is being written cannot be told"],
  ["state cannot be told", 'i.state === "unavailable" ? null : i.state', 'i.state === "unavailable" ? "idle" : i.state', "code: the state of the control cannot be told"],
  ["stop: observer", "observer.disconnect();", "", "switched off while the reply is written"],
  ["stop: click", 'window.removeEventListener("click", onClick, true);', "", "switched off while the reply is written"],
  ["stop: keys", 'window.removeEventListener("keydown", onKey, true);', "", "switched off while the reply is written"],
  ["stop: timers", "Object.keys(timers).forEach(cancel);", "", "switched off while a decision waits"],
  ["stop: claims", "Object.keys(locks).forEach(function (key) { locks[key](); });", "", "two windows on one chat"]
];


const chromium = findChromium();
if (!chromium) {
  console.log("\n3. Page script\n  SKIP no chromium/chrome on this machine");
  skipped.push("chromium");
} else {
  const browser = await Browser.start(chromium);
  try {
    const only = process.env.CASE;
    const names = [...Object.keys(CASES), ...Object.keys(SPECIAL)].filter((n) => !only || n.includes(only)), heavy = names.filter((n) => n.startsWith("10,000"));
    console.log("\n3. Page script in headless Chromium");
    const usual = names.filter((n) => !heavy.includes(n));
    const results = await pool(usual.map((n) => () => anyCase(browser, n)), 6);
    for (const n of heavy) { usual.push(n); results.push(await anyCase(browser, n)); } // alone: it measures
    usual.forEach((n, i) => {
      console.log("  " + n + (results[i].looks ? `  [${results[i].looks} looks]` : ""));
      results[i].forEach(([g, t]) => ok(g, "  " + t));
    });
    if (!only || process.env.MUTANTS) {
      console.log("\n4. Mutants of the page script");
      const done = await pool(MUTANTS.map(([, from, to, name]) => async () => {
        if (count(pageSrc, from) !== 1) return [[true, "its text is not in the page script once"]];
        return anyCase(browser, name, pageSrc.replace(from, () => to));
      }), 6);
      // A check that is red without the mutant proves nothing.
      const redAnyway = (name) => new Set((results[usual.indexOf(name)] || []).filter(([g]) => !g).map(([, t]) => t));
      MUTANTS.forEach(([guard, from, , name], i) => {
        const red = done[i].filter(([g, t]) => !g && !redAnyway(name).has(t)).map(([, t]) => t);
        ok(count(pageSrc, from) === 1 && red.length > 0, `${guard} -> ${name}: ${red.length ? red[0].slice(0, 110) : "SURVIVED"}`);
      });
    }
  } finally {
    await browser.stop();
  }
}

console.log(`\n${pass} passed, ${fail} failed` + (skipped.length ? `, skipped: ${skipped.join(", ")}` : ""));
process.exit(fail ? 1 : skipped.length ? SKIP_EXIT : 0);
