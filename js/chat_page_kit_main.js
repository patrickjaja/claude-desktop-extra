/*
 * chat_page_kit_main.js - main-process half of the chat page kit, injected by
 * patches/core/add_feature_chat_page_kit.nim. Plumbing only: with no registered
 * feature switched on, no document gets anything.
 *
 * A feature hands over one definition:
 *
 *   (globalThis.__cdbPageFeatureQ = globalThis.__cdbPageFeatureQ || []).push({
 *     id: "auto-read",          // [a-z][a-z0-9-]*
 *     key: "autoReadAloud",     // top-level key in claude-desktop-extra.jsonc / .json
 *     src: PAGE_SRC,            // page script; calls window.__cdbChat.define(id, {...})
 *     css: "...",               // optional stylesheet
 *     hosts: "1p",              // optional: "all" (default) or "1p" (no app://localhost)
 *     isOn: function (v) {},    // optional: is this config value "on"?
 *     opts: function (v) {}     // optional: JSON-able object for the page script
 *   });
 *
 * That line works before and after this file has run: patches apply in basename
 * order, so a feature can be evaluated on either side. This file drains the
 * array and puts an object with the same push() in its place.
 *
 * On did-navigate, and again on dom-ready as an idempotent backup, the main
 * frame of an allowed page gets the shared helper (js/chat_page_kit_page.js,
 * window.__cdbChat) and then each page script that is on, through the frame:
 * WebContents.executeJavaScript waits for a pending load to finish and can land
 * in a document this file never looked at. Stylesheets go in on dom-ready.
 * refresh(id) re-applies a feature in every open page, or takes it out again, and the
 * page then gets the event "cdb-chat-refresh" (js/extra_settings_page.js listens).
 *
 * Pop-outs (about:blank children) fail the host filter and are left alone.
 * Log lines: "[chat-kit] ..." in claude-patches.log, each distinct line once.
 */
;/*__CDB_CHAT_PAGE_KIT__*/(function () {
  "use strict";
  if (typeof process === "undefined" || process.platform !== "linux") return;
  if (globalThis.__cdbPageFeature) return;

  var _electron = require("electron");
  var _fs = require("fs");
  var _path = require("path");
  var _URL = require("url").URL;
  // Replaced by the patch with the page helper as an escaped string.
  var HELPER_SRC = "__CDB_CHAT_PAGE_KIT_PAGE_SRC__";
  var JSONC_NAME = "claude-desktop-extra.jsonc";
  var JSON_NAME = "claude-desktop-extra.json";

  // --- logging -----------------------------------------------------------------
  // __cdbDiag is defined inside upstream's "ready" handler, after this file has
  // run. Lines wait for it; without a sink they are dropped, because the official
  // build discards console output anyway.
  var queued = [];
  function flushLog() {
    if (typeof globalThis.__cdbDiag !== "function") return;
    queued.splice(0).forEach(function (line) { try { globalThis.__cdbDiag(line); } catch (e) {} });
  }
  function log(m) {
    if (queued.length < 200) queued.push("[chat-kit] " + m);
    flushLog();
  }
  try {
    _electron.app.whenReady().then(function () {
      setTimeout(flushLog, 0);
      setTimeout(flushLog, 3000);
    }, function () {});
  } catch (e) {}
  // A page's answer and its errors are text from outside: one line, cut.
  function clean(s) { return String(s).replace(/[\s\u2028\u2029]+/g, " ").slice(0, 200); }
  var said = Object.create(null), saidCount = 0;
  function logOnce(m) {
    if (said[m] || saidCount >= 200) return;
    said[m] = true;
    saidCount++;
    log(m);
  }
  function errText(e) { return clean((e && e.message) || e); }

  // --- settings, read only -------------------------------------------------------
  // JSONC comment + trailing-comma stripping. Same behavior as __cdbEx_strip() in
  // js/extra_settings_main.js: the readers must agree about what a key is set to
  // (scripts/tests/core/test-chat-page-kit.mjs compares the two).
  function stripJsonc(s) {
    var out = "", inStr = false, i = 0;
    while (i < s.length) {
      var c = s[i];
      if (inStr) {
        out += c;
        if (c === "\\" && i + 1 < s.length) { out += s[i + 1]; i++; }
        else if (c === '"') inStr = false;
        i++;
        continue;
      }
      if (c === '"') { inStr = true; out += c; i++; continue; }
      if (c === "/" && s[i + 1] === "/") { while (i < s.length && s[i] !== "\n") i++; continue; }
      if (c === "/" && s[i + 1] === "*") { i += 2; while (i < s.length && !(s[i] === "*" && s[i + 1] === "/")) i++; i += 2; continue; }
      if (c === ",") {
        var j = i + 1;
        while (j < s.length) {
          if (s[j] === " " || s[j] === "\t" || s[j] === "\r" || s[j] === "\n") { j++; continue; }
          if (s[j] === "/" && s[j + 1] === "/") { while (j < s.length && s[j] !== "\n") j++; continue; }
          if (s[j] === "/" && s[j + 1] === "*") { j += 2; while (j < s.length && !(s[j] === "*" && s[j + 1] === "/")) j++; j += 2; continue; }
          break;
        }
        if (s[j] === "}" || s[j] === "]") { i++; continue; }
      }
      out += c;
      i++;
    }
    return out;
  }

  function readFileObject(dir, name) {
    var raw;
    try { raw = _fs.readFileSync(_path.join(dir, name), "utf8"); } catch (e) { return {}; }
    try {
      var cfg = JSON.parse(stripJsonc(raw) || "{}");
      if (cfg && typeof cfg === "object" && !Array.isArray(cfg)) return cfg;
      logOnce(name + " is not an object, ignored");
    } catch (e2) {
      // Without the parser's message: it can quote the file.
      logOnce(name + " cannot be parsed, ignored");
    }
    return {};
  }

  // One look at both files, answering for any key; undefined = not set anywhere.
  function snapshot() {
    try { (globalThis.__cdbCfgMigrate || function () {})(); } catch (e) {}
    var dir;
    try { dir = _electron.app.getPath("userData"); } catch (e2) { return function () { return undefined; }; }
    var own = Object.prototype.hasOwnProperty;
    var jsonc = readFileObject(dir, JSONC_NAME), json = readFileObject(dir, JSON_NAME);
    return function (key) {
      if (own.call(jsonc, key)) return jsonc[key];
      return own.call(json, key) ? json[key] : undefined;
    };
  }

  // --- registry --------------------------------------------------------------------
  var features = [];
  function defaultIsOn(v) {
    return v === true || (!!v && typeof v === "object" && v.enabled === true);
  }
  function problemOf(def) {
    if (!def || typeof def !== "object") return "not an object";
    if (typeof def.id !== "string" || !/^[a-z][a-z0-9-]*$/.test(def.id)) return "bad id";
    if (typeof def.key !== "string" || !def.key) return "no key";
    if (typeof def.src !== "string" || !def.src) return "no src";
    if (def.css !== undefined && typeof def.css !== "string") return "css is not a string";
    if (def.hosts !== undefined && def.hosts !== "all" && def.hosts !== "1p") return "hosts must be \"all\" or \"1p\"";
    if (def.isOn !== undefined && typeof def.isOn !== "function") return "isOn is not a function";
    if (def.opts !== undefined && typeof def.opts !== "function") return "opts is not a function";
    if (features.some(function (f) { return f.id === def.id; })) return "id already registered";
    return "";
  }
  function register(def) {
    var problem = problemOf(def);
    if (problem) {
      log("registration refused (" + String(def && def.id) + "): " + problem);
      return false;
    }
    features.push(Object.freeze({
      id: def.id, key: def.key, src: def.src, css: def.css || "", hosts: def.hosts || "all",
      isOn: def.isOn || defaultIsOn, opts: def.opts || null
    }));
    if (sawPage) applyEverywhere(def.id, "at registration");
    return true;
  }

  // { on, opts }. A throwing callback means off: a feature never runs half configured.
  function decide(f, read) {
    try {
      var v = read(f.key);
      if (f.isOn(v) !== true) return { on: false };
      var o = f.opts ? f.opts(v) : {};
      if (o === undefined || o === null) o = {};
      if (typeof o !== "object" || Array.isArray(o)) throw new Error("opts must return an object");
      return { on: true, opts: JSON.stringify(o) };
    } catch (e) {
      logOnce(f.id + ": settings callback failed: " + errText(e));
      return { on: false };
    }
  }

  // --- pages -------------------------------------------------------------------------
  // The origins of js/sender_guard.js, looked up at call time; without the guard no
  // page is accepted. Three 3P pages share the app's origin but are not the app, and a
  // blob: document has the origin of the page that made it.
  var NOT_THE_APP = /^\/+(?:setup-desktop-3p|device-code-verify|gateway-admin-3p)(?:\/|$)/i;
  function pageKind(url) {
    var guard = globalThis.__cdbSenderGuard;
    if (!guard) { logOnce("no sender guard: no page is injected"); return ""; }
    if (!guard.originAllowed(url)) return "";
    try {
      var u = new _URL(url);
      if (u.protocol === "https:") return "1p";
      return u.protocol === "app:" && !NOT_THE_APP.test(decodeURIComponent(u.pathname)) ? "3p" : "";
    } catch (e) { return ""; }
  }
  // Scheme and host only: page paths carry chat ids.
  function originOf(url) {
    var m = /^[a-z][a-z0-9+.-]*:\/\/[^\/?#]*/i.exec(url);
    return m ? m[0] : "?";
  }

  var sawPage = false;
  // webContents -> what its current document has. A new object per document, so a
  // late answer about an old document is recognised by identity.
  var docs = new WeakMap();
  function newDoc(wc, ready) {
    var d = { ready: ready, live: Object.create(null), css: Object.create(null) };
    docs.set(wc, d);
    return d;
  }

  function run(frame, code, label) {
    frame.executeJavaScript(code).then(function (r) {
      if (label && r !== "same") logOnce(label + ": " + clean(r));
    }, function (e) {
      logOnce((label || "helper") + ": script failed: " + errText(e));
    });
  }
  // The page checks its own origin again: the frame can have moved on since it was judged.
  function here(url, code) {
    var u = new _URL(url);
    return "if (location.protocol + \"//\" + location.host === " + JSON.stringify(u.protocol + "//" + u.host) + ") {\n" + code + "\n}";
  }
  // tell: the page's own listeners hear of it, after a refresh only.
  function applyCode(id, opts, tell) {
    var call = "k.apply(" + id + ", " + opts + ")";
    return tell ? "var r = " + call + ";\nk.changed(" + id + ");\nreturn r;" : "return " + call + ";";
  }
  function featureCode(f, opts, tell) {
    var id = JSON.stringify(f.id);
    return '(function () { var k = window.__cdbChat; if (!k) return "no helper in the page";\n' +
      "if (!k.defined(" + id + ")) { (function () {\n" + f.src + "\n})(); }\n" +
      applyCode(id, opts, tell) + " })()";
  }
  function stopCode(f, tell) {
    return '(function () { var k = window.__cdbChat; if (!k) return "same";\n' + applyCode(JSON.stringify(f.id), "null", tell) + " })()";
  }

  function dropCss(wc, d, id) {
    var slot = d.css[id];
    if (!slot) return;
    delete d.css[id];
    slot.dropped = true;
    if (slot.key) wc.removeInsertedCSS(slot.key).then(null, function () {});
  }
  function putCss(wc, d, f) {
    if (!f.css || !d.ready || d.css[f.id]) return;
    var slot = d.css[f.id] = { key: "", dropped: false };
    wc.insertCSS(f.css).then(function (key) {
      slot.key = key;
      // Switched off while the insert was under way.
      if (slot.dropped && !wc.isDestroyed()) wc.removeInsertedCSS(key).then(null, function () {});
    }, function (e) {
      if (d.css[f.id] === slot) delete d.css[f.id];
      logOnce(f.id + ": stylesheet failed: " + errText(e));
    });
  }

  function apply(wc, d, onlyId, when) {
    try {
      if (wc.isDestroyed()) return;
      var frame = wc.mainFrame;
      if (!frame || (typeof frame.isDestroyed === "function" && frame.isDestroyed())) return;
      var url = String(frame.url || "");
      var kind = pageKind(url);
      if (!kind) return;
      var read = null, helperSent = false, tell = when === "at refresh";
      features.forEach(function (f) {
        if (onlyId && f.id !== onlyId) return;
        if (f.hosts === "1p" && kind !== "1p") return;
        read = read || snapshot();
        var now = decide(f, read);
        if (!now.on) {
          dropCss(wc, d, f.id);
          if (d.live[f.id]) {
            delete d.live[f.id];
            run(frame, here(url, stopCode(f, tell)), f.id + " in " + originOf(url) + " " + when);
          }
          return;
        }
        if (!helperSent) { helperSent = true; run(frame, here(url, HELPER_SRC), ""); }
        d.live[f.id] = true;
        putCss(wc, d, f);
        run(frame, here(url, featureCode(f, now.opts, tell)), f.id + " in " + originOf(url) + " " + when);
      });
    } catch (e) {
      logOnce("apply failed " + when + ": " + errText(e));
    }
  }

  function applyEverywhere(id, when) {
    var all = [];
    try { all = _electron.webContents.getAllWebContents(); } catch (e) {}
    all.forEach(function (wc) {
      try { if (!wc || wc.isDestroyed()) return; } catch (e2) { return; }
      apply(wc, docs.get(wc) || newDoc(wc, true), id, when);
    });
  }

  // Without an id: every feature. Answers whether the feature is on now (without an
  // id: whether any is), false for an id nobody registered.
  function refresh(id) {
    var read = snapshot(), any = false, known = false;
    features.forEach(function (f) {
      if (id !== undefined && f.id !== id) return;
      known = true;
      var on = decide(f, read).on;
      any = any || on;
      log("refresh " + f.id + ": " + (on ? "on" : "off"));
    });
    if (!known) { log("refresh " + String(id) + ": not registered"); return false; }
    applyEverywhere(id, "at refresh");
    return any;
  }

  _electron.app.on("web-contents-created", function (_ev, wc) {
    logOnce("hook web-contents-created seen");
    sawPage = true;
    wc.on("did-navigate", function () {
      logOnce("hook did-navigate seen");
      apply(wc, newDoc(wc, false), "", "at did-navigate");
    });
    wc.on("dom-ready", function () {
      logOnce("hook dom-ready seen");
      var d = docs.get(wc);
      if (!d) d = newDoc(wc, true);
      // A second dom-ready without a navigation event in between can be a new document or the
      // same one. The sheets are taken out and put in again: right for both.
      else if (d.ready) Object.keys(d.css).forEach(function (id) { dropCss(wc, d, id); });
      d.ready = true;
      apply(wc, d, "", "at dom-ready");
    });
  });

  globalThis.__cdbPageFeature = Object.freeze({
    version: 9,
    register: register,
    refresh: refresh,
    read: function (key) { return snapshot()(String(key)); }
  });

  var waiting = globalThis.__cdbPageFeatureQ;
  globalThis.__cdbPageFeatureQ = Object.freeze({ push: register });
  if (Array.isArray(waiting)) waiting.forEach(register);

  // The features that come later in the bundle have registered by the next tick.
  setTimeout(function () {
    var read = snapshot();
    log("installed; " + (features.map(function (f) {
      return f.id + "=" + (decide(f, read).on ? "on" : "off");
    }).join(" ") || "no features registered"));
  }, 0);
})();
