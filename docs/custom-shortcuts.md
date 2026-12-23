# Custom Shortcuts

Assign optional, user-configurable keyboard shortcuts for **Voice mode**, **New voice chat**, **Read aloud**, **Send queued message now**, **Cancel Quick write**, and **Stop Computer Use** (issues [#350](https://github.com/patrickjaja/claude-desktop-extra/issues/350), [#352](https://github.com/patrickjaja/claude-desktop-extra/issues/352) and [#394](https://github.com/patrickjaja/claude-desktop-extra/issues/394)).

To keep upstream and custom behavior cleanly separated, this feature adds its own **Custom Shortcuts** page in **Settings → Extra → Custom Shortcuts** (placed between **Models** and **Anthropic**) plus an opt-in **Custom shortcuts** master switch in **Settings → Extra → Community Features**. Upstream's own **Settings → Desktop app** shortcuts (**Quick Entry** and **Dictation**) are left untouched.

Everything starts **off and unbound** by default. When disabled or unbound, upstream behavior is unchanged.

## Actions

| UI title | Config ID | CLI slug (`--trigger-shortcut`) | Behavior |
|----------|-----------|---------------------------------|----------|
| **Voice mode in current chat** | `voiceMode` | `voice-mode` | Starts Voice mode in the focused chat view (closing Settings if open), or ends/cancels an active/connecting voice session. Shows a notice when invoked on unsupported views such as `/code` or `/cowork`. |
| **New voice chat** | `newVoiceChat` | `new-voice-chat` | Ends any active voice session, navigates to `/new`, waits past the app's composer mistap guard, and starts Voice mode in the new thread. |
| **Read aloud latest reply** | `readAloud` | `read-aloud` | Pauses/resumes an active Read Aloud button if one is playing/loading, otherwise starts Read Aloud on the newest completed Claude reply (hydrating deferred message actions without stealing focus from the composer). Works in Chat and in Code-tab sessions, including when a card sits between the reply and its action bar; a second press pauses it. |
| **Send queued message now** | `sendNow` | `send-now` | Clicks the visible **Send now** (or **Send N now**) button on a queued message in Code, Chat, or Cowork so Claude reads it immediately instead of waiting for the current turn, without stealing focus from the composer. |
| **Cancel Quick write** | `cancelQuickWrite` | `cancel-quick-write` | Cancels a running [Quick write](quick-write.md) on X11 and Wayland: nothing is typed. Does nothing while no Quick write runs. **Global** only. See [below](#cancel-quick-write). |
| **Stop Computer Use** | `stopComputerUse` | `stop-computer-use` | Stops Computer Use while Claude is working, as `Escape` does. Does nothing while Claude is not using the computer. **Global** only. See [below](#stop-computer-use). |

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
- **One key fits one hold key**, because the key you hold counts as a modifier. With the default keys: `Ctrl+F9` while you hold Dictate (Right Ctrl), `Ctrl+Shift+F9` for Speak (Right Ctrl + Right Shift), `Alt+F9` for Type (Right Alt, unless it is AltGr on your layout). After you let go, any of them works. The binds below match modifiers the same way: add one line per hold key. On X11, sway and Hyprland any other key you press during a hold cancels it anyway.

| Session | What to do |
|---------|------------|
| X11 | Record a key in the settings row |
| KDE Plasma 6.6 or newer | Record a key in the settings row; Plasma may ask once |
| sway | Add the bind below: sway gives apps no Global keys |
| Hyprland | Add the bind below: a Global key fires there only through a bind of your own |
| Any of these Wayland desktops with `CLAUDE_USE_XWAYLAND=1` | Bind the command in the desktop: a Global key fires only while an X11 window has the focus |
| GNOME Wayland and KDE Plasma below 6.6, where [Anthropic's own Quick write](quick-write.md#gnome) runs | Record a key in the settings row; the desktop may ask once |
| niri, Umbriel, COSMIC, others | Nothing: [Quick write is not available there](quick-write.md#where-it-works), and the action does nothing |

**sway** (`~/.config/sway/config`):

```text
bindsym Ctrl+F9 exec claude-desktop --trigger-shortcut cancel-quick-write
```

**Hyprland** (`~/.config/hypr/hyprland.conf`):

```text
bind = CTRL, F9, exec, claude-desktop --trigger-shortcut cancel-quick-write
```

**Hyprland with a Lua configuration**:

```lua
hl.bind("CTRL + F9", hl.dsp.exec_cmd("claude-desktop --trigger-shortcut cancel-quick-write"))
```

The command needs **Enable custom shortcuts** to be on, but no key in the settings row. For a named profile use `claude-desktop --profile=NAME --trigger-shortcut cancel-quick-write`, for an AppImage its path in place of `claude-desktop`. The settings page shows the command for the profile and package you run.

## Stop Computer Use

A key of your own that stops Computer Use while Claude is working, in Code sessions, local and cloud Cowork, and Dispatch. Use it where [Escape does not stop Computer Use](cu-escape-abort.md), for example on GNOME and niri, or when you want another key. It does not depend on the **Escape stops Computer Use** switch and does not change what `Escape` does.

- **Global only.** Claude works in other apps, so an in-app shortcut would never fire.
- **The key is held all the time**, not only while Claude works: no other app gets it while Claude runs. Pick one that neither you nor Claude needs elsewhere.
- It stops the session's turn the way `Escape` does. While Claude is not using the computer it does nothing.

| Session | What to do |
|---------|------------|
| X11 | Record a key in the settings row |
| KDE Plasma, GNOME 48 or newer (Wayland) | Record a key in the settings row; the desktop may ask once |
| sway | Add the bind below: sway gives apps no Global keys |
| Hyprland | Add the bind below: a Global key fires there only through a bind of your own |
| niri and other desktops without Global keys for apps | Bind `claude-desktop --trigger-shortcut stop-computer-use` in the desktop |
| Wayland with `CLAUDE_USE_XWAYLAND=1` | Bind the same command in the desktop: a Global key fires only while an X11 window has the focus |

**sway** (`~/.config/sway/config`):

```text
bindsym Ctrl+F10 exec claude-desktop --trigger-shortcut stop-computer-use
```

**Hyprland** (`~/.config/hypr/hyprland.conf`):

```text
bind = CTRL, F10, exec, claude-desktop --trigger-shortcut stop-computer-use
```

**Hyprland with a Lua configuration**:

```lua
hl.bind("CTRL + F10", hl.dsp.exec_cmd("claude-desktop --trigger-shortcut stop-computer-use"))
```

The command needs **Enable custom shortcuts** to be on, but no key in the settings row. For a named profile and for an AppImage, the settings page shows the command to use.

## Scope & Linux desktop matrix

Each action can be set to **In-app** or **Global** (**Cancel Quick write** and **Stop Computer Use**: Global only), and all actions can also be triggered over the per-profile Quick Entry Unix socket via `claude-desktop --trigger-shortcut <action>`:

| Session type / DE | In-app shortcut | Global scope (`electron.globalShortcut`) | Recommended global fallback |
|-------------------|----------------|------------------------------------------|-----------------------------|
| **X11** (XFCE, i3, Cinnamon, MATE, GNOME Xorg, Plasma X11) | Works natively via `before-input-event` | Works natively (`electron.globalShortcut`) unless held by another app | Optional: bind `claude-desktop --trigger-shortcut <slug>` in your WM/DE |
| **XWayland** (`CLAUDE_USE_XWAYLAND=1`) | Works natively inside Claude | Reaches X11/XWayland-focused windows | Compositor keybind calling `claude-desktop --trigger-shortcut <slug>` for Wayland-native focus |
| **KDE Plasma Wayland** | Works natively inside Claude | Works via `org.freedesktop.portal.GlobalShortcuts` (`js/kde_global_shortcuts_rebind.js` re-arms registered bindings across restarts) | Same portal or KWin custom shortcut running `claude-desktop --trigger-shortcut <slug>` |
| **GNOME Wayland (48+)** | Works natively inside Claude | Portal available (`org.freedesktop.portal.GlobalShortcuts`); requires approving the desktop portal prompt once | GNOME Settings → Keyboard → Custom Shortcuts → `claude-desktop --trigger-shortcut <slug>` |
| **wlroots / Sway / Niri / River / older GNOME (<48)** | Works natively inside Claude | `xdg-desktop-portal-wlr` exposes no `GlobalShortcuts` portal; Claude detects this dynamically and reports **In-app** + CLI guidance | Bind `claude-desktop --trigger-shortcut <slug>` in `~/.config/sway/config`, `niri`, etc. (~5–25 ms socket roundtrip) |
| **Hyprland** | Works natively inside Claude | Portal behavior varies by `xdg-desktop-portal-hyprland` build | Add `bind = SUPER SHIFT, V, exec, claude-desktop --trigger-shortcut voice-mode` in `hyprland.conf` |

For named profiles (`--profile=NAME`), `--trigger-shortcut` connects to the active profile's socket automatically when `--profile=NAME` or `claude-desktop-NAME` is used.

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
      "cancelQuickWrite": "Ctrl+F9",
      "stopComputerUse": "Ctrl+F10"
    }
  }
}
```

- Setting `"customShortcuts": false` in `.jsonc` disables and locks the entire feature and all bindings.
- Setting only `"bindings"` in `.jsonc` locks only those specific action rows while leaving the master switch editable.

## Implementation files

- [`patches/community/add_feature_custom_shortcuts.nim`](../patches/community/add_feature_custom_shortcuts.nim)
- [`js/custom_shortcuts_main.js`](../js/custom_shortcuts_main.js)
- [`js/custom_shortcuts_page.js`](../js/custom_shortcuts_page.js)
- [`patches/core/fix_quick_entry_cli_toggle.nim`](../patches/core/fix_quick_entry_cli_toggle.nim) & [`scripts/claude-desktop-launcher.sh`](../scripts/claude-desktop-launcher.sh) (`shortcut:<slug>` socket & `--trigger-shortcut`)
- [`js/extra_settings_bridge.js`](../js/extra_settings_bridge.js) & [`js/extra_settings_page.js`](../js/extra_settings_page.js) (**Settings → Extra → Custom Shortcuts**)
