#!/usr/bin/env node
/*
 * test-system-info.mjs - the "System info in the side panel" community switch
 * (patches/community/add_feature_system_info.nim -> js/system_info_main.js +
 * js/system_info_page.js).
 *
 * A. the real main module with electron shimmed and a temporary userData dir
 *    (off by default, unit, .jsonc precedence, host routing, teardown on refresh)
 * B. the sampler against this machine (shape, folder fallback, temperature pick)
 * C. the compiled patch on a bundle-head fixture
 * D. a headless Chromium DOM suite against the real page script on a side panel
 *    shaped like claude.ai's (v19.28495.1, baseline/SYSTEM_INFO_ANCHORS.md)
 * E. the Extra settings wiring (handlers, bridge, Community Features row)
 *
 * Exit codes follow the repo convention: 0 = PASS, 3 = SKIP, other = FAIL.
 */
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, existsSync, accessSync, constants } from "node:fs";
import { spawnSync } from "node:child_process";
import os, { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import Module from "node:module";
import { findChromium, dumpDom, readProbe } from "../lib/theme-engine-harness.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const MODULE_PATH = join(ROOT, "js/system_info_main.js");
const PAGE_PATH = join(ROOT, "js/system_info_page.js");
const PATCH_BIN = join(ROOT, "patches", "community", "add_feature_system_info");
const MARKER = "/*__CDB_SYSTEM_INFO__*/";
const SKIP_EXIT = 3;

let pass = 0, fail = 0;
const skippedTools = [];
const ok = (c, n) => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log("  FAIL " + n); } };

if (!existsSync(MODULE_PATH) || !existsSync(PAGE_PATH)) {
  console.log("  FAIL js/system_info_* asset(s) missing");
  process.exit(1);
}

function load(dir, opts = {}) {
  const created = [];
  const appHandlers = {};
  const diags = [];
  const electron = {
    app: {
      getPath: () => { if (dir === null) throw new Error("no userData"); return dir; },
      on: (ev, fn) => { appHandlers[ev] = fn; },
      whenReady: () => Promise.resolve()
    },
    webContents: { getAllWebContents: () => created }
  };
  const sandbox = {
    require: (m) => (m === "electron" ? electron : m === "fs" && opts.fs ? opts.fs : Module.createRequire(import.meta.url)(m)),
    process: { platform: opts.platform || "linux", env: {}, pid: process.pid },
    console, setTimeout, clearTimeout, Promise, Date, Math, JSON
  };
  sandbox.__cdbDiag = (line) => diags.push(String(line));
  sandbox.globalThis = sandbox;
  vm.runInContext(readFileSync(MODULE_PATH, "utf8"), vm.createContext(sandbox));
  const t = { created, appHandlers, sandbox, diags };
  t.open = (url) => {
    const rec = { js: [] };
    const wcHandlers = {};
    const wc = {
      getURL: () => url,
      isDestroyed: () => false,
      on: (ev, fn) => { wcHandlers[ev] = fn; },
      executeJavaScript: (src) => { rec.js.push(src); return Promise.resolve(); }
    };
    created.push(wc);
    if (appHandlers["web-contents-created"]) appHandlers["web-contents-created"]({}, wc);
    rec.domReady = () => wcHandlers["dom-ready"] && wcHandlers["dom-ready"]();
    rec.domReady();
    return rec;
  };
  return t;
}
const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const optsOf = (src) => { const m = /^var __CDB_SYSTEM_INFO_OPTS=(\{[^\n]*\});\n/.exec(src); return m ? JSON.parse(m[1]) : null; };

console.log("\nA. Main module: off by default, unit, routing, .jsonc precedence, teardown");
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-sys-"));
  const t = load(dir);
  const p = t.open("https://claude.ai/epitaxy/local_x");
  await wait();
  ok(p.js.length === 0, "no config: nothing injected");
  ok(t.diags.includes("[system-info] installed (main); systemInfo=false unit=F"), "startup diagnostic through __cdbDiag");

  writeFileSync(join(dir, "claude-desktop-extra.json"), '{"systemInfo": true}\n');
  p.domReady();
  ok(p.js.length === 1 && JSON.stringify(optsOf(p.js[0])) === '{"enabled":true,"unit":"F"}', "systemInfo:true injects with unit F");

  writeFileSync(join(dir, "claude-desktop-extra.json"), '{"systemInfo": true, "systemInfoTempUnit": "C"}\n');
  t.sandbox.__cdbSystemInfoRefresh();
  ok(p.js.length === 2 && optsOf(p.js[1]).unit === "C", "systemInfoTempUnit:C forwards unit C on refresh");

  const other = t.open("https://example.com/");
  const threeP = t.open("app://localhost/epitaxy/local_y");
  const wizard = t.open("app://localhost/setup-desktop-3p");
  ok(other.js.length === 0 && threeP.js.length === 1 && wizard.js.length === 0, "1P and 3P pages only, not the 3P setup wizard");

  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), '// off here\n{"systemInfo": false,}\n');
  t.sandbox.__cdbSystemInfoRefresh();
  ok(p.js.length === 3 && optsOf(p.js[2]).enabled === false, "the .jsonc false wins; the refresh runs the teardown");
  t.sandbox.__cdbSystemInfoRefresh();
  ok(p.js.length === 3, "a page without the script gets no further teardown runs");
  ok(t.diags.includes("[system-info] refresh: systemInfo=false unit=C"), "refresh logs switch and unit");

  const off = await t.sandbox.__cdbSystemInfoSample("~");
  ok(off && off.ok === false, "sampler answers ok:false while the switch is off");

  const win = load(dir, { platform: "win32" });
  ok(typeof win.sandbox.__cdbSystemInfoSample === "undefined" && !win.appHandlers["web-contents-created"], "not on win32");
  rmSync(dir, { recursive: true, force: true });
}

console.log("\nB. Sampler on this machine");
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-sys-"));
  writeFileSync(join(dir, "claude-desktop-extra.json"), '{"systemInfo": true}\n');
  const t = load(dir);
  const s = await t.sandbox.__cdbSystemInfoSample("~/cdb-no-such-dir/x");
  ok(s && s.ok === true, "sample answers ok:true");
  ok(s.disk && !("path" in s.disk) && !("dir" in s.disk), "the answer names no directory");
  const dirOf = (f) => t.sandbox.__cdbSystemInfoDiskDir(f);
  ok((await dirOf("~/cdb-no-such-dir/x")) === os.homedir(), "a missing folder falls back to its nearest existing parent (home)");
  ok(s.cpu.perCore.length === os.cpus().length && s.cpu.threads === os.cpus().length, "one value per thread");
  ok(Number.isInteger(s.cpu.pct) && s.cpu.pct >= 0 && s.cpu.pct <= 100, "CPU % is an integer 0..100");
  ok(s.cpu.load.length === 3, "three load averages");
  ok(Math.abs(s.mem.used - (os.totalmem() - os.freemem())) < 64 * 1048576, "memory used = total - freemem");
  ok(s.mem.cache > 0 && s.mem.swapTotal >= s.mem.swapUsed, "cache and swap from /proc/meminfo");
  ok(s.disk.total > 0 && s.disk.used + s.disk.free <= s.disk.total && s.disk.pct >= 0 && s.disk.pct <= 100, "disk numbers are consistent");
  ok(s.cpu.tempC === null || (typeof s.cpu.tempC === "number" && s.cpu.tempC > 0 && s.cpu.tempC < 150), "temperature is null or plausible Celsius");

  const sub = join(dir, "real");
  mkdirSync(sub);
  ok((await dirOf(sub)) === sub, "an existing folder is used as given");
  ok((await dirOf("../etc")) === os.homedir(), "a relative path falls back to home");
  ok((await dirOf("/tmp\0/x")) === os.homedir(), "a NUL byte falls back to home");
  ok((await dirOf(42)) === os.homedir(), "a non-string falls back to home");
  ok((await dirOf("/" + "a/".repeat(200))) === os.homedir(), "a deep missing path stops after 64 levels and uses home");

  const pick = t.sandbox.__cdbSystemInfoParseTemp;
  ok(pick([
    { name: "nvme", label: "Composite", input: "/n" },
    { name: "thermal", label: "x86_pkg_temp", input: "/z" },
    { name: "coretemp", label: "Core 0", input: "/c0" },
    { name: "coretemp", label: "Package id 0", input: "/pkg" }
  ]) === "/pkg", "coretemp Package id 0 wins");
  ok(pick([{ name: "k10temp", label: "Tctl", input: "/k" }, { name: "thermal", label: "cpu-thermal", input: "/z" }]) === "/k", "k10temp Tctl before a thermal zone");
  ok(pick([{ name: "thermal", label: "acpitz", input: "/a" }, { name: "thermal", label: "x86_pkg_temp", input: "/z" }]) === "/z", "x86_pkg_temp zone as fallback");
  ok(pick([{ name: "nvme", label: "Composite", input: "/n" }]) === null, "no CPU sensor: null");

  // CPU times from /proc/stat: idle + iowait is idle, cores keyed by number.
  const parseStat = t.sandbox.__cdbSystemInfoParseStat;
  const busyOf = (x) => x.user + x.nice + x.sys + x.irq, pctOf = (a, b) => { const i = b.idle - a.idle, w = busyOf(b) - busyOf(a); return i + w > 0 ? Math.round(100 * w / (i + w)) : 0; };
  const s1 = parseStat("cpu  1 1 1 1 1 1 1 1\ncpu0 100 0 50 1000 0 5 5 0 0 0\ncpu1 100 0 50 1000 0 5 5 0 0 0\nintr 1\n");
  const s2 = parseStat("cpu  9 9 9 9 9 9 9 9\ncpu0 110 0 55 1100 0 5 5 0 0 0\ncpu1 100 0 50 1000 500 5 5 0 0 0\nintr 2\n");
  ok(s1.length === 2 && s1[0].n === 0 && s1[0].times.idle === 1000 && s1[0].times.irq === 10 && s1[0].times.sys === 50, "parseStat: skips the aggregate line, maps columns");
  ok(pctOf(s1[0].times, s2[0].times) === 13, "a busy core reads its real share");
  ok(pctOf(s1[1].times, s2[1].times) === 0, "idle flat while iowait grows reads 0%, not 100%");
  const g = parseStat("cpu0 1 0 1 1\ncpu2 2 0 2 2 4\ncpu10 3\n");
  ok(g.map((e) => e.n).join() === "0,2,10" && g[1].times.idle === 6 && g[2].times.idle === 0 && g[2].times.user === 3, "gaps keep their own numbers, short lines count missing columns as 0");
  ok(parseStat("cpu  1 2 3 4\nintr 5\n").length === 0 && parseStat("").length === 0 && parseStat(null).length === 0, "no cpuN lines: empty (caller falls back to os.cpus())");

  // A hung mount and a failing sensor, through a wrapped fs.
  const realFs = Module.createRequire(import.meta.url)("fs");
  let hungCalls = 0, sensorReads = 0;
  const fakeFs = Object.assign({}, realFs, { promises: Object.assign({}, realFs.promises, {
    statfs: (p) => { if (String(p).startsWith("/cdb-hung")) { hungCalls++; return new Promise(() => {}); } return realFs.promises.statfs(p); },
    readFile: (p, o) => { if (String(p).startsWith("/sys/")) { sensorReads++; return Promise.reject(new Error("EIO")); } return realFs.promises.readFile(p, o); }
  }) });
  const h = load(dir, { fs: fakeFs });
  const t0 = Date.now();
  const [h1, h2] = await Promise.all([h.sandbox.__cdbSystemInfoSample("/cdb-hung/x"), h.sandbox.__cdbSystemInfoSample("/cdb-hung/x")]);
  ok(h1.ok && h1.disk === null && h2.disk === null && Date.now() - t0 < 4500, "a hung mount answers disk:null within the 3 s limit, CPU and memory still there");
  ok(hungCalls === 1, "two polls of a hung folder share one probe");
  const h3 = await h.sandbox.__cdbSystemInfoSample("/cdb-hung/x");
  ok(h3.disk === null && hungCalls === 1, "after a timeout the folder is skipped: no new probe");
  ok(h.diags.filter((l) => l.indexOf("disk probe did not answer") >= 0).length === 1, "the timeout is logged once");
  await h.sandbox.__cdbSystemInfoSample("/cdb-hung/y");
  const capped = await h.sandbox.__cdbSystemInfoSample("~");
  ok(capped.disk === null && hungCalls === 2, "two stuck probes: no third probe starts, healthy folders show no disk");
  ok(h.diags.filter((l) => l.indexOf("two disk probes are still waiting") >= 0).length === 1, "the cap is logged once");
  const reads = sensorReads;
  await wait(350);
  await h.sandbox.__cdbSystemInfoSample("~");
  await wait(350);
  await h.sandbox.__cdbSystemInfoSample("~");
  ok(h.diags.filter((l) => l.indexOf("temperature sensor:") >= 0).length === 1, "a failing sensor is not rescanned on every poll");
  ok(reads === 0 || sensorReads > reads, "a failing sensor read is retried on the next poll, not cached as a path reset");
  rmSync(dir, { recursive: true, force: true });
}

console.log("\nC. Compiled patch on a bundle-head fixture");
try {
  accessSync(PATCH_BIN, constants.X_OK);
  const dir = mkdtempSync(join(tmpdir(), "cdb-sys-"));
  const fixture = join(dir, "index.js");
  writeFileSync(fixture, `"use strict";var upstream=1;`);
  const run = () => spawnSync(PATCH_BIN, [fixture], { encoding: "utf8" });
  ok(run().status === 0, "first run exits 0");
  const patched = readFileSync(fixture, "utf8");
  ok(patched.startsWith(`"use strict";`), "bundle still starts with the strict directive");
  ok(patched.split(MARKER).length - 1 === 1, "marker present once");
  ok(/data-cdb-system-info/.test(patched) && !/__CDB_SYSTEM_INFO_PAGE_SRC__/.test(patched), "page script embedded, no placeholder left");
  ok(spawnSync(process.execPath, ["--check", fixture]).status === 0, "patched bundle passes node --check");
  ok(run().status === 0 && readFileSync(fixture, "utf8") === patched, "second run is idempotent");
  writeFileSync(fixture, patched.replace("data-cdb-system-info", "data-cdb-stale-info"));
  ok(run().status !== 0, "a stale injection fails loud instead of reporting success");
  rmSync(dir, { recursive: true });
} catch {
  console.log("  SKIP patch binary not compiled: " + PATCH_BIN + " (cd patches && make)");
  skippedTools.push("patch-bin");
}

console.log("\nD. Headless Chromium DOM suite");
{
  const chromium = findChromium();
  if (!chromium) {
    console.log("  SKIP no chromium/chrome on this machine");
    skippedTools.push("chromium");
  } else {
    const pageJs = readFileSync(PAGE_PATH, "utf8");
    const dir = mkdtempSync(join(tmpdir(), "cdb-sys-dom-"));
    const htmlPath = join(dir, "rail.html");
    // Section markup after the v19.28495.1 rail (probed live 2026-12-17).
    const head = (title, summary) =>
      `<div class="_top_ceczh reveal-root relative flex min-w-0 items-center gap-xs min-h-6 px-sm"><div id="t-${title}" class="_title_ceczh flex min-w-0 flex-1 rounded">` +
      `<button type="button" aria-expanded="true" data-panel-open="" aria-controls="p-${title}" class="cds-reset group/clp flex w-full min-w-0 items-center gap-1 px-sm text-footnote-medium text-primary min-h-6 leading-4">` +
      `<span class="shrink-0">${title}</span><span data-cds="Icon" class="transition-transform duration-fast text-secondary reveal-on-hover" aria-hidden="true">&#xE0A1;</span>` +
      `<span class="ms-auto min-w-0 truncate ps-sm text-footnote font-normal text-secondary invisible _yieldsToGrip_ceczh" aria-hidden="true">${summary}</span>` +
      `<span aria-hidden="true" data-rail-grab="" class="absolute"></span></button></div>` +
      `<div role="button" data-rail-grip="" aria-describedby="DndDescribedBy-0" aria-label="Reorder ${title}" class="_grip_ceczh"></div></div>`;
    const SEC = "group/railcard flex shrink-0 flex-col py-md relative pb-sm";
    const html = `<!doctype html>
<html data-cdb-test-path="/epitaxy/local_abc">
<meta charset="utf-8">
<style>.invisible{visibility:hidden}.text-danger{color:rgb(225, 80, 78)}.flex{display:flex}.hidden{display:none}</style>
<body>
<div id="rail" data-session-rail-flat="">
  <div data-rail-card="environment" class="relative flex-col contents"><section data-cds="Collapsible" data-rail-section="" data-open="" class="${SEC}">${head("Environment", "briohr")}
    <div data-rail-panel=""><div class="flex flex-col pt-1 px-sm"><div class="relative flex w-full"><span class="rail-row-button"><button type="button" id="folder-btn"><span class="cds-btn-content"><span class="truncate">briohr</span><span class="shrink-0 text-secondary">&#xB7;</span><span class="flex"><span dir="ltr" aria-label="~/Documents"><span>~/</span><span>Documents</span></span></span></span></button></span></div></div></div>
  </section></div>
  <div data-rail-card="pullRequests" id="changes-card" class="relative flex-col"><section data-cds="Collapsible" data-rail-section="" data-open="" class="${SEC}">${head("Changes", "")}<div><nav aria-label="Repository and pull request controls"></nav></div></section></div>
  <div data-rail-card="flask" data-rail-slot-off="" class="relative flex-col contents"></div>
  <div data-rail-card="connectors" class="relative flex-col contents"><section data-cds="Collapsible" data-rail-section="" data-open="" class="${SEC}">${head("Connectors", "9 connected")}
    <div><div class="flex flex-col pt-1 px-sm"><button class="flex min-h-list-row w-full">Google Sheets</button><div><button class="flex min-h-list-row w-full min-w-0 items-center px-sm text-start text-secondary hover:text-primary rounded" id="up-more"><span class="min-w-0 truncate">Show more</span></button></div></div></div>
  </section></div>
</div>
<pre id="out"></pre>
<script>
var lines = [];
window.onerror = function (m, src, line) { lines.push("FAIL uncaught: " + m + " @" + line); document.getElementById("out").textContent = lines.join("\\n"); };
function ok(c, n) { lines.push((c ? "PASS " : "FAIL ") + n); }
try { localStorage.clear(); } catch (e) {}
var RAIL = document.getElementById("rail").innerHTML;
var GiB = 1073741824;
var per = [7, 6, 10, 9, 1, 4, 3, 1, 9, 1, 2, 0, 3, 6, 2, 2, 1, 2, 3, 3, 0, 0];
function sample() {
  return { ok: true,
    cpu: { pct: 3, perCore: per.slice(), load: [1.06, 1.65, 2.74], model: "Intel(R) Core(TM) Ultra 7 155H", threads: 22, tempC: 58 },
    mem: { total: 32506540032, used: 17057828864, available: 15448711168, cache: 8375186227, swapTotal: 101253854003, swapUsed: 9663676416 },
    disk: { path: "/home/u/Documents/briohr", total: 791521746944, used: 607049875456, free: 144189775872, pct: 81 } };
}
var S = sample(), calls = [];
window.cdbExtra = { systemInfoSample: function (f) { calls.push(f); return Promise.resolve(JSON.parse(JSON.stringify(S))); } };
var warns = [];
var origWarn = console.warn;
console.warn = function (m) { warns.push(String(m)); };
var PAGE = ${JSON.stringify(pageJs)};
function run(enabled, unit) { (0, eval)("var __CDB_SYSTEM_INFO_OPTS=" + JSON.stringify({ enabled: enabled, unit: unit || "F" }) + ";\\n" + PAGE); }
function q(s) { return document.querySelector(s); }
function wrapEl() { return document.querySelectorAll("[data-cdb-system-info]"); }
function leaves(n) { return n ? Array.prototype.filter.call(n.querySelectorAll("*"), function (e) { return !e.children.length && e.textContent.trim(); }).map(function (e) { return e.textContent.trim(); }).join(" ") : ""; }
function txt(kind) { return leaves(q('[data-cdb-system-metric="' + kind + '"]')); }
function detail(kind) { return leaves(q('[data-cdb-system-detail="' + kind + '"]')); }
function shown(n) { return !!n && n.style.display !== "none"; }
function later(fn) { setTimeout(fn, 300); }
function bump() { document.getElementById("rail").appendChild(document.createElement("i")); }

run(true);
later(function step1() {
  var w = wrapEl()[0];
  ok(wrapEl().length === 1, "D1: one System section inserted");
  ok(w && w.previousElementSibling && w.previousElementSibling.id === "changes-card", "D1: it follows the Changes card");
  ok(w && w.getAttribute("data-rail-card") === "cdb-system-info", "D1: the card carries data-rail-card (upstream separators)");
  var sec = w && w.querySelector("section");
  ok(sec && /group\\/railcard/.test(sec.className) && sec.hasAttribute("data-rail-section"), "D1: section classes copied from upstream");
  ok(w && w.querySelector("button[aria-expanded] > span.shrink-0").textContent === "System", "D1: title is System");
  ok(w && !w.querySelector("[data-rail-grip],[data-rail-grab],[id],[aria-controls],[aria-describedby]"), "D1: no grip, grab handle, ids or aria links copied");
  ok(calls[0] === "~/Documents/briohr", "D1: the sampler gets the Environment folder");

  ok(txt("cpu") === "CPU load 1.06 3%", "D2: CPU line");
  ok(txt("mem").indexOf("Memory 15.9 / 30.3 GiB 52%") === 0, "D2: Memory line");
  ok(txt("disk").indexOf("Disk 134 GiB free 81%") === 0, "D2: Disk line");
  ok(!shown(q('[data-cdb-system-detail="cpu"]')) && q("[data-cdb-system-more]").textContent === "Show more", "D2: detail closed, Show more");
  ok(q("[data-cdb-system-more]").className === q("#up-more").className, "D2: Show more copies upstream's button classes");

  q("[data-cdb-system-more]").click();
  later(step3);
});
function step3() {
  ok(q("[data-cdb-system-more]").textContent === "Show less", "D3: button reads Show less");
  ok(q("[data-cdb-system-cores]").childElementCount === 22, "D3: one bar per thread");
  ok(detail("cpu") === "22 threads \\u00b7 Intel Core Ultra 7 155H Load average 1.06 \\u00b7 1.65 \\u00b7 2.74 Temperature 136\\u00b0F", "D3: CPU detail with temperature in F");
  ok(detail("mem").indexOf("Available 14.4 GiB \\u00b7 Cache 7.8 GiB") === 0 && /Swap 9\\.0 \\/ 94\\.3 GiB \\u00b7 10%/.test(detail("mem")), "D3: memory detail and swap");
  ok(detail("disk") === "565 GiB used \\u00b7 737 GiB size", "D3: disk detail");

  run(true, "C");
  later(function () {
    ok(wrapEl().length === 1, "D3: a second run replaces, not duplicates, the section");
    ok(/Temperature 58\\u00b0C/.test(detail("cpu")), "D3: unit C shows Celsius");
    S.cpu.tempC = null;
    window.__cdbSystemInfo.tick();
    later(step4);
  });
}
function step4() {
  ok(!shown(q("[data-cdb-system-temp]")), "D4: no sensor hides the temperature line");
  S.cpu.tempC = 58;
  var btn = q("[data-cdb-system-info] button[aria-expanded]");
  btn.click();
  var sum = btn.querySelector("span.ms-auto");
  ok(btn.getAttribute("aria-expanded") === "false" && !shown(q("[data-cdb-system-panel]")), "D5: header click collapses the body");
  ok(sum.textContent === "CPU 3% \\u00b7 Mem 52% \\u00b7 Disk 81%" && !sum.classList.contains("invisible"), "D5: the collapsed header shows the summary");
  ok(/-rotate-90/.test(btn.querySelector('[data-cds="Icon"]').className), "D5: the chevron turns like upstream's");
  btn.click();
  ok(shown(q("[data-cdb-system-panel]")) && sum.classList.contains("invisible"), "D5: a second click opens it again");

  wrapEl()[0].remove();
  bump();
  later(function () {
    ok(wrapEl().length === 1 && wrapEl()[0].previousElementSibling.id === "changes-card", "D6: a removed section comes back in place");
    S.mem.used = Math.round(S.mem.total * 0.88);
    S.disk.pct = 97;
    window.__cdbSystemInfo.tick();
    later(step10);
  });
}
function step10() {
  var memFill = q('[data-cdb-system-metric="mem"] .text-secondary > div');
  var diskFill = q('[data-cdb-system-metric="disk"] .text-secondary > div');
  ok(memFill && memFill.style.color === "rgb(217, 146, 43)", "D10: 88% paints amber");
  ok(diskFill && diskFill.classList.contains("text-danger"), "D10: 97% uses the theme's danger colour");
  S.disk = null;
  window.__cdbSystemInfo.tick();
  later(step10b);
}
function step10b() {
  ok(txt("disk").indexOf("Disk \\u2014") === 0 && detail("disk") === "Disk did not answer in time", "D11: a disk that did not answer shows a dash");
  var n = calls.length;
  run(false);
  ok(wrapEl().length === 0 && !window.__cdbSystemInfo, "D7: enabled:false removes the section and the instance");
  bump();
  setTimeout(function () {
    ok(wrapEl().length === 0 && calls.length === n, "D7: nothing comes back and polling stopped");
    var changes = document.getElementById("changes-card");
    changes.remove();
    run(true);
    later(step8);
  }, 2300);
}
function step8() {
  var w = wrapEl()[0];
  ok(w && w.previousElementSibling && w.previousElementSibling.getAttribute("data-rail-card") === "environment", "D8: without Changes it follows Environment");
  ok(warns.some(function (x) { return x.indexOf("[cdb-system-info] anchor:changes") === 0; }), "D8: the missing Changes anchor is logged");
  document.documentElement.setAttribute("data-cdb-test-path", "/epitaxy/cloud_abc");
  bump();
  later(function () {
    ok(wrapEl().length === 0, "D9: not on a non-local session route");
    run(false);
    document.documentElement.setAttribute("data-cdb-test-path", "/epitaxy/local_abc");
    q('[data-rail-card="environment"]').remove();
    var before = warns.length;
    run(true);
    later(function () {
      ok(wrapEl().length === 0 && warns.length === before, "D8: no rail: nothing inserted, nothing logged");
      run(false);
      step12();
    });
  });
}
function step12() {
  var rail = document.getElementById("rail");
  rail.innerHTML = RAIL;
  document.getElementById("changes-card").className += " hidden";
  run(true);
  later(function () {
    var w = wrapEl()[0];
    ok(w && w.previousElementSibling.getAttribute("data-rail-card") === "environment", "D12: a hidden Changes card: the section follows Environment");
    ok(w && getComputedStyle(w).display !== "none", "D12: the section itself is not hidden");
    run(false);
    rail.innerHTML = RAIL.replace(">Environment<", ">Umgebung<").replace(">Changes<", ">\\u00c4nderungen<").replace(">Connectors<", ">Konnektoren<");
    run(true);
    later(step13);
  });
}
function step13() {
  var w = wrapEl()[0];
  ok(w && w.previousElementSibling.id === "changes-card", "D13: other UI languages: placed by the card ids");
  ok(w && w.querySelector("button[aria-expanded] > span.shrink-0").textContent === "System", "D13: header copied from the Connectors card");
  var hang = true, n = 0;
  window.cdbExtra.systemInfoSample = function (f) { n++; if (hang) { hang = false; return new Promise(function () {}); } return Promise.resolve(JSON.parse(JSON.stringify(S))); };
  run(true);
  setTimeout(function () {
    ok(n === 1, "D14: no new poll while one is waiting");
    setTimeout(function () {
      ok(n >= 2 && warns.some(function (x) { return x.indexOf("[cdb-system-info] stalled: a poll did not answer") === 0; }), "D14: a poll that never answers stops blocking after 8 s");
      run(false);
      step15();
    }, 6500);
  }, 4500);
}
function step15() {
  var rail = document.getElementById("rail");
  rail.innerHTML = RAIL;
  var n15 = 0;
  window.cdbExtra.systemInfoSample = function () { n15++; return Promise.resolve(JSON.parse(JSON.stringify(S))); };
  run(true);
  later(function () {
    ok(wrapEl().length === 1, "D15: section shown before the anchor goes away");
    q('[data-rail-card="environment"]').remove();
    document.getElementById("changes-card").remove();
    later(function () {
      ok(wrapEl().length === 0, "D15: the anchor unmounted but the rail kept: the section is removed");
      var n = n15;
      setTimeout(function () {
        ok(n15 === n, "D15: no sample call after the anchor went away (2.3 s)");
        rail.innerHTML = RAIL;
        later(function () {
          ok(wrapEl().length === 1, "D15: the section returns when the anchor is back");
          run(false);
          console.warn = origWarn;
          document.getElementById("out").textContent = lines.join("\\n");
        });
      }, 2300);
    });
  });
}
</script>
</body>
</html>`;
    writeFileSync(htmlPath, html, "utf8");
    const dom = dumpDom(chromium, htmlPath, ["--virtual-time-budget=45000"]);
    const probeLines = readProbe(dom, "out");
    if (!probeLines || !probeLines.length || (probeLines.length === 1 && probeLines[0] === "")) {
      ok(false, "Chromium DOM suite wrote results into #out");
    } else {
      for (const l of probeLines) ok(l.startsWith("PASS "), l.replace(/^(PASS|FAIL)\s+/, ""));
    }
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log("\nE. Extra settings wiring");
{
  const main = readFileSync(join(ROOT, "js/extra_settings_main.js"), "utf8");
  const bridge = readFileSync(join(ROOT, "js/extra_settings_bridge.js"), "utf8");
  const pageSrc = readFileSync(join(ROOT, "js/extra_settings_page.js"), "utf8");
  ok(/"cdb-system-info:read"[\s\S]*?"cdb-system-info:set"[\s\S]*?"cdb-system-info:unit-read"[\s\S]*?"cdb-system-info:unit-set"[\s\S]*?"cdb-system-info:sample"/.test(main), "all five handlers exist");
  ok(/__cdbSystemInfoRefresh\(\)/.test(main) && /__cdbSystemInfoSample\(/.test(main), "handlers refresh pages and call the sampler");
  ok(/ch\.indexOf\("cdb-system-info:"\) === 0/.test(main), "Linux-only stub for the channels");
  ok(/systemInfoRead[\s\S]*?systemInfoSet[\s\S]*?systemInfoUnitRead[\s\S]*?systemInfoUnitSet[\s\S]*?systemInfoSample/.test(bridge), "the bridge exposes all five methods");
  ok(/var FEATURE_GROUPS = [\s\S]*?title:\s*"Code"[\s\S]*?renderSidebarSessionsRow,\s*renderSystemInfoRow/.test(pageSrc), "row listed in the Code group after Sessions");
  ok(/Fahrenheit/.test(pageSrc) && /Celsius/.test(pageSrc), "the row offers Fahrenheit and Celsius");
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
if (skippedTools.length > 0) process.exit(SKIP_EXIT);
process.exit(0);
