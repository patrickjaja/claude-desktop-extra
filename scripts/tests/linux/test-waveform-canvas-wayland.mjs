#!/usr/bin/env node
// Dictation waveform on native Wayland: drawn from the first frame (#408).
//
// WHY THIS EXISTS
// ---------------
// claude.ai draws the waveform's first size on a transferred canvas with a
// main-thread willReadFrequently 2d context, which some GPU drivers show as a
// black bar on native Wayland. patches/linux/fix_dictation_waveform_wayland.nim
// injects js/waveform_canvas_main.js, which executes js/waveform_canvas_page.js
// in app pages and pop-out windows.
//
// [1] runs the compiled patch (fixtures and the pristine bundle), [2] the main
// module against a fake electron, [3] the page script against fake canvas
// classes, [4] upstream's own waveform functions, cut from the bundled ion-dist
// chunk. [4] is also the removal pin: when upstream no longer takes the
// transferred path, it fails.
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
const PATCH_BIN = join(ROOT, "patches", "linux", "fix_dictation_waveform_wayland");
const MAIN_JS = readFileSync(join(ROOT, "js", "waveform_canvas_main.js"), "utf8");
const PAGE_JS = readFileSync(join(ROOT, "js", "waveform_canvas_page.js"), "utf8");
const BUILD_DIR = join(process.env.CDB_BUNDLE_DIR || join(ROOT, "tmp", "app.asar.contents"), ".vite", "build");
const MAIN_MARKER = "__CDB_WAVEFORM_CANVAS__";
const PAGE_MARKER = "__CDB_WAVEFORM_CANVAS_PAGE__";
const PLACEHOLDER = '"__CDB_WC_PAGE_SRC__"';
const SKIP_EXIT = 3;

let pass = 0;
let skipped = false;
const failures = [];
function check(label, actual, expected) {
  const a = JSON.stringify(actual);
  if (a === JSON.stringify(expected)) {
    console.log(`  PASS ${label} -> ${a}`);
    pass++;
    return;
  }
  console.log(`  FAIL ${label} -> got ${a}, expected ${JSON.stringify(expected)}`);
  failures.push(label);
}
const fail = (label, why) => {
  console.log(`  FAIL ${label} -> ${why}`);
  failures.push(label);
};
const skip = (why) => {
  skipped = true;
  console.log(`  SKIP ${why}`);
};
const section = (t) => console.log("\n" + t);
const countOf = (h, n) => h.split(n).length - 1;
const tick = () => new Promise((r) => setImmediate(r));

// ---- fake electron for the main module ---------------------------------------
function loadMain(source, { env = {}, ozone = "wayland", diagAtStart = true, switchThrows, onThrows } = {}) {
  const logs = [];
  const handlers = [];
  const timers = [];
  const app = {
    commandLine: {
      getSwitchValue: (n) => {
        if (switchThrows) throw new Error(switchThrows);
        return n === "ozone-platform" ? ozone : "";
      },
    },
    whenReady: () => Promise.resolve(),
    on: (ev, cb) => {
      if (onThrows) throw new Error(onThrows);
      if (ev === "web-contents-created") handlers.push(cb);
    },
  };
  const ctx = {
    require: (n) => { if (n !== "electron") throw new Error("unexpected require " + n); return { app }; },
    process: { env },
    setTimeout: (cb) => timers.push(cb),
  };
  ctx.globalThis = ctx;
  if (diagAtStart) ctx.__cdbDiag = (m) => logs.push(m);
  vm.runInNewContext(source, ctx);
  // A webContents whose main frame has `url` (`wcUrl` when getURL differs);
  // `opener` is a value or a URL string. As in the real app it is there when the
  // webContents is created and null from then on (upstream's preload severs it);
  // `openerLate` is the reverse. The frame has the opener's origin unless
  // `origin` (undefined = the property is missing) or `originThrows` says else. `injected` collects the frame's
  // executeJavaScript sources, `viaWc` the WebContents ones (must stay empty).
  const create = (url, o = {}) => {
    const injected = [];
    const viaWc = [];
    const getUrlCalls = [];
    const ready = [];
    const answers = [...(o.answers || [])];
    const originFor = (u) => /^[a-z]+:\/\/[^\/?#]*/.exec(u)?.[0] ?? "null";
    const openerFrame = typeof o.opener === "string"
      ? { url: o.opener, origin: "openerOrigin" in o ? o.openerOrigin : originFor(o.opener) }
      : o.opener;
    const frame = {
      url,
      isDestroyed: () => !!o.frameDestroyed,
      executeJavaScript: (src) => {
        if (o.execThrows) throw new Error(o.execThrows);
        injected.push(src);
        if (o.reject) return Promise.reject(new Error(o.reject));
        const answer = answers.length ? answers.shift() : "installed";
        return answer.startsWith("!") ? Promise.reject(new Error(answer.slice(1))) : Promise.resolve(answer);
      },
    };
    if (o.originThrows) Object.defineProperty(frame, "origin", { get: () => { throw new Error("disposed"); } });
    else if (!("origin" in o)) frame.origin = openerFrame?.origin ?? originFor(url);
    else if (o.origin !== undefined) frame.origin = o.origin;
    if (o.urlThrows) Object.defineProperty(frame, "url", { get: () => { throw new Error(o.urlThrows); } });
    const wc = {
      on: (ev, cb) => {
        if (o.wcOnThrows) throw new Error(o.wcOnThrows);
        if (ev === "dom-ready") ready.push(cb);
      },
      getURL: () => {
        getUrlCalls.push(1);
        return o.wcUrl ?? url;
      },
      executeJavaScript: (src) => { viaWc.push(src); return Promise.resolve("installed"); },
    };
    Object.defineProperty(wc, "mainFrame", { get: () => (o.noFrame ? null : frame) });
    let created = false;
    Object.defineProperty(wc, "opener", {
      get: () => {
        if (created !== !!o.openerLate) return null;
        if (o.openerThrows === "wc") throw new Error("disposed");
        if (o.openerThrows === "url") return { get url() { throw new Error("disposed"); } };
        return openerFrame === undefined ? null : openerFrame;
      },
    });
    let createThrew = false;
    try { handlers.forEach((h) => h({}, wc)); } catch { createThrew = true; }
    created = true;
    const domReady = () => {
      try { ready.forEach((cb) => cb()); return false; } catch { return true; }
    };
    return { frame, openerFrame, injected, viaWc, getUrlCalls, createThrew, domReady };
  };
  return { ctx, logs, timers, handlers, create };
}
const WATCHING = "[waveform-canvas] native Wayland - watching app pages and pop-outs";
// What a load that started without __cdbDiag delivers once upstream is ready.
async function delivered(loaded) {
  const lines = [];
  loaded.ctx.__cdbDiag = (m) => lines.push(m);
  await tick();
  loaded.timers.forEach((cb) => cb());
  return lines;
}
const mainSource = MAIN_JS.replace(PLACEHOLDER, () => JSON.stringify("PAGE_SENTINEL"));

// ---- fake canvas classes ------------------------------------------------------
// One set per window, like real realms. getContext records what it received.
function makeRealm({ userAgent, transferThrows, getContextThrows, noOffscreen, noCanvas, noTransfer } = {}) {
  const calls = [];
  const infos = [];
  const warns = [];
  const context2d = () => ({
    resetTransform() {}, clearRect() {}, setTransform() {}, beginPath() {}, arc() {}, fill() {},
  });
  const record = (kind, self, args) => {
    // The engine reads the dictionary's members by name from whatever it gets.
    const read = {};
    if (args[1] && typeof args[1] === "object") {
      for (const k of ["alpha", "colorSpace", "desynchronized", "willReadFrequently"]) read[k] = args[1][k];
    }
    calls.push({ kind, self, args: [...args], read });
    if (getContextThrows) throw getContextThrows;
    return { ...context2d(), tag: kind };
  };
  class OffscreenCanvas {
    constructor(w, h) { this.width = w; this.height = h; }
    getContext(...args) { return record("offscreen", this, args); }
  }
  class HTMLCanvasElement {
    constructor() { this.width = 300; this.height = 150; this.style = {}; this.removed = false; this.inserted = []; }
    getContext(...args) { return record("element", this, args); }
    cloneNode() {
      const c = new HTMLCanvasElement();
      c.width = this.width;
      c.height = this.height;
      c.ownerDocument = this.ownerDocument;
      return c;
    }
    before(n) { this.inserted.push(n); }
    remove() { this.removed = true; }
    transferControlToOffscreen(...args) {
      if (transferThrows) throw transferThrows;
      const o = new OffscreenCanvas(this.width, this.height);
      o.from = this;
      o.transferArgs = args;
      return o;
    }
  }
  if (noTransfer) delete HTMLCanvasElement.prototype.transferControlToOffscreen;
  const W = {
    navigator: { userAgent },
    console: { info: (...a) => infos.push(a.join(" ")), warn: (...a) => warns.push(a.join(" ")) },
  };
  if (!noCanvas) W.HTMLCanvasElement = HTMLCanvasElement;
  if (!noOffscreen) W.OffscreenCanvas = OffscreenCanvas;
  W.window = W;
  vm.createContext(W);
  return {
    W, calls, infos, warns, HTMLCanvasElement, OffscreenCanvas,
    install: () => vm.runInContext(PAGE_JS, W),
  };
}

const work = mkdtempSync(join(tmpdir(), "cdb-waveform-"));
try {
  // ==========================================================================
  section("[1] the compiled patch");
  let haveBin = true;
  try { accessSync(PATCH_BIN, constants.X_OK); } catch { haveBin = false; }
  if (!haveBin) {
    skip(`patch binary not compiled: ${PATCH_BIN} (cd patches && make)`);
  } else {
    const run = (file) => {
      const r = spawnSync(PATCH_BIN, [file], { encoding: "utf8" });
      return { status: r.status, out: String(r.stdout || "") + String(r.stderr || "") };
    };
    const nodeCheck = (file) => spawnSync(process.execPath, ["--check", file]).status;
    const fixture = join(work, "index.js");
    writeFileSync(fixture, `"use strict";var upstream=1;`);
    check("first run exits 0", run(fixture).status, 0);
    const patched = readFileSync(fixture, "utf8");
    check("bundle still starts with the strict directive", patched.startsWith(`"use strict";`), true);
    check("main marker present once", countOf(patched, MAIN_MARKER), 1);
    check("page marker present once", countOf(patched, PAGE_MARKER), 1);
    check("patched bundle passes node --check", nodeCheck(fixture), 0);
    const second = run(fixture);
    check("second run exits 0 and reports idempotent", [second.status, /idempotent/.test(second.out)], [0, true]);
    check("idempotent run leaves the file unchanged", readFileSync(fixture, "utf8") === patched, true);
    {
      // The escaped page source must arrive in the page exactly as written.
      const loaded = loadMain(patched);
      const wc = loaded.create("https://claude.ai/new");
      wc.domReady();
      check("the injected module hands over the page script byte for byte", wc.injected[0] === PAGE_JS.replace(/\r/g, ""), true);
    }
    const noDirective = join(work, "plain.js");
    const plainInput = 'var upstream=1;\n"use strict";\n/* tail \u00e9 \\n */\nupstream++;';
    writeFileSync(noDirective, plainInput);
    check("no directive: prepended", [run(noDirective).status, countOf(readFileSync(noDirective, "utf8"), MAIN_MARKER)], [0, 1]);
    const prepended = readFileSync(noDirective);
    const original = Buffer.from(plainInput);
    check("no directive: the whole input follows the injection byte for byte",
      [prepended.length > original.length, prepended.subarray(prepended.length - original.length).equals(original)], [true, true]);
    for (const [name, marker] of [["main", MAIN_MARKER], ["page", PAGE_MARKER]]) {
      const half = join(work, `half-${name}.js`);
      writeFileSync(half, `"use strict";/* ${marker} */var upstream=1;`);
      const r = run(half);
      check(`half-patched bundle (${name} marker only) fails the patch as half-patched`, [r.status, /half-patched/.test(r.out)], [1, true]);
    }
    const doubled = join(work, "doubled.js");
    writeFileSync(doubled, patched + patched.slice(`"use strict";`.length));
    check("a doubled injection fails the patch", run(doubled).status, 1);

    if (!existsSync(join(BUILD_DIR, "index.js"))) {
      skip("real bundle: no extract under tmp/app.asar.contents/");
    } else {
      const stub = readFileSync(join(BUILD_DIR, "index.js"), "utf8");
      const chunks = readdirSync(BUILD_DIR).filter((d) => /^index.*\.chunk-.*\.js$/.test(d)).sort();
      let tail = "";
      for (const c of chunks) tail += "\n/*__CDB_SPLIT__" + c + "__*/\n" + readFileSync(join(BUILD_DIR, c), "utf8");
      const staged = join(work, "staged.js");
      writeFileSync(staged, stub + tail);
      check("real bundle: patch exits 0", run(staged).status, 0);
      const out = readFileSync(staged, "utf8");
      check("real bundle: both markers once", [countOf(out, MAIN_MARKER), countOf(out, PAGE_MARKER)], [1, 1]);
      check("real bundle: the chunks after the head are untouched", out.endsWith(tail), true);
      const head = join(work, "head.js");
      writeFileSync(head, out.slice(0, out.length - tail.length));
      check("real bundle: patched index.js passes node --check", nodeCheck(head), 0);
      const again = run(staged);
      check("real bundle: second run is idempotent", [again.status, readFileSync(staged, "utf8") === out], [0, true]);
    }
  }

  // ==========================================================================
  section("[2] main module with a fake electron");
  {
    check("page-source placeholder occurs once", countOf(MAIN_JS, PLACEHOLDER), 1);
    const off = loadMain(mainSource, { env: { CDB_WAVEFORM_CANVAS_FIX: "0" } });
    check("CDB_WAVEFORM_CANVAS_FIX=0: no hook", off.handlers.length, 0);
    check("CDB_WAVEFORM_CANVAS_FIX=0: one log line", off.logs, ["[waveform-canvas] disabled by CDB_WAVEFORM_CANVAS_FIX=0"]);
    check("any other value of the switch leaves the fix on", loadMain(mainSource, { env: { CDB_WAVEFORM_CANVAS_FIX: "1" } }).handlers.length, 1);
    for (const ozone of ["x11", ""]) {
      const l = loadMain(mainSource, { ozone });
      check(`ozone-platform=${JSON.stringify(ozone)}: no hook, one log line`,
        [l.handlers.length, l.logs.length, /not installed/.test(l.logs[0] || "")], [0, 1, true]);
    }
    const on = loadMain(mainSource);
    check("ozone-platform=wayland: one hook", on.handlers.length, 1);
    check("ozone-platform=wayland: the hook-registered line", on.logs, [WATCHING]);

    const matrix = [
      ["https://claude.ai/new", {}, true],
      ["app://localhost/x", {}, true],
      ["app://localhost/setup-desktop-3p", {}, false],
      ["app://localhost/setup-desktop-3p/x", {}, false],
      ["app://localhost/setup-desktop-3p?a=1", {}, false],
      ["app://localhost/setup-desktop-3px", {}, true],
      ["https://claude.ai.example.com/", {}, false],
      ["https://example.com/?https://claude.ai/", {}, false],
      ["https://example.com/?app://localhost/", {}, false],
      ["about:blank", { opener: "https://claude.ai/x" }, true],
      ["about:blank", { opener: "app://localhost/x" }, true],
      ["about:blank", { opener: "https://example.com/" }, false],
      ["about:blank", { opener: "https://claude.ai.example.com/" }, false],
      ["about:blank", { opener: "app://localhost/setup-desktop-3p" }, false],
      ["about:blank", { opener: "about:blank" }, false],
      ["about:blank", {}, false],
      ["about:blank", { openerThrows: "url" }, false],
      ["about:blank", { openerThrows: "wc" }, false],
      // Present only at dom-ready: not the window it was created by.
      ["about:blank", { opener: "https://claude.ai/x", openerLate: true }, false],
      ["https://claude.ai/x", { openerThrows: "wc" }, true],
      // An app page with an app opener is still judged as an app page.
      ["https://claude.ai/x", { opener: "https://claude.ai/x" }, true],
      ["about:blank", { opener: { url: undefined } }, false],
      ["about:blank#x", { opener: "https://claude.ai/x" }, false],
      ["chrome://gpu", {}, false],
      ["https://example.com/", { opener: "https://claude.ai/x" }, false],
      ["", {}, false],
      ["about:srcdoc", { opener: "https://claude.ai/x" }, false],
      ["http://claude.ai/x", {}, false],
      ["https://claudexai/x", {}, false],
      ["https://claude.ai", {}, false],
      // The frame's URL decides, not the WebContents'.
      ["https://example.com/", { wcUrl: "https://claude.ai/x" }, false],
      ["https://claude.ai/x", { wcUrl: "https://example.com/" }, true],
      // A frame without a URL is never judged by the WebContents' one.
      ["", { wcUrl: "about:blank", opener: "https://claude.ai/x" }, false],
      ["", { wcUrl: "about:blank", opener: "https://example.com/" }, false],
      ["", { wcUrl: "about:blank" }, false],
      ["", { wcUrl: "https://claude.ai/x" }, false],
    ];
    for (const [url, opts, want] of matrix) {
      const l = loadMain(mainSource);
      const wc = l.create(url, opts);
      const threw = wc.domReady();
      await tick();
      const label = `${JSON.stringify(url)} ${JSON.stringify(opts)}: ${want ? "injected" : "not injected"}`;
      check(label, [threw, wc.injected.length, wc.injected[0] ?? null, wc.viaWc.length],
        [false, want ? 1 : 0, want ? "PAGE_SENTINEL" : null, 0]);
      if (opts.openerThrows && !want) check(`${label}: the throwing opener is handled where it is read, no error line`, l.logs, [WATCHING]);
    }

    // A pop-out is injected only while its document has the opener's origin.
    const app = "https://claude.ai/x";
    const origins = [
      ["equal origins (claude.ai)", { opener: app, origin: "https://claude.ai" }, true],
      ["equal origins (app://localhost)", { opener: "app://localhost/x", origin: "app://localhost" }, true],
      ["child of another origin", { opener: app, origin: "https://example.com" }, false],
      ['child origin "null"', { opener: app, origin: "null" }, false],
      ['both origins "null"', { opener: app, origin: "null", openerOrigin: "null" }, false],
      ["child origin empty", { opener: app, origin: "" }, false],
      ["both origins empty", { opener: app, origin: "", openerOrigin: "" }, false],
      ["child origin missing", { opener: app, origin: undefined }, false],
      ["both origins missing", { opener: app, origin: undefined, openerOrigin: undefined }, false],
      ["child origin getter throws", { opener: app, originThrows: true }, false],
      ["opener origin getter throws", { opener: { url: app, get origin() { throw new Error("disposed"); } }, origin: "https://claude.ai" }, false],
    ];
    for (const [name, opts, want] of origins) {
      const m = loadMain(mainSource);
      const w = m.create("about:blank", opts);
      const threw = w.domReady();
      await tick();
      check(`${name}: ${want ? "injected" : "not injected, no log line"}`, [threw, w.injected.length, m.logs.length], [false, want ? 1 : 0, want ? 2 : 1]);
    }

    {
      const m = loadMain(mainSource);
      const w = m.create("about:blank", { opener: app });
      w.domReady();
      w.frame.origin = "https://example.com";
      w.domReady();
      await tick();
      check("the frame's origin is read at each dom-ready, not at creation", w.injected.length, 1);
    }
    {
      const m = loadMain(mainSource);
      const w = m.create("about:blank", { opener: app });
      w.openerFrame.url = "https://example.com/";
      w.openerFrame.origin = "https://example.com";
      w.domReady();
      await tick();
      check("the opener's values at creation count, not the live frame's", w.injected.length, 1);
      w.domReady();
      await tick();
      check("a second dom-ready on the same pop-out injects again", w.injected.length, 2);
    }
    {
      // Both exist before either is ready.
      const m = loadMain(mainSource);
      const mine = m.create("about:blank", { opener: app });
      const theirs = m.create("about:blank", { opener: "https://example.com/" });
      mine.domReady();
      theirs.domReady();
      await tick();
      check("two children are judged by their own openers", [mine.injected.length, theirs.injected.length], [1, 0]);
    }

    const l = loadMain(mainSource);
    const wc = l.create("https://claude.ai/chat/secret-id");
    wc.domReady();
    await tick();
    wc.domReady();
    await tick();
    check("a second dom-ready injects again", wc.injected.length, 2);
    check("through the frame, never wc.executeJavaScript", wc.viaWc.length, 0);
    check("getURL is not called", wc.getUrlCalls.length, 0);
    check("one log line for the same answer, without the path", l.logs.slice(1),
      ["[waveform-canvas] page script in https://claude.ai page: installed"]);
    {
      const m = loadMain(mainSource);
      // The second window opens after the first one has logged.
      const two = [];
      for (const url of ["https://claude.ai/a", "https://claude.ai/b"]) {
        const w = m.create(url);
        w.domReady();
        await tick();
        two.push(w);
      }
      check("two windows of one kind with one answer: both injected, one line",
        [two.map((w) => w.injected.length), m.logs.slice(1)],
        [[1, 1], ["[waveform-canvas] page script in https://claude.ai page: installed"]]);
    }
    const pop = l.create("about:blank", { opener: "https://claude.ai/chat/secret-id" });
    pop.domReady();
    await tick();
    check("the pop-out line names the opener's origin only", l.logs[2],
      "[waveform-canvas] page script in pop-out of https://claude.ai: installed");

    {
      const m = loadMain(mainSource);
      const w = m.create("app://localhost/x", {
        answers: ["installed", "unsupported", "unsupported", "already", "!boom", "!boom", "installed"],
      });
      for (let i = 0; i < 7; i++) {
        w.domReady();
        await tick();
      }
      check("each distinct answer is logged once per kind", m.logs.slice(1), [
        "installed", "unsupported", "already", "failed: boom",
      ].map((a) => "[waveform-canvas] page script in app://localhost page: " + a));
    }

    // Every failing path: no throw into the emitter, one line.
    const failing = [
      ["a rejected injection", { reject: "boom" }, "page script in app://localhost page: failed: boom"],
      ["an injection that throws synchronously", { execThrows: "sync" }, "dom-ready error: sync"],
      ["a missing main frame", { noFrame: true }, "no live main frame - page script not run"],
      ["a destroyed main frame", { frameDestroyed: true }, "no live main frame - page script not run"],
    ];
    for (const [name, opts, line] of failing) {
      const m = loadMain(mainSource);
      const w = m.create("app://localhost/x", opts);
      const threw = w.domReady();
      await tick();
      check(`${name}: logs, does not throw, nothing injected elsewhere`, [threw, m.logs.slice(1), w.viaWc.length, w.injected.length],
        [false, ["[waveform-canvas] " + line], 0, opts.reject ? 1 : 0]);
    }
    {
      const m = loadMain(mainSource);
      const w = m.create("app://localhost/x", { urlThrows: "gone" });
      const threw = w.domReady();
      check("the frame's URL getter throwing: logs, does not throw, not injected", [threw, m.logs.slice(1), w.injected.length],
        [false, ["[waveform-canvas] dom-ready error: gone"], 0]);
      const c = m.create("https://claude.ai/x", { wcOnThrows: "nope" });
      check("web-contents-created failing: logs, does not throw", [c.createThrew, m.logs.at(-1)],
        [false, "[waveform-canvas] web-contents-created error: nope"]);
    }

    check("a line logged before __cdbDiag exists is delivered after ready",
      (await delivered(loadMain(mainSource, { ozone: "x11", diagAtStart: false }))).length, 1);
    for (const [name, opts] of [["getSwitchValue", { switchThrows: "broken" }], ["app.on", { onThrows: "broken" }]]) {
      let threw = false;
      let loaded;
      try { loaded = loadMain(mainSource, { ...opts, diagAtStart: false }); } catch { threw = true; }
      check(`${name} throwing at setup: no throw, the line is delivered after ready`,
        [threw, loaded ? await delivered(loaded) : null],
        [false, ["[waveform-canvas] setup error: broken"]]);
    }

    let startupThrew = false;
    try {
      vm.runInNewContext(mainSource, { require: () => { throw new Error("no electron"); }, process: { env: {} } });
    } catch { startupThrew = true; }
    check("a setup error never reaches upstream's startup", startupThrew, false);
  }

  // ==========================================================================
  section("[3] page script with fake canvas classes");
  {
    const r = makeRealm();
    const nativeOffscreenGet = r.OffscreenCanvas.prototype.getContext;
    const nativeElementGet = r.HTMLCanvasElement.prototype.getContext;
    check("returns installed", r.install(), "installed");
    check("installing twice is a no-op", r.install(), "already");
    const element = new r.HTMLCanvasElement();
    element.width = 40;
    element.height = 20;
    const surface = element.transferControlToOffscreen("a", "b");
    check("native transfer got the same this and arguments", [surface.from === element, surface.transferArgs], [true, ["a", "b"]]);
    const desc = Object.getOwnPropertyDescriptor(surface, "getContext");
    check("surface has an own getContext", !!desc, true);
    check("own getContext is non-enumerable", desc && desc.enumerable, false);
    check("own getContext is writable and configurable", [desc && desc.writable, desc && desc.configurable], [true, true]);
    check("OffscreenCanvas.prototype.getContext is the original function", r.OffscreenCanvas.prototype.getContext === nativeOffscreenGet, true);
    check("HTMLCanvasElement.prototype.getContext is the original function", r.HTMLCanvasElement.prototype.getContext === nativeElementGet, true);

    const options = Object.freeze({ willReadFrequently: true, alpha: false, colorSpace: "srgb" });
    let threw = false;
    let ctx2d;
    try { ctx2d = surface.getContext("2d", options); } catch { threw = true; }
    const seen = r.calls.at(-1);
    check("2d + flag: no error with frozen options", threw, false);
    check("2d + flag: original called with the flag off, other keys kept", [seen.args.length, seen.args[0], seen.read],
      [2, "2d", { alpha: false, colorSpace: "srgb", willReadFrequently: false }]);
    check("2d + flag: caller's options unchanged", [seen.args[1] !== options, options.willReadFrequently], [true, true]);
    const loose = { willReadFrequently: true };
    surface.getContext("2d", loose);
    check("2d + flag: a mutable options object is not mutated", loose.willReadFrequently, true);
    check("2d + flag: this and return value are the original's", [seen.self === surface, ctx2d.tag], [true, "offscreen"]);
    surface.getContext("2d", options);
    check("one console.warn per document, nothing on info (claude.ai-web.log keeps warn and up)",
      [r.warns.length, r.infos.length, /^\[cdb-waveform\] .*\(Wayland fix\)$/.test(r.warns[0] || "")], [1, 0, true]);

    const keysOf = (opts, ...more) => {
      const s = new r.HTMLCanvasElement().transferControlToOffscreen();
      try { s.getContext("2d", opts, ...more); } catch (e) { return { read: "threw " + e.message, args: [] }; }
      return r.calls.at(-1);
    };
    const wanted = { alpha: false, colorSpace: "display-p3", willReadFrequently: false };
    check("inherited options are read as from the caller's object",
      keysOf(Object.create({ willReadFrequently: true, alpha: false, colorSpace: "display-p3" })).read, wanted);
    class Options {
      #alpha = false;
      get alpha() { return this.#alpha; }
      get colorSpace() { return "display-p3"; }
      get willReadFrequently() { return true; }
    }
    check("class getters (private state) are read as from the caller's object", keysOf(new Options()).read, wanted);
    check("non-enumerable keys are read", keysOf(Object.defineProperties({}, {
      willReadFrequently: { value: true },
      alpha: { value: false },
      colorSpace: { value: "display-p3" },
    })).read, wanted);
    const keyError = new Error("alpha getter");
    let caughtKey;
    try {
      new r.HTMLCanvasElement().transferControlToOffscreen()
        .getContext("2d", { willReadFrequently: true, get alpha() { throw keyError; } });
    } catch (e) { caughtKey = e; }
    check("a throwing getter on another key propagates as natively", caughtKey === keyError, true);
    const extra = keysOf({ willReadFrequently: true }, 7, "x");
    check("a rewritten call keeps the further arguments", [extra.args.length, extra.args.slice(2), extra.read.willReadFrequently],
      [4, [7, "x"], false]);
    const one = new r.HTMLCanvasElement().transferControlToOffscreen();
    const other = new r.HTMLCanvasElement().transferControlToOffscreen();
    for (const opts of [{ willReadFrequently: true }, { alpha: true }]) {
      one.getContext.call(other, "2d", opts);
      check(`own getContext.call(otherSurface) uses that this (${Object.keys(opts)})`, r.calls.at(-1).self === other, true);
    }

    {
      const p = makeRealm();
      p.install();
      const s = new p.HTMLCanvasElement().transferControlToOffscreen();
      p.W.Proxy = function () { throw new Error("no proxy"); };
      const opts = { willReadFrequently: true };
      let threw = false;
      try { s.getContext("2d", opts, 7); } catch { threw = true; }
      const got = p.calls.at(-1)?.args;
      check("proxy construction failing: the original gets the caller's own arguments",
        [threw, got?.length, got?.[1] === opts, got?.[2], p.warns.length], [false, 3, true, 7, 0]);
    }
    for (const [name, broken] of [["console missing", undefined], ["console.warn throwing", { warn: () => { throw new Error("console"); } }]]) {
      const c = makeRealm();
      c.install();
      const s = new c.HTMLCanvasElement().transferControlToOffscreen();
      c.W.console = broken;
      let result;
      try { result = s.getContext("2d", { willReadFrequently: true }).tag; } catch (e) { result = "threw " + e.message; }
      check(`${name}: the call still returns the context`, result, "offscreen");
    }

    const passThrough = [
      ["2d without options", ["2d"]],
      ["2d with null", ["2d", null]],
      ["willReadFrequently: 1", ["2d", { willReadFrequently: 1 }]],
      ['willReadFrequently: "yes"', ["2d", { willReadFrequently: "yes" }]],
      ["2d with the flag false", ["2d", { willReadFrequently: false, alpha: true }]],
      ["2d with other options only", ["2d", { alpha: true }]],
      ["webgl2 with the flag", ["webgl2", { willReadFrequently: true }]],
      ["bitmaprenderer", ["bitmaprenderer"]],
      ["a third argument", ["2d", { alpha: true }, 7]],
    ];
    for (const [name, args] of passThrough) {
      const s = new r.HTMLCanvasElement().transferControlToOffscreen();
      let got = [];
      try {
        s.getContext(...args);
        got = r.calls.at(-1).args;
      } catch {}
      check(`${name}: passed through identically`, [got.length === args.length, got.every((a, i) => a === args[i])], [true, true]);
    }
    const before = r.warns.length;
    check("pass-through calls log nothing", before, 1);

    const fresh = new r.OffscreenCanvas(5, 5);
    fresh.getContext("2d", options);
    check("a never-transferred OffscreenCanvas is untouched", [r.calls.at(-1).args[1] === options, Object.hasOwn(fresh, "getContext")], [true, false]);
    new r.HTMLCanvasElement().getContext("2d", options);
    check("a never-transferred canvas element is untouched", r.calls.at(-1).args[1] === options, true);

    const tErr = new Error("InvalidStateError");
    const t = makeRealm({ transferThrows: tErr });
    t.install();
    let caught;
    try { new t.HTMLCanvasElement().transferControlToOffscreen(); } catch (e) { caught = e; }
    check("an error from the native transfer propagates unchanged", caught === tErr, true);

    const gErr = new Error("getContext failed");
    const g = makeRealm({ getContextThrows: gErr });
    g.install();
    const gs = new g.HTMLCanvasElement().transferControlToOffscreen();
    let caughtG;
    try { gs.getContext("2d", { willReadFrequently: true }); } catch (e) { caughtG = e; }
    check("an error from the native getContext propagates unchanged", [caughtG === gErr, g.calls.length], [true, 1]);

    // Our own setup failing must leave the native result alone.
    const f = makeRealm();
    const orig = f.HTMLCanvasElement.prototype.transferControlToOffscreen;
    f.HTMLCanvasElement.prototype.transferControlToOffscreen = function () {
      return Object.preventExtensions(orig.call(this));
    };
    f.install();
    let sealed;
    let sealedThrew = false;
    try { sealed = new f.HTMLCanvasElement().transferControlToOffscreen(); } catch { sealedThrew = true; }
    check("wrapper setup failure returns the native surface", [sealedThrew, !!sealed, sealed && Object.hasOwn(sealed, "getContext")], [false, true, false]);

    for (const [name, opts] of [["no HTMLCanvasElement", { noCanvas: true }], ["no transferControlToOffscreen", { noTransfer: true }]]) {
      const m = makeRealm(opts);
      let status;
      try { status = m.install(); } catch (e) { status = "threw " + e.message; }
      check(`${name}: unsupported, no throw`, status, "unsupported");
    }
  }

  // ==========================================================================
  section("[4] upstream's own waveform functions from the bundled ion-dist chunk");
  {
    const AUDIT = "upstream changed the waveform's canvas path - start the removal audit (spec: Lifetime and removal)";
    // CDB_ION_DIST, else the pristine extract's ion-dist (asar or dir), else
    // the hand-extracted tmp/ion-dist. The first that exists is the one judged.
    function ionSource() {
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
      if (env) return statSync(env).isFile() ? fromTree(resolve(env, "..", "..")) : fromDir(env);
      const tree = join(ROOT, "tmp", "extract", "usr", "lib", "claude-desktop");
      // An extract without a readable ion-dist is a finding, not a missing tool.
      if (existsSync(tree)) return fromTree(tree) || { broken: tree };
      const dir = join(ROOT, "tmp", "ion-dist");
      return existsSync(join(dir, "assets", "v1")) ? fromDir(dir) : null;
    }

    // The shortest slice from a `function` keyword that parses is the function.
    function functionAt(source, start) {
      for (let end = source.indexOf("}", start); end !== -1 && end - start < 8000; end = source.indexOf("}", end + 1)) {
        const slice = source.slice(start, end + 1);
        try {
          new vm.Script("(" + slice + ")");
          return slice;
        } catch {}
      }
      return null;
    }
    const functionAround = (source, needle) => {
      const at = source.search(needle);
      if (at === -1) return null;
      for (let s = source.lastIndexOf("function ", at); s !== -1; s = source.lastIndexOf("function ", s - 1)) {
        const fn = functionAt(source, s);
        if (fn && s + fn.length > at) return fn;
        if (s === 0) break;
      }
      return null;
    };
    const nameOf = (fn) => /^function ([\w$]+)\(/.exec(fn)?.[1];

    // Anything upstream's code does that the fakes cannot take ends here too.
    try {
    const src = ionSource();
    if (src === undefined || src?.broken) {
      fail("ion-dist of the extract", `${AUDIT} (no ion-dist can be opened${src?.broken ? " in " + src.broken : ""})`);
    } else if (!src) {
      skip("no ion-dist (no tmp/extract, no tmp/ion-dist, CDB_ION_DIST unset)");
    } else {
      console.log(`  source: ${src.from}`);
      let chunk = null;
      for (const n of src.list()) {
        if (!n.endsWith(".js")) continue;
        const s = src.read(n);
        if (s.includes("transferControlToOffscreen") && s.includes("willReadFrequently") && s.includes("(Windows|X11)")) {
          chunk = { n, s };
          break;
        }
      }
      let surfaceFn = null;
      let drawFn = null;
      let mapName = null;
      if (chunk) {
        surfaceFn = functionAround(chunk.s, /\.transferControlToOffscreen\(\)/);
        drawFn = functionAround(chunk.s, /\.getContext\(["'`]2d["'`],\{willReadFrequently:(?:!0|true)\}\)/);
        mapName = surfaceFn && /([\w$]+)\.get\(/.exec(surfaceFn)?.[1];
      }
      const found = !!(chunk && surfaceFn && drawFn && mapName && nameOf(surfaceFn) && nameOf(drawFn)
        && nameOf(surfaceFn) !== nameOf(drawFn) && drawFn.includes(nameOf(surfaceFn) + "("));
      if (!found) {
        fail("waveform chunk and its two functions", AUDIT);
      } else {
        console.log(`  chunk: ${chunk.n} (${nameOf(surfaceFn)}, ${nameOf(drawFn)})`);
        check("waveform chunk and its two functions found", found, true);
        const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36";
        const drive = (withFix) => {
          const r = makeRealm({ userAgent: UA });
          if (withFix) r.install();
          vm.runInContext(`var ${mapName}=new WeakMap;${surfaceFn};${drawFn};`, r.W);
          const canvas = new r.HTMLCanvasElement();
          canvas.ownerDocument = {
            defaultView: {
              devicePixelRatio: 1,
              visualViewport: { scale: 1 },
              getComputedStyle: () => ({ color: "#000" }),
            },
          };
          const box = { clientWidth: 400, clientHeight: 20 };
          const draw = (key) => r.W[nameOf(drawFn)](canvas, box, [0.2, 0.5], 0, key);
          let key = draw("");
          draw(key);
          const first = r.calls.map((c) => ({ kind: c.kind, type: c.args[0], read: c.read }));
          r.calls.length = 0;
          box.clientWidth = 500;
          key = draw(key);
          const resized = r.calls.map((c) => ({ kind: c.kind, args: c.args, self: c.self === canvas }));
          return { first, resized, key };
        };
        const wantFirst = (flag) => ({ kind: "offscreen", type: "2d", read: { willReadFrequently: flag } });
        const old = drive(false);
        check("without the fix: the transferred surface asks for willReadFrequently (the removal pin)", old.first[0], wantFirst(true));
        const fixed = drive(true);
        check("with the fix: the flag is off at the first size", fixed.first[0], wantFirst(false));
        check("with the fix: and stays off on the next frame", fixed.first[1], wantFirst(false));
        check("with the fix: the waveform still draws (key returned)", typeof fixed.key === "string" && fixed.key.length > 0, true);
        check("after a size change: the normal canvas, upstream's arguments untouched", fixed.resized,
          [{ kind: "element", args: ["2d", { willReadFrequently: true }], self: true }]);
      }
    }
    } catch (e) {
      fail("upstream's waveform functions against the fakes", `${AUDIT} (${e && e.message})`);
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${pass} passed, ${failures.length} failed${skipped ? ", some sections SKIPPED" : ""}`);
process.exit(failures.length ? 1 : skipped ? SKIP_EXIT : 0);
