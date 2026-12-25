# Custom Shortcuts Runtime Anchors

Anchors relied upon by [`js/custom_shortcuts_page.js`](../js/custom_shortcuts_page.js) (injected by [`patches/community/add_feature_custom_shortcuts.nim`](../patches/community/add_feature_custom_shortcuts.nim)) and verified against **upstream `6.28899.6`** (`ion-dist.asar`; Read Aloud / Voice Mode originally inventoried on `5.11492.5`; the Code tab Read Aloud rows were added on `6.28899.6` and checked live in a Code tab session, issue #359).

Remember: `claude.ai` itself is remote web code and can change independently of a `.deb` release. Every missing anchor in `custom_shortcuts_page.js` degrades to a short toast notice plus a deduped `[cdb-shortcuts]` warning line in DevTools and `claude-patches.log`.

**Local SPA re-checked on v20.3155.1 (2026-12-25), not live (an indication only, the page is remote claude.ai code):** every test id and attribute of the table below is in the SPA with the same counts as on v19.56994.1 (`action-bar-read-aloud` 1, `epitaxy-read-aloud` 1, `transcript-tail-actions` 1, `awaiting-turn-send-now` 1, `data-keyboard-shortcut-input` 5, `data-transcript-last-row-controls` 7, `data-transcript-tail-turn` 3, `transcript-after-rows` 12, `data-deferred` 12, `Show message actions` 4, `data-press-renders-now` 5, `onSendNow` 25; `Use voice mode` 3 -> 4, one more chunk `c9980f8d5-*` carries it), again except `new-chat-trigger` (0 hits). `globalShortcut` / `quickEntryShortcut` settings names, the two `globalShortcut.register` callers (Computer Use Escape `function Vbr(){if(!(Nbr||$_())){Wx=0;try{if(!u.globalShortcut.register(`; the Quick Entry wrapper `function f3s(e,t){let n=u.globalShortcut.register(`) and `initSableOtter(` (2 starts) are unchanged.

**Local SPA re-checked on v19.56994.1 (2026-12-23), not live:** all test ids and attributes of the table below are present (`action-bar-read-aloud` in `ca7219689-*`, `epitaxy-read-aloud` in `cc341cf64-*`, `transcript-tail-actions` in `cd220076c-*`, `awaiting-turn-send-now` in `c211aacaf-*`), except `new-chat-trigger`, which v19.39161.7 did not have either.

## Page-side anchors (`ion-dist.asar` / `claude.ai`)

| Action | Selector / Fiber Prop | Upstream Source (`5.11492.5`) | Fallback / Guard |
|--------|-----------------------|---------------------------------|------------------|
| **Read Aloud — button** | `[data-testid="action-bar-read-aloud"][data-state]` | `BV` (`shared-36`, `ca2ef848d`) renders `data-state` in `"idle" \| "playing" \| "paused" \| "loading"` | Fiber ancestor check (`onReadAloud` or `messageUuid` + `getText`), then `aria-label` `/^(Read aloud\|Pause\|Resume\|Stop)$/i` (`[cdb-shortcuts] read-aloud-testid-fallback` / `read-aloud-label-fallback`) |
| **Read Aloud — message scope** | `[data-testid="assistant-message"][data-is-streaming]` | Chat turn container (`c71860c77`, `shared-36`) | Prefers newest non-streaming reply; shows `"Wait for Claude to finish responding"` if only a streaming reply exists |
| **Read Aloud - Code tab button** | `[data-testid="epitaxy-read-aloud"]` (no `data-state`; `aria-label` `Read aloud` / `Pause` / `Resume`) | `ZVe` (`cac57de41`, `6.28899.6`) renders `SpeakAction {playing, label, "data-testid":"epitaxy-read-aloud"}` under a wrapper with props `{messageUuid, text}` where `messageUuid` is the turn's entry id (`n.entryId`, `kKe`, `cac57de41`; equal to the turn key in the live sample); the same testid already existed in `5.11492.5` (`c96d752d0`) | Playing state read from the fiber copy (current or `alternate`) whose `label` equals the live `aria-label` (a DOM node can point at a stale fiber); last resort `aria-label` `Pause`. The fiber fallback does NOT accept `{messageUuid, text}`: upstream's general action bar `IZ` (`cac57de41`) has those props without any Read Aloud |
| **Read Aloud - Code tab tail outlet** | `[data-testid="transcript-tail-actions"][data-transcript-last-row-controls]` inside `[data-transcript-tail-turn]` inside `[data-transcript-tail]` (under `[data-testid="transcript-after-rows"]`, sibling of `transcript-rows`) | Turn renderer `Ad` (`c2a04b80d`, `6.28899.6`) renders its `message-actions` inline only when no outlet element is given (`be?null:Fe`), else portals them; `elementFor` (`cac57de41`) returns the outlet only for the newest turn (`isLast && isTurnTail && !synthetic`); `vUe` creates the outlet and `placeIn` appends it to the tail turn (listens for `pointerenter`). Turns whose entry id is in upstream's excluded list get a detached holder instead (`A.includes(t.entryId)?a$e(k.get())`), so their actions are in no DOM and the toast is correct. Present since `5.11492.5` | Ownership is positive: the first `turn.key` and the first `messageUuid` (entry id) found on the fiber chains of the outlet's buttons are collected; the outlet is used only if the reply's `data-turn-key` equals either. If any key was found and none matches, or the reply has no `data-turn-key`, it is refused. Only with no fiber data at all, only the last `assistant-message` of its transcript (`[data-testid="epitaxy-virtual-transcript"]` / `[role="feed"]`) owns it. Deferred hydration also dispatches `pointerenter` on `[data-transcript-tail-turn]` |
| **Read Aloud — deferred actions** | `[data-cds="MessageActions"][data-deferred]`, `[data-testid="message-actions"][data-deferred]` | `S0` defers action buttons until hover/focus or `button.sr-only` (`Show message actions`) click | Dispatches `mouseover`/`pointerover`/`pointerenter`, clicks `.sr-only` while saving/restoring `document.activeElement`, polls up to `18` animation frames |
| **Voice Mode — start** | `button[aria-label="Use voice mode"]`; React fibers `qR` (`state === "idle"` + `onStart`) and `xR` (`items` with `icon: "Phone"` / `icon: "Voice"`) | `OR`, `kR`, `xR`, `qR` (`ca2ef848d`, `c4a9ee384`) | Tries `qR.onStart`, direct button click, `xR` `Phone` item, and finally pins `Voice` radio item and waits `400 ms` past `ER` mistap guard |
| **Voice Mode — mistap guard** | Composer mount / `startsVoice` flip settle delay (`350 ms`) | `ER` (`c4a9ee384`) | `VOICE_MISTAP_SETTLE_MS = 400` in `custom_shortcuts_page.js` checks for active voice bar and retries once if voice stayed idle |
| **Voice Mode — stop** | React fiber `qR` (`state === "active" \| "connecting"`, `onEnd` / `onCancel`) | `qR` (`c4a9ee384`) | DOM fallback looks for visible `Stop` / `Cancel` / `End voice mode` adjacent to microphone mute or held-voice controls (`[cdb-shortcuts] voice-active-dom-fallback`) |
| **New Voice Chat** | `globalThis.__cdbNavigation.getDispatcher(wc).dispatchNavigate("/new")` or `a[href="/new"]` / `[data-testid="new-chat-trigger"]` | `Navigation` plugin (captured by `add_feature_extra_settings.nim`) + sidebar link | Polls until `location.pathname` is `/new` (or `/`) and an idle voice starter renders, waits `400 ms` past mistap guard, then starts Voice Mode |
| **Send Now — queued message** | `button[data-testid="awaiting-turn-send-now"]` (`data-press-renders-now="true"`, `data-transcript-continues-turn=""`, `aria-busy` / `disabled` while sending) | `D` (`cf7fce8a8` in `6.28899.2`), rendered by Code (`ce461fba7`, `chord: false`), Chat (`c04a1223c`, no `chord`), and Cowork (`98e00d40...`) | Picks newest visible enabled button (skips buttons inside Settings dialog; reports busy/disabled cleanly without double-sending). Fallback matches React fiber `onSendNow` paired with `data-press-renders-now`/`data-transcript-continues-turn`/label (`send-now-fiber-fallback`), or visible button text `/^Send(?:\s+\d+)?\s+now$/i` ignoring `<kbd>` hints (`send-now-label-fallback`, also covers held-message banner CTAs in `cc43287c9`) |
| **Shortcut recorder lock** | `[data-keyboard-shortcut-input]` | Upstream shortcut recorder components (`shared-21`, `shared-36`) + Extra Settings `.cdbx-sc-pill` | `focusin`/`focusout` notifies `cdbExtra.customShortcutsRecording(bool)` so `before-input-event` and `globalShortcut` pause during recording (upstream's inputs: while focused; ours: only with `.cdbx-sc-recording`) |

### Code tab transcript tail (`6.28899.6`)

In the Code tab, when the transcript tail is mounted, the newest completed reply's action bar is not inside its `assistant-message`; it is portaled into the tail outlet above (`P5`, `cac57de41`). Order inside `[data-transcript-tail]` (a `flex-col` container): `transcript-trailing-slot`, then a wrapper holding `[data-transcript-tail-turn]` (`transcript-tail-slot`, then the outlet) and `transcript-tail-chrome` below it. When the trailing slot holds a question card or an in-flow tool card it is moved below the outlet's turn (`has-[.epitaxy-tool-card-in-flow]:order-last has-[.epitaxy-question-card]:order-last`). A busy (streaming) turn is not portaled. Streaming is judged per turn: with item granularity the turn renderer emits one `assistant-message` per item, all with the turn's `data-turn-key`, but only the first/only row carries `data-is-streaming` (`"data-is-streaming":b&&!L?T?"true":"false":void 0`, `b=a==="only"||a==="first"`, `c2a04b80d`). The slots:

- `[data-testid="transcript-before-cards"]` - before-trailing content.
- `[data-testid="transcript-trailing-slot"][data-transcript-cards]` - inline approvals and permission prompts (`[data-inline-approval-slot]` / `[data-approval-cluster-host]`), AskUserQuestion and plan approval cards (`.epitaxy-question-card`), tool cards in flow (`.epitaxy-tool-card-in-flow`).
- `[data-testid="transcript-tail-slot"]` - the live turn box `[data-turn-box]` (wrap-up recap, question and suggested next actions, e.g. the Auto-fix offer); fed by the `mcp__ccd_turn__wrap_up` / `WrapUp` tool (`c5da7eb42`) through `turnBoxSlotEl` (`cf74bc599`).
- `[data-testid="transcript-tail-chrome"]` - status lines.

Settled wrap-ups become their own transcript rows; older replies keep their action bar inline. Matching is by ownership, not position, so any content in these slots is covered.

## Cancel Quick write (build-time, main process)

Names as of v20.3155.1. Sub-patch B of `add_feature_custom_shortcuts.nim` keeps upstream's Quick write controller in `globalThis.__cdbQuickWriteController` and fails the build when one of these moves. `cancelQuickWrite()` in `js/custom_shortcuts_main.js` uses them.

| Anchor | Upstream shape |
|--------|----------------|
| Controller | two starts in `initSableOtterLinux`: `n.initSableOtter(new P(e,o),(async()=>!0))` (X11, and Wayland served by `fix_quick_write_wayland.nim`) and `r=new P(...t(e,o));n.initSableOtter(r,(async()=>!0))` (upstream's own Wayland route, KDE and GNOME). The same class, so one shortcut code for all. Since v20.3155.1 the function is the expression assigned to the export (`exports.initSableOtterLinux=async function(){...},exports.n=w`); v19.56994.1 declared it and exported it after (`}exports.initSableOtterLinux=ot`). B takes both |
| Cancel | `cancelQuietly(e){let t=this.close();"context"in t&&...emit("outcome",{...,cancelReason:e})}`, with the reason `"escape"` |
| What it does | `close()`: `toIdle()`, hides the bar or card, gives the focus back. `toIdle()`: stops the request timer and the microphone, `this.state={kind:"idle"},this.away=null,this.stopWatchingForeground(),this.disarm()` (`disarm()` sends `sableOtterSwallowOff`) |
| Running or not | `this.state.kind` is `"idle"`; `this.hold={key:"talk",from:0,until:null,strayed:!1}`, and per press `{key,from:Date.now(),until:null,strayed:!1}` (`until` is set on release) |
| Kept on by a double tap | `tapped(e)`: `this.hold={key:"dictate",from:Date.now(),until:null,strayed:!1,latched:!0}`. `nativeEvent()` ignores a stray key then, so `cancelQuickWrite()` sets `strayed` itself and calls `unlatch()` (`this.hold.until=Date.now(),this.emit("hold",{key:"dictate",down:!1})`) |
| A hold not started yet | `nativeEvent(e)` starts with `if(e.kind==="tap"\|\|e.kind==="second-tap")this.tapped(...)`; `e.kind==="stray"?(this.hold.strayed=!0,...)`, and `start(e,t){let n=this.hold;if(n.strayed)return"busy"` |

Not used on purpose: `escapePressed()`. While a dictation is cleaned up it types the raw words (`deliver(...,"stopped")`), and on a consent card it stores `never` for the app and sends the request.

Check: `grep -ao 'initSableOtter([^;]*)=>!0))' tmp/app.asar.contents/.vite/build/index*.js`, then `node scripts/tests/linux/test-quick-write-adapter.mjs` (it cancels on upstream's real controller).

## Stop Computer Use (build-time, main process)

Names as of v20.3155.1 (v19.56994.1 in brackets; shapes identical). Sub-patch C of `add_feature_custom_shortcuts.nim` adds `globalThis.__cdbCuStopAll=e=>Mbr?Bbr(Mbr,e):[];` right after `zbr` (`Uwr?Qwr(Uwr,e):[]` after `Zwr`) and fails the build when one of these moves. `stopComputerUse()` in `js/custom_shortcuts_main.js` calls it with a log prefix and counts the session ids it returns.

| Anchor | Upstream shape |
|--------|----------------|
| Escape handler | `function Lbr(){Wx>0?Wx--:zbr()}` (`Ywr`, `TO`, `Zwr`) |
| Its stop | `function zbr(){Mbr&&Bbr(Mbr,"[cu-esc] escape pressed")}` (`Zwr`, `Uwr`, `Qwr`) |
| Stop every holder | `function Bbr(e,t){let n=C2.currentHolder,r=[];n&&(...e(n),r.push(n));for(let{sessionId:i}of C2.currentAppHolders)...;return r}` (`Qwr`, `bS`): the lock holder, then each session that holds a single app |
| Stop callback | `function Wbr(e){Mbr=e,C2.on("cuLockChanged",Ubr),Ubr()}` (`nTr`, `tTr`), called once while the main window is set up. The callback stops the session in the local Cowork manager and in the Code manager (each ignores an id it does not know), releases a cloud session's hold with reason `"esc"`, tells the page, and ends the session's Computer Use grants |

Check: `grep -ao 'function [A-Za-z0-9_$]*(){[^{}]*escape pressed[^{}]*}' tmp/app.asar.contents/.vite/build/index*.js` must print one line.

## `[cdb-shortcuts]` warning keys

Any of these once-per-page lines in DevTools or `logs/claude-patches.log` indicates an upstream selector/fiber drift worth auditing:

- `read-aloud-testid-fallback` — `data-testid="action-bar-read-aloud"` moved; fell back to React fiber props.
- `read-aloud-label-fallback` — both testid and fiber props missed; fell back to `aria-label`.
- `read-aloud-missing-after-hydrate` / `read-aloud-missing` — assistant reply lacked any discoverable Read Aloud trigger.
- `voice-active-dom-fallback` — active voice pill fiber (`state`/`onEnd`) moved; fell back to adjacent mic-button DOM check.
- `voice-button-missing` / `new-voice-button-missing` — no Voice Mode button/fiber found on the active chat route.
- `new-chat-nav-missing` / `new-chat-timeout` — navigating to `/new` failed or timed out waiting for the new-chat voice button.
- `send-now-fiber-fallback` — `data-testid="awaiting-turn-send-now"` moved; fell back to React fiber `onSendNow` + button marker/label.
- `send-now-label-fallback` — matched `"Send now"` / `"Send N now"` via visible button text (testid/fiber absent, or held-message banner CTA).

## DevTools console verification recipes

Run inside a live Claude window with DevTools enabled, once in a Chat conversation AND once in a Code tab session (the Code tab uses a different Read Aloud button and moves the newest reply's actions into the tail outlet):

```js
// 1. Inspect detected DOM & state snapshot
window.__cdbCustomShortcuts.state()

// 2. Dry-check selectors in an open conversation with at least one reply
({
  assistantTurns: document.querySelectorAll('[data-testid="assistant-message"]').length,
  readAloudButtons: document.querySelectorAll('[data-testid="action-bar-read-aloud"], [data-testid="epitaxy-read-aloud"]').length,
  codeTailOutlets: document.querySelectorAll('[data-testid="transcript-tail-actions"]').length,
  codeTailReadAloud: document.querySelectorAll('[data-testid="transcript-tail-actions"] [data-testid="epitaxy-read-aloud"]').length,
  deferredBars: document.querySelectorAll('[data-cds="MessageActions"][data-deferred], [data-testid="message-actions"][data-deferred]').length,
  voiceButtons: document.querySelectorAll('button[aria-label="Use voice mode"]').length,
  sendNowButtons: document.querySelectorAll('button[data-testid="awaiting-turn-send-now"]').length,
  recorders: document.querySelectorAll('[data-keyboard-shortcut-input]').length
})

// 3. Test live trigger (with at least one completed reply or queued message)
await window.__cdbCustomShortcuts.trigger("readAloud")
await window.__cdbCustomShortcuts.trigger("sendNow")
```

## Quick write hold keys (main process)

`js/custom_shortcuts_main.js` reads three names of upstream's settings in `claude_desktop_config.json` under `preferences`
(v20.3155.1, unchanged since v19.56994.1): `sableOtterDictateHold`, `sableOtterTalkHold`, `sableOtterCardHold`, with upstream's defaults
`right-control`, `right-control+right-shift`, `right-option`, and `sableOtterEnabled` ("Dictate anywhere"). The other
Quick write preferences (`sableOtterMuteAudio` among them, shown on Linux since v20.3155.1) are not read here. They are used for
the page only: while Quick write runs, the adapter gets the keys from upstream's controller (`sableOtterSetKeys`). If a name
moves, the rows show the default instead of the menu's key while Quick write is off, and on X11. Upstream's list of key
names is the enum with `"right-control+right-shift","off"`; a new name there needs a line in `HOLD_MODS`.

```sh
python3 -I - tmp/app.asar.contents/.vite/build/index*.js <<'PY'
import re, sys
for f in sys.argv[1:]:
    s = open(f, encoding="utf8", errors="replace").read()
    for m in re.finditer(r'sableOtter(?:Talk|Card|Dictate)Hold:"[^"]*"|\["fn",[^\]]*\]', s): print(m.group(0))
PY
```

## Global keys on KDE Plasma Wayland

Why they do not go through `electron.globalShortcut` (checked on Electron 45.8.2, Chromium 156.0.8078.159 as in v19.56994.1; the three source files are the same as in 45.7.0):

- Electron builds the portal id from `extensions::Command::AcceleratorToString(accelerator)` (`shell/browser/api/electron_api_global_shortcut.cc`, `GlobalShortcut::Register`). `ui/base/accelerators/command.cc` returns `""` for every key it does not list: function keys, numpad, `Return`, `Backspace`, `Plus` and most signs. All of them share one id.
- `global_accelerator_listener_linux.cc` (`OnListShortcuts`) skips `BindShortcuts` when that id is listed, so KDE keeps the first key. `isRegistered()` answers for the shared id too.
- Quick Entry and Dictation use the same path: a change from one function key to another has the same defect there. Not patched.

Our path: component `claude-custom-shortcuts[-<profile>]`, one action `_k_session:claude-<slug>` per action (never written to `kglobalshortcutsrc`), D-Bus client from `js/kde_global_shortcuts_rebind.js`. On a new Electron, look at both files above again; when the id carries every key, only the owner check still needs this path.

**Load-bearing settings names (v20.3155.1, unchanged since v19.56994.1), check on every new version:** `globalShortcut` (top level, a string; used while native Quick Entry is not available, as on Linux) and `preferences.quickEntryShortcut` (`{accelerator}`) in `claude_desktop_config.json`; also `preferences.quickEntryDictationShortcut`. An old portal entry is removed only for the exact key of a custom Global action, after claude.ai is loaded, and when upstream neither has registered nor has set that key. These names are the real guard: on a normal Wayland start upstream registers Quick Entry only after the main page has loaded and the window has the focus, later than our cleanup can run (`("ready_shortcuts_registered")` is a timing mark, not a guarantee). If upstream renames them to something without "shortcut" or `accelerator`, Quick Entry's stored entry can be removed again. Check: `grep -aoh 'globalShortcut:D()[^,}]*\|quickEntryShortcut:[A-Za-z_$]*(\[[^]]*' tmp/app.asar.contents/.vite/build/index*.js | sort -u` must still show both; the default key `Ctrl+Alt+Space` is reserved in `js/custom_shortcuts_main.js`. Upstream's callers of `globalShortcut.register` (two sites: Escape for Computer Use, and one wrapper for Quick Entry, dictation and artifact apps) are unchanged since v19.39161.7 (re-checked on v20.3155.1: the same two, names `Vbr` and `f3s`); a new caller needs its settings name here. "Reopen Closed Window" (Ctrl+Shift+T) is a menu key, not a global one, and is reserved too.
