/*
 * auto_read_aloud_page.js - page half of "Read replies aloud" (issue #351). It
 * tells the rules in js/auto_read_aloud_rules.js what the page shows and does what
 * they answer; WHEN a reply is read is decided there and only there. The patch puts
 * the rules in front of this file, so createAutoReadRules is a local name here.
 *
 * Every lookup goes through the shared helper window.__cdbChat (the `kit`,
 * js/chat_page_kit_page.js). This file itself reads the stop buttons, the status
 * announcer, and the React props of the newest reply and of the announcer; where
 * each was measured is in baseline/AUTO_READ_ANCHORS.md.
 *
 * A fact is sent only when it was really read. React keeps two copies of all props
 * and either can sit on the DOM node, so props count only when the kit found them in
 * the current tree. Everything else goes out as unknown, and the rules stay silent.
 *
 * No polling and no requestAnimationFrame (a hidden window gets none). A relevant
 * mutation is looked at inside the observer's own microtask, which a hidden window
 * does not throttle; further ones within GAP_MS share one later look.
 *
 * Log: "[cdb-auto-read] <reason>: ..." once per page and reason. A warning
 * (claude.ai-web.log) means that something was not as measured and a reply was not read
 * for it; what happens in normal use (a stopped reply, a dictation, the start) goes to
 * claude-patches.log only. A fact that is missing while nothing is being written is
 * counted, not logged: pages and sessions are built in steps. The counts and the last
 * decisions come from the command "status". No chat text and no ids.
 *
 * ES5 only, ASCII only.
 */
(function () {
  "use strict";
  var ID = "auto-read";
  // What the helper looks for as well is defined there.
  var SEL = window.__cdbChat.sel;
  var ROW = SEL.row, CONTROL = SEL.readAloud, TAIL = SEL.tail, ANNOUNCER = SEL.announcer;
  var STOP = '[data-testid="chat-input-stop"],[data-testid="code-prompt-stop"],' +
    '[data-testid="code-prompt-stop-nested"]'; // what this one stops was not measured: a press counts
  var COMPOSER = SEL.composer, SIDE_CHAT = SEL.sideChat;
  var LIVE = ROW + '[data-is-streaming="true"]';
  // The composer's session, absent on a session that has not been created yet (Code only).
  var SESSION = "data-session-id", SESSION_ID = /^(?:local|session|cse)_/;
  var CHAT_COMPOSER = SEL.holder; // Code composers have none
  // What changes a fact when it is added or removed.
  var PARTS = [ROW, CONTROL, ANNOUNCER, COMPOSER, SEL.transcript, SEL.holder, SEL.dictation].join(",");
  // Attribute -> the elements on which it is a fact; "" = on any.
  var ATTRS = {
    "data-is-streaming": "", "data-turn-key": "", "data-dictating": "", "data-voice-call": "",
    "data-busy": ROW + "," + COMPOSER,
    "data-state": CONTROL, "aria-label": CONTROL, "aria-disabled": CONTROL, "disabled": CONTROL,
    "data-press-renders-now": CONTROL,
    // Shows and hides the action bar of a classic chat. Looked at only while a decision waits.
    "class": null
  };

  // At most one look per this time, except for a user's input and an answered claim. Short
  // while the window is hidden: timers are late there, by 1 s and more.
  var GAP_MS = 100, HIDDEN_GAP_MS = 20;
  // Nobody has looked at a Cowork reply yet: how it ends and how a stopped one looks is not
  // known, so none is read. true = treat it like a chat.
  var COWORK_MEASURED = false;
  var WAKE_LATE_MS = 50;   // a timer may fire a moment early; the rules want the time to be over
  // How long a stop press waits for the pane it belongs to. One that names its session can
  // silence no other pane, so it may wait for a session whose rows come late.
  var INPUT_MS = 5000, NAMED_INPUT_MS = 60000;
  var ROUTE_MS = 500;      // the address runs about 0.3 s ahead of the rows
  var HOLD_MS = 60000;     // how long a reply stays claimed for other windows
  var ANSWER_MS = 10000;   // how long the answer to a claim is kept for the rules
  var ASK_MS = 1000;       // how often a status that was not found is searched for again
  // When to look for a limit notice after a press of ours, and at no other time: one search
  // can walk the page's whole React tree. The first look also checks that it plays.
  var LIMIT_LOOKS = [1200, 4000];
  var KEEP = 20;           // decisions kept for "status"
  var MAX_NAMES = 40;      // different reasons counted; the rest is "more"
  var PAUSED = "Read replies aloud is paused: Anthropic's Read Aloud limit was reached. Switch it off and on to try again.";

  // The last limit notice seen in this document. Outlives off and on, so that a notice
  // still on screen does not pause a fresh start.
  var seenLimit = null;
  var run = null; // the running feature; a late callback of an older one is told by identity

  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function closest(node, sel) { return node && node.nodeType === 1 ? node.closest(sel) : null; }

  function start(kit) {
    var warn = kit.warner(ID);
    var note = kit.noter(ID); // for what happens in normal use: claude-patches.log only, once per page
    var rules = createAutoReadRules();
    var me = run = {};
    var timers = {};          // every timer that is under way, for stop
    var trailing = 0, routeTimer = 0;
    var lookedAt = -Infinity;
    var waits = {};           // key -> timer of a decision that is pending
    var claims = {};          // key -> answer
    var locks = {};           // key -> release
    var inputs = [];          // { type, session, root, told, at }: presses still to be told
    var roots = {};           // view id -> transcript, as of the last look
    var kinds = {}, kindsBefore = {}; // view id -> surface, of this look and the one before
    var rowsNow = {};         // view id -> row facts of the last look
    var quiet = {};           // view id -> { turn, p, at }: what silentStatus found for that turn
    var working = false, sawRow = false; // for the canary: a status says "responding"; a row was there
    var limitDue = false;     // this look also searches for a limit notice
    var playing = null;       // our last press until it is known to play: { view, turnKey, entry }
    var counts = { looks: 0, pressed: 0, spoken: 0, silent: {}, refused: {}, unknown: {} };
    var last = [];

    // --- small things --------------------------------------------------------------
    function later(ms, fn) {
      var t = setTimeout(function () { delete timers[t]; fn(); }, ms);
      timers[t] = true;
      return t;
    }
    function cancel(t) { clearTimeout(t); delete timers[t]; }
    // Counts, and answers the name it was counted under.
    function add(box, name) {
      if (!box[name] && Object.keys(box).length >= MAX_NAMES) name = "more";
      box[name] = (box[name] || 0) + 1;
      return name;
    }
    function kindOf(view) { return kinds[view] || kindsBefore[view] || ""; }
    function decided(what, why, view) {
      var entry = { at: new Date().toISOString(), what: what, why: why, where: kindOf(view) };
      last.push(entry);
      if (last.length > KEEP) last.shift();
      return entry;
    }
    // A fact that could not be read. It is a warning only when a reply is being written there
    // (loud), or when a reply was not read in the end: the line about that names the facts.
    var LACKS = {
      turn: "its turn could not be read", announcer: "its status could not be read",
      "announcer-session": "a status names another session", pane: "its pane names no session or chat",
      newest: "nothing marks the end of the transcript"
    };
    var lacking = {};         // what was unknown at the last look
    function unknown(what, loud) {
      add(counts.unknown, what);
      if (LACKS[what]) lacking[what] = true;
      if (loud) warn("unknown-" + what, "a reply is being written, but " + LACKS[what]);
    }
    function lacks() {
      var list = Object.keys(lacking).map(function (k) { return LACKS[k]; });
      return list.length ? ": " + list.join(", ") : "";
    }
    // The page did not show what it was measured to show.
    function odd(why) { return /^timeout:|^bad-|:other$|:unknown$/.test(why) || why === "more"; }
    // Reasons of the page are fixed words. Anything else must not reach the log.
    function word(value) { return typeof value === "string" && /^[a-z_]{1,32}$/.test(value) ? value : "other"; }

    // --- facts ----------------------------------------------------------------------
    // Props of the current tree, or null when there are none or only a stale copy has them.
    function current(node, test) {
      var hit = kit.fiberProps(node, test, 40, { detail: true })[0];
      return hit && hit.current ? hit.props : null;
    }
    function hasTurn(p) { return !!p.turn && typeof p.turn.key === "string"; }
    function hasStatus(p) { return typeof p.isStreaming === "boolean" && "userStopped" in p; }
    function namesSession(p) { return typeof p.isStreaming === "boolean" && typeof p.sessionId === "string"; }

    // The Code tab takes rows far from the view out of the page, so the last one drawn can be
    // an old reply. The kit answers true only when it can tell that it is not.
    function isNewest(reply) { return reply.newest === true; }

    function rowFacts(reply) {
      var row = { turnKey: reply.key, streaming: null, busy: false, status: undefined, stopReason: undefined, end: undefined };
      reply.rows.forEach(function (r) {
        var s = r.getAttribute("data-is-streaming");
        if (s === "true" || row.streaming === null) row.streaming = s;
        if (r.hasAttribute("data-busy")) row.busy = true;
      });
      // null is a statement too (no such attribute), so "cannot be told" is undefined.
      if (reply.writing === null && row.streaming !== "true") row.streaming = undefined;
      var p = current(reply.el, hasTurn), turn = p && p.turn;
      if (!turn || turn.key !== reply.key) {
        unknown("turn", row.streaming === "true");
        return row;
      }
      var chat = turn.annotations && turn.annotations.chat;
      row.status = turn.status;
      row.stopReason = chat && chat.stopReason ? word(chat.stopReason) : null;
      row.end = turn.end ? (turn.end.reason ? word(turn.end.reason) : "unknown") : null;
      return row;
    }

    function buttonFacts(hit, surface) {
      var b = hit.button;
      return !b || (surface === "code" && !b.closest(TAIL)) ? null : controlFacts(b, hit.reply.key);
    }
    function controlFacts(b, turnKey) {
      var i = kit.readAloud.info(b), refused = i.reason === "voice-call" || i.reason === "disabled";
      return {
        turnKey: turnKey,
        state: refused ? "idle" : i.state === "unavailable" ? null : i.state,
        disabled: refused,
        visible: i.reason !== "hidden"
      };
    }

    // A name that no pane carries: another form of this pane's own name, or a session without
    // a transcript so far. With one composer at most in the pane's box it can be its own; with
    // more, the box reaches around somebody else's.
    function oneComposer(t) {
      return all(COMPOSER).filter(function (c) { return kit.shown(c) && t.pane.contains(c) && !c.closest(SIDE_CHAT); }).length < 2;
    }

    // An inactive Code pane draws no status element, but its component goes on working and
    // hands the finished element, with isStreaming and userStopped, to one that drops it
    // (static, cf74bc599; values measured in the app, 2026-12-30). null = not found. The search walks the
    // page's React tree, see announcerFacts for when it is worth it.
    function silentStatus(t) {
      return kit.fiberFind(function (p, f) {
        if (p.speaks !== false || p.sessionId !== t.id || typeof p.isStreaming !== "boolean") return null;
        var inner = f && f.child && f.child.memoizedProps, el = inner && inner.children;
        return el && el.props && hasStatus(el.props) ? el.props : null;
      });
    }

    // The announcers on screen with the pane each belongs to: the session its component
    // names; the pane it sits in when it names none. pane null = cannot be told. What one
    // with a name that no pane carries says is nobody's here.
    function announcers(panes) {
      var list = [];
      all(ANNOUNCER).forEach(function (a) {
        if (!kit.shown(a) || a.closest(SIDE_CHAT)) return;
        watch(a);
        var p = current(a, namesSession), named = p && p.sessionId;
        var hit = panes.filter(function (t) { return named ? t.id === named : t.pane.contains(a); })[0];
        if (named && !hit) unknown("announcer-session"); // also while a session opens: the status comes before the transcript
        else list.push({ el: a, pane: hit || null });
      });
      return list;
    }
    // A stopped Code turn looks like a normal end in every other fact (measured in
    // the desktop app 20.3155.2, 2026-12-30), so a reply that could be pressed now goes out with a status that
    // was read, or with an unknown one. null = nothing to press, and this pane draws none.
    function announcerFacts(t, list, row, button) {
      var own = list.filter(function (a) { return a.pane === t; });
      var p = own.length === 1 ? current(own[0].el, hasStatus) : null;
      if (p) return { isStreaming: p.isStreaming, userStopped: p.userStopped };
      if (!own.length && list.every(function (a) { return a.pane; })) {
        if (!row || !button || row.streaming === "true" || row.busy) { delete quiet[t.id]; return null; }
        // Asked once for a turn that was over before, and anew at each look while a decision
        // about it waits (without an answer: once a second).
        var known = quiet[t.id], now = performance.now(), waiting = !!waits[t.id + " " + row.turnKey];
        if (!known || known.turn !== row.turnKey || (known.p ? waiting || known.p.isStreaming : waiting && now - known.at >= ASK_MS)) {
          known = quiet[t.id] = { turn: row.turnKey, p: silentStatus(t), at: now };
        }
        if (known.p) return { isStreaming: known.p.isStreaming, userStopped: known.p.userStopped };
      }
      unknown("announcer");
      return { isStreaming: null, userStopped: null };
    }

    // A call and a dictation concern the whole document: true from any pane, false only
    // when some pane could tell, else unknown.
    function merge(values) { return values.indexOf(true) >= 0 ? true : values.indexOf(false) >= 0 ? false : null; }

    // The limit notice, as the answer to a press of ours. A notice is reported once.
    function limitReached() {
      if (!limitDue) return false;
      limitDue = false;
      var n = kit.readAloud.limitNotice();
      if (!n || n.id === null || n.id === seenLimit) return false;
      seenLimit = n.id;
      return true;
    }

    // Did our last press start the player? Seen at any look, asked at the first one of
    // LIMIT_LOOKS. A control that is gone or cannot be read says nothing.
    function checkPlayback(views) {
      var v = playing && views.filter(function (x) { return x.id === playing.view; })[0];
      var b = v && v.button && v.button.turnKey === playing.turnKey ? v.button : null;
      if (b && b.state && b.state !== "idle") {
        counts.spoken++;
        playing.entry.what = "spoken";
        playing = null;
      } else if (b && b.state === "idle" && playing.due) {
        add(counts.refused, "no-playback");
        playing.entry.why = "no-playback";
        warn("no-playback", "the Read aloud control was pressed and did not start");
        playing = null;
      }
    }

    // Hands the presses to their views. One with a session waits for that session; the pane
    // around it hears of it too while it can be the same one (see input). One without a session
    // and without a pane (a session that is being created) goes to every view that shows up in
    // time: a reply too few is better than a stopped one.
    function handOver(now, views, rootsOf) {
      inputs = inputs.filter(function (i) {
        if (now - i.at > (i.session ? NAMED_INPUT_MS : INPUT_MS)) {
          if (!Object.keys(i.told).length) unknown("press"); // normal for an Escape on an empty page
          return false;
        }
        var open = !i.session && (!i.root || !i.root.isConnected), done = false;
        views.forEach(function (v) {
          var named = !!i.session && v.id === i.session, around = !!i.root && rootsOf[v.id].indexOf(i.root) >= 0;
          if (i.told[v.id] || !(open || named || around)) return;
          i.told[v.id] = v[i.type] = true;
          // The pane around it may be the wrong one: the named one is still to come.
          if (named || (around && !i.session)) done = true;
        });
        return !done;
      });
    }

    // Without rows or transcripts there is no reply to say anything about, so their loss would
    // be silent. Two signs that a page with replies shows none: a drawn Read aloud control, and
    // a status that went from "responding" to a good end without one row in between (a turn
    // that was stopped or failed before its first row is normal). An empty chat has neither.
    function canary(panes) {
      var route = kit.routeKind(), rows = all(ROW).some(kit.shown);
      if (route !== "chat" && route !== "code") { working = false; return; }
      var said = all(ANNOUNCER).filter(function (a) { return kit.shown(a) && !a.closest(SIDE_CHAT); }).map(function (a) { return current(a, hasStatus); });
      var on = said.some(function (p) { return !!p && p.isStreaming; });
      sawRow = rows || (working && sawRow);
      var ended = working && !on && said.length > 0 && said.every(function (p) { return !!p && !p.userStopped && !p.replyFailed; });
      working = on;
      if ((!rows || !panes.length) && all(CONTROL).some(kit.shown)) warn("no-reply-found", "a Read aloud button is on the page, but no reply around it is found; nothing is read");
      else if (ended && !sawRow) warn("no-reply-found", "a reply has ended, but none is found on the page; nothing is read");
    }

    function supported(t) { return t.surface !== "other" && (t.surface !== "cowork" || COWORK_MEASURED); }

    function observation(now) {
      var panes = kit.transcripts(), said = announcers(panes), calls = [], dictations = [], views = [], rootsOf = {};
      roots = {};
      rowsNow = {};
      kindsBefore = kinds;
      kinds = {};
      panes.forEach(function (t) {
        var c = kit.composer({ root: t.root });
        calls.push(c.voiceCall);
        dictations.push(c.dictating);
        if (!supported(t)) {
          if (t.surface === "cowork") {
            add(counts.unknown, "cowork-not-measured");
            note("cowork-not-measured", "replies in Cowork are not read yet");
          }
          return;
        }
        if (!t.id) {
          // A new session has no id for about a second, and no reply on screen by then.
          var first = kit.newestReply({ root: t.root });
          unknown("pane", !!first && first.rows.some(function (r) { return r.matches(LIVE); }));
          return;
        }
        // One session drawn twice is one view: the first.
        if (rootsOf[t.id]) { rootsOf[t.id].push(t.root); return; }
        var n = kit.readAloud.newest({ root: t.root }), code = t.surface === "code";
        if (n && n.reply.newestDrawn === null) unknown("newest", n.reply.rows.some(function (r) { return r.matches(LIVE); }));
        if (n && !isNewest(n.reply)) n = null;
        var row = n ? rowFacts(n.reply) : null, button = n ? buttonFacts(n, t.surface) : null;
        rootsOf[t.id] = [t.root];
        roots[t.id] = t.root;
        rowsNow[t.id] = row;
        kinds[t.id] = t.surface;
        views.push({
          kind: t.surface, id: t.id,
          row: row, button: button,
          announcer: code ? announcerFacts(t, said, row, button) : null,
          composerBusy: code ? c.busy : null,
          stopPressed: false, escape: false
        });
      });
      Object.keys(quiet).forEach(function (id) { if (!rootsOf[id]) delete quiet[id]; });
      canary(panes);
      handOver(now, views, rootsOf);
      checkPlayback(views);
      return {
        now: now, enabled: true, voiceCall: merge(calls), dictation: merge(dictations),
        limitNotice: limitReached(), claims: claims, views: views
      };
    }

    // --- looking --------------------------------------------------------------------
    function look() {
      if (run !== me) return;
      cancel(trailing);
      trailing = 0;
      counts.looks++;
      lacking = {};
      try {
        act(rules.observe(observation(performance.now())));
      } catch (e) {
        // The picture that failed may have held a stop press: give up what is pending.
        warn("error", String((e && e.message) || e));
        act(rules.observe(null));
      }
      lookedAt = performance.now();
    }
    function soon() {
      if (run !== me) return;
      var left = lookedAt + (document.hidden ? HIDDEN_GAP_MS : GAP_MS) - performance.now();
      if (left <= 0) look();
      else if (!trailing) trailing = later(left, look);
    }

    // --- actions --------------------------------------------------------------------
    function settled(key) {
      if (waits[key]) cancel(waits[key]);
      delete waits[key];
      delete claims[key];
    }
    function act(actions) {
      actions.forEach(function (a) {
        if (a.type === "claim") claim(a.key);
        else if (a.type === "speak") { settled(a.key); speak(a); }
        else if (a.type === "wake") wake(a);
        else if (a.type === "pause") {
          decided("paused", a.why, null);
          note("limit", "Anthropic's Read Aloud limit was reached; paused");
          kit.notice(PAUSED, { ms: 8000 });
        } else if (a.type === "log") {
          settled(a.key);
          // A Code turn that ends in an error goes on under another key (measured 2026-12-30),
          // so the rules lose sight of the reply. The newest row says how it ended.
          var why = a.why, row = why === "out-of-sight" ? rowsNow[a.view] : null;
          if (row && row.end) why = "end:" + row.end;
          var name = add(counts.silent, why);
          decided("silent", why, a.view);
          var where = kindOf(a.view);
          (odd(name) ? warn : note)(name, "a reply was not read" + (where ? " (" + where + ")" : "") + (odd(name) ? lacks() : ""));
        }
      });
    }

    function wake(a) {
      if (waits[a.key]) cancel(waits[a.key]);
      waits[a.key] = later(Math.max(0, a.at - performance.now()) + WAKE_LATE_MS, function () {
        delete waits[a.key];
        look();
      });
    }

    // Several windows can show the same chat: whoever gets the lock reads the reply.
    function claim(key) {
      function answer(yes) {
        claims[key] = yes;
        later(ANSWER_MS, function () { delete claims[key]; });
        Promise.resolve().then(look); // after the loop over the rules' actions; no timer, see GAP_MS
      }
      function without(why) {
        warn("locks", "replies open in two windows may be read twice: " + why);
        answer(true);
      }
      if (locks[key]) return answer(true);
      if (!navigator.locks || typeof navigator.locks.request !== "function") return without("no Web Locks");
      try {
        navigator.locks.request("cdb-auto-read:" + key, { ifAvailable: true }, function (lock) {
          if (run !== me) return undefined;
          if (!lock) { answer(false); return undefined; }
          return new Promise(function (release) {
            locks[key] = release;
            later(HOLD_MS, function () { delete locks[key]; release(); });
            answer(true);
          });
        }).then(null, function (e) { if (run === me) without(String((e && e.name) || e)); });
      } catch (e) { without(String((e && e.name) || e)); }
    }

    // Presses the control of that turn as it is now, or nothing.
    function speak(a) {
      var root = roots[a.view], reply = root ? kit.newestReply({ root: root }) : null, why = "";
      var b = !!reply && isNewest(reply) && reply.key === a.turnKey ? kit.readAloud.find(reply) : null;
      if (!b || (reply.surface === "code" && !b.closest(TAIL))) why = "no-control";
      else if (kit.composer({ root: root }).dictating !== false) why = "dictation";
      else {
        var done = kit.readAloud.press(b);
        if (!done.pressed) why = done.reason;
      }
      if (why) {
        add(counts.refused, why);
        decided("refused", why, a.view);
        // These four can come true between the look and the press.
        (/^(voice-call|dictation|not-idle|writing)$/.test(why) ? note : warn)("press-" + why, "the Read aloud control was not pressed");
        return;
      }
      counts.pressed++;
      var mine = playing = { view: a.view, turnKey: a.turnKey, entry: decided("pressed", "", a.view), due: false };
      LIMIT_LOOKS.forEach(function (ms) { later(ms, function () { limitDue = mine.due = true; look(); }); });
    }

    // --- triggers -------------------------------------------------------------------
    function holds(nodes) {
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        if (n.nodeType === 1 && (n.matches(PARTS) || n.querySelector(PARTS))) return true;
      }
      return false;
    }
    function matters(r) {
      if (r.type === "characterData") return true; // only announcers are watched for it
      if (r.type === "childList") return holds(r.addedNodes) || holds(r.removedNodes) || !!closest(r.target, ANNOUNCER);
      var on = ATTRS[r.attributeName];
      return on === "" || (!!on && r.target.matches(on));
    }
    // A reply begins: a row turns "true" or comes with it. Its whole writing can fall between
    // two looks, and a reply never seen being written is not read, so this one is not put off.
    function begins(r) {
      if (r.type === "attributes") return r.attributeName === "data-is-streaming" && r.oldValue !== "true" && r.target.matches(LIVE);
      return r.type === "childList" && Array.prototype.some.call(r.addedNodes, function (n) {
        return n.nodeType === 1 && (n.matches(LIVE) || !!n.querySelector(LIVE));
      });
    }
    var observer = new MutationObserver(function (records) {
      // A row that begins also matters, so the usual unrelated change is searched once.
      var known = records.some(matters);
      if (known && records.some(begins)) look();
      // While a decision waits, the fact it waits for can come with any change.
      else if (known || Object.keys(waits).length) soon();
    });
    // The announcer's text changes with its props, and in place.
    function watch(announcer) { observer.observe(announcer, { characterData: true, childList: true, subtree: true }); }

    function input(type, node) {
      var i = { type: type, session: "", root: null, told: {}, at: performance.now() };
      var named = node.closest("[" + SESSION + "]"), id = named ? named.getAttribute(SESSION) || "" : "";
      if (SESSION_ID.test(id)) i.session = id;
      // The pane around it counts only while it holds no other composer: the box of a lone
      // transcript reaches around panes that have none yet. It is asked for a name that no
      // pane carries, and for a chat's composer, which names nobody. A Code composer without a
      // name belongs to a session that is being created, so to none of the panes.
      // Whatever fails here, the press must not get lost.
      try {
        var panes = kit.transcripts();
        var box = panes.filter(function (t) { return t.pane.contains(node) && oneComposer(t); })[0];
        if (i.session) {
          if (box && !panes.some(function (t) { return t.id === i.session; })) i.root = box.root;
        } else if (box && box.surface !== "code" && closest(node, CHAT_COMPOSER)) {
          if (!supported(box)) return;
          i.root = box.root;
        }
      } catch (e) {}
      inputs.push(i);
      look();
    }
    function onClick(e) {
      var b = e.isTrusted ? closest(e.target, STOP) : null;
      if (b && !b.closest(SIDE_CHAT)) input("stopPressed", b);
    }
    function onKey(e) {
      var box = e.isTrusted && e.key === "Escape" ? closest(e.target, COMPOSER) : null;
      if (box && !box.closest(SIDE_CHAT)) input("escape", box);
    }
    function onRoute() {
      cancel(routeTimer);
      routeTimer = later(ROUTE_MS, look);
      Promise.resolve().then(soon); // not in the middle of the page's own call
    }
    // The page changes its address through history.pushState, which has no event of its own.
    var routes = window.navigation && typeof window.navigation.addEventListener === "function" ? window.navigation : null;

    me.stop = function () {
      run = null;
      observer.disconnect();
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("popstate", onRoute);
      if (routes) routes.removeEventListener("currententrychange", onRoute);
      Object.keys(timers).forEach(cancel);
      Object.keys(locks).forEach(function (key) { locks[key](); });
    };
    me.status = function () {
      return {
        looks: counts.looks, pressed: counts.pressed, spoken: counts.spoken, silent: counts.silent, refused: counts.refused,
        unknown: counts.unknown, waiting: Object.keys(waits).length, paused: rules.state().paused, last: last
      };
    };

    window.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("popstate", onRoute);
    if (routes) routes.addEventListener("currententrychange", onRoute);
    observer.observe(document, { subtree: true, childList: true, attributes: true, attributeOldValue: true, attributeFilter: Object.keys(ATTRS) });
    note("start", "finished replies are read aloud in this page");
    look();
  }

  window.__cdbChat.define(ID, {
    start: start,
    stop: function () { if (run) run.stop(); },
    commands: { status: function () { return run ? run.status() : null; } }
  });
})();
