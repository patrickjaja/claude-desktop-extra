# Command-line flags

Flags this project adds on top of the official build (run `claude-desktop --help` for the full list). All are optional; without any, `claude-desktop` just launches the default profile.

| Flag | Description |
|------|-------------|
| `--profile=NAME` | Launch (or target a subcommand at) a named [profile](profiles.md). Also selectable via a `claude-desktop-NAME` shortcut or `CLAUDE_PROFILE=NAME` |
| `--create-profile=NAME` | Create a [profile](profiles.md) (user-local binary, launcher, and menu entry; own login/logs/config) |
| `--delete-profile=NAME` | Remove a profile's entry points (user data preserved) |
| `--list-profiles` | List installed profiles |
| `--toggle` | Toggle the [Quick Entry](quick-entry.md) overlay (bind to a global shortcut) |
| `--reload-theme` | Ask the running instance to re-read its [theme](themes.md) files and re-apply the active theme; prints `{ok, changed, name, windows}`, exits 1 when the app is not running. Only needed with `"themeWatch": false`, the file watcher does it automatically otherwise |
| `--trigger-shortcut ACTION` | Trigger a configured [Custom Shortcuts](custom-shortcuts.md) action (`voice-mode`, `new-voice-chat`, `read-aloud`, `send-now`, `cancel-quick-write`, `stop-computer-use`, `prev-own-message`, `next-own-message`, `export-chat`, or `auto-read-aloud`) over the Quick Entry Unix socket (~5–25 ms; falls back to Electron `second-instance`; exits 1 when the app is not running). Bind this in Wayland compositors without `GlobalShortcuts` portal support (`sway`, `niri`, `river`, `Hyprland`) |
| `--install-gnome-hotkey [ACCEL]` | Bind the Quick Entry hotkey on GNOME, where the portal doesn't (default `Ctrl+Alt+Space`); `--uninstall-gnome-hotkey` removes it |
| `--1p` / `--3p` | Select personal claude.ai (1P) vs [third-party inference](third-party-inference.md) (3P) mode by persisting the upstream `deploymentMode` key; replaces the removed upstream `--boot-1p-once` flag. The same switch is in the app under Settings → **Extra** → **Deployment**. See [switching back to 1P](third-party-inference.md#common-gotchas) |
| `--native-titlebar` | Use the native window frame instead of the integrated titlebar. Overrides the **Native titlebar** switch in Settings → **Extra** → **Community** for this launch |
| `--no-window-controls` | Drop the min/max/close buttons; window edges still resize, and you close or minimize through your WM. Overrides the **Hide window controls** switch in Settings → **Extra** → **Community** for this launch |
| `--no-systemd-scope` | Skip the `systemd --user --scope` wrapper for this launch (same as `CLAUDE_DISABLE_SYSTEMD_SCOPE=1`) |
| `--diagnose` | Print session type, portal status, hotkey state, the fontconfig state the app renders with, and which host tools the app needs are missing (with what stops working), whether the device key can use the TPM (section "Cloud Cowork device key": `device key (TPM)`, `TPM access rule`, `last remote-device connect = keyed|keyless`, which decides if cloud Cowork and Dispatch get computer tools), each bundled Computer Use bridge's state (from its `doctor`, including its `screenshot filter` line - how screenshots are filtered and what the filter cannot cover - plus its monitors when it serves this session), and the local Cowork VM probe (section "Local Cowork VM": QEMU, firmware, virtiofsd, `/dev/kvm`, `/dev/vhost-vsock`), for issue reports. See [Reporting a bug](troubleshooting.md#reporting-a-bug) |
| `--reset-screen-sharing` | Forget which monitors you shared with [Computer Use](computer-use.md) (every bundled bridge that keeps a screen-sharing session: GNOME and KDE Wayland); the next Computer Use task shows the screen-sharing dialog again. Use it when Claude reports a monitor as not shared. The choice is stored per user, so this resets every profile. Does not quit a running Claude Desktop |
| `--reset-extra` | Reset all Extra settings of this profile from the terminal, for when a theme or custom CSS makes the window unusable. See [Resetting the Extra settings](#resetting-the-extra-settings) |
| `--integrate` / `--unintegrate` | Register / remove the `claude://` handler and menu entry (AppImage only; happens automatically on launch) |

Environment variables that tune the launch: [environment-variables.md](environment-variables.md).

## Resetting the Extra settings

`claude-desktop --reset-extra [--profile=NAME]` moves `claude-desktop-extra.json` and `claude-desktop-extra.jsonc` of the profile (in its plain and its `-3p` directory) into `extra-backups/<UTC date_time>_terminal/` next to them and leaves an empty `{}` in each place. It asks no question, prints where the old files went, and does not quit a running Claude: restart it to finish. The app never deletes a `..._terminal` folder; its own resets keep the five newest of theirs. Remove it yourself when you no longer need it.

It differs from **Reset all Extra settings** on the settings pages ([what that keeps](../README.md#reset-the-extra-settings)): it starts from empty files, so own themes and model providers written **inside** those two files move to the backup too. Files beside them (`themes.d/`, `custom-models/`, the Jira state) are not touched. Neither is the **Developer tools** switch, which is stored in Claude's own `developer_settings.json`: switch it off under Settings -> Extra -> Community -> **Developer tools**.

The annotated template with every flag is written only when `claude-desktop-extra.jsonc` is missing, so the empty `{}` stays and the template does not come back by itself. To get it back, copy [claude-desktop-extra.jsonc](claude-desktop-extra.jsonc) over the empty file, or delete that file and restart Claude. Copy it if a `claude-desktop-bin.jsonc` from an older install sits in the same directory: with the file deleted, the app would bring those old settings back.

A symlinked settings file is not written through: the link moves into the backup folder, an ordinary file takes its place, and the output prints the `ln` command that restores the link. Restoring it brings the old settings back.

## Flags for every launch

Flags typed on the command line only apply to that launch. To make Chromium/Electron switches apply everywhere (app menu, autostart, `claude://` links), put them in `~/.config/claude-desktop-flags.conf`, one or more per line:

```
# ~/.config/claude-desktop-flags.conf
--password-store=basic
--enable-features=VaapiVideoDecoder
```

Precedence, merging and limits: [Persistent Electron flags](environment-variables.md#persistent-electron-flags).
