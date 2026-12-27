/*
 * theme-engine-harness.mjs - shared plumbing for the theme/spinner test suites
 * (core/test-spinner-main.mjs, core/test-spinner-dom.mjs, core/test-theme-scope.mjs,
 * core/test-theme-inherit-reload.mjs, community/test-picker-gaming.mjs).
 *
 * The theme engine is a JS IIFE that patches/core/add_feature_custom_themes.nim PREPENDS to
 * the main bundle, so the only faithful way to test it is to run the real compiled patch
 * and execute what it produced. That is what buildInjectedModule() does: it applies the
 * patch binary to a file containing nothing but `"use strict";`, which leaves a
 * standalone CommonJS module holding the engine and nothing else.
 *
 * No npm dependency: electron is shimmed with a plain object, and the DOM suites drive
 * a headless Chromium that is already on the machine. Every suite is deterministic -
 * fixtures are defined in the suites, and the assertions that DO look at bundled data
 * read it from js/*.json rather than hardcoding today's contents.
 *
 * Exit code 3 means SKIP (a tool this suite needs is not installed);
 * scripts/validate-patches.sh treats it as SKIP rather than FAIL.
 */
import { readFileSync, writeFileSync, mkdtempSync, existsSync, chmodSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { unescapeHtml } from "./unescape-html.mjs";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const SKIP_EXIT = 3;
const PATCH_BIN = join(ROOT, "patches", "core", "add_feature_custom_themes");

export class Skip extends Error {}

/** Run the real patch binary over a bare "use strict"; file -> the engine as a module. */
export function buildInjectedModule() {
  if (!existsSync(PATCH_BIN)) {
    // Not compiled yet: try, but never make installing a toolchain this suite's problem.
    try {
      execFileSync("make", ["-C", join(ROOT, "patches"), "core/add_feature_custom_themes"],
        { stdio: "ignore" });
    } catch {}
  }
  if (!existsSync(PATCH_BIN)) {
    throw new Skip("patches/core/add_feature_custom_themes is not compiled " +
      "(run: make -C patches core/add_feature_custom_themes)");
  }
  try { chmodSync(PATCH_BIN, 0o755); } catch {}
  const dir = mkdtempSync(join(tmpdir(), "cdb-engine-"));
  const mod = join(dir, "engine.cjs");
  writeFileSync(mod, '"use strict";\n');
  execFileSync(PATCH_BIN, [mod], { stdio: "ignore" });
  const src = readFileSync(mod, "utf8");
  if (!src.includes("globalThis.__cdbThemes=")) {
    throw new Error("the patch did not inject the theme engine into the stub module");
  }
  return mod;
}

/**
 * Load the engine with electron shimmed. `config` (an object) is written to
 * claude-desktop-extra.jsonc in a fresh userData dir BEFORE the engine boots, which is
 * how the engine sees themes and an activeTheme. `files` ({ "<relative path>": text })
 * seeds further files under userData first - claude-desktop-extra.json, themes.d/*.json
 * - so the loader's precedence and the themes.d/ reader can be exercised from boot.
 * `transform` (src -> src) rewrites the built module before it is loaded; a suite uses it
 * to run a control against an older variant of the engine (it must return changed text).
 */
export function installEngine({ config, files, transform } = {}) {
  const require2 = createRequire(import.meta.url);
  const fs = require2("fs"), os = require2("os"), path = require2("path");
  const Module = require2("module");
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "cdb-userdata-"));
  for (const rel of Object.keys(files || {})) {
    const abs = path.join(userData, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, files[rel]);
  }
  if (config) {
    fs.writeFileSync(path.join(userData, "claude-desktop-extra.jsonc"),
      JSON.stringify(config, null, 2));
  }
  const appEvents = {};
  // Upstream's preload severs window.opener in every pop-out, so wc.opener is set while
  // web-contents-created fires and null by dom-ready (measured on Electron 45).
  const onApp = (e, f) => {
    appEvents[e] = e !== "web-contents-created" ? f : (ev, wc) => {
      f(ev, wc);
      if (wc.created) wc.created();
    };
  };
  const ntEvents = {};
  const nativeTheme = { shouldUseDarkColors: false, on: (e, f) => (ntEvents[e] = f), emit: (e) => ntEvents[e] && ntEvents[e]() };
  const BrowserWindow = { fromWebContents: (wc) => wc.win || null };
  const fakeElectron = { app: { getPath: () => userData, on: onApp }, nativeTheme, BrowserWindow };
  const orig = Module._load;
  Module._load = function (req, ...rest) {
    return req === "electron" ? fakeElectron : orig.call(this, req, ...rest);
  };
  const diag = [];
  globalThis.__cdbDiag = (m) => diag.push(m);
  try {
    const mod = buildInjectedModule();
    if (transform) {
      const src = readFileSync(mod, "utf8");
      const out = transform(src);
      if (out === src) throw new Error("installEngine transform left the engine unchanged");
      writeFileSync(mod, out);
    }
    require2(mod);
  } finally {
    Module._load = orig;
  }
  return { themes: globalThis.__cdbThemes, appEvents, diag, userData, nativeTheme };
}

/** What WebFrameMain.origin reports for a document loaded from `url` ("file://" for a file). */
export const originOfUrl = (url) => /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i.exec(url || "")?.[0] ?? "null";

/** A webContents that records every insertCSS / executeJavaScript it is handed. */
/**
 * `opts` (optional): `hosted` / `noWindow` / `winDestroyed` (window ownership, see below); `deferInsert` holds insertCSS promises until wc.flushInserts(); `type` is what getType() returns (default "window", what a main
 * view and a window.open child report); `opener` is the wc.opener value - an object, a
 * getter-throwing marker via `openerThrows`, or absent (undefined, as on a plain wc). It is
 * null once web-contents-created has fired, unless `openerStays`: the maintainer's log shows
 * themed pop-outs, which needed the opener at dom-ready, up to the upgrade to 6.28899.2 on
 * 2026-11-21 and none after. `openerLate` is the reverse, null at creation and set afterwards.
 * An opener without an `origin` gets the one of its URL. `wc.origin` is what mainFrame.origin
 * returns: the opener's (about:blank inherits it), else the URL's, or `opts.origin`;
 * `originThrows` and `noFrame` model a disposed frame.
 */
export function mkWc(url = "https://claude.ai/new", opts = {}) {
  const ev = {};
  let keyN = 0;
  const wc = {
    css: [], js: [], removedKeys: [], destroyed: false,
    getURL: () => url,
    getType: () => {
      if (opts.typeThrows) throw new Error("getType failed");
      return opts.type || "window";
    },
    on: (e, fn) => { ev[e] = fn; },
    once: (e, fn) => { ev[e] = fn; },
    isDestroyed: () => wc.destroyed,
    insertCSS: (c) => {
      wc.css.push(c);
      const k = "k" + ++keyN;
      // opts.deferInsert: the promise stays pending until wc.flushInserts() (a held push)
      if (opts.deferInsert) return new Promise((res) => wc.pendingInserts.push(() => res(k)));
      return Promise.resolve(k);
    },
    pendingInserts: [],
    flushInserts: () => { const p = wc.pendingInserts.splice(0); p.forEach((f) => f()); },
    removeInsertedCSS: (k) => { wc.removedKeys.push(k); return Promise.resolve(); },
    executeJavaScript: (s) => { wc.js.push(s); return Promise.resolve(); },
    fire: (e, ...args) => ev[e] && ev[e](...args),
    sheet: () => wc.css[wc.css.length - 1],
    // the BrowserWindow this webContents belongs to; records setBackgroundColor calls
    // `webContents` is the window's OWN webContents: a popout/shell wc owns its window. opts.hosted
    // makes it a view in another window (fromWebContents resolves to the HOST, whose own
    // webContents is a different object); opts.noWindow makes fromWebContents return null.
    win: { bg: [], isDestroyed: () => !!opts.winDestroyed, setBackgroundColor: (c) => wc.win.bg.push(c) },
  };
  wc.win.webContents = opts.hosted ? { host: true } : wc;
  if (opts.noWindow) wc.win = null;
  const opener = opts.opener;
  if (opener && !("origin" in opener)) opener.origin = originOfUrl(opener.url);
  let created = false;
  wc.created = () => { created = true; };
  if (opts.openerThrows) {
    Object.defineProperty(wc, "opener", { get() { throw new Error("opener failed"); } });
  } else if ("opener" in opts) {
    Object.defineProperty(wc, "opener", {
      get: () => (opts.openerStays || created === !!opts.openerLate ? opener : null),
    });
  }
  wc.origin = "origin" in opts ? opts.origin : opener ? opener.origin : originOfUrl(url);
  const frame = {
    get origin() {
      if (opts.originThrows) throw new Error("frame disposed");
      return wc.origin;
    },
  };
  wc.mainFrame = opts.noFrame ? null : frame;
  return wc;
}

/** The main process pushes "var __CDB_SPINNER_SPEC=<json>;\n<injector>" - read the spec back. */
export function lastSpinnerPayload(wc) {
  return wc.js.filter((s) => s.indexOf("var __CDB_SPINNER_SPEC=") === 0).pop();
}
export function pushedSpec(wc) {
  const p = lastSpinnerPayload(wc);
  if (!p) return undefined;
  const m = /^var __CDB_SPINNER_SPEC=([\s\S]*?);\n/.exec(p);
  return m ? JSON.parse(m[1]) : undefined;
}

/** Let the engine's insertCSS/executeJavaScript promises settle. */
export const settle = () => new Promise((r) => setTimeout(r, 25));

export function readJson(rel) {
  return JSON.parse(readFileSync(join(ROOT, rel), "utf8"));
}

export function findChromium() {
  for (const c of ["chromium", "chromium-browser", "google-chrome-stable", "google-chrome"]) {
    try {
      const p = execFileSync("/bin/sh", ["-c", "command -v " + c], { encoding: "utf8" }).trim();
      if (p) return p;
    } catch {}
  }
  return null;
}

/**
 * Load a page in headless Chromium and return its dumped DOM. Virtual time keeps the
 * async steps (rAF-debounced observer sweeps, promise chains) deterministic instead of
 * racing the dump.
 */
export function dumpDom(chromium, pagePath, extraArgs = []) {
  return execFileSync(chromium, [
    "--headless", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
    "--virtual-time-budget=5000", ...extraArgs, "--dump-dom", "file://" + pagePath,
  ], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
}

/** Pull the PASS/FAIL lines a page wrote into <pre id="..."> back out of the dumped DOM. */
export function readProbe(dom, id) {
  const m = new RegExp('<pre id="' + id + '"[^>]*>([\\s\\S]*?)</pre>').exec(dom);
  if (!m) return null;
  return unescapeHtml(m[1]).trim().split("\n");
}

/** Console reporter shared by all three suites. */
export function reporter(title) {
  let fails = 0, checks = 0;
  console.log(title);
  return {
    ok(cond, label, extra) {
      checks++;
      if (!cond) fails++;
      console.log((cond ? "  PASS " : "  FAIL ") + label + (extra ? "  -> " + extra : ""));
    },
    note(msg) { console.log("  note  " + msg); },
    section(msg) { console.log("\n" + msg); },
    /** Report the page's own lines (DOM suites) as our results. */
    lines(list) {
      for (const l of list) {
        checks++;
        if (l.startsWith("FAIL")) fails++;
        console.log("  " + l);
      }
    },
    done() {
      console.log("\n" + (fails === 0
        ? "ALL " + checks + " CHECKS PASSED"
        : fails + "/" + checks + " CHECK(S) FAILED"));
      process.exit(fails === 0 ? 0 : 1);
    },
  };
}

/** Wrap a suite so a missing tool exits SKIP instead of FAIL. */
export async function runSuite(fn) {
  try {
    await fn();
  } catch (e) {
    if (e instanceof Skip) {
      console.log("  SKIP  " + e.message);
      process.exit(SKIP_EXIT);
    }
    throw e;
  }
}
