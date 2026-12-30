/*
 * model_favorites_page.js - page half of the model favorites bar, run by
 * js/model_favorites_main.js through webContents.executeJavaScript with
 *
 *   var __CDB_MODEL_FAVORITES_OPTS = {"enabled":true,"position":"above",
 *     "mode":"all","items":[{"id":"...","effort":""}]};
 *
 * prepended. A later run applies the new options; enabled:false removes the bar
 * and stops the observer, so the Settings switch applies without a reload.
 *
 * What it does: on the Code tab, puts one button per favorite model next to the
 * composer. The models, the current pick and the switching function are read
 * from the React props around upstream's model selector
 * ([data-cds="ModelSelector"]): catalog.models, state, onStateChange and
 * onBeforeStateChange. A click goes through the same two callbacks as a pick in
 * upstream's menu, so the menu never has to open.
 *
 * Positions: "above" the message input (default), "inline" next to the model
 * button (moves above while the row is too narrow), or "float", a draggable
 * panel that can collapse to the active favorite.
 *
 * The model list the Settings page shows is cached in localStorage
 * (cdbModelFavoritesCatalog) from whatever upstream's selector offers, so new
 * models appear without a change here.
 *
 * Every anchor is remote claude.ai code. Misses are logged once per page as
 * "[cdb-model-favorites] <key>: ..." in claude.ai-web.log and, through the Extra
 * bridge when present, claude-patches.log.
 *
 * ES5 only, ASCII only.
 */
;(function () {
  "use strict";
  if (typeof window === "undefined" || !window.document) return;
  var OPTS = (typeof __CDB_MODEL_FAVORITES_OPTS === "object" && __CDB_MODEL_FAVORITES_OPTS) || { enabled: false };

  var existing = window.__cdbModelFavorites;
  if (existing && existing.version === 1) { try { existing.apply(OPTS); } catch (e) {} return; }
  if (OPTS.enabled !== true) return;

  var TRIGGER = '[data-cds="ModelSelector"]';
  var EDITOR = '[contenteditable="true"], textarea';
  var ATTR = "data-cdb-model-favorites";
  var CATALOG_KEY = "cdbModelFavoritesCatalog";
  var POS_KEY = "cdbModelFavoritesFloat";
  var CODE_ROUTE = /^\/(?:epitaxy|code)(?:\/|$)/;
  var MISSES_BEFORE_WARN = 30;
  var REFIT_SLACK = 40;

  var opts = OPTS, removed = false, scanTimer = 0, observer = null, misses = 0, warned = {};
  var bars = [];      // { trigger, el, signature, failWidth }
  var floating = null; // { el, signature, trigger }
  var clicks = 0;

  function noop() {}
  function warn(key, what) {
    if (warned[key]) return;
    warned[key] = true;
    note(key, what);
  }
  function note(key, what) {
    var line = "[cdb-model-favorites] " + key + ": " + what;
    try { console.warn(line); } catch (e) {}
    try {
      var api = window.cdbExtra;
      if (api && typeof api.diag === "function") Promise.resolve(api.diag(line)).then(null, noop);
    } catch (e) {}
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

  // --- upstream's selector -----------------------------------------------------
  function fiberOf(node) {
    if (!node) return null;
    var keys = Object.keys(node);
    for (var i = 0; i < keys.length; i++) if (keys[i].indexOf("__reactFiber$") === 0) return node[keys[i]];
    return null;
  }
  // The nearest props above the trigger that carry the selector's contract.
  // React keeps two versions of each fiber and swaps them on every render. The
  // DOM node holds the one from its first render, so walking up from it can read
  // outdated state and call outdated handlers. Follow the same path down from the
  // root's current tree instead.
  function livePath(fiber) {
    var up = [];
    for (var n = fiber; n; n = n.return) up.push(n);
    var top = up[up.length - 1], cur = top && top.stateNode && top.stateNode.current;
    if (!cur) return up;
    var path = [cur];
    for (var i = up.length - 2; i >= 0; i--) {
      var child = cur.child;
      while (child && child !== up[i] && child !== up[i].alternate) child = child.sibling;
      if (!child) return up;
      cur = child;
      path.unshift(cur);
    }
    return path;
  }
  function selectorProps(trigger) {
    var fiber = fiberOf(trigger);
    if (!fiber) return null;
    var path = livePath(fiber);
    for (var i = 0; i < path.length && i < 40; i++) {
      var p = path[i].memoizedProps;
      if (p && p.catalog && Array.isArray(p.catalog.models) && p.state &&
        typeof p.state.model === "string" && typeof p.onStateChange === "function") return p;
    }
    return null;
  }
  function effortOf(state) {
    var t = state && state.thinking;
    return t && (t.type === "effort" || t.type === "effort_and_mode") ? t.effort : "";
  }
  function modeOf(state) {
    var t = state && state.thinking;
    return t && (t.type === "mode" || t.type === "effort_and_mode") ? t.mode : undefined;
  }
  function effortsOf(model) {
    var list = model && model.thinking && model.thinking.effort_options;
    return Array.isArray(list) ? list : [];
  }
  function modelById(props, id) {
    var list = props.catalog.models;
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }
  // Why upstream grays a model out ("" when it does not), read the way its own
  // menu does.
  function unavailable(model) {
    var r = model.disabled_reason;
    if (model.disabled !== true && !r) return "";
    return String((r && r.message) || (model.tooltip && model.tooltip.content) ||
      (model.notice && model.notice.text) || model.notice_text ||
      (r && r.type && String(r.type).replace(/_/g, " ")) || "Not available right now");
  }
  // "latest:opus" and friends stand for the newest model of that family.
  function versionOf(model) {
    var m = /\d+(?:\.\d+)*/.exec(String(model.name || ""));
    return m ? m[0].split(".").map(Number) : [0];
  }
  function newer(a, b) {
    for (var i = 0; i < Math.max(a.length, b.length); i++) {
      var d = (a[i] || 0) - (b[i] || 0);
      if (d) return d > 0;
    }
    return false;
  }
  function latestOf(props, family) {
    var word = new RegExp("\\b" + family.replace(/[^a-z]/g, "") + "\\b", "i");
    var best = null;
    props.catalog.models.forEach(function (m) {
      if (!m || m.section === "deprecated" || unavailable(m) || !word.test(m.name || "")) return;
      if (!best || newer(versionOf(m), versionOf(best))) best = m;
    });
    return best;
  }
  // The next state for a pick, shaped as upstream's selector builds it.
  function nextState(state, action) {
    var out = {}, k;
    for (k in state) if (Object.prototype.hasOwnProperty.call(state, k)) out[k] = state[k];
    if (action.kind === "model") {
      delete out.thinking;
      out.model = action.modelId;
      var by = state.thinking_by_model || [];
      for (var i = 0; i < by.length; i++) {
        if (by[i].id === action.modelId && by[i].thinking) out.thinking = by[i].thinking;
      }
      return out;
    }
    var mode = modeOf(state);
    out.thinking = mode === undefined
      ? { type: "effort", effort: action.effort }
      : { type: "effort_and_mode", effort: action.effort, mode: mode };
    return out;
  }
  // Until its menu was open once in a session, upstream hands the selector one
  // empty function as both pick handlers and drops every pick, silently. The real
  // handlers are in the props of the component above; null when nothing is dropped.
  function heldHandlers(trigger) {
    var fiber = fiberOf(trigger);
    var path = fiber ? livePath(fiber) : [], empty = null;
    for (var i = 0, left = 30; i < path.length && left > 0; i++) {
      if (empty) left--;
      var p = path[i].memoizedProps;
      if (!p || typeof p.onModelPick !== "function" || typeof p.onEffortPicked !== "function") continue;
      if (p.onModelPick === p.onEffortPicked) empty = p.onModelPick;
      else if (empty) return p;
    }
    return null;
  }
  // Same order as upstream: onBeforeStateChange may refuse (false), then
  // onStateChange takes the new state and the action.
  function dispatch(trigger, props, action) {
    var next = nextState(props.state, action);
    var before = props.onBeforeStateChange;
    return Promise.resolve(typeof before === "function" ? before(next, action) : true).then(function (ok) {
      if (ok === false) return false;
      var held = heldHandlers(liveTrigger(trigger));
      if (!held) props.onStateChange(next, action);
      else if (action.kind === "model") held.onModelPick(action.modelId);
      else held.onEffortPicked(action.effort, { defaultWritten: false });
      return true;
    });
  }
  function waitFor(check) {
    return new Promise(function (resolve) {
      var left = 40;
      (function tick() {
        var hit = check();
        if (hit || --left <= 0) return resolve(hit || null);
        setTimeout(tick, 50);
      })();
    });
  }
  function liveTrigger(preferred) {
    if (preferred && preferred.isConnected) return preferred;
    var all = composerTriggers();
    return all.length ? all[0] : null;
  }
  // Upstream's selector only mounts its switching code once the pointer or the
  // focus has reached it; until then onStateChange does nothing, silently. So
  // tell it the pointer came by. "touch" keeps hover tooltips closed.
  var awake = new WeakMap();
  function wake(trigger) {
    if (!trigger) return Promise.resolve();
    var done = awake.get(trigger);
    if (!done) {
      ["pointerover", "pointerout"].forEach(function (type) {
        trigger.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: "touch" }));
      });
      done = new Promise(function (resolve) { window.setTimeout(resolve, 100); });
      awake.set(trigger, done);
    }
    return done;
  }
  // No lock: onBeforeStateChange may wait on a question that is never answered,
  // and that must not leave the buttons dead. The newest click wins.
  function choose(trigger, fav) {
    var mine = ++clicks;
    var want = fav.id + (fav.effort ? " (" + fav.effort + ")" : "");
    return wake(liveTrigger(trigger)).then(function () {
      if (mine !== clicks) return null;
      var props = selectorProps(liveTrigger(trigger));
      if (!props) { note("click", "no model selector for " + want); return null; }
      return props.state.model === fav.id || dispatch(trigger, props, { kind: "model", modelId: fav.id });
    }).then(function (ok) {
      if (ok === false) note("click", "the app refused " + want);
      if (!ok || mine !== clicks) return null;
      // The effort goes on the state the model pick produced.
      return waitFor(function () {
        var p = selectorProps(liveTrigger(trigger));
        return p && p.state.model === fav.id ? p : null;
      }).then(function (p) {
        if (mine !== clicks) return null;
        if (!p) { note("click", "the model did not change to " + want); return null; }
        if (!fav.effort || effortOf(p.state) === fav.effort) return null;
        var has = effortsOf(modelById(p, fav.id)).some(function (e) { return e.id === fav.effort; });
        return has ? dispatch(trigger, p, { kind: "effort", effort: fav.effort }) : null;
      });
    }).then(function () { schedule(); }, function (err) {
      note("switch-failed", want + ": " + String((err && err.message) || err));
    });
  }

  function chooseEffort(trigger, effort) {
    ++clicks;
    var props = selectorProps(liveTrigger(trigger));
    if (!props || effortOf(props.state) === effort) return Promise.resolve();
    return dispatch(trigger, props, { kind: "effort", effort: effort }).then(function (ok) {
      if (!ok) note("click", "the app refused effort " + effort);
      schedule();
    }, function (err) {
      note("switch-failed", effort + ": " + String((err && err.message) || err));
    });
  }

  function toggleUltracode(trigger) {
    var props = selectorProps(liveTrigger(trigger));
    var toggle = props && props.effortToggle;
    if (!toggle || typeof toggle.onCheckedChange !== "function") {
      note("click", "the app offers no Ultracode switch here");
      return;
    }
    Promise.resolve(toggle.onCheckedChange(toggle.checked !== true)).then(function () {
      window.setTimeout(schedule, 300);
    }, function (err) {
      note("switch-failed", "ultracode: " + String((err && err.message) || err));
    });
  }

  // --- the model list the Settings page reads ----------------------------------
  var remembered = null; // the catalog object stored last
  function remember(props) {
    if (props.catalog === remembered) return;
    remembered = props.catalog;
    var list = props.catalog.models.map(function (m) {
      return {
        id: m.id,
        name: m.name || m.id,
        section: m.section || "",
        disabled: !!unavailable(m),
        reason: unavailable(m),
        efforts: effortsOf(m).map(function (e) { return { id: e.id, name: e.name || e.id }; })
      };
    });
    var json = JSON.stringify(list);
    try {
      if (list.length && window.localStorage.getItem(CATALOG_KEY) !== json) {
        window.localStorage.setItem(CATALOG_KEY, json);
      }
    } catch (e) {}
  }

  // --- the buttons -------------------------------------------------------------
  function isExtra(id) { return id === "ultracode" || id.indexOf("effort:") === 0; }
  // Layout entries: not clickable, and listed as often as wanted.
  function isLayout(id) { return id === "divider" || id === "break"; }
  // Models: every offered one ("all"), or the listed ones ("selected"; a model
  // may appear once per effort). Effort levels and Ultracode are entries of
  // their own and show only when listed, in either mode.
  function favorites(props) {
    var out = [], seen = {};
    var all = opts.mode !== "selected";
    if (all) {
      props.catalog.models.forEach(function (m) {
        if (m.section !== "deprecated") out.push({ kind: "model", id: m.id, effort: "", model: m });
      });
    }
    var current = modelById(props, props.state.model);
    (Array.isArray(opts.items) ? opts.items : []).forEach(function (it) {
      if (!it || typeof it.id !== "string" || it.selected === false) return;
      if (isLayout(it.id)) { out.push({ kind: it.id, id: it.id }); return; }
      var key = it.id + "|" + (it.effort || "");
      if (seen[key]) return;
      if (it.id === "ultracode") {
        if (!props.effortToggle) return;
        out.push({ kind: "ultracode", id: it.id });
      } else if (it.id.indexOf("effort:") === 0) {
        var level = effortsOf(current).filter(function (e) { return e.id === it.id.slice(7); })[0];
        if (!level) return;
        out.push({ kind: "effort", id: it.id, level: level });
      } else {
        if (all) return;
        var m = it.id.indexOf("latest:") === 0 ? latestOf(props, it.id.slice(7)) : modelById(props, it.id);
        if (!m) return;
        key = m.id + "|" + (it.effort || "");
        if (seen[key]) return;
        out.push({ kind: "model", id: m.id, effort: it.effort || "", model: m });
      }
      seen[key] = true;
    });
    return out;
  }
  // Why an entry cannot be clicked ("" when it can).
  function blocked(props, fav) {
    if (fav.kind === "model") return unavailable(fav.model);
    if (fav.kind === "ultracode") return String(props.effortToggle.disabledReason || "");
    return "";
  }
  function labelOf(fav) {
    if (isLayout(fav.kind)) return fav.kind;
    if (fav.kind === "effort") return fav.level.name || fav.level.id;
    if (fav.kind === "ultracode") return "Ultracode";
    var label = fav.model.name || fav.id;
    if (!fav.effort) return label;
    var hit = effortsOf(fav.model).filter(function (e) { return e.id === fav.effort; })[0];
    return hit ? label + " - " + (hit.name || hit.id) : label;
  }
  // The entry naming the current effort wins over the same model's "keep effort" one.
  function isActive(props, fav, favs) {
    if (fav.kind === "ultracode") return props.effortToggle.checked === true;
    var now = effortOf(props.state);
    if (fav.kind === "effort") return fav.level.id === now;
    if (props.state.model !== fav.id) return false;
    if (fav.effort) return now === fav.effort;
    return !favs.some(function (f) { return f.id === fav.id && f.effort && f.effort === now; });
  }
  function signatureOf(props, favs, extra) {
    return JSON.stringify([extra, props.disabled === true, favs.map(function (f) {
      return [f.kind, f.id, labelOf(f), isActive(props, f, favs), blocked(props, f)];
    })]);
  }
  // The family name alone where no other model shares it; the effort stays where
  // the same model is listed more than once.
  function shortLabelOf(fav, allFavs) {
    if (fav.kind !== "model") return labelOf(fav);
    var favs = allFavs.filter(function (f) { return f.kind === "model"; });
    function family(f) {
      var name = String(f.model.name || f.id);
      return name.replace(/\s*\d+(?:\.\d+)*.*$/, "") || name;
    }
    var shared = favs.some(function (f) { return f.id !== fav.id && family(f) === family(fav); });
    var label = shared ? String(fav.model.name || fav.id) : family(fav);
    var twice = favs.filter(function (f) { return f.id === fav.id; }).length > 1;
    return twice ? label + labelOf(fav).slice(String(fav.model.name || fav.id).length) : label;
  }
  // "Name - Effort" is the label's text form (tooltip, signature). On the button
  // the effort is set in italics instead, which takes less room.
  function paint(b, label) {
    var cut = b.getAttribute("data-cdb-effort");
    var tail = cut ? " - " + cut : "";
    var italic = tail && label.slice(-tail.length) === tail;
    var want = italic ? label.slice(0, -tail.length) + " " + cut : label;
    if (b.textContent === want) return;
    b.textContent = italic ? label.slice(0, -tail.length) + " " : label;
    if (!italic) return;
    var em = document.createElement("em");
    em.textContent = cut;
    b.appendChild(em);
  }
  function setCompact(bar, on) {
    for (var i = 0; i < bar.children.length; i++) {
      var b = bar.children[i];
      var text = b.getAttribute(on ? "data-cdb-short" : "data-cdb-full");
      if (text) paint(b, text);
    }
    bar.classList.toggle("cdb-mf-compact", on);
  }
  function button(props, trigger, fav, favs) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "cdb-mf-btn";
    if (fav.kind === "model" && fav.effort) {
      var hit = effortsOf(fav.model).filter(function (e) { return e.id === fav.effort; })[0];
      if (hit) b.setAttribute("data-cdb-effort", hit.name || hit.id);
    }
    paint(b, labelOf(fav));
    b.setAttribute("data-cdb-full", labelOf(fav));
    b.setAttribute("data-cdb-short", shortLabelOf(fav, favs));
    b.title = labelOf(fav);
    b.setAttribute("aria-pressed", isActive(props, fav, favs) ? "true" : "false");
    // aria-disabled, not disabled: a disabled button shows no tooltip everywhere.
    var why = blocked(props, fav);
    var off = props.disabled === true || !!why;
    if (off) b.setAttribute("aria-disabled", "true");
    if (why) b.title = labelOf(fav) + ": " + why;
    b.addEventListener("pointerenter", function () { wake(liveTrigger(trigger)); });
    // Keep the caret in the message input.
    b.addEventListener("mousedown", function (ev) { ev.preventDefault(); });
    b.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (off) return;
      if (fav.kind === "effort") chooseEffort(trigger, fav.level.id);
      else if (fav.kind === "ultracode") toggleUltracode(trigger);
      else choose(trigger, fav);
    });
    return b;
  }
  function newBar(kind) {
    var bar = document.createElement("div");
    bar.setAttribute(ATTR, kind);
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "Model favorites");
    bar.className = "cdb-mf cdb-mf-" + kind;
    return bar;
  }
  function fill(bar, props, trigger, favs) {
    while (bar.firstChild) bar.removeChild(bar.firstChild);
    favs.forEach(function (f) {
      if (!isLayout(f.kind)) { bar.appendChild(button(props, trigger, f, favs)); return; }
      var mark = document.createElement("span");
      mark.className = "cdb-mf-" + f.kind;
      mark.setAttribute("aria-hidden", "true");
      bar.appendChild(mark);
    });
  }

  // --- placement ---------------------------------------------------------------
  // The smallest ancestor of the trigger that also holds the message input.
  function composerOf(trigger) {
    for (var n = trigger.parentElement, i = 0; n && n !== document.body && i < 10; n = n.parentElement, i++) {
      if (n.querySelector(EDITOR)) return n;
    }
    return null;
  }
  function composerTriggers() {
    return Array.prototype.filter.call(document.querySelectorAll(TRIGGER), function (t) {
      return !!composerOf(t);
    });
  }
  // Never a flex row's child: the bar would sit beside the composer, not above.
  function aboveAnchor(trigger) {
    var area = composerOf(trigger);
    while (area.parentElement && area.parentElement !== document.body) {
      var st = window.getComputedStyle(area.parentElement);
      if (!/flex/.test(st.display) || /column/.test(st.flexDirection)) break;
      area = area.parentElement;
    }
    return area;
  }
  // The child of the horizontal row holding the model button: the bar goes in
  // front of it. A row the trigger shares with others wins over a wrapper.
  function inlineAnchor(trigger, bar) {
    var box = composerOf(trigger), lone = null;
    for (var n = trigger; n.parentElement && n !== box; n = n.parentElement) {
      var row = n.parentElement;
      var st = window.getComputedStyle(row);
      if (!/flex/.test(st.display) || /column/.test(st.flexDirection)) continue;
      if (row.childElementCount - (bar.parentNode === row ? 1 : 0) > 1) return n;
      lone = lone || n;
    }
    return lone;
  }
  function insert(rec, anchor, kind) {
    if (rec.el.nextSibling !== anchor || rec.el.parentNode !== anchor.parentNode) {
      anchor.parentNode.insertBefore(rec.el, anchor);
    }
    rec.el.classList.remove("cdb-mf-above", "cdb-mf-inline");
    rec.el.classList.add("cdb-mf-" + kind);
    rec.el.setAttribute(ATTR, kind);
  }
  function placeAbove(rec) {
    setCompact(rec.el, false);
    rec.compactWidth = 0;
    insert(rec, aboveAnchor(rec.trigger), "above");
    rec.el.classList.toggle("cdb-mf-mascot",
      opts.clawdSpace === true && !!document.querySelector('[data-page-clawd="resident"]'));
  }
  // Too narrow: the bar got squeezed, pushed the row wider or onto a new line.
  function cramped(rec, anchor, before) {
    var bar = rec.el, row = bar.parentElement;
    if (bar.scrollWidth > bar.clientWidth + 1) return true;
    if (bar.offsetTop + bar.offsetHeight <= anchor.offsetTop) return true;
    return row.scrollWidth - row.clientWidth > before + 1;
  }
  // "inline" first shortens the labels, then falls back to "above" while the row
  // is still too narrow. Both come back once the composer is clearly wider.
  function fit(rec) {
    if (opts.position !== "inline") { placeAbove(rec); return; }
    var box = composerOf(rec.trigger);
    var width = box ? box.clientWidth : 0;
    if (rec.failWidth && width < rec.failWidth + REFIT_SLACK) { placeAbove(rec); return; }
    rec.failWidth = 0;
    var anchor = inlineAnchor(rec.trigger, rec.el);
    if (!anchor) {
      warn("inline-no-row", "no horizontal row around the model button, showing the bar above");
      placeAbove(rec);
      return;
    }
    if (rec.compactWidth && width >= rec.compactWidth + REFIT_SLACK) {
      setCompact(rec.el, false);
      rec.compactWidth = 0;
    }
    // The row's own overflow, measured without the bar, is not the bar's fault.
    if (rec.el.parentNode !== anchor.parentNode) {
      rec.rowOverflow = Math.max(0, anchor.parentNode.scrollWidth - anchor.parentNode.clientWidth);
    }
    insert(rec, anchor, "inline");
    if (cramped(rec, anchor, rec.rowOverflow || 0)) {
      setCompact(rec.el, true);
      rec.compactWidth = width || 1;
      if (cramped(rec, anchor, rec.rowOverflow || 0)) {
        warn("inline-narrow", "no room next to the model button (bar " + rec.el.scrollWidth +
          "px, composer " + width + "px), showing it above");
        rec.failWidth = width || 1;
        placeAbove(rec);
      }
    }
  }

  // --- the floating panel ------------------------------------------------------
  function readFloat() {
    try {
      var v = JSON.parse(window.localStorage.getItem(POS_KEY) || "null");
      if (v && typeof v === "object") return v;
    } catch (e) {}
    return {};
  }
  function writeFloat(patch) {
    var v = readFloat();
    for (var k in patch) v[k] = patch[k];
    try { window.localStorage.setItem(POS_KEY, JSON.stringify(v)); } catch (e) {}
  }
  function clampFloat() {
    if (!floating) return;
    var v = readFloat(), node = floating.el;
    if (typeof v.x !== "number" || typeof v.y !== "number") {
      node.style.left = ""; node.style.top = ""; node.style.right = ""; node.style.bottom = "";
      return;
    }
    var x = Math.max(4, Math.min(v.x, window.innerWidth - node.offsetWidth - 4));
    var y = Math.max(4, Math.min(v.y, window.innerHeight - node.offsetHeight - 4));
    node.style.left = x + "px"; node.style.top = y + "px";
    node.style.right = "auto"; node.style.bottom = "auto";
  }
  function startDrag(ev) {
    if (ev.button !== 0 || !floating) return;
    ev.preventDefault();
    var rect = floating.el.getBoundingClientRect();
    var dx = ev.clientX - rect.left, dy = ev.clientY - rect.top;
    function move(e) { writeFloat({ x: e.clientX - dx, y: e.clientY - dy }); clampFloat(); }
    function up() {
      document.removeEventListener("mousemove", move, true);
      document.removeEventListener("mouseup", up, true);
    }
    document.addEventListener("mousemove", move, true);
    document.addEventListener("mouseup", up, true);
  }
  function control(className, text, label) {
    var n = document.createElement("button");
    n.type = "button";
    n.className = className;
    n.textContent = text;
    n.title = label;
    n.setAttribute("aria-label", label);
    return n;
  }
  function renderFloat(trigger) {
    var props = trigger && selectorProps(trigger);
    if (!props) { dropFloat(); return; }
    var favs = favorites(props);
    if (!favs.length) { dropFloat(); return; }
    var collapsed = readFloat().collapsed === true;
    var sig = signatureOf(props, favs, collapsed);
    if (!floating) {
      floating = { el: newBar("float"), signature: "", trigger: trigger };
      document.body.appendChild(floating.el);
    } else if (!floating.el.isConnected) {
      document.body.appendChild(floating.el);
    }
    if (floating.signature === sig && floating.trigger === trigger) return;
    floating.signature = sig;
    floating.trigger = trigger;
    var shown = favs;
    if (collapsed) {
      var active = favs.filter(function (f) { return isActive(props, f, favs); });
      shown = active.length ? [active[0]] : [favs[0]];
    }
    fill(floating.el, props, trigger, shown);
    var grip = control("cdb-mf-grip", "::", "Drag to move, double-click to reset");
    grip.addEventListener("mousedown", startDrag);
    grip.addEventListener("dblclick", function () { writeFloat({ x: null, y: null }); clampFloat(); });
    floating.el.insertBefore(grip, floating.el.firstChild);
    var fold = control("cdb-mf-fold", collapsed ? "+" : "-", collapsed ? "Show all favorites" : "Collapse");
    fold.addEventListener("click", function () { writeFloat({ collapsed: !collapsed }); schedule(); });
    floating.el.appendChild(fold);
    clampFloat();
  }
  function dropFloat() {
    if (floating && floating.el.parentNode) floating.el.parentNode.removeChild(floating.el);
    floating = null;
  }
  function dropBar(rec) {
    if (rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
  }
  function dropBars() {
    bars.forEach(dropBar);
    bars = [];
  }

  // --- scanning ------------------------------------------------------------------
  function scan() {
    scanTimer = 0;
    if (removed) return;
    var triggers = CODE_ROUTE.test(currentPath()) ? composerTriggers() : [];
    var usable = [], found = [];
    triggers.forEach(function (t) {
      var props = selectorProps(t);
      if (props) { usable.push(t); found.push(props); }
    });
    if (triggers.length && !usable.length) {
      if (++misses >= MISSES_BEFORE_WARN) warn("no-props", "the model selector carries no catalog/state/onStateChange props");
    } else {
      misses = 0;
    }
    if (usable.length) remember(found[0]);

    if (opts.position === "float") {
      dropBars();
      var focused = usable.filter(function (t) { return composerOf(t).contains(document.activeElement); })[0];
      var keep = floating && usable.indexOf(floating.trigger) !== -1 ? floating.trigger : null;
      renderFloat(focused || keep || usable[0]);
      return;
    }
    dropFloat();
    bars = bars.filter(function (rec) {
      if (usable.indexOf(rec.trigger) !== -1) return true;
      dropBar(rec);
      return false;
    });
    usable.forEach(function (trigger, at) {
      var rec = bars.filter(function (r) { return r.trigger === trigger; })[0];
      var props = found[at];
      var favs = favorites(props);
      if (!favs.length) {
        if (rec) { dropBar(rec); bars.splice(bars.indexOf(rec), 1); }
        return;
      }
      if (!rec) {
        rec = { trigger: trigger, el: newBar("above"), signature: "", failWidth: 0 };
        bars.push(rec);
      }
      var sig = signatureOf(props, favs, opts.position);
      if (rec.signature !== sig) {
        rec.signature = sig;
        rec.failWidth = 0;
        rec.compactWidth = 0;
        rec.el.classList.remove("cdb-mf-compact");
        fill(rec.el, props, trigger, favs);
      }
      fit(rec);
    });
  }
  function schedule() {
    if (!scanTimer && !removed) scanTimer = window.setTimeout(scan, 100);
  }

  // Text changes all over the page while an answer streams in; only the
  // selector's own text matters here.
  function onMutations(list) {
    if (scanTimer) return;
    for (var i = 0; i < list.length; i++) {
      var parent = list[i].target.parentElement;
      if (list[i].type !== "characterData" || (parent && parent.closest(TRIGGER))) { schedule(); return; }
    }
  }

  // A press inside the bar that lands on something else: name what is on top.
  function onPress(ev) {
    var el = ev.target;
    if (!el || !el.closest || el.closest("[" + ATTR + "]")) return;
    var hit = Array.prototype.some.call(document.querySelectorAll("[" + ATTR + "]"), function (bar) {
      var r = bar.getBoundingClientRect();
      return ev.clientX >= r.left && ev.clientX < r.right && ev.clientY >= r.top && ev.clientY < r.bottom;
    });
    if (hit) {
      warn("covered", "a press on the bar went to <" + el.tagName.toLowerCase() + "> " +
        String(el.getAttribute("data-testid") || "") + " " + String(el.getAttribute("class") || "").slice(0, 160));
    }
  }

  function start() {
    removed = false;
    if (!observer) {
      observer = new MutationObserver(onMutations);
      observer.observe(document.documentElement, {
        childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["aria-label", "disabled"]
      });
      window.addEventListener("resize", onResize);
      document.addEventListener("focusin", schedule);
      document.addEventListener("pointerdown", onPress, true);
    }
    schedule();
  }
  function onResize() { schedule(); clampFloat(); }
  function stop() {
    removed = true;
    if (observer) { observer.disconnect(); observer = null; }
    window.removeEventListener("resize", onResize);
    document.removeEventListener("focusin", schedule);
    document.removeEventListener("pointerdown", onPress, true);
    if (scanTimer) { window.clearTimeout(scanTimer); scanTimer = 0; }
    dropBars();
    dropFloat();
  }

  window.__cdbModelFavorites = {
    version: 1,
    apply: function (next) {
      opts = next || { enabled: false };
      if (opts.enabled !== true) { stop(); return; }
      bars.forEach(function (rec) { rec.signature = ""; rec.failWidth = 0; rec.compactWidth = 0; });
      if (floating) floating.signature = "";
      start();
    }
  };
  start();
})();
