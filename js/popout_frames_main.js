/* __CDB_POPOUT_FRAMES__
 * Main-process half of patches/linux/fix_popout_menus_wayland.nim (#280).
 *
 * On native Wayland (the launcher's --ozone-platform=wayland), injects
 * js/popout_frames_page.js (embedded as a string in place of the PAGE_SRC
 * placeholder) into the main view, so the main view's requestAnimationFrame
 * keeps advancing the popped-out session windows' menus while the main window
 * sits on a hidden workspace. See the page script for the mechanism. X11 and
 * XWayland sessions are left untouched: there the compositor does not withhold
 * frames this way.
 *
 * It runs at three moments; the page script installs once and otherwise only
 * checks that it is still in place:
 *  - did-navigate: normally before the page's own scripts (an early inline
 *    script can win; that does not matter, claude.ai's own frame wrapper
 *    captures the functions when a pop-out mounts, not at load). So that wrapper
 *    goes around ours and its teardown gives ours back. Not emitted for in-page
 *    navigations.
 *  - dom-ready: backup for a navigation pass that did not land.
 *  - the page opens a window: the only time the fallback is needed. Puts it back
 *    if claude.ai's teardown removed it (possible only after a backup install).
 *
 * The script runs through the frame, and the URL that is checked is that
 * frame's: WebContents.executeJavaScript waits for a pending load to finish and
 * could run in a document the check never saw.
 *
 * CDB_POPOUT_RAF_SHIM=0 disables the injection (triage escape hatch).
 * Diagnostics go to claude-patches.log via globalThis.__cdbDiag.
 */
(function () {
  var _electron = require("electron");
  var PAGE_SRC = "__CDB_PF_PAGE_SRC__";
  var queued = [];
  var log = function (m) {
    var d = globalThis.__cdbDiag;
    if (typeof d === "function") d("[popout-frames] " + m);
    else queued.push(m);
  };
  // __cdbDiag only exists once upstream's "ready" handler has run.
  _electron.app.whenReady().then(function () {
    setTimeout(function () {
      var d = globalThis.__cdbDiag;
      if (typeof d !== "function") return;
      queued.splice(0).forEach(function (m) { d("[popout-frames] " + m); });
    }, 3000);
  });

  if (process.env.CDB_POPOUT_RAF_SHIM === "0") {
    log("disabled by CDB_POPOUT_RAF_SHIM=0");
    return;
  }
  if (_electron.app.commandLine.getSwitchValue("ozone-platform") !== "wayland") {
    log("not a native Wayland session - frame fallback not installed");
    return;
  }

  var isMainView = function (url) {
    if (/^https:\/\/claude\.ai\//.test(url)) return true;
    // 3P mode serves the same app from app://localhost; the setup wizard on
    // that origin is a different page and opens no session windows.
    if (/^app:\/\/localhost\//.test(url) && !/^app:\/\/localhost\/setup-desktop-3p(?:[\/?#]|$)/.test(url)) return true;
    return false;
  };
  // Scheme and host only: page paths carry chat ids.
  var originOf = function (url) {
    var m = /^[a-z][a-z0-9+.-]*:\/\/[^\/?#]*/i.exec(url);
    return m ? m[0] : "?";
  };
  var announced = Object.create(null);
  // Each distinct line once, so a later failure is not hidden.
  var report = function (m) {
    if (announced[m]) return;
    announced[m] = true;
    log(m);
  };
  var inject = function (getFrame, when) {
    try {
      var frame = getFrame();
      if (!frame || (typeof frame.isDestroyed === "function" && frame.isDestroyed())) return;
      var url = frame.url || "";
      if (!isMainView(url)) return;
      var where = " in " + originOf(url) + " " + when;
      frame.executeJavaScript(PAGE_SRC).then(
        function (r) {
          report((/^(ok|reinstalled)$/.test(r) ? "frame fallback installed" : "frame fallback still in place") + where + " (" + r + ")");
        },
        function (e) { report("injection failed" + where + ": " + (e && e.message)); }
      );
    } catch (e) {
      report("injection error " + when + ": " + (e && e.message));
    }
  };

  _electron.app.on("web-contents-created", function (_ev, wc) {
    // Read at creation: upstream's preload sets window.opener to null later.
    var opener = null;
    try {
      opener = wc.opener;
      if (opener && opener.parent) opener = null;
    } catch (e) {
      opener = null; // a disposed frame
    }
    if (opener) inject(function () { return opener; }, "at window open");
    var mainFrame = function () { return wc.mainFrame; };
    wc.on("did-navigate", function () { inject(mainFrame, "at navigation"); });
    wc.on("dom-ready", function () { inject(mainFrame, "at dom-ready"); });
  });
})();
