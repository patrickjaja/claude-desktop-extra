/*
 * about_extra_main.js - main-process half of the About Claude Extra identity
 * card. Injected into .vite/build/index.js by
 * patches/core/add_feature_about_extra.nim.
 *
 * Linux-only: downstream win32 builds skip this IIFE.
 * The two placeholder string literals below are replaced at build time by the
 * Nim patch with the contents of js/about_extra_page.js and
 * js/about_extra_page.css.
 */
;/*__CDB_ABOUT_EXTRA__*/(function () {
  "use strict";
  if (typeof process === "undefined" || process.platform !== "linux") return;

  var _electron = require("electron");
  var _app = _electron.app;
  var _path = require("path");
  var _fs = require("fs");
  var _URL = require("url").URL;

  var __cdbAbout_pageSrc = "__CDB_ABOUT_PAGE_SRC__";
  var __cdbAbout_pageCss = "__CDB_ABOUT_PAGE_CSS__";
  var __cdbAbout_marker = "__cdb_about_extra";

  var REPO_URL = "https://github.com/patrickjaja/claude-desktop-extra";
  var SITE_URL = "https://patrickjaja.github.io/claude-desktop-extra/";
  var ALLOWED_URLS = [REPO_URL, SITE_URL];
  var FORMAT_LABELS = {
    pacman: "pacman",
    deb: "deb",
    rpm: "RPM",
    appimage: "AppImage",
    nix: "Nix",
    gentoo: "Gentoo"
  };
  var TAG_RE = /^v(\d+)\.(\d+)\.(\d+)(?:-(\d+))?$/;

  var cachedInfo = null;
  var navGuarded = new WeakSet();
  var cssKeys = new WeakMap();

  function log(msg) {
    try { (globalThis.__cdbDiag || console.log)("[cdb-about] " + msg); } catch (_) {}
  }

  function readBuildInfo() {
    if (cachedInfo) return cachedInfo;
    var tag = null;
    var format = null;
    var formatLabel = null;
    var source = "app.getVersion()";

    try {
      var resPath = typeof process.resourcesPath === "string" ? process.resourcesPath : "";
      if (resPath) {
        var raw = _fs.readFileSync(_path.join(resPath, "cdb-release.json"), "utf8");
        var j = JSON.parse(raw);
        if (j && typeof j.tag === "string" && j.tag.length <= 40 && TAG_RE.test(j.tag)) {
          tag = j.tag;
          source = "cdb-release.json";
          if (typeof j.format === "string" && Object.prototype.hasOwnProperty.call(FORMAT_LABELS, j.format)) {
            format = j.format;
            formatLabel = FORMAT_LABELS[j.format];
          }
        }
      }
    } catch (_) {}

    if (tag === null) {
      var appVer = "";
      try {
        appVer = _app && typeof _app.getVersion === "function" ? String(_app.getVersion() || "") : "";
      } catch (_) {}
      tag = appVer ? (TAG_RE.test("v" + appVer) ? "v" + appVer : appVer) : "";
    }

    cachedInfo = Object.freeze({
      tag: tag,
      format: format,
      formatLabel: formatLabel,
      source: source,
      repoUrl: REPO_URL,
      siteUrl: SITE_URL
    });
    return cachedInfo;
  }

  function isAllowedUrl(raw) {
    return typeof raw === "string" && ALLOWED_URLS.indexOf(raw) !== -1;
  }

  function openAllowed(url) {
    if (!isAllowedUrl(url)) {
      log("refused external URL: " + String(url || "").slice(0, 120));
      return false;
    }
    try {
      if (_electron.shell && typeof _electron.shell.openExternal === "function") {
        var res = _electron.shell.openExternal(url);
        if (res && typeof res.catch === "function") {
          res.catch(function (err) {
            log("openExternal failed: " + ((err && err.message) || String(err)));
          });
        }
      }
      return true;
    } catch (err) {
      log("openExternal threw: " + ((err && err.message) || String(err)));
      return false;
    }
  }

  function isAboutUrl(raw) {
    if (typeof raw !== "string" || !raw) return false;
    try {
      var u = new _URL(raw);
      // claude-ui://bundle/about_window/about.html since v19.39161.1 (upstream's
      // bundle scheme, always on now); file://.../.vite/renderer/... before.
      if (u.protocol === "claude-ui:") return u.host === "bundle" && u.pathname === "/about_window/about.html";
      return u.protocol === "file:" && u.pathname.endsWith("/.vite/renderer/about_window/about.html");
    } catch (_) {
      return false;
    }
  }

  function installNavGuards(wc) {
    if (navGuarded.has(wc)) return;
    navGuarded.add(wc);
    if (typeof wc.setWindowOpenHandler === "function") {
      wc.setWindowOpenHandler(function (details) {
        var u = details && details.url;
        if (isAllowedUrl(u)) openAllowed(u);
        else if (u) log("blocked window.open: " + String(u).slice(0, 120));
        return { action: "deny" };
      });
    }
    if (typeof wc.on === "function") {
      wc.on("will-navigate", function (navEv, navUrl) {
        if (isAboutUrl(navUrl)) return;
        if (navEv && typeof navEv.preventDefault === "function") navEv.preventDefault();
        if (isAllowedUrl(navUrl)) openAllowed(navUrl);
        else log("blocked navigation: " + String(navUrl || "").slice(0, 120));
      });
    }
  }

  function resizeAboutWindow(wc, targetHeight) {
    if (!wc || wc.isDestroyed() || !Number.isFinite(targetHeight)) return;
    var BW = _electron.BrowserWindow;
    var win = BW && typeof BW.fromWebContents === "function" ? BW.fromWebContents(wc) : null;
    if (!win || win.isDestroyed()) return;
    var cs = typeof win.getContentSize === "function" ? win.getContentSize() : null;
    var w = Array.isArray(cs) && cs[0] > 0 ? cs[0] : 320;
    var curH = Array.isArray(cs) && cs[1] > 0 ? cs[1] : 428;
    var wantH = Math.max(curH, Math.min(640, Math.ceil(targetHeight)));
    if (wantH <= curH) return;

    var wasRes = typeof win.isResizable === "function" ? win.isResizable() : false;
    if (!wasRes && typeof win.setResizable === "function") win.setResizable(true);
    if (typeof win.setContentSize === "function") win.setContentSize(w, wantH);
    if (!wasRes && typeof win.setResizable === "function") win.setResizable(false);
    log("resized About window content to " + w + "x" + wantH);
  }

  globalThis.__cdbAboutExtra = Object.freeze({
    openRepo: function () { return openAllowed(REPO_URL); },
    openSite: function () { return openAllowed(SITE_URL); },
    readBuildInfo: readBuildInfo
  });

  if (_app && typeof _app.on === "function") {
    _app.on("web-contents-created", function (_ev, wc) {
      if (!wc || typeof wc.on !== "function") return;
      wc.on("dom-ready", function () {
        if (wc.isDestroyed()) return;
        var url = "";
        try { url = wc.getURL() || ""; } catch (_) {}
        if (!isAboutUrl(url)) return;

        var info = readBuildInfo();
        log("dom-ready on About window (tag=" + info.tag + ", format=" + (info.format || "unknown") + ")");
        installNavGuards(wc);

        var prevKey = cssKeys.get(wc);
        if (prevKey && typeof wc.removeInsertedCSS === "function") {
          try { wc.removeInsertedCSS(prevKey).catch(function () {}); } catch (_) {}
        }
        if (typeof wc.insertCSS === "function") {
          wc.insertCSS(__cdbAbout_pageCss)
            .then(function (key) { cssKeys.set(wc, key); })
            .catch(function (err) {
              log("insertCSS failed: " + ((err && err.message) || String(err)));
            });
        }

        if (typeof wc.executeJavaScript === "function") {
          var script = "(" + __cdbAbout_pageSrc + ")(" + JSON.stringify(info) + ");";
          wc.executeJavaScript(script)
            .then(function (res) {
              if (res && res.ok && Number.isFinite(res.targetHeight)) {
                resizeAboutWindow(wc, res.targetHeight);
              } else if (res && res.reason) {
                log("page injection skipped: " + res.reason);
              }
            })
            .catch(function (err) {
              log("executeJavaScript failed: " + ((err && err.message) || String(err)));
            });
        }
      });
    });
  }
})();
