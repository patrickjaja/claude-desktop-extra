# Panel tabs - upstream anchor inventory

**Validated live against Claude Desktop 18.19841.1** (2026-12-03, 1P claude.ai, Code tab, GNOME Wayland).

Panel tabs no longer draws a tab bar of its own. It switches the Code tab's side panel to upstream's own
tabbed mode, which the claude.ai SPA ships on Linux but leaves off behind a server gate. In 1P mode every
anchor below is remote claude.ai code: none of them occurs in the desktop `app.asar`, so the release check
there is the console recipes below. In 3P mode the main window (`app://localhost`) renders the local
`resources/ion-dist.asar` that ships in the package, so a desktop bump can move the store fields there:

```sh
grep -ao 'sidePanelTabbed:[^,]*,sidePanelServed:[^,]*' <extract>/usr/lib/claude-desktop/resources/ion-dist.asar
# 18.19841.1, 2 hits: sidePanelTabbed:C,sidePanelServed:S and the store initialiser
# sidePanelTabbed:e?.sidePanelTabbed??!1,sidePanelServed:e?.sidePanelServed??!1
# 19.56994.1, 3 hits: the defaults sidePanelTabbed:!1,sidePanelServed:!1, the store factory's
# sidePanelTabbed:r,sidePanelServed:i and its caller sidePanelTabbed:m,sidePanelServed:p
```

**Local ion-dist re-checked statically on v19.56994.1 (2026-12-23), not live:** the store factory now takes both
values as arguments (`function tq({host:e,persistKey:t,hasSidePanes:n=!0,sidePanelTabbed:r=!1,sidePanelServed:i=!1,...})`).
It still copies them into the store state once, and consumers still read the state (`function l2(e){return e.sidePanelServed}`).
The caller also passes `mountedSidePanel:{tabbed:m}`, fixed when the panel mounts: check live that `setState` still
switches the mode. `epitaxy.sidePaneStore.v1`, `data-pane-root`, `data-route-scope`, `data-code-theme-ground`,
`data-pane-strip-ground`, `data-pane-corner-row` and the gate name `__gb__2285377532` are all still there.

**Local ion-dist re-checked statically on v20.3155.1 (2026-12-25), not live:** the `sidePanelTabbed:[^,]*,sidePanelServed:[^,]*` grep on `ion-dist.asar` prints the same four lines as on 19.56994.1 (`sidePanelTabbed:m,sidePanelServed:p`, `sidePanelTabbed:!1,sidePanelServed:!1`, `sidePanelTabbed:r=!1,sidePanelServed:i=!1`, `sidePanelTabbed:r,sidePanelServed:i`); `function tq({host:e,persistKey:t,hasSidePanes:n=!0,sidePanelTabbed:r=!1,sidePanelServed:i=!1,...})` and `mountedSidePanel:{tabbed:` (1 hit) are unchanged. `epitaxy.sidePaneStore.v1` 31, `data-route-scope` 3, `data-code-theme-ground` 10, `data-pane-strip-ground` 7, `data-pane-corner-row` 85, `__gb__2285377532` 1, `--strip-end-ground` 2, `--code-theme-sunk-bg` 6 and `--code-theme-raised-bg` 2 hits are as before (`data-pane-root` 169 -> 171). Whether `setState` still switches the mode needs the live console recipe. `test-panel-tabs-main.mjs`: 55 passed.

## Mode switch (`js/panel_tabs_upstream.js`)

| Anchor | What we rely on | If it moves |
|---|---|---|
| Side-pane store | An object with `getState()` / `setState()` whose state has `sidePanelTabbed` and `tileLayout` (skipping stores with `hasSidePanes: false` such as popouts and project threads) | `[cdb-tabs] store-missing` warning; the panel stays tiled |
| Store reachable from React | Found by walking `fiber.return` from `[data-pane-root]`, `[data-route-scope]`, `textarea` or `[contenteditable="true"]`, checking `memoizedProps`, `.value`, `.store` and `.sidePaneStore` (at most 300 hops) | same as above |
| Live reads | Every consumer reads `sidePanelTabbed` and `sidePanelServed` from the live state, so `setState({sidePanelTabbed:true, sidePanelServed:true})` switches the mode. The store sets both once at creation from server-side flags (the chain to GrowthBook `__gb__2285377532` is not fully traced) | the flip has no visible effect; re-check that consumers still read the store and not a cached copy |
| Tab state | Upstream persists it in `localStorage["epitaxy.sidePaneStore.v1"]` (`sidePanelBySession`); we store nothing | - |

Log lines in `~/.config/Claude/logs/claude.ai-web.log` read `[cdb-tabs] <key>: <message>`, each key at most once per page load:

- `flipped` - the switch worked.
- `native` - upstream already ran tabbed mode on a store we found. If it shows up after every reload, with no `flipped` line, Anthropic enabled the mode on Linux: retire the patch.
- `store-missing` - a pane is mounted but no store was found: an anchor above moved.
- `off` - switched off; the split layout returns after a window reload.

Console recipe (DevTools, Code tab, a side panel open):

```js
window.__cdbTabsUpstream.findStores().map(s => [s.getState().sidePanelTabbed, s.getState().sidePanelServed])
// expected with the switch on: [[true, true]]
```

## Theme (`patches/core/add_feature_custom_themes.nim`)

| Anchor | What we rely on |
|---|---|
| `[data-pane-root][data-code-theme-ground]` | A code theme with its own ground (Dracula, for example) sets `data-code-theme-ground` on the pane and writes `--code-theme-light-bg`, `--code-theme-dark-bg` and `--code-theme-bg` into its inline style. Upstream only sets `data-code-theme-ground` when `sidePanelTabbed` or `sidePanelServed` is active (never in split layout when Panel tabs is off); the default Claude code theme sets neither |
| Pane background | Inline `background: light-dark(var(--code-theme-light-bg, ...), var(--code-theme-dark-bg, ...))`. Our `!important` overrides of those variables beat the inline values |
| Shades | Upstream's `[data-code-theme-ground]` rule derives `--code-theme-sunk-bg` (tab strip, code fences) and `--code-theme-raised-bg` from `--code-theme-bg` on the same element, so we do not copy its 96% / 82% / 92% steps |
| Strip end under the window's panel toggle | `[data-pane-corner-row][data-top-right]::after { background: var(--strip-end-ground, ...) }`; upstream sets `--strip-end-ground: var(--df-bg-page)`, we set it to `var(--code-theme-sunk-bg)` |

Console recipe (a custom theme and a code theme with a ground, side panel open). Run it with Transparent
window switched off: that switch clears the strip's ground.

```js
p = document.querySelector('[data-pane-root]');
[p.hasAttribute('data-code-theme-ground'),
 getComputedStyle(p).backgroundColor,
 getComputedStyle(p.querySelector('[data-pane-strip-ground]')).backgroundColor,
 getComputedStyle(p.querySelector('[data-pane-corner-row][data-top-right]'), '::after').backgroundColor]
// expected: true, the theme's bg-100, then the same darker shade twice
```
