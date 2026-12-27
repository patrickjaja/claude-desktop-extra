/* __CDB_PF_PAGE__
 * Main-view page script for patches/linux/fix_popout_menus_wayland.nim (#280).
 * Injected into the main view by js/popout_frames_main.js, on native Wayland
 * only: at navigation, normally before the page's own scripts (there may be no
 * <html> yet), then at dom-ready and whenever the page opens a window. Every run
 * after the first is a check that the wrapper is still in place.
 *
 * A popped-out Code session ("Open in new window") is a window.open() child
 * whose React tree runs in THIS realm, the main view's, and is portaled into
 * the child document. Its menus and popovers step through open/close with the
 * main view's requestAnimationFrame. A Wayland compositor sends no frame
 * callbacks to a window on a hidden workspace, and Chromium then produces no
 * frames for it at all (measured: 0 rAF, ResizeObserver stuck, while
 * document.visibilityState stays "visible"), so every popout menu waits on a
 * frame that never comes until the main window is shown again.
 *
 * This wraps requestAnimationFrame so each batch of callbacks runs on the next
 * real frame or, if none arrives within FALLBACK_MS, on a timer. One frame
 * request and one timer per batch, whichever fires first runs the batch once
 * and cancels the other. With frames flowing (~16 ms) the timer never wins, so
 * a visible window behaves exactly as before. A page Chromium knows to be
 * hidden (visibilityState "hidden", e.g. minimized) keeps its native pause:
 * the fallback only stands in for frames withheld from a page that believes it
 * is visible, which is precisely the Wayland case.
 *
 * claude.ai has a wrapper of its own while a pop-out exists: it borrows frames
 * from the pop-out, on Linux only while that window has the keyboard focus, so
 * it does not replace this one. Either wrapper may end up outside:
 *  - this one first (normal): upstream wraps it, and its teardown restores it.
 *  - this one outside: upstream cancels ITS request ids through
 *    window.cancelAnimationFrame, which is ours. So an id that is not ours goes
 *    on to the wrapped cancel, and our ids start where native ones never get
 *    to. Upstream's teardown then writes the functions from before over ours;
 *    the next run of this script puts the wrapper back.
 * claude.ai also replaces requestAnimationFrame ALONE for one task after a touch
 * tap and then writes back what it found. After a teardown in that task the
 * page is left with our request function and the native cancel, and a cancel of
 * one of our ids is lost (a callback then runs twice, and more on every slow
 * task). So a request that finds a cancel function it does not know tests it,
 * and puts one that knows our ids in front when the test cancel does not arrive.
 */
(function install(checked) {
  var W = window;
  var S = W.__cdbPopoutRaf;
  var first = !S;
  if (S) {
    // Still reachable, directly or inside another wrapper? Ask with a request;
    // the request itself repairs a cancel function that has lost our ids.
    var seen = S.requests;
    var repaired = S.repairs;
    var probe = W.requestAnimationFrame(function () {});
    W.cancelAnimationFrame(probe);
    if (S.requests !== seen) return S.repairs === repaired ? "already" : "cancel repaired";
  } else {
    // live: id -> { cb, batch, by } of every request that has neither run nor
    // been cancelled; by: the install that took it. Shared by all installs in
    // this page, like the id counter.
    // cancel: the window's cancel function that was last seen to reach live.
    S = W.__cdbPopoutRaf = {
      frames: 0, fallbacks: 0, requests: 0, repairs: 0, nextId: 0x40000000, live: new Map(), cancel: null,
    };
  }
  var FALLBACK_MS = 100;
  var rawRaf = W.requestAnimationFrame.bind(W);
  var rawCaf = W.cancelAnimationFrame.bind(W);
  var live = S.live;
  var waiting = new Set(); // ids of the batch waiting for a frame
  var batchNo = 0;
  var scheduled = false;
  var frameHandle = 0;
  var timerHandle = 0;

  function flush(n, ts, viaTimer) {
    // A frame whose cancel got lost in another wrapper: its batch has run, and
    // running the next one from here would start a second chain of frames.
    if (!scheduled || n !== batchNo) return;
    scheduled = false;
    if (viaTimer) {
      rawCaf(frameHandle);
    } else {
      clearTimeout(timerHandle);
    }
    if (waiting.size > 0) S[viaTimer ? "fallbacks" : "frames"]++;
    var batch = waiting;
    waiting = new Set();
    batch.forEach(function (id) {
      // Gone when an earlier callback of this batch cancelled it.
      var request = live.get(id);
      if (!request) return;
      live.delete(id);
      try {
        request.cb(ts);
      } catch (err) {
        // Like a native frame: one throwing callback reports and does not
        // stop the others.
        setTimeout(function () { throw err; }, 0);
      }
    });
  }

  function armTimer(n) {
    timerHandle = setTimeout(function () {
      if (document.visibilityState !== "visible" && live.size > 0) {
        // Native pause for a page Chromium knows is hidden; keep checking so a
        // frame-starved page that becomes visible again still advances. With
        // everything cancelled the batch just ends.
        armTimer(n);
        return;
      }
      flush(n, performance.now(), true);
    }, FALLBACK_MS);
  }

  // Drops one of our requests, whichever install of this script it came from,
  // and returns it.
  function drop(id) {
    var request = live.get(id);
    if (request) {
      live.delete(id);
      request.batch.delete(id);
    }
    return request;
  }

  function checkCancel() {
    var current = W.cancelAnimationFrame;
    if (current === S.cancel) return;
    var id = S.nextId++;
    live.set(id, { cb: null, batch: new Set(), by: null });
    current.call(W, id);
    if (drop(id)) {
      // Did not arrive. Pass every id on as well: a wrapper around ours keeps
      // its own books by our ids.
      S.repairs++;
      W.cancelAnimationFrame = function (id) {
        drop(id);
        current.call(W, id);
      };
    }
    S.cancel = W.cancelAnimationFrame;
  }

  W.requestAnimationFrame = function (cb) {
    S.requests++;
    if (typeof cb !== "function") return rawRaf(cb);
    checkCancel();
    var id = S.nextId++;
    live.set(id, { cb: cb, batch: waiting, by: flush });
    waiting.add(id);
    if (!scheduled) {
      scheduled = true;
      var n = ++batchNo;
      armTimer(n);
      frameHandle = rawRaf(function (ts) { flush(n, ts, false); });
    }
    return id;
  };
  // The batch keeps its frame and timer even when a cancel empties it: a page
  // that cancels and requests again on every pointer move must not push the
  // timer back.
  S.cancel = W.cancelAnimationFrame = function (id) {
    // Another install's id may be booked in a wrapper between it and this one.
    var request = drop(id);
    if (!request || request.by !== flush) rawCaf(id);
  };
  // An install during a tap is overwritten when the tap's task ends, so look
  // once more. One look only, whatever it finds.
  if (checked !== true) setTimeout(function () { install(true); }, FALLBACK_MS);
  return first ? "ok" : "reinstalled";
})();
