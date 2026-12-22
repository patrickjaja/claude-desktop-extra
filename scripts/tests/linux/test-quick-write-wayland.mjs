#!/usr/bin/env node
// Quick Write ("Dictate anywhere") on KDE Plasma 6 Wayland (#394).
//
// WHY THIS EXISTS
// ---------------
// patches/linux/fix_quick_write_wayland.nim lifts upstream's two Wayland
// refusals and puts js/quick_write_wayland.js between Quick Write's engine and
// its native module. A clean patch run proves neither that X11 is untouched nor
// that the wrapper keeps the engine's contract, so this harness
//   1. runs the compiled patch on a fixture with upstream's shapes
//      (v19.39161.1): all sites, idempotency, a missing site fails,
//   2. runs the module with a fake native module, a fake KWin on a fake bus and
//      fake wl-copy / wl-paste: gates, hold / echo / Escape, target identity,
//      paste, clipboard restore, cleanup, and nothing private in the log.
//
// Exit codes follow the repo convention: 0 = PASS, 3 = SKIP, other = FAIL.

import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, existsSync, accessSync, constants } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const PATCH_BIN = join(ROOT, "patches", "linux", "fix_quick_write_wayland");
const MODULE_JS = readFileSync(join(ROOT, "js", "quick_write_wayland.js"), "utf8");
const nodeRequire = createRequire(import.meta.url);

let pass = 0;
const failures = [];
function check(label, actual, expected) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) { console.log(`  PASS ${label}`); pass++; return; }
  console.log(`  FAIL ${label} -> got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
  failures.push(label);
}
const section = (t) => console.log("\n" + t);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(pred, ms = 5000) {
  const until = Date.now() + ms;
  while (Date.now() < until) { if (pred()) return true; await sleep(20); }
  return pred();
}

try { accessSync(PATCH_BIN, constants.X_OK); } catch {
  console.log(`SKIP: patch binary not compiled: ${PATCH_BIN} (cd patches && make)`);
  process.exit(3);
}

const work = mkdtempSync(join(tmpdir(), "cdb-quick-write-"));
try {
  section("patch application");
  const FIXTURE = [
    `"use strict";async function L2a(){if($g())return{status:"unavailable"};{if(xv())return{status:"unavailable"};let e=await IU(Tza);return e.status==="supported"?await(ls()?.sableOtterAvailable?.())?e:{status:"unavailable"}:e}}`,
    `class Re{async a(e,n){await(this.state.kind==="idle"?this.copyOut(e,n):i.clipboard.writeText(e)),this.emit()}async insert(e){let u=async e=>{if(this.platform.copy?this.platform.copy(e):await i.clipboard.write([]),await i.clipboard.readText()!==e)throw Error("clipboard write did not round-trip")}}async copyOut(e,t){await i.clipboard.writeText(e),this.flash({})}showLanded(e,t){if(t.dictation){let e=this.config.dictateHint&&!t.own?.temporary&&[this.config.holdTalk,this.config.holdCard].find((e=>e!=="off"));this.hud.show(e)}}}`,
    `function rt(){if(t.Inn()){t.qCn.info("[sableOtter] Wayland session; not starting");return}let e=t.rSn(),r=e?.sableOtterPaste;if(!e?.sableOtterStart||!r)return;}`,
  ].join("\n");
  const file = join(work, "index.js");
  const patch = (text) => { writeFileSync(file, text); const r = spawnSync(PATCH_BIN, [file], { encoding: "utf8" }); return { ...r, text: readFileSync(file, "utf8") }; };
  const first = patch(FIXTURE);
  check("exits 0", first.status, 0);
  check("module injected once, after the directive", [first.text.split("__CDB_QUICK_WRITE_WAYLAND__").length - 1, first.text.startsWith(`"use strict";\n// __CDB`)], [1, true]);
  for (const [name, text] of [
    ["A capability", `{if(xv()&&!globalThis.__cdbQuickWrite.supported())return{status:"unavailable"};let e=await IU(Tza);`],
    ["A leaves the gate before it alone", `if($g())return{status:"unavailable"};`],
    ["B start gate", `if(t.Inn()&&!globalThis.__cdbQuickWrite.supported()){t.qCn.info(`],
    ["B native module wrapped", `let e=globalThis.__cdbQuickWrite.native(t.rSn()),r=e?.sableOtterPaste;`],
    ["C clipboard check", `await globalThis.__cdbQuickWrite.readText(i.clipboard)!==e)throw Error(`],
    ["D copied, request open", `:globalThis.__cdbQuickWrite.writeText(i.clipboard,e)),this.emit()`],
    ["F no hint for a key that is off", `this.config.dictateHint&&!globalThis.__cdbQuickWrite.supported()&&!t.own?.temporary&&[`],
    ["E copyOut", `async copyOut(e,t){await globalThis.__cdbQuickWrite.writeText(i.clipboard,e),this.flash(`],
  ]) check(name, first.text.includes(text), true);
  check("patched fixture passes node --check", spawnSync(process.execPath, ["--check", file]).status, 0);
  const second = patch(first.text);
  check("second run: exits 0, no change", [second.status, second.text === first.text], [0, true]);
  const broken = patch(FIXTURE.replace("Wayland session; not starting", "gone"));
  check("a missing site fails and writes nothing", [broken.status, broken.text.includes("__cdbQuickWrite")], [1, false]);

  // ------------------------------------------------------------- the module
  const bin = join(work, "bin"), run = join(work, "run");
  mkdirSync(bin); mkdirSync(run);
  const clip = join(work, "clip"), type = join(work, "type"), args = join(work, "args"), escape = join(work, "escape");
  const script = (name, body) => writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  script("wl-copy", `[ "$1" = --help ] && { echo "--sensitive"; exit 0; }\necho "$*" >> '${args}'\n[ "$1" = --clear ] && { : > '${clip}'; exit 0; }\ncat > '${clip}.n'\nmv '${clip}.n' '${clip}'\nfor a; do t=$a; done\nprintf %s "$t" > '${type}'`);
  script("wl-paste", `[ "$1" = -l ] && { cat '${type}'; exit 0; }\ncat '${clip}'`);
  script("x11-bridge", `echo '{"event":"ready"}'\nn=0\nwhile [ $n -lt 40 ]; do [ -e '${escape}' ] && { echo '{"event":"abort"}'; exit 0; }; sleep 0.05; n=$((n+1)); done`);

  const KDE = { XDG_SESSION_TYPE: "wayland", XDG_CURRENT_DESKTOP: "KDE", KDE_SESSION_VERSION: "6", DISPLAY: ":0" };
  function realm(env) {
    const log = [], calls = [], hud = { title: "Claude", setTitle(t) { this.title = t; }, getNativeWindowHandle: () => { const b = Buffer.alloc(8); b.writeBigInt64LE(42n); return b; } };
    const kwin = { bus: null, script: "", unloaded: 0, closed: false };
    class DBus {
      connect() { kwin.bus = this; return Promise.resolve(":1.7"); }
      _dispatch() {}
      close() { kwin.closed = true; }
      call(m) {
        if (m.member === "loadScript") kwin.script = readFileSync(m.body[0], "utf8");
        if (m.member === "unloadScript") kwin.unloaded++;
        return Promise.resolve({ body: [m.member === "GetNameOwner" ? ":1.2" : m.member === "loadScript" ? 3 : true] });
      }
    }
    const proc = { env: { PATH: `${bin}:/usr/bin:/bin`, XDG_RUNTIME_DIR: run, X11_BRIDGE_BIN: join(bin, "x11-bridge"), ...env }, platform: "linux", pid: 4242, resourcesPath: work };
    const ctx = vm.createContext({
      process: proc, Buffer, setTimeout, clearTimeout, console,
      __cdbDiag: (m) => log.push(m), __cdbKdeGsRebind: { DBus },
      require: (id) => id === "electron" ? { app: { once() {} }, BrowserWindow: { getAllWindows: () => [hud] } } : nodeRequire(id),
    });
    vm.runInContext(MODULE_JS, ctx);
    let emit;
    const x11 = { pid: 0 };
    const native = {
      sableOtterStart: (cb) => { emit = cb; calls.push("start"); }, sableOtterStop: () => calls.push("stop"),
      sableOtterSetKeys: (...k) => calls.push("keys " + k.join()),
      sableOtterProbe: async () => ({ verdict: x11.pid ? "ready" : "unreadable", pid: x11.pid, hwnd: 7, elementId: x11.pid ? "atspi" : "" }),
      sableOtterPaste: async (h) => { calls.push("paste " + h + " " + readFileSync(clip, "utf8")); return true; },
      sableOtterLastResultBeforeCaret: async () => true, sableOtterReadWindow: async () => ({ title: "t", text: "x" }),
      getActiveWindowHandle: () => 7, focusWindow: () => calls.push("focus"), sableOtterAttachHud: () => calls.push("attach"), other: () => "kept",
    };
    const activate = (w, sender = ":1.2") => kwin.bus._dispatch({ type: 1, sender, path: "/cdb/QuickWrite", iface: "org.cdb.QuickWrite", member: "Active", body: [JSON.stringify(w)] });
    return { q: ctx.__cdbQuickWrite, native, log, calls, kwin, hud, activate, x11, emit: (e) => emit(e) };
  }
  const win = (id, cls, extra = {}) => ({ id, pid: 100, cls, name: cls, desktop: cls, x: 0, y: 0, width: 800, height: 600, ...extra });

  section("gates");
  for (const [name, env, want] of [
    ["Plasma 6 Wayland", {}, true],
    ["X11", { XDG_SESSION_TYPE: "x11" }, false],
    ["GNOME", { XDG_CURRENT_DESKTOP: "GNOME" }, false],
    ["Plasma 5", { KDE_SESSION_VERSION: "5" }, false],
    ["no XWayland", { DISPLAY: "" }, false],
    ["opt-out", { CDB_QUICK_WRITE_WAYLAND: "0" }, false],
    ["no wl-clipboard", { PATH: "/nonexistent" }, false],
  ]) {
    const r = realm({ ...KDE, ...env });
    check(name, [r.q.supported(), r.q.native(r.native) === r.native], [want, !want]);
  }
  {
    const r = realm({ ...KDE, XDG_SESSION_TYPE: "x11" }), seen = [];
    const clipboard = { readText: () => "electron", writeText: (t) => seen.push(t) };
    check("X11: Electron's clipboard, no log line", [r.q.readText(clipboard), r.q.writeText(clipboard, "a"), seen, r.log], ["electron", 1, ["a"], []]);
  }

  section("hold, echo and Escape");
  writeFileSync(clip, "users text"); writeFileSync(type, "text/plain");
  const r = realm(KDE), events = [];
  const n = r.q.native(r.native);
  check("other native functions are kept", n.other(), "kept");
  n.sableOtterStart((e) => events.push(e));
  n.sableOtterSetKeys("right-control+right-shift", "right-option", "right-control");
  check("only the dictation key is armed", r.calls, ["start", "keys off,off,right-control"]);
  await waitFor(() => r.log.some((l) => l.includes("KWin script loaded")));
  check("KWin script parses and knows the bar", [spawnSync(process.execPath, ["--check", "-"], { input: r.kwin.script }).status, r.kwin.script.includes("Claude Quick Write") && r.kwin.script.includes("4242")], [0, true]);
  check("the script file is removed", await waitFor(() => spawnSync("ls", [run], { encoding: "utf8" }).stdout === ""), true);
  const down = { kind: "hold", key: "dictate", down: true }, up = { ...down, down: false }, stray = { kind: "stray" };
  r.emit(down); r.emit(stray); r.emit(up);
  check("the echoed masking key is dropped", events.splice(0), [down, up]);
  r.emit(down); r.emit(stray); r.emit(stray); r.emit(up);
  check("a second stray is a real key", events.splice(0), [down, stray, up]);
  r.emit(down); await sleep(200); r.emit(stray); r.emit(up);
  check("a late stray is a real key", events.splice(0), [down, stray, up]);
  r.emit(down); writeFileSync(escape, "");
  await waitFor(() => events.length >= 3);
  check("Escape during the hold is reported", events.splice(0).map((e) => [e.kind, e.vk ?? e.key, e.down]), [["hold", "dictate", true], ["swallowed", "escape", true], ["swallowed", "escape", false]]);
  r.emit(up); events.length = 0; rmSync(escape);

  section("target window");
  check("nothing active", [(await n.sableOtterProbe()).verdict, n.getActiveWindowHandle()], ["no_window", 0]);
  r.activate(win("{a}", "org.kde.konsole"), ":1.99");
  check("another bus peer is ignored", n.getActiveWindowHandle(), 0);
  r.activate(win("{a}", "org.kde.konsole"));
  const a = await n.sableOtterProbe();
  check("Wayland window: ready, with the names upstream's lists use", [a.verdict, a.takesText, a.bundleId], ["ready", true, "org.kde.konsole:konsole"]);
  check("same window, same identity", [n.getActiveWindowHandle() === a.hwnd, (await n.sableOtterProbe()).elementId === a.elementId], [true, true]);
  r.activate(win("{b}", "kate"));
  const b = await n.sableOtterProbe();
  check("another window, another identity", [a.hwnd !== b.hwnd, a.elementId !== b.elementId], [true, true]);
  check("no selection, caret or window text is claimed", [await n.sableOtterLastResultBeforeCaret("x"), await n.sableOtterReadWindow(b.hwnd), "selection" in b], [false, null, false]);
  r.activate(win("{c}", "claude", { pid: 4242 }));
  check("Claude's own window", (await n.sableOtterProbe()).verdict, "own_process");
  r.activate(win("{d}", "xterm")); r.x11.pid = 100;
  const d = await n.sableOtterProbe();
  check("X11 window: upstream's own answer with our handle", [d.elementId, d.hwnd === n.getActiveWindowHandle(), await n.sableOtterLastResultBeforeCaret("x")], ["atspi", true, true]);
  r.x11.pid = 0;
  n.sableOtterAttachHud(42, d.hwnd);
  check("the bar gets the title the script looks for", [r.hud.title, r.calls.includes("attach")], ["Claude Quick Write", false]);

  section("paste and clipboard");
  r.activate(win("{b}", "kate")); r.calls.length = 0;
  n.sableOtterCopy("dictated words");
  check("read back waits for the write", await r.q.readText({}), "dictated words");
  check("kept out of the clipboard history", readFileSync(args, "utf8").includes("--sensitive"), true);
  check("pastes with the native handle", [await n.sableOtterPaste(b.hwnd, false), r.calls], [true, ["paste 7 dictated words"]]);
  check("the user's clipboard comes back", await waitFor(() => readFileSync(clip, "utf8") === "users text", 3000), true);
  check("window changed: no paste", [await n.sableOtterPaste(a.hwnd, false), r.calls.length], [false, 1]);
  n.sableOtterCopy("two"); await r.q.readText({}); await n.sableOtterPaste(b.hwnd, false);
  writeFileSync(clip, "copied meanwhile"); await sleep(1300);
  check("a newer copy is not overwritten", readFileSync(clip, "utf8"), "copied meanwhile");
  n.sableOtterCopy("three"); await r.q.readText({}); await r.q.writeText({}, "keep this"); await sleep(1300);
  check("a deliberate copy stays", readFileSync(clip, "utf8"), "keep this");

  section("stop");
  n.sableOtterStop();
  await waitFor(() => r.kwin.closed);
  check("script unloaded, bus closed, native stopped", [r.kwin.unloaded, r.kwin.closed, r.calls.at(-1), n.getActiveWindowHandle()], [2, true, "stop", 0]);
  const text = r.log.join("\n");
  check("nothing private in the log", ["dictated", "users text", "kate", "konsole", "keep this"].filter((s) => text.includes(s)), []);
  check("every line carries the tag", r.log.every((l) => l.startsWith("[quick-write] ")), true);
} finally {
  if (existsSync(work)) rmSync(work, { recursive: true, force: true });
}

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length) { console.log("Failed: " + failures.join(", ")); process.exit(1); }
