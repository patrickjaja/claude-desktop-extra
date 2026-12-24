#!/usr/bin/env node
// Stand-in for the app's binary as js/quick_write_wayland.js starts it on GNOME:
// the real js/quick_write_hud_host.js (QW_HOST_JS, or a patched launcher.js) over
// the real socket on fd 3, with a fake `electron` that only takes notes. Every
// window call goes to the harness over a unix socket (QW_HOST_SOCK), one JSON array
// per line; the harness sends back a line of JavaScript to run here.
// QW_HOST (JSON): {width, exit, mute, nofocus, v8 (another version of its format)}.
// Like Chromium it writes its profile directory once more at its very end.
const net = require("net"), Module = require("module"), EventEmitter = require("events");
const B = { width: 1600, ...JSON.parse(process.env.QW_HOST || "{}") };
const log = net.connect(process.env.QW_HOST_SOCK);
const fs = require("fs"), path = require("path");
process.on("exit", () => { const d = path.join(arg("user-data-dir"), "Session Storage"); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, "LOG"), "x"); });
const tell = (...a) => log.write(JSON.stringify(a) + "\n");
log.on("error", () => process.exit(9));
log.on("close", () => process.exit(0)); // the harness is gone
const arg = (k) => (process.argv.find((a) => a.startsWith("--" + k + "=")) || "").split("=")[1];
const F = Number(arg("force-device-scale-factor")) || 1;
tell("start", { pid: process.pid, argv: process.argv.slice(2), env: { host: process.env.CDB_QW_HUD_HOST, wayland: process.env.WAYLAND_DISPLAY, display: process.env.DISPLAY, gdk: process.env.GDK_BACKEND } });
if (B.exit !== undefined) { log.end(() => process.exit(B.exit)); return; }
const T = { wins: [], view: null, tell, screen: Object.assign(new EventEmitter(), {
  getAllDisplays: () => [{ bounds: { x: 0, y: 0, width: Math.round(B.width / F), height: 1000 } }],
  getPrimaryDisplay: () => ({ scaleFactor: F, workArea: { x: 0, y: 30, width: Math.round(B.width / F), height: 970 } }),
}) };
class BaseWindow extends EventEmitter {
  constructor(o) { super(); this.o = o; this.kind = o.focusable ? "typing" : "passive"; this.v = false; this.b = { x: 0, y: 0, width: o.width, height: o.height }; T.wins.push(this); T[this.kind] = this; tell("new", this.kind);
    this.contentView = { addChildView: () => tell(this.kind, "page"), removeChildView() {} }; }
  isVisible() { return this.v; } getBounds() { return { ...this.b }; }
  showInactive() { this.v = true; tell(this.kind, "showInactive"); }
  show() { this.v = true; tell(this.kind, "show"); }
  hide() { this.v = false; tell(this.kind, "hide"); if (this.f) { this.f = false; this.emit("blur"); } }
  focus() { tell(this.kind, "focus"); if (!B.nofocus) { this.f = true; this.emit("focus"); } }
  setBounds(b) { this.b = b; tell(this.kind, "bounds", b.x, b.y, b.width, b.height); }
  setShape(r) { tell(this.kind, "shape", r.length); } setIgnoreMouseEvents(v) { tell(this.kind, "ignore", v); } setAlwaysOnTop() {}
}
class WebContentsView {
  constructor(o) {
    T.view = this; T.handlers = new Map(); tell("view", { preload: o.webPreferences.preload, sandbox: o.webPreferences.sandbox });
    this.webContents = Object.assign(new EventEmitter(), {
      setWindowOpenHandler() {}, focus: () => tell("page", "focus"), setBackgroundThrottling: (v) => tell("page", "throttle", v),
      send: (...a) => tell("page", "send", ...a), insertCSS: async (c) => { tell("page", "css", c); },
      executeJavaScriptInIsolatedWorld: async (w, s) => { const m = /^cdbDeaf\((\w+)\)$/.exec(s[0].code), k = /'data-cdb-keys',(\w+)\)$/.exec(s[0].code); tell("page", ...(m ? ["deaf", m[1] === "true"] : k ? ["names", k[1] === "true"] : ["world", w])); },
      loadURL: async (url) => { const r = await T.pages({ url }); tell("page", "loaded", r.status, await r.text()); },
      ipc: { handle: (c, f) => T.handlers.set(c, f), removeHandler: (c) => T.handlers.delete(c) },
    });
  }
  setBounds() {} setBackgroundColor() {}
}
// A key press as Chromium reports it: type keyDown | keyUp.
T.key = (key, type, more = {}) => { let kept = false; T.view.webContents.emit("before-input-event", { preventDefault() { kept = true; } }, { key, type, control: false, isAutoRepeat: false, ...more }); tell("key", key, type, kept); };
// A call of the page; `bad` breaks one thing about who sends it.
T.call = async (ch, args, bad = {}) => {
  const f = { url: "claude-ui-generated://page/so-hud/x", origin: "claude-ui-generated://page", parent: null, processId: 5, routingId: 6, frameTreeNodeId: 7, ...bad };
  try { tell("answer", ch, await T.handlers.get(ch)({ processId: 5, frameId: 6, senderFrame: f }, ...args)); } catch (e) { tell("refused", ch, e.message); }
};
const electron = {
  app: Object.assign(new EventEmitter(), { exit: (c) => { log.end(() => process.exit(c)); }, whenReady: () => (B.mute ? new Promise(() => {}) : Promise.resolve()), getPath: () => arg("user-data-dir") }),
  BaseWindow, WebContentsView, screen: T.screen, Menu: { setApplicationMenu: (m) => tell("menu", m) },
  nativeTheme: { set themeSource(v) { tell("theme", v); } },
  protocol: { registerSchemesAsPrivileged: (s) => tell("scheme", s[0].scheme) },
  session: { fromPartition: (p) => ({ setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, protocol: { handle: (s, f) => { T.pages = f; } }, p }) },
};
const real = Module._load;
const v8 = require("v8"), later = { ...v8, serialize: (x) => { const b = v8.serialize(x); b[1] = B.v8; return b; } };
Module._load = function (name, ...a) { return name === "electron" ? electron : name === "v8" && B.v8 ? later : real.call(this, name, ...a); };
let buf = "";
log.setEncoding("utf8");
log.on("data", (d) => { buf += d; for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) new Function("T", "B", "process", buf.slice(0, i))(T, B, process); });
require(process.env.QW_HOST_JS);
