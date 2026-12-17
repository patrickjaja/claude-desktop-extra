/*
 * system_info_main.js - main-process half of the System section in the Code
 * session side panel, injected by patches/community/add_feature_system_info.nim.
 *
 * Runs js/system_info_page.js (embedded below) in every claude.ai / claude.com
 * and 3P app://localhost page (skipping /setup-desktop-3p) on dom-ready. The
 * page script decides whether the page has a local session's side panel.
 *
 * It also owns the sampler the page polls through the cdbExtra bridge
 * (cdb-system-info:sample in js/extra_settings_main.js calls
 * globalThis.__cdbSystemInfoSample): CPU use from os.cpus() deltas, memory from
 * os.freemem() (MemAvailable on Linux) and /proc/meminfo, disk from
 * fs.statfsSync() of the session folder, CPU temperature from /sys/class/hwmon.
 *
 * Switch: systemInfo in claude-desktop-extra.json / .jsonc (the .jsonc wins),
 * off by default. Unit: systemInfoTempUnit "C", else Fahrenheit. Both are read
 * on every page load; globalThis.__cdbSystemInfoRefresh() (called by the Extra
 * settings handlers after a change) re-runs the page script in every open page,
 * which removes the section again when the switch is off.
 */
;/*__CDB_SYSTEM_INFO__*/(function () {
  "use strict";
  if (typeof process === "undefined" || process.platform !== "linux") return;
  if (globalThis.__cdbSystemInfoMain) return;
  globalThis.__cdbSystemInfoMain = true;

  var _electron = require("electron");
  var _fs = require("fs");
  var _fsp = _fs.promises;
  var _os = require("os");
  var _path = require("path");
  var _URL = require("url").URL;
  // Replaced by the patch with the escaped page script source.
  var PAGE_SRC = "__CDB_SYSTEM_INFO_PAGE_SRC__";

  // __cdbDiag (claude-patches.log) exists only after upstream's "ready"
  // handler, which runs after this IIFE: queue lines until then.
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
    var line = "[system-info] " + m;
    if (logQueue && typeof globalThis.__cdbDiag !== "function") { logQueue.push(line); return; }
    flushLog();
    emitLog(line);
  }
  try { _electron.app.whenReady().then(function () { setTimeout(flushLog, 0); }, function () {}); }
  catch (e) { setTimeout(flushLog, 0); }

  // Same JSONC rules as __cdbEx_strip() in js/extra_settings_main.js: the two
  // must agree about what a key is set to.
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

  function readKey(file, key) {
    var raw;
    try { raw = _fs.readFileSync(file, "utf8"); } catch (e) { return undefined; }
    try {
      var cfg = JSON.parse(stripJsonc(raw) || "{}");
      if (cfg && typeof cfg === "object" && !Array.isArray(cfg)) return cfg[key];
    } catch (e2) {}
    return undefined;
  }

  function settings() {
    try { (globalThis.__cdbCfgMigrate || function () {})(); } catch (e) {}
    var ud;
    try { ud = _electron.app.getPath("userData"); } catch (e) { return { enabled: false, unit: "F" }; }
    var jc = _path.join(ud, "claude-desktop-extra.jsonc"), js = _path.join(ud, "claude-desktop-extra.json");
    function pick(key) { var v = readKey(jc, key); return v === undefined ? readKey(js, key) : v; }
    return { enabled: pick("systemInfo") === true, unit: pick("systemInfoTempUnit") === "C" ? "C" : "F" };
  }

  function injectHost(rawUrl) {
    var u;
    try { u = new _URL(String(rawUrl)); } catch (e) { return false; }
    if (u.protocol === "app:" && u.host === "localhost") {
      return !/^\/+setup-desktop-3p(?:\/|$)/i.test(u.pathname || "");
    }
    if (u.protocol !== "https:") return false;
    var host = u.hostname;
    return host === "claude.ai" || host.endsWith(".claude.ai") ||
      host === "claude.com" || host.endsWith(".claude.com");
  }

  var injected = new WeakSet(); // webContents that carry the page script

  function runPage(wc, opts) {
    var src = "var __CDB_SYSTEM_INFO_OPTS=" + JSON.stringify(opts) + ";\n" + PAGE_SRC;
    var p = wc.executeJavaScript(src);
    if (p && p.catch) p.catch(function () {});
    if (opts.enabled) injected.add(wc);
  }

  function inject(wc) {
    try {
      if (!wc || wc.isDestroyed()) return;
      if (!injectHost(wc.getURL() || "")) { injected.delete(wc); return; }
      var opts = settings();
      if (!opts.enabled) {
        // Only a page that carries the script needs the teardown run.
        if (injected.has(wc)) { injected.delete(wc); runPage(wc, opts); }
        return;
      }
      runPage(wc, opts);
    } catch (e) {}
  }

  _electron.app.on("web-contents-created", function (_ev, wc) {
    wc.on("dom-ready", function () { inject(wc); });
  });

  globalThis.__cdbSystemInfoRefresh = function () {
    var opts = settings();
    log("refresh: systemInfo=" + opts.enabled + " unit=" + opts.unit);
    try { _electron.webContents.getAllWebContents().forEach(inject); } catch (e) {}
  };

  // --- sampler ---------------------------------------------------------------

  // entries: [{ name, label, input }], hwmon chips first, then thermal zones as
  // { name: "thermal", label: <zone type> }. Answers the input path of the best
  // CPU package sensor, or null.
  function parseTemp(entries) {
    var rules = [
      function (e) { return e.name === "coretemp" && /^Package id 0$/.test(e.label); },
      function (e) { return (e.name === "k10temp" || e.name === "zenpower") && /^(Tctl|Tdie)$/.test(e.label); },
      function (e) { return e.name === "thermal" && /^(x86_pkg_temp|cpu[-_]thermal|soc[-_]thermal)$/.test(e.label); }
    ];
    for (var r = 0; r < rules.length; r++) {
      for (var i = 0; i < entries.length; i++) if (rules[r](entries[i])) return entries[i].input;
    }
    return null;
  }

  function readText(p) {
    try { return _fs.readFileSync(p, "utf8").trim(); } catch (e) { return ""; }
  }
  function list(dir) {
    try { return _fs.readdirSync(dir); } catch (e) { return []; }
  }

  function scanTemp() {
    var out = [];
    list("/sys/class/hwmon").forEach(function (h) {
      var dir = "/sys/class/hwmon/" + h, name = readText(dir + "/name");
      list(dir).forEach(function (f) {
        var m = /^temp(\d+)_input$/.exec(f);
        if (m) out.push({ name: name, label: readText(dir + "/temp" + m[1] + "_label"), input: dir + "/" + f });
      });
    });
    list("/sys/class/thermal").forEach(function (z) {
      if (!/^thermal_zone\d+$/.test(z)) return;
      var dir = "/sys/class/thermal/" + z;
      out.push({ name: "thermal", label: readText(dir + "/type"), input: dir + "/temp" });
    });
    return out;
  }

  var tempPath; // undefined = not scanned yet, null = no sensor
  function readTempC() {
    if (tempPath === undefined) {
      tempPath = parseTemp(scanTemp());
      log("temperature sensor: " + (tempPath || "none"));
    }
    if (!tempPath) return Promise.resolve(null);
    var at = tempPath;
    return _fsp.readFile(at, "utf8").then(function (raw) {
      var milli = parseInt(raw, 10);
      if (!isFinite(milli)) { tempPath = undefined; return null; }
      return Math.round(milli / 100) / 10;
    }, function () { tempPath = undefined; return null; });
  }

  function meminfo() {
    var out = {};
    readText("/proc/meminfo").split("\n").forEach(function (line) {
      var m = /^(\w+):\s+(\d+)\s*kB/.exec(line);
      if (m) out[m[1]] = Number(m[2]) * 1024;
    });
    return out;
  }

  // The panel's folder text ("~/Documents/briohr") is remote input: anything
  // that is not an existing directory falls back to its nearest existing
  // parent, then to the home directory.
  // Async with a time limit: a folder on a hung network mount must never block
  // the main process (the rule js/extra_settings_main.js keeps); the disk part
  // is null then.
  function resolveFolder(raw) {
    var home = _os.homedir();
    var p = typeof raw === "string" && raw.length <= 4096 && raw.indexOf("\0") < 0 ? raw.trim() : "";
    if (p === "~" || p.indexOf("~/") === 0) p = home + p.slice(1);
    if (!p || !_path.isAbsolute(p)) p = home;
    function up(dir) {
      return _fsp.stat(dir).then(function (st) { return st.isDirectory() ? dir : Promise.reject(); }).catch(function () {
        var parent = _path.dirname(dir);
        return parent === dir ? home : up(parent);
      });
    }
    return up(_path.resolve(p));
  }

  function disk(folder) {
    var work = resolveFolder(folder).then(function (p) {
      return _fsp.statfs(p).then(function (s) {
        var total = s.blocks * s.bsize, used = (s.blocks - s.bfree) * s.bsize, free = s.bavail * s.bsize;
        return { path: p, total: total, used: used, free: free, pct: used + free > 0 ? Math.round(100 * used / (used + free)) : 0 };
      });
    }).catch(function () { return null; });
    return Promise.race([work, wait(3000).then(function () { return null; })]);
  }

  function busy(t) { return t.user + t.nice + t.sys + t.irq; }
  function pct(a, b) {
    var idle = b.idle - a.idle, work = busy(b) - busy(a), all = idle + work;
    return all > 0 ? Math.max(0, Math.min(100, Math.round(100 * work / all))) : 0;
  }

  var lastCpus = null, lastAt = 0, lastCpu = null;
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function cpuPart() {
    var now = Date.now();
    if (lastCpu && now - lastAt < 300) return Promise.resolve(lastCpu);
    var first = lastCpus ? Promise.resolve(lastCpus) : wait(0).then(function () {
      var c = _os.cpus();
      return wait(250).then(function () { return c; });
    });
    return first.then(function (prev) {
      var cur = _os.cpus();
      var per = cur.map(function (c, i) { return prev[i] ? pct(prev[i].times, c.times) : 0; });
      var tot = { user: 0, nice: 0, sys: 0, irq: 0, idle: 0 }, ptot = { user: 0, nice: 0, sys: 0, irq: 0, idle: 0 };
      cur.forEach(function (c, i) {
        Object.keys(tot).forEach(function (k) { tot[k] += c.times[k]; if (prev[i]) ptot[k] += prev[i].times[k]; });
      });
      lastCpus = cur;
      lastAt = Date.now();
      return readTempC().then(function (tempC) {
        lastCpu = {
          pct: pct(ptot, tot),
          perCore: per,
          load: _os.loadavg().map(function (v) { return Math.round(v * 100) / 100; }),
          model: String((cur[0] && cur[0].model) || "").trim(),
          threads: cur.length,
          tempC: tempC
        };
        return lastCpu;
      });
    });
  }

  function sample(folder) {
    return Promise.all([cpuPart(), disk(folder)]).then(function (parts) {
      var cpu = parts[0];
      var total = _os.totalmem(), available = _os.freemem(), mi = meminfo();
      var swapTotal = mi.SwapTotal || 0;
      return {
        ok: true,
        cpu: cpu,
        mem: {
          total: total, used: total - available, available: available,
          cache: (mi.Buffers || 0) + (mi.Cached || 0) + (mi.SReclaimable || 0),
          swapTotal: swapTotal, swapUsed: swapTotal - (mi.SwapFree || 0)
        },
        disk: parts[1]
      };
    });
  }

  globalThis.__cdbSystemInfoParseTemp = parseTemp;
  globalThis.__cdbSystemInfoSample = function (folder) {
    if (!settings().enabled) return Promise.resolve({ ok: false, error: "System info is off" });
    try {
      return sample(folder).catch(function (e) { return { ok: false, error: String((e && e.message) || e) }; });
    } catch (e) {
      return Promise.resolve({ ok: false, error: String((e && e.message) || e) });
    }
  };

  setTimeout(function () {
    var opts = settings();
    log("installed (main); systemInfo=" + opts.enabled + " unit=" + opts.unit);
  }, 0);
})();
