# Escape stops Computer Use

Opt-in: Settings -> Extra -> Community Features -> **Escape stops Computer Use** (group *Computer Use*), or the same switch on the Extra -> Computer Use page under Options (one setting, off by default; the `computerUseEscapeAbort` key in `claude-desktop-extra.jsonc` locks it). Press Escape anywhere to stop Computer Use while Claude is working, on the desktops listed below. The patch is [`add_feature_cu_escape_abort.nim`](../patches/community/add_feature_cu_escape_abort.nim); the watcher logic is [`js/cu_esc_watch.js`](../js/cu_esc_watch.js).

## Off (the default)

Anthropic's own handling, unchanged. On X11 it takes a global Escape grab while Claude is working, in every session type (Code sessions, local and cloud Cowork, Dispatch): Escape stops Computer Use and does not reach your apps while Claude holds the Computer Use lock (in Code sessions and local Cowork from the first Computer Use action of a turn to its end). An Escape Claude itself sends still reaches the app: the grab is dropped for that injection and registered again right after (if registering fails twice, `claude-patches.log` says `esc-grab:` and Escape stops nothing until the next Computer Use turn; Stop in the app and Stop sharing still do). Escape stops the session's turn the way Stop does: in a Code session the Claude Code process is restarted with the next message. On Wayland there is no global stop key; only Escape in Claude's own window works. Nothing is spawned and nothing is cleaned up.

## On, per desktop

The switch applies live, from the next Computer Use task. Each desktop uses the `abort-watch` subcommand of the bundled bridge that serves it (see the [bridge contract](computer-use-bridge-contract.md#optional-abort-watcher-abort-watch)).

| Desktop | Mechanism | What Escape does while Claude is working |
|---|---|---|
| X11 | `x11-bridge abort-watch`: a passive XInput2 listener | Stops Computer Use and still reaches the focused app. If the watcher cannot run, Anthropic's own grab is used. |
| Hyprland | `wlroots-bridge abort-watch`: a non-consuming bind | Stops Computer Use and still reaches the app (verified on Hyprland 0.56.2). |
| sway | `wlroots-bridge abort-watch` | Stops Computer Use and still reaches the app (measured on sway 1.12). With `seat * keyboard_grouping none` in your sway configuration Escape is taken from your apps while Claude is working. An existing Escape binding in sway's default mode keeps the stop key off. |
| KDE Plasma (Wayland) | `kwin-portal-bridge abort-watch`, through kglobalaccel | Escape only stops Computer Use: it does not close Overview, menus or the launcher, cancel a window move, or reach the app. Alt+Tab and the lock screen work as usual. Not enabled when a global shortcut of a running program already uses Escape. If such a program takes Escape while Claude is working, Escape goes to that program and does not stop Computer Use until the program lets go of it; **Stop** and **Stop sharing** still work, and the log has a line for both moments (`[claude-cu] esc-watch: watcher says:`). While armed, KDE records the component name (never a key) in `kglobalshortcutsrc`. |
| GNOME, niri, other compositors | not available | Use **Stop sharing** on the screen-share indicator (GNOME, KDE) or **Stop** in the app, or set a key of your own: [Stop Computer Use](custom-shortcuts.md#stop-computer-use). |

The watcher runs only while Claude works. Code sessions and local Cowork take the Computer Use lock at the first Computer Use action of a turn and release it when the turn ends (also on Stop and errors), so the watcher runs from that action to the turn end; in cloud Cowork and Dispatch it runs per turn. Escape is never taken while Claude is idle.

The KDE stop key needs a runnable `kwin-portal-bridge` (glibc 2.39 or newer), so it is not available on Debian 12, Ubuntu 22.04 and RHEL 9, where the bundled dynamic bridge does not run. On a Hyprland Lua config the bind is set through Hyprland's `eval`, which clears the config-error list Hyprland displays until the next config reload.

## Cleanup and failures


- At app start with the switch on, and after an abnormal watcher exit, a one-shot cleanup removes a stop key an earlier run left behind (a killed app cannot unbind its own).
- On X11, if the watcher cannot run (bridge missing or failing), Anthropic's own Escape grab is used instead.
- A refusal with a stated reason (a running program's global shortcut already uses Escape on KDE, an Escape binding in sway's default mode, no kglobalaccel) is logged once and retried the next time Claude starts working; it does not turn the feature off. Three unexplained watcher failures in one app run do, until the app restarts or the switch is toggled; Computer Use itself is unaffected and Anthropic's own handling applies.
- Manual cleanup: if the app was killed hard while the stop key was armed and the switch was turned off before the next start, a compositor binding can stay. Run `<bridge> abort-watch </dev/null` to clear it, with `x11-bridge` (X11), `wlroots-bridge` (sway, Hyprland) or `kwin-portal-bridge` (KDE Plasma), from the `resources/` folder of the install (for example `/usr/lib/claude-desktop/resources/`).
- A watcher that cannot arm leaves nothing behind.

Log lines are `[claude-cu] esc-watch: ...` in `~/.config/Claude/logs/claude-patches.log`. `claude-desktop --diagnose` has its own section for this, see below.

## Stop sharing

Independent of this switch (always on): **Stop sharing** on the GNOME or KDE screen-share indicator stops the running Computer Use turn at once, in Code sessions as in local and cloud Cowork (log prefix `[claude-cu] stop-sharing:`). It also fires when the desktop itself ends the share (for example a portal restart, possibly a screen lock). Where `XDG_RUNTIME_DIR` is unset, the marker directory is watched only if it is a real directory owned by you without group or other write access.

## Checking the state

`claude-desktop --diagnose` has an "Escape stops Computer Use" section. It shows whether the switch is on for the profile, which bridge would watch for Escape on this session and whether it can, and whether Escape still reaches your apps while Claude is working. It also lists a leftover binding from an earlier run, with the command that clears it, and adds a "Problems found" entry when the switch is on but no stop key can work on this session.
