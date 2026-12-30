#!/usr/bin/env node
// Quick write on Wayland (issue #394): js/quick_write_wayland.js, the object
// upstream's controller gets instead of claude-native's X11 half.
//
//   [1] session and backend selection; X11 leaves everything to upstream
//  [1b] who provides it, Anthropic or this module: the decision table, the user's
//       choice, its lock, the kill switch, read once and latched
//  [1a] Umbriel, Wayfire, niri: which compositor this is
//   [2] child start: passive until activate, HUD rules before hold keys, replay
//   [3] the dictation call order measured on X11 (timeline A), call by call
//   [4] other targets: terminal, Claude's own window, unreadable
//   [5] events: stray, swallowed keys as two edges, unknown ones, screen lock
//   [6] active window: a cache, the HUD's own handle, ids across children
//   [7] every failure closes: missing bridge, unavailable, no ready line, a
//       child that dies, hangs, writes garbage, keeps dying
//  [7b] setup steps for the user, recheck
//  [7c] running a setup step by its id
//  [7d] caps events: paste permission, a key watcher that dies and returns
//   [H] hold keys of the user's own
//   [8] clipboard shapes
//   [9] HUD window
//  [9b] GNOME: the bar's own process, both halves over the real socket
//   [V] GNOME: findings of a review, each failed before its fix
//   [G] own hold keys on GNOME: one question, what GNOME has is stored
//   [C] GNOME: putting the user's clipboard back, with the helper's own contract
//   [K] this module and the real key storage (js/custom_shortcuts_main.js) together
//   [R] the compiled patch on the extract (tmp/app.asar.contents or
//       CDB_BUNDLE_DIR; skipped without one): applies, idempotent, fails loud;
//       then upstream's REAL patched Settings function and controller, driven
//       by the fake child: hold, speak, insert, restore; terminal; card focus;
//       helper death; X11.
//
// The child is a real process (fixtures/quick-write-bridge.mjs) speaking the
// protocol over real pipes. CDB_QW_JS runs another copy of the module (mutation
// checks); CDB_QW_ONLY=H runs one part; CDB_QW_JOBS=1 runs one block at a time.
// Exit codes: 0 = PASS, other = FAIL.
//
// Time limits in here. A check waits for what it is about (until), then reads. A
// limit that must not strike in a scenario is long; one that must strike is made
// short when its moment comes (w.limits). "Not before" is exact, "not for ever" is
// generous: a busy CI runner can take seconds for what takes milliseconds here.

import { readFileSync, readdirSync, readlinkSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import * as cp from "node:child_process";
import { AsyncLocalStorage } from "node:async_hooks";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import net from "node:net";
import util from "node:util";
import { serialize } from "node:v8";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..", "..", "..");
const require = createRequire(import.meta.url);
const BUILD_DIR = join(process.env.CDB_BUNDLE_DIR || join(ROOT, "tmp", "app.asar.contents"), ".vite", "build");
const MODULE_FILE = join(ROOT, "js", "quick_write_wayland.js");
const MODULE = process.env.CDB_QW_JS || MODULE_FILE;
const PATCH_BIN = process.env.CDB_QW_PATCH_BIN || join(ROOT, "patches", "linux", "fix_quick_write_wayland");
// Generous where a test expects an answer (CI runs many harnesses at once); a
// test about a time limit shortens that one (world({ times }), w.limits).
const TIMES = "var T = {READY: 20000, ANSWER: 20000, REQUEST: 15000, PROBE: 15000, PASTE: 15000, SETUP: 15000, SHELL: 20000, SHELLASK: 15000, ACTIVATE: 15000, RESTORE: 6000, SETTLED: 10000, AGAIN: 300, CLIPWAIT: 20000, BEAT: 15000, IDLE: 60000, SLOW: 20000, KEEP: 60000, LINGER: 250, YES_TTL: 300000, NO_TTL: 400, BACKOFF: 5, STABLE: 60000, HOST: 20000, FOCUS: 15000, GRACE: 15000, KILL: 15000, MAX_FAILS: 4, MAX_TIMEOUTS: 3};";
const source = readFileSync(MODULE, "utf8").replace(/^ {2}var T = \{.*\};$/m, "  " + TIMES + " globalThis.__cdbQwTimes = T;"); // see w.limits
if (!source.includes(TIMES)) throw new Error("the module's time table moved");
// A name that is missing above would be an undefined time limit in every test.
{
  const names = (t) => t.match(/[A-Z_]+(?=: \d)/g).sort().join(), theirs = /^ {2}var T = \{.*\};$/m.exec(readFileSync(MODULE, "utf8"));
  if (!process.env.CDB_QW_JS && names(theirs[0]) !== names(TIMES)) throw new Error("the module's time table has other names: " + names(theirs[0]));
}

let pass = 0;
const failures = [];
function ok(cond, label, extra) {
  if (cond) { pass++; say("  PASS " + label); }
  else { failures.push(label); say("  FAIL " + label + (extra !== undefined ? "  -> " + util.inspect(extra, { depth: 5, breakLength: 200 }) : "")); }
}
const eq = (label, a, b) => ok(util.isDeepStrictEqual(a, b), label, a);
// Blocks share nothing, so several run side by side: nearly all of their time is
// waiting, for a limit to pass or a process to start. Each has its own directory for
// the bar's processes, its worlds end with it, and its lines are printed in the
// order of this file.
const SLOTS = Number(process.env.CDB_QW_JOBS) || 6;
const current = new AsyncLocalStorage(), root = { name: "", out: [], done: false }, running = [], queue = [];
let busy = 0;
function say(line) { const b = current.getStore(); if (b && !b.printed) b.out.push(line); else console.log(line); }
function block(fn, name) {
  const up = current.getStore() || root, b = { name: name || up.name, out: [], worlds: [], done: false };
  up.out.push(b);
  running.push(current.run(b, async () => {
    if (busy < SLOTS) busy++; else await new Promise((go) => queue.push(go)); // a slot is handed on
    try { await fn(); } catch (e) { ok(false, b.name + ": ran to its end", e); }
    b.worlds.forEach(close);
    b.done = true; print();
    if (queue.length) queue.shift()(); else busy--;
  }));
}
function print(b = root) { // false: this one is not through yet
  while (b.out.length) { if (typeof b.out[0] === "string") console.log(b.out[0]); else if (!print(b.out[0])) return false; b.out.shift(); }
  return (b.printed = b.done);
}
function part(title, fn) {
  if (process.env.CDB_QW_ONLY && !title.startsWith("[" + process.env.CDB_QW_ONLY + "]")) return; // one part, for work on it
  block(() => { say("\n" + title); return fn(); }, title);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A wait that ends without what it waited for is said, also where no check reads the result.
async function until(fn, ms = 45000) {
  const from = new Error().stack.split("\n")[2];
  for (const end = performance.now() + ms; performance.now() < end; await sleep(4)) if (await fn()) return true;
  if (ms > 2000) say("  NOTE waited " + ms / 1000 + " s in vain " + /:\d+:\d+/.exec(from)?.[0]);
  return false;
}

const scratch = mkdtempSync(join(tmpdir(), "qw-adapter-"));
// Nothing this run starts may outlive it, however it ends. A helper goes when its
// harness does (its socket closes), except a frozen one, and the adapter's own clean-up
// needs this process alive or a regular end. So a shell of its own waits for the end of
// a pipe that only this process holds, and kills what is left. Only ours: by the pid
// every helper is given, and by the scratch directory of the bar's processes.
{
  const sh = spawn("/bin/sh", ["-c", 'while read -r x; do :; done; for d in /proc/[0-9]*; do p=${d#/proc/}; [ "$p" = "$$" ] && continue; c=$(tr "\\0" " " <"$d/cmdline") 2>/dev/null || continue; case "$c" in *"quick-write-bridge.mjs quick-write --own-pid $1 "*|*"quick-write-hud-host.cjs "*"$2/"*) kill -9 "$p";; esac; done 2>/dev/null', "qw-adapter-end", String(process.pid), scratch], { stdio: ["pipe", "ignore", "ignore"], detached: true });
  sh.on("error", () => {}); sh.unref(); sh.stdin.on("error", () => {}); sh.stdin.unref?.();
}
const BRIDGE = join(scratch, "wlroots-bridge");
writeFileSync(BRIDGE, `#!/bin/sh\nexec '${process.execPath}' '${join(here, "fixtures", "quick-write-bridge.mjs")}' "$@"\n`, { mode: 0o755 });
// The app's own binary, as the adapter starts it for the bar on GNOME.
const HOST_JS = process.env.CDB_QW_HOST_JS || join(ROOT, "js", "quick_write_hud_host.js");
const APP = join(scratch, "claude");
writeFileSync(APP, `#!/bin/sh\nexec '${process.execPath}' '${join(here, "fixtures", "quick-write-hud-host.cjs")}' "$@"\n`, { mode: 0o755 });
const GNOME = { keys: "chord", stray: false, swallow: false, clipboard: true, hud: "host", hudOverFullscreen: true, window: true, field: true, paste: "ready", setup: [], notes: ["Hold F8 to dictate."] };
const EDITOR = 4194307, TERMINAL = 5242883, CLAUDE = 8388611, HUD = 9437187;
const LONG = "Hyprland 0.41 with this configuration (~/.config/hypr/hyprland.conf) was not measured. ".repeat(6);
const SAVED = "application/x-cdb-quick-write-saved";
const HINT = 'electron application/osclipboard;format="x-kde-passwordManagerHint"';
const MARK = 'electron application/osclipboard;format="ClaudePastedText"';
const plainItem = (text) => ({ types: ["text/plain"], getType: async () => new Blob([text], { type: "text/plain" }) });

const early = [];
let sockets = 0;
// Where this block's bar processes have their directories.
const barDir = () => { const b = current.getStore(); if (!b.dir) mkdirSync(b.dir = join(scratch, "b" + ++sockets)); return b.dir; };
// The helper (and the bar) tells this harness what it did, then the adapter: two
// pipes, both ready in the same round of the event loop, in any order. What the
// adapter hears waits for the end of that round, so whoever continues behind its
// answer finds everything here that came before it.
const second = (e) => { const on = e.on; e.on = (name, f) => on.call(e, name, (...a) => setImmediate(f, ...a)); return e; };
function spawnFor(w) {
  return (...a) => {
    const at = a[1].indexOf("quick-write-end");
    if (at > 0) w.reap = Number(a[1][at + 1]); // the shell that kills after the app's end: its rounds of 0.2 s
    const p = cp.spawn(...a);
    if (at < 0 && p.stdio[3]) w.pipes.set(p.pid, p.stdio[3]); // the app's end of a bar's socket, for h.sync
    if (at < 0) [p, p.stdout, p.stderr, p.stdio[3]].forEach((e) => e && second(e));
    if (at < 0 && p.stdin) { // how many requests the app has written to this process, for w.sync
      const write = p.stdin.write;
      p.stdin.write = (line, ...r) => { w.written.set(p.pid, (w.written.get(p.pid) || 0) + 1); return write.call(p.stdin, line, ...r); };
    }
    return p;
  };
}
// The end of a world: nothing of it stays behind, a frozen helper neither.
function close(w) {
  try { w.app["will-quit"]?.(); } catch {}
  for (const k of [...w.kids, ...(w.hosts || [])]) if (!k.closed) { const pid = k.pid || k.info?.pid; if (pid) try { process.kill(pid, "SIGKILL"); } catch {} k.s.destroy(); }
  w.server.close(); w.hostServer?.close();
}
// One app process: the module in its own global, its own fake desktop.
async function world({ env = {}, fake = {}, globals = {}, start = true, platform = "linux", times = {}, nixos = false, sway = true, niri = true, resources = join(scratch, "none"), doctor = "{}", own, menus, shortcuts, gnome = "48.4", program = null, bar = null, route } = {}) {
  // gnome: what claude-native says GNOME Shell's version is (or a function).
  // program: what the installed gnome-shell says.
  // route: the user's stored choice as js/extra_settings_main.js reads it.
  // shortcuts: the real js/custom_shortcuts_main.js on a userData dir with these files.
  if (bar) {
    route ??= "extra";
    fake = { hello: { ev: "ready", proto: 1, desktop: "gnome", caps: { ...GNOME, ...bar.caps } }, error: { focus: "GNOME lets no program give the keyboard to another app" }, ...fake };
    env = { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "ubuntu:GNOME", WAYLAND_DISPLAY: "wayland-0", DISPLAY: ":9", XDG_RUNTIME_DIR: barDir(), QW_HOST_SOCK: join(scratch, "h" + ++sockets), QW_HOST_JS: bar.js || HOST_JS, QW_HOST: JSON.stringify(bar.host || {}), ...env };
    globals = { __cuWlrootsBridgeBin: undefined, __cuGnomeBridgeBin: BRIDGE, ...globals };
  }
  const w = { prefs: [], shell: 0, log: [], reqs: [], kids: [], field: "", events: [], real: [], app: {}, eof: 0, written: new Map(), pipes: new Map() };
  const path = join(scratch, "s" + ++sockets);
  w.server = net.createServer((s) => {
    // send() resolves once the helper did it, so all it reported before is in.
    const acks = new Map(), kid = { s, reqs: [], ends: [], closed: false, send: (o) => new Promise((done) => { if (kid.closed) return done(); const n = ++sockets; acks.set(n, done); s.write(JSON.stringify({ ...o, n }) + "\n"); }) };
    w.kids.push(kid); w.kid = kid;
    let buf = "";
    s.setEncoding("utf8");
    s.on("error", () => {});
    s.on("close", () => { kid.closed = true; if (w.kid === kid) w.clip = []; // a selection goes with its owner
      acks.forEach((f) => f()); });
    s.on("data", (d) => {
      buf += d;
      for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) {
        const o = JSON.parse(buf.slice(0, i));
        if (o.argv) { kid.argv = o.argv; kid.pid = o.pid; }
        if (o.req) { w.reqs.push(o.req); kid.reqs.push(o.req); if (o.req.op === "focus" && w.win) w.win.focused = o.req.target === "hud"; }
        if (o.field !== undefined) w.field = o.field;
        if (o.clip) w.clip = o.clip;
        if (o.late) w.late = o.clip;
        if (o.overlap) (w.overlaps ||= []).push(o.overlap);
        if (o.early) early.push(o.early);
        if (o.eof) w.eof++;
        if (o.end) kid.ends.push(o.end);
        if (o.ack) setImmediate(acks.get(o.ack)); // as in second()
      }
    });
  });
  await new Promise((r) => w.server.listen(path, r));
  if (bar) {
    // w.hosts: every bar process, with what it did (acts) and a way to script it (js).
    w.hosts = [];
    w.hostServer = net.createServer((s) => {
      const h = { acts: [], closed: false, js: (t) => s.write(t + "\n"), did: (...a) => h.acts.some((x) => a.every((v, i) => util.isDeepStrictEqual(x[i], v))), when: (...a) => until(() => h.did(...a)), s };
      w.hosts.push(h); w.host = h;
      // The bar hears the app on one socket and this harness on another, and answers each on
      // its own: no order between them. So a mark (it did what this harness sent), a ping
      // behind all the app has sent (it did that too, and the app has its answers), and a
      // mark again (all it told of that is in). True when it answered all three.
      let mark = 0, heard = "";
      const marked = () => { const n = ++sockets; h.js('T.tell("mark",' + n + ")"); return until(() => h.closed || mark === n, 20000); };
      h.sync = async () => {
        const pipe = w.pipes.get(h.info.pid), pongs = () => heard.split("pong").length, ping = serialize({ t: "ping" }), size = Buffer.alloc(4);
        if (!h.listens) { h.listens = true; pipe.on("data", (d) => { heard += d.toString("latin1"); }); }
        await marked(); const n = pongs();
        size.writeUInt32LE(ping.length); pipe.write(Buffer.concat([size, ping]));
        await until(() => h.closed || pongs() > n, 20000);
        return (await marked()) && !h.closed && pongs() > n;
      };
      let buf = "";
      s.setEncoding("utf8"); s.on("error", () => {}); s.on("close", () => { h.closed = true; });
      s.on("data", (d) => { buf += d; for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) { const a = JSON.parse(buf.slice(0, i)); if (a[0] === "mark") { mark = a[1]; continue; } if (a[0] === "start") h.info = a[1]; h.acts.push(a); } });
    });
    await new Promise((r) => w.hostServer.listen(env.QW_HOST_SOCK, r));
  }
  w.env = { PATH: process.env.PATH, XDG_SESSION_TYPE: "wayland", SWAYSOCK: "/x", QW_FAKE_SOCK: path, QW_FAKE: JSON.stringify(fake), ...env };
  class BrowserWindow {
    static getFocusedWindow() { return w.front || null; }
    static fromId(id) { return w.front && w.front.id === id ? w.front : null; }
    constructor(options) {
      this.options = options; this.calls = []; this.on_ = {}; this.focused = false; this.visible = false; this.gone = false; w.win = this;
      this.webContents = { on() {}, setWindowOpenHandler() {}, isDestroyed: () => this.gone, focus: () => this.calls.push("webContents.focus"), setBackgroundThrottling() {} };
    }
    on(e, f) { (this.on_[e] ||= []).push(f); }
    fire(e, ...a) { (this.on_[e] || []).forEach((f) => f(...a)); }
    isDestroyed() { return this.gone; }
    isFocused() { return this.focused; }
    isVisible() { return this.visible; }
    show() { this.visible = this.focused = true; this.calls.push("show"); }
    showInactive() { this.visible = true; this.calls.push("showInactive"); }
    hide() { this.visible = this.focused = false; this.calls.push("hide"); }
    focus() { this.focused = true; }
    destroy() { this.gone = true; this.fire("closed"); }
    setAlwaysOnTop() {} setIgnoreMouseEvents(v) { this.calls.push("ignore " + v); } setShape() {} setBounds() { this.calls.push("setBounds"); }
    getNativeWindowHandle() { const b = Buffer.alloc(4); b.writeInt32LE(3); return b; }
  }
  const eclip = { log: [] };
  for (const k of ["has", "read", "readText", "write", "writeText", "clear"]) eclip[k] = async (v) => {
    eclip.log.push(k);
    if (k === "has") return false; if (k === "read") return [plainItem("x11 before")]; if (k === "readText") return w.x11clip; if (k === "writeText") w.x11clip = v; if (k === "write") w.xitems = v;
  };
  w.electron = {
    clipboard: eclip, BrowserWindow,
    ClipboardItem: class { constructor(m) { this.m = m; this.types = Object.keys(m); } async getType(t) { return typeof this.m[t] === "string" ? new Blob([this.m[t]], { type: t }) : this.m[t]; } },
    app: { whenReady: () => Promise.resolve(), on: (e, f) => { w.app[e] = f; }, getAppPath: () => "/app", getAccessibilitySupportFeatures: () => [],
      commandLine: { hasSwitch: (k) => k in (bar?.switches || {}), getSwitchValue: (k) => bar.switches[k] } },
    screen: { on: (e, f) => { w.screen = f; }, getAllDisplays: () => [{ bounds: { x: 0, y: 0, width: 1600, height: 1000 } }], getPrimaryDisplay: () => ({ scaleFactor: 1 }), getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1600, height: 1000 } }), getCursorScreenPoint: () => ({ x: 0, y: 0 }) },
    nativeImage: {}, nativeTheme: { shouldUseDarkColors: true, on: (e, f) => { w.themed = f; } },
  };
  w.global = { __cdbDiag: (s) => { w.log.push(String(s)); if (process.env.CDB_QW_TRACE) say("    " + (Date.now() % 1e6) + " " + s); }, __cuWlrootsBridgeBin: BRIDGE, __cdbCuDecision: { backend: "wlroots-bridge" }, ...(route !== undefined && { __cdbQuickWriteRoutePref: (key) => { w.prefs.push(key); return typeof route === "function" ? route(key) : typeof route === "string" ? { route, locked: false } : route; } }), ...globals };
  const proc = { platform, env: w.env, pid: process.pid, getuid: () => process.getuid(), resourcesPath: resources, execPath: bar?.exec || APP, once: (e, f) => { w["process." + e] = f; } };
  const req = (n) => (n === "electron" ? w.electron : n === "@ant/claude-native" ? { sableOtterGnomeVersion: async () => { w.shell++; return typeof gnome === "function" ? gnome() : gnome; } } : n === "child_process" ? { ...cp, spawn: spawnFor(w), execFile: (f, a, o, cb) => { if (a[0] === "doctor") { w.doctor = [f, a]; setTimeout(cb, 1, null, doctor); return; } w.program = (w.program || 0) + 1; setTimeout(cb, 1, program ? null : new Error("ENOENT"), program ? "GNOME Shell " + program + "\n" : ""); } } : n === "fs" && nixos ? { ...require("fs"), existsSync: (f) => f === "/etc/NIXOS" || existsSync(f) } : require(n));
  if (shortcuts) realShortcuts(w, shortcuts, req, proc);
  new Function("require", "process", "globalThis", Object.entries(times).reduce((t, [k, v]) => t.replace(new RegExp("\\b" + k + ": \\d+"), k + ": " + v), (sway ? source : source.replace("var SWAY = true;", "var SWAY = false;")).replace("var NIRI = true;", "var NIRI = " + niri + ";")))(req, proc, w.global);
  w.qw = w.global.__cdbQuickWrite;
  w.limits = (o) => Object.assign(w.global.__cdbQwTimes, o); // from now on; world({ times }) from the start
  // The user's own hold keys, as js/custom_shortcuts_main.js has them.
  w.own = own; w.stored = [];
  if (own || menus) w.global.__cdbCustomShortcuts = { holdKeys: () => w.own || {}, menuKeys: () => menus || {}, holdKeysChosen: (t, d) => w.stored.push([t, d]) };
  const note = (name, r) => function (...a) { w.real.push([name, ...a.filter((x) => typeof x !== "function")]); if (name === "watchVoiceoverSubscribePcm") w.pcm = a[0]; return r; };
  w.native = {
    watchVoiceoverStart: note("watchVoiceoverStart", Promise.resolve(true)), watchVoiceoverStop: note("watchVoiceoverStop"), watchVoiceoverSubscribePcm: note("watchVoiceoverSubscribePcm"),
    sableOtterAnnounce: note("sableOtterAnnounce", true), sableOtterScreenReaderRunning: note("sableOtterScreenReaderRunning", false), somethingElse: note("somethingElse", 7),
  };
  for (const k of ["sableOtterAvailable", "sableOtterReportTaps", "sableOtterStart", "sableOtterSetKeys", "sableOtterStop", "sableOtterProbe", "sableOtterPaste", "sableOtterCopy", "sableOtterSwallow", "sableOtterSwallowOff", "focusWindow", "getActiveWindowHandle", "sableOtterLastResultBeforeCaret", "sableOtterTrimSelection", "sableOtterReadWindow", "sableOtterAttachHud"]) w.native[k] = note(k);
  // A frozen helper that nobody replaces must fail a check, not hang the harness.
  // The helper hears the app on its stdin and this harness on a socket: two pipes, in no
  // order. So first every request the app has written has to be there.
  w.sync = async () => {
    const k = w.kid;
    if (!k) return null;
    await until(() => k.closed || (k.pid !== undefined && k.reqs.length >= (w.written.get(k.pid) || 0)), 20000);
    return Promise.race([k.send({}), sleep(20000)]);
  };
  w.ops = () => w.reqs.map((r) => r.op);
  w.since = () => { const n = w.reqs.length; return () => w.reqs.slice(n); };
  w.logged = (re) => w.log.filter((l) => re.test(l)).length;
  w.ready = () => until(() => w.reqs.some((r) => r.op === "set-keys"));
  w.begin = (n) => { w.a = n; n.sableOtterStart((e) => w.events.push(e)); n.sableOtterSetKeys("right-control+right-shift", "right-option", "right-control"); };
  current.getStore().worlds.push(w);
  await sleep(5); // app.whenReady(), and the answer about GNOME's version
  if (start) { w.begin(await w.qw.native(w.native)); if (!(await w.ready())) say("  (helper never got set-keys) " + util.inspect(w.log)); if (bar) await until(() => w.host?.info); await until(() => w.a.getActiveWindowHandle() !== 0, 2000); }
  return w;
}
// js/custom_shortcuts_main.js in the same app: w.file() is what it stored, w.call() one
// of its page's requests, w.rows() what the page draws.
const SHORTCUTS = readFileSync(process.env.CDB_QW_KEYS_JS || join(ROOT, "js", "custom_shortcuts_main.js"), "utf8");
function realShortcuts(w, { json, jsonc, prefs }, req, proc) {
  const dir = join(scratch, "ud" + ++sockets), handlers = {}, put = (f, t) => writeFileSync(join(dir, f), typeof t === "string" ? t : JSON.stringify(t));
  mkdirSync(dir);
  if (json) put("claude-desktop-extra.json", json);
  if (jsonc) put("claude-desktop-extra.jsonc", jsonc);
  put("claude_desktop_config.json", { preferences: { sableOtterEnabled: true, ...prefs } });
  w.userData = dir;
  w.electron.app.getPath = () => dir;
  w.electron.ipcMain = { handle: (ch, f) => { handlers[ch] = f; }, removeHandler() {} };
  w.electron.webContents = { getAllWebContents: () => [] };
  w.electron.globalShortcut = { isRegistered: () => false, register: () => true, unregister() {} };
  w.global.__cdbSenderGuard = { okSender: () => true };
  new Function("require", "process", "globalThis", SHORTCUTS)(req, proc, w.global);
  w.call = async (ch, ...a) => handlers["cdb-shortcuts:" + ch]({}, ...a);
  w.file = () => { try { return (JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customShortcuts || {}).holdKeys || {}; } catch (e) { return {}; } };
  w.hold = async () => (await w.call("hold-read")).holdKeys;
  w.rows = async () => Object.fromEntries((await w.hold()).rows.map((r) => [r.id, r]));
}
// A new helper is also sent its keys, before or after a restore: only the clipboard
// requests have an order.
const lastClip = (w) => w.kid.reqs.findLast((r) => /^clip-/.test(r.op)) || {};
const threw = async (f) => { try { await f(); return null; } catch (e) { return e; } };

process.on("unhandledRejection", (e) => ok(false, "no unhandled rejection", e));

async function main() {
  part("[1] session and backend", async () => {
    for (const env of [{ XDG_SESSION_TYPE: "x11", WAYLAND_DISPLAY: "wayland-0" }, { XDG_SESSION_TYPE: "", WAYLAND_DISPLAY: "" }]) {
      const w = await world({ env, start: false });
      const tag = "X11 (" + JSON.stringify(env) + "): ", options = { title: "Claude", width: 508 };
      ok(!w.qw.isWayland(), tag + "not Wayland");
      ok(w.qw.clipboard(w.electron) === w.electron.clipboard, tag + "clipboard() is Electron's object");
      const win = w.qw.hudWindow(w.electron, options);
      ok(win.options === options && !Object.hasOwn(win, "showInactive") && !Object.hasOwn(win, "getNativeWindowHandle") && !win.on_["page-title-updated"], tag + "hudWindow() is a plain window with upstream's options");
      ok(w.qw.native(w.native) === w.native, tag + "native() is the real module");
      eq(tag + "available() answers false without a helper", await w.qw.available(), false);
      ok(w.kids.length === 0 && w.qw.status().provided === false, tag + "no process started, not provided by us");
    }
    const w = await world({ start: false });
    ok(w.qw.isWayland() && Object.isFrozen(w.qw), "Wayland session, frozen interface");
    // Served: sway, Hyprland, KDE Plasma 6.6+ and GNOME 48+. Everything else is refused
    // before any process starts, bridges installed or not, and says why unasked.
    const all = { __cuWlrootsBridgeBin: BRIDGE, __cuGnomeBridgeBin: BRIDGE }, old = /^Quick write needs KDE Plasma 6\.6 or newer$/, nix = /^gnome-portal-bridge cannot run \(exec failed\)\. On NixOS, install Claude Desktop Extra from its own flake: that package makes the helper run there$/;
    for (const [label, env, globals, why, more] of [
      ["GNOME 47", { XDG_CURRENT_DESKTOP: "ubuntu:GNOME" }, all, /^Claude Desktop Extra's Quick write needs GNOME 48 or newer, this is 47\.2$/, { gnome: "47.2" }],
      ["GNOME without the bridge file", { XDG_CURRENT_DESKTOP: "GNOME" }, {}, /^gnome-portal-bridge not found$/],
      ["GNOME, bridge cannot run", { XDG_CURRENT_DESKTOP: "GNOME", GNOME_PORTAL_BRIDGE_BIN: BRIDGE }, { __cuBridgeFail: { "gnome-portal-bridge": { cause: "GLIBC_2.39 not found" } } }, /^gnome-portal-bridge cannot run \(GLIBC_2\.39 not found\)$/],
      ["GNOME on NixOS, a build that is not from the flake", { XDG_CURRENT_DESKTOP: "GNOME", GNOME_PORTAL_BRIDGE_BIN: BRIDGE }, { __cuBridgeFail: { "gnome-portal-bridge": { cause: "exec failed" } } }, nix, { nixos: true }],
      ["GNOME on NixOS without the bridge file", { XDG_CURRENT_DESKTOP: "GNOME" }, {}, /^gnome-portal-bridge not found$/, { nixos: true }],
      ["niri, the switch off", { XDG_CURRENT_DESKTOP: "niri", NIRI_SOCKET: "/x" }, all, /^Quick write on niri is not switched on in this build yet$/, { niri: false }],
      ["niri, bridge cannot run", { XDG_CURRENT_DESKTOP: "niri", NIRI_SOCKET: "/x" }, { __cuWlrootsBridgeBin: undefined, __cuBridgeFail: { "wlroots-bridge": { cause: "exit 1" } } }, /^wlroots-bridge cannot run \(exit 1\)$/],
      ["COSMIC", { XDG_CURRENT_DESKTOP: "COSMIC" }, all, /^Quick write has no support for this Wayland desktop \(cosmic\)$/],
      ["river", { XDG_CURRENT_DESKTOP: "river" }, all, /no support for this Wayland desktop \(river\)$/],
      ["a desktop without a name", {}, all, /^Quick write has no support for this Wayland desktop$/],
      ["KDE older than 6.6", { XDG_CURRENT_DESKTOP: "KDE", KWIN_PORTAL_BRIDGE_BIN: BRIDGE }, all, old],
      ["KDE older than 6.6 with a Computer Use background display", { XDG_CURRENT_DESKTOP: "KDE", KWIN_PORTAL_BRIDGE_BIN: BRIDGE }, { ...all, __cdbKwin66: false, __cdbCuDecision: { target: { kind: "x11" } } }, old],
      ["KDE older than 6.6 with CLAUDE_CU_MODE", { XDG_CURRENT_DESKTOP: "KDE", KWIN_PORTAL_BRIDGE_BIN: BRIDGE, CLAUDE_CU_MODE: "regular" }, { ...all, __cdbKwin66: false }, old],
      ["KDE without the bridge file", { XDG_CURRENT_DESKTOP: "KDE" }, all, /^kwin-portal-bridge not found$/],
      ["KDE, bridge cannot run", { XDG_CURRENT_DESKTOP: "KDE", KWIN_PORTAL_BRIDGE_BIN: BRIDGE }, { __cuBridgeFail: { "kwin-portal-bridge": { cause: "GLIBC_2.39 not found" } } }, /^kwin-portal-bridge cannot run \(GLIBC_2\.39 not found\)$/],
    ]) {
      const x = await world({ start: false, env: { SWAYSOCK: "", ...env }, globals, ...more });
      const said = x.qw.status();
      eq(label + ": refused", [x.qw.native(x.native), await x.qw.available(), (await x.qw.recheck()).usable, said.provided, x.kids.length], [null, false, false, false, 0]);
      ok(why.test(said.reason), "... and says why", said.reason);
      eq("... left to upstream", [x.qw.provides(), said.upstream, x.qw.clipboard(x.electron) === x.electron.clipboard], [false, /GNOME|KDE/.test(label), true]);
      // Only a helper that is missing or does not run is told apart from a desktop we do not serve.
      eq("... helperBroken", said.helperBroken, /bridge file|cannot run|not from the flake/.test(label));
    }
    // The release switch for sway, both ways (the default serves it: everything below).
    const off = await world({ start: false, sway: false });
    eq("SWAY = false: refused before any process, not in the list", [off.qw.native(off.native), await off.qw.available(), off.kids.length, off.qw.status().provided, off.qw.status().supported], [null, false, 0, false, ["KDE Plasma", "Hyprland", "Umbriel", "Wayfire", "niri", "GNOME"]]);
    eq("... with its reason", off.qw.status().reason, "Quick write is not available on sway yet: a fault in sway can end the session when its configuration is reloaded while a Quick write key is held");
    const hy = await world({ start: false, sway: false, env: { SWAYSOCK: "", HYPRLAND_INSTANCE_SIGNATURE: "x" } });
    ok(hy.qw.native(hy.native) !== null && (await hy.qw.available()) === true, "... Hyprland stays served");
    ok(source.split("var SWAY = true;").length === 2 && !/SWAY[A-Z_]*\b[^;\n]*process\.env|env\.\w*QW_?SWAY/.test(source), "... one constant, not reachable from the environment");
    const h = await world({ start: false, env: { SWAYSOCK: "", HYPRLAND_INSTANCE_SIGNATURE: "x", XDG_CURRENT_DESKTOP: "Hyprland" } });
    ok(h.qw.native(h.native) !== null && h.qw.status().backend === "wlroots-bridge", "Hyprland is served");
    const z = await world({ start: false, env: { CDB_QUICK_WRITE_WAYLAND: "0" } });
    eq("CDB_QUICK_WRITE_WAYLAND=0: off, says so, nothing started", [z.qw.native(z.native), await z.qw.available(), (await z.qw.recheck()).reason, z.qw.status().switchedOff, z.kids.length], [null, false, "switched off by CDB_QUICK_WRITE_WAYLAND", true, 0]);
    for (const v of ["1", "", "off"]) {
      const o = await world({ start: false, env: { CDB_QUICK_WRITE_WAYLAND: v } });
      ok(o.qw.native(o.native) !== null && o.qw.status().switchedOff === false, "... " + JSON.stringify(v) + " means on");
    }
    const zx = await world({ start: false, env: { XDG_SESSION_TYPE: "x11", CDB_QUICK_WRITE_WAYLAND: "0" } });
    ok(zx.qw.native(zx.native) === zx.native, "... and X11 does not care");
    const d = await world({ start: false, env: { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "KDE", KWIN_PORTAL_BRIDGE_BIN: BRIDGE }, globals: { __cdbKwin66: true, __cdbCuDecision: { target: { kind: "x11" } } } });
    ok(d.qw.native(d.native) !== null, "KDE with a Computer Use background display still finds its own bridge");
    const nx = await world({ start: false, nixos: true, env: { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "GNOME" }, gnome: "51.0", globals: { __cuWlrootsBridgeBin: "", __cuGnomeBridgeBin: BRIDGE } });
    ok((await nx.qw.native(nx.native)) !== null && nx.qw.status().backend === "gnome-portal-bridge", "GNOME on NixOS with a helper that runs: served");
    const q = await world({ start: false, globals: { __cdbDiag: undefined } });
    q.qw.native(q.native); q.global.__cdbDiag = (s) => q.log.push(s); await sleep(20); q.qw.native(q.native);
    ok(q.logged(/init: Wayland, wlroots-bridge/) >= 1, "log lines go to __cdbDiag");
  });

  part("[1a] Umbriel, Wayfire, niri: which compositor this is", async () => {
    const run = join(scratch, "run"); mkdirSync(run);
    const sock = (n) => { const p = join(run, n); writeFileSync(p, ""); return p; };
    const umbriel = sock("umbriel-wayland-1.sock"), wayfire = sock("wayfire-wayland-1-.socket"), niri = sock("niri.wayland-1.4711.sock");
    const none = { SWAYSOCK: "", WAYLAND_DISPLAY: "wayland-1" }, all = { __cuWlrootsBridgeBin: undefined };
    const at = (env, more = {}) => world({ start: false, env: { ...none, WLROOTS_BRIDGE_BIN: BRIDGE, ...env }, globals: all, ...more });
    const served = async (w) => [w.qw.status().backend, w.qw.status().desktop, w.qw.native(w.native) !== null, w.qw.status().route, w.qw.status().choice, await w.qw.available()];
    for (const [label, env, desktop] of [
      ["Umbriel by its socket", { UMBRIEL_SOCKET: umbriel, XDG_CURRENT_DESKTOP: "umbriel" }, "umbriel"],
      ["... started from a sway terminal", { UMBRIEL_SOCKET: umbriel, SWAYSOCK: "/x" }, "umbriel"],
      ["... WAYLAND_DISPLAY as a path", { UMBRIEL_SOCKET: umbriel, WAYLAND_DISPLAY: "/run/user/1/wayland-1" }, "umbriel"],
      ["sway started from an Umbriel terminal", { UMBRIEL_SOCKET: umbriel, WAYLAND_DISPLAY: "wayland-2", SWAYSOCK: "/x" }, "sway"],
      ["an Umbriel socket that is gone, on sway", { UMBRIEL_SOCKET: join(run, "umbriel-wayland-3.sock"), WAYLAND_DISPLAY: "wayland-3", SWAYSOCK: "/x" }, "sway"],
      ["Wayfire by its socket", { WAYFIRE_SOCKET: wayfire }, "wayfire"],
      ["... started from Hyprland", { WAYFIRE_SOCKET: wayfire, HYPRLAND_INSTANCE_SIGNATURE: "x" }, "wayfire"],
      ["Wayfire without its plugins: no socket, only the configuration file", { WAYFIRE_CONFIG_FILE: "/home/x/.config/wayfire.ini" }, "wayfire"],
      ["... only the desktop name", { XDG_CURRENT_DESKTOP: "Wayfire:wlroots" }, "wayfire"],
      ["Hyprland from a Wayfire terminal", { WAYFIRE_CONFIG_FILE: "/x", HYPRLAND_INSTANCE_SIGNATURE: "x" }, "hyprland"],
    ]) eq(label, await served(await at(env, { fake: { hello: { ev: "ready", proto: 1, desktop, caps: { keys: "modifier", stray: true, swallow: true, clipboard: true, hud: "managed", window: true, field: true, setup: [], notes: [] } } } })), ["wlroots-bridge", desktop, true, "extra", false, true]);
    const off = /^Quick write on niri is not switched on in this build yet$/;
    for (const [label, env] of [["niri", { NIRI_SOCKET: niri, XDG_CURRENT_DESKTOP: "niri" }], ["niri from a sway terminal", { NIRI_SOCKET: niri, SWAYSOCK: "/x" }]]) {
      const w = await at(env, { niri: false });
      eq(label + ", the switch off: refused, nothing started", [w.qw.native(w.native), await w.qw.available(), w.kids.length, off.test(w.qw.status().reason), w.qw.status().supported.includes("niri")], [null, false, 0, true, false]);
      const o = await at(env);
      eq("... the switch on: served", [o.qw.native(o.native) !== null, o.qw.status().backend, o.qw.status().supported.includes("niri"), await o.qw.available()], [true, "wlroots-bridge", true, true]);
    }
    ok(source.split("var NIRI = true;").length === 2 && !/env\.\w*NIRI(?!_SOCKET)/.test(source), "niri is switched by one constant, not reachable from the environment");
    const net2 = await at({ SWAYSOCK: "/x" }, { fake: { hello: { ev: "ready", proto: 1, desktop: "niri", caps: { keys: "modifier" } } }, niri: false });
    net2.begin(net2.qw.native(net2.native));
    ok(await until(() => off.test(net2.qw.status().reason)) && !net2.ops().includes("activate"), "a helper that finds niri itself is ended before activate, same reason", net2.ops());
    // Wayfire's plugins: the helper is gone, its step stays; Check again starts a new one.
    const step = { id: "wayfire-plugins", text: "Turn on the Wayfire plugins.", command: "sed -i x ~/.config/wayfire.ini", run: false, for: ["keys", "window", "hud"] };
    const w = await at({ XDG_CURRENT_DESKTOP: "Wayfire" }, { fake: { hello: { ev: "unavailable", reason: "Wayfire's plugins for other programs are not turned on (ipc)", setup: [step] } } });
    w.begin(w.qw.native(w.native));
    ok(await until(() => w.qw.status().usable === false), "Wayfire without its plugins: unavailable");
    eq("... offered for the step, with the desktop's name", [await w.qw.available(), w.qw.status().caps.setup, w.qw.status().desktop, w.qw.status().holdKeys.classes], [true, [step], "wayfire", null]);
    const n = w.kids.length;
    w.env.QW_FAKE = "{}"; await w.qw.recheck();
    ok(w.kids.length === n + 1 && await until(() => w.qw.status().running), "... Check again starts a new helper, which works now");
  });

  part("[1b] who provides it", async () => {
    const KDE = { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "KDE" }, GN = { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "ubuntu:GNOME" }, OFF = { CDB_QUICK_WRITE_WAYLAND: "0" };
    const plasma = { env: KDE, globals: { __cuWlrootsBridgeBin: "", __cuKwinBridgeBin: BRIDGE } }, plasma5 = { env: { ...KDE, KWIN_PORTAL_BRIDGE_BIN: BRIDGE }, globals: { __cuWlrootsBridgeBin: "" } };
    const shell = (gnome, more = {}) => ({ env: GN, gnome, globals: { __cuWlrootsBridgeBin: "", __cuGnomeBridgeBin: BRIDGE }, ...more });
    const file = (route) => ({ route, locked: true });
    // [label, world, route, choice, canExtra, canAnthropic, lock]
    for (const [label, o, ...want] of [
      ["KDE Plasma 6.6+, nothing stored", { ...plasma, route: "" }, "extra", true, true, true, ""],
      ["... no reader for the setting", plasma, "extra", true, true, true, ""],
      ["... a reader that throws", { ...plasma, route: () => { throw new Error("x"); } }, "extra", true, true, true, ""],
      ["... Anthropic's chosen", { ...plasma, route: "anthropic" }, "anthropic", true, true, true, ""],
      ["... ours chosen", { ...plasma, route: "extra" }, "extra", true, true, true, ""],
      ["... Anthropic's in the .jsonc", { ...plasma, route: file("anthropic") }, "anthropic", true, true, true, "file"],
      ["... ours in the .jsonc", { ...plasma, route: file("extra") }, "extra", true, true, true, "file"],
      ["... CDB_QUICK_WRITE_WAYLAND=0 over ours in the .jsonc", { ...plasma, env: { ...KDE, ...OFF }, route: file("extra") }, "anthropic", true, true, true, "environment"],
      ["KDE Plasma below 6.6", plasma5, "anthropic", false, false, true, ""],
      ["... ours stored: ignored", { ...plasma5, route: "extra" }, "anthropic", false, false, true, ""],
      ["KDE Plasma, our helper cannot run", { ...plasma5, globals: { ...plasma5.globals, __cuBridgeFail: { "kwin-portal-bridge": { cause: "x" } } }, route: "extra" }, "anthropic", false, false, true, ""],
      ["sway", { route: "anthropic" }, "extra", false, true, false, ""],
      ["sway, CDB_QUICK_WRITE_WAYLAND=0", { env: OFF }, "none", false, true, false, "environment"],
      ["sway that calls itself GNOME", { env: { XDG_CURRENT_DESKTOP: "GNOME" }, gnome: null, route: "anthropic" }, "extra", false, true, false, ""],
      ["GNOME 48 without a helper of ours", { ...shell("48.4"), globals: { __cuWlrootsBridgeBin: "" }, route: "extra" }, "anthropic", false, false, true, ""],
      ["GNOME 51 without a helper of ours", { ...shell("51.0"), globals: { __cuWlrootsBridgeBin: "" } }, "none", false, false, false, ""],
      ...["46.1", "47.0"].map((v) => ["GNOME " + v + " with a helper, ours stored: ignored", shell(v, { route: "extra" }), "anthropic", false, false, true, ""]),
      ...["48.4", "49.2", "50.0"].map((v) => ["GNOME " + v + " with a helper", shell(v), "anthropic", true, true, true, ""]),
      ["GNOME 48 with a helper, ours chosen", shell("48.4", { route: "extra" }), "extra", true, true, true, ""],
      ["GNOME 48 with a helper, ours in the .jsonc", shell("48.4", { route: file("extra") }), "extra", true, true, true, "file"],
      ["GNOME 45 with a helper", shell("45.9", { route: "extra" }), "none", false, false, false, ""],
      ["GNOME 5.0 with a helper", shell("5.0"), "none", false, false, false, ""],
      ...["51.0", "52.alpha", "100.1"].map((v) => ["GNOME " + JSON.stringify(v) + " with a helper, Anthropic's stored: ignored", shell(v, { route: "anthropic" }), "extra", false, true, false, ""]),
      // No version, whatever was tried: the stored choice, else ours, never nobody.
      ...[["claude-native throws", () => { throw new Error("x"); }], ["no version", null], ["no text", ""]].flatMap(([l, v]) => [["", "extra"], ["anthropic", "anthropic"], ["extra", "extra"]].map(([route, who]) =>
        ["GNOME, " + l + " to the end, " + (route || "nothing") + " stored", shell(v, { route, times: { SHELL: 20, BACKOFF: 2 }, settle: true }), who, true, true, true, ""])),
      ["GNOME, no version, no helper of ours", { ...shell(null, { times: { SHELL: 20, BACKOFF: 2 }, settle: true }), globals: { __cuWlrootsBridgeBin: "" } }, "anthropic", false, false, true, ""],
      ["GNOME, only the installed program knows: 48", shell(null, { program: "48.2", times: { BACKOFF: 2 }, settle: true }), "anthropic", true, true, true, ""],
      ["GNOME, only the installed program knows: 51", shell(() => { throw new Error("x"); }, { program: "51.1", times: { BACKOFF: 2 }, settle: true }), "extra", false, true, false, ""],
      ["GNOME, only our helper knows: 48", shell(null, { doctor: '{"gnome_shell_version":"48.7"}', times: { BACKOFF: 2 }, settle: true }), "anthropic", true, true, true, ""],
      ["GNOME, only our helper knows: 51", shell(() => { throw new Error("x"); }, { doctor: '{"gnome_shell_version":"51.2"}', times: { BACKOFF: 2 }, settle: true }), "extra", false, true, false, ""],
      ["COSMIC", { env: { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "COSMIC" }, route: "extra" }, "none", false, false, false, ""],
      ["X11 on KDE", { ...plasma, env: { ...KDE, XDG_SESSION_TYPE: "x11" }, route: "extra" }, "anthropic", false, false, true, ""],
    ]) {
      const w = await world({ start: false, ...o }); if (o.settle) await until(() => w.qw.status().gnomeVersion || w.logged(/did not say its version/));
      const ours = want[0] === "extra", x11 = /X11/.test(label);
      const facts = () => { const t = w.qw.status(); return [t.route, t.choice, t.canExtra, t.canAnthropic, t.routeLock]; };
      eq(label + ": " + want[0] + (want[1] ? ", a choice" : ", no choice"), facts(), want);
      const before = [w.qw.provides(), w.qw.status().provided, w.qw.status().upstream];
      eq("... provided by us, left to Anthropic", before, [ours, ours, want[0] === "anthropic" && !x11]);
      const n = await w.qw.native(w.native);
      eq("... native() does the same, and nothing moves after it", [x11 ? n === w.native : n !== null, w.qw.provides(), w.qw.status().provided, w.qw.status().upstream, facts()], [x11 || ours, ...before, want]);
      if (!ours) eq("... available() starts nothing", [await w.qw.available(), (await w.qw.recheck()).provided, (await w.qw.runSetup("a")).done, w.kids.length], [false, false, false, 0]);
      ok(want[1] || w.prefs.length === 0, "... the stored choice is read only where there is one", w.prefs);
    }
    {
      const w = await world({ start: false, ...plasma, route: "anthropic" });
      w.native.sableOtterAvailable = async () => true;
      const win = w.qw.hudWindow(w.electron, { title: "Claude" });
      eq("Anthropic's chosen: upstream's native object, clipboard, window and key names", [w.qw.native(w.native), w.qw.clipboard(w.electron) === w.electron.clipboard, win.options.title, Object.hasOwn(win, "getNativeWindowHandle"), w.qw.keyHint("talk", "K")], [null, true, "Claude", false, "K"]);
      const t = w.qw.status();
      eq("... status(): no helper, and why", [t.backend, t.usable, t.running, t.reason, t.defaultRoute, t.desktopKey, t.extraWhy], ["", false, false, "Anthropic's version of Quick write is chosen for this desktop", "extra", "kde", ""]);
      ok(w.logged(/init: Wayland, left to upstream: Anthropic's version of Quick write is chosen/) === 1, "... and the log line");
    }
    {
      // The file changes while the app runs: this run stays as it is.
      let now = "extra";
      const w = await world({ start: false, ...plasma, route: () => ({ route: now, locked: false }) });
      ok(w.qw.provides(), "ours chosen"); now = "anthropic";
      eq("changed before native(): still what was read first", [w.qw.provides(), w.qw.status().route, w.qw.native(w.native) !== null, await w.qw.available(), w.qw.status().route], [true, "extra", true, true, "extra"]);
      eq("... read once, for this desktop", w.prefs, ["kde"]);
      const g = await world({ start: false, ...shell("48.4", { route: (key) => ({ route: key === "gnome" ? "extra" : "anthropic", locked: false }) }) });
      eq("the choice is asked for per desktop", [g.qw.status().route, g.prefs], ["extra", ["gnome"]]);
    }
    {
      // GNOME's answer is late: native() waits for it, so it still counts.
      let say; const later = () => new Promise((r) => { say = r; });
      for (const [v, stored, ours] of [["51.0", "", true], ["48.4", "", false], ["48.4", "extra", true], ["51.0", "anthropic", true]]) {
        const w = await world({ start: false, ...shell(later, { route: stored }) });
        const p = w.qw.native(w.native); let done = false; p.then(() => { done = true; });
        await sleep(20);
        eq("GNOME's version is late: native() waits, nothing is latched", [done, w.kids.length, w.qw.status().gnomeVersion], [false, 0, ""]);
        say(v);
        eq("... " + v + ", " + (stored || "nothing") + " stored: " + (ours ? "ours" : "Anthropic's"), [(await p) !== null, w.qw.provides(), w.qw.status().route, w.shell], [ours, ours, ours ? "extra" : "anthropic", 1]);
      }
      // It fails at first (a Shell that is still starting), then it answers.
      let n = 0; const slow = (v) => () => { if (++n < 3) throw new Error("NameHasNoOwner"); return v; };
      for (const [v, ours] of [["48.4", false], ["51.0", true]]) {
        n = 0;
        const w = await world({ start: false, ...shell(slow(v), { times: { BACKOFF: 5 } }) });
        eq("GNOME's version fails twice, then " + v, [(await w.qw.native(w.native)) !== null, w.qw.status().route, w.qw.status().choice, w.shell], [ours, ours ? "extra" : "anthropic", !ours, 3]);
      }
      // One question that never comes back does not hold it up.
      n = 0;
      const h = await world({ start: false, ...shell(() => (++n < 2 ? new Promise(() => {}) : "51.0"), { times: { SHELLASK: 20, BACKOFF: 5 } }) });
      eq("... a question without an answer is asked again", [(await h.qw.native(h.native)) !== null, h.shell], [true, 2]);
      for (const env of [{}, { XDG_SESSION_TYPE: "x11", XDG_CURRENT_DESKTOP: "GNOME" }, KDE]) eq("GNOME's version is not asked for with " + JSON.stringify(env), (await world({ start: false, env })).shell, 0);
    }
    const f = await world({ start: false, env: { SWAYSOCK: "", XDG_CURRENT_DESKTOP: undefined, KDE_FULL_SESSION: "true" }, globals: plasma.globals });
    eq("the desktop as upstream names it: KDE_FULL_SESSION without XDG_CURRENT_DESKTOP", [f.qw.status().desktopKey, f.qw.status().choice], ["kde", true]);
    const m = await world({ start: false, ...plasma });
    eq("claude-native without a microphone: left to upstream", [m.qw.native({}), m.qw.provides(), m.qw.status().route, m.qw.status().upstream], [null, false, "anthropic", true]);
    eq("... no choice then: a restart would not help, and why", [m.qw.status().choice, m.qw.status().canExtra, m.qw.status().extraWhy], [false, false, "claude-native has no microphone functions"]);
  });

  part("[2] start", async () => {
    const w = await world({ env: { CHROME_DESKTOP: "com.anthropic.Claude-work.desktop" } });
    eq("arguments", w.kid.argv, ["quick-write", "--own-pid", String(process.pid), "--hud-title", "Claude Quick write", "--app-id", "com.anthropic.Claude-work", "--ax-lease"]);
    await w.sync();
    eq("activate, HUD rules, then hold keys", w.reqs.slice(0, 3).map(({ id, ...r }) => r), [{ op: "activate" }, { op: "hud", action: "prepare" }, { op: "set-keys", talk: "right-control+right-shift", card: "right-option", dictate: "right-control" }]);
    eq("available() while running", await w.qw.available(), true);
    ok(w.kids.length === 1, "... by the same helper");
    eq("status(): provided by us, usable", [w.qw.status().provided, w.qw.status().usable], [true, true]);
    eq("status() says so", [w.qw.status().axLease, w.qw.status().running, w.qw.status().refused], [true, true, {}]);
    const kde = { XDG_CURRENT_DESKTOP: "KDE", SWAYSOCK: "" };
    const k = await world({ env: { ...kde, X11_BRIDGE_BIN: BRIDGE }, globals: { __cuWlrootsBridgeBin: undefined, __cuKwinBridgeBin: BRIDGE } });
    eq("KDE also gets x11-bridge", k.kid.argv.slice(-3), ["--ax-lease", "--x11-bridge", BRIDGE]);
    const k2 = await world({ env: kde, globals: { __cuWlrootsBridgeBin: undefined, __cuKwinBridgeBin: BRIDGE } });
    ok(!k2.kid.argv.includes("--x11-bridge") && k2.logged(/x11-bridge not found/) === 1, "... or a log line when there is none");
    w.a.sableOtterStop();
    ok(await until(() => w.kid.closed), "sableOtterStop ends the helper");
    await w.sync();
    eq("... keys released, deactivated, idle end", w.reqs.slice(-4).map((r) => [r.op, r.dictate]), [["swallow-off", undefined], ["set-keys", "off"], ["deactivate", undefined], ["quit", undefined]]);
    w.begin(w.a);
    ok(await until(() => w.kids.length === 2 && w.kid.reqs.some((r) => r.op === "set-keys")), "turned on again: a new helper");
    eq("... activated again", w.kid.reqs[0].op, "activate");
    w.app["will-quit"]();
    ok(await until(() => w.kid.closed) && w.kids.length === 2, "app quit ends the helper, no restart");
    const why = "Right Ctrl is already used by your sway configuration (~/.config/sway/config)";
    const part = await world({ fake: { result: { "set-keys": { bound: ["card"], refused: { dictate: why } } } } });
    await until(() => part.logged(/refused dictate/));
    eq("a refused key: the reason is in status() and in the log", [part.qw.status().refused, part.logged(/refused dictate: Right Ctrl is already used .*\(~\/\.config\/sway\/config\)/)], [{ dictate: why }, 1]);
    // Turned on while the helper that only looked is still there, off, on again.
    const t = await world({ start: false, times: { LINGER: 15000 } });
    await t.qw.available(); t.begin(t.qw.native(t.native)); await t.ready();
    eq("turned on: the same helper, activated first", [t.kids.length, t.ops(), t.qw.status().active], [1, ["activate", "hud", "set-keys"], true]);
    t.a.sableOtterStop();
    ok(await until(() => t.ops().at(-1) === "deactivate"), "turned off: deactivated");
    await sleep(80); await t.sync();
    eq("... it stays for a while, passive", [t.kid.closed, t.ops().at(-1), t.qw.status().active], [false, "deactivate", false]);
    eq("... and nothing is asked of it", [(await t.a.sableOtterProbe()).verdict, !!(await threw(() => t.qw.clipboard(t.electron).has(MARK))), (await t.sync(), t.ops().at(-1))], ["unreadable", true, "deactivate"]);
    const n0 = t.ops().length; t.begin(t.a); t.a.sableOtterStop(); t.begin(t.a);
    ok(await until(() => t.qw.status().running && t.qw.status().bound.length === 3), "off and on in one go settles on");
    await t.sync();
    ok(t.kids.length === 1 && t.ops()[n0] === "activate" && t.ops().at(-1) === "set-keys", "... with one helper", t.ops().slice(n0));
    // Turned off right after a paste: the clipboard restore still gets through.
    const l = await world(), lc = l.qw.clipboard(l.electron), saved = await lc.read();
    l.a.sableOtterCopy("dictated"); await lc.readText(); l.a.sableOtterStop();
    eq("turned off after a paste: keys go at once, the restore works", [await threw(() => lc.write(saved)), (await l.sync(), l.ops().includes("deactivate"))], [null, false]);
    ok(await until(() => l.ops().at(-1) === "deactivate"), "... then it is deactivated");
    // What was saved of the user's clipboard does not outlive that.
    const m = await world({ times: { LINGER: 15000 } }), mc = m.qw.clipboard(m.electron), uris = [{ mime: "text/plain", text: "/tmp/a" }, { mime: "text/uri-list", text: "file:///tmp/a" }];
    await m.kid.send({ clip: uris }); const held = await mc.read();
    m.a.sableOtterStop(); await until(() => m.ops().at(-1) === "deactivate"); await m.sync(); m.begin(m.a); await until(() => m.qw.status().running);
    await mc.write(held); await m.sync();
    eq("deactivated: the saved clipboard is gone, only what upstream holds is left", m.reqs.filter((x) => x.op === "clip-write").at(-1).items, uris.slice(0, 1));
    const slowOn = await world({ start: false, fake: { gate: ["activate"] } });
    slowOn.begin(slowOn.qw.native(slowOn.native)); const early1 = slowOn.a.sableOtterProbe();
    await until(() => slowOn.ops().includes("activate")); await sleep(80); await slowOn.sync();
    eq("while activate is pending nothing else is sent", slowOn.ops(), ["activate"]);
    slowOn.kid.send({ release: "activate" });
    eq("... a request waits for it", [(await early1).verdict, slowOn.ops().slice(0, 2)], ["ready", ["activate", "hud"]]);
    const noOn = await world({ start: false, fake: { error: { activate: "refused" } } });
    noOn.begin(noOn.qw.native(noOn.native));
    ok(await until(() => noOn.logged(/failed 4 times/) === 1) && !noOn.ops().includes("set-keys"), "activate refused: off after four tries, no key armed");
    const steps = (at, own) => ({ keys: "modifier", clipboard: true, hud: "managed", window: true, notes: ["Set in " + at], setup: [{ id: "a", for: ["paste"], text: "See " + at, command: "busctl call org.kde.KWin /KWin x && cat /etc/a/b", run: true }, { id: "b", text: "Do.", command: own, run: false }] });
    const home = await world({ env: { HOME: "/home/me/" }, fake: { hello: { ev: "ready", proto: 1, desktop: "sway", caps: steps("/home/me/.config/x and /home/men/y.", "cat /home/me/x") }, result: { "set-keys": { bound: [], refused: { talk: "In /home/me/.config/sway/config and /etc/xdg/sway/config." } } }, probe: { exe: "/home/me/bin/editor" } } });
    await until(() => home.logged(/refused talk/));
    eq("paths in the caps: home as ~, others by name; a command keeps what a shell needs", home.qw.status().caps, steps("~/.config/x and y.", "cat ~/x"));
    home.kid.send({ emit: { ev: "error", msg: "cannot open file:///home/me/x y" } }); await until(() => home.qw.status().error);
    await home.kid.send({ emit: { ev: "caps", caps: steps("", "cat '/home/me/x'") } });
    eq("... one that names home where no shell reads ~ is left out", home.qw.status().caps.setup[1], { id: "b", text: "Do.", run: false });
    await home.a.sableOtterProbe();
    eq("paths in status(): the same", [home.qw.status().refused.talk, home.qw.status().error], ["In ~/.config/sway/config and config.", "cannot open ~/x y"]);
    const nobin = await world({ start: false, env: { HOME: "/home/me" }, globals: { __cuWlrootsBridgeBin: "/home/me/none/wlroots-bridge" } });
    await nobin.qw.available();
    eq("a helper that cannot start: the code, not the path", nobin.qw.status().reason, "wlroots-bridge ended (could not run: ENOENT)");
    const unhome = await world({ start: false, env: { HOME: "/home/me" }, fake: { hello: { ev: "unavailable", reason: "No /home/me/.config/hypr.", setup: [] } } });
    await unhome.qw.available();
    eq("... the helper's own reason too", unhome.qw.status().reason, "No ~/.config/hypr.");
    ok(![home, nobin, unhome].some((x) => x.log.some((l) => /\/home\/me|\/etc\//.test(l))) && home.logged(/exe=editor /) === 1, "... and none of it in the log", home.log);
    const slow = await world({ fake: { gate: ["hud"] }, start: false });
    slow.begin(slow.qw.native(slow.native));
    await until(() => slow.ops().includes("hud")); await sleep(80);
    await slow.sync();
    ok(!slow.ops().includes("set-keys"), "no hold key is armed while the HUD rules are pending");
    slow.kid.send({ release: "hud" });
    ok(await slow.ready(), "... and is once they are in place");
    const a = await world({ start: false });
    eq("available() while Quick write is off", [await a.qw.available(), a.qw.status().active], [true, false]);
    ok(await until(() => a.kid.closed), "... its helper ends again");
    eq("... it was only looked at: never activated", a.ops(), ["quit"]);
    eq("... the answer is remembered", [await a.qw.available(), a.kids.length], [true, 1]);
  });

  part("[3] dictation, the measured call order", async () => {
    const w = await world(), a = w.a, c = w.qw.clipboard(w.electron), from = w.since();
    w.kid.send({ emit: { ev: "hold", key: "dictate", down: true } });
    ok(await until(() => w.events.length === 1), "hold reaches upstream");
    eq("... as upstream's event", w.events[0], { kind: "hold", key: "dictate", down: true });
    const p1 = await a.sableOtterProbe();
    ok(p1.verdict === "ready" && p1.takesText === true && p1.bundleId === "mousepad:org.xfce.mousepad" && p1.pid === 4242 && p1.elementId === ":1.50/org/a11y/7", "probe of the editor", p1);
    eq("... rects kept", [p1.window, p1.caret], [{ x: 480, y: 272, width: 640, height: 480 }, { x: 480, y: 302, width: 1, height: 20 }]);
    eq("... and nothing upstream does not know", Object.keys(p1).sort(), ["appName", "bundleId", "caret", "elementId", "exe", "hwnd", "needsLeadingSpace", "pid", "takesText", "verdict", "window"]);
    ok(Number.isSafeInteger(p1.hwnd) && p1.hwnd > 0 && p1.hwnd === a.getActiveWindowHandle(), "probe hwnd equals the active window handle", p1.hwnd);
    a.sableOtterSwallowOff(); a.sableOtterSwallow(["escape"]);
    const { watchVoiceoverSubscribePcm, watchVoiceoverStart, watchVoiceoverStop } = a; // upstream calls them detached
    let heard = 0; watchVoiceoverSubscribePcm((b) => { heard += b.length; });
    eq("microphone start is claude-native's", await watchVoiceoverStart(null), true);
    w.pcm(Buffer.alloc(1920)); ok(heard === 1920, "... and its audio reaches upstream");
    const hud = w.qw.hudWindow(w.electron, { title: "Claude" });
    const handle = Number(hud.getNativeWindowHandle().readBigInt64LE(0));
    a.sableOtterAttachHud(handle, p1.hwnd); hud.showInactive();
    w.kid.send({ emit: { ev: "hold", key: "dictate", down: false } });
    ok(await until(() => w.events.length === 2) && w.events[1].down === false, "key up reaches upstream");
    watchVoiceoverStop();
    a.sableOtterSwallowOff();
    eq("password-manager hint on the user's clipboard: no", await c.has(HINT), false);
    const saved = await c.read();
    eq("saved clipboard", [saved.length, saved[0].types.slice(0, -1), await (await saved[0].getType("text/plain")).text()], [1, ["text/plain"], "before"]);
    a.sableOtterCopy("The quick brown fox.");
    eq("readText right after the un-awaited copy", await c.readText(), "The quick brown fox.");
    a.focusWindow(p1.hwnd);
    const p2 = await a.sableOtterProbe();
    eq("same window, same field", [p2.hwnd, p2.elementId], [p1.hwnd, p1.elementId]);
    const paste = a.sableOtterPaste; // detached too
    eq("paste", await paste(p1.hwnd), true);
    ok(await until(() => w.field === "The quick brown fox."), "the text arrived", w.field);
    const p3 = await a.sableOtterProbe();
    ok(p3.caret.x > p2.caret.x, "the caret moved");
    a.sableOtterAnnounce("Inserted");
    eq("our marker is on the clipboard", await c.has(MARK), true);
    await c.write([new w.electron.ClipboardItem({ "text/plain": await saved[0].getType("text/plain") })]);
    eq("clipboard restored, marker gone", [await c.readText(), await c.has(MARK)], ["before", false]);
    await w.sync();
    eq("the helper saw exactly this", from().map((r) => r.op + (r.action ? ":" + r.action : "")), ["probe", "swallow-off", "swallow", "hud:show", "swallow-off", "clip-has", "clip-read", "clip-write", "clip-read-text", "focus", "probe", "paste", "probe", "clip-has", "clip-write", "clip-read-text", "clip-has"]);
    await w.sync();
    const sent = from();
    eq("inner window ids on the wire", [sent.find((r) => r.op === "hud").owner, sent.find((r) => r.op === "focus").hwnd, sent.find((r) => r.op === "paste").hwnd], [EDITOR, EDITOR, EDITOR]);
    eq("copy carries both markers", sent.find((r) => r.op === "clip-write").markers, ["ClaudePastedText", "x-kde-passwordManagerHint"]);
    eq("restore carries none", sent.filter((r) => r.op === "clip-write")[1].markers, []);
    eq("claude-native got only audio and speech", w.real.map((r) => r[0]), ["watchVoiceoverSubscribePcm", "watchVoiceoverStart", "watchVoiceoverStop", "sableOtterAnnounce"]);
    eq("announce text passed on", w.real.at(-1), ["sableOtterAnnounce", "Inserted"]);
    eq("the screen reader check is claude-native's", a.sableOtterScreenReaderRunning(), false);
    {
      const n = w.real.length, { sableOtterMuteOthers, sableOtterIsMuting } = a; // upstream calls them on the object, the quit hook later
      eq("claude-native without the mute functions: nothing muted, upstream's unmute ends at once", [sableOtterMuteOthers(true), sableOtterIsMuting(), w.real.length], [undefined, false, n]);
      const m = await world({ start: false });
      let on = false;
      Object.assign(m.native, { sableOtterMuteOthers: (x) => { m.real.push(["sableOtterMuteOthers", x]); on = x === true; }, sableOtterIsMuting: () => { m.real.push(["sableOtterIsMuting"]); return on; } });
      const b = await m.qw.native(m.native), seen = [];
      b.sableOtterMuteOthers(true); seen.push(b.sableOtterIsMuting()); b.sableOtterMuteOthers(false); seen.push(b.sableOtterIsMuting());
      eq("... with them: muting the other apps is claude-native's, as on upstream's own Wayland route", [seen, m.real], [[true, false], [["sableOtterMuteOthers", true], ["sableOtterIsMuting"], ["sableOtterMuteOthers", false], ["sableOtterIsMuting"]]]);
    }
    w.native.sableOtterTeleport = () => { w.real.push(["sableOtterTeleport"]); return true; };
    for (let i = 0; i < 2; i++) ok(/not available on Wayland/.test((await threw(() => a.sableOtterTeleport(1)))?.message), "an unknown claude-native method throws");
    ok(!!(await threw(() => a.somethingElse())) && !w.real.some((r) => /Teleport|somethingElse/.test(r[0])), "... and never reaches claude-native");
    eq("... one log line per name", [w.logged(/sableOtterTeleport is not known/), w.logged(/somethingElse is not known/)], [1, 1]);
    eq("... what claude-native does not have either stays absent", [a.nothing, a.then], [undefined, undefined]);
    ok(w.electron.clipboard.log.length === 0, "Electron's clipboard never touched");
    ok(!w.log.join("\n").match(/quick brown|"before"/), "no dictated or clipboard text in the log");
    ok(w.logged(/clipboard copy: 20 characters/) === 1, "... lengths only");
    eq("last result", [await a.sableOtterLastResultBeforeCaret("fox.", false), await a.sableOtterLastResultBeforeCaret("cat", false)], [true, false]);
    eq("window text", await a.sableOtterReadWindow(p1.hwnd, p1.pid, null, null), { title: "Notes", text: "window text" });
    const trimmed = await a.sableOtterTrimSelection("a ");
    await w.sync();
    eq("trim-selection", [trimmed, w.reqs.at(-1).text], [undefined, "a "]);
  });

  part("[4] other targets", async () => {
    const w = await world(), a = w.a, c = w.qw.clipboard(w.electron), editor = a.getActiveWindowHandle();
    await w.kid.send({ active: TERMINAL });
    const t = await a.sableOtterProbe();
    eq("terminal", [t.verdict, t.exe, t.takesText, t.window], ["terminal", "foot", false, null]);
    await c.writeText("ls -la");
    await w.sync();
    eq("... ends in a plain copy, no paste", [w.reqs.at(-1).op, w.reqs.at(-1).markers, w.ops().includes("paste")], ["clip-write", [], false]);
    await w.kid.send({ active: CLAUDE });
    const o = await a.sableOtterProbe();
    eq("Claude's own window", [o.verdict, o.pid, o.hwnd === a.getActiveWindowHandle(), o.hwnd !== editor], ["own_process", process.pid, true, true]);
    await w.kid.send({ set: { probe: { verdict: "ready", elementId: "x", takesText: true } } });
    eq("... also when the helper mislabels it", (await a.sableOtterProbe()).verdict, "own_process");
    await w.kid.send({ active: EDITOR });
    for (const [label, probe] of [["no element id", { elementId: "" }], ["window 0", { hwnd: 0 }], ["no pid", { pid: null }], ["unknown verdict", { verdict: "fine" }], ["no app name", { exe: "", bundleId: "" }], ["only a colon for a name", { exe: " ", bundleId: " :" }]]) {
      await w.kid.send({ set: { probe } });
      eq("ready with " + label + " is unreadable", (await a.sableOtterProbe()).verdict, "unreadable");
    }
    await w.kid.send({ set: { probe: { exe: null, bundleId: null, appName: null, selection: null, caret: null } } });
    const n = await a.sableOtterProbe();
    await w.kid.send({ set: { probe: { exe: "", bundleId: ":foot" } } });
    eq("half a name is enough for upstream's lists", (await a.sableOtterProbe()).verdict, "ready");
    // Electron knows Claude's own windows also where the helper does not.
    await w.kid.send({ set: { probe: {} } });
    w.front = { id: 5, isDestroyed: () => false, focus() { w.refocused = true; } };
    const mine = await a.sableOtterProbe();
    eq("one of Claude's windows has the focus, the helper says editor: own process", [mine.verdict, mine.pid, mine.takesText, "caret" in mine, mine.hwnd === a.getActiveWindowHandle(), mine.hwnd !== editor, mine.hwnd > 0xffffffff], ["own_process", process.pid, false, false, true, true, true]);
    a.focusWindow(mine.hwnd);
    ok(w.refocused === true, "... and Electron can bring it back");
    await w.kid.send({ set: { silent: [] } });
    w.front = w.qw.hudWindow(w.electron, {});
    eq("... the HUD does not count", (await a.sableOtterProbe()).verdict, "ready");
    w.front = null;
    w.kid.send({ set: { probe: {} } });
    a.sableOtterAttachHud(1, editor); w.qw.hudWindow(w.electron, {}).showInactive(); w.kid.send({ active: HUD });
    await w.sync();
    const h = await a.sableOtterProbe();
    eq("with the HUD in front: its owner's window, no field", [h.verdict, h.hwnd, h.exe, h.elementId, h.takesText], ["unreadable", editor, "mousepad", "", false]);
    eq("nulls become what upstream can read", [n.exe, n.bundleId, n.appName, "selection" in n, "caret" in n], ["", "", "", false, false]);
    await w.kid.send({ set: { probe: {} }, active: 0 });
    eq("no window", [(await a.sableOtterProbe()).verdict, a.getActiveWindowHandle()], ["no_window", 0]);
    await w.kid.send({ active: TERMINAL });
    eq("paste into a window that is not in front", await a.sableOtterPaste(editor), false);
  });

  part("[5] events", async () => {
    const w = await world(), send = (o) => w.kid.send({ emit: o });
    send({ ev: "stray" });
    send({ ev: "hold", key: "talk", down: true }); send({ ev: "stray" }); send({ ev: "hold", key: "talk", down: false }); send({ ev: "stray" });
    for (const down of [true, false]) send({ ev: "swallowed", vk: "return", down });
    send({ ev: "swallowed", vk: "f5", down: true }); send({ ev: "hold", key: "nope", down: true }); send({ ev: "brand-new" }); send({ ev: "hold", key: "card", down: false });
    send({ ev: "error", msg: "cannot read /home/me/.config/sway/config" }); send({ ev: "error", msg: "portal said no" });
    await until(() => w.logged(/portal said no/));
    eq("stray inside a hold, keys as two edges, the rest ignored", w.events, [{ kind: "hold", key: "talk", down: true }, { kind: "stray" }, { kind: "hold", key: "talk", down: false }, { kind: "swallowed", vk: "return", down: true }, { kind: "swallowed", vk: "return", down: false }]);
    // A bind that may remain: not fatal, once more with the next swallow.
    await w.kid.send({ set: { error: { "swallow-off": "a key may still be taken" } } });
    const off = w.since();
    w.a.sableOtterSwallowOff();
    ok(await until(() => w.logged(/swallow-off failed/) === 1), "swallow-off refused: logged");
    await w.kid.send({ set: { error: {} } });
    w.a.sableOtterSwallow(["escape"]); w.a.sableOtterSwallow(["escape"]);
    await until(() => off().length >= 4);
    eq("... asked again before the next swallow, once", off().map((r) => r.op), ["swallow-off", "swallow-off", "swallow", "swallow"]);
    ok(w.logged(/unknown event.*brand-new/) === 1 && !w.kid.closed, "an unknown event is logged and survived");
    ok(w.logged(/reports: cannot read config$/) === 1 && !w.logged(/\/home\/me/), "a sentence that names a file is logged without its path");
    eq("... status() has the latest one", w.qw.status().error, "portal said no");
    w.events.length = 0;
    // sway: the release is reported with the stray, the key is still down.
    send({ ev: "hold", key: "dictate", down: true }); send({ ev: "stray" }); send({ ev: "hold", key: "dictate", down: false });
    await until(() => w.events.length === 3); await sleep(30);
    send({ ev: "hold", key: "dictate", down: true }); send({ ev: "hold", key: "dictate", down: false });
    await until(() => w.events.length === 5);
    eq("key up right behind the stray: that hold is over, the next press is a new one", w.events.map((e) => (e.kind === "stray" ? "stray" : e.down)), [true, "stray", false, true, false]);
    w.events.length = 0;
    // KDE: Escape during a hold comes as swallowed only.
    send({ ev: "hold", key: "talk", down: true });
    for (const down of [true, false]) send({ ev: "swallowed", vk: "escape", down });
    send({ ev: "hold", key: "talk", down: false }); send({ ev: "swallowed", vk: "escape", down: true });
    send({ ev: "hold", key: "talk", down: true }); send({ ev: "stray" }); send({ ev: "swallowed", vk: "escape", down: true }); send({ ev: "hold", key: "talk", down: false });
    await until(() => w.events.length === 10);
    eq("Escape in a hold: a stray first, once, and none without a hold", w.events.map((e) => (e.kind === "hold" ? e.down : e.kind)), [true, "stray", "swallowed", "swallowed", false, "swallowed", true, "stray", "swallowed", false]);
    w.events.length = 0;
    send({ ev: "hold", key: "dictate", down: true }); send({ ev: "locked", locked: true }); send({ ev: "hold", key: "dictate", down: false }); send({ ev: "hold", key: "talk", down: true });
    await until(() => w.logged(/ignored: the screen is locked/));
    eq("the screen lock cancels a hold and blocks new ones", w.events, [{ kind: "hold", key: "dictate", down: true }, { kind: "screen-locked" }, { kind: "stray" }, { kind: "hold", key: "dictate", down: false }]);
    await w.sync(); w.events.length = 0;
    for (let i = 0; i < 2; i++) send({ ev: "locked", locked: false });
    ok(await until(() => w.logged(/session unlocked/) === 1), "unlocked, reported once");
    send({ ev: "locked", locked: true }); await until(() => w.logged(/session locked/) === 2);
    send({ ev: "locked", locked: true }); await w.sync();
    eq("a lock without a hold reaches upstream too, once; an unlock is not an event", w.events, [{ kind: "screen-locked" }]);
    eq("... no probe, no paste while locked", [(await w.a.sableOtterProbe()).verdict, await w.a.sableOtterPaste(w.a.getActiveWindowHandle()), w.ops().includes("probe")], ["unreadable", false, false]);
  });

  part("[6] active window", async () => {
    const w = await world(), a = w.a, target = a.getActiveWindowHandle(), quiet = w.since();
    await w.kid.send({ set: { silent: ["probe", "focus"] } });
    await w.sync();
    for (let i = 0; i < 1000; i++) a.getActiveWindowHandle();
    ok(a.getActiveWindowHandle() === target && (await w.sync(), quiet().length === 0), "1000 polls: a plain number each time, no request");
    await w.kid.send({ set: { silent: [] } });
    const hud = w.qw.hudWindow(w.electron, {}), handle = Number(hud.getNativeWindowHandle().readBigInt64LE(0));
    ok(handle !== target && handle > 0xffffffff && target > 0xffffffff, "HUD and window handles cannot collide with each other or an Electron handle", [handle, target]);
    hud.showInactive(); a.focusWindow(handle);
    ok(await until(() => w.reqs.some((r) => r.op === "focus" && r.target === "hud")), "focusing the HUD goes out as target hud");
    await until(() => a.getActiveWindowHandle() === handle);
    eq("the focused HUD reads as upstream's own HUD handle", a.getActiveWindowHandle(), handle);
    a.focusWindow(target);
    ok(await until(() => a.getActiveWindowHandle() === target), "... and the target again after the hand-back");
    hud.focused = false; w.kid.send({ emit: { ev: "active", hwnd: HUD, hud: true } });
    ok(await until(() => a.getActiveWindowHandle() === handle), "an active event marked hud is enough");
    const seen = new Set(), watch = setInterval(() => seen.add(a.getActiveWindowHandle()), 1);
    w.kid.send({ emit: { ev: "active", hwnd: EDITOR } }); w.kid.send({ emit: { ev: "active", hwnd: HUD, hud: true } }); await w.sync(); await sleep(30);
    hud.fire("closed"); seen.add(a.getActiveWindowHandle()); await sleep(10); clearInterval(watch);
    ok([...seen].every((v) => [0, handle, target].includes(v)), "the HUD's own id never shows, not even when the window closes", [...seen]);
    hud.destroy(); w.kid.send({ emit: { ev: "active", hwnd: EDITOR } });
    ok(await until(() => a.getActiveWindowHandle() === target), "a window keeps its handle within one helper");
    w.kid.send({ exit: 1 });
    ok(await until(() => a.getActiveWindowHandle() === 0), "helper gone: no active window");
    ok(await until(() => w.kids.length === 2 && a.getActiveWindowHandle() !== 0), "helper restarted");
    ok(a.getActiveWindowHandle() !== target, "the same inner id gets a new handle");
    const after = w.since();
    a.focusWindow(target);
    eq("the old handle is refused", [await a.sableOtterPaste(target), await a.sableOtterReadWindow(target, 1), after().length], [false, null, 0]);
  });

  part("[7] failures close", async () => {
    const missing = await world({ start: false, globals: { __cuWlrootsBridgeBin: undefined } });
    ok(missing.qw.native(missing.native) === null && (await missing.qw.available()) === false && /not found/.test(missing.qw.status().reason), "no bridge binary");
    const late = await world({ start: false }), la = late.qw.native(late.native);
    late.global.__cuWlrootsBridgeBin = undefined;
    ok(/not found/.test((await threw(() => la.sableOtterStart(() => {})))?.message), "sableOtterStart throws without a backend");

    const un = await world({ start: false, fake: { hello: { ev: "unavailable", reason: LONG, setup: [{ id: "xwayland", for: ["keys"], text: "Install XWayland.", run: false }] } } });
    un.begin(un.qw.native(un.native));
    eq("unavailable, with a step for the user: Settings shows Quick write", [await un.qw.available(), un.qw.status().usable, un.qw.status().provided], [true, false, true]);
    await sleep(60);
    eq("... it is not started over and over", un.kids.length, 1);
    const un2 = await world({ start: false, fake: { hello: { ev: "unavailable", reason: "Needs Plasma 6.6.", setup: [] } } });
    eq("unavailable without one: not shown", [await un2.qw.available(), un2.qw.status().usable, un2.qw.status().reason], [false, false, "Needs Plasma 6.6."]);
    const gn = await world({ start: false, fake: { hello: { ev: "ready", proto: 1, desktop: "x", caps: { keys: "chord", clipboard: true, window: true, hud: "mirror", setup: [{ id: "x", for: ["keys", "hud"], text: "Do.", run: true }] } } } });
    eq("a helper that wants a HUD this build does not have: no step helps, not shown", await gn.qw.available(), false);
    eq("... probe", (await un.a.sableOtterProbe()).verdict, "unreadable");
    ok(un.qw.status().reason === LONG, "... the helper's reason is kept", un.qw.status().reason);
    eq("... with the step that would help", un.qw.status().caps.setup.map((x) => x.id), ["xwayland"]);
    const denied = await world({ fake: { error: { paste: "no permission to type" } } }), dt = denied.a.getActiveWindowHandle();
    eq("a paste without permission: not pasted, logged once", [await denied.a.sableOtterPaste(dt), await denied.a.sableOtterPaste(dt), denied.logged(/no permission to type/)], [false, false, 1]);
    for (const [label, caps] of [["hud none", { hud: "none" }], ["keys none", { keys: "none" }], ["no clipboard", { clipboard: false }], ["no window identity", { window: false }]]) {
      const w = await world({ start: false, fake: { hello: { ev: "ready", proto: 1, desktop: "gnome", caps: { keys: "chord", clipboard: true, hud: "managed", window: true, field: true, ...caps } } } });
      eq("caps " + label + ": not available", await w.qw.available(), false);
      await w.sync();
      ok(/this desktop /.test(w.qw.status().reason) && !w.ops().includes("set-keys"), "... with a reason, nothing armed");
    }
    const proto = await world({ start: false, fake: { hello: { ev: "ready", proto: 2, caps: {} } } });
    ok((await proto.qw.available()) === false && /protocol version/.test(proto.qw.status().reason), "another protocol version");
    const mute = await world({ start: false, times: { READY: 2500 }, fake: { hello: null } });
    eq("no ready line", await mute.qw.available(), false);
    ok(await until(() => mute.kid?.closed), "... the helper is stopped");
    const norules = await world({ start: false, fake: { error: { hud: "denied" } } });
    norules.begin(norules.qw.native(norules.native));
    ok(await until(() => norules.logged(/failed 4 times/) === 1), "HUD rules refused: off after four tries");
    eq("... no key armed, off", [norules.ops().includes("set-keys"), norules.qw.status().usable, norules.qw.status().failed], [false, false, true]);

    block(async () => {
      // died mid-hold
      const w = await world(), a = w.a, c = w.qw.clipboard(w.electron);
      a.sableOtterSwallow(["escape"]);
      w.kid.send({ emit: { ev: "hold", key: "dictate", down: true } });
      await until(() => w.events.length === 1);
      w.kid.send({ signal: "SIGKILL" });
      ok(await until(() => w.events.length === 3), "helper killed mid-hold: the hold ends");
      eq("... cancelled, not finished", w.events.slice(1), [{ kind: "stray" }, { kind: "hold", key: "dictate", down: false }]);
      ok(await until(() => w.kids.length === 2 && w.kid.reqs.length >= 4), "... restarted");
      await w.sync();
      eq("... keys and swallowed keys armed again", w.kid.reqs.map((r) => r.op), ["activate", "hud", "set-keys", "swallow"]);

      // died mid-request
      await w.kid.send({ set: { dieOn: "paste" } });
      await until(() => a.getActiveWindowHandle() !== 0);
      eq("helper dies on paste: false", await a.sableOtterPaste(a.getActiveWindowHandle()), false);
      await until(() => w.kids.length === 3 && w.kid.reqs.length >= 4);
      await w.kid.send({ set: { dieOn: "clip-write" } });
      eq("helper dies on a plain copy: written by the next one", [await threw(() => c.writeText("keep me")), await c.readText(), w.kids.length], [null, "keep me", 4]);
      ok(w.logged(/starting it again in/) === 3, "each restart logged once");
      w.kid.send({ exit: 7 });
      ok(await until(() => w.logged(/failed 4 times/) === 1), "given up after four failures");
      await sleep(200);
      eq("... no fifth helper, off", [w.kids.length, w.qw.status().failed, w.qw.status().usable, (await a.sableOtterProbe()).verdict], [4, true, false, "unreadable"]);
      eq("... a plain copy falls back to Electron's own clipboard", [await threw(() => c.writeText("x")), w.x11clip, w.logged(/last resort/)], [null, "x", 1]);
      a.sableOtterCopy("y");
      ok(!!(await threw(() => c.readText())) && w.x11clip === "x", "... an insert copy does not, its read-back rejects");
      a.sableOtterStop(); w.begin(a);
      ok(await until(() => w.kids.length === 5 && w.kid.reqs.some((r) => r.op === "set-keys")), "turning it off and on tries again");
    });

    // hangs
    block(async () => {
      const h = await world({ fake: { silent: ["probe", "clip-has", "last-result"] } }), hc = h.qw.clipboard(h.electron); h.limits({ PROBE: 700, REQUEST: 2500 });
      const mute0 = await h.a.sableOtterProbe(); // the helper got it and never answers
      eq("never answered: probe unreadable by its own time limit", [mute0.verdict, mute0.hwnd, h.ops().filter((o) => o === "probe").length, h.logged(/probe failed.*no answer to probe within 700 ms/)], ["unreadable", 0, 1, 1]);
      eq("... last result: no", await h.a.sableOtterLastResultBeforeCaret("x", false), false);
      ok(/no answer to clip-has/.test((await threw(() => hc.has(MARK)))?.message), "... clip-has rejects");
      ok(await until(() => h.logged(/quick-write left 3 requests in a row unanswered/) === 1 && h.kids.length === 2), "three in a row: the helper is replaced", h.log);
    });
    block(async () => {
      const sp = await world({ times: { REQUEST: 3000 }, fake: { delay: { paste: 3400 } } });
      eq("a paste may take longer than other requests", await sp.a.sableOtterPaste(sp.a.getActiveWindowHandle()), true);
    });
    block(async () => {
      // A paste that is not answered in time may still happen later: the helper goes
      // before the user's clipboard comes back, or the late Ctrl+V would type that.
      const lp = await world({ times: { PASTE: 900, GRACE: 700, KILL: 700 } }), lc = lp.qw.clipboard(lp.electron), lt = lp.a.getActiveWindowHandle();
      const mine = await lc.read(), old = lp.kid;
      lp.a.sableOtterCopy("dictated"); await lc.readText();
      lp.env.QW_FAKE = JSON.stringify({ clip: [] }); // the text on the clipboard goes with its owner
      process.kill(old.pid, "SIGSTOP");
      const tardy = await lp.a.sableOtterPaste(lt);
      const marked = lc.has(MARK).then((v) => ({ v, gone: old.closed })), back = lc.write(mine);
      eq("a paste nobody answered: false", tardy, false);
      eq("... the restore waits until that helper is gone", await marked, { v: true, gone: true });
      await back; await lp.sync();
      eq("... and then puts the user's clipboard back", [lastClip(lp).op, lastClip(lp).items], ["clip-write", [{ mime: "text/plain", text: "before" }]]);
      eq("... nothing was typed, neither text", [lp.field, lp.kids.length], ["", 2]);
    });
    block(async () => {
      // Not frozen, only slow: it would paste while on its way out.
      const lq = await world({ times: { PASTE: 700 }, fake: { delay: { paste: 2500 }, quitMs: 3500 } }), qc = lq.qw.clipboard(lq.electron), saved = await qc.read();
      lq.a.sableOtterCopy("dictated"); await qc.readText();
      lq.env.QW_FAKE = JSON.stringify({ clip: [] });
      const no = await lq.a.sableOtterPaste(lq.a.getActiveWindowHandle()), alive = spawnSync("kill", ["-0", String(lq.kids[0].pid)]).status === 0;
      eq("a slow paste: reported as not done, and by then that helper is gone", [no, alive], [false, false]);
      if (await qc.has(MARK)) await qc.write(saved); // upstream's restore
      await sleep(2300); await lq.sync();
      eq("... so nothing is ever typed, and the user's clipboard is back", [lq.field, lastClip(lq).items], ["", [{ mime: "text/plain", text: "before" }]]);
    });
    block(async () => {
      // The same when something else gives up on the helper first.
      const lr = await world({ times: { PASTE: 9000 }, fake: { delay: { paste: 2000 }, quitMs: 3500 } }), lrp = lr.a.sableOtterPaste(lr.a.getActiveWindowHandle());
      await until(() => lr.ops().includes("paste")); lr.kid.send({ raw: "garbage\n" });
      eq("replaced for another reason with a paste under way: not done, never typed", [await lrp, (await sleep(2200), lr.field)], [false, ""]);
      ok(lr.reqs.filter((x) => x.op === "paste").length === 1, "... and not asked again");
    });
    block(async () => {
      // Frozen in a hold: the microphone must not stay open.
      const ice = await world({ times: { BEAT: 2500, GRACE: 500, KILL: 500 } });
      ice.a.sableOtterSwallow(["escape"]);
      ice.kid.send({ emit: { ev: "hold", key: "dictate", down: true } }); await until(() => ice.events.length === 1);
      const swallows = () => ice.kids[0].reqs.filter((x) => x.op === "swallow").length;
      ok(await until(() => swallows() >= 2), "a hold that goes on: the helper is asked for signs of life");
      ok(ice.events.length === 1, "... which end nothing");
      process.kill(ice.kids[0].pid, "SIGSTOP");
      ok(await until(() => ice.events.length === 3), "frozen in a hold: the hold ends");
      eq("... at the first beat it misses, not after three", [ice.logged(/quick-write stopped answering during a hold/), ice.logged(/requests in a row unanswered/)], [1, 0]);
      eq("... cancelled", ice.events.slice(1), [{ kind: "stray" }, { kind: "hold", key: "dictate", down: false }]);
      ok(await until(() => ice.kids.length === 2 && ice.kid.reqs.some((x) => x.op === "set-keys")), "... and the helper is replaced");
    });
    block(async () => {
      // One hold after another across a new helper: the old one's silence ends nothing.
      const two = await world({ times: { BEAT: 1500 } });
      two.kid.send({ emit: { ev: "hold", key: "talk", down: true } }); await until(() => two.events.length === 1);
      await two.kid.send({ set: { silent: ["swallow-off"] } }); await until(() => two.kid.reqs.at(-1).op === "swallow-off"); two.kid.send({ exit: 1 });
      await until(() => two.kids.length === 2 && two.kid.reqs.some((x) => x.op === "set-keys")); await two.sync();
      two.kid.send({ emit: { ev: "hold", key: "card", down: true } }); await until(() => two.events.length === 4);
      const beats = two.since(); ok(await until(() => beats().filter((x) => x.op === "swallow-off").length >= 2) && two.events.length === 4, "a new hold with the next helper has its own signs of life");
    });
    block(async () => {
      // Down and up in one go: no beat falls between them.
      const calm = await world({ times: { BEAT: 200 } });
      calm.kid.send({ raw: [true, false].map((down) => JSON.stringify({ ev: "hold", key: "talk", down }) + "\n").join("") });
      await until(() => calm.events.length === 2); const quietly = calm.since(); await sleep(700); await calm.sync();
      eq("no hold, no signs of life asked", quietly(), []);
    });
    block(async () => {
      const f = await world({ fake: { error: { "clip-write": "no selection" } } }), fc = f.qw.clipboard(f.electron);
      f.a.sableOtterCopy("lost");
      ok(/no selection/.test((await threw(() => fc.readText()))?.message), "a failed copy fails the read-back");
      eq("... once", await fc.readText(), "before");
      eq("clear() never rejects", await threw(() => fc.clear()), null);
    });
    block(async () => {
      const late2 = await world({ times: { PROBE: 700 }, fake: { delay: { probe: 2500 } } });
      eq("an answer after the timeout is dropped", [(await late2.a.sableOtterProbe()).verdict, await sleep(2200), late2.kid.closed], ["unreadable", undefined, false]);
    });

    // garbage
    block(async () => {
      const g = await world({ fake: { garbageOn: "clip-read-text" } }), gc = g.qw.clipboard(g.electron);
      g.a.sableOtterCopy("x");
      ok(!!(await threw(() => gc.readText())), "a cut-off line fails the read-back");
      ok(await until(() => g.kids.length === 2), "... and replaces the helper");
      ok(g.logged(/quick-write wrote an unreadable line \(\d+ characters\)/) === 1 && g.logged(/SECRET/) === 0, "... without logging its content", g.log);
      await until(() => g.kid.pid); // it says so right after it connects
      ok(Number(spawnSync("ps", ["-o", "pgid=", "-p", String(g.kid.pid)], { encoding: "utf8" }).stdout) === g.kid.pid, "... in its own process group");
    });
    // ending
    block(async () => {
      const s = await world({ fake: { quitMs: 300 } });
      s.a.sableOtterStop();
      ok(await until(() => s.kid.closed), "a helper may take its time to clean up");
      eq("... no signal", s.kid.ends, ["clean"]);
    });
    block(async () => {
      const deaf = await world({ times: { GRACE: 500 }, fake: { ignoreQuit: true } });
      deaf.a.sableOtterStop();
      ok(await until(() => deaf.kid.closed), "one that ignores quit gets SIGTERM");
      eq("... after the wait", [deaf.kid.ends, deaf.logged(/SIGTERM/), deaf.logged(/SIGKILL/)], [["SIGTERM"], 1, 0]);
      const stone = await world({ times: { GRACE: 500, KILL: 500 }, fake: { ignoreQuit: true, ignoreTerm: true } });
      stone.a.sableOtterStop();
      ok(await until(() => stone.kid.closed) && stone.logged(/SIGKILL/) === 1, "... and SIGKILL only when it ignores that too");
    });
    block(async () => {
      const quit = await world({ times: { GRACE: 9000 }, fake: { quitMs: 600 } });
      quit.app["will-quit"]();
      ok(quit["process.exit"] === undefined, "app quit: nothing hangs on the process exit");
      ok(await until(() => quit.kid.closed), "... the helper has its time to clean up");
      eq("... undisturbed", [quit.kid.ends, quit.logged(/SIG/)], [["clean"], 0]);
    });
    block(async () => {
      // Nobody of ours is left when Claude has quit: not one that ignores it, not a
      // frozen one. A shell of its own sees to it, this process may be gone by then.
      const left = await world({ times: { GRACE: 600, KILL: 400 }, fake: { ignoreQuit: true, ignoreTerm: true } }), stuck = await world({ times: { GRACE: 600, KILL: 400 } });
      process.kill(stuck.kid.pid, "SIGSTOP");
      for (const x of [left, stuck]) x.app["will-quit"]();
      const there = (x) => existsSync("/proc/" + x.kid.pid);
      ok(await until(() => !there(left) && !there(stuck)), "app quit: a helper that ignores it or hangs is killed");
      ok(!left.logged(/SIG/) && !stuck.logged(/SIG/), "... not by a timer of the app");
    });
    block(async () => {
      // Frozen with nothing to do: noticed and replaced before the next hold.
      const idle = await world({ times: { IDLE: 400, GRACE: 500, KILL: 300 } }), calls = idle.since();
      ok(await until(() => calls().length >= 2) && calls().every((x) => x.op === "swallow-off"), "active and idle: signs of life, by an empty swallow-off");
      process.kill(idle.kid.pid, "SIGSTOP"); idle.limits({ SLOW: 1500 }); await until(() => idle.logged(/quick-write stopped answering$/)); idle.limits({ SLOW: 20000 });
      ok(await until(() => idle.kids.length === 2 && idle.kid.reqs.some((x) => x.op === "set-keys")), "frozen while idle: replaced, keys set");
      eq("... for that reason", [idle.logged(/quick-write stopped answering$/), idle.events], [1, []]);
      idle.a.sableOtterStop(); await until(() => idle.ops().includes("deactivate")); await idle.sync(); const passive = idle.since(); await sleep(600);
      ok(!passive().some((x) => x.op === "swallow-off"), "turned off: no signs of life asked");
    });
  });

  part("[7b] setup steps and recheck", async () => {
    const good = { keys: "modifier", stray: true, swallow: true, clipboard: true, hud: "managed", window: true, field: true };
    const setup = [{ for: ["keys"], text: "Let Claude see the hold keys.", command: "kwriteconfig6 --file ~/x" }, { text: "Allow remote interaction." }];
    const hello = (caps) => ({ hello: { ev: "ready", proto: 1, desktop: "kde", caps } });
    // Usable, one step open.
    const w = await world({ fake: { ...hello({ ...good, setup, notes: ["A limit."] }), recheck: good } });
    eq("an open step is in status() as it came", [w.qw.status().caps.setup, w.qw.status().caps.notes], [setup, ["A limit."]]);
    ok(!w.logged(/kwriteconfig6|remote interaction|A limit/), "... and not in the log");
    const from = w.since(), fresh = await w.qw.recheck();
    eq("recheck: the step is gone, same helper", [fresh.caps, fresh.running, w.kids.length], [good, true, 1]);
    await w.sync();
    eq("... its key report is taken over, nothing asked twice", [from().map((r) => r.op), fresh.bound], [["recheck"], ["talk", "card", "dictate"]]);
    await w.kid.send({ set: { keys: { bound: ["card"], refused: { talk: "Taken.", dictate: "Taken too." } } } });
    const partly = await w.qw.recheck();
    eq("... refusals too", [partly.bound, partly.refused, w.qw.keyHint("talk", "k"), w.qw.keyHint("card", "k")], [["card"], { talk: "Taken.", dictate: "Taken too." }, "", "k"]);
    await w.kid.send({ set: { keys: { bound: [], refused: {} } } });
    const again = w.since(); await w.qw.recheck();
    ok(await until(async () => { await w.sync(); return again().map((r) => r.op).join() === "recheck,set-keys"; }), "... a role left open is asked for again", again());
    ok(await until(() => w.qw.status().bound.length === 3), "... and bound");
    await w.kid.send({ set: { keys: null } });
    // Not usable until the step is done.
    for (const [label, steps, want] of [["a step without `for`", [{ text: "Do." }], false], ["a step for pasting only", [{ for: ["paste"], text: "Do." }], false], ["a step for the keys", [{ for: ["keys"], text: "Do." }], true], ["one for keys, clipboard missing too", [{ for: ["keys"], text: "Do." }], false, { clipboard: false }], ["steps for both", [{ for: ["keys"], text: "Do." }, { for: ["clipboard"], text: "Do." }], true, { clipboard: false }]].map((x) => [x[0], { ...good, keys: "none", setup: x[1], ...x[3] }, x[2]])) {
      const u = await world({ start: false, fake: hello(steps) });
      eq("keys missing, " + label + ": available " + want, await u.qw.available(), want);
    }
    const n = await world({ start: false, fake: hello({ ...good, keys: "none", setup }) });
    n.begin(n.qw.native(n.native));
    eq("keys none with a step: shown in Settings, not usable, the step is told", [await n.qw.available(), n.qw.status().usable, n.qw.status().caps.setup, n.qw.status().reason], [true, false, setup, "this desktop cannot report a held key"]);
    const same = await n.qw.recheck();
    eq("recheck before the step is done: still off", [same.running, same.caps.keys, n.ops().includes("set-keys")], [false, "none", false]);
    ok(!n.kid.closed, "... the helper stays, to say when that changes");
    await n.kid.send({ set: { recheck: good } });
    const done = await n.qw.recheck();
    eq("recheck after it: on, no app restart", [done.running, done.caps, done.reason], [true, good, ""]);
    ok(await n.ready(), "... keys armed");
    eq("... Settings gets the new answer at once", await n.qw.available(), true);
    // Quick write is off: the helper started for the look ends again.
    const off = await world({ start: false, fake: hello(good) });
    eq("recheck while Quick write is off", (await off.qw.recheck()).caps, good);
    ok(await until(() => off.kid.closed), "... the helper ends again");
    eq("... it was never activated", off.ops(), ["quit"]);
    // Closed when it fails.
    await w.kid.send({ set: { dieOn: "recheck" } });
    const dead = await w.qw.recheck();
    eq("helper dies on recheck: what was known stays, not running", [dead.caps, dead.running], [good, false]);
    ok(await until(() => w.kids.length === 2 && w.kid.reqs.some((r) => r.op === "set-keys")), "... and it is started again as after any death");
    await w.kid.send({ set: { result: { recheck: { caps: null } } } });
    eq("a malformed answer changes nothing", [(await w.qw.recheck()).caps.setup, w.logged(/recheck failed, nothing changed/)], [setup, 2]);
    await w.kid.send({ set: { result: { recheck: { caps: { ...good, keys: "none" } } } } });
    eq("caps that got worse switch it off, the section stays", [(await w.qw.recheck()).running, await w.qw.available(), w.qw.status().temporary], [false, true, true]);
    w.global.__cuWlrootsBridgeBin = undefined;
    eq("no helper to start: resolves, not running", (await w.qw.recheck()).running, false);
    const x = await world({ start: false, env: { XDG_SESSION_TYPE: "x11" } });
    eq("X11: nothing started", [(await x.qw.recheck()).running, x.kids.length], [false, 0]);
  });

  part("[7d] caps that change by themselves", async () => {
    const base = { keys: "modifier", stray: true, swallow: true, clipboard: true, hud: "managed", window: true, field: true, setup: [], notes: [] };
    const allow = [{ id: "kde-allow-paste", for: ["paste"], text: "Allow Claude to type.", run: true }];
    for (const paste of ["unknown", "starting", "ready", "denied", "failed"]) {
      const p = await world({ start: false, fake: { hello: { ev: "ready", proto: 1, desktop: "kde", caps: { ...base, paste } } } });
      eq("paste " + paste + ": available", [await p.qw.available(), p.qw.status().caps.paste], [true, paste]);
    }
    // KDE gives the permission while the helper answers: both lines are read at once.
    const starting = { ...base, paste: "starting" }, ready = { ...base, paste: "ready" };
    const both = await world({ fake: { hello: { ev: "ready", proto: 1, desktop: "kde", caps: starting }, capsWith: { activate: ready } } });
    await both.sync();
    eq("the answer to activate and a newer caps event together: the event counts", [both.qw.status().caps.paste, (await both.a.sableOtterProbe()).verdict], ["ready", "ready"]);
    await both.kid.send({ set: { capsWith: { recheck: starting }, recheck: ready } }); await both.qw.recheck(); await both.sync();
    eq("... the same with recheck", both.qw.status().caps.paste, "starting");
    await both.kid.send({ set: { capsWith: {} } }); await both.qw.recheck();
    eq("... a later answer counts again", both.qw.status().caps.paste, "ready");
    const denied = { ...base, paste: "denied", setup: allow };
    const w = await world({ start: false, times: { LINGER: 60000 }, fake: { hello: { ev: "ready", proto: 1, desktop: "kde", caps: { ...base, paste: "unknown" } }, capsFirst: denied, activated: denied } });
    await w.qw.available();
    ok(await until(() => w.qw.status().caps.paste === "denied"), "a caps event before any answer counts");
    eq("... it does not activate anything", [w.qw.status().active, w.qw.status().usable], [false, true]);
    w.begin(w.qw.native(w.native)); await until(() => w.qw.status().bound.length === 3); await w.sync();
    eq("... on, with the caps of the activate answer", [w.qw.status().caps.paste, w.qw.status().caps.setup, w.qw.status().running], ["denied", allow, true]);
    const event = (caps) => w.kid.send({ emit: { ev: "caps", caps } }), is = (f) => until(() => f(w.qw.status()));
    const from = w.since();
    await event({ ...base, paste: "ready" });
    ok(await is((x) => x.caps.paste === "ready" && x.caps.setup.length === 0), "the user allowed it: status() follows");
    ok(await until(() => from().length === 1) && from()[0].op === "set-keys", "... keys armed again", from());
    await event({ ...base, paste: "ready" }); await sleep(40); await w.sync();
    eq("... the same caps once more: nothing", from().length, 1);
    w.kid.send({ emit: { ev: "hold", key: "dictate", down: true } }); await until(() => w.events.length === 1);
    await w.kid.send({ set: { recheck: { ...base, keys: "none", paste: "ready" }, error: { "set-keys": "no" } } });
    await event({ ...base, keys: "none", paste: "ready" });
    ok(await is((x) => !x.running && x.reason === "the Quick write keys cannot be set right now"), "the key watcher died: off, with the reason");
    eq("... it worked before: Settings keeps the section, status() says not now", [await w.qw.available(), w.qw.status().usable, w.qw.status().temporary], [true, false, true]);
    await event({ ...base, keys: "none", paste: "ready", setup: [...allow, { id: "k", for: ["keys"], text: "Do.", run: false }] });
    ok(await is((x) => x.caps.setup.length === 2), "... with a step for the keys");
    eq("... shown, not usable", [await w.qw.available(), w.qw.status().usable], [true, false]);
    eq("... a hold ends cancelled", w.events.slice(1), [{ kind: "stray" }, { kind: "hold", key: "dictate", down: false }]);
    eq("... requests refuse at once", [(await w.a.sableOtterProbe()).verdict, w.kid.closed], ["unreadable", false]);
    await w.kid.send({ set: { recheck: null, error: {} } });
    const back = w.since();
    await event({ ...base, paste: "ready" });
    ok(await is((x) => x.running && x.bound.length === 3), "it came back: on again, same helper, no restart");
    eq("... usable", w.qw.status().usable, true);
    eq("... HUD rules, then keys", [back().map((x) => x.op).slice(-2), w.kids.length, await w.qw.available()], [["hud", "set-keys"], 1, true]);
    eq("... nothing temporary left", w.qw.status().temporary, false);
    w.kid.send({ emit: { ev: "caps" } });
    ok(await until(() => w.logged(/caps event without caps/) === 1) && w.qw.status().running, "a caps event without caps is ignored");
  });

  part("[7c] running a setup step", async () => {
    const good = { keys: "modifier", stray: true, swallow: true, clipboard: true, hud: "managed", window: true, field: true, setup: [], notes: [] };
    const setup = [{ id: "kwin-keys", for: ["keys"], text: "Let Claude see the hold keys.", command: "kwriteconfig6 --file kwinrc x", run: true }, { id: "by-hand", text: "Allow remote interaction.", run: false }];
    const hello = (caps) => ({ hello: { ev: "ready", proto: 1, desktop: "kde", caps } });
    const w = await world({ fake: { ...hello({ ...good, setup }), recheck: good } }), from = w.since();
    eq("steps in status() as they came", w.qw.status().caps.setup, setup);
    eq("desktops this build serves", w.qw.status().supported, ["KDE Plasma", "sway", "Hyprland", "Umbriel", "Wayfire", "niri", "GNOME"]);
    for (const bad of ["by-hand", "nope", setup[0].command, "Kwin-Keys", "-x", "", "kwin-keys\n", "a".repeat(65), null, 7, ["kwin-keys"], { id: "kwin-keys" }]) {
      const r = await w.qw.runSetup(bad);
      ok(r.done === false && !!r.message && r.status.running === true, "refused: " + JSON.stringify(bad).slice(0, 40), r);
    }
    await sleep(30); await w.sync();
    eq("... none of them reached the helper", from(), []);
    ok(!w.logged(/kwriteconfig6/), "... nor the log");
    await w.kid.send({ set: { delay: { "setup-run": 400 } } });
    const first = w.qw.runSetup("kwin-keys"), second = await w.qw.runSetup("kwin-keys");
    eq("one at a time", [second.done, second.message], [false, "Another step is still running."]);
    const r = await first;
    eq("run by id: done, the helper's words, fresh status", [r.done, r.message, r.status.caps, r.status.bound], [true, "Done.", good, ["talk", "card", "dictate"]]);
    await w.sync();
    eq("... only the id was sent", from().map(({ id, ...x }) => x), [{ op: "setup-run", step: "kwin-keys" }]);
    eq("... the step is gone, so it cannot be run again", (await w.qw.runSetup("kwin-keys")).done, false);
    block(async () => {
      // The step is what makes Quick write possible at all.
      const n = await world({ start: false, fake: { ...hello({ ...good, keys: "none", setup }), recheck: good } });
      n.begin(n.qw.native(n.native));
      eq("shown but off until the step is done", [await n.qw.available(), n.qw.status().usable, n.ops().includes("set-keys")], [true, false, false]);
      n.kid.send({ emit: { ev: "hold", key: "dictate", down: true } }); await n.sync(); await sleep(30);
      eq("... no hold gets through", n.events, []);
      const on = await n.qw.runSetup("kwin-keys");
      eq("... run: on, no restart", [on.done, on.status.running, on.status.caps, on.status.reason], [true, true, good, ""]);
      ok(await n.ready(), "... keys armed");
      eq("... HUD rules before the keys here too", n.kid.reqs.map((x) => x.op), ["activate", "setup-run", "hud", "set-keys"]);
      eq("... Settings agrees", await n.qw.available(), true);
    });
    block(async () => {
      // Not done, failed, never answered.
      const m = await world({ start: false, fake: { ...hello({ ...good, keys: "none", setup }), result: { "setup-run": { done: false, message: "You closed the dialog.", caps: { ...good, keys: "none", setup } } } } });
      await m.qw.available();
      const no = await m.qw.runSetup("kwin-keys");
      eq("the user said no", [no.done, no.message, no.status.running, no.status.caps.setup], [false, "You closed the dialog.", false, setup]);
      ok(await until(() => m.kid.closed), "... the helper that was there for it ends");
    });
    block(async () => {
      const e = await world({ fake: { ...hello({ ...good, setup }), error: { "setup-run": "kwriteconfig6 failed for /home/me/.config/kwinrc" } } });
      const bad = await e.qw.runSetup("kwin-keys");
      eq("the helper reports an error: told to the user and the log, without the path", [bad.done, bad.message, e.logged(/setup-run failed: kwriteconfig6 failed for kwinrc$/)], [false, "kwriteconfig6 failed for kwinrc", 1]);
      await e.kid.send({ set: { error: {}, silent: ["setup-run"] } }); e.limits({ SETUP: 1500 });
      const late = await e.qw.runSetup("kwin-keys");
      eq("never answered: not done, nothing changed", [late.done, late.status.caps.setup, late.status.running], [false, setup, true]);
    });
    block(async () => {
      const q = await world({ start: false, times: { LINGER: 2000 }, fake: { ...hello({ ...good, setup }), delay: { "setup-run": 3000 }, recheck: good } });
      await q.qw.available();
      eq("Quick write off: the helper stays as long as the step takes", (await q.qw.runSetup("kwin-keys")).done, true);
      ok(await until(() => q.kid.closed) && q.kids.length === 1, "... and ends after it");
      eq("... active for the step only", q.ops().filter((x) => /activate|setup|set-keys/.test(x)), ["activate", "setup-run", "deactivate"]);
    });
  });

  part("[N] niri: the helper's own function keys count instead of the menu's", async () => {
    const F8 = { name: "f8", cls: "function", label: "F8" }, F9 = { name: "f9", cls: "function", label: "F9" }, RC = { name: "right-control", cls: "right-modifier", label: "Right Ctrl" };
    const HK = { classes: { "right-modifier": "shared", function: "taken" }, defaults: { dictate: "f8", talk: "f9", card: "f7" }, confirm: false };
    const hello = { hello: { ev: "ready", proto: 1, desktop: "niri", caps: { keys: "modifier", stray: true, swallow: true, clipboard: true, hud: "managed", window: true, field: true, setup: [], notes: [], holdKeys: HK } } };
    const sets = (w) => w.reqs.filter((r) => r.op === "set-keys").map(({ id, op, ...r }) => r).at(-1);
    const role = (w, r) => w.qw.status().holdKeys.roles[r];
    const w = await world({ own: {}, fake: hello }); await w.sync();
    eq("no own key: F8, F9 and F7", sets(w), { talk: "f9", card: "f7", dictate: "f8" });
    eq("... status()", [role(w, "dictate").source, role(w, "dictate").key], ["desktop", "f8"]);
    eq("the bar names them", [w.qw.keyHint("talk", "T"), w.qw.keyHint("card", "C")], ["F9", "F7"]);
    w.a.sableOtterSetKeys("off", "right-option", "right-control"); await w.sync();
    eq("Off in the menu still turns a mode off", [sets(w).talk, sets(w).card, role(w, "talk").source], ["off", "f7", "off"]);
    const o = await world({ own: { dictate: RC }, fake: hello }); await o.sync();
    eq("an own key wins, also a modifier", [sets(o).dictate, role(o, "dictate").source], ["right-control", "own"]);
    const c = await world({ own: { dictate: F9 }, fake: hello }); await c.sync();
    eq("an own key that is another mode's default: the own one keeps it", [sets(c).dictate, sets(c).talk, /your own key for Dictate/.test(c.qw.status().refused.talk)], ["f9", "off", true]);
    const clash = (x) => (({ key, source, refused, code }) => [key, source, refused, code])(role(x, "talk"));
    eq("... its row names that key, not the one of the menu", clash(c), ["f9", "desktop", "F9 is your own key for Dictate", "same-key"]);
    const p = await world({ own: { dictate: F9 }, menus: { talk: "right-control+right-shift", card: "right-option", dictate: "right-control" }, fake: hello, start: false }); await p.qw.lookHoldKeys();
    eq("... with Quick write off as well", [clash(p), sets(p)], [["f9", "desktop", "F9 is your own key for Dictate", "same-key"], undefined]);
    // A helper from before the defaults, and one that has them for one mode only.
    const but = (defaults) => ({ hello: { ...hello.hello, caps: { ...hello.hello.caps, holdKeys: { ...HK, defaults } } } });
    const old = await world({ own: {}, fake: but(null) }); await old.sync();
    eq("an older helper without defaults: the menu's keys, as before", [sets(old), role(old, "dictate").source], [{ talk: "right-control+right-shift", card: "right-option", dictate: "right-control" }, "dropdown"]);
    const some = await world({ own: {}, fake: but({ dictate: "f8" }) }); await some.sync();
    eq("a default for one mode only: the menu's keys for the others", [sets(some), role(some, "dictate").source, role(some, "talk").source, some.qw.keyHint("talk", "T")], [{ talk: "right-control+right-shift", card: "right-option", dictate: "f8" }, "desktop", "dropdown", "T"]);

    // What the real helper said on niri 26.12, before and after the include line is there.
    const REAL = JSON.parse(readFileSync(join(here, "fixtures", "quick-write-niri-ready.json"), "utf8"));
    const there = { ...REAL, caps: { ...REAL.caps, keys: "modifier", hud: "managed", setup: [] } };
    const env = { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "niri", NIRI_SOCKET: "/x", XDG_RUNTIME_DIR: "/run/user/1000", HOME: "/home/me" };
    const LINE = 'include optional=true "/run/user/1000/claude-quick-write/niri.kdl"', step = REAL.caps.setup[0];
    const more = " See /home/me/notes/niri.txt, /home/me/.config/niri/config.kdl, /run/user/1000/other/x.kdl, /run/user/1000/claude-quick-write/../bus and /run/user/1000/claude-quick-write//srv/bob/secret.";
    const m = await world({ env, own: {}, fake: { hello: { ...REAL, caps: { ...REAL.caps, setup: [{ ...step, text: step.text + more }] } } } , start: false });
    m.begin(m.qw.native(m.native)); await until(() => m.qw.status().usable === false && m.ops().includes("activate")); await m.sync();
    const said = m.qw.status().caps.setup[0];
    ok(said.text.includes(LINE) && said.command === step.command, "the include line is missing: the step has the line whole, in the text too", said);
    ok(said.text.endsWith(" See ~/notes/niri.txt, ~/.config/niri/config.kdl, x.kdl, bus and secret."), "... every other path in it is shortened as ever", said.text);
    eq("... nothing is bound, the section and the step are offered", [m.ops().includes("set-keys"), await m.qw.available(), m.qw.status().offered, role(m, "dictate").key, role(m, "dictate").bound], [false, true, true, "f8", false]);
    const bare = await world({ env: { ...env, XDG_RUNTIME_DIR: undefined }, own: {}, fake: { hello: REAL }, start: false }); await bare.qw.available();
    ok(bare.qw.status().caps.setup[0].text.includes('include optional=true "niri.kdl"'), "without XDG_RUNTIME_DIR no path is kept");
    await m.kid.send({ set: { recheck: there.caps } }); await m.qw.recheck(); await until(() => m.ops().includes("set-keys")); await m.sync();
    eq("... added: F8, F9 and F7 at once", [sets(m), m.qw.status().running], [{ talk: "f9", card: "f7", dictate: "f8" }, true]);

    // With the real key storage.
    const taken = "F8 is already used by your niri configuration (F8)";
    const own = await world({ env, shortcuts: {}, fake: { hello: there, result: { "set-keys": { bound: ["talk", "card"], refused: { dictate: taken }, detail: { dictate: { code: "owned", owner: "niri: F8" } } } } } });
    await until(() => own.qw.status().refused.dictate); let r = await own.rows();
    eq("the user's niri configuration has F8: the row says so, the bar names no key for it", [r.dictate.key, r.dictate.isDefault, r.dictate.error, r.talk.error, own.qw.keyHint("dictate", "D"), own.qw.keyHint("talk", "T")], ["F8", true, taken + ". Pick another key.", "", "", "F9"]);
    const twice = (key, by) => key + ", which " + by + " uses too, so only one of them works. Change one of the two.";
    const both = await world({ env, shortcuts: { json: { customShortcuts: { enabled: true, bindings: { readAloud: { accelerator: "F8", scope: "app" } } } }, prefs: { quickEntryShortcut: { accelerator: "F7" } } }, fake: { hello: there } }); await both.sync();
    r = await both.rows();
    ok(/^Dictate is on F8, which .*[Rr]ead.* uses too, so only one of them works\. Change one of the two\.$/.test(r.dictate.error) && r.talk.error === "" && r.card.error === "Type is on " + twice("F7", "Claude itself (Quick Entry or dictation)"), "a custom shortcut or Quick Entry has the default key: the row says so", [r.dictate.error, r.talk.error, r.card.error]);
    const quiet = await world({ env, shortcuts: { json: { customShortcuts: { enabled: false, bindings: { readAloud: { accelerator: "F8", scope: "app" } } } } }, fake: { hello: there } }); await quiet.sync();
    eq("... not while Custom Shortcuts are off", (await quiet.rows()).dictate.error, "");
    const first = await world({ env, shortcuts: {}, fake: { hello: there }, start: false });
    eq("a custom shortcut on F8 before the helper was asked: it is asked first, then refused", [first.kids.length, (await first.call("bind", "readAloud", "F8")).error, first.kids.length], [0, '"F8" is your Quick write key for Dictate', 1]);
    ok((await first.call("bind", "readAloud", "F6")).ok, "... another key is taken");
    // Quick write was never turned on: nothing takes F8, so another shortcut can have it.
    const never = await world({ env, shortcuts: { prefs: { sableOtterEnabled: false } }, fake: { hello: there }, start: false });
    eq("Quick write off: a custom shortcut can have F8", [(await never.call("bind", "readAloud", "F8")).ok, (await never.rows()).dictate.error, /already the key for Speak/.test((await never.call("hold-bind", "dictate", "F9")).error)], [true, "", true]);
    never.begin(never.qw.native(never.native)); await never.ready(); await never.sync();
    ok(/^Dictate is on F8, which .* uses too, so only one of them works\./.test((await never.rows()).dictate.error), "... turned on later: the row says so", (await never.rows()).dictate.error);
    // Speak has F8 as an own key, the default of Dictate.
    const mine = await world({ env, shortcuts: { json: { customShortcuts: { holdKeys: { talk: "F8" } } } }, fake: { hello: there } }); await mine.sync();
    eq("an own key that is another mode's default is that mode's no more: set again, for a third mode, as a custom shortcut", [(await mine.rows()).dictate.error, (await mine.call("hold-bind", "card", "F8")).error, (await mine.call("bind", "readAloud", "F8")).error, (await mine.call("hold-bind", "talk", "F8")).ok, mine.file()],
      ["F8 is your own key for Speak. Pick another key.", "F8 is already the key for Speak.", '"F8" is your Quick write key for Speak', true, { talk: "F8" }]);
    // The include line is missing: no key works yet, and the page says what does it.
    const wait = async (json) => { const x = await world({ env, shortcuts: { json }, fake: { hello: REAL }, start: false }); x.begin(x.qw.native(x.native)); await until(() => x.qw.status().usable === false && x.ops().includes("activate")); await x.sync(); return x; };
    for (const [label, json] of [["no own key", {}], ["only own keys", { customShortcuts: { holdKeys: { dictate: "F2", talk: "F3", card: "F4" } } }]]) {
      const x = await wait(json), h = await x.hold();
      eq("the include line is missing, " + label + ": the keys page says that the step comes first", [h.line, h.rows.some((q) => /Apps do not get/.test(q.note)), h.editable], ["These keys work once the step in Settings > Desktop app > Quick write is done.", false, true]);
      await x.kid.send({ set: { recheck: there.caps } }); await x.qw.recheck(); await until(() => x.qw.status().running); await x.sync();
      const g = await x.hold(); eq("... done: as usual", [g.line, g.rows.every((q) => /Apps do not get/.test(q.note))], ["", true]);
    }
    const why = "Quick write needs a newer niri than this one (26.04): up to version 26.04 niri cannot tell when a key is released";
    const older = await world({ env, shortcuts: {}, fake: { hello: { ev: "unavailable", proto: 1, reason: why } }, start: false });
    eq("niri 26.04: the keys page gives the reason, not a section that is not there", [(await older.hold()).line, older.qw.status().offered], ["Quick write does not work here, so its keys cannot be changed. " + why + ".", false]);
  });

  part("[H] hold keys of the user's own", async () => {
    const K = (name, cls, label) => ({ name, cls, label });
    const F8 = K("f8", "function", "F8"), RC = K("right-control", "right-modifier", "Right Ctrl"), LA = K("left-option", "left-modifier", "Left Alt"), PAIR = K("left-control+right-shift", "modifier-pair", "Left Ctrl + Right Shift");
    const HK = { classes: { "right-modifier": "shared", "left-modifier": "shared", "modifier-pair": "shared", function: "taken" }, defaults: null, confirm: false };
    const base = { keys: "modifier", stray: true, swallow: true, clipboard: true, hud: "managed", window: true, field: true, setup: [], notes: [] };
    const hello = (more = { holdKeys: HK }) => ({ hello: { ev: "ready", proto: 1, desktop: "sway", caps: { ...base, ...more } } });
    const sets = (w) => w.reqs.filter((r) => r.op === "set-keys").map(({ id, op, ...r }) => r), today = { talk: "right-control+right-shift", card: "right-option", dictate: "right-control" };
    const role = (w, r) => w.qw.status().holdKeys.roles[r];
    // Without an own key, and with a helper that offers none: today's request to the byte.
    for (const [label, o] of [["no own key", { own: {}, fake: hello() }], ["a helper that does not know own keys", { own: { dictate: F8 }, fake: hello({}) }], ["only a key of a class it does not offer", { own: { dictate: K("ctrl+alt+d", "chord", "Ctrl+Alt+D") }, fake: hello() }], ["no Custom Shortcuts in this build", { fake: hello() }]]) {
      const w = await world(o); await w.sync();
      eq(label + ": the same request as ever", JSON.stringify(w.reqs.find((r) => r.op === "set-keys")).replace(/"id":\d+/, ""), '{,"op":"set-keys","talk":"right-control+right-shift","card":"right-option","dictate":"right-control"}');
      eq("... activate too, and the page sees the menu's key", [Object.keys(w.reqs[0]).join(), role(w, "dictate").source, role(w, "dictate").key], ["id,op", "dropdown", "right-control"]);
      eq("... own keys possible", !!w.qw.status().holdKeys.classes, !/does not know/.test(label));
    }
    const w = await world({ own: { dictate: F8, card: LA }, fake: hello() }); await w.sync();
    eq("own keys per role, the menu for the rest", sets(w), [{ ...today, dictate: "f8", card: "left-option" }]);
    eq("... status()", [role(w, "dictate").source, role(w, "dictate").key, role(w, "talk").source, w.qw.status().holdKeys.confirm], ["own", "f8", "dropdown", false]);
    ok(w.logged(/keys talk=right-control\+right-shift card=left-option dictate=f8 -> bound/) === 1, "... and the log");
    w.a.sableOtterSetKeys("off", "right-option", "off"); await w.sync();
    eq("Off in the menu wins over the own key", [sets(w).at(-1), role(w, "dictate").source], [{ talk: "off", card: "left-option", dictate: "off" }, "off"]);
    w.a.sableOtterSetKeys(today.talk, today.card, today.dictate); w.own = { talk: PAIR };
    eq("a changed key applies at once, without a restart", [await w.qw.applyHoldKeys(), (await w.sync(), sets(w).at(-1)), w.kids.length], ["applied", { ...today, talk: "left-control+right-shift" }, 1]);
    // Menu and own key collide: the own one keeps it.
    w.own = { card: RC }; await w.qw.applyHoldKeys(); await w.sync();
    eq("a menu that names a key of the user's own for another mode is refused", [sets(w).at(-1), role(w, "dictate").code, w.qw.status().refused.dictate, role(w, "dictate").key], [{ ...today, card: "right-control", dictate: "off" }, "same-key", "Right Ctrl is your own key for Type", "right-control"]);
    w.kid.send({ exit: 1 }); await until(() => w.kids.length === 2 && w.kid.reqs.some((r) => r.op === "set-keys")); await w.sync();
    eq("the next helper gets the same", w.kid.reqs.filter((r) => r.op === "set-keys").map((r) => [r.card, r.dictate]), [["right-control", "off"]]);
    // The bar's hint.
    for (const [own, talk, card] of [[{ talk: F8, card: LA }, "F8", "left Alt"], [{ talk: PAIR, card: RC }, "left Ctrl+right Shift", "right-control"], [{}, "T", "C"]]) {
      w.own = own; await w.qw.applyHoldKeys(); await w.sync();
      eq("the bar names " + JSON.stringify([talk, card]), [w.qw.keyHint("talk", "T"), w.qw.keyHint("card", "C")], [talk, card]);
    }
    const x = await world({ start: false, env: { XDG_SESSION_TYPE: "x11" }, own: { talk: F8 }, menus: { dictate: "right-shift", talk: "off", card: "right-option" } });
    eq("X11: upstream's text, nothing of ours, the menus for the page", [x.qw.keyHint("talk", "T"), role(x, "dictate").key, role(x, "talk").source, x.qw.status().holdKeys.classes, await x.qw.applyHoldKeys(), x.kids.length], ["T", "right-shift", "off", null, "later", 0]);
    // Refused by the desktop: said, no other key in its place.
    const r = await world({ own: { card: K("f9", "function", "F9") }, fake: { ...hello(), result: { "set-keys": { bound: ["dictate", "talk"], refused: { card: "F9 is already used by KWin: Present Windows" }, detail: { dictate: { cost: "shared" }, card: { code: "owned", owner: "KWin: Present Windows" } } } } } });
    await until(() => role(r, "card").refused);
    const c = role(r, "card");
    eq("refused: the sentence, code and owner; the key stays the own one", [c.refused, c.code, c.owner, c.key, c.source, r.qw.keyHint("card", "C"), role(r, "dictate").cost], ["F9 is already used by KWin: Present Windows", "owned", "KWin: Present Windows", "f9", "own", "", "shared"]);
    // KDE's helper finds that out later as well: a `caps` event in which only the keys changed.
    const q = await world({ own: { dictate: F8 }, fake: hello() }), sent = (await q.sync(), sets(q).length);
    await q.kid.send({ emit: { ev: "caps", caps: hello().hello.caps, keys: { bound: ["talk", "card"], refused: { dictate: "F8 is already used by Some App" }, detail: { dictate: { code: "owned", owner: "Some App" } } } } }); await q.sync();
    eq("a refusal found later reaches the page, and nothing is asked for again", [role(q, "dictate").bound, role(q, "dictate").refused, role(q, "dictate").owner, sets(q).length - sent, q.qw.status().running], [false, "F8 is already used by Some App", "Some App", 0, true]);
    await q.kid.send({ emit: { ev: "caps", caps: hello().hello.caps, keys: { bound: ["talk", "card", "dictate"], refused: {}, detail: {} } } }); await q.sync();
    eq("... and so does its end", [role(q, "dictate").bound, role(q, "dictate").refused], [true, ""]);
    // Recording: the helper lets go, and nothing arms the keys meanwhile.
    const p = await world({ own: {}, fake: hello(), times: { NO_TTL: 1 } }); await p.sync();
    const since = p.since(), ops = () => since().filter((q) => /keys/.test(q.op)).map((q) => q.op + (q.on === undefined ? "" : " " + q.on));
    await p.qw.pauseKeys(true); p.a.sableOtterSetKeys("off", today.card, today.dictate); await p.qw.available(); await p.sync();
    eq("while a key is recorded: paused, and a changed menu waits", [ops(), p.qw.status().holdKeys.paused], [["pause-keys true"], true]);
    await p.qw.pauseKeys(false); await p.sync();
    eq("... then the menu's change, which ends the pause", ops(), ["pause-keys true", "set-keys"]);
    await p.qw.pauseKeys(true); await p.qw.pauseKeys(false); await p.qw.pauseKeys(false); await p.sync();
    eq("... without one it is ended as such, once", ops().slice(2), ["pause-keys true", "pause-keys false"]);
    await p.qw.pauseKeys(true); p.own = { dictate: F8 }; await p.qw.applyHoldKeys(); await p.sync();
    eq("... and a recorded key ends it by itself", ops().slice(4), ["pause-keys true", "set-keys"]);
    // A helper that is not ready gets no set-keys, and recheck does not end the pause: it
    // has to be told, or its keys stay off until its own limit of 60 s.
    const all = hello().hello.caps, keysOnly = (x) => { const n = x.since(); return () => n().filter((q) => /keys/.test(q.op)).map((q) => q.op + " " + q.on); };
    const n1 = await world({ own: {}, fake: hello() }), less = { ...all, clipboard: false }; await n1.kid.send({ set: { recheck: less } });
    await n1.kid.send({ emit: { ev: "caps", caps: less } }); await until(() => !n1.qw.status().running); await n1.qw.pauseKeys(true); await n1.sync();
    const said1 = keysOnly(n1); n1.own = { dictate: F8 }; await n1.qw.applyHoldKeys(); await n1.sync();
    eq("a key recorded while something else is missing: the pause is ended as such", [said1(), n1.qw.status().holdKeys.paused], [["pause-keys false"], false]);
    const n2 = await world({ own: {}, fake: hello() }); await n2.sync(); await n2.qw.pauseKeys(true); n2.a.sableOtterSetKeys("off", today.card, today.dictate);
    await n2.kid.send({ emit: { ev: "caps", caps: { ...all, keys: "none" } } }); await until(() => !n2.qw.status().running); await n2.sync();
    const said2 = keysOnly(n2); await n2.qw.pauseKeys(false); await n2.sync();
    eq("... and when a menu was changed and the keys went away during the recording", said2(), ["pause-keys false"]);
    const old = await world({ own: {}, fake: hello({}) }); await old.qw.pauseKeys(true); await old.sync();
    ok(!old.ops().includes("pause-keys"), "a helper without own keys is not asked to pause");
    // KDE with key forwarding off: no modifier can be held, a function key can.
    const none = { ...base, keys: "none", holdKeys: { classes: { function: "taken" }, defaults: null, confirm: false }, setup: [{ id: "kde-forward-modifiers", for: ["keys"], text: "x", run: true }] };
    const k0 = await world({ start: false, own: {}, fake: { hello: { ev: "ready", proto: 1, desktop: "kde", caps: none } } });
    k0.begin(k0.qw.native(k0.native)); await until(() => k0.ops().includes("activate")); await sleep(80); await k0.sync();
    ok(!k0.ops().includes("set-keys") && k0.qw.status().holdKeys.classes.function === "taken", "caps.keys none and no own key: none is sent, own keys can still be set", k0.ops());
    k0.own = { dictate: F8 }; await k0.kid.send({ set: { recheck: { ...none, keys: "modifier" } } });
    await k0.qw.applyHoldKeys();
    ok(await until(() => k0.qw.status().running), "... a function key brings Quick write up", k0.log.slice(-6));
    const k1 = await world({ start: false, own: { dictate: F8 }, fake: { gate: ["set-keys"], hello: { ev: "ready", proto: 1, desktop: "kde", caps: none } } });
    k1.begin(k1.qw.native(k1.native)); await k1.ready();
    await k1.kid.send({ emit: { ev: "caps", caps: { ...none, keys: "modifier" } } }); await k1.kid.send({ release: "set-keys" });
    ok(await until(() => k1.qw.status().running && k1.ops().length > 3), "... also at the start, where caps come before the answer");
    eq("... the HUD's rules are there before it runs", k1.ops().slice(0, 4), ["activate", "set-keys", "hud", "set-keys"]);
    const k2 = await world({ start: false, own: { dictate: F8 }, fake: { hello: { ev: "ready", proto: 1, desktop: "kde", caps: none } } });
    k2.begin(k2.qw.native(k2.native)); await k2.ready(); await sleep(80); await k2.sync();
    eq("... and one that does not help is tried once", sets(k2).length, 1);
    // Its helper dies while a key is recorded, and the recording is cancelled.
    const k3 = await world({ start: false, own: { dictate: F8 }, fake: { hello: { ev: "ready", proto: 1, desktop: "kde", caps: none } } });
    k3.begin(k3.qw.native(k3.native)); await k3.ready(); await k3.qw.pauseKeys(true); k3.kid.send({ exit: 1 });
    await until(() => k3.kids.length === 2 && k3.kid.reqs.some((q) => q.op === "activate")); await sleep(60); await k3.sync();
    const quiet = k3.kid.reqs.some((q) => q.op === "set-keys"); await k3.qw.pauseKeys(false); await k3.sync();
    eq("... the helper dies during a recording that is cancelled: the next one gets the key, not before", [quiet, k3.kid.reqs.filter((q) => q.op === "set-keys").map((q) => q.dictate)], [false, ["f8"]]);
    // Only looked at: nothing is activated for the page.
    const l = await world({ start: false, own: { dictate: F8 }, menus: { dictate: "right-control", talk: "off", card: "right-option" }, fake: hello() });
    eq("Quick write off, nothing known", [l.qw.status().holdKeys.classes, l.kids.length], [null, 0]);
    await l.qw.lookHoldKeys();
    eq("... a passive look tells what is possible, with the menus from the file", [l.qw.status().holdKeys.classes, l.kids.length, l.ops(), role(l, "dictate").key, role(l, "talk").source], [HK.classes, 1, [], "f8", "off"]);
  });

  part("[8] clipboard shapes", async () => {
    const w = await world(), c = w.qw.clipboard(w.electron), png = Buffer.from([137, 80, 78, 71, 0, 255]);
    await c.write([new w.electron.ClipboardItem({ "text/plain": "hi", "text/html": new Blob(["<b>hi</b>"], { type: "text/html" }), "image/png": new Blob([png], { type: "image/png" }), "text/rtf": "{}", [HINT]: new Blob([new Uint32Array(1)]) })]);
    await w.sync();
    const { items, markers } = w.reqs.at(-1);
    eq("write", [items, markers], [[{ mime: "text/plain", text: "hi" }, { mime: "text/html", text: "<b>hi</b>" }, { mime: "image/png", base64: png.toString("base64") }, { mime: "text/rtf", text: "{}" }], ["x-kde-passwordManagerHint"]]);
    const r = await c.read();
    eq("read: one item with all types", [r.length, r[0].types], [1, ["text/plain", "text/html", "image/png", "text/rtf", SAVED]]);
    const b = await r[0].getType("image/png");
    ok(b instanceof Blob && Buffer.from(await b.arrayBuffer()).equals(png), "... an image survives the round trip");
    ok(!!(await threw(() => r[0].getType("text/uri-list"))), "... an absent type rejects");
    eq("has(marker)", [await c.has(HINT), await c.has(MARK)], [true, false]);
    await c.clear();
    eq("clear", await c.read(), []);
    await w.kid.send({ set: { result: { "clip-read": { items: [{ mime: "x-special/weird", text: "?" }] }, "clip-has": {}, "clip-read-text": null } } });
    eq("formats upstream has no use for are not offered, but remembered", (await c.read()).map((i) => i.types), [[SAVED]]);
    ok(!!(await threw(() => c.has(MARK))), "a malformed answer rejects, it is not a no");
    // Upstream's paste into the card has no catch, its insert has.
    eq("card paste with a helper that fails: secret, no text, no items, nothing rejects", [await c.has(HINT), await c.readText()], [true, ""]);
    await w.kid.send({ set: { result: { "clip-read": null } } });
    eq("... no image either", await c.read(), []);
    await w.kid.send({ set: { result: {}, error: { "clip-has": "broken" } } });
    const asked = await c.has(HINT), writes = w.since(); w.a.sableOtterCopy("dictated");
    ok(asked === true && !!(await threw(() => c.readText())), "an insert whose first look failed stops at its read-back");
    await w.sync();
    ok(!writes().some((x) => x.op === "clip-write"), "... before the user's clipboard is touched");
    await w.kid.send({ set: { error: {} } });
    eq("... and the next one works", [await c.has(HINT), (w.a.sableOtterCopy("dictated"), await c.readText())], [false, "dictated"]);
    // What upstream does around a paste, with files on the clipboard.
    const files = [{ mime: "x-special/gnome-copied-files", text: "copy\nfile:///tmp/a" }, { mime: "text/uri-list", text: "file:///tmp/a" }];
    for (const [label, before] of [["files next to text", [{ mime: "text/plain", text: "/tmp/a" }, ...files]], ["files only", files]]) {
      await w.kid.send({ set: { result: {} } });
      w.kid.send({ clip: before }); await w.sync();
      const kept = [];
      for (const i of await c.read()) { const m = {}; for (const t of i.types) m[t] = await i.getType(t); kept.push(new w.electron.ClipboardItem(m)); }
      w.a.sableOtterCopy("dictated"); await c.readText();
      for (let i = 0; i < 2; i++) await c.read(); // the card's Ctrl+V reads in between
      await c.write(kept); await w.sync();
      eq(label + ": put back whole", [w.reqs.at(-1).items, w.reqs.at(-1).markers], [before, []]);
    }
    ok(!w.logged(/tmp\/a/), "... and no file name in the log");
    const part = { items: [{ mime: "text/plain", text: "caption" }], incomplete: true };
    await w.kid.send({ set: { result: { "clip-read": part } } });
    const some = await c.read();
    await w.kid.send({ set: { result: {}, error: { "clip-read": "too large" } } });
    await c.has(HINT); const none = await c.read(); // as an insert does
    eq("read in part, not read at all: what upstream sees", [some[0].types, none[0].types], [["text/plain", SAVED], [SAVED]]);
    const before = w.since();
    await c.write(none); await w.sync();
    eq("nothing could be saved: nothing is written, one line", [before(), w.logged(/not saved whole: nothing to put back/)], [[], 1]);
    await c.write(some); await w.sync();
    eq("saved in part: that part is put back, one line", [before().map((x) => x.items), w.logged(/not saved whole: putting back 1 format/)], [[part.items], 1]);
    await w.kid.send({ set: { result: {}, error: {} } });
    await w.kid.send({ clip: [{ mime: "text/plain", text: "/tmp/a" }, ...files] });
    const kept = await c.read();
    await c.write(kept); await c.write(kept); await w.sync();
    eq("a copy is dropped once it was put back: again gives only the types upstream holds", before().slice(-2).map((x) => x.items && x.items.length), [3, 1]);
    const big = "x".repeat(3 << 20);
    await w.kid.send({ set: { result: { "clip-read-text": { text: big } } } });
    await sleep(60);
    ok((await c.readText()) === big, "a 3 MB answer over many chunks");
  });

  part("[9] HUD window", async () => {
    const w = await world(), options = { title: "Claude", width: 508, height: 590, webPreferences: { sandbox: true } }, from = w.since();
    const win = w.qw.hudWindow(w.electron, options);
    eq("only the title differs", [win.options, options.title], [{ ...options, title: "Claude Quick write" }, "Claude"]);
    let kept = false; win.fire("page-title-updated", { preventDefault: () => { kept = true; } });
    ok(kept, "the page cannot change the title");
    w.a.sableOtterAttachHud(1, w.a.getActiveWindowHandle()); win.showInactive(); win.showInactive(); win.hide();
    await until(() => from().length === 3);
    await w.sync();
    eq("show with its owner, show without one, hide", from().map(({ id, ...r }) => r), [{ op: "hud", action: "show", owner: EDITOR }, { op: "hud", action: "show" }, { op: "hud", action: "hide" }]);
    const gone = await world(), gw = gone.qw.hudWindow(gone.electron, {});
    gone.a.sableOtterStop(); gw.showInactive(); await until(() => gone.logged(/HUD not shown/) === 1);
    ok(gone.logged(/HUD not shown/) === 1 && !gw.calls.includes("showInactive"), "no helper: the HUD is not shown", gw.calls);
    const back = await world({ fake: { gate: ["hud"] }, start: false }), bw = back.qw.hudWindow(back.electron, {}), bh = Number(bw.getNativeWindowHandle().readBigInt64LE(0));
    back.begin(back.qw.native(back.native)); await until(() => back.ops().includes("hud"));
    bw.showInactive(); back.a.focusWindow(bh); await sleep(40);
    eq("a helper on its way: the HUD waits, upstream sees it as up", [bw.calls, bw.isVisible()], [[], true]);
    back.kid.send({ release: "hud" });
    ok(await until(() => back.ops().includes("focus")), "... shown once the rules are there");
    eq("... placed, shown, focused as asked", [back.reqs.filter((x) => x.op === "hud").map((x) => x.action), bw.calls], [["prepare", "show"], ["showInactive", "webContents.focus"]]);
    const cut = await world({ fake: { gate: ["hud"] }, start: false }), cw = cut.qw.hudWindow(cut.electron, {});
    cut.begin(cut.qw.native(cut.native)); await until(() => cut.ops().includes("hud"));
    cw.showInactive(); cw.hide(); cut.kid.send({ release: "hud" }); await cut.ready(); await sleep(40);
    eq("... hidden before that: never shown", cw.calls, ["hide"]);
    const never = await world({ fake: { error: { hud: "denied" } }, start: false }), nw = never.qw.hudWindow(never.electron, {});
    never.begin(never.qw.native(never.native)); nw.showInactive(); await until(() => never.logged(/failed 4 times/) === 1); nw.showInactive(); nw.hide();
    eq("... never ready: never shown", [nw.calls, nw.isVisible()], [["hide"], false]);
    const dies = await world(), dw = dies.qw.hudWindow(dies.electron, {});
    dw.setIgnoreMouseEvents(false); dies.a.sableOtterAttachHud(1, dies.a.getActiveWindowHandle()); dw.showInactive(); await dies.sync();
    dies.kid.send({ exit: 1 });
    ok(await until(() => dies.kids.length === 2 && dies.kid.reqs.some((x) => x.op === "set-keys")), "helper replaced while the HUD is up");
    eq("... the new one places it, before any key, without the old window id", dies.kid.reqs.map((x) => [x.op, x.action, x.owner, x.clicks]).slice(1, 3), [["hud", "prepare", undefined, undefined], ["hud", "show", undefined, true]]);
    const calls = win.calls.slice(), mouse = w.since(), shown = () => mouse().map((r) => [r.action, r.owner, r.clicks]);
    win.setIgnoreMouseEvents(false); w.a.sableOtterAttachHud(1, w.a.getActiveWindowHandle()); win.showInactive(); await until(() => mouse().length >= 1);
    eq("a card with buttons: shown with clicks", shown(), [["show", EDITOR, true]]);
    win.setIgnoreMouseEvents(false); win.setIgnoreMouseEvents(true); win.setIgnoreMouseEvents(true); await until(() => mouse().length >= 2);
    eq("... the buttons go while it is up: told once, same owner, no clicks", shown().slice(1), [["show", EDITOR, undefined]]);
    win.setIgnoreMouseEvents(false); await until(() => mouse().length >= 3);
    eq("... and come back", shown().slice(2), [["show", EDITOR, true]]);
    win.hide(); win.setIgnoreMouseEvents(true); await until(() => mouse().length >= 4); await sleep(30); await w.sync();
    eq("... hidden: nothing to tell", shown().slice(3), [["hide", undefined, undefined]]);
    eq("... upstream's calls reach the window", win.calls.filter((x) => /ignore/.test(x)).length, 6);
    eq("... and the window did it", calls, ["showInactive", "showInactive", "hide"]);
  });

  part("[9b] GNOME: the bar's own process", gnomeHost);

  part("[V] GNOME: what a review found", async () => {
    const URL1 = "claude-ui-generated://quick-write/index.html", HUD_ID = 1099511627776;
    const opened = async (w) => {
      const win = w.qw.hudWindow(w.electron, { width: 508, height: 590, title: "Claude", webPreferences: { preload: "/p.js" } }), ev = [];
      for (const e of ["closed", "focus", "blur"]) win.on(e, () => ev.push(e));
      win.webContents.session.protocol.handle("claude-ui-generated", async () => new Response("<p>", { headers: { "Content-Type": "text/html" } }));
      await win.webContents.loadURL(URL1); return { win, ev };
    };
    block(async () => {
      // The box is drawn again while it is open (a paste, the window's text), then the user clicks the app.
      const w = await world({ bar: {} }), b = await opened(w), h = w.host;
      b.win.showInactive(); w.a.focusWindow(HUD_ID); await until(() => b.ev.includes("focus"));
      w.limits({ FOCUS: 150 }); w.a.focusWindow(HUD_ID); await sleep(30);
      h.js("T.typing.f = false; T.typing.emit('blur')"); await sleep(400);
      eq("a box drawn again and left for the app stays, with its text", [b.ev, b.win.isDestroyed(), w.hosts.length], [["focus", "blur"], false, 1]);
      w.a.sableOtterStop();
    });
    block(async () => {
      // Two inserts: the first one's late question must not take the second one's answer.
      const w = await world({ bar: {} }), c = w.qw.clipboard(w.electron);
      await c.read(); w.a.sableOtterCopy("first"); await c.readText(); w.a.sableOtterCopy("second"); await c.readText();
      await w.kid.send({ clip: [{ mime: "text/plain", text: "second" }] }); // GNOME kept the text without the mark
      eq("our own text is known without its mark, however often it is asked for", [await c.has(MARK), await c.has(MARK)], [true, true]);
      await w.kid.send({ clip: [{ mime: "text/plain", text: "the user's" }] });
      eq("... and another text is not ours", await c.has(MARK), false);
      w.a.sableOtterStop();
    });
    block(async () => {
      // A slow portal: putting the user's clipboard back has the time, and the helper is told.
      const w = await world({ bar: {} }), c = w.qw.clipboard(w.electron), old = await c.read();
      w.a.sableOtterCopy("dictated"); await c.readText();
      await w.kid.send({ set: { delay: { "clip-write": 600 } } }); w.limits({ REQUEST: 250 }); await c.write(old); w.limits({ REQUEST: 15000 });
      eq("a restore says how long it waits, and waits", [w.reqs.filter((r) => r.op === "clip-write").map((r) => r.wait), w.clip[0].text, w.kids.length, w.electron.clipboard.log], [[undefined, 20000], "before", 1, []]);
      await w.kid.send({ set: { delay: {}, result: { "clip-write": { deferred: true } } } });
      const again = await c.read(); w.a.sableOtterCopy("second"); await c.readText();
      eq("... put off until the screen is unlocked counts as done", [await threw(() => c.write(again)), w.electron.clipboard.log], [null, []]);
      w.a.sableOtterStop();
    });
    block(async () => {
      const w = await world({ start: false, bar: { host: { mute: true } }, times: { HOST: 6000 } });
      w.begin(await w.qw.native(w.native)); await until(() => w.hosts.length === 1);
      const now = () => [w.qw.status().offered, w.qw.status().usable, w.qw.status().starting];
      eq("while the bar starts the settings section stays", [await w.qw.available(), ...now()], [true, true, null, "yes"]);
      await until(() => w.hosts.length === 2);
      eq("... and when it does not come at first", [await w.qw.available(), ...now()], [true, true, null, "again"]); w.limits({ HOST: 300 });
      ok(await until(() => /stopped 4 times/.test(w.qw.status().reason)) && w.qw.status().starting === "" && w.qw.status().offered, "... until it is given up, with the reason");
      w.a.sableOtterStop();
    });
    block(async () => {
      // Nobody can say GNOME's version. 46 and 47 have no portal for the keys: our helper refuses.
      const at = (hello, more) => world({ start: false, gnome: null, route: "", env: { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "GNOME" }, globals: { __cuWlrootsBridgeBin: "", __cuGnomeBridgeBin: BRIDGE }, times: { SHELL: 20, BACKOFF: 2 }, fake: { hello }, ...more });
      const no = { ev: "unavailable", reason: "Quick write needs GNOME 48 or newer.", setup: [] }, yes = { ev: "ready", proto: 1, desktop: "gnome", caps: GNOME };
      for (const [label, hello, route, want] of [["it refuses", no, "", "anthropic"], ["it refuses, ours stored", no, "extra", "anthropic"], ["it can serve", yes, "", "extra"], ["Anthropic's stored: not asked", yes, "anthropic", "anthropic"]]) {
        const w = await at(hello, { route }), n = await w.qw.native(w.native), t = w.qw.status();
        eq("no version of GNOME, our helper decides: " + label, [n !== null, t.route, t.upstream, w.kids.length, w.ops().includes("activate")], [want === "extra", want, want === "anthropic", /not asked/.test(label) ? 0 : 1, false]);
      }
    });
    block(async () => {
      // The package was replaced under the running app: its new code may not know the bar.
      const res = join(scratch, "res"); mkdirSync(res); writeFileSync(join(res, "app.asar"), "one");
      const w = await world({ start: false, resources: res, bar: {} }); writeFileSync(join(res, "app.asar"), "another");
      w.begin(await w.qw.native(w.native));
      ok(await until(() => /^Claude was updated while it was running: restart it/.test(w.qw.status().reason)) && w.hosts.length === 0, "app.asar was replaced: no bar is started from it, restart Claude", [w.qw.status().reason, w.hosts.length]);
      w.a.sableOtterStop();
    });
  });

  part("[G] own hold keys on GNOME: one question for all of them", async () => {
    const K = (name, cls, label) => ({ name, cls, label }), F2 = K("f2", "function", "F2");
    const HK = { classes: { function: "taken", chord: "toggle" }, defaults: { dictate: "f8", talk: "f9", card: "f7" }, confirm: true };
    const caps = { ...GNOME, holdKeys: HK }, name = (n) => ({ key: n.toUpperCase(), name: n, hold: !n.includes("+") });
    const have = (d, t = "f9", c = "f7", detail = {}) => ({ bound: ["dictate", "talk", "card"], refused: {}, chosen: { dictate: name(d), talk: name(t), card: name(c) }, detail: { dictate: { cost: "taken" }, talk: { cost: "taken" }, card: { cost: "taken" }, ...detail } });
    const roles3 = ["dictate", "talk", "card"], pending = { bound: [], chosen: {}, refused: Object.fromEntries(roles3.map((r) => [r, "GNOME is asking which keys to use"])), detail: Object.fromEntries(roles3.map((r) => [r, { code: "pending" }])) };
    const mk = async (own, first = have("f8")) => { const w = await world({ own, bar: { caps: { holdKeys: HK } }, fake: { hello: { ev: "ready", proto: 1, desktop: "gnome", caps }, result: { "set-keys": first } } }); await until(() => w.qw.status().bound.length === 3 || w.qw.status().holdKeys.asking); await w.sync(); return w; };
    const done = async (w, keys) => { await w.sync(); await w.kid.send({ emit: { ev: "caps", caps, keys } }); }; // not before its set-keys
    const last = (w) => { const { id, ...r } = w.reqs.filter((q) => q.op === "set-keys").at(-1); return r; };
    const today = { op: "set-keys", talk: "right-control+right-shift", card: "right-option", dictate: "right-control" };
    const w = await mk({});
    eq("no own key: today's requests, GNOME's keys for the page", [Object.keys(w.reqs[0]), last(w), w.qw.status().holdKeys.roles.dictate.key, w.qw.status().holdKeys.roles.dictate.label, w.qw.status().holdKeys.roles.dictate.source, w.stored], [["id", "op"], today, "f8", "F8", "desktop", []]);
    eq("the bar names a key that is held", w.qw.keyHint("talk", "T"), "F9");
    await w.kid.send({ set: { result: { "set-keys": pending } } });
    let how = ""; w.qw.applyHoldKeys({ dictate: "f2" }).then((h) => { how = h; });
    await until(() => w.qw.status().holdKeys.asking);
    eq("Apply: all keys in one request, marked as asked for", last(w), { ...today, dictate: "f2", ask: true });
    eq("... GNOME asks: nothing is over, nothing stored", [how, w.stored], ["", []]);
    w.a.sableOtterSetKeys("right-control+right-shift", "right-option", "right-shift"); await w.sync();
    eq("... a menu that changes meanwhile does not take the wish back", last(w), { ...today, dictate: "f2" });
    const n = w.reqs.length; await w.qw.available(); await w.sync();
    eq("... and nothing asks again behind the window", w.reqs.length, n);
    await done(w, have("f2", "f9", "f3")); await until(() => how);
    eq("confirmed: what GNOME has is stored, also a key typed there for another mode", [how, w.stored, w.qw.status().holdKeys.asking], ["applied", [[{ card: "f3", dictate: "f2" }, HK.defaults]], false]);
    // Same caps, no keys changed: the event still ends the question.
    how = ""; w.stored.length = 0; w.qw.applyHoldKeys({ dictate: "f4" }).then((h) => { how = h; }); await until(() => w.qw.status().holdKeys.asking);
    await done(w, have("f2", "f9", "f3", { dictate: { cost: "taken", code: "declined", wish: "f4", text: "Nothing was changed, GNOME's window was closed." } })); await until(() => how);
    eq("cancelled: the old keys, nothing stored", [how, w.stored, w.qw.status().holdKeys.roles.dictate.key], ["declined", [], "f2"]);
    await w.kid.send({ set: { result: { "set-keys": have("f2", "f9", "f3", { dictate: { cost: "taken", code: "owned", wish: "f1", owner: "GNOME: Help", text: "F1 is taken by GNOME: Help." }, card: { cost: "taken", code: "not-asked", wish: "f6" } }) } } });
    eq("a key that is taken: known at once, no question, nothing stored", [await w.qw.applyHoldKeys({ dictate: "f1", card: "f6" }), w.stored, w.qw.status().holdKeys.roles.dictate.code, w.qw.status().holdKeys.roles.dictate.text], ["refused", [], "owned", "F1 is taken by GNOME: Help."]);
    await w.kid.send({ set: { result: { "set-keys": have("f8", "f9", "f3") } } });
    eq("back to the default: the default itself is sent", [await w.qw.applyHoldKeys({ dictate: "f8" }), last(w).dictate, w.stored.at(-1)[0].dictate], ["applied", "f8", "f8"]);
    await w.kid.send({ set: { result: { "set-keys": pending } } });
    how = ""; w.qw.applyHoldKeys({ dictate: "f2" }).then((h) => { how = h; }); await until(() => w.qw.status().holdKeys.asking); w.kid.send({ exit: 1 });
    ok(await until(() => how === "ended"), "the helper ends under an open question: over, not stored", how);
    // Recorded while Quick write was off: the first question proposes it.
    const f = await mk({ dictate: F2, card: K("right-shift", "right-modifier", "Right Shift") }, pending);
    eq("own keys stored before: in the first question; one GNOME cannot have is left out", [f.reqs[0].keys, last(f)], [{ dictate: "f2" }, { ...today, dictate: "f2" }]);
    await done(f, have("f5", "f9", "f7", { dictate: { cost: "taken", code: "changed", wish: "f2" } })); await until(() => f.qw.status().bound.length === 3);
    eq("... another key typed there counts, and the stored one stays: the page did not ask", [f.stored, f.qw.status().holdKeys.roles.dictate.key], [[], "f5"]);
    // A key stored for another desktop, which GNOME cannot use, is not GNOME's to replace.
    const PAIR = K("right-control+right-shift", "modifier-pair", "Right Ctrl + Right Shift"), o = await mk({ talk: PAIR, card: F2 }, have("f8", "f9", "f2"));
    await o.kid.send({ set: { result: { "set-keys": have("f3", "f5", "f2") } } });
    eq("Apply writes back what was asked for; a stored key GNOME cannot use stays, also when GNOME has another one for that mode", [await o.qw.applyHoldKeys({ dictate: "f3" }), o.stored], ["applied", [[{ dictate: "f3" }, HK.defaults]]]);
    await o.kid.send({ set: { result: { "set-keys": have("f3", "f6", "f2") } } });
    eq("... until the user picks a new key for it", [await o.qw.applyHoldKeys({ talk: "f6" }), o.stored.at(-1)[0]], ["applied", { talk: "f6" }]);
    const o2 = await mk({ dictate: F2, talk: PAIR }, pending);
    await done(o2, have("f4", "f5", "f7", { dictate: { cost: "taken", code: "changed", wish: "f2" }, talk: { cost: "taken", code: "changed" } })); await until(() => o2.qw.status().bound.length === 3);
    eq("... nor does GNOME's first window replace anything", o2.stored, []);
    // A stored key GNOME did not take is no part of a question about another mode.
    await o2.kid.send({ set: { result: { "set-keys": have("f4", "f5", "f3") } } });
    eq("Apply asks for the changed mode alone", [await o2.qw.applyHoldKeys({ card: "f3" }), o2.reqs.filter((q) => q.ask).map((q) => [q.dictate, q.talk, q.card]), o2.stored], ["applied", [["f4", "right-control+right-shift", "f3"]], [[{ card: "f3" }, HK.defaults]]]);
    // GNOME's own shortcuts could not be read, or are being read: the keys are bound.
    const un = { cost: "taken", code: "unchecked", text: "GNOME's own shortcuts could not be checked." }, late = { cost: "taken", code: "pending", wish: "f3" };
    const u = await mk({}, have("f8"));
    await u.kid.send({ set: { result: { "set-keys": have("f8", "f9", "f7", { dictate: late, talk: { cost: "taken", code: "pending" }, card: { cost: "taken", code: "pending" } }) } } });
    how = ""; u.qw.applyHoldKeys({ dictate: "f3" }).then((h) => { how = h; }); await until(() => u.qw.status().holdKeys.roles.dictate.code === "pending"); await u.sync();
    eq("GNOME's settings are being read: the keys work, no window is open, the answer is still to come", [u.qw.status().holdKeys.asking, how, u.stored], [false, "", []]);
    await done(u, have("f3", "f9", "f7", { dictate: un, talk: un, card: un })); await until(() => how);
    eq("... could not be read: applied and stored, with GNOME's sentence", [how, u.stored, u.qw.status().holdKeys.roles.dictate.text], ["applied", [[{ dictate: "f3" }, HK.defaults]], un.text]);
    const t = await mk({ talk: K("ctrl+alt+d", "chord", "Ctrl+Alt+D") }, have("f8", "ctrl+alt+d"));
    eq("a combination is pressed, not held: the bar does not say hold", [t.qw.keyHint("talk", "T"), t.qw.status().holdKeys.roles.talk.label], ["", "CTRL+ALT+D"]);
  });

  part("[K] this module and the real key storage", async () => {
    const GK = { classes: { function: "taken", chord: "toggle" }, defaults: { dictate: "f8", talk: "f9", card: "f7" }, confirm: true }, gcaps = { ...GNOME, holdKeys: GK };
    const key = (n) => ({ key: n.toUpperCase(), name: n, hold: true }), have = (d, t, c) => ({ bound: ["dictate", "talk", "card"], refused: {}, chosen: { dictate: key(d), talk: key(t), card: key(c) }, detail: {} });
    const roles3 = ["dictate", "talk", "card"], pending = { bound: [], chosen: {}, refused: Object.fromEntries(roles3.map((r) => [r, "GNOME is asking which keys to use"])), detail: Object.fromEntries(roles3.map((r) => [r, { code: "pending" }])) };
    const KDE = { dictate: "RightAlt", talk: "RightCtrl+RightShift" }, prefs = { sableOtterCardHold: "right-shift" };
    const gnome = async (holdKeys, first, more) => { const w = await world({ shortcuts: { json: { customShortcuts: { holdKeys } }, prefs, ...more }, bar: { caps: { holdKeys: GK } }, fake: { hello: { ev: "ready", proto: 1, desktop: "gnome", caps: gcaps }, result: { "set-keys": first } } }); await until(() => w.qw.status().bound.length === 3); await w.sync(); return w; };
    const asks = (w) => w.reqs.filter((r) => r.op === "set-keys" && r.ask).map(({ id, op, ask, ...r }) => r);
    const w = await gnome(KDE, have("f8", "f9", "f7"));
    let r = await w.rows();
    eq("GNOME, two keys stored for KDE: the defaults count and the rows say why", [r.dictate.key, /^Hold this key.* Your key Right Alt cannot be used on GNOME, so the default F8 counts here\./.test(r.dictate.note), r.dictate.canReset, r.talk.key, r.card.canReset], ["F8", true, true, "F9", false]);
    await w.kid.send({ set: { result: { "set-keys": pending } } });
    await w.call("hold-bind", "card", "F2"); await w.call("hold-apply");
    ok(await until(async () => asks(w).length === 1 && (await w.hold()).asking), "Type = F2, one Apply: GNOME is asked");
    await w.kid.send({ emit: { ev: "caps", caps: gcaps, keys: have("f8", "f9", "f2") } }); await until(async () => !(await w.hold()).asking);
    eq("... the keys for KDE are still in the file", [(await w.hold()).message.text, w.file()], ["Done.", { ...KDE, card: "F2" }]);
    // GNOME's own shortcuts could not be read in time.
    const text = "GNOME's own shortcuts could not be checked. If this key does nothing, one of them has it.", un = { cost: "taken", code: "unchecked", text };
    const x = await gnome({}, have("f8", "f9", "f7")), late = { ...have("f2", "f9", "f7"), detail: { dictate: un, talk: un, card: un } };
    await x.kid.send({ set: { result: { "set-keys": late } } });
    await x.call("hold-bind", "dictate", "F2"); await x.call("hold-apply"); await until(async () => !(await x.hold()).asking);
    r = await x.rows();
    eq("a key that could not be checked: set, not called done, not called refused", [x.file(), (await x.hold()).message, r.dictate.note.includes(text), r.dictate.error, x.logged(/dictate=f2 -> .*, could not check talk, could not check card, could not check dictate$/)], [{ dictate: "F2" }, { text: "Set, but it could not be checked whether another shortcut has a key. See the rows.", bad: false }, true, "", 1]);
    // The x and Reset all, where nothing has to be asked.
    const a = await w.call("hold-bind", "dictate", "");
    eq("x on a key GNOME cannot use: gone from the file at once, no question", [a.ok, w.file(), asks(w).length, (await w.hold()).dirty, (await w.rows()).dictate.canReset], [true, { talk: KDE.talk, card: "F2" }, 1, false, false]);
    await w.kid.send({ set: { result: { "set-keys": pending } } });
    const all = await w.call("reset"); await until(() => asks(w).length === 2); await w.sync();
    eq("Reset all: what GNOME does not have goes at once, the key it has is asked about", [w.file(), asks(w).at(-1).card, all.said], [{ card: "F2" }, "f7", "Shortcuts cleared. GNOME now asks about the Quick write keys."]);
    await w.kid.send({ emit: { ev: "caps", caps: gcaps, keys: have("f8", "f9", "f7") } }); await until(async () => !(await w.hold()).asking);
    r = await w.rows();
    eq("... confirmed: nothing is stored any more, nothing left to reset", [w.file(), Object.values(r).some((x) => x.canReset)], [{}, false]);
    // GNOME's window was closed without adding the keys: nothing is bound, and no row
    // looks as if it were. The answers are those of the real helper.
    {
      const step = { id: "gnome-bind-keys", for: ["keys"], text: "Add the Quick write keys in the window that GNOME opens.", run: true }, shut = { ...gcaps, keys: "none", setup: [step] }, why = "the keys were not added in GNOME's window";
      const closed = (wish = {}) => ({ bound: [], chosen: {}, refused: Object.fromEntries(roles3.map((q) => [q, why])), detail: Object.fromEntries(roles3.map((q) => [q, { code: "declined", ...(wish[q] && { wish: wish[q], text: "Nothing was changed, GNOME's window was closed." }) }])) });
      const says = (key) => key + " is not set: the keys were not added in GNOME's window. To add them, open the Extra panel in Settings > Desktop app > Quick write and click Run.";
      const start = async (holdKeys, activated) => { const x = await world({ start: false, shortcuts: { json: { customShortcuts: { holdKeys } }, prefs }, bar: { caps: { holdKeys: GK } }, fake: { hello: { ev: "ready", proto: 1, desktop: "gnome", caps: activated ? shut : gcaps }, activated: activated ? shut : null, recheck: activated ? shut : null, result: { "set-keys": activated ? closed({ talk: "f10" }) : pending } } }); x.begin(await x.qw.native(x.native)); return x; };
      const x = await start({ talk: "F10" }); await until(() => x.qw.status().holdKeys.asking);
      await x.kid.send({ set: { recheck: shut, result: { "set-keys": closed({ talk: "f10" }) } } }); await x.kid.send({ emit: { ev: "caps", caps: shut, keys: closed({ talk: "f10" }) } }); await until(() => x.qw.status().usable === false); await x.sync();
      const look = async (y) => { const q = await y.rows(); return roles3.map((n) => [q[n].key, q[n].error, /Apps do not get/.test(q[n].note)]); };
      eq("GNOME's window closed, F10 stored: every row says that its key is not set, and where to go", [await look(x), x.file()], [[["F8", says("F8"), false], ["F10", says("F10"), false], ["F7", says("F7"), false]], { talk: "F10" }]);
      eq("... the reason names it", x.qw.status().reason, why);
      await x.kid.send({ set: { result: { "set-keys": pending } } }); await x.call("hold-bind", "dictate", "F2"); await x.call("hold-apply"); await until(() => asks(x).length === 1); await x.sync();
      await x.kid.send({ set: { result: { "set-keys": closed({ talk: "f10" }) } } }); await x.kid.send({ emit: { ev: "caps", caps: shut, keys: closed({ dictate: "f2", talk: "f10" }) } }); await until(async () => !(await x.hold()).asking); await x.sync();
      eq("... Apply, closed again: the default key is not shown as set either", [await look(x), (await x.hold()).message.text, x.file()], [[["F8", says("F8"), false], ["F10", says("F10"), false], ["F7", says("F7"), false]], "Nothing was changed.", { talk: "F10" }]);
      const z = await start({ talk: "F10" }, true); await until(() => z.qw.status().usable === false && z.ops().includes("activate")); await sleep(60); await z.sync();
      eq("a second start in that state: the same rows, the same reason", [await look(z), z.qw.status().reason, z.logged(/cannot report a held key/)], [[["F8", says("F8"), false], ["F10", says("F10"), false], ["F7", says("F7"), false]], why, 0]);
      const n = await start({}, true); await until(() => n.qw.status().usable === false && n.ops().includes("activate")); await sleep(60); await n.sync();
      eq("... also where the helper gave no word per key", [n.qw.status().holdKeys.roles.dictate.refused, (await look(n))[0]], ["", ["F8", says("F8"), false]]);
      await n.kid.send({ emit: { ev: "caps", caps: gcaps, keys: have("f8", "f9", "f7") } }); await until(() => n.qw.status().bound.length === 3);
      eq("... added after all: the rows are fine", (await look(n))[0], ["F8", "", true]);
    }
    // Only such keys: no question at all.
    const o = await gnome(KDE, have("f8", "f9", "f7")), none = await o.call("reset"); await o.sync();
    eq("Reset all with only such keys: cleared without a question, and said so", [o.file(), asks(o).length, none.said, (await o.hold()).asking], [{}, 0, "Cleared editable custom shortcuts", false]);
    // F10 set on KDE, then a start on GNOME: cancelled in its window, or known to the
    // helper from before and answered without one. Nobody clicked Apply.
    for (const [label, code, now] of [["the user cancels GNOME's window", "declined", have("f8", "f9", "f7")], ["GNOME was asked before, no window", "changed", have("f8", "f9", "f7")]]) {
      const kept = { ...KDE, talk: "F10" }, first = { ...now, detail: { talk: { cost: "taken", code, wish: "f10", text: "x" } } };
      const x = await gnome(kept, code === "declined" ? { ...first, detail: { talk: { code: "pending" } } } : first);
      if (code === "declined") { await x.kid.send({ emit: { ev: "caps", caps: gcaps, keys: first } }); await x.sync(); }
      r = await x.rows();
      eq("a start on GNOME, " + label + ": the key for KDE stays, the row says what counts", [x.file(), r.talk.key, r.talk.note.includes("Your key F10 is not set on GNOME, so F9 counts here. To use it here too, record it again and click Apply."), r.talk.note.includes("Your own key."), r.talk.canReset, r.talk.error], [kept, "F9", true, false, true, ""]);
      eq("... another mode cannot take it", (await x.call("hold-bind", "card", "F10")).error, "F10 is your own key for Speak, saved for your other desktops. Remove it there first.");
      await x.call("hold-bind", "talk", "F10"); eq("... recorded again it waits for Apply", (await x.rows()).talk.draft, true);
      await x.call("hold-bind", "talk", ""); await x.call("hold-bind", "talk", ""); await x.sync();
      eq("... and the x removes it, without a question", [x.file(), asks(x).length], [{ dictate: KDE.dictate }, 0]);
    }
    // The same file on a desktop that can use them.
    const hk = { classes: { "right-modifier": "shared", "left-modifier": "shared", "modifier-pair": "shared", function: "taken" }, defaults: null, confirm: false };
    const kcaps = { keys: "modifier", stray: true, swallow: true, clipboard: true, hud: "managed", window: true, field: true, setup: [], notes: [], holdKeys: hk };
    const kde = (holdKeys, caps, more) => world({ env: { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "KDE", KWIN_PORTAL_BRIDGE_BIN: BRIDGE }, globals: { __cuKwinBridgeBin: BRIDGE }, shortcuts: { json: { customShortcuts: { holdKeys } } }, fake: { hello: { ev: "ready", proto: 1, desktop: "kde", caps } }, ...more });
    const k = await kde({ ...KDE, card: "F2" }, kcaps); await k.sync();
    eq("KDE with that file: all three own keys count", (({ dictate, talk, card }) => [dictate, talk, card])(k.reqs.find((q) => q.op === "set-keys")), ["right-option", "right-control+right-shift", "f2"]);
    // Hyprland, a bind of the user's inside a submap: the helper's own words, quotes and all.
    const place = '"users-sub" in the submap "resize"', taken = 'F8 is already used by your Hyprland configuration (' + place + ")";
    const hy = await world({ env: { SWAYSOCK: "", HYPRLAND_INSTANCE_SIGNATURE: "x" }, shortcuts: { json: { customShortcuts: { holdKeys: { dictate: "F8" } } } }, fake: { hello: { ev: "ready", proto: 1, desktop: "hyprland", caps: kcaps }, result: { "set-keys": { bound: ["talk", "card"], refused: { dictate: taken }, detail: { dictate: { code: "owned", owner: "Hyprland: " + place } } } } } });
    await until(() => hy.qw.status().refused.dictate); r = await hy.rows();
    eq("Hyprland, a key taken inside a submap: the row names the bind and the way out, the key stays stored", [r.dictate.key, r.dictate.error, hy.qw.status().holdKeys.roles.dictate.owner, hy.file(), r.talk.error], ["F8", taken + ". Pick another key.", "Hyprland: " + place, { dictate: "F8" }, ""]);
    // KDE that passes no keys to X11 apps: the default cannot be held, a function key can.
    const off = { ...kcaps, keys: "none", holdKeys: { ...hk, classes: { function: "taken" } }, setup: [{ id: "kde-forward-modifiers", for: ["keys"], text: "Allow it.", run: true }] };
    const n = await kde({}, off, { start: false }); n.begin(n.qw.native(n.native)); await until(() => n.ops().includes("activate")); await n.sync();
    r = await n.rows();
    eq("KDE without key forwarding, no own key: the rows say that the defaults cannot be held, and what does", [r.dictate.key, r.dictate.error, r.dictate.editable, (await n.hold()).line], ["Right Ctrl", "Right Ctrl cannot be held on this desktop the way it is set up. Record a function key such as F8 here, that works, or do the step in Settings > Desktop app > Quick write.", true, "Quick write is off until it has a key that can be held. A function key set here works at once."]);
    await n.kid.send({ set: { recheck: { ...off, keys: "modifier" } } });
    ok((await n.call("hold-bind", "dictate", "F8")).ok && await until(() => n.qw.status().running), "... F8 brings Quick write up");
    r = await n.rows();
    eq("... its row is fine, the others still say so", [r.dictate.key, r.dictate.error, /^Right Ctrl \+ Right Shift cannot be held/.test(r.talk.error), (await n.hold()).line], ["F8", "", true, ""]);
  });

  part("[C] GNOME: the helper that puts the user's clipboard back", clipboardBack);

  part("[R] upstream's own controller", realController);
  for (let i = 0; i < running.length; i++) await running[i]; // a part adds its blocks while it runs
  eq("no helper, in all of this, was asked for anything active before activate", early, []);
}

// ---------------------------------------------------------------- [C]
async function clipboardBack() {
  const text = (t) => [{ mime: "text/plain", text: t }], clips = (w) => w.reqs.filter((r) => /^clip-(write|clear)$/.test(r.op)).map((r) => [r.op, r.items?.[0].text, r.wait]);
  // An insert as upstream does it: what was there, our text, its read-back.
  const insert = async (w, c, t) => { const secret = await c.has(HINT), was = secret ? [] : await c.read(); w.a.sableOtterCopy(t); const e = await threw(() => c.readText()); return { was, e }; };
  // Its end: the mark, then the user's clipboard, or clear() when that was empty.
  const finish = async (c, was) => { const mine = await c.has(MARK); if (mine) await (was.length ? c.write(was) : c.clear()); return mine; };
  block(async () => {
    // `wait` says "the user's own": only what puts that back carries it.
    const w = await world({ bar: {} }), c = w.qw.clipboard(w.electron);
    let i = await insert(w, c, "one"); await finish(c, i.was);
    await w.kid.send({ clip: [] }); i = await insert(w, c, "two"); await finish(c, i.was);
    await c.writeText("copied"); await c.write([new w.electron.ClipboardItem({ "text/plain": "also copied" })]); await w.sync();
    eq("only a restore carries `wait`, clearing after an insert is one, a copy is none", clips(w), [["clip-write", "one", undefined], ["clip-write", "before", 20000], ["clip-write", "two", undefined], ["clip-clear", undefined, 20000], ["clip-write", "copied", undefined], ["clip-write", "also copied", undefined]]);
    const x = await world(), xc = x.qw.clipboard(x.electron); i = await insert(x, xc, "one"); await finish(xc, i.was); await xc.clear(); await x.sync();
    eq("... other desktops: the requests are as ever", clips(x).map((r) => r[2]), [undefined, undefined, undefined]);
  });
  block(async () => {
    // Clearing has the time a restore has.
    const w = await world({ bar: {}, fake: { clip: [] } }), c = w.qw.clipboard(w.electron), i = await insert(w, c, "dictated");
    await w.kid.send({ set: { delay: { "clip-clear": 700 } } }); w.limits({ REQUEST: 250 }); await finish(c, i.was);
    eq("a slow clear is waited for", [w.clip, w.logged(/clip-clear failed/), w.kids.length], [[], 0, 1]);
  });
  for (const [label, clip] of [["the user's clipboard", text("before")], ["an empty clipboard", []]]) block(async () => {
    const w = await world({ bar: {}, fake: { clip, defer: true } }), c = w.qw.clipboard(w.electron), i = await insert(w, c, "dictated");
    eq("deferred, " + label + ": a success, nothing done behind the helper's back, one line in the log", [await threw(() => finish(c, i.was)), w.electron.clipboard.log, w.logged(/puts the user's clipboard back later/)], [null, [], 1]);
  });
  block(async () => {
    // GNOME does not say what is there. The user's copy may be there: it is never cleared.
    const w = await world({ bar: {}, fake: { clip: [] } }), c = w.qw.clipboard(w.electron);
    let i = await insert(w, c, "first"); await finish(c, i.was); // the last insert this helper knows of
    await w.kid.send({ clip: text("the user's") }); await w.kid.send({ set: { unknown: true } });
    const from = w.since(); i = await insert(w, c, "dictated"); await threw(() => finish(c, i.was)); await w.sync();
    eq("every look fails: the copy is refused, and nothing is written or cleared", [/could not be saved first/.test(i.e?.message), from().filter((r) => /^clip-(write|clear)$/.test(r.op)).length], [true, 0]);
    await w.kid.send({ set: { unknown: false } }); i = await insert(w, c, "again");
    eq("... it says so again: the next insert works", [i.e, await finish(c, i.was), (await w.sync(), w.clip)], [null, true, text("the user's")]);
    // Only the read fails: that is not "empty" either.
    await c.has(HINT); await w.kid.send({ set: { error: { "clip-read": "GNOME does not say what is on the clipboard" } } }); const none = await c.read(), then = w.since();
    eq("a read that fails is no empty clipboard", none.map((x) => x.types), [[SAVED]]);
    w.a.sableOtterCopy("dictated"); await c.readText(); await finish(c, none); await w.sync();
    eq("... and the panel says that it was not put back", w.qw.status().error, "What you had copied before the last text could not be read, so it was not put back");
    eq("... so nothing is cleared afterwards", then().filter((r) => /^clip-(write|clear)$/.test(r.op)).map((r) => r.items?.[0].text), ["dictated"]);
  });
  block(async () => {
    // The helper that wrote our text is gone, the next one cannot say what is there.
    const w = await world({ bar: {}, fake: { clip: [] } }), c = w.qw.clipboard(w.electron), i = await insert(w, c, "dictated");
    w.env.QW_FAKE = JSON.stringify({ ...JSON.parse(w.env.QW_FAKE), clip: text("the user's"), unknown: true });
    w.kid.send({ exit: 3 }); await until(() => w.kids.length === 2 && w.kid.reqs.some((r) => r.op === "set-keys"));
    await finish(c, i.was); await w.sync();
    eq("a new helper that cannot say what is there: not cleared", [w.kid.reqs.some((r) => r.op === "clip-clear"), w.logged(/not known whose it is/)], [false, 1]);
  });
  for (const why of ["the permission is gone", "the desktop did not answer in time", "it took too long"]) block(async () => {
    const w = await world({ bar: {} }), c = w.qw.clipboard(w.electron), i = await insert(w, c, "dictated");
    await w.kid.send({ set: { error: { "clip-write": why } } });
    eq("a restore refused (" + why + "): Electron's own clipboard", [await threw(() => finish(c, i.was)), w.electron.clipboard.log, w.kids.length], [null, ["write"], 1]);
  });
  // Why a look failed does not matter, and "nothing, but not whole" is not empty.
  for (const why of ["GNOME does not say what is on the clipboard", "the screen is locked", "GNOME has not given the permission yet", "it took too long", "the desktop did not answer in time", "the portal session ended"]) block(async () => {
    const w = await world({ bar: {}, fake: { clip: [] } }), c = w.qw.clipboard(w.electron); let i = await insert(w, c, "first"); await finish(c, i.was);
    await w.kid.send({ clip: text("the user's") }); await w.kid.send({ set: { error: { "clip-has": why, "clip-read": why, "clip-read-text": why } } });
    const from = w.since(); i = await insert(w, c, "dictated"); await threw(() => finish(c, i.was)); await w.sync();
    eq("a look fails (" + why + "): copy refused, nothing written or cleared", [!!i.e, from().filter((r) => /^clip-(write|clear)$/.test(r.op)).length], [true, 0]);
  });
  block(async () => {
    const w = await world({ bar: {}, fake: { result: { "clip-read": { items: [], incomplete: true } } } }), c = w.qw.clipboard(w.electron), i = await insert(w, c, "dictated"); await finish(c, i.was); await w.sync();
    eq("read without items but not whole: not taken for empty, not cleared, said in the panel", [i.was.map((x) => x.types), clips(w).map((r) => r[1]), /could not be read, so it was not put back/.test(w.qw.status().error)], [[[SAVED]], ["dictated"], true]);
  });
  block(async () => {
    // One clip-* at a time, whoever asks.
    const w = await world({ bar: {}, fake: { delay: { "clip-has": 60, "clip-read": 60, "clip-read-text": 60, "clip-write": 90, "clip-clear": 60 } } }), c = w.qw.clipboard(w.electron), was = await c.read();
    w.a.sableOtterCopy("one"); await Promise.all([c.readText(), c.has(MARK), c.write(was), c.has(HINT), c.read(), c.writeText("x"), c.clear(), c.readText()]); await w.sync();
    eq("eight clipboard calls at once: the helper gets them one after the other, in their order", [w.overlaps, w.ops().filter((o) => /^clip-/.test(o))], [undefined, ["clip-read", "clip-write", "clip-read-text", "clip-has", "clip-write", "clip-has", "clip-read", "clip-write", "clip-clear", "clip-read-text"]]);
  });
  block(async () => {
    // Three crashes of GNOME's portal: `failed`, without a clipboard, until the next hold.
    const w = await world({ bar: {}, times: { AGAIN: 14000 } }), caps = w.qw.status().caps, step = { id: "gnome-allow-paste", for: ["paste", "clipboard"], text: "Let Quick write ask GNOME for the keyboard again, the last try did not work.", run: true };
    const from = w.since(), failed = { ...caps, paste: "failed", clipboard: false, setup: [step] }; await w.kid.send({ emit: { ev: "caps", caps: failed } }); await until(() => w.qw.status().caps.paste === "failed"); await w.sync();
    const s = w.qw.status(); eq("paste failed: the keys stay, the step is there", [s.running, s.usable, s.bound.length, s.caps.setup.map((x) => x.id), from().some((r) => r.op === "set-keys" && r.dictate === "off")], [true, true, 3, ["gnome-allow-paste"], false]);
    w.kid.send({ emit: { ev: "hold", key: "dictate", down: true } }); const look = w.a.sableOtterProbe(); await sleep(60); w.kid.send({ emit: { ev: "caps", caps } });
    eq("... a hold arrives, and the field can be typed into once the helper is ready again", [(await look).verdict, w.events.length], ["ready", 1]);
    eq("... the step is gone and cannot be sent any more", [(await w.qw.runSetup("gnome-allow-paste")).done, w.ops().includes("setup-run")], [false, false]);
    await w.kid.send({ emit: { ev: "caps", caps: failed } }); await until(() => w.qw.status().caps.paste === "failed");
    eq("... while it is listed it can", [(await w.qw.runSetup("gnome-allow-paste")).done, w.ops().includes("setup-run")], [true, true]);
    await w.kid.send({ emit: { ev: "caps", caps: failed } }); await until(() => w.qw.status().caps.paste === "failed"); w.limits({ AGAIN: 300, PROBE: 60000 }); const t = Date.now();
    ok((await w.a.sableOtterProbe()).verdict === "unreadable" && Date.now() - t < 30000, "... and one that stays failed: copy instead, after a moment");
  });
  block(async () => {
    // The question about the permission itself failed: a hold does not cure that. As
    // long as this helper was never ready, `failed` means off, with the step.
    const step = { id: "gnome-allow-paste", for: ["paste", "clipboard"], text: "Let Quick write ask GNOME for the keyboard again, the last try did not work.", run: true }, failed = { ...GNOME, paste: "failed", clipboard: false, setup: [step] };
    const w = await world({ start: false, bar: { caps: { paste: "starting" } }, fake: { activated: failed, recheck: failed } }); w.begin(await w.qw.native(w.native)); await until(() => w.qw.status().usable === false); await w.sync();
    const s = () => { const x = w.qw.status(); return [x.running, x.usable, x.bound.length, x.caps.setup.map((y) => y.id)]; };
    eq("failed before it was ever ready: off, the step is there", [s(), w.ops().includes("set-keys"), await w.qw.available()], [[false, false, 0, ["gnome-allow-paste"]], false, true]);
    w.kid.send({ emit: { ev: "hold", key: "dictate", down: true } }); await w.sync(); eq("... no hold reaches upstream", w.events, []);
    await w.kid.send({ set: { recheck: null } }); await w.kid.send({ emit: { ev: "caps", caps: { ...GNOME } } }); await until(() => w.qw.status().running && w.qw.status().bound.length === 3);
    await w.kid.send({ emit: { ev: "caps", caps: failed } }); await until(() => w.qw.status().caps.paste === "failed"); eq("... once allowed, a later failure keeps the keys", s(), [true, true, 3, ["gnome-allow-paste"]]);
    w.env.QW_FAKE = JSON.stringify({ ...JSON.parse(w.env.QW_FAKE), activated: failed }); w.kid.send({ exit: 1 }); await until(() => w.kids.length === 2 && w.qw.status().usable === false);
    eq("... the next helper has to be ready itself first", s(), [false, false, 0, ["gnome-allow-paste"]]);
    // GNOME's rule only.
    const kde = { keys: "modifier", stray: true, swallow: true, clipboard: true, hud: "managed", window: true, field: true, paste: "ready", setup: [], notes: [] };
    const k = await world({ env: { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "KDE" }, globals: { __cuWlrootsBridgeBin: undefined, __cuKwinBridgeBin: BRIDGE }, fake: { hello: { ev: "ready", proto: 1, desktop: "kde", caps: kde } } }); await until(() => k.qw.status().running);
    await k.kid.send({ emit: { ev: "caps", caps: { ...kde, paste: "failed", clipboard: false } } }); await until(() => !k.qw.status().running);
    eq("KDE without a clipboard: off, also after it was ready", [k.qw.status().running, k.qw.status().usable], [false, false]);
  });
  block(async () => {
    // What queues behind a paste says nothing about the helper.
    const w = await world({ bar: {}, times: { PROBE: 150 } }); await w.kid.send({ set: { gate: ["paste"], silent: ["probe"] } });
    const p = w.a.sableOtterPaste(w.a.getActiveWindowHandle()); for (let n = 0; n < 5; n++) await w.a.sableOtterProbe();
    w.kid.send({ release: "paste" }); eq("five looks time out behind a paste: the helper stays, the paste counts", [w.kids.length, await p], [1, true]);
  });
  block(async () => {
    // The helper's own word that it could not be put back.
    const w = await world({ bar: {} }), lost = "The clipboard from before the last text could not be put back."; w.kid.send({ emit: { ev: "error", msg: lost } });
    ok(await until(() => w.qw.status().error === lost) && w.logged(/reports: The clipboard from before the last text could not be put back\.$/) === 1 && w.qw.status().running, "the clipboard could not be put back: in the log, for the panel, nothing stops");
  });
  block(async () => {
    // A restore that takes its time holds up what the helper does one after the other.
    const w = await world({ bar: {}, times: { IDLE: 250 } }), c = w.qw.clipboard(w.electron), i = await insert(w, c, "dictated");
    await w.kid.send({ set: { busy: 3000, silent: ["swallow-off"] } }); const back = finish(c, i.was); await until(() => clips(w).length === 2); w.limits({ REQUEST: 300, PROBE: 200, SLOW: 300 });
    const seen = []; for (let n = 0; n < 5; n++) seen.push((await w.a.sableOtterProbe()).verdict);
    eq("five requests time out behind a restore: the helper is not killed", [seen, w.kids.length, w.kid.closed], [Array(5).fill("unreadable"), 1, false]);
    w.limits({ REQUEST: 15000, PROBE: 15000, SLOW: 20000 }); await w.kid.send({ set: { silent: [] } }); await back; await w.sync();
    eq("... and it puts the clipboard back", [w.clip, w.logged(/unanswered|stopped answering/), w.kids.length], [text("before"), 0, 1]);
  });
  block(async () => {
    // The microphone is open during a hold: that limit holds behind a restore as well.
    const w = await world({ bar: {}, times: { CLIPWAIT: 60000, GRACE: 200, KILL: 200, RESTORE: 300 } }), c = w.qw.clipboard(w.electron), i = await insert(w, c, "dictated");
    await w.kid.send({ set: { silent: ["clip-write", "swallow-off", "swallow"] } }); const back = finish(c, i.was); await until(() => clips(w).length === 2);
    const t = Date.now(); w.limits({ BEAT: 400 }); w.kid.send({ emit: { ev: "hold", key: "dictate", down: true } });
    ok(await until(() => w.events.length === 3), "a helper that hangs in a restore during a hold: the hold ends at the first missed beat, not after the restore's time", [w.events, Date.now() - t]);
    eq("... cancelled, and the next helper puts the clipboard back", [w.events.slice(1), (await back, await w.sync(), w.clip)], [[{ kind: "stray" }, { kind: "hold", key: "dictate", down: false }], text("before")]);
  });
  block(async () => {
    // The user copied something: that insert has no end of ours. The next one is refused.
    const w = await world({ bar: {}, fake: { clip: [] } }), c = w.qw.clipboard(w.electron); let i = await insert(w, c, "first");
    await w.kid.send({ clip: text("the user's") }); eq("not ours any more", await finish(c, i.was), false);
    await w.kid.send({ set: { unknown: true } }); const from = w.since(); i = await insert(w, c, "second"); await threw(() => finish(c, i.was)); await w.sync();
    eq("... a refused copy after that clears nothing", from().filter((r) => /^clip-(write|clear)$/.test(r.op)).length, 0);
  });
  block(async () => {
    // One that still has the user's clipboard gets longer: the next helper waits for its end.
    const w = await world({ bar: {}, times: { GRACE: 200, KILL: 200, RESTORE: 2500 }, fake: { defer: true, ignoreQuit: true, ignoreTerm: true } }), c = w.qw.clipboard(w.electron), i = await insert(w, c, "dictated"), old = w.kid;
    await finish(c, i.was); w.kid.send({ raw: "garbage\n" }); await until(() => w.kids.length === 2);
    eq("a broken helper with a deferred restore: never two at a time", old.closed, true);
  });
  block(async () => {
    const w = await world({ bar: {}, times: { RESTORE: 1500 }, fake: { defer: true } }), c = w.qw.clipboard(w.electron), t = Date.now(), i = await insert(w, c, "dictated");
    await finish(c, i.was); w.a.sableOtterStop(); await until(() => w.ops().includes("deactivate"));
    ok(Date.now() - t >= 1500, "turned off right after a deferred restore: the helper stays active a little for it", Date.now() - t);
  });
  block(async () => {
    // One that never answers is given up after its own time, not before.
    const w = await world({ bar: {}, times: { CLIPWAIT: 1500, GRACE: 300, KILL: 300, RESTORE: 600 } }), c = w.qw.clipboard(w.electron), i = await insert(w, c, "dictated");
    await w.kid.send({ set: { silent: ["clip-write"] } }); w.limits({ REQUEST: 1000 }); const t = Date.now(), back = finish(c, i.was); await until(() => clips(w).length === 2); w.limits({ REQUEST: 15000, CLIPWAIT: 20000 }); await back;
    ok(w.kids.length === 2 && Date.now() - t >= 1500, "a restore nobody answers: the next helper does it, after the time it was given", [w.kids.length, Date.now() - t]);
    eq("... with what the user had", [lastClip(w).op, lastClip(w).items], ["clip-write", text("before")]);
  });
  // It ends while it still has the user's clipboard: time to put it back, then the kill.
  for (const [label, leave, deaf] of [["app quit", (w) => w.app["will-quit"]()], ["Quick write turned off", (w) => w.a.sableOtterStop()], ["app quit, a helper that does not end", (w) => w.app["will-quit"](), true]]) block(async () => {
    const w = await world({ bar: {}, times: { GRACE: 200, KILL: 200, RESTORE: deaf ? 2500 : 5000, LINGER: 50 }, fake: { defer: true, quitMs: 1200, ignoreQuit: !!deaf, ignoreTerm: !!deaf } }), c = w.qw.clipboard(w.electron), i = await insert(w, c, "dictated");
    await finish(c, i.was); leave(w); await until(() => w.kid.closed && !existsSync("/proc/" + w.kid.pid));
    if (deaf) ok(!existsSync("/proc/" + w.kid.pid) && w.reap === Math.ceil(2700 / 200), label + ": killed after a few seconds", [w.kid.closed, w.reap]); // RESTORE + KILL, in rounds of 0.2 s
    else eq(label + " with a deferred restore: done before the helper ends, no signal", [w.late, w.kid.ends], [text("before"), ["clean"]]);
  });
  for (const [label, fake, wait] of [["not answered yet", { hang: true }, false], ["answered a moment ago", {}, true]]) for (const [how, leave] of [["app quit", (w) => w.app["will-quit"]()], ["the helper is replaced", (w) => w.kid.send({ raw: "garbage\n" })]]) block(async () => {
    const w = await world({ bar: {}, times: { GRACE: 200, KILL: 200, RESTORE: 5000 }, fake: { ...fake, quitMs: 1200 } }), c = w.qw.clipboard(w.electron), i = await insert(w, c, "dictated"), old = w.kid;
    const back = finish(c, i.was).catch(() => {}); if (wait) await back; else await until(() => clips(w).length === 2);
    await sleep(30); leave(w); await until(() => old.closed && !existsSync("/proc/" + old.pid));
    eq(how + " with a restore " + label + ": the helper has its time", [old.ends, w.late], [["clean"], wait ? undefined : text("before")]);
  });
  block(async () => {
    // ... and at once when there is nothing of the user's left to do.
    const w = await world({ bar: {}, times: { GRACE: 200, KILL: 200, RESTORE: 9000, SETTLED: 1 }, fake: { ignoreQuit: true, ignoreTerm: true } }), c = w.qw.clipboard(w.electron), i = await insert(w, c, "dictated");
    await finish(c, i.was); await sleep(5); w.app["will-quit"](); ok(await until(() => !existsSync("/proc/" + w.kid.pid)) && w.reap === 400 / 200, "a clipboard that is back needs no longer wait", w.reap); // GRACE + KILL
  });
}

// ---------------------------------------------------------------- [9b]
async function gnomeHost() {
  const options = { title: "Claude", width: 508, height: 590, webPreferences: { preload: "/app/p.js", sandbox: true } }, URL1 = "claude-ui-generated://page/so-hud/1";
  const hudDirs = () => readdirSync(barDir()).filter((f) => f.startsWith("cdb-qw-hud-"));
  const bar = (w) => { const win = w.qw.hudWindow(w.electron, options), out = { win, ev: [] }; for (const e of ["closed", "focus", "blur"]) win.on(e, () => out.ev.push(e)); win.webContents.on("render-process-gone", (e, d) => { out.ev.push("gone " + d.reason); win.destroy(); }); win.webContents.once("destroyed", () => out.ev.push("destroyed")); return out; };
  const opened = async (w) => { const b = bar(w); b.win.webContents.session.protocol.handle("claude-ui-generated", async (r) => new Response("<p>" + r.url, { headers: { "Content-Type": "text/html" } })); await b.win.webContents.loadURL(URL1); return b; };
  const HUD_ID = 1099511627776;
  const passive = (h) => h.acts.filter((a) => /^(typing|passive)$/.test(a[0]) && /show|hide|focus/.test(a[1])).map((a) => a[0] + " " + a[1]);
  block(async () => {
    const w = await world({ start: false, bar: {} });
    eq("Settings asks: offered, only looked at", [await w.qw.available(), w.ops().includes("activate"), w.hosts.length, hudDirs()], [true, false, 0, []]);
    w.qw.native(w.native);
    ok(await until(() => w.kid.closed) && w.hosts.length === 0, "... and no bar process while Quick write is off");
    const s = await world({ start: false, bar: { caps: { setup: [{ id: "gnome-allow-paste", for: ["paste"], text: "Allow it.", run: true }] } } });
    await s.qw.available();
    eq("a setup step alone starts none either", [(await s.qw.runSetup("gnome-allow-paste")).done, s.hosts.length, s.ops().includes("hud")], [true, 0, false]);
  });
  block(async () => {
    const w = await world({ bar: { switches: { "no-sandbox": "", "use-angle": "gl", "remote-debugging-port": "1" } }, fake: { result: { "set-keys": { bound: ["dictate", "card"], refused: { talk: "no key is set in GNOME Settings" }, chosen: { dictate: { key: "F8", hold: true }, card: { key: "Ctrl+Alt+Q", hold: false }, talk: { key: "F9", hold: true } } } } } });
    const i = w.host.info;
    eq("on: activate, the bar process, its pid to the helper, then the keys", w.reqs.slice(0, 3).map(({ id, ...r }) => r), [{ op: "activate" }, { op: "hud", action: "prepare", pid: i.pid }, { op: "set-keys", talk: "right-control+right-shift", card: "right-option", dictate: "right-control" }]);
    eq("... this very binary on X11, away from the Wayland display", [i.argv.includes("--ozone-platform=x11"), i.env.wayland, i.env.display, i.env.gdk, i.argv.some((a) => /asar/.test(a))], [true, undefined, ":9", "x11", false]);
    eq("... with a private directory", [hudDirs().length, i.argv.includes("--user-data-dir=" + join(barDir(), hudDirs()[0]))], [1, true]);
    eq("... our sandbox and drawing switches, no other", i.argv.filter((a) => /sandbox|angle|debug/.test(a)), ["--no-sandbox", "--use-angle=gl"]);
    // Nobody has asked for a window yet: bar(w) below does.
    ok(await w.host.sync() && w.host.did("menu", null) && w.host.did("scheme", "claude-ui-generated") && !w.host.did("new", "passive"), "... no menu, upstream's page scheme, no window yet");
    ok(await until(() => w.qw.status().bound.length === 2), "keys bound");
    eq("the keys picked in GNOME, for the settings page", w.qw.status().chosen, { dictate: { key: "F8", hold: true }, card: { key: "Ctrl+Alt+Q", hold: false } });
    const b = bar(w), win = b.win, wc = win.webContents, h = w.host, id = Number(win.getNativeWindowHandle().readBigInt64LE(0));
    const got = [];
    wc.ipc.handle("ch_submit", async (e, ...a) => { got.push([e.senderFrame.url, e.senderFrame.parent, e.senderFrame.top === e.senderFrame, e.senderFrame.origin, e.sender === wc, e.processId === e.senderFrame.processId && e.frameId === e.senderFrame.routingId, ...a]); if (a[0] === "bad") throw new Error("no"); return { ok: 1 }; });
    ok(!wc.session.protocol.isProtocolHandled("claude-ui-generated"), "page scheme not handled yet");
    wc.session.protocol.handle("claude-ui-generated", async (r) => new Response("<p>" + r.url, { headers: { "Content-Type": "text/html" } }));
    await wc.loadURL(URL1);
    ok(h.did("page", "loaded", 200, "<p>" + URL1) && h.did("view", { preload: "/app/p.js", sandbox: true }), "upstream's page is served from the app, sandboxed, with its preload");
    w.electron.nativeTheme.shouldUseDarkColors = false; w.themed(); await h.when("theme", "light");
    eq("dark or light as Claude is, also when that changes", h.acts.filter((a) => a[0] === "theme").map((a) => a[1]), ["dark", "light"]);
    eq("the key names on cards are hidden", h.acts.filter((a) => a[1] === "css").map((a) => a[2]), [":root:not([data-cdb-keys]) :is(.foot>.cap,.taps){display:none!important}"]);
    w.host.js('T.call("ch_submit",["héllo",new Uint8Array([1,2])])'); await h.when("answer", "ch_submit");
    eq("a call of the page arrives with its sender, the answer goes back", [got[0].slice(0, 7), [...got[0][7]], h.did("answer", "ch_submit", { ok: 1 })], [["claude-ui-generated://page/so-hud/x", null, true, "claude-ui-generated://page", true, true, "héllo"], [1, 2], true]);
    w.host.js('T.call("ch_submit",["bad"])'); ok(await h.when("refused", "ch_submit", "no"), "... an error too");
    const n = got.length;
    w.host.js('T.call("ch_submit",["x"],{parent:{}})'); w.host.js('T.call("ch_submit",["x"],{routingId:9})');
    ok(await until(() => h.acts.filter((a) => a[0] === "refused" && /not the Quick write page/.test(a[2])).length === 2) && got.length === n, "... another frame is refused in the bar process");
    wc.send("render", { line: "hi" }, new Uint8Array([3])); win.setBounds({ x: 5, y: 6, width: 508, height: 590 }); win.setShape([{ x: 0, y: 0, width: 1, height: 1 }]); win.setIgnoreMouseEvents(true); win.showInactive();
    eq("visible at once for upstream", win.isVisible(), true);
    ok(await h.when("passive", "showInactive"), "the bar is shown without the keyboard");
    eq("... after its content, placed by its own screen", [h.acts.findIndex((a) => a[1] === "send") < h.acts.findIndex((a) => a[1] === "showInactive"), h.did("passive", "bounds", 546, 410, 508, 590)], [true, true]);
    eq("... never the window that can take it", [h.did("new", "typing"), win.isFocused()], [false, false]);
    let mark = h.acts.length;
    win.setIgnoreMouseEvents(false); await h.when("passive", "ignore", false); await until(() => h.acts.length >= mark + 3);
    eq("a card: takes clicks, moved by a pixel and back", h.acts.slice(mark), [["passive", "ignore", false], ["passive", "bounds", 547, 410, 508, 590], ["passive", "bounds", 546, 410, 508, 590]]);
    // upstream: show with focus
    win.showInactive(); w.a.focusWindow(id); wc.focus();
    ok(await until(() => win.isFocused()), "the box for a typed request gets the keyboard");
    eq("... in the other window, same page", passive(h).slice(-3), ["typing show", "passive hide", "typing focus"]);
    eq("... is ours for upstream", [w.a.getActiveWindowHandle(), b.ev], [id, ["focus"]]);
    ok(!w.ops().includes("focus"), "... GNOME's helper is not asked for the impossible");
    const target = EDITOR, seen = await w.a.sableOtterProbe();
    w.kid.send({ set: { probe: { hwnd: HUD, pid: i.pid, verdict: "own_process" } } }); await w.sync();
    const p = await w.a.sableOtterProbe();
    eq("a look while the box has the keyboard: the app it was opened for, not typed into", [p.verdict, p.hwnd, p.pid, p.bundleId, p.takesText, p.elementId], ["unreadable", seen.hwnd, seen.pid, seen.bundleId, false, ""]);
    w.kid.send({ set: { probe: {} } }); await w.sync();
    mark = passive(h).length;
    w.a.focusWindow(seen.hwnd); win.showInactive(); await until(() => passive(h).length >= mark + 2);
    eq("the keyboard goes back, the card stays", [passive(h).slice(mark), win.isVisible()], [["passive showInactive", "typing hide"], true]);
    ok(await until(() => b.ev.at(-1) === "blur"), "... upstream hears of it");
    w.a.focusWindow(id); await until(() => win.isFocused()); mark = passive(h).length;
    w.a.focusWindow(seen.hwnd); win.hide(); win.setShape([]); await until(() => passive(h).length > mark); await sleep(30);
    eq("closing the box: hidden in one go, nothing flashes", passive(h).slice(mark), ["typing hide"]);
    // Claude's own window in front, which GNOME's helper may not see.
    w.front = { id: 4, isDestroyed: () => false, focus() {} };
    const own = await w.a.sableOtterProbe();
    eq("Claude's own window: from Electron", [own.verdict, own.pid], ["own_process", process.pid]);
    const before = w.ops().filter((o) => o === "paste").length;
    eq("... nothing is pasted into it", [await w.a.sableOtterPaste(seen.hwnd), w.ops().filter((o) => o === "paste").length], [false, before]);
    w.front = null;
    eq("... it is again when the app is in front", await w.a.sableOtterPaste(w.a.getActiveWindowHandle()), true);
    // The process dies under a visible card.
    win.showInactive(); w.host.js("process.kill(process.pid,'SIGKILL')");
    ok(await until(() => b.ev.includes("closed")), "the bar process dies: upstream's window is gone");
    eq("... as a crash, then closed, once", b.ev.slice(-3), ["gone host", "destroyed", "closed"]);
    eq("... calls after that do nothing", [win.isDestroyed(), win.isVisible(), (win.showInactive(), win.hide(), wc.send("x"), win.destroy())], [true, false, undefined]);
    ok(await until(() => w.hosts.length === 2 && w.reqs.filter((r) => r.action === "prepare").at(-1).pid === w.host.info?.pid), "... a new one is started, the helper learns its pid");
    ok(w.kids.length === 1 && w.qw.status().running, "... the keys were never off");
    const b2 = await opened(w); b2.win.showInactive();
    ok(await w.host.when("passive", "showInactive"), "... and shows the next bar");
    const second = w.host;
    w.a.sableOtterStop();
    ok(await until(() => second.closed) && b2.ev.includes("closed"), "turned off: the bar process ends");
    ok(await until(() => hudDirs().length === 0), "... and leaves no directory", hudDirs());
    ok(await until(() => w.ops().includes("deactivate")) && w.hosts.length === 2, "... no new one");
  });
  block(async () => {
    const w = await world({ bar: {} }), b = bar(w); b.win.webContents.session.protocol.handle("claude-ui-generated", () => new Promise(() => {}));
    const late = b.win.webContents.loadURL(URL1).then(() => "loaded", (e) => e.message);
    await w.host.when("new", "passive"); w.host.js("process.exit(0)");
    ok(/bar ended|not there|closed/.test(await late), "dies while loading: the load fails, upstream is not left waiting", await late);
    w.a.sableOtterStop(); await until(() => hudDirs().length === 0);
    const before = hudDirs(), q = await world({ bar: {} }), mine = hudDirs().filter((d) => !before.includes(d)); q.app["will-quit"]();
    ok(await until(() => q.host.closed), "app quit ends it");
    ok(mine.length === 1 && (await until(() => !hudDirs().includes(mine[0]))), "... and its directory, written once more at its end", hudDirs());
  });
  block(async () => {
    // The app killed: only something outside of it can clean up. The module in a
    // process of its own, against this world's helper and bar.
    const w = await world({ start: false, bar: {} }), old = hudDirs(), main = join(scratch, "app.cjs");
    writeFileSync(main, `const e = { app: { whenReady: () => Promise.resolve(), on() {} } }; globalThis.__cdbDiag = () => {}; globalThis.__cuGnomeBridgeBin = ${JSON.stringify(BRIDGE)};
      new Function("require", "process", ${JSON.stringify(source)})((n) => (n === "electron" ? e : n === "@ant/claude-native" ? { sableOtterGnomeVersion: async () => "51.0" } : require(n)), new Proxy(process, { get: (t, k) => (k === "execPath" ? ${JSON.stringify(APP)} : typeof t[k] === "function" ? t[k].bind(t) : t[k]) }));
      Promise.resolve(globalThis.__cdbQuickWrite.native({ watchVoiceoverStart() {} })).then((n) => { n.sableOtterStart(() => {}); n.sableOtterSetKeys("right-control", "off", "off"); }); setInterval(() => {}, 1000);`);
    const p = spawn(process.execPath, [main], { env: w.env, stdio: "inherit" });
    ok(await until(() => w.host?.did("menu", null) && w.ops().includes("set-keys")) && hudDirs().length === old.length + 1, "an app of its own with its bar");
    p.kill("SIGKILL");
    ok(await until(() => w.host.closed), "the app is killed: the bar ends");
    ok(await until(() => hudDirs().every((d) => old.includes(d))), "... and leaves no directory", hudDirs());
  });
  block(async () => {
    // Left over from a crash that took the cleaning shell too.
    const ns = readlinkSync("/proc/self/ns/pid").replace(/\D/g, ""), stat = readFileSync("/proc/self/stat", "latin1"), born = stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19];
    const make = (n) => { mkdirSync(join(barDir(), n)); return n; };
    const dead = make("cdb-qw-hud-" + ns + "-999999999-5-aaaaaa"), reused = make("cdb-qw-hud-" + ns + "-" + process.pid + "-1-bbbbbb"), lives = make("cdb-qw-hud-" + ns + "-" + process.pid + "-" + born + "-cccccc"), other = make("cdb-qw-hud-1-999999999-5-dddddd"), link = "cdb-qw-hud-" + ns + "-999999999-6-eeeeee";
    symlinkSync(scratch, join(barDir(), link));
    const w = await world({ bar: {} });
    ok(await until(() => !hudDirs().includes(dead) && !hudDirs().includes(reused)), "a start removes what a dead app left, also under a number used again");
    eq("... not one of an app that runs, of another container, or a link", [lives, other, link].map((d) => hudDirs().includes(d)), [true, true, true]);
    [lives, other].forEach((d) => rmSync(join(barDir(), d), { recursive: true })); rmSync(join(barDir(), link));
    w.a.sableOtterStop();
  });
  block(async () => {
    // No use for a bar any more: it ends.
    const w = await world({ bar: {}, fake: { dieOn: "swallow" } }), b = await opened(w), h = w.host;
    b.win.showInactive(); await h.when("passive", "showInactive");
    for (let n = 1; n <= 4; n++) { w.a.sableOtterSwallow(["escape"]); if (n < 4) await until(() => w.kids.length > n || w.qw.status().failed); } // it is told again at every start, so it may end faster than it is asked
    ok(await until(() => w.qw.status().failed), "the helper is given up");
    await sleep(60); eq("... a card on the screen stays", [h.closed, b.win.isVisible()], [false, true]);
    b.win.hide();
    ok(await until(() => h.closed) && b.ev.includes("closed"), "... and with it gone the bar process ends");
    await sleep(700); eq("... no new one", w.hosts.length, 1);
    const l = await world({ bar: {} }); await l.kid.send({ emit: { ev: "caps", caps: { ...GNOME, keys: "none" } } });
    ok(await until(() => l.host.closed), "no keys any more: the bar process ends");
    l.kid.send({ emit: { ev: "caps", caps: GNOME } });
    ok(await until(() => l.hosts.length === 2 && l.qw.status().running), "... they are back: so is the bar");
    const u = await world({ bar: {} }); u.env.QW_FAKE = JSON.stringify({ hello: { ev: "unavailable", reason: "Gone.", setup: [] } }); await u.kid.send({ exit: 1 });
    ok(await until(() => u.host.closed), "the next helper cannot serve the desktop: the bar process ends");
    [l, u].forEach((x) => x.a.sableOtterStop());
  });
  block(async () => {
    const w = await world({ start: false, bar: { host: { v8: 99 } } });
    w.begin(w.qw.native(w.native));
    ok(await until(() => /^Claude was updated while it was running: restart it/.test(w.qw.status().reason)), "a bar of a newer build, whose messages cannot be read: restart Claude", w.qw.status().reason);
    eq("... said at the first try", w.hosts.length, 1);
    const f = await world({ bar: {}, times: { IDLE: 150 } }), fh = f.host, fb = await opened(f);
    fb.win.showInactive(); await sleep(700); eq("a bar that answers is left alone", f.hosts.length, 1);
    process.kill(fh.info.pid, "SIGSTOP"); f.limits({ SLOW: 400 }); await until(() => fb.ev.includes("closed")); f.limits({ SLOW: 20000 });
    ok(await until(() => fb.ev.includes("closed") && f.hosts.length === 2 && f.logged(/bar: ended \(stopped answering\)/) === 1), "a bar that hangs is replaced");
    process.kill(fh.info.pid, "SIGKILL");
    f.a.sableOtterStop();
  });
  block(async () => {
    const w = await world({ bar: { host: { nofocus: true } }, times: { FOCUS: 60 } }), b = await opened(w), id = Number(b.win.getNativeWindowHandle().readBigInt64LE(0));
    b.win.showInactive(); w.a.focusWindow(id);
    ok(await until(() => b.ev.includes("closed")), "GNOME does not give the keyboard: the box is closed", b.ev);
    eq("... through upstream's own way out", b.ev.slice(0, 3), ["gone focus", "destroyed", "closed"]);
    ok(await until(() => w.hosts.length === 2 && w.logged(/bar: ready/) === 2) && w.qw.status().running, "... Dictate goes on with a new one");
  });
  block(async () => {
    // Scaling is Chromium's: it reads what GNOME tells X11 programs, as every other
    // X11 app does. A factor of ours made the bar half as large at 200 %.
    const w = await world({ bar: { host: { width: 3200 } } }), b = await opened(w);
    ok(!w.host.info.argv.some((a) => /scale-factor/.test(a)), "the bar's process is told no scale");
    b.win.showInactive(); await w.host.when("passive", "showInactive");
    ok(w.host.did("passive", "bounds", 1346, 410, 508, 590), "... it stands in the middle of the screen it sees", w.host.acts.filter((a) => a[1] === "bounds"));
    w.host.js("B.width = 1600; T.screen.emit('display-metrics-changed')");
    ok(await w.host.when("passive", "bounds", 546, 410, 508, 590), "the screen changes: placed again");
    await sleep(60); eq("... by the same process", [w.hosts.length, w.host.closed], [1, false]);
    w.a.sableOtterStop();
  });
  block(async () => {
    // A card that asks something: Enter, Escape and Tab are its own.
    const w = await world({ bar: {} }), b = await opened(w), h = w.host, target = w.a.getActiveWindowHandle();
    const card = (more = {}) => ({ buttons: ["Replace"], keys: [{ cap: "Esc" }], bodyKind: "draft", ...more }), seen = () => w.events.filter((e) => e.kind === "swallowed").map((e) => e.vk + (e.down ? " down" : " up"));
    ok(await h.when("page", "world", 1394), "the page gets a script world of ours for that");
    w.a.sableOtterSwallow(["escape", "return", "tab"]); b.win.webContents.send("render", card({ buttons: [], keys: [{ cap: "Esc", icon: "stop" }] })); b.win.showInactive();
    await h.when("passive", "showInactive"); await sleep(30);
    eq("while Claude writes: nothing to confirm, the app keeps the keyboard", h.did("new", "typing"), false);
    b.win.webContents.send("render", card()); b.win.showInactive();
    ok(await until(() => h.did("typing", "focus")), "a card with a button, Enter taken: it gets the keyboard");
    eq("... at once: shown, the other hidden, then the focus", passive(h).slice(-3), ["typing show", "passive hide", "typing focus"]);
    eq("... to upstream it is as unfocused as on X11", [b.win.isFocused(), b.ev], [false, []]);
    ok(await h.when("page", "deaf", true) && await h.when("page", "names", true), "... the page hears no key, and the key names are shown");
    h.js('T.key("Enter","keyDown"); T.key("Enter","keyDown",{isAutoRepeat:true}); T.key("Enter","keyDown",{isAutoRepeat:true}); T.key("Enter","keyUp"); T.key("a","keyDown"); T.key("a","keyUp"); T.key("PageUp","keyDown")');
    ok(await h.when("key", "PageUp", "keyDown")); await until(() => seen().length === 2);
    eq("Enter: pressed and released once, also when held; other keys are not reported", seen(), ["return down", "return up"]);
    eq("... Chromium is not stopped from telling of the release", h.acts.filter((a) => a[0] === "key" && a[3] !== false), []);
    w.events.length = 0;
    // The box before it was closed by Enter: its release went to the app.
    h.js('T.key("Enter","keyDown",{isAutoRepeat:true}); T.key("Enter","keyUp")'); await until(() => seen().length === 2);
    eq("a press that Chromium takes for a repeat", seen(), ["return down", "return up"]);
    w.events.length = 0;
    h.js('for (let i = 0; i < 4; i++) T.key("Enter","keyDown",{isAutoRepeat:true}); T.key("Enter","keyUp"); T.key("Escape","keyDown"); T.key("Escape","keyUp")'); await until(() => seen().length === 2);
    eq("... a key held since before the card is not one", seen(), ["escape down", "escape up"]);
    w.a.sableOtterSwallow(["escape", "return", "ctrl-return", "tab", "page"]); w.events.length = 0; await sleep(30);
    h.js('T.key("Enter","keyDown",{control:true}); T.key("Enter","keyUp",{control:true}); T.key("PageDown","keyDown"); T.key("PageDown","keyUp")'); await until(() => seen().length === 4);
    eq("what upstream wants taken changes while it is open", seen(), ["ctrl-return down", "ctrl-return up", "pagedown down", "pagedown up"]);
    // The user clicks the app: the card stays, and does not take the keyboard again.
    let mark = passive(h).length;
    h.js("T.typing.f = false; T.typing.emit('blur')"); await h.sync(); w.a.sableOtterSwallow(["escape", "return", "ctrl-return", "tab", "page"]); await h.sync();
    eq("the user goes back to the app: the card stays and does not take the keyboard again", [passive(h).slice(mark), h.acts.filter((a) => a[1] === "names").at(-1)[2]], [[], false]);
    w.a.sableOtterSwallow(["escape", "tab"]); await until(() => passive(h).length > mark + 1);
    eq("Enter not wanted any more: the keyboard goes back, the card stays", passive(h).slice(mark), ["passive showInactive", "typing hide"]);
    ok(await until(() => h.acts.filter((a) => a[1] === "deaf").at(-1)[2] === false), "... the page hears its keys again");
    w.a.sableOtterSwallow(["escape", "return", "tab"]); await until(() => passive(h).at(-1) === "typing focus"); mark = passive(h).length;
    w.a.sableOtterSwallowOff(); w.a.focusWindow(target); await until(() => passive(h).length > mark + 1);
    eq("answered: the keyboard goes back before the text is typed", passive(h).slice(mark), ["passive showInactive", "typing hide"]);
    // A text that is only kept, and a card that becomes the box.
    w.a.sableOtterSwallow(["escape", "return", "tab"]); await until(() => passive(h).at(-1) === "typing focus"); mark = passive(h).length;
    b.win.webContents.send("render", card({ bodyKind: "kept" })); await until(() => passive(h).length > mark + 1);
    eq("a text that is only kept leaves the keyboard to the app", passive(h).slice(mark), ["passive showInactive", "typing hide"]);
    b.win.webContents.send("render", card()); await until(() => passive(h).at(-1) === "typing focus"); mark = passive(h).length;
    b.win.webContents.send("render", card({ buttons: [], fieldPlaceholder: "x" })); w.a.sableOtterSwallowOff(); b.win.showInactive(); w.a.focusWindow(HUD_ID);
    ok(await until(() => b.win.isFocused()), "Tab, the request again: the box has the keyboard, as upstream sees it", b.ev);
    ok(!passive(h).slice(mark).includes("typing hide"), "... without giving it back in between", passive(h).slice(mark));
    b.win.hide(); await until(() => passive(h).at(-1) === "typing hide");
    w.events.length = 0; h.js('T.key("Enter","keyDown"); T.key("Enter","keyUp")'); await sleep(40);
    eq("no card, no key", seen(), []);
    w.a.sableOtterStop();
  });
  block(async () => {
    const w = await world({ bar: { host: { nofocus: true } }, times: { FOCUS: 60 } }), b = await opened(w), h = w.host;
    w.a.sableOtterSwallow(["escape", "return", "tab"]); b.win.webContents.send("render", { buttons: ["Insert"], keys: [] }); b.win.showInactive();
    ok(await until(() => passive(h).at(-1) === "typing hide") && w.logged(/GNOME did not give a card the keyboard/) === 1, "GNOME does not give a card the keyboard: it stays, for clicks");
    w.a.sableOtterSwallow(["escape", "return", "tab"]); await sleep(120);
    eq("... not tried again on this card, nothing closed", [passive(h).filter((x) => x === "typing show").length, b.win.isVisible(), b.ev, w.hosts.length], [1, true, [], 1]);
    w.a.sableOtterStop();
  });
  block(async () => {
    // GNOME without XWayland: a step, and no question of GNOME's before it is done.
    const w = await world({ start: false, bar: {}, env: { DISPLAY: "" } });
    eq("no XWayland: the section stays, with a step", [await w.qw.available(), w.qw.status().usable, w.qw.status().xwayland, w.qw.status().caps.setup.map((s) => [s.id, s.run])], [true, false, false, [["xwayland", false]]]);
    ok(/needs XWayland, which is not there/.test(w.qw.status().reason), "... and says so", w.qw.status().reason);
    w.begin(w.qw.native(w.native)); await until(() => w.qw.status().started); await sleep(80);
    eq("... on: neither asked for keys nor for the keyboard, no bar", [w.ops().includes("activate"), w.ops().includes("set-keys"), w.hosts.length, w.qw.status().running], [false, false, 0, false]);
    eq("... the step cannot be run from here", (await w.qw.runSetup("xwayland")).done, false);
    w.a.sableOtterStop();
  });
  block(async () => {
    // GNOME keeps a copied text when its owner goes, but not our mark: upstream asks
    // for the mark up to 3 s after the paste, and the helper's session is over then.
    const w = await world({ bar: {} }), clipboard = w.qw.clipboard(w.electron), mark = async (text) => { await w.kid.send({ set: { result: { "clip-has": { has: false }, "clip-read-text": { text } } } }); return clipboard.has(MARK); };
    const saved = await clipboard.read();
    w.a.sableOtterCopy("dictated"); await until(() => w.reqs.some((r) => r.op === "clip-write")); await sleep(20);
    eq("our text without its mark is still ours: the user's clipboard is put back", await mark("dictated"), true);
    await clipboard.write(saved);
    eq("... until the user's clipboard is back", await mark("dictated"), false);
    w.a.sableOtterCopy("dictated"); await until(() => w.reqs.filter((r) => r.op === "clip-write").length === 2); await sleep(20);
    eq("... another text is the user's own copy", await mark("copied by the user"), false);
    w.a.sableOtterStop();
  });
  block(async () => {
    // What the helper can do on a click (caps.actions), and what it says about cards.
    const w = await world({ bar: { caps: { notes: ["Hold F8 to dictate.", "Click the buttons on a card, the Enter, Tab and Escape keys still go to your app."], actions: [{ id: "gnome-choose-keys", for: ["keys"], text: "Change the Quick write keys.", run: true }] } } });
    eq("an action is no step: usable, nothing to do", [w.qw.status().usable, w.qw.status().caps.setup, w.qw.status().caps.actions.map((a) => a.id)], [true, [], ["gnome-choose-keys"]]);
    eq("... the sentence about clicks only is not true here", w.qw.status().caps.notes, ["Hold F8 to dictate."]);
    eq("... it can be run", [(await w.qw.runSetup("gnome-choose-keys")).done, w.reqs.filter((r) => r.op === "setup-run").map((r) => r.step), (await w.qw.runSetup("other")).done], [true, ["gnome-choose-keys"], false]);
    // The square in GNOME's sharing symbol, and the next hold.
    const caps = w.qw.status().caps;
    w.kid.send({ emit: { ev: "caps", caps: { ...caps, paste: "stopped" } } }); await until(() => w.qw.status().caps.paste === "stopped");
    eq("sharing ended by the user: still usable, the keys stay, the text is copied", [w.qw.status().usable, w.qw.status().bound.length > 0, (await w.a.sableOtterProbe()).verdict], [true, true, "unreadable"]);
    w.kid.send({ emit: { ev: "caps", caps: { ...caps, paste: "ready" } } }); await until(() => w.qw.status().caps.paste === "ready");
    eq("... the next hold clears it", (await w.a.sableOtterProbe()).verdict, "ready");
    w.a.sableOtterStop();
  });
  for (const [label, bar, times] of [["exits at once", { host: { exit: 3 } }, {}], ["is not there", { exec: join(scratch, "nobody") }, {}], ["never answers", { host: { mute: true } }, { HOST: 1200 }]]) block(async () => {
    const kept = hudDirs(), w = await world({ start: false, bar, times });
    w.begin(w.qw.native(w.native));
    ok(await until(() => w.logged(/the listening bar stopped 4 times in a row/) > 0), "a bar process that " + label + ": given up");
    ok(await until(() => /^the listening bar/.test(w.qw.status().reason)) && !w.ops().includes("set-keys"), "... no key is armed, status() says why", w.qw.status().reason);
    eq("... Settings keeps the section", await w.qw.available(), true);
    ok(await until(() => hudDirs().every((d) => kept.includes(d))), "... nothing left behind", hudDirs());
    if (label === "exits at once") {
      // "Check again" of the panel, once the reason is gone.
      const n = w.hosts.length; w.env.QW_HOST = "{}"; await w.qw.recheck();
      ok(await until(() => w.qw.status().running && w.qw.status().bound.length === 3), "Check again starts it anew and Quick write is back", w.qw.status());
      eq("... with nothing left of the reason", [w.qw.status().reason, w.qw.status().usable, w.hosts.length], ["", true, n + 1]);
      w.a.sableOtterStop();
    }
  });
  block(async () => {
    const file = join(BUILD_DIR, "launcher.js"), bin = join(ROOT, "patches", "linux", "fix_quick_write_hud_host");
    if (!existsSync(file) || !existsSync(bin)) { say("  SKIP no extract or patch not compiled"); return; }
    const staged = join(scratch, "launcher.js"), text = readFileSync(file, "utf8");
    const run = (t) => { writeFileSync(staged, t); const r = spawnSync(bin, [staged], { encoding: "utf8" }); return { code: r.status, out: r.stdout + r.stderr, text: readFileSync(staged, "utf8") }; };
    const one = run(text), two = run(one.text), strict = '"use strict";';
    ok(one.code === 0 && two.code === 0 && two.text === one.text && /idempotent/.test(two.out), "the compiled patch applies to launcher.js, and once", one.out + two.out);
    ok(one.text === strict + 'if(process.env.CDB_QW_HUD_HOST==="1"){' + readFileSync(join(ROOT, "js", "quick_write_hud_host.js"), "utf8") + "return}" + text.slice(strict.length), "... upstream's launcher follows byte for byte");
    ok(spawnSync(process.execPath, ["--check", staged]).status === 0, "... node --check");
    for (const [what, t] of [["no use strict", text.slice(3)], ["another start file", text.replace('require("./index.pre.js")', 'require("./main.js")')], ["an older host", one.text.replace("var PROTO = 1", "var PROTO = 0")]]) { const r = run(t); ok(r.code === 1 && r.text === t, "... refused, untouched: " + what, r.out); }
    run(text);
    const w = await world({ bar: { js: staged } }), b = await opened(w);
    b.win.showInactive(); ok(await w.host.when("passive", "showInactive"), "the patched launcher.js runs the bar, and nothing of upstream's");
    w.a.sableOtterStop(); await until(() => w.host.closed);
    const chunk = readdirSync(BUILD_DIR).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(BUILD_DIR, f), "utf8")).find((c) => c.includes("exports.initSableOtterLinux="));
    ok(chunk.includes('el("div","foot")') && chunk.includes('el("div","taps")') && /el\("span","cap",[\w$]+\)/.test(chunk), "upstream's card still names its keys in .foot > .cap and .taps");
    ok(chunk.includes('==="claude-ui-generated://page"'), "... and is served from the scheme the bar registers");
  });
}

// ---------------------------------------------------------------- [P]
// The extract, staged as scripts/apply_patches.py does it (stub and chunks as
// one file), patched by the compiled binary and split again.
// CDB_QW_PATCHED=<app.asar.contents> takes a tree all patches ran on instead;
// CDB_QW_UNPATCHED=1 leaves the bundle alone (what fails without the patch).
async function patchedBundle() {
  if (!existsSync(BUILD_DIR)) { say("  SKIP no extract under " + BUILD_DIR); return null; }
  if (!existsSync(PATCH_BIN)) { say("  SKIP patch not compiled: " + PATCH_BIN); return null; }
  const load = (dir) => new Map(["index.js", ...readdirSync(dir).filter((f) => /^index.*\.chunk-.*\.js$/.test(f)).sort()].map((f) => [f, readFileSync(join(dir, f), "utf8")]));
  const join1 = (m) => [...m].map(([f, c], i) => (i ? "\n/*__CDB_SPLIT__" + f + "__*/\n" : "") + c).join("");
  const split = (blob) => { const p = blob.split(/\n\/\*__CDB_SPLIT__([^*\n]+?)__\*\/\n/), m = new Map([["index.js", p[0]]]); for (let i = 1; i < p.length; i += 2) m.set(p[i], p[i + 1]); return m; };
  const pristine = load(BUILD_DIR), blob = join1(pristine), staged = join(scratch, "index.js");
  if (process.env.CDB_QW_UNPATCHED) return { pristine, parts: pristine };
  const run = (text) => { writeFileSync(staged, text); const r = spawnSync(PATCH_BIN, [staged], { encoding: "utf8" }); return { code: r.status, out: r.stdout + r.stderr, text: readFileSync(staged, "utf8") }; };
  const first = run(blob);
  ok(first.code === 0 && /9\/9/.test(first.out), "the compiled patch applies to the extract, 9/9", first.out);
  const again = run(first.text);
  ok(again.code === 0 && again.text === first.text && /idempotent/.test(again.out), "a second run changes nothing", again.out);
  const parts = split(first.text);
  const changed = [...parts].filter(([f, c]) => c !== pristine.get(f));
  eq("it touches the head, the controller chunk and the main chunk only", [changed.length, parts.size], [3, pristine.size]);
  for (const [f, c] of changed) { writeFileSync(staged, c); const r = spawnSync(process.execPath, ["--check", staged], { encoding: "utf8" }); ok(r.status === 0, "node --check " + f.replace(/-.*/, "-*"), r.stderr); }
  const refuse = (label, text, re) => { const r = run(text); ok(r.code === 1 && re.test(r.out) && r.text === text, "refused, file untouched: " + label, r.out); };
  const swap = (a, b, from = blob) => { if (from.split(a).length !== 2) throw new Error("fixture anchor " + a); return from.replace(a, () => b); };
  refuse("a fifth use of Electron's clipboard", swap("exports.initSableOtterLinux=", "i.clipboard.clear();exports.initSableOtterLinux="), /D clipboard: 5 uses/);
  refuse("a clipboard method we do not know", swap("exports.initSableOtterLinux=", 'i.clipboard.writeBuffer("x",e);exports.initSableOtterLinux='), /D clipboard: 5 uses/);
  refuse("Electron's clipboard under another name", swap("exports.initSableOtterLinux=", "var zz=i.clipboard;exports.initSableOtterLinux="), /D clipboard: 5 uses/);
  refuse("Electron's clipboard behind another spelling", swap("exports.initSableOtterLinux=", 'i["clipboard"].clear();exports.initSableOtterLinux='), /still used: i\["clipboard"\]/);
  refuse("a clipboard method the module does not have", swap("await this.clipboard.readText()!==", "await this.clipboard.readHTML()!=="), /D clipboard: upstream's calls changed: .*readHTML/);
  refuse("a native method nobody has read", swap("exports.initSableOtterLinux=", "this.native.sableOtterTeleport(1);exports.initSableOtterLinux="), /new in the controller: \[sableOtterTeleport\]/);
  refuse("our local's name is taken", swap("exports.initSableOtterLinux=", "var cdbQwNative;exports.initSableOtterLinux="), /cdbQwNative is already used/);
  const ONWL = /&&await [\w$]+\.sableOtterAvailable\(\)\)\{let\{onWayland:/.exec(blob);
  refuse("the init gate moved", swap(ONWL[0], ONWL[0].replace("onWayland", "onWay")), /A init gate/);
  refuse("the rollout check moved", swap('("3834698282"))}', '("3834698282",1))}'), /R rollout/);
  refuse("the double tap gate moved", swap('("4059587315")||void 0', '("4059587315",1)||void 0'), /H double tap/);
  refuse("the Settings gate moved", swap("?.sableOtterAvailable?.()", "?.sableOtterAvailable()"), /B Settings gate/);
  refuse("the key hint moved", swap("Hold {keys} to change it", "Hold {keys} to edit it"), /F key hint/);
  refuse("a second key hint", swap("exports.initSableOtterLinux=", "q('ok','Press {keys}');exports.initSableOtterLinux="), /G key hints/);
  refuse("the HUD options moved", swap('title:"Claude",webPreferences', 'title:"HUD",webPreferences'), /E HUD window/);
  refuse("half patched", swap("globalThis.__cdbQuickWrite.clipboard(i).readText(", "i.clipboard.readText(", first.text), /D clipboard: Electron's clipboard is still used/);
  refuse("an older module at the head", first.text.replace("Quick write on Wayland (issue", "Quick write (issue"), /C module/);
  return { pristine, parts: process.env.CDB_QW_PATCHED ? load(join(process.env.CDB_QW_PATCHED, ".vite", "build")) : parts };
}

// ---------------------------------------------------------------- [R]
async function realController() {
  const tree = await patchedBundle();
  if (!tree) return;
  const { pristine, parts } = tree;
  const file = [...pristine].find(([, c]) => c.includes("exports.initSableOtterLinux="))[0], pristineMain = [...pristine.values()].find((c) => c.includes("sableOtterAvailable?.()"));
  let code = pristine.get(file);
  const esc = (n) => n.replaceAll("$", "\\$");
  const one2 = (text, re, what) => { const m = [...text.matchAll(new RegExp(re, "g"))]; if (m.length !== 1) throw new Error((what || re) + ": " + m.length + " matches"); return m[0]; };
  const one = (re, what) => one2(code, re, what);
  const gate = /async function(?: [\w$]+)?\(\)\{([\w$]+)\.([\w$]+)\(\)&&await ([\w$]+)\(\);let ([\w$]+)=\1\.([\w$]+)\(\),[\w$]+=\4\?\.sableOtterPaste;if\(!\4\?\.sableOtterStart\|\|![\w$]+\)\{\1\.([\w$]+)\.info\(/;
  // The names this version gave to what the controller takes from other chunks.
  const G = one(gate, "init gate"), M = G[1], isWl = G[2], getNative = G[5], logger = G[6];
  // Upstream's own Wayland route: the wait for its rollout flag, the desktops it serves, its chunk.
  const wait = one(new RegExp("async function " + esc(G[3]) + "\\(\\)\\{for\\(;!" + esc(M) + "\\.([\\w$]+)\\(" + esc(M) + "\\.([\\w$]+)\\);\\)\\{let [\\w$]+=Promise\\.withResolvers\\(\\),[\\w$]+=" + esc(M) + "\\.([\\w$]+)\\("), "the wait for the rollout flag");
  const theirs = one(/else if\(await [\w$]+\.([\w$]+)\(\)&&await [\w$]+\.sableOtterAvailable\(\)\)\{let\{onWayland:[\w$]+\}=await Promise\.resolve\(\)\.then\(\(?\(\)=>require\("([^"]+)"\)\)?\)/, "upstream's Wayland route");
  const main = one(new RegExp("[\\s,;]" + esc(M) + '=require\\("([^"]+)"\\)'), "main chunk")[1];
  const glue = one(/([\w$]+)\.initSableOtter\(new /, "glue")[1], gluePath = one(new RegExp("[\\s,;]" + esc(glue) + '=require\\("([^"]+)"\\)'), "glue chunk")[1];
  const name = { sleep: one(/this\.native\.focusWindow\([\w$.]+\),await [\w$]+\.([\w$]+)\(60\)/, "sleep")[1], bridge: one(/=[\w$]+\.([\w$]+)\([\w$]+,"SableOtterHud"/, "page bridge")[1], creds: one(/let ([\w$]+)=await [\w$]+\.([\w$]+)\([\w$]+\);if\([\w$]+!==[\w$]+\)return null;if\(!\1\)/, "speech credentials")[2], speech: one(/\.socket=await [\w$]+\.([\w$]+)\(\{/, "speech socket")[1], atQuit: one(new RegExp(esc(M) + '\\.([\\w$]+)\\(\\{name:"sable-otter-unmute",'), "the unmute at quit")[1],
    emit: one(new RegExp("\\{" + esc(M) + "\\.([\\w$]+)\\(this\\.listeners\\[[\\w$]+\\]\\?\\?\\[\\],\\[[\\w$]+\\],[\\w$]+=>" + esc(M) + "\\." + esc(logger) + "\\.warn\\(\"\\[sableOtter\\] listener for "), "the controller's emit()")[1] };
  code = parts.get(file);
  eq("the bundle head carries this very module", parts.get("index.js").split(readFileSync(MODULE_FILE, "utf8")).length, 2);

  // B, R: upstream's Settings function with the account and desktop checks it
  // calls, cut out of the patched main chunk and run together.
  const mainCode = [...parts.values()].find((c) => c.includes("sableOtterAvailable?.()"));
  const fnAt = (from) => { let end = mainCode.indexOf("{", from), depth = 0; do { depth += { "{": 1, "}": -1 }[mainCode[end]] || 0; end++; } while (depth > 0); return mainCode.slice(from, end); };
  const fnOf = (n, kind = "function ") => { const at = [...mainCode.matchAll(new RegExp("(?:async )?function " + esc(n) + "\\(", "g"))]; if (at.length !== 1) throw new Error("function " + n + ": " + at.length); return fnAt(at[0].index); };
  const fn = fnAt(mainCode.lastIndexOf("async function ", mainCode.indexOf("sableOtterAvailable?.()")));
  // Upstream's own function behind the controller's emit(): every hold and every
  // outcome goes through it, so the controller below runs with the real one.
  const deliver = new Function("return (" + fnOf(one2(mainCode, "exports\\." + esc(name.emit) + "=([\\w$]+)[,;]", "the export behind emit()")[1]) + ")")();
  { const got = []; deliver([(v) => got.push(v), () => { throw new Error("x"); }, (v) => got.push(v)], [7], (e) => got.push(e.message));
    eq("upstream's emit(): each listener gets the value, one that throws is reported and stops nobody", got, [7, "x", 7]); }
  const pick = (re, text = fn) => { const m = re.exec(text); if (!m) throw new Error("not found: " + re); return m[1]; };
  const isWl2 = pick(/\(!([\w$]+)\(\)\|\|await /), desk = pick(/\|\|await ([\w$]+)\(\)\)/), account = pick(/=await [\w$]+\(([\w$]+)\)/), nativeOf = pick(/([\w$]+)\(\)\?\.sableOtterAvailable/);
  const accountFn = fnOf(account), deskFn = fnOf(desk);
  const versions = pick(/&&([\w$]+)\.includes\(/, deskFn), VERSIONS = one2(mainCode, new RegExp("[ ,;]" + esc(versions) + "=(\\[[^\\]]*\\])"), "GNOME versions")[1];
  // rolledOut: is upstream's Wayland flag on for the account. pre: its older checks.
  const settings = async (w, { rolledOut = false, pre = true, gnome = null, portals = true } = {}) => {
    w.asked = [];
    const native = Object.assign(Object.create(w.native), { sableOtterGnomeVersion: async () => { w.asked.push("gnome version"); return gnome; } });
    const scope = {
      [pick(/\{if\(([\w$]+)\(\)\)/)]: () => false, [isWl2]: w.qw.isWayland, [nativeOf]: () => native, [pick(/=await ([\w$]+)\(/)]: async (f) => ({ status: f() ? "supported" : "unavailable" }),
      [pick(/\{return ([\w$]+)\(\)&&/, accountFn)]: () => pre, [pick(/&&!([\w$]+)\(\)&&/, accountFn)]: () => false, [pick(/&&([\w$]+)\(\)!==null/, accountFn)]: () => ({}),
      [pick(/([\w$]+)\("3834698282"\)/, accountFn)]: (id) => { w.asked.push("flag " + id); return rolledOut; },
      [pick(/if\(([\w$]+)\(\)==="kde"\)/, deskFn)]: () => (/kde/i.test(w.env.XDG_CURRENT_DESKTOP) ? "kde" : /gnome/i.test(w.env.XDG_CURRENT_DESKTOP) ? "gnome" : "other"),
      [pick(/==="kde"\)return ([\w$]+)\(\)/, deskFn)]: async () => { w.asked.push("portals"); return portals; }, globalThis: w.global,
    };
    return new Function("scope", "with(scope){" + accountFn + ";" + deskFn + ";var " + versions + "=" + VERSIONS + ";return (" + fn + ")()}")(scope);
  };
  const GN = { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "ubuntu:GNOME" }, KD = { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "KDE" }, KWIN = { __cuWlrootsBridgeBin: "", __cuKwinBridgeBin: BRIDGE, __cuGnomeBridgeBin: BRIDGE }, KWIN_NOT = { __cuWlrootsBridgeBin: "", __cuGnomeBridgeBin: BRIDGE };
  const yes = { status: "supported" }, no = { status: "unavailable" };
  block(async () => {
    const w = await world({ start: false });
    eq("Settings, Wayland with a backend", [await settings(w), w.kids.length], [yes, 1]);
    eq("... claude-native, upstream's Wayland flag and its desktop check are not asked", [w.real, w.asked], [[], []]);
    const hid = await world({ start: false }); eq("... not offered to the account: upstream's answer, helper not asked", [await settings(hid, { pre: false }), hid.kids.length], [no, 0]);
    eq("Settings, Wayland without a backend", await settings(await world({ start: false, env: { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "COSMIC" } }), { rolledOut: true }), no);
    eq("Settings, a step for the user is open: shown", await settings(await world({ start: false, fake: { hello: { ev: "unavailable", reason: "x", setup: [{ id: "s", for: ["keys"], text: "Do.", run: true }] } } })), yes);
    eq("Settings, helper cannot serve the desktop", await settings(await world({ start: false, fake: { hello: { ev: "unavailable", reason: "x" } } })), no);
    for (const answer of [true, false]) {
      const x = await world({ start: false, env: { XDG_SESSION_TYPE: "x11" } });
      x.native.sableOtterAvailable = async () => { x.real.push(["sableOtterAvailable"]); return answer; };
      eq("Settings, X11: claude-native says " + answer, [await settings(x), x.real, x.kids.length, x.asked], [{ status: answer ? "supported" : "unavailable" }, [["sableOtterAvailable"]], 0, []]);
    }
    // Upstream's own Wayland route: ours on KDE whatever its flag says, theirs on GNOME.
    for (const rolledOut of [true, false]) {
      const k = await world({ start: false, env: KD, globals: KWIN });
      eq("Settings, KDE 6.6 with upstream's flag " + (rolledOut ? "on" : "off") + ": the helper answers, upstream's portals are not asked", [await settings(k, { rolledOut }), k.kids.length, k.asked, k.real], [yes, 1, [], []]);
    }
    const gnome = async (o, env = GN) => { const g = await world({ start: false, env, globals: { __cuGnomeBridgeBin: BRIDGE, __cuWlrootsBridgeBin: "" } }); g.native.sableOtterAvailable = async () => { g.real.push(["sableOtterAvailable"]); return true; }; return [await settings(g, o), g.kids.length, g.asked, g.real]; };
    eq("Settings, GNOME 48 with the flag on: upstream's own answer, nothing of ours", await gnome({ rolledOut: true, gnome: "48.4" }), [yes, 0, ["flag 3834698282", "gnome version"], [["sableOtterAvailable"]]]);
    eq("... GNOME 45: upstream's own refusal", await gnome({ rolledOut: true, gnome: "45.1" }), [no, 0, ["flag 3834698282", "gnome version"], []]);
    eq("... flag off: upstream's own refusal", await gnome({ rolledOut: false, gnome: "48.4" }), [no, 0, ["flag 3834698282"], []]);
    eq("Settings, KDE below 6.6 with the flag on: upstream's own answer", await gnome({ rolledOut: true }, KD), [yes, 0, ["flag 3834698282", "portals"], [["sableOtterAvailable"]]]);
    eq("Settings, KDE 6.6 with CDB_QUICK_WRITE_WAYLAND=0: upstream's own answer", await gnome({ rolledOut: true }, { ...KD, CDB_QUICK_WRITE_WAYLAND: "0" }), [yes, 0, ["flag 3834698282", "portals"], [["sableOtterAvailable"]]]);
    // The user's choice, through upstream's real gates.
    for (const rolledOut of [true, false]) {
      const k = await world({ start: false, env: KD, globals: KWIN, route: "anthropic" });
      k.native.sableOtterAvailable = async () => true;
      eq("Settings, KDE 6.6, Anthropic's chosen, flag " + (rolledOut ? "on" : "off") + ": upstream's own answer, nothing of ours", [await settings(k, { rolledOut }), k.kids.length, k.asked], [rolledOut ? yes : no, 0, ["flag 3834698282", ...(rolledOut ? ["portals"] : [])]]);
      const g = await world({ start: false, env: GN, globals: KWIN_NOT, route: "extra" });
      eq("Settings, GNOME with a helper of ours, ours chosen, flag " + (rolledOut ? "on" : "off") + ": the helper answers", [await settings(g, { rolledOut, gnome: "48.4" }), g.kids.length, g.asked], [yes, 1, []]);
    }
    // H: "double tap to keep dictating".
    const latch = new Function("globalThis", pick(/"sableOtterCanLatch",\(?\(\)=>[^)]*\)&&([\w$]+)\("4059587315"/, mainCode), "return " + /"sableOtterCanLatch",\(?\(\)=>(.*?\|\|void 0)\)/.exec(mainCode)[1]);
    const lw = await world({ start: false }), lx = await world({ start: false, env: { XDG_SESSION_TYPE: "x11" } }), lg = await world({ start: false, env: GN });
    eq("double tap: not offered on our route, upstream's flag decides on X11 and GNOME", [lw, lx, lg].map((x) => [latch(x.global, () => true), latch(x.global, () => false)]), [[undefined, undefined], [true, undefined], [true, undefined]]);
  });

  async function app(opts = {}, config = {}) {
    const w = await world({ ...opts, start: false }), x11 = opts.env?.XDG_SESSION_TYPE === "x11";
    w.route = [];
    if (opts.rolledOut) w.native.sableOtterAvailable = async () => true;
    if (opts.mute) { let on = false; Object.assign(w.native, { sableOtterMuteOthers: (m) => { w.real.push(["sableOtterMuteOthers", m]); on = m === true; }, sableOtterIsMuting: () => on }); }
    w.atQuit = [];
    w.x11clip = "x11 before"; w.out = []; w.said = ["hello world"]; w.render = [];
    if (x11) {
      Object.assign(w.native, { sableOtterStart: (cb) => { w.cb = cb; }, sableOtterPaste: (h) => { w.real.push(["sableOtterPaste", h]); w.xtext = w.x11clip; return true; }, sableOtterCopy: (t) => { w.x11clip = t; w.real.push(["sableOtterCopy"]); return true; }, getActiveWindowHandle: () => 77, focusWindow: (h) => w.real.push(["focusWindow", h]), sableOtterLastResultBeforeCaret: async () => false,
        sableOtterProbe: async () => ({ verdict: "ready", hwnd: 77, pid: 1, exe: "mousepad", bundleId: "mousepad:x", appName: "Mousepad", elementId: "e", takesText: true, window: null, caret: { x: w.xtext ? 9 : 1, y: 1, width: 1, height: 1 } }) });
    }
    const loose = (fixed) => new Proxy(fixed, { get: (t, k) => (k in t ? t[k] : () => undefined) });
    const chunks = {
      [main]: loose({
        [isWl]: w.qw.isWayland, [getNative]: () => w.native, [name.emit]: deliver,
        [wait[1]]: () => opts.rolledOut === true, [wait[2]]: "3834698282", [wait[3]]: (id) => { w.route.push("waits for flag " + id); return () => {}; }, [theirs[1]]: async () => { w.route.push("desktop asked"); return opts.theirDesktop !== false; }, [logger]: { info: (...a) => w.log.push("up: " + a.join(" ")), warn: (...a) => w.log.push("up: " + util.format(...a)) }, [name.sleep]: sleep,
        [name.bridge]: () => ({ getDispatcher: () => loose({ dispatchRender: (c) => w.render.push(c) }), for: () => ({ setImplementation: (i) => { w.page = i; } }) }),
        [name.creds]: async () => ({}), [name.atQuit]: (h) => w.atQuit.push(h), [name.speech]: async (o) => ({ sendPcm() {}, abort() {}, requestClose: () => { o.onTranscript(w.said.join(" ")); o.onClosed(false); } }),
      }),
      [gluePath]: { initSableOtter: (c) => { w.c = c; } },
      [theirs[2]]: { onWayland: (native, platform) => { w.route.push("onWayland"); w.theirs = { native, platform }; return [native, { ...platform, clipboard: { theirs: true } }]; } },
    };
    const exports = {};
    new Function("require", "globalThis", "process", "__filename", code.replace(/^\(function \([^)]*\) \{/, "(function (exports, module) {").replace(/\}\)\.apply\(this,\s*arguments\);\s*(\/\/.*\s*)*$/, "})(this.e, {});")).call({ e: exports },
      (n) => (n === "electron" ? w.electron : n in chunks ? chunks[n] : n.startsWith("./") ? loose({ a: (x) => ({ default: x }) }) : require(n)), w.global, { ...process, env: w.env }, "x.js");
    let through = false; exports.initSableOtterLinux().then(() => { through = true; });
    await until(() => through || w.route.some((r) => /^waits for flag/.test(r)));
    if (!through) await sleep(100); // nothing may follow that
    if (!w.c || opts.idle) return w;
    w.c.on("outcome", (o) => w.out.push(o)); w.c.on("transformRequested", (r) => { w.asked = r; });
    let heard = 0; w.c.on("cdb-heard", (n) => { heard = n; }); w.c.emit("cdb-heard", 1);
    if (heard !== 1) throw new Error("the controller's listeners hear nothing: what does its emit() call now?");
    // What upstream's glue chunk does with a hold.
    w.c.on("hold", ({ key, down }) => { if (key === "card") { if (down) w.c.compose(false, void 0, void 0); } else if (down) w.going = w.gap ? w.gap.then(() => w.c.start(void 0, void 0)) : w.c.start(void 0, void 0); else w.going?.then(() => w.c.stop()); });
    await w.c.setConfig({ enabled: true, holdTalk: "right-control+right-shift", holdCard: "right-option", holdDictate: "right-control", showLiveWords: true, claudeSites: [], windowAsk: false, windowApps: {}, excludedApps: [], terms: [], cleanUpDictation: false, dictateHint: false, ...config });
    if (!x11 && !(await w.ready())) throw new Error("the helper never got set-keys: " + JSON.stringify(w.log));
    w.a2 = () => w.c.native.sableOtterProbe();
    w.hold = (key, down) => (x11 ? w.cb({ kind: "hold", key, down }) : w.kid.send({ emit: { ev: "hold", key, down } }));
    w.dictate = async () => { w.hold("dictate", true); if (!(await until(() => w.c.state.kind === "listening" && w.c.state.speech))) throw new Error("a hold never led to listening: " + w.c.state.kind); for (let i = 0; i < 4; i++) w.pcm(Buffer.alloc(1920, 9)); await sleep(720); w.hold("dictate", false); // upstream holds the audio back for 700 ms
      await until(() => w.out.length > 0, 30000); };
    return w;
  }
  // Anthropic's GNOME Shell extension does nothing unless a program owns
  // com.anthropic.Claude.Dictation. claude-native takes that name in
  // sableOtterGnomeStart, and only the chunk behind onWayland calls it: the one that
  // init does not load with our native object (next checks).
  block(async () => {
    const files = readdirSync(BUILD_DIR).filter((f) => f.endsWith(".js")).map((f) => [f, readFileSync(join(BUILD_DIR, f), "utf8")]);
    const callers = files.filter(([, t]) => /sableOtterGnome(Start|TakeKeys|EnableExtension)/.test(t)).map(([f]) => f), loads = files.filter(([, t]) => callers.some((c) => t.includes("require(\"./" + c + "\")")));
    eq("the extension's bus name is only taken by upstream's own Wayland route", [callers.length, loads.map(([, t]) => t.includes("exports.initSableOtterLinux=")), files.find(([f]) => f === callers[0])?.[1].includes("exports.onWayland=")], [1, [true], true]);
  });
  // One route at a time, on the real init function.
  for (const rolledOut of [true, false]) block(async () => {
    const w = await app({ env: KD, globals: KWIN, rolledOut, idle: true });
    eq("KDE 6.6 with upstream's flag " + (rolledOut ? "on" : "off") + ": our adapter, upstream's Wayland route never entered", [!!w.c, w.route, w.logged(/^\[quick-write\] init: Wayland, kwin-portal-bridge/)], [true, [], 1]);
    ok(w.c.native !== w.native && w.c.native.sableOtterPaste !== w.native.sableOtterPaste, "... the controller has our native object");
  });
  for (const rolledOut of [true, false]) block(async () => {
    const w = await app({ env: KD, globals: KWIN, route: "anthropic", rolledOut, idle: true });
    eq("KDE 6.6, Anthropic's chosen, flag " + (rolledOut ? "on" : "off") + ": upstream's route alone", [w.route, w.kids.length, w.qw.provides()], [rolledOut ? ["desktop asked", "onWayland"] : ["waits for flag 3834698282"], 0, false]);
    if (rolledOut) ok(w.theirs.native === w.native && w.c.clipboard.theirs === true, "... with upstream's native object and clipboard");
    const g = await app({ env: { ...GN, DISPLAY: ":9" }, globals: KWIN_NOT, route: "extra", rolledOut, idle: true });
    eq("GNOME with a helper of ours, ours chosen, flag " + (rolledOut ? "on" : "off") + ": our adapter alone", [!!g.c, g.route, g.qw.provides()], [true, [], true]);
  });
  for (const [label, env, opts, route] of [
    ["GNOME, flag on", GN, { rolledOut: true }, ["desktop asked", "onWayland"]],
    ["GNOME, flag on, a version upstream does not serve", GN, { rolledOut: true, theirDesktop: false }, ["desktop asked"]],
    ["GNOME, flag off", GN, {}, ["waits for flag 3834698282"]],
    ["COSMIC, flag on", { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "COSMIC" }, { rolledOut: true, theirDesktop: false }, ["desktop asked"]],
    ["KDE below 6.6, flag on", KD, { rolledOut: true }, ["desktop asked", "onWayland"]],
  ]) block(async () => {
    const x = await app({ env, globals: { __cuGnomeBridgeBin: BRIDGE, __cuWlrootsBridgeBin: "" }, ...opts, idle: true });
    const reached = route.includes("onWayland");
    eq(label + ": upstream's code decides, nothing of ours started", [x.route, !!x.c, x.kids.length], [route, reached, 0]);
    if (reached) ok(x.theirs.native === x.native && x.c.clipboard.theirs === true && x.qw.clipboard(x.electron) === x.electron.clipboard && !Object.hasOwn(x.qw.hudWindow(x.electron, {}), "getNativeWindowHandle") && x.qw.keyHint("talk", "K") === "K", "... with upstream's native object, clipboard, window and key names");
  });
  block(async () => {
    const w = await app();
    ok(!!w.c, "the controller starts on Wayland");
    await w.dictate();
    eq("dictation into an editor: inserted", [w.out[0]?.outcome, w.out[0]?.insertMethod, w.field], ["inserted", "pasted", "hello world"]);
    ok(await until(() => w.reqs.filter((r) => r.op === "clip-write").length === 2), "the user's clipboard is put back");
    await w.sync();
    eq("... with what was on it", w.reqs.filter((r) => r.op === "clip-write").map((r) => [r.items[0].text, r.markers.length]), [["hello world", 2], ["before", 0]]);
    eq("... through the helper only", w.electron.clipboard.log, []);
    eq("microphone opened and closed once", w.real.filter((r) => /Start|Stop/.test(r[0])).map((r) => r[0]), ["watchVoiceoverStart", "watchVoiceoverStop"]);
    ok(w.win.options.title === "Claude Quick write" && w.win.options.alwaysOnTop === true, "its HUD has the distinct title");
    ok(!w.log.some((l) => /hello world/.test(l)), "no dictated text in the log");
  });
  // "Mute audio while dictating" (sableOtterMuteAudio): upstream's own calls into claude-native.
  block(async () => {
    const w = await app({ mute: true }, { muteAudio: true });
    await w.dictate();
    const calls = () => w.real.filter((r) => /Mute|Voiceover(Start|Stop)/.test(r[0])).map((r) => r[0] + (r[0] === "sableOtterMuteOthers" ? " " + r[1] : ""));
    eq("mute while dictating: claude-native mutes the other apps while the microphone is open", [w.out[0]?.outcome, calls()], ["inserted", ["watchVoiceoverStart", "sableOtterMuteOthers true", "sableOtterMuteOthers false", "watchVoiceoverStop"]]);
    eq("... upstream's unmute at quit is registered once", w.atQuit.map((h) => h.name), ["sable-otter-unmute"]);
    await w.atQuit[0].fn();
    eq("... and unmutes", calls().slice(4), ["sableOtterMuteOthers false"]);
  });
  block(async () => {
    const w = await app({}, { muteAudio: true });
    await w.dictate();
    eq("mute while dictating, claude-native without it: inserted, nothing muted", [w.out[0]?.outcome, w.real.some((r) => /Mut/.test(r[0]))], ["inserted", false]);
    const t0 = Date.now(); await w.atQuit[0]?.fn();
    ok(w.atQuit.length === 1 && Date.now() - t0 < 1000, "... upstream's unmute at quit returns at once");
  });
  block(async () => {
    const w = await app(); await w.kid.send({ active: TERMINAL });
    await w.dictate();
    await w.sync();
    eq("dictation into a terminal: copied, never pasted", [w.out[0]?.outcome, w.ops().includes("paste"), w.reqs.filter((r) => r.op === "clip-write").map((r) => r.items[0].text)], ["copied", false, ["hello world"]]);
  });
  block(async () => {
    const w = await app({ fake: { error: { "clip-write": "no selection" } } }); await w.kid.send({ active: TERMINAL });
    await w.dictate();
    eq("... and when the helper cannot copy: Electron's clipboard, not lost", [w.out[0]?.outcome, w.x11clip, w.logged(/last resort/)], ["copied", "hello world", 1]);
  });
  block(async () => {
    const w = await app(), files = [{ mime: "x-special/gnome-copied-files", text: "copy\nfile:///tmp/a" }];
    await w.kid.send({ clip: files });
    await w.dictate();
    ok(await until(() => w.reqs.filter((r) => r.op === "clip-write").length === 2), "dictation with copied files on the clipboard: something is put back", w.ops());
    eq("... the files, whole, through upstream's own save and restore", [w.field, w.reqs.filter((r) => r.op === "clip-write")[1]?.items, w.ops().includes("clip-clear")], ["hello world", files, false]);
  });
  block(async () => {
    const w = await app({ fake: { result: { "clip-read": { items: [{ mime: "text/plain", text: "caption" }], incomplete: true } } } });
    await w.dictate(); await until(() => w.reqs.filter((r) => r.op === "clip-write").length === 2);
    eq("a clipboard that cannot be saved whole: the text is inserted, the part is put back", [w.out[0]?.outcome, w.field, w.reqs.filter((r) => /clip-(write|clear)/.test(r.op)).map((r) => r.items?.[0].text)], ["inserted", "hello world", ["hello world", "caption"]]);
  });
  block(async () => {
    const w = await app({ fake: { probe: { exe: "", bundleId: ":" } } }); await w.dictate(); await w.sync();
    eq("an app without a name: copied, never pasted", [w.out[0]?.outcome, w.ops().includes("paste"), w.field], ["copied", false, ""]);
  });
  block(async () => {
    // The helper answers the paste too late, and presses Ctrl+V all the same.
    const w = await app({ times: { PASTE: 700 }, fake: { delay: { paste: 2500 }, quitMs: 3500 } });
    w.env.QW_FAKE = JSON.stringify({ clip: [] });
    await w.dictate();
    eq("a paste nobody answered: upstream keeps the text on a card", [w.out[0]?.outcome, w.c.state.text], ["target_changed", "hello world"]);
    ok(await until(() => w.win.calls.at(-1) === "showInactive" && w.kids.length === 2), "... shown as soon as there is a helper again", w.win.calls);
    ok(await until(() => w.kids.length === 2 && w.kid.reqs.some((r) => r.op === "clip-write")), "... upstream's restore waits for the next helper", w.log.slice(-25));
    await w.sync();
    await sleep(2500);
    eq("... the user's clipboard is back, nothing was typed late, one paste was asked for", [w.kid.reqs.filter((r) => r.op === "clip-write").map((r) => r.items[0].text), w.field, w.ops().filter((o) => o === "paste").length], [["before"], "", 1]);
  });
  block(async () => {
    // The helper's own age limit: it answers `pasted:false`.
    const w = await app({ fake: { result: { paste: { pasted: false } } } }); await w.dictate(); await w.sync();
    eq("the helper says it did not paste: the text stays on a card, no second paste, same helper", [w.out[0]?.outcome, w.c.state.kind, w.c.state.text, w.ops().filter((o) => o === "paste").length, w.kids.length], ["target_changed", "keeping", "hello world", 1, 1]);
    w.page.button(0); await until(() => w.out.length > 1 || w.c.state.kind === "idle"); await until(() => w.reqs.some((r) => r.op === "clip-write" && !r.markers.length && r.items[0].text === "hello world"));
    eq("... and its button copies it", [w.reqs.some((r) => r.op === "clip-write" && !r.markers.length && r.items[0].text === "hello world"), w.ops().filter((o) => o === "paste").length], [true, 1]);
  });
  block(async () => {
    // Given up: Settings keeps the section, because its switch is the retry.
    const w = await app({ times: { MAX_FAILS: 1, NO_TTL: 60000 } }), on = { enabled: true, holdTalk: "right-control+right-shift", holdCard: "right-option", holdDictate: "right-control", showLiveWords: true, claudeSites: [], windowAsk: false, windowApps: {}, excludedApps: [], terms: [], cleanUpDictation: false, dictateHint: false };
    w.env.QW_FAKE = JSON.stringify({ hello: null, exitAtOnce: 7 }); // what comes next is broken
    w.kid.send({ exit: 7 }); await until(() => w.qw.status().failed);
    const why = w.qw.status().reason;
    eq("given up: Settings still offers Quick write", [await settings(w), w.kids.length], [{ status: "supported" }, 2]);
    eq("... after one passive look, status() has the reason", [w.kid.reqs.filter((r) => r.op !== "quit"), w.qw.status().failed, w.qw.status().usable, w.qw.status().reason, /^wlroots-bridge failed 1 times/.test(why)], [[], true, false, why, true]);
    eq("... asked again at once: no new look", [await settings(w), w.kids.length], [{ status: "supported" }, 2]);
    w.env.QW_FAKE = "{}"; w.limits({ NO_TTL: 0 }); // that time is over
    eq("... it answers again: offered, looked at, not activated, still off", [await settings(w), w.kids.length, w.ops().filter((o) => o === "activate").length, w.qw.status().usable, w.qw.status().failed, w.qw.status().active, w.qw.status().reason], [{ status: "supported" }, 3, 1, true, true, false, why]);
    await until(() => w.kid.closed); eq("... and ends again, nothing restarts it", [await settings(w), w.kids.length], [{ status: "supported" }, 3]);
    await w.c.setConfig({ ...on, enabled: false });
    eq("Dictate anywhere off: still offered", await settings(w), { status: "supported" });
    await w.c.setConfig(on); await until(() => w.qw.status().bound.length === 3);
    eq("... on: works again", [w.qw.status().failed, w.qw.status().running, w.qw.status().reason, await settings(w)], [false, true, "", { status: "supported" }]);
    w.out.length = 0; await w.dictate();
    eq("... dictation too", [w.out[0]?.outcome, w.field], ["inserted", "hello world"]);
    // Check again in the panel is the user's own retry as well.
    w.kid.send({ exit: 7 }); await until(() => w.qw.status().failed);
    const again = await w.qw.recheck();
    eq("given up, Check again: on again", [again.failed, again.running], [false, true]);
    // Gone for good: nothing the user can do in that section.
    w.kid.send({ exit: 7 }); await until(() => w.qw.status().failed);
    w.global.__cuWlrootsBridgeBin = undefined;
    eq("the bridge file is gone: hidden, not ours, the reason says it", [await settings(w), w.qw.status().provided, w.qw.status().usable, w.qw.status().reason], [{ status: "unavailable" }, false, false, "wlroots-bridge not found"]);
    const silent = await world({ start: false, times: { ANSWER: 300 }, fake: { hello: null } });
    eq("no answer yet: not offered, and the log line is whole", [await settings(silent), silent.log.filter((l) => /available: /.test(l))], [{ status: "unavailable" }, ["[quick-write] available: no (the helper did not answer in time)"]]);
  });
  // Our text is on the clipboard, and the helper freezes or ends: the user's comes back.
  for (const [label, op, n] of [["at the probe before the paste", "probe", 2], ["at the paste", "paste", 1], ["at the question before the restore", "clip-has", 2], ["at the restore itself", "clip-write", 2]]) for (const how of ["stop", "exit"]) block(async () => {
    const w = await app({ times: { GRACE: 400, KILL: 300, IDLE: 1000 } }); w.limits({ REQUEST: 1200, PROBE: 1000, PASTE: 1200, SLOW: 2500 });
    until(() => w.kids.length >= 2).then(() => w.limits({ REQUEST: 15000, PROBE: 15000, PASTE: 15000, SLOW: 20000 })); // the next helper has its time
    await w.kid.send({ set: { at: [op, n, how] } }); w.env.QW_FAKE = JSON.stringify({ clip: [] });
    await w.dictate();
    ok(await until(() => w.kids.length >= 2 && w.clip.length === 1 && w.clip[0].text === "before"), "helper " + (how === "stop" ? "freezes " : "ends ") + label + ": the user's clipboard comes back", [w.clip, w.log.slice(-14)]);
    await sleep(300); await w.sync();
    eq("... and stays, one paste at most", [w.clip, w.ops().filter((o) => o === "paste").length <= 1, ["", "hello world"].includes(w.field)], [[{ mime: "text/plain", text: "before" }], true, true]);
  });
  block(async () => {
    const w = await app({ times: { MAX_FAILS: 1 } }); await w.kid.send({ set: { at: ["clip-has", 2, "exit"] } });
    await w.dictate(); await until(() => w.xitems);
    eq("no helper comes back: Electron's own clipboard gets what it can hold, said once", [w.xitems?.map((i) => i.types), await (await w.xitems?.[0].getType("text/plain"))?.text(), w.logged(/last resort/)], [[["text/plain"]], "before", 1]);
  });
  // A draft card and its helper.
  const draft = async (opts) => {
    const w = await app(opts); w.hold("card", true); await until(() => w.c.state.kind === "composing"); w.hold("card", false); await until(() => w.win?.focused);
    await w.page.submit("write a haiku"); await until(() => w.asked && !w.win.focused);
    await w.c.completeRequest(w.asked.requestId, "write", "one two"); await until(() => w.c.state.kind === "previewing"); await sleep(520);
    w.enter = async () => { for (const down of [true, false]) await w.kid.send({ emit: { ev: "swallowed", vk: "return", down } }); await until(() => w.field === "one two" || w.out.length > 0); };
    return w;
  };
  block(async () => {
    const w = await draft();
    await w.kid.send({ set: { delay: { hud: 2500, swallow: 2500 } } }); w.limits({ REQUEST: 700 }); const from = w.since();
    for (const v of [true, false, true, false]) w.win.setIgnoreMouseEvents(v);
    await until(() => from().filter((r) => r.op === "hud").length === 4); await sleep(1500);
    eq("three requests time out under a card, the helper is only slow: kept, with the draft", [w.kids.length, w.kid.closed, w.c.state.kind, w.c.state.text, w.win.isVisible(), w.logged(/hud failed: no answer/) >= 1], [1, false, "previewing", "one two", true, true]);
    w.limits({ REQUEST: 15000 }); await w.kid.send({ set: { delay: {} } }); await sleep(1500); await w.enter(); // the late answers come first
    eq("... Enter inserts it", [w.field, w.kids.length], ["one two", 1]);
  });
  for (const how of ["ends", "freezes"]) block(async () => {
    const w = await draft({ times: { IDLE: 500, GRACE: 300, KILL: 200 } });
    if (how === "ends") w.kid.send({ exit: 3 }); else { const old = w.kid; process.kill(old.pid, "SIGSTOP"); w.limits({ SLOW: 1500 }); await until(() => old.closed); w.limits({ SLOW: 20000 }); }
    await until(() => w.kids.length === 2 && w.kid.reqs.some((r) => r.op === "set-keys")); await sleep(1300); // three focus polls
    eq("the helper " + how + " under a draft card: the card and its text stay", [w.c.state.kind, w.c.state.text, w.c.away, w.win.isVisible()], ["previewing", "one two", null, true]);
    ok(w.kid.reqs.some((r) => r.op === "hud" && r.action === "show") && w.kid.reqs.some((r) => r.op === "swallow"), "... placed again, its keys taken again");
    await w.enter(); eq("... Enter inserts it", w.field, "one two");
  });
  block(async () => {
    // The next helper finds another window in front: that one is not the card's.
    const w = await draft(), was = w.c.native.getActiveWindowHandle();
    w.kid.send({ exit: 3 }); await until(() => w.kids.length === 2 && w.kid.reqs.length > 0); w.kid.send({ active: TERMINAL }); await until(() => w.kid.reqs.some((r) => r.op === "set-keys"));
    await until(() => w.c.away); ok(w.c.native.getActiveWindowHandle() !== was && w.c.state.text === "one two", "another window in front after that: not mistaken for the card's, the draft waits");
    w.kid.send({ active: EDITOR }); await until(() => w.c.native.getActiveWindowHandle() === was);
    ok(await until(() => w.c.away === null) && w.c.state.kind === "previewing", "... and is back with its own window");
  });
  // The desktop refuses the keys.
  for (const [label, badBinds] of [["once", 1], ["for good", 1000]]) block(async () => {
    const w = await app({ times: { NO_TTL: badBinds === 1 ? 400 : 60000 }, fake: { badBinds } }), st = () => w.qw.status();
    await until(() => st().temporary && Object.keys(st().refused).length === 3); // the reasons come a moment later
    eq("keys refused " + label + ": off for now, the reason and the user's choice are known", [st().usable, st().reason, Object.keys(st().refused).sort(), st().failed], [false, "the Quick write keys cannot be set right now", ["card", "dictate", "talk"], false]);
    ok(!w.reqs.some((r) => r.op === "set-keys" && r.dictate === "off"), "... they are not given up");
    eq("... Settings opens: the section is there", await settings(w), { status: "supported" });
    if (badBinds === 1) {
      ok(await until(() => st().running && st().bound.length === 3), "... and the keys are set again, without a switch", st());
      await w.dictate(); eq("... dictation works, same helper", [w.out[0]?.outcome, w.field, w.kids.length, st().reason, st().temporary], ["inserted", "hello world", 1, "", false]);
    } else {
      eq("... tried again, still not", [w.ops().filter((o) => o === "set-keys").length, st().running, st().temporary, st().reason], [2, false, true, "the Quick write keys cannot be set right now"]);
      await settings(w); eq("... not more often than every NO_TTL", w.ops().filter((o) => o === "set-keys").length, 2);
      await w.kid.send({ set: { badBinds: 0 } }); await w.kid.send({ emit: { ev: "caps", caps: { keys: "modifier", stray: true, swallow: true, clipboard: true, hud: "managed", window: true, field: true, setup: [], notes: [] } } });
      ok(await until(() => st().running && st().bound.length === 3), "... until the helper says that keys are possible again");
    }
  });
  block(async () => {
    // KDE asks the user before anybody may press keys.
    const caps = { keys: "modifier", stray: true, swallow: true, clipboard: true, hud: "managed", window: true, field: true, setup: [], notes: [] };
    const step = [{ id: "kde-allow-paste", for: ["paste"], text: "Allow the keyboard control KDE asks for.", run: true }];
    const kde = (paste, setup = [], more = {}, times = {}) => app({ times, env: { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "KDE" }, globals: { __cuWlrootsBridgeBin: undefined, __cuKwinBridgeBin: BRIDGE }, fake: { hello: { ev: "ready", proto: 1, desktop: "kde", caps: { ...caps, ...(paste ? { paste: "unknown" } : {}) } }, activated: { ...caps, ...(paste ? { paste } : {}), setup }, ...more } });
    const seen = async (w) => { await w.sync(); return [w.out[0]?.outcome, w.field, w.ops().filter((o) => o === "paste").length, w.reqs.filter((r) => r.op === "clip-write").map((r) => r.items[0].text)]; };
    const copied = ["copied", "", 0, ["hello world"]], inserted = ["inserted", "hello world", 1, "hello world"];
    for (const paste of ["denied", "failed", "unknown", "", "brand-new"]) {
      const w = await kde(paste, step, { error: { paste: "the keyboard permission was denied" } }); await w.dictate(); await sleep(700);
      eq("KDE, paste " + (paste || "not mentioned") + ": copied, no paste asked for, the old clipboard does not come back", await seen(w), copied);
      eq("... the step is still listed", w.qw.status().caps.setup, step);
    }
    const first = async (w) => { const r = await seen(w); return [...r.slice(0, 3), r[3][0]]; };
    const ready = await kde("ready"); await ready.dictate();
    eq("KDE, paste ready: inserted", await first(ready), inserted);
    const soon = await kde("starting"), going = soon.dictate(); await until(() => soon.ops().includes("probe")); await sleep(60);
    eq("KDE, paste starting: the probe waits", soon.c.state.kind, "opening");
    soon.kid.send({ emit: { ev: "caps", caps: { ...caps, paste: "ready" } } }); await going;
    eq("... allowed in time: inserted", await first(soon), inserted);
    const slow = await kde("starting", [], {}, { PROBE: 700 }); await slow.dictate();
    eq("... not in time: copied", await seen(slow), copied);
    const gone = await kde("starting"); gone.kid.send({ active: TERMINAL }); await gone.sync();
    eq("... other verdicts neither wait nor change", (await gone.a2()).verdict, "terminal");
    const wl = await app({ fake: { hello: { ev: "ready", proto: 1, desktop: "sway", caps } } }); await wl.dictate();
    eq("wlroots-bridge never mentions paste: inserted", await first(wl), inserted);
    const no = await kde("ready", [], { result: { paste: { pasted: false, reason: "cannot read /home/me/keymap" } } }); await no.dictate();
    eq("a refused paste: its reason in the log, once, without the path", no.logged(/paste refused by the helper: cannot read keymap$/), 1);
  });
  block(async () => {
    // Hyprland's self-check: the keys go without a step for the user, and return.
    const w = await app(), caps = { keys: "modifier", stray: true, swallow: true, clipboard: true, hud: "managed", window: true, field: true, setup: [], notes: [] };
    w.hold("dictate", true); await until(() => w.c.state.kind === "listening" && w.c.state.speech);
    await w.kid.send({ set: { recheck: { ...caps, keys: "none" }, error: { "set-keys": "no" } } });
    w.kid.send({ emit: { ev: "caps", caps: { ...caps, keys: "none" } } });
    ok(await until(() => w.real.some((r) => r[0] === "watchVoiceoverStop")), "keys lost in a hold: the microphone closes");
    eq("... cancelled, Settings keeps the section, the reason is known", [w.out[0]?.cancelReason, await settings(w), w.qw.status().reason], ["stray", { status: "supported" }, "the Quick write keys cannot be set right now"]);
    await w.kid.send({ set: { recheck: null, error: {} } }); w.out.length = 0;
    const sets = w.since(), offered = () => sets().filter((r) => r.op === "set-keys").map((r) => [r.talk, r.card, r.dictate]);
    for (const note of ["a", "b", "c"]) await w.kid.send({ emit: { ev: "caps", caps: { ...caps, keys: "none", notes: [note] } } });
    await until(() => w.qw.status().caps.notes[0] === "c"); await w.sync();
    eq("... more events that say no: the keys are not offered on each", offered(), []);
    // The helper binds them by itself after a reload, but reports holds only once
    // it has been given the keys again.
    w.kid.send({ emit: { ev: "caps", caps } }); await until(() => w.qw.status().bound.length === 3); await w.sync();
    eq("... keys possible again: the user's choice is sent once, no toggling", [offered(), w.ops().filter((o) => o === "activate").length], [[["right-control+right-shift", "right-option", "right-control"]], 1]);
    eq("... keys back: shown", await settings(w), { status: "supported" });
    await w.dictate();
    eq("... and dictation works, same helper", [w.out[0]?.outcome, w.field, w.kids.length], ["inserted", "hello world", 1]);
  });
  block(async () => {
    const w = await app({ times: { BEAT: 2500, GRACE: 500, KILL: 500 } }); w.hold("dictate", true);
    await until(() => w.c.state.kind === "listening" && w.c.state.speech);
    process.kill(w.kid.pid, "SIGSTOP");
    ok(await until(() => w.real.some((r) => r[0] === "watchVoiceoverStop")) && w.logged(/quick-write stopped answering during a hold/) === 1 && w.logged(/requests in a row unanswered/) === 0, "helper frozen mid-hold: the microphone closes at the first missed beat");
    eq("... cancelled", [w.out[0]?.outcome, w.out[0]?.cancelReason], ["cancelled", "stray"]);
  });
  block(async () => {
    // The helper dies for good with the key still down; upstream's flash finds none.
    const w = await app({ times: { MAX_FAILS: 1 } });
    w.kid.send({ exit: 1 }); await until(() => w.qw.status().failed);
    w.c.start(void 0, void 0); await until(() => w.logged(/HUD not shown/) === 1);
    ok(w.logged(/HUD not shown/) === 1 && !w.win.calls.some((x) => /^show/.test(x)), "no helper: upstream's HUD is never on the screen", w.win?.calls);
  });
  block(async () => {
    const w = await app(); w.front = { id: 5, isDestroyed: () => false, focus() {} };
    w.hold("dictate", true); await until(() => w.real.some((r) => r[0] === "sableOtterAnnounce")); await w.sync();
    eq("one of Claude's own windows has the focus, the helper says editor: upstream's answer for its own app", [w.real.at(-1)[1], w.ops().some((o) => /clip|paste/.test(o)), w.real.some((r) => /Start$/.test(r[0]))], ["Can\u2019t type here", false, false]);
  });
  for (const [label, set] of [["fails", { error: { "clip-has": "broken", "clip-read-text": "broken", "clip-read": "broken" } }], ["dies", { dieOn: "clip-has" }]]) block(async () => {
    const w = await app(); w.hold("card", true); await until(() => w.c.state.kind === "composing"); w.hold("card", false); await until(() => w.win?.focused);
    await w.kid.send({ set }); const from = w.since();
    await w.page.paste(); await until(() => from().some((r) => r.op === "clip-has")); await sleep(300);
    eq("Ctrl+V in the card while the helper " + label + ": no chip, the card stays, nothing rejects", [w.c.state.kind, w.c.state.context?.clipboard], ["composing", undefined]);
  });
  block(async () => {
    const w = await app({ times: { PROBE: 700 }, fake: { silent: ["probe"] } }); await w.dictate();
    await w.sync();
    eq("a helper that never answers probes: copied, never pasted", [w.out[0]?.outcome, w.ops().includes("paste")], ["copied", false]);
  });
  block(async () => {
    const w = await app({ fake: { error: { "clip-write": "no selection" } } }); await w.dictate();
    await w.sync();
    eq("the clipboard cannot be written: says so, no paste", [w.out[0]?.outcome, w.ops().includes("paste"), w.c.state.kind, w.c.state.text], ["failed_insert", false, "keeping", "hello world"]);
  });
  // The helper does not press the keys: at once, or at the end of its 2 s behind a restore.
  for (const [reason, ms] of [["the text is not on the clipboard any more", 0], ["the desktop did not answer in time", 2000]]) block(async () => {
    const w = await app({ bar: {}, fake: { result: { paste: { pasted: false, reason } }, delay: { paste: ms } } }); await w.dictate();
    ok(await until(() => w.reqs.filter((r) => r.op === "clip-write").length === 2), "paste refused (" + reason + "): the user's clipboard comes back"); await w.sync();
    eq("... not reported as inserted, the text is on a card", [w.out.map((o) => o.outcome), w.field, w.c.state.kind, w.c.state.text, w.clip[0].text], [["target_changed"], "", "keeping", "hello world", "before"]);
  });
  block(async () => {
    // The clipboard cannot be looked at: the text is never lost without a word.
    const w = await app({ bar: {}, fake: { unknown: true } }); await w.dictate(); await w.sync();
    eq("GNOME does not say what is on the clipboard: nothing touched, the text is on a card", [w.out[0]?.outcome, w.ops().some((o) => /^(paste|clip-write|clip-clear)$/.test(o)), w.c.state.kind, w.c.state.text, w.host.did("passive", "showInactive")], ["failed_insert", false, "keeping", "hello world", true]);
  });
  block(async () => {
    const w = await app(); w.hold("dictate", true);
    await until(() => w.c.state.kind === "listening" && w.c.state.speech);
    w.kid.send({ signal: "SIGKILL" });
    ok(await until(() => w.real.some((r) => r[0] === "watchVoiceoverStop")), "helper dies mid-hold: the microphone closes");
    eq("... cancelled", [w.out[0]?.outcome, w.out[0]?.cancelReason, w.c.state.kind], ["cancelled", "stray", "idle"]);
    await until(() => w.kids.length === 2 && w.kid.reqs.some((r) => r.op === "set-keys")); w.out.length = 0; await sleep(30);
    await w.dictate();
    eq("... and the next dictation works", [w.out[0]?.outcome, w.field], ["inserted", "hello world"]);
  });
  block(async () => {
    const w = await app(); w.hold("dictate", true);
    await until(() => w.c.state.kind === "listening" && w.c.state.speech);
    for (const down of [true, false]) w.kid.send({ emit: { ev: "swallowed", vk: "escape", down } });
    ok(await until(() => w.out.length > 0), "Escape during a hold as KDE reports it");
    eq("... the X11 outcome", [w.out[0].outcome, w.out[0].cancelReason, w.out.length, w.real.at(-1)[0]], ["cancelled", "stray", 1, "watchVoiceoverStop"]);
  });
  // The Custom Shortcuts action "Cancel Quick write", its own code on upstream's
  // own controller, X11 and Wayland, at every stage. Each time: nothing is typed or
  // copied, no answer stored, no request left, the taken keys given back, and the
  // next dictation works.
  const main1 = readFileSync(join(ROOT, "js", "custom_shortcuts_main.js"), "utf8"), cut = main1.slice(main1.indexOf("  function cancelQuickWrite() {"), main1.indexOf("  // --- Stop Computer Use ----"));
  for (const [route, opts] of [["Wayland", {}], ["X11", { env: { XDG_SESSION_TYPE: "x11" } }]]) block(async () => {
    const x11 = route === "X11", ok3 = (label, ...a) => eq(route + ", cancel " + label, ...a);
    const start = async (config) => {
      const w = await app(opts, config); w.choices = []; w.c.on("windowChoice", (o) => w.choices.push(o));
      if (x11) for (const k of ["sableOtterSwallow", "sableOtterSwallowOff"]) w.native[k] = (...a) => w.real.push([k, ...a]);
      w.global.__cdbQuickWriteController = w.c; w.cancel = new Function("globalThis", cut + "return cancelQuickWrite();").bind(null, w.global);
      return w;
    };
    const speak = async (w) => { w.hold("dictate", true); await until(() => w.c.state.kind === "listening" && w.c.state.speech); for (let i = 0; i < 4; i++) w.pcm(Buffer.alloc(1920, 9)); await sleep(720); w.hold("dictate", false); };
    // The box is up once the keyboard is asked for it. claude-native does that on X11; the stand-in for it only takes notes.
    const card = async (w) => { const asked = () => w.real.filter((r) => r[0] === "focusWindow" && r[1] === 3).length, n = asked(); w.hold("card", true); await until(() => w.c.state.kind === "composing"); w.hold("card", false); await until(() => (x11 ? asked() > n : w.win?.focused)); };
    // What reached the desktop: pastes, clipboard writes, and whether keys are still taken.
    const traces = async (w) => { await sleep(300); if (!x11) await w.sync(); const keys = x11 ? w.real.map((r) => r[0]).filter((n) => /Swallow/.test(n)) : w.ops().filter((o) => /^swallow/.test(o)); return x11 ? [w.real.filter((r) => /Paste|Copy/.test(r[0])).length, w.electron.clipboard.log.filter((k) => /write|clear/.test(k)).length, w.x11clip, keys.at(-1)] : [w.ops().filter((o) => o === "paste").length, w.ops().filter((o) => /^clip-(write|clear)/.test(o)).length, w.field, keys.at(-1)]; };
    const clean = x11 ? [0, 0, "x11 before", "sableOtterSwallowOff"] : [0, 0, "", "swallow-off"];
    const works = async (w, label) => { w.gap = null; w.out.length = 0; w.asked = null; await speak(w); await until(() => w.asked || w.out.length > 0); if (w.asked) await w.c.completeRequest(w.asked.requestId, "write", "hello world"); await until(() => w.out.length > 0); ok3(label + ": the next dictation works", w.out[0]?.outcome, "inserted"); };
    const cancelled = [["cancelled", "escape"]], outs = (w) => w.out.map((o) => [o.outcome, o.cancelReason]);
    block(async () => {
      const w = await start();
      ok3("while idle does nothing", [w.cancel(), w.c.state.kind, w.c.hold.strayed, outs(w)], ["", "idle", false, []]);
      w.hold("dictate", true); await until(() => w.c.state.kind === "listening" && w.c.state.speech);
      ok3("in a hold", [w.cancel(), w.c.state.kind, w.c.hold.strayed, outs(w), w.real.some((r) => r[0] === "watchVoiceoverStop"), w.win?.isVisible() ?? false], ["listening", "idle", true, cancelled, true, false]);
      ok3("again: nothing left", w.cancel(), "");
      w.hold("dictate", false);
      ok3("in a hold: no trace after the key is released", [await traces(w), outs(w)], [clean, cancelled]);
      await works(w, "in a hold");
    });
    block(async () => {
      // Upstream waits for an account and lock check before it starts on a hold.
      let go; const w = await start(); w.gap = new Promise((r) => { go = r; });
      w.hold("dictate", true); await until(() => w.c.hold.from > 0);
      const was = w.c.state.kind, said = w.cancel(); go();
      ok3("before upstream has started on the hold", [was, said, await w.going, w.c.state.kind, w.cancel()], ["idle", "starting", "busy", "idle", ""]);
      w.hold("dictate", false); await sleep(60);
      ok3("before the start: microphone never opened, nothing said", [w.real.some((r) => r[0] === "watchVoiceoverStart"), outs(w)], [false, []]);
      await works(w, "before the start");
    });
    block(async () => {
      const w = await start({ cleanUpDictation: true }); w.said = ["um so hello there world this is a test"];
      await speak(w); await until(() => w.asked);
      ok3("during the clean-up", [w.asked?.cleanUp, w.cancel(), w.c.state.kind, outs(w)], [true, "requesting", "idle", cancelled]);
      await w.c.completeRequest(w.asked.requestId, "write", "Hello there, world."); await w.c.failRequest(w.asked.requestId, "");
      ok3("during the clean-up: nothing typed or copied, also when the answer still comes", [await traces(w), outs(w), w.c.state.kind], [clean, cancelled, "idle"]);
      await works(w, "during the clean-up");
    });
    block(async () => {
      const w = await start(); await card(w); await w.page.submit("write a haiku"); await until(() => w.asked);
      ok3("while Claude writes", [w.cancel(), w.c.state.kind, outs(w)], ["requesting", "idle", cancelled]);
      await w.c.completeRequest(w.asked.requestId, "write", "one two");
      ok3("while Claude writes: the answer is dropped", [await traces(w), w.c.state.kind], [clean, "idle"]);
      await works(w, "while Claude writes");
    });
    block(async () => {
      const w = await start({ windowAsk: true }); await card(w);
      ok3("with the empty card open", [w.cancel(), w.c.state.kind, await until(() => !w.win.isVisible()), outs(w)], ["composing", "idle", true, cancelled]); // it fades out
      w.out.length = 0; await card(w); await w.page.submit("write a haiku"); await until(() => w.c.state.kind === "consenting");
      ok3("on the consent card: no answer stored, no request", [w.cancel(), w.c.state.kind, w.choices, w.c.config.windowApps, w.asked, outs(w)], ["consenting", "idle", [], {}, undefined, cancelled]);
      ok3("on the consent card: no trace", [await traces(w), w.asked, w.win.isVisible()], [clean, undefined, false]);
      await works(w, "on the consent card");
    });
    block(async () => {
      const w = await start(); await card(w); await w.page.submit("write a haiku"); await until(() => w.asked);
      await w.c.completeRequest(w.asked.requestId, "write", "one\ntwo"); await until(() => w.c.state.kind === "previewing");
      if (x11) w.native.getActiveWindowHandle = () => 5; else await w.kid.send({ active: TERMINAL });
      w.c.away = { since: Date.now(), returning: false }; w.c.present(); // as when the user goes to another window
      ok3("with a draft that is put away", [await until(() => !w.win.isVisible()), w.cancel(), w.c.state.kind, w.c.away, outs(w)], [true, "previewing", "idle", null, cancelled]);
      ok3("with a draft: no trace", await traces(w), clean);
      if (x11) w.native.getActiveWindowHandle = () => 77; else await w.kid.send({ active: EDITOR });
      w.c.keep("kept words", w.c.lastResult?.context || { probe: await w.c.native.sableOtterProbe(), source: { kind: "none" }, dictation: "insert" }, false, "Nothing was typed");
      ok3("with a card that keeps text", [w.cancel(), w.c.state.kind, await until(() => !w.win.isVisible())], ["keeping", "idle", true]);
      await works(w, "with a card");
    });
  });
  // The screen locks: upstream's own cancel, at every stage. Nothing is typed,
  // copied or left on a card, a late answer included, and a hold after the unlock works.
  for (const [label, kind, config, begin, answer] of [
    ["during a hold", "listening", {}, async (w) => { w.hold("dictate", true); await until(() => w.c.state.kind === "listening" && w.c.state.speech); }],
    ["during the clean-up", "requesting", { cleanUpDictation: true }, async (w) => { w.said = ["um so hello there world this is a test"]; await w.speak(); await until(() => w.asked); }, "Hello there, world."],
    ["while Claude writes", "requesting", {}, async (w) => { await w.card(); await w.page.submit("write a haiku"); await until(() => w.asked); }, "one two"],
    ["with a request card open", "composing", {}, async (w) => { await w.card(); w.page.fieldChanged("half a request"); }],
    ["with a draft card open", "previewing", {}, async (w) => { await w.card(); await w.page.submit("write a haiku"); await until(() => w.asked); await w.c.completeRequest(w.asked.requestId, "write", "one\ntwo"); await until(() => w.c.state.kind === "previewing"); }],
  ]) block(async () => {
    const w = await app({}, config);
    w.speak = async () => { w.hold("dictate", true); await until(() => w.c.state.kind === "listening" && w.c.state.speech); for (let i = 0; i < 4; i++) w.pcm(Buffer.alloc(1920, 9)); await sleep(720); w.hold("dictate", false); };
    w.card = async () => { w.hold("card", true); await until(() => w.c.state.kind === "composing"); w.hold("card", false); await until(() => w.win?.focused); };
    await begin(w);
    const was = w.c.state.kind; await w.kid.send({ emit: { ev: "locked", locked: true } }); await until(() => w.c.state.kind === "idle");
    eq("screen lock " + label + ": upstream's own cancel and reason", [was, w.c.state.kind, w.out.map((o) => [o.outcome, o.cancelReason]), w.c.dropped?.reason], [kind, "idle", [["cancelled", "screen_locked"]], "screen_locked"]);
    if (answer) { await w.c.completeRequest(w.asked.requestId, "write", answer); await w.c.failRequest(w.asked.requestId, ""); }
    if (label === "during a hold") w.hold("dictate", false);
    await sleep(300); await w.sync();
    eq("... nothing typed, copied or kept", [w.ops().filter((o) => o === "paste" || o === "clip-write"), w.field, w.c.state.kind, await until(() => !w.win?.isVisible()), w.out.length], [[], "", "idle", true, 1]);
    await w.kid.send({ emit: { ev: "locked", locked: false } }); w.out.length = 0; w.asked = null; w.said = ["hello world"];
    await w.speak(); await until(() => w.asked || w.out.length > 0); if (w.asked) await w.c.completeRequest(w.asked.requestId, "write", "hello world");
    await until(() => w.out.length > 0);
    eq("... the next hold after the unlock works", [w.out[0]?.outcome, w.field], ["inserted", "hello world"]);
  });
  for (const hudFlag of [false, true]) block(async () => {
    const w = await app({ fake: { hudFlag } }); w.hold("card", true);
    await until(() => w.c.state.kind === "composing"); w.hold("card", false);
    ok(await until(() => w.win?.focused), "type card" + (hudFlag ? "" : " (active event without the hud mark)") + ": the HUD gets the focus on key up");
    await sleep(1300);
    ok(w.c.state.kind === "composing" && w.c.away === null, "... and three focus polls later the card is still up", [w.c.state.kind, w.c.away]);
    // Upstream answers "busy": no probe while the HUD is in front, so what the
    // helper says about that moment never reaches a decision.
    const probes = w.ops().filter((o) => o === "probe").length;
    w.hold("card", true); w.hold("card", false); await w.sync(); await sleep(60); await w.sync();
    eq("... the key again while the card has the focus: same card, no probe", [w.c.state.kind, w.win.focused, w.ops().filter((o) => o === "probe").length], ["composing", true, probes]);
    await w.page.submit("write a haiku");
    ok(await until(() => w.asked), "... submit asks for the text");
    ok(await until(() => w.win.focused === false), "... and hands the focus back");
    await w.c.completeRequest(w.asked.requestId, "write", "one two");
    ok(await until(() => w.c.state.kind === "previewing"), "... the draft is shown");
    // sway reports both edges at the press, back to back; elsewhere they are apart.
    await sleep(520); w.kid.send({ emit: { ev: "swallowed", vk: "return", down: true } }); if (hudFlag) await sleep(520); w.kid.send({ emit: { ev: "swallowed", vk: "return", down: false } });
    ok(await until(() => w.field === "one two"), "... and Enter inserts it", [w.field, w.out]);
    await sleep(700); await w.sync();
    eq("... once" + (hudFlag ? "" : ", with both edges in one go"), [w.field, w.ops().filter((o) => o === "paste").length], ["one two", 1]);
  });
  block(async () => {
    const w = await app(); w.hold("card", true);
    await until(() => w.c.state.kind === "composing"); w.hold("card", false); await until(() => w.win?.focused);
    w.win.focused = false; w.kid.send({ active: TERMINAL });
    ok(await until(() => w.c.state.kind === "idle"), "the user leaves an empty card: closed by the focus watch");
  });
  block(async () => {
    const w = await app({ env: { XDG_SESSION_TYPE: "x11" } });
    await w.dictate();
    eq("X11: inserted through claude-native and Electron's clipboard", [w.out[0]?.outcome, w.real.filter((r) => /Paste|Copy/.test(r[0])).map((r) => r[0]), w.electron.clipboard.log.includes("readText")], ["inserted", ["sableOtterCopy", "sableOtterPaste"], true]);
    eq("... upstream's HUD title, no helper", [w.win.options.title, w.kids.length], ["Claude", 0]);
  });
  block(async () => {
    const w = await app({ bar: {} });
    await w.dictate();
    eq("GNOME, dictation: inserted, bar in its own process, no window here", [w.out[0]?.outcome, w.field, w.win], ["inserted", "hello world", undefined]);
    ok(w.host.did("passive", "showInactive") && !w.host.did("new", "typing"), "... it never took the keyboard");
    w.out = [];
    w.hold("card", true); await until(() => w.c.state.kind === "composing"); w.hold("card", false);
    ok(await until(() => w.c.hud.focused), "GNOME, Type: the box gets the keyboard");
    await sleep(1300);
    eq("... and keeps it over three focus polls", [w.c.state.kind, w.c.away], ["composing", null]);
    await w.page.submit("write a haiku");
    ok(await until(() => w.asked) && (await until(() => !w.c.hud.focused)), "... submit gives it back");
    await w.c.completeRequest(w.asked.requestId, "write", " one two");
    ok(await until(() => w.c.state.kind === "previewing") && (await until(() => w.host.did("passive", "ignore", false))), "... the draft card takes clicks");
    await sleep(520); w.page.button(0);
    ok(await until(() => / one two$/.test(w.field)), "... and a click on Insert inserts it", [w.field, w.out, w.log.slice(-12)]);
    w.hold("card", true); await until(() => w.c.state.kind === "composing"); w.hold("card", false); await until(() => w.c.hud.focused);
    w.host.js("process.kill(process.pid,'SIGKILL')");
    ok(await until(() => w.c.state.kind === "idle"), "GNOME, the bar process dies under the box: the request is cancelled, not stuck");
  });
  // The hint after a dictation, as upstream's HUD page gets it.
  const chord = { hello: { ev: "ready", proto: 1, desktop: "gnome", caps: { keys: "chord", stray: true, swallow: true, clipboard: true, hud: "managed", window: true, field: true } } };
  const bound = (list) => ({ result: { "set-keys": { bound: list, refused: {} } } }), talk = ["right Ctrl", "Shift"], none = { line: "", caps: undefined };
  for (const [label, opts, config, want] of [
    ["both keys bound", {}, {}, { line: "Hold {keys} to change it", caps: talk }],
    ["talk refused, card bound", { fake: bound(["card", "dictate"]) }, {}, { line: "Hold {keys} to change it", caps: ["right Alt"] }],
    ["talk off in Settings", { fake: bound(["card", "dictate"]) }, { holdTalk: "off" }, { line: "Hold {keys} to change it", caps: ["right Alt"] }],
    ["both refused", { fake: bound(["dictate"]) }, {}, none],
    ["keys picked in the desktop's dialog", { fake: chord }, {}, none],
    ["GNOME", { bar: {} }, {}, none],
    ["X11", { env: { XDG_SESSION_TYPE: "x11" } }, {}, { line: "Hold {keys} to change it", caps: talk }],
  ]) block(async () => {
    const w = await app(opts, { ...config, dictateHint: true });
    await w.dictate();
    const pill = w.render.at(-1);
    eq("key hint, " + label, { size: pill.size, badge: pill.badge, line: pill.line, caps: pill.caps }, { size: "pill", badge: "ok", ...want });
  });
  block(async () => {
    const w = await app({ env: { CDB_QUICK_WRITE_WAYLAND: "0" } });
    eq("switched off: left to upstream, which waits for its own flag; nothing of ours started", [!!w.c, w.route, w.kids.length], [false, ["waits for flag 3834698282"], 0]);
    eq("... and Settings says unavailable", await settings(w), { status: "unavailable" });
  });
  block(async () => {
    const w = await app({ env: { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "COSMIC" }, rolledOut: true, theirDesktop: false });
    ok(!w.c && w.logged(/up: \[sableOtter\] unsupported Wayland desktop; not starting/) === 1, "no backend: upstream's own refusal, not started");
  });
}

main().catch((e) => { failures.push("harness error"); console.log("  FAIL harness error -> " + (e && e.stack)); }).finally(async () => {
  await sleep(50);
  rmSync(scratch, { recursive: true, force: true });
  console.log("\n" + pass + " checks passed, " + failures.length + " failed");
  if (failures.length) { console.log("FAILED:\n  " + failures.join("\n  ")); process.exit(1); }
  process.exit(0);
});
