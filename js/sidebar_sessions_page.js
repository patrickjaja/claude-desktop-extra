/*
 * sidebar_sessions_page.js - page half of the Sessions sidebar row, run by
 * js/sidebar_sessions_main.js through webContents.executeJavaScript with
 *
 *   var __CDB_SIDEBAR_SESSIONS_OPTS = {"enabled":true};
 *
 * prepended. A later run with enabled:false removes the row and stops the
 * observer, which is how the Settings switch applies without a reload.
 *
 * What it does: on the Code tab, puts a "Sessions" row right after upstream's
 * "Search" row in [data-testid="sidebar"]. A click opens upstream's own
 * sessions list (/epitaxy/sessions, the page "View all" in the sidebar filter
 * menu opens), whose Active / Archived tabs are upstream's. The row is a clone
 * of an upstream row (so it follows the theme and density), stripped of
 * upstream's state attributes, shortcuts, badges and nested controls.
 *
 * Navigation goes through the app's TanStack router, found by walking the React
 * fiber tree up from the sidebar to RouterProvider's `router` prop; when no
 * router is found it falls back to history.pushState plus a popstate event,
 * which the router's browser history listens to.
 *
 * Every anchor is remote claude.ai code; see baseline/SIDEBAR_SESSIONS_ANCHORS.md.
 * Misses are logged once per page as "[cdb-sidebar-sessions] <key>: ..." in
 * claude.ai-web.log and, through the Extra bridge when present, claude-patches.log.
 *
 * ES5 only, ASCII only.
 */
;(function () {
  "use strict";
  if (typeof window === "undefined" || !window.document) return;
  var OPTS = (typeof __CDB_SIDEBAR_SESSIONS_OPTS === "object" && __CDB_SIDEBAR_SESSIONS_OPTS) || { enabled: false };

  var existing = window.__cdbSidebarSessions;
  if (existing && existing.version === 1) { try { existing.apply(OPTS); } catch (e) {} return; }
  if (OPTS.enabled !== true) return;

  var ANCHORS = {
    sidebar: '[data-testid="sidebar"]',
    rows: '[data-testid="sidebar"] button, [data-testid="sidebar"] a[href]',
    rowClass: "button.w-full.shrink-0",
    // The row to insert after; then the row to insert before; then after.
    after: { nav: "search", labels: ["Search"] },
    before: { nav: "more", labels: ["More"] },
    lastResort: { nav: "new", labels: ["New"] },
    // Rows whose markup the new row is cloned from, in order of preference:
    // plain navigation rows first, Search (has a <kbd>) and New last.
    model: ["Artifacts", "Plugins", "Scheduled", "Customize", "Projects", "On-call", "Search", "New"]
  };
  var LABEL = "Sessions";
  var ATTR = "data-cdb-sessions-row";
  var ACTIVE_CLASS = "cdb-sessions-row-active";
  var INTERACTIVE = "a,button,[role=button],[role=link]";
  var MODEL_STATE = ["id", "aria-current", "aria-pressed", "aria-selected", "data-state", "data-active",
    "data-nav-item", "data-selected", "data-highlighted", "aria-describedby", "aria-disabled", "data-disabled",
    "aria-expanded", "aria-haspopup", "aria-keyshortcuts", "aria-label", "title", "disabled"];
  var SESSIONS_ROUTE = /^\/(?:epitaxy|code|claude-code-desktop)\/sessions\/?$/;
  var CODE_ROUTE = /^\/(?:epitaxy|code)(?:\/|$)/;
  var CODE_EXCLUDE = /^\/code\/artifact(?:\/|$)/;
  var SVGNS = "http://www.w3.org/2000/svg";
  var MISSES_BEFORE_WARN = 30;

  var removed = false, warned = {}, misses = 0, scanTimer = 0, observer = null;
  var stats = { inserted: 0, moved: 0, router: 0, history: 0 };

  function noop() {}
  function warn(key, what) {
    if (warned[key]) return;
    warned[key] = true;
    var line = "[cdb-sidebar-sessions] " + key + ": " + what;
    try { console.warn(line); } catch (e) {}
    try {
      var api = window.cdbExtra;
      if (api && typeof api.diag === "function") Promise.resolve(api.diag(line)).then(null, noop);
    } catch (e) {}
  }
  function norm(s) {
    return String(s || "").normalize("NFKC").replace(/[\p{Co}\p{Cf}\p{Cc}]/gu, "").replace(/\s+/g, " ").trim();
  }
  function ownLabel(node) {
    var out = "";
    for (var i = 0; i < node.childNodes.length; i++) {
      var c = node.childNodes[i];
      if (c.nodeType === 3) out += c.nodeValue;
      else if (c.nodeType === 1 && c.tagName !== "KBD" && !c.matches(INTERACTIVE) &&
        c.getAttribute("data-cds") !== "Badge") out += ownLabel(c);
    }
    return out;
  }
  function currentPath() {
    var path = "";
    try { path = String(window.location.pathname || ""); } catch (e) {}
    try {
      if (window.location.protocol === "file:") {
        var t = document.documentElement.getAttribute("data-cdb-test-path");
        if (t) path = t;
      }
    } catch (e) {}
    return path;
  }

  // --- React fiber helpers ---------------------------------------------------
  function fiberOf(el) {
    if (!el) return null;
    try {
      var keys = Object.keys(el);
      for (var i = 0; i < keys.length; i++) if (keys[i].indexOf("__reactFiber$") === 0) return el[keys[i]];
    } catch (e) {}
    return null;
  }
  function fiberFrameMode(side) {
    var f = fiberOf(side);
    if (!f) return "";
    for (var cur = f, i = 0; cur && i < 12; cur = cur.return, i++) {
      var p = cur.memoizedProps;
      if (p && typeof p.frameMode === "string") return p.frameMode;
    }
    for (var c = f.child, j = 0; c && j < 16; c = c.sibling, j++) {
      var cp = c.memoizedProps;
      if (cp && typeof cp.frameMode === "string") return cp.frameMode;
    }
    return "";
  }
  function isRouter(r) {
    return !!r && typeof r === "object" && typeof r.navigate === "function" &&
      typeof r.buildLocation === "function" && !!r.history && typeof r.history.push === "function";
  }
  function findRouter() {
    var f = fiberOf(document.querySelector(ANCHORS.sidebar));
    for (var cur = f, i = 0; cur && i < 2000; cur = cur.return, i++) {
      var p = cur.memoizedProps;
      if (!p || typeof p !== "object") continue;
      if (isRouter(p.router)) return p.router;
      if (isRouter(p.value)) return p.value;
      if (p.value && typeof p.value === "object" && isRouter(p.value.router)) return p.value.router;
    }
    return null;
  }

  // --- where we are ------------------------------------------------------------
  function onCodeTab() {
    var side = document.querySelector(ANCHORS.sidebar);
    var mode = fiberFrameMode(side);
    if (mode) return mode === "code";
    if (side && side.closest && side.closest("aside[data-code-list]")) return true;
    var path = currentPath();
    if (!path) return false;
    return CODE_ROUTE.test(path) && !CODE_EXCLUDE.test(path);
  }
  function onSessionsPage() { return SESSIONS_ROUTE.test(currentPath()); }
  function sessionsPath() {
    return /^\/code(?:\/|$)/.test(currentPath()) ? "/code/sessions" : "/epitaxy/sessions";
  }

  // --- finding upstream's rows -------------------------------------------------
  function rows() {
    return Array.prototype.filter.call(document.querySelectorAll(ANCHORS.rows), function (b) {
      if (b.closest("[" + ATTR + "]")) return false;
      if (b.parentNode && b.parentNode.closest && b.parentNode.closest(INTERACTIVE)) return false;
      return norm(ownLabel(b)) !== "";
    });
  }
  function rowWrapper(btn, all) {
    var root = document.querySelector(ANCHORS.sidebar), box = btn;
    for (var n = btn.parentNode; n && n.nodeType === 1 && n !== root; n = n.parentNode) {
      var count = 0;
      for (var i = 0; i < all.length; i++) if (n.contains(all[i])) count++;
      if (count !== 1) break;
      box = n;
    }
    return box;
  }
  function byLabel(all, labels) {
    for (var t = 0; t < labels.length; t++) {
      var hits = all.filter(function (r) { return norm(ownLabel(r)) === labels[t]; });
      if (hits.length > 1) {
        var styled = hits.filter(function (r) { return r.matches(ANCHORS.rowClass); });
        if (styled.length) hits = styled;
      }
      if (hits.length) return hits[0];
    }
    return null;
  }
  function byAnchor(all, a) {
    var nav = document.querySelector(ANCHORS.sidebar + ' [data-nav-item="' + a.nav + '"]');
    if (nav && !nav.closest("[" + ATTR + "]")) {
      var inner = nav.matches(INTERACTIVE) ? nav : nav.querySelector(INTERACTIVE);
      if (inner && all.indexOf(inner) >= 0) return inner;
      if (all.indexOf(nav) >= 0) return nav;
    }
    return byLabel(all, a.labels);
  }
  // Answers { node, before } (the wrapper to insert next to) and the model row.
  function placement() {
    var all = rows();
    if (!all.length) return null;
    var ref = byAnchor(all, ANCHORS.after), before = false;
    if (!ref) { ref = byAnchor(all, ANCHORS.before); before = !!ref; }
    if (!ref) ref = byAnchor(all, ANCHORS.lastResort);
    if (!ref) return { miss: "anchor:row-text" };
    if (before || norm(ownLabel(ref)) !== "Search") warn("anchor:search", "no Search row; the Sessions row is placed " + (before ? "before More" : "after New"));
    var model = byLabel(all, ANCHORS.model) || ref;
    return { node: rowWrapper(ref, all), before: before, model: rowWrapper(model, all) };
  }

  // --- building our row --------------------------------------------------------
  function icon() {
    var svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("width", "1em");
    svg.setAttribute("height", "1em");
    svg.setAttribute("aria-hidden", "true");
    var path = document.createElementNS(SVGNS, "path");
    path.setAttribute("d", "M4.25 5.5h.01M4.25 10h.01M4.25 14.5h.01M7.5 5.5h8.5M7.5 10h8.5M7.5 14.5h8.5");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.5");
    path.setAttribute("stroke-linecap", "round");
    svg.appendChild(path);
    return svg;
  }
  function textNodes(node) {
    var walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), out = [], t;
    while ((t = walker.nextNode())) out.push(t);
    return out;
  }
  function placeIcon(target) {
    var old = target.querySelector("svg");
    if (old) {
      var next = icon(), cls = old.getAttribute("class");
      if (cls) next.setAttribute("class", cls);
      old.replaceWith(next);
      return;
    }
    var glyphs = textNodes(target).filter(function (n) { return /\p{Co}/u.test(n.nodeValue); });
    if (!glyphs.length) { target.insertBefore(icon(), target.firstChild); return; }
    var g = glyphs[0], box = g.parentNode;
    if (box !== target && norm(box.textContent) === "") {
      while (box.firstChild) box.removeChild(box.firstChild);
      box.appendChild(icon());
    } else {
      box.insertBefore(icon(), g);
    }
    glyphs.forEach(function (n) { n.nodeValue = n.nodeValue.replace(/\p{Co}/gu, ""); });
  }
  function relabel(node) {
    var done = false;
    textNodes(node).forEach(function (t) {
      if (!norm(t.nodeValue)) return;
      if (!done) { t.nodeValue = LABEL; done = true; } else t.nodeValue = "";
    });
    if (!done) node.appendChild(document.createTextNode(LABEL));
  }
  function targetOf(row) { return row.matches(INTERACTIVE) ? row : row.querySelector(INTERACTIVE) || row; }
  function setClass(node, name, on) {
    var list = (node.getAttribute("class") || "").split(/\s+/).filter(function (c) { return c && c !== name; });
    if (on) list.push(name);
    node.setAttribute("class", list.join(" "));
  }
  function stripAttrs(root, list) {
    [root].concat(Array.prototype.slice.call(root.querySelectorAll("*"))).forEach(function (n) {
      list.forEach(function (k) { n.removeAttribute(k); });
    });
  }
  function navigate() {
    var to = sessionsPath();
    var router = null;
    try { router = findRouter(); } catch (e) {}
    if (router) {
      try {
        var r = router.navigate({ to: to });
        if (r && typeof r.then === "function") r.then(null, function (e) { warn("nav:router", String((e && e.message) || e).slice(0, 120)); });
        stats.router++;
        return;
      } catch (e) {
        warn("nav:router", String((e && e.message) || e).slice(0, 120));
      }
    } else {
      warn("anchor:router", "the app router was not found from the sidebar; using history.pushState");
    }
    try {
      var prev = window.history.state;
      var idx = prev && typeof prev.__TSR_index === "number" ? prev.__TSR_index + 1 : 0;
      var key = Math.random().toString(36).slice(2, 10);
      var state = { __TSR_index: idx, __TSR_key: key, key: key };
      window.history.pushState(state, "", to);
      window.dispatchEvent(new PopStateEvent("popstate", { state: state }));
      stats.history++;
    } catch (e) {
      warn("nav:history", String((e && e.message) || e).slice(0, 120));
    }
  }
  function build(model) {
    var row = model.cloneNode(true);
    row.setAttribute(ATTR, "1");
    var target = targetOf(row);
    row.querySelectorAll(INTERACTIVE).forEach(function (n) { if (n !== target && !n.contains(target)) n.remove(); });
    row.querySelectorAll('kbd,[data-cds="Badge"]').forEach(function (n) { n.remove(); });
    stripAttrs(row, MODEL_STATE);
    if (target.matches("a")) {
      target.removeAttribute("href");
      target.setAttribute("role", "button");
      target.setAttribute("tabindex", "0");
    }
    placeIcon(target);
    relabel(target);
    target.setAttribute("aria-label", LABEL);
    target.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      navigate();
    });
    if (!target.matches("button")) {
      target.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); ev.stopPropagation(); navigate(); }
      });
    }
    return row;
  }
  function ours() { return document.querySelector("[" + ATTR + "]"); }
  function removeRows() {
    document.querySelectorAll("[" + ATTR + "]").forEach(function (n) { n.remove(); });
  }
  function paint(row) {
    var active = onSessionsPage(), target = targetOf(row);
    if (active) {
      row.setAttribute("data-selected", "focused");
      target.setAttribute("aria-current", "page");
    } else {
      row.removeAttribute("data-selected");
      target.removeAttribute("aria-current");
    }
    setClass(target, ACTIVE_CLASS, active);
    if (active) row.setAttribute("data-cdb-sessions-active", "");
    else row.removeAttribute("data-cdb-sessions-active");
  }

  function sync() {
    if (!document.querySelector(ANCHORS.sidebar) || !onCodeTab()) {
      removeRows();
      misses = 0;
      return;
    }
    var where = placement();
    if (!where || where.miss) {
      if (++misses === MISSES_BEFORE_WARN) {
        warn(where ? where.miss : "anchor:rows", where ? "no sidebar row is labelled Search, More or New" : "the sidebar has no labelled rows");
      }
      return;
    }
    misses = 0;
    var row = ours();
    if (!row) {
      row = build(where.model);
      stats.inserted++;
    } else {
      var want = where.before ? where.node.previousSibling : where.node.nextSibling;
      if (want === row && row.parentNode === where.node.parentNode) { paint(row); return; }
      stats.moved++;
    }
    where.node.parentNode.insertBefore(row, where.before ? where.node : where.node.nextSibling);
    paint(row);
  }
  function scan() {
    scanTimer = 0;
    if (removed) return;
    try { sync(); } catch (e) { warn("row:error", ((e && e.name) || "Error") + ": " + String((e && e.message) || "").slice(0, 120)); }
  }
  function schedule() { if (!removed && !scanTimer) scanTimer = setTimeout(scan, 100); }
  function onRoute() { schedule(); }

  function remove() {
    removed = true;
    if (scanTimer) { clearTimeout(scanTimer); scanTimer = 0; }
    if (observer) observer.disconnect();
    observer = null;
    window.removeEventListener("popstate", onRoute);
    removeRows();
    delete window.__cdbSidebarSessions;
  }

  observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener("popstate", onRoute);
  window.__cdbSidebarSessions = {
    version: 1,
    apply: function (o) { if (!o || o.enabled !== true) remove(); else schedule(); },
    refresh: schedule,
    remove: remove,
    navigate: navigate,
    stats: stats
  };
  scan();
})();
