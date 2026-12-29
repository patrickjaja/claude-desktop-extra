#!/usr/bin/env node
// Feature test harness for patches/core/add_feature_about_extra.nim (#366).
// Exit codes: 0 = PASS, 3 = SKIP, other = FAIL.

import {
  accessSync,
  chmodSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const BIN = process.env.CDB_PATCH_BIN || path.join(ROOT, "patches", "core", "add_feature_about_extra");
const CSS_PATH = path.join(ROOT, "js", "about_extra_page.css");
const PAGE_JS_PATH = path.join(ROOT, "js", "about_extra_page.js");

let pass = 0;
const failures = [];
const J = JSON.stringify;

function check(label, actual, expected) {
  if (J(actual) === J(expected)) {
    pass++;
    console.log("  PASS " + label + "  -> " + J(actual));
  } else {
    failures.push(label);
    console.error("  FAIL " + label + "  -> got " + J(actual) + ", expected " + J(expected));
  }
}

function section(title) {
  console.log("\n" + title);
}

try {
  accessSync(BIN, constants.X_OK);
} catch {
  console.log("SKIP: " + BIN + " not compiled (cd patches && make)");
  process.exit(3);
}

const scratch = mkdtempSync(path.join(os.tmpdir(), "cdb-about-extra-test-"));
const cleanup = () => {
  try {
    rmSync(scratch, { recursive: true, force: true });
  } catch {}
};
process.on("exit", cleanup);
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(sig, () => {
    cleanup();
    process.exit(130);
  });
}

const FIXTURE = `"use strict";
function G(){return{formatMessage:(m,v)=>m.defaultMessage.replace("{appName}",v?.appName||"Claude")}}
var u={app:{name:"Claude"}};
function WKc(){}
function makeHelpMenu(){return {label:"Help",submenu:[{label:"Get Support",click:()=>{}},{label:G().formatMessage({defaultMessage:"About {appName}",id:"L1/L8FdLWg"},{appName:u.app.name}),click:WKc}]}}
`;

function runPatch(name, src) {
  const f = path.join(scratch, name);
  writeFileSync(f, src);
  const r = spawnSync(BIN, [f], { encoding: "utf8" });
  return {
    file: f,
    status: r.status,
    out: (r.stdout || "") + (r.stderr || ""),
    text: readFileSync(f, "utf8"),
  };
}

// ============================================================================
section("1. Patch apply, idempotency, and strictness checks");
const p1 = runPatch("fixture.js", FIXTURE);
check("applies to synthetic fixture (exit 0)", p1.status, 0);
check("does not inject Help menu item marker", p1.text.includes("/*__CDB_ABOUT_HELP_ITEM__*/"), false);
const nc = spawnSync(process.execPath, ["--check", p1.file], { encoding: "utf8" });
check("patched fixture passes node --check", nc.status, 0);

const p2 = runPatch("fixture-idem.js", p1.text);
check("re-running patch is idempotent (exit 0)", p2.status, 0);
check("idempotent run leaves file byte-identical", p2.text === p1.text, true);

const pPartial = runPatch("partial.js", '"use strict";\nvar x="__cdb_about_extra";\n' + FIXTURE.slice(14));
check("partial injection fails loudly", pPartial.status !== 0, true);

const pMissingStrict = runPatch("missing-use-strict.js", "function nope(){}\n");
check('missing "use strict"; anchor fails loudly', pMissingStrict.status !== 0, true);

// ============================================================================
section("2. Main-process runtime behavior (cdb-release.json, platforms, nav guards, resize)");

function bootSandbox({ platform = "linux", releaseJson = undefined, appVersion = "18.35363.2" } = {}) {
  const resDir = mkdtempSync(path.join(scratch, "res-"));
  if (releaseJson !== undefined) {
    writeFileSync(
      path.join(resDir, "cdb-release.json"),
      typeof releaseJson === "string" ? releaseJson : JSON.stringify(releaseJson)
    );
  }

  const app = new EventEmitter();
  app.name = "Claude";
  app.getVersion = () => appVersion;

  const openedUrls = [];
  const logs = [];
  let windowFromWc = null;

  class FakeBrowserWindow {
    constructor(w = 320, h = 428, resizable = false) {
      this._w = w;
      this._h = h;
      this._resizable = resizable;
      this._destroyed = false;
      this.ops = [];
    }
    isDestroyed() { return this._destroyed; }
    getContentSize() { return [this._w, this._h]; }
    isResizable() { return this._resizable; }
    setResizable(v) { this._resizable = v; this.ops.push(["setResizable", v]); }
    setContentSize(w, h) { this._w = w; this._h = h; this.ops.push(["setContentSize", w, h]); }
    static fromWebContents(wc) { return wc === windowFromWc?.wc ? windowFromWc.win : null; }
  }

  const electronMock = {
    app,
    shell: {
      openExternal: (url) => {
        openedUrls.push(url);
        return Promise.resolve();
      },
    },
    BrowserWindow: FakeBrowserWindow,
  };

  const sandbox = {
    process: { platform, resourcesPath: resDir },
    console,
    URL,
    Buffer,
    setTimeout,
    clearTimeout,
    __cdbDiag: (m) => logs.push(m),
    require: (id) => {
      if (id === "electron") return electronMock;
      if (id === "path") return path;
      if (id === "fs") return { readFileSync };
      if (id === "url") return { URL };
      throw new Error("Unexpected require: " + id);
    },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(p1.text, sandbox);

  return {
    sandbox,
    app,
    openedUrls,
    logs,
    FakeBrowserWindow,
    setActiveWindow(wc, win) {
      windowFromWc = { wc, win };
    },
  };
}

// 6 formats + -N tag check
const formatCases = [
  ["pacman", "pacman", "v18.35363.2"],
  ["deb", "deb", "v18.35363.2-2"],
  ["rpm", "RPM", "v18.35363.2"],
  ["appimage", "AppImage", "v18.35363.2"],
  ["nix", "Nix", "v18.35363.2-3"],
  ["gentoo", "Gentoo", "v18.35363.2"],
];
for (const [fmt, label, tag] of formatCases) {
  const sb = bootSandbox({ releaseJson: { tag, format: fmt } });
  const info = sb.sandbox.globalThis.__cdbAboutExtra.readBuildInfo();
  check(`format ${fmt} -> ${label} (${tag})`, [info.tag, info.format, info.formatLabel, info.source], [
    tag,
    fmt,
    label,
    "cdb-release.json",
  ]);
}

// Missing / malformed / bad-tag fallbacks
{
  const sbMissing = bootSandbox({ releaseJson: undefined, appVersion: "18.35363.2" });
  const info = sbMissing.sandbox.globalThis.__cdbAboutExtra.readBuildInfo();
  check("missing cdb-release.json falls back to app.getVersion()", [info.tag, info.format, info.formatLabel, info.source], [
    "v18.35363.2",
    null,
    null,
    "app.getVersion()",
  ]);

  const sbBadJson = bootSandbox({ releaseJson: "{broken", appVersion: "18.35363.2" });
  const infoBad = sbBadJson.sandbox.globalThis.__cdbAboutExtra.readBuildInfo();
  check("malformed cdb-release.json falls back cleanly", [infoBad.tag, infoBad.format, infoBad.source], [
    "v18.35363.2",
    null,
    "app.getVersion()",
  ]);

  const sbBadTag = bootSandbox({ releaseJson: { tag: "not-a-tag", format: "pacman" }, appVersion: "18.35363.2" });
  const infoTag = sbBadTag.sandbox.globalThis.__cdbAboutExtra.readBuildInfo();
  check("invalid tag in cdb-release.json rejected", [infoTag.tag, infoTag.format, infoTag.source], [
    "v18.35363.2",
    null,
    "app.getVersion()",
  ]);
}

// Non-Linux no-op
for (const plat of ["win32", "darwin"]) {
  const sb = bootSandbox({ platform: plat, releaseJson: { tag: "v18.35363.2", format: "pacman" } });
  check(`${plat}: __cdbAboutExtra not defined`, sb.sandbox.globalThis.__cdbAboutExtra, undefined);
  check(`${plat}: no web-contents-created listener`, sb.app.listenerCount("web-contents-created"), 0);
  const menu = sb.sandbox.makeHelpMenu();
  check(`${plat}: Help menu has no extra item`, menu.submenu.map((i) => i.label), ["Get Support", "About Claude"]);
}

// Linux Help menu stays untouched
{
  const sb = bootSandbox({ platform: "linux", releaseJson: { tag: "v18.35363.2", format: "pacman" } });
  const menu = sb.sandbox.makeHelpMenu();
  check("linux: Help menu has no extra item", menu.submenu.map((i) => i.label), [
    "Get Support",
    "About Claude",
  ]);
}

// web-contents-created + dom-ready + URL allowlist + resize
{
  const sb = bootSandbox({ platform: "linux", releaseJson: { tag: "v18.35363.2-1", format: "pacman" } });

  function makeWc(url, execResult = { ok: true, targetHeight: 540 }) {
    const wc = new EventEmitter();
    wc._url = url;
    wc._destroyed = false;
    wc._winOpenHandler = null;
    wc.insertedCss = [];
    wc.removedCss = [];
    wc.execScripts = [];
    wc.isDestroyed = () => wc._destroyed;
    wc.getURL = () => wc._url;
    wc.setWindowOpenHandler = (fn) => { wc._winOpenHandler = fn; };
    wc.insertCSS = async (css) => {
      wc.insertedCss.push(css);
      return "css-key-" + wc.insertedCss.length;
    };
    wc.removeInsertedCSS = async (k) => { wc.removedCss.push(k); };
    wc.executeJavaScript = async (code) => {
      wc.execScripts.push(code);
      return execResult;
    };
    return wc;
  }

  for (const ignoredUrl of [
    "https://claude.ai/new",
    "app://localhost/index.html",
    "about:blank",
    "file:///usr/lib/claude-desktop/resources/app.asar/.vite/renderer/main_window/index.html",
    "claude-ui://bundle/main_window/index.html",
    "claude-ui://other/about_window/about.html",
    "claude-ui-generated://page/about_window/about.html",
  ]) {
    const wc = makeWc(ignoredUrl);
    sb.app.emit("web-contents-created", {}, wc);
    wc.emit("dom-ready");
    await new Promise((r) => setTimeout(r, 10));
    check(`ignores non-About URL ${ignoredUrl}`, [wc.insertedCss.length, wc.execScripts.length, wc._winOpenHandler === null], [
      0,
      0,
      true,
    ]);
  }

  const aboutUrl = "file:///usr/lib/claude-desktop/resources/app.asar/.vite/renderer/about_window/about.html";
  const wc = makeWc(aboutUrl, { ok: true, targetHeight: 552 });
  const win = new sb.FakeBrowserWindow(320, 428, false);
  sb.setActiveWindow(wc, win);
  sb.app.emit("web-contents-created", {}, wc);
  wc.emit("dom-ready");
  await new Promise((r) => setTimeout(r, 20));

  check("About URL receives CSS and JS", [wc.insertedCss.length, wc.execScripts.length], [1, 1]);
  {
    // v19.39161.1 loads every bundled page from upstream's claude-ui://bundle scheme.
    const wcB = makeWc("claude-ui://bundle/about_window/about.html", { ok: true, targetHeight: 552 });
    sb.setActiveWindow(wcB, new sb.FakeBrowserWindow(320, 428, false));
    sb.app.emit("web-contents-created", {}, wcB);
    wcB.emit("dom-ready");
    await new Promise((r) => setTimeout(r, 20));
    check("About URL on claude-ui://bundle receives CSS and JS", [wcB.insertedCss.length, wcB.execScripts.length], [1, 1]);
    sb.setActiveWindow(wc, win);
  }
  check("About window resized to fit content", win.getContentSize(), [320, 552]);
  check("About window restored non-resizable after resize", win.isResizable(), false);

  // Second dom-ready removes prior CSS key
  wc.emit("dom-ready");
  await new Promise((r) => setTimeout(r, 20));
  check("second dom-ready removes previous CSS key", wc.removedCss, ["css-key-1"]);

  // Clamp check (> 640 -> 640)
  const wcTall = makeWc(aboutUrl, { ok: true, targetHeight: 999 });
  const winTall = new sb.FakeBrowserWindow(320, 428, false);
  sb.setActiveWindow(wcTall, winTall);
  sb.app.emit("web-contents-created", {}, wcTall);
  wcTall.emit("dom-ready");
  await new Promise((r) => setTimeout(r, 20));
  check("resize height clamped to 640", winTall.getContentSize(), [320, 640]);

  // Security allowlist checks
  sb.openedUrls.length = 0;
  const rRepo = wc._winOpenHandler({ url: "https://github.com/patrickjaja/claude-desktop-extra" });
  const rSite = wc._winOpenHandler({ url: "https://patrickjaja.github.io/claude-desktop-extra/" });
  const rEvil1 = wc._winOpenHandler({ url: "https://evil.example/" });
  const rEvil2 = wc._winOpenHandler({ url: "https://github.com/patrickjaja/claude-desktop-extra/issues" });
  const rEvil3 = wc._winOpenHandler({ url: "javascript:alert(1)" });
  const rEvil4 = wc._winOpenHandler({ url: "file:///etc/passwd" });
  check("windowOpenHandler always denies", [rRepo.action, rSite.action, rEvil1.action, rEvil2.action, rEvil3.action, rEvil4.action], [
    "deny",
    "deny",
    "deny",
    "deny",
    "deny",
    "deny",
  ]);
  check("windowOpenHandler opens only exact allowlisted URLs", sb.openedUrls, [
    "https://github.com/patrickjaja/claude-desktop-extra",
    "https://patrickjaja.github.io/claude-desktop-extra/",
  ]);

  // will-navigate checks
  sb.openedUrls.length = 0;
  let preventedSelf = false;
  wc.emit("will-navigate", { preventDefault: () => { preventedSelf = true; } }, aboutUrl);
  check("will-navigate allows about.html itself", preventedSelf, false);

  let preventedRepo = false;
  wc.emit(
    "will-navigate",
    { preventDefault: () => { preventedRepo = true; } },
    "https://github.com/patrickjaja/claude-desktop-extra"
  );
  check("will-navigate prevents in-window nav to repo and opens externally", [preventedRepo, sb.openedUrls.slice()], [
    true,
    ["https://github.com/patrickjaja/claude-desktop-extra"],
  ]);

  let preventedEvil = false;
  sb.openedUrls.length = 0;
  wc.emit("will-navigate", { preventDefault: () => { preventedEvil = true; } }, "https://evil.example/");
  check("will-navigate blocks non-allowlisted URL without openExternal", [preventedEvil, sb.openedUrls.length], [true, 0]);
}

// ============================================================================
section("3. CSS & DOM injection checks");
{
  const css = readFileSync(CSS_PATH, "utf8");
  check("CSS defines .cdb-about-rainbow", css.includes(".cdb-about-rainbow"), true);
  check("CSS defines @keyframes cdb-about-rainbow", css.includes("@keyframes cdb-about-rainbow"), true);
  check("CSS has @supports background-clip: text", css.includes("background-clip: text"), true);
  check("CSS respects prefers-reduced-motion", css.includes("prefers-reduced-motion: reduce"), true);
  check("CSS has zero external url(...) references", /url\s*\(/i.test(css), false);

  // Lightweight DOM simulation for js/about_extra_page.js
  class FakeElem {
    constructor(tag, doc) {
      this.tagName = tag.toUpperCase();
      this._doc = doc;
      this.id = "";
      this.className = "";
      this._text = "";
      this.children = [];
      this.parentElement = null;
      this.attrs = {};
      this.listeners = {};
      this.scrollHeight = 536;
      const self = this;
      this.classList = {
        _set: new Set(),
        add(c) { this._set.add(c); self.className = [...this._set].join(" "); },
        contains(c) { return this._set.has(c); },
      };
    }
    set textContent(v) { this._text = String(v); }
    get textContent() {
      if (this._text) return this._text;
      return this.children.map((c) => c.textContent).join("");
    }
    appendChild(child) {
      child.parentElement = this;
      this.children.push(child);
      if (child.id) this._doc._byId.set(child.id, child);
      return child;
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === "id") this._doc._byId.set(String(v), this);
    }
    getAttribute(k) { return this.attrs[k] ?? null; }
    addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
    dispatchClick() { (this.listeners.click || []).forEach((fn) => fn()); }
    querySelector(sel) {
      const walk = (n) => {
        for (const c of n.children) {
          if (sel.startsWith(".") && c.className.split(/\s+/).includes(sel.slice(1))) return c;
          if (sel.toLowerCase() === c.tagName.toLowerCase()) return c;
          const r = walk(c);
          if (r) return r;
        }
        return null;
      };
      return walk(this);
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children) {
          if (sel.startsWith(".") && c.className.split(/\s+/).includes(sel.slice(1))) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
  }

  const doc = {
    _byId: new Map(),
    documentElement: { scrollHeight: 536 },
    body: null,
    createElement(tag) { return new FakeElem(tag, doc); },
    createElementNS(_ns, tag) { return new FakeElem(tag, doc); },
    getElementById(id) { return doc._byId.get(id) || null; },
    querySelector(sel) { return doc.body ? doc.body.querySelector(sel) : null; },
  };
  doc.body = new FakeElem("body", doc);
  const root = new FakeElem("div", doc);
  root.className = "flex flex-col items-center w-full h-full pt-16 nc-drag";
  const h2 = new FakeElem("h2", doc);
  h2.textContent = "Claude for Linux";
  root.appendChild(h2);
  doc.body.appendChild(root);

  const copied = [];
  const pageSrc = readFileSync(PAGE_JS_PATH, "utf8");
  const pageSb = {
    document: doc,
    navigator: { clipboard: { writeText: async (t) => { copied.push(t); } } },
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    setTimeout,
    clearTimeout,
  };
  vm.createContext(pageSb);
  const infoArg = {
    tag: "v18.35363.2",
    format: "pacman",
    formatLabel: "pacman",
    repoUrl: "https://github.com/patrickjaja/claude-desktop-extra",
    siteUrl: "https://patrickjaja.github.io/claude-desktop-extra/",
  };

  const res1 = await vm.runInContext(`(${pageSrc})(${JSON.stringify(infoArg)})`, pageSb);
  check("page script resolves ok + targetHeight", [res1.ok, res1.targetHeight], [true, 536]);
  check("root gets .cdb-about-root-patched", root.classList.contains("cdb-about-root-patched"), true);

  const card = doc.getElementById("cdb-about-extra-card");
  check("card mounted with nc-no-drag", Boolean(card && card.className.includes("nc-no-drag")), true);
  const titleEl = card.querySelector(".cdb-about-rainbow");
  check("rainbow title text", titleEl?.textContent, "Claude Desktop Extra");

  const links = card.querySelectorAll(".cdb-about-link");
  check("2 links rendered with rel=noopener noreferrer", links.map((a) => [a.textContent, a.href, a.target, a.rel]), [
    ["GitHub", infoArg.repoUrl, "_blank", "noopener noreferrer"],
    ["Website", infoArg.siteUrl, "_blank", "noopener noreferrer"],
  ]);

  const buildBtn = card.querySelector(".cdb-about-build-btn");
  check("build pill label", buildBtn.textContent, "v18.35363.2 · pacman");
  buildBtn.dispatchClick();
  await new Promise((r) => setTimeout(r, 15));
  check("clicking build pill copies text and updates label", [copied, buildBtn.textContent], [
    ["claude-desktop-extra v18.35363.2 (pacman)"],
    "Copied build info",
  ]);

  // Idempotent re-run
  const countBefore = root.children.length;
  const res2 = await vm.runInContext(`(${pageSrc})(${JSON.stringify(infoArg)})`, pageSb);
  check("page script re-run is idempotent", [res2.ok, root.children.length], [true, countBefore]);
}

// ============================================================================
section("4. Real pristine bundle check (if tmp/app.asar.contents exists)");
const bundleDir = path.join(ROOT, "tmp", "app.asar.contents", ".vite", "build");
if (existsSync(path.join(bundleDir, "index.js"))) {
  const fileNames = readdirSync(bundleDir)
    .filter((f) => f === "index.js" || f === "index.pre.js" || /^index\.chunk-.*\.js$/.test(f))
    .sort((a, b) => (a === "index.js" ? -1 : b === "index.js" ? 1 : a.localeCompare(b)));
  const MARKER = (name) => `\n/*__CDB_TEST_SPLIT__${name}__*/\n`;
  const origParts = fileNames.map((f) => readFileSync(path.join(bundleDir, f), "utf8"));
  const concat = fileNames.map((f, i) => (i === 0 ? origParts[i] : MARKER(f) + origParts[i])).join("");
  const rReal1 = runPatch("real-index.js", concat);
  check("applies to real pristine bundle (exit 0)", rReal1.status, 0);

  let splitOk = true;
  let allChunksValid = true;
  let cursor = 0;
  for (let i = 0; i < fileNames.length; i++) {
    let chunkText;
    if (i + 1 < fileNames.length) {
      const m = MARKER(fileNames[i + 1]);
      const idx = rReal1.text.indexOf(m, cursor);
      if (idx < 0) {
        splitOk = false;
        break;
      }
      chunkText = rReal1.text.slice(cursor, idx);
      cursor = idx + m.length;
    } else {
      chunkText = rReal1.text.slice(cursor);
    }
    if (chunkText !== origParts[i]) {
      const tmpChunk = path.join(scratch, fileNames[i]);
      writeFileSync(tmpChunk, chunkText);
      const ncReal = spawnSync(process.execPath, ["--check", tmpChunk], { encoding: "utf8" });
      if (ncReal.status !== 0) allChunksValid = false;
    }
  }
  check("patched real bundle chunks split cleanly and pass node --check", [splitOk, allChunksValid], [true, true]);
  const rReal2 = runPatch("real-index-idem.js", rReal1.text);
  check("real bundle re-run is idempotent", [rReal2.status, rReal2.text === rReal1.text], [0, true]);
} else {
  console.log("  INFO tmp/app.asar.contents not present; skipping real-bundle subcheck");
}

console.log(`\nSummary: ${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
