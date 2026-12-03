// Upstream ships its tabbed side panel on Linux behind a server gate; its consumers read
// sidePanelTabbed/sidePanelServed from the live store, so setting them switches the mode.
(function () {
  "use strict";
  if (window.__cdbTabsUpstream) return;

  var ANCHORS = "[data-pane-root],[data-route-scope],textarea,[contenteditable=\"true\"]";
  var MAX_HOPS = 300;
  var SWEEP_MS = 1500;
  var seen = typeof WeakSet === "function" ? new WeakSet() : null;
  var flipped = [];
  var enabled = false;
  var started = false;
  var warned = {};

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
    if (st.sidePanelTabbed === true) {
      if (flipped.indexOf(store) < 0) warnOnce("native", "upstream already runs tabbed mode here; nothing to do");
      return false;
    }
    store.setState({ sidePanelTabbed: true, sidePanelServed: true });
    flipped.push(store);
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

  function setEnabled(next) {
    if (next === enabled) return;
    enabled = next;
    if (enabled) sweep();
    else if (flipped.length) warnOnce("off", "switched off: reload the window to return the side panel to the tiled layout");
  }

  function start(opts) {
    if (started) return;
    started = true;
    var force = !!(opts && opts.force);
    var tick = function () {
      if (force) { setEnabled(true); sweep(); return; }
      readPref().then(function (on) { setEnabled(on); if (on) sweep(); });
    };
    tick();
    setInterval(tick, SWEEP_MS);
    if (typeof MutationObserver === "function" && document.body) {
      var pending = null;
      new MutationObserver(function () {
        if (!enabled || pending) return;
        pending = setTimeout(function () { pending = null; sweep(); }, 250);
      }).observe(document.body, { childList: true, subtree: true });
    }
  }

  window.__cdbTabsUpstream = {
    start: start,
    sweep: sweep,
    findStores: findStores,
    state: function () { return { enabled: enabled, flipped: flipped.length }; }
  };
})();
