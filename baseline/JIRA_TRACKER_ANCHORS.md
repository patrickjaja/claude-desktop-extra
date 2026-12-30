# Jira tracker anchors (upstream 5.1231.2, re-checked on 5.11492.0)

`patches/community/add_feature_jira_tracker.nim` and `js/jira_tracker_*.js` depend on the facts below. Minified names and offsets apply to the version named next to them. Re-run the census after every upstream update. On **18.19841.1** (2026-12-03, Electron 45.4.1): 16 of 18 census lines matched (`B export key: 1`, `B accessor shape: 1`, `C export key: 1`, `C registry shape: 28`, `worktree setup call: 1`, `worktree flag: 1`, `unattended rule: 1`, `origin makes unattended: 1`, `trust check: 1`, `trust save: 1`, `renderer saveTrust: 1`, `route: 1`, `route navigation: 1`, `default mode: 1`, `Ctrl+Shift+J: 2`, `Navigation interface: 1`); `startSession` (`0` on old regex) now starts with `!e.sshConfig&&!e.wslConfig&&!e.remoteTarget&&at.i();`, and `person start` (`0` on old regex) now spreads `...n.firstMessageTextNotTyped===!0&&{textNotTyped:!0}` (`cai_shiny_book_go` toast also present in `ion-dist`). On 5.11492.0 (2026-11-13) every count matched 5.1231.2 except the informational C registry shape, and the Jira patch and its pristine-release test passed unchanged.

## Census

Run from the repository root on a pristine extract (Python stdlib only):

```bash
python3 -I - tmp/app.asar.contents/.vite/build <<'EOF'
import re, sys, glob, os
d = sys.argv[1]
parts = [os.path.join(d, "index.js")] + sorted(glob.glob(os.path.join(d, "index*.chunk-*.js")))
s = "".join(open(p, encoding="utf-8", errors="replace").read() for p in parts)
for name, pat in [
    ("B export key", r'getClaudeCodeSessionManager:\(\)=>[\w$]+'),
    ("B accessor shape", r'async function [\w$]+\(\)\{if\([\w$]+\)return [\w$]+;let\{claudeCodeSessionManager:[\w$]+\}=await '),
    ("C export key", r'onNativeViewAttached:\(\)=>[\w$]+'),
    ("C registry shape (any name)", r'function [\w$]+\([\w$]+\)\{return [\w$]+\.add\([\w$]+\),\(\)=>\{[\w$]+\.delete\([\w$]+\)\}\}'),
    ("C registry helper (any name)", r'function [\w$]+\([\w$]+,[\w$]+\)\{return [\w$]+\.add\([\w$]+\),\(\)=>\{[\w$]+\.delete\([\w$]+\)\}\}'),
    ("startSession", r'async startSession\([\w$]+,[\w$]+\)\{(?:let [^;{}]*;)?this\.normalizeStartOptionsAtIngress\('),
    ("worktree setup call", r'ensureSessionWorktree\(\{sessionId:[\w$]+,options:[\w$]+,'),
    ("worktree flag", r'let [\w$]+=[\w$]+\.useWorktree===!0&&![\w$]+\.[\w$]+\('),
    ("unattended rule", r'unattended:[\w$]+\?\.sideSessionAuthorized!==!0&&\('),
    ("origin makes unattended", r'[\w$]+\?\.origin!==void 0\|\|\([\w$]+\?\.initiator\?\?"user"\)!=="user"'),
    ("person start", r'\{initiator:"scheduled-task",origin:[\w$.]+\}:\{initiator:"user"\}'),
    ("trust check", r'checkWorkspaceTrust\([\w$]+\)\{return this\.workspaceTrustChecks\.checkWorkspaceTrust\('),
    ("trust save", r'saveWorkspaceTrust\([\w$]+,[\w$]+\)\{return this\.workspaceTrustChecks\.saveWorkspaceTrust\('),
    ("renderer saveTrust", r'LocalSessions\.saveTrust: cwd='),
    ("route", r'getSessionRoute\([\w$]+\)\{return [\w$]+\.[\w$]+\([\w$]+\)\}'),
    ("route navigation", r'dispatchNavigate\([\w$]+\.getSessionRoute\('),
    ("default mode", r'async getDefaultPermissionMode\([\w$]+,[\w$]+\)\{return '),
    ("Ctrl+Shift+J", r'Shift\+J|CmdOrCtrl\+Shift\+J|"KeyJ"'),
    ("Navigation interface", r'"Navigation"'),
]:
    print(f"{name}: {len(re.findall(pat, s))}")
EOF
```

| Line | 5.1231.2 | 5.11492.0 | Used by |
|---|---|---|---|
| B export key | 1 | 1 | sub-patch B anchor (`getClaudeCodeSessionManager:()=>TC`) |
| B accessor shape | 1 | 1 | sub-patch B shape check |
| C export key | 1 | 1 | sub-patch C anchor (`onNativeViewAttached:()=>vFi`) |
| C registry shape (any name) | 20 | 22 | why C anchors on the export key, never on the shape |
| C registry helper (any name) | - | - | since v20.10192.0 the shared add/remove helper the registry delegates to (1 on v20.10192.0, 0 before) |
| startSession | 1 | 1 | send flow |
| worktree setup call | 1 | 1 | gate 2 |
| worktree flag | 1 | 1 | gate 2 |
| unattended rule | 1 | 1 | gate 5 |
| origin makes unattended | 1 | 1 | gate 5 |
| person start | 1 | 1 | gate 5 |
| trust check / trust save | 1 / 1 | 1 / 1 | gate 3 |
| renderer saveTrust | 1 | 1 | gate 3 |
| route / route navigation | 1 / 4 | 1 / 4 | gate 4 |
| default mode | 1 | 1 | send flow `permissionMode` |
| Ctrl+Shift+J | 0 | 0 | gate 7 |
| Navigation interface | 1 | 1 | `__cdbNavigation` (core patch sub-patch C) |

## Sub-patch anchors (Task 11)

| Sub-patch | Anchor (5.1231.2) | Count in index.js + chunks |
|---|---|---|
| A | `"use strict";` at the start of the staged `index.js` | start of file |
| B | `getClaudeCodeSessionManager:()=>TC` (index.chunk-D8I21hzf.js@2451738); `async function TC(){if(wC)return wC;let{claudeCodeSessionManager:e}=await ...` (@2452003) | key 1, `async function TC(){` 1 |
| C | `onNativeViewAttached:()=>vFi` (index.chunk-D8I21hzf.js@4576789); `function vFi(e){return _Fi.add(e),()=>{_Fi.delete(e)}}` (@4577512) | key 1, `function vFi(` 1 |

5.11492.0: B is `getClaudeCodeSessionManager:()=>DC` (index.chunk-DGzL9Hug.js@2476207) with `async function DC(){if(EC)return EC;let{claudeCodeSessionManager:e}...` (@2476472); C is `onNativeViewAttached:()=>GHi` (@4608570) with `function GHi(e){return WHi.add(e),()=>{WHi.delete(e)}}` (@4609293).

5.11492.2 (re-checked 2026-11-13): the B and C anchors moved to `index.chunk-1pEy0mTq.js` at the same offsets and names as 5.11492.0 (`getClaudeCodeSessionManager:()=>DC` @2476207, `async function DC(){` @2476472, `onNativeViewAttached:()=>GHi` @4608570, `function GHi(e){` @4609293); the session manager class (`async startSession(`, `exports.claudeCodeSessionManager=`) is in `index.chunk-CNlrPrcI.js`. Every census count equals the 5.11492.0 column.

6.28899.2 (re-checked 2026-11-21): B is `getClaudeCodeSessionManager:()=>Gy` (index.chunk-CMMDcOF6.js@1963537), C is `onNativeViewAttached:()=>hwa` (index.chunk-CMMDcOF6.js@4977416); the session manager class (`async startSession(` @2513572, `exports.claudeCodeSessionManager=` @2775054) is in `index.chunk-BQH78Xn7.js`. Census deltas against 5.11492.0: `startSession` still 1, but the method now opens with one statement ahead of the ingress call (`async startSession(e,i){let a=e.message===void 0?void 0:i?.startWait??...;this.normalizeStartOptionsAtIngress(e);`), so the census regex above allows one optional `let ...;` there; the two-argument signature the send flow calls (`manager.startSession(options, startOpts)`) is unchanged. `route navigation` 4 -> 3 (the fast-mode-credits notification click left the bundle; gate 4 only needs `getSessionRoute`, still 1). `C registry shape (any name)` 22 -> 26 (informational). Every other line is unchanged.

19.56994.1 (re-checked 2026-12-23, against 19.39161.7): the patch applies (A, B, C). B is `getClaudeCodeSessionManager:()=>UZ` (index.chunk-dz27rgiq.js@6111707) with `async function UZ(){let e=bGs.peek();if(e)return e;let t=fGs("LocalSessionManager");t&&await t;let{claudeCodeSessionManager:n}=await ...` (@6111836), so the `B accessor shape` census line reads 0 (on 19.39161.7 too). C is `onNativeViewAttached:()=>DLn` (@1943050), `function DLn(e){return ELn.add(e),()=>{ELn.delete(e)}}` (@1944162), registry shape 35. The session manager (`async startSession(e,n)` @3351634, `exports.claudeCodeSessionManager=` @3501498) is in `index.chunk-oqk7phgp.js`. Unchanged against 19.39161.7: `worktree setup call`, `worktree flag`, `unattended rule`, `origin makes unattended`, `person start`, `trust save`, `renderer saveTrust`, `route`, `route navigation`, `default mode` and `Navigation interface` 1 each, `Ctrl+Shift+J` 2. `startSession` and `trust check` read 0 with the regexes above on both versions (`startSession` opens with `!e.sshConfig&&!e.wslConfig&&!e.remoteTarget?et.a():...` before the ingress call). The 1P sidebar anchors were not measured live; `"Edit sidebar"` and its group label are still in the local SPA.

20.3155.1 (re-checked 2026-12-25): the patch applies and its pristine-release test passes (12 tests). B is `getClaudeCodeSessionManager:()=>Jq` (index.chunk-gd52z8pv.js@7109493) with `async function Jq(){let e=wNc.peek();if(e)return e;let t=U7s("LocalSessionManager");t&&await t;let{claudeCodeSessionManager:n}=await ...` (the `B accessor shape` census line reads 0, as on 19.56994.1). C is `onNativeViewAttached:()=>skn` (index.chunk-gd52z8pv.js@1965728), `function skn(e){return okn.add(e),()=>{okn.delete(e)}}`, registry shape 25. The session manager (`async startSession(e,n)` @3351933, `exports.claudeCodeSessionManager=` @3502382) is in `index.chunk-flmru4el.js`. Census: every line equals 19.56994.1 (`B export key`, `C export key` 1 each; `worktree setup call`, `worktree flag`, `unattended rule`, `origin makes unattended`, `trust save`, `renderer saveTrust`, `route`, `route navigation`, `default mode`, `Navigation interface` 1; `Ctrl+Shift+J` 2; `startSession`, `trust check`, `person start` 0 with the regexes above, as before; the real shapes are still there: `async startSession(e,n){!e.sshConfig&&!e.wslConfig&&!e.remoteTarget?ot.a():n?.pressed&&this.stopStartingHostDraft();…this.normalizeStartOptionsAtIngress(e)`, `checkWorkspaceTrust(e){this.refusedOnDamagedStore.delete(e)&&…`, `initiator:"user",...r.firstMessageTextNotTyped===!0&&{textNotTyped:!0}` in index.chunk-f1rae6f2.js@94534). Session-start facts: worktree flag `let ee=r.useWorktree===!0&&!t.Ftt(r,void 0)`, unattended rule `unattended:o?.sideSessionAuthorized!==!0&&(o?.prewarmHidden!==void 0||o?.nobodyAsked===!0||o?.origin!==void 0||(o?.initiator??"user")!=="user")`, `getSessionRoute(e){return t.Omn(e)}` (@3432101), `dispatchNavigate(r.getSessionRoute(n),!0)` (index.chunk-bz5c3xvy.js@3699), `async getDefaultPermissionMode(e){let r=Ni(e);…}` (index.chunk-f1rae6f2.js@134049). The 1P sidebar anchors were not measured live.

20.10192.0 (re-checked 2026-12-30, against 20.3155.2): sub-patch C failed (`C: registry qkn changed shape`). Upstream moved the add/remove body of many listener registries into one shared helper, so the registry is now `function qkn(e){return gs(Kkn,e)}` (index.chunk-frwodpjk.js@1969110, `onNativeViewAttached:()=>qkn` @1968024) with `function gs(e,t){return e.add(t),()=>{e.delete(t)}}` in the same chunk (@568016); the trigger is `function Jkn(e){_s([...Kkn],[e],...)}` and still runs at the same two attach sites with the window (`Jkn(t)` after `mount_attach`, `Jkn(o)` after `group_attach`). Same behavior: C now accepts the inline body or this delegation, checks that the helper is defined exactly once in the registry's chunk and has the add/return-remover shape, and inserts the capture after the registry as before. Census: `C registry shape (any name)` 25 -> 3 (informational), new line `C registry helper (any name)` 1; every other line equals 20.3155.2 (`B export key`, `C export key` 1; `worktree setup call`, `worktree flag`, `unattended rule`, `origin makes unattended`, `trust save`, `renderer saveTrust`, `route`, `route navigation`, `default mode`, `Navigation interface` 1; `Ctrl+Shift+J` 2; `B accessor shape`, `startSession`, `trust check`, `person start` 0 with the regexes above, as on 20.3155.x). B is `getClaudeCodeSessionManager:()=>OJ` (index.chunk-frwodpjk.js@7253711), `async function OJ(){let e=hqc.peek();if(e)return e;let t=iIs("LocalSessionManager");t&&await t;let{claudeCodeSessionManager:n}=await ...` (@7253840; a second, unrelated `function OJ(e)` lives in another chunk, so B's in-chunk lookup matters). Session-start facts unchanged: `async startSession(e,n){!e.sshConfig&&!e.wslConfig&&!e.remoteTarget?ct.a():...` (index.chunk-pehsd9uv.js@3366393, `exports.claudeCodeSessionManager=` @3513601), worktree flag `let z=r.useWorktree===!0&&!t.wot(r,void 0)`, the same unattended rule text as 20.3155.1, `getSessionRoute(e){return t.cxn(e)}` (@3445584), `dispatchNavigate(r.getSessionRoute(n),!0)` (index.chunk-m7p976z4.js@3696), `async getDefaultPermissionMode(e){let r=Li(e);...` (index.chunk-fs1fdqme.js@134577), `initiator:"user",...r.firstMessageTextNotTyped===!0&&{textNotTyped:!0}` (@95211). Offsets are byte offsets in the chunk. The 1P sidebar anchors were not measured live.

`exports.claudeCodeSessionManager=` appears in exactly one chunk (5.1231.2, 5.11492.0, 5.11492.2, 6.28899.2, 19.56994.1 and 20.3155.1).

## Gates (spec section 8)

| # | Static result (5.1231.2, file@offset) | Decision | Constant |
|---|---|---|---|
| 1 | Attach: `onNativeViewAttached:()=>vFi` (index.chunk-D8I21hzf.js@4576789); registry `function vFi(e){return _Fi.add(e),()=>{_Fi.delete(e)}}` (@4577512); upstream's own listener (@4920349) exits its view on `"sibling_mount"`. DOM: not in any build. | Sub-patch C captures the registry; the page closes when an upstream view attaches to its window. DOM anchors: live measurement below. | `ANCHORS` (js/jira_tracker_web_page.js) |
| 2 | `LocalSessionManager.startSession` (index.chunk-Bck8_Vp0.js@2075200) calls `this.sessionWorktreeSetup.ensureSessionWorktree({sessionId:a,options:e,...})` (@2090066); it makes a worktree when `options.useWorktree===!0` (`let E=r.useWorktree===!0&&!t.iP(r,void 0)`, @1689277; lazy when GrowthBook 2464838160 is on and the start is attended, @1690641). | `useWorktree:true` for a git work tree that has a commit. | `WORKTREE_FROM_START` (js/jira_tracker_send.js) |
| 3 | Code-tab trust UI is renderer code. Main: `checkWorkspaceTrust(e)` -> `{trusted}` (Bck8_Vp0@2057265), `saveWorkspaceTrust(e,t)` (@2057996). Renderer `LocalSessions.saveTrust` (index.chunk-C2n-9Qz3.js@101105) calls `saveWorkspaceTrust(n)` without options, then `gitWorktreeManager.pinOriginAtTrust(n)`, which our code cannot reach. | Our native dialog (Trust and start / Cancel); `saveWorkspaceTrust(folder)` only after Trust and start; never `{withoutDialog:true}`. | none |
| 4 | `getSessionRoute(e){return t.Eut(e)}` (Bck8_Vp0@2182852) -> `/epitaxy/<encoded id>` (`ab="/epitaxy"`, D8I21hzf@2147803); upstream's notification click: `getDispatcher(n)?.dispatchNavigate(e.getSessionRoute(t))` (D8I21hzf@6883169). | Navigate with `globalThis.__cdbNavigation.getDispatcher(claudeView).dispatchNavigate(route)`; else a notice "Started <KEY> in <folder>". | `NAVIGATE_TO_SESSION` |
| 5 | No reusable capture (Auto-fix uses `this.sessionManager` inside AutoFixEngine only). Accessor `getClaudeCodeSessionManager:()=>TC` (D8I21hzf@2451738), `async function TC(){...}` (@2452003). `startSession` marks a session unattended when `prewarmHidden` is set, `nobodyAsked` is true, `origin` is set or `initiator` is not "user" (Bck8_Vp0@2092655; `prewarmHidden`/`nobodyAsked` are new since 4.23118.0, and our start passes neither). The person start passes `{initiator:"user"}` (C2n-9Qz3@75005). | Sub-patch B; start with `{initiator:"user"}` and no `origin` (contradicts spec 5.5 step 7, which would make the session unattended); `permissionMode` = `getDefaultPermissionMode(folder)` (Bck8_Vp0@2277731) when it is a string. | `START_ATTENDED` |
| 6 | Needs a real account. | Docs list the measured scopes. | none |
| 7 | 0 hits in the main bundle; our patches use Ctrl+Shift+T and Ctrl+P only. | Keep Ctrl+Shift+J unless 1P binds it. | `SHORTCUT_KEY` (js/jira_tracker_main.js) |

## Run-time anchors (remote claude.ai code, no build sees them)

- Code-tab gate (`onCodeTab()` in `js/jira_tracker_web_page.js`): reads the React fiber `frameMode` prop (`"code"` vs `"chat"` / `"cowork"`) on `[data-testid="sidebar"]` (walking up `.return` and across `.child` -> `.sibling`), falling back to `aside[data-code-list]`, then `window.location.pathname` (`/^\/(?:epitaxy|code)(?:\/|$)/` excluding `/code/artifact`). On non-Code tabs the sidebar row, Edit sidebar row and More menu item are never inserted (and removed on SPA navigation); `Ctrl+Shift+J` (`SHORTCUT_KEY`) still opens the Jira page from any tab.
- Row model: `a[href="/artifacts"]`, else `a[href$="/artifacts"]`, inside `[data-testid="sidebar"]`; the row box is its closest `li`. When no such link exists, the sidebar button whose own label is `"Scheduled"`, else `"Artifacts"`, else `"Customize"`, else `"On-call"`, else `"Meetings"` (matching `button.w-full.shrink-0` as a tie-break); if none of those are pinned, inserted right before `[data-testid="sidebar"] [data-nav-item="more"]` (or a `"More"` button), else after `"Search"` or `"New"` (stripping `<kbd>` and `[data-cds="Badge"]`).
- Edit sidebar dialog: `[role="group"][aria-label="Choose which items appear in your sidebar."]` (fallback: `[role="dialog"]` whose heading is `"Edit sidebar"` containing a `[role="group"]` with checkboxes). Clones a checked non-disabled row, strips `id`/`for`/`aria-labelledby`/`aria-describedby`/`disabled`/`data-disabled`/`aria-disabled`/`name`, updates only the label container outside `[role="checkbox"]` / `input[type="checkbox"]` so the checkmark SVG is untouched, and toggles `sidebarPinned` in `cdb-jira-state.json`.
- More flyout menu: `[role="menu"]` containing a `[role="menuitem"]` labelled `"Edit sidebar"` (trailing ellipsis stripped). When `sidebarPinned === false` on the Code tab, clones a sibling `[role="menuitem"]` (stripping `[data-cds="Badge"]` and extra SVGs) before `[role="separator"]` (or before `"Edit sidebar"`).
- Theme: the page copies claude.ai's computed `--cds-*` variables and the page background on open, on focus, on `nativeTheme` "updated" and every 1 s while open (custom themes and claude.ai's appearance switch change CSS with no event).
- Sidebar edge: around the row model, the first of `[data-testid="sidebar"]`, `nav`, `.df-hub-rail`, `.dframe-nav-scroll`.
- Main window's claude.ai view (`mainView()` in js/jira_tracker_main.js): a child `WebContentsView` of a `BrowserWindow` contentView whose webContents is not the window's own, whose URL passes the shared sender guard's origin allowlist and is not the 3P setup page. The structural rule excludes popouts (no claude.ai child view, see the probe log below) and a window's own webContents; it does not exclude artifact popups, which only the origin allowlist keeps out. The 3P setup window is excluded by its URL.
- Page warning keys (claude.ai-web.log and claude-patches.log): `[cdb-jira] anchor:sidebar`, `[cdb-jira] anchor:row-text`, `[cdb-jira] anchor:content`, `[cdb-jira] row:error`.
- Main warning keys (claude-patches.log): `[cdb-jira] hook:native-view missing`, `[cdb-jira] hook:session-manager missing`, `[cdb-jira] navigate: no dispatcher`, `[cdb-jira] send: session manager missing`, `[cdb-jira] view: page load failed <code> <desc>`.
- Page session (checked live on v19.28495.1, 2026-12-17): the page must not load in the default session. With `uiSchemesLatched: true` in `claude_desktop_config.json` (a saved GrowthBook latch, non-3P only), the default session's `onBeforeRequest` main-frame allowlist cancels `file://` with `ERR_BLOCKED_BY_CLIENT`. `js/jira_tracker_view.js` uses the in-memory partition `cdb-jira-tracker`; the theme picker uses `cdb-theme-picker` for the same reason. Check: `grep -ao 'uiSchemesLatched' tmp/app.asar.contents/.vite/build/index*.js`.

## Live measurements

Measured on 2026-11-11 (UTC) by the user on Ubuntu, 1P (claude.ai) only, with upstream 5.1231.2 and a temporary probe patch (`js/zz_jira_probe.js`, never committed). No 3P run.

### Probe log (gates 1, 2, 4, 5)

`grep -a '\[cdb-jira-probe\]' ~/.config/Claude/logs/claude-patches.log`:

```text
2026-11-11T16:52:25.477Z [cdb-jira-probe] dom-ready https://claude.ai placement=window 0 child 0
2026-11-11T16:52:39.704Z [cdb-jira-probe] t15 window 0 own=about:blank parent=false children=[]
2026-11-11T16:52:39.704Z [cdb-jira-probe] t15 window 1 own=file:///usr/lib/claude-desktop/resources/app.asar/.vite/renderer/main_window/index.html parent=false children=[0:https://claude.ai/epitaxy/local_4bef502e-8a3d-4aef-b83c-9af156c4bab8 preload= bounds={"x":0,"y":0,"width":1925,"height":1066} zoom=1.2]
2026-11-11T16:52:54.753Z [cdb-jira-probe] session-manager chunk: index.chunk-Bck8_Vp0.js
2026-11-11T16:52:54.756Z [cdb-jira-probe] start: trusted=true defaultMode=auto
2026-11-11T16:52:55.318Z [cdb-jira-probe] start: id=local_5943faca-8c11-4635-9bd8-23ab5c7eaf4e route=/epitaxy/local_5943faca-8c11-4635-9bd8-23ab5c7eaf4e
2026-11-11T16:53:09.704Z [cdb-jira-probe] t45 window 0 own=about:blank parent=false children=[]
2026-11-11T16:53:09.704Z [cdb-jira-probe] t45 window 1 own=about:blank parent=false children=[]
2026-11-11T16:53:09.705Z [cdb-jira-probe] t45 window 2 own=file:///usr/lib/claude-desktop/resources/app.asar/.vite/renderer/main_window/index.html parent=false children=[0:https://claude.ai/epitaxy/local_4bef502e-8a3d-4aef-b83c-9af156c4bab8 preload= bounds={"x":0,"y":0,"width":2508,"height":1440} zoom=1.2]
2026-11-11T16:53:15.318Z [cdb-jira-probe] start: worktreePath=/home/deli/Documents/briohr.worktrees/jira-probe/dazzling-hopper-27136b worktreeLazy=undefined branch=claude/dazzling-hopper-27136b
2026-11-11T16:53:15.318Z [cdb-jira-probe] start: navigated=true
```

`git -C /tmp/jira-probe worktree list`:

```text
/tmp/jira-probe                                                         4c09826 [main]
/home/deli/Documents/briohr.worktrees/jira-probe/dazzling-hopper-27136b 4c09826 [claude/dazzling-hopper-27136b]
```

- The main window showed the new "cdb-jira probe" session after the navigation.
- A popout window existed during the run. It never loaded a claude.ai document: the log has one claude.ai `dom-ready` only (the main view), and at t45 the extra window is `own=about:blank children=[]`.

### 1P sidebar DOM (gate 1)

DevTools snippet of Task 1 Step 1, on a new chat, a Cowork task, a Code session (twice) and the Scheduled page:

```text
{"path":"/new","counts":[["[data-testid=\"sidebar\"]",1],["nav",0],[".df-hub-rail",0],[".dframe-nav-scroll",1],[".df-bottom-tray",1],["a[href=\"/artifacts\"]",0],["a[href$=\"/artifacts\"]",0],["a[href=\"/routines\"]",0],["a[href$=\"/routines\"]",0]],"chain":[],"sidebar":null,"inner":[2090,1200],"active":null}
{"path":"/cowork/cse_01VZrxPuVSspmmejKrimrC5i","counts":[["[data-testid=\"sidebar\"]",1],["nav",0],[".df-hub-rail",0],[".dframe-nav-scroll",1],[".df-bottom-tray",1],["a[href=\"/artifacts\"]",0],["a[href$=\"/artifacts\"]",0],["a[href=\"/routines\"]",0],["a[href$=\"/routines\"]",0]],"chain":[],"sidebar":null,"inner":[2090,1200],"active":null}
{"path":"/epitaxy/local_5943faca-8c11-4635-9bd8-23ab5c7eaf4e","counts":[["[data-testid=\"sidebar\"]",1],["nav",1],[".df-hub-rail",0],[".dframe-nav-scroll",1],[".df-bottom-tray",1],["a[href=\"/artifacts\"]",0],["a[href$=\"/artifacts\"]",0],["a[href=\"/routines\"]",0],["a[href$=\"/routines\"]",0]],"chain":[],"sidebar":null,"inner":[2090,1200],"active":null}
{"path":"/epitaxy/local_5943faca-8c11-4635-9bd8-23ab5c7eaf4e","counts":[["[data-testid=\"sidebar\"]",1],["nav",2],[".df-hub-rail",0],[".dframe-nav-scroll",1],[".df-bottom-tray",1],["a[href=\"/artifacts\"]",0],["a[href$=\"/artifacts\"]",0],["a[href=\"/routines\"]",0],["a[href$=\"/routines\"]",0]],"chain":[],"sidebar":null,"inner":[2090,1200],"active":null}
{"path":"/epitaxy/scheduled","counts":[["[data-testid=\"sidebar\"]",1],["nav",0],[".df-hub-rail",0],[".dframe-nav-scroll",1],[".df-bottom-tray",1],["a[href=\"/artifacts\"]",0],["a[href$=\"/artifacts\"]",0],["a[href=\"/routines\"]",0],["a[href$=\"/routines\"]",0]],"chain":[],"sidebar":null,"inner":[2090,1200],"active":null}
```

The 1P sidebar has no `a[href="/artifacts"]` and no `/routines` link. A row listing on `/epitaxy` (sidebar open) showed text-only buttons: no href, no `data-testid`, no `aria-label`, classes `w-full shrink-0 border-none`, x=8 w=259 h=32, in this order: "New" (Ctrl+N), "Search" (Ctrl+Shift+K), "Artifacts" (with a nested "New from a template" button), "Scheduled", "On-call", "Customize". The sidebar root `[data-testid="sidebar"]` measured x=0 y=35.99 w=279.17 h=1164.01 in a 2090x1200 view.

A second listing (four pages, one with the sidebar collapsed) showed:

- Upstream marks the active row with `aria-current="page"` (New on `/new`, Scheduled on `/epitaxy/scheduled`, Artifacts on `/epitaxy/apps`). Row classes change with the state (the active New row is `hit-row-main flex h-full`), so rows are matched by label, with `button.w-full.shrink-0` as a tie-break only.
- Row wrappers differ per page: `div.group.hit-row` holds one row plus a 24x24 control button; `div.-mt-1` holds Scheduled, On-call and Customize together. The Jira row clones the per-row wrapper when one exists, else the button. Control buttons (no label) do not count as rows.
- A collapsed sidebar keeps its full geometry (`[-4,36,280,1164]`), but `elementFromPoint` just inside its right edge hits the content (`div.dframe-pane-scroller`). The sidebar counts as open only when `elementFromPoint(right - 20, top + 60)` is inside it; otherwise the page starts at x=0.
- `main.dframe-content` covers the whole window on every page, so it is not a content edge. The element at the sidebar edge is the resize handle (`div.cds-reset.group/resize`, x=274 w=12); the open page covers part of it.

Settings page: not measured; skipped by user decision 2026-11-12. The Jira row is not needed there, but **Open Jira** in the settings row can open the page on that route: it then starts at the right edge of `[data-testid="sidebar"]` when that sidebar is visible, else it covers the whole view.

### Shortcut (gate 7)

`[gate7] defaultPrevented=false` on every Ctrl+Shift+J press; nothing visible happened.

### Scoped token (gate 6)

The curl table was not run. On 2026-11-12 the user's scoped token with `read:jira-work`, `write:jira-work` and `read:jira-user` worked through the gateway route: `myself`, `project/search`, `search/jql`, `issue/<key>` and `issue/<key>/comment` returned 200 in `claude-patches.log`. Transitions are checked in the Task 13 re-check. The set is sufficient, not proven minimal; the docs link Atlassian's scope list.

### Decisions

| Gate | Result | Constant |
|---|---|---|
| 1 | Main claude.ai view = child 0 of the main window's contentView (zoom 1.2); popouts have no claude.ai child view. Sidebar edge: `[data-testid="sidebar"]`. Row model: no link in 1P, so the text-button fallback finds "Scheduled", else "Artifacts" (English labels only). | `ANCHORS = { row: ['a[href="/artifacts"]', 'a[href$="/artifacts"]'], rowBox: "li", rowButtons: '[data-testid="sidebar"] button', rowClass: "button.w-full.shrink-0", rowText: ["Scheduled", "Artifacts"], sidebar: ['[data-testid="sidebar"]', "nav", ".df-hub-rail", ".dframe-nav-scroll"] }` |
| 2 | `useWorktree:true` made a worktree at start (`worktreePath` set, `worktreeLazy` undefined). | `WORKTREE_FROM_START = true` |
| 4 | `dispatchNavigate(getSessionRoute(id))` showed the session. | `NAVIGATE_TO_SESSION = true` |
| 5 | One session-manager chunk (`index.chunk-Bck8_Vp0.js`); `startSession(..., {initiator:"user"})` succeeded; the user's default mode was `auto`. | `START_ATTENDED = true` |
| 6 | `read:jira-work`, `read:jira-user`, `write:jira-work` work (reads proven 2026-11-12; transitions pending Task 13). | none |
| 7 | Ctrl+Shift+J is free in 1P. | `SHORTCUT_KEY = "j"` |
