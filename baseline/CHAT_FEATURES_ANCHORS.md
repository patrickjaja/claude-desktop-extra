# Chat features: anchors of the shared page helper

Patch: [`add_feature_chat_page_kit.nim`](../patches/core/add_feature_chat_page_kit.nim). Main process: [`js/chat_page_kit_main.js`](../js/chat_page_kit_main.js). Page helper: [`js/chat_page_kit_page.js`](../js/chat_page_kit_page.js) (`window.__cdbChat`). Harness: [`test-chat-page-kit.mjs`](../scripts/tests/core/test-chat-page-kit.mjs).

The patch's only build-time anchor is the bundle's leading `"use strict";` (missing: the build fails). Everything below is remote claude.ai code, looked up at run time. A miss is logged once per page as `[cdb-chat-kit] <key>: ...` in `claude.ai-web.log`, and in `claude-patches.log` when the Extra bridge is present. Main-process lines are `[chat-kit] ...` in `claude-patches.log`.

`mark()` repeats the colours and the star of `js/quick_write_settings_icon_main.js`; the harness compares the two.

**Last checked:** 2026-12-30 against v20.3155.2. Minified names apply to that version only.

**Local SPA re-checked on v20.10192.0 (2026-12-30), code only, not live:** every static anchor below is still in the bundle, in the chunk of the same id. Three names moved: `c3547e30a` (Read aloud in Chat, the limit's key, the row API) is now `c698f0e3d`, `index-CjixvTRs.js` is `index-CFU1UsjC.js`, and the file hashes of the others changed. The grep at the end finds all ten names.

How each row was checked:

- **live app**: measured in the desktop app 20.3155.2 on 2026-12-29, Chat and Code tab.
- **run 2**, **run 3**: the second and third live run of the desktop app 20.3155.2 on 2026-12-30, with the features on.
- **live browser**: measured on claude.ai in a browser on 2026-12-29, one new chat.
- **static**: read in the bundled page copy, never seen on the live page.

## Two shapes of a chat

Every chat opened live was an upgraded ("hub") chat: turn keys end in `-hub-reply`. The classic shape is known from the static read only. The helper and the harness cover both.

| | Hub (live) | Classic (static) |
|---|---|---|
| Row before the first word | `data-is-streaming="true"`, `data-busy` | no `data-is-streaming`, `data-busy` |
| Read aloud button while the reply is written | absent, added when it ends | present in a bar of class `invisible` |

## Anchors

| Anchor | Checked | Used by | Warning key |
|---|---|---|---|
| Routes `/new`, `/chat/<uuid>` | live app + browser | `routeKind` "chat", `chatId` | - (answers `other` / `null`) |
| Routes `/epitaxy`, `/epitaxy/local_...` | live app | `routeKind` "code"; `/code/...` static, `/code/artifact` excluded as in the Sessions row | - |
| Routes `/cowork/...`, `/task/...` | `/cowork/local_...` in [COWORK_HEADER_ICON_ANCHORS.md](COWORK_HEADER_ICON_ANCHORS.md); `/task` static (`index-CjixvTRs.js`) | `routeKind` "cowork"; every transcript there counts as Cowork, whatever its test id (which one Cowork draws was NOT measured) | - |
| `[data-testid="assistant-message"]` with `data-turn-key`, `data-is-streaming`, `data-busy` | live app + browser | replies. One Code turn is several rows with one key, only the first has `data-is-streaming` | `streaming-mark` (a Chat row that says neither "true" nor "false"); no rows is a normal state |
| `[data-last-message]` on the last row, `[data-rs-index]` on every row | `data-last-message`: live Code tab of 6.28899.6 (issue #359) and of 20.3155.2 (run 3). `data-rs-index`: live app, Chat (rows 23 to 32 of 32 drawn) | `newest`, `newestDrawn`: all rows from the reply to the marked one have to be drawn. It is the first choice because the article of a long Code turn is on its first row only, which can be scrolled away at the end | `newest-mark` (neither this nor the next) |
| `[role="article"]` with `data-message-position` = `data-message-count` | static (`caeeae807`), NOT in any recording | the same, second choice | as above |
| Pages behind another tab stay mounted and have no client rects | live app | `shown()`, applied to every lookup of rows and controls | - |
| `[role="feed"]`, `[data-message-feed]`, `[data-testid="epitaxy-virtual-transcript"]` | live app, through `[data-find-provider-scope]`; `data-message-feed` static (`caeeae807`) | `transcript()`: the outermost one | - |
| `[data-testid="response-status-announcer"]` exists only in the active pane of a split view | live app; run 2: it sits inside the active pane's box and names that pane's session | `transcript()` picks the pane; falls back to the focus, then the last transcript with replies | - |
| `[data-testid="action-bar-read-aloud"][data-state]` = `idle` / `playing` / `paused`; `loading`, `loading_pause_ends_read` | live app; the two loading values static (`c3547e30a`) | `readAloud.*` in Chat and Cowork (Cowork static) | `read-aloud-state` (another value), `read-aloud` (a finished reply without the control 3 s later; not for a Code turn whose `turn.end.reason` is "error", which has none: run 3), `read-aloud-two` (two in one reply: none is chosen) |
| Placeholder on older rows: `data-press-renders-now`, no `data-state` | live app | `info()` answers `not-drawn`. What a press on it does was NOT measured, so it is not pressed | - |
| `[data-testid="epitaxy-read-aloud"]`, translated `aria-label`, no `data-state` | live app | `readAloud.*` in Code | as above |
| Component props `{label, icon}` over that button, `icon: "Pause"` while it plays (`playing: boolean` in 6.28899.6) | static (`cc341cf64`) | playing or not, in any language. `paused` is told from `idle` by the English label only. Without the props, or with them on a stale copy only: the exact labels `Read aloud`, `Pause`, `Resume`, anything else is unknown | `code-state` (no such props) |
| `[data-testid="transcript-tail-actions"]`: empty while a Code turn runs, holds the newest turn's actions at its end | live app | the newest Code reply counts as being written while its outlet holds no actions; the outlet's button | `code-outlet` (no outlet in a Code transcript) |
| Fiber props `turn.key`, `messageUuid` over the outlet's buttons | live check of 6.28899.6 ([CUSTOM_SHORTCUTS_ANCHORS.md](CUSTOM_SHORTCUTS_ANCHORS.md)); static on 20.3155.2 | which reply owns the outlet; other owner: refused; no fiber data: the reply that is known to be the newest | - |
| Turn props over the outlet's control: `turn.annotations.code` with `isTurnTail`, `isLast`, `isLatestTurn` | static (`cc341cf64`); run 2 (9 recordings, active and inactive pane): the control is there only after a turn's end, also with text before a tool; `isTurnTail` is `true` and so is `tail().newest`, which needs one of the other two. The recording looked for those two in the wrong place and shows `null` for them. Run 3: `isLast` and `isLatestTurn` both `true` at every end, also scrolled far up | `readAloud.tail()`: is this the newest reply's control while its row is not drawn | - (then it is not used) |
| `aria-disabled="true"` on an idle Read aloud button (`disabled` stays false) | static (`c3547e30a`, `cc341cf64`) | voice call: `unavailable` | - |
| `[data-cds="ChatComposer"]`, `data-busy` | live app, read without a visibility filter: `[true,false]` in a Code session is the Code composer and, by inference, the one of the Chat page mounted behind it. `data-busy` clears 0.3 to 1.1 s before a Code turn ends | `composer().known`, `.busy`: only shown composers of the pane, without `[data-cds-copy]` (inert stand-in, static `c7dbbaf55`) and `.epitaxy-side-chat` (static `c002e1f83`) | `composer` (a visible reply, no composer) |
| `[data-composer-card-holder]`, `data-voice-call`, `data-dictating` | Chat: holder and the absent attributes live; `data-dictating` set: run 2; `data-voice-call` set: static (`shared-21`). The Code composer has NO holder: one holder for two composers live, none in its chunk (`c33aef3f6`) | `composer().voiceCall`, `.dictating` | - |
| `[data-testid="dictation-finish"]`, `"dictation-cancel"`, `[data-cds="ChatComposerDictation"]`, `[data-mic-silent-short]` | run 2: Chat has `data-dictating`, `dictation-finish` and `ChatComposerDictation`, Code only `ChatComposerDictation`. `dictation-cancel` is in the bundle (`shared-21`) and was in neither; `data-mic-silent-short` static (`shared-21`) | `composer().dictating` | - |
| Props `{sessionId, entries}` of the component that draws a Code transcript (`isResponding` is beside them) | static (`cd220076c`); run 2: equal to the pane's id in the active and the inactive pane | `transcripts()[].id` | `pane-id` (a reply is being written in a Code pane without any id; a new session has none for about 1 s, before its first reply, which is normal) |
| `[data-session-id]` on the Code prompt box | static (`c33aef3f6`); run 2: the same id, missing for about 0.7 s in a new session | the same, second choice | as above |
| Announcer prop `conversationUuid` | live browser (missing for the first 0.3 to 1.8 s) and app; empty in Code | `transcripts()[].id` of a chat pane | - |
| A context value `{getToasts, subscribe}`; its entries have `id` and `uniqueKey`, for the limit `read-aloud-rate-limited` | static (`shared-0`, `c3547e30a`); the drawn toast has no key in the DOM (`shared-12`) | `readAloud.limitNotice()` | `notice-queue` |
| `[data-rs-index]`, `[data-autoscroll-container]` and its `scroll-padding-top` (45 px) | live app + browser | `rows.top()` | - |
| `lastMessage.metadata.received_message` | static | `rows.list()`: such a message gets `sender: null` | - |
| `__reactFiber$...`, `__reactContainer$...`, `HostRoot.stateNode.current` | live app; the container key from React itself | `fiberProps`, `fiberFind` | `fiber` (no root), `fiber-limit` (over 200000 nodes) |
| Row API: a prop `api` = `{items, scrollToIndex(i,{align}), getHighlightElements(i)}`; `items[].chain.messageUuids`, `chain.firstMessageUuid`, `lastMessage.sender`; `getHighlightElements(-1).scope` is the feed, `(i).active` the drawn row | live app (10 of 10 jumps by uuid landed); `scope` and the lower-case id comparison static (`c3547e30a`) | `rows.*`. Looked up on every call: the object is new on every render and indexes shift when older messages load (33 -> 307 rows) | `row-api`, `row-scroll` |
| Upstream's own jump keys: feature flag 2149681774 (`ccd_prompt_jump`), Alt+Up / Alt+Down. The page's GrowthBook client is a prop or context value `growthbook` with `isOn(id)` and `getFeatures()` | live app, client and flag read (`{"defaultValue": false}`, `isOn` false, 5195 flags); what the keys do is static (`cdfaeb9b2`) | `js/custom_shortcuts_page.js`: "Previous / Next own message" step aside when it is on. Bound to one of these two keys, the main process asks the page before it takes a press (`askUpstreamJumps` in `js/custom_shortcuts_main.js`). On was never seen live. When it is on for everybody, remove both actions | `[cdb-shortcuts] feature-flags` (client not found or it threw: counts as off) |
| Upstream's jump rule: a message is "here" while its start lies between 12 px above the scroller's top and 12 px below its `scroll-padding-top`; "next" does nothing within 12 px of the end | static (`cdfaeb9b2`, `kH` / `hD`) | the same rule in `js/custom_shortcuts_page.js` (`ownMessageTarget`) | - |
| Cookie `lastActiveOrg` | live app | `fetchTree` | `org-cookie` |
| `GET /api/organizations/<org>/chat_conversations/<id>?tree=True&rendering_mode=messages&render_all_tools=true&consistency=strong` | live app: HTTP 200 on four chats. 413 `conversation_too_large` static (`c18981515`) | `fetchTree` | `tree-shape` (no `chat_messages`) |

`feature:<id>` is not an anchor: a feature's own page script threw, or was defined without `start` / `stop`.

The Code tab has its own stand-in for actions that are not drawn yet, `[data-message-actions]` with a `button.sr-only` in it (static: `Dc` in `c39f31ec0`, used around a reply's action bar in `cd220076c`; no recording has it). An outlet that holds it counts as the end of a turn, and the Read aloud shortcut wakes it. Live probe: does a finished turn's outlet ever hold it, and does a hover draw the buttons?

`[data-deferred]` had 0 hits on the live page; the component is still in the bundle (`shared-8`). The helper uses it only to see that an outlet is not empty.

## Live probes still to do

- **A click on a placeholder** (`data-press-renders-now`) on an older row: does it play?
- **`[data-message-actions]`** in a finished turn's outlet, see above.
- Recipes 5, 6 and 9 below: voice call, a translated Code tab, the limit notice.

## What run 2 covered

2026-12-30, desktop app 20.3155.2:

- **Seen as described above:** panes and their ids (Code, also inactive), the outlet over a whole turn with text, tool and text, dictation in Chat and Code, jumps through 315 messages, the play state in Chat (5 automatic presses) and in Code (7), a window hidden for 11 minutes.
- **A new session** has no pane id for about a second; that is normal and logs nothing.
- **Limit:** pop-out windows ("Move to new window") have no helper, so no chat feature works there.
- **The chat header** is a `DIV[data-testid="chat-header"]` beside `main[data-conv-id]` in the desktop app and was a `header` in a browser. The helper does not use it; see [CHAT_EXPORT_ANCHORS.md](CHAT_EXPORT_ANCHORS.md).
- **Run 3** (same day and build): the Code list keeps its newest row in the page at 9,500 px distance; a turn that ends in an error goes on under a new key and has no Read aloud control. The helper sends the event `cdb-chat-refresh` so that an open settings page follows a switch flipped by its key (not seen live yet).
- **Open:** the probes above, Cowork, two chats side by side, the light theme, classic chats.

## Console recipes

With at least one chat feature on, in DevTools of the claude.ai view.

1. In a chat with a finished reply, and again in a Code session. Expected: the route, a key, `false`, `idle` (within about 1 s after opening), a composer with `known: true`:

```js
(() => { const k = __cdbChat, n = k.readAloud.newest(); return [k.routeKind(), n?.reply.key?.slice(-10), n?.reply.rows.length, n?.reply.writing, n && k.readAloud.info(n.button), k.composer()] })()
```

2. Row API, in a chat. Expected: the number of loaded rows, then `{ok: true}` and the chat scrolls to its first loaded message:

```js
(() => { const l = __cdbChat.rows.list(); return [l?.length, __cdbChat.rows.scrollTo(l[0].ids[0])] })()
```

3. The chat's data. Expected: `true` and a number of messages:

```js
await __cdbChat.fetchTree(__cdbChat.chatId()).then(r => [r.ok, r.reason, r.tree?.chat_messages.length])
```

4. While Claude writes, in both tabs; in the Code tab also while a command runs. Expected: `true`, `null`:

```js
(n => [n.reply.writing, n.button])(__cdbChat.readAloud.newest())
```

5. During a voice call. Expected: `voice-call`, `true`:

```js
[__cdbChat.readAloud.info(__cdbChat.readAloud.newest()?.button).reason, __cdbChat.composer().voiceCall]
```

6. Playing state in the Code tab (press Read aloud first; also once with claude.ai in another language). Expected: `playing`, and no `code-state` line:

```js
__cdbChat.readAloud.state(__cdbChat.readAloud.newest().button)
```

7. Panes, once in a chat, once in a Code session and once in a split view. Expected: one entry per visible transcript, each with its own id, no `pane-id` line (a new Code session: `null` for about 1 s, also without a line):

```js
__cdbChat.transcripts().map(t => [t.surface, t.id, __cdbChat.composer({ root: t.root })])
```

8. While dictating, in Chat and in the Code tab. Expected: `true`; afterwards `false`:

```js
__cdbChat.composer().dictating
```

9. The notice queue. Expected: `{ id: null }`, not `null`; with the limit notice on screen an id:

```js
__cdbChat.readAloud.limitNotice()
```

10. Rows. Expected: the loaded rows, and the row at the top edge:

```js
(() => { const l = __cdbChat.rows.list(), i = __cdbChat.rows.top(); return [l.length, i, l[i]?.sender, l[i]?.ids] })()
```

11. In a long Code session, scrolled far up. Expected: `newest: true` with the key of the last turn, and `true` for `newestDrawn` (the newest row stays in the page, run 3):

```js
[__cdbChat.readAloud.tail(), __cdbChat.newestReply()?.newestDrawn]
```

12. Upstream's jump keys. Expected `"off"`; `"on"` means that ours step aside; `"unknown"` while the page has no flags yet:

```js
__cdbCustomShortcuts.upstreamJumps()
```

Without a feature on, the raw anchors:

```js
({ rows: document.querySelectorAll('[data-testid="assistant-message"]').length, chat: [...document.querySelectorAll('[data-testid="action-bar-read-aloud"]')].map(b => b.dataset.state ?? (b.hasAttribute("data-press-renders-now") ? "placeholder" : "none")), code: document.querySelectorAll('[data-testid="epitaxy-read-aloud"]').length, tail: document.querySelectorAll('[data-testid="transcript-tail-actions"]').length, scope: document.querySelectorAll("[data-find-provider-scope]").length, holder: document.querySelectorAll("[data-composer-card-holder]").length, deferred: document.querySelectorAll('[data-cds="MessageActions"][data-deferred]').length })
```

Static, on a new extract (each must print at least one file):

```bash
for a in action-bar-read-aloud epitaxy-read-aloud transcript-tail-actions response-status-announcer data-composer-card-holder data-voice-call data-dictating data-find-provider-scope getHighlightElements epitaxy-virtual-transcript; do echo "$a: $(grep -lF -- "$a" tmp/ion-dist/assets/v1/*.js | wc -l)"; done
```
