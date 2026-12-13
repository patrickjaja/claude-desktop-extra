;/*__CDB_OLLAMA_PROBE__*/(function () {
  "use strict";
  // Asks a local Ollama server which context its loaded models run with
  // (issue #377). Ollama runs every model with a small default context unless
  // the user raises it, the app's requests are far larger, and the context
  // cannot be set per request on /v1/messages - so the Settings -> Extra pages
  // can only tell the user. Consumers: the Models page "test" result
  // (js/custom_models_main.js) and the Deployment page's Gateway base URL line
  // (js/extra_settings_main.js). Embedded by patches/core/add_feature_extra_settings.nim
  // ahead of its own IIFE and outside any platform gate, next to the sender
  // guard; consumers look it up at call time through globalThis.__cdbOllamaProbe
  // and treat a missing probe as "not Ollama".
  //
  // Never throws, never sends a credential or a custom header, never follows a
  // redirect, reads at most MAX_BODY bytes and settles within TIMEOUT_MS
  // whatever the server does. Every failure is null: "not Ollama / unknown".
  if (globalThis.__cdbOllamaProbe) return; // first definition wins

  var _URL = require("url").URL;
  var _Buffer = require("buffer").Buffer;

  var TIMEOUT_MS = 3000;
  var MAX_BODY = 64 * 1024;
  var MAX_MODELS = 8;
  var MAX_NAME = 200;

  // scheme + host + port of an http(s) URL, "" for anything else.
  function originOf(raw) {
    var u;
    try { u = new _URL(String(raw)); } catch (e) { return ""; }
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return u.protocol + "//" + u.host;
  }

  // localhost (also "localhost."), 127.0.0.0/8, [::1]. Anything else - 0.0.0.0,
  // a LAN address, localhost.example - is not on this machine.
  function loopback(raw) {
    var h;
    try { h = new _URL(String(raw)).hostname.toLowerCase(); } catch (e) { return false; }
    h = h.replace(/\.$/, "");
    return h === "localhost" || h === "[::1]" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
  }

  // The body as text, or null when it is larger than MAX_BODY.
  function readCapped(res) {
    var len = res.headers && typeof res.headers.get === "function" ? Number(res.headers.get("content-length")) : NaN;
    if (isFinite(len) && len > MAX_BODY) return Promise.resolve(null);
    var body = res.body;
    if (!body || typeof body.getReader !== "function") {
      return res.text().then(function (t) { return _Buffer.byteLength(String(t), "utf8") > MAX_BODY ? null : String(t); });
    }
    var reader = body.getReader(), chunks = [], total = 0;
    function pump() {
      return reader.read().then(function (r) {
        if (r.done) return _Buffer.concat(chunks).toString("utf8");
        var chunk = _Buffer.from(r.value);
        total += chunk.length;
        if (total > MAX_BODY) {
          try { reader.cancel(); } catch (e) {}
          return null;
        }
        chunks.push(chunk);
        return pump();
      });
    }
    return pump();
  }

  // GET one path of the origin: parsed JSON, or null.
  function getJson(origin, path, signal) {
    var f = typeof fetch === "function" ? fetch : null;
    if (!f) return Promise.resolve(null);
    return Promise.resolve().then(function () {
      return f(origin + path, { method: "GET", headers: { accept: "application/json" }, redirect: "manual",
        credentials: "omit", signal: signal });
    }).then(function (res) {
      if (!res || res.status < 200 || res.status >= 300) return null;
      return readCapped(res).then(function (text) {
        if (text === null) return null;
        try { return JSON.parse(text); } catch (e) { return null; }
      });
    }).catch(function () { return null; });
  }

  function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function finiteNum(v) { return typeof v === "number" && isFinite(v); }

  // {"version":"0.40.22"} -> "0.40.22", else null.
  function parseVersion(j) {
    if (!isObj(j) || typeof j.version !== "string") return null;
    var v = j.version.trim();
    return v && v.length <= 40 && /^[0-9A-Za-z.+_-]+$/.test(v) ? v : null;
  }

  // /api/ps -> [{name, model, context, gpuPercent}], else null. Only the shape
  // Ollama answers is accepted: one entry that does not fit makes the whole
  // answer "unknown". gpuPercent: the share of the model in VRAM, rounded down
  // so any part on the CPU shows; null when the sizes are not stated.
  function parsePs(j) {
    if (!isObj(j) || !Array.isArray(j.models)) return null;
    var out = [];
    for (var i = 0; i < j.models.length; i++) {
      var m = j.models[i];
      if (!isObj(m)) return null;
      var name = typeof m.name === "string" && m.name ? m.name : "";
      var model = typeof m.model === "string" && m.model ? m.model : "";
      if (!name && !model) return null;
      if (name.length > MAX_NAME || model.length > MAX_NAME) return null;
      var ctx = m.context_length;
      if (!finiteNum(ctx) || ctx <= 0 || Math.floor(ctx) !== ctx) return null;
      if (m.size !== undefined && !finiteNum(m.size)) return null;
      if (m.size_vram !== undefined && !finiteNum(m.size_vram)) return null;
      var gpu = null;
      if (finiteNum(m.size) && finiteNum(m.size_vram) && m.size > 0 && m.size_vram >= 0) {
        gpu = Math.floor(Math.min(m.size_vram, m.size) / m.size * 100);
      }
      if (out.length < MAX_MODELS) out.push({ name: name || model, model: model || name, context: ctx, gpuPercent: gpu });
    }
    return out;
  }

  // probe(baseUrl, {version: true}) -> Promise of null or
  // {version: string|null, models: [{name, model, context, gpuPercent}]}.
  // With version asked, /api/version must answer first (the "is this Ollama"
  // test of the Deployment page); without it only /api/ps is asked.
  function probe(baseUrl, opts) {
    try {
      var origin = originOf(baseUrl);
      if (!origin) return Promise.resolve(null);
      var wantVersion = !!(opts && opts.version);
      var ctl = typeof AbortController === "function" ? new AbortController() : null;
      var timer = null;
      var deadline = new Promise(function (resolve) {
        timer = setTimeout(function () {
          try { if (ctl) ctl.abort(); } catch (e) {}
          resolve(null);
        }, TIMEOUT_MS);
      });
      var signal = ctl ? ctl.signal : undefined;
      var work = (wantVersion ? getJson(origin, "/api/version", signal).then(parseVersion) : Promise.resolve(null))
        .then(function (version) {
          if (wantVersion && !version) return null;
          return getJson(origin, "/api/ps", signal).then(function (j) {
            var models = parsePs(j);
            return models ? { version: version, models: models } : null;
          });
        }).catch(function () { return null; });
      return Promise.race([work, deadline]).then(function (r) {
        clearTimeout(timer);
        return r || null;
      }, function () { clearTimeout(timer); return null; });
    } catch (e) {
      return Promise.resolve(null);
    }
  }

  // The entry of a model id: Ollama lists a model named without a tag as
  // "<name>:latest", so "foo" and "foo:latest" are the same model either way.
  function bareLatest(s) { return typeof s === "string" ? s.replace(/:latest$/, "") : ""; }
  function findModel(models, id) {
    if (!Array.isArray(models) || typeof id !== "string" || !id) return null;
    var want = bareLatest(id);
    if (!want) return null;
    for (var i = 0; i < models.length; i++) {
      var m = models[i];
      if (!m) continue;
      if (bareLatest(m.name) === want || bareLatest(m.model) === want) return m;
    }
    return null;
  }

  globalThis.__cdbOllamaProbe = Object.freeze({
    probe: probe,
    findModel: findModel,
    originOf: originOf,
    loopback: loopback,
    TIMEOUT_MS: TIMEOUT_MS,
    MAX_BODY: MAX_BODY
  });
})();
