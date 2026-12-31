# Changelog

All notable changes to the claude-desktop-extra packages will be documented in this file.

## 2026-12-31

### Upstream v20.12914.0

- **One patch re-fitted:** the native dialog for starting other sessions. Anthropic added an exception for third-party deployments to its check "the organization requires approval", which moved the place the patch reads. The dialog does not use that exception: it still leaves Anthropic's own card in place whenever the organization asks for approval. No behavior of this package changed.
- **Extra -> Deployment** lists three new managed-settings keys: `builtinBrowserDataImportEnabled` (import another browser's cookies into the built-in browser), `mcpFileMentionsEnabled` (reference a file from Google Drive or Box with @), and `projectMessagingEnabled`, which only a self-hosted session host reads. `sshConfigs` entries can carry `startDirectory`, the folder on the SSH host where new Code sessions start.
- **GrowthBook catalog** in the `.jsonc` template: unchanged at 1,753 flags.
- **New from Anthropic for third-party deployments, same on Linux as elsewhere:** reminders in tasks on your computer, files and prompts from your organization's connectors in the + menu, "Always ask" for the tools of your organization's connectors, and the permission mode of a task in the + menu of the message box.
- **Quick Entry while signed out:** it opens the main window for the sign-in instead of sending your message, and the notification for a message that could not be sent now names the sign-in as the reason.
- **Third-party deployments without a usable keyring:** more sign-ins (Claude Console, Google Cloud credentials) now last until you quit Claude instead of failing; a keyring is still needed to keep them over a restart.
- **No new restriction for Linux:** Anthropic added no platform check, Wayland refusal or switched-off feature in this version. Electron stays at 45.8.2.

## 2026-12-30

### Fixes around the Extra settings

- **Commands shown in a named profile carry `--profile=NAME`** on the Custom Shortcuts page, so they no longer act on the default profile.
- **Reset backups are never removed out of order,** also when several resets fall within one second.
- **The keyboard focus stays on a switch while it saves,** and follows the inference provider on the Deployment page to its new place.
- **An old `claude-desktop-bin.json[c]` that is a symbolic link stays one** when it is taken over under the new name, so a dotfiles setup keeps working.
- **Cowork (Linux):** after **Disable**, the page says that a device event can give the access back until the computer restarts, and **Set up** reports success only once the rows show it.
- **`claude-desktop --diagnose`** names the missing variable when Quick write does not recognize sway, Hyprland or niri.

### Upstream v20.10192.1

- **Covers v20.10192.0 and v20.10192.1**, which Anthropic published a day apart. v20.10192.1 only changes Anthropic's question "Allow Claude access to this computer" for cloud tasks: **Never allow** replaces **Don't allow**, the hint names **Not now**, and the reminder for scheduled tasks only appears while one of them is waiting for this computer.
- **Patches re-fitted** for the new build: Computer Use, Quick write on Wayland, Custom Shortcuts, custom models, the non-Anthropic model switch, Auto-fix author, the Jira tracker, the session-start dialog, the profile name in the window title, "Update available" and the sign-in handler of built-in connectors. Anthropic's build tool now writes a function passed as an argument without extra parentheses and a line break in a text as a real one, which is what moved; no behavior of this package changed.
- **Fixed by Anthropic on Linux:** sign-ins to third-party providers and to connectors are no longer refused when the system keyring is missing or locked. They last until you quit Claude; a keyring is still needed to keep them over a restart.
- **Extra -> Deployment** lists seven new managed-settings keys: `deniedModels`, `builtinBrowserSignInCodesEnabled`, `incognitoChatsEnabled`, `locationMetadataEnabled`, `rateChatsEnabled`, and `autoModeByDefault` and `speechVocabulary`, which only a self-hosted session host reads. `managedProjects` and `mcpAppWidgetsEnabled` ("Interactive content") are no longer marked as self-hosted only.
- **An organization's `deniedModels` list is applied before the non-Anthropic model switch** and is not changed by it.
- **GrowthBook catalog** in the `.jsonc` template: 1,753 flags (14 new, 18 gone).
- **New from Anthropic, same on Linux as elsewhere:** the GitHub connector can sign in with your GitHub CLI account, the Code tab shows summaries of pull request events, and a third-party deployment can offer fast mode in the Code tab.
- **Not on native Wayland (Anthropic's choice):** cover pictures of artifacts, now also on artifact pages that show your other artifacts. X11 and XWayland show them.

### Settings -> Extra: pages that read at a glance (#410)

- **One layout on every page:** a search box, sections with a count, one short sentence per setting with limits and warnings under **Details**, and a footer that opens the files the page saves to. The pages are named like the entries in the sidebar: Themes, Community, Cowork (Linux), Computer Use, Models, Custom Shortcuts, Anthropic, Deployment.
- **Far less text on screen:** Community shows about 700 words, the new chat features below included, where it showed about 1,300, Computer Use about 255 instead of 700, Models about 205 instead of 575, and Anthropic 66 instead of about 34,800. Cowork (Linux), with a permission missing, shows about 115 words instead of 430.
- **The pages mount correctly in the tab layout** the Settings dialog uses in a window about 700 to 760 px wide.
- **Form fields are visible under every theme.**
- **Models says up front that custom models do not work in 3P mode,** and the switch cannot be turned on there.
- **Claude default** is the first theme card under **Stock**; typing `claude`, `default` or `reset` finds it.

### Chat features (#351)

- **New Chat group in Settings -> Extra -> Community** with three switches, all off by default and live. The frosted message input, its input-field option, the GitHub alert callouts and their icons moved into it.
- **Read replies aloud:** each reply in Chat and Code that ends normally is read once with Anthropic's own Read aloud, also when you have scrolled away or the window is in the background. Stopped, refused and failed replies stay silent, as does everything during a dictation. Each reading counts against Anthropic's Read aloud limit ([docs](docs/auto-read-aloud.md)).
- **Export a chat:** **Export chat** in a chat's title menu saves it as Markdown, HTML or JSON, on request with all versions, thinking and tool calls. It only reads the chat ([docs](docs/chat-export.md)).
- **Instruction presets:** save several texts for **Instructions for Claude** and switch between them from a menu beside that field. The change applies to your account, so on all devices ([docs](docs/instruction-presets.md)).
- **Not covered:** Cowork replies and sessions, pop-out windows and third-party (3P) mode.
- **Four new Custom Shortcuts actions,** without a key until you set one: Previous own message (`--trigger-shortcut prev-own-message`), Next own message (`next-own-message`), Export chat (`export-chat`) and Read replies aloud on/off (`auto-read-aloud`) ([docs](docs/custom-shortcuts.md)).
- **The Read aloud shortcut picks the right reply:** the newest finished one, never one that is still being written. In the Code tab it also finds the button below the transcript.

### Reset the Extra settings

- **Reset this page** and **Reset all Extra settings** in the page footers return settings to their defaults, values written by hand into `claude-desktop-extra.jsonc` included (comments stay). A system dialog lists what goes, and a copy of the old files is kept in `extra-backups/` in the settings folder (five newest).
- **Kept:** API keys and model providers, Jira credentials and saved queries, your instruction presets, your own themes, TPM and KVM access, screen-sharing permissions and the third-party deployment files.
- **`claude-desktop --reset-extra [--profile=NAME]`** does it from a terminal when a theme or custom CSS makes the window unusable. It moves both settings files into a backup folder of its own (`..._terminal`), which the app never deletes, and starts from empty ones ([details](docs/command-line.md#resetting-the-extra-settings)).

### Cowork: one "Set up" button

- **One button, one password.** Settings -> Extra -> Cowork (Linux) -> **Set up** lists what is missing (TPM access for cloud tasks, KVM access for the local VM) and its risk, then asks for an administrator password once. Where a button cannot work (AppImage, NixOS, container, no polkit agent, remote login) the page shows the command or option instead; the single actions and **Disable** are under **Manual setup and details**. In 3P mode the page says that tasks still run without the VM, but without a shell ([docs](docs/cowork.md#the-set-up-button)).
- **TPM advice corrected.** Do not set a TPM owner password: Claude's device key can stop working after the next start, and an owner password does not prevent clearing. The commands printed earlier (`tpm2_changeauth -c lockout` / `-c owner` without a value) set no password at all. To stop other programs from clearing the TPM, set a lockout password and keep it safe: `sudo tpm2_changeauth -c lockout YOUR_PASSWORD`.
- **Disable** removes the access at once, on current systemd too, unless another udev rule grants it; when udev cannot tell, the page says that the access can last until the computer restarts. The commands to undo it by hand (AppImage, container) now end the access at once too.
- **A TPM owner password is named as the cause of a failing device key** by the **Device key (TPM)** row and by `claude-desktop --diagnose`, with the command that removes it, however long Claude has been running.
- **Fedora Atomic** (Silverblue, Kinoite, Bazzite): the page and the "Cowork requires QEMU" popup show `rpm-ostree install --idempotent --allow-inactive ...`.

### Settings files keep their permissions and links

- **A save keeps the file's permissions,** so a private `claude-desktop-extra.json` stays private, and so does its `.cdb-bak` copy.
- **Text you stored in the settings file is kept as written** when another setting is saved, also when it contains `,]` or `,}`.
- **A symlinked settings file stays a symlink;** the target is written. When the target cannot be written (a read-only Nix store or dotfiles checkout), the save fails with a message and the link stays.
- **Custom Shortcuts:** a key written by hand as plain text in the settings file is kept when another key is changed in Settings.

### For packagers

- **Two new files in `resources/linux-udev/`:** the helper `cdb-cowork-access` and its polkit action `io.github.patrickjaja.claude-desktop-extra.cowork-access.policy`, to install like the two existing ones. Where the policy is not installed, the Cowork page uses the two existing actions, one password each.

### Custom Shortcuts: Quick write key rows

- **While Quick write's helper has not answered, a key row says "Not known yet"** instead of naming a key of Anthropic's menus as the default. A helper that cannot be started is named as the reason, with `claude-desktop --diagnose`, and after Quick write gave up on its helper a line says so and what to do.
- **A click on another field while a refusal message is showing is no longer lost.** A refusal under a key row goes away when you leave the field, and the page keeps its place after a key is stored or reset.

### Quick write on niri (thanks @kevclark, #417)

- **This package's Quick write runs on niri 26.12 or newer,** with Dictate, Speak and Type. One setup step: an `include` line in your niri configuration, which the panel shows ([details](docs/quick-write.md#quick-write-on-niri)).
- **The hold keys there are F8, F9 and F7.** As a hold key, Ctrl, Shift or Alt takes away shortcuts with that key that other apps registered with niri, at every press and until those apps are restarted. You can still set such a key yourself.
- **Limits:** while you hold a function key, only Escape and another Quick write key cancel. In XWayland apps Dictate copies the text instead of typing it. niri reads its configuration again at each dictation. Other apps lose F8, F9 and F7 while Quick write is on.
- **Setup and keys say what is wrong:** the panel shows the include line with its full path, `claude-desktop --diagnose` names the missing line, and a default key that one of your own keys, a custom shortcut or Quick Entry already uses is named in its row and in the panel.

### Quick write's microphone on every package format (#416)

- **Quick write's microphone works in the NixOS package:** it now includes the PulseAudio client library (measured in a container; not tried on a real NixOS desktop).
- **The Arch, `.deb` and `.rpm` packages name that library** (`libpulse`, `libpulse0`, `pulseaudio-libs`; required on Arch, recommended on the others). The microphone also needs pipewire-pulse or PulseAudio, which these packages name as optional.
- **`claude-desktop --diagnose` has a "Quick write microphone" line** for the library and the sound service, and lists what is missing under "Problems found" when Dictate anywhere is on ([troubleshooting](docs/troubleshooting.md#quick-write-says-microphone-unavailable)).
- **On NixOS, `claude-desktop --diagnose` and `--reset-screen-sharing` no longer print "compgen: command not found".** A bridge that exists only through a `*_BRIDGE_BIN` variable is listed by them again.
- **A build stops when Anthropic's audio module starts or stops opening a library at run time,** so it gets a packaging decision before a release.

### Model favorites on the Code tab (thanks @Spider19996, #421)

- **Switch the model with one click:** a button per favorite model above the message input, next to the model button or in a movable panel. Switch: Settings -> Extra -> Community -> Code -> **Model favorites**, off by default ([details](docs/model-favorites.md)).
- **Your own list:** it starts with the newest Opus, Sonnet, Fable and Haiku. Under **Configure**, show all models or build a list in your order, with a fixed effort per entry, "latest" entries that follow the newest model of a family, effort levels, Ultracode, dividers and line breaks.
- **A click is the same as a pick in Claude's own model menu:** the model becomes the default for new sessions, and an effort is saved as the default where Claude's menu would save it too (not Max, and not in a session that runs another model than your default). In a running session Claude may ask "Switch model?" first; a fixed effort follows once you confirm.

## 2026-12-29

### Custom models: TrustedRouter preset (vendor pull request by @jperla, #413, part of a listing campaign)

- **Not an endorsement.** This entry was proposed by the vendor, whose account sent the same pull request to several hundred projects within a few days. It is listed because it was tested here with real Code sessions and works. README and the landing page name no single gateway besides OpenRouter, and the entry sends no header that names this app to the vendor.
- **Add a provider** offers **TrustedRouter**: base URL `https://api.trustedrouter.com`, with **Fetch models** reading its public model list, context sizes included, without the key.
- **Recipe:** [docs/cookbook/trustedrouter.md](docs/cookbook/trustedrouter.md) covers the Code tab next to a Claude subscription, Chat, Cowork and Code without a claude.ai login (3P mode), and billing through your own provider key (BYOK), with the models that were tested.
- **Images go to Claude models only on TrustedRouter,** because its Messages API takes image blocks for no other model. Other models get the placeholder line; ticking **Images** on a model overrides it.

### Custom models: a refused request is repeated in a form the model takes

Tested with Code sessions against 70 models on two routers (TrustedRouter, OpenRouter). Nothing is set per model, and no rule quotes a provider's error text.

- **When a provider refuses a request, the forwarder tries the corrections that fit what the refusal is about:** the thinking setting (token budget, adaptive, effort alone), the output token limit, the number of tools, tool schemas, tool ids after a switch from another model, cache markers, a forced tool next to thinking, images. A correction that does not help is undone ([how it works](docs/custom-models.md#when-a-provider-refuses-a-request)).
- **A correction that was needed on two requests is remembered for that model** until the configuration changes; one that concerns a single request's content or history is not. The first two requests to such a model take a few refused calls, later ones none. `custom-models.log` has a line for each step.
- **OpenAI's GPT-4o, GPT-5.x and GPT-6 models and Meta's Muse now work through TrustedRouter;** they failed on every turn before. **detect** in the provider form follows the same steps.

### Custom models: less paid twice, nothing lost on the way

- **Prompt caching for Claude models behind a gateway.** Requests for a Claude model keep the CLI's cache markers, so turns after the first read the prompt from the provider's cache instead of paying for it again.
- **A router's own reasoning blocks go back to it** (OpenRouter's encrypted reasoning of GPT, Gemini and Grok models), so the model does not reason again from scratch on every turn.
- **Thinking is shown and kept** for providers whose stream never closes the thinking block (GLM, Kimi, Qwen, gpt-oss and others through a router).
- **Tool results are sent in the order of their calls,** which two vendors need to match them.
- **Clearer errors:** a request over the context window by its answer budget alone is reported so that Claude Code lowers the budget, a refused parameter is no longer reported as a rejected key, and a provider's error text shown in Settings never contains the key, a header value or an extra body value.

### Custom models: fields for a router, and what is sent along

- **`extraBody`** (config file only) adds fields to every model request of a provider, for example a router's `provider` object: `{ "provider": { "usage": "byok" } }` makes TrustedRouter bill your own provider key. It never replaces a field the request carries and goes with the base URL's host, like custom headers.
- **The provider card names what is sent along:** the headers and extra body fields of a provider, names only.
- **Fetch models** reads from OpenRouter-style lists which models take images.

### Third-party inference: OpenAI models behind a gateway

- **`behavesAs` in the model list** makes OpenAI's GPT-4o and GPT-5.4 models work in Chat, Code and sub-agents in 3P mode: `{ "name": "openai/gpt-5.4-mini", "behavesAs": "claude-3-7-sonnet" }`. Without it the app sends a reasoning setting those models refuse next to tools. The note on **Settings -> Extra -> Deployment -> Model list** says how to write such a line ([docs](docs/third-party-inference.md)).

### Gentoo in the README (thanks @daugustin, #414)

- **Gentoo is listed as an install method:** `app-misc/claude-desktop-extra` from the hossie overlay, an ebuild that repackages this project's release tarball (x86_64). README -> Gentoo has the setup steps. The overlay is maintained by its author, not by this project.

### Gentoo and OpenRC

- **The local Cowork VM finds Gentoo's UEFI firmware** (`/usr/share/edk2/OvmfX64/OVMF_CODE.fd`) without `CLAUDE_OVMF_CODE_PATH`.
- **"Cowork requires QEMU" names `emerge` on Gentoo** (x86_64) instead of `apt`.
- **"Keep computer awake" works with elogind** (`elogind-inhibit`) on desktops without systemd, for example sway or Hyprland on OpenRC. logind's IdleAction and hypridle honor the lock; plain `swayidle` timeouts do not.
- **`claude-desktop --diagnose` lists shared libraries the app cannot load** under Problems found, and names a Portage install in its package line.
- **The "Update available" link and Help -> About know a Gentoo install** when the package's release stamp says `"format":"gentoo"`.
- **The weekly install test also installs from the Gentoo overlay** with the README's own commands (not after a release: the overlay follows one by up to a day).

## 2026-12-27

### Dictation waveform on native Wayland (#408)

- **The voice dictation waveform draws from the first frame,** in the main window and in popped-out windows. With some graphics drivers (reported with NVIDIA) it was a solid black bar until the window changed size.
- **Native Wayland sessions only;** X11 and XWayland are untouched. `CDB_WAVEFORM_CANVAS_FIX=0` turns the fix off.

### Themes in pop-out windows

- **A custom theme reaches popped-out windows again,** with its colours, backdrop, spinner and window background, and follows live theme changes. Since upstream 6.28899.2 they showed the stock look.

### Theme settings are never overwritten by mistake

- **A config file that cannot be read or has a syntax error is left untouched** when a theme is applied (`claude-desktop-extra.json` / `.jsonc`). The picker says it applied the theme but could not save, with the place of a syntax error (line and column, no file content).
- **Start-up messages of the theme engine, the theme picker and profile URL routing** reach `claude-patches.log`, for example an unknown theme name or a broken config.

### Pop-out menus on native Wayland (#280)

- **The frame helper of this package works together with claude.ai's own one.** claude.ai now ships a helper for pop-outs; ours is installed before it on every page load. Before, in some launches the two doubled animation callbacks, which could cost CPU during long animations.
- **Native Wayland only;** `CDB_POPOUT_RAF_SHIM=0` still turns ours off.

### Quick write: combinations as hold keys on KDE Plasma (thanks @OmiChrome, #409)

- **Pick your own key combination,** for example Ctrl+Space, Super+Space or Ctrl+Alt+A. Settings -> Extra -> Custom Shortcuts -> Quick write keys took one key or two modifiers on KDE Plasma; now it also takes Ctrl, Alt or Super with another key, for Dictate, Speak and Type. A combination another program has is refused by name. On sway, Hyprland, Umbriel, Wayfire and X11 nothing changes ([details](docs/quick-write.md#your-own-keys)). A combination recorded on GNOME is now also used on KDE Plasma, where KDE can use it.
- **A combination ends when the first of its keys comes up.** With Super in it, Escape also opens KDE's System Monitor; it cancels if you hold on for half a second, from Plasma 6.8.4 on with "Legacy X11 App Support" on and a letter, Space or a named key; otherwise it may not cancel.
- **Combinations your apps need, such as Ctrl+C,** are not used as a hold key on KDE Plasma, also when they are written into the settings file by hand or were recorded on GNOME; the row says why.

### Quick write on Wayland types again after an unlucky start (thanks @OmiChrome, #409)

- **Dictate only copied the text and Type said "Can't read this app right now", in every app, until a restart.** It happened when the desktop gave Claude the keyboard permission at the same moment as Quick write's helper started: Claude read "ready" and then went back to the older "starting". The newer message now counts.

### Neon Rain backdrop (thanks @Hortenh1x, #411)

- **The rain in the Neon Rain backdrop loops without a sideways jump,** in the bundled scene and in `themes/neon-rain`. The rain tile is skewed by 11 degrees but the loop moved it straight down, so both rain layers jumped about 31 px at the end of every cycle.

## 2026-12-25

### Upstream v20.3155.1

- **Quick write mutes other sound while you dictate** (new from Anthropic, on by default, Settings -> Desktop app): it also works in this package's Wayland version, on KDE Plasma 6.6+, GNOME 48+, sway, Hyprland, Umbriel and Wayfire. Anthropic's code does the muting through PulseAudio (or PipeWire's PulseAudio service); this package only passes the request on. Not tested on a real desktop yet. Not checked on NixOS: the package gives Anthropic's native module no path to the PulseAudio client library there, so the muting may do nothing.
- **Patches re-fitted** for the new build: Computer Use, Quick write on Wayland, Custom Shortcuts, session-start dialog, Extra settings (Cowork page), archive grace in the 3P window and the reload of a stalled window. Anthropic's build tool now writes many functions straight into their export, which is what moved; no behavior of this package changed.
- **Extra -> Deployment** lists seven new managed-settings keys: `skipApprovalsEnabled`, `artifactsDeviceAccessEnabled`, `artifactsPublicLibrariesEnabled`, `artifactsMotionRecordingEnabled`, `sensitiveTopicsInMemoryEnabled`, `conversationCopiesOnDevicesEnabled` and `organizationUnderHipaa`. `artifactsEmbeddedVideosEnabled` can now be set on the page, and a line of the Cowork egress allowlist can be a JSON object that limits a host to some tools or surfaces.
- **GrowthBook catalog** in the `.jsonc` template: 1,757 flags (11 new, 15 gone).
- **Removed by Anthropic:** the separate Design window.
- **New from Anthropic, same on Linux as elsewhere:** artifacts can ask for the camera and microphone, a card to save a plugin from an artifact, and Global Privacy Control (switched on per account).
- **Not on native Wayland (Anthropic's choice):** pictures of artifacts that the app draws for a self-hosted session host. X11 and XWayland draw them.

### The main window keeps the size the desktop gives it at start (#403)

- **Maximized, fullscreen and tiled windows open at their full size.** A window that was maximized or fullscreen when Claude was closed, or that the compositor puts into a tile at start, could open at its small saved size: on KDE Plasma and GNOME a small window that the desktop still treated as maximized or fullscreen, on sway and Hyprland a page that filled only part of its tile or was cut off at the right and bottom edge. The app no longer resizes its own window at start; it only fits its content to the window. Measured on KDE Plasma 6.8 (Wayland and XWayland), GNOME 51, sway, Hyprland and X11 with xfwm4.
- **The page follows its window when the content area changes size without the window being resized,** as happens on sway and KDE Plasma shortly after a maximized start; the page could stay 20 px short there until the next focus change.
- **The saved "maximized" state survives a start on sway,** where one start could reset it.
- **Window transparency:** resize requests for the main window are no longer held back during the first 4 seconds after start.
- **A window that opens without keyboard focus** and was saved maximized or fullscreen shows at its normal size for about 2 seconds, until Anthropic's code restores the saved state; before, such a window stayed small.

### Diff view modes switch removed: the Code tab shows Anthropic's own diff panel (thanks @dels07, #406)

- **The Diff view modes switch is gone.** Anthropic's diff panel has "Uncommitted changes", "All changes" against a base you pick under "Compare against", "Pushed changes", single commits, and expand/collapse all files. It has no "Latest turn" view and does not detect the base branch by itself, both of which the switch added.
- A leftover `diffViewModes` key in `claude-desktop-extra.json(c)` is ignored.

### Panel tabs switch removed: Anthropic switches its tabbed side panel on itself (thanks @dels07, #407)

- **The Panel tabs switch is gone.** The Code tab's tabbed side panel no longer needs it: Anthropic switches it on per account on claude.ai, and in 3P mode the app always shows it. An account Anthropic has not switched on yet shows the split layout.
- A leftover `panelTabs` key in `claude-desktop-extra.json(c)` is ignored.

### Smaller fixes

- **Sessions in the sidebar** no longer writes a false "no Search row" warning to the log. The row itself was always placed under Search.
- **Quick Entry docs:** if you do not use Quick Entry, clear its shortcut in Settings -> Desktop app and GNOME stops asking for a hotkey at launch.
- **Install check for Nix** after a release no longer fails on GitHub's limit for calls without a token.

## 2026-12-24

### Computer Use on other compositors with the wlroots protocols (#400)

- **New switch, off by default:** Settings -> Extra -> Computer Use -> Options -> **Use wlroots-bridge on other Wayland compositors**, for Wayland compositors other than sway, Hyprland, niri and Umbriel that offer the wlroots protocols (measured on labwc and Owlbox). Claude can then type and click in native Wayland apps, take screenshots and list and activate windows there. Restart to apply; not used on GNOME or KDE ([details](docs/computer-use.md#wlroots-bridge-on-other-wayland-compositors)).
- **What such a session does not get,** as on niri and Umbriel: screenshots are not filtered by app, clicks are not checked against the window under them, and there is no Escape stop key (a custom Stop shortcut works). Cloud Cowork and Dispatch are offered the computer tools there too.
- **With the switch off** nothing changes. Where `wlroots-bridge` could serve the session, Settings -> Extra -> Computer Use and `claude-desktop --diagnose` say so and name the switch. On a desktop named sway or Hyprland whose variable did not reach the app, the same two places say so.
- **24-bit screenshots in `wlroots-bridge`:** screenshots and zoom work where the compositor offers only a `BGR888` / `RGB888` screencopy format, as wlroots does with the GLES2 renderer on NVIDIA's driver (patrickjaja/wlroots-bridge#4). Checked by unit tests, not on NVIDIA hardware.

### Quick write: choose between Anthropic's version and this package's (#394)

- **A choice where both versions exist** (KDE Plasma 6.6+, GNOME 48 to 50): Settings -> Desktop app -> Quick write -> rainbow Extra button -> "Who provides Quick write on this desktop". Saved per desktop, applied by a restart. Without a choice nothing changes: this package's version on KDE Plasma, Anthropic's on GNOME ([details](docs/quick-write.md#choosing-the-version)). `claude-desktop --diagnose` says who provides it and who chose.
- **This package's version on GNOME 48 and newer**, the only one on GNOME 51. Hold F8 (Dictate), F9 (Speak) or F7 (Type). GNOME asks once for the keys and once for keyboard control, and shows its orange sharing symbol for some seconds when a text is inserted. Your previous clipboard content comes back after that, and never over something you copied since. Escape does not cancel while you speak; Cancel Quick write does ([details](docs/quick-write.md#quick-write-on-gnome)). New patch: [`fix_quick_write_hud_host.nim`](patches/linux/fix_quick_write_hud_host.nim).
- **Quick write on Umbriel (1.1.0+) and Wayfire (0.10+).** On both, apps do not see a Quick write key pressed on its own while Quick write is on. Wayfire needs three of its plugins; the panel shows the command ([details](docs/quick-write.md#umbriel-and-wayfire)). niri is not switched on in this release.
- **The switch that turns Anthropic's version on early** is also there on KDE Plasma 6.6+, once you choose Anthropic's version.
- **Not tested yet:** GNOME 49; a signed-in account on any desktop but sway; a physical keyboard and microphone.

### Quick write: your own keys

- **Settings -> Extra -> Custom Shortcuts -> Quick write keys** sets the keys you hold in this package's version: left or right Ctrl, Shift and Alt, two of them, or a function key; on GNOME function keys and combinations. What each desktop can take: [table](docs/quick-write.md#your-own-keys). On X11 and in Anthropic's version the keys stay the ones in Anthropic's menus. A key a desktop cannot use stays saved for your other desktops, and a key that one of your own bindings has is refused by name, on Hyprland also one inside a submap.
- **Cancel Quick write on X11:** the key no longer reaches the app when you press it while you hold the Quick write key. With `Ctrl+K` set, a "k" was typed into the document.
- **Password fields:** if the cursor moved into a password field before the text is inserted, nothing is typed.
- **Screen lock on sway:** locking while Claude cleans up a dictation discards it, as on the other desktops, and a screen locker that has ended no longer counts as a locked screen.

### Arch package: `libgcc` and `libstdc++` replace `gcc-libs` (#402)

- **Arch / AUR / pacman repo:** the package now depends on `libgcc` and `libstdc++` instead of `gcc-libs`. Arch removes `gcc-libs` with its next gcc release ([news](https://archlinux.org/news/gcc-libs-to-be-replaced-by-libgcc-libstdc-etc-by-next-gcc-release/)); a package that still names it can no longer be installed on a system without it. The two packages are the ones the shipped programs link, on x86_64 and aarch64. Nothing changes for the `.deb`, `.rpm`, AppImage and Nix packages.
- **Two checks so a distro-side change like this shows up early:** the Arch package test now fails when a library the shipped programs link belongs to a package that `depends` does not name itself (`scripts/check-arch-depends.sh`), and a weekly run installs the latest published packages with the README commands on Ubuntu, Debian, Fedora, Rocky Linux, Arch (pacman and AUR) and Nix, and opens an issue when one fails.

## 2026-12-23

### AUR PKGBUILD

- **Source URLs are derived** from `pkgver` and a new `_upstreamrel` (the GitHub release number), so a version bump changes only those variables, `pkgrel` and the checksums.
- **The PKGBUILD is about half as long.** The desktop entry ships in the release tarball, the layout checks run once when the tarball is built, and the comments are shorter; the installed package is the same.

### Upstream v19.56994.1

- **Quick write on GNOME: Anthropic's own version.** Anthropic now has its own Quick write for Wayland, on GNOME 46 to 50 and KDE Plasma, and switches it on per account. On GNOME, and on KDE Plasma below 6.6, this package now leaves Quick write to it; the version for GNOME installs a GNOME Shell extension ([details](docs/quick-write.md#anthropics-version-on-gnome)). KDE Plasma 6.6+, sway and Hyprland keep the version of this package, also when Anthropic's is switched on for you: only one of the two ever starts. `claude-desktop --diagnose` says which one serves your desktop.
- **Double tap to keep dictating** (new from Anthropic, switched on per account) is offered on X11 and in Anthropic's own version, not on KDE Plasma 6.6+, sway and Hyprland.
- **Cancel Quick write** also works in Anthropic's version for GNOME and KDE, and ends a dictation kept on by a double tap.
- **Patches re-fitted** for the new build: Computer Use, Escape stops Computer Use, Quick write on Wayland, Custom Shortcuts, custom models, Auto-fix authors, session-start dialog, title bar, keep awake, local agent mode and the exit fix for built-in MCP servers.
- **Apps Computer Use must not touch are also recognised by the program they start.** Anthropic's list (part of it now comes from its servers) and the apps you or your organization denied name programs, so flatpaks, snaps, AppImages and apps whose desktop entry has another name were missed. Apps you allowed stay allowed unless they are on such a list; one that is gets refused from Claude's next action on. What Claude may do in an allowed app does not change.
- **Quick write drops everything when the screen locks** (KDE Plasma, sway, Hyprland), as Anthropic's own version does: a request in progress or an open card is discarded, not only a held key.
- **Two forced feature keys dropped** (`quietPenguin`, `chillingSlothLocal`): upstream removed both features.
- **Extra -> Deployment** lists nine new managed-settings keys, among them `strictPluginOnlyCustomization` and `screenThemesEnabled`, and no longer the three upstream removed (`allowOptionalClientAuth`, `chatAdvancedFileAnalysisEnabled`, `sessionRetentionHold`).
- **GrowthBook catalog** in the `.jsonc` template: 1,761 flags (94 new, 116 gone).
- **Not on Linux (compiled out upstream):** keeping the display awake and locking the screen while Claude works, and screen themes.

### Quick write on GNOME: a switch for Anthropic's own version

- **Settings -> Desktop app shows a Quick write heading with the rainbow Extra button on GNOME** (and on KDE Plasma below 6.6), also while Anthropic has not switched its Wayland Quick write on for your account. Its panel has a switch, off by default, that turns Anthropic's version on early ([details](docs/quick-write.md#switching-anthropics-version-on-early)). Your account still needs Quick write itself, and GNOME Shell 46 to 50.
- **While Dictate anywhere is on, Claude installs Anthropic's GNOME Shell extension** and asks for one log out and in. If Dictate anywhere is already on in the profile, that happens as soon as the switch applies. Switching off does not remove the extension; the panel gives the command.
- The switch is the same entry as flag `3834698282` under Settings -> Extra -> Anthropic. A value in `claude-desktop-extra.jsonc` locks it.
- KDE Plasma 6.6+, sway and Hyprland keep this package's own version and do not show the switch.

### Theme picker: Ctrl+Shift+T opens only the gallery

- **While the Theme picker is switched on, Ctrl+Shift+T no longer also triggers Anthropic's new "Reopen Closed Session" or "Reopen Closed Window".** Both stay in the File menu. With the Theme picker off, the key is Anthropic's alone.
- Inside the browser preview pane, Anthropic's "reopen closed tab" still runs together with the gallery.

### Custom Shortcuts on KDE Plasma

- **Function keys and changed keys work.** On KDE Plasma (Wayland) only one function key worked per app, and a changed one stayed dead while the old key kept firing. Each action now has its own key, a new key replaces the old one at once, and Plasma no longer asks.
- **A key that is taken says by whom**, for example "Ctrl+F9 is taken by KWin: Toggle Present Windows (Current desktop)", instead of being shown as registered. Keys of Claude's own, such as Quick Entry's, are never taken.
- **New example keys:** `Ctrl+Alt+Q` for Cancel Quick write and `Ctrl+Alt+J` for Stop Computer Use. `Ctrl+F9` and `Ctrl+F10` belong to KWin on a stock Plasma.
- **After the update,** a key you had changed or cleared earlier can stay blocked. Clear it once in System Settings > Keyboard > Shortcuts > Claude, and keep Quick Entry's ([details](docs/custom-shortcuts.md#global-keys-on-kde-plasma)).

### NixOS: the KDE and GNOME bridges run

- **Computer Use and Quick write on NixOS with KDE Plasma 6.6+, and Computer Use on NixOS with GNOME Wayland, use the bundled bridges.** `kwin-portal-bridge` and `gnome-portal-bridge` asked for a system loader NixOS does not have, so KDE fell back to `spectacle` screenshots, Quick write on KDE was refused and GNOME needed a bridge of your own. The Nix package now gives both the store's loader and libraries, including the ones `kwin-portal-bridge` only opens when a subcommand needs them. `.override { gnome-portal-bridge = ...; }` stays as an option for your own build.
- The Nix check in CI starts all four bridges and resolves every library the dynamic ones name, and `claude-desktop --diagnose` reports a bridge that cannot run with its real cause on NixOS too.

## 2026-12-22

### Settings -> Extra: Computer Use has its own page

- **Settings -> Extra -> Computer Use**, directly below Cowork (Linux): a **Status** section (policy note, this desktop, session use, SSH, screenshots, "Reset screen sharing") and an **Options** section with the Computer Use switches.
- **Settings -> Extra -> Cowork (Linux)** holds Cloud Cowork (device key, TPM access), the local Cowork VM (KVM access) and "How Cowork chooses where a task runs".
- Every switch keeps its key and value.

### Computer Use in Code sessions: opt-in switch

- **Settings -> Extra -> Computer Use -> Options -> Computer Use in Code sessions** (off by default) lets Code sessions on this computer use Computer Use where Anthropic has it switched on for chats only. Without it such a session is refused with "Computer use is not available here right now".
- On overrides Anthropic's rollout flags `2461748452` and `3676943315`; off removes both overrides. Your organization's Computer use setting, the managed `computerUseEnabled` setting and the app approval still apply.
- After an override is cleared, the flag switches on the Anthropic page and the drawn-cursor row show your account's value at once, also when the page is opened again before a restart.

### Custom Shortcuts: a key that stops Computer Use

- **New action "Stop Computer Use"** (Settings -> Extra -> Custom Shortcuts, or `claude-desktop --trigger-shortcut stop-computer-use`): a key of your own that stops Computer Use while Claude is working, as Escape does. Also for desktops where Escape does not stop it, such as GNOME and niri. Global only, unbound by default; Escape itself is unchanged.

### Custom Shortcuts: a key that cancels Quick write (#394)

- **New action "Cancel Quick write"** (Settings -> Extra -> Custom Shortcuts, or `claude-desktop --trigger-shortcut cancel-quick-write`): a key of your own that cancels a running Quick write on X11 and Wayland, for desktops where another program owns Escape. Nothing is typed and nothing is stored, whether you are still holding the key, the dictation is being cleaned up, a request is being written or a card is open. Global only, unbound by default; on sway and Hyprland bind the command in the compositor. Escape itself is unchanged.

### Computer Use on Umbriel (thanks @ToRvaLDz, #398)

- **Computer Use works on Umbriel sessions.** The app chose `wlroots-bridge` only when it saw the socket of sway, Hyprland or niri, so on Umbriel it said "no first-party bridge for this desktop". It now recognises `UMBRIEL_SOCKET` too, and `claude-desktop --diagnose` names the bridge. As on niri, screenshots show the whole screen, and "Escape stops Computer Use" and Quick write are not available. The glow and Anthropic's drawn cursor are shown there as on niri.

### Quick write on Wayland (#394)

- **Dictate, Speak and Type in any app.** Anthropic's Quick write (hold a key, speak, the text is typed at the cursor) is X11-only upstream. It now works on Wayland with sway, Hyprland and KDE Plasma 6.6+, and is turned on under Settings -> Desktop app -> Quick write. Patches [`fix_quick_write_wayland.nim`](patches/linux/fix_quick_write_wayland.nim) and [`fix_quick_write_settings_icon.nim`](patches/linux/fix_quick_write_settings_icon.nim), guide: [docs/quick-write.md](docs/quick-write.md).
- **What you notice per desktop.** KDE asks once for keyboard control; without it a dictation ends as a copy on the clipboard, and Speak and Type ("Write for me") do not run. The desktop accessibility switch is on while Quick write is on. A rainbow "Extra" mark in the settings section lists what differs on your desktop and offers setup steps. On sway, no script may reload the configuration while a Quick write key is held: a fault in sway can end the session ([details](docs/quick-write.md#quick-write-on-sway)). As on X11, the text is copied instead of typed where the field cannot be read.
- GNOME follows in a later release; other Wayland desktops keep Anthropic's refusal. `CDB_QUICK_WRITE_WAYLAND=0` switches it off, and `claude-desktop --diagnose` has a "Quick write" section.
- **Computer Use on Hyprland and sway.** On Hyprland a request of a particular length no longer freezes the desktop for 1.5 seconds. The help text of "Escape stops Computer Use" was wrong for sway: with sway's default keyboard grouping Escape still reaches your apps.
- Thanks to @OmiChrome, whose pull request #395 brought the first working dictation on KDE Plasma Wayland.
- **Typing survives another program turning the accessibility switch off.** Quick write only copied the text from then on, for apps started after that. Every hold now turns the switch on again when it finds it off (sway, Hyprland, KDE Plasma).

### Transparent window: overlapping text and dark bands on 19.39161 (thanks @sidlikesgrapess, #396)

- **Text no longer runs through page headers** (Explore, Artifacts, Scheduled, Plugins). Their header ground is hidden, so the page showed through the tabs once scrolled; it is now masked away at the header's lower edge, following the scroll. On Plugins, the header height is the one upstream measures.
- **Claude Duet panes no longer overlap the chat.** Tasks, Make and an opened session lie over the chat and hid it with a solid ground. The covered layers, which upstream marks `[inert]`, are now hidden. The dark band under Duet's top bar is gone; the messages fade out there instead.
- **A side pane that covers the chat stays readable.** In a narrow window, or with a pane expanded, the pane lies over the chat; the covered chat is now hidden instead of showing through the pane.
- **Dark bands cleared:** the Meetings header, its shadow and the scrim behind its input; the Code side panel's tab strip and browser address bar; in-flow `bg-ground` fills such as the box behind the last step of a Duet task. Dialogs, menus, cards and sticky bars stay solid.

## 2026-12-21

### Nix: Quick Entry and bundled pages load again (#392)

- **Electron 45 from nixpkgs.** The Nix package now runs Electron 45, so Quick Entry, About, find-in-page and the main window's own page load again.
- **A Nix build refuses an Electron major other than upstream's.** A mismatch now fails the build instead of shipping a package that cannot show its pages.
- **CI launches the Nix build** and checks that its bundled page loads.

## 2026-12-18

### Upstream v19.39161.1

- **Patches re-fitted** for the new build: Computer Use (the tool handler takes the tool-use id as a 6th argument, the drawn pointer's glide planner an arrive-by budget, screenshots report their monitor, the tools/list cache key gained a segment) and custom models (Agent SDK 0.3.352 snapshots a query's options before reading them; the model check now reads that snapshot).
- **Upstream pages load from `claude-ui://bundle` now, always.** Upstream dropped its `uiSchemesLatched` switch: the main window, About and the other bundled pages no longer load from `file://`. The transparent main window, About -> Extra and themes on the bundled pages recognise the new address.
- **Extra -> Deployment** lists the seven new managed-settings keys: `codeModeWithSandboxEnabled`, `disableSshTerminalPersistence`, `threadFolderAccessEnabled`, `artifactsEmbeddedVideosEnabled`, `artifactsCertifiedQueriesEnabled`, `artifactsCertifiedQueriesPlugin` and `mcpScheduledTaskConnectorLimits`.
- **GrowthBook catalog** in the `.jsonc` template: 1,783 flags (70 new, 90 gone).
- **Limited on native Wayland (upstream's choice):** the new tool that lets Claude look at a design or slide deck it made (pictures of its slides or artboards) is not offered there, and the design guidance leaves out the step that uses it. It renders in a hidden window, which native Wayland does not draw; under XWayland and X11 it is offered.
- **Not on Linux (compiled out upstream):** Computer Use's new "browser at tier full" mode (acting inside the user's own browser, uploading files to a page) is off in the Linux build, and it knows only macOS and Windows browsers.

## 2026-12-17

### Settings dialog, Jira page and theme picker on v19.28495.1 (thanks @dels07, #385)

- **Extra settings pages render inside the dialog again.** claude.ai's Settings dialog is now a CSS grid whose content pane sits in a `display: contents` wrapper that measures 0x0, so Extra took over the header row (with the Close button) instead of the pane: the nav disappeared and upstream's settings showed as a narrow column. A `display: contents` box now counts as the size of what it renders.
- **The Jira page and the theme picker load again.** Once upstream's `uiSchemesLatched` security latch is set (a GrowthBook gate the app saves in its config), its default-session request filter cancels `file://` pages (`ERR_BLOCKED_BY_CLIENT`). The Jira view stayed blank and transparent over the content area and took its clicks (likely what looked like Settings crashing), and Ctrl+Shift+T opened an empty window. Both pages now load in their own in-memory session that refuses permission requests and downloads (the Jira page's video controls offer no fullscreen or download button; the page's own Download stays). A failed Jira page load is logged and removes the view.
- **Jira page videos open in the zoom view again.** A video in a description or comment showed the browser's own controls, which took the click, so the zoom view never opened. It now shows a play icon, and a click opens the zoom view, where it plays.

### System info in the side panel (thanks @dels07, #386)

- Added [`add_feature_system_info.nim`](patches/community/add_feature_system_info.nim): a **System** section after **Changes** in a local Code session's side panel shows CPU, memory and disk use as bars. **Show more** adds use per thread, load, CPU temperature (°F by default; °C in the **Temperature unit** row), swap and disk size. It refreshes every 2 s while the window is visible. Settings -> Extra -> Community Features -> Code -> **System info in the side panel** (off by default, applies live); the `.jsonc` keys `systemInfo` and `systemInfoTempUnit` lock it. Guide: [docs/system-info.md](docs/system-info.md).
- The System section is removed (and stops polling) when upstream unmounts its anchor, no sample is taken for a hidden or minimized window (pop-outs keep the page "visible"), and drag-state classes are no longer copied from the Connectors card; idle cores no longer read 100% when the kernel counts their idle time as iowait.

## 2026-12-16

### Standalone customCss without an active theme (#380)

- **Top-level `customCss` now applies without an active theme.** Setting `customCss` (string or array of strings) in `claude-desktop-extra.jsonc` / `.json` with `"activeTheme": ""` or omitted injects those raw CSS rules across app windows without applying theme token or element overrides, and updates live via `themeWatch` / `--reload-theme` and when reverting to Claude default.
- **Verified Code tab selector.** Live inspection in the Code tab confirmed `.epitaxy-root .epitaxy-summary-card-control-text { display: none !important; }` hides the "Edited N files" summary card cleanly with no leftover borders or spacing.

### Upstream v19.28495.1

- **Patches re-fitted** for the new build: `fix_dock_bounce` (the attention request now takes a session and can flash a floating window), `fix_native_frame` (the title bar overlay color gained a pop-out tint; both blends stay off in the integrated title bar), `fix_profile_window_title` (upstream locks the title through a wrapper), the session-start always-allow dialog (the permission broker was split into collaborator classes), auto-archive grace, custom models (Agent SDK 0.3.347 env copy) and the built-in MCP browser env (one allowlist copy left in the bundle).
- **Second Claude window.** The window that the new Window menu and the new-window shortcut open now has upstream's hidden title bar with drawn buttons. With the native title bar or the no-window-controls mode (or a transparent main window) it follows that mode like the pop-outs do.
- **Removed `fix_focus_follows_mouse_raise`.** Upstream now moves focus into the window's view without activating the window, which is what the patch did for focus-follows-mouse desktops (anthropics/claude-code#75905; read from the code, still to be confirmed on KWin). 37 Linux patches remain.
- **Extra -> Deployment** lists the six new managed-settings keys: `artifactsClaudeWebSearchEnabled`, `duetEnabled`, `earlySessionStart`, `inferenceBedrockHelperOutput`, `inferenceBedrockWebSearchEnabled` and `windowTitleNamesEnabled`.
- **Limited on native Wayland (upstream's choice):** claude.ai screen sharing (`copperLarkI`) offers no screen picker there, and the Window menu hides Keep on Top and Bring All to This Display. Computer Use app and screen grants are answered only on this computer under Wayland, not from another device.

## 2026-12-15

### Remote Control next to custom models (#379)

- **One side per session.** Claude Code refuses Remote Control in a session that does not talk to api.anthropic.com directly, so a Code session has either custom models or Remote Control. The side is decided each time the session's Claude Code starts: a session on a custom model keeps custom models; a session started for Remote Control (from the phone or claude.ai) or whose user asked for it runs without them; every other session runs with custom models as before.
- **Turning Remote Control on** in a running session on a Claude model restarts it without custom models (conversation kept, its background shell commands stop), then Remote Control connects; during a running turn that happens when the turn has ended, the toggle shows it as connecting until then. The transcript says so. In a session on a custom model the toggle is answered with a notice that names the model.
- **New switch** on the Models page, **Prefer Remote Control in new sessions** (off by default, `preferRemoteControl`): with the app's own "Remote Control on by default" setting, new sessions on a Claude model start without custom models. With it off, that setting changes nothing for sessions with custom models.
- **Clearer text.** A custom model picked in a session that runs without custom models is refused with a text that names Remote Control. The Models page limit note, [docs/custom-models.md](docs/custom-models.md#remote-control) and the troubleshooting entry describe the either/or rule.

## 2026-12-13

### Ollama context check on the Models and Deployment pages (#377)

- **Why.** Ollama runs a model with a small default context (often 4,096 tokens) unless it is raised, and the context cannot be set per request. The app's requests are far larger, so newer models answer "the prompt is longer than the context length" and older ones cut the prompt and answer nonsense, while the Models page **test** still reported success.
- **Models page.** After a successful **test** of a keyless or local provider, the line names the context Ollama runs the tested model with, and warns at 48,000 tokens or less (a Code session's request is about 47,000) or below the model's declared size. It also says how much of the model runs on the CPU.
- **Deployment page.** With a gateway on this computer, a line under **Gateway base URL** shows Ollama's version and each loaded model's context, with a warning below 32,000 tokens and a **check again** button. Only a gateway on `localhost`, `127.0.0.0/8` or `[::1]` is asked, without its key; a server that is not Ollama shows nothing.
- **Recipe.** [docs/cookbook/ollama.md](docs/cookbook/ollama.md) now puts the context first for both routes: the two ways a too-small context shows, how much each use needs, the model copy with `PARAMETER num_ctx` as the fix that needs no restart, and measurements on an 11 GB graphics card (a Chat answer in about 5 s; an 8B Llama 3.1 does not manage the tools).
- **How.** One shared probe (`js/ollama_probe.js`, embedded by [`add_feature_extra_settings.nim`](patches/core/add_feature_extra_settings.nim)) asks Ollama's `/api/version` and `/api/ps`: no credentials, no redirects, 64 KiB and 3 s at most. New IPC channel `cdb-deploy:ollama`, which takes no address from the page.
- **Custom models:** third-party mode is now recognised in named profiles too (userData `Claude-<profile>-3p`), so the Models page no longer says the models are in the Code picker there.

## 2026-12-12

### Local models in Chat and Cowork: the 3P route with Ollama, documented (#377)

- **Ollama recipe.** [docs/cookbook/ollama.md](docs/cookbook/ollama.md) now starts with the choice of route: the Code tab next to Claude (custom models), or Chat, Cowork and Code on Ollama through third-party inference with Ollama as the gateway. The new section gives the values to set, a three-file setup for a second profile that needs no login, the Deployment page steps, and what to expect (request sizes, the Cowork VM, speed on a CPU, thinking).
- **Models page.** The limits note now says that custom models do not reach Chat, and links to Extra -> Deployment for running Chat and Cowork on your own models.
- **Deployment page.** The gateway auth scheme list offers only `bearer` and `x-api-key`, the values this build accepts (`auto` made the app reject the configuration). A stored value that a list no longer offers is shown as "not accepted by this build" instead of an empty field.
- **Third-party inference guide.** Gateway rules corrected for v19.9903.1: base URL without `/v1`, plain http on loopback only, a key is required, Chat is on by default and `desktopHome` selects the surfaces; 3P logs are under `~/.config/Claude-3p/logs/`.

## 2026-12-11

### Custom models work again with current Claude Code, plus Ollama and providers without a key (#377)

- **Routing moved into the app.** Claude Code 2.1.339 and later load no external code, so the preload that routed custom-model requests never ran and a session on a custom model went to Anthropic with an id it does not know. The app now runs a small local forwarder (`js/custom_models_gateway.js`, inside the app's main process, on a Unix socket only your user can open; no network port). Local Code sessions send their model requests to it: custom models go to their provider with its key, everything else goes on to Anthropic unchanged. The new sub-patches E and F in [`add_feature_custom_models.nim`](patches/community/add_feature_custom_models.nim) add the variables to the SDK's own env copy and guard model switches; `custom_models_preload.js` and `routes.json` are gone.
- **What changes for users.** While custom models are on, Remote Control is not available in Code sessions (Claude Code refuses it for any session that does not talk to api.anthropic.com directly); custom models are for local Code sessions only; a custom model never reaches Anthropic: a session that is not routed fails with "The custom model X cannot run in this session", a routed one asking for a removed model gets the forwarder's "is no longer configured" answer; if another gateway is configured, custom models are not listed and the Models page says why. With the switch off the forwarder is not started, and a saved session that names a custom model is refused with a pointer to Settings -> Extra -> Models. The Models page lists these limits under the switch.
- **Context sizes.** A model can be declared 200k or 128k besides 1M; the smallest declared size applies to all custom models not listed as 1M (a model listed at 200k is now really treated as 200k by Claude Code). When a provider's "prompt exceeds the context" error comes with a prompt larger than the declared size, it is reported as "prompt is too long", so Claude Code compacts and retries; a provider with a smaller real context than declared shows its own error. Two model ids that differ only by case or a `[...]` suffix cannot both be configured.
- **Providers without a key.** A per-provider box "This endpoint needs no API key" sends no key header; a provider that has neither a key nor the box is still refused.
- **Ollama.** New preset "Ollama (local)" (base URL `http://localhost:11434`, no key, 128k) and the recipe [docs/cookbook/ollama.md](docs/cookbook/ollama.md). A Code session's request is about 45,000 tokens, so a local model needs a GPU or comparable hardware.
- **Census lexer and AGENTS.md.** `scripts/census_lex.py` now reads a regex literal that follows a comment correctly; `AGENTS.md` names the forwarder module instead of the old preload.

### Computer Use: app text is data, more key names on ydotool

- The accessibility tools (`app_ax_find`, `app_list_windows`, and the results of `app_click` / `app_type`) now quote control names, values, window titles and app ids the way Anthropic's own app tools do: `<`, `>`, control and invisible formatting characters (bidi, zero-width) are escaped, and the text sits in a `DATA-ONLY` block with a new random tag per result. The tool descriptions say this text is data, never instructions. `app_list_windows` returns its JSON list inside that block. Details: [docs/computer-use.md](docs/computer-use.md#read-app-controls-through-accessibility-experimental).
- The accessibility tools withhold the text of more fields. Labels such as "License key", "Security code", "Verification code", "CVV", "OTP", "Credentials" and the word for password in more languages count as secret, matching the rule in Claude Desktop 19.9903.0, and so does a field with an empty name whose attached label (the AT-SPI `labelled-by` relation, common in GTK and Qt forms) reads like one. Such a field reports `value_redacted` instead of its text. Ships in all four bridges through `cu-atspi`.
- The ydotool fallback route on Wayland accepts the key names Anthropic's key vocabulary folds: `windows` / `win` (Super), `lctrl` / `lcontrol` / `rctrl` / `rcontrol` (Ctrl), `lshift` / `rshift` (Shift), `option` (Alt) and `del` (Delete).

### Computer Use: the glow and drawn cursor match Anthropic's current ones

- On sway, Hyprland, niri, KDE Plasma and GNOME (Wayland) the "Claude is using your computer" overlay now draws Anthropic's current look, a static 4 px orange rim at the screen edge, with or without the drawn cursor; no pulsing or blurred glow is left. `CU_OVERLAY_X11_PULSE_MS` no longer has an effect.
- The drawn cursor on those Wayland desktops glides to a click target only while somebody is at the computer, as Anthropic's does on X11 (sub-patch 10e hands Anthropic's own presence check to `js/cu_wl_glow.js`); otherwise it jumps there and the click does not wait. Settings -> Extra -> Cowork (Linux) -> Computer Use describes both.

### Automated `/update` pull requests

- When a release run fails before publishing, `auto-update.yml` runs `/update <version>` headless in a container with a read-only token, re-runs the gates, and opens a draft pull request (verification table, session report, "Needs maintainer sign-off" list). Merging it triggers the release via `auto-update-release.yml`.
- Needs the repository setting "Allow GitHub Actions to create and approve pull requests" and the secret `CLAUDE_TOKEN_CI`; without the setting, the branch is pushed and the tracking issue links to open the PR by hand. Start or smoke-test by hand with `gh workflow run auto-update.yml -f version=<version> [-f mode=smoke]`.
- The run also checks out the seven Computer Use repositories (`cu-atspi`, `cu-overlay`, `cu-abort-watch`, `x11-bridge`, `wlroots-bridge`, `gnome-bridge`, `kwin-portal-bridge`). When an upstream change needs an adjustment there, the session commits in them and the publish job pushes those commits to each repository's `main` with a per-repository deploy key (secrets `BRIDGE_KEY_<NAME>`), only when that repository's own checks are green; the PR body lists them under "Bridge commits". They ship with the next release.

## 2026-12-10

### Upstream v19.9903.0 compatibility update

- Updated patches, Computer Use runtime helpers, test harnesses, and baselines for **Claude Desktop v19.9903.0** (Electron 45.7.0, Claude Code CLI 2.1.341, Agent SDK 0.3.341).
- **Patch & CU runtime re-fits:** updated [`fix_updater_state_linux.nim`](patches/linux/fix_updater_state_linux.nim) (outer `heldForAdmin` ternary), [`add_feature_window_transparency.nim`](patches/community/add_feature_window_transparency.nim) (`getDefaultWindowOptions(a.props)` pop-out arg), [`add_feature_auto_archive_grace_ion.nim`](patches/community/add_feature_auto_archive_grace_ion.nim) (`var` declarations and top-level `var` alias resolution in Rolldown-built `ion-dist`), [`fix_computer_use_linux.nim`](patches/linux/fix_computer_use_linux.nim) (`4h` nested win32 guard, `15d` comma-separated `xd` local, `17f` extracted dialog-tracking helper), [`js/cu_linux_executor.js`](js/cu_linux_executor.js) (new `claude-ui-generated://page/cu-glow/` and `mkdtemp` glow window URLs), and [`js/cu_handler_injection.js`](js/cu_handler_injection.js) (`app_read_element` lock exemption and `\p{Default_Ignorable_Code_Point}` display-name guard).
- Refreshed the GrowthBook flag catalog (`1,751` entries, `CATALOG_EXPECTED = 1751` in [`js/growthbook_overrides.js`](js/growthbook_overrides.js) and [`docs/claude-desktop-extra.jsonc`](docs/claude-desktop-extra.jsonc)), **Extra → Deployment** schema (`274` `flatKey`s and all 8 `inferenceProvider` options incl. `anthropicAws`, `anthropicGoogleCloud`, `mantle` in [`js/extra_settings_main.js`](js/extra_settings_main.js)), `baseline/*` audits, and strict predicate/refusal census baselines.

### Sessions in the sidebar (thanks @dcelasun, #374)

- Added [`add_feature_sidebar_sessions.nim`](patches/community/add_feature_sidebar_sessions.nim): a **Sessions** row right after **Search** in the Chat and Code tab sidebars (manageable in **Edit sidebar** — both Code modal and Chat inline edit — and **More**) opens the full list with **Active** and **Archived** tabs (`/recents` on Chat, `/epitaxy/sessions` or `/code/sessions` on Code). Settings -> Extra -> Community Features -> Code -> **Sessions in the sidebar** (off by default, applies live); the `.jsonc` key `sidebarSessions` locks it. Guide: [docs/sidebar-sessions.md](docs/sidebar-sessions.md).

### Extra -> Community Features UI

- Collapsed large configuration sections (**Jira issue tracker**, **Code session instructions**, **Trusted Auto-fix PR authors**) behind **Configure** / **Edit** toggles in **Settings -> Extra -> Community Features** (auto-expanding Jira when enabled unconfigured).

### Configurable Code session instructions limit (thanks @VitzS7, #372)

- Raised the default **Code session instructions** limit from `20000` to `50000` characters and made it configurable via `codeSessionInstructionsMaxChars` (`1000`-`500000` in `claude-desktop-extra.jsonc` or `.json`, `.jsonc` wins, invalid values keep `50000` with a row warning). The editor's `maxLength` and status line follow the active limit. Guide: [docs/code-session-instructions.md](docs/code-session-instructions.md).

### Upstream v18.57950.2 compatibility update

- Updated patches, test harnesses, and baselines for **Claude Desktop v18.57950.2** (Electron 45.6.1, Claude Code CLI 2.1.341, Agent SDK 0.3.341).
- **Patch & harness re-fits:** updated [`add_feature_allow_non_anthropic_models.nim`](patches/community/add_feature_allow_non_anthropic_models.nim) (sub-patch E dotted `supportedFeatures()` callee), [`add_feature_auto_archive_grace.nim`](patches/community/add_feature_auto_archive_grace.nim) (sub-patch G minified `assessRemoval` call), [`add_feature_auto_archive_grace_ion.nim`](patches/community/add_feature_auto_archive_grace_ion.nim) (optional mouse-capture handlers on session-rail `<aside>`), [`add_feature_jira_tracker.nim`](patches/community/add_feature_jira_tracker.nim) (sub-patch B `.peek()` / `LocalSessionManager` await), [`add_feature_session_start_always_allow.nim`](patches/community/add_feature_session_start_always_allow.nim) (scope matcher export lookup to `apiSrc`), [`add_growthbook_overrides.nim`](patches/core/add_growthbook_overrides.nim) (wider setter tail span), [`fix_computer_use_linux.nim`](patches/linux/fix_computer_use_linux.nim) (`4f` registration wrapper, `15d` `clipboardIsBack` preamble), and [`fix_renderer_gone_suppressed_log.nim`](patches/linux/fix_renderer_gone_suppressed_log.nim) (nested `clean-exit` sibling-deaths guard), plus `scripts/census_lex.py` (CJS module wrapper + `...` spread before regex) and the affected `community`/`linux` test harnesses.
- Refreshed the GrowthBook flag catalog (`1,694` store-consulted flags, numerically sorted in [`js/growthbook_overrides.js`](js/growthbook_overrides.js) and [`docs/claude-desktop-extra.jsonc`](docs/claude-desktop-extra.jsonc)), **Extra → Deployment** schema (`261` `flatKey`s in [`js/extra_settings_main.js`](js/extra_settings_main.js)), `baseline/*` audits, and strict predicate/refusal census baselines.
- Retired [`fix_quick_entry_ready_wayland.nim`](patches/linux/fix_quick_entry_ready_wayland.nim) (`38` Linux / `12` core / `30` community = `80` total patches): upstream v18.57950.2 now natively waits on `did-finish-load` on Ozone Wayland instead of `ready-to-show` (verified in headless `sway`).

## 2026-12-09

### Code session instructions (thanks @VitzS7, #371)

- Added [`add_feature_code_session_instructions.nim`](patches/community/add_feature_code_session_instructions.nim) (`79 -> 80` patches): a **Code session instructions** editor in Settings -> Extra -> Community Features -> Code. Its text is added to the system prompt of every new Code session, after Anthropic's prompt and the app's own additions and before organization instructions, through the same session option upstream uses for those. Empty by default (= upstream); the `.jsonc` key `codeSessionInstructions` locks it. Side chats do not get it. Idea from [tweakcc](https://github.com/Piebald-AI/tweakcc)'s system prompt customization. Guide: [docs/code-session-instructions.md](docs/code-session-instructions.md).

## 2026-12-08

### Consistent `pkgrel` in AppImage and tarball release filenames (#370)

- AppImage releases (`Claude_Desktop-<version>-<pkgrel>-{x86_64,aarch64}.AppImage`, their `.zsync` files, and `X-AppImage-Version`) and pre-patched tarballs (`claude-desktop-<version>-<pkgrel>-linux{,-aarch64}.tar.gz`) now always include `-${PKGREL}` (including `-1`), matching `.deb`, `.rpm`, and `.pkg.tar.zst` assets. Updated CI packaging/release jobs, [`packaging/nix/package.nix`](packaging/nix/package.nix), [`site/index.html`](site/index.html), and `README.md` auto-update rules.

### Per-profile tray identity (#369)

- Added [`fix_profile_tray_identity.nim`](patches/core/fix_profile_tray_identity.nim) (`78 -> 79` patches, Linux-only): named profiles now show `Claude (<profile>)` in the system tray tooltip (SNI and XEmbed hover) and as a disabled header item at the top of the tray context menu (covering click-to-menu hosts such as GNOME AppIndicator). The default profile is unchanged, and the SNI `Id` stays `Claude_status_icon_1` so OS keyring (`safeStorage`) decryption is preserved.

### About dialog & Help menu: Claude Desktop Extra identity (#366)

- Added [`add_feature_about_extra.nim`](patches/core/add_feature_about_extra.nim) (`77 -> 78` patches, Linux-only): **Help → About Claude** now shows a **Claude Desktop Extra** rainbow-accented card below **Get support** with the installed release tag and package format (`cdb-release.json`, click-to-copy) plus **GitHub** and **Website** links, and the **Help** menu includes a **Claude Desktop Extra** entry directly below **About Claude**.
- Follow-up (#366): removed the redundant **Help → Claude Desktop Extra** menu item; the identity card stays in **Help → About Claude**.

### Community themes: ark-hangar, neon-rain and ink-seal (thanks @TT1nKer, #367)

- Prebundled three dual light/dark community themes into **Settings -> Extra -> Themes** and the <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd> Theme Picker (bringing the built-in catalog to `141` palettes and `50` backdrops), alongside their standalone configs under [`themes/`](themes/): `ark-hangar` in **Gaming** ([`js/gaming_themes.json`](js/gaming_themes.json), [`js/backdrop_scenes.js`](js/backdrop_scenes.js); see [`themes/ark-hangar/NOTICE.md`](themes/ark-hangar/NOTICE.md)), `neon-rain` in **Scenes** ([`js/scene_themes.json`](js/scene_themes.json), [`js/backdrop_scenes.js`](js/backdrop_scenes.js)), and `ink-seal` in **Common** ([`patches/core/add_feature_custom_themes.nim`](patches/core/add_feature_custom_themes.nim)).
- Deduplicated `ark-hangar`'s embedded backdrop image from four inline copies down to one (~1.3 MB -> ~330 KB, works offline and under CSP in both 1P and 3P modes), removed `neon-rain`'s duplicate `darkSvg`, and gave `ark-hangar`'s scrollbar rules `!important` so they win over the theme engine's defaults.

## 2026-12-05

### Upstream v18.35363.2 compatibility update

- Updated patches and baselines for **Claude Desktop v18.35363.2** (Electron 45.6.1, Claude Code CLI 2.1.335, Agent SDK 0.3.335).
- **Upstreamed Linux `ion-dist` org-plugins path & platform ternary:** Anthropic now ships `linux:"/etc/claude-desktop/org-plugins"` and the `linux` mount-path branch in `ion-dist.asar`. Retired [`fix_ion_dist_linux.nim`](patches/linux/fix_ion_dist_linux.nim) (`78 -> 77` patches).
- **Main-webview `clean-exit` recovery upstreamed:** upstream now recovers unexpected `clean-exit` renderer exits (`NNa(e)` and `clean-exit` grace in `render-process-gone`). Retired sub-patches A & B from [`fix_renderer_clean_exit_reload.nim`](patches/linux/fix_renderer_clean_exit_reload.nim) (issue #287), keeping sub-patch D's unresponsive-watchdog `SIGKILL` escalation on Linux (issue #299).
- **Patch & test re-fits:** updated [`fix_computer_use_linux.nim`](patches/linux/fix_computer_use_linux.nim) (`13g` screenshot suffix text, `cu_glow` `show()` destructuring, `15b` tools/list cache key), [`fix_quick_entry_cli_toggle.nim`](patches/core/fix_quick_entry_cli_toggle.nim) (string telemetry argument), and [`add_feature_session_start_always_allow.nim`](patches/community/add_feature_session_start_always_allow.nim) (`startGates` condition), plus the Computer Use `linux` test harnesses and strict predicate/refusal census baselines.
- Refreshed the GrowthBook flag catalog (`1,555` store-consulted flags, numerically sorted in [`js/growthbook_overrides.js`](js/growthbook_overrides.js) and [`docs/claude-desktop-extra.jsonc`](docs/claude-desktop-extra.jsonc)), **Extra → Deployment** schema (`248` `flatKey`s in [`js/extra_settings_main.js`](js/extra_settings_main.js)), `baseline/*` audits, and `docs/patches.md` / `site/index.html` (`77` patches).

## 2026-12-04

### Custom themes & Transparent window: clear hub chat scroll canvas

- Live `claude.ai` conversation pages now render the scroll canvas as `[data-claude-chat-column]` / `[data-autoscroll-container]` with an un-gated `background: var(--ground) local` rule, alongside masked `in-data-cds-dock-masked:bg-ground` dock wrappers and `.dframe-content-inner::before`'s 1 px top divider strip. Cleared those surfaces under `[data-engine-backdrop-on]` in [`add_feature_custom_themes.nim`](patches/core/add_feature_custom_themes.nim) and in [`js/window_transparency.js`](js/window_transparency.js) so custom-theme animated backdrops and **Transparent window** show through the right canvas again.

## 2026-12-03

### Upstream v18.19841.1 compatibility update

- Updated patches and baselines for **Claude Desktop v18.19841.1** (Electron 45.4.1, Claude Code CLI 2.1.334, Agent SDK 0.3.334).
- **Artifact Apps (`artifactApps`) upstreamed on Linux:** upstream now ships native Linux Artifact Apps (`.vite/build/artifactAppWindow.js`, behind GrowthBook `2701212339` & `3427845534` and non-Snap/Flatpak/AppImage checks). Retired [`fix_artifact_apps_pre_linux.nim`](patches/linux/fix_artifact_apps_pre_linux.nim), `js/artifact_apps_linux.js`, and `js/artifact_app_window_preload.js`, and trimmed [`fix_artifact_apps_linux.nim`](patches/linux/fix_artifact_apps_linux.nim) to the 3 Linux packaging hooks (allowing Snap/Flatpak/AppImage installs, wrapping `--artifact-app=` icon/name overrides with `desktopName`, and aligning `.desktop` `Exec=`/`StartupWMClass` with the `claude` binary name). **Upgrade note:** upstream generates `.desktop` entries as `ArtifactApp_<id>.desktop` (previously `artifact-<id>.desktop` from our Linux runtime); any previously installed artifact `.desktop` shortcuts may need a reinstall from the app.
- **Computer Use Teach Mode removed upstream:** dropped the 11 retired Teach Mode sub-patches from [`fix_computer_use_linux.nim`](patches/linux/fix_computer_use_linux.nim) (`70 -> 59`) and retired `test-cu-teach-gate.mjs`.
- **Quick Entry position shadowing fix:** updated [`fix_quick_entry_position.nim`](patches/linux/fix_quick_entry_position.nim) to fall back to the cursor-display helper when upstream's `else`-block local shadows the outer position variable (preventing `NaN` in `setBounds` on `--toggle`).
- **Jira tracker see-through & sidebar highlight fix:** made the Jira `WebContentsView` alpha-capable (`setBackgroundColor("#00000000")`), hid `.dframe-content-inner` behind the open tracker via `data-cdb-jira-open`, forwarded `seeThrough` theme state so custom-theme animated backdrops and window transparency render seamlessly through the Jira page, and fixed the Jira sidebar row active highlight (`data-selected="focused"` / `--df-selected`) while suppressing stale highlights on other sidebar rows.
- **Bundle split & native KWallet:** upstream moved all 245 managed-config Zod `flatKey:` schemas into `.vite/build/managedConfigSchemas.js` — split out [`add_feature_allow_non_anthropic_models_schemas.nim`](patches/community/add_feature_allow_non_anthropic_models_schemas.nim) to keep **Allow non-Anthropic models** working on those schemas — and moved KWallet cookie decryption into `@ant/claude-native` (`kwalletReadPassword`), dropping `/usr/bin/kwallet-query` from [`fix_host_tool_paths_linux.nim`](patches/linux/fix_host_tool_paths_linux.nim). Updated `apply_patches.py`, `validate-patches.sh`, and `check-predicate-consumers.py` for rolldown-split `*-worker/` directories and direct `exports.<K>=<local>` chunk exports.
- Refreshed the GrowthBook flag catalog (`1,426` store-consulted flags; `js/growthbook_overrides.js`, `docs/claude-desktop-extra.jsonc`), **Extra → Deployment** schema (`245` `flatKey`s in `js/extra_settings_main.js`), `baseline/*` audits, and `docs/patches.md` / `site/index.html` (`78` patches).

### Panel tabs: upstream's own tabbed side panel (thanks @dels07, #364)

- **Panel tabs** now switches the Code tab's side panel to Anthropic's own tabbed mode (the tab row, **+** menu and empty-panel launcher of the macOS app), which v18.19841.1 ships on Linux behind a server gate. [`js/panel_tabs_upstream.js`](js/panel_tabs_upstream.js) sets `sidePanelTabbed` / `sidePanelServed` on each session's side-pane store instead of drawing our own bar. Turning the switch off takes effect after a window reload.
- Custom themes now paint the side panel: [`add_feature_custom_themes.nim`](patches/core/add_feature_custom_themes.nim) overrides a code theme's pane ground (`--code-theme-*-bg`) with the theme background, and the strip end under the panel toggle matches the tab row.

## 2026-11-25

### Jira tracker: Code-tab sidebar scoping & "Edit sidebar" / "More" integration

- Scoped the injected **Jira** sidebar row in [`js/jira_tracker_web_page.js`](js/jira_tracker_web_page.js) to the **Code** tab only (detected via the sidebar's `frameMode` React fiber prop, `aside[data-code-list]`, or `/epitaxy` / `/code` routes), so it no longer appears on the Chat or Cowork tabs; **Ctrl+Shift+J** continues to open Jira from any tab.
- Integrated **Jira** into upstream's **Edit sidebar** dialog on the Code tab (checkbox state persisted per profile as `sidebarPinned` in `cdb-jira-state.json` via `cdb-jira:sidebar-read` / `cdb-jira:sidebar-set` in [`js/jira_tracker_main.js`](js/jira_tracker_main.js) and [`js/extra_settings_bridge.js`](js/extra_settings_bridge.js)). Unchecking **Jira** hides it from the main sidebar and adds it to the **More** flyout menu instead.
- Added fallback sidebar row anchors (`Customize`, `On-call`, `Meetings`, before `More`, `Search`, `New`) so unchecking both `Scheduled` and `Artifacts` in **Edit sidebar** keeps the **Jira** row visible.

### Artifact Apps ("Install as app" Beta) on Linux

- Enabled upstream's **Install as app** (`artifactApps`) feature for artifacts on Linux across all three permission tiers (**Default**, **App Permissions**, and **Full Computer Access**: GrowthBook flags `2701212339`, `3983690295`, `3574866070`) via [`fix_artifact_apps_linux.nim`](patches/linux/fix_artifact_apps_linux.nim) and [`fix_artifact_apps_pre_linux.nim`](patches/linux/fix_artifact_apps_pre_linux.nim).
- Added the missing [`artifactAppWindow.js`](js/artifact_app_window_preload.js) preload and Linux runtime ([`js/artifact_apps_linux.js`](js/artifact_apps_linux.js)): installs XDG `.desktop` entries under `~/.local/share/applications/` and hicolor PNG icons (`256×256` / `512×512`), isolates entries and `--profile=` arguments per profile (`CLAUDE_PROFILE`), swaps `CHROME_DESKTOP` / `app.setDesktopName` strictly around standalone window construction so compositors and panels group installed apps cleanly while preserving `com.anthropic.Claude` portal identity, routes `--artifact-app=<id>` cold-start and second-instance launches, and maps uninstall, "Show in File Manager", icon updates, badge counts and tray keep-alive to Linux.
- Updated `scripts/check-refusal-strings.py` and `baseline/refusal-strings.json` to catch `"on macOS/Windows only"` wording, and corrected the `2701212339` / `3983690295` / `3574866070` descriptions in `docs/claude-desktop-extra.jsonc` / `js/growthbook_overrides.js`.

## 2026-11-23

### Custom Shortcuts: Send queued message now (`send-now`)

- Added **Send queued message now** (`sendNow`, CLI slug `send-now`) to **Settings → Extra → Custom Shortcuts** (`js/custom_shortcuts_main.js`, `js/custom_shortcuts_page.js`, `scripts/claude-desktop-launcher.sh`, [guide](docs/custom-shortcuts.md)). Upstream disables the `Send now` keyboard chord in Code and Chat sessions; binding a key (e.g. `Alt+Enter`) or running `claude-desktop --trigger-shortcut send-now` clicks the newest visible enabled `Send now` / `Send N now` button (`button[data-testid="awaiting-turn-send-now"]`, with fiber and label fallbacks) without stealing focus from the composer.

### Custom Shortcuts: Read aloud latest reply works in Code-tab sessions (#359)

- The **Read aloud latest reply** shortcut now works in Code-tab sessions, not only in Chat. There the newest reply's action bar sits below the transcript, after any card (an Auto-fix offer, an approval or a question card), and has its own Read Aloud button; the shortcut finds that button, ties it to the newest reply, and a second press pauses it. Chat behaviour is unchanged ([guide](docs/custom-shortcuts.md)).

### Settings modal search includes Extra pages and items

- Upstream's Settings search box (`SettingsNavSearch`) now also indexes and displays matching **Extra** sections and items — Themes, Community Features, Cowork (Linux), Custom Models (providers and models), Custom Shortcuts, Anthropic Features, and Deployment keys — jumping directly to and highlighting the selected row (`js/extra_settings_page.js`, `js/extra_settings_page.css`).

### GTA VI theme redrawn

- The palette follows the VI logo's indigo, magenta, coral and orange sunset gradient: a plum night with cream text and a coral-pink accent in dark mode, a golden-hour peach and blush with a magenta accent in light mode. The pink, cyan and gold neon look is gone.
- The spinner is the block VI with a violet rim, a cream keyline and the sunset gradient in six bands; the second flip frame adds a diagonal gleam, like light across a sticker.
- Backdrop scenes redrawn: dark has a striped sunset sun at the horizon, a lit skyline, palms and a water reflection; light has a golden-hour sky, lilac palms and pastel hotels.

## 2026-11-22

### Transparent window: question cards, the session rail and page headers see-through again on 6.28899

- Claude Desktop 6.28899 brought back three dark layers under **Transparent window**: the Code transcript's card slot now paints its backing on `::before` (`before:bg-[var(--epitaxy-transcript-surface,...)]`), the docked session rail (Environment / Context pane) is a `[data-session-rail-flat].pane-ground.bg-surface-2` instead of `.cds-pane-ground`, and Customize wraps its header ground in `[data-cds=Page]`. The `::before` backing and the docked rail now go clear (a floating rail stays solid), and every page header ground inside the frame is hidden except in dialogs (`js/window_transparency.js`).

## 2026-11-21

### Computer Use: Settings shows why it is off or busy

- Settings -> Extra -> Cowork (Linux) -> **Computer Use** now opens with a note whenever a policy keeps Computer Use off on this computer, one entry per policy with who set it and what you can do: your organization's compliance (HIPAA) settings, `computerUseEnabled: false` in the device management settings (or settings that could not be read at start), and an organization's allowed-apps list (present or unreadable; the listed app ids are shown). The allowed-apps entry says what applies to your session: off on Wayland as in Anthropic's build, off on X11 because this build cannot enforce the list per app yet (stricter than Anthropic's build, which does). No policy, no note; **Re-check** updates it ([guide](docs/computer-use.md#when-computer-use-is-off-or-does-not-work)).
- Two more rows under **This desktop**, shown only when they apply: **In use by a session** (another session holds Computer Use, with how to free it) and **Sessions over SSH** (sessions whose Claude Code runs on another computer over SSH cannot use this computer while Anthropic's rule for that is on).
- The policy state is also logged once per change in `claude-patches.log` (`[ExtraSettings] cu-status: policy ...`, states and the list's size only).
- The flag catalog (`docs/claude-desktop-extra.jsonc`) described the organization's allowed-apps list flag `947159281` as an iOS simulator gate; uncommenting it as written turned Computer Use off. It and the denied-apps list flag `259215703` now say what they are and that they are not meant to be overridden.

### Upstream v6.28899.2 (major bump from v5.11492.5; Electron 45.2.1 -> 45.3.3)

Upstream's release notes: [claude.com/docs/cowork/changelog](https://claude.com/docs/cowork/changelog) (v6.6395.0, v6.6395.1 and v6.28899.2 are covered by this entry; Claude Code 2.1.328, agent SDK 0.3.328).

- **22 of 76 patches re-fitted, none removed.** The re-minify (604 -> 696 chunks) reshaped the main-window factory (options are now split between the call site and a builder function), the tray icon selector, the app `ready` handler, the feature-flag merger and store setter, the Code session env copy, the file index and the Setup SPA's chunk layout. No patch was absorbed by upstream.
- **Focus-follows-mouse (`fix_focus_follows_mouse_raise.nim`)**: upstream now routes every window focus handler through one helper that skips inactive windows and already-focused views. The patch keeps what upstream still lacks: no window activation (raise) when an active window refocuses its view, and none from the startup prefocus. Pop-outs of the main view are covered by the same helper.
- **Tray-less desktops (`fix_tray_less_desktops.nim`)**: the shown-instead-of-hidden startup respects upstream's new hidden launch mode for artifact apps (inactive in this build).
- **Computer Use (`fix_computer_use_linux.nim`)**: 14 sub-patches re-fitted (70/70 apply). New upstream policy: when the server sends an organization's allowed-apps list, upstream enforces it per app on X11 and switches Computer Use off on Wayland. This build switches Computer Use off on every Linux session while such a list is present (our tool-call path does not enforce the list per app); without a list nothing changes. Upstream's new per-call refusal for sessions whose Claude Code runs on an SSH host applies on Linux too, and the whole-screen grant of cloud sessions honors the new remote-desktop hold.
- **Custom models (`add_feature_custom_models.nim`)**: upstream now removes `BUN_*` variables from the environment it builds for Claude Code. The filter runs before our injection, so the preload still loads ([baseline/CUSTOM_MODELS_ANCHORS.md](baseline/CUSTOM_MODELS_ANCHORS.md) tracks it).
- **Files quick open (`add_feature_files_quick_open_worker.nim`)**: rewritten for upstream's new file-index table (the ready count became private); space-separated pieces match as before.
- **Auto-archive delay UI in 3P (`add_feature_auto_archive_grace_ion.nim`)**: rewritten for the Setup SPA's new chunk layout (the PR row moved into its own chunk).
- **Settings -> Extra -> Deployment**: 20 new managed-settings keys (237 total), among them `autoModeRules`, `sshHostSandboxUnavailable`, `codeDefaultPermissionMode`, `isArtifactAppsEnabled` and `workAcrossAppsEnabled`.
- **Feature-flag catalog** (`docs/claude-desktop-extra.jsonc`): 879 -> 1150 flags (+290, -19).
- **New upstream entry point**: `package.json` now starts `launcher.js` (a V8 compile-cache loader; our build drops the cache, so it falls through to a plain load), and `index.pre.js` can hand startup to the new `earlyShell.js`, which loads the main bundle only after `ready`. The early shell opts out when the app is started with arguments or on a Wayland session, so it never runs in our packages (the launcher always passes at least one Chromium switch).
- **Upstream on Linux, unchanged by us**: the Android emulator pane works on x64 (arm64 gets Android Studio's manual steps); custom keyboard shortcuts for the app's own actions are rolling out for 1P accounts and do not include Voice mode, New voice chat or Read aloud, so Custom Shortcuts stays; "Install as App" for artifacts, sign-in requests in the built-in browser and the typing hold in browser previews are off in the Linux build; upstream captures cover pictures for Design and Slides cards only under XWayland and X11, not on native Wayland.
- Census baselines refreshed (`baseline/predicate-consumers.json`: Computer Use definition shape re-pinned, 6 new reviewed entries, 3 re-keyed; `baseline/refusal-strings.json`: 24 new strings pinned, 10 stale pins dropped), platform-gate baseline re-audited (no new gate that excludes Linux).

## 2026-11-19

### Transparent window: no dark boxes behind question cards, page headers and side panes; Code transcript fades at the input (thanks @sidlikesgrapess, #353)

- With **Transparent window** on, remaining opaque or second-layer surfaces stayed dark over the frame: the Code transcript's sticky `[data-transcript-cards]` slot behind question and permission cards (`bg-[var(--epitaxy-transcript-surface,...)]` and `dock:bg-surface-1`), the header ground of pages without a `[data-cds=Page]` wrapper (Customize, Artifacts, Scheduled), and docked side panes such as Background tasks (`.tiles-slot` -> `[data-cds=Panel]`). They now go clear inside the frame (the header ground is hidden), while menus, popovers, overlay panes and panels inside assistant messages stay solid.
- The Code transcript scrollport (`[data-epitaxy-transcript-region] [data-autoscroll-container]`) fades out over its last 32px above `--epitaxy-docked-column-height` instead of meeting the input with a hard edge or showing behind the model and mode row, while keeping sticky prompt pills, the scrollbar strip and in-flow question or permission cards un-faded (`js/window_transparency.js`).

## 2026-11-18

### Custom Shortcuts for Voice mode, New voice chat, and Read Aloud (#350, #352)
- Added **Settings -> Extra -> Custom Shortcuts** (between **Models** and **Anthropic**) plus an opt-in **Custom shortcuts** switch in **Community Features** (off and unbound by default; upstream **Desktop app** shortcuts stay untouched), backed by [`patches/community/add_feature_custom_shortcuts.nim`](patches/community/add_feature_custom_shortcuts.nim), [`js/custom_shortcuts_main.js`](js/custom_shortcuts_main.js), and [`js/custom_shortcuts_page.js`](js/custom_shortcuts_page.js) ([guide](docs/custom-shortcuts.md)).
- Supports **Voice mode in current chat** (`voice-mode`), **New voice chat** (`new-voice-chat`), and **Read aloud latest reply** (`read-aloud`) with click-to-record shortcut pills (`[data-keyboard-shortcut-input]`), reserved/conflict/`AltGr` checks, layout-aware X11/Wayland `before-input-event` matching (QWERTZ, non-Latin `Key*` fallback), optional `In-app`/`Global` scope (`electron.globalShortcut` + `org.freedesktop.portal.GlobalShortcuts` probe), and fast `claude-desktop --trigger-shortcut <action>` Unix-socket dispatch (`patches/core/fix_quick_entry_cli_toggle.nim`, `scripts/claude-desktop-launcher.sh`) for compositors without portal support (`sway`, `Hyprland`, `niri`, `river`).

### Transparent window: no darker box round the message input (thanks @sidlikesgrapess, #349)

- With **Transparent window** on, Chat's sticky input container, `ChatComposerDock` slot/card/stack wrappers and notice backings, the square `ChatComposer` shell and chin, and the transcript's bottom fade strips (and in the Code tab the composer column, docked column backing and relative-color fade edge) painted an extra alpha layer or dark gradient over `.dframe-root` once a conversation had messages. They now go clear inside the frame while the rounded input field, notice and approval cards, and the opt-in **Frosted message input** switch keep their ground (`js/window_transparency.js`).

## 2026-11-17

### Custom themes: remove the Lollipop show section
- Removed `js/lollipop_themes.json`, the 12 object-show and kids themes/scenes (`bfdi`, `bfdi-lollipop-pin`, `bfdia`, `idfb`, `bfb`, `tpot`, `bfdie`, `ii`..`ii4`, `numberblocks`) and the `Lollipop` picker/Settings section (`138` bundled palettes and `48` animated SVG backdrops remain).

## 2026-11-16

### Custom models: per-conversation session header and OpenCode presets (#346)
- **Per-conversation session header (`sessionHeader`)**: Added an optional **Session header** setting per provider in **Settings → Extra → Models** and `claude-desktop-extra.jsonc` (`<= 100` chars, reserved auth/framing/prototype keys refused, overridable to empty) plus stable per-conversation UUID forwarding in the preload (`X-Claude-Code-Session-Id` header → `metadata.user_id` session UUID / legacy suffix → lazy per-process UUID) and fresh probe UUIDs on Settings `test` / `detect` requests.
- **OpenCode Go & OpenCode Console (Zen) presets**: Added `opencode` (`https://opencode.ai/inference/anthropic`) and `opencode-go` (`https://opencode.ai/inference/go/anthropic`) presets prefilling `sessionHeader: "x-opencode-session"`, `userAgent: "claude-desktop-extra/1.0"`, and `stripBillingHeader: true`, and taught `/v1/models` parsing to map `limit.context`, `modalities.input`, and `capabilities.reasoning` (`supported: false` / `false`).

### Linux distro themes & Lollipop section (#345)

- **15 minimal Linux distribution themes (`js/linux_themes.json`, new `Linux` section):** adds `arch-linux`, `cachyos`, `ubuntu`, `linux-mint`, `fedora`, `debian`, `nixos`, `opensuse`, `pop-os`, `manjaro`, `endeavouros`, `kali-linux`, `gentoo`, `zorin-os` and `linux-from-scratch` as dual light/dark palettes (`150` bundled palettes and `60` animated SVG backdrops total) with official distro logo SVG spinners and quiet, geometric architectural backdrops (`LINUX_SCENES` in `js/backdrop_scenes.js`), placed right after **Your themes** in <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd> and Settings -> Extra -> Themes.
- **New `Lollipop` section at the end of the picker & Settings (`js/lollipop_themes.json`, `LOLLIPOP_SCENES`):** moves object-show and kids themes out of Gaming (reverting **Gaming & Shows** back to **Gaming** / **Gaming Scenes**) into a dedicated **Lollipop** section (`category: "lollipop"`, also matching legacy `"shows"` / `"kids"`) placed after **Common**.
- **12 animated Lollipop themes:** `bfdi` now delivers Season 1 **Battle for Dream Island** (Firey & Leafy flip spinner, sunlit/starry Goiky meadows & Announcer), while the original Lollipop & Pin theme moves to `bfdi-lollipop-pin` (**BFDI Lollipop and Pin**), joined by `bfdia`, `idfb`, `bfb`, `tpot`, `bfdie`, `ii`, `ii2`, `iii`, `ii4` and `numberblocks` — each with dual light/dark palettes, a two-frame `flip` spinner and animated dual-mode SVG flanks (`js/theme_picker_page.html`, `js/extra_settings_page.js`, `patches/core/add_feature_custom_themes.nim`).

### GitHub alert callouts in the chat (thanks @MatejZeman02, #344)

- A blockquote that opens with `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` or `[!CAUTION]` renders as a coloured callout with an accent bar and a label instead of the literal marker, in every 1P (`claude.ai` / `claude.com`) and 3P (`app://localhost`) chat page (`js/github_alerts_page.js`, inserted by `patches/community/add_feature_github_alerts.nim`; closes #343). Adjacent merged quotes are split into per-alert runs, continuation blocks (`ul`, `ol`, `pre`, nested quotes) keep the accent bar, editable/native nodes (`.ProseMirror`, `.epitaxy-document-prose`, `blockquote[data-alert]`, `[data-reply-quote-block]`) and inline `<code>` stay untouched, and switching the feature off restores the literal markers in place.
- Settings -> Extra -> Community Features has **GitHub alert callouts** (off by default, applies live) and **Alert icons** (off by default). The `.jsonc` keys `githubAlerts` / `githubAlertIcons` lock them.

### Custom models: adaptive thinking for Claude 4.6+, Fable 5.x and Mythos 5.x behind a compatible endpoint (thanks @aliveoutside, #342)

- Adaptive Claude models (Opus/Sonnet 4.6+, Haiku 5+, Fable 5.x and Mythos, bare or gateway-prefixed/dotted like `anthropic/claude-fable-5-2` or `anthropic/claude-opus-5.5`) served through an Anthropic-compatible endpoint now receive `thinking: {type: "adaptive"}` and unmapped effort (`low..max`, capping `xhigh -> max` on 4.6 / Mythos preview unless the provider configures its own `effort` list or `effortMap`) instead of `budget_tokens`, while light requests without thinking keep both omitted (`js/custom_models_preload.js`).
- On the always-thinking models that reject `{type: "disabled"}` (Fable 5.x, Mythos 5+, Haiku 5+, Opus/Sonnet 5.5+), mode Off omits `thinking` and keeps effort (`thinking: false` omits both); on 4.6..5.0 models it sends `{type: "disabled"}` without `output_config`. Settings -> Extra -> Models **detect** (`cdb-cm:effort-probe`) probes adaptive Claude models with `{type: "adaptive"}` (`js/custom_models_main.js`), and `claude-mythos-*` joins `ANTHROPIC_FAMILY_RE` so custom aliases never shadow subscription Mythos sessions.

## 2026-11-15

### Cloud Cowork device key: explain `row_pk_no_row` and `row_pk_directory` when TPM is accessible (#341)

- Settings -> Extra -> Cowork (Linux), `claude-desktop --diagnose` and the Computer Use docs now explain that `claude.ai` registers a newly created TPM device key only when the **Cowork** tab (or Connected devices on `claude.ai`) loads (`row_pk_no_row` while still on Chat), and distinguish transient network/TLS lookup failures (`row_pk_directory`) from unaccessible TPM state (`js/extra_settings_main.js`, `scripts/claude-desktop-launcher.sh`, `docs/computer-use.md`, `docs/troubleshooting.md`).

### Transparent window: clear sub-2x sidebar and transcript scroll-layer backings (#340)

- Clears the opaque `local` scroll-layer backgrounds (`[data-own-scroll-layers]` on `.dframe-nav-scroll`, `.own-scroll-layer`, `.own-scroll-layer-in-host` and `.epitaxy-own-scroll-layer`) that `claude.ai` paints on `< 2x` displays when no frosted-glass backdrop is active, keeping the sidebar and conversation panes see-through while dialogs, menus, popovers, elevated cards and collapsed-sidebar peek popovers stay solid (`js/window_transparency.js`).
- Maps `--df-web-sidebar-bg` and `--cds-fizzy-lake-color-sidebar` onto `--bg-200` (`--bg-300` under `[data-darker]`) so custom themes without an animated backdrop keep their sidebar palette inside `.dframe-nav-scroll` when **Transparent window** is off (`patches/core/add_feature_custom_themes.nim`).

### Message input appearance: opt-in frosted Chat composer switches (thanks @Reymarch995, #339)

- New **Frosted message input** (`transparentChatComposer`) and **Frost only the input field** (`frostedReplyField`) switches under Settings -> Extra -> Themes -> Message input appearance and Settings -> Extra -> Community Features -> App and window (both off by default, live-applied across active themes or stock, locked when set in `claude-desktop-extra.jsonc`).
- **Frosted message input** replaces Chat's opaque footer/side backings with a translucent, blurred outer composer panel matching the input field's native corner radius while keeping approval cards, borders and editor controls intact; **Frost only the input field** keeps the outer wrapper clear and confines frost to the inner rounded field.

### Animated backdrops: clear Chat input backing and glass bounds (thanks @Reymarch995, #338)

- Clears Chat's opaque bottom/side backing strips, pseudo-element shadows and outer square composer blur while an animated backdrop is active (`data-engine-backdrop-on`), keeping the frosted-glass surface on the rounded input field and restoring the original solid backing when backdrops are turned off (#337).

### Custom themes: live animated SVG backdrops, frosted glass, GTA I-VI series and 20 scene themes (#336)

- **Animated SVG backdrops and frosted-glass panels across Chat, Cowork and Code:** brings the animated SVG backdrop and frosted-glass surface engine from Anthropic's [Claude Code interface mods](https://code.claude.com/docs/en/plugins/mods/interface#put-a-backdrop-behind-the-conversation) (`data-engine-backdrop`, `data-engine-glass`, `--engine-glass-*`) to the entire desktop app - Chat, Cowork, Code and pop-out windows - with no plugin required (`js/backdrop_scenes.js`, `js/backdrop_injector.js`). Animations pause automatically when the window is hidden or `prefers-reduced-motion` is active.
- **6 new GTA themes (`gta-i` through `gta-vi`) + authentic Gaming & Shows HUDs & backdrops:** adds `gta-i`, `gta-ii`, `gta-iii`, `gta-iv`, `gta-v` and `gta-vi` (Vice City pink-cyan neon) to the **Gaming & Shows** section with dual light/dark palettes, custom SVG spinners and official game HUDs/sprites (`js/gaming_themes.json`, `js/backdrop_scenes.js`):
  - **GTA I:** authentic top-down 1997 city blocks with tiled sidewalks, yellow curbs, green park, navigation arrow, Yellow Motorola Pager (`GTA` LCD), top-right peaked-cap cop-head wanted bar + green pixel `$34240` cash + `x1*5` + 4 pixel hearts, and a looping blue-and-white Police Cruiser chasing a checkered yellow Taxi (plus a matching 2-frame Police Cruiser flip spinner).
  - **GTA II-VI:** GTA II `¥`/`Z`/smiley Respect-o-Meter, cop heads, `$58420` + Z-Type/police cruiser chase; GTA III Uzi/clock/cash/6-star corner HUD + north-marked radar; GTA IV/V GPS routes, `VINEWOOD` ridge & dollar counters; GTA VI Ocean Drive hotel marquee & flamingo neon.
  - **Classic & Fantasy Gaming:** Super Mario NES `MARIO`/`WORLD`/`TIME` pixel HUD, PlayStation 2 translucent crystal towers, Game Boy DMG-01 Tetris `SCORE`/`LEVEL`/`LINES`/`NEXT` panel, Final Fantasy royal-blue ATB menu window, Zelda ruby heart containers + magic meter + Rupee counter, Warcraft portrait unit frames + Hearthstone rune, and Bulma's Dragon Radar with HP/KI gauges.
- **Battle for Dream Island (`bfdi`) theme & Gaming & Shows section (#334, thanks @kuznix-code):** adds `bfdi` with dual light/dark palettes (Goiky sunlit meadows & Golden Gates by day; starry purple Yoyleland, Yoyleberries & Yoyle Mountain by night), a dual-mode animated SVG backdrop featuring Lollipop (BFB) and upright Pin, and a two-frame `flip` Lollipop & Pin duo spinner (`124` bundled palettes, `34` animated backdrops). Renames the **Gaming** section/scene group to **Gaming & Shows** (`Gaming & Show Scenes`) and matches both `"gaming"` and `"shows"` when filtering or bucketing themes.
- **20 new Animated Scene themes (`js/scene_themes.json`):** bundles all 20 scenes from Anthropic's `theme-examples` (`honu-lagoon`, `koi-mosaic`, `halftone-dawn`, `halftone-dusk`, `plotter-tide`, `plotter-tide-night`, `dither-dunes`, `dither-dunes-night`, `paper-garden`, `paper-garden-kraft`, `night-reef`, `snow-pines`, `braille-stars`, `teletext-clouds`, `vector-range`, `departure-board`, `blueprint`, `deep-water`, `aurora`, `ember`) as full dual light/dark themes, each with its own unique centered monochrome spinner, `honu-lagoon` <-> `night-reef` light/dark twin pairing, and fitting default scenes for all 84 community themes.
- **Responsive sidebar-aware backdrops & GTA/community spinner polish:** adds viewport/sidebar layout tracking (`js/backdrop_injector.js` `.cdb-flank-l`/`.cdb-flank-r`/`.cdb-flank-lt`/`.cdb-flank-rt`, `width="3200"` full-bleed bands, window-control HUD clearance `y >= 62`, reduced center veil opacity `0.48`), eliminates SVG `transform` / CSS keyframe collisions across all gaming scenes, anchors palm/tree pivots, upgrades `gta-iii`..`gta-vi` spinners to two-frame `flip` sprites with >= 2.6:1 dark-mode rim contrast (also brightening `warcraft`/`gta-i`/`gta-ii`), and re-centers four community spinners (`hexa34c`, `vesper`, `zenbones`, `tokyo-night-moon`).
- **Live Backdrop selector in `Ctrl+Shift+T` and Settings -> Extra -> Themes:** a new **Backdrop** bar (`activeBackdrop` in `claude-desktop-extra.jsonc`) lets you follow the active theme's scene (`""`), turn backdrops off (`"off"`) while keeping your color palette, or mix and match any of the 33 animated scenes over any theme live.
- **Works together with Transparent window:** when both an animated backdrop and the **Transparent window** Community switch are active, `[data-engine-backdrop]` carries the window alpha (`1 - windowTransparencyLevel`, updating live with the Transparency slider) while `.dframe-root`, `.dframe-sidebar` and header grounds stay clear so alpha layers never stack (`js/window_transparency.js`).
- **Community contributions welcome:** these animated backdrops are our first pass and we will keep polishing them over upcoming releases - feel free to build your own themes (dual light/dark palettes, animated SVG backdrops, custom SVG spinners) and open a PR!

## 2026-11-14

### Upstream 5.11492.5

- **Validated against 5.11492.5** (Electron 45.2.1, `@anthropic-ai/claude-agent-sdk` 0.3.325): all 74 main-bundle patches and 3 `ion-dist` patches apply cleanly; nothing was absorbed upstream.
- **Settings -> Extra -> Deployment** lists the four new managed keys (217 total): `autoModeClassifierModel`, `builtinBrowserClientCertificateHosts`, `deploymentLogo`, and, locked (`internal-only`), `enforceConsoleSignInOrgList`.
- The GrowthBook flag catalogue in `claude-desktop-extra.jsonc` covers 5.11492.5 (879 flags: 26 new across 5.11492.0–5.11492.5, 1 removed `4185841952`).
- Refusal-string baseline refreshed for the expanded `failIfUnavailable` schema description; platform-gate, feature-flag, and `ion-dist` baselines updated.

## 2026-11-13

### Upstream 5.11492.0

- Re-fitted for the re-minified build: allow non-Anthropic models, custom models, auto-archive grace, own-release update check and the Linux Computer Use patch. Nothing was absorbed upstream.
- Refusal-string baseline refreshed (reworded keychain connector error, which names the Linux keyring requirement).

### Computer Use: read app controls (accessibility) - stable numbers, waiting, more actions

- **Element numbers stay put.** With the experimental accessibility switch on, a control keeps its `[N]` across listings of its window for the whole task. Before acting, the control is checked to still be the one that was listed; a re-created control is found again only when that is unambiguous (same accessible id and name, or a unique role and name), otherwise the tool says so and sends nothing.
- **Results say whether anything was sent:** refused before sending (safe to retry), or sent but not confirmed.
- **`app_ax_find` can wait** (at most 15 s) for a control to appear, go or change state, and can look inside one container, limit depth, list only containers (outline) or include plain text.
- **More actions:** `app_click` can bring a control into a state (checked, unchecked, expanded, collapsed, selected) and reports when it already was; new `app_focus` and `app_scroll` (scroll into view); `app_type` sets a slider's or spin button's value from a number. A bridge without these features keeps the four earlier tools. See [Computer Use](docs/computer-use.md#read-app-controls-through-accessibility-experimental).

### Jira issue tracker in the main window, opt-in (thanks @dels07, #333)

- New Community switch **Jira issue tracker** (Settings -> Extra -> Community Features -> Code, off by default). A **Jira** row in the sidebar, or Ctrl+Shift+J, opens a page over the content area: your Jira Cloud tickets (Assigned to me / Reported by me, a project filter, free JQL and named saved queries), a read-only detail panel (description, inline images and video with a zoomable viewer, attachments with **Save to Downloads**, the last five comments and a Details card), status changes from a menu, subtasks as expandable rows under their parent, Board / Backlog sections and moves from the project's Jira board, a **Board** view with drag-and-drop between the board's columns, and **Send to agent**, which starts a new Code session in a folder you pick (its own worktree in a git repository) with the ticket in the first message. Untrusted folders ask first in a native dialog.
- Needs your Jira Cloud site, Atlassian email and an API token (classic or scoped), stored encrypted with the system keyring per profile; requests go only to your site and `api.atlassian.com`. Setup and limits: [docs/jira-tracker.md](docs/jira-tracker.md) (new patch `add_feature_jira_tracker`).
- **Board** view: the columns of the project's Jira board; drag a card to change its status (one fitting transition runs, several ask which, none or only ones that need fields send the card back with the reason). Board and Backlog moves read Jira's backlog again until the ticket shows in its new place.
- The page follows the claude.ai theme, custom themes included, while it is open. In light themes, secondary text is clamped to a readable lightness and opacity; dark themes keep their colours.
- Token scopes in Settings: an **i** beside the token field lists the scopes a scoped token needs, and **Test connection** names the token type and checks tickets, Board and Backlog, board columns and (Scrum) sprints, with the scopes each failed check probably lacks.
- Send to agent asks before every send: a native dialog shows the folder, the permission mode and the exact first message (ticket text is untrusted), Cancel is the default. Changing the Jira site clears the saved token so it is only ever sent to the site it was saved for; switching the tracker off or saving new credentials drops the cached board and attachment data; and a pending sidebar scan no longer brings the Jira row back after the switch is turned off.
- Known gaps: fixed 260 px board columns; the shared Extra settings styles of the Jira row can fall below AA contrast in light themes (separate fix); the native folder picker and trust dialog follow the system theme.

## 2026-11-12

### Computer Use: the glow and the drawn cursor on KDE Plasma and GNOME Wayland

- **KDE Plasma 6.6+ (Wayland)** gets the same "Claude is using your computer" glow as sway, Hyprland and niri, with Anthropic's drawn cursor when that is on: a click-through layer-shell overlay drawn by `kwin-portal-bridge overlay`, on the monitor Computer Use works on. It needs the `kwin-portal-bridge` build that carries the overlay (its `doctor` reports `capabilities.overlay` and `capabilities.session_overlay_opt_out`); the screen-sharing session then starts without the bridge's own glow, so there is never more than one. The bridge keeps the overlay out of every screenshot. An older or custom `KWIN_PORTAL_BRIDGE_BIN` keeps drawing its own glow, as before.
- **The "Claude is using your computer" badge** is drawn on the sway, Hyprland, niri and KDE Wayland overlay like on Anthropic's glow: it flashes in the centre of the screen and slides to the top-right corner over 6 seconds each time Claude takes Computer Use (not with reduced motion), when the bridge build draws it. A screenshot taken while it is up is captured with the whole overlay hidden, so the badge is never in what Claude receives.
- **Show the glow while Claude uses the computer** now also turns the glow off on KDE Plasma and GNOME Wayland with those bridges. See [Computer Use](docs/computer-use.md).
- **Screenshots from a `COWORK_SCREENSHOT_CMD`, from spectacle (KDE) or from Electron's screen capture no longer contain the drawn arrow or its press ring** (they are hidden for the capture like for the bundled bridges). On X11 the monitor list the captures use is refreshed when a monitor is plugged in, removed or changed, instead of staying stale for the session.
- **GNOME Wayland** gets the glow, Anthropic's drawn cursor and the badge too, drawn by `gnome-portal-bridge overlay` as click-through XWayland windows (GNOME Shell has no layer-shell), on the monitor Computer Use works on. It needs the `gnome-portal-bridge` build that carries the overlay (its `doctor` reports `capabilities.overlay`) and XWayland. The glow is static there, hidden in the Activities overview and below GNOME Shell's dialogs and notifications. GNOME cannot leave the overlay out of a screen capture, so all of it is hidden for each screenshot (up to 150 ms wait, normally 50 to 65 ms) and Claude's screenshots contain none of it; the glow blinks briefly at each screenshot.
- **The first screenshot of a Computer Use lock no longer shows the glow or the badge on the sway, Hyprland and niri overlay.** A screenshot taken before the overlay had come up now holds its appearance back until the capture is done (no added wait), and a screenshot taken between the overlay's show and its answer hides it as usual.

### Computer Use: emoji typed on sway, Hyprland and niri

- **Characters outside the Basic Multilingual Plane (emoji, U+1D11E) arrive intact in Chromium and Electron apps on sway, Hyprland and niri.** Those apps keep a typed key's character in 16 bits on native Wayland, so the bridge's key-by-key typing cut U+1F600 to U+F600. Such characters are now pasted through the clipboard (Ctrl+V, clipboard restored afterwards) while the rest of the text is still typed; a terminal in front, or a front window Claude cannot name, keeps the old typing. Other desktops are unchanged. See [Computer Use](docs/computer-use.md).

### Computer Use: clicks after an app restart land where Claude aimed

- **After the app restarts in the middle of a session**, Claude's clicks, scrolls, drags and moves before its next screenshot are read in the size its screenshots of that monitor have (for example 1430x804 for a 1920x1080 monitor at scale 1.6), on every session type and on KDE Plasma Wayland. They were taken as screen positions (Code sessions and local Cowork) or divided by the scale factor (KDE Plasma Wayland, cloud sessions, teach mode), so they landed short and towards the top left on every monitor whose screenshots are scaled down. The same applies right after `switch_display`, on the newly chosen monitor. A point outside that size is refused with "Take a screenshot first", as is a click whose screenshot size cannot be told yet; Claude then takes a screenshot and goes on. `claude-patches.log` has a `no screenshot yet in this app run` line for each such click.
- **The same in cloud sessions and teach mode:** a click whose screenshot size cannot be told yet (KDE X11 with spectacle before the bundled `x11-bridge` said whether it masks) is refused with "Take a screenshot first" there too, instead of being divided by the scale factor. `app_ax_find` before any screenshot reports positions in the size the next screenshot will have also where screenshots keep the full size (`COWORK_SCREENSHOT_CMD`, spectacle on KDE X11).

### Computer Use: monitors with the same name

- **Code sessions and local Cowork on X11, sway, Hyprland, niri and GNOME Wayland:** two monitors with the same name (both "Unknown Display" in a VM, two identical monitors) are told apart as "Unknown Display" and "Unknown Display (2)", as Anthropic's own code names them; the second one was unreachable by name with `switch_display`. With two or more monitors each screenshot now names the monitor it shows and the others, the note the `switch_display` description tells Claude to read. Monitors with unique names read as before.

### Profiles: a named profile no longer overwrites the default profile's OS entry points state

- **Multiple profiles:** each profile keeps its own `os-entry-points.json` (whether the OS entry points are on, and the account and organization the GNOME search provider shows). Upstream wrote it to `~/.config/Claude` from every profile, so a named profile replaced the default profile's account and organization, or switched its search results off. The default profile and 3P mode write where they did. See [Profiles](docs/profiles.md).

### Computer Use: long texts on X11, GNOME screenshots after a session restart

- **X11:** typing allows time in proportion to the text instead of a flat 15 seconds, and when the bundled `x11-bridge` is stopped part-way (the time ran out, or the keyboard layout changed mid-text) only the rest is typed, never the whole text again. An `x11-bridge` without that report behaves as before.
- **GNOME Wayland:** when a screenshot has to start the screen-sharing session first, it starts it before hiding the glow, so the glow is not hidden while GNOME's consent dialog is open and the capture follows the hide at once.

### Custom themes apply to pop-out windows (#331)

- **"Open in new window" now shows your theme.** A popped-out Code session, chat or project (any window the app pops out of the main window) uses the active theme in the matching light or dark variant and follows live theme switches, config reloads, light/dark flips and clearing the theme; its window background and, where the pop-out has app-drawn caption buttons, their overlay follow the theme; the themed loading spinner shows there too. Content from other sites inside a pop-out, artifact pop-ups opened by an artifact itself, and the in-app browser's pop-ups stay as they are.
- After clearing a theme the caption symbols return to the stock colors.

### Transparent window, title bar modes and profile names in pop-out windows

- **Transparent window: pop-out windows follow the main window.** With the Transparent window switch on, a popped-out Code session, chat, project or artifact window is see-through like the main window, also where it has an OS frame (native Wayland), and the Transparency slider changes it live. Pop-outs stay opaque whenever the main window is (switch off, native titlebar). A transparent pop-out opens with the window manager's frame, so it keeps its close and minimize buttons.
- **The Code tab's session view is see-through too.** Transcript, composer and the new-session page share the one see-through layer with the rest of the window instead of staying solid, in the main window and in pop-outs.
- **Session rail and floating cards:** the docked session rail and the side panes are part of the see-through layer instead of a solid box, while cards that float over the transcript (the session rail in a narrow window, notices above the composer) keep a solid ground so nothing shows through them. A pop-out's header follows the Transparency slider.
- **Embedded pages stay readable.** Pages embedded in the app, such as artifacts, previews and other sites, keep an opaque backing in a transparent window, so their text never sits directly over the desktop.
- **Native and bare title bar modes apply to pop-out windows:** they open with the window manager's frame instead of drawn caption buttons.
- **Named profiles:** pop-out windows carry the profile name in their title (`Claude (work)`), like the main window.

## 2026-11-11

### Transparent window: no empty strip in the header

- **Transparent window:** a transparent window has no window buttons, and the header no longer keeps the empty strip reserved for them.

### Computer Use: no screen-share dialog after a failed capture, Stop sharing on Ubuntu, the dock of a maximized window, X11 title bars

- **sway, Hyprland, niri, river and GNOME Wayland:** a screenshot whose bridge capture fails tells Claude it failed and that taking it again once is reasonable; a second failure in a row in the same turn tells it to stop and tell you (naming `claude-patches.log` and `COWORK_SCREENSHOT_CMD`), and a GNOME portal session that could not start is reported with its own advice. It no longer falls back to Electron's own capture, which on Wayland raised the desktop's screen-share picker (GNOME's "share your screen" dialog) and blocked the tool call until someone answered it. On GNOME a screen-cast frame that does not arrive in time is waited for once more first. X11 keeps that silent fallback, and `COWORK_SCREENSHOT_CMD` still overrides. A capture still running when the turn ends is stopped with it, on X11 too (no image after the turn).
- **Stop sharing is noticed at once on Ubuntu.** Its GNOME session runs with umask 0002, so the bridge's folder in `$XDG_RUNTIME_DIR` was group-writable and was not watched; the stop was noticed only at the next action. Inside your own private runtime folder the app now sets it to 0700 and watches it. A folder another account could write to is still not watched.
- **Docking a maximized Claude window:** when the window manager applies the un-maximize only after the dock (GNOME Wayland, about 1 in 14 turns) and the window comes back large over the app Claude works in, the dock size is asked for once more, by the window manager's own late resize when it comes; a dock that still does not hold is logged as a `[claude-cu] dock:` line.
- **X11 with a reparenting window manager (xfwm4 and others):** a click on an approved app's title bar, its buttons or its border is allowed like a click in the window; it was refused as landing on a bare window number. The bundled `x11-bridge` resolves a frame point to the window's app, also for window managers that nest the client deeper; the invisible shadow margin of client-side-decorated windows no longer counts as the window, and it looks through windows that do not take clicks (Claude's "Claude is using your computer" glow), so panels, docks and the desktop behind the glow are judged as themselves. A window that names no app is still refused, now with the explicit "no grant can cover it" message. Claude's own title bar is still recognised as Claude's. See [Computer Use](docs/computer-use.md).

### Upstream 5.1231.2

- **Re-fitted to the new release** (Electron 45.2.1, Claude Code 2.1.321; fitted against 5.1231.0, released as 5.1231.2, which passes unchanged): the Computer Use enable gates and glow setter, the renderer recovery pair (upstream's reason filter now returns a verdict; the SIGKILL fallback sits in upstream's shared kill helper, so it also ends a stalled renderer behind the "reload limit reached" error card, and after our kill upstream reloads at once), the updater idle state (now carries a "held on low data" variant), the Quick Entry command-line toggle (the shortcut registration gained a screen-locked callback, which is passed through) and the tier-pin check of the non-Anthropic models switch.
- **Computer Use follows the new `computerUseEnabled` policy key**: a managed `computerUseEnabled: false` turns Computer Use off on Linux as it does on upstream's platforms; unset or `true` leaves it available.
- **The drawn cursor in the Computer Use glow works on X11.** When upstream turns it on (server flag `1916550538`), the glow on X11 with a compositing manager becomes a thin rim and an arrow glides to each target before the real pointer follows and a press ring plays, as with upstream's own Linux X11 backend. The real pointer stays visible. With the flag off, and on every other session, the glow and all input are unchanged. To try it now, switch on **Drawn cursor in the glow** on Settings -> Extra -> Cowork (Linux) and restart.
- **Non-Anthropic gateway models**: upstream's `/v1/models` discovery now filters through the gateway validator the switch already guards, so the separate discovery guard is gone. The build fails if discovery stops going through that validator.
- **Trusted Auto-fix PR authors**: upstream now also requires the signed-in `gh` account to have push access to the repository before Auto-fix arms; this applies to PRs from listed authors too (they report `no_push` otherwise).
- **Settings -> Extra -> Deployment** lists the new managed keys (213): `computerUseEnabled`, `remoteFileDownloads`, `organizationAnnouncement`, `allowStandardUserUpdates` (macOS only), and, locked, three more reserved Docs/Slides/Designs keys and the browser-extension policy keys (`ExtensionSettings`, `NativeMessagingAllowlist`, `NativeMessagingBlocklist`, `NativeMessagingUserLevelHosts`). `entraScope` is retired upstream and removed.
- The GrowthBook flag catalogue in `claude-desktop-extra.jsonc` covers 5.1231.0 (854 flags: 79 new, 2 removed).
- New upstream, behind server flags and without a platform restriction: Chrome Web Store extensions in the built-in browser, with Linux native-messaging host folders (`/etc/claude-desktop/native-messaging-hosts`, Chrome's own). Upstream keeps them off while the app runs with `--no-sandbox`, which AppImage launches and `CLAUDE_DISABLE_SANDBOX=1` do.

### The GitHub connector binary is shipped where the app runs it (5.1231.x)

- Upstream 5.1231 ships `github-mcp-server` in `resources/app.asar.unpacked/` and starts it from there. The repack now keeps every file upstream ships unpacked, with its file mode, and the build fails if one is lost.

### Computer Use in cloud sessions on GNOME Wayland, niri and river, screenshots inside action batches (#326)

- Cloud Cowork, Dispatch and chats linked to this computer work on desktops that cannot tell which window is in front or under the pointer (GNOME Wayland, and niri and river where the compositor gives no window positions). Clicks were refused as landing "on the desktop shell" and typing as "no app is frontmost". These sessions now follow the whole-screen rules Anthropic's own Wayland code uses: once at least one app is approved, clicks and keystrokes go to whatever is on screen, except Claude's own windows: a click aimed at one is discarded by Anthropic's own input guard, which the Linux backends arm around every input they send on GNOME Wayland, niri, river and the fallback Wayland paths (where that guard does not exist, an X11 session without the bundled x11-bridge, the click is refused). A read-only approval still blocks input, nothing is allowed before an app is approved, typing is refused while Claude's own window has keyboard focus, and input is refused while one of Claude's dialogs is open. `list_granted_applications` lists "Entire screen" there. X11, sway, Hyprland and KDE Plasma Wayland keep the per-app check, and on niri and river input is still refused while an unapproved app is in front.
- A screenshot taken inside a batch of actions reports its monitor and size, so with two or more monitors it is no longer rejected as taken on monitor "display undefined", and the click after it no longer fails with "coordinate could not be scaled" (every backend except KDE). A screenshot without a chosen monitor uses the default monitor, on GNOME the shared one.
- What Claude is told about access on GNOME says the session cannot tell which window is in front or under a point. `claude-patches.log` gets one `[claude-cu] no window info: <backend> (<reason>)` line per task when a backend answers without window info. See [Computer Use](docs/computer-use.md).

### Computer Use screenshots on X11 show the approved apps under the glow (#327)

- Cloud Cowork, Dispatch and chats linked to this computer: masked screenshots on X11 no longer come back as one solid colour while the "Claude is using your computer" glow is up. The bundled `x11-bridge` looks through Claude's own glow and teach overlay (new `--ignore-window`, honoured only for Claude's own click-through overlay windows), so the approved apps show with the glow's rim over them as on screen; other apps stay masked.
- On X11 without a compositing manager (i3, openbox, xfwm4 with its compositor off) the glow is no longer shown: Electron drew it as an opaque black screen there. `x11-bridge doctor` reports `capabilities.compositing`; the glow stays off while it is false or unknown, a compositor stopped between tasks is noticed when the next task starts (a glow already shown is closed at once), and `claude-patches.log` says so once. Teach mode on X11 still needs a compositing manager. See [Computer Use](docs/computer-use.md).
- Builds fail when the bundled `x11-bridge` lacks these `doctor` capabilities (`scripts/check-bridge-contract.sh`, run by local builds and CI).

### Computer Use in Code sessions and local Cowork takes the Computer Use lock

- On X11, sway, Hyprland, niri and GNOME Wayland, Code sessions and local Cowork tasks take Anthropic's Computer Use lock like every other session type: at the first Computer Use action of a turn, released when the turn ends, also on Stop and errors. Not taken by the access tools (`request_access`, `list_granted_applications`, `list_apps`), `wait`, `switch_display`, a batch of only `wait` / `switch_display`, and the app-scoped accessibility tools. A call that arrives after its turn ended (for example from a background subagent) is answered "<tool> aborted (user interrupt)." and takes nothing. KDE Plasma Wayland already worked this way.
- While Claude works in those sessions the Claude window un-maximizes, docks at the top right and stays above other windows, and takes focus back at the end of the turn (tiling window managers may ignore the move); the "Claude is using your computer" glow shows (X11 with a compositing manager). Escape (Anthropic's X11 grab, or with **Escape stops Computer Use** on the watcher) and **Stop sharing** stop the session's running turn the way Stop does: the session's Claude Code process is restarted with the next message. The "screenshots are not filtered" note of **Ask before Computer Use controls an app** now comes once per turn. On GNOME Wayland the screen-sharing session starts and ends with each turn.
- One session at a time: while another session holds the lock, a Code session or local Cowork task is told "Another Claude session is currently using the computer" and its action does not run; before, it could drive the desktop while a cloud session held the lock. A cloud Cowork or Dispatch task releases the lock when the Claude app sees its turn end; where the app does not (for example a task whose page is not open in the app), Anthropic's idle sweep releases it after 12 minutes without Computer Use.
- X11: the Claude window stays clickable while Claude works (Stop in the docked panel), and Claude's own clicks on it are refused instead; after the turn the whole restored window takes clicks again on xfwm4 (before, clicks outside the docked size went to the window behind it). Claude's own Escape reaches the app while Anthropic's Escape grab is registered (the switch off). The first screenshot of a turn waits for the dock, so Claude's own window no longer covers the app in it (also cloud sessions). A batch of actions stops when the turn is stopped, as Anthropic's does. See [Computer Use](docs/computer-use.md) and [Escape stops Computer Use](docs/cu-escape-abort.md).
- In those sessions the glow and the teach overlay follow the monitor Claude works on (each screenshot on another monitor and each `switch_display` move them, as in cloud sessions), Anthropic's drawn arrow glides to a click target before the click instead of jumping, the check of the first click target waits for the dock, and a turn that ended with the mouse button held no longer makes the next turn's arrow jump.

### Computer Use screenshots on Hyprland, web-app approvals, `--diagnose` without KWallet (#329, #330)

- Hyprland: masked screenshots (cloud Cowork, Dispatch, and Code sessions with "Ask before Computer Use controls an app" on) capture each approved window on its own, so a notification, launcher or other layer-shell surface neither hides an approved window nor shows in the image; before, a full-output overlay such as Omarchy's notification host could leave one solid grey image. A window another window sits over is shown whole, with a note naming what is in front. Needs the new wlroots-bridge; sway and other compositors keep the output capture.
- When no approved window can be shown (another workspace, minimized, not open, or covered on sway and X11), Claude gets a text with the reason per approved app instead of a grey image; an image that shows some apps can carry a short note about covered or missing apps. See [Computer Use](docs/computer-use.md).
- On Wayland sessions a web app installed as its own desktop entry (a Chromium-family `--app=<url>` window) is an app of its own: approving it covers only its window, and a browser approval does not include it. On X11 and XWayland its window counts as the browser. A terminal app started from a desktop entry shows up under its terminal, and the text tells Claude which app to request access to.
- `claude-desktop --diagnose` no longer starts KWallet on desktops that do not use it (#330), and shows each bridge's screenshot filter (how screenshots are filtered and what the filter cannot cover).
- The build fails when the bundled wlroots-bridge predates the per-window mask report (`scripts/check-bridge-contract.sh --wlroots-caps`).

### Release pipeline: package installs when the runner cannot resolve Ubuntu's mirrors

- Release jobs that install packages check the runner's resolver first; when it cannot resolve Ubuntu's package mirrors, the job uses public DNS resolvers for its remaining steps (`scripts/ci-dns-fallback.sh`). Nothing changes while the runner's own resolver answers.

### Computer Use: the glow and Anthropic's drawn cursor on sway, Hyprland and niri, kept out of screenshots

- **sway, Hyprland and niri:** the "Claude is using your computer" glow shows while Claude uses the computer, as on X11 and KDE Plasma, drawn by the bundled `wlroots-bridge` in a click-through overlay on the monitor Claude works on. With Anthropic's drawn cursor on (server flag `1916550538`) it becomes the thin rim and Claude's arrow, which glides to each target before the click exactly as on X11 and rings on each press; the real pointer stays visible. Also with Claude on XWayland. GNOME Wayland has no glow yet; KDE Plasma keeps the glow its own bridge draws, without the drawn cursor.
- **Settings -> Extra -> Cowork (Linux) -> Computer Use** has two new rows: **Show the glow while Claude uses the computer** (on by default; off removes the glow, the rim and the drawn cursor on X11 and on the sessions above from the next task, Computer Use itself works the same; KDE Plasma keeps its bridge's glow), and **Drawn cursor in the glow** for flag `1916550538`, marked as an Anthropic flag: it follows Anthropic unless you force it on or off, and it is the same override as on the Anthropic page. On both pages a switch now shows the saved override and the status line says when it only applies after a restart; before, a page you came back to showed the running value, so a click could save the same value again.
- **The screenshots Claude receives no longer contain the drawn cursor, its press ring or the glow's badge** (X11 and the overlay above): they are hidden for the instant of each capture, so the arrow no longer covers the spot Claude just clicked. The rim or glow stays up and may show at the screen edges.
- **sway, Hyprland and niri:** screenshots work on a monitor plugged in while the app runs; they failed with "zoom region does not intersect the captured output" until a restart.
- `CDB_CU_DEBUG=1` adds `[claude-cu] wl-glow: trace:` lines with a timestamp per overlay command and per real pointer command, and `[claude-cu] glow trace:` lines for the X11 capture hide. See [Computer Use](docs/computer-use.md) and [Environment variables](docs/environment-variables.md).

## 2026-11-10

### Computer Use from cloud Cowork and Dispatch on Wayland, truthful access descriptions, an opt-in Escape stop key (#323)

- Computer Use over the device bridge (cloud Cowork, chats linked to this computer, Dispatch) works on a Wayland session with a bundled bridge: the computer tools are announced, calls are no longer refused with "needs an Xorg session", and the approval card shows app icons. If you turn the background display off while the app runs and no bundled bridge remains usable, Computer Use calls from cloud Cowork and Dispatch are refused on that session until the app restarts (the tool list may still show the tools until Anthropic's code next refreshes it).
- What Claude is told about access now follows the active backend: the local Cowork system-prompt note, the per-app access capability (Settings -> Computer use and the enable dialog), the enable-prompt approval card and the "Entire screen" choice. Per-app access is reported on KDE Plasma, X11, sway and Hyprland (masking; popups and layer-shell surfaces can still show) and the background display, and not on GNOME, niri, river or the fallback tools, nor when **Ask before Computer Use controls an app** is off (KDE Plasma excepted). See [Computer Use](docs/computer-use.md).
- Teach mode works on KDE Plasma Wayland and follows the account's teach-mode setting; X11 is unchanged.
- New opt-in switch **Escape stops Computer Use** (Settings -> Extra -> Community Features and the Extra -> Computer Use page, off by default): Escape stops Computer Use while Claude is working on X11 and Hyprland (Escape still reaches your apps), sway and KDE Plasma Wayland (Escape is taken while Claude is working); GNOME and niri have no stop key. Off keeps Anthropic's own Escape handling. The bundled `x11-bridge`, `wlroots-bridge` and `kwin-portal-bridge` gain an `abort-watch` subcommand; `claude-desktop --diagnose` prints an `abortWatch` line per bridge. See [Escape stops Computer Use](docs/cu-escape-abort.md). `claude-desktop --diagnose` shows the switch, the bridge that would watch for Escape on this session, whether Escape still reaches your apps, and a leftover binding from an earlier run.
- **Stop sharing** on the GNOME or KDE screen-share indicator now stops the running Computer Use turn at once; so does the desktop ending the share itself (for example a portal restart). An Escape that Claude itself presses is no longer taken for yours by Anthropic's X11 Escape handler.
- KDE Plasma Wayland: after a long Escape that Claude itself presses, the Escape stop key works again even when the stopped watcher takes more than a few seconds to finish its cleanup; before, Escape stopped nothing until the next turn (#324). An Escape reported by a watcher that is already stopping is no longer taken for yours. Thanks to @FacuM for the report and the fix (#324, #325).
- `wlroots-bridge` sends Escape, modifiers and US-layout keys at their standard key codes, so compositors that match bindings by key code (Hyprland) no longer see every injected key on one code, and Shift combos deliver the shifted symbol (`shift+a` types `A`, `shift+tab` is back-tab).
- Cowork's "install QEMU" hint names your distro's own packages: `dnf` on Fedora and the RHEL family, `pacman` on Arch, `zypper` on openSUSE, a NixOS hint; Debian, Ubuntu and image-based Fedora variants (Silverblue, Kinoite, Bazzite) keep Anthropic's text (new patch `fix_cowork_install_hint_linux`). In Settings -> Extra -> Deployment, `claudeInChromeEnabled` notes that Anthropic's Linux build reports it as not supported.
- The Computer Use access patch no longer touches the OS-permission step: upstream reports it granted on Linux itself.
- New build gates: a predicate census and a refusal-string census run after patching (local builds and CI), so an upstream release that adds a Linux/Wayland decision or a refusal string on a strong topic our patches do not cover fails the build instead of shipping; weaker findings are warnings that the update workflow turns into failures with `--strict`. See [Census gates](docs/census-gates.md).

### Computer Use: keyboard actions in cloud sessions and on KDE, the glow on the right monitor

- Key presses, typing, paste and clicks with modifier keys work again in cloud Cowork, Dispatch and chats linked to this computer, in teach mode, and in every session on KDE Plasma Wayland. They failed with "getKeyFocusApp is not a function" since 4.16336.0.
- On X11 the "Claude is using your computer" glow and the teach overlay appear on the monitor Claude is working on and follow it when Claude switches monitor; before a monitor is chosen they use the monitor of the Claude window. They were always placed on the primary monitor.
- No glow on your desktop while Computer Use runs on a background display.
- The build fails when upstream starts calling a Computer Use executor method the Linux executors do not define.

### Follow-ups: tools installed while the app runs, local-build bridges, release pipeline

- Computer Use picks up a tool installed, or `ydotoold` started, while Claude Desktop is running: a "not found" is re-checked after 5 seconds instead of lasting until restart.
- Local builds (`build-local.sh`) check every bundled Computer Use bridge against its glibc floor. A pre-built gnome or kwin bridge above glibc 2.39 (built on a rolling distro) is rebuilt in an `ubuntu:24.04` container as CI does, cached per checkout state; without docker the build warns and bundles the host binary, or fails with `--strict-bridges`. The build log names each bridge's source and glibc requirement.
- The launcher no longer expands glob characters in `XDG_DATA_DIRS` / `FONTCONFIG_PATH` entries.
- Release pipeline: the Pages deployment gets a longer timeout and one automatic second attempt, and the package test containers retry `apt-get` when a mirror is briefly out of step.

### Tools the app runs itself are found again under upstream's PATH narrowing (4.23118+)

- Claude Desktop 4.23118 narrows its own `PATH` to system folders at startup. A new shared lookup (`add_tool_path_resolver`) lets our patches find the tools they run in those system folders plus the root-owned read-only folders of the `PATH` Claude Desktop was started with, by absolute path; a copy in a folder your user can write to is never used and is named in `claude-patches.log`.
- RHEL 9 / Rocky / Alma: local Cowork finds `qemu-kvm` through the package's qemu-shim again instead of reporting "Cowork requires QEMU".
- Where `xdg-open` is not installed in a system folder but comes from a root-managed one (as with the Nix package's own `xdg-utils`), links, "Open in ..." and sign-in open again (`fix_open_external_tool_path`); where `xdg-open` is in a system folder nothing changes. "Open in VS Code / Cursor / ..." and the Chrome DevTools opener find `xdg-mime` / `xdg-open` the same way.
- Quick Entry placement (`hyprctl`), Chrome cookie import (`secret-tool`, `kwallet-query`) and local Cowork's QEMU also use tools from root-managed folders such as `/etc/profiles/per-user/<you>/bin`. Diff views find `git` on the `PATH` Claude Desktop was started with, as the app's own Code sessions do.
- The background-display setup page checks the clipboard tools where Computer Use looks for them. `claude-desktop --diagnose` prints the folders tools are taken from and names a tool found only in a user-writable folder. See [Troubleshooting](docs/troubleshooting.md).
- Upstream 4.23118.1 audited against 4.23118.0: a point fix (Windows program lookup, an NFS rename retry on Linux), no flag, gate or IPC change; baselines re-stamped, and flag `1358805273` is documented as the PATH-narrowing kill switch.

### Named profiles get their own window identity (#319)

- A named profile's windows now carry Wayland app_id / X11 WM_CLASS `com.anthropic.Claude-<name>` when the profile's `com.anthropic.Claude-<name>.desktop` exists in the XDG applications directories, so desktops that match windows to `.desktop` entries can show each profile as its own entry (`Claude (work)`); give the profile's `.desktop` its own `Icon=` to tell them apart at a glance (new patch `fix_profile_app_identity`). A profile without that file (`--profile=NAME` without `--create-profile`) keeps the shared `com.anthropic.Claude` identity. The default profile is unchanged; window rules written for `com.anthropic.Claude` do not match a named profile's windows, notifications are still attributed to the default app entry, and the `claude://` handler stays with the default profile. On KDE Plasma a named profile now registers the Quick Entry shortcut under its own entry (`Claude (work)`), so Plasma asks once per profile to confirm the shortcut on the first launch after the update.
- Quick Entry swaps its own app id in only around its window's construction and restores the previous value right after, so windows opened later always carry the main identity, also when Quick Entry was built but not yet shown.
- Per-profile `.desktop` files written by `--create-profile` now set `StartupWMClass=com.anthropic.Claude-<name>`, and existing launcher-written profile files are updated on the next launch. The AppImage's named-profile entry starts that profile and no longer claims the `claude://` handler (an entry from an older version hands it back to the default entry). `claude-desktop --diagnose` states which window identity a profile uses.
- In a named profile, Computer Use treats only that profile's own windows as the Claude host; other profiles' Claude windows are ordinary apps to it.

### Computer Use: apps installed per user launch again (thanks @aenriii, #321)

- Claude Desktop 4.23118 narrows its own `PATH` to system folders at startup, so an app whose launcher names a program in a per-user folder (`~/.local/bin`, a home-manager or Nix profile) read as "command not found" when Computer Use opened it. Apps are now found and started with the `PATH` Claude Desktop was launched with, on the background display and on your desktop.
- The tools Computer Use runs itself (`setsid`, clipboard tools, desktop launcher tools, `ydotool`, `spectacle`) are taken from the system folders and from root-managed read-only folders on that `PATH` only, by absolute path; a copy in a folder your user can write to is ignored and named in `claude-patches.log`. On NixOS this finds the tools the package wrapper and the system or per-user profile provide. URLs and files open through the system `xdg-open`. See [Computer Use](docs/computer-use.md).

### NixOS: a background display for Claude (thanks @aenriii, #322)

- New option `programs.claude-desktop-extra.backgroundDisplay` in `nixosModules.default`: a headless sway for one user as a systemd user service (`claude-extra-display`), started at boot through lingering, on a private D-Bus and under a stable socket name (`wayland-claude-extra`) for [Computer Use on a background display](docs/computer-use.md#computer-use-on-a-background-display). It can also run a Chromium-family browser with its own profile and the Claude in Chrome native-messaging manifest, with a gnome-keyring unlocked by a password sealed with `systemd-creds`. Viewing it over VNC is opt-in (`vnc.enable`, or `vnc.unixSocket` for a socket only your user can reach). Everything is off unless `enable = true`. See [docs/nixos-background-display.md](docs/nixos-background-display.md).
- Settings -> Extra -> Cowork (Linux) -> **Computer Use on a background display** lists a stable-name link to a compositor socket, so `wayland-claude-extra` can be picked there.

## 2026-11-06

### Cowork on Linux: two backends, Enable KVM access, a "Cowork (Linux)" page and a device icon in every chat

- Cowork has two backends. **Cloud Cowork** (claude.ai accounts) needs no KVM; for desktop tools (Computer Use, files) this computer must be a keyed device, which needs TPM access. The **local Cowork VM** (optional with a claude.ai account, the only Cowork in 3P) needs `/dev/kvm`, `/dev/vhost-vsock`, QEMU, OVMF and virtiofsd. README, landing page, [docs/cowork.md](docs/cowork.md), Computer Use docs, troubleshooting, `--diagnose` (sections "Cloud Cowork device key" and "Local Cowork VM") and the pacman install note now say which needs what.
- **Enable KVM access** (opt-in, one administrator prompt): a udev rule gives the logged-in desktop user access to `/dev/kvm` and `/dev/vhost-vsock`, and `vhost_vsock` loads at boot. No relogin; restart the app so it probes again. **Disable KVM access** removes it. NixOS: `programs.claude-desktop-extra.kvmAccess.enable = true;`. The `.deb`, `.rpm`, pacman, AppImage and Nix packages ship the helper; the VM tools stay soft dependencies.
- Settings -> Extra -> **Cowork (Linux)** (was "Computer Use") shows Cloud Cowork (device key), Local Cowork VM (KVM, vsock, tools, VM state) and Computer Use, with the Enable actions, plus a collapsible "How Cowork chooses where a task runs" block (cloud vs local, how to switch, the admin settings; also in [docs/cowork.md](docs/cowork.md#how-cowork-chooses-cloud-or-local)).
- Every claude.ai chat and Cowork session header (`/chat/...`, `/cowork/...`) now has a device icon on Linux: the upstream icon plus a "Linux details" row when the chat is linked to this computer or runs locally, a laptop with an X when this desktop has no device key ("No device key": cloud tasks get no Computer Use here, files and commands still work), an amber dot when it is keyed but the chat is not linked, a plain laptop while the key state is not known. Each popover says where the chat runs (cloud; for a linked chat, files and commands run in the linked computer's local Cowork VM, with its state; or the local VM), and each opens the matching section of the Cowork (Linux) page. It replaces `fix_ion_dist_linux` sub-patch C (the keyless hint in the 3P SPA header), which is retired: that SPA serves only 3P, where cloud Cowork does not exist, so the hint never rendered for claude.ai accounts (new patch `fix_cowork_device_icon_web`).

### Settings -> Extra -> Models works in 3P mode (#318)

- In Community Features, the **Custom models** row's "Settings > Extra > Models" is now a link that opens the Models page in the same dialog, in the note and in the "no model configured yet" state line. Keyboard-reachable; the search box still finds the row.
- **Landing page:** a searchable patch catalogue - every one of the 66 patches with its tier (core: Linux fix or plumbing; community) and the description from [docs/patches.md](docs/patches.md), filterable by name or description, so the whole catalogue can be read before installing. The block is generated from that file (`scripts/gen-site-patch-catalog.py --write`) and CI fails when the two drift.
- **Landing page** ([patrickjaja.github.io/claude-desktop-extra](https://patrickjaja.github.io/claude-desktop-extra/)) now follows the README: every feature section (Extra settings, the Code tab as an IDE, custom models, Computer Use per session type, 3P inference), a filterable list of the 16 community features in the app's own groups, the patch counts with the two tiers (core: where Anthropic lacks compatibility; community: improvements and features), an "Add your use case" block, install commands and notes matching the README, and the page works without JavaScript. The Extra settings screenshot in the README is re-shot from the current page.
- **Docs:** the [Opper gateway cookbook](docs/cookbook/opper-gateway.md) starts with a "Which route?" chooser and covers the 1P route (Models page, Opper (EU) preset, Fetch models) next to the 3P route; it names the current location of the **Allow non-Anthropic models** switch (Community Features, group *Models and 3P*) and carries a fresh screenshot of it. [docs/custom-models.md](docs/custom-models.md) states that custom models reach the Code picker only with a claude.ai login: in 3P mode the picker is the gateway's model list, while the Models page and the routing files still work there.
- The Models page now loads in 3P (managed / gateway) deployments, where the main window is served from `app://localhost`; before, it showed an error instead of the provider list. The sender check that every page script of ours applies to its IPC calls is now one shared implementation (`js/sender_guard.js`), so all of them accept the same senders.

### PR auto-archive delay: remaining time and keep button also with a claude.ai login

- With a nonzero PR auto-archive delay, the line with the time left below upstream's auto-archive hold notice and the **Keep this session** button in the session rail now also appear in 1P mode, where the Code tab is claude.ai's page. Upstream's notice text is unchanged; with the delay at Immediately the page only reads the setting once. If claude.ai's markup moves, `[archive-grace-ui]` lines in `claude.ai-web.log` say which part was not found and upstream's UI stays as it is.

## 2026-11-05

### Claude Desktop 4.23118.0

- Updated to upstream 4.23118.0 (Electron 44.9.3). Re-fitted four patches to the new minified bundle: Computer Use's executor injection (upstream's macOS executor now takes an options object), the session-start dialog, the auto-archive delay and the renderer-gone log. The session-start and auto-archive patches now take upstream's function names from upstream's own call sites, so a rename no longer breaks them.
- Extra -> Deployment lists the new managed setting `allowManagedHooksOnly`; `organizationPluginsUrl` is gone upstream and was removed from the list. The GrowthBook override catalog covers the 777 flags of this version.

### Community Features grouped by where they apply

- Settings -> Extra -> Community Features now groups its rows under **Code** (with a **Pull requests** subgroup), **App and window** and **Models and 3P**. Each row starts with one sentence on what it does; search still matches every detail. Section headlines on every Extra page are in the theme's accent color with an accent bar and an occasional light sheen (replayed on hover and click), and the **Extra** headline in the settings sidebar has a slowly moving rainbow (both still when the system asks for reduced motion).

### PR auto-archive delay: remaining time and keep button in 3P mode (thanks @alexx-ftw, #316)

- In 3P mode, with a nonzero PR auto-archive delay, a line below upstream's auto-archive hold notice shows the time left on a merged or closed PR's delay, and the session rail offers **Keep this session**, which turns off upstream's per-session "Auto-archive on merge or close". The delay itself works in both 1P and 3P mode. With the delay at Immediately, upstream's UI is unchanged.

### Clearer patch placement guidance and corrected Auto-fix notice docs (thanks @alexx-ftw, #315)

- AGENTS.md and docs/patches.md now say where a patch belongs: `core/` only for shared plumbing, a fix serving an optional feature stays in that feature's patch behind its switch, tested with the switch on and off. The Auto-fix notice docs now match the shipped behavior (REST read spacing and backoff, direct vs queued delivery, budget-skip handling, text normalization), and docs/patches.md no longer claims a byte-identical install tree or that a green build proves runtime behavior.

### Auto-fix notices are confirmed in batched turns (thanks @alexx-ftw, #314)

- With Settings -> Extra -> Community Features -> "Auto-fix notices: ready to merge, comments after merge" on, a ready-to-merge or post-merge notice that Claude reads later in a turn covering several queued messages is now confirmed when that turn completes, instead of staying pending (upstream confirms only the turn's first message). Unread, withdrawn and next-cycle messages are not confirmed.

### Session-start dialog for explicit local folders (thanks @alexx-ftw, #313)

- **The opt-in native session-start dialog now also covers an explicit local folder**, showing its resolved directory; the first-use folder consent is answered there too. Approvals are kept per asking project and folder, but upstream tracks first use in memory, so a new asking session or an app restart asks again for that folder; the default destination stays remembered as before. A PreToolUse ask hook may be answered in the dialog instead of the card (the person is still asked); user ask rules and managed policy keep the card. Manual-mode asks for a new folder (upstream's ordinary card, without the folder sentence) now reach the dialog too, and an ask that keeps the card logs `[session-start-always-allow] card kept: <reason>` to `claude-patches.log`.

### Auto-fix forwards comments that arrive after a merge (thanks @alexx-ftw, #310)

- **After an Auto-fix PR is merged, new comments, inline review comments and reviews from the repository's owners, members, collaborators and bots reach its Code session as quoted informational notices for 7 days after the merge** (mentions defanged, each text capped at 1200 characters; upstream stops reading a PR once it is merged). Claude reports them and waits for you: it never changes code, replies on GitHub or merges. Archived sessions are not read or woken. Same switch as the ready-to-merge notice, now titled Settings -> Extra -> Community Features -> "Auto-fix notices: ready to merge, comments after merge" (off by default, applies live).
- Cost: per Auto-fix PR inside its window, one round of ETag-conditional GitHub REST reads per sweep (the PR and its three comment lists), none while fewer than 1000 REST requests remain or a rate-limit window is open; one model turn per notice. Details: [docs/autofix-post-merge.md](docs/autofix-post-merge.md).

### Auto-archive delay after a PR merges or closes (thanks @alexx-ftw, #311)

- **New row Settings -> Extra -> Community Features -> "Auto-archive delay after a PR merges or closes"**: Immediately (the default, upstream's behavior), 5, 15, 30 or 60 minutes, or a custom 1-10080 minutes. After upstream confirms a session's PR merged or closed, its auto-archive waits that long. The deadline survives restarts, and a confirmed reopen cancels it. It does not turn auto-archive on, and the inactivity rule is unchanged.
- Expiry is checked on upstream's 5-minute archive sweep, so the archive lands within about 5 minutes of the deadline. During the delay the session skips upstream's GitHub re-reads and worktree checks (a close upstream could not confirm yet is still confirmed first); when it ends, every upstream check and hold still applies. Details: [docs/auto-archive-grace.md](docs/auto-archive-grace.md).

### A native dialog with "Allow always" for starting other sessions (thanks @alexx-ftw, #312)

- **New switch Settings -> Extra -> Community Features -> "Native dialog with 'Allow always' for starting other sessions"** (off by default = upstream's in-chat card, applies live). When Claude asks to start another Code session, a dialog on the app window offers Deny (the default), Allow once and Allow always, and shows the session title, project, destination, permission mode, model and the start of the prompt Claude wrote.
- **Allow always is remembered for that project and its default destination only**: another folder, host, environment, preset, the cloud or a higher permission mode still asks, and nothing inside the new session is approved by it. The row shows how many projects are remembered and forgets them; switching it off forgets them too. [Details](docs/session-start-permission.md)

## 2026-11-04

### Auto-fix wakes the session when its PR is ready to merge (thanks @alexx-ftw, #309)

- **New switch Settings -> Extra -> Community Features -> "Wake Auto-fix sessions when a PR is ready to merge"** (off by default, applies live). For a PR with Auto-fix on, the Code session gets a short informational notice once GitHub reports the PR open, not draft, clean, mergeable, reviewed and with its checks green (a skipped check that GitHub marks as not required does not block), seen on two consecutive Auto-fix sweeps at the same head. It never merges, enables auto-merge or deploys; Claude reports readiness and waits for you. A notice you delete or stop is not sent again for that head.
- Cost: one GitHub read per Auto-fix PR per sweep, a notified PR re-read at most every 10 minutes, no read while the app's GraphQL budget is low or rate-limited, failed sends back off; one model turn per notice. Details: [docs/autofix-merge-ready.md](docs/autofix-merge-ready.md).

### Upstream 4.16336.0

- **Re-fitted to the new release** (Electron 44.9.3): the native-frame overlay color gate, the tray left-click toggle (the "Show App" item now calls a wrapper), the hidden-launch show hook for tray-less desktops, the "Update available" link hook (the updater init now waits for the managed settings first) and the profile window title (upstream keeps the main window's OS title at "Claude" and shows the conversation title in its own title bar; named profiles still get `Claude (work)`). No patch removed.
- **The .deb now also ships `resources/ion-dist/` with one static "Claude was updated" page** for older versions still running after an upgrade. The app never loads it; the build ships it unchanged and keeps patching only `ion-dist.asar`.
- **Settings -> Extra -> Deployment follows the new `deploymentMode` policy key** (`any` / `3p` / `1p`): a managed `1p` keeps third-party mode off, `3p` pins it, ahead of `disableDeploymentModeChooser`. The panel lists it and `inferenceGatewayAutoModeServerChecks` (203 keys). A configuration with only a self-hosted server (`selfHostedUrl` / `selfHostedToken`) now counts as third-party there too, as it does in upstream's own mode decision, so the panel no longer refuses to switch it to 3P.

### Auto-fix

- **Trusted Auto-fix PR authors** (thanks @alexx-ftw, #308) in Settings -> Extra -> Community Features recognizes explicitly listed users and GitHub App bots in addition to the authenticated `gh` user. Entries are exact server/login pairs (for example `github.com/my-app[bot]`); the list is empty by default, with no blanket bypass or implicit migration from the earlier local preview. PRs from a listed author are also bound as the session's own PRs (and found on the session's branch), so the switch takes effect end to end. Authentication, origin/age, confirmation, consent and concurrent-write protection stay unchanged. Applies live to future activation attempts; does not enable Auto-fix itself or revoke already-enabled PRs.

### Faster builds

- **Local builds compress the tarball with pigz when it is installed** (`--reproducible` keeps `gzip -n -9`; CI is unchanged), and the post-patch JavaScript syntax check runs in parallel.

### Computer Use

- **Computer Use asks before it controls an app.** New switch Settings -> Extra -> Computer Use -> "Ask before Computer Use controls an app" (on by default). Code sessions show the approval card for the apps Claude names; approved apps get full control (clicks and typing). Clipboard access and system key combos need their checkbox in the card; clicks and typing on other apps are refused where the session can tell which app is under the pointer or in front (X11, Sway, Hyprland: both; GNOME, niri, river: the app in front only). Turn it off to get the old behavior in Code sessions (every app accessible without asking); cloud Cowork, Dispatch and teach mode keep upstream's own approval either way. Details: [docs/computer-use.md](docs/computer-use.md#approving-apps).
- **Screenshots show only approved apps where the session allows it** (X11, X11 background display, Sway / Hyprland; there popup menus and panels can still show); on GNOME Wayland, niri, river and other sessions without window filtering they show the whole screen and Claude is told so. A screenshot is refused rather than taken unmasked when masking fails. The Computer Use page shows which case applies to your session.
- Computer Use names an app the same way everywhere (approval, running apps, frontmost window, monitor lookup), using the .desktop id with its WM_CLASS, Exec and Name as aliases, so an approved "Google Chrome" matches its windows.
- Settings -> Extra -> Computer Use always shows the Enable and Disable TPM access commands; the row warns when TPM access only lasts until logout.
- Computer Use on several monitors: screenshots now go to the monitor where the approved app's windows are, as on macOS.
- KDE Plasma (Wayland): windows left out of Computer Use screenshots are always restored when a task ends, also after a crash.

## 2026-11-03

### Computer Use in cloud Cowork and Dispatch

- **Keyless registration is detected and fixable.** Cloud Cowork and Dispatch reach this computer's Computer Use only when the desktop has a TPM-backed device key, which needs access to `/dev/tpmrm0`. Settings -> Extra -> Computer Use (its own page, together with the Computer Use switches that were in Community Features) shows this desktop, the device key and the cloud state, and **Enable TPM access** (administrator prompt; the page shows the exact command, the udev rule link it creates and how to undo it) grants the active seat user access through an opt-in udev rule; **Disable TPM access** removes it. NixOS: `programs.claude-desktop-extra.tpmAccess.enable = true;`. `claude-desktop --diagnose` reports the TPM, the rule and the last device connect. Restart Claude and start a new Cowork task afterwards. Details and security note: [docs/computer-use.md](docs/computer-use.md#computer-use-in-cloud-cowork-and-dispatch).
- **Wayland sessions with a bundled bridge (KWin, GNOME, wlroots) now offer the computer tools to cloud Cowork and Dispatch too** (`fix_computer_use_linux` sub-patch 4g).
- **The Cowork task header tells a keyless desktop why Computer Use is missing.** A cloud task on a keyless desktop is never linked to this computer, so upstream shows no device icon at all. The header now shows the laptop icon with a warning dot, and its popover says "This desktop has no device key, so Computer Use is not available in Cowork." and points at Settings -> Extra -> Computer Use (`fix_ion_dist_linux` sub-patch C). It follows the device link live and disappears once the desktop connects with a key. Keyed desktops and linked tasks see the upstream header.

### Computer Use screen-sharing session diagnostics (#293)

- **Computer Use on Wayland now logs every lock take and release with its holder, and why the screen-sharing session check did or did not start.** `CDB_CU_DEBUG=1` adds one `[claude-cu] session check:` line per check to `claude-patches.log`.

## 2026-11-02

### Computer Use can read and press app controls through accessibility (#306)

- **New Community switch "Computer Use: read app controls (accessibility)"** (Settings -> Extra -> Community Features, key `computerUseAxElements`, `Experimental`, off by default). It adds the app-scoped tools `app_list_windows`, `app_ax_find`, `app_click` and `app_type`: Claude lists a window's controls (role, name, states, position) from the desktop accessibility bus and presses a control or sets a text field by its `[N]` index, instead of locating everything by screenshot. With the switch off the tools do not exist and the accessibility bus is never touched.
- **Safe by construction.** The desktop accessibility service is switched on only while a Computer Use session needs it and restored afterwards; a running screen reader is never touched; password and terminal text is never read. Every missing piece returns a plain "unavailable" result and normal Computer Use is unaffected.
- **Coverage.** All four bundled bridges (X11, wlroots, KDE, GNOME) carry the new `ax-enable`, `ax-restore`, `ax-find` and `ax-action` commands (optional additions to the bridge contract, still v1). GTK, Qt, Firefox and LibreOffice apps expose their controls; Electron and Chromium apps need `--force-renderer-accessibility`.

### Screen sharing ends with the cloud Cowork task (#293)

- **On GNOME and KDE Wayland the Computer Use screen-sharing session now ends when the task ends.** The app checks the session's state every 10 seconds while screen sharing is up and ends it within about 10 seconds of the turn end; the page's release and Claude's `computer_release_lock` still end it immediately, and 2 minutes without Computer Use actions stays the fallback.

## 2026-10-30

### Tray icon follows the theme again, with an "always white" switch (#305)

- **The Linux tray glyph is white on GNOME and in dark mode, black in light mode**, like the stock app, so it no longer disappears on a light panel such as KDE Plasma with a light theme. It follows Claude's Appearance setting; with Appearance = System it follows the desktop color scheme.
- **New Community switch "Always use the white tray icon"** (Settings -> Extra -> Community -> Tray, key `trayIconAlwaysWhite` in `claude-desktop-extra.json`) keeps the white glyph, for a dark panel with a light Claude theme or a bar that reports no color scheme (sway, Hyprland or waybar without a portal color-scheme). Off by default, applies live without a restart, and a `true`/`false` in `claude-desktop-extra.jsonc` locks it. Turn it on to keep the previous always-white behavior.

### Upstream v4.4212.0

- **Custom models re-fitted.** The Code session's env builder is now a free function the `buildSessionEnv` method forwards to, with the base config one parameter further right; `add_feature_custom_models` sub-patch B finds the function through the method and splices `cliEnv()` there.
- **"Load large sessions in full" keeps upstream's new history window.** The session manager's limits now also carry `historyWindowBytes`, `historyRequestBytes`, `historyScanChunkBytes` and `historyReadDeadlineMs`. They belong to a paged history reader that nothing calls yet, so the feature still matters. The heavy-work worker's helper returned only our four sizes, which would have left those keys undefined in the worker once that reader is used; it now overrides the four sizes and keeps the rest, and `add_feature_transcript_limits_worker` matches the longer literal.
- **Extra -> Deployment** lists the new managed keys `projectsEnabled`, `mcpAppWidgetsEnabled` and `sessionStatusLine` (201 keys).
- **`--diagnose` and `--reset-screen-sharing` stay bounded on Ubuntu 26.04.** Its default `timeout` (uutils) sends a KILL to the direct child only, so a hung Computer Use bridge that left a child running made the launcher wait for that child. Bridge calls now time out with TERM followed by KILL a second later, which ends the whole process group with both GNU and uutils `timeout`.
- **Audited:** feature flags (672 -> 695; the one new Linux-facing gate, `1116624256`, stops a bare Alt tap from opening the app menu on GNOME, matching upstream's release note), platform gates (no new macOS/Windows-only feature that Linux lacks), built-in MCP servers (no roster change), the ion-dist setup window (both ion patches apply unchanged) and the custom-models anchors. Electron stays 44.9.3, Claude Code 2.1.309.

## 2026-10-29

### The Code transcript's stick-to-bottom fix is retired (thanks @Felitendo, #303)

- **claude.ai fixed the stranded transcript itself.** The Code transcript is now a virtualized feed with its own pin. Measured live against claude.ai without `fix_epitaxy_autoscroll`: a 3 px drift while a response streams is snapped back and the view follows to the end, and a deliberate scroll up of 30 px or 500 px is left alone.
- **The patch now got in the way.** It pulled the view back down whenever it was within 64 px of the bottom, so a short scroll up that is not a wheel or touch gesture (dragging the scrollbar, for one) was undone by the next streamed line. `fix_epitaxy_autoscroll` and `js/fix_epitaxy_autoscroll.js` are removed.

### The "Calm the Cowork glow" switch is gone (thanks @Felitendo, #302)

- **claude.ai no longer has the glow it calmed.** Cowork now lives in the Claude tab, and the pulsing hero glow went with the old Cowork home: `.cowork-hero-glow` and its `cowork-hero-glow-pulse` keyframes are in none of claude.ai's current stylesheets, so the switch matched nothing and changed nothing. `add_feature_cowork_glow` and its Community Features row are removed; a leftover `coworkGlow` / `coworkGlowOpacity` key in `claude-desktop-extra.json(c)` is ignored.

## 2026-10-28

### Upstream v4.29.0

- **Cowork finds QEMU again on RHEL 9, Rocky, Alma and NixOS.** v4.29.0 only accepts `/usr/bin/qemu-system-<arch>` and no longer searches `$PATH`, so Cowork said "requires QEMU" where QEMU lives elsewhere (RHEL's `qemu-kvm` through our shim, the Nix store, `/usr/local/bin`). `fix_cowork_firmware_paths_linux` now tries `CLAUDE_QEMU_PATH`, then `/usr/bin`, then `$PATH`; the Nix package sets `CLAUDE_QEMU_PATH`, and `--diagnose` reports the same order.
- **The third-party setup window is patched again.** v4.29.0 ships it as `resources/ion-dist.asar` instead of a directory; the build now extracts, patches and repacks it, and a missing or unexpected layout fails the build instead of skipping both ion-dist patches.
- **Hung window: upstream now reloads by itself.** v4.29.0 expires the watchdog's tokens and re-checks 30 s after a kill attempt, so a renderer death after an attempt no longer leaves the window blank until quit; our hand-off of that death to the reload path (`fix_renderer_clean_exit_reload` sub-patch C) is retired. The SIGKILL fallback stays: on Linux the kill attempt asks the renderer to crash itself, which does nothing when the whole renderer process is stalled. The clean-exit reload (#287) and the log line for suppressed deaths (`fix_renderer_gone_suppressed_log`) stay too; upstream still drops both silently.
- **Re-fitted to v4.29.0:** Computer Use lock acquire (`fix_computer_use_linux`), the remaining renderer sub-patches, and transcript limits (`add_feature_transcript_limits`, which now also covers Cowork VM transcript copies through the same reader).
- **Extra -> Deployment** lists the new managed keys `inferenceTokenWarningPercent` and `userFileUploadsEnabled`.
- **Audited:** feature flags (635 -> 672), platform gates (no new macOS/Windows-only feature that Linux lacks), built-in MCP servers, and the deployment-key, custom-models, quick-open and panel-tabs anchors. Locale files and `claude-browser-shim.js` moved into `app.asar` upstream; nothing of ours reads them.

## 2026-10-27

### Computer Use on a background display - Experimental (thanks @Konakonai, #300)

- **New Community switch "Computer Use on a background display"** (Settings -> Extra -> Community Features) points Linux Computer Use at a second display you start yourself - Xvfb or Xephyr (via `x11-bridge`), or a headless or nested sway or labwc (via `wlroots-bridge`) - so Claude works there while you keep your desktop. The setup page lists the displays it finds with size, a live preview and the restrictions that apply, gives copy-paste recipes, and has a Test button. The setting is the `computerUseBackgroundDisplay` key (`enabled`, `kind`, `display`, and an `env` map you edit by hand) in `claude-desktop-extra.jsonc`, per profile. Off by default; off is today's behavior. A change applies from Claude's next Computer Use action. Details, recipes and limits: [docs/computer-use.md](docs/computer-use.md#computer-use-on-a-background-display-experimental).
- **Fails closed.** While the switch is on and display 2 is not running, every Computer Use action is refused; it never falls back to your desktop. Single-instance apps already running on your desktop open there, and Claude is told so. The teach overlay is unavailable in this mode, and KDE Plasma 6.6+ needs a restart to switch. Headless GNOME or KWin, weston, cage and Hyprland/niri headless are not supported targets.
- **Covered by** the new `test-cu-target-session.mjs` and `test-cu-background-display-main.mjs`, and an extended `test-extra-settings-dom.mjs`.

### Computer Use: fixes for every session

- **`wlroots-bridge`: ctrl, alt and shift combos are sent as real modifiers** on wlroots compositors and niri (measured on Sway; `ctrl+c` used to arrive as a plain `c`); the first input is no longer lost on a seat with no keyboard or pointer yet, and held modifiers are released when the bridge is terminated (thanks @Konakonai, wlroots-bridge#3).
- **`x11-bridge`: `frontmost-app` answers `null` when no window has focus**, and the window list works on window managers without `_NET_CLIENT_LIST_STACKING` (xfwm4).
- **Zoom and screenshots recover after a monitor is plugged or unplugged:** a "display not found" answer re-reads the screen list and retries once. Covered by the new `test-cu-screens-invalidate.mjs`.
- **`open_application` no longer sleeps synchronously** while it waits for the app's window to appear.

### Docs

- **README: Omarchy and other Arch-based distros** are named in the Arch install row; they use the same AUR package and pacman repo.

## 2026-10-26

### Computer Use: the screen-sharing session ends with the task (#293)

- **On GNOME and KDE Wayland, Computer Use's screen-sharing session now ends when a task ends** (including cloud Cowork tasks) **or after 2 minutes without Computer Use actions**, so the desktop's sharing indicator no longer stays up. The next action shares again without a dialog once the selection is remembered.
- **After "Stop sharing" in the desktop indicator, Computer Use becomes available again when the task ends or after 2 minutes**, instead of staying blocked until the app restarts. Covered by the new `test-cu-kwin-idle.mjs` and `test-cu-task-boundary-hook.mjs`.

### Computer Use: `open_application` starts Flatpak apps, Chromium web apps and `env`-wrapped launchers (#297)

- **`open_application` now runs the launcher's whole `Exec` line**, on wlroots, GNOME and X11 sessions (KDE Wayland sessions use `kwin-portal-bridge`'s own launcher and were not affected). Until now it started only the bare binary, so a Flatpak app, a Chromium web app or a launcher written as `env VAR=1 app` opened nothing. The line is parsed as the Desktop Entry spec defines it (field codes, quoting, `Path=`, `TryExec`, a leading BOM, GIO's lenient backslash handling) and run as an argv array, with no shell.
- **Fallbacks when there is no usable `Exec`, the launcher is `Terminal=true`, or its binary is missing:** `gio launch`, `gtk-launch`, `kioclient6`/`kioclient5 exec` and `exo-open`, in that order, whichever is installed (none is required); terminal launchers then also try `xdg-terminal-exec`, `x-terminal-emulator -e` and `$TERMINAL -e`.
- **App discovery** also scans the Snap and NixOS app dirs. `listInstalledApps` reports each app's real id instead of an `env` or `flatpak` alias, and a match on the app name or desktop id now wins over one on the executable name. Covered by the new `test-cu-open-app-exec.mjs` and an extended `test-cu-xdg-appdirs.mjs`.

### Computer Use: fallback screenshots and zoom land where the model points on scaled outputs (#298)

- **The Electron `desktopCapturer` fallback no longer crops a letterboxed thumbnail as if it were 1:1**, which put zoom regions about 1.7x off on a fractionally scaled output. It captures at the monitor's physical size, picks the source by `display_id`, else by a unique aspect-ratio match, else the primary display (with a log line saying so), and crops relative to that display.
- **Fallback screenshots and zooms are downscaled with the bridges' rule** (long edge at most 1568 px, at most 1.15 MP), so the model sees one coordinate frame whichever backend answered. Covered by the new `test-cu-capture-fallback.mjs`.
- **`wlroots-bridge` waits up to 2 s for screencopy** instead of returning before Hyprland had copied the frame (fixed in `patrickjaja/wlroots-bridge`; the next build picks it up).

### A hung Claude window recovers by itself (#299)

- **On Linux, Electron's `forcefullyCrashRenderer()` cannot stop a hung renderer**, so upstream's "Main webview is unresponsive, will kill and reload" did nothing, and each attempt left a token that later suppressed the real `killed` event: the window stayed frozen until a full restart. A `killed` or `crashed` that arrives with such a token pending now goes through upstream's own reload path, including its limit of 3 reloads in 5 minutes and the "keeps crashing" overlay.
- **If the view is still hung 5 s after the watchdog's attempt and a 2 s liveness probe gets no answer, the renderer is SIGKILLed**, so the view recovers by itself about 7 s after the watchdog fires. A probe that answers cancels the kill. The same failure is reported against Claude Code in anthropics/claude-code#97259 and #99142. `fix_renderer_clean_exit_reload.nim` carries this; covered by an extended `test-renderer-clean-exit.mjs`.

## 2026-10-23

### Custom models and the Extra settings page also run on win32 (thanks @stratosjl, #295)

- **No change on Linux.** The custom models module and the Extra settings page now load on `win32` as
  well as Linux, so a downstream Windows build of this patch set can carry them without editing them
  ([stratosjl/claude-desktop-extra](https://github.com/stratosjl/claude-desktop-extra) builds one). On
  Windows the Extra area shows only the Models panel; the other panels drive Linux-only patches or
  `/etc/claude-desktop`. When the profile folder has a space (`C:\Users\John Smith`), which `BUN_OPTIONS`
  cannot carry, the CLI preload goes through the folder's 8.3 short name; Linux keeps refusing such a
  path as before. A leading `~\` in `apiKeyFile` is expanded on Windows. Covered by new win32 cases in
  `test-custom-models-main.mjs` and a Windows scenario in `test-extra-settings-dom.mjs`.

### Custom models: the CLI preload also hooks `claude.exe` (thanks @stratosjl)

- **No change on Linux.** `js/custom_models_preload.js` hooks `fetch` only inside the Claude Code binary,
  recognised by `process.execPath`'s name. The Windows app starts Claude Code as `claude.exe`, so on
  win32 the preload returned before hooking: every custom-model request went to Anthropic, which answered
  "Model 'claude-<id>' not found". A trailing `.exe` is now ignored in that check. Covered by new cases in
  `test-custom-models-preload.mjs` (`claude` and `claude.exe` hook, other Bun programs do not).

### Claude Desktop v3.6556.2

- **Rebased on the official v3.6556.2 `.deb` (bundled Electron 44.9.3).** Three patches were re-fitted to
  the new code; none of them was absorbed upstream:
  - `add_feature_files_quick_open.nim`: the worker host now has a per-worker `env` option, which only the
    new frame-local worker sets. Main's live environment is now inserted ahead of that option, so a
    worker's own `env` still takes precedence. The file-index and heavy-work workers again receive
    `CDB_FILES_QUICK_OPEN` and `CDB_TRANSCRIPT_LIMITS`.
  - `fix_marketplace_linux.nim`: upstream's local-plugin reader now sorts entries into plugins and
    "other folder" plugins. Personal plugins, which the CLI stores as project scope on `$HOME`, again list
    under Personal Plugins.
  - `fix_update_check_own_releases.nim`: the Linux updater init now also starts a restart-enforcement
    ticker. The update-link hook still runs before the poll.
- **Extra -> Deployment lists upstream's new managed-settings keys**: `installedUpdateEnforcementEnabled`
  and `installedUpdateEnforcementHours`, plus `quickEntryScreenshotsEnabled` and
  `quickEntryFileSharingEnabled`, which only the macOS Quick Entry reads. `toolPolicyEndpoint`, which
  upstream removed, is gone (196 keys).
- **The GrowthBook override template covers the 17 new flags** (635 entries).

### Computer Use on GNOME Wayland: consent dialog on every action, no restore token, `screens` timing out (#293)

Three defects in `gnome-portal-bridge` (github.com/patrickjaja/gnome-bridge), present since its first release:

- **Monitor enumeration never reached Mutter.** The bridge's decoder for `org.gnome.Mutter.DisplayConfig.GetCurrentState` was one field short of Mutter's mode signature, and zbus rejects the whole reply on a mismatch, so `screens` always fell back to opening a fresh portal session. That is the consent dialog behind `screens`, and because every pointer and capture command resolves its monitor the same way, a dialog per click and per zoom too, daemon or not. It is also why `claude-desktop --diagnose` reported `screens` timing out and why the ids were `stream-116` instead of connector names. Fixed, with a unit test pinning the decoder to Mutter's published signature; `screens` now answers in milliseconds.
- **No restore token was ever stored.** The portal only accepts persistence for a combined RemoteDesktop + ScreenCast session through `RemoteDesktop.SelectDevices`; the library the bridge used asked on `ScreenCast.SelectSources` as well, the portal refused, and the bridge retried without persistence on every GNOME version. The bridge now builds the session itself and requests persistence the way the portal specifies. Verified on GNOME 48: after the first grant, sessions and one-shot commands run with no dialog.
- **`session-end` could leave `serve-session` running** (and the screen-sharing indicator on). The daemon now records its pid, `session-end` waits for it and escalates to SIGTERM and SIGKILL, the daemon bounds its own teardown, and a client killed mid-request (the executor's timeout) no longer takes the daemon down with it. Its stderr goes to `$XDG_RUNTIME_DIR/gnome-portal-bridge/daemon.log`.

On top: `zoom` without `--display` (the executor's fallback when it has no monitor list) now takes global coordinates and clamps the region to the display instead of refusing it on a monitor not at the origin, and the executor no longer caches a failed `screens` enumeration for the whole process (it retries after 30 s), so one slow reply cannot pin every later capture to global coordinates. The GNOME lifecycle harness covers the retry. Operator notes: in the consent dialog keep "Remember This Selection" on and turn on "Allow Remote Interaction"; `gnome-portal-bridge doctor` reports `restore_token_present`.

`kwin-portal-bridge` (KDE Plasma) had the same restore-token defect: the consent prompt came back for every Computer Use session because the token was never stored. Fixed the same way in our fork and verified on Plasma 6.7.2; the next build picks it up. Keep "Allow restoring on future sessions" on in the KDE prompt.

- **"Stop sharing" in the desktop's screen-sharing indicator ends Computer Use for the task.** Bridges on the updated contract exit 5 for every input and capture command once the user stops sharing, and for a `session-start` whose session is closed before it is ready (`docs/computer-use-bridge-contract.md`). The GNOME and KDE executors then tell the model that the user stopped sharing and to ask before continuing. Until the task's lock ends (for a guided tour: when the tour ends) they start no new session (no consent dialog, no vanished-daemon recovery) and try no other screenshot method; the release still sends `session-end`, and the next task starts sharing again. `claude-desktop --diagnose` prints `stopped_by_user` while it applies. Covered by new cases in `test-cu-gnome-session-lifecycle.mjs` and `test-launcher-diagnose.mjs`.

### Computer Use on GNOME Wayland: clicks missing on scaled or multi-monitor setups, frozen screenshots (#293)

- **Clicks on fractionally scaled monitors landed short by the scale factor.** The bridge sent logical units where the portal expects stream pixels; points are now converted to stream pixels.
- **The outer band of a scaled monitor was unreachable.** xdg-desktop-portal refused those positions; they are now reached with a clamped absolute motion plus a relative motion for the remainder.
- **Screenshots could be up to about a minute old.** The bridge returned the oldest queued frame; it now returns the latest.
- **A monitor not shared in the consent dialog is an error, not a silent switch to another monitor.** The error names the shared monitors.
- **`claude-desktop --reset-screen-sharing` forgets the remembered monitor selection** (GNOME and KDE), so the next Computer Use task shows the dialog again. A "not shared" error now tells Claude to ask you to run it, `--diagnose` shows whether a selection is remembered and which monitors a GNOME session shares, and a reset during a running task starts one new session.
- **Computer Use bridges share a CLI contract** ([docs/computer-use-bridge-contract.md](docs/computer-use-bridge-contract.md)): `--diagnose` and `--reset-screen-sharing` work with whatever bridges are bundled, the executors read the bridges' exit codes (3 = monitor not shared, 4 = session gone), and `scripts/check-bridge-contract.sh` checks every built and bundled bridge in CI.
- **The executor defaults screenshots to the shared monitor** and honours an explicit display 0 instead of reading it as unset.
- **Session start waits up to about two minutes** for the consent dialog.
- **A screenshot right after a click now includes the app's repaint.** Mutter skips a frame requested too early and its follow-up redraw does not reach a second monitor, so the shot could show the screen from before the click; after pointer input the bridge now flushes the pending frame with a 1 px pointer nudge.
- **An input request whose caller already timed out is refused instead of executed late**, so a click can no longer land after Claude gave up on it.
- **Ending a session is bounded to about 4 s**, even when the session daemon is stuck.

Operator note: with several monitors, select all of them in the consent dialog.

### Computer Use on X11 HiDPI, sway/Hyprland/river multi-monitor and rotated outputs, KDE session robustness

- **X11 with a scale factor** (`Xft.dpi` via XSETTINGS, `GDK_SCALE`, `--force-device-scale-factor`): clicks were sent in Electron DIP while XTest works in root pixels, so at 1.5 a click at the screen centre landed at two thirds of the way. Clicks and the screenshot crop now share one DIP-to-pixel mapping (the same as Electron's `dipToScreenPoint`), including mixed scales, a primary monitor not at 0,0, displays whose DIP bounds overlap by one column, and XWayland via `CLAUDE_USE_XWAYLAND=1`.
- **wlroots-bridge (sway, Hyprland, river):** absolute pointer motion is now relative to the layout's bounding box, so monitors left of or above the origin are reachable and clicks land exactly. Rotated and flipped outputs (all 8 transforms) give upright screenshots and correct click mapping.
- **KDE Wayland (`kwin-portal-bridge`):** every bridge call has a timeout. Session start waits up to about two minutes for the consent dialog and tells a declined dialog from a slow one. A stuck session daemon is ended (SIGTERM, then SIGKILL) on session end and at quit. Input whose caller already timed out is refused instead of executed late, and screenshots settle after an action.
- **GNOME and KDE:** a session daemon left over from a failed session start is now ended as well.

## 2026-10-22

### "Update available" follows this project's releases

- **The sidebar's "Update available" now shows when a newer claude-desktop-extra release exists, and
  clicking it opens the install section for your package format.** Upstream compared against Anthropic's
  apt repository, so the button appeared while our packages had not caught up yet, never showed our patch
  releases (`v3.1623.1-2`), and its link led to apt instructions. The check now reads this project's latest
  GitHub release against the release and package format recorded in the package at build time, and the
  click opens the README at the pacman, deb, rpm, Nix or AppImage section. "Restart to update" after the
  package manager replaced the app, and `disableAutoUpdates`, work as before. New
  `fix_update_check_own_releases.nim` (linux).

### The window no longer raises itself under focus-follows-mouse (thanks @balwierz, #292)

- **Moving the pointer over Claude no longer brings it to the front.** With focus-follows-mouse and
  raise-on-hover turned off (KWin, Cinnamon, ...), Claude raised itself above every other window on each
  hover, and no window manager setting or rule stopped it. Upstream moves keyboard focus into its web view
  from the window's `focus` event; on Linux, Electron's `webContents.focus()` first re-activates the window,
  which goes out as an xdg_activation request on Wayland or `_NET_ACTIVE_WINDOW` on X11, and the window
  manager answers with a raise. New `fix_focus_follows_mouse_raise.nim` (linux) skips that call when the
  window is already active and the view already has focus; the main window and popouts are covered. So that
  the first hover after launch also finds a focused view, the view is focused once after its first load
  while the window is still inactive (KWin denies that request, as it does the launch one). Tray,
  second-instance and notification activations are unchanged and still raise the window. Each decision is
  one `[focus-no-raise]` line in `claude-patches.log`
  ([anthropics/claude-code#75905](https://github.com/anthropics/claude-code/issues/75905)).

## 2026-10-21

### Blank main window after a renderer clean-exit (#287)

- **The main view reloads itself when its renderer exits cleanly without the app asking.** On niri
  Wayland with 10-16 Code sessions open the renderer went away every day or two with
  `reason: 'clean-exit', exitCode: 0`; upstream drops that reason without reloading, so the window stayed
  blank, Ctrl+R and F5 had nothing left to reach, and only a full restart - ending every Code session -
  recovered. A real crash already took the reload path. New `fix_renderer_clean_exit_reload.nim`
  (linux): a clean-exit while the app is not quitting now goes through upstream's own reload path; one
  during quit, relaunch, Reset App Data or a view teardown stays suppressed, and after three reloads in
  ten minutes it falls back to upstream behavior. Each decision is one `[cdb-renderer]` line in
  `claude-patches.log`. Thanks to @ToRvaLDz for the report and the log analysis.

### Custom themes: themed caption-button area

- **The minimize / maximize / close area of the integrated titlebar follows the active theme.** It kept
  upstream's own colors (stock, or the page color saved from the last run, with stock symbols), so it
  showed as a stock box at the right end of a themed top bar and missed live switches. It now takes the
  theme's top bar color and a `--text-200` symbol color, follows light/dark flips and switches live from
  the theme picker. No theme, a transparent window and the native titlebar behave as before. Thanks to
  @fatihaydost.

### Claude Desktop 3.1623.0 (#285)

- **Built on upstream 3.1623.0** (Electron 44.9.0, bundled Claude Code 2.1.304). The new major number
  comes with a one-way move of the app's data folder on Windows; Linux keeps `~/.config/Claude`. Upstream
  release notes: https://claude.com/docs/cowork/changelog. Nothing we ship was taken over or removed
  upstream, and no new mac/Windows-only feature needs a Linux patch.
- **Five patches re-fitted to the new code shapes**, same behavior:
  - integrated titlebar and transparent window: the main window's background is now the page color saved
    from the last run, read through a call that takes an argument; the titlebar color follows it;
  - hidden start after session restore: only the window-show check is patched, the new Reset App Data
    check of `--startup` keeps upstream behavior;
  - Extra settings: the restart hook follows upstream's reworked relaunch;
  - Computer Use: the first screenshot note follows a longer tool handler.
- **Cowork's plugin page on Linux shows the same plugins as on macOS and Windows.** The package no longer
  forces Claude Code routing for Cowork, which listed the Claude Code CLI plugins there although Cowork
  tasks never loaded them, and made an uninstall there edit the Claude Code setup. Home-directory CLI
  plugins still show as Personal Plugins.
- **Catalogs:** the Anthropic Features flag list covers 619 flags, and Extra -> Deployment lists all 193
  managed-settings keys of this version, including `quickEntryDefaultShortcut`, `releaseChannel`,
  `skillScanningEnabled`, `sshConfigs` and `disableDesktopLocalSessions`; the five unnamed "Reserved
  setting" keys are shown read-only.
- **Computer Use is back for Team and Enterprise accounts.** The app now reports Computer Use as rolled
  out (`computerUseRollout`) next to `computerUse`; claude.ai reads that key, so accounts without a web
  rollout get the Settings -> System -> Computer use switch again instead of "Computer use isn't available
  on the Team and Enterprise plans yet", and Code sessions and Cowork tasks on this computer carry the
  tools once it is on. An organization compliance lock still switches it off.
- **Computer Use in Cowork chats on X11: the tool descriptions no longer claim that screenshots contain only
  granted apps' windows; the model asks for access through the consent card and then sees the whole
  display.** The descriptions come from a static per-session preset that was the "granted apps only" one on
  X11; it now reads as whole-display there, and the request_access text says so instead of calling X11 a
  Wayland session.
- **Build:** the Quick Entry KDE rebind harness waits for the "armed" log line instead of reading it right after the bind call (a one-in-six timing flake that turned release runs red).
- **Build:** the Personal Plugins, window bounds, tray icon, Quick Entry ready-to-show, GrowthBook overrides
  and profile window title patches no longer need the legacy PCRE1 library at run time (ported from
  `std/nre` to the pure-Nim `regex` package, byte-identical output); the Personal Plugins harness now prints
  the patch binary's output when a check fails.
- **Docs:** Cowork VM debug tags refreshed to the native backend's `[VM:start]`/`[VM:steps]` lines, the
  kernel-upgrade-without-reboot VM boot failure documented, Electron stamp 44.9.0.

## 2026-10-20

### Custom themes stay out of the browser pane (#284)

- **A custom theme no longer recolors third-party pages.** The theme sheet went into every page except
  devtools and localhost, so sites opened in the Code tab's browser pane (and Cowork file previews)
  inherited the theme's text color: with `breeze`, light pages showed white text on white. The theme now
  applies only to the app's own pages: claude.ai and claude.com (1P), `app://localhost` (3P), and the
  app's local windows (Quick Entry, find-in-page, buddy). Thanks to @furiozo-ga for the report and the
  allow-list idea.

## 2026-10-18

### Empty Quick Entry bar and collapsed code: no system font (#281, #282)

- **An empty Quick Entry bar that drops typing, and inline code that collapses to a text-less pill, come
  from a session in which fontconfig finds no fonts.** claude.ai text still renders because it ships its
  own web fonts, but the Quick Entry window, code in transcripts and every fallback glyph need a system
  font, and without one the text has no size. Reproduced on Bazzite 44 with the real app by pointing
  `FONTCONFIG_FILE` at an empty configuration: both screenshots from the reports appear, pixel for pixel.
  `claude-desktop --diagnose` gains a **Fonts** section (`FONTCONFIG_FILE`, `FONTCONFIG_PATH`,
  `FONTCONFIG_SYSROOT`, `fc-match sans-serif` and `monospace`, the `fc-list` count) and names the problem
  under **Problems found**. The launcher drops a `FONTCONFIG_*` variable that points at a missing path
  before starting the app and logs it; a session whose `fc-match sans-serif` is empty is logged too.
- **The app now runs with its own font cache.** The reporter traced the empty font set to a stale
  `~/.cache/fontconfig/*.cache-11` written by an Ubuntu distrobox sharing `$HOME`: Electron's bundled
  fontconfig uses its own cache format and trusted the container's cache for the same font directory,
  while the host's `fc-match` (another format) stayed healthy. The launcher starts the app with
  `~/.cache/claude-desktop/fontconfig/fonts.conf`, the distro's `/etc/fonts/fonts.conf` with the shared
  `<cachedir>` entries replaced by a private one, so nothing else sharing `$HOME` can feed the app a
  cache. Font directories, `conf.d` and the user's fontconfig stay as configured; the first start
  rescans the fonts once. An explicit `FONTCONFIG_*` variable is kept, `CLAUDE_PRIVATE_FONT_CACHE=0`
  opts out, and `--diagnose` reports which cache the app uses.

### Quick Entry diagnostics (#281)

- **Every Quick Entry show now logs what the window sees.** `claude-patches.log` gets one
  `[quick-entry] shown WxH focused=... {textarea, focused, font, color, placeholder, caret, fonts}` line
  per show, so a bar without a visible text field can be told apart by its line: font not loaded, no
  keyboard focus, or colors from a theme. Public Electron APIs only.
- **A KDE shortcut stored without a key is named as such.** When the "register the following shortcut"
  dialog was dismissed once, Plasma keeps the shortcut with no key and never fires it; the re-bind log line
  now ends in `(no key assigned - set one in System Settings > Shortcuts > Claude)` instead of listing the
  id as if it were armed. Reproduced on Bazzite 44 (Plasma 6.7.5) after a fresh login.

## 2026-10-17

### Quick Entry hotkey survives a restart on KDE Plasma 6.7.4+ (#281)

- **The Ctrl+Alt+Space hotkey keeps working after the app restarts on Plasma 6.7.4 and later.** The first
  launch asked for the shortcut and it worked; every later launch left it dead while System Settings still
  listed it. The bundled Electron (Chromium 152) only binds a portal shortcut it does not find stored, and
  xdg-desktop-portal-kde 6.7.4 stopped arming stored shortcuts until the app binds them again (KDE bug
  523063; Chromium fixed its side on main on 2026-10-15, CL 8527334, in no shipped Electron). A new patch
  opens a second GlobalShortcuts portal session from the main process on every launch and re-binds the
  stored shortcut, which Plasma accepts without a dialog; Plasma then delivers the hotkey to the app's own
  session as on a first launch. Active only on KDE Wayland with KWin 6.4+, not on `CLAUDE_USE_XWAYLAND=1`
  launches (those grab keys through X11); `CDB_KDE_GS_REBIND=0` turns it off. Measured on Plasma 6.7.5
  (Bazzite 44 live) and 6.7.2 (Fedora 43, unaffected).

## 2026-10-16

### Menus in popped-out session windows work while the main window is hidden (#280)

- **On native Wayland, menus in a popped-out Code session no longer get stuck.** With the main window on
  another workspace (sway, and any compositor that stops drawing hidden windows), menus and dropdowns in a
  session window opened with "Open in new window" stopped closing, or did not open, until the main window
  was shown again. The session window's UI runs in the main window, which receives no animation frames at
  all while the compositor hides it (electron/electron#53814; `backgroundThrottling` cannot help). The main
  window's `requestAnimationFrame` now also advances on a 100 ms timer when no frame arrives, so a visible
  main window behaves exactly as before. X11 and XWayland sessions are untouched; `CDB_POPOUT_RAF_SHIM=0`
  turns the fix off.

### Developer tools switch in Settings -> Extra (community)

- **DevTools can be enabled from the Extra page.** The official build only opens DevTools (Ctrl+Alt+I,
  "Toggle Dev Tools" in the app menu) with `allowDevTools: true` in `developer_settings.json` in the profile
  directory, a file nothing in the app writes. The new Community Features row writes it. The shortcut
  works right away, the menu entry after a restart; an organization that disabled developer mode keeps
  DevTools off, as before.

## 2026-10-15

### Nix: `flake.lock` is committed (thanks @sophietelle, #278)

- **`nix run github:patrickjaja/claude-desktop-extra` works again.** Without a lock file in the repo,
  current Nix stopped with "cannot write modified lock file". The flake now ships one, which also pins
  nixpkgs so `electron_44` stays available after nixpkgs drops it. Release builds only touch
  `packaging/nix/package.nix`, so version bumps leave the lock alone; `nix flake update` refreshes it.

### Release CI installs every release the way users do

- **Each release is now installed from its published channels before it counts as done.** After
  publishing, CI runs the README's own install commands in fresh containers: the apt repo on Ubuntu
  22.04, 24.04 and Debian 12, the dnf repo on current Fedora and Rocky Linux 9, the pacman repo and
  the AUR on Arch, and `nix run github:...`. Each must install the release just published. The package
  tests only ever installed the freshly built files, which is how the missing `flake.lock` went
  unnoticed. A failing channel comments on the release's tracking issue.

## 2026-10-14

### Upstream v2.37337.1 (Electron 44.7.0)

- **Logout and `systemctl stop` no longer stall for 90 seconds.** With the bundled Electron 44.7.0, a
  stop signal sent to every app process at once (logout, `systemctl --user stop`, `pkill claude`,
  Ctrl+C) left the app spinning at full CPU in an endless loop of failed GPU-process relaunches until
  it was force-killed. It now exits about 3 seconds after its quit cleanup instead. Quitting from the
  tray or closing the window was not affected.
- **`fix_app_quit` no longer rewrites upstream's own quit.** Upstream's second `app.quit()` after its
  quit cleanup ends the app on Linux (0.4 to 0.9 s, measured on v2.26454.0 through v2.37337.1), so the switch
  to `app.exit(0)` is gone; the patch now carries only the 3-second backstop above.
- **No more thin frame around the window on XFCE, i3 and Awesome.** The bundled Electron 44.7.0 no
  longer paints its 4 px band inside frameless windows (measured on xfwm4: the window is exactly its
  content size). Hide window controls is no longer needed for that; the docs now describe it only as
  the switch that drops the window buttons.
- **Extra -> Deployment shows when each setting became available.** 24 settings that the panel still
  listed as "upstream gates this @next" now show the version that enabled them; the 10 that upstream
  still holds back keep the note.
- Two patches re-fitted, no behavior change. **Custom models:** upstream now builds the Code session
  env through a helper that applies managed proxy settings; our model variables go into that helper's
  input, so a managed proxy policy still applies on top. **Computer Use** (screenshot intro note):
  upstream moved its grant lookups into a function that can re-read them.
- **`openssh` is a new optional dependency** (Recommends on deb/rpm, optdepends on Arch), as in the
  official `.deb`: Claude Code SSH sessions can use the system ssh client and fall back to the built-in
  SSH engine without it.
- Extra -> Deployment knows the two new managed settings `developerModeEnabled` and
  `chatAdvancedFileAnalysisNetworkEnabled` and drops `toolPolicyRules`; the GrowthBook overrides
  template lists the 33 new flags of this release.

### Custom models: Fetch models reads a gateway's model info (thanks @stratosjl, #276)

- **A LiteLLM-based gateway's models arrive with their real window and capabilities.** When the list
  leaves a window unstated (gateway preset or no preset), Fetch models also reads the host's
  `/v1/model/info`: `max_input_tokens` sets the window, `supports_vision` / `supports_reasoning` false
  turn those off, and embedding, speech and transcription models are left out with a note. A host
  without the endpoint, or a failed answer, leaves the list as it was.

### Custom models: streams that put thinking inside a text block (thanks @stratosjl, #277)

- **GLM 5.3 on TensorX no longer falls back to non-streaming.** That LiteLLM-based gateway streams
  reasoning as `thinking_delta` inside a block opened as `text`; Claude Code refused the stream and
  resent the whole turn without streaming, paying for it twice. The preload now gives each run of
  thinking or text its own block and moves the later blocks up; a stream without the mix is untouched.
- **The usage line of such a stream** comes from the final `message_delta` when `message_start`
  counts nothing, marked `(end of stream, no cache figures sent)` instead of printing zeros.

## 2026-10-12

### Panel tabs (thanks @dels07, #274)

- **Opening a panel switches to it.** Pressing Anthropic's Diff / Browser / Terminal header button
  while another panel was showing added the new panel as a tab but left the old one in front. Opening
  a second panel rebuilds the whole side region, so the reconciler mistook the pass for its first one
  and restored the remembered tab. It now goes by its own per-session record of the tabs it last
  showed, so a panel it has never shown becomes the active tab. Switching sessions and re-enabling the
  feature still restore the remembered tab.
- **The first panel opens at half the width.** Opening a panel when none is open now splits the Code
  tab 50/50 between the conversation and the panel, instead of upstream's own proportion or a split
  left over from earlier. A split you drag to is kept for every further panel until all are closed.

### Extra settings pages

- **Filters get the caret.** Themes, Community, Anthropic and Deployment open with the cursor in their
  filter box, so you can start typing right away.
- **Every restart row has its own "Restart now".** Hide window controls, Native titlebar, Transparent
  window, Load large sessions in full and Allow non-Anthropic models now all show the button next to
  their switch while a restart is owed. The two window modes used a bar at the top of the panel
  instead, which was scrolled out of view by the time you flipped them; the other two rows had no
  button at all.

### Transparent window: the Code tab is see-through too

- The sidebar and the Code tab's File and Diff panels stayed nearly solid. The page wrapper and a
  full-window wrapper around the app both took the transparency, and the sidebar and each panel added
  one more layer on top, so they ended at about 99% opacity. The app frame is now the only see-through
  layer, so the sidebar, the conversation and the panels all show the same transparency.
- The File viewer's editor and line numbers and the Diff code view no longer paint their own dark
  background.
- The terminal stays solid: xterm draws it on a canvas that CSS cannot make see-through. Menus,
  dialogs and Ctrl+P quick open stay solid on purpose.

## 2026-10-11

### Custom models: switching to a model with a minimum output length (thanks @rcdri, #272)

- Switching a session to OpenRouter's `meta/muse-spark-1.3-contributor` failed with "Couldn't switch …
  HTTP 400: `max_output_tokens` The number must be `>= 16`". The CLI checks the model it switches to with
  `max_tokens: 1`, and some upstreams refuse fewer than 16 output tokens. The preload now sends
  `max_tokens` as at least 16. Anthropic's API (the native preset) still gets the CLI's request as it is.
- The **test** button in Settings → Extra → Models sent `max_tokens: 1` too and failed on the same
  providers; it now sends 16.

### Custom models: a User-Agent per provider, and the billing line left out on request (thanks @rcdri, #273)

- A provider's form (and `userAgent` in the file) sets the User-Agent of every request to it: the sessions',
  over the runtime's `Bun/<version>` (or the CLI's `claude-cli/… (external, claude-desktop, …)` on
  Anthropic's API), and the ones Settings makes (fetch models, test, detect), over `node`.
- **Drop the billing line** (`stripBillingHeader`) leaves the CLI's `x-anthropic-billing-header: …
  cc_entrypoint=claude-desktop …` block out of the system prompt sent to a compatible provider. Not offered
  for Anthropic's API, which uses it.
- Neither is a credential: both stay when a provider's base URL moves to another host.

### Custom models: Opper preset

- **Add a provider** offers **Opper (EU)**: the EU-resident gateway host `https://eu.gw.opper.ai`, with
  **Fetch models** reading its model list. The presets are now sorted alphabetically, the hand-filled
  gateway entry last.

## 2026-10-10

### Custom models in the Code picker (new community feature, thanks @hexadecimil, #270)

Models from Anthropic-compatible endpoints (DeepSeek, Kimi, GLM, MiniMax, Qwen, OpenRouter, a gateway
such as LiteLLM, or Anthropic's API on your API credit) can be added to the Code tab's model picker, next
to Anthropic's. Sessions on them go to that provider with your key; everything else stays on the
subscription. Unlike 3P mode, nothing is replaced. Off by default.

- Settings → Extra → **Models** manages providers and models: presets, Fetch models, a connection test
  and effort detection. The same settings can be written under `customModels` in
  `claude-desktop-extra.jsonc`.
- The entries are added to claude.ai's `/api/bootstrap` response. A preload in the Claude Code CLI
  (`BUN_OPTIONS`) forwards only the custom models' requests, reduced to what compatible APIs accept.
  Changes to keys, models and the switch apply to open sessions.
- Every model is also a sub-agent type, and each new session gets one system-prompt line about them.
  Optional app-wide settings: the web search model, the small/fast model and the default sub-agent
  model.
- Models default to a 1M context window (`claude-<id>[1m]`). A model with a smaller window is set to
  200k in its form.
- Claude models on Anthropic's API are listed as `claude-<provider>-<model>`, so they do not take over
  the subscription's entries. Their requests go through as the CLI writes them, prompt caching included,
  except the attribution line, which says `cc_entrypoint=cli`: the API refuses `claude-desktop` on an
  API key.
- Keys are stored in a 0600 file, never reach the page or a session's environment, and only go to the
  host they were saved for. Cowork, Dispatch and SSH sessions are not affected.
- Docs: [`docs/custom-models.md`](docs/custom-models.md).

## 2026-10-09

### Upstream v2.31226.0 (thanks @hexadecimil, #269)

- Re-fitted two patches. In both, upstream now runs a call inside the condition the patch anchors on
  (`if(<call>,!<test>)`): the suppressed renderer-gone log (the handler's first guard) and tray-less
  desktops (the close handler, which now calls `preventDefault()` there). The calls are accepted and kept
  where they are, so behavior is unchanged.
- **NixOS:** the official build adds `resources/disclaimer`, a small supervisor the app now starts stdio
  MCP servers, Claude Code sessions and the Android emulator through when the file exists. It asks for the
  FHS loader, so the Nix package now points it at the store's glibc loader; without that, those launches
  would fail on NixOS. Other formats ship it as is (it needs only glibc 2.34).
- **NixOS:** `resources/chrome-native-host` (the Claude in Chrome native-messaging host the browser starts)
  gets the same store loader, plus libgcc_s, so Claude in Chrome can reach the app on NixOS.
- **Local builds need Node 24 or newer** for the syntax check: the bundle now uses `await using`, which
  Node 22 cannot parse. The build says so instead of reporting upstream's own code as broken; CI's Arch
  container already has a current Node.
- Flag template 482 -> 515 entries (+34, -1), Extra -> Deployment catalog 179 -> 183 keys (new:
  `claudeCodeSettings`, `coworkFileReadCheck`, `toolPolicyEndpoint`, `toolPolicyRules`, shown read-only:
  Desktop ignores them in local and device-managed settings). Electron 44.4.3 and the .deb dependencies
  are unchanged.
- Audits: no new platform gate needs Linux work (the new capability keys are supported everywhere or
  off on every platform), the built-in MCP roster is unchanged, and `fix_ion_dist_linux` still finds both
  of its sites after ion-dist moved its config chunk.

## 2026-10-08

### Nix: `nix run` no longer crashes without `--no-sandbox` (thanks @ttytm, #268)

- The Nix package exited with `Illegal instruction (core dumped)` and no message whenever the launcher did not pass `--no-sandbox` (since the sandbox stopped being disabled for Wayland launches). Electron 44 (Chromium 152) traps in its sandbox-helper lookup when `CHROME_DEVEL_SANDBOX` is unset, before it ever tries the user-namespace sandbox. nixpkgs' own `bin/electron` wrapper sets that variable, but we exec the raw binary, so the wrapper never did. It is now set (`--set-default`) to the bundled `chrome-sandbox`. Any value avoids the trap, and the sandbox stays on: renderers run in their own user namespace with a seccomp filter.

## 2026-10-07

### Allow non-Anthropic models through a 3P gateway

- New opt-in **Allow non-Anthropic models** switch (Settings -> Extra -> Community Features -> Inference, off by default). It relaxes Anthropic's built-in filter that drops gateway model IDs which do not look Anthropic. Routes like `melious/deepseek-v4.1-flash` or `inceptron/zai-org/GLM-5.3` then survive in the Setup model list, the picker, the runtime session gate, gateway `/v1/models` discovery and `anthropicFamilyTier` pins. Without the switch they are silently dropped and the session falls back to the default model. HIPAA, admin allowlist and app-catalog gates are untouched, and 1P/Bedrock/Vertex/Foundry validation is unchanged. The setting is per mode (set it in 3P), takes effect on restart, and is locked by `allowNonAnthropicModels` in the hand-owned `claude-desktop-extra.jsonc`. Upstream's 3P setup wizard (Developer -> Configure Third-Party Inference) carries its own copy of the check in `ion-dist`. With the switch on, it no longer flags these models as "Doesn't look like an Anthropic model" or blocks Apply Changes; the setting reaches the wizard through its existing `desktopBootFeatures` boot payload. Patches: `add_feature_allow_non_anthropic_models.nim` and `add_feature_allow_non_anthropic_models_ion.nim`. `build-patched-tarball.sh` now runs every `resources/ion-dist` patch, not just `fix_ion_dist_linux`, and fails on a missing binary. Covered by `test-allow-non-anthropic-models.mjs`.
- New [docs/cookbook/](docs/cookbook/) with a first recipe: [non-Anthropic models via Opper (EU gateway)](docs/cookbook/opper-gateway.md).
- The remaining Extra rows (Files quick open, panel tabs, diff views, transcript limits, window controls) now also accept the 3P window (`app://localhost`), and their page scripts load there. Before this they showed "rejected: unrecognized sender" in 3P. The 3P setup wizard window is skipped, the same as for the Extra page.

### Extra settings now show up in 3P mode

- In third-party inference mode (gateway, Bedrock, Vertex, Foundry) the main
  window loads the bundled app from `app://localhost` instead of claude.ai.
  The Extra page was only injected into http(s) documents and its IPC handlers
  only accepted claude.ai / claude.com senders, so the Extra group never
  appeared in Settings there (the limitation noted on 2026-09-16).
- `app://localhost` is now an allowed origin for the Extra handlers and the
  window transparency (`cdb-wt:*`) handlers. Its parsed origin is the opaque
  `"null"`, so it is normalised to `app://localhost` first, the same way
  upstream's own IPC sender check does. Matching stays exact and main-frame
  only: `app://localhost.evil`, `app://localhost:1234`, `app://other`,
  `file://`, `http://localhost` and subframes are rejected.
- The page injection now uses the same origin list instead of "any http(s)
  page", and skips upstream's 3P setup window (`app://localhost/setup-desktop-3p`).
- With transparency on, the 3P main window's content now turns see-through
  as well, since it uses the same origin list.
- Covered by `test-deployment-main.mjs` (sender guard + a new dom-ready
  injection section) and `test-window-transparency.mjs`.

### Model list shows object entries instead of `[object Object]`

- `inferenceModels` entries can be objects (`{ "name": ..., "labelOverride":
  ..., "supports1m": ... }`), which upstream's own 3P Setup writes. The Extra
  page joined them as strings, so each showed as `[object Object]`, and saving
  the field would have written that literal text back over the real list.
- Object entries now show as one JSON line each, and a line starting with `{`
  parses back to an object on save (it must carry a non-empty `"name"`; a
  broken line is rejected with its line number). Plain ids are unchanged, and
  other list fields never parse JSON.
- Covered by `test-deployment-main.mjs` and `test-extra-settings-dom.mjs`.

### Upstream v2.26454.0

- Re-fitted three patches to the new build: transcript limits (the session
  manager now passes an extra option first), the built-in MCP open-url
  handler (now wrapped in `Object.assign`, and it calls
  `require("electron")` directly so a shadowed variable can no longer break
  it at runtime), and open-in-editor (VS Code, Cursor and Zed detection now
  share one lookup that also tries `vscode-insiders://`; the Linux handler
  lookup and the file-icon guard cover it).
- **File types and sandbox deps, matching the official package:** `.mcpb`,
  `.dxt` and `.skill` files now open in Claude Desktop (every package registers
  the MIME types; the AppImage registers them per user on first launch).
  `bubblewrap` and `socat` are now recommended/optional dependencies -
  Claude Code shell commands under an organization sandbox need both on Linux.
- **Tray-less desktops:** upstream now quits on window close itself when a
  Wayland session has no tray host, so `fix_tray_less_desktops` keeps only
  its other half: a hidden autostart launch still shows the window when there
  is no tray to reach it from.
- The official native module no longer needs anything above glibc 2.34; the
  glibc floor step stays in the build as a guard.
- Flag template 450 -> 482 entries (+34, -2), Extra -> Deployment catalog
  176 -> 179 keys (new: `disableConnectorSignInInApp`,
  `microsoftAuthDefaultAccount`, `quickWriteEnabled`).

## 2026-10-06

### Upstream v2.19675.1

- **New dependency: PipeWire.** The official native module now links
  `libpipewire-0.3.so.0` (upstream's `.deb` added `libpipewire-0.3-0`), and the
  app does not start its file containment without it. Every package now
  declares it.
- **glibc 2.34 floor kept.** The same module also asks for glibc 2.39 (for two
  optional functions), so it failed to load on RHEL 9, Ubuntu 22.04 and Debian
  12 and file access through it refused to work. The build now marks that
  requirement optional, and CI checks the result for x86_64 and aarch64.
- **Computer Use:** the official build now ships its own Linux Computer Use
  (XTest on X11, RemoteDesktop portal on Wayland), as a per-account rollout that
  needs GNOME 46+ or a current Plasma and skips wlroots. Our bridges stay on for
  every account and every session type and take precedence; `fix_computer_use_linux`
  was re-fitted to the new gates and screenshot wording.
- **Profiles:** upstream now sets the main window title itself on every
  navigation, which dropped the `(work)` suffix. `fix_profile_window_title`
  now wraps that window's `setTitle`, so the suffix stays.
- **Removed, upstream ships it:** `fix_detected_projects_linux` (Recent Projects
  now finds VS Code, Cursor and Zed under XDG paths and reads them in-process, so
  `sqlite` is no longer an optional dependency).
- **Removed, upstream dropped the feature:** `fix_browse_files_linux` (the
  file dialog is files-only on every platform now) and the Chrome extension
  auto-install part of `fix_browser_tools_linux` (upstream no longer installs it
  on any platform).
- `enable_local_agent_mode` finds the feature registry in the right chunk again
  (its minified name now repeats across chunks).
- `claude-desktop --diagnose`: the GlobalShortcuts portal probe follows the
  app's new check (a portal reporting version 0 counts as unavailable); the
  `sqlite3` line is gone.
- Flag template 387 -> 450 entries, Extra -> Deployment catalog 178 -> 176 keys
  (new: `coworkEDRIntegration`, `coworkEDRIntegrationVendor`,
  `deniedPluginMcpServers`, `claudeInChromePasswordManagersEnabled`,
  `inferenceGatewayManagedClaudeCode`, `sharingEndpoint`; the `selfHosted*`
  credential keys and `deviceToolsEnabled` are retired upstream).

## 2026-10-05

### Transparent window: live transparency slider

- Settings -> Extra -> Transparent window has a **Transparency** slider (0-90%,
  higher = more see-through). It changes the window live while you drag and
  saves `windowTransparencyLevel` (default 0.2) on release; the env override is
  `CLAUDE_WINDOW_TRANSPARENCY_LEVEL`. It is disabled when
  `claude-desktop-extra.jsonc` or the env variable sets the value.
- `windowOpacity` / `CLAUDE_WINDOW_OPACITY` are still read (as 1 - value);
  saving from Settings replaces `windowOpacity` in the `.json` with the new key.
- Turning the switch on or off shows a **Restart now** button: a see-through
  window can only be created at startup.

### Fixes (thanks @rmbruntz, #264)

- The Extra settings tabs no longer hide the whole content pane. On the current
  claude.ai markup the scrolling body sits under a `display: contents` wrapper
  and a flex column instead of directly in the pane, so the search found nothing
  and took over the entire pane: the close button went with it, and the panel
  sat on the dialog card instead of on the pane's own background. The search now
  goes down through wrappers, and only the scrolling body is replaced.
- Transparent window: dialog cards, the Settings modal among them, stay solid.
  They share their classes with the Claude Code content card, which fades with
  the window, so the page behind showed through anything mounted directly on a
  dialog.

## 2026-10-04

### Load large sessions in full (thanks @rmbruntz, #263)

- New community feature: Settings -> Extra -> Community Features -> **Load
  large sessions in full** (off by default). Claude Desktop only loads the last
  50 MiB of a Code session's transcript plus 32 MiB of subagent activity and
  hides the rest behind "This session is too large to load in full", which
  sessions with many inline browser screenshots reach within hours. With the
  switch on, the limits are 256 MiB and 192 MiB; `transcriptLimitsMainMiB` and
  `transcriptLimitsSubagentMiB` (8-1024) change them. Off leaves every upstream
  limit as shipped. Takes effect after a restart.
- Large sessions cost memory: the session cache is sized to the machine's
  memory, so a small machine keeps fewer sessions cached instead of running out.

### Fixes

- The startup lines of Files quick open, panel tabs, diff views, window controls
  and transparent window now reach `claude-patches.log`. They were written before
  the log was ready and got lost.
- `scripts/validate-patches.sh` applies patches in the build's order, so a patch
  that builds on an earlier one validates the same way it builds.

## 2026-10-03

### Transparent window (thanks @mike-899, #262)

- New `add_feature_window_transparency`: Settings -> Extra -> Community
  Features -> **Transparent window** (or `"windowTransparency": true`) opens the
  main window see-through; `"windowOpacity"` (0.1-1, default 0.8) sets how much
  of the sidebar and chat surfaces stays opaque. Blur behind the window is the
  compositor's job. Applies on the next start and needs the integrated titlebar.
- A transparent window has no window buttons and no shadow: close and maximize
  through the window manager and resize from the outermost few pixels. On X11
  a compositor must be running. Works best on tiling compositors.

## 2026-10-02

### Tray left-click and titlebar gap fix (thanks @Scrimas, #260 #261)

- New `fix_tray_left_click`: left-clicking the tray icon now shows the app.
  Upstream never listened for the tray's `click` event, so on Linux a
  left-click did nothing and the window was only reachable through
  right-click -> "Show App". If Claude is already the focused window, a
  left-click hides it to the tray instead, the same as the close button.
- `add_feature_window_controls`: with **Hide window controls** or **Native
  titlebar** on, the claude.ai header no longer leaves a 120 px gap where the
  window buttons used to be.

### AUR .SRCINFO complete again

- The AUR `.SRCINFO` was missing `install`, `optdepends` (incl. the per-arch
  ones), `provides`, `conflicts`, `replaces` and `options`, so the AUR page
  and helpers (yay, pikaur) showed incomplete metadata and could not see the
  conflict with `claude-desktop` before building. CI now generates it with
  `makepkg --printsrcinfo` and fails the build if it drifts from the
  PKGBUILD. The built packages were never affected.

## 2026-09-28

### Upstream 2.9939.4

- `fix_browser_tools_linux`: the native browser list gained a Prisma Access
  Browser entry after Edge; the patch keeps it and still appends
  Chromium/Brave/Vivaldi/Opera.
- `fix_computer_use_linux`: the Computer Use server's `isEnabled` now also
  checks `!cliInSandboxVm` on the ccd branch; the handleToolCall anchor
  accepts it.
- `fix_native_frame`: the integrated title bar's overlay read `nativeTheme`
  through an Electron alias captured from a different code-split chunk. On
  2.9939.4 that alias was undefined at the window site, so the main window
  never opened (`reading 'shouldUseDarkColors'`). It now uses
  `require("electron")` directly.

## 2026-09-27

### matugen recipe: pin dark/light, pale-wallpaper fallback

- `contrib/matugen/set-mode-from-wallpaper.sh` takes `CDB_MODE=auto|dark|light`.
  `auto` (default) keeps the luma detection. `dark`/`light` pins the mode, so a
  bright wallpaper no longer flips the desktop to light while the colors still
  follow the wallpaper.
- In dark mode, very pale wallpapers used to get a light primary container and a
  pure white accent from `scheme-fidelity`. They now fall back to `scheme-tonal-spot`
  automatically (`CDB_PASTEL_LIMIT`, default 0.75; skipped when
  `CDB_MATUGEN_SCHEME` is set). See [Themes](docs/themes.md).

## 2026-09-25

### Launcher: persistent Electron flags file

- The launcher reads Chromium/Electron flags from
  `~/.config/claude-desktop-flags.conf` (`$XDG_CONFIG_HOME` honored; `#`
  comments and blank lines ignored), the same convention as the AUR
  `claude-desktop` package. Contributed by [@ytinyui](https://github.com/ytinyui)
  in [#257](https://github.com/patrickjaja/claude-desktop-extra/pull/257).
- The file's flags are treated like command-line arguments that come before your
  own: they override the launcher's automatic `--ozone-platform=` and
  `--password-store=` choices, feature lists are merged, and the real command
  line still wins. See [Environment Variables](docs/environment-variables.md#persistent-electron-flags).

### Repo cleanup

- The repo root is down to 7 files. The README leads with a quick-install table and
  keeps a "Reporting a bug" block (`--diagnose` + `claude-patches.log`); details moved
  to `docs/` (new `troubleshooting.md` and `command-line.md`; `PATCHES.md` is now
  `docs/patches.md`). AGENTS.md is half its size.
- Removed docs superseded by skills: `update-prompt.md`, `UPDATE-PROMPT-CC-INPUT-MANUAL.md`
  and `AGENT_TEAM_PROMPT.md` (the `/update` and `/audit` skills), `wayland.md` (merged
  into `docs/`), `CLAUDE.md` (AGENTS.md is read natively).
- `PKGBUILD.template` and `claude-desktop-extra.install` moved to `packaging/arch/`;
  the generated PKGBUILD and the release assets are unchanged.
- The absorption probe keeps its (empty) exception list in the script instead of
  `CONSTRAINTS.md`; the gates are unchanged.
- The new-version tracking issue gets a short inline body instead of a template.
- Arch install now leads with the AUR (`yay -S claude-desktop-extra`) in the README and on
  the website; the signed pacman repository stays as the no-AUR-helper option.

## 2026-09-23

### Linux portability pass

Upstream's Linux build assumes Debian/Ubuntu with systemd, GNOME and a standard
`/usr`. This pass closes the places where that assumption silently cost a feature
on the other distros and desktops we ship to.

**New patches (48 -> 50 after one removal):**

- `fix_host_tool_paths_linux`: the app runs `busctl`, `secret-tool` and
  `kwallet-query` from `/usr/bin` only. Where they live elsewhere (NixOS), it now
  finds them on PATH; hosts that have the `/usr/bin` file are unchanged. This
  brings back Wayland global shortcuts and the Quick Entry hotkey on NixOS, and
  keyring-encrypted cookies in Chrome import. `fix_detected_projects_linux` does
  the same for `sqlite3`.
- `fix_tray_less_desktops`: on a Wayland session with no tray host (GNOME
  without AppIndicator, sway or niri without a tray bar), closing the window
  quits instead of hiding it into a tray that does not exist, and a hidden
  autostart launch shows the window.
- `fix_keep_awake_linux`: "Keep computer awake" holds a logind idle inhibitor
  on Sway, Hyprland, niri, i3 and other desktops without a GNOME or freedesktop
  power service, where Chromium's blocker did nothing.
- Removed `fix_cross_device_rename`: none of the renames it wrapped can cross
  filesystems, and two of its rewrites were wrong.
- Tightened `enable_local_agent_mode`, `fix_quick_entry_position`,
  `fix_computer_use_linux`, `fix_startup_settings` and `fix_app_quit` (dead and
  assert-only steps dropped, exact match counts) plus exact counts in a dozen
  more. No behavior change. The orchestrator refuses an already-patched extract.

**Computer Use:** a bridge is used only after it answers a quick `--version`
run; one that cannot run on this system falls through to the next tier and the
log names the cause (PipeWire or glibc too old, NixOS loader, wrong CPU). NixOS
KDE now reaches the spectacle fallback. App listing follows `XDG_DATA_DIRS`
(NixOS, snap, `/usr/local` apps), and tool detection no longer needs `which`.

**Packaging:**

- `.deb`: replaces Anthropic's own `claude-desktop` package cleanly (Conflicts +
  Replaces); recommends `gnome-keyring | plasma-workspace` and `libsecret-tools`;
  suggests `gjs` and `ydotool (>= 1.0)`.
- `.rpm`: conflicts with `claude-desktop`; recommends `qemu-system-<arch>` or
  `qemu-kvm`, so QEMU is pulled on RHEL too.
- RHEL 9 Cowork: RHEL ships QEMU only as `/usr/libexec/qemu-kvm`. The `.rpm`
  installs a `qemu-system-<arch>` shim for it, and the launcher puts the shim on
  PATH when no other QEMU is found. The workspace VM boots on RHEL 9 x86_64.
- The GNOME Shell search provider is registered in the `.deb`, `.rpm`, pacman
  and Nix packages (needs `gjs`).
- Nix: x86_64 only, as built; `python3`, `xdg-utils` and `sqlite` on the
  wrapper's PATH; "Start at login" and profile entries run through the wrapper
  and survive garbage collection.
- Local builds fail unless every binary in the tree matches the package
  architecture.

**Launcher:** named profiles refresh from `CLAUDE_ELECTRON`, and
`--create-profile` is refused in the AppImage (use `--profile=NAME`).
`CLAUDE_USE_XWAYLAND=1` needs `DISPLAY` and now works on niri with
xwayland-satellite. The KWallet probe falls back from `busctl` to `dbus-send` to
`gdbus`. The AppImage no longer leaks its bundled libraries into child processes.
A compositor started from a TTY gets `XDG_SESSION_TYPE=wayland`.
`claude-desktop --diagnose` gains a Host capabilities section (each tool the app
needs, found or missing, and what stops working without it), the portal probe
exactly as the app runs it, a run check of all four Computer Use bridges, tray
host, keep-awake and Bluetooth checks, and a closing Problems found list.
`--diagnose` and `--help` have no side effects any more.

**Docs:** per-compositor Quick Entry binds (Sway, river, niri, Hyprland,
GNOME), the missing environment variables, Cowork notes per distro and board
(Debian 12 has no usable `virtiofsd`, RHEL 9, Raspberry Pi 5 RAM, Jetson
`/dev/kvm`), and corrected claims about Computer Use coverage, per-profile
window identity, flag and feature counts, Nix on ARM and the 3P log directory.

### Build: every patch must still do something

Upstream works on the same Linux gaps we patch. When it ships one natively, the
patch's "already patched" branch reports success, so the build stayed green while
we carried a patch that changed nothing. `scripts/check-upstream-absorbed.py` now
runs in every build, before the patches apply. It replays each patch against the
pristine bundle and fails when a patch (or one of its sub-patches) finds its end
state already present. That patch is then audited and removed. The probe also
re-runs each patch on its own output to prove it is idempotent. The rules are in
the new `CONSTRAINTS.md`. After the portability pass below, all 50 patches are
active and idempotent with no exceptions left.

### Claude Desktop v2.7032.0

The auto-release stopped on one sub-patch. It was an assert, not a real breakage.
`enable_local_agent_mode` Patch 3n checked that SSH remote sessions still forward
plugins and MCP servers without a flag gate (upstreamed in v1.18286.0). It looked
for the method `resolveSshControllerForMcp`, which upstream has now moved into a
module-level helper. The body is the same, `if(e)return <controller>(e)`, still
without a gate, and it is still called from both `createMcpServer` and
`reconcileServers`. Patch 3n injected nothing, so under the retired-guard policy
(AGENTS.md Rule 4/6) it is removed rather than re-anchored. The patch's
EXPECTED_PATCHES goes from 7 to 6.

Every other patch applied unchanged. Spot-checks confirmed that the Computer Use,
Quick Entry, GrowthBook-override and Extra-settings injections still land on the
intended sites.

- **Electron** 44.2.0 -> 44.4.3. No new native modules.
- **GrowthBook catalog:** +33 / -5 flags. None is platform-gated. The
  `claude-desktop-extra.jsonc` template now covers the new flags.
- **Deployment panel:** the managed-settings catalog goes from 171 to 178 keys:
  - added: `keepAwakeEnabled`, `codeAllowedRepositories`, `deviceToolsEnabled`,
    `inferenceIdpOidc`, `inferenceIdpAuthFlow`, `claudeCodeProcessWrapperEnabled`,
    `disableLocalConfigCache`, `mcpScheduledTaskApprovalLifetimeDays`
  - removed: `selfHostedOidcTokenStorage`
- **New upstream features:**
  - `resources/claude-browser-shim.js`, a `$BROWSER` shim that opens links from a
    Code session in its Browser pane and falls back to `xdg-open`.
  - A new built-in MCP server, `ccd_turn` (`update_plan`, `wrap_up`).
  - A Linux-only repaint fallback for Preview/Browser tabs whose first frame is blank.
  - No new darwin/win32 gates that block Linux.

## 2026-09-22

### Nix: the built-in terminal spawns a shell again

Every terminal tab on NixOS showed "Failed to spawn shell", and `main.log` recorded the
pty-host worker exiting with `Cannot find module './prebuilds/linux-x64/pty.node'`. The
file was there; the message was node-pty's wrapper around a failed dlopen. The `.deb`'s
prebuilt `pty.node` links `libstdc++`, and on every other distro the system library path
supplies it. On Nix nothing does: nixpkgs' Electron carries Chromium's own static libc++
and links no `libstdc++` at all, so the process had no loaded copy to satisfy the binding
with and no RPATH to find one by.

`packaging/nix/package.nix` now gives `pty.node` its own RPATH to the stdenv `libstdc++`
(and fails the build if the binding is not where the `.deb` puts it). The RPATH goes on
the binding rather than on the wrapper's `LD_LIBRARY_PATH`, which the app hands down to
every shell, MCP server and Claude Code it spawns.

### Nix: pin Electron to the major upstream builds against

`flake.nix` took nixpkgs' default `electron` alias, which is Electron 43 today while
v2.2553.1 ships on Electron 44. `package.nix` already said to pin the major at the call
site; the flake now does so with `electron_44`. Consumers who `follows` an older nixpkgs
without that attribute can still override `electron` themselves.

Verified while reviewing: the bundled `pty.node` is the only native binding this affects. The
`.deb` ships exactly two `.node` files, and the other one (`@ant/claude-native`) links no
`libstdc++` at all; `pty.node` lists `libstdc++.so.6` and `libgcc_s.so.1` in `DT_NEEDED` with an
empty RPATH, and the single gcc-lib entry covers both. The two fixes are also genuinely
independent - `pty.node` is N-API (no `node::` symbols), so it was never the Electron major that
kept it from loading. nixpkgs' `electron_44` is 44.3.0 against the `.deb`'s 44.2.0: same major,
same `NODE_MODULE_VERSION` 149, so the prebuilt binding stays ABI-compatible.

Contributed by ZhengRong Feng ([@Konakonai](https://github.com/Konakonai)) in
[#254](https://github.com/patrickjaja/claude-desktop-extra/pull/254) - thanks!

## 2026-09-18

### Claude Desktop v2.2553.1

Upstream's first 2.x release, and a full re-minify: not one of the 157 content-hashed
chunks in v1.49585.0 survives into the 201 of v2.2553.0, and `index.js` and
`index.pre.js` differ too. Every patch pattern re-matched against freshly minified
text rather than surviving by luck. Exactly one sub-patch needed re-anchoring.

v2.2553.1 landed during the same pass. It re-emits every chunk hash again but is
semantically identical where our work is pinned: the same set of flag ids, the same 171
managed-settings keys, the same 199 chunks and the same darwin/win32/linux gate counts,
on the same Electron 44.2.0. All patches apply to it unchanged, so the audit below holds
for both and `.upstream-version` records v2.2553.1.

**Computer Use: the tool handler gained a state argument.** Upstream reshaped the
internal-MCP server definition. The Computer Use server now exposes a
`createToolHandler` that builds a per-handler state object and passes it as a new
leading argument, so `handleToolCall` went from `(toolName, input, session)` to
`(state, toolName, input, session)`, and the dispatcher moved onto that state as a
memoized slot instead of being a plain `factory(session)` call.

- `patches/linux/fix_computer_use_linux.nim` matches the four-argument signature, and
  its dispatcher anchor now captures the whole init expression rather than just the
  factory name, so the teach-mode forward reuses upstream's own memoization whatever
  arguments that factory grows. A new assertion fails the build if the captured
  expression does not take the session parameter.
- `js/cu_handler_injection.js` passes the state through on the `computer_batch`
  recursion.
- The per-call compliance deny still has parity with upstream: the gate the handler
  now calls in its preamble resolves to the same function the patch captures into
  `globalThis.__cdbCuHipaa`. The Computer Use action surface is unchanged at 17
  actions, and upstream still ships no native Linux executor, so the patch remains
  load-bearing.

**Nothing else moved against us.** No PORTABLE gate appeared, no new Linux-blocking
gate, no reclassification: the 22 `process.platform==="linux"` sites are
content-identical, not merely count-identical. The one platform-gated new feature,
the `coworkCopperHeron` watch-record sub-mode, is inert on Linux, which ships neither
the recorder provider nor the window entry it loads. One change is Linux-favourable:
a local Claude Code session that fails for want of a sandbox now reports
`sandbox_required_unavailable` instead of a generic crash. The eIPC sender-origin
allowlist our Extra settings guard mirrors is unchanged, so that guard stays in sync.

### Restarting from the Extra page no longer kills a running Cowork task

`cdb-app:relaunch`, the restart the Extra settings page performs to apply a titlebar-mode
switch, called `app.relaunch()` followed by `app.exit(0)`. `app.exit()` emits neither
`before-quit` nor `will-quit`, so it skipped every one of the app's registered quit-cleanup
handlers. The Cowork VM was killed rather than stopped, MCP child processes were cut off
mid-flight, web storage was not flushed, and the main window's geometry was never persisted
- which is worst precisely here, since the rows that ask the user to restart are the ones
that change window chrome.

It now calls the app's own relaunch primitive, which sets the latch that clears the
before-quit interceptor, then quits so the full cleanup pass runs and the relaunch happens
at the end of it. The old path remains as a fallback, so if the anchor ever moves the button
degrades to the previous behaviour instead of doing nothing.

### Computer Use on GNOME Wayland: the portal session can no longer be left running

Releasing the Computer Use lock while `session-start` was still waiting on the GNOME
RemoteDesktop consent dialog lost the update: `session-end` ran first, then the pending start
resolved and marked the session active again with no lock held, leaving the
`gnome-portal-bridge` daemon alive until the process exited. `_gnomeSessionEnd` now clears
the flag on entry and awaits any in-flight start before ending the session, and publishes
that teardown so a lock re-acquired mid-teardown queues its start behind it instead of
opening a second portal session and a second consent dialog. It also records whether a session is
wanted at all, so a release that arrives while a start is merely QUEUED behind a teardown
cancels it instead of bringing the portal up with no lock held, and it skips the teardown
when nothing was ever started. That is the whole of the shape the KDE path already used. The session transitions are now logged, so the ordering
is greppable in `claude-patches.log` rather than invisible, and
`scripts/tests/linux/test-cu-gnome-session-lifecycle.mjs` pins all three orderings
(it fails against the old code).

**Baselines refreshed** against v2.2553.x: `PLATFORM_GATE_BASELINE.md`,
`CLAUDE_FEATURE_FLAGS.md`, `CLAUDE_BUILT_IN_MCP.md` and `ION.md`. Feature flags grew
354 to 415, the static registry 73 to 89 and the async merger 13 to 17; the
Extra -> Deployment key catalog grew 143 to 171, including a ten-key self-hosted
family and four session-retention keys. ion-dist is structurally unchanged and both
of its patch sites still resolve by content signature.

## 2026-09-16

### Extra settings: the IPC sender guard now checks the origin, not just the scheme

`__cdbEx_okSender` in `js/extra_settings_main.js` accepted the main frame of any `http(s)://`
webContents. Every other main-process module (panel tabs, files quick-open, window controls, diff
views) compares the parsed origin against an exact allowlist, and the Extra handlers are the ones that
matter most: `cdb-deploy:set` / `cdb-deploy:save-raw` write the 3P gateway URL, its API key and the
bootstrap URL, and `cdb-app:relaunch` restarts the app. Reaching them needed a page from another origin
to end up in the main frame of a webContents that carries the `cdbExtra` preload, so the practical
exposure was small, but the guard was weaker than its siblings for no reason.

- The guard now uses the same `ALLOWED_ORIGINS` list and parsed-origin comparison as the sibling
  modules. `https://evil.example`, `https://claude.ai.evil.example`, `http://claude.ai`,
  `https://claude.ai:8443` and `https://user@claude.ai@evil.example` are all rejected; the four real
  origins still pass. An unparseable URL or a sender without `isDestroyed()` fails closed.
- `scripts/tests/core/test-deployment-main.mjs` now proves it: nine foreign `https` origins are refused
  by `cdb-deploy:set` and `cdb-app:relaunch` and nothing lands on disk. Before the change the same
  harness showed a foreign sender successfully writing `inferenceGatewayBaseUrl`.
- The dom-ready page injection is unchanged: it still runs on every non-localhost http(s) document,
  because it is not a security boundary (the page script only mounts the panel on claude.ai and
  every IPC call re-validates the sender).

The four origins are the right contract, not a guess: upstream's own eIPC sender validator enforces
exactly the same production set. Third-party inference is unaffected - in 3P mode the main window
loads `app://localhost`, which our http(s)-only injection gate has always skipped, so the Extra panel
never mounted there in the first place.

Contributed by Mike Gordievsky ([@mike-the-enginer](https://github.com/mike-the-enginer)) in
[#249](https://github.com/patrickjaja/claude-desktop-extra/pull/249) - thanks!

## 2026-09-10 (later)

### Launcher: five dead Chromium arguments removed, and the titlebar decision left to the app

`strings` on the bundled Electron 44.2.0 says the launcher had been passing five things it no longer
knows: the `CustomTitlebar` and `WaylandWindowDecorations` and `UseOzonePlatform` feature names, the
`--enable-transparent-visuals` switch, and the `ELECTRON_USE_SYSTEM_TITLE_BAR` variable. Chromium ignores
what it does not recognise, so none of them did anything, but their comments claimed they were
load-bearing and one of them justified a whole config read.

- All five are gone. What actually opens the native window is `frame:true` in
  `patches/linux/fix_native_frame.nim`, decided app-side, and a Wayland launch now carries
  `--enable-features=GlobalShortcutsPortal` alone. Verified on KDE Plasma 6 Wayland: native titlebar
  mode from the saved switch produces the same real Breeze titlebar with the flags as without them.
- **The launcher no longer reads the titlebar config at all** to decide anything. Its only reason to was
  to derive those dead arguments, while `js/window_controls_pref.js` reads the same keys itself from the
  userData dir the app is actually using. Dropping it removes the documented third-party limitation:
  a 3p deployment relocates userData to `<userData>-3p`, which the launcher never looked at, so a saved
  switch is now honoured there like anywhere else.
- The config is still read for `--diagnose`, and that read had a bug of its own: it took the first of
  `claude-desktop-extra.jsonc` / `.json` that merely EXISTED and stopped. The `.jsonc` ships as a
  commented template, so its presence hid every switch the Extra panel had written to `.json`. Both
  files are now merged **per key**, `.jsonc` winning for keys it defines, which is what the app does and
  what the template's own header documents. This only ever affected the launcher's log line, never the
  window.
- `--diagnose` now reports which config files it read, the stored value of each switch, and whether an
  environment variable is overriding it - including an explicit `=0`, which is an override in its own
  right and used to be reported as "no override set".

## 2026-09-10

### Settings -> Extra: styling that survives a login, and a nav group that lands in any language

- **The Extra settings page kept its stylesheet for one document only.** Electron's `insertCSS` is
  scoped to the document that is live when it runs, and the panel's sheet was inserted once per
  `webContents` and never again. That is fine for the ordinary boot, where the first `https` page the
  main window loads is the app itself, and wrong for every start that goes through `/login`: the sheet
  landed on the login document, the app then replaced that document, and the one-shot guard blocked the
  re-insert for the rest of the process. Settings -> Extra then rendered as unstyled text running past
  the edge of the dialog. The sheet is now re-inserted on every `dom-ready`, dropping the previous
  document's key first so sheets cannot stack, which is the same shape the theme engine has always
  used. Measured on Electron 44.3.0, the bundled major: with the old shape the injected rule reads back
  on the first page and is gone after a full navigation; with the new one it holds across both.
- A rejected `insertCSS` now writes `insertCSS rejected: <reason>` to `claude-patches.log` instead of
  being dropped by an empty handler, so the next failure of this kind leaves evidence. The old guard had
  a second failure mode for the same reason: it marked the `webContents` before the insert resolved, so
  one transient rejection killed the panel's styling permanently rather than for one load.
- **The Extra nav group is no longer found by English text alone.** Both the settings nav and the group
  header to insert next to were matched against English labels, so a translated interface fell through
  to the divider fallback - and a language sharing fewer words with English than Spanish does would
  have dropped below the match threshold and got no Extra group at all. The nav is now located by the
  `data-testid` attributes upstream puts on its own rows, which are build hooks rather than UI text and
  read the same in every language, and the rows are then enumerated off the container's structure so
  the groups upstream leaves untagged still come along. The insertion anchor gained two structural
  tiers behind the label match: the header that follows the marked group, which is the desktop group in
  any language, and failing that the last group that has a list of its own.
- The shape line in `claude-patches.log` grew a `via=` field saying how the nav was found, and names a
  structurally found anchor by its tier (`hdr[#structure]`) rather than by its text, because that text
  is the user's interface language and page content does not belong in the log. `via=testid` with
  `hdr[#structure]` is the healthy line outside English.
- Two new test harnesses cover this: the DOM suite gained the same captured nav in Spanish, with and
  without the test ids, asserting the cloned header-and-list pair lands in the right place and that no
  translated word reaches the diag channel; and a new main-process harness pins the stylesheet
  lifetime, including that a `file://` first load does not consume the insert.

### Launcher hardening

An audit of `scripts/claude-desktop-launcher.sh` - the one file every package installs byte-identical -
turned up nine defects, none of which had ever been reported. Each was reproduced before being fixed, and
each fix was re-run against the previous behaviour to confirm it changes what it claims to.

- **The Chromium sandbox was disabled for every Wayland and XWayland launch.** `--no-sandbox` was added
  per session type rather than per package, so Wayland users ran remote claude.ai content unsandboxed
  while the `.deb`, `.rpm` and pacman packages were busy installing `chrome-sandbox` 4755 root and CI was
  failing the build if it was not. The sandbox has nothing to do with the display backend: only the
  AppImage genuinely needs it off, because a FUSE mount cannot carry a SUID bit. It is now added for the
  AppImage alone, with `CLAUDE_DISABLE_SANDBOX=1` as an escape hatch.
- **A failed per-profile refresh deleted the profile's Electron binary and then launched it.** The
  refresh removed the old binary before writing the new one, so a full disk, a quota or a read-only home
  turned a stale binary into no binary - and the launcher went on to `exec` the path it had just deleted.
  The deletion outlived the launch, so every later start silently lost the per-profile identity and
  `--create-profile` refused to repair it. The replacement is now staged beside the old one and renamed
  into place, and the promised fallback to the canonical binary actually happens.
- **A sibling symlink to a file upstream had removed made every launch re-copy the binary, forever.** The
  staleness check treats any dangling sibling as "needs refresh", but the repair only visited names that
  still exist in the current install, so the trigger could never clear. On a separate `/home` without
  reflink support that is a ~228 MB copy on every single start. Stale links are now pruned.
- **`--create-profile` run while a profile was active pointed every shared symlink at itself**, breaking
  the Electron install for all named profiles until the next launch repaired it. Mirroring a directory
  onto itself is now a no-op.
- **A stale `SingletonLock` in a 3p deployment blocked every launch.** The cleanup only knew the 1p
  userData dir, although the `--reload-theme` probe a few hundred lines above already walked both.
- **An unwritable `~/.cache` stopped the app from starting.** One `sudo claude-desktop` is enough to
  leave the log dir root-owned, and under `set -e` the unguarded `mkdir` was the first thing the launcher
  did. Logging is a convenience and can no longer abort the launch, or print anything when it fails.
- **`PATH` was repaired 2100 lines after everything that needed it.** The block exists because a
  `.desktop` launch can start with an empty `PATH`; it now runs first, instead of after the `mkdir`,
  `find`, `ps`, `python3`, `gsettings` and `setsid` calls that were failing without it. With an empty
  `PATH` the launcher used to die at line 77 with `mkdir: command not found`.
- **Every `claude://` URL exited silently when `XDG_RUNTIME_DIR` was missing** (a `su - user` session, a
  container, a non-systemd distro): `2>/dev/null` hid the message from `find` but not its status, and
  `pipefail` turned that into a wordless exit 1, so SSO callbacks did nothing at all.
- **`--diagnose` refused to run without a display** - over SSH or from a VT, which is exactly where a
  user diagnosing a GUI that will not start would run it. It is now exempt from the display check, and
  the subcommands that only report or clean up (`--help`, `--list-profiles`, `--unintegrate`,
  `--delete-profile` and friends) no longer refuse to run when the Electron binary is missing, which is
  precisely when someone needs them.
- Chromium collapses duplicate switches last-wins, and the launcher emitted two `--disable-features=` on
  a Wayland + native-titlebar launch. Only ordering luck decided the survivor was the Vulkan workaround
  that prevents a silent no-window startup. Feature names are now accumulated and emitted once, with any
  `--disable-features=` / `--enable-features=` the user passed folded in rather than silently replacing
  ours.
- The AppImage's `AppRun` left a trailing empty element in `LD_LIBRARY_PATH`, which the dynamic loader
  reads as the current directory, so every AppImage launch searched `$PWD` for shared objects.
- `CLAUDE_MENU_BAR` was advertised in `--help` and in the environment-variables doc and read by nothing
  at all - the launcher exported it and no patch or bundle code ever looked at it. Removed rather than
  left as a knob that quietly does nothing.
- **`CLAUDE_NATIVE_TITLEBAR=0` meant opposite things to the launcher and the app.** The launcher
  documents an explicitly set variable as winning in both directions and withholds every native-mode
  argument when it sees `0`; the app read the same variable as a plain boolean, so `0` was
  indistinguishable from unset and a saved `nativeTitlebar` switch still built the native window the user
  had just asked not to have. The app now reads it as three-state - set to `1` forces on, set to `0`
  forces off, unset defers to the saved switch - which restores the one-launch escape hatch from a saved
  setting that leaves the window unusable.
- Two comments that described the opposite of the code are corrected: profile resolution (an exported
  `CLAUDE_PROFILE` beats the `claude-desktop-<name>` basename, not the other way round) and the claim
  that a failed binary refresh fell back to the canonical binary.

### Launcher: say when there is no keyring

- **A session with no Secret Service provider now says so in `launcher.log`.** Without one, Chromium
  falls back to `basic_text`, `safeStorage` reports encryption unavailable and the sign-in is not
  persisted, so the app goes through `/login` on every start. That branch was silent, which made it
  indistinguishable from a probe that never ran - and on a bare Wayland session (Hyprland, Sway, Niri)
  it is the likeliest reason a user sees a login screen every time. The AppImage is the package where
  this bites hardest: the `.deb`, `.rpm` and pacman packages pull a keyring in through their
  dependencies, and an AppImage has no way to.
- **`--diagnose` grew a `Credential store` section.** It names whether
  `org.freedesktop.secrets` and `kwalletd` answer on the session bus, whether an explicit
  `--password-store=` or `CLAUDE_PASSWORD_STORE` is overriding detection, and the verdict the launch path
  will act on. The probes and the decision moved up next to `_diagnose()` and are now asked through one
  shared function, because `--diagnose` answers from the argument dispatch and returns long before the
  password-store block runs - so a second copy of those rules would have been free to drift from the one
  that matters.
- The Secret Service probe no longer stops at the first tool it finds. `busctl` being installed is not
  the same as `busctl` reaching the bus, and answering from that one probe reported a keyring-less
  session on machines that have one; all three probes now fall through to the next. On a machine where
  the first probe was failing this switches the store off `basic_text`, which costs one extra sign-in
  and then persists it.

## 2026-09-09

### Dynamic themes: greyscale wallpapers and the window frame

- **The thin frame around the app is root-caused, and there is now a mode that removes it.** It is
  not an Electron regression as such: Chromium refuses to set `_GTK_FRAME_EXTENTS` on xfwm4 (a
  hardcoded carve-out guarding an xfwm4 bug that was fixed back in 2021) and on window managers that
  never advertise the hint (i3, Awesome), and then paints a 4 px resize band *inside* the window,
  colored from the GTK headerbar. Electron 43 inherited that path when it replaced its own frameless
  view with Chromium's (electron/electron#51161); the border is still present in 44.3.0 and in
  45.0.0-alpha.5, so waiting for a newer Electron does not help. Upstream: electron/electron#52024.
- **Two new switches in Settings -> Extra -> Community Features: Hide window controls and Native
  titlebar.** Chromium only paints that band while the window controls overlay is on or the window has
  a shadow, so **Hide window controls** opens the main window frameless with no overlay and
  `hasShadow: false`, and the frame disappears completely. Dragging the window edges still resizes it -
  the band keeps its input region, it just is not painted - but there are no min/max/close buttons, so
  you close and minimize through your WM (Alt+F4 and friends). **Native titlebar** gives you the system
  window frame instead, which also avoids the band because the window is no longer frameless. Each is a
  persisted config key (`noWindowControls`, `nativeTitlebar`) that the launcher flags
  `--no-window-controls` and `--native-titlebar` still override per launch, and native wins over hiding
  the controls whichever surface each came from.
- Neither switch can apply live: the window frame is fixed when the window is created, and Electron has
  no `setFrame` while `setTitleBarOverlay(false)` throws outright. So the Community panel grew its first
  restart affordance - a bar that appears only while a saved switch and the running window disagree,
  the same conditional shape the Deployment panel uses, rather than a notice that nags permanently.
- The same patch stopped writing a window `icon` it never actually set: upstream passes its own `icon`
  later in the same options object and the last key wins, so the path we spliced in had been discarded
  from the day it was written. A new guard now fails the build if upstream ever adds its own `frame`,
  `hasShadow`, `titleBarStyle`, `titleBarOverlay` or `autoHideMenuBar` after our splice point, because
  that would silently drop the window mode with no error anywhere - which is exactly what the `icon`
  key had been doing unnoticed.
- Without that mode, the frame can only be disguised, not removed: the matugen example derives the GTK
  headerbar color from the same ramp as Claude's backgrounds so the band blends into the window, which
  leaves a 1 px hairline (Chromium draws the band's outline in a contrasting shade of the fill, so an
  exact color match can never hide it). Maximizing the window also removes it, and `--native-titlebar`
  avoids it by using the system frame.
- The mode script decides dark unless the wallpaper's mean luma exceeds 0.6 (was 0.55): a bright sky over
  dark ground reads as dark to people. The light background ramps of the overlay-bg and tinted templates
  sit at 97 to 86 percent lightness instead of 99 to 90, so a low-chroma wallpaper still tints them.
- **Overlay control in the theme UIs.** A `themeOverlay` recolored the app while the Ctrl+Shift+T
  picker and Settings -> Extra -> Themes still showed the picked theme as plain "active", and the only
  way to turn it off was the config file. Both now carry an Overlay bar: with an overlay active it
  names it and offers Turn off, and the active card gets an `overlay` badge; with none active it lists
  your own themes (hidden generator templates included) in a select with Apply. Backed by three new
  picker IPC channels (`cdb-themes:overlay`, `cdb-themes:overlays`, `cdb-themes:set-overlay`) that
  forward to the theme engine and answer "not supported by this build" on an engine without it. New
  harness `scripts/tests/community/test-picker-overlay.mjs`; the Extra DOM suite covers the row.
- **Themes reach the new CDS token layer.** claude.ai now styles the mode pills ("Chat and Cowork"
  / "Code"), chips, filled buttons and the sidebar row states from `--cds-neutral-*`, `--cds-fill-*`
  and `--df-hover` / `--df-selected` tokens the engine did not remap, so they stayed Anthropic gray
  and blue under any theme. The engine now maps the whole neutral ramp (per mode: upstream inverts
  it in dark, so neutral-0 is the page side and neutral-900 the text side in both modes), the
  accent / brand / pro / danger / success fills, texts, backgrounds, borders and on-colors, the
  warning text / background / border, and the frame's hover / selected rows onto the theme's tokens.
  Alphas, borders, tooltips and the segmented control derive from `--cds-neutral-900` upstream and
  follow. The gray palette, the white switch knob and the yellow warning fill (it also paints text
  highlights) stay stock. Reference: `baseline/THEME_TOKEN_MAP.md` section 7; the theme-scope
  harness proves the pills track resolves to the theme in both modes.

### Upstream bump to Claude Desktop v1.49585.0

The auto-release failed on a renamed file, not on a re-minify: the bundled Microsoft 365 MCP server
moved from `resources/office365-mcp/office365-mcp.mjs` to `office365-mcp-stdio.mjs`, so the patch
orchestrator could not find the target of `fix_office365_mcp_open_url` and stopped before applying
anything. The server is still forked through the MCP node host as a utilityProcess, so the
sign-in delegation to the main process keeps working unchanged; only the target path moved. One
further patch lost its anchor. Nothing was upstreamed and no patch was added or removed (47 patches).

- **Sensitive directories** (`fix_sensitive_dirs_linux`): upstream rebuilt the protected-path list as
  a tiered `{sub, family, tier}` array and dropped its macOS and Windows entries from the bundle. The
  Linux keyring, NSS certificate and XDG autostart directories are now injected as full entries of that
  shape, anchored on the array opening rather than on the vanished Windows block.
- **Electron 42.10.0 -> 44.2.0.** Two consequences for us:
  - Electron 44 made the main-process clipboard API return Promises. Upstream awaits every call now,
    and the Computer Use executor (`js/cu_linux_executor.js`) follows: the clipboard-paste path waits
    for the write to land before sending Ctrl+V, and `read_clipboard` / `write_clipboard` await their
    results instead of returning a pending promise or letting a rejection escape.
  - ANGLE is statically linked, so `libEGL.so` and `libGLESv2.so` no longer ship in the install tree.
    Nothing of ours referenced them; `CLAUDE_GPU_BACKEND=angle-gl` still works because it only passes
    the `--use-angle` switches. The main binary's linked libraries and glibc floor are unchanged, so
    no package dependency changed. The Nix package comment now names Electron 44 as the expected major.
- **Feature flags**: the GrowthBook override template grows from 291 to 299 catalogued flags (8
  added, none of the templated ones removed). New upstream behaviour worth knowing: flag
  `3634338308` is a server-side kill switch that latches local Cowork tasks off with an
  "organization's Cowork settings" message; it is catalogued as do-not-enable. Other new flags gate
  the `ccd_window` MCP tools, cloud memory sync for Cowork sessions, and a bare Alt tap opening the
  main menu. `enable_local_agent_mode` needed no change.
- **Deployment panel**: the managed-settings key catalog is unchanged at 143 keys; the 3P directory
  resolver and mode decision still match upstream.
- **Built-in MCP**: new backend server `ccd_window` (open session in split, close split, sidebar and
  layout tools) and a per-session `memory` relay server for first-party Cowork sessions. Neither is
  platform-gated. Nothing removed or renamed.
- **JS diff**: new renderer service `WindowLayout`, Cowork space memory copy, remembered SSH passwords
  stored through `safeStorage`, lazily pooled Code worktrees, a Gerrit git-host provider, and a quit
  watchdog. The Cowork VM layer (virtiofsd, cowork-linux-helper, smol image) is rename-only; the
  Claude Code environment allowlist is unchanged. Agent SDK 0.3.260 -> 0.3.265.
- **ion-dist**: the 3P setup SPA patch still hits its two sites (Linux org-plugins mount path);
  no new config keys in the SPA.
- **Platform gates**: no new Linux-blocking gate, no new native module, no new binary to build for
  aarch64. Every darwin/win32 count went down (the removed sensitive-dirs blocks, a Windows Git Bash
  preflight, one macOS path helper). New capability keys `coworkScheduledTaskRepoint` and
  `localSessionsWithoutGit` are supported on Linux. The new remote-control folder serving excludes
  Windows only. A "web-origin mark" quarantine feature is compiled out of the Linux bundle by a
  build-time constant. New remembered-SSH-passwords store encrypts through `safeStorage` and refuses
  to save without a real keyring backend.
- **Anchors**: the file-index worker search hook and the four utilityProcess fork sites are unchanged;
  the remote panel-tabs and quick-open anchors can only be confirmed at runtime.

## 2026-09-08

### Dynamic themes (issue #242)

Themes now follow your wallpaper. The app watches `claude-desktop-extra.json`, `.jsonc` and the
new `~/.config/Claude/themes.d/` directory and re-applies the active theme live in every window
(about 300 ms, atomic tmp+rename writers included; `"themeWatch": false` opts out). A config file with a syntax error (a half-saved edit) is logged and the current theme is kept until it parses again.
`claude-desktop --reload-theme` triggers the same reload from the command line via the Quick
Entry socket, and `globalThis.__cdbThemes.reload(reason)` from inside the app (registry v2).

- **`themes.d/` drop-in directory**: every `*.json`/`*.jsonc` file is one theme named after its
  stem (or several as `{"themes": {...}}`); precedence `.jsonc` > `.json` > `themes.d` >
  built-ins > community. Generators own their file there instead of fighting the Extra
  settings page over `claude-desktop-extra.json`.
- **`extends` inheritance**: `"extends": "mario"` plus a few tokens gives Mario with a dynamic
  accent; tokens, `chatFont`, `spinner` and `customCss` come from the base (name and category stay the child's own), chains
  allowed, cycles ignored.
- **`themeOverlay` key**: `"themeOverlay": "<theme>"` merges that theme's light/dark tokens over
  whatever theme is active, per mode (spinner, font, CSS, name and category of the overlay are
  ignored); `""` or absent turns it off. Pick any theme, keep your wallpaper accents.
- **matugen templates** in `contrib/matugen/`: an accent-only overlay (recommended, pairs with
  `themeOverlay`), a backgrounds-only overlay (both `"hidden": true`, so they never show up in the picker as a base), a full theme, a tinted variant whose backgrounds carry the wallpaper hue at fixed lightness
  steps, and a compact `extends` variant, with the `config.toml` snippet; tested on Arch /
  XFCE 4 / X11 with Variety and matugen 4.2. pywal and wallust users can produce the same JSON
  shape.
- **Light/dark from the wallpaper**: `contrib/matugen/set-mode-from-wallpaper.sh` is the recipe's
  wallpaper post-change command; it measures the wallpaper's luma, runs matugen in the matching
  mode and sets the desktop-wide color-scheme preference so Appearance = System follows. A fixed
  `matugen image -m dark` line is the alternative for people who do not want that.

Docs: [docs/themes.md](docs/themes.md#6-dynamic-themes-from-your-wallpaper-matugen-pywal-wallust), `themes/README.md`,
the `--reload-theme` row in the README's command-line flags table.

## 2026-09-04

### Upstream bump to Claude Desktop v1.46388.2

Anthropic's v1.46388.2 re-minified the bundle: string literals are double-quoted again instead of
backticks, and the second chunk family (`index2.chunk-*`) is gone - everything is `index.chunk-*`
once more. Five patches lost their anchors and are re-fitted; nothing was upstreamed and no patch was
added or removed (47 patches).

- **Computer Use** (`fix_computer_use_linux`): the seven tool-description rewrites were anchored on
  backtick literals and now accept either quote style. The two availability gates gained an
  upstream Cowork HIPAA compliance check; the Linux path now honours it too, so an org compliance
  lock disables Computer Use on Linux exactly as on macOS and Windows. Upstream also denies every
  tool call under a compliance lock; the non-KDE Linux dispatch, which runs before that check, now
  applies the same per-call deny with upstream's message, so a compliance change mid-session stops
  tool calls exactly as on macOS and Windows (new harness `scripts/tests/linux/test-cu-hipaa-deny.mjs`).
  The `open_application` description became a plain string, so its Linux wording is concatenated
  instead of interpolated.
- **Files quick open**: the worker-host fork site is matched with either quote style; the env
  passthrough that carries the feature switch to the file-index worker is unchanged.
- **Native title bar**: upstream turned the titleBarOverlay style helper into a function taking
  `main`/`popout`; the background capture follows the new declarator shape.
- **Dock bounce**: `requestUserAttention` now returns a boolean that callers chain, so the Linux
  guard returns `false` ("nothing flashed") instead of falling through.
- **Renderer-gone log**: upstream turned the suppression into two early returns; both now log
  `Main webview render process gone (suppressed)` before returning, so a silently swallowed
  renderer death stays visible in main.log.

The 2026-08-30 v1.40609.0 release was auto-released and never hand-audited, so the catalogs below
cover two releases:

- **Feature flags**: the GrowthBook override template grows from 225 to 291 catalogued flags (66
  added, 12 removed). The static merger swapped `epitaxyMcpApps` and
  `chillingSlothSshWorktreeLocation` (now static) for `sideSessions` and `wslForkSession`. Notable
  new flags: multi-account, Code session keep-awake, side sessions, terminal scrollback, file
  checkpointing. `enable_local_agent_mode` needed no change.
- **Deployment panel**: the managed-settings key catalog grows from 117 to 143 keys, matching the
  bundle's zod schema and the 3P setup SPA. New groups include the network egress proxy, Entra ID
  sign-in, Microsoft 365 add-in policies and the built-in browser domain policy.
- **Built-in MCP**: three new internal servers (`ccd_session`, `ccd_pr`, `ccd_sidebar`) and new
  session hand-off / PR monitoring tools; none is platform-gated.
- **Platform gates**: no new Linux-blocking gate and no new native module. New capability keys
  `codeSessionKeepAwake`, `computerUseComplianceGate`, `multiAccount`, `sessionMentions` are
  supported on Linux; `popoutTitleBarOverlay` is unsupported only under Wayland. Claude Code's
  sandbox now needs `bubblewrap` on Linux when a managed egress or workspace policy requires it.
- **ion-dist**: the 3P setup SPA patch still hits its two sites (Linux org-plugins mount path).

Also fixed: `scripts/validate-patches.sh` aborted on the first failing patch instead of reporting
all of them (`set -e` swallowed the exit status of the nim branch).

## 2026-08-30

### Files quick open (new community feature)

**Ctrl+P over the Files panel.** A new opt-in switch in Settings → Extra → Community Features adds a
VS Code-style quick-open box to the Code tab: type part of a file name, move with the arrow keys or
the mouse, press Enter and the file opens as a tab inside the Files panel (the same path a click on
the tree takes); `name:42` opens at a line, and an empty query lists recently opened files. The box
asks Anthropic's own file index, so results and highlighting match the panel's filter and the
composer's `@` picker. It stays out of the way of a focused terminal.
If the panel is open but its file tree is collapsed, Ctrl+P presses Anthropic's own "Show file tree"
button first and opens the box as soon as the tree is back - that is also the only state in which the
panel exposes no way to open a file at all. The box waits for the tree's *rows*, not just the tree,
and keeps looking for a few seconds: the panel paints the empty tree first, and the way in to opening
a file only exists once a row is on screen.

**Spaces in a file search now mean "and".** Anthropic's fuzzy file index treated a space as a
character to find, so `user service` returned nothing while `user-service` worked. With the
switch on, the index splits the query into pieces that must all match, in any order, and merges the
highlights - the way VS Code's quick open scores multi-word queries. This reaches the Files panel's
filter and the `@` picker too. Off leaves the index exactly as shipped.

**Multi-word results are ranked by file name.** The pieces of a multi-word query are matched
separately, and merging them by the index's own per-piece ordering put whole directories above the
file being looked for - `user service` led with three unrelated sibling folders and
`user service spec` did not show `user-service.spec.ts` at all. Matches are now scored the way
VS Code scores them, on the file name first and the folder only as a fallback, with short names and
shallow paths preferred. Which files match is unchanged - only their order.

The switch reaches the index through an environment variable, and Electron hands a utility process
the app's *initial* environment unless the fork asks for the current one - so a patch now makes
Anthropic's worker host pass the live environment explicitly. Without it the switch was set in the
main process and never seen by the index. It still applies to file-index workers started after the
switch flips (a running one keeps what it was born with until it restarts, or the app does).

**The panel no longer has to be open first.** Ctrl+P works with the Files panel closed: it
opens the panel through Anthropic's own session menu, waits for it, and opens the file you pick.
The panel is only ever opened when there is none, because that menu entry is a toggle and
pressing it with a panel already open would close the one the feature needs. The handler files
are opened through is found by descending from the panel rather than by walking up from a tree
row, so it is found whether or not a single row has rendered yet.

Three patches (`add_feature_files_quick_open`, `_bridge`, `_worker`), three test harnesses, and a new
`baseline/FILES_QUICK_OPEN_ANCHORS.md` with the remote-DOM anchors the box depends on.

Contributed by [@dels07](https://github.com/dels07) in [#238](https://github.com/patrickjaja/claude-desktop-extra/pull/238) - thanks!

### Feature test harnesses can no longer stall the pipeline

A harness that wedges now fails its own suite instead of the whole job. One of them held the runner
open until GitHub's 6h workflow timeout killed it, twice - a stall that reports nothing and looks
identical to "still running".

The cause is specific. The quick-open DOM suite is the only harness that loads its fixture over
loopback HTTP rather than `file://`, because the page module arms Ctrl+P only under a real
`/epitaxy` path. A pending network fetch pauses headless Chrome's virtual clock, so
`--virtual-time-budget` never expires and `--dump-dom` never fires: against a server that accepts a
connection and never answers, a 2.5s budget was measured still running at 45s. A `file://` load
cannot stall that way, which is why no other harness could burn a job - and with no timeout on the
browser call, the wedge was unbounded.

Every harness now runs under a wall clock (`FEATURE_TEST_TIMEOUT`, default 600s) and a timeout is
reported as a named failure, and the quick-open suite bounds each browser launch and names the
scenario that hung.

The suite that wedged no longer touches the network at all. It was the only one serving its fixtures
over loopback HTTP, because the quick-open hotkey arms only under an `/epitaxy` path and a local file
cannot have one; a pending network fetch pauses the browser's virtual clock, so the page dump never
happened. It now loads fixtures as plain files like every other suite, and the page script accepts
its route from an attribute when (and only when) it is running from a local file, which the real app
never is. Reproduced and fixed: with networking removed, the old suite cannot run and the new one
passes in full.

Each suite also runs under a wall clock now, and reports a timeout as a named failure rather than
holding the job open.

### Files quick open: three correctness fixes

Found while reviewing the feature against the shipped build.

**A query of five or more words no longer depends on the order you type them in.** Words past the
fourth were being glued together into one, which silently reimposed an order on them: for
`modules/user/src/domain/user-run/factories/user.service.ts`, `modules user domain service factories`
found nothing while the same five words as `... factories service` found the file. The cap now bounds
the index scans, not the words, and the extra words are applied afterwards as a filter, so all of
them still have to match and the order never matters.

**An IME composition no longer opens the wrong file.** Enter, Escape and the arrow keys belong to the
input method while a candidate is open; the box was acting on them, so committing a word could open
whatever file happened to be selected and close the box mid-word. It now leaves composing keys alone.

**Holding Ctrl+P no longer strobes the box.** A held key auto-repeats, and Ctrl+P is a toggle, so the
box opened and closed many times a second and re-drove the panel menu with it.

## 2026-08-26

### Claude Desktop v1.37937.0

Rebased on the official v1.37937.0 Linux `.deb` (bundled Electron 42.10.0, up from 42.9.2). Two
patches needed re-fitting after the re-minify; everything else applied unchanged, and the
Linux-compatibility, platform-gate, ion-dist and built-in-MCP audits all came back clean - no
feature moved behind a new macOS/Windows gate, and no new native module was added.

**The feature merger anchor no longer depends on its neighbour.** `enable_local_agent_mode` finds
the async capability merger - the function whose overrides turn on Code, Cowork and Computer Use for
Linux - and appends our six capability overrides to it. It used to locate the merger by matching its
closing `}}` followed by `;` or `,`. That trailing character was never part of the merger: it is
whatever separator the minifier happened to emit for the *next* statement, and in v1.37937.0 it
became `var` (`...p}}var hB=null;` where v1.34493.1 had `...l}},fR=null;`), so the patch stopped
matching. The patch now matches the merger structurally and then *verifies* the match: the spread
callee must be the static feature registry, proven by its body listing `quietPenguin:`. A generic
shape plus a domain assertion is both more robust across re-minifies and harder to land on the wrong
site than a tighter regex hung on an incidental character. The sub-patch also gained a proper
idempotency branch that checks for its own injected overrides.

**The renderer-death log survived a second `let` declarator.** `fix_renderer_gone_suppressed_log`
logs main-webview renderer deaths that the upstream handler decides to swallow (#128). Its pattern
spans a `let` statement interposed in the handler, which upstream widened from one declarator to two
(`let i=ONt(),a=hOt();`). The capture now accepts a comma-separated run of call-initialised
declarators.

### Feature flags

The catalog in `claude-desktop-extra.jsonc` tracks every GrowthBook flag observed being read from
the feature store, so users can force one without a patch. It moves from 203 to 225 entries: 23
added and one removed. The removed flag, `3673327456`, gated host-RAM-tiered Cowork VM memory
sizing - the whole mechanism is gone upstream, though the `vmMemoryGB` and `vmCpuCount` preferences
remain.

The capability registry grew from 59 to 62 entries. Three of the four new capabilities
(`sessionFolderFileAccess`, `spawnTaskPendingPop`, `chillingSlothSshWorktreeLocation`) carry no
platform gate and work on Linux as shipped; the fourth (`violinBowHomeSettings`) is hardcoded off on
every platform. `parkaMeetings` was removed upstream; it had been dev-gated and macOS-13-only, so it
was already inert here.

The `plugins` built-in MCP server gained a `search_connectors` tool. It is gated on 3p mode only,
with no platform check, so it is available on Linux.

### Panel tabs verified against live claude.ai

The tab bar and the diff-scope dropdown bind to DOM that claude.ai serves remotely, not to anything
in the desktop bundle: `.epitaxy-view-panel` and the `tileId` fiber prop appear zero times in
v1.34493.1 and zero times in v1.37937.0. A desktop bump therefore cannot break them, and equally
cannot prove them healthy - only a claude.ai redeploy moves these anchors, which is what broke them
before.

The check that does work is the `[cdb-tabs]` drift warnings, and they land in
`~/.config/Claude/logs/claude.ai-web.log` (the page-context log), not in `claude-patches.log`. Every
recorded drift warning predates the fix that went in on 2026-08-22, and none has fired since across
subsequent sessions in which the page code demonstrably ran. The anchors are holding.

### Deployment panel: eight new managed-settings keys

Settings -> Extra -> Deployment renders a catalog pinned to the bundle's own schema, so a key
upstream adds is one users cannot set from the panel. Upstream added eight and removed none, taking
the catalog from 109 to 117: `inferenceModelPricing`, `inferenceModelPricingEnabled` and
`inferenceModelPricingMultiplier` (a USD cost estimate on the Usage page, with per-model rates and a
scaling factor), `mcpToolTimeoutSec` (a per-call MCP tool deadline), `organizationInstructions` (org
text appended after the app's own system prompt), `skipWebFetchPreflight` (drops Claude Code's
per-domain blocklist lookup, for sites where that host is firewalled), and
`userPluginMarketplacesEnabled` / `userPluginUploadsEnabled`.

The multiplier is a fraction between 0 and 1, which none of the existing field types could express -
the integer type rejects `0.85` and the text type would write a string upstream's number validator
refuses - so the panel gained a `num` field type. `organizationInstructions` now carries an enforced
3000-character cap matching upstream's own limit. That matters more than a tidier error message:
`managed-settings.json` is validated as a single object, so one out-of-range field can invalidate
the entire file rather than just that key.

The five new macOS `process.platform` gates are a single cluster: iCloud/File-Provider
cloud-placeholder handling, which detects an undownloaded file by `st_blocks == 0` and reports
"open it in Finder to download it first". There is no Linux analog - Drive on Linux is a FUSE mount
that hydrates on open - so Linux correctly takes the plain-read path. Nothing to patch.

## 2026-08-24

### Bringing the window back to the front now works again (#233)

`fix_dock_bounce` exists to stop the taskbar demanding attention on KDE and GNOME - what upstream's
macOS dock bounce turns into on Linux. It did that by overriding six Electron methods whenever no
Claude window was focused, two of which mattered a lot more than intended:
`BrowserWindow.show()` silently became `showInactive()`, and `BrowserWindow.focus()` became a no-op.
If the window was already visible, `show()` became a no-op with no fallback at all.

Every path that reveals a hidden window runs precisely when nothing of Claude is focused - the tray's
"Show App", launching the app while it is already running, and our own Computer Use teach-mode
restore - so all of them were being swallowed. The patch is now scoped to the attention APIs it was
written for (`flashFrame` and `requestUserAttention`); `show`, `focus`, `moveTop`, `app.focus` and
`webContents.focus` are back to stock Electron behaviour.

### The autostart entry now points at the launcher

Upstream builds the "Start at login" entry as `Exec=<bundled electron> --startup`, bypassing our
launcher entirely. A login launch therefore started with none of its setup: no
`--ozone-platform=wayland` (so on a Wayland session the autostarted instance came up under XWayland
while a manual launch was native Wayland), no `GlobalShortcutsPortal` feature flag, no PATH repair
(Cowork could not find qemu), no `--password-store`, no systemd scope, and for a named profile no
`--user-data-dir` - meaning an autostarted named profile silently used the default profile's data.
The launcher now exports `CLAUDE_LAUNCHER` and `fix_startup_settings` builds the entry from it,
re-adding `--profile=<name>` when a profile is active.

### Launching the app shortly after login no longer opens it hidden (#233)

Session-restore detection used to key off one signal: if the graphical session had started less
than 60 seconds ago, the launch was treated as a restore and the main window was created hidden.
That caught the case it was written for - gnome-session relaunches saved clients without
`--startup`, so "start in system tray" was ignored on every login - but it also caught anyone who
simply clicked the launcher icon shortly after logging in. They got a tray icon, no window, and
`born_hidden_reason: 'os_login'` in the log, and had to click a second time to get in.

The heuristic now requires two conditions instead of one: the session must be young **and** an
enabled XDG autostart entry must exist, meaning the user actually asked for a hidden start. Someone
with autostart switched off is never suppressed. Every error path - missing entry, unreadable
socket, no `/run/user` - falls back to showing the window, since a wrongly hidden window is
invisible and hard to report while a wrongly shown one is a minor annoyance.

The predicate moved out of the patch into `js/startup_session_restore_gate.js`, where it is
syntax-checked and unit-tested (`scripts/tests/linux/test-startup-gate.mjs`, 10 checks covering
both users, X11 and Wayland, absolute `WAYLAND_DISPLAY` paths, `XDG_CONFIG_HOME`, and the
fail-safe direction). It also records its decision as a `[startup-gate]` line in
`claude-patches.log`.

### New: activation diagnostics

Launching Claude while it is already running hands the request to the running process, which is meant
to reveal and focus its window. Upstream logs nothing whatsoever on that path, so when the window
does not come back there is no evidence to work from. `fix_second_instance_diag` records the received
argv and cwd, whether Chromium forwarded an `--xdg-activation-token` (the Wayland raise depends on
one, and the bundle never reads one itself), and each window's visible/focused/minimized state,
geometry and display - before the reveal, right after it, and again at +500 ms and +2 s. It also
names the case where the request arrived before any window existed. Output goes to
`~/.config/Claude/logs/claude-patches.log`. Behaviour-neutral, and it hooks only a public Electron
event, so there are no minified anchors to re-fit on an upstream bump.

## 2026-08-22

### Claude Desktop v1.34493.1

All 43 patches apply. Only one needed re-fitting - `add_growthbook_overrides` (below) - and the full audit came back clean: no new darwin/win32 gate lacks Linux support, no new native module, Electron stays 42.9.2, and the four bundled native artifacts are byte-identical. Upstream still ships no native Linux Computer Use executor, so our CU patch stays load-bearing.

Notable upstream additions, none of which intersect our patch sites: SSH remote sessions with reattach, Design PDF export (a new `designWindow.js` preload), an Artifact "host tools" MessagePort bridge, Claude in Chrome local pairing / Remote Control, scratch workspaces and worktrees, workspace cwd-trust prompts, and scheduled-task folder grants. Local PR creation was removed from the desktop app in favour of a cloud-session path. The dangerous-switch startup blocklist grew from 2 entries to 16 (`--disable-web-security`, `--ignore-certificate-errors`, …) - none of our launcher flags collide, but a user passing one of those now gets a hard exit with a message on stderr.

Two features worth knowing about that stay macOS-only by construction: **watch-record** (the "show Claude how to do it" demonstration recorder) grew from a stub into a full Electron-side controller, but its `InputRecorder` provider is pruned to `Promise.resolve(null)` in the Linux bundle, so widening its platform gate would achieve nothing - a real port means writing a global input recorder from scratch. `violinBow` is hardcoded unavailable on every platform. The new `coworkThinkingInSend` capability is unconditionally supported and works on Linux as-is.

Baselines re-validated: feature flags (+14/-2 flag IDs, registry 57 -> 59, all three override layers intact), built-in MCP (the `ccd_directory` server gained a `change_directory` tool), ion-dist (partial rebuild, both `fix_ion_dist_linux` targets still found by content signature), platform gates (darwin 88, win32 147, linux 20). The managed-settings deploy catalog gained `claudeInChromeEnabled` (109 keys).

Correction to the v1.32885.1 notes: `bootPlaceholder` was **not** removed - it is still a registry entry and a zod key, carrying `{status:"unsupported"}` in both builds.

### Computer Use no longer freezes the app when the GNOME portal bridge stops answering (#232)

Reported on Ubuntu 26.04 / GNOME Wayland: Computer Use locked the whole app until the OS offered "Force Quit or Wait". The bridge itself was not answering, but what turned that into a freeze was ours - every bridge call on the capture and input paths was a blocking `execFileSync`, and a failed `session-start` left no memo, so each action re-paid the full bill: `screens` (15 s) + `session-start` (30 s) + the command itself (30 s), and the next click did it all again.

- **The screenshot path is async end to end.** It was already an `async` function awaiting an `async` caller, so nothing was gained by blocking - it now uses `execFile` throughout and cannot stall the main process at all.
- **A failed portal session is latched for 60 seconds.** Input and capture fail immediately with a message naming the portal and pointing at the bridge command to run by hand, instead of blocking on a session that just failed. A fresh Computer Use lock clears the latch, so a real retry - consent dialog and all - still happens on the next user gesture.
- **The synchronous session-start backstop is capped at 8 s** (was 30). It only fires when a portal command beats the lock hook; waiting out a consent dialog belongs to the async lock path, which keeps the full 30 s budget. One failed click now costs at most 8 s of blocking, once, instead of two minutes, repeatedly.
- **No x11-bridge fallback on a covered Wayland session.** Under a rootless XWayland server the X root window holds nothing, so `zoom` there can only answer `BadMatch` - which is exactly the confusing error the report ended on. The covered cascade now goes straight to the `desktopCapturer` last resort, matching what the diagnostics line has always advertised. Exotic (uncovered) Wayland compositors keep their x11-bridge tier.
- An empty bridge monitor list is now called out in the log, because it means the capture region is sent in global coordinates with no `--display` - wrong on any multi-monitor layout.
- `claude-desktop --diagnose` gains a GNOME Wayland section: GNOME Shell and PipeWire versions plus a timed, portal-free `gnome-portal-bridge screens` self-test. There was only a KDE self-test before, so a GNOME report could not show whether the bridge worked.

New harness `scripts/tests/linux/test-cu-nonblocking.mjs` (18 assertions) pins all of it against the real executor with `child_process` stubbed - the screenshot path spawning nothing synchronously, the latch costing zero spawns, the exotic-Wayland tier surviving, and the sync budget staying click-sized. `scripts/tests/linux/` is a new third test category.

### Packages are ~5 MB smaller

v1.34493.1 ships a V8 bytecode compile-cache inside `app.asar`. We patch two of the three files it covers, so 5.04 MB of the 5.05 MB is guaranteed rejected at load - dead weight in every artifact plus a pointless read at startup. The build now drops it before repacking. V8 validates the cache against the source and recompiles on mismatch, and upstream already handles the directory being absent, so nothing changes at runtime.

### add_growthbook_overrides re-fitted for Claude Desktop v1.34493.1

Upstream reshaped the features-store setter: it now takes a second (source/status) parameter, drops the dirty flag, and routes the stored value through the deployment-mode hardcoded-features filter, which used to be a separate load path calling the setter. Sub-patch B now wraps that transform call instead of reassigning the raw parameter, so overrides still apply to the map that is actually stored - the same layering as before (user override > any rollout). Anchor unchanged: the `[growthbook] loaded %d features (%d changed)` log line.

Contributed by [@dels07](https://github.com/dels07) in [#231](https://github.com/patrickjaja/claude-desktop-extra/pull/231).

## 2026-08-21

### Two community-feature fixes: panel tabs revived after a remote claude.ai redeploy, diff-scope dropdown no longer leaks into other panels

Both breaks were in the remote claude.ai page (epitaxy), so they arrived without any desktop release. Diagnosed live over CDP against a running 1.32352.1 install.

- **Panel tabs stopped rendering entirely.** A remote redeploy put an `aria-hidden="true"` `.epitaxy-view-panel` ghost node (no `[data-pane-root]`, no fiber `tileId`, no chrome) inside the chat column's `.tiles-shell`. The chat-column discriminator required every shell to be empty, so it failed each frame, warned `no-chat-column`, and the tab bar never armed. Fix: an aria-hidden view panel no longer counts as shell occupancy (`chatLooksRight` in `panel_tabs_page.js`, and the harvester's `.epitaxy-view-panel` fallback in `panel_tabs_harvest.js` skips ghosts too). A non-hidden view panel still disqualifies, so the decoy defense is unchanged. The DOM suite's chat fixture now ships the ghost, plus a new `ghost-decoy` scenario (380 assertions).
- **The diff-scope dropdown (Working tree / Branch changes / Latest turn) mounted in the browser and Files panels.** With a non-working scope applied, an empty in-app browser tab ("New tab", no iframe mounted yet) passed every gate of the empty-diff fallback (`qualifiesAsEmptyDiffView`): non-working mode, real `.epitaxy-view-panel` wrapper, and nothing for the negative terminal/browser surface check to match. Fix: a positive identity gate - the React fiber's `memoizedProps.tileId` must be `"diff"` before the fallback fires; a resolvable non-diff id is a hard no, while a null id (unreadable fiber) falls back to the old gates so the emptied-diff rescue survives a React internals rename. The same gate runs in the re-validation sweep, so an already-leaked dropdown is removed on the next sweep. New `leak` DOM scenario pins install-refusal, the dead-end rescue, re-validation stripping, and the null-fiber fallback (117 assertions).

`baseline/PANEL_TABS_ANCHORS.md` re-validated against the live page (A1 updated with the ghost exception). Patch count unchanged.

Contributed by [@dels07](https://github.com/dels07) in [#231](https://github.com/patrickjaja/claude-desktop-extra/pull/231).

## 2026-08-19

### Claude Desktop v1.32885.1 - zero patch changes; release healed after a CI infrastructure timeout

The v1.32885.1 auto-release (issue #229) failed on a transient GitHub artifact-upload timeout in the arm64 `.deb` job - the package itself had built, patched, and install-tested green. Rerunning the failed job released normally; all 43 patches applied unchanged, with no pattern fixes needed.

The full audit came back clean: no new darwin/win32 gate lacks Linux support, no new native modules, the built-in MCP roster is unchanged, Cowork VM probes are count-identical, and ion-dist re-verified (a partial rebuild - nearly half its chunks carried over byte-identical). The main bundle shrank ~730 KB because upstream replaced its generated per-method eIPC IPC boilerplate (~833 literal `.handle()` registrations) with a table-driven runtime builder - the channel wire format is unchanged and our suffix-matching diff-views hook survives by design, but this compact format also shrank some string anchors the audits count (grandPrix, VirtualMachinePlatform). Bundled Electron stays 42.9.2; renderer fonts switched from ttf to woff2 (new `@ant/typography` dep); the bundled Microsoft 365 MCP server gained a SharePoint search-excerpt-stripping security hardening.

What upstream added: static bootstrap-fetch auth headers plus a headers-helper script for 3P deployments (`bootstrapHeaders`/`bootstrapHeadersHelper`), an `autoContinueAtUsageLimit` setting (wait out the usage-limit reset and continue the session), a POSIX env-name sanitizer in the Claude Code spawn path (runs on Linux, drops malformed env names before spawn), OAuth `private_key_jwt` client assertions for enterprise MCP, friendlier SSH error classification, and the always-supported `coworkSeededSummon` capability (the `bootPlaceholder` stub was removed).

Kept in sync with the release: the Extra -> Deployment panel offers the two new bootstrap-header keys (108 keys total); the GrowthBook flag catalog gained 3 flags and lost 1 to a rename (191 entries: `751369921` renames the hybrid-detect latch, `2099281725` ssh-launch-preconnect, `1477483922` CCD SDK-snapshot staleness); baseline docs (feature flags, platform gates, built-in MCP, ION) re-validated - the platform-gate audit found zero new PORTABLE gates, and ION's platform-enum monitor check was fixed to be location-agnostic after the enum hopped shared chunks again.

## 2026-08-18

### Claude Desktop v1.32352.1 - seven patches re-fitted after upstream's bundler switch to Rolldown

The auto-releases for v1.32352.0 and v1.32352.1 (issues #227, #228) failed loudly as designed, on seven patches at once. All seven breaks trace to a single cause: upstream switched its JS bundler to Rolldown, which changed the minified output globally - callbacks passed as call arguments are now parenthesized (`.on(x,(e=>{...}))`) and non-ASCII characters in string literals are emitted as `\uXXXX` escapes instead of raw bytes. No anchor site was refactored away, removed, or upstreamed.

- `fix_computer_use_linux` (9 of 36 sub-patch anchors): re-fitted for both output changes (wrapped arrows plus escaped em-dash needles). Upstream still ships no Linux Computer Use input or screenshot backend - the patch stays load-bearing in full.
- `fix_quick_entry_cli_toggle`, `fix_quick_entry_ready_wayland`, `fix_quick_entry_wayland_blur_guard`: re-fitted for the wrapped callback arrows; the injected behavior is unchanged and all five quick-entry patches coexist on the new bundle.
- `fix_renderer_gone_suppressed_log`: upstream split the crash-handler condition into an early-return guard plus a second check, so the suppressed-crash log now covers both silent paths instead of one.
- `fix_utility_process_kill`: upstream hoisted its kill calls into a `killOrDeferToSpawn()` method but still never hard-kills; the patch now threads a signal parameter through that method and passes `SIGKILL` only at the timeout-fallback call site, as before.
- `fix_native_frame`: one sub-patch removed - it had been assert-only since v1.13576.0 (upstream's `setTitleBarOverlay` theme update is ungated) and only the minifier's new arrow style broke its match. The patch keeps its two real injections. Patch count stays 43.

The full audit came back clean: no new darwin/win32 gate lacks Linux support, no new native modules, the IPC handler set and the built-in MCP roster are byte-identical to v1.30096.1, the Cowork VM resources are unchanged, and ion-dist re-verified with only content hashes moved. Bundled Electron moved 42.7.0 -> 42.9.2. One new audit trap is documented in the baseline docs: Rolldown emits large numeric object keys unquoted, so a quoted-literal-only flag sweep falsely reports flags as removed.

What upstream added: a flag-gated Remote Control feature (other signed-in devices can start and drive Claude Code sessions on this desktop; the transport shells out to the system `ssh`), import of claude.ai and Chrome browsing data via `node:sqlite`, an `inferenceCredential` auth mode that lets gateway-served plugin marketplaces reuse the 3P bearer, deeper CDP-based control of the Cowork in-app browser, and a session-PR-ownership placeholder capability (unavailable on every platform).

Kept in sync with the release: the Extra -> Deployment panel offers the one new managed-settings key `relocateUncUserData` (Windows-only UNC-share relocation, inert on Linux; 106 keys total); the GrowthBook flag catalog gained 21 flags (189 entries), among them the Remote Control plumbing, two SSH-transport switches, and a browser-tools mouse-guard kill-switch; baseline docs (feature flags, platform gates, built-in MCP, ION) re-validated.

## 2026-08-14

### Claude Desktop v1.30096.1 - two patches re-fitted, fix_tray_dbus retired as obsolete

The v1.30096.1 auto-release (issue #226) failed on a transient GitHub API rate limit in the version-check step, before any patch ran. The local update run then surfaced the real breaks:

- `fix_computer_use_linux` (1 of 36 sub-patches): the grant-tier rework hoisted `allowedApps`/`grantFlags`/`userDeniedBundleIds` out of the CU tool-handler's options object into their own bindings feeding the new `grants:` tier lookup, which broke the screenshot-note seed anchor. The seed now tolerates interleaved simple declarations; the injection binds to the new names unchanged.
- `fix_tray_icon_theme`: upstream extracted the tray icon filename switch into a helper that returns (with a crash-retry fallback parameter), so the assign-and-break anchor got 0 matches. The patch now rewrites the `png` case's return expression; the Linux gap itself is unchanged upstream (a light desktop theme still gets the invisible icon without us).
- **`fix_tray_dbus` removed (43 patches now):** the destroy-and-recreate-per-update tray architecture it serialized is gone upstream - the tray updates in place via `setImage`, destroys only when the tray is disabled, and this release gained its own crash-containment wrapper. That wrapper split exposed the patch as broken: it async-converted the wrapper but injected its `await` into the still-synchronous worker, failing the post-patch syntax check while reporting all sub-patches green. With the race structurally gone there is nothing left to inject.

The full audit came back clean: the bundle consolidated from 339 to 104 chunks (no size growth), no new darwin/win32 gate lacks Linux support, no new native modules, the built-in MCP roster and Cowork VM probes are unchanged, ion-dist's patch sites re-verified, and Electron stays 42.7.0. Audit-recipe hardening from this round: bundle-wide greps must span `index.pre.js` plus both chunk families (`index.chunk-*` and `index2.chunk-*`) - a concat missing either produces plausible-looking but wrong counts (the baseline docs now say so).

What upstream added: session export/import as zip bundles (replacing v1.28929.0's local-session scan/import handlers), scheduled-task cron shapes with self-resume wakeups, tray crash containment with a forced-dark fallback icon, structured spawn-error telemetry, GrowthBook targeting by device class and RAM, and the Parka meeting-recording interface moved to its own IPC origin.

Kept in sync with the release: the Extra -> Deployment panel offers the two new OTLP managed-settings keys `otlpAuthMode` and `otlpHeadersHelper` (105 keys total); the GrowthBook flag catalog gained `1942337209` (local MCP version-negotiation kill-switch; 168 entries); `enable_local_agent_mode` dropped the vestigial `chillingSlothPool` override key; baseline docs (feature flags, platform gates, built-in MCP, ION) re-validated.

## 2026-08-12

### Claude Desktop v1.28929.0 - two patches re-fitted, one retired as upstreamed

The v1.28929.0 auto-release (issue #225) failed loudly as designed, on two anchors:

- `fix_computer_use_linux` (2 of 36 sub-patches): upstream reworded the desktop-shell hint ("To click on the desktop, ...") and added a win32-only "click-only" caveat as a second interpolation, and it changed the shell-grant predicate from `.some(...)` (a boolean) to `.find(...)` - the caller now reads `.tier` off the returned granted app. Our kwin-wayland branch now returns the matching plasmashell app object instead of a boolean, preserving the tier lookup.
- `fix_ion_dist_linux`: the 3P config SPA split the org-plugins `mountPath` data object and its platform-ternary consumer into two different chunks. The patch now locates each sub-patch's target file independently by content signature and patches every file that matches.

The shell-grant change is part of a new upstream permission-tier framework (`full`/`click`/`read` grants; on Windows, shell grants become click-only). Verified against the KDE flow: plasmashell is not in upstream's shell click-tier classifier, so KDE shell grants keep full tier, and our auto-grant path already produces `tier:"full"` grant objects - no behavior change for Linux Computer Use. The four bundled bridges sit below the executor CLI/JSON contract and are unaffected.

The full audit (platform gates, feature flags, IPC surface, built-in MCP roster, ion-dist) retired **one patch as upstreamed: `fix_computer_use_tcc`** (44 patches now). Upstream registers a ComputerUseTcc implementation on every platform - real TCC on macOS, a `not-supported` fallback elsewhere - via an eIPC mechanism that replaces any earlier handler, so our ready-time stubs have been dead code at runtime since at least v1.26832.0 and the "No handler registered" error the patch prevented can no longer occur. **Every other patch stays load-bearing**: upstream still ships no Linux Computer Use input or screenshot backend, and the built-in MCP roster and Cowork VM resources are byte-identical to v1.26832.0.

What upstream added: a local session importer (Claude Code CLI sessions, another local install, or a claude.ai export zip - 17 new IPC handlers, gated on the `localSessions` capability), a staged 1P/3P "hybrid transition" deployment switch with credential handoff, SSH-session force-reconnect, and immediate delivery of queued steered messages. The build toolchain moved to Electron Forge 8 alpha and Tailwind 4; bundled Electron stays 42.7.0.

Kept in sync with the release: the Extra -> Deployment panel offers the one new managed-settings key `modelPrefer1mContext` (103 keys total); the GrowthBook flag catalog in the config template was refreshed for v1.28929.0 (+7/-6 flag IDs upstream, plus 23 pre-existing hoisted-const flags earlier extractions had missed - the template now lists 167 flags, and a stale expected-count constant that made a drift diagnostic fire on every launch is fixed); baseline docs (feature flags, platform gates, built-in MCP, ION) re-validated.

### AUR is back - skip_aur dispatch flag retired

The AUR came back from its maintenance window (issue #218 follow-up), so this release pushes the AUR package again and it catches up automatically from 2026-07-31. The `skip_aur` workflow input added for the outage is removed from CI and the /deploy skill; the fail-fast AUR preflight stays.

## 2026-08-11

### Every release download is attested (#224)

Contributed by Kaj Kowalski ([@kjanat](https://github.com/kjanat)). The release job now publishes a GitHub build-provenance attestation for every release asset - tarballs, .deb, .rpm, AppImage, the pacman packages and repo database - before anything goes live, so `gh attestation verify --owner patrickjaja <file>` works on any download. The step is fail-closed ahead of all publishing: if attestation fails, the release aborts cleanly with every channel still on the previous version. The reproducibility probe now also reuses the release pipeline's own bridge binaries from its cache (restore-only) and prints its digest next to the latest release asset's, so probe and release attestations can cover the very same bytes.

## 2026-08-10

All three changes in this entry were contributed by Kaj Kowalski ([@kjanat](https://github.com/kjanat)) - thank you!

### Page-injection gates match hostnames, not substrings (#219)

The dom-ready injection gates for Diff views and Panel tabs matched `claude.ai`/`claude.com` anywhere in the URL string, so a foreign page with `?x=claude.ai` in its query also received the (inert) page script - flagged by CodeQL. Both gates now parse the URL: Diff views reuses its own strict origin allowlist, Panel tabs compares the parsed hostname and keeps any claude.ai/claude.com subdomain. The DOM test harnesses also share one HTML entity decoder now, decoding `&amp;` last - three of them previously decoded it first, which turned a literal `&lt;` in a test result into `<`.

### Panels get the icon size made for them (#220)

The official .deb ships the app icon at 16, 32, 48, 128 and 256 px, but the tarball carried only the 256 px one, so panels, window lists and notifications downscaled it. The tarball now mirrors the .deb's hicolor tree, and every package format (pacman, deb, rpm, AppImage, Nix) installs all five sizes.

### CI: a reproducibility probe, parallel tarball builds, and asar from the Arch repos (#222, #223)

A new `repro-probe` workflow builds the amd64 tarball twice on separate runners from one GPG-verified official .deb, fails unless the two are byte-identical, and publishes a GitHub build-provenance attestation for the probe's artifact when they match. It runs on manual dispatch and on pushes touching the tarball script, so it stays out of normal CI.

The release pipeline now builds the Computer Use bridges in their own job and fans both tarball builds out from it, so amd64 and aarch64 build concurrently (about five minutes off a release run). All GitHub Actions moved to their current majors. The build containers install `asar` from the Arch `extra` repo instead of cloning and building yay from the AUR - one unpinned fetch removed from the release supply chain, and several minutes off each container run.

### Two builds of the same .deb produce the same tarball, byte for byte (#221)

Entry order, mtimes, ownership, the gzip header and the pigz-or-gzip compressor lottery all leaked build-host state into the tarball, so a published artifact could not be checked against a local rebuild. tar now sorts entries, pins mtimes to the .deb's own timestamps (`SOURCE_DATE_EPOCH`) and zeroes ownership; compression is pinned to gzip with `-n` (`CLAUDE_ALLOW_PIGZ=1` opts local builds back into pigz for speed, at the cost of byte-identical output). `build-info.txt` gains `TAR_SHA256` and `SOURCE_DATE_EPOCH`, so a hash mismatch between two builds can be pinned on either the tree or the compressor. The uncompressed tar layer is deterministic outright; the `.gz` is byte-identical when built with the same gzip version.

## 2026-08-08

### Claude Desktop v1.26832.0 - upstream switched its minifier, 31 of 45 patches re-anchored

Anthropic's v1.25927.0/v1.26832.0 releases (issue #218) came out of a new bundler toolchain, and the auto-release failed loudly as designed. Three output changes invalidated most of our regex anchors at once: string literals are now backtick template literals (`` process.platform===`darwin` `` instead of `"darwin"`), the `"use strict";` prologue is gone from bundle heads (files open with a Sentry preamble), and the code-split bundle gained a second chunk family (`index2.chunk-*.js`, 130 files, next to 195 `index.chunk-*.js`).

All 31 affected patches are re-anchored with quote-tolerant patterns (`` ["`] `` character classes), so they survive either quoting style. The patch orchestrator and validator now stage both chunk families as one logical bundle. `fix_computer_use_linux` additionally lost its silent-failure path: a sub-patch that does not match now exits nonzero instead of quietly writing the file back unpatched.

Substantively this release is the same app re-emitted through a new toolchain: the capability map (36 `status:"unavailable"` entries), the built-in MCP server roster, the Cowork VM probe shapes and every stable feature anchor are count-identical to v1.24012. There is still no native Linux Computer Use backend, so all four bundled bridges stay load-bearing. Upstream did ship new native Linux pieces alongside: a `cowork-linux-helper` binary and a raw `smol-bin.x64.img` VM image (the Cowork VM path keeps maturing on Linux), plus a `chrome-native-host` native-messaging binary for the Claude browser extension.

**One sub-patch retired as upstreamed:** the `.deb` now bundles that `chrome-native-host` binary in `resources/`, exactly where the packaged app looks for it - so `fix_browser_tools_linux` no longer redirects the native-host path to the Claude Code host under `~/.claude` (that redirect existed only because the binary used to be absent from the official Linux build). Claude in Chrome now runs on upstream's own bundled native host; our patch still adds Chromium, Brave, Vivaldi and Opera discovery, the extension auto-install path and the DevTools opener.

The minifier switch also exposed one latent false success: `add_growthbook_overrides` anchored its injection on `"use strict";` via plain string search, and the only remaining occurrence of that string now sits inside a vendored template literal - the injection landed as inert string content while reporting success. It now prepends at the bundle head and asserts its own injected marker. The other head-injecting patches already used a safe prefix check with a prepend fallback and needed no change; all ten were verified together in orchestrator order, twice for idempotency, with `node --check` clean on all 326 re-split bundle parts.

### Settings → Extra → Deployment follows the new managed-settings schema

The key catalog now carries the six keys upstream added: `skillCreationEnabled`, `trustBootstrapDelivery`, `endUserAttribution` (renamed from all-lowercase `enduserAttribution`, which remains readable as a legacy key), the `inferenceGatewayOidcAuthFlow`/`inferenceVertexWorkforceAuthFlow` sign-in flow enums, and `updateViaUpdatesHost` (marked `@next` upstream, listed but not yet active).

### Gaming themes: all six spinners redrawn as retro pixel art

The gaming themes' loading spinners were flat single-color glyphs (and the Dragon Ball a flat orange blob). Each is now a proper two-frame pixel sprite in the spirit of its game, drawn from period references on a 14-21px grid: the four PlayStation button symbols orbiting in their classic colors, a Game Boy DMG with a blinking screen, a Final Fantasy Black Mage casting sparkles, Link swinging his sword, a Warcraft peon striking a gold pile, and a shimmering 4-star Dragon Ball. All of them stay flat-fill paths with the existing `flip` animation, so nothing changes in the renderer.

![The Black Mage spinner on the Final Fantasy theme](themes/ff/2026-08-08_22-23.png)

### Feature flag catalog refreshed for v1.26832.0

`claude-desktop-extra.jsonc`'s commented-out flag list gains 14 new flags (among them the CliGovernor `throttleEnabled`/`pressureEvictionEnabled` pair, a renderer crash-loop watchdog, and `resolveCloudBranch`) and drops 4 that upstream removed.

## 2026-08-07

### Settings → Extra: our switches and Anthropic's flags are now two separate pages

The **Features** page held two unrelated things: the handful of optional features this project adds, and Anthropic's own 134 rollout flags. They are now one page each.

**Community Features** holds our switches - Diff view modes, Panel tabs, Calm the Cowork glow, and the new Theme picker hotkey - and gains the same filter box the flag list has, so a growing list stays quick to search. **Anthropic Features** holds the upstream flag list, the per-flag overrides and the "changes require a restart" notice with its Restart now button, unchanged. Nav order is Themes, Community Features, Anthropic Features, Deployment. Like the other Extra pages, Community Features ends in a link to the config file behind it - the hand-edited `claude-desktop-extra.jsonc` wins over the switches per key.

The new **Theme picker hotkey** switch (config key `themePicker`, on by default) turns the <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd> gallery off for anyone who wants that shortcut back for something else. The theme list in Settings → Extra → Themes is unaffected.

Nothing moves on disk: both `claude-desktop-extra.jsonc` (yours, wins) and `claude-desktop-extra.json` (written by the UI) keep the same keys in the same places.

### The Cowork glow switch named the wrong config file

When `coworkGlow` is set by hand, the switch locks itself and explains where the value came from - but it named `claude-desktop-bin.jsonc`, the filename from before the project was renamed. It now names `claude-desktop-extra.jsonc`, which is the file actually being read.

### The README is an overview again; the details moved into their own files

The README had grown to the point where finding out *what* the project offers meant scrolling past everything about *how* it works. It now carries a short teaser per feature and links onward.

The patch catalog moved to [`PATCHES.md`](PATCHES.md), one table per directory, with every description tightened to one sentence saying what the patch does and why you would want it - the mechanism it depends on stays documented in the patch source, which each row now links to. Custom Themes, Multiple Profiles, Quick Entry, Cowork setup and Feature Flag Overrides each moved into `docs/`, following the pattern Computer Use already used. Every README heading stayed exactly where it was, so existing links into the README still land on the right section.

Installation is now a list of collapsed per-distro sections - open the one you are on instead of scrolling past eight you are not. The badges at the top still jump straight to the right one. The hand-written table of contents is gone; GitHub's own outline button does the same job without going stale.

### Patches are grouped by what they are for

`patches/` was a flat directory of 45 `.nim` files where nothing distinguished a Linux bug fix from an optional feature. It is now three:

- `patches/linux/` (32) - Linux compatibility. Always on, nothing to configure.
- `patches/community/` (6) - optional features, each with a switch in Settings → Extra → Community Features.
- `patches/core/` (7) - always-on infrastructure the other two build on: the Extra settings pages, the theme engine, the flag-override mechanism, the multi-profile plumbing.

Patches still apply in basename order, so the split changes classification only, not behavior. `scripts/apply_patches.py` now pins the total in `EXPECTED_PATCH_COUNT` and refuses to run if discovery finds a different number - a patch cannot be added or lost without someone saying so. The README documents the recipe for adding a community feature.

### Feature tests are grouped the same way, and CI actually runs them

The ten feature test harnesses sat flat in `scripts/` and nothing ever ran them - they were manual tools, so a broken feature only surfaced after a release. They now sit beside the patches they cover, in `scripts/tests/community/` (5) and `scripts/tests/core/` (5), with the shared plumbing in `scripts/tests/lib/`.

A new `scripts/run-feature-tests.sh` runs them all, reports PASS / FAIL / SKIP per harness, and fails the run on any failure; `scripts/run-feature-tests.sh community` runs one group. Like `EXPECTED_PATCH_COUNT`, it pins `EXPECTED_TEST_HARNESSES` and refuses to run if discovery finds a different number, so a harness cannot go missing quietly. CI runs the script in the `lint-scripts` job, where the Nim patch binaries the tests need have just been compiled - on every pull request and every release. `scripts/validate-patches.sh` now delegates to the same script instead of keeping its own copy of the suite list.

### validate-patches.sh can finally exit green

The one patch whose target lives in the .deb's resources tree instead of inside app.asar (`fix_ion_dist_linux`) made every full local `validate-patches.sh` run end with a failure it could do nothing about. The script now resolves such targets against an extracted .deb tree (second argument, or the conventional `tmp/extract/` sibling) and validates the patch for real; without a tree it reports SKIP instead of FAIL. A healthy checkout now validates 55/55 with exit 0.

### CI: the smoke test no longer fails on its own cleanup

The smoke test could report a pass and then fail the job anyway: Electron's shutdown crashes in headless containers, and crash reporting kept writing into the temporary profile while the test was deleting it. Cleanup now waits for the process tree to end and retries the delete, and a cleanup hiccup can no longer override the test verdict.

### The Code tab's side panels can open as tabs instead of a split

Diff, terminal, browser, files, artifacts and background tasks have always shared the panel area as a fixed split, each one shrinking to make room for its neighbours. A new **Panel tabs** switch (Settings → Extra → Community Features → Layout) turns that into a tab strip instead: each panel gets the full width of the panel area. Open panels the way you always have - the app's own toolbar buttons and its **Session actions** menu - and each one arrives as a new tab. <kbd>Ctrl</kbd>+<kbd>1</kbd>-<kbd>9</kbd> jump straight to a tab, and closing one replays it through the panel's own close control, so panel teardown itself is unchanged. The chat column is unaffected.

Switching tabs shows and hides panels rather than rebuilding them, so **every panel keeps its state**: the diff panel's expanded and collapsed files are still expanded and collapsed when you come back, and the terminal keeps its scrollback and its size. Upstream's own layout is never rewritten to switch - the panels you are not looking at are still in it, just hidden - which is also why a switch is instant instead of taking the second a rebuild used to.

The consequence worth knowing: a hidden panel keeps running. A live preview goes on rendering and a browser tab goes on loading in the background, where closing a split pane would have torn them down. That is what makes them instant to come back to, and it costs some CPU for a preview that never stops moving.

**The chat/side boundary stays where you put it.** The panel area is sized as if it were a two-pane split - chat versus one panel - and that proportion is remembered per session, so opening or closing a panel no longer moves the boundary. Drag the divider between chat and the panel area to resize, exactly as before; where you drop it is where it stays, on every tab and after a reload.

The tab bar carries the expand control, at its right edge. Expanding spans the active panel across the window, and it **stays** expanded while you switch tabs, so you can flick between two panels at full width. Upstream discards the other panels while one is expanded, so the panel you switch *to* while expanded comes back fresh - collapse first if you want to keep where you were. With many tabs open the chips scroll sideways while the expand control stays pinned at the right edge, so it is always reachable.

Opening and closing panels does not disturb the layout. A panel the app has only just inserted is hidden before it can paint, rather than appearing as a second split for a few frames and then being tidied away, so the boundary holds still through the whole operation - measured at zero pixels of movement across every frame of an open and a close, where it previously jumped 165 px for around 90 ms each way.

Off by default, and off is a complete retreat: the tab bar and its styling are removed and upstream's real split layout is simply there again, because it was never replaced. Nothing you had open is lost. Only the active tab and the chat/side proportion are remembered per session - which panels are open is upstream's own record, so opening, closing or reordering panels in its UI is reflected in the tabs.

Because the Code tab is remote claude.ai code, the bar degrades rather than fights: if an update moves the internals it drives, it renders no bar and warns once, leaving the layout exactly as the app left it - and since it never rewrites that layout, the degraded state is just the stock split UI. Everything it reaches into is read-only: the only upstream controls it ever presses are the active panel's own close and expand buttons, and only when you press them. The anchors it depends on are inventoried with re-derivation recipes in `baseline/PANEL_TABS_ANCHORS.md`, which joins the per-release audit checklist.

Designed, built and hardened by [@dels07](https://github.com/dels07) in [#216](https://github.com/patrickjaja/claude-desktop-extra/pull/216) - thanks!

### Diff views: the scope dropdown no longer survives a panel swap

Upstream reuses a panel's chrome row when one panel replaces another in the same slot, and the diff-views scope dropdown installed on that row could survive the swap and appear on a view it does not apply to. Installed dropdowns are now revalidated against the row's current view and removed when it no longer qualifies. A pre-existing bug, found and fixed in [#216](https://github.com/patrickjaja/claude-desktop-extra/pull/216) because panel tabs made it easy to hit.

### Release pipeline: releases can skip the AUR during an extended outage

The AUR preflight added on 2026-08-03 did its job: when the AUR went into maintenance again, the v1.24012.11 auto-release (run 30868900341) stopped before publishing anything, keeping every channel consistent. The right call for a blip - but this maintenance window has lasted days, freezing all channels behind one that is down. The release workflow now takes a `skip_aur` dispatch input: the AUR preflight and push are skipped, every other channel (GitHub Release, pacman repo assets, Pages apt/dnf repos, README/Nix versions) publishes normally, and the AUR catches up automatically on the next non-skipped release, since the push diffs the PKGBUILD against whatever the AUR currently holds. Unattended auto-releases keep the default `false`, so the fail-fast preflight still guards them.

## 2026-08-03

### Launching from a panel or menu no longer freezes startx/xinit desktops

On a session started with `startx`/`xinit` instead of a display manager, launching Claude Desktop from a panel button or the applications menu suspended the entire desktop: the window mapped blank, nothing redrew, only the pointer and VT switching kept working. The desktop on such a session runs on a VT and shares one process group, and the app's Claude Code integration probes the user environment with an interactive login shell (`bash -l -i -c '... env'`). Bash's job-control init finds that shell in a background process group of its controlling terminal and raises `SIGTTIN` against the whole group - which on a startx session is xfce4-session, the window manager, the panel and everything else. Terminal launches were always fine, because there the launcher is the foreground job.

The launcher now detaches via `setsid` before exec, but only when it is genuinely a background job on a controlling terminal (`tpgid` exists and differs from `pgid`). Display-manager sessions (`tpgid == -1`) and foreground terminal launches (`tpgid == pgid`) are untouched - terminal users keep live output and Ctrl-C. On a detached launch the app's stdout/stderr now lands in `~/.cache/claude-desktop/stdout.log` (2 MiB rotation) instead of an unreadable VT, which also makes issue reports from menu-launched sessions possible. `CLAUDE_KEEP_TTY=1` restores the old behaviour.

Root-caused (down to the `wchan do_signal_stop` capture) and fixed by Marco Bucchiarone ([@Eresy](https://github.com/Eresy)) in [#213](https://github.com/patrickjaja/claude-desktop-extra/pull/213) - thanks!

### Release pipeline: an AUR outage can no longer half-deploy a release

The AUR push runs last in the release job, so when the AUR went down for maintenance (run 30741060085) the job died after the GitHub Release, pacman repo assets and README versions were already live - but before the Pages deploy jobs ran. Result: apt/dnf repos, badges and the AUR stayed one release behind while everything else advanced.

The release job now probes the AUR over SSH before publishing anything. If the AUR is unreachable, the run stops while every channel is still consistently on the previous version, and can simply be re-run once the AUR is back. The clone and push at the end additionally retry three times to ride out short blips in the window after the preflight.

### NixOS: pinned flakes no longer break - release tarballs are now immutable

`nixos-rebuild` against a pinned `flake.lock` could fail with a fixed-output hash mismatch through no fault of the user ([#214](https://github.com/patrickjaja/claude-desktop-extra/issues/214)). `package.nix` fetched the tarball from the version-only URL (`v1.24012.9/...`), and every re-release of the same upstream version overwrote that asset with the new build - 13 times for v1.24012.9 - invalidating the hash recorded in every flake.lock pinned in between.

`package.nix` now records the release the Arch way - `version` (upstream's, unchanged) plus a `pkgrel` counter - and fetches from that release's own tag (`v1.24012.9-14/...`), whose assets are written once and never touched again. The pipeline step that overwrote the base-tag tarballs is deleted. CI stamps `version`, `pkgrel` and `hash` together on each release, so a locked flake input now stays valid forever; updating remains the usual `nix flake update` away.

If you are currently stuck on the mismatch: `nix flake update claude-desktop-extra` (or `nix flake lock --update-input claude-desktop-extra` on older Nix) onto latest master resolves it.

### Version check: a transient GitHub error no longer misfires the gh-pages bootstrap

The badge-update step decided whether the gh-pages branch exists by piping `git ls-remote` into `grep`. When GitHub answered with a transient HTTP 503 (run 30801072411), the empty pipe read as "branch missing", the step bootstrapped a fresh root-commit repo containing only the badge files, and its push was rejected non-fast-forward - failing the run. The probe now retries three times and refuses to bootstrap when `ls-remote` itself fails, so only a genuinely absent branch triggers first-run setup.

### Computer Use executor: remaining probe/timing exec calls converted to argument arrays

The residual shell-string `execSync` calls in `js/cu_linux_executor.js` now run through `execFileSync` with argument arrays: the `systemd-detect-virt` VM probe, the `which`-based command cache, the `pgrep -x ydotoold` daemon check, and the ydotool hold-key `sleep`. None of these carried attacker-controlled input (the model-supplied paths were already converted 2026-07-13), so this is defensive consistency, not a vulnerability fix. The now-unused `_exec`/`_execBuf` shell helpers are gone.

Contributed by [@anupamme](https://github.com/anupamme) ([#212](https://github.com/patrickjaja/claude-desktop-extra/pull/212)) - thanks!

Post-merge follow-up: the PR also whitespace-split `COWORK_SCREENSHOT_CMD` into an `execFileSync` argument array, which would have broken quoted arguments and pipes in user templates (e.g. `grim -g "{X},{Y} {W}x{H}" {FILE}`). That variable is a user-supplied command template from the user's own environment - shell evaluation is its documented contract and carries no injection surface - so the follow-up commit restores it verbatim.

## 2026-08-01

### The Code tab's diff panel gets view modes - and stops comparing against the wrong branch

The diff panel had one view: everything between the remote default branch and your working tree. Committed work and uncommitted edits arrived in one undifferentiated list, so "what have I actually committed on this branch" and "what did Claude just change" were questions the panel could not answer.

A dropdown in the panel's own header row now switches between three scopes:

- **Working tree** - what the panel always showed.
- **Branch changes** - committed work only, from the fork point to `HEAD`.
- **Latest turn** - what changed during the most recent conversation turn, untracked files included.

Nothing is re-rendered. Rather than draw a second diff view, this rewrites the arguments of the app's own git IPC and lets the stock renderer draw every mode - so syntax highlighting, virtualized scrolling, theming and line comments work in Branch changes exactly as they do in Working tree. Refs are handed over as full SHAs, because the app resolves a name by trying `origin/<ref>` first and would otherwise turn `HEAD` into `origin/HEAD` and diff a commit against itself.

### The diff panel now finds the branch you actually branched from

Upstream takes the base branch from the remote default (`origin/HEAD`) and nothing else. In a repository whose default is `develop`, a branch cut from `master` is measured from whatever old commit `develop` and `master` last shared, so the panel lists files nobody on the branch has touched - and the breadcrumb names a branch the diff was never computed against.

Base detection now scores candidates - `origin/HEAD`, `main`, `master`, `develop`, `trunk` and the branch's own upstream - by how few commits separate each candidate's merge-base from `HEAD`, and takes the closest fork point. Nothing hardcodes a branch-naming scheme, and a repository whose default really is the closest fork point is left exactly as upstream had it. The breadcrumb is corrected with the comparison, so the label always names the branch the diff was computed against.

To pin a base by hand:

```bash
git config branch.<branch-name>.cdbBaseBranch master
```

Everything degrades to the stock panel rather than breaking, and each refusal is logged once with its reason. Git runs on fixed argument vectors in the directory observed on the session's own CLI spawn, never one supplied by the page, and every ref and path is checked before it reaches a command. A diff or file over 2 MiB is refused rather than served truncated: collection is killed mid-stream, so a partial patch presented as a complete one would be a wrong answer that looks like a right one.

### Latest turn keeps its snapshot per repository, and says so when it has none

Latest turn compares two `git write-tree` snapshots taken from a temporary index at each turn boundary - no commits, no stashes, no refs, and untracked files included. Snapshots are kept per repository, because the app spawns its CLI for other directories (plain `$HOME` among them) every few seconds.

When a repository has no turn recorded yet, the **Latest turn** entry is disabled and explains itself on hover - the menu does not offer a scope that would show you something else. Sending one message arms it.

### The diff view modes are opt-in, behind their own switch

Everything above is **off by default**. A **Source control** switch at the top of Settings -> Extra -> **Features** turns it on, and leaving it alone is the supported way to use this build: the feature reshapes a first-party surface - it rewrites the arguments of Anthropic's own git IPC and corrects the base branch the stock panel compares against - and that is worth asking for rather than assuming. A fresh install therefore behaves exactly like the official one.

Off is a genuine retreat, not a hidden control: no dropdown, a byte-for-byte pass-through, no base-branch correction (the breadcrumb names upstream's own base again), no turn snapshots, and every remembered mode reset to Working tree. Both directions apply live, with no restart.

The modes arm per repository, once a CLI session has been observed in it, so turning the switch on mid-session leaves the dropdown reading **Working tree** until the next message lands. That wait is deliberate: the file list and the content of each file in it are gated on the same fact, so the panel can never show one from the branch and the other from the working tree.

The setting is `diffViewModes` in `claude-desktop-extra.json`; "off" is the absence of the key, so only an explicit opt-in ever writes anything. Set it by hand in the `.jsonc` and the switch shows itself as locked rather than silently disagreeing with the file.

### Expand or collapse every file in the Code tab's diff panel

The diff panel opens one file at a time. A new button in the panel's own header row, between the scope dropdown and the ⤢/✕ controls, does the whole list at once.

Expanding is not a single sweep, and cannot be: the app fetches each file's patch lazily as it scrolls into view, and a file whose patch has not arrived has a disabled header that cannot be expanded at all. So one press expands everything already loaded and **stays armed** - files keep expanding as you scroll and their patches land. Press again to collapse everything and turn that off. Collapsing runs bottom-up on purpose: the app scrolls each file into view as it closes, so top-down would leave you staring at the bottom of the diff.

It never fights you. A file you collapse by hand stays collapsed, even while the button is armed. Changing the diff scope disarms it, so a large branch diff is never dumped open unasked, and closing the last open file by hand disarms it too - the button then reads Expand again rather than promising a Collapse it no longer offers. Closing the panel, or expanding it to fullscreen, tears the old instance down instead of leaving it running invisibly.

The button is a clone of its neighbouring control, so it inherits the panel's hover, focus ring and theme rather than approximating them, and its caret glyph comes from Anthropic's own icon font - but only after two checks agree it will actually draw: the font is loaded, and a canvas ink probe finds ink at **both** codepoints it can paint (the expand caret and the collapse caret). That font renders nothing at all for an unmapped codepoint, so a codepoint that shifts in a future release would silently produce an invisible button - and when the font is missing altogether, the browser substitutes one whose tofu box the ink check alone would read as success. Either check failing leaves the hand-drawn SVG in place.

Part of the existing **Diff view modes** switch (Settings → Extra → Features), still off by default. A new headless-Chromium suite, `scripts/test-diff-views-expand-dom.mjs`, covers placement, the ARIA contract, both press directions, sticky expansion, auto-disarm, and every teardown path (panel unmount, fullscreen, feature switch); a missing icon font is reported as an explicit SKIP rather than quietly shrinking the run. Also fixed a build trap found on the way: `patches/Makefile` had no `staticRead` dependency line for `add_feature_diff_views`, so editing its JS did not rebuild the patch binary - and `scripts/validate-patches.sh` piped this suite through `sed`, so it reported PASS on the pipeline's exit status no matter how many assertions failed.

Merged with one hardening on top: the dropdown's status query now refuses to run git in a directory nothing in the main process has vouched for - only the panel's own fetches and the session's CLI spawns make a directory queryable, so the remote page cannot use the status call to probe arbitrary paths.

Contributed by [@dels07](https://github.com/dels07) ([#211](https://github.com/patrickjaja/claude-desktop-extra/pull/211)) - thanks!

## 2026-07-31

### Settings → Extra → Deployment: a 1P/3P switch, and the whole 3P config as toggles

Third-party inference was a one-way door. Turning it on took a root shell to place `/etc/claude-desktop/managed-settings.json`, and getting back to a personal claude.ai login took knowing that deleting that file is *not* enough - the app keeps its own stored 3P config and boots from that, so the only way out was a launcher flag or hand-editing JSON in a directory most people never look at.

The new **Deployment** panel makes both directions a button. It has:

- **The mode switch.** `1P` / `3P`, showing what the running session is, what the next start will use, and which config source decided that. It writes upstream's own `deploymentMode` key, which overrides a stored 3P configuration - so a machine that got stuck in 3P is one click and one restart from personal again, with nothing deleted.
- **The configuration, as a form.** Every key of the managed-settings schema this build accepts, grouped the way upstream's own schema groups it: provider and credentials, model list, surfaces (Chat/Cowork/Code), workspace and egress allowlists, disabled built-in tools, connectors and extensions, plugins, telemetry, update policy, usage limits, branding, bootstrap. Booleans are switches, enums are selects, lists are one-per-line, and a key you never touch stays absent from the file so Claude Desktop keeps its own default. Provider-specific fields stay hidden until that provider is selected.
- **The stored configurations.** The panel edits the *applied* entry of the same store upstream's 3P Setup wizard uses, so the two show each other's values. Its *Active configuration* picker switches between them - and picking **None** boots 1P while leaving every file on disk.
- **A raw JSON editor** for anything the form does not cover, which rejects a key this build does not know instead of writing a file the app would then ignore whole.
- **Undo for everything.** Each set key has a `clear` chip, the mode switch has one that forgets the saved choice so the stored configuration decides again, and the section heading has a `clear all` (two clicks, because it throws work away) for a handful of toggles flipped by mistake. Clearing never deletes a configuration file - the entry stays listed and can be filled in again.

Everything is written to your own profile directory (`~/.config/Claude-3p/`, per profile), `0600` in a `0700` dir, using only files upstream already reads - so no `sudo`, and no patch to the app's startup path. Stored credentials are write-only: the panel can replace one but never displays it, and it will not hand one to the claude.ai page it renders in. Two keys stay read-only there and remain yours to deploy through the policy file: `disableDeploymentModeChooser`, which is precisely what locks a machine into 3P, and `managedMcpServers`, whose entries can start a process. A valid `/etc/claude-desktop/managed-settings.json` still wins over all of it; the panel says so and turns read-only.

Also in this release: **`betaFeaturesEnabled` no longer exists upstream.** If your policy file still carries it, remove it - one unrecognized key makes Claude Desktop discard the entire managed file. [docs/third-party-inference.md](docs/third-party-inference.md) documents the new route and this trap.

### Themes: Built-in and Community are one "Common" section

Whether a palette ships as a built-in or came from the community collection is a packaging detail, not something to pick a theme by - so the two sections are now one **Common** list, alphabetically, in both the Settings panel and the <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd> picker. Your themes and Gaming are unchanged.

### The Extra panels link the config file behind them

Each panel ends in the file it is really about, as a link: click the path to open it in your editor, or the **folder** button to show it in your file manager. Files that do not exist yet open their containing folder rather than failing. Themes names the file a click there actually persists to, which depends on which of `claude-desktop-extra.jsonc` / `.json` exists; Features links the `.jsonc` - the file you edit by hand, and the one whose flag ids win over the panel. The page asks for a location by name and never sends a path, so it cannot ask the desktop to open anything but our own files.

## 2026-07-30

### The project is now claude-desktop-extra

The packages are renamed from `claude-desktop-bin` to **`claude-desktop-extra`**. The name says what the project does: the official Claude Desktop Linux build covers Debian-based distros only, and this project fills the gaps - Arch, Fedora, RHEL, NixOS and AppImage packaging - plus the extra features on top (Computer Use backends, custom themes, multi-profile, Quick Entry, and the growing Extra settings hub).

Upgrades are automatic on every distro:

- **Arch**: the new package carries `replaces=claude-desktop-bin`, so `pacman -Syu` swaps it in. The pacman repo section is now `[claude-desktop-extra]`; the old `[claude-desktop-bin]` section keeps working for the transition (the repo publishes both database names), and the package prints a one-line note if your pacman.conf still uses the old one. The install dir moves to `/usr/lib/claude-desktop`, the same path deb and rpm always used.
- **Debian/Ubuntu**: a transitional `claude-desktop-bin` package depends on the new name, so `apt upgrade` migrates in place.
- **Fedora/RHEL**: the rpm carries `Obsoletes: claude-desktop-bin`, so `dnf upgrade` migrates in place.
- **NixOS**: the flake gains a `claude-desktop-extra` attribute; the existing `claude-desktop` and `default` attributes keep working.
- **Config**: `~/.config/Claude/claude-desktop-extra.jsonc` is the config file now. On first start the app copies an existing `claude-desktop-bin.jsonc`/`.json` over automatically - themes and flag overrides survive, and the old files stay in place as backups.

Version numbers keep their `{upstream}-{pkgrel}` format. The `/deploy` skill now documents the rule (new upstream version resets pkgrel to 1; any re-release at the same upstream bumps it) and decides `force_rebuild` itself from what actually changed since the last release.

### The GitHub repository moved - and a compatibility mirror keeps old installs working

The repository is now [github.com/patrickjaja/claude-desktop-extra](https://github.com/patrickjaja/claude-desktop-extra); every documented URL follows it. The old `claude-desktop-bin` repository stays in place as a compatibility mirror for the transition: its Pages keep serving the APT and DNF repositories at the pre-rename URLs, its releases mirror the new repository's assets (so pre-rename pacman sections and AppImage self-updates keep resolving), and its flake re-exports the new one (so `github:patrickjaja/claude-desktop-bin` inputs keep evaluating). Upgrading migrates the APT/DNF repo configuration to the new URLs automatically; pacman users get the new stanza printed once. The mirror is fed by CI on every release and will be retired after the transition window.

### claude-desktop-extra is on the AUR

CI publishes the release PKGBUILD to the [`claude-desktop-extra`](https://aur.archlinux.org/packages/claude-desktop-extra) AUR package on every release, so `yay -S claude-desktop-extra` works alongside the signed pacman repo (which remains the recommended path).

### The Code and Cowork transcript follows a running response again

Watching Claude work meant grabbing the mouse. Partway through a response the transcript would stop following the output and simply stay where it was, and nothing brought it back except scrolling down by hand. In the floating side chat it was worse - that viewport is a few hundred pixels tall, so once it fell behind, the part you wanted to read was always off-screen.

The cause is how narrow claude.ai's own test is. Its transcript scroller decides whether to keep itself at the bottom by watching a 1px sentinel element with an `IntersectionObserver`, and it sets `overflow-anchor: none`, so the browser's own scroll anchoring does not step in either. Being at the bottom therefore means being at it exactly. Measured in a live session: park the transcript at the bottom, move `scrollTop` up by **3 pixels**, and it never follows again - content grew from 1280 to 3080 pixels while the scroll position stayed frozen at 641, stranding the view 1803 pixels behind the output. A 3px drift is not an edge case during streaming; sub-pixel layout, `scrollbar-gutter: stable both-edges`, a font finishing loading and `[contain:strict]` reflow all produce one.

`fix_epitaxy_autoscroll.nim` attaches our own stick-to-bottom to the transcript scrollers in both surfaces. It treats a band of a few lines as "at the bottom" rather than a single pixel, re-asserts the position on every content resize and mutation, and gives up following the moment you scroll up on purpose - wheel, touch and <kbd>PageUp</kbd>/<kbd>Home</kbd>/<kbd>↑</kbd> unpin synchronously, so a message arriving in the same frame as your gesture cannot yank you back down. Scroll back to the bottom and it resumes on its own.

This markup belongs to the remote claude.ai SPA rather than to the bundle we patch, so a claude.ai deploy can rename the anchors it keys on. It fails soft when that happens: the sweep finds nothing and the view behaves exactly as it does today.

Contributed by [@Felitendo](https://github.com/Felitendo) ([#209](https://github.com/patrickjaja/claude-desktop-bin/pull/209)) - thanks!
### The pulsing Cowork glow can be held still, for laptops and weak GPUs

The glow behind the Cowork hero never sits still. Its element carries `.cowork-hero-glow`, and claude.ai gives that class a single declaration - `animation: 3.2s ease-in-out infinite cowork-hero-glow-pulse`, whose keyframes swing opacity between 55% and 100%.

`infinite` is the part that matters on a laptop. The animation never ends, so for as long as a Cowork view is open the compositor is handed work every frame and the display pipeline never gets to idle - battery spent on decoration. An opacity animation is cheap while it is GPU-composited, but this is Linux, and our own launcher falls back to `--disable-gpu-compositing` on software/llvmpipe setups and to `--disable-gpu` outright when the GPU is blocklisted. In those configurations the glow is redrawn on the CPU for every one of those frames. Upstream's only escape hatch is `prefers-reduced-motion: reduce`, an OS-wide switch that flattens every other animation in the app along with it.

The **Features** panel under Settings -> Extra now leads with a **Motion** switch that holds the glow still. The interesting part is what "still" has to mean: that class carries *nothing but* the animation, because the gradient and blur come from utilities on the same element. Setting `animation: none` on its own would therefore leave the glow parked at its own opacity - brighter than the pulse's average, not calmer. So the switch pins both, holding it at a fixed opacity that defaults to `0.55`, the dim end of upstream's own range.

No frame-time or power figure is claimed for this: the reasoning is the mechanism above, not a benchmark.

It is applied with `webContents.insertCSS` and removed again with `removeInsertedCSS`, so flipping it takes effect immediately in every open window and needs no restart. The choice is saved as `coworkGlow` in `claude-desktop-extra.json`; `coworkGlowOpacity` sets the fixed opacity if `0.55` is not to your taste. Setting `coworkGlow` by hand in the `.jsonc` still wins the startup merge, and the switch then shows itself as locked rather than silently disagreeing with the file.

The same stylesheet also defines an `animate-[conway-pulse-glow_2s_ease-in-out_infinite]` utility that looks related, but `@keyframes conway-pulse-glow` is not defined anywhere in the shipped CSS, so it animates nothing and is deliberately left alone.

As with anything keyed to remote claude.ai markup, a claude.ai deploy can rename the selector. It fails soft: the CSS matches nothing and the glow keeps pulsing exactly as it does today.

Contributed by [@Felitendo](https://github.com/Felitendo) ([#210](https://github.com/patrickjaja/claude-desktop-extra/pull/210)) - thanks!

## 2026-07-29

### 84 community color palettes now ship with the package

Alongside the seven curated built-in themes, the theme patch now bundles 84 palettes converted from the [Noctalia community-palettes](https://github.com/noctalia-dev/community-palettes) collection - Rose Pine, Gruvbox, Everforest, Kanagawa, Solarized, Tokyo Night, the Catppuccin accent variants and many more. Each one is a full dual light/dark token set, so `"activeTheme": "rose-pine-moon"` is all a config needs and Claude's own light/dark toggle keeps working. Theme resolution order is your own `themes` entries first, then the built-ins, then the community palettes, so a theme you author under the same slug replaces the bundled one instead of colliding with it.

The conversion is done by `scripts/generate-community-themes.mjs`, which maps each palette's Material-ish roles onto our CSS tokens, fixes border polarity (community palettes follow surface polarity; claude.ai needs the opposite), substitutes button-label colors that would be unreadable on their own accent, and renders one swatch card per palette. It is deterministic and takes the collection path as its argument, so refreshing after the upstream collection changes is a single command. The role-to-token mapping is documented in the script's header.

[themes/PALETTES.md](themes/PALETTES.md) is the visual catalog: all 97 bundled palettes with their swatch cards and slugs, an index, and notes on the ones with deliberately unusual variants (the AMOLED palettes' pure-black backgrounds, the muted mid-tone light variants of Everforest and the Kanagawa pair).

### Six gaming themes and a Gaming category

Six palettes drawn from games ship alongside the curated built-ins: **PlayStation** (PS1 console gray over charcoal blue-black, PlayStation-blue accent, status colors borrowed from the controller's button symbols), **Game Boy** (DMG shell gray with magenta buttons in light, pea-green LCD in dark), **Final Fantasy** (parchment cream over the classic menu blue with a crystal-gold accent), **Zelda** (forest green and gold), **Warcraft** (parchment gold and Alliance blue, with orc-green success) and **Dragon Ball** (sky and white over deep blue, bright orange accent). They resolve at built-in rank, so `"activeTheme": "gameboy"` is all a config needs, and they are authored in `js/gaming_themes.json`.

They are grouped by a new `category` field rather than by which registry they come from, so they get their own divider-separated **Gaming** section in both the <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd> picker and Settings -> Extra -> Themes. Mario carries the same category, so it moves into that section too - seven cards in all. A theme of your own can join it with `"category": "gaming"`.

### Every bundled palette now has its own loading spinner

The spinner reshape used to be a built-in-only luxury. All 84 community palettes now carry one too, drawn from the palette's name or its colors: a stag for Everdeer, aurora ribbons for Nord Aurora, a great-wave curl across the Kanagawa family, one curled sleeping cat across every Catppuccin variant, an ensō brush circle for Zenbones, a crescent moon for Tokyo Night Moon. There are 53 distinct designs across the 84 slugs, because families share a shape on purpose.

The glyphs are curated in `scripts/community-spinners.json` and merged into the palettes by `scripts/generate-community-themes.mjs`, so regenerating after the upstream collection changes is still one command. The generator hard-fails rather than shipping a broken glyph: slug parity is checked in both directions, path data must tokenize as SVG, and any explicitly colored fill must clear 2.5:1 against both variants' backgrounds. The same spec contract is asserted while the patch compiles, for every bundled theme.

### Theme switches now re-theme the loading glyph too

Switching theme changed the colors live but left the loading glyph on the old shape until the app was restarted, because reshaping it rewrote the star's SVG paths in place and the original geometry the matcher keys on was gone after the first pass.

The engine now takes custody of the original glyph: the first time it reshapes an element it stashes that element's untouched markup, keeps the first capture as a document-wide fallback for glyphs the page later clones, and tracks every element it owns. A theme switch re-renders all of them with the new spec and sweeps for any that appeared since; reverting to **Claude default** puts Claude's own star back. Its `MutationObserver` installs the spec in effect now rather than the one baked in at injection time, so glyphs rendered after a switch get the new shape as well.

**Nothing about a theme switch needs a restart any more** - colors, fonts, `customCss` and the spinner all follow the click, in every open window. Hand-editing `claude-desktop-bin.jsonc` still does, since that file is read at startup.

### A "flip" spinner animation for two-frame sprites

Spinner specs accept a fourth animation, `flip`, next to `pulse`, `spin` and `bounce`. It renders two frames at once (`paths` and `paths2`) and hard-cuts between them at about two frames per second with no interpolation, the way a retro sprite animates: the Zelda hero takes a step, the Warcraft peon swings his pick. Six community glyphs use it as well, among them a blinking terminal cursor and a checker-diamond flicker.

`paths2` is required exactly when the animation is `flip` and ignored otherwise, and that pairing is asserted at build time, so a half-authored sprite fails the build instead of shipping as a glyph that flickers against nothing.

### Theme picker on Ctrl+Shift+T

Press <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd> in any Claude Desktop window and a searchable gallery opens with every theme available to you - your own, the gaming palettes, the built-ins, and the community palettes, each in its own section - every card showing a dark and a light row of swatches. Click one and it applies immediately in every open window; no restart, no editing a file by hand. A "Claude default" entry at the top reverts to Claude's stock palette.

The choice is persisted to `claude-desktop-bin.jsonc` by a surgical text edit that replaces only the `activeTheme` value, so comments and every other key survive; if the file does not exist yet it is created from a short commented template. Colors, the `chatFont` override, `customCss` and the loading spinner all switch live.

The picker is a local window driven by a key handler in the main process, so it does not depend on anything in claude.ai's bundle.

### An "Extra" page in Claude's own Settings dialog

Claude's Settings dialog now carries an **Extra** group with two panels:

- **Themes** - the same registry as the picker, rendered as rows with color dots. Clicking one applies it live and saves it exactly as the picker does.
- **Features** - the 134 catalogued GrowthBook feature flags as switches, so browsing and flipping a flag no longer means hand-editing a config file. Flags upstream already enables start switched on, and turning one off writes an explicit `false`. Flags that carry a value rather than a switch are read-only, and the one flag documented as breaking Cowork is not toggleable.

Flag changes are written to `growthbookOverrides` in `claude-desktop-bin.json`; the panel states in red that they need a restart (the features they gate are wired up at startup) and offers a Restart now button. Anything set by hand in `claude-desktop-bin.jsonc` is shown as owned by that file and left alone - the hand-edited value still wins per flag ID.

The group looks native because it is not drawn from scratch: its header and its two rows are clones of Claude's own, so font, size, indentation, the icon box and the selected pill all come from Claude's stylesheet, and the selected look is handed back to the row it was borrowed from when you navigate away. Only the word "Extra" and the two glyphs are ours.

Because the Settings dialog is claude.ai markup this package does not control, the injector anchors on semantics only and fails soft: if it cannot find the dialog it logs one line and changes nothing. The shape it is fitted to is recorded verbatim in [baseline/SETTINGS_NAV_CAPTURE.md](baseline/SETTINGS_NAV_CAPTURE.md), and a sanitized DOM-shape line in `claude-patches.log` names the anchor to refit when claude.ai changes. <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd> is entirely local and always available.

### Fix: uncommenting a single flag line no longer invalidates the whole config

`claude-desktop-bin.jsonc` is auto-created as a template with every known flag commented out, one per line, each already ending in a comma - so uncommenting exactly one entry left a trailing comma before the closing brace, which is not valid JSON. The parser rejected the file silently, and with it every other setting in it, `activeTheme` included: the documented "uncomment an entry to activate it" workflow appeared to do nothing. All readers of the file now tolerate trailing commas.

### Fix: chat header, "Quick answer" band and disclaimer strip now follow the theme

With a custom theme active, three chat regions kept Claude's stock background: the sticky conversation header, the "Quick answer" band above the composer, and the disclaimer strip below it. claude.ai's desktop-frame stylesheet redefines the background token on the container that wraps the whole chat view, and a CSS variable set directly on an element always beats one inherited from an ancestor - so those regions never saw the theme's value. The theme engine now re-asserts its background ramp at that container too (via collision-proof mirror variables), which also fixes the two regions that paint the token through gradients. A regression suite renders the affected elements against the real claude.ai CSS and asserts the computed colors in both modes.

## 2026-07-28

### Arch / Manjaro: install from our own signed pacman repository

The `claude-desktop-bin` AUR package was deleted by the AUR maintainers after a third party filed a duplicate-package request against it. Rather than return to the AUR, Arch and Manjaro users are now served by our own pacman repository, matching how we already ship to Debian/Ubuntu and Fedora/RHEL:

```bash
curl -fsSL https://patrickjaja.github.io/claude-desktop-bin/install-pacman.sh | sudo bash
sudo pacman -Syu claude-desktop-bin
```

Packages and the repository database are GPG-signed with the same key as the APT and RPM repos (`SigLevel = Required DatabaseRequired`) and hosted as GitHub release assets. Updates arrive with `sudo pacman -Syu`; AUR helpers wrap pacman, so `yay -Syu` keeps working. Because flat release assets cannot express per-arch directories, the repo section is `[claude-desktop-bin]` on x86_64 and `[claude-desktop-bin-aarch64]` on aarch64 - the package name is `claude-desktop-bin` on both. The README documents the manual `pacman.conf` stanza for anyone who prefers not to pipe a script into `sudo bash`.

Building from source stays supported for users who avoid third-party repositories: the `PKGBUILD` is still generated and CI-tested on every release, and it is now published as a release asset along with `.SRCINFO` and `claude-desktop-bin.install`, so `makepkg -si` works without an AUR clone.

The AUR push step has been removed from the release workflow.

`install-pacman.sh` runs `pacman-key --init` before importing the key. A normal Arch install already has the keyring's local signing key, but containers, chroots and wiped keyrings do not, and without it `--lsign-key` fails with a cryptic "There is no secret key available to sign with".

### Manual pacman setup now pins the key fingerprint

The manual `pacman.conf` instructions (README, under "Advanced") previously read the key id out of the `.asc` file they had just downloaded and locally signed that - trust-on-first-use, which would have accepted a substituted key without complaint. They now print the fingerprint, state the expected value, and pass the full fingerprint to `pacman-key --lsign-key`, so the key is checked against a value published in git before it is trusted. They also run `pacman-key --init`, which the install script already did and the manual path did not.

### Repository signing key: user id now names the maintainer

The signing key's user id read `Claude Desktop Linux <claude-desktop-linux@users.noreply.github.com>`, an address belonging to no GitHub account. It now reads `Claude Desktop Linux (claude-desktop-bin repo signing key) <patrickjajaa@gmail.com>`. The old user id is revoked, and the revocation is published together with the key.

**The key itself is unchanged** - same RSA 4096 key, same fingerprint `825A 7D15 D78B ABE4 5646  D5DF 3824 09F5 9790 8867`, same key id `382409F597908867`. A user id is not part of an OpenPGP fingerprint, so there is nothing to re-import: existing keyrings keep verifying every package and repository database exactly as before, and simply show the old user id until the key is next imported. Packages signed before and after the change verify against the same key.

## 2026-07-27

### Fix: Nix sign-in did not persist across restarts (libsecret dropped from the closure)

On Nix, `safeStorage.isEncryptionAvailable()` was false regardless of keyring backend, so the OAuth token was never stored and every restart went through the login flow again ([#206](https://github.com/patrickjaja/claude-desktop-bin/issues/206)). The backend choice was fine (`gnome_libsecret`); the `dlopen("libsecret-1.so.0")` behind it was what failed.

nixpkgs' electron does account for this - it patchelfs the dlopen-only libraries into the electron binary's RPATH - and that RPATH survived our copy of the dist. stdenv's patchelf fixup hook then ran `patchelf --shrink-rpath` over our output, which by design removes every RPATH entry no `DT_NEEDED` library lives in. Because Chromium dlopens them rather than linking them, that took out all of `libsecret`, `libnotify`, `pipewire`, `libpulseaudio` and `speechd`: they left the binary's RUNPATH, and with the source-built electron that nixpkgs defaults to, their store references went too, so the libraries dropped out of the closure entirely.

`packaging/nix/package.nix` now sets `dontPatchELF = true` to keep the RPATH nixpkgs intended, and a build-time tripwire fails the build if a future nixpkgs electron stops shipping libsecret there. `libsecret` is additionally declared on the wrapper's `LD_LIBRARY_PATH`, so the requirement is now stated as explicitly as in every other packaging format (`PKGBUILD.template`, the `.deb` and the `.rpm` all declared it; Nix was the only one that did not). The same RUNPATH entries also carried notifications, PipeWire and audio, which the fix restores alongside credential storage. Existing installs need one final sign-in.

## 2026-07-25

### Fix: KDE sessions without KWallet had to sign in again after every reboot

The launcher's Secret Service detection skipped KDE outright, assuming Chromium's `KDE -> kwallet` mapping always yields a working backend. It does not when KWallet is switched off (`kwalletrc` `Enabled=false`) or not installed: `safeStorage.isEncryptionAvailable()` returns false, the OAuth token never persists, and Plasma users who run gnome-keyring as their Secret Service were sent through the login flow on every boot. Checking the bus name is not sufficient either - `org.kde.kwalletd6` stays D-Bus activatable in that state and activation simply fails.

KDE is now only treated as keyring-native when `kwalletd` answers a real `org.kde.KWallet.wallets` call (bounded by a 5s D-Bus timeout, so a pending wallet-creation wizard cannot stall startup); otherwise it falls through to the existing `gnome-libsecret` fallback from [#191](https://github.com/patrickjaja/claude-desktop-bin/issues/191). Working KWallet setups, GNOME, and `CLAUDE_PASSWORD_STORE=auto` are unaffected.

## 2026-07-20

### Fix: Hardware Buddy (Nibblet BLE) in-app scan found no device on Linux

`fix_buddy_ble_linux` forced the Buddy flag (`2358734848`) at the `isFeatureEnabled` read site, which showed the UI but never fired the store-level `onFeatureChange` listener that arms the BLE transport - so `scanDevices` silently returned nothing. The flag is now forced at the store level instead, via a built-in Linux force in `add_growthbook_overrides` (merged before user overrides, so `"2358734848": false` still opts out); the standalone patch is removed. `bluez` added as a soft dependency (Arch optdepends, RPM/deb Suggests) since Web Bluetooth needs the daemon running.

### Fix: Hardware Buddy scan needed Web Bluetooth enabled on Linux (second half of the fix)

Arming the BLE transport (above) was necessary but not sufficient. The Buddy scan runs `navigator.bluetooth.requestDevice(...)` in the mainView renderer, and on Linux Chromium gates Web Bluetooth behind the `WebBluetooth` Blink feature at the process level - so `navigator.bluetooth` was undefined and the in-app scan found nothing even when the OS bluetooth scan saw the device (macOS/Windows have Web Bluetooth on by default). The launcher now passes `--enable-blink-features=WebBluetooth`, which enables it (a per-webContents `enableBlinkFeatures` webPreference does not - only the process-level switch works; verified on Linux). With both halves in place `navigator.bluetooth.requestDevice` runs and the scan can enumerate the Nibblet. Web Bluetooth on Linux is still marked experimental by Chromium.

## 2026-07-16

### Computer Use teach mode: display targeting and superseded-step fixes ([#200](https://github.com/patrickjaja/claude-desktop-bin/pull/200))

Contributed by [@mosi0815](https://github.com/mosi0815) (author of the bundled [kwin-portal-bridge](https://github.com/mosi0815/kwin-portal-bridge)) - the JS companion to the bridge 0.2.4 fixes released yesterday:

- Teach steps no longer restart the overlay twice: the redundant `teach-display` call before each step is gone, since `teach-step` retargets atomically and the bridge prefers the screen containing the step's anchor anyway.
- A teach step superseded by a newer one no longer resolves or stops the session prematurely - the newer call owns the pending step.
- The display fallback no longer guesses from the main window (it is hidden during teach mode, and on Wayland Electron then resolves to whatever screen happens to be active); it now follows the display the session overlay was last actually placed on.
- The Linux executor's `hostBundleId` is now `com.anthropic.claude`, matching the app-identity alignment.
- Build: tarball compression uses `pigz` when available (parallel gzip, noticeably faster builds).

### Release notes no longer show stale changelog history on automated releases ([#199](https://github.com/patrickjaja/claude-desktop-bin/issues/199))

Fully automated upstream bumps (like v1.21459.3) attached the newest CHANGELOG.md section to the GitHub release body even when that section described an earlier, manually handled release. The release workflow now checks whether CHANGELOG.md actually changed since the last release tag: unchanged means the release gets an accurate generic note ("automated upstream bump, patch set applied cleanly, no new changelog entries"), while manual releases keep embedding the new section, now prefixed with its CHANGELOG.md date so it can't be misread as release-specific.

## 2026-07-15

### Updated to Claude Desktop v1.21459.0

Routine upstream bump. Computer Use is still macOS/Windows-only upstream, so our Linux Computer Use support stays. One tool-description tweak re-fitted (`open_application` on Linux no longer tells the model to request allowlist access first, since our bridges reach every app). No new Linux-relevant changes upstream.

### App identity aligned to upstream: `com.anthropic.Claude`

All packages now ship the official build's app identity end to end. Previously the build pinned the bundle's `desktopName` back to `claude-desktop.desktop` and named every `.desktop` file, `StartupWMClass`, and systemd scope to match. The pin is removed: the bundle keeps upstream's `desktopName` (`com.anthropic.Claude.desktop`), every package (AUR, deb, rpm, AppImage, Nix) installs `com.anthropic.Claude.desktop` with `StartupWMClass=com.anthropic.Claude`, the launcher scope is `app-com.anthropic.Claude-PID.scope`, and the `claude://` handler registers on the new name. A build tripwire fails loud if upstream ever renames `desktopName` again.

The point of the reverse-DNS id: `xdg-desktop-portal` resolves an unsandboxed app from its systemd scope back to a `.desktop` file, which is what makes portal activation routing and KDE's persistent screen-share / Computer Use grants work. The single-segment `claude-desktop` id could not do that, and keeping it meant permanent naming drift from the official package.

One-time migration on upgrade:

- Pinned taskbar/dock shortcuts referencing the old `claude-desktop.desktop` orphan - re-pin once (deliberately no compat symlink: it would surface a duplicate app entry in launchers).
- Custom WM rules matching `claude-desktop` need updating to `com.anthropic.Claude`.
- KDE screen-share / Computer Use consent asks once more (portal grants are keyed to the app id), then persists - persistence is precisely what the reverse-DNS id fixes.
- Named profiles: per-profile `.desktop` files become `com.anthropic.Claude-<name>.desktop`; `--delete-profile` cleans up both old and new names. The window `app_id` itself is shared across profiles; distinct per-profile grouping needs a per-profile `desktopName` override (follow-up).
- Quick Entry keeps its own `claude-quick-entry` id. Launcher binary (`claude-desktop`), icon name, and userData (`~/.config/Claude`) are all unchanged - no re-login.

### kwin-portal-bridge 0.2.4: Computer Use screenshots fixed on KDE Plasma Wayland ([kwin-portal-bridge#1](https://github.com/mosi0815/kwin-portal-bridge/issues/1))

Two bridge bugs broke screenshots on KDE Plasma Wayland (reported on 6.7.2): the KWin helper script declared its DBus constants *after* the functions that close over them, which KWin's QJSEngine rejects ("Variable 'DBUS_DESTINATION' is used before its declaration") - so window-control scripts never ran; and un-activatable `plasmashell` overlay surfaces (OSD/notifications) in the pre-capture activation set aborted the whole preparation, cascading into "session daemon did not become ready in time". Window activation is now gated to activatable windows and best-effort, the constants precede the header, and a separate race (activation verified with a single immediate read of the active window) polls for the requested window instead. Bundled bridge is now 0.2.4 with regression tests for both fixes.

### `--diagnose`: new Computer Use section

`claude-desktop --diagnose` now prints the installed package version (which pins every bundled bit, bridges included), bundled-bridge presence, and - on KDE Wayland - the KWin version with the `>= 6.6` gate verdict plus a portal-free `windows` enumeration self-test through the kwin-portal-bridge, the exact KWin scripting path the 0.2.4 fixes repair. No consent dialog is opened and window titles are never included in the output. The README now also states the KDE Plasma 6.6 floor for the native KWin route explicitly.

### Removed 4 patches: we no longer keep "guard-only" patches

Dropped 4 patches (41 -> 37) that no longer modified the bundle and only asserted upstream's own behavior: the CLI-governor memory fix ([#128](https://github.com/patrickjaja/claude-desktop-bin/issues/128)), the `/etc/claude-desktop/managed-settings.json` reader (main + boot bundle), and the title-bar fix - all native in the official build. We keep only patches that modify the bundle.

### KDE Plasma Wayland no longer misrouted to the "exotic" XWayland fallback ([#194](https://github.com/patrickjaja/claude-desktop-bin/issues/194))

Computer Use on a KDE Plasma 6.6+ Wayland session could fall through to the "exotic - ydotool/x11-bridge" fallback (ending on XWayland) instead of the native `kwin-portal-bridge`. The mode gate in `cu_mode_preamble.js` keyed off `XDG_SESSION_DESKTOP === "KDE"` - an exact-match on a variable set by the display manager, whose value is not standardized (SDDM/GDM may report `plasma`, an absolute path, or nothing). The downstream DE detection in `cu_linux_executor.js` used the reliable `XDG_CURRENT_DESKTOP` (Plasma sets it to `KDE`), so the two disagreed: diagnostics printed `de=kde` while the bridge was never selected. The gate now keys off `XDG_CURRENT_DESKTOP` (case-insensitive substring) and accepts `WAYLAND_DISPLAY` as a Wayland signal, matching the downstream logic and the label the `kwin-portal-bridge` itself reads. The KWin `>= 6.6` version probe still guards the route, so a non-KWin or too-old session correctly falls back.

### Diagnostics surface the raw session env behind KDE routing

To make a future routing mismatch diagnosable without shell access, `--diagnose` now prints `XDG_SESSION_DESKTOP` next to `XDG_CURRENT_DESKTOP`, and the runtime `[claude-cu] diagnostics:` block adds a line with the raw `XDG_CURRENT_DESKTOP` / `XDG_SESSION_DESKTOP` / `XDG_SESSION_TYPE` values plus the resolved `kwin-mode`. A `de=kde` with `kwin-mode=false` now reads as a self-explaining signature in `claude-patches.log`.

### Quick Entry no longer restores a stale window app_id after first use

After Quick Entry is shown, `fix_quick_entry_app_id` resets `CHROME_DESKTOP` so later windows get the main app_id back. That reset target was a hardcoded `claude` literal, but upstream renamed the app identity (`desktopName`) to `com.anthropic.Claude` in v1.19367.0, so on Wayland compositors that create a separate toplevel after Quick Entry (GNOME, wlroots) those windows could inherit a stale, non-matching app_id - breaking taskbar/dock grouping and per-app window rules. The reset now reads `desktopName` from the app's own `package.json` at runtime (falling back to the literal only if that read fails), so it can't go stale on the next upstream rename. Verified non-breaking on KDE Plasma 6 Wayland (main window kept the then-pinned `claude-desktop`, Quick Entry `claude-quick-entry`; with the app-identity alignment above, the runtime read now resolves the main id to `com.anthropic.Claude`).

### Launcher: `CLAUDE_GPU_BACKEND=angle-gl` escape hatch

New opt-in launcher env var that renders via ANGLE's GL backend (`--use-gl=angle --use-angle=gl`) instead of the native Wayland/GBM path. Some GPU + kernel-driver combos (e.g. Intel `xe`) abort Electron's Ozone/Wayland GPU-process init ("GPU process isn't usable. Goodbye.") but work fine through ANGLE-GL, which keeps GPU acceleration - a milder fallback to try before `CLAUDE_DISABLE_GPU`.

## 2026-07-13

### Docs: how to reset a stuck Dispatch conversation

The Cowork/Dispatch troubleshooting section in the README now covers Dispatch sessions that stop responding: the conversation persists its state (including past errors) across restarts, so the fix is the **⋮** menu next to the Dispatch title -> **Delete conversation** (with screenshot).

### RPM fixed for RHEL 9: bundled CU bridges no longer poison the package's glibc requirement

The RPM had been uninstallable on RHEL 9 / Rocky 9 since the gnome/kwin CU bridges were bundled (2026-07-06): rpm's automatic ELF dependency scan harvested the bridges' deliberate glibc-2.39 symbols and turned them into package-level requirements, while RHEL 9 ships glibc 2.34 (`nothing provides libc.so.6(GLIBC_2.39)`). The bridges are supposed to be inert on RHEL 9 - their sessions (KDE 6.6+, GNOME on PipeWire >= 1.0.5) do not exist there and X11/wlroots Computer Use uses the static bridges. The spec now excludes the bundled tree from the automatic requires/provides generators and declares runtime deps by hand, mirroring the official .deb's Depends (and our own .deb, which never had the problem). Verified: the fixed rpm installs and boots on rockylinux:9 and fedora:40; it carries no glibc auto-requires and no longer leaks bundled sonames (libffmpeg.so, ...) as provides.

### CI: pipeline now boots the packages on Debian 12, RHEL 9 (Rocky) and a real Wayland session

The install-and-boot test matrix previously proxied whole distro families (ubuntu:22.04 for all deb targets, fedora:40 for all rpm targets) and ran every boot under Xvfb, i.e. X11 only. Three gates added, each prototyped locally against real containers before landing:

- **debian:12**: apt install of the .deb + structural asserts + 15s boot - real Debian coverage instead of the Ubuntu proxy.
- **rockylinux:9**: dnf install of the .rpm + boot - pins the actual RHEL 9 glibc-2.34 floor and permanently guards the requires-filter fix above.
- **Wayland boot** (ubuntu:24.04): a headless weston compositor plus `--ozone-platform=wayland` boots the installed package on a genuine Wayland display - the first automated coverage of the Wayland code path; catches ozone/wayland init regressions the Xvfb tests cannot see.

`smoke-test.sh` gained `SMOKE_WAYLAND=1` (boot on a caller-provided Wayland socket instead of Xvfb) and `SMOKE_TIMEOUT_SECONDS` (default 15), and now kills the whole process group so no orphaned Electron processes outlive the test.

### Layout refactor: packages now ship the official install tree verbatim - 4 repackaging patches removed

All packages (AUR, deb, rpm, AppImage, Nix) now install the official `.deb`'s `usr/lib/claude-desktop/` tree byte-identical except for the patched `resources/app.asar`, our four CU bridge binaries added to `resources/`, and the entrypoint binary renamed to `claude`. Electron auto-loads the exe-adjacent `resources/app.asar` (the official build's `OnlyLoadAppFromAsar` fuse permits nothing else), so the launcher no longer passes the asar on the command line and `process.resourcesPath` / `app.isPackaged` behave exactly as on the stock Anthropic `.deb`. Verified up front: the `EnableEmbeddedAsarIntegrityValidation` fuse is on but not enforced on Linux (a modified asar boots), and an instrumented boot of the verbatim tree confirmed correct `resourcesPath`, `isPackaged: true`, and clean argv.

This deletes the entire "repackaging fixes" patch group - patches that existed only to compensate for our previous split layout (`app.asar` + a `locales/` resource dir decoupled from the binary, asar passed via argv):

- `fix_locale_paths` - the blanket rewrite of every `process.resourcesPath` in the bundle is unnecessary when the asar sits at its upstream position. This also removes a standing hazard: every new upstream `resourcesPath` consumer was silently redirected (the class behind [#140](https://github.com/patrickjaja/claude-desktop-bin/issues/140)).
- `fix_0_node_host` - existed only to repair sidecar paths the blanket rewrite corrupted.
- `fix_asar_folder_drop` and `fix_asar_workspace_cwd` - the asar path no longer appears in argv, so it can no longer be treated as a dropped folder or workspace cwd ([#24](https://github.com/patrickjaja/claude-desktop-bin/issues/24); the [#191](https://github.com/patrickjaja/claude-desktop-bin/issues/191) sanitizer class is gone with it).

Other consequences: locale JSONs, ion-dist, virtiofsd, cowork-linux-helper and the smol images stay at their upstream `resources/` locations (the i18n mirror-into-asar step is gone); the CU bridges resolve via plain `process.resourcesPath`; `CLAUDE_APP_ASAR` is deprecated and ignored by the launcher (a warning explains why); the smoke test boots the finished tree directly. On NixOS, package.nix now merges the nixpkgs Electron dist and our `resources/` into one directory so the same exe-adjacent autoload applies (the bundled Electron still cannot run on NixOS). Per-profile installs already mirrored `resources/` as a sibling symlink of the per-profile binary, so profiles work unchanged. Remaining patch count: 41.

### README rewritten fact-based: every patch now states the upstream gap it closes

The Patches section was audited against all 45 patch sources and restructured into four groups - value-adds, Linux fixes (macOS/Windows gates + Linux environment quirks), repackaging fixes (needed only because we relocate `app.asar`), and regression guards (assert-only, previously unlisted). Each entry now explains why the patch exists on the official Linux build; historical narrative (MSIX-era references, retirement anecdotes) was removed. Also corrected stale claims: CI polls every 2 hours (not daily), the `.jsonc` flag template is CI-sync-checked (not regenerated per release), only the Computer Use and Buddy gates are forced directly, upstream gates Computer Use to macOS/Windows (not macOS-only), and the primary-monitor limitation now mentions `switch_display` retargeting.

### Simplification: 14 GrowthBook rollout forces retired - flags now follow Anthropic's rollout, with .jsonc opt-in

Since the `growthbookOverrides` config landed (2026-07-11), users can flip any store-read feature flag themselves in `~/.config/Claude/claude-desktop-bin.jsonc`. That made a whole class of our patches redundant: forces that merely bypassed Anthropic's server-side rollout for flags that have no platform gate. A full trace of every forced flag through the v1.20186.1 bundle confirmed all 14 of them read from the feature store (so the `.jsonc` override reaches them), none is gated on `process.platform`, and none is compensated elsewhere - so they now behave exactly as upstream ships them.

Removed: `fix_imagine_linux.nim` entirely (Imagine/Visualize MCP server, `3444158716` + `3516166472`), and 12 flag sub-patches from `enable_local_agent_mode.nim`: coworkKappa `123929380`, coworkArtifacts `2940196192`, chillingSlothPool `1992087837`, toolResultFormatting `2192324205`, deterministicSorting `2800354941`, pluginEnabledState `4274871493`, claudePreview `2976814254`, canLaunchCodeSession `2067027393`, canSaveSkill `3246569822`, suggestSkillsEnabled `245679952`, consolidateMemoryV2 `1824824999`, coworkOnboarding `2114777685`. All 14 are now listed (commented out, with descriptions) in the `.jsonc` template - if a feature you relied on disappears because Anthropic's rollout has it off for you, uncomment its line to get it back.

What stays: the platform-enablement core of `enable_local_agent_mode` (Code-tab/Cowork platform gates, capability merger, preference defaults, regression guards), the Computer Use gate (`2486083521` gets a Linux branch so a remote flag flip cannot disable CU), and the Buddy BLE Linux force (`2358734848`, which preserves the user's hardware toggle) - those cover features upstream gates by platform, which a flag override cannot express. For 3p/enterprise deployments nothing changes at all: upstream itself force-enables several of these flags in deployment mode.

### v1.20186.1: four patches re-fitted after the upstream bump ([#192](https://github.com/patrickjaja/claude-desktop-bin/issues/192))

Upstream released v1.20186.1 (full re-minify; the code-split main bundle grew from ~45 to 82 chunks) and the auto-release failed on four patches. All four were upstream refactors of our anchor sites, not upstreamed features - every patch stays active:

- `fix_computer_use_linux` (4 sub-patches): the CU lock field was renamed `holder` -> `exclusiveHolder` and `acquire()` restructured into an early-return shape; the screenshot intro-note seed re-anchored past a new takeover-approval flow in the tool wrapper; the `handleToolCall` isEnabled ternary arms became method calls (`n.isComputerUseEnabled()`). 36/36 sub-patches apply.
- `fix_builtin_mcp_open_url_handler`: the 82-chunk split introduced a second, unrelated module using `safeStorage.decryptString`, breaking the bundle-global "exactly one electron var" discovery. The scan is now scoped to the chunk containing the msal-cache-get injection site (still fails loud on any ambiguity).
- `fix_asar_folder_drop`: the second-instance argv loop gained a leading directory-collector block; folded into the pattern.
- `fix_imagine_linux`: the `hasImagine` flag read became a member call (`o.isFeatureEnabled("3444158716")`); the callee matcher now accepts dotted paths. The flag ID itself is unchanged.

The parallel audits confirmed a mechanical bump otherwise: the capability map is identical (41 keys), no new platform gates, no new native modules, no new PORTABLE Linux opportunities, Electron unchanged at 42.5.1. Notable upstream changes: a new "heavy work" utility process that computes Claude Code usage stats from `~/.claude/projects`, and agent-sdk 0.3.202 -> 0.3.205. GrowthBook delta: +`3602629573` (process kill-switch), -`1295378343` (CLI stream robustness) - the overrides template and docs catalog are updated; a new `launch` async feature override (flag `2976814254`) is already force-enabled by the existing Code/Cowork enablement patch. ion-dist grew 102 -> 128 MB from three new code-split chunks, no structural changes.

### Code tab fixed: Local sessions failed with "__cdb_sanitizeCwd is not defined" ([#191](https://github.com/patrickjaja/claude-desktop-bin/issues/191))

On the v1.19367.0 packages, every Code-tab Local session failed - as "Trust check couldn't be completed" when picking a folder, or "Something went wrong: __cdb_sanitizeCwd is not defined" when sending a message. Chat was unaffected.

Root cause was ours, a consequence of the code-split re-plumbing above: `fix_asar_workspace_cwd` injects a path-sanitizer helper at the top of the bundle and rewrites five LocalSessions/startCodeSession bridge call sites to use it. On the staged concatenation both live in one file, but after the split-back the injection point (the `index.js` loader stub) and the call sites (two `index.chunk-*.js` files) are separate CommonJS modules - the module-scoped `var` helper was invisible to the chunks, and every bridge call threw `ReferenceError` on its first statement. That is also why `main.log` stayed silent: `checkTrust` died before reaching its own log line. The helper is now defined on `globalThis`; the stub's top level runs before it requires any chunk, so the definition is guaranteed visible at every call site.

Why no gate caught it: the strict per-site match counts validate on the concatenation, where a single scope really does exist; `node --check` on each split file passes because an unresolved identifier is a runtime error, not a syntax error; and the smoke test does not start a Code session. `apply_patches.py` now closes the class at the split-back chokepoint: any injected `__cdb*` identifier referenced in more than one chunk part must be defined via `globalThis`, otherwise the build fails loud. The guard was verified in both directions - it rejects the broken v1.19367.0-4 bundle and passes the fixed one. An audit of all other injected identifiers found no second instance of the pattern (the remaining cross-chunk helpers were already `globalThis`-based).

### Launcher: sign-in now persists on Hyprland/sway/XFCE and other keyring-less-by-Chromium desktops ([#191](https://github.com/patrickjaja/claude-desktop-bin/issues/191))

Chromium picks its encryption backend from `XDG_CURRENT_DESKTOP`. On desktops it does not map to a keyring backend - all wlroots compositors (Hyprland, sway, river, niri), COSMIC, and also XFCE/LXQt, which it maps to `basic_text` by policy - `safeStorage.isEncryptionAvailable()` is false, OAuth tokens do not persist across launches, and the app tells the user to "install and unlock a system keyring" they may already be running.

The launcher now detects a Secret Service (`org.freedesktop.secrets`, owned or D-Bus-activatable) on the session bus and, on those desktops, adds `--password-store=gnome-libsecret` automatically (suggested and verified by the #191 reporter on Hyprland). Desktops Chromium already handles (GNOME family -> libsecret, KDE -> kwallet) are left untouched. Escape hatches: an explicit `--password-store=...` argument always wins, `CLAUDE_PASSWORD_STORE=<value>` forces a backend, and `CLAUDE_PASSWORD_STORE=auto` disables the detection. One-time side effect on machines that previously ran on `basic_text`: data encrypted under the old hardcoded key cannot be read after the switch, so the first launch may ask you to sign in again - after that, sign-in finally sticks.

## 2026-07-12

All three Computer Use fixes below were contributed by Craig ([@F1nny](https://github.com/F1nny)) in [#188](https://github.com/patrickjaja/claude-desktop-bin/pull/188), [#189](https://github.com/patrickjaja/claude-desktop-bin/pull/189), [#190](https://github.com/patrickjaja/claude-desktop-bin/pull/190) - thanks!

### Computer Use: action tools no longer reject on executor errors - return a normal tool error

The Computer Use handler wrapped its non-action tools (screenshot, zoom, open_application, …) in a top-level try/catch that turns a thrown executor error into a normal `{isError:true}` tool result, but the action-tool branch (left_click, type, scroll, drag, key, …) had no such guard. A throw from `ex.click`/`ex.type`/etc. propagated out of `handleToolCall` as a rejected promise instead of a tool error, so a transient backend failure (e.g. a missing bridge on an input action) surfaced as an unhandled error rather than a message the model could see and retry. The action-tool branch now has the same top-level guard, so both paths report executor failures consistently.

### Computer Use: bridge stdout parsed defensively (clear error instead of bare SyntaxError)

All four bridge invokers (`_x11Bridge`, `_bridge`, `_bridgeAsync` in the regular executor; `execBridgeJson` in the kwin executor) fed bridge stdout straight into `JSON.parse`. A bridge that crashed mid-write, printed a stray warning, or emitted anything but one JSON value surfaced as an anonymous `SyntaxError: Unexpected token` with no hint of which bridge misbehaved or what it printed. Parsing now goes through a guard that fails with the bridge name and a 300-char stdout preview, and the kwin executor also logs the preview to `claude-patches.log` via `__cdbDiag`.

### Computer Use: shell-string exec calls converted to argument arrays (ydotool path had a real injection vector)

The regular executor built shell command strings for ydotool, spectacle/convert, and app launching. On the ydotool tier (exotic Wayland sessions), model-supplied input reached the shell: `ydotool type -- "+JSON.stringify(text)` and `ydotool key <mapped>` - JSON.stringify quoting is not shell quoting, so typed text or an unmapped key name containing `$(...)` or backticks would be command-substituted by the shell. `setsid xdg-open <name>` / `setsid <resolved>` in `openApp` had the same exposure via model-supplied app names. All of these now go through argument arrays with no shell involved (new `_ydotool` and `_launchDetached` helpers): ydotool via `execFileSync`, and detached app launches via `spawn` with `detached:true` + `stdio:"ignore"` + `unref()`, which reproduces the old `>/dev/null 2>&1` fire-and-forget semantics exactly - `execFile` would have piped and buffered the app's output and killed a long-running app once it exceeded `maxBuffer`. The spectacle/convert screenshot tier was moved to `execFileSync` for consistency. `COWORK_SCREENSHOT_CMD` stays intentionally shell-evaluated (a user-supplied template from the user's own environment, pipes/redirects are part of its contract) and is now commented as such.

## 2026-07-11

### v1.19367.0: upstream code-split the main bundle - orchestrator now patches stub + chunks as one logical file

Upstream restructured the app: `.vite/build/index.js` went from a 15 MB monolith to a 773-byte loader stub, with the real main-process code in ~44 content-hashed `index.chunk-<hash>.js` siblings, and `index.pre.js` (now the `package.json` entry point) grew to 4.5 MB. Chunk hashes change every release, so no patch can target them by name. Every pattern-matching patch 0-matched and the auto-release failed (#187).

The fix is in the patch orchestrator, not in 40 regexes: `apply_patches.py` (and `validate-patches.sh`) now stage the stub plus all sibling chunks as one concatenated file with boundary markers, run every `index.js` patch against it, then split it back and write each file. Patches keep their `@patch-target: .../index.js` headers and their strict aggregate match counts work across the whole logical bundle exactly as on the old monolith; a corrupted boundary fails the build loudly, and each split file is `node --check`ed. This proved necessary beyond convenience: `fix_asar_workspace_cwd`'s five anchor sites now span two different chunks.

31 of 40 patches applied verbatim on the concatenation. Nine needed real fixes, almost all one shared root cause: the code-split minifier turned module-local identifiers into dotted cross-chunk member paths that `[\w$]+` cannot match - the main window is now `exports.mainWindow` (fix_window_bounds, fix_profile_window_title, fix_quick_entry_cli_toggle), loggers are `n.logger.info` (fix_asar_workspace_cwd), and flag reads are `p.isFeatureEnabled("...")` instead of `rt("...")` (fix_imagine_linux, fix_buddy_ble_linux, enable_local_agent_mode - the latter's standalone flag matchers would otherwise have produced dangling `l.!0` syntax errors). The remaining drifts were minifier hoisting (`var r;` before the folder-drop handler in fix_asar_folder_drop) and a renamed tray icon variable (fix_tray_icon_theme). SSH plugin/MCP forwarding remains unconditional upstream (regression guard re-anchored, satisfied).

Two latent pre-existing bugs were found and fixed along the way: `fix_quick_entry_cli_toggle`'s second-instance argv sub-patch reported "already applied" on pristine bundles because its idempotency probe matched a sibling sub-patch's own injected text (it now checks the real end-state and genuinely applies), and `fix_buddy_ble_linux` reported success on files containing no buddy code at all (absence now fails loud).

### v1.19367.0: desktopName pinned to claude-desktop.desktop (upstream renamed to com.anthropic.Claude.desktop)

Upstream renamed its `desktopName` to `com.anthropic.Claude.desktop`, matching the .desktop file the official .deb installs. Chromium derives the window's Wayland `app_id` / X11 `WM_CLASS` from that value, and every .desktop entry we ship (Arch/deb/rpm/AppImage/Nix, the launcher's per-profile entries, `StartupWMClass`, the `claude://` xdg-mime handler) is built around the `claude-desktop` identity - the window-to-icon matching fixed in #148 would have silently broken on Wayland. The tarball build now pins `desktopName` back to `claude-desktop.desktop` after extraction (the JS bundle references neither name, so the pin is safe) and fails loud if the key ever disappears.

### New: local feature-flag overrides via claude-desktop-bin.jsonc (shared with themes)

New patch `add_growthbook_overrides.nim`: Claude Desktop's GrowthBook flags are served by Anthropic with no local override layer (the fcache disk cache is encrypted), so the only way to flip a flag used to be a binary patch. Now every flag load (startup, the ~hourly refresh, account changes) runs through a hook that merges a `growthbookOverrides` map from the local config over the freshly loaded feature map - user overrides win over the server rollout, applied on a copy so the raw payload and its disk cache stay untouched. Uncommenting a line is all it takes; changes apply on the next refresh without a restart, and active overrides are logged to `claude-patches.log`. Booleans flip switches; numbers/strings/objects set value flags.

The config is the same file custom themes already use, now under a `.jsonc`-first scheme: `~/.config/Claude/claude-desktop-bin.jsonc` is the documented home going forward, and a legacy `claude-desktop-bin.json` keeps working - both files are JSONC-parsed and merged per key with `.jsonc` winning, themes maps merged per name. The theme reader was taught the same comment-tolerant dual-file parsing, so nothing breaks for existing theme configs and both features can live in one file. The auto-created template is a full catalog: all 110 GrowthBook flags observed being read from the feature store in v1.19367.0, each commented out with a description (from the baseline flag docs where catalogued), dangerous entries marked (hostLoopMode carries a DO-NOT-ENABLE warning), value flags and inverted/inert gates annotated. Flags our patches force at the call site are excluded from the list since they bypass the store. The same catalog also ships as a browsable file, [docs/claude-desktop-bin.jsonc](docs/claude-desktop-bin.jsonc), linked from the README; a CI guard (`scripts/check-jsonc-template-sync.sh`) fails the build if that file ever drifts from the template the app actually writes.

Deliberate scope: flags our patches force at the call site (the Code/Cowork/Computer Use enablement set) never consult the store, so this file cannot accidentally disable the Linux enablement; and server-side account capabilities remain out of reach by design. The immediate use case: anyone who wants tool search back after the ENABLE_TOOL_SEARCH change below can set `"1129419822": true` themselves.

### Local agent sessions: stop forcing ENABLE_TOOL_SEARCH (Patch 3f disabled)

`enable_local_agent_mode.nim` no longer forces GrowthBook flag `1129419822` (`ENABLE_TOOL_SEARCH='auto'` for local agent sessions); the flag now follows Anthropic's server-side rollout. Forcing it put a `ToolSearch` tool into every Cowork/Code session, but with a session inventory of ~79 tools nothing was ever deferred, so the tool had nothing to load - and its mere presence primed the model into a bogus "load tools first" detour (observed in a live session: `Skill({"skill":"ToolSearch"})` -> "Unknown skill" error, one wasted turn before recovering). All computer-use and MCP tools were always fully loaded; removing the force removes the confusion surface without losing anything.

### v1.19367.0: what else changed upstream

The bundle actually shrank 1.7 MB - the old build double-shipped agent-sdk (0.3.198 + 0.3.202), the new one ships only 0.3.202. Electron stays 42.5.1; the built-in MCP server set, the Cowork VM backend files, and the CU platform gates are unchanged. No newly darwin/win32-gated features exclude Linux; the new `file-index-worker` (fuzzy file scorer) and `coworkScheduledTaskProjects` capability are ungated and work on Linux natively. Three new GrowthBook flags (session-concurrency limits, device-tool artifact read gate, GPU crash-streak marker) - none patch-relevant; all 13 flags forced by `enable_local_agent_mode` are unchanged. ion-dist needed no patch changes (one new config key upstream: `inferenceFoundryAuthFlow` for Entra ID device-code vs browser sign-in). Eleven new IPC channels landed (LocalSessions remote-target trust/WSL/cwd handling, a DocumentFunnel bridge, `Extensions.isLocalExtensionInstallAllowed`), none removed. One structural caveat for future audits, now noted in the baseline docs: minified helper names differ per chunk (the flag reader is `rt()` in the big chunk but `isFeatureEnabled()` in smaller ones), so greps must cover all `index*.js` files.

## 2026-07-08

### Computer Use: GNOME Wayland froze on opening a Code session - portal consent dialog fired on plain window enumeration (#184)

Opening (or resuming) a Code session makes upstream warm it with a `listRunningApps` call. On GNOME Wayland our executor routed that through `gnome-portal-bridge` with a blanket "ensure the portal session first" before every bridge call, so a plain window enumeration popped GNOME's Remote Desktop consent dialog ("Un'app vuole condividere lo schermo") and the synchronous `session-start` (`execFileSync`, 30s timeout) froze the Electron main process while the dialog was pending - cancelling it led to GNOME's force-quit prompt. Downgrading to v1.18286.0-2 avoided it only because that release predates the bundled bridges; upstream 1.18286.2 itself is not at fault.

Two changes fix it: (1) the portal session is now ensured only for subcommands that actually go through the XDG RemoteDesktop/ScreenCast portal (pointer, key, type, capture); enumeration subcommands (`windows`, `frontmost-app`, `app-under-point`, `screens`) are plain GNOME Shell Introspect / Mutter D-Bus calls inside the bridge and never touch the portal - so opening a Code session no longer shows any dialog. (2) The session lifecycle driven by the CU lock hook (`__setLockHeld`) runs through async `execFile` instead of blocking `execFileSync` - the same non-blocking pattern the KDE/kwin executor already used - so even the legitimate consent dialog during real Computer Use can no longer freeze the UI. A synchronous session-start backstop remains only for a portal command issued without the lock hook having fired, where a consent dialog is expected. Verified with a stubbed-bridge harness: session warm-up performs `windows` only (no `session-start`); input commands still bring the session up first; enumeration calls also drop from the 30s portal timeout to the standard 15s bridge timeout.

## 2026-07-06

### Cowork: troubleshooting docs + Arch install hint (prompted by an Arch setup report)

An Arch user's Cowork setup note (assembled by an AI terminal agent) turned out to be mostly obsolete workarounds, so the audit produced documentation instead of code changes. The OVMF/virtiofsd symlinks it recommends are unnecessary since v1.17377.1 (`fix_cowork_firmware_paths_linux` already probes the distro-native paths); socat is not a Cowork dependency; and the `vhost_vsock` modprobe step is redundant on systemd distros - systemd pre-creates `/dev/vhost-vsock` as a static device node at boot and the kernel auto-loads the module the moment QEMU opens it (verified live on Arch; only non-systemd inits, containers, or kernels built without the module ever need a manual modprobe).

README gains a "Troubleshooting Cowork" section keyed on the popup wordings users actually see ("Download failed", "Virtualization isn't fully set up" / "Cowork requires QEMU", "requires the vhost_vsock kernel module"), leading with `claude-desktop --diagnose` and spelling out the per-distro package commands. The in-app popup keeps upstream's Debian-only `sudo apt install` wording on every distro - deliberately left unpatched (a cosmetic string is not worth another release-blocking patch anchor). The section also states that no firmware/virtiofsd symlinks or manual path configuration are needed - the probe already searches the distro-native locations.

The AUR package now prints the optional Cowork stack once on fresh installs (`sudo pacman -S --needed qemu-system-x86 edk2-ovmf virtiofsd` plus the `kvm` group step, aarch64-aware), since pacman does not install optdepends.

### Release pipeline fixed; gnome-portal-bridge floor corrected to glibc 2.39 / PipeWire 1.0.5+

The first release runs with the new bridges failed on three CI bugs, fixed in sequence: the static-linking verify step only accepted `ldd`'s non-PIE phrasing ("not a dynamic executable") and rejected our genuinely-static static-pie musl binaries (which print "statically linked"); the bridge builds did not pass `--locked`, leaving them exposed to dependency re-resolution; and a comment apostrophe inside a single-quoted `bash -c` block truncated the docker command, leaking build steps onto the bare runner.

The fourth failure was real: gnome-portal-bridge never compiled on the ubuntu:jammy build base, because its pipewire client library (`lamco-pipewire` 0.4.x) needs the `spa_video_info_raw` layout and stream-time APIs (`pw_stream_get_nsec`, `pw_stream_get_time_n`, extended `pw_time`) that only exist in PipeWire >= 1.0.5. Ubuntu 22.04 (PipeWire 0.3.48) and Debian 12 (0.3.65) cannot even load such a binary - the documented jammy floor was never achievable. Decision: build on ubuntu:noble like kwin-portal-bridge. gnome-portal-bridge now requires glibc 2.39 + PipeWire 1.0.5 (Ubuntu 24.04+, Fedora 40+, Debian 13+); GNOME Wayland on older distros falls back to X11/XWayland or `GNOME_PORTAL_BRIDGE_BIN`. Docs updated across README, CLAUDE.md, and computer-use-dependencies.md.

### Quick Entry: cursor + focus via bundled x11-bridge - xdotool and hyprland dropped from packaging

Quick Entry was the last consumer of `xdotool` (cursor position for monitor placement, window activation for focus) and the reason `hyprland` sat in the dependency lists. `fix_quick_entry_position.nim` now calls the bundled `x11-bridge` (`cursor-position`, `activate-window`) on X11/XWayland; on Hyprland it uses `hyprctl`, which ships with the compositor itself and needs no package. With that, `xdotool` and `hyprland` are gone from Arch optdepends, Debian/Ubuntu and Fedora/RHEL Suggests, and the Nix package inputs - on Nix this also stops `callPackage` from pulling the entire Hyprland compositor into the closure just for `hyprctl`. The remaining soft CU deps are only the residual tiers: `ydotool` (exotic Wayland compositors) and `imagemagick`+`spectacle` (KDE below Plasma 6.6).

### Diagnostics visible again: new claude-patches.log (official build discards console output)

The official `.deb` Electron build silently discards main-process `console.log`/`console.warn` - not to the terminal, not to `main.log`, the lines just vanish (the file descriptors are healthy; proven by writing into `/proc/<pid>/fd/1` directly while `console.log` in the same process produced nothing). All our patch diagnostics (`[claude-cu]`, `[quick-entry]`, `[CustomThemes]`, `[claude-profile-route]`, …) were therefore invisible since the pivot to the official `.deb`. They now go through an injected `__cdbDiag` sink that writes to `~/.config/Claude/logs/claude-patches.log` (profile/3p-aware, 2 MiB rotation) and to raw fd 2, which does reach a terminal launch. Docs updated accordingly - "run from a terminal and copy the output" no longer works for console-based lines.

### Bridge resolution simplified: fixed bundled path, like upstream's own binaries

The four CU bridges now resolve the same way upstream resolves its bundled binaries (e.g. `chrome-native-host`): the `*_BRIDGE_BIN` env override, else the fixed bundled `locales/` dir - one shared resolver instead of three copy-pasted candidate loops. The `$PATH` fallback is gone: bridges ship in the package, so a missing bridge is a packaging bug that should fail loud, not be masked by a stray system binary.

### Docs: one Computer Use entrypoint instead of per-distro sections

Since all four bridges are bundled, the near-identical "Computer Use - nothing to install" paragraphs in the Arch, Debian/Ubuntu, and Fedora/RHEL install sections were removed; the Installation intro now says it once and the `## Computer Use` section is the single entrypoint. The NixOS note was trimmed to Cowork plus a one-sentence caveat linking to a new `## NixOS` section in `docs/computer-use-dependencies.md`.

### CI: install host gcc for the static bridge container builds

The first real run of the new x11-bridge/wlroots-bridge build steps failed with `linker 'cc' not found`: cargo build scripts always compile for the host gnu triple and need a host `cc`, even though the musl targets themselves link via rust-lld. Both container steps now install `gcc` + `libc6-dev` (still no cross-gcc or musl-gcc).

### Computer Use: bundled wlroots-bridge + gnome-portal-bridge - every supported session is now first-party (no more ydotool/grim/gnome-screenshot)

Two new first-party bridges complete the Computer Use backend family, so every supported session type now ships a bundled binary and users install nothing:

- **wlroots-bridge** (github.com/patrickjaja/wlroots-bridge) serves Sway, Hyprland, and Niri via native Wayland protocols: virtual-pointer + virtual-keyboard for input, wlr-screencopy for screenshots, and foreign-toplevel for window listing and activation (activation verified working on all three compositors). Pure Rust, fully static (x86_64 + aarch64, runs on NixOS), daemonless, no permission dialogs. It replaces `ydotool`, `grim`, and the `hyprctl` / `swaymsg`+`jq` / `niri msg` window queries.
- **gnome-portal-bridge** (github.com/patrickjaja/gnome-bridge) serves GNOME Wayland via the XDG RemoteDesktop + ScreenCast portal with PipeWire capture. One system consent dialog per Computer Use session, scoped to the tool-use lock; on GNOME 46+ the grant persists via restore token and is never asked again. It replaces `ydotool` and the whole GNOME screenshot cascade (embedded python3+GStreamer portal script, `gnome-screenshot`+`convert`, `gdbus`), and adds best-effort window enumeration via GNOME Shell Introspect - a capability GNOME previously had none of. Floor: glibc 2.39 + PipeWire 1.0.5 (built on ubuntu:noble; see the pipeline-fix entry above), x86_64 + aarch64.

The third-party cascades for these sessions were removed from the executor, mirroring the earlier x11-bridge cutover: on wlroots and GNOME sessions the bridge is the path, with `COWORK_SCREENSHOT_CMD` as the only override and Electron `desktopCapturer` as the last-resort screenshot tier. `ydotool` remains only for exotic Wayland compositors (none of wlroots/GNOME/KDE), and `spectacle`+`convert` only for KDE without KWin 6.6+. Packaging was simplified accordingly: `grim`, `jq`, `gnome-screenshot`, `glib2`/`libglib2.0-bin` (gdbus), `python-gobject`/`python3-gi`, and `gst-plugin-pipewire`/`gstreamer1.0-pipewire` are gone from optdepends/Suggests across Arch, Debian/Ubuntu, Fedora/RHEL, and Nix; `ydotool`/`imagemagick` stay with residual-only descriptions. On NixOS the static bridges work as bundled; GNOME Wayland needs a natively built gnome-portal-bridge passed via `.override { gnome-portal-bridge = ...; }`.

CI builds both new bridges from their repos (cached by HEAD SHA, static assert for wlroots-bridge, glibc-2.39 floor check for gnome-portal-bridge) and bundles all four bridges into every package. Docs (README install sections, computer-use docs, support matrices) were rewritten for the new reality.

### Computer Use: new bundled x11-bridge is the first-party X11 backend (no more xdotool/scrot/etc.)

X11 / XWayland Computer Use is now served by a bundled first-party binary, `x11-bridge`, instead of the third-party tools. It handles input, screenshots, and window activation natively by talking to the X server directly, and it fully replaces `xdotool`, `scrot`, `imagemagick` (`import`), `wmctrl`, and the X11 use of `gnome-screenshot`. There is no third-party fallback on X11 anymore - the bridge is the path. It is a fully-static Rust binary (no C dependencies, no glibc floor), so it runs on every distro and every arch we ship (x86_64 and aarch64). X11 users now install nothing for Computer Use, mirroring how KDE Plasma Wayland already relies on the bundled `kwin-portal-bridge`. Wayland-native sessions are unchanged: `ydotool` plus `grim` / `gnome-screenshot` / portal + PipeWire remain required for wlroots (Sway/Hyprland/Niri) and GNOME. The bridge lives in its own repo (github.com/patrickjaja/x11-bridge) and CI builds both arches from source and bundles them into the tarball.

### Computer Use: v1.18286 handler realignment and Cowork gate fix

Several Computer Use fixes landed for the v1.18286 bundle:

- The `chicagoEnabled` gate that had disabled Computer Use inside Cowork sessions was corrected, so CU is available in Cowork again.
- The Linux CU handler was realigned to v1.18286's schema changes: the zoom region format, `computer_batch` image handling, coordinate scaling, and teach-mode anchor mapping.
- `open_application` now activates an already-open window (via the bridge) instead of only launching a new instance.
- `request_access` de-duplicates grants so repeated access requests no longer stack.

### Launcher: --1p / --3p deployment-mode selector (upstream removed --boot-1p-once)

The upstream one-shot flag `--boot-1p-once` (MSIX-era) is no longer read by the official `.deb` bundle - the only remaining user-side switch is the persisted `deploymentMode` key in `~/.config/Claude-3p/claude_desktop_config.json`. The launcher now offers `claude-desktop --1p` / `--3p` to write that key before launch (per-profile aware; persistent until switched back), and passing the removed `--boot-1p-once` exits with a pointer to the new flags. Root cause worth knowing: after deleting `managed-settings.json` the app can still boot 3P because the applied local-settings entry in `~/.config/Claude-3p/configLibrary/` (written by the in-app 3P Setup UI) also carries the inference provider - `docs/third-party-inference.md`'s gotchas section was rewritten to describe the real config-source chain and the exit paths.

### Computer Use: recognize Niri (issue #181)

The Linux executor's wlroots detection only checked `SWAYSOCK` and `HYPRLAND_INSTANCE_SIGNATURE`, so on Niri the `grim` screenshot path was never tried even with `grim` installed - Computer Use screenshots failed. `_isWlroots()` now also checks `NIRI_SOCKET` (Niri speaks the same wlr-screencopy protocol grim uses). The same gap existed in Wayland window discovery: `getFrontmostApp` and `listRunningApps` only had Hyprland/Sway backends; both gained a Niri backend via `niri msg --json focused-window` / `windows`. Startup diagnostics now list `niri` as a relevant tool on Niri sessions. Docs updated to include Niri in the Wayland session matrix.

## 2026-07-03

### Full 45-patch + distro-gap audit vs v1.18286.0: all patches valid, three hygiene fixes

A five-agent audit re-verified every patch 1:1 against a fresh v1.18286.0 extract (semantic match sites, upstreaming checks, guard validity) plus a four-surface Debian-bias sweep (hardcoded paths, Cowork VM probes, updater, desktop integration) against the Arch/Fedora/RHEL/NixOS/AppImage matrix. Result: no patch is obsolete or matching a wrong site; the bump was a pure re-minify; no new distro gaps introduced. Verified our own .deb postinst does not inherit upstream's dormant apt self-update repo. Two known latent items logged, not fixed (no user reports): MCPB signature verify hardcodes `-CApath /etc/ssl/certs` (only affects Fedora/RHEL minimal images without the compat symlink), and the missing-QEMU error hint says `sudo apt install` on every distro.

Hygiene fixes from the audit:

- **`fix_cross_device_rename`**: the "already patched" guard was unreachable - re-running the patch on patched output would double-wrap all 19 rename sites instead of no-opping. Added a lookahead that skips already-wrapped calls; verified twice-apply is now a clean no-op (marker count stays 19).
- **`fix_computer_use_linux`**: corrected a stale Patch 11 comment (Patch 2 adds "linux" to the CU platform set, so `dq()`'s `IRA.has()` is true on Linux; the stub path stays unreachable because Patch 6 dispatches before it).
- **`baseline/ION.md`**: CSS bundle count row updated to 27 (v1.18286.0); removed a stale "possibly new this bump" tag.

### Upstream bump v1.17377.2 -> v1.18286.0: three patches re-anchored after the auto-release failed

The 2-hourly version check dispatched an auto-release for v1.18286.0 and it failed (tracking issue #176). The bump is a full re-minify plus a few small refactors; three patches needed work:

- **`enable_local_agent_mode`**: GrowthBook flag `1496676413` (SSH remote MCP/plugin passthrough) was removed upstream - the feature went unconditional (`createSpawnFunction` lost the flag argument, `resolveSshControllerForMcp` returns the controller whenever an sshConfig exists). Patch 3n deleted (19/19 sub-patches), with a guard that fails the build if the flag ever reappears.
- **`fix_buddy_ble_linux`**: the Buddy flag gate gained a new `workspace.hardwareBuddyEnabled` setting in its chain (upstream's new Cowork "Hardware Buddy & Maker Devices" BLE feature). Re-anchored so only the GrowthBook half is forced - the user's hardwareBuddyEnabled toggle keeps working.
- **`fix_computer_use_linux`**: upstream re-shaped the CU enable gates - the old isEnabled/rj pair merged into a `wS()` (pref-respecting) / `bue()` (flag-gated, pref-ignoring) / `dq()` (stub-mode nudge) family, the `handleToolCall` body was extracted into `vgn()` with teach-mode telemetry, and the tool wrapper gained an abort timeout. Patches 5b/6/11/12 re-anchored: `wS` gets the Linux pref-respecting branch, `bue` delegates to the patched `wS` on Linux (so a remote flip of its gating flag can't switch CU back off), and `dq` stays untouched (false on Linux keeps the "enable in settings" nudge path off). CI only reported 2 of the 4 - Patch 6's abort-on-failure had masked the downstream 11/12 failures. 36/36 sub-patches apply; a live Computer Use smoke-test after install is recommended since the handler was restructured.

Audits came back clean: platform-gate counts byte-identical (darwin 78 / win32 128 / linux 12 - no new PORTABLE opportunities, no new Linux blockers), the Cowork VM capability probe is structurally unchanged, resources identical (no new binaries), IPC additions purely additive (Claude Code PR/CLI-status channels, CU remote-lock release, file-preview open-in-default-app), ion-dist patch applies unchanged, GrowthBook +8/-4 with nothing needing forcing. Official docs (code.claude.com/docs/en/desktop-linux) still list Computer Use as not available on Linux - our CU stack remains the only one. Baseline docs updated (CLAUDE_FEATURE_FLAGS.md renames `sM()`/`Yue`/`rt()` + history row, PLATFORM_GATE_BASELINE.md, ION.md).

@boommasterxd independently root-caused and fixed the same three patches in PR #179 (merged) - both analyses agreed on every root cause. Where the approaches differed, the stricter/pref-preserving variant won: his `resolveSshControllerForMcp` regression guard and the `\6` setTimeout backref were adopted; our ternary-anchored CU gate patches (which keep the `chicagoEnabled` user pref working for tool listing) and the toggle-respecting Buddy anchor were kept.

### NixOS Cowork "requires QEMU" while --diagnose passes: root-caused, diagnose false-positive fixed, env overrides added (#177)

On NixOS the in-app probe failed on **virtiofsd** while `claude-desktop --diagnose` claimed the capability probe "SHOULD pass". Two distinct bugs:

- **`--diagnose` false positive**: the launcher listed the bundled `resources/locales/virtiofsd` as an unconditional candidate, but the app only uses the bundled copy on Ubuntu 22.x (`/etc/os-release` gate) - on every other distro a missing system virtiofsd means `virtiofsdPath=null` and the "Cowork requires QEMU ... virtiofsd" message. The diagnose replica now mirrors the Ubuntu-22 gate and prints an actionable NOT-FOUND hint instead.
- **No way to point the probe anywhere on NixOS**: the probe's candidate lists are fixed `/usr/...` paths that NixOS never populates. `fix_cowork_firmware_paths_linux` now prepends two env-var overrides to the probe arrays (conditional spreads, no-ops when unset): `CLAUDE_VIRTIOFSD_PATH` and `CLAUDE_OVMF_CODE_PATH` (CODE image; the VARS sibling is derived by name next to it). Injected into both the x86_64 OVMF and arm64 AAVMF arms (3 sub-patches, strict).

The Nix package now resolves `virtiofsd` and `OVMF` from nixpkgs automatically (like `qemu`) and wires them via those env vars - Cowork on NixOS needs no tmpfiles symlink hacks from this release on. README and package.nix notes corrected: they previously claimed "virtiofsd is bundled" and omitted the system-virtiofsd requirement entirely; the Cowork setup section now documents it for all non-Ubuntu-22 distros, plus the new env overrides.

Independently root-caused and fixed in parallel by @boommasterxd (PRs #178 and #179, merged) - both analyses agreed on the Ubuntu-22-gate root cause and the diagnose bug. Merged from his PRs on top of the above: the `/run/current-system/sw/bin/virtiofsd` probe candidate (covers NixOS installs that bypass our Nix wrapper, e.g. AppImage, via `pkgs.virtiofsd` in `environment.systemPackages`), the `--diagnose` hint line when the bundled virtiofsd exists but is correctly ignored, and the stronger `enable_local_agent_mode` Patch 3n regression guard (asserts `resolveSshControllerForMcp` stays unconditional instead of only checking the removed flag ID is absent).

## 2026-07-02

### M365 local connector: OAuth browser now opens reliably on KDE (and everywhere else) (#139)

The built-in Microsoft 365 connector's sign-in browser failed to open on KDE even after the env-allowlist fix: with `XDG_CURRENT_DESKTOP=KDE` but no `KDE_SESSION_VERSION`, `xdg-open` falls into its KDE3-era `kfmclient exec` fallback, which exits 0 without opening anything - a silent no-op that ends in `LocalAuthSignInCooldownError` after the 300s sign-in ceiling. Fixed twice over:

- **`fix_builtin_mcp_browser_env`**: `KDE_SESSION_VERSION` added to the forwarded vars, so `xdg-open` uses `kde-open5`/`kde-open` (kde-cli-tools, present on every Plasma install) and real failures exit loud instead of lying.
- **New patch pair `fix_office365_mcp_open_url` + `fix_builtin_mcp_open_url_handler`**: the connector's browser-open is delegated to the Electron main process. The MCP child posts `{type:"open-url", url}` over its existing `parentPort` channel and the host's message handler routes it to `shell.openExternal` (https-only) - the exact mechanism remote OAuth connectors (Atlassian) already use, which is why those worked on KDE all along. Immune to every `xdg-open` quirk; the in-child spawn remains as fallback for standalone (non-utilityProcess) runs.

Also re-verified empirically (remove patch -> browser dead, restore -> works) that upstream v1.17377.2 still strips `DISPLAY` from the MCP host env, so the allowlist patch stays load-bearing; the "official build works on GNOME" report in the issue traces to a cached token, not a working browser launch. Upstream cannot open a sign-in browser for this connector on any Linux DE.

### Packaging hygiene: complete dependency declarations + license file shipped in every package

Prompted by a community PKGBUILD comparison (thanks marcelvdh), audited our dependency declarations against the actual ELF linkage of every binary we ship (`objdump -p | grep NEEDED` on the Electron main binary, crashpad handler, bundled virtiofsd, and node-pty's `pty.node`) plus the official `.deb`'s control file:

- **AUR:** `depends` grown from 3 packages (`alsa-lib gtk3 nss`) to the full grounded list of 31. Notable additions most Electron PKGBUILDs miss: `libcap-ng` + `libseccomp` (linked by the bundled virtiofsd the official `.deb` ships), `libsecret` (dlopened by Chromium's keyring credential storage, invisible to linkage scans), `systemd-libs` (libudev), and `gcc-libs` (libstdc++ for `pty.node`). New optdepends: `gnome-keyring` and `xdg-desktop-portal-gtk`. Also added `!emptydirs`.
- **Our .deb:** `Depends`/`Recommends` now fully mirror the official control - added the trash-handling alternation (`kde-cli-tools | ... | gvfs`), the portal backend alternation (`xdg-desktop-portal-gtk | -gnome | -kde`), and `gnome-keyring | kwalletd6 | kwalletd5`.
- **RPM:** added `libsecret`, `xdg-utils`, `xdg-desktop-portal` (rpm's auto-requires scan catches linked sonames but not dlopen), plus `Suggests: gnome-keyring`.
- **License file:** no package shipped one. The tarball now carries the official `.deb`'s `usr/share/doc/claude-desktop/copyright` at its root, and every packager installs it: AUR to `/usr/share/licenses/claude-desktop-bin/LICENSE`, deb to `usr/share/doc/claude-desktop-bin/copyright` (Debian policy), RPM via `%license`, AppImage into the AppDir, Nix to `$out/share/licenses/` (guarded - the flake may pin an older tarball without the file).
- **Deleted dead `packaging/debian/control`** - the shipped `.deb`'s control file is generated by a heredoc in `packaging/debian/build-deb.sh`; the standalone file was an unused leftover that invited editing the wrong place.
- **Clarified why the official `.deb` bundles its own `virtiofsd`** (and corrected a wrong comment in `fix_cowork_firmware_paths_linux.nim` that claimed a general bundled fallback): the capability probe uses the bundled `resources/virtiofsd` **only on Ubuntu 22.x** (`os-release` check - jammy's apt has no standalone Rust virtiofsd); on every other distro a system virtiofsd is required or Cowork reports "tools missing". Our `virtiofsd` optdepends (Arch, found via our added `/usr/lib/virtiofsd` probe path) and Recommends (deb/rpm) are therefore load-bearing and stay.

### Upstream version bumps now release fully automatically; manual update flow becomes the failure path

Consequence of the `.deb` pivot: upstream maintains 1p Linux support and the patch strictness rules make the pipeline itself the arbiter (every sub-patch applies or the build fails loud), so the human-in-the-loop on the green path was removed. `version-check.yml` now dispatches `build-and-release.yml` in **release mode** on a new version (previously auto-PR mode, which needed a human merge plus a second manual dispatch). Green run → packages published, AUR pushed, README versions + Nix hash + `.upstream-version` committed, and the tracking issue closed automatically (new `close-version-issue` job). Red run → a new `notify-version-issue-failure` job comments on the tracking issue with the failed-run link; that comment is the signal to run `/update <version>`, where the first question per failing patch is now explicit: pattern moved (fix the regex) vs feature natively implemented upstream (remove the patch or convert to a regression guard). The `auto_pr` mode stays available as a manual conservative alternative. Docs realigned (CLAUDE.md Update Workflow + `.upstream-version` row, update-prompt.md, UPDATE-PROMPT-CC-INPUT-MANUAL.md, the `/update` skill, and the new-version issue template - which also lost its stale `claude-cowork-service` clone instructions). Known limit stated in the docs: a green build proves patches applied, not runtime correctness (#173 was remote-side); the guard is strict counts + positive assertions + smoke test, plus a spot-check after notable bumps.

### Full patch sweep vs the official .deb: 43 of 44 patches earn their keep; 1 removed, 2 cleaned up

A 5-agent review of every patch against a fresh unpatched v1.17377.1 bundle (lens: "which patches still assume the old MSIX/Windows build?") confirmed the pivot cleanup is essentially complete. Outcomes:

- **`fix_locale_paths_pre` removed.** The bootstrap bundle (`index.pre.js`) has zero `process.resourcesPath` references, so the patch was a byte-identical no-op - deleted under the same delete-pure-no-op-guards policy as yesterday's removals. If upstream ever moves locale resolution into the bootstrap, it needs a new dedicated `@patch-target` patch (noted in `fix_locale_paths`).
- **`fix_process_argv_renderer` simplified.** Dropped two dead fallback anchors (one matched a phantom `.platform="win32"` spoof pattern that no longer exists anywhere); the primary `exposeInMainWorld` anchor is the only live path and still applies cleanly.
- **`fix_tray_icon_theme` header rewritten.** The comment described the pre-v1.13576 win32-only ternary; it now documents the actual native Linux switch (`ere()==="gnome"||shouldUseDarkColors` picking `TrayIconLinux*.png`) and why we deliberately override that heuristic (Linux trays are dark regardless of theme). Code unchanged.
- Everything else verified KEEP: upstream v1.17377.1 still ships zero Linux Computer-Use backends, still gates browser tools / file dialogs / Visualize behind darwin/win32, and the profile/Quick Entry/theme features remain entirely ours. Two agent claims that patches were "fully upstreamed" (`fix_cross_device_rename`, `fix_utility_process_kill`) were refuted by running the patch binaries against the fresh bundle - both still mutate (19 and 1 sites) and stay.
- A follow-up sweep of the build infrastructure (scripts, CI, launcher) found the pivot equally clean - only ~40 lines of dead weight removed: the disabled `cowork-vm-service` socket-cleanup block in the launcher and the matching noise filter in `smoke-test.sh` (both referenced the removed Go daemon), two stale MSIX-era comments, and CLAUDE.md's link to `validate_and_fix_claude-setup-x64.md` (an MSIX-era scratch file that was never tracked in git). Docs refreshed to match today's patch changes: README rows for `enable_local_agent_mode` and `fix_tray_icon_theme`, and the "What We Patch on Linux" section of `CLAUDE_FEATURE_FLAGS.md` (7-key merger override, Patch 1b as regression guard, removed-spoofs note).
- The ~15 GrowthBook force-flips in `enable_local_agent_mode` were considered for removal now that the app reports `linux` honestly - and ruled out with live evidence. The feature payload a real session fetches from `/api/desktop/features` (disk cache `~/.config/Claude/fcache`, gzip after an 8-byte `CLF` header) contains all 200 features as `null` with zero rules, and the post-fix fetch logged `0 changed` versus the spoofed-era cache - so honest platform reporting unlocked nothing server-side. Without the force-flips every gated lookup returns null and the features (Code session launch, tool search, skills, Visualize, plugin state, ...) switch off. They stay.

### Removed the MSIX-era platform spoofs - fixes Cowork showing "not supported on Windows" on Linux (#173)

`enable_local_agent_mode` no longer spoofs the platform anywhere: sub-patches 5 (HTTP header `anthropic-client-os-platform: darwin`), 5b (Macintosh `User-Agent`), 6 (`getSystemInfo` IPC returning `win32`), and 8 (`navigator.platform = "Win32"` + Windows `userAgentFallback` injected into every renderer window) were deleted. They date from the repackaged-Windows-build era, when claude.ai had to be tricked into enabling Cowork on Linux. Against the official Linux `.deb` - which reports `linux` natively and is supported by claude.ai - they backfired: the renderer's client-side platform check saw Windows and its Cowork gate replied "Cowork is not currently supported on Windows" (the message is remote claude.ai code, so it appeared without any desktop release). The renderer now sees the real platform. Two positive guards replace the spoofs: the header builder must send the raw `.platform` read, and the old navigator-spoof marker must be absent from the output (catches stale pre-patched inputs).

### README: documented Arch Linux ARM's missing `edk2-aarch64` package (#170)

Arch Linux ARM (and derivatives like EndeavourOS ARM, Manjaro ARM) doesn't carry `edk2-aarch64` in its repos, even though the package is `arch=any` upstream on archlinux.org - so `pacman -S edk2-aarch64` fails with `target not found` on native aarch64 hosts (e.g. Raspberry Pi 5), even after a full `-Syu`. Since the package is architecture-independent, the workaround is to grab it directly from an x86_64 Arch mirror and install it locally with `pacman -U`. Added this note (with the manual-install command) to both Arch Cowork-deps sections in the README.

### Removed two no-op regression guards (`fix_disable_autoupdate`, `fix_terminal_shell_linux`)

Both patches had become pure no-ops - they mutated nothing and only asserted upstreamed behavior - so they were deleted rather than kept as empty guards. `fix_disable_autoupdate` used to inject a Linux short-circuit into the Squirrel `isInstalled` check; the official `.deb` now bails out of the update manager unless `forceInstalled` (false on our repackaged app), so auto-update is already off. `fix_terminal_shell_linux` used to rewrite a hardcoded `powershell.exe` default into a `$SHELL → /bin/bash → /bin/sh` ternary; the official `.deb` ships a proper POSIX shell resolver and the `powershell.exe` default is gone. Verified against a fresh unpatched v1.17377.1 bundle: both ran to exit 0 with zero byte changes. `PLATFORM_GATE_BASELINE.md` updated.

### Removed `fix_claude_code` (Claude Code binary resolution is upstream-native on Linux)

The `fix_claude_code` patch was deleted after verifying against a fresh unpatched v1.17377.1 bundle that the official `.deb` resolves and downloads the Claude Code CLI natively on Linux. Its two mutating sub-patches did more harm than good: `getBinaryPathIfReady()`/`getStatus()` searched `/usr/bin/claude`, `~/.local/bin/claude`, `/usr/local/bin/claude`, then `which claude`, and preferred that over the app's own managed binary - bypassing `requiredVersion` + checksum verification. Anyone with a stale or wrong-major-version `claude` on `PATH` (e.g. a global npm install) got it silently substituted, a source of bug reports rather than a fix.

None of it is needed anymore: `getHostPlatform()` returns `linux-x64`/`linux-arm64` natively, the manifest carries a checksum-verified `linux-x64` entry, and `prepare() -> prepareForTarget() -> binaryExistsForTarget() -> downloadBinaryForTarget()` fetches and verifies the CLI matching `requiredVersion` with no darwin/win32 gating. Users who genuinely want to pin their own binary use the sanctioned opt-in `CLAUDE_CODE_LOCAL_BINARY=/path/to/claude` (routed through upstream's `initLocalBinary()`). The third sub-patch was already just a no-op regression guard asserting the native `getHostPlatform()` Linux branch, so the whole patch was removed rather than kept as an empty guard. README (patch table, per-distro setup notes, Cowork section), `PLATFORM_GATE_BASELINE.md`, and the AUR `optdepends` note updated to drop the "Claude Code CLI required" claim. (Contributor-reported.)

### Cowork VM deps recommended (matching upstream); README slimmed (3P, env-vars, Computer-Use deps moved to docs; optional deps inlined per distro)

- **QEMU + UEFI firmware + virtiofsd declared as recommended deps, mirroring Anthropic's official `.deb`.** The official Claude Desktop `.deb` lists `qemu-system-x86, ovmf, virtiofsd` in `Recommends:` (verified by extracting v1.17377), and its docs mention no KVM/QEMU prerequisite at all. We match that: `apt`/`dnf` pull the Cowork VM deps by default (so Cowork works out of the box) but they stay soft - never blocking install on minimal/headless/KVM-less or immutable hosts, and no forced ~400 MB of QEMU on Chat/Code-only installs. Package names are architecture- and distro-specific: Arch `qemu-system-x86` + `edk2-ovmf` (x86_64) / `qemu-system-aarch64` + `edk2-aarch64` (aarch64) as `optdepends`; Fedora `qemu-system-x86` / `qemu-system-aarch64` (RHEL uses `qemu-kvm`, gated with `%if 0%{?rhel}`) + `edk2-ovmf` / `edk2-aarch64` as `Recommends`; deb `qemu-system-x86` + `ovmf` (amd64) / `qemu-system-arm` + `qemu-efi-aarch64` (arm64) as `Recommends`. Corrected two wrong names caught in review: Arch's `qemu-base` carries no emulator binary (and is x86_64-only), and `qemu-system-x86`/`-aarch64` don't exist on RHEL (it uses `qemu-kvm`). Using Cowork still needs the `kvm` group and the Claude Code CLI - a package can't do either. Computer Use tools stay optional; AppImage/Nix can't auto-install system packages, so they keep the manual instructions.
- **README Installation section reworked for a quicker start** - each distro subsection (Arch/Debian/Fedora/Nix/AppImage/source) now carries its own "Optional deps" note with the distro-correct Cowork + Computer Use commands, right under the install command. The notes are accurate per package manager: apt `Recommends` / dnf weak deps pull the VM deps in by default, but pacman does **not** auto-install `optdepends` (explicit command given), and AppImage/Nix can't auto-install at all. The two universal setup steps (kvm group + Claude Code CLI) are stated once up top.
- **`Third-Party / Enterprise Inference` trimmed to a teaser + link.** The full content already lived in [`docs/third-party-inference.md`](docs/third-party-inference.md); the README now points there instead of duplicating it.
- **`Environment Variables` moved to [`docs/environment-variables.md`](docs/environment-variables.md).** The README keeps the four most-reached-for vars inline and links out for the full table.
- **`Computer Use dependencies` section removed; deps inlined per distro + reference moved to [`docs/computer-use-dependencies.md`](docs/computer-use-dependencies.md).** Each Installation subsection now lists the Computer Use packages for that distro (session-broken-out) alongside the Cowork deps; the new doc holds the full matrix, the KDE/GNOME portal behavior notes, `COWORK_SCREENSHOT_CMD`, and the `ydotool` v1.0+ setup (incl. the Ubuntu/Debian build script).
- **`Computer Use` feature section trimmed to a teaser + link → [`docs/computer-use.md`](docs/computer-use.md).** The README keeps a short USP paragraph; the new doc holds "how it works on Linux," the notes (primary-monitor, app discovery, teach overlay), and the tool-reference link. The `#computer-use` anchor is preserved so existing cross-links still resolve.
- **Fixed `ydotool` scope in the install notes:** it's needed on Sway/Hyprland/GNOME Wayland; KDE Plasma Wayland needs none (the bundled `kwin-portal-bridge` handles input). Each distro's Computer Use deps became a per-session copyable command block.

### Removed `fix_dispatch_linux` (Dispatch is upstream-native on Linux)

Dispatch (phone->desktop task orchestration) now works on the official Linux `.deb` with no patch - live-tested by sending a task from phone to desktop and receiving the rendered response on v1.17377.1. Over several releases upstream shipped everything the patch used to force: the sessions-bridge inits on Linux, the mobile remote-session-control path runs, the platform label returns "Linux", and the terminal MCP server's old `pj` (darwin||win32) gate was dropped entirely. The patch was deleted; docs (README patch table, `PLATFORM_GATE_BASELINE.md`, `CLAUDE_FEATURE_FLAGS.md`, `CLAUDE_BUILT_IN_MCP.md`) updated to note the upstreamed behavior.

Also re-audited the remaining 47 patches against a fresh unpatched v1.17377 bundle. Every other patch either still mutates the bundle (the bug/gate it fixes is still present) or is already a regression guard - so no further patches were redundant. Dispatch was the only one.

### Pivot: repackage the official Claude Desktop Linux `.deb`

Anthropic shipped an official Claude Desktop Linux beta ([docs](https://code.claude.com/docs/en/desktop-linux)). This project now repackages that official `.deb` instead of the Windows MSIX, and the sibling `claude-cowork-service` daemon is deprecated.

- **New ingest pipeline.** The build downloads the official `.deb` from the apt repo (`https://downloads.claude.ai/claude-desktop/apt`), verifies GPG + SHA256, extracts and patches its `app.asar`, and repackages for Arch/Fedora/RHEL/Nix/AppImage plus our own Debian/Ubuntu `.deb`. `version-check.yml` now polls the apt Packages index.
- **Dropped the Electron pin and node-pty rebuild.** The official `.deb` bundles Electron 42.5.1 and pre-built `node-pty` for x86_64 and arm64. Deleted `.electron-version`, `.electron-shasums`, and the `resolve-electron-version.sh` / `update-electron-shasums.sh` / `verify-electron.sh` / `rebuild-pty-for-arch.sh` scripts.
- **Cowork now runs on the official native VM backend.** The `.deb` bundles cowork-linux-helper + virtiofsd + smol-bin + QEMU/OVMF (requires `/dev/kvm`), so the `claude-cowork-service` Go daemon is no longer needed or installed. The 7-patch "cowork-wiring" cluster (`fix_cowork_linux`, `fix_cowork_first_bash`, `fix_cowork_spaces`, `fix_cowork_error_message`, `fix_cowork_download_status_linux`, `fix_cowork_sandbox_refs`, `fix_vm_session_handlers`) was removed; what remained became regression guards asserting the upstreamed native behavior.
- **Dropped the obsolete `@ant/claude-native` stub (`patches/claude-native.js`), which fixed "Download failed".** The MSIX-era stub overwrote upstream's real Linux NAPI binding and lacked `connectUnixSocketSameUid`, so the VM capability probe returned `virtualization_entitlement_missing`. The official `.deb` ships a real Linux binding; removing the stub lets it through and Cowork starts.
- **New patch `fix_cowork_firmware_paths_linux`.** On non-Debian distros the VM probe only searched the Debian OVMF paths, so `firmwarePath` was null and Cowork stayed unsupported. The patch adds the Fedora/RHEL and Arch UEFI firmware paths (only those whose `OVMF_CODE`→`OVMF_VARS` derivation yields a real VARS file) plus Arch's `/usr/lib/virtiofsd`. openSUSE and generic-qemu symlinks are a known gap.
- **Launcher guarantees a usable `$PATH`.** Menu launches gave `systemd --user --scope` an empty `PATH`, so the backend's `qemu-system-x86_64` lookup found nothing and reported "VM not supported". The launcher now injects the standard system bindirs via `systemd-run --setenv`.
- **Cowork runtime dependencies declared** (QEMU + OVMF/AAVMF firmware + virtiofsd; not bundled). Cowork needs them plus `/dev/kvm` and `kvm`-group membership. Kept soft (recommended, matching the official `.deb`) - see the "Cowork VM deps recommended (matching upstream)" entry above for the final per-arch/-distro package names.
- **Full patch re-audit vs the official `.deb`.** Three cleanups: `enable_local_agent_mode` no longer force-marks the Cowork VM features (`yukonSilver`/`yukonSilverGems`/`coworkKappa`/`coworkArtifacts`) as supported, so support reflects the real native probe; `fix_sensitive_dirs_linux` tightened its anchor to stop an over-application into an unrelated array; `fix_claude_code`'s `getHostPlatform()` sub-patch became a regression guard (upstream now returns `linux-x64`/`linux-arm64` natively).
- **glibc floor raised to 2.34** (RHEL 9 / Ubuntu 22.04). Debian 11 (bullseye) is no longer supported.
- **Retained Linux value-adds:** Computer Use (our exclusive feature, absent from the official beta), custom themes, multi-profile instances, and Quick Entry.
- **Doc fix:** the managed config path is `/etc/claude-desktop/managed-settings.json` (read natively; top-level key still `managedMcpServers`), not the old `enterprise.json`. Updated README, CLAUDE.md, and the `/3p` reference.
- **`.upstream-version` bumped to 1.17377.0.**

## 2026-06-30

### Upstream bump v1.15962.1 -> v1.17282.0 (7 patches fixed; all apply)

Full re-minify release, routine for Linux: no new platform gate locks out a Linux feature, no new native modules, no new built-in MCP servers. Seven patches needed rebasing.

- **Native Linux Cowork VM bundle.** The VM-bundle config grew a `unix` key (real `rootfs.img`) alongside `win32` (vhdx), routed through a platform→key mapper (`linux`→`unix`). `fix_cowork_linux` Patch C2 became a regression guard asserting that mapping still exists. (KVM daemon users had to update `claude-cowork-service` to boot `rootfs.img`; native-backend and non-Cowork users unaffected.)
- **`enable_local_agent_mode`:** the removed-upstream `markTaskComplete` GrowthBook flag sub-patch was deleted; the HTTP-header platform spoof was re-anchored on the `"anthropic-client-os-platform"` header string after upstream inlined it as an array literal.
- **`fix_cowork_first_bash` + `fix_cowork_linux` Patch H:** the events-socket connect routine was split into a thin delegating wrapper; both patches gained the new shape.
- **`fix_native_frame`:** widened the `setTitleBarOverlay` anchor to tolerate a new memoization guard.
- **`fix_tray_dbus` + `fix_tray_icon_theme`:** rewritten for the restructured tray destroy expression; the icon switch now uses upstream's newly-shipped `TrayIconLinux*.png` assets.
- **`fix_enterprise_config_linux_pre`:** fixed a `$`-escaping bug when the captured reader fn name (`o$`) was embedded raw into a regex.
- **Baselines re-validated:** registry `QR()`→`xR()`, merger→`X0A`, reader `it()`→`et()`; ion-dist unchanged. New upstream features (DeviceRegistry, DocumentFunnel, Launch preview, PR-review suite, Epitaxy) touch no platform/spawn/native code and need no patch.

## 2026-06-29

### Fix: Fedora package name `gstreamer1-plugin-pipewire` -> `pipewire-gstreamer` (#161)

- **The Fedora/RHEL GNOME-Wayland install command referenced a non-existent package.** `gstreamer1-plugin-pipewire` does not exist in Fedora's repos, so `dnf install` failed with `No match for argument: gstreamer1-plugin-pipewire` ([#161](https://github.com/patrickjaja/claude-desktop-bin/issues/161), reproduced on Fedora 44 Workstation, thanks to the reporter). Fedora ships the PipeWire GStreamer integration as `pipewire-gstreamer` (verified against `mdapi.fedoraproject.org`: present on f43/f44, and it `Provides: gstreamer1(element-pipewiresink)`; the old name returns 400 on every release). This package is a genuine dependency, not boilerplate: the GNOME-Wayland screenshot path in `js/cu_linux_executor.js` runs a GStreamer `pipewiresrc ! videoconvert ! pngenc ! filesink` pipeline, so `pipewiresrc` (from the PipeWire GStreamer plugin) is required for the preferred portal+pipewire screenshot method (it degrades gracefully to `gnome-screenshot` -> `gdbus` -> Electron `desktopCapturer` if absent, which is why it's a `Suggests`/optdepend). Swapped the name in both the README install line and the `Suggests:` in `packaging/rpm/claude-desktop-bin.spec`. Kept `gnome-screenshot` in the README command (valid screenshot fallback).
- **The shipped `.deb` was missing the GNOME-Wayland screenshot deps entirely.** `packaging/debian/build-deb.sh` generates its `control` inline (it does not consume the `packaging/debian/control` template, despite the template being correct), and its `Suggests:` had drifted - missing `gstreamer1.0-pipewire`, `python3-gi`, and `kde-spectacle`. So Debian/Ubuntu `.deb` users (the path CI actually ships) were never suggested the portal-screenshot deps or the KDE screenshot fallback. Brought the generated `Suggests:` back in sync with the template. Audited Arch (`gst-plugin-pipewire`), Debian/Ubuntu (`gstreamer1.0-pipewire`), and the README one-liners - all other distro package names were already correct; Fedora was the only wrong name. Docs/packaging only; no patch or build changes.

### Upstream bump v1.15962.0 -> v1.15962.1 (patch-level, no patch changes)

- **Version bump v1.15962.0 -> v1.15962.1**, a patch-level upstream rebuild with no re-minification. Every minified identifier our patches anchor on is byte-identical to v1.15962.0 - all 53 patches (49 on `index.js`, 2 on `index.pre.js`, 1 on `MainWindowPage`, 1 on `mainView.js`) plus both ion-dist patches applied unchanged, and the patched bundle passes `node --check`. The bundle grew ~170 KB but only in non-patched, non-Linux-relevant code.
- **Baselines re-validated, no updates needed.** Feature-flag registry `QR()`, async merger `HSA`, dev/prod gate `gM()`, flag reader `it()` and yukonSilver fn `Uae()` all still resolve; the GrowthBook flag set is identical (91 IDs, no new/removed), so `enable_local_agent_mode.nim`'s override list and Zod schema still cover every targeted flag. Platform-gate counts and classifications in `PLATFORM_GATE_BASELINE.md` hold exactly (darwin/win32/linux 76/125/10); no new PORTABLE gate, no new native module (`sshcrypto.node` remains the only `.node` require). ion-dist config chunk still carries the `mountPath:{mac:...}` signature.
- **Cowork daemon:** no change required. The RPC surface (`getNetworkDrives` + `configure.networkDrives`) is unchanged from v1.15962.0, still absorbed by the daemon's unknown-method passthrough and non-strict `json.Unmarshal`.

## 2026-06-26

### Themes: dual light/dark variants, corrected token map, per-theme spinners, new Mario theme

- **Light mode was broken for every theme.** The patch forced a single palette onto `:root` *and* `.darkTheme` with `!important` regardless of the app's mode, so the Settings -> Appearance toggle did nothing and dark values bled into light mode (washed-out, unreadable). Each built-in is now **dual-variant** - a `light` block injected on `:root,[data-mode=light]` and a `dark` block on `.darkTheme,[data-mode=dark],.dark` (dark last so it wins on a specificity tie) - and the app toggle now switches variants live. Setting just `activeTheme` is enough; no `themes` block to copy.
- **The override CSS targeted tokens that no longer exist.** A live token extract showed `--accent-main-*`, `--accent-secondary-*` and `--tw-prose-*` were removed upstream, so a chunk of the old theming was dead. Retargeted to the real tokens (`--accent-brand`/`--accent-*`/`--accent-pro-*`), dropped the dead prose block, and added `--df-*` (window chrome: sidebar/content) + `--cds-*` (Code/Cowork, popovers) coverage so those surfaces recolor too. Borders are alpha'd (dark-mode border tokens are authored near-white, so a raw dark value was invisible); decorative glows are gated to dark only. The patch derives `--accent-main-*`/`-secondary-*` aliases so older custom themes still work.
- **`nordic` applied nothing** - the built-in key is `nord` but the folder is `nordic`, so an `activeTheme: "nordic"` silently bailed. Added a `nordic` -> `nord` alias and a loud "theme not found" fallback (no false success). **`catppuccin-latte`** contrast failures fixed.
- **New `mario` theme** (Nintendo): a sky-blue **overworld** light variant and a warm-brick **underground** dark variant, Mario-red brand, coin-gold/pipe-green status colors.
- **Per-theme spinner reshape.** The loading "starburst" is rendered by remote claude.ai code (not the local bundle), so a new injected installer (`js/spinner_injector.js`) swaps its SVG path for a per-theme shape via the patch's `executeJavaScript` hook - mushroom (mario), blossom (sweet), snowflake (nord), cat (catppuccin), coffee cup (latte). Detection matches the star path signature with fallback fragments and fails loud (console `[spinner] matched 0`) if upstream geometry ever drifts.
- All 7 themes ship coordinated light+dark palettes verified to WCAG AA. Docs: `themes/README.md` rewritten for the new schema, `themes/THEME_PREVIEW.html` added, and `baseline/THEME_TOKEN_MAP.md` + `SPINNER_INJECTION_NOTES.md` + `SPINNER_SHAPES.md` capture the v1.15962 token reality. Also fixed `patches/Makefile` to declare the `add_feature_custom_themes -> js/spinner_injector.js` `staticRead` dependency (a JS-only edit now rebuilds the binary). No upstream-version bump.

### Fix: Computer Use broken on Linux - Cowork executor factory fell through to `throw` (#159)

- **Cowork / agent Computer Use failed on Linux with `computer-use executor not implemented for linux`** ([#159](https://github.com/patrickjaja/claude-desktop-bin/issues/159), thanks @Adiker for the precise diagnosis). As of v1.15200 upstream split executor resolution into **two** factories. `fix_computer_use_linux.nim` already (a) injects our full `globalThis.__linuxExecutor` (ydotool/xdotool input, grim/spectacle/scrot screenshots, multi-monitor, KDE kwin-bridge) at app-ready and (b) routes `createDarwinExecutor` to it. But the **second** factory - the one the Cowork/agent path actually calls - has the shape `{const{…,hostBundleId:Z()};if(win32)return …;if(darwin)return …;throw "computer-use executor not implemented for ${platform}"}` with no `linux` branch, so on Linux it fell straight to the throw. This is a *factory dispatch*, not a `process.platform===` guard, which is why a platform-gate count diff didn't surface it.
- **Fix:** new sub-patch (Patch 4d, count 35 -> 36) injects `if(process.platform==="linux"&&globalThis.__linuxExecutor)return globalThis.__linuxExecutor;` immediately before that throw, anchored on the unique `if(process.platform==="darwin")return X(Y);throw "…executor not implemented…"` site. Both factories now resolve to the same already-injected `__linuxExecutor`; the `&&globalThis.__linuxExecutor` guard preserves a clean fallback to the original throw (no regression). Idempotency keys on the linux branch being present *at this throw-site* (Rule 6), not merely existing somewhere (Patch 4 injects an identical string into `createDarwinExecutor`). Matches the one-line fix the reporter verified working (screenshot/click/type/multi-monitor). (Gotcha fixed along the way: the throw interpolates `${process.platform}`, whose body has a `.`, so the placeholder anchor is `[\w$.]+` - `[\w$]+` stops at the dot and silently 0-matches.)

### Upstream bump v1.15200.0 -> v1.15962.0 (4 patches fixed; all apply)

- **Version bump v1.15200.0 -> v1.15962.0**, a full re-minify release. Routine for Linux: no new platform gate locks out a Linux feature (darwin/win32/linux gate counts unchanged at 76/125/10; the only structural change is the *removal* of a macOS-only `disclaimer` Helpers command wrapper, a Linux no-op), no new native modules, no new built-in MCP servers, and the Cowork RPC contract between Desktop and `claude-cowork-service` is functionally identical (same socket name, framing, 22 prior methods, 7 event types, spawn args/env). Three patches needed rebasing for the re-minify (a fourth, `fix_computer_use_linux`, gained a sub-patch for #159 - see the entry above).
- **`fix_quick_entry_cli_toggle`: the Quick Entry show-handler's focus branch gained an argument.** Upstream changed the registration arrow from `?(w.focus(),i9t())` to `?(w.focus(),GZt(tt))` - the focus-branch call now takes the window var. Sub-patch A's anchor required empty parens (`,[\w$]+\(\)\)`), so it matched 0 times. Widened both ternary-branch call arg-lists from `\(\)` to `\([\w$]*\)`. The arrow prefix/body slice is unchanged; sub-patch B (second-instance) was unaffected.
- **`fix_window_bounds`: a new setup call was inserted into the main-window factory.** The factory went from `…Mk(w.webContents,MAIN_WINDOW),w}` to `…ev(tt.webContents,MAIN_WINDOW),Cft(tt),tt}` - a `Cft(tt)` call now sits between the `MAIN_WINDOW` setup call and the trailing `,w}` return, breaking the adjacency the regex anchored on. Added a second lazy `(.*?)` group after the setup call (re-emitted verbatim, so the new call is preserved and the bounds-fix IIFE is injected just before `,w}`).
- **`fix_cowork_linux` Patch G: the smol-bin copy gate was wrapped in a GrowthBook-readiness await.** Upstream changed `if(process.platform==="win32"){const …}` to `if(await BO(),process.platform==="win32"){await L9(5e3),await Promise.race([…]);const …}` (`BO` = `waitForGrowthBookReady`). The old anchor keyed on `if(` immediately before the gate plus the `{const …}` body shape. Re-anchored on the gate expression only (`process.platform==="win32")({…\`smol-bin.`)` via a `[^}]+` body matcher terminated by the `smol-bin.` tail (unique - the bare gate appears 68x but only this one precedes a resourcesPath/smol-bin join), and dropped the leading `if(` from the replacement so the `await BO(),` prefix is preserved. The Linux KVM opt-in (`||process.platform==="linux"&&globalThis.__coworkKvmMode`) is unchanged.
- **New in v1.15962, no patch needed:** upstream now ships **bundled skills** (`resources/bundled-skills/` with `docx`/`pdf`/`pdf-reading`/`pptx`/`xlsx`/`frontend-design` + a manifest), and `usesLocalSkillStorage()` now returns those bundled skills instead of an empty list. This may partially close the gap where document-skills were unavailable on 3p/gateway deployments (a manual workaround we documented) - worth a re-test on 3p, but it adds no platform-gated code. Also added: 14 renderer<->main IPC handlers (an external-browser-preview surface that is hard-disabled in this build, MCP-OAuth + folder-picker channels for local sessions, an SSH-target setter, and a plugin-bridge `listServers`) - none touch platform/spawn/native code.
- **Cowork daemon:** no change required. v1.15962 adds a `getNetworkDrives` RPC and a `networkDrives` field on `configure`; both are absorbed by the daemon's existing tolerance (unknown-method default returns null -> Desktop falls back to `[]` inside a try/catch; the unknown `configure` field is dropped by a non-strict `json.Unmarshal`). `COWORK_RPC_PROTOCOL.md` updated to record this.
- Baselines re-validated and updated: `CLAUDE_FEATURE_FLAGS.md` (registry `z_()` -> `QR()`, merger `yDA` -> `HSA`, gate `HR()` -> `gM()`, reader `nt()` -> `it()`, yukonSilver fn `$oe()` -> `Uae()`; 4 GrowthBook flags added / 1 removed, none gating a cowork/code/dispatch surface, so the `enable_local_agent_mode` override list is unchanged - all 15 forced flag IDs + 12 merger override names still present), `ION.md` (97 MB / 758 JS / 984 files / 25 CSS; config chunk `QjesmIoF` -> `DAO_m0do`; ternary obj var `ft` -> `mt`; `fix_ion_dist_linux.nim` still applies cleanly), and `PLATFORM_GATE_BASELINE.md` (gate counts unchanged; one macOS-only gate removed). `.electron-version` stays 42.0.0, so no `.electron-shasums` update.

## 2026-06-25

### Fix: built-in theme text contrast (unreadable muted text + white-on-pale-accent labels)

- **Muted/secondary text was below the WCAG AA readability floor in several built-in themes.** With a theme active, sidebar items, secondary text, links and suggestion-chip labels render from `--text-400`/`--text-500`; in `nord` these were `220 10% 55%`, only 3.47:1 against the background (AA needs 4.5:1), which read as dark-grey-on-dark. Raised the muted-text tokens to reference-faithful values that clear 4.5:1: `nord` -> `219 18% 66%` (also restores the Nord Snow Storm hue the old desaturated grey had lost), `catppuccin-latte` -> `233 13% 41%` (= Catppuccin Subtext1), `catppuccin-frappe` -> `228 28% 77%`, `sweet` `--text-500` -> `300 18% 64%`. Matching `--claude-text-500` (legacy hex, used by renderer chrome) bumped for `nord`/`latte`/`sweet`. `catppuccin-mocha` and `catppuccin-macchiato` already passed.
- **White button labels were invisible on the themes' pale accent fills.** All dark themes set `--oncolor-*` (text on accent-filled buttons/badges/checkboxes) to white, but copied Catppuccin/Nord's *bright* accent colours into `--accent-main-100`, so white-on-accent computed to 1.5-2.7:1. Set `--oncolor-*` to each theme's darkest base tone (e.g. `nord` Polar Night `220 16% 15%`, Catppuccin Mantle/Crust), giving 5.7-11.5:1. `catppuccin-latte` keeps white oncolor (it's a light theme with darker accents).
- Values mirrored into the `themes/*/claude-desktop-bin.json` reference files. Patch compiles, applies clean, and the output passes `node --check`. No upstream-version bump.
- **Known remaining item (deferred):** bold notice-banner / card-section headings (e.g. the "Claude Fable 5 is currently unavailable" title) still read muddy. claude.ai draws those dimmed (reduced opacity / a CDS component token) on surfaces the theme darkens; the token is remote-only and not in the app bundle, so it needs a targeted selector override verified against the live UI - to be tackled in a follow-up.

### Fix: enterprise.json / 3p mode broken on Linux since v1.15200.0, plus a class of silent-no-op patch bugs

A user reported enterprise.json "broken" after the v1.15200.0 release: the app hit `api.anthropic.com` instead of the configured inference gateway, userData stayed in `~/.config/Claude` instead of relocating to `~/.config/Claude-3p`, and the startup banner had no `[custom-3p]` lines. Investigating it surfaced a systemic defect class, fixed across several patches.

- **Root cause - two compounding defects.** *(a) A load-bearing patch silently patched nothing.* The orchestrator (`scripts/apply_patches.py`) stages each `@patch-target` into an isolated tmpfs copy, so a patch can only reliably touch the single file in its `@patch-target:` header. `fix_enterprise_config_linux` correctly patched `index.js` (main process) but tried to patch `index.pre.js` (the early bootstrap that decides the `-3p` userData split) as a *sibling* (`parentDir(filePath)/"index.pre.js"`) - a guaranteed no-op, since the sibling is never next to the staged temp file. So the bootstrap shipped unpatched. *(b) Even patched, the Linux reader returned raw JSON.* v1.15200 refactored the bootstrap's "is this a managed/3p deployment?" gate to depend on a module-scoped `Set` that gets populated only as a side effect of the upstream key-registration function (`kW`/`Hzi`), which Windows calls while walking the registry. Our reader returned `JSON.parse(...)` directly, bypassing that function, so the `Set` stayed empty, the gate evaluated false, and 3p never activated (inference stayed on `api.anthropic.com`). In v1.14271 the gate checked config keys directly (`t.inferenceProvider!==void 0`), so the bypass didn't matter then - a textbook "re-validate patches every upstream release" regression.
- **Fix:** `index.pre.js` is now patched by a dedicated `fix_enterprise_config_linux_pre.nim` with its own `@patch-target: index.pre.js` (first-class orchestrator target, `required`, `quit(1)` on miss). The dead sibling block was removed from `fix_enterprise_config_linux.nim`. And both readers now route the parsed JSON through the captured key-registration fn - `return kW(JSON.parse(...))` / `Hzi(...)` instead of returning it raw - which populates the gate `Set` and runs the same validation Windows gets (the fn name is captured dynamically from its body, not hardcoded). Verified on a fresh-from-msix v1.15200.0 bundle: the reader is present and routed through the fn in BOTH files, the full patch suite applies clean, and both files pass `node --check`.
- **Swept the whole patch suite for the same class.** Two other patches had the identical sibling-no-op or a related silent-failure shape:
  - **`fix_locale_paths`** patched `index.pre.js` as a sibling too. As of v1.15200.0 the bootstrap no longer references `process.resourcesPath`, so there was nothing to patch and no runtime breakage - but the absence-keyed skip could not tell "absent (fine)" from "pattern changed (broken)". Split into a dedicated `fix_locale_paths_pre.nim` that positively asserts the bootstrap state (and rewrites a `process.resourcesPath` if a future version reintroduces one).
  - **`enable_local_agent_mode`** had a vestigial "Patch 7" that spoofed `window.process.platform` in the sibling `mainView.js`. It never applied (same staging no-op) yet its "skipped" branch counted as success, and Cowork/Code work fine without it - the keyboard-shortcut need it was added for is already covered by Patch 8's `navigator.platform="Win32"` spoof. Removed it and corrected the patch count (25 -> 24). (`mainView.js`'s real `process.argv` fix is unaffected - it has its own `@patch-target` patch.)
- **Hardened three latent guard-robustness defects** (all currently correct in v1.15200.0, but would silently ship broken on a future upstream refactor): `fix_asar_workspace_cwd` now asserts each of its 5 IPC-bridge cwd-sanitizers matches exactly once instead of summing match counts across 6 sites (a sum could let an over-match mask a zero-match); `fix_dispatch_linux` Patch B (remote-session-control bypass) now keys its "already patched" check on the produced `&&!1` shape rather than the absence of the old pattern plus a generic error string (CLAUDE.md Rule 6); `fix_window_bounds` Patch #1 now raises on its own non-match instead of relying on a shared guard that Patch #2 could satisfy.
- **Added a CI guard** (`scripts/check-patch-sibling-noop.sh`, wired into the `lint-scripts` job) that fails the build if any patch derives a second file's path from its staged target - so this no-op class cannot silently return.
- No upstream-version bump - these are patch-correctness fixes against the same v1.15200.0 bundle. Full orchestrator run is clean (all targets patched, `node --check` passes).

## 2026-06-23

### Upstream bump v1.14271.0 -> v1.15200.0 (2 patches + 1 build-script fix; all 52 apply)

- **Version bump v1.14271.0 -> v1.15200.0**, a full re-minify release. Routine for Linux: no new platform gate locks out a Linux feature, no new native modules, no new built-in MCP servers, and the Cowork RPC contract between Desktop and `claude-cowork-service` is byte-identical in both directions (same socket name, framing, 22 methods, 7 event types, spawn args). The six new IPC handlers (`directMcpCallTool`/`directMcpListResources`/`directMcpReadResource`, `getCrForSession`/`getCrRefSummary`, `reportCommitHash`) are renderer<->Electron-main only and never reach the daemon. Three things needed work.
- **`enable_local_agent_mode`: rebased the `yukonSilver` (Cowork) gate bypass.** Upstream renamed the support function `hre()` -> `$oe()` and added a leading `var r,n;` hoist between the opening `{` and the delegate chain (`const A=j4r();if(A)...`). Patch 1b's anchor regex required `{const` immediately, so it matched 0 times and the patch failed. The pattern now allows an optional `var <ids>;` after the brace; the Linux early-return is injected before the hoist (the vars stay declared but unused on the Linux path - harmless). All 25 sub-patches apply; all 15 forced GrowthBook flag IDs and all 12 merger override feature names are still present (3 new upstream flags, none gating a cowork/code/dispatch surface, so nothing new to force on).
- **`fix_enterprise_config_linux`: tracked the renamed managed-config log.** Upstream renamed the debug log `"Enterprise config loaded: %o"` -> `"Managed config loaded: %o"` and the loaded-variant redact argument is now a nested call (`yXA(zJ(l))` vs the old single `ZZA(o)`). The debug->info promotion (which makes a successful non-empty enterprise load visible in `main.log` at the default level) matched 0 times and failed. Updated the string and loosened the arg pattern to match any non-`{}` call expression, so only the loaded case is promoted and the empty/"none" case stays at debug. The Linux `/etc/claude-desktop/enterprise.json` reader sub-patch was unaffected.
- **Build-script fix: node-pty 1.2.0-beta.13 moved to a `prebuilds/` layout.** Upstream bumped node-pty (Electron devDep now 42.4.0) to a `prebuild`-style package that ships `prebuilds/win32-x64/` and **no** `build/Release/` directory. `build-patched-tarball.sh` rebuilds node-pty for Linux and drops the result into `build/Release/pty.node` (which node-pty's loader still checks first), but the `cp` failed because the destination directory no longer exists. Added `mkdir -p` for the asar-contents `build/Release` dir, mirroring what the unpacked path already did. node-pty + spawn-helper now rebuild and the package completes.
- Baselines re-validated and updated: `CLAUDE_FEATURE_FLAGS.md` (registry `D_()` -> `z_()`, merger `PwA` -> `yDA`, gate `pR()` -> `HR()`; 3 new flags noted), `ION.md` (96 MB / 747 JS / 973 files; config chunk `Cjzc-_Hc` -> `QjesmIoF`; vendor bundle now split per-lib), `PLATFORM_GATE_BASELINE.md` (darwin 73->76 / win32 124->125; one new darwin-only `getExternalRelayConfig` partner-extension relay classified NATIVE), and `claude-cowork-service`'s `COWORK_RPC_PROTOCOL.md` (re-validated, no change). `.electron-version` stays 42.0.0 (the 42.4.0 is upstream's build-time devDep, used only for node-pty header matching; our shipped runtime is unchanged), so no `.electron-shasums` update.

### Fix: missing GNOME/KDE dock icon - `StartupWMClass` did not match the real window class (#148)

- **Every `.desktop` we ship now sets `StartupWMClass=claude-desktop` instead of `claude`.** The dock/taskbar icon was missing on GNOME (Fedora, Wayland) and KDE Plasma 6.7 ([#148](https://github.com/patrickjaja/claude-desktop-bin/issues/148)) because the running window's real X11 WM_CLASS / Wayland app_id is `claude-desktop`, not `claude` - confirmed here with `xprop`/`wmctrl`. GNOME/KDE match a window to its installed `.desktop` entry by `StartupWMClass` first, so the mismatch meant no icon. The window id comes from Chromium's `GetXdgAppId()`, which reads the app's `desktopName` (`claude-desktop.desktop`, set by upstream in app.asar `package.json`) and **ignores the renamed Electron binary / `--class` / argv[0]** - so renaming the binary to `claude` never set the window class, contrary to the old build comments. Fixed across **all** packaging formats: AUR (`PKGBUILD.template`), the `.deb` build script (`packaging/debian/build-deb.sh`, the path CI actually ships), the static `packaging/debian/claude.desktop`, the RPM spec, the AppImage build script, the Nix package, and the launcher's runtime-generated AppImage `.desktop`.
- **Corrected the misleading "Electron derives WM_CLASS from the binary basename" comments** in those files and the launcher header to state the real source (`desktopName`). The binary rename and `APP_ID="claude"` (systemd scope / `.desktop` filename / cgroup portal identity) are unchanged - that is a separate identity signal and was already correct.
- **Known limitation, not addressed here:** per-profile instances (`--create-profile`) still all report `claude-desktop` for the same reason (the shared app.asar `desktopName` wins over the per-profile binary basename), so they don't yet get distinct dock icons. A per-profile `desktopName`/`CHROME_DESKTOP` override (the mechanism `fix_quick_entry_app_id.nim` already uses) is the follow-up. Launcher/packaging-only change; no patch or upstream-version bump.
- Builds on [#154](https://github.com/patrickjaja/claude-desktop-bin/pull/154) by [@noprogressinpleasure](https://github.com/noprogressinpleasure), which had the right diagnosis but covered only the static deb file (inert for CI releases) and the RPM spec.

## 2026-06-22

### Fix: no window opens on Wayland (Vulkan incompatible with `--ozone-platform=wayland`)

- **The launcher now passes `--disable-features=Vulkan` on native Wayland sessions.** On GPUs where Chromium (Electron 42) brings up Vulkan - real Intel/AMD/NVIDIA with a recent Mesa driver - it refuses to pair Vulkan with `--ozone-platform=wayland`, so the Wayland surface factory fails (`wayland_surface_factory.cc: '--ozone-platform=wayland' is not compatible with Vulkan`) and no window is ever created: a silent no-UI startup (the main process logs its `[claude-cu] diagnostics:` lines and stays alive, but nothing renders). Machines where Chromium never selects Vulkan (VMs, software GL) are unaffected and never hit this. Disabling the Vulkan feature is therefore a no-op on the unaffected machines and the fix on the affected ones - Chromium refuses Vulkan+Wayland outright, so no working render path is removed. Only the `wayland` arm is touched; X11 and XWayland (`CLAUDE_USE_XWAYLAND=1`) use `--ozone-platform=x11` and keep Vulkan. Opt back in with `CLAUDE_ENABLE_VULKAN=1`.
- `claude-desktop --diagnose` now prints the assembled `electron_args` so future no-window reports show the active flags.
- README gained a "No window opens on Wayland" troubleshooting section and a `CLAUDE_ENABLE_VULKAN` env-var row. Launcher-only change; no patch or upstream-version bump.

### Custom themes: theme the desktop-shell surfaces that ignore `--bg-*` (#149)

- **`add_feature_custom_themes.nim`: the built-in element overrides now recolor the surfaces that don't read `--bg-*`,** so the bundled `catppuccin-*` themes (and any custom theme) color the whole desktop shell out of the box instead of just the chat text. Three token layers paint independently of `--bg-*` and were staying their hardcoded neutral grey: the `dframe-*` frame classes (`.dframe-sidebar` -> `--bg-200`, `.dframe-content`/`main` -> `--bg-100`); the CDS/epitaxy **surface tokens** (`--cds-surface-0…3`, `--cds-surface-popover`/`-panel`, `--surface-primary`/`-primary-elevated`/`-popover`/`-panel`/`-hud`) that back the Settings dialog, popovers, cards, HUD and the Code tab; and the transcript **scrims** (`.epitaxy-top-scrim`/`.epitaxy-bottom-scrim`) that fade content under the titlebar with a fixed gradient. Each is now mapped onto the active theme's `--bg-*`, so they follow whatever theme is selected.
- **Corrects the scope note from the 2026-06-21 entry.** `insertCSS()` *does* reach the chat webview and its `a.claude.ai/isolated-segment.html` iframe - the unthemed surfaces were never a cross-origin-iframe block, they were these token layers bypassing `--bg-*`. `themes/README.md` is updated to describe the real layers and how to target them. The one thing genuinely out of reach is the OS window-control buttons (min/max/close), which the window manager draws as native decorations - themed from the desktop environment, not from here.

## 2026-06-21

### Prevent VM bundle provisioning in Linux native Cowork (#150)

- **`fix_cowork_download_status_linux.nim` now blocks VM provisioning in Linux native mode ([#150](https://github.com/patrickjaja/claude-desktop-bin/issues/150)).** The existing patch made `getDownloadStatus()` report `Ready`, which hid the false setup banner, but the renderer still called the public `download()` entry point and `setYukonSilverConfig()` independently started a stale/missing bundle refresh whenever `autoDownloadInBackground` was enabled. These paths downloaded and unpacked about 9 GB of `rootfs.vhdx`, `vmlinuz`, and `initrd` even though `claude-cowork-service` runs the CLI directly on the host. The patch now returns success from `download()` and preserves the Yukon Silver config update before returning, both only when `process.platform==="linux"&&!globalThis.__coworkKvmMode`. Linux KVM, Windows, and macOS keep the original provisioning paths. (The native daemon never downloads a VM bundle; it only consumes one in KVM mode from `~/.config/Claude/vm_bundles`, so the KVM-keeps-download gate is load-bearing.)
- Added a fixture regression test covering fresh and partial patch states, idempotency, preservation of the non-native fallback expressions, and JavaScript syntax.
- Thanks to [@Adiker](https://github.com/Adiker) for the patch ([#151](https://github.com/patrickjaja/claude-desktop-bin/pull/151)).

### Custom themes: raw `customCss` field for the renderer windows (#149)

- **`add_feature_custom_themes.nim`: themes can now carry a `customCss` field.** Previously a theme object only accepted CSS-variable keys (`--*`) plus `chatFont`, then a fixed block of element overrides was appended. `customCss` lets a theme inject raw CSS rules beyond variables. It accepts a raw CSS string or an array of strings (joined with newlines), at the top level (applies under the active theme) and/or inside a theme object (applies only for that theme). Both are injected after the variable declarations and built-in overrides; per-theme is appended after global. Optional and fully backward-compatible - configs without it behave exactly as before. Startup logs `[CustomThemes] customCss appended (N chars)` when present. **Scope caveat (documented in `themes/README.md`):** injection uses `webContents.insertCSS()`, which is per-frame, so `customCss` reaches the local renderer windows (Quick Entry, Find-in-Page, About) and the `top` `https://claude.ai/` document, but **not** the main chat UI - sidebar/conversation-list/composer render in a cross-origin child iframe (`a.claude.ai/isolated-segment.html`) that `insertCSS` cannot enter. Theme the chat UI via CSS variables (which the iframe inherits through claude.ai's own styling); selector-level styling of the chat surface needs a future patch-level sub-frame injection change.

## 2026-06-18 - v1.14271.0 bump (2 patches fixed) + new patch: suppress false VM-download banner on Linux native (#143)

### Upstream (v1.14271.0) - 2 patches fixed, all 52 apply

- **Version bump v1.13576.4 -> v1.14271.0** (~700 builds, full re-minify). Routine re-minify release for Linux: no new platform gates lock out a Linux feature, no new native modules, no new built-in MCP servers, and the Cowork RPC contract is unchanged in both directions. Two patches needed work for the re-minified bundle.
- **`fix_cowork_linux`: fixed C2's idempotency backreference.** The C2 "bundle lookup alias" fallback asserts upstream's hardcoded-win32 VM-bundle lookup (`(<var>=<map>.files["win32"])!=null&&<var>[arch]`) is present, but the deref var was hardcoded as literal `r`; re-minify renamed it `r` -> `i`, so the assertion stopped matching and C2 reported FAIL. Now captures the deref var and backreferences it so it tracks the rename.
- **`fix_browser_tools_linux`: rewrote 3 sub-patches for a real upstream refactor.** The Chrome native-host install path was restructured, not just renamed: the per-browser install loop is gone, and the manifest is now written to a single `userData/ChromeNativeHost` dir on all platforms (which Chrome/Chromium never read on Linux), while the per-browser enumerator became uninstall-only. The binary-path resolver and Chrome user-data-dir lookup likewise collapsed to flat win-only forms. Rewrote Patch A (binary path: inject Linux `~/.claude/chrome/chrome-native-host` short-circuit), Patch B (reuse the manifest writer to install into all 6 real Linux `NativeMessagingHosts` dirs at the start of the installer), and Patch C (return the 5 Linux browser user-data dirs). This native-host area is structurally volatile - watch it on the next release.
- **No baseline-doc internals moved structurally** beyond the usual minified-name churn; flag/ion-dist/platform-gate baselines updated with the new function names, config-chunk hash, and gate counts (see below). `enable_local_agent_mode.nim` (all 25 sub-patches) and `fix_ion_dist_linux.nim` apply unchanged.

### New patch: suppress the false "Download a one-time package" agent-mode banner on Linux native

- **New `fix_cowork_download_status_linux.nim` (52 patches total): the Cowork "Get set up for agent mode - Download a one-time package" banner no longer appears on Linux in native backend mode.** Desktop decides the agent-mode VM-image download status locally (it stopped calling the daemon RPC for this in v1.7196.0) via `getDownloadStatus(){return ...?Downloading:p5()?Ready:NotDownloaded}`, where `p5()` looks for the `claudevm.bundle` VM image on disk. On Linux native there is no VM image (Cowork runs the `claude` CLI on the host via claude-cowork-service), so the check always reported `NotDownloaded` and the remote claude.ai UI rendered a misleading "you're not set up" banner - even though Cowork works (sessions spawn and turns complete behind the banner). The patch rewrites `getDownloadStatus` so Linux native returns the enum's `Ready`; the original expression is preserved byte-for-byte for win32/darwin **and Linux-KVM**, where the guest image genuinely must be downloaded. Gated on `process.platform==="linux"&&!globalThis.__coworkKvmMode` (the KVM flag the cowork mode preamble already sets), so it never suppresses a legitimate KVM download prompt. **Not 3p/enterprise-specific** - it applies to 1p and 3p alike; it was first noticed in a gateway `enterprise.json` setup but a plain 1p Linux native user hits the identical false banner. Anchored on the unique `getDownloadStatus(){return ...}` method with the enum var captured by backreference (verified to survive the v1.14271.0 re-minify: `xX/p5/eN` -> `Z5/Rz/mM`); idempotency asserts the patched end-state.

### Bug fix: CoworkSpaces `getRemoteSessionSpaces is not a function` on Linux

- **`fix_cowork_spaces.nim`: added 6 CoworkSpaces methods the renderer now invokes.** On startup the main process logged `TypeError: (intermediate value).getRemoteSessionSpaces is not a function` (twice) because the renderer's `CoworkSpaces` interface calls 24 methods but our injected Linux file-based service only registered 18 IPC handlers. Six were missing - `getRemoteSessionSpaces`, `setRemoteSessionSpace`, `removeRemoteSessionSpace`, `classifySessions`, `setAutoDescription`, `summarizeSpace` - so those invokes fell through to an unhandled stub and threw. Implemented all six to match the upstream native contract (return types are validated renderer-side): the three remote-session-space methods are real local CRUD backed by a separate `remote-session-spaces.json` (Map, `cse_`->`session_` id normalization, folder-preservation on empty re-set, 1000-entry LRU cap evicting oldest - mirroring upstream `Ajr=1e3`); `setAutoDescription` only updates `origin:"auto"` spaces (returns `null` otherwise); and `classifySessions`/`summarizeSpace` are safe stubs (`[]`/`null`, both valid per the renderer guards) since neither has an inference backend on Linux. Verified: patch applies on the clean v1.14271.0 bundle, `node --check` passes, and the injected remote-session logic passes a standalone assertion suite (normalization, folder preservation, boolean returns, LRU eviction).

### Forward-looking audit fixes (patches + CI hardening, verified against v1.13576.4)

A full audit of patches/docs/CI against the current bundle found the suite healthy (51/51 apply, Cowork contract intact in both native and KVM modes, no new Linux gaps). Four items were worth fixing, all low-risk:

- **`fix_quick_entry_ready_wayland`: fixed a latent runtime bug.** The replacement hardcoded a logger (`R.error`) that does not exist at the patched call site (the live logger is `S`); the patch applied cleanly and passed `node --check`, but a rejected ready-to-show promise would throw a ReferenceError in the very catch meant to swallow it. Now captures and reuses the upstream logger var + catch param so it survives re-minifies.
- **`fix_imagine_linux`: retargeted Patch C to the renamed flag.** The Visualize/Imagine CCD gate `2204227020` was renamed to `3516166472` upstream, so Patch C had silently become a no-op (its standalone uses, including the `read_widget_context` tool registration, were no longer forced ON). Retargeted to the new ID. Also rewrote the Patch B/C idempotency checks to assert the patched end-state and fail loudly if the flag disappears, instead of treating flag-absence as success.
- **`fix_native_frame_renderer`: converted to a regression guard.** Upstream upstreamed the fix (the main-window title-bar component now returns `null` natively), so the patch had been silently no-opping via an accidental guard. It now positively asserts the upstream null short-circuit and fails the build if a future release reintroduces the pointer-absorbing drag region.
- **CI: glibc floors are now enforced, not just logged.** The node-pty rebuild asserts the GLIBC_2.31 floor (Debian 11 / Ubuntu 22.04) and fails loudly instead of silently shipping an un-rebuilt binary when version detection fails; the aarch64 kwin-portal-bridge gained the same objdump-based GLIBC_2.39 gate the x86_64 binary already had.

Docs: added the missing `fix_open_in_editor_linux` row to the README patch table and corrected the obsolete `fix_native_frame_renderer` row; noted the `2204227020 -> 3516166472` rename and fixed contradictory version headers in `CLAUDE_FEATURE_FLAGS.md`. CLAUDE.md gained a strictness rule forbidding false-success reporting - an "already patched" line must assert the patched end-state, never the mere absence of the pre-patch pattern.

### Docs: third-party inference (`enterprise.json`) expanded

- **`docs/third-party-inference.md`: added a 5-minute LiteLLM gateway quickstart and a feature-complete "maximum `enterprise.json`" reference.** The quickstart stands up a local LiteLLM proxy (Anthropic passthrough, secrets via env) and points Claude Desktop at it with one JSON file. The maximum example documents every managed-config key (enumerated from the v1.14271.0 schema) - surfaces, MCP/plugins, sandbox/egress governance, telemetry, usage limits - plus a per-provider "minimum required keys" table.
- **Surface toggles documented (`scopes:["3p"]`): `chatTabEnabled`, `coworkTabEnabled`, `isClaudeCodeForDesktopEnabled`, `betaFeaturesEnabled`.** These bring the Chat / Cowork / Code tabs back in 3P/gateway mode. README and the static site (`site/index.html`) gained matching coverage; README also embeds a Gateway-mode screenshot and links the official Anthropic 3P config docs. No app screenshots on the public static site (copyright) - it uses a copy-paste config block instead.

### Upstream (v1.13576.4) - build bump, no patch work

- **Version bump v1.13576.1 -> v1.13576.4** (patch-level rebuild of build 13576, hash `414f858c`). Re-minify only; bundle functionally identical.
- **All 52 patches apply unchanged.** Package built cleanly; `node --check` passes. The lone validator "FAIL" (`fix_ion_dist_linux`) is a manual-extract artifact - ion-dist lives in the MSIX resources, not `app.asar`; the patch applies fine against the extracted SPA.
- **No semantic changes vs v1.13576.1:** platform-conditional counts (linux 10, darwin 77, win32 +1 vendored path helper), Agent SDK copies (0.3.174 / 0.3.177), built-in MCP servers (1), and all fragile anchors are unchanged - the diff is pure minified-identifier churn.
- **No baseline-doc changes.** Bumped `.upstream-version` -> 1.13576.4.

### Built-in terminal fixed (re: #143)

- **New `fix_terminal_shell_linux.nim` (51 patches total): the built-in agent/Cowork terminal now spawns a Linux shell instead of PowerShell.** Upstream hardcodes the node-pty shell to `powershell.exe` on every platform, so on Linux `execvp(3)` fails and the PTY dies instantly ("Shell exited." / exit code 1). The patch rewrites only the shell string into a platform-aware ternary, anchored on the sole `shell:"powershell.exe"` occurrence. Thanks to **Yannick Schäfer ([@boommasterxd](https://github.com/boommasterxd))** for the fix ([#144](https://github.com/patrickjaja/claude-desktop-bin/pull/144)).
- **Off-Windows shell selection falls back `$SHELL` → `/bin/bash` → `/bin/sh`.** The `/bin/sh` tier was added on top of the PR for **NixOS** (Nix flake target), which ships no `/bin/bash` by default; a runtime `require("fs").existsSync` check keeps the PTY from going dead when `$SHELL` is unset.

## 2026-06-17 (v1.13576.0 / v1.13576.1) - Major version bump: 7 patches fixed, 1 removed, 1 added (50 total), all apply

### Cowork startup-error visibility (re: #142)

- **`fix_cowork_error_message` gained Patch C: replay the stored Cowork startup error once the mainView is ready.** When the Cowork VM startup fails before the web view exists (e.g. `claude-cowork-service` is not running on Linux), the upstream dispatcher stored the error in a module var but only logged `Cannot dispatch startup error (no mainView): <err>` and never replayed it - so the helpful "install claude-cowork-service" message (Patch A/B) never reached the UI, and the uncaught throw crash-looped the app (or bounced the renderer back to the start screen on chat-open). Confirmed in `cowork_vm_node.log` (`[VM:start] VM boot failed: ...` + `Cannot dispatch startup error (no mainView): ...`). Patch C rewrites the no-mainView branch to install a one-shot poller (Linux only, ~30s budget, `globalThis.__cdbStartupErrReplay` guard) that waits for the view's webContents to finish loading, then re-dispatches the stored error through the same dispatcher. Anchored on the unique `Cannot dispatch startup error (no mainView): ` literal; all minified identifiers captured from the match. `EXPECTED_PATCHES` 2 -> 3.

### Launcher `log: command not found` (re: #142)

- **Moved the `log()` definition (and its `LOG_DIR`/`LOG_FILE` setup + rotation block) to the top of `claude-desktop-launcher.sh`, right after `APP_ID`.** `log()` was defined at the bottom (~line 1131), but `_appimage_integrate()` calls it and runs much earlier during startup (`_appimage_integrate quiet || true`, ~line 948). Bash resolves a called function's name at call time, so the early invocation printed `claude-desktop: line 498: log: command not found` to stderr on every AppImage launch (the line-498 call is the "system `.desktop` exists - skipping" branch). Cosmetic only - the `|| true` swallowed the failure and integration still succeeded, but the integrate log line was silently dropped and the stderr noise was alarming. Surfaced in #142's startup output (reproduces on every machine running the AppImage, independent of the Cowork issue in the same report). Pure reordering; behavior otherwise unchanged. Verified with `bash -n`.

### Enterprise config visibility

- **`fix_enterprise_config_linux` now promotes the upstream "Enterprise config loaded" log from `debug` to `info`** so a successful, non-empty managed-config load is visible in `main.log` at the default log level (previously the only signal was a `debug` line below the default threshold, plus upstream's own `managedMcpServers entry N dropped - <reason>` validation warnings). Only the *loaded* variant is promoted (second arg is a redact-fn call); the empty/"none" case stays at `debug` so launches without `/etc/claude-desktop/enterprise.json` don't spam `info`. Applied to both `index.js` and `index.pre.js`; idempotent. The Linux reader injection itself is unchanged.
- **Clarified the `enterprise.json` schema for users (re: #140):** the top-level key the v1.13576 build reads is **`managedMcpServers`** - an **array** of objects each requiring `name` (unique), `transport` (`"http"`/`"sse"`/`"stdio"`), and `url`/`command`. A top-level object-keyed `mcpServers` map (or per-entry `type` instead of `transport`) is silently ignored by the schema parser - no entries reach the per-entry validator, so no "dropped" warning is emitted. Managed servers apply unconditionally (no `allowManagedMcpServers` enable-gate; `allowManagedMcpServersOnly` only restricts the allowlist to managed-only).

### Upstream (v1.13576.1) - build bump, no patch work

- **Version bump v1.13576.0 -> v1.13576.1 (patch-level rebuild of the same major build 13576).** Upstream `.latest` reports `1.13576.1` (hash `772d01ffc175c3795a49154acdecf043d634b5d1`). Bundle re-minified but functionally identical: unpatched `index.js` 15.12 MB, vendored `@anthropic-ai/claude-agent-sdk` copies unchanged at **0.3.174 / 0.3.177** (still two copies). Unpatched platform-conditional counts: darwin 77, win32 137, linux 10 - consistent with v1.13576.0.
- **All 50 patches apply unchanged; 51/51 validate** (`validate-patches.sh`), `node --check` passes on both `index.js` and `index.pre.js`. No regex updates needed.
- **Documented fragile anchors re-verified, all match v1.13576.0:** enterprise wrapper `function Mei(){const A=Rei();...}` (readPlistValue refs still 1), Cowork `yukonSilver:Zce()`, tray-icon `switch(...){case"ico":...}` (build-time const renamed `G1r`->`GJr`, absorbed by the flexible pattern), feature-flag fn present.
- **No baseline-doc changes:** feature flags, built-in MCP servers (1 `registerInternalMcpServer`), ion-dist patterns, and platform gates all unchanged. `.electron-version` stays 42.0.0 (shasums verified OK). Package built as `claude-desktop-bin-1.13576.1-1-x86_64.pkg.tar.zst`.

### CI

- **`version-check.yml` now tracks handled versions via a committed `.upstream-version` file** (mirrors claude-cowork-service) instead of the highest GitHub release tag. Bump + commit `.upstream-version` once a version is handled - even a trivial build bump with no public release - to silence the "new version detected" issue and turn the badge green. Seeded the file at `1.13576.1`.

### Upstream (v1.13576.0)

- **Version bump v1.12603.1 -> v1.13576.0 (~970 builds, full re-minify).** Bundle 15.03 -> 15.12 MB (+0.6%). Vendored `@anthropic-ai/claude-agent-sdk` copies bumped 0.3.170/0.3.167 -> **0.3.174/0.3.177** (still two copies - the duplicated-SDK match-site hazard still applies). Package built as `claude-desktop-bin-1.13576.0-1-x86_64.pkg.tar.zst`; `node --check` passes on the patched bundle.
- **8 patches failed on first build; the failures were upstream refactors, not just renames.** 7 fixed, 1 removed -> **50 -> 49 patches**, all apply.
- **Several macOS/Windows-only platform gates were DROPPED upstream (Linux now covered natively):**
  - **Dispatch platform label:** the `switch(process.platform){...default:return"Unsupported Platform"}` label fn became a ternary `process.platform==="darwin"?"macOS":process.platform==="win32"?"Windows":"Linux"` - Linux is now labelled correctly upstream.
  - **Dispatch telemetry gate:** the `cn=darwin,zo=win32,cAA=cn||zo` triple + `if(!cAA)return;` early-returns are gone; telemetry now runs unconditionally (gated only on `disableNonessentialTelemetry`), so Linux gets dispatch telemetry without a patch.
  - **Office-addin connected-file detection:** `(darwin||win32)&&await FN(e.app,e.document)` lost its platform gate (now `if(await FN(e.app,e.document))`) - the feature is gated only on the `louderPenguinEnabled` flag (which `enable_local_agent_mode` already forces). The whole `fix_office_addin_linux.nim` patch is now **obsolete and removed**.
  - **setTitleBarOverlay theme-update gate:** the win32-only `zo&&...getAllWindows().forEach(...)` guard was removed; the call is unconditional, so the integrated titlebar already receives theme updates on Linux.
- **Enterprise managed-config loader collapsed:** the `process.platform==="darwin"?macReader():process.platform==="win32"?winReader():{}` ternary became a single wrapper `function Mei(){const A=Rei();return Object.keys(A).length>0?A:void 0}` that unconditionally calls the win32 registry reader (mac plist reader removed; `readPlistValue` refs 3 -> 1). `fix_enterprise_config_linux` rebased to inject the Linux `/etc/claude-desktop/enterprise.json` branch into that wrapper (both `index.js` and `index.pre.js`).
- **Cowork (yukonSilver) support gate refactored:** static registry now wires `yukonSilver:Zce()`, where `Zce()` delegates to `Q3i()`/`C3i()` and `C3i()` **hardcodes `const A="win32"`** for the VM-bundle arch lookup (`fo.files["win32"][arch]`) - the explicit `process.platform!=="darwin"&&!=="win32"` Cowork gate is gone. `enable_local_agent_mode` Patch 1b rebased to inject the Linux early-return into `Zce()`; `fix_cowork_linux` Patch A (VM client loader) and Patch C2 (bundle lookup alias) rebased (see below).
- **Tray icon selection refactored:** the win32 `isWin?e=...:e="TrayIconTemplate.png"` ternary became `switch(G1r){case"ico":...case"template-image":...case"png":...}` keyed on a build-time icon-type constant (`G1r="ico"` on Windows builds). `fix_tray_icon_theme` now injects a Linux override after the switch (`process.platform==="linux"&&(e="TrayIconTemplate-Dark.png")`).
- **Sensitive-dirs array** gained two new intervening arrays (`["Scheduled","Artifacts"]`, scheduled-tasks/agents/...) between the win32 block and the old `.zshrc` anchor; `fix_sensitive_dirs_linux` re-anchored on the stable `"PowerShell")]:[]` win32 close.

### Patches fixed (7) + removed (1)

- **`fix_tray_icon_theme`** - rewrote for the new `switch(G1r)` icon selector; injects a post-switch Linux override (forces `TrayIconTemplate-Dark.png`, since the win32 `.ico` files the `"ico"` build-type picks don't ship on Linux). **Note:** trailing `;` on the injected expression is required - it's followed immediately by `const t=...` with no line terminator (ASI does not apply in minified code).
- **`fix_sensitive_dirs_linux`** - re-anchored on `"PowerShell")]:[]` (win32-array close) instead of the now-displaced `.zshrc` next-var.
- **`fix_enterprise_config_linux`** - rebased onto the new `Mei()`/`Rei()` wrapper (captures the registry-reader fn from its `SOFTWARE\Policies` body); applies to `index.js` and `index.pre.js`.
- **`fix_native_frame`** - Patch 2 (setTitleBarOverlay gate) now detects the upstreamed unconditional call and skips without failing; Patches 1 + 3 unchanged.
- **`fix_dispatch_linux`** - Patch C (platform label) and Patch D (telemetry gate) detect their upstreamed forms (ternary returning `"Linux"`; telemetry no longer platform-gated) and skip without failing; A/B/E unchanged.
- **`enable_local_agent_mode`** - Patch 1b (yukonSilver) rebased to inject the Linux early-return into the new `Zce()` delegate-chain (`const A=Q3i();...const e=C3i();if(e.status!=="supported")return AW(e)`), keeping the historical `process.platform` forms as fallbacks. All 25 sub-patches apply.
- **`fix_cowork_linux`** - Patch A (VM client loader) rebased: the old win32 ternary `zo?IM={vm:X}:IM=(await import("@ant/claude-swift"))` became `function d_t(){return tu()?...{vm:qti}...:null}` gated on `tu()` (MSIX/appPath install detection); we widen the gate to `(tu()||process.platform==="linux")`. Patch C2 (bundle lookup alias) detects that the platform-indexed `Io.files[process.platform]` lookup is gone - the only remaining lookup hardcodes `"win32"` (`C3i`), which already gives Linux the win32 bundle, so the linux->win32 alias is now upstream's default; it skips without failing. All 10 sub-patches apply.
- **`fix_office_addin_linux`** - **REMOVED** (obsolete; the connected-file-detection platform gate it widened was dropped upstream - the feature now runs on all platforms gated only on `louderPenguinEnabled`).

### Audits (re-validated against the new bundle)

- **Feature flags:** static registry **37 -> 39** (added `iosSimulatorH264`, `quickEntryGlobalShortcut`; removed none) + 5 async-only (`louderPenguin`/`coworkKappa`/`coworkArtifacts`/`markTaskComplete`/`epitaxyMcpApps`). Function renames: registry `aD()`->`sR()`, async merger `fSA`->`c0A`, prod dev-gate `vR()`->`rM()`, GrowthBook bool reader `dt()`->`Ct()`; electron var `lA` unchanged. **GrowthBook delta vs v1.12603.0:** +3 (`1703762832` onModelRefusalFallback retry [already present in v1.12603.1], `1985784543` an isEnabled gate, `3646818354` shouldKillOnIdlePause), 0 removed. `enable_local_agent_mode` 12-flag override list unchanged - none of the new flags is darwin/win32-gated.
- **Built-in MCP servers:** internal roster unchanged; `registerInternalMcpServer` present. Bundled Microsoft 365 server (`resources/office365-mcp/`) still ships.
- **Platform gates:** darwin 79 -> 77 / win32 141 -> 137 / linux 9 -> 10. The net drop is the upstreamed gates above (dispatch label/telemetry, office-addin, setTitleBarOverlay) collapsing explicit `process.platform` checks. **No new PORTABLE (Linux-compat) opportunity.**
- **ion-dist SPA:** 94 -> 95 MB, 730 JS (unchanged), config chunk `c71860c77-upcFhKtF.js` -> `c71860c77-DXc_sfB9.js`; both `fix_ion_dist_linux.nim` sub-patterns still match (`mountPath` still mac/win-only, platform ternary `_===M.Win32?...win:...mac`). New 3P config keys: Vertex `inferenceVertexProjectId`/`inferenceVertexRegion`/`inferenceVertexWorkforceOidc`/`inferenceVertexWorkforceUserProject`, Gateway `inferenceGatewayBaseUrl`/`inferenceGatewayHeaders`.

### New patch (1)

- **`fix_builtin_mcp_browser_env` - built-in MCP connectors couldn't open a browser for OAuth on Linux ([#139](https://github.com/patrickjaja/claude-desktop-bin/issues/139)).** The Microsoft 365 connector's local sign-in failed with `local_auth_browser_open_failed` / `spawnErrorCode: exit_3` and no browser appeared. Root cause: the built-in MCP host is forked via `utilityProcess.fork` with a **filtered env allowlist** (`vre()`), which on Linux forwards only `["HOME","LOGNAME","PATH","SHELL","TERM","USER"]` - stripping `DISPLAY`, `WAYLAND_DISPLAY`, `XDG_CURRENT_DESKTOP`, `DBUS_SESSION_BUS_ADDRESS`, `BROWSER`, `XDG_DATA_DIRS`, etc. The bundled `office365-mcp.mjs` opens the auth URL with `spawn("xdg-open",[url])` and passes no `env`, so it inherits the stripped environment; `xdg-open`'s `has_display()` is then false, it skips the `x-scheme-handler/https` default-browser resolution, falls through to the text-only browser list, finds none, and exits 3 (`exit_failure_operation_impossible`). The patch widens the Linux allowlist to forward the standard freedesktop / X11 / Wayland session vars, so `xdg-open` inside the MCP process launches the user's default browser exactly as it does from a terminal. Distro- and session-agnostic (only standard env vars; `vre()` forwards each only when set). The win32 branch of the allowlist is untouched. `vre()` is the base env for all stdio MCP server forks (the built-in host plus user-configured stdio servers via `jMt`/`StdioClientTransport`), so the wider session env reaches every one of them - strictly more correct, since it only adds standard vars a terminal-launched process already has. The other `utilityProcess.fork` sites (which pass `{...process.env}`) are unaffected.

### Runtime fix

- **`getSystemInfo` crash on Linux:** v1.13576.0 dropped the `win32`-only guard around the `getWindowsElevationType()` call in `getSystemInfo` (and the `desktop_windows_elevation_detected` telemetry), so it's now invoked on every platform. Our Linux `@ant/claude-native` stub lacked the method -> `TypeError: i.getWindowsElevationType is not a function`, spamming on every Settings/feedback system-info request. Added `getWindowsElevationType: () => "default"` to the stub (`patches/claude-native.js`) - `"default"` is the non-elevated state, matching both call sites' `?? null` / `?? "default"` fallbacks (`can_elevate_to_admin` -> `false` on Linux). Other native methods that lost guards this release (`cuGetOwnBundleId`, `getActiveWindowHandle`) are still safe (darwin-only path / wrapped in try-catch).
- **Remote MCP servers fail with `ERR_MODULE_NOT_FOUND` (issue #140):** connecting a direct/remote MCP server (e.g. atlassian via enterprise.json) crashed the `custom3p-mcp host` utility process immediately - it tried to load `directMcpHost.js` from `resources/locales/app.asar/.vite/build/mcp-runtime/directMcpHost.js`, which does not exist. Root cause: two sidecar loaders build their path as `join(process.resourcesPath,"app.asar",...)`, and `fix_locale_paths` blanket-rewrites every `process.resourcesPath` to `dirname(getAppPath())+"/locales"` - injecting a spurious `locales/` segment before `app.asar`. `fix_0_node_host` already collapsed the same `isPackaged` ternary for nodeHost.js and shellPathWorker.js to `app.getAppPath()`; extended it to also cover the directMcpHost loader (`ohi()`) and the generic worker loader (`l7i()`, used for transcript-search-worker, which had the same latent bug). All four sub-patches now use `[\w$]+` wildcards, capture-group backreferences, and idempotency markers (`fix_0_node_host` is now fully re-run-safe). On Linux the package is always "packaged" and `getAppPath()` already resolves to the real app.asar, so the packaged and non-packaged branches are equivalent.

### Build tooling

- **`build-local.sh` rebuild checksum fix:** the local `claude-desktop-*.tar.gz` is a build artifact regenerated every run (bytes/sha change each build), but makepkg cached it in `cache/` under its download name and re-validated the **stale** cached copy against the freshly-generated `sha256sums` -> `One or more files did not pass the validity check`. The script now purges any cached `claude-desktop-*-linux.tar.gz` before makepkg so it re-copies the fresh artifact; the upstream **electron zip stays cached** (checksummed, reused across builds). Removed the dead `cp` that copied the tarball under a basename makepkg never looked up.
- **CI `test-pkgbuild` Electron-verify fix:** the job sourced `scripts/verify-electron.sh` (added with the shasum checks) but had no `actions/checkout` step, so the script and `.electron-shasums` were absent at runtime -> `scripts/verify-electron.sh: No such file or directory`. Added a checkout step to the job; artifact downloads and the makepkg step are unaffected.

### Docs updated

- `CHANGELOG.md` (this entry), `baseline/CLAUDE_FEATURE_FLAGS.md`, `baseline/CLAUDE_BUILT_IN_MCP.md`, `baseline/ION.md`, `baseline/PLATFORM_GATE_BASELINE.md` refreshed to v1.13576.0. `README.md` patch table - removed `fix_office_addin_linux` row, added `fix_builtin_mcp_browser_env` row, count 50 (50 -> 49 -> 50).

### Security (community audit #137)

- **Electron zip now SHA-256 verified everywhere (was `SKIP`).** Added `.electron-shasums` (per-arch official digests from Electron's `SHASUMS256.txt`, pinned to `.electron-version`), a `scripts/update-electron-shasums.sh` generator/`--check`er, and a sourceable `scripts/verify-electron.sh` (`verify_electron_zip`). Wired into `build-deb.sh`, `build-rpm.sh`, `build-appimage.sh`, the `test-pkgbuild` cache step, and the PKGBUILD (`PKGBUILD.template` + `generate-pkgbuild.sh` now emit real digests so makepkg verifies natively). `lint-scripts` fails the build if `.electron-shasums` drifts from the pinned version. Nix is unaffected (uses nixpkgs Electron). Verified: makepkg reports `electron-...zip ... Passed` on a good build and `FAILED` on a wrong digest.
- **GPG repo signing-key fingerprint published** in `README.md` (`825A 7D15 D78B ABE4 5646  D5DF 3824 09F5 9790 8867`, RSA 4096) so users can verify the APT/DNF key out-of-band.
- **`packaging/apt/install.sh` GPG key hardening:** download the key to a temp file and validate it parses (`gpg --show-keys`) before writing the system keyring, instead of piping `curl` straight into `gpg --dearmor` (guards against a truncated/corrupt download leaving a broken keyring).
- **Documented as non-issues** (in the issue thread): msix integrity rests on TLS - the `.latest` endpoint `hash` is an opaque release ID, not a content digest (no upstream signature to verify); the ydotool `0666` socket lives in user-private `/run/user/$UID` (0700); the Computer-Use TCC/sandbox-ref patches don't weaken a real boundary (macOS-only TCC; Linux genuinely has no VM); the manual CI `download_url` is admin-gated.

## 2026-06-12 (v1.12603.1) - Point release, all 50 patches apply unchanged

### Upstream (v1.12603.1)

- **Point release on v1.12603.0** (+446 bytes, full re-minify of essentially the same code). All 50 patches applied without modification.
- **Static registry renamed:** `sD()` -> `aD()`. All other function names unchanged (`fSA` merger, `vR()` dev-gate, `dt()` flag reader). `[\w$]+` wildcards in patches absorbed the rename.
- **New GrowthBook flag `1703762832`:** gates `onModelRefusalFallback` retry behavior in `AgentModeSessionManager` - when ON, a refusal with `direction:"retry"` triggers a fallback. No platform gate; Linux unaffected.
- **ion-dist config chunk renamed:** `c71860c77-C2vlLTGm.js` -> `c71860c77-upcFhKtF.js` (~307 KB, was ~313 KB). Both `fix_ion_dist_linux.nim` sub-patterns (mountPath mac/win keys, platform ternary) still match. No structural change; file count 730 JS / 978 total (unchanged).
- **Platform gates:** darwin 79 / win32 141 / linux 9 - all identical to v1.12603.0. Zero new gates, zero new PORTABLE opportunities.
- `enable_local_agent_mode.nim` 12-flag override list unchanged; no new darwin/win32-gated features.

### Docs updated

- `baseline/CLAUDE_FEATURE_FLAGS.md` - added v1.12603.1 version history row + new flag `1703762832` catalog entry.
- `baseline/ION.md` - updated last-verified version, config chunk filename, file count.
- `baseline/PLATFORM_GATE_BASELINE.md` - bumped last-audited version and baseline counts.

## 2026-06-11 (v1.12603.0) - Version bump, all 50 patches apply unchanged

### Upstream (v1.12603.0)

- **Version bump:** v1.11847.5 -> v1.12603.0 (~760 builds). Full re-minify - every minified identifier shifted - but zero structural changes hit our patch targets: **all 50 patches applied without modification** (their `[\w$]+` wildcards absorbed the renames). Package built as `claude-desktop-bin-1.12603.0-1-x86_64.pkg.tar.zst`; `node --check` passed on the patched JS (38 `[claude-cu]` markers present).
- **Bundle grew 13.6 -> 15.0 MB (+11%):** the entire growth is a **second vendored copy of `@anthropic-ai/claude-agent-sdk`** (0.3.167 embedded alongside 0.3.170), bringing a ~290-entry `CLAUDE_CODE_*`/`DISABLE_*` env-flag registry module. **Patch-maintenance hazard:** any future patch matching SDK-internal code now has TWO match sites - "exactly 1 match" assertions against SDK code will fail or silently patch only one copy (note added to update-prompt.md).
- **Microsoft 365 MCP server now ships:** `resources/office365-mcp/` (office365-mcp.mjs 6.5 MB + pdfExtractorProcess.mjs + pdf.worker.mjs) is new inside app.asar - the loader existed in v1.11847.5 but the bundle was missing ("not included in this build"). Graph-based Outlook/OneDrive/SharePoint/Teams tools, MSAL auth with encrypted `msal-cache.enc` via `safeStorage`, GovCloud environments, write scopes withheld on public builds (`MCP_GRANTED_DELEGATED_SCOPES`). **No platform gate - works on Linux**; resolved via `app.getAppPath()`, preserved by our repackaging (verified present in the built asar). Worth a runtime smoke test (`safeStorage` without a keyring).
- **New upstream features:** `artifactsPane` feature (new GrowthBook flag `2115990222`, no platform gate - new `claudePagePreview.js` preload embedding claude.ai pages in the preview pane); `device_request_folder_access` remote-device tool with "Always allow this folder on this device" prompts (flag `2745857735`); `oauthScope` passthrough into CLI session env (flag `884132720`); VM optional mounts (value flag `3932491586`, force-OFF upstream). Two new IPC handlers: `ClaudeCode.getPeriodUsage` (CLI usage probe) and `Launch.exportPreview`. Removed: cowork git-init no longer creates an empty initial commit.

### Audits (re-validated against the new bundle)

- **Feature flags:** registry now 37 static + `louderPenguin` async-only = 38 (added `artifactsPane`, removed none). `artifactsPane` is now the FIRST registry key - future `nativeQuickEntry`-anchored searches must re-anchor. `builtinMcpPresets` lost its dev-gate wrapper (now unconditionally supported - upstreamed to all platforms incl. Linux). 4 GrowthBook flags added, 0 removed; new `LC(id,default)` value-with-default reader. Renames: registry `Rw()`->`sD()`, merger `PBA`->`fSA`, prod gate `OS()`->`vR()`, flag reader `lt()`->`dt()`. **`enable_local_agent_mode.nim` needs no changes** - none of the new flags is darwin/win32-gated.
- **Built-in MCP servers:** internal roster unchanged; registration fn `KqA()`->`iAe()`, registry `CT`->`YL`, labels `TUA`->`jVA`, enumerator `J3()`->`s9()`; server-UUID map byte-identical. New doc section for the bundled Microsoft 365 server.
- **Platform gates:** darwin 73->79 / win32 122->141 / linux 5->9 - the entire swing is the duplicated vendored CLI/SDK helper code (which/cross-spawn/isexe/WSL-detect/signal-list duplicates), verified via stable-string counts. Zero new Electron-side platform gates. **No new PORTABLE (Linux-compat) opportunity.**
- **ion-dist SPA:** modest growth (93->94 MB, 715->730 JS, 23->25 CSS); config chunk `c71860c77-BBQ3iytl.js`->`c71860c77-C2vlLTGm.js`; both `fix_ion_dist_linux.nim` sub-patterns still match (`mountPath` still mac/win-only); ternary vars `V`/`E`/`xt`. New Vertex config key `inferenceVertexOAuthLoginHint`. NFC path normalization now darwin-gated upstream (was unconditional - Linux-friendly, no patch impact).
- **claude-cowork-service cross-check:** wire protocol unchanged except Desktop's `spawn` now optionally reads a `failedMounts` array from the response (absent-tolerant - the Go daemon keeps working as-is). Optional follow-ups for that repo: implement `failedMounts` (mount-failure telemetry/UI demotion) and document the pre-existing `pruneSessionCaches` RPC (VMDiskJanitor calls it in both versions; unknown-method null-passthrough covers it).

### Docs updated

- `baseline/CLAUDE_FEATURE_FLAGS.md`, `baseline/CLAUDE_BUILT_IN_MCP.md`, `baseline/ION.md`, `baseline/PLATFORM_GATE_BASELINE.md` - all refreshed to v1.12603.0. `update-prompt.md` - added duplicated-SDK match-site warning. README patch table unchanged (no patch changes).

## 2026-06-10 (v1.11847.5-2) - 2 new patches: Linux memory-pressure metric + suppressed renderer-death logging (#128) + launcher log rotation (#132)

### Issue

- [#128](https://github.com/patrickjaja/claude-desktop-bin/issues/128): `[CliGovernor] memory pressure (critical)` log spam on Linux plus silent renderer "eviction" forcing a claude.ai re-login. Root cause of the spam: Electron's `process.getSystemMemoryInfo().free` is `MemFree` on Linux, which excludes reclaimable page cache. A healthy 32 GB box measured MemFree/MemTotal = 5.3% while MemAvailable/MemTotal = 61.8%, so the governor (warning <5%, critical <2%, 10s poll, `M$r=.05`/`N$r=.02` in v1.11847.5) fires constantly on perfectly healthy systems. The pressure events only log + send telemetry - they never touch the renderer. Separately, the main webview's `render-process-gone` handler early-returns with no log when the reason is `killed`/`clean-exit` or an expected kill is pending - a kernel OOM SIGKILL maps to `killed`, so the renderer death that precedes the re-login was invisible in main.log (the reporter's "no render-process-gone events" proved nothing).

### New patches (2)

- **`fix_cli_governor_memavailable.nim`** - rewrites `getFreeMemoryRatio` to read `MemAvailable`/`MemTotal` from `/proc/meminfo` (clamped with `Math.min(1, ...)`), re-emitting the captured upstream expression verbatim as the fallback if the `/proc` read throws. `require("fs")` is cached by Node's module loader, so the 10s poll costs one ~1.5 KB procfs read. Idempotency marker: `/proc/meminfo` within 200 chars of `getFreeMemoryRatio:`. macOS is unaffected (native pressure events bypass the polling path). Upstream's own MCP timeout diagnostics already compensate with `free + fileBacked` elsewhere - the governor just never got the fix.
- **`fix_renderer_gone_suppressed_log.nim`** - inserts `D.info("Main webview render process gone (suppressed): %o",{reason,exitCode,expectedKills})` inside the early-return branch of the main-webview `render-process-gone` handler, before the counter decrement (`expectedKills > 0` = app-initiated kill via the unresponsive handler; `0` with reason `killed` = external kill, e.g. kernel OOM). All identifiers captured via `[\w$]+` groups; the trailing `"Main webview render process gone: %o"` literal pins the one correct site out of 8 `render-process-gone` registrations. Pure observability - suppression behavior (no reload) unchanged.

### Tooling

- **`scripts/validate-patches.sh`** - added a `nim-dir` branch (copy directory to a temp dir, run the binary on it) and a directory-aware existence check. Previously `fix_ion_dist_linux.nim` always failed standalone validation with "target file not found" because the script `-f`-tested its directory target; suite is now 51/51.

### Not addressed (still open in #128)

- `preferencesChanged` MaxListeners warning - upstream claude.ai web-app bug (the shipped preload's `onPreferencesChanged` correctly returns an unsubscribe closure; the remote web app re-subscribes without cleanup). Trivial magnitude (~KBs per page session); masking it would hide real regressions.
- The re-login mechanism itself - the claude.ai view runs on persistent `session.defaultSession` and the recovery path is a plain `webContents.reload()`, so the web session should survive; needs incident-time evidence from the reporter (asks posted on the issue).

### Verification

- Patch count 48 -> 50; both new patches idempotent (second run exits 0 via marker detection); `node --check` passes on the patched JS; `./scripts/validate-patches.sh` 51/51 green; pure-JS text patches, identical on x86_64 and aarch64.

### Launcher log rotation (#132)

> **Credit:** boommasterxd (Yannick Schäfer) - triaged [#132](https://github.com/patrickjaja/claude-desktop-bin/issues/132) (located the reported awk hang in `aaddrick/claude-desktop-debian`, not this repo) and contributed the rotation fix ([#133](https://github.com/patrickjaja/claude-desktop-bin/pull/133)). Merged after the `-2` release - ships with the next release, not in the v1.11847.5-2 artifacts.

- **Issue:** [#132](https://github.com/patrickjaja/claude-desktop-bin/issues/132): Reported that `_previous_launch_hit_gpu_fatal` hangs the launcher on large log files via an O(n^2) awk scan of the whole `launcher.log` on every startup. **Investigation result:** that function, `setup_logging`, `build_electron_args` and the `~/.cache/claude-desktop-debian/` cache path do not exist anywhere in this repo - they belong to the separate `aaddrick/claude-desktop-debian` project. This launcher writes to `~/.cache/claude-desktop/launcher.log` and only ever reads it via `tail -10` for `--diagnostics`, so the reported O(n^2) hang cannot occur here. The one applicable half of the report - unbounded log growth - did apply: `log()` appended without any size cap.
- **Fix:** **`scripts/claude-desktop-launcher.sh`** - rotate `launcher.log` to `launcher.log.old` once it exceeds 2 MiB, checked once per startup before `log()` is defined. Every step is guarded (`stat` failure -> `0`, numeric regex guard, `mv` failure ignored) so the rotation can never itself prevent Claude from launching.
- **Post-merge fixup:** `_diagnose`'s "Recent launcher log" section now reads across the rotated backup (`cat launcher.log.old launcher.log 2>/dev/null | tail -10 || true`) so the last 10 lines survive a rotation that just happened at startup. The `|| true` is required under the launcher's `set -euo pipefail`: `cat` exits non-zero when one of the files is missing, which is the common state (no `.old` exists before the first rotation) and would otherwise abort `--diagnose` mid-output.

## 2026-06-09 (v1.11847.5) - Version bump, 1 patch fixed for refactored upstream code

> **Credit:** boommasterxd (Yannick Schäfer) independently produced the same update in parallel ([#130](https://github.com/patrickjaja/claude-desktop-bin/pull/130)), reaching identical findings (same `fix_claude_code` getStatus fix, same feature-flag/platform-gate/ion-dist results) and additionally verifying the RPM build on Fedora. The `mountPath` `caption`-key-drop note in `baseline/ION.md` is from his audit.

### Upstream (v1.11847.5)

- **Version bump:** v1.11187.4 -> v1.11847.5 (~660 builds). Full re-minify - every minified identifier shifted. One patch needed a regex update because upstream restructured the code (not just renamed variables); the other 47 patches absorbed the renames via their `[\w$]+` wildcards.

### Patches fixed (1)

- **`fix_claude_code.nim`** (Patch 3, `getStatus()`) - upstream added a second check to the first if-condition: `if(await this.getLocalBinaryPath())` became `if(await this.getLocalBinaryPath()||await this.getHostPreseedInPlacePath())`. The old regex required the bare `getLocalBinaryPath()` call immediately followed by `)return`. New regex captures the whole condition and tolerates an optional run of `||await this.<fn>()` clauses, then re-emits the original condition verbatim in the patched code so the `getHostPreseedInPlacePath()` check is preserved. Patches 1 and 2 (`getHostPlatform`, `getBinaryPathIfReady`) were unaffected.

### No other patch changes needed

- **All 48 patches apply** - package built as `claude-desktop-bin-1.11847.5-1-x86_64.pkg.tar.zst`; `node --check` passed on the patched JS.

### Audits (re-validated against the new bundle)

- **Feature flags:** 3 new static features (`coworkRemoteSessionSpaces`, `coworkBranchSession`, `epitaxyMcpApps`); async merger now 5-way; 8 new GrowthBook flag IDs, 1 removed. `enable_local_agent_mode.nim` needs no changes (`epitaxyMcpApps` intentionally left server-gated - experimental). Function renames: registry `Dw()`->`Rw()`, merger `SBA`->`PBA`, dev-gate `MS()`->`OS()`.
- **Built-in MCP servers:** roster unchanged (22 servers + 4 per-session SDK). Registration fn `uqA()`->`KqA()`, registry `sT`->`CT`, labels `cUA`->`TUA`, enumerator `b3()`->`J3()`.
- **Platform gates:** darwin 72->73 (re-minify noise, both NATIVE - macOS Handoff `setUserActivity` + memory-pressure governor which falls back to `setInterval` polling on Linux), win32/linux unchanged. **No new PORTABLE (Linux-compat) opportunity.**
- **ion-dist SPA:** modest growth (92->93 MB, 706->715 JS chunks); config chunk `c71860c77-CyMvMS7K.js`->`c71860c77-BBQ3iytl.js`. Both `fix_ion_dist_linux.nim` sub-patterns still match (`mountPath` still mac/win-only); no patch change needed.

### Docs updated

- `baseline/CLAUDE_FEATURE_FLAGS.md`, `baseline/CLAUDE_BUILT_IN_MCP.md`, `baseline/ION.md`, `baseline/PLATFORM_GATE_BASELINE.md` - new version-history rows + refreshed stats/counts/minified names.

## 2026-06-06 (v1.11187.4) - Version bump, 2 patches fixed for refactored upstream code

### Upstream (v1.11187.4)

- **Version bump:** v1.10628.2 -> v1.11187.4 (~560 builds). Full re-minify - every minified identifier shifted. Two patches needed regex updates because upstream restructured the code (not just renamed variables); the other 46 patches absorbed the renames via their `[\w$]+` wildcards.

### Patches fixed (2)

- **`fix_utility_process_kill.nim`** - upstream inserted a `r&&this.noteKillOnce(),` statement between `.kill()` and the `\`Killing utiltiy proccess again\`` log call. Old regex required `.kill();[\w$]+.info(\`Killing...` immediately adjacent. New regex tolerates a short run of intervening statements: group 3 is now `;[^\`]{0,80}\.info(\`Killing utiltiy proccess again`. Patched result: `n.kill("SIGKILL");r&&this.noteKillOnce(),D.info(...)`.
- **`fix_asar_folder_drop.nim`** (Patch B, second-instance argv parser) - the `.slice(1).filter(...)` was hoisted into a local var, so the loop changed from `for(const X of Y.slice(1))if(!Z(X))` to `for(const X of <var>)if(!Z(X))`. Rewrote the regex to drop the hardcoded `.slice(1)` and anchor on the trailing `"skill file"` arg for uniqueness (exactly one such loop in the bundle). Patch A (noe file-drop filter) was unaffected. Patched result: `for(const n of r)if(!/\.asar/.test(n)&&!VXr(n)){...`.

### No other patch changes needed

- **All 48 patches apply** - package built as `claude-desktop-bin-1.11187.4-1-x86_64.pkg.tar.zst`; `node --check` passed on the patched JS.

### Semantic verification (not just regex-match)

Traced the **raw unpatched** upstream code around every changed site and the 14 highest-stakes structural patches to confirm intent still holds after the re-minify (a matching regex alone doesn't prove the surrounding logic is unchanged):

- **`fix_utility_process_kill`** - the function has two `.kill()` calls (first SIGTERM via `const i=this.process.kill()`, 5s fallback via `const r=(n=this.process)==null?void 0:n.kill()`). Confirmed our regex matches **only the fallback** (distinct syntactic form), so the first kill stays graceful SIGTERM and only the timeout escalates to SIGKILL. The new `noteKillOnce()` is logging-only and is preserved. Semantics intact.
- **`fix_asar_folder_drop`** - upstream refactored `jXr()` and **added a new pre-filter** `A.slice(1).filter(n=>n.startsWith("-")||resolve(n)!==appPath)`. Verified this does NOT make our guard redundant: upstream only drops the single arg whose resolved path exactly equals `getAppPath()`, whereas our `!/\.asar/.test(n)` rejects any `.asar` path (covers symlinked/non-canonical paths and the case where `getAppPath()` returns the unpacked `app` dir). Our guard sits in the loop condition before the `existsSync(n)->e.push(n)->wQA(e)` dispatch, so a `.asar` arg never reaches the file-drop handler. Still correct defense-in-depth.
- **14 highest-stakes patches verified SOLID** against raw upstream: `enable_local_agent_mode` (25 sub-patches; merger override `{...Dw(),louderPenguin:A,...}` is authoritative), `fix_dispatch_linux`, `fix_cowork_linux` (10 sub-patches), `fix_computer_use_linux`, `fix_tray_dbus`, `fix_quick_entry_position`, `fix_native_frame`(+renderer), `fix_window_bounds`, `fix_locale_paths`, `fix_marketplace_linux`, `fix_startup_settings`, `fix_updater_state_linux`, `fix_vm_session_handlers`, `fix_sensitive_dirs_linux`. Every anchor lands in a semantically correct location.
- **Stale comment fixed:** `enable_local_agent_mode` Patch 1 comment claimed it ungates `chillingSlothFeat + quietPenguin`; in v1.11187.4 `chillingSlothFeat` moved to the non-platform `oW` gate, so only `quietPenguin` (`WEr`) matches here now. Behavior unchanged (Patch 1 already accepts `>=1` matches and Patch 3's merger force-overrides every feature regardless) - updated the comments + the 2-match log label to be version-agnostic.
- **Noted, not changed:** `fix_locale_paths` still does a global replace of all `process.resourcesPath` sites - a long-standing over-broad approach (not a v1.11187.4 regression); the affected non-locale paths are win32/darwin-gated and not exercised on Linux.

### Audit findings

- **Feature flags:** no `enable_local_agent_mode.nim` override changes needed (all 25 sub-patches still match; merger return `{...Dw(),louderPenguin:A,coworkKappa:e,coworkArtifacts:t,markTaskComplete:i}` intact). **1 new static feature** `coworkArtifactPopout:_d` (always supported, no platform gate, no override needed); `bootstrapConfig` changed from `MS()`-gated to bare `_d`. Function renames: registry `Aw()`->`Dw()`, async merger `LCA`->`SBA`, dev-gate `Dm()`->`MS()` (2nd gate `xEr()` for `builtinMcpPresets`), GrowthBook bool reader `It()`->`lt()`, supported constant `Xd`->`_d`, electron var `aA`->`sA`, `louderPenguin` async helper `Fsr()`->`XEr()` (still `darwin||win32` gate, now also reads flag `4116586025`), cowork helper `pRA()`->`mNA()`. **GrowthBook delta** (vs v1.9659.4 baseline, the only local prior bundle): 5 added (`124685897` template-subst, `1323782925` APe qualifier, `1609612026` marketplace install, `2720310975` side-chat tools, `790863764` device_bash), 1 removed (`3638165567`).
- **Built-in MCP:** **no servers added/removed** - identical roster (imagine/visualize/marketplace/skills/radar/echo/Framebuffer/Window Halo, etc.). Registration fn renamed `jHA`->`uqA` (registry obj `sT`, label map `cUA`, enumerator `b3()`). node-pty **1.1.0-beta34** unchanged.
- **Cowork protocol:** **unchanged** - `control_request` 14, `control_response` 46, `sessions-bridge` 3, `environments/bridge` 1, `work/poll` 1, all identical to baseline; 20 `CoworkArtifacts_$_*` IPC handlers byte-for-byte identical (the +8 raw `CoworkArtifacts` occurrences are new log strings, not protocol). **`claude-cowork-service` is NOT affected by this release.**
- **ion-dist (3P config SPA):** still required, applies cleanly. **92 MB / 706 JS / 950 files / 23 CSS** (up from 90 MB / 691 JS / 909 files / 21 CSS - modest growth, no structural refactor). Config chunk `c71860c77-CV0D52ti.js` -> **`c71860c77-CyMvMS7K.js`** (content-hash bump). `mountPath` **still mac/win-only** (no `linux` key, not upstreamed); platform ternary vars this release `K`/`C`/`pt`. Both sub-patterns matched; verified the compiled patch applies (exit 0, 2/2).
- **Platform gates:** darwin **65->72** (+7), win32 **113->122** (+9), linux **5** (unchanged). All new gates classify as NATIVE (path NFC normalization, updater channel msix/squirrel, dock bounce, Mission Control, TouchID, codesign verify, plist/registry reads, endpoint-security SIGKILL classification, dev-only `chrome://inspect` launcher) or STUB/config-gated (chat features gated by config flag, not `process.platform`). **No new PORTABLE (Linux-actionable) gate.** The `louderPenguin` Code-tab gate became async (`XEr()` + flag `4116586025`) but remains PATCHED via the existing override.

## 2026-06-04 (v1.10628.2) - Re-minify point release, all patches clean

### Upstream (v1.10628.2)

- **Version bump:** v1.10628.0 -> v1.10628.2 (webpack re-minify point release on top of v1.10628.0; v1.10628.1 was not observed on the public download channel). **No behavioral change vs v1.10628.0:** same feature-flag architecture, same patch surface, only fresh minified identifiers in a handful of spots.
- **All 48 patches applied without modification** - zero regex changes needed. The flexible `[\w$]+` patterns absorbed every minified rename. `node --check` passed on the patched JS; ion-dist patch matched both sub-patterns; `fix_tray_dbus.nim` this release: tray fn `Y5A`, tray var `VE`.
- **Feature flags unchanged:** still **32 static + `louderPenguin` async-only = 33 total**; identical static feature names (`claudeDesignWindow`/`builtinMcpPresets` both present, none removed); merger return identical (`{...Aw(),louderPenguin:e,coworkKappa:A,coworkArtifacts:t,markTaskComplete:i}` via `Promise.all([Fsr(),pRA(()=>It("123929380")),pRA(()=>It("2940196192")),pRA(()=>It("3732274605"))])`); both new features still in the Zod `.partial()` schema (`...builtinMcpPresets:Mo,surfaceTogglesPreview:Mo,chatTab:Mo,chatCodeExecution:...`).
- **Function names mostly held** (unusually light re-minify): registry `Aw()`, async merger `LCA`, dev-gate `Dm()` (`function Dm(e){return aA.app.isPackaged?{status:"unavailable"}:e()}`, electron var `aA`), `louderPenguin` async helper `Fsr()` (still `darwin||win32` gate), cowork async helper `pRA()`, GrowthBook bool reader `It()`, computer-use Set `MCA` (`new Set(["darwin","win32"])`, `MCA.has(process.platform)`), win32 var `ro`, darwin||win32 var `O$` - **all unchanged from v1.10628.0**. Renamed: supported constant `XQ`->`Xd` (`{status:"supported"}`); chatTab/chatCodeExecution gate fns `R6e`->`R5e` / `M6e`->`M5e`; cowork 5s-delay helper `u9e`->`u6e`; yukonSilver `WjA`->`W8A`; misc `zKA`->`z1A`, `$jA`->`$8A`; tray fn `Y6A`->`Y5A` (`fix_tray_dbus.nim`).
- **No structural changes:** file-level diff vs the installed v1.10628.0 shows only content-hashed renderer asset renames (about/buddy/find_in_page/main/quick) plus the expected patched-vs-raw artifacts (node-pty Linux spawn-helper, `resources/i18n/*.json` are added by the build, not upstream); **IPC `handle()` channel set identical** after normalizing the per-build UUID; **`require()` set identical**; built-in MCP roster unchanged (imagine/visualize/marketplace/skills/radar/echo/Framebuffer/Window Halo); **no cowork protocol changes** (`control_request`/`control_response` 8/7, `sessions-bridge` 3, `environments/bridge` 1, `work/poll` 1, `CoworkArtifacts` 5 - all unchanged); node-pty **1.1.0-beta34** unchanged.
- **GrowthBook:** 68 distinct boolean flag IDs in `It()` calls in the raw v1.10628.2 bundle; all documented key flags present and stable (`123929380`/`2940196192`/`3732274605` cowork, `4116586025` louderPenguin master, `2216414644` dispatch, `2688060585`/`3269331205` autoMode force-ON defaults). No clean prior-version MSIX is served upstream, so a literal old-vs-new flag diff is dominated by our own patch rewrites (`enable_local_agent_mode.nim`/`fix_dispatch_linux.nim` turn several `It("...")` calls into `!0`/`!1` in the installed build); structural flag continuity verified directly in the new bundle instead.
- **ion-dist (3P config SPA):** no structural change - **90 MB / 691 JS / 909 files / 21 CSS** (byte-for-byte counts identical to v1.10628.0). Config chunk `c71860c77-CDhE5jkR.js` -> **`c71860c77-CV0D52ti.js`** (content-hash bump only). `mountPath` **still mac/win-only** (no `linux` key) -> `fix_ion_dist_linux.nim` still required and both sub-patterns matched. Platform enum `Darwin="darwin",Win32="win32",Linux="linux"` intact; only 1 `/Library/Application Support` + 1 `%ProgramFiles%` path (both inside mountPath).
- **Platform gates:** darwin **65**, win32 **113**, linux **5** - **exactly identical to v1.10628.0** (zero swing). The three "not-mac-not-win -> unavailable" gates (`Fsr()` louderPenguin, `Lsr()` quietPenguin inner, `ksr()` cowork architecture check) all map to existing PATCHED rows. **No new PORTABLE (Linux-actionable) gate.**
- **`enable_local_agent_mode.nim` 12-flag override list unchanged** - build applied the patch without modification (12 features overridden, coworkKappa/coworkArtifacts/markTaskComplete/chillingSlothPool flags forced ON).

### No patch changes needed

## 2026-06-03 (v1.10628.0) - 2 new features, all patches clean

### Upstream (v1.10628.0)

- **Version bump:** v1.9659.4 -> v1.10628.0. Feature-flag architecture and patch surface structurally unchanged: minified-identifier renames, 2 new static features, and a GrowthBook flag delta.
- **All 48 patches applied without modification** - zero regex changes needed. The flexible `[\w$]+` patterns absorbed every minified rename. Build sub-pattern health verified in the build log: **166x `[OK]`, 0x `[FAIL]`** (the single `0 matches` is the explicitly `(optional)` `hardcoded electron paths` sub-pattern). `node --check` passed on all patched JS; ion-dist patch matched both sub-patterns (`[OK] org-plugins linux path`, `[OK] mount path platform ternary`); node-pty + spawn-helper rebuilt for Linux (ELF x86-64); RPM built successfully on Fedora.
- **2 new static feature flags** (32 static + `louderPenguin` async-only = **33 total**, was 31):
  - `claudeDesignWindow` - `claudeDesignWindow:XQ` in the registry (always `{status:"supported"}`, **no platform gate**, no dedicated renderer-window directory). Linux-clean, no patch needed.
  - `builtinMcpPresets` - `builtinMcpPresets:Dm(()=>XQ)` (**dev-gated** via the production wrapper -> `{status:"unavailable"}` in all packaged builds, on every platform). Gates the built-in MCP server preset list (e.g. **Microsoft 365 / `m365`**, `https://microsoft365.mcp.claude...`). STUB-class (disabled on all OSes), not a Linux exclusion - no patch needed.
  - **No features removed.** All 30 static features from v1.9659.4 retained; `chatTab`/`surfaceTogglesPreview`/`chatIn3p`/`chatCodeExecution` all still present. Both new features are in the Zod `.partial()` validation schema (`...builtinMcpPresets:Mo,surfaceTogglesPreview:Mo,...).partial()`).
- **Function renames** (re-minify): static registry `Yp()`->`Aw()`, async merger const `IlA`->`LCA` (still `{...Aw(),louderPenguin:e,coworkKappa:A,coworkArtifacts:t,markTaskComplete:i}` via `Promise.all([Fsr(),pRA(()=>It("123929380")),pRA(()=>It("2940196192")),pRA(()=>It("3732274605"))])`), dev-gate wrapper `um()`->`Dm()` (`function Dm(e){return aA.app.isPackaged?{status:"unavailable"}:e()}`, electron var `aA` unchanged), `louderPenguin` async helper `Frr()`->`Fsr()` (still `darwin||win32` gate, `unavailable` on Linux), `quietPenguin` inner `Lsr`, cowork async helper `V0A`->`pRA`, GrowthBook bool reader `Bt()`->`It()`, supported constant -> `XQ` (`{status:"supported"}`), computer-use Set `rlA`->`MCA` (`new Set(["darwin","win32"])`, `MCA.has(process.platform)`), platform vars `Or`/`mo`/`P3` -> `Yr`(darwin)/`ro`(win32)/`O$`(darwin||win32), `fix_tray_dbus.nim` this release: tray fn `Y6A`, tray var `VE`.
- **GrowthBook flags: ~17 newly present, 3 removed** (empirical delta of the **v1.9659.4 install binary** vs the fresh **v1.10628.0** binary; each add/remove confirmed by a **whole-bundle raw presence-check across all `.vite` chunks** - not just call-site grep in `index.js` - so a flag merely moving between chunks is not miscounted as new/removed). Newly present and traced: `124685897` (template-substitution gate, `ru()`), `1609612026` (marketplace install/migration path), `2143883161` (`/code/` deep-link route gate), `2720310975` (side-chat allowed tools), `2688060585`+`3269331205` (`autoModeEnabled` force-ON defaults, `Sa(!0)`); newly present (documented-historical flags re-appearing): `1129419822`, `1496676413`, `1824824999`, `2067027393`, `2114777685`, `2192324205`, `2204227020`, `245679952`, `2800354941`, `3444158716`, `4274871493`. Removed (absent in new): `3242661803`, `3638165567`, `3858743149` (maxThinkingTokens). **Caveat:** upstream serves no prior-version MSIX, so the only available "old" binary is the patched v1.9659.4 install; 3 force-ON flags our patches rewrite (`1992087837`, `2216414644`, `3732274605`) were excluded as patch artifacts. Several "new" IDs are historical flags that were tree-shaken out of v1.9659.4 and re-included here, not brand-new concepts.
- **`enable_local_agent_mode.nim` 12-flag override list unchanged** - all forced flags (`123929380`, `2940196192`, `1992087837`, `3732274605` + the 12 feature overrides) still exist in the new bundle; the 2 new features don't gate any Linux Cowork/Code/Agent-Mode path (`claudeDesignWindow` is ungated, `builtinMcpPresets` is dev-gated on all platforms). Build applied the patch without modification.
- **ion-dist (3P config SPA):** minor growth, no structural refactor - **90 MB** (was 88), **691 JS** (was 682), **909 files** (was 899), 21 CSS unchanged. Config chunk `c71860c77-BOyfE2Py.js` -> **`c71860c77-CDhE5jkR.js`** (content-hash bump). `mountPath` **still mac/win-only** (no `linux` key) -> `fix_ion_dist_linux.nim` still required and both sub-patterns matched. Platform enum `Darwin="darwin",Win32="win32",Linux="linux"` intact.
- **Platform gates:** darwin 64->65, win32 112->113, linux 5 (unchanged). The +1/+1 swing is re-minify/refactor noise: the 2 new features are **not** platform-gated, and every listed darwin/win32 gate maps to NATIVE (TouchID, codesign, ESF endpoint-security, `getSystemVersion`, NFC normalization, efivars), a platform-var declaration, or an already-Linux-handled else-branch. **No new PORTABLE (Linux-actionable) gate.**
- **Built-in MCP servers:** roster unchanged (imagine/visualize/marketplace/skills/radar/echo/Framebuffer/Window Halo present; office/browser-tools/buddy targeted by their Linux patches, all applied cleanly). The internal-registration function name (`LYA()`-line) was **not** separately re-verified this release - quick anchors didn't resolve and `registerInternalMcpServer` appears only as a context-bridge method key, not a verifiable registration call; low-risk for a roster-stable release. The only MCP-adjacent addition is the `builtinMcpPresets` **preset** list (m365 etc.), not a new internal server.
- **No structural changes:** identical renderer windows (about/buddy/find_in_page/main/quick) and main-process chunks; IPC is interface-based RPC (`CoworkArtifacts` etc.), no flat-channel additions; Electron **41.6.1** and node-pty **1.1.0-beta34** unchanged.
- **No cowork protocol changes** - `control_request`/`control_response` (8/7 refs), `sessions-bridge`, `environments/bridge`, `work/poll` all present and unchanged; **claude-cowork-service not affected**.

### No patch changes needed

## 2026-06-02 (v1.9659.4) - Point release on v1.9659.2, all patches clean

### Upstream (v1.9659.4)

- **Version bump:** v1.9659.2 -> v1.9659.4 (webpack re-minify point release - fresh identifiers, no behavioral change vs v1.9659.2). v1.9659.3 was not observed on the public download channel (the version API only serves `latest`).
- **All 47 patches applied without modification** - zero regex changes needed. The flexible `[\w$]+` patterns absorbed every minified variable rename, including `fix_tray_dbus.nim` (this release: tray fn `Jfi`, tray var `RQ`, menu var `mm`). JS syntax valid (`node --check`) on the patched bundle, RPM built successfully on Fedora.
- **Same 31 feature flags** as v1.9659.2 (30 static + `louderPenguin` async-only): exact same 30 static feature names, `chatTab`/`surfaceTogglesPreview` still the 2 newest, no features added or removed.
- **Function renames vs v1.9659.2** (re-minify only): static registry `xp()`->`Yp()`, async merger `olA`->`IlA` (still `{...Yp(),louderPenguin:e,coworkKappa:A,coworkArtifacts:t,markTaskComplete:i}` via `Promise.all([Frr(),V0A(()=>Bt("123929380")),V0A(()=>Bt("2940196192")),V0A(()=>Bt("3732274605"))])`), dev-gate wrapper `Em()`->`um()` (`function um(e){return aA.app.isPackaged?{status:"unavailable"}:e()}`, electron var `aA` unchanged), `louderPenguin` async helper `wrr()`->`Frr()`, cowork async helper `V0A` (`Frr()` keeps the `darwin||win32` gate). GrowthBook bool reader `Bt()` unchanged. Computer-use Set `XEA`->`rlA` (`new Set(["darwin","win32"])`, checked via `rlA.has(process.platform)`).
- **71 GrowthBook flag IDs** unchanged vs v1.9659.2. Note: upstream no longer serves prior-version MSIX metadata, so the flag-ID set was re-confirmed against the fresh v1.9659.4 binary and matches the documented count.
- **ion-dist (3P config SPA):** byte-identical to v1.9659.2 - config chunk still `c71860c77-BOyfE2Py.js`, main `index-C_tZnXTW.js`, 88 MB (682 JS / 21 CSS / 899 files), `mountPath` still mac/win-only (no `linux` key), `fix_ion_dist_linux.nim` still required and both sub-patterns matched (`[PASS]`).
- **Platform gates:** darwin 60->64, win32 111->112, linux 5 (unchanged). The feature registry is byte-identical (same 30 static feature names), so there is **no new feature-flag-borne gate**, and the listed darwin/win32 gates still map to NATIVE / STUB / PATCHED in `baseline/PLATFORM_GATE_BASELINE.md`. **No new PORTABLE (Linux-actionable) gate.** The exact cause of the +4/+1 literal `process.platform===` count delta (spanning the .2 -> .4 jump) can't be pinned to a specific mechanism without an old-binary diff, since upstream no longer serves prior-version MSIX.
- **Built-in MCP servers:** all MCP Linux patches (office, browser-tools, imagine, marketplace, buddy-BLE) applied cleanly, so the code structures they target still exist. The full server roster was **not separately re-enumerated** this release (the internal-registration anchor changed shape and a quick grep returns tool names, not server names); a deep MCP re-audit was deferred as low-risk for a re-minify point release.
- **`enable_local_agent_mode.nim`** 12-flag override list unchanged - the build applied it without modification.

### No patch changes needed

## 2026-06-01 (v1.9659.2) - Point release on v1.9659.1, all patches clean

### Upstream (v1.9659.2)

- **Version bump:** v1.9659.1 -> v1.9659.2 (webpack re-minify point release - fresh identifiers, no behavioral change vs v1.9659.1)
- **All 47 patches applied without modification** - zero regex changes needed. Flexible `[\w$]+` patterns absorbed every minified variable rename, including `fix_tray_dbus.nim` (this release: tray fn `G9A`, tray var `PE`). JS syntax valid (`node --check`) on all targets.
- **Same 31 feature flags** as v1.9659.1 (30 static + `louderPenguin` async-only): `chatTab`, `surfaceTogglesPreview` still the 2 newest, no features added or removed.
- **Function renames vs v1.9659.1** (re-minify only): static registry `Yp()`->`xp()`, async merger `slA`->`olA`, production gate `lm`->`Em()` (`function Em(e){return aA.app.isPackaged?{status:"unavailable"}:e()}`, electron var `aA`), `louderPenguin` async helper -> `wrr()`. GrowthBook bool reader `Bt()` and computer-use Set `XEA` (`new Set(["darwin","win32"])`, checker `AlA()`) unchanged from v1.9659.1.
- **ion-dist (3P config SPA):** unchanged from v1.9659.1 - config chunk still `c71860c77-BOyfE2Py.js` (21 sub-chunks, main `index-C_tZnXTW.js`), 88 MB, `mountPath` still mac/win-only (no `linux` key), `fix_ion_dist_linux.nim` still required and both sub-patterns matched.
- **Built-in MCP servers:** roster unchanged from v1.9659.1. Server-UUID map present (renderer var `mL`); `ios_simulator`/`android_emulator`/`echo` still reserved/inactive labels (no server implementation).
- **No GrowthBook flag changes** vs v1.9659.1. Note: upstream no longer serves prior-version MSIX metadata, so the flag-ID delta was re-confirmed against the v1.9659.1 doc baseline rather than a fresh binary diff.

---

## 2026-05-28 (v1.9659.1) - All patches clean, no new platform gates, no Linux patch needed

### Upstream (v1.9659.1)

- **Version bump:** v1.9255.2 -> v1.9659.1 (~400 builds)
- **All 47 patches applied cleanly** - zero failures, no regex changes needed. The flexible `[\w$]+` patterns absorbed every minified variable rename automatically. No new and no changed Linux patch required.
- **2 new feature flags** (30 static, was 28; +`louderPenguin` async-only = 31 total):
  - `surfaceTogglesPreview` - dev-gated via `PM()` production gate, always `unavailable` in production
  - `chatTab` - 3p-bootstrap-gated (`aze()` = `desktopBootFeatures.chatIn3p.status==="supported"` && `chatTabEnabled===true`), only active in third-party whitelabel builds; does not replace the Code tab (`louderPenguin`) or Chat
- **No feature flags removed.** All 28 static features from v1.9255.2 are still present.
- **Feature flags - function renames** (webpack re-minify only): static registry `Yp()` (was `Gp()`), async merger `slA` (was `mEA`/`pEA`), GrowthBook bool reader `Bt` (was `Ct`), async helper `x0A` (was `A0A`), `PM()`-gate wrapper `lm` (was `wD`), supported constant `Ww` (was `_M`)
- **No GrowthBook flag changes** - 71 boolean flag IDs identical to v1.9255.2 (clean diff, verified against freshly extracted old bundle). One new numeric remote-config value `1629866860` (claude_code session limit, read via `ad()` - not a boolean toggle, not flag-relevant)
- **`enable_local_agent_mode.nim` unchanged** - the 12-flag override list stays correct (the 2 new features are dev-/3p-gated and don't block the Linux Cowork/Code/Agent-Mode paths we force-enable). Validated 25/25 sub-patches, all overridden flags still in the Zod `.partial()` schema, `node --check` OK
- **15 new IPC handlers** (all platform-neutral, no Linux implementation needed): `ClaudeAiImport_*` (OAuth import of claude.ai data: `startAuth`/`runImport`/`getAuthState`/`clearAuth`/`isAvailable`/`reopenAuthTab` + `onAuthStateChange`/`onAuthUserCode` events), `Custom3pSetup_*` (`signInWithAnthropicApi`/`applyAnthropicApiShortcut`), `ClaudeCode_setEnableWorkflows`, `CoworkArtifacts_setArtifactLastModifiedSession`, `Launch_loadFramePreview`, `LocalAgentModeSessions_grantRemoteSessionFolder`, `LocalSessions_getSessionMediaStreamUrl`
- **MCP:** registration function renamed `HHA()` (was `KPA()`), mcp-registry const `mlA` (was `OEA`). **Server roster and tool sets unchanged.** New static `yL` server-UUID map that feeds `server_uuid` into the existing internal-tool telemetry. Three reserved/inactive labels in the map: `ios_simulator` and `android_emulator` (new, no server implementation yet - precursors for future MCP servers), plus `echo`
- **ion-dist SPA:** config chunk `c71860c77-BOyfE2Py.js` (was `c71860c77-DFJHDHrp.js`), 88 MB total (was 87 MB), file counts unchanged (682 JS, 21 CSS, 899 total). `mountPath` is still mac/win only (no `linux` key) - `fix_ion_dist_linux.nim` is still required; both sub-patterns matched ([PASS]). No new platform gates, plugin/config keys unchanged
- **New OS detection** (`ZEA()`): returns `macos`/`windows`/`wsl`/`linux` with proper `/proc/version` WSL sniffing; feeds Claude Code managed-settings path resolution (Linux/WSL falls through to `/etc/claude-code` via the default branch). Linux-clean, no patch needed (`fix_enterprise_config_linux.nim` already covers the consumer paths)
- **macOS/Windows-only upstream features** (Linux-irrelevant, no patch needed): tear-off halo overlay, Cowork VM virtualization (`@ant/claude-swift` entitlement, `secureVmFeaturesEnabled`), device simulator panel, native QuickEntry dictation. New win32-only gates are child-process kill (Linux takes the `SIGTERM` else-branch) and WSL settings inheritance
- **No cowork protocol changes** - `control_request`/`control_response` event-stream proxy unchanged, claude-cowork-service not affected
- **Electron** v41.6.1 and **node-pty** 1.1.0-beta34 - unchanged from v1.9255.2

### No patch changes needed

All 47 Nim patches (44 on `index.js`, 1 on `mainView.js`, 1 on `MainWindowPage-*.js`, 1 ion-dist `nim-dir`) applied without modification, plus the `claude-native.js` replace patch. The flexible regex patterns (`[\w$]+` for minified identifiers) absorbed all upstream variable renames automatically. JS syntax valid (`node --check`) on all targets.

---

## 2026-05-27 (v1.9255.2)

- **Version bump:** v1.8555.2 -> v1.9255.2
- **2 new feature flags:** `chatIn3p`, `chatCodeExecution` (29 total, was 27)
- **Patch fix:** `fix_tray_dbus.nim` rebased for merged variable declarations (#109 by @boommasterxd)
- All other 46 patches applied without modification
- **AppImage: auto-register `claude://` protocol handler** (fixes #111, reported by @vastworks) - OAuth sign-in now works on immutable distros (Bazzite, Silverblue, SteamOS). Launcher auto-registers the protocol handler on every AppImage launch. New `--integrate` / `--unintegrate` subcommands for manual control. Also adds `--no-sandbox` for AppImage X11 sessions

---

## 2026-05-23 (v1.8555.2) - All patches clean, new upstream features, Computer Use toggle fix

### Upstream (v1.8555.2)

- **Version bump:** v1.8089.1 -> v1.8555.2
- **All patches applied cleanly** - zero failures, no regex changes needed. Flexible `[\w$]+` patterns absorbed all minified variable renames.
- **3 new feature flags** (27 total, was 25):
  - `tearOffHalo` - macOS 13+ only, visual halo overlay behind controlled windows (uses `@ant/claude-swift`)
  - `grandPrixRequest` - macOS only, device pairing service request availability
  - `bootstrapConfig` - dev-gated (PM() production gate), bootstrap config access
- **New MCP server: "Window Halo"** - macOS-only, hardcoded disabled. Tools: `halo_attach`, `halo_detach` for visual window highlighting
- **Office add-in no longer an MCP server** - functionality moved to IPC-only bridge pattern (`focusOfficeDocument`, `focusBrowserTab`, etc.)
- **New MCP tools** in existing servers:
  - `mcp-registry`: `list_connectors` (lists installed connectors)
  - `plugins`: `list_plugins` (lists installed plugins)
  - `skills`: `suggest_skills` (renders addable skills widget)
  - `cowork`: `list_artifacts`, `read_widget_context` (artifact listing and widget context reading)
- **Operon fully removed** - zero references remain; startup cleanup paths still delete old caches
- **New GrowthBook flags:**
  - Boolean `434204418` (MCP connection non-blocking mode)
  - Listeners `4150329283` (cloud sync drive detection), `2358734848` (hardware buddy)
  - Removed: `658929541`, `2815031518` (setModel buffer checks)
- **New CLAUDE_CODE env vars:** `CLAUDE_CODE_ENABLE_XAA`, `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`, `CLAUDE_CODE_DISABLE_AGENTS_FLEET`, `CLAUDE_CODE_DISABLE_AGENT_VIEW`, `CLAUDE_CODE_ENABLE_FINE_GRAINED_TOOL_STREAMING`, `CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING`, `CLAUDE_CODE_SUBAGENT_MODEL`, `CLAUDE_CODE_RATE_LIMIT_TIER`, `CLAUDE_CODE_CERT_STORE`, `CLAUDE_CODE_CLIENT_CERT`, `CLAUDE_CODE_CLIENT_KEY`, `CLAUDE_SESSION_INGRESS_TOKEN_FILE`, and more
- **New ANTHROPIC env vars:** `ANTHROPIC_FOUNDRY_API_KEY`, `ANTHROPIC_FOUNDRY_BASE_URL`, `ANTHROPIC_FOUNDRY_RESOURCE`, `ANTHROPIC_SERVICE_ACCOUNT_ID`
- **ion-dist SPA:** 13 new config keys including Bedrock SSO support (`inferenceBedrockSsoStartUrl`, `inferenceBedrockSsoRoleName`, `inferenceBedrockSsoRegion`, `inferenceBedrockSsoAccountId`), credential helpers (`inferenceCredentialKind`, `inferenceCustomHeaders`), gateway auth (`inferenceGatewayOidc`, `inferenceGatewayApiKey`), Foundry (`inferenceFoundryApiKey`), and org banners (`banner.enabled`, `banner.text`)
- **ion-dist bundle:** 667 JS files (was 652), 22 CSS (was 21), 87 MB total (was 86 MB). ZST compressed variants remain removed
- **Voice onboarding audio:** full set of voice onboarding MP3s bundled in ion-dist (`airy`, `buttery`, `glassy`, `mellow`, `round` voices with intro/final/recommendations/pre-voice/pre-recommendations tracks, plus selection samples and SFX)
- **New value/object flag reader split:** `Lh()` for simple values, `Pr()` for structured object reads (was unified in `OQ()`)
- **Session config changes:** removed `artifactMcpConcurrencyLimit` and `artifactSampleConcurrencyLimit` keys; scheduled tasks gained `scheduledTaskOfflineGateEnabled`
- **Feature flags:** function names renamed - `Np()` (static, was `eD()`), `SIA` (async, was `UcA`), `PM()` (gate, was `Nb()`), `wt()` (reader, was `St()`), `Bm()` (listener, was `AS()`)
- **No new platform gates** blocking Linux
- **Electron:** v42.0.0 (check package.json - renderer reports 41.6.1 in extracted bundle but build uses 42.0.0)

### Computer Use toggle fix (#102)

- **Computer Use toggle now works on Linux** - Patch 12 in `fix_computer_use_linux.nim` previously unconditionally bypassed the `chicagoEnabled` preference check. Now reads the user's preference (defaulting to enabled when unset), so users who see the toggle via GrowthBook rollout can actually disable Computer Use.

### No other patch changes needed

All 47+ Nim patches applied without modification. The flexible regex patterns (`[\w$]+` for minified identifiers) absorbed all upstream variable renames automatically.

---

## 2026-05-20 (v1.8089.1) - Point release, integrated titlebar, cowork graceful degradation, landing page, DEB822, build improvements

### Upstream (v1.8089.1)

- **Version bump:** v1.8089.0 -> v1.8089.1
- **All patches applied cleanly** - zero failures, no regex changes needed
- **New upstream: musl/glibc detection** (`bKi()` function) - Linux improvement: properly detects musl vs glibc runtime for `claude-agent-sdk` binary selection
- **New upstream: `getRunningLocalSessions` IPC handler** - auto-updater checks for running cowork/dispatch sessions before applying updates
- **New upstream strings:** OIDC federation env vars (`ANTHROPIC_IDENTITY_TOKEN`, `ANTHROPIC_FEDERATION_RULE_ID`, etc.), device attestation statuses, "claude-mythos-preview" model reference, `CLAUDE_CODE_USE_COWORK_PLUGINS` env var, `ccRemoteControlDefaultEnabled` preference
- **ion-dist SPA:** code unchanged from v1.8089.0 - only change is removal of 704 `.zst` compressed file variants
- **sqlite-worker removed** from upstream build
- **Renderer assets deduplicated** (build tooling cleanup)
- **Feature flags:** identical to v1.8089.0 - same 25 features, same function names (`eD`, `UcA`, `Nb`, `St`, `AS`), same 60 boolean + 5 listener GrowthBook flags
- **No new platform gates** blocking Linux

### Integrated titlebar on Linux

- **Linux now uses the Windows-style integrated titlebar** (`frame:false` + `titleBarOverlay` themed via Anthropic's own background helper, theme-aware) instead of the native frame. Opt out with `CLAUDE_NATIVE_TITLEBAR=1` or the launcher flag `--native-titlebar`. Quick Entry is unaffected.
- New patches: `fix_native_frame.nim` (main process, conditional window options + theme-update gate + opaque overlay color in integrated mode) and `fix_native_frame_renderer.nim` (collapses the upstream `nc-drag` div in `MainWindowPage-*.js` so it no longer absorbs pointer events over the UI buttons).
- Contributed by [@boommasterxd](https://github.com/boommasterxd) ([#100](https://github.com/patrickjaja/claude-desktop-bin/pull/100)).

### Cowork graceful degradation

- **Cowork preamble** now detects socket availability at startup and logs a helpful message with install link when the cowork service is not running.
- **Event subscription guard** (Patch H): skip `createConnection` call when the cowork socket is absent, with a lazy 60s retry that auto-connects once the service appears.
- **Error message URLs** now include full `https://` prefix for clickability.

### Patch fix: restore fix_ion_dist_linux

- **`fix_ion_dist_linux.nim` restored** - the v1.8089.0 update incorrectly claimed Anthropic upstreamed Linux support for the ion-dist 3P config SPA. Verification against the **unpatched** MSIX shows: only the file manager label ("Show in file manager") was upstreamed. The `mountPath` object still lacks a `linux` key, and the platform ternary still falls back to the macOS path on Linux. Both sub-patches are still needed.
- **Regex updated** for v1.8089.0 minified variable names: ternary pattern now uses `[\w$.]+ ` wildcards instead of hardcoded `r`/`t` variable names (v1.8089.0 uses `C===V.Win32?Ve.mountPath.win:Ve.mountPath.mac`).

### APT repo: DEB822 format

- **APT install script now uses DEB822 `.sources` format** instead of legacy one-line `.list` format ([#101](https://github.com/patrickjaja/claude-desktop-bin/issues/101))
- `install.sh` creates `/etc/apt/sources.list.d/claude-desktop.sources` with structured `Types`/`URIs`/`Suites`/`Signed-By`/`Architectures` fields
- **Migration:** re-running `install.sh` automatically removes the old `claude-desktop.list` to prevent duplicate APT entries
- **Manual setup docs** (`packaging/apt/index.html`) updated to match
- Compatible with all supported distros (Debian 11+, Ubuntu 22.04+) - DEB822 has been supported since APT 1.1

### Promotional landing page

- **New static landing page** (`site/index.html`) replaces the minimal APT setup guide at the gh-pages root
- Single-file HTML/CSS/JS - no build step, no framework dependencies
- Dark theme with violet accent, responsive design (mobile/tablet/desktop)
- **UA-based distro detection:** hero terminal and install tabs auto-select the right commands based on visitor's OS
- Sections: hero, tabbed quick-install (Arch/Ubuntu/Fedora/Nix/AppImage), 12-card feature grid, distro+arch compatibility matrix, session type table, Cowork Service (native vs KVM), footer with live badges
- No screenshots included (upstream UI is copyrighted)
- CI change: `build-and-release.yml` now copies `site/index.html` instead of `packaging/apt/index.html` to gh-pages root
- **No impact on package repos** - `deb/`, `rpm/`, `badges/`, `install.sh`, `install-rpm.sh`, `gpg-key.asc` paths all untouched

### Build improvements

- **Smoke tests skipped by default** in all local build scripts (`build-local.sh`, `build-ubuntu-local.sh`, `build-fedora-local.sh`). Pass `--smoke-test` to opt in. CI is unaffected - smoke tests still run there automatically.
- **Electron zip cached across Arch builds** - `build-local.sh` now uses `SRCDEST` to cache `electron-v*.zip` in `cache/`, avoiding ~120MB re-download on every build.
- Removed redundant `--no-smoke-test` flag (default is now skip).
- Updated docs: `CLAUDE.md`, `update-prompt.md`, issue template.

### Update workflow distro-agnostic

- **Issue template, update-prompt, CC prompt** now show build commands for all supported distros (Arch, Ubuntu/Debian, Fedora/RHEL) instead of hardcoding `./scripts/build-local.sh` (Arch-only)
- **Stale extraction paths** replaced: `Claude-Setup-x64.exe` / Squirrel nupkg references updated to `Claude.msix` extraction in issue template, update-prompt.md, and themes/README.md

---

## 2026-05-19 - Enhanced version-check issue template with Linux compatibility checklist

- **Version-check workflow** now creates comprehensive issues with:
  - Copy-paste Claude Code update prompt (injected from `UPDATE-PROMPT-CC-INPUT-MANUAL.md`)
  - Linux compatibility reference tables (5 session types, 7 distros/archs)
  - Full update checklist with dedicated Linux compatibility analysis step
  - Collapsible quick reference commands for platform gate diffs, flag audits
- **New file:** `.github/issue-templates/new-version-body.md` - Markdown template with `{{UPSTREAM}}`, `{{RELEASED}}`, `{{REPO}}`, `{{CC_PROMPT}}` placeholders rendered at workflow runtime
- **UPDATE-PROMPT-CC-INPUT-MANUAL.md** - converted code blocks to indented style (fence-safe for embedding)

---

## 2026-05-19 (v1.8089.0) - Upstream update, ion-dist upstreamed, 12 new flags, Chrome integration, sandbox dirs

- **Version bump:** v1.7196.0 -> v1.8089.0
- **4 patches refreshed** for new minified variable names:
  - `enable_local_agent_mode.nim` - upstream added a compound `&&process.platform!=="win32"` check to the `quietPenguin` inner function (`A5i()`); made regex optional. Async merger terminator changed from `;` to `,` (comma-separated const); updated to match both.
  - `fix_marketplace_linux.nim` - upstream changed scope normalization from a `push(...);continue` loop to a `return` expression. Added new regex for the return-style pattern, old push-style kept as fallback.
  - `fix_tray_dbus.nim` - tray function name `i$A` contains `$` (regex metacharacter). Added `escapeRe()` helper; updated all dynamically-constructed regexes to escape `$`. Also updated listener pattern to handle `zf.on("menuBarEnabled",...)` prefix object.
  - `fix_imagine_linux.nim` - added sub-patch C to force-enable `2204227020` (Visualize in CCD sessions). Total sub-patches: 2 -> 3.
- **1 patch simplified (upstream change):**
  - `fix_office_addin_linux.nim` - office-addin MCP server platform gate `(darwin||win32)&&louderPenguinEnabled` was **removed upstream**. Patches A (isEnabled) and B (init block) are no longer needed. Patch C (connected file detection) remains. Reduced from 3/3 to 1/1 expected patches.
- **1 patch incorrectly removed** (restored in 2026-05-20 fix):
  - `fix_ion_dist_linux.nim` - was removed claiming Anthropic upstreamed Linux support, but only the file manager label was upstreamed. `mountPath` linux key and platform ternary still need patching. See 2026-05-20 entry.
- **1 new patch added:**
  - `fix_sensitive_dirs_linux.nim` - adds Linux-specific sensitive directories to the sandbox protection array: `.local/share/keyrings` (GNOME/KDE credential storage), `.pki` (NSS certificate database), `.config/autostart` (XDG autostart entries). The upstream array had macOS and Windows entries but no Linux-specific ones.
- **12 new GrowthBook flags force-enabled** for Linux (in `enable_local_agent_mode.nim` + `fix_imagine_linux.nim`):
  - High priority: `1129419822` (ENABLE_TOOL_SEARCH auto), `2192324205` (tool use result formatting), `2800354941` (deterministic sorting), `4274871493` (plugin enabled state fetch)
  - Medium priority: `2204227020` (Visualize in CCD sessions - in `fix_imagine_linux.nim`), `2976814254` (Claude Preview dev server), `2067027393` (canLaunchCodeSession), `3246569822` (canSaveSkill)
  - Also enabled: `245679952` (suggestSkills default), `1496676413` (SSH remote MCP/plugin), `1824824999` (consolidate-memory v2), `2114777685` (cowork onboarding)
- **Chrome browser integration improved** (`fix_browser_tools_linux.nim`, 3 new sub-patches):
  - **Chrome user data dir detection** (`O2A` function) - returned `[]` on Linux, breaking extension detection and file watching. Added paths for Chrome (`~/.config/google-chrome`), Chromium (`~/.config/chromium`), Brave (`~/.config/BraveSoftware/Brave-Browser`), Vivaldi (`~/.config/vivaldi`), Opera (`~/.config/opera`). Edge excluded (no Linux version).
  - **Chrome extension auto-install** (`vkr` function) - returned "Unsupported platform" error on non-darwin. Added Linux support: writes External Extensions JSON to both `~/.config/google-chrome` and `~/.config/chromium` directories.
  - **Chrome DevTools opener** (`YOr` function) - had handlers for darwin (`open -a`) and win32 (`start chrome`) but none for Linux. Added `xdg-open "chrome://inspect"` handler.
- **All other patches applied cleanly** without modification
- **Function renames (minification changes):**
  - `pw()`->`eD()` (static registry), `woA`->`UcA` (async merger), `DT()`->`Nb()` (production gate)
  - `pt()`->`St()` (flag reader), `Cm()`->`AS()` (listener)
  - `or`->`Lr` (darwin), `fn`->`Io` (win32), `OiA`->`pj` (darwin||win32)
  - `QoA`->`NcA` (computer-use Set), `saA`->`C5` (supported constant)
- **GrowthBook flags upstream:** 60 boolean (`St()`), 5 listeners (`AS()`). 7 new flags added, 8 removed.
  - New upstream: `1129419822`, `1496676413`, `2049450122`, `2192324205`, `245679952`, `2800354941`, `4274871493`
  - Removed upstream: `982691970`, `1802019210`, `2216480658`, `2860753854`, `3298006781`, `3858743149`, `3885610113`, `4019128077`
  - New listener: `180602792` (midnightOwl prototype)
- **Notable upstream changes:**
  - Visualize (Imagine) MCP server now also enabled for CCD sessions (gated by `2204227020`), not just cowork
  - Office Addin tools refactored: 5 tools reduced to 2 (`office_addin_run`, `office_addin_task`). Bridge architecture changed from MCP server pattern to listener/dispatcher. Platform gate removed.
  - New `floatingPenguinEnabled` preference (config-only, not yet a feature flag in static registry)
- **ion-dist SPA:** 86 MB total (was 100 MB), 652 JS chunks (was 632). File manager label upstreamed (shows "Show in file manager" on Linux), but `mountPath` linux key and platform ternary still need patching.
- **Patch count:** 46 (was 45 - 1 restored + 1 added). All pass, JS syntax validated via `node --check`.

---

## 2026-05-16 - Fix cowork sandbox refs for v1.7196.1

- **`fix_cowork_sandbox_refs.nim` sub-patch A updated** for Claude Desktop v1.7196.1 - upstream collapsed the bash tool description from a three-piece string concat into a single literal, breaking the existing regex. Adds a new pattern for the collapsed literal while keeping the old concat pattern as a fallback for v1.6608.x and v1.7196.0. Contributed by [@boommasterxd](https://github.com/boommasterxd) in [#95](https://github.com/patrickjaja/claude-desktop-bin/pull/95). Fixes [#94](https://github.com/patrickjaja/claude-desktop-bin/issues/94), [#93](https://github.com/patrickjaja/claude-desktop-bin/issues/93).

---

## 2026-05-14 — Sandbox compatibility: systemd user scope optional

- **Launcher skips `systemd-run --user --scope` automatically** when the systemd private socket (`$XDG_RUNTIME_DIR/systemd/private`) is missing or unreachable. Fixes a hard start failure in sandboxes (bwrap, distrobox, containers) where the binary exists but the socket is filtered. Contributed by [@boommasterxd](https://github.com/boommasterxd) in [#92](https://github.com/patrickjaja/claude-desktop-bin/pull/92). Fixes [#89](https://github.com/patrickjaja/claude-desktop-bin/issues/89).
- **`--no-systemd-scope` CLI flag** and **`CLAUDE_DISABLE_SYSTEMD_SCOPE=1` env var** for explicit opt-out when the socket exists but is unreachable (SELinux, bind-mount filters).
- **`--diagnose` output** now shows systemd user socket status.

---

## 2026-05-14 (v1.7196.0) — Upstream update, 3 patch refreshes, no new Linux patches needed

- **Version bump:** v1.6608.2 → v1.7196.0
- **3 patches refreshed** (contributed by @boommasterxd in [#91](https://github.com/patrickjaja/claude-desktop-bin/pull/91)):
  - `fix_imagine_linux.nim` — upstream extended the Visualize MCP server's `isEnabled` callback with an optional `ccd` session type gate (flag `2204227020`). Patch now tries the new disjunction pattern first, falls back to the v1.6608 cowork-only pattern. Forces both `cowork` and `ccd` sessions enabled on Linux.
  - `fix_cowork_first_bash.nim` — upstream may rewrite the events-socket helper from an early-return guard to a Promise-based singleton. Added a second regex for the `Promise.resolve()` pattern. Falls back to the v1.6608 `if(VAR)return` pattern.
  - `fix_dispatch_linux.nim` — upstream added an optional telemetry call (`D8(e,A),`) before the flag return expression in `pt()`. Extended the regex with an optional non-capturing group `(?:[\w$]+\([\w$,]+\),)?`. Existing capture groups unchanged. Falls back to the v1.6608 pattern without telemetry.
- **All other patches applied cleanly** without modification
- **No new features requiring Linux patches** — no new platform gates, no new darwin/win32-only features
- **Function renames (minification changes):**
  - `DoA`→`woA` (async merger — reverted to v1.6608.0 name)
  - `BrA()`→`lrA()` (MCP registration — reverted to v1.6608.0 name)
  - `QoA`→`BoA` (computer-use Set)
  - `xSA`→`FSA` (MCP display labels)
  - `I_` unchanged (MCP registry storage)
  - `or` (darwin), `fn` (win32), `OiA` (darwin||win32) — all unchanged
  - `pw()` (static registry), `pt()` (flag reader), `Cm()` (listener), `OQ()` (value reader), `DT()` (production gate), `Gu` (GrowthBook storage) — all unchanged
- **`wr()` single-value flag reader removed** — function no longer exists. `pr()` now handles all value/object flag reads with nested property access.
- **GrowthBook flags:** 60 boolean (`pt()`), 9 value/object (`pr()`), 5 listeners (`Cm()`), 10 multi-key (`OQ()`). No new or removed flags compared to v1.6608.2.
- **MCP servers unchanged:** Same 22 servers (3 renderer-facing, 14 backend, 4 dynamic per-session, 1 per-artifact). No new servers, no removed servers, no new tools.
- **ion-dist SPA:** 100 MB total, 632 JS chunks, 21 CSS files (unchanged). New `.zst` compressed variants of JS chunks added (704 total). org-plugins mountPath still lacks `linux` key — `fix_ion_dist_linux.nim` patch still required.
- **All 45 patches pass**, JS syntax validated via `node --check`

---

## 2026-05-10 (v1.6608.2) — Point release, doc-only updates

- **Version bump:** v1.6608.1 → v1.6608.2
- **No patch changes required:** All 35+ sub-patches applied cleanly without modification — no minified variable name renames in the main JS (function names `pw()`, `DoA`, `mT()`, etc. all unchanged)
- **MCP registration renames:** `lrA()`→`BrA()` (registration function), `MG`→`I_` (registry storage), `VqA`→`xSA` (display labels), `Y7()`→`pq()` (enumerator)
- **No new MCP servers** — all servers (including Framebuffer, ccd_directory, ccd_session_mgmt) already existed in v1.6608.0; now documented as standalone entries in CLAUDE_BUILT_IN_MCP.md (total documented: 22)
- **21 new GrowthBook server-side flags added** (no feature flag structural changes)
- **Notable new flag capabilities:** session handoff (`2049450122`), cowork memory sync (`975112542`), cowork CU-only mode (`3371831021`), auto-update nudge (`3023518717`), tool-use summaries (`66187241`, `3792010343`)
- **ion-dist SPA:** unchanged (identical build timestamp `1778285308`)
- **All 35+ patches pass**, JS syntax validated

---

## 2026-05-08 (v1.6608.1) — Point release, re-minify only

- **Version bump:** v1.6608.0 → v1.6608.1
- **No patch changes required:** All 35+ sub-patches applied cleanly without modification — this is a pure webpack re-minify with no structural changes
- **No new features, flags, MCP servers, or platform gates**
- **Minified variable renames:** `MW()`→`DT()` (production gate), `woA`→`DoA` (async merger), `fM()`→`Cm()` (listener), `ew()`→`wr()` (single-value reader), `Bn()`→`OQ()` (multi-key reader), `Nvi()`→`vbi()` (louderPenguin async), `D1A()`→`dhA()` (cowork async helper), `Zr`→`sr` (darwin bool), `ys`→`fn` (win32 bool), `BwA`→`YiA` (darwin||win32), `BoA`→`QoA` (computer-use Set), `lrA`→`BrA` (MCP registration)
- **New `1978029737` session config keys:** `coworkWebFetchPrompt`, `memoryIndexSnapshotIdleMs`, `peakHoursStartPst`, `peakHoursEndPst`
- **ion-dist SPA:** JS file count 627→632 (+5), CSS 22→21 (-1), main index bundle ~7.9→~6.9 MB, c71860c77 chunks 12→13; patched patterns unchanged

---

## 2026-05-07 (v1.6608.0) — Upstream update, computer-use patch fix, operon removed

- **Version bump:** v1.6259.1 → v1.6608.0
- **1 patch fix required:** `fix_computer_use_linux.nim` Patch 11 (isEnabled gate) — upstream simplified the function from a ternary `return X(Y)?Z.has(process.platform)&&W():V()` to a direct `return Z.has(process.platform)&&W()`. Updated regex to try new pattern first, old pattern as fallback. All other 42 patches applied cleanly without modification.
- **`operon` feature removed upstream:** Was always `{status:"unavailable"}`, now completely deleted from code. 6 related GrowthBook flags removed: `1306813456`, `1496450144`, `2216480658`, `2433104842`, `2486083521`, `4019128077`. None were referenced by our patches.
- **4 new features added upstream:** `framebufferPreview` (dev-only + flag `1928275548`), `iosSimulator` (dev+darwin-only), `androidEmulator` (dev+darwin-only), `grandPrix` (darwin-only device pairing). None require Linux patches.
- **Async merger reduced:** 5 → 4 overrides (operon evaluator removed); now: louderPenguin, coworkKappa, coworkArtifacts, markTaskComplete
- **New Windows env passthrough:** `$oA()` function passes Windows-specific env vars to CLI spawns; returns `{}` on Linux — no patch needed
- **Function renames:** `v_()→pw()` (static registry), `ZDA→woA` (merger), `Jt()→pt()` (GrowthBook accessor), `qwA→lrA` (MCP registration IPC), computer-use Set `qDA→BoA`, `mVt→ITi` (isEnabled)
- **ion-dist SPA:** minor shrinkage (1612→1552 files, 660→627 chunks, 105→100 MB); patched patterns unchanged
- **No new MCP servers, IPC handlers, or platform gates**

---

## 2026-05-06 — Dispatch hostLoop fix, autostart migration, CLAUDE.md MSIX updates

- **Dispatch patch (`fix_dispatch_linux.nim`):** Force GrowthBook flag `1143815894` (hostLoopMode) OFF alongside dispatch ON. HostLoop bypasses cowork-svc, breaking skills/plugins on Linux. Patch E now handles three states: fully patched, stale combined override, and dispatch-only — adding hostLoop OFF in all cases. Renamed references from `Jr()` to `Pt()` to match v1.6259.1 minified names.
- **Autostart migration (`fix_startup_settings.nim`):** `isStartupOnLoginEnabled()` now migrates old `com.anthropic.claude-desktop[-PROFILE].desktop` files to `claude[-PROFILE].desktop` before checking, so users upgrading from the old APP_ID don't lose their startup-on-login setting.
- **CLAUDE.md:** Updated all references from `Claude-Setup-x64.exe` / nupkg extraction to `Claude.msix` extraction paths. Added per-binary glibc floor table (node-pty 2.31, kwin-portal-bridge 2.39).

---

## 2026-05-06 — Pin Electron version, cache in CI

- **Pinned Electron version:** New `.electron-version` file at project root (currently `42.0.0`). To bump: edit the file and commit — all scripts and CI pick it up automatically.
- **Shared resolution helper:** `scripts/resolve-electron-version.sh` replaces duplicated GitHub API calls in 4 scripts (`generate-pkgbuild.sh`, `build-appimage.sh`, `build-deb.sh`, `build-rpm.sh`). Resolution chain: env override → `.electron-version` → GitHub API fallback.
- **CI caching:** `test-pkgbuild` job now caches the Electron zip (~90MB) with `actions/cache@v4`, avoiding re-download on every run. All packaging jobs receive the pinned version via `ELECTRON_VERSION` env from the `check-version` job output.
- **Removed:** hardcoded `33.2.1` fallback in `build-rpm.sh`, per-build `build/.electron-version` cache in `generate-pkgbuild.sh`.

---

## 2026-05-06 — MSIX migration, APP_ID rename to `claude`, kwin-portal-bridge rebased on Noble

- **MSIX migration:** Anthropic switched the upstream Windows artifact from the Squirrel installer (`Claude-Setup-x64.exe` → nupkg → `lib/net45/resources/`) to a flat MSIX package (`Claude.msix` → `app/resources/`). All build paths updated:
  - `scripts/build-patched-tarball.sh`, `scripts/build-local.sh`, `scripts/build-ubuntu-local.sh`, `scripts/build-fedora-local.sh`, `scripts/extract-version.sh`, and `.github/workflows/build-and-release.yml` now download/extract `Claude.msix`
  - Version is read from `AppxManifest.xml` (`Identity.Version` is `X.Y.Z.0`; trailing `.0` stripped)
  - URL-decoding pass added after extract — MSIX encodes `@` as `%40` (e.g. `@scope` → `%40scope`), which breaks asar's unpacked-file resolver
  - Icon now extracted from `assets/Square150x150Logo.png` (300×300) and resized to 256×256 via ImageMagick; `icotool`/`icoutils` dependency dropped, replaced by `imagemagick`
  - `smol-bin.*.vhdx` now lives under `app/resources/`; missing vhdx is now a hard fail (was best-effort)
  - `.gitignore`: added `/Claude.msix`
- **APP_ID renamed `com.anthropic.claude-desktop` → `claude`:** Chromium auto-generates its inner systemd scope as `app-<app.getName().toLowerCase()>-PID.scope` = `app-claude-…`. Aligning every identifier on the same string (binary basename, `.desktop` filename, `StartupWMClass`, Wayland `app_id`, systemd outer scope, autostart entry, executor `hostBundleId`) makes KDE global shortcuts and persistent xdg-desktop-portal RemoteDesktop authorizations stick across sessions.
  - Launcher: `scripts/claude-desktop-launcher.sh` (`APP_ID='claude'`)
  - Packaging: `PKGBUILD.template`, `packaging/debian/build-deb.sh` + `rules` + new `claude.desktop` (old `com.anthropic.claude-desktop.desktop` deleted), `packaging/rpm/claude-desktop-bin.spec`, `packaging/nix/package.nix`, `packaging/appimage/build-appimage.sh`
  - Patches: `fix_computer_use_linux.nim` (`hostBundleId`), `fix_quick_entry_app_id.nim` (main + Quick Entry app_ids → `claude` / `claude-quick-entry`), `fix_startup_settings.nim` (autostart filename)
  - JS: `js/executor_linux.js` (`DEFAULT_HOST_BUNDLE_ID = 'claude'`)
  - CI smoke tests updated to assert the new binary name
  - **User-visible breaking change:** anyone with the old `com.anthropic.claude-desktop.desktop` pinned to their taskbar must re-pin once after this update; custom WM rules matching `Claude` or `com.anthropic.claude-desktop` need to switch to `claude` (named profiles get `claude-<name>`); GNOME shell extension users (Rounded Window Corners Reborn, Unite, Blur My Shell, ...) who blacklisted `com.anthropic.claude-quick-entry` to hide the shadow rectangle behind Quick Entry must update that entry to `claude-quick-entry`
- **kwin-portal-bridge CI rebased Trixie+zigbuild → Noble+native cross:** Build now uses `ubuntu:noble` with a deb822 multiarch sources file (host=amd64, ports=arm64), `gcc-aarch64-linux-gnu` for cross-link, and rustup-installed toolchain. Removed `cargo-zigbuild` and the glibc 2.31 target. Rationale: kwin-portal-bridge requires KWin 6.6+, and Noble (glibc 2.39) is the oldest base any 6.6+ distro ships — older glibc targeting was buying nothing. The glibc check now version-compares with `sort -V` instead of lexicographic `[[ > ]]` (which would mis-rank `2.10 < 2.4`) and asserts ≤ 2.39.
- **KWin 6.6+ gate in `js/cu_mode_preamble.js`:** Auto-mode now runs `kwin_wayland --version` on KDE Wayland sessions and only enables the kwin-portal-bridge path when `>= 6.6`. Older Plasma sessions fall back to the cross-distro path; the diagnostic line includes the detected KWin version (`auto: cross-distro fallback; KWin 6.5 < 6.6`).
- **`scripts/build-local.sh --pkgrel <REL>`:** New flag (also `-r`) overrides the package release number passed to `generate-pkgbuild.sh`. Unknown args now error out instead of being silently swallowed.
- **`js/executor_linux.js`:** Added `debugLog` calls to `resolvePrepareCapture`, `screenshot`, and `type` for runtime diagnosis of computer-use input/capture issues.

---

## 2026-05-06 (v1.6259.1) — Point release, 3 features removed, new MCP servers & tools

- **Version bump:** v1.6259.0 → v1.6259.1
- **No patch changes needed** — all 43 patches applied cleanly without modification
- **3 features removed upstream:** `floatingAtoll` (was always-supported, now gone), `androidEmulator` (was dev-gated macOS-only), `grandPrix` (was macOS-only device pairing) → static registry 26→23 features
- **New MCP server:** `"skills"` — `list_skills` (interactive skill widget), `search_skills`
- **New tools on existing servers:**
  - Chrome: `browser_batch` (batch browser tool calls), `list_connected_browsers`, `select_browser`
  - ccd_session: `mark_chapter` (flag out-of-scope issues)
  - Radar: `retire_card` (retire no-longer-actionable cards)
  - Cowork: `propose_skills`
- **New Operon tools** (NOT MCP — part of Nest local agent runtime): `copy_file_user_to_claude`, `delete_host_files`, `select_relevant_inputs`
- **Removed tool:** `update_plan` (Chrome)
- **Function renames:** `Y_()→v_()`, `xDA→ZDA`, `UO()→MW()`, `Jt()→Pt()`, `kM()→fM()`, `lp()→ew()`, `dn()→Bn()`; platform vars `Xi→Zr`, `Ds→ys`, `ryA→BwA`; computer-use Set `rwA→qDA`; async helpers `DFA→D1A`, `j_r→evr`, `mFt→jxt`
- **Force-ON defaults:** `2307090146` (plugin OAuth storage) removed from force-ON map; remaining 5 flags unchanged
- **ion-dist SPA:** minor shrinkage (1634→1612 files, 669→660 JS chunks); patched patterns unchanged (same content hashes)
- **New ion-dist config keys:** Bootstrap (bootstrapEnabled/Url/Oidc), Bedrock (AwsDir, BearerToken, ServiceTier), Vertex (BaseUrl, CredentialsFile, OAuth*), Gateway auth scheme `"sso"`, OTLP resource attributes, Cowork/Sandbox (requireCoworkFullVmSandbox, secureVmFeaturesEnabled)
- **All 43 patches pass**, JS syntax validated

---

## 2026-05-06 — Fix duplicate tray icon on theme change

- **Fixed:** Toggling appearance (light/dark/system) in Settings caused a ghost tray icon on XFCE and other StatusNotifierWatcher-based panels. Root cause: the `nativeTheme.on("updated")` handler needlessly destroyed and recreated the tray, even though the Linux icon is always `TrayIconTemplate-Dark.png` regardless of theme. The panel couldn't process the DBus unregistration before the new registration arrived. Fix: `fix_tray_dbus.nim` Step 7 removes the tray function call from the theme handler.

---

## 2026-05-06 (v1.6259.0) — Upstream update, 1 patch fixed, 2 new macOS-only features, auth refactor

- **Version bump:** v1.5354.0 → v1.6259.0
- **Fixed patches:**
  - `fix_asar_workspace_cwd.nim` — upstream removed `return` keyword before `LocalSessions.start:` log statement; regex updated to match standalone log call instead of `return <var>.info(...)` pattern
- **New upstream features (macOS-only, no action needed):**
  - `androidEmulator` — Android emulator integration (dev-gated via `UO()` + macOS-only)
  - `grandPrix` — Device pairing system with pair/disconnect/status IPC bridge (macOS-only + GrowthBook `873030668` partner config)
- **Auth refactor:** Vertex-specific auth (`vertexAuth`, `triggerVertexAuth`, `revokeVertexAuth`) replaced by generic `interactiveAuth` system; gateway SSO endpoints (`gatewaySsoUserCode`, `triggerGatewaySso`) replaced by `authorizeAndProbeMcpServer`
- **New IPC endpoints:** 18 added including `GrandPrix_$_pair`, `interactiveAuth` store, credential helper (`Custom3pHelperRun`, `Custom3pSetup`), `FileSystem_$_writeFileDownload`, `LocalSessions_$_cancelQueuedMessage`, `resolveSSHSettings`, `submitFeedback`
- **New GrowthBook flags:** 3 new boolean flags (`982691970` cowork plugin host ops, `1802019210` cowork plugin upload migration, `2307090146` plugin OAuth storage — added to force-ON defaults); 3 new value flags (`873030668` grandPrix partner config, `1126577245` cowork memory remote sync config, `2921038508` cowork memory guide prompt); 1 removed (`839037100` cowork OAuth configs)
- **New feature:** `desktopTopBar` — always supported (unconditional), new UI chrome element
- **Feature flag renames:** `v_()` → `Y_()`, `ZDA` → `xDA`, `MW()` → `UO()`, `Pt()` → `Jt()`, `fM()` → `kM()`
- **ion-dist SPA:** minor growth (1612→1634 files, 660→669 JS chunks); patched patterns unchanged
- **Cleanup:** Removed duplicate tray implementation from `claude-native.js` — the real tray is created by upstream code (patched by `fix_tray_dbus.nim`); the stub now returns `null` instead of creating a second tray
- **All 43 patches pass**, JS syntax validated

---

## 2026-05-05 — Fix aarch64 tarball path in CI release job

- **Fixed:** `build-aarch64-tarball` job wrote the tarball to `/tmp/` instead of the working directory due to `$(pwd)` resolving inside a subshell after `cd` into a temp dir. Capture absolute path before `cd` (matches DEB/RPM job pattern).

---

## 2026-05-05 — Fix session name leaking into bash tool description (native mode)

- **Fixed:** Patch A in `fix_cowork_sandbox_refs.nim` leaked `vmProcessName` into the native-mode bash tool description — the session name variable was concatenated between two separate ternaries instead of being inside a single ternary's KVM branch. This caused the model to hallucinate `/sessions/<name>/mnt/outputs` paths that don't exist without root.

---

## 2026-05-05 — CI: add PR validation + kwin-portal-bridge cache

- **Added:** `pull_request` trigger on `build-and-release.yml` — contributors now get the full build pipeline on PRs (patches, kwin-portal-bridge, all packaging formats, glibc verification, both architectures)
- **Added:** Concurrency control — pushing new commits to a PR cancels in-progress CI runs
- **Added:** `paths-ignore` — docs-only PRs skip the pipeline
- **Changed:** Release-only jobs (`release`, `deploy-rpm-repo`, `deploy-pages`, `validate-nix`) gated with `github.event_name == 'workflow_dispatch'` — skipped on PRs, no code duplication
- **Optimized:** Cache kwin-portal-bridge binaries keyed on upstream repo HEAD SHA — skips the ~13min Rust build on cache hit, glibc verification still runs every time

---

## 2026-05-04 — AUR: add aarch64 architecture support

- **Added:** `PKGBUILD.template` now declares `arch=('x86_64' 'aarch64')` with arch-specific source arrays and Electron downloads
- **Added:** CI produces a dedicated aarch64 tarball (node-pty + kwin-portal-bridge swapped) uploaded alongside the x86_64 tarball in GitHub releases
- **Updated:** `.SRCINFO` generation emits both architectures and both `source_aarch64`/`sha256sums_aarch64` arrays
- **Updated:** `generate-pkgbuild.sh` accepts `SHA256SUM_AARCH64` and `DOWNLOAD_URL_AARCH64` env vars

---

## 2026-05-01 — kwin-portal-bridge CI: glibc 2.31 compat + aarch64 cross-build

- **Fixed:** Bridge build uses `rust:1-trixie` (PipeWire 1.4, needed for `pw_stream_get_nsec`) + `cargo-zigbuild` targeting glibc 2.31 (was Bullseye/Bookworm which lacked the required PipeWire APIs)
- **Added:** aarch64 cross-compilation in the same Docker step; aarch64 binary uploaded as artifact and swapped into tarball for ARM64 AppImage, DEB, and RPM packages
- **Hardened:** Bridge build failure now stops the pipeline (was a non-fatal warning)

---

## 2026-04-30 — KWin portal bridge & KVM mode for cowork/computer-use

- **New:** Runtime-configured KWin portal bridge support for KDE/Wayland users. `cu_mode_preamble.js` sets `__cuKwinMode` dynamically based on desktop session and environment (detects `kwin-wayland`). `cowork_mode_preamble.js` configures `__coworkKvmMode` based on backend environment or auto-detect (KVM detection via socket presence). ([#54](https://github.com/patrickjaja/claude-desktop-bin/pull/54)) — contributed by [@mosi0815](https://github.com/mosi0815)
- **New:** `executor_linux.js` — full Linux executor implementation (1614 lines) for computer-use input simulation and screenshot capture
- **Refactored:** `fix_computer_use_linux.nim` — major rework with new `cu_mode_preamble.js` dependency
- **Refactored:** `fix_cowork_linux.nim` — reworked with new `cowork_mode_preamble.js` dependency
- **Refactored:** `fix_cowork_sandbox_refs.nim` — Nim port alignment for runtime compatibility
- **Simplified:** `fix_dispatch_linux.nim` — reduced from 89 to 2 lines
- **Removed:** `fix_dispatch_outputs_dir.nim` — no longer needed
- **Bundled:** `kwin-portal-bridge` binary built in CI (`rust:1-bookworm` for glibc compat) and shipped in `locales/` — KDE Plasma Wayland users need zero extra packages for Computer Use
- **Changed:** `cu_mode_preamble.js` resolves bridge binary via `process.resourcesPath` (bundled) before `$PATH` scan; `executor_linux.js` reads resolved path from `globalThis.__cuKwinBridgeBin`

---

## 2026-04-29 — Marketplace plugin scope fix

- **Fix:** Personal plugins installed via Claude Code CLI now appear under "Personal Plugins" instead of the current project header ([#74](https://github.com/patrickjaja/claude-desktop-bin/issues/74), [#75](https://github.com/patrickjaja/claude-desktop-bin/pull/75)). The CLI stores personal plugins with `scope="project"` + `projectPath=$HOME`, and since `$HOME` is a prefix of every project path, they matched the project branch instead of the user branch. New sub-patch B in `fix_marketplace_linux.nim` promotes these entries to `scope="user"` at read time (on-disk JSON unchanged). — contributed by [@boommasterxd](https://github.com/boommasterxd)
- **Hardened:** Moved `patchesApplied` counter inside `proc apply*` (codebase convention), added `process.env.HOME` guard against undefined, added brace-balance verification

---

## 2026-04-29 (v1.5354.0) — Upstream update, 3 patches fixed, 2 new dev-gated features, 13 new GrowthBook flags

- **Version bump:** v1.4758.0 → v1.5354.0
- **Fixed patches:**
  - `fix_window_bounds.nim` — regex now tolerates optional code (profile title hook) between BrowserWindow creation and setup call
  - `fix_dispatch_linux.nim` — sessions-bridge gate variable no longer assumed to be last in `let` declaration; uses two-step find-then-replace approach
  - `fix_dispatch_outputs_dir.nim` — upstream added `Tc()` path-translation wrapper in `shell.openPath()`; regex updated to optionally match wrapper function
- **New upstream features (dev-gated, no action needed):**
  - `framebufferPreview` — VNC framebuffer preview (GrowthBook `1928275548`), gated by `MW()` production gate
  - `iosSimulator` — iOS Simulator integration, macOS-only + dev-gated
- **New GrowthBook flags:** 13 new boolean flags (OAuth configs, memory sync, session notifications, updater rollback, PreToolUse hook, etc.), 2 new value flags, 1 new listener flag; 1 removed (`365342473` telemetry scrub)
- **ion-dist SPA:** bundle grew from 85 MB / 842 files to 105 MB / 1612 files; config UI code-split into 12 lazy-loaded chunks; new MCP server sub-schema fields (`headersHelper`, `oauth`, `transport`, `toolPolicy`, `source`); new `probeEgressHosts` IPC method. Patched patterns unchanged — no patch updates needed.
- **MCP registration:** `gpA()` → `qwA()`, registry `RL` → `MG`, labels `VJA` → `VqA`, enumerator `v7()` → `Y7()`
- **Feature flag renames:** `d_()` → `v_()`, `$yA` → `ZDA`, `yFA()` → `MW()`, `zt()` → `Pt()`, `FG()` → `fM()`
- **All 44 patches pass**, JS syntax validated

---

## 2026-04-26 — Multiple Profiles (multi-instance support)

Run several Claude Desktop windows side by side, each logged in to a different account, with fully isolated state for both Desktop and the Claude Code CLI it spawns. Closes [#58](https://github.com/patrickjaja/claude-desktop-bin/issues/58). — contributed by [@dcelasun](https://github.com/dcelasun) ([#70](https://github.com/patrickjaja/claude-desktop-bin/pull/70))

- New launcher subcommands: `--create-profile=NAME`, `--delete-profile=NAME`, `--list-profiles`
- New flags / env: `--profile=NAME`, `CLAUDE_PROFILE=NAME`, or auto-resolved from basename (`claude-desktop-work`)
- Per-profile isolation: Electron userData, Claude Code config (`~/.claude-NAME`), Quick Entry socket, systemd scope, WM_CLASS / Wayland `app_id`, XDG autostart
- Per-profile Electron binary (hardlink → reflink → copy fallback) for distinct app identity — auto-refreshed on package upgrades
- SSO callback routing via auth-marker mechanism (`fix_profile_url_routing.nim`) — multiple SSO logins work sequentially across profiles
- Profile name in window title: `Claude` → `Claude (work)` in title bar, taskbar, and Alt-Tab (`fix_profile_window_title.nim`)
- Default profile (no flag) is byte-identical to single-instance behavior — no migration needed
- New patches: `fix_profile_url_routing.nim`, `fix_profile_window_title.nim`
- Updated patches: `fix_startup_settings.nim`, `fix_quick_entry_app_id.nim`, `fix_quick_entry_cli_toggle.nim`, `fix_cowork_linux.nim`

---

## 2026-04-25 (v1.4758.0) — Upstream update, 6 patches fixed, 2 new feature flags, GNOME session restore fix

- **Fix:** "Start in system tray" now works with GNOME session restore ([#67](https://github.com/patrickjaja/claude-desktop-bin/pull/67)). GNOME's `gnome-session-service` re-launches saved apps after reboot without the `--startup` flag, so Claude's main window would always appear even when "Start in system tray" was enabled. New heuristic: checks the mtime of the Wayland compositor socket (or D-Bus bus socket on X11) — if Claude starts within 60s of that timestamp, it assumes session-restore and suppresses the main window. — contributed by [@boommasterxd](https://github.com/boommasterxd)
- **Version bump:** v1.3883.0 → v1.4758.0
- **6 patches updated:**
  - `enable_local_agent_mode.nim` — yukonSilver `formatMessage` now called via `Qe().formatMessage` (function invocation before property access); made `()` optional in regex with `(?:\(\))?` to match both old and new intl forms. Added 2 new GrowthBook force-ON patches (3d: `chillingSlothPool` flag `1992087837`, 3e: `markTaskComplete` flag `3732274605`). Merger overrides expanded from 10 to 12. — regex improvement contributed by [@boommasterxd](https://github.com/boommasterxd)
  - `fix_asar_workspace_cwd.nim` — `checkTrust`/`saveTrust` methods gained intermediate `DQ()` path expansion call. Simplified regex to match method signature only (not body), making it robust against future body changes.
  - `fix_computer_use_linux.nim` — CU teach overlay gate moved from after TCC stub to before it (ternary wrapping). Added before-stub ternary check alongside existing after-stub check.
  - `fix_dock_bounce.nim` — Removed `backgroundThrottling` sub-patch (EXPECTED_PATCHES 4→3). Upstream dropped `backgroundThrottling:!1` from webPreferences; Electron now uses its default (`true`), which is what our patch was achieving.
  - `fix_ion_dist_linux.nim` — Platform enum variable renamed `W`→`G` in ion-dist SPA. Changed from hardcoded literal matching to regex capture for dynamic enum variable detection.
  - `fix_locale_paths_pre.nim` — **Removed.** Redundant with `fix_locale_paths.nim` which already handles `index.pre.js` (lines 68-81). Upstream also removed `process.resourcesPath` from `index.pre.js` in this release.
- **2 new feature flags** (22 total, was 20): `chillingSlothPool` (concurrent session pooling, GrowthBook `1992087837`), `markTaskComplete` (task completion, GrowthBook `3732274605`)
- **1 feature moved:** `louderPenguin` moved from static registry to async-only (now solely in $yA merger)
- **0** new MCP servers (17 remain), **0** new `process.platform` gates requiring patches

---

## 2026-04-23 (v1.3883.0) — Bundle all upstream resources, 3P Inference, theme fixes, CI fix, XDG autostart

- **Fix:** "Start at login" toggle now works on Linux ([#60](https://github.com/patrickjaja/claude-desktop-bin/issues/60), [#61](https://github.com/patrickjaja/claude-desktop-bin/pull/61)). The previous patch disabled startup settings entirely on Linux (always returned `false`, write was a no-op). Replaced with proper XDG autostart management: creates/removes `~/.config/autostart/com.anthropic.claude-desktop.desktop` with `Exec=claude-desktop --startup` so the app starts hidden in tray. The toggle now correctly reflects actual autostart state. — contributed by [@boommasterxd](https://github.com/boommasterxd)

- **Fix:** Third-Party Inference configuration now works on Linux ([#57](https://github.com/patrickjaja/claude-desktop-bin/issues/57)). The `ion-dist/` web frontend (85MB, 842 files) was missing from the package — the `app://` protocol handler had nothing to serve. Main process code is already Linux-compatible; the SPA needed minor patching (see below).
- **New patch: `fix_ion_dist_linux.nim`** — patches the ion-dist 3P configuration SPA for Linux:
  - Adds Linux org-plugins mount path (`/etc/claude-desktop/org-plugins`) — upstream only has macOS and Windows paths, so on Linux it showed the macOS path
  - Fixes mount-path display component to use the Linux path when `platform === "linux"` instead of falling back to macOS
  - Dynamically finds the target JS file (content-hashed filename changes every upstream release)
- **Updated: `fix_vm_session_handlers.nim`** — extended IPC error suppression to also cover `LocalSessions` and `QuickEntry` handlers (in addition to existing `ClaudeVM` and `LocalAgentModeSessions`)
- **Build: future-proof resource copying** — replaced individual `cp` commands for locales, tray icons, claude-ssh, and cowork-plugin-shim with a bulk copy of all upstream resources to `locales/`. Windows-only files (`.exe`, `.dll`, `.vhdx`, `.ico`) are excluded. New resources Anthropic adds in future releases will be automatically included.
- **Build: ion-dist post-copy patching** — new build step applies `fix_ion_dist_linux` to ion-dist after resource copy, with graceful skip if ion-dist or the patch binary is unavailable
- **Newly bundled resources:** `ion-dist/` (web frontend), `fonts/`, `drizzle/` (DB migrations), `seed/`, `claude-screen*.png`
- **Fix:** Custom theme `chatFont` override now applies to user-sent messages (not just Claude responses). Added `[data-user-message-bubble]` selectors to both the main theme injection and the cowork font fix.
- **Fix:** `generate-pkgbuild.sh` caches the Electron version in `build/.electron-version` to avoid GitHub API rate limits on repeated builds. Delete the cache file to force a re-fetch.
- **Fix:** CI `deploy-rpm-repo` job failed because `.deb`/`.rpm` packages (~129MB each) exceed GitHub's 100MB git file size limit. Switched from `git push --force` to artifact-based Pages deployment (`actions/upload-pages-artifact` + `actions/deploy-pages`), which supports up to 10GB. No URL or user-facing changes — APT/RPM repos work exactly as before.
- **Docs:** Removed `--install` from CLAUDE.md build examples.

---

## 2026-04-22 (v1.3883.0) — Upstream update, 1 patch fixed, Live Artifacts

- **Version bump:** v1.3561.0 → v1.3883.0
- **1 patch updated:** `fix_dispatch_linux.nim` — Patch F (rjt() text forward) updated to match new upstream pattern. Upstream expanded the message filter with dispatch tool name variables (`SU`/`T4`) behind a gate parameter; our patch now preserves the upstream additions while adding `mcp__dispatch__send_message` and `mcp__cowork__present_files`. Also fixed Patch E idempotency (Jr() already-applied detection used hardcoded param name `t` instead of regex).
- **New feature flag:** `coworkArtifacts` (20 total features, was 19) — persistent HTML artifact storage in cowork sessions (`create_artifact`, `update_artifact`, `list_artifacts` tools). Force-enabled on Linux: merger override + GrowthBook `2940196192` forced ON (4 call sites) in `enable_local_agent_mode.nim`.
- **Live Artifacts working on Linux** — requires [claude-cowork-service](https://github.com/patrickjaja/claude-cowork-service) fix: reverse mount path remapping was applied unconditionally, producing `/sessions/` paths that don't exist on native Linux
- **2** new GrowthBook flags: `2049450122` (session handoff), `2192324205` (dispatch structured content forwarding); **0** removed
- **0** new MCP servers (17 remain), **0** new `process.platform` gates
- Locale i18n JSON files removed from `app.asar` (moved to `resources/` alongside asar — build script already handles this)
- New `@ant/claude-swift` module (macOS-only, no Linux impact)
- `@ant/claude-native-binding.node` now bundled inside asar (handled by existing native shim)

### Upstream diff summary (v1.3561.0 → v1.3883.0)

Variable renames only (all handled by `\w+`/`[\w$]+` wildcards):
- Static registry: `A_()` → `s_()`
- Async merger: `gwA` → `FwA`
- Production gate: `GGA()` → `lUA()`
- Flag reader: `fi()` → `Ii()`
- Listener: `bG()` → `FG()`
- Value flags: `zn()`/`f_()` → `y_()`/`zn()`
- MCP registration: `gpA()` → `FpA()`

---

## 2026-04-20 (v1.3561.0) — Upstream update, all patches applied (no fixes needed)

- **Version bump:** v1.3109.0 → v1.3561.0
- **All 42 patches applied without modification** — webpack re-minify only, no structural changes
- **2** new GrowthBook boolean flags: `1496676413` (SSH plugins/MCP forwarding), `2023768496` (trusted device token); **0** removed
- `123929380` (coworkKappa) promoted to force-ON defaults map — Anthropic enabling consolidate-memory by default
- **0** new MCP servers, **0** new tools (same 17 servers)
- **0** new `process.platform` gates — no new Linux restrictions
- Locale i18n files moved into `ion-dist/i18n/` with `.overrides.json` sidecar files (same language set)

### Upstream diff summary (v1.3109.0 → v1.3561.0)

Variable renames only (all handled by `\w+`/`[\w$]+` wildcards):
- Static registry: `J0()` → `A_()`
- Async merger: `ewA` → `gwA`
- Production gate: `aFA()` → `GGA()`
- Flag reader: `Ti()` → `fi()`
- Listener: `wG()` → `bG()`
- Value flags: `Es()`/`di()` → `zn()`/`f_()`
- MCP registration: `DfA()` → `gpA()`
- Platform vars: `ws` → `ys` (win32), `WhA` → `bfA` (darwin||win32), `en` unchanged (darwin)
- Computer-use Set: `ele` → `rwA`, checker `Jne()` → `nBA()`

---

## 2026-04-20 — Fix Cowork font preference + theme font override ([#52](https://github.com/patrickjaja/claude-desktop-bin/issues/52))

### Fixed
- **Cowork tab font**: The Cowork tab rendered with default Serif font instead of the user's chosen font preference. The claude.ai SPA lazy-initializes font preferences when the Chat view mounts — if Cowork is visited first, the font was wrong. Fixed by injecting CSS on `dom-ready` that reads the font preference from localStorage and applies it immediately. (`fix_cowork_font.nim`)

### Added
- **Theme `chatFont` override**: Custom themes can now override the chat font via a `"chatFont"` key in `~/.config/Claude/claude-desktop-bin.json`. Works per-theme or as a global setting. Only system-installed fonts are supported (`fc-list` to browse).

---

## 2026-04-19 — Quick Entry: socket trigger + Wayland retry gate + timeout reductions (#47, based on PR #50 by @boommasterxd)

### Added
- **`claude-desktop --toggle`**: Fast Quick Entry toggle via Unix domain socket.
  Toggles in ~5-25 ms instead of ~300 ms (no Electron process spawn). Starts the
  app automatically if not running.
  **GNOME users:** run `claude-desktop --install-gnome-hotkey` once to update the
  stored shortcut command.

### Performance
- **`fix_quick_entry_cli_toggle`** (sub-patch D): Unix domain socket server
  injected on startup. Any connection directly calls the Quick Entry toggle
  handler, bypassing the Electron process-spawn + `second-instance` IPC path.
- **`fix_quick_entry_cli_toggle`**: Debounce window reduced from 900 ms to
  100 ms. The GNOME double-fire regression (issue #38) is eliminated by the
  socket path bypassing `second-instance` entirely.
- **`fix_quick_entry_position`**: Position+focus retries (50/150/300 ms) gated
  to X11 only. On Wayland the compositor never repositions windows after
  `show()`, so the retries caused jitter with no benefit.
- **`fix_quick_entry_ready_wayland`**: `ready-to-show` timeout reduced from
  200 ms to 100 ms (Chromium first-paint on Wayland: typically 30-50 ms).
- **`fix_quick_entry_cli_toggle`**: First-instance trigger delay reduced from
  500 ms to 250 ms.
- **`fix_quick_entry_position`**: `execFileSync` timeouts for `xdotool` and
  `hyprctl` reduced from 200 ms to 100 ms.

---

## 2026-04-19 — Add missing patches to README table

### Fixed
- **README patch table** was missing 4 patches: `fix_locale_paths_pre.nim`, `fix_quick_entry_app_id.nim` ([#39](https://github.com/patrickjaja/claude-desktop-bin/issues/39), [PR #46](https://github.com/patrickjaja/claude-desktop-bin/pull/46)), `fix_quick_entry_cli_toggle.nim`, `fix_quick_entry_wayland_blur_guard.nim`. Updated patch count from 38+ to 42+.

---

## 2026-04-18 — Quick Entry gets its own Wayland app_id ([PR #46](https://github.com/patrickjaja/claude-desktop-bin/pull/46) by [@boommasterxd](https://github.com/boommasterxd))

### Fixed
- **Quick Entry window inherits main window's Wayland `app_id`**, causing shell extensions like GNOME Blur My Shell to apply blur/animations to it. New patch `fix_quick_entry_app_id.nim` sets a distinct `app_id` so compositors can treat Quick Entry differently. Fixes [#39](https://github.com/patrickjaja/claude-desktop-bin/issues/39).

---

## 2026-04-18 — Include patch release in version badges

### Fixed
- **Badge version mismatch**: APT, RPM, AppImage, Nix, and version-check badges showed only the base version (e.g. `v1.3109.0`) while AUR showed the full version with patch release (`v1.3109.0-5`). All badges now include `${PKGREL}` to match.

---

## 2026-04-18 — Bundle Electron instead of depending on system package

### Changed
- **AUR PKGBUILD bundles Electron** from GitHub releases instead of depending on the system `electron` package (flagged out-of-date on Arch, installs to version-specific paths that broke the build). Matches how deb/rpm/AppImage packages already work.
- **Runtime deps** changed from `electron` to `alsa-lib`, `gtk3`, `nss` (the shared libraries bundled Electron links against).
- **Electron version fallback removed** across all packaging scripts (deb, AppImage, AUR). Build now fails with a clear error if the GitHub API is unreachable, instead of silently bundling a stale version.
- **Launcher** updated to search `resources/app.asar` path (new bundled Electron layout).

---

## 2026-04-18 — Fix .gitignore excluding Nim patch sources from CI

### Fixed
- **CI build broken**: `patches/.gitignore` patterns (`fix_*`, `add_*`, `enable_*`) excluded `.nim` source files from git. All 41 Nim patches were never committed, causing CI to apply zero patches and crash on `en-US.json` ENOENT. Added `!*.nim` negation to track sources while still ignoring compiled binaries.
- **Nim compile fails on read-only mount**: CI bind-mounts `/input` as read-only, so Nim can't write `.nimcache` or compiled binaries. Build script now copies patches to a writable temp dir when the source dir is read-only.

---

## 2026-04-18 — Fix PKGBUILD cross-device link failure + add makepkg CI test

### Fixed
- **Build fails on cross-device setups** (CachyOS, separate /home partition, btrfs subvolumes): `ln` (hard link) in PKGBUILD can't cross filesystem boundaries. Replaced with `cp` for consistent behavior across all systems.

### Added
- **CI: `test-pkgbuild` job** — runs `makepkg` on a tmpfs (cross-device) inside an Arch container, then runs `namcap` to catch dependency issues before release.

---

## 2026-04-18 — Migrate patch system from Python to Nim

### Changed
- **All 41 patches rewritten in Nim** for ~10x faster build times. Python interpreter startup overhead eliminated.
- Patches compile to native binaries via `patches/Makefile` (`make -j$(nproc)`).
- New orchestrator `scripts/apply_patches.py` runs compiled Nim binaries, stages files on tmpfs.
- `scripts/compile-nim-patches.sh` handles Nim compilation with Docker fallback.
- Large inline JS snippets extracted to `js/` directory (shared between patches via `staticRead`).
- CI updated: Nim + nimble installed in build container, ruff lint replaced with Nim compile check.

### Removed
- All `patches/*.py` files (replaced by `patches/*.nim`)
- `pyproject.toml` (was only for ruff linting of Python patches)

---

## 2026-04-18 — Fix computer-use broken by upstream parameter reorder

### Fixed
- **All computer-use tools returning `Unknown tool: [object Object]`**: Upstream reordered the `handleToolCall(toolName, input, sessionCtx)` parameters. Our `LINUX_HANDLER_INJECTION_JS` template used hardcoded `e`/`t`/`r` matching the old order where `t` was the tool name. After the upstream swap, `t` became the session context object, causing every tool dispatch to hit the `default` branch and stringify the object.
- **Fix**: Replaced hardcoded single-letter param references with placeholders (`__TOOL_NAME__`, `__INPUT__`, `__SESSION__`) that are dynamically substituted with the captured minified parameter names from the regex match at patch time. This makes the injection resilient to future parameter renamings or reorderings.
- **`ese` Set false-positive "already applied"**: Upstream added `"linux"` to an *unrelated* Set (not the computer-use gate `BmA`). Initial fix detected it as "already applied" and skipped the real `BmA` Set, leaving `SdA()` returning `false` on Linux — computer-use MCP server never registered (0 tools). Fixed: always apply to all `["darwin","win32"]` Sets first, only fall back to "already applied" if zero unpatched Sets remain.

---

## 2026-04-17 — Fix computer-use zoom on HiDPI / multi-monitor (issue #32)

### Fixed
- **Zoom returns incorrect region on HiDPI / multi-monitor setups**: `_captureRegion` now accepts and applies a `scaleFactor` parameter, converting Electron's logical pixel coordinates to physical pixels before passing to screenshot tools (grim, spectacle+convert, scrot, etc.). Previously coordinates were passed unscaled, causing wrong crop regions when `scaleFactor > 1`.
- **Zoom ignored active display**: The zoom handler passed hardcoded `displayId=0` instead of the user's pinned display (`switch_display`). Now passes `__cuPinnedDisplay` when set, otherwise auto-detects the monitor from the zoom coordinates.

### Added
- **`_findMonByPoint(px, py)`** helper: determines which monitor contains a given coordinate point, used by both zoom and `_captureRegion` for automatic scaleFactor detection.
- **Display diagnostics at startup**: `[claude-cu] diagnostics: displays=[...]` now logs all detected monitors with dimensions, origins, and scale factors — visible when running `claude-desktop` from a terminal.
- **Zoom debug logging**: `[claude-cu] zoom: rect=... sf=...` logs coordinates, scaleFactor, and target monitor for each zoom call.

---

## 2026-04-17 — Cowork crash fix (`t.platform` → `e.platform`) + patch strictness hardening

### Fixed
- **`patches/fix_computer_use_linux.py`** sub-patches 13b/13c/13d injected `(t.platform==="linux"?...)` inside function `qir(e,A,t)`. In that scope `t` is the installed-apps array (no `.platform`) and `e` is the CU config. On win32 the ternary short-circuited; on darwin/linux every cowork session init crashed with `Cannot read properties of undefined (reading 'platform')`, blocking the CLI spawn entirely. Fixed by using the correct parameter `e`. Comment at line 1015–1019 now documents the scope to prevent regression.

### Changed — patch strictness (prevention for the class of bug above)
Four patches previously allowed `[WARN]` + continue / no counter, so silent anchor drift after an upstream release could hide as "everything's fine" while a feature was broken. All four now enforce `EXPECTED_PATCHES` / `patches_applied` with loud `[FAIL]` on any sub-patch miss (see CLAUDE.md §5b):

- `patches/enable_local_agent_mode.py` — `EXPECTED_PATCHES=11`; yukonSilver NH, coworkKappa flag, navigator spoof, single-file test mode all converted WARN→FAIL; idempotency counting added across 6 sub-patches.
- `patches/fix_cowork_spaces.py` — `EXPECTED_PATCHES=3`; silent `"__spaceMgr__"` fallback (the exact silent-bug class) **removed** — missing singleton regex now fails with an investigation hint.
- `patches/fix_asar_folder_drop.py` — `EXPECTED_PATCHES=2`; second-instance argv parser miss no longer marked "non-critical".
- `patches/fix_dock_bounce.py` — `EXPECTED_PATCHES=4`; `requestUserAttention` required (Option A — drift should surface); `app.focus({steal})` split into real-idempotent vs miss.

### Other
- `scripts/claude-desktop-launcher.sh` — cowork socket age-based cleanup disabled (kept as commented-out block). The 24 h `find -mmin +1440` heuristic was deleting live sockets of healthy long-running daemons; pending replacement with a proper connect-probe health check.

---

## 2026-04-17 — Quick Entry hotkey: GNOME bypass via `gsettings` + CLI trigger (issue #38)

The portal-based path from commit 814e8fb is correct for KDE/Hyprland but unreliable on GNOME — the xdg-desktop-portal GlobalShortcuts approval notification is easy to miss, and Electron's `globalShortcut.register()` returns `true` either way, so the hotkey silently doesn't fire. Empirical check: on this project's Ubuntu GNOME Shell 48 VM, `gsettings get org.gnome.settings-daemon.global-shortcuts applications` was `@as []` — no app had completed the approval flow — despite the portal being available and all identity signals correctly aligned.

### Added
- **New patch `patches/fix_quick_entry_cli_toggle.py`** (3 sub-patches, strict `EXPECTED_PATCHES=3`):
  - **A**: capture the Quick Entry show handler into `globalThis.__ceQuickEntryShow`. Anchored on the stable `.QUICK_ENTRY` enum property name inside `XYe(Iw.QUICK_ENTRY, () => {...})`. All minified identifiers captured with `[\w$]+`.
  - **B**: prepend an argv pre-check to `app.on("second-instance", ...)`. If argv contains `--toggle-quick-entry`, invoke the captured handler and return early — don't fall through to upstream main-window show. Anchored on the literal `"second-instance"` (Electron API surface, stable).
  - **C**: first-instance path — schedule a 500 ms `setTimeout` that fires the handler if `process.argv.includes("--toggle-quick-entry")`. Covers the cold-start case where no `second-instance` event fires. Emitted as part of sub-patch A's replacement so A and C either both apply or both don't.
- **New patch `patches/fix_quick_entry_wayland_blur_guard.py`** — replaces the upstream `Po.on("blur", () => EHA(null))` with a focus-tracked variant. On GNOME Wayland, Mutter's focus-stealing prevention declines to transfer focus to Po on show but Chromium still emits phantom `blur` events because the logical focus state changed. The guard registers `focus`/`blur`/`show`/`hide` listeners and only dismisses on blur **if Po was ever focused since the last show**. If focus never fired (phantom blur), the dismiss is skipped — Po stays open until the user presses Escape or submits. X11 / KDE / Hyprland paths are unchanged (Po focuses normally there, so blur-click-outside-dismiss keeps working).
- **Debounce guard in `patches/fix_quick_entry_cli_toggle.py` handler** — on GNOME the `claude-desktop --toggle-quick-entry` CLI gets delivered as TWO `second-instance` events ~500 ms apart for a single Ctrl+Alt+Space press (empirical: launcher fires once, Electron's `second-instance` event fires twice). Upstream `U$t()` implements toggle semantics (`IHA && Po.isVisible() ? EHA(null) : show`), so the second fire saw Po visible and dismissed it via `kjA()` → `Po.blur()` + `Po.hide()` — the "flashes open, closes" symptom. The handler now debounces with a 900 ms window (`if Date.now() - globalThis.__ceQEInvokedAt < 900 return;`); a deliberate second press >900 ms later still toggles normally.
- **Three launcher subcommands** (`scripts/claude-desktop-launcher.sh`):
  - `--install-gnome-hotkey [ACCEL]` — binds ACCEL (default `<Primary><Alt>space`) to `claude-desktop --toggle-quick-entry` via `gsettings`, under slot `/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/claude-desktop-quick-entry/`. Preserves any other custom keybindings (Python helper for safe array manipulation). Idempotent — re-run with a different accelerator to change it.
  - `--uninstall-gnome-hotkey` — removes the slot from the array and resets the per-slot schema.
  - `--diagnose` — one-shot snapshot: session env vars, Electron path + version (reads the bundled `version` file rather than invoking the binary, which would spawn Claude), systemd-run / gsettings / gdbus availability, `.desktop` file presence at the APP_ID path, portal GlobalShortcuts version, `org.gnome.settings-daemon.global-shortcuts applications` contents (empty means no app has completed approval), whether the project hotkey slot is installed with its name/command/binding, recent launcher log tail.

### Behavior
- Portal path (`--enable-features=GlobalShortcutsPortal`) is **unchanged** and remains the default on native Wayland. Sites where it works — KDE via `kglobalaccel` persistent grants, Hyprland via `xdg-desktop-portal-hyprland` — are unaffected.
- GNOME users get a single-command alternative that bypasses the portal entirely. Paths are independent (no auto-fallback, no double-firing).
- `--toggle-quick-entry` is **not** intercepted by the launcher — it passes through to Electron so the patch sees it in `process.argv` / second-instance argv.

### Deliberately out of scope
- No auto-install of the GNOME hotkey on first launch. Silent gsettings writes conflict with users' existing custom keybindings and are hard to audit afterward — opt-in only.
- No portal-Activated verification or self-healing. Two code paths racing is the class of bug we're avoiding.
- No new IPC channel. `app.on('second-instance')` already gives argv in the main process; bouncing through `ipcMain.handle` adds no capability.
- No changes to the XWayland escape hatch (`CLAUDE_USE_XWAYLAND=1`). GNOME 49 has tightened XWayland key-grab policy anyway, so `--install-gnome-hotkey` is the recommended GNOME path.

### References
- [aaddrick/claude-desktop-debian#404](https://github.com/aaddrick/claude-desktop-debian/issues/404) — same symptom reproduced independently on Fedora 43 GNOME 49.
- `wayland.md` has a new Quick Entry section with full troubleshooting and `--diagnose` reference.

---

## 2026-04-17 (v1.3109.0) — Dispatch rename fix + strict-mode patch hardening

### Upstream diff summary (v1.3036.0 → v1.3109.0)
Re-audited 2026-04-17 by diffing both extracted bundles side-by-side. This version bump is **webpack re-minification only** — no structural or feature-flag changes upstream:

- **0** new files in `app.asar` (only renderer asset-hash bumps)
- **0** new `ipcMain.handle(...)` registrations
- **0** new `process.platform` gates (diff lines are all renames)
- **0** new `status:"unavailable"` feature gates
- **0** new GrowthBook flags, **0** removed (same flag set as v1.3036.0)
- **0** new or removed MCP servers (same 17: 3 renderer-facing + 14 backend)
- **Same 19 features** in the static registry + async merger

No new Linux compatibility patches needed; `[\w$]+` regex wildcards absorbed every minifier rename automatically — except the dispatch IPC bridge, fixed below.

Function renames (full list in CLAUDE_FEATURE_FLAGS.md and CLAUDE_BUILT_IN_MCP.md version-history tables): static registry `nA()`→`J0()`; async merger `ode`→`ewA`; gate wrapper `ESe()`→`aFA()`; flag reader `Wr()`→`Ti()`; value flag readers `fs()`→`Es()` and `wA()`→`di()`; listener `Xk()`→`wG()`; platform vars `hi`→`en` (darwin), `xce`→`ws` (win32), `UMe`→`WhA` (darwin\|\|win32); MCP registration `kce()`→`DfA()`.

### Fixed
- **`fix_dispatch_linux.py` sub-patches F (rjt text forward) & J (auto-wake cold parent)** stopped matching on v1.3109.0 because webpack re-minified the dispatch IPC bridge. Variable rename cascade: rjt item `s→n`; auto-wake session `n→i`, notification `s→n`, child session `e→A`, index `r→t`, logger `B/P→M`. Both patterns now use `[\w$]+` captures with backreferences so future minification shifts self-heal.

### Changed — strict-mode patch hardening
Per project rule "a failed sub-patch means upstream changed — investigate, don't silently skip", converted `[WARN]` (silent continue) to `[FAIL] + return False` in every case where a required pattern was not found and no already-patched marker exists:
- `fix_dispatch_linux.py` — C (platform label), D (telemetry gate), F (rjt), J (auto-wake)
- `fix_updater_state_linux.py` — idle-state version/versionNumber
- `fix_native_frame.py` — titleBarStyle, autoHideMenuBar, window icon
- `fix_dock_bounce.py` — backgroundThrottling
- `fix_window_bounds.py` — Quick Entry blur-before-hide
- `fix_cross_device_rename.py` — now idempotent via EXDEV-catch marker detection
- `fix_0_node_host.py` — shellPathWorker

Idempotency tails ("No changes made") and counter-enforced patches left unchanged — those paths are already safe.

---

## 2026-04-16 — Quick Entry fixes: portal identity + transparency (issues #38, #39)

### Fixed
- **Quick Entry hotkey only works when Claude has focus** (issues #38, upstream aaddrick #404): root cause is app identity. `xdg-desktop-portal` identifies unsandboxed apps by their systemd-scope / cgroup name and matches them against the installed `.desktop` file. We previously shipped as `"Claude"` (`app.setName` default, plus `claude-desktop.desktop`), which is not a valid reverse-URL and can't be resolved by the portal → GlobalShortcuts registrations succeed but Activated events never route back to the app. Fix aligns every identity signal on `com.anthropic.claude-desktop`. Credit to the KDE-side reporter who diagnosed the same class of problem for persistent grants in KDE Settings.
- **Quick Entry window shows opaque square behind the rounded card** (issue #39): Chromium transparency silently fails on some Wayland compositors when `--enable-transparent-visuals` isn't set. Adding the flag forces ARGB visuals; the 606×470 Quick Entry window now renders its outer area transparently as intended.

### Changed — launcher (`scripts/claude-desktop-launcher.sh`)
- New constant `APP_ID='com.anthropic.claude-desktop'` — the canonical reverse-URL id used across packaging and runtime.
- **Launch via `systemd-run --user --scope --unit=app-${APP_ID}-$$.scope`** — gives the Electron process a named systemd user scope so the portal resolves cgroup → scope name → matching `.desktop` file. Falls back to direct `exec` if `systemd-run` is unavailable.
- **New Chromium flag `--class=${APP_ID}`** — Wayland `app_id` / X11 `WM_CLASS` now match the `.desktop` filename and `StartupWMClass`.
- **New Chromium flag `--enable-transparent-visuals`** — fixes the #39 "opaque rectangle" symptom on most Wayland configs. Harmless on X11.
- **Electron <40 warning** — prints a clear message on startup (`log` + stderr) pointing users at [electron/electron#49806](https://github.com/electron/electron/issues/49806) and asking them to update. No silent XWayland fallback — the bug is upstream, users should update Electron. `CLAUDE_USE_XWAYLAND=1` remains as a manual escape hatch for users who can't.
- `app.setName("Claude")` is **not** changed — userData (`~/.config/Claude`) stays put.

### Changed — packaging
- `.desktop` filename is now `com.anthropic.claude-desktop.desktop` across every format (RPM, DEB, AUR, AppImage, Nix). `StartupWMClass` updated to match. `Name=` / `Icon=` unchanged.
- Existing pinned shortcuts referencing `claude-desktop.desktop` will need to be re-pinned once (minor one-time inconvenience; the new desktop entry is picked up by `update-desktop-database` automatically).

### Known limitation
- **Nix flake**: the Nix package uses `makeWrapper` rather than our shared launcher script, so the `systemd-run` scope wrap does not apply to Nix builds. `--class` and `--enable-transparent-visuals` are wired in. Portal identity on Nix would require a small wrapper-of-wrapper; deferred.

### Patches — unchanged
- `fix_quick_entry_position.py`, `fix_quick_entry_ready_wayland.py`, `fix_window_bounds.py`, `fix_native_frame.py` — all still correct and still needed; the current symptoms were outside the asar surface they touch.

### References
- electron/electron#49806 — `globalShortcut` fails on Wayland with `GlobalShortcutsPortal` feature enabled.
- electron/electron#49842 — Fix merged 2026-02-19, backported to 40-x-y and 41-x-y. Not backported to 39.

---

## 2026-04-16 (v1.3036.0) — Upstream update, 1 patch removed (obsolete)

### Upstream
- **Version bump:** v1.2773.0 → v1.3036.0
- Same 19 features — no additions or removals
- Function renames: `Hb()`→`nA()` (static registry), `Mle`→`ode` (async merger), `G1e()`→`ESe()` (gate function), `QR()`→`Xk()` (listener), `us()`→`fs()` / `cA()`→`wA()` (value flags), `ooe()`→`kce()` (MCP registration)
- Platform variables renamed: `vs`→`xce` (win32), `r6e`→`UMe` (darwin||win32). `hi` (darwin) unchanged.
- **`Wr()` boolean flag reader name unchanged** — first release in a while without a flag-reader rename
- 4 new GrowthBook flags: `658929541` (LAM setModel buffer check / ccd_lock mitigation), `1496450144` (CLAUDE_CODE_ENABLE_TASKS env var), `2800354941` (plugin/skill alphabetical sort), `2815031518` (LocalSessionManager setModel buffer check / ccd_lock mitigation)
- 3 removed GrowthBook flags: `159894531` (ENABLE_TOOL_SEARCH env-var override — upstream dropped the Desktop-side `"false"` override entirely, user settings.json now passes through), `919950191` (LAM-specific tool search), `2678455445` (MCP SDK server mode)
- Same 17 MCP servers

### Patches
- **Removed: `enable_local_agent_mode.py` Patch 3c** — flag `159894531` no longer exists. Upstream removed the ENABLE_TOOL_SEARCH="false" Desktop override that the patch was working around. `ENABLE_TOOL_SEARCH` now passes through from the user's environment / `~/.claude/settings.json` without Desktop interference. The patch replaced the only failing sub-patch — everything else applied cleanly.
- All other 39 patches (38 Python + 1 JS) applied without modification — `[\w$]+` regex patterns handled all renames automatically

### Documentation
- **CLAUDE_FEATURE_FLAGS.md** — updated all function names (static registry, async merger, gate function, listener, value-flag readers, MCP registration) and platform-variable names, added new flags section, removed flags section, version history entry
- **CLAUDE_BUILT_IN_MCP.md** — version number updated, registration function rename noted, version history entry
- **CHANGELOG.md** — this entry

---

## 2026-04-16 (v1.2773.0) — Upstream update, all patches applied (no fixes needed)

### Upstream
- **Version bump:** v1.2581.0 → v1.2773.0
- Same 19 features, no additions or removals
- `chillingSlothFeat` gate changed: `process.platform!=="darwin"` → `r6e` (darwin||win32 combined variable). Our patches handle this gracefully (Patch 1 finds 1 match instead of 2, elif branch; Patch 3 merger override still forces supported)
- `floatingAtoll` now always `{status:"supported"}` unconditionally (was preference-gated via `floatingAtollActive` + GrowthBook `1985802636` listener). Listener for `1985802636` removed
- Function renames: `iA()`→`Hb()` (static registry), `jue`→`Mle` (async merger), `XEe()`→`G1e()` (gate function), `Yr()`→`Wr()` (flag reader), `VI()`→`QR()` (listener), `xs()`→`us()` / `_A()`→`cA()` (value flags)
- Platform variables renamed: `_s`→`vs` (win32), `c3e`→`r6e` (darwin||win32), new named `pi` (darwin)
- MCP registration function renamed: `One()`→`ooe()`
- Computer-use Set variable renamed: `ese`→`ele`, checker `Lte()`→`Jne()`
- 4 new GrowthBook flags: `919950191` (LAM tool search), `2140326016` (author stubs error), `2216480658` (VM outputs), `3858743149` (maxThinkingTokens config, default 4000)
- 3 removed GrowthBook flags: `1585356617` (epitaxy routing), `2199295617` (AutoArchiveEngine), `4201169164` (remote orchestrator — was already hardcoded off)
- Same 17 MCP servers (Chrome, mcp-registry, office-addin, radar, computer-use, terminal, visualize, scheduled-tasks, cowork-onboarding, dev-debug, plugins, Claude Preview, dispatch, cowork, session_info, workspace, ccd_session)

### Patches
- **Enhanced: `enable_local_agent_mode.py`** — added Patch 3c: force GrowthBook flag `159894531` to true (2 call sites). Without this, Desktop sets `ENABLE_TOOL_SEARCH="false"` as env var when spawning the CLI, silently overriding the user's `~/.claude/settings.json`. With the patch, CCD sessions get `"auto"` and LAM sessions get the correct gate value — matching macOS/Windows behavior.
- All other 39 patches applied without modification (38 Python + 1 JS) — `[\w$]+` regex patterns handled all renames automatically

---

## 2026-04-15 — Fix integrated terminal (node-pty) loading on all distros

### Bug Fix
- **Integrated terminal broken** — `node-pty`'s native `pty.node` was packed inside `app.asar` where Electron can't `dlopen()` native modules. Fixed `build-patched-tarball.sh` to use `asar pack --unpack "{**/*.node,**/spawn-helper}"` so Electron's loader redirects `require()` to `app.asar.unpacked/`.
- **Missing `spawn-helper`** — `@electron/rebuild` only builds `.node` modules, not executables. Added `gcc` build of `spawn-helper` from node-pty source (pure C, no Node deps). Required by `pty.fork()` to spawn PTY shell processes.
- **All distros covered** — the tarball produced by `build-patched-tarball.sh` is consumed by all packaging scripts (Arch PKGBUILD, Debian, RPM, AppImage, Nix) via `cp -r app/*`, so the fix propagates automatically.
- **ARM64 + glibc-compat** — updated `scripts/rebuild-pty-for-arch.sh` and the CI inline glibc-compat Docker rebuild step to also build and install `spawn-helper` alongside `pty.node`.

---

## 2026-04-14 (v1.2581.0) — Upstream update, all patches applied (1 fixed)

### Upstream
- **Version bump:** v1.2278.0 → v1.2581.0
- **New feature: `coworkKappa`** — 19th feature flag added. Static entry `sPn()` always unavailable; async override `aPn()` depends on `yukonSilver` + GrowthBook flag `123929380`. Gates a `consolidate-memory` skill ("Reflective pass over memory files — merge duplicates, fix stale facts, prune the index") and auto-memory directory for typeless sessions. **Enabled on Linux** — forced flag `123929380` to true (3 call sites) and added merger override. Purely local file I/O, no VM needed.
- Async merger `jue` now uses 3-way `Promise.all([tPn(), Xsr(), aPn()])` (was 2-way) adding `coworkKappa` alongside `louderPenguin` and `operon`
- Function renames: `eA()`→`iA()` (static registry), `yue`→`jue` (async merger), `CEe()`→`XEe()` (gate function), `Zr()`→`Yr()` (flag reader)
- Platform variables renamed: `vs`→`_s` (win32), `IOe`→`c3e` (darwin||win32)
- 1 new GrowthBook boolean flag: `123929380` (coworkKappa / consolidate-memory skill)
- 1 removed GrowthBook flag: `4040257062` (memory path routing — was new in v1.1348.0)
- Same 6 MCP servers (Chrome, mcp-registry, office-addin, radar, visualize, computer-use)

### Patches
- **Fixed: `fix_tray_dbus.py`** — tray variable pattern was too strict: used `\w+` which can't match `$` in JS identifiers (tray variable is now `$m`), and required `});` immediately before `let XX=null;` but the event listener registration now sits in between. Changed to `[\w$]+` and removed the `\}\);` prefix from the pattern.
- **Enhanced: `enable_local_agent_mode.py`** — added `coworkKappa` as 9th feature override in merger + bypassed GrowthBook flag `123929380` (3 call sites). Enables `/consolidate-memory` skill and auto-memory directory for sessions on Linux.
- All other 34 patches applied without modification — `[\w$]+` regex patterns handled the renames automatically

### ARM64 / Raspberry Pi 5
- **ARM64 integrated terminal** — node-pty is now cross-compiled for arm64 via Docker + QEMU in CI, replacing the old "strip x86_64 pty.node" workaround. All ARM64 packages (deb, rpm, AppImage) now include a working integrated terminal.
- **New: `scripts/rebuild-pty-for-arch.sh`** — reusable script for cross-compiling node-pty to any target architecture. Verifies the produced binary matches the target arch.
- **Nix aarch64-linux** — `packaging/nix/package.nix` now lists `aarch64-linux` in `meta.platforms`
- **Raspberry Pi 5** — added to supported devices in README alongside DGX Spark and Jetson
- **`enable_local_agent_mode.py`** — added `coworkKappa:{status:"supported"}` to feature merger overrides and force-enabled GrowthBook flag `123929380` (consolidate-memory skill, auto-memory for typeless sessions)

### Documentation
- **CLAUDE_FEATURE_FLAGS.md** — added `coworkKappa` (19th feature), updated all function names, added flag `123929380`, removed flag `4040257062`, version history entry
- **CLAUDE_BUILT_IN_MCP.md** — version number updated
- **CHANGELOG.md** — this entry

---

## 2026-04-14 (v1.2278.0) — Upstream update, all patches applied (3 fixed)

### Upstream
- **Version bump:** v1.1617.0 → v1.2278.0
- **No structural changes** to feature flag architecture — same 18 features, same 3-layer system
- Function renames only: `wb()`→`eA()` (static registry), `Soe`→`yue` (async merger), `bbe()`→`CEe()` (gate function), `rn()`→`Zr()` (flag reader), `Db()`→`_A()` / `Gs()`→`xs()` (value flags)
- **`chillingSlothFeat` gate changed** from darwin-only (`g5e`) to darwin||win32 (`IOe`) — Linux still excluded, handled by merger override
- Platform booleans now named `hi` (darwin), `vs` (win32), `IOe` (combined)
- 5 new GrowthBook boolean flags: `286376943` (plugin skills), `1434290056` (dispatch permissions), `2345107588` (GrowthBook cache), `2392971184` (replay messages), `2725876754` (org CLI exec policies)
- 1 new value flag: `1893165035` (SDK error auto-recovery config)
- New `index.pre.js` bootstrap file with enterprise config loading
- Enterprise config switched from switch/case to ternary structure
- Same 6 MCP servers (Chrome, mcp-registry, office-addin, radar, visualize, computer-use)

### Patches
- **Fixed: `fix_cowork_first_bash.py`** — upstream renamed event socket functions (`ZVt`→`$er`, `Sq`→`oH`, `Ts`→`Ps`) and variable (`mA`→`nE`). Converted from exact byte match to regex pattern with dynamic variable detection. Now finds the events socket variable by anchoring on `subscribeEvents` context.
- **Fixed: `fix_cowork_linux.py` Patch F** — `$w` function renamed to `ub`. Changed hardcoded `\$w\(` in regex to `([\w$]+)\(` to match any function name dynamically.
- **Fixed: `fix_enterprise_config_linux.py`** — enterprise config structure changed from switch/case (`case"win32":VAR=FUNC();break;default:VAR={};break`) to ternary chain (`process.platform==="darwin"?FUNC_D():process.platform==="win32"?FUNC_W():{}`). Updated regex pattern to match the new ternary form. Now also patches `index.pre.js` (new bootstrap file) for early-boot enterprise config.
- All other 35 patches applied without modification — `[\w$]+` regex patterns handled the renames automatically

### Documentation
- **CLAUDE_FEATURE_FLAGS.md** — updated all function names, added 5 new boolean flags + 1 value flag, version history entry, `chillingSlothFeat` gate change noted
- **CLAUDE_BUILT_IN_MCP.md** — version number updated
- **CHANGELOG.md** — this entry

---

## 2026-04-11 (v1.1617.0) — Fix Cowork skills/plugins broken by hostLoopMode

### Patches
- **Critical fix: `fix_dispatch_linux.py`** — removed erroneous override of GrowthBook flag `1143815894` (hostLoopMode). Forcing this flag `true` made Desktop bypass the cowork service spawn entirely, falling back to a bare HostLoop SDK that lacks `mcp__workspace__bash` and plugin skill mapping. Result: all Cowork skills (`/pdf`, `/docx`, `/pptx`, etc.) returned "Unknown skill" and sessions completed in ~12ms with zero API calls. Fix: only override flag `3558849738` (dispatch agent name), leave `1143815894` to its default so the cowork service handles session spawning.
- **New sub-patch: `fix_cowork_linux.py` Patch F** — allows `present_files` MCP tool to accept native host paths. Previously, `present_files` only accepted `/sessions/` VM paths; on native Linux without root (no `/sessions/` symlink), all files failed the accessibility check. The patch falls back to checking the host outputs directory.

### Build
- **Copy missing `cowork-plugin-shim.sh`** — the plugin permission bridge file was present in the upstream exe but not copied during build. Without it, Desktop logs a `[warn] ENOENT` on every session start. The shim enables the confirmation UI for plugin operations (e.g., "allow send email?") but is not required for skills to load — the actual skills breakage was caused by the hostLoopMode flag above.

---

## 2026-04-10 (v1.1617.0) — Fix RPM glibc compatibility

### Build
- **Fix RPM install failure on Fedora 40** — the node-pty rebuild (added in `6509b00`) compiled `pty.node` inside the `archlinux:base-devel` CI container, which links against glibc 2.42 (Arch rolling release). rpmbuild auto-detected this as a package dependency, making the RPM uninstallable on Fedora 40 (glibc 2.39). Fix: added a post-processing CI step that rebuilds `pty.node` inside a `node:20-bullseye` container (Debian 11, glibc 2.31), then repackages the tarball. This makes the RPM compatible with Fedora 38+, Ubuntu 20.04+, Debian 11+, and RHEL 9+.

---

## 2026-04-10 (v1.1617.0) — New patch: fix dispatch outputs dir

### Patches
- **New patch: `fix_dispatch_outputs_dir.py`** — fixes "Show folder" opening an empty outputs directory for dispatch sessions. On Linux with the native Go backend, the dispatch parent and child sessions have separate directories. When the parent's outputs dir is empty, the patch scans sibling session directories for one that has files and opens that instead. Uses `[\w$]+` regex wildcards and `require("fs")`/`require("path")` for version resilience.

---

## 2026-04-10 (v1.1617.0) — Upstream update, 38 patches (3 new)

### Upstream
- **Version bump:** v1.1348.0 → v1.1617.0
- **No structural changes** to feature flag architecture — same 18 features, same 3-layer system
- Function renames only: `gb()`→`wb()` (static registry), `eoe`→`Soe` (async merger), `Kwe()`→`bbe()` (gate function), `tn()`→`rn()` (flag reader), `LI()`→`ZI()` (listener), `js()`→`Gs()` / `$b()`→`Db()` (value flags)
- Platform gate variable renamed: `z5e`→`g5e` (same `darwin||win32` pattern)
- computerUse Set variable renamed: kept as `Hae` with `Lte()` checker
- No new GrowthBook flag IDs added or removed
- **New MCP server: `radar`** — records actionable items (`record_card` tool), currently **disabled** (`isEnabled:()=>!1`)
- **New renderer windows:** `buddy_window/`, `find_in_page/`
- **New infrastructure:** `transcript-search-worker/`, `sqlite-worker/`
- **New dependencies:** `node-pty` (1.1.0-beta34), `ws` (^8.18.0), `@ant/imagine-server`
- Operon: same 33 sub-interfaces, no changes
- 3 force-ON GrowthBook flags upstream: `2976814254`, `3246569822`, `1143815894` (hardcoded in `m6r` map) — note: our patch no longer overrides `1143815894` (see 2026-04-11 fix)

### Patches
- All 35 existing patches applied without modification — minified variable names changed but `[\w$]+` regex patterns handled the renames automatically
- **New patch: `fix_imagine_linux.py`** — enables Imagine/Visualize MCP server on Linux by forcing GrowthBook flag `3444158716`. Provides `show_widget` (inline SVG/HTML rendering) and `read_me` (CSS/theme guidance) tools in Cowork sessions. No platform gate exists upstream — only the server-side flag was blocking it.
- **New patch: `fix_cowork_sandbox_refs.py`** — replaces upstream system prompts and tool descriptions that tell the model it runs in "a lightweight Linux VM (Ubuntu 22)" / "isolated sandbox". On Linux with the native Go backend there is no VM — the model now correctly understands it runs directly on the host. Patches: bash tool description (Edn function), cowork identity prompt, computer use explanation, and 3× "isolated Linux environment" references.
- **New patch: `fix_cowork_first_bash.py`** — fixes first bash command in Cowork sessions returning empty output. Root cause: events socket (`yUt`) opens async but `qTe()` sends spawn immediately via the RPC socket — on Linux the command completes before events are subscribed. Fix: poll-wait for `mA` (events socket connection) before spawning. Not visible on macOS/Windows where the VM boot delay masks the race.

### Documentation
- **CLAUDE_FEATURE_FLAGS.md** — updated function names, version history table
- **CLAUDE_BUILT_IN_MCP.md** — new `radar` server (full tool schema), expanded `visualize` server docs, platform gate variable renames, node-pty status, version notes
- **README.md** — added `fix_imagine_linux.py` to patch table
- **CHANGELOG.md** — this entry

### Build
- **node-pty rebuilt for Linux** in `build-patched-tarball.sh` — installs source from npm, rebuilds against Electron 40.8.5 headers via `@electron/rebuild`, replaces Windows PE32+ binaries with Linux ELF. Enables the integrated terminal and `read_terminal` MCP tool. Build dependency: `npx` (already required for asar).

### Known Limitations
- **Radar**: Server disabled at MCP level (`isEnabled:()=>!1`), session creation in renderer code. Not activatable yet.

## 2026-04-08 (v1.1348.0) — Upstream update, all 34 patches apply cleanly

### Upstream
- **Version bump:** v1.1062.0 → v1.1348.0
- **No structural changes** to feature flag architecture — same 18 features, same 3-layer system
- Function renames only: `Ow()`→`gb()` (static registry), `xse`→`eoe` (async merger), `m0e()`→`Kwe()` (gate function), `rn()`→`tn()` (flag reader), `wR()`→`LI()` (listener), `Js()`→`js()` / `j1()`→`$b()` (value flags)
- New GrowthBook boolean flag: `4040257062` (memory path routing for non-session contexts)
- New GrowthBook value flags: `254738541` (prompt), `4066504968` (setup-cowork skill config), `365342473` (shouldScrubTelemetry)
- New value flag keys: `1978029737` gained `artifactMcpConcurrencyLimit`, `idleGraceMs`, `disableSessionsDiskCleanup`, `sessionsBridgePollIntervalMs`, `coworkMessageTimeoutMs`; `3300773012` gained `scheduledTaskPostWakeDelayMs`, `dispatchJitterMaxMinutes`
- Removed GrowthBook flags: `927037640` (subagent model config), `3190506572` (Chrome permission control)
- Operon sub-interfaces: 31 → 33 (new: `OperonDesktop`, `OperonMcpToolAccessProvider`)
- 3 new cowork tools: `create_artifact`, `update_artifact` (flag `2940196192`), `save_skill` (conditional)
- New `Buddy` BLE device pairing IPC (macOS hardware accessory)
- Terminal server upstream regression: `z5e` (darwin||win32) replaced `LRe` (which included Linux) — already handled by `fix_dispatch_linux.py` `z5e` patch
- `chillingSlothFeat` gate changed from `process.platform!=="darwin"` to `z5e` variable — also handled by `z5e` patch + merger override
- Electron 40.8.5

### Patches
- All 34 existing patches applied without modification — minified variable names changed but `[\w$]+` regex patterns handled the renames automatically
- Terminal server Linux support maintained via existing `fix_dispatch_linux.py` `z5e` patch (no new patch needed)
- **New patch: `fix_buddy_ble_linux.py`** — enables Hardware Buddy (Nibblet M5StickC Plus BLE device) on Linux by forcing GrowthBook flag `2358734848`. BLE communication uses Web Bluetooth via BlueZ — no native code needed. Requires `bluez` package.

### Documentation
- **CLAUDE_FEATURE_FLAGS.md** — updated function names, GrowthBook flag catalog, version history table
- **CLAUDE_BUILT_IN_MCP.md** — new cowork tools, terminal regression note, Operon sub-interfaces
- **CHANGELOG.md** — this entry

## 2026-04-07 — Fix CU system prompt: model no longer misidentifies Linux as macOS

### Fixed
- **fix_computer_use_linux.py** sub-patch 14a: "Separate filesystems" system prompt paragraph replaced with "Same filesystem" on Linux — the CLI and desktop share the same machine, there is no sandbox
- **fix_computer_use_linux.py** sub-patch 14b: macOS app names "Maps, Notes, Finder, Photos, System Settings" replaced with distro-generic terms "the file manager, image viewer, terminal emulator, system settings" (works across Arch, Ubuntu, Fedora, NixOS)
- **fix_computer_use_linux.py** sub-patch 14c: File manager name "Finder" → "Files" on Linux in host filesystem guidance

### Root cause
The CU system prompt builder only distinguished Windows vs non-Windows, giving Linux sessions macOS-specific text ("Separate filesystems", "Finder", sandbox references). The model used these cues plus visual similarity to misidentify Linux desktops as macOS. The `.host-home` path examples (`/Users/alice/...`) were already skipped on Linux due to `hostLoopMode=true`.

## 2026-04-07 — Strict patch validation, `[\w$]+` regex hardening, built-in MCP/flag audit

### Fixed
- **fix_dispatch_linux.py** Patch D: telemetry gate variable `F$e` not matched by `\w+` (contains `$`)
- **fix_startup_settings.py** Patch 2: logger variable changed `re` → `R` upstream; now uses flexible `[\w$]+` pattern
- **fix_computer_use_linux.py** Patch 7: teach overlay gate function `nee()` not in hardcoded allowlist; now uses generic `[\w$]+()&&(` pattern

### Changed
- **16 patch files**: All `\w+` regex patterns matching JS identifiers replaced with `[\w$]+` to handle minified names containing `$`
- **8 patch files**: Lenient success criteria (`patches_applied == 0`) replaced with strict `EXPECTED_PATCHES` check — all sub-patches must succeed or the build fails
- **fix_app_quit.py**: Changed silent `sys.exit(0)` on failure to `sys.exit(1)`

### Docs
- **CLAUDE.md**: Added Section 5b "Patch Strictness Rules" — all sub-patches must match, `[\w$]+` required for JS identifiers
- **CLAUDE_BUILT_IN_MCP.md**: Added `update_plan` Chrome tool, `read_me` widget tool, `cowork-artifact` dynamic servers, `web_search` API built-in, fixed `scheduled-tasks` server name, Operon expanded to 31 sub-interfaces, v1.1062.0 version notes
- **CLAUDE_FEATURE_FLAGS.md**: Added Operon tool inventory (14 brain + 7 compute + 1 dynamic + 4 internal LLM tools), 3 new Operon interfaces, new/removed GrowthBook flags for v1.1062.0

## 2026-04-07 — Portal+PipeWire screenshots for GNOME Wayland 46+ (#28)

### Added
- **fix_computer_use_linux.py**: XDG ScreenCast portal screenshot method with PipeWire restore tokens for GNOME Wayland 46+. First screenshot shows a one-time permission dialog, all subsequent screenshots are silent. Token-aware cascade: if restore token exists, portal goes first (fast, silent); if not, `gnome-screenshot` is tried first (no dialog on older GNOME), with portal as fallback after `gdbus`. Fixes repeated permission dialogs on GNOME 46+ where `gnome-screenshot` and `gdbus ScreenshotArea` are both broken.
- **PKGBUILD.template**: New optdepends `python-gobject` and `gst-plugin-pipewire` for portal screenshots.

### Technical details
- Python script embedded inline (spawned via `python3 -` stdin pipe), no extra files needed
- GStreamer pipeline: single frame capture (`num-buffers=1`) — ~300ms per screenshot with restore token
- Restore token persisted at `~/.config/Claude/pipewire-restore-token`
- Graceful degradation: missing `python3-gi` returns exit code 2, cascade falls through to next method

## 2026-04-07 (v1.1062.0) — Upstream update, fix 3 patches for minified name changes

### Fixed
- **enable_local_agent_mode.py**: HTTP header platform spoof pattern — upstream changed separator from `;` to `,` after `getSystemVersion()` (more declarations on same line). Updated regex to accept `[;,]`.
- **fix_asar_folder_drop.py**: File-drop convergence function renamed (`noe` → `Coe`). Replaced hardcoded `noe` with `\w+` wildcard so the pattern survives future renames.
- **fix_quick_entry_ready_wayland.py**: Ready-to-show variable names changed (`NEe` → `YEe`, `nK` → `AK`). Replaced hardcoded literal match with regex-based extraction of variable names.

### Changed
- Upstream version: v1.569.0 → v1.1062.0
- Feature flag function renames: `$w()` → `Ow()`, `tse` → `xse`, `V0e()` → `m0e()`, `Sn()` → `rn()`
- 2 new GrowthBook flags: `2114777685` (cowork session CU gate), `3371831021` (cuOnlyMode)
- 6 dispatch-era GrowthBook flags removed upstream

### Docs
- **CLAUDE_FEATURE_FLAGS.md**: Updated all function names, GrowthBook catalog, version history table for v1.1062.0
- **CLAUDE_BUILT_IN_MCP.md**: Added new `cowork-onboarding` MCP server (#8) with `show_onboarding_role_picker` tool (gated by GrowthBook `2114777685`); renumbered servers 9→16; version header updated

## 2026-04-06 (v1.569.0) — Linux-aware CU tool descriptions, gnome-screenshot priority

### Added
- **fix_computer_use_linux.py** sub-patch 13 (13a–13g): Fix computer-use tool descriptions for Linux. The upstream `V7r()` builder produces descriptions that tell the model "This computer is running macOS", reference Finder/bundle identifiers, and warn about allowlist gates that are bypassed on Linux. Seven sub-patches wrap key description strings in `process.platform` checks: (a) `Lf` allowlist gate suffix → empty on Linux, (b) `request_access` says "Linux" with correct file-manager info, (c–d) app identifiers use WM_CLASS not macOS bundle IDs, (e) `open_application` drops allowlist requirement, (f–g) `screenshot` removes allowlist references. Non-fatal — descriptions don't affect tool functionality.

### Changed
- **fix_computer_use_linux.py**: Reordered GNOME Wayland screenshot cascade — `gnome-screenshot` now takes priority over `gdbus` (GNOME Shell D-Bus). `gnome-screenshot` is more widely available (works on Ubuntu GNOME where the D-Bus interface may be absent), so it should be tried first with `gdbus` as fallback.

### Docs
- **CLAUDE_BUILT_IN_MCP.md**: Rewrote Computer Use tools table with verbatim upstream descriptions (v1.569.0) and platform-dependent notes showing what Linux patches change.
- **CLAUDE.md**: Updated Wayland GNOME screenshot tool order, sub-patch count (12→13), added sub-patch 13 row.

## 2026-04-06 (v1.569.0) — Add gnome-screenshot fallback for Wayland GNOME, Ubuntu build script

### Fixed
- **fix_computer_use_linux.py**: `gnome-screenshot` was never tried on Wayland GNOME sessions — it was only in the X11 code path. If `gdbus` (GNOME Shell D-Bus) failed, screenshots fell through directly to the Electron `desktopCapturer` fallback. Added `gnome-screenshot` as a Wayland GNOME fallback (full capture + ImageMagick crop, with uncropped fallback). Updated diagnostics to include it in relevant-tools and cascade-order output.

### Added
- **scripts/build-ubuntu-local.sh**: Local build script for Ubuntu/Debian — downloads the latest exe, applies patches, and builds an installable `.deb`.

### Changed
- **scripts/build-patched-tarball.sh**: Added `SKIP_SMOKE_TEST=1` env var to allow skipping the Electron smoke test on systems without `electron`/`xvfb-run`.

## 2026-04-06 (v1.569.0) — Add runtime diagnostics logging for all patches

### Added
- **fix_computer_use_linux.py**: Startup diagnostics IIFE logs session type, DE, available/missing tools, input backend, and screenshot cascade order to stdout/stderr (visible when running `claude-desktop` from a terminal). First-use logging for each input operation (mouse, click, key, type, scroll, drag) shows which backend handled it.
- **fix_browser_tools_linux.py**: Logs native host presence and detected browser profiles at startup.
- **fix_claude_code.py**: Logs which path the CLI binary was found at, or warns with install instructions if missing.
- **fix_quick_entry_position.py**: One-time log for cursor positioning method (xdotool, hyprctl, or Electron fallback).
- **CLAUDE.md**: Added supported distros and session managers reference table.

### Notes
- All diagnostics use structured `[tag] category: detail` format. Visible when running `claude-desktop` from a terminal. Not written to `main.log` (that file uses Electron's structured logger).

## 2026-04-05 (v1.569.0) — Fix Quick Entry focus on X11/XWayland

### Fixed
- **fix_quick_entry_position.py**: Quick Entry window opened but didn't receive keyboard focus on X11 — typing, Escape, and click-outside-to-dismiss all failed until manually clicking inside. Root cause: X11 WMs ignore Electron's `_NET_ACTIVE_WINDOW` focus request due to focus-stealing prevention. Fix uses `xdotool windowactivate` on X11/XWayland (detected via `XDG_SESSION_TYPE` and `--ozone-platform=x11` argv) with graceful fallback to Electron APIs. Wayland path uses pure Electron `focus()` + `focusOnWebView()` via `xdg_activation_v1`. Retries at 50/150/300ms for async WM processing.

## 2026-04-05 (v1.569.0) — Fix Quick Entry global shortcut on Wayland

### Fixed
- **fix_quick_entry_ready_wayland.py** (new): Quick Entry overlay never appeared on native Wayland even though the global shortcut fired correctly. Root cause: Electron's `ready-to-show` event never fires for transparent frameless BrowserWindows on Wayland, and Claude's code awaits it indefinitely. Fix adds a 200ms `Promise.race` timeout so the window proceeds to show.

### Added
- **scripts/build-fedora-local.sh**: Local build script for Fedora — downloads the latest exe, applies patches, and builds an installable RPM.
- **wayland.md**: Troubleshooting guide for stale kglobalaccel entries that can block global shortcut registration on KDE Wayland.

### Notes
- Electron's native `GlobalShortcutsPortal` (`--enable-features=GlobalShortcutsPortal`) works correctly on KDE Wayland — no external D-Bus helper needed. On first launch KDE shows an approval dialog; the permission persists in `kglobalshortcutsrc` across restarts.

## 2026-04-04 (v1.569.0) — Fix app.asar Cowork file-drop on every launch (#24)

### Fixed
- **fix_asar_folder_drop.py**: Rewrote patch to filter `.asar` paths at the `noe()` function — the single convergence point for all file-drop dispatches to Cowork. The previous patch only guarded the `isDirectory` helper, but app.asar fell through to the `existsSync` check and got dispatched as a file instead of a folder. Also guards the second-instance argv parser (`KXn`) as defense-in-depth. Credit: @dvolonnino for identifying the fix.

## 2026-04-03 (v1.569.0) — Fix app menu launch, upstream version bump

### Fixed
- **Desktop files**: Remove `Path=%h` from all .desktop files (#26). `%h` is a field code only valid in the `Exec` key — in `Path` it's treated as a literal string, causing desktop environments (Cinnamon, others) to fail silently when launching from the app menu. The `fix_asar_workspace_cwd.py` patch already handles cwd sanitization in JS, so the .desktop `Path` was unnecessary.

## 2026-04-03 (v1.569.0) — Upstream version bump, patch regex fix

### Fixed
- **enable_local_agent_mode.py**: Async feature merger regex failed because the static registry function was renamed to `$w()` — the `$` character isn't matched by `\w`. Changed regex from `\w+` to `[\w$]+` to handle `$`-prefixed minified names.

### Added
- **fix_dispatch_linux.py**: Force-enable GrowthBook flag `3558849738` (dispatch agent name) on Linux. ~~Also forced `1143815894` (hostLoopMode) — later reverted in 2026-04-11 as it bypassed the cowork service spawn, breaking all skills/plugins.~~

### Changed
- **Version bump to v1.569.0** — upstream switched from 4-part versioning (v1.2.234) to 3-part (v1.569.0). All 31 patches apply cleanly. Same 18 feature flags, no structural changes.
- Function renames: `Uw()`→`$w()` (static registry), `Lse`→`tse` (async merger), `I_e()`→`V0e()` (production gate), `fn()`→`Sn()` (flag reader).
- 3 new GrowthBook flags: `286376943`, `1434290056`, `2392971184`. Flag `1143815894` re-added.

### Docs
- **CLAUDE_FEATURE_FLAGS.md**: Updated all function names, version history table, GrowthBook catalog for v1.569.0.
- **CLAUDE_BUILT_IN_MCP.md**: Updated version header.

## 2026-04-03 (v1.2.234) — Fix workspace trust dialog showing "app.asar" (#24)

### Fixed
- **fix_asar_workspace_cwd.py** (new): On first launch, the workspace trust dialog could show "Allow Claude to change files in 'app.asar'?" because the web app resolved `app.getAppPath()` as the default workspace. The new patch injects a `__cdb_sanitizeCwd()` helper that redirects any workspace path containing `app.asar` to `os.homedir()` on Linux. Patches 5 IPC bridge functions: `checkTrust`, `saveTrust`, `start`, and both `startCodeSession` handlers.
- **.desktop files**: Added `Path=%h` across all packaging formats (Arch, RPM, DEB, AppImage) so the working directory defaults to `$HOME` when launching from the app menu, preventing the desktop environment from inheriting an arbitrary cwd.

## 2026-04-02 (v1.2.234) — Session-aware Computer Use tool selection

### Fixed
- **fix_computer_use_linux.py**: Tool selection now uses session type and compositor detection instead of binary existence. Prevents wrong tools on wrong sessions (e.g., grim on KDE Wayland, scrot on Wayland, gnome-screenshot on Wayland GNOME 42+).
- **fix_computer_use_linux.py**: `_isWayland()` now trusts `XDG_SESSION_TYPE` over `WAYLAND_DISPLAY` — fixes false positive when XWayland sets `WAYLAND_DISPLAY` on X11 sessions.
- **fix_computer_use_linux.py**: grim restricted to wlroots compositors (`SWAYSOCK`/`HYPRLAND_INSTANCE_SIGNATURE`), scrot/import/gnome-screenshot restricted to X11.
- **fix_computer_use_linux.py**: Fixed `type()` redundant `_checkYdotool()` that could fall back to xdotool on Wayland if daemon crashed mid-operation.

## 2026-04-02 (v1.2.234) — Nix build fix, docs & packaging improvements

### Fixed
- **flake.nix**: Pass `claude-code = null` to avoid pulling yanked npm tarballs from nixpkgs (e.g. `@anthropic-ai/claude-code@2.1.88` → 404). Users can still override.

### Changed
- **README.md**: Split KDE Plasma / GNOME install commands into separate lines, added socat as optional dependency, improved session-type guidance.
- **packaging/nix/package.nix**: Added `glib` optional dependency for GNOME `gsettings` (flat mouse acceleration).
- **patches/fix_computer_use_linux.py**: Updated doc comment (switch_display uses Electron screen API, not xrandr).

## 2026-04-02 (v1.2.234) — Computer Use multi-monitor & teach overlay fixes

### Fixed
- **fix_computer_use_linux.py**: Multi-monitor coordinate translation — clicks used display-relative coordinates directly with xdotool (absolute). Added `__txC()`/`__untxC()` to translate using the active display's origin offset.
- **fix_computer_use_linux.py**: Teach overlay spawned on wrong monitor — patched `xlr()` to always resolve to primary display on Linux.
- **fix_computer_use_linux.py**: Teach overlay buttons (Next/Exit) unclickable (Electron bug #16777) — override `setIgnoreMouseEvents` to no-op so overlay stays interactive.
- **fix_computer_use_linux.py**: Teach tooltip stuck in upper-left — `getDisplaySize()` missing `originX`/`originY`, `_findMon()` didn't match Electron native display IDs.

### Changed
- **fix_computer_use_linux.py**: Default screenshot display → primary (was displayId=0). Now 12 sub-patches (was 8).

### Docs
- **README.md**: Documented multi-monitor limitation (primary monitor only) and teach overlay behavior.
- **CLAUDE_BUILT_IN_MCP.md**: Updated sub-patch table (8→12), expanded feature flag docs.

## 2026-04-01 (v1.2.234) — Computer Use Wayland fix

### Fixed
- **fix_computer_use_linux.py**: Computer Use now works on all Wayland compositors (tested KDE Plasma + GNOME on Ubuntu). Three bugs fixed:
  1. **Window click-through** — Added `setIgnoreMouseEvents` wrapper so clicks pass through Claude's window to the target app.
  2. **Cursor positioning** — Split ydotool `--absolute` into origin-reset + delay + relative move (single-command was too fast for libinput).
  3. **Keyboard input** — `_mapKeyWayland()` returns raw Linux numeric keycodes. ydotool v1.0.4 `key` only accepts numeric codes, not names.

### Added
- **scripts/setup-ydotool.sh**: One-command setup for Ubuntu/Debian Wayland users. Builds ydotool v1.0.4 from source, configures uinput permissions, starts daemon. Also sets flat mouse acceleration on GNOME.
  Usage: `curl -fsSL https://raw.githubusercontent.com/patrickjaja/claude-desktop-bin/master/scripts/setup-ydotool.sh | sudo bash`

### Docs
- **README.md**: All Wayland compositors need ydotool for input (not just wlroots). Added ydotool setup section with `curl | sudo bash` for Ubuntu/Debian, one-liners for Arch/Fedora, and GNOME flat acceleration note.

### Changed
- **Version bump to v1.2.234** — Major upstream release. Feature flag registry unchanged (same 18 features), but internal function names renamed across the board.
- **fix_computer_use_linux.py**: Platform gate changed from inline `process.platform==="darwin"` to Set-based `ese = new Set(["darwin","win32"])` with `vee()` checker. Updated patch to add `"linux"` to the Set instead of removing individual gates. This single change fixes all computer-use platform checks (server push, chicagoEnabled, overlay init). handleToolCall regex updated for new code structure (Y5e opted-out block before dispatcher).
- **read_terminal MCP server**: Upstream now natively supports Linux (`LRe = isDarwin || isWin32 || isLinux`). **Removed `fix_read_terminal_linux.py`** — patch no longer needed.

### Upstream Changes
- **Computer use**: Platform gate now uses a Set (`ese`) gating `vee()` function, adding Windows support alongside macOS. Linux still requires our patch to add to the Set.
- **Terminal server**: Now natively supports Linux (variable `LRe` includes all three platforms).
- **Registration function renamed**: `Are()` → `One()` for internal MCP server registration.
- **Feature flag function renames**: Static registry `_b()` → `Uw()`, async merger `Cie` → `Lse`, production gate `fve()` → `I_e()`.
- **GrowthBook expansion**: 38+ flag IDs now in use (was ~33 in v1.1.9669). New flags for floatingAtoll state sync (`1985802636`).
- **Operon**: Static entry now unconditionally returns `{status:"unavailable"}` (`$gn()`). Async override introduces 5-second delay before GrowthBook check.

### Docs
- **CLAUDE_FEATURE_FLAGS.md**: Updated for v1.2.234 — new function names (`Uw`, `Lse`, `I_e`), same 18 features.
- **CLAUDE_BUILT_IN_MCP.md**: Updated for v1.2.234 — registration function `Are()` → `One()`, terminal server now natively supports Linux.

## 2026-04-01 (v1.1.9669)

### Changed
- **fix_computer_use_linux.py**: Replaced external clipboard tools (`xclip`, `xsel`, `wl-clipboard`) with Electron's built-in `clipboard` API. Clipboard read/write and type-via-clipboard now use `electron.clipboard.readText()`/`writeText()` directly — no external packages needed.
- **fix_computer_use_linux.py**: Replaced external display enumeration tools (`xrandr`, `wlr-randr`) with Electron's built-in `screen.getAllDisplays()` API for both X11 and Wayland. Eliminates 2 optional dependencies.
- **fix_computer_use_linux.py**: Added `desktopCapturer` + `nativeImage.crop()` as last-resort screenshot fallback before the error throw. Helps on exotic Wayland compositors where no CLI screenshot tool is available.
- **Packaging**: Removed `xclip`, `xsel`, `wl-clipboard`, `wlr-randr`, `xorg-xrandr` from optional dependencies across all formats (PKGBUILD, deb, rpm). 5 fewer packages to install.

### Fixed
- **fix_computer_use_linux.py**: Computer Use clicks now work on all Wayland compositors (KDE, GNOME, wlroots). Three bugs fixed:
  1. **Window hiding before actions** — Added `setIgnoreMouseEvents` wrapper (matching upstream macOS `lB()` behavior) so clicks pass through Claude Desktop's window to the target app behind it.
  2. **ydotool absolute positioning** — Split `mousemove --absolute X Y` into two commands with 50ms delay (origin reset + relative move). The single-command approach sent both events too fast for libinput to process correctly, causing the cursor to land at (0,0).
  3. **ydotool keyboard input** — `_mapKeyWayland()` now returns raw Linux numeric keycodes (e.g. 29 for Ctrl, 56 for Alt) instead of symbolic names. ydotool v1.0.4 `key` command parses names as `strtol()` = 0, silently dropping all key events.
- **fix_computer_use_linux.py**: Screenshot support on non-wlroots Wayland compositors (GNOME, KDE). New fallback chain: `COWORK_SCREENSHOT_CMD` env override → grim (wlroots) → GNOME Shell D-Bus `ScreenshotArea` → spectacle + crop (KDE) → gnome-screenshot → scrot → import. Fixes [claude-cowork-service#13](https://github.com/patrickjaja/claude-cowork-service/issues/13).
- **fix_computer_use_linux.py**: ydotool robustness — `_checkYdotool()` verifies ydotoold daemon is running before attempting ydotool commands. Falls back to xdotool via XWayland if daemon not found.

### Added
- **scripts/setup-ydotool.sh**: One-command ydotool v1.0.4 setup for Ubuntu/Debian Wayland users. Builds from source, configures uinput permissions, and creates a systemd service. Ubuntu/Debian ship ydotool 0.1.8 which has incompatible command syntax. Usage: `curl -fsSL https://raw.githubusercontent.com/patrickjaja/claude-desktop-bin/master/scripts/setup-ydotool.sh | sudo bash`

### Docs
- **README.md**: Fixed Computer Use dependencies — all Wayland compositors (KDE, GNOME, wlroots) require `ydotool` for input automation, not just wlroots. The `xdotool (XWayland)` fallback cannot click native Wayland windows.
- **README.md**: Added `ydotool setup` section with one-liner for Arch/Fedora and `curl | sudo bash` setup script for Ubuntu/Debian.
- **Packaging**: Updated optional dependency descriptions across all formats (PKGBUILD, deb control, rpm spec, nix) to reflect ydotool requirement for all Wayland compositors.

## 2026-03-31 (v1.1.9669)

### Changed
- **Version bump to v1.1.9669** — New upstream release with structural changes to feature flag system.
- **New `computerUse` feature flag** added to static registry (`jun()`, darwin-only). Added override to `enable_local_agent_mode.py` merger patch (8 features now overridden, up from 7).
- **`chillingSlothFeat` darwin gate re-introduced** — Was removed upstream in v1.1.9134, now back. Our Patch 1 regex already handles it.

### Fixed
- **enable_local_agent_mode.py**: Fixed `yukonSilver` regex — function name `$un()` contains `$` which `\w+` doesn't match. Updated pattern to use `[\w$]+` for function names.

### Docs
- **CLAUDE_FEATURE_FLAGS.md**: Updated for v1.1.9669 — 18 features (was 17), new function names, new GrowthBook flags (`3691521536` stealth updater, `3190506572` Chrome perms), remote orchestrator flag `4201169164` removed.
- **CLAUDE_BUILT_IN_MCP.md**: Updated for v1.1.9669 — registration function renamed `Pee()`→`Are()`.

### New Upstream (not patched — not needed)
- **Stealth updater** (flag `3691521536`) — nudges updates when no sessions active. Works on Linux as-is.
- **Epitaxy route** (flag `1585356617`) — new CCD session URL routing with `spawn_task` tool. Not platform-gated.
- **Org plugins path** — returns `null` on Linux (graceful no-op). Only needed for enterprise deployments.
- **Remote orchestrator (manta)** — hardcoded off (`Qhn=!1`). Flag `4201169164` removed from GrowthBook.

## 2026-03-29 (v1.1.9493)

### Changed
- **Version bump to v1.1.9493** — Upstream metadata-only re-release; JS bundles are byte-for-byte identical to v1.1.9310. No new features, MCP servers, or platform checks.
- **Custom themes: visual polish** — Borders now use accent color with subtle alpha (e.g. `#cba6f718`) instead of neutral gray, matching each theme's palette. Added accent-colored scrollbars, dialog/menu/tooltip glow shadows, button hover glow, smooth transitions on interactive elements, and transparent input borders/focus rings for a cleaner look. All 6 theme JSON files updated.

### Fixed
- **fix_process_argv_renderer.py**: Platform spoof pattern (`platform="win32"`) no longer exists in mainView.js. Added primary pattern matching `exposeInMainWorld("process",<var>)` to insert `argv=[]` before the expose call. Old spoof-based and appVersion-based patterns retained as fallbacks.
- **enable_local_agent_mode.py**: Async feature merger restructured from arrow function `async()=>({...Oh(),...})` to block body with `Promise.all` and explicit `return{...vw(),...}`. Added new regex for the block-body format; old arrow-function pattern retained as fallback.

### Docs
- **CLAUDE_BUILT_IN_MCP.md**: Expanded Claude Preview section with full tool catalog (13 tools), `.claude/launch.json` configuration, and architecture description. Updated to v1.1.9493.
- **CLAUDE.md**: Added CI-managed files section documenting that README install command versions are updated automatically by CI.

## 2026-03-29 (v1.1.9310-5)

### Fixed
- **Nix hash mismatch** (#19) — CI computed the Nix SRI hash from the locally-built tarball artifact, but users download from GitHub Releases. Non-deterministic tar builds across CI re-runs caused the hash to drift from the actual release asset. Fixed by computing the hash from the downloaded release tarball instead of the build artifact. Reverted `package.nix` hash to match the actual released tarball.

## 2026-03-28 (v1.1.9310-4)

### Fixed
- **Dispatch: SendUserMessage now works natively** — CLI v2.1.86 fixed the `CLAUDE_CODE_BRIEF=1` env var parser. The Ditto dispatch orchestrator agent now calls `SendUserMessage` directly — no synthetic transform needed. Removed Patch I (bridge-level text→SendUserMessage workaround)

### Changed
- **Dispatch: removed Patch I** — The synthetic `SendUserMessage` transform in `fix_dispatch_linux.py` is no longer needed. Patch F (rjt bridge filter widening) retained as defense-in-depth for edge cases
- **Dispatch: documented Ditto architecture** — Added [Dispatch Architecture](#dispatch-architecture) section to README documenting the orchestrator agent, session types (`chat`/`agent`/`dispatch_child`), and Linux adaptations
- **SEND_USER_MESSAGE_STATUS.md** — Complete rewrite reflecting fixed state: Ditto architecture, `--disallowedTools` discovery, `present_files` interception, `SendUserMessage` full signature, version bisect updated through v2.1.86

## 2026-03-28 (v1.1.9310-3)

### Fixed
- **Launcher shebang**: Removed two leading spaces before `#!/usr/bin/env bash` that caused `Exec format error` when launched from desktop entries or protocol handlers (kernel requires `#!` at byte 0). Terminal launches were unaffected. (#17)

### Changed
- **Build: shebang validation**: `build-patched-tarball.sh` now validates that the launcher script has `#!` at byte 0 before creating the tarball, preventing this class of bug from reaching users

## 2026-03-27 (v1.1.9310)

### Changed
- **Launcher: native Wayland by default** — Wayland sessions now use native Wayland instead of XWayland. Global hotkeys (Ctrl+Alt+Space) work via `xdg-desktop-portal` GlobalShortcuts API (KDE, Hyprland; Sway/GNOME pending upstream portal support). Set `CLAUDE_USE_XWAYLAND=1` to force XWayland if needed. Niri sessions still auto-forced to native Wayland. The old `CLAUDE_USE_WAYLAND=1` env var is now a no-op (native is the default).
- **CI**: Remove push trigger from release workflow — now runs only on nightly schedule (2 AM UTC) or manual dispatch

### Fixed
- **fix_utility_process_kill.py**: Logger variable changed from `\w+` name to `$` — updated pattern to `[\w$]+` for the `.info()` call
- **fix_detected_projects_linux.py**: Same `$` logger issue — updated pattern to `[\w$]+` for the `.debug()` call
- **fix_dispatch_linux.py**: Same `$` logger issue in sessions-bridge gate pattern and auto-wake parent pattern — updated all logger references to `[\w$]+`. Dispatch now applies 8/8 sub-patches (was 6/8)

### New Upstream
- **Operon (full-stack web agent)**: Still gated behind flag `1306813456`, returns `{status:"unavailable"}` unconditionally. Will need Cowork-style patch when activated
- **Epitaxy (new sidebar mode)**: No platform gate — works on Linux as-is
- **Imagine (visual creation MCP server)**: No platform gate — works on Linux as-is

## 2026-03-27 (v1.1.9134)

### Fixed
- **enable_local_agent_mode.py — Patch 7 (mainView.js platform spoof)**: Variable `$s` contains `$` which isn't matched by `\w+`. Changed regex to use `[\w$]+` for filter variable names in `Object.fromEntries(Object.entries(process).filter(([e])=>$s[e]))`.
- **fix_computer_use_linux.py — Sub-patch 6 rewrite (hybrid handler)**: Replaced full `handleToolCall` replacement with a hybrid early-return injection. Teach tools (`request_teach_access`, `teach_step`, `teach_batch`) now fall through to the upstream chain (which uses `__linuxExecutor` via sub-patches 3-5), enabling the teach overlay on Linux. Normal CU tools keep the fast direct handler. Also fixed: variable name collisions (`var c` hoisting vs upstream `const c`).
- **fix_computer_use_linux.py — Sub-patch 8 rewrite (tooltip-bounds polling)**: Previous fix polled cursor against `getContentBounds()` (= full screen) so `setIgnoreMouseEvents(false)` was permanently set, blocking the entire desktop. Now queries the `.tooltip` card's actual `getBoundingClientRect()` from the renderer via `executeJavaScript`, checks cursor against card bounds with 15px padding. Also fixed stale cursor: Electron's `getCursorScreenPoint()` returns frozen coordinates on X11 when cursor isn't over an Electron window — now uses `xdotool getmouselocation` → `hyprctl cursorpos` → Electron API fallback chain (cached 100ms).
- **fix_computer_use_linux.py — Sub-patches 9a/9b (step transition)**: Neutralized `setIgnoreMouseEvents(true,{forward:true})` calls in `yJt()` (show step) and `SUn()` (working state) on Linux. These fought with the polling loop during step transitions. Polling now has sole control of mouse event state on Linux, with 400ms grace period.
- **fix_computer_use_linux.py — `listInstalledApps()` app resolution**: Teach mode failed with `"reason":"not_installed"` because `.desktop` display names (e.g., "Thunar File Manager") didn't match model requests (e.g., "Thunar"). Now emits multiple name variants per app: full name, short name (first word), exec name, Icon= bundleId (reverse-domain), .desktop filename. Also scans Flatpak app directories.
- **fix_computer_use_linux.py — `switch_display`**: Real implementation using `xrandr` display enumeration and `globalThis.__cuPinnedDisplay` state tracking. Screenshots respect pinned display. Replaces the previous "not available" stub.
- **fix_computer_use_linux.py — `computer_batch`**: Fixed return format to match upstream's `{completed:[...], failed:{index,action,error}, remaining:[...]}` structure instead of only returning the last result.

### Removed
- **fix_tray_path.py** — Deleted: redundant since `fix_locale_paths.py` already replaces ALL `process.resourcesPath` references globally (including the tray path function). Patch count: 33→32.

### New Upstream
- **New MCP server: `ccd_session`** — Provides `spawn_task` tool to spin off parallel tasks into separate Claude Code Desktop sessions. Gated by CCD session + server flag `1585356617`. Already Linux compatible (no platform gates).
- **5 new Computer Use tools** — `switch_display` (multi-monitor), `computer_batch` (batch actions), `request_teach_access`, `teach_step`, `teach_batch` (guided teach mode). Total tools: 22→27. All 5 now Linux compatible.
- **New feature flag: `wakeScheduler`** — macOS-only Login Items scheduling (gated by `Kge()` + darwin). Not needed on Linux — the scheduled tasks engine is platform-independent (`setInterval` + cron evaluation). Tasks fire on wake-up if missed during sleep.
- **Operon expanded**: 18→28 sub-interfaces (9 new: `OperonAgentConfig`, `OperonAnalytics`, `OperonAssembly`, `OperonHostAccessProvider`, `OperonImageProvider`, `OperonQuitHandler`, `OperonServices`, `OperonSessionManager`, `OperonSkillsSync`). Still gated behind flag `1306813456`.
- **New GrowthBook flags**: `66187241` + `3792010343` (tool use summaries), `1585356617` (epitaxy/session routing), `2199295617` (auto-archive PRs), `927037640` (subagent model config), `2893011886` (wake scheduler timing). All cross-platform, no patching needed. Removed: `3196624152` (Phoenix Rising updater).

### Added
- **Unified launcher across all packaging formats** — RPM, DEB, and AppImage now use the full launcher script (Wayland/X11 detection, SingletonLock cleanup, cowork socket cleanup, logging) instead of minimal 2-3 line stubs. Launcher auto-discovers Electron binary and app.asar paths at runtime. Fixes [#13](https://github.com/patrickjaja/claude-desktop-bin/issues/13).
- **GPU compositing fallback (`CLAUDE_DISABLE_GPU`)** — New env var to fix white screen on systems with GBM buffer creation failures (common on Fedora KDE / Wayland). `CLAUDE_DISABLE_GPU=1` disables GPU compositing; `CLAUDE_DISABLE_GPU=full` disables GPU entirely.
- **AppImage auto-update support** — AppImages now embed `gh-releases-zsync` update information and ship with `.zsync` delta files. Users can update via `appimageupdatetool`, `--appimage-update` CLI flag, or compatible tools (AppImageLauncher, Gear Lever). Only changed blocks are downloaded.
- **Wayland support in Computer Use executor** — Full auto-detection via `$XDG_SESSION_TYPE`. On Wayland: `ydotool` for input, `grim` for screenshots (wlroots), `wl-clipboard` for clipboard, Electron APIs for display enumeration and cursor position. On X11: existing tools (`xdotool`, `scrot`, `xclip`, `xrandr`). Falls back to X11/XWayland if Wayland tools are not installed. Compositor-specific window info via `hyprctl` (Hyprland) and `swaymsg` (Sway).
- **Fedora/RHEL DNF repository** — RPM packages now published to GitHub Pages alongside APT. One-line setup: `curl -fsSL .../install-rpm.sh | sudo bash`. Auto-updates via `dnf upgrade`. Scripts: `packaging/rpm/update-rpm-repo.sh`, `packaging/rpm/install-rpm.sh`.

### Changed
- **Dependencies** — Moved `nodejs` from `depends` to optional across all formats (Electron bundles Node.js; system node only needed for MCP extensions requiring specific versions). Added Wayland optdeps (`ydotool`, `grim`, `slurp`, `wl-clipboard`, `wlr-randr`) and `xorg-xrandr` with (X11)/(Wayland) annotations. Updated: PKGBUILD.template, debian/control, rpm/spec, nix/package.nix.
- **CLAUDE_BUILT_IN_MCP.md** — Updated for v1.1.9134: new `ccd_session` server, 5 new computer-use tools, registration function rename `IM()`→`Pee()`, expanded Operon sub-interfaces.
- **CLAUDE_FEATURE_FLAGS.md** — Updated for v1.1.9134: new `wakeScheduler` (17 features total), function renames (`dA`→`rw`, `JX`→`yre`, `Oet`→`Kge`, `Hn`→`kn`, `Hk`→`bC`), 4 new GrowthBook flags, 1 removed flag.
- **README.md** — Fedora section updated from manual download to DNF repo with auto-updates. Computer Use feature description updated with Wayland/X11 tool split.

### CI
- **Parallelized GitHub Actions workflow** — Refactored monolithic single-job pipeline into fan-out/fan-in pattern with 8 jobs. Package builds (AppImage, DEB, RPM × 2 architectures), Nix test, and PKGBUILD generation now run in parallel on separate runners after the tarball build. Estimated ~6 min savings per run.

### Notes
- **All 32 patches pass** with zero failures on v1.1.9134.
- **Computer Use teach mode** now works on Linux — the teach overlay is pure Electron `BrowserWindow` + IPC, not macOS-specific. The hybrid handler routes teach tools through the upstream chain while keeping the fast direct handler for normal tools.
- **No new platform gates** blocking core Linux functionality. The 4 new GrowthBook flags and `ccd_session` MCP server are all platform-independent.
- **Verified all existing patches still needed** — upstream has NOT removed darwin gates for chillingSlothFeat, yukonSilver, or navigator spoofs despite initial false positive (caused by inspecting already-patched files).

## 2026-03-25 (v1.1.8629)

### Fixed
- **fix_dispatch_linux.py — Patch A (Sessions-bridge gate)**: Variable declaration changed from single (`let f=!1;const`) to triple (`let f=!1,p=!1,h=!1;const`). Updated regex to handle comma-separated declarations with `(?:\w+=!1,)*` prefix. The gate variable `h` is now `h = f || p` where `p` is the new remote orchestrator flag.
- **fix_dispatch_linux.py — Patch J (Auto-wake parent)**: Logger variable renamed `B` → `P`. Converted from hardcoded byte string to regex with dynamic capture group for the logger variable.
- **fix_dispatch_linux.py — Patch K (present_files unblock)**: Removed `mcp__cowork__present_files` from `RIt` renderer-dependent disallowed tools list. This tool works through the MCP proxy and doesn't need the local renderer. Without this, dispatch file sharing (e.g. PDF generation from phone) gets "Permission denied".

### New Upstream
- **Feature flag `4201169164`** — Remote Orchestrator (codename "manta" / `yukon_silver_manta_desktop`). Alternative to local Cowork: connects to Anthropic's cloud via WebSocket (`wss://bridge.claudeusercontent.com`) instead of local `cowork-svc`. Enabled via env var `CLAUDE_COWORK_FORCE_REMOTE_ORCHESTRATOR=1` or developer setting `isMantaDesktopEnabled`. Not tested on Linux — likely requires Pro account or server-side enablement.
- **16 i18n locale files** — de-DE, en-US, en-XA, en-XB, es-419, es-ES, fr-FR, hi-IN, id-ID, it-IT, ja-JP, ko-KR, pt-BR, xx-AC, xx-HA, xx-LS. Already handled by build script's i18n copy step.
- **Developer setting `isMantaDesktopEnabled`** — New toggle in developer settings: "Forces yukon_silver_manta_desktop (remote orchestrator mode) regardless of GrowthBook".

### Changed
- **CLAUDE_FEATURE_FLAGS.md** — Updated for v1.1.8629: new flag `4201169164` (remote orchestrator), function renames (`Qn`→`Hn`, `Bx`→`Hk`, `lA`→`dA`, `jY`→`JX`, `VKe`→`Oet`), documented remote orchestrator architecture and env vars.

### Notes
- **No new platform gates** — No new `darwin`/`win32`-only patterns found. All 32 existing patches still required.
- **All 32 patches pass** with zero failures on v1.1.8629. Only variable name renames (handled by `\w+` wildcards).

## 2026-03-24 (v1.1.8359)

### Added
- **fix_computer_use_linux.py** — New patch: enables Computer Use on Linux with 6 sub-patches. Removes 3 upstream platform gates (`b7r()`, `ZM()`, `createDarwinExecutor`), provides a Linux executor using xdotool/scrot/xclip/wmctrl, bypasses macOS TCC permissions (`ensureOsPermissions` returns granted), and replaces the macOS permission model (`rvr()` allowlist/tier system) with direct tool dispatch. 22 tools work immediately without `request_access` — no app tier restrictions, no bundle ID matching, no permission dialogs.
- **fix_detected_projects_linux.py** — New patch: enables Recent Projects on Linux. Maps VSCode (`~/.config/Code/`), Cursor (`~/.config/Cursor/`), and Zed (`~/.local/share/zed/`) workspace detection paths. Home directory scanner already works cross-platform.
- **fix_enterprise_config_linux.py** — New patch: reads enterprise config from `/etc/claude-desktop/enterprise.json` on Linux. Returns `{}` if file doesn't exist (preserving current behavior).

### Changed
- **fix_marketplace_linux.py** — Simplified: removed dead Pattern A (runner selector, refactored upstream) and Pattern B (search_plugins, removed upstream). Only Pattern C (CCD gate) remains.
- **CLAUDE_FEATURE_FLAGS.md** — Updated for v1.1.8359: new `operon` feature (#16), function renames, 4 new GrowthBook flags, 2 removed flags.
- **CLAUDE_BUILT_IN_MCP.md** — Updated for v1.1.8359: Operon IPC system (120+ endpoints), visualize factory rename, all 14 MCP servers unchanged.
- **README.md** — Added new patches to table, removed `fix_mcp_reconnect.py`, added Known Limitations section (Browser Tools).

### Removed
- **fix_mcp_reconnect.py** — Deleted: close-before-connect fix is now upstream (since v1.1.4088+). Patch was a no-op.

### Notes
- **Computer Use MCP is back** — Removed in v1.1.7714 (commit 2c69b13) when upstream dropped the standalone `computer-use-server.js`. Now reintroduced as a built-in internal MCP server integrated into `index.js`. Upstream gates it to macOS-only (`@ant/claude-swift`); our patch provides a Linux-native implementation.
- **Operon (Nest)** — Major new upstream feature (120+ IPC endpoints). Currently server-gated (flag `1306813456`), requires VM infrastructure. Not patched — waiting for Anthropic to enable.
- **Browser Tools** — Documented as known limitation. Server registration requires `chrome-native-host` binary (Rust, proprietary, Windows/macOS only).

## 2026-03-23 (v1.1.8308)

### Added
- **fix_office_addin_linux.py** — New patch: enable Office Addin MCP server on Linux by extending the `(ui||as)` platform gate in 3 locations (MCP isEnabled, init block, connected file detection). The underlying WebSocket bridge is platform-agnostic; this enables future compatibility with web Office or LibreOffice add-ins.
- **fix_read_terminal_linux.py** — New patch: enable `read_terminal` built-in MCP server on Linux (was hardcoded to `darwin` only). Reads integrated terminal panel content in CCD sessions.
- **fix_browse_files_linux.py** — New patch: add `openDirectory` to the browseFiles file dialog on Linux. Electron fully supports directory selection on Linux but upstream only enabled it for macOS.

### Fixed
- **fix_process_argv_renderer.py** — Fix for v1.1.8308: hardcoded `Ie` variable name → dynamic `\w+` capture. Upstream renamed the process proxy from `Ie` to `at`.
- **fix_quick_entry_position.py** — Fix for v1.1.8308: hardcoded `ai` window variable → dynamic `[\w$]+` capture group. Upstream renamed Quick Entry window var from `ai` to `Js`.
- **fix_dispatch_linux.py** — Enhanced Patch I: now also transforms `mcp__cowork__present_files` tool_use blocks into SendUserMessage attachments, so file sharing renders on the phone.

### Previous (2026-03-23)

### Fixed
- **fix_dispatch_linux.py — Restore Patch I (text→SendUserMessage transform)** — Claude Code CLI 2.1.x has a bug where `--brief` + `--tools SendUserMessage` does not expose the `SendUserMessage` tool to the model. The model falls back to plain text, which the sessions API silently drops (only `SendUserMessage` tool_use blocks are rendered on the phone). Patch I injects a transform in `forwardEvent()` that wraps plain text assistant messages as synthetic `SendUserMessage` tool_use blocks before writing to the transport.

### Changed
- ~~fix_dispatch_linux.py — Removed Patch I~~ — Reverted: Patch I is needed as a workaround for the CLI `SendUserMessage` bug

### Added
- **CLAUDE_BUILT_IN_MCP.md — Per-session dynamic MCP servers** — Documented 4 SDK-type MCP servers created dynamically per cowork/dispatch session: `dispatch` (6 tools), `cowork` (4 tools), `session_info` (2 tools), `workspace` (2 tools). Includes tool schemas, registration method, allowedTools/disallowedTools logic, and SDK server architecture diagram comparing Mac/Windows VM vs Linux native paths.
- **fix_updater_state_linux.py** — New patch: add `version`/`versionNumber` empty strings to idle updater state so downstream code calling `.includes()` on `version` doesn't crash with `TypeError: Cannot read properties of undefined`
- **fix_process_argv_renderer.py** — New patch: inject `Ie.argv=[]` into preload so SDK web bundle's `process.argv.includes("--debug")` no longer throws TypeError

### Fixed
- **Dispatch text responses now render** — Patched the sessions-bridge `rjt()` filter (Patch F) to forward text content blocks and SDK MCP tool_use responses (`mcp__dispatch__send_message`, `mcp__cowork__present_files`)
- **Navigator platform timing gap** — Changed navigator.platform spoofing from `dom-ready` only to both `did-navigate` + `dom-ready` fallback, closing the window where page scripts see real `navigator.platform` while `process.platform` is already spoofed to `"win32"`
- **Removed diagnostic patches G/H** — forwardEvent and writeEvent logging removed from fix_dispatch_linux.py (no longer needed)

### Documentation
- **CLAUDE.md** — Added "Dispatch Debug Workflow" section with step-by-step debug commands for bridge events, audit analysis, cowork-service args, and session clearing
- **README.md** — Added "Clear Dispatch session" troubleshooting section

## 2026-03-20

### Added
- **Custom Themes (Experimental)** — New `add_feature_custom_themes.py` patch: inject CSS variable overrides into **all windows** (main chat, Quick Entry, Find-in-Page, About) via Electron's `insertCSS()` API. Ships 6 built-in themes (sweet, nord, catppuccin-mocha, catppuccin-frappe, catppuccin-latte, catppuccin-macchiato). Configure via `~/.config/Claude/claude-desktop-bin.json`.
- **themes/** — Community theme directory with ready-to-use JSON configs, screenshots, CSS variable reference (`css-documentation.html`), and `README.md` documenting how to extract app HTML/CSS for theme creation
- **Full-window theming** — Quick Entry gradient, prose/typography (`--tw-prose-*`), `--always-black/white` shadows, checkbox accents, title bar text now all follow the active theme

### Changed
- **CLAUDE_FEATURE_FLAGS.md** — Comprehensive update for v1.1.7714: new `yukonSilverGemsCache` feature (15 total), complete GrowthBook flag catalog (34 boolean + 9 object/value + 3 listener flags), function renames (fp/cN/r1e/xq), version history table updated

### Added
- **fix_quick_entry_position.py** — Two new sub-patches for v1.1.7714:
  - Patch 3: Override position-save/restore (`T7t()`) to always use cursor's display (short-circuits saved position check)
  - Patch 4: Fix show/positioning + focus on Linux — pure Electron APIs, no external dependencies

### Fixed
- **fix_quick_entry_position.py (Patches 1 & 2)** — Fix stale cursor position on Linux: `Electron.screen.getCursorScreenPoint()` only updates when the cursor passes over an Electron-owned window, causing Quick Entry to always open on the app's monitor. Now uses `xdotool getmouselocation` (X11/XWayland) → `hyprctl cursorpos` (Hyprland/Wayland) → Electron API as defensive fallback chain. Both tools are optional — graceful degradation if unavailable.
- **Packaging** — Added `xdotool` as optional dependency across all formats (AUR `optdepends`, Debian `Suggests`, RPM `Suggests`, Nix optional input with PATH wiring)
- **fix_quick_entry_position.py (Patch 4)** — Complete rewrite of Linux Quick Entry positioning and focus:
  - **Positioning**: `setBounds()` before + after `show()` with retries at 50/150ms to counter X11 WM smart-placement. Works on X11, XWayland, and best-effort on native Wayland.
  - **Focus**: Three-layer focus chain — `focus()` (OS window) → `webContents.focus()` (renderer) → `executeJavaScript` to focus `#prompt-input` DOM element (only auto-focuses on initial page load, not on hide/show cycle).
  - Previously the Quick Entry would always open on Claude Desktop's monitor after interacting with the app, making it unusable in multi-monitor setups.
- **CLAUDE_BUILT_IN_MCP.md** — New documentation: built-in MCP server reference
- **docs/** — Screenshots directory

### Fixed
- **fix_dispatch_linux.py** — Fix sessions-bridge logger variable pattern: hardcoded `T` → `\w+` wildcard (logger renamed `T`→`C` in v1.1.7714)
- **fix_cowork_spaces.py** — Fix `createSpaceFolder` API: takes `(parentPath, folderName)` not `(spaceId, folderName)`; adds duplicate folder name dedup with numeric suffix
- **enable_local_agent_mode.py** — Promote platform spoof patches from WARN to FAIL (patches 5, 5b, 6, 7 are now required — if they don't match, the build should fail)
- **fix_utility_process_kill.py** — Promote from WARN/pass to FAIL (exit 1 on 0 matches so CI catches pattern changes)

### Removed
- **computer-use-server.js** — Linux Computer Use MCP server removed (upstream removed `computer-use-server.js` from app root in v1.1.7714; `existsSync` guard fails at runtime, server never registers)
- **fix_computer_use_linux.py** — Computer Use registration patch removed (no server file to register)
- **PKGBUILD** — Removed `scrot` optional dependency (Computer Use removed); added `hyprland` (hyprctl cursor fallback) and `socat` (cowork socket health check)

### Improved
- **scripts/build-local.sh** — Auto-download latest exe with version comparison: queries version API first, skips download if local exe matches latest, saves downloaded exe for future builds

## 2026-03-19

### Changed
- **Update to Claude Desktop v1.1.7464** (from v1.1.7053)

### Added
- **fix_dispatch_linux.py** — New patch: enables Dispatch (remote task orchestration from mobile) on Linux. Four sub-patches:
  - A: Forces sessions-bridge init gate ON (GrowthBook flag `3572572142` — `let f=!1` → `let f=!0`)
  - B: Bypasses remote session control check (GrowthBook flag `2216414644` — `!Jr(...)` → `!1`)
  - C: Adds Linux to `HI()` platform label (`"Unsupported Platform"` → `"Linux"`)
  - D: Includes Linux in `Xqe` telemetry gate so dispatch analytics are not silently dropped
- **fix_window_bounds.py** — New patch: fixes three window management issues on Linux:
  - Child view bounds fix: hooks maximize/unmaximize/fullscreen/moved events to manually set child view bounds (fixes blank white area on KWin corner-snap)
  - Ready-to-show size jiggle: +1px resize then restore after 50ms to force Chromium layout recalculation on first load
  - Quick Entry blur before hide: adds `blur()` before `hide()` for proper focus transfer
- **scripts/claude-desktop-launcher.sh** — New launcher script replacing the bare `exec electron` one-liner:
  - Wayland/X11 detection (defaults to XWayland for global hotkey support, `CLAUDE_USE_WAYLAND=1` for native Wayland)
  - Auto-detects Niri compositor (forces native Wayland — no XWayland)
  - Electron args: `--disable-features=CustomTitlebar`, `--ozone-platform`, `--enable-wayland-ime`, etc.
  - Environment: `ELECTRON_FORCE_IS_PACKAGED=true`, `ELECTRON_USE_SYSTEM_TITLE_BAR=1`
  - SingletonLock cleanup (removes stale lock files from crashed sessions)
  - Cowork socket cleanup (removes stale `cowork-vm-service.sock`)
  - `CLAUDE_MENU_BAR` support (auto/visible/hidden)

### Fixed
- **Navigator spoof changed from Mac to Windows** — `navigator.platform` now returns `"Win32"` instead of `"MacIntel"` and `userAgentFallback` spoofs as Windows, so the frontend shows Ctrl/Alt shortcuts instead of ⌘/⌥. Server-facing HTTP headers still send "darwin" for Cowork feature gating.

### Notes
- 27/27 patches pass (fix_mcp_reconnect.py: upstream fix, no patch needed)
- Feature flag architecture unchanged from v1.1.7053 — same 14 flags, same 3-layer override
- New upstream features in v1.1.7464: SSH remote CCD sessions, Scheduled Tasks (cron), Teleport to Cloud, Git/PR integration, DXT extensions, Keep-Awake
- New sidebar mode: `"epitaxy"` (purpose unknown)
- CoworkSpaces fully implemented on Linux — file-based `_SpacesService` with JSON persistence, 17 CRUD/file methods, push events, and SpaceManager singleton integration. Spaces UI is rendered by the claude.ai web frontend (server-side gated by Anthropic, not desktop feature flags). Dispatch works independently of Spaces (spaceId is optional in session creation)
- Function renames: rp/zM/$Se/oq (was Kh/$M/Qwe/K9)
- eipc UUID: `fcf195bd-4d6c-4446-98e4-314753dfa766` (dynamically extracted)

## 2026-03-17

### Changed
- **Update to Claude Desktop v1.1.7053** (from v1.1.3189)

### Added
- **fix_cowork_spaces.py** — New patch: injects a full file-based CoworkSpaces service on Linux. The renderer calls `getAllSpaces`, `createSpace`, `getAutoMemoryDir`, etc. via eipc but no handler is registered in the main process on Linux (native backend doesn't load). The `_SpacesService` class provides JSON persistence (`~/.config/Claude/spaces.json`), full CRUD for spaces/folders/projects/links, file operations with security validation, push event notifications, and SpaceManager singleton integration so `resolveSpaceContext` works.

### Fixed
- **enable_local_agent_mode.py** — Fix mC() merger pattern: `\w+` → `[\w$]+` for the async merger variable name (was `$M` in this version, `$` not matched by `\w`)

### Notes
- 24/24 patches pass (fix_mcp_reconnect.py: upstream fix, no patch needed)
- New feature flag `floatingAtoll` added upstream (always `{status:"unavailable"}` — disabled for all platforms, no Linux patch needed)
- New settings: `chicagoEnabled`, `keepAwakeEnabled`, `coworkScheduledTasksEnabled`, `ccdScheduledTasksEnabled`, `sidebarMode`, `bypassPermissionsModeEnabled`, `autoPermissionsModeEnabled`
- New developer flags: `isPhoenixRisingAgainEnabled` (new updater), `isDxtEnabled`/`isDxtDirectoryEnabled` (browser extensions), `isMidnightOwlEnabled`
- eipc UUID changed to `316b9ec7-48bb-494d-b1a8-82f8448548fb` (dynamically extracted by fix_computer_use_tcc.py)
- Function renames: Kh/$M/Qwe/K9 (was nh/rO/Ebe/J5)
- `fix_marketplace_linux.py` Patches A & B return 0 matches (patterns refactored upstream); Patch C (CCD gate) still active

## 2026-03-15

### Fixed
- **fix_dock_bounce.py** — Comprehensive fix for taskbar attention-stealing on KDE Plasma and other Linux DEs ([#10](https://github.com/patrickjaja/claude-desktop-bin/issues/10)). Previous approach only patched `BrowserWindow.prototype` methods but missed `WebContents.focus()` which bypasses those overrides entirely and triggers `gtk_window_present()`/`XSetInputFocus()` at the C++ level, causing `_NET_WM_STATE_DEMANDS_ATTENTION`. New approach:
  - **Layer 1 (prevent):** No-op `flashFrame(true)`/`app.focus()`, guard `BrowserWindow.focus()`/`moveTop()`, use `showInactive()` instead of `show()` when app not focused, enable `backgroundThrottling` on Linux, early-return `requestUserAttention()`, **intercept `WebContents.focus()` via `web-contents-created` event** (the key fix — only allow when parent window is focused)
  - **Layer 2 (cure):** On every window blur, actively call the real `flashFrame(false)` on a 500ms interval to continuously clear demands-attention state set by Chromium internals. Stops on focus.

## 2026-03-11

### Changed
- **Update to Claude Desktop v1.1.6041** (from v1.1.5749)

### Fixed
- **fix_computer_use_tcc.py** — Dynamically extract eipc UUID from source files instead of hardcoding it. The UUID changed from `a876702f-...` to `dbb8b28b-...` between versions, causing `No handler registered for ComputerUseTcc.getState` errors. Now searches index.js (fallback: mainView.js) for the UUID at patch time, making the patch resilient to future UUID rotations.

### Notes
- 22/22 patches pass (fix_mcp_reconnect.py: upstream fix, no patch needed)
- No new platform gates requiring patches — all critical darwin/win32 checks already handled
- Upstream now ships Linux CCD binaries (linux-x64, linux-arm64, musl variants) and Linux VM rootfs images in manifest
- New IPC handler groups: CoworkScheduledTasks, CoworkSpaces, CoworkMemory, LocalSessions SSH/Teleport, expanded Extensions
- New `sshcrypto.node` native addon for SSH support (not yet needed for core functionality)
- `louderPenguin` (Office Addin) remains darwin+win32 only — no action needed for Linux

## 2026-03-09

### Changed
- **Update to Claude Desktop v1.1.5749** (from v1.1.4498)

### Fixed
- **fix_disable_autoupdate.py** — Handle new `forceInstalled` check before platform gate in isInstalled function (pattern: `if(Qm.forceInstalled)return!0;if(process.platform!=="win32")...`)
- **claude-native.js** — Add stubs for new native methods: `readRegistryValues`, `writeRegistryValue`, `readRegistryDword`, `getCurrentPackageFamilyName`, `getHcsStatus`, `enableWindowsOptionalFeature`, `getWindowAbove`, `closeOfficeDocument`, `isProcessRunning`, `readCfPrefValue`
- **fix_marketplace_linux.py** — Downgrade runner selector and search_plugins handler patterns from FAIL to INFO (patterns removed in v1.1.5749 marketplace refactor; CCD gate patch C remains the essential fix)

### Added
- **fix_computer_use_tcc.py** — Register stub IPC handlers for ComputerUseTcc on Linux. The renderer (mainView.js) always calls `ComputerUseTcc.getState` but handlers are only registered by `@ant/claude-swift` on macOS. Stubs return `not_applicable` for permissions, preventing repeated IPC errors.
- **computer-use-server.js** — Linux Computer Use MCP server using xdotool (input) and scrot (screenshots) on X11. Provides 14 actions: left_click, right_click, double_click, triple_click, middle_click, type, key, screenshot, scroll, left_click_drag, hover, wait, zoom, cursor_position.
- **fix_computer_use_linux.py** — Registers computer-use-server.js as an internal MCP server via BR() (registerInternalMcpServer), spawning it as a Node.js child process with ELECTRON_RUN_AS_NODE=1. Only activates on Linux.
- **Packaging** — Added `xdotool` and `scrot` as optional dependencies across all formats: `optdepends` (Arch PKGBUILD), `Suggests` (Debian control, RPM spec), optional inputs with PATH wiring (Nix package.nix)

### Notes
- 22/22 patches pass (fix_mcp_reconnect.py: upstream fix, no patch needed)
- Computer Use requires `xdotool` and `scrot` packages (X11). Wayland not yet supported. Both are declared as optional dependencies across all packaging formats (AUR, Debian, RPM, Nix).
- No new feature flags detected (same 7: quietPenguin, louderPenguin, chillingSlothFeat, chillingSlothLocal, yukonSilver, yukonSilverGems, ccdPlugins)
- getLocalFileThumbnail uses pure Electron nativeImage API — no native stub needed
- Bridge methods (respondPluginSearch, kickBridgePoll, BridgePermission) are Electron IPC only

## 2026-03-02

### Fixed
- **scripts/build-patched-tarball.sh** — Bundle `claude-ssh` binaries from Windows package into `locales/claude-ssh/` to fix SSH remote environment feature ([#8](https://github.com/patrickjaja/claude-desktop-bin/issues/8))
- **patches/fix_0_node_host.py** — Fix shell path worker error (`Shell path worker not found at .../locales/app.asar/...`) by replacing `process.resourcesPath,"app.asar"` with `app.getAppPath()` before the global locale path redirect
- **PKGBUILD.template** — Restore `{{placeholders}}` so `generate-pkgbuild.sh` can substitute version/URL/SHA; hardcoded values caused local builds to use stale cached tarballs missing `claude-ssh` binaries
- **patches/claude-native.js** — Fix patch target from `app.asar.contents/node_modules/claude-native/` to `app.asar.unpacked/node_modules/@ant/claude-native/` to eliminate `ERR_DLOPEN_FAILED` invalid ELF header error
- **scripts/build-patched-tarball.sh** — Remove Windows `claude-native-binding.node` DLL after asar repack to prevent shipping unusable PE32 binary
- **packaging/debian/build-deb.sh** — Set SUID permission (4755) on `chrome-sandbox` after Electron extraction and in `postinst` script to fix startup crash on Ubuntu/Debian
- **packaging/rpm/claude-desktop-bin.spec** — Set SUID permission on `chrome-sandbox` in `%post` and `%files` sections to fix startup crash on RPM-based distros

## 2026-02-27

### Changed
- **PKGBUILD.template** — Set `url` to GitHub packaging repo instead of claude.ai per AUR guidelines

## 2026-02-25

### Changed
- **Update to Claude Desktop v1.1.4328** (from v1.1.4173)

### Fixed
- **enable_local_agent_mode.py** — Make yukonSilver formatMessage `id` field optional in regex (`(?:,id:"[^"]*")?`) to handle v1.1.4328 adding i18n IDs
- **enable_local_agent_mode.py** — Use `[\w$]+` instead of `\w+` for getSystemInfo `total_memory` variable (`$r` contains `$`)

### Notes
- 4 new IPC handlers: `CoworkSpaces.copyFilesToSpaceFolder`, `CoworkSpaces.createSpaceFolder`, `FileSystem.browseFiles`, `LocalSessions.delete`
- All 19 patches pass, no structural changes to platform gating or feature flags
- Key renames: chillingSlothFeat=TMt, quietPenguin=MMt, yukonSilver=RMt, os module=`$r`

## 2026-02-24

### Changed
- **Update to Claude Desktop v1.1.4088** (from v1.1.3918)

### Fixed
- **fix_disable_autoupdate.py** — Use `[\w$]+` instead of `\w+` for Electron module variable (`$e` contains `$`)
- **fix_marketplace_linux.py** — Use `[\w$]+` for all variable patterns; gate function renamed `Hb`→`$S`, managers `gz`→`CK`/`$K`
- **fix_quick_entry_position.py** — Use `[\w$]+` for Electron module variable; make fallback display patch optional (lazy-init pattern removed upstream)
- **fix_tray_icon_theme.py** — Use `[\w$]+` for Electron module variable (`$e`)
- **fix_mcp_reconnect.py** — Detect upstream close-before-connect fix and skip gracefully (upstream added `t.transport&&await t.close()`)
- **enable_local_agent_mode.py** — Add second regex variant for the yukonSilver (NH/WOt) platform gate to support v1.1.4173+ `formatMessage` pattern alongside the old template literal pattern

### Added
- **update-prompt.md** — New "Step 0: Clean Slate" section for removing stale artifacts before version updates
- **CLAUDE.md** — Added log files section documenting runtime logs at `~/.config/Claude/logs/`

### Notes
- Key renames: Electron module `Pe`→`$e`, CCD gate `Hb`→`$S`, marketplace managers `gz`/`mz`→`CK`/`$K`
- MCP reconnect fix is now upstream — patch detects and skips
- Common fix: `$` in minified JS identifiers requires `[\w$]+` in regex patterns

## 2026-02-21

### Changed
- **Update to Claude Desktop v1.1.3918** (from v1.1.3770)

### Added
- **RPM packaging** — `packaging/rpm/build-rpm.sh` + `claude-desktop-bin.spec` for Fedora/RHEL; builds in `fedora:40` container during CI, `.rpm` included in GitHub Release assets
- **NixOS packaging** — `flake.nix` + `packaging/nix/package.nix` using system Electron via `makeWrapper`; `packaging/nix/update-hash.sh` helper for version bumps
- **CI: RPM build/test** — Fedora container builds and smoke-tests the `.rpm` before release
- **CI: Nix build** — Validates `nix build` succeeds during CI; uses local `file://` tarball to avoid hash mismatch with not-yet-created GitHub release

### Fixed
- **enable_local_agent_mode.py** — Use `[\w$]+` instead of `\w+` for async merger function names (`$Pt` contains `$`); also make User-Agent spoof pattern variable-agnostic (`\w+\.set` instead of hardcoded `s\.set`)
- **fix_cowork_linux.py** — Use regex instead of literal match for error detection pattern; variable name changed from `t` to `e` in v1.1.3918

### Added
- **fix_mcp_reconnect.py** — New patch: fix MCP server reconnection error ("Already connected to a transport") by calling `close()` before `connect()` in the `connect-to-mcp-server` IPC handler

### Documentation
- **CLAUDE_FEATURE_FLAGS.md** — Updated for v1.1.3918: function renames (Oh→Fd, mC→mP, QL→o_e), `chillingSlothEnterprise` moved to static layer, `mP` simplified to only override `louderPenguin`, `ccdPlugins` inlined, added version history table

### Notes
- Key renames: Oh()→Fd(), mC()→mP, QL()→o_e(), all individual feature functions renamed
- `chillingSlothLocal` now unconditionally returns supported (no more win32/arm64 gate)
- `louderPenguin` removed from Fd() entirely, only exists in mP async merger

## 2026-02-20

### Changed
- **Update to Claude Desktop v1.1.3770** (from v1.1.3647)

### Fixed
- **fix_quick_entry_position.py** — Use `[\w$]+` instead of `\w+` for function name in position function pattern; minified name `s$t` contains `$` which `\w` doesn't match
- **fix_locale_paths.py / fix_tray_path.py** — Replace hardcoded `/usr/lib/claude-desktop-bin/locales` with runtime expression `require("path").dirname(require("electron").app.getAppPath())+"/locales"` so locale/tray paths resolve correctly for Arch, Debian, and AppImage installs (fixes [#7](https://github.com/patrickjaja/claude-desktop-bin/issues/7))
- **fix_node_host.py → fix_0_node_host.py** — Renamed so it runs before fix_locale_paths.py; regex updated to match original `process.resourcesPath` instead of post-patch hardcoded path
- **build-deb.sh** — Bundle Electron instead of depending on system `electron`; fix dependencies from Arch package names to Ubuntu/Debian shared library deps; fix launcher to use bundled binary

## 2026-02-19

### Changed
- **Update to Claude Desktop v1.1.3647** (from v1.1.3363, +284 builds)

### Fixed
- **fix_tray_path.py** — Use `[\w$]+` instead of `\w+` for function/variable names; minified name `f$t` contains `$` which `\w` doesn't match
- **fix_app_quit.py** — Same `[\w$]+` fix for variables `f$` and `u$` in the cleanup handler
- **fix_claude_code.py** — `getHostPlatform()` pattern updated: win32 block now has arm64 conditional (`e==="arm64"?"win32-arm64":"win32-x64"`) instead of hardcoded `"win32-x64"`. Also tightened the "already patched" idempotency check to prevent false positives from other patches' `if(process.platform==="linux")` injections
- **fix_claude_code.py** / **fix_cowork_linux.py** — Claude Code binary resolution now falls back to `which claude` dynamically when not found at standard paths, supporting npm global, nvm, and other non-standard install locations. `getStatus()` also gains the `which` fallback so the Code tab submit button no longer shows "Downloading dependencies..." for non-standard installs

### Documentation
- **CLAUDE_FEATURE_FLAGS.md** — Updated for v1.1.3770: added `ccdPlugins` (#13), updated `louderPenguin` gate info (async override in mC), added org-level settings section
- **enable_local_agent_mode.py** — Added `ccdPlugins:{status:"supported"}` to mC() override (7 features total)
- **update-prompt.md** — Added Feature Flag Audit prompt (Prompt 3) for version updates

### Notes
- New upstream feature: `ccdPlugins` added to Oh() static registry, `louderPenguin` moved from QL()-wrapped to direct call with `Xi()` feature check
- New settings: `chillingSlothLocation`, `secureVmFeaturesEnabled`, `launchEnabled`, `launchPreviewPersistSession`
- Key renames: function names now use `$` in identifiers (e.g., `f$t`, `f$`, `u$`)

## 2026-02-18

### Changed
- **Update to Claude Desktop v1.1.3363** (from v1.1.3189, 174 builds ahead)

### Fixed
- **fix_claude_code.py** — `getStatus()` regex now uses `[\w$]+` instead of `\w+` for the status enum name, fixing match failure when minifier produces `$`-prefixed identifiers (e.g. `$s`)
- **fix_marketplace_linux.py** — CCD gate function name and runner selector now use flexible `\w+` patterns instead of hardcoded `Hb`/`oAt` (function renamed to `Gw` in v1.1.3363)

### Added
- **update-prompt.md** — Reusable prompts for future version updates (build & fix, diff & discover)

### Notes
- Diff analysis shows only minified variable renames between v1.1.3189 and v1.1.3363
- One new feature flag `4160352601` (VM heartbeat auto-restart) — no Linux patch needed
- Key renames: `la()` → `Xi()` (feature flags), `Hb` → `Gw` (CCD gate), `Cs` → `$s` (status enum), `tt` → `rt` (path module)

## 2026-02-17

### Changed
- **Adapt download pipeline to new CDN structure** — Old `/latest/Claude-Setup-x64.exe` URL now returns 404 and the redirect endpoint returns a 6.7MB bootstrapper instead of the full installer. Updated `build-local.sh` and CI workflow to query the `.latest` JSON API for version+hash, then download the full 146MB installer from the hash-named URL.

### Fixed
- **"Manage" plugin sidebar flashes and closes on Cowork tab** — Patch `Hb()` (the CCD/Cowork gate function) to return true on Linux, routing all plugin operations through host-local CCD paths instead of account-scoped Cowork paths. On Linux there's no VM, so the CCD path is always correct. This single change fixes 5 call sites: runner selection (`oAt`), getPlugins, uploadPlugin, deletePlugin, and setPluginEnabled. The sidebar was closing because `getPlugins` looked in account-scoped directories where `gz` (host runner) hadn't installed anything.
- **Browse Plugins empty on Cowork tab** — New `fix_marketplace_linux.py` forces the host CLI runner (`gz`) for marketplace operations on Linux. Previously, the Cowork tab selected the VM runner (`mz`) which routed `claude plugin marketplace` commands through the daemon, failing with `MARKETPLACE_ERROR:UNKNOWN`. Since marketplace management is a host filesystem operation, the host runner is always correct on Linux.

### Known Issues
- **Cowork sidebar sessions** — Previous local sessions may not appear in the sidebar due to `local_`-prefixed UUIDs failing server-side validation. This is an upstream issue in the claude.ai renderer code.

## 2026-02-16

### Fixed
- **AUR sha256sum mismatch on patch releases** — Source filename now includes `pkgrel` (`claude-desktop-VERSION-PKGREL-linux.tar.gz`) so makepkg cache is busted on patch rebuilds. CI reordered to create GitHub Release before pushing to AUR, with a download verification step to prevent referencing non-existent tarballs.

- **Browse/Web Search in Cowork sessions** — MCP server proxying now works end-to-end. Requires `claude-cowork-service >= 0.3.2` which stops blocking MCP traffic between Claude Code and Desktop.

- **fix_cowork_linux.py** — Use empty bundle file list (`linux:{x64:[]}`) instead of copying win32's list. No VM files are needed since the native Go backend runs Claude Code directly. Empty array makes download status return Ready immediately, avoiding ENOSPC (tmpfs full) and EXDEV errors.
- **fix_cross_device_rename.py** — Use flexible `\w+` pattern for fs module name (changes between versions: `zr`, `ur`, etc.) and negative lookbehind to skip rename calls already inside try blocks

## 2026-02-11

### Changed
- **Multi-distro cowork install docs** — README Cowork section now includes universal curl one-liner alongside AUR instructions

### Added
- **Cowork Linux support (experimental)** — New `fix_cowork_linux.py` patch enables the Cowork VM feature on Linux:
  - Extends TypeScript VM client (`vZe`) to load on Linux instead of requiring `@ant/claude-swift`
  - Adds Unix domain socket path (`$XDG_RUNTIME_DIR/cowork-vm-service.sock`) as Linux alternative to Windows Named Pipe
  - Adds Linux platform to bundle config for VM image downloads
  - Requires `claude-cowork-service` daemon running on the host (QEMU/KVM-based)
- **claude-cowork-service optional dependency** — PKGBUILD now lists `claude-cowork-service` as optional for Cowork VM features
- **Cowork error messages** — New `fix_cowork_error_message.py` replaces Windows-centric "VM service not running" errors with Linux-friendly guidance pointing users to `claude-cowork-service`
- **Cross-device rename fix** — New `fix_cross_device_rename.py` handles EXDEV errors when moving VM bundles from `/tmp` (tmpfs) to `~/.config/Claude/`
- **Force rebuild workflow** — New `force_rebuild` checkbox in GitHub Actions manual trigger to rebuild and release when patches/features change without an upstream version bump. Auto-increments `pkgrel`, generates git changelog grouped by date, and updates AUR + GitHub Release

### Fixed
- **Claude Code binary discovery** — `fix_claude_code.py` and `fix_cowork_linux.py` now check multiple paths (`/usr/bin/claude`, `~/.local/bin/claude`, `/usr/local/bin/claude`) instead of only `/usr/bin/claude`, fixing "Downloading dependencies..." stuck state and cowork spawn failures for npm-installed Claude Code

### Changed
- **fix_vm_session_handlers.py** — Removed Linux platform stubs (getDownloadStatus, getRunningStatus, download, startVM); these methods now call through to the real TypeScript VM client which talks to the daemon via Unix socket. Only the global uncaught exception handler remains as a safety net.

### Removed
- **fix_hide_cowork_tab.py** — Deleted; the Cowork tab is now functional on Linux when the daemon is running. Without the daemon, connection errors appear naturally in the UI.

## 2026-02-10

### Added
- **Runtime smoke testing in CI** — Three layers of defense to prevent broken builds reaching users:
  - Brace mismatch in `fix_vm_session_handlers.py` now fails the build instead of warning
  - `node --check` validates JavaScript syntax on all patched files before repacking
  - New `scripts/smoke-test.sh` runs the Electron app headlessly via `xvfb-run` for 15s to catch runtime crashes
  - CI Docker container now installs `electron` and `xorg-server-xvfb` for smoke testing

### Fixed
- **fix_vm_session_handlers.py** — Replace false-positive absolute brace count check with delta check (comparing before/after patching); add support for new `try/catch` wrapper in `getRunningStatus` pattern (v1.1.2685+)
- **enable_local_agent_mode.py** — Update mC() merger pattern for v1.1.2685: `desktopVoiceDictation` was removed from async merger, now uses flexible pattern matching the full async arrow function instead of hardcoding the last property name

## 2026-02-06

### Fixed
- **fix_hide_cowork_tab.py** — Use flexible `\w+` regex instead of hardcoded `xg` function name, preventing breakage on minified variable name changes across releases

## 2026-02-05

### Added
- **Auto-hide menu bar on Linux** — Native menu bar (File, Edit, View, Help) is now hidden by default; press Alt to show it temporarily
- **Window icon on Linux** — Claude icon now appears in the window title bar

### Fixed
- **Disable non-functional Cowork tab** — Cowork requires ClaudeVM (unavailable on Linux); tab is now visually disabled with reduced opacity and click prevention via `fix_hide_cowork_tab.py`
- **Suppress false update notifications** — New `fix_disable_autoupdate.py` patch makes the isInstalled check return false on Linux, preventing "Update heruntergeladen" popups
- **Stop force-enabling chillingSlothFeat** — `enable_local_agent_mode.py` no longer patches the chillingSlothFeat (Cowork) function or overrides it in the mC() merger; only quietPenguin/louderPenguin (Code tab) are enabled
- **Gate chillingSlothLocal on Linux** — Added Linux platform check to prevent it from returning "supported"
- **Fix startVM parameter capture** — `fix_vm_session_handlers.py` now uses dynamic parameter name capture instead of hardcoded `e`
- **Fix getBinaryPathIfReady pattern** — `fix_claude_code.py` updated for new `getLocalBinaryPath()` code path in v1.1.2102

## 2026-02-02

### Fixed
- **Top bar now clickable on Linux** - Fixed non-clickable top bar elements (sidebar toggle, back/forward arrows, Chat/Code tabs, incognito button):
  - **Root cause**: `titleBarStyle:"hidden"` creates an invisible drag region across the top ~36px on Linux, intercepting all mouse events even with `frame:true`
  - **Fix**: `fix_native_frame.py` now replaces `titleBarStyle:"hidden"` with `"default"` on Linux via platform-conditional (`process.platform==="linux"?"default":"hidden"`), targeting only the main window (Quick Entry window preserved)
  - Removed `fix_title_bar.py` and `fix_title_bar_renderer.py` (no longer needed — the native top bar works correctly once the invisible drag region is eliminated)

## 2026-01-30

### Fixed
- **Code tab and title bar for v1.1.1520** - Fixed two UI regressions after upgrading to Claude Desktop v1.1.1520:
  - **Code tab disabled**: The QL() production gate blocks `louderPenguin`/`quietPenguin` features in packaged builds. Added mC() async merger patch to override QL-blocked features, plus preferences defaults patch (`louderPenguinEnabled`/`quietPenguinEnabled` → true)
  - **Title bar missing**: Electron 39's WebContentsView architecture occludes parent webContents. Created a dedicated WebContentsView (`tb`) for the title bar that loads the same `index.html` with its own IPC handlers, positioned at y=0 with 36px height, pushing the claude.ai view down
  - Removed `fix_browserview_position.py` (title bar is now a separate WebContentsView)

### Added
- **Feature flag documentation** (`CLAUDE_FEATURE_FLAGS.md`) - Documents all 12 feature flags, the 3-layer override architecture (Oh → mC → IPC), and the QL() production gate

### Changed
- **validate-patches.sh** - Fixed exit code checking (was checking sed's exit code instead of python3's due to piping)

## 2026-01-26

### Fixed
- **Title bar and sidebar issues for v1.1.886** - Fixed two related issues where title bar hides and sidebar toggle is not clickable:
  - New patch `fix_browserview_position.py`: Fixes BrowserView y-positioning - changes `c=Ds?eS+1:0` to `c=Pn?0:eS+1` so Linux gets the 37px title bar offset like Windows
  - Updated `fix_title_bar.py`: Disables both early returns in renderer with `false&&` prefix instead of removing negation

## 2026-01-20

### Added
- **Multi-distro packaging** - Claude Desktop now available for multiple Linux distributions:
  - **AppImage** - Portable, runs on any distro without installation (bundles Electron)
  - **Debian/Ubuntu (.deb)** - Native package for apt-based systems
  - All formats built automatically in CI and uploaded to GitHub Releases
- **Pre-built package distribution** - CI now builds and uploads pre-patched tarballs to GitHub Releases:
  - Reduced dependencies for users (no python, asar, p7zip needed)
  - Faster package installation
  - Changelog included in GitHub release notes

### Changed
- **Refactored build architecture** - Separated patching logic from package generation:
  - New `scripts/build-patched-tarball.sh` contains all patching logic in one place
  - `PKGBUILD.template` is now a simple tarball-based installer (no patches)
  - `generate-pkgbuild.sh` simplified to just template substitution
  - CI builds tarball once, then builds AppImage/.deb/Flatpak from it
  - Users download pre-patched tarball (no build-time patching needed)
- **Electron version** - AppImage/Flatpak now fetch latest stable Electron automatically

## 2026-01-19

### Fixed
- **Patch patterns for v1.1.381** - Updated patches to use flexible regex patterns:
  - enable_local_agent_mode.py: Use `\w+` wildcard for minified function names (qWe→wYe, zWe→EYe)
  - fix_claude_code.py: Use regex with capture group for status enum name (Yo→tc)
  - fix_tray_icon_theme.py: Always use light tray icon on Linux (trays are universally dark)
  - fix_vm_session_handlers.py: Use regex patterns for all VM functions (WBe→Wme, Zc→Xc, IS→YS, ty→g0, qd→Qd, Qhe→Hme, Jhe→MB, ce→oe)

## 2026-01-13

### Added
- **Local Agent Mode for Linux** - New patch (enable_local_agent_mode.py) enables the "chillingSloth" feature on Linux:
  - Enables Local Agent Mode sessions with git worktree isolation
  - Enables Claude Code for Desktop integration
  - Patches qWe() and zWe() platform checks to return "supported" on all platforms
  - Note: SecureVM (yukonSilver) and Echo features still require macOS-only Swift modules
- **ClaudeVM Linux handling** - New patch (fix_vm_session_handlers.py) to gracefully handle VM features not supported on Linux:
  - getDownloadStatus returns NotDownloaded on Linux
  - getRunningStatus returns Offline on Linux
  - download/startVM fail with helpful error messages
  - Error handler suppresses unsupported feature errors

### Fixed
- **Claude Code Linux platform support** - Updated fix_claude_code.py to add Linux support:
  - Added Linux platform detection to getHostPlatform() (root cause of "Unsupported platform: linux-x64" error)
  - Linux checks now run BEFORE getHostTarget() to avoid throwing errors

## 2026-01-12

### Fixed
- **Patch patterns for v1.0.3218** - Updated patches to use flexible regex patterns:
  - fix_claude_code.py: Updated for new `getHostTarget()` and `binaryExistsForTarget()` APIs, status enum `Rv→Yo`
  - fix_app_quit.py: Use dynamic capture for variable names (`S_&&he→TS&&ce`)
  - fix_tray_dbus.py: Fix async check to avoid matching similar function names, handle preamble code before first const

## 2026-01-08

### Added
- **App quit fix** - Fix app not quitting after cleanup on Linux (fix_app_quit.py). After `will-quit` handler calls `preventDefault()`, `app.quit()` becomes a no-op. Solution uses `app.exit(0)` with `setImmediate` after cleanup completes.
- **UtilityProcess SIGKILL fix** - Use SIGKILL as fallback when UtilityProcess doesn't exit gracefully (fix_utility_process_kill.py)
- **Custom app icon** - Extract full-color orange Claude logo from setupIcon.ico at build time (requires icoutils)

### Fixed
- Fixed app hanging on exit when using integrated Node.js server for MCP

## 2025-12-17

### Added
- **MCP node host path fix** - Fix incorrect path for MCP server node host on Linux (fix_node_host.py)
- **Startup settings fix** - Handle Linux platform in startup settings to avoid validation errors (fix_startup_settings.py)
- **Tray icon theme fix** - Always use light tray icon on Linux since system trays are universally dark (fix_tray_icon_theme.py)

## 2025-12-02

### Fixed
- **Patch patterns for v1.0.1405** - Updated fix_quick_entry_position.py to use backreference pattern for fallback display variable (r→n)

## 2025-11-26

### Added
- **CLAUDE.md** - Patch debugging guidelines for developers

### Fixed
- **Patch patterns for v1.0.1307** - Updated fix_quick_entry_position.py and fix_tray_path.py to use flexible regex patterns (ce→de, pn→gn, pTe→lPe)

## 2025-11-25

### Added
- **Patch validation in CI pipeline** - Test build in Docker container before pushing to AUR
- **validate-patches.sh script** - Local validation tool for developers to test patches
- **Claude Code CLI integration** - Patch to detect and use system-installed `/usr/bin/claude`
- **AuthRequest stub** - Added AuthRequest class stub to claude-native.js for Linux authentication fallback
- **Native frame patch** - Use native window frames on Linux/XFCE while preserving Quick Entry transparency
- **Quick Entry position patch** - Spawn Quick Entry on the monitor where cursor is located
- **Tray DBus fix** - Prevent DBus race conditions with mutex guard and cleanup delay
- **Tray path fix** - Redirect tray icon path to package directory on Linux
- Isolated patch files in `patches/` directory for easier maintenance
- Local build script `scripts/build-local.sh` for development testing

### Changed
- **Patches now fail on pattern mismatch** - All Python patches exit with code 1 if patterns don't match
- **generate-pkgbuild.sh captures exit codes** - Build fails if any patch fails to apply
- Refactored all inline patches into separate files
- Refactored PKGBUILD generation to use template approach

### Fixed
- **Native frame patch** - Handle upstream code changes in v1.0.1217+ where main window no longer explicitly sets frame:false
- **Patch validation script** - Fixed handling of replace-type patches that create new files
- **CI pipeline** - Improved error handling with pipefail to catch build failures in piped commands
- Fixed tray icon loading - copy TrayIconTemplate PNG files to locales directory for Electron Tray API

### Removed
- Removed .SRCINFO from git tracking (auto-generated file)
- Removed PKGBUILD from repo (generated from template)

## 2025-11-24

### Changed
- Update to version 1.0.1217

## 2025-11-17

### Changed
- Update to version 1.0.734

## 2025-11-13

### Added
- Add GitHub repository link to PKGBUILD
- Add manual download URL input for workflow_dispatch

### Changed
- Update to version 1.0.332

## 2024-09-16

### Added
- Initial working package with patched claude-native module
- GitHub automation for AUR package maintenance
- Locale file loading patches for Linux compatibility
- Desktop entry and icon installation

### Fixed
- Title bar detection on Linux
- Tray icon functionality
- Notification support
