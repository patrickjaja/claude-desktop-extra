/*
 * custom_shortcuts_main.js - main-process half of Custom Shortcuts (issues
 * #350, #352). Embedded by patches/community/add_feature_custom_shortcuts.nim.
 *
 * Manages:
 *   - Config persistence under `customShortcuts` in
 *     <userData>/claude-desktop-extra.json (.jsonc overrides and locks).
 *   - Accelerator normalization, modifier + reserved-chord + duplicate checks.
 *   - Layout-aware in-app matching via webContents.on("before-input-event").
 *   - Optional Electron globalShortcut registration (on X11, XWayland, and
 *     Wayland sessions with org.freedesktop.portal.GlobalShortcuts); on KDE
 *     Plasma Wayland the keys come straight from kglobalaccel instead.
 *   - Sender-guarded cdb-shortcuts:* IPCs for Settings -> Extra -> Custom
 *     Shortcuts and the Community Features switch.
 *   - globalThis.__cdbCustomShortcuts.trigger(actionId, source) for the CLI /
 *     Unix socket trigger (--trigger-shortcut).
 *
 * SECURITY: the renderer is remote claude.ai code. Every IPC handler runs
 * behind globalThis.__cdbSenderGuard (fail-closed) and re-validates every
 * argument shape and accelerator string on the main side.
 */
;/*__CDB_CUSTOM_SHORTCUTS__*/(function () {
  "use strict";
  if (typeof process === "undefined" || process.platform !== "linux") return;
  if (globalThis.__cdbCustomShortcutsMain) return;
  globalThis.__cdbCustomShortcutsMain = true;

  var _electron = require("electron");
  var _app = _electron.app;
  var _ipc = _electron.ipcMain;
  var _bw = _electron.BrowserWindow;
  var _wc = _electron.webContents;
  var _gs = _electron.globalShortcut;
  var _fs = require("fs");
  var _path = require("path");
  var _cp = require("child_process");
  var _URL = require("url").URL;

  var PAGE_SRC = "__CDB_SHORTCUTS_PAGE_SRC__";
  var PREF_KEY = "customShortcuts";
  var JSONC_NAME = "claude-desktop-extra.jsonc";
  var JSON_NAME = "claude-desktop-extra.json";
  var RECORDING_TTL_MS = 60000;
  var PORTAL_TIMEOUT_MS = 2500;

  var ACTIONS = [
    {
      id: "voiceMode",
      slug: "voice-mode",
      title: "Voice mode in current chat",
      description: "Open or exit Voice mode in the chat you have open.",
      focusWindow: true
    },
    {
      id: "newVoiceChat",
      slug: "new-voice-chat",
      title: "New voice chat",
      description: "Open a new chat thread and start Voice mode immediately.",
      focusWindow: true
    },
    {
      id: "readAloud",
      slug: "read-aloud",
      title: "Read aloud latest reply",
      description: "Start, pause, or resume Read Aloud on Claude's newest reply.",
      focusWindow: false
    },
    {
      id: "sendNow",
      slug: "send-now",
      title: "Send queued message now",
      description: "Click \"Send now\" on a queued message so Claude reads it immediately instead of waiting for the current turn.",
      focusWindow: false
    },
    {
      // Runs in this process (cancelQuickWrite), never in the page. The key is
      // pressed while another app has the focus, so there is no in-app scope.
      id: "cancelQuickWrite",
      slug: "cancel-quick-write",
      title: "Cancel Quick write",
      description: "Cancel a running Quick write: nothing is typed. For when another app takes Escape. " +
        "Global only, and the key is held all the time, not only while you dictate. " +
        "It works while you hold the Quick write key, after you let go, and with a card open.",
      focusWindow: false,
      globalOnly: true,
      exampleKey: "Q"
    },
    {
      // Runs in this process (stopComputerUse), never in the page. Claude works
      // in other apps then, so there is no in-app scope.
      id: "stopComputerUse",
      slug: "stop-computer-use",
      title: "Stop Computer Use",
      description: "Stop Computer Use while Claude is working, like Escape does. For desktops where Escape does not stop it, " +
        "for example GNOME and niri, or when you want another key. " +
        "Global only, and the key is held all the time, not only while Claude works.",
      focusWindow: false,
      globalOnly: true,
      exampleKey: "J"
    }
  ];

  var ACTION_BY_ID = Object.create(null);
  var ACTION_BY_SLUG = Object.create(null);
  ACTIONS.forEach(function (a) {
    ACTION_BY_ID[a.id] = a;
    ACTION_BY_SLUG[a.slug] = a;
  });

  function lookupAction(key) {
    return (typeof key === "string" && Object.prototype.hasOwnProperty.call(ACTION_BY_ID, key))
      ? ACTION_BY_ID[key] : null;
  }
  function lookupActionAny(key) {
    if (typeof key !== "string") return null;
    if (Object.prototype.hasOwnProperty.call(ACTION_BY_ID, key)) return ACTION_BY_ID[key];
    if (Object.prototype.hasOwnProperty.call(ACTION_BY_SLUG, key)) return ACTION_BY_SLUG[key];
    return null;
  }

  var ALLOWED_FALLBACK_ORIGINS = [
    "https://claude.ai",
    "https://preview.claude.ai",
    "https://claude.com",
    "https://preview.claude.com",
    "app://localhost"
  ];

  // Queued logger: __cdbDiag is installed on upstream `ready`.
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
    var line = "[custom-shortcuts] " + m;
    if (logQueue && typeof globalThis.__cdbDiag !== "function") { logQueue.push(line); return; }
    flushLog();
    emitLog(line);
  }
  try {
    if (_app && typeof _app.whenReady === "function") {
      _app.whenReady().then(function () { setTimeout(flushLog, 0); }, function () {});
    }
  } catch (e) { setTimeout(flushLog, 0); }

  function originAllowed(rawUrl) {
    var sg = globalThis.__cdbSenderGuard;
    if (sg && typeof sg.originAllowed === "function") return sg.originAllowed(rawUrl);
    try {
      var u = new _URL(String(rawUrl || ""));
      var o = u.origin;
      if (!o || o === "null") o = u.protocol + "//" + u.host;
      return ALLOWED_FALLBACK_ORIGINS.indexOf(o) >= 0;
    } catch (e) {
      return false;
    }
  }

  function isEligibleUrl(rawUrl) {
    var s = String(rawUrl || "");
    if (!originAllowed(s)) return false;
    if (/^app:\/\/localhost\/setup-desktop-3p(?:[\/?#]|$)/i.test(s)) return false;
    if (/quick_window\/quick-window\.html(?:[?#]|$)/i.test(s)) return false;
    return true;
  }

  function okSender(ev) {
    var sg = globalThis.__cdbSenderGuard;
    if (!sg || typeof sg.okSender !== "function") return false;
    return sg.okSender(ev) === true;
  }

  function userDir() {
    try { return _app.getPath("userData"); } catch (e) { return null; }
  }

  function pathFor(name) {
    try { (globalThis.__cdbCfgMigrate || function () {})(); } catch (e) {}
    var d = userDir();
    return d ? _path.join(d, name) : null;
  }

  // String-aware JSONC comment + trailing-comma scanner matching __cdbEx_strip().
  function stripComments(s) {
    var src = String(s || "");
    var out = "", inStr = false, i = 0;
    while (i < src.length) {
      var c = src[i];
      if (inStr) {
        out += c;
        if (c === "\\" && i + 1 < src.length) { out += src[i + 1]; i++; }
        else if (c === '"') inStr = false;
        i++;
        continue;
      }
      if (c === '"') { inStr = true; out += c; i++; continue; }
      if (c === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
      if (c === "/" && src[i + 1] === "*") {
        i += 2;
        while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) i++;
        i += 2;
        continue;
      }
      if (c === ",") {
        var j = i + 1;
        while (j < src.length) {
          if (src[j] === " " || src[j] === "\t" || src[j] === "\r" || src[j] === "\n") { j++; continue; }
          if (src[j] === "/" && src[j + 1] === "/") { while (j < src.length && src[j] !== "\n") j++; continue; }
          if (src[j] === "/" && src[j + 1] === "*") {
            j += 2;
            while (j < src.length && !(src[j] === "*" && src[j + 1] === "/")) j++;
            j += 2;
            continue;
          }
          break;
        }
        if (src[j] === "}" || src[j] === "]") { i++; continue; }
      }
      out += c;
      i++;
    }
    return out;
  }

  function readFileJson(p) {
    try {
      if (!p || !_fs.existsSync(p)) return null;
      var stripped = stripComments(_fs.readFileSync(p, "utf8"));
      var v = stripped.trim() ? JSON.parse(stripped) : {};
      return (v && typeof v === "object" && !Array.isArray(v)) ? v : null;
    } catch (e) {
      return null;
    }
  }

  // --- Accelerator normalization and validation ----------------------------

  var MOD_ALIASES = {
    ctrl: "Ctrl",
    control: "Ctrl",
    commandorcontrol: "Ctrl",
    cmdorctrl: "Ctrl",
    alt: "Alt",
    option: "Alt",
    shift: "Shift",
    super: "Super",
    meta: "Super",
    command: "Super",
    cmd: "Super"
  };

  var NAMED_KEY_ALIASES = {
    space: "Space",
    tab: "Tab",
    backspace: "Backspace",
    delete: "Delete",
    del: "Delete",
    insert: "Insert",
    ins: "Insert",
    enter: "Return",
    return: "Return",
    up: "Up",
    arrowup: "Up",
    down: "Down",
    arrowdown: "Down",
    left: "Left",
    arrowleft: "Left",
    right: "Right",
    arrowright: "Right",
    home: "Home",
    end: "End",
    pageup: "PageUp",
    pagedown: "PageDown",
    plus: "Plus",
    minus: "-",
    equal: "=",
    comma: ",",
    period: ".",
    slash: "/",
    backslash: "\\",
    semicolon: ";",
    quote: "'",
    backquote: "`",
    bracketleft: "[",
    bracketright: "]",
    numdec: "numdec",
    numadd: "numadd",
    numsub: "numsub",
    nummult: "nummult",
    numdiv: "numdiv"
  };

  var PUNCT_CODE = {
    "-": "Minus",
    "=": "Equal",
    ",": "Comma",
    ".": "Period",
    "/": "Slash",
    "\\": "Backslash",
    ";": "Semicolon",
    "'": "Quote",
    "`": "Backquote",
    "[": "BracketLeft",
    "]": "BracketRight"
  };

  var NAMED_PUNCT = new Set(["-", "=", ",", ".", "/", "\\", ";", "'", "`", "[", "]"]);

  var RESERVED_CHORDS = new Set([
    "Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+A", "Ctrl+Z", "Ctrl+Y",
    "Ctrl+W", "Ctrl+Q", "Ctrl+N", "Ctrl+T", "Ctrl+R", "Ctrl+F",
    "Ctrl+P", "Ctrl+D", "Ctrl+,", "Ctrl+Tab", "Ctrl+Shift+Tab",
    "Ctrl+Shift+I", "Ctrl+Alt+I", "Ctrl+Shift+T", "Ctrl+Shift+J",
    "Ctrl+Alt+Space", "Ctrl+Shift+P", "Ctrl+Shift+R",
    "Alt+F4", "F5", "F11", "F12"
  ]);

  function splitShortcutTokens(raw) {
    var str = String(raw || "").trim();
    if (!str) return [];
    // Handle a trailing "+" such as "Ctrl++" by converting "++" -> "+Plus" before split.
    if (str.slice(-2) === "++") str = str.slice(0, -1) + "Plus";
    return str.split("+").map(function (p) { return p.trim(); }).filter(function (p) { return p.length > 0; });
  }

  // anyKey: also read chords that a custom shortcut may not use.
  function parseAccelerator(raw, anyKey) {
    var trimmed = String(raw || "").trim();
    if (!trimmed) return { ok: true, empty: true, canonical: "", electron: "" };
    if (trimmed.length > 80) return { ok: false, error: "Shortcut string is too long" };

    var parts = splitShortcutTokens(trimmed);
    if (!parts.length) return { ok: false, error: "Invalid shortcut format" };

    var mods = { ctrl: false, alt: false, shift: false, super: false };
    var key = null;

    for (var i = 0; i < parts.length; i++) {
      var tok = parts[i];
      var low = tok.toLowerCase();
      if (low === "altgr" || low === "altgraph") {
        return { ok: false, error: "AltGr cannot be used in a custom shortcut" };
      }
      if (Object.prototype.hasOwnProperty.call(MOD_ALIASES, low)) {
        var mName = MOD_ALIASES[low];
        if (mName === "Ctrl") mods.ctrl = true;
        else if (mName === "Alt") mods.alt = true;
        else if (mName === "Shift") mods.shift = true;
        else if (mName === "Super") mods.super = true;
        continue;
      }
      if (key !== null) {
        return { ok: false, error: "Only one non-modifier key is allowed per shortcut" };
      }
      if (/^[a-zA-Z]$/.test(tok)) {
        key = tok.toUpperCase();
      } else if (/^[0-9]$/.test(tok)) {
        key = tok;
      } else if (/^f([1-9]|1[0-9]|2[0-4])$/i.test(tok)) {
        key = "F" + tok.slice(1);
      } else if (/^num[0-9]$/i.test(tok)) {
        key = "num" + tok.slice(3);
      } else if (Object.prototype.hasOwnProperty.call(NAMED_KEY_ALIASES, low)) {
        key = NAMED_KEY_ALIASES[low];
      } else if (NAMED_PUNCT.has(tok)) {
        key = tok;
      } else {
        return { ok: false, error: "Unsupported key \"" + tok + "\"" };
      }
    }

    if (!key) {
      return { ok: false, error: "Press a non-modifier key together with a modifier" };
    }
    if (key === "Esc" || key === "Escape") {
      return { ok: false, error: "Escape cannot be used as a shortcut key" };
    }

    var isFnKey = /^F([1-9]|1[0-9]|2[0-4])$/.test(key);
    var hasPrimaryMod = mods.ctrl || mods.alt || mods.super;
    if (!hasPrimaryMod && !isFnKey) {
      return {
        ok: false,
        error: mods.shift
          ? "Add Ctrl, Alt, or Super (Shift alone interferes with typing)"
          : "Add a modifier key like Ctrl or Alt (or use a function key)"
      };
    }

    var modList = [];
    var electronModList = [];
    if (mods.ctrl) { modList.push("Ctrl"); electronModList.push("Control"); }
    if (mods.alt) { modList.push("Alt"); electronModList.push("Alt"); }
    if (mods.shift) { modList.push("Shift"); electronModList.push("Shift"); }
    if (mods.super) { modList.push("Super"); electronModList.push("Super"); }

    var canonical = modList.concat([key]).join("+");
    var electronAccel = electronModList.concat([key]).join("+");

    if (!anyKey && RESERVED_CHORDS.has(canonical)) {
      return {
        ok: false,
        error: "\"" + canonical + "\" is reserved for standard app or editing shortcuts"
      };
    }

    return {
      ok: true,
      empty: false,
      canonical: canonical,
      electron: electronAccel,
      ctrl: mods.ctrl,
      alt: mods.alt,
      shift: mods.shift,
      super: mods.super,
      key: key
    };
  }

  function normalizeBindingSpec(raw) {
    if (typeof raw === "string") {
      var parsedStr = parseAccelerator(raw);
      return {
        accelerator: parsedStr.ok && !parsedStr.empty ? parsedStr.canonical : "",
        scope: "app",
        invalidRaw: parsedStr.ok ? null : raw
      };
    }
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      var scope = raw.scope === "global" ? "global" : "app";
      var parsedObj = parseAccelerator(typeof raw.accelerator === "string" ? raw.accelerator : "");
      return {
        accelerator: parsedObj.ok && !parsedObj.empty ? parsedObj.canonical : "",
        scope: scope,
        digitShifted: raw.digitShifted === true,
        invalidRaw: parsedObj.ok ? null : String(raw.accelerator || "")
      };
    }
    return { accelerator: "", scope: "app", invalidRaw: null };
  }

  function readMergedConfig() {
    var jsonc = readFileJson(pathFor(JSONC_NAME));
    var json = readFileJson(pathFor(JSON_NAME));

    var jcRaw = jsonc ? jsonc[PREF_KEY] : undefined;
    var jsRaw = json ? json[PREF_KEY] : undefined;

    var enabled = false;
    var enabledLocked = false;
    var enabledSource = "default";

    if (typeof jcRaw === "boolean") {
      enabled = jcRaw;
      enabledLocked = true;
      enabledSource = "jsonc-locked";
    } else if (jcRaw && typeof jcRaw === "object" && !Array.isArray(jcRaw) && typeof jcRaw.enabled === "boolean") {
      enabled = jcRaw.enabled;
      enabledLocked = true;
      enabledSource = "jsonc-locked";
    } else if (jsRaw && typeof jsRaw === "object" && !Array.isArray(jsRaw) && typeof jsRaw.enabled === "boolean") {
      enabled = jsRaw.enabled;
      enabledSource = "json";
    }

    var jcBindings = (jcRaw && typeof jcRaw === "object" && !Array.isArray(jcRaw) &&
      jcRaw.bindings && typeof jcRaw.bindings === "object" && !Array.isArray(jcRaw.bindings))
      ? jcRaw.bindings : null;
    var jsBindings = (jsRaw && typeof jsRaw === "object" && !Array.isArray(jsRaw) &&
      jsRaw.bindings && typeof jsRaw.bindings === "object" && !Array.isArray(jsRaw.bindings))
      ? jsRaw.bindings : null;

    var bindings = Object.create(null);
    var seenAccels = Object.create(null);

    // Resolve .jsonc-locked bindings first so an unlocked .json entry never
    // steals or nullifies a locked .jsonc chord on collision.
    var orderedActions = ACTIONS.slice().sort(function (a, b) {
      var la = (jcRaw === false || (jcBindings && Object.prototype.hasOwnProperty.call(jcBindings, a.id))) ? 0 : 1;
      var lb = (jcRaw === false || (jcBindings && Object.prototype.hasOwnProperty.call(jcBindings, b.id))) ? 0 : 1;
      return la - lb;
    });

    orderedActions.forEach(function (act) {
      var id = act.id;
      var locked = jcRaw === false || !!(jcBindings && Object.prototype.hasOwnProperty.call(jcBindings, id));
      var chosen = jcRaw === false
        ? { accelerator: "", scope: "app" }
        : locked
          ? normalizeBindingSpec(jcBindings[id])
          : (jsBindings && Object.prototype.hasOwnProperty.call(jsBindings, id))
            ? normalizeBindingSpec(jsBindings[id])
            : { accelerator: "", scope: "app" };
      if (act.globalOnly) chosen.scope = "global";
      if (chosen.accelerator && seenAccels[chosen.accelerator]) {
        chosen = { accelerator: "", scope: chosen.scope, duplicateOf: seenAccels[chosen.accelerator] };
      } else if (chosen.accelerator) {
        seenAccels[chosen.accelerator] = id;
      }
      var parsed = parseAccelerator(chosen.accelerator);
      bindings[id] = {
        accelerator: chosen.accelerator,
        scope: chosen.scope,
        digitShifted: chosen.digitShifted === true,
        locked: locked,
        parsed: (parsed.ok && !parsed.empty) ? parsed : null
      };
    });

    return {
      enabled: enabled,
      enabledLocked: enabledLocked,
      enabledSource: enabledSource,
      lockedByJsonc: enabledLocked,
      bindings: bindings
    };
  }

  function isDefaultStoredObj(obj) {
    if (!obj || typeof obj !== "object") return true;
    if (obj.enabled === true) return false;
    var b = obj.bindings;
    if (!b || typeof b !== "object") return true;
    for (var i = 0; i < ACTIONS.length; i++) {
      var entry = b[ACTIONS[i].id];
      if (!entry) continue;
      if (entry.accelerator) return false;
      if (entry.scope && entry.scope !== "app" && !ACTIONS[i].globalOnly) return false;
    }
    return true;
  }

  function mutateJsonConfig(fn) {
    var p = pathFor(JSON_NAME);
    if (!p) return { ok: false, error: "no userData path" };
    var raw = null;
    try {
      raw = _fs.readFileSync(p, "utf8");
    } catch (e) {
      if (e.code !== "ENOENT") {
        return { ok: false, error: "cannot read " + p + ": " + ((e && e.message) || String(e)) };
      }
    }
    var cfg = {};
    if (raw !== null) {
      var stripped = stripComments(raw);
      try {
        cfg = stripped.trim() ? JSON.parse(stripped) : {};
      } catch (e2) {
        return {
          ok: false,
          error: p + " is not valid JSON (" + e2.message + ") - fix or remove it first; nothing was written"
        };
      }
      if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) {
        return { ok: false, error: p + " must contain a JSON object; nothing was written" };
      }
      if (stripped !== raw) {
        try { _fs.writeFileSync(p + ".cdb-bak", raw, { flag: "wx" }); } catch (e3) {}
      }
    }

    var cur = (cfg[PREF_KEY] && typeof cfg[PREF_KEY] === "object" && !Array.isArray(cfg[PREF_KEY]))
      ? JSON.parse(JSON.stringify(cfg[PREF_KEY]))
      : {};
    if (!cur.bindings || typeof cur.bindings !== "object" || Array.isArray(cur.bindings)) {
      cur.bindings = {};
    }

    var err = fn(cur);
    if (err) return { ok: false, error: err };

    // Prune clean empty binding entries.
    Object.keys(cur.bindings).forEach(function (k) {
      var known = lookupAction(k);
      if (!known) { delete cur.bindings[k]; return; }
      var e = cur.bindings[k];
      if (!e || typeof e !== "object" || (!e.accelerator && (!e.scope || e.scope === "app" || known.globalOnly))) {
        delete cur.bindings[k];
      }
    });
    if (!Object.keys(cur.bindings).length) delete cur.bindings;
    if (isDefaultStoredObj(cur)) delete cfg[PREF_KEY];
    else cfg[PREF_KEY] = cur;

    var tmp = p + ".cdb-tmp";
    try {
      _fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + "\n", "utf8");
      _fs.renameSync(tmp, p);
    } catch (e4) {
      try { _fs.unlinkSync(tmp); } catch (e5) {}
      return { ok: false, error: "cannot write " + p + ": " + ((e4 && e4.message) || String(e4)) };
    }
    return { ok: true, path: p };
  }

  // --- Linux session detection + GlobalShortcuts portal probe --------------

  function detectSessionRaw() {
    var env = process.env || {};
    var rawType = String(env.XDG_SESSION_TYPE || "").toLowerCase();
    var waylandDisplay = String(env.WAYLAND_DISPLAY || "");
    var display = String(env.DISPLAY || "");
    var useXwayland = env.CLAUDE_USE_XWAYLAND === "1";
    var isWayland = (rawType === "wayland" || (!rawType && !!waylandDisplay)) && !(useXwayland && !!display);
    var desktopRaw = String(env.XDG_CURRENT_DESKTOP || "");
    var desktop = desktopRaw;
    if (!desktop) {
      if (env.HYPRLAND_INSTANCE_SIGNATURE) desktop = "Hyprland";
      else if (env.SWAYSOCK) desktop = "sway";
      else if (env.KDE_FULL_SESSION) desktop = "KDE";
    }
    var upper = desktop.toUpperCase();
    var family = "other";
    if (upper.indexOf("KDE") >= 0 || upper.indexOf("PLASMA") >= 0) family = "kde";
    else if (upper.indexOf("GNOME") >= 0) family = "gnome";
    else if (upper.indexOf("HYPRLAND") >= 0) family = "hyprland";
    else if (upper.indexOf("SWAY") >= 0) family = "sway";
    else if (upper.indexOf("NIRI") >= 0) family = "niri";
    else if (upper.indexOf("RIVER") >= 0) family = "river";
    else if (upper.indexOf("XFCE") >= 0) family = "xfce";
    else if (upper.indexOf("I3") >= 0) family = "i3";

    return {
      sessionType: isWayland ? "wayland" : (useXwayland && waylandDisplay ? "xwayland" : "x11"),
      isWayland: isWayland,
      desktop: desktop || (isWayland ? "Wayland" : "X11"),
      family: family
    };
  }

  var portalState = {
    probed: false,
    available: null,
    version: 0,
    promise: null
  };

  function resolveBusctl() {
    try {
      if (globalThis.__cdbToolPath && typeof globalThis.__cdbToolPath.which === "function") {
        var found = globalThis.__cdbToolPath.which("busctl");
        if (found) return found;
      }
    } catch (e) {}
    return "busctl";
  }

  function probePortalOnce() {
    var sess = detectSessionRaw();
    if (!sess.isWayland) {
      portalState.probed = true;
      portalState.available = true;
      return Promise.resolve(portalState);
    }
    if (portalState.promise) return portalState.promise;
    portalState.promise = new Promise(function (resolve) {
      var bin = resolveBusctl();
      try {
        _cp.execFile(
          bin,
          [
            "--user",
            "--timeout=2",
            "get-property",
            "org.freedesktop.portal.Desktop",
            "/org/freedesktop/portal/desktop",
            "org.freedesktop.portal.GlobalShortcuts",
            "version"
          ],
          { timeout: PORTAL_TIMEOUT_MS, encoding: "utf8", maxBuffer: 16 * 1024 },
          function (err, stdout) {
            portalState.probed = true;
            if (!err && stdout) {
              var m = /\bu\s+(\d+)/.exec(String(stdout));
              var ver = m ? Number(m[1]) : 0;
              portalState.version = ver;
              portalState.available = ver > 0;
            } else {
              portalState.version = 0;
              portalState.available = false;
            }
            resolve(portalState);
          }
        );
      } catch (e) {
        portalState.probed = true;
        portalState.available = false;
        resolve(portalState);
      }
    });
    return portalState.promise;
  }

  function sessionSummary() {
    var s = detectSessionRaw();
    var globalSupported = s.isWayland ? (kde.usable === true || portalState.available === true) : true;
    var note = "";
    if (!s.isWayland) {
      note = s.sessionType === "xwayland"
        ? "XWayland (" + s.desktop + ") - in-app shortcuts work, global shortcuts reach X11/XWayland windows; compositor binds work across native Wayland windows."
        : "X11 (" + s.desktop + ") - both in-app and global shortcuts work natively.";
    } else if (kde.usable === true) {
      note = "Wayland (KDE Plasma) - both in-app and global shortcuts work natively.";
    } else if (portalState.available === false) {
      note = "Wayland (" + s.desktop + ") - in-app shortcuts work; no GlobalShortcuts desktop portal here, so bind `claude-desktop --trigger-shortcut <action>` in your compositor for global hotkeys.";
    } else if (s.family === "hyprland") {
      note = "Wayland (Hyprland) - in-app shortcuts work; global hotkeys need a `global` or `exec, claude-desktop --trigger-shortcut <action>` bind in hyprland.conf.";
    } else if (s.family === "gnome") {
      note = "Wayland (GNOME) - in-app shortcuts work; global portal binds require approving the system prompt once (or bind `claude-desktop --trigger-shortcut <action>` in GNOME Settings -> Keyboard).";
    } else if (s.family === "kde") {
      note = "Wayland (KDE Plasma) - in-app and GlobalShortcuts portal shortcuts work (see System Settings -> Shortcuts if Plasma prompts).";
    } else {
      note = "Wayland (" + s.desktop + ") - in-app shortcuts work; global portal support depends on your compositor.";
    }
    return {
      sessionType: s.sessionType,
      isWayland: s.isWayland,
      desktop: s.desktop,
      family: s.family,
      portalProbed: portalState.probed,
      portalAvailable: s.isWayland ? portalState.available : null,
      portalVersion: portalState.version,
      globalSupported: globalSupported,
      note: note
    };
  }

  // --- Layout-aware before-input-event matching ----------------------------

  function matchesInput(parsed, input) {
    if (!parsed || !input || input.type !== "keyDown" || input.isAutoRepeat) return false;
    if (input.isComposing) return false;
    if (input.key === "AltGraph") return false;
    if (Array.isArray(input.modifiers) && input.modifiers.indexOf("altgr") >= 0) return false;

    if (!!input.control !== !!parsed.ctrl) return false;
    if (!!input.alt !== !!parsed.alt) return false;
    if (!!input.shift !== !!parsed.shift) return false;
    if (!!input.meta !== !!parsed.super) return false;

    var target = parsed.key;
    var key = typeof input.key === "string" ? input.key : "";
    var code = typeof input.code === "string" ? input.code : "";

    if (/^[A-Z]$/.test(target)) {
      // Latin letters match by produced character (QWERTZ 'Z', AZERTY 'A');
      // non-Latin active XKB groups (Cyrillic, Greek, ...) fall back to keycode.
      if (/^[a-zA-Z]$/.test(key)) return key.toUpperCase() === target;
      return code === "Key" + target;
    }
    if (/^[0-9]$/.test(target)) {
      return code === "Digit" + target || (key === target && code.indexOf("Numpad") !== 0);
    }
    if (/^F([1-9]|1[0-9]|2[0-4])$/.test(target)) {
      return key.toUpperCase() === target || code.toUpperCase() === target;
    }
    if (/^num([0-9]|dec|add|sub|mult|div)$/.test(target)) {
      var numMap = {
        numdec: "NumpadDecimal",
        numadd: "NumpadAdd",
        numsub: "NumpadSubtract",
        nummult: "NumpadMultiply",
        numdiv: "NumpadDivide"
      };
      var expectedCode = numMap[target] || ("Numpad" + target.slice(3));
      return code === expectedCode;
    }
    if (target === "Space") return code === "Space" || key === " ";
    if (target === "Tab") return key === "Tab" || code === "Tab";
    if (target === "Backspace") return key === "Backspace" || code === "Backspace";
    if (target === "Delete") return key === "Delete" || code === "Delete";
    if (target === "Insert") return key === "Insert" || code === "Insert";
    if (target === "Return") return key === "Enter" || code === "Enter" || code === "NumpadEnter";
    if (target === "Up" || target === "Down" || target === "Left" || target === "Right") {
      return key === "Arrow" + target || code === "Arrow" + target || key === target;
    }
    if (target === "Home" || target === "End" || target === "PageUp" || target === "PageDown") {
      return key === target || code === target;
    }
    if (target === "Plus") {
      return key === "+" && code !== "NumpadAdd";
    }
    if (Object.prototype.hasOwnProperty.call(PUNCT_CODE, target)) {
      if (key === target) return true;
      // Only fall back to physical punctuation keycode for shifted ASCII variants
      // (e.g. Ctrl+Shift+- producing '_') or non-Latin keyboard layouts, never
      // when another distinct named punctuation char (e.g. QWERTZ '-' on Slash)
      // was produced.
      var shiftedVariant = !!input.shift && !NAMED_PUNCT.has(key) && !/^[a-zA-Z0-9+]$/.test(key);
      var nonLatin = key.length > 0 && key.charCodeAt(0) > 127;
      return (shiftedVariant || nonLatin) && code === PUNCT_CODE[target];
    }
    return false;
  }

  // --- Runtime state, globalShortcut sync, and page injection --------------

  var recordingUntil = 0;
  var recordingTimer = null;
  function isRecording() {
    if (!recordingUntil) return false;
    if (Date.now() > recordingUntil) { recordingUntil = 0; return false; }
    return true;
  }
  function endRecording() {
    if (recordingTimer) { clearTimeout(recordingTimer); recordingTimer = null; }
    recordingUntil = 0;
  }
  function setRecording(active) {
    if (recordingTimer) { clearTimeout(recordingTimer); recordingTimer = null; }
    var was = isRecording();
    recordingUntil = active ? (Date.now() + RECORDING_TTL_MS) : 0;
    if (active) {
      recordingTimer = setTimeout(function () {
        recordingTimer = null;
        recordingUntil = 0;
        syncGlobalShortcuts();
      }, RECORDING_TTL_MS + 50);
      if (recordingTimer && typeof recordingTimer.unref === "function") recordingTimer.unref();
    }
    if (isRecording() !== was) syncGlobalShortcuts();
  }

  var cachedConfig = readMergedConfig();
  var ownGlobalAccels = Object.create(null);   // actionId -> electronAccelerator currently registered by us
  var globalStatus = Object.create(null);      // actionId -> { registered: bool, reason?: string }
  var appReady = false;

  function unregisterOwnGlobals() {
    if (!_gs || typeof _gs.unregister !== "function") {
      ownGlobalAccels = Object.create(null);
      return;
    }
    Object.keys(ownGlobalAccels).forEach(function (id) {
      var accel = ownGlobalAccels[id];
      if (!accel) return;
      try { _gs.unregister(accel); } catch (e) {}
    });
    ownGlobalAccels = Object.create(null);
  }

  // --- KDE Plasma on Wayland: keys straight from kglobalaccel ---------------
  // Not through electron.globalShortcut. Its portal id for a key ends in
  // extensions::Command::AcceleratorToString(), which is "" for every key outside
  // a short list (Chromium ui/base/accelerators/command.cc; used by Electron's
  // electron_api_global_shortcut.cc). So all function keys share one id: a second
  // one is refused, and a changed one keeps the key KDE stored for that id. KDE
  // also stores a key another program owns and calls it bound. Here each action
  // has its own id, a new key replaces the old one, and the owner is asked first.
  // The names start with "_k_session:", so kglobalaccel never writes the keys to
  // its settings file; ours is the only place they are stored. The portal session
  // that carries Quick Entry's key is not touched by any of this.
  // D-Bus client: js/kde_global_shortcuts_rebind.js. Without it, or without
  // kglobalaccel, everything goes through Electron as on other desktops.

  var KGA = "org.kde.kglobalaccel";
  var KGA_ACTION = "_k_session:claude-";
  var KGA_TIMEOUT_MS = 3000;
  var QT_NAMED = {
    Space: 0x20, Plus: 0x2b, Tab: 0x1000001, Backspace: 0x1000003, Return: 0x1000004, Insert: 0x1000006,
    Delete: 0x1000007, Home: 0x1000010, End: 0x1000011, Left: 0x1000012, Up: 0x1000013, Right: 0x1000014,
    Down: 0x1000015, PageUp: 0x1000016, PageDown: 0x1000017
  };
  var QT_KEYPAD = { dec: 0x2e, add: 0x2b, sub: 0x2d, mult: 0x2a, div: 0x2f };

  // Qt::Key | Qt::KeyboardModifiers.
  function qtKeyCode(p) {
    var k = p.key, code;
    if (/^F\d+$/.test(k)) code = 0x1000030 + Number(k.slice(1)) - 1;
    else if (/^num/.test(k)) code = 0x20000000 | (QT_KEYPAD[k.slice(3)] || k.charCodeAt(3));
    else code = QT_NAMED[k] || k.charCodeAt(0);
    return code | (p.shift ? 0x2000000 : 0) | (p.ctrl ? 0x4000000 : 0) | (p.alt ? 0x8000000 : 0) | (p.super ? 0x10000000 : 0);
  }

  // Keys KWin never matches as written: it drops Shift where Shift picks another
  // character (Ctrl+Shift+1 arrives as Ctrl+!), and Ctrl+Alt+F1..F12 change the
  // text console.
  function kdeCannotDeliver(want) {
    var p = want.parsed;
    if (p.shift && (/^num/.test(p.key) || p.key === "Plus" || /^[^A-Z]$/.test(p.key))) {
      return "KDE does not pass on Shift with a digit or sign. Use a letter or a function key.";
    }
    if (want.digitShifted) return "Your keyboard layout types this digit with Shift, and KDE does not pass that on. Use a letter or a function key.";
    if (p.ctrl && p.alt && /^F([1-9]|1[0-2])$/.test(p.key)) return "Linux uses this key to switch to a text console.";
    return "";
  }

  // digit -> true when the layout types it with Shift only (AZERTY). KWin goes by the
  // character, the recorder by the key, and only a real key press shows both. Kept
  // with the binding, because at the next start no key has been pressed yet.
  var digitShifted = Object.create(null);
  function noteDigit(input) {
    if (!input || input.type !== "keyDown" || input.shift || input.key === "AltGraph" ||
        (Array.isArray(input.modifiers) && input.modifiers.indexOf("altgr") >= 0)) return;
    var m = /^Digit([0-9])$/.exec(input.code || "");
    if (m && typeof input.key === "string" && input.key.length === 1) digitShifted[m[1]] = !/^[0-9]$/.test(input.key);
  }

  function profileSuffix() { return process.env.CLAUDE_PROFILE ? "-" + process.env.CLAUDE_PROFILE : ""; }

  var kde = {
    usable: null,        // null = not asked yet, false = use Electron
    bus: null,
    owner: "",           // unique bus name of kglobalaccel, the only sender listened to
    path: "",            // D-Bus path of our component
    held: Object.create(null),   // actionId -> Qt key code while kglobalaccel has it
    quitting: false,     // the keys were given back for good
    clean: false,        // leftovers of a killed run are gone
    last: Object.create(null),   // actionId -> key of the last run, for the log
    queue: Promise.resolve(),
    component: "claude-custom-shortcuts" + profileSuffix()
  };

  // There while kglobalaccel has keys of ours, gone after a clean quit: a killed run
  // left keys behind. The folder is emptied at logout, as kglobalaccel's list is.
  var HELD_FILE = process.env.XDG_RUNTIME_DIR ? _path.join(process.env.XDG_RUNTIME_DIR, kde.component + ".held") : "";
  function heldFile(on) {
    if (!HELD_FILE) return;
    try { if (on) _fs.writeFileSync(HELD_FILE, "", { mode: 384 }); else _fs.unlinkSync(HELD_FILE); } catch (e) {}
  }
  function heldBefore() {
    try { return !!HELD_FILE && _fs.existsSync(HELD_FILE); } catch (e) { return false; }
  }

  // No old portal entry is removed before claude.ai is loaded. That alone does not mean
  // upstream has registered its keys: on a normal Wayland start it registers Quick Entry
  // only when the main window has the focus. The guard for a key it has not registered
  // yet is its settings file, read in upstreamKeys().
  var upstreamKnown = false;
  function upstreamStarted() {
    if (upstreamKnown) return;
    upstreamKnown = true;
    if (kde.usable === true) syncGlobalShortcuts();
  }

  // Every key upstream has registered or has in its settings (Quick Entry, dictation;
  // not only the ones registered by now), as parsed accelerators or null. The settings
  // names it relies on are listed in baseline/CUSTOM_SHORTCUTS_ANCHORS.md.
  function upstreamKeys() {
    var found = Object.keys(globalThis.__cdbKdeGsRebind.state.accelerators);
    (function walk(v, name) {
      if (typeof v === "string") {
        if (name === "accelerator" || /shortcut/i.test(name)) {
          var p = parseAccelerator(v, true);
          if (p.ok && !p.empty) found.push(v);
        }
      } else if (v && typeof v === "object") Object.keys(v).forEach(function (k) { walk(v[k], k); });
    })(readFileJson(pathFor("claude_desktop_config.json")), "");
    return found.map(function (a) { var p = parseAccelerator(a, true); return p.ok && !p.empty ? p : null; });
  }

  function kdeCandidate() {
    if (kde.usable === false) return false;
    var s = detectSessionRaw();
    return s.isWayland && s.family === "kde" && !!(globalThis.__cdbKdeGsRebind && globalThis.__cdbKdeGsRebind.DBus);
  }

  function kgaCall(member, signature, body) {
    return kde.bus.call({
      dest: KGA, path: "/kglobalaccel", iface: "org.kde.KGlobalAccel",
      member: member, signature: signature, body: body, timeoutMs: KGA_TIMEOUT_MS
    }).then(function (m) { return m.body[0]; });
  }

  function kdeActionId(act) {
    return [kde.component, KGA_ACTION + act.slug,
      "Claude: Custom Shortcuts" + (process.env.CLAUDE_PROFILE ? " (" + process.env.CLAUDE_PROFILE + ")" : ""), act.title];
  }

  function kdeUsersOf(code) {
    var seq = [[code, 0, 0, 0]];
    // MatchType Equal, then Shadows: a longer sequence that contains the key.
    return Promise.all([0, 1].map(function (kind) { return kgaCall("globalShortcutsByKey", "(ai)(i)", [seq, [kind]]); }))
      .then(function (r) {
        return r[0].concat(r[1]).filter(function (i) { return i[2] !== kde.component; });
      });
  }

  function kdeRelease(act) {
    var id = kdeActionId(act);
    return kgaCall("setInactive", "as", [id]).then(function () {
      return kgaCall("unregister", "ss", [id[0], id[1]]);
    }).then(function () { delete kde.held[act.id]; });
  }

  // Does the portal's id carry this key? Others all end in "-" (see above).
  function hasPortalName(p) {
    return !!p && /^([A-Z0-9,.]|Up|Down|Left|Right|Insert|Delete|Home|End|PageUp|PageDown|Space|Tab)$/.test(p.key);
  }

  // Earlier versions bound these actions through the portal, and what KDE stored then
  // still holds the key. Such an entry looks exactly like one of upstream's. It is taken
  // for ours only when it is for this very key, a custom shortcut is set to it, and
  // upstream neither has nor wants it. `upstream` = upstreamKeys().
  function isOldPortalEntry(info, want, upstream) {
    if (!upstreamKnown || info[2] !== "com.anthropic.Claude" + profileSuffix()) return false;
    var m = /^[0-9A-F]{32}-(.*)$/.exec(info[0]);
    if (!m) return false;
    // A name that is not this key: the user gave upstream's entry this key in System Settings.
    if (m[1]) return parseAccelerator(m[1], true).canonical === want.label;
    // Shared by all keys without a name: not while upstream has one of them.
    return !hasPortalName(want.parsed) && info[7][0] === qtKeyCode(want.parsed) && upstream.every(hasPortalName);
  }

  function kdeTake(act, want) {
    var code = qtKeyCode(want.parsed);
    var why = kdeCannotDeliver(want);
    var id = kdeActionId(act);
    var drop = function (status) {
      return Promise.resolve(kde.held[act.id] ? kdeRelease(act) : null).then(function () { return status; });
    };
    if (why) return drop({ registered: false, reason: "undeliverable", detail: why });
    var upstream = upstreamKeys();
    if (upstream.some(function (p) { return p && p.canonical === want.label; })) {
      return drop({ registered: false, reason: "owned", owner: "Claude itself", self: true });
    }
    return kdeUsersOf(code).then(function (users) {
      var old = users.filter(function (i) { return isOldPortalEntry(i, want, upstream); });
      var others = users.filter(function (i) { return old.indexOf(i) < 0; });
      if (others.length) {
        var o = others[0];
        return drop({ registered: false, reason: "owned", owner: (o[3] || o[2]) + ": " + (o[1] || o[0]) });
      }
      return old.reduce(function (p, i) {
        return p.then(function () { return kgaCall("setInactive", "as", [[i[2], i[0], i[3], i[1]]]); })
          .then(function () { return kgaCall("unregister", "ss", [i[2], i[0]]); });
      }, Promise.resolve()).then(function () {
        if (kde.quitting) throw new Error("quitting");
        // Listed first: a call that fails half way may have registered it.
        kde.held[act.id] = code;
        heldFile(true);
        return kgaCall("doRegister", "as", [id]);
      }).then(function () {
        return kde.path || kgaCall("getComponent", "s", [kde.component]).then(function (path) { kde.path = path; });
      }).then(function () {
        return kgaCall("setShortcutKeys", "asa(ai)u", [id, [[[code, 0, 0, 0]]], 6]); // SetPresent | NoAutoloading
      }).then(function (active) {
        if (active.some(function (s) { return s[0][0] === code; })) return { registered: true };
        return drop({ registered: false, reason: "registration-failed" });
      });
    });
  }

  function kdeConnect() {
    if (kde.bus && !kde.bus.closed) return Promise.resolve();
    var bus = new globalThis.__cdbKdeGsRebind.DBus();
    kde.bus = bus;
    kde.held = Object.create(null);
    kde.clean = false;
    kde.owner = kde.path = "";
    return bus.connect().then(function () {
      bus.onSignal(function (m) {
        // Any program can send a signal straight to this connection.
        if (m.member === "globalShortcutPressed" && m.iface === "org.kde.kglobalaccel.Component" &&
            kde.owner && m.sender === kde.owner && m.path === kde.path && m.body[0] === kde.component) {
          var act = lookupActionAny(String(m.body[1]).slice(KGA_ACTION.length));
          if (act && kde.held[act.id] && !isRecording()) triggerAction(act.id, "global", null);
        } else if (m.member === "NameOwnerChanged" && m.iface === "org.freedesktop.DBus" &&
            m.sender === "org.freedesktop.DBus" && m.body[0] === KGA) {
          // KWin or kglobalaccel stopped, or started again and knows nothing of ours.
          kde.owner = m.body[2];
          kde.path = "";
          kde.held = Object.create(null);
          if (kde.owner && kde.usable === true) syncGlobalShortcuts();
        }
      });
      return Promise.all([
        bus.addMatch("type='signal',sender='" + KGA + "',interface='org.kde.kglobalaccel.Component',member='globalShortcutPressed',arg0='" + kde.component + "'"),
        bus.addMatch("type='signal',sender='org.freedesktop.DBus',member='NameOwnerChanged',arg0='" + KGA + "'")
      ]);
    });
  }

  // Runs one after the other; `desired` is what this run has to reach.
  function kdeSync(desired) {
    if (kde.quitting) return Promise.resolve();
    var run = function () {
      if (kde.quitting) return null;
      // A second start of the app that is about to quit must leave the keys of
      // the running one alone.
      if (typeof _app.hasSingleInstanceLock === "function" && !_app.hasSingleInstanceLock()) return null;
      // Decided for Electron by the run before this one.
      if (kde.usable === false) return syncGlobalShortcuts();
      if (kde.usable === null && !Object.keys(desired).length && !heldBefore()) return null;
      var next = Object.create(null);
      return kdeConnect().then(function () {
        if (kde.usable !== null) return null;
        return kdeUsersOf(qtKeyCode({ key: "F24" })).then(function () { kde.usable = true; });
      }).then(function () {
        return kde.owner || kde.bus.call({
          dest: "org.freedesktop.DBus", path: "/org/freedesktop/DBus", iface: "org.freedesktop.DBus",
          member: "GetNameOwner", signature: "s", body: [KGA], timeoutMs: KGA_TIMEOUT_MS
        }).then(function (m) { kde.owner = m.body[0]; });
      }).then(function () {
        // Everything that goes is gone before a new key is taken: two actions can swap keys.
        // The first time that is everything: a killed run may have left any of them.
        return ACTIONS.reduce(function (p, act) {
          var want = desired[act.id], has = kde.held[act.id];
          var stays = kde.clean && (!has || (want && has === qtKeyCode(want.parsed)));
          return stays ? p : p.then(function () { return kdeRelease(act); });
        }, Promise.resolve());
      }).then(function () {
        kde.clean = true;
        return ACTIONS.reduce(function (p, act) {
          var want = desired[act.id];
          return !want ? p : p.then(function () { return kdeTake(act, want); }).then(function (st) {
            var was = globalStatus[act.id];
            next[act.id] = st;
            if (JSON.stringify(was) === JSON.stringify(st) && want.label === kde.last[act.id]) return;
            log(st.registered ? "registered global shortcut " + want.label + " -> " + act.id + " (kglobalaccel)"
              : "global shortcut " + want.label + " (" + act.id + ") not set: " + (st.owner ? "taken by " + st.owner : st.detail || st.reason));
          });
        }, Promise.resolve());
      }).then(function () {
        kde.last = Object.create(null);
        Object.keys(desired).forEach(function (id) { kde.last[id] = desired[id].label; });
        globalStatus = next;
        if (!Object.keys(kde.held).length) heldFile(false);
      });
    };
    kde.queue = kde.queue.then(run).catch(function (e) {
      var msg = (e && e.message) || String(e);
      if (kde.quitting) return;
      if (kde.usable === null) {
        kde.usable = false;
        log("kglobalaccel does not answer (" + msg + "), using the desktop portal");
        try { kde.bus.close(); } catch (e2) {}
        return syncGlobalShortcuts();
      }
      log("kglobalaccel: " + msg);
      Object.keys(desired).forEach(function (id) { globalStatus[id] = { registered: false, reason: "error" }; });
    });
    return kde.queue;
  }

  // On quit nothing can be awaited; the messages are written at once.
  function kdeQuit() {
    kde.quitting = true;
    if (!kde.bus || kde.bus.closed) return;
    var ignore = function () {};
    ACTIONS.forEach(function (act) {
      if (!kde.held[act.id]) return;
      var id = kdeActionId(act);
      kgaCall("setInactive", "as", [id]).catch(ignore);
      kgaCall("unregister", "ss", [id[0], id[1]]).catch(ignore);
    });
    kde.held = Object.create(null);
    heldFile(false);
  }

  // Undefined when done at once, else a promise.
  function syncGlobalShortcuts() {
    cachedConfig = readMergedConfig();
    var rec = isRecording();
    if (appReady && kdeCandidate()) {
      var keys = Object.create(null);
      if (cachedConfig.enabled && !rec) {
        ACTIONS.forEach(function (act) {
          var b = cachedConfig.bindings[act.id];
          if (b && b.parsed && b.scope === "global") keys[act.id] = { parsed: b.parsed, label: b.accelerator, digitShifted: b.digitShifted };
        });
      }
      // A key that upstream takes later, for example in its settings, is given up.
      globalThis.__cdbKdeGsRebind.state.onChange = function () { if (kde.usable === true) syncGlobalShortcuts(); };
      return kdeSync(keys);
    }
    if (!appReady || !cachedConfig.enabled || rec) {
      unregisterOwnGlobals();
      globalStatus = Object.create(null);
      return;
    }

    var sess = detectSessionRaw();
    if (sess.isWayland && !portalState.probed) {
      return probePortalOnce().then(function () { return syncGlobalShortcuts(); });
    }
    var canPortal = !sess.isWayland || portalState.available === true;

    var desired = Object.create(null);
    var nextStatus = Object.create(null);

    ACTIONS.forEach(function (act) {
      var b = cachedConfig.bindings[act.id];
      if (!b || !b.accelerator || !b.parsed || b.scope !== "global") return;
      if (sess.isWayland && !canPortal) {
        nextStatus[act.id] = { registered: false, reason: "no-portal" };
        return;
      }
      if (!_gs || typeof _gs.register !== "function") {
        nextStatus[act.id] = { registered: false, reason: "unavailable" };
        return;
      }
      desired[act.id] = { accel: b.parsed.electron, label: b.accelerator };
    });

    // Unregister only removed or modified global bindings to avoid portal/KDE rebind churn.
    Object.keys(ownGlobalAccels).forEach(function (id) {
      var curAccel = ownGlobalAccels[id];
      var want = desired[id];
      if (!want || want.accel !== curAccel) {
        if (curAccel && _gs && typeof _gs.unregister === "function") {
          try { _gs.unregister(curAccel); } catch (e) {}
        }
        delete ownGlobalAccels[id];
      }
    });

    ACTIONS.forEach(function (act) {
      var want = desired[act.id];
      if (!want) return;
      if (ownGlobalAccels[act.id] === want.accel) {
        nextStatus[act.id] = { registered: true };
        return;
      }
      try {
        if (typeof _gs.isRegistered === "function" && _gs.isRegistered(want.accel)) {
          nextStatus[act.id] = { registered: false, reason: "in-use" };
          log("global shortcut already registered elsewhere: " + want.label + " (" + act.id + ")");
          return;
        }
        var ok = _gs.register(want.accel, function () {
          if (isRecording()) return;
          triggerAction(act.id, "global", null);
        });
        if (ok) {
          ownGlobalAccels[act.id] = want.accel;
          nextStatus[act.id] = { registered: true };
          log("registered global shortcut " + want.label + " -> " + act.id);
        } else {
          nextStatus[act.id] = { registered: false, reason: "registration-failed" };
          log("failed to register global shortcut " + want.label + " (" + act.id + ")");
        }
      } catch (e) {
        nextStatus[act.id] = { registered: false, reason: "error" };
        log("error registering global shortcut " + want.label + " (" + act.id + "): " + ((e && e.message) || e));
      }
    });

    globalStatus = nextStatus;
  }

  function findMainChatWebContents() {
    if (!_wc || typeof _wc.getAllWebContents !== "function") return null;
    var all = [];
    try { all = _wc.getAllWebContents(); } catch (e) { return null; }
    var eligible = [];
    for (var i = 0; i < all.length; i++) {
      var w = all[i];
      try {
        if (!w || w.isDestroyed()) continue;
        if (!isEligibleUrl(w.getURL() || "")) continue;
        eligible.push(w);
      } catch (e2) {}
    }
    if (!eligible.length) return null;
    // Prefer the webContents belonging to the currently focused BrowserWindow, if any.
    for (var j = 0; j < eligible.length; j++) {
      try {
        var win = _bw && typeof _bw.fromWebContents === "function" ? _bw.fromWebContents(eligible[j]) : null;
        if (win && !win.isDestroyed() && win.isFocused()) return eligible[j];
      } catch (e3) {}
    }
    return eligible[0];
  }

  function ensureWindowFocused(wc) {
    try {
      if (!_bw || typeof _bw.fromWebContents !== "function" || !wc || wc.isDestroyed()) return;
      var win = _bw.fromWebContents(wc);
      if (!win || win.isDestroyed()) return;
      if (win.isMinimized()) win.restore();
      if (!win.isVisible()) win.show();
      win.focus();
      if (typeof wc.focus === "function") wc.focus();
    } catch (e) {}
  }

  function injectIntoWebContents(wc) {
    try {
      if (!wc || wc.isDestroyed()) return;
      if (!isEligibleUrl(wc.getURL() || "")) return;
      var p = wc.executeJavaScript(PAGE_SRC);
      if (p && typeof p.catch === "function") {
        p.catch(function (err) {
          log("page script injection failed: " + ((err && err.message) || String(err)));
        });
      }
    } catch (e) {}
  }

  function injectIntoAllEligibleWebContents() {
    if (!_wc || typeof _wc.getAllWebContents !== "function") return;
    try {
      var all = _wc.getAllWebContents();
      for (var i = 0; i < all.length; i++) {
        injectIntoWebContents(all[i]);
      }
    } catch (e) {}
  }

  // --- Cancel Quick write --------------------------------------------------
  // __cdbQuickWriteController is upstream's Quick write controller, kept there by
  // the patch (sub-patch B) on X11 and Wayland alike. Not an imitated Escape: that
  // one types the raw words while a dictation is being cleaned up, and answers a
  // consent card with a lasting "never". cancelQuietly() drops the text in every
  // state, hides the bar or card, gives the taken keys back and stores nothing.
  // Returns the state it was in, or "" when there was nothing to cancel. Text that
  // is just being pasted counts as done: upstream is idle by then.
  function cancelQuickWrite() {
    var c = globalThis.__cdbQuickWriteController;
    if (!c) return "";
    var was = c.state.kind;
    if (was !== "idle") c.cancelQuietly("escape");
    // Still held: upstream may not have started on this hold yet (it is idle for a
    // moment then). A stray key makes it refuse to, and ignore the rest of the hold.
    if (c.hold.from > 0 && c.hold.until === null && !c.hold.strayed) {
      // Kept on by a double tap: upstream ignores stray keys then, so end it here.
      if (c.hold.latched) { c.hold.strayed = true; c.unlatch(); }
      else c.nativeEvent({ kind: "stray" });
      if (was === "idle") was = "starting";
    }
    return was === "idle" ? "" : was;
  }

  // --- Stop Computer Use ---------------------------------------------------
  // __cdbCuStopAll is upstream's own "stop every holder", kept there by the patch
  // (sub-patch C): what an Escape of the user's reaches, for the session that
  // holds the screen and for every session that holds a single app. It does not
  // depend on the "Escape stops Computer Use" switch. Returns how many sessions
  // it stopped, 0 when Claude is not using the computer.
  function stopComputerUse() {
    var stopAll = globalThis.__cdbCuStopAll;
    if (typeof stopAll !== "function") throw new Error("this build does not expose Computer Use's stop");
    return stopAll("[custom-shortcuts] Stop Computer Use").length;
  }

  // How this app is started from a shell, for the commands the page shows.
  function cliCommand() {
    var cmd = "claude-desktop";
    var img = process.env.APPIMAGE;
    if (img) cmd = /^[\w@%+=:.\/-]+$/.test(img) ? img : "'" + img.replace(/'/g, "'\\''") + "'";
    return process.env.CLAUDE_PROFILE ? cmd + " --profile=" + process.env.CLAUDE_PROFILE : cmd;
  }

  // What the desktop asks for besides a Global key, for the Global only actions.
  // "" when that is enough.
  function globalOnlyNote(act) {
    if (!act.globalOnly) return "";
    var s = detectSessionRaw();
    if (act.id === "cancelQuickWrite") {
      var st = null;
      try { st = globalThis.__cdbQuickWrite.status(); } catch (e) {}
      if (st && st.wayland && !st.provided && !st.upstream) {
        return "Quick write is not available on this desktop, so this action does nothing here.";
      }
    }
    var cmd = cliCommand() + " --trigger-shortcut " + act.slug;
    if (s.family === "sway") {
      return "sway gives apps no Global keys. Add this to your sway configuration instead: bindsym Ctrl+Alt+" + act.exampleKey + " exec " + cmd;
    }
    if (s.family === "hyprland") {
      return "Hyprland fires no Global key without a bind of your own. In hyprland.conf: bind = CTRL ALT, " + act.exampleKey + ", exec, " + cmd +
        " - in a Lua configuration: hl.bind(\"CTRL + ALT + " + act.exampleKey + "\", hl.dsp.exec_cmd(" + JSON.stringify(cmd) + "))";
    }
    if (s.sessionType === "xwayland") {
      return "In XWayland mode a Global key only fires while an X11 window has the focus. Bind this command in your desktop's keyboard settings instead: " + cmd;
    }
    return "";
  }

  function triggerAction(actionIdOrSlug, source, targetWc) {
    var act = lookupActionAny(actionIdOrSlug);
    if (!act) {
      log("trigger ignored: unknown action " + String(actionIdOrSlug || ""));
      return Promise.resolve({ ok: false, error: "unknown shortcut action" });
    }
    var cfg = readMergedConfig();
    cachedConfig = cfg;
    if (!cfg.enabled) {
      log("trigger refused (" + act.id + "): custom shortcuts are disabled");
      return Promise.resolve({
        ok: false,
        action: act.id,
        error: "Custom shortcuts are disabled (enable them in Settings -> Extra -> Custom Shortcuts)"
      });
    }
    if (act.id === "cancelQuickWrite") {
      try {
        var was = cancelQuickWrite();
        if (was) log("Quick write cancelled (was " + was + ") source=" + String(source || "unknown"));
        return Promise.resolve({ ok: true, action: act.id, cancelled: !!was });
      } catch (e) {
        log("Quick write could not be cancelled: " + ((e && e.message) || String(e)));
        return Promise.resolve({ ok: false, action: act.id, error: "Quick write could not be cancelled" });
      }
    }
    if (act.id === "stopComputerUse") {
      try {
        var count = stopComputerUse();
        if (count) log("Computer Use stopped (sessions: " + count + ") source=" + String(source || "unknown"));
        return Promise.resolve({ ok: true, action: act.id, stopped: count > 0 });
      } catch (e) {
        log("Computer Use could not be stopped: " + ((e && e.message) || String(e)));
        return Promise.resolve({ ok: false, action: act.id, error: "Computer Use could not be stopped" });
      }
    }
    log("trigger action=" + act.id + " source=" + String(source || "unknown"));

    var wc = (targetWc && !targetWc.isDestroyed() && isEligibleUrl(targetWc.getURL() || ""))
      ? targetWc
      : findMainChatWebContents();
    if (!wc) {
      log("trigger failed (" + act.id + "): no active chat webContents");
      return Promise.resolve({ ok: false, action: act.id, error: "no active Claude window" });
    }

    if ((source === "global" || source === "socket" || source === "cli" || source === "second-instance") && act.focusWindow) {
      ensureWindowFocused(wc);
    }

    var navigatedByMain = false;
    if (act.id === "newVoiceChat") {
      try {
        var curPath = new _URL(wc.getURL() || "").pathname;
        if (curPath !== "/new" && curPath !== "/") {
          var nav = globalThis.__cdbNavigation;
          var disp = nav && typeof nav.getDispatcher === "function" ? nav.getDispatcher(wc) : null;
          if (disp && typeof disp.dispatchNavigate === "function") {
            disp.dispatchNavigate("/new");
            navigatedByMain = true;
          }
        }
      } catch (e) {}
    }

    var callArgs = JSON.stringify({ navigatedByMain: navigatedByMain });
    var expr = "(function(){return window.__cdbCustomShortcuts && " +
      "typeof window.__cdbCustomShortcuts.trigger==='function' ? " +
      "window.__cdbCustomShortcuts.trigger(" + JSON.stringify(act.id) + "," + callArgs + ") : " +
      "{ok:false,reason:'page-helper-missing'};})()";

    return wc.executeJavaScript(expr).then(function (res) {
      if (res && res.reason === "page-helper-missing") {
        // Re-inject once and retry if a freshly loaded view had not finished injection yet.
        return wc.executeJavaScript(PAGE_SRC).then(function () {
          return wc.executeJavaScript(expr);
        });
      }
      return res;
    }).catch(function (err) {
      var msg = (err && err.message) || String(err);
      log("trigger execution failed (" + act.id + "): " + msg);
      return { ok: false, action: act.id, error: msg };
    });
  }

  // Build state payload handed to Settings -> Extra -> Custom Shortcuts.
  function statePayload() {
    var cfg = readMergedConfig();
    var sess = sessionSummary();
    var activeCount = 0;
    var boundCount = 0;
    var items = ACTIONS.map(function (act) {
      var b = cfg.bindings[act.id];
      var gs = Object.prototype.hasOwnProperty.call(globalStatus, act.id) ? globalStatus[act.id] : null;
      if (b.accelerator) boundCount++;
      if (cfg.enabled && b.accelerator) activeCount++;
      return {
        id: act.id,
        slug: act.slug,
        title: act.title,
        description: act.description,
        accelerator: b.accelerator,
        scope: b.scope,
        locked: b.locked,
        globalOnly: act.globalOnly === true,
        note: globalOnlyNote(act),
        globalStatus: gs
      };
    });
    return {
      ok: true,
      enabled: cfg.enabled,
      enabledLocked: cfg.enabledLocked,
      lockedByJsonc: cfg.lockedByJsonc,
      source: cfg.enabledSource,
      activeCount: activeCount,
      boundCount: boundCount,
      actions: items,
      session: sess,
      cliCommand: cliCommand(),
      cliFlag: "--trigger-shortcut"
    };
  }

  function globalConflictWarning(id, accel) {
    var gs = Object.prototype.hasOwnProperty.call(globalStatus, id) ? globalStatus[id] : null;
    if (!gs || gs.registered) return "";
    if (gs.reason === "owned") return "Saved, but " + accel + " is taken by " + gs.owner + ".";
    if (gs.reason === "undeliverable") return "Saved, but " + accel + " will not work. " + gs.detail;
    if (gs.reason === "in-use" || gs.reason === "registration-failed") {
      return "Saved, but desktop global shortcut registration was refused (another app may hold \"" +
        accel + "\")." + (ACTION_BY_ID[id].globalOnly ? "" : " In-app trigger still works.");
    }
    return "";
  }

  // Answer once the keys are settled: at once where Electron registers them.
  function afterSync(answer) {
    var p = syncGlobalShortcuts();
    return p && typeof p.then === "function" ? p.then(answer) : answer();
  }

  // --- IPC handlers --------------------------------------------------------

  var handlers = {
    "cdb-shortcuts:pref-read": function () {
      // On KDE ask again who owns the keys: that changes in System Settings.
      return kde.usable === true ? afterSync(statePayload) : statePayload();
    },
    "cdb-shortcuts:pref-set": function (enabled) {
      var cfg = readMergedConfig();
      if (cfg.enabledLocked) {
        return { ok: false, error: "customShortcuts.enabled is set in claude-desktop-extra.jsonc" };
      }
      var nextEnabled = enabled === true;
      var res = mutateJsonConfig(function (cur) {
        cur.enabled = nextEnabled;
        return null;
      });
      if (!res.ok) return res;
      if (nextEnabled) injectIntoAllEligibleWebContents();
      return afterSync(statePayload);
    },
    "cdb-shortcuts:bind": function (actionId, rawAccel) {
      var id = String(actionId || "");
      var act = lookupAction(id);
      if (!act) return { ok: false, error: "Unknown shortcut action" };

      var cfg = readMergedConfig();
      if (cfg.bindings[id] && cfg.bindings[id].locked) {
        return { ok: false, error: act.title + " is set in claude-desktop-extra.jsonc" };
      }

      var parsed = parseAccelerator(rawAccel);
      if (!parsed.ok) return { ok: false, error: parsed.error };

      if (!parsed.empty) {
        for (var i = 0; i < ACTIONS.length; i++) {
          var other = ACTIONS[i];
          if (other.id === id) continue;
          if (cfg.bindings[other.id].accelerator === parsed.canonical) {
            return {
              ok: false,
              error: "\"" + parsed.canonical + "\" is already assigned to " + other.title
            };
          }
        }
      }

      var res = mutateJsonConfig(function (cur) {
        var prev = cur.bindings[id] && typeof cur.bindings[id] === "object" ? cur.bindings[id] : {};
        if (parsed.empty) {
          delete prev.accelerator;
          if (prev.scope && prev.scope !== "app") cur.bindings[id] = prev;
          else delete cur.bindings[id];
        } else {
          cur.bindings[id] = { accelerator: parsed.canonical, scope: act.globalOnly || prev.scope === "global" ? "global" : "app" };
          if (digitShifted[parsed.key]) cur.bindings[id].digitShifted = true;
          if (cur.enabled === undefined && !cfg.enabledLocked) {
            cur.enabled = true;
          }
        }
        return null;
      });
      if (!res.ok) return res;

      // The recorder is done: the answer has to say what became of the new key.
      endRecording();
      return afterSync(function () {
        var afterCfg = readMergedConfig();
        if (!parsed.empty && afterCfg.enabled) injectIntoAllEligibleWebContents();
        if (!parsed.empty && afterCfg.enabled && afterCfg.bindings[id] && afterCfg.bindings[id].scope === "global") {
          var warn = globalConflictWarning(id, parsed.canonical);
          if (warn) return Object.assign(statePayload(), { warning: warn });
        }
        return statePayload();
      });
    },
    "cdb-shortcuts:scope": function (actionId, rawScope) {
      var id = String(actionId || "");
      var act = lookupAction(id);
      if (!act) return { ok: false, error: "Unknown shortcut action" };
      var scope = rawScope === "global" ? "global" : (rawScope === "app" ? "app" : null);
      if (!scope) return { ok: false, error: "Invalid scope" };
      if (act.globalOnly && scope !== "global") return { ok: false, error: act.title + " works as a Global shortcut only" };

      var cfg = readMergedConfig();
      if (cfg.bindings[id] && cfg.bindings[id].locked) {
        return { ok: false, error: act.title + " is set in claude-desktop-extra.jsonc" };
      }

      var res = mutateJsonConfig(function (cur) {
        var prev = cur.bindings[id] && typeof cur.bindings[id] === "object" ? cur.bindings[id] : {};
        cur.bindings[id] = {
          accelerator: typeof prev.accelerator === "string" ? prev.accelerator : "",
          scope: scope
        };
        if (prev.digitShifted === true) cur.bindings[id].digitShifted = true;
        return null;
      });
      if (!res.ok) return res;
      return afterSync(function () {
        var afterCfg = readMergedConfig();
        if (scope === "global" && afterCfg.enabled && afterCfg.bindings[id] && afterCfg.bindings[id].accelerator) {
          var warn = globalConflictWarning(id, afterCfg.bindings[id].accelerator);
          if (warn) return Object.assign(statePayload(), { warning: warn });
        }
        return statePayload();
      });
    },
    "cdb-shortcuts:reset": function () {
      var res = mutateJsonConfig(function (cur) {
        ACTIONS.forEach(function (act) {
          delete cur.bindings[act.id];
        });
        return null;
      });
      if (!res.ok) return res;
      return afterSync(statePayload);
    },
    "cdb-shortcuts:recording": function (active) {
      setRecording(active === true);
      return { ok: true, recording: isRecording() };
    }
  };

  try {
    if (_ipc) {
      Object.keys(handlers).forEach(function (ch) {
        try { _ipc.removeHandler(ch); } catch (e) {}
        _ipc.handle(ch, function (ev) {
          if (!okSender(ev)) {
            return { ok: false, error: "Untrusted IPC sender" };
          }
          var args = Array.prototype.slice.call(arguments, 1);
          try {
            return handlers[ch].apply(null, args);
          } catch (e) {
            return { ok: false, error: (e && e.message) || String(e) };
          }
        });
      });
    }
  } catch (e) {
    log("IPC registration failed: " + ((e && e.message) || e));
  }

  // --- Electron lifecycle wiring -------------------------------------------

  try {
    if (_app && typeof _app.on === "function") {
      _app.on("web-contents-created", function (_ev, wc) {
        wc.on("dom-ready", function () {
          try { if (isEligibleUrl(wc.getURL() || "")) upstreamStarted(); } catch (e) {}
          var cfg = cachedConfig;
          if (!cfg || !cfg.enabled) return;
          injectIntoWebContents(wc);
        });
        wc.on("before-input-event", function (ev, input) {
          try {
            noteDigit(input);
            var cfg = cachedConfig;
            if (!cfg || !cfg.enabled || isRecording()) return;
            if (!wc || wc.isDestroyed() || !isEligibleUrl(wc.getURL() || "")) return;
            for (var i = 0; i < ACTIONS.length; i++) {
              var act = ACTIONS[i];
              var b = cfg.bindings[act.id];
              if (act.globalOnly || !b || !b.parsed) continue;
              if (matchesInput(b.parsed, input)) {
                ev.preventDefault();
                triggerAction(act.id, "in-app", wc);
                return;
              }
            }
          } catch (e) {}
        });
      });

      _app.on("will-quit", function () {
        if (recordingTimer) { clearTimeout(recordingTimer); recordingTimer = null; }
        unregisterOwnGlobals();
        kdeQuit();
      });
      _app.on("quit", kdeQuit); // app.exit() skips will-quit

      if (typeof _app.whenReady === "function") {
        _app.whenReady().then(function () {
          probePortalOnce().then(function () {
            appReady = true;
            syncGlobalShortcuts();
          });
        }, function () {});
      }
    }
  } catch (e) {
    log("lifecycle wiring failed: " + ((e && e.message) || e));
  }

  globalThis.__cdbCustomShortcuts = Object.freeze({
    trigger: function (id, src) {
      return triggerAction(id, src || "cli", null);
    },
    _parseAccelerator: parseAccelerator,
    _matchesInput: matchesInput,
    _syncGlobalShortcuts: syncGlobalShortcuts,
    _statePayload: statePayload
  });

  log("custom shortcuts module initialized");
})();
