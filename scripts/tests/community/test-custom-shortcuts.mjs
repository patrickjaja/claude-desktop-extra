#!/usr/bin/env node
/*
 * test-custom-shortcuts.mjs - end-to-end tests for Custom Shortcuts (issues
 * #350 and #352):
 *   1. patches/community/add_feature_custom_shortcuts (apply, idempotent, guard)
 *   2. patches/core/fix_quick_entry_cli_toggle (shortcut:<slug> socket + argv)
 *   3. js/custom_shortcuts_main.js (config, .jsonc locks, accelerator parser,
 *      QWERTZ/non-Latin/AltGr matching, recording lock, globalShortcut lifecycle,
 *      Wayland portal probe, sender guard)
 *   4. js/custom_shortcuts_page.js in headless Chromium (Read Aloud hydrated /
 *      deferred / streaming / playing, Voice Mode OR / qR / xR / /code guard,
 *      New Voice Chat /new + mistap settle, [data-keyboard-shortcut-input] sync)
 *      and the Custom Shortcuts page of js/extra_settings_page.js: a refusal
 *      message stays until the mouse press that leaves its field is over
 *
 * Usage: node scripts/tests/community/test-custom-shortcuts.mjs   (0=PASS, 1=FAIL, 3=SKIP)
 */
import {
  readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync,
  existsSync, chmodSync, accessSync, constants, symlinkSync
} from "node:fs";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import http from "node:http";
import net from "node:net";
import vm from "node:vm";
import { checkSettingsWriter } from "../lib/settings-writer.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const PATCH_CS = join(ROOT, "patches", "community", "add_feature_custom_shortcuts");
const PATCH_QE = join(ROOT, "patches", "core", "fix_quick_entry_cli_toggle");
const KDE_DBUS_JS = join(ROOT, "js", "kde_global_shortcuts_rebind.js");
const SENDER_GUARD_JS = join(ROOT, "js", "sender_guard.js");
const PAGE_JS_PATH = join(ROOT, "js", "custom_shortcuts_page.js");
const KIT_MAIN_JS = join(ROOT, "js", "chat_page_kit_main.js");
const SKIP_EXIT = 3;

const require2 = createRequire(import.meta.url);

let pass = 0;
let fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log("  PASS " + label + (extra ? "  -> " + extra : "")); return; }
  fail++;
  console.error("  FAIL " + label + (extra ? "  -> " + extra : ""));
}
function sameJson(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function section(title) { console.log("\n" + title); }

const cleanupDirs = [];
function tempDir(prefix) {
  const d = mkdtempSync(join(tmpdir(), prefix));
  cleanupDirs.push(d);
  return d;
}

function findChromium() {
  for (const c of ["chromium", "chromium-browser", "google-chrome-stable", "google-chrome"]) {
    try {
      const p = execFileSync("/bin/sh", ["-c", "command -v " + c], { encoding: "utf8" }).trim();
      if (p) return p;
    } catch {}
  }
  return null;
}

// --- 1. Patch binary apply + idempotency + syntax check --------------------
section("1. add_feature_custom_shortcuts patch binary");
for (const bin of [PATCH_CS, PATCH_QE]) {
  try { accessSync(bin, constants.X_OK); } catch {
    console.error("SKIP: compiled patch binary missing: " + bin);
    process.exit(SKIP_EXIT);
  }
}

// The parts of upstream's Quick write controller chunk (v20.3155.1: the init
// function is the expression assigned to the export) that sub-patch B reads.
// Never called here.
const CONTROLLER_CHUNK = `
function __qwChunk(n,t,ze,exports){class C{constructor(){this.config={enabled:!1,holdTalk:"off",holdCard:"off",holdDictate:"off"},this.hold={key:"talk",from:0,until:null,strayed:!1}}on(e,t){(this.listeners[e]??=[]).push(t)}
nativeEvent(e){if(e.kind==="tap"||e.kind==="second-tap")this.tapped(e.kind==="second-tap");else if(e.kind==="hold"&&e.key==="talk"){if(e.down===!0){if(this.platform.keyMayBeInjected?.())return;this.hold={key:e.key,from:Date.now(),until:null,strayed:!1}}else this.hold.until=Date.now(),this.emit("hold",{key:e.key==="talk"?"tell":e.key,down:e.down===!0})}else e.kind==="stray"?(this.hold.strayed=!0,this.y()):this.z()}
get isLatched(){return this.hold.latched===!0&&this.hold.until===null}tapped(e){this.hold={key:"dictate",from:Date.now(),until:null,strayed:!1,latched:!0},this.x()}unlatch(){this.isLatched&&(this.hold.until=Date.now(),this.emit("hold",{key:"dictate",down:!1}))}
async start(e,t){let n=this.hold;if(n.strayed)return"busy"}
toIdle(){this.state.kind==="requesting"&&clearTimeout(this.state.timeout),this.state={kind:"idle"},this.away=null,this.stopWatchingForeground(),this.disarm()}
close(){let e=this.state,t=this.hud.focused;return this.toIdle(),this.clearPendingEdit(),this.hud.hide(),e}
cancelQuietly(e){let t=this.close();"context"in t&&this.emit("outcome",{cancelReason:e})}}
exports.initSableOtterLinux=async function(){let e=t.Sjn(),o={apps:ot,toDip:e=>st(e,1)};if(!t.zcn())n.initSableOtter(new ze(e,o),(async()=>!0));else if(await t.pot()&&await e.sableOtterAvailable()){let{onWayland:t}=await Promise.resolve().then((()=>require("./index.chunk-x.js"))),r=new ze(...t(e,o));n.initSableOtter(r,(async()=>!0))}else t.ykn.info("[sableOtter] unsupported Wayland desktop; not starting")},exports.n=me;}
`;
// v19.56994.1: the same function declared, then exported.
const INIT_DECLARED = ["exports.initSableOtterLinux=async function(){", "},exports.n=me;}"], INIT_DECLARED_AS = ["async function ot2(){", "}exports.initSableOtterLinux=ot2,exports.n=me;}"];

// Upstream's Computer Use stop (v19.56994.1, names as shipped) that sub-patch C
// reads. mk() runs it on its own to see what the export does.
const CU_CHUNK = `
function __cuChunk(eS,R){var Jwi,yI=0;function eTi(){yI>0?yI--:nTi()}function tTi(){Jwi&&rTi(Jwi,"[cu-wayland] user stopped sharing")}function nTi(){Jwi&&rTi(Jwi,"[cu-esc] escape pressed")}function rTi(e,t){let n=eS.currentHolder,r=[];n&&(R.info(\`\${t}, stopping \${n}\`),e(n),r.push(n));for(let{sessionId:i}of eS.currentAppHolders)i===n||r.includes(i)||(R.info(\`\${t}, stopping \${i} (app-mode)\`),e(i),r.push(i));return r}function oTi(){}function sTi(e){Jwi=e,eS.on("cuLockChanged",oTi),oTi()}return{sTi,eTi,tTi}}
`;
const CU_EXPORT = "globalThis.__cdbCuStopAll=e=>Jwi?rTi(Jwi,e):[];";
const cuPatched = (text) => text.replace("function rTi(", () => CU_EXPORT + "function rTi(");

const csModDir = tempDir("cdb-cs-mod-");
const csModFile = join(csModDir, "bundle.cjs");
{
  const seed = '"use strict";\nconst __upstreamDemo = 1;\n' + CU_CHUNK + CONTROLLER_CHUNK;
  writeFileSync(csModFile, seed, "utf8");
  const r1 = spawnSync(PATCH_CS, [csModFile], { encoding: "utf8" });
  ok(r1.status === 0, "add_feature_custom_shortcuts applies cleanly to bundle");
  const out1 = readFileSync(csModFile, "utf8");
  ok(out1.includes("/*__CDB_CUSTOM_SHORTCUTS__*/") &&
     out1.includes('"cdb-shortcuts:pref-read"') &&
     out1.includes('globalThis.__cdbCustomShortcuts = Object.freeze('),
     "injected output contains required positive markers");
  ok(/3\/3/.test(r1.stdout) &&
     out1.endsWith(CONTROLLER_CHUNK.replace("initSableOtter(new ze(", "initSableOtter(globalThis.__cdbQuickWriteController=new ze(").replace("initSableOtter(r,", "initSableOtter(globalThis.__cdbQuickWriteController=r,")),
     "sub-patch B keeps a reference to the Quick write controller at both starts and changes nothing else in its chunk");
  ok(out1.includes(cuPatched(CU_CHUNK)) && out1.split("globalThis.__cdbCuStopAll=").length === 2,
     "sub-patch C adds the reference to upstream's Computer Use stop once and changes nothing else there");
  {
    const stopped = [], logs = [];
    const lock = { currentHolder: undefined, currentAppHolders: [], on() {} };
    const R = { debug: (l) => logs.push(l), info: (l) => logs.push(l) };
    const cu = vm.runInThisContext("(" + cuPatched(CU_CHUNK).trim() + ")")(lock, R);
    const all = globalThis.__cdbCuStopAll;
    lock.currentHolder = "code-1";
    const early = all("why");
    cu.sTi((id) => stopped.push(id));
    lock.currentHolder = undefined;
    const idle = all("why");
    ok(sameJson([early, idle, stopped, logs], [[], [], [], []]), "the export before the main window is up, and with no holder: stops nothing, logs nothing");
    lock.currentHolder = "code-1";
    lock.currentAppHolders = [{ sessionId: "code-1" }, { sessionId: "cowork-2" }, { sessionId: "cowork-2" }];
    const got = all("why");
    const byKey = stopped.splice(0);
    cu.eTi();
    ok(sameJson(got, ["code-1", "cowork-2"]) && sameJson(byKey, got) && sameJson(stopped, got),
       "the export stops the lock holder and each single-app holder once, the same sessions as upstream's Escape", JSON.stringify(got));
    delete globalThis.__cdbCuStopAll;
  }
  const nc = spawnSync(process.execPath, ["--check", csModFile], { encoding: "utf8" });
  ok(nc.status === 0, "patched bundle passes node --check");

  const r2 = spawnSync(PATCH_CS, [csModFile], { encoding: "utf8" });
  ok(r2.status === 0 && readFileSync(csModFile, "utf8") === out1,
     "second patch run is cleanly idempotent");

  const partial = join(csModDir, "partial.cjs");
  writeFileSync(partial, '"use strict";const m="/*__CDB_CUSTOM_SHORTCUTS__*/";', "utf8");
  const r3 = spawnSync(PATCH_CS, [partial], { encoding: "utf8" });
  ok(r3.status !== 0, "partial injection is rejected (exit " + r3.status + ")");
  for (const [what, from, to] of [
    ["the init call moved", "(async()=>!0)", "(async()=>!1)"],
    ["upstream's own Wayland route is gone", "onWayland:", "onWay:"],
    ["a double tap that keeps the hold differently", "strayed:!1,latched:!0", "strayed:!1,kept:!0"],
    ["a renamed key event", 'e.kind==="stray"', 'e.kind==="other"'],
    ["another cancelQuietly", "cancelQuietly(e){let t=this.close();", "cancelQuietly(e){let t=this.deliver();"],
    ["close() keeps the card", "this.hud.hide(),e}", "e}"],
    ["a stray hold starts anyway", 'if(n.strayed)return"busy"', ""],
    ["a hold without a start time", "from:Date.now()", "at:Date.now()"],
    ["a renamed state", "this.away=null", "this.gone=null"],
    ["another hold event", '?"tell":', '?"talk":'],
    ["listeners kept elsewhere", "this.listeners[e]", "this.heard[e]"],
    ["renamed hold keys", 'holdCard:"off"', 'holdType:"off"'],
    ["Computer Use: Escape falls through elsewhere", "yI--:nTi()}", "yI--:tTi()}"],
    ["Computer Use: the Escape stop moved", "[cu-esc] escape pressed", "[cu-esc] escape"],
    ["Computer Use: the stop checks another callback", "nTi(){Jwi&&", "nTi(){eS&&"],
    ["Computer Use: single-app holders are no longer stopped", "eS.currentAppHolders", "eS.others"],
    ["Computer Use: the stop callback is set elsewhere", "{Jwi=e,eS.on(", "{Jwi=e;eS.on("],
    ["Computer Use: an export of ours in another place", "function eTi(", "globalThis.__cdbCuStopAll=0;function eTi("],
    ["the module is not there but a marker is", "function __qwChunk", "/*__CDB_CUSTOM_SHORTCUTS__*/function __qwChunk"],
    ["the starts are in a function inside the export", "o={apps:ot,toDip:e=>st(e,1)}", "o={apps:ot,toDip:function(e){return st(e,1)}}"],
    ["the starts are in a function that is not the export", "exports.initSableOtterLinux=async function(){", "exports.initSableOtterLinux=ot;async function ot9(){"],
    ["the function goes on after upstream's Wayland branch", 'not starting")},exports.n=me;', 'not starting");t.x()},exports.n=me;']
  ]) {
    const text = seed.replace(from, () => to);
    writeFileSync(partial, text, "utf8");
    const r = spawnSync(PATCH_CS, [partial], { encoding: "utf8" });
    ok(text !== seed && r.status === 1 && /\[FAIL\]/.test(r.stdout + r.stderr) && readFileSync(partial, "utf8") === text,
       "refused, file untouched: " + what);
  }
}

// --- 1b. the init function declared, then exported (v19.56994.1) ----------
section("1b. sub-patch B on the declared init function");
{
  const dir = tempDir("cdb-cs-decl-"), file = join(dir, "bundle.cjs");
  const chunk = CONTROLLER_CHUNK.replace(INIT_DECLARED[0], INIT_DECLARED_AS[0]).replace(INIT_DECLARED[1], INIT_DECLARED_AS[1]);
  ok(chunk !== CONTROLLER_CHUNK && chunk.includes(INIT_DECLARED_AS[1]), "fixture: the declared shape");
  writeFileSync(file, '"use strict";\n' + CU_CHUNK + chunk, "utf8");
  const r = spawnSync(PATCH_CS, [file], { encoding: "utf8" });
  ok(r.status === 0 && readFileSync(file, "utf8").split("globalThis.__cdbQuickWriteController=").length === 3, "the declared shape is kept at both starts too", r.stdout + r.stderr);
  const bad = '"use strict";\n' + CU_CHUNK + chunk.replace("}exports.initSableOtterLinux=ot2,", "}function zz(){}exports.initSableOtterLinux=ot2,");
  writeFileSync(file, bad, "utf8");
  const r2 = spawnSync(PATCH_CS, [file], { encoding: "utf8" });
  ok(r2.status === 1 && readFileSync(file, "utf8") === bad, "refused, file untouched: a declared function that is not the one exported");
}

// --- 2. fix_quick_entry_cli_toggle shortcut:<slug> socket & argv -----------
section("2. fix_quick_entry_cli_toggle shortcut socket & second-instance");
{
  const qeDir = tempDir("cdb-cs-qe-");
  const qeFile = join(qeDir, "qe.js");
  const body = "V&&!V.isDestroyed()&&V.isFullScreen()?(V.focus(),UEa(V)):m8o()";
  const second = 'app.on("second-instance",((e,t,n)=>{go(t)}));';
  writeFileSync(qeFile, `$Ro(g7.QUICK_ENTRY,(()=>{${body}}),xyi);${second}`, "utf8");
  const r1 = spawnSync(PATCH_QE, [qeFile], { encoding: "utf8" });
  ok(r1.status === 0, "fix_quick_entry_cli_toggle applies cleanly");
  const out = readFileSync(qeFile, "utf8");
  ok(spawnSync(process.execPath, ["--check", qeFile], { encoding: "utf8" }).status === 0,
     "patched QE fixture passes node --check");
  const r2 = spawnSync(PATCH_QE, [qeFile], { encoding: "utf8" });
  ok(r2.status === 0 && readFileSync(qeFile, "utf8") === out,
     "QE patch second run is idempotent");

  let secondInstanceCb = null;
  let serverConnectionCb = null;
  let serverOpts = null;
  const sockListeners = [];
  const triggerCalls = [];
  const fakeNet = {
    createServer: (opts, cb) => {
      if (typeof opts === "function") {
        cb = opts;
        opts = {};
      }
      serverOpts = opts;
      serverConnectionCb = cb;
      return {
        on: () => {},
        listen: (_p, fn) => { if (fn) fn(); },
        unref: () => {}
      };
    }
  };
  const fakeFs = {
    unlinkSync: () => {},
    chmodSync: () => {}
  };
  const ctx = vm.createContext({
    globalThis: undefined,
    process: { argv: [], env: { XDG_RUNTIME_DIR: qeDir }, platform: "linux", getuid: () => 1000 },
    Buffer,
    Promise,
    setTimeout: (fn) => { sockListeners.push(fn); return sockListeners.length; },
    clearTimeout: () => {},
    require: (m) => (m === "net" ? fakeNet : m === "fs" ? fakeFs : {}),
    console,
    V: null, UEa() {}, m8o() {}, xyi() {},
    app: { on: (ev, cb) => { if (ev === "second-instance") secondInstanceCb = cb; } },
    go() {},
    g7: { QUICK_ENTRY: "QE" },
    $Ro: () => {},
    __cdbCustomShortcuts: {
      trigger: (slug, src) => {
        triggerCalls.push([slug, src]);
        return Promise.resolve({ ok: true, action: slug, source: src });
      }
    }
  });
  ctx.globalThis = ctx;
  vm.runInContext(out, ctx);
  for (const fn of sockListeners) { try { fn(); } catch {} }

  ok(typeof serverConnectionCb === "function" && typeof secondInstanceCb === "function",
     "captured unix socket server and second-instance callback");
  ok(Boolean(serverOpts && serverOpts.allowHalfOpen === true),
     "QE unix socket server enables allowHalfOpen for async shortcut:* replies");

  if (serverConnectionCb) {
    let reply = "";
    const connHandlers = {};
    const fakeConn = {
      setEncoding: () => {},
      on: (ev, fn) => { connHandlers[ev] = fn; },
      end: (chunk) => { if (chunk) reply += String(chunk); },
      destroy: () => {}
    };
    serverConnectionCb(fakeConn);
    connHandlers.data(Buffer.from("shortcut:read-aloud\n", "utf8"));
    await new Promise((r) => setTimeout(r, 20));
    ok(reply.includes('"ok":true') &&
       triggerCalls.some((c) => c[0] === "read-aloud" && c[1] === "socket"),
       "socket command shortcut:read-aloud dispatches to __cdbCustomShortcuts.trigger and writes JSON reply");
  }

  if (secondInstanceCb) {
    secondInstanceCb({}, ["claude-desktop", "--trigger-shortcut=new-voice-chat"], "/tmp");
    secondInstanceCb({}, ["claude-desktop", "--trigger-shortcut", "voice-mode"], "/tmp");
    await new Promise((r) => setTimeout(r, 20));
    ok(triggerCalls.some((c) => c[0] === "new-voice-chat" && c[1] === "second-instance") &&
       triggerCalls.some((c) => c[0] === "voice-mode" && c[1] === "second-instance"),
       "second-instance handles both --trigger-shortcut=slug and --trigger-shortcut slug");
  }

  // Real node:net Unix socket half-close roundtrip: client writes command and
  // immediately closes write side (SHUT_WR / client.end()) while trigger()
  // resolves asynchronously 25ms later.
  {
    const realSockDir = tempDir("cdb-cs-realsock-");
    const realServers = [];
    const listeningPromises = [];
    const realNetWrapper = {
      createServer: (...args) => {
        const srv = net.createServer(...args);
        realServers.push(srv);
        const origListen = srv.listen.bind(srv);
        srv.listen = (...largs) => {
          listeningPromises.push(new Promise((res) => srv.once("listening", res)));
          return origListen(...largs);
        };
        return srv;
      }
    };
    const realCtx = vm.createContext({
      globalThis: undefined,
      process: { argv: [], env: { XDG_RUNTIME_DIR: realSockDir }, platform: "linux", getuid: () => process.getuid() },
      Buffer,
      Promise,
      setTimeout,
      clearTimeout,
      require: (m) => (m === "net" ? realNetWrapper : require2(m)),
      console,
      V: null, UEa() {}, m8o() {}, xyi() {},
      app: { on: () => {} },
      go() {},
      g7: { QUICK_ENTRY: "QE" },
      $Ro: () => {},
      __cdbCustomShortcuts: {
        trigger: (slug, src) =>
          new Promise((resolve) => setTimeout(() => resolve({ ok: true, action: slug, source: src }), 25))
      }
    });
    realCtx.globalThis = realCtx;
    vm.runInContext(out, realCtx);
    await Promise.all(listeningPromises);
    const sockPath = join(realSockDir, "claude-desktop-qe.sock");
    let sockReply = "";
    try {
      sockReply = await new Promise((resolve, reject) => {
        const chunks = [];
        const timer = setTimeout(() => reject(new Error("real socket half-close timeout")), 3000);
        const client = net.createConnection(sockPath, () => {
          client.end("shortcut:read-aloud\n");
        });
        client.on("data", (d) => chunks.push(String(d)));
        client.on("end", () => {
          clearTimeout(timer);
          resolve(chunks.join(""));
        });
        client.on("error", (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });
    } finally {
      for (const s of realServers) {
        try { await new Promise((r) => s.close(r)); } catch {}
      }
    }
    ok(sockReply.trim() === '{"ok":true,"action":"read-aloud","source":"socket"}',
       "real Unix socket receives async JSON reply after client half-close (allowHalfOpen)",
       sockReply.trim());
  }
}

// --- 3. main-process module sandbox tests ---------------------------------
section("3. custom_shortcuts_main.js runtime, persistence, layouts, portals & security");

function loadMainHarness(opts = {}) {
  const base = tempDir("cdb-cs-run-");
  const userData = join(base, "Claude");
  const binDir = join(base, "bin");
  mkdirSync(userData, { recursive: true });
  mkdirSync(binDir, { recursive: true });

  const busctlPath = join(binDir, "busctl");
  if (opts.portalVersion && opts.portalVersion > 0) {
    writeFileSync(busctlPath, `#!/bin/sh\necho "u ${opts.portalVersion}"\n`, "utf8");
  } else {
    writeFileSync(busctlPath, "#!/bin/sh\nexit 1\n", "utf8");
  }
  chmodSync(busctlPath, 0o755);

  // Emit sender guard + custom shortcuts into one bundle file so IPC auth runs end-to-end.
  const bundlePath = join(base, "main.cjs");
  writeFileSync(bundlePath, '"use strict";\n' + readFileSync(SENDER_GUARD_JS, "utf8") + "\n" +
    (opts.kit ? readFileSync(KIT_MAIN_JS, "utf8") + "\n" : "") + CU_CHUNK + CONTROLLER_CHUNK, "utf8");
  execFileSync(PATCH_CS, [bundlePath], { stdio: "ignore" });

  if (opts.seedJson) writeFileSync(join(userData, "claude-desktop-extra.json"), JSON.stringify(opts.seedJson, null, 2));
  if (opts.upstreamJson) writeFileSync(join(userData, "claude_desktop_config.json"), JSON.stringify(opts.upstreamJson));
  if (opts.seedJsonc) writeFileSync(join(userData, "claude-desktop-extra.jsonc"), opts.seedJsonc);

  const ipcHandlers = {};
  const appListeners = {};
  const registeredGlobals = new Map();
  const unregisterLog = [];
  const electronCalls = [];
  const execJsCalls = [];
  const frameCalls = []; // what the shared chat helper sends, through the frame
  const navCalls = [];
  let winFocusCalls = 0;

  const wcHandlers = {};
  const fakeWc = {
    id: 101,
    isDestroyed: () => false,
    getURL: () => opts.pageUrl || "https://claude.ai/chat/123",
    on: (ev, fn) => {
      if (!wcHandlers[ev]) wcHandlers[ev] = [];
      wcHandlers[ev].push(fn);
    },
    mainFrame: {
      url: opts.pageUrl || "https://claude.ai/chat/123",
      executeJavaScript: (code) => { frameCalls.push(code); return Promise.resolve("started"); }
    },
    executeJavaScript: (code) => {
      execJsCalls.push(code);
      if (opts.answer) return Promise.resolve(opts.answer(code));
      if (code.includes("window.__cdbCustomShortcuts")) {
        return Promise.resolve({ ok: true, action: "mocked" });
      }
      return Promise.resolve("custom-shortcuts: installed");
    },
    focus: () => {}
  };
  const fakeWin = {
    isDestroyed: () => false,
    isFocused: () => true,
    isMinimized: () => false,
    isVisible: () => true,
    restore: () => {},
    show: () => {},
    focus: () => { winFocusCalls++; }
  };

  const fakeElectron = {
    app: {
      getPath: (k) => (k === "userData" ? userData : base),
      on: (ev, fn) => {
        if (!appListeners[ev]) appListeners[ev] = [];
        appListeners[ev].push(fn);
      },
      whenReady: () => Promise.resolve(),
      ...(opts.app || {})
    },
    ipcMain: {
      handle: (ch, fn) => { ipcHandlers[ch] = fn; },
      removeHandler: (ch) => { delete ipcHandlers[ch]; }
    },
    BrowserWindow: {
      fromWebContents: () => fakeWin
    },
    webContents: {
      getAllWebContents: () => [fakeWc]
    },
    globalShortcut: {
      isRegistered: (acc) => registeredGlobals.has(acc),
      register: (acc, cb) => {
        electronCalls.push("register " + acc);
        if (opts.failGlobalRegister) return false;
        registeredGlobals.set(acc, cb);
        return true;
      },
      unregister: (acc) => {
        unregisterLog.push(acc);
        registeredGlobals.delete(acc);
      }
    }
  };

  // Preserve custom env during test
  const prevEnv = {
    XDG_SESSION_TYPE: process.env.XDG_SESSION_TYPE,
    WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY,
    DISPLAY: process.env.DISPLAY,
    XDG_CURRENT_DESKTOP: process.env.XDG_CURRENT_DESKTOP,
    PATH: process.env.PATH,
    CLAUDE_USE_XWAYLAND: process.env.CLAUDE_USE_XWAYLAND
  };
  process.env.XDG_SESSION_TYPE = opts.sessionType ?? "x11";
  process.env.WAYLAND_DISPLAY = opts.waylandDisplay ?? "";
  process.env.DISPLAY = opts.display ?? ":0";
  process.env.XDG_CURRENT_DESKTOP = opts.desktop ?? "XFCE";
  process.env.CLAUDE_USE_XWAYLAND = opts.useXwayland ?? "";
  process.env.PATH = binDir + ":" + (prevEnv.PATH || "");

  delete globalThis.__cdbCustomShortcutsMain;
  delete globalThis.__cdbCustomShortcuts;
  delete globalThis.__cdbSenderGuard;
  delete globalThis.__cdbPageFeature;
  delete globalThis.__cdbPageFeatureQ;
  globalThis.__cdbToolPath = { which: (name) => (name === "busctl" ? busctlPath : null) };
  globalThis.__cdbNavigation = {
    getDispatcher: () => ({ dispatchNavigate: (p) => navCalls.push(p) })
  };

  const Module = require2("module");
  const origLoad = Module._load;
  Module._load = function (req, ...rest) {
    if (req === "electron") return fakeElectron;
    return origLoad.call(this, req, ...rest);
  };
  try {
    delete require2.cache[bundlePath];
    require2(bundlePath);
  } finally {
    Module._load = origLoad;
  }

  // Trigger web-contents-created + dom-ready and flush async whenReady/portal probe.
  for (const fn of appListeners["web-contents-created"] || []) fn({}, fakeWc);
  const openPage = () => { for (const fn of wcHandlers["dom-ready"] || []) fn(); };
  if (!opts.noPage) openPage();

  async function flush() {
    // The portal probe runs a child process: wait for its answer, not for a fixed time.
    const probed = () => globalThis.__cdbCustomShortcuts._statePayload().session.portalProbed;
    for (let i = 0; i < 100 && !probed(); i++) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 60));
  }

  function restoreEnv() {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    delete globalThis.__cdbToolPath;
    delete globalThis.__cdbNavigation;
    delete globalThis.__cdbCustomShortcutsMain;
    delete globalThis.__cdbCustomShortcuts;
    delete globalThis.__cdbSenderGuard;
    delete globalThis.__cdbPageFeature;
    delete globalThis.__cdbPageFeatureQ;
  }

  const trustedEv = (url = "https://claude.ai/chat/123") => ({
    sender: {
      isDestroyed: () => false,
      getURL: () => url,
      mainFrame: { url }
    },
    senderFrame: { url }
  });
  const untrustedEv = (url = "https://evil.example/") => ({
    sender: {
      isDestroyed: () => false,
      getURL: () => url,
      mainFrame: { url }
    },
    senderFrame: { url }
  });

  function fireBeforeInput(input) {
    let prevented = false;
    const ev = { preventDefault: () => { prevented = true; } };
    for (const fn of wcHandlers["before-input-event"] || []) fn(ev, input);
    return prevented;
  }

  return {
    userData,
    ipcHandlers,
    registeredGlobals,
    unregisterLog,
    electronCalls,
    openPage,
    emitApp: (ev) => (appListeners[ev] || []).forEach((fn) => fn()),
    execJsCalls,
    frameCalls,
    navCalls,
    winFocusCalls: () => winFocusCalls,
    trustedEv,
    untrustedEv,
    fireBeforeInput,
    flush,
    restoreEnv,
    api: globalThis.__cdbCustomShortcuts
  };
}

{
  // Seed unrelated string values containing ",}" / ",]" to verify stripComments never corrupts them.
  const seedPayload = { unrelated: "keep me ,} and ,] intact", customModels: { note: "a ,} b" } };
  const h = loadMainHarness({ sessionType: "x11", desktop: "XFCE", seedJson: seedPayload });
  await h.flush();

  const st0 = h.ipcHandlers["cdb-shortcuts:pref-read"](h.trustedEv());
  ok(st0.ok === true && st0.enabled === false && st0.enabledLocked === false &&
     st0.lockedByJsonc === false && st0.actions.length === 10 &&
     st0.actions.some((a) => a.id === "sendNow" && a.slug === "send-now") &&
     st0.actions.every((a) => a.accelerator === "" && a.scope === (a.id === "cancelQuickWrite" || a.id === "stopComputerUse" ? "global" : "app")) &&
     st0.session.sessionType === "x11",
     "default state is off, 10 unbound actions (Cancel Quick write and Stop Computer Use Global, the rest In-app), X11 detected");

  ok(h.execJsCalls.length === 0,
     "opt-in gating: dom-ready does NOT inject page script while customShortcuts is disabled");
  const offTrig = await h.api.trigger("voiceMode", "socket");
  ok(!offTrig.ok && /disabled/i.test(offTrig.error || ""),
     "opt-in gating: trigger refuses cleanly while disabled");

  const denied = h.ipcHandlers["cdb-shortcuts:pref-read"](h.untrustedEv());
  ok(denied.ok === false && /untrusted/i.test(denied.error),
     "sender guard blocks untrusted origin IPC calls");

  const protoBind = h.ipcHandlers["cdb-shortcuts:bind"](h.trustedEv(), "toString", "Ctrl+Shift+Z");
  const protoScope = h.ipcHandlers["cdb-shortcuts:scope"](h.trustedEv(), "constructor", "global");
  const protoTrig = await h.api.trigger("toString", "socket");
  ok(!protoBind.ok && !protoScope.ok && !protoTrig.ok,
     "prototype keys (toString, constructor) are rejected on bind, scope, and trigger");

  const badRes = h.ipcHandlers["cdb-shortcuts:bind"](h.trustedEv(), "voiceMode", "Ctrl+C");
  const badAltGr = h.ipcHandlers["cdb-shortcuts:bind"](h.trustedEv(), "voiceMode", "AltGr+V");
  const badBare = h.ipcHandlers["cdb-shortcuts:bind"](h.trustedEv(), "voiceMode", "V");
  const badShift = h.ipcHandlers["cdb-shortcuts:bind"](h.trustedEv(), "voiceMode", "Shift+V");
  ok(!badRes.ok && !badAltGr.ok && !badBare.ok && !badShift.ok,
     "rejects reserved (Ctrl+C), AltGr, unmodified, and Shift-only shortcuts");

  const bound = h.ipcHandlers["cdb-shortcuts:bind"](h.trustedEv(), "voiceMode", "commandorcontrol+shift+v");
  ok(bound.ok && bound.enabled === true &&
     bound.actions[0].accelerator === "Ctrl+Shift+V",
     "bind normalizes commandorcontrol+shift+v -> Ctrl+Shift+V and enables shortcuts on first bind");
  ok(h.execJsCalls.length >= 1,
     "enabling shortcuts via bind injects page helper into already-open webContents");

  const dup = h.ipcHandlers["cdb-shortcuts:bind"](h.trustedEv(), "readAloud", "Ctrl+Shift+V");
  ok(!dup.ok && /already assigned/i.test(dup.error),
     "duplicate chord across two actions is rejected");

  const diskCfg = JSON.parse(readFileSync(join(h.userData, "claude-desktop-extra.json"), "utf8"));
  ok(diskCfg.customShortcuts && diskCfg.customShortcuts.enabled === true &&
     diskCfg.customShortcuts.bindings.voiceMode.accelerator === "Ctrl+Shift+V" &&
     diskCfg.unrelated === seedPayload.unrelated &&
     diskCfg.customModels.note === seedPayload.customModels.note &&
     !existsSync(join(h.userData, "claude-desktop-extra.json.cdb-bak")),
     "persist keeps unrelated ',}'/',]' JSON string values intact with no spurious .cdb-bak");

  // Scope Global -> registers Electron globalShortcut; recording pauses it; disabling unregisters.
  h.ipcHandlers["cdb-shortcuts:scope"](h.trustedEv(), "voiceMode", "global");
  ok(h.registeredGlobals.has("Control+Shift+V"),
     "Global scope registers Control+Shift+V via Electron globalShortcut");
  h.ipcHandlers["cdb-shortcuts:recording"](h.trustedEv(), true);
  ok(!h.registeredGlobals.has("Control+Shift+V"),
     "recording(true) temporarily pauses active global shortcuts");
  h.ipcHandlers["cdb-shortcuts:recording"](h.trustedEv(), false);
  ok(h.registeredGlobals.has("Control+Shift+V"),
     "recording(false) re-arms active global shortcuts");
  h.ipcHandlers["cdb-shortcuts:pref-set"](h.trustedEv(), false);
  ok(!h.registeredGlobals.has("Control+Shift+V") && h.unregisterLog.includes("Control+Shift+V"),
     "disabling master switch unregisters owned global shortcuts");
  h.ipcHandlers["cdb-shortcuts:pref-set"](h.trustedEv(), true);
  ok(h.registeredGlobals.has("Control+Shift+V"),
     "re-enabling restores global shortcut registration");

  // Layout-aware before-input-event matching + cross-layout punctuation/Numpad safety + recording suppression
  h.ipcHandlers["cdb-shortcuts:bind"](h.trustedEv(), "readAloud", "Ctrl+Alt+Z");
  h.ipcHandlers["cdb-shortcuts:bind"](h.trustedEv(), "newVoiceChat", "Ctrl+Shift+1");
  const execBefore = h.execJsCalls.length;
  const hitV = h.fireBeforeInput({ type: "keyDown", control: true, shift: true, key: "v", code: "KeyV" });
  // QWERTZ 'de': physical KeyY produces 'z'!
  const hitZde = h.fireBeforeInput({ type: "keyDown", control: true, alt: true, key: "z", code: "KeyY" });
  const missYde = h.fireBeforeInput({ type: "keyDown", control: true, alt: true, key: "y", code: "KeyZ" });
  const hitShiftDigit = h.fireBeforeInput({ type: "keyDown", control: true, shift: true, key: "!", code: "Digit1" });
  const missNumpadDigit = h.fireBeforeInput({ type: "keyDown", control: true, shift: true, key: "1", code: "Numpad1" });
  const missRepeat = h.fireBeforeInput({ type: "keyDown", control: true, shift: true, key: "v", code: "KeyV", isAutoRepeat: true });
  const missAltGr = h.fireBeforeInput({ type: "keyDown", control: true, alt: true, key: "AltGraph", modifiers: ["altgr"] });
  // QWERTZ '-' sits on physical Slash key: must NOT match a Ctrl+Alt+/ binding!
  const parsedSlash = h.api._parseAccelerator("Ctrl+Alt+/");
  const missQwertzDashAsSlash = h.api._matchesInput(parsedSlash, { type: "keyDown", control: true, alt: true, key: "-", code: "Slash" });
  const hitShiftedMinus = h.api._matchesInput(h.api._parseAccelerator("Ctrl+Shift+-"), { type: "keyDown", control: true, shift: true, key: "_", code: "Minus" });
  ok(hitV && hitZde && !missYde && hitShiftDigit && !missNumpadDigit &&
     !missRepeat && !missAltGr && !missQwertzDashAsSlash && hitShiftedMinus,
     "before-input-event matches US/QWERTZ/shifted-digit, ignores repeat/AltGr/Numpad1 and avoids cross-layout punctuation collisions");

  // Non-Latin XKB fallback (e.g. Russian keyboard active on Ctrl+Shift+V -> key='в', code='KeyV')
  const hitCyrillic = h.fireBeforeInput({ type: "keyDown", control: true, shift: true, key: "в", code: "KeyV" });
  ok(hitCyrillic, "non-Latin active XKB group falls back to physical Key* code");

  // Recording lock suppresses firing
  h.ipcHandlers["cdb-shortcuts:recording"](h.trustedEv(), true);
  const blockedWhileRec = h.fireBeforeInput({ type: "keyDown", control: true, shift: true, key: "v", code: "KeyV" });
  h.ipcHandlers["cdb-shortcuts:recording"](h.trustedEv(), false);
  const resumedAfterRec = h.fireBeforeInput({ type: "keyDown", control: true, shift: true, key: "v", code: "KeyV" });
  ok(!blockedWhileRec && resumedAfterRec, "recording(true) suppresses shortcut trigger; recording(false) resumes");

  // Triggering newVoiceChat from /chat/123 calls __cdbNavigation.dispatchNavigate("/new") + focuses window from socket
  await h.api.trigger("newVoiceChat", "socket");
  ok(h.navCalls.includes("/new") && h.winFocusCalls() >= 1 && h.execJsCalls.length > execBefore,
     "newVoiceChat dispatches /new navigation and focuses window when triggered externally");

  // Bind sendNow to Alt+Enter (normalized -> Alt+Return), match Enter & NumpadEnter, and verify socket trigger does not steal window focus
  const bindSendNow = h.ipcHandlers["cdb-shortcuts:bind"](h.trustedEv(), "sendNow", "alt+enter");
  const sendNowRow = bindSendNow.actions && bindSendNow.actions.find((a) => a.id === "sendNow");
  const hitSendEnter = h.fireBeforeInput({ type: "keyDown", alt: true, key: "Enter", code: "Enter" });
  const hitSendNumpad = h.fireBeforeInput({ type: "keyDown", alt: true, key: "Enter", code: "NumpadEnter" });
  const focusBeforeSend = h.winFocusCalls();
  const execBeforeSend = h.execJsCalls.length;
  const sockSend = await h.api.trigger("send-now", "socket");
  ok(bindSendNow.ok && sendNowRow && sendNowRow.accelerator === "Alt+Return" &&
     hitSendEnter && hitSendNumpad &&
     sockSend.ok && h.execJsCalls.length > execBeforeSend &&
     h.execJsCalls[h.execJsCalls.length - 1].includes('"sendNow"') &&
     h.winFocusCalls() === focusBeforeSend,
     "sendNow binds Alt+Enter -> Alt+Return, matches Enter/NumpadEnter, and triggers via send-now slug without stealing focus");

  // Reset prunes customShortcuts cleanly when off
  h.ipcHandlers["cdb-shortcuts:reset"](h.trustedEv());
  h.ipcHandlers["cdb-shortcuts:pref-set"](h.trustedEv(), false);
  const cleanDisk = JSON.parse(readFileSync(join(h.userData, "claude-desktop-extra.json"), "utf8"));
  ok(!("customShortcuts" in cleanDisk), "reset + off prunes default customShortcuts key cleanly from json");
  h.restoreEnv();
}

// .jsonc per-binding vs switch lock + Wayland wlroots no-portal session test + .jsonc conflict precedence
{
  const hw = loadMainHarness({
    sessionType: "wayland",
    waylandDisplay: "wayland-1",
    desktop: "sway",
    portalVersion: 0,
    seedJson: { customShortcuts: { bindings: { newVoiceChat: { accelerator: "Ctrl+Shift+V", scope: "app" } } } },
    seedJsonc: '{\n  // lock shorthand binding; .jsonc wins duplicate Ctrl+Shift+V over .json newVoiceChat\n  "customShortcuts": { "bindings": { "voiceMode": "Ctrl+Shift+V", "readAloud": { "accelerator": "F9", "scope": "global" } } }\n}\n'
  });
  await hw.flush();
  const st = hw.ipcHandlers["cdb-shortcuts:pref-read"](hw.trustedEv());
  ok(st.session.isWayland === true && st.session.family === "sway" &&
     st.session.portalProbed === true && st.session.portalAvailable === false &&
     st.session.globalSupported === false,
     "Wayland sway session without GlobalShortcuts portal sets globalSupported=false and skips globalShortcut");
  ok(st.enabledLocked === false && st.lockedByJsonc === false &&
     st.actions[0].locked === true && st.actions[0].accelerator === "Ctrl+Shift+V" &&
     st.actions[1].accelerator === "" &&
     st.actions[2].locked === true && st.actions[2].accelerator === "F9" &&
     st.actions[1].locked === false,
     ".jsonc per-binding lock wins duplicate chords over .json, leaves master switch unlocked and normalizes shorthand strings");
  const canFlip = hw.ipcHandlers["cdb-shortcuts:pref-set"](hw.trustedEv(), true);
  ok(canFlip.ok && canFlip.enabled === true &&
     !hw.registeredGlobals.has("F9") &&
     canFlip.actions[2].globalStatus && canFlip.actions[2].globalStatus.reason === "no-portal",
     "enabling shortcuts on Wayland without portal skips electron.globalShortcut and reports reason=no-portal");
  const blockedLockedBind = hw.ipcHandlers["cdb-shortcuts:bind"](hw.trustedEv(), "voiceMode", "Ctrl+Shift+M");
  ok(!blockedLockedBind.ok && /jsonc/i.test(blockedLockedBind.error),
     "refuses overwriting a .jsonc-locked binding via UI IPC");
  hw.restoreEnv();
}

// Cancel Quick write: runs in the main process, Global only. What the events do
// inside upstream's real controller is tested in linux/test-quick-write-adapter.mjs.
{
  const ID = "cancelQuickWrite";
  const row = (st) => st.actions.find((a) => a.id === ID);
  const disk = (h) => JSON.parse(readFileSync(join(h.userData, "claude-desktop-extra.json"), "utf8")).customShortcuts;
  const controller = (kind) => ({
    state: { kind }, away: null, hold: { key: "talk", from: 1, until: null, strayed: false }, events: [],
    nativeEvent(e) {
      this.events.push(e.kind);
      if (e.kind === "stray") this.hold.strayed = true;
    },
    cancelQuietly(e) {
      this.events.push("quiet:" + e);
      this.state = { kind: "idle" };
    }
  });
  const lines = [];
  globalThis.__cdbDiag = (l) => lines.push(l);
  const cancels = () => lines.filter((l) => /Quick write cancelled/.test(l));

  const h = loadMainHarness({ sessionType: "x11", desktop: "XFCE" });
  await h.flush();
  const call = (ch, ...a) => h.ipcHandlers["cdb-shortcuts:" + ch](h.trustedEv(), ...a);
  let c = globalThis.__cdbQuickWriteController = controller("listening");
  const off = await h.api.trigger("cancel-quick-write", "socket");
  ok(!off.ok && /disabled/.test(off.error) && c.events.length === 0 && h.registeredGlobals.size === 0,
     "Cancel Quick write, switch off: refused, upstream untouched, no key taken");
  call("pref-set", true);
  ok(h.registeredGlobals.size === 0 && c.events.length === 0, "switch on, no key set: nothing registered, upstream untouched");

  ok(!call("scope", ID, "app").ok && row(call("pref-read")).scope === "global" && row(call("pref-read")).globalOnly === true,
     "In-app scope is refused, the row says Global only");
  const bound = call("bind", ID, "Ctrl+F9");
  ok(bound.ok && row(bound).scope === "global" && row(bound).globalStatus.registered && h.registeredGlobals.has("Control+F9") &&
     sameJson(disk(h).bindings[ID], { accelerator: "Ctrl+F9", scope: "global" }),
     "a key is stored and registered as Global at once");
  ok(!h.fireBeforeInput({ type: "keyDown", control: true, key: "F9", code: "F9" }), "the key is not taken inside Claude's own window");

  const js = h.execJsCalls.length, focus = h.winFocusCalls();
  h.registeredGlobals.get("Control+F9")();
  ok(sameJson(c.events, ["quiet:escape", "stray"]) && cancels().length === 1 && /was listening\) source=global/.test(cancels()[0]),
     "the key in a hold: cancelled quietly, the rest of the hold is dropped, once; one log line", JSON.stringify(c.events));
  h.registeredGlobals.get("Control+F9")();
  const again = await h.api.trigger("cancel-quick-write", "socket");
  ok(c.events.length === 2 && again.ok && again.cancelled === false && cancels().length === 1,
     "nothing running: ok, no event, no log line");
  c = globalThis.__cdbQuickWriteController = controller("requesting");
  c.hold.until = 5;
  const viaCli = await h.api.trigger("cancel-quick-write", "socket");
  ok(viaCli.ok && viaCli.cancelled === true && sameJson(c.events, ["quiet:escape"]), "--trigger-shortcut after the key was released: cancelled quietly, no stray");
  c = globalThis.__cdbQuickWriteController = controller("consenting");
  c.away = { since: 1 };
  c.hold.until = 5;
  await h.api.trigger("cancel-quick-write", "socket");
  ok(sameJson(c.events, ["quiet:escape"]), "a card that is put away: cancelled too");
  c = globalThis.__cdbQuickWriteController = controller("idle");
  const early = await h.api.trigger("cancel-quick-write", "socket");
  ok(early.cancelled === true && sameJson(c.events, ["stray"]) && /was starting\)/.test(cancels().at(-1)), "a hold upstream has not started on yet: dropped");
  // Kept on by a double tap (v19.56994.1): upstream ignores a stray key then.
  c = globalThis.__cdbQuickWriteController = controller("idle");
  c.hold.latched = true;
  c.unlatch = function () { this.events.push("unlatch"); this.hold.until = 9; };
  await h.api.trigger("cancel-quick-write", "socket");
  ok(sameJson(c.events, ["unlatch"]) && c.hold.strayed === true, "a double tap upstream has not started on yet: ended and dropped", JSON.stringify(c.events));
  c = globalThis.__cdbQuickWriteController = controller("idle");
  c.hold.from = 0;
  await h.api.trigger("cancel-quick-write", "socket");
  globalThis.__cdbQuickWriteController = undefined;
  const none = await h.api.trigger("cancel-quick-write", "socket");
  ok(c.events.length === 0 && none.ok && !none.cancelled, "no key pressed yet, or no Quick write in this session: nothing");
  ok(h.execJsCalls.length === js && h.winFocusCalls() === focus, "the page is never asked and no window is focused");

  // X11: upstream lets go of the held modifiers for the apps once a hold counts,
  // so the key arrives without them. It is taken in that form while the hold lasts.
  {
    const heard = {}, emit = (ev, p) => heard[ev].forEach((f) => f(p));
    const keys = () => [...h.registeredGlobals.keys()].sort();
    const hold = (key, down = true, more = {}) => { emit("hold", { key, down, ...more }); return keys(); };
    c = globalThis.__cdbQuickWriteController = Object.assign(controller("listening"), {
      on(ev, f) { (heard[ev] ??= []).push(f); },
      config: { holdTalk: "right-control+right-shift", holdCard: "right-option", holdDictate: "right-control" }
    });
    ok(globalThis.__cdbQuickWriteController === c && sameJson(keys(), ["Control+F9"]), "a controller is set: it is kept, no key more is taken");
    const all = [];
    for (const [accel, key] of [["Ctrl+K", "dictate"], ["Ctrl+Shift+K", "tell"], ["Ctrl+Shift+K", "dictate"], ["Alt+K", "card"], ["Ctrl+Alt+Q", "tell"], ["Alt+K", "dictate"]]) {
      call("bind", ID, accel);
      const own = keys();
      all.push([hold(key).filter((k) => !own.includes(k)), sameJson(hold(key, false), own)]);
    }
    ok(sameJson(all, [[["K"], true], [["K"], true], [["Shift+K"], true], [["K"], true], [["Alt+Q"], true], [[], true]]),
       "X11, a hold: the key is also taken without the held modifiers, and given back at its end", JSON.stringify(all));
    call("bind", ID, "Ctrl+K");
    ok(sameJson(hold("dictate", true, { latched: true }), ["Control+K"]), "kept on by a double tap: no key is down, nothing more is taken");
    hold("dictate");
    c.events.length = 0;
    h.registeredGlobals.get("K")();
    ok(sameJson(c.events, ["quiet:escape", "stray"]), "the key taken for the hold cancels too");
    emit("outcome", { outcome: "cancelled" });
    ok(sameJson(keys(), ["Control+K"]), "a key without a modifier is given back when nothing runs any more, before the hold ends");
    hold("dictate"); c.state = { kind: "dictating" }; emit("outcome", { outcome: "inserted" });
    ok(keys().includes("K"), "the outcome of the insert before, in the middle of the next hold: the key stays taken");
    c.state = { kind: "idle" }; hold("dictate", false);
    call("bind", ID, "Ctrl+Alt+Q");
    hold("dictate"); emit("outcome", { outcome: "cancelled" });
    ok(sameJson(keys(), ["Alt+Q", "Control+Alt+Q"]), "one with a modifier stays until the hold ends: its Alt alone has cancelled already");
    call("bind", ID, "Ctrl+J");
    ok(sameJson(keys(), ["Control+J"]), "another key set during a hold: the old one is given back");
    h.registeredGlobals.set("J", "theirs");
    hold("dictate"); hold("dictate", false);
    ok(h.registeredGlobals.get("J") === "theirs", "a key the app itself holds is left alone");
    h.registeredGlobals.delete("J");
    hold("dictate");
    call("pref-set", false);
    ok(keys().length === 0 && hold("dictate").length === 0, "switched off during a hold: everything is given back, nothing taken after");
    call("pref-set", true);
    globalThis.__cdbQuickWriteController = undefined;
  }

  ok(row(call("pref-read")).note === "", "X11: no extra note");
  call("bind", ID, "");
  call("pref-set", false);
  ok(disk(h) === undefined, "cleared and off: nothing of it stays in the settings file");
  h.restoreEnv();

  // What the row says per session. status() is the Wayland adapter's.
  const prev = { APPIMAGE: process.env.APPIMAGE, CLAUDE_PROFILE: process.env.CLAUDE_PROFILE };
  const cli = "claude-desktop --trigger-shortcut cancel-quick-write";
  for (const [label, opts, provided, want, env = {}, upstream = false] of [
    ["sway", { desktop: "sway" }, true, ["bindsym Ctrl+Alt+Q exec " + cli]],
    ["Hyprland", { desktop: "Hyprland", portalVersion: 1 }, true, ["bind = CTRL ALT, Q, exec, " + cli, 'hl.bind("CTRL + ALT + Q", hl.dsp.exec_cmd("' + cli + '"))']],
    ["KDE Plasma 6.6+", { desktop: "KDE", portalVersion: 1 }, true, null],
    ["KDE in XWayland mode", { desktop: "KDE", useXwayland: "1" }, true, ["XWayland mode", cli]],
    ["sway, a named profile", { desktop: "sway" }, true, ["exec claude-desktop --profile=work --trigger"], { CLAUDE_PROFILE: "work" }],
    ["sway, no valid profile name", { desktop: "sway" }, true, ["exec " + cli], { CLAUDE_PROFILE: "x; rm -rf ~" }],
    ["sway, an AppImage", { desktop: "sway" }, true, ["exec '/opt/my apps/Claude.AppImage' --trigger"], { APPIMAGE: "/opt/my apps/Claude.AppImage" }],
    ["sway, an AppImage with a comma in its path", { desktop: "sway" }, true, ["exec '/opt/a,b/Claude.AppImage' --trigger"], { APPIMAGE: "/opt/a,b/Claude.AppImage" }],
    ["KDE below 6.6 (Anthropic's own route)", { desktop: "KDE", portalVersion: 1 }, false, null, {}, true],
    ["GNOME (Anthropic's own route)", { desktop: "GNOME", portalVersion: 1 }, false, null, {}, true],
    ["niri", { desktop: "niri" }, false, ["not available on this desktop"]],
    ["Umbriel", { desktop: "umbriel" }, true, ["[keybinds]", '"Ctrl+Alt+Q" = "spawn claude-desktop --trigger-shortcut cancel-quick-write"']],
    ["Wayfire", { desktop: "Wayfire:wlroots" }, true, ["[command]", "binding_cancel_quick_write = <ctrl> <alt> KEY_Q"]],
    ["COSMIC", { desktop: "COSMIC" }, false, ["not available on this desktop"]]
  ]) {
    delete process.env.APPIMAGE; delete process.env.CLAUDE_PROFILE;
    Object.assign(process.env, env);
    globalThis.__cdbQuickWrite = { isWayland: () => true, status: () => ({ wayland: true, provided, upstream }) };
    const w = loadMainHarness({ sessionType: "wayland", waylandDisplay: "wayland-1", ...opts });
    await w.flush();
    const note = row(w.ipcHandlers["cdb-shortcuts:pref-read"](w.trustedEv())).note;
    ok(want === null ? note === "" : want.every((t) => note.includes(t)) && (provided || !/bind|exec/.test(note)), "row note, " + label, note);
    w.restoreEnv();
  }
  for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  delete globalThis.__cdbQuickWrite;
  delete globalThis.__cdbDiag;
}

// The session note names the profile in its command.
{
  const prev = process.env.CLAUDE_PROFILE;
  for (const [opts, before, after] of [
    [{ desktop: "sway" }, "Wayland (sway) - in-app shortcuts work; no GlobalShortcuts desktop portal here, so bind `claude-desktop --trigger-shortcut <action>", "` in your compositor for global hotkeys."],
    [{ desktop: "Hyprland", portalVersion: 1 }, "Wayland (Hyprland) - in-app shortcuts work; global hotkeys need a `global` or `exec, claude-desktop --trigger-shortcut <action>", "` bind in hyprland.conf."],
    [{ desktop: "GNOME", portalVersion: 1 }, "Wayland (GNOME) - in-app shortcuts work; global portal binds require approving the system prompt once (or bind `claude-desktop --trigger-shortcut <action>", "` in GNOME Settings -> Keyboard)."]
  ]) for (const [name, flag] of [["", ""], ["a_B-9", " --profile=a_B-9"], ["$(id)", ""]]) {
    process.env.CLAUDE_PROFILE = name;
    const w = loadMainHarness({ sessionType: "wayland", waylandDisplay: "wayland-1", ...opts });
    await w.flush();
    const got = w.ipcHandlers["cdb-shortcuts:pref-read"](w.trustedEv()).session.note;
    ok(got === before + flag + after, "session note, " + opts.desktop + ", profile " + JSON.stringify(name), got);
    w.restoreEnv();
  }
  if (prev === undefined) delete process.env.CLAUDE_PROFILE; else process.env.CLAUDE_PROFILE = prev;
}

// Stop Computer Use: runs in the main process through upstream's own stop, Global only.
{
  const ID = "stopComputerUse", SLUG = "stop-computer-use";
  const row = (st) => st.actions.find((a) => a.id === ID);
  const lines = [], calls = [];
  let holders = [];
  const capture = (why) => { calls.push(why); return holders; };
  globalThis.__cdbDiag = (l) => lines.push(l);
  const stops = () => lines.filter((l) => /Computer Use stopped/.test(l));

  const h = loadMainHarness({ sessionType: "x11", desktop: "XFCE" });
  await h.flush();
  const call = (ch, ...a) => h.ipcHandlers["cdb-shortcuts:" + ch](h.trustedEv(), ...a);
  globalThis.__cdbCuStopAll = capture;
  holders = ["code-1"];
  const off = await h.api.trigger(SLUG, "socket");
  ok(!off.ok && /disabled/.test(off.error) && calls.length === 0, "Stop Computer Use, switch off: refused, nothing is stopped");
  call("pref-set", true);
  ok(h.registeredGlobals.size === 0 && calls.length === 0, "switch on, no key set: nothing registered, nothing stopped");
  const st = row(call("pref-read"));
  ok(st.slug === SLUG && st.globalOnly === true && st.scope === "global" && st.note === "" && st.description === "Stops Claude while it uses the computer, like Escape does.",
     "the row: slug, Global only, no extra note on X11");
  const app = call("scope", ID, "app");
  ok(!app.ok && /Global shortcut only/.test(app.error) && row(call("pref-read")).scope === "global", "In-app scope is refused");

  const bound = call("bind", ID, "Ctrl+F10");
  ok(bound.ok && row(bound).globalStatus.registered && h.registeredGlobals.has("Control+F10"), "a key is registered as Global at once");
  ok(!h.fireBeforeInput({ type: "keyDown", control: true, key: "F10", code: "F10" }) && calls.length === 0, "the key is not taken inside Claude's own window");
  const js = h.execJsCalls.length, focus = h.winFocusCalls();
  h.registeredGlobals.get("Control+F10")();
  ok(calls.length === 1 && stops().length === 1 && /sessions: 1\) source=global/.test(stops()[0]), "the key while Claude works: upstream's stop once, one log line", stops()[0]);
  holders = ["code-1", "cowork-2"];
  const bySlug = await h.api.trigger(SLUG, "socket"), byId = await h.api.trigger(ID, "socket");
  ok(calls.length === 3 && [bySlug, byId].every((r) => r.ok && r.stopped === true && r.action === ID), "--trigger-shortcut: the slug and the id both stop it");
  holders = [];
  const before = lines.length;
  const idle = await h.api.trigger(SLUG, "socket");
  ok(idle.ok && idle.stopped === false && lines.length === before, "no Computer Use running: ok, stopped:false, no log line");
  globalThis.__cdbCuStopAll = () => { throw new Error("boom"); };
  const threw = await h.api.trigger(SLUG, "socket");
  delete globalThis.__cdbCuStopAll;
  const missing = await h.api.trigger(SLUG, "socket");
  ok([threw, missing].every((r) => r.ok === false && r.error === "Computer Use could not be stopped") &&
     lines.some((l) => /could not be stopped: boom/.test(l)) && lines.some((l) => /does not expose/.test(l)),
     "upstream's stop throws, or the export is missing: a clear error and a log line, no exception");
  ok(h.execJsCalls.length === js && h.winFocusCalls() === focus, "the page is never asked and no window is focused");
  h.restoreEnv();

  const prev = { APPIMAGE: process.env.APPIMAGE, CLAUDE_PROFILE: process.env.CLAUDE_PROFILE };
  delete process.env.APPIMAGE; delete process.env.CLAUDE_PROFILE;
  // Quick write is not available on any of these: that sentence stays with its own row.
  globalThis.__cdbQuickWrite = { isWayland: () => true, status: () => ({ wayland: true, provided: false }) };
  const cli = "claude-desktop --trigger-shortcut stop-computer-use";
  for (const [label, opts, want] of [
    ["sway", { desktop: "sway" }, ["bindsym Ctrl+Alt+J exec " + cli]],
    ["Hyprland", { desktop: "Hyprland", portalVersion: 1 }, ["bind = CTRL ALT, J, exec, " + cli, 'hl.bind("CTRL + ALT + J", hl.dsp.exec_cmd("' + cli + '"))']],
    ["GNOME in XWayland mode", { desktop: "GNOME", useXwayland: "1" }, ["XWayland mode", cli]],
    ["GNOME", { desktop: "GNOME", portalVersion: 1 }, null],
    ["KDE", { desktop: "KDE", portalVersion: 1 }, null],
    ["niri", { desktop: "niri" }, null]
  ]) {
    const w = loadMainHarness({ sessionType: "wayland", waylandDisplay: "wayland-1", ...opts });
    await w.flush();
    const note = row(w.ipcHandlers["cdb-shortcuts:pref-read"](w.trustedEv())).note;
    ok(want === null ? note === "" : want.every((t) => note.includes(t)), "Stop Computer Use note, " + label, note);
    w.restoreEnv();
  }
  for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  delete globalThis.__cdbQuickWrite;
  delete globalThis.__cdbDiag;
}

// KDE Plasma on Wayland: keys come from kglobalaccel, spoken to with the app's own
// D-Bus client. The peer here is a socket server with kglobalaccel's own rules: one
// set of keys per action id, no conflict check when a key is set, the oldest owner of
// a key wins.
{
  const dir = tempDir("cdb-cs-kga-");
  const prev = { XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS, CDB_KDE_GS_REBIND_NO_HOOK: process.env.CDB_KDE_GS_REBIND_NO_HOOK, CLAUDE_PROFILE: process.env.CLAUDE_PROFILE };
  delete process.env.CLAUDE_PROFILE;
  process.env.DBUS_SESSION_BUS_ADDRESS = "unix:path=" + join(dir, "bus");
  process.env.CDB_KDE_GS_REBIND_NO_HOOK = "1";
  process.env.XDG_RUNTIME_DIR = dir;
  const heldFile = join(dir, "claude-custom-shortcuts.held");
  delete globalThis.__cdbKdeGsRebind;
  vm.runInThisContext("(function(require){" + readFileSync(KDE_DBUS_JS, "utf8") + "\n})")(require2);
  const { buildMessage, parseMessage } = globalThis.__cdbKdeGsRebind._wire;

  const CTRL = 0x4000000, SHIFT = 0x2000000, ALT = 0x8000000, F = (n) => 0x1000030 + n - 1;
  const OURS = "claude-custom-shortcuts", PORTAL = "com.anthropic.Claude";
  const kga = { absent: false, twice: 0, actions: [], calls: [], conns: new Set(), name: ":1.9", hold: null };
  const find = (c, a) => kga.actions.find((x) => x.comp === c && x.name === a);
  const seed = (comp, compName, name, text, ...keys) => kga.actions.push({ comp, compName, name, text, keys, present: true });
  const mine = () => Object.fromEntries(kga.actions.filter((x) => x.comp === OURS && x.present).map((x) => [x.name.replace("_k_session:claude-", ""), x.keys[0]]));
  const answer = (m) => {
    const b = m.body;
    kga.calls.push(m.member);
    switch (m.member) {
      case "globalShortcutsByKey": return ["a(ssssssaiai)", [b[1][0] !== 0 ? [] : kga.actions.filter((x) => x.keys.includes(b[0][0][0]))
        .map((x) => [x.name, x.text, x.comp, x.compName, "default", "Default Context", [x.keys[0], 0, 0, 0], [x.first ?? x.keys[0], 0, 0, 0]])]];
      case "getComponent": return ["o", ["/component/" + b[0].replace(/\W/g, "_")]];
      case "doRegister": if (!find(b[0][0], b[0][1])) { seed(b[0][0], b[0][2], b[0][1], b[0][3]); kga.actions.at(-1).present = false; } return ["", []];
      case "setShortcutKeys": { const x = find(b[0][0], b[0][1]); x.keys = b[1].map((q) => q[0][0]); x.present = (b[2] & 2) !== 0; if (kga.actions.some((y) => y !== x && y.present && y.keys.includes(x.keys[0]))) kga.twice++; return ["a(ai)", [x.keys.map((k) => [[k, 0, 0, 0]])]]; }
      case "setInactive": { const x = find(b[0][0], b[0][1]); if (x) x.present = false; return ["", []]; }
      case "unregister": { const x = find(b[0], b[1]); if (x) kga.actions.splice(kga.actions.indexOf(x), 1); return ["b", [!!x]]; }
      default: return null;
    }
  };
  const server = net.createServer((sock) => {
    let authed = false, text = "", rx = Buffer.alloc(0), serial = 1;
    const send = (m) => sock.write(buildMessage({ serial: serial++, ...m }));
    const conn = { send, rules: [] };
    kga.conns.add(conn);
    sock.on("error", () => {});
    sock.on("close", () => kga.conns.delete(conn));
    let turn = Promise.resolve();
    sock.on("data", (chunk) => { turn = turn.then(() => onData(chunk)); });
    const onData = async (chunk) => {
      if (!authed) {
        text += chunk.toString("latin1");
        if (text.includes("AUTH") && text.endsWith("\r\n") && !text.includes("BEGIN")) { sock.write("OK 00\r\n"); return; }
        const at = text.indexOf("BEGIN\r\n");
        if (at < 0) return;
        authed = true;
        chunk = Buffer.from(text.slice(at + 7), "latin1");
      }
      rx = Buffer.concat([rx, chunk]);
      while (rx.length >= 16) {
        const head = (16 + rx.readUInt32LE(12) + 7) & ~7, all = head + rx.readUInt32LE(4);
        if (rx.length < all) return;
        const m = parseMessage(rx.subarray(0, all), head);
        rx = rx.subarray(all);
        const re = { dest: ":1.7", replySerial: m.serial };
        if (m.member === "Hello") send({ type: 2, ...re, signature: "s", body: [":1.7"] });
        else if (m.member === "AddMatch") { conn.rules.push(Object.fromEntries([...m.body[0].matchAll(/(\w+)='([^']*)'/g)].map((x) => [x[1], x[2]]))); send({ type: 2, ...re }); }
        else if (m.member === "GetNameOwner") send({ type: 2, ...re, signature: "s", body: [kga.name] });
        else {
          if (kga.hold) await kga.hold;
          const r = kga.absent ? null : answer(m);
          if (r) send({ type: 2, ...re, signature: r[0], body: r[1] });
          else send({ type: 3, ...re, errorName: "org.freedesktop.DBus.Error.ServiceUnknown", signature: "s", body: ["no such service"] });
        }
      }
    };
  });
  await new Promise((r) => server.listen(join(dir, "bus"), r));
  // A broadcast reaches a connection only through one of its match rules, as on a real
  // bus. forged(): sent by another program to this very connection, past every rule.
  const forged = (sender, path, iface, member, signature, body) => kga.conns.forEach((c) => c.send({ type: 4, sender, path, iface, member, signature, body }));
  const signal = (sender, path, iface, member, signature, body) => kga.conns.forEach((c) => {
    const names = { type: "signal", sender: sender === kga.name ? "org.kde.kglobalaccel" : sender, path, interface: iface, member, arg0: body[0] };
    if (c.rules.some((q) => Object.keys(q).every((k) => q[k] === names[k]))) c.send({ type: 4, sender, path, iface, member, signature, body });
  });
  const ownerChanged = (from, to) => signal("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "NameOwnerChanged", "sss", ["org.kde.kglobalaccel", from, to]);
  const PRESS = ["/component/claude_custom_shortcuts", "org.kde.kglobalaccel.Component", "globalShortcutPressed", "ssx"];
  // KWin's side of a key press.
  const press = (code) => {
    const x = kga.actions.find((a) => a.present && a.keys.includes(code));
    if (x) signal(kga.name, "/component/" + x.comp.replace(/\W/g, "_"), ...PRESS.slice(1), [x.comp, x.name, 1]);
    return x ? x.compName : "";
  };
  const until = async (f) => { for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 10)); return !!f(); };

  const lines = [], stops = [];
  globalThis.__cdbDiag = (l) => lines.push(l);
  globalThis.__cdbCuStopAll = (why) => { stops.push(why); return ["code-1"]; };
  const KDE = { sessionType: "wayland", waylandDisplay: "wayland-0", desktop: "KDE", portalVersion: 2 };
  const CANCEL = "cancelQuickWrite", STOP = "stopComputerUse";
  const open = (opts = {}) => {
    const h = loadMainHarness({ ...KDE, ...opts });
    h.call = async (ch, ...a) => h.ipcHandlers["cdb-shortcuts:" + ch](h.trustedEv(), ...a);
    h.status = (st, id) => st.actions.find((a) => a.id === id).globalStatus;
    return h;
  };
  const stock = () => {
    kga.actions = [];
    seed("kwin", "KWin", "Expose", "Toggle Present Windows (Current desktop)", CTRL | F(9));
    seed(PORTAL, "Claude", "A48BA73CC5018B39CBEDE0D6BACCB8A2-Ctrl+Alt+Space", "Claude shortcut: Ctrl+Alt+Space", CTRL | ALT | 0x20);
  };

  stock();
  let h = open();
  await h.flush();
  ok(kga.calls.length === 0, "KDE, feature off: kglobalaccel is not asked for anything");
  let st = await h.call("bind", STOP, "Ctrl+F9");
  let gs = h.status(st, STOP);
  ok(gs.registered === false && gs.reason === "owned" && gs.owner === "KWin: Toggle Present Windows (Current desktop)" &&
     /Ctrl\+F9 is taken by KWin: Toggle Present Windows/.test(st.warning) && sameJson(mine(), {}),
     "KDE: a key KWin owns is not registered, and the row names the owner", st.warning);
  ok(lines.some((l) => /Ctrl\+F9 \(stopComputerUse\) not set: taken by KWin/.test(l)), "KDE: the owner is in the log");

  st = await h.call("bind", STOP, "Ctrl+F11");
  ok(h.status(st, STOP).registered && sameJson(mine(), { "stop-computer-use": CTRL | F(11) }) && !st.warning, "KDE: a free function key is registered under the action's own id");
  press(CTRL | F(11));
  ok(await until(() => stops.length === 1), "KDE: the key runs its action");
  {
    const arg = [OURS, "_k_session:claude-stop-computer-use", 1];
    forged(":1.66", ...PRESS, arg);
    forged(kga.name, "/evil", ...PRESS.slice(1), arg);
    forged(kga.name, PRESS[0], "org.evil.X", ...PRESS.slice(2), arg);
    forged(":1.66", "/org/freedesktop/DBus", "org.freedesktop.DBus", "NameOwnerChanged", "sss", ["org.kde.kglobalaccel", ":1.9", ":1.66"]);
    forged(":1.66", ...PRESS, arg);
    press(CTRL | F(11)); // the real one after them: everything before it was read
    ok(await until(() => stops.length > 1) && stops.length === 2, "KDE: signals another program sends to Claude (sender, path, interface, a false restart) run nothing");
  }
  await h.call("bind", STOP, "Ctrl+F8");
  st = await h.call("bind", STOP, "Ctrl+Shift+F11");
  ok(h.status(st, STOP).registered && sameJson(mine(), { "stop-computer-use": CTRL | SHIFT | F(11) }) && press(CTRL | F(11)) === "" && press(CTRL | F(8)) === "",
     "KDE: a changed key replaces the old one; the old keys belong to nobody");
  st = await h.call("bind", CANCEL, "Ctrl+F6");
  ok(h.status(st, STOP).registered && h.status(st, CANCEL).registered && sameJson(mine(), { "stop-computer-use": CTRL | SHIFT | F(11), "cancel-quick-write": CTRL | F(6) }),
     "KDE: two actions on two function keys, two ids");
  // Swapped in the settings file: no key may have two actions at any moment.
  {
    const f = join(h.userData, "claude-desktop-extra.json"), j = JSON.parse(readFileSync(f, "utf8"));
    j.customShortcuts.bindings[CANCEL].accelerator = "Ctrl+Shift+F11";
    j.customShortcuts.bindings[STOP].accelerator = "Ctrl+F6";
    writeFileSync(f, JSON.stringify(j));
    kga.twice = 0;
    st = await h.call("pref-read");
    ok(sameJson(mine(), { "cancel-quick-write": CTRL | SHIFT | F(11), "stop-computer-use": CTRL | F(6) }) && kga.twice === 0, "KDE: two actions swap their keys");
    await h.call("bind", CANCEL, "");
    await h.call("bind", STOP, "Ctrl+Shift+F11");
  }
  st = await h.call("bind", CANCEL, "Ctrl+Alt+Shift+Q");
  ok(h.status(st, CANCEL).registered && mine()["cancel-quick-write"] === (CTRL | ALT | SHIFT | 0x51), "KDE: a letter with three modifiers");
  for (const [key, why] of [["Ctrl+Shift+1", /Shift with a digit/], ["Ctrl+Alt+F3", /text console/]]) {
    st = await h.call("bind", CANCEL, key);
    gs = h.status(st, CANCEL);
    ok(gs.registered === false && gs.reason === "undeliverable" && why.test(st.warning) && !("cancel-quick-write" in mine()), "KDE: not called registered, KWin never matches it: " + key, st.warning);
  }
  ok(h.electronCalls.length === 0 && h.unregisterLog.length === 0 && find(PORTAL, "A48BA73CC5018B39CBEDE0D6BACCB8A2-Ctrl+Alt+Space")?.present,
     "KDE: Electron's portal session, which carries Quick Entry's key, is never touched");
  const sess = st.session;
  ok(sess.globalSupported && /KDE Plasma/.test(sess.note) && !/prompts/.test(sess.note), "KDE: the session note", sess.note);

  // Ownership that changes while Claude runs: asked again when the page is opened.
  await h.call("bind", CANCEL, "Ctrl+F9");
  find("kwin", "Expose").keys = [];
  st = await h.call("pref-read");
  ok(h.status(st, CANCEL).registered && mine()["cancel-quick-write"] === (CTRL | F(9)), "KDE: the key was freed in System Settings: registered when the page is opened");
  kga.actions.unshift({ comp: "konsole", compName: "Konsole", name: "new", text: "New Window", keys: [CTRL | F(9)], present: true });
  st = await h.call("pref-read");
  ok(h.status(st, CANCEL).owner === "Konsole: New Window" && !("cancel-quick-write" in mine()), "KDE: another program took it since: said so, and given up");

  await h.call("recording", true);
  ok(await until(() => sameJson(mine(), {})), "KDE: no key is held while one is recorded");
  st = await h.call("bind", CANCEL, "Ctrl+F6");
  ok(h.status(st, CANCEL).registered && h.status(st, STOP).registered, "KDE: recorded: the answer already carries the new state");

  // KWin restarted: everything of ours is forgotten there.
  kga.actions = kga.actions.filter((x) => x.comp !== OURS);
  ownerChanged(kga.name, "");
  kga.name = ":1.20";
  ownerChanged("", kga.name);
  ok(await until(() => Object.keys(mine()).length === 2 && h.status(h.api._statePayload(), STOP)?.registered), "KDE: kglobalaccel starts again: the keys are taken again");
  const before = stops.length;
  press(CTRL | SHIFT | F(11));
  ok(await until(() => stops.length === before + 1), "KDE: and work, from its new bus name");
  ok(existsSync(heldFile), "KDE: a marker is there while keys are held");
  h.emitApp("will-quit");
  ok(await until(() => !kga.actions.some((x) => x.comp === OURS)) && !existsSync(heldFile), "KDE: quitting gives every key back, the marker goes");
  h.restoreEnv();

  // After a kill: our old key is still there, and so is one the portal stored for an earlier version.
  stock();
  seed(OURS, "Claude: Custom Shortcuts", "_k_session:claude-stop-computer-use", "Stop Computer Use", CTRL | F(6));
  seed(PORTAL, "Claude", "8336BF0DA15C40EB93CB57BBC62D2272-", "Claude shortcut: ", CTRL | F(11));
  const seeded = { customShortcuts: { enabled: true, bindings: { [CANCEL]: { accelerator: "Ctrl+F11", scope: "global" } } } };
  h = open({ seedJson: seeded });
  ok(await until(() => mine()["cancel-quick-write"] === (CTRL | F(11)) && h.status(h.api._statePayload(), CANCEL)?.registered) && Object.keys(mine()).length === 1 &&
     !kga.actions.some((x) => /^8336/.test(x.name)) && kga.actions.some((x) => /^A48B/.test(x.name)),
     "KDE, next start: leftovers of a killed run and of the portal are gone, Quick Entry's entry stays");
  h.restoreEnv();

  // Nothing may take a key again once they were given back for the quit.
  stock();
  h = open({ seedJson: seeded });
  ok(await until(() => h.status(h.api._statePayload(), CANCEL)?.registered), "KDE: a key is held");
  h.emitApp("will-quit");
  globalThis.__cdbKdeGsRebind.state.onChange();
  await h.call("pref-read");
  ok(await until(() => Object.keys(mine()).length === 0) && !existsSync(heldFile), "KDE: a change of upstream's keys after will-quit takes nothing");
  h.restoreEnv();
  {
    let go;
    h = open();
    await h.flush();
    kga.hold = new Promise((r) => { go = r; });
    const late = h.call("bind", CANCEL, "Ctrl+F11");
    await until(() => kga.conns.size > 0);
    h.emitApp("will-quit");
    go();
    kga.hold = null;
    await late;
    ok(sameJson(mine(), {}) && !existsSync(heldFile), "KDE: a key being set when the app quits is not taken either");
    h.restoreEnv();
  }

  // The new key is refused: the killed run's old one must go all the same.
  stock();
  seed(OURS, "Claude: Custom Shortcuts", "_k_session:claude-cancel-quick-write", "Cancel Quick write", CTRL | F(8));
  h = open({ seedJson: { customShortcuts: { enabled: true, bindings: { [CANCEL]: { accelerator: "Ctrl+F9", scope: "global" } } } } });
  ok(await until(() => h.status(h.api._statePayload(), CANCEL)?.reason === "owned") && sameJson(mine(), {}), "KDE, next start, the new key is taken: the killed run's old key is given back");
  h.restoreEnv();

  // The killed run's key goes at the next start also when no key is wanted any more.
  for (const [what, json] of [["the switch off", null], ["no Global key", { customShortcuts: { enabled: true, bindings: { [CANCEL]: { accelerator: "", scope: "global" } } } }]]) {
    stock();
    seed(OURS, "Claude: Custom Shortcuts", "_k_session:claude-stop-computer-use", "Stop Computer Use", CTRL | F(6));
    writeFileSync(heldFile, "");
    h = open(json ? { seedJson: json } : {});
    ok(await until(() => Object.keys(mine()).length === 0 && !existsSync(heldFile)), "KDE, next start with " + what + ": a killed run's key is given back");
    kga.calls.length = 0;
    h.restoreEnv();
    h = open(json ? { seedJson: json } : {});
    await h.flush();
    ok(kga.calls.length === 0, "KDE, the start after that: kglobalaccel is not asked for anything");
    h.restoreEnv();
  }

  // Quick Entry on the key a custom action is set to as well. At the start nothing of
  // upstream's is registered yet: its entry must survive that, and its key too.
  const QE_K = "58B0DA136EB2D18BF43E4B840B70C859-Ctrl+Alt+K", K = CTRL | ALT | 0x4b;
  const onK = { customShortcuts: { enabled: true, bindings: { [CANCEL]: { accelerator: "Ctrl+Alt+K", scope: "global" } } } };
  const cancel = () => h.status(h.api._statePayload(), CANCEL);
  const accelerators = globalThis.__cdbKdeGsRebind.state.accelerators;
  const upstreamTakes = (a, on = true) => { if (on) accelerators[a] = true; else delete accelerators[a]; globalThis.__cdbKdeGsRebind.state.onChange?.(); };
  stock();
  seed(PORTAL, "Claude", QE_K, "Claude shortcut: Ctrl+Alt+K", K);
  h = open({ seedJson: onK, noPage: true });
  ok(await until(() => cancel()?.registered === false) && cancel().owner === "Claude: Claude shortcut: Ctrl+Alt+K" && find(PORTAL, QE_K)?.present,
     "KDE, start: upstream has registered nothing yet: its entry stays, the row says taken");
  upstreamTakes("CommandOrControl+Alt+K");
  h.openPage();
  st = await h.call("pref-read");
  ok(h.status(st, CANCEL).self === true && h.status(st, CANCEL).registered === false && find(PORTAL, QE_K)?.present && sameJson(mine(), {}),
     "KDE, upstream registers it afterwards: the same");
  upstreamTakes("CommandOrControl+Alt+K", false);
  await h.call("pref-read"); // let it finish before the next stock()
  h.emitApp("will-quit");
  h.restoreEnv();

  await until(() => Object.keys(mine()).length === 0);
  // Not registered at all (refused, or later in the run), only in upstream's settings.
  for (const [what, cfg] of [
    ["Quick Entry", { preferences: { quickEntryShortcut: { accelerator: "Alt+Ctrl+K" } } }],
    ["the older Quick Entry setting", { globalShortcut: "Ctrl+Alt+K" }],
    ["dictation", { preferences: { quickEntryDictationShortcut: { accelerator: "Control+Alt+K" } } }]
  ]) {
    stock();
    seed(PORTAL, "Claude", QE_K, "Claude shortcut: Ctrl+Alt+K", K);
    h = open({ seedJson: onK, upstreamJson: cfg });
    ok(await until(() => cancel()?.self === true) && find(PORTAL, QE_K)?.present && sameJson(mine(), {}), "KDE: a key in upstream's settings is upstream's: " + what);
    // As on a normal Wayland start: upstream registers it only once its window has the focus.
    st = await h.call("pref-read");
    const waited = h.status(st, CANCEL).self === true && find(PORTAL, QE_K)?.present;
    upstreamTakes("Ctrl+Alt+K");
    st = await h.call("pref-read");
    ok(waited && h.status(st, CANCEL).self === true && find(PORTAL, QE_K)?.present, "KDE: page loaded, registered by upstream later: its entry was there all the time: " + what);
    upstreamTakes("Ctrl+Alt+K", false);
    await h.call("pref-read");
    h.restoreEnv();
  }

  // Free when we took it, wanted by upstream later.
  stock();
  h = open({ seedJson: onK });
  ok(await until(() => cancel()?.registered), "KDE: the key is free: registered");
  upstreamTakes("Ctrl+Alt+K");
  ok(await until(() => cancel()?.self === true && sameJson(mine(), {})), "KDE: upstream takes it later: given up at once");
  upstreamTakes("Ctrl+Alt+K", false);
  ok(await until(() => cancel()?.registered), "KDE: upstream gives it back: registered again");
  h.emitApp("will-quit");
  h.restoreEnv();

  // Quick Entry's entry, moved to this key by the user in System Settings.
  stock();
  find(PORTAL, "A48BA73CC5018B39CBEDE0D6BACCB8A2-Ctrl+Alt+Space").keys = [K];
  h = open({ seedJson: onK });
  await h.flush();
  st = await h.call("pref-read");
  ok(h.status(st, CANCEL).reason === "owned" && kga.actions.some((x) => /^A48B/.test(x.name)), "KDE: Quick Entry's key was changed in System Settings to this one: its entry stays");
  h.restoreEnv();

  // All function keys share one portal entry: with Quick Entry on one of them it is not ours to remove.
  stock();
  seed(PORTAL, "Claude", "8336BF0DA15C40EB93CB57BBC62D2272-", "Claude shortcut: ", CTRL | F(11));
  upstreamTakes("Ctrl+F5");
  h = open({ seedJson: seeded });
  await h.flush();
  st = await h.call("pref-read");
  ok(h.status(st, CANCEL).reason === "owned" && kga.actions.some((x) => /^8336/.test(x.name)), "KDE: Quick Entry on another function key: the shared entry stays, the row says taken");
  upstreamTakes("Ctrl+F5", false);
  await h.call("pref-read");
  h.emitApp("will-quit");
  h.restoreEnv();

  await until(() => Object.keys(mine()).length === 0);
  // AZERTY: the recorder gets the digit's key, KWin the character that is typed.
  stock();
  h = open();
  await h.flush();
  h.fireBeforeInput({ type: "keyDown", control: true, key: "&", code: "Digit1" });
  st = await h.call("bind", CANCEL, "Ctrl+1");
  ok(h.status(st, CANCEL).reason === "undeliverable" && /types this digit with Shift/.test(st.warning) && sameJson(mine(), {}), "KDE: a digit that needs Shift on this layout is refused", st.warning);
  h.restoreEnv();
  h = open({ seedJson: JSON.parse(readFileSync(join(h.userData, "claude-desktop-extra.json"), "utf8")) });
  ok(await until(() => cancel()?.reason === "undeliverable"), "KDE: and still after a restart");
  h.fireBeforeInput({ type: "keyDown", control: true, key: "1", code: "Digit1" });
  st = await h.call("bind", CANCEL, "Ctrl+1");
  ok(h.status(st, CANCEL).registered && mine()["cancel-quick-write"] === (CTRL | 0x31), "KDE: a digit typed without Shift is registered");
  h.emitApp("will-quit");
  h.restoreEnv();

  await until(() => Object.keys(mine()).length === 0);
  // A second start that hands over to the running app.
  stock();
  seed(OURS, "Claude: Custom Shortcuts", "_k_session:claude-cancel-quick-write", "Cancel Quick write", CTRL | F(11));
  kga.calls.length = 0;
  h = open({ seedJson: seeded, app: { hasSingleInstanceLock: () => false } });
  await h.flush();
  await h.api._syncGlobalShortcuts();
  h.emitApp("will-quit");
  ok(kga.calls.length === 0 && Object.keys(mine()).length === 1 && h.electronCalls.length === 0, "KDE: a second start leaves the running app's keys alone");
  h.restoreEnv();

  // No kglobalaccel: as before, through Electron.
  stock();
  kga.absent = true;
  {
    // Two at once: the first finds out, the second is queued already.
    let go;
    kga.hold = new Promise((r) => { go = r; });
    h = open();
    await h.flush();
    const both = [h.call("bind", CANCEL, "Ctrl+F8"), h.call("bind", STOP, "Ctrl+F6")];
    await Promise.resolve();
    go();
    kga.hold = null;
    st = (await Promise.all(both))[1];
    ok(h.status(st, CANCEL)?.registered && h.status(st, STOP)?.registered && sameJson([...h.registeredGlobals.keys()].sort(), ["Control+F6", "Control+F8"]), "KDE without kglobalaccel, two keys set at once: Electron has both, both rows say so");
    kga.absent = false; // it answers after all
    kga.calls.length = 0;
    st = await h.call("bind", STOP, "Ctrl+F11");
    ok(h.status(st, STOP).registered && h.registeredGlobals.has("Control+F11") && kga.calls.length === 0 && sameJson(mine(), {}), "KDE: decided for Electron, it stays with Electron for this run");
    h.restoreEnv();
    kga.absent = true;
  }
  h = open();
  await h.flush();
  st = await h.call("bind", CANCEL, "Ctrl+F9");
  ok(h.status(st, CANCEL).registered && sameJson(h.electronCalls, ["register Control+F9"]) && lines.some((l) => /kglobalaccel does not answer/.test(l)),
     "KDE without kglobalaccel: Electron registers the key, unchanged");
  h.restoreEnv();
  kga.absent = false;
  kga.calls.length = 0;
  h = open({ desktop: "GNOME" });
  await h.flush();
  st = await h.call("bind", CANCEL, "Ctrl+F9");
  ok(h.status(st, CANCEL).registered && kga.calls.length === 0 && h.electronCalls.length === 1, "GNOME: kglobalaccel is not asked, Electron registers the key");
  h.restoreEnv();

  for (const c of kga.conns) kga.conns.delete(c);
  server.close();
  server.unref();
  for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  delete globalThis.__cdbKdeGsRebind;
  delete globalThis.__cdbCuStopAll;
  delete globalThis.__cdbDiag;
}

// The launcher: slug -> the socket of the right profile, and back.
{
  const run = tempDir("cdb-cs-launcher-");
  const got = [];
  const servers = [];
  for (const suffix of ["", "-work"]) {
    const srv = net.createServer({ allowHalfOpen: true }, (s) => s.on("data", (d) => { got.push(suffix + "|" + String(d).trim()); s.end('{"ok":true}\n'); }));
    await new Promise((r) => srv.listen(join(run, "claude-desktop-qe" + suffix + ".sock"), r));
    servers.push(srv);
  }
  // The launcher refuses this subcommand without an app binary, and a CI runner
  // has no installed package: a stand-in keeps the test off the host's install.
  const electron = join(run, "tree", "claude");
  mkdirSync(dirname(electron), { recursive: true });
  writeFileSync(electron, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const env = { ...process.env, HOME: run, XDG_RUNTIME_DIR: run, XDG_CONFIG_HOME: join(run, "config"), XDG_CACHE_HOME: join(run, "cache"), XDG_DATA_HOME: join(run, "data"), CLAUDE_ELECTRON: electron };
  delete env.CLAUDE_PROFILE;
  const launch = (args, more = {}) => new Promise((done) => {
    const from = Date.now();
    const p = spawn("bash", [join(ROOT, "scripts", "claude-desktop-launcher.sh"), ...args], { env: { ...env, ...more }, stdio: "ignore" });
    p.on("exit", (code) => done({ code, ms: Date.now() - from }));
  });
  const a = await launch(["--trigger-shortcut", "cancel-quick-write"]);
  const b = await launch(["--profile=work", "--trigger-shortcut=cancelQuickWrite"]);
  const d = await launch(["--trigger-shortcut", "cancel-quick-write"], { CLAUDE_PROFILE: "work" });
  const s1 = await launch(["--trigger-shortcut", "stop-computer-use"]);
  const s2 = await launch(["--trigger-shortcut=stopComputerUse"]);
  const stopGot = got.splice(3);
  ok(s1.code === 0 && s2.code === 0 && sameJson(stopGot, ["|shortcut:stop-computer-use", "|shortcut:stop-computer-use"]),
     "launcher: stop-computer-use and stopComputerUse both send the slug");
  for (const [slug, id] of [["prev-own-message", "prevOwnMessage"], ["next-own-message", "nextOwnMessage"], ["export-chat", "exportChat"], ["auto-read-aloud", "autoReadAloud"]]) {
    const n1 = await launch(["--trigger-shortcut", slug]), n2 = await launch(["--trigger-shortcut=" + id]);
    ok(n1.code === 0 && n2.code === 0 && sameJson(got.splice(3), ["|shortcut:" + slug, "|shortcut:" + slug]), "launcher: " + slug + " and " + id + " both send the slug");
  }
  const e = await launch(["--trigger-shortcut", "cancel-everything"]);
  ok(a.code === 0 && b.code === 0 && d.code === 0 && e.code === 2 &&
     sameJson(got, ["|shortcut:cancel-quick-write", "-work|shortcut:cancel-quick-write", "-work|shortcut:cancel-quick-write"]),
     "launcher: --trigger-shortcut reaches the profile's own socket (--profile and CLAUDE_PROFILE); an unknown action exits 2",
     [a, b, d].map((x) => x.ms + " ms").join(", ") + " " + JSON.stringify(got));
  for (const s of servers) await new Promise((r) => s.close(r));
}

// --- 3b. Quick write hold keys ----------------------------------------------
section("3b. Quick write hold keys: names, storage, checks, the page's rows");
{
  const FULL = { "right-modifier": "shared", "left-modifier": "shared", "modifier-pair": "shared", function: "taken", "function-high": "taken" };
  const GN = { function: "taken", chord: "toggle" }, GDEF = { dictate: "f8", talk: "f9", card: "f7" };
  // The adapter as js/quick_write_wayland.js answers; what it plans is worked out the
  // same way there and tested in test-quick-write-adapter.mjs.
  function adapter(o = {}) {
    const q = { calls: [], detail: {}, asking: false, usedNames: null, active: true, ...o };
    const plan = () => {
      const own = globalThis.__cdbCustomShortcuts.holdKeys(), menu = globalThis.__cdbCustomShortcuts.menuKeys(), roles = {};
      for (const r of ["talk", "card", "dictate"]) {
        const d = { bound: true, refused: "", code: "", owner: "", cost: "", text: "", wish: "", also: "", label: "", ...q.detail[r] };
        if (menu[r] === "off") roles[r] = { ...d, source: "off", key: "off" };
        else if (q.confirm) { const n = (q.usedNames || {})[r]; roles[r] = { ...d, source: own[r] && q.classes[own[r].cls] ? "own" : "desktop", key: n || GDEF[r], label: n ? n.toUpperCase() : "" }; }
        else roles[r] = own[r] && q.classes && q.classes[own[r].cls] ? { ...d, source: "own", key: own[r].name } : { ...d, source: "dropdown", key: menu[r] };
      }
      return roles;
    };
    const st = () => ({ wayland: true, provided: true, upstream: false, choice: false, usable: true, active: q.active, desktop: "sway", desktopKey: "", caps: { notes: q.notes || [] }, ...q.st,
      holdKeys: { classes: q.classes, confirm: !!q.confirm, defaults: q.confirm ? GDEF : null, asking: q.asking, paused: false, roles: plan() } });
    globalThis.__cdbQuickWrite = {
      status: st, lookHoldKeys: async () => { q.calls.push("look"); },
      pauseKeys: (v) => { q.calls.push("pause " + (v === true)); return Promise.resolve(); },
      applyHoldKeys: (w) => { q.calls.push(w ? "ask " + JSON.stringify(w) : "apply"); return w ? new Promise((r) => { q.answer = r; }) : Promise.resolve("applied"); }
    };
    return q;
  }
  const open = async (o, main = {}) => {
    const q = adapter(o), h = loadMainHarness({ sessionType: "wayland", desktop: "sway", upstreamJson: { preferences: { sableOtterEnabled: true, ...main.prefs } }, ...main });
    await h.flush();
    const call = (ch, ...a) => h.ipcHandlers["cdb-shortcuts:" + ch](h.trustedEv(), ...a);
    return { q, h, call, disk: () => (JSON.parse(existsSync(join(h.userData, "claude-desktop-extra.json")) ? readFileSync(join(h.userData, "claude-desktop-extra.json"), "utf8") : "{}")).customShortcuts,
      rows: async () => Object.fromEntries((await call("hold-read")).holdKeys.rows.map((r) => [r.id, r])), close: () => { h.restoreEnv(); delete globalThis.__cdbQuickWrite; } };
  };

  const t = await open({ classes: FULL });
  const P = t.h.api._parseHoldKey;
  for (const [raw, token, name, label, cls] of [
    ["RightCtrl", "RightCtrl", "right-control", "Right Ctrl", "right-modifier"], ["right-option", "RightAlt", "right-option", "Right Alt", "right-modifier"], ["Left Shift", "LeftShift", "left-shift", "Left Shift", "left-modifier"],
    ["RightShift+RightCtrl", "RightCtrl+RightShift", "right-control+right-shift", "Right Ctrl + Right Shift", "modifier-pair"], ["leftalt+rightctrl", "RightCtrl+LeftAlt", "right-control+left-option", "Right Ctrl + Left Alt", "modifier-pair"],
    ["f8", "F8", "f8", "F8", "function"], ["F13", "F13", "f13", "F13", "function-high"], ["scroll-lock", "ScrollLock", "scroll-lock", "Scroll Lock", "function"], ["Pause", "Pause", "pause", "Pause", "function"], ["Insert", "Insert", "insert", "Insert", "function"], ["Menu", "Menu", "menu", "Menu", "function"],
    ["ctrl+alt+d", "Ctrl+Alt+D", "ctrl+alt+d", "Ctrl+Alt+D", "chord"], ["LeftCtrl+RightAlt+D", "Ctrl+Alt+D", "ctrl+alt+d", "Ctrl+Alt+D", "chord"], ["Super+W", "Super+W", "super+w", "Super+W", "chord"], ["RightShift+F9", "Shift+F9", "shift+f9", "Shift+F9", "chord"], ["ctrl+plus", "Ctrl+Plus", "ctrl+plus", "Ctrl+Plus", "chord"], ["ctrl+pageup", "Ctrl+PageUp", "ctrl+pageup", "Ctrl+PageUp", "chord"], ["ctrl+-", "Ctrl+-", "ctrl+-", "Ctrl+-", "chord"]
  ]) {
    const p = P(raw), again = P(p.token), wire = P(p.name);
    ok(p.ok && sameJson([p.token, p.name, p.label, p.cls], [token, name, label, cls]) && again.name === name && wire.token === token, "hold key " + raw + ": " + cls + ", read back from file and request alike", JSON.stringify(p));
  }
  for (const [raw, why] of [["D", /need this key for typing/], ["Space", /for typing/], ["Tab", /for typing/], ["Return", /for typing/], ["Super", /desktop uses this key/], ["LeftCtrl+Super", /desktop uses this key/], ["CapsLock", /switches something on and off/], ["NumLock", /switches something/],
    ["LeftCtrl+RightCtrl", /^Use two different keys/], ["RightCtrl+RightShift+RightAlt", /one key, or two modifiers/], ["Ctrl", /left or right/], ["RightShift+D", /Shift alone/], ["Ctrl+A+B", /Only one/], ["constructor", /for typing/], ["toString", /for typing/], ["x".repeat(90), /too long/]]) {
    const p = P(raw);
    ok(!p.ok && why.test(p.error), "hold key " + raw.slice(0, 40) + ": refused with a reason", p.error);
  }
  ok(P("").ok && P("").empty, "no text: the default");

  // Storage, the adapter's view, and nothing in the shortcut machinery.
  let r = await t.rows();
  ok(r.dictate.key === "Right Ctrl" && r.talk.key === "Right Ctrl + Right Shift" && r.card.key === "Right Alt" && Object.values(r).every((x) => x.isDefault && x.editable && !x.canReset && !x.error), "nothing set: the menus' keys as defaults, all editable");
  let a = await t.call("hold-bind", "dictate", "F8");
  ok(a.ok && sameJson(t.disk(), { holdKeys: { dictate: "F8" } }) && t.q.calls.at(-1) === "apply" && a.enabled === false, "stored beside the bindings, applied at once; the master switch stays off", JSON.stringify(t.disk()));
  ok(sameJson(t.h.api.holdKeys(), { dictate: { name: "f8", cls: "function", label: "F8" } }), "the adapter gets the request name, class and label");
  r = await t.rows();
  ok(r.dictate.key === "F8" && !r.dictate.isDefault && r.dictate.canReset && /^Your own key\. Apps do not get F8 while Quick write is on\.$/.test(r.dictate.note), "the row says it is the own key and what it costs", r.dictate.note);
  a = await t.call("hold-bind", "card", "LeftAlt");
  ok(a.ok && /also use this key for shortcuts/.test((await t.rows()).card.note), "a left modifier is taken, with the warning");
  await t.call("pref-set", true); await t.call("bind", "readAloud", "Ctrl+Alt+R"); await t.call("scope", "readAloud", "global"); await t.h.flush();
  ok(![...t.h.registeredGlobals.keys(), ...t.h.electronCalls].some((k) => /F8|Alt$/.test(k)), "no hold key is ever registered as a shortcut", JSON.stringify(t.h.electronCalls));
  ok(!(await t.h.api.trigger("dictate", "cli")).ok && !(await t.h.api.trigger("hold-dictate", "cli")).ok, "--trigger-shortcut knows no hold key");
  // Conflicts, both ways.
  for (const [role, key, why] of [["talk", "F8", /^F8 is already the key for Dictate\.$/], ["talk", "LeftAlt", /already the key for Type/], ["dictate", "right-control+right-shift", /already the key for Speak/], ["talk", "F5", /reserved/], ["talk", "F12", /reserved/], ["talk", "Ctrl+Alt+D", /^sway cannot use combinations as a hold key\. Use one key/], ["talk", "D", /for typing/]]) {
    const x = await t.call("hold-bind", role, key);
    ok(!x.ok && why.test(x.error), "refused: " + role + " on " + key, x.error);
  }
  ok(!(await t.call("bind", "cancelQuickWrite", "F8")).ok && /Quick write key for Dictate/.test((await t.call("bind", "cancelQuickWrite", "F8")).error), "Cancel Quick write cannot have a hold key");
  await t.call("bind", "cancelQuickWrite", "F6");
  ok(/already assigned to Cancel Quick write/.test((await t.call("hold-bind", "talk", "F6")).error), "... nor a hold key the one of Cancel Quick write");
  writeFileSync(join(t.h.userData, "claude_desktop_config.json"), JSON.stringify({ preferences: { sableOtterEnabled: true, quickEntryShortcut: { accelerator: "F7" }, sableOtterCardHold: "right-control" } }));
  ok(/used by Claude itself/.test((await t.call("hold-bind", "talk", "F7")).error), "... nor the one of Quick Entry");
  ok((await t.call("hold-bind", "dictate", "")).ok && sameJson(t.disk().holdKeys, { card: "LeftAlt" }), "back to the default removes the entry, the others stay");
  ok((await t.call("hold-bind", "nobody", "F8")).ok === false && t.h.ipcHandlers["cdb-shortcuts:hold-bind"](t.h.untrustedEv(), "dictate", "F8").ok === false && t.h.ipcHandlers["cdb-shortcuts:hold-apply"](t.h.untrustedEv()).ok === false && t.h.ipcHandlers["cdb-shortcuts:hold-read"](t.h.untrustedEv()).ok === false, "an unknown role and a foreign sender are refused");
  // Recording: the helper lets go, until the end or a new key.
  t.q.calls.length = 0;
  await t.call("recording", true); const failedBind = await t.call("hold-bind", "talk", "D"); const mid = t.q.calls.slice();
  await t.call("recording", false); await t.call("recording", true); await t.call("hold-bind", "talk", "F9");
  ok(sameJson([failedBind.ok, mid, t.q.calls.slice(1)], [false, ["pause true"], ["pause false", "pause true", "apply"]]), "recording pauses the helper's keys; a refused key keeps the pause, a taken one is applied, which ends it", JSON.stringify(t.q.calls));
  await t.call("reset");
  ok(t.disk() === undefined || (!t.disk().holdKeys && !t.disk().bindings), "Reset clears the hold keys too", JSON.stringify(t.disk()));
  t.close();

  // Off in the menu, a refused key, a class this desktop lacks.
  const u = await open({ classes: { "right-modifier": "alone-taken", "modifier-pair": "alone-taken" }, st: { desktop: "wayfire" }, detail: { card: { refused: "Right Alt is already used by your Wayfire configuration", code: "owned" } } },
    { desktop: "Wayfire", seedJson: { customShortcuts: { holdKeys: { dictate: "F8", talk: "nonsense+" } } }, prefs: { sableOtterDictateHold: "right-control", sableOtterTalkHold: "off" } });
  r = await u.rows();
  ok(r.dictate.key === "Right Ctrl" && /Your key F8 cannot be used on Wayfire, so the default Right Ctrl counts here\./.test(r.dictate.note) && u.disk().holdKeys.dictate === "F8", "a stored key this desktop lacks: the default counts, the key stays stored", r.dictate.note);
  ok(/Apps do not see Right Ctrl pressed on its own while Quick write is on\. If you need it, set another key here\./.test(r.dictate.note), "Umbriel and Wayfire: the limit and the way out", r.dictate.note);
  ok(r.talk.key === "Off" && /Turned off in Settings > Desktop app > Quick write/.test(r.talk.note) && r.talk.editable, "Off in the menu: shown, and a key can still be recorded");
  ok(r.card.error === "Right Alt is already used by your Wayfire configuration. Pick another key.", "a refused key: the helper's sentence", r.card.error);
  ok(/need Wayfire 0\.11/.test((await u.call("hold-bind", "card", "F9")).error) && /does not know this key/.test((await u.call("hold-bind", "card", "F13")).error), "classes the helper does not offer are refused before anything is sent");
  const wfNote = u.call("pref-read").actions.find((x) => x.id === "cancelQuickWrite").note;
  ok(/binding_cancel_quick_write = <ctrl> <alt> KEY_Q and command_cancel_quick_write = claude-desktop --trigger-shortcut cancel-quick-write/.test(wfNote), "Wayfire: the lines for Cancel Quick write", wfNote);
  u.close();
  const um = await open({ classes: FULL, st: { desktop: "umbriel" } }, { desktop: "umbriel" });
  const umNote = um.call("pref-read").actions.find((x) => x.id === "cancelQuickWrite").note;
  ok(umNote.includes('"Ctrl+Alt+Q" = "spawn claude-desktop --trigger-shortcut cancel-quick-write"') && um.call("pref-read").session.family === "umbriel", "Umbriel: the line for Cancel Quick write", umNote);
  um.close();

  // A key that two modes use comes back only when both have another one.
  {
    const x = await open({ classes: { "right-modifier": "alone-taken", "modifier-pair": "alone-taken", function: "taken" }, st: { desktop: "umbriel" } }, { desktop: "umbriel" }), n = await x.rows();
    ok(n.dictate.note.endsWith("Apps do not see Right Ctrl pressed on its own while Quick write is on. If you need it, set another key here and for Speak, which uses it too.") &&
      n.talk.note.endsWith("Apps do not see Right Ctrl or Right Shift pressed on its own while Quick write is on. If you need one of them, set another key here and for Dictate, which uses it too.") &&
      n.card.note.endsWith("Apps do not see Right Alt pressed on its own while Quick write is on. If you need it, set another key here."), "Umbriel, the defaults: to get Right Ctrl back both Dictate and Speak need another key", JSON.stringify([n.dictate.note, n.talk.note, n.card.note]));
    await x.call("hold-bind", "dictate", "F8"); const m = await x.rows();
    ok(m.talk.note.endsWith("If you need it, set another key here."), "... Dictate moved: only Speak is left", m.talk.note);
    x.close();
  }

  // The recording ends with the page that records, and with the focus of the app.
  {
    const x = await open({ classes: FULL }), page = () => { const on = {}, ev = x.h.trustedEv(); ev.sender.on = (t, f) => { on[t] = f; }; return { on, ev }; };
    const rec = (p, v) => x.h.ipcHandlers["cdb-shortcuts:recording"](p.ev, v);
    for (const type of ["destroyed", "render-process-gone", "did-navigate"]) {
      const p = page(); x.q.calls.length = 0; await rec(p, true); p.on[type]();
      ok(sameJson(x.q.calls, ["pause true", "pause false"]), "the page is gone (" + type + ") while a key is recorded: the helper takes its keys at once", JSON.stringify(x.q.calls));
      p.on[type](); ok(x.q.calls.length === 2, "... once");
    }
    const a = page(), b = page(); x.q.calls.length = 0; await rec(a, true); await rec(b, true); a.on.destroyed();
    ok(!x.q.calls.includes("pause false"), "another page than the one that records: nothing");
    x.h.emitApp("browser-window-blur");
    ok(x.q.calls.at(-1) === "pause false", "the app loses the focus: over");
    const n = x.q.calls.length; x.h.emitApp("browser-window-blur"); ok(x.q.calls.length === n, "... and without a recording nothing is sent");
    x.close();
  }

  // The .jsonc: wins, locks, and `false` means defaults.
  const j = await open({ classes: FULL }, { seedJsonc: '{ "customShortcuts": { "holdKeys": { "dictate": "F9", } } }', seedJson: { customShortcuts: { holdKeys: { dictate: "F8", card: "F10" } } } });
  r = await j.rows();
  ok(r.dictate.key === "F9" && r.dictate.locked && !r.dictate.editable && r.card.key === "F10" && !r.card.locked, "a key in the .jsonc wins and is locked, the others are not");
  ok(/set in claude-desktop-extra\.jsonc/.test((await j.call("hold-bind", "dictate", "F8")).error), "... and is not written");
  j.close();
  const jf = await open({ classes: FULL }, { seedJsonc: '{ "customShortcuts": false }', seedJson: { customShortcuts: { holdKeys: { dictate: "F8" } } } });
  r = await jf.rows();
  ok(sameJson(jf.h.api.holdKeys(), {}) && r.dictate.locked && r.dictate.key === "Right Ctrl", "customShortcuts: false: the defaults, locked");
  jf.close();

  // KDE: the helper's caps with "Legacy X11 App Support" on and off, and its notes.
  const KDE_ON = { chord: "taken", function: "taken", "left-modifier": "shared", "modifier-pair": "shared", "right-modifier": "shared" }, KDE_OFF = { chord: "taken", function: "taken" };
  const KN = "Typing a letter while you hold a function key or a combination can end Quick write there instead of cancelling it.";
  const KW = "While a virtual machine or remote desktop window has the keyboard, a held function key or combination may count as released.";
  const KS_NEW = "Escape also opens KDE's System Monitor while you hold a combination with Super. To cancel, hold on for half a second.";
  const KS_MAYBE = "Escape also opens KDE's System Monitor while you hold a combination with Super, and may not cancel.";
  const kc = await open({ classes: KDE_ON, notes: [KN, "Other."], st: { desktop: "kde", desktopKey: "kde" } }, { desktop: "KDE", sessionType: "wayland" });
  const cs = await kc.call("hold-bind", "dictate", "LeftCtrl+Space");
  ok(cs.ok && sameJson(kc.disk().holdKeys, { dictate: "Ctrl+Space" }) && sameJson(kc.h.api.holdKeys().dictate, { name: "ctrl+space", cls: "chord", label: "Ctrl+Space" }), "KDE: Ctrl+Space as recorded, stored without a side", JSON.stringify(kc.disk()));
  const cr = (await kc.rows()).dictate;
  ok(cr.key === "Ctrl+Space" && !cr.error && /Apps do not get Ctrl\+Space while Quick write is on\./.test(cr.note) && /or a combination can end Quick write/.test(cr.note), "... its row says what it costs", cr.note);
  for (const [role, key, why] of [["talk", "Ctrl+Space", /already the key for Dictate/], ["talk", "RightCtrl+V", /reserved/], ["talk", "LeftShift+Space", /Shift alone/], ["talk", "LeftCtrl+LeftShift+1", /Shift with a digit or sign/], ["talk", "LeftCtrl+LeftAlt+F2", /text console/]]) {
    const x = await kc.call("hold-bind", role, key);
    ok(!x.ok && why.test(x.error), "KDE refuses " + key, x.error);
  }
  for (const [role, key] of [["talk", "LeftCtrl+LeftShift+Space"], ["card", "LeftCtrl+LeftAlt+A"], ["dictate", "Super+Space"]]) ok((await kc.call("hold-bind", role, key)).ok, "KDE takes " + key);
  ok(!(await kc.call("bind", "readAloud", "Ctrl+Alt+A")).ok, "a custom shortcut cannot take it as well");
  kc.close();
  const k = await open({ classes: KDE_ON, notes: [KN, KW, KS_NEW, "Other."], st: { desktop: "kde", desktopKey: "kde" } }, { desktop: "KDE", sessionType: "wayland", seedJson: { customShortcuts: { holdKeys: { dictate: "F8" } } } });
  r = await k.rows();
  ok(r.dictate.note.includes(KN) && r.dictate.note.includes(KW) && !r.dictate.note.includes("Other.") && !r.card.note.includes(KN) && !r.card.note.includes(KW) && !Object.values(r).some((x) => x.note.includes(KS_NEW)), "KDE: the row of a function key carries the helper's notes on letters and on windows that take all keys, the others do not; no Super note without Super");
  k.close();

  // The note on Escape with Super: only in the row whose own key has Super.
  for (const [label, classes, note] of [["X11 app support on", KDE_ON, KS_NEW], ["a Super combination with a digit or sign", KDE_ON, KS_MAYBE], ["X11 app support off", KDE_OFF, KS_MAYBE]]) {
    const x = await open({ classes, notes: [KN, KW, note], st: { desktop: "kde", desktopKey: "kde" } }, { desktop: "KDE", sessionType: "wayland", seedJson: { customShortcuts: { holdKeys: { dictate: "F8", talk: "Ctrl+Alt+A", card: "Super+Space" } } } }), n = await x.rows();
    ok(n.card.note.includes(note) && !n.dictate.note.includes(note) && !n.talk.note.includes(note), "KDE, " + label + ": the Super note is in the Super row only", JSON.stringify([n.dictate.note, n.talk.note, n.card.note]));
    ok(Object.values(n).every((y) => y.note.includes(KN) && y.note.includes(KW)), "... and the two other notes are in the rows of a function key and of a combination");
    x.close();
  }

  // Keys that may not be used, written by hand or stored: they count as not set.
  const BAD = [["dictate", "Ctrl+C", /is reserved for standard app or editing shortcuts\./], ["talk", "Ctrl+Shift+1", /KDE does not pass on Shift with a digit or sign\./], ["card", "Ctrl+Alt+F2", /Linux uses this key to switch to a text console\./]];
  const bad = Object.fromEntries(BAD.map(([role, key]) => [role, key]));
  for (const [label, seed] of [["in the .jsonc", { seedJsonc: JSON.stringify({ customShortcuts: { holdKeys: bad } }) }], ["stored", { seedJson: { customShortcuts: { holdKeys: bad } } }]]) {
    const x = await open({ classes: KDE_ON, st: { desktop: "kde", desktopKey: "kde" } }, { desktop: "KDE", sessionType: "wayland", ...seed });
    ok(sameJson(x.h.api.holdKeys(), {}), "KDE, " + label + ": no reserved or undeliverable key goes to the helper", JSON.stringify(x.h.api.holdKeys()));
    const n = await x.rows();
    for (const [role, key, why] of BAD) ok(n[role].key !== key && n[role].note.includes("Your key " + key + " cannot be used on KDE Plasma") && why.test(n[role].note), "... the row of " + key + " says why, the default counts", n[role].note);
    x.close();
  }
  {
    // A combination stored on GNOME reaches KDE; on GNOME it counts as before.
    const stored = { dictate: "Ctrl+D", talk: "Ctrl+Shift+1", card: "Ctrl+V" }, seed = { seedJson: { customShortcuts: { holdKeys: stored } } };
    const g = await open({ classes: GN, confirm: true, usedNames: { dictate: "ctrl+d", talk: "ctrl+shift+1", card: "ctrl+v" }, st: { desktop: "gnome", desktopKey: "gnome" } }, { desktop: "GNOME", sessionType: "wayland", ...seed }), gr = await g.rows();
    ok(sameJson(g.h.api.holdKeys(), { dictate: { name: "ctrl+d", cls: "chord", label: "Ctrl+D" }, talk: { name: "ctrl+shift+1", cls: "chord", label: "Ctrl+Shift+1" }, card: { name: "ctrl+v", cls: "chord", label: "Ctrl+V" } }), "GNOME: stored combinations go to the helper as ever, reserved ones too", JSON.stringify(g.h.api.holdKeys()));
    ok(Object.values(gr).every((y) => y.note === "Your own key. Press it to start, press it again to stop." && !y.error), "... and their rows say what they said before", JSON.stringify(Object.values(gr).map((y) => y.note)));
    g.close();
    const x = await open({ classes: KDE_ON, st: { desktop: "kde", desktopKey: "kde" } }, { desktop: "KDE", sessionType: "wayland", ...seed });
    ok(sameJson(x.h.api.holdKeys(), {}) && sameJson(x.disk().holdKeys, stored), "... on KDE they count as not set and stay stored", JSON.stringify(x.disk()));
    ok((await x.call("hold-bind", "talk", "")).ok && !x.disk().holdKeys.talk, "... and can be removed");
    x.close();
  }
  // A single key written by hand or stored counts as before, also one the recorder refuses.
  {
    const keys = { dictate: "F5", talk: "F11", card: "F12" }, sent = { dictate: { name: "f5", cls: "function", label: "F5" }, talk: { name: "f11", cls: "function", label: "F11" }, card: { name: "f12", cls: "function", label: "F12" } };
    for (const [desk, o, main] of [
      ["sway", { classes: FULL }, {}],
      ["KDE", { classes: KDE_ON, st: { desktop: "kde", desktopKey: "kde" } }, { desktop: "KDE", sessionType: "wayland" }],
      ["GNOME", { classes: GN, confirm: true, usedNames: { dictate: "f5", talk: "f11", card: "f12" }, st: { desktop: "gnome", desktopKey: "gnome" } }, { desktop: "GNOME", sessionType: "wayland" }]
    ]) {
      for (const [label, seed] of [["in the .jsonc", { seedJsonc: JSON.stringify({ customShortcuts: { holdKeys: keys } }) }], ["stored", { seedJson: { customShortcuts: { holdKeys: keys } } }]]) {
        const x = await open({ ...o }, { ...main, ...seed }), n = await x.rows();
        ok(sameJson(x.h.api.holdKeys(), sent) && Object.entries(keys).every(([role, key]) => n[role].key === key && n[role].note === "Your own key. Apps do not get " + key + " while Quick write is on." && !n[role].error), desk + ", F5, F11 and F12 " + label + ": they count, with the same row as ever", JSON.stringify([x.h.api.holdKeys(), n.dictate.note]));
        x.close();
      }
    }
    const x = await open({ classes: FULL });
    for (const [role, key] of [["dictate", "F5"], ["talk", "F11"], ["card", "F12"]]) ok(/reserved/.test((await x.call("hold-bind", role, key)).error), "... the recorder still refuses " + key);
    x.close();
  }
  {
    // A layout that types the digit with Shift is known after a key press only.
    const x = await open({ classes: KDE_ON, st: { desktop: "kde", desktopKey: "kde" } }, { desktop: "KDE", sessionType: "wayland", seedJson: { customShortcuts: { holdKeys: { dictate: "Ctrl+1" } } } });
    ok(x.h.api.holdKeys().dictate.label === "Ctrl+1", "digit not typed yet: the stored key counts");
    const type = (key, code) => x.h.fireBeforeInput({ type: "keyDown", key, code, shift: false, control: false, alt: false, meta: false, modifiers: [] }), applied = () => x.q.calls.filter((c) => c === "apply").length;
    x.q.calls.length = 0;
    type("\u00e9", "Digit2");
    ok(applied() === 0, "a digit that no hold key uses: the helper is left alone");
    type("&", "Digit1");
    ok(!x.h.api.holdKeys().dictate && /types this digit with Shift/.test((await x.rows()).dictate.note) && applied() === 1, "... typed with Shift only: it counts as not set, and the helper gets the keys again", JSON.stringify(x.q.calls));
    type("&", "Digit1");
    ok(applied() === 1, "... once");
    await x.call("recording", true); x.q.calls.length = 0;
    type("1", "Digit1");
    ok(applied() === 0 && !x.q.calls.includes("pause false"), "another layout while a key is recorded: the pause is not ended", JSON.stringify(x.q.calls));
    await x.call("recording", false);
    ok(applied() === 1 && x.h.api.holdKeys().dictate.label === "Ctrl+1", "... the keys are sent when the recording is over", JSON.stringify(x.q.calls));
    x.close();
  }

  // Where the keys are not ours to change.
  for (const [label, o, main, want] of [
    ["X11", { classes: null, st: { wayland: false, provided: false } }, { sessionType: "x11", desktop: "XFCE", prefs: { sableOtterDictateHold: "right-shift" } }, ["anthropic", /^Anthropic's version runs here\. Change its keys in Settings > Desktop app > Quick write\.$/, "Right Shift"]],
    ["KDE, Anthropic's chosen", { classes: null, st: { provided: false, upstream: true, choice: true } }, { desktop: "KDE" }, ["anthropic", /switch to Claude Desktop Extra's version there\.$/, "Right Ctrl"]],
    ["an older helper", { classes: null }, {}, ["extra", /cannot use other keys/, "Right Ctrl"]],
    ["a helper that ended before it answered", { classes: null, st: { usable: null, offered: false, caps: null, reason: "wlroots-bridge ended (exit 1)" } }, {}, ["extra", /^The keys can be changed once Claude has looked at what this desktop can do\.$/, "Not known yet"]],
    ["a step to do first", { classes: null, st: { usable: false } }, {}, ["extra", /does not work here yet/, "Right Ctrl"]]
  ]) {
    const x = await open(o, main), s = (await x.call("hold-read")).holdKeys;
    ok(s.provider === want[0] && want[1].test(s.line) && s.rows.length === 3 && s.rows[0].key === want[2] && s.rows.every((y) => !y.editable), "read only, " + label, s.line);
    const b = await x.call("hold-bind", "dictate", "F8");
    ok(!b.ok && !x.disk() && !x.q.calls.includes("apply"), "... and main refuses a change", b.error);
    x.close();
  }
  {
    const x = await open({ classes: null, st: { wayland: false, provided: false } }, { sessionType: "x11", desktop: "XFCE", seedJson: { customShortcuts: { holdKeys: { dictate: "F8" }, bindings: { readAloud: { accelerator: "Ctrl+Alt+R", scope: "app" } } } } });
    const row = (await x.rows()).dictate, sent = () => x.q.calls.filter((c) => /^(ask|apply)/.test(c)).length;
    ok(row.key === "Right Ctrl" && !row.editable && row.canReset && /Your own key F8 is for Claude Desktop Extra's version and does not count here\.$/.test(row.note), "a key stored for other desktops is shown on X11", row.note);
    ok((await x.call("hold-bind", "dictate", "")).ok && !x.disk().holdKeys && x.disk().bindings.readAloud && !(await x.rows()).dictate.canReset && !sent(), "... and can be removed there, without a helper", JSON.stringify(x.disk()));
    writeFileSync(join(x.h.userData, "claude-desktop-extra.json"), JSON.stringify({ customShortcuts: { holdKeys: { dictate: "F8" }, bindings: { readAloud: { accelerator: "Ctrl+Alt+R", scope: "app" } } } }));
    const res = await x.call("reset");
    ok(res.ok && !x.disk() && res.said === "Cleared editable custom shortcuts" && !res.holdKeys.stored && !sent(), "Reset on X11 clears it too", JSON.stringify(x.disk()));
    x.close();
    // Nobody serves the desktop: no rows, but the reset is there and does what the line says.
    const y = await open({ classes: null, st: { provided: false } }, { seedJson: { customShortcuts: { holdKeys: { dictate: "F8" } } } }), s = (await y.call("hold-read")).holdKeys;
    ok(!s.rows.length && s.stored && /Your own keys for other desktops are kept\. Reset this page removes them\.$/.test(s.line) && (await y.call("reset")).ok && !y.disk(), "nobody serves the desktop: the stored keys are named and can be removed", s.line);
    y.close();
    // What is no key at all can be removed as well; what the .jsonc sets cannot.
    const z = await open({ classes: FULL }, { seedJsonc: '{ "customShortcuts": { "holdKeys": { "card": "F9" } } }', seedJson: { customShortcuts: { holdKeys: { dictate: "constructor", card: "F10" } } } });
    const bad = (await z.rows()).dictate;
    ok(bad.canReset && /"constructor" in the settings file is no key that can be held, so the default counts\./.test(bad.note) && (await z.call("hold-bind", "dictate", "")).ok && sameJson(z.disk(), { holdKeys: { card: "F10" } }) && !(await z.rows()).card.canReset, "a text that is no key is shown and can be removed; a locked row cannot", JSON.stringify([bad, z.disk()]));
    z.close();
  }
  {
    // The key of a mode that is Off counts again once it is on.
    const x = await open({ classes: FULL }, { prefs: { sableOtterDictateHold: "off" }, seedJson: { customShortcuts: { holdKeys: { dictate: "F8" } } } }), b = await x.call("hold-bind", "talk", "F8");
    ok(!b.ok && b.error === "F8 is your own key for Dictate, which is turned off now. Remove it there first.", "the own key of a mode that is Off is not given to another one", b.error);
    ok((await x.call("hold-bind", "dictate", "")).ok && (await x.call("hold-bind", "talk", "F8")).ok && sameJson(x.disk().holdKeys, { talk: "F8" }), "... until it is removed there");
    x.close();
  }
  {
    // The menus' keys cannot be held at all, and there is no step for it.
    const x = await open({ classes: { function: "taken" }, st: { desktop: "kde", desktopKey: "kde", usable: false }, detail: { card: { bound: false, refused: "KDE does not pass this key on" } } }, { desktop: "KDE", prefs: { sableOtterTalkHold: "off" }, seedJson: { customShortcuts: { holdKeys: { dictate: "LeftAlt" } } } }), s = (await x.call("hold-read")).holdKeys;
    ok(s.editable && /^Quick write is off until it has a key/.test(s.line) && s.rows[0].error === "Right Ctrl cannot be held on this desktop the way it is set up. Record a function key such as F8 here, that works." && /Your key Left Alt cannot be used here either\.$/.test(s.rows[0].note) && !s.rows[1].error && /^Right Alt cannot be held/.test(s.rows[2].error), "no modifier can be held: each row says so instead of showing a working default", JSON.stringify(s));
    x.close();
  }
  {
    // Ours serves and the helper has not answered: no menu key is named as the default.
    const x = await open({ classes: null, st: { desktop: "niri", usable: null, caps: null } }, { desktop: "niri", prefs: { sableOtterTalkHold: "off" }, seedJson: { customShortcuts: { holdKeys: { card: "F10" } } } }), s = (await x.call("hold-read")).holdKeys, n = Object.fromEntries(s.rows.map((y) => [y.id, y]));
    ok(["dictate", "card"].every((id) => n[id].key === "Not known yet" && !n[id].isDefault && !n[id].editable && !n[id].error && /The key is shown once Quick write has started\./.test(n[id].note)), "no answer yet: no key, no \"(default)\", a note, read only", JSON.stringify(s.rows));
    ok(n.talk.key === "Off" && !/shown once/.test(n.talk.note) && n.card.canReset && /Your own key F10 is stored/.test(n.card.note), "... a mode that is off says Off, and a stored key can still be removed", JSON.stringify([n.talk, n.card]));
    x.close();
    const y = await open({ classes: null, st: { desktop: "niri", provided: false, upstream: true, caps: null } }, { desktop: "GNOME" }), u = (await y.call("hold-read")).holdKeys;
    ok(u.provider === "anthropic" && u.rows[0].key === "Right Ctrl" && u.rows[0].isDefault && !/shown once/.test(u.rows[0].note), "Anthropic's version: its menus' keys, as before", JSON.stringify(u.rows[0]));
    y.close();
  }
  {
    // Our helper does not run: not the desktop's fault.
    const x = await open({ classes: null, st: { provided: false, helperBroken: true, desktop: "niri", caps: null } }, { desktop: "niri" }), s = (await x.call("hold-read")).holdKeys;
    ok(s.provider === "none" && !s.rows.length && s.line === "Quick write's helper could not be started, so there are no keys to set. Run claude-desktop --diagnose in a terminal to see why.", "the helper cannot run: the line says so and where to look", s.line);
    for (const [name, flag] of [["work", " --profile=work"], ["x; rm -rf ~", ""]]) {
      process.env.CLAUDE_PROFILE = name;
      const line = (await x.call("hold-read")).holdKeys.line;
      delete process.env.CLAUDE_PROFILE;
      ok(line === s.line.replace("--diagnose", "--diagnose" + flag), "... in the profile " + JSON.stringify(name), line);
    }
    const b = await x.call("hold-bind", "dictate", "F8");
    ok(!b.ok && b.error === s.line && !x.disk(), "... and main refuses a change with it", b.error);
    const note = async (h) => (await h.call("pref-read")).actions.find((a) => a.id === "cancelQuickWrite").note;
    ok(await note(x) === "Quick write's helper could not be started, so this action does nothing here.", "... and the Cancel Quick write row names the same cause", await note(x));
    x.close();
    const y = await open({ classes: null, st: { provided: false, helperBroken: true } }, { seedJson: { customShortcuts: { holdKeys: { dictate: "F8" } } } }), k = (await y.call("hold-read")).holdKeys;
    ok(k.stored && /to see why\. Your own keys are kept\. Reset this page removes them\.$/.test(k.line), "... with stored keys, which are kept", k.line);
    y.close();
  }
  const none = await open({ classes: null, st: { provided: false } });
  const ns = (await none.call("hold-read")).holdKeys;
  ok(ns.provider === "none" && !ns.rows.length && ns.line === "Quick write is not available on this desktop.", "nobody serves it: one line, no rows");
  ok((await none.call("pref-read")).actions.find((a) => a.id === "cancelQuickWrite").note === "Quick write is not available on this desktop, so this action does nothing here.", "... and the Cancel Quick write row keeps saying so");
  none.close();
  const off = await open({ classes: FULL, active: false }, { prefs: { sableOtterEnabled: false } });
  ok(/count once Dictate anywhere is on/.test((await off.call("hold-read")).holdKeys.line) && (await off.call("hold-bind", "dictate", "F8")).ok && off.disk().holdKeys.dictate === "F8", "Quick write off: editable, and it says when the keys count");
  off.close();
  {
    const h = loadMainHarness({ sessionType: "x11" }); await h.flush();
    const s = h.ipcHandlers["cdb-shortcuts:pref-read"](h.trustedEv());
    ok(s.ok && s.holdKeys === null && !(await h.ipcHandlers["cdb-shortcuts:hold-bind"](h.trustedEv(), "dictate", "F8")).ok, "without the adapter: no section, no change");
    h.restoreEnv();
  }

  // The adapter gave its helper up and the helper works again: nothing is bound.
  for (const [label, o, main] of [
    ["sway", { classes: FULL }, {}],
    ["GNOME", { classes: GN, confirm: true, st: { desktop: "gnome", desktopKey: "gnome", caps: { keys: "none" } } }, { desktop: "GNOME", sessionType: "wayland" }],
    ["before any answer", { classes: null, st: { usable: false, offered: true, caps: null } }, {}]
  ]) {
    const x = await open({ ...o, st: { ...o.st, failed: true, bound: [], reason: "wlroots-bridge failed 4 times (gave no answer)" } }, main), s = (await x.call("hold-read")).holdKeys;
    ok(s.line === "Quick write is off: wlroots-bridge failed 4 times (gave no answer). Turn Dictate anywhere off and on again, or restart Claude.", "given up, " + label + ": a line says so and what to do", s.line);
    ok(s.rows.length === 3 && s.rows.every((y) => !/Apps do not|is not set/.test(y.note + y.error)), "... and no row claims that apps do not get its key", JSON.stringify(s.rows));
    x.close();
  }

  // GNOME: the rows change first, Apply asks once for all.
  const g = await open({ classes: GN, confirm: true, usedNames: { ...GDEF }, st: { desktop: "gnome", desktopKey: "gnome" } }, { desktop: "GNOME", portalVersion: 1 });
  a = await g.call("hold-bind", "dictate", "F2"); await g.call("hold-bind", "talk", "Ctrl+Alt+D");
  let gs = (await g.call("hold-read")).holdKeys; r = Object.fromEntries(gs.rows.map((x) => [x.id, x]));
  ok(a.ok && gs.dirty && r.dictate.key === "F2" && r.dictate.draft && r.dictate.note === "Not applied yet." && r.talk.key === "Ctrl+Alt+D" && !r.card.draft && !g.disk() && !g.q.calls.some((c) => /^(ask|apply)/.test(c)), "GNOME: recorded keys wait, nothing is stored or asked");
  ok(/does not report when this key is released/.test((await g.call("hold-bind", "card", "RightCtrl")).error) && /already the key for Dictate/.test((await g.call("hold-bind", "card", "F2")).error), "... a lone modifier is refused, a waiting key counts as taken");
  ok((await g.call("hold-bind", "card", "F8")).ok && (await g.call("hold-bind", "card", "")).ok && !(await g.rows()).card.draft, "... the key a waiting change frees can be used; back to the default takes it back");
  g.q.calls.length = 0;
  a = g.call("hold-apply");
  ok(a.ok && a.holdKeys.asking && a.holdKeys.rows.every((x) => !x.editable) && sameJson(g.q.calls, ['ask {"dictate":"f2","talk":"ctrl+alt+d"}']) && !(await g.call("hold-apply")).ok && !(await g.call("hold-bind", "card", "F3")).ok, "Apply asks once for all changes; meanwhile nothing can be changed", JSON.stringify(g.q.calls));
  g.h.api.holdKeysChosen({ dictate: "f3", talk: "ctrl+alt+d", card: "f7" }, GDEF); g.q.usedNames = { dictate: "f3", talk: "ctrl+alt+d", card: "f7" }; g.q.answer("applied"); await new Promise((x) => setTimeout(x, 5));
  gs = (await g.call("hold-read")).holdKeys;
  ok(sameJson(g.disk(), { holdKeys: { dictate: "F3", talk: "Ctrl+Alt+D" } }) && !gs.dirty && !gs.asking && gs.message.text === "Done." && gs.rows[0].key === "F3", "confirmed: what GNOME has is stored, a default is no entry", JSON.stringify(g.disk()));
  ok(/press it again to stop/.test(gs.rows[1].note), "... a combination says how it works", gs.rows[1].note);
  await g.call("hold-bind", "dictate", "F2"); g.call("hold-apply"); g.q.answer("declined"); await new Promise((x) => setTimeout(x, 5));
  gs = (await g.call("hold-read")).holdKeys;
  ok(gs.message.text === "Nothing was changed." && gs.rows[0].key === "F3" && !gs.dirty && g.disk().holdKeys.dictate === "F3", "cancelled: back to the old keys");
  await g.call("hold-bind", "dictate", "F1"); g.call("hold-apply"); g.q.detail = { dictate: { code: "owned", wish: "f1", owner: "GNOME: Help", text: "F1 is taken by GNOME: Help" } }; g.q.answer("refused"); await new Promise((x) => setTimeout(x, 5));
  gs = (await g.call("hold-read")).holdKeys;
  ok(gs.rows[0].draft && gs.rows[0].error === "F1 is taken by GNOME: Help." && gs.dirty && gs.message.bad, "a key GNOME has: the row says so and can be changed", gs.rows[0].error);
  g.q.detail = {}; g.q.calls.length = 0; await g.call("reset");
  ok(sameJson(g.q.calls, ['ask {"dictate":"f8","talk":"f9"}']) && g.disk().holdKeys.dictate === "F3", "Reset asks GNOME for the defaults; the file changes when it agreed", JSON.stringify([g.q.calls, g.disk()]));
  g.close();
  const go = await open({ classes: GN, confirm: true, active: false, st: { desktop: "gnome", desktopKey: "gnome" } }, { desktop: "GNOME", portalVersion: 1, prefs: { sableOtterEnabled: false } });
  ok((await go.call("hold-bind", "dictate", "F2")).ok && go.disk().holdKeys.dictate === "F2" && !(await go.rows()).dictate.draft, "GNOME with Quick write off: stored, GNOME asks when it is turned on");
  go.close();
}

// --- a binding written by hand as plain text --------------------------------
section("Bindings written by hand as plain text survive a change in Settings");
{
  const run = async (bindings, ...calls) => {
    const h = loadMainHarness({ sessionType: "x11", desktop: "XFCE", seedJson: { customShortcuts: { bindings } } });
    await h.flush();
    const before = h.ipcHandlers["cdb-shortcuts:pref-read"](h.trustedEv());
    let res;
    for (const [ch, ...args] of calls) res = await h.ipcHandlers["cdb-shortcuts:" + ch](h.trustedEv(), ...args);
    const file = join(h.userData, "claude-desktop-extra.json");
    const stored = ((JSON.parse(readFileSync(file, "utf8")).customShortcuts) || {}).bindings || {};
    h.restoreEnv();
    return { res, before, stored };
  };
  const app = (accelerator) => ({ accelerator, scope: "app" });
  const two = { readAloud: "Ctrl+Alt+R", sendNow: "control+alt+s" };

  let x = await run(two, ["bind", "voiceMode", "Ctrl+Alt+V"]);
  ok(x.res.ok && sameJson(x.stored, { readAloud: app("Ctrl+Alt+R"), sendNow: app("Ctrl+Alt+S"), voiceMode: app("Ctrl+Alt+V") }),
     "two plain-text keys and a third bound in Settings: all three stay, as objects", JSON.stringify(x.stored));

  x = await run(two, ["scope", "readAloud", "global"]);
  ok(x.res.ok && sameJson(x.stored, { readAloud: { accelerator: "Ctrl+Alt+R", scope: "global" }, sendNow: app("Ctrl+Alt+S") }),
     "changing the scope of a plain-text key keeps the key", JSON.stringify(x.stored));

  x = await run(two, ["bind", "readAloud", ""]);
  ok(x.res.ok && sameJson(x.stored, { sendNow: app("Ctrl+Alt+S") }), "clearing a plain-text key removes only that one", JSON.stringify(x.stored));

  x = await run({ readAloud: "Ctrl+C", sendNow: "Ctrl+Alt+S" }, ["bind", "voiceMode", "Ctrl+Alt+V"]);
  ok(x.before.actions.find((a) => a.id === "readAloud").accelerator === "" &&
     sameJson(x.stored, { sendNow: app("Ctrl+Alt+S"), voiceMode: app("Ctrl+Alt+V") }),
     "text that is no key is ignored on read and dropped on a write", JSON.stringify(x.stored));

  x = await run({ cancelQuickWrite: "Ctrl+Alt+X" }, ["bind", "voiceMode", "Ctrl+Alt+V"]);
  ok(x.res.ok && sameJson(x.stored.cancelQuickWrite, { accelerator: "Ctrl+Alt+X", scope: "global" }),
     "a plain-text key of a Global-only action is stored as Global", JSON.stringify(x.stored));

  const own = { accelerator: "ctrl+alt+r", scope: "app", note: "mine" };
  x = await run({ readAloud: own }, ["bind", "voiceMode", "Ctrl+Alt+V"]);
  ok(x.res.ok && sameJson(x.stored.readAloud, own), "an object written by hand stays as it is", JSON.stringify(x.stored));
}

// --- 3c. The shared chat helper: in the page while the switch is on ---------
section("3c. the shared chat helper follows the switch");
{
  const ID = "custom-shortcuts";
  const starts = (h) => h.frameCalls.filter((c) => c.includes('k.apply("' + ID + '", {')).length;
  const stops = (h) => h.frameCalls.filter((c) => c.includes('k.apply("' + ID + '", null)')).length;
  const open = async (o) => { const h = loadMainHarness({ kit: true, ...o }); await h.flush(); return h; };
  let h = await open({ seedJson: { customShortcuts: { enabled: false } } });
  ok(h.frameCalls.length === 0, "switch off: no helper in the page");
  h.ipcHandlers["cdb-shortcuts:pref-set"](h.trustedEv(), true);
  ok(starts(h) === 1 && h.frameCalls[0].includes("__CDB_CHAT_PAGE_KIT_PAGE_SRC__"), "switched on: the helper goes into the open page, without a reload");
  h.ipcHandlers["cdb-shortcuts:pref-set"](h.trustedEv(), false);
  ok(stops(h) === 1, "switched off: it is told to stop");
  h.ipcHandlers["cdb-shortcuts:pref-set"](h.trustedEv(), true);
  writeFileSync(join(h.userData, "claude-desktop-extra.json"), "{}");
  await h.api._syncGlobalShortcuts();
  ok(starts(h) === 2 && stops(h) === 2, "a page reset takes the switch out of the file: it is told to stop as well");
  h.restoreEnv();
  h = await open({ seedJson: { customShortcuts: { enabled: true } }, seedJsonc: '{ "customShortcuts": { "bindings": { "readAloud": "Ctrl+Alt+R" } } }' });
  ok(starts(h) === 1, "a .jsonc with key bindings only does not switch it off: enabled comes from the .json");
  h.restoreEnv();
  h = await open({ seedJson: { customShortcuts: { enabled: true } }, seedJsonc: '{ "customShortcuts": { "enabled": false } }' });
  ok(h.frameCalls.length === 0, "enabled: false in the .jsonc wins");
  h.restoreEnv();
  // The page was loaded with the switch off; the file was then changed by hand.
  let asked = 0;
  h = await open({
    seedJson: { customShortcuts: { enabled: false } },
    answer: (code) => (code.includes("trigger(\"readAloud\"") ? (++asked === 1 ? { ok: false, reason: "page-helper-missing" } : { ok: true, action: "readAloud" }) : "installed")
  });
  writeFileSync(join(h.userData, "claude-desktop-extra.json"), JSON.stringify({ customShortcuts: { enabled: true } }));
  const res = await globalThis.__cdbCustomShortcuts.trigger("read-aloud", "socket");
  ok(res.ok && asked === 2 && starts(h) === 1 && h.execJsCalls[0].startsWith("(function(){return window.__cdbChat ?"), "read aloud on a page without the helper puts it in and asks once more");
  h.restoreEnv();
  h = await open({ seedJson: { customShortcuts: { enabled: true } } });
  h.execJsCalls.length = 0;
  await globalThis.__cdbCustomShortcuts.trigger("voice-mode", "socket");
  ok(!h.execJsCalls[0].includes("__cdbChat"), "the other actions do not depend on the helper");
  h.restoreEnv();
}

// --- 3d. Own messages, Export chat, Read replies aloud on/off -----------------
section("3d. the four actions for chats, main process");
{
  const NEW = [["prevOwnMessage", "prev-own-message"], ["nextOwnMessage", "next-own-message"], ["exportChat", "export-chat"], ["autoReadAloud", "auto-read-aloud"]];
  const bindings = { prevOwnMessage: "Alt+Up", nextOwnMessage: "Alt+Down", exportChat: "Ctrl+Alt+E", autoReadAloud: "Ctrl+Alt+R", readAloud: "Ctrl+Alt+L" };
  // What the page says about Anthropic's own jump keys (flag 2149681774). It was off in every
  // live run; "on" was never seen live.
  let flag = "off";
  const FLAG = (code) => code.includes("s.upstreamJumps()");
  let reply = (code) => (code.includes("s.notice") ? true : { ok: true, action: "x" });
  const h = loadMainHarness({ kit: true, seedJson: { customShortcuts: { enabled: true, bindings } }, answer: (code) => (FLAG(code) ? flag : reply(code)) });
  await h.flush();
  const asked = () => h.execJsCalls.splice(0).filter((c) => !FLAG(c));
  const settle = () => new Promise((r) => setTimeout(r, 10));
  const said = (list) => list.map((c) => /s\.notice\((".*?")\);\}\)\(\)$/.exec(c)).filter(Boolean).map((m) => JSON.parse(m[1]));
  const key = (k, more = {}) => ({ type: "keyDown", alt: true, key: k, code: k, ...more });

  const rows = h.ipcHandlers["cdb-shortcuts:pref-read"](h.trustedEv()).actions;
  ok(NEW.every(([id, slug]) => rows.some((a) => a.id === id && a.slug === slug && !a.globalOnly)), "the four rows with their command line names, in-app or Global");
  ok(NEW.every(([id]) => { const d = rows.find((a) => a.id === id).description; return d.split(/\s+/).length <= 25 && /^[^.]+\.$/.test(d); }), "each description is one sentence of at most 25 words");
  asked();
  ok(h.fireBeforeInput(key("ArrowUp")) && h.fireBeforeInput(key("ArrowDown")), "the in-app keys take Alt+Up and Alt+Down from the page, which would scroll by itself");
  await settle();
  let calls = asked();
  ok(calls.length === 2 && calls[0].includes('trigger("prevOwnMessage"') && calls[1].includes('trigger("nextOwnMessage"') && calls.every((c) => c.startsWith("(function(){return window.__cdbChat ?")), "... and ask the page to jump, with the shared helper");
  ok(h.fireBeforeInput(key("ArrowUp", { isAutoRepeat: true })) && h.fireBeforeInput(key("ArrowDown", { isAutoRepeat: true })), "a held jump key: the repeats are taken too");
  ok(!h.fireBeforeInput({ type: "keyDown", control: true, alt: true, key: "e", code: "KeyE", isAutoRepeat: true }) && !h.fireBeforeInput(key("ArrowUp", { isAutoRepeat: true, shift: true })), "... only for the jump keys and only for the bound combination");
  await settle(); ok(asked().length === 0, "... and jump no second time");

  reply = () => ({ ok: false, action: "prevOwnMessage", reason: "upstream-keys" });
  h.fireBeforeInput(key("ArrowUp")); await settle(); asked();
  ok(!h.fireBeforeInput(key("ArrowUp")) && !h.fireBeforeInput(key("ArrowDown")) && !h.fireBeforeInput(key("ArrowUp", { isAutoRepeat: true })), "a jump that finds Claude's own jump keys on lets the keys through from then on");
  await settle(); ok(asked().length === 0 && h.fireBeforeInput({ type: "keyDown", control: true, alt: true, key: "e", code: "KeyE" }), "... the other shortcuts go on");
  h.openPage(); await settle(); ok(h.fireBeforeInput(key("ArrowUp")), "... and a new document starts over");
  await settle(); asked();
  h.openPage(); await settle(); let late; reply = () => new Promise((f) => { late = f; });
  h.fireBeforeInput(key("ArrowUp")); const before = late; // the new page's scripts ask as well
  h.openPage(); before({ ok: false, reason: "upstream-keys" }); await settle();
  ok(h.fireBeforeInput(key("ArrowUp")), "an answer of the document before does not count for the new one");
  late({ ok: true }); await settle(); asked();
  reply = () => ({ ok: false, reason: "upstream-keys" });
  await h.api.trigger("read-aloud", "socket"); await h.api.trigger("export-chat", "socket"); await settle();
  ok(h.fireBeforeInput(key("ArrowUp")), "the same words from Read aloud or Export chat do not make the jump keys step aside");
  await settle(); h.openPage(); await settle(); asked();

  // Anthropic's keys: the page is asked before a press can be taken.
  {
    const up = key("ArrowUp"), down = key("ArrowDown"), questions = () => h.execJsCalls.filter(FLAG).length;
    h.execJsCalls.length = 0; flag = "on"; h.openPage(); await settle();
    ok(questions() === 1 && !h.fireBeforeInput(up) && !h.fireBeforeInput(down) && !h.fireBeforeInput(key("ArrowUp", { isAutoRepeat: true })) && !asked().some((c) => /trigger\("(?:prev|next)OwnMessage"/.test(c)), "Claude's own jump keys are on: the first press of a document is already left to them");
    flag = new Promise(() => {}); h.openPage(); await settle();
    ok(!h.fireBeforeInput(up), "while the page has not answered yet the key is left to it");
    let now; flag = new Promise((f) => { late = f; }); h.openPage(); await settle(); flag = new Promise((f) => { now = f; }); h.openPage(); await settle(); late("on"); await settle(); now("off"); await settle();
    ok(h.fireBeforeInput(up), "an answer of the document before does not count"); await settle();
    const real = globalThis.setTimeout, waits = []; // 24 s of asking, without waiting
    globalThis.setTimeout = (f, ms, ...a) => (ms >= 500 ? (waits.push(ms), real(f, 1, ...a)) : real(f, ms, ...a));
    let n = 0; flag = { toString: () => "off" }; h.execJsCalls.length = 0; h.openPage(); await new Promise((f) => real(f, 60));
    ok(questions() === 7 && waits.join() === "500,1000,1500,3000,6000,12000" && h.fireBeforeInput(up), "no answer at all: asked seven times in 24 s, then the key is ours: a lost flag does not switch the action off");
    await settle(); waits.length = 0; h.execJsCalls.length = 0; flag = Promise.reject(new Error("gone")); flag.catch(() => {}); h.openPage(); await new Promise((f) => real(f, 5)); flag = "on"; await new Promise((f) => real(f, 40));
    ok(waits.length >= 1 && !h.fireBeforeInput(up), "flags that come later than the page are found by a later question");
    globalThis.setTimeout = real;
    h.ipcHandlers["cdb-shortcuts:pref-set"](h.trustedEv(), true); await settle(); h.execJsCalls.length = 0; h.fireBeforeInput(up); await settle();
    ok(questions() === 0, "one answer per document");
    // On other keys nothing of Anthropic's is taken: the page answers and says why.
    await h.ipcHandlers["cdb-shortcuts:bind"](h.trustedEv(), "prevOwnMessage", "Ctrl+Alt+P"); await h.ipcHandlers["cdb-shortcuts:bind"](h.trustedEv(), "nextOwnMessage", ""); asked();
    ok(h.fireBeforeInput({ type: "keyDown", control: true, alt: true, key: "p", code: "KeyP" }) && !h.fireBeforeInput(up), "another key is taken also where Claude's own are on"); await settle();
    ok(asked().filter((c) => c.includes('trigger("prevOwnMessage"')).length === 1, "... and the page is asked to jump, which refuses with a notice");
    h.execJsCalls.length = 0; h.openPage(); await settle(); ok(questions() === 0, "without one of the two keys bound the page is not asked for its flags");
    flag = "on"; await h.ipcHandlers["cdb-shortcuts:bind"](h.trustedEv(), "prevOwnMessage", "Alt+Up"); await settle();
    ok(questions() === 1 && !h.fireBeforeInput(up), "bound while the page is open: asked at once");
    flag = "off"; await h.ipcHandlers["cdb-shortcuts:bind"](h.trustedEv(), "nextOwnMessage", "Alt+Down"); h.openPage(); await settle(); asked();
  }

  reply = (code) => (code.includes("s.notice") ? true : { ok: true, action: "x" });
  for (const [id, slug] of NEW.slice(0, 3)) {
    const r = await h.api.trigger(slug, "socket"); calls = asked();
    ok(r.ok && calls.length === 1 && calls[0].includes('trigger("' + id + '"') && calls[0].startsWith("(function(){return window.__cdbChat ?"), "socket: " + slug);
  }
  for (const [answer, want] of [[{ ok: false, reason: "no-chat", detail: "x" }, { ok: false, reason: "no-chat" }], [{ ok: false, reason: "made up\n" + "x".repeat(99) }, { ok: false, reason: "refused" }], [{ ok: true, result: "x" }, { ok: true }], [{ ok: "yes" }, { ok: false, reason: "refused" }], [null, { ok: false, reason: "refused" }]]) {
    reply = () => answer; const r = await h.api.trigger("export-chat", "socket");
    ok(sameJson(r, { ok: want.ok, action: "exportChat", ...(want.reason ? { reason: want.reason } : {}) }), "the page's answer " + JSON.stringify(answer).slice(0, 40) + ": only known words are passed on");
  }
  asked(); reply = () => ({ ok: true });
  const focused = h.winFocusCalls(); await h.api.trigger("export-chat", "socket"); await h.api.trigger("prev-own-message", "socket");
  ok(h.winFocusCalls() === focused + 1, "the export dialog brings the window to the front, a jump does not"); asked();
  let n = 0; reply = (code) => (code.includes('trigger("exportChat"') ? (++n === 1 ? { ok: false, reason: "page-helper-missing" } : { ok: true }) : "installed");
  h.frameCalls.length = 0; const again = await h.api.trigger("export-chat", "socket");
  ok(again.ok && n === 2 && h.frameCalls.length === 2, "a page without the helper gets it and is asked once more"); asked();

  // Read replies aloud: the switch is another feature's.
  reply = (code) => (code.includes("s.notice") ? true : "installed");
  let r = await h.api.trigger("auto-read-aloud", "socket");
  ok(!r.ok && r.reason === "not-available" && sameJson(said(asked()), ["Read replies aloud is not available"]), "auto read: without the feature it says so");
  let on = false, toggled = 0; globalThis.__cdbAutoReadToggle = () => { toggled++; on = !on; return Promise.resolve({ ok: true, on }); };
  r = await h.api.trigger("auto-read-aloud", "socket"); ok(r.ok && r.on === true && sameJson(said(asked()), ["Read replies aloud: on"]), "auto read: on, and the page says it");
  ok(h.fireBeforeInput({ type: "keyDown", control: true, alt: true, key: "r", code: "KeyR" }), "auto read: by in-app key"); await settle();
  ok(toggled === 2 && sameJson(said(asked()), ["Read replies aloud: off"]), "auto read: off again");
  for (const [answer, reason, text] of [[{ ok: false, reason: "locked" }, "locked", "is set in claude-desktop-extra.jsonc"], [{ ok: false, reason: "write" }, "write", "could not be changed"], [{ ok: true }, "failed", "could not be changed"], [undefined, "failed", "could not be changed"], [null, "failed", "could not be changed"]]) {
    globalThis.__cdbAutoReadToggle = () => (answer === null ? Promise.reject(new Error("disk")) : answer);
    r = await h.api.trigger("auto-read-aloud", "socket");
    ok(!r.ok && r.reason === reason && sameJson(said(asked()), ["Read replies aloud " + text]), "auto read: the answer " + (answer === null ? "of a rejected promise" : JSON.stringify(answer)));
  }
  for (const [what, f] of [["a reason that is no text", () => ({ ok: false, reason: { toString() { throw new Error("t"); } } })], ["a throwing getter", () => ({ get ok() { throw new Error("g"); } })], ["a thrown null", () => { throw null; }]]) {
    globalThis.__cdbAutoReadToggle = f; r = await h.api.trigger("auto-read-aloud", "socket").catch((e) => ({ rejected: String(e) }));
    ok(r.ok === false && r.reason === "failed" && sameJson(said(asked()), ["Read replies aloud could not be changed"]), "auto read: " + what + " is a refusal");
  }
  globalThis.__cdbAutoReadToggle = () => ({ ok: false, reason: "a\nb" + "x".repeat(900) }); r = await h.api.trigger("auto-read-aloud", "socket");
  ok(r.reason.startsWith("a b") && r.reason.length === 200, "auto read: a free reason is one cut line"); asked();
  let runs = 0, finish; globalThis.__cdbAutoReadToggle = () => { runs++; return new Promise((f) => { finish = f; }); };
  const both = [h.api.trigger("auto-read-aloud", "in-app"), h.api.trigger("auto-read-aloud", "in-app")]; await settle();
  const during = runs; finish({ ok: true, on: true }); const pair = await Promise.all(both);
  ok(during === 1 && runs === 1 && pair.every((x) => x.ok && x.on === true), "auto read: a second press while the switch is being made joins the first"); asked();
  const third = h.api.trigger("auto-read-aloud", "in-app"); await settle(); finish({ ok: true, on: false }); ok((await third).on === false && runs === 2, "... and the next press switches again"); asked();
  {
    const real = globalThis.setTimeout; let waited = 0; // 5 s of waiting, without waiting
    globalThis.setTimeout = (f, ms, ...a) => { if (ms === 5000) { waited++; return real(f, 20, ...a); } return real(f, ms, ...a); };
    globalThis.__cdbAutoReadToggle = () => new Promise(() => {}); r = await Promise.race([h.api.trigger("auto-read-aloud", "socket"), new Promise((f) => real(() => f({ reason: "never" }), 1500))]);
    globalThis.setTimeout = real;
    ok(!r.ok && r.reason === "timeout" && waited === 1 && sameJson(said(asked()), ["Read replies aloud did not answer. Try again."]), "auto read: a switch that never answers is given up after 5 s and said so");
    globalThis.__cdbAutoReadToggle = () => ({ ok: true, on: true }); r = await h.api.trigger("auto-read-aloud", "socket"); ok(r.ok, "... and the next press is a new one"); asked();
  }
  reply = () => Promise.reject(new Error("page gone")); r = await h.api.trigger("auto-read-aloud", "socket").catch((e) => ({ rejected: String(e) }));
  ok(r.ok === true && r.on === true, "auto read: a page that cannot show the notice does not undo the answer"); asked();
  let shown = 0; globalThis.__cdbAutoReadToggle = () => ({ ok: true, on: true });
  reply = (code) => (code.includes("s.notice") ? ++shown > 1 : "installed");
  r = await h.api.trigger("auto-read-aloud", "socket"); ok(r.ok && shown === 2 && asked().length === 3, "auto read: a page without our script gets it, then the notice");
  delete globalThis.__cdbAutoReadToggle;
  h.restoreEnv();
}

// --- 4. Headless Chromium DOM harness for js/custom_shortcuts_page.js -------
section("4. custom_shortcuts_page.js headless Chromium DOM scenarios");
const CHROMIUM = findChromium();
if (!CHROMIUM) {
  console.log("  SKIP: no chromium binary on PATH (page DOM suite skipped)");
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : SKIP_EXIT);
}

const pageJsSource = readFileSync(PAGE_JS_PATH, "utf8");
const kitJsSource = readFileSync(join(ROOT, "js", "chat_page_kit_page.js"), "utf8");
const pageTmp = tempDir("cdb-cs-page-");
writeFileSync(join(pageTmp, "custom_shortcuts_page.js"), pageJsSource, "utf8");

function buildScenarioHtml(scriptBody, script = "/custom_shortcuts_page.js") {
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Custom Shortcuts Test</title></head>
<body>
<div id="root"></div>
<script>
window.__recCalls = [];
window.__diagLines = [];
window.cdbExtra = {
  diag: function (s) { window.__diagLines.push(String(s)); },
  customShortcutsRecording: function (v) { window.__recCalls.push(v === true); return Promise.resolve({ ok: true }); }
};
</script>
<script src="/chat_page_kit_page.js"></script>
<script src="${script}"></script>
<script>
window.__testOut = null;
(async function () {
  const results = {};
  function tOk(c, name) { results[name] = !!c; }
  ${scriptBody}
  window.__testOut = results;
  const pre = document.createElement("pre");
  pre.id = "__out";
  pre.textContent = JSON.stringify(results);
  document.body.appendChild(pre);
})().catch(function (err) {
  const pre = document.createElement("pre");
  pre.id = "__out";
  pre.textContent = JSON.stringify({ __error: (err && err.stack) || String(err) });
  document.body.appendChild(pre);
});
</script>
</body>
</html>`;
}

let oldPageJsSource = "";
const server = http.createServer((req, res) => {
  if (req.url === "/extra_settings_page.js") {
    res.writeHead(200, { "Content-Type": "application/javascript" });
    res.end(readFileSync(join(ROOT, "js", "extra_settings_page.js")));
    return;
  }
  if (req.url === "/custom_shortcuts_page.js") {
    res.writeHead(200, { "Content-Type": "application/javascript" });
    res.end(pageJsSource);
    return;
  }
  if (req.url === "/custom_shortcuts_page_old.js") {
    res.writeHead(200, { "Content-Type": "application/javascript" });
    res.end(oldPageJsSource);
    return;
  }
  if (req.url === "/chat_page_kit_page.js") {
    res.writeHead(200, { "Content-Type": "application/javascript" });
    res.end(kitJsSource);
    return;
  }
  const f = join(pageTmp, req.url.replace(/^\/+/, ""));
  if (existsSync(f)) {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(readFileSync(f));
    return;
  }
  res.writeHead(404);
  res.end("not found");
});

await new Promise((r) => server.listen(0, "127.0.0.1", r));
const baseUrl = "http://127.0.0.1:" + server.address().port;

async function runChromeScenario(name, html, budgetMs = 2500) {
  const file = name + ".html";
  writeFileSync(join(pageTmp, file), html, "utf8");
  const args = [
    "--headless", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
    "--no-first-run", "--no-default-browser-check", "--disable-dev-shm-usage",
    "--disable-background-networking", "--disable-sync",
    "--disable-component-update", "--disable-default-apps",
    "--disable-client-side-phishing-detection", "--metrics-recording-only",
    "--window-size=1000,700", "--virtual-time-budget=" + budgetMs, "--dump-dom",
    baseUrl + "/" + file
  ];
  const dom = await new Promise((resolve, reject) => {
    const child = spawn(CHROMIUM, args, { stdio: ["ignore", "pipe", "ignore"] });
    const chunks = [];
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill("SIGKILL"); } catch {}
      reject(new Error("chromium timed out for scenario " + name));
    }, Math.max(budgetMs + 8000, 12000));
    child.stdout.on("data", (d) => chunks.push(d));
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const out = Buffer.concat(chunks).toString("utf8");
      if (code !== 0 && !out.includes('id="__out"')) {
        reject(new Error("chromium exited " + code + " for scenario " + name));
        return;
      }
      resolve(out);
    });
  });
  const m = /<pre id="__out">([\s\S]*?)<\/pre>/.exec(dom);
  if (!m) throw new Error("scenario " + name + " produced no #__out");
  return JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
}

try {
  // Preflight Chromium
  let chromeOk = false;
  try {
    const pf = await runChromeScenario("preflight", '<!doctype html><html><body><pre id="__out">{"pf":true}</pre></body></html>', 1200);
    chromeOk = !!pf.pf;
  } catch {}
  if (!chromeOk) {
    console.log("  SKIP: headless Chromium failed preflight here");
    server.close();
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : SKIP_EXIT);
  }

  // Scenario A: Read Aloud (hydrated completed, ignores streaming, toggles playing, deferred hydrate preserves focus)
  const resA = await runChromeScenario("read-aloud", buildScenarioHtml(`
    const root = document.getElementById("root");
    root.innerHTML = \`
      <textarea id="composer"></textarea>
      <div data-testid="assistant-message" data-is-streaming="false">
        <div data-cds="MessageActions">
          <button id="b1" data-testid="action-bar-read-aloud" data-state="idle">Read aloud</button>
        </div>
      </div>
      <div data-testid="assistant-message" data-is-streaming="true"></div>
    \`;
    let b1Clicks = 0;
    document.getElementById("b1").addEventListener("click", () => { b1Clicks++; document.getElementById("b1").setAttribute("data-state", "playing"); });
    const r1 = await window.__cdbCustomShortcuts.trigger("readAloud");
    tOk(r1.ok && b1Clicks === 1, "readAloud_skips_streaming_clicks_latest_completed");

    // Toggle active playing reply immediately
    const r2 = await window.__cdbCustomShortcuts.trigger("readAloud");
    tOk(r2.ok && r2.detail === "toggled-active:playing" && b1Clicks === 2, "readAloud_toggles_playing_button");

    // Deferred action bar hydration on newer sibling turn preserves focus on #composer
    // and never leaks upward to an older sibling turn's Read Aloud button.
    root.innerHTML = \`
      <textarea id="composer"></textarea>
      <div data-testid="assistant-message" data-is-streaming="false">
        <div data-cds="MessageActions">
          <button id="bOld" data-testid="action-bar-read-aloud" data-state="idle">Read aloud older</button>
        </div>
      </div>
      <div data-testid="assistant-message" data-is-streaming="false">
        <div id="defWrap" data-cds="MessageActions" data-deferred="true">
          <button id="sr" class="sr-only">Show message actions</button>
        </div>
      </div>
    \`;
    const comp = document.getElementById("composer");
    comp.focus();
    let oldClicks = 0, defClicks = 0;
    document.getElementById("bOld").addEventListener("click", () => { oldClicks++; });
    document.getElementById("sr").addEventListener("click", () => {
      document.getElementById("defWrap").innerHTML = '<button id="b2" data-testid="action-bar-read-aloud" data-state="idle">Read aloud</button>';
      document.getElementById("b2").addEventListener("click", () => { defClicks++; });
    });
    const r3 = await window.__cdbCustomShortcuts.trigger("readAloud");
    tOk(r3.ok && r3.detail === "clicked-after-hydrate" && oldClicks === 0 && defClicks === 1 && document.activeElement === comp,
        "readAloud_hydrates_deferred_preserving_focus_no_sibling_leak");
  `), 2500);
  ok(!resA.__error, "Read Aloud headless scenarios ran without error");
  for (const [k, v] of Object.entries(resA)) {
    if (k !== "__error") ok(v === true, "Read Aloud: " + k);
  }

  // Scenario A2: Code tab (epitaxy) - upstream portals the NEWEST turn's message
  // actions out of its assistant-message into [data-testid="transcript-tail-actions"]
  // below the transcript rows, after any turn box / approval / question card in the
  // tail (issue #359). DOM mirrors the live 6.28899.6 Code tab skeleton.
  const resA2 = await runChromeScenario("read-aloud-code-tail", buildScenarioHtml(`
    const root = document.getElementById("root");
    const CARD = '<div data-inline-approval-slot><div data-turn-box><div data-turn-next><p>recap</p>' +
      '<span data-turn-dismiss><button aria-label="Dismiss"></button></span><p>Turn on Auto-fix?</p>' +
      '<div role="group" aria-label="Suggested next actions" data-approval-card-root>' +
      '<button aria-keyshortcuts="Control+Enter">Yes, Auto-fix</button><button>No, I will watch</button></div></div></div></div>';
    function codeTab(opts) {
      root.innerHTML = \`
        <textarea id="composer"></textarea>
        <div data-testid="epitaxy-virtual-transcript"><div role="feed" aria-label="Chat messages">
          <div data-testid="transcript-sizer">
            <div data-testid="transcript-rows">
              <div data-testid="transcript-row" data-perf-row="assistant"><div role="article"><div data-transcript-row>
                <div data-cds="AssistantMessage" data-testid="assistant-message" data-turn-key="msg_old" data-is-streaming="false">
                  <h3>Claude responded</h3><div>older reply</div>
                  <div><div data-cds="MessageActions" data-testid="message-actions">
                    <button aria-label="Copy"></button>
                    <button id="raOld" data-testid="epitaxy-read-aloud" aria-label="Read aloud"></button>
                  </div></div>
                </div></div></div></div>
              <div data-testid="transcript-row" data-perf-row="assistant" data-last-message="true"><div role="article"><div data-transcript-row>
                <div data-cds="AssistantMessage" data-testid="assistant-message" data-turn-key="\${opts.newKey === undefined ? "msg_new" : opts.newKey}" data-is-streaming="\${opts.streaming ? "true" : "false"}">
                  <h3>Claude responded</h3><div>newest reply</div>
                </div></div></div></div>
            </div>
            <div data-testid="transcript-after-rows"><div data-transcript-tail>
              <div data-testid="transcript-trailing-slot" data-transcript-cards>\${opts.trailing || ""}</div>
              <div><div id="tailTurn" data-transcript-tail-turn>
                <div data-testid="transcript-tail-slot">\${opts.card ? CARD : ""}</div>
                <div data-testid="transcript-tail-actions" data-transcript-last-row-controls>
                  <div data-cds="AssistantMessage"><div>\${opts.actions}</div></div>
                </div>
              </div></div>
            </div></div>
          </div>
        </div></div>\`;
    }
    const BAR = '<div data-cds="MessageActions" data-testid="message-actions"><button aria-label="Copy"></button>' +
      '<button id="raNew" data-testid="epitaxy-read-aloud" aria-label="Read aloud"></button></div>';
    // Fake React fibers mirroring the live 6.28899.6 tree: Copy -> ... -> turn renderer {turn:{key}};
    // Read Aloud -> SpeakAction {playing,label} -> {messageUuid: entryId, text} -> {turn:{key}}.
    // opts.stale: the button's chain keeps a stale SpeakAction; only its alternate tracks the DOM.
    function wireNew(opts) {
      const b = document.getElementById("raNew");
      const copy = b.parentElement.querySelector('[aria-label="Copy"]');
      const speak = { memoizedProps: { playing: false, label: "Read aloud" }, alternate: null };
      if (opts && opts.stale) speak.alternate = { memoizedProps: { playing: false, label: "Read aloud" } };
      if (opts) {
        const turnR = { memoizedProps: { turn: { key: opts.turnKey } }, return: null };
        const wrap = { memoizedProps: { messageUuid: opts.entryId, text: () => "x" }, return: turnR };
        speak.return = wrap;
        b.__reactFiber$test = { memoizedProps: { "aria-label": "Read aloud" }, return: speak };
        if (copy) copy.__reactFiber$test = { memoizedProps: { "aria-label": "Copy" }, return: { memoizedProps: { onClick: () => {} }, return: turnR } };
      }
      let clicks = 0;
      b.addEventListener("click", () => {
        clicks++;
        const playing = b.getAttribute("aria-label") !== "Pause";
        const label = playing ? "Pause" : "Resume";
        b.setAttribute("aria-label", label);
        if (opts && opts.stale) speak.alternate.memoizedProps = { playing: playing, label: label };
        else speak.memoizedProps = { playing: playing, label: label };
      });
      return () => clicks;
    }
    const OWN = { turnKey: "msg_new", entryId: "msg_new" };
    function wireOld() {
      let c = 0;
      document.getElementById("raOld").addEventListener("click", () => { c++; });
      return () => c;
    }

    // 1. Tail outlet without a card (every Code tab reply).
    codeTab({ actions: BAR });
    let nNew = wireNew(OWN), nOld = wireOld();
    const r1 = await window.__cdbCustomShortcuts.trigger("readAloud");
    tOk(r1.ok && /^clicked:/.test(r1.detail) && nNew() === 1 && nOld() === 0, "code_tail_outlet_without_card_clicks_newest");

    // 2. Same with the Auto-fix turn box (issue #359 screenshot) and an approval card in the trailing slot.
    codeTab({ actions: BAR, card: true, trailing: '<div data-inline-approval-slot><div data-approval-cluster-host></div></div>' });
    nNew = wireNew(OWN); nOld = wireOld();
    const r2 = await window.__cdbCustomShortcuts.trigger("readAloud");
    tOk(r2.ok && nNew() === 1 && nOld() === 0, "code_tail_outlet_with_turn_box_card_clicks_newest");

    // 3. Second press toggles the playing Code tab button (no data-state; fiber playing + label).
    const st = window.__cdbCustomShortcuts.state();
    const r3 = await window.__cdbCustomShortcuts.trigger("readAloud");
    tOk(st.readAloudPlaying === 1 && r3.ok && r3.detail === "toggled-active:playing" && nNew() === 2 && nOld() === 0,
        "code_tail_outlet_second_press_toggles_playing");

    // 4. No sibling leak: tail outlet owned by another turn (fiber key mismatch) is never clicked,
    //    and the older inline button is never used for the newest reply.
    codeTab({ actions: BAR, card: true });
    nNew = wireNew({ turnKey: "msg_someone_else", entryId: "entry_someone_else" }); nOld = wireOld();
    const r4 = await window.__cdbCustomShortcuts.trigger("readAloud");
    tOk(!r4.ok && r4.reason === "missing-button" && nNew() === 0 && nOld() === 0, "code_tail_outlet_foreign_owner_never_leaks");

    // 5. Without fiber data the outlet belongs to the newest assistant-message only.
    codeTab({ actions: BAR, card: true });
    nNew = wireNew(null); nOld = wireOld();
    const r5 = await window.__cdbCustomShortcuts.trigger("readAloud");
    tOk(r5.ok && nNew() === 1 && nOld() === 0, "code_tail_outlet_dom_rule_newest_only");

    // 6. Streaming newest reply with an empty outlet keeps the streaming rule: falls back to the
    //    latest COMPLETED reply (the older one, whose actions are inline again).
    codeTab({ actions: "", streaming: true });
    nOld = wireOld();
    const r6 = await window.__cdbCustomShortcuts.trigger("readAloud");
    tOk(r6.ok && nOld() === 1, "code_tail_outlet_streaming_rule_kept");

    // 7. Deferred actions inside the outlet hydrate (pointerenter on the tail turn) preserving focus.
    codeTab({ card: true, actions: '<div id="defTail" data-cds="MessageActions" data-testid="message-actions" data-deferred="true"><button id="srT" class="sr-only">Show message actions</button></div>' });
    nOld = wireOld();
    const comp = document.getElementById("composer");
    comp.focus();
    let tailEnter = 0, defClicks = 0;
    document.getElementById("tailTurn").addEventListener("pointerenter", () => { tailEnter++; });
    const srT = document.getElementById("srT");
    srT.__reactFiber$test = { memoizedProps: {}, return: { memoizedProps: { turn: { key: "msg_new" } }, return: null } };
    srT.addEventListener("click", () => {
      document.getElementById("defTail").removeAttribute("data-deferred");
      document.getElementById("defTail").innerHTML = '<button id="raH" data-testid="epitaxy-read-aloud" aria-label="Read aloud"></button>';
      document.getElementById("raH").addEventListener("click", () => { defClicks++; });
    });
    const r7 = await window.__cdbCustomShortcuts.trigger("readAloud");
    tOk(r7.ok && r7.detail === "clicked-after-hydrate" && defClicks === 1 && nOld() === 0 && tailEnter >= 1 &&
        document.activeElement === comp, "code_tail_outlet_deferred_hydrates_no_leak");

    // 8. Ownership by turn.key when the Read Aloud wrapper's messageUuid (entry id) differs.
    codeTab({ actions: BAR, card: true });
    nNew = wireNew({ turnKey: "msg_new", entryId: "entry_1" }); nOld = wireOld();
    const r8 = await window.__cdbCustomShortcuts.trigger("readAloud");
    tOk(r8.ok && nNew() === 1 && nOld() === 0, "code_tail_outlet_owned_by_turn_key_when_entry_id_differs");

    // 9. Both fiber keys foreign -> never clicked.
    codeTab({ actions: BAR, card: true });
    nNew = wireNew({ turnKey: "msg_x", entryId: "entry_x" }); nOld = wireOld();
    const r9 = await window.__cdbCustomShortcuts.trigger("readAloud");
    tOk(!r9.ok && r9.reason === "missing-button" && nNew() === 0 && nOld() === 0, "code_tail_outlet_both_keys_foreign_never_clicked");

    // 10. Known fiber owner but the reply has no data-turn-key -> refuse, no position fallback.
    codeTab({ actions: BAR, newKey: "" });
    nNew = wireNew(OWN); nOld = wireOld();
    const r10 = await window.__cdbCustomShortcuts.trigger("readAloud");
    tOk(!r10.ok && r10.reason === "missing-button" && nNew() === 0 && nOld() === 0, "code_tail_outlet_known_owner_without_turn_key_refuses");

    // 11. Stale current fiber: only the alternate carries {playing:true, label:"Pause"} -> second press toggles.
    codeTab({ actions: BAR });
    nNew = wireNew({ turnKey: "msg_new", entryId: "msg_new", stale: true }); nOld = wireOld();
    const r11a = await window.__cdbCustomShortcuts.trigger("readAloud");
    const r11b = await window.__cdbCustomShortcuts.trigger("readAloud");
    tOk(r11a.ok && r11b.ok && r11b.detail === "toggled-active:playing" && nNew() === 2 && nOld() === 0,
        "code_read_aloud_state_from_alternate_fiber");

    // 12. A general action bar whose fiber has {messageUuid, text: fn, onFork} but no Read Aloud is not a match.
    root.innerHTML = '<div data-testid="assistant-message" data-turn-key="m1" data-is-streaming="false">' +
      '<div data-cds="MessageActions" data-testid="message-actions"><button id="cp" aria-label="Copy"></button>' +
      '<button id="fk" aria-label="Fork from here"></button></div></div>';
    let cpClicks = 0, fkClicks = 0;
    const barFiber = { memoizedProps: { messageUuid: "m1", text: () => "x", onFork: () => {} }, return: null };
    document.getElementById("cp").__reactFiber$test = { memoizedProps: {}, return: barFiber };
    document.getElementById("fk").__reactFiber$test = { memoizedProps: {}, return: barFiber };
    document.getElementById("cp").addEventListener("click", () => { cpClicks++; });
    document.getElementById("fk").addEventListener("click", () => { fkClicks++; });
    const r12 = await window.__cdbCustomShortcuts.trigger("readAloud");
    tOk(!r12.ok && r12.reason === "missing-button" && cpClicks === 0 && fkClicks === 0,
        "read_aloud_fiber_fallback_ignores_general_action_bar");

    // 13. Streaming is per turn: a 2-row streaming turn (only its first row carries data-is-streaming)
    //     after a completed reply -> the completed reply is read, nothing of the streaming turn is clicked.
    const LIVE = '<div data-testid="assistant-message" data-turn-key="msg_live" data-is-streaming="true"><div>item 1</div></div>' +
      '<div data-testid="assistant-message" data-turn-key="msg_live"><div>item 2</div>' +
      '<div data-cds="MessageActions"><button id="liveCopy" aria-label="Copy"></button></div></div>';
    root.innerHTML = '<div data-testid="epitaxy-virtual-transcript"><div role="feed">' +
      '<div data-testid="assistant-message" data-turn-key="msg_old" data-is-streaming="false">' +
      '<div data-cds="MessageActions" data-testid="message-actions"><button id="raOld2" data-testid="epitaxy-read-aloud" aria-label="Read aloud"></button></div></div>' +
      LIVE + '<div data-testid="transcript-tail-actions" data-transcript-last-row-controls></div></div></div>';
    let old2 = 0, liveCopy = 0;
    document.getElementById("raOld2").addEventListener("click", () => { old2++; });
    document.getElementById("liveCopy").addEventListener("click", () => { liveCopy++; });
    const r13 = await window.__cdbCustomShortcuts.trigger("readAloud");
    tOk(r13.ok && old2 === 1 && liveCopy === 0, "streaming_multi_row_turn_falls_back_to_previous_reply");

    // 14. Only the streaming multi-row turn -> "Wait for Claude to finish responding".
    root.innerHTML = '<div data-testid="epitaxy-virtual-transcript"><div role="feed">' + LIVE + '</div></div>';
    liveCopy = 0;
    document.getElementById("liveCopy").addEventListener("click", () => { liveCopy++; });
    const r14 = await window.__cdbCustomShortcuts.trigger("readAloud");
    tOk(!r14.ok && r14.reason === "streaming" && liveCopy === 0, "streaming_multi_row_turn_only_waits");
  `), 15000); // a control that never comes is waited for (1.2 s each)
  ok(!resA2.__error, "Read Aloud Code tab scenarios ran without error", resA2.__error);
  for (const [k, v] of Object.entries(resA2)) {
    if (k !== "__error") ok(v === true, "Read Aloud (Code tab): " + k);
  }

  // Scenario A3: every state the Read aloud shortcut can meet, and what the script before
  // the shared helper (master 59d84736) answered. "was" is recorded from a run of that
  // script on these same pages: CDB_OLD_SHORTCUTS_PAGE=<its file> repeats the run. A row
  // that differs says why. An answer is "ok | detail or reason | what was clicked | notice".
  // Shapes: baseline/CHAT_FEATURES_ANCHORS.md. A click moves a control on as upstream's
  // player does; a control refused by a voice call only counts the click.
  const DEFECT_WRITING = "defect: a reply that is being written was read";
  const DEFECT_CALL = "defect: success reported during a voice call";
  const STATES = [
    { name: "Chat, newest idle",
      page: "root.innerHTML = feed(row(\"a\", \"false\", chat(\"a\", \"idle\")))",
      was: "ok | clicked:playing | a | -" },
    { name: "Chat, playing",
      page: "root.innerHTML = feed(row(\"a\", \"false\", chat(\"a\", \"playing\")) + row(\"b\", \"false\", chat(\"b\", \"idle\")))",
      was: "ok | toggled-active:playing | a | -" },
    { name: "Chat, loading",
      page: "root.innerHTML = feed(row(\"a\", \"false\", chat(\"a\", \"loading\")))",
      was: "ok | toggled-active:loading | a | -" },
    { name: "Chat, paused",
      page: "root.innerHTML = feed(row(\"a\", \"false\", chat(\"a\", \"paused\")))",
      was: "ok | clicked:playing | a | -" },
    { name: "Chat, classic: the only reply is being written and shows its button",
      page: "root.innerHTML = feed(row(\"a\", \"true\", chat(\"a\", \"idle\")))",
      was: "ok | clicked:playing | a | -", now: "no | streaming | - | Wait for Claude to finish responding", why: DEFECT_WRITING },
    { name: "Chat, classic: a reply is being written after a finished one",
      page: "root.innerHTML = feed(row(\"a\", \"false\", chat(\"a\", \"idle\")) + row(\"b\", \"true\", chat(\"b\", \"idle\")))",
      was: "ok | clicked:playing | b | -", now: "ok | clicked:playing | a | -", why: DEFECT_WRITING },
    { name: "Chat, classic: nothing written yet (data-busy only)",
      page: "root.innerHTML = feed(row(\"a\", \"false\", chat(\"a\", \"idle\")) + row(\"b\", null, chat(\"b\", \"idle\"))); root.querySelector('[data-turn-key=\"b\"]').setAttribute(\"data-busy\", \"\")",
      was: "ok | clicked:playing | b | -", now: "ok | clicked:playing | a | -", why: DEFECT_WRITING },
    { name: "Chat, hub: a reply is being written after a finished one",
      page: "root.innerHTML = feed(row(\"a\", \"false\", chat(\"a\", \"idle\")) + row(\"b\", \"true\"))",
      was: "ok | clicked:playing | a | -" },
    { name: "Chat, hub: the only reply is being written",
      page: "root.innerHTML = feed(row(\"a\", \"true\"))",
      was: "no | streaming | - | Wait for Claude to finish responding" },
    { name: "Chat, voice call",
      page: "root.innerHTML = feed(row(\"a\", \"false\", chat(\"a\", \"idle\", 'aria-disabled=\"true\"')))",
      was: "ok | clicked:idle | a | -", now: "no | voice-call | - | Read Aloud is not available during a voice call", why: DEFECT_CALL },
    { name: "Chat, no reply",
      page: "root.innerHTML = feed(\"\")",
      was: "no | no-message | - | No Claude reply to read aloud in this view" },
    { name: "Chat, older row: placeholder that a hover draws",
      page: "root.innerHTML = feed(row(\"a\", \"false\", chat(\"a\", \"\")) + row(\"b\", \"true\")); at(\"a\").addEventListener(\"pointerover\", () => later(200, () => { at(\"a\").outerHTML = chat(\"a2\", \"idle\"); }))",
      was: "ok | clicked:idle | a | -", now: "ok | clicked:playing | a2 | -", why: "decided: a placeholder is woken, not pressed" },
    { name: "Chat, older row: placeholder that stays",
      page: "root.innerHTML = feed(row(\"a\", \"false\", chat(\"a\", \"\")) + row(\"b\", \"true\"))",
      was: "ok | clicked:idle | a | -", now: "no | missing-button | - | Read Aloud is not available on this message", why: "decided: a placeholder is woken, not pressed" },
    { name: "Chat, newest: the state comes 0.8 s late",
      page: "root.innerHTML = feed(row(\"a\", \"false\", chat(\"a\", \"\"))); later(800, () => { at(\"a\").removeAttribute(\"data-press-renders-now\"); at(\"a\").dataset.state = \"idle\"; })",
      was: "ok | clicked:idle | a | -", now: "ok | clicked:playing | a | -", why: "decided: waits for the real control" },
    { name: "Chat, newest: the control comes 0.8 s late",
      page: "root.innerHTML = feed(row(\"a\", \"false\")); later(800, () => { root.querySelector(\"[data-turn-key]\").insertAdjacentHTML(\"beforeend\", chat(\"a\", \"idle\")); })",
      was: "no | missing-button | - | Read Aloud is not available on this message", now: "ok | clicked:playing | a | -", why: "decided: waits for the real control" },
    { name: "Chat, no control at all",
      page: "root.innerHTML = feed(row(\"a\", \"false\"))",
      was: "no | missing-button | - | Read Aloud is not available on this message" },
    { name: "Chat, disabled control",
      page: "root.innerHTML = feed(row(\"a\", \"false\", chat(\"a\", \"idle\", \"disabled\")))",
      was: "no | missing-button | - | Read Aloud is not available on this message" },
    { name: "Chat, deferred action bar",
      page: "root.innerHTML = feed(row(\"a\", \"false\")); root.querySelector(\"[data-turn-key]\").insertAdjacentHTML(\"beforeend\", '<div data-cds=\"MessageActions\" data-deferred=\"\"><button id=\"standin\" class=\"sr-only\">s</button></div>')",
      was: "ok | clicked-after-hydrate | standin+late | -" },
    { name: "Chat, upstream does not start (limit, offline)",
      page: "root.innerHTML = feed(row(\"a\", \"false\", chat(\"a\", \"idle\"))); at(\"a\").addEventListener(\"click\", (e) => { clicks.push(\"a\"); e.stopPropagation(); })",
      was: "ok | clicked:idle | a | -" },
    { name: "Chat, renamed test id, English label",
      page: "root.innerHTML = feed(row(\"a\", \"false\", '<button id=\"x\" aria-label=\"Read aloud\">r</button>'))",
      was: "ok | clicked:idle | x | -", now: "no | missing-button | - | Read Aloud is not available on this message", why: "decided: no guess by an English label" },
    { name: "Chat, renamed test id, a Stop button in the bar",
      page: "root.innerHTML = feed(row(\"a\", \"false\", '<button id=\"x\" aria-label=\"Stop\">s</button>'))",
      was: "ok | clicked:idle | x | -", now: "no | missing-button | - | Read Aloud is not available on this message", why: "decided: no guess by an English label" },
    { name: "Code, turn end", path: "/epitaxy/local_1",
      page: "root.innerHTML = tab(row(\"m\", \"false\") + row(\"m\", null), code(\"m\", \"idle\"))",
      was: "ok | clicked:playing | m | -" },
    { name: "Code, playing", path: "/epitaxy/local_1",
      page: "root.innerHTML = tab(row(\"m\", \"false\") + row(\"m\", null), code(\"m\", \"playing\"))",
      was: "ok | toggled-active:playing | m | -" },
    { name: "Code, paused", path: "/epitaxy/local_1",
      page: "root.innerHTML = tab(row(\"m\", \"false\"), code(\"m\", \"paused\"))",
      was: "ok | clicked:playing | m | -" },
    { name: "Code, between two tool calls, a finished turn before", path: "/epitaxy/local_1",
      page: "root.innerHTML = tab(row(\"m\", \"false\", code(\"m\", \"idle\")) + row(\"n\", \"false\") + row(\"n\", null), \"\")",
      was: "no | missing-button | - | Read Aloud is not available on this message", now: "ok | clicked:playing | m | -", why: "decided: the newest finished reply" },
    { name: "Code, between two tool calls, the first turn", path: "/epitaxy/local_1",
      page: "root.innerHTML = tab(row(\"n\", \"false\") + row(\"n\", null), \"\")",
      was: "no | missing-button | - | Read Aloud is not available on this message", now: "no | streaming | - | Wait for Claude to finish responding", why: "decided: the newest finished reply" },
    { name: "Code, a message is being written, a finished turn before", path: "/epitaxy/local_1",
      page: "root.innerHTML = tab(row(\"m\", \"false\", code(\"m\", \"idle\")) + row(\"n\", \"true\") + row(\"n\", null), \"\")",
      was: "ok | clicked:playing | m | -" },
    { name: "Code, voice call", path: "/epitaxy/local_1",
      page: "root.innerHTML = tab(row(\"m\", \"false\"), code(\"m\", \"idle\", 'aria-disabled=\"true\"'))",
      was: "ok | clicked:idle | m | -", now: "no | voice-call | - | Read Aloud is not available during a voice call", why: DEFECT_CALL },
    { name: "Code, another language, component props not found", path: "/epitaxy/local_1",
      page: "root.innerHTML = tab(row(\"m\", \"false\"), code(\"m\", \"idle\").replace(\"Read aloud\", \"Vorlesen\"))",
      was: "ok | clicked:idle | m | -", now: "ok | clicked:unknown | m | -", why: "the state is not known: pressed because the user asked, and said so" },
    { name: "Code, scrolled up: the outlet is known to hold the newest reply", path: "/epitaxy/local_1",
      page: "root.innerHTML = away(row(\"old\", \"false\", code(\"old\", \"idle\")), code(\"tail\", \"idle\")); turnOn(\"tail\", { isTurnTail: true, isLast: true })",
      was: "ok | clicked:playing | old | -", now: "ok | clicked:playing | tail | -", why: "decided: the latest reply's own control, never an older one's" },
    { name: "Code, scrolled up: the outlet does not tell", path: "/epitaxy/local_1",
      page: "root.innerHTML = away(row(\"old\", \"false\", code(\"old\", \"idle\")), code(\"tail\", \"idle\")); turnOn(\"tail\", {})",
      was: "ok | clicked:playing | old | -", now: "no | newest-not-drawn | - | Scroll down to the latest reply first", why: "decided: an older reply is not read in its place" },
    { name: "Code, scrolled up while a turn runs", path: "/epitaxy/local_1",
      page: "root.innerHTML = away(row(\"old\", \"false\", code(\"old\", \"idle\")), \"\")",
      was: "ok | clicked:playing | old | -", now: "no | newest-not-drawn | - | Scroll down to the latest reply first", why: "decided: an older reply is not read in its place" },
    { name: "Code, turn end, the actions are not drawn yet", path: "/epitaxy/local_1",
      page: "root.innerHTML = tab(row(\"m\", \"false\"), '<div data-message-actions=\"\"><button id=\"standin\" class=\"sr-only\">s</button></div>')",
      was: "no | missing-button | - | Read Aloud is not available on this message", now: "ok | clicked-after-hydrate | standin+late | -", why: "decided: what stands in for the actions is woken" },
    { name: "Code, scrolled up: no reply drawn, the outlet does not tell", path: "/epitaxy/local_1",
      page: "root.innerHTML = tab('<div data-testid=\"transcript-row\"><div data-testid=\"user-message\">q</div></div>', code(\"tail\", \"idle\"))",
      was: "no | no-message | - | No Claude reply to read aloud in this view", now: "no | newest-not-drawn | - | Scroll down to the latest reply first", why: "the control below the list shows that there is a reply" },
    { name: "Code, one reply: my own message has a stand-in too", path: "/epitaxy/local_1",
      page: "root.innerHTML = tab('<div data-testid=\"transcript-row\"><div data-testid=\"user-message\">q</div><div data-message-actions=\"\"><button id=\"mine\" class=\"sr-only\">s</button></div></div>' + row(\"m\", \"false\"), '<div data-message-actions=\"\"><button id=\"standin\" class=\"sr-only\">s</button></div>')",
      was: "no | missing-button | - | Read Aloud is not available on this message", now: "ok | clicked-after-hydrate | standin+late | -", why: "decided: what stands in for the reply's actions is woken, never my own message's" },
    { name: "Chat, one reply: my own message has a deferred bar", page: "root.innerHTML = feed('<div><div data-testid=\"transcript-row\"><div data-testid=\"user-message\">q</div><div data-cds=\"MessageActions\" data-deferred=\"\"><button id=\"mine\" class=\"sr-only\">s</button></div></div>' + row(\"a\", \"false\") + '</div>')",
      was: "no | missing-button | - | Read Aloud is not available on this message" },
    { name: "a page behind another tab plays", path: "/epitaxy/local_1",
      page: "root.innerHTML = tab(row(\"m\", \"false\"), code(\"m\", \"idle\")) + '<div style=\"display:none\">' + feed(row(\"h\", \"false\", chat(\"h\", \"playing\"))) + \"</div>\"",
      was: "ok | toggled-active:playing | h | -" },
    { name: "a page behind another tab is idle", path: "/epitaxy/local_1",
      page: "root.innerHTML = tab(row(\"m\", \"false\"), code(\"m\", \"idle\")) + '<div style=\"display:none\">' + feed(row(\"h\", \"false\", chat(\"h\", \"idle\"))) + \"</div>\"",
      was: "ok | clicked:playing | h | -", now: "ok | clicked:playing | m | -", why: "the shared finder: only what is on screen is read" }
  ];
  const TABLE_HELPERS = `
    const root = document.getElementById("root");
    let clicks = [];
    const NEXT = { idle: "playing", playing: "paused", paused: "playing", loading: "paused" };
    const LABEL = { idle: "Read aloud", playing: "Pause", paused: "Resume", loading: "Loading" };
    document.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      clicks.push(b.id);
      if (b.id === "standin") { b.parentElement.outerHTML = '<div data-cds="MessageActions">' + (b.closest("[data-message-actions]") ? code : chat)("late", "idle") + "</div>"; return; }
      if (b.hasAttribute("aria-disabled") || b.hasAttribute("data-press-renders-now") || !/read-aloud/.test(b.dataset.testid || "")) return;
      const now = b.dataset.state || Object.keys(LABEL).find((k) => LABEL[k] === b.getAttribute("aria-label"));
      const next = NEXT[now];
      if (b.dataset.state) b.dataset.state = next;
      b.setAttribute("aria-label", LABEL[next]);
    });
    const chat = (id, state, more) => '<button id="' + id + '" data-testid="action-bar-read-aloud" aria-label="' + (LABEL[state] || "Read aloud") + '" ' +
      (state ? 'data-state="' + state + '"' : 'data-press-renders-now=""') + " " + (more || "") + ">r</button>";
    const code = (id, state, more) => '<button id="' + id + '" data-testid="epitaxy-read-aloud" aria-label="' + LABEL[state] + '" ' + (more || "") + ">r</button>";
    const row = (key, live, inner) => '<div data-testid="transcript-row"><div data-testid="assistant-message" data-cds="AssistantMessage" data-turn-key="' + key + '" ' +
      (live === null ? "" : 'data-is-streaming="' + live + '"') + (live === "true" ? ' data-busy=""' : "") + ">text" + (inner ? '<div data-cds="MessageActions">' + inner + "</div>" : "") + "</div></div>";
    const feed = (html) => '<div role="feed">' + html + "</div>" + '<div data-composer-card-holder><div data-cds="ChatComposer">c</div></div>';
    const tab = (rows, tail) => '<div data-testid="epitaxy-virtual-transcript"><div role="feed">' + rows + '<div data-transcript-tail-turn><div data-testid="transcript-tail-actions">' + tail + "</div></div></div></div>";
    // Upstream marks the last row of the list (data-last-message).
    const mark = () => document.querySelectorAll("[role=feed]").forEach((f) => { if (f.closest("[data-away]")) return; const l = [...f.querySelectorAll('[data-testid="transcript-row"]')].pop(); if (l) l.setAttribute("data-last-message", "true"); });
    const mo = new MutationObserver(mark);
    // The end of the list is not drawn: row 3 of 20, no mark on a last row.
    const away = (rows, tail) => '<div data-away="">' + tab(rows, tail).replace('<div data-testid="transcript-row">', '<div data-testid="transcript-row"><div role="article" data-message-position="3" data-message-count="20">').replace("</div></div><div data-transcript-tail-turn>", "</div></div></div><div data-transcript-tail-turn>") + "</div>";
    const turnOn = (id, marks) => {
      const top = { memoizedProps: {}, return: null, alternate: null, sibling: null }, t = { memoizedProps: { turn: { key: "newest", annotations: { code: marks } } }, return: top, sibling: null, alternate: null }, b = { memoizedProps: {}, return: t, child: null, sibling: null, alternate: null };
      top.stateNode = { current: top }; top.child = t; t.child = b; at(id).__reactFiber$t = b;
    };
    const later = (ms, fn) => setTimeout(fn, ms);
    const at = (id) => document.getElementById(id);
  `;
  {
    const runTable = async (name, script) => {
      const body = TABLE_HELPERS + STATES.map((s, i) => `
        { mo.disconnect(); document.querySelectorAll(".cdb-sc-toast").forEach((t) => { t.textContent = ""; });
          history.pushState({}, "", ${JSON.stringify(s.path || "/chat/x")}); root.innerHTML = ""; ${s.page}; mark(); mo.observe(root, { childList: true, subtree: true }); clicks = [];
          const r = await window.__cdbCustomShortcuts.trigger("readAloud");
          const toast = document.querySelector(".cdb-sc-toast");
          results["s${i}"] = [r.ok ? "ok" : "no", r.detail || r.reason, clicks.join("+") || "-", (toast && toast.textContent) || "-"].join(" | ");
        }`).join("\n");
      return runChromeScenario(name, buildScenarioHtml(body, script), 60000);
    };
    const now = await runTable("read-aloud-table", "/custom_shortcuts_page.js");
    ok(!now.__error, "Read aloud table ran without error", now.__error);
    let old = null;
    if (process.env.CDB_OLD_SHORTCUTS_PAGE) {
      oldPageJsSource = readFileSync(process.env.CDB_OLD_SHORTCUTS_PAGE, "utf8");
      old = await runTable("read-aloud-table-old", "/custom_shortcuts_page_old.js");
      ok(!old.__error, "the same table with the old script ran without error", old.__error);
    }
    STATES.forEach((s, i) => {
      const want = s.now || s.was;
      ok(now["s" + i] === want, "Read aloud table: " + s.name + (s.now ? " [" + s.why + "]" : ""), (s.now ? "was: " + s.was + "   now: " : "") + now["s" + i] + (now["s" + i] === want ? "" : "   WANTED: " + want));
      if (old) ok(old["s" + i] === s.was, "the old script on: " + s.name, old["s" + i]);
      if (s.now) ok(!!s.why && s.now !== s.was, "a changed row says why: " + s.name);
    });
  }

  // Scenario A3b: waking a control that is not drawn yet.
  const resA3b = await runChromeScenario("read-aloud-wake", buildScenarioHtml(TABLE_HELPERS + `
    const bar = (id) => '<div data-cds="MessageActions" data-deferred=""><button id="' + id + '" class="sr-only">s</button></div>';
    const put = (key, html) => root.querySelector('[data-turn-key="' + key + '"]').insertAdjacentHTML("beforeend", html);
    root.innerHTML = '<textarea id="ta"></textarea>' + feed(row("a", "false") + row("b", "false"));
    put("a", bar("sa")); put("b", bar("sb")); mark();
    at("sb").addEventListener("click", (e) => { e.target.focus(); later(100, () => { e.target.parentElement.outerHTML = '<div data-cds="MessageActions">' + chat("rb", "idle") + "</div>"; }); });
    at("ta").focus(); clicks = [];
    const from = performance.now(), r = await window.__cdbCustomShortcuts.trigger("readAloud"), took = performance.now() - from;
    tOk(r.ok && clicks.join() === "sb,rb", "only_the_stand_in_of_the_newest_reply_is_touched");
    tOk(took < 900, "the_control_is_pressed_when_it_comes_not_when_the_wait_ends");
    tOk(document.activeElement === at("ta"), "the_focus_goes_back_to_where_it_was");
  `), 8000);
  for (const [k, v] of Object.entries(resA3b)) ok(v === true, "Read aloud, waking: " + k, v === true ? "" : String(v));

  // Scenario A4: a double press while waiting; then the shared helper is not in the page:
  // said plainly, nothing is pressed.
  const resA4 = await runChromeScenario("read-aloud-no-helper", buildScenarioHtml(TABLE_HELPERS + `
    root.innerHTML = feed(row("a", "false"));
    later(400, () => { root.querySelector("[data-turn-key]").insertAdjacentHTML("beforeend", chat("w", "idle")); });
    const two = await Promise.all([window.__cdbCustomShortcuts.trigger("readAloud"), window.__cdbCustomShortcuts.trigger("readAloud")]);
    tOk(two.every((x) => x.ok) && clicks.join() === "w", "a_second_press_while_waiting_joins_the_first");
    root.innerHTML = feed(row("a", "false", chat("a", "idle"))); clicks = [];
    delete window.__cdbChat;
    const r = await window.__cdbCustomShortcuts.trigger("readAloud");
    tOk(!r.ok && r.reason === "no-helper" && !clicks.length && /not ready/.test(document.querySelector(".cdb-sc-toast").textContent) &&
      window.__diagLines.some((l) => l.includes("chat-helper-missing")), "says_so_and_presses_nothing");
    tOk(window.__cdbCustomShortcuts.state().chatHelper === 0, "state_names_the_missing_helper");
  `));
  for (const [k, v] of Object.entries(resA4)) ok(v === true, "Read aloud, waiting and without the shared helper: " + k, v === true ? "" : String(v));

  // Scenario A5: own messages. A list like upstream's: only rows near the view are drawn,
  // scrollToIndex puts a row at scroll-padding-top (45 px), and older rows that load near the
  // top shift every index (measured in the desktop app 20.3155.2 on 2026-12-29, the
  // flags as well).
  const LIST = `
    const said = () => { const t = document.querySelector(".cdb-sc-toast"); const x = t ? t.textContent : ""; if (t) t.textContent = ""; return x; };
    let rowsNow, older, scroller, feedEl, landed, flags;
    const hostRoot = { memoizedProps: {}, return: null, sibling: null, child: null }; hostRoot.stateNode = { current: hostRoot };
    const yOf = (i) => rowsNow.slice(0, i).reduce((s, r) => s + r.h, 0);
    function draw() {
      const top = scroller.scrollTop, keep = [];
      feedEl.style.height = yOf(rowsNow.length) + "px"; feedEl.innerHTML = "";
      rowsNow.forEach((r, i) => {
        const y = yOf(i); if (y + r.h < top - 100 || y > top + 400) return;
        const d = document.createElement("div"); d.dataset.rsIndex = i; d.dataset.testid = "transcript-row"; d.id = r.id;
        d.style.cssText = "position:absolute;left:0;right:0;top:" + y + "px;height:" + r.h + "px"; feedEl.appendChild(d);
      });
      scroller.scrollTop = top;
    }
    function chat(rows, opts) {
      const o = opts || {};
      history.pushState({}, "", o.path || "/chat/" + (o.id || "x")); document.getElementById("root").innerHTML =
        '<div data-autoscroll-container id="sc" style="position:relative;height:300px;overflow:auto;scroll-padding-top:45px"><div role="feed" id="fd" style="position:relative"></div></div>';
      scroller = document.getElementById("sc"); feedEl = document.getElementById("fd"); rowsNow = rows.slice(); older = (o.older || []).slice(); landed = []; draw();
      const api = () => ({
        items: rowsNow.map((r) => ({ chain: { messageUuids: r.noId ? [] : [r.id + "-0", r.id] }, lastMessage: { sender: r.s === "other" ? "human" : r.s, metadata: r.s === "other" ? { received_message: {} } : {} } })),
        scrollToIndex: (i) => { landed.push(rowsNow[i].id); scroller.scrollTop = yOf(i) - 45; draw();
          if (scroller.scrollTop < 600 && older.length) { const add = older.splice(-3); rowsNow = add.concat(rowsNow); scroller.scrollTop += add.reduce((s, r) => s + r.h, 0); draw(); } },
        getHighlightElements: (i) => ({ scope: feedEl, active: i < 0 ? null : document.querySelector('[data-rs-index="' + i + '"]') })
      });
      hostRoot.child = o.noApi ? null : { get memoizedProps() { return { api: api() }; }, child: null, sibling: null, return: hostRoot };
      if (o.gb) hostRoot.child = { memoizedProps: { value: { growthbook: o.gb } }, child: null, sibling: hostRoot.child, return: hostRoot };
      document.getElementById("root").__reactContainer$t = hostRoot;
    }
    // The client as recorded live: getFeatures() had 5195 entries (2026-12-29).
    const gb = (on) => ({ getFeatures: () => ({ "1": {} }), isOn: (id) => id === "2149681774" && on });
    const flag = () => window.__cdbCustomShortcuts.upstreamJumps();
    const talk = (n, from) => Array.from({ length: n }, (_, i) => ({ id: (i % 2 ? "a" : "h") + (i + (from || 0)), s: i % 2 ? "assistant" : "human", h: i % 2 ? 500 : 80 }));
    const go = async (dir) => { const r = await window.__cdbCustomShortcuts.trigger(dir + "OwnMessage"); return r.ok ? landed[landed.length - 1] : r.reason; };
    const many = async (dir, n) => { const out = []; for (let i = 0; i < n; i++) out.push(await go(dir)); return out.join(); };
    const goTo = (y) => { scroller.scrollTop = y; draw(); };
  `;
  const runJump = async (name, body) => {
    const res = await runChromeScenario(name, buildScenarioHtml(LIST + body), 8000);
    for (const [k, v] of Object.entries(res)) ok(v === true, "Own messages: " + k, v === true ? "" : String(v));
  };
  await runJump("own-messages", `
    chat(talk(8), { gb: gb(false) }); goTo(99999); said();
    results.up = await many("prev", 5); tOk(results.up === "h6,h4,h2,h0,nothing-to-go-to" && said() === "", "from the end up, one own message at a time, quiet at the start"); delete results.up;
    results.dn = await many("next", 4); tOk(results.dn === "h2,h4,h6,nothing-to-go-to" && said() === "", "down again, quiet at the end"); delete results.dn;
    goTo(yOf(4) + 20); tOk(await go("prev") === "h4", "an own message that has begun to leave: back to its start first");
    goTo(yOf(4) - 45 + 8); tOk(await go("prev") === "h2", "... but a few pixels off its place count as being there");
    goTo(yOf(4) - 45 - 8); tOk(await go("next") === "h6", "... in both directions");
    goTo(yOf(5) + 200); tOk(await go("prev") === "h4" && !document.getElementById("a5x"), "from the middle of a reply up to its question, which is not drawn");
    goTo(yOf(3) + 60); tOk(await go("next") === "h4", "down to one that is not drawn");
    const mixed = talk(8); mixed[4] = { id: "o4", s: "other", h: 80 }; chat(mixed, { gb: gb(false) }); goTo(yOf(5));
    tOk(await go("prev") === "h2" && (goTo(yOf(3)), await go("next")) === "h6", "a message handed in from elsewhere is not mine");
    chat(talk(6, 20), { gb: gb(false), older: talk(20) }); goTo(99999);
    results.sh = await many("prev", 6); tOk(results.sh === "h24,h22,h20,h18,h16,h14" && rowsNow.length > 6, "older messages load on the way and shift every index: still the right ones"); delete results.sh;
    chat(talk(7), { gb: gb(false) }); goTo(99999); tOk(await go("next") === "nothing-to-go-to" && !landed.length, "at the end, with my last message in view below the top: there is no further to go");
    tOk(await go("prev") === "h4", "... and back goes to the one before it");
    goTo(scroller.scrollHeight - 300 - 9); tOk(await go("next") === "nothing-to-go-to", "... a few pixels before the end count as the end");
    const bare = talk(8); bare[4] = Object.assign({}, bare[4], { noId: true }); chat(bare, { gb: gb(false) }); goTo(yOf(5));
    tOk(await go("prev") === "h2" && (goTo(yOf(3)), await go("next")) === "h6", "a message without an id is passed over");
    chat([{ id: "h0", s: "human", h: 80 }], { gb: gb(false) }); tOk(await many("prev", 1) === "nothing-to-go-to" && await go("next") === "nothing-to-go-to", "a chat with one message: nothing to go to");
    chat([], { gb: gb(false) }); tOk(await go("prev") === "nothing-to-go-to" && said() === "", "an empty list");
    history.pushState({}, "", "/new"); document.getElementById("root").innerHTML = ""; tOk(await go("next") === "no-messages" && said() === "", "a new chat without a list: quiet");
    chat(talk(4), { path: "/epitaxy/local_1", gb: gb(false) }); goTo(99999); tOk(await go("prev") === "not-a-chat" && said() === "Works in chats" && !landed.length, "in the Code tab: a notice, no jump");
    chat(talk(4), { path: "/cowork/local_1", gb: gb(false) }); tOk(await go("next") === "not-a-chat" && said() === "Works in chats", "in Cowork as well");
    tOk(!window.__diagLines.some((l) => l.includes("feature-flags")), "flags that can be read are not reported");
  `);
  await runJump("own-messages-flags", `
    const w = () => window.__diagLines.filter((l) => l.includes("[cdb-shortcuts] feature-flags")).length;
    chat(talk(6)); goTo(99999); tOk(await go("prev") === "h4" && w() === 1, "flags not found: counts as off, reported");
    chat(talk(6), { gb: { getFeatures: () => ({ "1": {} }), isOn: () => { throw new Error("x"); } } }); goTo(99999); tOk(await go("prev") === "h4" && w() === 1, "flags that throw: counts as off, reported once");
    chat(talk(6), { gb: { isOn: () => true } }); goTo(99999); tOk(await go("prev") === "h4", "an object that is no flag client is not asked");
    chat(talk(6), { gb: { getFeatures: () => ({ "1": {} }), isOn: () => "yes" } }); goTo(99999); tOk(await go("prev") === "h4", "only true is on");
    tOk(flag() === "off", "main asks: off");
    chat(talk(6), { gb: { getFeatures: () => ({}), isOn: () => false } }); tOk(flag() === "unknown" && w() === 1, "main asks before the flags are there: unknown, not off, and nothing is reported for it");
    chat(talk(6)); tOk(flag() === "unknown", "main asks a page without a flag client: unknown");
    chat(talk(6), { gb: gb(true) }); tOk(flag() === "on" && said() === "", "main asks: on, without a notice");
    chat(talk(6), { gb: gb(true) }); goTo(99999); said();
    tOk(await go("prev") === "upstream-keys" && said() === "Claude's own jump keys are active: Alt+Up and Alt+Down" && !landed.length, "flag on: no jump, a notice");
    tOk(await go("next") === "upstream-keys" && said() === "", "... once per page");
    for (const p of ["/epitaxy/local_1", "/cowork/local_1", "/settings/general", "/new"]) { chat(talk(6), { path: p, gb: gb(true) }); tOk(await go("prev") === "upstream-keys" && await go("next") === "upstream-keys" && said() === "" && !landed.length, "flag on at " + p + ": steps aside there too"); }
    chat(talk(6), { noApi: true, gb: null }); tOk(await go("prev") === "no-rows" && /could not be found/.test(said()) && await go("next") === "no-rows" && said() === "", "no row API: one quiet notice");
    chat(talk(6), { gb: gb(false) }); goTo(99999); const kit = window.__cdbChat; delete window.__cdbChat;
    window.__cdbChat = Object.assign({}, kit, { version: 8 }); tOk(flag() === "unknown", "an older helper cannot tell main");
    tOk(await go("prev") === "no-helper" && /not ready/.test(said()) && (await window.__cdbCustomShortcuts.trigger("readAloud")).reason === "no-helper", "an older helper counts as none"); said(); delete window.__cdbChat;
    tOk(await go("prev") === "no-helper" && /not ready/.test(said()) && (await window.__cdbCustomShortcuts.trigger("exportChat")).reason === "no-helper" && /not ready/.test(said()), "without the shared helper: said so, nothing done");
  `);
  await runJump("export-chat", `
    const run = () => window.__cdbCustomShortcuts.trigger("exportChat"), OFF = "Export a chat is switched off (Settings > Extra > Community > Chat)";
    let r = await run(); tOk(!r.ok && r.reason === "off" && said() === OFF, "export: the feature is off");
    let open = 0, result = { opened: true };
    window.__cdbChat.define("chat-export", { start: () => {}, stop: () => {}, commands: { open: () => { open++; if (result === "throw") throw new Error("x"); return result; } } });
    r = await run(); tOk(r.reason === "off" && !open && said() === OFF, "export: there but switched off");
    if (document.readyState === "loading") await new Promise((f) => document.addEventListener("DOMContentLoaded", f));
    window.__cdbChat.apply("chat-export", {});
    for (const p of ["/chat/x", "/epitaxy/local_1"]) { history.pushState({}, "", p); r = await run(); tOk(r.ok && said() === "", "export: asks the feature, on " + p); }
    result = { opened: false, reason: "no-chat" }; r = await run(); tOk(!r.ok && r.reason === "no-chat" && said() === "", "export: no chat on screen: the feature says it itself");
    result = "throw"; r = await run(); tOk(!r.ok && r.reason === "failed" && said() === "Export a chat did not open", "export: a failure is said");
    tOk(window.__cdbCustomShortcuts.notice("<b>x</b>") === true && said() === "<b>x</b>", "a notice from the main process is plain text");
  `);

  // Scenario B: Voice Mode (OR direct, qR active fiber onEnd, xR Phone item, /code guard, Settings close, recorder focusin)
  const resB = await runChromeScenario("voice-mode", buildScenarioHtml(`
    const root = document.getElementById("root");
    root.innerHTML = \`
      <div role="dialog"><div class="cdbx-item"></div><button id="closeDlg" aria-label="Close"></button></div>
      <button id="vbtn" aria-label="Use voice mode" style="width:40px;height:40px;">Voice</button>
    \`;
    let dlgClosed = 0, vClicks = 0;
    document.getElementById("closeDlg").addEventListener("click", () => { dlgClosed++; document.querySelector('[role="dialog"]').remove(); });
    document.getElementById("vbtn").addEventListener("click", () => { vClicks++; });
    const r1 = await window.__cdbCustomShortcuts.trigger("voiceMode");
    tOk(r1.ok && r1.detail === "started" && dlgClosed === 1 && vClicks === 1, "voiceMode_closes_settings_and_clicks_OR");

    // Active qR voice bar stops via fiber onEnd
    root.innerHTML = '<button id="stopVoice" style="width:60px;height:32px;">Stop</button>';
    const sb = document.getElementById("stopVoice");
    let ended = 0;
    sb.__reactFiber$test = { return: { memoizedProps: { state: "active", onEnd: () => { ended++; } }, return: null } };
    const r2 = await window.__cdbCustomShortcuts.trigger("voiceMode");
    tOk(r2.ok && r2.detail === "stopped" && ended === 1, "voiceMode_stops_active_qR_fiber");

    // xR split button carrying Phone menu item triggers handleStartVoice
    root.innerHTML = '<button id="micSplit" style="width:36px;height:36px;">Mic</button>';
    const ms = document.getElementById("micSplit");
    let phoneStarted = 0;
    ms.__reactFiber$test = {
      return: {
        memoizedProps: {
          onPrimaryClick: () => {},
          items: [{ props: { icon: "Phone", onClick: () => { phoneStarted++; } } }]
        },
        return: null
      }
    };
    const r3 = await window.__cdbCustomShortcuts.trigger("voiceMode");
    tOk(r3.ok && r3.detail === "started" && phoneStarted === 1, "voiceMode_starts_from_xR_Phone_item");

    // Unsupported /code route refuses gracefully with toast notice
    history.pushState({}, "", "/code/session-1");
    root.innerHTML = '<button id="vbtn2" aria-label="Use voice mode" style="width:40px;height:40px;">Voice</button>';
    const r4 = await window.__cdbCustomShortcuts.trigger("voiceMode");
    tOk(!r4.ok && r4.reason === "unsupported-route" && !!document.querySelector(".cdb-sc-toast"),
        "voiceMode_refuses_on_code_route_with_toast");

    // Recording input focusin / focusout notifies cdbExtra
    history.pushState({}, "", "/chat/1");
    const recEl = document.createElement("div");
    recEl.setAttribute("tabindex", "0");
    recEl.setAttribute("data-keyboard-shortcut-input", "");
    document.body.appendChild(recEl);
    recEl.focus();
    await new Promise((r) => setTimeout(r, 20));
    recEl.blur();
    await new Promise((r) => setTimeout(r, 20));
    tOk(window.__recCalls[0] === true && window.__recCalls[1] === false,
        "recorder_focusin_focusout_syncs_recording_flag");
  `), 2500);
  ok(!resB.__error, "Voice Mode headless scenarios ran without error");
  for (const [k, v] of Object.entries(resB)) {
    if (k !== "__error") ok(v === true, "Voice Mode: " + k);
  }

  // Scenario C: newVoiceChat navigation + ER 400ms mistap settle + retry
  const resC = await runChromeScenario("new-voice-chat", buildScenarioHtml(`
    history.pushState({}, "", "/chat/existing");
    const root = document.getElementById("root");
    root.innerHTML = '<a id="newLink" href="/new" style="display:inline-block;width:60px;height:20px;">New chat</a>';
    let mistapActive = true;
    let startAttempts = 0;
    document.getElementById("newLink").addEventListener("click", (e) => {
      e.preventDefault();
      history.pushState({}, "", "/new");
      root.innerHTML = '<button id="vbtn" aria-label="Use voice mode" style="width:40px;height:40px;">Voice</button>';
      document.getElementById("vbtn").addEventListener("click", () => {
        startAttempts++;
        if (!mistapActive) {
          root.innerHTML = '<div id="bar"><button id="stop" style="width:40px;height:30px;">Stop</button><button aria-label="Turn off microphone"></button></div>';
        }
      });
      setTimeout(() => { mistapActive = false; }, 120);
    });
    const r = await window.__cdbCustomShortcuts.trigger("newVoiceChat", { navigatedByMain: false });
    tOk(r.ok && location.pathname === "/new" && startAttempts >= 1 && !!document.getElementById("stop"),
        "newVoiceChat_navigates_and_retries_after_mistap_settle");
  `), 3000);
  ok(!resC.__error, "New Voice Chat headless scenario ran without error");
  for (const [k, v] of Object.entries(resC)) {
    if (k !== "__error") ok(v === true, "New Voice Chat: " + k);
  }

  // Scenario D: Send Now (primary testid on /code preserving composer focus, newest visible,
  // busy/disabled guards without fallback leak, fiber fallback without clicking sibling Remove,
  // label fallback with "Send N now" + <kbd> ignoring Settings dialog, and empty state)
  const resD = await runChromeScenario("send-now", buildScenarioHtml(`
    history.pushState({}, "", "/code/session-42");
    const root = document.getElementById("root");
    root.innerHTML = \`
      <textarea id="composer"></textarea>
      <button id="hiddenSn" data-testid="awaiting-turn-send-now" style="display:none;width:80px;height:24px;">Send now</button>
      <button id="oldSn" data-testid="awaiting-turn-send-now" style="width:80px;height:24px;">Send now</button>
      <button id="newSn" data-testid="awaiting-turn-send-now" style="width:80px;height:24px;">Send 2 now</button>
    \`;
    const comp = document.getElementById("composer");
    comp.focus();
    let hiddenClicks = 0, oldClicks = 0, newClicks = 0;
    document.getElementById("hiddenSn").addEventListener("click", () => { hiddenClicks++; });
    document.getElementById("oldSn").addEventListener("click", () => { oldClicks++; });
    document.getElementById("newSn").addEventListener("click", () => { newClicks++; });
    const stBefore = window.__cdbCustomShortcuts.state();
    const r1 = await window.__cdbCustomShortcuts.trigger("sendNow");
    tOk(stBefore.sendNowButtons === 3 && stBefore.sendNowAvailable === true &&
        r1.ok && r1.detail === "clicked:testid" &&
        hiddenClicks === 0 && oldClicks === 0 && newClicks === 1 &&
        document.activeElement === comp,
        "sendNow_clicks_newest_visible_testid_preserving_composer_focus");

    // Busy button refuses cleanly without double-clicking or falling through to unrelated buttons
    root.innerHTML = \`
      <button id="busySn" data-testid="awaiting-turn-send-now" aria-busy="true" disabled style="width:80px;height:24px;">Send now</button>
      <button id="otherSn" style="width:80px;height:24px;">Send now</button>
    \`;
    let busyClicks = 0, otherClicks = 0;
    document.getElementById("busySn").addEventListener("click", () => { busyClicks++; });
    document.getElementById("otherSn").addEventListener("click", () => { otherClicks++; });
    const r2 = await window.__cdbCustomShortcuts.trigger("sendNow");
    tOk(!r2.ok && r2.reason === "busy" && busyClicks === 0 && otherClicks === 0 &&
        !!document.querySelector(".cdb-sc-toast"),
        "sendNow_reports_busy_without_double_click_or_fallback_leak");

    // Fiber fallback when data-testid moved: skips sibling Remove button sharing parent onSendNow fiber
    root.innerHTML = \`
      <button id="snFiber" data-press-renders-now="true" style="width:80px;height:24px;">Jetzt senden</button>
      <button id="removeSibling" aria-label="Remove queued message" style="width:24px;height:24px;">X</button>
    \`;
    const snFiber = document.getElementById("snFiber");
    const remBtn = document.getElementById("removeSibling");
    const sharedParentFiber = { memoizedProps: { onSendNow: () => {} }, return: null };
    snFiber.__reactFiber$test = { return: sharedParentFiber };
    remBtn.__reactFiber$test = { return: sharedParentFiber };
    let fiberClicks = 0, remClicks = 0;
    snFiber.addEventListener("click", () => { fiberClicks++; });
    remBtn.addEventListener("click", () => { remClicks++; });
    const r3 = await window.__cdbCustomShortcuts.trigger("sendNow");
    tOk(r3.ok && r3.detail === "clicked:fiber" && fiberClicks === 1 && remClicks === 0 &&
        window.__diagLines.some((l) => l.includes("send-now-fiber-fallback")),
        "sendNow_fiber_fallback_requires_marker_and_never_clicks_sibling_remove");

    // Label fallback handles "Send 3 now" + <kbd> shortcut hint and ignores Settings dialog buttons
    root.innerHTML = \`
      <div role="dialog"><div class="cdbx-item"></div><button id="dlgSn" style="width:80px;height:24px;">Send now</button></div>
      <button id="lblSn" style="width:120px;height:24px;">Send 3 now<kbd>Ctrl+↵</kbd></button>
    \`;
    let dlgClicks = 0, lblClicks = 0;
    document.getElementById("dlgSn").addEventListener("click", () => { dlgClicks++; });
    document.getElementById("lblSn").addEventListener("click", () => { lblClicks++; });
    const r4 = await window.__cdbCustomShortcuts.trigger("sendNow");
    tOk(r4.ok && r4.detail === "clicked:label" && dlgClicks === 0 && lblClicks === 1 &&
        window.__diagLines.some((l) => l.includes("send-now-label-fallback")),
        "sendNow_label_fallback_strips_kbd_and_ignores_settings_dialog");

    // Empty state shows toast and returns no-queued-message
    root.innerHTML = '<div>No queued messages</div>';
    const r5 = await window.__cdbCustomShortcuts.trigger("sendNow");
    tOk(!r5.ok && r5.reason === "no-queued-message" && !window.__cdbCustomShortcuts.state().sendNowAvailable,
        "sendNow_reports_no_queued_message_when_absent");
  `), 2500);
  ok(!resD.__error, "Send Now headless scenarios ran without error");
  for (const [k, v] of Object.entries(resD)) {
    if (k !== "__error") ok(v === true, "Send Now: " + k);
  }

  // Scenario E: the Custom Shortcuts page. A press on another field blurs the one with
  // the refusal; the message may only go once the press is over, or the page moves
  // under the pointer and the click is lost. Events are sent the way Chromium does.
  const navRow = (l) => `<li><button><span data-cds="Icon">x</span><span>${l}</span></button></li>`;
  const resE = await runChromeScenario("refusal-click", `<!doctype html><html><head><meta charset="utf-8">
    <style>${readFileSync(join(ROOT, "js", "extra_settings_page.css"), "utf8")}</style></head><body>
    <div role="dialog"><nav aria-label="Settings"><div>
      <div>Settings</div><ul>${["General", "Account", "Usage", "Cowork"].map(navRow).join("")}</ul>
      <div>Desktop app</div><ul>${["Extensions", "Developer"].map(navRow).join("")}</ul></div></nav>
      <div style="width:700px"><div style="overflow:auto;height:600px">upstream</div></div></div>
    <script>
      const act = (id, title, accelerator) => ({ id, slug: id, title, description: "d", accelerator, scope: "app", locked: false });
      const state = { ok: true, enabled: true, actions: [act("one", "One", ""), act("two", "Two", "Ctrl+Alt+2"), act("three", "Three", "")], holdKeys: null, session: {} };
      window.claudeAppBindings = {};
      window.cdbExtra = { flagsCatalog: async () => ({ ok: true, entries: [] }), customShortcutsRead: async () => state,
        customShortcutsRecording: async () => ({ ok: true }), customShortcutsBind: async () => ({ ok: false, error: "F8 is taken" }) };
    </script>
    <script src="/extra_settings_page.js"></script>
    <script>
    (async function () {
      const results = {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const tOk = (c, name) => { results[name] = !!c; };
      try {
        await sleep(100);
        window.__cdbExtraOpen("shortcuts");
        await sleep(100);
        const pills = [...document.querySelectorAll(".cdbx-sc-pill")];
        const msg = pills[0].closest(".cdbx-row").querySelector(".cdbx-sc-err");
        const shown = () => msg.style.display !== "none" && msg.textContent === "F8 is taken";
        const mouse = (el, type) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
        const refuse = async () => {
          pills[0].click();
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "F8", code: "F8", bubbles: true }));
          await sleep(20);
        };
        await refuse();
        tOk(shown(), "a_refused_key_shows_its_message");
        const top = pills[2].getBoundingClientRect().top;
        mouse(pills[2], "mousedown");
        pills[2].focus({ preventScroll: true });
        tOk(shown() && pills[2].getBoundingClientRect().top === top, "pressing_another_field_does_not_move_it");
        mouse(pills[2], "mouseup");
        mouse(pills[2], "click");
        tOk(!shown() && pills[2].classList.contains("cdbx-sc-recording") && !pills[0].classList.contains("cdbx-sc-recording"), "one_click_records_there_and_the_message_goes");
        await refuse();
        pills[0].blur();
        tOk(!shown(), "leaving_without_the_mouse_hides_it_at_once");
      } catch (e) { results.__error = String((e && e.stack) || e); }
      const pre = document.createElement("pre");
      pre.id = "__out";
      pre.textContent = JSON.stringify(results);
      document.body.appendChild(pre);
    })();
    </script></body></html>`, 2500);
  ok(!resE.__error && Object.keys(resE).length === 4, "Custom Shortcuts page scenario ran without error", resE.__error);
  for (const [k, v] of Object.entries(resE)) {
    if (k !== "__error") ok(v === true, "Custom Shortcuts page: " + k);
  }

  // Scenario F: the Quick write key rows. A refusal goes when its field is left, and
  // the page stays where it is when a key is stored or reset.
  const resF = await runChromeScenario("hold-rows", `<!doctype html><html><head><meta charset="utf-8">
    <style>${readFileSync(join(ROOT, "js", "extra_settings_page.css"), "utf8")}</style></head><body>
    <div role="dialog"><nav aria-label="Settings"><div>
      <div>Settings</div><ul>${["General", "Account", "Usage", "Cowork"].map(navRow).join("")}</ul>
      <div>Desktop app</div><ul>${["Extensions", "Developer"].map(navRow).join("")}</ul></div></nav>
      <div style="width:700px;height:300px;display:flex;flex-direction:column"><div style="overflow:auto;height:300px">upstream</div></div></div>
    <script>
      const act = (id) => ({ id, slug: id, title: id, description: "d", accelerator: "", scope: "app", locked: false });
      const hold = (id, title, key, error) => ({ id, title, key, error: error || "", note: "n", editable: true, isDefault: false, canReset: true });
      const holdKeys = { provider: "extra", editable: true, looked: true, line: "", rows: [hold("dictate", "Dictate", "F8"), hold("talk", "Speak", "F9"), hold("card", "Type", "F7", "Taken elsewhere.")] };
      const state = { ok: true, enabled: true, actions: ["a", "b", "c", "d"].map(act), holdKeys, session: {} };
      window.claudeAppBindings = {};
      window.cdbExtra = { flagsCatalog: async () => ({ ok: true, entries: [] }), customShortcutsRead: async () => state,
        customShortcutsRecording: async () => ({ ok: true }),
        customShortcutsHoldBind: async (id, key) => key === "F9" ? { ok: false, error: "F9 is already the key for Speak." } : state };
    </script>
    <script src="/extra_settings_page.js"></script>
    <script>
    (async function () {
      const results = {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const tOk = (c, name) => { results[name] = !!c; };
      try {
        await sleep(100);
        window.__cdbExtraOpen("shortcuts");
        await sleep(100);
        const scroller = document.querySelector(".cdbx-panel .cdbx-scroll");
        const row = (id) => document.querySelector('[data-sc-action="hold-' + id + '"]');
        const pill = (id) => row(id).querySelector(".cdbx-sc-pill");
        const msg = (id) => document.getElementById("cdbx-sc-hold-err-" + id);
        const shown = (id) => msg(id).style.display !== "none" ? msg(id).textContent : "";
        const mouse = (el, type) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
        const press = async (key) => {
          for (const type of ["keydown", "keyup"]) document.dispatchEvent(new KeyboardEvent(type, { key, code: key, bubbles: true }));
          await sleep(20);
        };
        const refuse = async (id) => { pill(id).click(); await press("F9"); };
        await refuse("dictate");
        const top = pill("card").getBoundingClientRect().top;
        mouse(pill("card"), "mousedown");
        pill("card").focus({ preventScroll: true });
        tOk(shown("dictate") && pill("card").getBoundingClientRect().top === top, "a_refusal_stays_while_the_button_is_down");
        mouse(pill("card"), "mouseup");
        mouse(pill("card"), "click");
        tOk(!shown("dictate") && !pill("dictate").classList.contains("cdbx-sc-bad") && pill("card").classList.contains("cdbx-sc-recording"), "and_goes_after_one_click_on_another_row");
        await press("Escape");
        pill("card").blur();
        tOk(shown("card") === "Taken elsewhere." && pill("card").classList.contains("cdbx-sc-bad"), "a_standing_error_of_the_row_comes_back");
        await refuse("dictate");
        await press("Escape");
        pill("dictate").blur();
        tOk(!shown("dictate"), "a_refusal_is_gone_after_escape_and_leaving");
        const scrolled = async (fn) => {
          scroller.scrollTop = 1e6;
          const before = scroller.scrollTop, old = pill("talk");
          await fn();
          // The row stays, its field is a new one: the answer was drawn.
          return before > 100 && pill("talk") !== old && scroller.scrollTop === before;
        };
        tOk(await scrolled(async () => { pill("talk").click(); await press("F10"); }), "storing_a_key_keeps_the_scroll_position");
        tOk(await scrolled(async () => { row("talk").querySelector(".cdbx-sc-clear").click(); await sleep(20); }), "resetting_a_key_keeps_the_scroll_position");
      } catch (e) { results.__error = String((e && e.stack) || e); }
      const pre = document.createElement("pre");
      pre.id = "__out";
      pre.textContent = JSON.stringify(results);
      document.body.appendChild(pre);
    })();
    </script></body></html>`, 2500);
  ok(!resF.__error && Object.keys(resF).length === 6, "Quick write key rows page scenario ran without error", resF.__error);
  for (const [k, v] of Object.entries(resF)) {
    if (k !== "__error") ok(v === true, "Quick write key rows: " + k);
  }
} finally {
  server.close();
  for (const d of cleanupDirs) {
    try { rmSync(d, { recursive: true, force: true }); } catch {}
  }
}

// --- the settings file keeps its mode and stays a symlink (lib/settings-writer.mjs)
await checkSettingsWriter({ label: "settings file", ok, fresh: () => {
  const h = loadMainHarness({ sessionType: "x11", desktop: "XFCE" });
  return { dir: h.userData, write: async () => {
    try { return await h.ipcHandlers["cdb-shortcuts:pref-set"](h.trustedEv(), true); }
    finally { h.restoreEnv(); }
  } };
} });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
