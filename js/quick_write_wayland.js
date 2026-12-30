;(function () {
  "use strict";
  // ── Quick write on Wayland (issue #394) ───────────────────────────────────
  // Upstream's Quick write (internal name sableOtter) talks to ONE native
  // object, @ant/claude-native, whose sableOtter* half is an X11 client, and
  // cannot serve a Wayland session. Where this module has a bridge for the
  // desktop (provides(): sway, Hyprland, Umbriel, Wayfire, niri 26.12+, KDE Plasma 6.6+,
  // GNOME 48+) it supplies
  // that object instead (native()): the X11-bound calls go to one long-lived
  // bridge child, `<bridge> quick-write` (one JSON object per line, protocol
  // version 1); microphone, announcements and the screen-reader check stay
  // with claude-native. Embedded at the bundle head by
  // patches/linux/fix_quick_write_wayland.nim, which also routes upstream's
  // init gate, its Settings gate, its clipboard calls and its HUD window here.
  //
  // Every other Wayland desktop is upstream's: since v19.56994.1 it has a route of
  // its own (GNOME 46 to 50 and KDE, behind its rollout flag). There native()
  // gives null, and clipboard(), hudWindow() and keyHint() answer as on X11. Where
  // both could run the user chooses in the panel (see "who provides it"). It is
  // decided once per run, in native(): never two routes at a time.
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
  var T = {READY: 5000, ANSWER: 3000, ACTIVATE: 10000, RESTORE: 6000, SETTLED: 10000, AGAIN: 300, CLIPWAIT: 20000, BEAT: 2000, IDLE: 10000, SLOW: 6000, KEEP: 60000, REQUEST: 2000, PROBE: 1500, PASTE: 3000, SETUP: 120000, SHELL: 30000, SHELLASK: 2000, LINGER: 8000, YES_TTL: 300000, NO_TTL: 30000, BACKOFF: 500, STABLE: 60000, HOST: 20000, FOCUS: 1500, GRACE: 2000, KILL: 1000, MAX_FAILS: 4, MAX_TIMEOUTS: 3};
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
    "kwin-portal-bridge": ["KWIN_PORTAL_BRIDGE_BIN", "__cuKwinBridgeBin", ["KDE Plasma"]],
    "wlroots-bridge": ["WLROOTS_BRIDGE_BIN", "__cuWlrootsBridgeBin", ["sway", "Hyprland", "Umbriel", "Wayfire", "niri"]],
    "gnome-portal-bridge": ["GNOME_PORTAL_BRIDGE_BIN", "__cuGnomeBridgeBin", ["GNOME"]],
  };
  // The kinds of HUD (caps.hud) this build can show: "managed", a window of the
  // app that the helper places and keeps the focus out of; "host", a second
  // process of the app on X11 that shows the bar (GNOME, see "the bar's process").
  var HUDS = ["managed", "host"];
  // Is sway served in this release? false refuses it before any process
  // starts. scripts/claude-desktop-launcher.sh has the same switch
  // (_diag_qw_sway) for --diagnose.
  var SWAY = true;
  // Is niri served in this release? false refuses it before any process starts.
  // Its hold keys are function keys unless the user chooses others: with Ctrl,
  // Shift or Alt, niri can take a shortcut away that another app registered. The
  // launcher's switch is _diag_qw_niri.
  var NIRI = true;
  var NO_NIRI = "Quick write on niri is not switched on in this build yet";
  // --diagnose says it with the cause (_diag_bridge_runs in the launcher).
  var NIXOS = ". On NixOS, install Claude Desktop Extra from its own flake: that package makes the helper run there";
  // What claude-native does without X11: microphone and speech, and muting the
  // other apps while the microphone is open (PulseAudio, as on upstream's own
  // Wayland route). Nothing else of it is reachable on Wayland (see native()).
  var REAL = ["watchVoiceoverStart", "watchVoiceoverStop", "watchVoiceoverSubscribePcm", "sableOtterAnnounce", "sableOtterScreenReaderRunning", "sableOtterMuteOthers", "sableOtterIsMuting"];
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
  // its last part. Except the helper's own files in the runtime directory: niri's
  // setup step is a line with such a path, and cut short it includes nothing.
  function home() { return String(process.env.HOME || "").replace(/\/+$/, ""); }
  function clean(t) {
    var run = String(process.env.XDG_RUNTIME_DIR || "").replace(/\/+$/, ""), keep = run[0] === "/" ? run + "/claude-quick-write/" : "";
    t = String(t).replace(/file:\/\//g, "");
    if (home()) t = t.replace(new RegExp(home().replace(/[^\w\/]/g, "\\$&") + "(?![\\w-])", "g"), "~");
    return t.replace(/(?<![\w.~\/-])\/(?:[^\s"'`()\[\]{}<>:,;\/]+\/+)*([^\s"'`()\[\]{}<>:,;\/]+)\/?/g, function (path, last) {
      return keep && path.indexOf(keep) === 0 && !/\/\/|\/\.\./.test(path) ? path : last;
    });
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
    ours: null, route: "", pref: null, gnome: undefined, asking: null, broken: "", child: null, gen: 0, nextId: 0, ending: null, endMs: 0, kids: [], waiters: [], lookers: [], capsWait: [], loanAt: 0,
    launching: false, started: false, cb: null, keys: null, swallow: null, held: null, strayed: false, locked: false,
    active: 0, activeHud: false, ids: new Map(), outer: new Map(), nextOuter: HUD_HANDLE,
    fails: 0, parked: false, could: false, retryAt: 0, retrying: null, known: null, target: null, adopt: null, inner: 0, restart: null, linger: null, hooks: false,
    yesAt: 0, noAt: 0, usable: null, fixable: false, reason: "", bound: [], beat: null, refused: {}, chosen: {}, names: {}, detail: {}, wish: null, asked: null, paused: false, due: false, keysSaid: "", error: "", caps: null, desktop: "",
    setupWait: null, setupBusy: false, hud: null, placeHud: null, hudFocus: false, owner: 0, offAgain: false, clipTail: Promise.resolve(), copyError: null, electron: null, saved: new Map(), nextSaved: 0, copyPending: false, copyGen: 0, copied: "", unsaved: false, unsure: false, allowed: 0, lastClip: "",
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
  // Which compositor without a desktop key this session has, or "". In the helper's
  // own order: one whose socket belongs to this very WAYLAND_DISPLAY comes first, so
  // that a nested one is not taken for the one it was started from. Wayfire names no
  // socket at all until its plugins are on; it is still Wayfire then, and the helper
  // has a setup step for that.
  function compositor() {
    var env = process.env, disp = _path.basename(String(env.WAYLAND_DISPLAY || ""));
    function here(v, name) {
      if (!v || !disp || !name(_path.basename(v))) return false;
      try { return _fs.existsSync(v); } catch (e) { return false; }
    }
    if (here(env.UMBRIEL_SOCKET, function (f) { return f === "umbriel-" + disp + ".sock"; })) return "Umbriel";
    if (here(env.NIRI_SOCKET, function (f) { return f.indexOf("niri." + disp + ".") === 0 && /^\d+\.sock$/.test(f.slice(disp.length + 6)); })) return "niri";
    if (here(env.WAYFIRE_SOCKET, function (f) { return f === "wayfire-" + disp + "-.socket"; })) return "Wayfire";
    if (env.SWAYSOCK) return "sway";
    if (env.HYPRLAND_INSTANCE_SIGNATURE) return "Hyprland";
    if (env.NIRI_SOCKET) return "niri";
    if (env.WAYFIRE_SOCKET || env.WAYFIRE_CONFIG_FILE || String(env.XDG_CURRENT_DESKTOP || "").toLowerCase().split(":").indexOf("wayfire") >= 0) return "Wayfire";
    return "";
  }
  // -> {name, bin, why, broken}; bin "" = no backend, why says it in plain words,
  // broken: our helper for this desktop is missing or does not run. What the
  // user chose does not count here: backend() below is what really serves.
  function helper() {
    var env = process.env, decision = globalThis.__cdbCuDecision, name = "", wl = compositor();
    var desk = String(env.XDG_CURRENT_DESKTOP || "").toLowerCase();
    if (globalThis.__cuKwinBridgeBin) name = "kwin-portal-bridge";
    else if (wl === "sway" && !SWAY) return { name: "", bin: "", why: "Quick write is not available on sway yet: a fault in sway can end the session when its configuration is reloaded while a Quick write key is held" };
    else if (wl === "niri" && !NIRI) return { name: "", bin: "", why: NO_NIRI };
    else if (wl) name = "wlroots-bridge";
    else if (desk.indexOf("kde") >= 0) name = "kwin-portal-bridge";
    // Its keys come from the GlobalShortcuts portal of GNOME 48. An older Shell is
    // known by its version; one that did not say is left to the helper's own check.
    else if (desk.indexOf("gnome") >= 0) {
      name = "gnome-portal-bridge";
      if (S.gnome && !(parseInt(S.gnome, 10) >= GNOME_OURS)) return { name: name, bin: "", why: "Claude Desktop Extra's Quick write needs GNOME 48 or newer, this is " + clean(S.gnome) };
    }
    else return { name: "", bin: "", why: "Quick write has no support for this Wayland desktop" + (desk ? " (" + desk + ")" : "") };
    var bin = globalThis[BINS[name][1]];
    if (bin) return { name: name, bin: bin, why: "" };
    var fail = globalThis.__cuBridgeFail && globalThis.__cuBridgeFail[name];
    // The KDE and GNOME helpers ask for a loader and libraries that NixOS does not have
    // at the usual place. The flake's package gives them the store's
    // (packaging/nix/package.nix, postFixup); any other build of ours has not.
    if (fail) return { name: name, bin: "", broken: true, why: name + " cannot run (" + fail.cause + ")" + (name !== "wlroots-bridge" && _fs.existsSync("/etc/NIXOS") ? NIXOS : "") };
    bin = resolveBin(name, BINS[name][0]);
    if (!bin) return { name: name, bin: "", broken: true, why: name + " not found" };
    // There, it runs, and the preamble still did not take it: KWin is too old, or
    // Computer Use has a background display or a mode of its own. The preamble says
    // which: it asks KWin for its version in every KDE session.
    if (name === "kwin-portal-bridge" && decision && globalThis.__cdbKwin66 !== true)
      return { name: name, bin: "", why: "Quick write needs KDE Plasma 6.6 or newer" };
    return { name: name, bin: bin, why: "" };
  }

  // ── who provides it: this module ("extra") or Anthropic ("anthropic") ───────
  // Upstream's own route runs on KDE (its portal check decides when it starts) and
  // on GNOME_THEIRS. Where our helper could serve as well the user has a choice:
  // quickWriteRoute in claude-desktop-extra.json(c), one value per desktop, read by
  // js/extra_settings_main.js (globalThis.__cdbQuickWriteRoutePref). Without one,
  // ROUTES. Where only one can run, a stored value means nothing.
  // The stored value is read once per run, when it first matters; native() then
  // latches the result. A change counts from the next start of the app.
  // GNOME Shell's version decides there, and it can be slow at a login: native()
  // waits for it (see shellKnown), so a late answer still counts.
  // CDB_QUICK_WRITE_WAYLAND=0 is above all of it: only Anthropic's is left.
  var ROUTES = { kde: "extra", gnome: "anthropic" };
  var GNOME_THEIRS = ["46", "47", "48", "49", "50"];
  var GNOME_OURS = 48;
  function switchedOff() { return process.env.CDB_QUICK_WRITE_WAYLAND === "0"; }
  // Upstream's own derivation, so both sides always mean the same desktop.
  function deskKey() {
    var env = process.env, d = String(env.XDG_CURRENT_DESKTOP || "").toUpperCase().split(":");
    return d.indexOf("KDE") >= 0 ? "kde" : d.indexOf("GNOME") >= 0 ? "gnome" : !env.XDG_CURRENT_DESKTOP && env.KDE_FULL_SESSION ? "kde" : "";
  }
  // GNOME Shell's version. S.gnome: undefined = not known yet, null = given up.
  // Asked from app ready on, the way upstream asks (claude-native: the Shell's own
  // D-Bus property). An error, no version or no answer is not "unsupported": it is
  // asked again, for SHELL ms. From the second time on two more are asked that do not
  // depend on claude-native: the installed program (`gnome-shell --version`), then our
  // helper (`gnome-portal-bridge doctor`, which only looks).
  // Another compositor, whatever it calls itself.
  function notGnome() { return !!compositor(); }
  function shellKnown() {
    if (S.gnome !== undefined || !isWayland() || deskKey() !== "gnome" || notGnome()) return Promise.resolve();
    return S.asking || (S.asking = askShell());
  }
  function within(p, ms) {
    return new Promise(function (resolve) {
      var t = timer(function () { resolve(null); }, ms);
      Promise.resolve(p).then(function (v) { clearTimeout(t); resolve(v); }, function () { clearTimeout(t); resolve(null); });
    });
  }
  function shellSays() {
    try { return within(require("@ant/claude-native").sableOtterGnomeVersion(), T.SHELLASK); } catch (e) { return Promise.resolve(null); }
  }
  function shellFile() {
    return new Promise(function (resolve) {
      try {
        _cp.execFile("gnome-shell", ["--version"], { encoding: "utf8", timeout: T.SHELLASK }, function (e, out) {
          var m = e ? null : /^GNOME Shell (\d+[\w.~-]*)/m.exec(String(out)); resolve(m && m[1]);
        });
      } catch (e) { resolve(null); }
    });
  }
  function shellDoctor() {
    return new Promise(function (resolve) {
      var name = "gnome-portal-bridge", bin = globalThis[BINS[name][1]] || resolveBin(name, BINS[name][0]);
      if (!bin) { resolve(null); return; }
      try {
        _cp.execFile(bin, ["doctor"], { encoding: "utf8", timeout: T.SHELLASK }, function (_e, out) {
          try { resolve(JSON.parse(out).gnome_shell_version); } catch (e) { resolve(null); }
        });
      } catch (e) { resolve(null); }
    });
  }
  async function askShell() {
    var end = Date.now() + T.SHELL;
    for (var i = 0; ; i++) {
      var v = await shellSays();
      if (!v && i) v = (await shellFile()) || (await shellDoctor());
      if (typeof v === "string" && /^\d/.test(v)) { S.gnome = v.slice(0, 40); break; }
      if (Date.now() >= end) { S.gnome = null; log("GNOME Shell did not say its version"); break; }
      await new Promise(function (r) { timer(r, T.BACKOFF); });
    }
  }
  // Not known counts as yes: upstream then asks for itself and decides.
  function canAnthropic(key) {
    return key === "kde" || (key === "gnome" && (S.gnome ? GNOME_THEIRS.indexOf(S.gnome.split(".")[0]) >= 0 : !notGnome()));
  }
  // What counts without a stored choice. A GNOME that never said its version may be
  // one that Anthropic's version refuses: ours, whose helper runs, so that the run is
  // not left with nobody.
  function standard(key) { return key === "gnome" && S.gnome === null ? "extra" : ROUTES[key] || ""; }
  function pref(key) {
    if (!S.pref) {
      try { S.pref = globalThis.__cdbQuickWriteRoutePref(key); } catch (e) {}
      if (!S.pref || typeof S.pref !== "object") S.pref = { route: "", locked: false };
    }
    return S.pref;
  }
  // -> {now: "extra" | "anthropic" | "none", helper, key, theirs, both, chosen, lock}
  function route() {
    var b = S.broken ? { name: "", bin: "", why: S.broken } : helper(), key = deskKey(), theirs = isWayland() && canAnthropic(key), both = !!b.bin && theirs;
    var p = both ? pref(key) : null, off = switchedOff();
    var now = S.route || (off ? (theirs ? "anthropic" : "none") : both ? p.route || standard(key) : b.bin ? "extra" : theirs ? "anthropic" : "none");
    return { now: now, helper: b, key: key, theirs: theirs, both: both, chosen: !!p && !!p.route, lock: off ? "environment" : p && p.locked ? "file" : "" };
  }
  // What serves: our helper, or bin "" and why not.
  function backend() {
    if (switchedOff()) return { name: "", bin: "", why: "switched off by CDB_QUICK_WRITE_WAYLAND" };
    var r = route();
    if (r.now !== "anthropic" || !r.helper.bin) return r.helper;
    return { name: "", bin: "", why: r.chosen ? "Anthropic's version of Quick write is chosen for this desktop" : "Anthropic's version of Quick write is the default on this desktop" };
  }
  try { require("electron").app.whenReady().then(shellKnown, function () {}); } catch (e) {}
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
    // GNOME, `failed` after `ready`: its portal crashed or did not answer. The user has
    // allowed it, so the next hold makes it ready again, and the keys have to stay for
    // that. Never ready before: the question itself failed, and only the step helps.
    ["clipboard", function (c) { return c.clipboard === true || (c.hud === "host" && c.paste === "failed" && !!S.child && S.allowed === S.child.gen); }, "this desktop gives no clipboard access to a background program"],
    // The HUD would take the keyboard focus from the app the text is meant for.
    ["hud", function (c) { return HUDS.indexOf(c.hud) >= 0; }, "on this desktop the Quick write window would take the keyboard away from the app you are typing in"],
    // Without XWayland, or its process was given up (H.why).
    ["bar", function (c) { return c.hud !== "host" || (!!process.env.DISPLAY && !H.why); }, ""],
  ];
  // GNOME sets DISPLAY whenever XWayland is installed.
  var XWAYLAND = "Quick write on GNOME needs XWayland, which is not there", XSTEP = { id: "xwayland", text: "Install XWayland (package xwayland, xorg-xwayland or xorg-x11-server-Xwayland) and log in again.", run: false, for: ["bar"] };
  // The helper's caps, with what only this side knows about the bar.
  function known(caps) {
    if (!caps || caps.hud !== "host") return caps;
    if (caps.paste === "ready" && S.child) S.allowed = S.child.gen;
    caps = Object.assign({}, caps);
    // Of a helper that does not know that a card takes the keyboard here.
    if (Array.isArray(caps.notes)) caps.notes = caps.notes.filter(function (n) { return !/^Click the buttons on a card/.test(n); });
    if (!process.env.DISPLAY) caps.setup = [XSTEP].concat(Array.isArray(caps.setup) ? caps.setup : []);
    return caps;
  }
  function missing(caps) { return NEEDS.filter(function (n) { return !n[1](caps); }); }
  function unusable(caps) { var m = missing(caps); return m.length ? m[0][2] || H.why || XWAYLAND : ""; }
  // GNOME can report held keys, but its window for them was closed, or never came.
  function notAdded(caps) {
    var step = caps.hud === "host" && caps.keys === "none" && Array.isArray(caps.setup) ? caps.setup.filter(function (s) { return !!s && s.id === "gnome-bind-keys"; })[0] : null;
    return !step ? "" : /^Add /.test(step.text) ? "the keys were not added in GNOME's window" : "GNOME gave Quick write no keys";
  }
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
    try { require("electron").app.on("will-quit", function () { S.started = false; end("app quit"); hostEnd("app quit"); reap(); }); } catch (e) {}
  }
  // The time a helper has to end by itself. One that was asked to put the user's
  // clipboard back and has not said that it is there may be the only one that still
  // has it (GNOME's keeps it for later): it does that before it ends, in about 5.5 s.
  // The same shortly after it said so: GNOME may not have read the data yet.
  function grace(c) { return c.owes || (c.backAt && Date.now() - c.backAt < T.SETTLED) ? Math.max(T.GRACE, T.RESTORE) : T.GRACE; }
  // Every helper that is still there grace() + KILL after the quit is killed, by a
  // small shell of its own; the pid must still be a quick-write helper (or the bar).
  function reap() {
    var ms = S.kids.reduce(function (n, c) { return Math.max(n, grace(c)); }, T.GRACE) + T.KILL;
    var pids = S.kids.map(function (c) { return c.proc.pid; }).concat(H.kids.map(function (h) { return h.proc.pid; })).filter(Boolean);
    if (!pids.length) return;
    try {
      _cp.spawn("/bin/sh", ["-c", 'n=$1; shift; while [ "$n" -gt 0 ]; do a=; for p; do [ -e "/proc/$p" ] && a=1; done; [ -n "$a" ] || exit 0; sleep 0.2 || sleep 1; n=$((n-1)); done; ' +
        'for p; do case "$(tr "\\0" " " <"/proc/$p/cmdline")" in *" quick-write "*|*/cdb-qw-hud-*) kill -9 "$p";; esac; done', "quick-write-end", String(Math.ceil(ms / 200))].concat(pids.map(String)),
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
    Promise.race([S.ending || Promise.resolve(), new Promise(function (r) { timer(r, S.endMs + T.KILL + 1000); })]).then(function () {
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
    var c = { gen: ++S.gen, name: b.name, greeted: false, busy: null, pasting: false, owes: false, backAt: 0, active: false, limited: false, ready: false, ended: false, stopping: false, unavailable: "", pending: new Map(), later: null, timeouts: 0, heard: Date.now(), at: Date.now(), err: "", proc: null };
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
    var ms = grace(c);
    c.stopping = true;
    S.ending = c.exited; S.endMs = ms;
    try { c.proc.stdin.end(JSON.stringify({ id: ++S.nextId, op: "quit" }) + "\n"); } catch (e) {}
    if (quitting) return;
    var t = timer(function () {
      log(c.name + " still running " + ms + " ms after its stdin closed; SIGTERM");
      try { c.proc.kill("SIGTERM"); } catch (e) {}
      t = timer(function () { log(c.name + " ignored SIGTERM; SIGKILL"); try { c.proc.kill("SIGKILL"); } catch (e) {} }, T.KILL);
    }, ms);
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
    var meant = why === "app quit" || why === "not needed";
    c.pending.forEach(function (p) { p.fail("the Quick write helper ended", true); });
    c.pending.clear();
    if (S.child !== c) return;
    // A card may be up: its window is to be known again to the next child.
    if (cardUp() && S.known) S.adopt = S.known;
    S.child = null; capsMoved(); if (S.setupWait) S.setupWait(null); S.bound = []; S.active = 0; S.activeHud = false; S.locked = false;
    endHold(); asked("ended"); S.names = {}; S.detail = {};
    if (c.unavailable) { blocked(c, c.unavailable); hostIdle(); wake(false); return; }
    if (!on()) S.saved.clear();
    if (meant) { wake(false); return; }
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
      hostIdle(); wake(false);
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
      if (o.result && o.result.caps) c.later = null;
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
        // What became of a question about the keys comes with them, though.
        if (o.caps && typeof o.caps === "object" && !Array.isArray(o.caps)) c.later = o;
        if (JSON.stringify(known(o.caps)) === JSON.stringify(S.caps)) { if (o.keys) keysAre(o.keys); break; }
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
    // The helper found niri where this module saw something else: it has touched
    // nothing yet.
    if (S.desktop === "niri" && !NIRI) {
      S.caps = null; c.unavailable = NO_NIRI;
      stopProc(c); onEnd(c, "unavailable");
      return;
    }
    freshCaps(c, { caps: o.caps && typeof o.caps === "object" ? o.caps : {} });
  }
  // An answer is handled a moment after it was read, an event at once. When both came
  // together the event is the newer one: "ready" must not become "starting" again.
  function newest(c, r) { return c.later ? { caps: c.later.caps, keys: c.later.keys || r.keys } : r; }
  // The child's caps, from its greeting, a `caps` event, activate, recheck or
  // setup-run: {caps, keys?}.
  function freshCaps(c, r) {
    if (!r || !r.caps || typeof r.caps !== "object" || Array.isArray(r.caps)) throw new Error("unexpected answer");
    if (c.ended) return null;
    r = newest(c, r);
    S.caps = known(r.caps);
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
    // No question of GNOME's (keys, keyboard control) for a bar that cannot be shown.
    if (wanted && !c.active && !(hosted() && !process.env.DISPLAY)) return step(c, activateOp(), T.ACTIVATE, function (r) {
      c.active = true;
      if (!r || !r.caps || typeof r.caps !== "object" || Array.isArray(r.caps)) throw new Error("unexpected answer");
      r = newest(c, r);
      S.caps = known(r.caps);
      log("active: " + capsLine(r.caps));
      if (r.keys) keysAre(r.keys);
    });
    if (!wanted && c.active) {
      // Turned off right after a paste: the user's clipboard is still to be put
      // back, and only an active helper can. No key is armed any more.
      var left = S.loanAt + T.RESTORE - Date.now();
      if (left > 0 && c.ready) { timer(function () { settle(c); }, left); return null; }
      c.ready = c.limited = false; S.bound = []; S.active = 0; S.activeHud = false;
      hostEnd("Quick write is off");
      return step(c, { op: "deactivate" }, T.ACTIVATE, function () { c.active = false; S.saved.clear(); });
    }
    var why = unusable(S.caps);
    if (why) {
      limit(c, why);
      // KDE with key forwarding off: no modifier can be held, a function key can. That
      // it does is only seen once it is set (the `caps` event comes before the answer).
      if (on() && c.active && S.keys && missing(S.caps).every(function (n) { return n[0] === "keys"; })) tryOwn(c);
    } else {
      c.limited = false;
      // The rules for the HUD window come first and the hold keys only after
      // them; hudWindow() does not show the window without a ready helper.
      // The bar's own process comes before both, and only while Quick write is on:
      // a setup step alone needs no bar.
      if (c.active && !c.ready && hosted()) {
        if (on() && !hostReady()) return c.busy = hostUp().then(function () { c.busy = null; return c.ended ? null : settle(c); });
      }
      if (c.active && !c.ready && (!hosted() || on())) return step(c, prepareOp(), T.REQUEST, function () {
        if (unusable(S.caps)) return;
        c.ready = true;
        pulse(c);
        // The HUD may be on the screen already, or wait for this helper.
        if (hudAlive()) S.placeHud();
        if (on()) { sendKeys(); if (S.swallow) tell({ op: "swallow", keys: S.swallow }); }
      });
      works();
      if (c.ready && hosted() && on() && !hostReady()) hostKeep(); // off and on again while a paste ran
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
    if (keysOnly) why = notAdded(S.caps) || (S.could ? "the Quick write keys cannot be set right now" : why);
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
    hostIdle(); wake(false);
  }
  // One request to this child. Rejects on an error answer, the timeout or the
  // child's end (e.ended).
  function ask(c, req, ms) {
    return new Promise(function (resolve, reject) {
      var id = ++S.nextId, t;
      function fin() { clearTimeout(t); c.pending.delete(id); }
      c.pending.set(id, {
        wait: req.wait > 0, // it may take that long, and what is queued behind it too
        done: function (r) { fin(); if (req.wait > 0) { c.owes = !!r && r.deferred === true; c.backAt = Date.now(); } resolve(r); },
        fail: function (m, ended, refused, timeout) { fin(); var e = new Error(m); e.ended = ended === true; e.refused = refused === true; e.timeout = timeout === true; reject(e); },
      });
      t = timer(function () {
        c.pending.get(id).fail("no answer to " + req.op + " within " + ms + " ms", false, false, true);
        if (c.ready && !waits(c) && ++c.timeouts >= T.MAX_TIMEOUTS && !patient(c)) broken(c, "left " + c.timeouts + " requests in a row unanswered");
      }, ms);
      if (req.wait > 0) c.owes = true; // see grace()
      if (c.ended) { c.pending.get(id).fail("the Quick write helper ended", true); return; }
      try { c.proc.stdin.write(JSON.stringify(Object.assign({ id: id }, req)) + "\n"); } catch (e) { c.pending.get(id).fail(msgOf(e), true); }
    });
  }
  function cardUp() { return hudAlive() && S.hud.isVisible(); }
  // On a slow machine drawing a card can hold up the desktop, and with it the
  // helper, for seconds. While one is up it is given SLOW ms of silence.
  function patient(c) { return cardUp() && Date.now() - c.heard < T.SLOW; }
  // Is it busy with a request that was given its own, long time (`wait`)? GNOME's
  // helper does one after the other. Silence says nothing until that time is over;
  // killing it would lose the clipboard it is putting back.
  // The same behind a paste, which has a limit of its own (see paste()).
  function waits(c) { return c.pasting || Array.from(c.pending.values()).some(function (p) { return p.wait; }); }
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

  // ── the bar's process (caps.hud "host": GNOME) ────────────────────────────
  // js/quick_write_hud_host.js, run by this very binary under XWayland: see there
  // for the why and for the messages. Started once Quick write is on and the helper
  // is active, so before the first hold (it takes about a second); ended when
  // Quick write is turned off. One process shows one window: when upstream destroys
  // that window the process goes with it and the next one is started ahead.
  //
  // process.execPath is right for every install: Electron loads the app.asar that
  // lies next to it, and that is how this process found its own. A named profile
  // runs its own copy of the binary with its own resources link, the AppImage's
  // mount lives as long as this process, and Nix keeps binary and resources in one
  // directory. What the launcher script sets up is in our environment already.
  var HOST_PROTO = 1;
  // Switches of ours that the bar must have too: whether there is a sandbox (the
  // AppImage has none) and how this machine can draw.
  var HOST_SWITCHES = ["no-sandbox", "disable-gpu", "disable-gpu-compositing", "disable-gpu-sandbox", "use-gl", "use-angle", "disable-software-rasterizer"];
  var H = { host: null, starting: null, kids: [], fails: 0, why: "", retry: null, watching: false };
  function hosted() { return S.caps ? S.caps.hud === "host" : backend().name === "gnome-portal-bridge"; }
  function hostReady() { return !!H.host && H.host.ready; }
  function prepareOp() { return Object.assign({ op: "hud", action: "prepare" }, hosted() ? { pid: H.host.pid } : {}); }
  function hostForget() { H.why = ""; H.fails = 0; }
  // The bar's profile directory. The name says whose it is: this process by its
  // number, its start time (numbers are used again) and its pid namespace. Left
  // over is one whose app is gone; one of another profile or app that runs is not.
  // Normally the shell below has removed it already.
  function startOf(pid) {
    try { var t = _fs.readFileSync("/proc/" + pid + "/stat", "latin1"); return t.slice(t.lastIndexOf(")") + 2).split(" ")[19]; } catch (e) { return ""; }
  }
  function hostDir() {
    var ns = "0", base = process.env.XDG_RUNTIME_DIR || require("os").tmpdir();
    try { ns = _fs.readlinkSync("/proc/self/ns/pid").replace(/\D/g, "") || "0"; } catch (e) {}
    try {
      _fs.readdirSync(base).forEach(function (f) {
        var m = /^cdb-qw-hud-(\d+)-(\d+)-(\d+)-\w+$/.exec(f), old = _path.join(base, f);
        if (!m || m[1] !== ns || startOf(m[2]) === m[3]) return;
        try { var st = _fs.lstatSync(old); if (st.isDirectory() && st.uid === process.getuid()) _fs.rm(old, { recursive: true, force: true }, function () {}); } catch (e) {}
      });
    } catch (e) {}
    var dir = _fs.mkdtempSync(_path.join(base, "cdb-qw-hud-" + [ns, process.pid, startOf(process.pid) || "0"].join("-") + "-")), pipe = null;
    // The bar still writes into it while it ends, and this process may be gone by
    // then. So a small shell waits, without waking up, for the end of a pipe that only
    // the bar and its own processes hold, and removes the directory after them. More than
    // once: a process of Chromium's that closed the pipe early may write once more.
    try {
      var sh = _cp.spawn("/bin/sh", ["-c", 'while read -r x; do :; done; for n in 1 2 3 4 5 6; do rm -rf -- "$1"; sleep 1; done', "cdb-qw-hud-end", dir], { stdio: ["pipe", "ignore", "ignore"], detached: true });
      sh.on("error", function () {}); sh.unref();
      if (sh.pid) { pipe = sh.stdin; pipe.on("error", function () {}); }
    } catch (e) {}
    return { dir: dir, pipe: pipe };
  }

  // The app's code on disk as it was when this process started: the bar runs what is
  // there now. A package that was replaced may not know the bar at all, and would start
  // as a whole second Claude.
  function asarNow() {
    var fs = _fs;
    try { fs = require("original-fs"); } catch (e) {} // Electron's own shows app.asar as a folder
    try { var st = fs.statSync(_path.join(process.resourcesPath, "app.asar")); return st.size + ":" + st.mtimeMs; } catch (e) { return ""; }
  }
  var ASAR = asarNow();
  var UPDATED = "Claude was updated while it was running: restart it to use Quick write again";

  function hostSpawn() {
    var env = Object.assign({}, process.env, { CDB_QW_HUD_HOST: "1", GDK_BACKEND: "x11", XDG_SESSION_TYPE: "x11" });
    ["WAYLAND_DISPLAY", "WAYLAND_SOCKET", "ELECTRON_OZONE_PLATFORM_HINT", "ELECTRON_RUN_AS_NODE", "DESKTOP_STARTUP_ID", "XDG_ACTIVATION_TOKEN"].forEach(function (k) { delete env[k]; });
    var h = { proc: null, sock: null, dir: "", pid: 0, ready: false, trying: true, dead: false, ending: false, old: false, err: "", at: Date.now(), win: null, waits: new Map(), n: 0, onReady: null, greeted: false, pinged: false, beat: null };
    var own = hostDir();
    h.dir = own.dir;
    var args = ["--ozone-platform=x11", "--user-data-dir=" + h.dir, "--password-store=basic", "--disable-features=GlobalShortcutsPortal", "--disable-gpu-shader-disk-cache"];
    try {
      var line = require("electron").app.commandLine;
      HOST_SWITCHES.forEach(function (k) { if (line.hasSwitch(k)) { var v = line.getSwitchValue(k); args.push("--" + k + (v ? "=" + v : "")); } });
    } catch (e) {}
    H.host = h;
    try { h.proc = _cp.spawn(process.execPath, args, { stdio: ["ignore", "ignore", "ignore", "pipe", own.pipe || "ignore"], env: env }); }
    catch (e) { if (own.pipe) own.pipe.destroy(); hostGone(h, "could not start: " + codeOf(e)); return h; }
    if (own.pipe) own.pipe.destroy(); // our end; the bar has its own now
    h.pid = h.proc.pid; h.sock = h.proc.stdio[3];
    H.kids.push(h);
    var v8 = require("v8"), parts = [], size = 0;
    h.sock.on("data", function (d) {
      if (h.dead) return;
      parts.push(d); size += d.length;
      if (!h.greeted) {
        var first = Buffer.concat(parts), nl = first.indexOf(10), hi = null;
        if (nl < 0 && size <= 4096) return;
        try { hi = JSON.parse(first.toString("utf8", 0, nl)); } catch (e) {}
        if (!hi || hi.t !== "ready") { hostGone(h, "did not start with a ready line"); return; }
        h.greeted = true;
        parts = [first.subarray(nl + 1)]; size = parts[0].length;
        hostOn(h, hi);
      }
      while (size >= 4 && !h.dead) {
        if (parts[0].length < 4) parts = [Buffer.concat(parts)];
        var n = parts[0].readUInt32LE(0);
        if (n > MAX_LINE) { hostGone(h, "sent an over-long message"); return; }
        if (size < 4 + n) return;
        var all = parts.length > 1 ? Buffer.concat(parts) : parts[0], m = null;
        parts = [all.subarray(4 + n)]; size = parts[0].length;
        try { m = v8.deserialize(all.subarray(4, 4 + n)); } catch (e) {}
        if (!m || typeof m !== "object") { hostGone(h, "sent an unreadable message"); return; }
        hostOn(h, m);
      }
    });
    h.sock.on("error", function () {});
    h.sock.on("close", function () { hostGone(h, "closed its socket"); });
    h.proc.on("error", function (e) { if (!h.pid) H.kids = H.kids.filter(function (k) { return k !== h; }); hostGone(h, "could not run: " + codeOf(e)); });
    h.proc.on("exit", function (code, sig) {
      H.kids = H.kids.filter(function (k) { return k !== h; });
      clearTimeout(h.kill);
      hostGone(h, sig ? "signal " + sig : "exit " + code);
    });
    log("bar: started on X11 (pid " + h.pid + ")");
    return h;
  }
  function hostSend(h, m) {
    if (h.dead || !h.sock) return;
    var b = require("v8").serialize(m), head = Buffer.alloc(4);
    head.writeUInt32LE(b.length);
    try { h.sock.write(Buffer.concat([head, b])); } catch (e) {}
  }
  function hostOn(h, m) {
    switch (m.t) {
      case "ready":
        // Its v8 may be newer than ours: then we cannot read what it sends.
        if (m.proto !== HOST_PROTO || !(m.v8 <= require("v8").serialize(0)[1])) { h.old = true; hostGone(h, "is of another version"); return; }
        log("bar: screen " + m.width + " wide at scale " + m.factor);
        if (h.onReady) h.onReady(true);
        break;
      case "screen": log("bar: screen " + m.width + " wide at scale " + m.factor); break;
      case "loaded": var w = h.waits.get(m.id); h.waits.delete(m.id); if (w) w(m.err); break;
      case "pong": h.pinged = false; break;
      case "log": log("bar: " + String(m.m).slice(0, 300)); break;
      default: if (h.win) h.win(m);
    }
  }
  // It ended, or is to end: whoever waits for it is told, upstream's window is gone.
  function hostGone(h, why) {
    if (h.dead) return;
    h.dead = true; h.ready = false; h.err = why;
    if (H.host === h) H.host = null;
    if (!h.ending) log("bar: ended (" + why + ")");
    try { if (h.sock) h.sock.end(); } catch (e) {}
    // A socket that closes is its sign to leave; one that hangs is killed.
    if (h.pid && h.proc.exitCode === null && h.proc.signalCode === null) h.kill = timer(function () { try { h.proc.kill("SIGKILL"); } catch (e) {} }, T.GRACE);
    clearTimeout(h.beat);
    h.waits.forEach(function (f) { f("the Quick write bar ended"); }); h.waits.clear();
    if (h.win) h.win(null);
    if (h.onReady) h.onReady(false, why);
    else if (!h.ending && !h.trying) { hostFailed(h, why); hostKeep(); }
  }
  function hostFailed(h, why) {
    if (Date.now() - h.at >= T.STABLE) H.fails = 0;
    if (++H.fails < T.MAX_FAILS && !h.old) return;
    S.could = true; // Settings keeps the section and says why; opening it tries again
    H.why = h.old ? UPDATED : "the listening bar stopped " + T.MAX_FAILS + " times in a row (" + why + ")";
    log(H.why);
  }
  function hostEnd(why) {
    clearTimeout(H.retry); H.retry = null;
    var h = H.host;
    if (!h) return;
    h.ending = true;
    log("bar: stopping (" + why + ")");
    hostGone(h, why);
  }
  // Is there a use for a bar? Not while Quick write is off, given up, or without
  // what it needs of the desktop. What is still on the screen stays until it is hidden.
  function hostWanted() { return on() && hosted() && !(S.child && S.child.limited); }
  function hostIdle() {
    if (H.host && !hostWanted() && !cardUp()) hostEnd("Quick write cannot be used now");
  }
  // A bar that hangs is replaced like one that died, before the next hold if it can be.
  function hostPulse(h) {
    h.beat = timer(function () {
      if (h.dead) return;
      h.pinged = true;
      hostSend(h, { t: "ping" });
      h.beat = timer(function () { if (h.pinged) hostGone(h, "stopped answering"); else if (!h.dead) hostPulse(h); }, T.SLOW);
    }, T.IDLE);
  }
  // A bar that is ready, or the certainty (H.why, or Quick write is off) that there
  // is none. Never rejects.
  function hostUp() {
    if (hostReady() || H.why || !on()) return Promise.resolve();
    return H.starting || (H.starting = hostTry().then(function () { H.starting = null; }));
  }
  async function hostTry() {
    while (on() && !H.why && !hostReady()) {
      if (asarNow() !== ASAR) { S.could = true; H.why = UPDATED; log(H.why); return; }
      var h, err = "";
      try { h = hostSpawn(); } catch (e) { h = { at: Date.now(), dead: true }; err = "could not start: " + codeOf(e); }
      if (!err && !h.dead) err = await new Promise(function (resolve) {
        var t = timer(function () { h.onReady(false, "not there within " + T.HOST + " ms"); }, T.HOST);
        h.onReady = function (ok, why) { clearTimeout(t); h.onReady = null; resolve(ok ? "" : why); };
      });
      else if (!err) err = h.err;
      if (h.ending) return;
      if (err) {
        if (!h.dead && h.proc) { h.ending = true; hostGone(h, err); }
        hostFailed(h, err);
        if (!H.why) await new Promise(function (r) { timer(r, T.BACKOFF * Math.pow(4, H.fails - 1)); });
        continue;
      }
      h.ready = true; h.trying = false;
      log("bar: ready (pid " + h.pid + ")");
      hostWatch();
      hostPulse(h);
    }
  }
  // After one was lost: the next one ahead of the next hold, and the helper learns
  // its pid.
  function hostKeep() {
    if (!hostWanted() || H.retry) return;
    H.retry = timer(function () {
      H.retry = null;
      hostUp().then(function () {
        var c = S.child;
        if (!c || !c.active || !on()) return;
        if (H.why) { settle(c); return; }
        if (hostReady()) tell(prepareOp());
      });
    }, H.why ? 0 : T.BACKOFF);
  }
  // Light or dark as Claude is, which can differ from the desktop.
  function hostTheme() {
    try { if (H.host) hostSend(H.host, { t: "theme", dark: require("electron").nativeTheme.shouldUseDarkColors === true }); } catch (e) {}
  }
  function hostWatch() {
    if (H.watching) return;
    H.watching = true;
    try { require("electron").nativeTheme.on("updated", hostTheme); } catch (e) {}
  }

  // What upstream's HUD class gets instead of a BrowserWindow: the members that class
  // uses (and the page bridge under it), nothing else. Its calls in one go are sent
  // as one: hide() right after "give the focus back" never shows anything between.
  function hostedWindow(options) {
    var EventEmitter = require("events"), w = new EventEmitter(), wc = new EventEmitter();
    var pages = new Map(), calls = new Map(), h = null, out = [], due = false;
    var gone = false, visible = false, typing = false, wantFocus = false, focused = false, confirm = null;
    // A card that waits for Enter. GNOME lets no program take a key away from the app
    // under it: Enter would go there and replace the selected text with a new line. So
    // such a card has the keyboard while upstream wants Enter taken, and its keys
    // are reported like taken ones. To upstream it is not "focused", as on X11.
    var asks = false, card = false, refused = false, sent = "", heardFocus = false;
    function cardKeys() {
      var want = visible && !typing && asks && !refused && !!S.swallow && S.swallow.indexOf("return") >= 0;
      if (!asks || !visible) refused = false;
      if (want === card) { if (card && S.swallow.join() !== sent) state(); return; }
      card = want;
      if (card) { wantFocus = true; state(); wantFocus = false; sure(); } else { if (!typing) clearTimeout(confirm); state(); }
    }
    // Did GNOME give the window the keyboard?
    function sure() {
      clearTimeout(confirm);
      // It has it already, and says nothing new then: upstream draws an open box again
      // when something is added to it.
      if (focused) return;
      confirm = timer(function () {
        if (gone || !visible || focused) return;
        log("bar: GNOME did not give " + (typing ? "the box" : "a card") + " the keyboard");
        // What the user types next would go into the app under a box that looks ready.
        if (typing) crashed("focus"); else if (card) { refused = true; cardKeys(); }
      }, T.FOCUS);
    }
    function flush() {
      due = false;
      if (gone || !h) return;
      var list = out; out = [];
      list.forEach(function (m) { hostSend(h, m); });
    }
    function push(m) {
      if (gone) return;
      // Of several states in one go the last counts, and a wish for the keyboard stays.
      if (m.t === "state") out = out.filter(function (o) { if (o.t === "state" && o.focus && (m.typing || m.card)) m.focus = true; return o.t !== "state"; });
      out.push(m);
      if (!due) { due = true; queueMicrotask(flush); }
    }
    function state() {
      sent = card ? S.swallow.join() : "";
      push({ t: "state", visible: visible, typing: typing, card: card, keys: card ? S.swallow : [], focus: wantFocus });
    }
    function closed() {
      if (gone) return;
      gone = true; visible = typing = card = focused = false; clearTimeout(confirm);
      if (S.hud === w) { S.hud = null; S.placeHud = null; S.activeHud = false; }
      wc.emit("destroyed"); w.emit("closed");
    }
    // Upstream's own way for a card that cannot go on: it cancels it and destroys
    // the window (closed() then), a dictation goes on without a bar.
    function crashed(why) {
      if (gone) return;
      // Not the process' fault: it is not counted as a failure.
      if (why === "focus" && h) h.ending = true;
      wc.emit("render-process-gone", {}, { reason: why, exitCode: 0 });
      w.destroy();
    }
    function heard(m) {
      if (!m) { if (!gone) { h = null; crashed("host"); } return; }
      switch (m.t) {
        case "focused":
          if (focused === m.v) break;
          focused = m.v === true;
          if (focused) clearTimeout(confirm);
          // Of a card that is no box upstream hears nothing.
          if (focused ? typing : heardFocus) { heardFocus = focused; w.emit(focused ? "focus" : "blur"); }
          break;
        case "key":
          if (card && SWALLOW_KEYS[m.vk] === 1 && typeof m.down === "boolean") send({ kind: "swallowed", vk: m.vk, down: m.down });
          break;
        case "crashed": log("bar: its page ended (" + String(m.reason).slice(0, 60) + ")"); crashed("crashed"); break;
        case "page": answer(m, function () { return page(m); }); break;
        case "ipc": answer(m, function () { return call(m); }); break;
      }
    }
    function answer(m, fn) {
      var to = h;
      Promise.resolve().then(fn).then(function (v) { hostSend(to, { t: "reply", rid: m.rid, v: v }); })
        .catch(function (e) { hostSend(to, { t: "reply", rid: m.rid, err: msgOf(e) }); });
    }
    async function page(m) {
      var f = pages.get(new URL(m.url).protocol.slice(0, -1));
      if (!f) throw new Error("no such page");
      var r = await f({ url: m.url, initiatorOrigin: m.initiatorOrigin, method: "GET", headers: new Headers() });
      return { status: r.status || 500, headers: Array.from(r.headers), body: Buffer.from(await r.arrayBuffer()) };
    }
    // Upstream checks who calls by the frame: that is the top frame of the bar's page,
    // checked over there, with the address it really has.
    function call(m) {
      var f = calls.get(m.ch), v = m.ev || {};
      if (!f) throw new Error("no handler for " + m.ch);
      var frame = { url: String(v.url), origin: String(v.origin), parent: null, processId: v.processId, routingId: v.frameId, frameTreeNodeId: v.frameTreeNodeId };
      frame.top = frame;
      return f.apply(null, [{ sender: wc, senderFrame: frame, processId: v.processId, frameId: v.frameId }].concat(m.a));
    }
    var handle = Buffer.alloc(8);
    handle.writeBigInt64LE(BigInt(HUD_HANDLE));
    Object.assign(w, {
      webContents: wc,
      isDestroyed: function () { return gone; },
      isVisible: function () { return visible; },
      isFocused: function () { return typing && focused; },
      getNativeWindowHandle: function () { return Buffer.from(handle); },
      // A card that has the keyboard keeps it when it is shown again, as on X11.
      showInactive: function () { visible = true; state(); cardKeys(); },
      show: function () { visible = true; w.focus(); },
      focus: function () { typing = wantFocus = true; card = false; state(); wantFocus = false; sure(); },
      // The keyboard goes back to the app, the card stays.
      release: function () { if (!typing) return; typing = false; clearTimeout(confirm); state(); cardKeys(); },
      keysMoved: cardKeys,
      hide: function () { visible = typing = card = refused = false; clearTimeout(confirm); state(); setImmediate(hostIdle); },
      destroy: function () {
        if (gone) return;
        var old = h; h = null;
        closed();
        // Its process goes too: a page that crashed is not repaired in place.
        if (old && !old.dead) { old.win = null; hostGone(old, "its window was closed"); hostKeep(); }
      },
      setBounds: function (b) { push({ t: "bounds", width: b.width, height: b.height }); },
      setShape: function (rects) { push({ t: "shape", rects: rects }); },
      setIgnoreMouseEvents: function (v) { push({ t: "ignore", v: v === true }); },
      setAlwaysOnTop: function () {}, // it always is
    });
    var ready = hostUp().then(function () {
      if (gone) throw new Error("the window is closed");
      if (!hostReady() || H.host.win) throw new Error(H.why || "the Quick write bar is not there");
      h = H.host; h.win = heard;
      hostTheme();
      hostSend(h, { t: "create", options: { width: options.width, height: options.height, preload: options.webPreferences.preload } });
      flush();
    });
    ready.catch(function () {}); // loadURL() reports it
    Object.assign(wc, {
      isDestroyed: function () { return gone; },
      focus: function () {}, // with the window's
      setWindowOpenHandler: function () {}, // the bar opens none
      setBackgroundThrottling: function (v) { push({ t: "throttle", v: v === true }); },
      send: function (ch, v) {
        push({ t: "send", ch: ch, a: Array.prototype.slice.call(arguments, 1) });
        // What the page is to draw. A text that is only kept has nothing to confirm.
        if (v && typeof v === "object" && Array.isArray(v.buttons) && Array.isArray(v.keys)) { asks = v.buttons.length > 0 && v.bodyKind !== "kept"; cardKeys(); }
      },
      loadURL: async function (url) {
        await ready;
        var id = ++h.n, to = h;
        var err = await new Promise(function (resolve) {
          var t = timer(function () { to.waits.delete(id); resolve("not loaded within " + T.HOST + " ms"); }, T.HOST);
          to.waits.set(id, function (e) { clearTimeout(t); resolve(e); });
          hostSend(to, { t: "load", id: id, url: url });
        });
        if (err) throw new Error(err);
      },
      ipc: {
        handle: function (ch, f) { calls.set(ch, f); push({ t: "handle", ch: ch }); },
        removeHandler: function (ch) { if (calls.delete(ch)) push({ t: "unhandle", ch: ch }); },
        on: function () { throw new Error("no synchronous calls from the Quick write bar"); },
        removeAllListeners: function () {},
      },
      session: { protocol: { isProtocolHandled: function (s) { return pages.has(s); }, handle: function (s, f) { pages.set(s, f); } } },
    });
    S.hud = w; S.placeHud = function () {};
    return w;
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
        // In a hold the microphone is open: that does not wait.
        if (frozen && (held || !waits(c))) broken(c, "stopped answering" + (held ? " during a hold" : "")); else pulse(c);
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
  // {bound: [role], refused: {role: sentence}, detail: {role: {code, cost, owner, text,
  // wish, also}}} of set-keys, recheck and a `caps` event.
  function keysAre(r) {
    var refused = r && r.refused && typeof r.refused === "object" ? r.refused : {};
    S.bound = r && Array.isArray(r.bound) ? r.bound.filter(function (role) { return HOLD_KEYS[role] === 1; }) : [];
    S.refused = {}; S.chosen = {}; S.names = {}; S.detail = {};
    Object.keys(HOLD_KEYS).forEach(function (role) { if (typeof refused[role] === "string") S.refused[role] = clean(refused[role]).slice(0, 500); });
    // Keys picked in the desktop's own dialog: {role: {key, hold, name}}.
    var chosen = r && r.chosen && typeof r.chosen === "object" ? r.chosen : {};
    S.bound.forEach(function (role) {
      var k = chosen[role];
      if (!k || typeof k.key !== "string") return;
      S.chosen[role] = { key: clean(k.key).slice(0, 60), hold: k.hold === true };
      if (typeof k.name === "string") S.names[role] = k.name.slice(0, 60);
    });
    var detail = r && r.detail && typeof r.detail === "object" ? r.detail : {};
    ROLES.forEach(function (role) {
      var d = detail[role];
      if (!d || typeof d !== "object") return;
      S.detail[role] = {};
      ["code", "cost", "owner", "text", "wish", "also"].forEach(function (k) { if (typeof d[k] === "string") S.detail[role][k] = clean(d[k]).slice(0, 300); });
    });
    if (S.keys) { var p = plan(); ROLES.forEach(function (role) { if (p[role].clash) { S.refused[role] = p[role].clash; S.detail[role] = { code: "same-key" }; } }); }
    outcome();
  }
  // Every role upstream wants a key for is either bound or refused.
  function keysSettled() {
    return !S.keys || ROLES.every(function (role, i) { return S.keys[i] === "off" || S.bound.indexOf(role) >= 0 || role in S.refused; });
  }

  // ── the user's own hold keys (Settings > Extra > Custom Shortcuts) ──────────
  // js/custom_shortcuts_main.js stores and checks them and has them here as
  // {role: {name, cls, label}}. Per role: "off" in upstream's menu wins, then the own
  // key where the helper offers its class (caps.holdKeys.classes), then the menu.
  // A helper that names keys of its own without asking anybody (niri,
  // caps.holdKeys.defaults) has them count instead of the menu's.
  // A helper that does not say what it offers never gets one, and without one the
  // request is the same as ever.
  // GNOME (caps.holdKeys.confirm) keeps the keys itself and asks the user about every
  // change, in a window that has no time limit. What was asked (S.wish) stands in
  // every request until its outcome is there, and that is what gets stored.
  var ROLES = ["talk", "card", "dictate"];
  function ownKeys() { try { return globalThis.__cdbCustomShortcuts.holdKeys() || {}; } catch (e) { return {}; } }
  // Upstream's menus while Quick write is off, from its settings file.
  function menuKeys() { try { return globalThis.__cdbCustomShortcuts.menuKeys() || {}; } catch (e) { return {}; } }
  function holdCaps() {
    var h = S.caps && S.caps.holdKeys;
    return h && typeof h === "object" && h.classes && typeof h.classes === "object" ? h : null;
  }
  function sameKey(a, b) { return a.split("+").sort().join() === b.split("+").sort().join(); }
  function plan() {
    var h = holdCaps(), own = h ? ownKeys() : {}, menu = S.keys ? null : menuKeys(), out = {};
    ROLES.forEach(function (role, i) {
      var key = S.keys ? S.keys[i] : String(menu[role] || ""), k = own[role], p = out[role] = { send: key, source: key === "off" ? "off" : h && h.confirm === true ? "desktop" : "dropdown", label: "", clash: "" };
      if (key === "off" || !h) return;
      if (S.wish && S.wish[role]) { p.send = S.wish[role]; p.source = "own"; }
      // A question is about these alone. A stored key that GNOME did not take for
      // another mode is not proposed with them: refused, it would stop the whole change.
      else if (k && Object.hasOwn(h.classes, k.cls)) { p.send = (S.wish && S.names[role]) || k.name; p.source = "own"; p.label = k.label; }
      else if (h.confirm !== true && h.defaults && h.defaults[role]) { p.send = String(h.defaults[role]); p.source = "desktop"; p.label = p.send.toUpperCase(); }
    });
    // A menu that names a key the user gave to another mode: the own one keeps it.
    ROLES.forEach(function (role) {
      if (out[role].source !== "dropdown" && !(out[role].source === "desktop" && h.confirm !== true)) return;
      var other = ROLES.filter(function (o) { return out[o].source === "own" && sameKey(out[o].send, out[role].send); })[0];
      if (!other) return;
      out[role].clash = out[other].label + " is your own key for " + { talk: "Speak", card: "Type", dictate: "Dictate" }[other];
      out[role].send = "off";
    });
    return out;
  }
  function activateOp() {
    var h = holdCaps(), op = { op: "activate" };
    if (!h || h.confirm !== true || !S.keys) return op;
    var p = plan(), mine = ROLES.filter(function (role) { return p[role].source === "own"; });
    if (mine.length) op.keys = Object.fromEntries(mine.map(function (role) { return [role, p[role].send]; }));
    return op;
  }
  function keysOp() { var p = plan(); return { op: "set-keys", talk: p.talk.send, card: p.card.send, dictate: p.dictate.send }; }
  function sendKeys() {
    var c = S.child;
    if (!S.keys || !c || !c.ready) return;
    // Any set-keys ends the pause, and the key to record would not arrive.
    if (S.paused) { S.due = true; return; }
    return setKeys(c, keysOp());
  }
  function setKeys(c, op) {
    return ask(c, op, T.REQUEST).then(function (r) {
      if (S.asked && op.ask) S.asked.answered = true;
      keysAre(r);
      var line = "keys talk=" + op.talk + " card=" + op.card + " dictate=" + op.dictate + " -> bound " + JSON.stringify(r && r.bound) + ROLES.filter(function (role) { return (S.detail[role] || {}).code === "unchecked"; }).map(function (role) { return ", could not check " + role; }).join("") + Object.keys(S.refused).map(function (role) { return ", refused " + role + ": " + S.refused[role]; }).join("");
      if (line !== S.keysSaid) { S.keysSaid = line; log(line); }
    }, function (e) { log("set-keys failed: " + e.message); if (op.ask) asked("failed"); });
  }
  // Once per set of keys: a refused one is not asked for in a loop.
  function tryOwn(c) {
    var p = plan(), op = keysOp(), sig = JSON.stringify(op);
    if (c.tried === sig || S.paused || !ROLES.some(function (role) { return p[role].source === "own"; })) return;
    c.tried = sig;
    return setKeys(c, op);
  }
  // The outcome is still to come: a `caps` event brings it.
  function waiting() { return ROLES.some(function (role) { return !!S.detail[role] && S.detail[role].code === "pending"; }); }
  // ... from the user: a mode without a key meanwhile. One that has a key only waits
  // for the helper, which is reading GNOME's own shortcuts.
  function asking() { return ROLES.some(function (role) { return !!S.detail[role] && S.detail[role].code === "pending" && S.bound.indexOf(role) < 0; }); }
  // The end of a question: "applied", "declined", "refused" (nothing was asked, the
  // detail says why), "failed", "ended".
  function asked(how) {
    var a = S.asked;
    S.asked = S.wish = null;
    if (a) { log("own keys: " + how); a.done(how); }
  }
  // The desktop decides which keys it has: what it says after a question of the page's is
  // stored. Only what the question changed: the keys that were asked for, and one the
  // user typed into the desktop's window for another mode. Without such a question
  // nothing is: at a start GNOME proposes the stored keys by itself, and one it did not
  // get there may be in use on another desktop (one file for all). Its row says so.
  function outcome() {
    var h = holdCaps(), a = S.asked;
    if (!h || h.confirm !== true || !S.keys || !a || !a.answered || waiting()) return;
    var code = function (role) { return (S.detail[role] || {}).code; }, take = {};
    var bad = ROLES.some(function (role) { return S.detail[role] && S.detail[role].wish && ["declined", "changed"].indexOf(code(role)) < 0 && !!code(role); });
    var no = ROLES.some(function (role) { return code(role) === "declined"; });
    var own = ownKeys(), wish = S.wish || {};
    ROLES.forEach(function (role) {
      var k = own[role], name = S.names[role];
      if (bad || no || !name || (!wish[role] && k && !Object.hasOwn(h.classes, k.cls))) return;
      if (wish[role] || name !== (a.before[role] || (k ? k.name : (h.defaults || {})[role]))) take[role] = name;
    });
    if (Object.keys(take).length) { try { globalThis.__cdbCustomShortcuts.holdKeysChosen(take, h.defaults || {}); } catch (e) { log("own keys not stored: " + msgOf(e)); } }
    asked(bad ? "refused" : no ? "declined" : "applied");
  }
  // The stored keys changed, or (`wish`, {role: name}) the desktop is to be asked for
  // these. Resolves when that is over: how it ended, or "later" when nothing runs.
  function applyHoldKeys(wish) {
    var c = S.child, h = holdCaps(), was = S.paused;
    S.paused = S.due = false;
    if (!S.keys || !on() || !c || !c.active || !h) return resume(was).then(function () { return "later"; });
    if (h.confirm !== true || !wish) {
      // No key at all could be set before: one that can brings Quick write back. Only
      // set-keys ends the pause of the recording, and that is not certain to be sent.
      return Promise.resolve(c.ready ? setKeys(c, keysOp()) : resume(was).then(function () { return retryKeys(c); })).then(function () { return "applied"; });
    }
    asked("replaced");
    return new Promise(function (done) {
      S.wish = wish; S.asked = { done: done, answered: false, before: Object.assign({}, S.names) };
      setKeys(c, Object.assign(keysOp(), { ask: true }));
    });
  }
  // While a key is recorded the helper lets go of its own, or the page never sees
  // them. It ends by itself after 60 s, like the recording.
  function pauseKeys(yes) {
    var c = S.child;
    if (yes === true) {
      if (!on() || !c || !c.active || !holdCaps()) return Promise.resolve();
      S.paused = true;
      return ask(c, { op: "pause-keys", on: true }, T.REQUEST).then(function () {}, function (e) { log("pause-keys failed: " + e.message); });
    }
    var was = S.paused, due = S.due;
    S.paused = S.due = false;
    if (was && due && c && c.ready) return Promise.resolve(sendKeys());
    // A helper that came up during the recording has not had the user's own keys yet
    // (see settle): where only those can be held, nothing else would send them.
    return resume(was).then(function () { if (was && c && c === S.child && c.limited && !c.ended && on() && c.active && S.keys && S.caps && missing(S.caps).every(function (n) { return n[0] === "keys"; })) return tryOwn(c); });
  }
  // The helper takes its keys again, after a pause that was not ended by set-keys.
  function resume(was) {
    var c = S.child;
    return was && c && c.active ? ask(c, { op: "pause-keys", on: false }, T.REQUEST).then(function () {}, function (e) { log("pause-keys failed: " + e.message); }) : Promise.resolve();
  }
  // What the desktop offers, for the page: a passive look when nothing is known yet.
  function lookHoldKeys() {
    if (!provides() || S.caps || (S.noAt && Date.now() - S.noAt < T.NO_TTL)) return Promise.resolve();
    return looked(T.ANSWER);
  }
  // Per role: key (its name in requests), label (the desktop's own words for it, or ""),
  // source "own" | "dropdown" | "desktop" | "off", what the helper says about it.
  // classes is null where no own key can be used.
  function holdKeysStatus() {
    var h = provides() ? holdCaps() : null, p = plan(), roles = {};
    ROLES.forEach(function (role) {
      // A default of the helper's that is the user's own key for another mode: that key
      // is named, also while Quick write is off.
      var clash = h && p[role].source === "desktop" ? p[role].clash : "";
      var d = S.detail[role] || {}, r = p[role], live = S.bound.indexOf(role) >= 0, desk = !!h && h.confirm === true && r.source !== "off", own = r.source === "own";
      roles[role] = { key: desk ? S.names[role] || (S.chosen[role] ? "" : own ? r.send : (h.defaults || {})[role] || "") : clash ? String(h.defaults[role]) : r.clash ? S.keys ? S.keys[ROLES.indexOf(role)] : "" : r.send,
        label: desk && S.chosen[role] ? S.chosen[role].key : "", source: h || r.source === "off" ? r.source : "dropdown", bound: live, refused: S.refused[role] || clash,
        code: d.code || (clash ? "same-key" : ""), owner: d.owner || "", cost: d.cost || "", text: d.text || "", wish: d.wish || "", also: d.also || "" };
    });
    return { classes: h ? Object.assign({}, h.classes) : null, confirm: !!h && h.confirm === true, defaults: h && h.defaults ? Object.assign({}, h.defaults) : null, asking: asking(), paused: S.paused, roles: roles };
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
    // The box for a typed request on GNOME has the keyboard (another process of
    // ours): the answer is about the app it was opened for, whose field cannot be
    // read now.
    if (H.host && p.pid === H.host.pid) {
      p = Object.assign({ hwnd: 0, pid: 0, exe: "", bundleId: "", appName: "", window: null }, S.target, { verdict: "unreadable", elementId: "", takesText: false });
      if (!toInner(p.hwnd)) p.hwnd = 0;
    } else if (hosted() && p.hwnd && p.pid !== process.pid) S.target = { hwnd: p.hwnd, pid: p.pid, exe: p.exe, bundleId: p.bundleId, appName: p.appName, window: p.window };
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
  // GNOME's helper takes back a "failed" at a hold, a moment after it reported that.
  function pasteSettled(c, ms) {
    var failed = hosted() && pasteState(c) === "failed";
    if (failed) ms = Math.min(ms, T.AGAIN);
    var end = Date.now() + ms;
    if ((pasteState(c) !== "starting" && !failed) || ms <= 0) return Promise.resolve(pasteState(c));
    return new Promise(function (resolve) {
      var t = timer(resolve, ms);
      S.capsWait.push(function () { clearTimeout(t); resolve(); });
    }).then(function () { return pasteSettled(c, end - Date.now()); });
  }
  function probe() {
    var from = Date.now();
    if (S.locked) { log("probe refused: the screen is locked"); return Promise.resolve(toProbe(null)); }
    return request({ op: "probe" }, T.PROBE).then(function (r) {
      // The box for a typed request was closed a moment ago, and GNOME is still giving
      // the keyboard back to the app.
      if (!H.host || !r || r.pid !== H.host.pid) return r;
      return new Promise(function (go) { timer(go, 120); }).then(function () { return request({ op: "probe" }, Math.max(1, from + T.PROBE - Date.now())); });
    }).then(toProbe, function (e) {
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
    var c = S.child, own = hosted() ? ownFocused() : null;
    // GNOME's helper may not see our windows and take the app before them for the
    // active one: the text would land in Claude.
    if (own && Number(h) !== ownHandle(own)) { log("paste refused: Claude's own window is in front"); return Promise.resolve(false); }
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
    // GNOME: the bar's process does both. No program can move the keyboard between
    // other apps there; it goes back by itself when the box for typing closes.
    if (hudAlive() && S.hud.release) {
      if (h === HUD_HANDLE) S.hud.focus();
      else { S.hud.release(); if (h < HUD_HANDLE) focusOwn(h); }
      return;
    }
    if (h === HUD_HANDLE) { S.hudFocus = true; tell({ op: "focus", target: "hud" }); return; }
    S.hudFocus = false;
    var n = toInner(h);
    if (n) tell({ op: "focus", hwnd: n });
    else if (h < HUD_HANDLE && h > HUD_HANDLE - 1e6) focusOwn(h);
    else log("focus skipped: that window is not known any more");
  }
  function focusOwn(h) { try { require("electron").BrowserWindow.fromId(HUD_HANDLE - 1 - h).focus(); } catch (e) {} }
  function keysMoved() { if (hudAlive() && S.hud.keysMoved) S.hud.keysMoved(); }
  var METHODS = {
    sableOtterAvailable: function () { return available(); },
    sableOtterStart: function (cb) {
      var b = backend();
      log("start" + (b.bin ? " (" + b.name + ")" : ": no backend, " + b.why));
      if (!b.bin) { S.reason = b.why; throw new Error(b.why); }
      clearTimeout(S.linger); S.linger = null;
      S.cb = cb; S.started = true; S.parked = false; S.fails = 0; S.held = null; S.swallow = null; hostForget();
      if (S.child && S.child.greeted) settle(S.child); else launch();
    },
    sableOtterSetKeys: function (talk, card, dictate) {
      S.keys = [String(talk), String(card), String(dictate)];
      sendKeys();
    },
    sableOtterStop: function () {
      log("stop");
      asked("ended"); S.paused = S.due = false; S.keysSaid = "";
      S.started = false; S.cb = null; S.keys = null; S.bound = []; S.refused = {}; S.chosen = {}; S.names = {}; S.detail = {}; S.error = ""; S.swallow = null; S.held = null;
      clearTimeout(S.restart); S.restart = null;
      swallowOff();
      tell({ op: "set-keys", talk: "off", card: "off", dictate: "off" });
      wake(false);
      hostEnd("Quick write is off");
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
        // What is there is the user's: no question about our mark may be answered from
        // an earlier insert (S.copyGen) any more.
        if (S.unsaved) { S.unsaved = false; S.copyGen = 0; S.copied = ""; S.copyError = new Error("the clipboard could not be saved first"); log("clipboard copy refused: " + S.copyError.message); return; }
        // From the first try on: one that fails may have taken the clipboard too.
        S.copyGen = S.child ? S.child.gen : -1;
        return clipWrite([{ mime: "text/plain", text: text }], [MARK, HINT], "copy").then(function () { S.copyGen = S.child ? S.child.gen : -1; S.copied = text; }, function (e) { S.copyError = e; });
      });
      return true;
    },
    sableOtterSwallow: function (keys) {
      S.swallow = (Array.isArray(keys) ? keys : []).map(String);
      if (S.offAgain) swallowOff();
      tell({ op: "swallow", keys: S.swallow });
      keysMoved();
    },
    sableOtterSwallowOff: function () { S.swallow = null; swallowOff(); keysMoved(); },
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
    // Mute the other apps while dictating: claude-native's own (REAL) where it has
    // them. Without them nothing is muted, and upstream's unmute returns at once.
    sableOtterMuteOthers: function () {},
    sableOtterIsMuting: function () { return false; },
  };
  // Does this module serve the session? Decided for good by native().
  function provides() { return isWayland() && (S.ours === null ? !!backend().bin : S.ours); }
  // Upstream's init gate. Wayland: METHODS plus the REAL ones of claude-native,
  // or null when nothing here can serve this desktop (upstream then goes its own
  // way). X11: the real module.
  // A claude-native method on neither list (new in an upstream release) throws:
  // it may be X11 code, and a silent call into that would look like success.
  // On GNOME it is a promise while the Shell's version is not known yet: upstream's
  // init awaits it, as it awaits its own rollout flag.
  function native(real) {
    var gnome = isWayland() && deskKey() === "gnome" && !notGnome();
    if (!gnome || S.gnome) return decide(real);
    return shellKnown().then(helperKnows).then(function () { return decide(real); });
  }
  // Nobody could tell GNOME's version. Ours would run then, but on GNOME 46 and 47 its
  // helper refuses, and the run would be left with nobody. So the helper has to say that
  // it can serve (a passive look); if not, it is Anthropic's version that is left.
  function helperKnows() {
    if (S.gnome !== null || S.ours !== null || !backend().bin) return;
    return looked(T.ANSWER).then(function () {
      if (S.child && S.child.greeted) return;
      S.broken = S.reason || "the Quick write helper did not answer";
      log("no version of GNOME Shell, and our helper cannot serve (" + S.broken + ")");
      if (S.child) end("not needed");
    });
  }
  function decide(real) {
    var wl = isWayland(), r = wl ? route() : null;
    if (wl) S.route = r.now;
    var b = wl ? backend() : null;
    log("init: " + (wl ? "Wayland, " + (b.bin ? b.name : "left to upstream: " + b.why) : "X11, upstream's own native module"));
    if (!wl) return real;
    S.ours = !!b.bin && !!real && typeof real.watchVoiceoverStart === "function";
    if (!b.bin) { S.reason = b.why; return null; }
    // Nothing of ours or Anthropic's works without them: no other choice helps.
    if (!S.ours) { S.route = r.theirs ? "anthropic" : "none"; S.reason = S.broken = "claude-native has no microphone functions"; log(S.reason); return null; }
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
  // Turned on, and everything it needs is there: the helper is being activated, or the
  // bar's process starts (a second; up to four tries of T.HOST when it does not come).
  function starting() {
    var c = S.child;
    return !!(on() && c && c.greeted && !c.ready && !c.limited && S.caps && !unusable(S.caps));
  }
  function again() { return S.could || (S.parked && S.usable !== false); }
  function offered() {
    var yes = S.usable === true || S.fixable || starting() || again();
    var why = S.reason || "the helper did not answer in time";
    var how = S.parked && again() ? "yes, but off until it is turned off and on again (" + why + ")" : S.usable === true ? "yes" : starting() ? "yes, it is starting"
      : again() ? "yes, but it does not work right now (" + why + ")" : S.fixable ? "yes, once the user has done a step (" + why + ")" : "no (" + why + ")";
    once("avail:" + how, "available: " + how);
    return yes;
  }

  // The keys once more, not in the middle of something. Resolves in time for the
  // page, also when the helper takes longer.
  function retry(c, now) {
    // Not under a recorder, and not while the desktop asks the user about the keys.
    if (S.retrying || S.held || S.paused || waiting() || cardUp() || now - S.retryAt < T.NO_TTL) return S.retrying || Promise.resolve();
    S.retryAt = now;
    log("trying the keys again");
    S.retrying = Promise.race([retryKeys(c), new Promise(function (r) { timer(r, T.ANSWER); })]).then(function () { S.retrying = null; });
    return S.retrying;
  }
  async function retryKeys(c) {
    hostForget();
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
  function clipAsk(req, okShape, wait, ms) {
    return request(req, ms || 0, wait).then(function (r) {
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
  // GNOME's helper may first have to open its session again, through a portal that can
  // be slow: for a restore it is told how long it has (`wait`), and is given that long.
  // To that helper `wait` also means "the user's own": it keeps what it cannot put back
  // in time, says `deferred` and does it later. So never with a copy of ours. Nothing
  // tells when that is done.
  function longWait() { return hosted() ? { wait: T.CLIPWAIT } : {}; }
  function restored(r) {
    var later = !!r && r.deferred === true;
    if (later) log("the helper puts the user's clipboard back later");
    // Turned off now, the helper stays active a little longer for it (see settle).
    S.loanAt = later ? Date.now() : 0; S.copyGen = 0; S.copied = "";
  }
  function clipWrite(items, markers, what, wait) {
    var size = items.reduce(function (n, i) { return n + (i.text || i.base64 || "").length; }, 0);
    log("clipboard " + what + ": " + size + " characters, " + items.length + " format(s), " + markers.length + " marker(s)");
    function go() {
      var more = what === "restore" ? longWait() : {};
      return clipAsk(Object.assign({ op: "clip-write", items: items, markers: markers }, more), null, wait, more.wait);
    }
    // Writing twice is harmless: once more when the helper died under it.
    return (what === "restore" ? firm(go) : go().catch(function (e) { if (e.ended !== true) throw e; return go(); })).then(function (r) { S.copyError = null; return r; });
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
        S.lastClip = "has"; S.unsure = false;
        var is = function (r) { return typeof r.has === "boolean"; };
        try {
          // The mark is asked for before a restore, which has all the time.
          var mine = name === MARK && S.copyGen;
          var r = await (mine ? firm : function (f) { return f(); })(async function () {
            var r = await clipAsk({ op: "clip-has", format: name }, is, name === MARK ? T.CLIPWAIT : 0);
            if (!mine || r.has || !S.child) return r;
            // GNOME keeps the text without the mark when its helper's session is over,
            // some seconds after the last request. Upstream can ask later than that: it
            // first waits up to 3 s for the cursor to move.
            if (S.copyGen === S.child.gen) return hosted() && S.copied ? { has: (await clipAsk({ op: "clip-read-text" }, function (x) { return typeof x.text === "string"; })).text === S.copied } : r;
            // Our text went away with the helper that offered it. If nothing took its
            // place, the user's clipboard is still to be put back.
            return { has: (await clipAsk({ op: "clip-read" }, function (x) { return Array.isArray(x.items); })).items.length === 0 };
          });
          S.unsaved = false;
          // S.copied stays: the late question of one insert can come after the next one
          // has copied its text. The restore and the next copy replace it.
          return r.has;
        } catch (e) {
          // Nobody can tell any more, and our text was the last that was known.
          // Another helper than the one that wrote it, and GNOME does not tell it what is
          // there: then it may as well be the user's, and clear() leaves it alone.
          if (mine) { S.unsure = e.refused === true && !!S.child && S.copyGen !== S.child.gen; return true; }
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
        // The helper is there but cannot read it: the insert may go on. This is no empty
        // clipboard: upstream would clear it afterwards. Nothing is written back then.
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
        if (!w.items.length && w.saved) {
          // The panel shows it: nobody else tells the user.
          S.error = "What you had copied before the last text could not be read, so it was not put back";
          restored(null);
          return;
        }
        if (!w.items.length) throw new Error("nothing left to write");
        if (!w.saved) return clipWrite(w.items, w.markers, "write");
        var done = null;
        S.loanAt = Date.now();
        // Whatever the reason of a failure.
        try { done = await clipWrite(w.items, w.markers, "restore", T.CLIPWAIT); }
        catch (e) { await lastResort(list, e); }
        S.saved.clear(); restored(done);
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
    // The end of an insert as well: the user's clipboard was empty before it. Upstream
    // does not await this one: it must not reject.
    clear: function () {
      return clip(function () {
        if (S.unsure) { log("clipboard not cleared: it is not known whose it is"); restored(null); return; }
        var more = longWait();
        S.loanAt = Date.now();
        return clipAsk(Object.assign({ op: "clip-clear" }, more), null, more.wait, more.wait).then(restored, function () { restored(null); });
      }).then(function () {}, function () {});
    },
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
  // on Wayland when this very key was bound for the role ("talk" or "card"). An own
  // key of the user's is named instead: one of upstream's names is worded by
  // upstream, any other text is shown as it is, a cap per "+". "" = do not name it:
  // refused, press to start and stop (nothing is held), no helper.
  var UPSTREAMS = ["right-control", "right-shift", "right-option", "right-control+right-shift"];
  function keyHint(role, upstreamText) {
    if (!provides()) return upstreamText;
    var bound = !!S.caps && S.bound.indexOf(role) >= 0, ok = bound && S.caps.keys === "modifier", k = ok && plan()[role];
    if (bound && !ok && holdCaps() && S.chosen[role] && S.chosen[role].hold) return S.chosen[role].key;
    if (k && (k.source === "own" || k.source === "desktop")) return UPSTREAMS.indexOf(k.send) >= 0 ? k.send : k.label.replace(/ \+ /g, "+").replace(/Right|Left/g, function (w) { return w.toLowerCase(); });
    if (!ok) once("hint:" + role, "no key hint for " + role + " on this desktop");
    return ok ? upstreamText : "";
  }

  // ── HUD window ────────────────────────────────────────────────────────────
  // The factory behind upstream's `new BrowserWindow(...)` for the HUD.
  function hudWindow(electron, options) {
    var wl = provides();
    log("HUD window: " + (!wl ? "upstream's own" : hosted() ? "in the bar's own process" : "title \"" + HUD_TITLE + "\""));
    if (!wl) return new electron.BrowserWindow(options);
    if (hosted()) return hostedWindow(options);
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
    S.yesAt = 0; S.noAt = 0; hostForget();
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
    // caps.setup: what is needed. caps.actions: the same shape, what is only possible.
    var list = [].concat(S.caps && Array.isArray(S.caps.setup) ? S.caps.setup : [], S.caps && Array.isArray(S.caps.actions) ? S.caps.actions : []);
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
    Object.keys(BINS).forEach(function (n) { supported = supported.concat(BINS[n][2]); });
    supported = supported.filter(function (d) { return !(d === "sway" && !SWAY || d === "niri" && !NIRI); });
    // provided: this module, not upstream's native code, serves the session.
    // usable: null = no helper has looked yet.
    // upstream: Anthropic's own route is the one that can run here. Whether it does
    // is Anthropic's answer (its rollout, KDE's portals), not known here.
    // route: who provides it in this run of the app, "none" for nobody. choice: both
    // could; then defaultRoute is what counts without a stored value. routeLock:
    // "environment" | "file" | "" - who else decides. canExtra ignores all of that;
    // extraWhy is why it is false. desktopKey: "kde" | "gnome" | "".
    // offered: what available() says of a helper that has looked, so whether upstream
    // draws its section. starting: "yes", "again" (the bar did not come at first), or "".
    // xwayland: is there an X display. helperBroken: nothing serves only because our
    // helper for this desktop is missing or does not run.
    var b = backend(), served = provides() && !!b.bin, r = route(), wl = isWayland();
    var up = wl && !provides() && r.theirs;
    return { route: wl ? r.now : "anthropic", choice: wl && r.both, canExtra: wl && !!r.helper.bin, canAnthropic: !wl || r.theirs, defaultRoute: wl ? standard(r.key) : "", routeLock: wl ? r.lock : "",
      desktopKey: r.key, extraWhy: wl && !r.helper.bin ? clean(r.helper.why) : "", gnomeVersion: S.gnome ? clean(S.gnome) : "", helperBroken: wl && !switchedOff() && !!r.helper.broken, provided: served, upstream: up, offered: S.usable === true || S.fixable || starting() || again(), starting: starting() ? hosted() && H.fails ? "again" : "yes" : "", xwayland: !!process.env.DISPLAY, usable: !served || (S.parked && S.usable === null) ? false : S.usable, supported: supported, wayland: isWayland(), switchedOff: switchedOff(), backend: b.name, desktop: clean(S.desktop) || (served ? compositor().toLowerCase() : ""), started: S.started, running: !!(c && c.ready), active: !!(c && c.active), failed: S.parked, temporary: served && S.could && !S.parked && !(c && c.ready) && S.usable !== true, reason: clean(isWayland() && !b.bin ? b.why : S.reason), bound: S.bound.slice(), refused: Object.assign({}, S.refused), chosen: Object.assign({}, S.chosen), holdKeys: holdKeysStatus(), error: S.error, axLease: AX_LEASE, locked: S.locked, caps: S.caps ? tidy(S.caps) : null };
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
    applyHoldKeys: applyHoldKeys,
    pauseKeys: pauseKeys,
    lookHoldKeys: lookHoldKeys,
  });
})();
