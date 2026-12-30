# Quick write settings mark - upstream anchor inventory

**Measured live against Claude Desktop 19.39161.7** (2026-12-22, X11, 1P Free account, en-US), cross-read with
the ion-dist SPA of the same release (component `gP` in `assets/v1/c71860c77-*.js`, feature `sableOtter`). The live
page is newer than ion-dist: only the live page gives the key rows a DOM id.

This covers [`fix_quick_write_settings_icon.nim`](../patches/linux/fix_quick_write_settings_icon.nim), which injects
[`quick_write_settings_icon_main.js`](../js/quick_write_settings_icon_main.js); main inserts the stylesheet and runs
[`quick_write_settings_icon_page.js`](../js/quick_write_settings_icon_page.js) in every https claude.ai / claude.com
page on `dom-ready`. It installs only where `window.cdbExtra.quickWriteStatus` exists (the main view's preload), and
observes the page only on a Wayland session with the Quick write adapter present.

**None of these anchors ship in the desktop `app.asar`.** They are remote claude.ai code, so a green build says
nothing about them. A missing one logs one line per page load in `claude.ai-web.log` and that part is not drawn.

Desktop side: `cdb-quick-write:status` / `:recheck` / `:run-setup` / `:set-upstream` / `:set-route` in `js/extra_settings_main.js` (`__cdbEx_qwView`),
`quickWriteStatus` / `quickWriteRecheck` / `quickWriteRunSetup` / `quickWriteSetUpstream` / `quickWriteSetRoute` in `js/extra_settings_bridge.js`, and the adapter's
`globalThis.__cdbQuickWrite.status()` / `.recheck()` / `.runSetup(id)`. The user's own hold keys: `view.keysPage` (the button that calls
`window.__cdbExtraOpen("shortcuts")` of `js/extra_settings_page.js`) and `view.resets` (`cdb-shortcuts:hold-bind` with an empty key).

What the panel says about a desktop's limits comes only from the helper that runs there (`caps.notes`, `caps.setup`),
verbatim. Main adds why Quick write is off, refused keys, the last error, and two structural facts (`caps.keys`
`"chord"`, `caps.hud` `"host"`). "Run" sends a step id and never a command.

The panel opens only on a click on one of our marks. A dot on the heading mark means: a step is open, a key was
refused, or Quick write is off. The mark is there whenever `status().provided` is true, also with nothing else to say, and where the choice or the switch below is offered.
Every "Run" goes through main's own native question (`__cdbEx_confirm`), and a step then rests for 5 s. Texts reach the
page with the home directory as `~` and other absolute paths as their file name.

Escape: the page script has no capture-phase or document-wide key listener. Its one handler that stops the event sits on
our panel, so only Escape with the focus inside the open panel closes the panel. That relies on upstream's dialogs
closing on a bubble-phase `keydown` of the document (Base UI, read in the ion-dist SPA of v19.39161.7); if upstream moves
that to the capture phase, Escape in the panel closes Settings as well.

## The section (Settings > Desktop app)

```
section#<a>[data-settings-section-titled]
  div[data-settings-group-header]
    div > div.flex.items-center.gap-xs
      h3[data-settings-group-title]   "Quick write"
      span[data-cds=Badge]            "Beta"
      (our heading mark)
  (our panel)
  div.settings-group-body
    div[data-settings-row]            Dictate anywhere
    div[role=group][aria-labelledby=<b>-dictate]
      div#<b>-sableOtterDictateHold[data-settings-row]
        div[data-settings-text]
        div[data-settings-control]    (our key mark) + the dropdown
      div[data-settings-row]          Clean up dictation
    div[role=group][aria-labelledby=<b>-write]
      div#<b>-sableOtterTalkHold[data-settings-row]
      div#<b>-sableOtterCardHold[data-settings-row]
      ...
    div[role=group][aria-labelledby=<b>-general]
```

`<a>` and `<b>` are React ids and change on every mount. With "Dictate anywhere" off only its own row is there.

## Anchors

| Anchor | Where | Measured | If it breaks |
|---|---|---|---|
| `[data-settings-group-title]` | page `TITLE`; also "Settings is open" | every titled settings group | Silent: nothing is drawn. Recipe 1 |
| Fiber props `appPreferences` + `stringsDelivered` on an ancestor of the title | page `findTitle` | 7 hops up, `{appPreferences, stringsDelivered, dictationOnly}` | Falls back to the groups `<b>-write` and `<b>-general`, then to the English title: `section-props` |
| Parent of the title holds the "Beta" pill (a next sibling) | page `apply` | `flex items-center gap-xs self-start` | The mark goes inside the title element instead |
| `[data-settings-group-header]` | page `HEADER` | direct child of the section | `header`; the section's child that holds the title is used |
| Row id `...-sableOtterDictateHold` / `-sableOtterTalkHold` / `-sableOtterCardHold` | page `findRows` | the three key rows | Falls back to the fiber prop `prefKey` (3 hops up), then to the row's position in its group: `row-id` |
| `[data-settings-control]` in the row | page `CONTROL` | flex box around the dropdown | `control-<role>`; no mark on that row |
| Group `[aria-labelledby$="-dictate"]` / `[aria-labelledby$="-write"]` | page `groupOf` | see above | Only the `row-*` warnings and the last fallbacks depend on it |
| `#general-desktop` | page `apply`, `ownBlock` | first section of Settings > Desktop app | The `section` warning is never logged. Our own heading with the choice and the switch for Anthropic's Wayland version is not drawn while upstream's section is absent (Anthropic's version in use before its rollout): `general-desktop`. The flag can still be set under Settings > Extra > Anthropic, the choice only by hand (`quickWriteRoute`) |

None of the anchors is interface text, except the last-resort title. In another language a page that lost all the
others shows no mark.

## Warnings that mean an anchor moved

`console.warn("[cdb-quick-write-ui] anchor: <key>")`, once per key per page load. Page text never goes in.

| Key | Means |
|---|---|
| `section-props` | the section was found, but not by its component's props |
| `section` | Quick write runs, Settings > Desktop app is open, and the section was not found for 4 s |
| `general-desktop` | a heading of ours is wanted (`view.own`), the path is `/settings/desktop`, and neither upstream's section nor `#general-desktop` was there for 4 s. Not logged when the path or `[data-settings-group-title]` moved as well |
| `header` | the section has no `[data-settings-group-header]` around its title |
| `row-id` | the key groups are there, but no row id ends in a preference name |
| `row-dictate`, `row-talk`, `row-card` | a mark is wanted on that key and its row was not found |
| `control-dictate`, `control-talk`, `control-card` | that row has no `[data-settings-control]` |
| `status` | the status channel failed or was refused (ours, not upstream's) |
| `error` | the script threw; everything of ours was removed |

## Console recipes (DevTools in the main view, Settings > Desktop app open)

```js
// 1. The section and its parts.
const t = [...document.querySelectorAll('[data-settings-group-title]')].find(x => x.textContent === 'Quick write');
const s = t.closest('section');
[...s.children].map(c => c.tagName + (c.className ? '.' + c.className.slice(0, 40) : ''));
!!t.closest('[data-settings-group-header]'), t.nextElementSibling?.dataset.cds   // true, "Badge"

// 2. The component props above the title: expect {appPreferences, stringsDelivered, ...} within 60 hops.
const fib = n => n[Object.keys(n).find(k => k.startsWith('__reactFiber$'))];
for (let f = fib(t), i = 0; f && i < 60; f = f.return, i++)
  if (f.memoizedProps && 'stringsDelivered' in f.memoizedProps) { console.log(i, Object.keys(f.memoizedProps)); break; }

// 3. The key rows (Dictate anywhere on): expect three, each with a control box.
[...s.querySelectorAll('[data-settings-row][id*="sableOtter"]')].map(r => [r.id, !!r.querySelector('[data-settings-control]')]);

// 4. What the page script sees, and what main answers.
window.__cdbQuickWriteUi?.state();
await window.cdbExtra.quickWriteStatus();
```

## When the section is there at all

Upstream draws it only while `getSupportedFeatures().sableOtter.status` is `"supported"`. The page reads that once per
load and again after `supportedFeaturesChanged`. The adapter answers yes while open setup steps are the only obstacle,
so a needed step can be seen. A desktop that nobody serves shows no section, and nothing of ours; the
reason is then only in `--diagnose` and the log. Our "off" state is seen when the helper stopped working after page
load, until the next page load or feature refresh.

## The choice between the two versions

Where `status().choice` is true (our helper runs and Anthropic's version supports the desktop) main adds `route` to the
view: two radio buttons, saved as `quickWriteRoute.<kde|gnome>`, applied at the next start. It is there whichever version
runs and whatever the rollout flag says. The adapter decides like upstream does, so these three facts of the bundle must
be compared on every update (v20.10192.0 names; unchanged since v19.56994.1):

| What | Upstream | Ours (`js/quick_write_wayland.js`) |
|---|---|---|
| Desktop | `e1()`: `XDG_CURRENT_DESKTOP` upper-cased, split on `:`, `KDE` before `GNOME`; unset with `KDE_FULL_SESSION` = kde | `deskKey()` |
| GNOME versions | `zHa=["46","47","48","49","50"]`, compared with the major of claude-native's `sableOtterGnomeVersion()` in `VHa()` | `GNOME_THEIRS`, `canAnthropic()` |
| KDE | `VHa()` asks the portals (`Won()`: RemoteDesktop 2 or newer, Clipboard) when it starts | counted as yes |

Recipe: `grep -aohE '=\["46"[^]]*\]' tmp/app.asar.contents/.vite/build/index*.js` and
`grep -aohP '.{20}sableOtterGnomeVersion.{200}' tmp/app.asar.contents/.vite/build/index*.js`.

## The switch for Anthropic's own Wayland version

Where Anthropic's version is the only one (`status().upstream`: GNOME 46 to 50, and KDE without our adapter) or the one
chosen, upstream needs its rollout flag `3834698282`, and without it draws no Quick write section. There main adds
`rollout` to the view and the panel shows one switch, off by default.

The page puts a heading of its own (`.cdb-qw-own`) with the text `view.own` right after `#general-desktop`, with the same
mark and panel; when upstream's section is there, the mark and the panel move into it and the heading goes. Unless the
flag is off in the running app, upstream's section gets 4 s to appear first. `view.own` is set where upstream may have no
section: Anthropic's version in use, or ours chosen and not able to work.

- On writes `growthbookOverrides["3834698282"] = true` to `claude-desktop-extra.json`, off removes it: the same entry
  and writer as Settings > Extra > Anthropic (`cdb-flags:set` / `:unset`). No gate is rewritten. `.jsonc` wins and locks.
- Offered unless Anthropic has the flag on for the account and nothing local overrides it. With both on, Off removes
  the local entry: the mark and the panel go, Quick write stays.
- When it applies (v19.56994.1, from the bundle): the override is merged at every flag load, which is app start, each
  hour (`36e5`) and an account change. The controller waits for the flag (`at()`), and its re-evaluation also listens
  to it, so either direction works without a restart at the next load; a restart applies it at once.
- The extension is written when the controller starts listening (`setConfig` -> `sableOtterStart` -> `setUp()`): the
  flag, "Dictate anywhere" (`sableOtterEnabled`, stored per profile, not per session type) and one hold key that is not
  "off". Where that preference is on already, from X11 for example, it happens as soon as the flag is read, without a
  further step. The panel says so when `preferences.sableOtterEnabled` in `claude_desktop_config.json` is `true`, and
  words both cases otherwise. Nothing in the bundle removes the extension.
- The flag alone is not enough: the account gate also asks the value flag `982984741` and the managed setting
  `quickWriteEnabled`.

Look at it on GNOME Wayland with `await window.cdbExtra.quickWriteStatus()`: `state: "upstream"` with `rollout`. On KDE Plasma 6.6+: `route`.

On X11 `state()` says `watching: false` and nothing is drawn. The harness
`scripts/tests/linux/test-quick-write-settings-icon.mjs` models the shape above.

## Build-time anchors of `fix_quick_write_wayland.nim`

**Re-checked on v20.10192.0 (2026-12-30), from the bundle; the run-time part above was not re-measured.** The local
SPA (`assets/v1/c71860c77-*.js`) still has the section, its props (`appPreferences`, `stringsDelivered`, `dictationOnly`)
and the three key rows. A moved anchor fails the build; the shapes are in the patch header.

v20.10192.0 keeps every shape of the v20.3155.1 column. Only the minifier's spelling differs: an arrow function as an
argument has no parentheses around it (`initSableOtter(new P(e,o),async()=>!0)`, `find(e=>e!=="off")`,
`("sableOtterCanLatch",()=>...)`), and `await(x?.())` is `await x?.()` (Settings gate). The patterns take both; the
Settings pin in `predicate-consumers.json` takes the new one.

| What | v19.39161.7 | v19.56994.1 | v20.3155.1 |
|---|---|---|---|
| Init gate | `if(Wayland){log;return}` | upstream waits for flag `3834698282`, then X11 start or its own Wayland route (`onWayland` chunk) | unchanged, but the function is now the expression assigned to the export (`exports.initSableOtterLinux=async function(){...}`), not a declared one exported after it |
| Settings gate | `if(Wayland)return unavailable` | `(!Wayland\|\|await <GNOME 46 to 50 or KDE portals>)&&await sableOtterAvailable()` | unchanged; the answer adds `canMute:!0` on every platform, which shows upstream's "mute" row (`sableOtterMuteAudio`) on Linux |
| Rollout | none | `(!Wayland\|\|flag("3834698282"))` in the account gate that every Quick write consumer asks | unchanged |
| Clipboard | 12 direct Electron calls | the controller's own field (`this.clipboard=<platform>.clipboard??<electron>.clipboard`) plus 3 direct uses | unchanged |
| HUD window | `new BrowserWindow({...})` | `let n={...},a=this.platform.createWindow?.(n)??new BrowserWindow(n)`, same options | unchanged |
| Key hint | `[holdTalk,holdCard].find(...)` | unchanged. The patch makes it `.map(...).find(Boolean)`: the text comes from `keyHint()`. Upstream words its own names through a map (`Ge(e)=Me[e]??e`) and shows any other text as it is, one cap per `+`; an own key such as `F8` or `left Ctrl+right Shift` relies on that | unchanged (the map is `Le` now) |
| Native methods | 19 | 21: `sableOtterAvailable`, `sableOtterReportTaps` (double tap, flag `4059587315`) | 23: `sableOtterMuteOthers(on)`, `sableOtterIsMuting()`, see below |

**Mute audio while dictating (v20.3155.1).** With the preference `sableOtterMuteAudio` (default `true`) and no screen
reader running, the controller's speech start calls `sableOtterMuteOthers(!0)` once the microphone is open, and
`sableOtterMuteOthers(!1)` when it closes; it registers a quit step `sable-otter-unmute` once that calls
`sableOtterMuteOthers(!1)` and then waits up to 3 s while `sableOtterIsMuting()` is true. Both are synchronous methods
of claude-native; the Linux binding implements them with libpulse (`pa_context_set_sink_mute_by_name`, loaded as
`libpulse.so.0`), independent of X11. Upstream's own Wayland route passes them through unchanged (`{...e,...c}`), and so
does the adapter (`REAL`). Without them in claude-native the adapter's own pair mutes nothing and answers `false`, so
the unmute returns at once.

Upstream's page shows the section with `sableOtter.needs` `"login"` or `"extension"` as a hint under "Dictate anywhere"
(texts `needs_login`, `needs_extension`). Only upstream's own Wayland route sets it; ours never does.

**Events (v20.10192.0).** The controller's `emit()` hands its listeners to a shared function of the main chunk
(`t.BRn(this.listeners[e]??[],[n],<log>)`), which calls each one and logs one that throws. The harness runs that function
from the extract (`emit` in `realController()` of `test-quick-write-adapter.mjs`); a moved one stops `[R]` with
"the controller's emit()" or "the controller's listeners hear nothing".

## The bar's own process (GNOME)

**Re-checked in Claude Desktop 20.10192.0** (`launcher.js`, controller chunk `index.chunk-k8jafd3g.js`; names change per release). The page script of the card is minified since v20.3155.1 (`el("span","cap",e)`); the class names are unchanged.

[`fix_quick_write_hud_host.nim`](../patches/linux/fix_quick_write_hud_host.nim) puts
[`quick_write_hud_host.js`](../js/quick_write_hud_host.js) behind `process.env.CDB_QW_HUD_HOST==="1"` at the head of
`launcher.js`. `hostedWindow()` in [`quick_write_wayland.js`](../js/quick_write_wayland.js) is what upstream's HUD class
gets for its window on GNOME.

| Anchor | Used for | If it breaks |
|---|---|---|
| `launcher.js` starts with `"use strict";`, holds `require("./index.pre.js")` once and is package.json's `main` | build time: the insertion point ahead of userData, lock and crash reporter | The patch fails the build. Not checked by it: another `main` |
| Window members of the HUD class: `isDestroyed isVisible isFocused show showInactive hide focus destroy setBounds setShape setIgnoreMouseEvents setAlwaysOnTop getNativeWindowHandle on` | `hostedWindow()` | A new one throws: "HUD window failed to open" in `main.log`, no bar |
| `webContents` members: `on once send focus isDestroyed setBackgroundThrottling setWindowOpenHandler loadURL ipc.handle ipc.removeHandler ipc.on ipc.removeAllListeners session.protocol.isProtocolHandled session.protocol.handle` (class, page loader, page bridge) | the same | the same |
| Page scheme `claude-ui-generated`, a self-contained page (`default-src 'none'`, font as `data:`) | registered in the bar's process, served from the app | The page does not load: `[quick-write]` load error, no bar |
| The page bridge's sender check: `senderFrame.url` / `.parent` / `.top` / `.origin`, `processId`, `frameId` | rebuilt in `call()` | Buttons on a card do nothing; `did not pass origin validation` |
| `render-process-gone` on the page: the card is cancelled and the window destroyed | how the bar reports that it died or got no keyboard | A card that stays "open" without a window |
| Class names `.foot > .cap` and `.taps` on a card | the key names are hidden (`CSS`) while the card does not have the keyboard, because GNOME then sends those keys to the app | The names are always there |
| The page's `render` message: an object with `buttons` (array), `keys` (array) and `bodyKind` (`"draft"`, `"kept"`) | `hostedWindow()` gives a card the keyboard when it has a button, is not `"kept"`, and the controller wants `return` taken (`sableOtterSwallow`) | The card takes clicks only, and Enter goes to the app and overwrites a selection |
| The controller acts on the release of a taken key (`swallowed(vk, down)`), not sooner than 500 ms after the card came up | the host reports press and release | Enter on a card does nothing |

Anthropic's GNOME Shell extension does nothing unless a program owns `com.anthropic.Claude.Dictation`. claude-native
takes that name in `sableOtterGnomeStart`; the only caller is the chunk with `exports.onWayland`, which
`initSableOtterLinux` loads only without our native object (checked by `[R]` in `test-quick-write-adapter.mjs`).

```sh
B=tmp/app.asar.contents; C=$(grep -al 'exports.initSableOtterLinux=' $B/.vite/build/index*.js)
grep -o '"main": *"[^"]*"' $B/package.json                    # .vite/build/launcher.js
grep -c 'require("./index.pre.js")' $B/.vite/build/launcher.js  # 1
grep -aoE '(claude-ui-generated://page|el\("div","(foot|taps)"\)|el\("span","cap",[A-Za-z0-9_$]+\))' $C | sort | uniq -c   # all four
grep -aoE 'createWindow\?\.\([A-Za-z0-9_$]+\)\?\?new.{0,1600}' $C   # read the calls on the new window
grep -aoE '(bodyKind:"(draft|kept)"|swallowed\([A-Za-z0-9_$]+,[A-Za-z0-9_$]+\)\{if)' $C | sort | uniq -c   # all three
grep -l 'sableOtterGnomeStart' $B/.vite/build/*.js   # one chunk, the one with exports.onWayland
```
