# Export a chat

Opt-in Community feature: Settings -> Extra -> Community -> Chat -> **Export a chat** (off by default). The switch applies at once in open pages, without a restart. It saves the open chat as a Markdown, HTML or JSON file. It only reads the chat: nothing is changed on your account.

Patch: [`add_feature_chat_export.nim`](../patches/community/add_feature_chat_export.nim). Anchors: [baseline/CHAT_EXPORT_ANCHORS.md](../baseline/CHAT_EXPORT_ANCHORS.md).

## Starting an export

- **Title menu:** open the chat's title menu and choose **Export chat**. The entry carries the small rainbow Extra mark.
- **Key:** the [Custom Shortcuts](custom-shortcuts.md) action **Export chat** (`--trigger-shortcut export-chat`) opens the same dialog. It needs **Custom shortcuts** to be on and has no key until you set one.

In the dialog choose the format and the options, then **Export**. Your system's "Save as" dialog opens with a name made of the chat title and the date. The app is not told whether you saved or cancelled there, so the notice says "Chat ready to save" either way. Your last choice is remembered in the claude.ai page; **Reset this page** on the Community page does not clear that.

## Formats

| Format | What you get |
|---|---|
| **Markdown** | Headings per message with sender and time; message text as written |
| **HTML** | One self-contained page in light and dark, with no scripts and nothing loaded from the internet. Thinking, tool calls and attachment text are folded |
| **JSON** | The chat data as claude.ai sends it, plus a small `export` block |

Markdown and HTML mark stopped and cut-off replies, list sources, and include artifacts (every version in the exported messages). A file Claude wrote in the chat with a file tool (`Write`, `Edit`, `create_file`, `str_replace`) is included with its text at its place, like an artifact. Where its text cannot be shown, the entry says why, for example because the earlier content is not in the chat or the chat data has no result for the call, and with tool calls left out it points to **Include tool calls**. A tool of the same name that may not be Claude's own (one from a connector) is treated as an ordinary tool call. A file made by a shell command is not included, and a change a shell command makes to a file is not seen.

Pasted text and attachments appear with the text claude.ai holds for them; uploaded files and images appear by name only, their content is not in the export.

## Options

- **All versions of edited and regenerated messages:** off, the file holds only the current version of the conversation. On, it holds every branch, and Markdown and HTML number the messages and say which version each one is.
- **Include thinking** and **Include tool calls:** off by default, for Markdown and HTML. JSON always includes both.

If something could not be exported completely, the dialog lists it under **Notes** after the export. If a reply is still being written, the file holds what claude.ai had at that moment and a note says so.

## When nothing is exported

- no chat is open (a new, empty chat or another page),
- two chats are open side by side and the shortcut cannot tell which one you mean: use the title menu of the one you want,
- the page does not say for certain which chat is meant (there is then no menu entry, and the shortcut asks you to open the chat again),
- the chat belongs to another organization than the one in use, for example after a switch in another window: switch back or reload the page,
- claude.ai does not send the chat: not signed in, too large to send in one piece, not found, or no connection. The dialog says which.

## Limits

- **Chats only**, chats in projects included. Code and Cowork sessions are not covered, nor are whole projects, bulk export or import.
- **Pop-out windows** are not covered.
- **Third-party inference (3P):** nothing is added.
- **Menu letters:** no letter jumps to **Export chat**; arrow keys, Home, End and the pointer do. While the keyboard focus is on it, the first letter of the entry you came from does not go back to it (after an arrow step from **Share**, `S` does not jump to **Share**). The other shortcut letters of the menu work.
- **Markdown** keeps raw HTML from a message as it is. A viewer that renders HTML can hide text after an unclosed tag or comment.

## Not yet tested in a live session

- two chats side by side,
- the text of files Claude wrote, under the final rule (checked against recorded chat data only),
- a chat with a pasted text or an attachment,
- a very long chat, and one too large for claude.ai to send,
- a chat of another organization,
- an older-style chat.

## Switch off

The entry and the dialog are removed from open windows. The title menu is Anthropic's own again.

## Config

`claude-desktop-extra.json` (written by the switch) or `claude-desktop-extra.jsonc` (wins; the row then says **Set in your overrides file** and the switch cannot change it), in the profile's folder:

```jsonc
{ "chatExport": true }
```

Off is the absence of the key. **Reset this page** on the Community page removes it from both files.

A change made in the file by hand takes effect when the page is loaded again, for example after a restart.

## Troubleshooting

`claude.ai-web.log` (and `claude-patches.log`) has `[cdb-chat-export] <key>: ...` once per page and key. Chat content and titles are not logged.

| Key | Meaning |
|---|---|
| `trigger`, `menu`, `items` | The title button or its menu was not found as expected; no entry. The shortcut can still open the dialog |
| `pane` | The page does not say for certain which chat the menu belongs to |
| `export` | An export failed, with the reason or the format |
| `dialog`, `error` | The dialog or the entry could not be drawn |

Main-process lines are `[chat-export]` and `[chat-kit]` in `claude-patches.log`.
