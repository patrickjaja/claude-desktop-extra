(function __cdbQwHudHost() {
  "use strict";
  // ── The Quick write bar's own process on GNOME Wayland (issue #394) ────────
  // GNOME gives every new Wayland window the keyboard, also one that asks not to
  // have it, and lets no window place itself. An X11 window (through XWayland)
  // may do both. So on GNOME the app starts its own binary a second time, on X11,
  // with CDB_QW_HUD_HOST=1, and that process shows nothing but the bar.
  //
  // patches/linux/fix_quick_write_hud_host.nim puts this file at the head of
  // launcher.js, behind that variable and before anything of upstream's: no
  // userData of the app, no single-instance lock, no sign-in, no main window.
  // The other half is hudWindow() in js/quick_write_wayland.js.
  //
  // The page is upstream's own, unchanged. It is loaded, asked and answered by the
  // app over an inherited socket (fd 3). The first thing sent is one line of JSON
  // from here, `ready`, which any version of the app can read: after an update the
  // app that still runs is older than this process, and so is its v8 format. From
  // then on both sides send frames of a 32-bit length and a v8.serialize()d object.
  // Messages to here:
  //   theme {dark}   create {options}   load {id,url}   send {ch,a}   handle {ch}   unhandle {ch}
  //   state {visible,typing,card,keys,focus}   bounds {width,height}   ignore {v}
  //   shape {rects}   throttle {v}   reply {rid,v|err}   ping
  // and from here:
  //   ready {proto,v8,pid,width,factor}   screen {width,factor}   loaded {id,err}
  //   focused {v}   page {rid,url,initiatorOrigin}   ipc {rid,ch,a,ev}
  //   key {vk,down}   crashed {reason}   log {m}   pong
  //
  // Two windows take turns in showing the page: one that can never have the
  // keyboard (the bar and the cards; "override redirect", so not in the overview
  // or Alt-Tab either) and one that can (the box for a typed request, and a card that
  // waits for Enter: its keys are not for the page, they are reported). The end of
  // the socket is the end of the app: then this process ends too. Its profile
  // directory is removed from outside, by hostDir() of the app: Chromium still writes
  // into it while this process ends.
  var PROTO = 1;
  var SCHEME = "claude-ui-generated";
  var MAX_FRAME = 64 * 1024 * 1024;
  // The key names on a card, hidden while it does not have the keyboard: GNOME lets no
  // program take Enter, Tab or Escape away from the app under it, so they would name
  // keys that act in that app. names() switches it.
  var CSS = ":root:not([data-cdb-keys]) :is(.foot>.cap,.taps){display:none!important}";

  var electron = require("electron"), v8 = require("v8");
  var app = electron.app, env = process.env;
  delete env.CDB_QW_HUD_HOST;
  var sock;
  try { sock = new (require("net").Socket)({ fd: 3, readable: true, writable: true }); }
  catch (e) { app.exit(3); return; }

  function bye() { app.exit(0); }
  // Electron would show an error dialog for it.
  process.on("uncaughtException", bye);
  ["end", "close", "error"].forEach(function (e) { sock.on(e, bye); });
  function send(m) {
    var b = v8.serialize(m), h = Buffer.alloc(4);
    h.writeUInt32LE(b.length);
    try { sock.write(Buffer.concat([h, b])); } catch (e) {}
  }

  var parts = [], size = 0, queue = [], started = false;
  sock.on("data", function (d) {
    parts.push(d); size += d.length;
    while (size >= 4) {
      if (parts[0].length < 4) parts = [Buffer.concat(parts)];
      var n = parts[0].readUInt32LE(0);
      if (n > MAX_FRAME) return bye();
      if (size < 4 + n) return;
      var all = parts.length > 1 ? Buffer.concat(parts) : parts[0];
      parts = [all.subarray(4 + n)]; size = parts[0].length;
      var m = null;
      try { m = v8.deserialize(all.subarray(4, 4 + n)); } catch (e) {}
      if (!m || typeof m !== "object") return bye();
      if (started) on(m); else queue.push(m);
    }
  });

  electron.protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true } }]);
  app.on("window-all-closed", function () {});

  var rid = 0, asked = new Map(), view = null, passive = null, typing = null, cur = null;
  var ignore = true, shape = null, box = { width: 1, height: 1 };
  var taken = null, named = false;
  function names(show) { if (show !== named) { named = show; inPage("document.documentElement.toggleAttribute('data-cdb-keys'," + show + ")"); } }
  // While a card has the keyboard no key is for the page: its own handlers would act
  // on them too, and at the press already. A script world of ours, before the page's.
  var WORLD = 1394, EARS = "(function(){var off=false;globalThis.cdbDeaf=function(v){off=v};['keydown','keypress','keyup'].forEach(function(t){" +
    "addEventListener(t,function(e){if(off){e.preventDefault();e.stopImmediatePropagation()}},true)})})()";
  function inPage(code) {
    return view.webContents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: code }]).catch(function (e) { send({ t: "log", m: "keys of a card: " + e.message }); });
  }
  var isDeaf = false;
  function deaf(v) { if (v !== isDeaf) { isDeaf = v; inPage("cdbDeaf(" + v + ")"); } }
  // -> the name upstream has for the key, if it wants that one.
  function vkOf(i) {
    var vk = { Enter: i.control ? "ctrl-return" : "return", Escape: "escape", Tab: "tab", PageUp: "pageup", PageDown: "pagedown" }[i.key];
    return vk && (taken.indexOf(vk) >= 0 || (/^page/.test(vk) && taken.indexOf("page") >= 0)) ? vk : "";
  }
  function ask(m) {
    return new Promise(function (ok, no) { m.rid = ++rid; asked.set(rid, { ok: ok, no: no }); send(m); });
  }
  function screenNow() {
    var d = electron.screen.getAllDisplays();
    return { width: Math.max.apply(null, d.map(function (x) { return x.bounds.x + x.bounds.width; })), factor: electron.screen.getPrimaryDisplay().scaleFactor };
  }
  function make(focusable) {
    var w = new electron.BaseWindow({
      width: box.width, height: box.height, show: false, frame: false, transparent: true, hasShadow: false,
      resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
      alwaysOnTop: true, backgroundColor: "#00000000", title: "Claude Quick write", focusable: focusable,
    });
    w.setAlwaysOnTop(true, "pop-up-menu");
    if (focusable) {
      w.on("focus", function () { names(true); send({ t: "focused", v: true }); });
      w.on("blur", function () { names(false); send({ t: "focused", v: false }); });
    }
    // Closed by the user (Alt+F4) or by the desktop: the app sees its window gone.
    w.on("closed", bye);
    return w;
  }
  // The page moves as it is, with what was typed into it.
  function into(w) {
    if (cur === w) return;
    if (cur) cur.contentView.removeChildView(view);
    w.contentView.addChildView(view);
    view.setBounds({ x: 0, y: 0, width: box.width, height: box.height });
    cur = w;
    if (shape) w.setShape(shape);
  }
  // Bottom centre of the main screen, by this process' own (X11) coordinates: the
  // app's are another desktop's, and it does not know where the pointer is.
  function place() {
    var a = electron.screen.getPrimaryDisplay().workArea;
    var r = { x: Math.round(a.x + a.width / 2 - box.width / 2), y: Math.round(a.y + a.height - box.height), width: box.width, height: box.height };
    [passive, typing].forEach(function (w) { if (w) w.setBounds(r); });
    if (view) view.setBounds({ x: 0, y: 0, width: box.width, height: box.height });
  }
  function clicks(w) { w.setIgnoreMouseEvents(w === typing ? false : ignore); }
  // The key that is down on a card, and the repeats since (see before-input-event).
  var pressed = "", echo = 0;
  function state(m) {
    taken = m.visible && m.card ? m.keys : null;
    // A card that ends under a pressed key: the next one starts afresh.
    if (!taken) { pressed = ""; echo = 0; }
    deaf(!!taken);
    if (!m.visible) {
      [typing, passive].forEach(function (w) { if (w && w.isVisible()) w.hide(); });
      return;
    }
    if (m.typing || m.card) {
      if (!typing) { typing = make(true); place(); }
      into(typing); clicks(typing);
      if (!typing.isVisible()) { typing.show(); if (passive.isVisible()) passive.hide(); }
      if (m.focus) { typing.focus(); view.webContents.focus(); }
      return;
    }
    into(passive); clicks(passive);
    if (!passive.isVisible()) passive.showInactive();
    if (typing && typing.isVisible()) typing.hide(); // GNOME gives the keyboard back
  }

  function create(o) {
    box = { width: o.width, height: o.height };
    var ses = electron.session.fromPartition("cdb-qw-hud"); // in memory
    ses.setPermissionRequestHandler(function (w, p, cb) { cb(false); });
    ses.setPermissionCheckHandler(function () { return false; });
    ses.protocol.handle(SCHEME, function (r) {
      return ask({ t: "page", url: r.url, initiatorOrigin: r.initiatorOrigin }).then(function (a) {
        return new Response(a.body, { status: a.status, headers: a.headers });
      });
    });
    view = new electron.WebContentsView({ webPreferences: { preload: o.preload, session: ses, sandbox: true, nodeIntegration: false, contextIsolation: true, backgroundThrottling: false } });
    view.setBackgroundColor("#00000000");
    passive = make(false);
    into(passive); place();
    var wc = view.webContents;
    wc.setWindowOpenHandler(function () { return { action: "deny" }; });
    wc.on("will-navigate", function (e) { e.preventDefault(); });
    // Not prevented here: Chromium then never tells of the release, which is what
    // upstream acts on. The page is kept out of it by deaf().
    // The box is closed by Enter at the press, so its release went to the app, and
    // Chromium takes the next press here for a repeat. One such press and its release
    // is a real one; more of them are a key that is held since before the card.
    wc.on("before-input-event", function (e, i) {
      var vk = taken ? vkOf(i) : "", down = i.type === "keyDown";
      if (!vk || !(down || i.type === "keyUp")) return;
      if (down && i.isAutoRepeat) { echo++; return; }
      if (down || pressed !== vk && echo === 1) send({ t: "key", vk: vk, down: true });
      if (!down && (pressed === vk || echo === 1)) send({ t: "key", vk: vk, down: false });
      pressed = down ? vk : ""; echo = 0;
    });
    wc.on("render-process-gone", function (e, d) { send({ t: "crashed", reason: String(d && d.reason) }); });
  }
  function load(m) {
    view.webContents.loadURL(m.url).then(function () {
      isDeaf = named = false;
      return view.webContents.insertCSS(CSS).catch(function (e) { send({ t: "log", m: "key names on cards not hidden: " + e.message }); }).then(function () { return inPage(EARS); });
    }).then(function () { send({ t: "loaded", id: m.id }); }, function (e) { send({ t: "loaded", id: m.id, err: String(e && e.message || e) }); });
  }
  // Only the page's own top frame may call; the app checks the address again.
  function handle(ch) {
    view.webContents.ipc.handle(ch, function (e) {
      var f = e.senderFrame, a = Array.prototype.slice.call(arguments, 1);
      if (!f || f.parent !== null || f.processId !== e.processId || f.routingId !== e.frameId) throw new Error("not the Quick write page");
      return ask({ t: "ipc", ch: ch, a: a, ev: { processId: e.processId, frameId: e.frameId, url: f.url, origin: f.origin, frameTreeNodeId: f.frameTreeNodeId } });
    });
  }
  function on(m) {
    try {
      switch (m.t) {
        case "theme": electron.nativeTheme.themeSource = m.dark ? "dark" : "light"; break; // the app's setting
        case "create": create(m.options); break;
        case "load": load(m); break;
        case "send": view.webContents.send.apply(view.webContents, [m.ch].concat(m.a)); break;
        case "handle": handle(m.ch); break;
        case "unhandle": view.webContents.ipc.removeHandler(m.ch); break;
        case "throttle": view.webContents.setBackgroundThrottling(m.v); break;
        case "bounds": box = { width: m.width, height: m.height }; place(); break;
        case "shape": shape = m.rects; cur.setShape(shape); break;
        case "ignore":
          var changed = ignore !== m.v;
          ignore = m.v; clicks(cur);
          // GNOME remembers what is under a resting pointer until a window moves:
          // without this a click on a card still goes to the app below it.
          if (changed && cur.isVisible()) { var b = cur.getBounds(); cur.setBounds({ x: b.x + 1, y: b.y, width: b.width, height: b.height }); cur.setBounds(b); }
          break;
        case "state": state(m); break;
        case "ping": send({ t: "pong" }); break;
        case "reply":
          var p = asked.get(m.rid); asked.delete(m.rid);
          if (p) { if (m.err !== undefined) p.no(new Error(m.err)); else p.ok(m.v); }
          break;
      }
    } catch (e) { send({ t: "log", m: m.t + " failed: " + (e && e.message) }); }
  }

  app.whenReady().then(function () {
    // No menu: its shortcuts (reload, developer tools, quit) would work in the box.
    electron.Menu.setApplicationMenu(null);
    started = true;
    // `v8`: the version of its format, the second byte of all it writes.
    sock.write(JSON.stringify(Object.assign({ t: "ready", proto: PROTO, v8: v8.serialize(0)[1], pid: process.pid }, screenNow())) + "\n");
    ["display-metrics-changed", "display-added", "display-removed"].forEach(function (e) {
      electron.screen.on(e, function () { place(); send(Object.assign({ t: "screen" }, screenNow())); });
    });
    queue.splice(0).forEach(on);
  });
})();
