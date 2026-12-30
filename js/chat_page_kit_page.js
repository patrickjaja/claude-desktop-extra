/*
 * chat_page_kit_page.js - the shared page helper, window.__cdbChat, run by
 * js/chat_page_kit_main.js in the main frame of a claude.ai page before the first
 * feature script, and only while a feature is on.
 *
 * It finds things in the page and says plainly when they are not there. It holds
 * no feature logic, no observer and no polling. Everything may be called at any
 * time: before the DOM is ready the lookups answer null / false.
 *
 * Every anchor is remote claude.ai code, listed with the date and place of its
 * measurement in baseline/CHAT_FEATURES_ANCHORS.md. A lookup that fails is
 * reported once per page as "[cdb-chat-kit] <key>: ..." (console.warn, and
 * claude-patches.log through the Extra bridge when that is present). A feature's
 * normal events go to that log only (noter).
 *
 * ES5 only, ASCII only.
 */
;(function () {
  "use strict";
  if (typeof window === "undefined" || !window.document) return;
  var VERSION = 9;
  // Sent again with every navigation event and refresh: the first one of a document stays.
  if (window.__cdbChat && window.__cdbChat.version) return;
  // The features with their options, and what was reported. Not reachable from the page.
  var shared = { features: {}, warned: {} };

  var ROW = '[data-testid="assistant-message"]';
  var TRANSCRIPT = '[data-testid="epitaxy-virtual-transcript"],[role="feed"],[data-message-feed]';
  var CODE_TRANSCRIPT = '[data-testid="epitaxy-virtual-transcript"]';
  var READ_ALOUD = '[data-testid="action-bar-read-aloud"],[data-testid="epitaxy-read-aloud"]';
  var CODE_BUTTON = '[data-testid="epitaxy-read-aloud"]';
  var TAIL = '[data-testid="transcript-tail-actions"]';
  var ACTIONS = READ_ALOUD + ',[data-cds="MessageActions"],[data-testid="message-actions"],[data-deferred],[data-message-actions]';
  var ROW_BOX = '[data-testid="transcript-row"],[data-rs-index]';
  var ANNOUNCER = '[data-testid="response-status-announcer"]';
  var HOLDER = "[data-composer-card-holder]";
  // The Code tab's composer has no holder. The second one is an inert stand-in.
  var COMPOSER = '[data-cds="ChatComposer"]:not([data-cds-copy])';
  var SIDE_CHAT = ".epitaxy-side-chat";
  // The waveform and its buttons, in every composer, and only while it runs.
  var DICTATION = '[data-testid="dictation-finish"],[data-testid="dictation-cancel"],' +
    '[data-cds="ChatComposerDictation"],[data-mic-silent-short]';
  // The page elements that the features look for as well, so that each has one definition.
  var SEL = Object.freeze({
    row: ROW, transcript: TRANSCRIPT, readAloud: READ_ALOUD, tail: TAIL, announcer: ANNOUNCER,
    composer: COMPOSER, holder: HOLDER, sideChat: SIDE_CHAT, dictation: DICTATION
  });
  var LIMIT_KEY = "read-aloud-rate-limited";
  var UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

  var MAX_LEVELS = 5000;    // fiber depth, a stop for a broken chain
  var MAX_NODES = 200000;   // fibers visited from the root
  var OWNER_HOPS = 40;      // from a control up to its turn
  var RECHECK_MS = 3000;    // a button is drawn up to 0.8 s after its row (2026-12-29)
  var FETCH_MS = 60000;
  var MAX_ANSWER = 65536;   // characters of a command's answer

  // --- small things ---------------------------------------------------------------
  function noop() {}
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function isEl(n) { return !!n && n.nodeType === 1; }
  // Pages stay mounted behind other tabs without a box. A window that is hidden or
  // minimised keeps its boxes, so this holds there too.
  function shown(n) { return isEl(n) && n.getClientRects().length > 0; }

  // Any thrown thing as text; one that cannot be turned into text has none.
  function errText(e) {
    try { return String((e && e.message) || e); } catch (x) { return "unknown error"; }
  }
  // quiet: only to our own log. Counted apart: a note must not use up a later warning.
  function report(prefix, key, what, quiet) {
    var id = (quiet ? "note:" : "") + prefix + " " + key;
    if (shared.warned[id]) return;
    shared.warned[id] = true;
    var line = ("[cdb-" + prefix + "] " + key + ": " + what).replace(/\s+/g, " ").slice(0, 300);
    if (!quiet) try { console.warn(line); } catch (e) {}
    try {
      var bridge = window.cdbExtra;
      if (bridge && typeof bridge.diag === "function") Promise.resolve(bridge.diag(line)).then(null, noop);
    } catch (e2) {}
  }
  function warn(key, what) { report("chat-kit", key, what); }
  function warner(name) { return function (key, what) { report(String(name), String(key), String(what)); }; }
  function noter(name) { return function (key, what) { report(String(name), String(key), String(what), true); }; }

  // --- features ---------------------------------------------------------------------
  // The main half calls apply(id, opts) on every pass and apply(id, null) when the
  // switch goes off, so start / update / stop run once per change.
  function call(f, id, name, args) {
    try { f.def[name].apply(f.def, args); return true; }
    catch (e) { warn("feature:" + id, name + " failed: " + errText(e)); return false; }
  }
  function defined(id) { return Object.prototype.hasOwnProperty.call(shared.features, id); }
  function define(id, def) {
    if (typeof id !== "string" || !def || typeof def.start !== "function" || typeof def.stop !== "function") {
      warn("feature:" + id, "needs start and stop");
      return false;
    }
    if (defined(id)) return false;
    shared.features[id] = { def: def, running: false, failed: false, json: "", want: null, waits: false };
    return true;
  }
  // A command is something a running feature offers to others, such as a shortcut:
  // commands: { open: function (kit, arg) {} }. It answers at once, with something JSON
  // can carry, because the main process reads the answer. Never throws.
  function command(id, name, arg) {
    if (typeof id !== "string" || typeof name !== "string") return { ok: false, reason: "off" };
    var f = defined(id) ? shared.features[id] : null;
    if (!f || !f.running) return { ok: false, reason: "off" };
    var list = f.def.commands;
    if (!list || !Object.prototype.hasOwnProperty.call(list, name) || typeof list[name] !== "function") {
      return { ok: false, reason: "unknown-command" };
    }
    try {
      var r = list[name].call(f.def, kit, arg);
      if (r && typeof r.then === "function") {
        Promise.resolve(r).then(null, noop);
        throw new Error("answered with a promise");
      }
      var json = JSON.stringify(r === undefined ? null : r);
      if (json === undefined) throw new Error("the answer is not JSON");
      if (json.length > MAX_ANSWER) throw new Error("the answer is too long");
      return { ok: true, result: JSON.parse(json) };
    } catch (e) {
      report(id, "command:" + name, errText(e));
      return { ok: false, reason: "failed" };
    }
  }
  function settle(id) {
    var f = shared.features[id];
    if (f.want === null) {
      f.failed = false;
      if (!f.running) return "same";
      f.running = false;
      return call(f, id, "stop", [kit]) ? "stopped" : "stop failed";
    }
    var json = JSON.stringify(f.want);
    // A start that threw is not tried again with the same options: what it had built up
    // to then would be there twice.
    if ((f.running || f.failed) && f.json === json) return "same";
    f.json = json;
    if (f.running) {
      if (typeof f.def.update === "function") return call(f, id, "update", [kit, f.want]) ? "updated" : "update failed";
      f.running = false;
      call(f, id, "stop", [kit]);
    }
    f.running = call(f, id, "start", [kit, f.want]);
    f.failed = !f.running;
    return f.running ? "started" : "start failed";
  }
  function apply(id, opts) {
    if (!defined(id)) return opts === null ? "same" : "page script defined nothing";
    var f = shared.features[id];
    f.want = opts || null;
    if (document.readyState !== "loading" && document.body) return settle(id);
    if (!f.waits) {
      f.waits = true;
      document.addEventListener("DOMContentLoaded", function () { f.waits = false; settle(id); }, { once: true });
    }
    return "waiting for the document";
  }

  // Tells the page that a feature's setting was read again (main's refresh). For our own
  // settings page, which may be open in this window. The page of claude.ai can send the
  // same event: whoever listens may do nothing but look at the setting again.
  function changed(id) {
    try { window.dispatchEvent(new CustomEvent("cdb-chat-refresh", { detail: String(id) })); } catch (e) {}
  }

  // --- where we are -------------------------------------------------------------------
  function pathOf() {
    // A test document has no claude.ai path of its own.
    if (window.location.protocol === "file:") {
      return document.documentElement.getAttribute("data-cdb-test-path") || "";
    }
    return String(window.location.pathname || "");
  }
  function routeKind() {
    var p = pathOf();
    if (/^\/(?:new\/?$|chat\/)/.test(p)) return "chat";
    if (/^\/(?:cowork|task)\//.test(p)) return "cowork";
    if (/^\/(?:code|epitaxy)(?:\/|$)/.test(p) && !/^\/code\/artifact(?:\/|$)/.test(p)) return "code";
    return "other";
  }
  function chatId() {
    var m = /^\/chat\/([^\/?#]+)/.exec(pathOf());
    return m && UUID.test(m[1]) ? m[1].toLowerCase() : null;
  }

  // --- React fibers --------------------------------------------------------------------
  // React keeps two copies of each fiber and a DOM node can point at the stale one.
  // The current copy is found by going up to the root and down again through the
  // root's `current` tree.
  function rawFiber(node) {
    if (!node || typeof node !== "object") return null;
    var keys = Object.keys(node);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].indexOf("__reactFiber$") === 0 || keys[i].indexOf("__reactContainer$") === 0) return node[keys[i]];
    }
    return null;
  }
  // The fibers from the node up to the root: { up: as linked, now: current copies or null }.
  function chains(node) {
    var up = [], f = rawFiber(node);
    for (var i = 0; f && i < MAX_LEVELS; i++, f = f.return) up.push(f);
    var top = up[up.length - 1];
    var cur = top && top.stateNode && top.stateNode.current;
    if (!cur) return { up: up, now: null };
    var now = [cur];
    for (var j = up.length - 2; j >= 0; j--) {
      var c = cur.child, n = 0;
      while (c && c !== up[j] && c !== up[j].alternate && n++ < MAX_NODES) c = c.sibling;
      if (!c || n > MAX_NODES) return { up: up, now: null };
      now.unshift(c);
      cur = c;
    }
    return { up: up, now: now };
  }
  // Props are the page's objects: one with a throwing getter is no match.
  function ask(test, props, fiber) {
    try { return test(props, fiber); } catch (e) { return null; }
  }
  function matching(list, test, hops, out) {
    for (var i = 0; i < list.length && i < hops; i++) {
      var p = list[i] && list[i].memoizedProps;
      if (p && typeof p === "object" && out.indexOf(p) < 0 && ask(test, p)) out.push(p);
    }
    return out;
  }
  // Props objects on the node's chain for which test(props) is true: those of the
  // current tree first, nearest first, then those only a stale copy has.
  // With { detail: true } each entry is { props, current }. current is false for a stale
  // copy, and for everything when the current tree could not be told.
  function fiberProps(node, test, hops, o) {
    var c = chains(node), out = [], limit = hops || OWNER_HOPS;
    if (c.now) matching(c.now, test, limit, out);
    var known = out.length;
    matching(c.up, test, limit, out);
    matching(c.up.map(function (f) { return f.alternate; }), test, limit, out);
    return o && o.detail ? out.map(function (p, i) { return { props: p, current: i < known }; }) : out;
  }
  function currentProps(node, test, hops) {
    var hit = fiberProps(node, test, hops, { detail: true })[0];
    return hit && hit.current ? hit.props : null;
  }
  function rootFiber() {
    function from(nodes) {
      for (var i = 0; i < nodes.length; i++) {
        var top = topOf(rawFiber(nodes[i]));
        if (top) return top.stateNode.current;
      }
      return null;
    }
    // The wide search only when the near ones have no fiber.
    return from(all(TRANSCRIPT).concat(all("#root"))) || from(all("#root *").slice(0, 50));
  }
  // The root above a fiber, null when the fiber is no longer in a tree.
  function topOf(f) {
    for (var n = 0; f && f.return && n < MAX_LEVELS; n++) f = f.return;
    return f && f.stateNode && f.stateNode.current ? f : null;
  }
  // Walks the whole current tree from the root and answers the first true value of
  // test(props, fiber). Costs milliseconds: for a user's action, not for an observer.
  function fiberFind(test) {
    var start = rootFiber();
    if (!start) { warn("fiber", "no React root found"); return null; }
    var stack = [start], n = 0;
    while (stack.length) {
      if (++n > MAX_NODES) { warn("fiber-limit", "stopped after " + MAX_NODES + " nodes"); return null; }
      var f = stack.pop();
      if (f.sibling) stack.push(f.sibling);
      if (f.child) stack.push(f.child);
      var hit = ask(test, f.memoizedProps || {}, f);
      if (hit) return hit;
    }
    return null;
  }

  // --- transcripts and replies -----------------------------------------------------------
  function shownTranscripts() {
    return all(TRANSCRIPT).filter(function (t) {
      return shown(t) && !(t.parentElement && t.parentElement.closest(TRANSCRIPT));
    });
  }
  // The largest box around a transcript that holds no other shown one: its pane, or the
  // whole document when there is only one.
  function paneOf(t, list) {
    var box = t;
    while (box.parentElement && !list.some(function (o) { return o !== t && box.parentElement.contains(o); })) box = box.parentElement;
    return box;
  }
  // The visible transcript. In a split view the one whose pane upstream announces
  // (its status element exists only in the active pane), else the one with the focus,
  // else the last one that has replies.
  function activeTranscript() {
    var list = shownTranscripts();
    if (list.length < 2) return list[0] || null;
    function only(test) { var hit = list.filter(test); return hit.length === 1 ? hit[0] : null; }
    var focus = document.activeElement;
    return only(function (t) { return all(ANNOUNCER, paneOf(t, list)).some(shown); }) ||
      only(function (t) { return paneOf(t, list).contains(focus); }) ||
      list.filter(function (t) { return !!t.querySelector(ROW); }).pop() || list[list.length - 1];
  }
  // On a Cowork address everything is "cowork", also a transcript of the Code tab's kind:
  // which one Cowork draws was never measured, and its session ids look like Code's.
  function surfaceOf(root) {
    var route = routeKind();
    return route !== "cowork" && root && root.matches(CODE_TRANSCRIPT) ? "code" : route;
  }
  // Who a pane shows, from the pane itself; from the address only when it is the only
  // pane, because a split view has one address for two sessions. null = cannot be told.
  function idOf(root, box, alone, surface) {
    var i, hits;
    if (surface === "code") {
      // The component that draws the transcript has its session id next to the entries.
      var p = currentProps(root, function (q) { return typeof q.sessionId === "string" && Array.isArray(q.entries); });
      if (p && p.sessionId) return p.sessionId;
      hits = all(COMPOSER, box).filter(function (c) { return shown(c) && !c.closest(SIDE_CHAT); });
      for (i = 0; i < hits.length; i++) {
        var holder = hits[i].closest("[data-session-id]");
        if (holder && box.contains(holder) && holder.getAttribute("data-session-id")) return holder.getAttribute("data-session-id");
      }
      var m = alone && /^\/(?:epitaxy|code)\/([^\/]+)\/?$/.exec(pathOf());
      if (m && /^(?:local|session|cse)_/.test(m[1])) return m[1];
      // A new session has none for about a second, before its first reply (measured 2026-12-30).
      if (drawnRows(root).some(function (r) { return r.getAttribute("data-is-streaming") === "true"; })) {
        warn("pane-id", "a reply is being written in a Code pane without a session id");
      }
      return null;
    }
    // The address first says "new": a chat that is being started has a draft id elsewhere.
    if (alone && /^\/new\/?$/.test(pathOf())) return "new";
    hits = all(ANNOUNCER, box).filter(shown);
    for (i = 0; i < hits.length; i++) {
      var a = currentProps(hits[i], function (q) { return typeof q.isStreaming === "boolean" && typeof q.conversationUuid === "string"; });
      if (a && UUID.test(a.conversationUuid)) return a.conversationUuid.toLowerCase();
    }
    if (!alone) return null;
    var w = /^\/cowork\/([^\/]+)\/?$/.exec(pathOf());
    return surface === "cowork" ? (w && w[1]) || null : chatId();
  }
  function transcripts() {
    var list = shownTranscripts();
    return list.map(function (t) {
      var surface = surfaceOf(t), box = paneOf(t, list);
      return { root: t, pane: box, surface: surface, id: idOf(t, box, list.length === 1, surface) };
    });
  }
  function keyOf(row) { return row.getAttribute("data-turn-key") || null; }
  function rootOf(node) {
    var t = null;
    for (var n = node.closest(TRANSCRIPT); n; n = n.parentElement && n.parentElement.closest(TRANSCRIPT)) t = n;
    return t;
  }
  // Is everything from this row to the end of the transcript drawn? The list draws only
  // what is near the view, so the last reply in the page can be an old one.
  // true / false / null = the page carries no mark that tells.
  // First choice is the mark on the last row: a long Code turn is several rows, and the
  // article with its position is on the first of them only.
  function drawnToEnd(row, root) {
    if (!root) return null;
    var end = all("[data-last-message]", root).filter(shown)[0];
    var articles = all('[role="article"][data-message-count]', root).filter(shown);
    var from, to, drawn;
    if (end) {
      if (end.contains(row)) return true;
      from = number(row.closest(ROW_BOX), "data-rs-index");
      to = number(end.closest(ROW_BOX), "data-rs-index");
      drawn = all("[data-rs-index]", root).filter(shown).map(function (r) { return number(r, "data-rs-index"); });
    } else if (articles.length) {
      var last = articles.filter(function (a) {
        return number(a, "data-message-position") === number(a, "data-message-count");
      })[0];
      if (!last) return false;
      from = number(row.closest('[role="article"]'), "data-message-position");
      to = number(last, "data-message-position");
      drawn = articles.map(function (a) { return number(a, "data-message-position"); });
    } else {
      if (!root.querySelector("[data-rs-index]")) warn("newest-mark", "nothing in the transcript tells where it ends");
      return null;
    }
    if (isNaN(from) || isNaN(to)) return null;
    return drawn.filter(function (n, i) { return n > from && n <= to && drawn.indexOf(n) === i; }).length === to - from;
  }
  function number(node, attr) {
    var v = node && node.getAttribute(attr);
    return v ? Number(v) : NaN;
  }
  // One reply can be several rows with one data-turn-key (Code tab); only the first
  // carries data-is-streaming. toEnd: drawnToEnd() of the last drawn row.
  function replyAt(rows, i, root, toEnd) {
    var key = keyOf(rows[i]);
    var own = key === null ? [rows[i]] : rows.filter(function (r) { return keyOf(r) === key; });
    var last = own.indexOf(rows[rows.length - 1]) >= 0;
    var reply = {
      key: key, rows: own, el: own[own.length - 1], root: root, surface: surfaceOf(root),
      newest: last && toEnd === true, newestDrawn: toEnd, writing: null
    };
    reply.writing = isWriting(reply, last);
    return reply;
  }
  // true / false / null = the page does not tell.
  function isWriting(reply, last) {
    var marks = reply.rows.map(function (r) { return r.getAttribute("data-is-streaming"); });
    if (marks.indexOf("true") >= 0 || reply.rows.some(function (r) { return r.hasAttribute("data-busy"); })) return true;
    if (reply.surface !== "code") {
      if (marks.indexOf("false") >= 0) return false;
      warn("streaming-mark", "a reply does not say whether it is being written");
      return null;
    }
    // In the Code tab the row says "false" between two API messages while the turn goes
    // on. There the end is the moment the turn gets its actions.
    var tails = reply.root ? all(TAIL, reply.root) : [];
    if (buttonsOf(reply).length || tails.some(function (t) { return !!t.querySelector(ACTIONS) && ownsTail(reply, t); })) return false;
    if (!last) return false; // another turn was drawn after it
    if (reply.newestDrawn !== true) return null;
    if (!tails.length) {
      warn("code-outlet", "a Code transcript without the outlet for its newest actions");
      return null;
    }
    // Actions that carry another turn's name: not this one's end, and no proof that it runs.
    return tails.some(function (t) { return !!t.querySelector(ACTIONS); }) ? null : true;
  }
  function drawnRows(root) { return all(ROW, root || document).filter(shown); }
  function newestReply(o) {
    var root = (o && o.root) || activeTranscript();
    var rows = drawnRows(root);
    if (!rows.length) return null;
    var toEnd = drawnToEnd(rows[rows.length - 1], root || rootOf(rows[rows.length - 1]));
    for (var i = rows.length - 1; i >= 0; i--) {
      var reply = replyAt(rows, i, root || rootOf(rows[i]), toEnd);
      if (!(o && o.finished) || reply.writing !== true) return reply;
      i = rows.indexOf(reply.rows[0]);
    }
    return null;
  }
  // The largest box around the node that holds rows of one reply only.
  function boxOf(row, root) {
    var box = row, key = keyOf(row);
    for (var n = row.parentElement; n && n !== root && n !== document.body; n = n.parentElement) {
      var foreign = all(ROW, n).some(function (r) { return r !== row && (key === null || keyOf(r) !== key); });
      if (foreign) break;
      box = n;
    }
    return box;
  }
  // The tail outlet holds the actions of one reply, moved there by a portal. Its
  // controls name their turn on their fiber chain; a named turn that is another one
  // refuses. With no name at all, upstream's rule applies: only the newest reply's
  // actions are moved.
  function ownsTail(reply, tail) {
    var names = [];
    all("button", tail).forEach(function (b) {
      // Where the current tree is known, a name that only a stale copy has does not count:
      // it can be the turn before.
      var c = chains(b), list = c.now || c.up;
      var t = matching(list, function (p) { return !!p.turn && typeof p.turn.key === "string"; }, OWNER_HOPS, [])[0];
      var m = matching(list, function (p) { return typeof p.messageUuid === "string"; }, OWNER_HOPS, [])[0];
      if (t) names.push(t.turn.key);
      if (m) names.push(m.messageUuid);
    });
    return names.length ? reply.key !== null && names.indexOf(reply.key) >= 0 : reply.newest;
  }
  function buttonsOf(reply) {
    var hits = [];
    function take(box, tail) {
      all(READ_ALOUD, box).forEach(function (b) { if (shown(b) && !!b.closest(TAIL) === tail) hits.push(b); });
    }
    for (var i = reply.rows.length - 1; i >= 0 && !hits.length; i--) take(reply.rows[i], false);
    if (!hits.length) take(boxOf(reply.el, reply.root), false);
    if (!hits.length && reply.root) {
      all(TAIL, reply.root).forEach(function (t) { if (t.querySelector(READ_ALOUD) && ownsTail(reply, t)) take(t, true); });
    }
    return hits;
  }
  // Upstream draws one control per reply. With two, nothing says which one is meant.
  function buttonOf(reply) {
    var hits = buttonsOf(reply);
    if (hits.length > 1) warn("read-aloud-two", "one reply has " + hits.length + " Read aloud controls");
    return hits.length === 1 ? hits[0] : null;
  }
  // The reply a node belongs to: its row, the box around that row, or the tail outlet.
  function replyOf(node) {
    if (!shown(node)) return null;
    var root = rootOf(node);
    var rows = drawnRows(root);
    if (!rows.length) return null;
    var toEnd = drawnToEnd(rows[rows.length - 1], root);
    var tail = node.closest(TAIL);
    if (tail) {
      for (var i = rows.length - 1; i >= 0; i--) {
        var r = replyAt(rows, i, root, toEnd);
        if (ownsTail(r, tail)) return r;
        i = rows.indexOf(r.rows[0]);
      }
      return null;
    }
    var row = node.closest(ROW);
    for (var n = node; !row && n && n !== root; n = n.parentElement) {
      var inside = all(ROW, n).filter(shown);
      if (!inside.length) continue;
      if (inside.some(function (x) { return keyOf(x) !== keyOf(inside[0]); }) || (keyOf(inside[0]) === null && inside.length > 1)) return null;
      row = inside[0];
    }
    return row ? replyAt(rows, rows.indexOf(row), root, toEnd) : null;
  }

  // --- Read aloud ---------------------------------------------------------------------------
  // What the control shows, without asking whether it may be pressed. "" = not drawn yet,
  // "unknown" = drawn, but what it shows cannot be told.
  var ENGLISH = { "Read aloud": "idle", "Pause": "playing", "Resume": "paused" };
  function drawnState(b) {
    if (!b.matches(CODE_BUTTON)) {
      var ds = b.getAttribute("data-state");
      if (ds === null || ds === "") return "";
      if (ds.indexOf("loading") === 0) return "loading";
      if (ds === "idle" || ds === "playing" || ds === "paused") return ds;
      warn("read-aloud-state", "unknown data-state " + ds);
      return "unknown";
    }
    if (b.hasAttribute("data-press-renders-now")) return "";
    // The Code tab's control has a translated label and no state. Its component gets the
    // label together with the icon ("Pause" while it plays), whatever the language.
    var label = (b.getAttribute("aria-label") || "").trim();
    var english = Object.prototype.hasOwnProperty.call(ENGLISH, label) ? ENGLISH[label] : "";
    var p = label && currentProps(b, function (q) {
      return typeof q.label === "string" && q.label.trim() === label && (typeof q.icon === "string" || typeof q.playing === "boolean");
    }, 12);
    if (p) {
      if (p.playing === true || p.icon === "Pause") return "playing";
      // The icon is the same for paused and idle.
      return english === "paused" ? "paused" : "idle";
    }
    warn("code-state", "no current component props behind the label; only the English labels are understood");
    return english || "unknown";
  }
  function info(b) {
    if (!isEl(b) || !b.isConnected || !b.matches(READ_ALOUD)) return { state: "unavailable", reason: "missing" };
    if (!shown(b) || getComputedStyle(b).visibility !== "visible") return { state: "unavailable", reason: "hidden" };
    if (b.disabled) return { state: "unavailable", reason: "disabled" };
    // Upstream refuses an idle press during a voice call; `disabled` stays false.
    if (b.getAttribute("aria-disabled") === "true") return { state: "unavailable", reason: "voice-call" };
    var s = drawnState(b);
    if (s === "unknown") return { state: "unavailable", reason: "unknown" };
    return s ? { state: s, reason: "" } : { state: "unavailable", reason: "not-drawn" };
  }
  function findButton(reply) {
    if (!reply || !reply.el || !reply.el.isConnected) return null;
    var now = replyOf(reply.el);
    return now && now.writing === false ? buttonOf(now) : null;
  }
  // A turn that ended in an error gets no Read aloud control (measured 2026-12-30).
  function endedInError(reply) {
    var p = currentProps(reply.el, function (q) { return !!q.turn && q.turn.key === reply.key; });
    return !!p && !!p.turn.end && p.turn.end.reason === "error";
  }
  function newestButton(o) {
    var reply = newestReply(o);
    if (!reply) return null;
    var button = reply.writing === false ? buttonOf(reply) : null;
    // One look later for all callers: a control comes a moment after its row.
    if (reply.writing === false && !button && !shared.recheck && !shared.warned["chat-kit read-aloud"]) {
      shared.recheck = setTimeout(function () {
        shared.recheck = 0;
        var r = newestReply({ finished: true });
        if (r && r.key === reply.key && r.writing === false && !buttonOf(r) && !endedInError(r)) {
          warn("read-aloud", "a finished reply has no Read aloud control (" + r.surface + ")");
        }
      }, RECHECK_MS);
    }
    return { reply: reply, button: button };
  }
  // A control that is playing or loading. Shown ones only, unless hidden: true: a chat
  // left behind another tab goes on playing. root: only in that transcript.
  function activeButton(o) {
    var hits = all(READ_ALOUD, o && o.root).filter(function (b) {
      if (!shown(b) && !(o && o.hidden)) return false;
      var s = drawnState(b);
      return s === "playing" || s === "loading";
    });
    return hits.filter(shown)[0] || hits[0] || null;
  }
  // The control in the Code tab's outlet, also while the reply it belongs to is scrolled
  // out of the page. newest: true = its own turn says that it is the latest one and over;
  // false = nothing says so, and the control must not be taken for the newest reply's.
  function tailControl(o) {
    var root = (o && o.root) || activeTranscript();
    if (!root) return null;
    var hits = [];
    all(TAIL, root).forEach(function (t) { hits = hits.concat(all(READ_ALOUD, t).filter(shown)); });
    if (hits.length !== 1) return null;
    var p = currentProps(hits[0], function (q) { return !!q.turn && typeof q.turn.key === "string"; });
    var c = p && p.turn.annotations && p.turn.annotations.code;
    return {
      button: hits[0], turnKey: p ? p.turn.key : null,
      newest: !!c && c.isTurnTail === true && (c.isLast === true || c.isLatestTurn === true)
    };
  }
  // manual: true is for a press the user asked for: it also clicks a control whose state
  // cannot be told, and the outlet's control of the newest reply while that one is not
  // drawn. Nothing else is let through by it. Pressing a reply that is not in the page is
  // allowed here and nowhere else: the user has just pressed the Read aloud key and hears at
  // once what it started. A feature that presses by itself has no such witness (that path
  // was removed in version 8), so it must never pass manual.
  function press(b, o) {
    var i = info(b), blind = i.reason === "unknown" && !!o && o.manual === true;
    function no(reason) { return { pressed: false, reason: reason, state: i.state }; }
    if (i.state !== "idle" && !blind) return no(i.reason || "not-idle");
    if (composer().voiceCall === true) return no("voice-call");
    var reply = replyOf(b);
    if (!reply && o && o.manual === true && b.closest(TAIL)) {
      var t = tailControl({ root: rootOf(b) });
      if (t && t.button === b && t.newest) reply = { writing: false };
    }
    if (!reply) return no("no-reply");
    if (reply.writing !== false) return no(reply.writing ? "writing" : "writing-unknown");
    b.click();
    return { pressed: true, reason: i.reason, state: i.state };
  }

  // --- the limit notice -----------------------------------------------------------------------
  // Upstream's notices carry a key of their own, whatever the language, but only in the
  // queue behind them, a context value high up in the tree; the drawn notice has text
  // only. null = the queue was not found; { id: null } = no such notice now. A new notice
  // has a new id.
  var noQueueUntil = 0, queue = null, queueAt = null;
  // The queue found before still counts while its fiber is in a tree and holds it.
  function queueStands() {
    return !!queue && !!topOf(queueAt) && [queueAt, queueAt.alternate].some(function (f) {
      return !!f && !!f.memoizedProps && f.memoizedProps.value === queue;
    });
  }
  function limitNotice() {
    var now = performance.now(), list = null;
    if (!queueStands()) {
      queue = queueAt = null;
      if (now < noQueueUntil) return null;
      queue = fiberFind(function (p, f) {
        var v = p.value;
        if (!v || typeof v !== "object" || typeof v.getToasts !== "function" || typeof v.subscribe !== "function") return null;
        queueAt = f;
        return v;
      });
    }
    try { list = queue && queue.getToasts(); } catch (e) {}
    if (!Array.isArray(list)) {
      // A walk that finds nothing visits the whole tree: not again for a while.
      queue = queueAt = null;
      noQueueUntil = now + 10000;
      warn("notice-queue", "upstream's notice queue was not found");
      return null;
    }
    var hit = list.filter(function (t) { return !!t && t.uniqueKey === LIMIT_KEY; }).pop();
    return { id: hit ? String(hit.id) : null };
  }

  // --- composer -------------------------------------------------------------------------------
  // Each fact is true, false, or null when nothing in the page could tell. A call and a
  // dictation concern the whole document and go on behind another tab, so a true is taken
  // from anywhere. root: whose composer to read busy (and the falses) from; without it the
  // active transcript's.
  function composer(o) {
    var list = shownTranscripts();
    var root = (o && o.root) || activeTranscript();
    var box = root && list.indexOf(root) >= 0 ? paneOf(root, list) : (o && o.root) || document;
    var boxes = all(COMPOSER, box).filter(function (c) { return shown(c) && !c.closest(SIDE_CHAT); });
    var holders = all(HOLDER), near = all(HOLDER, box).some(shown);
    var known = boxes.length > 0 || near;
    if (!known && !(o && o.root) && routeKind() !== "other" && document.readyState === "complete" && all(ROW).some(shown)) {
      warn("composer", "no composer beside a visible reply");
    }
    var buttons = all(READ_ALOUD).filter(shown);
    var call = holders.some(function (h) { return h.hasAttribute("data-voice-call"); }) ||
      buttons.some(function (b) { return b.getAttribute("aria-disabled") === "true"; });
    var noCall = !call && (near || buttons.some(function (b) { return drawnState(b) === "idle"; }));
    var dictating = holders.some(function (h) { return h.hasAttribute("data-dictating"); }) || all(DICTATION).length > 0;
    return {
      known: known,
      voiceCall: call ? true : noCall ? false : null,
      dictating: dictating ? true : known ? false : null,
      busy: boxes.length ? boxes.some(function (c) { return c.hasAttribute("data-busy"); }) : null
    };
  }

  // --- transcript rows --------------------------------------------------------------------------
  // Upstream's own row API of the visible transcript: { items, scrollToIndex,
  // getHighlightElements }. It is made anew on every render and its indexes shift when
  // older messages load, so it is looked up on every call and never kept.
  function isRowApi(a) {
    return !!a && typeof a === "object" && Array.isArray(a.items) && typeof a.scrollToIndex === "function" &&
      typeof a.getHighlightElements === "function" && (!a.items.length || !!(a.items[0] && a.items[0].chain));
  }
  // { scope, active } of a row; scope is the feed, for index -1 as well.
  function placesOf(api, i) {
    try { return api.getHighlightElements(i) || {}; } catch (e) { return {}; }
  }
  function rowApi() {
    var root = activeTranscript();
    if (!root) return null;
    var api = fiberFind(function (p) {
      if (!isRowApi(p.api)) return null;
      var scope = placesOf(p.api, -1).scope;
      return isEl(scope) && (root.contains(scope) || scope.contains(root)) ? p.api : null;
    });
    if (!api) warn("row-api", "no row API behind the visible transcript");
    return api;
  }
  function indexIn(items, id) {
    var want = String(id || "").toLowerCase();
    if (!want) return -1;
    for (var i = 0; i < items.length; i++) {
      if (idsOf(items[i]).some(function (x) { return x.toLowerCase() === want; })) return i;
    }
    return -1;
  }
  function idsOf(item) {
    var c = (item && item.chain) || {};
    return (Array.isArray(c.messageUuids) ? c.messageUuids : [c.firstMessageUuid]).filter(function (x) { return !!x; }).map(String);
  }
  // Another agent's or person's message handed into the chat has sender "human" as well.
  function senderOf(item) {
    var m = (item && item.lastMessage) || {};
    if (m.sender === "assistant") return "assistant";
    return m.sender === "human" && !(m.metadata && m.metadata.received_message) ? "human" : null;
  }
  var rows = Object.freeze({
    // For one synchronous action: every loaded row, in order.
    list: function () {
      var a = rowApi();
      return a ? a.items.map(function (item, i) {
        return { ids: idsOf(item), sender: senderOf(item), el: placesOf(a, i).active || null };
      }) : null;
    },
    // The index in list() of the row the reader is at: the first one whose bottom is below
    // the scroller's top plus its scroll-padding-top, where scrollTo puts a row.
    top: function () {
      var a = rowApi(), scope = a && placesOf(a, -1).scope;
      var scroller = scope && scope.closest("[data-autoscroll-container]");
      if (!scroller) return null;
      // One pixel for the rounding of a row that ends exactly there.
      var line = scroller.getBoundingClientRect().top + (parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0) + 1;
      var hit = all("[data-rs-index]", scope).filter(function (r) {
        return r.closest('[role="feed"],[data-message-feed]') === scope && r.getBoundingClientRect().bottom > line;
      })[0];
      var i = hit ? Number(hit.getAttribute("data-rs-index")) : NaN;
      return i >= 0 && i < a.items.length ? i : null;
    },
    scrollTo: function (id, o) {
      var a = rowApi();
      if (!a) return { ok: false, reason: "no-rows" };
      var i = indexIn(a.items, id);
      if (i < 0) return { ok: false, reason: "not-loaded" };
      try { a.scrollToIndex(i, { align: (o && o.align) || "start" }); }
      catch (e) { warn("row-scroll", "scrollToIndex failed: " + errText(e)); return { ok: false, reason: "failed" }; }
      return { ok: true, reason: "" };
    }
  });

  // --- the chat's data ------------------------------------------------------------------------------
  // The request the page itself makes when it loads a chat; read only. Always
  // resolves: { ok: true, tree } or { ok: false, reason, status, message }.
  function fetchTree(id) {
    function no(reason, status, message) { return { ok: false, reason: reason, status: status, message: message }; }
    if (!UUID.test(String(id))) return Promise.resolve(no("bad-id", 0, "This is not a chat."));
    var m = /(?:^|;\s*)lastActiveOrg=([^;]+)/.exec(document.cookie || "");
    var org = "";
    try { org = m ? decodeURIComponent(m[1]) : ""; } catch (e) {}
    if (!UUID.test(org)) {
      warn("org-cookie", "no lastActiveOrg cookie");
      return Promise.resolve(no("no-org", 0, "No signed-in claude.ai organization in this window."));
    }
    var url = "/api/organizations/" + org + "/chat_conversations/" + id +
      "?tree=True&rendering_mode=messages&render_all_tools=true&consistency=strong";
    var stop = new AbortController(), timer = 0, late = false;
    var wait = new Promise(function (resolve) {
      timer = setTimeout(function () {
        late = true;
        stop.abort();
        resolve(no("timeout", 0, "claude.ai did not send this chat within a minute."));
      }, FETCH_MS);
    });
    var UNKNOWN = "claude.ai sent this chat in an unknown form.", GONE = "claude.ai could not be reached.";
    var work = Promise.resolve().then(function () {
      return window.fetch(url, { credentials: "same-origin", signal: stop.signal });
    }).then(function (r) {
      if (r.status === 413) return no("too-large", 413, "claude.ai refuses to send this chat in one piece because it is too large.");
      if (r.status !== 200) return no("http", r.status, "claude.ai answered with HTTP " + r.status + ".");
      return r.json().then(function (tree) {
        if (tree && Array.isArray(tree.chat_messages)) return { ok: true, tree: tree };
        warn("tree-shape", "the answer has no chat_messages");
        return no("bad-answer", 200, UNKNOWN);
      }, function (e) {
        // Not JSON, or a connection that broke while the body came in.
        return e && e.name === "SyntaxError" ? no("bad-answer", 200, UNKNOWN) : no("network", 200, GONE);
      });
    }, function () { return no("network", 0, GONE); }).catch(function () { return no("bad-answer", 0, UNKNOWN); });
    return Promise.race([work, wait]).then(function (answer) {
      if (!late) clearTimeout(timer);
      return answer;
    });
  }

  // --- notice ------------------------------------------------------------------------------------------
  // One short line at the lower right, plain text; a new one replaces the old one.
  function notice(text, o) {
    if (!document.body) return false;
    var box = document.querySelector("[data-cdb-chat-notice]");
    if (!box) {
      box = document.createElement("div");
      box.setAttribute("data-cdb-chat-notice", "");
      box.setAttribute("role", "status");
      box.style.cssText = "position:fixed;right:22px;bottom:22px;z-index:2147483647;max-width:min(360px,80vw);" +
        "padding:9px 14px;border-radius:10px;font-size:12px;line-height:1.4;pointer-events:none;" +
        "box-shadow:0 8px 24px rgba(0,0,0,.22);background:var(--cds-surface-popover,#18181c);" +
        "color:var(--cds-text-primary,#f4f4f6);border:1px solid var(--cds-border,#55555e)";
      document.body.appendChild(box);
    }
    box.style.borderColor = o && o.error ? "#e5484d" : "var(--cds-border,#55555e)";
    box.textContent = String(text);
    clearTimeout(shared.noticeTimer);
    shared.noticeTimer = setTimeout(function () { box.remove(); }, (o && o.ms) || 2400);
    return true;
  }

  // --- the "Extra" mark --------------------------------------------------------------------------------
  // The rainbow star that marks what this project adds to a page of Anthropic's, as in
  // js/quick_write_settings_icon_main.js. Styled on the element, so no stylesheet is needed.
  function mark(o) {
    var ink = "var(--cds-text-primary,CanvasText)";
    var ramp = ["#f2707a", "#f0a463", "#e8d765", "#62c987", "#63a9ee", "#a982e6", "#f2707a"].map(function (c) {
      return "color-mix(in srgb," + c + " 78%," + ink + ")";
    }).join(",");
    var size = (o && o.size) || ".75rem";
    var el = document.createElement("span");
    el.setAttribute("data-cdb-mark", "");
    el.style.cssText = "display:inline-block;flex:none;width:" + size + ";height:" + size + ";background:linear-gradient(90deg," + ramp + ");" +
      "clip-path:polygon(50% 0,63% 37%,100% 50%,63% 63%,50% 100%,37% 63%,0 50%,37% 37%)";
    if (o && o.tip) {
      el.title = String(o.tip);
      el.setAttribute("role", "img");
      el.setAttribute("aria-label", String(o.tip));
    } else el.setAttribute("aria-hidden", "true");
    return el;
  }

  var kit = {
    version: VERSION,
    define: define, defined: defined, apply: apply, changed: changed, command: command,
    warner: warner, noter: noter, notice: notice, mark: mark,
    routeKind: routeKind, chatId: chatId, shown: shown,
    fiberProps: fiberProps, fiberFind: fiberFind,
    transcript: activeTranscript, transcripts: transcripts, newestReply: newestReply, replyOf: replyOf,
    readAloud: Object.freeze({
      find: findButton, newest: newestButton, active: activeButton,
      state: function (b) { return info(b).state; }, info: info, press: press,
      limitNotice: limitNotice, tail: tailControl
    }),
    composer: composer, rows: rows, fetchTree: fetchTree, sel: SEL
  };
  window.__cdbChat = Object.freeze(kit);
})();
