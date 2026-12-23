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

Desktop side: `cdb-quick-write:status` / `:recheck` / `:run-setup` / `:set-upstream` in `js/extra_settings_main.js` (`__cdbEx_qwView`),
`quickWriteStatus` / `quickWriteRecheck` / `quickWriteRunSetup` / `quickWriteSetUpstream` in `js/extra_settings_bridge.js`, and the adapter's
`globalThis.__cdbQuickWrite.status()` / `.recheck()` / `.runSetup(id)`.

What the panel says about a desktop's limits comes only from the helper that runs there (`caps.notes`, `caps.setup`),
verbatim. Main adds why Quick write is off, refused keys, the last error, and two structural facts (`caps.keys`
`"chord"`, `caps.hud` `"host"`). "Run" sends a step id and never a command.

The panel opens only on a click on one of our marks. A dot on the heading mark means: a step is open, a key was
refused, or Quick write is off. The mark is there whenever `status().provided` is true, also with nothing else to say, and where the switch below is offered.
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
| `#general-desktop` | page `apply`, `ownBlock` | first section of Settings > Desktop app | The `section` warning is never logged. Our own heading with the switch for Anthropic's Wayland version is not drawn while upstream's section is absent (GNOME before the rollout): `general-desktop`. The flag can still be set under Settings > Extra > Anthropic |

None of the anchors is interface text, except the last-resort title. In another language a page that lost all the
others shows no mark.

## Warnings that mean an anchor moved

`console.warn("[cdb-quick-write-ui] anchor: <key>")`, once per key per page load. Page text never goes in.

| Key | Means |
|---|---|
| `section-props` | the section was found, but not by its component's props |
| `section` | Quick write runs, Settings > Desktop app is open, and the section was not found for 4 s |
| `general-desktop` | the switch for Anthropic's Wayland version is offered, the path is `/settings/desktop`, and neither upstream's section nor `#general-desktop` was there for 4 s. Not logged when the path or `[data-settings-group-title]` moved as well |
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

## The switch for Anthropic's own Wayland version

Where `status().upstream` is true (GNOME, and KDE without our adapter) upstream needs its rollout flag `3834698282`,
and without it draws no Quick write section. There main adds `rollout` to the view and the panel shows one switch,
off by default. The page puts a heading of its own (`.cdb-qw-own`) right after `#general-desktop`, with the same mark
and panel; when upstream's section is there, the mark and the panel move into it and the heading goes. With the flag on
in the running app, upstream's section gets 4 s to appear first.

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

Look at it on GNOME Wayland with `await window.cdbExtra.quickWriteStatus()`: `state: "upstream"` with `rollout`.

On X11 `state()` says `watching: false` and nothing is drawn. The harness
`scripts/tests/linux/test-quick-write-settings-icon.mjs` models the shape above.

## Build-time anchors of `fix_quick_write_wayland.nim`

**Re-checked on v19.56994.1 (2026-12-23), from the bundle; the run-time part above was not re-measured.** The local
SPA (`assets/v1/c71860c77-*.js`) still has the section and the three key rows. A moved anchor fails the build; the
shapes are in the patch header.

| What | v19.39161.7 | v19.56994.1 |
|---|---|---|
| Init gate | `if(Wayland){log;return}` | upstream waits for flag `3834698282`, then X11 start or its own Wayland route (`onWayland` chunk) |
| Settings gate | `if(Wayland)return unavailable` | `(!Wayland\|\|await <GNOME 46 to 50 or KDE portals>)&&await sableOtterAvailable()` |
| Rollout | none | `(!Wayland\|\|flag("3834698282"))` in the account gate that every Quick write consumer asks |
| Clipboard | 12 direct Electron calls | the controller's own field (`this.clipboard=<platform>.clipboard??<electron>.clipboard`) plus 3 direct uses |
| HUD window | `new BrowserWindow({...})` | `let n={...},a=this.platform.createWindow?.(n)??new BrowserWindow(n)`, same options |
| Key hint | `[holdTalk,holdCard].find(...)` | unchanged |
| Native methods | 19 | 21: `sableOtterAvailable`, `sableOtterReportTaps` (double tap, flag `4059587315`) |

Upstream's page shows the section with `sableOtter.needs` `"login"` or `"extension"` as a hint under "Dictate anywhere"
(texts `needs_login`, `needs_extension`). Only upstream's own Wayland route sets it; ours never does.
