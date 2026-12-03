// Upstream ships its tabbed side panel on Linux behind a server gate; its consumers read
// sidePanelTabbed/sidePanelServed from the live store, so setting them switches the mode.
(function () {
  "use strict";
  if (window.__cdbTabsUpstream) return;

  var ANCHORS = "[data-pane-root],[data-route-scope],textarea,[contenteditable=\"true\"]";
  var MAX_HOPS = 300;
  var PREF_POLL_MS = 5000;
  var SWEEP_MS = 1500;
  var seen = typeof WeakSet === "function" ? new WeakSet() : null;
  var flippedSet = typeof WeakSet === "function" ? new WeakSet() : null;
  var flippedList = flippedSet ? null : [];
  var flippedCount = 0;
  var enabled = false;
  var started = false;
  var sweepTimer = null;
  var observer = null;
  var pending = null;
  var warned = {};

  function hasFlipped(store) {
    return flippedSet ? flippedSet.has(store) : flippedList.indexOf(store) >= 0;
  }

  function markFlipped(store) {
    if (hasFlipped(store)) return;
    if (flippedSet) flippedSet.add(store);
    else flippedList.push(store);
    flippedCount++;
  }

  function warnOnce(key, msg) {
    if (warned[key]) return;
    warned[key] = true;
    try { console.warn("[cdb-tabs] " + key + ": " + msg); } catch (e) {}
  }

  function fiberOf(node) {
    for (var k in node) if (k.indexOf("__reactFiber$") === 0) return node[k];
    return null;
  }

  function isPaneStore(v) {
    if (!v || typeof v.getState !== "function" || typeof v.setState !== "function") return false;
    try {
      var s = v.getState();
      return !!s && typeof s === "object" && "sidePanelTabbed" in s && "tileLayout" in s;
    } catch (e) { return false; }
  }

  function storeFromFiber(f) {
    for (var i = 0; f && i < MAX_HOPS; i++, f = f["return"]) {
      var p = f.memoizedProps;
      if (!p || typeof p !== "object") continue;
      var sources = [p, p.value, p.store, p.sidePaneStore];
      for (var j = 0; j < sources.length; j++) {
        var src = sources[j];
        if (!src || typeof src !== "object") continue;
        if (isPaneStore(src)) return src;
        for (var key in src) {
          var v;
          try { v = src[key]; } catch (e) { continue; }
          if (isPaneStore(v)) return v;
        }
      }
    }
    return null;
  }

  function findStores(root) {
    var out = [];
    var nodes = (root || document).querySelectorAll(ANCHORS);
    for (var i = 0; i < nodes.length; i++) {
      var f = fiberOf(nodes[i]);
      if (!f) continue;
      var s = storeFromFiber(f);
      if (s && out.indexOf(s) < 0) out.push(s);
    }
    return out;
  }

  function flip(store) {
    var st = store.getState();
    // Skip popout, simulator, and project-thread stores where upstream deliberately
    // sets hasSidePanes:false (those do not mount a tabbed side panel).
    if (st.hasSidePanes === false) return false;
    if (st.sidePanelTabbed === true) {
      if (!hasFlipped(store)) warnOnce("native", "upstream already runs tabbed mode here; nothing to do");
      return false;
    }
    store.setState({ sidePanelTabbed: true, sidePanelServed: true });
    markFlipped(store);
    warnOnce("flipped", "switched the side panel to upstream's tabbed mode");
    return true;
  }

  function sweep() {
    if (!enabled) return 0;
    var stores = findStores(document);
    if (!stores.length) {
      if (document.querySelector("[data-pane-root]")) warnOnce("store-missing", "a side pane is mounted but no side-pane store was found in its React tree - upstream moved the store; the panel stays tiled");
      return 0;
    }
    var n = 0;
    for (var i = 0; i < stores.length; i++) {
      var s = stores[i];
      if (seen && seen.has(s) && s.getState().sidePanelTabbed === true) continue;
      if (seen) seen.add(s);
      if (flip(s)) n++;
    }
    return n;
  }

  function readPref() {
    var api = window.cdbTabs;
    if (!api || typeof api.state !== "function") return Promise.resolve(false);
    var p;
    try { p = api.state(); } catch (e) { return Promise.resolve(false); }
    if (!p || typeof p.then !== "function") return Promise.resolve(false);
    return p.then(function (r) { return !!(r && r.enabled === true); }, function () { return false; });
  }

  function attachActive() {
    if (!sweepTimer) sweepTimer = setInterval(sweep, SWEEP_MS);
    if (!observer && typeof MutationObserver === "function" && document.body) {
      observer = new MutationObserver(function () {
        if (!enabled || pending) return;
        pending = setTimeout(function () { pending = null; sweep(); }, 250);
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  function detachActive() {
    if (sweepTimer) {
      try { clearInterval(sweepTimer); } catch (e) {}
      sweepTimer = null;
    }
    if (pending) {
      try { clearTimeout(pending); } catch (e) {}
      pending = null;
    }
    if (observer) {
      try { observer.disconnect(); } catch (e) {}
      observer = null;
    }
  }

  function setEnabled(next) {
    if (next === enabled) return;
    enabled = next;
    if (enabled) {
      attachActive();
      sweep();
    } else {
      detachActive();
      if (flippedCount > 0) warnOnce("off", "switched off: reload the window to return the side panel to the tiled layout");
    }
  }

  function start(opts) {
    if (started) return;
    started = true;
    var force = !!(opts && opts.force);
    var pollTick = function () {
      if (force) { setEnabled(true); sweep(); return; }
      readPref().then(function (on) { setEnabled(on); });
    };
    setInterval(pollTick, PREF_POLL_MS);
    pollTick();
  }

  window.__cdbTabsUpstream = {
    start: start,
    sweep: sweep,
    findStores: findStores,
    state: function () { return { enabled: enabled, flipped: flippedCount }; }
  };
})();
