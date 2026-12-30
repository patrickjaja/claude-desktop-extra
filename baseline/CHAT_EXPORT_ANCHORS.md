# Export chat: anchors

Patch: [`add_feature_chat_export.nim`](../patches/community/add_feature_chat_export.nim). Page half: [`js/chat_export_page.js`](../js/chat_export_page.js). Harness: [`test-chat-export.mjs`](../scripts/tests/community/test-chat-export.mjs) (`--mutants` runs one mutant per guard). Its section R renders upstream's bundled menu code from `tmp/ion-dist` ([`real-menu-rig.mjs`](../scripts/tests/lib/real-menu-rig.mjs), found by content) with real key and mouse events; that the live header uses the same code is an inference.

The patch's only build-time anchor is the bundle's leading `"use strict";` (missing: the build fails). Everything below is remote claude.ai code. A miss is logged once per page as `[cdb-chat-export] <key>: ...` in `claude.ai-web.log`, and in `claude-patches.log` when the Extra bridge is present. The chat's data, id and organization come from the page kit: [CHAT_FEATURES_ANCHORS.md](CHAT_FEATURES_ANCHORS.md).

**Last checked:** 2026-12-30, live against v20.3155.2, code against v20.3155.2 and v20.10192.0. Minified names apply to that version only.

- **live**: confirmed live 2026-12-29 (one hub chat inside a project), claude.ai in a browser.
- **app**: confirmed live 2026-12-30 in the desktop app 20.3155.2.
- **code**: read from code in the local `ion-dist` copy, never seen on the live page.

The live header ("hub") is not in `ion-dist`: no build check can guard it. The warning keys are the only alarm.

## Title menu

| Anchor | Checked | Used for | Warning key |
|---|---|---|---|
| `[data-testid="chat-header"] [data-testid="chat-title-menu"]` | live, app. The outer element is a `DIV` in the app and was a `HEADER` in the browser: never ask for its tag | title button of the hub header | `trigger` (a menu with the delete item is open and no known title button is shown) |
| `[data-testid="session-title-menu"]` | code (`GE9` in `c3547e30a-CiiioU5H.js`) | title button of the bundled header. Cowork tasks have it too, so the route `/chat/<uuid>` is required | `trigger` |
| `aria-expanded="true"` on the title button; the `aria-label` of the `[role="menu"]` equals the button's | live | which menu is the chat's. The label holds the chat title: compared, never logged | `menu` |
| `[role="menu"]` in a portal, in the document only while open | live | the trigger of a look at the page | - |
| `[data-testid="share-chat-trigger"]` | live; code (`wBt`) | our entry goes after it. Can be absent | - |
| `[role="group"]` before the one with `[data-testid="delete-session-trigger"]` | live (the split of the items into groups is approximate) | place without the share item: the end of that group | `items` (neither place, or no plain item to copy) |
| `[data-cds="Icon"]` (a font glyph), `[data-cds="Shortcut"]` | live | replaced / removed in the copy | - (no icon: the entry has none) |
| Escape keydown on `[role="menu"]` closes it and returns the focus to the button | live | closing the menu | - |
| `[data-conv-id]` around the header | live on ONE chat, around the header. In the app it is on `main[data-testid="chat-column"]` BESIDE the header, with nothing above the title button. Never seen in a split view; no hit in the bundled copy | which chat, see "Which chat is it" | `pane` (no entry: the ids contradict the address or each other, or two chats and no id) |
| Arrow keys go over registered items only; from another element in the popup they start again at the first or last one; an item's `focus` sets the position; no item is skipped for being disabled | code (`eG`, `disabledIndices:BB` in `vendor-frame-D-57CNVp.js`) | our own steps to and from the entry | - |
| Letter keys: the menu's `onKeyDownCapture` looks for a `[role^="menuitem"]` whose text, after `trimStart()`, starts with the letter; a hit holds back all shortcut letters for a second. Shortcuts are found by `aria-keyshortcuts` (and by `data-cds-shortcut` outside the menu) | code (`QO`, `gn`, `ct` in `shared-26-7U12XN3i.js`; `ff` in `shared-frame-DZwuy5f1.js`) | the text of our entry starts with U+2060, which `trimStart()` keeps, so no letter finds it; its name comes from `aria-label`. The copy keeps only `class`, `style`, `role`, `data-cds`, `data-cds-icon-row`, `aria-hidden` | - |
| A release of the mouse button on an item acts when the press was on the title button | code (`onMouseUp` in `GX`, `vendor-frame-D-57CNVp.js`) | the entry does the same, from 200 ms after it was drawn | - |

Other keys: `export` (a failed export: the kit's reason and the HTTP status, or the format), `error` (adding the entry threw), `dialog` (the dialog could not be opened).

## Which chat is it

A missing entry is accepted, another chat saved is not.

- The id nearest to the title button counts: of a box around it, else of the one visible column (`main[data-conv-id]` or `[data-testid="chat-column"][data-conv-id]`) in the smallest box that has one. Two columns there: no entry. An element inside a chat that carries such an id is ignored.
- One title button: that id must not contradict the address. No id at all: the address.
- Two or more: the id must belong to this title only, and one of the ids must be the address.

**Measured:** one chat in the desktop app (2026-12-30): title button in a `DIV` beside `main[data-conv-id]`. **Never measured:** a split view with two chats, and that the address is always one of the two.

**Cannot be detected:** a page in which each title shares its box with the OTHER chat's column. Both ids are then known and different, and the two chats would be swapped. The ids alone do not show it. The saved file carries the title of the chat that was really fetched.

## Which organization is it

The page kit asks with the cookie `lastActiveOrg`, which all windows share. After a switch in another window it can name an organization the chat is not in: claude.ai then answers 403 or 404 and nothing is exported. The dialog says so and names a deletion as the other possible reason.

A closer source, read in 20.10192.0 and not measured: the page's own requests for the chat are `/api/organizations/<org>/chat_conversations/<chat id>...` (`c88be3079`), and `performance.getEntriesByType("resource")` lists them without a new request. It is not used: the kit's `fetchTree` takes no organization, a chat can be drawn without that request, and Chromium keeps only the first 250 entries unless they are cleared. The address and the chat's data (run 3's tree) name no organization.

## Known differences with the switch on

- No letter reaches the entry; arrow keys, Home, End and the pointer do.
- With the focus on the entry, upstream may still count the row the focus came from as the current one. Its shortcut letters work from there (R renames). The first letter of that row (S after an arrow step from Share) went to Share in run 2 of the app and stayed on the entry in run 3, as in the real-menu rig.
- After "Move to project" was open, the first pointer move onto the entry closes the submenu and leaves the entry unlit; the next move lights it (app).

## Keys in the dialog

Our `keydown` listener sits on `window` in the capture phase and stops the event there. Listeners on `document` and below, and `window` listeners added after ours, see nothing. Capture listeners the page added to `window` before ours run first and cannot be stopped; the bundle has several (`index-CjixvTRs.js`, `frame-shell-chrome-8cI_nLCB.js`). Live probe 13 covers them.

## A reply that is still being written

If the newest reply of the chat says so at Export (`writing` of the page kit), the result carries a note. What claude.ai sends for such a reply was not measured.

## Saving

A click on `<a download="name">` with a Blob URL makes the app show its native save dialog for .md, .html and .json, keeps the name and needs no user gesture. Cancel leaves no file, and the page is not told. The first dialog can take over 3 s. Measured in the app on 2026-12-29 with the link attached to the page and the URL revoked after 60 s, as the code does it.

The last choice is in the page's `localStorage` under `cdb-chat-export` (format and three switches, no chat data).

## Console recipe

On an open chat with its title menu open (DevTools on the claude.ai view). Prints no title:

```js
(()=>{const t=[...document.querySelectorAll('[data-testid="chat-header"] [data-testid="chat-title-menu"],[data-testid="session-title-menu"]')].filter(e=>e.getClientRects().length),o=t.find(e=>e.getAttribute("aria-expanded")==="true"),m=o&&[...document.querySelectorAll('[role=menu]')].find(e=>e.getAttribute("aria-label")===o.getAttribute("aria-label"));return JSON.stringify({buttons:t.map(e=>e.dataset.testid),expanded:!!o,menu:!!m,pane:!!(o&&o.closest("[data-conv-id]")),groups:m&&[...m.querySelectorAll('[role=group]')].map(g=>[...g.querySelectorAll('[role^=menuitem]')].map(i=>i.dataset.testid||(i.hasAttribute("data-cdb-chat-export")?"OURS":"?")))})})()
```

Expected: one button, `expanded` and `menu` true (`pane` is false in the app), `OURS` once, right after `share-chat-trigger`.

In `ion-dist`, for the bundled header:

```bash
grep -laF '"data-testid":"session-title-menu"' tmp/ion-dist/assets/v1/*.js   # one file
grep -laF '"data-testid":"share-chat-trigger"' tmp/ion-dist/assets/v1/*.js   # one file
```

## Files that Claude writes

Seen in the app on 2026-12-30: a file made in a hub chat is a `tool_use` named `Write`, delivered with `SendUserFile`, not an `artifacts` call. The formatter shows it as it shows an artifact.

| Tool | Fields | Checked |
|---|---|---|
| `Write` | `file_path`, `content` | name live in the app; fields read from code (`cae0a2e3c`, `c3547e30a`) |
| `Edit` | `file_path`, `old_string`, `new_string`, `replace_all` | code (`c3547e30a`; `replace_all` beside `old_string` in the page's own replay of edits) |
| `create_file`, `str_replace` | `path`, `file_text`; `path`, `old_str`, `new_str` | code (`cae0a2e3c`, `c3547e30a`) |
| a result with `cancelled` | the call counts as not applied | code (`cae0a2e3c`) |

A file made in another way (a shell command, an upload) has no text in the chat data and is only named where the chat names it. A change made by a shell command between two calls is not seen: the text shown is what the file tools left. Two spellings of one path (`/a/x`, `/a/./x`) count as two files.

**Did the call run?** The text is shown only when the exported messages hold a `tool_result` with the call's id, in any message. None: "not confirmed". `is_error` or `cancelled`: "call failed". A refusal that is written only in the result's text cannot be recognised.

**Whose tool is it?** A connector can have a tool of the same name. A call counts as Claude's own when all of this holds:

1. No `is_mcp_app`, `mcp_server_url`, `mcp_server_uuid`.
2. A `tool_origin`, when there is one, is `first_party`; then the integration name does not matter.
3. Without a `tool_origin`: no `integration_name`, or exactly the one of that tool: `"Claude Code"` for `Write` and `Edit`, `"File Creation"` for `create_file` and `str_replace`.
4. Its result passes the same three points.

- **Measured** (desktop app 20.3155.2, 2026-12-30, one chat): `Write`, `WebSearch`, `SendUserFile` and their results carry `integration_name: "Claude Code"` and none of `tool_origin`, `mcp_server_url`, `mcp_server_uuid`, `is_mcp_app`. `Edit` with that name is inferred.
- **Code** (20.3155.2 and 20.10192.0, the same in both): points 1 and 2 are upstream's own test for a connector (`yc` in `c3547e30a-CiiioU5H.js`; `CVC` in `c698f0e3d-DW_H2r-I.js`), which would take the measured `Write` for a connector's. Its list of written files does not use that test: it goes by the tool's name and a path, and reads an integration name only for a call without a path, where it knows `"File Creation"` (`cae0a2e3c`). No code compares an integration name with `"Claude Code"`, and there is no list of names. So the two names here are ours, and they are narrower than upstream's file list: connectors were recorded with nothing but their name (measured in the desktop app 20.3155.2).
- **A new name, or an unknown shape:** an ordinary tool call. Without "Include tool calls" the export says at that place and in the notes that the file's text is not shown and which option shows the call. A call that is certainly a connector's (points 1 and 2) gets no such note.
- **Not detectable:** a connector that somebody named exactly `Claude Code`, with a tool named exactly `Write`, that is recorded without any mark of a connector.

## Live probe list

Run 2 (2026-12-30, desktop app) passed 2 to 5, 6 (with the unlit row above), 7, 12, 13 and 18, and 8 with the focus in the composer. A pop-out has no title menu and no page script (14). 

Run 3 (2026-12-30, app 20.3155.2) confirmed the entry in the real title menu, the keys of 3 and 4 and the close paths of 5, and passed 11 for a change of chat: 15 changes between three chats, the menu opened 0 to 2.5 s later. The column's `data-conv-id` was still the old one at 0 and 0.15 s and current at 0.4 s; the entry was there within 0.45 s of the click in all 14 menus, no warning. 19: the fields are recorded above; that the file's text appears under the rule described above has been checked against recorded chat data only, not in the app.

Not reported in either run, so still open: 1, 8 with the title menu open, 9, 10, 11 for the split view, 15, 16 for the attachment, the very long chat and HTTP 413, 17, 20, a light theme.

In the real app, signed in, switch on, in this order. Stop at the first failure of 1 to 5.

1. The attributes of the entry, read once in DevTools (names only), and the console recipe above.
2. The entry: place, icon size, label, star at the right edge; highlight by pointer (light, dark, a custom theme).
3. Arrow keys through the whole menu in both directions, Home, End, Enter, Space; one row lit at a time.
4. Letters with the entry present, on a throwaway chat: R, P, U, A; E then R; S from the entry.
5. Every way to close: after a click and after a key the menu is gone and the dialog has the focus; after Escape, Cancel and the backdrop the focus is on the title button and the page scrolls and reacts (upstream's menu is modal and locks scrolling while open). Also: a double click on the entry; press on the title button, drag to the entry, release.
6. Open "Move to project" by hover and by click, then go to the entry.
7. The native save dialog for the three formats: name, extension, content; cancel (is "Chat ready to save" right there?); saving after more than 60 s in it (the URL is revoked by then).
8. The command from Custom Shortcuts with the focus in the composer, and with the title menu open.
9. Rename, pin, mark as read, then open the menu again: one entry.
10. A chat outside a project; one without the share item; the bundled header, if an account still gets it.
11. (Never measured.) Split view: chat + chat, chat + Code, chat + Cowork: `data-conv-id` of each pane, the number of title buttons, the smallest box around each title button and what is in it, the chat that is exported, and whether the address is one of the two. Also right after a change from one chat to another: does the id follow the address?
12. Export while a reply is being written: what claude.ai sends, what the file and the note say.
13. In the dialog while a reply is being written: Escape closes the dialog and does not stop the reply; Ctrl+K does nothing.
14. A pop-out window: entry, dialog, save dialog.
15. Code tab, Cowork task, sidebar menus: no entry, no `[cdb-chat-export]` line.
16. A chat with an artifact, an edited message, a regenerated reply and an attachment, all options on; a very long chat (time, whether the page stays usable); the sentence for HTTP 413.
17. A click on the dimmed area over the title bar (a drag region): does it close the dialog?
18. Restart the app: the choice is remembered.
19. A written file, then a change to it in a later message (`Edit`): the export without "Include tool calls" shows both texts. Keep the tree, and note the fields of the `Edit` call named under "Whose tool is it".
20. Stop a reply while Claude writes a file: does the tree keep the `tool_use`, is its input whole, is there a `tool_result`, in which message, with `is_error` or `cancelled`?
