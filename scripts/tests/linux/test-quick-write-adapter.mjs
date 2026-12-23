#!/usr/bin/env node
// Quick write on Wayland (issue #394): js/quick_write_wayland.js, the object
// upstream's controller gets instead of claude-native's X11 half.
//
//   [1] session and backend selection; X11 leaves everything to upstream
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
//   [8] clipboard shapes
//   [9] HUD window
//   [R] the compiled patch on the extract (tmp/app.asar.contents or
//       CDB_BUNDLE_DIR; skipped without one): applies, idempotent, fails loud;
//       then upstream's REAL patched Settings function and controller, driven
//       by the fake child: hold, speak, insert, restore; terminal; card focus;
//       helper death; X11.
//
// The child is a real process (fixtures/quick-write-bridge.mjs) speaking the
// protocol over real pipes. CDB_QW_JS runs another copy of the module (mutation
// checks). Exit codes: 0 = PASS, other = FAIL.

import { readFileSync, readdirSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import net from "node:net";
import util from "node:util";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..", "..", "..");
const require = createRequire(import.meta.url);
const BUILD_DIR = join(process.env.CDB_BUNDLE_DIR || join(ROOT, "tmp", "app.asar.contents"), ".vite", "build");
const MODULE_FILE = join(ROOT, "js", "quick_write_wayland.js");
const MODULE = process.env.CDB_QW_JS || MODULE_FILE;
const PATCH_BIN = process.env.CDB_QW_PATCH_BIN || join(ROOT, "patches", "linux", "fix_quick_write_wayland");
// Generous where a test expects an answer (CI runs many harnesses at once); a
// test about a time limit shortens that one (world({ times })).
const TIMES = "var T = {READY: 20000, ANSWER: 20000, REQUEST: 15000, PROBE: 15000, PASTE: 15000, SETUP: 15000, ACTIVATE: 15000, RESTORE: 6000, CLIPWAIT: 20000, BEAT: 15000, IDLE: 60000, SLOW: 20000, KEEP: 60000, LINGER: 250, YES_TTL: 300000, NO_TTL: 400, BACKOFF: 5, STABLE: 60000, GRACE: 15000, KILL: 15000, MAX_FAILS: 4, MAX_TIMEOUTS: 3};";
const source = readFileSync(MODULE, "utf8").replace(/^ {2}var T = \{.*\};$/m, "  " + TIMES);
if (!source.includes(TIMES)) throw new Error("the module's time table moved");

let pass = 0;
const failures = [];
function ok(cond, label, extra) {
  if (cond) { pass++; console.log("  PASS " + label); }
  else { failures.push(label); console.log("  FAIL " + label + (extra !== undefined ? "  -> " + util.inspect(extra, { depth: 5, breakLength: 200 }) : "")); }
}
const eq = (label, a, b) => ok(util.isDeepStrictEqual(a, b), label, a);
async function part(title, fn) {
  console.log("\n" + title);
  try { await fn(); } catch (e) { ok(false, title + ": ran to its end", e); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 25000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(4)) if (await fn()) return true; return false; }

const scratch = mkdtempSync(join(tmpdir(), "qw-adapter-"));
const BRIDGE = join(scratch, "wlroots-bridge");
writeFileSync(BRIDGE, `#!/bin/sh\nexec '${process.execPath}' '${join(here, "fixtures", "quick-write-bridge.mjs")}' "$@"\n`, { mode: 0o755 });
const EDITOR = 4194307, TERMINAL = 5242883, CLAUDE = 8388611, HUD = 9437187;
const LONG = "Hyprland 0.41 with this configuration (~/.config/hypr/hyprland.conf) was not measured. ".repeat(6);
const SAVED = "application/x-cdb-quick-write-saved";
const HINT = 'electron application/osclipboard;format="x-kde-passwordManagerHint"';
const MARK = 'electron application/osclipboard;format="ClaudePastedText"';
const plainItem = (text) => ({ types: ["text/plain"], getType: async () => new Blob([text], { type: "text/plain" }) });

const worlds = [], early = [];
let sockets = 0;
// One app process: the module in its own global, its own fake desktop.
async function world({ env = {}, fake = {}, globals = {}, start = true, platform = "linux", times = {}, nixos = false, sway = true } = {}) {
  const w = { log: [], reqs: [], kids: [], field: "", events: [], real: [], app: {}, eof: 0 };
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
        if (o.early) early.push(o.early);
        if (o.eof) w.eof++;
        if (o.end) kid.ends.push(o.end);
        if (o.ack) acks.get(o.ack)();
      }
    });
  });
  await new Promise((r) => w.server.listen(path, r));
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
    app: { whenReady: () => Promise.resolve(), on: (e, f) => { w.app[e] = f; }, getAppPath: () => "/app", getAccessibilitySupportFeatures: () => [] },
    screen: { getPrimaryDisplay: () => ({ scaleFactor: 1 }), getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1600, height: 1000 } }), getCursorScreenPoint: () => ({ x: 0, y: 0 }) },
    nativeImage: {},
  };
  w.global = { __cdbDiag: (s) => { w.log.push(String(s)); if (process.env.CDB_QW_TRACE) console.log("    " + (Date.now() % 1e6) + " " + s); }, __cuWlrootsBridgeBin: BRIDGE, __cdbCuDecision: { backend: "wlroots-bridge" }, ...globals };
  const proc = { platform, env: w.env, pid: process.pid, resourcesPath: join(scratch, "none"), once: (e, f) => { w["process." + e] = f; } };
  new Function("require", "process", "globalThis", Object.entries(times).reduce((t, [k, v]) => t.replace(new RegExp("\\b" + k + ": \\d+"), k + ": " + v), sway ? source : source.replace("var SWAY = true;", "var SWAY = false;")))((n) => (n === "electron" ? w.electron : n === "fs" && nixos ? { ...require("fs"), existsSync: (f) => f === "/etc/NIXOS" || existsSync(f) } : require(n)), proc, w.global);
  w.qw = w.global.__cdbQuickWrite;
  const note = (name, r) => function (...a) { w.real.push([name, ...a.filter((x) => typeof x !== "function")]); if (name === "watchVoiceoverSubscribePcm") w.pcm = a[0]; return r; };
  w.native = {
    watchVoiceoverStart: note("watchVoiceoverStart", Promise.resolve(true)), watchVoiceoverStop: note("watchVoiceoverStop"), watchVoiceoverSubscribePcm: note("watchVoiceoverSubscribePcm"),
    sableOtterAnnounce: note("sableOtterAnnounce", true), sableOtterScreenReaderRunning: note("sableOtterScreenReaderRunning", false), somethingElse: note("somethingElse", 7),
  };
  for (const k of ["sableOtterAvailable", "sableOtterReportTaps", "sableOtterStart", "sableOtterSetKeys", "sableOtterStop", "sableOtterProbe", "sableOtterPaste", "sableOtterCopy", "sableOtterSwallow", "sableOtterSwallowOff", "focusWindow", "getActiveWindowHandle", "sableOtterLastResultBeforeCaret", "sableOtterTrimSelection", "sableOtterReadWindow", "sableOtterAttachHud"]) w.native[k] = note(k);
  // A frozen helper that nobody replaces must fail a check, not hang the harness.
  w.sync = () => (w.kid ? Promise.race([w.kid.send({}), sleep(20000)]) : null);
  w.ops = () => w.reqs.map((r) => r.op);
  w.since = () => { const n = w.reqs.length; return () => w.reqs.slice(n); };
  w.logged = (re) => w.log.filter((l) => re.test(l)).length;
  w.ready = () => until(() => w.reqs.some((r) => r.op === "set-keys"));
  w.begin = (n) => { w.a = n; n.sableOtterStart((e) => w.events.push(e)); n.sableOtterSetKeys("right-control+right-shift", "right-option", "right-control"); };
  worlds.push(w);
  if (start) { w.begin(w.qw.native(w.native)); if (!(await w.ready())) console.log("  (helper never got set-keys)", w.log); await until(() => w.a.getActiveWindowHandle() !== 0, 300); }
  return w;
}
const threw = async (f) => { try { await f(); return null; } catch (e) { return e; } };

process.on("unhandledRejection", (e) => ok(false, "no unhandled rejection", e));

async function main() {
  await part("[1] session and backend", async () => {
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
    // This release: sway, Hyprland and KDE Plasma 6.6+. Everything else is refused
    // before any process starts, bridges installed or not, and says why unasked.
    const all = { __cuWlrootsBridgeBin: BRIDGE, __cuGnomeBridgeBin: BRIDGE }, not = (d) => new RegExp("^(Quick write does not support " + d + " yet|Claude Desktop Extra adds no Quick write helper on " + d + ")$"), old = /^Quick write needs KDE Plasma 6\.6 or newer$/, nix = /^Quick write on KDE Plasma does not work on NixOS: the helper it needs, kwin-portal-bridge, cannot run there$/;
    for (const [label, env, globals, why] of [
      ["GNOME", { XDG_CURRENT_DESKTOP: "ubuntu:GNOME" }, all, not("GNOME")],
      ["GNOME, bridge cannot run", { XDG_CURRENT_DESKTOP: "GNOME" }, { __cuBridgeFail: { "gnome-portal-bridge": { cause: "GLIBC_2.39 not found" } } }, not("GNOME")],
      ["niri", { XDG_CURRENT_DESKTOP: "niri", NIRI_SOCKET: "/x" }, all, not("niri")],
      ["COSMIC", { XDG_CURRENT_DESKTOP: "COSMIC" }, all, /^Quick write has no support for this Wayland desktop \(cosmic\)$/],
      ["river", { XDG_CURRENT_DESKTOP: "river" }, all, /no support for this Wayland desktop \(river\)$/],
      ["a desktop without a name", {}, all, /^Quick write has no support for this Wayland desktop$/],
      ["KDE older than 6.6", { XDG_CURRENT_DESKTOP: "KDE", KWIN_PORTAL_BRIDGE_BIN: BRIDGE }, all, old],
      ["KDE without the bridge file", { XDG_CURRENT_DESKTOP: "KDE" }, all, /^kwin-portal-bridge not found$/],
      ["KDE, bridge cannot run", { XDG_CURRENT_DESKTOP: "KDE", KWIN_PORTAL_BRIDGE_BIN: BRIDGE }, { __cuBridgeFail: { "kwin-portal-bridge": { cause: "GLIBC_2.39 not found" } } }, /^kwin-portal-bridge cannot run \(GLIBC_2\.39 not found\)$/],
      ["KDE on NixOS, bridge cannot run", { XDG_CURRENT_DESKTOP: "KDE", KWIN_PORTAL_BRIDGE_BIN: BRIDGE }, { __cuBridgeFail: { "kwin-portal-bridge": { cause: "exec failed with ENOENT although the file exists" } } }, nix],
      ["KDE on NixOS, no bridge file", { XDG_CURRENT_DESKTOP: "KDE" }, all, nix],
    ]) {
      const x = await world({ start: false, env: { SWAYSOCK: "", ...env }, globals, nixos: /NixOS/.test(label) });
      const said = x.qw.status();
      eq(label + ": refused", [x.qw.native(x.native), await x.qw.available(), (await x.qw.recheck()).usable, said.provided, x.kids.length], [null, false, false, false, 0]);
      ok(why.test(said.reason), "... and says why", said.reason);
      eq("... left to upstream", [x.qw.provides(), said.upstream, x.qw.clipboard(x.electron) === x.electron.clipboard], [false, /GNOME|KDE/.test(label), true]);
    }
    // The release switch for sway, both ways (the default serves it: everything below).
    const off = await world({ start: false, sway: false });
    eq("SWAY = false: refused before any process, not in the list", [off.qw.native(off.native), await off.qw.available(), off.kids.length, off.qw.status().provided, off.qw.status().supported], [null, false, 0, false, ["KDE Plasma", "Hyprland"]]);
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
    const d = await world({ start: false, env: { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "KDE", KWIN_PORTAL_BRIDGE_BIN: BRIDGE }, globals: { __cdbCuDecision: { target: { kind: "x11" } } } });
    ok(d.qw.native(d.native) !== null, "KDE with a Computer Use background display still finds its own bridge");
    const q = await world({ start: false, globals: { __cdbDiag: undefined } });
    q.qw.native(q.native); q.global.__cdbDiag = (s) => q.log.push(s); await sleep(20); q.qw.native(q.native);
    ok(q.logged(/init: Wayland, wlroots-bridge/) >= 1, "log lines go to __cdbDiag");
  });

  await part("[2] start", async () => {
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
    const l = await world({ times: { RESTORE: 3000 } }), lc = l.qw.clipboard(l.electron), saved = await lc.read();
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

  await part("[3] dictation, the measured call order", async () => {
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

  await part("[4] other targets", async () => {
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

  await part("[5] events", async () => {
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

  await part("[6] active window", async () => {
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

  await part("[7] failures close", async () => {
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
    const gn = await world({ start: false, fake: { hello: { ev: "ready", proto: 1, desktop: "gnome", caps: { keys: "chord", clipboard: true, window: true, hud: "host", setup: [{ id: "x", for: ["keys", "hud"], text: "Do.", run: true }] } } } });
    eq("a helper that wants a HUD host: no step helps, not shown", await gn.qw.available(), false);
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

    // hangs
    const h = await world({ times: { PROBE: 700, PASTE: 900, REQUEST: 2500 }, fake: { silent: ["probe", "clip-has", "last-result"] } }), hc = h.qw.clipboard(h.electron);
    const mute0 = await h.a.sableOtterProbe(); // the helper got it and never answers
    eq("never answered: probe unreadable by its own time limit", [mute0.verdict, mute0.hwnd, h.ops().filter((o) => o === "probe").length, h.logged(/probe failed.*no answer to probe within 700 ms/)], ["unreadable", 0, 1, 1]);
    eq("... last result: no", await h.a.sableOtterLastResultBeforeCaret("x", false), false);
    ok(/no answer to clip-has/.test((await threw(() => hc.has(MARK)))?.message), "... clip-has rejects");
    ok(await until(() => h.logged(/quick-write left 3 requests in a row unanswered/) === 1 && h.kids.length === 2), "three in a row: the helper is replaced", h.log);
    const sp = await world({ times: { REQUEST: 3000 }, fake: { delay: { paste: 3400 } } });
    eq("a paste may take longer than other requests", await sp.a.sableOtterPaste(sp.a.getActiveWindowHandle()), true);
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
    eq("... and then puts the user's clipboard back", [lp.kid.reqs.at(-1).op, lp.kid.reqs.at(-1).items], ["clip-write", [{ mime: "text/plain", text: "before" }]]);
    eq("... nothing was typed, neither text", [lp.field, lp.kids.length], ["", 2]);
    // Not frozen, only slow: it would paste while on its way out.
    const lq = await world({ times: { PASTE: 700 }, fake: { delay: { paste: 2500 }, quitMs: 3500 } }), qc = lq.qw.clipboard(lq.electron), saved = await qc.read();
    lq.a.sableOtterCopy("dictated"); await qc.readText();
    lq.env.QW_FAKE = JSON.stringify({ clip: [] });
    const no = await lq.a.sableOtterPaste(lq.a.getActiveWindowHandle()), alive = spawnSync("kill", ["-0", String(lq.kids[0].pid)]).status === 0;
    eq("a slow paste: reported as not done, and by then that helper is gone", [no, alive], [false, false]);
    if (await qc.has(MARK)) await qc.write(saved); // upstream's restore
    await sleep(2300); await lq.sync();
    eq("... so nothing is ever typed, and the user's clipboard is back", [lq.field, lq.kid.reqs.at(-1).items], ["", [{ mime: "text/plain", text: "before" }]]);
    // The same when something else gives up on the helper first.
    const lr = await world({ times: { PASTE: 9000 }, fake: { delay: { paste: 2000 }, quitMs: 3500 } }), lrp = lr.a.sableOtterPaste(lr.a.getActiveWindowHandle());
    await until(() => lr.ops().includes("paste")); lr.kid.send({ raw: "garbage\n" });
    eq("replaced for another reason with a paste under way: not done, never typed", [await lrp, (await sleep(2200), lr.field)], [false, ""]);
    ok(lr.reqs.filter((x) => x.op === "paste").length === 1, "... and not asked again");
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
    // One hold after another across a new helper: the old one's silence ends nothing.
    const two = await world({ times: { BEAT: 1500 } });
    two.kid.send({ emit: { ev: "hold", key: "talk", down: true } }); await until(() => two.events.length === 1);
    await two.kid.send({ set: { silent: ["swallow-off"] } }); await until(() => two.kid.reqs.at(-1).op === "swallow-off"); two.kid.send({ exit: 1 });
    await until(() => two.kids.length === 2 && two.kid.reqs.some((x) => x.op === "set-keys")); await two.sync();
    two.kid.send({ emit: { ev: "hold", key: "card", down: true } }); await until(() => two.events.length === 4);
    const beats = two.since(); ok(await until(() => beats().filter((x) => x.op === "swallow-off").length >= 2) && two.events.length === 4, "a new hold with the next helper has its own signs of life");
    const calm = await world({ times: { BEAT: 200 } });
    for (const down of [true, false]) calm.kid.send({ emit: { ev: "hold", key: "talk", down } });
    await until(() => calm.events.length === 2); const quietly = calm.since(); await sleep(700); await calm.sync();
    eq("no hold, no signs of life asked", quietly(), []);
    const f = await world({ fake: { error: { "clip-write": "no selection" } } }), fc = f.qw.clipboard(f.electron);
    f.a.sableOtterCopy("lost");
    ok(/no selection/.test((await threw(() => fc.readText()))?.message), "a failed copy fails the read-back");
    eq("... once", await fc.readText(), "before");
    eq("clear() never rejects", await threw(() => fc.clear()), null);
    const late2 = await world({ times: { PROBE: 700 }, fake: { delay: { probe: 2500 } } });
    eq("an answer after the timeout is dropped", [(await late2.a.sableOtterProbe()).verdict, await sleep(2200), late2.kid.closed], ["unreadable", undefined, false]);

    // garbage
    const g = await world({ fake: { garbageOn: "clip-read-text" } }), gc = g.qw.clipboard(g.electron);
    g.a.sableOtterCopy("x");
    ok(!!(await threw(() => gc.readText())), "a cut-off line fails the read-back");
    ok(await until(() => g.kids.length === 2), "... and replaces the helper");
    ok(g.logged(/quick-write wrote an unreadable line \(\d+ characters\)/) === 1 && g.logged(/SECRET/) === 0, "... without logging its content", g.log);
    // ending
    const s = await world({ fake: { quitMs: 300 } });
    s.a.sableOtterStop();
    ok(await until(() => s.kid.closed), "a helper may take its time to clean up");
    eq("... no signal", s.kid.ends, ["clean"]);
    const deaf = await world({ times: { GRACE: 500 }, fake: { ignoreQuit: true } });
    deaf.a.sableOtterStop();
    ok(await until(() => deaf.kid.closed), "one that ignores quit gets SIGTERM");
    eq("... after the wait", [deaf.kid.ends, deaf.logged(/SIGTERM/), deaf.logged(/SIGKILL/)], [["SIGTERM"], 1, 0]);
    const stone = await world({ times: { GRACE: 500, KILL: 500 }, fake: { ignoreQuit: true, ignoreTerm: true } });
    stone.a.sableOtterStop();
    ok(await until(() => stone.kid.closed) && stone.logged(/SIGKILL/) === 1, "... and SIGKILL only when it ignores that too");
    const quit = await world({ times: { GRACE: 9000 }, fake: { quitMs: 600 } });
    quit.app["will-quit"]();
    ok(quit["process.exit"] === undefined, "app quit: nothing hangs on the process exit");
    ok(await until(() => quit.kid.closed), "... the helper has its time to clean up");
    eq("... undisturbed", [quit.kid.ends, quit.logged(/SIG/)], [["clean"], 0]);
    // Nobody of ours is left when Claude has quit: not one that ignores it, not a
    // frozen one. A shell of its own sees to it, this process may be gone by then.
    const left = await world({ times: { GRACE: 600, KILL: 400 }, fake: { ignoreQuit: true, ignoreTerm: true } }), stuck = await world({ times: { GRACE: 600, KILL: 400 } });
    process.kill(stuck.kid.pid, "SIGSTOP");
    for (const x of [left, stuck]) x.app["will-quit"]();
    const there = (x) => existsSync("/proc/" + x.kid.pid);
    ok(await until(() => !there(left) && !there(stuck)), "app quit: a helper that ignores it or hangs is killed");
    ok(!left.logged(/SIG/) && !stuck.logged(/SIG/), "... not by a timer of the app");
    // Frozen with nothing to do: noticed and replaced before the next hold.
    const idle = await world({ times: { IDLE: 400, SLOW: 1500, GRACE: 500, KILL: 300 } }), calls = idle.since();
    ok(await until(() => calls().length >= 2) && calls().every((x) => x.op === "swallow-off"), "active and idle: signs of life, by an empty swallow-off");
    process.kill(idle.kid.pid, "SIGSTOP");
    ok(await until(() => idle.kids.length === 2 && idle.kid.reqs.some((x) => x.op === "set-keys")), "frozen while idle: replaced, keys set");
    eq("... for that reason", [idle.logged(/quick-write stopped answering$/), idle.events], [1, []]);
    idle.a.sableOtterStop(); await until(() => idle.ops().includes("deactivate")); await idle.sync(); const passive = idle.since(); await sleep(600);
    ok(!passive().some((x) => x.op === "swallow-off"), "turned off: no signs of life asked");
    ok(Number(spawnSync("ps", ["-o", "pgid=", "-p", String(g.kid.pid)], { encoding: "utf8" }).stdout) === g.kid.pid, "... in its own process group");
  });

  await part("[7b] setup steps and recheck", async () => {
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

  await part("[7d] caps that change by themselves", async () => {
    const base = { keys: "modifier", stray: true, swallow: true, clipboard: true, hud: "managed", window: true, field: true, setup: [], notes: [] };
    const allow = [{ id: "kde-allow-paste", for: ["paste"], text: "Allow Claude to type.", run: true }];
    for (const paste of ["unknown", "starting", "ready", "denied", "failed"]) {
      const p = await world({ start: false, fake: { hello: { ev: "ready", proto: 1, desktop: "kde", caps: { ...base, paste } } } });
      eq("paste " + paste + ": available", [await p.qw.available(), p.qw.status().caps.paste], [true, paste]);
    }
    const denied = { ...base, paste: "denied", setup: allow };
    const w = await world({ start: false, fake: { hello: { ev: "ready", proto: 1, desktop: "kde", caps: { ...base, paste: "unknown" } }, capsFirst: denied, activated: denied } });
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

  await part("[7c] running a setup step", async () => {
    const good = { keys: "modifier", stray: true, swallow: true, clipboard: true, hud: "managed", window: true, field: true, setup: [], notes: [] };
    const setup = [{ id: "kwin-keys", for: ["keys"], text: "Let Claude see the hold keys.", command: "kwriteconfig6 --file kwinrc x", run: true }, { id: "by-hand", text: "Allow remote interaction.", run: false }];
    const hello = (caps) => ({ hello: { ev: "ready", proto: 1, desktop: "kde", caps } });
    const w = await world({ fake: { ...hello({ ...good, setup }), recheck: good } }), from = w.since();
    eq("steps in status() as they came", w.qw.status().caps.setup, setup);
    eq("desktops this build serves: GNOME is not one yet", w.qw.status().supported, ["KDE Plasma", "sway", "Hyprland"]);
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
    // Not done, failed, never answered.
    const m = await world({ start: false, fake: { ...hello({ ...good, keys: "none", setup }), result: { "setup-run": { done: false, message: "You closed the dialog.", caps: { ...good, keys: "none", setup } } } } });
    await m.qw.available();
    const no = await m.qw.runSetup("kwin-keys");
    eq("the user said no", [no.done, no.message, no.status.running, no.status.caps.setup], [false, "You closed the dialog.", false, setup]);
    ok(await until(() => m.kid.closed), "... the helper that was there for it ends");
    const e = await world({ times: { SETUP: 1500 }, fake: { ...hello({ ...good, setup }), error: { "setup-run": "kwriteconfig6 failed for /home/me/.config/kwinrc" } } });
    const bad = await e.qw.runSetup("kwin-keys");
    eq("the helper reports an error: told to the user and the log, without the path", [bad.done, bad.message, e.logged(/setup-run failed: kwriteconfig6 failed for kwinrc$/)], [false, "kwriteconfig6 failed for kwinrc", 1]);
    await e.kid.send({ set: { error: {}, silent: ["setup-run"] } });
    const late = await e.qw.runSetup("kwin-keys");
    eq("never answered: not done, nothing changed", [late.done, late.status.caps.setup, late.status.running], [false, setup, true]);
    const q = await world({ start: false, times: { LINGER: 2000 }, fake: { ...hello({ ...good, setup }), delay: { "setup-run": 3000 }, recheck: good } });
    await q.qw.available();
    eq("Quick write off: the helper stays as long as the step takes", (await q.qw.runSetup("kwin-keys")).done, true);
    ok(await until(() => q.kid.closed) && q.kids.length === 1, "... and ends after it");
    eq("... active for the step only", q.ops().filter((x) => /activate|setup|set-keys/.test(x)), ["activate", "setup-run", "deactivate"]);
  });

  await part("[8] clipboard shapes", async () => {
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

  await part("[9] HUD window", async () => {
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

  await part("[R] upstream's own controller", realController);
  eq("no helper, in all of this, was asked for anything active before activate", early, []);
}

// ---------------------------------------------------------------- [P]
// The extract, staged as scripts/apply_patches.py does it (stub and chunks as
// one file), patched by the compiled binary and split again.
// CDB_QW_PATCHED=<app.asar.contents> takes a tree all patches ran on instead;
// CDB_QW_UNPATCHED=1 leaves the bundle alone (what fails without the patch).
async function patchedBundle() {
  if (!existsSync(BUILD_DIR)) { console.log("  SKIP no extract under " + BUILD_DIR); return null; }
  if (!existsSync(PATCH_BIN)) { console.log("  SKIP patch not compiled: " + PATCH_BIN); return null; }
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
  const gate = /async function [\w$]+\(\)\{([\w$]+)\.([\w$]+)\(\)&&await ([\w$]+)\(\);let ([\w$]+)=\1\.([\w$]+)\(\),[\w$]+=\4\?\.sableOtterPaste;if\(!\4\?\.sableOtterStart\|\|![\w$]+\)\{\1\.([\w$]+)\.info\(/;
  // The names this version gave to what the controller takes from other chunks.
  const G = one(gate, "init gate"), M = G[1], isWl = G[2], getNative = G[5], logger = G[6];
  // Upstream's own Wayland route: the wait for its rollout flag, the desktops it serves, its chunk.
  const wait = one(new RegExp("async function " + esc(G[3]) + "\\(\\)\\{for\\(;!" + esc(M) + "\\.([\\w$]+)\\(" + esc(M) + "\\.([\\w$]+)\\);\\)\\{let [\\w$]+=Promise\\.withResolvers\\(\\),[\\w$]+=" + esc(M) + "\\.([\\w$]+)\\("), "the wait for the rollout flag");
  const theirs = one(/else if\(await [\w$]+\.([\w$]+)\(\)&&await [\w$]+\.sableOtterAvailable\(\)\)\{let\{onWayland:[\w$]+\}=await Promise\.resolve\(\)\.then\(\(\(\)=>require\("([^"]+)"\)\)\)/, "upstream's Wayland route");
  const main = one(new RegExp("[\\s,;]" + esc(M) + '=require\\("([^"]+)"\\)'), "main chunk")[1];
  const glue = one(/([\w$]+)\.initSableOtter\(new /, "glue")[1], gluePath = one(new RegExp("[\\s,;]" + esc(glue) + '=require\\("([^"]+)"\\)'), "glue chunk")[1];
  const name = { sleep: one(/this\.native\.focusWindow\([\w$.]+\),await [\w$]+\.([\w$]+)\(60\)/, "sleep")[1], bridge: one(/=[\w$]+\.([\w$]+)\([\w$]+,"SableOtterHud"/, "page bridge")[1], creds: one(/let ([\w$]+)=await [\w$]+\.([\w$]+)\([\w$]+\);if\([\w$]+!==[\w$]+\)return null;if\(!\1\)/, "speech credentials")[2], speech: one(/\.socket=await [\w$]+\.([\w$]+)\(\{/, "speech socket")[1] };
  code = parts.get(file);
  eq("the bundle head carries this very module", parts.get("index.js").split(readFileSync(MODULE_FILE, "utf8")).length, 2);

  // B, R: upstream's Settings function with the account and desktop checks it
  // calls, cut out of the patched main chunk and run together.
  const mainCode = [...parts.values()].find((c) => c.includes("sableOtterAvailable?.()"));
  const fnAt = (from) => { let end = mainCode.indexOf("{", from), depth = 0; do { depth += { "{": 1, "}": -1 }[mainCode[end]] || 0; end++; } while (depth > 0); return mainCode.slice(from, end); };
  const fnOf = (n, kind = "function ") => { const at = [...mainCode.matchAll(new RegExp("(?:async )?function " + esc(n) + "\\(", "g"))]; if (at.length !== 1) throw new Error("function " + n + ": " + at.length); return fnAt(at[0].index); };
  const fn = fnAt(mainCode.lastIndexOf("async function ", mainCode.indexOf("sableOtterAvailable?.()")));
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
  const GN = { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "ubuntu:GNOME" }, KD = { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "KDE" }, KWIN = { __cuWlrootsBridgeBin: "", __cuKwinBridgeBin: BRIDGE, __cuGnomeBridgeBin: BRIDGE };
  const yes = { status: "supported" }, no = { status: "unavailable" };
  {
    const w = await world({ start: false });
    eq("Settings, Wayland with a backend", [await settings(w), w.kids.length], [yes, 1]);
    eq("... claude-native, upstream's Wayland flag and its desktop check are not asked", [w.real, w.asked], [[], []]);
    eq("... not offered to the account: upstream's answer, helper not asked", [await settings(await world({ start: false }), { pre: false }), worlds.at(-1).kids.length], [no, 0]);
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
    // H: "double tap to keep dictating".
    const latch = new Function("globalThis", pick(/"sableOtterCanLatch",\(\(\)=>[^)]*\)&&([\w$]+)\("4059587315"/, mainCode), "return " + /"sableOtterCanLatch",\(\(\)=>(.*?\|\|void 0)\)/.exec(mainCode)[1]);
    const lw = await world({ start: false }), lx = await world({ start: false, env: { XDG_SESSION_TYPE: "x11" } }), lg = await world({ start: false, env: GN });
    eq("double tap: not offered on our route, upstream's flag decides on X11 and GNOME", [lw, lx, lg].map((x) => [latch(x.global, () => true), latch(x.global, () => false)]), [[undefined, undefined], [true, undefined], [true, undefined]]);
  }

  async function app(opts = {}, config = {}) {
    const w = await world({ ...opts, start: false }), x11 = opts.env?.XDG_SESSION_TYPE === "x11";
    w.route = [];
    if (opts.rolledOut) w.native.sableOtterAvailable = async () => true;
    w.x11clip = "x11 before"; w.out = []; w.said = ["hello world"]; w.render = [];
    if (x11) {
      Object.assign(w.native, { sableOtterStart: (cb) => { w.cb = cb; }, sableOtterPaste: (h) => { w.real.push(["sableOtterPaste", h]); w.xtext = w.x11clip; return true; }, sableOtterCopy: (t) => { w.x11clip = t; w.real.push(["sableOtterCopy"]); return true; }, getActiveWindowHandle: () => 77, focusWindow: (h) => w.real.push(["focusWindow", h]), sableOtterLastResultBeforeCaret: async () => false,
        sableOtterProbe: async () => ({ verdict: "ready", hwnd: 77, pid: 1, exe: "mousepad", bundleId: "mousepad:x", appName: "Mousepad", elementId: "e", takesText: true, window: null, caret: { x: w.xtext ? 9 : 1, y: 1, width: 1, height: 1 } }) });
    }
    const loose = (fixed) => new Proxy(fixed, { get: (t, k) => (k in t ? t[k] : () => undefined) });
    const chunks = {
      [main]: loose({
        [isWl]: w.qw.isWayland, [getNative]: () => w.native,
        [wait[1]]: () => opts.rolledOut === true, [wait[2]]: "3834698282", [wait[3]]: (id) => { w.route.push("waits for flag " + id); return () => {}; }, [theirs[1]]: async () => { w.route.push("desktop asked"); return opts.theirDesktop !== false; }, [logger]: { info: (...a) => w.log.push("up: " + a.join(" ")), warn: (...a) => w.log.push("up: " + util.format(...a)) }, [name.sleep]: sleep,
        [name.bridge]: () => ({ getDispatcher: () => loose({ dispatchRender: (c) => w.render.push(c) }), for: () => ({ setImplementation: (i) => { w.page = i; } }) }),
        [name.creds]: async () => ({}), [name.speech]: async (o) => ({ sendPcm() {}, abort() {}, requestClose: () => { o.onTranscript(w.said.join(" ")); o.onClosed(false); } }),
      }),
      [gluePath]: { initSableOtter: (c) => { w.c = c; } },
      [theirs[2]]: { onWayland: (native, platform) => { w.route.push("onWayland"); w.theirs = { native, platform }; return [native, { ...platform, clipboard: { theirs: true } }]; } },
    };
    const exports = {};
    new Function("require", "globalThis", "process", "__filename", code.replace(/^\(function \([^)]*\) \{/, "(function (exports, module) {").replace(/\}\)\.apply\(this,\s*arguments\);\s*(\/\/.*\s*)*$/, "})(this.e, {});")).call({ e: exports },
      (n) => (n === "electron" ? w.electron : n in chunks ? chunks[n] : n.startsWith("./") ? loose({ a: (x) => ({ default: x }) }) : require(n)), w.global, { ...process, env: w.env }, "x.js");
    await Promise.race([exports.initSableOtterLinux(), sleep(150)]);
    if (!w.c || opts.idle) return w;
    w.c.on("outcome", (o) => w.out.push(o)); w.c.on("transformRequested", (r) => { w.asked = r; });
    // What upstream's glue chunk does with a hold.
    w.c.on("hold", ({ key, down }) => { if (key === "card") { if (down) w.c.compose(false, void 0, void 0); } else if (down) w.going = w.gap ? w.gap.then(() => w.c.start(void 0, void 0)) : w.c.start(void 0, void 0); else w.going?.then(() => w.c.stop()); });
    await w.c.setConfig({ enabled: true, holdTalk: "right-control+right-shift", holdCard: "right-option", holdDictate: "right-control", showLiveWords: true, claudeSites: [], windowAsk: false, windowApps: {}, excludedApps: [], terms: [], cleanUpDictation: false, dictateHint: false, ...config });
    if (!x11 && !(await w.ready())) throw new Error("the helper never got set-keys: " + JSON.stringify(w.log));
    w.a2 = () => w.c.native.sableOtterProbe();
    w.hold = (key, down) => (x11 ? w.cb({ kind: "hold", key, down }) : w.kid.send({ emit: { ev: "hold", key, down } }));
    w.dictate = async () => { w.hold("dictate", true); await until(() => w.c.state.kind === "listening" && w.c.state.speech); for (let i = 0; i < 4; i++) w.pcm(Buffer.alloc(1920, 9)); await sleep(720); w.hold("dictate", false); // upstream holds the audio back for 700 ms
      await until(() => w.out.length > 0, 30000); };
    return w;
  }
  // One route at a time, on the real init function.
  for (const rolledOut of [true, false]) {
    const w = await app({ env: KD, globals: KWIN, rolledOut, idle: true });
    eq("KDE 6.6 with upstream's flag " + (rolledOut ? "on" : "off") + ": our adapter, upstream's Wayland route never entered", [!!w.c, w.route, w.logged(/^\[quick-write\] init: Wayland, kwin-portal-bridge/)], [true, [], 1]);
    ok(w.c.native !== w.native && w.c.native.sableOtterPaste !== w.native.sableOtterPaste, "... the controller has our native object");
  }
  for (const [label, env, opts, route] of [
    ["GNOME, flag on", GN, { rolledOut: true }, ["desktop asked", "onWayland"]],
    ["GNOME, flag on, a version upstream does not serve", GN, { rolledOut: true, theirDesktop: false }, ["desktop asked"]],
    ["GNOME, flag off", GN, {}, ["waits for flag 3834698282"]],
    ["COSMIC, flag on", { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "COSMIC" }, { rolledOut: true, theirDesktop: false }, ["desktop asked"]],
    ["KDE below 6.6, flag on", KD, { rolledOut: true }, ["desktop asked", "onWayland"]],
  ]) {
    const x = await app({ env, globals: { __cuGnomeBridgeBin: BRIDGE, __cuWlrootsBridgeBin: "" }, ...opts, idle: true });
    const reached = route.includes("onWayland");
    eq(label + ": upstream's code decides, nothing of ours started", [x.route, !!x.c, x.kids.length], [route, reached, 0]);
    if (reached) ok(x.theirs.native === x.native && x.c.clipboard.theirs === true && x.qw.clipboard(x.electron) === x.electron.clipboard && !Object.hasOwn(x.qw.hudWindow(x.electron, {}), "getNativeWindowHandle") && x.qw.keyHint("talk", "K") === "K", "... with upstream's native object, clipboard, window and key names");
  }
  {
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
  }
  {
    const w = await app(); await w.kid.send({ active: TERMINAL });
    await w.dictate();
    await w.sync();
    eq("dictation into a terminal: copied, never pasted", [w.out[0]?.outcome, w.ops().includes("paste"), w.reqs.filter((r) => r.op === "clip-write").map((r) => r.items[0].text)], ["copied", false, ["hello world"]]);
  }
  {
    const w = await app({ fake: { error: { "clip-write": "no selection" } } }); await w.kid.send({ active: TERMINAL });
    await w.dictate();
    eq("... and when the helper cannot copy: Electron's clipboard, not lost", [w.out[0]?.outcome, w.x11clip, w.logged(/last resort/)], ["copied", "hello world", 1]);
  }
  {
    const w = await app(), files = [{ mime: "x-special/gnome-copied-files", text: "copy\nfile:///tmp/a" }];
    await w.kid.send({ clip: files });
    await w.dictate();
    ok(await until(() => w.reqs.filter((r) => r.op === "clip-write").length === 2), "dictation with copied files on the clipboard: something is put back", w.ops());
    eq("... the files, whole, through upstream's own save and restore", [w.field, w.reqs.filter((r) => r.op === "clip-write")[1]?.items, w.ops().includes("clip-clear")], ["hello world", files, false]);
  }
  {
    const w = await app({ fake: { result: { "clip-read": { items: [{ mime: "text/plain", text: "caption" }], incomplete: true } } } });
    await w.dictate(); await until(() => w.reqs.filter((r) => r.op === "clip-write").length === 2);
    eq("a clipboard that cannot be saved whole: the text is inserted, the part is put back", [w.out[0]?.outcome, w.field, w.reqs.filter((r) => /clip-(write|clear)/.test(r.op)).map((r) => r.items?.[0].text)], ["inserted", "hello world", ["hello world", "caption"]]);
  }
  {
    const w = await app({ fake: { probe: { exe: "", bundleId: ":" } } }); await w.dictate(); await w.sync();
    eq("an app without a name: copied, never pasted", [w.out[0]?.outcome, w.ops().includes("paste"), w.field], ["copied", false, ""]);
  }
  {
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
  }
  {
    // The helper's own age limit: it answers `pasted:false`.
    const w = await app({ fake: { result: { paste: { pasted: false } } } }); await w.dictate(); await w.sync();
    eq("the helper says it did not paste: the text stays on a card, no second paste, same helper", [w.out[0]?.outcome, w.c.state.kind, w.c.state.text, w.ops().filter((o) => o === "paste").length, w.kids.length], ["target_changed", "keeping", "hello world", 1, 1]);
    w.page.button(0); await until(() => w.out.length > 1 || w.c.state.kind === "idle"); await until(() => w.reqs.some((r) => r.op === "clip-write" && !r.markers.length && r.items[0].text === "hello world"));
    eq("... and its button copies it", [w.reqs.some((r) => r.op === "clip-write" && !r.markers.length && r.items[0].text === "hello world"), w.ops().filter((o) => o === "paste").length], [true, 1]);
  }
  {
    // Given up: Settings keeps the section, because its switch is the retry.
    const w = await app({ times: { MAX_FAILS: 1 } }), on = { enabled: true, holdTalk: "right-control+right-shift", holdCard: "right-option", holdDictate: "right-control", showLiveWords: true, claudeSites: [], windowAsk: false, windowApps: {}, excludedApps: [], terms: [], cleanUpDictation: false, dictateHint: false };
    w.env.QW_FAKE = JSON.stringify({ hello: null, exitAtOnce: 7 }); // what comes next is broken
    w.kid.send({ exit: 7 }); await until(() => w.qw.status().failed);
    const why = w.qw.status().reason;
    eq("given up: Settings still offers Quick write", [await settings(w), w.kids.length], [{ status: "supported" }, 2]);
    eq("... after one passive look, status() has the reason", [w.kid.reqs.filter((r) => r.op !== "quit"), w.qw.status().failed, w.qw.status().usable, w.qw.status().reason, /^wlroots-bridge failed 1 times/.test(why)], [[], true, false, why, true]);
    eq("... asked again at once: no new look", [await settings(w), w.kids.length], [{ status: "supported" }, 2]);
    w.env.QW_FAKE = "{}"; await sleep(450); // NO_TTL is 400 here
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
  }
  // Our text is on the clipboard, and the helper freezes or ends: the user's comes back.
  for (const [label, op, n] of [["at the probe before the paste", "probe", 2], ["at the paste", "paste", 1], ["at the question before the restore", "clip-has", 2], ["at the restore itself", "clip-write", 2]]) for (const how of ["stop", "exit"]) {
    const w = await app({ times: { REQUEST: 1200, PROBE: 1000, PASTE: 1200, GRACE: 400, KILL: 300, SLOW: 2500, IDLE: 1000 } });
    await w.kid.send({ set: { at: [op, n, how] } }); w.env.QW_FAKE = JSON.stringify({ clip: [] });
    await w.dictate();
    ok(await until(() => w.kids.length >= 2 && w.clip.length === 1 && w.clip[0].text === "before"), "helper " + (how === "stop" ? "freezes " : "ends ") + label + ": the user's clipboard comes back", [w.clip, w.log.slice(-14)]);
    await sleep(300); await w.sync();
    eq("... and stays, one paste at most", [w.clip, w.ops().filter((o) => o === "paste").length <= 1, ["", "hello world"].includes(w.field)], [[{ mime: "text/plain", text: "before" }], true, true]);
  }
  {
    const w = await app({ times: { MAX_FAILS: 1 } }); await w.kid.send({ set: { at: ["clip-has", 2, "exit"] } });
    await w.dictate(); await until(() => w.xitems);
    eq("no helper comes back: Electron's own clipboard gets what it can hold, said once", [w.xitems?.map((i) => i.types), await (await w.xitems?.[0].getType("text/plain"))?.text(), w.logged(/last resort/)], [[["text/plain"]], "before", 1]);
  }
  // A draft card and its helper.
  const draft = async (opts) => {
    const w = await app(opts); w.hold("card", true); await until(() => w.c.state.kind === "composing"); w.hold("card", false); await until(() => w.win?.focused);
    await w.page.submit("write a haiku"); await until(() => w.asked && !w.win.focused);
    await w.c.completeRequest(w.asked.requestId, "write", "one two"); await until(() => w.c.state.kind === "previewing"); await sleep(520);
    w.enter = async () => { for (const down of [true, false]) await w.kid.send({ emit: { ev: "swallowed", vk: "return", down } }); await until(() => w.field === "one two" || w.c.state.kind !== "previewing"); await sleep(300); };
    return w;
  };
  {
    const w = await draft({ times: { REQUEST: 700, SLOW: 20000 } });
    await w.kid.send({ set: { delay: { hud: 2500, swallow: 2500 } } }); const from = w.since();
    for (const v of [true, false, true, false]) w.win.setIgnoreMouseEvents(v);
    await until(() => from().filter((r) => r.op === "hud").length === 4); await sleep(1500);
    eq("three requests time out under a card, the helper is only slow: kept, with the draft", [w.kids.length, w.kid.closed, w.c.state.kind, w.c.state.text, w.win.isVisible(), w.logged(/hud failed: no answer/) >= 1], [1, false, "previewing", "one two", true, true]);
    await w.kid.send({ set: { delay: {} } }); await sleep(2000); await w.enter();
    eq("... Enter inserts it", [w.field, w.kids.length], ["one two", 1]);
  }
  for (const how of ["ends", "freezes"]) {
    const w = await draft({ times: { REQUEST: 700, SLOW: 1500, IDLE: 500, GRACE: 300, KILL: 200 } });
    if (how === "ends") w.kid.send({ exit: 3 }); else process.kill(w.kid.pid, "SIGSTOP");
    await until(() => w.kids.length === 2 && w.kid.reqs.some((r) => r.op === "set-keys")); await sleep(1300); // three focus polls
    eq("the helper " + how + " under a draft card: the card and its text stay", [w.c.state.kind, w.c.state.text, w.c.away, w.win.isVisible()], ["previewing", "one two", null, true]);
    ok(w.kid.reqs.some((r) => r.op === "hud" && r.action === "show") && w.kid.reqs.some((r) => r.op === "swallow"), "... placed again, its keys taken again");
    await w.enter(); eq("... Enter inserts it", w.field, "one two");
  }
  {
    // The next helper finds another window in front: that one is not the card's.
    const w = await draft(), was = w.c.native.getActiveWindowHandle();
    w.kid.send({ exit: 3 }); await until(() => w.kids.length === 2 && w.kid.reqs.length > 0); w.kid.send({ active: TERMINAL }); await until(() => w.kid.reqs.some((r) => r.op === "set-keys"));
    await until(() => w.c.away); ok(w.c.native.getActiveWindowHandle() !== was && w.c.state.text === "one two", "another window in front after that: not mistaken for the card's, the draft waits");
    w.kid.send({ active: EDITOR }); await until(() => w.c.native.getActiveWindowHandle() === was);
    ok(await until(() => w.c.away === null) && w.c.state.kind === "previewing", "... and is back with its own window");
  }
  // The desktop refuses the keys.
  for (const [label, badBinds] of [["once", 1], ["for good", 1000]]) {
    const w = await app({ fake: { badBinds } }), st = () => w.qw.status();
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
  }
  {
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
  }
  {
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
  }
  {
    const w = await app({ times: { BEAT: 2500, GRACE: 500, KILL: 500 } }); w.hold("dictate", true);
    await until(() => w.c.state.kind === "listening" && w.c.state.speech);
    process.kill(w.kid.pid, "SIGSTOP");
    ok(await until(() => w.real.some((r) => r[0] === "watchVoiceoverStop")) && w.logged(/quick-write stopped answering during a hold/) === 1 && w.logged(/requests in a row unanswered/) === 0, "helper frozen mid-hold: the microphone closes at the first missed beat");
    eq("... cancelled", [w.out[0]?.outcome, w.out[0]?.cancelReason], ["cancelled", "stray"]);
  }
  {
    // The helper dies for good with the key still down; upstream's flash finds none.
    const w = await app({ times: { MAX_FAILS: 1 } });
    w.kid.send({ exit: 1 }); await until(() => w.qw.status().failed);
    w.c.start(void 0, void 0); await until(() => w.logged(/HUD not shown/) === 1);
    ok(w.logged(/HUD not shown/) === 1 && !w.win.calls.some((x) => /^show/.test(x)), "no helper: upstream's HUD is never on the screen", w.win?.calls);
  }
  {
    const w = await app(); w.front = { id: 5, isDestroyed: () => false, focus() {} };
    w.hold("dictate", true); await until(() => w.real.some((r) => r[0] === "sableOtterAnnounce")); await w.sync();
    eq("one of Claude's own windows has the focus, the helper says editor: upstream's answer for its own app", [w.real.at(-1)[1], w.ops().some((o) => /clip|paste/.test(o)), w.real.some((r) => /Start$/.test(r[0]))], ["Can\u2019t type here", false, false]);
  }
  for (const [label, set] of [["fails", { error: { "clip-has": "broken", "clip-read-text": "broken", "clip-read": "broken" } }], ["dies", { dieOn: "clip-has" }]]) {
    const w = await app(); w.hold("card", true); await until(() => w.c.state.kind === "composing"); w.hold("card", false); await until(() => w.win?.focused);
    await w.kid.send({ set }); const from = w.since();
    await w.page.paste(); await until(() => from().some((r) => r.op === "clip-has")); await sleep(300);
    eq("Ctrl+V in the card while the helper " + label + ": no chip, the card stays, nothing rejects", [w.c.state.kind, w.c.state.context?.clipboard], ["composing", undefined]);
  }
  {
    const w = await app({ times: { PROBE: 700 }, fake: { silent: ["probe"] } }); await w.dictate();
    await w.sync();
    eq("a helper that never answers probes: copied, never pasted", [w.out[0]?.outcome, w.ops().includes("paste")], ["copied", false]);
  }
  {
    const w = await app({ fake: { error: { "clip-write": "no selection" } } }); await w.dictate();
    await w.sync();
    eq("the clipboard cannot be written: says so, no paste", [w.out[0]?.outcome, w.ops().includes("paste"), w.c.state.kind, w.c.state.text], ["failed_insert", false, "keeping", "hello world"]);
  }
  {
    const w = await app(); w.hold("dictate", true);
    await until(() => w.c.state.kind === "listening" && w.c.state.speech);
    w.kid.send({ signal: "SIGKILL" });
    ok(await until(() => w.real.some((r) => r[0] === "watchVoiceoverStop")), "helper dies mid-hold: the microphone closes");
    eq("... cancelled", [w.out[0]?.outcome, w.out[0]?.cancelReason, w.c.state.kind], ["cancelled", "stray", "idle"]);
    await until(() => w.kids.length === 2 && w.kid.reqs.some((r) => r.op === "set-keys")); w.out.length = 0; await sleep(30);
    await w.dictate();
    eq("... and the next dictation works", [w.out[0]?.outcome, w.field], ["inserted", "hello world"]);
  }
  {
    const w = await app(); w.hold("dictate", true);
    await until(() => w.c.state.kind === "listening" && w.c.state.speech);
    for (const down of [true, false]) w.kid.send({ emit: { ev: "swallowed", vk: "escape", down } });
    ok(await until(() => w.out.length > 0), "Escape during a hold as KDE reports it");
    eq("... the X11 outcome", [w.out[0].outcome, w.out[0].cancelReason, w.out.length, w.real.at(-1)[0]], ["cancelled", "stray", 1, "watchVoiceoverStop"]);
  }
  // The Custom Shortcuts action "Cancel Quick write", its own code on upstream's
  // own controller, X11 and Wayland, at every stage. Each time: nothing is typed or
  // copied, no answer stored, no request left, the taken keys given back, and the
  // next dictation works.
  const main1 = readFileSync(join(ROOT, "js", "custom_shortcuts_main.js"), "utf8"), cut = main1.slice(main1.indexOf("  function cancelQuickWrite() {"), main1.indexOf("  // --- Stop Computer Use ----"));
  for (const [route, opts] of [["Wayland", {}], ["X11", { env: { XDG_SESSION_TYPE: "x11" } }]]) {
    const x11 = route === "X11", ok3 = (label, ...a) => eq(route + ", cancel " + label, ...a);
    const start = async (config) => {
      const w = await app(opts, config); w.choices = []; w.c.on("windowChoice", (o) => w.choices.push(o));
      if (x11) for (const k of ["sableOtterSwallow", "sableOtterSwallowOff"]) w.native[k] = (...a) => w.real.push([k, ...a]);
      w.global.__cdbQuickWriteController = w.c; w.cancel = new Function("globalThis", cut + "return cancelQuickWrite();").bind(null, w.global);
      return w;
    };
    const speak = async (w) => { w.hold("dictate", true); await until(() => w.c.state.kind === "listening" && w.c.state.speech); for (let i = 0; i < 4; i++) w.pcm(Buffer.alloc(1920, 9)); await sleep(720); w.hold("dictate", false); };
    const card = async (w) => { w.hold("card", true); await until(() => w.c.state.kind === "composing"); w.hold("card", false); await until(() => w.win?.focused); };
    // What reached the desktop: pastes, clipboard writes, and whether keys are still taken.
    const traces = async (w) => { await sleep(300); if (!x11) await w.sync(); const keys = x11 ? w.real.map((r) => r[0]).filter((n) => /Swallow/.test(n)) : w.ops().filter((o) => /^swallow/.test(o)); return x11 ? [w.real.filter((r) => /Paste|Copy/.test(r[0])).length, w.electron.clipboard.log.filter((k) => /write|clear/.test(k)).length, w.x11clip, keys.at(-1)] : [w.ops().filter((o) => o === "paste").length, w.ops().filter((o) => /^clip-(write|clear)/.test(o)).length, w.field, keys.at(-1)]; };
    const clean = x11 ? [0, 0, "x11 before", "sableOtterSwallowOff"] : [0, 0, "", "swallow-off"];
    const works = async (w, label) => { w.gap = null; w.out.length = 0; w.asked = null; await speak(w); if (w.c.config.cleanUpDictation && await until(() => w.asked, 20000)) await w.c.completeRequest(w.asked.requestId, "write", "hello world"); await until(() => w.out.length > 0); ok3(label + ": the next dictation works", w.out[0]?.outcome, "inserted"); };
    const cancelled = [["cancelled", "escape"]], outs = (w) => w.out.map((o) => [o.outcome, o.cancelReason]);
    {
      const w = await start();
      ok3("while idle does nothing", [w.cancel(), w.c.state.kind, w.c.hold.strayed, outs(w)], ["", "idle", false, []]);
      w.hold("dictate", true); await until(() => w.c.state.kind === "listening" && w.c.state.speech);
      ok3("in a hold", [w.cancel(), w.c.state.kind, w.c.hold.strayed, outs(w), w.real.some((r) => r[0] === "watchVoiceoverStop"), w.win?.isVisible() ?? false], ["listening", "idle", true, cancelled, true, false]);
      ok3("again: nothing left", w.cancel(), "");
      w.hold("dictate", false);
      ok3("in a hold: no trace after the key is released", [await traces(w), outs(w)], [clean, cancelled]);
      await works(w, "in a hold");
    }
    {
      // Upstream waits for an account and lock check before it starts on a hold.
      let go; const w = await start(); w.gap = new Promise((r) => { go = r; });
      w.hold("dictate", true); await until(() => w.c.hold.from > 0);
      const was = w.c.state.kind, said = w.cancel(); go();
      ok3("before upstream has started on the hold", [was, said, await w.going, w.c.state.kind, w.cancel()], ["idle", "starting", "busy", "idle", ""]);
      w.hold("dictate", false); await sleep(60);
      ok3("before the start: microphone never opened, nothing said", [w.real.some((r) => r[0] === "watchVoiceoverStart"), outs(w)], [false, []]);
      await works(w, "before the start");
    }
    {
      const w = await start({ cleanUpDictation: true }); w.said = ["um so hello there world this is a test"];
      await speak(w); await until(() => w.asked);
      ok3("during the clean-up", [w.asked?.cleanUp, w.cancel(), w.c.state.kind, outs(w)], [true, "requesting", "idle", cancelled]);
      await w.c.completeRequest(w.asked.requestId, "write", "Hello there, world."); await w.c.failRequest(w.asked.requestId, "");
      ok3("during the clean-up: nothing typed or copied, also when the answer still comes", [await traces(w), outs(w), w.c.state.kind], [clean, cancelled, "idle"]);
      await works(w, "during the clean-up");
    }
    {
      const w = await start(); await card(w); await w.page.submit("write a haiku"); await until(() => w.asked);
      ok3("while Claude writes", [w.cancel(), w.c.state.kind, outs(w)], ["requesting", "idle", cancelled]);
      await w.c.completeRequest(w.asked.requestId, "write", "one two");
      ok3("while Claude writes: the answer is dropped", [await traces(w), w.c.state.kind], [clean, "idle"]);
      await works(w, "while Claude writes");
    }
    {
      const w = await start({ windowAsk: true }); await card(w);
      ok3("with the empty card open", [w.cancel(), w.c.state.kind, await until(() => !w.win.isVisible(), 2000), outs(w)], ["composing", "idle", true, cancelled]); // it fades out
      w.out.length = 0; await card(w); await w.page.submit("write a haiku"); await until(() => w.c.state.kind === "consenting");
      ok3("on the consent card: no answer stored, no request", [w.cancel(), w.c.state.kind, w.choices, w.c.config.windowApps, w.asked, outs(w)], ["consenting", "idle", [], {}, undefined, cancelled]);
      ok3("on the consent card: no trace", [await traces(w), w.asked, w.win.isVisible()], [clean, undefined, false]);
      await works(w, "on the consent card");
    }
    {
      const w = await start(); await card(w); await w.page.submit("write a haiku"); await until(() => w.asked);
      await w.c.completeRequest(w.asked.requestId, "write", "one\ntwo"); await until(() => w.c.state.kind === "previewing");
      if (x11) w.native.getActiveWindowHandle = () => 5; else await w.kid.send({ active: TERMINAL });
      w.c.away = { since: Date.now(), returning: false }; w.c.present(); // as when the user goes to another window
      ok3("with a draft that is put away", [await until(() => !w.win.isVisible(), 2000), w.cancel(), w.c.state.kind, w.c.away, outs(w)], [true, "previewing", "idle", null, cancelled]);
      ok3("with a draft: no trace", await traces(w), clean);
      if (x11) w.native.getActiveWindowHandle = () => 77; else await w.kid.send({ active: EDITOR });
      w.c.keep("kept words", w.c.lastResult?.context || { probe: await w.c.native.sableOtterProbe(), source: { kind: "none" }, dictation: "insert" }, false, "Nothing was typed");
      ok3("with a card that keeps text", [w.cancel(), w.c.state.kind, await until(() => !w.win.isVisible(), 2000)], ["keeping", "idle", true]);
      await works(w, "with a card");
    }
  }
  // The screen locks: upstream's own cancel, at every stage. Nothing is typed,
  // copied or left on a card, a late answer included, and a hold after the unlock works.
  for (const [label, kind, config, begin, answer] of [
    ["during a hold", "listening", {}, async (w) => { w.hold("dictate", true); await until(() => w.c.state.kind === "listening" && w.c.state.speech); }],
    ["during the clean-up", "requesting", { cleanUpDictation: true }, async (w) => { w.said = ["um so hello there world this is a test"]; await w.speak(); await until(() => w.asked); }, "Hello there, world."],
    ["while Claude writes", "requesting", {}, async (w) => { await w.card(); await w.page.submit("write a haiku"); await until(() => w.asked); }, "one two"],
    ["with a request card open", "composing", {}, async (w) => { await w.card(); w.page.fieldChanged("half a request"); }],
    ["with a draft card open", "previewing", {}, async (w) => { await w.card(); await w.page.submit("write a haiku"); await until(() => w.asked); await w.c.completeRequest(w.asked.requestId, "write", "one\ntwo"); await until(() => w.c.state.kind === "previewing"); }],
  ]) {
    const w = await app({}, config);
    w.speak = async () => { w.hold("dictate", true); await until(() => w.c.state.kind === "listening" && w.c.state.speech); for (let i = 0; i < 4; i++) w.pcm(Buffer.alloc(1920, 9)); await sleep(720); w.hold("dictate", false); };
    w.card = async () => { w.hold("card", true); await until(() => w.c.state.kind === "composing"); w.hold("card", false); await until(() => w.win?.focused); };
    await begin(w);
    const was = w.c.state.kind; await w.kid.send({ emit: { ev: "locked", locked: true } }); await until(() => w.c.state.kind === "idle", 5000);
    eq("screen lock " + label + ": upstream's own cancel and reason", [was, w.c.state.kind, w.out.map((o) => [o.outcome, o.cancelReason]), w.c.dropped?.reason], [kind, "idle", [["cancelled", "screen_locked"]], "screen_locked"]);
    if (answer) { await w.c.completeRequest(w.asked.requestId, "write", answer); await w.c.failRequest(w.asked.requestId, ""); }
    if (label === "during a hold") w.hold("dictate", false);
    await sleep(300); await w.sync();
    eq("... nothing typed, copied or kept", [w.ops().filter((o) => o === "paste" || o === "clip-write"), w.field, w.c.state.kind, await until(() => !w.win?.isVisible(), 2000), w.out.length], [[], "", "idle", true, 1]);
    await w.kid.send({ emit: { ev: "locked", locked: false } }); w.out.length = 0; w.asked = null; w.said = ["hello world"];
    await w.speak(); if (config.cleanUpDictation && await until(() => w.asked, 20000)) await w.c.completeRequest(w.asked.requestId, "write", "hello world");
    await until(() => w.out.length > 0);
    eq("... the next hold after the unlock works", [w.out[0]?.outcome, w.field], ["inserted", "hello world"]);
  }
  for (const hudFlag of [false, true]) {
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
  }
  {
    const w = await app(); w.hold("card", true);
    await until(() => w.c.state.kind === "composing"); w.hold("card", false); await until(() => w.win?.focused);
    w.win.focused = false; w.kid.send({ active: TERMINAL });
    ok(await until(() => w.c.state.kind === "idle"), "the user leaves an empty card: closed by the focus watch");
  }
  {
    const w = await app({ env: { XDG_SESSION_TYPE: "x11" } });
    await w.dictate();
    eq("X11: inserted through claude-native and Electron's clipboard", [w.out[0]?.outcome, w.real.filter((r) => /Paste|Copy/.test(r[0])).map((r) => r[0]), w.electron.clipboard.log.includes("readText")], ["inserted", ["sableOtterCopy", "sableOtterPaste"], true]);
    eq("... upstream's HUD title, no helper", [w.win.options.title, w.kids.length], ["Claude", 0]);
  }
  // The hint after a dictation, as upstream's HUD page gets it.
  const chord = { hello: { ev: "ready", proto: 1, desktop: "gnome", caps: { keys: "chord", stray: true, swallow: true, clipboard: true, hud: "managed", window: true, field: true } } };
  const bound = (list) => ({ result: { "set-keys": { bound: list, refused: {} } } }), talk = ["right Ctrl", "Shift"], none = { line: "", caps: undefined };
  for (const [label, opts, config, want] of [
    ["both keys bound", {}, {}, { line: "Hold {keys} to change it", caps: talk }],
    ["talk refused, card bound", { fake: bound(["card", "dictate"]) }, {}, { line: "Hold {keys} to change it", caps: ["right Alt"] }],
    ["talk off in Settings", { fake: bound(["card", "dictate"]) }, { holdTalk: "off" }, { line: "Hold {keys} to change it", caps: ["right Alt"] }],
    ["both refused", { fake: bound(["dictate"]) }, {}, none],
    ["keys picked in the desktop's dialog", { fake: chord }, {}, none],
    ["X11", { env: { XDG_SESSION_TYPE: "x11" } }, {}, { line: "Hold {keys} to change it", caps: talk }],
  ]) {
    const w = await app(opts, { ...config, dictateHint: true });
    await w.dictate();
    const pill = w.render.at(-1);
    eq("key hint, " + label, { size: pill.size, badge: pill.badge, line: pill.line, caps: pill.caps }, { size: "pill", badge: "ok", ...want });
  }
  {
    const w = await app({ env: { CDB_QUICK_WRITE_WAYLAND: "0" } });
    eq("switched off: left to upstream, which waits for its own flag; nothing of ours started", [!!w.c, w.route, w.kids.length], [false, ["waits for flag 3834698282"], 0]);
    eq("... and Settings says unavailable", await settings(w), { status: "unavailable" });
  }
  {
    const w = await app({ env: { SWAYSOCK: "", XDG_CURRENT_DESKTOP: "COSMIC" }, rolledOut: true, theirDesktop: false });
    ok(!w.c && w.logged(/up: \[sableOtter\] unsupported Wayland desktop; not starting/) === 1, "no backend: upstream's own refusal, not started");
  }
}

main().catch((e) => { failures.push("harness error"); console.log("  FAIL harness error -> " + (e && e.stack)); }).finally(async () => {
  for (const w of worlds) { try { w.app["will-quit"]?.(); w.server.close(); w.kids.forEach((k) => k.s.destroy()); } catch {} }
  await sleep(50);
  rmSync(scratch, { recursive: true, force: true });
  console.log("\n" + pass + " checks passed, " + failures.length + " failed");
  if (failures.length) { console.log("FAILED:\n  " + failures.join("\n  ")); process.exit(1); }
  process.exit(0);
});
