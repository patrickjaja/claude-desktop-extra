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
 *     Shortcuts and the Community switch.
 *   - The Quick write hold keys of this package's version (customShortcuts.holdKeys):
 *     stored, checked and shown here, taken by the helper of
 *     js/quick_write_wayland.js. They are never registered as shortcuts, and the
 *     "Enable custom shortcuts" switch does not concern them.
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
      description: "Starts or ends Voice mode in the chat you have open.",
      focusWindow: true
    },
    {
      id: "newVoiceChat",
      slug: "new-voice-chat",
      title: "New voice chat",
      description: "Opens a new chat and starts Voice mode.",
      focusWindow: true
    },
    {
      id: "readAloud",
      slug: "read-aloud",
      title: "Read aloud latest reply",
      description: "Starts, pauses or resumes reading Claude's newest reply aloud.",
      focusWindow: false
    },
    {
      id: "sendNow",
      slug: "send-now",
      title: "Send queued message now",
      description: "Lets Claude read a waiting message at once instead of after the current turn.",
      focusWindow: false
    },
    {
      // Runs in this process (cancelQuickWrite), never in the page. The key is
      // pressed while another app has the focus, so there is no in-app scope.
      id: "cancelQuickWrite",
      slug: "cancel-quick-write",
      title: "Cancel Quick write",
      description: "Stops a running Quick write without typing anything.",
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
      description: "Stops Claude while it uses the computer, like Escape does.",
      focusWindow: false,
      globalOnly: true,
      exampleKey: "J"
    },
    {
      id: "prevOwnMessage",
      slug: "prev-own-message",
      title: "Previous own message",
      description: "Scrolls the open chat up to the start of the message you sent before the one on screen.",
      focusWindow: false
    },
    {
      id: "nextOwnMessage",
      slug: "next-own-message",
      title: "Next own message",
      description: "Scrolls the open chat down to the start of the next message you sent.",
      focusWindow: false
    },
    {
      id: "exportChat",
      slug: "export-chat",
      title: "Export chat",
      description: "Opens the export dialog for the chat on screen, once Export a chat is on under Community.",
      focusWindow: true
    },
    {
      // Runs in this process (toggleAutoRead); the page only shows the answer.
      id: "autoReadAloud",
      slug: "auto-read-aloud",
      title: "Read replies aloud on/off",
      description: "Turns reading every finished reply aloud on or off and shows which it is now.",
      focusWindow: false
    }
  ];
  // Need the shared chat helper in the page.
  var WITH_HELPER = ["readAloud", "prevOwnMessage", "nextOwnMessage", "exportChat"];
  // Jump through a chat. A held key repeats: only the first press jumps, but every repeat
  // is taken, or the page would scroll by itself (Alt+Up and Alt+Down do).
  var JUMPS = ["prevOwnMessage", "nextOwnMessage"];
  // What the page may answer to the jumps and to Export chat. It is claude.ai's page: only
  // these words are passed on, anything else is "refused".
  var CHAT_REASONS = ["no-helper", "not-a-chat", "upstream-keys", "no-messages", "no-rows", "nothing-to-go-to",
    "not-loaded", "failed", "off", "unknown-command", "no-chat", "two-chats", "page-helper-missing"];
  // Anthropic has jump keys of its own on these two, behind a feature flag. A jump of ours
  // that is bound to one of them takes the key from the page only once the page has said
  // that the flag is off (askUpstreamJumps). On any other key ours takes nothing from
  // Anthropic: there the page itself refuses the jump and says why.
  var UPSTREAM_JUMP_KEYS = ["Alt+Up", "Alt+Down"];
  // When the page is asked, in ms after the page script went in, until it can tell: its
  // flags come some time after the page. Main asks because its timers also run while the
  // window is hidden.
  var JUMP_ASKS = [0, 500, 1500, 3000, 6000, 12000, 24000];
  // webContents -> "asking", "on", "off" or "lost" (no answer to the last question), for
  // its current document.
  var upstreamJumps = new WeakMap();
  var docNumber = new WeakMap(); // webContents -> which document it is on, for late answers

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

  // --- Quick write hold keys: names -----------------------------------------
  // A key that is held is no accelerator: it can be a modifier alone, and left and
  // right are two keys. Stored: RightCtrl, RightCtrl+RightShift, F8, ScrollLock; on a
  // desktop that takes combinations also Ctrl+Space or Ctrl+Alt+D. `name` is the same key in the
  // helpers' requests, where upstream's names are the base (right-control). Both are read.

  var HOLD_ROLES = [
    { id: "dictate", title: "Dictate", description: "Hold this key and speak. Claude types what you say." },
    { id: "talk", title: "Speak", description: "Hold this key and say what you want written or changed." },
    { id: "card", title: "Type", description: "Hold this key for a small box where you type what you want." }
  ];
  var HOLD_MODS = {
    rightctrl: ["RightCtrl", "right-control", "Right Ctrl", "Ctrl"],
    rightshift: ["RightShift", "right-shift", "Right Shift", "Shift"],
    rightalt: ["RightAlt", "right-option", "Right Alt", "Alt"],
    leftctrl: ["LeftCtrl", "left-control", "Left Ctrl", "Ctrl"],
    leftshift: ["LeftShift", "left-shift", "Left Shift", "Shift"],
    leftalt: ["LeftAlt", "left-option", "Left Alt", "Alt"]
  };
  HOLD_MODS.rightcontrol = HOLD_MODS.rightctrl;
  HOLD_MODS.rightoption = HOLD_MODS.rightalt;
  HOLD_MODS.leftcontrol = HOLD_MODS.leftctrl;
  HOLD_MODS.leftoption = HOLD_MODS.leftalt;
  var HOLD_NAMED = {
    pause: ["Pause", "pause", "Pause"],
    scrolllock: ["ScrollLock", "scroll-lock", "Scroll Lock"],
    insert: ["Insert", "insert", "Insert"],
    menu: ["Menu", "menu", "Menu"]
  };
  var HOLD_ONE = "A hold key is one key, or two modifiers such as Right Ctrl and Right Shift.";

  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  // -> {ok, empty} | {ok, token, name, cls, label, accel} | {ok: false, error}.
  // accel: the key as a shortcut, "" for modifiers, which no shortcut can be.
  function parseHoldKey(raw) {
    var text = String(raw || "").trim();
    if (!text) return { ok: true, empty: true };
    if (text.length > 80) return { ok: false, error: "Shortcut string is too long" };
    var parts = splitShortcutTokens(text), mods = [], rest = [];
    parts.forEach(function (tok) {
      var low = tok.toLowerCase().replace(/(\w)[-_ ](?=\w)/g, "$1");
      if (own(HOLD_MODS, low)) mods.push(HOLD_MODS[low]); else rest.push(own(HOLD_NAMED, low) ? HOLD_NAMED[low][0] : tok);
    });
    if (!rest.length) {
      if (!mods.length || mods.length > 2) return { ok: false, error: HOLD_ONE };
      if (mods.length === 2 && mods[0][3] === mods[1][3]) return { ok: false, error: "Use two different keys, for example Right Ctrl and Right Shift." };
      var order = ["Ctrl", "Shift", "Alt"];
      mods.sort(function (a, b) { return order.indexOf(a[3]) - order.indexOf(b[3]); });
      var all = function (i, sep) { return mods.map(function (m) { return m[i]; }).join(sep); };
      return { ok: true, token: all(0, "+"), name: all(1, "+"), label: all(2, " + "), accel: "",
        cls: mods.length === 2 ? "modifier-pair" : /^Right/.test(mods[0][0]) ? "right-modifier" : "left-modifier", left: /Left/.test(all(0, "+")) };
    }
    var key = rest[rest.length - 1], fn = /^f([1-9]|1[0-9]|2[0-4])$/i.test(key), named = own(HOLD_NAMED, key.toLowerCase()) ? HOLD_NAMED[key.toLowerCase()] : null;
    if (rest.some(function (t) { return /^(super|meta|command|cmd)$/i.test(t); }) && (rest.length === 1 || /^(super|meta|command|cmd)$/i.test(key))) {
      return { ok: false, error: "Your desktop uses this key itself." };
    }
    if (parts.length === 1) {
      if (fn) { key = key.toUpperCase(); return { ok: true, token: key, name: key.toLowerCase(), label: key, accel: key, cls: Number(key.slice(1)) > 12 ? "function-high" : "function" }; }
      if (named) return { ok: true, token: named[0], name: named[1], label: named[2], accel: "", cls: "function" };
      if (/^(caps|num)lock$/i.test(key)) return { ok: false, error: "This key switches something on and off, so it cannot be held." };
      if (own(MOD_ALIASES, key.toLowerCase())) return { ok: false, error: "Say which one: left or right, for example RightCtrl." };
      return { ok: false, error: "You need this key for typing. Use a function key or a modifier such as Right Ctrl." };
    }
    // Not what a modifier is held with, but a combination: left or right does not count.
    var p = parseAccelerator(mods.map(function (m) { return m[3]; }).concat(rest).join("+"), true);
    if (!p.ok) return p;
    return { ok: true, token: p.canonical, name: p.canonical.toLowerCase(), label: p.canonical, accel: p.canonical, cls: "chord" };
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
      holdKeys: holdKeysFrom(jcRaw, jsRaw),
      enabled: enabled,
      enabledLocked: enabledLocked,
      enabledSource: enabledSource,
      lockedByJsonc: enabledLocked,
      bindings: bindings
    };
  }

  function plainObj(v) { return v && typeof v === "object" && !Array.isArray(v) ? v : null; }

  // role -> {locked, key: parseHoldKey() or null, bad: the text that is no key}.
  // One value for all desktops; where it cannot be used the default counts.
  function holdKeysFrom(jcRaw, jsRaw) {
    var jc = plainObj(plainObj(jcRaw) && jcRaw.holdKeys), js = plainObj(plainObj(jsRaw) && jsRaw.holdKeys), out = Object.create(null);
    HOLD_ROLES.forEach(function (role) {
      var locked = jcRaw === false || !!(jc && own(jc, role.id));
      var raw = jcRaw === false ? "" : locked ? jc[role.id] : js && own(js, role.id) ? js[role.id] : "";
      var p = typeof raw === "string" ? parseHoldKey(raw) : { ok: false };
      out[role.id] = { locked: locked, key: p.ok && !p.empty ? p : null, bad: p.ok ? "" : String(raw).slice(0, 80) };
    });
    return out;
  }

  function isDefaultStoredObj(obj) {
    if (!obj || typeof obj !== "object") return true;
    if (obj.enabled === true) return false;
    if (plainObj(obj.holdKeys) && Object.keys(obj.holdKeys).length) return false;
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
        keepOriginal(p, raw);
      }
    }

    var cur = (cfg[PREF_KEY] && typeof cfg[PREF_KEY] === "object" && !Array.isArray(cfg[PREF_KEY]))
      ? JSON.parse(JSON.stringify(cfg[PREF_KEY]))
      : {};
    if (!cur.bindings || typeof cur.bindings !== "object" || Array.isArray(cur.bindings)) {
      cur.bindings = {};
    }
    // A key written by hand as plain text works (normalizeBindingSpec); give it
    // the object form before the change and the pruning below see it.
    Object.keys(cur.bindings).forEach(function (k) {
      var act = lookupAction(k), raw = cur.bindings[k];
      if (!act || typeof raw !== "string") return;
      var p = parseAccelerator(raw);
      if (!p.ok || p.empty) return;
      cur.bindings[k] = { accelerator: p.canonical, scope: act.globalOnly ? "global" : "app" };
      if (digitShifted[p.key]) cur.bindings[k].digitShifted = true;
    });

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
    HOLD_ROLES.forEach(function (role) { if (plainObj(cur.holdKeys) && !cur.holdKeys[role.id]) delete cur.holdKeys[role.id]; });
    if (!plainObj(cur.holdKeys) || !Object.keys(cur.holdKeys).length) delete cur.holdKeys;
    if (isDefaultStoredObj(cur)) delete cfg[PREF_KEY];
    else cfg[PREF_KEY] = cur;

    try {
      writeKeeping(p, JSON.stringify(cfg, null, 2) + "\n");
    } catch (e4) {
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
      else if (env.UMBRIEL_SOCKET) desktop = "Umbriel";
      else if (env.NIRI_SOCKET) desktop = "niri";
      else if (env.WAYFIRE_SOCKET || env.WAYFIRE_CONFIG_FILE) desktop = "Wayfire";
      else if (env.KDE_FULL_SESSION) desktop = "KDE";
    }
    var upper = desktop.toUpperCase();
    var family = "other";
    if (upper.indexOf("KDE") >= 0 || upper.indexOf("PLASMA") >= 0) family = "kde";
    else if (upper.indexOf("GNOME") >= 0) family = "gnome";
    else if (upper.indexOf("HYPRLAND") >= 0) family = "hyprland";
    else if (upper.indexOf("SWAY") >= 0) family = "sway";
    else if (upper.indexOf("NIRI") >= 0) family = "niri";
    else if (upper.indexOf("UMBRIEL") >= 0) family = "umbriel";
    else if (upper.indexOf("WAYFIRE") >= 0) family = "wayfire";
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
      note = "Wayland (" + s.desktop + ") - in-app shortcuts work; no GlobalShortcuts desktop portal here, so bind `claude-desktop --trigger-shortcut <action>" + profileFlag() + "` in your compositor for global hotkeys.";
    } else if (s.family === "hyprland") {
      note = "Wayland (Hyprland) - in-app shortcuts work; global hotkeys need a `global` or `exec, claude-desktop --trigger-shortcut <action>" + profileFlag() + "` bind in hyprland.conf.";
    } else if (s.family === "gnome") {
      note = "Wayland (GNOME) - in-app shortcuts work; global portal binds require approving the system prompt once (or bind `claude-desktop --trigger-shortcut <action>" + profileFlag() + "` in GNOME Settings -> Keyboard).";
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
  // The Quick write helper gives its keys back meanwhile, or they never reach the page.
  // Resolves when it did. Undefined when there is nothing to wait for.
  function pauseHoldKeys(yes) {
    // Applying the keys ends the pause as well.
    if (yes !== true && holdKeysStale && !isRecording()) return reapplyHoldKeys();
    var q = globalThis.__cdbQuickWrite;
    try { return q && typeof q.pauseKeys === "function" ? q.pauseKeys(yes) : undefined; } catch (e) { return undefined; }
  }
  function setRecording(active) {
    if (recordingTimer) { clearTimeout(recordingTimer); recordingTimer = null; }
    var was = isRecording();
    recordingUntil = active ? (Date.now() + RECORDING_TTL_MS) : 0;
    if (active) {
      recordingTimer = setTimeout(function () {
        recordingTimer = null;
        recordingUntil = 0;
        pauseHoldKeys(false);
        syncGlobalShortcuts();
      }, RECORDING_TTL_MS + 50);
      if (recordingTimer && typeof recordingTimer.unref === "function") recordingTimer.unref();
    }
    if (isRecording() !== was) syncGlobalShortcuts();
    return pauseHoldKeys(active);
  }

  // The page that records can go away without a word: closed, crashed or replaced by
  // another one. And while no window of ours has the keyboard nothing is recorded.
  var recorder = null, watchedPages = new WeakSet();
  function watchRecorderPage(wc) {
    recorder = wc || null;
    if (!wc || typeof wc.on !== "function" || watchedPages.has(wc)) return;
    watchedPages.add(wc);
    ["destroyed", "render-process-gone", "did-navigate"].forEach(function (type) {
      wc.on(type, function () { if (recorder === wc) recordingOver(); });
    });
  }
  function recordingOver() {
    recorder = null;
    if (isRecording()) setRecording(false);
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
    if (!m || typeof input.key !== "string" || input.key.length !== 1) return;
    var was = digitShifted[m[1]] === true;
    digitShifted[m[1]] = !/^[0-9]$/.test(input.key);
    // A hold key that may now be used, or no longer: the helper has to be told.
    if (was !== digitShifted[m[1]] && holdKeyUses(m[1])) reapplyHoldKeys();
  }
  function holdKeyUses(digit) {
    if (detectSessionRaw().family !== "kde") return false;
    var stored = readMergedConfig().holdKeys;
    return HOLD_ROLES.some(function (role) { var k = stored[role.id].key; return !!k && k.cls === "chord" && parseAccelerator(k.accel, true).key === digit; });
  }
  // Keys sent during a recording would end the helper's pause: they wait for its end.
  var holdKeysStale = false;
  function reapplyHoldKeys() {
    var q = globalThis.__cdbQuickWrite;
    holdKeysStale = isRecording();
    if (holdKeysStale || !q || typeof q.applyHoldKeys !== "function") return undefined;
    return Promise.resolve(q.applyHoldKeys()).catch(ignore);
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
    var kdeState = globalThis.__cdbKdeGsRebind && globalThis.__cdbKdeGsRebind.state;
    var found = Object.keys((kdeState && kdeState.accelerators) || {});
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
    releaseHoldAccel();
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
      askUpstreamJumps(wc);
    } catch (e) {}
  }

  function onUpstreamJumpKey(act, b) {
    return JUMPS.indexOf(act.id) >= 0 && UPSTREAM_JUMP_KEYS.indexOf(b.parsed.canonical) >= 0;
  }
  // Once per document, and only when a jump of ours sits on one of Anthropic's keys: the
  // answer costs a walk through the page's React tree.
  function askUpstreamJumps(wc) {
    var cfg = cachedConfig;
    if (upstreamJumps.has(wc) || !cfg || !cfg.enabled) return;
    if (!ACTIONS.some(function (act) { var b = cfg.bindings[act.id]; return !!b && !!b.parsed && onUpstreamJumpKey(act, b); })) return;
    var doc = docNumber.get(wc);
    upstreamJumps.set(wc, "asking");
    function current() { return !wc.isDestroyed() && docNumber.get(wc) === doc && upstreamJumps.get(wc) === "asking"; }
    function ask(n) {
      if (!current()) return;
      wc.executeJavaScript("(function(){var s=window.__cdbCustomShortcuts;return s&&s.upstreamJumps?s.upstreamJumps():'unknown';})()").then(null, function () {}).then(function (is) {
        if (!current()) return;
        if (is === "on" || is === "off") { upstreamJumps.set(wc, is); return; }
        if (n + 1 < JUMP_ASKS.length) { setTimeout(function () { ask(n + 1); }, JUMP_ASKS[n + 1] - JUMP_ASKS[n]); return; }
        upstreamJumps.set(wc, "lost");
        log("the page's feature flags could not be read; its own jump keys count as off");
      });
    }
    ask(0);
  }
  // Does this key belong to the page? Yes while the flag is on or not known yet. No once
  // every question went unanswered: the flag was off wherever it was seen, and a moved
  // anchor must not switch these two actions off for everybody.
  function leftToPage(wc, act, b) {
    if (!onUpstreamJumpKey(act, b)) return false;
    askUpstreamJumps(wc);
    var is = upstreamJumps.get(wc);
    return is === "on" || is === "asking";
  }

  // The page script reads the Read aloud control through the shared chat helper
  // (js/chat_page_kit_*.js), which goes into a page only for a feature that is on.
  // isOn asks this module: the two config files are merged field by field here, so a
  // .jsonc that only holds key bindings does not switch the shortcuts off.
  var HELPER_FEATURE = "custom-shortcuts";
  (globalThis.__cdbPageFeatureQ = globalThis.__cdbPageFeatureQ || []).push({
    id: HELPER_FEATURE,
    key: PREF_KEY,
    src: "window.__cdbChat.define(\"custom-shortcuts\", { start: function () {}, stop: function () {} });",
    isOn: function () { return readMergedConfig().enabled === true; }
  });
  function refreshChatHelper() {
    var kit = globalThis.__cdbPageFeature;
    if (kit) kit.refresh(HELPER_FEATURE);
    else log("the shared chat helper is not in this build");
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

  // --- Cancel Quick write: the key while the hold key is down ---------------
  // X11 only. Upstream's hold keys are modifiers (Right Ctrl, Right Ctrl + Right
  // Shift, Right Alt), and it lets go of them for the apps the moment a hold counts
  // (about 0.4 s). From then on our key arrives without them, the X server does not
  // find the registered one, and the app in front gets it: Ctrl+K pressed as K under
  // Right Ctrl typed a "k". So for the length of the hold the key is taken without
  // those modifiers too. Upstream sees the key press all the same and cancels.
  // Wayland: the compositor's helper deals with the keys of a hold.
  var holdAccel = "";

  function releaseHoldAccel() {
    if (!holdAccel) return;
    try { _gs.unregister(holdAccel); } catch (e) {}
    holdAccel = "";
  }

  function takeHoldAccel(c, hold) {
    releaseHoldAccel();
    var accel = ownGlobalAccels.cancelQuickWrite;
    // A double tap: no key is down, ours arrives as it is set.
    if (!accel || hold.down !== true || hold.latched || isRecording() || detectSessionRaw().sessionType !== "x11") return;
    var held = String((c.config || {})[{ tell: "holdTalk", card: "holdCard", dictate: "holdDictate" }[hold.key]] || "");
    var bare = accel.split("+").filter(function (part) {
      return !(part === "Control" && /control/.test(held) || part === "Alt" && /option/.test(held) || part === "Shift" && /shift/.test(held));
    }).join("+");
    try {
      if (bare === accel || _gs.isRegistered(bare)) return;
      if (_gs.register(bare, function () { triggerAction("cancelQuickWrite", "global", null); })) holdAccel = bare;
    } catch (e) {}
  }

  // Upstream sets its controller once, long after this module has loaded.
  (function () {
    var controller = globalThis.__cdbQuickWriteController;
    Object.defineProperty(globalThis, "__cdbQuickWriteController", {
      configurable: true,
      enumerable: true,
      get: function () { return controller; },
      set: function (c) {
        controller = c;
        if (!c || typeof c.on !== "function") return;
        c.on("hold", function (hold) { takeHoldAccel(c, hold); });
        // A key without a modifier is given back as soon as nothing runs any more,
        // so that a lost key release cannot keep a letter from the other apps. The
        // outcome of the insert before can come in the middle of the next hold.
        c.on("outcome", function () { if (holdAccel.indexOf("+") < 0 && !(c.state && c.state.kind !== "idle")) releaseHoldAccel(); });
      }
    });
  })();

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

  // For a command the user runs: without it the command reaches the default profile.
  // A name of another shape is not repeated.
  function profileFlag() {
    var name = String(process.env.CLAUDE_PROFILE || "");
    return /^[A-Za-z0-9_-]+$/.test(name) ? " --profile=" + name : "";
  }

  // How this app is started from a shell, for the commands the page shows.
  function cliCommand() {
    var cmd = "claude-desktop";
    var img = process.env.APPIMAGE;
    if (img) cmd = /^[\w@%+=:.\/-]+$/.test(img) ? img : "'" + img.replace(/'/g, "'\\''") + "'";
    return cmd + profileFlag();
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
        return (st.helperBroken ? "Quick write's helper could not be started" : "Quick write is not available on this desktop") + ", so this action does nothing here.";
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
    if (s.family === "umbriel") {
      return "If the Global key does nothing on Umbriel, add this to the [keybinds] section of your Umbriel configuration instead: \"Ctrl+Alt+" + act.exampleKey + "\" = " + JSON.stringify("spawn " + cmd);
    }
    if (s.family === "wayfire") {
      var bind = act.slug.replace(/-/g, "_");
      return "Wayfire gives apps no Global keys. Add these two lines to the [command] section of your Wayfire configuration instead, with \"command\" in the list of plugins: binding_" + bind +
        " = <ctrl> <alt> KEY_" + act.exampleKey + " and command_" + bind + " = " + cmd;
    }
    if (s.sessionType === "xwayland") {
      return "In XWayland mode a Global key only fires while an X11 window has the focus. Bind this command in your desktop's keyboard settings instead: " + cmd;
    }
    return "";
  }

  // Shows one line in the page. Never rejects.
  function sayInPage(wc, text) {
    if (!wc) return Promise.resolve();
    var expr = "(function(){var s=window.__cdbCustomShortcuts;return !!(s&&s.notice)&&s.notice(" + JSON.stringify(text) + ");})()";
    return wc.executeJavaScript(expr).then(function (shown) {
      if (shown !== true) return wc.executeJavaScript(PAGE_SRC).then(function () { return wc.executeJavaScript(expr); });
    }).then(null, function () {});
  }

  // The switch belongs to the "Read replies aloud" feature, which writes the config file:
  // globalThis.__cdbAutoReadToggle() -> Promise of { ok: true, on } or { ok: false, reason }.
  // Always settles. A press while the switch is still being made joins that one.
  // The notice goes to the window with the focus, else at once to the first one.
  var AUTO_READ_WAIT_MS = 5000;
  var autoReadRun = null;
  function askAutoRead(toggle) {
    return new Promise(function (resolve) {
      var timer = setTimeout(function () { resolve({ ok: false, reason: "timeout" }); }, AUTO_READ_WAIT_MS);
      Promise.resolve().then(toggle).then(function (r) {
        if (r && r.ok === true && typeof r.on === "boolean") return { ok: true, on: r.on };
        return { ok: false, reason: String((r && r.reason) || "failed").replace(/\s+/g, " ").slice(0, 200) };
      }).then(null, function () {
        log("auto read toggle failed");
        return { ok: false, reason: "failed" };
      }).then(function (r) { clearTimeout(timer); resolve(r); });
    });
  }
  function toggleAutoRead(wc) {
    var NAME = "Read replies aloud";
    var toggle = globalThis.__cdbAutoReadToggle;
    if (typeof toggle !== "function") {
      return sayInPage(wc, NAME + " is not available").then(function () {
        return { ok: false, action: "autoReadAloud", reason: "not-available" };
      });
    }
    if (!autoReadRun) {
      autoReadRun = askAutoRead(toggle).then(function (r) { autoReadRun = null; return r; });
    }
    return autoReadRun.then(function (r) {
      var text = r.ok ? NAME + ": " + (r.on ? "on" : "off")
        : r.reason === "locked" ? NAME + " is set in claude-desktop-extra.jsonc"
        : r.reason === "timeout" ? NAME + " did not answer. Try again."
        : NAME + " could not be changed";
      return sayInPage(wc, text).then(function () {
        return r.ok ? { ok: true, action: "autoReadAloud", on: r.on } : { ok: false, action: "autoReadAloud", reason: r.reason };
      });
    });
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
    if (act.id === "autoReadAloud") return toggleAutoRead(wc);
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
    // Some also need the shared chat helper. A page from before the switch was
    // turned on by hand in the config file has neither; the retry then puts both in.
    var first = WITH_HELPER.indexOf(act.id) < 0 ? expr
      : "(function(){return window.__cdbChat ? " + expr + " : {ok:false,reason:'page-helper-missing'};})()";

    var doc = docNumber.get(wc);
    return wc.executeJavaScript(first).then(function (res) {
      if (res && res.reason === "page-helper-missing") {
        if (WITH_HELPER.indexOf(act.id) >= 0) refreshChatHelper();
        // Re-inject once and retry if a freshly loaded view had not finished injection yet.
        return wc.executeJavaScript(PAGE_SRC).then(function () {
          return wc.executeJavaScript(expr);
        });
      }
      return res;
    }).then(function (res) {
      if (JUMPS.indexOf(act.id) < 0 && act.id !== "exportChat") return res;
      if (res && res.ok === true) return { ok: true, action: act.id };
      var why = res && CHAT_REASONS.indexOf(res.reason) >= 0 ? res.reason : "refused";
      // The flag went on since the page was asked. Only on the word of a jump, and not of a
      // document that is gone.
      if (why === "upstream-keys" && JUMPS.indexOf(act.id) >= 0 && docNumber.get(wc) === doc) upstreamJumps.set(wc, "on");
      return { ok: false, action: act.id, reason: why };
    }).catch(function (err) {
      var msg = (err && err.message) || String(err);
      log("trigger execution failed (" + act.id + "): " + msg);
      return { ok: false, action: act.id, error: msg };
    });
  }

  // --- Quick write hold keys: the page's rows -------------------------------

  var HOLD_DESKTOPS = { gnome: "GNOME", kde: "KDE Plasma", sway: "sway", hyprland: "Hyprland", umbriel: "Umbriel", wayfire: "Wayfire", niri: "niri" };
  var HOLD_WHERE = "Settings > Desktop app > Quick write";
  // GNOME: recorded, but GNOME was not asked yet. role -> parseHoldKey() (empty = the
  // default). Not stored: an app start must not ask because of a change left behind.
  var holdDraft = Object.create(null);
  var holdApplying = false;
  var holdMessage = null; // {text, bad}: how the last question ended

  function quickWritePrefs() {
    var cfg = readFileJson(pathFor("claude_desktop_config.json"));
    return (cfg && plainObj(cfg.preferences)) || {};
  }
  // What upstream's three menus say, with upstream's defaults. The names are listed in
  // baseline/CUSTOM_SHORTCUTS_ANCHORS.md.
  function menuKeys() {
    var p = quickWritePrefs();
    function pick(v, def) { return typeof v === "string" && v ? v : def; }
    return {
      dictate: pick(p.sableOtterDictateHold, "right-control"),
      talk: pick(p.sableOtterTalkHold, "right-control+right-shift"),
      card: pick(p.sableOtterCardHold, "right-option")
    };
  }
  // The user's keys, for the adapter: role -> {name, cls, label}.
  function ownHoldKeys() {
    var stored = readMergedConfig().holdKeys, out = {};
    HOLD_ROLES.forEach(function (role) {
      var k = stored[role.id].key;
      // A key that may not be used here counts as not set, wherever it came from.
      if (k && !holdRefusal(k)) out[role.id] = { name: k.name, cls: k.cls, label: k.label };
    });
    return out;
  }
  // The desktop's answer: {role: name}. A default needs no entry.
  function storeChosenHoldKeys(take, defaults) {
    var stored = readMergedConfig().holdKeys;
    var res = mutateJsonConfig(function (cur) {
      cur.holdKeys = plainObj(cur.holdKeys) || {};
      HOLD_ROLES.forEach(function (role) {
        if (!own(take, role.id) || stored[role.id].locked) return;
        var p = parseHoldKey(take[role.id]);
        if (!p.ok || p.empty) return;
        if (p.name === defaults[role.id]) delete cur.holdKeys[role.id]; else cur.holdKeys[role.id] = p.token;
      });
      return null;
    });
    if (!res.ok) log("hold keys not stored: " + res.error);
  }

  function dot(t) { return !t || /[.!?]$/.test(t) ? t : t + "."; }
  function holdLabel(name) {
    var p = parseHoldKey(name);
    return p.ok && !p.empty ? p.label : String(name || "");
  }
  // May this key (parseHoldKey's answer) be used here: "" when it may, else why not.
  // The recorder passes `hk` (the helper's offer), which adds the check by class; a
  // stored key gets that one from the adapter. A key of the settings files is refused
  // only on KDE and only when it is a combination: a single key such as F12 written by
  // hand counts, and GNOME has its own keys bound, whatever we would say.
  function holdRefusal(p, hk, desktop) {
    var kde = detectSessionRaw().family === "kde";
    if (!hk && (!kde || p.cls !== "chord")) return "";
    if (p.accel && RESERVED_CHORDS.has(p.accel)) return "\"" + p.label + "\" is reserved for standard app or editing shortcuts";
    var why = hk ? holdClassError(p, hk, desktop) : "";
    if (why || !kde || p.cls !== "chord") return why;
    var chord = parseAccelerator(p.accel, true);
    // digitShifted is known only after a key press on that digit; until then the key
    // is let through, and on such a layout it just never fires.
    return kdeCannotDeliver({ parsed: chord, digitShifted: digitShifted[chord.key] === true });
  }
  // Why this desktop cannot have the key, "" when it can.
  function holdClassError(p, hk, desktop) {
    if (own(hk.classes, p.cls)) return "";
    if (p.cls === "chord") return desktop + " cannot use combinations as a hold key. Use one key, or two modifiers such as Right Ctrl and Right Shift.";
    if (p.cls === "function-high") return desktop + " does not know this key by name. Use a key from F1 to F10.";
    if (p.cls === "function") return desktop === "Wayfire" ? "Function keys need Wayfire 0.11 or newer. Use a modifier such as Right Ctrl." : desktop + " cannot use this key. Use a modifier such as Right Ctrl.";
    return desktop + " does not report when this key is released. Use a function key.";
  }

  function canHold(hk, p) { return p.ok && !p.empty && own(hk.classes, p.cls); }
  function stepForKeys(st) {
    return !!st.caps && Array.isArray(st.caps.setup) && st.caps.setup.some(function (s) { return !!s && Array.isArray(s.for) && s.for.indexOf("keys") >= 0; });
  }
  // Is one of the user's keys in the file (not the .jsonc)? Also one that does not count
  // here, or is no key at all.
  function holdStored(mine) { return !mine.locked && !!(mine.key || mine.bad); }
  // Take stored keys out of the file. -> mutateJsonConfig()'s answer.
  function forgetHoldKeys(ids) {
    return mutateJsonConfig(function (cur) {
      ids.forEach(function (id) { if (plainObj(cur.holdKeys)) delete cur.holdKeys[id]; });
      return null;
    });
  }

  // The way to get a key back that apps do not see alone: every mode that uses it needs
  // another one. By default Right Ctrl is the key for Dictate and half of that for Speak.
  function aloneAdvice(role, p, hk) {
    var parts = p.ok && !p.empty ? p.name.split("+") : [];
    var others = HOLD_ROLES.filter(function (x) {
      var o = parseHoldKey((hk.roles[x.id] || {}).key);
      return x.id !== role.id && hk.roles[x.id].source !== "off" && o.ok && !o.empty && o.name.split("+").some(function (k) { return parts.indexOf(k) >= 0; });
    }).map(function (x) { return x.title; });
    if (!others.length) return " If you need it, set another key here.";
    return " If you need " + (parts.length > 1 ? "one of them" : "it") + ", set another key here and for " + others.join(" and ") + ", which " + (others.length > 1 ? "use" : "uses") + " it too.";
  }

  // Everything the page draws in its section "Quick write keys"; null without the adapter.
  function holdState() {
    var q = globalThis.__cdbQuickWrite, st = null;
    try { st = q.status(); } catch (e) {}
    if (!st || !st.holdKeys) return null;
    var hk = st.holdKeys, stored = readMergedConfig().holdKeys, enabled = st.started === true || quickWritePrefs().sableOtterEnabled === true;
    var desktop = HOLD_DESKTOPS[st.desktop] || HOLD_DESKTOPS[st.desktopKey] || detectSessionRaw().desktop;
    var ours = st.wayland === true && st.provided === true, theirs = !ours && (st.wayland !== true || st.upstream === true);
    var out = {
      provider: ours ? "extra" : theirs ? "anthropic" : "none", desktop: desktop, editable: ours && !!hk.classes, confirm: hk.confirm, line: "",
      asking: holdApplying || (hk.confirm && hk.asking), dirty: false, message: holdMessage, looked: !!st.caps, rows: [],
      // Something for "Reset this page" in here, also where the rows are read only.
      stored: HOLD_ROLES.some(function (role) { return holdStored(stored[role.id]); })
    };
    // The helper's own keys (niri), and none can be held before its step is done.
    // The adapter gave its helper up: nothing is bound until Quick write starts anew.
    var gaveUp = ours && enabled && st.failed === true && !(st.usable === false && st.offered === false);
    var stepFirst = ours && enabled && !!hk.classes && !hk.confirm && !!hk.defaults && !!st.caps && st.caps.keys === "none" && stepForKeys(st);
    if (!ours && !theirs) {
      out.line = (st.helperBroken ? "Quick write's helper could not be started, so there are no keys to set. Run claude-desktop --diagnose" + profileFlag() + " in a terminal to see why." : "Quick write is not available on this desktop.") +
        (out.stored ? " Your own keys " + (st.helperBroken ? "" : "for other desktops ") + "are kept. Reset this page removes them." : "");
      return out;
    }
    if (theirs) {
      out.line = "Anthropic's version runs here. Change its keys in " + HOLD_WHERE + "." +
        (st.choice ? " To use your own keys, switch to Claude Desktop Extra's version there." : "");
    } else if (gaveUp) {
      out.line = dot((/^Quick write/.test(st.reason || "") ? "" : "Quick write is off" + (st.reason ? ": " : "")) + (st.reason || "")) + " Turn Dictate anywhere off and on again, or restart Claude.";
    } else if (!hk.classes) {
      // Refused and not offered: the section that would say why is not drawn there.
      out.line = st.usable === false && st.offered === false && st.reason ? "Quick write does not work here, so its keys cannot be changed. " + dot((/^Quick write/.test(st.reason) ? "" : "Quick write is off: ") + st.reason)
        : st.usable === false ? "Quick write does not work here yet, so its keys cannot be changed. " + HOLD_WHERE + " says what is missing."
        : !st.caps ? "The keys can be changed once Claude has looked at what this desktop can do."
          : "The helper for this desktop cannot use other keys. Change them in " + HOLD_WHERE + ".";
    } else if (stepFirst) out.line = "These keys work once the step in " + HOLD_WHERE + " is done.";
    else if (!enabled) out.line = "These keys count once Dictate anywhere is on in " + HOLD_WHERE + ".";
    else if (hk.confirm) out.line = desktop + " asks once, in a window of its own, for each change you apply. If a key does nothing, another " + desktop + " shortcut has it.";

    var live = 0, dead = 0;
    out.rows = HOLD_ROLES.map(function (role) {
      var r = hk.roles[role.id], mine = stored[role.id], draft = holdDraft[role.id], notes = [], error = "";
      var p = parseHoldKey(r.key), label = r.label || holdLabel(r.key);
      var cost = r.cost || (hk.classes && p.ok && !p.empty && hk.classes[p.cls]) || "";
      var defName = hk.defaults && hk.defaults[role.id];
      if (draft) label = draft.empty ? holdLabel(defName) : draft.label;
      var isOwn = r.source === "own", off = r.source === "off";
      // Our helper has not answered: its defaults may differ from the menus' keys.
      var unknown = ours && !st.caps && !off;
      if (unknown) label = "Not known yet";
      var never = mine.key ? holdRefusal(mine.key) : "";
      // GNOME: no key at all is set for the mode, whatever the row names. Without a
      // refusal (Quick write was turned off and on) the helper's caps tell it.
      var unset = ours && !gaveUp && hk.confirm && !off && !draft && !r.bound && r.code !== "pending" && !out.asking &&
        (!!r.refused || (st.started === true && !!st.caps && st.caps.keys === "none"));
      if (off) { label = "Off"; notes.push("Turned off in " + HOLD_WHERE + (mine.key && !theirs && !never ? ". Your own key " + mine.key.label + " counts once it is on there." : ".")); }
      else if (draft) notes.push("Not applied yet.");
      // GNOME has another one: its window was cancelled, or another key was typed there.
      else if (isOwn && hk.confirm && r.bound && mine.key && r.code !== "pending" && !(p.ok && p.name === mine.key.name)) {
        notes.push("Your key " + mine.key.label + " is not set on " + desktop + ", so " + label + " counts here. To use it here too, record it again and click Apply.");
      } else notes.push(isOwn ? "Your own key." : role.description);
      if (unknown) notes.push("The key is shown once Quick write has started.");
      // KDE that passes no keys on, for one: the menus' keys cannot be held at all.
      var stuck = ours && !!hk.classes && !off && !draft && r.source === "dropdown" && p.ok && !p.empty && !canHold(hk, p);
      if (!off && !draft) { if (stuck) dead++; else live++; }
      if (ours && !hk.classes && holdStored(mine) && !off) notes.push("Your own key " + (mine.key ? mine.key.label : "\"" + mine.bad + "\"") + " is stored but does not count now.");
      if (theirs && holdStored(mine)) notes.push("Your own key " + (mine.key ? mine.key.label : "\"" + mine.bad + "\"") + " is for Claude Desktop Extra's version and does not count here.");
      if (stuck) {
        if (mine.key) notes.push("Your key " + mine.key.label + " cannot be used here either." + (never ? " " + dot(never) : ""));
        error = label + " cannot be held on this desktop the way it is set up." + (own(hk.classes, "function") ? " Record a function key such as F8 here, that works" + (stepForKeys(st) ? ", or do the step in " + HOLD_WHERE : "") + "." : stepForKeys(st) ? " Do the step in " + HOLD_WHERE + "." : "");
      }
      if (ours && hk.classes && !off && !draft) {
        if (mine.bad) notes.push("\"" + mine.bad + "\" in the settings file is no key that can be held, so " + (r.key === defName || !hk.confirm ? "the default" : label) + " counts.");
        else if (mine.key && !isOwn && !stuck) notes.push("Your key " + mine.key.label + " cannot be used on " + desktop + ", so " + (r.key === defName || !hk.confirm ? "the default " : "") + label + " counts here." + (never ? " " + dot(never) : ""));
        if (unset || stepFirst || gaveUp) cost = "";
        if (cost === "taken") notes.push("Apps do not get " + label + " while Quick write is on.");
        if (cost === "alone-taken") notes.push("Apps do not see " + label.replace(" + ", " or ") + " pressed on its own while Quick write is on." + (isOwn ? "" : aloneAdvice(role, p, hk)));
        if (cost === "toggle") notes.push("Press it to start, press it again to stop.");
        if (isOwn && p.left) notes.push(HOLD_LEFT);
        // What KDE's helper says about the hold of a function key or a combination:
        // letters, windows that take all keys, and Escape with Super (only for such a key).
        if (cost === "taken" && detectSessionRaw().family === "kde" && st.caps && Array.isArray(st.caps.notes)) {
          var withSuper = p.ok && !p.empty && /(^|\+)super\+/.test(p.name);
          st.caps.notes.forEach(function (t) {
            if (typeof t !== "string") return;
            if (/combination with Super/.test(t) ? withSuper : /hold a function key|held function key/.test(t)) notes.push(dot(t));
          });
        }
        // Neither free nor taken for certain.
        if (r.bound && r.code === "unchecked") notes.push(dot(r.text || desktop + "'s own shortcuts could not be checked"));
        if (r.also) notes.push(r.also + " has this key too: the one that starts first gets it.");
        if (unset && (!r.refused || /not added/.test(r.refused))) {
          error = label + " is not set: the keys were not added in " + desktop + "'s window. " + (stepForKeys(st) ? "To add them, open the Extra panel in " + HOLD_WHERE + " and click Run." : HOLD_WHERE + " says what is missing.");
        } else if (r.refused && r.code !== "pending" && (!r.wish || unset) && !stuck) error = dot(r.refused.charAt(0).toUpperCase() + r.refused.slice(1)) + (!r.code ? " This can be temporary, so the key stays set." : /another key|use a/i.test(r.refused) ? "" : " Pick another key.");
      }
      // The helper's own default: nobody chose it next to the other shortcut.
      if (ours && enabled && !error && !draft && !hk.confirm && r.source === "desktop") error = holdDefaultClash(role.id, r.key);
      // A wish that did not become the key.
      if (ours && draft && r.wish && r.code && ["pending", "declined", "changed"].indexOf(r.code) < 0) error = dot(r.text || r.refused || (r.owner ? "It is taken by " + r.owner : ""));
      if (draft) out.dirty = true;
      var preset = r.source === "desktop" && !hk.confirm;
      return {
        // clash: another mode has this default as its own key. idle: nothing takes it now.
        clash: preset && r.code === "same-key", idle: preset && !enabled,
        id: role.id, title: role.title, key: label || "Not set", isDefault: !off && !draft && !unknown && !isOwn && (!r.label || r.key === defName), own: !!mine.key, draft: !!draft,
        locked: mine.locked, editable: out.editable && !mine.locked && !out.asking,
        // Something to go back from: an own key, also one that does not count here, or
        // one picked in GNOME's window.
        canReset: !mine.locked && !out.asking && (!!draft || holdStored(mine) || (out.editable && hk.confirm && !!r.label && r.key !== defName)), note: notes.join(" "), error: error
      };
    });
    if (dead && !live && enabled && !gaveUp) out.line = "Quick write is off until it has a key that can be held." + (own(hk.classes, "function") ? " A function key set here works at once." : "");
    return out;
  }
  var HOLD_LEFT = "You also use this key for shortcuts. Holding it longer than a moment starts Quick write; pressing another key cancels it.";

  // Which Quick write mode has this accelerator, "" for none.
  // Is there a Quick write key to put back? Also what no config file shows: a change
  // not applied yet, or a key GNOME has that is not the default.
  function holdResettable() {
    var h = holdState();
    return !!h && !h.asking && (h.stored === true || h.rows.some(function (row) { return row.canReset; }));
  }
  function holdRoleWith(accel) {
    var h = holdState(), found = "";
    if (!h || h.provider !== "extra" || !accel) return "";
    h.rows.forEach(function (row) { var p = parseHoldKey(row.key); if (!found && !row.clash && !row.idle && row.key !== "Off" && p.ok && p.accel === accel) found = row.title; });
    return found;
  }

  // What else of Claude's has this accelerator: a custom shortcut, upstream itself, "".
  var ITSELF = "Claude itself (Quick Entry or dictation)";
  function accelUser(accel, bindings) {
    var act = ACTIONS.filter(function (a) { return bindings[a.id] && bindings[a.id].accelerator === accel; })[0];
    return act ? act.title : upstreamKeys().some(function (k) { return k && k.canonical === accel; }) ? ITSELF : "";
  }
  // The same for a key that the desktop's helper chose (niri), as a sentence or "".
  function holdDefaultClash(id, key) {
    var p = parseHoldKey(key), cfg = readMergedConfig(), role = HOLD_ROLES.filter(function (x) { return x.id === id; })[0];
    var user = role && p.ok && p.accel ? accelUser(p.accel, cfg.enabled ? cfg.bindings : {}) : "";
    return user ? role.title + " is on " + p.label + ", which " + user + " uses too, so only one of them works. Change one of the two." : "";
  }

  function holdConflict(id, p, h, cfg) {
    for (var i = 0; i < h.rows.length; i++) {
      var row = h.rows[i];
      if (row.id === id || row.clash) continue;
      if (row.key !== "Off") { if (parseHoldKey(row.key).name === p.name) return p.label + " is already the key for " + row.title + "."; continue; }
      // Turned off, but its own key counts again once it is on.
      var kept = cfg.holdKeys[row.id].key;
      if (kept && kept.name === p.name) return p.label + " is your own key for " + row.title + ", which is turned off now. Remove it there first.";
    }
    var user = p.accel ? accelUser(p.accel, cfg.bindings) : "";
    return user ? p.label + (user === ITSELF ? " is already used by " : " is already assigned to ") + user + "." : "";
  }

  function holdAsk(wish) {
    holdApplying = true;
    holdMessage = null;
    globalThis.__cdbQuickWrite.applyHoldKeys(wish).then(function (how) {
      holdApplying = false;
      if (how === "applied" || how === "declined") holdDraft = Object.create(null);
      var unread = false;
      try { var now = globalThis.__cdbQuickWrite.status().holdKeys.roles; unread = HOLD_ROLES.some(function (role) { return now[role.id].code === "unchecked"; }); } catch (e) {}
      holdMessage = how === "applied" ? { text: unread ? "Set, but it could not be checked whether another shortcut has a key. See the rows." : "Done.", bad: false }
        : how === "declined" ? { text: "Nothing was changed.", bad: false }
          : how === "refused" ? { text: "Nothing was changed: a key cannot be used.", bad: true }
            : how === "later" ? { text: "Quick write is not running right now. Try again in a moment.", bad: true }
              : { text: "This did not work. Try again.", bad: true };
    }, function () { holdApplying = false; });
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
      holdKeys: holdState(),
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

  var caller = null; // who sent the request a handler is working on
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
      refreshChatHelper();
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
        var held = holdRoleWith(parsed.canonical);
        if (held) return { ok: false, error: "\"" + parsed.canonical + "\" is your Quick write key for " + held };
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
      pauseHoldKeys(false);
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
    "cdb-shortcuts:hold-read": function () {
      var q = globalThis.__cdbQuickWrite;
      return Promise.resolve(q && typeof q.lookHoldKeys === "function" ? q.lookHoldKeys() : null).then(function () { return { ok: true, holdKeys: holdState() }; });
    },
    // rawKey "" = back to the default.
    "cdb-shortcuts:hold-bind": function (roleId, rawKey) {
      var role = HOLD_ROLES.filter(function (x) { return x.id === roleId; })[0];
      if (!role) return { ok: false, error: "Unknown Quick write key" };
      var h = holdState(), cfg = readMergedConfig(), q = globalThis.__cdbQuickWrite;
      // A stored key can be removed on every desktop, also where none can be set.
      if (h && !h.editable && !h.asking && rawKey === "" && holdStored(cfg.holdKeys[role.id])) {
        var gone = forgetHoldKeys([role.id]);
        return gone.ok ? statePayload() : gone;
      }
      if (!h || h.provider !== "extra" || !h.editable) return { ok: false, error: (h && h.line) || "Quick write is not available on this desktop." };
      if (cfg.holdKeys[role.id].locked) return { ok: false, error: "The key for " + role.title + " is set in claude-desktop-extra.jsonc" };
      if (h.asking) return { ok: false, error: h.desktop + " is still asking about the last change." };
      var st = q.status(), hk = st.holdKeys, p = parseHoldKey(rawKey), was = hk.roles[role.id];
      if (!p.ok) return { ok: false, error: p.error };
      if (!p.empty) {
        var why = holdRefusal(p, hk, h.desktop) || holdConflict(role.id, p, h, cfg);
        if (why) return { ok: false, error: why };
        // Stored for another mode that has another key here (GNOME): both would be the
        // same key on the next desktop. A waiting change of that mode replaces it.
        var twin = HOLD_ROLES.filter(function (x) { var k = cfg.holdKeys[x.id].key; return x.id !== role.id && !holdDraft[x.id] && k && k.name === p.name; })[0];
        if (twin) return { ok: false, error: p.label + " is your own key for " + twin.title + (cfg.holdKeys[twin.id].locked ? ", set in claude-desktop-extra.jsonc." : ", saved for your other desktops. Remove it there first.") };
      } else if (hk.defaults && hk.defaults[role.id]) {
        var clash = holdConflict(role.id, parseHoldKey(hk.defaults[role.id]), h, cfg);
        if (clash) return { ok: false, error: "The default cannot be used now: " + clash };
      }
      holdMessage = null;
      endRecording();
      // GNOME has the keys and asks: the rows change first, one button asks for all.
      if (hk.confirm && st.active && was.source !== "off") {
        var name = p.empty ? hk.defaults && hk.defaults[role.id] : p.name;
        // GNOME has the default already: nothing to ask. A waiting change is taken back
        // first, then the stored key goes (one that GNOME cannot use).
        if (p.empty && name === was.key && !holdDraft[role.id]) {
          var cleared = forgetHoldKeys([role.id]);
          if (!cleared.ok) { pauseHoldKeys(false); return Object.assign(cleared, { ended: true }); }
        }
        if (name === was.key) delete holdDraft[role.id]; else holdDraft[role.id] = p;
        pauseHoldKeys(false);
        syncGlobalShortcuts();
        return statePayload();
      }
      var res = mutateJsonConfig(function (cur) {
        cur.holdKeys = plainObj(cur.holdKeys) || {};
        if (p.empty) delete cur.holdKeys[role.id]; else cur.holdKeys[role.id] = p.token;
        return null;
      });
      // `ended`: the keys are back, so the row must not go on recording.
      if (!res.ok) { pauseHoldKeys(false); return Object.assign(res, { ended: true }); }
      log("Quick write key for " + role.id + ": " + (p.empty ? "default" : p.label));
      return q.applyHoldKeys().then(function () { return afterSync(statePayload); });
    },
    "cdb-shortcuts:hold-apply": function () {
      var h = holdState();
      if (!h || !h.editable || !h.confirm) return { ok: false, error: "There is nothing to apply on this desktop." };
      if (h.asking) return { ok: false, error: h.desktop + " is still asking about the last change." };
      var defaults = globalThis.__cdbQuickWrite.status().holdKeys.defaults || {}, wish = {};
      Object.keys(holdDraft).forEach(function (id) { wish[id] = holdDraft[id].empty ? defaults[id] : holdDraft[id].name; });
      if (!Object.keys(wish).length) return { ok: false, error: "Nothing was changed." };
      holdAsk(wish);
      return statePayload();
    },
    "cdb-shortcuts:reset": function () {
      var h = holdState(), ask = null, open = !!h && h.asking, said = "Cleared editable custom shortcuts";
      if (!open) { holdDraft = Object.create(null); holdMessage = null; }
      if (h && h.confirm && h.editable && !open && globalThis.__cdbQuickWrite.status().active) {
        // A key GNOME has: gone from the file when GNOME agreed. The others go at once.
        var hk = globalThis.__cdbQuickWrite.status().holdKeys;
        h.rows.forEach(function (row) {
          var r = hk.roles[row.id], def = hk.defaults && hk.defaults[row.id];
          if (!row.locked && r.source !== "off" && def && r.key !== def) (ask = ask || {})[row.id] = def;
        });
      }
      if (ask) said = "Shortcuts cleared. " + h.desktop + " now asks about the Quick write keys.";
      else if (open) said = "Shortcuts cleared, but not the Quick write keys: " + h.desktop + " is still asking about the last change.";
      var res = mutateJsonConfig(function (cur) {
        if (!open && plainObj(cur.holdKeys)) HOLD_ROLES.forEach(function (role) { if (!ask || !own(ask, role.id)) delete cur.holdKeys[role.id]; });
        ACTIONS.forEach(function (act) {
          delete cur.bindings[act.id];
        });
        return null;
      });
      if (!res.ok) return res;
      function answer() { return Object.assign(statePayload(), { said: said }); }
      if (ask) holdAsk(ask);
      else if (!open && h && h.editable) return globalThis.__cdbQuickWrite.applyHoldKeys().then(function () { return afterSync(answer); });
      return afterSync(answer);
    },
    "cdb-shortcuts:recording": function (active) {
      watchRecorderPage(active === true ? caller : null);
      var p = setRecording(active === true);
      function answer() { return { ok: true, recording: isRecording() }; }
      return p && typeof p.then === "function" ? p.then(answer) : answer();
    }
  };

  // The keys of Quick write are only known once its helper has looked at the desktop.
  // Opening the page asks it; a key recorded before the answer waits for it.
  var bindNow = handlers["cdb-shortcuts:bind"];
  handlers["cdb-shortcuts:bind"] = function (actionId, rawAccel) {
    var p = parseAccelerator(rawAccel), h = p.ok && !p.empty ? holdState() : null, q = globalThis.__cdbQuickWrite;
    function bind() { return bindNow(actionId, rawAccel); }
    if (!h || h.provider !== "extra" || h.looked || typeof q.lookHoldKeys !== "function") return bind();
    return Promise.resolve(q.lookHoldKeys()).then(bind, bind);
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
          caller = ev && ev.sender;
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
          upstreamJumps.delete(wc);
          docNumber.set(wc, (docNumber.get(wc) || 0) + 1);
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
              if (JUMPS.indexOf(act.id) >= 0) {
                if (leftToPage(wc, act, b)) continue;
                if (input.isAutoRepeat && matchesInput(b.parsed, Object.assign({}, input, { isAutoRepeat: false }))) {
                  ev.preventDefault();
                  return;
                }
              }
              if (matchesInput(b.parsed, input)) {
                ev.preventDefault();
                triggerAction(act.id, "in-app", wc);
                return;
              }
            }
          } catch (e) {}
        });
      });

      _app.on("browser-window-blur", recordingOver);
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
    // The theme picker's Ctrl+Shift+T asks: while a key is recorded it goes to the recorder.
    isRecording: isRecording,
    trigger: function (id, src) {
      return triggerAction(id, src || "cli", null);
    },
    // For js/quick_write_wayland.js.
    holdKeys: ownHoldKeys,
    menuKeys: menuKeys,
    holdKeysChosen: storeChosenHoldKeys,
    // For js/extra_settings_main.js.
    holdDefaultClash: holdDefaultClash,
    // For the page reset in js/extra_settings_main.js.
    reset: handlers["cdb-shortcuts:reset"],
    resettable: holdResettable,
    _parseHoldKey: parseHoldKey,
    _parseAccelerator: parseAccelerator,
    _matchesInput: matchesInput,
    // Also what a page reset calls once the switch is gone from the files.
    _syncGlobalShortcuts: function () { refreshChatHelper(); return syncGlobalShortcuts(); },
    _statePayload: statePayload
  });

  log("custom shortcuts module initialized");
})();
