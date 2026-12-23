;(function () {
  "use strict";
  // ── Quick write on Wayland (issue #394) ───────────────────────────────────
  // Upstream's Quick write (internal name sableOtter) talks to ONE native
  // object, @ant/claude-native, whose sableOtter* half is an X11 client, and
  // cannot serve a Wayland session. Where this module has a bridge for the
  // desktop (provides(): sway, Hyprland, KDE Plasma 6.6+) it supplies
  // that object instead (native()): the X11-bound calls go to one long-lived
  // bridge child, `<bridge> quick-write` (one JSON object per line, protocol
  // version 1); microphone, announcements and the screen-reader check stay
  // with claude-native. Embedded at the bundle head by
  // patches/linux/fix_quick_write_wayland.nim, which also routes upstream's
  // init gate, its Settings gate, its clipboard calls and its HUD window here.
  //
  // Every other Wayland desktop is upstream's: since v19.56994.1 it has a route of
  // its own (GNOME 46 to 50 and KDE, behind its rollout flag). There native()
  // gives null, and clipboard(), hudWindow() and keyHint() answer as on X11. The
  // choice is made once per run, in native(): never two routes at a time.
  //
  // X11 session: clipboard() is Electron's own object, hudWindow() is upstream's
  // own window with its own options, native() returns the real module, and no
  // process is ever spawned.
  //
  // Rules kept here:
  //  - nothing blocks the main process: every child call is async with a
  //    timeout, getActiveWindowHandle() only reads a cache;
  //  - unknown means refuse: a dead, hung, garbled or missing child gives
  //    `unreadable` probes, paste false, available() false, rejected clipboard
  //    calls (upstream then keeps the text on a card instead of claiming it was
  //    copied), never a made-up success;
  //  - a child that dies during a hold ends that hold (stray, then key up), or
  //    the microphone would stay open until upstream's two-minute limit;
  //  - window ids are translated (see toOuter), so an id of a dead child can
  //    never match a window of the next one;
  //  - no dictated text, clipboard content or window text in the log: lengths.
  if (process.platform !== "linux" || globalThis.__cdbQuickWrite) return;

  var _cp = require("child_process");
  var _fs = require("fs");
  var _path = require("path");

  // Milliseconds, except MAX_*. One line on purpose: the harness shortens it.
  var T = {READY: 5000, ANSWER: 3000, ACTIVATE: 10000, RESTORE: 6000, CLIPWAIT: 20000, BEAT: 2000, IDLE: 10000, SLOW: 6000, KEEP: 60000, REQUEST: 2000, PROBE: 1500, PASTE: 3000, SETUP: 120000, LINGER: 8000, YES_TTL: 300000, NO_TTL: 30000, BACKOFF: 500, STABLE: 60000, GRACE: 2000, KILL: 1000, MAX_FAILS: 4, MAX_TIMEOUTS: 3};
  var PROTO = 1;
  var MAX_LINE = 64 * 1024 * 1024; // a clipboard image comes as one base64 line
  var HUD_TITLE = "Claude Quick write";
  // true: the helper turns the desktop's accessibility flag on while it runs
  // (only where it was off, restored on its exit). Qt apps on KDE describe their
  // text fields to nobody without it.
  var AX_LEASE = true;
  // What upstream sees as window handles. Above every 32-bit handle Electron
  // can return, below 2^53.
  var HUD_HANDLE = 1099511627776;
  var BINS = {
    "kwin-portal-bridge": ["KWIN_PORTAL_BRIDGE_BIN", "__cuKwinBridgeBin", "managed", ["KDE Plasma"]],
    "wlroots-bridge": ["WLROOTS_BRIDGE_BIN", "__cuWlrootsBridgeBin", "managed", ["sway", "Hyprland"]],
    "gnome-portal-bridge": ["GNOME_PORTAL_BRIDGE_BIN", "__cuGnomeBridgeBin", "host", ["GNOME"]],
  };
  // The kinds of HUD (caps.hud) this build can show. "host", a window of the
  // app's own for GNOME, is not built yet; adding it here makes GNOME available.
  var HUDS = ["managed"];
  // Is sway served in this release? false refuses it like GNOME, before any process
  // starts. scripts/claude-desktop-launcher.sh has the same switch
  // (_diag_qw_sway) for --diagnose.
  var SWAY = true;
  // What claude-native does without X11: microphone and speech. Nothing else of
  // it is reachable on Wayland (see native()).
  var REAL = ["watchVoiceoverStart", "watchVoiceoverStop", "watchVoiceoverSubscribePcm", "sableOtterAnnounce", "sableOtterScreenReaderRunning"];
  var HOLD_KEYS = { talk: 1, card: 1, dictate: 1 };
  var SWALLOW_KEYS = { escape: 1, "return": 1, "ctrl-return": 1, tab: 1, pageup: 1, pagedown: 1 };
  var VERDICTS = { ready: 1, terminal: 1, secure: 1, own_process: 1, no_window: 1, unreadable: 1 };
  // The clipboard types saved and restored around a paste. Upstream builds an
  // Electron ClipboardItem from them; Electron 45.7.0 takes and writes all four.
  // Everything else that is on the clipboard (copied files, for one) is kept
  // here in the helper's own form: SAVED marks an item upstream holds as such a
  // copy, and writing that item sends the copy back whole (see fromItems).
  var SAVED = "application/x-cdb-quick-write-saved", MAX_SAVED = 4;
  var CLIP_TYPES = { "text/plain": 1, "text/html": 1, "text/rtf": 1, "image/png": 1 };

  // ── log ───────────────────────────────────────────────────────────────────
  // __cdbDiag exists only once upstream's "ready" handler runs; earlier lines
  // are queued (the pattern of js/window_controls_main.js).
  var queue = [];
  function emit(line) { try { (globalThis.__cdbDiag || function () {})(line); } catch (e) {} }
  function flush() { var q = queue; queue = null; for (var i = 0; q && i < q.length; i++) emit(q[i]); }
  // The one sanitiser: no path of the user's leaves this module, neither into the
  // log nor into status(). The home directory becomes ~, any other absolute path
  // its last part.
  function home() { return String(process.env.HOME || "").replace(/\/+$/, ""); }
  function clean(t) {
    t = String(t).replace(/file:\/\//g, "");
    if (home()) t = t.replace(new RegExp(home().replace(/[^\w\/]/g, "\\$&") + "(?![\\w-])", "g"), "~");
    return t.replace(/(?<![\w.~\/-])\/(?:[^\s"'`()\[\]{}<>:,;\/]+\/)*([^\s"'`()\[\]{}<>:,;\/]+)\/?/g, "$1");
  }
  // The same for the helper's caps, in depth. A setup step's `command` is there to
  // be pasted into a shell, where the last part of a path (or of a D-Bus object,
  // /KWin) is another command: only home becomes ~, and only where the shell
  // reads that back. A command that still names it is left out.
  function tidy(v, key) {
    if (typeof v === "string") {
      if (key !== "command" || !home()) return clean(v);
      v = v.split(/(\s+)/).map(function (w) { return w === home() || w.indexOf(home() + "/") === 0 ? "~" + w.slice(home().length) : w; }).join("");
      return v.indexOf(home()) < 0 ? v : undefined;
    }
    if (Array.isArray(v)) return v.map(function (x) { return tidy(x); });
    if (!v || typeof v !== "object") return v;
    return Object.fromEntries(Object.keys(v).map(function (k) { return [k, tidy(v[k], k)]; }).filter(function (e) { return e[1] !== undefined; }));
  }
  function log(m) {
    var line = "[quick-write] " + clean(m);
    if (queue && typeof globalThis.__cdbDiag !== "function") { queue.push(line); return; }
    flush();
    emit(line);
  }
  try { require("electron").app.whenReady().then(function () { setTimeout(flush, 0); }, function () {}); }
  catch (e) { setTimeout(flush, 0); }
  var said = {};
  function once(key, m) { if (!said[key]) { said[key] = 1; log(m); } }
  // A spawn error names the file: its code says enough.
  function codeOf(e) { return String(e && e.code || msgOf(e)); }
  function msgOf(e) { return String(e && e.message ? e.message : e).slice(0, 300); }

  var S = {
    ours: null, child: null, gen: 0, nextId: 0, ending: null, kids: [], waiters: [], lookers: [], capsWait: [], loanAt: 0,
    launching: false, started: false, cb: null, keys: null, swallow: null, held: null, strayed: false, locked: false,
    active: 0, activeHud: false, ids: new Map(), outer: new Map(), nextOuter: HUD_HANDLE,
    fails: 0, parked: false, could: false, retryAt: 0, retrying: null, known: null, adopt: null, inner: 0, restart: null, linger: null, hooks: false,
    yesAt: 0, noAt: 0, usable: null, fixable: false, reason: "", bound: [], beat: null, refused: {}, error: "", caps: null, desktop: "",
    setupWait: null, setupBusy: false, hud: null, placeHud: null, hudFocus: false, owner: 0, offAgain: false, clipTail: Promise.resolve(), copyError: null, electron: null, saved: new Map(), nextSaved: 0, copyPending: false, copyGen: 0, unsaved: false, lastClip: "",
  };
  // `parked`: the helper kept failing and was given up. Quick write is still
  // turned on in Settings, but nothing runs and nothing is activated until the user
  // turns it off and on again there (or uses the panel's "Check again" or a step).
  function on() { return S.started && !S.parked; }
  function unpark() { if (S.parked) { S.parked = false; S.fails = 0; } }
  function timer(fn, ms) { var t = setTimeout(fn, ms); if (t.unref) t.unref(); return t; }

  // ── session and backend ───────────────────────────────────────────────────
  // Upstream's own predicate, so both sides always agree on the session.
  function isWayland() {
    var t = process.env.XDG_SESSION_TYPE;
    return t ? t === "wayland" : !!process.env.WAYLAND_DISPLAY;
  }
  // The bridge of the HOST session (where the user types), from what the
  // Computer Use preamble already resolved and test-ran. A Computer Use
  // background display does not move Quick write; the preamble skips the KDE
  // bridge then, so that one case resolves the file here.
  // -> {name, bin, why}; bin "" = no backend, why says it in plain words.
  // CDB_QUICK_WRITE_WAYLAND=0 is the way back to what upstream does by itself.
  function switchedOff() { return process.env.CDB_QUICK_WRITE_WAYLAND === "0"; }
  function backend() {
    if (switchedOff()) return { name: "", bin: "", why: "switched off by CDB_QUICK_WRITE_WAYLAND" };
    var env = process.env, decision = globalThis.__cdbCuDecision, name = "";
    var desk = String(env.XDG_CURRENT_DESKTOP || "").toLowerCase();
    if (globalThis.__cuKwinBridgeBin) name = "kwin-portal-bridge";
    else if (env.SWAYSOCK && !SWAY) return { name: "", bin: "", why: "Quick write is not available on sway yet: a fault in sway can end the session when its configuration is reloaded while a Quick write key is held" };
    else if (env.SWAYSOCK || env.HYPRLAND_INSTANCE_SIGNATURE) name = "wlroots-bridge";
    // Its released versions cannot tell anybody that a key is released.
    else if (env.NIRI_SOCKET) return { name: "", bin: "", why: "Quick write does not support niri yet" };
    else if (desk.indexOf("kde") >= 0) name = "kwin-portal-bridge";
    else if (desk.indexOf("gnome") >= 0) name = "gnome-portal-bridge";
    else return { name: "", bin: "", why: "Quick write has no support for this Wayland desktop" + (desk ? " (" + desk + ")" : "") };
    // No helper is started for it: a step of the user's could not help either.
    if (HUDS.indexOf(BINS[name][2]) < 0) return { name: name, bin: "", why: "Claude Desktop Extra adds no Quick write helper on " + BINS[name][3][0] };
    var bin = globalThis[BINS[name][1]];
    if (bin) return { name: name, bin: bin, why: "" };
    var fail = globalThis.__cuBridgeFail && globalThis.__cuBridgeFail[name];
    // The bundled KDE helper needs a system loader NixOS does not have.
    if (name === "kwin-portal-bridge" && (fail || !resolveBin(name, BINS[name][0])) && _fs.existsSync("/etc/NIXOS"))
      return { name: name, bin: "", why: "Quick write on KDE Plasma does not work on NixOS: the helper it needs, " + name + ", cannot run there" };
    if (fail) return { name: name, bin: "", why: name + " cannot run (" + fail.cause + ")" };
    bin = resolveBin(name, BINS[name][0]);
    if (!bin) return { name: name, bin: "", why: name + " not found" };
    // There, it runs, and the preamble still did not take it: KWin is too old.
    if (name === "kwin-portal-bridge" && decision && !decision.target && !env.CLAUDE_CU_MODE)
      return { name: name, bin: "", why: "Quick write needs KDE Plasma 6.6 or newer" };
    return { name: name, bin: bin, why: "" };
  }
  // The override when executable, else the bundled file (the preamble's rule).
  function resolveBin(name, envVar) {
    var list = [process.env[envVar], typeof process.resourcesPath === "string" && process.resourcesPath ? _path.join(process.resourcesPath, name) : ""];
    for (var i = 0; i < list.length; i++) {
      if (!list[i]) continue;
      try { _fs.accessSync(list[i], _fs.constants.X_OK); return list[i]; } catch (e) {}
    }
    return "";
  }
  // The capabilities Quick write cannot start without -> why it stays off.
  // caps.paste is not one: without the desktop's permission to type, or while it
  // is unknown or pending, probe() calls the field unreadable, and upstream then
  // copies a dictation instead of typing it.
  var NEEDS = [
    ["keys", function (c) { return c.keys === "modifier" || c.keys === "chord"; }, "this desktop cannot report a held key"],
    ["window", function (c) { return c.window === true; }, "this desktop does not tell which window is active"],
    ["clipboard", function (c) { return c.clipboard === true; }, "this desktop gives no clipboard access to a background program"],
    // The HUD would take the keyboard focus from the app the text is meant for.
    ["hud", function (c) { return HUDS.indexOf(c.hud) >= 0; }, "on this desktop the Quick write window would take the keyboard away from the app you are typing in"],
  ];
  function missing(caps) { return NEEDS.filter(function (n) { return !n[1](caps); }); }
  function unusable(caps) { var m = missing(caps); return m.length ? m[0][2] : ""; }
  // Not usable now, but the user can change that from Settings: an open step of
  // the helper names (`for`) every missing capability, and nothing this build
  // lacks stands in the way. A helper that is `unavailable` does not say what is
  // missing: there one step for any of them has to do.
  function fixable(caps, whole) {
    if (caps.hud !== undefined && caps.hud !== "none" && HUDS.indexOf(caps.hud) < 0) return false;
    var covered = {};
    (Array.isArray(caps.setup) ? caps.setup : []).forEach(function (s) { (s && Array.isArray(s.for) ? s.for : []).forEach(function (f) { covered[f] = 1; }); });
    function has(n) { return covered[n[0]] === 1; }
    return whole ? missing(caps).every(has) : NEEDS.some(has);
  }
  // Remember an obstacle. A fixable one still counts as "available": upstream
  // leaves its whole Quick write section out otherwise, and the step with it.
  function blocked(c, why) {
    S.reason = why; S.usable = false;
    S.fixable = fixable(S.caps || {}, !c.unavailable);
    S.yesAt = S.fixable ? Date.now() : 0; S.noAt = S.fixable ? 0 : Date.now();
  }
  function works() { S.usable = true; S.could = true; S.fixable = false; S.yesAt = Date.now(); S.noAt = 0; if (!S.parked) S.reason = ""; }
  function appId() {
    // The app_id Electron gives our windows (js/profile_app_identity.js).
    var d = process.env.CHROME_DESKTOP;
    return typeof d === "string" && /^[A-Za-z0-9._-]+\.desktop$/.test(d) ? d.slice(0, -8) : "com.anthropic.Claude";
  }

  // ── child lifecycle ───────────────────────────────────────────────────────
  function hooks() {
    if (S.hooks) return;
    S.hooks = true;
    // Quit closes stdin and does not wait: the child (its own process group)
    // removes its binds and rules and ends, also when this process has. A dying
    // app closes stdin too. One that hangs would stay for good, so somebody has to
    // look after this process is gone.
    try { require("electron").app.on("will-quit", function () { S.started = false; end("app quit"); reap(); }); } catch (e) {}
  }
  // Every helper that is still there GRACE + KILL after the quit is killed, by a
  // small shell of its own; the pid must still be a quick-write helper.
  function reap() {
    var pids = S.kids.map(function (c) { return c.proc.pid; }).filter(Boolean);
    if (!pids.length) return;
    try {
      _cp.spawn("/bin/sh", ["-c", 'n=$1; shift; while [ "$n" -gt 0 ]; do a=; for p; do [ -e "/proc/$p" ] && a=1; done; [ -n "$a" ] || exit 0; sleep 0.2 || sleep 1; n=$((n-1)); done; ' +
        'for p; do case "$(tr "\\0" " " <"/proc/$p/cmdline")" in *" quick-write "*) kill -9 "$p";; esac; done', "quick-write-end", String(Math.ceil((T.GRACE + T.KILL) / 200))].concat(pids.map(String)),
      { stdio: "ignore", detached: true }).on("error", function () {}).unref();
    } catch (e) {}
  }
  function wake(ok) { var w = S.waiters; S.waiters = []; w.forEach(function (f) { f(ok); }); lookDone(); }
  function lookDone() { var w = S.lookers; S.lookers = []; w.forEach(function (f) { f(); }); }
  // A helper that has said what this desktop can do, or none (then S.usable and
  // S.fixable have the answer as well as it is known). Never turns anything on.
  function looked(ms) {
    if (S.child && S.child.greeted) return Promise.resolve();
    return new Promise(function (resolve) {
      var t = timer(function () { fin(); }, ms);
      function fin() { clearTimeout(t); S.lookers = S.lookers.filter(function (w) { return w !== fin; }); resolve(); }
      S.lookers.push(fin);
      launch();
    });
  }
  // A child that is ready (activated, keys and HUD rules in place), or null once it is certain (or `ms` have passed)
  // that there will be none.
  function ready(ms) {
    if (S.child && S.child.ready) return Promise.resolve(S.child);
    if (!on() || (S.child && S.child.limited)) return Promise.resolve(null);
    return new Promise(function (resolve) {
      var t = timer(function () { fin(); }, ms);
      function fin() {
        clearTimeout(t);
        S.waiters = S.waiters.filter(function (w) { return w !== fin; });
        resolve(S.child && S.child.ready ? S.child : null);
      }
      S.waiters.push(fin);
      launch();
    });
  }
  function launch() {
    if (S.child || S.restart || S.launching) return;
    var b = backend();
    if (!b.bin) { S.reason = b.why; once("why:" + b.why, "no backend: " + b.why); wake(false); return; }
    hooks();
    S.launching = true;
    // Two children would fight over the same binds, and the old one may still have
    // a paste to do: it must be gone (killed at the latest) before the next one.
    Promise.race([S.ending || Promise.resolve(), new Promise(function (r) { timer(r, T.GRACE + T.KILL + 1000); })]).then(function () {
      S.launching = false;
      if (!S.child) spawn(b);
    });
  }
  function spawn(b) {
    var proc, args = ["quick-write", "--own-pid", String(process.pid), "--hud-title", HUD_TITLE, "--app-id", appId()];
    if (AX_LEASE) args.push("--ax-lease");
    if (b.name === "kwin-portal-bridge") {
      // The KDE helper listens for the hold keys through x11-bridge.
      var x11 = resolveBin("x11-bridge", "X11_BRIDGE_BIN");
      if (x11) args.push("--x11-bridge", x11);
      else once("nox11", "x11-bridge not found; the KDE helper has no key watcher to start");
    }
    var c = { gen: ++S.gen, name: b.name, greeted: false, busy: null, pasting: false, active: false, limited: false, ready: false, ended: false, stopping: false, unavailable: "", pending: new Map(), timeouts: 0, heard: Date.now(), at: Date.now(), err: "", proc: null };
    try { proc = _cp.spawn(b.bin, args, { stdio: ["pipe", "pipe", "pipe"], env: process.env, detached: true }); }
    catch (e) { S.child = c; onEnd(c, "could not start: " + codeOf(e)); return; }
    c.proc = proc;
    c.exited = new Promise(function (r) { c.onExit = r; });
    S.child = c; S.kids.push(c);
    S.ids.clear(); S.outer.clear();
    log(b.name + " quick-write started (pid " + proc.pid + ")");
    // Whole lines only; a string per chunk, joined once (large images).
    var parts = [], size = 0;
    proc.stdout.setEncoding("utf8");
    proc.stdout.on("data", function (d) {
      var from = 0, i;
      while ((i = d.indexOf("\n", from)) >= 0) {
        parts.push(d.slice(from, i)); from = i + 1;
        var line = parts.join("").trim(); parts = []; size = 0;
        if (line) onLine(c, line);
      }
      if (from < d.length) { parts.push(d.slice(from)); size += d.length - from; }
      if (size > MAX_LINE) { parts = []; size = 0; broken(c, "wrote an over-long line"); }
    });
    proc.stderr.setEncoding("utf8");
    proc.stderr.on("data", function (d) { c.err = (c.err + d).slice(-2048); });
    [proc.stdin, proc.stdout, proc.stderr].forEach(function (s) { s.on("error", function () {}); });
    proc.on("error", function (e) { gone(c); onEnd(c, "could not run: " + codeOf(e)); });
    proc.on("exit", function (code, sig) { gone(c); onEnd(c, sig ? "signal " + sig : "exit " + code); });
    c.readyTimer = timer(function () { if (!c.ready) broken(c, "sent no ready line within " + T.READY + " ms"); }, T.READY);
  }
  function gone(c) {
    S.kids = S.kids.filter(function (k) { return k !== c; });
    if (c.onExit) c.onExit();
  }
  // Orderly end: quit and stdin EOF. A signal only when that does not work: what
  // a killed child took (Enter, Escape and Tab under an open card, for one) is
  // given back later, by its guard process or by the next child.
  function end(why) {
    clearTimeout(S.linger); S.linger = null;
    clearTimeout(S.restart); S.restart = null;
    var c = S.child;
    if (!c || c.stopping) return;
    log(c.name + " quick-write stopping (" + why + ")");
    stopProc(c, why === "app quit");
    onEnd(c, why);
  }
  function stopProc(c, quitting) {
    c.stopping = true;
    S.ending = c.exited;
    try { c.proc.stdin.end(JSON.stringify({ id: ++S.nextId, op: "quit" }) + "\n"); } catch (e) {}
    if (quitting) return;
    var t = timer(function () {
      log(c.name + " still running " + T.GRACE + " ms after its stdin closed; SIGTERM");
      try { c.proc.kill("SIGTERM"); } catch (e) {}
      t = timer(function () { log(c.name + " ignored SIGTERM; SIGKILL"); try { c.proc.kill("SIGKILL"); } catch (e) {} }, T.KILL);
    }, T.GRACE);
    c.exited.then(function () { clearTimeout(t); });
  }
  // The child broke the protocol or hangs: stop it (`now`: at once, somebody waits
  // for the next one) and count a failure.
  function broken(c, why, now) {
    if (c.ended) return;
    log(c.name + " quick-write " + why);
    stopProc(c);
    // A paste it was asked for and did not answer may still come. To upstream it
    // did not happen, so it must not: no time to clean up. What the helper took
    // (keys, rules) its guard process or the next helper gives back.
    if (now || c.pasting) { try { c.proc.kill("SIGKILL"); } catch (e) {} }
    onEnd(c, why);
  }
  // The child is no longer ours to talk to (it exited, or was told to).
  function onEnd(c, why) {
    if (c.ended) return;
    c.ended = true;
    clearTimeout(c.readyTimer);
    var asked = why === "app quit" || why === "not needed";
    c.pending.forEach(function (p) { p.fail("the Quick write helper ended", true); });
    c.pending.clear();
    if (S.child !== c) return;
    // A card may be up: its window is to be known again to the next child.
    if (cardUp() && S.known) S.adopt = S.known;
    S.child = null; capsMoved(); if (S.setupWait) S.setupWait(null); S.bound = []; S.active = 0; S.activeHud = false; S.locked = false;
    endHold();
    if (c.unavailable) { blocked(c, c.unavailable); wake(false); return; }
    if (!on()) S.saved.clear();
    if (asked) { wake(false); return; }
    S.yesAt = 0; S.fixable = false; S.usable = null;
    var tail = c.err.trim() ? ": " + c.err.trim().split("\n").pop().slice(0, 200) : "";
    if (!on()) {
      var ended = c.name + " ended (" + why + ")";
      if (!S.parked) S.reason = ended;
      S.noAt = Date.now(); log(ended + tail); wake(false);
      return;
    }
    if (c.ready && Date.now() - c.at >= T.STABLE) S.fails = 0;
    S.fails++;
    if (S.fails >= T.MAX_FAILS) {
      S.parked = true; S.noAt = 0; S.reason = c.name + " failed " + S.fails + " times (" + why + ")";
      log(S.reason + tail + "; Quick write is off until Dictate anywhere is turned off and on again in Settings, or Claude restarts");
      wake(false);
      return;
    }
    var ms = T.BACKOFF * Math.pow(4, S.fails - 1);
    log(c.name + " ended (" + why + ")" + tail + "; starting it again in " + ms + " ms");
    S.restart = timer(function () { S.restart = null; launch(); }, ms);
  }
  // Not started (Settings only asked, or Quick write was turned off): keep the
  // child a little, a clipboard restore may still be running.
  function lingerThenEnd() {
    clearTimeout(S.linger);
    S.linger = timer(function () { S.linger = null; if (S.setupBusy) lingerThenEnd(); else if (!on()) end("not needed"); }, T.LINGER);
  }

  // ── protocol ──────────────────────────────────────────────────────────────
  function onLine(c, line) {
    if (c.ended) return;
    c.heard = Date.now(); c.timeouts = 0; // late or not, it is alive
    var o = null;
    try { o = JSON.parse(line); } catch (e) {}
    // Never the line itself: it can be a cut-off clipboard answer.
    if (!o || typeof o !== "object") { broken(c, "wrote an unreadable line (" + line.length + " characters)"); return; }
    if (o.id !== undefined) {
      var p = c.pending.get(o.id);
      if (!p) return; // answered after its timeout
      if (o.ok === true) p.done(o.result); else p.fail(String(o.error || "no reason given").slice(0, 500), false, true);
      return;
    }
    if (!c.greeted) { hello(c, o); return; }
    switch (o.ev) {
      case "hold": onHold(o); break;
      case "stray": stray(); break;
      case "caps":
        // The user answered a dialog, changed a setting, the key watcher died or
        // came back. The same caps again change nothing (and cannot loop).
        if (JSON.stringify(o.caps) === JSON.stringify(S.caps)) break;
        try { freshCaps(c, o); } catch (e) { once("badcaps", "caps event without caps ignored"); }
        break;
      case "swallowed":
        // On X11 an Escape during a hold is a stray first and swallowed second.
        // KDE's helper reports only the second.
        if (o.vk === "escape" && o.down === true) stray();
        if (SWALLOW_KEYS[o.vk] === 1 && typeof o.down === "boolean") send({ kind: "swallowed", vk: o.vk, down: o.down });
        break;
      case "active":
        S.activeHud = o.hud === true;
        // The HUD's own id stays here: upstream would take it for another window.
        S.inner = S.activeHud ? 0 : o.hwnd;
        if (S.adopt && S.inner) adopt(c); else S.active = toOuter(S.inner);
        break;
      case "locked":
        if (S.locked === (o.locked === true)) break;
        S.locked = !S.locked;
        log("session " + (S.locked ? "locked" : "unlocked"));
        // Upstream drops everything on a lock, untyped text included. Told first:
        // the stray that ends a held key can send a spoken request instead.
        if (S.locked) { send({ kind: "screen-locked" }); endHold(); }
        break;
      case "error": S.error = clean(o.msg || "").slice(0, 500); log(c.name + " reports: " + S.error); break;
      default: once("ev:" + String(o.ev).slice(0, 40), "unknown event from " + c.name + " ignored (" + String(o.ev).slice(0, 40) + ")");
    }
  }
  // The sentences for the user (setup, notes) are for status(), not the log.
  function capsLine(caps) {
    return JSON.stringify(caps, function (k, v) { return Array.isArray(v) ? v.length : v; }).slice(0, 400);
  }
  function hello(c, o) {
    c.greeted = true;
    if (o.ev === "unavailable") {
      c.unavailable = clean(o.reason || "no reason given").slice(0, 2000);
      S.caps = { setup: Array.isArray(o.setup) ? o.setup : [], notes: [] };
      log(c.name + " cannot serve this desktop: " + c.unavailable + ", " + S.caps.setup.length + " setup step(s)");
      stopProc(c); onEnd(c, "unavailable");
      return;
    }
    if (o.ev !== "ready") { broken(c, "did not start with a ready line"); return; }
    if (o.proto !== PROTO) {
      S.caps = null;
      c.unavailable = c.name + " speaks another protocol version (" + String(o.proto).slice(0, 20) + ")";
      log("Quick write stays off: " + c.unavailable);
      stopProc(c); onEnd(c, "unavailable");
      return;
    }
    clearTimeout(c.readyTimer);
    S.desktop = String(o.desktop || "").slice(0, 40);
    log(c.name + " ready on " + S.desktop);
    freshCaps(c, { caps: o.caps && typeof o.caps === "object" ? o.caps : {} });
  }
  // The child's caps, from its greeting, a `caps` event, activate, recheck or
  // setup-run: {caps, keys?}.
  function freshCaps(c, r) {
    if (!r || !r.caps || typeof r.caps !== "object" || Array.isArray(r.caps)) throw new Error("unexpected answer");
    if (c.ended) return null;
    S.caps = r.caps;
    log("caps: " + capsLine(r.caps));
    capsMoved();
    if (r.keys) keysAre(r.keys);
    // The helper bound what it could now; ask only when it left a key open.
    if (c.ready && on() && !unusable(r.caps) && (!r.keys || !keysSettled())) sendKeys();
    return settle(c);
  }
  // Take the child one step further to where it should be, then look again.
  //   passive   it has only looked; that is all Settings asks for. Nothing on the
  //             desktop is touched: no accessibility flag, no dialog, no binds.
  //   active    Quick write is on (or a setup step runs, which needs it).
  //   ready     ... and the HUD rules are in place, the keys may be armed.
  //   limited   something Quick write needs is missing; it stays to say when that
  //             changes.
  // Returns a promise while steps are pending.
  function settle(c) {
    if (c.ended || c.unavailable) return null;
    if (c.busy) return c.busy; // looks again when through
    var wanted = on() || S.setupBusy;
    if (wanted && !c.active) return step(c, { op: "activate" }, T.ACTIVATE, function (r) {
      c.active = true;
      if (!r || !r.caps || typeof r.caps !== "object" || Array.isArray(r.caps)) throw new Error("unexpected answer");
      S.caps = r.caps;
      log("active: " + capsLine(r.caps));
      if (r.keys) keysAre(r.keys);
    });
    if (!wanted && c.active) {
      // Turned off right after a paste: the user's clipboard is still to be put
      // back, and only an active helper can. No key is armed any more.
      var left = S.loanAt + T.RESTORE - Date.now();
      if (left > 0 && c.ready) { timer(function () { settle(c); }, left); return null; }
      c.ready = c.limited = false; S.bound = []; S.active = 0; S.activeHud = false;
      return step(c, { op: "deactivate" }, T.ACTIVATE, function () { c.active = false; S.saved.clear(); });
    }
    var why = unusable(S.caps);
    if (why) limit(c, why);
    else {
      c.limited = false;
      // The rules for the HUD window come first and the hold keys only after
      // them; hudWindow() does not show the window without a ready helper.
      if (c.active && !c.ready) return step(c, { op: "hud", action: "prepare" }, T.REQUEST, function () {
        if (unusable(S.caps)) return;
        c.ready = true;
        pulse(c);
        // The HUD may be on the screen already, or wait for this helper.
        if (hudAlive()) S.placeHud();
        if (on()) { sendKeys(); if (S.swallow) tell({ op: "swallow", keys: S.swallow }); }
      });
      works();
      if (c.ready) wake(true);
    }
    if (!on()) lingerThenEnd();
    lookDone();
    if (S.setupWait && c.active) S.setupWait(c);
    return null;
  }
  function step(c, req, ms, done) {
    return c.busy = ask(c, req, ms).then(function (r) { c.busy = null; if (!c.ended) { done(r); return settle(c); } })
      .catch(function (e) { c.busy = null; broken(c, "failed at " + req.op + (req.action ? " " + req.action : "") + " (" + e.message + ")"); });
  }
  function limit(c, why) {
    var keysOnly = missing(S.caps).every(function (n) { return n[0] === "keys"; });
    // It could before: a bind the desktop refused once, not a desktop without keys.
    if (keysOnly && S.could) why = "the Quick write keys cannot be set right now";
    if (S.reason !== why || !c.limited) log("Quick write stays off: " + why);
    if (c.ready) {
      tell({ op: "swallow-off" });
      // With only the keys gone none is armed, and the helper has to remember which
      // ones to try again.
      if (!keysOnly) tell({ op: "set-keys", talk: "off", card: "off", dictate: "off" });
    }
    c.ready = false; c.limited = true;
    blocked(c, why); S.bound = []; S.active = 0;
    endHold();
    wake(false);
  }
  // One request to this child. Rejects on an error answer, the timeout or the
  // child's end (e.ended).
  function ask(c, req, ms) {
    return new Promise(function (resolve, reject) {
      var id = ++S.nextId, t;
      function fin() { clearTimeout(t); c.pending.delete(id); }
      c.pending.set(id, {
        done: function (r) { fin(); resolve(r); },
        fail: function (m, ended, refused, timeout) { fin(); var e = new Error(m); e.ended = ended === true; e.refused = refused === true; e.timeout = timeout === true; reject(e); },
      });
      t = timer(function () {
        c.pending.get(id).fail("no answer to " + req.op + " within " + ms + " ms", false, false, true);
        if (c.ready && ++c.timeouts >= T.MAX_TIMEOUTS && !patient(c)) broken(c, "left " + c.timeouts + " requests in a row unanswered");
      }, ms);
      if (c.ended) { c.pending.get(id).fail("the Quick write helper ended", true); return; }
      try { c.proc.stdin.write(JSON.stringify(Object.assign({ id: id }, req)) + "\n"); } catch (e) { c.pending.get(id).fail(msgOf(e), true); }
    });
  }
  function cardUp() { return hudAlive() && S.hud.isVisible(); }
  // On a slow machine drawing a card can hold up the desktop, and with it the
  // helper, for seconds. While one is up it is given SLOW ms of silence.
  function patient(c) { return cardUp() && Date.now() - c.heard < T.SLOW; }
  // The same, starting (or waiting for) a child first. `ms` covers both.
  // `wait` is for the readiness alone instead.
  function request(req, ms, wait) {
    ms = ms || T.REQUEST;
    var c = S.child, from = Date.now();
    if (c && c.ready) return ask(c, req, ms);
    return ready(wait || ms).then(function (k) {
      if (!k) { var e = new Error(S.reason || "the Quick write helper is not running"); e.ended = e.none = true; throw e; }
      return ask(k, req, wait ? ms : Math.max(1, ms - (Date.now() - from)));
    });
  }
  // For requests that name a window: only to the child that named it.
  function direct(req, ms) {
    var c = S.child;
    return c && c.ready ? ask(c, req, ms || T.REQUEST) : Promise.reject(new Error("the Quick write helper is not running"));
  }
  // Fire and forget, only to a child that is there: state that must hold in the
  // next child too (keys, swallowed keys) is replayed by hello().
  function tell(req) {
    var c = S.child;
    if (!c || !c.ready) return;
    ask(c, req, T.REQUEST).catch(function (e) { once("tell:" + req.op + ":" + e.message, req.op + " failed: " + e.message); });
  }

  // ── events to upstream ────────────────────────────────────────────────────
  function send(ev) {
    if (!S.started || typeof S.cb !== "function") return;
    try { S.cb(ev); } catch (e) { log("upstream's event handler threw: " + msgOf(e)); }
  }
  function stray() {
    if (!S.held || S.strayed) return;
    S.strayed = true;
    send({ kind: "stray" });
  }
  function onHold(o) {
    if (!S.child || !S.child.ready) return;
    if (HOLD_KEYS[o.key] !== 1 || typeof o.down !== "boolean" || !S.started) return;
    if (o.down) {
      if (S.locked) { log("hold " + o.key + " ignored: the screen is locked"); return; }
      if (S.held === o.key) return;
      if (S.held) endHold();
      S.held = o.key; S.strayed = false;
      pulse(S.child);
    } else if (S.held !== o.key) return;
    else { S.held = null; pulse(S.child); }
    log("hold " + o.key + (o.down ? " down" : " up"));
    send({ kind: "hold", key: o.key, down: o.down });
  }
  // Signs of life. The helper is told again what upstream last told it about the
  // keys to take: harmless to repeat, and with none taken (always, unless a card
  // is up) it costs a line each way and no request to the desktop.
  // While a key is held the microphone is open, and only the helper can say that
  // it is not any more: every BEAT ms, and the first silence of that length ends
  // the hold and the helper. Otherwise every IDLE ms, so that a frozen helper is
  // replaced before the next hold; it may then be silent for SLOW ms.
  function pulse(c) {
    clearTimeout(S.beat);
    S.beat = timer(function () {
      if (S.child !== c || !c.ready) return;
      var held = !!S.held, sent = Date.now();
      ask(c, S.swallow ? { op: "swallow", keys: S.swallow } : { op: "swallow-off" }, held ? T.BEAT : T.SLOW).then(function () {}, function (e) { return e.timeout && c.heard < sent; }).then(function (frozen) {
        if (S.child !== c) return;
        if (frozen) broken(c, "stopped answering" + (held ? " during a hold" : "")); else pulse(c);
      });
    }, S.held ? T.BEAT : T.IDLE);
  }
  // End a hold whose key-up will never come: cancelled, not finished.
  function endHold() {
    var key = S.held;
    if (!key) return;
    log("hold " + key + " cancelled");
    stray();
    S.held = null;
    if (S.child && S.child.ready) pulse(S.child);
    send({ kind: "hold", key: key, down: false });
  }

  // ── window ids ────────────────────────────────────────────────────────────
  // The child's ids are only unique within one child run. Upstream gets ids of
  // ours, never reused and never equal to a handle Electron hands out; an id
  // from an earlier child has no inner id any more and is refused.
  function toOuter(n) {
    if (!Number.isSafeInteger(n) || n <= 0) return 0;
    var v = S.ids.get(n);
    if (!v) { v = ++S.nextOuter; S.ids.set(n, v); S.outer.set(v, n); }
    return v;
  }
  // A card outlives its helper, and upstream closes a card whose window it cannot
  // find any more. So one window gets its number back from the next helper: the one
  // whose app process and very field upstream's last look at it named.
  function same(r) {
    var a = S.adopt;
    if (!a || !r || r.pid !== a.pid || r.bundleId !== a.bundleId || r.elementId !== a.elementId || !Number.isSafeInteger(r.hwnd) || r.hwnd <= 0) return;
    S.adopt = null;
    S.ids.set(r.hwnd, a.hwnd); S.outer.set(a.hwnd, r.hwnd);
  }
  function adopt(c) {
    S.active = 0; // unknown until it is looked at
    ask(c, { op: "probe" }, T.PROBE).then(same, function () {}).then(function () { if (S.child === c && !S.activeHud) S.active = toOuter(S.inner); });
  }
  function toInner(h) { return S.outer.get(Number(h)) || 0; }
  // Electron's own word that one of Claude's windows (not the HUD) has the focus:
  // not every desktop shows our windows to the helper. Its handle, below the HUD's.
  function ownFocused() {
    try {
      var w = require("electron").BrowserWindow.getFocusedWindow();
      return w && w !== S.hud && !w.isDestroyed() ? w : null;
    } catch (e) { return null; }
  }
  function ownHandle(w) { return HUD_HANDLE - 1 - w.id; }
  function hudAlive() { return !!S.hud && !S.hud.isDestroyed(); }

  // Keys upstream wanted off that may still be on: said by the child, which goes
  // on trying. Asked again with the next swallow, at the latest upstream's 10 s
  // repeat.
  function swallowOff() {
    var c = S.child;
    S.offAgain = false;
    if (!c || !c.ready) return;
    ask(c, { op: "swallow-off" }, T.REQUEST).catch(function (e) {
      if (S.child === c) S.offAgain = true;
      once("off:" + e.message, "swallow-off failed: " + e.message + "; tried again with the next swallow");
    });
  }

  // ── the native object ─────────────────────────────────────────────────────
  // {bound: [role], refused: {role: sentence}} of set-keys and recheck.
  function keysAre(r) {
    var refused = r && r.refused && typeof r.refused === "object" ? r.refused : {};
    S.bound = r && Array.isArray(r.bound) ? r.bound.filter(function (role) { return HOLD_KEYS[role] === 1; }) : [];
    S.refused = {};
    Object.keys(HOLD_KEYS).forEach(function (role) { if (typeof refused[role] === "string") S.refused[role] = clean(refused[role]).slice(0, 500); });
  }
  // Every role upstream wants a key for is either bound or refused.
  function keysSettled() {
    return !S.keys || ["talk", "card", "dictate"].every(function (role, i) { return S.keys[i] === "off" || S.bound.indexOf(role) >= 0 || role in S.refused; });
  }
  function keysOp() { return { op: "set-keys", talk: S.keys[0], card: S.keys[1], dictate: S.keys[2] }; }
  function sendKeys() {
    var k = S.keys, c = S.child;
    if (!k || !c || !c.ready) return;
    return ask(c, keysOp(), T.REQUEST).then(function (r) {
      keysAre(r);
      once("keys:" + k.join() + JSON.stringify(r), "keys talk=" + k[0] + " card=" + k[1] + " dictate=" + k[2] + " -> bound " + JSON.stringify(r && r.bound) + Object.keys(S.refused).map(function (role) { return ", refused " + role + ": " + S.refused[role]; }).join(""));
    }, function (e) { log("set-keys failed: " + e.message); });
  }
  function rectOf(r) {
    return r && typeof r === "object" && [r.x, r.y, r.width, r.height].every(Number.isFinite) ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
  }
  function str(v) { return typeof v === "string" ? v : ""; }
  // The child's probe -> upstream's. Everything upstream reads without a guard
  // is filled in, and `ready` must be proven.
  function toProbe(r) {
    r = r && typeof r === "object" ? r : {};
    same(r);
    var p = {
      verdict: VERDICTS[r.verdict] === 1 ? r.verdict : "unreadable",
      hwnd: toOuter(r.hwnd), pid: Number.isSafeInteger(r.pid) ? r.pid : 0,
      exe: str(r.exe), bundleId: str(r.bundleId), appName: str(r.appName), elementId: str(r.elementId),
      takesText: r.takesText === true, window: rectOf(r.window),
    };
    if (typeof r.selection === "string") p.selection = r.selection;
    if (typeof r.listedId === "string") p.listedId = r.listedId;
    if (rectOf(r.caret)) p.caret = rectOf(r.caret);
    ["needsLeadingSpace", "notYet", "ordinaryWindow"].forEach(function (k) { if (typeof r[k] === "boolean") p[k] = r[k]; });
    var own = S.locked ? null : ownFocused();
    if (own) {
      var h = ownHandle(own);
      if (p.pid === process.pid && p.hwnd) S.outer.set(h, r.hwnd); // so the helper can focus it
      else p.window = null;
      p.pid = process.pid; p.hwnd = h; p.elementId = ""; p.takesText = false;
      delete p.selection; delete p.caret;
    }
    if (p.pid === process.pid) p.verdict = "own_process";
    // Upstream keeps out of terminals, password managers and the user's excluded
    // apps by these two names alone: an app without a name is not typed into.
    var named = p.exe.trim() || p.bundleId.split(":").some(function (part) { return part.trim(); });
    if (p.verdict === "ready" && (!p.hwnd || !p.pid || !p.elementId || !named)) p.verdict = "unreadable";
    if (p.verdict === "ready") { S.known = { hwnd: p.hwnd, pid: p.pid, bundleId: p.bundleId, elementId: p.elementId }; S.adopt = null; }
    return p;
  }
  // Can this helper press the keys of a paste? caps.paste says so; only
  // wlroots-bridge leaves it out, because nobody has to allow it there.
  function pasteState(c) {
    if (!c || !c.ready || S.child !== c || S.locked) return "off";
    var p = S.caps ? S.caps.paste : undefined;
    return p === undefined && c.name === "wlroots-bridge" ? "ready" : String(p);
  }
  function capsMoved() { var w = S.capsWait; S.capsWait = []; w.forEach(function (f) { f(); }); }
  // Its state once it is no longer "starting", or when `ms` have passed.
  function pasteSettled(c, ms) {
    var end = Date.now() + ms;
    if (pasteState(c) !== "starting" || ms <= 0) return Promise.resolve(pasteState(c));
    return new Promise(function (resolve) {
      var t = timer(resolve, ms);
      S.capsWait.push(function () { clearTimeout(t); resolve(); });
    }).then(function () { return pasteSettled(c, end - Date.now()); });
  }
  function probe() {
    var from = Date.now();
    if (S.locked) { log("probe refused: the screen is locked"); return Promise.resolve(toProbe(null)); }
    return request({ op: "probe" }, T.PROBE).then(toProbe, function (e) {
      log("probe failed, treated as unreadable: " + e.message);
      return null;
    }).then(function (p) {
      if (!p || p.verdict !== "ready") return p;
      return pasteSettled(S.child, from + T.PROBE - Date.now()).then(function (state) {
        if (state !== "ready") { p.verdict = "unreadable"; log("the field is fine, but pasting is not possible (" + state + "): copy instead"); }
        return p;
      });
    }).then(function (p) {
      if (!p) return toProbe(null);
      log("probe " + p.verdict + " exe=" + p.exe.split("/").pop() + " app=" + p.bundleId + " text=" + p.takesText + " selection=" + (p.selection || "").length + " chars, " + (Date.now() - from) + " ms");
      return p;
    });
  }
  function paste(h) {
    var n = toInner(h);
    if (!n || S.locked) { log("paste refused: " + (S.locked ? "the screen is locked" : "that window is not known any more")); return Promise.resolve(false); }
    var c = S.child;
    var sent = direct({ op: "paste", hwnd: n }, T.PASTE);
    if (c && c.ready) c.pasting = true;
    return sent.then(function (r) {
      c.pasting = false;
      var ok = !!r && r.pasted === true;
      log("paste " + (ok ? "sent" : "refused by the helper" + (r && r.reason ? ": " + String(r.reason).slice(0, 300) : "")));
      return ok;
    }, function (e) {
      once("paste:" + e.message, "paste failed: " + e.message);
      if (!c || !c.pasting) return false;
      if (e.refused) { c.pasting = false; return false; }
      broken(c, "did not answer a paste");
      // "No" is only true once it is gone. The user's clipboard waits for that as
      // well: the next helper, which puts it back, is not started before (launch).
      return Promise.race([c.exited, new Promise(function (r) { timer(r, T.KILL); })]).then(function () { return false; });
    });
  }
  function focusWindow(h) {
    h = Number(h);
    if (h === HUD_HANDLE) { S.hudFocus = true; tell({ op: "focus", target: "hud" }); return; }
    S.hudFocus = false;
    var n = toInner(h);
    if (n) tell({ op: "focus", hwnd: n });
    else if (h < HUD_HANDLE && h > HUD_HANDLE - 1e6) { try { require("electron").BrowserWindow.fromId(HUD_HANDLE - 1 - h).focus(); } catch (e) {} }
    else log("focus skipped: that window is not known any more");
  }
  var METHODS = {
    sableOtterAvailable: function () { return available(); },
    sableOtterStart: function (cb) {
      var b = backend();
      log("start" + (b.bin ? " (" + b.name + ")" : ": no backend, " + b.why));
      if (!b.bin) { S.reason = b.why; throw new Error(b.why); }
      clearTimeout(S.linger); S.linger = null;
      S.cb = cb; S.started = true; S.parked = false; S.fails = 0; S.held = null; S.swallow = null;
      if (S.child && S.child.greeted) settle(S.child); else launch();
    },
    sableOtterSetKeys: function (talk, card, dictate) {
      S.keys = [String(talk), String(card), String(dictate)];
      sendKeys();
    },
    sableOtterStop: function () {
      log("stop");
      S.started = false; S.cb = null; S.keys = null; S.bound = []; S.refused = {}; S.error = ""; S.swallow = null; S.held = null;
      clearTimeout(S.restart); S.restart = null;
      swallowOff();
      tell({ op: "set-keys", talk: "off", card: "off", dictate: "off" });
      wake(false);
      if (S.child && S.child.greeted) settle(S.child);
      else if (S.child) lingerThenEnd();
      else S.saved.clear();
    },
    sableOtterProbe: probe,
    sableOtterPaste: paste,
    sableOtterCopy: function (text) {
      text = String(text);
      S.loanAt = Date.now(); S.copyPending = true;
      // Not awaited by upstream: its next clipboard.readText() is, and that one
      // waits for this write and reports its failure.
      clip(function () {
        if (S.unsaved) { S.unsaved = false; S.copyError = new Error("the clipboard could not be saved first"); log("clipboard copy refused: " + S.copyError.message); return; }
        // From the first try on: one that fails may have taken the clipboard too.
        S.copyGen = S.child ? S.child.gen : -1;
        return clipWrite([{ mime: "text/plain", text: text }], [MARK, HINT], "copy").then(function () { S.copyGen = S.child ? S.child.gen : -1; }, function (e) { S.copyError = e; });
      });
      return true;
    },
    sableOtterSwallow: function (keys) {
      S.swallow = (Array.isArray(keys) ? keys : []).map(String);
      if (S.offAgain) swallowOff();
      tell({ op: "swallow", keys: S.swallow });
    },
    sableOtterSwallowOff: function () { S.swallow = null; swallowOff(); },
    focusWindow: focusWindow,
    // Upstream polls this every 400 ms on the main thread: cache only.
    getActiveWindowHandle: function () {
      if (hudAlive() && (S.activeHud || S.hud.isFocused())) return HUD_HANDLE;
      var own = ownFocused();
      return own ? ownHandle(own) : S.activeHud ? 0 : S.active;
    },
    sableOtterLastResultBeforeCaret: function (text, select) {
      return request({ op: "last-result", text: String(text), select: select === true }).then(function (r) { return !!r && r.match === true; }, function (e) { log("last-result failed: " + e.message); return false; });
    },
    sableOtterTrimSelection: function (text) {
      return request({ op: "trim-selection", text: String(text) }).then(function () {}, function (e) { log("trim-selection failed: " + e.message); });
    },
    sableOtterReadWindow: function (h, pid) {
      var n = toInner(h);
      log("read-window" + (n ? "" : " refused: that window is not known any more"));
      if (!n) return Promise.resolve(null);
      return direct({ op: "read-window", hwnd: n, pid: pid }).then(function (r) {
        return r && typeof r.text === "string" ? { title: str(r.title), text: r.text } : null;
      }, function (e) { log("read-window failed: " + e.message); return null; });
    },
    // Double tap to keep dictating. The helpers report holds, not taps, so on
    // this route it is not offered (sub-patch H of the patch) and never happens.
    sableOtterReportTaps: function () {},
    // Called right before the HUD is shown; hudWindow() sends the owner along.
    sableOtterAttachHud: function (hud, owner) { S.owner = Number(owner); },
  };
  // Does this module serve the session? Decided for good by native().
  function provides() { return isWayland() && (S.ours === null ? !!backend().bin : S.ours); }
  // Upstream's init gate. Wayland: METHODS plus the REAL ones of claude-native,
  // or null when nothing here can serve this desktop (upstream then goes its own
  // way). X11: the real module.
  // A claude-native method on neither list (new in an upstream release) throws:
  // it may be X11 code, and a silent call into that would look like success.
  function native(real) {
    var wl = isWayland(), b = wl ? backend() : null;
    log("init: " + (wl ? "Wayland, " + (b.bin ? b.name : "left to upstream: " + b.why) : "X11, upstream's own native module"));
    if (!wl) return real;
    S.ours = !!b.bin && !!real && typeof real.watchVoiceoverStart === "function";
    if (!b.bin) { S.reason = b.why; return null; }
    if (!real || typeof real.watchVoiceoverStart !== "function") { S.reason = "claude-native has no microphone functions"; log(S.reason); return null; }
    var o = Object.assign({}, METHODS);
    REAL.forEach(function (k) { if (typeof real[k] === "function") o[k] = function () { return real[k].apply(real, arguments); }; });
    return new Proxy(Object.freeze(o), {
      get: function (t, k) {
        if (Object.hasOwn(t, k) || typeof k !== "string" || typeof real[k] !== "function" || k in Object.prototype) return t[k];
        return function () {
          once("unknown:" + k, "claude-native." + k + " is not known to work on Wayland; call refused");
          throw new Error(k + " is not available on Wayland");
        };
      },
    });
  }

  // ── Settings gate ─────────────────────────────────────────────────────────
  // true = a helper runs, or ran a moment ago, on this desktop, or would after a
  // step the user can do in Settings (status().usable is false then). Asked while
  // Quick write is off too: the helper only looks (it is not activated) and ends
  // again.
  // What worked before in this run of the app (`could`) and does not right now, and
  // a helper that was given up (`parked`), never hide the section: status() has the
  // reason, and a question tries again, at most every NO_TTL: a running helper is
  // asked to look and to set the keys once more, a given-up one is started to
  // look only.
  function available() {
    var now = Date.now();
    if (!isWayland()) { log("available: not asked on X11"); return Promise.resolve(false); }
    var b = backend();
    if (!b.bin) { S.reason = b.why; once("avail:" + b.why, "available: no (" + b.why + ")"); return Promise.resolve(false); }
    var c = S.child, seen = c && c.greeted && !c.unavailable;
    if (seen && on() && c.active && (c.limited || Object.keys(S.refused).length)) return retry(c, now).then(offered);
    if (!seen && S.noAt && now - S.noAt < T.NO_TTL) return Promise.resolve(offered());
    if (!seen && S.yesAt && now - S.yesAt < T.YES_TTL) { once("avail:yes", "available: yes"); return Promise.resolve(true); }
    // Upstream's page waits for this together with every other feature.
    return (seen ? Promise.resolve() : looked(T.ANSWER)).then(offered);
  }
  function offered() {
    var again = S.could || (S.parked && S.usable !== false), yes = S.usable === true || S.fixable || again;
    var why = S.reason || "the helper did not answer in time";
    var how = S.parked && again ? "yes, but off until it is turned off and on again (" + why + ")" : S.usable === true ? "yes"
      : again ? "yes, but it does not work right now (" + why + ")" : S.fixable ? "yes, once the user has done a step (" + why + ")" : "no (" + why + ")";
    once("avail:" + how, "available: " + how);
    return yes;
  }

  // The keys once more, not in the middle of something. Resolves in time for the
  // page, also when the helper takes longer.
  function retry(c, now) {
    if (S.retrying || S.held || cardUp() || now - S.retryAt < T.NO_TTL) return S.retrying || Promise.resolve();
    S.retryAt = now;
    log("trying the keys again");
    S.retrying = Promise.race([retryKeys(c), new Promise(function (r) { timer(r, T.ANSWER); })]).then(function () { S.retrying = null; });
    return S.retrying;
  }
  async function retryKeys(c) {
    try {
      await freshCaps(c, await ask(c, { op: "recheck" }, T.REQUEST));
      if (c.limited && S.keys && missing(S.caps).every(function (n) { return n[0] === "keys"; })) {
        keysAre(await ask(c, keysOp(), T.REQUEST));
        if (S.bound.length) await freshCaps(c, await ask(c, { op: "recheck" }, T.REQUEST));
      } else if (c.ready && Object.keys(S.refused).length) await sendKeys();
    } catch (e) { log("trying the keys again failed: " + e.message); }
  }

  // ── clipboard ─────────────────────────────────────────────────────────────
  // Electron's clipboard cannot be trusted while the app is unfocused on
  // Wayland (a write reaches nobody, its read-back still says it did), so all
  // of the controller's calls go through the child, one after the other.
  // Failures reject: a "Copied" that did not happen would lose the text.
  function clip(fn) {
    var run = S.clipTail.then(fn);
    S.clipTail = run.catch(function () {});
    return run;
  }
  function clipAsk(req, okShape, wait) {
    return request(req, 0, wait).then(function (r) {
      if (okShape && !(r && okShape(r))) throw new Error("unexpected answer to " + req.op);
      return r;
    }).catch(function (e) { log(req.op + " failed: " + e.message); throw e; });
  }
  // Once our text is on the user's clipboard it has to come off again, whatever the
  // helper does: a question or a write that belongs to that is put to the next
  // helper when this one hangs (it is killed then) or ends. Fails when there is no
  // next one.
  async function firm(fn) {
    for (var i = 0; ; i++) {
      var c = S.child;
      try { return await fn(); }
      catch (e) {
        if (i >= 9 || e.none || !(e.timeout || e.ended)) throw e;
        if (e.timeout && c && S.child === c && !patient(c)) broken(c, "did not answer about the clipboard", true);
      }
    }
  }
  function clipWrite(items, markers, what, wait) {
    var size = items.reduce(function (n, i) { return n + (i.text || i.base64 || "").length; }, 0);
    log("clipboard " + what + ": " + size + " characters, " + items.length + " format(s), " + markers.length + " marker(s)");
    function go() { return clipAsk({ op: "clip-write", items: items, markers: markers }, null, wait); }
    // Writing twice is harmless: once more when the helper died under it.
    return (what === "restore" ? firm(go) : go().catch(function (e) { if (e.ended !== true) throw e; return go(); })).then(function () { S.copyError = null; });
  }
  // `electron application/osclipboard;format="X"` -> X
  function rawName(type) { var m = /;\s*format="([^"]*)"$/.exec(type); return m ? m[1] : null; }
  async function toItems(list) {
    var items = [], markers = [];
    for (var saved of list) if (saved.types.includes(SAVED)) {
      // The user's clipboard as it was read, always as much of it as there is:
      // by now it has been overwritten. A copy not kept any more leaves the types
      // the item itself carries.
      var copy = S.saved.get(await (await saved.getType(SAVED)).text());
      if (copy) return { items: copy.items, markers: [], saved: true, part: !copy.whole };
      return { items: (await toItems([{ types: saved.types.filter(function (t) { return t !== SAVED; }), getType: function (t) { return saved.getType(t); } }])).items, markers: [], saved: true, part: true };
    }
    for (var item of list) for (var type of item.types) {
      var raw = rawName(type);
      if (raw !== null) { markers.push(raw); continue; }
      var v = await item.getType(type);
      if (typeof v === "string") items.push({ mime: type, text: v });
      else if (/^text\//.test(type)) items.push({ mime: type, text: await v.text() });
      else items.push({ mime: type, base64: Buffer.from(await v.arrayBuffer()).toString("base64") });
    }
    return { items: items, markers: markers };
  }
  // The child's formats are one selection, so one item, like Electron's. It has
  // the types upstream reads, and SAVED for the whole of it. An item with SAVED
  // alone still matters: without one upstream clears the clipboard afterwards.
  // Not `whole`: something was too large or too slow for the helper.
  function fromItems(items, whole) {
    var blobs = new Map();
    items.forEach(function (i) {
      if (!i || CLIP_TYPES[i.mime] !== 1 || blobs.has(i.mime)) return;
      if (typeof i.text === "string") blobs.set(i.mime, new Blob([i.text], { type: i.mime }));
      else if (typeof i.base64 === "string") blobs.set(i.mime, new Blob([Buffer.from(i.base64, "base64")], { type: i.mime }));
    });
    if (!items.length && whole) return [];
    var id = String(++S.nextSaved);
    S.saved.set(id, { items: items, whole: whole });
    timer(function () { S.saved.delete(id); }, T.KEEP);
    if (S.saved.size > MAX_SAVED) S.saved.delete(S.saved.keys().next().value);
    blobs.set(SAVED, new Blob([id], { type: SAVED }));
    return [{
      types: Array.from(blobs.keys()),
      getType: function (t) { return blobs.has(t) ? Promise.resolve(blobs.get(t)) : Promise.reject(new Error("no " + t + " on the clipboard")); },
    }];
  }
  // Upstream's "paste into the card" calls has(hint), readText and read without a
  // catch, its insert calls has(hint) and read, then copies and reads back. On the
  // first path nothing may reject; on the second a failure must stop the insert.
  var HINT = "x-kde-passwordManagerHint", MARK = "ClaudePastedText";
  // No helper comes back: the types Electron itself can write, through Electron.
  async function lastResort(list, why) {
    var items = [];
    for (var i of list) {
      var m = {};
      for (var t of i.types) if (t !== SAVED && rawName(t) === null) m[t] = await i.getType(t);
      if (Object.keys(m).length) items.push(new S.electron.ClipboardItem(m));
    }
    log("the user's clipboard: " + (items.length ? "last resort, Electron's own clipboard" : "nothing Electron could put back") + " (" + why.message + ")");
    if (items.length) await S.electron.clipboard.write(items);
  }
  var PROXY = Object.freeze({
    has: function (format) {
      var name = rawName(String(format)) || String(format);
      return clip(async function () {
        S.lastClip = "has";
        var is = function (r) { return typeof r.has === "boolean"; };
        try {
          // The mark is asked for before a restore, which has all the time.
          var mine = name === MARK && S.copyGen;
          var r = await (mine ? firm : function (f) { return f(); })(async function () {
            var r = await clipAsk({ op: "clip-has", format: name }, is, name === MARK ? T.CLIPWAIT : 0);
            if (!mine || r.has || !S.child || S.copyGen === S.child.gen) return r;
            // Our text went away with the helper that offered it. If nothing took its
            // place, the user's clipboard is still to be put back.
            return { has: (await clipAsk({ op: "clip-read" }, function (x) { return Array.isArray(x.items); })).items.length === 0 };
          });
          S.unsaved = false;
          return r.has;
        } catch (e) {
          // Nobody can tell any more, and our text was the last that was known.
          if (mine) return true;
          if (name !== HINT) throw e;
          // "Secret": the card takes nothing from it, and an insert finds its copy
          // refused (sableOtterCopy), as it would after a rejection here.
          S.unsaved = true;
          return true;
        }
      });
    },
    read: function () {
      var card = S.lastClip === "readText";
      return clip(function () { return clipAsk({ op: "clip-read" }, function (r) { return Array.isArray(r.items); }); }).then(function (r) { return fromItems(r.items, r.incomplete !== true); }, function (e) {
        if (card) return [];
        // The helper is there but cannot read it: the insert may go on.
        if (e.refused) return fromItems([], false);
        throw e;
      });
    },
    readText: function () {
      var back = S.copyPending; // the read-back of an insert
      S.copyPending = false; S.lastClip = "readText";
      return clip(function () {
        var e = S.copyError;
        if (e) { S.copyError = null; throw e; }
        return clipAsk({ op: "clip-read-text" }, function (r) { return typeof r.text === "string"; });
      }).then(function (r) { return r.text; }, function (e) { if (back) throw e; return ""; });
    },
    write: function (list) {
      return clip(async function () {
        var w = await toItems(list);
        if (w.part) log("clipboard was not saved whole: " + (w.items.length ? "putting back " + w.items.length + " format(s)" : "nothing to put back"));
        if (!w.items.length) { if (w.saved) return; throw new Error("nothing left to write"); }
        if (!w.saved) return clipWrite(w.items, w.markers, "write");
        try { await clipWrite(w.items, w.markers, "restore", T.CLIPWAIT); }
        catch (e) { await lastResort(list, e); }
        S.saved.clear(); S.loanAt = 0; S.copyGen = 0;
      });
    },
    // Only plain copies ("Copied") use this one. When the helper cannot do it,
    // Electron's own write is the last resort: on some desktops it reaches
    // nobody, but the text is not lost for certain. The insert path
    // (sableOtterCopy) has no such way out, upstream keeps that text on a card.
    writeText: function (text) {
      return clip(function () {
        return clipWrite([{ mime: "text/plain", text: String(text) }], [], "write").catch(function (e) {
          log("plain copy: last resort, Electron's own clipboard (" + e.message + ")");
          return S.electron.clipboard.writeText(String(text));
        });
      });
    },
    // Upstream does not await this one: it must not reject.
    clear: function () { return clip(function () { return clipAsk({ op: "clip-clear" }); }).then(function () {}, function () {}); },
  });
  function clipboard(electron) {
    var wl = provides();
    once("clip", "clipboard: " + (wl ? "through the helper" : "Electron's own"));
    if (!wl) return electron.clipboard;
    S.electron = electron;
    return PROXY;
  }

  // ── key names in the HUD ───────────────────────────────────────────────────
  // Upstream names the key from its own settings. That is only true on X11, and
  // on Wayland when this very key was bound for the role ("talk" or "card"). ""
  // = do not name it: keys picked in the desktop's own dialog, refused, no
  // helper.
  function keyHint(role, upstreamText) {
    if (!provides()) return upstreamText;
    var ok = !!S.caps && S.caps.keys === "modifier" && S.bound.indexOf(role) >= 0;
    if (!ok) once("hint:" + role, "no key hint for " + role + " on this desktop");
    return ok ? upstreamText : "";
  }

  // ── HUD window ────────────────────────────────────────────────────────────
  // The factory behind upstream's `new BrowserWindow(...)` for the HUD. A
  // desktop that needs another kind of window returns it from here, with the
  // members upstream's HUD class uses.
  function hudWindow(electron, options) {
    var wl = provides();
    log("HUD window: " + (wl ? "title \"" + HUD_TITLE + "\"" : "upstream's own"));
    if (!wl) return new electron.BrowserWindow(options);
    var w = new electron.BrowserWindow(Object.assign({}, options, { title: HUD_TITLE }));
    // The desktop's rules match the title; the page must not change it.
    w.on("page-title-updated", function (e) { e.preventDefault(); });
    // A Wayland window has no id another program could use. Upstream passes
    // this value back to focusWindow / attachHud and compares it with
    // getActiveWindowHandle(): all three are ours, so it is a fixed name.
    var handle = Buffer.alloc(8);
    handle.writeBigInt64LE(BigInt(HUD_HANDLE));
    w.getNativeWindowHandle = function () { return Buffer.from(handle); };
    // The child places the window and, where the desktop needs to be told, lets
    // clicks through unless a card with buttons is up (upstream's
    // setIgnoreMouseEvents(false)). Asking again means "place again".
    var owner = 0, clicks = false, waiting = null, visible = w.isVisible;
    function place() {
      var n = toInner(owner); // 0 when the helper that knew that window is gone
      tell(Object.assign({ op: "hud", action: "show" }, n ? { owner: n } : {}, clicks ? { clicks: true } : {}));
    }
    // Without a ready helper nothing keeps the focus away from this window, and
    // what the user types next would go into it. So it is not mapped before there
    // is one (settle() calls placeHud then), and never when none comes or upstream
    // hides it first. To upstream a window that waits is up: it hides it then.
    ["show", "showInactive"].forEach(function (k) {
      var orig = w[k];
      w[k] = function () {
        var args = arguments;
        owner = S.owner;
        S.owner = 0; S.hudFocus = false;
        waiting = function () {
          waiting = null;
          place();
          orig.apply(w, args);
          if (S.hudFocus) { tell({ op: "focus", target: "hud" }); w.webContents.focus(); }
        };
        if (S.child && S.child.ready) waiting();
        else log("HUD not shown: no helper yet to keep the focus out of it");
      };
    });
    w.isVisible = function () { return !!waiting || visible.call(w); };
    S.placeHud = function () { if (waiting) waiting(); else if (visible.call(w)) place(); };
    var ignore = w.setIgnoreMouseEvents;
    w.setIgnoreMouseEvents = function (v) {
      var was = clicks, r = ignore.apply(w, arguments);
      clicks = v === false;
      if (clicks !== was && visible.call(w)) place();
      return r;
    };
    var hide = w.hide;
    w.hide = function () { waiting = null; var r = hide.apply(w, arguments); tell({ op: "hud", action: "hide" }); return r; };
    w.on("closed", function () { if (S.hud === w) { S.hud = null; S.placeHud = null; S.activeHud = false; tell({ op: "hud", action: "hide" }); } });
    S.hud = w;
    return w;
  }

  // The user did a setup step (status().caps.setup): look again, without an app
  // restart. A running helper is asked; otherwise a new one is started, whose
  // greeting is the fresh look. Keys are armed when Quick write is on. Resolves
  // to status(), also when nothing could be found out; then it is the old one.
  async function recheck() {
    log("recheck");
    if (!provides()) return status();
    var c = S.child;
    S.yesAt = 0; S.noAt = 0;
    if (!c || !c.greeted || c.unavailable) {
      unpark();
      await looked(T.ANSWER);
      if (S.child && S.child.busy) await S.child.busy; // turned on: until it is armed
      return status();
    }
    try { await freshCaps(c, await ask(c, { op: "recheck" }, T.REQUEST)); }
    catch (e) { log("recheck failed, nothing changed: " + e.message); }
    return status();
  }
  // Run one of the helper's own setup steps for the user, by its id. The command
  // the page shows is text: it is never sent, and nothing is executed here.
  async function runSetup(id) {
    var list = S.caps && Array.isArray(S.caps.setup) ? S.caps.setup : [];
    var known = typeof id === "string" && /^[a-z0-9][a-z0-9-]{0,63}$/.test(id) && list.some(function (s) { return !!s && s.id === id && s.run === true; });
    log("setup-run " + (known ? id : "refused: not a step that can be run now"));
    if (!known || !provides()) return { done: false, message: "This step cannot be run from here.", status: status() };
    if (S.setupBusy) return { done: false, message: "Another step is still running.", status: status() };
    S.setupBusy = true;
    var done = false, message = "";
    try {
      var c = await setupChild();
      if (!c) throw new Error(S.reason || "the Quick write helper is not running");
      var r = await ask(c, { op: "setup-run", step: id }, T.SETUP); // `id` is the request's own
      done = !!r && r.done === true;
      message = r && typeof r.message === "string" ? r.message.slice(0, 500) : "";
      await freshCaps(c, r);
    } catch (e) {
      done = false;
      message = e.refused ? e.message : "It did not work: " + e.message;
      log("setup-run failed: " + e.message);
    } finally { S.setupBusy = false; }
    if (S.child && S.child.greeted) await settle(S.child); // off again when Quick write is off
    log("setup-run " + (done ? "done" : "not done"));
    return { done: done, message: clean(message), status: status() };
  }
  // An active helper for a setup step (it refuses the step otherwise), also one
  // that is limited: that is often the very reason for the step.
  function setupChild() {
    return new Promise(function (resolve) {
      var t = timer(function () { S.setupWait(null); }, T.ANSWER + T.ACTIVATE);
      S.setupWait = function (c) { clearTimeout(t); S.setupWait = null; resolve(c); };
      unpark();
      if (S.child && S.child.greeted) settle(S.child); else launch();
    });
  }

  // For Settings -> Extra and diagnostics: what is known now, nothing started.
  function status() {
    var c = S.child, supported = [];
    Object.keys(BINS).forEach(function (n) { if (HUDS.indexOf(BINS[n][2]) >= 0) supported = supported.concat(BINS[n][3]); });
    if (!SWAY) supported = supported.filter(function (d) { return d !== "sway"; });
    // provided: this module, not upstream's native code, serves the session.
    // usable: null = no helper has looked yet.
    // upstream: Anthropic's own route is the one that can run here. Whether it does
    // is Anthropic's answer (its rollout, the desktop's version), not known here.
    var b = backend(), served = provides() && !!b.bin;
    var up = isWayland() && !provides() && /(^|:)(gnome|kde)(:|$)/i.test(process.env.XDG_CURRENT_DESKTOP || "");
    return { provided: served, upstream: up, usable: !served || (S.parked && S.usable === null) ? false : S.usable, supported: supported, wayland: isWayland(), switchedOff: switchedOff(), backend: b.name, desktop: clean(S.desktop), started: S.started, running: !!(c && c.ready), active: !!(c && c.active), failed: S.parked, temporary: served && S.could && !S.parked && !(c && c.ready) && S.usable !== true, reason: clean(isWayland() && !b.bin ? b.why : S.reason), bound: S.bound.slice(), refused: Object.assign({}, S.refused), error: S.error, axLease: AX_LEASE, locked: S.locked, caps: S.caps ? tidy(S.caps) : null };
  }

  globalThis.__cdbQuickWrite = Object.freeze({
    provides: provides,
    native: native,
    available: available,
    clipboard: clipboard,
    hudWindow: hudWindow,
    keyHint: keyHint,
    isWayland: isWayland,
    status: status,
    recheck: recheck,
    runSetup: runSetup,
  });
})();
