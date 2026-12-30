# Custom Shortcuts

Assign optional, user-configurable keyboard shortcuts for **Voice mode**, **New voice chat**, **Read aloud**, **Send queued message now**, **Cancel Quick write**, **Stop Computer Use**, **Previous / Next own message**, **Export chat** and **Read replies aloud on/off** (issues [#350](https://github.com/patrickjaja/claude-desktop-extra/issues/350), [#352](https://github.com/patrickjaja/claude-desktop-extra/issues/352) and [#394](https://github.com/patrickjaja/claude-desktop-extra/issues/394)).

To keep upstream and custom behavior cleanly separated, this feature adds its own **Custom Shortcuts** page in **Settings → Extra → Custom Shortcuts** (placed between **Models** and **Anthropic**) plus an opt-in **Custom shortcuts** master switch in **Settings → Extra → Community**. Upstream's own **Settings → Desktop app** shortcuts (**Quick Entry** and **Dictation**) are left untouched.

The keys you hold for [Quick write](quick-write.md) are on this page too, in a [section of their own](#quick-write-keys) that does not depend on the master switch.

Everything else starts **off and unbound** by default. When disabled or unbound, upstream behavior is unchanged.

## Actions

| UI title | Config ID | CLI slug (`--trigger-shortcut`) | Behavior |
|----------|-----------|---------------------------------|----------|
| **Voice mode in current chat** | `voiceMode` | `voice-mode` | Starts Voice mode in the focused chat view (closing Settings if open), or ends/cancels an active/connecting voice session. Shows a notice when invoked on unsupported views such as `/code` or `/cowork`. |
| **New voice chat** | `newVoiceChat` | `new-voice-chat` | Ends any active voice session, navigates to `/new`, waits past the app's composer mistap guard, and starts Voice mode in the new thread. |
| **Read aloud latest reply** | `readAloud` | `read-aloud` | Pauses a Read Aloud that is playing or loading, otherwise starts or resumes it on the newest finished Claude reply, without stealing focus from the composer. Works in Chat and in Code-tab sessions. See [below](#read-aloud-latest-reply). |
| **Send queued message now** | `sendNow` | `send-now` | Clicks the visible **Send now** (or **Send N now**) button on a queued message in Code, Chat, or Cowork so Claude reads it immediately instead of waiting for the current turn, without stealing focus from the composer. |
| **Cancel Quick write** | `cancelQuickWrite` | `cancel-quick-write` | Cancels a running [Quick write](quick-write.md) on X11 and Wayland: nothing is typed. Does nothing while no Quick write runs. **Global** only. See [below](#cancel-quick-write). |
| **Stop Computer Use** | `stopComputerUse` | `stop-computer-use` | Stops Computer Use while Claude is working, as `Escape` does. Does nothing while Claude is not using the computer. **Global** only. See [below](#stop-computer-use). |
| **Previous own message** | `prevOwnMessage` | `prev-own-message` | Scrolls the open chat up to the start of the message you sent before the one on screen. Chats only. See [below](#previous-and-next-own-message). |
| **Next own message** | `nextOwnMessage` | `next-own-message` | Scrolls the open chat down to the start of the next message you sent. Chats only. |
| **Export chat** | `exportChat` | `export-chat` | Opens the [export dialog](chat-export.md) for the chat on screen. Chats only. It needs **Export a chat** in Settings → Extra → Community → Chat; with that off, it says so. |
| **Read replies aloud on/off** | `autoReadAloud` | `auto-read-aloud` | Flips the switch [Read replies aloud](auto-read-aloud.md) in Settings → Extra → Community → Chat, at once in every open page, and shows which it is now. When the setting is fixed in `claude-desktop-extra.jsonc`, it says so. |

## Read aloud latest reply

- A reply that is still being written is never read; the newest finished one is taken. If there is none yet, a notice asks you to wait.
- During a voice call nothing is pressed, and a notice says so.
- When the newest reply is scrolled out of the page, its button below the transcript is used in the Code tab. If there is none, a notice asks you to scroll down to it: an older reply is never read in its place.
- A second press pauses.

## Previous and next own message

- **Chats only.** In a Code or Cowork session a notice says so.
- **Anthropic's own jump keys** (`Alt+Up`, `Alt+Down`): where your page has them switched on, these two actions step aside. A key of yours on `Alt+Up` or `Alt+Down` is then left to the page; on any other key a notice says why nothing moves. Right after a page loads, until the app knows whether they are on, a key on `Alt+Up` or `Alt+Down` is left to the page as well.
- Otherwise a key bound to `Alt+Up` or `Alt+Down` in-app is taken from the page: it no longer scrolls by a fixed amount, and a bound `Alt+Up` is also taken inside other text editors of the page.
- Holding the key jumps once.

## Shortcut recorder rules

Click a shortcut pill in **Settings → Extra → Custom Shortcuts** and press the combination you want:

- **Modifiers:** Requires at least one primary modifier (`Ctrl`, `Alt`, `Super`), unless you bind a standalone function key (`F1`–`F24`). `Shift` alone is rejected so normal typing never breaks.
- **Reserved & conflicting keys:** Standard editing/app shortcuts (`Ctrl+C`, `Ctrl+V`, `Ctrl+X`, `Ctrl+A`, `Ctrl+Z`, `Ctrl+Y`, `Ctrl+W`, `Ctrl+Q`, `Ctrl+N`, `Ctrl+T`, `Ctrl+R`, `Ctrl+F`, `Ctrl+P`, `Ctrl+D`, `Ctrl+,`, `Ctrl+Tab`, `Ctrl+Shift+Tab`, `Ctrl+Alt+Space`, `Ctrl+Shift+I`, `Ctrl+Alt+I`, `Ctrl+Shift+T`, `Ctrl+Shift+J`, `Ctrl+Shift+P`, `Ctrl+Shift+R`, `Alt+F4`, `F5`, `F11`, `F12`) and `AltGr` are rejected, as are duplicate bindings across the custom actions.
- **Cancel / clear:** Press `Escape` while recording to cancel without changing the binding; press `Backspace`/`Delete` while recording or click the pill's `×` button to clear the binding.
- **Keyboard layouts (QWERTZ / AZERTY / non-Latin):** Latin letters match by produced character on your active layout (e.g. `Z` on German QWERTZ), digits match by `Digit0`–`Digit9` keycode so shifted symbols work cleanly, and non-Latin active XKB groups fall back to physical `Key*` codes. Auto-repeat and IME composition events are ignored, and shortcuts do not fire while any shortcut recorder (`[data-keyboard-shortcut-input]`) is focused.

## Cancel Quick write

Quick write is cancelled with `Escape`. When another app has taken `Escape` as its own global key, `Escape` never reaches Claude. Give this action a key of your own instead.

It cancels at every stage: while you speak, while Claude cleans up or writes, and with a card open. Nothing is typed, your clipboard is not touched and no answer is stored. That is more than `Escape` does: during the clean-up of a dictation `Escape` types your words as they are, and on the card that asks to read a window it means "never". Text that is already being pasted cannot be stopped.

- **Global only.** You press the key while another app has the focus, so an in-app shortcut would never fire.
- **The key is held all the time**, not only while you dictate: no other app gets it while Claude runs. Pick one you do not need elsewhere.
- **While you still hold the Quick write key,** other keys cancel too, by Anthropic's own rule: on X11, sway, Hyprland, Umbriel and Wayfire every key (on Wayfire not one pressed while the mouse moves), on KDE Plasma the `Ctrl` or `Alt` you add. So your key cancels in each hold, and the app you are in does not get it. Another key does reach the app on X11. This action is for the time after you let go: the clean-up, the writing, an open card, and a dictation you keep on with a double tap.
- **niri, while you hold F8, F9 or F7:** only `Escape` and another Quick write key cancel. Letters, `Return`, `Ctrl`, `Shift` and `Alt` do not, and your app gets them.
- **GNOME, with this package's version:** no other key cancels a hold, `Escape` included. Your key is the only one that does, at every stage.
- **Anthropic's own Wayland version:** what other keys do during a hold was not tested here.
- **The hold key counts as a modifier** when it is `Ctrl`, `Shift` or `Alt`; function keys do not. With `Ctrl+Alt+Q` set, press `Alt+Q` while you hold Dictate (Right Ctrl), or `Ctrl+Q` while you hold Type (Right Alt, unless it is AltGr on your layout). While you hold Speak (Right Ctrl + Right Shift), `Alt+Q` works on X11; on Wayland the match there is `Ctrl+Alt+Shift+Q`, so any other press cancels too, but the app gets it. After you let go, press the key as you set it.
- **KDE Plasma:** when another program owns `Escape`, `Escape` still cancels while you hold Right Ctrl or Right Ctrl + Right Shift, unless that program owns the combination as well. After you let go it does not; use this key then.

| Session | What to do |
|---------|------------|
| X11 | Record a key in the settings row |
| KDE Plasma, with this package's version or [Anthropic's](quick-write.md#where-it-works) | Record a key in the settings row |
| sway | Add the bind below: sway gives apps no Global keys |
| Hyprland | Add the bind below: a Global key fires there only through a bind of your own |
| Umbriel | Add the bind below. Umbriel also has a portal for Global keys, which was not tried |
| Wayfire | Add the two lines below: Wayfire gives apps no Global keys |
| GNOME Wayland, with [this package's version](quick-write.md#quick-write-on-gnome) or [Anthropic's](quick-write.md#anthropics-version-on-gnome) | Best: [bind the command in GNOME](#global-keys-on-gnome-wayland). GNOME 48 or newer can also take a key from the settings row. Do not use a key that Quick write has already (F7, F8 and F9 unless you changed them): GNOME says nothing, and only one of the two works |
| Any of these Wayland desktops with `CLAUDE_USE_XWAYLAND=1` | Bind the command in the desktop: a Global key fires only while an X11 window has the focus |
| niri | Bind the command in your niri configuration (not tried) |
| COSMIC, others | Nothing: [Quick write is not available there](quick-write.md#where-it-works), and the action does nothing |

**sway** (`~/.config/sway/config`):

```text
bindsym Ctrl+Alt+Q exec claude-desktop --trigger-shortcut cancel-quick-write
```

**Hyprland** (`~/.config/hypr/hyprland.conf`):

```text
bind = CTRL ALT, Q, exec, claude-desktop --trigger-shortcut cancel-quick-write
```

**Hyprland with a Lua configuration**:

```lua
hl.bind("CTRL + ALT + Q", hl.dsp.exec_cmd("claude-desktop --trigger-shortcut cancel-quick-write"))
```

**Umbriel** (`[keybinds]` in `~/.config/umbriel/config.toml`):

```toml
"Ctrl+Alt+Q" = "spawn claude-desktop --trigger-shortcut cancel-quick-write"
```

**Wayfire** (`[command]` in `~/.config/wayfire.ini`, with `command` in the list of `plugins`):

```ini
binding_cancel_quick_write = <ctrl> <alt> KEY_Q
command_cancel_quick_write = claude-desktop --trigger-shortcut cancel-quick-write
```

The command needs **Enable custom shortcuts** to be on, but no key in the settings row. For a named profile use `claude-desktop --profile=NAME --trigger-shortcut cancel-quick-write`, for an AppImage its path in place of `claude-desktop`. The settings page shows the command for the profile and package you run.

## Quick write keys

Three rows, Dictate, Speak and Type, for the keys you hold in Claude Desktop Extra's version of Quick write. What each desktop can use, and the limits, are in [Your own keys](quick-write.md#your-own-keys).

- **No switch.** Quick write always has a key and is turned on in its own settings, so **Enable custom shortcuts** has no effect here. If you set nothing, the keys chosen in Anthropic's menus count, or F8, F9 and F7 on GNOME and niri.
- **Not known yet:** where this package's version runs, a row shows its key once Quick write has started, and can be changed then. If Quick write's helper cannot be started at all, the section says so; run `claude-desktop --diagnose`.
- **Recording:** click a row, press the key and let go. It takes one key, also `Ctrl`, `Shift` or `Alt` alone, or two of those, and tells left from right. KDE Plasma also takes combinations such as `Ctrl+Space`. GNOME takes function keys and combinations only. `Escape` cancels, `Backspace` or the `×` goes back to the default. While you record, Quick write gives its keys back, so that you can also record the key in use.
- **Read only** on X11 and where Anthropic's version runs: the rows show the keys of Anthropic's menus. A key of your own that is stored for another desktop can be removed there.
- **Conflicts:** a key of another mode, of a custom shortcut, of Quick Entry or of Claude's dictation is refused, and a custom shortcut cannot take a Quick write key. A key that your desktop or another app has is reported in the row, where the desktop tells. On Hyprland with an `hyprland.conf` that includes a binding inside a submap, for example: F8 is already used by your Hyprland configuration ("x" in the submap "resize"). Pick another key.
- **GNOME:** the rows change first; **Apply (GNOME asks once)** opens GNOME's window for all of them.
- **Reset this page**, at the foot of the page, resets these rows too, also keys stored for another desktop, together with the recorded shortcuts and the **Custom shortcuts** switch. GNOME asks once if it has to change a key.
- A held key cannot be triggered with `--trigger-shortcut`.

Stored as `holdKeys`, see [below](#configuration-schema-claude-desktop-extrajson--jsonc).

## Stop Computer Use

A key of your own that stops Computer Use while Claude is working, in Code sessions, local and cloud Cowork, and Dispatch. Use it where [Escape does not stop Computer Use](cu-escape-abort.md), for example on GNOME and niri, or when you want another key. It does not depend on the **Escape stops Computer Use** switch and does not change what `Escape` does.

- **Global only.** Claude works in other apps, so an in-app shortcut would never fire.
- **The key is held all the time**, not only while Claude works: no other app gets it while Claude runs. Pick one that neither you nor Claude needs elsewhere.
- It stops the session's turn the way `Escape` does. While Claude is not using the computer it does nothing.

| Session | What to do |
|---------|------------|
| X11 | Record a key in the settings row |
| KDE Plasma (Wayland) | Record a key in the settings row |
| GNOME (Wayland) | Best: [bind the command in GNOME](#global-keys-on-gnome-wayland). GNOME 48 or newer can also take a key from the settings row |
| sway | Add the bind below: sway gives apps no Global keys |
| Hyprland | Add the bind below: a Global key fires there only through a bind of your own |
| niri and other desktops without Global keys for apps | Bind `claude-desktop --trigger-shortcut stop-computer-use` in the desktop |
| Wayland with `CLAUDE_USE_XWAYLAND=1` | Bind the same command in the desktop: a Global key fires only while an X11 window has the focus |

**sway** (`~/.config/sway/config`):

```text
bindsym Ctrl+Alt+J exec claude-desktop --trigger-shortcut stop-computer-use
```

**Hyprland** (`~/.config/hypr/hyprland.conf`):

```text
bind = CTRL ALT, J, exec, claude-desktop --trigger-shortcut stop-computer-use
```

**Hyprland with a Lua configuration**:

```lua
hl.bind("CTRL + ALT + J", hl.dsp.exec_cmd("claude-desktop --trigger-shortcut stop-computer-use"))
```

The command needs **Enable custom shortcuts** to be on, but no key in the settings row. For a named profile and for an AppImage, the settings page shows the command to use.

## Scope & Linux desktop matrix

Each action can be set to **In-app** or **Global** (**Cancel Quick write** and **Stop Computer Use**: Global only), and all actions can also be triggered over the per-profile Quick Entry Unix socket via `claude-desktop --trigger-shortcut <action>`:

| Session type / DE | In-app shortcut | Global scope (`electron.globalShortcut`) | Recommended global fallback |
|-------------------|----------------|------------------------------------------|-----------------------------|
| **X11** (XFCE, i3, Cinnamon, MATE, GNOME Xorg, Plasma X11) | Works natively via `before-input-event` | Works natively (`electron.globalShortcut`) unless held by another app | Optional: bind `claude-desktop --trigger-shortcut <slug>` in your WM/DE |
| **XWayland** (`CLAUDE_USE_XWAYLAND=1`) | Works natively inside Claude | Reaches X11/XWayland-focused windows | Compositor keybind calling `claude-desktop --trigger-shortcut <slug>` for Wayland-native focus |
| **KDE Plasma Wayland** | Works natively inside Claude | Works, taken straight from KDE (`kglobalaccel`), without a dialog. See [Global keys on KDE Plasma](#global-keys-on-kde-plasma) | KWin custom shortcut running `claude-desktop --trigger-shortcut <slug>` |
| **GNOME Wayland (48+)** | Works natively inside Claude | Through the desktop's portal (`org.freedesktop.portal.GlobalShortcuts`), after you confirm GNOME's prompt once. See [Global keys on GNOME Wayland](#global-keys-on-gnome-wayland) | GNOME Settings → Keyboard → Custom Shortcuts → `claude-desktop --trigger-shortcut <slug>` |
| **wlroots / Sway / Wayfire / Niri / River / older GNOME (<48)** | Works natively inside Claude | `xdg-desktop-portal-wlr` exposes no `GlobalShortcuts` portal; Claude detects this dynamically and reports **In-app** + CLI guidance | Bind `claude-desktop --trigger-shortcut <slug>` in `~/.config/sway/config`, `niri`, etc. (~5–25 ms socket roundtrip) |
| **Hyprland** | Works natively inside Claude | Portal behavior varies by `xdg-desktop-portal-hyprland` build | Add `bind = SUPER SHIFT, V, exec, claude-desktop --trigger-shortcut voice-mode` in `hyprland.conf` |

For named profiles (`--profile=NAME`), `--trigger-shortcut` connects to the active profile's socket automatically when `--profile=NAME` or `claude-desktop-NAME` is used.

### Global keys on KDE Plasma

- A key that already belongs to something is not taken. The row says who has it, for example "Ctrl+F9 is taken by KWin: Toggle Present Windows (Current desktop)". Pick another key, or free it in System Settings > Shortcuts and open the page again.
- On a stock Plasma `Ctrl+F1` to `Ctrl+F4`, `Ctrl+F7`, `Ctrl+F9`, `Ctrl+F10` and `Ctrl+F12` are taken. `Ctrl+F5`, `Ctrl+F6`, `Ctrl+F8`, `Ctrl+F11`, `Ctrl+Alt+Q` and `Ctrl+Alt+J` are free.
- `Shift` with a digit or a sign (`Ctrl+Shift+1`) and `Ctrl+Alt+F1` to `F12` cannot be Global keys on KDE; the row says so. The same goes for a digit that your layout types with `Shift` (AZERTY), when you record it in the row. A digit typed into the settings file or saved by an older version is not checked and shows as registered; record the key again to fix that.
- Changing a key frees the old one at once. If Claude is killed, KDE keeps the key until Claude starts again or you log out.
- **A key of Claude's own** (Quick Entry, dictation) always stays with Claude: the row says "taken by Claude itself".
- **After an update from v19.39161.7-5 or older**, a key you had already changed or cleared can stay blocked for other apps, and an old function key can even open Quick Entry when Quick Entry is on a function key too. Claude cannot tell such an entry from one of Quick Entry's, so it does not remove it. Do it once: System Settings > Keyboard > Shortcuts > Claude, clear the keys you do not use, then Apply. Keep Quick Entry's (`Ctrl+Alt+Space` by default). The key you use now is taken over without this.

On X11 a key that another program holds is refused too, but X11 does not say by whom. GNOME, sway and Hyprland do not report it either.

### Global keys on GNOME Wayland

**Bind the command in GNOME.** It needs no portal, so it is also the way on GNOME 47 and older: Settings > Keyboard > View and Customize Shortcuts > Custom Shortcuts, add one with the key of your choice (for example `Ctrl+Alt+Q`) and this command:

```text
claude-desktop --trigger-shortcut cancel-quick-write
```

For another action use its slug from the table above, such as `stop-computer-use`. **Enable custom shortcuts** has to be on; the settings row needs no key.

**A key in the settings row** goes through GNOME's portal, on GNOME 48 or newer only. GNOME asks once, and the key counts only after you confirm it there. Claude does not learn what you answered, so the row says "registered" either way. Do not use function keys this way: only one of them can work.

Cancel Quick write works with both versions of Quick write; with Anthropic's it was not tried on GNOME yet.

## Configuration schema (`claude-desktop-extra.json` / `.jsonc`)

Settings are saved per profile under `customShortcuts` in `~/.config/Claude/claude-desktop-extra.json` (or `~/.config/Claude-3p/` / `~/.config/Claude-<profile>/`). Placing values in `claude-desktop-extra.jsonc` overrides and locks those specific keys in the UI:

```jsonc
{
  "customShortcuts": {
    "enabled": true,
    "bindings": {
      "voiceMode": { "accelerator": "Ctrl+Shift+V", "scope": "app" },
      "newVoiceChat": { "accelerator": "Ctrl+Alt+V", "scope": "global" },
      // Shorthand string form defaults to scope "app"
      "readAloud": "Ctrl+Alt+R",
      "sendNow": "Alt+Return",
      // Always global
      "cancelQuickWrite": "Ctrl+Alt+Q",
      "stopComputerUse": "Ctrl+Alt+J"
    },
    // The keys you hold for Quick write: dictate, talk (Speak), card (Type)
    "holdKeys": { "dictate": "F8", "talk": "RightCtrl+RightShift" }
  }
}
```

- Setting `"customShortcuts": false` in `.jsonc` disables and locks the entire feature and all bindings.
- `holdKeys` values: `RightCtrl`, `RightShift`, `RightAlt`, `LeftCtrl`, `LeftShift`, `LeftAlt`, two of them with `+`, `F1` to `F24`, `Pause`, `ScrollLock`, `Insert`, `Menu`, and on KDE Plasma and GNOME also combinations such as `Ctrl+Space` or `Ctrl+Alt+D`. A key a desktop cannot use counts as not set there, and on KDE Plasma so does a [reserved](#shortcut-recorder-rules) combination such as `Ctrl+C`. `"customShortcuts": false` means the default keys, locked. A key in the `.jsonc` locks its row only.
- Setting only `"bindings"` in `.jsonc` locks only those specific action rows while leaving the master switch editable.

## Implementation files

- [`patches/community/add_feature_custom_shortcuts.nim`](../patches/community/add_feature_custom_shortcuts.nim)
- [`js/custom_shortcuts_main.js`](../js/custom_shortcuts_main.js)
- [`js/custom_shortcuts_page.js`](../js/custom_shortcuts_page.js)
- [`js/quick_write_wayland.js`](../js/quick_write_wayland.js) (hands the Quick write keys to the desktop's helper)
- [`patches/core/fix_quick_entry_cli_toggle.nim`](../patches/core/fix_quick_entry_cli_toggle.nim) & [`scripts/claude-desktop-launcher.sh`](../scripts/claude-desktop-launcher.sh) (`shortcut:<slug>` socket & `--trigger-shortcut`)
- [`js/extra_settings_bridge.js`](../js/extra_settings_bridge.js) & [`js/extra_settings_page.js`](../js/extra_settings_page.js) (**Settings → Extra → Custom Shortcuts**)
