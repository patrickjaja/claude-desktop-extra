# Quick Write on Wayland

[Quick Write](https://support.claude.com/en/articles/18981055) is Anthropic's dictation for any app: hold <kbd>Right Ctrl</kbd>, speak, release, and the text is typed where your cursor is. Anthropic's build runs it on X11 only. This package also runs its dictation on **KDE Plasma 6 Wayland** ([#394](https://github.com/patrickjaja/claude-desktop-extra/issues/394)). On X11 nothing is changed.

## Setup

1. Install `wl-clipboard` (it provides `wl-copy` and `wl-paste`) and restart Claude.
2. Settings -> Desktop app -> Quick write: turn on **Dictate anywhere**. Quick Write is a beta that Anthropic turns on per account; without it the section is missing, and this package does not change that.
3. Click into a text field and hold <kbd>Right Ctrl</kbd>. The first time, KDE asks whether Claude may control input: allow it, it is what types the text.

## Limits

- **Dictation only.** "Write for me" (<kbd>Right Ctrl</kbd>+<kbd>Right Shift</kbd> and <kbd>Right Alt</kbd>) stays off on Wayland.
- **The field is not checked.** On X11 Claude sees whether a text field has the focus. On Wayland it knows only the window, so it pastes into whatever has the focus there, a password field included. Terminals, password managers and your never-type list are still refused; the text is copied instead.
- **Your clipboard** is used for the paste and put back about a second later, as one format: files, else an image, else plain text. Rich text comes back as plain text.
- <kbd>Esc</kbd> cancels. While you still hold <kbd>Right Ctrl</kbd> that is <kbd>Ctrl</kbd>+<kbd>Esc</kbd>, which Plasma may also use for its own shortcut.
- GNOME, sway, Hyprland and other Wayland desktops keep Anthropic's refusal.

## Nothing happens

`~/.config/Claude/logs/claude-patches.log` has the reason in its `[quick-write]` lines; they never contain your text or app names.

- `available on this KDE Wayland session`, but no Quick write section in Settings: the beta is not on for your account yet.
- `unavailable: ...` names what is missing.
- `listening`, but no `first hold key press received` after a hold: KDE does not pass the key on. Set System Settings -> Legacy X11 App Support to at least "Only Meta, Control, Alt and Shift keys".
- The bar appears but no text: `the paste key was not sent`, or KDE's question about controlling input was declined. Restart Claude and allow it.

`CDB_QUICK_WRITE_WAYLAND=0` turns it off ([environment variables](environment-variables.md)).
