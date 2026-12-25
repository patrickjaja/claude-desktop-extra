# Sessions in the sidebar

Opt-in Community feature: Settings -> Extra -> Community Features -> Code -> **Sessions in the sidebar** (off by default, applies live). It adds a **Sessions** row right after **Search** in the Chat and Code tab sidebars (and is manageable in **Edit sidebar** / **More**). The row opens upstream's own full list with **Active** and **Archived** tabs (`/recents` on Chat, `/epitaxy/sessions` or `/code/sessions` on Code).

Patch: [`add_feature_sidebar_sessions.nim`](../patches/community/add_feature_sidebar_sessions.nim). Anchors: [baseline/SIDEBAR_SESSIONS_ANCHORS.md](../baseline/SIDEBAR_SESSIONS_ANCHORS.md).

## Behavior

- **Where:** Chat and Code tabs (hidden on artifact views `/code/artifact/...`).
- **Position:** right after **Search**. If there is no Search row, the row goes before **More**, else after **New**.
- **What it opens:** `/recents` on the Chat tab, and `/epitaxy/sessions` (`/code/sessions` on `/code/...` routes) on the Code tab. Both open upstream's full list with **Active** and **Archived** tabs.
- **Active state:** the row is highlighted while that page is open.
- **Look & Edit sidebar:** the row is a copy of one of upstream's sidebar rows (Artifacts when present), with a list icon. It follows the theme and density, and can be unchecked in **Edit sidebar** to hide it from the sidebar and move it into the **More** menu (stored per profile as `sidebarSessionsPinned`).
- **Switch off:** the row is removed from open windows straight away; the sidebar is upstream's again.

## Config

`claude-desktop-extra.json` (written by the switch) or `claude-desktop-extra.jsonc` (wins and locks the switch):

```jsonc
{ "sidebarSessions": true }
```

## How it works

[`js/sidebar_sessions_main.js`](../js/sidebar_sessions_main.js) runs [`js/sidebar_sessions_page.js`](../js/sidebar_sessions_page.js) in every claude.ai / claude.com and 3P `app://localhost` page on `dom-ready` (skipping `/setup-desktop-3p`), and inserts [`js/sidebar_sessions.css`](../js/sidebar_sessions.css) for the active state. The page script:

1. checks for the Code tab (the sidebar's React `frameMode` prop, then the route),
2. finds Search, More or New by `data-nav-item` or `data-action`, else by label, clones an upstream row and strips its state attributes, shortcut, badge and nested buttons,
3. navigates through the app's TanStack router, found by walking the React fiber tree up from `[data-testid="sidebar"]`; if no router is found it falls back to `history.pushState` plus a `popstate` event,
4. keeps the row in place with a MutationObserver, because React re-renders the sidebar.

The sidebar is remote claude.ai code, so no build can check these anchors. A miss shows in `claude.ai-web.log` (and `claude-patches.log`) as `[cdb-sidebar-sessions] <key>: ...`:

| Key | Meaning |
|---|---|
| `anchor:search` | No Search row in 30 scans in a row; the row was placed before More or after New |
| `anchor:row-text` | None of Search, More or New was found; no row |
| `anchor:rows` | The sidebar has no labelled rows; no row |
| `anchor:router` | The router was not found; the row used the `pushState` fallback |
| `nav:router`, `nav:history` | Navigation threw |
| `row:error` | The page script threw while syncing the row |

Main-process lines go to `claude-patches.log` as `[sidebar-sessions] ...`.

## Tests

`node scripts/tests/community/test-sidebar-sessions.mjs` (main-module routing and config, settings wiring, the compiled patch, and a headless Chromium DOM suite on a sidebar shaped like claude.ai's).
