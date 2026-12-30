#!/usr/bin/env node
// The three Linux titlebar modes emitted by patches/linux/fix_native_frame.nim.
//
// WHY THIS EXISTS
// ---------------
// One patched asar serves all three modes, because the patch does not bake a
// decision into the bundle - it emits runtime expressions and lets Electron
// resolve them per launch:
//
//   mode        | condition
//   ------------+--------------------------------------------------------------
//   native      | linux && NATIVE_ON
//   bare        | linux && !NATIVE_ON && BARE_ON
//   integrated  | linux && !NATIVE_ON && !BARE_ON                    (default)
//
// Precedence (native wins) lives only in this patch - which is why bare tests
// !NATIVE_ON and not merely BARE_ON. The injected readers stay dumb and each
// answers only "is my mode requested", so BARE_ON is deliberately still true
// when native is also on.
//
// A green patch run only proves the regexes matched. What it cannot prove is
// that the emitted ternaries RESOLVE to the right BrowserWindow options - and
// the option values are the whole feature. So this harness runs the real
// compiled patch binary over a fixture built from the live upstream shapes
// (v1.49585.0), then evaluates the patched main-window options object once per
// mode-request combination with process/electron/readers shimmed, and asserts
// the resulting values.
//
// THE INVARIANT THIS EXISTS TO PROTECT: bare mode must set BOTH
// titleBarOverlay:false AND hasShadow:false. Chromium (Electron 44.3.0) decides
// whether to paint its own window border with
//
//   wants_frame_ = !IsTranslucent() && (HasShadow() || IsWindowControlsOverlayEnabled())
//
// so a frameless window keeps a 4px painted border on xfwm4 / i3 / Awesome
// unless WCO is off AND the shadow is off. Turning WCO off on its own is not
// enough - measured 2026-09-09. A future refactor that drops `hasShadow:false`
// as "redundant" would silently restore that border, which is exactly the bug
// bare mode was added to remove. See section [3].
//
// TWO SURFACES. Each mode is requested either by a persisted config key (the
// Settings toggles) or by the launcher's env var, and the patch resolves both at
// window-construction time through a reader the community patch injects:
//
//   (globalThis.__cdbNativeTb ? !!globalThis.__cdbNativeTb() : process.env.CLAUDE_NATIVE_TITLEBAR==="1")
//
// The reader resolves the config key against the env var, so when it is present
// it is the single authority and the `: process.env...` arm is not consulted.
// Sections [1]-[6] run with the readers ABSENT - the degradation path. Sections
// [9]-[10] run with them present as stubs, which is the path users actually
// hit. Section [0b] pins the guard that makes the absent case degrade instead
// of crash, and runs first so a lost guard is reported by name rather than
// crashing [1].
//
// Sections [13]-[14] drop the stubs and load the REAL reader source,
// js/window_controls_pref.js, against a fixture config dir and a controlled
// process.env - that is where the env-vs-config truth table and the memo
// contract are pinned. See the comment above section [13].
//
// Exit codes follow the repo convention: 0 = PASS, 3 = SKIP, other = FAIL.

import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  accessSync,
  constants,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { checkSettingsWriter } from "../lib/settings-writer.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const PATCH_BIN = join(ROOT, "patches", "linux", "fix_native_frame");
const SKIP_EXIT = 3;

// ---------------------------------------------------------------- reporting
let pass = 0;
const failures = [];

function check(label, actual, expected) {
  if (actual === expected) {
    console.log(`  PASS ${label} -> ${fmt(actual)}`);
    pass++;
    return;
  }
  console.log(`  FAIL ${label} -> got ${fmt(actual)}, expected ${fmt(expected)}`);
  failures.push(label);
}

function fmt(v) {
  if (typeof v === "string") return JSON.stringify(v);
  if (v && typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function countOf(haystack, needle) {
  return haystack.split(needle).length - 1;
}

function section(title) {
  console.log("\n" + title);
}

// ---------------------------------------------------------------- fixture
// A minimal script carrying the two sites fix_native_frame targets, copied from
// the live bundle so the minified shapes are upstream's own rather than
// invented. Shapes are upstream's (v6.28899.2, index.chunk-CMMDcOF6.js), some
// identifiers renamed to the sandbox's stubs; the patch captures them by
// wildcard, so the exact spellings do not matter - what matters is the SHAPE
// around them.
//
//   1. the titleBarOverlay style helper (patch 2's target): the window's own
//      theme `o`, the plain color `s`, and `c=n?...:r?e0n(s):s;return o?{color:c,`
//   2. the main-window options (patch 1's target), built in two places since
//      v6.28899.2: the call-site literal (titleBarOverlay, backgroundColor) and
//      the options builder `kOr` that spreads it and adds title,
//      titleBarStyle, icon and webPreferences. The fixture RETURNS the options
//      instead of constructing a window, so the emitted expressions can be
//      evaluated in place with real scoping. The background is
//      `fQn({signedIn:c})`, an ARGUMENT-taking call: the stub below
//      destructures it like upstream does, so an emitted bare `fQn()` throws
//      here exactly as it would at window creation.
//
// Upstream's own `icon:` key sits in the builder, AFTER its spread of the
// call-site literal, and is kept here for faithfulness - see the closing NOTE.
// The pop-out status site (sub-patch 3), verbatim upstream shape (v6.28899.2):
// the status function, the schema-map entry (a call of a schema builder, which
// must not match), and the one call site inside the features object.
const POPOUT_FN =
  'function pvi(){return gV()?{status:"unsupported",reason:"Pop-out title bar overlay is not available under Wayland",unsupportedCode:"unsupported_session"}:{status:"supported"}}';
// The "Second Claude window" (sub-patch 4), upstream shape since v19.28495.1
// (index.chunk-ow_CSYsi.js `openOwnPageWindow`), returning its options.
const OWN_PAGE_SITE =
  'function __cdbOwnPageOptions(){let i={x:0,y:0,width:1000,height:760},a=!1;return{title:t.cbn().formatMessage({defaultMessage:"Second Claude window",id:"HnLVG2xmOo"}),x:i.x,y:i.y,width:i.width,height:i.height,show:!a,titleBarStyle:"hidden",titleBarOverlay:t.NCt(),backgroundColor:t.WTt(),webPreferences:{sandbox:!0}}}';
const POPOUT_SITE = `${POPOUT_FN}
function __cdbSchemaMap(){return {popoutZoom:ws(),popoutTitleBarOverlay:ws(),filePreviewNativeViewRouting:ws()}}
function __cdbFixtureFeatures(){return {popoutZoom:IG,popoutTitleBarOverlay:pvi(),filePreviewNativeViewRouting:IG}}
${OWN_PAGE_SITE}
`;
function fixture(overlaySlot) {
  return `"use strict";
function a0n(e,t){let n=e==="main"&&H1n,r=e==="main"&&W1n,i=Math.max(n0n,Math.round((n?t0n:e==="main"?KZn:qZn)*t)),a=EL.nativeTheme.shouldUseDarkColors,o=e==="main"&&yo!==void 0?a:zZi(),s=o===a?pQn()||RI():jWi[o?"dark":"light"],c=n?o?"#f9f8f4":"#141412":r?e0n(s):s;return o?{color:c,symbolColor:n?"#000":"#c2c0b6",height:i}:{color:c,symbolColor:n?"#fff":"#3d3d3a",height:i}}
var n={default:{join:(...s)=>s.join("/")}};
function kOr(e,t){return{...e,title:x$a(),titleBarStyle:"hidden",icon:n.default.join(VW(),"icon.png"),webPreferences:{preload:n.default.join(APP,".vite/build/mainWindow.js"),...t&&{additionalArguments:t}}}}
function YSe(e){return e}
function __cdbFixtureOptions(){let e={x:0,y:0,width:1200,height:800},i=!0,c=!1,d=!1;return(e=>YSe(e))(kOr({...e,minWidth:600,minHeight:400,titleBarOverlay:${overlaySlot},trafficLightPosition:LVi(),show:i&&!0,backgroundColor:fQn({signedIn:c}),opacity:+!d},void 0))}
${POPOUT_SITE}`;
}

// The sentinel stubs the patched expressions run against. Distinguishable
// values so a wrong branch is visible rather than coincidentally equal.
const WINDOW_BG = "#WINDOW-BG";
const BLENDED = (x) => "#BLENDED(" + x + ")";
const UPSTREAM_OVERLAY_SENTINEL = { __upstreamOverlayValue: true };
const OWN_OVERLAY = { __popoutOverlayStyle: true };

// Each mode is requested over TWO surfaces and the patch reads both:
//
//   (globalThis.__cdbNativeTb ? !!globalThis.__cdbNativeTb() : process.env.CLAUDE_NATIVE_TITLEBAR==="1")
//   (globalThis.__cdbNoWinCtl ? !!globalThis.__cdbNoWinCtl() : process.env.CLAUDE_NO_WINDOW_CONTROLS==="1")
//
// `nativeTb` / `noWinCtl` install those readers (a function, or any value - the
// patch coerces with !!). Passing undefined leaves the global genuinely ABSENT,
// which is the fallback path sections [1]-[6] exercise.
function evalFixture(src, { platform, env, dark = true, nativeTb, noWinCtl, waylandSession = false, transpFramed } = {}) {
  const sandbox = {
    console,
    process: { platform, env },
    // patch 2's helper environment (upstream identifiers)
    H1n: false,        // not the special "main" look -> the ternary reaches `r?e0n(s):s`
    W1n: true,         // the alpha-blend path IS active, i.e. the grey-strip value
    n0n: 24,
    t0n: 44,
    KZn: 36,
    qZn: 30,
    e0n: BLENDED,
    pQn: () => WINDOW_BG, // the main window's stored background
    RI: () => "#THEME-FALLBACK",
    a: { nativeTheme: { shouldUseDarkColors: dark } },
    EL: { nativeTheme: { shouldUseDarkColors: dark } },
    yo: undefined,     // no window-specific theme request -> o follows zZi()
    zZi: () => dark,
    jWi: { dark: "#J-DARK", light: "#J-LIGHT" },
    APP: "/app",
    ws: () => "SCHEMA",
    // the injected overlay reads nativeTheme via require("electron"), never
    // through a captured alias (a cross-chunk capture crashed v2.9939.4)
    require: (m) => (m === "electron" ? { nativeTheme: { shouldUseDarkColors: dark } } : undefined),
    // main-window options environment
    x$a: () => "Claude",
    LVi: () => ({ x: 0, y: 0 }),
    VW: () => "/opt/claude/resources",
    // upstream's fQn destructures its argument (`cQn(e)?.page`), so a call
    // without one is a TypeError - modelled, not just stubbed
    fQn: ({ signedIn }) => (signedIn === undefined ? "#NO-SIGNEDIN" : WINDOW_BG),
    eKi: UPSTREAM_OVERLAY_SENTINEL,
    // sub-patch 3: upstream's Wayland predicate and the schema placeholders
    gV: () => !!waylandSession,
    A_: "SCHEMA",
    IG: { status: "supported" },
    // sub-patch 4: the second window's helpers
    t: { cbn: () => ({ formatMessage: (m) => m.defaultMessage }), NCt: () => OWN_OVERLAY, WTt: () => WINDOW_BG },
  };
  // Assigned conditionally so "no reader" means the property does not exist,
  // not that it exists holding undefined - the patch's guard is a truthiness
  // test on the property, so the difference is the whole point.
  if (nativeTb !== undefined) sandbox.__cdbNativeTb = nativeTb;
  if (noWinCtl !== undefined) sandbox.__cdbNoWinCtl = noWinCtl;
  if (transpFramed !== undefined) sandbox.__cdbWinTransPopoutFramed = transpFramed;
  vm.runInNewContext(
    src + "\n;globalThis.__OPTS=__cdbFixtureOptions;globalThis.__OVERLAY=a0n;globalThis.__FEATURES=__cdbFixtureFeatures;globalThis.__OWNP=typeof __cdbOwnPageOptions===\"function\"?__cdbOwnPageOptions:null;",
    vm.createContext(sandbox)
  );
  return {
    opts: sandbox.__OPTS(),
    overlayMain: sandbox.__OVERLAY("main", 1),
    features: sandbox.__FEATURES(),
    ownPage: sandbox.__OWNP ? sandbox.__OWNP() : null,
  };
}

// Readers as the community patch injects them: memoized zero-arg functions.
// Their internals (config file parsing, memoization) are the community patch's
// own coverage - here they are stubs, and only what THIS patch does with their
// answer is asserted.
const READER = (v) => () => v;

// ---------------------------------------------------------------- run the patch
function runPatch(dir, name, src) {
  const file = join(dir, name);
  writeFileSync(file, src);
  const out = execFileSync(PATCH_BIN, [file], { encoding: "utf8" });
  return { file, out, patched: readFileSync(file, "utf8") };
}

// Same, but for the runs that MUST fail. Returns the exit status and the
// combined output instead of throwing.
function runPatchExpectingFailure(dir, name, src) {
  const file = join(dir, name);
  writeFileSync(file, src);
  try {
    const out = execFileSync(PATCH_BIN, [file], { encoding: "utf8", stdio: "pipe" });
    return { status: 0, out };
  } catch (e) {
    return {
      status: typeof e.status === "number" ? e.status : -1,
      out: String(e.stdout || "") + String(e.stderr || ""),
    };
  }
}

// ------------------------------------------------- the REAL reader, loaded
// Sections [9]-[10] stub the readers, because what they assert is what
// fix_native_frame does with an answer. Sections [13]-[14] assert how that
// answer is REACHED, so they need the real thing:
// js/window_controls_pref.js, the file
// patches/community/add_feature_window_controls.nim injects verbatim.
//
// It is an IIFE that installs globalThis.__cdbNativeTb / __cdbNoWinCtl, needs
// only fs/path/electron, and locates its config through
// require("electron").app.getPath("userData") - so a vm context with a require
// shim gives full control over both surfaces (the env it reads and the dir it
// reads from) without touching the real HOME or needing Electron. A FRESH
// context per case also means a fresh globalThis, i.e. a fresh memo: the memo
// deliberately survives for the life of a process, so cases could not share one.
const PREF_SRC = readFileSync(join(ROOT, "js", "window_controls_pref.js"), "utf8");
const nodeRequire = createRequire(import.meta.url);
const JSON_NAME = "claude-desktop-extra.json";
const JSONC_NAME = "claude-desktop-extra.jsonc";

let prefCaseSeq = 0;
// `config` / `jsonc`: null writes no file at all, an object is written as that
// file's whole content. `{}` is therefore "the file exists, the key does not",
// which is the row the truth table calls "absent".
function loadPref({ env = {}, config = null, jsonc = null } = {}) {
  const dir = join(scratch, "userdata-" + ++prefCaseSeq);
  mkdirSync(dir, { recursive: true });
  if (config !== null) writeFileSync(join(dir, JSON_NAME), JSON.stringify(config));
  if (jsonc !== null) writeFileSync(join(dir, JSONC_NAME), JSON.stringify(jsonc));
  const askedPaths = [];
  const sandbox = {
    console,
    process: { platform: "linux", env: { ...env } },
    require(id) {
      if (id === "electron") {
        return { app: { getPath: (n) => (askedPaths.push(n), dir) } };
      }
      return nodeRequire(id);
    },
  };
  vm.runInNewContext(PREF_SRC, vm.createContext(sandbox));
  return { sandbox, dir, askedPaths };
}

// The two modes as the reader defines them, and the eight-row truth table each
// one has to satisfy. Driving both modes off ONE table is deliberate: they are
// the same code path parameterised by a mode object, so a fix that lands on
// only one of them is a bug the table catches by construction.
const PREF_MODES = [
  { key: "nativeTitlebar", env: "CLAUDE_NATIVE_TITLEBAR", global: "__cdbNativeTb" },
  { key: "noWindowControls", env: "CLAUDE_NO_WINDOW_CONTROLS", global: "__cdbNoWinCtl" },
];

// `env: undefined` means the variable is genuinely not in the environment.
const TRUTH_TABLE = [
  { env: undefined, saved: undefined, want: false, note: "nothing asks for it" },
  { env: undefined, saved: true, want: true, note: "the saved switch decides" },
  { env: undefined, saved: false, want: false, note: "the saved switch decides" },
  { env: "1", saved: undefined, want: true, note: "the flag turns it on" },
  { env: "1", saved: false, want: true, note: "the flag overrides a saved off" },
  { env: "0", saved: undefined, want: false, note: "nothing to override" },
  {
    env: "0",
    saved: true,
    want: false,
    note: "THE REGRESSION: the flag must override a saved ON",
  },
  { env: "", saved: true, want: true, note: "empty is not set, so config decides" },
];

function fmtEnv(v) {
  return v === undefined ? "unset" : JSON.stringify(v);
}
function fmtSaved(v) {
  return v === undefined ? "absent" : String(v);
}

// ------------------------------------------------- the page-side inset fix
// Section [15]. Without the controls overlay (native and bare mode) claude.ai's
// env(titlebar-area-*) fallbacks reserve 120px for buttons that do not exist;
// js/window_controls_page.js rewrites those fallbacks. It touches the DOM only
// through getAttribute/setAttribute/querySelectorAll and one MutationObserver,
// so a small fake is enough to drive it in a vm.
const PAGE_SRC_FILE = readFileSync(join(ROOT, "js", "window_controls_page.js"), "utf8");
const WC_PATCH_BIN = join(ROOT, "patches", "community", "add_feature_window_controls");

class FakeEl {
  constructor(style = null, children = []) {
    this.nodeType = 1;
    this.attrs = style === null ? {} : { style };
    this.children = children;
    this.sets = 0;
  }
  getAttribute(n) {
    return n in this.attrs ? this.attrs[n] : null;
  }
  setAttribute(n, v) {
    this.attrs[n] = String(v);
    this.sets++;
  }
  // Only the one selector the page script uses: [style*="titlebar-area"].
  querySelectorAll() {
    const out = [];
    const walk = (e) => {
      for (const c of e.children) {
        if ((c.attrs.style || "").includes("titlebar-area")) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
}

function loadPage(src, root) {
  const observers = [];
  const sandbox = {
    document: { documentElement: root },
    MutationObserver: class {
      constructor(cb) {
        this.cb = cb;
        observers.push(this);
      }
      observe(target, opts) {
        this.target = target;
        this.opts = opts;
      }
    },
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(src, ctx);
  return { sandbox, ctx, observers };
}

// Upstream's own shapes (ion-dist mirror of the claude.ai SPA, v2.9939.4):
// Sx(e,rtl,n) gives LTR {x:"0px", width:`calc(n - e px)`} and RTL
// {x:`e px`, width:`calc(n - 2e px)`}; e is 120 on Linux, ceil(120/zoom) in
// some callers.
const GAP = {
  header:
    "padding-left: calc(16px + max(0px, env(titlebar-area-x, 0px))); " +
    "padding-right: calc(16px + max(0px, 100% - env(titlebar-area-x, 0px) - " +
    "env(titlebar-area-width, calc(100% - 120px))));",
  chromeBar:
    "padding-right: calc(var(--df-chrome-bar-end-gutter, 12px) + max(0px, 100% - " +
    "env(titlebar-area-x, 0px) - env(titlebar-area-width, calc(100% - 120px))));",
  rtlZoomed:
    "--cap-first: max(0px, 100vw - env(titlebar-area-x, 96px) - " +
    "env(titlebar-area-width, calc(100vw - 192px))); --cap-last: env(titlebar-area-x, 96px);",
  compact: "padding-right:calc(16px + max(0px,100% - env(titlebar-area-x,0px) - env(titlebar-area-width,calc(100% - 120px))))",
};
const FIXED = {
  header:
    "padding-left: calc(16px + max(0px, env(titlebar-area-x, 0px))); " +
    "padding-right: calc(16px + max(0px, 100% - env(titlebar-area-x, 0px) - " +
    "env(titlebar-area-width, 100%)));",
  chromeBar:
    "padding-right: calc(var(--df-chrome-bar-end-gutter, 12px) + max(0px, 100% - " +
    "env(titlebar-area-x, 0px) - env(titlebar-area-width, 100%)));",
  rtlZoomed:
    "--cap-first: max(0px, 100vw - env(titlebar-area-x, 0px) - " +
    "env(titlebar-area-width, 100vw)); --cap-last: env(titlebar-area-x, 0px);",
  compact: "padding-right:calc(16px + max(0px,100% - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100%)))",
};
const UNTOUCHED = [
  "--df-popout-caption-height: env(titlebar-area-height, 36px);",
  "top: var(--desktop-titlebar-inset, 0px); padding-top: env(safe-area-inset-top, 0px);",
  "width: calc(100% - 120px);",
];

// The injection the TWO-mode patch used to emit, reconstructed. `frame` and
// `titleBarStyle` look right, so nothing downstream would notice - the only
// thing missing is the bare-mode arm. It carries no CLAUDE_NO_WINDOW_CONTROLS,
// which is precisely why the marker moved to that name: see section [8].
const NATIVE_GATE =
  'process.platform==="linux"&&process.env.CLAUDE_NATIVE_TITLEBAR==="1"';
const FRAMELESS_GATE =
  'process.platform==="linux"&&process.env.CLAUDE_NATIVE_TITLEBAR!=="1"';
function oldTwoModeInjection() {
  return fixture("!0")
    .replace('titleBarStyle:"hidden",', `titleBarStyle:${NATIVE_GATE}?"default":"hidden",`)
    .replace(
      "titleBarOverlay:!0,",
      `titleBarOverlay:(${FRAMELESS_GATE})?` +
        '{color:yP(),symbolColor:o.nativeTheme.shouldUseDarkColors?"#fff":"#000",height:36}' +
        `:!0,frame:!(${FRAMELESS_GATE}),autoHideMenuBar:process.platform==="linux",`
    );
}

try {
  accessSync(PATCH_BIN, constants.X_OK);
} catch {
  console.error(
    "SKIP: patches/linux/fix_native_frame is not compiled " +
      "(run: make -C patches linux/fix_native_frame)"
  );
  process.exit(SKIP_EXIT);
}

const scratch = mkdtempSync(join(tmpdir(), "cdb-titlebar-modes-"));

try {
  // ---------------------------------------------------------------- [0] patch
  section("[0] the compiled patch applies to the upstream shapes");
  const boolSlot = runPatch(scratch, "index-bool.js", fixture("!0"));
  check(
    "the binary reports no failure",
    /\[OK\] main window options: 1/.test(boolSlot.out) &&
      /\[OK\] overlay color skips the alpha blend in Linux integrated mode: 1/.test(
        boolSlot.out
      ) &&
      !/\[FAIL\]/.test(boolSlot.out),
    true
  );
  execFileSync("node", ["--check", boolSlot.file]);
  check("the patched bundle passes node --check", true, true);
  // The background call is re-emitted WITH its argument: fQn destructures it,
  // so a bare `fQn()` in the overlay style would throw at window creation.
  check(
    "the overlay style re-emits the background call verbatim, argument included",
    countOf(boolSlot.patched, "fQn({signedIn:c})"),
    2
  );
  check("no bare fQn() is emitted", countOf(boolSlot.patched, "fQn()"), 0);
  check(
    "the overlay helper gates the blend, not the plain color",
    /:!\(process\.platform==="linux"&&[^;]*\)&&r\?e0n\(s\):s;/.test(boolSlot.patched),
    true
  );
  check(
    "the emitted code gates on CLAUDE_NATIVE_TITLEBAR",
    boolSlot.patched.includes("CLAUDE_NATIVE_TITLEBAR"),
    true
  );
  check(
    "the emitted code gates on CLAUDE_NO_WINDOW_CONTROLS",
    boolSlot.patched.includes("CLAUDE_NO_WINDOW_CONTROLS"),
    true
  );
  check(
    "the options object gains a hasShadow key",
    /[,{]hasShadow:/.test(boolSlot.patched),
    true
  );
  check(
    "the options object gains a frame key",
    /[,{]frame:/.test(boolSlot.patched),
    true
  );
  check(
    "autoHideMenuBar is Linux-conditional",
    boolSlot.patched.includes('autoHideMenuBar:process.platform==="linux"'),
    true
  );
  // The patch deliberately injects NO icon. Upstream passes its own `icon:`
  // LATER in the same options object and the last key wins, so an injected one
  // was dead code from the day it was written - and upstream's resources/icon.png
  // ships in the tree we repackage, so there was never anything to fix. Section
  // [12] is the guard that makes this class of shadowing loud instead of silent.
  check(
    "the patch injects no icon: key of its own",
    countOf(boolSlot.patched, "icon:"),
    countOf(fixture("!0"), "icon:")
  );
  check(
    "and no hicolor path is written into the bundle",
    /\/usr\/share\/icons\/hicolor/.test(boolSlot.patched),
    false
  );
  // Idempotency: the patch keys off CLAUDE_NATIVE_TITLEBAR being present, so a
  // second run must be a no-op rather than a double-splice.
  {
    const again = join(scratch, "index-again.js");
    writeFileSync(again, boolSlot.patched);
    const out = execFileSync(PATCH_BIN, [again], { encoding: "utf8" });
    check("a second run reports already patched", /already patched/.test(out), true);
    check(
      "and leaves the bundle byte-identical",
      readFileSync(again, "utf8") === boolSlot.patched,
      true
    );
  }

  // ------------------------------------ [0b] the defensive guard is required
  // RUNS BEFORE THE MODE MATRIX ON PURPOSE. Sections [1]-[6] evaluate the
  // options with the readers absent, so a lost guard makes THEM throw and the
  // run dies as a generic HARNESS ERROR that names nothing. Checking it first
  // means a guard regression is reported by name, as the thing it is.
  section("[0b] the reader guard is load-bearing: absent readers must not throw");
  {
    // DO NOT SIMPLIFY the emitted `globalThis.__cdbX ? !!globalThis.__cdbX() : env`
    // into a bare `__cdbX()`. The readers come from a DIFFERENT patch
    // (patches/community/add_feature_window_controls.nim). If that injection is
    // ever missing, reordered, or fails, a bare call throws a TypeError while
    // the main-window options object is being built - which means NO WINDOW AT
    // ALL, not a broken titlebar. The guard degrades to flag-only control
    // instead. This is the only assertion standing between that refactor and a
    // ship-blocking crash, so it is named rather than implied.
    check(
      "the emitted native gate keeps its defensive guard",
      boolSlot.patched.includes(
        'globalThis.__cdbNativeTb?!!globalThis.__cdbNativeTb():process.env.CLAUDE_NATIVE_TITLEBAR==="1"'
      ),
      true
    );
    check(
      "the emitted bare gate keeps its defensive guard",
      boolSlot.patched.includes(
        'globalThis.__cdbNoWinCtl?!!globalThis.__cdbNoWinCtl():process.env.CLAUDE_NO_WINDOW_CONTROLS==="1"'
      ),
      true
    );
    let threw = null;
    try {
      evalFixture(boolSlot.patched, { platform: "linux", env: {} });
    } catch (e) {
      threw = e;
    }
    check(
      "GUARD building the options with BOTH readers absent does not throw " +
        "(a bare call would mean no window at all)",
      threw === null,
      true
    );
    // Half-installed is the likelier failure than none-installed: the two
    // readers are injected together, but a partial apply must degrade too.
    for (const [label, extra] of [
      ["only __cdbNativeTb present", { nativeTb: READER(false) }],
      ["only __cdbNoWinCtl present", { noWinCtl: READER(false) }],
    ]) {
      let t = null;
      try {
        evalFixture(boolSlot.patched, { platform: "linux", env: {}, ...extra });
      } catch (e) {
        t = e;
      }
      check("GUARD " + label + " does not throw either", t === null, true);
    }
  }


  // ---------------------------------------------------------------- [1] integrated
  section(
    "[1] FALLBACK PATH (readers absent): integrated mode - the Linux default"
  );
  {
    const { opts, overlayMain } = evalFixture(boolSlot.patched, {
      platform: "linux",
      env: {},
    });
    check("titleBarStyle", opts.titleBarStyle, "hidden");
    check("frame (Electron draws no frame; the web content owns the bar)", opts.frame, false);
    check("hasShadow (the compositor shadow stays)", opts.hasShadow, true);
    check(
      "titleBarOverlay is a style object",
      !!opts.titleBarOverlay && typeof opts.titleBarOverlay === "object",
      true
    );
    check(
      "titleBarOverlay carries a height (WCO is really configured)",
      typeof (opts.titleBarOverlay || {}).height === "number",
      true
    );
    check(
      "titleBarOverlay.color is the plain window background, not the blended value",
      (opts.titleBarOverlay || {}).color,
      WINDOW_BG
    );
    check("autoHideMenuBar", opts.autoHideMenuBar, true);
    // Patch 2: the theme-update helper must agree with the options object, or
    // the bar recolors to the grey alpha-blended strip on the first theme push.
    check(
      "the theme-update helper returns the plain background too (patch 2)",
      overlayMain.color,
      WINDOW_BG
    );
  }
  {
    // Only the literal "1" opts in; anything else is the default.
    const { opts } = evalFixture(boolSlot.patched, {
      platform: "linux",
      env: { CLAUDE_NO_WINDOW_CONTROLS: "0", CLAUDE_NATIVE_TITLEBAR: "0" },
    });
    check('env vars set to "0" stay integrated: frame', opts.frame, false);
    check(
      'env vars set to "0" stay integrated: titleBarOverlay is an object',
      !!opts.titleBarOverlay && typeof opts.titleBarOverlay === "object",
      true
    );
  }

  // ---------------------------------------------------------------- [2] bare
  section(
    "[2] FALLBACK PATH: bare mode via CLAUDE_NO_WINDOW_CONTROLS=1"
  );
  {
    const { opts } = evalFixture(boolSlot.patched, {
      platform: "linux",
      env: { CLAUDE_NO_WINDOW_CONTROLS: "1" },
    });
    check("titleBarStyle", opts.titleBarStyle, "hidden");
    check("frame", opts.frame, false);
    check("titleBarOverlay is off (no WCO buttons)", opts.titleBarOverlay, false);
    check("hasShadow", opts.hasShadow, false);
    check("autoHideMenuBar", opts.autoHideMenuBar, true);
  }

  // ---------------------------------------------------------------- [3] invariant
  section("[3] THE INVARIANT: bare mode needs hasShadow:false AND WCO off");
  {
    const { opts } = evalFixture(boolSlot.patched, {
      platform: "linux",
      env: { CLAUDE_NO_WINDOW_CONTROLS: "1" },
    });
    // Chromium: wants_frame_ = !IsTranslucent() && (HasShadow() || IsWindowControlsOverlayEnabled())
    //
    // The window is not translucent (transparent:true would kill the WCO
    // buttons in integrated mode, so we never set it). That leaves the OR: the
    // 4px painted border clears only when BOTH disjuncts are false. Dropping
    // either half of this assertion - in particular `hasShadow:false`, which
    // reads redundant next to a frameless window - silently brings the border
    // back on xfwm4 / i3 / Awesome, with no build or patch failure to show it.
    check(
      "INVARIANT bare mode disables the shadow (hasShadow:false)",
      opts.hasShadow === false,
      true
    );
    check(
      "INVARIANT bare mode disables window controls overlay (titleBarOverlay:false)",
      opts.titleBarOverlay === false,
      true
    );
    check(
      "INVARIANT both Chromium disjuncts are false, so wants_frame_ is false " +
        "(no 4px painted border)",
      opts.hasShadow === false && opts.titleBarOverlay === false,
      true
    );
    check(
      "INVARIANT the window is never translucent (transparent would kill WCO)",
      opts.transparent === undefined || opts.transparent === false,
      true
    );
  }

  // ---------------------------------------------------------------- [4] native
  section(
    "[4] FALLBACK PATH: native mode via CLAUDE_NATIVE_TITLEBAR=1 - the GTK frame is back"
  );
  {
    const { opts, overlayMain } = evalFixture(boolSlot.patched, {
      platform: "linux",
      env: { CLAUDE_NATIVE_TITLEBAR: "1" },
    });
    check("titleBarStyle", opts.titleBarStyle, "default");
    check("frame (the window manager draws the titlebar)", opts.frame, true);
    check(
      "titleBarOverlay falls back to upstream's value",
      opts.titleBarOverlay,
      true
    );
    check("hasShadow (the shadow is untouched outside bare mode)", opts.hasShadow, true);
    check("autoHideMenuBar is still on (Alt reveals the menu bar)", opts.autoHideMenuBar, true);
    check(
      "the theme-update helper keeps upstream's blended value (patch 2 is integrated-only)",
      overlayMain.color,
      BLENDED(WINDOW_BG)
    );
  }

  section(
    "[5] FALLBACK PATH precedence: CLAUDE_NATIVE_TITLEBAR wins over " +
      "CLAUDE_NO_WINDOW_CONTROLS"
  );
  {
    const { opts } = evalFixture(boolSlot.patched, {
      platform: "linux",
      env: { CLAUDE_NATIVE_TITLEBAR: "1", CLAUDE_NO_WINDOW_CONTROLS: "1" },
    });
    check("both vars set to 1 resolves to native: frame", opts.frame, true);
    check("both vars set to 1 resolves to native: titleBarStyle", opts.titleBarStyle, "default");
    check("bare mode does not leak its shadow suppression into native", opts.hasShadow, true);
  }

  // ---------------------------------------------------------------- [6] non-Linux
  section("[6] non-Linux is untouched - every mode is Linux-gated");
  {
    const { opts, overlayMain } = evalFixture(boolSlot.patched, {
      platform: "win32",
      env: {},
    });
    check("frame", opts.frame, true);
    // Upstream-preserving: the win32 build has always opened with the hidden
    // titlebar plus its own WCO, so "hidden" here is correct, not a leak.
    check("titleBarStyle stays upstream's hidden", opts.titleBarStyle, "hidden");
    check("upstream's titleBarOverlay value is preserved (!0)", opts.titleBarOverlay, true);
    check("hasShadow", opts.hasShadow, true);
    check("autoHideMenuBar is not forced", opts.autoHideMenuBar, false);
    // Nothing of ours touches icon, so the fixture's own value must survive
    // verbatim - on every platform, Linux included.
    check("upstream's own icon survives untouched", opts.icon, "/opt/claude/resources/icon.png");
    check(
      "the theme-update helper keeps upstream's blended value",
      overlayMain.color,
      BLENDED(WINDOW_BG)
    );
  }
  {
    // Even with both env vars set, a non-Linux platform must not shift mode -
    // the vars are ours and mean nothing on win32/darwin.
    const { opts } = evalFixture(boolSlot.patched, {
      platform: "darwin",
      env: { CLAUDE_NATIVE_TITLEBAR: "1", CLAUDE_NO_WINDOW_CONTROLS: "1" },
    });
    check("darwin with both vars set: frame", opts.frame, true);
    check("darwin with both vars set: titleBarStyle", opts.titleBarStyle, "hidden");
    check("darwin with both vars set: titleBarOverlay", opts.titleBarOverlay, true);
    check("darwin with both vars set: hasShadow", opts.hasShadow, true);
  }

  // ---------------------------------------------------------------- [7] value slot
  section("[7] the titleBarOverlay value slot also accepts an identifier");
  {
    // Upstream constant-folded this to `!0` at v1.26832.0, but carried a
    // win32-only variable before that and may again. The patch's value slot
    // matches `!\d|<identifier chain>`; this pins that the non-Linux fallback
    // preserves the IDENTIFIER's value, not a re-derived boolean.
    const idSlot = runPatch(scratch, "index-ident.js", fixture("eKi"));
    check(
      "the binary applies to an identifier value slot",
      /\[OK\] main window options: 1/.test(idSlot.out) && !/\[FAIL\]/.test(idSlot.out),
      true
    );
    execFileSync("node", ["--check", idSlot.file]);
    check("and the result passes node --check", true, true);
    const win = evalFixture(idSlot.patched, { platform: "win32", env: {} });
    check(
      "non-Linux keeps upstream's identifier value verbatim",
      win.opts.titleBarOverlay === UPSTREAM_OVERLAY_SENTINEL,
      true
    );
    const nat = evalFixture(idSlot.patched, {
      platform: "linux",
      env: { CLAUDE_NATIVE_TITLEBAR: "1" },
    });
    check(
      "native mode keeps upstream's identifier value verbatim",
      nat.opts.titleBarOverlay === UPSTREAM_OVERLAY_SENTINEL,
      true
    );
    const bare = evalFixture(idSlot.patched, {
      platform: "linux",
      env: { CLAUDE_NO_WINDOW_CONTROLS: "1" },
    });
    check(
      "bare mode overrides it with an explicit false, it does not fall back",
      bare.opts.titleBarOverlay,
      false
    );
  }

  // ------------------------------------------------- [8] idempotency marker
  section("[8] a bundle carrying only the OLD two-mode injection fails loudly");
  {
    // The marker is __CDB_NATIVE_FRAME__, which this patch emits itself, so it
    // asserts its NEWEST end-state rather than merely that the pre-patch shape
    // is gone (AGENTS.md rule 6). Keying off anything the two-mode injection
    // also carried would report a false "[INFO] already patched" over a bundle
    // that has integrated and native but no bare mode - the build would go
    // green and bare mode would silently not exist. The old injection has no
    // marker and no plain `titleBarStyle:"hidden",` left in the builder to
    // match, so the run must abort on the strict count instead.
    const old = oldTwoModeInjection();
    check(
      "precondition: the reconstructed old injection carries the native gate " +
        "but not the bare one",
      old.includes("CLAUDE_NATIVE_TITLEBAR") &&
        !old.includes("CLAUDE_NO_WINDOW_CONTROLS"),
      true
    );
    const r = runPatchExpectingFailure(scratch, "index-old.js", old);
    check("the patch exits non-zero", r.status !== 0, true);
    check(
      "and names the strict count it could not meet (main window options builder: 0/1)",
      /main window options builder: 0\/1/.test(r.out),
      true
    );
    check(
      "it does NOT report a false 'already patched'",
      /already patched/.test(r.out),
      false
    );
  }

  // ------------------------------------------------- [9] config-driven modes
  section("[9] CONFIG PATH (readers present): the modes users actually reach");
  {
    // Both toggles off. The readers answer, the env arm is not reached.
    const { opts } = evalFixture(boolSlot.patched, {
      platform: "linux",
      env: {},
      nativeTb: READER(false),
      noWinCtl: READER(false),
    });
    check("both readers false -> integrated: titleBarStyle", opts.titleBarStyle, "hidden");
    check("both readers false -> integrated: frame", opts.frame, false);
    check("both readers false -> integrated: hasShadow", opts.hasShadow, true);
    check(
      "both readers false -> integrated: titleBarOverlay is a style object",
      !!opts.titleBarOverlay && typeof opts.titleBarOverlay === "object",
      true
    );
  }
  {
    const { opts } = evalFixture(boolSlot.patched, {
      platform: "linux",
      env: {},
      nativeTb: READER(false),
      noWinCtl: READER(true),
    });
    check("__cdbNoWinCtl true -> bare: titleBarStyle", opts.titleBarStyle, "hidden");
    check("__cdbNoWinCtl true -> bare: frame", opts.frame, false);
    check("__cdbNoWinCtl true -> bare: hasShadow", opts.hasShadow, false);
    check("__cdbNoWinCtl true -> bare: titleBarOverlay", opts.titleBarOverlay, false);
    check(
      "__cdbNoWinCtl true -> bare: the Chromium border invariant holds on the " +
        "config path too",
      opts.hasShadow === false && opts.titleBarOverlay === false,
      true
    );
  }
  {
    const { opts } = evalFixture(boolSlot.patched, {
      platform: "linux",
      env: {},
      nativeTb: READER(true),
      noWinCtl: READER(false),
    });
    check("__cdbNativeTb true -> native: titleBarStyle", opts.titleBarStyle, "default");
    check("__cdbNativeTb true -> native: frame", opts.frame, true);
    check("__cdbNativeTb true -> native: hasShadow", opts.hasShadow, true);
    check("__cdbNativeTb true -> native: titleBarOverlay", opts.titleBarOverlay, true);
  }
  {
    // The readers are dumb by design: __cdbNoWinCtl() still says true while
    // native is on. Precedence is this patch's job, so BOTH true must resolve
    // to native - if it resolved to bare, a user toggling both would get a
    // frameless window with no controls and no titlebar, i.e. no way to move
    // or close it.
    const { opts } = evalFixture(boolSlot.patched, {
      platform: "linux",
      env: {},
      nativeTb: READER(true),
      noWinCtl: READER(true),
    });
    check("both readers true -> native wins: titleBarStyle", opts.titleBarStyle, "default");
    check("both readers true -> native wins: frame", opts.frame, true);
    check("both readers true -> native wins: hasShadow is not suppressed", opts.hasShadow, true);
    check("both readers true -> native wins: titleBarOverlay", opts.titleBarOverlay, true);
  }
  {
    // !! coercion: the readers are only contracted to answer truthily, so a
    // non-boolean must still land on a real boolean option value.
    const { opts } = evalFixture(boolSlot.patched, {
      platform: "linux",
      env: {},
      nativeTb: READER(0),
      noWinCtl: READER("yes"),
    });
    check("a truthy non-boolean reader answer is coerced: hasShadow", opts.hasShadow, false);
    check("a truthy non-boolean reader answer is coerced: titleBarOverlay", opts.titleBarOverlay, false);
    check("a falsy non-boolean reader answer is coerced: frame", opts.frame, false);
  }

  // -------------------------------------------- [10] cross-surface precedence
  section("[10] precedence holds ACROSS surfaces, not just within one");
  {
    // The config toggle asks for native while the launcher flag asks for bare.
    // Native must win regardless of which surface each request arrived on.
    const { opts } = evalFixture(boolSlot.patched, {
      platform: "linux",
      env: { CLAUDE_NO_WINDOW_CONTROLS: "1" },
      nativeTb: READER(true),
    });
    check("config native + env bare -> native: titleBarStyle", opts.titleBarStyle, "default");
    check("config native + env bare -> native: frame", opts.frame, true);
    check("config native + env bare -> native: hasShadow is not suppressed", opts.hasShadow, true);
    check("config native + env bare -> native: titleBarOverlay", opts.titleBarOverlay, true);
  }
  {
    // The mirror case: the flag asks for native while the config reader for
    // bare is present and false. With __cdbNativeTb ABSENT the env arm is what
    // answers, so native still wins over the present-and-true bare reader.
    const { opts } = evalFixture(boolSlot.patched, {
      platform: "linux",
      env: { CLAUDE_NATIVE_TITLEBAR: "1" },
      noWinCtl: READER(true),
    });
    check("env native + config bare -> native: titleBarStyle", opts.titleBarStyle, "default");
    check("env native + config bare -> native: frame", opts.frame, true);
    check("env native + config bare -> native: hasShadow is not suppressed", opts.hasShadow, true);
  }
  {
    // When a reader IS present it is the single authority and the `: process.env`
    // arm is not consulted - because the reader already ORs the env var inside
    // itself. Pinned so nobody later "fixes" this by ORing the env var again
    // here: that would make the toggle unable to turn a mode back OFF for a
    // user whose launcher still exports the flag.
    const { opts } = evalFixture(boolSlot.patched, {
      platform: "linux",
      env: { CLAUDE_NATIVE_TITLEBAR: "1", CLAUDE_NO_WINDOW_CONTROLS: "1" },
      nativeTb: READER(false),
      noWinCtl: READER(false),
    });
    check(
      "a present reader answering false wins over its own env var: frame",
      opts.frame,
      false
    );
    check(
      "a present reader answering false wins over its own env var: titleBarStyle",
      opts.titleBarStyle,
      "hidden"
    );
    check(
      "a present reader answering false wins over its own env var: hasShadow",
      opts.hasShadow,
      true
    );
  }

  // --------------------------------- [11] the marker must be OURS, not a peer's
  section("[11] the idempotency marker must be a token THIS patch emits");
  {
    // THE BUG THIS EXISTS TO PREVENT - it shipped, and a green build hid it.
    //
    // The marker was briefly `__cdbNoWinCtl`. But that global is DEFINED by
    // patches/community/add_feature_window_controls.nim, and the orchestrator
    // applies patches in basename order, where add_feature_* sorts BEFORE
    // fix_*. So on a real build the community patch injected the token first,
    // fix_native_frame found it, reported "[INFO] already patched", exited 0,
    // and left the main window entirely unpatched: upstream's own titlebar, no
    // frameless window, no overlay - with a green build and no warning.
    //
    // THE RULE: the idempotency check may only key off a token the patch emits
    // ITSELF. Keying off any token another patch can emit turns "already
    // patched" into "somebody else got here first", which is silent breakage
    // rather than a loud failure - and the patch strictness rules exist
    // precisely to make that impossible. `__cdbNativeTb` / `__cdbNoWinCtl` are
    // tokens this patch CONSUMES, never emits, so neither may ever be a marker.
    const MARKER = "__CDB_NATIVE_FRAME__";
    const CONSUMED_GLOBALS = ["__cdbNoWinCtl", "__cdbNativeTb"];

    // Generalised: for EVERY global this patch merely consumes, a bundle where
    // a peer patch has already injected it must still be patched in full.
    for (const token of CONSUMED_GLOBALS) {
      const pre = `globalThis.${token}=function(){return!1};\n`;
      const src = pre + fixture("!0");
      check(
        `precondition: the bundle already carries ${token} but no marker`,
        src.includes(token) && !src.includes(MARKER),
        true
      );
      const r = runPatchExpectingFailure(scratch, `index-collide-${token}.js`, src);
      check(`a peer patch's ${token} does NOT trigger "already patched"`,
        /already patched/.test(r.out), false);
      check(`and the patch still applies over it (exit 0)`, r.status, 0);
      const patched = readFileSync(join(scratch, `index-collide-${token}.js`), "utf8");
      check(`${token} collision: the marker is emitted`, patched.includes(MARKER), true);
      check(`${token} collision: hasShadow is emitted`, patched.includes("hasShadow:!("), true);
      execFileSync("node", ["--check", join(scratch, `index-collide-${token}.js`)]);
      // The options must really resolve, not merely contain the right strings.
      // The prepended reader answers false, so this is integrated mode.
      const { opts } = evalFixture(patched, { platform: "linux", env: {} });
      check(`${token} collision: frame resolves`, opts.frame, false);
      check(`${token} collision: hasShadow resolves`, opts.hasShadow, true);
      check(
        `${token} collision: titleBarOverlay resolves to a style object`,
        !!opts.titleBarOverlay && typeof opts.titleBarOverlay === "object",
        true
      );
    }
    {
      // The same collision, with the peer's reader answering TRUE - the mode
      // that would have been silently lost on the shipped build.
      const src = "globalThis.__cdbNoWinCtl=function(){return!0};\n" + fixture("!0");
      const r = runPatchExpectingFailure(scratch, "index-collide-bare.js", src);
      check("collision + bare requested: the patch applies", r.status, 0);
      const patched = readFileSync(join(scratch, "index-collide-bare.js"), "utf8");
      const { opts } = evalFixture(patched, { platform: "linux", env: {} });
      check("collision + bare requested: hasShadow resolves to false", opts.hasShadow, false);
      check("collision + bare requested: titleBarOverlay resolves to false", opts.titleBarOverlay, false);
      check("collision + bare requested: frame resolves to false", opts.frame, false);
    }

    // The invariant itself: whatever token the idempotency check keys off must
    // appear in the patch's OWN output on a clean bundle. If it does not, the
    // check is keying off something this patch does not produce - i.e. a peer's
    // token, or nothing at all - which is the bug above.
    check(
      "INVARIANT the marker appears in the patch's own output on a clean bundle",
      boolSlot.patched.includes(MARKER),
      true
    );
    check(
      "INVARIANT the marker is not a global this patch merely consumes",
      CONSUMED_GLOBALS.some((t) => MARKER.includes(t)),
      false
    );
    check(
      "INVARIANT a re-run over that output is correctly detected as patched",
      /already patched/.test(
        runPatchExpectingFailure(scratch, "index-marker-rerun.js", boolSlot.patched).out
      ),
      true
    );
    check(
      "the marker appears exactly once after a single application " +
        "(a double injection would be visible here)",
      boolSlot.patched.split(MARKER).length - 1,
      1
    );
  }

  // --------------------------- [12] the duplicate-key shadowing guard
  section("[12] the shadowing guard: an upstream duplicate must fail the build");
  {
    // WHY THIS GUARD EXISTS. Upstream's options object continues past our
    // splice point, and in a JS object literal the LAST key wins. `icon` is the
    // proof this hazard is real rather than theoretical: upstream passes its
    // own after us, so the icon the patch used to inject was discarded from the
    // day it was written, silently, for years of releases. If a future release
    // starts passing `frame` or `hasShadow` after us the same way, the window
    // opens in the wrong mode with a green build and no runtime error - the
    // worst failure shape available. Since v6.28899.2 the options are built in
    // two literals: the call-site literal (where our keys go) and the options
    // builder that spreads it FIRST and then sets its own keys. The guard
    // delimits both by brace matching and requires each of our keys exactly
    // once at the call site and never in the builder (titleBarStyle: once in
    // the builder, never at the call site).
    check(
      "a clean apply reports the guard held",
      /\[OK\] no upstream duplicate shadows our injected options/.test(boolSlot.out),
      true
    );

    // The class, not one instance: a later duplicate of ANY guarded key must
    // fail loud and name the key.
    for (const key of ["hasShadow", "frame", "titleBarOverlay", "autoHideMenuBar", "titleBarStyle"]) {
      const dup = key === "titleBarStyle" ? 'titleBarStyle:"default",' : key + ":!0,";
      for (const [where, src] of [
        // In the builder after its spread: the builder's key wins over ours.
        ["builder", fixture("!0").replace("webPreferences:{preload:n.default", dup + "webPreferences:{preload:n.default")],
        // At the call site after our splice point.
        ["call site", fixture("!0").replace("trafficLightPosition:", dup + "trafficLightPosition:")],
      ]) {
        if (key === "titleBarOverlay" && where === "call site") continue; // the patch's own count catches that one
        const r = runPatchExpectingFailure(scratch, `index-dup-${key}-${where.replace(" ", "")}.js`, src);
        check(`a duplicate ${key} in the ${where}: makes the patch exit non-zero`, r.status !== 0, true);
        check(
          `${key} in the ${where}: names the offending key`,
          new RegExp("option " + key + ": appears").test(r.out),
          true
        );
        check(
          `${key} duplicate in the ${where}: it does not report success`,
          /\[OK\] no upstream duplicate/.test(r.out),
          false
        );
      }
    }

    // The builder is recognised by its mainWindow.js preload: an options
    // builder for another window must not be taken for the main window's, and
    // the run must say so rather than pass vacuously.
    {
      const src = fixture("!0").replace(".vite/build/mainWindow.js", ".vite/build/quickWindow.js");
      const r = runPatchExpectingFailure(scratch, "index-nowp.js", src);
      check("an options builder without the mainWindow.js preload exits non-zero", r.status !== 0, true);
      check(
        "and names the builder it could not find",
        /main window options builder: 0\/1/.test(r.out),
        true
      );
      check(
        "it does not pass vacuously",
        /\[OK\] no upstream duplicate/.test(r.out),
        false
      );
    }
  }

  // ------------------------------- [13] the reader's own env-vs-config table
  section(
    "[13] THE READER ITSELF: js/window_controls_pref.js resolves env vs saved config"
  );
  {
    // WHY THREE STATES, NOT A BOOLEAN. scripts/claude-desktop-launcher.sh
    // documents an explicitly set variable as always winning "in both
    // directions", and acts on it: seeing CLAUDE_NATIVE_TITLEBAR=0 it withholds
    // every native-mode argument it would otherwise pass
    // (--disable-features=CustomTitlebar, ELECTRON_USE_SYSTEM_TITLE_BAR, and the
    // WaylandWindowDecorations flag). The reader used to do
    //
    //   v = envForced(mode.env) || readPrefFromDisk(mode.key).value === true;
    //
    // where envForced is `process.env[k] === "1"` - so "0" was indistinguishable
    // from unset and a saved `true` still built the native window. On Wayland
    // that is the worst possible disagreement: a native frame with NO
    // decorations, because the launcher withheld the flag that draws them.
    // Hence envDecision(): true / false / null, with null alone deferring to the
    // saved key. The `env="0" + saved=true` rows below are that fix; the rest of
    // the table is what must not move while fixing it.
    for (const mode of PREF_MODES) {
      for (const row of TRUTH_TABLE) {
        const env = row.env === undefined ? {} : { [mode.env]: row.env };
        const { sandbox } = loadPref({
          env,
          config: row.saved === undefined ? {} : { [mode.key]: row.saved },
        });
        check(
          `${mode.global}() env=${fmtEnv(row.env)} saved=${fmtSaved(row.saved)} ` +
            `(${row.note})`,
          sandbox[mode.global](),
          row.want
        );
      }
    }

    // The .jsonc is the human-owned file and outranks the .json, but it is
    // still only the SAVED half - an explicit env var outranks both. Pinned so
    // the "locked" source cannot quietly become a third precedence level.
    for (const mode of PREF_MODES) {
      const locked = loadPref({
        env: { [mode.env]: "0" },
        jsonc: { [mode.key]: true },
        config: { [mode.key]: true },
      });
      check(
        `${mode.global}() env="0" beats a jsonc-locked saved true as well`,
        locked.sandbox[mode.global](),
        false
      );
      const unset = loadPref({ jsonc: { [mode.key]: true }, config: { [mode.key]: false } });
      check(
        `${mode.global}() with no env var: the jsonc-locked true outranks the json false`,
        unset.sandbox[mode.global](),
        true
      );
    }

    // No config file at all is the first-launch state and must read as off,
    // not as a crash and not as a truthy leftover.
    for (const mode of PREF_MODES) {
      const { sandbox, askedPaths } = loadPref({});
      check(`${mode.global}() with no config file at all`, sandbox[mode.global](), false);
      check(
        `${mode.global} resolves its config dir from Electron's userData ` +
          "(profile-aware), not from HOME",
        askedPaths.includes("userData"),
        true
      );
    }

    // Each mode is independent: one mode's variable must never decide the
    // other's. A shared-helper refactor that captured the wrong mode object
    // would still satisfy the table above if both were driven together, so the
    // cross-talk case is asserted separately.
    {
      const { sandbox } = loadPref({
        env: { CLAUDE_NATIVE_TITLEBAR: "0" },
        config: { nativeTitlebar: true, noWindowControls: true },
      });
      check(
        'CLAUDE_NATIVE_TITLEBAR="0" forces native off',
        sandbox.__cdbNativeTb(),
        false
      );
      check(
        "and does not touch the OTHER mode's saved switch",
        sandbox.__cdbNoWinCtl(),
        true
      );
    }

    // savedFor() must stay disk-only. The Settings row renders the toggle from
    // it and compares it against activeFor() to decide whether a restart is
    // pending, so folding the env var into it would render the switch as OFF
    // for a user whose saved key is ON - and then show no restart notice.
    {
      const mode = PREF_MODES[0];
      const { sandbox } = loadPref({
        env: { [mode.env]: "0" },
        config: { [mode.key]: true },
      });
      const pref = sandbox.__cdbWinCtlPref;
      const saved = pref.savedFor(pref.MODES[mode.key]);
      check("savedFor() reports the stored value, not the env-forced one", saved.value, true);
      check("savedFor() source names the file it came from", saved.source, "json");
      check(
        'savedFor().envForced is the two-state "is the flag forcing it ON" flag, ' +
          'and "0" is not forcing it on',
        saved.envForced,
        false
      );
      check(
        "while the mode function honours the env override",
        sandbox[mode.global](),
        false
      );
    }
  }

  // ---------------------------------------------- [14] the memo is a contract
  section("[14] the memo: one answer per mode per process, stable afterwards");
  {
    // patches/linux/fix_native_frame.nim calls these functions while it builds
    // the main window's options, and frame / titleBarStyle / hasShadow are
    // constructor-only on Linux (setTitleBarOverlay(false) throws, there is no
    // setFrame). So the answer has to be a fact about the PROCESS: every window
    // built in it must be built the same way, whatever happens to the config
    // file or the environment in between. The memo is what makes that true, and
    // it is also what activeFor() reports to the Settings UI as "what the open
    // window was actually built with".
    for (const mode of PREF_MODES) {
      const { sandbox, dir } = loadPref({ config: { [mode.key]: true } });
      const pref = sandbox.__cdbWinCtlPref;
      check(
        `${mode.global}: activeFor() is null before anything asks ` +
          '("nothing has asked yet" is not "off")',
        pref.activeFor(pref.MODES[mode.key]),
        null
      );
      check(`${mode.global}: the first call answers from disk`, sandbox[mode.global](), true);
      check(
        `${mode.global}: activeFor() now reports the running value`,
        pref.activeFor(pref.MODES[mode.key]),
        true
      );
      // Move BOTH surfaces under the running process's feet.
      writeFileSync(join(dir, JSON_NAME), JSON.stringify({ [mode.key]: false }));
      sandbox.process.env[mode.env] = "0";
      check(
        `${mode.global}: a later call is unchanged after the config flips`,
        sandbox[mode.global](),
        true
      );
      check(
        `${mode.global}: and unchanged again after the env var flips too`,
        sandbox[mode.global](),
        true
      );
      check(
        `${mode.global}: activeFor() still reports what the window was built with`,
        pref.activeFor(pref.MODES[mode.key]),
        true
      );
      // savedFor() is the deliberate opposite: uncached, so the Settings row
      // sees what it just wrote and can detect the pending restart.
      check(
        `${mode.global}: savedFor() is NOT memoized and sees the new value`,
        pref.savedFor(pref.MODES[mode.key]).value,
        false
      );
    }
    // The mirror direction: a memoized FALSE must not be re-derived into true
    // by a later env var either. `false` is a real cached answer, not "empty".
    for (const mode of PREF_MODES) {
      const { sandbox, dir } = loadPref({ config: {} });
      check(`${mode.global}: the first call answers false`, sandbox[mode.global](), false);
      writeFileSync(join(dir, JSON_NAME), JSON.stringify({ [mode.key]: true }));
      sandbox.process.env[mode.env] = "1";
      check(
        `${mode.global}: a memoized false stays false for the process lifetime`,
        sandbox[mode.global](),
        false
      );
    }
  }

  // ------------------------------------------------- [15] the inset fix
  section("[15] no overlay -> claude.ai's window-controls gap is closed");
  {
    // Gate: inject only when the RUNNING window was built without the overlay.
    // Reads the memo, never calls a mode function.
    const gate = (env, ask) => {
      const { sandbox } = loadPref({ env, config: {} });
      ask(sandbox);
      return sandbox.__cdbWinCtlPref.withoutOverlay();
    };
    check("gate: no window built yet -> no injection", gate({}, () => {}), false);
    check(
      "gate: integrated window (both asked, both false) -> no injection",
      gate({}, (s) => (s.__cdbNativeTb(), s.__cdbNoWinCtl())),
      false
    );
    check(
      "gate: bare window -> inject",
      gate({ CLAUDE_NO_WINDOW_CONTROLS: "1" }, (s) => (s.__cdbNativeTb(), s.__cdbNoWinCtl())),
      true
    );
    check(
      "gate: native window (bare never asked, short-circuit) -> inject",
      gate({ CLAUDE_NATIVE_TITLEBAR: "1" }, (s) => s.__cdbNativeTb()),
      true
    );
    {
      const { sandbox } = loadPref({ config: {} });
      check("gate: does not call the mode functions", sandbox.__cdbWinCtlPref.withoutOverlay(), false);
      check("gate: memo left untouched", Object.keys(sandbox.__cdbWinCtlMemo).length, 0);
    }

    // Transparent window: its own observer, looked up at call time.
    const trans = (obs) => {
      const { sandbox } = loadPref({ config: {} });
      if (obs !== undefined) sandbox.__cdbWinTransActive = obs;
      return sandbox.__cdbWinCtlPref.withoutOverlay();
    };
    check("gate: transparency observer absent -> no injection", trans(undefined), false);
    check("gate: transparent window running -> inject", trans(() => true), true);
    check("gate: transparency not running -> no injection", trans(() => false), false);
    check("gate: throwing transparency observer -> no injection", trans(() => { throw new Error("x"); }), false);
    {
      const { sandbox } = loadPref({ config: {} });
      sandbox.__cdbWinTransActive = () => true;
      sandbox.__cdbWinCtlPref.withoutOverlay();
      check("gate: transparent check leaves the memo untouched", Object.keys(sandbox.__cdbWinCtlMemo).length, 0);
    }

    // The rewrite itself, on upstream's shapes.
    const { sandbox: pg } = loadPage(PAGE_SRC_FILE, new FakeEl());
    const rw = pg.__cdbWcoInset.rewrite;
    for (const k of Object.keys(GAP)) {
      check(`rewrite: ${k}`, rw(GAP[k]), FIXED[k]);
      check(`rewrite: ${k} is stable on a second pass`, rw(rw(GAP[k])), FIXED[k]);
    }
    for (const s of UNTOUCHED) check(`rewrite leaves alone: ${s}`, rw(s), s);

    // DOM wiring.
    const kept = new FakeEl("color: red;");
    const nested = new FakeEl(GAP.header);
    const root = new FakeEl(null, [kept, new FakeEl(null, [nested])]);
    const { sandbox, ctx, observers } = loadPage(PAGE_SRC_FILE, root);
    check("dom: initial scan fixes a nested element", nested.getAttribute("style"), FIXED.header);
    check("dom: unrelated style never written", kept.sets, 0);
    check("dom: one observer", observers.length, 1);
    const o = observers[0];
    check("dom: observes the document root", o.target === root, true);
    check(
      "dom: watches style attributes + inserted subtrees",
      JSON.stringify([o.opts.subtree, o.opts.childList, o.opts.attributes, o.opts.attributeFilter]),
      JSON.stringify([true, true, true, ["style"]])
    );
    // React re-sets the upstream value -> attribute record -> rewritten once;
    // our own write's record must not write again.
    nested.attrs.style = GAP.chromeBar;
    nested.sets = 0;
    o.cb([{ type: "attributes", target: nested }]);
    o.cb([{ type: "attributes", target: nested }]);
    check("dom: attribute change rewritten", nested.getAttribute("style"), FIXED.chromeBar);
    check("dom: own write does not loop", nested.sets, 1);
    // A subtree built detached and inserted carries its styles already.
    const deep = new FakeEl(GAP.rtlZoomed);
    const added = new FakeEl(GAP.header, [new FakeEl(null, [deep])]);
    o.cb([{ type: "childList", addedNodes: [added, { nodeType: 3 }] }]);
    check("dom: inserted node rewritten", added.getAttribute("style"), FIXED.header);
    check("dom: inserted descendant rewritten", deep.getAttribute("style"), FIXED.rtlZoomed);
    // dom-ready fires again on reload only, but a second injection into the
    // same document must not stack observers.
    vm.runInContext(PAGE_SRC_FILE, ctx);
    check("dom: re-injection is a no-op", observers.length, 1);
    check("dom: surface exposed once", typeof sandbox.__cdbWcoInset.fixElement, "function");

    // The community patch embeds the page as a JS string literal; prove the
    // escaping round-trips to the same source.
    let wcBin = true;
    try {
      accessSync(WC_PATCH_BIN, constants.X_OK);
    } catch {
      wcBin = false;
    }
    if (!wcBin) {
      console.log("  NOTE add_feature_window_controls not compiled - embed round-trip not checked");
    } else {
      const f = join(scratch, "wc-embed.js");
      writeFileSync(f, '"use strict";void 0;');
      execFileSync(WC_PATCH_BIN, [f], { stdio: "pipe" });
      const out = readFileSync(f, "utf8");
      const m = out.match(/var PAGE_SRC = ("(?:[^"\\]|\\.)*");/);
      check("embed: PAGE_SRC literal found in the patched bundle", !!m, true);
      if (m) {
        check("embed: literal decodes to js/window_controls_page.js", JSON.parse(m[1]) === PAGE_SRC_FILE, true);
      }
    }
  }

  section("[16] the Extra-row IPC sender guard: exact origins, 3P app://localhost included");
  {
    // js/window_controls_main.js behind the reader, both in one vm context
    // exactly as the patch concatenates them. 3P mode serves the SPA from
    // app://localhost, whose parsed origin is the opaque "null": it has to be
    // normalised before the compare, and nothing near it may slip through.
    const MAIN_SRC = readFileSync(join(ROOT, "js", "window_controls_main.js"), "utf8");
    const dir = join(scratch, "userdata-ipc");
    mkdirSync(dir, { recursive: true });
    const handlers = {};
    const appListeners = {};
    const sandbox = {
      console,
      setTimeout,
      process: { platform: "linux", env: {} },
      // The running window was built in bare mode, so the dom-ready inset fix is live.
      __cdbWinCtlMemo: { noWindowControls: true },
      require(id) {
        if (id === "electron") {
          return {
            app: { getPath: () => dir, on: (ev, fn) => { (appListeners[ev] = appListeners[ev] || []).push(fn); }, whenReady: () => new Promise(() => {}) },
            ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } },
          };
        }
        return nodeRequire(id);
      },
    };
    sandbox.globalThis = sandbox;
    const ctx = vm.createContext(sandbox);
    vm.runInContext(PREF_SRC, ctx);
    vm.runInContext(readFileSync(join(ROOT, "js", "sender_guard.js"), "utf8"), ctx);
    vm.runInContext(MAIN_SRC, ctx);
    check("ipc: cdb-wc:pref-read registered", typeof handlers["cdb-wc:pref-read"], "function");
    const from = (u, parent = null) => ({
      sender: { getURL: () => u, isDestroyed: () => false },
      senderFrame: { parent },
    });
    for (const ch of ["cdb-wc:pref-read", "cdb-wc:native-read"]) {
      for (const u of ["https://claude.ai/x", "https://preview.claude.ai/x", "https://claude.com/",
                       "https://preview.claude.com/x", "app://localhost/", "app://localhost/new?x=1"]) {
        check(`ipc: ${ch} accepts ${u}`, handlers[ch](from(u)).ok, true);
      }
      for (const u of ["https://evil.example/", "app://localhost.evil/", "app://localhost:1234/",
                       "app://other/", "file:///home/u/x.html", "http://localhost:3000/",
                       "http://claude.ai/", "not a url"]) {
        check(`ipc: ${ch} rejects ${u}`, handlers[ch](from(u)).ok, false);
      }
      check(`ipc: ${ch} rejects an app://localhost subframe`,
        handlers[ch](from("app://localhost/", {})).ok, false);
    }
    // The inset fix follows the same origins, minus upstream's 3P setup wizard.
    const injected = [];
    for (const u of ["app://localhost/new", "https://claude.ai/new", "app://localhost.evil/",
                     "app://localhost/setup-desktop-3p", "app://localhost/setup-desktop-3p?x=1"]) {
      const wc = { getURL: () => u, on: (ev, fn) => { if (ev === "dom-ready") fn(); },
        executeJavaScript: () => { injected.push(u); return Promise.resolve(); } };
      for (const fn of appListeners["web-contents-created"] || []) fn({}, wc);
    }
    check("inject: app://localhost + claude.ai only, not the 3P setup wizard",
      JSON.stringify(injected), JSON.stringify(["app://localhost/new", "https://claude.ai/new"]));
  }

  // ------------------------------------------ [17] pop-out windows (sub-patch 3)
  section("[17] pop-outs follow the title bar mode through popoutTitleBarOverlay");
  {
    // Upstream's renderer picks a pop-out's chrome from this status: supported
    // -> hidden title bar + drawn caption buttons, unsupported -> a real frame.
    // Native and bare mode must report unsupported (same shape and code as
    // upstream's Wayland answer); integrated mode must hand back upstream's own
    // object untouched.
    const p = runPatch(scratch, "index-popout.js", fixture("!0"));
    check("sub-patch 3 reports its match", /\[OK\] pop-out windows follow[^\n]*: 1/.test(p.out), true);
    check("the schema-map entry is not touched",
      p.patched.includes("popoutTitleBarOverlay:ws(),"), true);
    check("exactly one patched call site", countOf(p.patched, "__CDB_POPOUT_FRAME__"), 1);
    check("upstream's status function is still called unchanged",
      countOf(p.patched, ":pvi(),"), 1);
    check("the injected status reuses upstream's unsupportedCode",
      p.patched.includes('unsupportedCode:"unsupported_session"}:pvi(),'), true);
    check("the pop-out gate keeps the reader guards",
      p.patched.includes("/*__CDB_POPOUT_FRAME__*/popoutTitleBarOverlay:(process.platform===\"linux\"&&((globalThis.__cdbNativeTb?"), true);

    const UP_OK = { status: "supported" };
    const UP_WL = { status: "unsupported", reason: "Pop-out title bar overlay is not available under Wayland", unsupportedCode: "unsupported_session" };
    const popout = (o) => evalFixture(p.patched, { platform: "linux", env: {}, ...o }).features.popoutTitleBarOverlay;
    const shape = (v) => JSON.stringify({ status: v.status, code: v.unsupportedCode, hasReason: typeof v.reason === "string" && v.reason.length > 0 });
    const UNSUP = shape(UP_WL);

    // integrated: pristine, upstream's result in both session kinds
    for (const wayland of [false, true]) {
      const wlOpts = { waylandSession: wayland };
      const v = popout({ ...wlOpts });
      check(`integrated (readers absent, wayland=${wayland}) -> upstream's answer`,
        JSON.stringify(v), JSON.stringify(wayland ? UP_WL : UP_OK));
      const v2 = popout({ ...wlOpts, nativeTb: READER(false), noWinCtl: READER(false) });
      check(`integrated (readers false, wayland=${wayland}) -> upstream's answer`,
        JSON.stringify(v2), JSON.stringify(wayland ? UP_WL : UP_OK));
    }
    // identity of the returned object: the patched code must not wrap or clone it
    {
      const marker = { status: "supported", __identity: true };
      const sb = { process: { platform: "linux", env: {} }, IG: 1, A_: 1, __M: marker };
      vm.runInNewContext(
        p.patched + "\n;pvi=()=>globalThis.__M;globalThis.__R=__cdbFixtureFeatures().popoutTitleBarOverlay;",
        vm.createContext(sb)
      );
      check("integrated: the returned object IS upstream's (identity)", sb.__R === marker, true);
    }
    // native
    for (const via of ["reader", "env"]) {
      const o = via === "reader" ? { nativeTb: READER(true) } : { env: { CLAUDE_NATIVE_TITLEBAR: "1" } };
      check(`native via ${via} -> unsupported with upstream's shape`, shape(popout(o)), UNSUP);
      check(`native via ${via} -> reason names the mode`,
        /native or bare/.test(popout(o).reason), true);
    }
    // bare is treated like native here
    for (const via of ["reader", "env"]) {
      const o = via === "reader" ? { noWinCtl: READER(true) } : { env: { CLAUDE_NO_WINDOW_CONTROLS: "1" } };
      check(`bare via ${via} -> unsupported with upstream's shape`, shape(popout(o)), UNSUP);
    }
    check("native + bare together -> unsupported",
      shape(popout({ nativeTb: READER(true), noWinCtl: READER(true) })), UNSUP);
    // a reader present is the single authority: env alone must not flip it
    check("reader false wins over a set env var",
      JSON.stringify(popout({ nativeTb: READER(false), noWinCtl: READER(false), env: { CLAUDE_NATIVE_TITLEBAR: "1" } })),
      JSON.stringify(UP_OK));
    // non-Linux never consults the modes
    check("non-Linux platforms keep upstream's answer",
      JSON.stringify(evalFixture(p.patched, { platform: "win32", env: {}, nativeTb: READER(true) }).features.popoutTitleBarOverlay),
      JSON.stringify(UP_OK));
    // a transparent main window: the window manager's frame too (the reader is
    // js/window_transparency.js's __cdbWinTransPopoutFramed)
    check("transparency (reader true) -> unsupported with upstream's shape",
      shape(popout({ transpFramed: () => true })), UNSUP);
    check("transparency -> reason names it", /while the window is transparent/.test(popout({ transpFramed: () => true }).reason), true);
    check("transparency + native/bare modes unchanged: still unsupported",
      shape(popout({ transpFramed: () => true, nativeTb: READER(true) })), UNSUP);
    for (const [label, tf] of [["absent", undefined], ["false", () => false], ["not a function", true],
        ["returns a truthy non-boolean", () => "yes"], ["throws", () => { throw new Error("boom"); }]]) {
      check(`transparency reader ${label} -> upstream's answer`,
        JSON.stringify(popout({ transpFramed: tf })), JSON.stringify(UP_OK));
    }
    {
      const marker = { status: "supported", __identity: true };
      for (const [label, tf] of [["absent", undefined], ["throws", () => { throw new Error("x"); }]]) {
        const sb = { process: { platform: "linux", env: {} }, IG: 1, A_: 1, __M: marker };
        if (tf) sb.__cdbWinTransPopoutFramed = tf;
        vm.runInNewContext(
          p.patched + "\n;pvi=()=>globalThis.__M;globalThis.__R=__cdbFixtureFeatures().popoutTitleBarOverlay;",
          vm.createContext(sb)
        );
        check(`transparency reader ${label}: the returned object IS upstream's (identity)`, sb.__R === marker, true);
      }
    }
    check("transparency on a non-Linux platform: upstream's answer",
      JSON.stringify(evalFixture(p.patched, { platform: "win32", env: {}, transpFramed: () => true }).features.popoutTitleBarOverlay),
      JSON.stringify(UP_OK));
    check("the patched call guards the reader with typeof and a try",
      p.patched.includes('typeof globalThis.__cdbWinTransPopoutFramed==="function"') && /try\{return globalThis\.__cdbWinTransPopoutFramed\(\)===!0\}catch/.test(p.patched), true);
    // an older end state (the gate without the transparency condition) is not "already patched"
    const old = runPatchExpectingFailure(scratch, "index-oldgate.js",
      p.patched.replace("||(typeof globalThis.__cdbWinTransPopoutFramed===\"function\"&&(()=>{try{return globalThis.__cdbWinTransPopoutFramed()===!0}catch(_){return!1}})())", ""));
    check("the old pop-out gate without the transparency condition fails loudly", old.status !== 0 && /without the transparent-window frame condition/.test(old.out), true);
    // refusals
    const none = runPatchExpectingFailure(scratch, "index-nopopout.js",
      fixture("!0").replace(/function pvi[^\n]*\n/, "").replace("popoutTitleBarOverlay:pvi()", "popoutTitleBarOverlay:A_"));
    check("a bundle without the call site fails the patch", none.status !== 0 && /popoutTitleBarOverlay call site of an upstream status function in the expected shape: 0\/1/.test(none.out), true);
    const two = runPatchExpectingFailure(scratch, "index-twopopout.js",
      fixture("!0") + "function __x(){return {popoutTitleBarOverlay:pvi(),y:1}}\n");
    check("two call sites fail the patch", two.status !== 0 && /popoutTitleBarOverlay call site of an upstream status function in the expected shape: 2\/1/.test(two.out), true);
    const noFn = runPatchExpectingFailure(scratch, "index-nofn.js",
      fixture("!0").replace("unsupportedCode:\"unsupported_session\"}:{status:\"supported\"}", "unsupportedCode:\"unsupported_session\"}:{status:\"ok\"}"));
    check("an upstream status function in another shape fails the patch", noFn.status !== 0 && /in the expected shape: 0\/1/.test(noFn.out), true);
    // idempotency must assert OUR end state: first marker without the popout one is a failure
    const half = runPatchExpectingFailure(scratch, "index-half.js",
      p.patched.replace("/*__CDB_POPOUT_FRAME__*/", ""));
    check("already-patched without the pop-out gate fails loudly", half.status !== 0 && /pop-out title bar gate/.test(half.out), true);
  }

  // ---------------------------------------------------------------- [18] v19.28495.1
  // v19.28495.1 rewrote the overlay helper: a third parameter carries the
  // pop-out's scrim tint (reportPopoutTitleBarTint) and blends it through the
  // same function as the main window's scrim, and the plain color may be the
  // page blended with the sidebar tint (`kli&&Kli()`, caption buttons over the
  // sidebar). Verbatim upstream shape (index.chunk, `u.` renamed to the
  // sandbox's `EL.`). Both scrim blends are gated in Linux integrated mode; the
  // sidebar blend is upstream's plain color and stays.
  section("[18] v19.28495.1 overlay helper: both scrim blends gated, sidebar color kept");
  {
    const V19_HELPER =
      'function eui(e,t,n){let r=e==="main"&&Eli,i=e==="main"&&Fli,a=Math.max(Yli,Math.round((r?Jli:e==="main"?e9r:t9r)*t)),o=EL.nativeTheme.shouldUseDarkColors,s=e==="main"&&ac!==void 0?o:Mli(),c=s===o?e==="main"&&ac===void 0&&kli&&Kli()||C9r()||VP():RP[s?"dark":"light"],l=r?s?"#efefef":"#0b0b0b":i?qli(c):n?Gli(c,n):c;return s?{color:l,symbolColor:r?"#000":"#c2c2c2",height:a}:{color:l,symbolColor:r?"#fff":"#383838",height:a}}';
    const src = fixture("!0").replace(/function a0n\(e,t\)\{[^\n]*\n/, V19_HELPER + "\n");
    check("the v19.28495.1 fixture replaced the old helper", src.includes("function eui(") && !src.includes("function a0n("), true);
    const p = runPatch(scratch, "index-v19.js", src);
    check(
      "the patch applies to the v19.28495.1 helper",
      /\[OK\] overlay color skips the alpha blend in Linux integrated mode: 1/.test(p.out) && !/\[FAIL\]/.test(p.out),
      true
    );
    execFileSync("node", ["--check", p.file]);
    check("the patched v19.28495.1 fixture passes node --check", true, true);
    check("two gates: the main window's scrim and the pop-out's tint", countOf(p.patched, '&&i?qli(c):!(process.platform==="linux"'), 1);
    check("the pop-out tint branch is gated", /\)&&n\?Gli\(c,n\):c;return /.test(p.patched), true);
    const TINT = (x) => "#TINT(" + x + ")";
    const evalV19 = (platform, env, { sidebar = false } = {}) => {
      const sb = {
        process: { platform, env },
        EL: { nativeTheme: { shouldUseDarkColors: true } },
        Eli: false, Fli: true, Yli: 24, Jli: 44, e9r: 36, t9r: 30,
        ac: undefined, Mli: () => true, kli: sidebar, Kli: () => "#SIDEBAR-BLEND",
        C9r: () => WINDOW_BG, VP: () => "#THEME", RP: { dark: "#R-DARK", light: "#R-LIGHT" },
        qli: BLENDED, Gli: (c) => TINT(c),
        require: () => ({ nativeTheme: { shouldUseDarkColors: true } }),
      };
      vm.runInNewContext(p.patched + "\n;globalThis.__EUI=eui;", vm.createContext(sb));
      return {
        main: sb.__EUI("main", 1, null).color,
        popout: sb.__EUI("popout", 1, { red: 0, green: 0, blue: 0, alpha: 0.4 }).color,
        popoutNoTint: sb.__EUI("popout", 1, null).color,
      };
    };
    const integ = evalV19("linux", {});
    check("integrated: main window with the scrim keeps the plain background", integ.main, WINDOW_BG);
    check("integrated: pop-out with a tint keeps the plain background", integ.popout, WINDOW_BG);
    check("integrated: pop-out without a tint keeps the plain background", integ.popoutNoTint, WINDOW_BG);
    check("integrated: the sidebar color under the buttons is upstream's", evalV19("linux", {}, { sidebar: true }).main, "#SIDEBAR-BLEND");
    const native = evalV19("linux", { CLAUDE_NATIVE_TITLEBAR: "1" });
    check("native: upstream's scrim blend", native.main, BLENDED(WINDOW_BG));
    check("native: upstream's pop-out tint", native.popout, TINT(WINDOW_BG));
    const bare = evalV19("linux", { CLAUDE_NO_WINDOW_CONTROLS: "1" });
    check("bare: upstream's scrim blend and pop-out tint", JSON.stringify([bare.main, bare.popout]), JSON.stringify([BLENDED(WINDOW_BG), TINT(WINDOW_BG)]));
    const win = evalV19("win32", {});
    check("win32: upstream's scrim blend and pop-out tint", JSON.stringify([win.main, win.popout, win.popoutNoTint]), JSON.stringify([BLENDED(WINDOW_BG), TINT(WINDOW_BG), WINDOW_BG]));
    const again = execFileSync(PATCH_BIN, [p.file], { encoding: "utf8" });
    check("second run on the v19.28495.1 shape is idempotent", /\[INFO\] already patched/.test(again) && readFileSync(p.file, "utf8") === p.patched, true);
    const gate = p.patched.match(/:(!\(process\.platform==="linux"[^;]*?\)&&)n\?Gli\(c,n\)/);
    check("found the tint gate to strip", !!gate, true);
    const half = runPatchExpectingFailure(scratch, "index-v19-half.js",
      p.patched.replace(gate[1] + "n?Gli(c,n)", "n?Gli(c,n)"));
    check("already patched with the pop-out tint ungated fails loudly", half.status !== 0 && /overlay-color gate \(patch 2\) is missing/.test(half.out), true);
    const odd = runPatchExpectingFailure(scratch, "index-v19-odd.js", src.replace("n?Gli(c,n):c;", "n?Gli(c,t):c;"));
    check("a tint blend of another argument fails the patch", odd.status !== 0 && /captured locals disagree/.test(odd.out), true);
  }

  // -------------------------------------------------------------- [18b] v19.56994.1
  // The helper gained a fourth parameter (the window is inactive: dimmed button
  // symbols) and one more declarator between the color chain and the return.
  // Verbatim upstream shape (`u.` renamed to the sandbox's `EL.`).
  section("[18b] v19.56994.1 overlay helper: inactive windows, one return object");
  {
    const V19B_HELPER =
      'function V9i(e,t,n,r){let i=e==="main"&&f9i,a=e==="main"&&x9i,o=Math.max(F9i,Math.round((i?P9i:e==="main"?VQi:HQi)*t)),s=EL.nativeTheme.shouldUseDarkColors,c=e==="main"&&yc!==void 0?s:v9i(),l=c===s?e==="main"&&yc===void 0&&h9i&&M9i()||u$i()||$R():XR[c?"dark":"light"],d=i?c?"#efefef":"#0b0b0b":a?N9i(l):n?j9i(l,n):l,[f,p]=r?["rgba(11, 11, 11, 0.35)","rgba(255, 255, 255, 0.35)"]:i?["#000","#fff"]:["#383838","#c2c2c2"];return{color:d,symbolColor:c===i?f:p,height:o}}';
    const src = fixture("!0").replace(/function a0n\(e,t\)\{[^\n]*\n/, V19B_HELPER + "\n");
    check("the v19.56994.1 fixture replaced the old helper", src.includes("function V9i(") && !src.includes("function a0n("), true);
    const p = runPatch(scratch, "index-v19b.js", src);
    execFileSync("node", ["--check", p.file]);
    const evalV19b = (platform, env) => {
      const sb = {
        process: { platform, env },
        EL: { nativeTheme: { shouldUseDarkColors: true } },
        f9i: false, x9i: true, F9i: 24, P9i: 44, VQi: 36, HQi: 30,
        yc: undefined, v9i: () => true, h9i: false, M9i: () => "#SIDEBAR-BLEND",
        u$i: () => WINDOW_BG, $R: () => "#THEME", XR: { dark: "#R-DARK", light: "#R-LIGHT" },
        N9i: BLENDED, j9i: (c) => "#TINT(" + c + ")",
        require: () => ({ nativeTheme: { shouldUseDarkColors: true } }),
      };
      vm.runInNewContext(p.patched + "\n;globalThis.__EUI=V9i;", vm.createContext(sb));
      const tint = { red: 0, green: 0, blue: 0, alpha: 0.4 };
      return { main: sb.__EUI("main", 1, null, false), popout: sb.__EUI("popout", 1, tint, false), inactive: sb.__EUI("popout", 1, tint, true) };
    };
    const integ = evalV19b("linux", {});
    check("integrated: main window, pop-out and inactive pop-out keep the plain background",
      JSON.stringify([integ.main.color, integ.popout.color, integ.inactive.color]), JSON.stringify([WINDOW_BG, WINDOW_BG, WINDOW_BG]));
    check("integrated: upstream's symbol colors, dimmed when inactive",
      JSON.stringify([integ.main.symbolColor, integ.inactive.symbolColor]), JSON.stringify(["#c2c2c2", "rgba(255, 255, 255, 0.35)"]));
    const native = evalV19b("linux", { CLAUDE_NATIVE_TITLEBAR: "1" });
    check("native: upstream's scrim blend and pop-out tint", JSON.stringify([native.main.color, native.popout.color]), JSON.stringify([BLENDED(WINDOW_BG), "#TINT(" + WINDOW_BG + ")"]));
    const again = execFileSync(PATCH_BIN, [p.file], { encoding: "utf8" });
    check("second run on the v19.56994.1 shape is idempotent", /\[INFO\] already patched/.test(again) && readFileSync(p.file, "utf8") === p.patched, true);
    const half = runPatchExpectingFailure(scratch, "index-v19b-half.js", p.patched.replace(/!\(process\.platform==="linux"[^;]*?\)&&n\?j9i/, "n?j9i"));
    check("already patched with the pop-out tint ungated fails loudly", half.status !== 0 && /overlay-color gate \(patch 2\) is missing/.test(half.out), true);
  }

  // ------------------------------------- [19] the second Claude window (sub-patch 4)
  // v19.28495.1 builds the own-page window with titleBarStyle:"hidden" and the
  // pop-out overlay style on every platform. Native mode (and a transparent
  // main window, like the pop-outs) gives it the window manager's frame, bare
  // mode drops the buttons; integrated mode and other platforms keep
  // upstream's options untouched.
  section("[19] the second Claude window follows the title bar mode");
  {
    const p = runPatch(scratch, "index-ownpage.js", fixture("!0"));
    check("sub-patch 4 reports its match", /\[OK\] second Claude window follows/.test(p.out), true);
    check("exactly one second-window gate", countOf(p.patched, "__CDB_OWNPAGE_FRAME__"), 1);
    execFileSync("node", ["--check", p.file]);
    check("the patched fixture passes node --check", true, true);
    const own = (platform, o = {}) => evalFixture(p.patched, { platform, env: {}, ...o }).ownPage;
    const pick = (v) => JSON.stringify([v.titleBarStyle, v.titleBarOverlay === OWN_OVERLAY ? "UPSTREAM" : v.titleBarOverlay]);
    check("integrated (readers absent) -> upstream's hidden bar + overlay", pick(own("linux")), JSON.stringify(["hidden", "UPSTREAM"]));
    check("integrated (readers false) -> upstream's hidden bar + overlay",
      pick(own("linux", { nativeTb: READER(false), noWinCtl: READER(false) })), JSON.stringify(["hidden", "UPSTREAM"]));
    check("native via reader -> framed, no overlay", pick(own("linux", { nativeTb: READER(true) })), JSON.stringify(["default", false]));
    check("native via env -> framed, no overlay", pick(own("linux", { env: { CLAUDE_NATIVE_TITLEBAR: "1" } })), JSON.stringify(["default", false]));
    check("bare -> frameless, no overlay", pick(own("linux", { noWinCtl: READER(true) })), JSON.stringify(["hidden", false]));
    check("native wins over bare", pick(own("linux", { nativeTb: READER(true), noWinCtl: READER(true) })), JSON.stringify(["default", false]));
    check("transparent main window -> framed, no overlay", pick(own("linux", { transpFramed: () => true })), JSON.stringify(["default", false]));
    check("a throwing transparency reader -> upstream's options", pick(own("linux", { transpFramed: () => { throw new Error("x"); } })), JSON.stringify(["hidden", "UPSTREAM"]));
    check("win32 with every mode requested -> upstream's options",
      pick(own("win32", { nativeTb: READER(true), noWinCtl: READER(true), transpFramed: () => true })), JSON.stringify(["hidden", "UPSTREAM"]));
    const again = execFileSync(PATCH_BIN, [p.file], { encoding: "utf8" });
    check("second run is idempotent", /\[INFO\] already patched/.test(again) && readFileSync(p.file, "utf8") === p.patched, true);
    const strip = p.patched.replace(/titleBarStyle:\/\*__CDB_OWNPAGE_FRAME__\*\/[^]*?\?!1:(t\.NCt\(\)),/, 'titleBarStyle:"hidden",titleBarOverlay:$1,');
    check("stripping the gate restores upstream's site", strip.includes('titleBarStyle:"hidden",titleBarOverlay:t.NCt(),'), true);
    const half = runPatchExpectingFailure(scratch, "index-ownpage-half.js", strip);
    check("already patched without the second-window gate fails loudly", half.status !== 0 && /second-window frame gate \(patch 4\) is missing/.test(half.out), true);
    const none = runPatchExpectingFailure(scratch, "index-ownpage-none.js", fixture("!0").replace("Second Claude window", "Another window"));
    check("a bundle without the second window fails the patch", none.status !== 0 && /second window title: 0 matches/.test(none.out), true);
    const moved = runPatchExpectingFailure(scratch, "index-ownpage-moved.js", fixture("!0").replace('titleBarStyle:"hidden",titleBarOverlay:t.NCt(),', 'titleBarOverlay:t.NCt(),'));
    check("a second window without the hidden-bar pair fails the patch", moved.status !== 0 && /pair not found after its title/.test(moved.out), true);
  }

  // The window controls writer: the settings file keeps its mode and stays a
  // symlink (lib/settings-writer.mjs).
  await checkSettingsWriter({ label: "window controls settings file", ok: (c, n) => check(n, c, true), fresh: () => {
    const dir = mkdtempSync(join(scratch, "sw-"));
    const handlers = {};
    const sandbox = { console, setTimeout, process: { platform: "linux", env: {} },
      __cdbDiag: () => {}, __cdbSenderGuard: { okSender: () => true },
      require: (id) => (id === "electron"
        ? { app: { getPath: () => dir, on: () => {}, whenReady: () => Promise.resolve() }, ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } } }
        : nodeRequire(id)) };
    sandbox.globalThis = sandbox;
    const ctx = vm.createContext(sandbox);
    vm.runInContext(PREF_SRC, ctx);
    vm.runInContext(readFileSync(join(ROOT, "js", "window_controls_main.js"), "utf8"), ctx);
    return { dir, write: () => handlers["cdb-wc:pref-set"]({}, true) };
  } });

  console.log("");
  if (failures.length) {
    console.log(`${failures.length} CHECK(S) FAILED:`);
    for (const f of failures) console.log("  - " + f);
    process.exit(1);
  }
  console.log("ALL " + pass + " CHECKS PASSED");
} catch (e) {
  console.error("\nHARNESS ERROR: " + (e && e.stack ? e.stack : e));
  process.exit(1);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
