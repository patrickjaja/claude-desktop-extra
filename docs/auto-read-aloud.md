# Read replies aloud

Opt-in Community feature: Settings -> Extra -> Community -> Chat -> **Read replies aloud** (off by default). The switch applies at once in open pages, without a restart. Each reply that finishes normally is read aloud once, with Anthropic's own **Read aloud**: the app presses that button for you. Issue [#351](https://github.com/patrickjaja/claude-desktop-extra/issues/351).

Patch: [`add_feature_auto_read_aloud.nim`](../patches/community/add_feature_auto_read_aloud.nim). Anchors: [baseline/AUTO_READ_ANCHORS.md](../baseline/AUTO_READ_ANCHORS.md).

## Behavior

- **Where:** Chat and Code. Cowork replies are not read in this version.
- **When:** only a reply that was seen being written and then ended normally. In Code that is the end of the whole turn, not each message between tool runs. A reply that is still being written when you reload the page is read when it finishes.
- **Never on reading back:** opening a chat, switching chats or reloading a finished chat reads nothing.
- **One at a time:** a new reply replaces one that is still being read, also one you started by hand.
- **Window in the background:** you do not have to look at the window for a reply to be read.
- **Scrolled up:** a reply is also read when you have scrolled far away from it.
- **Two windows on the same chat:** only one of them is meant to read.
- **Voice and speed:** whatever Anthropic's Read aloud uses for your account. Every reply read counts against Anthropic's Read aloud limit.

## When it stays silent

- you stopped the reply (in Code also with `Escape` in the message box, even when that `Escape` only closed a menu),
- the reply failed, was refused or was cut off at a length limit,
- a voice call is active, or dictation is running,
- Read aloud for that reply is already playing or paused,
- the chat or session was not on screen when the reply ended, for example because you had opened another chat or the Code tab. It is not read later either. Another window in front does not matter,
- the page does not say for certain how the reply ended. Nothing is guessed.

When claude.ai reports that its Read aloud limit is reached, automatic reading is meant to pause with one notice. Switch it off and on again, or reload the page, to try again.

## Turning it on and off by key

The [Custom Shortcuts](custom-shortcuts.md) action **Read replies aloud on/off** (`--trigger-shortcut auto-read-aloud`) flips the switch and shows which it is now. It needs **Custom shortcuts** to be on and has no key until you set one.

## Limits

- **Cowork** is not read in this version.
- **Code in another interface language than English:** whether Read aloud is already playing is read from the button's internal state. If an update of claude.ai changes that, replies in Code can stay unread.
- **Code needs the pane's status:** a stopped turn looks like a finished one except for that status. If an update of claude.ai moves it, replies in Code stay unread (`timeout:announcer-unknown` in the log).
- **Pop-out windows** are not covered.
- **Third-party inference (3P)** and a signed-out app: nothing happens. Read aloud is a claude.ai service.

## Not yet tested in a live session

- a voice call,
- Anthropic's Read aloud limit notice and the pause,
- two windows on the same chat,
- Cowork,
- a stop made on another device,
- the Code tab with an interface language other than English,
- an older-style chat (every chat tried was the current style).

## Switch off

Claude Desktop behaves as Anthropic ships it: nothing is pressed for you, and the **Read aloud** button under a reply works as before.

## Config

`claude-desktop-extra.json` (written by the switch and the key) or `claude-desktop-extra.jsonc` (wins; the row then says **Set in your overrides file** and neither the switch nor the key can change it), in the profile's folder:

```jsonc
{ "autoReadAloud": true }
```

Off is the absence of the key. **Reset this page** on the Community page removes it from both files.

A change made in the file by hand takes effect when the page is loaded again, for example after a restart.

## Troubleshooting

`[cdb-auto-read] <reason>: ...` says why a reply was not read, once per page and reason. What happens in normal use (the start, a reply you stopped, a voice call, the limit) is in `claude-patches.log` only; something that was not as expected is also in `claude.ai-web.log`. No chat text is logged.

| Key | Meaning |
|---|---|
| `start` | The feature runs in this page. If the line is missing, check the switch and the `[chat-kit]` lines in `claude-patches.log` |
| `user-stopped`, `stop-pressed`, `escape-pressed`, `voice-call`, `dictation`, `left-view`, `already-playing` | Silent for the reason named |
| `end:...`, `stop-reason:...`, `status:incomplete` | The reply did not end normally, for example `end:error` |
| `out-of-sight` | The reply left the page before it ended |
| `timeout:...`, `unknown-...` | Something needed to decide could not be read from the page. If it happens to every reply, claude.ai has probably changed |
| `press-...`, `no-playback` | The Read aloud button could not be pressed, or did not start |
| `no-reply-found` | The page has replies, but the feature cannot find them any more. claude.ai has changed; nothing is read |
| `limit` | Anthropic's Read aloud limit |
| `cowork-not-measured` | A Cowork page is open |
| `locks` | The browser lock between windows is not available, so two windows on one chat can both read a reply |
| `error` | Looking at the page failed; replies waiting at that moment are not read |
