/* __CDB_WAVEFORM_CANVAS__
 * Main-process half of patches/linux/fix_dictation_waveform_wayland.nim (#408).
 *
 * On native Wayland (the launcher's --ozone-platform=wayland), executes
 * js/waveform_canvas_page.js (embedded as a string in place of the PAGE_SRC
 * placeholder) on every dom-ready of an app page and of a pop-out window, so
 * the dictation waveform is not a black bar. See the page script for the
 * mechanism. A pop-out is an about:blank window.open() child with its own JS
 * realm, so it needs its own run, and only while it has the opener's origin.
 * Its opener is read when the window is created: upstream's preload
 * (mainView.js) sets window.opener to null in every pop-out, so wc.opener is
 * already null at dom-ready. X11 and XWayland sessions are not touched.
 *
 * The script runs through the main frame, and the URL that is checked is that
 * frame's: WebContents.executeJavaScript waits for a pending load to finish and
 * could run in a document the check never saw.
 *
 * CDB_WAVEFORM_CANVAS_FIX=0 disables the injection (triage escape hatch).
 * Diagnostics go to claude-patches.log via globalThis.__cdbDiag.
 */
(function () {
  var queued = [];
  var log = function (m) {
    var d = globalThis.__cdbDiag;
    if (typeof d === "function") d("[waveform-canvas] " + m);
    else queued.push(m);
  };
  try {
    var _electron = require("electron");
    var PAGE_SRC = "__CDB_WC_PAGE_SRC__";
    // __cdbDiag only exists once upstream's "ready" handler has run.
    _electron.app.whenReady().then(function () {
      setTimeout(function () {
        var d = globalThis.__cdbDiag;
        if (typeof d !== "function") return;
        queued.splice(0).forEach(function (m) { d("[waveform-canvas] " + m); });
      }, 3000);
    });

    if (process.env.CDB_WAVEFORM_CANVAS_FIX === "0") {
      log("disabled by CDB_WAVEFORM_CANVAS_FIX=0");
      return;
    }
    if (_electron.app.commandLine.getSwitchValue("ozone-platform") !== "wayland") {
      log("not a native Wayland session - waveform canvas fix not installed");
      return;
    }
    var isAppPage = function (url) {
      if (/^https:\/\/claude\.ai\//.test(url)) return true;
      // 3P mode serves the same app from app://localhost; the setup wizard on
      // that origin is a different page.
      if (/^app:\/\/localhost\//.test(url) && !/^app:\/\/localhost\/setup-desktop-3p(?:[\/?#]|$)/.test(url)) return true;
      return false;
    };
    // Scheme and host only: page paths carry chat ids.
    var originOf = function (url) {
      var m = /^[a-z][a-z0-9+.-]*:\/\/[^\/?#]*/i.exec(url);
      return m ? m[0] : "?";
    };
    // What kind of page to inject into, or null for none.
    // `opener` holds the strings read at creation, or null.
    var kindOf = function (opener, frame, url) {
      if (isAppPage(url)) return originOf(url) + " page";
      if (url !== "about:blank" || !opener) return null;
      try {
        if (typeof opener.url !== "string" || !isAppPage(opener.url)) return null;
        // A child that went to another site and back to about:blank has that
        // site's origin. WebFrameMain's own strings: URL.origin is "null" for app:.
        var origin = opener.origin;
        if (typeof origin !== "string" || !origin || origin === "null" || frame.origin !== origin) return null;
        return "pop-out of " + originOf(opener.url);
      } catch (e) {
        // A disposed frame: fail closed.
      }
      return null;
    };
    var announced = Object.create(null);
    // Each distinct answer once per kind, so a later failure is not hidden.
    var report = function (kind, answer) {
      var key = kind + ": " + answer;
      if (announced[key]) return;
      announced[key] = true;
      log("page script in " + key);
    };

    _electron.app.on("web-contents-created", function (_ev, wc) {
      try {
        // One per webContents, gone with it. Strings only, no frame object.
        var born = null;
        try {
          var opener = wc.opener;
          if (opener) born = { url: opener.url, origin: opener.origin };
        } catch (e) {
          // A disposed opener frame: fail closed.
        }
        wc.on("dom-ready", function () {
          try {
            var frame = wc.mainFrame;
            if (!frame || (typeof frame.isDestroyed === "function" && frame.isDestroyed())) {
              log("no live main frame - page script not run");
              return;
            }
            var kind = kindOf(born, frame, frame.url || "");
            if (!kind) return;
            frame.executeJavaScript(PAGE_SRC).then(
              function (r) { report(kind, String(r)); },
              function (e) { report(kind, "failed: " + (e && e.message)); }
            );
          } catch (e) {
            log("dom-ready error: " + (e && e.message));
          }
        });
      } catch (e) {
        log("web-contents-created error: " + (e && e.message));
      }
    });
    log("native Wayland - watching app pages and pop-outs");
  } catch (e) {
    log("setup error: " + (e && e.message));
  }
})();
