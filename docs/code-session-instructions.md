# Code session instructions

Add your own text to the system prompt of every new Code session, the way the CLI's `--append-system-prompt` does. Use it for standing rules you want in every session of a profile: a language to answer in, a test command to run before calling a change done, a tone.

## Setup

Open **Settings -> Extra -> Community Features**, find **Code session instructions** under **Code**, type the text and click **Save instructions**. The next new Code session gets it. Clear the text and save to turn it off.

It is off by default: with no text, sessions are exactly what Anthropic ships.

## Where the text goes

The app builds each Code session's system prompt from Anthropic's Claude Code prompt plus the app's own additions, then appends your organization's instructions when it has any. Your text goes between the two:

1. Anthropic's Claude Code system prompt
2. The app's own additions (tools, side sessions, ...)
3. **Your Code session instructions**
4. Your organization's instructions, if your admin set any

Nothing of Anthropic's prompt is replaced or edited. The text travels through the same session option the app uses for organization instructions.

## Good to know

- The text is read when a session starts. A saved change reaches the next new session, not the ones already open.
- Side chats build their own prompt and do not get it.
- At most 50000 characters by default. See [Configuration file](#configuration-file) to change the limit.
- `CLAUDE.md` files are still read as usual. Use them for per-project rules; use this setting for rules that should follow you into every project of this profile.
- Each [profile](profiles.md) has its own text.
- `claude-patches.log` gets one `[ExtraSettings] Code session instructions: N characters added to the session's system prompt` line per session. The text itself is never logged.

## Configuration file

The editor saves to `codeSessionInstructions` in `claude-desktop-extra.json` in the profile directory. The same key in the hand-edited `claude-desktop-extra.jsonc` wins and locks the editor:

```jsonc
"codeSessionInstructions": "Answer in Portuguese. Run the tests before you say a change works."
```

A value that is not text, or is longer than the limit, adds nothing and shows a warning on the row.

The limit is there so a huge paste or a broken hand edit cannot inflate every session. `codeSessionInstructionsMaxChars` changes it, in either file (the `.jsonc` wins), to any whole number from 1000 to 500000:

```jsonc
"codeSessionInstructionsMaxChars": 100000
```

An invalid value keeps the default of 50000 and shows a warning on the row. Keep in mind the whole text is sent with every new session: 50000 characters is roughly 12k tokens.

## Credits

The idea comes from [tweakcc](https://github.com/Piebald-AI/tweakcc)'s system prompt customization for the Claude Code CLI. tweakcc rewrites the CLI's own prompt text; this setting only appends, so it keeps working when Anthropic changes the prompt.

Patch: [`add_feature_code_session_instructions.nim`](../patches/community/add_feature_code_session_instructions.nim).
