# Built-in MCP Servers - Claude Desktop v1.13576.0

> **Roster re-verified against v20.12914.0** (2026-12-31; bump v20.10192.1 -> v20.12914.0, Electron 45.8.2 unchanged, diffed against a pristine v20.10192.1 extract): **no server and no tool added, removed or renamed** (`registerInternalMcpServer` exported once, the `serverName:` value set, the 31-entry server-uuid map and the `{name:"...",description:` tool sweep are identical). `mcp__<server>__<tool>` unique literals 98 -> 102: the four new ones (`mcp__cowork__writing_draft_v0`, `mcp__session_info__ask_decision`, `mcp__session_info__post_widget`, `mcp__session_info__request_decision`) are keys of a new map from tool name to the formatter of scheduled-run summaries; the tools existed before. The reminders in tasks that this release adds for 3P are the `send_later` tool of v20.10192.0. Agent SDK `0.3.358` unchanged; the bundled MCP files (`github-mcp-server`, `office365-mcp-stdio.mjs`, the PDF worker) are byte-identical.
>
> **Roster re-verified against v20.10192.0** (2026-12-30; bump v20.3155.2 -> v20.10192.0, Electron 45.8.2 unchanged, diffed against a pristine v20.3155.2 extract): **no server added, removed or renamed** (`registerInternalMcpServer` exported once, the `serverName:` value set and the 31-entry server-uuid map are identical). **Three new tool literals** (`mcp__<server>__<tool>` unique 95 -> 98): `mcp__scheduled-tasks__send_later` (schedule a message to be delivered back into the same session; `message`, `delay_minutes` or `at`, one-minute granularity, at most 100 waiting reminders on the computer and 100 check-ins in a row without a user message; a due message waits for a running turn and is delivered at next launch if the app was closed) and `mcp__scheduled-tasks__delete_trigger` (cancel one by `trigger_id`), both defined in their own chunk beside the scheduled-tasks server and both in the always-allowed list next to `list_scheduled_tasks`; and `mcp__cowork__comparison_card_display_v0` (a display card, in the widget list next to `product_carousel_display_v0`). None has a platform check.
>
> **Roster re-verified against v20.3155.1** (2026-12-25; bump v19.56994.1 -> v20.3155.1, Electron 45.8.2 unchanged, diffed against a pristine v19.56994.1 extract): **no server added, removed or renamed; one tool added to the `cowork` server: `edit_version`** (typed artifacts: publish a new version of an artifact by replacing text in its current document; `base_version`, `edits` (1 to 64 `{old_text,new_text}`), optional `label`, `path`, `title`, `shared_live`; it sits between `publish_files` and `list_types` in the same tool list and in the seven-name list beside the refusal text `This request can't be allowed here.` (`["mcp__cowork__create_from_type","mcp__cowork__publish_files","mcp__cowork__edit_version","mcp__cowork__db_write","mcp__cowork__upload_asset","mcp__cowork__delete_asset","mcp__cowork__delete_artifact"]`); platform-neutral, no Linux gate). `message_compose_v1` (already a `post_widget` card kind in v19.56994.1) now also appears as `mcp__cowork__message_compose_v1` next to the `chart_display_v0`-style display widgets (`iHn=[rHn,...bLn]`); it is not a new tool of this roster. `registerInternalMcpServer` still exported once, now `registerInternalMcpServer:()=>Qze` (was `Vze`). Server-uuid map unchanged (31 entries, byte-identical). `mcp__<server>__<tool>` literals `157/93 -> 159/95` (total/unique), `serverName:` `192 -> 195` (no new value), `{name:"...",description:` sweep `182 -> 183`. `@anthropic-ai/claude-agent-sdk` `0.3.358` (was `0.3.355`; 1 copy); pinned Claude Code `2.1.355 -> 2.1.358`. Bundled MCP files unchanged in size: `github-mcp-server` 25,866,400 B, `office365-mcp-stdio.mjs` 7,491,649 B, `pdfExtractorProcess.mjs` 466,960 B, `pdf.worker.mjs` 1,089,813 B. The Design window (`designWindow.js`, `claudeDesignWindow` capability) is gone; it had no MCP server.
>
> **Roster re-verified against v19.56994.1** (2026-12-23; bump v19.39161.7 -> v19.56994.1, Electron 45.7.0 -> 45.8.2, diffed against a pristine v19.39161.7 extract): **one server added: `ccd_cloud_tasks`** (see "CCD Cloud Tasks" below). `registerInternalMcpServer` still exported once, now `registerInternalMcpServer:()=>Vze` (was `WVe`). Server-uuid map 30 -> 31 entries (`ccd_cloud_tasks:"0fd15d15-bc5f-45ae-815a-4979e3c8b35c"`; the separate small map lists it as `null`, like `office` and `"remote-devices"`). Tools: `ccd_session` lost **`mark_chapter`** (the session start now passes `toolAliases:{mcp__ccd_session__mark_chapter:"MarkChapter"}`, so an old call goes to a `MarkChapter` tool outside this server); `session_info` gained **`conversation_search`, `recent_chats`, `read_conversation`**. `mcp__<server>__<tool>` literals `157/96 -> 157/93`, `serverName:` `191 -> 192`, `{name:"...",description:` sweep `200 -> 183` (most of the difference is schema text of `bash`, `edit`, `glob`, `grep`, `read` and `write`, which no longer appear). `@anthropic-ai/claude-agent-sdk` `0.3.355` (was `0.3.354`; 1 copy). Bundled MCP files unchanged in size: `github-mcp-server` 25,866,400 B, `office365-mcp-stdio.mjs` 7,491,649 B, `pdfExtractorProcess.mjs` 466,960 B, `pdf.worker.mjs` 1,089,813 B.
>
> **Roster re-verified against v19.28495.1** (2026-12-16; bump v19.9903.1 -> v19.28495.1, Electron unchanged, diffed against a pristine v19.9903.1 extract): **one server added: `claude-app-views`** (a per-session SDK-type server, see "App views (`claude-app-views`)" under the SDK-type section; no platform check seen on its registration path). No server removed or renamed. `registerInternalMcpServer` still exported once, now `registerInternalMcpServer:()=>WVe` (was `mVe`). Server-uuid map (30 entries around `ccd_turn`) unchanged; the new server's data-flow id sits in a separate small map (`"claude-app-views":"1dfb2255-5363-4028-b956-75f8087e2ce0"`, next to `"claude-in-chrome"`, `"computer-use"`, `visualize`, `memory`, `office:null`, `"remote-devices":null`). `mcp__<server>__<tool>` literals `166/94 -> 167/94` (unique set identical: the new tools are built from template literals `` `mcp__${hrr}__${grr}` ``, so they are not plain literals). `serverName:` `183 -> 189`, `{name:"...",description:` sweep `189/173` (identical set). `@anthropic-ai/claude-agent-sdk` `0.3.347` (was `0.3.345`; 1 copy). Bundled MCP files (v19.9903.1 -> v19.28495.1): `github-mcp-server` 24,936,610 B -> 25,866,400 B, `office365-mcp-stdio.mjs` 7,234,070 B -> 7,625,536 B, `pdfExtractorProcess.mjs` 457,601 B -> 457,896 B, `pdf.worker.mjs` 1,089,813 B (unchanged).
>
> **Roster re-verified against v19.9903.0** (2026-12-10; major bump v18.57950.2 -> v19.9903.0, Electron 45.6.1 -> 45.7.0, diffed against a pristine v18.57950.2 extract): **no server added, removed or renamed.** `registerInternalMcpServer` still exported once, now `registerInternalMcpServer:()=>hVe`. Server-uuid map unchanged (`30` entries). `mcp__<server>__<tool>` literals: `162/91 -> 166/94` (**+3 unique**: `mcp__Claude_Browser__computer`, `mcp__claude-code-remote__list_events`, `mcp__memory__marker_only_not_a_tool_call`; 0 removed). `serverName:` -> **183** (181). `{name:"...",description:` sweep -> `189/173` (unchanged). `@anthropic-ai/claude-agent-sdk` `0.3.341` (unchanged; 1 copy). Bundled MCP files: `github-mcp-server` 24,936,610 B (unchanged), `office365-mcp-stdio.mjs` 7,234,070 B (was 7,171,712 B), `pdfExtractorProcess.mjs` 457,601 B (was 451,728 B), `pdf.worker.mjs` 1,089,813 B (unchanged).
>
> **Roster re-verified against v18.57950.2** (2026-12-10; bump v18.35363.2 -> v18.57950.2, Electron 45.6.1 unchanged, diffed against a pristine v18.35363.2 extract): **no server removed; new `mcp__claude-device__*`, `mcp__ehr__tool`, `mcp__scheduled-tasks__delete_scheduled_task` / `run_scheduled_task`, `mcp__session_info__read_transcript`, and `mcp__visualize__read_me` / `show_widget` literals.** `registerInternalMcpServer` still exported once, now `registerInternalMcpServer:()=>Gqe`. `mcp__<server>__<tool>` literals: `143/81 -> 162/91` (**+10 unique**; 0 removed). `serverName:` -> **181** (177). `{name:"...",description:` sweep -> `189/173` (unchanged). `@anthropic-ai/claude-agent-sdk` `0.3.335 -> 0.3.341`; bundled Claude Code `2.1.341`.
>
> **Roster re-verified against v18.35363.2** (2026-12-05; bump v18.19841.1 -> v18.35363.2, Electron 45.4.1 -> 45.6.1, diffed against a pristine v18.19841.1 extract): **no server added, removed or renamed; 1 new `claude-in-chrome` tool (`request_user_tab`) + new `ccd_session` / `ccd_host` / `ccd_session_mgmt` `mcp__*` literals.** `registerInternalMcpServer` still exported once, now `registerInternalMcpServer:()=>IGe`. `mcp__<server>__<tool>` literals: `114/71 -> 143/81` (**+11 unique**: `mcp__ccd_host__keep_draft`, `mcp__ccd_pr__set_auto_merge`, `mcp__ccd_session__discard_drafts`, `mcp__ccd_session__send_to_draft`, `mcp__ccd_session__show_draft`, `mcp__ccd_session__try_drafts`, `mcp__ccd_session_mgmt__set_remote_control`, `mcp__ccd_session_mgmt__set_session_effort`, `mcp__ccd_session_mgmt__set_session_fast_mode`, `mcp__ccd_session_mgmt__set_session_model`, `mcp__claude-in-chrome__request_user_tab`; **-1 removed**: `mcp__Claude_Browser__preview_start`). `serverName:` -> **177** (173). `{name:"...",description:` sweep -> `189/173` (was `188/172`: **+1 added** `request_user_tab`, no platform gate; 0 removed). Bundled MCP files: `github-mcp-server` 24,936,610 B (unchanged), `office365-mcp-stdio.mjs` 7,171,712 B (was 7,097,787 B), `pdfExtractorProcess.mjs` 451,728 B (was 447,280 B), `pdf.worker.mjs` 1,089,813 B (unchanged); `@anthropic-ai/claude-agent-sdk` `0.3.334 -> 0.3.335`; bundled Claude Code `2.1.335`.
>
> **Roster re-verified against v18.19841.1** (2026-12-03; major bump v6.28899.2 -> v18.19841.1, Electron 45.3.3 -> 45.4.1, diffed against a pristine v6.28899.2 extract): **no server added, removed or renamed; 6 typed-artifact asset/comment tools added on `cowork`, 5 Office add-in tools and 3 CU Teach Mode tools removed.** `registerInternalMcpServer` still exported once, now `registerInternalMcpServer:()=>tGe` (was `eDe`; 696 -> 841 `index.chunk-*`). Server-uuid map unchanged (30 entries). `mcp__<server>__<tool>` literals: `108/67 -> 114/71` (**+4 unique**: `mcp__Claude_Browser__preview_start`, `mcp__ccd_view__get_layout`, `mcp__computer-use__request_access`, `mcp__cowork__delete_asset`; 0 removed). `serverName:` -> **173** (171). `{name:"...",description:` sweep -> `188/172` (was `190/174`): **+6 added** (all `cowork` typed-artifact asset & comment tools, no platform gate: `delete_asset`, `list_assets`, `read_asset`, `read_comments`, `reply_comment`, `resolve_comment`), **-8 removed** (5 Office add-in MCP tools: `close_office_file`, `list_connected_workbooks`, `office_addin_get_context`, `office_addin_run`, `open_office_file`; and 3 CU Teach Mode tools: `request_teach_access`, `teach_batch`, `teach_step`). Bundled MCP files (`github-mcp-server` 24,936,610 B, `office365-mcp-stdio.mjs` 7,097,787 B, `pdfExtractorProcess.mjs` 447,280 B, `pdf.worker.mjs` 1,089,813 B) all size-identical; `@anthropic-ai/claude-agent-sdk` `0.3.328 -> 0.3.334`; bundled Claude Code `2.1.334`.
>
> **Roster re-verified against v6.28899.2** (2026-11-21; major bump v5.11492.5 -> v6.28899.2, Electron 45.2.1 -> 45.3.3, diffed against a pristine v5.11492.5 extract): **no server added, removed or renamed; one tool added to the `cowork` server.** `registerInternalMcpServer` is still exported once, now as `registerInternalMcpServer:()=>eDe` (was `fDe`; 604 -> 696 `index.chunk-*`). The server-uuid map still has the same 30 entries with the same uuids. `mcp__<server>__<tool>` literals: 108 total (106), **67 unique** (66): the one new literal is `mcp__cowork__upload_asset`. `serverName:` -> **171** (163). The `{name:"...",description:` sweep -> 190 / 174 unique (152 / 138), but only **one** new entry is an MCP tool: **`upload_asset`** (typed-artifact tool of the `cowork` server: "Add local files to an artifact as assets, which its page loads by url ... up to 10 files a call, 20 MiB each"; listed with `create_from_type`, `publish_files` and `db_write` in the write-tool array `X1t`, as of v6.28899.2), so the typed-artifact set is eleven tools. The other 35 new `{name,description}` entries are the Claude Code slash-command table (`autocompact`, `batch`, `compact`, `config`, `doctor`, `loop`, `model`, `simplify`, ..., array `PL` as of v6.28899.2), not MCP tools. No platform gate in any of it. `@anthropic-ai/claude-agent-sdk` 0.3.325 -> 0.3.328 (one `CLAUDE_AGENT_SDK_VERSION` copy); bundled Claude Code 2.1.325 -> 2.1.328. Counting method as below (python over `tmp/{old,new}-bundle.js`).
>
> **Roster re-verified against v5.1231.0** (2026-11-11; major bump v4.23118.1 -> v5.1231.0, Electron 45.2.1, diffed against a pristine v4.23118.1 extract): **no server added, removed or renamed; one tool added to the `cowork` server.** `registerInternalMcpServer` is still exported once, now as `registerInternalMcpServer:()=>zEe` (was `jTe`; 510 -> 582 `index.chunk-*`). `mcp__<server>__<tool>` literals: 106 total (100), **66 unique**, the same set; the six extra literals are all `mcp__cowork__present_files` (1 -> 7, now also spelled out in allowed-tool arrays). `serverName:` -> **162** (158; renames and inlined call sites). The `{name:"...",description:` sweep -> **153** (153) but with one swap in the unique set (138 each): **added `list_design_systems`**, removed `summarize_conversation`. `list_design_systems` is a new typed-artifact tool of the `cowork` server (`wvn="list_design_systems"`, name built as `` `mcp__${XC}__${wvn}` `` with `XC="cowork"`, so the literal sweep does not see it; schema `{type:"object",properties:{}}`, `readOnlyHint:!0`, `idempotentHint:!1`): it returns the person's design systems, the default first and the only entry marked, and the typed-artifact instructions now tell Claude to call it for the "Design System" type instead of `list_typed_artifacts` (which already existed in v4.23118.1, 6 references, now 9). The typed-artifact set is therefore ten tools, not nine. `summarize_conversation` was never an MCP tool: it was the forced `tool_choice` of the old `compactionService` Anthropic-API call (7 `compactionService` references in v4.23118.1, 0 now); that summarizer is gone from the bundle. No platform gate in any of it. Bundled GitHub connector `github-mcp-server` unchanged (24,936,610 B, same size); `@anthropic-ai/claude-agent-sdk` 0.3.321 (one `CLAUDE_AGENT_SDK_VERSION` copy, unchanged); bundled Claude Code 2.1.321 (unchanged number; v4.23118.1 pinned an rc build, `/claude-code-releases/rc/08fd8c1c...`, v5.1231.0 pins the release `76bc7350...` at `/claude-code-releases`); bundled Electron 44.9.3 -> 45.2.1. Counting method: python over `tmp/{old,new}-bundle.js` (concat of `index.pre.js`, `index.js` and the chunks), `grep -aoE 'mcp__[A-Za-z0-9_-]+__[A-Za-z0-9_-]+'`, `grep -aoE '\{name:"[^"]+",description:'`, `grep -aoE 'serverName:'`.
>
> **Roster re-verified against v4.23118.1** (2026-11-10; point fix v4.23118.0 -> v4.23118.1, diffed against a pristine v4.23118.0 extract): **no server or tool change.** `registerInternalMcpServer` is still exported once, as `registerInternalMcpServer:()=>jTe` (as of v4.23118.1); `mcp__<server>__<tool>` literals 100 total, **66 unique**, the same set; `serverName:` 158.

> **Roster re-verified against v4.23118.0** (2026-11-05; bump v4.16336.0 -> v4.23118.0, diffed against a fresh v4.16336.0 extract): **no server added, removed or renamed, no tool added or removed.** `registerInternalMcpServer` is still exported once, now as `registerInternalMcpServer:()=>jTe` (523 -> 509 `index.chunk-*`). `mcp__<server>__<tool>` literals unchanged: 100 total, **66 unique**, the same set. `serverName:` -> **158** (155; renames and inlined call sites only), the `{name:"...",description:` sweep -> **153** with an identical tool-name set. Single `@anthropic-ai/claude-agent-sdk` copy, 0.3.317.

> **Roster re-verified against v4.16336.0** (2026-11-03; bump v4.4212.0 -> v4.16336.0, diffed against a fresh v4.4212.0 extract): **no server added, removed or renamed.** `registerInternalMcpServer` is still exported once, now as `registerInternalMcpServer:()=>Rwe` (was `GCe`; 494 -> 523 `index.chunk-*`). `mcp__<server>__<tool>` literals unchanged: 100 total, **66 unique**, the same set (python `re.findall(r"mcp__[\w-]+__[\w-]+")`). `serverName:` -> **155** (154). The `{name:"...",description:` sweep -> **138** (140), two tool-set changes: (1) the launch-preview VNC tools (`.claude/launch.json` entries of `type:"framebuffer"`) were renamed `framebuffer_*` -> `screen_*` (`screen_list`, `screen_shot` (was `framebuffer_screenshot`), `screen_zoom`, `screen_cursor_position`, `screen_click`, `screen_move`, `screen_drag`, `screen_scroll`, `screen_type`, `screen_key`, `screen_hold_key`, `screen_batch`), and `framebuffer_attach` was replaced by `screen_show` ("Open a screen beside this chat so the person can watch it or take over"); the extra-tool gate is still GrowthBook `4141490266` (``[...Na,...e?Pa:[]]``); (2) the Claude in Chrome tool definitions `shortcuts_list` / `shortcuts_execute` were removed (upstream changelog: "Removed the tools that let Claude list and start shortcuts saved in the Claude in Chrome extension"; the names survive only in a dotted tool-name allowlist string). No platform gate in either. Bundled GitHub connector unchanged (24,936,610 B); `@anthropic-ai/claude-agent-sdk` 0.3.317 (one copy); bundled Electron 44.9.3 (unchanged).
>
> **Roster re-verified against v4.4212.0** (2026-10-30; bump v4.29.0 -> v4.4212.0, diffed against a fresh v4.29.0 extract): **no server added, removed or renamed, no tool added or removed.** `registerInternalMcpServer` is still exported once, now as `registerInternalMcpServer:()=>GCe` (was `BCe`; 483 -> 496 `index.chunk-*`). `mcp__<server>__<tool>` literals: 100 total, **66 unique** (97 / 63): the three new literals are existing typed-artifact tools of the `cowork` server, `mcp__cowork__create_from_type`, `mcp__cowork__publish_files` and `mcp__cowork__db_write`, now also spelled out in an array spread into a session's allowed-tool set. The `{name:"...",description:` sweep -> **140** (139): `list_artifacts` (already a `cowork` tool) is now defined inline. `serverName:` -> **154** (153), one more non-literal call site. No platform gate in any of it. Bundled GitHub connector `github-mcp-server` unchanged (24,936,610 B); `@anthropic-ai/claude-agent-sdk` 0.3.309 (one copy); bundled Electron 44.9.3 (unchanged). Counting method as for v2.7032.0 (concat `index.pre.js` + `index.js` + 496 `index.chunk-*`; python `re.findall`).
>
> **Roster re-verified against v4.29.0** (2026-10-28; major bump v3.6556.2 -> v4.29.0, diffed against a fresh v3.6556.2 extract): **no server added, removed or renamed, no tool added or removed.** `registerInternalMcpServer` is still exported once, now as `registerInternalMcpServer:()=>BCe` in `index.chunk-Sq9qOqtc.js` (was `iCe` in `index.chunk-Dq5Ox9te.js`; 462 -> 483 `index.chunk-*`). The server-uuid map (`F6`, was `G3`; its second copy `K4e`, was `d0e`) is byte-identical: same 30 entries, same uuids. `mcp__<server>__<tool>` literals: 97 total, **63 unique**, identical counts per literal. The `{name:"...",description:` sweep is an identical set of **139**. `serverName:` -> **153** (147): six more non-literal call sites, no new server name. They come from refactors: the Claude in Chrome bridge now checks which account the extension socket connected as (`identity()` = `ok` / `other` / `signed_out`; on `other` it logs "Closing the bridge socket: it connected as a different account from the one signed in", tracks `chrome_bridge_identity_mismatch` and reconnects; `sendFrame` sends nothing unless the identity is `ok`), the Android-emulator definition is now produced by a factory keyed on the per-kind table (``serverName:X.Y[k].serverName,tools:[],getDynamicTools:...``), and the Cowork/Chat session builder drops a device-level Claude Code MCP server whose name matches an organization connector (``it.filter((({serverName:e})=>!at.some((t=>t.serverName===e))))``, then `deniedMcpServers:it`). No platform gate in any of them, so all apply on Linux; the account check means a profile signed into another account than the one the Chrome extension uses no longer gets browser tools from it. **Bundled GitHub connector upgraded:** `app.asar.unpacked/resources/github-mcp/github-mcp-server` 19,931,320 -> 24,936,610 B, Go module `github.com/github/github-mcp-server v1.6.0` -> `github.com/github/github-mcp-server/v2 v2.0.2` (still a statically linked ELF, no glibc floor). The app's GitHub write-tool list grows 30 -> 35 (`update_issue_comment`, `delete_repository`, `create_repository_ruleset`, `custom_properties_write`, `assign_copilot_to_issue_with_intent`) and the always-ask set gains `pull_request_review_write` and `delete_repository` (`new Set(["merge_pull_request","push_files","create_or_update_file","delete_file","actions_run_trigger","pull_request_review_write","delete_repository"])`). **Managed `managedMcpServers` schema additions** (index.pre.js zod + the main-bundle copy): `toolTimeoutSec` (per-server tool timeout, 5 to 3,600 s, overrides `mcpToolTimeoutSec`), `defaultState` (`off` keeps a remote connector out of sessions until the person turns it on), `oauth.omitResource`, and `platformOverrides` keyed `win32` / `darwin` / `linux` (Linux takes the macOS path rule, "write a macOS or Linux path here: no drive letter, no backslash"). Bundled 3p servers byte-identical: `office365-mcp-stdio.mjs` 7,040,604 B (sha1 `3effafa0...`), `pdfExtractorProcess.mjs` 426,209 B, `pdf.worker.mjs` 1,089,813 B. Bundled Electron 44.9.3 (unchanged). The eIPC channel namespace uuid rotated (`$eipc_message$_87174834-984b-40a6-..._$_` -> `$eipc_message$_369cae0c-d499-44d7-bb54-5ae0495b5a47_$_`); nothing of ours hardcodes it. Counting method as for v2.7032.0 (concat `index.pre.js` + `index.js` + 483 `index.chunk-*`; python `re.findall` with the patterns quoted here).
>

> **Roster re-verified against v3.6556.2** (2026-10-23; bump v3.1623.3 -> v3.6556.2, diffed against a fresh v3.1623.3 extract): **no server added, removed or renamed.** `registerInternalMcpServer` is still exported once, now as `registerInternalMcpServer:()=>iCe` (was `rCe`, in `index.chunk-Dq5Ox9te.js`; 462 `index.chunk-*`). The server-uuid map (`G3`, was `r4`; its second copy `d0e`, was `IZe`) is byte-identical: same 30 entries, same uuids. `mcp__<server>__<tool>` literals: 97 total, **63 unique**, identical counts per literal. `serverName:` -> **147** (145): two more non-literal call sites, the quoted server-name literals are an identical set. **Nine new tools on the existing `cowork` server, the typed-artifact tools** (`[TypedArtifact]` log tag): `list_types`, `describe_type`, `create_from_type`, `list_files`, `read_file`, `publish_files`, `db_get`, `db_list`, `db_write` (constants exported next to `create_artifact`/`list_artifacts`, `mcp__cowork__<tool>` built from the `cowork` server-name constant, all `alwaysLoad:!0`). They make and fill artifacts from published artifact types and read/write an artifact's shared database by calling the app's local artifact service (`frameTools.call`), and refuse with "Artifacts made from types cannot be opened in this app right now" when no type is openable. They are pushed only when the session builder passes `frameTools`, i.e. `hasFrameTools` = a host-loop Cowork session that is not typed and not a scheduled task, AND at least one artifact type is openable (`t.Zo().length>0`); openable = in 1p the type is in the server-provided set and not admin-disabled, in 3p the managed key `artifactsEnabled` is true (plus the per-type `artifacts<Type>Enabled`). No platform gate, so this applies on Linux. So the `{name:"...",description:` sweep (`grep -aoP '\{name:"[A-Za-z0-9_-]+",description:' | sort -u`) goes 131 -> **139**: +9 typed-artifact tools, -1 `schedule`, which was not an MCP tool but the Cowork built-in **`schedule` skill** (flag `3300773012` param `skillDescription`, "Create or update a scheduled task that runs automatically"); the skill is gone, flag `3300773012` now only carries scheduler params (`scheduledTaskPostWakeDelayMs`, `scheduledTaskOfflineGateEnabled`, `scheduledTaskDispatchAckEnabled`), and the `scheduled-tasks` MCP server and its `mcp__scheduled-tasks__*` literals are unchanged. Bundled 3p servers: `office365-mcp-stdio.mjs` 6,996,235 -> 7,040,604 B, `pdfExtractorProcess.mjs` 425,969 -> 426,209 B; `pdf.worker.mjs` 1,089,813 B and `github-mcp/github-mcp-server` 19,931,320 B unchanged. Bundled Electron 44.9.3 (was 44.9.0).
>
> **Roster re-verified against v3.1623.0** (2026-10-21; bump v2.42304.2 -> v3.1623.0, v2.42304.0 and v2.42304.2 were not audited; diffed against a fresh v2.37337.1 extract, which reproduces every v2.37337.1 count below): **no server added, removed or renamed.** `registerInternalMcpServer` is still exported once, now as `registerInternalMcpServer:()=>rCe` (was `USe`). The server-uuid map (`r4`, was `E0`; its second copy `nQe`, was `sqe`) is byte-identical: same 30 entries, same uuids. The tool-definition names are an identical set (`grep -aoP '\{name:"[A-Za-z0-9_-]+",description:' | sort -u` -> 131 on both builds). `mcp__<server>__<tool>` literals: 97 total, **63 unique**, the same set as v2.37337.1 (93 total); the extra occurrences are `mcp__ccd_session__start_session` 3 -> 5, `mcp__ccd_session__dismiss_task` 1 -> 2 and `mcp__ccd_session_mgmt__list_sessions` 2 -> 3 in system-prompt text and the allowed-tools list. `serverName:` -> **145** (142): the existing "Claude Code iOS Simulator" / "Claude Code Android Emulator" names now also sit in a per-kind table (`ios` `supportedInBuild:!1`, `android` `supportedInBuild:!0`) and one Claude in Chrome browser-switch log line destructures `serverName`; every server-name literal of the roster is still present. Bundled 3p servers: `office365-mcp-stdio.mjs` 7,288,531 -> 6,996,235 B, `pdfExtractorProcess.mjs` 425,295 -> 425,969 B; `pdf.worker.mjs` 1,089,813 B and `github-mcp/github-mcp-server` 19,931,320 B unchanged. Bundled Electron 44.9.0. Counting method as for v2.7032.0 (concat `index.pre.js` + `index.js` + 389 `index.chunk-*`; python `re.findall` with the patterns quoted here).
>
> **Roster re-verified against v2.37337.1** (2026-10-14; bump v2.31226.1 -> v2.37337.1, v2.31226.1 was not audited; diffed against the v2.26454.0 extract, whose roster v2.31226.0 matched byte for byte): **no server added, removed or renamed.** `registerInternalMcpServer` is still exported once, now as `registerInternalMcpServer:()=>USe` (was `mSe`). The server-uuid map (`E0`, was `i0`; its second copy `sqe`, was `eKe`) is byte-identical: same 30 entries, same uuids. The tool-definition names are an identical set (`grep -aoP '\{name:"[A-Za-z0-9_-]+",description:' | sort -u` -> 131 on both builds). **One new tool on the existing `cowork` server: `import_files`** (`mcp__cowork__import_files`, defined through the tool builder with a constant name, so the `{name:` sweep does not see it). It copies up to 20 files from a connected folder into the session's uploads folder so shell commands can read them; "The organization's file check is asked about each file first", and the copies are read-only. It is offered only when the session context carries `importFiles`, which is set for host-loop sessions that are not chat sessions and pass one further module check (`importFiles:s&&i.sessionType!=="chat"&&N.a()!==void 0?...`). No platform gate, so it applies on Linux. The Bash tool error for a path under the organization's file check now points the model at it. `mcp__<server>__<tool>` literals: 93 total, **63 unique** (62; the new one is `mcp__cowork__import_files`). `serverName:` -> **142** (143): one fewer non-registration call site, every server-name literal of the roster is still present. Bundled 3p servers: `office365-mcp-stdio.mjs` 7,274,393 -> 7,288,531 B; `pdfExtractorProcess.mjs` 425,295 B, `pdf.worker.mjs` 1,089,813 B and `github-mcp/github-mcp-server` 19,931,320 B unchanged. Bundled Electron 44.7.0. Counting method as for v2.7032.0 (concat `index.pre.js` + `index.js` + 343 `index.chunk-*`; python or GNU `grep -a`).
>
> **Roster re-verified against v2.31226.0** (2026-10-09; bump v2.26454.2 -> v2.31226.0): **no roster change.** `registerInternalMcpServer` is still exported once, now as `registerInternalMcpServer:()=>mSe` (was `wCe`). The server-uuid map (`i0`, was `h0`; its second copy `eKe`, was `mqe`) is byte-identical: same 30 entries, same uuids. The tool-definition names are an identical set (`grep -aoP '\{name:"[A-Za-z0-9_-]+",description:' | sort -u` -> 131 on both builds, 123 with a lowercase-only class; the 127 recorded for v2.26454.0 reproduces with neither pattern, so record the command with the number). `mcp__<server>__<tool>` literals: 91 total, **62 unique**, an identical set. `serverName:` -> **143** (unchanged). Bundled 3p servers byte-identical: `office365-mcp-stdio.mjs` 7,274,393 B, `pdfExtractorProcess.mjs` 425,295 B, `pdf.worker.mjs` 1,089,813 B, `github-mcp/github-mcp-server` 19,931,320 B. **One launch-path change for user stdio MCP servers:** the server command is still built with `processGroup:!0` (``rf({cmd:o,args:s,processGroup:!0})``, was `Cf`), but on Linux the wrapper changed from `/usr/bin/setsid -- <cmd>` to the new upstream ELF `<resourcesPath>/disclaimer --pgroup -- <cmd>` (``function bKe(){return n.default.join(process.resourcesPath,"disclaimer")}``; if the file is missing the app logs `[untrustedLaunch] ... not found` and spawns the command directly). The same shim wraps the Code-session CLI spawn (`processGroup:!0`) and the Android emulator launcher (`supervise:!0`). Counting method as for v2.7032.0 (concat `index.pre.js` + `index.js` + 328 `index.chunk-*`; python or GNU `grep -a`).
>
> **Roster re-verified against v2.26454.0** (2026-10-07; bump v2.19675.1 -> v2.26454.0): **no roster change.** `registerInternalMcpServer` is still exported once, now as `registerInternalMcpServer:()=>wCe` (was `qSe`). The server-uuid map (`h0`, was `K1`) is byte-identical: same 30 entries, same uuids. The tool-definition names (`{name:"...",description:` sweep) are an identical set of 127. `mcp__<server>__<tool>` literals: 91 total, **62 unique** (61 on v2.19675.1). The new one is `mcp__ccd_window__open_session_in`, which is only mentioned in a system prompt (split-view guidance). The tool already existed. `serverName:` -> **143** (142): one more call site (a socket-server config object), not a new server. **One definition-shape addition:** a tool may carry `alwaysLoadOnDevIntents` (a list of dev-intent kinds). The iOS-simulator and Android-emulator servers use it (`["ios_app",...]` / `["android_app",...]`, both plus `react_native_app` / `flutter_app`), and the Android-emulator definition moved from static `tools` to `getDynamicTools` (`tools:[]`). When flag `2694357830` is on, the internal-server loader sets `alwaysLoad` on those tools only if the session's saved dev intents include one of their kinds. A server that has such tools is built through a switchable SDK-server wrapper that also reports `onDevIntentTiming`. No platform gate is involved, so this applies on Linux as well. Counting method as for v2.7032.0 (concat `index.pre.js` + `index.js` + 289 `index.chunk-*`; python or GNU `grep -a`).
>
> **Roster re-verified against v2.19675.1** (2026-10-06; bump v2.9939.4 -> v2.19675.1, v2.9939.4 was not audited): **no roster change.** The registration mechanism is unchanged: `registerInternalMcpServer` is still exported once, as `registerInternalMcpServer:()=>qSe` (`Ixe` in v2.9939.4). The server-uuid map (`K1`) still has the same 30 entries with the same uuids, and the `mcp__<server>__<tool>` literals are an identical set: 91 literals, **61 unique** on both v2.9939.4 and v2.19675.1 (58 on v2.7032.0). `serverName:` -> **142** (141 on v2.9939.4, 138 on v2.7032.0); the +1 is one more call site, not a new server. Counting method as for v2.7032.0 (concat `index.pre.js` + `index.js` + 264 `index.chunk-*`; python or GNU `grep -a`).
>
> **Roster re-verified against v2.7032.0** (2026-09-23; bump v2.2553.1 -> v2.7032.0, v2.2553.1 reproduces every v2.2553.0 count below): registration mechanism unchanged - `registerInternalMcpServer` still present with exactly one registration, exported as `registerInternalMcpServer:()=>Oxe` in `index.chunk-CxyX_nIQ.js`. The server-definition shape (`createToolHandler` / `handleToolCall` / `getDynamicTools`) and the derived reserved-name list are unchanged.
>
> **Server-uuid map: 29 -> 30 entries.** Added `ccd_turn:"9d2c4a71-6b3e-4f58-a1c9-7e5b0d8f3a26"`; nothing removed, no uuid changed. **One new backend server, no platform check, available on Linux:** `ccd_turn` (#30) with two `alwaysLoad` tools, `update_plan` (shows the turn's step plan; `{items:[...]}` for the whole plan, `{advance:true}` or `{done:[n],start:m}` to move it; max 12 steps, statuses `pending` / `in_progress` / `completed`) and `wrap_up` (fills the "next-step box" under the closing message: a short recap, one question and 1-3 answer buttons such as `commit` / `create_pr` / `merge` / `fix_ci` / `address_comments` / `resolve_conflicts` / `verify` / `archive` / `new_session`). Definition: ``{serverName:"ccd_turn",tools:[{name:"update_plan",...,alwaysLoad:!0},{name:"wrap_up",...,alwaysLoad:!0}],isEnabled:e=>e.sessionType==="ccd"&&e.turnBoxEnabled===!0,handleToolCall:...}``, where `turnBoxEnabled` is the per-session `turnBox` option, and the CCD allowed-tools list adds its two tool ids only when `ccd_turn` is active. **Three existing servers gained a tool:** `ccd_host` + `sync_with_base_branch`, `ccd_view` + `set_transcript_view`, `ccd_session_mgmt` + `set_session_output_style`. Nothing was removed or renamed.
>
> **Counting method (v2.7032.0)** - audit concat = `cat .vite/build/index.pre.js .vite/build/index.js .vite/build/index.chunk-*.js` (216 files, 214 chunks). `serverName:` -> **138** (136 on v2.2553.x); `mcp__<server>__<tool>` literals -> **90** (82), **58 unique** (55): the three new unique literals are `mcp__ccd_turn__update_plan`, `mcp__ccd_turn__wrap_up` and `mcp__ccd_session_mgmt__list_sessions` (the latter a new system-prompt mention of an existing tool). Bundled 3p servers byte-identical: `office365-mcp-stdio.mjs` 7,215,327 B, `pdfExtractorProcess.mjs` 425,295 B, `pdf.worker.mjs` 1,089,813 B, `github-mcp/github-mcp-server` 19,931,320 B. Packaged `app.asar` 39,371,700 -> 40,353,537 B; bundled Electron 44.2.0 -> 44.4.3.
>
> **Roster re-verified against v2.2553.0** (2026-09-18): registration mechanism unchanged - `registerInternalMcpServer` still present with exactly one registration, exported as `registerInternalMcpServer:()=>wxe` in `index.chunk-BHnyA0sz.js`. **Two structural changes and the biggest roster growth since the `ccd_*` family started:**
>
> 1. **Server definitions may now supply `createToolHandler` instead of `handleToolCall`.** `InternalMcpServerManager` resolves the per-session handler as ``let p=u.createToolHandler?u.createToolHandler(e):(...e)=>u.handleToolCall(...e)``. The computer-use server uses it to hold per-session state: ``{serverName:t.Fx,tools:o,isEnabled:Cn.isEnabled,createToolHandler:e=>{let n={altToolModeCalls:new t.vl};return(t,r)=>Cn.handleToolCall(n,t,r,e)}}``, i.e. its `handleToolCall` takes a leading state object. `altToolModeCalls` is a run-serializer with `.run(onStart,fn)` -> `{result,answeredByAltToolMode}`, `.timeLimitPassed` and `.anyRunning`; the CU dispatcher reads the last two for `isAborted()` and `getPointerActionsBackToBack()`. Computer-use is the **only** server that supplies `createToolHandler` - every other def still uses `handleToolCall`. `getDynamicTools(sessionCtx)` (already supported) is used by 7 server defs, up from 5: `ccd_directory`, `ccd_host`, `ccd_session_mgmt`, `ccd_view`, `terminal` (its extra tools are gated on `terminalsOnHost===!0`), the iOS-simulator server, and the 3p branch of `plugins`.
> 2. **The hardcoded reserved-server-name array is gone.** The reserved-prefix list is derived from the server-uuid map: ``dir=[...Object.keys(yBe),...cir]``, minus `lir`, minus ``fir=new Set(["terminal","workspace","office","visualize"])``, plus ``uir=["Claude_for_Chrome"]`` -> `mir`, and `Lir=[...new Set(mir.map(Iir))]` backs the `vq()` collision check that drops user MCP servers whose name or uuid collides (log text still names `reservedServerNames.ts`). A new server therefore no longer needs a matching literal in a hand-written array - **the server-uuid map is the roster's single source of truth.**
>
> **Server-uuid map: 24 -> 29 entries.** Added `ccd_connectors:"5b0f8f6c-2f0a-4d6b-9a51-3c2c9d7e4a18"`, `ccd_host:"c7226828-f75a-4818-bb9a-2f4abf6467ea"`, `ccd_view:"6f4f70a3-2c58-4f8e-9d7a-3b1c5e2a9c41"`, `ccd_settings:"2b7c91e4-5d3a-4f6e-8c1b-9a0d7e3f5b62"` and `"scheduled-tasks":"13d93732-2129-4781-a001-691c71b69d63"` (the server already existed; only its uuid entry is new). No entry was removed and no uuid changed. **Four new backend servers, none with a platform check, all available on Linux:** `ccd_connectors` (#26), `ccd_host` (#27), `ccd_view` (#28), `ccd_settings` (#29). **Three existing servers gained tools:** `terminal` grew from 1 tool to 4 (`run_in_terminal`, `open_terminal_tab`, `list_terminal_tabs` alongside `read_terminal`), `ccd_session` gained `move_to_cloud` and `list_start_targets`, `ccd_session_mgmt` gained `set_session_permission_mode` and `delete_session` as dynamic tools. Nothing was removed or renamed. `mcp__conversation__reply` appears in the bundle only as a system-prompt instruction - that server is served by the Claude Code CLI, not by the desktop's internal-MCP registry.
>
> **GrowthBook reader renamed and re-split.** The single `t.pk("<id>")` reader is gone; the flag-read family is now `t.bI("<id>")` (211 calls), `t.vI` (40), `t.xI("<id>",!0)` (39, the two-argument default-carrying variant every new `ccd_*` gate uses), `t._I` (16), `t.wI` (5), `t.TI` (3). New gate flags: `ccd_view` `2161994580`, `ccd_settings` `2057990550`, `ccd_host` `2696933583`.
>
> **Counting method (v2.2553.0)** - audit concat = `cat .vite/build/index*.js` (201 files: `index.pre.js` + `index.js` + 199 `index.chunk-*`; no `index2` family). Use GNU `grep -a` or python; `rg -a` can silently return nothing on these bundles. `grep -aoF 'serverName:' "$CONCAT" | wc -l` -> **136** (120 on v1.49585.0); `grep -aoE 'mcp__[a-zA-Z0-9_-]+__[a-zA-Z0-9_-]+' "$CONCAT" | wc -l` -> **82** (78), `| sort -u | wc -l` -> **55 unique** (51). The four new unique literals are `mcp__ccd_session__list_start_targets`, `mcp__ccd_session_mgmt__list_events`, `mcp__ccd_view__show_pane` and `mcp__conversation__reply`; every other new tool id is a template literal and invisible to that grep, so diff the server-uuid map as well. Bundled 3p servers are byte-identical to v1.49585.0: `office365-mcp-stdio.mjs` 7,215,327 B (with `pdfExtractorProcess.mjs` 425,295 B and `pdf.worker.mjs` 1,089,813 B) and `github-mcp/github-mcp-server` 19,931,320 B. Chunk stats: `index.chunk-*` 155 -> 199, `index.pre.js` 898,617 -> 1,009,239 B, packaged `app.asar` 36,978,807 -> 39,356,654 B; `@anthropic-ai/claude-agent-sdk` 0.3.260 -> 0.3.274; bundled Electron 44.2.0 (unchanged).
>
> **Roster re-verified against v1.49585.0** (2026-09-09): registration mechanism unchanged - `registerInternalMcpServer` still present with exactly one registration, now exported as `registerInternalMcpServer:()=>A_e` in `index.chunk-EgDgo76G.js`. **Roster grew again - one new backend server and one new per-session SDK-type server, neither with a platform check, both available on Linux:** (1) **`ccd_window`** (#25 below, `index.chunk-D4n72M0W.js`) - 4 tools `open_session_in`, `close_split`, `set_sidebar_collapsed`, `get_window_layout`; `isEnabled:e=>e.sessionType==="ccd"&&ss()` with `ss=()=>t.pk("3076393065")` (GrowthBook, flag id new this release). It drives the renderer through a new eIPC service **`WindowLayout`** (methods `setLayoutCommandListening`, `reportLayoutCommandResult`; events `command`, `layoutCommand`; log prefix `[ccd_window]`). (2) **`memory` cloud-memory relay** for cowork sessions (see "Cloud memory relay" under Per-Session Dynamic MCP Servers; `index.chunk-CSphapxR.js`, log prefix `[memoryMcpServer]`) - an in-process SDK server named `memory` that proxies `tools/list` and `tools/call` to `POST /v2/ccr-sessions/-/memory/mcp` on the API host and exposes only **`memory_read`** and **`memory_list`** (flat literals `mcp__memory__memory_read` / `mcp__memory__memory_list` now appear in the read-only tool allowlist). Gated by `t.pk("946844604")&&t.WN().canSyncCoworkMemoryRemotely()&&!t.zS()` - GrowthBook flag (new this release) AND first-party account (the 3p provider class returns `canSyncCoworkMemoryRemotely(){return!1}`) AND not HIPAA; skipped when the session's `memoryEnabled===!1`. If a user-configured MCP server is already named `memory` it is replaced (warn-logged). The known-server-name enum array grew **19 -> 20** (`+ccd_window`), now ``["claude_in_chrome","claude_browser","claude_preview","claude_code_ios_simulator","claude_code_android_emulator","computer_use","framebuffer","plugins","skills","mcp_registry","scheduled_tasks","cowork","session_info","dispatch","remote_devices","ccd_directory","ccd_session","ccd_pr","ccd_sidebar","ccd_window"]``; the server-uuid map gained `ccd_window:"56285402-9c8c-4c2c-b47b-2f3e9ba5d210"`. No server or tool was removed or renamed. Server-name literal counts identical for 25/27 roster names; the drifters are `ccd_window` 0 -> 2 (the constant plus the enum entry) and `cowork` 126 -> 127 (a non-registration call site); `memory` 18 -> 24 (the relay module). The cowork chunk also gained a template-literal list of the four **write-side** memory tool ids (``mcp__${KT}__memory_write`` / `memory_str_replace` / `memory_append` / `memory_delete`) used only as a never-auto-approve set for scheduled tasks - those tools are served by the VM-side Claude Code memory implementation, not by the relay. The bundled Microsoft 365 server was **renamed `office365-mcp.mjs` -> `office365-mcp-stdio.mjs`** and shrank 7,322,713 -> 7,215,327 B (`pdfExtractorProcess.mjs` 425,295 B and `pdf.worker.mjs` 1,089,813 B unchanged); its **tool-name inventory is unchanged**, it still sets `process.env.MCP_TRANSPORT="stdio"` itself (the old file did too) and is still spawned through `mcp-runtime/nodeHost.js` - the main bundle's spawn constant is now `"office365-mcp-stdio.mjs"`. Chunk stats: `index.chunk-*` 158 -> 155, `index.pre.js` 891,104 -> 898,617 B, packaged `app.asar` 36,619,584 -> 36,978,807 B; `@anthropic-ai/claude-agent-sdk` 0.3.260 -> 0.3.265; bundled Electron 42.10.0 -> 44.2.0.
>
> **Counting method (v1.49585.0)** - same commands as v1.46388.2 on the concat of `.vite/build/index*.js` (157 files): `grep -aoF 'serverName:' | wc -l` -> **120** (119 on v1.46388.2; the +1 is the `ccd_window` registration); `grep -aoE 'mcp__[a-zA-Z0-9_-]+__[a-zA-Z0-9_-]+' | wc -l` -> **78** (76), `| sort -u | wc -l` -> **51 unique** (49; the +2 are `mcp__memory__memory_read` and `mcp__memory__memory_list`). The `ccd_window` tool ids are template literals and do NOT appear in the flat grep - the enum array and the `serverName:` count are what flagged it.
>
> **Roster re-verified against v1.46388.2** (2026-09-04; covers the un-audited v1.40609.0 step too): registration mechanism unchanged - `registerInternalMcpServer` still present with exactly one registration, now exported as `registerInternalMcpServer:()=>Kge` in `index.chunk-DrnJEXHK.js` (v1.40609.0: `index.chunk-Ci77nY41.js`). **Roster grew for the first time since v1.8555.2 - two new backend servers and new tools on three existing ones, none with a platform check, all available on Linux:** (1) **`ccd_pr`** (#23 below) - 5 tools `get_status`, `set_monitor`, `set_auto_merge`, `bind_pr`, `unbind_pr`; `isEnabled:e=>e.sessionType==="ccd"&&qi()` with `qi(){return t.aD("1776348311")}` (GrowthBook). (2) **`ccd_sidebar`** (#24) - 9 tools `list_groups`, `create_group`, `rename_group`, `delete_group`, `move_sessions`, `set_pinned`, `set_unread`, `mark_completed`, `set_view`; `isEnabled:e=>e.sessionType==="ccd"&&ro()` with `ro(){return t.aD("2365358358")}`. (3) `ccd_session` gained **`start_session`** and **`hand_off_to_session`** (flag `2371478310`, built as ``mcp__${fs}__${gs}`` template literals). (4) `ccd_directory` gained **`propose_branch`** (surfaced to the model only when `setupTools===!0`). (5) `scheduled-tasks` now has flat literals `mcp__scheduled-tasks__create_scheduled_task` / `update_scheduled_task` (1 each; the tools themselves were already listed in #11). The known-server-name enum array grew **16 -> 19** (`+ccd_session`, `+ccd_pr`, `+ccd_sidebar`), now ``["claude_in_chrome","claude_browser","claude_preview","claude_code_ios_simulator","claude_code_android_emulator","computer_use","framebuffer","plugins","skills","mcp_registry","scheduled_tasks","cowork","session_info","dispatch","remote_devices","ccd_directory","ccd_session","ccd_pr","ccd_sidebar"]``. No server or tool was removed or renamed. Server-name literal counts identical for 22/29 roster names; the drifters are the new servers (`ccd_pr` 0 -> 1 as a server literal, `ccd_sidebar` 0 -> 1, `ccd_session` 1 -> 2 for the enum entry) plus non-registration call sites (`terminal` 40 -> 43, `skills` 28 -> 33, `cowork` 119 -> 126, `workspace` 19 -> 20, `computer-use` 5 -> 4 / `computer_use` 3 -> 4). Two grep notes: the minifier is back to **double-quoted** string literals (0 backtick hits in v1.46388.2; v1.26832.0 .. v1.40609.0 were backtick), so keep the ``[`"]`` quote class; and the **`index2.chunk-*` family is gone** - 158 `index.chunk-*` files, `index*.js` still globs everything. The bundled Microsoft 365 server is **byte-identical to v1.40609.0** (`office365-mcp.mjs` 7,322,713 B; it had grown from 7,320,850 B in v1.37937.0 with `pdfExtractorProcess.mjs` 425,295 B and `pdf.worker.mjs` 1,089,813 B unchanged). Chunk stats: `index.chunk-*` 85 -> 158, `index2.chunk-*` 52 -> 0, `index.pre.js` 846,690 -> 891,104 B, packaged `app.asar` 33,718,534 -> 36,619,584 B; `@anthropic-ai/claude-agent-sdk` 0.3.247 -> 0.3.260.
>
> **Counting method (v1.46388.2).** Audit concat = `cat .vite/build/index*.js` (160 files: `index.pre.js` + `index.js` + 158 chunks; 139 on v1.40609.0 with both families). Use GNU `grep -a` or python - the bundles contain NUL bytes and `rg -a` can silently return nothing:
>
> - `grep -aoF 'serverName:' "$CONCAT" | wc -l` -> **119** on v1.46388.2 (**116** on v1.40609.0 and v1.37937.0). The +3 are the `ccd_pr` and `ccd_sidebar` registrations plus one further per-session server-builder call site.
> - `grep -aoE 'mcp__[a-zA-Z0-9_-]+__[a-zA-Z0-9_-]+' "$CONCAT" | wc -l` -> **76** (63 on v1.40609.0); `| sort -u | wc -l` -> **49 unique** (42 on v1.40609.0). The +7 unique are `mcp__ccd_session__start_session`, `mcp__ccd_session__hand_off_to_session`, `mcp__ccd_session_mgmt__get_session`, `mcp__ccd_session_mgmt__send_message`, `mcp__remote-devices__computer_` (a prefix test in the tool-classifier, not a tool), `mcp__scheduled-tasks__create_scheduled_task`, `mcp__scheduled-tasks__update_scheduled_task`. The `ccd_pr` / `ccd_sidebar` tool ids are template literals and do NOT appear here - the server-name literal count and the enum array are what flag new servers, so run all three checks.
> - The "17 unique" recorded for v1.37937.0 below could not be reproduced: the same command yields 42 on v1.40609.0. Method mismatch again, not a regression - trust the commands above.
>
> **Roster re-verified against v1.37937.0** (2026-08-26): registration mechanism unchanged - `registerInternalMcpServer` still present with exactly one registration, now exported as `registerInternalMcpServer:()=>Mo`. The known-server-name enum array is **byte-identical** at 16 entries (`claude_in_chrome`, `claude_browser`, `claude_preview`, `claude_code_ios_simulator`, `claude_code_android_emulator`, `computer_use`, `framebuffer`, `plugins`, `skills`, `mcp_registry`, `scheduled_tasks`, `cowork`, `session_info`, `dispatch`, `remote_devices`, `ccd_directory`) - **no server added, removed, or renamed.** **One roster change:** the `plugins` server gained a tool, **`search_connectors`** (`mcp__plugins__search_connectors`) - ``{name:`search_connectors`,description:`Search the user's organization plugin library for connectors (MCP servers) bundled inside plugins...`}``, dispatched by ``if(e===`search_connectors`&&t.r_().type===`3p`){...}``. It is gated on **3p mode only, with no platform check**, so it is available on Linux. Server-name literal counts are identical for 15/21 roster names; the six that drifted are all non-registration call sites (`terminal` 33 -> 37, `skills` 21 -> 23, `dispatch` 6 -> 8, `cowork` 102 -> 112, `workspace` 15 -> 16, `scheduled_tasks` 3 -> 4). The bundled Microsoft 365 server grew slightly - `office365-mcp.mjs` 7,320,090 -> 7,320,850 B - with **`pdfExtractorProcess.mjs` byte-identical** and `pdf.worker.mjs` shrinking 2,056,364 -> 1,089,813 B; its **tool-name inventory is unchanged** (``diff <(rg -ao 'name:"[a-z0-9_]+"' OLD/resources/office365-mcp/office365-mcp.mjs|sort -u) <(rg -ao 'name:"[a-z0-9_]+"' NEW/.../office365-mcp.mjs|sort -u)`` is empty). Chunk stats: `index.chunk-*` 74 -> 75, `index2.chunk-*` 48 -> 52, `index.pre.js` 792,064 -> 821,513 B, packaged `app.asar` 32,952,736 B.
>
> **Counting method for the two roster counts (record the command with the number).** Every count in this paragraph comes from the audit concat `cat .vite/build/index*.js` (which globs `index.pre.js` + `index.js` + both `index.chunk-*` and `index2.chunk-*` families - 129 files on v1.37937.0, 124 on v1.34493.1):
>
> - `rg -ao 'serverName:' "$CONCAT" | wc -l` -> **116** on v1.37937.0 **and 116 on v1.34493.1** (unchanged).
> - `rg -ao 'mcp__[a-zA-Z0-9_-]+__[a-zA-Z0-9_-]+' "$CONCAT" | wc -l` -> **63** (was 61); piping the same through `| sort -u | wc -l` -> **17 unique** (was 16). The whole delta is the two occurrences of the one new `mcp__plugins__search_connectors` literal.
>
> The figures recorded in the v1.34493.1 note below (`serverName:` 135; "124 literals" / 41 unique) **could not be reproduced by those commands on either release** - they return 116 and 61/16 on the v1.34493.1 bundle too. That is a **method mismatch, not a regression**: the earlier numbers were produced by some other scope or pattern that was never written down. Trust the commands above, and keep writing the command next to the number so the next audit can reproduce it.
>
> **Roster re-verified against v1.34493.1** (2026-08-22): registration mechanism unchanged - `registerInternalMcpServer` still present with exactly one registration, now exported as `registerInternalMcpServer:()=>hhe` in `index.chunk-RiH_RK8u.js`. **One roster change:** the `ccd_directory` server gained a second tool, `change_directory` (`mcp__ccd_directory__change_directory`) - see #20 below. No servers added, removed, or renamed; `serverName:` occurrences hold at 135. Because the two `ccd_directory` tool ids are built as template literals (`` mcp__${cn}__${ln} ``), the flat `mcp__<server>__<tool>` literal set is unchanged (124 literals across `index*.js`) and would NOT have caught this - the server-name literal count is what flagged it, so run that check, not only the literal-set diff. Server-name literal counts identical for 19/22 roster names; the three that drifted are all non-registration call sites (`ccd_directory` 1 -> 2: the new tool; `workspace` 13 -> 15: two more `open(…,"workspace")` filesystem-scope call sites; `cowork` 101 -> 102: a telemetry surface validator `e==="chat"||e==="cowork"||e==="code"?e:null`). The known-server-name enum array also gained `ccd_directory` (16 entries, was 15: `claude_in_chrome`, `claude_browser`, `claude_preview`, `claude_code_ios_simulator`, `claude_code_android_emulator`, `computer_use`, `framebuffer`, `plugins`, `skills`, `mcp_registry`, `scheduled_tasks`, `cowork`, `session_info`, `dispatch`, `remote_devices`, `ccd_directory`). The bundled Microsoft 365 server is byte-identical to v1.32885.1 (`office365-mcp.mjs` 7,320,090 B, `pdfExtractorProcess.mjs` and `pdf.worker.mjs` unchanged). Chunk stats: `index.chunk-*` stays 74, `index2.chunk-*` 39 -> 48, `index.pre.js` 789,604 -> 792,064 B.
>
> **Prior roster note - verified unchanged through v1.32885.1** (2026-08-19): `registerInternalMcpServer` still present (exactly one registration, now exported as `registerInternalMcpServer:()=>po` in `index.chunk-CdfeLm1B.js`), and the full `mcp__<server>__<tool>` literal set is byte-identical to v1.32352.1 (41 unique literals) - no servers or tools added, removed, or renamed. Server-name literal counts identical for 18/21 roster names; the three that drifted are all non-registration call sites (terminal 31 -> 33: OAuth token-refresh error paths; dispatch 5 -> 6: a generic event-dispatcher helper; cowork 100 -> 101: a session-count telemetry filter). The bundled Microsoft 365 server is NOT byte-identical this release - `office365-mcp.mjs` grew 7,284,722 -> 7,320,090 bytes (with `pdfExtractorProcess.mjs` also changed, `pdf.worker.mjs` identical): a security hardening that strips excerpts from `sharepoint_search`/`sharepoint_folder_search` results and logs a `sharepoint_search_excerpts_stripped` security event; its tool-name inventory is unchanged. Chunk stats: `index.chunk-*` stays 74, `index2.chunk-*` 38 -> 39, `index.pre.js` ~0.79 MB.
>
> **Prior roster note - verified unchanged through v1.32352.1** (2026-08-18): `registerInternalMcpServer` still present (exactly one registration, exported as `registerInternalMcpServer:()=>Yve` in `index.chunk-BFWQf1ai.js`), every server-name literal from the roster below keeps a count identical to v1.30096.1, and the full `mcp__<server>__<tool>` literal set is byte-identical between the two versions - no servers or tools added or removed. The bundled Microsoft 365 server (`office365-mcp.mjs`) still ships in app.asar, byte-identical.
>
> Note when re-running the roster grep on v1.32352.1: the bundler switched to Rolldown (the `heavy-work-worker/esm-*.js` helper became `rolldown-runtime-*.js`). Two output changes affect greps: all non-ASCII characters in string literals are now `\uXXXX`-escaped (raw em-dashes/arrows no longer appear as bytes), and function expressions/arrows passed as call arguments are parenthesized (`.on(x,(e=>{...}))`). The `index2` chunk family re-split 30 -> 38 (104 -> 112 chunks total) and `index.pre.js` shrank 4.67 -> 0.78 MB with the code moving into the chunks - grep across `.vite/build/index*.js`, never a single file.
>
> **Prior roster note - verified unchanged through v1.30096.1** (2026-08-14): `registerInternalMcpServer` still present (1 call in the code-split main bundle) and every server-name literal from the roster below still registers exactly once (computer-use, terminal, visualize, Claude Preview, skills, radar, dispatch, cowork, Framebuffer, Window Halo, ccd_session, ccd_directory, ccd_session_mgmt, mcp-registry, Claude in Chrome, cowork-onboarding, dev-debug, scheduled-tasks, session_info, workspace, plugins). The full `mcp__<server>__<tool>` literal set is byte-identical between v1.28929.0 and v1.30096.1 - no servers or tools added or removed. The bundled Microsoft 365 server (`office365-mcp.mjs`) still ships in app.asar.
>
> Note when re-running the roster grep on v1.30096.1: rollup re-chunked the main bundle, consolidating it from 339 chunks to 104 (`index.chunk-*` 209 -> 74, `index2.chunk-*` 130 -> 30). Roughly 4.3 MB of code moved from the `index2` family into the `index` family, so the two stems are no longer split the way they were. The logical bundle the orchestrator stages (`index.js` + both chunk families) is essentially unchanged in size: 11.68 -> 11.63 MB. Grep across `.vite/build/index*.js` - both stems - or a server that merely moved stems will read as removed.
>
> **Prior roster note - verified unchanged through v1.28929.0** (2026-08-12): `registerInternalMcpServer` still present (1 call in the code-split main bundle) and every server-name literal from the roster below still appears with counts identical to v1.26832.0. The full `mcp__<server>__<tool>` literal set is byte-identical between v1.26832.0 and v1.28929.0 - no servers or tools added or removed.
>
> **Prior roster note - verified unchanged through v1.26832.0** (2026-08-08): `registerInternalMcpServer` still present (1 call) and every server-name literal from the v1.18286.0 roster still registers (computer-use, terminal, visualize, Claude Preview, skills, radar, dispatch, cowork, Framebuffer, Window Halo, ccd_session, mcp-registry, Claude in Chrome). Note: since v1.26832.0 the minifier emits BACKTICK string literals, so anchor greps must use a quote-tolerant class, e.g. ``rg -a 'name:[`"]computer-use[`"]'``. The bundled Microsoft 365 server (`office365-mcp.mjs`) still ships in app.asar.
>
> **Prior roster note - verified unchanged through v1.18286.0** (2026-07-03): `registerInternalMcpServer` present (1 call), all server-name literals stable with identical counts vs v1.17377.1 (computer-use, terminal, visualize, Claude Preview, skills, radar, dispatch, cowork, Framebuffer, Window Halo, ccd_session, mcp-registry, Claude in Chrome). No servers added or removed. The tool tables below still describe v1.13576.0 minified names.
>
> **Prior roster note (v1.13576.0, 2026-06-17):** No internal servers added/removed since v1.8555.2. The minified registration names shifted again (full re-minify v1.12603.1 -> v1.13576.0); `registerInternalMcpServer` is still present and the renderer-facing registration fn is still resolvable (the v1.12603.0 name `iAe()` will have shifted - re-anchor on `registerInternalMcpServer` or the server-UUID map). Server-name strings and the tool tables remain accurate. The bundled 3P **Microsoft 365** MCP server (`office365-mcp`) still ships inside `app.asar` (see the dedicated section below).

Claude Desktop registers internal MCP servers via a two-layer architecture:

1. **Renderer-facing layer (`iAe()` in v1.12603.0, was `KqA()` in v1.11847.5, `uqA()` in v1.11187.4, `LYA()` in v1.8555.2)** - servers accessible from the BrowserView via Electron `MessageChannelMain` ports
2. **Backend/session layer** - servers providing tools to CCD/Cowork sessions

A server may appear in both layers (e.g., Chrome, mcp-registry) or only one.

## Registration System

```
iAe(serverName, displayLabel, factoryFn)   // v1.12603.0 (was KqA() in v1.11847.5, uqA() in v1.11187.4, LYA() in v1.8555.2, jHA() in v1.9659.4, lrA() in v1.8089.1, unchanged since v1.7196.0 before that; was BrA() in v1.6608.2, qwA() in v1.5354.0, gpA() in v1.3561.0, DfA() in v1.3109.0, kce() in v1.3036.0)
```

- Lazy singleton factory per server name; stored in `YL` (registry, v1.12603.0; was `CT` in v1.11847.5, `sT` in v1.11187.4, `QN` before) + `jVA` (display labels, v1.12603.0; was `TUA` in v1.11847.5, `cUA` in v1.11187.4, `pkA` before)
- UUID display label sent to renderer for identification
- `s9()` (v1.12603.0; was `J3()` in v1.11847.5, `b3()` in v1.11187.4, `k4()` before) enumerates registered server names via `Object.keys(YL)`
- Signature unchanged: `(serverName, displayLabel, factoryFn)`

### Backend server-definition shape

`InternalMcpServerManager` consumes plain objects of this shape (v2.2553.0):

```js
{
  serverName,                       // string, keys the server-uuid map
  tools,                            // static tool list
  getDynamicTools?: sessionCtx => [],  // tools that depend on the session
  isEnabled: sessionCtx => boolean,
  handleToolCall?: (...args) => result,
  createToolHandler?: sessionCtx => handler  // takes precedence over handleToolCall
}
```

The manager resolves the handler once per session: ``let p=u.createToolHandler?u.createToolHandler(e):(...e)=>u.handleToolCall(...e)``, and builds the tool list as ``[...u.tools,...u.getDynamicTools?.(e)??[]]``. `createToolHandler` lets a server keep per-session state; computer-use uses it to carry an `altToolModeCalls` run-serializer, which shifts its `handleToolCall` signature to `(state, tool, args, session)`.

## Renderer-Facing Servers (via `LYA()`)

### 1. Claude in Chrome

| Field | Value |
|-------|-------|
| Server name | `"Claude in Chrome"` |
| Platform | All (socket path adapts per OS) |
| Gating | `chromeExtensionEnabled` preference (default: `true`) |

Communicates with the Chrome browser extension via Unix socket at `/tmp/claude-mcp-browser-bridge-<username>/0.sock`.

**Tools (22):**

| Tool | Description |
|------|-------------|
| `javascript_tool` | Execute JS in page context |
| `read_page` | Accessibility tree of page elements |
| `find` | Find elements by natural language |
| `form_input` | Set form element values by ref |
| `computer` | Mouse/keyboard + screenshots (browser-level) |
| `navigate` | Navigate to URL or go back/forward |
| `resize_window` | Resize browser window |
| `gif_creator` | Record and export browser action GIFs |
| `upload_image` | Upload screenshot/image to file input or drop target |
| `get_page_text` | Extract raw text from page |
| `read_console_messages` | Read browser console messages |
| `read_network_requests` | Read HTTP network requests |
| `shortcuts_list` | List available shortcuts/workflows |
| `shortcuts_execute` | Execute a shortcut/workflow |
| `file_upload` | Upload local files to file input |
| `switch_browser` | Switch which Chrome to control (only with bridge config) |
| `tabs_context_mcp` | Get tab group context and tab IDs |
| `tabs_create_mcp` | Create new tab in MCP tab group |
| `tabs_close_mcp` | Close a tab in MCP tab group |
| `browser_batch` | Execute a sequence of browser tool calls in one round trip |
| `list_connected_browsers` | List all Chrome browsers connected to this account |
| `select_browser` | Select a specific Chrome browser by deviceId |

### 2. MCP Registry

| Field | Value |
|-------|-------|
| Server name | `"mcp-registry"` |
| Platform | All |
| Gating | Always enabled |

The `LYA()` registration is a **stub returning no tools**. Actual tools are provided via the backend session layer.

**Tools (via P8t):**

| Tool | Description |
|------|-------------|
| `search_mcp_registry` | Search for available connectors by keywords |
| `suggest_connectors` | Display connector suggestions with Connect buttons |
| `list_connectors` | Lists installed connectors as interactive card |

### 3. Office Add-in

| Field | Value |
|-------|-------|
| Server name | `"office-addin"` |
| Status | **Removed as MCP server in v1.8555.2** - moved to IPC bridge |

No longer registered via `LYA()` and no longer in the backend server array. The `office_addin_run` and `office_addin_task` MCP tools are gone. Functionality has moved to an IPC-only bridge pattern using handlers like `focusOfficeDocument`, `focusBrowserTab`, etc.

Previously (v1.8089.0-v1.8089.1): used listener/dispatcher pattern (`initOfficeAddinBridgeListener`) with 2 tools (`office_addin_run`, `office_addin_task`). Before that (pre-v1.8089.0): had 5 tools and was platform-gated to macOS/Windows.

## Backend-Only Servers (not registered via `LYA()`)

These are accessible to CCD/Cowork sessions but not directly from the renderer.

### 4. Plugins

| Field | Value |
|-------|-------|
| Server name | `"plugins"` |
| Gating | Always enabled |

| Tool | Description |
|------|-------------|
| `suggest_plugin_install` | Suggest plugins for the user to install |
| `search_plugins` | Search available plugins |
| `list_plugins` | Lists installed plugins as interactive card |

### 5. Visualize (Imagine)

| Field | Value |
|-------|-------|
| Server name | `"visualize"` (constant `oCr`) |
| Factory | `sCr()` via `getImagineServerDef` |
| Gating | GrowthBook flag `3444158716` + (Cowork session OR CCD session with flag `2204227020`) |
| Platform | All (no platform gate) |
| Linux status | Follows Anthropic's server rollout (no platform gate); opt-in via `claude-desktop-bin.jsonc` `growthbookOverrides` `"3444158716": true` (+ `"3516166472": true` for CCD) |
| Resource URI | `ui://imagine/show-widget.html` |

Renders inline SVG graphics, HTML diagrams, charts, mockups, data visualizations, and elicitation forms directly in the chat UI. Uses a sandboxed iframe renderer with CSP allowing `esm.sh`, `cdnjs.cloudflare.com`, `cdn.jsdelivr.net`, `unpkg.com`.

| Tool | Description |
|------|-------------|
| `show_widget` | Render SVG or HTML content inline. Input: `{loading_messages: string[], title: string, widget_code: string}`. Returns static confirmation text. `widget_code` can be raw SVG (starts with `<svg>`) or HTML (no DOCTYPE/html/head/body). CSS variables available for theming. Scripts run after streaming completes. |
| `read_me` | Returns CSS variables, colors, typography, layout rules, and module-specific guidance for widget rendering. Input: `{modules?: ["diagram"|"mockup"|"interactive"|"data_viz"|"art"|"chart"|"elicitation"][]}`. Read-only (`annotations:{readOnlyHint:true}`). |

**Modules:** diagram (SVG flowcharts/graphs), mockup (UI layouts), interactive (dynamic widgets), data_viz (Chart.js + D3 choropleths), art (illustrations), chart (data charts), elicitation (forms with `.elicit-*` classes, pills, file upload).

**System prompt:** The `imagineSystemPrompt` field comes from the claude.ai backend during session creation. When present AND the flag is enabled, it's injected into the cowork session system prompt. If the backend doesn't send it (depends on account tier/rollout), the tools still appear and work - the model just doesn't get the specialized rendering instructions.

**`sendPrompt(text)`:** Global JS function available inside widgets that sends a message to chat as if the user typed it.

### 6. Claude Preview

| Field | Value |
|-------|-------|
| Server name | `"Claude Preview"` (constant `ToA`) |
| Gating | Server flag `2976814254` + CCD session + `launchEnabled` preference (default: `true`) |
| Platform | All (no platform gate) |
| Linux status | **Not implemented** - server flag `2976814254` is not force-enabled by our patches. The feature works architecturally (no platform blocks), but is waiting for Anthropic to enable the flag server-side. |

Local dev server manager + browser inspector. Lets the model start dev servers, take screenshots, inspect DOM elements, fill forms, click buttons, run JS, and monitor logs/network - all without the user switching windows.

**How it works:**

1. **Configuration:** User creates `.claude/launch.json` in the project root:
   ```json
   {
     "version": "0.0.1",
     "configurations": [
       {
         "name": "frontend",
         "runtimeExecutable": "npm",
         "runtimeArgs": ["run", "dev"],
         "port": 3000,
         "autoPort": true
       }
     ]
   }
   ```
2. **Activation:** When `launchEnabled` is on and the server flag is active, the session system prompt gets a `<preview_tools>` block injected telling the model to use `preview_*` tools instead of Bash for running servers.
3. **Model calls `preview_start`:** Desktop reads `.claude/launch.json`, spawns the configured command as a child process, polls the port until HTTP responds.
4. **Preview panel:** An Electron `WebContentsView` (sandboxed, localhost-only) loads `http://localhost:<port>`. Chrome DevTools Protocol (CDP) is connected for automation.
5. **Feedback loop:** Model edits source code, reloads via `preview_eval`, verifies changes via screenshot/snapshot/inspect, reports back with visual proof.

The preview panel blocks all navigation to non-localhost URLs.

**Tools (13):**

Server management (no timeout):

| Tool | Description |
|------|-------------|
| `preview_start` | Start a dev server by name from `.claude/launch.json`. Reuses if already running |
| `preview_stop` | Stop a running server |
| `preview_list` | List running servers and their IDs |
| `preview_logs` | Server stdout/stderr output (build errors, debug). Filterable by level/search |
| `preview_console_logs` | Browser console output (log/warn/error). Filterable by level |

Browser interaction (30-second timeout each):

| Tool | Description |
|------|-------------|
| `preview_screenshot` | Take JPEG screenshot of the page (layout check, not precise style verification) |
| `preview_snapshot` | Accessibility tree snapshot - text content, roles, element UIDs. Preferred over screenshot |
| `preview_inspect` | Inspect DOM element by CSS selector - computed styles, bounding box, className |
| `preview_click` | Click element by CSS selector. Supports double-click |
| `preview_fill` | Fill input/textarea/select by CSS selector and value |
| `preview_eval` | Execute JS in page context - debugging/inspection only, not for UI changes |
| `preview_network` | List network requests or inspect a response body by requestId |
| `preview_resize` | Resize viewport - presets (mobile/tablet/desktop), custom dimensions, dark mode emulation |

### 7. Terminal

| Field | Value |
|-------|-------|
| Server name | `"terminal"` (constant `kW` in v2.2553.0) |
| Factory | `ECr()` via `getTerminalServerDef` |
| Platform | **All** (macOS, Windows, Linux) - upstream **dropped** the old `pj` (darwin\|\|win32) platform gate; `isEnabled` is now `sessionType==="ccd"&&!isSSH` with no platform check |
| Gating | `t.sessionType === "ccd"` AND `!t.isSSH` AND server flag `397125142` (no platform gate as of v1.17377) |
| Session types | **CCD only** - NOT available in Cowork sessions. The `sessionType==="ccd"` check is hardcoded in `isEnabled` |
| Backend | `node-pty` - spawns a PTY shell, streams output to xterm.js terminal panel in the UI. node-pty ships pre-built for Linux in the official `.deb` |
| Linux status | **Works natively** - no platform gate remains; the old `fix_dispatch_linux.nim` `pj` patch is removed (patch deleted; Dispatch/terminal upstream-native on Linux) |

**Tools (4):**

| Tool | Constant | Description |
|------|----------|-------------|
| `read_terminal` | `z1n` | Read the last ~200 lines of the integrated terminal panel (ANSI codes stripped). Use when the user references test output, errors, or logs visible in their terminal. Returns error if terminal panel is not open |
| `run_in_terminal` | `B1n` | Type a command into the session's terminal panel and run it. The command is syntax-checked in the host's login shell first (`zsh`/`bash`/`sh` only - anything else is refused with "use the Bash tool") |
| `open_terminal_tab` | `V1n` | Open a new terminal tab for the session (capped at `Z1n` = 2000 characters of input; the model is told when the session already has many open tabs) |
| `list_terminal_tabs` | `H1n` | List the session's terminal tabs |

`run_in_terminal` and `open_terminal_tab` carry a `_consent` field (`K1n`) and are approval-gated. On an SSH session the approval must be given in the Claude app on the user's own computer - an approval routed through Remote Control is refused.

**Why not in Cowork?** In Cowork sessions, the model has `mcp__workspace__bash` which runs shell commands directly on the host (on Linux - no sandbox). This is strictly more powerful than `read_terminal` (which can only *read* the terminal panel, not execute commands). The terminal server is designed for CCD sessions where the model observes a user-controlled terminal rather than running its own commands.

**node-pty dependency:** The terminal backend requires `node-pty` to spawn PTY processes. Upstream ships only Windows PE32+ binaries. The build script rebuilds node-pty from npm source against Electron headers via `@electron/rebuild`. If the rebuild fails (logged as warning), the terminal panel and `read_terminal` tool are unavailable but Claude Desktop runs normally.

### 8. Cowork Onboarding

| Field | Value |
|-------|-------|
| Server name | `"cowork-onboarding"` |
| Gating | Cowork session + GrowthBook flag `2114777685` |
| Added in | v1.1062.0 |

Renders an interactive role-picker UI during Cowork onboarding so the user can select their job function and get a matching plugin installed.

| Tool | Description |
|------|-------------|
| `show_onboarding_role_picker` | Render a clickable role-picker chip row during Cowork onboarding. Call this when asking the user what kind of work they do so they can pick their role and get a matching plugin installed. The role list is hardcoded in the frontend - call with no args. |

**Restrictions:** Added to `BRIDGE_DISALLOWED_TOOLS` (disabled in dispatch-child sessions) and disabled for scheduled tasks.

### 9. Dev Debug

| Field | Value |
|-------|-------|
| Server name | `"dev-debug"` |
| Gating | Cowork session only |

| Tool | Description |
|------|-------------|
| `get_roots` | Get MCP roots |

### 10. Radar

| Field | Value |
|-------|-------|
| Server name | `"radar"` |
| Gating | Dynamically enabled per-session via `YKt` Map; server registration has `isEnabled:()=>!1` (disabled at MCP level) |
| Platform | All (no platform gate) |
| Added in | v1.1617.0 |

An AI-powered inbox scanner that reads from user's remote MCP servers (Gmail, Slack, GitHub, Linear, etc.) and extracts actionable items directed at the user. Currently **not activatable** - the session creation mechanism lives in the renderer/web layer, and the server-level `isEnabled` returns false.

| Tool | Description |
|------|-------------|
| `record_card` | Record one actionable item pointed at the user. Call once per item - an @-mention waiting on a reply, a review request, a direct ask. The `source_ref` must be the stable upstream identifier (Gmail thread ID, Slack message ts, GitHub owner/repo#N) so re-runs map to the same card. |
| `retire_card` | Retire a previously-surfaced card whose upstream item is no longer actionable |

**`record_card` input schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | Short headline naming the ask |
| `context` | string | Yes | Two or three sentences. Who, what, when it landed |
| `source` | string | Yes | Connector name: gmail, slack, github, linear, ... |
| `source_ref` | string | Yes | Stable upstream identifier - thread ID, message ts, issue/PR ref. Dedup key |
| `prompt` | string | Yes | First message for the spawned Cowork session. Self-contained - the new session has not seen this run |
| `urgency` | enum | Yes | `"high"`, `"medium"`, or `"low"` |
| `external_url` | string | No | Direct link to the source item |

**Session type:** `radar` sessions get restricted tool access - only `mcp__radar__record_card` plus remote MCP server tools. All other tools are stripped. Permission requests are auto-denied (`"${tool} requires approval and radar sessions can't prompt - skipped."`). Radar sessions are hidden from the user (classified alongside `agent` and `dispatch_child` in `jL()`).

### 11. Scheduled Tasks

| Field | Value |
|-------|-------|
| Server name | `"scheduled-tasks"` (constant `iJA`, hyphenated) |
| Registration | `createScheduledTasksServer()` (aliased `DHt`), injected per-session into CCD and Cowork session managers |
| Tool prefix | `mcp__scheduled-tasks__` |

| Tool | Description |
|------|-------------|
| `list_scheduled_tasks` | List scheduled tasks |
| `create_scheduled_task` | Create a new scheduled task |
| `update_scheduled_task` | Update an existing scheduled task |
| `send_later` | **New in v20.10192.0.** Schedule a message to be delivered back into this session at a future time (`delay_minutes` or `at`); delivered after a running turn ends, or at next launch if the app was closed |
| `delete_trigger` | **New in v20.10192.0.** Cancel a message that `send_later` scheduled in this session (`trigger_id`) |

### 12. CCD Session

| Field | Value |
|-------|-------|
| Server name | `"ccd_session"` |
| Gating | CCD session; `start_session` / `hand_off_to_session` additionally behind GrowthBook `2371478310` (v1.46388.2; the old `1585356617` gate literal is gone from the bundle) |
| Platform | All - no platform check |

**New in v1.1.9134.** Allows the model to spawn a parallel task into its own separate CCD session.

| Tool | Description |
|------|-------------|
| `spawn_task` | Spin off a parallel task into a separate Claude Code Desktop session |
| `dismiss_task` | Dismiss a spawned task (present since at least v1.40609.0; was missing from this table) |
| `mark_chapter` | **Removed in v19.56994.1** (aliased to `MarkChapter`). Was: flag an out-of-scope issue for a separate background task |
| `start_session` | Start a separate Claude Code session for a task while staying with the user; `initiation` says who wants it (`user_asked` starts it now and returns its id, `own_initiative` only proposes it and the card expires after `__` days). Flag `2371478310` |
| `hand_off_to_session` | Hand the current conversation off to another session. Flag `2371478310` |
| `list_start_targets` | List the targets a new session can be started on (local, remote/SSH, cloud), with the `cwd`, `environment`, `sourceBranch`, `branchName` and `preset` each one accepts |
| `move_to_cloud` | Move this session to a cloud target. Backed by the new `claude.web/CloudMove` eIPC service (`setCloudMoveListening`, `reportCloudMoveResult`, event `cloudMoveCommand`) |

Constants in v2.2553.0: `r_="ccd_session"`, `i_="spawn_task"`, `a_="dismiss_task"`, `o_="mark_chapter"`, `s_="start_session"`, `c_="hand_off_to_session"`, `l_="move_to_cloud"`, `u_="list_start_targets"`; the gate is ``h_=()=>t.bI("2371478310")``.

The `spawn_task` tool requires desktop approval card injection - cannot be auto-approved by hooks or permission rules.

### 18. Skills

| Field | Value |
|-------|-------|
| Server name | `"skills"` (constant `I6e`) |
| Gating | Cowork session + `skillsEnabled !== false` |
| Added in | v1.6259.1 |

| Tool | Description |
|------|-------------|
| `list_skills` | Render the user's slash-menu skills as an interactive widget |
| `search_skills` | Search available skills |
| `suggest_skills` | Renders widget of skills the user can add |

### 19. Framebuffer

| Field | Value |
|-------|-------|
| Server name | `"Framebuffer"` |
| Platform | All (no platform gate) |
| Gating | **Hardcoded disabled** (`isEnabled: () => false`) |
| Added in | ≤v1.6608.0 (documented in v1.6608.2) |

Infrastructure for future remote display/VM framebuffer control. Currently disabled - `isEnabled` returns `false` unconditionally. Backend/session-level.

| Tool | Description |
|------|-------------|
| `framebuffer_attach` | Attach to a framebuffer |
| `framebuffer_batch` | Execute a sequence of framebuffer actions |
| `framebuffer_click` | Click at coordinates in framebuffer |
| `framebuffer_cursor_position` | Get cursor position in framebuffer |
| `framebuffer_drag` | Drag within framebuffer |
| `framebuffer_hold_key` | Hold a key in framebuffer context |
| `framebuffer_key` | Press a key in framebuffer context |
| `framebuffer_list` | List available framebuffers |
| `framebuffer_move` | Move cursor in framebuffer |
| `framebuffer_screenshot` | Take a framebuffer screenshot |
| `framebuffer_scroll` | Scroll in framebuffer |
| `framebuffer_type` | Type text in framebuffer context |
| `framebuffer_zoom` | Zoom into a framebuffer region |

### 20. CCD Directory

| Field | Value |
|-------|-------|
| Server name | `"ccd_directory"` |
| Gating | Non-SSH CCD sessions (`isEnabled: e=>e.sessionType==="ccd"&&!e.isSSH` - no platform gate, works on Linux) |
| Added in | ≤v1.6608.0 (documented in v1.6608.2) |

| Tool | Description |
|------|-------------|
| `request_directory` | Grant access to a directory outside the working directory. With `path` the user approves that exact folder; without it a native folder picker opens |
| `change_directory` | **New in v1.34493.1.** Move the session to a different project directory. `path` is required. Access is granted immediately; the working directory (Bash, relative paths, project settings) moves at the end of the current turn. Refused for sessions in an isolated worktree or on a remote host |
| `propose_branch` | **New in v1.46388.2.** Offered only when the session's `setupTools` is on: once the session is in a Git repository and right before the first file edit, propose a short branch name; the user sees a card and answers. Ids `mcp__ccd_directory__propose_branch`; the two older tools stay in the always-allowed set (`Mn=new Set([On,kn])`), `propose_branch` does not |

### 21. CCD Session Management

| Field | Value |
|-------|-------|
| Server name | `"ccd_session_mgmt"` |
| Gating | CCD sessions |
| Added in | ≤v1.6608.0 (documented in v1.6608.2) |

| Tool | Description |
|------|-------------|
| `list_sessions` | List the user's other CCD sessions (active and optionally archived) |
| `get_session` | Read one session's metadata (flat literal `mcp__ccd_session_mgmt__get_session` since v1.46388.2) |
| `search_session_transcripts` | Search across CCD session transcripts |
| `list_events` | List a session's events |
| `archive_session` | Archive a CCD session |
| `set_session_title` | Rename a session (emits `ccdSessionRenamed`) |
| `send_message` | Deliver a message to another session (flat literal `mcp__ccd_session_mgmt__send_message` since v1.46388.2) |

Two further tools are supplied through `getDynamicTools` (`[...Au(),...ju()]`), so they appear only for sessions that qualify. Constants: `XNr="ccd_session_mgmt"`, `ZNr="delete_session"`, `QNr="set_session_permission_mode"`.

| Tool | Description |
|------|-------------|
| `set_session_permission_mode` | Change another session's permission mode. Accepts `default`, `acceptEdits`, `plan`, `auto`, `bypassPermissions`; the rank table `GNr` (`plan` 0, `default`/`dontAsk` 1, `acceptEdits` 2, `auto` 3, `bypassPermissions` 4) refuses any move that raises privilege above the caller's `current_mode`, and the call carries a `_consent` field |
| `delete_session` | Delete a CCD session. Always approval-gated (`g$()` lists it with the worktree-destroying `ccd_host` tools) |

### 22. Window Halo

| Field | Value |
|-------|-------|
| Server name | `"Window Halo"` |
| Platform | macOS only - returns error on non-darwin |
| Gating | `isEnabled:()=>process.platform==="darwin"&&!1` - hardcoded disabled even on macOS |
| Added in | v1.8555.2 |

Draws a colored glow effect behind the macOS application window to visually indicate when the model has control. Currently **not activatable** - `isEnabled` returns `false` unconditionally (hardcoded `&&!1`).

Backend: `@ant/claude-swift` `.sessionHalo` module.

| Tool | Description |
|------|-------------|
| `halo_attach` | Draw colored glow behind macOS app window to indicate model control |
| `halo_detach` | Remove the halo |

### 23. CCD PR

| Field | Value |
|-------|-------|
| Server name | `"ccd_pr"` (constant `H` in v1.46388.2, `index.chunk-CG6yIyHG.js`) |
| Gating | `isEnabled:e=>e.sessionType==="ccd"&&qi()` with `function qi(){return t.aD("1776348311")}` (GrowthBook) - **no platform check**, works on Linux |
| Added in | v1.46388.2 (v1.40609.0 only had the `desktop_ccd_pr_bar_*` telemetry names) |

Lets a Code session drive the PR bar: bind a pull request, switch its CI monitor on or off, toggle GitHub auto-merge. The mutating tools (`set_monitor`, `set_auto_merge`, `bind_pr`, `unbind_pr`) sit in a dedicated approval set (`Ki=new Set([Hi,Ui,Wi,Gi])`); `get_status` is read-only.

| Tool | Description |
|------|-------------|
| `get_status` | Report the bound PR (URL, state, CI/monitor status) |
| `set_monitor` | Turn the session's CI monitor switches on or off for its bound, open PR (the CI popover's checkboxes): wake on CI failures, merge conflicts and review comments |
| `set_auto_merge` | Enable or disable GitHub auto-merge on the bound PR at `url` (github.com only) |
| `bind_pr` | Bind a pull request URL to this session's PR bar |
| `unbind_pr` | Dismiss the bound PR from this session's PR bar; the monitor stops watching it, `bind_pr` restores |

### 24. CCD Sidebar

| Field | Value |
|-------|-------|
| Server name | `"ccd_sidebar"` (constant `Ia` in v1.46388.2, `index.chunk-CG6yIyHG.js`) |
| Gating | `isEnabled:e=>e.sessionType==="ccd"&&ro()` with `function ro(){return t.aD("2365358358")}` (GrowthBook) - **no platform check**, works on Linux |
| Added in | v1.46388.2 |

Lets a Code session organise the sessions sidebar. Tool ids are built as ``q=e=>`mcp__${Ia}__${e}` `` (template literals - invisible to the flat `mcp__` grep). `list_groups`, `create_group` and `set_view` are the read/low-risk set (`eo`), `rename_group`/`move_sessions`/`set_pinned`/`set_unread`/`mark_completed` the approval set (`to`), `delete_group` stands alone.

| Tool | Description |
|------|-------------|
| `list_groups` | List sidebar groups |
| `create_group` | Create a sidebar group (`name`, 1 to `io` characters) |
| `rename_group` | Rename a group |
| `delete_group` | Delete a group |
| `move_sessions` | Move sessions between groups |
| `set_pinned` | Pin or unpin sessions |
| `set_unread` | Set or clear the unread marker |
| `mark_completed` | Mark sessions completed |
| `set_view` | Switch the sidebar view |

### 25. CCD Window

| Field | Value |
|-------|-------|
| Server name | `"ccd_window"` (constant `ts` in v1.49585.0, `index.chunk-D4n72M0W.js`) |
| Gating | `isEnabled:e=>e.sessionType==="ccd"&&ss()` with `ss=()=>t.pk("3076393065")` (GrowthBook) - **no platform check**, works on Linux |
| Added in | v1.49585.0 |

Lets a Code session arrange the desktop's window layout - typically to show a session it just spawned with `ccd_session.start_session` next to itself. Tool ids are built as ``os=[`mcp__${ts}__${ns}`, ...]`` (template literals - invisible to the flat `mcp__` grep). The server talks to the renderer over the new eIPC service **`WindowLayout`** (`setLayoutCommandListening`, `reportLayoutCommandResult`; events `command`, `layoutCommand`): the main process dispatches a `layoutCommand` with a 256-char-capped payload and a deadline, and the renderer answers via `reportLayoutCommandResult`. Commands are refused with a textual reason when the main window is gone (`no_window`), the renderer is not listening (`not_listening` - still loading, signed out, or on a page without the layout host), or the reply times out. Every call is recorded as the `desktop_ccd_window_tool` telemetry event.

| Tool | Description |
|------|-------------|
| `open_session_in` | Show another session (`"self"` or one this session started) as `split` pane, pop-out `window`, or `focus` in the main pane; layout only, nothing is sent to that session |
| `close_split` | Close a split pane that this session opened (never one the user arranged) |
| `set_sidebar_collapsed` | Collapse or expand the main window's sidebar |
| `get_window_layout` | Read-only description of the current tab, split panes, pop-outs, sidebar state, and where this session is showing |

### 26. CCD Connectors

| Field | Value |
|-------|-------|
| Server name | `"ccd_connectors"` (constant `Hr` in v2.2553.0) |
| Gating | `isEnabled:e=>e.sessionType==="ccd"&&e.sessionConnectors!==void 0&&!t.UI()` - CCD sessions that carry a `sessionConnectors` handle, and not under the HIPAA gate. **No platform check**, works on Linux |
| Added in | v2.2553.0 |

Lets a Code session read and drive its own connector (MCP server) set - the same switches as the Connectors submenu of the composer's `+` menu and the `/mcp` panel. `session_connectors_status` and `reconnect_session_connector` are refused when the session was dispatched by a remote orchestrator; an organisation policy can disable the whole server with a refusal text that also tells the model not to offer connecting anything. Changes apply when the current turn ends, so the model must end its turn and re-check status. Tool ids are template literals.

| Tool | Description |
|------|-------------|
| `session_connectors_status` | List the MCP servers available to this session and their state: claude.ai connectors (kind `connector`), plugin-provided servers, project `.mcp.json` and user-config servers, desktop extensions. Each row has `connected`, `needs_auth`, `failed`, `pending` or `disabled`, plus `tool_count` when connected |
| `set_session_connector_enabled` | Turn one claude.ai connector on or off for this session (also becomes the default for new sessions). `connector` rows only - plugin, project and desktop servers are managed elsewhere |
| `reconnect_session_connector` | Re-dial a `connector` row whose status is `failed`, like the Reconnect button in `/mcp` |

### 27. CCD Host

| Field | Value |
|-------|-------|
| Server name | `"ccd_host"` (constant `h$` in v2.2553.0) |
| Gating | `isEnabled:e=>e.sessionType==="ccd"&&e.isUnattendedSession!==void 0&&!e.isUnattendedSession()&&Ao()` with ``Ao=()=>t.xI("2696933583",!0)`` (GrowthBook) - attended CCD sessions only. **No platform check**, works on Linux |
| Added in | v2.2553.0 |

Lets a Code session act on the machine the desktop app runs on: hand work back to the user's own tools, and manage the disk the app's Code sessions occupy. Three tools are static; the three storage tools come from `getDynamicTools` (`Ma()`) and appear only while the app's storage feature is on (`ha()`). Telemetry: `desktop_ccd_host_handoff` and `desktop_ccd_host_storage`; log prefix `[ccd_host]`.

| Tool | Constant | Description |
|------|----------|-------------|
| `open_in_editor` | `So` | Open a file from the session's project in the user's code editor (VS Code, Cursor, Windsurf or Zed - the one behind the app's "Open in" menu), optionally at a line and column |
| `reveal_path` | `Co` | Show a file or folder in the system file manager, selected inside its parent folder. Unavailable for sessions on a remote machine |
| `request_keep_awake` | `wo` | Keep the computer from idle-sleeping past the current turn (`until: "turn_end"` or `"session_idle"`, plus a one-sentence `reason`). Holds are released on stop, archive or quit, capped by `aa`, and suspended when the user's keep-awake setting is off |
| `get_storage_usage` | `t.$l` | Report the disk the app's Code sessions use, as Settings > Desktop app > Storage shows it: worktrees (in use, idle and removable, or kept after archiving because they hold uncommitted changes), conversation history, session records, scratch workspaces, installed Claude Code versions, app caches |
| `clean_up_worktrees` | `t.Zl` | Free worktrees held by sessions inactive for 30, 60 or 90 days. Approval-gated through a preview card that expires after ten minutes |
| `discard_kept_worktree` | `t.Ql` | Delete the worktree an archived session left on disk, discarding its uncommitted changes. Approval-gated |

`clean_up_worktrees` and `discard_kept_worktree` sit in the destructive set `LNr`; SSH and WSL sessions are refused outright with a message pointing the user at Settings.

### 28. CCD View

| Field | Value |
|-------|-------|
| Server name | `"ccd_view"` (constant `xm` in v2.2553.0) |
| Gating | `isEnabled:e=>e.sessionType==="ccd"&&Dm()` with ``Dm=()=>t.xI("2161994580",!0)`` (GrowthBook) - **no platform check**, works on Linux |
| Added in | v2.2553.0 |

Lets a Code session show its own side panes in the user's view. `tools` is empty; the whole list comes from `getDynamicTools:e=>Ym(e?.offersArtifactPane?.()===!0)`, so the set of addressable panes depends on whether the session offers an artifact pane. `mcp__ccd_view__show_pane` is the one flat literal; the other two ids are template literals.

| Tool | Description |
|------|-------------|
| `show_pane` | Show one of the session's side panes beside the conversation: `diff` (optional `path` scrolls to a file, `diff_scope` picks branch changes, uncommitted changes, or one commit), `file` (`path` plus `line`, restricted to the working directory or a granted folder), `terminal`, `pr` |
| `close_pane` | Close one of the session's side panes. No-op when it is not open or the session is not on screen |
| `get_layout` | Report where the session is on screen (main window, split pane, pop-out) and which side panes are open. An empty `views` list means the session is not open anywhere |

### 29. CCD Settings

| Field | Value |
|-------|-------|
| Server name | `"ccd_settings"` (constant `VNr` in v2.2553.0; the server def reads it as `t.Kl`) |
| Gating | `isEnabled:e=>e.sessionType==="ccd"&&e.isUnattendedSession!==void 0&&!e.isUnattendedSession()&&Yf()` with ``Jf="2057990550",Yf=()=>t.xI(Jf,!0)`` (GrowthBook) - attended CCD sessions only. **No platform check**, works on Linux |
| Added in | v2.2553.0 |

Lets a Code session read and change the user's Code-tab preferences. Every write goes through a consent card redeemed by tool-use id (`Gf.redeem`); a `set_setting` that arrives without consent is refused and warn-logged as ``[ccd_settings] set_setting <key> for <sessionId> arrived without consent; refusing``. Security and trust settings - permission modes, sandboxing, browser tools, allowed sites, trusted hosts, computer use - are read-only here and stay the user's to change in Settings.

| Tool | Description |
|------|-------------|
| `get_settings` | Read the Code-tab preferences: session auto-archiving, branch prefix, notifications, keep-awake, the Remote Control default for new sessions, default output style. Each key comes back with its current value, the values `set_setting` accepts, one line of purpose, and a reason when it is locked |
| `set_setting` | Change exactly one settable key by its `get_settings` name (for example `auto_archive_on_pr_close`). Applied via `c.apply(value,{applyInRenderer})`, and the reply tells the user where to change it back |

### 30. CCD Cloud Tasks

| Field | Value |
|-------|-------|
| Server name | `"ccd_cloud_tasks"` |
| Gating | `isEnabled`: Code session whose CLI runs on the SSH host (`cliOnSshHost===!0`), with claude.ai product features; calls are answered only with GrowthBook `3321222311` on (`be()` in v19.56994.1) |
| Platform | All - no platform check in `isEnabled` or `be()`; not verified at run time |

**New in v19.56994.1.** Carries Claude Code's own `RemoteTrigger` tool for sessions on an SSH host: the app sends the request to claude.ai with the session's sign-in, so cloud scheduled tasks (claude.ai/code/routines) work there. The tools are marked `keptFromClaude:!0`, so the model does not see them.

| Tool | Description |
|------|-------------|
| `read` | `list`, `get`, `list_runs`, `get_run_log`, `list_environments`, `list_self_hosted_environments` (GET requests) |
| `write` | `create`, `update`, `run`, `create_webhook_trigger` (POST requests) |

## Per-Session Dynamic MCP Servers (SDK-type)

Claude Desktop creates 4 additional MCP servers **dynamically per cowork/dispatch session** (5 for first-party cowork sessions since v1.49585.0, which also get the `memory` cloud-memory relay described below). These are NOT registered via `LYA()` - they are created inline in the session manager and passed to the Claude Code CLI via `sdkMcpServers` in `--mcp-config`.

**Communication:** SDK-type servers use `MessagePort` bridges. On Mac/Windows, the VM SDK daemon (`nodeHost.js`) provides this bridge via vsock. On Linux native, `cowork-svc-linux` now **passes `--mcp-config` through unchanged** (since commit `d1dfc3b`). The CLI sends `control_request` messages on stdout, which flow through the event stream to Claude Desktop. Desktop's session manager intercepts them and sends `control_response` back via writeStdin - identical to VM mode on Mac/Windows.

### 13. Dispatch

| Field | Value |
|-------|-------|
| Server name | `"dispatch"` (constant `Of`) |
| Tool prefix | `mcp__dispatch__` |
| Session type | Agent (dispatch parent) sessions only |
| Registration | Dynamic via `f6t()` factory |
| Linux status | **Available** - via `control_request`/`control_response` proxy over event stream (since cowork-svc commit `d1dfc3b`) |

| Tool | Variable | Description |
|------|----------|-------------|
| `start_task` | `Hdt` | Start a new isolated cowork task session. Takes `{prompt, title, space_id?}` |
| `start_code_task` | `gRe` | Start a Claude Code session on host filesystem. Takes `{cwd, prompt, title}` |
| `send_message` | `Vdt` | Send a follow-up message to an existing session. Takes `{session_id, message}` |
| `set_agent_name` | `Wdt` | Set the agent's display name. Gated by flag `3558849738` |
| `list_code_workspaces` | `Gdt` | List available code workspaces. Gated by flag `3723845789` |
| `list_projects` | `Kdt` | List available projects |

**Important:** `mcp__dispatch__send_message` is **NOT** a replacement for the built-in `SendUserMessage` CLI tool - they serve completely different purposes. `send_message` sends a follow-up message **to another session** (inter-session communication, takes `{session_id, message}`). `SendUserMessage` sends a response **to the human user** (renders on phone, takes `{message, attachments?}`). Historically `SendUserMessage` was broken ([anthropics/claude-code#35076](https://github.com/anthropics/claude-code/issues/35076), confirmed on v2.1.85) and an older `fix_dispatch_linux` sub-patch ("Patch I") compensated by transforming plain-text assistant messages into synthetic `SendUserMessage` tool_use blocks. **That is no longer needed:** the bundled Claude Code is now v2.1.197 and Dispatch responses render on phone natively (live-tested v1.17377). The entire `fix_dispatch_linux` patch has been removed - Dispatch is upstream-native on Linux.

### 14. Cowork

| Field | Value |
|-------|-------|
| Server name | `"cowork"` (constant `lA`) |
| Tool prefix | `mcp__cowork__` |
| Session type | All cowork sessions |
| Registration | Dynamic via `l6t()` factory |
| Linux status | **Available** - via `control_request`/`control_response` proxy over event stream (since cowork-svc commit `d1dfc3b`) |

| Tool | Variable | Description |
|------|----------|-------------|
| `present_files` | `_Re` | Present files to user with interactive cards. Takes `{files: [{file_path}]}`. Handler returns file paths as text content |
| `request_cowork_directory` | `h0` | Request access to a host directory. Opens native folder picker (local sessions) or resolves path (remote). Denied in headless/dispatch-child without explicit `path` |
| `allow_cowork_file_delete` | `uR` | Allow deletion of files in cowork directory. Enriches input with `_folderName` for permission UI |
| `launch_code_session` | - | Launch a Claude Code session from within cowork. Conditional on `canLaunchCodeSession` |
| `create_artifact` | - | Create a self-contained HTML artifact (inline CSS/JS, data: URLs for images). Conditional on GrowthBook flag `2940196192` (**new in v1.1348.0**) |
| `update_artifact` | - | Update an existing artifact. Same constraints as `create_artifact`. Conditional on GrowthBook flag `2940196192` (**new in v1.1348.0**) |
| `save_skill` | - | Save a reusable skill to the user's account. Conditional on `canSaveSkill` (**new in v1.1348.0**) |
| `propose_skills` | - | Propose skills for the user to save |
| `list_artifacts` | - | List existing artifacts (used before `update_artifact`). **New in v1.8555.2** |
| `read_widget_context` | - | Read context from a rendered widget. **New in v1.8555.2** |
| `list_types`, `describe_type`, `create_from_type` | - | Typed artifacts: list the published artifact types, read one type's instructions, create a new artifact from a type. **New in v3.6556.2** |
| `list_files`, `read_file`, `publish_files` | - | Typed artifacts: list / read an artifact's published files, publish files (up to 256 per call, at most 64 MiB in all, 20 MiB per file read; `base_version` required when republishing). **New in v3.6556.2** |
| `db_get`, `db_list`, `db_write` | - | Typed artifacts: read and write an artifact's shared database (`db_write` takes an optional `idempotencyKey`). All nine typed-artifact tools are offered only when `hasFrameTools` (host-loop Cowork session, at least one openable artifact type) and go to the app's local artifact service. **New in v3.6556.2** |
| `edit_version` | - | Typed artifacts: publish a new version of an artifact by replacing text in its current document (`base_version`, `edits` 1 to 64 `{old_text,new_text}`, optional `label`, `path`, `title`, `shared_live`); if any edit cannot be applied nothing is published; live-collab and public artifacts are refused. Also in the seven-name list beside the refusal text `This request can't be allowed here.` **New in v20.3155.1** (same gating as the other typed-artifact tools) |
| `list_design_systems` | - | Typed artifacts: list the person's design systems (no input, read-only; the default one comes first and is the only one marked). **New in v5.1231.0** (the typed-artifact instructions send Claude here for the "Design System" type; gating not re-checked) |

**Note:** `present_files`, `allow_cowork_file_delete`, `launch_code_session`, `create_artifact`, and `update_artifact` are added to `disallowedTools` for bridge/dispatch-child sessions. On Linux native, `cowork-svc-linux` removes `present_files` from `disallowedTools` as a workaround for file sharing.

### 15. Session Info

| Field | Value |
|-------|-------|
| Server name | `"session_info"` (constant `Lx`) |
| Tool prefix | `mcp__session_info__` |
| Session type | All except dispatch-child sessions |
| Registration | Dynamic via `p1e()` factory |
| Linux status | **Available** - via `control_request`/`control_response` proxy over event stream (since cowork-svc commit `d1dfc3b`) |

| Tool | Variable | Description |
|------|----------|-------------|
| `list_sessions` | `qdt` | List child sessions and all sessions |
| `read_transcript` | `zdt` | Read transcript of a session |
| `conversation_search` | `VKn` | Search past chats, or one chat with `within_conversation_id`. **New in v19.56994.1**, with the two below; added only when past chats are offered to the session (`pastChatsSwitch()`) |
| `recent_chats` | `HKn` | List recent chats |
| `read_conversation` | `UKn` | Read a chat page by page (`page_token`) |

### 16. Workspace

| Field | Value |
|-------|-------|
| Server name | `"workspace"` (constant `J_`) |
| Tool prefix | `mcp__workspace__` |
| Session type | Cowork sessions |
| Registration | Dynamic per-session |
| Linux status | **Available** - via `control_request`/`control_response` proxy over event stream (since cowork-svc commit `d1dfc3b`) |

| Tool | Variable | Description |
|------|----------|-------------|
| `bash` | `Jdt` | Run bash commands in workspace context |
| `web_fetch` | `Xdt` | Fetch web resources |

**Bash tool description (Edn function):** The tool description is constructed dynamically via string concatenation: `"Run a shell command in the session's isolated Linux workspace. Your connected folders are mounted under /sessions/" + t.vmProcessName + "/mnt/ - ..."`. This is now accurate on Linux too: the official `.deb` runs Cowork in a real VM (the bundled QEMU/OVMF backend), so shell commands do execute in an isolated Linux workspace with `/sessions/.../mnt/` mounts. The old `fix_cowork_sandbox_refs.nim` (Patch A) - which rewrote this to "no VM, runs on the host" for the MSIX-era native Go backend - was **removed** in the `.deb` pivot; the upstream text is correct as-is.

**System prompt sandbox references:** The upstream cowork system prompt tells the model it runs in "a lightweight Linux VM (Ubuntu 22) ... secure sandbox". On the official `.deb` this is true (Cowork runs in the bundled VM), so the old host-accurate rewrite (`fix_cowork_sandbox_refs.nim` Patches B-D) was **removed** in the pivot - the upstream sandbox text now matches reality.

### Cloud memory relay (`memory`) - cowork sessions, v1.49585.0+

Injected into the cowork session's `mcpServers` map right after the `cowork` server is built (`Xi(e,n,{sessionId,sessionType:"cowork",accountIds,getCurrentOrgId,memoryEnabled})` in `index.chunk-CSphapxR.js`, log prefix `[memoryMcpServer]`). It is an in-process `McpServer` named **`memory`** (`t.jE`, version `1.0.0`) whose `tools/list` and `tools/call` are forwarded as JSON-RPC to `POST <apiHost>/v2/ccr-sessions/-/memory/mcp` (headers `X-Session-Key`, `x-organization-uuid`, query `expected_account=<accountId>`; 5 s timeout; 4 MiB request cap). Only **`memory_read`** and **`memory_list`** are exposed (filter set `ji`); the write-side tools (`memory_write`, `memory_str_replace`, `memory_append`, `memory_delete`) stay with the VM-side implementation. The two relay tool ids are appended to the session's `allowedTools` and appear in the read-only tool allowlist as flat literals `mcp__memory__memory_read` / `mcp__memory__memory_list`.

Gate: `Li()` = GrowthBook `946844604` AND `canSyncCoworkMemoryRemotely()` (true only for the first-party provider; the 3p provider returns `!1`) AND not HIPAA (`!t.zS()`); additionally skipped when the session config has `memoryEnabled===!1`. Refusal reasons surface in the log as `not_first_party`, `hipaa_restricted`, `flag_off`, `no_account_or_org`, `account_mismatch`. A user-configured MCP server already named `memory` is replaced (warn-logged: "replacing a configured MCP server named memory with the cloud memory relay"). **No platform check** - works on Linux.

### App views (`claude-app-views`) - new in v19.28495.1

A per-session in-process SDK-type server (name constant `hrr`/`t.pXt`, `version:"1.0.0"`, `alwaysLoad:!0`) built by `createAppViewToolsServer` in its own small chunk (`index.chunk-CRIxp8I6.js`, 8,259 B, v19.28495.1 names) and added to the Code session's server map next to the scheduled-tasks server: `if(i.offersHumbleKettle===!0&&!a&&o===void 0&&t.ztt()){if(!(i.reuseServers&&"claude-app-views"in te))try{let{createAppViewToolsServer:e}=await Promise.resolve().then((()=>require("./index.chunk-CRIxp8I6.js")))...` (failure logs `[CCD] Failed to load the app views' tools MCP server:`). Tools (constants `hXt`/`mXt`/`yXt`, names `` `mcp__${hrr}__${...}` ``): `list_widget_tools` (read-only; lists the app widgets open in the chat and, given a widget id, the tools it offers), `call_widget_tool` (runs a tool an open widget offers; `permission_policy:"always_ask"`, the person may be asked to allow it) and `set_widget_display_mode` (only registered when the session's `humbleKettleShowModes` includes `"sidebar"`). The requests go to the page through `requestAppViewTool` / `appViewPageOf(sessionId)`. Gate: `t.ztt()` = `nIa=()=>Y("1251643603")&&!XH()` (GrowthBook `1251643603`, plus a not-`XH()` condition; the feature name is `humbleKettle`), and the session must offer it (`offersHumbleKettle`, 25 mentions); a second GrowthBook flag `657394294` (`appViewToolsSwitchedOff`) answers every call with "Widgets' tools are turned off in the desktop app for now". Reserved server name: `Srr=[...,hrr]` (a user MCP server of that name is dropped like the other built-ins); `rf()` skips it when looking for always-ask server tools. No platform check on the registration path (`XH()` itself was not traced), so it should follow Anthropic's rollout on Linux; not verified at run time.

### SDK Server Architecture

```
Mac/Windows (VM):
  Claude Desktop main process
    ├─ creates dispatch/cowork/session_info/workspace server instances
    ├─ passes via sdkMcpServers in --mcp-config to VM
    ├─ VM SDK daemon (nodeHost.js) creates MessagePort bridges
    └─ Claude Code CLI connects via MessagePort → tool calls route back to Desktop

Linux native (current, since cowork-svc commit d1dfc3b):
  Claude Desktop main process
    ├─ creates same server instances
    ├─ passes via sdkMcpServers in --mcp-config to cowork-svc
    ├─ cowork-svc passes --mcp-config through unchanged
    ├─ Claude Code CLI sends control_request on stdout for MCP tool calls
    ├─ cowork-svc forwards via event stream to Desktop session manager
    ├─ Desktop sends control_response back via writeStdin
    └─ SDK MCP tools available (identical to VM mode)
       → Patch I still needed: SendUserMessage CLI built-in is broken
         (anthropics/claude-code#35076), sessions API only renders
         SendUserMessage blocks on phone
```

### Dynamic Per-Artifact MCP Servers (`cowork-artifact-<id>`)

When a Cowork session creates artifacts, Claude Desktop registers **dynamic** MCP servers named `cowork-artifact-<uuid>` for each artifact. These are NOT statically registered via `LYA()` - they are created inline per artifact. The `cowork-artifact` string also serves as an Electron custom protocol scheme (`cowork-artifact:`) for rendering artifact content in the UI.

**Not a static server** - no tools to document. Not registered via `LYA()`. Calls route via `callRemoteTool("cowork-artifact-<id>", ...)`.

### Bundled 3P "builtin" MCP Server: Microsoft 365 (`office365-mcp`)

| Field | Value |
|-------|-------|
| Connector server id | `"microsoft365"` (connector directory entry `{name:"Microsoft 365",kind:"builtin",item:{name:"Microsoft 365",server:"microsoft365"}}`) |
| MCP server name (inside bundle) | `mcp-ms-graph` |
| Bundle location | `app.asar` -> `resources/office365-mcp/office365-mcp.mjs` (6.5 MB) + `pdfExtractorProcess.mjs` + `pdf.worker.mjs`. Resolved via `app.getAppPath()/resources/office365-mcp/office365-mcp.mjs` |
| Shipped since | **v1.12603.0** - the loader code existed in v1.11847.5 but the bundle was absent (`"the bundled Microsoft 365 server is not included in this build"`) |
| Transport | Spawned child process (stdio), spawn timeout 30s (60s on win32), per-server stderr log via `getBuiltinMcpServerLogger("office365-builtin")` |
| Auth | MSAL delegated OAuth. Cache at `<userData>/builtin-mcp-auth/<server>/...`; encrypted `msal-cache.enc` via Electron `safeStorage` when available; legacy plaintext `~/.mcp-office365/msal-cache.json` is wiped |
| Cloud environments | `["global","us-gov-high","us-gov-dod"]` with per-environment `authority`/`graph` hosts (v1.12603.0; v1.11847.5 had a flat `login.microsoftonline.com/.us` -> graph host map) |
| Write scopes | On public (packaged) builds, write scopes `["Mail.Send","Mail.ReadWrite","Calendars.ReadWrite"]` are withheld; granted scopes passed to the child via `MCP_GRANTED_DELEGATED_SCOPES` env (new in v1.12603.0) |
| Platform | All - no platform gate. Works on Linux unpatched (verify `safeStorage` falls back cleanly without a keyring) |

This is NOT an internal MCP server (not registered via `iAe()`), but a 3P connector of `kind:"builtin"` whose MCP server binary is bundled with the app instead of being remote. Tool inventory (from the bundle, Microsoft Graph): Outlook mail/drafts/calendar (`outlook_email_search`, `outlook_send_mail`, `outlook_create_event`, ...), OneDrive (`onedrive_drive`, `onedrive_file`), SharePoint (`sharepoint_search`, `sharepoint_site`, `sharepoint_site_page`, `sharepoint_folder_search`), Teams chat (`chat_message_search`, `chat_message`), plus PDF text extraction via a dedicated worker process.

### Anthropic API Built-in Tool: `web_search`

| Field | Value |
|-------|-------|
| Type | `web_search_20250305` (Anthropic API built-in, like `computer_use`) |
| Name | `web_search` |
| Gating | `enable_web_search` feature flag |

This is NOT a custom MCP tool - it's an Anthropic API built-in tool type passed directly in the API request as `{type:"web_search_20250305",name:"web_search"}`. Referenced in the `Nzn` exclusion set alongside compute tools.

### AllowedTools for Dispatch Sessions

Claude Desktop constructs the `allowedTools` array per session type:

```javascript
// For agent (dispatch parent) sessions:
allowedTools: [
  /* CLI built-ins: */ "Task", "Bash", "Glob", "Grep", "Read", "Edit", "Write", ...
  /* Always allowed: */ "mcp__cowork__present_files",
  /* Dispatch-only: */ "SendUserMessage", "mcp__dispatch__start_task",
                        "mcp__dispatch__send_message", "mcp__dispatch__list_projects",
  /* Conditional: */   "mcp__dispatch__set_agent_name",       // flag 3558849738
                        "mcp__dispatch__list_code_workspaces", // flag 3723845789
]

// disallowedTools for bridge/dispatch-child:
disallowedTools: ["AskUserQuestion", "mcp__cowork__allow_cowork_file_delete",
                   "mcp__cowork__present_files", "mcp__cowork__launch_code_session"]
```

### 17. Computer Use

| Field | Value |
|-------|-------|
| Server name | `"computer-use"` (constant `c9e`, was `l5e` in v1.7196.0, `p6t` pre-v1.6608.0) |
| Tool prefix | `mcp__computer-use__` |
| Platform | macOS (native), **Linux (patched)** |
| Gating (macOS/Windows) | Set-based: `uoA()` checks `BoA = new Set(["darwin","win32"])` + `chicagoEnabled` preference (was `QoA`/`qDA` in earlier versions) |
| Gating (Linux) | Enabled via Set modification (add "linux" to `BoA`) + feature flag and preference bypassed |
| Internal codename | "chicago" |

**Background:** Computer-use was previously a separate `computer-use-server.js` file in the app root (removed in v1.1.7714). As of v1.1.8359, it's fully integrated into `index.js` as an internal MCP server. In v1.1.9134, 5 new tools were added (multi-monitor, batch actions, teach mode).

**Feature flag (v1.3561.0):** Computer-use has a **triple gate**: (1) `BoA` Set platform check (`QoA()`), (2) static registry `computerUse` flag (`status` key), and (3) runtime enabled check (reading GrowthBook `chicago_config.enabled` + `chicagoEnabled` preference). Our patches bypass all three: `fix_computer_use_linux.nim` adds "linux" to `BoA` (gate 1), forces registration gate true on Linux, and forces runtime gate true on Linux (bypasses both GrowthBook and the `chicagoEnabled` preference). `enable_local_agent_mode.nim` Patch 3 overrides `computerUse` to `{status:"supported"}` (gate 2). The Settings toggle for CU is rendered server-side by claude.ai's web UI and hidden on Linux - runtime bypass means no toggle is needed.

**Tools (27):**

Tool definitions are built by `V7r()` with platform-dependent descriptions. On Linux, sub-patch 13 overrides key descriptions to remove macOS-specific references (Finder, bundle identifiers, allowlist gates). Below are the **upstream descriptions** (verbatim from v1.569.0 `index.js`), with platform-variant notes.

**2026-10-21 (v3.1623.0, names of that build):** the builder (`Ne(caps, coordMode, ...)`) is fed by the static preset `PLATFORM_CAPABILITIES` (`Hvr=rA()?vV:Vvr`: `rA()` is the Wayland env check, `Vvr={screenshotFiltering:"native",platform:"linux"}`, `vV={screenshotFiltering:"none",platform:"linux",hitTest:"none"}`), never by the live executor's capabilities, and both the `computer-use` session server and the Cowork chat's `remote-devices` `computer_*` tools go through it. On X11 the preset was the "native" one, so the model read upstream's `linux:` screenshot text ("composed from the granted apps' windows only ... blank") and the 13f text never resolved. Sub-patch **2b** forces the X11 arm to `{screenshotFiltering:"none",platform:"linux"}` (no `hitTest`, so the input gate keeps the "frontmost" arm that 13a blanks). The `request_access` prefix is keyed by `[t.platform]` and has its own `linux:` entry, so 13b's darwin literal is inert on Linux; its live part is **13b.linux**, which wraps the `linux:` key's Wayland sentence in `globalThis.__cuKwinMode||process.env.XDG_SESSION_TYPE==="wayland"` and gives X11 a whole-display sentence. The remote-devices path bypasses `handleToolCall` (Patch 6), so grants there follow upstream's `resolve_access`/`request_access` consent flow (claude.ai's `requiresUserInteraction` card) and the `allowlist_empty` refusal is untouched. Harness: `scripts/tests/linux/test-cu-x11-descriptions.mjs`.

**Shared suffix (`Lf`):** Most action tools append: *"The frontmost application must be in the session allowlist at the time of this call, or this tool returns an error and does nothing."* - on Linux this is set to empty string (sub-patch 13a) since the allowlist is bypassed.

| Tool | Upstream description (verbatim, v1.569.0) |
|------|-------------|
| `request_access` | **Platform-dependent prefix:** macOS: *"This computer is running macOS. The file manager is 'Finder'."* / Windows: *"This computer is running Windows. The file manager is 'File Explorer' (not Finder). Elevated processes - Task Manager, UAC prompts, installers running as administrator - cannot be controlled even when granted: Windows UIPI blocks input from lower-integrity processes. If one appears, ask the user to handle it manually."* / **Linux (patched):** *"This computer is running Linux. On Linux, ALL applications are automatically accessible at full tier without explicit permission grants. You do NOT need to call request_access before using other tools. If called, it returns synthetic grant confirmations. The file manager depends on the desktop environment (e.g. Nautilus on GNOME, Dolphin on KDE, Thunar on XFCE)."* **Suffix (all platforms):** *"Request user permission to control a set of applications for this session. Must be called before any other tool in this server. The user sees a single dialog listing all requested apps and either allows the whole set or denies it. Call this again mid-session to add more apps; previously granted apps remain granted. Returns the granted apps, denied apps, and screenshot filtering capability."* |
| `screenshot` | **Platform-dependent (via `screenshotFiltering`):** native: *"Take a screenshot of the primary display. Applications not in the session allowlist are excluded at the compositor level - only granted apps and the desktop are visible."* / mask: *"...masked with a solid rectangle - their content is hidden from you, but the rectangle's position shows where the window is."* / none (**Linux**): *"Take a screenshot of the primary display. All open windows are visible."* (patched; upstream adds *"...Input actions targeting apps not in the session allowlist are rejected."*) **Suffix:** *"Returns an error if the allowlist is empty. The returned image is what subsequent click coordinates are relative to."* (on Linux, patched to remove allowlist-empty error) |
| `left_click` | *"Left-click at the given coordinates. `${Lf}`"* |
| `right_click` | *"Right-click at the given coordinates. Opens a context menu in most applications. `${Lf}`"* |
| `double_click` | *"Double-click at the given coordinates. Selects a word in most text editors. `${Lf}`"* |
| `triple_click` | *"Triple-click at the given coordinates. Selects a line in most text editors. `${Lf}`"* |
| `middle_click` | *"Middle-click (scroll-wheel click) at the given coordinates. `${Lf}`"* |
| `type` | *"Type text into whatever currently has keyboard focus. `${Lf}` Newlines are supported. For keyboard shortcuts use `key` instead."* |
| `key` | *"Press a key or key combination (e.g. 'return', 'escape', 'cmd+a', 'ctrl+shift+tab'). `${Lf}` System-level combos (quit app, switch app, lock screen) require the `systemKeyCombos` grant - without it they return an error. All other combos work."* |
| `scroll` | *"Scroll at the given coordinates. `${Lf}`"* |
| `left_click_drag` | *"Press, move to target, and release. `${Lf}`"* |
| `mouse_move` | *"Move the mouse cursor without clicking. Useful for triggering hover states. `${Lf}`"* |
| `hold_key` | *"Press and hold a key or key combination for the specified duration, then release. `${Lf}` System-level combos require the `systemKeyCombos` grant."* |
| `left_mouse_down` | *"Press the left mouse button at the current cursor position and leave it held. `${Lf}` Use mouse_move first to position the cursor. Call left_mouse_up to release. Errors if the button is already held."* |
| `left_mouse_up` | *"Release the left mouse button at the current cursor position. `${Lf}` Pairs with left_mouse_down. Safe to call even if the button is not currently held."* |
| `cursor_position` | *"Get the current mouse cursor position. Returns image-pixel coordinates relative to the most recent screenshot, or logical points if no screenshot has been taken."* |
| `wait` | *"Wait for a specified duration."* |
| `zoom` | *"Take a higher-resolution screenshot of a specific region of the last full-screen screenshot. Use this liberally to inspect small text, button labels, or fine UI details that are hard to read in the downsampled full-screen image. IMPORTANT: Coordinates in subsequent click calls always refer to the full-screen screenshot, never the zoomed image. This tool is read-only for inspecting detail."* |
| `open_application` | *"Bring an application to the front, launching it if necessary. The target application must already be in the session allowlist - call request_access first."* - **Linux (patched):** *"Bring an application to the front, launching it if necessary. On Linux, all applications are directly accessible."* |
| `list_granted_applications` | *"List the applications currently in the session allowlist, plus the active grant flags and coordinate mode. No side effects."* |
| `read_clipboard` | *"Read the current clipboard contents as text. Requires the `clipboardRead` grant."* |
| `write_clipboard` | *"Write text to the clipboard. Requires the `clipboardWrite` grant."* |
| `switch_display` | *"Switch which monitor subsequent screenshots capture. Use this when the application you need is on a different monitor than the one shown. The screenshot tool tells you which monitor it captured and lists other attached monitors by name - pass one of those names here. After switching, call screenshot to see the new monitor. Pass 'auto' to return to automatic monitor selection."* |
| `computer_batch` | *"Execute a sequence of actions in ONE tool call. Each individual tool call requires a model→API round trip (seconds); batching a predictable sequence eliminates all but one. Use this whenever you can predict the outcome of several actions ahead - e.g. click a field, type into it, press Return. Actions execute sequentially and stop on the first error. `${Lf}` The frontmost check runs before EACH action inside the batch - if an action opens a non-allowed app, the next action's gate fires and the batch stops there. Mid-batch screenshot actions are allowed for inspection but coordinates in subsequent clicks always refer to the PRE-BATCH full-screen screenshot."* |
| `request_teach_access` | *"Request permission to guide the user through a task step-by-step with on-screen tooltips. Use this INSTEAD OF request_access when the user wants to LEARN how to do something (phrases like 'teach me', 'walk me through', 'show me how', 'help me learn'). On approval the main Claude window hides and a fullscreen tooltip overlay appears. You then call teach_step repeatedly; each call shows one tooltip and waits for the user to click Next. Same app-allowlist semantics as request_access, but no clipboard/system-key flags. Teach mode ends automatically when your turn ends."* |
| `teach_step` | *"Show one guided-tour tooltip and wait for the user to click Next. On Next, execute the actions, take a fresh screenshot, and return both - you do NOT need a separate screenshot call between steps. The returned image shows the state after your actions ran; anchor the next teach_step against it. IMPORTANT - the user only sees the tooltip during teach mode. Put ALL narration in `explanation`. Text you emit outside teach_step calls is NOT visible until teach mode ends. Pack as many actions as possible into each step's `actions` array - the user waits through the whole round trip between clicks, so one step that fills a form beats five steps that fill one field each. Returns {exited:true} if the user clicks Exit - do not call teach_step again after that. Take an initial screenshot before your FIRST teach_step to anchor it."* |
| `teach_batch` | *"Queue multiple teach steps in one tool call. Parallels computer_batch: N steps → one model↔API round trip instead of N. Each step still shows a tooltip and waits for the user's Next click, but YOU aren't waiting for a round trip between steps. You can call teach_batch multiple times in one tour - treat each batch as one predictable SEGMENT (typically: all the steps on one page). The returned screenshot shows the state after the batch's final actions; anchor the NEXT teach_batch against it. WITHIN a batch, all anchors and click coordinates refer to the PRE-BATCH screenshot (same invariant as computer_batch) - for steps 2+ in a batch, either omit anchor (centered tooltip) or target elements you know won't have moved. Good pattern: batch 5 tooltips on page A (last step navigates) → read returned screenshot → batch 3 tooltips on page B → done. Returns {exited:true, stepsCompleted:N} if the user clicks Exit - do NOT call again after that; {stepsCompleted, stepFailed, ...} if an action errors mid-batch; otherwise {stepsCompleted, results:[...]} plus a final screenshot. Fall back to individual teach_step calls when you need to react to each intermediate screenshot."* |

#### macOS executor

Uses `createDarwinExecutor()` -> `@ant/claude-swift` native module for screen capture, mouse/keyboard control, app management, and TCC permission grants.

#### Linux executor (`fix_computer_use_linux.nim`)

`fix_computer_use_linux.nim` applies 13 sub-patches + 3 system prompt fixes:

| # | Sub-patch | What it does |
|---|-----------|-------------|
| 1 | Inject `__linuxExecutor` | Linux executor using xdotool/scrot/Electron APIs at `app.on("ready")` |
| 2 | Add "linux" to `BoA` Set | `new Set(["darwin","win32"])` -> `new Set(["darwin","win32","linux"])` - fixes all `QoA()` gates (server push, chicagoEnabled, overlay init) |
| 3 | Patch `createDarwinExecutor` | Return `__linuxExecutor` on Linux instead of throwing |
| 5 | Bypass permission model | Direct tool dispatch on Linux, skip allowlist/tier system |
| 6 | Teach overlay controller | Verify `vee()` gate runs on Linux (handled by Set fix) |
| 7 | Teach overlay mouse polling | Tooltip-bounds polling for Linux (X11 {forward:true} not supported) |
| 8 | Neutralize setIgnoreMouseEvents | Prevent upstream resets from fighting with polling |
| 9 | VM-aware teach transparency | Dark backdrop on VMs, full transparency on native hardware |
| 10 | Force `mVt()` isEnabled on Linux | Bypass GrowthBook `enabled:false` - tools registered for ALL session types (CCD, cowork, dispatch) |
| 11 | Force `rj()` true on Linux | Bypass both GrowthBook `enabled:false` AND `chicagoEnabled` preference - `isDisabled()` returns false, no config entry needed. The Settings toggle is rendered by claude.ai's web UI (server-side, not patchable), so on Linux CU is always enabled |
| 13 | Linux-aware tool descriptions | 7 sub-patches (13a-13g) fix tool descriptions for Linux: (a) `Lf` allowlist gate warning -> empty on Linux, (b) `request_access` says "Linux" not "macOS"/"Finder", (c-d) app identifiers use WM_CLASS not bundle IDs, (e) `open_application` no allowlist needed, (f-g) `screenshot` removes allowlist references. Since 2026-11-04 13a/13b/13b.linux/13e/13f/13g ask `globalThis.__cdbCuConsent.text(key)` first: with "Ask before Computer Use controls an app" on, the texts describe the approval card, full control of approved apps, the input checks of the session (hit test or app in front) and whether screenshots are masked or the whole screen; 15b adds the mode (`cu-ask:<mask\|none>:<hitTest>:<frontmost>`) to the tools/list cache key. Switch off: the texts below |
| 14 | Linux-aware CU system prompt | 3 sub-patches (14a-14c) fix the CU system prompt injected into CCD/cuOnlyMode sessions: (a) "Separate filesystems" -> "Same filesystem" on Linux (no sandbox - CLI and desktop share the same machine), (b) macOS app names "Finder, Photos, System Settings" -> generic "the file manager, image viewer, terminal emulator, system settings" (works across all distros: Arch, Ubuntu, Fedora, NixOS), (c) file manager name "Finder" -> "Files" on Linux |

**Linux tools used:**

| Tool | Package | Purpose |
|------|---------|---------|
| `xdotool` | `xdotool` | Mouse, keyboard, window info |
| `scrot` | `scrot` | Screenshots (with `-a` for per-monitor capture) |
| `import` | `imagemagick` | Fallback screenshots, zoom/crop |
| `wmctrl` | `wmctrl` | Running application detection |
| Electron `clipboard` | built-in | Clipboard read/write |
| Electron `screen` | built-in | Display/monitor enumeration |
| Electron `desktopCapturer` | built-in | Screenshot fallback (last resort) |

**Key differences from macOS:**
- No TCC permissions.
- **Approval (2026-11-04, "Ask before Computer Use controls an app", Settings -> Extra -> Computer Use, key `computerUseAskBeforeControl`, on by default).** In regular executor mode (X11, wlroots, GNOME, background display, fallback) every Code-session call (Code and local Cowork, through our handler) sends `request_access` and `list_granted_applications` through upstream's own `handleToolCall` (a session without `onComputerUsePermissionRequest` gets upstream's "not wired with a permission handler" refusal): the approval card, grants stored on the session (`getCuAllowedApps` / `getCuGrantFlags`), the teach-mode and scheduled-run refusals. Every other tool is checked by `js/cu_consent.js` against those grants with upstream's rules: nothing before a grant; on a session with a hit test (`capabilitiesNow().hitTest==="native"`: X11, X11 background display, sway/Hyprland with geometry) the app under the pointer and the app in front, elsewhere the app in front only where the backend knows it (a failed frontmost read refuses, none focused allows); while `left_mouse_down` holds the button every `mouse_move` is checked like a click and `left_mouse_up` at the cursor (released even when refused); apps match by canonical id only; clipboard read/write and system key combos (upstream's Linux list in every bridge spelling, plus XF86 keys, SysRq, bare Super) need their grant flags; `open_application` and the `app_*` accessibility tools need the app granted. Off: `request_access` returns synthetic grants immediately and nothing is checked in Code sessions, as before. Upstream's own dispatch (cloud Cowork, Dispatch, teach) is not affected by the switch.
- **No app tiers:** approved apps are full level (sub-patch 6b sets upstream's `cuOnlyMode` context flag in regular mode, whatever the switch says, teach mode included), so editors, terminals and browsers can be typed into once approved. Sub-patch 6c lets upstream's sentinel warning (terminals, file managers, settings) classify our `.desktop` ids through their aliases.
- **Screenshots:** with the switch on, the approved ids always go to the executor (`screenshot({allowedBundleIds})`, `zoom(rect, ids, ...)`), which masks (x11-bridge, wlroots-bridge on sway / Hyprland), refuses (doctor failed, mask failed) or, only where the backend definitively cannot mask, captures the whole screen; the result says which (`masked`, `filtering`, `maskGaps`) and an unmasked one carries a note once per session and lock. Upstream's own dispatch passes its allowlist the same way regardless of the switch. KWin mode keeps upstream's dispatch and filtering.

**TCC permission queries:** upstream registers a `ComputerUseTcc` implementation on every platform (real TCC on macOS, a `not-supported` fallback elsewhere), so renderer-side permission queries answer natively on Linux. The former `fix_computer_use_tcc.nim` stub patch was removed 2026-08-12 as upstreamed.

## Linux Notes

- **Claude in Chrome**: Works on Linux via `fix_browser_tools_linux.nim` - runs on upstream's bundled `resources/chrome-native-host` (shipped in the .deb since v1.26832.0); our patch adds Chromium/Brave/Vivaldi/Opera browser discovery, installs NativeMessagingHosts manifests for 6 Linux browsers and adds the DevTools opener. The extension is installed from the Chrome Web Store; upstream has no automatic install on any platform since v2.19675.1. Requires the [Claude in Chrome](https://chromewebstore.google.com/detail/claude-code/fcoeoabgfenejglbffodgkkbkcdhcgfn) extension.
- **Office Add-in**: Removed as MCP server in v1.8555.2 - moved to IPC bridge. Previously platform-gated to macOS/Windows; patched to enable on Linux via `fix_office_addin_linux.nim`.
- **Terminal (`read_terminal`)**: CCD sessions only - `isEnabled` is `sessionType==="ccd"&&!isSSH` (hardcoded, not patchable without changing session semantics). NOT available in Cowork sessions. In Cowork, the model uses `mcp__workspace__bash` instead which runs directly on the host. **No platform gate** - upstream dropped the old `pj` (darwin\|\|win32) check, so it works on Linux natively (the `fix_dispatch_linux` patch that used to flip `pj` is removed). node-pty ships pre-built for Linux in the official `.deb`.
- **Computer Use**: Works on Linux via `fix_computer_use_linux.nim` - uses xdotool/scrot + Electron built-in APIs (clipboard, screen, desktopCapturer) instead of `@ant/claude-swift`. Available in Cowork and Code sessions.
- **Visualize (Imagine)**: No platform gate - follows Anthropic's server rollout on Linux; users can force it via `claude-desktop-bin.jsonc` `growthbookOverrides` (`"3444158716": true`, plus `"3516166472": true` for CCD). Renders SVG/HTML inline in cowork sessions.
- **Radar**: Not yet activatable - server disabled at MCP level, session creation in renderer code. No platform gate. Future feature.
- **MCP Registry / Plugins / Scheduled Tasks**: Cross-platform, work on Linux.
- **Integrated Terminal (node-pty)**: The official `.deb` bundles a pre-built `node-pty` (`pty.node` + `spawn-helper`) for x86_64 and arm64, which the repackage preserves. Enables the integrated terminal panel and `read_terminal` MCP tool on Linux with no source rebuild.
- **Cowork sandbox descriptions**: Upstream system prompts and tool descriptions tell the model it runs in "a lightweight Linux VM (Ubuntu 22)" with "an isolated sandbox". On the official `.deb` this is accurate (Cowork runs in the bundled VM backend), so the old `fix_cowork_sandbox_refs.nim` rewrite was removed in the pivot.

## Operon IPC System (v1.1617.0)

Not an MCP server, but an internal IPC layer introduced in v1.1.8359. In v1.8089.0, Operon references are greatly reduced - the explicit sub-interface registrations appear to have been cleaned up or refactored. Only cache cleanup paths (`operon-skills-cache`, `operon-byoa-skills-cache`, `operon-agents`) and a legacy sidebar mode check remain in the bundle.

Previously (through v1.7196.0), Operon had 120+ endpoints across 33 sub-interfaces:

`OperonAgentConfig`, `OperonAgents`, `OperonAnalytics`, `OperonAnnotations`, `OperonApiKeys`, `OperonArtifactDownloads`, `OperonArtifacts`, `OperonAssembly`, `OperonAttachments`, `OperonBootstrap`, `OperonCloud`, `OperonConversations`, `OperonDesktop`, `OperonEvents`, `OperonExportBundle`, `OperonFolders`, `OperonFrames`, `OperonHostAccess`, `OperonHostAccessProvider`, `OperonImageProvider`, `OperonMcp`, `OperonMcpToolAccessProvider`, `OperonNotes`, `OperonPreferences`, `OperonProjects`, `OperonQuitHandler`, `OperonReplay`, `OperonSDK`, `OperonSecrets`, `OperonServices`, `OperonSessionManager`, `OperonSkills`, `OperonSkillsSync`, `OperonSystem`

Was gated behind GrowthBook flag `1306813456` - currently **unavailable** on all platforms (not enabled server-side). Do NOT force-enable; requires VM infrastructure (Nest).

When active, Operon provided 14 "brain tools" (multi-agent delegation, skills, dashboards, planning), 7 "compute tools" (bash, python, R, artifacts, packages), 1 dynamic tool (`skill`), and 4 internal LLM tools. See [CLAUDE_FEATURE_FLAGS.md - Operon Tool Inventory](CLAUDE_FEATURE_FLAGS.md#operon-tool-inventory-v116170) for the full catalog.

## Version Notes

| Version | Changes |
|---------|---------|
| v1.49585.0 | Registration export `registerInternalMcpServer:()=>A_e` (`index.chunk-EgDgo76G.js`); 155 `index.chunk-*`. **New backend server `ccd_window`** (#25: 4 tools, flag `3076393065`, CCD-only, no platform check) with a new eIPC service `WindowLayout`; **new per-session SDK-type `memory` cloud-memory relay** for cowork sessions (`memory_read`/`memory_list` only, flag `946844604` + first-party + non-HIPAA). Enum array 19 -> 20 (`+ccd_window`), `serverName:` 119 -> 120, flat `mcp__` literals 49 -> 51 unique. M365 server renamed `office365-mcp.mjs` -> `office365-mcp-stdio.mjs` (7,322,713 -> 7,215,327 B, tool inventory unchanged). Electron 42.10.0 -> 44.2.0, agent SDK 0.3.260 -> 0.3.265. |
| v1.46388.2 | Registration export `registerInternalMcpServer:()=>Kge` (`index.chunk-DrnJEXHK.js`); minifier back to double-quoted strings; `index2.chunk-*` family gone (158 `index.chunk-*`). **Two new backend servers: `ccd_pr`** (5 tools, flag `1776348311`) **and `ccd_sidebar`** (9 tools, flag `2365358358`), both `sessionType==="ccd"` with no platform check. **New tools:** `start_session` + `hand_off_to_session` on `ccd_session` (flag `2371478310`), `propose_branch` on `ccd_directory` (setup-tools only), flat `create_scheduled_task`/`update_scheduled_task` literals for `scheduled-tasks`. Known-server enum 16 -> 19. `serverName:` 116 -> 119, `mcp__` literals 63/42 -> 76/49 unique. M365 server byte-identical to v1.40609.0. Agent SDK 0.3.247 -> 0.3.260. |
| v1.40609.0 | Auto-released, no manual audit at the time; reconstructed during the v1.46388.2 audit: no roster change vs v1.37937.0 (`serverName:` 116, enum 16 entries), M365 server grew 7,320,850 -> 7,322,713 B with unchanged tool inventory. |
| v1.12603.0 | Registration function renamed `KqA()`->`iAe()` (verified via `registerInternalMcpServer:iAe`, `function iAe(A,e,t){return YL[A]=t,jVA[A]=e,...}`). Registry `CT`->`YL`, display-label map `TUA`->`jVA`, enumerator `J3()`->`s9()`. **No new or removed internal MCP servers or tools** - backend server-name array still 10 entries, server-UUID map byte-identical to v1.11847.5. **Microsoft 365 bundled server now ships**: `resources/office365-mcp/` (office365-mcp.mjs 6.5 MB + pdf extractor) added inside app.asar; loader existed in v1.11847.5 but bundle was missing. New M365 auth behavior: encrypted `msal-cache.enc` via safeStorage, GovCloud environments (`us-gov-high`, `us-gov-dod`), write scopes withheld on public builds (`MCP_GRANTED_DELEGATED_SCOPES`). New tool on the remote-device (DO bridge, codename "shrimp") tool set: `device_request_folder_access` gated by new flag `2745857735` (existing `device_list_dir`/`device_stage_files`/`device_commit_files`/`device_bash` unchanged). Chrome server instructions now recommend preloading `browser_batch`. Bundle embeds a **second copy of @anthropic-ai/claude-agent-sdk** (0.3.167 alongside 0.3.170) - explains most of the +1.4 MB index.js growth. All 50 patches compatible. |
| v1.11847.5 | Registration function renamed `uqA()`->`KqA()` (verified via `registerInternalMcpServer:KqA`, `function KqA(A,e,t){return CT[A]=t,TUA[A]=e,...}`). Registry `sT`->`CT`, display-label map `cUA`->`TUA`, enumerator `b3()`->`J3()`. **No new or removed MCP servers or tools**; roster identical to v1.8555.2 (22 servers + 4 per-session SDK + dynamic per-artifact). `yL` server-UUID map unchanged (21 entries incl. reserved `ios_simulator`/`android_emulator`/`echo`/`office`). `office-addin` remains an IPC bridge only (not an MCP server). All 48 patches compatible without code changes. |
| v1.11187.4 | Registration function renamed `LYA()`/`uqA()` chain; registry `QN`->`sT`, labels `pkA`->`cUA`, enumerator `k4()`->`b3()`. No new or removed MCP servers or tools. |
| v1.9659.1 | Registration function renamed `KPA()`->`HHA()` (verified via `registerInternalMcpServer:HHA`). mcp-registry const `OEA`->`mlA`. **Server roster and tool sets unchanged**: no new or removed servers, no new or removed built-in tools (apparent count bumps per server are all the extra `yL`-map occurrence, +1 each, not new registrations). **New static `yL` server-UUID map** mapping server names to fixed UUIDs, feeding a new `server_uuid` field into the existing internal-tool telemetry (`server_type:"internal"`, `tool_name`, `is_error`, `duration_ms`); in v1.9255.2 these UUIDs were scattered single constants. Three reserved/inactive labels in `yL` with no server implementation yet: `ios_simulator` and `android_emulator` (both new, precursors for future iOS-simulator / Android-emulator MCP servers), plus `echo`. `office` stays in the map but remains an IPC bridge (not an MCP server) since v1.8555.2. Cowork protocol (`control_request`/`control_response` event-stream proxy) unchanged: claude-cowork-service not affected. All 47 patches compatible without code changes. |
| v1.9255.2 | Registration function renamed `LYA()`->`KPA()` (not documented at the time; reconstructed during the v1.9659.1 audit). Webpack re-minify point release on top of v1.9255.0; no new or removed MCP servers or tools vs v1.8555.2. |
| v1.8555.2 | Registration function renamed `lrA()`->`LYA()`. Registry `I_`->`QN`, labels `FSA`->`pkA`, enumerator `h1()`->`k4()`. Backend server array `Xxi`->`Osr` (10->11 entries). **New MCP server: `Window Halo`** (macOS only, hardcoded disabled; `halo_attach`, `halo_detach` tools via `@ant/claude-swift`). **Office-addin removed as MCP server** - no longer registered via `LYA()`, tools `office_addin_run`/`office_addin_task` gone, functionality moved to IPC bridge (`focusOfficeDocument`, `focusBrowserTab`, etc.). **New tools on existing servers:** `list_connectors` (mcp-registry), `list_plugins` (plugins), `suggest_skills` (skills), `list_artifacts` and `read_widget_context` (cowork). |
| v1.8089.0 | Registration function `lrA()` unchanged. Platform gate renamed `OiA`->`pj` (`Lr\|\|Io`). Computer-use Set `BoA`->`NcA`. **No new MCP servers**, no removed servers. Visualize now also enabled for CCD sessions (flag `2204227020`). **Office-addin platform gate removed upstream** - tools refactored from 5 to 2 (`office_addin_run`, `office_addin_task`); architecture changed to listener/dispatcher. Variable renames: terminal `Egi`->`gCr`, Claude Preview `lNe`->`ToA`, skills `k1r`->`I6e`, scheduled-tasks `qBe`->`iJA`. All patches compatible. |
| v1.7196.0 | Registration function reverted `BrA()`->`lrA()`. Labels `xSA`->`FSA`. Registry storage `I_` unchanged. Enumerator `pq()`->`h1()`. Computer-use Set `QoA`->`BoA`. Platform gate combo `OiA` unchanged (`or\|\|fn`). **No new MCP servers**, no removed servers, no new tools. All patches compatible (3 refreshed by @boommasterxd). |
| v1.6608.2 | Registration function renamed `BrA()` (was `lrA()`). Registry storage `MG`->`I_`, labels `VqA`->`xSA`, enumerator `Y7()`->`pq()`. **No new MCP servers** - Framebuffer, ccd_directory, ccd_session_mgmt already present in v1.6608.0; now documented as standalone entries (#19-#21). All patches compatible. |
| v1.6608.0 | Registration function renamed `lrA()` (was `qwA()`). No new MCP servers, no removed servers - same 10 in Xxi array (mcp-registry, plugins, skills, cowork-onboarding, radar, "Claude Preview", dev-debug, ccd_session_mgmt, ccd_directory, ccd_session) plus renderer-facing ("Claude in Chrome", terminal, visualize). No new tools. Webpack re-minify only. All patches compatible. |
| v1.6259.1 | Registration function still `qwA()`, unchanged. Computer-use Set variable `rwA`->`qDA`. Platform gate `bfA`->`BwA` (darwin\|\|win32). **New MCP server: `skills`** (list_skills, search_skills). **New Chrome tools:** `browser_batch`, `list_connected_browsers`, `select_browser`. **Removed Chrome tool:** `update_plan`. New tools: `mark_chapter` (ccd_session), `retire_card` (radar), `propose_skills` (cowork). New Operon tools (NOT MCP): `copy_file_user_to_claude`, `delete_host_files`, `select_relevant_inputs`. Chrome tool count 20->22, office-addin unchanged (5). All patches compatible. |
| v1.5354.0 | Registration function renamed `qwA()` (was `gpA()`). Registry storage `RL`->`MG`, labels `VJA`->`VqA`, enumerator `v7()`->`Y7()`. No new MCP servers, no new tools - same 17 servers (3 renderer-facing + 14 backend). Three patches fixed: `fix_window_bounds` (profile title hook insertion reordering), `fix_dispatch_linux` (gate variable position change), `fix_dispatch_outputs_dir` (new `Tc()` path wrapper in `openPath`). All 44 patches compatible. |
| v1.3561.0 | Registration function renamed `gpA()` (was `DfA()`). Platform gate variables `WhA`->`bfA` (darwin\|\|win32), `en` unchanged (darwin), `ws`->`ys` (win32). Computer-use Set `ele`->`rwA`, checker `Jne()`->`nBA()`. No new MCP servers, no new tools - same 17 servers (3 renderer-facing + 14 backend). Webpack re-minify only. All patches compatible. |
| v1.3109.0 | Registration function renamed `DfA()` (was `kce()`). Platform gate variables `UMe`->`WhA` (darwin\|\|win32), `hi`->`en` (darwin), `xce`->`ws` (win32). No new MCP servers, no new tools - same 17 servers (3 renderer-facing + 14 backend). Webpack re-minify only. All patches compatible. |
| v1.3036.0 | Registration function renamed `kce()` (was `ooe()`). Platform gate variable `r6e`->`UMe`, win32 `vs`->`xce`. No new MCP servers, no new tools - same 17 servers. Variable renames only. All patches compatible. |
| v1.2773.0 | Registration function renamed `ooe()` (was `One()`). Computer-use Set variable `ese`->`ele` with `Jne()` checker (was `Lte()`). Platform gate variable `c3e`->`r6e`. `floatingAtoll` now always supported unconditionally (was preference-gated). No new MCP servers, no new tools. Same 17 servers. Variable renames only. All patches compatible. |
| v1.2.234 | Registration function renamed `One()` (was `Are()`). **Terminal server now natively supports Linux** - `LRe = isDarwin \|\| isWin32 \|\| isLinux`, `fix_read_terminal_linux.py` patch removed. Computer-use platform gate changed to Set-based (`ese = new Set(["darwin","win32"])`) with `vee()` function. No new MCP servers or tools. Variable renames only. |
| v1.1.9669 | Registration function renamed `Are()` (was `Pee()`). **New `computerUse` feature flag** in static registry (`jun()`, darwin-only) - computer use now gated by both MCP server registration AND feature flag. No new MCP servers or tools. `chillingSlothFeat` darwin gate re-introduced (was removed in v1.1.9134). Remote orchestrator (`4201169164`) removed from GrowthBook. Same 3 renderer-facing servers (Chrome, mcp-registry, office-addin) and same backend servers. Variable renames only. |
| v1.1.9493 | Metadata-only re-release of v1.1.9310. JS bundles identical - no new MCP servers, tools, or IPC changes. Async feature merger restructured (`Promise.all` pattern). |
| v1.1.9134 | **New MCP server: `ccd_session`** (`spawn_task` tool for parallel session spawning). **5 new computer-use tools** (`switch_display`, `computer_batch`, `request_teach_access`, `teach_step`, `teach_batch` - 22->27 total). Registration function renamed `IM()`->`Pee()`. Operon expanded from 18->28 sub-interfaces. Computer-use constant renamed `zxt`->`p6t`. |
| v1.1348.0 | **3 new cowork tools:** `create_artifact`, `update_artifact` (flag `2940196192`), `save_skill` (conditional). Terminal server regressed to `z5e` (darwin\|\|win32) - Linux support maintained via `fix_dispatch_linux.py` `z5e` patch. New `Buddy` BLE device pairing IPC. Operon 31->33 sub-interfaces (`OperonDesktop`, `OperonMcpToolAccessProvider`). No new MCP servers. All 34 patches applied cleanly. |
| v1.1617.0 | **New MCP server: `radar`** (disabled, `record_card` tool). Platform gate variable renamed `z5e`->`g5e`. Computer-use Set variable `Hae` with `Lte()` checker. Registration function still `One()`. New renderer windows (`buddy_window/`, `find_in_page/`). New deps: `node-pty`, `ws`. No new tools on existing servers. All 35 patches applied cleanly. |
| v1.1062.0 | Registration function renamed to `One()`. **New: `update_plan` Chrome tool** (20 total Chrome tools). **New: `read_me` widget MCP tool** in Visualize server. Scheduled Tasks server name constant `qBe="scheduled-tasks"` (hyphenated). `cowork-artifact-<id>` dynamic per-artifact servers. `web_search` Anthropic API built-in tool (`web_search_20250305`) gated by `enable_web_search`. Operon expanded to 31 sub-interfaces (3 new: `OperonExportBundle`, `OperonReplay`, `OperonSDK`). Operon tool inventory: 14 brain tools, 7 compute tools, 1 dynamic (`skill`), 4 internal LLM tools. Dashboard tools `render_dashboard`/`patch_dashboard` disabled pending sandbox hardening. |
| v1.1.8359 | Visualize server factory renamed to `p3n()` via `getImagineServerDef` (same interface). Operon IPC system added (not MCP). No new MCP servers - all 14 unchanged. |
