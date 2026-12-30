/*
 * window_controls_main.js - IPC half of the two titlebar-mode opt-ins.
 *
 * Reads and writes `nativeTitlebar` and `noWindowControls` in
 * <userData>/claude-desktop-extra.json for the two Settings -> Extra ->
 * Community rows:
 *
 *   cdb-wc:native-read / cdb-wc:native-set   -> nativeTitlebar
 *   cdb-wc:pref-read   / cdb-wc:pref-set     -> noWindowControls
 *
 * All the file knowledge lives in js/window_controls_pref.js (injected
 * immediately before this file by the same patch) and is reached through
 * globalThis.__cdbWinCtlPref, so the readers the window uses at construction
 * time and the writers the toggles use can never disagree about the keys, the
 * files or the lock rule. Both handler pairs are built from the same factory
 * for the same reason.
 *
 * Unlike the other feature toggles these CANNOT apply live: frame,
 * titleBarStyle and hasShadow are BrowserWindow constructor options on Linux
 * (setTitleBarOverlay(false) throws, there is no setFrame), so the rows' copy
 * tells the user to restart. Nothing here changes an open window's frame, and
 * nothing here ranks the two modes against each other - that resolution
 * belongs to patches/linux/fix_native_frame.nim, which reads the two globals.
 * The one page-side job (js/window_controls_page.js, embedded below as
 * PAGE_SRC) only fixes claude.ai's header inset for a window that was already
 * built without the controls overlay (native, bare or transparent window).
 *
 * SECURITY: the caller is remote claude.ai code. Every handler validates the
 * sender's ORIGIN (not a substring test of the URL - see okSender below) and
 * takes only a boolean; nothing page-supplied reaches the filesystem. In
 * particular the config KEY is never taken from the caller - each channel is
 * bound to one fixed key at registration time.
 */
;/*__CDB_WINCTL_MAIN__*/(function () {
  "use strict";
  if (typeof process === "undefined" || process.platform !== "linux") return;
  if (globalThis.__cdbWinCtlMain) return;
  globalThis.__cdbWinCtlMain = true;

  var _electron = require("electron");
  var _ipc = _electron.ipcMain;
  var _fs = require("fs");
  var _path = require("path");

  // __cdbDiag (claude-patches.log) is defined inside upstream's app "ready"
  // handler, which runs after this IIFE, and console.log is discarded by the
  // official build. So a line logged before the sink exists is queued and
  // flushed one tick after "ready"; console.log stays the last resort for a
  // build without the CU patch that defines the sink. Only WHERE a line goes
  // waits for "ready" - nothing here delays what this module installs.
  var logQueue = [];
  function emitLog(line) {
    try { (globalThis.__cdbDiag || console.log)(line); } catch (e) {}
  }
  function flushLog() {
    var q = logQueue;
    logQueue = null;
    for (var i = 0; q && i < q.length; i++) emitLog(q[i]);
  }
  function log(m) {
    var line = "[window-controls] " + m;
    if (logQueue && typeof globalThis.__cdbDiag !== "function") { logQueue.push(line); return; }
    flushLog();
    emitLog(line);
  }
  try { _electron.app.whenReady().then(function () { setTimeout(flushLog, 0); }, function () {}); }
  catch (e) { setTimeout(flushLog, 0); }

  // The reader half is prepended by the same patch, in the same injection
  // string, so it is always evaluated first. Bailing out loudly instead of
  // re-implementing the file logic keeps a single source of truth.
  var PREF = globalThis.__cdbWinCtlPref;
  if (!PREF) {
    log("window_controls_pref.js missing - no IPC registered");
    return;
  }
  var PREF_DEFAULT = PREF.PREF_DEFAULT;
  var JSON_NAME = PREF.JSON_NAME;
  var JSONC_NAME = PREF.JSONC_NAME;

  // The file to write for p: a symlinked settings file (dotfiles, a Nix store)
  // is written through and stays a link. Throws when that target cannot be written.
  // realpathSync.native resolves as the kernel does, "dir-link/.." included.
  function writeTarget(p) {
    var st;
    try { st = _fs.lstatSync(p); } catch (e) { if (e.code === "ENOENT") return p; throw e; }
    if (!st.isSymbolicLink()) return p;
    var real;
    try { real = _fs.realpathSync.native(p); }
    catch (e2) {
      if (e2.code !== "ENOENT") throw e2;
      // Dangling: joined without normalising, and the parent must resolve.
      var to = _fs.readlinkSync(p);
      if (!_path.isAbsolute(to)) to = _path.dirname(p) + "/" + to;
      return writeTarget(_fs.realpathSync.native(_path.dirname(to)) + "/" + _path.basename(to));
    }
    _fs.accessSync(real, _fs.constants.W_OK);
    return real;
  }
  // Atomic, keeping the file's permission bits: a private file stays private.
  // Throws, with no temp file left.
  function writeKeeping(p, text) {
    var real = writeTarget(p), mode = null;
    try { mode = _fs.statSync(real).mode & 511; } catch (e) { if (e.code !== "ENOENT") mode = 384; }
    // A .cdb-bak of an earlier version can be wider than the file: narrow it.
    if (mode !== null) [p, real].forEach(function (f) {
      try {
        var has = _fs.statSync(f + ".cdb-bak").mode & 511;
        if (has & ~mode) _fs.chmodSync(f + ".cdb-bak", has & mode);
      } catch (e) {}
    });
    var tmp = real + ".cdb-tmp";
    // A leftover keeps its mode and may be a link: always a new file.
    try { _fs.unlinkSync(tmp); } catch (e) {}
    try {
      _fs.writeFileSync(tmp, text, { encoding: "utf8", flag: "wx", mode: mode === null ? 438 : 384 });
      if (mode !== null) _fs.chmodSync(tmp, mode);
      _fs.renameSync(tmp, real);
    } catch (e2) {
      try { _fs.unlinkSync(tmp); } catch (e3) {}
      throw e2;
    }
  }
  // The one-time copy sits next to the real file and is never wider than it.
  function keepOriginal(p, raw) {
    try {
      var real = p, mode = 384;
      try { real = _fs.realpathSync.native(p); } catch (e) {}
      try { mode = _fs.statSync(real).mode & 511; } catch (e) {}
      _fs.writeFileSync(real + ".cdb-bak", raw, { flag: "wx", mode: mode });
      _fs.chmodSync(real + ".cdb-bak", mode);
    } catch (e2) {}
  }
  // Writes ONLY the .json (the .jsonc is never created or rewritten here), tmp +
  // rename so a crash cannot leave half a file, and every other key survives -
  // including the OTHER mode's key, which is why this reads-modifies-writes
  // instead of replacing the file.
  //
  // Unlike PREF.readFileJson, an existing-but-broken file is NOT silently
  // treated as empty here: that would make a pref-set report success while
  // quietly discarding every other extra's settings the moment a user's
  // hand-edited file has a stray comma or an unbalanced brace. ENOENT (file
  // genuinely absent) is the only case that proceeds with an empty object;
  // every other read/parse/shape failure refuses and writes nothing.
  function writePref(key, value) {
    var p = PREF.pathFor(JSON_NAME);
    if (!p) return { ok: false, error: "no userData path" };
    var raw = null;
    try { raw = _fs.readFileSync(p, "utf8"); }
    catch (e) {
      if (e.code !== "ENOENT") return { ok: false, error: "cannot read " + p + ": " + ((e && e.message) || String(e)) };
    }
    var cfg = {};
    if (raw !== null) {
      var stripped = PREF.stripComments(raw);
      try { cfg = stripped.trim() ? JSON.parse(stripped) : {}; }
      catch (e2) {
        return { ok: false, error: p + " is not valid JSON (" + e2.message +
          ") - fix or remove it first; nothing was written" };
      }
      if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) {
        return { ok: false, error: p + " must contain a JSON object; nothing was written" };
      }
      if (stripped !== raw) {
        // Rewriting as plain JSON drops comments - keep the original once.
        keepOriginal(p, raw);
      }
    }
    // The default is FALSE, so "off" is the ABSENCE of the key: a fresh install
    // and one that switched the feature back off look the same on disk, and only
    // an explicit opt-in ever writes anything.
    if (value === PREF_DEFAULT) delete cfg[key];
    else cfg[key] = value;
    try {
      writeKeeping(p, JSON.stringify(cfg, null, 2) + "\n");
    } catch (e4) {
      return { ok: false, error: "cannot write " + p + ": " + ((e4 && e4.message) || String(e4)) };
    }
    return { ok: true, path: p };
  }

  // The IPC sender validator is shared: js/sender_guard.js (issue #318). Looked up
  // at call time; a missing guard fails closed.
  function originAllowed(u) { var g = globalThis.__cdbSenderGuard; return !!g && g.originAllowed(u); }
  function okSender(ev) { var g = globalThis.__cdbSenderGuard; return !!g && g.okSender(ev); }

  // One read/set pair per mode, both bound to a FIXED key here. The two modes
  // are independent as far as this layer is concerned: setting one never
  // touches the other's key, and neither read reports anything about the other.
  function registerPair(readChannel, setChannel, mode) {
    // Reports the SAVED and the RUNNING value separately, because these two
    // modes are the only settings here that cannot apply live:
    //   enabled - what the config files hold, fresh read, env var NOT ORed in
    //             (see savedFor: ORing would render the switch ON when nothing
    //             is saved and a launcher flag is doing the work)
    //   active  - the memoized value the running window was built with, or
    //             null when nothing has asked yet, so there is no running
    //             value to compare against
    // The row shows a restart notice exactly while the two disagree - so it
    // stays silent for a user who never touches the setting, for one who
    // toggles it and restarts, and for one who toggles it and back again.
    _ipc.handle(readChannel, function (ev) {
      if (!okSender(ev)) return { ok: false, error: "rejected: unrecognized sender" };
      var saved = PREF.savedFor(mode);
      // envForced is ADDITIVE to the agreed shape: a launcher flag run makes
      // the window use the mode without touching the config, and the row can
      // say so instead of offering a switch that cannot win against it.
      return { ok: true, enabled: saved.value, active: PREF.activeFor(mode),
        lockedByJsonc: saved.source === "jsonc-locked", source: saved.source,
        envForced: saved.envForced };
    });

    _ipc.handle(setChannel, function (ev, enabled) {
      if (!okSender(ev)) return { ok: false, error: "rejected: unrecognized sender" };
      if (typeof enabled !== "boolean") return { ok: false, error: "enabled must be a boolean" };
      var disk = PREF.readPrefFromDisk(mode.key);
      if (disk.source === "jsonc-locked") {
        return { ok: false, error: mode.key + " is set in " + JSONC_NAME +
          " - edit that file to change it" };
      }
      var w = writePref(mode.key, enabled);
      if (!w.ok) return w;
      log("pref " + mode.key + " set to " + enabled + " (" + w.path + ") - takes effect on restart");
      return { ok: true, enabled: enabled, path: w.path };
    });
  }

  registerPair("cdb-wc:native-read", "cdb-wc:native-set", PREF.MODES.nativeTitlebar);
  registerPair("cdb-wc:pref-read", "cdb-wc:pref-set", PREF.MODES.noWindowControls);

  // ---- page injection: close the window-controls gap -------------------------
  // claude.ai reserves room for overlay window controls through
  // env(titlebar-area-*) fallbacks; without the overlay those fallbacks leave
  // an empty strip at the right of the header. js/window_controls_page.js
  // rewrites them (see its header). Injected only while the RUNNING window was
  // built without the overlay - native, bare or transparent - so a toggle that still waits for a restart
  // never changes the open window's layout.
  var PAGE_SRC = "__CDB_WINCTL_PAGE_SRC__";
  var pageLogged = false;
  _electron.app.on("web-contents-created", function (_ev, wc) {
    wc.on("dom-ready", function () {
      try {
        if (!PREF.withoutOverlay()) return;
        if (!originAllowed(wc.getURL() || "")) return;
        // Upstream's 3P setup wizard also lives on app://localhost; it is not
        // the claude.ai header this fix targets.
        if (/^app:\/\/localhost\/setup-desktop-3p(?:[\/?#]|$)/i.test(wc.getURL() || "")) return;
        wc.executeJavaScript(PAGE_SRC).catch(function () {});
        if (!pageLogged) {
          pageLogged = true;
          log("no controls overlay - header inset fix injected into " + wc.getURL());
        }
      } catch (e) {}
    });
  });

  // The startup line is computed one tick after load, as before. __cdbDiag is
  // still missing then (it only appears once upstream's "ready" handler runs),
  // so log() queues the line and flushLog() delivers it after "ready".
  setTimeout(function () {
    var parts = [];
    var names = ["nativeTitlebar", "noWindowControls"];
    for (var i = 0; i < names.length; i++) {
      var mode = PREF.MODES[names[i]];
      var saved = PREF.savedFor(mode);
      // activeFor reads the memo WITHOUT calling the mode function: at this
      // point the window may not have been built yet, and forcing the first
      // call here would fix the running value before the window patch asked.
      var running = PREF.activeFor(mode);
      parts.push(mode.key + "=" + saved.value + " (source: " + saved.source +
        (saved.envForced ? ", forced on by " + mode.env + "=1" : "") +
        ", running: " + (running === null ? "not asked yet" : running) + ")");
    }
    // Per-mode "requested", NOT the resolved mode: native beating bare is
    // decided in patches/linux/fix_native_frame.nim, not here.
    log("installed (main); " + parts.join("; "));
  }, 0);
})();
