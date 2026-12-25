# Sessions in the sidebar: anchors

Feature: [docs/sidebar-sessions.md](../docs/sidebar-sessions.md). Patch: [`add_feature_sidebar_sessions.nim`](../patches/community/add_feature_sidebar_sessions.nim). Page script: [`js/sidebar_sessions_page.js`](../js/sidebar_sessions_page.js) (`ANCHORS`).

The patch's only build-time anchor is the bundle's `"use strict";` prologue (falls back to the head). Everything below is remote claude.ai code, re-checked at run time and logged as `[cdb-sidebar-sessions] <key>`.

**Last checked:** 2026-12-10 against v18.57950.2, from the local `ion-dist` copy of the claude.ai SPA (3P) and the 1P sidebar notes in [JIRA_TRACKER_ANCHORS.md](JIRA_TRACKER_ANCHORS.md). Names are minified and version-specific.

**Local SPA re-checked on v19.56994.1 (2026-12-23), not live:** both recipes below give the same result as on v19.39161.7 (`"/epitaxy/sessions"` 2 hits, `path:"sessions",component:Qe("EpitaxySessionsRoute")` 1 hit); `path:"recents"`, `data-nav-item`, `data-code-list`, `frameMode` and `__TSR_index` are present. The router fiber walk and the 1P row labels need a signed-in claude.ai page.

**Local SPA re-checked on v20.3155.1 (2026-12-25), not live:** all asset hashes changed, both recipes below give the same result as on v19.56994.1 (`"/epitaxy/sessions"` 2 hits, `path:"sessions",component:Qe("EpitaxySessionsRoute")` 1 hit, `path:"recents",component:Nl(CxJ,"RecentsRoute",dt("recentsRouteFallback")` 1 hit); `"/code/sessions"` 2, `data-nav-item` 8 in 2 files, `data-code-list` 2, `frameMode` 14, `__TSR_index` 29 and the sidebar registry id `epitaxy-apps` 6 are as before (`"/recents"` 9 -> 8 occurrences, still in 6 files). Only an indication for the claude.ai page; the router fiber walk and the 1P row labels need a signed-in claude.ai page. `test-sidebar-sessions.mjs`: 83 passed.

**1P sidebar rows measured live on v20.3155.1 (2026-12-25), signed in, Code and Chat tab:** see "Sidebar DOM (1P)". The Sessions row sits right after Search on both tabs, and no `anchor:search` line is logged.

## Route

| Anchor | v18.35363.2 evidence | Used as |
|---|---|---|
| Sessions list route | `path:"sessions",component:...("EpitaxySessionsRoute")` under the Code route tree; `path:"recents",component:...("RecentsRoute")` under Chat; page map `"/epitaxy/sessions"`, `"/code/sessions"`, `"/recents"` | `sessionsPath()`: `/recents` off Code tab, `/code/sessions` on `/code/...`, else `/epitaxy/sessions`. `SESSIONS_ROUTE` and `CHAT_SESSIONS_ROUTE` for active state. |
| Active / Archived tab | Component state; the route has no `validateSearch` | Not addressable: the row opens on Active. |
| Upstream nav items | The sidebar item registry (`{id:"epitaxy-apps",href:"/code/artifacts",...},{id:"scheduled",...}`) has no sessions item, gated or not | Why the row is injected rather than switched on. |

Recipe (pristine extract of `resources/ion-dist.asar`):

```bash
grep -aoh '"/epitaxy/sessions[^"]*"' assets/v1/*.js | sort | uniq -c
grep -aoh 'path:"sessions",component:[^)]*)' assets/v1/*.js
```

## Router

TanStack Router (`getParentRoute`, `fullPath`, `__TSR_index` in history state). `findRouter()` walks `.return` from the fiber of `[data-testid="sidebar"]` (up to 2000 levels) and takes the first `memoizedProps.router`, `memoizedProps.value` or `memoizedProps.value.router` with `navigate`, `buildLocation` and `history.push` functions (RouterProvider -> `RouterContextProvider router={...}`), then calls `router.navigate({to})`. When none is found (`anchor:router`), it calls `history.pushState({__TSR_index: n+1, __TSR_key, key}, "", to)` and dispatches `popstate`, which TanStack's browser history listens to.

Console check on the Code tab (DevTools on the claude.ai view):

```js
(function(){var s=document.querySelector('[data-testid="sidebar"]');var k=Object.keys(s).find(k=>k.startsWith("__reactFiber$"));for(var f=s[k],i=0;f&&i<2000;f=f.return,i++){var p=f.memoizedProps;if(p&&p.router&&p.router.navigate)return "router at depth "+i;}return "no router";})()
```

## Sidebar DOM (1P)

From [JIRA_TRACKER_ANCHORS.md](JIRA_TRACKER_ANCHORS.md) "1P sidebar DOM", same rules:

- Root `[data-testid="sidebar"]`; Code-tab gate via the `frameMode` fiber prop (`"code"`), then `aside[data-code-list]`, then the route `/epitaxy|/code` excluding `/code/artifact`.
- Code tab rows are `ul[data-look="hub"] > li.sb-row.hit-row[data-row] > button.sb-row-main[data-row-main-button]`; the label is in `[data-row-label] .cds-fade-words`, the icon in `.df-leading-slot > [data-cds="Icon"]` after it. Chat tab rows: Search is the `button.sb-row[data-row]` itself, New is `a.sb-row[data-row][href="/new"]`, the others are `div.sb-row[data-row][data-nav-item] > a`.
- Attributes: Search has `data-action="search"` on both tabs. New has `data-action="new"` on the Chat tab and none on the Code tab (label only). More (Code tab) has `data-nav-item="more"` and `aria-label="More navigation items"`. Other Code tab ids: `epitaxy-projects`, `scheduled`, `customize` (labelled Plugins); Chat tab: `projects`, `tidal`, `cowork-artifacts`.
- Search and New carry a shortcut hint in the DOM at all times (only its opacity changes on hover): `<span data-cds="Shortcut"><kbd>Ctrl</kbd><span>+</span><kbd>K</kbd></span>`. The own label of a row leaves out the whole `[data-cds="Shortcut"]` box, `<kbd>`, `[data-cds="Badge"]` and nested controls; without the first of these it reads `Search+`.
- Anchors are tried by attribute first (`data-nav-item`, then `data-action`), then by own label. `anchor:search` is logged only when 30 scans in a row found no Search row either way. Icon-only control buttons do not count as rows. The class pair `w-full shrink-0` (`ANCHORS.rowClass`, a tie-break between rows with the same label) is not on the rows measured here.
- Placement: after `Search`; else before `More` (`[data-nav-item="more"]`); else after `New`. The row box is the largest ancestor holding only that row (on the Code tab a `ul[role="none"][data-look="hub"]` with that one `li`, on the Chat tab the row itself or its `div[data-row]`).
- Model row (what is cloned): the first of `Artifacts`, `Plugins`, `Scheduled`, `Customize`, `Projects`, `On-call`, `Search`, `New`.
- Active look: `aria-current="page"`, `data-selected="focused"` and the class `cdb-sessions-row-active`, painted by `js/sidebar_sessions.css` with `--df-selected` (fallbacks `--cds-fill-ghost-selected`, `--cds-fill-ghost-hover`).

Console check on either tab (the first line must be the Search row, the second `Search+`, the third `true`: the Sessions row follows it, with the switch on):

```js
(function(){var s=document.querySelector('[data-testid="sidebar"] [data-action="search"]'),c=s.cloneNode(true),o=document.querySelector('[data-cdb-sessions-row]');c.querySelectorAll('kbd,[data-cds="Icon"]').forEach(e=>e.remove());return [s.outerHTML.slice(0,120),c.textContent.trim(),!!o&&o.previousElementSibling.contains(s)].join("\n")})()
```

English labels only; a localized UI finds Search and More by their attributes, and New only on the Chat tab.

## Warning keys

`anchor:search`, `anchor:row-text`, `anchor:rows`, `anchor:router`, `nav:router`, `nav:history`, `row:error` (see the table in [docs/sidebar-sessions.md](../docs/sidebar-sessions.md#how-it-works)).
