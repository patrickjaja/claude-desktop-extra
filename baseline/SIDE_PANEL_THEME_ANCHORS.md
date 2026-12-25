# Side panel theme - upstream anchor inventory

**Validated live against Claude Desktop 18.19841.1** (2026-12-03, 1P claude.ai, Code tab, GNOME Wayland).

The Code tab's side panel is Anthropic's own tabbed view. Its code theme paints the panel over a custom theme, so
`patches/core/add_feature_custom_themes.nim` overrides the variables below. In 1P mode these anchors are remote
claude.ai code; in 3P mode they come from the local `resources/ion-dist.asar`.

In v20.3155.1 the tabbed view is on when the GrowthBook gate `__gb__2285377532` has the value `"panel"`, or when the
gate `__gb__2600988859` is on and the browser has `Element.prototype.moveBefore`. In 3P mode the desktop main process
serves `2600988859` as always true (`2600988859:{rule:"always",value:!0,remote:{fetchedAs:"1988008308"}}`), so 3P runs
the tabbed panel without a patch of ours. In the split layout the anchors below are absent.

| Anchor | What we rely on |
|---|---|
| `[data-pane-root][data-code-theme-ground]` | A code theme with its own ground (Dracula, for example) sets `data-code-theme-ground` on the pane and writes `--code-theme-light-bg`, `--code-theme-dark-bg` and `--code-theme-bg` into its inline style. Upstream only sets `data-code-theme-ground` when `sidePanelTabbed` or `sidePanelServed` is active, never in the split layout; the default Claude code theme sets neither |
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
