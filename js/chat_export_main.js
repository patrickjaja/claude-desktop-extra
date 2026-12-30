/*
 * chat_export_main.js - main-process half of "Export chat" (switch chatExport,
 * off by default), injected by patches/community/add_feature_chat_export.nim.
 *
 * It only hands the page script (js/chat_export_format.js and
 * js/chat_export_page.js in one closure) and its stylesheet to the chat page kit
 * (js/chat_page_kit_main.js), which owns the switch, the host filter and the
 * injection. No IPC, no config write, no file access: the page saves through a
 * download, and the app shows its own "Save as" dialog for it.
 *
 * claude.ai pages only: in 3P mode (app://localhost) there is no chat to fetch.
 */
;/*__CDB_CHAT_EXPORT__*/(function () {
  "use strict";
  if (typeof process === "undefined" || process.platform !== "linux") return;

  // claude.ai's --cds-* tokens follow its light, dark and custom themes; the
  // fallbacks are system colours, which follow the page's color-scheme.
  var INK = "var(--cds-text-primary,CanvasText)";
  var SOFT = "var(--cds-text-secondary,CanvasText)";
  var GROUND = "var(--cds-surface-popover,Canvas)";
  var EDGE = "1px solid color-mix(in srgb," + INK + " 16%,transparent)";
  var HOVER = "var(--cds-fill-ghost-hover,rgba(127,127,127,.14))";
  var FOCUS = "outline:2px solid var(--cds-fill-accent,Highlight);outline-offset:2px";
  var CSS = [
    // The menu entry. While it has the focus, the item upstream still counts as
    // highlighted must not look so: only one row is lit. The same after the pointer has
    // left ours, as long as the menu itself has the focus: no item is current then.
    "[data-cdb-chat-export][data-highlighted]{background-color:" + HOVER + "}",
    ":is([role=menu]:has([data-cdb-chat-export]:focus),[role=menu]:focus:has([data-cdb-chat-export-left])) [role=menuitem][data-highlighted]:not([data-cdb-chat-export]){background-color:transparent!important}",
    // The dialog. It has no padding or border of its own: a press on the element
    // itself is a press on the backdrop.
    ".cdb-cx{position:fixed;inset:0;box-sizing:border-box;width:min(26rem,calc(100vw - 32px));height:fit-content;max-width:none;",
    "max-height:calc(100vh - 32px);margin:auto;padding:0;border:0;background:transparent;overflow:visible;outline:none;-webkit-app-region:no-drag}",
    ".cdb-cx::backdrop{background:rgba(0,0,0,.45)}",
    ".cdb-cx-panel{box-sizing:border-box;max-height:calc(100vh - 32px);padding:1.25rem;overflow:auto;border:" + EDGE + ";border-radius:.75rem;",
    "background:" + GROUND + ";color:" + INK + ";box-shadow:0 12px 40px rgba(0,0,0,.28);font-size:.875rem;line-height:1.45;overflow-wrap:anywhere}",
    ".cdb-cx-title{display:flex;align-items:center;gap:.5rem;margin:0;font-size:1rem;font-weight:600}",
    ".cdb-cx-help{margin:.25rem 0 0;font-size:.8125rem;color:" + SOFT + "}",
    ".cdb-cx-set{min-width:0;margin:1rem 0 0;padding:0;border:0}",
    ".cdb-cx-set>legend{padding:0;font-weight:600}",
    ".cdb-cx-row{display:flex;flex-wrap:wrap;gap:.25rem 1.25rem}",
    ".cdb-cx-choice{display:flex;align-items:flex-start;gap:.5rem;margin-top:.5rem;cursor:pointer}",
    ".cdb-cx-choice>input{flex:none;width:1rem;height:1rem;margin:.125rem 0 0;accent-color:var(--cds-fill-accent,auto);cursor:inherit}",
    ".cdb-cx-choice:has(>input:disabled){cursor:default;opacity:.55}",
    ".cdb-cx-say{margin:.75rem 0 0}",
    // Empty, they take no room but stay known to a screen reader, which then reads what comes in.
    ".cdb-cx-say:empty{margin:0}",
    ".cdb-cx [hidden]{display:none}",
    ".cdb-cx-error:not(:empty){padding-inline-start:.625rem;border-inline-start:3px solid var(--cds-fill-danger,#e5484d)}",
    ".cdb-cx-notes{margin:.5rem 0 0;padding-inline-start:1.25rem;max-height:40vh;overflow:auto;list-style:disc;font-size:.8125rem;color:" + SOFT + "}",
    ".cdb-cx-bar{display:flex;justify-content:flex-end;gap:.5rem;margin-top:1.25rem}",
    ".cdb-cx-btn{padding:.375rem .875rem;border:" + EDGE + ";border-radius:.5rem;background:transparent;color:inherit;font:inherit;cursor:pointer}",
    ".cdb-cx-btn:hover{background:" + HOVER + "}",
    ".cdb-cx-main,.cdb-cx-main:hover{background:" + INK + ";color:" + GROUND + "}",
    ".cdb-cx-btn[aria-disabled=true]{opacity:.55;cursor:default}",
    ".cdb-cx-btn:focus-visible,.cdb-cx-choice>input:focus-visible,.cdb-cx summary:focus-visible{" + FOCUS + "}"
  ].join("");

  (globalThis.__cdbPageFeatureQ = globalThis.__cdbPageFeatureQ || []).push({
    id: "chat-export",
    key: "chatExport",
    hosts: "1p",
    css: CSS,
    // Replaced by the patch with the page source as an escaped string.
    src: "__CDB_CHAT_EXPORT_PAGE_SRC__",
    isOn: function (value) { return value === true; },
    opts: function () { return {}; }
  });

  // __cdbDiag is defined inside upstream's "ready" handler, after this line has run.
  var told = false;
  function tell() {
    if (told || typeof globalThis.__cdbDiag !== "function") return;
    told = true;
    try { globalThis.__cdbDiag("[chat-export] handed to the chat page kit"); } catch (e) {}
  }
  tell();
  if (told) return;
  try {
    require("electron").app.whenReady().then(function () {
      setTimeout(tell, 0);
      setTimeout(tell, 3000);
    }, function () {});
  } catch (e) {}
})();
