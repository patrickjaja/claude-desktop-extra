/*
 * transcript_limits_main.js - main-process half of "Load large sessions in full".
 *
 * Anthropic's session manager (the `[CCD]` class behind the Code tab) only loads
 * the last 50 MiB of a session's transcript, plus ONE shared 32 MiB for all of the
 * session's subagent transcripts, and hides the rest behind "This session is too
 * large to load in full". Sessions with many inline browser screenshots reach that
 * within hours: a screenshot is ~0.4 MB of base64 (tools scale it to ~2000 px wide),
 * and the main transcript stores each tool result twice (message.content and
 * toolUseResult), subagent transcripts once, so 60-80 of them reach a limit.
 *
 * That class already takes an optional `loadLimits` option which nothing in the
 * app ever sets. This module is what sets it - and ONLY when the user has opted
 * in. Off, `globalThis.__cdbTranscriptLimits()` returns undefined, the patched
 * constructors pass `loadLimits: undefined`, and every upstream number (and any
 * future change Anthropic makes to them) stays exactly as shipped.
 *
 * It owns:
 *   - the opt-in pref `transcriptLimits` (default OFF) plus two optional numbers,
 *     `transcriptLimitsMainMiB` / `transcriptLimitsSubagentMiB`, hand-edited
 *     in the .jsonc (no GUI field);
 *   - the derivation of the two cache ceilings from those numbers (below);
 *   - globalThis.__cdbTranscriptLimits, read once per session manager when it is
 *     constructed (patches/community/add_feature_transcript_limits.nim);
 *   - the worker gate: process.env.CDB_TRANSCRIPT_LIMITS, for the heavy-work
 *     utility process, which bundles its own copy of the manager
 *     (patches/community/add_feature_transcript_limits_worker.nim);
 *   - the IPC pair behind the Settings -> Extra switch.
 *
 * NOT LIVE: the managers are constructed once at startup, so a saved change
 * applies on the next start. The module snapshots what it handed out
 * (`active`), and pref-read reports it next to the saved value so the row can say
 * "applies after a restart" for exactly as long as that is true.
 *
 * Cache ceilings are derived, not settings. The manager's parse cache must hold
 * one session's whole load (main + subagents) or it re-truncates the main window
 * to the ceiling, shrinks the subagent budget to what is left, and falls back to
 * a full reload instead of reading only appended bytes on every update.
 * Upstream sizes the per-session cache 2x main (100 MiB, about 1.22x main +
 * subagents) and the total 2x that (200 MiB). We size the per-session cache
 * 1.25x main + subagents, so it is never smaller than what is loaded, and the
 * total 2x that - capped by this process's V8 heap (see derive()).
 *
 * MEMORY: the main process runs with V8's default heap limit, which scales with
 * host RAM (about 1 GiB on a 2 GB machine, 2 GiB on 4-8 GB, 4 GiB on 16 GB+), and
 * two managers live in it (the session manager and the sidebar's reader), each
 * with its own cache. So the numbers are clamped to 8..1024 MiB, the cache TOTAL
 * shrinks on a small heap (fewer sessions stay cached; nothing is truncated), and
 * the log warns when one session's load alone is a large share of the heap.
 *
 * SECURITY: the caller is remote claude.ai code. Every handler validates the
 * sender's ORIGIN (not a substring test of the URL - see okSender below) and
 * takes only a boolean; nothing page-supplied reaches the filesystem.
 */
;/*__CDB_TRANSCRIPT_LIMITS__*/(function () {
  "use strict";
  if (typeof process === "undefined" || process.platform !== "linux") return;
  if (globalThis.__cdbTranscriptLimitsMain) return;
  globalThis.__cdbTranscriptLimitsMain = true;

  var _electron = require("electron");
  var _app = _electron.app;
  var _ipc = _electron.ipcMain;
  var _fs = require("fs");
  var _path = require("path");

  var PREF_KEY = "transcriptLimits";
  var MAIN_KEY = "transcriptLimitsMainMiB";
  var SUBAGENT_KEY = "transcriptLimitsSubagentMiB";
  var PREF_DEFAULT = false;
  var DEFAULT_MAIN_MIB = 256;
  var DEFAULT_SUBAGENT_MIB = 192;
  // Both directions are allowed: a weak machine may want LESS than Anthropic's
  // numbers. Outside this range a number is clamped.
  var MIN_MIB = 8;
  var MAX_MIB = 1024;
  var MIB = 1048576;
  // Share of the V8 heap limit the parse-cache TOTAL may take, and the point at
  // which one session's load (main + subagents) earns a warning in the log.
  var HEAP_SHARE = 0.4;
  var ENV_NAME = "CDB_TRANSCRIPT_LIMITS";
  var JSONC_NAME = "claude-desktop-extra.jsonc";
  var JSON_NAME = "claude-desktop-extra.json";

  function log(m) { (globalThis.__cdbDiag || console.log)("[transcript-limits] " + m); }

  function userDir() {
    try { return _app.getPath("userData"); } catch (e) { return null; }
  }
  // Same as every other config consumer (js/files_quick_open_main.js,
  // extra_settings_main.js, growthbook_overrides.js): the one-time
  // claude-desktop-bin.* -> claude-desktop-extra.* rename migration is installed
  // by the custom-themes patch and same-anchor prefix injections stack in reverse,
  // so it may not have run yet when we get here. Nudging it before every path
  // resolution is defence-in-depth against a write landing first and orphaning a
  // user's legacy config.
  function pathFor(name) {
    try { (globalThis.__cdbCfgMigrate || function () {})(); } catch (e) {}
    var d = userDir();
    return d ? _path.join(d, name) : null;
  }

  // Comment/trailing-comma stripper for the .jsonc/.json config files. Whole
  // quoted strings are matched FIRST and passed through untouched, so a string
  // VALUE containing "//" (a path fragment, not just a URL) survives.
  function stripComments(s) {
    return String(s)
      .replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, function (m, q) { return q ? q : ""; })
      .replace(/("(?:[^"\\]|\\.)*")|,(\s*[}\]])/g, function (m, q, close) { return q ? q : close; });
  }
  // LENIENT reader for the read-only paths: any problem - missing file,
  // unparseable JSON, wrong shape - is reported as "nothing set here" and falls
  // through to the next source. Safe because nothing is written back; writePref
  // below does NOT use it for its own existing-file read.
  function readFileJson(p) {
    try {
      if (!p || !_fs.existsSync(p)) return null;
      var stripped = stripComments(_fs.readFileSync(p, "utf8"));
      var v = stripped.trim() ? JSON.parse(stripped) : {};
      return (v && typeof v === "object" && !Array.isArray(v)) ? v : null;
    } catch (e) { return null; }
  }

  // The .jsonc is the HUMAN-OWNED file and wins the startup merge per key, so a
  // switch value found there is reported as locked and pref-set refuses to fight
  // it instead of writing a .json the merge would then ignore.
  function pick(jsonc, json, key, test) {
    if (jsonc && test(jsonc[key])) return { value: jsonc[key], source: "jsonc" };
    if (json && test(json[key])) return { value: json[key], source: "json" };
    return null;
  }
  function isBool(v) { return typeof v === "boolean"; }
  function toNum(v) { return typeof v === "number" ? v : parseFloat(v); }
  function isNum(v) { return isFinite(toNum(v)); }

  function readConfig() {
    var jsonc = readFileJson(pathFor(JSONC_NAME));
    var json = readFileJson(pathFor(JSON_NAME));
    var en = pick(jsonc, json, PREF_KEY, isBool);
    // A number, or a string parseFloat can read (a quoted "512" is an easy slip in
    // hand-edited JSON), is clamped into range; anything else is skipped, so the
    // next source (.jsonc, then .json, then the default) answers instead. Nothing
    // here warns - the effective numbers are what the row and the startup log show.
    function mib(key, dflt) {
      var hit = pick(jsonc, json, key, isNum);
      if (!hit) return dflt;
      return Math.round(Math.min(MAX_MIB, Math.max(MIN_MIB, toNum(hit.value))));
    }
    return {
      enabled: en ? en.value : PREF_DEFAULT,
      source: en ? (en.source === "jsonc" ? "jsonc-locked" : "json") : "default",
      mainMiB: mib(MAIN_KEY, DEFAULT_MAIN_MIB),
      subagentMiB: mib(SUBAGENT_KEY, DEFAULT_SUBAGENT_MIB)
    };
  }

  // This process's V8 heap limit in bytes, or null when it cannot be read.
  function heapLimitBytes() {
    try {
      var n = require("v8").getHeapStatistics().heap_size_limit;
      return typeof n === "number" && isFinite(n) && n > 0 ? n : null;
    } catch (e) { return null; }
  }

  // See the header. Per-session ceiling = 1.25x (main + subagents), headroom while
  // a live session grows. It is NEVER lowered to fit the heap: upstream gives the
  // subagents only what is left under that ceiling after the main transcript, so
  // a smaller one would silently re-truncate agent activity. Only the TOTAL
  // gives: 2x the ceiling, capped at HEAP_SHARE of the heap limit but never below
  // one session, so a small machine keeps fewer sessions cached instead of
  // running out of memory. Heap unknown -> plain 2x.
  function derive(mainMiB, subagentMiB, heapBytes) {
    var entry = Math.ceil((mainMiB + subagentMiB) * 1.25);
    var total = entry * 2;
    if (heapBytes) total = Math.max(entry, Math.min(total, Math.floor(heapBytes * HEAP_SHARE / MIB)));
    return {
      mainBytes: mainMiB * MIB,
      subagentBytes: subagentMiB * MIB,
      cachedEntryBytes: entry * MIB,
      cachedTotalBytes: total * MIB
    };
  }

  // What this process hands out for its whole life. Read once here, at startup.
  var startup = readConfig();
  var heapBytes = heapLimitBytes();
  var active = startup.enabled ? derive(startup.mainMiB, startup.subagentMiB, heapBytes) : null;
  // One session's load alone above HEAP_SHARE of the heap earns a log warning.
  var heapWarn = !!(active && heapBytes &&
    active.mainBytes + active.subagentBytes > heapBytes * HEAP_SHARE);

  var handedOut = 0, handedPending = [];
  globalThis.__cdbTranscriptLimits = function () {
    // Two managers ask (the session manager and the sidebar's reader); log the
    // first two answers so the log proves the hook actually fired, not merely
    // that this module was installed.
    handedOut++;
    if (handedOut <= 2) handedPending.push(handedOut);
    flushLog();
    return active ? Object.assign({}, active) : undefined;
  };

  // The heavy-work utility process gets the same numbers through its
  // environment. Electron's utilityProcess.fork() with no `env` option hands the
  // child the browser process's INITIAL environment, not the live process.env -
  // sub-patch B of add_feature_files_quick_open.nim makes the generic worker host
  // fork with `env: Object.assign({}, process.env)`, which is what carries this to
  // the worker (add_feature_transcript_limits.nim asserts that as a precondition
  // and fails the build if it is ever missing). Unset when off, so an inherited
  // value can never switch it on behind the pref's back.
  try {
    if (active) {
      process.env[ENV_NAME] = [active.mainBytes, active.subagentBytes,
        active.cachedEntryBytes, active.cachedTotalBytes].join(",");
    } else {
      delete process.env[ENV_NAME];
    }
  } catch (e) {}

  function pendingRestart(cfg) {
    if (!!active !== cfg.enabled) return true;
    return cfg.enabled &&
      (cfg.mainMiB * MIB !== active.mainBytes || cfg.subagentMiB * MIB !== active.subagentBytes);
  }
  function report(cfg) {
    return {
      ok: true,
      enabled: cfg.enabled,
      lockedByJsonc: cfg.source === "jsonc-locked",
      source: cfg.source,
      mainMiB: cfg.mainMiB,
      subagentMiB: cfg.subagentMiB,
      // What the RUNNING app was started with, so the row can tell a saved
      // change from a live one.
      activeNow: !!active,
      activeMainMiB: active ? active.mainBytes / MIB : null,
      activeSubagentMiB: active ? active.subagentBytes / MIB : null,
      pendingRestart: pendingRestart(cfg)
    };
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
  // Writes ONLY the .json (the .jsonc is never created or rewritten here), tmp +
  // rename so a crash cannot leave half a file, and every other key survives.
  //
  // An existing-but-broken file is NOT silently treated as empty: that would make
  // pref-set report success while quietly discarding every other extra's settings
  // the moment a hand-edited file has a stray comma. ENOENT is the only case that
  // proceeds with an empty object; every other read/parse/shape failure refuses
  // and writes nothing.
  function writePref(value) {
    var p = pathFor(JSON_NAME);
    if (!p) return { ok: false, error: "no userData path" };
    var raw = null;
    try { raw = _fs.readFileSync(p, "utf8"); }
    catch (e) {
      if (e.code !== "ENOENT") return { ok: false, error: "cannot read " + p + ": " + ((e && e.message) || String(e)) };
    }
    var cfg = {};
    if (raw !== null) {
      var stripped = stripComments(raw);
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
    if (value === PREF_DEFAULT) delete cfg[PREF_KEY];
    else cfg[PREF_KEY] = value;
    try {
      writeKeeping(p, JSON.stringify(cfg, null, 2) + "\n");
    } catch (e4) {
      return { ok: false, error: "cannot write " + p + ": " + ((e4 && e4.message) || String(e4)) };
    }
    return { ok: true, path: p };
  }

  // The IPC sender validator is shared: js/sender_guard.js (issue #318). Looked up
  // at call time; a missing guard fails closed.
  function okSender(ev) { var g = globalThis.__cdbSenderGuard; return !!g && g.okSender(ev); }

  _ipc.handle("cdb-tlimits:pref-read", function (ev) {
    if (!okSender(ev)) return { ok: false, error: "rejected: unrecognized sender" };
    return report(readConfig());
  });

  _ipc.handle("cdb-tlimits:pref-set", function (ev, enabled) {
    if (!okSender(ev)) return { ok: false, error: "rejected: unrecognized sender" };
    if (typeof enabled !== "boolean") return { ok: false, error: "enabled must be a boolean" };
    var cfg = readConfig();
    if (cfg.source === "jsonc-locked") {
      return { ok: false, error: PREF_KEY + " is set in " + JSONC_NAME +
        " - edit that file to change it" };
    }
    var w = writePref(enabled);
    if (!w.ok) return w;
    var out = report(readConfig());
    out.path = w.path;
    return out;
  });

  // LOGGING. __cdbDiag (the project's logger, fd 2 + userData/logs/claude-patches.log)
  // is defined later, inside upstream's app "ready" handler - NOT within one tick
  // of this IIFE - and plain console.log is discarded by the official build, so a
  // line written at load time (as Files quick open does) is silently lost. So we
  // never write until the logger exists: the "installed" line and each hand-out
  // are queued and flushed as soon as it does (polled, then on every hand-out).
  var announced = false, tries = 0;
  function heapMiB() { return Math.round(heapBytes / MIB); }
  function summary() {
    if (!active) return "off - passing nothing, Anthropic's limits apply";
    var capped = active.cachedTotalBytes < active.cachedEntryBytes * 2;
    return "on: main " + startup.mainMiB + " MiB, subagents " + startup.subagentMiB + " MiB, parse cache " +
      (active.cachedEntryBytes / MIB) + " MiB per session / " + (active.cachedTotalBytes / MIB) + " MiB total" +
      (capped ? " (total capped by the " + heapMiB() + " MiB V8 heap limit)" : "");
  }
  function flushLog() {
    if (typeof globalThis.__cdbDiag !== "function") return false;
    if (!announced) {
      announced = true;
      log("installed (main); " + PREF_KEY + "=" + (active ? "on" : "off") + " (source: " + startup.source +
        ")" + (active ? "" : " - Anthropic's limits untouched"));
      if (heapWarn) {
        log("WARNING: main + subagents = " + (startup.mainMiB + startup.subagentMiB) + " MiB is more than " +
          Math.round(HEAP_SHARE * 100) + "% of this process's " + heapMiB() + " MiB V8 heap limit - opening " +
          "a session that large may exhaust memory and crash the app; lower " + MAIN_KEY + " / " +
          SUBAGENT_KEY + " in " + JSONC_NAME);
      }
    }
    while (handedPending.length) {
      log("session manager #" + handedPending.shift() + " asked for limits -> " + summary());
    }
    return true;
  }
  function poll() {
    if (flushLog()) return;
    if (++tries < 60) setTimeout(poll, 500);
  }
  setTimeout(poll, 0);
})();
