#!/usr/bin/env node
// Popped-out session windows: menus keep working while the main window gets no frames.
//
// WHY THIS EXISTS
// ---------------
// A popped-out Code session is a window.open() child whose React tree runs in
// the main view's realm. Its menus step through open/close with the main
// view's requestAnimationFrame. On native Wayland a main window on a hidden
// workspace gets no frames at all, so the popout's menus stop (#280).
//
// patches/linux/fix_popout_menus_wayland.nim injects js/popout_frames_main.js
// into the bundle head, which executes js/popout_frames_page.js in the main
// view. This harness runs the compiled patch on a bundle-head fixture (markers,
// idempotency, syntax), then drives the page script in a vm with a
// requestAnimationFrame the test controls: frames that never come (hidden on
// Wayland), frames that do come (visible), and a page Chromium reports hidden.
// The main module runs against a fake electron. The last section runs
// claude.ai's own frame wrapper, cut from the bundled ion-dist chunk, together
// with the page script on a simulated clock, in both install orders. It is also
// the pin: when upstream changes that wrapper, it fails.
//
// Exit codes follow the repo convention: 0 = PASS, 3 = SKIP (a section had no
// patch binary or extract and nothing else failed), other = FAIL.

import {
  readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync, existsSync, statSync,
  accessSync, constants,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { openIonDist } from "../lib/ion-dist.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const PATCH_BIN = join(ROOT, "patches", "linux", "fix_popout_menus_wayland");
const MAIN_JS = readFileSync(join(ROOT, "js", "popout_frames_main.js"), "utf8");
const PAGE_JS = readFileSync(join(ROOT, "js", "popout_frames_page.js"), "utf8");
const PLACEHOLDER = '"__CDB_PF_PAGE_SRC__"';
const SKIP_EXIT = 3;

let pass = 0;
let skipped = false;
const failures = [];
function check(label, actual, expected) {
  if (actual === expected) {
    console.log(`  PASS ${label} -> ${JSON.stringify(actual)}`);
    pass++;
    return;
  }
  console.log(`  FAIL ${label} -> got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
  failures.push(label);
}
const same = (label, actual, expected) => check(label, JSON.stringify(actual), JSON.stringify(expected));
const fail = (label, why) => {
  console.log(`  FAIL ${label} -> ${why}`);
  failures.push(label);
};
const skip = (why) => {
  skipped = true;
  console.log(`  SKIP ${why}`);
};
const section = (t) => console.log("\n" + t);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A realm with a requestAnimationFrame the test controls.
function loadPage(visibility = "visible") {
  // A Map, so an id the fake never handed out is ignored like a native one.
  const frames = new Map();
  const timers = new Set();
  let seq = 0;
  const ctx = {
    performance,
    setTimeout: (cb, ms) => {
      const t = setTimeout(() => { timers.delete(t); cb(); }, ms);
      timers.add(t);
      return t;
    },
    clearTimeout: (t) => { timers.delete(t); clearTimeout(t); },
    document: { visibilityState: visibility },
    requestAnimationFrame: (cb) => (frames.set(++seq, cb), seq),
    cancelAnimationFrame: (h) => { frames.delete(h); },
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  const result = vm.runInNewContext(PAGE_JS, ctx);
  return {
    result,
    W: ctx,
    flushFrame: (ts) => {
      const batch = [...frames.values()];
      frames.clear();
      batch.forEach((cb) => cb(ts));
    },
    pendingFrames: () => frames.size,
    pendingTimers: () => timers.size,
  };
}

// ---- fake electron for the main module ---------------------------------------
function loadMain(source, { env = {}, ozone = "wayland" } = {}) {
  const logs = [];
  const handlers = [];
  const app = {
    commandLine: { getSwitchValue: (n) => (n === "ozone-platform" ? ozone : "") },
    whenReady: () => Promise.resolve(),
    on: (ev, cb) => { if (ev === "web-contents-created") handlers.push(cb); },
  };
  const ctx = {
    require: (n) => { if (n !== "electron") throw new Error("unexpected require " + n); return { app }; },
    process: { env },
    setTimeout: () => 0,
    __cdbDiag: (m) => logs.push(m),
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(source, ctx);
  const makeFrame = (url, ran, answers = []) => ({
    url,
    parent: null,
    isDestroyed: () => false,
    executeJavaScript(src) {
      ran.push({ src, url: this.url });
      const a = answers.length ? answers.shift() : "ok";
      return a.startsWith("!") ? Promise.reject(new Error(a.slice(1))) : Promise.resolve(a);
    },
  });
  // `ran`: what the main frame was given; `viaWc`: what went through the
  // WebContents (waits for the load, so it must stay empty). `wcUrl`: getURL()
  // when it differs from the frame's own URL.
  const create = (url, { answers, wcUrl, opener = null, openerThrows, frameThrows } = {}) => {
    const ran = [];
    const viaWc = [];
    const on = {};
    const frame = makeFrame(url, ran, answers);
    const wc = {
      on: (ev, cb) => { (on[ev] ||= []).push(cb); },
      getURL: () => wcUrl ?? frame.url,
      executeJavaScript: (src) => { viaWc.push(src); ran.push({ src, url: frame.url }); return Promise.resolve("ok"); },
      get mainFrame() { if (frameThrows) throw new Error("disposed"); return frame; },
      get opener() { if (openerThrows) throw new Error("disposed"); return opener; },
    };
    handlers.forEach((h) => h({}, wc));
    return { frame, ran, viaWc, emit: (ev) => (on[ev] || []).forEach((cb) => cb({}, frame.url)) };
  };
  return { logs, handlers, create, makeFrame };
}
const mainSource = MAIN_JS.replace(PLACEHOLDER, () => JSON.stringify("PAGE_SENTINEL"));

// ---- simulated main view + pop-out with claude.ai's own wrapper ---------------
// One main thread, one clock. Each window gets a frame every PERIOD ms while the
// compositor sends it frames; a frame that falls into a busy main thread comes
// late, and the missed ones are dropped, as in Chromium.
const PERIOD = 1000 / 60;
function simulate(upstream, pageJs = PAGE_JS) {
  let now = 1000;
  let timerSeq = 0;
  const timers = new Map();
  const makeWindow = (phase) => {
    let next = 1000 + phase;
    let seq = 0;
    return {
      frames: true, // does the compositor send frames?
      requests: new Map(),
      raf(cb) { this.requests.set(++seq, cb); return seq; },
      caf(id) { this.requests.delete(id); },
      due() { return this.frames && this.requests.size ? next : Infinity; },
      phase: () => next,
      align() { while (next <= now) next += PERIOD; },
      run() {
        const batch = this.requests;
        this.requests = new Map();
        const ids = [...batch.keys()];
        const ts = now;
        this.align();
        // Native semantics: a cancel during the frame reaches the rest of it.
        const caf = this.caf;
        this.caf = (id) => { this.requests.delete(id); batch.delete(id); };
        for (const id of ids) { const cb = batch.get(id); batch.delete(id); if (cb) cb(ts); }
        this.caf = caf;
      },
    };
  };
  const main = makeWindow(0);
  const pop = makeWindow(5);
  const popDoc = { hidden: false, focused: true, hasFocus() { return this.focused; } };
  popDoc.defaultView = { requestAnimationFrame: (cb) => pop.raf(cb) };
  const W = {
    performance: { now: () => now },
    document: { visibilityState: "visible" }, // and no body yet
    setTimeout: (cb, ms = 0) => (timers.set(++timerSeq, { at: now + ms, cb }), timerSeq),
    clearTimeout: (id) => { timers.delete(id); },
    requestAnimationFrame: (cb) => main.raf(cb),
    cancelAnimationFrame: (id) => { main.caf(id); },
  };
  W.window = W;
  vm.createContext(W);
  W.open = () => null;
  W.queueMicrotask = queueMicrotask;
  // A message is a task of its own, never throttled or wrapped.
  W.MessageChannel = class {
    constructor() {
      this.port1 = { close() {}, onmessage: null };
      this.port2 = { postMessage: () => { timers.set(++timerSeq, { at: now, cb: () => this.port1.onmessage() }); } };
    }
  };
  if (upstream) vm.runInContext(upstream.code + ";" + (upstream.tapCode || ""), W);
  const sim = {
    W, main, pop, popDoc, timers,
    ours: () => vm.runInContext(pageJs, W),
    // Upstream's own switch: on when a pop-out exists, off when the last closed.
    upstreamOn: () => { W[upstream.docs].add(popDoc); W[upstream.toggle](true); },
    upstreamOff: () => { W[upstream.docs].delete(popDoc); W[upstream.toggle](false); },
    focus: () => { popDoc.focused = true; W[upstream.refocus](); },
    // Upstream's tap wrapper: request function only, given back one task later.
    tap: () => { W[upstream.tap](); },
    // A long task that starts 1 ms after a main frame: the pop-out's frame
    // (phase 5) is then the first one to run when it ends.
    hiccup(ms) {
      sim.advance(0);
      sim.advance(main.phase() - now + 1);
      now += ms;
    },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        for (const w of [main, pop]) if (!w.requests.size || !w.frames) w.align();
        let at = Infinity;
        let run = null;
        for (const w of [main, pop]) if (w.due() < at) { at = w.due(); run = () => w.run(); }
        for (const [id, t] of timers) {
          if (t.at < at) { at = t.at; run = () => { timers.delete(id); t.cb(); }; }
        }
        if (at > end) break;
        // Overdue work runs in the order it was due.
        now = Math.max(now, at);
        run();
      }
      if (now < end) now = end;
    },
    // Callbacks per second of a page loop, and the most runs one request got.
    loop() {
      const st = { on: true, count: 0, maxRuns: 0 };
      const step = () => {
        let runs = 0;
        W.requestAnimationFrame(() => {
          st.maxRuns = Math.max(st.maxRuns, ++runs);
          st.count++;
          if (st.on && st.count < 50000) step();
        });
      };
      step();
      st.rate = (ms = 1000) => {
        const before = st.count;
        sim.advance(ms);
        return Math.round(((st.count - before) * 1000) / ms);
      };
      return st;
    },
  };
  return sim;
}

const work = mkdtempSync(join(tmpdir(), "cdb-popout-frames-"));
try {
  section("patch application");
  let haveBin = true;
  try { accessSync(PATCH_BIN, constants.X_OK); } catch { haveBin = false; }
  if (!haveBin) {
    skip(`patch binary not compiled: ${PATCH_BIN} (cd patches && make)`);
  } else {
    const fixture = join(work, "index.js");
    writeFileSync(fixture, `"use strict";var upstream=1;`);
    const run = () => spawnSync(PATCH_BIN, [fixture], { encoding: "utf8" });
    check("first run exits 0", run().status, 0);
    const patched = readFileSync(fixture, "utf8");
    check("bundle still starts with the strict directive", patched.startsWith(`"use strict";`), true);
    check("main marker present once", patched.split("__CDB_POPOUT_FRAMES__").length - 1, 1);
    check("page marker present once", patched.split("__CDB_PF_PAGE__").length - 1, 1);
    check("patched bundle passes node --check", spawnSync(process.execPath, ["--check", fixture]).status, 0);
    check("second run (idempotent) exits 0", run().status, 0);
    check("idempotent run leaves the file unchanged", readFileSync(fixture, "utf8") === patched, true);
    const half = join(work, "half.js");
    writeFileSync(half, `"use strict";/* __CDB_POPOUT_FRAMES__ */var upstream=1;`);
    check("half-patched bundle fails the patch", spawnSync(PATCH_BIN, [half], { encoding: "utf8" }).status, 1);
    const loaded = loadMain(patched);
    const view = loaded.create("https://claude.ai/new");
    view.emit("dom-ready");
    check("the injected module hands over the page script byte for byte", view.ran[0]?.src === PAGE_JS.replace(/\r/g, ""), true);
  }

  section("page script: frames never arrive, page believes it is visible (hidden Wayland workspace)");
  {
    const { result, W } = loadPage("visible");
    check("script returns ok", result, "ok");
    let ran = 0;
    let stamp = -1;
    W.requestAnimationFrame((ts) => { ran++; stamp = ts; });
    await sleep(40);
    check("not run before the fallback", ran, 0);
    await sleep(150);
    check("fallback timer runs the callback", ran, 1);
    check("fallback passes a numeric timestamp", typeof stamp === "number" && stamp > 0, true);
    W.requestAnimationFrame(() => ran++);
    await sleep(200);
    check("a later batch runs too (no queue stall)", ran, 2);
    check("fallbacks counted", W.__cdbPopoutRaf.fallbacks, 2);
    check("installing twice is a no-op", vm.runInNewContext(PAGE_JS, W), "already");
  }

  section("page script: frames arrive (visible main window)");
  {
    const { W, flushFrame, pendingFrames, pendingTimers } = loadPage("visible");
    await sleep(300); // the one check after an install, and its empty batch
    let ran = 0;
    let stamp;
    W.requestAnimationFrame((ts) => { ran++; stamp = ts; });
    W.requestAnimationFrame(() => ran++);
    check("one real frame request per batch", pendingFrames(), 1);
    flushFrame(12345);
    check("the frame runs both callbacks", ran, 2);
    check("and takes the batch's timer with it", pendingTimers(), 0);
    check("callbacks get the frame timestamp", stamp, 12345);
    await sleep(200);
    check("the timer does not run them again", ran, 2);
    check("frames counted, no fallback", `${W.__cdbPopoutRaf.frames}/${W.__cdbPopoutRaf.fallbacks}`, "1/0");

    // Semantics kept from the native API.
    let cancelled = 0;
    const h = W.requestAnimationFrame(() => cancelled++);
    W.cancelAnimationFrame(h);
    let nested = 0;
    W.requestAnimationFrame(() => { W.requestAnimationFrame(() => nested++); });
    let after = 0;
    W.requestAnimationFrame(() => { throw new Error("boom"); });
    W.requestAnimationFrame(() => after++);
    const errors = [];
    const onUncaught = (e) => errors.push(e.message);
    process.on("uncaughtException", onUncaught);
    flushFrame(1);
    check("cancelled callback does not run", cancelled, 0);
    check("callback registered during a frame waits for the next one", nested, 0);
    check("a throwing callback does not stop the others", after, 1);
    flushFrame(2);
    check("nested callback runs on the next frame", nested, 1);
    await sleep(20);
    process.off("uncaughtException", onUncaught);
    check("the thrown error is reported asynchronously", errors.join(","), "boom");
  }

  section("page script: Chromium reports the page hidden (minimized) - native pause kept");
  {
    const { W, flushFrame } = loadPage("hidden");
    let ran = 0;
    W.requestAnimationFrame(() => ran++);
    await sleep(350);
    check("no fallback while the page is hidden", ran, 0);
    W.document.visibilityState = "visible";
    await sleep(150);
    check("fallback resumes once the page is visible again", ran, 1);
    W.requestAnimationFrame(() => ran++);
    flushFrame(3);
    check("a real frame still runs callbacks while hidden", ran, 2);
  }
  section("page script: request ids and cancels");
  {
    const s = simulate(null);
    let nativeRuns = 0;
    let ourRuns = 0;
    const nativeId = s.W.requestAnimationFrame(() => nativeRuns++);
    check("installs without <html> or <body>", s.ours(), "ok");
    s.W.requestAnimationFrame(() => ourRuns++);
    s.W.cancelAnimationFrame(nativeId);
    s.advance(300);
    check("cancel of a request from before the install reaches the native cancel", nativeRuns, 0);
    s.ours();
    check("a check run leaves no request behind", s.W.__cdbPopoutRaf.live.size, 0);
    s.advance(300);
    const passedOn = [];
    const nativeCancel = s.main.caf;
    s.main.caf = (id) => { passedOn.push(id); nativeCancel.call(s.main, id); };
    s.W.cancelAnimationFrame(s.W.requestAnimationFrame(() => {}));
    s.main.caf = nativeCancel;
    same("our own ids are not passed to the native cancel", passedOn, []);
    s.advance(300);
    check("and does not hit our request with a colliding id", ourRuns, 1);

    let sibling = 0;
    let b;
    s.W.requestAnimationFrame(() => s.W.cancelAnimationFrame(b));
    b = s.W.requestAnimationFrame(() => sibling++);
    s.advance(300);
    check("a callback can cancel a later one of the same frame", sibling, 0);

    // A pointer-move handler: cancel, request again, faster than the fallback.
    s.main.frames = false;
    let moves = 0;
    let h = 0;
    for (let i = 0; i < 50; i++) {
      s.W.cancelAnimationFrame(h);
      h = s.W.requestAnimationFrame(() => moves++);
      s.advance(20);
    }
    check("cancel + request every 20 ms without frames still runs about 10 times a second", moves >= 8 && moves <= 10, true);

    s.advance(200);
    s.W.document.visibilityState = "hidden";
    s.W.cancelAnimationFrame(s.W.requestAnimationFrame(() => {}));
    s.advance(300);
    check("hidden page, everything cancelled: no timer keeps running", s.timers.size, 0);
  }
  {
    // Another wrapper underneath whose cancel loses ids.
    const s = simulate(null);
    s.W.cancelAnimationFrame = () => {};
    s.ours();
    const loop = s.loop();
    s.main.frames = false;
    s.advance(1000);
    s.main.frames = true;
    s.advance(100);
    const rate = loop.rate();
    check(`a lost cancel starts no second chain of frames (${rate}/s)`, rate <= 70, true);
    check("a lost cancel runs no request twice", loop.maxRuns, 1);
  }

  for (const [name, overwritten, installs] of [
    ["nobody touches it", false, 1],
    ["another script overwrites it every time", true, 2],
  ]) {
    // Every write of the request function is an install, nothing else writes it.
    const s = simulate(null);
    let current = s.W.requestAnimationFrame;
    let writes = 0;
    Object.defineProperty(s.W, "requestAnimationFrame", {
      configurable: true,
      get: () => current,
      set: (f) => { writes++; if (!overwritten) current = f; },
    });
    s.ours();
    s.advance(3000);
    same(`one look after an install, ${name} (installs, timers left)`, [writes, s.timers.size], [installs, 0]);
  }

  section("main module with a fake electron");
  {
    check("page-source placeholder occurs once", MAIN_JS.split(PLACEHOLDER).length - 1, 1);
    const off = loadMain(mainSource, { env: { CDB_POPOUT_RAF_SHIM: "0" } });
    same("CDB_POPOUT_RAF_SHIM=0: no hook, one log line", [off.handlers.length, off.logs],
      [0, ["[popout-frames] disabled by CDB_POPOUT_RAF_SHIM=0"]]);
    for (const ozone of ["x11", ""]) {
      const l = loadMain(mainSource, { ozone });
      same(`ozone-platform=${JSON.stringify(ozone)}: no hook, one log line`,
        [l.handlers.length, l.logs.length, /not a native Wayland session/.test(l.logs[0] || "")], [0, 1, true]);
    }

    for (const [url, want] of [
      ["https://claude.ai/new", 1],
      ["app://localhost/x", 1],
      ["app://localhost/setup-desktop-3p", 0],
      ["app://localhost/setup-desktop-3p?a=1", 0],
      ["https://claude.ai.example.com/", 0],
      ["https://example.com/?https://claude.ai/", 0],
      ["about:blank", 0],
    ]) {
      const v = loadMain(mainSource).create(url);
      v.emit("did-navigate");
      check(`did-navigate on ${url}: runs`, v.ran.length, want);
      v.emit("dom-ready");
      check(`then dom-ready on ${url}: runs`, v.ran.length, want * 2);
      check(`${url}: nothing through the WebContents`, v.viaWc.length, 0);
    }
    {
      const v = loadMain(mainSource).create("https://claude.ai/new");
      v.emit("did-navigate-in-page");
      v.emit("did-frame-navigate");
      check("in-page and subframe navigations run nothing", v.ran.length, 0);
    }
    {
      const v = loadMain(mainSource).create("https://example.com/", { wcUrl: "https://claude.ai/new" });
      v.emit("did-navigate");
      v.emit("dom-ready");
      check("the frame's own URL decides, not getURL()", v.ran.length, 0);
    }
    {
      const l = loadMain(mainSource);
      const frame = (url, ran, parent = null) => Object.assign(l.makeFrame(url, ran, ["already"]), { parent });
      const ran = [];
      const own = l.create("about:blank", { opener: frame("https://claude.ai/code/secret-id", ran) });
      check("the main view opens a window: the script runs in the opener", ran.length, 1);
      check("and not in the new window", own.ran.length, 0);
      const other = [];
      l.create("about:blank", { opener: frame("https://example.com/", other) });
      l.create("about:blank", { opener: frame("https://claude.ai/x", other, {}) });
      check("a foreign opener and a subframe opener: nothing", other.length, 0);
      let threw = false;
      try {
        l.create("about:blank", { openerThrows: true });
        const gone = l.create("https://claude.ai/", { frameThrows: true });
        gone.emit("did-navigate");
        gone.emit("dom-ready");
      } catch { threw = true; }
      check("disposed frames do not throw into upstream's events", threw, false);
    }
    {
      const l = loadMain(mainSource);
      const v = l.create("https://claude.ai/chat/secret-id", { answers: ["ok", "already", "ok", "already", "!gone"] });
      for (const ev of ["did-navigate", "dom-ready", "did-navigate", "dom-ready", "did-navigate"]) {
        v.emit(ev);
        await new Promise((r) => setImmediate(r));
      }
      same("log: which pass installed it, once per answer and origin, no paths", l.logs, [
        "[popout-frames] frame fallback installed in https://claude.ai at navigation (ok)",
        "[popout-frames] frame fallback still in place in https://claude.ai at dom-ready (already)",
        "[popout-frames] injection failed in https://claude.ai at navigation: gone",
      ]);
    }
  }

  section("claude.ai's own frame wrapper together with ours (cut from the bundled ion-dist)");
  {
    const AUDIT = "upstream changed its pop-out frame wrapper - check whether it now also covers an unfocused pop-out, then re-fit or remove this patch";
    // CDB_ION_DIST, else the pristine extract's ion-dist (asar or dir), else
    // the hand-extracted tmp/ion-dist. The first that exists is the one judged.
    const ionSource = () => {
      const fromDir = (dir) => ({
        from: dir,
        list: () => readdirSync(join(dir, "assets", "v1")),
        read: (n) => readFileSync(join(dir, "assets", "v1", n), "utf8"),
      });
      const fromTree = (tree) => {
        const ion = openIonDist(tree);
        return ion && {
          from: ion.path,
          list: () => ion.list("assets/v1"),
          read: (n) => String(ion.read("assets/v1/" + n)),
        };
      };
      const env = process.env.CDB_ION_DIST;
      if (env) return (statSync(env).isFile() ? fromTree(resolve(env, "..", "..")) : fromDir(env)) || { broken: env };
      const tree = join(ROOT, "tmp", "extract", "usr", "lib", "claude-desktop");
      // An extract without a readable ion-dist is a finding, not a missing tool.
      if (existsSync(tree)) return fromTree(tree) || { broken: tree };
      const dir = join(ROOT, "tmp", "ion-dist");
      return existsSync(join(dir, "assets", "v1")) ? fromDir(dir) : null;
    };
    // The shortest slice from a `function` keyword that parses is the function.
    const functionAt = (source, start) => {
      for (let end = source.indexOf("}", start); end !== -1 && end - start < 4000; end = source.indexOf("}", end + 1)) {
        const slice = source.slice(start, end + 1);
        try { new vm.Script("(" + slice + ")"); return slice; } catch {}
      }
      return null;
    };
    const named = (source, name) => {
      const at = source.indexOf(`function ${name}(`);
      return at === -1 ? null : functionAt(source, at);
    };
    // The wrapper, the frame borrower with its hasFocus() selector, the re-ask
    // on focus and the switch, by shape; every name is read, none is assumed.
    const cut = (source) => {
      const head = /function ([\w$]+)\(\)\{(?:var|let|const)\{requestAnimationFrame:/g;
      for (let m; (m = head.exec(source));) {
        const wrapFn = functionAt(source, m.index);
        if (!wrapFn || !wrapFn.includes("window.requestAnimationFrame=") || !wrapFn.includes("window.cancelAnimationFrame=")) continue;
        const map = /([\w$]+)\.set\(/.exec(wrapFn)?.[1];
        const borrow = /function ([\w$]+)\([\w$]+\)\{\[\.\.\.([\w$]+)\]\.find\([\w$]+=>([\w$]+)\(\)\?![\w$]+\.hidden:[\w$]+\.hasFocus\(\)\)/.exec(source);
        if (!map || !borrow) continue;
        const borrowFn = named(source, borrow[1]);
        if (!borrowFn || !borrowFn.includes("requestAnimationFrame(") || !wrapFn.includes(borrow[1] + "(")) continue;
        const esc = (n) => n.replace(/\$/g, "\\$&");
        const toggle = new RegExp(`function ([\\w$]+)\\([\\w$]+\\)\\{[\\w$]+\\?([\\w$]+)\\?\\?=${esc(m[1])}\\(\\)`).exec(source);
        const refocus = new RegExp(`function ([\\w$]+)\\(\\)\\{${esc(map)}\\.forEach\\(${esc(borrow[1])}\\)\\}`).exec(source);
        const toggleFn = toggle && named(source, toggle[1]);
        if (!toggleFn || !refocus) continue;
        return {
          names: [m[1], borrow[1], toggle[1]],
          docs: borrow[2],
          toggle: toggle[1],
          refocus: refocus[1],
          // The platform question ("visible is enough") is false on Linux.
          code: `var ${borrow[2]}=new Set,${map}=new Map,${toggle[2]};function ${borrow[3]}(){return !1}`
            + [toggleFn, refocus[0], borrowFn, wrapFn].join(";"),
        };
      }
      return null;
    };

    // The wrapper around a touch tap: replaces the request function but not the
    // cancel one, and writes back what it found when a message arrives.
    const cutTap = (source) => {
      const at = /window\.requestAnimationFrame=([\w$]+)=>\(([\w$]+)\(\),([\w$]+)\.call\(window,\1\)\)/.exec(source);
      if (!at) return null;
      let fn = null;
      let start = at.index;
      do {
        start = source.lastIndexOf("function ", start - 1);
        fn = start === -1 ? null : functionAt(source, start);
      } while (start > 0 && !(fn && start + fn.length > at.index));
      const name = fn && /^function ([\w$]+)\(\)\{if\(([\w$]+)!==void 0\)return;/.exec(fn);
      const read = fn && /=([\w$]+)\(["'`]requestAnimationFrame["'`]\)/.exec(fn)?.[1];
      const event = fn && /\?\.\(\),([\w$]+)=void 0\}/.exec(fn)?.[1];
      if (!name || !read || !event) return null;
      if (!fn.includes(`window.requestAnimationFrame=${at[3]},`) || !fn.includes("new MessageChannel")) return null;
      if (fn.includes("cancelAnimationFrame")) return null;
      const readFn = named(source, read);
      if (!readFn) return null;
      return { tap: name[1], tapCode: `var ${name[2]},${event};function ${at[2]}(){}${readFn};${fn}` };
    };

    try {
      const src = ionSource();
      if (src?.broken) {
        fail("ion-dist of the extract", `${AUDIT} (no ion-dist can be opened in ${src.broken})`);
      } else if (!src) {
        skip("no ion-dist (no tmp/extract, no tmp/ion-dist, CDB_ION_DIST unset)");
      } else {
        console.log(`  source: ${src.from}`);
        let up = null;
        let tap = null;
        for (const n of src.list()) {
          if (!n.endsWith(".js")) continue;
          const text = src.read(n);
          if (!text.includes("window.requestAnimationFrame=")) continue;
          if (!up && text.includes("hasFocus()")) {
            up = cut(text);
            if (up) console.log(`  chunk: ${n} (${up.names.join(", ")})`);
          }
          if (!tap && text.includes("MessageChannel")) {
            tap = cutTap(text);
            if (tap) console.log(`  tap wrapper: ${n} (${tap.tap})`);
          }
          if (up && tap) break;
        }
        if (!up) fail("claude.ai's frame wrapper in the bundled ion-dist", AUDIT);
        if (!tap) fail("claude.ai's tap wrapper in the bundled ion-dist", "upstream changed the function that replaces requestAnimationFrame for one task after a tap - re-fit cutTap(), or drop its cases if it is gone");
        if (up) withUpstream({ ...up, ...tap });
      }
    } catch (e) {
      fail("claude.ai's frame wrapper against the simulation", `${AUDIT} (${e && e.stack})`);
    }

    function withUpstream(up) {
      check("claude.ai's frame wrapper found", true, true);
      const STATES = {
        "both visible, pop-out focused": () => {},
        "both visible, pop-out unfocused": (s) => { s.popDoc.focused = false; },
        "main hidden, pop-out focused": (s) => { s.main.frames = false; },
        "main hidden, pop-out unfocused": (s) => { s.main.frames = false; s.popDoc.focused = false; },
        "nothing gets frames": (s) => { s.main.frames = s.pop.frames = false; s.popDoc.focused = false; },
      };
      const ORDERS = {
        "upstream alone": (s) => { s.upstreamOn(); },
        "ours first": (s) => { s.ours(); s.upstreamOn(); },
        "ours outside": (s) => { s.upstreamOn(); s.ours(); },
      };
      {
        // The removal pin: what upstream does not cover without us.
        const s = simulate(up);
        ORDERS["upstream alone"](s);
        STATES["main hidden, pop-out unfocused"](s);
        check("pin: upstream alone gives an unfocused pop-out of a hidden main window no callbacks", s.loop().rate(), 0);
        s.popDoc.focused = true;
        vm.runInContext(`${up.refocus}()`, s.W);
        const rate = s.loop().rate();
        check(`pin: and a focused one its frames (${rate}/s)`, rate >= 55, true);
      }
      for (const order of ["ours first", "ours outside"]) {
        for (const [state, apply] of Object.entries(STATES)) {
          const s = simulate(up);
          ORDERS[order](s);
          apply(s);
          // Several requests in one frame, so our ids and native ids differ.
          for (let i = 0; i < 5; i++) s.W.requestAnimationFrame(() => {});
          s.advance(200);
          const loop = s.loop();
          loop.rate();
          const steady = loop.rate(5000);
          for (let i = 0; i < 10; i++) { s.advance(200); s.hiccup(60); }
          const after = loop.rate(5000);
          // Native 60 plus our 10. Lower bound 45: with only borrowed frames each
          // of our 10 timer runs makes upstream sit out the next borrowed one.
          const framed = s.main.frames || s.popDoc.focused;
          const [min, max] = framed ? [45, 70] : [9, 10];
          const ok = (r) => r >= min && r <= max;
          check(`${order}, ${state}: ${steady}/s, after ten hiccups ${after}/s, within ${min}-${max}`, ok(steady) && ok(after), true);
          check(`${order}, ${state}: no request runs twice`, loop.maxRuns, 1);
          loop.on = false;
          s.advance(500);
          same(`${order}, ${state}: idle afterwards (timers, main frame requests)`, [s.timers.size, s.main.requests.size], [0, 0]);
        }

        const s = simulate(up);
        let runs = 0;
        const early = s.W.requestAnimationFrame(() => runs++);
        s.upstreamOn();
        const viaUpstream = s.W.requestAnimationFrame(() => runs++);
        s.upstreamOff();
        ORDERS[order](s);
        s.W.cancelAnimationFrame(early);
        s.W.cancelAnimationFrame(viaUpstream);
        for (let i = 0; i < 20; i++) s.W.cancelAnimationFrame(s.W.requestAnimationFrame(() => runs++));
        s.advance(400);
        check(`${order}: 20 cancelled requests and two from before the install, none runs`, runs, 0);
        s.main.frames = false;
        s.W.cancelAnimationFrame(s.W.requestAnimationFrame(() => runs++));
        s.advance(400);
        same(`${order}: cancelled while the main window is hidden (runs, main frame requests, timers)`,
          [runs, s.main.requests.size, s.timers.size], [0, 0, 0]);
      }
      {
        const s = simulate(up);
        s.upstreamOn();
        let runs = 0;
        const id = s.W.requestAnimationFrame(() => runs++);
        s.ours();
        s.W.cancelAnimationFrame(id);
        s.advance(300);
        check("ours outside: cancel of a request upstream handed out before our install", runs, 0);
      }

      {
        const s = simulate(up);
        s.ours();
        const ourRaf = s.W.requestAnimationFrame;
        const ourCaf = s.W.cancelAnimationFrame;
        for (let round = 1; round <= 3; round++) {
          s.upstreamOn();
          check(`ours first, round ${round}: a re-run inside upstream's wrapper installs nothing`, s.ours(), "already");
          let pending = 0;
          s.main.frames = false;
          s.popDoc.focused = false;
          s.W.requestAnimationFrame(() => pending++);
          s.upstreamOff();
          check(`ours first, round ${round}: upstream's teardown gives our functions back`,
            s.W.requestAnimationFrame === ourRaf && s.W.cancelAnimationFrame === ourCaf, true);
          s.advance(200);
          check(`ours first, round ${round}: a request pending at the teardown runs once`, pending, 1);
          const loop = s.loop();
          check(`ours first, round ${round}: still delivers without frames`, loop.rate(), 10);
          loop.on = false;
          s.main.frames = true;
          s.advance(300);
        }
      }
      {
        const s = simulate(up);
        s.upstreamOn();
        check("ours outside: installs", s.ours(), "ok");
        for (let round = 1; round <= 3; round++) {
          s.main.frames = false;
          s.popDoc.focused = false;
          let pending = 0;
          let cancelled = 0;
          s.W.requestAnimationFrame(() => pending++);
          const id = s.W.requestAnimationFrame(() => cancelled++);
          s.upstreamOff();
          check(`ours outside, round ${round}: the run at the next window open puts it back`, s.ours(), "reinstalled");
          s.W.cancelAnimationFrame(id);
          s.upstreamOn();
          check(`ours outside, round ${round}: and the one after that finds it`, s.ours(), "already");
          s.advance(200);
          same(`ours outside, round ${round}: pending request runs once, its cancelled neighbour not`, [pending, cancelled], [1, 0]);
          const loop = s.loop();
          check(`ours outside, round ${round}: delivers without frames`, loop.rate(), 10);
          s.main.frames = true;
          s.popDoc.focused = true;
          loop.rate();
          for (let i = 0; i < 10; i++) { s.advance(200); s.hiccup(60); }
          const rate = loop.rate();
          check(`ours outside, round ${round}: with frames and hiccups ${rate}/s, within 55-71`, rate >= 55 && rate <= 71, true);
          check(`ours outside, round ${round}: no request runs twice`, loop.maxRuns, 1);
          loop.on = false;
          s.advance(300);
          // Next round again with ours outside.
          s.upstreamOff();
          if (round < 3) {
            for (const k of ["requestAnimationFrame", "cancelAnimationFrame"]) {
              const w = k === "requestAnimationFrame" ? (cb) => s.main.raf(cb) : (id2) => { s.main.caf(id2); };
              s.W[k] = w;
            }
            s.upstreamOn();
            check(`ours outside, round ${round}: re-install over a live upstream wrapper`, s.ours(), "reinstalled");
          }
        }
      }

      {
        const s = simulate(up);
        s.ours();
        s.upstreamOn();
        const S = s.W.__cdbPopoutRaf;
        const before = S.nextId;
        for (let i = 0; i < 1000; i++) s.W.requestAnimationFrame(() => {});
        const extra = S.nextId - before - 1000;
        check(`ours first: 1000 requests inside upstream's wrapper cost at most 1 test cancel (${extra})`, extra <= 1, true);
      }

      if (up.tap) {
        // One half ours: a tap that closes the last pop-out while ours is outside.
        const halfOurs = () => {
          const s = simulate(up);
          s.upstreamOn();
          s.ours();
          const ourRaf = s.W.requestAnimationFrame;
          const ourCaf = s.W.cancelAnimationFrame;
          s.tap();
          s.upstreamOff();
          s.advance(1);
          check("half ours: nothing pending before the pass", s.W.__cdbPopoutRaf.live.size, 0);
          same("tap closes the last pop-out: our request function is back, our cancel is not",
            [s.W.requestAnimationFrame === ourRaf, s.W.cancelAnimationFrame === ourCaf], [true, false]);
          return s;
        };
        const HALVES = {
          "our pass, then upstream": (s) => { check("half ours: the pass repairs it", s.ours(), "cancel repaired"); check("half ours: the pass leaves no request behind", s.W.__cdbPopoutRaf.live.size, 0); s.upstreamOn(); },
          "upstream, then our pass": (s) => { s.upstreamOn(); check("half ours, wrapped by upstream: the pass repairs it", s.ours(), "cancel repaired"); },
          "upstream, no pass": (s) => { s.upstreamOn(); },
        };
        for (const [name, open] of Object.entries(HALVES)) {
          const s = halfOurs();
          open(s);
          let cancelled = 0;
          // Two statements: the request may replace the cancel function.
          const id = s.W.requestAnimationFrame(() => cancelled++);
          s.W.cancelAnimationFrame(id);
          check(`half ours, ${name}: a cancel arrives`, (s.advance(200), cancelled), 0);
          const loop = s.loop();
          for (let i = 0; i < 10; i++) { s.advance(200); s.hiccup(60); }
          const rate = loop.rate(5000);
          check(`half ours, ${name}: ${rate}/s after ten hiccups, within 45-70`, rate >= 45 && rate <= 70, true);
          check(`half ours, ${name}: no request runs twice`, loop.maxRuns, 1);
          s.main.frames = false;
          s.popDoc.focused = false;
          s.advance(500);
          check(`half ours, ${name}: 10/s without frames`, loop.rate(5000), 10);
          check(`half ours, ${name}: a second pass changes nothing`, s.ours(), "already");
        }
        {
          // The other half: a tap that was open while we installed takes our request function away.
          const s = simulate(up);
          s.tap();
          s.ours();
          s.advance(1);
          const early = s.W.requestAnimationFrame(() => {});
          check("only our cancel left: the next pass installs again", s.ours(), "reinstalled");
          s.W.cancelAnimationFrame(early);
          check("only our cancel left: a native id still reaches the native cancel", s.main.requests.size, 0);
          s.main.frames = false;
          const loop = s.loop();
          check("only our cancel left: 10/s without frames after the pass", loop.rate(5000), 10);
          check("only our cancel left: no request runs twice", loop.maxRuns, 1);
        }

        {
          // Two installs with upstream's wrapper in between, which books the first one's ids.
          const s = simulate(up);
          s.upstreamOn();
          s.ours();
          s.upstreamOff();
          s.tap();
          check("two installs: the pass during a tap", s.ours(), "reinstalled");
          s.upstreamOn();
          s.main.frames = false;
          let runs = 0;
          const id = s.W.requestAnimationFrame(() => runs++);
          s.advance(1);
          check("two installs: the tap took the wrappers away", s.ours(), "reinstalled");
          s.W.cancelAnimationFrame(id);
          s.advance(300);
          check("two installs: a cancel reaches upstream's wrapper in between", runs, 0);
        }

        {
          // Ours outside and torn down, then a tap opens the next pop-out.
          const s = simulate(up);
          s.upstreamOn();
          s.ours();
          s.upstreamOff();
          s.tap();
          check("an install during a tap", s.ours(), "reinstalled");
          s.upstreamOn();
          s.main.frames = false;
          s.popDoc.focused = false;
          s.advance(500);
          const loop = s.loop();
          check("an install during a tap: 10/s without frames all the same", loop.rate(5000), 10);
          loop.on = false;
          s.advance(500);
          same("an install during a tap: idle afterwards (timers, main frame requests)", [s.timers.size, s.main.requests.size], [0, 0]);
        }
      }

      // Seeded random sequences over the four orders.
      const fuzz = (outside, taps, seed) => {
        let state = seed * 2654435761 >>> 0;
        const rnd = (n) => {
          state = (state + 0x6d2b79f5) >>> 0;
          let t = Math.imul(state ^ (state >>> 15), 1 | state);
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) % n;
        };
        const s = simulate(up);
        let open = false;
        const openPop = () => {
          if (open) return;
          open = true;
          const passFirst = rnd(2);
          if (passFirst) s.ours();
          s.upstreamOn();
          if (!passFirst) s.ours();
        };
        if (outside) { s.upstreamOn(); open = true; }
        s.ours();
        const requests = [];
        let closes = 0;
        const request = () => {
          const q = { runs: 0, cancelled: false, late: 0, closes };
          q.id = s.W.requestAnimationFrame(() => { q.runs++; if (q.cancelled) q.late++; });
          requests.push(q);
        };
        const ops = {
          open: openPop,
          close: () => { if (open) { open = false; closes++; s.upstreamOff(); } },
          focus: () => { if (rnd(2)) s.focus(); else s.popDoc.focused = false; },
          mainFrames: () => { s.main.frames = !s.main.frames; },
          hiccup: () => s.hiccup(30 + rnd(60)),
          request,
          cancel: () => {
            const q = requests[requests.length - 1 - rnd(4)];
            if (q && !q.runs) { q.cancelled = true; q.acrossClose = q.closes !== closes; s.W.cancelAnimationFrame(q.id); }
          },
          wait: () => s.advance([0, 1, 7, 20, 120][rnd(5)]),
          tap: () => { if (taps) s.tap(); },
          pass: () => { s.ours(); }, // it arrives as a task of its own
        };
        const names = Object.keys(ops);
        for (let i = 0; i < 60; i++) {
          const op = names[rnd(names.length)];
          ops[op]();
        }
        // Settle: everything gets frames, then a loop with hiccups.
        s.main.frames = true;
        s.advance(500);
        openPop();
        s.focus();
        const loop = s.loop();
        for (let i = 0; i < 10; i++) { s.advance(50); s.hiccup(60); }
        const rate = loop.rate(2000);
        s.main.frames = false;
        s.popDoc.focused = false;
        s.advance(300);
        const starved = loop.rate(2000);
        loop.on = false;
        s.main.frames = true;
        s.advance(500);
        return {
          rate, starved,
          twice: requests.some((q) => q.runs > 1) || loop.maxRuns > 1,
          lost: requests.some((q) => !q.cancelled && !q.runs),
          late: requests.some((q) => q.late),
          lateSameWrapper: requests.some((q) => q.late && !q.acrossClose),
          leftover: s.timers.size + s.main.requests.size + s.W.__cdbPopoutRaf.live.size,
        };
      };
      const SEEDS = Number(process.env.CDB_FUZZ_SEEDS) || 300;
      for (const [outside, taps] of [[false, false], [false, true], [true, false], [true, true]]) {
        if (taps && !up.tap) continue; // the missing tap wrapper has failed above
        const name = `fuzz, ours ${outside ? "outside" : "first"}${taps ? " + tap" : ""}, ${SEEDS} seeds`;
        const bad = { twice: [], lost: [], late: [], lateSameWrapper: [], leftover: [], fast: [], starved: [] };
        let max = 0;
        for (let seed = 1; seed <= SEEDS; seed++) {
          const o = fuzz(outside, taps, seed);
          max = Math.max(max, o.rate);
          for (const k of ["twice", "lost", "late", "lateSameWrapper", "leftover"]) if (o[k]) bad[k].push(seed);
          if (o.rate > 71) bad.fast.push(seed);
          if (o.starved !== 10) bad.starved.push(seed);
        }
        if (process.env.CDB_FUZZ_SEEDS) console.log(name, max, JSON.stringify(Object.fromEntries(Object.entries(bad).map(([k, v]) => [k, [v.length, v.slice(0, 4)]]))));
        same(`${name}: seeds where a request ran twice`, bad.twice.slice(0, 5), []);
        same(`${name}: seeds above native + fallback (highest ${max}/s)`, bad.fast.slice(0, 5), []);
        same(`${name}: seeds not at 10/s without frames`, bad.starved.slice(0, 5), []);
        if (!outside) {
          same(`${name}: seeds with a lost request`, bad.lost.slice(0, 5), []);
          same(`${name}: seeds with a run after its cancel`, bad.late.slice(0, 5), []);
        } else {
          // The stated limit: a teardown writes the native pair over ours, so
          // what is pending then cannot be cancelled until the next pass (a
          // page request repairs it only when a tap has put our request
          // function back). It runs once, on its frame or its 100 ms timer.
          same(`${name}: seeds with a run after its cancel other than one pending at a teardown`, bad.lateSameWrapper.slice(0, 5), []);
        }
        same(`${name}: seeds with leftover timers, frames or requests`, bad.leftover.slice(0, 5), []);
      }
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${pass} passed, ${failures.length} failed${skipped ? ", some sections SKIPPED" : ""}`);
process.exit(failures.length ? 1 : skipped ? SKIP_EXIT : 0);
