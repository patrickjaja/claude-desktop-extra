/*
 * auto_read_aloud_main.js - main-process half of "Read replies aloud" (issue
 * #351), injected by patches/community/add_feature_auto_read_aloud.nim. It hands
 * the page script to the chat page kit (js/chat_page_kit_main.js) and offers the one
 * call that flips the switch. No IPC, no state.
 *
 * Switch: autoReadAloud in claude-desktop-extra.jsonc / .json, on only when it is
 * exactly true. The kit reads it, runs the script in claude.ai pages and stops it
 * when globalThis.__cdbPageFeature.refresh("auto-read") finds it off.
 *
 * globalThis.__cdbAutoReadToggle() is what the Custom Shortcuts action "Read replies
 * aloud on/off" calls (js/custom_shortcuts_main.js, toggleAutoRead). The settings row
 * has its own setter, "cdb-auto-read:set" in js/extra_settings_main.js.
 *
 * Log lines in claude-patches.log: "[auto-read] registered", and "[auto-read] toggle:
 * ..." when a toggle fails. What the page reports is "[cdb-auto-read] ..." in
 * claude.ai-web.log.
 */
;/*__CDB_AUTO_READ_ALOUD__*/(function () {
  "use strict";
  if (typeof process === "undefined" || process.platform !== "linux") return;
  var ID = "auto-read";
  var PREF_KEY = "autoReadAloud";
  (globalThis.__cdbPageFeatureQ = globalThis.__cdbPageFeatureQ || []).push({
    id: ID,
    key: PREF_KEY,
    hosts: "1p", // Read aloud is a claude.ai service
    // Replaced by the patch with the rules and the page script as one escaped string.
    src: "__CDB_AUTO_READ_ALOUD_PAGE_SRC__",
    isOn: function (value) { return value === true; },
    opts: function () { return {}; }
  });

  // --- the toggle -----------------------------------------------------------------------
  var _fs = require("fs");
  var _path = require("path");
  function pathFor(name) {
    try { (globalThis.__cdbCfgMigrate || function () {})(); } catch (e) {}
    return _path.join(require("electron").app.getPath("userData"), name);
  }
  // Agrees with the kit's reader about what a file sets (test-chat-settings.mjs). A
  // string is matched first, so nothing inside one is taken for a comment or a comma.
  function strip(s) {
    return s.replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, function (m, str) { return str || ""; })
      .replace(/("(?:[^"\\]|\\.)*")|,(\s*[}\]])/g, function (m, str, end) { return str || end; });
  }
  // The object in the text. Throws for anything else.
  function parse(text) {
    var s = strip(text), v = s.trim() ? JSON.parse(s) : {};
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not a JSON object");
    return v;
  }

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

  // { ok: true, on } with the state that is now stored, or { ok: false, reason } with
  // nothing changed. All in one go, so two calls cannot mix.
  function toggle() {
    var kit = globalThis.__cdbPageFeature;
    if (!kit) return { ok: false, reason: "the chat page helper is not in this build" };
    var jsonc = {}, p = pathFor("claude-desktop-extra.json"), raw = null, cfg = {};
    try { jsonc = parse(_fs.readFileSync(pathFor("claude-desktop-extra.jsonc"), "utf8")); } catch (e) {}
    // The user's own file wins over anything written here.
    if (Object.prototype.hasOwnProperty.call(jsonc, PREF_KEY)) return { ok: false, reason: "locked" };
    try { raw = _fs.readFileSync(p, "utf8"); } catch (e2) { if (e2.code !== "ENOENT") throw e2; }
    if (raw !== null) {
      // Without the parser's message: it can quote the file.
      try { cfg = parse(raw); } catch (e3) { return { ok: false, reason: "claude-desktop-extra.json is not valid JSON; nothing was written" }; }
      if (strip(raw) !== raw) keepOriginal(p, raw); // a rewrite drops the comments
    }
    var on = cfg[PREF_KEY] !== true;
    if (on) cfg[PREF_KEY] = true;
    else delete cfg[PREF_KEY];
    writeKeeping(p, JSON.stringify(cfg, null, 2) + "\n");
    try { kit.refresh(ID); } catch (e4) {} // it is stored: the next page load applies it
    return { ok: true, on: on };
  }
  globalThis.__cdbAutoReadToggle = function () {
    var r;
    try { r = toggle(); }
    catch (e) { r = { ok: false, reason: "claude-desktop-extra.json cannot be changed: " + ((e && (e.code || e.message)) || e) }; }
    if (!r.ok && r.reason !== "locked") {
      try { globalThis.__cdbDiag("[auto-read] toggle: " + r.reason); } catch (e2) {}
    }
    return Promise.resolve(r);
  };

  // __cdbDiag appears inside upstream's "ready" handler, after this file has run.
  var line = "[auto-read] registered";
  function say() {
    if (!line || typeof globalThis.__cdbDiag !== "function") return;
    try { globalThis.__cdbDiag(line); } catch (e) {}
    line = "";
  }
  try {
    require("electron").app.whenReady().then(function () {
      setTimeout(say, 0);
      setTimeout(say, 3000);
    }, function () {});
  } catch (e) {}
})();
