# Read replies aloud: anchors of the page script

Patch: [`add_feature_auto_read_aloud.nim`](../patches/community/add_feature_auto_read_aloud.nim). Decisions: [`js/auto_read_aloud_rules.js`](../js/auto_read_aloud_rules.js). Page script: [`js/auto_read_aloud_page.js`](../js/auto_read_aloud_page.js). Harnesses: [`test-auto-read-aloud.mjs`](../scripts/tests/community/test-auto-read-aloud.mjs), [`test-auto-read-rules.mjs`](../scripts/tests/community/test-auto-read-rules.mjs).

The patch's only build-time anchor is the bundle's leading `"use strict";` (missing: the build fails). Everything below is remote claude.ai code that this feature reads itself. Replies, the Read aloud control, panes, the composer and the limit notice come from the shared helper: see [CHAT_FEATURES_ANCHORS.md](CHAT_FEATURES_ANCHORS.md).

**Last checked:** 2026-12-30 against v20.3155.2 ("run 2" and "run 3": the whole feature in the desktop app, summary under "What run 2 covered"). Minified names apply to that version only.

**Local SPA re-checked on v20.10192.0 (2026-12-30), code only, not live:** the test ids, `userStopped`, `stopReason`, `turnClosedByClaude`, the inactive pane's component (`cf74bc599`) and the marks in `cc341cf64` are still there, in chunks of the same id. The grep below finds all five names.

- **live app**: measured in the desktop app 20.3155.2 on 2026-12-29 / 2026-12-30, Chat and Code tab.
- **live browser**: measured on claude.ai in a browser on 2026-12-29.
- **static**: read in the local `ion-dist` copy, never seen on the live page.

## Log

Each line is `[cdb-auto-read] <key>: ...`, once per page and key. The main process writes `[auto-read] registered` to `claude-patches.log`; the helper adds `[chat-kit] ...`.

**Warnings** (`claude.ai-web.log` and `claude-patches.log`): the page was not as measured. Read these to find a moved anchor.

- `timeout:<fact>`: a reply had ended and was not read because this fact never came. The line also names what could not be read at that moment.
- `unknown-turn`, `unknown-pane`, `unknown-newest`: a reply is being written, but its turn cannot be read, its pane names no session or chat, or nothing marks the end of the transcript (nothing is read then).
- `timeout:announcer-unknown` in Code: neither the pane's status element nor the component behind it could be read. A stopped turn looks like a normal end in every other fact, so nothing is read without it.
- `no-reply-found`: a Read aloud control is drawn but no reply row or transcript is found, or a status went from "responding" to a good end without one row in between. The row or transcript anchor has moved; nothing is read.
- `press-<reason>`: the rules said "speak" and the control was not pressed. `no-playback`: it was pressed and was still idle 1.2 s later. Not repeated.
- `end:other`, `end:unknown`, `stop-reason:other`, `bad-...`: an unknown way to end, or a picture the rules could not use.
- `locks`: Web Locks are missing or refused, so two windows on one chat can both read a reply. `error`: looking at the page failed; pending replies are given up.

**Notes** (`claude-patches.log` only): normal events. `start`, `stop-pressed`, `escape-pressed`, `user-stopped`, `superseded`, `dictation`, `voice-call`, `paused`, `limit`, `left-view`, `out-of-sight`, `claimed-elsewhere`, `already-playing`, `already-spoken`, `cowork-not-measured`, other `end:...` and `stop-reason:...`, and `press-` with `voice-call`, `dictation`, `not-idle`, `writing`.

**Only counted** (recipe 1, `unknown`): facts that are missing while nothing is being written. A session is built in steps: its status element comes before its transcript (`announcer-session`), a new session has no id for about a second (`pane`), an Escape on an empty page finds no pane (`press`).

## Anchors

| Anchor | Checked | Used for | When it moves |
|---|---|---|---|
| Prop `turn` = `{key, status, end: {reason}, annotations.chat.stopReason}` over the newest reply's last row; `turn.key` equals `data-turn-key` | live browser, live app; key equality static (`cfad05426`). `end` and `stopReason` are missing when there is none. Code turns have no `stopReason`. In Chat `stopReason` comes 100 to 291 ms before the row turns "false"; after a stop the row looks `complete` without marks for 477 ms (app) to 625 ms (browser). Cowork: NOT measured | the outcome of a reply | `unknown-turn`, then `timeout:end-unknown`, `timeout:no-stop-reason` or `timeout:turn-not-complete` |
| `[data-testid="response-status-announcer"]` | live app + browser. In a split view it exists only in the active pane and sits in that pane's box (run 2) | Code: is the session still answering, was it stopped | `timeout:still-responding`, `timeout:composer-unknown` or `timeout:announcer-unknown` |
| Its props `{isStreaming, userStopped}` | live app, two copies in every state; the current copy was right through every turn of run 2, tools and permission card included | as above | `timeout:announcer-unknown`. `timeout:still-responding` or an unexpected `user-stopped` point to the wrong copy |
| Props `{sessionId, isStreaming}` of the component around it (Code) | live app (run 2) | which pane an announcer belongs to; second choice is the pane it sits in | `timeout:announcer-unknown`, "a status names another session" |
| In an inactive Code pane: that component with `speaks: false`, and in the props of its child the element it does not draw, with `{isStreaming, userStopped}` | live app (run 2, `silentAnnouncers`): `[false, true]` after a stop, `[false, false]` at a normal end. A stop from another device NOT measured | was the turn stopped: asked when a finished reply of that pane has its control | `timeout:announcer-unknown` |
| `[data-testid="chat-input-stop"]` | live browser | a trusted click silences the reply | a stopped Chat reply still has no `end_turn`; no line |
| `[data-testid="code-prompt-stop"]` | live app. Also in the page of an idle session: only a click counts | the same in Code | `user-stopped` instead of `stop-pressed` |
| `[data-testid="code-prompt-stop-nested"]` | static, 20.10192.0 (chunk `c33aef3f6`, prop `nestedStop`). NOT measured: neither when it is drawn nor what it stops | a trusted click counts as a stop press: a reply too few is better than a stopped one | no line |
| `[data-session-id]` around the Code composer | live app (run 2): equal to the transcript's and the announcer's session, absent for about 0.7 s in a new session | whose stop press or Escape it was. Without it the press goes to every pane that shows up within 5 s | other panes end in `stop-pressed` as well; `press` in the counts |
| `[data-composer-card-holder]` around a Chat composer | live app + browser (the helper's file) | a press in it belongs to the pane around it, if that holds one composer only | as above |
| Escape inside `[data-cds="ChatComposer"]` | live app: stops a Code turn. Live browser: does not stop a Chat reply | the same in Code | as above |
| `data-is-streaming`, `data-busy`, `data-turn-key`, `data-state`, `aria-label`, `aria-disabled`, `data-press-renders-now`, `data-voice-call`, `data-dictating` | see the helper's file | what makes the script look at the page | replies are read late or not at all |
| Navigation API event `currententrychange` | Chromium | a change of the address | `popstate` alone; no line |
| `navigator.locks`, name `cdb-auto-read:<view> <turn key>` | Chromium | one window reads a reply | `locks` |

`timeout:voice-call-unknown` means that nothing in the page could rule out a call: in the Code tab only an idle Read aloud control does.

Static findings, not used:

- In the pane that owns the global shortcuts, Escape stops a Code turn from outside the composer too (`cce09bf6c`, `dK6`). The announcer's `userStopped` tells that while the pane stays active.
- `.epitaxy-chat-panel` (`c3afa59a6`) is upstream's box of a Code pane. It could tie a composer to its transcript if `data-session-id` turns out to be missing.
- `.epitaxy-side-chat` (`c002e1f83`): stop presses, Escape and announcers in a side chat are left out.

## Two rules worth knowing

- **A reply that ends while its page is not on screen is never read** (`left-view`): Chat behind the Code tab, another chat or session opened. Its page may go on in the background, but the script judges only what is shown. A window that is hidden or behind another one keeps its pages on screen.
- **A Code turn is read only with a status that was read:** `{ isStreaming: false, userStopped: false }`, from the active pane's element or from the component behind an inactive one. The harness checks this with random runs over every source of that fact.

### What could replace the status

`turnClosedByClaude: true` on the last assistant entry of the transcript's props was there after every normal end of runs 2 and 3 and missing after every stop. It would be one source for both panes, without a walk through the React tree. It is not used, because the code (`cc20d4321`, `h0`) also leaves it out at a normal end when the CLI reports no `terminal_reason` or no stop reason, and then every such reply would stay unread. To measure first, on recording P:

- is it there at every normal end: a tool run, a permission card, a merged message, a turn ended by a Stop hook, a turn after `/compact`, a scheduled or resumed turn, a cloud session, an older CLI version, a third-party model;
- is it missing after a stop from another device, in the active and in the inactive pane, and after an error;
- does it come in the commit of the new control, or later.

Missing only sometimes at a normal end: keep the status, and take the mark as a second way to say "ended well". Missing never: it can replace `silentStatus`.

## Console recipes

With the switch on, in DevTools of the claude.ai view.

1. What the feature did. Expected: `pressed` and `spoken` grow by one per reply that ended normally. `pressed` = the click was sent, `spoken` = the control was then seen playing. No ids and no text:

```js
__cdbChat.command("auto-read", "status").result
```

2. The turn. Expected after a normal end in Chat: `true, "complete", "end_turn", undefined`; in Code the third value is `undefined`:

```js
(n => (h => [h?.current, h?.props.turn.status, h?.props.turn.annotations?.chat?.stopReason, h?.props.turn.end?.reason])(__cdbChat.fiberProps(n.el, p => typeof p.turn?.key === "string", 40, { detail: true })[0]))(__cdbChat.newestReply())
```

3. The announcer, in a Code session, while Claude works and after it. Expected: one entry `[true, true, false, "<session>"]` while it works, also while a tool runs, and `[true, false, false, "<session>"]` afterwards; the last value equals `__cdbChat.transcripts()[..].id` of the active pane:

```js
[...document.querySelectorAll('[data-testid="response-status-announcer"]')].filter(__cdbChat.shown).map(a => { const f = t => __cdbChat.fiberProps(a, t, 40, { detail: true })[0], s = f(p => typeof p.isStreaming === "boolean" && "userStopped" in p), o = f(p => typeof p.isStreaming === "boolean" && typeof p.sessionId === "string"); return [s?.current, s?.props.isStreaming, s?.props.userStopped, o?.props.sessionId] })
```

4. Which pane holds the announcer in a split view. Expected: exactly one `true`:

```js
__cdbChat.transcripts().map(t => [t.id, !!t.pane.querySelector('[data-testid="response-status-announcer"]')])
```

Static, on a new extract (each must print at least one file):

```bash
for a in response-status-announcer chat-input-stop code-prompt-stop code-prompt-stop-nested userStopped stopReason; do echo "$a: $(grep -lF -- "$a" tmp/ion-dist/assets/v1/*.js | wc -l)"; done
```

## What run 2 covered

2026-12-30, desktop app 20.3155.2: 12 readings for 12 normal ends, every stop silent, no reply twice.

- **Done:** probes 1 to 11 and 13, except everything with the newest row out of view, an error and a stop from another device; dictation in Code (12). In Chat also a reply after 11 minutes hidden (56 ms from the end to the press), in Code the same (14 ms).
- **Still open:** see "Run 3 and what is left".
- **Where the marks sit:** `isLast` and `isLatestTurn` are in `turn.annotations.code` (static, `cc341cf64`).

### Run 3 and what is left

2026-12-30, desktop app 20.3155.2: 4 automatic readings for 4 normal ends.

- **N1. No false alarm: done** with two sessions, a new one, a stop and two Escapes: no line in `claude.ai-web.log`.
- **N2. Stopped on another device: not done** (needs a second device). Split view, the running session in the inactive pane; stop it from a phone or another client. Not read, `user-stopped`. Before the end, `[__cdbChat.fiberFind((p, f) => p.speaks === false && typeof p.sessionId === "string" && f.child?.memoizedProps?.children?.props?.userStopped !== undefined ? [p.sessionId.slice(-6), f.child.memoizedProps.children.props.userStopped] : null)]` must give the inactive session.
- **N3. Scrolled far up: done.** The list keeps the newest row in the page however far away it is (9,500 px, view at the top), with its end mark and the control. Two replies were read once each through the ordinary path; a stop there was silent (`stop-pressed`). A turn of several rows loses the first ones and `data-is-streaming` with them; `null` lets the reply through. So there is no path of its own for replies that are not drawn. If a row should leave the page after all, the reply is silent (`out-of-sight`).
- **N4. A turn that ends with an error: done** (the app's own CLI process was killed). The row gets a NEW key in the commit of the end, `status` incomplete, `turn.end.reason` "error", no control, `userStopped` false. Not read. The rules lose sight of the old key and give up after 5 s; the page script then names the end of the newest row, so the note is `end:error`. A dropped network was not tried.
- **N5. Open from the list below:** voice call (12), Cowork (14), two windows (15), a German page (15), a classic chat (15), the limit notice (15).

## Live probes

In this order. A failure in 1 to 3 stops the rest. Recipe numbers are those above. Note recipe 1 after every probe.

- **What sends something:** no snippet clicks, sends or writes. The probes themselves do: all but 1 and 3 need new replies, one to three prompts each; 6, 10 and 11 need more, one per situation. 4 and 5 create Code sessions, 14 starts Cowork tasks. Every prompt counts against the account's usage.
- **What is noted:** states, numbers, names of fields and shortened ids. No message text.

1. **End mark.** In a chat and in a Code session, at the newest reply. Must be `true, true`; `null` means the page has no mark and nothing is ever read (`unknown-newest`):

```js
(r => [r?.newest, r?.newestDrawn, r?.writing])(__cdbChat.newestReply())
```

2. **Announcer copy through a whole Code turn.** Start the recording P below, send "one sentence, then run `sleep 5; date`, then two sentences". The current `isStreaming` must be `true` from start to end, also during the tool, and follow the element's text at every step; `userStopped` `false`. Repeat directly after a stopped turn.
3. **Turn props, Chat and Code.** Recipe 2 at the end of a reply, and `(r => [...r.rows].map(x => x.dataset.turnKey === __cdbChat.fiberProps(x, p => typeof p.turn?.key === "string", 40, { detail: true })[0]?.props.turn.key))(__cdbChat.newestReply())`: only `true`.
4. **First turn of a new Code session.** Does the control come in the same commit as the end? Its props, and `voiceCall` at that moment (expected `true`, a label, an icon, `false`): `(n => (h => [h?.current, h?.props.label, h?.props.icon, __cdbChat.composer().voiceCall])(n?.button && __cdbChat.fiberProps(n.button, p => typeof p.label === "string", 12, { detail: true })[0]))(__cdbChat.readAloud.newest())`. The reply must be read.
5. **New Code pane beside a running one.** Before and after sending in the new pane:

```js
[[...document.querySelectorAll('[data-cds="ChatComposer"]')].filter(__cdbChat.shown).map(c => [c.closest("[data-session-id]")?.dataset.sessionId ?? null, !!c.closest("[data-composer-card-holder]"), !!c.closest(".epitaxy-chat-panel")]), __cdbChat.transcripts().map(t => [t.surface, t.id])]
```

   Record: is there a transcript before the first row; is `data-session-id` there, from when, and is it equal to the transcript's id and to the session the announcer names (recipe 3)? How long does a new composer have no session id: until the prompt is sent, or longer? (An Escape in that time silences the session's first reply.) Then press Stop there at once and click the other pane: the stopped reply is not read, the other one is.
6. **Stop in Code.** By button and by Escape in the composer, in the active pane; the same and then a click into the other pane; once with Escape while the focus is in the transcript; once during a tool run. Nothing is read. Expected reasons: `stop-pressed`, `escape-pressed`, `user-stopped`.
7. **Stop in Chat**, in the app: `stop-pressed`. Is the stop button inside `[data-composer-card-holder]`?
8. **Split view.** Recipes 3 and 4: where the announcer sits, which session it names, one composer per pane. A reply that ends in the inactive pane is read.
9. **Hidden for over 10 minutes**, Chat and Code: the time from the end to the press (`last[].at` in recipe 1 against the recording's end).
10. **Permission prompt; a second message during a turn; text before a tool run in an inactive pane.** One press each, at the end. Record every time the outlet gets a control.
11. **The transcript's props:** recording P, below.
12. **Voice call and dictation**, Chat and Code, during and after: `[__cdbChat.composer(), __cdbChat.readAloud.info(__cdbChat.readAloud.newest()?.button), document.querySelectorAll("[data-voice-call],[data-dictating]").length]`. A reply that ends meanwhile stays silent.
13. **A Chat reply with web search or another tool.** Does the row turn "false" in between, and with which stop reason?
14. **Cowork**, one normal reply, one stopped: recipe 2 at both ends, `__cdbChat.transcripts().map(t => [t.surface, t.id])`, also under `/task/`. Only then can `COWORK_MEASURED` become `true`.
15. **Two windows on one chat:** one reads, the other counts `claimed-elsewhere`. A classic chat (turn key without `-hub-reply`), if there is one. A press on a placeholder of an older row. The control's state while it plays on a German page (expected `playing`, no `code-state` line). The limit notice only if it appears by itself: `__cdbChat.readAloud.limitNotice()` (at rest `{ id: null }`) and how long it stays.

### Recording P: the transcript's props

For a possible later design that takes the state of a Code turn from the transcript instead of the announcer. Everything comes from the current tree. Of strings it keeps the shortened values of fields whose name ends in `id` or `key`, and the fixed words of fields such as `type` and `status`; of all others the length.

What it costs (estimated from the helper's own figures, not measured): some 20 to 40 ms per batch of changes on a large page, and 10 to 25 ms more for the walk through the whole tree behind `silentAnnouncers`, which is therefore done only when something else in the recording has changed. Times are good to about 50 ms while a reply is written. Start it, do one situation, then `copy(__p.dump())`; `__p.stop()` at the end.

```js
(() => {
  const k = __cdbChat, t0 = performance.now(), log = [], last = {}, bool = v => typeof v === "boolean" ? v : null;
  const cur = (n, t) => { const h = n && k.fiberProps(n, t, 40, { detail: true })[0]; return h?.current ? h.props : null; };
  const safe = (n, v) => typeof v === "string" ? (/(id|key)$/i.test(n) && /^(?=.*\d)[\w:-]{6,80}$/.test(v) ? v.slice(-8) : /^(type|kind|role|sender|status|state|subtype)$/.test(n) && /^[a-z_-]{1,24}$/.test(v) ? v : "#" + v.length) : v === null || typeof v !== "object" ? v : Array.isArray(v) ? "[" + v.length + "]" : "{}";
  let changed = false;
  const put = (n, v) => { const j = JSON.stringify(v); if (last[n] !== j) { last[n] = j; changed = true; log.push(JSON.stringify([Math.round(performance.now() - t0), n, v])); } };
  const snap = () => {
    changed = false;
    put("hidden", document.hidden);
    k.transcripts().forEach((t, i) => {
      const p = cur(t.root, p => typeof p.sessionId === "string" && Array.isArray(p.entries)), e = p?.entries.findLast(e => /assistant/.test(e?.type ?? e?.role ?? e?.kind ?? e?.sender ?? "")) ?? p?.entries.at(-1);
      const r = k.newestReply({ root: t.root }), tail = k.readAloud.tail?.({ root: t.root }), tp = tail?.button && cur(tail.button, p => typeof p.turn?.key === "string");
      put("pane" + i, { id: t.id?.slice(-6), same: p && p.sessionId === t.id, isResponding: bool(p?.isResponding), entries: p?.entries.length ?? null });
      put("entry" + i, e && Object.fromEntries(Object.entries(e).map(([n, v]) => [n, safe(n, v)])));
      put("keyFields" + i, e && r && Object.keys(e).filter(n => e[n] === r.key));
      put("row" + i, r && [r.key?.slice(-6), r.newest, r.newestDrawn, r.writing, r.rows.map(x => x.getAttribute("data-is-streaming"))]);
      put("tail" + i, tail ? { key: tail.turnKey?.slice(-6), newest: tail.newest, marks: ["isLast", "isLatestTurn"].map(n => bool(tp?.turn.annotations?.code?.[n])), isTurnTail: bool(tp?.turn.annotations?.code?.isTurnTail) } : null);
    });
    put("announcers", [...document.querySelectorAll('[data-testid="response-status-announcer"]')].filter(k.shown).map(a => { const s = cur(a, p => typeof p.isStreaming === "boolean" && "userStopped" in p), o = cur(a, p => typeof p.isStreaming === "boolean" && typeof p.sessionId === "string"); return [s?.isStreaming, s?.userStopped, o?.sessionId.slice(-6), a.textContent.length]; }));
    if (!changed) return;
    const quiet = []; k.fiberFind(p => { const q = p.speaks === false && p.children?.props; if (q && "userStopped" in q) quiet.push([bool(q.isStreaming), bool(q.userStopped)]); return null; });
    put("silentAnnouncers", quiet);
  };
  const o = new MutationObserver(snap); o.observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  document.addEventListener("visibilitychange", snap); snap();
  window.__p = { mark: m => log.push(JSON.stringify([Math.round(performance.now() - t0), "MARK", m])), dump: () => log.join("\n"), stop: () => { o.disconnect(); document.removeEventListener("visibilitychange", snap); } };
})()
```

It must show, on every commit:

- **a.** `sessionId`, `isResponding`, the number of entries and the last assistant entry's id, kind and status, beside the announcer's current props and its text's length.
- **b.** In four states: pane active; pane inactive; scrolled far up; window hidden.
- **c.** In seven situations: a plain reply; a tool run; a permission prompt; a merged second message; an error; a stop here; a stop from another device.
- **d.** Whether `isResponding` turns `false` in the same commit as the new control, or before it.
- **e.** `keyFields`: which field of an entry equals `data-turn-key`; if none does, how to get from one to the other.
- **f.** `silentAnnouncers`: `userStopped` of the announcer component of an inactive pane.
- **g.** While scrolled up: `tail`, with its marks.

Worth building on only if (a) follows the announcer without exception, (b) stays current while scrolled up and inactive, (e) gives a safe key and a stop shows in (f) or in an entry. Without a sign for a stop it may only add silence, never allow a press.
