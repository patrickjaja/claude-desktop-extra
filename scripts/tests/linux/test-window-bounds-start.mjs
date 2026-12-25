#!/usr/bin/env node
// Main window at start: our injected code must never resize the window, so a
// maximized, fullscreen or tiled window keeps the size the desktop gives it
// (issue #403), while the child view is still re-fitted to the content.
//
// patches/linux/fix_window_bounds injects an IIFE on the main window. This
// harness runs the compiled patch against the factory shape it targets and then
// drives the INJECTED code with a fake BrowserWindow and fake timers, replaying
// event orders measured on KWin 6.8.4 (saved normal size 632x720, screen
// 1920x1080):
//
//   [1]  apply on the synthetic shape, idempotent 2nd run, node --check
//   [2]  a bundle carrying a resizing ready-to-show handler fails loud
//   [3]  apply on the real pristine bundle (skipped without tmp/app.asar.contents)
//   [4]  ready-to-show re-fits the child view on its own
//   [5]  the measured start orders: no window resize, child = content size
//   [6]  each re-fit path on its own: state events, the delayed re-fit and
//        the destroyed-window guard
//   [7]  content size changes that only the root view's `bounds-changed`
//        announces (measured on sway): caught, without touching other views
//   [8]  which first child is re-fitted: only one at the origin

import {
  readFileSync, writeFileSync, mkdirSync, rmSync, accessSync, existsSync, readdirSync, constants,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..");
const SKIP_EXIT = 3;
const PATCH_BIN = join(repo, "patches", "linux", "fix_window_bounds");

let pass = 0;
const failures = [];
function check(label, actual, expected) {
  if (actual === expected) {
    console.log(`  PASS ${label} -> ${actual}`);
    pass++;
  } else {
    console.log(`  FAIL ${label} -> got ${actual}, expected ${expected}`);
    failures.push(label);
  }
}

try {
  accessSync(PATCH_BIN, constants.X_OK);
} catch {
  console.log(
    "  SKIP patches/linux/fix_window_bounds is not compiled (run `cd patches && make`)",
  );
  process.exit(SKIP_EXIT);
}

const scratch = join(tmpdir(), `cdb-window-bounds-start-${process.pid}`);
mkdirSync(scratch, { recursive: true });
process.on("exit", () => rmSync(scratch, { recursive: true, force: true }));

function runPatch(name, text) {
  const file = join(scratch, name);
  writeFileSync(file, text);
  const r = spawnSync(PATCH_BIN, [file], { encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr, text: readFileSync(file, "utf8"), file };
}
const nodeCheck = (file) => spawnSync(process.execPath, ["--check", file]).status;
const count = (s, needle) => s.split(needle).length - 1;

// The factory shape named in the patch's comments, plus the Quick Entry hide
// function so the second sub-patch applies.
const SYNTHETIC = [
  "var oo;",
  "function BEe(e){return oo=e,Ar(oo.webContents,kr.MAIN_WINDOW),SEe(oo),oo}",
  "var f=(e=>BEe(new u.BrowserWindow(e)))(kOr({width:632,height:720}));",
  "function hQe(){gQe()||Qe.hide()}",
  "",
].join("\n");

const NEW_HANDLER = '__wb_w.once("ready-to-show",__wb_fasc)';
const OLD_HANDLER =
  '__wb_w.once("ready-to-show",function(){var __wb_s=__wb_w.getSize();' +
  "__wb_w.setSize(__wb_s[0]+1,__wb_s[1]+1);setTimeout(function(){if(__wb_w.isDestroyed())return;" +
  "__wb_w.setSize(__wb_s[0],__wb_s[1]);__wb_fasc()},50)})";

console.log("[1] synthetic factory");
const first = runPatch("synthetic.js", SYNTHETIC);
check("apply exits 0", first.code, 0);
check("positive [OK] for the bounds fix", /\[OK\] Window bounds fix .*injected/.test(first.out), true);
check("ready-to-show handler is the plain re-fit", count(first.text, NEW_HANDLER), 1);
check("patched output passes node --check", nodeCheck(first.file), 0);
const second = runPatch("synthetic-again.js", first.text);
check("second run exits 0", second.code, 0);
check("second run reports already injected", second.out.includes("Window bounds fix already injected"), true);
check("second run changes nothing", second.text === first.text, true);

console.log("[2] a resizing ready-to-show handler is not accepted as applied");
const oldBundle = first.text.replace(NEW_HANDLER, () => OLD_HANDLER);
check("fixture carries the resizing handler", count(oldBundle, OLD_HANDLER), 1);
const stale = runPatch("stale.js", oldBundle);
check("patch exits non-zero", stale.code !== 0, true);
check("patch does not report already injected", stale.out.includes("already injected"), false);

console.log("[3] real pristine bundle");
const buildDir = join(repo, "tmp", "app.asar.contents", ".vite", "build");
if (!existsSync(join(buildDir, "index.js"))) {
  console.log("  SKIP no tmp/app.asar.contents");
} else {
  // Stub + chunks as one file, as scripts/apply_patches.py stages them.
  const chunks = readdirSync(buildDir)
    .filter((n) => /^index.*\.chunk-.*\.js$/.test(n))
    .sort();
  let blob = readFileSync(join(buildDir, "index.js"), "utf8");
  for (const n of chunks) blob += `\n/*__CDB_SPLIT__${n}__*/\n` + readFileSync(join(buildDir, n), "utf8");
  const real = runPatch("real.js", blob);
  check("apply exits 0", real.code, 0);
  check("ready-to-show handler injected once", count(real.text, NEW_HANDLER), 1);
  const part = real.text.split(/\n\/\*__CDB_SPLIT__[^*\n]+?__\*\/\n/).find((p) => p.includes("__wb_fcb"));
  const partFile = join(scratch, "real-part.js");
  writeFileSync(partFile, part ?? "(");
  check("the patched chunk passes node --check", nodeCheck(partFile), 0);
  const again = runPatch("real-again.js", real.text);
  check("second run exits 0 and changes nothing", again.code === 0 && again.text === real.text, true);
}

// --- the injected code against a fake window -------------------------------

const start = first.text.indexOf("SEe(oo),(function(");
const end = first.text.indexOf(",oo}", start);
const iife = start < 0 || end < 0 ? null : first.text.slice(start + "SEe(oo),".length, end);

// State changes made by the harness (desktop and upstream) go through set();
// the recording setters are only ever called by the injected code.
// rootEvents: every size change also fires `bounds-changed` on the root view,
// as a real window does. Off by default so each other re-fit path is proven
// alone. rootOn = false: a root view that cannot be listened to.
function rig({ rootEvents = false, rootOn = true } = {}) {
  let now = 0;
  const timers = [];
  const setTimeoutFake = (fn, ms) => timers.push({ at: now + (ms || 0), fn });
  const runAll = () => {
    for (let guard = 0; timers.length && guard < 1000; guard++) {
      timers.sort((a, b) => a.at - b.at);
      const t = timers.shift();
      now = t.at;
      t.fn();
    }
  };

  const win = new EventEmitter();
  const state = { size: [632, 720], maximized: false, fullscreen: false };
  const calls = [];
  // A child view; setBounds records the injected code's calls, place() is the
  // harness (upstream) moving it. Neither fires anything on the root view.
  function view(bounds) {
    const v = {
      bounds: { ...bounds },
      fits: 0,
      getBounds: () => ({ ...v.bounds }),
      setBounds: (b) => { v.fits++; v.bounds = { ...b }; },
      place: (b) => { v.bounds = { ...b }; },
    };
    return v;
  }
  const child = view({ x: 0, y: 0, width: 100, height: 100 });
  const root = new EventEmitter();
  Object.assign(root, {
    children: [child],
    getBounds: () => ({ x: 0, y: 0, width: state.size[0], height: state.size[1] }),
  });
  if (!rootOn) root.on = undefined;
  const lines = [];
  const change = (patch) => {
    const before = state.size.join("x");
    Object.assign(state, patch);
    if (rootEvents && state.size.join("x") !== before) root.emit("bounds-changed");
  };
  Object.assign(win, {
    contentView: root,
    isDestroyed: () => false,
    getSize: () => [...state.size],
    getContentSize: () => [...state.size],
    isMaximized: () => state.maximized,
    isFullScreen: () => state.fullscreen,
    setSize(w, h) { calls.push(`setSize(${w},${h})`); state.size = [w, h]; },
    setContentSize(w, h) { calls.push(`setContentSize(${w},${h})`); state.size = [w, h]; },
    setBounds(b) { calls.push("setBounds"); state.size = [b.width, b.height]; },
    setPosition() { calls.push("setPosition"); },
    maximize() { calls.push("maximize"); },
    unmaximize() { calls.push("unmaximize"); },
  });
  let loadError = "none";
  if (iife) {
    try {
      vm.runInNewContext(iife, {
        oo: win,
        process: { platform: "linux" },
        setTimeout: setTimeoutFake,
        __cdbDiag: (line) => lines.push(line),
      });
    } catch (e) {
      loadError = e.message;
    }
  }
  return {
    win,
    calls,
    child,
    root,
    view,
    lines,
    loadError,
    at: (ms, fn) => setTimeoutFake(fn, ms),
    set: change,
    // A size change announced by the root view alone; answers the error its
    // listeners threw, or "none".
    boundsChanged(size) {
      if (size) state.size = size;
      try {
        root.emit("bounds-changed");
      } catch (e) {
        return e.message;
      }
      return "none";
    },
    destroy() {
      win.isDestroyed = () => true;
      Object.defineProperty(win, "contentView", {
        get() {
          throw new Error("Object has been destroyed");
        },
      });
    },
    size: () => state.size.join("x"),
    childSize: (v = child) => `${v.bounds.width}x${v.bounds.height}`,
    runAll,
  };
}

console.log("[4] ready-to-show re-fits the child view on its own");
check("injected IIFE found", iife !== null, true);
{
  const r = rig();
  check("child view is stale before", r.childSize(), "100x100");
  r.win.emit("ready-to-show");
  check("child view fits right after ready-to-show", r.childSize(), "632x720");
}

console.log("[5] measured start orders");

// Upstream's maximize(): reports maximized at once, with a transient size.
function upstreamMaximize(r) {
  const [w, h] = r.win.getSize();
  r.set({ maximized: true, size: [w + 32, h + 42] });
}
function configure(r, size, ...events) {
  r.set({ size });
  for (const e of events) r.win.emit(e);
}
const MAXED = [1920, 1034];

const ORDERS = [
  ["Wayland, ready-to-show before the maximize", "1920x1034", (r) => {
    r.win.emit("ready-to-show");
    upstreamMaximize(r);
    r.at(10, () => configure(r, MAXED, "maximize", "resize"));
  }],
  ["Wayland, maximized already at ready-to-show", "1920x1034", (r) => {
    r.set({ maximized: true, size: MAXED });
    r.win.emit("ready-to-show");
  }],
  ["Wayland, maximize applied but size still transient at ready-to-show", "1920x1034", (r) => {
    upstreamMaximize(r);
    r.win.emit("ready-to-show");
    r.at(10, () => configure(r, MAXED, "maximize", "resize"));
  }],
  ["Wayland, fullscreen restore", "1920x1080", (r) => {
    r.win.emit("ready-to-show");
    r.set({ fullscreen: true });
    r.at(10, () => configure(r, [1920, 1080], "enter-full-screen", "resize"));
  }],
  ["Wayland, tiled between +0 and +50 ms", "960x1034", (r) => {
    r.win.emit("ready-to-show");
    r.at(20, () => configure(r, [960, 1034], "resize", "move"));
  }],
  ["X11, maximize arrives after ready-to-show", "1920x1034", (r) => {
    r.win.emit("ready-to-show");
    r.at(2, () => {
      r.set({ maximized: true });
      configure(r, MAXED, "maximize", "resize");
    });
  }],
  ["normal start", "632x720", (r) => {
    r.win.emit("ready-to-show");
  }],
];

for (const rootEvents of [false, true]) {
  for (const [label, finalSize, play] of ORDERS) {
    const name = rootEvents ? `${label}, with root view events` : label;
    const r = rig({ rootEvents });
    play(r);
    r.runAll();
    check(`${name}: window calls made by our code`, r.calls.join(" ") || "none", "none");
    check(`${name}: window keeps the desktop's size`, r.size(), finalSize);
    check(`${name}: child view = content size`, r.childSize(), r.size());
  }
}

console.log("[6] each re-fit path on its own");

// At +1000 ms every timer started by ready-to-show has run, so only the event
// can re-fit the child view.
for (const [event, before, after] of [
  ["maximize", [632, 720], MAXED],
  ["unmaximize", MAXED, [632, 720]],
  ["enter-full-screen", [632, 720], [1920, 1080]],
  ["leave-full-screen", [1920, 1080], [632, 720]],
]) {
  const r = rig();
  r.set({ size: before });
  r.win.emit("ready-to-show");
  r.at(1000, () => configure(r, after, event));
  r.runAll();
  check(`late ${event} re-fits the child view`, r.childSize(), after.join("x"));
}

// A size change that no state event announces: the delayed re-fit of
// ready-to-show picks it up.
{
  const r = rig();
  r.win.emit("ready-to-show");
  r.at(100, () => configure(r, [960, 1034], "resize"));
  r.runAll();
  check("resize at +100 ms is re-fitted by the delayed pass", r.childSize(), "960x1034");
}

// The size settles after the state event: the +16 and +150 ms passes follow it.
for (const [settle, look] of [[5, 20], [50, 160]]) {
  const r = rig();
  r.win.emit("ready-to-show");
  r.at(1000, () => {
    r.set({ maximized: true });
    r.win.emit("maximize");
  });
  r.at(1000 + settle, () => r.set({ size: MAXED }));
  let seen;
  r.at(1000 + look, () => (seen = r.childSize()));
  r.runAll();
  check(`size settling ${settle} ms after maximize is fitted by +${look} ms`, seen, "1920x1034");
}

// The window goes away before the delayed passes run.
{
  const r = rig();
  r.win.emit("ready-to-show");
  r.at(5, () => r.destroy());
  let error = "none";
  try {
    r.runAll();
  } catch (e) {
    error = e.message;
  }
  check("delayed passes on a destroyed window do not throw", error, "none");
}

console.log("[7] size changes announced by the root view alone");

const noWindowCalls = (label, r) =>
  check(`${label}: window calls made by our code`, r.calls.join(" ") || "none", "none");
// A started window at +1000 ms: ready-to-show done, every timer drained.
function started(then) {
  const r = rig();
  r.win.emit("ready-to-show");
  r.at(1000, () => then(r));
  r.runAll();
  return r;
}

{
  let fits;
  const r = started((r) => {
    r.set({ maximized: true, size: [1876, 986] });
    r.win.emit("maximize");
    r.at(400, () => {
      fits = r.child.fits;
      r.boundsChanged([1896, 1006]);
    });
  });
  check("growth 400 ms after maximize, no window event: child = content", r.childSize(), "1896x1006");
  check("one setBounds for that growth", r.child.fits - fits, 1);
  noWindowCalls("growth after maximize", r);
}
{
  // Measured hidden start: shown, tiled (resize), maximized, then grown.
  const r = rig();
  r.win.emit("ready-to-show");
  r.at(100, () => {
    r.boundsChanged([1876, 986]);
    r.win.emit("resize");
  });
  r.at(200, () => {
    r.set({ maximized: true });
    r.win.emit("maximize");
  });
  r.at(680, () => r.boundsChanged([1896, 1006]));
  r.runAll();
  check("hidden start: child = content", r.childSize(), "1896x1006");
  check("hidden start: one setBounds each at ready, tile and growth", r.child.fits, 3);
  noWindowCalls("hidden start", r);
}
{
  const r = started((r) => r.boundsChanged());
  check("event without a size change: no setBounds", r.child.fits, 1);
}
{
  // No re-fit has run yet: the child upstream fitted at construction still follows.
  const r = rig();
  r.child.place({ x: 0, y: 0, width: 632, height: 720 });
  check("growth as the first event: no error", r.boundsChanged([1896, 1006]), "none");
  check("growth as the first event: child = content", r.childSize(), "1896x1006");
}
{
  // Another view parked almost off-screen at index 0, the main view at index 1.
  const parkedAt = { x: 1 - 390, y: 1 - 844, width: 390, height: 844 };
  let parked;
  let fits;
  const r = started((r) => {
    parked = r.view(parkedAt);
    r.root.children.unshift(parked);
    fits = r.child.fits;
    r.boundsChanged([960, 1034]);
  });
  check("parked view at index 0: not touched", parked.fits, 0);
  check("parked view at index 0: bounds unchanged", JSON.stringify(parked.bounds), JSON.stringify(parkedAt));
  check("parked view at index 0: main view not touched", r.child.fits - fits, 0);
  noWindowCalls("parked view", r);
}
{
  // Upstream's resize handler fits the child before our listener runs.
  let fits;
  let afterFirst;
  const r = started((r) => {
    fits = r.child.fits;
    r.child.place({ x: 0, y: 0, width: 960, height: 1034 });
    r.boundsChanged([960, 1034]);
    afterFirst = r.child.fits - fits;
    r.at(100, () => r.boundsChanged([980, 1054]));
  });
  check("child already fitted by upstream: no setBounds", afterFirst, 0);
  check("the following growth is still caught", r.childSize(), "980x1054");
  noWindowCalls("fitted by upstream", r);
}
{
  const r = started((r) => r.destroy());
  check("bounds-changed on a destroyed window does not throw", r.boundsChanged(), "none");
}
{
  const r = rig();
  check("no diag line before the first event", r.lines.length, 0);
  for (const size of [[700, 700], [700, 700], [800, 800], [900, 900]]) r.boundsChanged(size);
  check("diag line exactly once for many events", r.lines.length, 1);
  check("diag line text", r.lines[0], "[window-bounds] root view bounds-changed hook live");
}
{
  const r = rig({ rootOn: false });
  check("a root view without listeners does not break the factory", r.loadError, "none");
  check("...and the missing hook is logged once", r.lines.length, 1);
  check(
    "...naming the failure",
    (r.lines[0] ?? "").startsWith("[window-bounds] root view hook failed: "),
    true,
  );
  r.win.emit("ready-to-show");
  check("...and ready-to-show still re-fits", r.childSize(), "632x720");
}

console.log("[8] which first child is re-fitted");

const parkedRect = { x: 1 - 390, y: 1 - 844, width: 390, height: 844 };
{
  // A parked view at index 0 while the state events re-fit, then grows.
  let parked;
  let fits;
  const r = started((r) => {
    parked = r.view(parkedRect);
    r.root.children.unshift(parked);
    r.set({ maximized: true, size: [1876, 986] });
    r.win.emit("maximize");
    r.at(400, () => {
      fits = parked.fits;
      r.boundsChanged([1896, 1006]);
    });
  });
  check("parked view through maximize: no setBounds", fits, 0);
  check("parked view through the following growth: no setBounds", parked.fits, 0);
  check("parked view keeps its bounds", JSON.stringify(parked.bounds), JSON.stringify(parkedRect));
  noWindowCalls("parked view and maximize", r);
}

// A first child the event must leave alone, although the size changes.
for (const [label, bounds] of [
  ["child off the origin with the previous size", { x: -389, y: -843, width: 632, height: 720 }],
  ["child at the origin with the previous width, another height", { x: 0, y: 0, width: 632, height: 500 }],
]) {
  const r = rig();
  r.child.place(bounds);
  check(`${label}: no error`, r.boundsChanged([960, 1034]), "none");
  check(`${label}: untouched`, JSON.stringify(r.child.bounds), JSON.stringify(bounds));
}
{
  const r = started((r) => r.boundsChanged([632, 900]));
  check("height-only growth is fitted", r.childSize(), "632x900");
}
{
  let zero;
  let fitsBefore;
  let fitsAfter;
  const r = started((r) => {
    fitsBefore = r.child.fits;
    zero = r.boundsChanged([0, 0]);
    fitsAfter = r.child.fits;
    r.at(100, () => r.boundsChanged([960, 1034]));
  });
  check("0x0 content size: no error", zero, "none");
  check("0x0 content size: no setBounds", fitsAfter - fitsBefore, 0);
  check("the real size after 0x0 is fitted", r.childSize(), "960x1034");
}
{
  // No child yet: the size still counts as the previous one for a child that
  // arrives at it.
  const r = rig();
  r.root.children.length = 0;
  check("event without children: no error", r.boundsChanged([960, 1034]), "none");
  r.child.place({ x: 0, y: 0, width: 960, height: 1034 });
  r.root.children.push(r.child);
  r.boundsChanged([980, 1054]);
  check("child added later follows the next growth", r.childSize(), "980x1054");
}

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
