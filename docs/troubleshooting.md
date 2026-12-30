# Troubleshooting

Logs, bug reports, common fixes and known limitations. For the short version, see [Troubleshooting in the README](../README.md#troubleshooting).

## Reporting a bug

Attach these two to the issue:

```bash
claude-desktop --diagnose
cat ~/.config/Claude/logs/claude-patches.log
```

In 3P mode the log is under `~/.config/Claude-3p/logs/`, for a named profile under `~/.config/Claude-<profile>/logs/` (3P: `~/.config/Claude-<profile>-3p/logs/`).

`--diagnose` prints the session type, shared libraries the app cannot load, portal and hotkey state, a **Host capabilities** section (each host tool the app runs, whether it is found, and what stops working without it), a **Quick write** section (who provides it, and in the `Quick write microphone` line whether the PulseAudio client library and a sound service are there), a **Cloud Cowork device key** section (TPM access, the opt-in rule and the last remote-device connect), a **Local Cowork VM** section (the app's own probe: QEMU, firmware, virtiofsd, `/dev/kvm`, `/dev/vhost-vsock`), a **Computer Use** section (package version, a run check of every bundled bridge with its screenshot filter, and on KDE Wayland the KWin 6.6 check plus a portal-free self-test; window titles are never printed) and a closing **Problems found** list. It does not start KWallet on desktops that do not use it (outside KDE, with no running kwalletd and no KWallet password store requested, the credential store line says it was not asked). Together with `claude-patches.log` this makes most reports diagnosable without follow-up questions.

## Logs

Runtime logs are in `~/.config/Claude/logs/` (`main.log`, `claude.ai-web.log`, `mcp.log`). While 3P mode is active (an `inferenceProvider` configured through the Deployment panel, `--3p`, or `/etc/claude-desktop/managed-settings.json`), logs and state are under `~/.config/Claude-3p/` instead; named profiles use `~/.config/Claude-<profile>/` (3P: `~/.config/Claude-<profile>-3p/`).

```bash
# Tail logs in real-time
tail -f ~/.config/Claude/logs/main.log

# Search for errors across all logs
grep -ri 'error\|exception\|fatal' ~/.config/Claude/logs/

# Launch with DevTools + full logging
CLAUDE_DEV_TOOLS=detach ELECTRON_ENABLE_LOGGING=1 claude-desktop 2>&1 | tee /tmp/claude-debug.log
```

**Clear stale Cowork sessions** (stuck "setting up workspace", or the model replaying old errors):

```bash
rm -rf ~/.config/Claude/local-agent-mode-sessions/
```

Computer Use emits `[claude-cu] diagnostics:` lines (detected session, available/missing tools, screenshot cascade) into `claude-patches.log`, and on stderr when launched from a terminal. The official build discards plain `console.log` output, so running from a terminal alone shows only Chromium noise - share the log file.

## App exits after a few seconds on native Wayland

On some systems (Nobara 43/KDE with AMD RDNA3, Fedora 44/GNOME with Intel Xe, both on kernel 7.0.x and Mesa 26.1 - [#180](https://github.com/patrickjaja/claude-desktop-extra/issues/180)) the GPU process repeatedly fails to launch under native Wayland and the app terminates itself:

```text
GPU process launch failed: error_code=1002
GPU process isn't usable. Goodbye.
```

The bug is upstream (Electron/Chromium) and intermittent. Try the mildest fix first and keep the first one that stays running:

```bash
CLAUDE_GPU_BACKEND=angle-gl claude-desktop                   # ANGLE OpenGL, keeps GPU acceleration
CLAUDE_DISABLE_GPU=1 claude-desktop                          # GPU compositing off
CLAUDE_DISABLE_GPU=full claude-desktop                       # GPU fully off
CLAUDE_USE_XWAYLAND=1 CLAUDE_DISABLE_GPU=full claude-desktop # + XWayland (confirmed working in #180)
```

**Persist it** (covers menu, autostart and `claude://` links; survives package updates):

```bash
cp /usr/share/applications/com.anthropic.Claude.desktop ~/.local/share/applications/
sed -i 's|^Exec=claude-desktop|Exec=env CLAUDE_USE_XWAYLAND=1 CLAUDE_DISABLE_GPU=full claude-desktop|' \
  ~/.local/share/applications/com.anthropic.Claude.desktop
```

Swap in whichever variables worked for you. Delete the file to return to defaults. All variables: [environment-variables.md](environment-variables.md).

## Main window goes blank and Ctrl+R does nothing

The main view's renderer exited and nothing is left to receive the reload key. The app reloads the view on its own when the renderer crashed (`reason: 'crashed'`) and, since [#287](https://github.com/patrickjaja/claude-desktop-extra/issues/287), when it exited cleanly without the app asking for it (`reason: 'clean-exit', exitCode: 0` - seen on niri Wayland with many Code sessions open). Check that it did:

```bash
grep -h "render process gone\|cdb-renderer" ~/.config/Claude/logs/main.log ~/.config/Claude/logs/claude-patches.log | tail
```

`[cdb-renderer] ... handing it to the reload path` followed by `Main webview render process gone` means the view was reloaded. `leaving it suppressed` names the reason: the app was quitting, or the view had already exited cleanly three times in ten minutes - a renderer that keeps exiting is left alone, as upstream does, and a restart is needed. Code sessions are not part of the main view and continue across its reload, as they do after a crash. If this hits you regularly, attach those lines to the issue.

## Global shortcut not working on KDE Plasma

Electron registers shortcuts via `kglobalaccel`. Stale entries from crashed or killed sessions block new registrations silently.

List registered Electron shortcuts:

```bash
gdbus call --session --dest org.kde.kglobalaccel \
  --object-path /component/electron \
  --method org.kde.kglobalaccel.Component.allShortcutInfos
```

Remove a stale one (`<action-id>` is the first field of the list output, e.g. `5DB35CB47F569991B62AF33B8F5CA3A0-Ctrl+Alt+Space`):

```bash
gdbus call --session --dest org.kde.kglobalaccel \
  --object-path /kglobalaccel \
  --method org.kde.KGlobalAccel.unregister \
  'electron' '<action-id>'
```

Remove all stale Electron shortcuts at once:

```bash
gdbus call --session --dest org.kde.kglobalaccel \
  --object-path /component/electron \
  --method org.kde.kglobalaccel.Component.allShortcutInfos 2>/dev/null \
| grep -oP "'[A-F0-9]+-[^']+'" | tr -d "'" | while read id; do
  gdbus call --session --dest org.kde.kglobalaccel \
    --object-path /kglobalaccel \
    --method org.kde.KGlobalAccel.unregister 'electron' "$id"
done
```

Then restart Claude Desktop; the portal prompts to approve the shortcut again. Hotkey setup for other desktops: [quick-entry.md](quick-entry.md).

## Quick Entry hotkey dead after a restart on Plasma 6.7.4+

Symptom: the first launch asks "Claude wants to register the following shortcut", the hotkey works, and after any restart it does nothing, while System Settings -> Shortcuts still lists it under Claude.

Cause: the bundled Electron registers the hotkey through the GlobalShortcuts portal and only binds a shortcut it does not find stored; since xdg-desktop-portal-kde 6.7.4 a stored shortcut stays inactive until the app binds it again. A bundled patch (`fix_quick_entry_kde_portal_rebind`) opens a second portal session on every launch and re-binds the stored shortcut, which Plasma accepts without a dialog. The portal's own view is on the bus:

```bash
dbus-monitor --session "interface='org.freedesktop.portal.GlobalShortcuts'"
```

A working launch shows `BindShortcuts` after `ListShortcuts`, and `Activated` on every press. `~/.config/Claude/logs/claude-patches.log` logs `[quick-entry] kde-rebind: armed 1 stored shortcut(s) for this session: Ctrl+Alt+Space` once the binding is in place, or the reason the patch stays inactive. `CDB_KDE_GS_REBIND=0` turns it off; binding `claude-desktop --toggle` to a key in System Settings -> Shortcuts -> Add New -> Command works without the portal.

A stored shortcut without a key never fires, however often it is re-bound: Plasma keeps a shortcut it was asked about even when the "register the following shortcut" dialog was dismissed, and `~/.config/kglobalshortcutsrc` then holds `...=none,Ctrl+Alt+Space,...` under `[com.anthropic.Claude]`. The log names that case: `armed 1 stored shortcut(s) for this session: <id> (no key assigned - set one in System Settings > Shortcuts > Claude)`. Assign the key there (or remove the Claude entry and restart the app for a new dialog).

## Quick Entry opens but shows no text field or ignores typing

Symptom: the bar opens with only the Claude mark in it, nothing typed appears, Enter closes it without sending, while Ctrl+V followed by Enter does send. Code in transcripts collapses to a text-less pill and code blocks show only their language label, while the surrounding text renders.

Cause: the app's renderers have no system font. claude.ai text renders because it ships its own web fonts, but the Quick Entry window's font, inline code and every fallback glyph need a font from fontconfig, and with none available the text has no size. Electron's Chromium carries its own fontconfig with its own cache format: it reads and writes `*.cache-NN` files in `~/.cache/fontconfig`, keyed by a hash of the font directory path, next to the distro's files of another format. A distrobox or toolbox container, or another Electron build, that shares `$HOME` writes a cache for the same hash with its own directory layout; the app trusts it and finds nothing, while `fc-match` on the host reads the other format and looks healthy. The launcher therefore starts the app with a private font cache: `~/.cache/claude-desktop/fontconfig/fonts.conf`, the distro's `/etc/fonts/fonts.conf` with the shared `<cachedir>` entries replaced by `~/.cache/claude-desktop/fontconfig/cache`. Font directories, `conf.d` and the user's own fontconfig stay as configured; the first start after the upgrade rescans the fonts once. `claude-desktop --diagnose` shows the config and cache the app uses under **Fonts**, together with `FONTCONFIG_FILE`, `FONTCONFIG_PATH`, `FONTCONFIG_SYSROOT` and `fc-match`; an explicit `FONTCONFIG_*` variable is kept (one that points at a missing path is dropped and logged), and `CLAUDE_PRIVATE_FONT_CACHE=0` restores the shared cache. On a build without the private cache, `rm ~/.cache/fontconfig/*.cache-11` after the container ran is the workaround.

Every time Quick Entry is shown, `claude-patches.log` gets one line describing what the window's renderer sees:

```
[quick-entry] shown 606x470 focused=true {"textarea":[536,40],"focused":true,"docFocus":true,"font":"anthropic-sans","color":"rgb(252, 252, 252)","placeholder":"rgb(161, 169, 177)","caret":"rgb(252, 252, 252)","fonts":"anthropic-sans:loaded ...","body":"darkTheme"}
```

A healthy window has a textarea about 40 px tall, `focused` and `docFocus` true, and the bundled `anthropic-sans` font loaded. The no-font case reads `anthropic-sans:error` with a 24 px textarea; `focused:false` points at keyboard focus (an input method or the compositor); `focused:true` with nothing visible and the font loaded points at the colors (a theme). Attach the line to a report together with `~/.config/Claude/logs/main.log`.

## Cowork or Dispatch says "No matching tools found" for Computer Use

Cloud Cowork and Dispatch offer this computer's Computer Use only to a desktop that registered with a TPM-backed device key. Without access to `/dev/tpmrm0` it registers keyless and the session gets no computer tools. Code tab sessions are unaffected.

1. Check: Settings -> Extra -> Cowork (Linux), or `claude-desktop --diagnose`, or `grep 'connect frame sent' ~/.config/Claude/logs/main.log` (`device_id keyed` is good, `keyless` is the problem).
2. Fix: click **Set up** on that page (`.deb`, `.rpm`, pacman), run the command it shows (AppImage, no polkit agent), set `programs.claude-desktop-extra.tpmAccess.enable = true;` (NixOS), or `sudo usermod -aG tss $USER` and log in again.
3. Restart Claude, open the **Cowork** tab so `claude.ai` registers this computer's TPM key (staying on Chat leaves the desktop at `keyless (row_pk_no_row)` even with `/dev/tpmrm0` accessible), and start a new Cowork task.

If Claude can open the TPM and the device key still fails, the **Device key (TPM)** row and `claude-desktop --diagnose` name a TPM owner password as the cause (certain when the log shows `TPM_RC 0x9a2`, possible otherwise) and show the command that removes it. When Claude has run so long that its log no longer reaches back to its start, both say that this is not known: restart Claude and look again.

No TPM 2.0 on the machine: cloud Cowork and Dispatch cannot use Computer Use there; Code sessions still can. Security implications and how to turn it off: [Computer Use in cloud Cowork and Dispatch](computer-use.md#computer-use-in-cloud-cowork-and-dispatch).

On a keyless desktop every claude.ai chat and Cowork session header (`/chat/...`, `/cowork/...`) shows a laptop icon with an X ("No device key": no Computer Use for cloud tasks, files and commands still work); clicking it opens the Cloud Cowork section of that page. A keyed desktop whose chat is not linked to it shows an amber dot instead.

## A Code session says "Computer use is not available here right now"

The full sentence goes on with "The user's organization may have turned it off, or its answer could not be checked". It also appears when Anthropic has Computer Use switched on for chats only, so chats can use it and Code sessions cannot.

1. Check: `grep 'chicago_config' ~/.config/Claude/logs/main.log | tail -1`. `"enabled":false` together with `"alsoEnabledFor":["confirmed_chat"]` is the chats-only case.
2. Fix: switch on Settings -> Extra -> Computer Use -> Options -> **Computer Use in Code sessions** and restart Claude.
3. Still refused: your organization's Computer use setting is off or could not be read. Ask your organization's admin.

What the switch changes: [Code sessions are refused while chats work](computer-use.md#code-sessions-are-refused-while-chats-work).

## Cowork has no "run on your computer" option

The local Cowork VM is optional with a claude.ai account: when the app's probe fails it hides the local option and only cloud Cowork is offered (third-party inference has no cloud Cowork, so Cowork is unavailable there). The probe needs `/dev/kvm` and `/dev/vhost-vsock` access plus QEMU, OVMF firmware and virtiofsd, and runs once at app start.

1. Check: Settings -> Extra -> Cowork (Linux) (the line **Tasks can run in a VM on this computer**), or the **Local Cowork VM** section of `claude-desktop --diagnose`.
2. Fix the item it names: click **Set up** (`.deb`, `.rpm`, pacman), run the command the page shows (AppImage, no polkit agent), set `programs.claude-desktop-extra.kvmAccess.enable = true;` (NixOS), or `sudo usermod -aG kvm $USER` and log in again; install the missing VM tools per [Cowork setup](cowork.md#local-cowork-vm-setup).
3. Restart the app so it probes again (no relogin after Set up).

## A tool installed only for your user is not found

Since 4.23118 the app narrows its own `PATH` at startup to the system folders (`/usr/bin`, `/bin`, `/usr/sbin`, `/sbin`, `/snap/bin`, `/run/current-system/sw/bin`, `/run/current-system/profile/bin`, plus `/usr/local/bin` and `/usr/local/sbin` when only root can write them), so a program it runs by itself cannot come from a folder your user can write. The tools our patches run (`xdg-open` for links, `xdg-mime` for "Open in" editors, `hyprctl` for Quick Entry placement, `qemu-system-<arch>` for local Cowork, `secret-tool` / `kwallet-query` for Chrome cookie import, the Computer Use helpers) are also taken from folders of the `PATH` Claude Desktop was started with that only root can change: the NixOS package's store folders, `/etc/profiles/per-user/<you>/bin` (`users.users.<you>.packages`, the home-manager NixOS module), the RHEL `qemu-shim` folder. A copy in `~/.local/bin`, `~/.nix-profile/bin` (a standalone home-manager) or another folder you own is not run.

1. Check: `claude-desktop --diagnose` prints the **TOOL PATH** and, under **Host capabilities**, names a tool it found only in a folder you can write. `claude-patches.log` has one `[tool-path] <tool> found only in <folder>, a user-writable folder - ignored` line per tool.
2. Fix: install the tool system-wide (your package manager; on NixOS `environment.systemPackages` or `users.users.<you>.packages`), or as root in `/usr/local/bin`.
3. Links, "Open in ..." and sign-in run `xdg-open` from the system folders. Where `xdg-open` is not installed in a system folder but is available in one of the root-managed folders above (as with the Nix package's wrapper, which carries its own `xdg-utils`), the link opens with those folders on `PATH` for that call; where `xdg-open` is in a system folder (on NixOS: the system profile), nothing changes.

Programs you name yourself (an MCP server command, a Code session's tools, `CLAUDE_QEMU_PATH`, `COWORK_SCREENSHOT_CMD`, an app Computer Use opens) keep the `PATH` you started the app with.

## Computer Use screenshots refused on Hyprland with a capture error

On Hyprland the bundled wlroots-bridge captures each approved window on its own. When that capture fails on your system, every screenshot is refused (it is never taken unfiltered instead).

1. Check: `claude-desktop --diagnose` (Computer Use section, `screenshot filter:`) and the `[claude-cu] screenshot:` lines in `claude-patches.log`; attach both when you report it.
2. Workaround: start the app with `WLROOTS_BRIDGE_MASK_CAPTURE=output` in its environment. The bridge then captures the whole screen and paints over everything but the approved windows; notifications and other overlays then hide the approved app again where they cover it.

## Quick write says "Microphone unavailable"

Quick write records through PulseAudio. It needs the PulseAudio client library and a PulseAudio-compatible sound service (pipewire-pulse or PulseAudio).

1. Check: `claude-desktop --diagnose`, the `Quick write microphone` line. It names the library and the sound service socket, with `NOT FOUND` for what is missing. `not checked (<reason>)` means the report could not tell; it raises no entry under **Problems found**. `main.log` in the [log folder](#logs) has a `[sableOtter] mic failed to start: ...` line.
2. Library missing: install `libpulse` (Arch), `libpulse0` (Debian, Ubuntu), `pulseaudio-libs` (Fedora, RHEL) or `media-libs/libpulse` (Gentoo). On NixOS it is part of the package: update to the current package, and if the line stays, report it with the `--diagnose` output.
3. Sound service missing: start pipewire-pulse or PulseAudio. On NixOS with PipeWire set `services.pipewire.pulse.enable = true;`.
4. Restart Claude and try the key again.

## Window unusable after a theme or custom CSS

Symptom: text or controls cannot be read or clicked, so Settings cannot be used.

Fix: quit Claude and run `claude-desktop --reset-extra` (add `--profile=NAME` for a [profile](profiles.md)), then start it again. It moves `claude-desktop-extra.json` and `.jsonc` into `extra-backups/<UTC time>_terminal/` next to them and starts from empty settings, see [command-line.md](command-line.md#resetting-the-extra-settings). While the window is still usable, **Reset this page** on Settings -> Extra -> Themes is the smaller step.

## Custom models missing from the model picker

Symptom: the Code tab's picker lists only Claude's models although Settings -> Extra -> Models has providers and the **Custom models** switch is on.

Cause: the app lists custom models only while it can route them. Settings -> Extra -> Models shows "These models are not listed right now: <reason>." at the top, for example another gateway in the environment, in `~/.claude/settings.json`, in the project's `.claude/settings.json` or `.claude/settings.local.json`, in managed settings or the session's settings (the reason names the source), 3P mode ("the app runs in third-party mode (a managed inference provider) - custom models are not available there"), or a forwarder that could not start, including "the local forwarder did not start within 3 s" (restart the app).

1. Check: the note on the Models page, and the `[custom-models] routing:` lines in `~/.config/Claude/logs/claude-patches.log`.
2. Fix the item it names. A base URL or a `CLAUDE_CODE_USE_*` variable in the app's environment is removed before starting the app; one in the `env` section of `~/.claude/settings.json` or of the project's `.claude/settings.json` / `.claude/settings.local.json` is removed from that file. 3P mode and managed providers cannot list custom models.
3. Without a note: tick at least one model on a provider card, turn the switch on and click **Reload the Code tab**.

Custom models are for local Code sessions only. Details and the full list of limits: [custom-models.md](custom-models.md#limits).

## A custom model's provider rejects its key

Symptom: a turn on a custom model fails with "claude-desktop-extra custom models: the key stored for provider "<id>" was rejected by that provider (an access-denied answer) - replace it in Settings > Extra > Models. The provider's answer is in logs/custom-models.log." (for a provider set to need no key: "... provider "<id>" refused the request (an access-denied answer) - it is set to need no key; check in Settings > Extra > Models whether it needs one. ...").

Cause: the provider answered 401 or 403. The app says it in its own words so that Claude Code does not mistake it for your Claude sign-in failing. Check: `grep '<- <id>/' ~/.config/Claude/logs/custom-models.log` shows the provider's own answer. Fix: paste the right key on the provider's card in Settings -> Extra -> Models, or tick "This endpoint needs no API key" for a server that takes none.

## "The custom model X cannot run in this session"

Symptom: a Code session fails to start, or a model switch fails, with "The custom model X cannot run in this session: <reason>. Start a new session, or switch this one to another model."

Cause: the session is not routed to the app's local forwarder: an SSH, WSL or Cowork session, a session started before the forwarder was ready, another gateway in the environment or settings, or custom models switched off while a saved session still names a custom model (the reason then reads "custom models are switched off. Turn them on in Settings -> Extra -> Models, or switch this session to another model."). The app refuses instead of sending the custom model's name to Anthropic. `~/.config/Claude/logs/claude-patches.log` has the `[custom-models]` line with the reason.

Fix: start a new session, or switch the session to another model.

In the app the error shows a short headline ("Something went wrong" / "Try sending your message again.") and the full text in the error's details: "CustomModelNotRouted: The custom model <id> cannot run in this session: <reason>. ...".

A different message applies to a session that is routed: if it asks for a model that was removed, or after custom models were switched off, the forwarder answers "<id> is no longer configured (removed, or custom models turned off in Settings > Extra) - pick another model", and `logs/custom-models.log` has a `refused:` line. The app shows the headline "Invalid request" / "The request couldn't be completed. If it happens again, rewind to an earlier message or start a new session.", with "400 claude-desktop-extra custom models: <id> is no longer configured ..." in the details, and the picker of that open session shows "Unsupported model". Check that the switch is on and the model is still ticked on its provider card, or pick another model. If the app has lost its list of removed models the answer reads "<id> is neither a configured custom model nor a Claude model (the app lost its list of removed models) - pick another model".

## Remote Control does not turn on while Custom models is on

A Code session has either custom models or Remote Control, because Claude Code refuses Remote Control in a session that does not talk to api.anthropic.com directly. The app restarts a session on a Claude model without custom models when you turn Remote Control on, so most sessions need nothing from you (see [Remote Control](custom-models.md#remote-control)). A session that starts without custom models for Remote Control says so once in its transcript ("This session runs without custom models so that Remote Control can connect. ..."). What remains:

**The session runs on a custom model.**

Symptom: turning Remote Control on shows a notice in the session: "Remote Control is not available while this session uses a custom model (<model>). Switch the session to a Claude model, then turn Remote Control on again."

Cause: a session that is on a custom model stays with custom models; it cannot be restarted without them.

Fix: switch the session to a Claude model, then turn Remote Control on. Or start the session on a Claude model.

**The toggle is used during a running turn.**

Symptom: a caption in the session says "Remote Control turns on when this turn has ended. The session then restarts without custom models." and Remote Control is not connected yet.

Cause: the session can only be restarted when it is idle.

Fix: wait for the turn to end; the restart and the connection follow by themselves. While it waits, the toggle shows Remote Control as connecting (dimmed, with a spinner) and cannot be clicked to cancel; turn Remote Control off after it connected. An "off" that reaches the app another way (organization policy, sign-out, a remote client) cancels it at once, and typing `/remote-control` again is a fresh attempt. When the restart finished, the session says "Remote Control is on. This session was restarted without custom models ...". Its background shell commands were stopped by the restart.

**A switch that never happens, or a restart that fails.**

Symptom: the toggle keeps showing connecting after the notice "Remote Control turns on when this turn has ended" and `logs/claude-patches.log` shows `rc: <id>: still busy - waits for the turn's result or idle`; or the session says "Remote Control could not be turned on: this session could not be restarted without custom models (<reason>). Start a new session and turn Remote Control on there."

Cause: the switch is checked at every result of the session's turn, whatever its outcome (finished, stopped or failed). What remains is a turn that produces no result at all while its process stays (the state then clears at that session's next turn or start, or when you type `/remote-control` in it, which switches at once), a restart that takes longer than 60 s (the log has `the restart did not finish within 60 s`, and later `the restart finished after the time limit - not used for Remote Control`), and a failed restart. After a failed or timed-out restart the wish is taken back and the session keeps custom models.

Fix: type `/remote-control` for a fresh attempt once the session is idle (the log says `(asked again: a fresh attempt)`), or start a new session and turn Remote Control on there.

To have new sessions start without custom models when Remote Control is wanted by default, turn on **Prefer Remote Control in new sessions** (Settings -> Extra -> Models) together with the app's own "Remote Control on by default" setting. To use Remote Control everywhere, turn the **Custom models** switch off.

## A local model answers about missing functions

Symptom: a model served by Ollama or another local server answers that "the provided functions are insufficient", repeats the word "assistant", or ignores Claude Code's tools.

Cause: the model, or its server's prompt template for it, cannot use Claude Code's tools. Llama 4 (Scout, Maverick) on Ollama is the known case: its template replaces the caller's system prompt whenever tools are sent.

Fix: use a model with tool-calling support, such as `qwen3-coder`, `gpt-oss:20b` or `glm-4.7-flash`. Recipe: [Local models with Ollama](cookbook/ollama.md#troubleshooting).

## A local model is very slow

Symptom: a session on a local model takes minutes per turn, or shows "Connection problem - Check your internet connection, VPN, or proxy and try again" with "No response from API (waited 3m, then 15m on the retry)".

Cause: a Code session's own request is 43,000 to 48,000 tokens with 55 tools before any conversation (Claude Desktop 19.9903.1, Claude Code 2.1.345), and the model reads all of it on every first turn. Claude Code waits about 3 minutes for the first byte, retries, and gives up after 15 minutes per request (`API_TIMEOUT_MS=900000`, set by the app). Measured with Ollama 0.40.21 on a 16-thread laptop CPU without a GPU: `qwen3.5:4b` read about 30 tokens per second and `qwen3.5:0.8b` about 60, both too slow, so no answer arrived. A turn that ends without any visible answer means the model produced nothing usable: it is too small for the size of the request, so use a larger tool-capable model. Models that "think" before answering take the most time.

Fix: untick **Thinking** on the model (Settings -> Extra -> Models, **edit** next to the model), run it on a GPU, or an Apple Silicon machine with enough memory, that reads prompts at a few hundred tokens per second or more. "Try again" makes Ollama read the whole request again from the start with some models, so wait for the automatic retry instead. Ollama needs a context of at least 128k for the preset (`OLLAMA_CONTEXT_LENGTH=128000`, check with `ollama ps`); a smaller one makes it refuse the prompt. See [Local models with Ollama](cookbook/ollama.md).

Switching a running session to the local model while Ollama is still busy with another request can fail with "Couldn't switch to <model>. Claude Code couldn't reach the API to confirm the model. Pick it again in a moment." Wait until Ollama is idle and pick the model again.

## Known limitations

- **App identity on Wayland.** `xdg-desktop-portal` resolves unsandboxed apps via the systemd user scope. We launch under `app-com.anthropic.Claude-*.scope` and install the `.desktop` as `com.anthropic.Claude.desktop` - the same reverse-DNS identity the official build uses, and the value Chromium derives the window `app_id` / `WM_CLASS` from - so scope, `app_id`, `StartupWMClass` and `.desktop` basename all agree. KDE global shortcuts and persistent portal authorizations (screen share / Computer Use consent) attach to that id and survive across sessions.
  - Pinned taskbar/dock shortcuts from an earlier release (`claude-desktop.desktop` or older names) orphan on upgrade - **re-pin once**.
  - Custom X11/Wayland WM rules matching `claude-desktop` (or older `claude` / `com.anthropic.claude-desktop`) need updating to `com.anthropic.Claude`. The default profile's window `app_id` is `com.anthropic.Claude`; a named profile with its own `.desktop` file reports `com.anthropic.Claude-<name>`, so rules for the base id do not match it (see [profiles](profiles.md)).
  - KDE screen-share / Computer Use consent granted before the rename is keyed to the old id - re-grant once; it persists from then on.
  - GNOME shell-extension blacklists (Rounded Window Corners, Unite, Blur My Shell) referencing `com.anthropic.claude-quick-entry` should become `claude-quick-entry`.
  - **Sandboxes/containers** without a reachable user-systemd (bwrap, distrobox, restricted Flatpaks) auto-skip the scope wrap; force it with `--no-systemd-scope` / `CLAUDE_DISABLE_SYSTEMD_SCOPE=1` if the socket exists but is unreachable ([#89](https://github.com/patrickjaja/claude-desktop-extra/issues/89)).
- **Desktops without a tray host.** On a Wayland session where nothing provides a tray (`org.kde.StatusNotifierWatcher`: GNOME without the AppIndicator extension, sway or niri without a tray bar), closing the window quits the app instead of hiding it, and "Start at login" opens the window. For the login launch the tray is detected once at startup.
- **Keep computer awake on tiling compositors.** Where no GNOME or freedesktop power-management service runs (Sway, Hyprland, niri, i3, ...), the setting holds a logind idle inhibitor (`systemd-inhibit`, or `elogind-inhibit` with elogind on systems without systemd). logind's IdleAction and hypridle honor it; plain `swayidle` timeouts do not.
- **No "Claude is using your computer" glow on X11 without a compositing manager** (i3, openbox, xfwm4 with its compositor off) - Electron cannot draw a transparent window there and would black out the screen, so the glow stays off. Turn a compositor on (picom, or xfwm4's own) to get it back from the second Computer Use task after it is on. Teach mode on X11 needs one too: without it the teach overlay covers the screen in black. See [computer-use.md](computer-use.md).
- **Computer Use targets the primary monitor** - screenshots/clicks can be retargeted with `switch_display`; on X11 the glow and the teach overlay follow the monitor in use (upstream shows neither on Wayland sessions). See [computer-use.md](computer-use.md).
- **No cover pictures on Design and Slides cards under native Wayland.** Upstream captures the covers only under XWayland and X11 and skips the capture on a native Wayland window. `CLAUDE_USE_XWAYLAND=1` starts the app under XWayland, where upstream runs the capture.
- **Computer Use is off on Linux for organizations that restrict it to an allowed-apps list.** When the administrator's server-sent list of allowed apps is present, this build turns Computer Use off on every Linux session (upstream does so on Wayland and enforces the list per app on X11). Without such a list nothing changes. While it applies, Settings -> Extra -> Computer Use says so, as it does for the other policies that turn Computer Use off ([details](computer-use.md#when-computer-use-is-off-or-does-not-work)).
- **CoworkSpaces are local-only** on every platform (no account-sync) - a set created on macOS/Windows won't transfer to Linux. Upstream behavior.
