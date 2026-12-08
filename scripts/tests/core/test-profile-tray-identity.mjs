#!/usr/bin/env node
// patches/core/fix_profile_tray_identity.nim: on Linux with a named profile
// (CLAUDE_PROFILE set, non-"default", [A-Za-z0-9_-]+), suffix the main tray
// tooltip with " (PROFILE)" and prepend a disabled "Claude (PROFILE)" header
// + separator to the main tray context menu.
//
// WHY THIS EXISTS
// ---------------
// Upstream creates the main tray with `setToolTip(app.getName())` ("Claude")
// and a context menu starting with "Show App". Chromium derives SNI `Id`
// (`Claude_status_icon_1`) from `app.getName()`, and changing `app.setName()`
// per profile would break `os_crypt` (`safeStorage`/keyring) decryption for
// existing logged-in profiles. Suffixing the tooltip covers hover trays
// (Quickshell, waybar, KDE Plasma, X11 XEmbed), and the disabled menu header
// covers click-to-menu tray hosts (GNOME AppIndicator).
//
// Exit codes follow the repo convention: 0 = PASS, 3 = SKIP, other = FAIL.

import {
  accessSync,
  constants,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const BIN = process.env.CDB_PATCH_BIN || path.join(ROOT, "patches", "core", "fix_profile_tray_identity");
const LEFT_CLICK_BIN = path.join(ROOT, "patches", "linux", "fix_tray_left_click");

let pass = 0;
const failures = [];
const J = JSON.stringify;
function check(label, actual, expected) {
  if (J(actual) === J(expected)) {
    pass++;
    console.log(`  PASS ${label} -> ${J(actual)}`);
  } else {
    failures.push(label);
    console.log(`  FAIL ${label} -> got ${J(actual)}, expected ${J(expected)}`);
  }
}
function section(t) {
  console.log("\n" + t);
}

try {
  accessSync(BIN, constants.X_OK);
} catch {
  console.log(`SKIP: ${BIN} not compiled (cd patches && make)`);
  process.exit(3);
}

const scratch = mkdtempSync(path.join(os.tmpdir(), "cdb-profile-tray-"));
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

// Upstream shapes (v18.35363.2):
// - Z6a / Q6a tooltip helper
// - aia / m0c / twl / nwl context-menu builder + diffing
// - cwl tray creation & destroy/recreate lifecycle
// - Show App handler + restore routine (for composition with fix_tray_left_click)
const FIXTURE = `"use strict";
var oo=null,Z9=null,Q9=null,$9=null,ZCl=[],QCl=32,$Cl=!1,ewl=!1,X6a=null;
function H(){return{formatMessage:m=>m.defaultMessage}}
function mo(){}
function tb(){}
function ywi(){}
function Kz(){tb();let e=oo;!e||e.isDestroyed()||(e.isMinimized()?(e.restore(),e.focus()):e.isVisible()?e.focus():(mo(),e.show()))}
function Ewi(){ywi("tray_menu"),Kz()}
function Z6a(){X6a&&!X6a.isDestroyed()&&X6a.setToolTip(u.app.getName())}
function Q6a(e){X6a=e,Z6a()}
function aia(e){let t=[];for(let n of e)n.visible!==!1&&(n.type!=="separator"||t.length!==0&&t[t.length-1]?.type!=="separator")&&t.push(n);for(;t.length>0&&t[t.length-1]?.type==="separator";)t.pop();return t}
function m0c(){let e=aia([{label:H().formatMessage({defaultMessage:"Show App",id:"DQTgg21B7g"}),click:()=>Ewi()},{type:"separator"},{label:H().formatMessage({defaultMessage:"Quit",id:"dKX0bpR+a2"}),click:()=>{}}]);return u.Menu.buildFromTemplate(e)}
function twl(){if(!Z9||Z9.isDestroyed())return;let e=m0c();$Cl&&$9&&nwl(e)===nwl($9)||($9&&(ZCl.push($9),ZCl.length>QCl&&ZCl.shift()),$9=e,Z9.setContextMenu($9),$Cl=!0)}
function nwl(e){return JSON.stringify(e.items.map(e=>[e.type,e.label,e.enabled,e.visible,e.checked]))}
function cwl(enabled){let i="TrayIconLinux-Dark.png";if(!enabled){Z9&&!Z9.isDestroyed()&&(ZCl=[],$Cl=!1,Z9.destroy()),Z9=null,Q9=null;return}if(Z9&&!Z9.isDestroyed()){i!==Q9&&(Z9.setImage(u.nativeImage.createFromPath(i)),Q9=i);return}ZCl=[],$Cl=!1,Z9=new u.Tray(u.nativeImage.createFromPath(i)),Q6a(Z9),Q9=i,ewl=!0,$9=m0c(),Z9.setContextMenu($9),$Cl=!0}
`;

function runBin(bin, name, src) {
  const f = path.join(scratch, name);
  writeFileSync(f, src);
  const r = spawnSync(bin, [f], { encoding: "utf8" });
  return {
    file: f,
    status: r.status,
    out: (r.stdout || "") + (r.stderr || ""),
    text: readFileSync(f, "utf8"),
  };
}

function boot(src, { platform = "linux", profile, appName = "Claude", visible = true, focused = false } = {}) {
  const logs = [];
  const trayHandlers = {};
  const appHandlers = {};
  const trays = [];
  const winEvents = [];
  class Tray {
    constructor(img) {
      this.img = img;
      this.destroyed = false;
      this.tooltips = [];
      this.menus = [];
      trays.push(this);
    }
    isDestroyed() {
      return this.destroyed;
    }
    destroy() {
      this.destroyed = true;
    }
    setImage(img) {
      this.img = img;
    }
    setToolTip(t) {
      this.tooltips.push(t);
    }
    setContextMenu(m) {
      this.menus.push(m);
    }
    on(ev, fn) {
      (trayHandlers[ev] ||= []).push(fn);
      return this;
    }
    emit(ev, ...args) {
      for (const fn of trayHandlers[ev] || []) fn(...args);
    }
  }
  const win = {
    visible,
    focused,
    isDestroyed: () => false,
    isMinimized: () => false,
    isVisible: () => win.visible,
    isFocused: () => win.focused,
    close: () => {
      win.visible = false;
      win.focused = false;
      winEvents.push("close");
    },
    show: () => {
      win.visible = true;
      winEvents.push("show");
    },
    focus: () => {
      win.focused = true;
      winEvents.push("focus");
    },
    restore: () => {
      winEvents.push("restore");
    },
  };
  const env = profile !== undefined ? { CLAUDE_PROFILE: profile } : {};
  const sb = {
    u: {
      Tray,
      nativeImage: { createFromPath: (p) => ({ p }) },
      Menu: { buildFromTemplate: (items) => ({ items }) },
      app: {
        getName: () => appName,
        on: (ev, fn) => {
          (appHandlers[ev] ||= []).push(fn);
        },
      },
    },
    process: { platform, env },
    console,
    __cdbDiag: (m) => logs.push(m),
  };
  sb.globalThis = sb;
  vm.runInContext(src + ";oo=__win;globalThis.__cwl=cwl;globalThis.__twl=twl;", vm.createContext(Object.assign(sb, { __win: win })));
  sb.__cwl(true);
  return {
    sb,
    trays,
    tray: trays[0],
    logs,
    winEvents,
    refreshMenu: () => sb.__twl(),
    toggleTray: (on) => sb.__cwl(on),
  };
}

// ---- [0] TDD baseline: unpatched fixture lacks profile tray identity --------
section("[0] unpatched fixture fails named-profile expectations");
{
  const b = boot(FIXTURE, { profile: "work" });
  check("unpatched tooltip is plain 'Claude'", b.tray.tooltips.at(-1), "Claude");
  check("unpatched menu starts with 'Show App'", b.tray.menus.at(-1).items[0].label, "Show App");
}

// ---- [1] Patch application, idempotency, and fail-loud guards ----------------
section("[1] patch applies cleanly, is idempotent, and fails loud on broken state");
const p = runBin(BIN, "index.js", FIXTURE);
check("applies cleanly", [p.status, /Sub-patch A/.test(p.out), /Sub-patch B/.test(p.out)], [0, true, true]);
check("node --check passes on patched fixture", spawnSync(process.execPath, ["--check", p.file], { encoding: "utf8" }).status, 0);

const p2 = runBin(BIN, "index-again.js", p.text);
check("second run is idempotent and unchanged", [p2.status, /already present/.test(p2.out), p2.text === p.text], [0, true, true]);

const onlyTip = runBin(BIN, "only-tip.js", p.text.replace("/*__cdb_profile_tray_menu_v1__*/", "/*removed*/"));
check("half-patched (missing menu marker) fails loud", [onlyTip.status !== 0, /partial\/corrupted/.test(onlyTip.out)], [true, true]);

const onlyMenu = runBin(BIN, "only-menu.js", p.text.replace("/*__cdb_profile_tray_tip_v1__*/", "/*removed*/"));
check("half-patched (missing tip marker) fails loud", [onlyMenu.status !== 0, /partial\/corrupted/.test(onlyMenu.out)], [true, true]);

const noTipAnchor = runBin(BIN, "no-tip.js", FIXTURE.replace("X6a.setToolTip(", "X6a.other("));
check("missing tooltip anchor fails loud", noTipAnchor.status !== 0, true);

const noMenuAnchor = runBin(BIN, "no-menu.js", FIXTURE.replace("Show App", "Other App"));
check("missing menu anchor fails loud", noMenuAnchor.status !== 0, true);

// ---- [2] Default profile, invalid names, and non-Linux -----------------------
section("[2] default profile, invalid names, and non-Linux stay untouched");
for (const [label, opts] of [
  ["CLAUDE_PROFILE unset", {}],
  ["CLAUDE_PROFILE empty", { profile: "" }],
  ["CLAUDE_PROFILE='default'", { profile: "default" }],
  ["invalid traversal '../bad'", { profile: "../bad" }],
  ["invalid space 'a b'", { profile: "a b" }],
  ["invalid slash 'work/1'", { profile: "work/1" }],
  ["win32 with CLAUDE_PROFILE='work'", { platform: "win32", profile: "work" }],
  ["darwin with CLAUDE_PROFILE='work'", { platform: "darwin", profile: "work" }],
]) {
  const b = boot(p.text, opts);
  const items = b.tray.menus.at(-1).items;
  check(`${label}: tooltip`, b.tray.tooltips.at(-1), "Claude");
  check(`${label}: first menu item`, items[0].label, "Show App");
  check(`${label}: no leading separator`, items[0].type !== "separator", true);
}

// ---- [3] Named profiles on Linux ---------------------------------------------
section("[3] named profiles on Linux get tooltip + disabled menu header");
for (const prof of ["work", "work-2", "my_prof"]) {
  const b = boot(p.text, { profile: prof });
  const items = b.tray.menus.at(-1).items;
  check(`profile '${prof}' tooltip`, b.tray.tooltips.at(-1), `Claude (${prof})`);
  check(`profile '${prof}' menu[0]`, { label: items[0].label, enabled: items[0].enabled }, { label: `Claude (${prof})`, enabled: false });
  check(`profile '${prof}' menu[1] separator`, items[1].type, "separator");
  check(`profile '${prof}' menu[2] Show App`, items[2].label, "Show App");
}

{
  const b = boot(p.text, { profile: "work" });
  check("diagnostic logged once on first call", b.logs, ['[profile-tray] tooltip="Claude (work)" (profile=work)']);
  const countBefore = b.tray.menus.length;
  b.refreshMenu();
  check("twl()/nwl() menu diffing skips duplicate setContextMenu", b.tray.menus.length, countBefore);
}

// ---- [4] Tray destroy & recreate ---------------------------------------------
section("[4] tray destroy and recreate re-applies tooltip and menu header");
{
  const b = boot(p.text, { profile: "work" });
  b.toggleTray(false);
  check("first tray destroyed", b.tray.isDestroyed(), true);
  b.toggleTray(true);
  check("new tray created", b.trays.length, 2);
  const t2 = b.trays[1];
  check("recreated tray tooltip", t2.tooltips.at(-1), "Claude (work)");
  check("recreated tray menu[0]", { label: t2.menus.at(-1).items[0].label, enabled: t2.menus.at(-1).items[0].enabled }, { label: "Claude (work)", enabled: false });
  check("diagnostic still logged only once across recreate", b.logs.length, 1);
}

// ---- [5] Composition with fix_tray_left_click --------------------------------
section("[5] composes cleanly with fix_tray_left_click");
try {
  accessSync(LEFT_CLICK_BIN, constants.X_OK);
  const c = runBin(LEFT_CLICK_BIN, "composed.js", p.text);
  check("fix_tray_left_click applies after fix_profile_tray_identity", c.status, 0);
  const b = boot(c.text, { profile: "work", visible: true, focused: true });
  check("composed tooltip", b.tray.tooltips.at(-1), "Claude (work)");
  check("composed menu[0]", b.tray.menus.at(-1).items[0].label, "Claude (work)");
  b.tray.emit("click");
  check("composed left-click toggles focused window closed", b.winEvents, ["close"]);
} catch {
  console.log("  INFO fix_tray_left_click binary not built; skipping composition sub-check");
}

// ---- [6] Real pristine v18.35363.2 bundle ------------------------------------
section("[6] real pristine bundle check (tmp/app.asar.contents)");
const viteDir = path.join(ROOT, "tmp", "app.asar.contents", ".vite", "build");
if (existsSync(path.join(viteDir, "index.js"))) {
  const parts = ["index.js", ...readdirSync(viteDir).filter((f) => /^index.*\.chunk-.*\.js$/.test(f)).sort()];
  const origParts = parts.map((part) => readFileSync(path.join(viteDir, part), "utf8"));
  const markerFor = (n) => `\n/*__CDB_SPLIT__${n}__*/\n`;
  let blob = origParts[0];
  for (let i = 1; i < parts.length; i++) {
    blob += markerFor(parts[i]) + origParts[i];
  }
  const staged = path.join(scratch, "real-index.js");
  writeFileSync(staged, blob);

  const r1 = spawnSync(BIN, [staged], { encoding: "utf8" });
  check("applies to real pristine bundle", r1.status, 0);
  const splitParts = readFileSync(staged, "utf8").split(/\n\/\*__CDB_SPLIT__[^*\n]+?__\*\/\n/);
  check("split part count preserved", splitParts.length, parts.length);
  const changedIdx = [];
  for (let i = 0; i < splitParts.length; i++) {
    if (splitParts[i] !== origParts[i]) changedIdx.push(i);
  }
  check("exactly 1 chunk modified", changedIdx.length, 1);
  const synFailures = [];
  for (const i of changedIdx) {
    const pf = path.join(scratch, `real-part-${i}.js`);
    writeFileSync(pf, splitParts[i]);
    if (spawnSync(process.execPath, ["--check", pf], { encoding: "utf8" }).status !== 0) {
      synFailures.push(parts[i]);
    }
  }
  check("node --check passes on modified chunk", synFailures, []);
  const r2 = spawnSync(BIN, [staged], { encoding: "utf8" });
  check("idempotent on real bundle", [r2.status, /already present/.test(r2.stdout)], [0, true]);

  if (existsSync(LEFT_CLICK_BIN)) {
    const r3 = spawnSync(LEFT_CLICK_BIN, [staged], { encoding: "utf8" });
    check("fix_tray_left_click applies on real bundle afterwards", r3.status, 0);
  }
} else {
  console.log("  INFO tmp/app.asar.contents/.vite/build/index.js not present; skipping real-bundle check");
}

console.log(`\nSUMMARY: ${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
