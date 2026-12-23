# Quick write

Hold a key in any app, speak, and Claude types the text at your cursor. Quick write is Anthropic's feature. This package makes it work on Wayland with KDE Plasma, sway and Hyprland. On other Wayland desktops Anthropic's own version is used where there is one.

Turn it on in **Settings -> Desktop app -> Quick write -> Dictate anywhere**. It is off by default.

| Mode | Default key | What it does |
|------|-------------|--------------|
| Dictate | hold Right Ctrl | types what you say (optionally cleaned up) |
| Speak ("Write for me") | hold Right Ctrl + Right Shift | a spoken request, which can rewrite the selected text |
| Type ("Write for me") | hold Right Alt | a small card for a typed request |

The keys are chosen in the same settings section, as on X11.

## Where it works

| Session | State |
|---------|-------|
| X11 | Anthropic's own Quick write. This package adds nothing |
| Wayland: sway | supported |
| Wayland: Hyprland | supported: 0.56.2 or newer 0.56 (`hyprland.conf` or Lua), 0.57.2 or newer 0.57 (Lua) |
| Wayland: KDE Plasma | supported from Plasma 6.6 |
| Wayland: GNOME 46 to 50 | Anthropic's own version, when Anthropic has switched it on for your account or you [switch it on early](#switching-anthropics-version-on-early). See [GNOME](#gnome) |
| Wayland: KDE Plasma below 6.6 | the same, through the desktop's portals. In a test of that version on Plasma 6.7 it typed into GTK apps and only copied the text in a KDE app (KWrite): Plasma's accessibility support is off by default, and Anthropic's version does not switch it on |
| Wayland: niri, COSMIC, others | not supported, by Anthropic either |

An XWayland window inside a Wayland session does not change this: the session counts as Wayland.

`claude-desktop --diagnose` has a **Quick write** section. It says who serves Quick write on your desktop, and why not.

Only one version runs at a time: where this package serves the desktop, Anthropic's Wayland version is not started.

## GNOME

GNOME is served by Anthropic's own Quick write; this package only adds the switch below. Since 19.56994.1 Anthropic has a version of its own for GNOME Shell 46 to 50. Anthropic switches it on per account; until then its section is missing in the settings. You can [switch it on early](#switching-anthropics-version-on-early).

While **Dictate anywhere** is on, Claude installs and enables a GNOME Shell extension, **Claude Dictation** (`dictation+local@claude.com`, in `~/.local/share/gnome-shell/extensions/`). GNOME reads a new extension only at login, so the settings can ask you to log out and in once. The extension listens for the hold keys (right Ctrl, right Shift, right Alt), presses the paste keys and reads the clipboard for Claude.

In a test on GNOME 48 it needed one new login after the first start and then worked without any dialog: dictation into GTK apps, the cards with Enter, Tab and Escape, and Escape to cancel. Other GNOME versions are not tested by this package. Problems with it on GNOME are Anthropic's to fix.

## Switching Anthropic's version on early

On GNOME, and on KDE Plasma where this package does not serve Quick write, you can use Anthropic's own version before Anthropic has switched it on for your account. This is off by default.

1. Open **Settings -> Desktop app**. Below the first section there is a **Quick write** heading with the rainbow **Extra** button. Click it.
2. Turn on **Use Anthropic's Quick write on Wayland now** and click **Restart Claude**. Without a restart Claude picks it up by itself, about once an hour.
3. Anthropic's Quick write section is there now. Turn on **Dictate anywhere**. On GNOME, log out and in once.

What to know before:

- It is Anthropic's code, and Anthropic has not released it for everybody yet.
- On GNOME it needs GNOME Shell 46 to 50. While **Dictate anywhere** is on, Claude installs the extension described above. If it is already on in this profile, for example from an X11, sway or KDE session, that happens as soon as the switch applies, without a further step. Turning the switch off stops Quick write but leaves the extension installed: `gnome-extensions uninstall dictation+local@claude.com` removes it.
- Your account must have Quick write itself. The switch does not change that, nor a setting of your organization.

Off means that Anthropic decides, as without the switch. Once Anthropic has it on for your account, the switch is gone, unless you have switched it on or off here. If you had switched it on, turning it off then only removes the switch: Quick write stays on.

The switch is saved per profile, for every desktop you use that profile on: switched on under GNOME, it also counts in a KDE Plasma session that this package does not serve. It is stored in `claude-desktop-extra.json` in the profile directory (`~/.config/Claude`, or `~/.config/Claude-<name>` for a [profile](profiles.md)), as `"3834698282": true` under `growthbookOverrides`. That is the same entry as this flag under **Settings -> Extra -> Anthropic**, so both places always show the same. A value in `claude-desktop-extra.jsonc` wins over it: the switch is then locked, and that file is never changed. If you had forced the flag off under **Anthropic**, the panel says so, and turning the switch on replaces that.

## How it works per desktop

| | sway | Hyprland | KDE Plasma |
|---|---|---|---|
| Hold keys | temporary sway key bindings | temporary Hyprland key bindings | KDE passes Ctrl, Shift and Alt to X11 apps; Claude only listens |
| Typing the text | clipboard plus Ctrl+V | clipboard plus Ctrl+V | clipboard plus Ctrl+V, after one consent in KDE |
| Listening bar | placed by window rules, does not take focus | placed by window rules, does not take focus | placed by a small KWin script, does not take focus |
| Field check | accessibility interface | accessibility interface | accessibility interface |

Your own key bindings and settings files are not edited, and a key you already bound in your sway or Hyprland configuration is left to you. The keys you hold still reach the app under them: Right Ctrl + C still copies. The bindings and window rules exist only while Quick write runs, apart from the leftovers listed under the limits.

`Escape` cancels a running Quick write. If another app owns `Escape`, or you want a key that drops the text at every stage, set your own: [Cancel Quick write](custom-shortcuts.md#cancel-quick-write).

After a dictation is pasted, your previous clipboard content is restored.

The paste shortcut is Ctrl plus the V key of your active keyboard layout. On a layout without Latin letters, such as Russian or Greek, it is the V key of your other layouts, or the standard V position. When it cannot be decided, nothing is pressed and the text stays on the clipboard as a copy.

If the helper that does the typing does not answer in time, nothing is typed later.

## The consent on KDE

To type for you, Claude asks KDE for keyboard control. KDE shows a dialog once, with **Allow restoring** already ticked. Later starts are silent. KDE shows a short remote control notice each time Quick write starts.

While Claude does not have this permission, because you refused it or have not answered yet:

- a dictation ends as a copy on the clipboard,
- Speak and Type ("Write for me") do not run: they are refused with Anthropic's own "Can't read this app right now" message.

A refusal is remembered; the settings panel offers the step again.

## The accessibility switch

Apps describe their text fields to other programs only while the desktop's accessibility support is on. Claude turns it on while Quick write runs and restores your setting afterwards. It changes nothing if it was already on.

This lets Claude type into Qt apps, Firefox and VS Code, where the official X11 build would only copy. An app that was already running may need a restart before it is recognised.

## The "Extra" mark

On KDE Plasma, sway and Hyprland, a small rainbow **Extra** button sits beside the heading of the Quick write settings. It is not there on X11. Where Anthropic's own version waits for its release, on GNOME for example, it holds only the [switch for that](#switching-anthropics-version-on-early). Click it to open a panel with:

- what differs on your desktop,
- problems, such as a key that could not be set,
- setup steps, with a command to copy where one exists, **Check again**, and a **Run** button where Claude can do the step for you after you confirm.

A dot on the button means a step is open, a key was refused, or Quick write is off. A rainbow star beside a key dropdown marks a key that does not work here. Escape or a second click closes the panel.

## Setup steps

Most setups need none. These can appear on KDE; the ones for sway are in [Quick write on sway](#quick-write-on-sway).

| Desktop | Step | Run button |
|---------|------|-----------|
| KDE | let KDE pass Ctrl, Shift and Alt to X11 apps (System Settings calls this "Legacy X11 App Support") | yes |
| KDE | allow the keyboard control KDE asks for | yes |
| KDE | install XWayland and log in again | no |

**Run** performs a fixed action built into the app. Where a command is shown, it is what the action does.

## Copies instead of typing

As on X11, the text is copied instead of typed when Claude cannot be sure that typing is right:

- terminals,
- password managers,
- apps you excluded in the settings,
- fields that cannot be read. This includes Chromium, Chrome and most Electron apps.

Claude never types into a password field. If the cursor or the window changed while you spoke, the text is not typed at the new place.

## Limits

**All desktops**

- Nothing is typed while the screen is locked, and a Quick write that is running when it locks is discarded.
- Anthropic's "tap twice to keep dictating" is not offered on KDE Plasma, sway and Hyprland: the helpers report held keys, not taps.

The limits on sway are in [Quick write on sway](#quick-write-on-sway).

**Hyprland**

- Close your app launcher before you dictate, or the text can go into the launcher. Only fuzzel, rofi, wofi, walker and anyrun are noticed.
- While a card with buttons is open, the whole bar window takes clicks.
- With a Lua configuration, Hyprland clears its list of configuration errors when Quick write changes its keys. The errors come back on reload.
- After Claude is closed, the window rules of the card stay, switched off, until Hyprland reloads its configuration.

**KDE Plasma**

- The bar is not visible above a fullscreen window.
- With KDE's default setting, typing a letter cancels the hold with Right Ctrl, but not with Right Shift, and with Right Alt only if that key is not AltGr. Claude does not change this to "all keys", because that would show every keystroke to every X11 app.
- If KDE is set to pass no keys to X11 apps, there is no hold key. See the setup steps.
- KDE's accessibility support is on while Quick write runs.

## Quick write on sway

**Do not reload the sway configuration from a script or with `swaymsg reload` while you hold the Quick write key.** A fault in sway can end your session then. Reloading with a keyboard shortcut is fine.

Setup steps that can appear (none has a **Run** button):

- Remove `seat * keyboard_grouping none` from your sway configuration and reload. With it Quick write leaves the hold key alone, because taking it would keep it from your apps.
- Reload your sway configuration. This appears when Claude has lost its record of the key bindings it added. The Quick write key stays off until then. Let go of the key first.

Limits:

- If another key is still down when you press the Quick write key, for example while typing fast, the hold does not start. Press the key again.
- The bar is not shown above fullscreen apps. It can be covered again when you click the window under it.
- A mouse click while you hold the key does not cancel the dictation. Other keys do.
- While a card with buttons is open, the whole bar window takes clicks.
- Claude notices a locked screen only with swaylock, gtklock or waylock. With another locker, let go of the key before you lock.
- After Claude is closed, a few inactive key bindings and the window rules of the card stay until sway reloads its configuration. They do nothing else.

## Turning the Wayland support off

Start Claude with `CDB_QUICK_WRITE_WAYLAND=0`. Then only Anthropic's own version is left, as in the official build: on GNOME and KDE Plasma when Anthropic has switched it on for your account or you [switched it on early](#switching-anthropics-version-on-early), and none on sway and Hyprland. See [Environment variables](environment-variables.md).

On KDE Plasma, log out and in once after setting it. This package's version switches Plasma's accessibility support on, and KDE's on-screen keyboard (`plasma-keyboard`, the default on Fedora) then stays registered there until you log out. In a test on Plasma 6.7, Anthropic's version cancelled most dictations in that state and typed all of them after a new login.

## Troubleshooting

1. Run `claude-desktop --diagnose` and read the **Quick write** section.
2. If the panel says that the helper failed, turn **Dictate anywhere** off and on again. If it says that the keys cannot be set right now, Claude tries again when you open the settings, or at once with **Check again**.
3. Look for `[quick-write]` lines in `claude-patches.log`, in `~/.config/Claude/logs/`. With a named profile or a third-party deployment the folder is `Claude-<name>` or `Claude-3p`.
4. If the text is copied instead of typed, check the list above. Restart the target app, so that it notices the accessibility switch.
