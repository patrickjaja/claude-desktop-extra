# Quick write

Hold a key in any app, speak, and Claude types the text at your cursor. Quick write is Anthropic's feature. This package adds its own version of the desktop side for Wayland, so that it also works on GNOME, KDE Plasma, sway, Hyprland, Umbriel, Wayfire and niri. On GNOME and KDE Plasma Anthropic has a Wayland version too. Where both can run, [you choose](#choosing-the-version). Microphone, speech recognition and writing are Anthropic's in both.

In the settings this package's version is called **Claude Desktop Extra**.

Turn Quick write on in **Settings -> Desktop app -> Quick write -> Dictate anywhere**. It is off by default.

| Mode | Default key | On GNOME with this package's version | What it does |
|------|-------------|--------------------------------------|--------------|
| Dictate | hold Right Ctrl | hold F8 | types what you say (optionally cleaned up) |
| Speak ("Write for me") | hold Right Ctrl + Right Shift | hold F9 | a spoken request, which can rewrite the selected text |
| Type ("Write for me") | hold Right Alt | hold F7 | a small card for a typed request |

On niri this package's version also uses F8, F9 and F7 ([why](#quick-write-on-niri)).

The keys are chosen in the same settings section, as on X11. With this package's version you can also use other keys, for example F8, Left Alt or, on KDE Plasma, Ctrl+Space: see [Your own keys](#your-own-keys).

## Where it works

| Session | This package's version | Anthropic's version | Used if you choose nothing |
|---------|------------------------|---------------------|----------------------------|
| X11 | not needed | yes | Anthropic's |
| Wayland: KDE Plasma 6.6 or newer | yes | yes | this package's, and [you can choose](#choosing-the-version) |
| Wayland: KDE Plasma below 6.6 | no | yes | Anthropic's |
| Wayland: GNOME 48 to 50 | [yes](#quick-write-on-gnome) | [yes](#anthropics-version-on-gnome) | Anthropic's, and [you can choose](#choosing-the-version) |
| Wayland: GNOME 46 and 47 | no | [yes](#anthropics-version-on-gnome) | Anthropic's |
| Wayland: GNOME 51 or newer | [yes](#quick-write-on-gnome) | no | this package's |
| Wayland: sway | [yes](#quick-write-on-sway) | no | this package's |
| Wayland: Hyprland 0.56.2 or newer 0.56 (`hyprland.conf` or Lua), 0.57.2 or newer 0.57 (Lua) | yes | no | this package's |
| Wayland: Umbriel 1.1.0 or newer | [yes](#umbriel-and-wayfire) | no | this package's |
| Wayland: Wayfire 0.10 or newer | [yes, after one step](#umbriel-and-wayfire) | no | this package's |
| Wayland: niri 26.12 or newer | [yes, after one step](#quick-write-on-niri) | no | this package's |
| Wayland: COSMIC, older GNOME versions, others | no | no | none |

- **Anthropic's version on Wayland** runs only when Anthropic has switched it on for your account, or you [switch it on early](#switching-anthropics-version-on-early).
- **Anthropic's version on KDE** works through the desktop's portals. With Plasma's on-screen keyboard on, which is the default on Fedora, many dictations are cancelled or only copied, see [below](#after-a-change-on-kde). With the on-screen keyboard off, it typed into KDE and GTK apps in a test. This package's version is not affected by the on-screen keyboard.
- **Older distributions:** the helpers for KDE Plasma and GNOME need glibc 2.39 or newer (Ubuntu 24.04, Debian 13, Fedora 40).
- **NixOS:** the flake's package runs the same helpers and includes the PulseAudio client library for the [microphone](#what-the-microphone-needs). Quick write was not tested on a real NixOS desktop.
- **X11 apps in a Wayland session** (XWayland) change nothing: the session counts as Wayland.

Only one version runs at a time. Claude decides once, when it starts.

`claude-desktop --diagnose` has a **Quick write** section. It says who provides Quick write on your desktop, whether there is a choice and who made it, and why something is not available. Its `Quick write microphone` line says whether [what the microphone needs](#what-the-microphone-needs) is there, or why it could not check.

**What was tested.** This package's version ran on GNOME 48.0, 48.7, 50.1 and 51.2, KDE Plasma 6.7.2 and 6.8.4, sway 1.12, Hyprland 0.56.2 and 0.57.2, Umbriel 1.1.0, Wayfire 0.10.1 and 0.11.0, and niri 26.12, in containers, virtual machines and nested sessions with simulated key presses. GNOME 49 was not tested. With a signed-in account it was used on sway, where a recorded sentence, played as the microphone, was transcribed and typed, and on real hardware with a physical keyboard and microphone on niri 26.12 (Dictate, Speak and Type into GNOME Text Editor) and GNOME 51.2 (Dictate and Speak). On the other desktops, and with your own keys, it has not been used with a signed-in account yet.

## What the microphone needs

Anthropic's audio part records through PulseAudio, on X11 and Wayland and in both versions. It has no PipeWire or ALSA route of its own for recording, so it needs two things:

- **The PulseAudio client library:** `libpulse` on Arch, `libpulse0` on Debian and Ubuntu, `pulseaudio-libs` on Fedora and RHEL. On NixOS it is part of the package. With the AppImage it comes from your system.
- **A PulseAudio-compatible sound service:** `pipewire-pulse` on Arch, Debian and Ubuntu, `pipewire-pulseaudio` on Fedora and RHEL, or PulseAudio. The Arch, `.deb` and `.rpm` packages name it as optional and do not install it. On NixOS with PipeWire: `services.pipewire.pulse.enable = true;`.

If either is missing, a Quick write key answers [Microphone unavailable](troubleshooting.md#quick-write-says-microphone-unavailable).

## Choosing the version

Where both versions can run (KDE Plasma 6.6 or newer, GNOME 48 to 50), you can choose between them:

1. Open **Settings -> Desktop app** and click the rainbow **Extra** button beside **Quick write**. Where Anthropic's section is missing, the button is beside a **Quick write** heading below the first section.
2. Under **Who provides Quick write on this desktop** pick **Claude Desktop Extra** or **Anthropic**.
3. Click **Restart Claude**. Until then the old version stays in use.

If you never choose, KDE Plasma uses this package's version and GNOME uses Anthropic's.

What differs on GNOME:

| | This package's version on GNOME | Anthropic's version on GNOME |
|---|---|---|
| Hold keys | F8, F9 and F7, or [your own](#your-own-keys) | right Ctrl, right Shift, right Alt |
| First use | two dialogs of GNOME: the keys, and keyboard control | a new login, for its GNOME Shell extension |
| Escape while you speak | goes to your app; set up [Cancel Quick write](custom-shortcuts.md#cancel-quick-write) | cancels |
| While a text is inserted | GNOME shows its orange sharing symbol for some seconds | no symbol |
| GNOME versions | 48 and newer | 46 to 50 |

After a change:

- <a id="after-a-change-on-kde"></a>**To Anthropic's version on KDE:** if dictations are cancelled, or the text is only copied, switch Plasma's on-screen keyboard off: choose **None** under **System Settings -> Keyboard -> Virtual Keyboard**, then log out and in. Anthropic's version takes the on-screen keyboard (`plasma-keyboard`, the default on Fedora) for the active window. On Plasma 6.8 logging out and in alone was not enough; on Plasma 6.7 it was. In a test on Plasma 6.8.4, 2 of 6 dictations were typed with the on-screen keyboard on and 6 of 6 with it off.
- **To Anthropic's version on GNOME:** Claude installs its GNOME Shell extension after the restart, while **Dictate anywhere** is on. Log out and in once after that.
- **To this package's version on GNOME:** after the restart GNOME asks for the keys and for keyboard control. Anthropic's extension stays installed and does nothing. The panel has the command that removes it.
- **If Anthropic has not switched its version on for your account,** Quick write is off after the restart, and the panel says so. Choosing Anthropic's version does not switch it on by itself: use the [switch for that](#switching-anthropics-version-on-early) in the same panel.
- **If you refuse KDE's question for Anthropic's version,** Claude turns **Dictate anywhere** off. That setting is shared, so turn it on again after you go back to this package's version.
- The choice stays in the panel whichever version runs, so you can always go back.

The choice is saved per profile and per desktop, in `claude-desktop-extra.json` in the profile directory (`~/.config/Claude`, or `~/.config/Claude-<name>` for a [profile](profiles.md)):

```json
{ "quickWriteRoute": { "kde": "anthropic" } }
```

The values are `"extra"` and `"anthropic"`, the desktops `"kde"` and `"gnome"`. A valid value in `claude-desktop-extra.jsonc` wins for that desktop, and the choice is then locked in the panel. `CDB_QUICK_WRITE_WAYLAND=0` goes before both. On a desktop where only one version runs, the value is kept and ignored.

## Quick write on GNOME

This part is about this package's version. On GNOME 48 to 50 [choose it](#choosing-the-version) first; on GNOME 51 or newer it is the only one.

When you turn on **Dictate anywhere**, GNOME opens two windows:

1. **The keys.** GNOME lists the three Quick write shortcuts with a suggested key each: F8 for Dictate, F9 for Speak, F7 for Type. Change them there if you like, then click **Add**.
2. **Keyboard control**, so that Claude can press Ctrl+V for you. Switch on **Allow Remote Interaction** and leave clipboard access on. Your screen is not shared.

GNOME remembers both answers. Quick Entry's shortcut has a dialog of its own.

It needs XWayland (package `xwayland`, `xorg-xwayland` or `xorg-x11-server-Xwayland`), xdg-desktop-portal 1.20 or newer, and GNOME Settings (package `gnome-control-center`). If XWayland is missing, the panel shows a setup step.

**The keys**

- The keys are set in GNOME's window. Of the three key menus in Claude's settings only **Off** has an effect; the rainbow star beside each one names the key in use.
- To change them later, record new keys under [Your own keys](#your-own-keys) and click **Apply**. GNOME opens its dialog once, with your keys filled in. There is no page for it in GNOME Settings.
- A single function key works as a hold key: hold it while you speak. With a combination such as Ctrl+Alt+Q you press once to start and again to stop.
- Right Ctrl, Right Shift and Right Alt alone cannot be used: GNOME does not report when they are released.
- A key you give to Quick write no longer reaches your apps.
- GNOME accepts a key that is already taken and says nothing, and one of the two then never fires. When GNOME's own shortcuts could not be read in time, the row says that the key could not be checked. The panel warns when two Quick write modes share a key, or when Quick Entry or a [custom shortcut](custom-shortcuts.md) of Claude uses it. It cannot see keys of other apps or of a second [profile](profiles.md).

**Cards**

A card that asks something, for example with **Replace** or **Insert**, has the keyboard while it is open: Enter accepts, Escape discards, Tab lets you change the request. What you type in that time does not reach your app. Click your app to go on there; the card stays and still takes clicks. When you have answered, the keyboard goes back to your app by itself. A card that only shows an answer, or says that nothing was typed, does not take the keyboard: close it with the mouse.

**Limits**

- Escape does not cancel while you speak or while Claude writes: GNOME sends it to your app. To cancel by key, set up [Cancel Quick write](custom-shortcuts.md#cancel-quick-write).
- Pressing another key while you hold does not cancel the dictation.
- With several screens, the bar is always on the main one. It is an X11 window, shown by a second Claude process that runs while Quick write is on and ends with it.
- GNOME shows its orange sharing symbol for some seconds when a text is inserted. Your screen is not shared. The symbol stays longer while Claude keeps files or formatted text that you had copied, and can come back for a moment when Claude puts your clipboard back later. If you click its stop square, the text is not typed, and the next hold starts it again.
- GNOME empties the clipboard of every app when it locks the screen, with or without Quick write. What you had copied is then gone, also when Claude was about to put it back. After a screen that only went dark it comes back.
- When GNOME is slow, your previous clipboard content comes back some seconds later, but never over something you copied since. If it cannot be put back, or could not be read before, the panel says so. If GNOME does not say what is on the clipboard, nothing is typed: the text stays on a card, or is copied if it is a dictation that Claude cleaned up.
- If GNOME's service for the clipboard crashes three times while your previous clipboard content is put back, the panel offers the step to allow keyboard control again. The next dictation is typed as usual, but for up to ten minutes the dictated text stays on the clipboard, and what you had copied comes back with the first dictation after that. **Run** on that step ends this at once. The step is only there until the next dictation.
- GNOME's accessibility support is on while Quick write runs.
- If the bar's process stops four times in a row, each time within a minute of its start, Quick write is off and the panel says so. **Check again** starts it anew.
- If the package is updated while Claude runs, the bar cannot start again until you restart Claude. The panel says so.
- Uninstalling this package leaves GNOME's stored keys and a small hidden file, `com.anthropic.Claude.ExtraQuickWrite.desktop` in `~/.local/share/applications/`. Both do nothing.

## Your own keys

**Settings -> Extra -> Custom Shortcuts** has a section **Quick write keys** with one row each for Dictate, Speak and Type. Click a row, press the key and let go. The change counts at once, without a restart. Escape cancels, Backspace or the `x` goes back to the default.

These keys are for this package's version. On X11, and where you chose Anthropic's version, the rows show Anthropic's keys and cannot be changed: Anthropic offers only the ones in its own menus. A key of your own that is stored for another desktop is named there, and the `x` removes it.

- Your own key counts instead of the one in Anthropic's menu. A rainbow star beside that menu says so. **Off** in the menu still turns the mode off. On niri the star is there without a key of your own as well: F8, F9 and F7 count there instead of the menus.
- The keys are saved once per profile, for all desktops. Where a desktop cannot use a key, the default counts there and the row says so. The key stays saved for your other desktops until you remove it with the `x`, set another one, or use **Reset this page** on Custom Shortcuts. A combination recorded on GNOME is also used on KDE Plasma, where KDE can use it.
- A key that another shortcut of Claude has is refused, and the old key stays. When your desktop or another app has the key, the row says so, with the owner where the desktop tells. On GNOME the old key then stays; elsewhere the mode has no key until you pick another one. If Quick Entry or a [custom shortcut](custom-shortcuts.md) already has F8, F9 or F7 on niri, the row and the panel say so: only one of the two works.

| Desktop | Ctrl, Shift or Alt, left or right, or two of them | F1 to F10, Pause, Scroll Lock, Insert, Menu | Combinations such as Ctrl+Alt+D |
|---|---|---|---|
| sway, Hyprland | yes, apps still get them | yes, apps do not get the key | no |
| KDE Plasma | yes, apps still get them | yes, apps do not get the key | yes, such as Ctrl+Space: hold it, let go to stop; apps do not get it |
| niri | yes, apps still get them, but see [Quick write on niri](#quick-write-on-niri) | yes, apps do not get the key | no |
| Umbriel, Wayfire | yes, but apps do not see the key pressed on its own; on Wayfire no pairs with Right Alt | yes, apps do not get the key; on Wayfire from 0.11 on | no |
| GNOME | no, GNOME does not report their release | yes, apps do not get the key | yes: press to start, press again to stop |

- "Apps do not get the key" holds while Quick write is on, in all apps.
- F5, F11 and F12 are left to your apps. F13 to F24 work on sway, Hyprland and Wayfire 0.11, not on GNOME, KDE Plasma and Umbriel. On niri those of them work that your keyboard layout does not use for something else: with the `us` layout F14 to F19, and the row says so for the others.
- **Combinations on KDE Plasma** are Ctrl, Alt or Super, also together and with Shift, plus one more key: Ctrl+Space, Super+Space, Ctrl+Alt+A. Record one like any other key. Not possible: Shift with a digit or a sign, Ctrl+Alt+F1 to F12, and what apps need themselves, such as Ctrl+C or Ctrl+V. A combination ends when the first of its keys comes up. A KWin shortcut on the held Super, such as Super+Tab, ends the hold. The text is typed once Alt, Shift and Super are up. If one of them is still down about two seconds after the text is ready to be typed, nothing is typed: a card shows the text with a Copy button. With Alt or Super in the combination, wait until the text has been typed before you hold it again: a new hold during the typing can lose the text. With a letter key on a non-Latin keyboard layout, "Legacy X11 App Support" off and key repetition off, if you let go of Ctrl, Alt or Super first, the hold ends only after about two minutes.
- A **left** Ctrl, Shift or Alt is also part of your normal shortcuts. If you hold it longer than a moment, Quick write starts; the next key cancels it.
- **KDE Plasma up to 6.8.3:** if you type a letter while you hold a function key, the dictation ends there and is written. It is not cancelled. With a combination, a letter cancels when Ctrl or Alt is part of it and "Legacy X11 App Support" is on; otherwise, as with Super+Space, the text is written. Right after a quick tap of a combination, its key alone is swallowed once if you press it within about a second.
- **A letter on KDE Plasma 6.8.4 and later** cancels a hold with a function key: when you let go of the key, or about three seconds after the letter if you keep holding it. A combination is cancelled only with "Legacy X11 App Support" on: when Ctrl or Alt is part of it, and with Super+Space; with another Super combination the letter can end the dictation instead. With that setting off, the dictation with a combination is written. A letter typed less than a second after the press, or right before the release, can go unnoticed, and so does every letter when key repetition is off in KDE's keyboard settings.
- **Escape on KDE Plasma** cancels, except with Super in the combination: there Escape also opens KDE's System Monitor. From Plasma 6.8.4 on, with "Legacy X11 App Support" on and a letter, Space or a named key such as Home, it cancels if you hold on for half a second. Otherwise it may not cancel. After you let go, a key of your own for [Cancel Quick write](custom-shortcuts.md#cancel-quick-write) also drops the text.
- **KDE Plasma, a function key or a combination in a window that takes all shortcuts** (a virtual machine, a remote desktop): KDE does not tell when you let go of the key there. Quick write ends such a hold by itself after about three seconds, also when you still hold the key. What you said is written if that window came to the front while you were holding the key, otherwise it is dropped. With key repetition off, such a hold can last up to two minutes. Ctrl, Shift and Alt as hold keys are not affected.
- **KDE Plasma** without "Legacy X11 App Support" for Ctrl, Shift and Alt: a function key or a combination works without that [setup step](#setup-steps). The rows then say that the default keys cannot be held.
- **Hyprland with an `hyprland.conf`:** a function key that one of your own bindings uses without Ctrl, Shift, Alt or Super is refused, also when that binding is inside a submap. The row names the binding and the submap. If you add such a binding with `hyprctl keyword` while Quick write is on, the key does nothing in your apps until Hyprland reloads its configuration.
- **Wayfire:** while you hold a function key, your own Wayfire shortcuts do nothing, and Escape cancels but also reaches your app. If two [profiles](profiles.md) use the same function key, only one of them gets it.
- **sway:** apps do not get a function key from [Computer Use](computer-use.md) either.
- **GNOME** asks for every change in a window of its own. Record all keys first, then click **Apply (GNOME asks once)**. If you cancel there, nothing is changed. If you type another key into GNOME's window, that one counts and is shown in the row. When Quick write starts and GNOME does not have a key you set on another desktop, GNOME asks once for it. If you cancel or type another key then, your key stays saved for the other desktops, and the row says which key counts on GNOME.
- Anthropic's short introduction to Quick write names the keys of its own menus, not yours.

By hand, in `claude-desktop-extra.json` or, to lock it, in `claude-desktop-extra.jsonc`: see [Custom Shortcuts](custom-shortcuts.md#quick-write-keys).

## Umbriel and Wayfire

Both are served by this package's version only.

- **While Quick write is on, apps do not see the Quick write key when you press it on its own.** An example is a virtual machine that is released with Right Ctrl. Together with another key it works as usual: Right Ctrl + C still copies. If you need the key on its own, set another one under [Your own keys](#your-own-keys) for every mode that uses it. For Right Ctrl these are two: Dictate, and Speak (Right Ctrl + Right Shift). With only one of them changed, apps still do not see it.
- **Wayfire** needs three of its plugins: `ipc`, `ipc-rules` and `wm-actions`. Until they are on, the panel behind the [rainbow button](#the-extra-mark) shows the step with a command to copy. Wayfire picks the change up at once; click **Check again**. The `ipc` plugin lets every program you run control Wayfire.
- **Wayfire:** do not remove `command` from the plugins while Quick write is on: a fault in Wayfire can then end your session. A key you press while the mouse moves does not cancel. A Compose key on Right Alt is refused.
- **Umbriel:** a mouse click does not cancel, and the card appears on the screen with the mouse pointer. If another key is down when you press the Quick write key, or goes down before the bar appears, the hold does not start; press it again.
- **Umbriel:** the keys do nothing while one of your own submaps is active, or in an app that turns the desktop's shortcuts off. If your configuration has warnings, Umbriel shows them again each time Quick write takes or gives back a key.
- **Umbriel and Wayfire:** Claude notices a locked screen with swaylock, gtklock, waylock and hyprlock. With another locker, let go of the key before you lock.
- On both, Escape goes to the app while you hold AltGr.
- On both, it can take about five seconds until Claude notices that you changed a key binding in your configuration.

## Quick write on niri

Quick write needs niri 26.12 or newer (up to 26.04 niri does not report when a key is released).

One setup step: add the line that the panel shows to the end of your niri configuration (`~/.config/niri/config.kdl`). For the user id 1000 it is:

```kdl
include optional=true "/run/user/1000/claude-quick-write/niri.kdl"
```

`/run/user/1000` is your `$XDG_RUNTIME_DIR`; write the path out, as the panel does. The file is Claude's and holds the key bindings while Quick write is on. niri notices the change by itself.

**The hold keys are F8, F9 and F7,** not the keys in Anthropic's menus. To notice that you press another key while you hold Ctrl, Shift or Alt, Claude has to bind every other key with that modifier for the time of the hold, and niri then takes such a shortcut away from an app that registered it with `xx-hotkey-v1`, until that app is restarted. One press is enough, also a short tap or Right Ctrl+C: with Right Ctrl as the key, another app lost its Ctrl+J. With a function key no other key is bound during the hold, and such shortcuts stay. You can still set Ctrl, Shift or Alt under [your own keys](#your-own-keys) and accept that.

Limits:

- While you hold a function key, Escape cancels, and so does another Quick write key (F9 or F7 while you hold F8): nothing is written. Letters, Return, Ctrl, Shift, Alt and mouse buttons do not cancel. If your niri configuration binds Escape, your binding runs and the dictation goes on.
- If Ctrl, Shift, Alt or Super is already down when you press F8, the combination goes to your app and no hold starts.
- With Ctrl, Shift or Alt as the Quick write key, another key cancels, but not a mouse button or a key combination from your niri configuration.
- In apps that run through XWayland, Dictate copies the text instead of typing it: niri reports the process of `xwayland-satellite` for their windows.
- Above a fullscreen app only the card for Type is shown. The bar for Dictate and Speak and the draft that Speak shows are hidden there; a dictation is still written.
- A click on the bar, or in the area around it (about 500 by 600 pixels), does not reach the app below.
- **Other apps' shortcuts.** This is about shortcuts that an app registers with niri itself (`xx-hotkey-v1`), not about those in your niri configuration. An app's own F8, F9 or F7 is taken away while Quick write is on. A long answer card takes Page Up and Page Down, and a card that uses Ctrl+Return takes that. The app gets each of them back when it is restarted. Escape, Return and Tab without a modifier cannot be such shortcuts on niri.
- Claude takes Escape for the time of every dictation, so niri reads its configuration again: twice per dictation, 4 to 6 times for Speak and Type, and four or five times per dictation with Ctrl, Shift or Alt as the key. With such a key, every other press of it, also in Ctrl+C, makes niri read it twice more. If your desktop shell shows a message each time, turn it off there.

## Anthropic's version on GNOME

Since 19.56994.1 Anthropic has a version of its own for GNOME Shell 46 to 50. Anthropic switches it on per account; until then its section is missing in the settings. You can [switch it on early](#switching-anthropics-version-on-early).

While **Dictate anywhere** is on, Claude installs and enables a GNOME Shell extension, **Claude Dictation** (`dictation+local@claude.com`, in `~/.local/share/gnome-shell/extensions/`). GNOME reads a new extension only at login, so the settings can ask you to log out and in once. The extension listens for the hold keys (right Ctrl, right Shift, right Alt), presses the paste keys and reads the clipboard for Claude.

In tests on GNOME 48 and 50.1 it needed one new login after the first start and then worked without any dialog: dictation into GTK apps, the cards with Enter, Tab and Escape, and Escape to cancel. GNOME 46, 47 and 49 are not tested by this package. Problems with it are Anthropic's to fix.

## Switching Anthropic's version on early

On GNOME 46 to 50 and on KDE Plasma, where Anthropic's version is the one in use or the one you chose, you can use Anthropic's own version before Anthropic has switched it on for your account. This is off by default.

1. Open **Settings -> Desktop app**. Click the rainbow **Extra** button, beside a **Quick write** heading below the first section, or beside Anthropic's own section where it is there.
2. Turn on **Use Anthropic's Quick write on Wayland now** and click **Restart Claude**. Without a restart Claude picks it up by itself, about once an hour.
3. Anthropic's Quick write section is there now. Turn on **Dictate anywhere**. On GNOME, log out and in once.

What to know before:

- It is Anthropic's code, and Anthropic has not released it for everybody yet.
- On GNOME it needs GNOME Shell 46 to 50. While **Dictate anywhere** is on, Claude installs the extension described above. If it is already on in this profile, for example from an X11, sway or KDE session, that happens as soon as the switch applies, without a further step. Turning the switch off stops Quick write but leaves the extension installed: `gnome-extensions uninstall dictation+local@claude.com` removes it.
- Your account must have Quick write itself. The switch does not change that, nor a setting of your organization.

Off means that Anthropic decides, as without the switch. Once Anthropic has it on for your account, the switch is gone (the [choice of the version](#choosing-the-version) stays), unless you have switched it on or off here. If you had switched it on, turning it off then only removes the switch: Quick write stays on.

The switch is saved per profile, for every desktop you use that profile on: switched on under GNOME, it also counts in a KDE Plasma session where Anthropic's version is used. It is stored in `claude-desktop-extra.json` in the profile directory (`~/.config/Claude`, or `~/.config/Claude-<name>` for a [profile](profiles.md)), as `"3834698282": true` under `growthbookOverrides`. That is the same entry as this flag under **Settings -> Extra -> Anthropic**, so both places always show the same. A value in `claude-desktop-extra.jsonc` wins over it: the switch is then locked, and that file is never changed. If you had forced the flag off under **Anthropic**, the panel says so, and turning the switch on replaces that.

## How it works per desktop

This and the following sections are about this package's version. Umbriel, Wayfire and niri work like Hyprland in this table; on niri the key bindings and the window rule are in the file that your configuration includes.

| | sway | Hyprland | KDE Plasma | GNOME |
|---|---|---|---|---|
| Hold keys | temporary sway key bindings | temporary Hyprland key bindings | KDE passes Ctrl, Shift and Alt to X11 apps; Claude only listens. A function key or a combination is a KDE shortcut | shortcuts that you confirm in GNOME's window |
| Typing the text | clipboard plus Ctrl+V | clipboard plus Ctrl+V | clipboard plus Ctrl+V, after one consent in KDE | clipboard plus Ctrl+V, after one consent in GNOME |
| Listening bar | placed by window rules, does not take focus | placed by window rules, does not take focus | placed by a small KWin script, does not take focus | a small X11 window of its own process, does not take focus |
| Cards | take Enter, Tab and Escape from the app under them | the same | the same | have the keyboard while they ask something |
| Field check | accessibility interface | accessibility interface | accessibility interface | accessibility interface |

Your own key bindings and settings files are not edited, and a key you already bound in your sway or Hyprland configuration is left to you. The keys you hold still reach the app under them: Right Ctrl + C still copies. Exceptions: a function key, a combination on KDE Plasma, any key on GNOME, and the key pressed on its own on [Umbriel and Wayfire](#umbriel-and-wayfire) do not reach your apps. The bindings and window rules exist only while Quick write runs, apart from the leftovers listed under the limits.

`Escape` cancels a running Quick write (on GNOME only an open card, see [there](#quick-write-on-gnome)). If another app owns `Escape`, or you want a key that drops the text at every stage, set your own: [Cancel Quick write](custom-shortcuts.md#cancel-quick-write).

After a dictation is pasted, your previous clipboard content is restored.

Muting other sound while you dictate (a setting in the same Quick write section, on by default) works as on X11: Anthropic's audio part mutes the sound output through PulseAudio, or PipeWire's PulseAudio service, while the microphone is open.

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

On GNOME, KDE Plasma, sway, Hyprland, Umbriel, Wayfire and niri, a small rainbow **Extra** button sits beside the heading of the Quick write settings. It is not there on X11. Click it to open a panel with:

- who provides Quick write, and the [choice](#choosing-the-version) where there is one,
- the [switch for Anthropic's version](#switching-anthropics-version-on-early), where that one is in use and Anthropic has not switched it on for your account,
- what differs on your desktop,
- problems, such as a key that could not be set,
- setup steps, with a command to copy where one exists, **Check again**, and a **Run** button where Claude can do the step for you after you confirm,
- **Change the Quick write keys**, which opens [their page](#your-own-keys), and for each key of your own a button that goes back to the key in the menu, on niri to F8, F9 or F7 (not on GNOME).

A dot on the button means a step is open, a key was refused, or Quick write is off. A rainbow star beside a key dropdown marks a menu that your own key replaces (on niri also F8, F9 or F7), or a key that does not work here; its tooltip names the key in use. Escape or a second click closes the panel.

## Setup steps

Most setups need none. These can appear; the ones for sway are in [Quick write on sway](#quick-write-on-sway).

| Desktop | Step | Run button |
|---------|------|-----------|
| KDE | let KDE pass Ctrl, Shift and Alt to X11 apps (System Settings calls this "Legacy X11 App Support") | yes |
| KDE | allow the keyboard control KDE asks for | yes |
| KDE | install XWayland and log in again | no |
| Wayfire | turn on the plugins Quick write needs | no |
| Umbriel | fix the warnings about window rules in your configuration | no |
| niri | add Claude's include line to your niri configuration | no |
| GNOME | add the Quick write keys, when the dialog was closed without adding them | yes |
| GNOME | choose other keys, when a key cannot be used | yes |
| GNOME | allow the keyboard control GNOME asks for | yes |
| GNOME | install XWayland and log in again | no |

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
- Anthropic's "tap twice to keep dictating" is not offered with this package's version: the helpers report held keys, not taps.

More limits: [niri](#quick-write-on-niri), [sway](#quick-write-on-sway), [GNOME](#quick-write-on-gnome), [Umbriel and Wayfire](#umbriel-and-wayfire), and those of [your own keys](#your-own-keys).

**Hyprland**

- Close your app launcher before you dictate, or the text can go into the launcher. Only fuzzel, rofi, wofi, walker and anyrun are noticed.
- While a card with buttons is open, the whole bar window takes clicks.
- With a Lua configuration, Hyprland clears its list of configuration errors when Quick write changes its keys. The errors come back on reload.
- After Claude is closed, the window rules of the card stay, switched off, until Hyprland reloads its configuration. On Hyprland 0.56 with a Lua configuration so does the binding of a function key.

**KDE Plasma**

- The bar is not visible above a fullscreen window.
- With KDE's default setting, typing a letter cancels the hold with Right Ctrl, but not with Right Shift, and with Right Alt only if that key is not AltGr. Claude does not change this to "all keys", because that would show every keystroke to every X11 app.
- If KDE is set to pass no keys to X11 apps, only a function key or a combination can be the hold key ([Your own keys](#your-own-keys)). See also the setup steps.
- If the screen locks while you hold Ctrl, Shift or Alt as the Quick write key, the first hold after unlocking does nothing.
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
- Claude notices a locked screen only with swaylock, gtklock, waylock or hyprlock. With another locker, let go of the key before you lock.
- After Claude is closed, a few inactive key bindings and the window rules of the card stay until sway reloads its configuration. They do nothing else.

## Turning the Wayland support off

Start Claude with `CDB_QUICK_WRITE_WAYLAND=0`. Then only Anthropic's own version is left, as in the official build: on GNOME 46 to 50 and KDE Plasma when Anthropic has switched it on for your account or you [switched it on early](#switching-anthropics-version-on-early), and none on the other Wayland desktops. See [Environment variables](environment-variables.md).

On KDE Plasma 6.6 or newer and on GNOME 48 to 50 this is the same as [choosing Anthropic's version](#choosing-the-version), but for one start of Claude and with the choice locked. On GNOME, log out and in once after setting it. On KDE, see the note on Plasma's on-screen keyboard in that section.

## Troubleshooting

1. Run `claude-desktop --diagnose` and read the **Quick write** section. For **Microphone unavailable**, see [that entry](troubleshooting.md#quick-write-says-microphone-unavailable).
2. If the panel says that the helper failed, turn **Dictate anywhere** off and on again. If it says that the keys cannot be set right now, Claude tries again when you open the settings, or at once with **Check again**.
3. If a Quick write key does nothing, look at its row under **Settings -> Extra -> Custom Shortcuts**: it says when another shortcut has the key. On GNOME another shortcut can have it without a message; pick a different key.
4. Look for `[quick-write]` lines in `claude-patches.log`, in `~/.config/Claude/logs/`. With a named profile or a third-party deployment the folder is `Claude-<name>` or `Claude-3p`.
5. If the text is copied instead of typed, check [Copies instead of typing](#copies-instead-of-typing). Restart the target app, so that it notices the accessibility switch.
