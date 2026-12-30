/*
 * auto_read_aloud_rules.js - WHEN "Read replies aloud" (issue #351) may press
 * Anthropic's Read aloud button. Pure rules: no DOM, no globals, no timers, no
 * clock. The page script (the "glue") describes what it sees in plain objects,
 * these rules answer with plain objects, and the glue does the pressing.
 *
 * This file is ONE function declaration, so it can be pasted into the page
 * script's IIFE; the harness loads it the same way
 * (scripts/tests/community/test-auto-read-rules.mjs).
 *
 *   var rules = createAutoReadRules({ settleMs, unseenMs, carryMs, maxSpoken });  // all optional
 *   var actions = rules.observe(obs);   // never throws, never changes obs
 *   rules.state();                      // a copy, for the log and for tests
 *
 * THE PRINCIPLE: a fact that is unknown, missing or of a wrong type never lets a
 * reply through. The reply then ends in silence with a reason that names the fact.
 * So send what you know, and null for what you cannot tell. Never guess. Exceptions: for
 * streaming, end, stopReason and announcer, null is a STATEMENT ("looked, there is none"). What
 * could not be told is undefined there; for the announcer it is both of its fields null.
 * A Code turn is read only when its announcer says { isStreaming: false, userStopped: false }: a
 * stopped turn looks like a normal end in every other fact.
 *
 *   fact                          null                               undefined
 *   row.streaming, Chat           waits                              waits
 *   row.streaming, Code           LETS THROUGH (no row has it)       waits
 *   row.end                       LETS THROUGH (no end mark)         waits
 *   row.stopReason, Chat          waits (none yet)                   waits
 *   row.stopReason, Code          LETS THROUGH (has none)            waits
 *   announcer (whole)             waits (LETS THROUGH before there   waits
 *                                 is a button to press)
 *   announcer's fields            wait                               wait
 *   composerBusy                  waits                              waits
 *   row.busy, row.status          wait                               wait
 *   button (whole)                waits (not there yet)              waits
 *   button's fields               wait                               wait
 *   enabled                       waits, does not end a pause        same
 *   voiceCall, dictation          wait                               wait
 *   claims[key]                   waits                              waits (no answer yet)
 *   stopPressed, escape,          counts as HAPPENED: final          did not happen
 *     limitNotice                 silence, or the pause
 *   row (whole), row.turnKey      out of sight: given up after 5 s   same
 *   now, views                    pending replies are given up       same
 *   view.id, view.kind            the view is ignored: left-view     same
 *
 * "waits" means: at most 5 s (settleMs) from the end of the reply, then silence with
 * "timeout:<fact>". A value of a wrong type is treated like undefined, for an event as happened.
 *
 * ---- obs: one COMPLETE picture of the document --------------------------
 *
 *   now         number   performance.now(). Not finite or going backwards: nothing is read
 *   enabled     boolean  the switch. Only false ends a pause; anything but true reads nothing
 *   voiceCall   boolean | null   a voice call is active. true at the end of a reply is final. null
 *                        while it cannot be ruled out: in Code that is so until an idle Read
 *                        aloud button is drawn. The reply waits for it
 *   dictation   boolean | null   dictation connects or records. The same: true is final, null
 *                        (e.g. no composer in the page for a moment) waits
 *   limitNotice event    the Read aloud limit notice has just appeared (ONE observation)
 *   claims      object   answers to "claim" actions: { <key>: true | false }; absent = no answer yet
 *   views       array    every transcript that is VISIBLE now (panes side by side = several),
 *                        each id once. A view that is missing here has left the screen
 *
 * An event is absent or false when it did not happen. Any other value counts as happened.
 * WARNING: that includes null. A default of null for stopPressed, escape or limitNotice silences
 * every reply. Send false, or leave the field out, when nothing happened.
 *
 * view:
 *   kind        "chat" | "cowork" | "code"
 *   id          string   chat or session id of THIS pane.
 *                        Code: the pane's own session id. Never the address: a split view has
 *                        one address for two sessions.
 *                        Chat: the announcer's conversationUuid. It is missing for 0.3 to 1.8 s
 *                        after a switch: use the address until then. The address runs ahead of
 *                        the rows by about 0.3 s; a wrong id in that time only costs silence.
 *                        A chat that has no id yet is "new". Only "new" may turn into another
 *                        id without the reply being forgotten
 *   row         null, or the NEWEST reply in the page:
 *     turnKey     string   data-turn-key
 *     streaming   "true" | "false" | null   data-is-streaming. Code draws one turn as several
 *                          rows with one key and only the first carries it: "true" if any row of
 *                          this key has it. null = the rows were read and none has the
 *                          attribute; in Code this lets the reply through. If it could not be
 *                          told, send undefined, never null
 *     busy        boolean  data-busy on any row of this turn key
 *     status      string   turn.status
 *     stopReason  string | null   annotations.chat.stopReason. null = the turn has none yet
 *                          (Code: never has one). undefined = the turn could not be read
 *     end         string | null   turn.end.reason, "unknown" if there is an end without one.
 *                          null = the turn has no end mark. undefined = could not be read
 *                 status, stopReason and end come from ONE turn object of the CURRENT fiber,
 *                 see announcer. The raw turn simply lacks end and stopReason when there is
 *                 none: "turn read, field missing" MUST be sent as null. undefined means "could
 *                 not be read" and ends every reply in "timeout:end-unknown" or
 *                 "timeout:stop-reason-unknown"
 *   button      null, or the Read aloud button OF THE NEWEST REPLY. In Code only the one inside
 *               [data-testid="transcript-tail-actions"]; never an older row's button
 *     turnKey     string   the reply it belongs to
 *     state       "idle" | "loading" | "playing" | "paused" | null (placeholder or unknown).
 *                          Chat: data-state. Code has no data-state and its label is localised:
 *                          read the component's props. They show "playing" safely, but a paused
 *                          button looks idle there. That is harmless as long as every change to
 *                          "playing" is observed, since the rules then count the reply as read
 *     disabled    boolean  aria-disabled="true" (voice call) or disabled. true is final
 *     visible     boolean  RENDERED: it has a box and is not visibility:hidden. Not "inside the
 *                          viewport": the button of a long reply can be scrolled out
 *   announcer   (Code only) null when THIS pane has no [data-testid="response-status-announcer"]
 *               (inactive pane) and nothing else tells its props, else its props. At the end of a
 *               reply in an inactive pane the glue takes them from the component that goes on
 *               working without an element there
 *     isStreaming boolean | null
 *     userStopped boolean | null
 *               From the CURRENT fiber only. React keeps two copies, both show up in every state,
 *               and a DOM node's own fiber can be the old one: walk down from the root's
 *               HostRoot.stateNode.current. The text is localised and is no help. If the current
 *               copy cannot be told, send { isStreaming: null, userStopped: null }: the reply ends
 *               in "timeout:announcer-unknown". null for the whole announcer means "looked, there
 *               is none", good enough while there is no button; with one it reads nothing either
 *   composerBusy boolean | null   (Code only) data-busy of the composer that carries THIS pane's
 *               prompt (a Code pane was seen with two: true if any inside the pane is busy).
 *               null when a card has replaced it or it is not found
 *   stopPressed  event   a trusted press of this pane's stop button (chat-input-stop,
 *                        code-prompt-stop). The mere presence of code-prompt-stop proves
 *                        nothing: it was also there in an idle session
 *   escape       event   a trusted Escape in this pane's composer
 *
 * Call observe() on every relevant mutation AND, at once, on a stop press, on Escape, on a flip
 * of the switch, on a limit notice, when a claim is answered and when a "wake" is due. An input
 * reported late can hit the next turn.
 *
 * Cowork is treated like Chat and was never measured. If its turns carry no stop reason, every
 * reply there ends in "timeout:no-stop-reason": silent, on purpose, until that is measured.
 *
 * ---- actions ------------------------------------------------------------
 *
 *   { type: "claim", key, view }        ask who reads this reply (one answer per key across all
 *                                       windows), then observe() with claims
 *   { type: "speak", key, view, turnKey, replaces }   press the button now, once. replaces = key
 *                                       of our last reply if it may still be playing, else null
 *   { type: "log", key, view, why }     this reply is not read, and why. It is final for a reply
 *                                       that has ended. "out-of-sight" and "timeout:..." (e.g.
 *                                       composer-unknown while a card replaces the composer) mean:
 *                                       not read, unless it is seen being written again. key and
 *                                       view are null when a bad observation concerned no reply
 *   { type: "wake", at, key, view }     a bound ends at this time (same clock as now): call
 *                                       observe() with a fresh picture at "at" PLUS 50 ms, one
 *                                       setTimeout per action, no repeat. A call before "at" does
 *                                       not count and no second wake is sent. Several can be
 *                                       outstanding, one per pending decision. A late or needless
 *                                       wake is harmless; without it the log line comes later
 *   { type: "pause", why: "limit" }     auto read is paused: show one notice
 *
 * key is view id + " " + turn key. Reasons (why):
 *   superseded, left-view, out-of-sight, stop-pressed, escape-pressed, user-stopped,
 *   end:<reason>, status:incomplete, stop-reason:<reason>, switch-off, paused, voice-call,
 *   dictation, button-unavailable, already-playing, claimed-elsewhere, already-spoken,
 *   bad-time, bad-observation, timeout:<what was missing>, with
 *   row-unknown, row-busy, end-unknown, stop-reason-unknown, no-stop-reason, turn-not-complete,
 *   announcer-unknown, still-responding, composer-busy, composer-unknown, button-missing,
 *   button-not-new, button-not-visible, button-not-idle, button-disabled-unknown, switch-unknown,
 *   voice-call-unknown, dictation-unknown, claim
 * "voice-call" and "dictation" mean: it was active. "timeout:voice-call-unknown" and
 * "timeout:dictation-unknown" mean: the button was ready, but for 5 s nothing could rule it out.
 *
 * Known limits: an Escape that only closes a menu while a Code turn runs silences that turn. A chat
 * is claimed as "new ..." if its first reply ends before it has an id; another window that
 * already shows it under its id would claim another key.
 */
function createAutoReadRules(opts) {
  "use strict";
  opts = opts || {};
  function positive(value, fallback) {
    return typeof value === "number" && isFinite(value) && value > 0 ? value : fallback;
  }
  // From the end of a reply until everything needed to press must be there. Measured:
  // stop marks up to 625 ms late (browser; 477 ms in the desktop app, 2026-12-30), a button's
  // state up to 1.9 s, announcer up to 2 s. How long it is decides only when a reply is given
  // up: a stopped Chat reply without its marks has no stop reason, so it is not read at any time.
  var SETTLE_MS = positive(opts.settleMs, 5000);
  // How long the reply may be out of the page (scrolled away) before it is given up.
  var UNSEEN_MS = positive(opts.unseenMs, 5000);
  // How long a stop press waits for its turn's row when nothing else shows a running turn.
  // Measured: the row comes 0.5 to 2.3 s after the message was sent. Also how long a press is
  // kept for a pane that left the screen: stopped turns ended within 1.75 s.
  var CARRY_MS = positive(opts.carryMs, 5000);
  var MAX_SPOKEN = positive(opts.maxSpoken, 200);

  var views = Object.create(null); // id -> { kind, armed, press, refused }
  // By turn key alone: it is unique across chats and sessions (a random id, equal to the id of the
  // turn's entry; measured 2026-12-30), while a view's id can change its form.
  var spoken = [];                 // turn keys, oldest first
  var stoppedTurns = [];           // { turnKey, why }: survives a dropped reply and a left view
  var paused = false;
  var last = null;                 // { key, turnKey, at, seenPlaying, maybePlaying }
  var clock = null;                // the last good "now"
  var badReported = false;

  function text(value) { return typeof value === "string" && value !== ""; }
  function happened(event) { return event !== undefined && event !== false; }
  function keyOf(id, turnKey) { return id + " " + turnKey; }
  function stopOf(turnKey) {
    var hit = stoppedTurns.filter(function (s) { return s.turnKey === turnKey; })[0];
    return hit ? hit.why : "";
  }
  function bound(list) { while (list.length > MAX_SPOKEN) list.shift(); }
  function rememberSpoken(turnKey) { if (spoken.indexOf(turnKey) === -1) { spoken.push(turnKey); bound(spoken); } }

  function silent(why) { return { verdict: "silent", why: why }; }
  function wait(why) { return { verdict: "wait", why: why }; }
  function log(actions, id, turnKey, why) {
    actions.push({ type: "log", key: keyOf(id, turnKey), view: id, why: why });
  }

  function rowOf(view) { return view.row && text(view.row.turnKey) ? view.row : null; }
  function buttonOf(view, turnKey) { return view.button && view.button.turnKey === turnKey ? view.button : null; }
  function announcerOf(view) { return view.announcer && typeof view.announcer === "object" ? view.announcer : null; }
  function running(view) {
    var row = rowOf(view);
    return !!row && (row.streaming === "true" || (view.kind === "code" && row.busy === true));
  }
  // Code: something says for certain that the session still works.
  function working(view) {
    var ann = announcerOf(view);
    return view.composerBusy === true || (!!ann && ann.isStreaming === true);
  }
  // Code: everything says that no turn runs, not even one whose row is not drawn yet.
  function idle(view) {
    var ann = announcerOf(view), row = rowOf(view);
    if (view.composerBusy !== false || running(view)) return false;
    if (view.announcer !== null && !(ann && ann.isStreaming === false)) return false;
    // The tail button goes away in the moment a message is sent, before the composer is busy.
    return row ? !!buttonOf(view, row.turnKey) : !!ann;
  }

  // Chat and Cowork: only a positive stop reason makes "false" a normal end.
  function judgeReply(row, armed) {
    if (armed.stopped) return silent(armed.stopped);
    if (text(row.end)) return silent("end:" + row.end);
    if (row.status === "incomplete") return silent("status:incomplete");
    if (text(row.stopReason) && row.stopReason !== "end_turn" && row.stopReason !== "stop_sequence") return silent("stop-reason:" + row.stopReason);
    if (row.streaming !== "false") return wait("row-unknown");
    if (row.busy !== false) return wait("row-busy");
    if (row.end !== null) return wait("end-unknown");
    if (!row.stopReason) return wait("no-stop-reason");
    if (!text(row.stopReason)) return wait("stop-reason-unknown");
    if (row.status !== "complete") return wait("turn-not-complete");
    return null;
  }

  // Code: the row attribute says nothing about the turn. The end is a NEW tail button, and that
  // also appears after a user stop.
  function judgeTurn(view, armed) {
    var ann = announcerOf(view), row = view.row;
    if (armed.stopped) return silent(armed.stopped);
    if (text(row.end)) return silent("end:" + row.end);
    if (row.status === "incomplete") return silent("status:incomplete");
    if (text(row.stopReason) && row.stopReason !== "end_turn" && row.stopReason !== "stop_sequence") return silent("stop-reason:" + row.stopReason);
    // Read only here, at the end: during a turn it can be left over from the turn before.
    if (ann && ann.userStopped === true) return silent("user-stopped");
    if (ann && ann.isStreaming === true) return wait("still-responding");
    if (view.composerBusy === true) return wait("composer-busy");
    // Only a status that was read tells a normal end from a stop. Without a button nothing can be
    // pressed yet, and a pane may say that it has none.
    if ((view.announcer !== null || buttonOf(view, row.turnKey)) &&
      !(ann && ann.isStreaming === false && ann.userStopped === false)) return wait("announcer-unknown");
    if (view.composerBusy !== false) return wait("composer-unknown");
    if (row.streaming !== "false" && row.streaming !== null) return wait("row-unknown");
    if (row.busy !== false) return wait("row-busy");
    if (row.end !== null) return wait("end-unknown");
    if (row.stopReason !== null && !text(row.stopReason)) return wait("stop-reason-unknown");
    if (row.status !== "complete") return wait("turn-not-complete");
    if (!armed.noButtonSeen) return wait("button-not-new");
    return null;
  }

  // Facts at the moment of speaking. What is known to forbid it ends the reply; what is not known
  // yet waits (bounded like every wait). In Code nothing but the idle button itself can rule out a
  // voice call, so "unknown" is normal until that button is there.
  function judgeGuards(obs, button, key) {
    if (obs.enabled === false) return silent("switch-off");
    if (paused) return silent("paused");
    if (obs.voiceCall === true) return silent("voice-call");
    if (obs.dictation === true) return silent("dictation");
    if (!button) return wait("button-missing");
    // Pressing a button that already plays would pause it: the user was faster.
    if (button.state === "playing" || button.state === "paused" || button.state === "loading") {
      rememberSpoken(button.turnKey);
      return silent("already-playing");
    }
    if (button.disabled === true) return silent("button-unavailable");
    if (button.visible !== true) return wait("button-not-visible");
    if (button.state !== "idle") return wait("button-not-idle");
    if (button.disabled !== false) return wait("button-disabled-unknown");
    if (obs.enabled !== true) return wait("switch-unknown");
    if (obs.voiceCall !== false) return wait("voice-call-unknown");
    if (obs.dictation !== false) return wait("dictation-unknown");
    var claim = obs.claims ? obs.claims[key] : undefined;
    if (claim === false) return silent("claimed-elsewhere");
    if (claim !== true) return wait("claim");
    return { verdict: "speak" };
  }

  function trackPlayback(view) {
    var b = view.button;
    if (!last || !b || !text(b.turnKey)) return;
    var active = b.state === "playing" || b.state === "paused" || b.state === "loading";
    // By turn key alone: after a chat switch the old rows are drawn under the new id for a moment.
    if (b.turnKey === last.turnKey) {
      if (active) last.seenPlaying = true;
      // Right after the press the button is still idle: that is not the end of it.
      else if (b.state === "idle" && last.seenPlaying) last.maybePlaying = false;
    } else if (b.state === "playing") {
      last.maybePlaying = false; // the player holds one reply at a time
    }
  }

  function stop(view, armed, why) {
    armed.stopped = why;
    stoppedTurns = stoppedTurns.filter(function (s) { return s.turnKey !== armed.turnKey; });
    stoppedTurns.push({ turnKey: armed.turnKey, why: why });
    bound(stoppedTurns);
  }

  // st.press is a stop that may belong to a turn whose row is not there yet, or whose key will
  // still change (a second message merged into a running turn).
  function applyInputs(view, st, now) {
    var code = view.kind === "code", press = st.press, row = rowOf(view), why;
    if (press && press.leftAt !== null) {
      if (now - press.leftAt > CARRY_MS) press = st.press = null;
      else press.leftAt = null;
    }
    if (press) {
      if (code && (running(view) || working(view))) press.worked = true;
      else if (press.worked && view.composerBusy === false &&
        (view.announcer === null || (announcerOf(view) && announcerOf(view).isStreaming === false))) st.press = null; // its run is over
      // Never seen at work: it belonged to nothing.
      if (st.press && !press.worked && now - press.at > CARRY_MS) st.press = null;
    }
    if (happened(view.stopPressed)) why = "stop-pressed";
    // Escape does not stop a Chat reply (measured). In Code it does.
    else if (code && happened(view.escape)) why = "escape-pressed";
    else return;
    if (st.armed) stop(view, st.armed, why);
    if (code ? !idle(view) : !st.armed || (running(view) && row.turnKey !== st.armed.turnKey)) {
      st.press = { at: now, why: why, leftAt: null, worked: code && (running(view) || working(view)) };
    }
  }

  function arm(view, st, actions) {
    var turnKey = view.row.turnKey, why;
    if (st.armed && st.armed.turnKey === turnKey) return;
    if (st.armed) log(actions, view.id, st.armed.turnKey, "superseded");
    st.armed = null;
    if (spoken.indexOf(turnKey) !== -1) {
      if (st.refused !== turnKey) log(actions, view.id, turnKey, "already-spoken");
      st.refused = turnKey;
      return;
    }
    st.armed = {
      turnKey: turnKey, stopped: "", noButtonSeen: false,
      unseenSince: null, endedAt: null, waitedFor: "", claimed: false, wakeAt: null
    };
    why = stopOf(turnKey) || (st.press ? st.press.why : "");
    if (why) stop(view, st.armed, why);
    if (view.kind !== "code") st.press = null; // a Chat reply has one key: the press is used up
  }

  function follow(obs, view, st, actions) {
    var armed = st.armed, row = rowOf(view), now = obs.now, verdict;
    var key = keyOf(view.id, armed.turnKey), button = buttonOf(view, armed.turnKey);
    function drop(why) { log(actions, view.id, armed.turnKey, why); st.armed = null; }
    function wakeAt(at) {
      if (armed.wakeAt === at) return;
      armed.wakeAt = at;
      actions.push({ type: "wake", at: at, key: key, view: view.id });
    }

    if (!row || row.turnKey !== armed.turnKey) {
      // Given up after a while. If it is still being written when it is seen again, it is
      // armed again; if it is finished then, it stays silent.
      if (armed.unseenSince === null) armed.unseenSince = now;
      if (now - armed.unseenSince >= UNSEEN_MS) return drop("out-of-sight");
      return wakeAt(armed.unseenSince + UNSEEN_MS);
    }
    if (armed.unseenSince !== null && !running(view) && now - armed.unseenSince >= UNSEEN_MS) return drop("out-of-sight");
    armed.unseenSince = null;
    if (!button) armed.noButtonSeen = true;
    if (running(view)) { armed.endedAt = null; return; }

    if (view.kind === "code") {
      // Between two messages of a turn the row looks finished, for 18 s at a permission prompt.
      if (working(view) && !(button && armed.noButtonSeen)) { armed.endedAt = null; return; }
      // The same in an inactive pane while a card stands in place of the composer: nothing says
      // that the turn is over. It is judged when it has its button, or runs again.
      if (!button && !armed.stopped && view.composerBusy !== true && view.composerBusy !== false &&
        !(announcerOf(view) && announcerOf(view).isStreaming === false)) { armed.endedAt = null; return; }
      verdict = judgeTurn(view, armed);
    } else {
      verdict = judgeReply(row, armed);
    }
    if (armed.endedAt === null) armed.endedAt = now;
    if (!verdict) verdict = judgeGuards(obs, button, key);
    if (verdict.verdict === "silent") return drop(verdict.why);
    if (now - armed.endedAt >= SETTLE_MS) return drop("timeout:" + (armed.waitedFor || verdict.why));
    if (verdict.verdict === "wait") {
      armed.waitedFor = verdict.why;
      if (verdict.why === "claim" && !armed.claimed) {
        armed.claimed = true;
        actions.push({ type: "claim", key: key, view: view.id });
      }
      return wakeAt(armed.endedAt + SETTLE_MS);
    }
    rememberSpoken(armed.turnKey);
    st.armed = null;
    actions.push({
      type: "speak", key: key, view: view.id, turnKey: armed.turnKey,
      replaces: last && last.maybePlaying ? last.key : null
    });
    last = { key: key, turnKey: armed.turnKey, at: now, seenPlaying: false, maybePlaying: true };
  }

  // A view that left the screen forgets its reply, but for a while not a stop press that still
  // looks for its turn. A "new" one that got its id is the same view: its reply moves with it, and
  // a press whose row is not there yet moves to a view that has just appeared and is not idle.
  function dropGone(list, actions, now) {
    Object.keys(views).forEach(function (id) {
      if (list.some(function (v) { return v.id === id; })) return;
      var st = views[id], heir = null;
      if (id === "new" && st.armed && st.armed.unseenSince === null) {
        list.forEach(function (v) {
          var row = rowOf(v);
          if (!views[v.id] && v.kind === st.kind && row && row.turnKey === st.armed.turnKey) heir = v;
        });
      }
      if (id === "new" && !st.armed && st.press) {
        heir = list.filter(function (v) { return !views[v.id] && v.kind === st.kind && !idle(v); })[0] || null;
      }
      if (heir) {
        delete views[id];
        views[heir.id] = st;
        if (st.armed) st.armed.claimed = false; // the answer was for the old key
        return;
      }
      if (st.armed) log(actions, id, st.armed.turnKey, "left-view");
      st.armed = null;
      if (!st.press) delete views[id];
      else if (st.press.leftAt === null) st.press.leftAt = now;
    });
  }

  // Nothing in this picture can be trusted with a decision: every pending reply is given up.
  function refuse(why, actions, forGood) {
    var any = false;
    Object.keys(views).forEach(function (id) {
      var st = views[id];
      if (!st.armed) return;
      any = true;
      if (forGood) stop({ id: id }, st.armed, st.armed.stopped || why);
      log(actions, id, st.armed.turnKey, why);
      st.armed = null;
    });
    if (!any && !badReported) actions.push({ type: "log", key: null, view: null, why: why });
    badReported = true;
    return actions;
  }

  function stateOf(view) {
    return views[view.id] || (views[view.id] = { kind: view.kind, armed: null, press: null, refused: null });
  }

  function observe(obs) {
    var actions = [], list, now, badTime;
    // A picture that cannot be read may have held a stop press: those turns stay silent.
    if (!obs || typeof obs !== "object" || !Array.isArray(obs.views)) return refuse("bad-observation", actions, true);
    list = obs.views.filter(function (v) {
      return v && text(v.id) && (v.kind === "chat" || v.kind === "cowork" || v.kind === "code");
    });
    badTime = typeof obs.now !== "number" || !isFinite(obs.now) || (clock !== null && obs.now < clock);
    if (typeof obs.now === "number" && isFinite(obs.now)) clock = obs.now;
    now = clock === null ? 0 : clock;

    if (obs.enabled === false) paused = false; // switching off and on again ends the pause
    else if (happened(obs.limitNotice) && !paused) {
      paused = true;
      actions.push({ type: "pause", why: "limit" });
    }
    dropGone(list, actions, now);
    list.forEach(function (view) {
      trackPlayback(view);
      applyInputs(view, stateOf(view), now);
    });
    if (badTime) return refuse("bad-time", actions, false);
    badReported = false;
    list.forEach(function (view) {
      var st = stateOf(view);
      if (running(view)) arm(view, st, actions);
      if (st.armed) follow(obs, view, st, actions);
    });
    return actions;
  }

  function state() {
    return JSON.parse(JSON.stringify({
      paused: paused, spoken: spoken, stoppedTurns: stoppedTurns, last: last, views: views
    }));
  }

  return { observe: observe, state: state };
}
