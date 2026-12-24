/*
 * quick_write_settings_icon_main.js - main-process half of the rainbow "Extra"
 * mark and panel in upstream's Settings > Desktop app > Quick write section,
 * injected by patches/linux/fix_quick_write_settings_icon.nim.
 *
 * Runs js/quick_write_settings_icon_page.js (embedded below) in every claude.ai
 * / claude.com page on dom-ready, after inserting its stylesheet (insertCSS is
 * not subject to the page's CSP and is scoped to the live document, so it is
 * re-inserted per document with the previous key dropped). The page script
 * installs only in the main view (the one with the cdbExtra bridge).
 * app://localhost (3P) is skipped: Quick write is not offered there. An X11
 * session gets nothing at all: no stylesheet, no page script, no status call.
 *
 * The page talks to main only through the cdb-quick-write:* channels and
 * cdb-app:relaunch (js/extra_settings_main.js, origin-checked).
 */
;/*__CDB_QUICK_WRITE_ICON__*/(function () {
  "use strict";
  if (typeof process === "undefined" || process.platform !== "linux") return;
  if (globalThis.__cdbQuickWriteIconMain) return;
  globalThis.__cdbQuickWriteIconMain = true;

  var _electron = require("electron");
  var _URL = require("url").URL;
  var PAGE_SRC = "__CDB_QUICK_WRITE_ICON_PAGE_SRC__";
  // The ramp of the "Extra" nav heading (.cdbx-navgroup), each stop pulled
  // towards the theme's text colour so it stays readable on light and dark.
  // Everything else is claude.ai's --cds-* tokens with neutral fallbacks.
  var INK = "var(--cds-text-primary,CanvasText)";
  var RAMP = "linear-gradient(90deg," + ["#f2707a", "#f0a463", "#e8d765", "#62c987", "#63a9ee", "#a982e6", "#f2707a"].map(function (c) {
    return "color-mix(in srgb," + c + " 78%," + INK + ")";
  }).join(",") + ")";
  // --cds-border is 4% on dark: too faint for a button edge.
  var EDGE = "1px solid color-mix(in srgb," + INK + " 16%,transparent)";
  var FOCUS = "outline:none;box-shadow:var(--cds-focus-shadow,0 0 0 2px Highlight)";
  var PAGE_CSS = [
    ".cdb-qw-mark{display:inline-flex;align-items:center;gap:.25rem;flex:none;box-sizing:border-box;margin:0;border:0;background:transparent;",
    "font:inherit;line-height:1;cursor:pointer;border-radius:var(--cds-radius--sm,.375rem)}",
    ".cdb-qw-mark:hover{background:var(--cds-fill-ghost-hover,rgba(127,127,127,.14))}",
    ".cdb-qw-mark:focus-visible,.cdb-qw-btn:focus-visible,.cdb-qw-switch:focus-visible{" + FOCUS + "}",
    ".cdb-qw-head{position:relative;height:1.25rem;padding:0 .375rem;font-size:.75rem}",
    ".cdb-qw-dot{display:none;position:absolute;top:0;inset-inline-end:0;width:.375rem;height:.375rem;border-radius:999px;background:var(--cds-fill-warning,#c98a14)}",
    ".cdb-qw-attn .cdb-qw-dot{display:block}",
    ".cdb-qw-key{justify-content:center;width:1.25rem;height:1.25rem;padding:0;margin-inline-end:.25rem}",
    ".cdb-qw-star{width:.75rem;height:.75rem;background:" + RAMP + ";",
    "clip-path:polygon(50% 0,63% 37%,100% 50%,63% 63%,50% 100%,37% 63%,0 50%,37% 37%)}",
    ".cdb-qw-rainbow{font-weight:700;color:" + INK + "}",
    "@supports ((-webkit-background-clip:text) or (background-clip:text)){.cdb-qw-rainbow{background:" + RAMP + ";",
    "-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent}}",
    ".cdb-qw-panel{box-sizing:border-box;margin:.5rem 0;padding:.75rem;outline:none;",
    "border:" + EDGE + ";border-radius:var(--cds-radius--md,.5rem);",
    "color:" + INK + ";font-size:var(--cds-font-size-footnote,.8125rem);line-height:1.45;overflow-wrap:anywhere;user-select:text}",
    ".cdb-qw-title{display:flex;gap:.375rem;font-weight:600}",
    ".cdb-qw-step-h{margin-top:.5rem;font-weight:600}",
    ".cdb-qw-line{margin-top:.375rem}",
    ".cdb-qw-problem{padding-inline-start:.5rem;border-inline-start:2px solid var(--cds-fill-warning,#c98a14)}",
    ".cdb-qw-cmd{display:flex;align-items:flex-start;gap:.5rem;margin-top:.375rem}",
    ".cdb-qw-keys{flex-wrap:wrap}",
    ".cdb-qw-cmd>code{flex:1 1 auto;min-width:0;padding:.375rem .5rem;border-radius:var(--cds-radius--sm,.375rem);",
    "background:color-mix(in srgb," + INK + " 7%,transparent);font:.75rem/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre-wrap}",
    ".cdb-qw-btn{flex:none;padding:.25rem .625rem;border:" + EDGE + ";border-radius:var(--cds-radius--sm,.375rem);",
    "background:transparent;color:inherit;font:inherit;cursor:pointer}",
    ".cdb-qw-btn:hover{background:var(--cds-fill-ghost-hover,rgba(127,127,127,.14))}",
    ".cdb-qw-btn[aria-disabled=\"true\"]{opacity:.55;cursor:default}",
    ".cdb-qw-bar{display:flex;align-items:center;gap:.5rem;margin-top:.5rem}",
    ".cdb-qw-list{margin:.5rem 0 0;padding-inline-start:1.125rem;list-style:disc;color:var(--cds-text-secondary,inherit)}",
    ".cdb-qw-more{margin-top:.375rem}",
    ".cdb-qw-own{margin:1.5rem 0;color:" + INK + "}",
    ".cdb-qw-own-h{display:flex;align-items:center;gap:.375rem;font-size:var(--cds-font-size-body,.875rem);font-weight:600}",
    ".cdb-qw-own-t{margin-top:.25rem;font-size:var(--cds-font-size-footnote,.8125rem);color:var(--cds-text-secondary,inherit)}",
    ".cdb-qw-route{margin-top:.5rem}",
    ".cdb-qw-route-h{font-weight:600}",
    ".cdb-qw-choice{display:flex;align-items:flex-start;gap:.5rem;margin-top:.375rem;cursor:pointer}",
    ".cdb-qw-choice>input{flex:none;width:1rem;height:1rem;margin:.0625rem 0 0;accent-color:var(--cds-fill-accent,#2c84db);cursor:inherit}",
    ".cdb-qw-choice>input:focus-visible{" + FOCUS + ";border-radius:999px}",
    ".cdb-qw-choice:has(>input:disabled){cursor:default}",
    ".cdb-qw-choice-b{min-width:0}",
    ".cdb-qw-choice-n{display:block;font-weight:600}",
    ".cdb-qw-choice-t{display:block;color:var(--cds-text-secondary,inherit)}",
    ".cdb-qw-opt{display:flex;align-items:center;justify-content:space-between;gap:.75rem;margin-top:.5rem;font-weight:600}",
    ".cdb-qw-switch{position:relative;flex:none;box-sizing:border-box;width:2.25rem;height:1.25rem;padding:0;border:" + EDGE + ";border-radius:999px;",
    "background:color-mix(in srgb," + INK + " 18%,transparent);cursor:pointer}",
    ".cdb-qw-switch::after{content:\"\";position:absolute;top:50%;inset-inline-start:.125rem;width:.875rem;height:.875rem;border-radius:999px;",
    "background:" + INK + ";transform:translateY(-50%)}",
    ".cdb-qw-switch[aria-checked=\"true\"]{background:var(--cds-fill-accent,#2c84db)}",
    ".cdb-qw-switch[aria-checked=\"true\"]::after{inset-inline-start:auto;inset-inline-end:.125rem;background:#fff}",
    ".cdb-qw-switch[aria-disabled=\"true\"]{opacity:.55;cursor:default}",
    ".cdb-qw-list>li{margin-top:.125rem}",
    ".cdb-qw-tip{position:fixed;z-index:2147483000;box-sizing:border-box;width:max-content;max-width:min(20rem,calc(100vw - 16px));padding:.375rem .625rem;",
    "pointer-events:none;border:" + EDGE + ";border-radius:var(--cds-radius--sm,.375rem);",
    "background:var(--cds-surface-popover,var(--cds-page-bg,Canvas));color:" + INK + ";box-shadow:var(--cds-shadow-popover,0 4px 16px rgba(0,0,0,.18));",
    "font-size:.75rem;line-height:1.4}"
  ].join("");

  // Only decides where to run the page script; the IPC handlers re-check the
  // sender's exact origin. 1P hosts only (no app://localhost).
  function injectHost(rawUrl) {
    var u;
    try { u = new _URL(String(rawUrl)); } catch (e) { return false; }
    if (u.protocol !== "https:") return false;
    var host = u.hostname;
    return host === "claude.ai" || host.endsWith(".claude.ai") ||
      host === "claude.com" || host.endsWith(".claude.com");
  }

  var cssKeys = new WeakMap(); // webContents -> the insertCSS key of the live document
  function inject(wc) {
    try {
      // On X11 Quick write is Anthropic's own: nothing of ours in the page.
      var q = globalThis.__cdbQuickWrite;
      if (!q || !q.isWayland()) return;
      if (!wc || wc.isDestroyed() || !injectHost(wc.getURL() || "")) return;
      var old = cssKeys.get(wc);
      cssKeys.delete(wc);
      if (old) { var r = wc.removeInsertedCSS(old); if (r && r.catch) r.catch(function () {}); }
      var css = wc.insertCSS(PAGE_CSS);
      if (css && css.then) css.then(function (k) { if (!wc.isDestroyed()) cssKeys.set(wc, k); }, function () {});
      var p = wc.executeJavaScript(PAGE_SRC);
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }

  _electron.app.on("web-contents-created", function (_ev, wc) {
    wc.on("dom-ready", function () { inject(wc); });
  });
})();
