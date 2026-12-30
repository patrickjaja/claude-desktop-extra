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
 * What it does: on the Code tab's start page and in a session, puts one button
 * per favorite model next to the composer. The models, the current pick and the switching function are read
 * from the React props around upstream's model selector
 * ([data-cds="ModelSelector"]): catalog.models, state, onStateChange and
 * onBeforeStateChange. A click goes through the same two callbacks as a pick in
 * upstream's menu, so the menu never has to open. Forms that use the same
 * selector (scheduled tasks, projects) get no bar: see isComposer().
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
 * bridge when present, claude-patches.log. The anchors, their upstream shapes and
 * the keys are in baseline/MODEL_FAVORITES_ANCHORS.md.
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
  // The Code tab without its project and scheduled-task pages: their selectors set
  // the model of the project or the task.
  var CODE_ROUTE = /^\/(?:epitaxy|code)(?:\/(?!(?:projects?|scheduled|routines)(?:\/|$))|$)/;
  var DIALOG = '[role="dialog"], [role="alertdialog"]';
  // Upstream's confirmation ("Switch model?", "Leave Claude?"). Popovers and other
  // dialogs are no question about a pick.
  var QUESTION = '[data-cds="ConfirmationDialog"], [role="alertdialog"]';
  var LAYER = DIALOG + ', [role="menu"], [role="listbox"], [data-cds-overlay], [data-cds="Toast"]';
  var TICK = 50;           // ms between two looks at a pick under way
  var ANSWER_TICKS = 40;   // how long the app has to take a pick or ask about it
  var CLOSED_TICKS = 20;   // and to take it once its question is closed
  var DEFAULT_MS = 1200;   // how long upstream may take to follow its new default model
  var MISSES_BEFORE_WARN = 30;
  var REFIT_SLACK = 40;

  var opts = OPTS, removed = false, scanTimer = 0, observer = null, misses = 0, strangers = 0, warned = {};
  var bars = [];      // { trigger, el, signature, failWidth }
  var floating = null; // { el, signature, trigger }
  var clicks = 0;
  var pending = null; // the newest click, see newJob()
  var modelAt = 0;    // when the bar last switched the model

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
  // The nearest props above the trigger that carry the selector's contract.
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
  // The same selector sits in forms, where it sets the model of a scheduled task or
  // a project. Only the component around the composer's one knows the saved model.
  // (Its `placement` tells nothing: the composer uses "composer", "row" and "chin".)
  function isComposer(trigger) {
    var fiber = fiberOf(trigger);
    return !!fiber && livePath(fiber).some(function (f) {
      var p = f.memoizedProps;
      return !!p && typeof p === "object" && "savedModel" in p &&
        typeof p.onModelPick === "function" && typeof p.onEffortPicked === "function";
    });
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
  // The rows upstream's own menu lists. The catalog can also hold legacy and
  // deprecated models, and a "Default" row that stands for no model of its own.
  function offered(model) {
    if (!model || !model.id || model.id === "default" || model.id === "__default") return false;
    return !model.section || model.section === "main" || model.section === "overflow";
  }
  // "Opus" for "Opus 5.6" or "Claude Opus 5.6", "" for anything else: a custom
  // model named "Anthropic: Haiku 5.5" is no version of Haiku. Upstream adds a
  // translated "1M" ("1 M", "1 jt") to the name of a row with that context window.
  // The Settings page has the same rule (modelFavoritesFamily).
  function familyOf(model) {
    var name = String(model.name || "");
    if (model.supports_1m_context) name = name.replace(/\s1\s?[^\s\d.]+$/, "");
    var m = /^(?:Claude )?(Opus|Sonnet|Fable|Haiku) \d+(?:\.\d+)*$/i.exec(name);
    return m ? m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase() : "";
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
    var best = null;
    props.catalog.models.forEach(function (m) {
      if (!offered(m) || unavailable(m) || familyOf(m).toLowerCase() !== family) return;
      // Of two rows of one version, the one without the larger context window.
      if (!best || newer(versionOf(m), versionOf(best)) ||
        (best.supports_1m_context && !m.supports_1m_context && !newer(versionOf(best), versionOf(m)))) best = m;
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
  // empty function as both pick handlers. onStateChange still does its part of a
  // pick (the lock check, the log, saving the effort as the default) and then ends
  // in that function. The real handlers are in the props of the component above.
  // { to: those props, selector: the ones with the empty function }, else null.
  function heldHandlers(trigger) {
    var fiber = fiberOf(trigger);
    var path = fiber ? livePath(fiber) : [], selector = null;
    for (var i = 0, left = 30; i < path.length && left > 0; i++) {
      if (selector) left--;
      var p = path[i].memoizedProps;
      if (!p || typeof p.onModelPick !== "function" || typeof p.onEffortPicked !== "function") continue;
      if (p.onModelPick === p.onEffortPicked) selector = selector || p;
      else if (selector) return { to: p, selector: selector };
    }
    return null;
  }
  // The call upstream's selector would have made to the real effort handler.
  function pickHeldEffort(held, props, effort) {
    var model = modelById(props, props.state.model);
    var lead = model && model.thinking && model.thinking.effort_lead;
    // The model's own "let Claude decide" entry stands for a real level.
    if (lead && lead.id === effort && lead.runs_at) effort = lead.runs_at;
    if (lead && effort === held.selector.effortOverride) return;
    var skip = held.selector.skipEffortDefaultWrite;
    skip = typeof skip === "function" ? skip(effort) : !!skip;
    held.to.onEffortPicked(effort, { defaultWritten: !skip });
  }

  // One click on the bar. No lock: onBeforeStateChange may wait on a question that
  // is never answered, and that must not leave the buttons dead. The newest wins.
  function newJob(trigger) {
    pending = { n: ++clicks, trigger: trigger, path: currentPath(), before: openDialogs(QUESTION),
      asked: false, pressed: false, ended: false, menu: menuOpen(trigger) };
    return pending;
  }
  function menuOpen(trigger) { return trigger.getAttribute("aria-expanded") === "true"; }
  // Still the newest click, on the same model button of the same page, and nobody
  // went to upstream's own menu since (the confirmation dialog blocks it). Never
  // falls back to another button: with several composers that is another session.
  function current(job) {
    if (job.n !== clicks || job.ended) return false;
    var menu = menuOpen(job.trigger);
    if (menu && !job.menu) { job.ended = true; return false; }
    job.menu = menu;
    if (job.trigger.isConnected && job.path === currentPath()) return true;
    clicks++;
    note("click", "the model button or its page is gone, the pick was dropped");
    return false;
  }
  // Same order as upstream: onBeforeStateChange may refuse (false), then
  // onStateChange takes the new state and the action. Resolves to true (picked),
  // false (refused) or null (no longer wanted).
  function dispatch(job, props, action) {
    var next = nextState(props.state, action);
    var before = props.onBeforeStateChange;
    return Promise.resolve(typeof before === "function" ? before(next, action) : true).then(function (ok) {
      if (!current(job)) return null;
      if (ok === false) return false;
      var held = heldHandlers(job.trigger);
      if (action.kind === "model") modelAt = Date.now();
      props.onStateChange(next, action);
      if (held && action.kind === "model") held.to.onModelPick(action.modelId);
      else if (held) pickHeldEffort(held, props, action.effort);
      return true;
    });
  }
  // The dialogs open right now. A toast is a dialog to ARIA, and a closing dialog
  // stays in the page for its animation.
  function openDialogs(kind) {
    return Array.prototype.filter.call(document.querySelectorAll(kind), function (d) {
      return !d.closest('[data-cds="Toast"]') && !d.matches("[data-closed], [data-ending-style]") &&
        d.getClientRects().length > 0;
    });
  }
  function asking(job) {
    return !job.pressed && openDialogs(QUESTION).some(function (d) { return job.before.indexOf(d) === -1; });
  }
  // Resolves to the selector's props once the model is the picked one. In a running
  // session the app may ask first ("Switch model?"): the pick stays wanted while
  // that dialog is open. After it closed, the next press ends it, so a model chosen
  // in another way keeps its own effort.
  function modelArrives(job, id, want) {
    return new Promise(function (resolve) {
      var quiet = 0;
      (function tick() {
        if (!current(job)) return resolve(null);
        var open = asking(job);
        if (job.asked && !open && job.pressed) return resolve(null);
        var p = selectorProps(job.trigger);
        if (p && p.state.model === id) {
          if (quiet || job.asked) modelAt = Date.now();
          return resolve(p);
        }
        if (open) { job.asked = true; quiet = 0; }
        else if (++quiet > (job.asked ? CLOSED_TICKS : ANSWER_TICKS)) {
          note("click", (job.asked ? "the app's question was closed and " : "") + "the model did not change to " + want);
          return resolve(null);
        }
        window.setTimeout(tick, TICK);
      })();
    });
  }
  // Right after a switch upstream saves no effort as the default: until its saved
  // model has followed the shown one (21 to 61 ms, measured), skipEffortDefaultWrite
  // is plain `true`. Wait for that to pass. It can also stay `true`, where the model
  // is not the saved one: then the effort goes out as upstream's menu would send it.
  function savesDefaults(trigger) {
    var fiber = fiberOf(trigger), path = fiber ? livePath(fiber) : [];
    for (var i = 0; i < path.length; i++) {
      var p = path[i].memoizedProps;
      if (p && typeof p === "object" && "skipEffortDefaultWrite" in p) return p.skipEffortDefaultWrite !== true;
    }
    return true;
  }
  // Resolves to fresh selector props for an effort pick on that model, or null.
  function readyForEffort(job, id) {
    return new Promise(function (resolve) {
      (function tick() {
        if (!current(job)) return resolve(null);
        if (!savesDefaults(job.trigger) && Date.now() - modelAt < DEFAULT_MS) { window.setTimeout(tick, 20); return; }
        var p = selectorProps(job.trigger);
        resolve(p && p.state.model === id ? p : null);
      })();
    });
  }
  function pickEffort(job, id, effort) {
    return readyForEffort(job, id).then(function (p) {
      if (!p || effortOf(p.state) === effort) return null;
      var has = effortsOf(modelById(p, id)).some(function (e) { return e.id === effort; });
      return has ? dispatch(job, p, { kind: "effort", effort: effort }) : null;
    });
  }
  function finish(job, what, work) {
    return work.then(null, function (err) {
      note("switch-failed", what + ": " + String((err && err.message) || err));
    }).then(function () {
      if (pending === job) pending = null;
      schedule();
    });
  }
  function choose(trigger, fav) {
    var job = newJob(trigger);
    var want = fav.id + (fav.effort ? " (" + fav.effort + ")" : "");
    if (!current(job)) return Promise.resolve();
    var props = selectorProps(trigger);
    if (!props) { note("click", "no model selector for " + want); return Promise.resolve(); }
    var picked = props.state.model === fav.id ? Promise.resolve(true)
      : dispatch(job, props, { kind: "model", modelId: fav.id });
    return finish(job, want, picked.then(function (ok) {
      if (ok === false) note("click", "the app refused " + want);
      if (!ok) return null;
      // The effort goes on the state the model pick produced.
      return modelArrives(job, fav.id, want).then(function (p) {
        return p && fav.effort ? pickEffort(job, fav.id, fav.effort) : null;
      });
    }));
  }

  function chooseEffort(trigger, effort) {
    var job = newJob(trigger);
    var props = current(job) && selectorProps(trigger);
    if (!props || effortOf(props.state) === effort) return Promise.resolve();
    return finish(job, effort, pickEffort(job, props.state.model, effort).then(function (ok) {
      if (ok === false) note("click", "the app refused effort " + effort);
    }));
  }

  function toggleUltracode(trigger) {
    var job = newJob(trigger);
    if (!current(job)) return;
    var props = selectorProps(trigger), toggle = props && props.effortToggle;
    if (!toggle || typeof toggle.onCheckedChange !== "function") {
      note("click", "the app offers no Ultracode switch here");
      return;
    }
    finish(job, "ultracode", Promise.resolve(toggle.onCheckedChange(toggle.checked !== true)).then(function () {
      window.setTimeout(schedule, 300);
    }));
  }

  // --- the model list the Settings page reads ----------------------------------
  var remembered = null; // the catalog object stored last
  function remember(props) {
    if (props.catalog === remembered) return;
    remembered = props.catalog;
    var list = props.catalog.models.filter(offered).map(function (m) {
      return {
        id: m.id,
        name: m.name || m.id,
        section: m.section || "",
        disabled: !!unavailable(m),
        reason: unavailable(m),
        long: m.supports_1m_context === true,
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
        if (offered(m)) out.push({ kind: "model", id: m.id, effort: "", model: m });
      });
    }
    var current = modelById(props, props.state.model);
    (Array.isArray(opts.items) ? opts.items : []).forEach(function (it) {
      if (!it || typeof it.id !== "string" || it.selected === false) return;
      if (isLayout(it.id)) { out.push({ kind: it.id, id: it.id }); return; }
      var key = it.id + "|" + (it.effort || "");
      if (seen[key]) return;
      if (it.id === "ultracode" && props.effortToggle) {
        out.push({ kind: "ultracode", id: it.id });
      } else if (it.id === "ultracode") {
        // Without a switch of its own it is an effort level, on some models.
        var ultra = effortsOf(current).filter(function (e) { return e.id === "ultracode"; })[0];
        if (!ultra || seen["effort:ultracode|"]) return;
        seen["effort:ultracode|"] = true;
        out.push({ kind: "effort", id: it.id, level: ultra });
      } else if (it.id.indexOf("effort:") === 0) {
        var level = effortsOf(current).filter(function (e) { return e.id === it.id.slice(7); })[0];
        if (!level) return;
        out.push({ kind: "effort", id: it.id, level: level });
      } else {
        if (all) return;
        var m = it.id.indexOf("latest:") === 0 ? latestOf(props, it.id.slice(7)) : modelById(props, it.id);
        if (!offered(m)) return;
        key = m.id + "|" + (it.effort || "");
        if (seen[key]) return;
        out.push({ kind: "model", id: m.id, effort: it.effort || "", model: m });
      }
      seen[key] = true;
    });
    return tidy(out);
  }
  // An entry the current model does not offer is left out, and a divider only
  // stands between two buttons. A list without a button is no list.
  function tidy(list) {
    var out = list.filter(function (f, i) {
      if (f.kind !== "divider") return true;
      var next = list.slice(i + 1).filter(function (n) { return n.kind !== "divider"; })[0];
      return i > 0 && !isLayout(list[i - 1].kind) && !!next && !isLayout(next.kind);
    });
    return out.some(function (f) { return !isLayout(f.kind); }) ? out : [];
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
    function family(f) { return familyOf(f.model) || String(f.model.name || f.id); }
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
    rec.fitted = "";
    insert(rec, aboveAnchor(rec.trigger), "above");
    rec.el.classList.toggle("cdb-mf-mascot",
      opts.clawdSpace === true && !!document.querySelector('[data-page-clawd="resident"]'));
  }
  function overflows(row, box) {
    var out = [];
    for (var n = row; n; n = n.parentElement) {
      out.push(Math.max(0, n.scrollWidth - n.clientWidth));
      if (n === box) break;
    }
    return out;
  }
  // Too narrow: the bar got squeezed or put onto a line of its own, or something
  // between its row and the composer's box now overflows. The row itself may just
  // grow. What overflows without the bar is not the bar's fault.
  function cramped(rec, anchor, box) {
    var bar = rec.el, row = bar.parentElement;
    if (bar.scrollWidth > bar.clientWidth + 1) return true;
    if (bar.offsetTop + bar.offsetHeight <= anchor.offsetTop) return true;
    var now = overflows(row, box);
    if (!now.some(function (v) { return v > 1; })) return false;
    bar.style.display = "none";
    var without = overflows(row, box);
    bar.style.display = "";
    return now.some(function (v, i) { return v > without[i] + 1; });
  }
  // "inline" first shortens the labels, then falls back to "above" while the row
  // is still too narrow. Both come back once the composer is clearly wider. Upstream
  // makes room in that row by shortening its own labels, but only a moment later (50
  // ms, measured), so a row counts as too narrow when the next scan finds it so too.
  // A decision stands until the bar, the model button's text or the width changes:
  // measuring forces a layout, and a streaming answer causes many scans.
  function fit(rec) {
    if (opts.position !== "inline") { placeAbove(rec); return; }
    var box = composerOf(rec.trigger);
    var width = box ? box.clientWidth : 0;
    if (rec.failWidth && width < rec.failWidth + REFIT_SLACK) { placeAbove(rec); return; }
    rec.failWidth = 0;
    var key = width + "|" + rec.trigger.textContent + "|" + rec.signature, at = rec.anchor;
    if (rec.fitted === key && at && at.isConnected && at.contains(rec.trigger) && rec.el.nextSibling === at) return;
    if (rec.trying !== key) { rec.trying = key; rec.looks = 0; }
    var anchor = rec.anchor = inlineAnchor(rec.trigger, rec.el);
    if (!anchor) {
      warn("inline-no-row", "no horizontal row around the model button, showing the bar above");
      placeAbove(rec);
      return;
    }
    if (rec.compactWidth && width >= rec.compactWidth + REFIT_SLACK) {
      setCompact(rec.el, false);
      rec.compactWidth = 0;
    }
    insert(rec, anchor, "inline");
    if (!cramped(rec, anchor, box)) { rec.fitted = key; rec.looks = 0; return; }
    rec.fitted = "";
    if (++rec.looks < 2) { schedule(); return; }
    if (!rec.compactWidth) {
      setCompact(rec.el, true);
      rec.compactWidth = width || 1;
      rec.looks = 1; // the next scan is the second look at the short labels
      schedule();
      return;
    }
    warn("inline-narrow", "no room next to the model button (bar " + rec.el.scrollWidth +
      "px, composer " + width + "px), showing it above");
    rec.failWidth = width || 1;
    placeAbove(rec);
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
      shown = active.length ? [active[0]] : favs.filter(function (f) { return !isLayout(f.kind); }).slice(0, 1);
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
    var readable = 0;
    triggers.forEach(function (t) {
      var props = selectorProps(t);
      if (!props) return;
      readable++;
      if (isComposer(t)) { usable.push(t); found.push(props); }
    });
    if (readable && !usable.length) {
      if (++strangers >= MISSES_BEFORE_WARN) warn("no-composer", "no model selector here belongs to a session composer (no savedModel props above it)");
    } else {
      strangers = 0;
    }
    if (triggers.length && !readable) {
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
        rec.fitted = rec.trying = "";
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

  // A press on a button of the bar that lands on something else: name what is on
  // top. The rest of the bar lets the mouse through on purpose, and a dialog or a
  // menu may lie over it.
  function onPress(ev) {
    if (pending && !asking(pending)) pending.pressed = true;
    var el = ev.target;
    if (pending && pending.trigger.contains(el)) pending.ended = true;
    if (!el || !el.closest || el.closest("[" + ATTR + "]") || el.closest(LAYER)) return;
    var hit = Array.prototype.some.call(document.querySelectorAll("[" + ATTR + "] button"), function (b) {
      var r = b.getBoundingClientRect();
      return ev.clientX >= r.left && ev.clientX < r.right && ev.clientY >= r.top && ev.clientY < r.bottom;
    });
    if (hit && !openDialogs(DIALOG).length) {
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
    clicks++; // drops a pick under way
    pending = null;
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
