// __CDB_QUICK_WRITE_WAYLAND__
// Quick Write ("Dictate anywhere", internally sableOtter) on KDE Plasma 6
// Wayland (#394). Embedded by patches/linux/fix_quick_write_wayland.nim.
//
// Upstream does not start Quick Write on Wayland. Measured on KWin 6.8.4, its
// native module still does the hard parts there, through XWayland: it reports
// the hold key (KWin forwards modifier keys to X11 clients, System Settings >
// Legacy X11 App Support) and its Ctrl+V reaches Wayland windows (KWin asks
// once whether Claude may control input). This module wraps the native module
// and replaces only what does not work:
//   - the target window: X11 has no active window while a Wayland window has
//     the focus. A small KWin script reports each activation over D-Bus.
//   - the HUD: Wayland has no "show without focus", so the bar would take the
//     focus from the text field. The same script hands the focus back at once
//     and places the bar.
//   - the clipboard: a Wayland client without the focus cannot set it (Electron
//     reports success, nothing changes). wl-copy / wl-paste can.
//   - the masking key: upstream taps an unused key when a hold is confirmed and
//     ignores its own XTEST event. KWin sends that key back as a real one, which
//     upstream takes for another key pressed and cancels the dictation.
//   - Escape during the hold: that echo uses up upstream's one report per hold,
//     so the bundled x11-bridge watches for Escape while the key is down.
// Only dictation runs here. "Write for me" needs its card to take the focus and
// the selected text, neither of which is available, so its keys stay off.
//
// X11 sessions and other desktops: supported() is false, native() returns its
// argument, and the clipboard helpers call Electron as upstream does.
// CDB_QUICK_WRITE_WAYLAND=0 restores upstream's refusal. Diagnostics:
// "[quick-write]" lines in claude-patches.log, never any text, title or app.
(function () {
  "use strict";
  if (globalThis.__cdbQuickWrite) return;
  var fs = require("fs");
  var os = require("os");
  var path = require("path");
  var cp = require("child_process");

  var HUD_TITLE = "Claude Quick Write";
  var OBJ_PATH = "/cdb/QuickWrite";
  var IFACE = "org.cdb.QuickWrite";
  var ECHO_MS = 150;              // the masking key comes back 1-9 ms after the hold
  var RESTORE_AFTER_PASTE_MS = 1000;
  var RESTORE_UNPASTED_MS = 5000;
  var MAX_SNAPSHOT = 32 * 1024 * 1024;

  function log(m) {
    try { (globalThis.__cdbDiag || console.log)("[quick-write] " + m); } catch (e) {}
  }
  function errText(e) { return (e && e.message) || String(e); }

  // ---------------------------------------------------------------- gate
  function tool(name) {
    try {
      if (globalThis.__cdbToolPath) return globalThis.__cdbToolPath.which(name) || null;
    } catch (e) {}
    var dirs = String(process.env.PATH || "").split(":");
    for (var i = 0; i < dirs.length; i++) {
      if (!dirs[i]) continue;
      var p = path.join(dirs[i], name);
      try { fs.accessSync(p, fs.constants.X_OK); return p; } catch (e) {}
    }
    return null;
  }
  function whyNot() {
    var env = process.env;
    if (process.platform !== "linux") return "not Linux";
    var wayland = env.XDG_SESSION_TYPE ? env.XDG_SESSION_TYPE === "wayland" : !!env.WAYLAND_DISPLAY;
    if (!wayland) return "not a Wayland session";
    if (env.CDB_QUICK_WRITE_WAYLAND === "0") return "disabled by CDB_QUICK_WRITE_WAYLAND=0";
    if (!/kde/i.test(env.XDG_CURRENT_DESKTOP || "") || env.KDE_SESSION_VERSION !== "6") return "only KDE Plasma 6 is supported on Wayland";
    if (!env.DISPLAY) return "no XWayland (DISPLAY is unset)";
    if (!tool("wl-copy") || !tool("wl-paste")) return "wl-copy / wl-paste not found (install wl-clipboard)";
    return null;
  }
  var gate; // undefined = not evaluated, null = supported, string = why not
  function supported() {
    if (gate === undefined) {
      gate = whyNot();
      if (gate !== "not Linux" && gate !== "not a Wayland session") log(gate ? "unavailable: " + gate : "available on this KDE Wayland session");
    }
    return gate === null;
  }

  // ----------------------------------------------------------- KWin script
  var scriptName = "cdb-quick-write" + (process.env.CLAUDE_PROFILE ? "-" + process.env.CLAUDE_PROFILE : "");
  function kwinScript(busName) {
    return "(" + function (BUS, OBJ, IF, PID, TITLE) {
      /* global workspace, callDBus, KWin */
      var last = null;
      function isHud(w) { return !!w && w.pid === PID && String(w.caption).indexOf(TITLE) === 0; }
      function report(w) {
        var g = w && w.frameGeometry;
        callDBus(BUS, OBJ, IF, "Active", w ? JSON.stringify({
          id: String(w.internalId), pid: w.pid, cls: String(w.resourceClass || ""), name: String(w.resourceName || ""),
          desktop: String(w.desktopFileName || ""), x: g.x, y: g.y, width: g.width, height: g.height
        }) : "null");
      }
      function place(w) {
        var out = (last && last.output) || w.output;
        var a = workspace.clientArea(KWin.PlacementArea, out, workspace.currentDesktop);
        w.keepAbove = true; w.skipTaskbar = true; w.skipPager = true; w.skipSwitcher = true;
        w.frameGeometry = { x: Math.round(a.x + (a.width - w.width) / 2), y: Math.round(a.y + a.height - w.height), width: w.width, height: w.height };
      }
      workspace.windowActivated.connect(function (w) {
        if (isHud(w)) { if (last) workspace.activeWindow = last; return; }
        last = w; report(w);
      });
      workspace.windowRemoved.connect(function (w) { if (w === last) last = null; });
      workspace.windowAdded.connect(function (w) { if (isHud(w)) place(w); });
      last = isHud(workspace.activeWindow) ? null : workspace.activeWindow;
      report(last);
    } + ")(" + [busName, OBJ_PATH, IFACE, process.pid, HUD_TITLE].map(function (v) { return JSON.stringify(v); }).join(",") + ");\n";
  }

  var KWIN = "org.kde.KWin";
  var bus = null;        // open D-Bus connection while Quick Write listens
  var starting = null;   // Promise of the running start
  var wanted = false;
  var active = null;     // the active window as KWin last reported it, or null
  var ids = {};          // KWin window id -> the number upstream sees as its handle
  var nextId = 1;

  function onActive(json) {
    var w = JSON.parse(json);
    if (!w) { active = null; return; }
    if (!ids[w.id]) ids[w.id] = nextId++;
    w.hwnd = ids[w.id];
    active = w;
  }
  function scripting(b, member, signature, body) {
    return b.call({ dest: KWIN, path: "/Scripting", iface: "org.kde.kwin.Scripting", member: member, signature: signature, body: body, timeoutMs: 5000 });
  }
  function startTracking() {
    wanted = true;
    if (bus || starting) return starting || Promise.resolve();
    var DBus = globalThis.__cdbKdeGsRebind && globalThis.__cdbKdeGsRebind.DBus;
    if (!DBus) { log("no D-Bus client - the target window is unknown"); return Promise.resolve(); }
    var b = new DBus(), owner = null, file = null;
    var dispatch = b._dispatch;
    b._dispatch = function (m) {
      if (m.type !== 1) return dispatch.call(b, m);
      if (m.path === OBJ_PATH && m.iface === IFACE && m.member === "Active" && m.sender === owner) onActive(m.body[0]);
    };
    b.onClose = function (e) {
      if (bus !== b) return;
      bus = null; active = null;
      log("session bus connection lost: " + errText(e));
      if (wanted) setTimeout(function () { if (wanted) startTracking(); }, 5000).unref();
    };
    starting = b.connect().then(function (name) {
      return b.call({ dest: "org.freedesktop.DBus", path: "/org/freedesktop/DBus", iface: "org.freedesktop.DBus", member: "GetNameOwner", signature: "s", body: [KWIN] }).then(function (r) {
        owner = r.body[0];
        file = path.join(fs.mkdtempSync(path.join(process.env.XDG_RUNTIME_DIR || os.tmpdir(), "cdb-quick-write-")), "main.js");
        fs.writeFileSync(file, kwinScript(name), { mode: 384 });
        return scripting(b, "unloadScript", "s", [scriptName]); // left by a crashed run
      });
    }).then(function () {
      return scripting(b, "loadScript", "ss", [file, scriptName]);
    }).then(function (r) {
      if (!(r.body[0] >= 0)) throw new Error("KWin did not load the script");
      return b.call({ dest: KWIN, path: "/Scripting/Script" + r.body[0], iface: "org.kde.kwin.Script", member: "run", timeoutMs: 5000 });
    }).then(function () {
      bus = b;
      log("listening (KWin script loaded)");
    }).catch(function (e) {
      b.close();
      log("cannot follow the active window: " + errText(e));
    }).then(function () {
      starting = null;
      if (file) fs.rm(path.dirname(file), { recursive: true, force: true }, function () {});
      if (!wanted) stopTracking();
    });
    return starting;
  }
  function stopTracking() {
    wanted = false;
    active = null;
    if (!bus) return;
    var b = bus;
    bus = null;
    scripting(b, "unloadScript", "s", [scriptName]).catch(function () {}).then(function () { b.close(); });
  }

  // ------------------------------------------------------------ clipboard
  var sensitive = null;  // Promise<boolean>: wl-copy knows --sensitive (2.3+)
  var pending = Promise.resolve(true); // the last write; resolves to its success
  var loan = null;       // { text, saved, timer }: the user's clipboard while ours is on it

  function run(name, args, input) {
    return new Promise(function (resolve) {
      var out = [], size = 0, child;
      // wl-copy forks to keep serving the clipboard, so its stdout must not be a
      // pipe and "exit" (not "close") is the end of the call.
      try { child = cp.spawn(tool(name) || name, args, { stdio: [input === undefined ? "ignore" : "pipe", name === "wl-paste" ? "pipe" : "ignore", "ignore"] }); }
      catch (e) { return resolve(null); }
      var timer = setTimeout(function () { child.kill(); }, 3000);
      function done(ok) { clearTimeout(timer); resolve(ok ? Buffer.concat(out) : null); }
      child.on("error", function () { done(false); });
      child.on(name === "wl-paste" ? "close" : "exit", function (code) { done(code === 0); });
      if (child.stdout) child.stdout.on("data", function (d) { size += d.length; if (size > MAX_SNAPSHOT) child.kill(); else out.push(d); });
      if (child.stdin) { child.stdin.on("error", function () {}); child.stdin.end(input); }
    });
  }
  function readWl() {
    return run("wl-paste", ["-n", "-t", "text/plain;charset=utf-8"]).then(function (b) { return b ? b.toString("utf8") : ""; });
  }
  function copyWl(data, type, hide) {
    if (!sensitive) sensitive = new Promise(function (resolve) {
      cp.execFile(tool("wl-copy") || "wl-copy", ["--help"], { timeout: 3000 }, function (e, out, err) { resolve(/--sensitive/.test(String(out) + String(err))); });
    });
    return sensitive.then(function (can) {
      // --sensitive keeps the dictated text out of KDE's clipboard history.
      return run("wl-copy", (hide && can ? ["--sensitive"] : []).concat(["-t", type]), data);
    }).then(function (r) { return r !== null; });
  }
  // One type can be put back. Files and images first: their text form is a fallback.
  function snapshot() {
    return run("wl-paste", ["-l"]).then(function (b) {
      var types = b ? b.toString("utf8").split("\n") : [];
      if (types.indexOf("x-kde-passwordManagerHint") >= 0) return null;
      var pick = ["text/uri-list", "image/png", "text/plain;charset=utf-8", "text/plain"].filter(function (t) { return types.indexOf(t) >= 0; })[0];
      if (!pick) return null;
      return run("wl-paste", ["-n", "-t", pick]).then(function (data) { return data && { type: pick, data: data }; });
    });
  }
  function armRestore(ms) {
    if (!loan) return;
    clearTimeout(loan.timer);
    loan.timer = setTimeout(restore, ms);
  }
  function restore() {
    var l = loan;
    if (!l) return;
    readWl().then(function (now) {
      if (loan !== l) return;
      loan = null;
      if (now !== l.text) return; // something else was copied since
      return l.saved ? copyWl(l.saved.data, l.saved.type, false) : run("wl-copy", ["--clear"]);
    });
  }
  // The engine calls copy() without awaiting it and then reads back: readText waits.
  function lend(text) {
    if (loan) clearTimeout(loan.timer);
    var ready = loan ? Promise.resolve(loan.saved) : pending.then(snapshot);
    var l = loan = { text: text, saved: loan ? loan.saved : null, timer: null };
    pending = ready.then(function (saved) {
      l.saved = saved;
      return copyWl(text, "text/plain;charset=utf-8", true);
    }).then(function (ok) {
      if (!ok) log("wl-copy failed");
      if (loan === l) armRestore(RESTORE_UNPASTED_MS);
      return ok;
    });
  }

  // --------------------------------------------------- Escape during a hold
  function x11Bridge() {
    if (process.env.X11_BRIDGE_BIN) return process.env.X11_BRIDGE_BIN;
    var bundled = path.join(process.resourcesPath || "", "x11-bridge");
    return fs.existsSync(bundled) ? bundled : tool("x11-bridge");
  }
  var watcher = null, noWatcher = false;
  function watchEscape(onEscape) {
    stopWatcher();
    var bin = x11Bridge();
    if (!bin) {
      if (!noWatcher) { noWatcher = true; log("x11-bridge not found - Escape cancels only after the key is released"); }
      return;
    }
    var child = watcher = cp.spawn(bin, ["abort-watch"], { stdio: ["pipe", "pipe", "ignore"] }); // ends with its stdin
    child.on("error", function (e) { log("x11-bridge abort-watch failed: " + errText(e)); });
    child.stdin.on("error", function () {});
    child.stdout.on("data", function (d) {
      if (watcher === child && String(d).indexOf('"abort"') >= 0) { stopWatcher(); onEscape(); }
    });
  }
  function stopWatcher() {
    if (watcher) { try { watcher.stdin.end(); } catch (e) {} }
    watcher = null;
  }

  // -------------------------------------------------------- native wrapper
  function bundleId(w) {
    // Upstream matches these names against its terminal, password manager,
    // editor and browser lists; app ids like org.kde.konsole need the last part.
    var names = [w.name, w.cls, w.desktop, w.cls.split(".").pop(), w.desktop.split(".").pop()];
    return names.filter(function (n, i) { return n && names.indexOf(n) === i; }).join(":");
  }
  function exeOf(pid) { try { return fs.readlinkSync("/proc/" + pid + "/exe"); } catch (e) { return ""; } }

  function wrap(n) {
    var holdAt = 0, holds = 0, keysLogged = false, probed = { hwnd: 0, x11: false };
    var w = Object.assign({}, n);
    function onX11(hwnd) { return probed.x11 && probed.hwnd === hwnd; }

    w.sableOtterStart = function (cb) {
      startTracking();
      return n.sableOtterStart(function (e) {
        if (e && e.kind === "hold" && e.down === true) {
          holdAt = Date.now();
          if (!holds++) log("first hold key press received");
          watchEscape(function () {
            cb({ kind: "swallowed", vk: "escape", down: true });
            cb({ kind: "swallowed", vk: "escape", down: false });
          });
        } else if (e && e.kind === "hold") {
          stopWatcher();
        } else if (e && e.kind === "stray" && holdAt) {
          var echo = Date.now() - holdAt < ECHO_MS;
          holdAt = 0;
          if (echo) return;
        }
        cb(e);
      });
    };
    w.sableOtterStop = function () { stopWatcher(); stopTracking(); return n.sableOtterStop(); };
    w.sableOtterSetKeys = function (talk, card, dictate) {
      if (!keysLogged && (talk !== "off" || card !== "off")) { keysLogged = true; log("only the dictation key works on Wayland; the two \"Write for me\" keys stay off"); }
      return n.sableOtterSetKeys("off", "off", dictate);
    };
    w.getActiveWindowHandle = function () { return active ? active.hwnd : 0; };
    w.focusWindow = function () {}; // the bar never keeps the focus, so there is none to give back
    w.sableOtterProbe = function () {
      return Promise.resolve(starting).then(function () { return n.sableOtterProbe(); }).then(function (p) {
        var a = active;
        if (!a) return Object.assign({}, p, { verdict: bus ? "no_window" : "unreadable", hwnd: 0 });
        probed = { hwnd: a.hwnd, x11: p.pid > 0 && p.pid === a.pid };
        if (probed.x11) return Object.assign({}, p, { hwnd: a.hwnd });
        return {
          verdict: a.pid === process.pid ? "own_process" : "ready",
          pid: a.pid, exe: exeOf(a.pid), bundleId: bundleId(a), appName: a.desktop || a.cls,
          hwnd: a.hwnd, window: { x: a.x, y: a.y, width: a.width, height: a.height },
          // The field inside a Wayland window is unknown: the window stands for it.
          elementId: "wayland:" + a.id, takesText: true, needsLeadingSpace: false
        };
      });
    };
    w.sableOtterPaste = function (hwnd, flag) {
      if (!active || active.hwnd !== hwnd) return Promise.resolve(false);
      return Promise.resolve(n.sableOtterPaste(n.getActiveWindowHandle(), flag)).then(function (ok) {
        if (!ok) log("the paste key was not sent");
        armRestore(RESTORE_AFTER_PASTE_MS);
        return ok;
      });
    };
    w.sableOtterCopy = function (text) { lend(text); return true; };
    w.sableOtterLastResultBeforeCaret = function (text, select) {
      return active && onX11(active.hwnd) ? n.sableOtterLastResultBeforeCaret(text, select) : Promise.resolve(false);
    };
    w.sableOtterReadWindow = function (hwnd, pid, origin, frame) {
      return onX11(hwnd) ? n.sableOtterReadWindow(n.getActiveWindowHandle(), pid, origin, frame) : Promise.resolve(null);
    };
    // Called right before the bar is shown: its title is what the KWin script knows it by.
    w.sableOtterAttachHud = function (handle) {
      var all = require("electron").BrowserWindow.getAllWindows();
      for (var i = 0; i < all.length; i++) {
        var h = all[i].getNativeWindowHandle();
        if (Number(h.length >= 8 ? h.readBigInt64LE(0) : h.readInt32LE(0)) === handle) { all[i].setTitle(HUD_TITLE); return; }
      }
      log("the dictation bar's window was not found");
    };
    return w;
  }

  globalThis.__cdbQuickWrite = {
    supported: supported,
    native: function (n) {
      if (!n || !n.sableOtterStart || !supported()) return n;
      try { require("electron").app.once("will-quit", stopTracking); } catch (e) {}
      return wrap(n);
    },
    readText: function (clipboard) {
      if (!supported()) return clipboard.readText();
      return pending.then(function (ok) { return ok ? readWl() : ""; });
    },
    writeText: function (clipboard, text) {
      if (!supported()) return clipboard.writeText(text);
      if (loan) { clearTimeout(loan.timer); loan = null; } // meant to stay on the clipboard
      pending = pending.then(function () { return copyWl(text, "text/plain;charset=utf-8", false); });
      return pending.then(function (ok) { if (!ok) throw new Error("wl-copy failed"); });
    }
  };
})();
