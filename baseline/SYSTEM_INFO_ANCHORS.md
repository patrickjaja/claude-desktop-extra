# System info in the side panel: anchors

Feature: [docs/system-info.md](../docs/system-info.md). Patch: [`add_feature_system_info.nim`](../patches/community/add_feature_system_info.nim). Page script: [`js/system_info_page.js`](../js/system_info_page.js).

The patch's only build-time anchor is the bundle's `"use strict";` prologue (falls back to the head). Everything below is remote claude.ai code, re-checked at run time and logged once per page as `[cdb-system-info] <key>`.

**Last checked:** 2026-12-17 against v19.28495.1, live in the 1P claude.ai view through the eval hook. Class names are utility classes and may change.

**Local SPA re-checked on v19.56994.1 (2026-12-23), not live:** `data-rail-card`, `data-rail-section`, `data-rail-slot-off`, `data-rail-panel`, `data-rail-grip`, `data-rail-grab`, the `[data-session-rail-flat]` separator rule and the card ids `environment`, `pullRequests`, `connectors`, `outputs`, `servers`, `backgroundTasks` are all in the rail chunk `cf74bc599-*`. The rendered header, folder row and colours need a signed-in claude.ai page.

**Local SPA re-checked on v20.3155.1 (2026-12-25), not live:** every string of the v19.56994.1 note is still in the SPA with the same counts (`data-rail-card` 7, `data-rail-section` 11, `data-rail-slot-off` 5, `data-rail-panel` 1, `data-rail-grip` 2, `data-rail-grab` 2, `data-session-rail-flat` 34, `pullRequests` 46); the card ids still in it: `environment`, `pullRequests`, `connectors`, `outputs`, `servers`, `backgroundTasks`. Only an indication for the 1P claude.ai page. `test-system-info.mjs`: 99 passed.

| Anchor | v19.28495.1 evidence | Used as | Warning key |
|---|---|---|---|
| Section title | `section[data-rail-section]` > header `button[aria-expanded]` > `span.shrink-0` with the text `Environment`, `Changes`, `Connectors`, `Outputs` | `railSection(card, title)`: the card id first (`[data-rail-card="environment"] section[data-rail-section]`), the English title only as a fallback | - |
| Card wrappers | `[data-rail-card]` around each section: `environment`, `pullRequests` (Changes, class `hidden` unless it holds the repository nav), `flask`, `connectors`, `outputs`, `servers`, `backgroundTasks` (empty slots carry `data-rail-slot-off`) | insert after `pullRequests`, or after `environment` when `pullRequests` is `display: none` (no repository) or missing; our card is `data-rail-card="cdb-system-info"` so upstream's separator rule (`[[data-session-rail-flat]_...~[data-rail-card]>&]:before:bg-alpha-1`) draws the line above it | `anchor:changes` (falls back after Environment) |
| Header | `div._top_*` > `div._title_*` > button (`aria-expanded`, `data-panel-open`, `aria-controls`) > title, chevron `[data-cds="Icon"]` (`reveal-on-hover` open; `-rotate-90 page-rtl:rotate-90 forced-colors:overflow-clip` closed), summary `span.ms-auto` (`invisible` + `aria-hidden` open), grab `[data-rail-grab]`; grip `[data-rail-grip]` | cloned from Connectors (else Environment), grip, grab, ids and aria links removed | `anchor:header` (section not shown) |
| Section state | `section` gains `pb-sm` and `data-open` when open, `data-closed` when closed; the panel `div[data-rail-panel]` is removed when closed | mirrored on our section | - |
| Show more | Connectors: `button.flex.min-h-list-row ... text-secondary hover:text-primary` with `span.min-w-0.truncate` "Show more" / "Show less" (expands inline) | button classes copied | - |
| Folder row | Environment: `button` with `span.truncate` (`briohr`) and `span[aria-label="~/Documents"]` | folder = aria-label + `/` + name | `anchor:folder` (disk of the home folder) |
| Route | `/epitaxy/local_<uuid>` | `local_` gate | - |
| Colour tokens | `.text-secondary`, `.text-danger` (theme colours); `.text-warning` is not amber in every theme, so amber is a fixed `#d9922b` | bar colours | - |

Console check (DevTools on the claude.ai view, or `~/.claude/scripts/cdx-eval.sh claude.ai`):

```js
(()=>[...document.querySelectorAll('[data-rail-card]')].map(e=>e.getAttribute('data-rail-card')+(e.hasAttribute('data-rail-slot-off')?' (off)':'')))()
```
