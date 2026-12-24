#!/usr/bin/env node
// Tray glyph: upstream's theme-following choice, plus an "always white" switch.
//
// WHY THIS EXISTS
// ---------------
// Upstream picks the Linux tray glyph in one helper:
//   e||<de>()==="gnome"||u.nativeTheme.shouldUseDarkColors?"TrayIconLinux-Dark.png":"TrayIconLinux.png"
// (white on GNOME, in dark mode and on the crash-retry fallback; black in light
// mode). patches/linux/fix_tray_icon_theme.nim keeps that choice and only puts
// the Community switch `trayIconAlwaysWhite` in front of it, through
// globalThis.__cdbTrayAlwaysWhite() (defined by js/extra_settings_main.js).
// It also publishes upstream's crash-contained tray update (the wrapper that
// tries the update function and retries it with the fallback) as
// globalThis.__cdbTrayRefresh, so flipping the switch applies live (#305).
//
//   [A] the compiled patch on the verbatim 4.4212.0 shapes: applies once,
//       idempotent, node --check, fails loud on a moved anchor
//   [A6] the same on the verbatim 6.28899.2 shapes (options-object selector
//       reached through an adapter), with [B] and [C] run on them too
//   [B] the selector truth table: switch off (and helper missing) == upstream
//       for every input; switch on == white on Linux
//   [C] the refresh hook drives the real (fixture) wrapper and update
//       function: flipping the switch re-sets the image, and an update that
//       throws mid-create is cleaned up and retried with the fallback
//   [D] the same on the real extract under tmp/app.asar.contents (SKIPPED
//       when there is none; set CDB_BUNDLE_DIR to point at one)
//   [E] the Extra settings half: cdb-tray:read / cdb-tray:set, the .jsonc lock,
//       the helper, the refresh call, and the bridge methods
//
// CDB_TRAY_PATCH_BIN runs [A]-[D] against another build of the patch.
// Exit codes follow the repo convention: 0 = PASS, 3 = SKIP, other = FAIL.

import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  readdirSync,
  existsSync,
  accessSync,
  chmodSync,
  constants,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const PATCH_BIN =
  process.env.CDB_TRAY_PATCH_BIN || join(ROOT, "patches", "linux", "fix_tray_icon_theme");
const EXTRA_BIN = join(ROOT, "patches", "core", "add_feature_extra_settings");
const BUILD_DIR = join(
  process.env.CDB_BUNDLE_DIR || join(ROOT, "tmp", "app.asar.contents"),
  ".vite",
  "build"
);
const SKIP_EXIT = 3;
const WHITE = "TrayIconLinux-Dark.png";
const BLACK = "TrayIconLinux.png";

let pass = 0;
const failures = [];
function check(label, actual, expected) {
  if (actual === expected) {
    console.log(`  PASS ${label} -> ${JSON.stringify(actual)}`);
    pass++;
    return;
  }
  console.log(
    `  FAIL ${label} -> got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`
  );
  failures.push(label);
}
const section = (t) => console.log("\n" + t);

// Verbatim from the 4.4212.0 bundle: the selector, the tray update function
// (its tray-creation tail trimmed after setToolTip) and the crash-containment
// wrapper that calls it - which is what the hook must call.
const SELECTOR =
  'function wto(e){switch("png"){case"ico":return!e&&u.nativeTheme.shouldUseDarkColors?"Tray-Win32-Dark.ico":"Tray-Win32.ico";case"template-image":return"TrayIconTemplate.png";case"png":return e||NO()==="gnome"||u.nativeTheme.shouldUseDarkColors?"TrayIconLinux-Dark.png":"TrayIconLinux.png"}}';
const UPDATE =
  'function Tto(e){if(!u.app.isReady())return;let t=$b("menuBarEnabled"),r=n.default.join(wJ(),wto(e));if(!t){Y9&&!Y9.isDestroyed()&&(Q9=[],$9=!1,Y9.destroy()),Y9=null,X9=null,VUi();return}if(Y9&&!Y9.isDestroyed()){r!==X9&&(Y9.setImage(aeo()??u.nativeImage.createFromPath(r)),X9=r);return}Q9=[],$9=!1;let i=!_to;Y9=new u.Tray(u.nativeImage.createFromPath(r)),Y9.setToolTip(u.app.getName()),X9=r,_to=!0}';
const WRAPPER =
  "function xto(){let e=Error.stackTraceLimit;Error.stackTraceLimit=50;let t=Y9;try{Tto(!1)}catch(e){Sto(e);try{Y9&&Y9!==t&&!Y9.isDestroyed()&&(Y9.destroy(),Y9=null,X9=null),Tto(!0)}catch{if(Y9&&Y9!==t){try{Y9.isDestroyed()||Y9.destroy()}catch{}Y9=null,X9=null}}}finally{Error.stackTraceLimit=e}}";
const FIXTURE =
  '"use strict";\nvar Y9=null,X9=null,Q9=[],$9=!1,_to=!1;function Sto(){}function VUi(){}' +
  SELECTOR + UPDATE + "function vto(){}" + WRAPPER + "\n";

// Verbatim from the 6.28899.2 bundle: the selector now takes one options
// object, the update function reaches it through a one-line adapter (Rec),
// and opens with a `using` declaration. Update tail trimmed after setToolTip.
const SELECTOR6 =
  'function E7s({flavor:e,safeIcon:t,theme:n,taskbarIsDark:r,linuxFlavor:i}){switch(e){case"ico":return!t&&(r()??n.shouldUseDarkColorsForSystemIntegratedUI)?"Tray-Win32-Dark.ico":"Tray-Win32.ico";case"template-image":return"TrayIconTemplate.png";case"png":return t||i()==="gnome"||n.shouldUseDarkColors?"TrayIconLinux-Dark.png":"TrayIconLinux.png"}}';
const ADAPTER6 =
  'function Rec(e){return E7s({flavor:"png",safeIcon:e,theme:u.nativeTheme,taskbarIsDark:UHs,linuxFlavor:QD})}';
const UPDATE6 =
  'function zec(e){using t=Br("os:tray");if(!u.app.isReady())return;let r=jf("menuBarEnabled")&&!0,i=n.default.join(KM(),Rec(e));if(!r){Z9&&!Z9.isDestroyed()&&(Oec=[],Aec=!1,Z9.destroy()),Z9=null,Q9=null,Cwo();return}if(Z9&&!Z9.isDestroyed()){i!==Q9&&(Z9.setImage(k7s()??u.nativeImage.createFromPath(i)),Q9=i);return}Oec=[],Aec=!1;let a=!jec;Z9=new u.Tray(u.nativeImage.createFromPath(i)),Z9.setToolTip(u.app.getName()),Q9=i,jec=!0}';
const WRAPPER6 =
  "function Fec(){let e=Error.stackTraceLimit;Error.stackTraceLimit=50;let t=Z9;try{zec(!1)}catch(e){Iec(e);try{Z9&&Z9!==t&&!Z9.isDestroyed()&&(Z9.destroy(),Z9=null,Q9=null),zec(!0)}catch{if(Z9&&Z9!==t){try{Z9.isDestroyed()||Z9.destroy()}catch{}Z9=null,Q9=null}}}finally{Error.stackTraceLimit=e}}";
const FIXTURE6 =
  '"use strict";\nvar Z9=null,Q9=null,Oec=[],Aec=!1,jec=!1;function Iec(){}function Cwo(){}' +
  SELECTOR6 + "function O7s(e){}" + ADAPTER6 + UPDATE6 + WRAPPER6 + "\n";

function runPatch(file, bin = PATCH_BIN) {
  try {
    const out = execFileSync(bin, [file], { encoding: "utf8", stdio: "pipe" });
    return { status: 0, out };
  } catch (e) {
    return {
      status: typeof e.status === "number" ? e.status : -1,
      out: String(e.stdout || "") + String(e.stderr || ""),
    };
  }
}

function patchString(src, scratch, name) {
  const file = join(scratch, name);
  writeFileSync(file, src);
  const r = runPatch(file);
  return { ...r, text: readFileSync(file, "utf8") };
}

// The selector function out of a (patched or pristine) bundle text, with the
// two free names it uses (electron alias, desktop-environment function).
// Since 6.28899.2 the selector takes one options object
// ({flavor, safeIcon, theme, taskbarIsDark, linuxFlavor}); `options` is then true.
function extractSelector(text) {
  const m =
    /function ([\w$]+)\(([\w$]+|\{[^{}()]*\})\)\{switch\([^)]*\)\{case["`]ico["`][\s\S]*?["`]TrayIconLinux\.png["`]\)?\}\}/.exec(
      text
    );
  if (!m) return null;
  const src = m[0];
  if (m[2].startsWith("{")) return { name: m[1], src, options: true };
  const electron = /([\w$]+)\.nativeTheme\.shouldUseDarkColors/.exec(src)[1];
  const de = /([\w$]+)\(\)===["`]gnome["`]/.exec(src)[1];
  return { name: m[1], src, electron, de };
}

// Evaluate the selector with a stubbed nativeTheme / desktop / switch.
// helper: undefined = no __cdbTrayAlwaysWhite at all.
function pick(sel, { fallback, desktop, dark, helper, platform = "linux" }) {
  const ctx = { process: { platform } };
  if (sel.options) {
    ctx.__opts = {
      flavor: "png",
      safeIcon: fallback,
      theme: { shouldUseDarkColors: dark },
      taskbarIsDark: () => undefined,
      linuxFlavor: () => desktop,
    };
  } else {
    ctx[sel.electron] = { nativeTheme: { shouldUseDarkColors: dark } };
    ctx[sel.de] = () => desktop;
  }
  if (helper !== undefined) ctx.__cdbTrayAlwaysWhite = () => helper;
  vm.createContext(ctx);
  vm.runInContext(sel.src, ctx);
  return vm.runInContext(
    sel.options ? `${sel.name}(__opts)` : `${sel.name}(${JSON.stringify(fallback)})`,
    ctx
  );
}

const upstream = ({ fallback, desktop, dark }) =>
  fallback || desktop === "gnome" || dark ? WHITE : BLACK;

function matrix() {
  const out = [];
  for (const fallback of [false, true])
    for (const desktop of ["gnome", "kde"])
      for (const dark of [true, false]) out.push({ fallback, desktop, dark });
  return out;
}
const tag = (c) => `fallback=${c.fallback} ${c.desktop} ${c.dark ? "dark" : "light"}`;

// [B] on one patched text: the full truth table.
function truthTable(text, label) {
  const sel = extractSelector(text);
  check(`${label}: selector found`, !!sel, true);
  if (!sel) return;
  for (const c of matrix()) {
    check(`${label}: switch off, ${tag(c)}`, pick(sel, { ...c, helper: false }), upstream(c));
  }
  for (const c of matrix()) {
    check(`${label}: helper missing, ${tag(c)}`, pick(sel, { ...c, helper: undefined }), upstream(c));
  }
  for (const c of matrix()) {
    check(`${label}: switch on, ${tag(c)}`, pick(sel, { ...c, helper: true }), WHITE);
  }
  const c = { fallback: false, desktop: "kde", dark: false };
  check(`${label}: not Linux, switch on -> upstream`, pick(sel, { ...c, helper: true, platform: "win32" }), upstream(c));
}

// [C]/[D] the hook statement: exactly one, declared right before the update
// function, calling the zero-arg wrapper that tries update(!1) and retries
// update(!0); the update function resolves the selector's file and guards
// setImage on it. Returns {wrapper, update}.
const esc = (n) => n.replace(/\$/g, "\\$");
function hookShape(text, selectorName, label) {
  const all = [...text.matchAll(/globalThis\.__cdbTrayRefresh=/g)].length;
  check(`${label}: exactly one __cdbTrayRefresh assignment`, all, 1);
  const m =
    /globalThis\.__cdbTrayRefresh=function\(\)\{return ([\w$]+)\(\)\};function ([\w$]+)\(([\w$]+)\)\{/.exec(
      text
    );
  check(`${label}: hook calls a zero-arg function, placed before a declaration`, !!m, true);
  if (!m) return null;
  const [, wrapper, update, param] = m;
  const body = text.slice(m.index + m[0].length, m.index + m[0].length + 1200);
  // Directly via the selector, or (6.28899.2+) via a one-line adapter that
  // forwards the parameter into the selector's options object.
  const j = new RegExp(
    `([\\w$]+)=[\\w$]+(?:\\.[\\w$]+)*\\.join\\([\\w$]+\\(\\),([\\w$]+)\\(${esc(param)}\\)\\)`
  ).exec(body);
  const via = j && j[2];
  const viaOk =
    !!j &&
    (via === selectorName ||
      new RegExp(
        `function ${esc(via)}\\(([\\w$]+)\\)\\{return ${esc(selectorName)}\\(\\{[^{}()]*:\\1[,}]`
      ).test(text));
  check(`${label}: ${update} resolves its path via ${selectorName}(${param}) or an adapter`, viaOk, true);
  if (j) {
    check(
      `${label}: ${update} only re-sets the image when ${j[1]} changed`,
      new RegExp(`${esc(j[1])}!==[\\w$]+&&\\(?[\\w$]+\\.setImage\\(`).test(body),
      true
    );
  }
  const w = new RegExp(`function ${esc(wrapper)}\\(\\)\\{[^{}]*try\\{${esc(update)}\\(!1\\)\\}catch\\(`).exec(text);
  check(`${label}: ${wrapper} is the wrapper that tries ${update}(!1)`, !!w, true);
  if (w) {
    const rest = text.slice(w.index + w[0].length, w.index + w[0].length + 600);
    check(`${label}: ${wrapper} retries ${update}(!0)`, rest.includes(`${update}(!0)`), true);
  }
  // The statement itself, evaluated: it calls the wrapper with no argument.
  const calls = [];
  const ctx = vm.createContext({ [wrapper]: (...a) => calls.push(a) });
  vm.runInContext(`globalThis.__cdbTrayRefresh=function(){return ${wrapper}()};`, ctx);
  check(`${label}: hook is a function`, typeof ctx.__cdbTrayRefresh, "function");
  ctx.__cdbTrayRefresh();
  check(`${label}: hook calls ${wrapper}()`, JSON.stringify(calls), "[[]]");
  return { wrapper, update };
}

// Boot the patched fixture with a mock Electron and drive the real wrapper and
// update function through the hook. state: desktop, dark, white (the switch),
// menuBar (upstream's menuBarEnabled), toolTipThrows (setToolTip throws once,
// i.e. the update fails mid-create after the Tray exists).
function bootFixture(text, state, v6 = false) {
  const images = [];
  const trays = [];
  class Tray {
    constructor(img) { this.img = img; this.dead = false; trays.push(this); images.push(["new", img]); }
    isDestroyed() { return this.dead; }
    setImage(img) { this.img = img; images.push(["set", img]); }
    setToolTip() {
      if (state.toolTipThrows) { state.toolTipThrows = false; throw new Error("tray host went away"); }
    }
    destroy() { this.dead = true; images.push(["destroy", this.img]); }
  }
  const ctx = {
    process: { platform: "linux" },
    Symbol,
    u: {
      app: { isReady: () => true, getName: () => "Claude" },
      nativeTheme: { get shouldUseDarkColors() { return state.dark; } },
      nativeImage: { createFromPath: (p) => p },
      Tray,
    },
    NO: () => state.desktop,
    $b: () => state.menuBar !== false,
    wJ: () => "/res",
    aeo: () => null,
    n: { default: { join: (a, b) => a + "/" + b } },
    __cdbTrayAlwaysWhite: () => state.white,
  };
  if (v6) {
    Object.assign(ctx, {
      QD: () => state.desktop,
      jf: () => state.menuBar !== false,
      KM: () => "/res",
      k7s: () => undefined,
      UHs: () => undefined,
      Br: () => ({ [Symbol.dispose]() {} }),
    });
  }
  vm.createContext(ctx);
  vm.runInContext(text + (v6 ? "\n;Fec();" : "\n;xto();"), ctx);
  return { ctx, images, trays };
}

function driveHook(patched, v6, label, names0) {
  {
    const names = hookShape(patched, names0.sel, label);
    check(`${label}: hook calls the wrapper, not the raw update function`, names && names.wrapper, names0.wrapper);
    check(`${label}: hook sits before the update function`, names && names.update, names0.update);
    const state = { desktop: "kde", dark: false, white: false };
    const { ctx, images } = bootFixture(patched, state, v6);
    check(label + ": tray built with upstream's light-mode glyph", JSON.stringify(images), JSON.stringify([["new", "/res/" + BLACK]]));
    check(label + ": the booted bundle publishes the hook", typeof ctx.__cdbTrayRefresh, "function");
    // Without the hook the rest of this section has nothing to drive.
    if (typeof ctx.__cdbTrayRefresh !== "function") ctx.__cdbTrayRefresh = () => {};
    ctx.__cdbTrayRefresh();
    check(label + ": refresh with nothing changed does not re-set the image", images.length, 1);
    state.white = true;
    ctx.__cdbTrayRefresh();
    check(label + ": switch on + refresh -> white glyph", JSON.stringify(images[1]), JSON.stringify(["set", "/res/" + WHITE]));
    state.white = false;
    state.dark = true;
    ctx.__cdbTrayRefresh();
    check(label + ": switch off in dark mode stays white (upstream), no re-set", images.length, 2);
    state.dark = false;
    ctx.__cdbTrayRefresh();
    check(label + ": switch off in light mode -> black again", JSON.stringify(images[2]), JSON.stringify(["set", "/res/" + BLACK]));
  }
  {
    // The menu bar was off at boot (no tray), comes on, and the update throws
    // after the Tray exists. Through the wrapper the half-built tray is
    // destroyed and the update retried with the fallback (white) - a raw call
    // of the update function would leave the broken tray and throw.
    const state = { desktop: "kde", dark: false, white: false, menuBar: false };
    const { ctx, trays } = bootFixture(patched, state, v6);
    check(label + ": menu bar off at boot: no tray", trays.length, 0);
    if (typeof ctx.__cdbTrayRefresh !== "function") ctx.__cdbTrayRefresh = () => {};
    state.menuBar = true;
    state.toolTipThrows = true;
    let threw = false;
    try { ctx.__cdbTrayRefresh(); } catch { threw = true; }
    check(label + ": crash mid-create: the refresh does not throw", threw, false);
    check(label + ": crash mid-create: the half-built tray is destroyed", trays.length > 0 && trays[0].dead, true);
    check(label + ": crash mid-create: a second tray is built", trays.length, 2);
    check(
      "crash mid-create: it is live, current, and on the fallback (white) glyph",
      trays.length === 2 && !trays[1].dead && ctx[names0.trayVar] === trays[1] && trays[1].img === "/res/" + WHITE,
      true
    );
  }

}

const scratch = mkdtempSync(join(tmpdir(), "cdb-tray-theme-"));
try {
  accessSync(PATCH_BIN, constants.X_OK);
} catch {
  console.error(
    `SKIP: ${PATCH_BIN} is not compiled (run: make -C patches linux/fix_tray_icon_theme)`
  );
  rmSync(scratch, { recursive: true, force: true });
  process.exit(SKIP_EXIT);
}

try {
  section("[A0] the compiled patch applies to the 4.4212.0 shapes");
  const r1 = patchString(FIXTURE, scratch, "fixture.js");
  check("first run exits 0", r1.status, 0);
  check("no [FAIL] line", /\[FAIL\]/.test(r1.out), false);
  check("names reported", /__cdbTrayRefresh -> xto \(update Tto, selector wto\)/.test(r1.out), true);
  const patched = r1.text;
  check("patched output changed", patched !== FIXTURE, true);
  check(
    "png case asks the switch first, upstream stays the else branch",
    patched.includes(
      'case"png":return process.platform==="linux"&&globalThis.__cdbTrayAlwaysWhite?.()?"TrayIconLinux-Dark.png":(e||NO()==="gnome"||u.nativeTheme.shouldUseDarkColors?"TrayIconLinux-Dark.png":"TrayIconLinux.png")}}'
    ),
    true
  );
  let syntaxOk = true;
  try {
    execFileSync("node", ["--check", join(scratch, "fixture.js")], { stdio: "pipe" });
  } catch {
    syntaxOk = false;
  }
  check("patched fixture passes node --check", syntaxOk, true);

  section("[A1] idempotency: a second run changes nothing and exits 0");
  const r2 = runPatch(join(scratch, "fixture.js"));
  check("second run exits 0", r2.status, 0);
  check("second run reports both sub-patches present", (r2.out.match(/already present/g) || []).length, 2);
  check("second run leaves the file byte-identical", readFileSync(join(scratch, "fixture.js"), "utf8"), patched);

  section("[A2] a moved anchor fails loud");
  {
    const noUpdate = patchString('"use strict";' + SELECTOR + "function vto(){}", scratch, "no-update.js");
    check("no update function: exit 1", noUpdate.status, 1);
    check("no update function: says why", /\[FAIL\] tray refresh hook: 0 functions/.test(noUpdate.out), true);
    const noGuard = patchString(
      '"use strict";' + SELECTOR + UPDATE.replace("r!==X9&&", "") + WRAPPER,
      scratch,
      "no-guard.js"
    );
    check("update function without the setImage guard: exit 1", noGuard.status, 1);
    // The guard is looked for in the update function's own body only.
    const guardElsewhere = patchString(
      '"use strict";' + SELECTOR + UPDATE.replace("r!==X9&&", "") +
        "function zzz(){let r;r!==X9&&(Y9.setImage(r))}" + WRAPPER,
      scratch,
      "guard-elsewhere.js"
    );
    check("setImage guard only in a neighbour: exit 1", guardElsewhere.status, 1);
    check("setImage guard only in a neighbour: says why", /has no `r!==\.\.\.&&\.\.\.setImage\(` in its body/.test(guardElsewhere.out), true);
    const noWrapper = patchString('"use strict";' + SELECTOR + UPDATE, scratch, "no-wrapper.js");
    check("no crash-containment wrapper: exit 1", noWrapper.status, 1);
    check("no crash-containment wrapper: says why", /0 crash-containment wrappers/.test(noWrapper.out), true);
    const noRetry = patchString(
      '"use strict";' + SELECTOR + UPDATE + WRAPPER.replace("Tto(!0)", "Sto(e)"),
      scratch,
      "no-retry.js"
    );
    check("wrapper without the Tto(!0) retry: exit 1", noRetry.status, 1);
    const twoWrappers = patchString(
      '"use strict";' + SELECTOR + UPDATE + WRAPPER + WRAPPER.replace("function xto", "function xtp"),
      scratch,
      "two-wrappers.js"
    );
    check("two wrappers: exit 1", twoWrappers.status, 1);
    const exprPos = patchString('"use strict";' + SELECTOR + "var Q=" + UPDATE + ";" + WRAPPER, scratch, "expr.js");
    check("update function in expression position: exit 1", exprPos.status, 1);
    check("expression position: says why", /`=` before function Tto -- not a statement position/.test(exprPos.out), true);
    const atStart = patchString(UPDATE + SELECTOR + WRAPPER, scratch, "at-start.js");
    check("update function at the start of the file: exit 0", atStart.status, 0);
    const noSel = patchString('"use strict";' + UPDATE, scratch, "no-selector.js");
    check("no selector: exit 1", noSel.status, 1);
    check("no selector: no [OK] for the selector", /\[OK\] tray icon selector/.test(noSel.out), false);
    const twice = patchString('"use strict";' + SELECTOR + UPDATE + SELECTOR.replace("wto", "wtp"), scratch, "two.js");
    check("two selectors: exit 1", twice.status, 1);
  }

  section("[B] selector truth table on the patched fixture");
  {
    const pristine = extractSelector(FIXTURE);
    for (const c of matrix()) {
      check(`pristine upstream table, ${tag(c)}`, pick(pristine, { ...c, helper: undefined }), upstream(c));
    }
    truthTable(patched, "fixture");
  }

  section("[C] the refresh hook on the fixture");
  driveHook(patched, false, "fixture", { sel: "wto", wrapper: "xto", update: "Tto", trayVar: "Y9" });

  section("[A6] the compiled patch applies to the 6.28899.2 shapes (options-object selector + adapter)");
  {
    const r6 = patchString(FIXTURE6, scratch, "fixture6.js");
    check("6.28899.2: first run exits 0", r6.status, 0);
    check("6.28899.2: names reported", /__cdbTrayRefresh -> Fec \(update zec, selector E7s\)/.test(r6.out), true);
    check(
      "6.28899.2: png case asks the switch first, upstream stays the else branch",
      r6.text.includes(
        'case"png":return process.platform==="linux"&&globalThis.__cdbTrayAlwaysWhite?.()?"TrayIconLinux-Dark.png":(t||i()==="gnome"||n.shouldUseDarkColors?"TrayIconLinux-Dark.png":"TrayIconLinux.png")}}'
      ),
      true
    );
    let ok6 = true;
    try {
      execFileSync("node", ["--check", join(scratch, "fixture6.js")], { stdio: "pipe" });
    } catch {
      ok6 = false;
    }
    check("6.28899.2: node --check", ok6, true);
    const r6b = runPatch(join(scratch, "fixture6.js"));
    check("6.28899.2: second run exits 0, byte-identical", r6b.status === 0 && readFileSync(join(scratch, "fixture6.js"), "utf8") === r6.text, true);
    const noAdapterFwd = patchString(FIXTURE6.replace("safeIcon:e,", "safeIcon:!1,"), scratch, "fixture6-nofwd.js");
    check("6.28899.2: adapter that does not forward its parameter: exit 1", noAdapterFwd.status, 1);
    truthTable(r6.text, "fixture6");
    driveHook(r6.text, true, "fixture6", { sel: "E7s", wrapper: "Fec", update: "zec", trayVar: "Z9" });
  }

  section("[D] the real extract");
  {
    let chunk = null;
    if (existsSync(BUILD_DIR)) {
      for (const f of readdirSync(BUILD_DIR)) {
        if (!/^index.*\.js$/.test(f)) continue;
        const t = readFileSync(join(BUILD_DIR, f), "utf8");
        if (t.includes("TrayIconLinux-Dark.png")) { chunk = { f, t }; break; }
      }
    }
    if (!chunk) {
      console.log(`  SKIP no extract with the tray selector under ${BUILD_DIR}`);
    } else if (chunk.t.includes("__cdbTray")) {
      console.log(`  SKIP ${chunk.f} is already patched - re-extract a pristine bundle`);
    } else {
      const r = patchString(chunk.t, scratch, chunk.f);
      check(`${chunk.f}: patch exits 0`, r.status, 0);
      let ok = true;
      try {
        execFileSync("node", ["--check", join(scratch, chunk.f)], { stdio: "pipe" });
      } catch {
        ok = false;
      }
      check(`${chunk.f}: node --check`, ok, true);
      const pristine = extractSelector(chunk.t);
      check("extract: pristine selector found", !!pristine, true);
      if (pristine) {
        for (const c of matrix()) {
          check(`extract: pristine == upstream table, ${tag(c)}`, pick(pristine, { ...c, helper: undefined }), upstream(c));
        }
      }
      truthTable(r.text, "extract");
      const sel = extractSelector(r.text);
      if (sel) hookShape(r.text, sel.name, "extract");
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

// ---------------------------------------------------------------- [E]
section("[E] Extra settings: trayIconAlwaysWhite read / write / lock");
{
  const require2 = createRequire(import.meta.url);
  let extraOk = true;
  try {
    accessSync(EXTRA_BIN, constants.X_OK);
  } catch {
    extraOk = false;
  }
  if (!extraOk) {
    console.log("  FAIL patches/core/add_feature_extra_settings is not compiled (run: make -C patches)");
    failures.push("extra settings binary missing");
  } else {
    const dir = mkdtempSync(join(tmpdir(), "cdb-tray-extra-"));
    const mod = join(dir, "extra.cjs");
    // The relaunch stand-in is what the settings patch's second sub-patch needs
    // (see test-deployment-main.mjs); never called here.
    writeFileSync(
      mod,
      '"use strict";\nfunction FHa(e=[]){let t=G().type==="3p"&&ou()==="1p"?[...e,j$t]:e;a.app.isPackaged?Mj(!0,t):fj(t)}\n' +
        // ...and the navigation / VM-probe capture anchors (sub-patches C, D).
        'var Hrr,Urr;function Yrr(){return Urr??=(async()=>{let t,n,r,s;return Hrr={qemuPath:t,firmwarePath:n,virtiofsdPath:r,virtiofsdAptInstallable:!0,kvm:s},Hrr})(),Urr}function Xrr(){return Hrr}\n' +
        'function nav0(){let Uy=go(Hy,"Navigation",Xy,{events:[["navigate",[["path",I]]]]});return Uy}\n'
    );
    try { chmodSync(EXTRA_BIN, 0o755); } catch {}
    execFileSync(EXTRA_BIN, [mod], { stdio: "ignore" });

    const userData = join(dir, "Claude");
    mkdirSync(userData, { recursive: true });
    const json = join(userData, "claude-desktop-extra.json");
    const jsonc = join(userData, "claude-desktop-extra.jsonc");
    const handlers = {};
    const Module = require2("module");
    const fakeElectron = {
      app: { getPath: () => userData, on: () => {}, once: () => {}, relaunch: () => {}, exit: () => {} },
      ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; }, removeHandler: () => {} },
      shell: { openPath: () => Promise.resolve(""), showItemInFolder: () => {} },
    };
    const orig = Module._load;
    Module._load = function (req, ...rest) {
      return req === "electron" ? fakeElectron : orig.call(this, req, ...rest);
    };
    const diag = [];
    globalThis.__cdbDiag = (m) => diag.push(m);
    delete globalThis.__cdbTrayRefresh;
    delete globalThis.__cdbTrayAlwaysWhite;
    delete globalThis.__cdbCuAxElements;
    try {
      require2(mod);
    } finally {
      Module._load = orig;
    }
    const ev = {
      sender: { isDestroyed: () => false, getURL: () => "https://claude.ai/settings" },
      senderFrame: { parent: null },
    };
    const call = async (ch, ...a) => handlers[ch](ev, ...a);
    const readJson = () => JSON.parse(readFileSync(json, "utf8"));

    check("helper installed on Linux", typeof globalThis.__cdbTrayAlwaysWhite, "function");
    check("clean profile: helper says off", globalThis.__cdbTrayAlwaysWhite(), false);
    check("both channels registered", !!handlers["cdb-tray:read"] && !!handlers["cdb-tray:set"], true);

    let r = await call("cdb-tray:read");
    check("without the tray patch: read refuses", r.ok === false && /not installed/.test(r.error), true);
    r = await call("cdb-tray:set", true);
    check("without the tray patch: set refuses and writes nothing", r.ok === false && !existsSync(json), true);

    let refreshes = 0;
    globalThis.__cdbTrayRefresh = () => { refreshes++; };
    r = await call("cdb-tray:read");
    check("read: off by default, not locked", JSON.stringify([r.ok, r.enabled, r.lockedByJsonc]), "[true,false,null]");

    writeFileSync(json, JSON.stringify({ activeTheme: "nord" }, null, 2));
    r = await call("cdb-tray:set", true);
    check("set(true): ok", r.ok, true);
    check("set(true): writes the key, keeps the others", JSON.stringify(readJson()), '{"activeTheme":"nord","trayIconAlwaysWhite":true}');
    check("set(true): refreshes the tray once", refreshes, 1);
    check("set(true): reports the refresh", r.refreshed, true);
    check("set(true): helper now says on", globalThis.__cdbTrayAlwaysWhite(), true);
    r = await call("cdb-tray:read");
    check("read after set(true)", JSON.stringify([r.enabled, r.lockedByJsonc]), "[true,null]");

    r = await call("cdb-tray:set", false);
    check("set(false): removes the key (off = absent)", JSON.stringify(readJson()), '{"activeTheme":"nord"}');
    check("set(false): refreshes again", refreshes, 2);
    check("set(false): helper says off", globalThis.__cdbTrayAlwaysWhite(), false);

    r = await call("cdb-tray:set", "yes");
    check("non-boolean refused", r.ok === false && /boolean/.test(r.error), true);
    check("non-boolean: no refresh", refreshes, 2);

    globalThis.__cdbTrayRefresh = () => { throw new Error("tray gone"); };
    r = await call("cdb-tray:set", true);
    check("refresh throwing: setting still saved", JSON.stringify([r.ok, r.refreshed, readJson().trayIconAlwaysWhite]), "[true,false,true]");
    globalThis.__cdbTrayRefresh = () => { refreshes++; };

    // The .jsonc is human-owned and wins: comments and a trailing comma included.
    writeFileSync(jsonc, '{\n  // hand-edited\n  "trayIconAlwaysWhite": false,\n}\n');
    check(".jsonc false beats .json true: helper off", globalThis.__cdbTrayAlwaysWhite(), false);
    r = await call("cdb-tray:read");
    check(".jsonc: read reports the file's value, locked", JSON.stringify([r.enabled, r.lockedByJsonc]), "[false,true]");
    const before = readFileSync(json, "utf8");
    r = await call("cdb-tray:set", true);
    check(".jsonc: set refused as locked", r.ok === false && r.lockedByJsonc === true, true);
    check(".jsonc: .json untouched, no refresh", readFileSync(json, "utf8") === before && refreshes === 2, true);
    writeFileSync(jsonc, '{ "trayIconAlwaysWhite": true }');
    check(".jsonc true: helper on even with .json off", (writeFileSync(json, "{}"), globalThis.__cdbTrayAlwaysWhite()), true);
    writeFileSync(jsonc, '{ "trayIconAlwaysWhite": "yes" }');
    r = await call("cdb-tray:read");
    check("a non-boolean in the .jsonc does not lock", JSON.stringify([r.enabled, r.lockedByJsonc]), "[false,null]");

    // --- computerUseAxElements (issue #306): same pref shape, no refresh hook ---
    writeFileSync(json, JSON.stringify({ activeTheme: "nord" }, null, 2));
    rmSync(jsonc, { force: true });
    check("cu-ax: helper installed on Linux", typeof globalThis.__cdbCuAxElements, "function");
    check("cu-ax: clean profile: helper says off", globalThis.__cdbCuAxElements(), false);
    check("cu-ax: channels registered", !!handlers["cdb-cu-ax:read"] && !!handlers["cdb-cu-ax:set"], true);
    r = await call("cdb-cu-ax:read");
    check("cu-ax: read off by default, not locked", JSON.stringify([r.ok, r.enabled, r.lockedByJsonc]), "[true,false,null]");
    r = await call("cdb-cu-ax:set", true);
    check("cu-ax: set(true) writes the key, keeps the others", JSON.stringify(readJson()), '{"activeTheme":"nord","computerUseAxElements":true}');
    check("cu-ax: helper now says on", globalThis.__cdbCuAxElements(), true);
    r = await call("cdb-cu-ax:set", false);
    check("cu-ax: set(false) removes the key", JSON.stringify(readJson()), '{"activeTheme":"nord"}');
    r = await call("cdb-cu-ax:set", "yes");
    check("cu-ax: non-boolean refused", r.ok === false && /boolean/.test(r.error), true);
    writeFileSync(jsonc, '{\n  // hand-edited\n  "computerUseAxElements": true,\n}\n');
    check("cu-ax: .jsonc true: helper on", globalThis.__cdbCuAxElements(), true);
    r = await call("cdb-cu-ax:read");
    check("cu-ax: .jsonc locks the row", JSON.stringify([r.enabled, r.lockedByJsonc]), "[true,true]");
    const cuBefore = readFileSync(json, "utf8");
    r = await call("cdb-cu-ax:set", false);
    check("cu-ax: set refused as locked, .json untouched", r.ok === false && r.lockedByJsonc === true && readFileSync(json, "utf8") === cuBefore, true);
    writeFileSync(jsonc, '{ "computerUseAxElements": "yes" }');
    r = await call("cdb-cu-ax:read");
    check("cu-ax: a non-boolean in the .jsonc does not lock", JSON.stringify([r.enabled, r.lockedByJsonc]), "[false,null]");
    check("cu-ax: tray key and cu-ax key are independent", (writeFileSync(jsonc, '{ "trayIconAlwaysWhite": true }'), globalThis.__cdbCuAxElements()), false);

    rmSync(dir, { recursive: true, force: true });
    delete globalThis.__cdbTrayRefresh;
    delete globalThis.__cdbTrayAlwaysWhite;
  }

  // The bridge: two fixed methods, a boolean only.
  const calls = [];
  let api = null;
  vm.runInNewContext(readFileSync(join(ROOT, "js", "extra_settings_bridge.js"), "utf8"), vm.createContext({
    require: () => ({
      contextBridge: { exposeInMainWorld: (_n, a) => { api = a; } },
      ipcRenderer: { invoke: (...a) => { calls.push(a); return Promise.resolve({ ok: true }); } },
    }),
  }));
  api.trayIconRead();
  api.trayIconSet("yes");
  api.trayIconSet(true);
  check("bridge: fixed channels, boolean only", JSON.stringify(calls), '[["cdb-tray:read"],["cdb-tray:set",false],["cdb-tray:set",true]]');
  calls.length = 0;
  api.cuAxRead();
  api.cuAxSet("yes");
  api.cuAxSet(true);
  check("bridge: cu-ax fixed channels, boolean only", JSON.stringify(calls), '[["cdb-cu-ax:read"],["cdb-cu-ax:set",false],["cdb-cu-ax:set",true]]');

  // The page row: wired to those methods, in the Community list, plain dashes.
  const page = readFileSync(join(ROOT, "js", "extra_settings_page.js"), "utf8");
  const row = /function renderTrayIconRow\(panel\) \{[\s\S]*?\n {2}\}\n/.exec(page);
  check("page: renderTrayIconRow exists", !!row, true);
  if (row) {
    check("page: row reads/writes the bridge methods", /read: "trayIconRead",\s*write: "trayIconSet"/.test(row[0]), true);
    check("page: title as specified", /title: "Always use the white tray icon"/.test(row[0]), true);
    check("page: no em-dash in the row", row[0].includes("—"), false);
  }
  check("page: row is in FEATURE_GROUPS", /var FEATURE_GROUPS = [\s\S]*?renderTrayIconRow/.test(page), true);
  const axRow = /function renderCuAxRow\(panel\) \{[\s\S]*?\n {2}\}\n/.exec(page);
  check("page: renderCuAxRow exists", !!axRow, true);
  if (axRow) {
    check("page: cu-ax row reads/writes the bridge methods", /read: "cuAxRead",\s*write: "cuAxSet"/.test(axRow[0]), true);
    check("page: cu-ax row title and Experimental badge", /title: "Computer Use: read app controls \(accessibility\)",\s*(\/\/[^\n]*\n\s*)?sharedSection: true,\s*badge: "Experimental"/.test(axRow[0]), true);
    check("page: cu-ax row hidden on Linux-only refusal", /hideIf:[^\n]*Linux only/.test(axRow[0]), true);
    check("page: cu-ax row joins the Options section (no second header)", /sharedSection: true/.test(axRow[0]) && /if \(!spec\.sharedSection\) panel\.appendChild\(head\)/.test(page), true);
    check("page: no em-dash in the cu-ax row", axRow[0].includes("\u2014"), false);
  }
  // Cowork (Linux) and Computer Use have their own Extra entries, between
  // Community and Models. The Computer Use page is the status block, then the
  // Options section with the switches in this order. None of them is left in Community Features.
  const navKinds = ((/var NAV_ITEMS = \[([\s\S]*?)\n {2}\];/.exec(page) || [])[1] || "").match(/kind: "(\w+)"/g) || [];
  check("page: nav order themes, features, cowork, cu, models, shortcuts, flags, deploy", navKinds.join(","),
    'kind: "themes",kind: "features",kind: "cowork",kind: "cu",kind: "models",kind: "shortcuts",kind: "flags",kind: "deploy"');
  check("page: the cowork and cu entries are labelled Cowork (Linux) and Computer Use and not carried on Windows",
    /\{ kind: "cowork", label: "Cowork \(Linux\)", icon: ICON_COWORK, tooltip: "Cowork on Linux" \},\s*\{ kind: "cu", label: "Computer Use", icon: ICON_CU, tooltip: "Computer Use on Linux" \}/.test(page) && /var WINDOWS_NAV = \{ models: true \};/.test(page) &&
    /cowork: renderCowork,\s*cu: renderCu,/.test(page), true);
  check("page: CU_ROWS is Code sessions, ask before control, Escape stops Computer Use, background display, wlroots-bridge, read app controls, the glow, then the drawn cursor",
    /var CU_ROWS = \[\s*renderCuCodeSessionsRow,\s*renderCuAskRow,\s*renderCuEscapeAbortCuRow,\s*renderCuBackgroundRow,\s*renderCuWlrootsRow,\s*renderCuAxRow,\s*renderCuGlowRow,\s*renderCuDrawnCursorRow\s*\];/.test(page), true);
  check("page: no Computer Use row left in FEATURE_GROUPS",
    /var FEATURE_GROUPS = [\s\S]*?renderCu(Status|Background|Ax)/.test(page) || /function renderCuStatusRow\b/.test(page), false);
  const cuOptionFns = ["renderCuBackgroundRow", "renderCuWlrootsRow", "renderCuAskRow", "renderCuAxRow", "renderCuGlowRow"]
    .map((fn) => new RegExp("function " + fn + "\\([\\s\\S]*?\\n {2}\\}\\n").exec(page));
  check("page: the five switches share the one Options heading",
    (page.match(/section: "Options"/g) || []).length === 5 &&
    cuOptionFns.every((m) => !!m && /section: "Options"/.test(m[0]) && /sharedSection: true/.test(m[0])) &&
    !/section: "Computer Use"/.test(page), true);
  const cuPage = /function renderCu\(panel(?:, target)?\) \{[\s\S]*?\n {2}\}\n/.exec(page);
  check("page: renderCu draws the status block first, then the Options heading, then CU_ROWS",
    !!cuPage && (() => {
      const t = cuPage[0];
      const i = [t.indexOf("renderCuStatusBlock(panel"), t.indexOf('"Options"'), t.indexOf("CU_ROWS.forEach")];
      return i.every((x) => x > 0) && i[0] < i[1] && i[1] < i[2];
    })(), true);
  check("page: no Back button on the Computer Use page", !!cuPage && !/cdbx-cubg-back|Back to/.test(cuPage[0]), true);
}

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.log("  - " + f);
  process.exit(1);
}
