#!/usr/bin/env node
/*
 * test-window-transparency.mjs - main-process half of the transparent window.
 * Runs the real js/window_transparency.js with electron shimmed and a temporary
 * profile dir: which keys win, native titlebar opt-out, the IPC handlers, which
 * claude.ai webContents get the see-through CSS (main window only), and the
 * transparency slider's live stylesheet swap, locks, validation and the legacy
 * windowOpacity / CLAUDE_WINDOW_OPACITY compatibility.
 */
import { readFileSync, mkdtempSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import Module from "node:module";
import { checkSettingsWriter } from "../lib/settings-writer.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log("  FAIL " + n); } };

function load(dir, env = {}, native = false) {
  const handlers = {}, events = {}, windows = [], listeners = {};
  // Every listener of an event runs, in registration order: the module hooks
  // web-contents-created more than once.
  const on = (e, f) => {
    (listeners[e] ||= []).push(f);
    events[e] = (...a) => { for (const g of listeners[e]) g(...a); };
  };
  const electron = {
    app: { getPath: () => dir, on },
    BrowserWindow: { getAllWindows: () => windows.slice() },
    ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } },
    nativeTheme: { shouldUseDarkColors: true }
  };
  const sandbox = { require: (m) => (m === "electron" ? electron : Module.createRequire(import.meta.url)(m)),
    process: { platform: "linux", env }, console, setTimeout, clearTimeout, __cdbNativeTb: () => native };
  sandbox.globalThis = sandbox;
  { const __c = vm.createContext(sandbox);
    vm.runInContext(readFileSync(new URL("../../../js/sender_guard.js", import.meta.url), "utf8"), __c);
    vm.runInContext(readFileSync(join(ROOT, "js/window_transparency.js"), "utf8"), __c); }
  return { handlers, events, windows, sandbox };
}
const J = JSON.stringify;
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const sender = { sender: { getURL: () => "https://claude.ai/x", isDestroyed: () => false } };

{
  const dir = mkdtempSync(join(tmpdir(), "cdb-wt-"));
  let t = load(dir);
  ok(t.sandbox.__cdbWinTransActive() === false, "active observer: false before any window asked");
  ok(JSON.stringify(t.sandbox.__cdbWinTransExtra()) === "{}", "off by default: no extra options");
  ok(t.sandbox.__cdbWinTransActive() === false, "active observer: false with the switch off");
  const r0 = await t.handlers["cdb-wt:pref-read"](sender);
  ok(r0.ok && r0.enabled === false, "pref-read defaults to off");
  ok(r0.nativeTitlebar === false, "pref-read reports nativeTitlebar false");
  const s = await t.handlers["cdb-wt:pref-set"](sender, true);
  ok(s.ok && s.enabled === true, "pref-set turns it on");
  t = load(dir);
  const x = t.sandbox.__cdbWinTransExtra();
  ok(x.transparent === true && x.backgroundColor === "#00000000", "on: transparent + clear background");
  ok(t.sandbox.__cdbWinTransActive() === true, "active observer: true once the window was built transparent");
  rmSync(dir, { recursive: true });
}
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-wt-"));
  writeFileSync(join(dir, "claude-desktop-extra.json"), '{"windowTransparency": true}');
  const n = load(dir, {}, true);
  ok(JSON.stringify(n.sandbox.__cdbWinTransExtra()) === "{}", "native titlebar: transparency skipped");
  ok(n.sandbox.__cdbWinTransActive() === false, "active observer: false when the native titlebar skipped transparency");
  const rn = await n.handlers["cdb-wt:pref-read"](sender);
  ok(rn.ok && rn.enabled === true && rn.nativeTitlebar === true, "pref-read reports nativeTitlebar true");
  const e = load(dir, { CLAUDE_WINDOW_TRANSPARENCY: "0" });
  ok(JSON.stringify(e.sandbox.__cdbWinTransExtra()) === "{}", "env 0 forces it off");
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), '{"windowTransparency": false}');
  const l = load(dir);
  const r = await l.handlers["cdb-wt:pref-set"](sender, true);
  ok(r.ok === false, "jsonc lock refuses pref-set");
  const bad = await l.handlers["cdb-wt:pref-set"]({ sender: { getURL: () => "https://evil.example", isDestroyed: () => false } }, true);
  ok(bad.ok === false, "foreign origin rejected");
  rmSync(dir, { recursive: true });
}
{
  // The sender guard is exact-origin. 3P mode serves the SPA from
  // app://localhost, whose parsed origin is the opaque "null", so it has to be
  // normalised before the compare - and nothing near it may slip through.
  const dir = mkdtempSync(join(tmpdir(), "cdb-wt-"));
  const t = load(dir);
  const from = (u, parent = null) => ({ sender: { getURL: () => u, isDestroyed: () => false }, senderFrame: { parent } });
  for (const u of ["https://claude.ai/x", "https://preview.claude.ai/x", "https://claude.com/",
                   "https://preview.claude.com/x", "app://localhost/", "app://localhost/new?x=1"]) {
    ok((await t.handlers["cdb-wt:pref-read"](from(u))).ok === true, "sender " + u + " accepted");
  }
  for (const u of ["https://evil.example/", "app://localhost.evil/", "app://localhost:1234/", "app://other/",
                   "file:///home/u/x.html", "http://localhost:3000/", "http://claude.ai/", "not a url"]) {
    ok((await t.handlers["cdb-wt:pref-read"](from(u))).ok === false, "sender " + u + " rejected");
  }
  ok((await t.handlers["cdb-wt:pref-read"](from("app://localhost/", {}))).ok === false,
     "an app://localhost subframe is rejected");
  rmSync(dir, { recursive: true });
}
{
  // Fake webContents / views / windows: only what the dom-ready handler and
  // the browser-window-created hook touch.
  const fakeWc = (url) => {
    const h = {};
    const wc = { css: 0, cssText: [], on: (e, f) => { h[e] = f; }, getURL: () => url, isDestroyed: () => false,
      insertCSS: (c) => { wc.css++; wc.cssText.push(c); return Promise.resolve(); }, fire: (e) => h[e] && h[e]() };
    return wc;
  };
  const view = (wc, children = []) => ({ webContents: wc, children });
  const win = (wc, contentView) => ({ isDestroyed: () => false, webContents: wc, contentView,
    setBackgroundColor() {}, setSize() {} });

  const dir = mkdtempSync(join(tmpdir(), "cdb-wt-"));
  writeFileSync(join(dir, "claude-desktop-extra.json"), '{"windowTransparency": true}');
  const t = load(dir);
  t.sandbox.__cdbWinTransExtra();
  // The insert runs on the webContents' own promise chain, so give it a tick.
  const created = async (wc) => {
    t.events["web-contents-created"](null, wc); wc.fire("dom-ready");
    await new Promise((r) => setTimeout(r, 5));
    return wc.css;
  };

  const mainView = fakeWc("https://claude.ai/new");
  const mainWin = win(fakeWc("claude-ui://bundle/main_window/index.html") /* v19.39161.1 shape; file:// below */, view(null, [view(mainView)]));
  const origSetSize = mainWin.setSize;
  t.events["browser-window-created"](null, mainWin);
  ok(mainWin.setSize === origSetSize, "main window keeps its own setSize (nothing blocks resizes at start)");
  const popWc = fakeWc("https://claude.ai/chat/1");
  const popWin = win(popWc, view(popWc));
  const codeWc = fakeWc("https://claude.ai/code");
  const codeWin = win(fakeWc("file:///x/other.html"), view(null, [view(null, [view(codeWc)])]));
  t.windows.push(mainWin, popWin, codeWin);

  ok(await created(mainView) === 1, "main window's claude.ai child view gets the CSS");
  ok(await created(popWc) === 0, "another window's own claude.ai webContents does not");
  ok(await created(codeWc) === 0, "a claude.ai view nested in another window's contentView does not");
  ok(await created(fakeWc("https://claude.ai/new")) === 1, "an unattached claude.ai webContents still gets it");
  rmSync(dir, { recursive: true });

  // The CSS itself, rendered by a real browser: a design-system Dialog card
  // (.bg-surface-2.rounded-card + data-cds=Dialog, e.g. Settings) stays solid
  // while the Claude Code content card with the same two classes still takes the
  // window alpha. Skipped when no chromium is installed, like the DOM harnesses.
  const css = mainView.cssText.join("\n");
  ok(/\[data-cds=Dialog\]\.bg-surface-2\{background-color:var\(--cds-surface-2\)!important\}/.test(css),
     "the claude.ai CSS carries the solid-dialog rule");
  ok(css.includes("html .dframe-root :where([data-chat-input-container],[data-cds=ChatComposer],") &&
     css.includes("[data-testid=transcript-bottom-fade]") &&
     css.includes("[data-cds-dock-card]") &&
     css.includes("[data-cds-dock-item]") &&
     css.includes("[data-composer-block-stack]") &&
     css.includes("html .dframe-root [data-cds-dock-masked] .in-data-cds-dock-masked\\:bg-page,html .dframe-root [data-chat-input-container] [data-composer-card-holder]{background:transparent!important}") &&
     css.includes("html .dframe-root :where([data-transcript-fade-strip],[data-scroll-fade],[data-docked-column-edge]){background-image:none!important;background-color:transparent!important}") &&
     css.includes("html .dframe-root :where([data-code-composer-column],[data-docked-column-backing],[data-docked-column-edge]){--epitaxy-transcript-surface:transparent!important"),
     "the claude.ai CSS clears the composer dock's backings inside the frame");
  // The Frosted message input rules (custom themes, opt-in) paint the ChatComposer
  // shell at (0,3,0); the clear rule must stay below that, so it is a :where().
  ok(!/html \.dframe-root \[data-cds=ChatComposer\]\{/.test(css), "the ChatComposer shell's clear rule stays below the opt-in frost rules");
  ok(css.includes("[data-cds-part=page-header-ground]:not([data-cds=Dialog] *){display:none!important}") &&
     css.includes("html .dframe-root :where(.tiles-slot:not(.tiles-overlay-shell),.tiles-slot:not(.tiles-overlay-shell) [data-cds=Panel]:not(.tiles-overlay-shell,.tiles-overlay-shell *,[data-cds=AssistantMessage] *)") &&
     css.includes("[class~=\"dock:bg-surface-1\"]") &&
     css.includes("[data-epitaxy-transcript-region] [data-autoscroll-container]"),
     "the claude.ai CSS clears the dock card backings, header ground and docked side panes, and fades the Code scrollport");
  ok(css.includes("@property --cdb-header-cut{syntax:\"<length-percentage>\"") &&
     css.includes("animation-timeline:view(block var(--cds-page-header-pinned-height,0px) 0px)") &&
     css.includes("[data-testid=messages-pane-layout]>[role=none]>[inert]:has(~.bg-surface-1){visibility:hidden!important}") &&
     css.includes("[class~=\"bg-[color:var(--pane-tabs-ground)]\"]") &&
     css.includes("[class~=\"[anchor-name:--second-header]\"]"),
     "the claude.ai CSS masks pages under their sticky header, hides Duet's covered layers and clears the side panel strips");
  ok(css.includes("[style*=\"--list-header-scroll-offset:\"]:not([style*=\"var(--cds-page-header-scroll-offset)\"]){--cds-page-header-pinned-height:var(--list-header-scroll-offset)!important}") &&
     css.includes("html .dframe-root [data-chat-behind-pane]{opacity:0!important}") &&
     css.includes("html .dframe-root :has(>.fc-scrim):has(.sticky.top-0 [data-cds=PageHeader])>.fc-scrim{display:none!important}") &&
     css.includes("border-image:linear-gradient(to bottom,var(--cds-border-line-muted,var(--cds-border)) 16px,transparent 16px) 1!important"),
     "the claude.ai CSS takes the Plugins header height from upstream, hides a chat behind a pane, scopes the scrim rule to page headers and keeps the step line's own tone");
  let chromium = null;
  for (const c of ["chromium", "chromium-browser", "google-chrome-stable", "google-chrome"]) {
    try { chromium = execFileSync("/bin/sh", ["-c", "command -v " + c], { encoding: "utf8" }).trim() || null; } catch {}
    if (chromium) break;
  }
  if (!chromium) {
    console.log("  skip no chromium: the rendered check of the dialog card");
  } else {
    const d = mkdtempSync(join(tmpdir(), "cdb-wt-css-"));
    const f = join(d, "t.html");
    writeFileSync(f, `<!doctype html><html data-own-scroll-layers data-cds-fizzy-lake="color"><meta charset="utf-8"><style>
:root{--cds-surface-0:#111;--cds-surface-1:#1a1a19;--cds-surface-2:#262624;--cds-surface-3:#333;--cds-surface-popover:#303030;--cds-page-bg:#111;--bg-200:0 0% 10%}
.dframe-root[data-variant=web] .dframe-sidebar{--df-web-sidebar-bg:var(--cds-fizzy-lake-color-sidebar,#1f1f1f)}
.dframe-root[data-variant=web][data-collapsed] .dframe-sidebar-body{--df-web-sidebar-bg:var(--cds-surface-popover);background-color:var(--df-web-sidebar-bg)}
@media screen and (resolution <= 1.99x){
  [data-own-scroll-layers]:not([data-sim-native-hole]) .own-scroll-layer:not([data-engine-backdrop-on] *, [data-engine-glass] *),
  [data-own-scroll-layers]:not([data-sim-native-hole]) .own-scroll-layer-host .own-scroll-layer-in-host:not([data-engine-backdrop-on] *, [data-engine-glass] *){background:var(--cds-scroll-fade-strip-color,var(--cds-surface-1)) local;will-change:scroll-position}
  [data-own-scroll-layers]:not([data-sidebar-vibrancy]) .dframe-root[data-variant=web]:not([data-engine-glass]) .dframe-sidebar .dframe-nav-scroll{background:var(--df-web-sidebar-bg) local;will-change:scroll-position}
}
html:not([data-sim-native-hole]) .dframe-root:not([data-engine-backdrop-on]) [data-tiles-viewport] .tiles-shell .epitaxy-own-scroll-layer{background:var(--tile-shell-ground) local;will-change:scroll-position}
[data-tiles-line] .tiles-shell{background:var(--tile-shell-ground,transparent)}
[data-cds=Toolbar]>[data-cds-part=toolbar-ground],[data-cds=Page] [data-cds-part=page-header-ground]{--_toolbar-ground-fill:100%;background-color:color-mix(in srgb,var(--cds-page-bg) var(--_toolbar-ground-fill),transparent)}
.shadow-panel-md,.shadow-panel-lg,.shadow-popover,.shadow-panel-sm,.shadow-card-ring{box-shadow:0 0 0 1px #000}
[class~="before:bg-[var(--epitaxy-transcript-surface,var(--cds-surface-1))]"]{position:relative}[class~="before:bg-[var(--epitaxy-transcript-surface,var(--cds-surface-1))]"]::before{content:"";position:absolute;inset:0;background-color:#1a1b23}
.bg-page{background-color:var(--cds-page-bg)}
[data-cds-dock-masked] .in-data-cds-dock-masked\\:bg-page{background-color:var(--cds-page-bg)}
[data-cds-dock-masked] .in-data-cds-dock-masked\\:bg-ground{background-color:var(--cds-page-bg)}
.hub-scroll-layer{background:#0e1722 local;will-change:scroll-position}
.dframe-root[data-wco][data-variant=web][data-strip-lined]>main.dframe-content>.dframe-content-inner::before{content:"";position:absolute;inset:44px 0 auto 232px;height:1px;background:#0e1722}
[data-chat-input-container]::before{content:"";background:var(--cds-page-bg);box-shadow:0 -8px 16px #111}
.page-fade-b{background-image:linear-gradient(to top,var(--cds-page-bg),transparent)}
.before\\:page-fade-b-soft::before,[data-cds-dock-masked] .in-data-cds-dock-masked\\:before\\:page-fade-b-soft::before{content:"";background-image:linear-gradient(to top,var(--cds-page-bg),transparent)}
[data-cds-dock-masked] .in-data-cds-dock-masked\\:bg-linear-to-b{background-image:linear-gradient(to bottom,var(--cds-page-bg),var(--cds-page-bg))}
.scroll-fade-strip-bottom{background:linear-gradient(to top,var(--cds-scroll-fade-strip-color,var(--cds-surface-1)),rgb(from var(--cds-scroll-fade-strip-color,var(--cds-surface-1)) r g b / .85) 13%,transparent)}
.stacks\\:bg-page{background-color:var(--cds-page-bg)}
.bg-\\[var\\(--epitaxy-transcript-surface\\,var\\(--cds-surface-1\\)\\)\\]{background-color:var(--epitaxy-transcript-surface,var(--cds-surface-1))}
.dock\\:bg-surface-1{background-color:var(--cds-surface-1)}
[data-transcript-cards]::before{content:"";background:var(--cds-surface-1)}
[data-cds-part=page-header-ground]{background-color:color-mix(in srgb,var(--cds-page-bg) 85%,transparent);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px)}
.dframe-root:where([data-test-frost]) [data-chat-input-container] [data-cds=ChatComposer]{background:color-mix(in srgb,#222 30%,transparent)!important;backdrop-filter:blur(20px) saturate(1.2)!important}
.dframe-root:where([data-test-frost-field]) [data-chat-input-container] [data-cds=ChatComposer]{background:transparent!important;backdrop-filter:none!important}
.dframe-root:where([data-test-frost-field]) [data-chat-input-container] .rounded-composer:has([data-cds=ChatComposerEditor]){background:color-mix(in srgb,#222 35%,transparent)!important;backdrop-filter:blur(20px) saturate(1.2)!important}
</style><style>${css}</style>
<div id="dlg" data-cds="Dialog" class="bg-surface-2 rounded-card"></div>
<div id="card" class="bg-surface-2 rounded-card"></div>
<div id="ground" class="bg-surface-1" data-sim-native-ground><div id="frame" class="dframe-root" data-variant="web">
<aside id="side" class="dframe-sidebar"><div id="navscroll" class="dframe-nav-scroll"></div></aside>
<main class="dframe-content"><div id="page" class="bg-surface-1"></div>
<div id="ownscroll" class="own-scroll-layer"></div>
<div class="own-scroll-layer-host"><div id="owninhost" class="own-scroll-layer-in-host"></div></div>
<div id="menu" role="menu" class="own-scroll-layer"></div>
<div id="menufade" role="menu" data-scroll-fade="bottom" class="scroll-fade-strip-bottom"></div>
<div id="elevscroll" class="bg-surface-2 rounded-card shadow-panel-lg own-scroll-layer"></div>
<div id="panel" class="rounded-card bg-surface-2" data-surface="panel" style="background:#1a1a19">
<div id="term" class="group/terminal" style="background-color:rgb(26,26,25)"><div id="xterm" class="xterm-scrollable-element" style="background-color:rgb(26,26,25)"></div></div>
<div id="code" data-cds="CodeView" style="background-color:#1a1a19"></div>
<div id="cm" class="cm-editor" style="background-color:#1a1a19"><div id="gut" class="cm-gutters" style="background-color:#1a1a19"></div></div></div>
<div id="fdlg" data-cds="Dialog" class="bg-surface-2 rounded-card"></div>
<div data-tiles-line data-tiles-viewport style="--tile-shell-ground:#111"><div id="tiles" class="tiles-shell"><div id="corner" style="background:var(--tile-shell-ground)"></div><div id="episcroll" class="epitaxy-own-scroll-layer"></div></div></div>
<div data-cds="Toolbar"><div id="tground" data-cds-part="toolbar-ground"></div></div>
<div data-cds="Page"><div id="hground" data-cds-part="page-header-ground"></div></div>
<div id="elev" class="bg-surface-1 rounded-card border shadow-panel-md"></div>
<div id="elev2" class="bg-surface-2 rounded-card shadow-panel-lg"></div>
<div id="elev3" class="bg-surface-1 shadow-popover"></div>
<div id="flow" class="bg-surface-1 rounded-card shadow-panel-sm"></div>
<div id="ring" class="bg-surface-1 rounded-card shadow-card-ring"></div>
<div id="pane" class="cds-pane-ground bg-surface-2"></div>
<div id="fpane" class="cds-pane-ground bg-surface-2 shadow-panel-md"></div>
<iframe id="ifr" srcdoc="<body>no background</body>"></iframe><iframe id="ifw" class="bg-white"></iframe></main></div></div>
<div class="dframe-root" id="cframe" data-variant="web" data-collapsed><aside class="dframe-sidebar"><div id="cpeek" class="dframe-sidebar-body"><div id="cnav" class="dframe-nav-scroll"></div></div></aside></div>
<div class="epitaxy-root"><div id="pframe" class="dframe-root"><div id="pcontent" class="dframe-content" data-sim-native-ground>
<div id="pground" class="epitaxy-root bg-surface-1" data-sim-native-ground data-popout-ground><div id="pcard" class="bg-surface-2 rounded-card"></div>
<iframe id="pifr" srcdoc="<body>no background</body>"></iframe></div>
<div data-tiles-line style="--tile-shell-ground:#111"><div id="ptiles" class="tiles-shell"><div id="pcorner" style="background:var(--tile-shell-ground)"></div></div></div></div></div></div>
<div data-tiles-line style="--tile-shell-ground:#111"><div id="otiles" class="tiles-shell"></div></div>
<div class="dframe-root" id="xframe"><div id="ycslot" class="w-full sticky before:bg-[var(--epitaxy-transcript-surface,var(--cds-surface-1))]"></div><div id="yrail" data-session-rail-flat class="pane-ground border-s bg-surface-2"></div><div id="yrailf" class="pane-ground border-s bg-surface-2"></div><div id="xdockbox" class="bg-[var(--epitaxy-transcript-surface,var(--cds-surface-1))]"></div><div id="xtcards" data-transcript-cards style="background-color:#1a1b23"></div><div id="xdockv" class="dock:bg-surface-1"></div><div id="xdockmenu" role="menu" class="dock:bg-surface-1"></div><div data-epitaxy-transcript-region><div id="xsticky" class="epitaxy-transcript-typography">sticky prompt</div><div id="xtrans" data-autoscroll-container style="--epitaxy-docked-column-height:112px"></div></div><div data-epitaxy-transcript-region><div id="xtrans0" data-autoscroll-container></div></div><div data-epitaxy-transcript-region dir="rtl"><div id="xtransrtl" data-autoscroll-container></div></div><div data-epitaxy-transcript-region><div id="xtranscard" data-autoscroll-container style="--epitaxy-docked-column-height:112px"><div data-transcript-cards><div class="epitaxy-question-card"></div></div></div></div><div data-epitaxy-transcript-region><div id="xtranstool" data-autoscroll-container style="--epitaxy-docked-column-height:112px"><div data-transcript-cards><div class="epitaxy-tool-card-in-flow"></div></div></div></div><div class="sticky top-0"><div id="xphg" data-cds-part="page-header-ground" style="background-color:#111"></div><div data-cds="PageHeader">Customize</div></div><div data-cds="Dialog"><div id="xdlgphg" data-cds-part="page-header-ground"></div></div><div id="xslot" class="tiles-slot" style="background-color:#111"><div class="tiles-shell"><div id="xpanel" data-cds="Panel" class="bg-surface-2"><div id="xproot" class="cds-root" style="background-color:#1a1a19"><div id="xpmenu" role="menu"></div><div id="xpoppanel" data-cds="Panel" class="bg-surface-3"></div></div></div><div data-cds="AssistantMessage"><div id="xmpanel" data-cds="Panel" class="bg-surface-2"></div></div></div></div><div class="tiles-slot"><div class="tiles-shell tiles-overlay-shell"><div class="overlay-wrap"><div id="xovpanel" data-cds="Panel" class="bg-surface-2"></div></div></div></div></div>
<div class="dframe-root" id="xgframe" data-engine-glass><div data-epitaxy-transcript-region><div id="xtransglass" data-autoscroll-container></div></div></div>
<div id="ophg" data-cds-part="page-header-ground" style="background-color:#111"></div>
<div class="dframe-root" id="kframe" data-wco data-variant="web" data-strip-lined><main class="dframe-content"><div id="kinner" class="dframe-content-inner"><div data-testid="chat-column"><div id="khubscroll" class="hub-scroll-layer" data-log="true" data-autoscroll-container="true" data-claude-chat-column="true"><div id="khubmenu" role="menu"></div></div><div id="kbfade" data-testid="transcript-bottom-fade" class="page-fade-b"><div id="kbs" data-testid="transcript-bottom-backing-start" class="bg-page"></div><div id="kbe" data-testid="transcript-bottom-backing-end" class="bg-page"></div><div id="kgap" data-testid="transcript-bottom-gap" class="bg-page"></div></div><div id="kdock" data-chat-input-container class="sticky bottom-0 bg-page"><div data-cds-dock-masked><div id="kdcard" data-cds-dock-card class="relative z-0 bg-page before:page-fade-b-soft"><div id="kbanner" data-cds="Banner" class="rounded-composer stacks:bg-page"></div></div><div id="kditem" data-cds-dock-item class="in-data-cds-dock-masked:bg-page in-data-cds-dock-masked:before:page-fade-b-soft"><div id="kditemcard" class="rounded-composer bg-surface-1"></div></div><div id="kbstack" data-composer-block-stack class="in-data-cds-dock-masked:bg-linear-to-b"></div><div id="ksband" class="in-data-cds-dock-masked:bg-page"></div><div id="ksbandg" class="in-data-cds-dock-masked:bg-ground"></div><div id="kholder" data-composer-card-holder class="relative in-data-cds-dock-masked:bg-page"><div id="knotice" class="flex rounded-composer bg-surface-1 shadow-card-ring"></div><div id="kwrap" class="pointer-events-auto relative rounded-composer" style="background-color:#111"><div id="kshell" data-cds="ChatComposer" style="background-color:#111"><div id="kfield" class="bg-surface-popover rounded-composer shadow-composer"></div></div><div id="kchin" data-cds="ChatComposerChin" style="background-color:#111;box-shadow:0 0 8px #111"></div></div></div></div></div><div id="kdisc" data-disclaimer style="background-color:#111"></div></div><div style="--epitaxy-transcript-surface:#1a1a19"><div id="kcol" data-code-composer-column style="background-color:var(--epitaxy-transcript-surface)"><div id="ksticky" class="sticky bottom-0 pointer-events-none bg-[var(--epitaxy-transcript-surface)]"></div></div><div id="kback" data-docked-column-backing style="background-color:#1a1a19"></div><div id="kedge" data-docked-column-edge class="scroll-fade-strip-bottom" style="--cds-scroll-fade-strip-color:var(--epitaxy-transcript-surface,var(--cds-surface-1))"></div><div id="kfade" data-transcript-fade-strip style="background-image:linear-gradient(#111,#111)"></div></div></div></main></div>
<div class="dframe-root" id="fframe" data-test-frost><div data-chat-input-container><div id="fshell" data-cds="ChatComposer" style="background-color:#111"></div></div></div>
<div class="dframe-root" id="fframe2" data-test-frost-field><div data-chat-input-container><div id="fshell2" data-cds="ChatComposer" style="background-color:#111"><div id="ffield2" class="bg-surface-popover rounded-composer"><div data-cds="ChatComposerEditor"></div></div></div></div></div>
<div id="odock" data-chat-input-container class="bg-page"><div data-cds="ChatComposer" id="oshell" style="background-color:#111"></div></div>
<div class="dframe-root" id="mframe"><div data-tiles-line style="--tile-shell-ground:#111"><div id="mtiles" class="tiles-shell is-moving"></div></div></div>
<style>.dframe-root:where([data-engine-glass]) .dframe-sidebar{background-color:rgba(20,20,20,0.4)!important;backdrop-filter:blur(14px)!important}</style>
<div class="dframe-root" id="bframe" data-engine-backdrop-on data-engine-glass><aside id="bside" class="dframe-sidebar"></aside><main class="dframe-content"><div id="bd" data-engine-backdrop="mario"><svg><rect width="100" height="100" fill="#112233"/></svg></div><div data-cds="Toolbar"><div id="btground" data-cds-part="toolbar-ground"></div></div></main></div>
<pre id="o"></pre>
<script>var r={};["dlg","card","ground","frame","side","navscroll","ownscroll","owninhost","episcroll","menu","menufade","elevscroll","cpeek","cnav","page","panel","term","xterm","code","cm","gut","fdlg","ifr","ifw","pframe","pcontent","pground","pcard","pifr","tiles","corner","ptiles","pcorner","otiles","mtiles","tground","hground","elev","elev2","elev3","flow","ring","pane","fpane","bframe","bside","btground","kbfade","kbs","kbe","kgap","kdock","kdcard","kbanner","kditem","kditemcard","kbstack","ksband","ksbandg","khubscroll","khubmenu","kholder","knotice","kwrap","kshell","kfield","kchin","kdisc","kcol","ksticky","kback","kedge","kfade","fshell","fshell2","ffield2","odock","oshell","xdockbox","xtcards","xdockv","xdockmenu","xslot","xpanel","xproot","xpmenu","xpoppanel","xmpanel","xovpanel","ophg"].forEach(function(k){r[k]=getComputedStyle(document.getElementById(k)).backgroundColor});r.xtcardsBefore=getComputedStyle(document.getElementById("xtcards"),"::before").backgroundColor;r.bdOpacity=getComputedStyle(document.getElementById("bd")).opacity;r.bsideFilter=getComputedStyle(document.getElementById("bside")).backdropFilter;r.body=getComputedStyle(document.body).backgroundColor;r.kchinShadow=getComputedStyle(document.getElementById("kchin")).boxShadow;r.kdockBefore=getComputedStyle(document.getElementById("kdock"),"::before").backgroundColor;r.kdockBeforeShadow=getComputedStyle(document.getElementById("kdock"),"::before").boxShadow;r.kdcardBeforeBg=getComputedStyle(document.getElementById("kdcard"),"::before").backgroundColor;r.kdcardBeforeImg=getComputedStyle(document.getElementById("kdcard"),"::before").backgroundImage;r.kditemBeforeBg=getComputedStyle(document.getElementById("kditem"),"::before").backgroundColor;r.kditemBeforeImg=getComputedStyle(document.getElementById("kditem"),"::before").backgroundImage;r.kbfadeImg=getComputedStyle(document.getElementById("kbfade")).backgroundImage;r.kbstackImg=getComputedStyle(document.getElementById("kbstack")).backgroundImage;r.kedgeImg=getComputedStyle(document.getElementById("kedge")).backgroundImage;r.kfadeImage=getComputedStyle(document.getElementById("kfade")).backgroundImage;r.hgroundDisplay=getComputedStyle(document.getElementById("hground")).display;r.innerBefore=getComputedStyle(document.getElementById("kinner"),"::before").backgroundColor;r.ycslotBefore=getComputedStyle(document.getElementById("ycslot"),"::before").backgroundColor;r.yrail=getComputedStyle(document.getElementById("yrail")).backgroundColor;r.yrailf=getComputedStyle(document.getElementById("yrailf")).backgroundColor;r.xphgDisplay=getComputedStyle(document.getElementById("xphg")).display;r.xdlgphgDisplay=getComputedStyle(document.getElementById("xdlgphg")).display;r.ophgDisplay=getComputedStyle(document.getElementById("ophg")).display;r.xtransMask=getComputedStyle(document.getElementById("xtrans")).maskImage||getComputedStyle(document.getElementById("xtrans")).webkitMaskImage;r.xtransSize=getComputedStyle(document.getElementById("xtrans")).maskSize||getComputedStyle(document.getElementById("xtrans")).webkitMaskSize;r.xtransPos=getComputedStyle(document.getElementById("xtrans")).maskPosition||getComputedStyle(document.getElementById("xtrans")).webkitMaskPosition;r.xtrans0Size=getComputedStyle(document.getElementById("xtrans0")).maskSize||getComputedStyle(document.getElementById("xtrans0")).webkitMaskSize;r.xtransrtlPos=getComputedStyle(document.getElementById("xtransrtl")).maskPosition||getComputedStyle(document.getElementById("xtransrtl")).webkitMaskPosition;r.xstickyMask=getComputedStyle(document.getElementById("xsticky")).maskImage||getComputedStyle(document.getElementById("xsticky")).webkitMaskImage;r.xtranscardMask=getComputedStyle(document.getElementById("xtranscard")).maskImage||getComputedStyle(document.getElementById("xtranscard")).webkitMaskImage;r.xtranscardSize=getComputedStyle(document.getElementById("xtranscard")).maskSize||getComputedStyle(document.getElementById("xtranscard")).webkitMaskSize;r.xtranstoolMask=getComputedStyle(document.getElementById("xtranstool")).maskImage||getComputedStyle(document.getElementById("xtranstool")).webkitMaskImage;r.xtransglassMask=getComputedStyle(document.getElementById("xtransglass")).maskImage||getComputedStyle(document.getElementById("xtransglass")).webkitMaskImage;r.kcolVar=getComputedStyle(document.getElementById("kcol")).getPropertyValue("--epitaxy-transcript-surface").trim();r.fshellFilter=getComputedStyle(document.getElementById("fshell")).backdropFilter;r.ffield2Filter=getComputedStyle(document.getElementById("ffield2")).backdropFilter;o.textContent="CDB-BEGIN"+JSON.stringify(r)+"CDB-END"</script>`);
    const dump = execFileSync(chromium, ["--headless", "--disable-gpu", "--no-sandbox", "--virtual-time-budget=2000",
      "--dump-dom", "file://" + f], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const m = /CDB-BEGIN(\{.*?\})CDB-END/.exec(dump.replace(/&quot;/g, '"'));
    const got = m ? JSON.parse(m[1]) : {};
    ok(/^rgb\(38, 38, 36\)$/.test(got.dlg || ""), "a Dialog card renders solid surface-2 (" + got.dlg + ")");
    ok(!!got.card && !/^rgb\(/.test(got.card), "the same classes without data-cds=Dialog still fade (" + got.card + ")");
    // In the app frame only .dframe-root carries the alpha: the wrappers above it
    // (body, the bg-surface-1 ground) and the sidebar, page surfaces, Code-tab
    // panel cards, terminal and CodeView inside it stay clear, so nothing stacks.
    const clear = (v) => v === "rgba(0, 0, 0, 0)";
    ok(!!got.frame && !clear(got.frame) && !/^rgb\(/.test(got.frame), "the frame root carries the alpha (" + got.frame + ")");
    const stacked = ["body", "ground", "side", "navscroll", "ownscroll", "owninhost", "episcroll", "page", "panel", "term", "xterm", "code", "cm", "gut", "tiles", "corner", "flow", "ring", "pane"].filter((k) => !clear(got[k]));
    ok(stacked.length === 0, "nothing above or inside the frame adds a second layer" + (stacked.length ? ": " + stacked.map((k) => k + "=" + got[k]).join(", ") : ""));
    ok(clear(got.navscroll) && clear(got.ownscroll) && clear(got.owninhost) && clear(got.episcroll),
       "sub-2x own-scroll-layers (.dframe-nav-scroll, .own-scroll-layer, .own-scroll-layer-in-host, .epitaxy-own-scroll-layer) stay clear (#340): " +
       JSON.stringify({ navscroll: got.navscroll, ownscroll: got.ownscroll, owninhost: got.owninhost, episcroll: got.episcroll }));
    ok(got.menu === "rgb(51, 51, 51)" && got.menufade === "rgb(51, 51, 51)" && got.elevscroll === "rgb(38, 38, 36)",
       "solid menus (even carrying [data-scroll-fade]) and elevated cards carrying .own-scroll-layer stay opaque (" + got.menu + ", " + got.menufade + ", " + got.elevscroll + ")");
    ok(got.cpeek === "rgb(48, 48, 48)" && clear(got.cnav),
       "collapsed sidebar hover-peek keeps its opaque popover surface while .dframe-nav-scroll inside stays clear (" + got.cpeek + ", " + got.cnav + ")");
    ok(/^rgb\(38, 38, 36\)$/.test(got.fdlg || ""), "a Dialog inside the frame stays solid (" + got.fdlg + ")");
    // Embedded documents get an opaque backing (the page has no background of its own).
    ok(got.ifr === "rgb(26, 26, 25)", "an iframe in the frame gets an opaque surface-1 backing (" + got.ifr + ")");
    ok(got.ifw === "rgba(0, 0, 0, 0)", "an iframe with its own bg-* utility is left to it (" + got.ifw + ")");
    // A pop-out's tree (ion-dist 5.1231.2: PopoutFrame .dframe-root > .dframe-content >
    // the code-session ground .bg-surface-1[data-popout-ground]) keeps one alpha layer.
    ok(!!got.pframe && !clear(got.pframe) && !/^rgb\(/.test(got.pframe), "a pop-out's frame root carries the alpha (" + got.pframe + ")");
    const pstacked = ["pcontent", "pground", "pcard", "ptiles", "pcorner"].filter((k) => !clear(got[k]));
    ok(pstacked.length === 0, "nothing inside a pop-out's frame adds a second layer" + (pstacked.length ? ": " + pstacked.map((k) => k + "=" + got[k]).join(", ") : ""));
    ok(got.pifr === "rgb(26, 26, 25)", "an iframe in a pop-out gets the opaque backing (" + got.pifr + ")");
    // The Code view's tiles (.tiles-shell, painted with --tile-shell-ground) go clear on the frame's layer...
    ok(clear(got.tiles) && clear(got.corner), "the Code view's .tiles-shell and what paints with its ground are clear in the frame (" + got.tiles + ", " + got.corner + ")");
    ok(clear(got.ptiles) && clear(got.pcorner), "and in a pop-out's frame (" + got.ptiles + ", " + got.pcorner + ")");
    // ...but only there: outside a .dframe-root nothing would be behind them.
    // Elevated cards stay solid; in-flow cards (also with a shadow) and the docked rail go clear.
    ok(got.elev === "rgb(26, 26, 25)" && got.elev3 === "rgb(26, 26, 25)", "an elevated bg-surface-1 card (shadow-panel-md / shadow-popover) is opaque (" + got.elev + ", " + got.elev3 + ")");
    ok(got.elev2 === "rgb(38, 38, 36)", "an elevated bg-surface-2 card (shadow-panel-lg) is opaque (" + got.elev2 + ")");
    ok(clear(got.flow) && clear(got.ring) && clear(got.page), "in-flow bg-surface-1 cards (also with shadow-panel-sm or shadow-card-ring) stay clear (" + got.flow + ", " + got.ring + ")");
    ok(clear(got.pane), "the docked session rail (.cds-pane-ground.bg-surface-2) is clear (" + got.pane + ")");
    ok(got.fpane === "rgb(38, 38, 36)", "a floating .cds-pane-ground (elevated) stays opaque (" + got.fpane + ")");
    // The header grounds carry the page colour at the window alpha, the same mix as the frame layer.
    ok(!!got.tground && !clear(got.tground) && !/^rgb\(/.test(got.tground) && got.tground === got.frame && got.hground === got.frame,
       "the toolbar and page-header grounds are the page colour at the window alpha, not clear and not opaque (" + got.tground + ", " + got.hground + " vs frame " + got.frame + ")");
    ok(got.otiles === "rgb(17, 17, 17)", "a .tiles-shell outside any frame keeps its ground (" + got.otiles + ")");
    ok(!!got.mtiles && !clear(got.mtiles) && !/^rgb\(/.test(got.mtiles), "a moving .tiles-shell is not cleared: it carries the page colour at the window alpha (" + got.mtiles + ")");
    ok(clear(got.bframe) && clear(got.bside) && clear(got.btground) && got.bdOpacity === "0.8" && got.bsideFilter === "none",
       "with an animated SVG backdrop active, [data-engine-backdrop] carries the window alpha while the frame, sidebar and toolbar ground go clear (" +
       JSON.stringify({ bframe: got.bframe, bside: got.bside, btground: got.btground, bdOpacity: got.bdOpacity, bsideFilter: got.bsideFilter }) + ")");
    // The composer dock: once a conversation has messages, Chat's input container,
    // dock cards/items/block stacks, card holder, ChatComposer shell, chin and
    // the transcript's bottom backings/fade, and the Code tab's composer column
    // and docked backing/edge, painted the page colour over the frame - a second
    // alpha layer (or an 85% black relative-color fade edge), a darker box round
    // the input.
    const dstacked = ["kbfade", "kbs", "kbe", "kgap", "kdock", "kdcard", "kditem", "kbstack", "ksband", "ksbandg", "khubscroll", "kholder", "kwrap", "kshell", "kchin", "kdisc", "kcol", "ksticky", "kback", "kedge", "kfade"].filter((k) => !clear(got[k]));
    ok(dstacked.length === 0 && clear(got.innerBefore) && got.khubmenu === "rgb(51, 51, 51)" && clear(got.kdockBefore) && got.kdockBeforeShadow === "none" &&
       clear(got.kdcardBeforeBg) && got.kdcardBeforeImg === "none" &&
       clear(got.kditemBeforeBg) && got.kditemBeforeImg === "none" &&
       got.kchinShadow === "none" && got.kbfadeImg === "none" && got.kbstackImg === "none" &&
       got.kedgeImg === "none" && got.kfadeImage === "none" && got.kcolVar === "transparent",
       "the composer dock (Chat and Code) adds no second layer on the frame" + (dstacked.length ? ": " + dstacked.map((k) => k + "=" + got[k]).join(", ") : "") +
       " " + JSON.stringify({ before: got.kdockBefore, beforeShadow: got.kdockBeforeShadow, kdcardBefore: [got.kdcardBeforeBg, got.kdcardBeforeImg], kditemBefore: [got.kditemBeforeBg, got.kditemBeforeImg], chinShadow: got.kchinShadow, bfade: got.kbfadeImg, bstack: got.kbstackImg, edge: got.kedgeImg, fade: got.kfadeImage, colVar: got.kcolVar }));
    ok(got.kfield === "rgb(51, 51, 51)" && got.knotice === "rgb(26, 26, 25)" &&
       got.kbanner === "rgb(17, 17, 17)" && got.kditemcard === "rgb(26, 26, 25)",
       "the rounded input field and notice cards in the dock keep their solid ground (" + got.kfield + ", " + got.knotice + ", " + got.kbanner + ", " + got.kditemcard + ")");
    ok(!clear(got.fshell) && got.fshellFilter !== "none",
       "opt-in frosted ChatComposer keeps its frosted fill and blur over the :where() clear rule (" + got.fshell + ", " + got.fshellFilter + ")");
    ok(clear(got.fshell2) && !clear(got.ffield2) && got.ffield2 !== "rgb(51, 51, 51)" && got.ffield2Filter !== "none",
       "opt-in frostedReplyField keeps the shell clear and frosts the inner field (" + got.fshell2 + ", " + got.ffield2 + ", " + got.ffield2Filter + ")");
    ok(!clear(got.odock) && got.oshell === "rgb(17, 17, 17)", "outside a frame the dock keeps its fills (" + got.odock + ", " + got.oshell + ")");
    // The Code dock's bare transcript-surface backing and dock:bg-surface-1 (the
    // box behind question and permission cards), the page-header-ground of pages
    // without a [data-cds=Page] wrapper, and docked side panes (.tiles-slot).
    ok(clear(got.xdockbox) && clear(got.xtcards) && clear(got.xtcardsBefore) && clear(got.xdockv) && got.xdockmenu === "rgb(51, 51, 51)",
       "the Code dock's bare backings and [data-transcript-cards] go clear while a menu carrying dock:bg-surface-1 stays solid (" +
       [got.xdockbox, got.xtcards, got.xtcardsBefore, got.xdockv, got.xdockmenu].join(", ") + ")");
    ok(got.xphgDisplay === "none" && got.hgroundDisplay === "none" && got.xdlgphgDisplay !== "none" && got.ophgDisplay !== "none",
       "a page-header-ground in the frame is hidden with or without a Page wrapper, keeping Dialog and outside grounds visible (" +
       [got.xphgDisplay, got.hgroundDisplay, got.xdlgphgDisplay, got.ophgDisplay].join(", ") + ")");
    // 6.28899: the card slot's backing moved to ::before, and the docked session
    // rail is [data-session-rail-flat].pane-ground.bg-surface-2.
    ok(clear(got.ycslotBefore), "the card slot's ::before backing goes clear (" + got.ycslotBefore + ")");
    ok(clear(got.yrail) && got.yrailf === "rgb(38, 38, 36)", "the docked session rail is clear, a floating one stays solid (" + got.yrail + ", " + got.yrailf + ")");
    ok(clear(got.xslot) && clear(got.xpanel) && clear(got.xproot) &&
       got.xpmenu === "rgb(51, 51, 51)" && got.xpoppanel === "rgb(51, 51, 51)" &&
       got.xmpanel === "rgb(38, 38, 36)" && got.xovpanel === "rgb(38, 38, 36)",
       "a docked side pane adds no second layer while menus, surface-3 popovers, assistant-message panels and overlay panes stay solid (" +
       [got.xslot, got.xpanel, got.xproot, got.xpmenu, got.xpoppanel, got.xmpanel, got.xovpanel].join(", ") + ")");
    ok(/linear-gradient.*(?:transparent|rgba\(0, 0, 0, 0\))/.test(got.xtransMask || "") &&
       /112px/.test(got.xtransSize || "") &&
       /^16px (?:100%|calc\(100% - 0px\)), 100% (?:100%|calc\(100% - 0px\))$/.test(got.xtrans0Size || "") &&
       /^100%\s+0/.test(got.xtransPos || "") &&
       /^(?:0%|0px)\s+0/.test(got.xtransrtlPos || "") &&
       got.xstickyMask === "none" &&
       got.xtransglassMask === "none" &&
       /linear-gradient/.test(got.xtranscardMask || "") &&
       !/transparent|rgba\(0, 0, 0, 0\)/.test(got.xtranscardMask || "") &&
       /112px/.test(got.xtranscardSize || "") &&
       /linear-gradient/.test(got.xtranstoolMask || "") &&
       !/transparent|rgba\(0, 0, 0, 0\)/.test(got.xtranstoolMask || ""),
       "the Code scrollport fades out above --epitaxy-docked-column-height with LTR/RTL scrollbar strips, while sticky prompt pills, [data-engine-glass], and in-flow question/tool cards stay un-faded (" +
       JSON.stringify({ xtransMask: got.xtransMask, xtransSize: got.xtransSize, xtrans0Size: got.xtrans0Size, xtransPos: got.xtransPos, xtransrtlPos: got.xtransrtlPos, xstickyMask: got.xstickyMask, xtransglassMask: got.xtransglassMask, xtranscardMask: got.xtranscardMask, xtranscardSize: got.xtranscardSize, xtranstoolMask: got.xtranstoolMask }) + ")");
    // 19.39161: pages scroll under see-through sticky headers, Duet stacks its
    // panes over the chat, and bg-ground / the panel strips paint the page colour.
    // A page of its own: these need real layout and a scrolled container.
    const g = join(d, "t2.html");
    // The Plugins page: a plain sticky header of height h, then a .cds-page-body
    // with a wrapper forwarding a var() and, below it, the content element with
    // the measured px value (none when offset is null).
    const plugins = (n, h, offset) =>
      `<div class="scroller" id="s${n}" data-testid="pane-scroller"><div role="none"><div class="sticky bg-surface-1" style="height:${h}px"><div data-cds="PageHeader"></div></div>` +
      `<div id="wrap${n}" class="flex-1"><div data-cds="Page"><div id="pbody${n}" class="cds-page-body"><div id="fwd${n}" style="--list-header-scroll-offset: var(--cds-page-header-scroll-offset)"><div>` +
      `<div id="plug${n}" style="${offset ? "--list-header-scroll-offset: " + offset + ";" : ""}height:1000px"></div></div></div></div></div></div></div></div>`;
    writeFileSync(g, `<!doctype html><html><meta charset="utf-8"><style>
:root{--cds-surface-1:#1a1a19;--cds-surface-2:#262624;--cds-surface-3:#333;--cds-surface-popover:#303030;--cds-page-bg:#111;--cds-border:#444;--pane-tabs-ground:#111}
body{margin:0}.sticky{position:sticky;top:0}.absolute{position:absolute}.scroller{height:300px;width:900px;overflow-y:auto}
.bg-ground,.bg-page{background-color:var(--cds-page-bg)}
.bg-surface-1{background-color:var(--cds-surface-1)}.bg-surface-2{background-color:var(--cds-surface-2)}
.bg-surface-3{background-color:#333}.bg-surface-popover{background-color:#303030}
.feather::before,.feather::after{content:"";background:#111}
.strip{background-color:var(--pane-tabs-ground)}.second{background-color:#111}
.fade{background-image:linear-gradient(#111,transparent)}
.border-divider{border-left:1px solid #444}
</style><style>${css}</style>
<div class="dframe-root">
<div class="scroller" id="s1"><div data-cds="Page" style="--cds-page-header-pinned-height:100px"><div id="ph" class="sticky bg-ground" style="height:100px"><div data-cds-part="header-column"></div><div id="phline" data-cds-part="line" class="bg-ground"></div></div><div id="body" class="cds-page-body" style="height:1000px"></div></div></div>
${plugins(2, 176, "176px")}
${plugins(3, 252, "252px")}
${plugins(4, 176, null)}
<div data-cds="Dialog"><div class="scroller"><div data-cds="Page"><div id="dph" class="bg-ground"><div data-cds-part="header-column"></div></div><div id="dbody" class="cds-page-body" style="height:1000px"></div></div></div></div>
<div id="flow" class="bg-ground"></div><div id="stick" class="sticky bg-ground"></div><div id="abs" class="absolute bg-ground"></div>
<div role="menu"><div id="inmenu" class="bg-ground"></div></div>
<div id="smenu" role="menu" class="bg-ground"></div><div id="scard" class="bg-ground bg-surface-3"></div><div id="spop" class="bg-ground bg-surface-popover"></div><div id="sdlg" data-cds="Dialog" class="bg-ground"></div><div class="bg-surface-2"><div id="incard" class="bg-ground"></div></div>
<div><div><div id="meet" class="sticky top-0 bg-page"><div data-cds="PageHeader"></div><div id="meetfade" class="fade page-fade-t-soft"></div></div><div id="cal" class="flex-1" style="height:300px"></div></div><div id="scrim" class="fc-scrim"></div></div>
<div><div id="scrim2" class="fc-scrim"></div></div>
<main data-testid="chat-column" data-chat-behind-pane inert><div id="behind" data-chat-behind-pane></div></main><main id="column" data-testid="chat-column"></main>
<div data-testid="messages-pane-layout"><div role="none"><div id="chat" inert><div class="feather after:page-fade-t-soft" id="feather"></div><div id="thread" data-testid="messages-thread" style="--messages-bar-overlap:96px"></div></div><div id="tasks" data-testid="messages-pane" class="bg-surface-1" inert><div id="rail" class="border-divider"><div><div class="bg-ground">last step</div></div></div></div><div id="session" class="bg-surface-1"></div></div></div>
<div data-testid="messages-pane-layout"><div role="none"><div id="chat2"></div><div data-testid="messages-pane" class="bg-surface-1"></div></div></div>
<div data-testid="messages-pane-layout"><div role="none"><div id="chat3" inert></div></div></div>
<div id="tabs" class="strip bg-[color:var(--pane-tabs-ground)]"></div><div id="second" class="second [anchor-name:--second-header]"></div>
</div>
<div id="oflow" class="bg-ground"></div><div id="obehind" data-chat-behind-pane></div>
<pre id="o"></pre><pre id="q"></pre>
<script>var r={},cs=function(k,p){return getComputedStyle(document.getElementById(k),p)};
["ph","phline","dph","flow","stick","abs","inmenu","incard","smenu","scard","spop","sdlg","meet","tabs","second","oflow"].forEach(function(k){r[k]=cs(k).backgroundColor});
["chat","tasks","session","chat2","chat3"].forEach(function(k){r[k]=cs(k).visibility});
r.meetfade=cs("meetfade").backgroundImage;r.cal=cs("cal").maskImage;r.scrim=cs("scrim").display;r.dbody=cs("dbody").maskImage;
r.featherB=cs("feather","::before").backgroundColor;r.featherA=cs("feather","::after").backgroundColor;r.thread=cs("thread").maskImage;r.rail=cs("rail").borderImageSource;
r.scrim2=cs("scrim2").display;["behind","column","obehind"].forEach(function(k){r[k]=cs(k).opacity});
r.fwd=["fwd2","fwd3"].map(function(k){return cs(k).maskImage});r.bare=[cs("wrap4").maskImage,cs("fwd4").maskImage,cs("plug4").maskImage];r.plug=cs("plug2").maskImage;
o.textContent="CDB-BEGIN"+JSON.stringify(r)+"CDB-END";
// The scroll-timeline values need rendered frames, which --dump-dom does not wait
// for: the page polls on a timer (timers run under virtual time), scrolls once the
// timelines are live and writes the values, into an element of its own, only once
// the page body's cut has moved (all scrollers update in the same frame). The
// frame-rate flags below make Chromium render meanwhile.
var ids=["body","plug2","plug3","pbody2","pbody3"],rest,n=0;
function cut(k){return cs(k).getPropertyValue("--cdb-header-cut")}
function step(){var v=ids.map(cut);
if(!rest){if(v[0]!=="0px"){rest=v;["s1","s2","s3","s4"].forEach(function(k){document.getElementById(k).scrollTop=250})}}
else if(parseFloat(v[0])>0){q.textContent="CDB-CUT"+JSON.stringify({rest:rest.map(parseFloat),cut:v.map(parseFloat)})+"CDB-END";return}
if(++n<100)setTimeout(step,50)}
setTimeout(step,50)</script>`);
    // Without a vsync or frame-rate limit frames are produced under virtual time.
    // Should a dump still miss them, the run is retried for the frame-dependent
    // values only; no frame in any try fails those checks.
    const run = () => execFileSync(chromium, ["--headless", "--disable-gpu", "--no-sandbox", "--virtual-time-budget=10000",
      "--disable-frame-rate-limit", "--disable-gpu-vsync", "--dump-dom", "file://" + g],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).replace(/&quot;/g, '"');
    const json = (re, text) => { const m = re.exec(text); return m ? JSON.parse(m[1]) : null; };
    const dump2 = run();
    const v = json(/CDB-BEGIN(\{.*?\})CDB-END/, dump2) || {};
    let c = json(/CDB-CUT(\{.*?\})CDB-END/, dump2);
    for (let i = 1; !c && i < 10; i++) c = json(/CDB-CUT(\{.*?\})CDB-END/, run());
    const { rest, cut } = c || {};
    const near = (n, want) => typeof n === "number" && Math.abs(n - want) < 0.2;
    // Each scroller is scrolled by 250. The [data-cds=Page] body and the Plugins
    // content elements are 1000px tall with their top on their header's lower
    // edge (100, 176 and 252px), so the cut is 250/1000 = 25% into each, whatever
    // the header's height. The Plugins .cds-page-body around the content has no
    // pinned height (inset 0), so it is cut at the scrollport's top edge, which
    // shows nothing: (250 - 176)/1000 = 7.4%, and 0% under the 252px header.
    ok(near(rest?.[0], 0) && near(cut?.[0], 25),
       "a page body is whole at rest and cut at its header's lower edge when scrolled (" + JSON.stringify([rest, cut]) + ")");
    ok(near(cut?.[1], 25) && near(cut?.[2], 25) && near(cut?.[3], 7.4) && near(cut?.[4], 0),
       "the Plugins content is cut on the lower edge of a 176px and of a 252px header (" + JSON.stringify(cut) + ")");
    ok(/linear-gradient/.test(v.plug || "") && v.fwd?.every((m) => m === "none") && v.bare?.every((m) => m === "none"),
       "Plugins: the content element is masked, the var() wrapper is not, and nothing is without a published height (" + JSON.stringify([v.fwd, v.bare]) + ")");
    ok(clear(v.ph) && clear(v.phline) && v.dph === "rgb(17, 17, 17)" && v.dbody === "none",
       "the page header is clear while a dialog's keeps its ground and its body unmasked (" + [v.ph, v.phline, v.dph, v.dbody].join(", ") + ")");
    ok(clear(v.flow) && ["stick", "abs", "inmenu", "incard", "oflow"].every((k) => v[k] === "rgb(17, 17, 17)"),
       "an in-flow bg-ground is clear; sticky, absolute, menu, card and outside-frame ones stay (" + ["flow", "stick", "abs", "inmenu", "incard", "oflow"].map((k) => v[k]).join(", ") + ")");
    ok(["smenu", "scard", "spop", "sdlg"].every((k) => !!v[k] && !clear(v[k])),
       "a bg-ground element that is itself a menu, card, popover or dialog stays solid (" + ["smenu", "scard", "spop", "sdlg"].map((k) => v[k]).join(", ") + ")");
    ok(v.behind === "0" && v.obehind === "1" && v.column === "1",
       "a chat behind a side pane is hidden, one outside the frame or without the mark is not (" + [v.behind, v.obehind, v.column].join(", ") + ")");
    ok(!!v.scrim2 && v.scrim2 !== "none", "a composer scrim without a page header beside it stays (" + v.scrim2 + ")");
    ok(clear(v.meet) && v.meetfade === "none" && v.scrim === "none" && /linear-gradient/.test(v.cal || ""),
       "Meetings: the header, its fade and the scrim are gone and the calendar fades out (" + [v.meet, v.meetfade, v.scrim, v.cal].join(", ") + ")");
    ok(v.chat === "hidden" && v.tasks === "hidden" && v.session === "visible" && v.chat2 === "visible" && v.chat3 === "visible",
       "Duet: every covered [inert] layer is hidden, the top one and an uncovered chat are not (" + [v.chat, v.tasks, v.session, v.chat2, v.chat3].join(", ") + ")");
    ok(clear(v.featherB) && clear(v.featherA) && /linear-gradient/.test(v.thread || "") && /linear-gradient/.test(v.rail || ""),
       "Duet: the top bar's band is clear, the messages fade out and the step line ends at the last step (" + [v.featherB, v.featherA].join(", ") + ")");
    ok(clear(v.tabs) && clear(v.second), "the side panel's tab strip and toolbar row are clear (" + [v.tabs, v.second].join(", ") + ")");
    rmSync(d, { recursive: true });
  }
}

// --- the transparency slider: pref-read fields, preview/set, locks, validation,
// and the live stylesheet swap on the main window's claude.ai view. The level
// is 1 - alpha: level 0.2 renders alpha 0.8.
{
  const read = (t) => t.handlers["cdb-wt:pref-read"](sender);
  const json = (dir) => JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8"));

  const dir = mkdtempSync(join(tmpdir(), "cdb-wt-"));
  writeFileSync(join(dir, "claude-desktop-extra.json"), '{"windowTransparency": true, "theme": "mario"}');
  const t = load(dir);
  const r0 = await read(t);
  ok(r0.level === 0.2 && r0.levelSource === "default" && r0.levelLocked === false && r0.levelEnvForced === false,
     "pref-read reports level 0.2 from the default, unlocked: " + JSON.stringify(r0));
  ok(r0.opacity === undefined && r0.opacitySource === undefined, "pref-read no longer carries opacity fields");

  // Not built yet (active null): set still saves, preview writes nothing.
  const p0 = await t.handlers["cdb-wt:level-preview"](sender, 0.5);
  ok(p0.ok && p0.live === 0, "preview before the window is transparent restyles nothing");
  ok(json(dir).windowTransparencyLevel === undefined, "preview does not write");
  const s0 = await t.handlers["cdb-wt:level-set"](sender, 0.45);
  const j0 = json(dir);
  ok(s0.ok && j0.windowTransparencyLevel === 0.45, "set writes windowTransparencyLevel to the .json");
  ok(j0.windowTransparency === true && j0.theme === "mario", "set preserves the other keys: " + JSON.stringify(j0));
  const r1 = await read(t);
  ok(r1.level === 0.45 && r1.levelSource === "json" && r1.levelSetBy === "windowTransparencyLevel",
     "pref-read reflects the saved level and its source");

  // Validation: non-numbers refused, out-of-range numbers clamped to 0..0.9.
  for (const bad of ["0.5", NaN, Infinity, null, undefined, {}, true]) {
    const r = await t.handlers["cdb-wt:level-set"](sender, bad);
    ok(r.ok === false, "set refuses " + String(bad));
  }
  ok(json(dir).windowTransparencyLevel === 0.45, "a refused set leaves the file alone");
  const lo = await t.handlers["cdb-wt:level-set"](sender, -3);
  ok(lo.ok && lo.level === 0 && json(dir).windowTransparencyLevel === 0, "below 0 clamps to 0");
  const hi = await t.handlers["cdb-wt:level-set"](sender, 0.97);
  ok(hi.ok && hi.level === 0.9 && json(dir).windowTransparencyLevel === 0.9, "above 0.9 clamps to 0.9");
  const evil = { sender: { getURL: () => "https://evil.example", isDestroyed: () => false } };
  ok((await t.handlers["cdb-wt:level-set"](evil, 0.5)).ok === false, "set: foreign origin rejected");
  ok((await t.handlers["cdb-wt:level-preview"](evil, 0.5)).ok === false, "preview: foreign origin rejected");
  ok(t.handlers["cdb-wt:opacity-set"] === undefined && t.handlers["cdb-wt:opacity-preview"] === undefined,
     "the old opacity channels are gone");
  await t.handlers["cdb-wt:level-set"](sender, 0.2);

  // Live swap. Build the window transparent, style the main view, then move
  // the slider: every swap must insert the new alpha and remove the old key.
  const live = load(dir);
  live.sandbox.__cdbWinTransExtra();
  const mk = (url) => {
    const h = {}, sheets = new Map();
    let n = 0;
    const wc = { sheets, removed: [], on: (e, f) => { h[e] = f; }, once: (e, f) => { h[e] = f; },
      getURL: () => url, isDestroyed: () => false,
      insertCSS: (c) => { const k = "k" + (++n); sheets.set(k, c); return Promise.resolve(k); },
      removeInsertedCSS: (k) => { wc.removed.push(k); sheets.delete(k); return Promise.resolve(); },
      fire: (e) => h[e] && h[e]() };
    return wc;
  };
  const alphaOf = (css) => { const m = /\.dframe-root\{background-color:color-mix\(in srgb,var\(--cds-page-bg\) (\d+)%/.exec(css); return m ? Number(m[1]) / 100 : null; };
  const view = mk("https://claude.ai/new");
  live.events["web-contents-created"](null, view);
  view.fire("dom-ready");
  await new Promise((r) => setTimeout(r, 10));
  ok(view.sheets.size === 1 && alphaOf([...view.sheets.values()][0]) === 0.8, "dom-ready inserts alpha 0.8 for level 0.2");
  const first = [...view.sheets.keys()][0];

  const pv = await live.handlers["cdb-wt:level-preview"](sender, 0.6);
  ok(pv.ok && pv.live === 1, "preview restyles the one styled webContents: " + JSON.stringify(pv));
  ok(view.removed.includes(first), "the old stylesheet key is removed");
  ok(view.sheets.size === 1 && alphaOf([...view.sheets.values()][0]) === 0.4, "and level 0.6 renders alpha 0.4");
  ok(json(dir).windowTransparencyLevel === 0.2, "preview still does not write");

  // A burst of previews ends on the last value with exactly one sheet left.
  await Promise.all([0.7, 0.65, 0.55].map((l) => live.handlers["cdb-wt:level-preview"](sender, l)));
  ok(view.sheets.size === 1 && alphaOf([...view.sheets.values()][0]) === 0.45,
     "a burst of previews leaves one sheet with the last alpha");

  const st = await live.handlers["cdb-wt:level-set"](sender, 0.35);
  ok(st.ok && st.live === 1 && json(dir).windowTransparencyLevel === 0.35, "set persists and applies live");
  ok(view.sheets.size === 1 && alphaOf([...view.sheets.values()][0]) === 0.65, "the live sheet carries the saved alpha");
  await live.handlers["cdb-wt:level-preview"](sender, 0.9);
  ok(alphaOf([...view.sheets.values()][0]) === 0.1, "the top level 0.9 renders the minimum alpha 0.1");
  await live.handlers["cdb-wt:level-preview"](sender, 0);
  ok(alphaOf([...view.sheets.values()][0]) === 1, "level 0 renders a solid alpha 1");

  // A navigation is a new document: a fresh insert replaces the stored key, and
  // the next swap removes THAT key.
  view.fire("dom-ready");
  await new Promise((r) => setTimeout(r, 10));
  const navKey = [...view.sheets.keys()].pop();
  await live.handlers["cdb-wt:level-preview"](sender, 0.1);
  ok(view.removed[view.removed.length - 1] === navKey, "after a navigation the swap removes the new document's key");

  // Destroyed webContents are dropped, not restyled.
  view.isDestroyed = () => true;
  view.fire("destroyed");
  const pd = await live.handlers["cdb-wt:level-preview"](sender, 0.5);
  ok(pd.ok && pd.live === 0, "a destroyed webContents is no longer restyled");

  // Locks: a .jsonc windowTransparencyLevel and the env variable both refuse.
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), '{\n  // mine\n  "windowTransparencyLevel": 0.3\n}');
  const jl = load(dir);
  const rj = await read(jl);
  ok(rj.level === 0.3 && rj.levelSource === "jsonc-locked" && rj.levelLocked === true && rj.levelEnvForced === false,
     "pref-read reports the .jsonc lock: " + JSON.stringify(rj));
  const sj = await jl.handlers["cdb-wt:level-set"](sender, 0.7);
  ok(sj.ok === false && /windowTransparencyLevel is set in claude-desktop-extra\.jsonc/.test(sj.error),
     "jsonc-locked refuses set: " + sj.error);
  ok((await jl.handlers["cdb-wt:level-preview"](sender, 0.7)).ok === false, "jsonc-locked refuses preview");
  ok(json(dir).windowTransparencyLevel === 0.35, "a refused set leaves the .json alone");
  const el = load(dir, { CLAUDE_WINDOW_TRANSPARENCY_LEVEL: "0.65" });
  const re = await read(el);
  ok(re.level === 0.65 && re.levelSource === "env" && re.levelEnvForced === true &&
     re.levelSetBy === "CLAUDE_WINDOW_TRANSPARENCY_LEVEL", "env wins over .jsonc and is reported: " + JSON.stringify(re));
  const se = await el.handlers["cdb-wt:level-set"](sender, 0.7);
  ok(se.ok === false && /CLAUDE_WINDOW_TRANSPARENCY_LEVEL/.test(se.error), "env-forced refuses set: " + se.error);
  const junk = load(dir, { CLAUDE_WINDOW_TRANSPARENCY_LEVEL: "abc" });
  const rk = await read(junk);
  ok(rk.levelSource === "jsonc-locked" && rk.level === 0.3, "a non-numeric env value falls through to the files");
  const ce = await read(load(dir, { CLAUDE_WINDOW_TRANSPARENCY_LEVEL: "5" }));
  ok(ce.level === 0.9, "an env level above 0.9 clamps to 0.9");
  rmSync(dir, { recursive: true });
}

// --- the previous release's opacity key and env are still read, as 1 - x.
{
  const read = (t) => t.handlers["cdb-wt:pref-read"](sender);
  const jsonPath = (dir) => join(dir, "claude-desktop-extra.json");
  const json = (dir) => JSON.parse(readFileSync(jsonPath(dir), "utf8"));
  const dir = mkdtempSync(join(tmpdir(), "cdb-wt-"));

  // Legacy .json key: converted, unlocked, named.
  writeFileSync(jsonPath(dir), '{"windowTransparency": true, "windowOpacity": 0.55, "theme": "mario"}');
  let t = load(dir);
  let r = await read(t);
  ok(r.level === 0.45 && r.levelSource === "json" && r.levelSetBy === "windowOpacity" && r.levelLocked === false,
     "a legacy .json windowOpacity 0.55 reads as level 0.45: " + JSON.stringify(r));
  ok(Math.abs((1 - r.level) - 0.55) < 1e-9, "and keeps the same alpha");
  writeFileSync(jsonPath(dir), '{"windowOpacity": 0.02}');
  ok((await read(load(dir))).level === 0.9, "a legacy opacity below 0.1 still ends at the minimum alpha (level 0.9)");
  writeFileSync(jsonPath(dir), '{"windowOpacity": 3}');
  ok((await read(load(dir))).level === 0, "a legacy opacity above 1 ends solid (level 0)");

  // The new key wins over the legacy one in the same file.
  writeFileSync(jsonPath(dir), '{"windowOpacity": 0.55, "windowTransparencyLevel": 0.1}');
  r = await read(load(dir));
  ok(r.level === 0.1 && r.levelSetBy === "windowTransparencyLevel", "in one file the new key wins over windowOpacity");

  // Migration: a save writes the new key and drops windowOpacity, other keys kept.
  writeFileSync(jsonPath(dir), '{"windowTransparency": true, "windowOpacity": 0.55, "theme": "mario"}');
  t = load(dir);
  const s = await t.handlers["cdb-wt:level-set"](sender, 0.3);
  const j = json(dir);
  ok(s.ok && j.windowTransparencyLevel === 0.3 && !("windowOpacity" in j),
     "set writes windowTransparencyLevel and removes windowOpacity: " + JSON.stringify(j));
  ok(j.windowTransparency === true && j.theme === "mario", "the migration keeps the other keys");
  ok(!existsSync(jsonPath(dir) + ".cdb-tmp"), "no temp file is left behind");

  // A .json that cannot be parsed is not touched.
  writeFileSync(jsonPath(dir), '{"windowOpacity": 0.5,,, nope');
  const bad = await load(dir).handlers["cdb-wt:level-set"](sender, 0.3);
  ok(bad.ok === false && readFileSync(jsonPath(dir), "utf8") === '{"windowOpacity": 0.5,,, nope',
     "an unparseable .json is refused and left as it was");
  writeFileSync(jsonPath(dir), '{"windowTransparencyLevel": 0.3}');

  // Legacy .jsonc key: still locks, and the refusal names windowOpacity.
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), '{\n  // mine\n  "windowOpacity": 0.7\n}');
  t = load(dir);
  r = await read(t);
  ok(r.level === 0.3 && r.levelSource === "jsonc-locked" && r.levelLocked === true && r.levelSetBy === "windowOpacity",
     "a legacy .jsonc windowOpacity 0.7 locks at level 0.3 over the .json: " + JSON.stringify(r));
  const sj = await t.handlers["cdb-wt:level-set"](sender, 0.5);
  ok(sj.ok === false && /^windowOpacity is set in claude-desktop-extra\.jsonc/.test(sj.error),
     "the legacy .jsonc lock names windowOpacity: " + sj.error);
  ok(json(dir).windowTransparencyLevel === 0.3, "and leaves the .json alone");
  // ...but a new-key .jsonc wins over a legacy key in the same .jsonc.
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), '{"windowOpacity": 0.7, "windowTransparencyLevel": 0.15}');
  r = await read(load(dir));
  ok(r.level === 0.15 && r.levelSetBy === "windowTransparencyLevel", "the new key wins inside the .jsonc too");

  // Legacy env: above the files, below the new env.
  r = await read(load(dir, { CLAUDE_WINDOW_OPACITY: "0.35" }));
  ok(r.level === 0.65 && r.levelSource === "env" && r.levelEnvForced === true && r.levelSetBy === "CLAUDE_WINDOW_OPACITY",
     "CLAUDE_WINDOW_OPACITY 0.35 reads as level 0.65 over the files: " + JSON.stringify(r));
  const se = await load(dir, { CLAUDE_WINDOW_OPACITY: "0.35" }).handlers["cdb-wt:level-set"](sender, 0.5);
  ok(se.ok === false && /^CLAUDE_WINDOW_OPACITY is set/.test(se.error), "the legacy env refusal names it: " + se.error);
  r = await read(load(dir, { CLAUDE_WINDOW_OPACITY: "0.35", CLAUDE_WINDOW_TRANSPARENCY_LEVEL: "0.5" }));
  ok(r.level === 0.5 && r.levelSetBy === "CLAUDE_WINDOW_TRANSPARENCY_LEVEL", "the new env wins over the legacy env");
  r = await read(load(dir, { CLAUDE_WINDOW_OPACITY: "junk" }));
  ok(r.levelSource === "jsonc-locked", "a non-numeric legacy env falls through to the files");
  rmSync(dir, { recursive: true });
}
// --- pop-out windows: __cdbWinTransPopout (the options of upstream's window
// manager), the paint guards on the created window, and the see-through CSS
// of its about:blank document.
const OPAQUE = { width: 600, frame: false, titleBarStyle: "hidden", titleBarOverlay: { color: "#262624", height: 36 },
  transparent: false, webPreferences: { sandbox: true }, show: false };
const FRAMED = { width: 600, frame: true, transparent: false, webPreferences: { sandbox: true }, show: false };
// A webContents: several listeners per event, a main frame, insertCSS keys.
function mkWc(url, frameUrl = url, opener = null) {
  const h = {}, sheets = new Map();
  let n = 0, cur = url;
  const wc = { sheets, removed: [], inserted: 0, destroyed: false, opener, count: (e) => (h[e] || []).length,
    on: (e, f) => { (h[e] ||= []).push(f); }, once: (e, f) => { (h[e] ||= []).push(f); },
    getURL: () => cur, isDestroyed: () => wc.destroyed, navigate: (u) => { cur = u; },
    mainFrame: { url: frameUrl, parent: null },
    insertCSS: (c) => { wc.inserted++; const k = "k" + (++n); sheets.set(k, c); return Promise.resolve(k); },
    removeInsertedCSS: (k) => { wc.removed.push(k); sheets.delete(k); return Promise.resolve(); },
    fire: (e, ...a) => { for (const f of h[e] || []) f(...a); } };
  return wc;
}
const vw = (wc, children = []) => ({ webContents: wc, children });
// A BrowserWindow that records what reaches the real setters.
function mkWin(wc, contentView) {
  const w = { painted: [], overlays: [], webContents: wc, contentView, isDestroyed: () => false, setSize() {},
    setBackgroundColor(c) { w.painted.push(c); }, setTitleBarOverlay(o) { w.overlays.push(o); } };
  return w;
}
// A transparent main window whose contentView holds `view` (a claude.ai page).
function popRig(json = '{"windowTransparency": true}', env = {}, native = false, viewUrl = "https://claude.ai/new") {
  const dir = mkdtempSync(join(tmpdir(), "cdb-wt-"));
  writeFileSync(join(dir, "claude-desktop-extra.json"), json);
  const t = load(dir, env, native);
  t.sandbox.__cdbWinTransExtra();
  const shell = mkWc("file:///x/renderer/main_window/index.html");
  const view = mkWc(viewUrl);
  const main = mkWin(shell, vw(null, [vw(view)]));
  t.events["browser-window-created"](null, main);
  t.windows.push(main);
  for (const wc of [shell, view]) t.events["web-contents-created"](null, wc);
  return { t, dir, shell, view, main, P: t.sandbox.__cdbWinTransPopout };
}
// What Electron does with the handler's answer: build the window, emit
// did-create-window on the opener, then the child's about:blank dom-ready.
function openPopout(r, opener, name, opts) {
  const child = mkWc("about:blank", "about:blank", { url: opener.mainFrame.url, parent: null });
  r.t.events["web-contents-created"](null, child);
  const win = mkWin(child, vw(child));
  r.t.windows.push(win);
  opener.fire("did-create-window", win, { frameName: name, url: "about:blank", options: opts });
  child.fire("dom-ready");
  return { child, win };
}
{
  // Switch off: identity, nothing wrapped, no CSS.
  const off = popRig("{}");
  ok(off.t.sandbox.__cdbWinTransActive() === false, "pop-outs, switch off: the main window is not transparent");
  ok(off.P(off.view, "w1", OPAQUE) === OPAQUE, "switch off: the pop-out options come back by identity");
  ok(off.P(off.view, "w2", FRAMED) === FRAMED, "switch off: framed options too");
  const o1 = openPopout(off, off.view, "w1", OPAQUE);
  o1.win.setBackgroundColor("#262624");
  await tick();
  ok(o1.win.painted.length === 1 && o1.win.overlays.length === 0, "switch off: the pop-out window is not wrapped");
  ok(o1.child.inserted === 0, "switch off: the pop-out document gets no CSS");
  rmSync(off.dir, { recursive: true });

  // Native titlebar skipped the main window: pop-outs stay opaque too.
  const nat = popRig('{"windowTransparency": true}', {}, true);
  ok(nat.t.sandbox.__cdbWinTransActive() === false, "native titlebar: the main window is not transparent");
  ok(nat.P(nat.view, "w1", OPAQUE) === OPAQUE, "native titlebar: pop-out options by identity");
  ok(nat.P(nat.view, "w2", FRAMED) === FRAMED, "native titlebar: os-frame pop-out options by identity");
  rmSync(nat.dir, { recursive: true });
  const envOff = popRig('{"windowTransparency": true}', { CLAUDE_WINDOW_TRANSPARENCY: "0" });
  ok(envOff.P(envOff.view, "w1", OPAQUE) === OPAQUE, "CLAUDE_WINDOW_TRANSPARENCY=0: pop-out options by identity");
  rmSync(envOff.dir, { recursive: true });
}
{
  const r = popRig();
  const before = JSON.stringify(OPAQUE);
  const x = r.P(r.view, "w1", OPAQUE);
  ok(x !== OPAQUE && x.transparent === true && x.backgroundColor === "#00000000",
     "switch on: a pop-out of the main view gets transparent + #00000000");
  ok(JSON.stringify(OPAQUE) === before, "the input options are not mutated");
  ok(x.width === 600 && x.titleBarStyle === "hidden" && x.show === false && x.webPreferences === OPAQUE.webPreferences,
     "every other key is kept");
  const fr = r.P(r.view, "w2", FRAMED);
  ok(fr !== FRAMED && fr.transparent === true && fr.backgroundColor === "#00000000" && fr.frame === true,
     "an os-frame pop-out (frame:true, no titleBarStyle) is made transparent too");

  // Untouched: wrong opener, wrong origin, file:, bad or throwing input.
  const other = mkWc("https://claude.ai/code");
  r.t.windows.push(mkWin(other, vw(other)));
  ok(r.P(other, "w3", OPAQUE) === OPAQUE, "an opener in another window: identity");
  ok(r.P(mkWc("https://claude.ai/new"), "w3", OPAQUE) === OPAQUE, "an opener in no window: identity");
  ok(r.P(r.shell, "w3", OPAQUE) === OPAQUE, "the main window's own shell page (file:): identity");
  r.view.mainFrame.url = "https://evil.example/";
  ok(r.P(r.view, "w3", OPAQUE) === OPAQUE, "the main view's main frame on a foreign origin: identity");
  r.view.mainFrame.url = "file:///x/renderer/main_window/index.html";
  ok(r.P(r.view, "w3", OPAQUE) === OPAQUE, "the main view's main frame on file:: identity");
  r.view.mainFrame.url = "https://claude.ai/new";
  ok(r.P(r.view, "", OPAQUE) === OPAQUE && r.P(r.view, undefined, OPAQUE) === OPAQUE, "no window id: identity");
  ok(r.P(null, "w3", OPAQUE) === OPAQUE && r.P(undefined, "w3", OPAQUE) === OPAQUE, "no opener: identity");
  ok(r.P(r.view, "w3", null) === null && r.P(r.view, "w3", undefined) === undefined, "no options: returned as they came");
  const shown = { show: true, frame: false };
  ok(r.P(r.view, "w3", shown) === shown, "options without the manager's show:false: identity");
  const boom = { isDestroyed() { throw new Error("boom"); } };
  ok(r.P(boom, "w3", OPAQUE) === OPAQUE, "a throwing opener: identity");
  const trap = { show: false, get frame() { throw new Error("boom"); } };
  ok(r.P(r.view, "w3", trap) === trap, "options that throw while copied: identity");
  r.view.destroyed = true;
  ok(r.P(r.view, "w3", OPAQUE) === OPAQUE, "a destroyed opener: identity");
  r.view.destroyed = false;
  rmSync(r.dir, { recursive: true });
}
{
  // Paint guards and CSS on the created window.
  const r = popRig();
  const opts = r.P(r.view, "w1", OPAQUE);
  const { child, win } = openPopout(r, r.view, "w1", opts);
  await tick();
  win.setBackgroundColor("#262624");
  ok(win.painted.length === 0, "the transparent pop-out's setBackgroundColor is a no-op");
  ok(win.overlays.length === 1 && win.overlays[0].color === "#00000000", "its overlay was reset to #00000000 at creation");
  win.setTitleBarOverlay({ color: "#262624", symbolColor: "#fff", height: 36 });
  ok(win.overlays[1].color === "#00000000" && win.overlays[1].symbolColor === "#fff", "an upstream overlay push ends at #00000000");
  // The theme engine wraps setTitleBarOverlay later, on top (__cdb_paintOverlay).
  const inner = win.setTitleBarOverlay;
  win.setTitleBarOverlay = function (o) { const t = { ...o, color: "#ff0000", symbolColor: "#00ff00" }; return inner.call(win, t); };
  win.setTitleBarOverlay({ color: "#262624", height: 36 });
  ok(win.overlays[2].color === "#00000000" && win.overlays[2].symbolColor === "#00ff00",
     "with a theme wrapper stacked on top the overlay still ends at #00000000");
  ok(child.inserted === 1 && /data-cds=Dialog/.test([...child.sheets.values()][0]),
     "the pop-out's about:blank document gets the see-through CSS once");
  child.fire("dom-ready");
  await tick();
  ok(child.inserted === 2, "a new about:blank document of the pop-out is styled afresh");

  // The slider re-styles the pop-out together with the main view.
  r.view.fire("dom-ready");
  await tick();
  const sender = { sender: { getURL: () => "https://claude.ai/x", isDestroyed: () => false } };
  const pv = await r.t.handlers["cdb-wt:level-preview"](sender, 0.6);
  const alphaOf = (css) => { const m = /\.dframe-root\{background-color:color-mix\(in srgb,var\(--cds-page-bg\) (\d+)%/.exec(css); return m ? Number(m[1]) / 100 : null; };
  ok(pv.ok && pv.live === 2, "a slider preview re-styles the main view and the pop-out: " + JSON.stringify(pv));
  ok(alphaOf([...child.sheets.values()].pop()) === 0.4, "the pop-out carries the new alpha");

  // The pop-out navigates to another site: never styled again, dropped from the live set.
  child.navigate("https://example.com/");
  const n0 = child.inserted;
  await r.t.handlers["cdb-wt:level-preview"](sender, 0.3);
  ok(child.inserted === n0, "a pop-out that left about:blank is not re-styled by the slider");
  child.fire("dom-ready");
  await tick();
  const pv2 = await r.t.handlers["cdb-wt:level-preview"](sender, 0.5);
  ok(child.inserted === n0 && pv2.live === 1, "nor at its next dom-ready; only the main view stays live");

  // A destroyed pop-out leaves the live set.
  const p2 = openPopout(r, r.view, "w2", r.P(r.view, "w2", FRAMED));
  await tick();
  ok(p2.child.inserted === 1, "a framed pop-out's document is styled too");
  p2.child.destroyed = true;
  p2.child.fire("destroyed");
  const pv3 = await r.t.handlers["cdb-wt:level-preview"](sender, 0.4);
  ok(pv3.live === 1, "a destroyed pop-out is no longer re-styled");

  // Windows we did not mark: no guards, no CSS.
  const u = openPopout(r, r.view, "w-unmarked", OPAQUE);
  await tick();
  u.win.setBackgroundColor("#262624");
  ok(u.win.painted.length === 1 && u.child.inserted === 0, "an about:blank window we did not mark: no guards, no CSS");
  const other = mkWc("https://claude.ai/code");
  r.t.events["web-contents-created"](null, other);
  r.P(r.view, "w3", OPAQUE);
  const x = openPopout(r, other, "w3", opts);
  await tick();
  ok(x.child.inserted === 0 && x.win.overlays.length === 0, "a window another opener created under a marked name: untouched");
  // Marked, but the created window is not what we asked for (not transparent,
  // or its opener frame is not a main frame on an app origin).
  r.P(r.view, "w4", OPAQUE);
  const y = openPopout(r, r.view, "w4", OPAQUE);
  await tick();
  ok(y.child.inserted === 0 && y.win.overlays.length === 0, "a created window without transparent:true: untouched");
  const o5 = r.P(r.view, "w5", OPAQUE);
  const c5 = mkWc("about:blank", "about:blank", { url: "https://claude.ai/new", parent: {} });
  r.t.events["web-contents-created"](null, c5);
  const w5 = mkWin(c5, vw(c5));
  r.view.fire("did-create-window", w5, { frameName: "w5", url: "about:blank", options: o5 });
  c5.fire("dom-ready");
  await tick();
  ok(c5.inserted === 0 && w5.overlays.length === 0, "a window opened by a subframe: untouched");
  rmSync(r.dir, { recursive: true });
}
{
  // The CSS keeps one alpha layer in a pop-out (its React tree is rooted at
  // .dframe-root like the main window's), and an iframe never shows the
  // desktop through.
  const r = popRig();
  r.view.fire("dom-ready");
  await tick();
  const css = [...r.view.sheets.values()][0] || "";
  ok(/html iframe:not\(\[class\*=bg-\]\),html webview:not\(\[class\*=bg-\]\)\{background-color:var\(--cds-surface-1,Canvas\)!important\}/.test(css),
     "the CSS gives iframes and webviews without a bg-* utility an opaque backing");
  ok(/html \.dframe-root \.cds-pane-ground\{background:transparent!important\}/.test(css), "the CSS clears the docked .cds-pane-ground inside the frame");
  ok(/html \.dframe-root \.rounded-composer\.bg-surface-1:not\(#_\)\{background-color:var\(--cds-surface-1\)!important\}/.test(css), "the CSS keeps notice cards in the composer stack solid");
  ok(/html \.dframe-root \.bg-surface-1:is\(\.shadow-panel-md,\.shadow-panel-lg,\.shadow-popover\):not\(#_\)\{background-color:var\(--cds-surface-1\)!important\}/.test(css) &&
     !/shadow-panel-sm/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")), "the CSS makes elevated cards solid again, and shadow-panel-sm is not one of them");
  ok(/\[data-cds-part=toolbar-ground\],html \.dframe-root \[data-cds=Page\] \[data-cds-part=page-header-ground\]\{--_toolbar-ground-fill:80%!important;background-color:color-mix\(in srgb,var\(--cds-page-bg\) 80%,transparent\)!important\}/.test(css),
     "the header grounds take the page colour at the window alpha (80% at level 0.2)");
  ok(!/data-popout-ground/.test(css), "the CSS has no pop-out-only layer rule (pop-outs are rooted at .dframe-root)");
  ok(/html \.dframe-root \.tiles-shell:not\(\.is-moving\)\{--tile-shell-ground:transparent!important;background:transparent!important\}/.test(css),
     "the CSS clears the Code view's .tiles-shell inside the frame, scoped to tiles that are not moving");
  ok(!/\.tiles-shell\{--tile-shell-ground:transparent/.test(css), "no unscoped .tiles-shell clear is left (a moving tile is not cleared)");
  ok(/html \.dframe-root \.tiles-shell\.is-moving\{background-color:color-mix\(in srgb,var\(--cds-page-bg\) \d+%,transparent\)!important\}/.test(css),
     "a moving tile takes the page colour at the window alpha");
  rmSync(r.dir, { recursive: true });
}

// --- __cdbWinTransPopoutFramed: pop-outs get the window manager's frame exactly
// when the main window is transparent. Upstream evaluates its features object
// (which fix_native_frame reaches this through) on every call, possibly before
// the main window is built, so the answer asked first must be the decision
// the window's options hook later follows.
{
  const cases = [
    ["switch off", "{}", {}, false, false],
    ["on", '{"windowTransparency": true}', {}, false, true],
    ["native titlebar", '{"windowTransparency": true}', {}, true, false],
    ["env 0 over the switch", '{"windowTransparency": true}', { CLAUDE_WINDOW_TRANSPARENCY: "0" }, false, false],
    ["env 1", "{}", { CLAUDE_WINDOW_TRANSPARENCY: "1" }, false, true],
  ];
  for (const [label, json, env, native, want] of cases) {
    for (const first of ["framed", "options"]) {
      const dir = mkdtempSync(join(tmpdir(), "cdb-wt-"));
      writeFileSync(join(dir, "claude-desktop-extra.json"), json);
      const t = load(dir, env, native);
      const F = t.sandbox.__cdbWinTransPopoutFramed;
      ok(typeof F === "function", label + ": the reader is defined");
      let before, opts;
      if (first === "framed") { before = F(); opts = t.sandbox.__cdbWinTransExtra(); }
      else { opts = t.sandbox.__cdbWinTransExtra(); before = F(); }
      const built = opts.transparent === true;
      ok(before === want && built === want && F() === want && t.sandbox.__cdbWinTransActive() === want,
         label + " (asked " + first + " first): framed=" + before + ", built transparent=" + built + ", framed after=" + F() + " - one decision");
      // The window was constructed from that decision: the hook marks the main window.
      if (want) {
        const shell = { isDestroyed: () => false, webContents: { getURL: () => "file:///x/renderer/main_window/index.html" }, contentView: { children: [] }, setBackgroundColor() {}, setSize() {} };
        t.events["browser-window-created"](null, shell);
        shell.setBackgroundColor("#262624");
      }
      rmSync(dir, { recursive: true });
    }
  }
  // A throwing native-titlebar reader must not split the two answers.
  const dir = mkdtempSync(join(tmpdir(), "cdb-wt-"));
  writeFileSync(join(dir, "claude-desktop-extra.json"), '{"windowTransparency": true}');
  const t = load(dir, {}, false);
  t.sandbox.__cdbNativeTb = () => { throw new Error("boom"); };
  const fr = t.sandbox.__cdbWinTransPopoutFramed();
  ok(fr === (t.sandbox.__cdbWinTransExtra().transparent === true) && fr === t.sandbox.__cdbWinTransPopoutFramed(),
     "a failing native-titlebar reader (read as not native): the framed answer and the window are one decision");
  rmSync(dir, { recursive: true });
}

// --- review round: refusal reason, first overlay push of a pop-out, expiry of
// pending opens, a pop-out that leaves our pages, and a navigated main view.
{
  // The refusal for a main window that is not transparent says so, once (kills
  // a removed `active !== true` check: the text would name another reason).
  for (const [label, json, native] of [["switch off", "{}", false], ["native titlebar", '{"windowTransparency": true}', true]]) {
    const r = popRig(json, {}, native);
    const lines = [];
    r.t.sandbox.__cdbDiag = (l) => lines.push(l);
    r.P(r.view, "a1", OPAQUE); r.P(r.view, "a2", OPAQUE);
    const told = lines.filter((l) => /pop-outs stay opaque: the main window is not transparent$/.test(l));
    ok(told.length === 1 && !lines.some((l) => /left opaque/.test(l)), label + ": the pop-out refusal names the main window, once (" + lines.length + " lines)");
    rmSync(r.dir, { recursive: true });
  }
}
{
  // The first overlay push of a pop-out comes from its own options; the main
  // window keeps its fixed push.
  const r = popRig();
  ok(r.main.overlays.length === 1 && J(r.main.overlays[0]) === J({ color: "#00000000", symbolColor: "#fff", height: 36 }),
     "the main window's first overlay push is unchanged: " + J(r.main.overlays[0]));
  const OWN = { ...OPAQUE, titleBarOverlay: { color: "#262624", symbolColor: "#abcdef", height: 44 } };
  const a = openPopout(r, r.view, "o1", r.P(r.view, "o1", OWN));
  ok(a.win.overlays.length === 1 && J(a.win.overlays[0]) === J({ color: "#00000000", symbolColor: "#abcdef", height: 44 }),
     "a pop-out's first overlay push keeps its own symbolColor and height, only the colour is forced: " + J(a.win.overlays[0]));
  ok(OWN.titleBarOverlay.color === "#262624", "and the options object is not mutated");
  const b = openPopout(r, r.view, "o2", r.P(r.view, "o2", FRAMED));
  ok(b.win.overlays.length === 0, "an OS-framed pop-out (no titleBarOverlay) gets no initial overlay push");
  b.win.setTitleBarOverlay({ color: "#262624" });
  ok(b.win.overlays.length === 1 && b.win.overlays[0].color === "#00000000", "but its later overlay pushes are still forced clear");
  rmSync(r.dir, { recursive: true });
}
{
  // A pending open that never produces a window.
  const r = popRig();
  const timers = [];
  r.t.sandbox.setTimeout = (f, ms) => { const tm = { f, ms, unrefd: false, cleared: false, unref() { tm.unrefd = true; return tm; } }; timers.push(tm); return tm; };
  r.t.sandbox.clearTimeout = (tm) => { tm.cleared = true; };
  const o = r.P(r.view, "e1", OPAQUE);
  const tm = timers.find((x) => x.ms === 10000);
  ok(!!tm && tm.unrefd, "a pending open expires after 10 s on an unref'd timer");
  tm.f();
  const e = openPopout(r, r.view, "e1", o);
  await tick();
  ok(e.child.inserted === 0 && e.win.overlays.length === 0, "an expired pending entry never marks a window");
  // Taken in time: the timer is cleared.
  const o2 = r.P(r.view, "e2", OPAQUE);
  const tm2 = timers.filter((x) => x.ms === 10000).pop();
  const e2 = openPopout(r, r.view, "e2", o2);
  await tick();
  ok(tm2.cleared && e2.child.inserted === 1, "a window created in time marks it and clears the timer");
  // The opener is destroyed first.
  const o3 = r.P(r.view, "e3", OPAQUE);
  const tm3 = timers.filter((x) => x.ms === 10000).pop();
  r.view.destroyed = true;
  r.view.fire("destroyed");
  r.view.destroyed = false;
  const e3 = openPopout(r, r.view, "e3", o3);
  await tick();
  ok(tm3.cleared && e3.child.inserted === 0 && e3.win.overlays.length === 0,
     "pending entries of a destroyed opener are dropped (timer cleared, nothing marked)");
  rmSync(r.dir, { recursive: true });
}
{
  // A pop-out that navigates to another site is handed back to upstream's painting, opaque.
  const sender = { sender: { getURL: () => "https://claude.ai/x", isDestroyed: () => false } };
  const r = popRig();
  r.view.fire("dom-ready");
  const { child, win } = openPopout(r, r.view, "n1", r.P(r.view, "n1", OPAQUE));
  await tick();
  ok(child.inserted === 1 && win.painted.length === 0, "before the navigation: styled, background guarded");
  const lines = [];
  r.t.sandbox.__cdbDiag = (l) => lines.push(l);
  child.navigate("https://example.com/page?x=1");
  child.fire("dom-ready");
  await tick();
  ok(win.painted.length === 1 && win.painted[0] === "#151515", "a pop-out that left about:blank is painted opaque (" + J(win.painted) + ")");
  ok(lines.filter((l) => /pop-out left the app/.test(l)).length === 1 && !lines.some((l) => /x=1/.test(l)), "with one log line, without the query");
  win.setBackgroundColor("#262624");
  ok(win.painted.length === 2 && win.painted[1] === "#262624", "its setBackgroundColor reaches the real window again");
  win.setTitleBarOverlay({ color: "#262624", height: 44 });
  ok(win.overlays[win.overlays.length - 1].color === "#262624", "and so does its overlay colour");
  const n0 = child.inserted, painted = win.painted.length;
  const pv = await r.t.handlers["cdb-wt:level-preview"](sender, 0.6);
  child.navigate("about:blank");
  child.fire("dom-ready");
  await tick();
  ok(child.inserted === n0 && win.painted.length === painted && pv.live === 1,
     "later slider changes and an about:blank document do not touch it again");
  // Another page of the app is still ours.
  const r2 = popRig();
  const q = openPopout(r2, r2.view, "n2", r2.P(r2.view, "n2", OPAQUE));
  await tick();
  q.child.navigate("https://claude.ai/chat/2");
  q.child.fire("dom-ready");
  await tick();
  ok(q.win.painted.length === 1 && q.win.painted[0] === "#151515" && q.child.inserted === 1,
     "a pop-out that navigates to an app page is not styled either, so it is painted opaque too");
  rmSync(r.dir, { recursive: true });
  rmSync(r2.dir, { recursive: true });
}
{
  // An about:blank document of a window we did not mark is not tracked at all
  // (kills a removed popouts.has in the dom-ready branch).
  const r = popRig();
  const u = openPopout(r, r.view, "unmarked", OPAQUE);
  await tick();
  ok(u.child.count("destroyed") === 0 && u.child.inserted === 0, "an unmarked about:blank document is neither styled nor tracked");
  // Navigating away drops the entry (kills a removed styled.delete): the page
  // comes back without a dom-ready, a slider move must not insert into it.
  const sender = { sender: { getURL: () => "https://claude.ai/x", isDestroyed: () => false } };
  r.view.fire("dom-ready");
  await tick();
  const n0 = r.view.inserted;
  r.view.navigate("https://evil.example/");
  r.view.fire("dom-ready");
  await tick();
  r.view.navigate("https://claude.ai/new");
  await r.t.handlers["cdb-wt:level-preview"](sender, 0.6);
  ok(r.view.inserted === n0 && r.view.removed.length === 0, "a main view that navigated away is dropped from the live set");
  rmSync(r.dir, { recursive: true });
}

// --- sub-patch C on a fixture shaped like upstream's window manager.
{
  const BIN = join(ROOT, "patches", "community", "add_feature_window_transparency");
  if (!existsSync(BIN)) {
    try { execFileSync("make", ["-C", join(ROOT, "patches"), "community/add_feature_window_transparency"], { stdio: "ignore" }); } catch {}
  }
  if (!existsSync(BIN)) {
    console.log("  skip patches/community/add_feature_window_transparency is not compiled: the fixture checks");
  } else {
    // 6.28899.2: the call-site literal closes with the backgroundColor/opacity
    // pair and is handed to the options builder, which spreads it first.
    const MAIN = "function kOr(e,t){return{...e,title:_yr(),titleBarStyle:\"hidden\",icon:z,webPreferences:{preload:P(\".vite/build/mainWindow.js\"),...t&&{additionalArguments:t}}}}" +
      "function mk(){return(e=>BEe(new u.BrowserWindow(e)))(kOr({...rSe(e),titleBarOverlay:!0,backgroundColor:fQn({signedIn:c}),opacity:+!c},d?void 0:l))}\n";
    const MGR = "/*FX-BEGIN*/class M{constructor(){this.pendingWindows=new Map;this.config={devWarnings:!1}}" +
      "getDefaultWindowOptions(){return{width:800,webPreferences:{sandbox:!0}}}" +
      "buildConstructorOptions(e,n){return{transparent:e.transparent??!1,frame:e.frame??!0,titleBarStyle:e.titleBarStyle}}" +
      "attach(e,n){e.setWindowOpenHandler((t=>{let{frameName:r,url:i}=t,a=this.pendingWindows.get(r);if(i===\"about:blank\"&&a){" +
      "if(a.ownerWebContentsId!==e.id)return this.config.devWarnings&&p(`window.open for \"${r}\" denied \\u2014 registration owned by a different WebContents.`),{action:\"deny\"};" +
      "let t=this.buildConstructorOptions(a.props,e),n=this.getDefaultWindowOptions();" +
      "return{action:\"allow\",overrideBrowserWindowOptions:{...n,...t,webPreferences:{...n.webPreferences,nodeIntegration:!1,contextIsolation:!0,sandbox:n.webPreferences?.sandbox??!0},show:!1}}}" +
      "return n?.fallbackWindowOpenHandler?n.fallbackWindowOpenHandler(t):{action:\"deny\"}}))}}/*FX-END*/\n";
    const d = mkdtempSync(join(tmpdir(), "cdb-wt-fx-"));
    const run = (src) => {
      const f = join(d, "index.js");
      writeFileSync(f, src);
      let code = 0, out = "";
      try { out = execFileSync(BIN, [f], { encoding: "utf8" }); } catch (e) { code = e.status; out = String(e.stdout || ""); }
      return { code, out, text: readFileSync(f, "utf8") };
    };
    const good = run('"use strict";' + MAIN + MGR);
    ok(good.code === 0 && /\[OK\] pop-out window options: wrapped/.test(good.out), "fixture: the pop-out sub-patch applies");
    const wraps = good.text.split("overrideBrowserWindowOptions:(globalThis.__cdbWinTransPopout||function(w,f,o){return o})(e,r,{...n,...t,").length - 1;
    ok(wraps === 1, "fixture: the literal is wrapped exactly once, with the opener and the frame name");
    const again = run(good.text);
    ok(again.code === 0 && again.text === good.text && /already present \(idempotent\)/.test(again.out),
       "fixture: a second run is idempotent and says so");

    // Run the patched handler: only the about:blank allow branch reaches the hook.
    const fx = good.text.slice(good.text.indexOf("/*FX-BEGIN*/"), good.text.indexOf("/*FX-END*/"));
    const calls = [];
    const ctx = vm.createContext({ globalThis: null });
    ctx.globalThis = ctx;
    ctx.__cdbWinTransPopout = (w, f, o) => { calls.push([w, f, o]); return { ...o, transparent: true }; };
    vm.runInContext(fx + ";globalThis.M=M;", ctx);
    const mgr = new ctx.M();
    let handler = null;
    const owner = { id: 7, setWindowOpenHandler: (h) => { handler = h; } };
    const createWin = { action: "allow", createWindow: () => null, overrideBrowserWindowOptions: {} };
    mgr.attach(owner, { fallbackWindowOpenHandler: () => createWin });
    mgr.pendingWindows.set("pop1", { ownerWebContentsId: 7, props: { titleBarStyle: "hidden" } });
    mgr.pendingWindows.set("theirs", { ownerWebContentsId: 8, props: {} });
    const res = handler({ frameName: "pop1", url: "about:blank" });
    ok(calls.length === 1 && calls[0][0] === owner && calls[0][1] === "pop1" && calls[0][2].show === false &&
       calls[0][2].transparent === false, "patched handler: the hook gets (opener, frame name, upstream's options)");
    ok(res.action === "allow" && res.overrideBrowserWindowOptions.transparent === true, "patched handler: the hook's answer is used");
    ok(handler({ frameName: "pop1", url: "https://x.example/" }) === createWin && calls.length === 1,
       "patched handler: a non-about:blank open (fallback with createWindow) never reaches the hook");
    ok(handler({ frameName: "theirs", url: "about:blank" }).action === "deny" && calls.length === 1,
       "patched handler: a registration owned by another webContents is denied without the hook");
    ok(handler({ frameName: "nobody", url: "about:blank" }) === createWin && calls.length === 1,
       "patched handler: an unregistered id never reaches the hook");
    delete ctx.__cdbWinTransPopout;
    const plain = handler({ frameName: "pop1", url: "about:blank" });
    ok(plain.overrideBrowserWindowOptions.transparent === false && plain.overrideBrowserWindowOptions.show === false,
       "patched handler: without the module the options are upstream's");

    // Shapes the sub-patch must refuse loudly instead of passing silently.
    const absent = run('"use strict";' + MAIN + "class M{}\n");
    ok(absent.code !== 0 && /matched 0\/1/.test(absent.out), "fixture without the window manager: the patch fails");
    const twice = run('"use strict";' + MAIN + MGR + MGR);
    ok(twice.code !== 0 && /matched 2\/1/.test(twice.out), "fixture with two matching handlers: the patch fails");
    const skew = run('"use strict";' + MAIN + MGR.replace("buildConstructorOptions(a.props,e)", "buildConstructorOptions(a.props,x)"));
    ok(skew.code !== 0 && /do not line up/.test(skew.out), "fixture whose opener does not line up: the patch fails");
    const withProps = run('"use strict";' + MAIN + MGR.replace("this.getDefaultWindowOptions()", "this.getDefaultWindowOptions(a.props)"));
    ok(withProps.code === 0 && /1\/1|applied/.test(withProps.out), "fixture with getDefaultWindowOptions(a.props) (v19.9903.0 shape): the patch succeeds");
    const skewProps = run('"use strict";' + MAIN + MGR.replace("this.getDefaultWindowOptions()", "this.getDefaultWindowOptions(x.props)"));
    ok(skewProps.code !== 0 && /do not line up/.test(skewProps.out), "fixture whose getDefaultWindowOptions arg does not line up: the patch fails");
    const shadowDefaults = run('"use strict";' + MAIN + MGR.replace("n=this.getDefaultWindowOptions()", "r=this.getDefaultWindowOptions()").replace("{...n,...t,", "{...r,...t,"));
    ok(shadowDefaults.code !== 0 && /shadows the frame name or the opener/.test(shadowDefaults.out),
       "fixture whose defaults variable shadows the frame name: the patch fails");
    const shadowCtor = run('"use strict";' + MAIN + MGR.replace("let t=this.buildConstructorOptions", "let r=this.buildConstructorOptions").replace("...n,...t,", "...n,...r,"));
    ok(shadowCtor.code !== 0 && /shadows the frame name or the opener/.test(shadowCtor.out),
       "fixture whose constructor-options variable shadows the frame name: the patch fails");
    const shadowOpener = run('"use strict";' + MAIN + MGR.replace("let t=this.buildConstructorOptions", "let e=this.buildConstructorOptions").replace("...n,...t,", "...n,...e,"));
    ok(shadowOpener.code !== 0 && /shadows the frame name or the opener/.test(shadowOpener.out),
       "fixture whose constructor-options variable shadows the opener: the patch fails");
    const shadowDefOpener = run('"use strict";' + MAIN + MGR.replace("n=this.getDefaultWindowOptions()", "e=this.getDefaultWindowOptions()").replace("{...n,...t,", "{...e,...t,"));
    ok(shadowDefOpener.code !== 0 && /shadows the frame name or the opener/.test(shadowDefOpener.out),
       "fixture whose defaults variable shadows the opener: the patch fails");
    const spread = good.text.split("opacity:+!c,...globalThis.__cdbWinTransExtra()},d?void 0:l)").length - 1;
    ok(spread === 1, "fixture: the spread closes the main-window literal handed to the options builder");
    const half = run(good.text.replace(",...globalThis.__cdbWinTransExtra()}", "}"));
    ok(half.code !== 0 && /half-patched/.test(half.out), "a half-patched bundle fails instead of passing");
    const ownKey = run('"use strict";' + MAIN.replace("icon:z,", "icon:z,transparent:!1,") + MGR);
    ok(ownKey.code !== 0 && /sets transparent\/backgroundColor itself/.test(ownKey.out),
       "fixture whose options builder sets transparent itself: the patch fails");
    const noBuilder = run('"use strict";' + MAIN.replace("mainWindow.js", "quickWindow.js") + MGR);
    ok(noBuilder.code !== 0 && /options builder matched 0\/1/.test(noBuilder.out),
       "fixture without the main-window options builder: the patch fails");
    const oldShape = run('"use strict";' + "function mk(){return{backgroundColor:fQn({signedIn:c}),opacity:1,icon:z}}\n" + MGR);
    ok(oldShape.code !== 0, "the pre-v6 single-literal shape fails loud (re-audit)");
    rmSync(d, { recursive: true });
  }
}
// --- the settings file keeps its mode and stays a symlink (lib/settings-writer.mjs)
await checkSettingsWriter({ label: "settings file", ok, fresh: () => {
  const dir = mkdtempSync(join(tmpdir(), "cdb-wt-sw-"));
  return { dir, write: () => load(dir).handlers["cdb-wt:pref-set"](sender, true) };
} });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
