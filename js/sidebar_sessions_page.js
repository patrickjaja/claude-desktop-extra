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
 * Misses that last are logged once per page as "[cdb-sidebar-sessions] <key>: ..." in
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
    rows: '[data-testid="sidebar"] button, [data-testid="sidebar"] a[href], [data-testid="sidebar"] [data-action="search"]',
    rowClass: "button.w-full.shrink-0",
    // The row to insert after; then the row to insert before; then after.
    after: { nav: "search", action: "search", labels: ["Search"] },
    before: { nav: "more", labels: ["More"] },
    lastResort: { nav: "new", action: "new", labels: ["New"] },
    // Rows whose markup the new row is cloned from, in order of preference:
    // plain navigation rows first, Search and New (they carry a shortcut hint) last.
    model: ["Artifacts", "Plugins", "Scheduled", "Customize", "Projects", "On-call", "Search", "New"],
    editGroup: '[role="group"][aria-label="Choose which items appear in your sidebar."]',
    editDialogTitle: "Edit sidebar",
    moreMenuEditLabel: "Edit sidebar",
    inlineEditRows: '[data-testid="sidebar-edit-rows"]',
    inlineEditHeader: '[data-testid="sidebar-edit-header"]'
  };
  var LABEL = "Sessions";
  var ATTR = "data-cdb-sessions-row";
  var EDIT_ATTR = "data-cdb-sessions-edit-row";
  var INLINE_EDIT_ATTR = "data-cdb-sessions-inline-edit";
  var MORE_ATTR = "data-cdb-sessions-more-item";
  var ACTIVE_CLASS = "cdb-sessions-row-active";
  var INTERACTIVE = "a,button,[role=button],[role=link]";
  var NOT_LABEL = '[data-cds="Badge"],[data-cds="Shortcut"]';
  var MODEL_STATE = ["id", "aria-current", "aria-pressed", "aria-selected", "data-state", "data-active",
    "data-nav-item", "data-selected", "data-row-lit", "data-highlighted", "aria-describedby", "aria-disabled", "data-disabled",
    "aria-expanded", "aria-haspopup", "aria-keyshortcuts", "aria-label", "title", "disabled"];
  var EDIT_STRIP = ["id", "for", "aria-labelledby", "aria-describedby", "disabled", "data-disabled", "aria-disabled", "name"];
  var SESSIONS_ROUTE = /^\/(?:epitaxy|code|claude-code-desktop)\/sessions\/?$/;
  var CHAT_SESSIONS_ROUTE = /^\/(?:recents|chats)\/?$/;
  var CODE_ROUTE = /^\/(?:epitaxy|code)(?:\/|$)/;
  var CODE_EXCLUDE = /^\/code\/artifact(?:\/|$)/;
  var SVGNS = "http://www.w3.org/2000/svg";
  var MISSES_BEFORE_WARN = 30;

  var removed = false, warned = {}, misses = 0, searchMisses = 0, scanTimer = 0, observer = null;
  var sidebarPinned = OPTS.pinned !== false;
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
  // The text of a row without its shortcut hint, badge and nested controls. The
  // hint is a [data-cds="Shortcut"] box whose "+" sits between the <kbd> caps, so
  // leaving out the caps alone would read "Search+".
  function ownLabel(node) {
    var out = "";
    for (var i = 0; i < node.childNodes.length; i++) {
      var c = node.childNodes[i];
      if (c.nodeType === 3) out += c.nodeValue;
      else if (c.nodeType === 1 && c.tagName !== "KBD" && !c.matches(INTERACTIVE) &&
        !c.matches(NOT_LABEL)) out += ownLabel(c);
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
  function hasActiveSidebar() {
    return !!document.querySelector(ANCHORS.sidebar) && !CODE_EXCLUDE.test(currentPath());
  }
  function onSessionsPage() {
    return onCodeTab() ? SESSIONS_ROUTE.test(currentPath()) : CHAT_SESSIONS_ROUTE.test(currentPath());
  }
  function sessionsPath() {
    if (!onCodeTab()) return "/recents";
    return /^\/code(?:\/|$)/.test(currentPath()) ? "/code/sessions" : "/epitaxy/sessions";
  }

  // --- finding upstream's rows -------------------------------------------------
  function rows() {
    return Array.prototype.filter.call(document.querySelectorAll(ANCHORS.rows), function (b) {
      if (b.closest("[" + ATTR + "]")) return false;
      if (b.closest("[data-row-controls],[data-row-decoration]")) return false;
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
    var sels = [];
    if (a.nav) sels.push(ANCHORS.sidebar + ' [data-nav-item="' + a.nav + '"]');
    if (a.action) sels.push(ANCHORS.sidebar + ' [data-action="' + a.action + '"]');
    for (var s = 0; s < sels.length; s++) {
      var nav = document.querySelector(sels[s]);
      if (nav && !nav.closest("[" + ATTR + "]")) {
        var inner = nav.matches(INTERACTIVE) ? nav : nav.querySelector(INTERACTIVE);
        if (inner && all.indexOf(inner) >= 0) return inner;
        if (all.indexOf(nav) >= 0) return nav;
      }
    }
    return byLabel(all, a.labels);
  }
  // Answers { node, before } (the wrapper to insert next to), whether that is the
  // Search row, and the model row.
  function placement() {
    var all = rows();
    if (!all.length) return null;
    var ref = byAnchor(all, ANCHORS.after), before = false, search = !!ref;
    if (!ref) { ref = byAnchor(all, ANCHORS.before); before = !!ref; }
    if (!ref) ref = byAnchor(all, ANCHORS.lastResort);
    if (!ref) return { miss: "anchor:row-text" };
    var model = byLabel(all, ANCHORS.model) || ref;
    return { node: rowWrapper(ref, all), before: before, search: search, model: rowWrapper(model, all) };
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
  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }
  function copyIconSizing(from, to) {
    if (!from) return;
    var cls = from.getAttribute("class");
    if (cls) to.setAttribute("class", cls);
    if (from.style && from.style.fontSize) to.style.fontSize = from.style.fontSize;
    if (from.tagName && from.tagName.toLowerCase() === "svg") {
      var w = from.getAttribute("width"), h = from.getAttribute("height");
      if (w) to.setAttribute("width", w);
      if (h) to.setAttribute("height", h);
    }
  }
  function stripOtherIcons(scope, keep, exclude) {
    scope.querySelectorAll('svg, [data-cds="Icon"]').forEach(function (n) {
      if (exclude && (n === exclude || exclude.contains(n))) return;
      if (n !== keep && !n.contains(keep) && !keep.contains(n)) n.remove();
    });
    textNodes(scope).forEach(function (n) {
      if (exclude && exclude.contains(n)) return;
      if (/\p{Co}/u.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(/\p{Co}/gu, "");
    });
  }
  function placeIcon(scope, fallbackTarget, exclude) {
    var next = icon();
    var slot = scope.querySelector(".df-leading-slot, [data-leading-slot]");
    if (slot) {
      copyIconSizing(slot.querySelector('svg, [data-cds="Icon"]'), next);
      clearNode(slot);
      slot.appendChild(next);
      stripOtherIcons(scope, next, exclude);
      return;
    }
    var cdsIcon = scope.querySelector('[data-cds="Icon"]');
    if (cdsIcon) {
      copyIconSizing(cdsIcon, next);
      cdsIcon.replaceWith(next);
      stripOtherIcons(scope, next, exclude);
      return;
    }
    var old = scope.querySelector("svg");
    if (old) {
      copyIconSizing(old, next);
      old.replaceWith(next);
      stripOtherIcons(scope, next, exclude);
      return;
    }
    var glyphs = textNodes(scope).filter(function (n) {
      return !(exclude && exclude.contains(n)) && /\p{Co}/u.test(n.nodeValue);
    });
    if (glyphs.length) {
      var g = glyphs[0], box = g.parentNode;
      if (box !== scope && box !== fallbackTarget && norm(box.textContent) === "") {
        clearNode(box);
        box.appendChild(next);
      } else {
        box.insertBefore(next, g);
      }
      stripOtherIcons(scope, next, exclude);
      return;
    }
    var dst = fallbackTarget || scope;
    dst.insertBefore(next, dst.firstChild);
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
    row.querySelectorAll('kbd,' + NOT_LABEL + ',[data-row-controls],[data-row-decoration]').forEach(function (n) { n.remove(); });
    stripAttrs(row, MODEL_STATE);
    if (target.matches("a")) {
      target.removeAttribute("href");
      target.setAttribute("role", "button");
      target.setAttribute("tabindex", "0");
    }
    placeIcon(row, target);
    relabel(norm(ownLabel(target)) ? target : row);
    target.setAttribute("aria-label", LABEL);
    target.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      navigate();
    });
    if (row !== target) {
      row.addEventListener("click", function (ev) {
        if (target.contains(ev.target)) return;
        ev.preventDefault();
        ev.stopPropagation();
        navigate();
      });
    }
    if (!target.matches("button")) {
      target.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); ev.stopPropagation(); navigate(); }
      });
    }
    return row;
  }
  function ours() { return document.querySelector("[" + ATTR + "]"); }
  function removeAll(attr) {
    document.querySelectorAll("[" + attr + "]").forEach(function (n) { n.remove(); });
  }
  function paint(row) {
    var active = onSessionsPage(), target = targetOf(row);
    if (active) {
      row.setAttribute("data-selected", "focused");
      row.setAttribute("data-row-lit", "true");
      if (target !== row) target.setAttribute("data-selected", "focused");
      target.setAttribute("aria-current", "page");
    } else {
      row.removeAttribute("data-selected");
      row.removeAttribute("data-row-lit");
      if (target !== row) target.removeAttribute("data-selected");
      target.removeAttribute("aria-current");
    }
    setClass(target, ACTIVE_CLASS, active);
    if (active) row.setAttribute("data-cdb-sessions-active", "");
    else row.removeAttribute("data-cdb-sessions-active");
  }

  function hasClass(node, name) {
    return (node.getAttribute("class") || "").split(/\s+/).indexOf(name) >= 0;
  }
  function isDisabledRow(row) {
    if (row.hasAttribute("disabled") || row.hasAttribute("data-disabled") || row.getAttribute("aria-disabled") === "true") return true;
    return !!row.querySelector('[disabled],[data-disabled],[aria-disabled="true"]');
  }
  function isCheckedRow(row) {
    if (row.hasAttribute("data-checked") || row.getAttribute("aria-checked") === "true") return true;
    if (row.querySelector('[data-checked],[aria-checked="true"]')) return true;
    var inp = row.matches('input[type="checkbox"]') ? row : row.querySelector('input[type="checkbox"]');
    return !!(inp && (inp.checked || inp.hasAttribute("checked")));
  }
  function findEditGroup() {
    var g = document.querySelector(ANCHORS.editGroup);
    if (g) return g;
    var dialogs = document.querySelectorAll('[role="dialog"]');
    for (var i = 0; i < dialogs.length; i++) {
      var headings = dialogs[i].querySelectorAll('h1,h2,h3,[role="heading"]');
      var matched = false;
      for (var h = 0; h < headings.length; h++) {
        if (norm(headings[h].textContent) === ANCHORS.editDialogTitle) { matched = true; break; }
      }
      if (!matched) continue;
      var groups = dialogs[i].querySelectorAll('[role="group"]');
      for (var j = 0; j < groups.length; j++) {
        if (groups[j].querySelector('[role="checkbox"],input[type="checkbox"]')) return groups[j];
      }
    }
    return null;
  }
  function paintEditRow(row) {
    if (!row) return;
    if (sidebarPinned) row.setAttribute("data-cdb-sessions-checked", "");
    else row.removeAttribute("data-cdb-sessions-checked");
    [row].concat(Array.prototype.slice.call(row.querySelectorAll("*"))).forEach(function (n) {
      if (n.hasAttribute("data-checked") || n.hasAttribute("data-unchecked") || n.getAttribute("role") === "checkbox" || hasClass(n, "group/cb")) {
        if (sidebarPinned) { n.setAttribute("data-checked", ""); n.removeAttribute("data-unchecked"); }
        else { n.removeAttribute("data-checked"); n.setAttribute("data-unchecked", ""); }
      }
      if (n.getAttribute("role") === "checkbox") n.setAttribute("aria-checked", sidebarPinned ? "true" : "false");
      if (n.tagName === "INPUT" && n.getAttribute("type") === "checkbox") {
        n.checked = sidebarPinned;
        if (sidebarPinned) n.setAttribute("checked", "");
        else n.removeAttribute("checked");
      }
    });
  }
  function buildEditRow(model) {
    var row = model.cloneNode(true);
    row.setAttribute(EDIT_ATTR, "1");
    stripAttrs(row, EDIT_STRIP);
    var cb = row.matches('[role="checkbox"],input[type="checkbox"]') ? row : row.querySelector('[role="checkbox"],input[type="checkbox"]');
    var labelBox = null, tnodes = textNodes(row);
    for (var i = 0; i < tnodes.length; i++) {
      var tn = tnodes[i];
      if (!norm(tn.nodeValue) || (cb && cb.contains(tn.parentNode))) continue;
      var p = tn.parentNode;
      while (p && p.parentNode && p.parentNode !== row && !(cb && p.parentNode.contains(cb))) p = p.parentNode;
      if (p && !(cb && p.contains(cb))) { labelBox = p; break; }
    }
    if (labelBox) { placeIcon(labelBox, labelBox); relabel(labelBox); }
    else relabel(row);
    if (cb) {
      cb.setAttribute("aria-label", LABEL);
      if (cb.tagName !== "INPUT" && !cb.hasAttribute("tabindex")) cb.setAttribute("tabindex", "0");
    }
    paintEditRow(row);
    function onToggle(ev) { ev.preventDefault(); ev.stopPropagation(); togglePinned(); }
    row.addEventListener("click", onToggle);
    row.addEventListener("keydown", function (ev) {
      if (ev.key === " " || ev.key === "Enter") onToggle(ev);
    });
    return row;
  }
  function syncEditDialog() {
    var group = findEditGroup();
    if (!group) return;
    var existingRow = group.querySelector("[" + EDIT_ATTR + "]");
    if (existingRow) { paintEditRow(existingRow); return; }
    var editRows = [];
    for (var i = 0; i < group.childNodes.length; i++) {
      var ch = group.childNodes[i];
      if (ch.nodeType === 1 && !ch.hasAttribute(EDIT_ATTR) && !ch.hasAttribute("data-cdb-jira-edit-row") &&
          (ch.matches('[role="checkbox"],input[type="checkbox"]') || ch.querySelector('[role="checkbox"],input[type="checkbox"]'))) {
        editRows.push(ch);
      }
    }
    if (!editRows.length) return;
    var model = editRows.filter(function (r) { return !isDisabledRow(r) && isCheckedRow(r); })[0]
      || editRows.filter(function (r) { return !isDisabledRow(r); })[0]
      || editRows[0];
    group.insertBefore(buildEditRow(model), editRows[0]);
  }
  function findMoreMenu() {
    var menus = document.querySelectorAll('[role="menu"]');
    for (var i = 0; i < menus.length; i++) {
      var items = menus[i].querySelectorAll('[role="menuitem"]');
      for (var j = 0; j < items.length; j++) {
        if (norm(ownLabel(items[j])).replace(/[\u2026.]+$/, "") === ANCHORS.moreMenuEditLabel) {
          return { menu: menus[i], items: items, editItem: items[j] };
        }
      }
    }
    return null;
  }
  function buildMoreItem(model, menu) {
    var item = model.cloneNode(true);
    item.setAttribute(MORE_ATTR, "1");
    item.querySelectorAll(INTERACTIVE).forEach(function (n) { n.remove(); });
    item.querySelectorAll('[data-cds="Badge"]').forEach(function (n) { n.remove(); });
    stripAttrs(item, MODEL_STATE);
    placeIcon(item, item);
    relabel(item);
    item.setAttribute("aria-label", LABEL);
    function activate(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      try {
        if (typeof KeyboardEvent === "function" && typeof menu.dispatchEvent === "function") {
          menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
        }
      } catch (e) {}
      navigate();
    }
    item.addEventListener("click", activate);
    item.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" || ev.key === " ") activate(ev);
    });
    return item;
  }
  function syncMoreMenu() {
    if (sidebarPinned) { removeAll(MORE_ATTR); return; }
    var found = findMoreMenu();
    if (!found || found.menu.querySelector("[" + MORE_ATTR + "]")) return;
    var model = null;
    for (var i = 0; i < found.items.length; i++) {
      var it = found.items[i];
      if (it !== found.editItem && !it.hasAttribute(MORE_ATTR) && !it.hasAttribute("data-cdb-jira-more-item")) {
        model = it; break;
      }
    }
    if (!model) model = found.editItem;
    var parent = found.editItem.parentNode, sep = null;
    for (var c = 0; c < parent.childNodes.length; c++) {
      var ch = parent.childNodes[c];
      if (ch.nodeType === 1 && (ch.matches('[role="separator"]') || ch.querySelector('[role="separator"]'))) { sep = ch; break; }
    }
    parent.insertBefore(buildMoreItem(model, found.menu), sep || found.editItem);
  }
  function isInlineEditOpen() {
    return !!document.querySelector(ANCHORS.inlineEditRows + ", " + ANCHORS.inlineEditHeader);
  }
  function paintInlineEditRow(row, container) {
    if (!row || !container) return;
    if (sidebarPinned) row.removeAttribute("data-in-more");
    else row.setAttribute("data-in-more", "");
    var grip = row.querySelector("button");
    if (grip) grip.setAttribute("aria-label", (sidebarPinned ? "Hide " : "Show ") + LABEL);
    var anchor = null, ref = null;
    if (sidebarPinned) {
      anchor = container.querySelector('[data-edit-room="shown"]');
      if (anchor) {
        ref = anchor.nextSibling;
      } else {
        ref = container.querySelector('[data-edit-box]:not([' + INLINE_EDIT_ATTR + '])');
      }
    } else {
      anchor = container.querySelector('[data-edit-line]');
      ref = anchor ? anchor.nextSibling : null;
    }
    if (anchor) {
      if (row.parentNode !== container || row.previousSibling !== anchor) {
        container.insertBefore(row, ref);
      }
    } else if (ref) {
      if (row.parentNode !== container || row.nextSibling !== ref) {
        container.insertBefore(row, ref);
      }
    } else if (row.parentNode !== container) {
      container.appendChild(row);
    }
  }
  function buildInlineEditRow(model, container) {
    var row = model.cloneNode(true);
    row.setAttribute(INLINE_EDIT_ATTR, "1");
    row.removeAttribute("id");
    row.removeAttribute("data-edit-box");
    row.removeAttribute("data-in-more");
    row.removeAttribute("style");
    row.querySelectorAll("[aria-describedby],[data-edit-item]").forEach(function (n) {
      n.removeAttribute("aria-describedby");
      n.removeAttribute("data-edit-item");
    });
    var grip = row.querySelector("button");
    var slot = row.querySelector(".df-leading-slot, [data-leading-slot]");
    placeIcon(slot || row, slot || row, grip);
    var labelEl = slot && slot.nextElementSibling && slot.nextElementSibling !== grip ? slot.nextElementSibling : null;
    if (labelEl) {
      relabel(labelEl);
    } else {
      var done = false;
      textNodes(row).forEach(function (t) {
        if (grip && grip.contains(t)) return;
        if (!norm(t.nodeValue)) return;
        if (!done) { t.nodeValue = LABEL; done = true; } else t.nodeValue = "";
      });
      if (!done) row.insertBefore(document.createTextNode(LABEL), grip || null);
    }
    var suppressClick = false;
    row.addEventListener("pointerdown", function (ev) {
      if (ev.button !== 0) return;
      var startY = ev.clientY, dragged = false, lineMidY = null;
      var line = container.querySelector("[data-edit-line]");
      if (line) {
        var r = line.getBoundingClientRect();
        lineMidY = r.top + r.height / 2;
      }
      function onMove(mv) {
        var dy = mv.clientY - startY;
        if (!dragged && Math.abs(dy) > 4) dragged = true;
        if (!dragged) return;
        row.style.transform = "translateY(" + dy + "px)";
        row.style.zIndex = "10";
        if (lineMidY !== null) {
          if (mv.clientY >= lineMidY) row.setAttribute("data-in-more", "");
          else row.removeAttribute("data-in-more");
        }
      }
      function onUp(up) {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        row.style.transform = "";
        row.style.zIndex = "";
        if (!dragged) return;
        suppressClick = true;
        setTimeout(function () { suppressClick = false; }, 0);
        var wantPinned = lineMidY !== null ? (up.clientY < lineMidY) : !sidebarPinned;
        if (wantPinned !== sidebarPinned) togglePinned();
        else paintInlineEditRow(row, container);
      }
      function onCancel() {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        row.style.transform = "";
        row.style.zIndex = "";
        paintInlineEditRow(row, container);
      }
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
    });
    row.addEventListener("click", function (ev) {
      if (suppressClick) { ev.preventDefault(); ev.stopPropagation(); return; }
      ev.preventDefault();
      ev.stopPropagation();
      togglePinned();
    });
    row.addEventListener("keydown", function (ev) {
      if (ev.key === " " || ev.key === "Enter") {
        ev.preventDefault();
        ev.stopPropagation();
        togglePinned();
      }
    });
    return row;
  }
  function syncInlineEdit() {
    var container = document.querySelector(ANCHORS.inlineEditRows);
    if (!container) return;
    if (!container.__cdbSessionsResetHook) {
      container.__cdbSessionsResetHook = true;
      container.addEventListener("click", function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest("button") : null;
        if (!btn || btn.closest("[data-edit-box],[" + INLINE_EDIT_ATTR + "]")) return;
        if (norm(btn.textContent) === "Reset" && !sidebarPinned) togglePinned();
      });
    }
    var existingRow = container.querySelector("[" + INLINE_EDIT_ATTR + "]");
    if (existingRow) { paintInlineEditRow(existingRow, container); return; }
    var model = container.querySelector('[data-edit-box]:not([data-edit-line]):not([' + INLINE_EDIT_ATTR + '])');
    if (!model) return;
    var row = buildInlineEditRow(model, container);
    paintInlineEditRow(row, container);
  }
  function togglePinned() {
    sidebarPinned = !sidebarPinned;
    try {
      var api = window.cdbExtra;
      if (api && typeof api.sidebarSessionsPinnedSet === "function") {
        Promise.resolve(api.sidebarSessionsPinnedSet(sidebarPinned)).then(null, noop);
      }
    } catch (e) {}
    document.querySelectorAll("[" + EDIT_ATTR + "]").forEach(paintEditRow);
    if (!removed && hasActiveSidebar()) {
      syncSidebar();
      syncInlineEdit();
      syncMoreMenu();
    }
  }
  function syncSidebar() {
    if (!sidebarPinned || isInlineEditOpen()) {
      removeAll(ATTR);
      misses = searchMisses = 0;
      return;
    }
    var where = placement();
    if (!where || where.miss) {
      if (++misses === MISSES_BEFORE_WARN) {
        warn(where ? where.miss : "anchor:rows", where ? "no sidebar row is labelled Search, More or New" : "the sidebar has no labelled rows");
      }
      searchMisses = 0;
      return;
    }
    misses = 0;
    // Counted like the misses above: a sidebar that is still rendering is no miss.
    if (where.search) searchMisses = 0;
    else if (++searchMisses === MISSES_BEFORE_WARN) {
      warn("anchor:search", "no Search row; the Sessions row is placed " + (where.before ? "before More" : "after New"));
    }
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

  function sync() {
    if (!hasActiveSidebar()) {
      removeAll(ATTR);
      removeAll(EDIT_ATTR);
      removeAll(INLINE_EDIT_ATTR);
      removeAll(MORE_ATTR);
      misses = searchMisses = 0;
      return;
    }
    syncSidebar();
    syncEditDialog();
    syncInlineEdit();
    syncMoreMenu();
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
    removeAll(ATTR);
    removeAll(EDIT_ATTR);
    removeAll(INLINE_EDIT_ATTR);
    removeAll(MORE_ATTR);
    delete window.__cdbSidebarSessions;
  }

  observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener("popstate", onRoute);
  window.__cdbSidebarSessions = {
    version: 1,
    apply: function (o) {
      if (!o || o.enabled !== true) { remove(); return; }
      if (typeof o.pinned === "boolean") sidebarPinned = o.pinned;
      schedule();
    },
    isPinned: function () { return sidebarPinned; },
    refresh: schedule,
    remove: remove,
    navigate: navigate,
    stats: stats
  };
  scan();
})();
