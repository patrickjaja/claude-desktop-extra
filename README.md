# Claude Desktop for Linux

[![Claude Desktop](https://img.shields.io/endpoint?url=https://patrickjaja.github.io/claude-desktop-extra/badges/version-check.json)](https://claude.ai/download)
[![Build & Release](https://github.com/patrickjaja/claude-desktop-extra/actions/workflows/build-and-release.yml/badge.svg)](https://github.com/patrickjaja/claude-desktop-extra/actions/workflows/build-and-release.yml)
[![Website](https://img.shields.io/badge/Website-Landing_Page-a78bfa?logo=github)](https://patrickjaja.github.io/claude-desktop-extra/)
[![Reddit](https://img.shields.io/badge/Reddit-Discussion-FF4500?logo=reddit&logoColor=white)](https://www.reddit.com/r/ClaudeAI/comments/1r871b0/claude_desktop_on_linux_chat_cowork_code/)
[![Pacman repo](https://img.shields.io/endpoint?url=https://patrickjaja.github.io/claude-desktop-extra/badges/pacman-repo.json)](https://github.com/patrickjaja/claude-desktop-extra#arch-linux--manjaro-pacman-repository)
[![APT repo](https://img.shields.io/endpoint?url=https://patrickjaja.github.io/claude-desktop-extra/badges/apt-repo.json)](https://github.com/patrickjaja/claude-desktop-extra#debian--ubuntu-apt-repository)
[![RPM repo](https://img.shields.io/endpoint?url=https://patrickjaja.github.io/claude-desktop-extra/badges/rpm-repo.json)](https://github.com/patrickjaja/claude-desktop-extra#fedora--rhel-dnf-repository)
[![AppImage](https://img.shields.io/endpoint?url=https://patrickjaja.github.io/claude-desktop-extra/badges/appimage.json)](https://github.com/patrickjaja/claude-desktop-extra#appimage-any-distro)
[![Nix flake](https://img.shields.io/endpoint?url=https://patrickjaja.github.io/claude-desktop-extra/badges/nix.json)](https://github.com/patrickjaja/claude-desktop-extra#nixos--nix)

**Anthropic's official Claude Desktop Linux build, repackaged for Arch, Fedora/RHEL, NixOS and AppImage (plus our own `.deb`), with Linux-only extras on top:** [Computer Use](#computer-use), [Install as app](#install-as-app-artifacts), [custom themes](#custom-themes), [multiple profiles](#multiple-profiles), [Quick Entry](#quick-entry), [Quick write on Wayland](#quick-write), and more under [Settings → Extra](#the-extra-settings).

Everything else - Chat, Cowork, Claude Code, Browser Tools, 3P inference - is Anthropic's own build. New upstream releases reach you automatically through your package manager. On Ubuntu 22.04+ / Debian 12+ you can also install [Anthropic's official `.deb`](https://code.claude.com/docs/en/desktop-linux) directly; this package is the same app with [Linux fixes](docs/patches.md#linux-compatibility) and the extras above.

## Quick install

| Distro | Command |
|--------|---------|
| Arch / Manjaro ([Omarchy](https://omarchy.org), CachyOS, EndeavourOS and other Arch-based distros) | `yay -S claude-desktop-extra` ([AUR](https://aur.archlinux.org/packages/claude-desktop-extra); no AUR helper: [signed pacman repo](#arch-linux--manjaro-pacman-repository)) |
| Debian / Ubuntu | `curl -fsSL https://patrickjaja.github.io/claude-desktop-extra/install.sh \| sudo bash && sudo apt install claude-desktop-extra` |
| Fedora / RHEL | `curl -fsSL https://patrickjaja.github.io/claude-desktop-extra/install-rpm.sh \| sudo bash && sudo dnf install claude-desktop-extra` |
| NixOS / Nix | `nix run github:patrickjaja/claude-desktop-extra` |
| Gentoo (community-maintained) | `emerge --ask app-misc/claude-desktop-extra` from the [hossie overlay](https://github.com/daugustin/gentoo-overlay) ([setup](#gentoo-community-overlay)) |
| Any distro | [AppImage from the latest release](https://github.com/patrickjaja/claude-desktop-extra/releases/latest) |

x86_64 and aarch64 are supported everywhere except Nix and the Gentoo overlay (x86_64 only). **Cowork** has two backends: cloud Cowork needs no KVM (for desktop tools this computer needs a TPM device key), and the optional local Cowork VM needs QEMU/KVM. See [Cowork setup](#cowork-setup-needs-devkvm). Details per distro:

<a name="arch-linux--manjaro-pacman-repository"></a>
<a id="install-pacman"></a>
<details>
<summary><b>Arch Linux / Manjaro / Omarchy and other Arch-based distros (AUR or pacman repository)</b></summary>

```bash
yay -S claude-desktop-extra              # or: paru -S claude-desktop-extra / Manjaro: pamac build claude-desktop-extra
```

Updates arrive with `yay -Syu`. The [PKGBUILD](https://aur.archlinux.org/packages/claude-desktop-extra) is readable on the AUR before you build: it downloads the prebuilt, SHA256-pinned release tarball and repackages it (no compiling). CI updates it on every release; x86_64 and aarch64.

**Without an AUR helper: signed pacman repository.** The same package, prebuilt and GPG-signed, updated by `sudo pacman -Syu`:

```bash
curl -fsSL https://patrickjaja.github.io/claude-desktop-extra/install-pacman.sh | sudo bash   # repo + signing key, once
sudo pacman -Syu claude-desktop-extra
```

**Optional deps** (not installed automatically): QEMU/KVM for the local Cowork VM ([setup](docs/cowork.md)), `bubblewrap` + `socat` (Claude Code shell sandbox), `openssh` (Claude Code SSH sessions over the system ssh client), `nodejs` (system MCP servers), `gjs` (GNOME search provider), `pipewire-pulse` or `pulseaudio` (the sound service for Quick write dictation), `claude-code`.

<details>
<summary>Manual <code>pacman.conf</code> setup (without the install script)</summary>

Append to `/etc/pacman.conf` (aarch64: section `[claude-desktop-extra-aarch64]`, same `Server`):

```ini
[claude-desktop-extra]
SigLevel = Required DatabaseRequired
Server = https://github.com/patrickjaja/claude-desktop-extra/releases/latest/download
```

```bash
curl -fsSL https://patrickjaja.github.io/claude-desktop-extra/gpg-key.asc -o /tmp/claude-desktop-extra.asc
gpg --show-keys --with-fingerprint /tmp/claude-desktop-extra.asc
# Must print: 825A 7D15 D78B ABE4 5646  D5DF 3824 09F5 9790 8867 - stop here if it does not.
sudo pacman-key --init            # needed on fresh keyrings, containers and chroots
sudo pacman-key --add /tmp/claude-desktop-extra.asc
sudo pacman-key --lsign-key 825A7D15D78BABE45646D5DF382409F597908867
sudo pacman -Syu claude-desktop-extra
```

</details>

<details>
<summary>Build with <code>makepkg</code> (no third-party repository)</summary>

```bash
mkdir claude-desktop-extra && cd claude-desktop-extra
base=https://github.com/patrickjaja/claude-desktop-extra/releases/latest/download
curl -fsSL -O "$base/PKGBUILD" -O "$base/claude-desktop-extra.install"
makepkg -si
```

</details>
</details>

<a name="debian--ubuntu-apt-repository"></a>
<a id="install-deb"></a>
<details>
<summary><b>Debian / Ubuntu (APT Repository)</b></summary>

Requires Ubuntu 22.04+ / Debian 12+ (glibc 2.34+).

```bash
curl -fsSL https://patrickjaja.github.io/claude-desktop-extra/install.sh | sudo bash   # repo, once
sudo apt install claude-desktop-extra
```

It replaces Anthropic's own `claude-desktop` package if installed (same files). The local Cowork VM tools come in as `Recommends`; the remaining step is Settings -> Extra -> Cowork (Linux) -> Set up, or the `kvm` group ([Cowork setup](docs/cowork.md)).

Without the repo: `wget https://github.com/patrickjaja/claude-desktop-extra/releases/latest/download/claude-desktop-extra_20.10192.1-3_amd64.deb && sudo dpkg -i claude-desktop-extra_*_amd64.deb`
</details>

<a name="fedora--rhel-dnf-repository"></a>
<a id="install-rpm"></a>
<details>
<summary><b>Fedora / RHEL (DNF Repository)</b></summary>

```bash
curl -fsSL https://patrickjaja.github.io/claude-desktop-extra/install-rpm.sh | sudo bash   # repo, once
sudo dnf install claude-desktop-extra
```

The local Cowork VM tools come in as weak deps; the remaining step is Settings -> Extra -> Cowork (Linux) -> Set up, or the `kvm` group ([Cowork setup](docs/cowork.md)).

Without the repo: `wget https://github.com/patrickjaja/claude-desktop-extra/releases/latest/download/claude-desktop-extra-20.10192.1-3.x86_64.rpm && sudo dnf install ./claude-desktop-extra-*.x86_64.rpm`
</details>

<a name="nixos--nix"></a>
<a id="install-nix"></a>
<details>
<summary><b>NixOS / Nix</b></summary>

Try it with `nix run github:patrickjaja/claude-desktop-extra`, install with `nix profile install github:patrickjaja/claude-desktop-extra`. Flake: add `inputs.claude-desktop.url = "github:patrickjaja/claude-desktop-extra";` and put `inputs.claude-desktop.packages.x86_64-linux.default` in `environment.systemPackages`. Update with `nix flake update`. "Start at login" and profile shortcuts run through the package wrapper, so they survive a garbage collection.

Local Cowork VM tools (`qemu`, `virtiofsd`, OVMF) are baked into the closure (`.override { qemu = null; }` drops them). Host steps: `programs.claude-desktop-extra.kvmAccess.enable = true;` (or `users.users.<you>.extraGroups = [ "kvm" ];`) for the local VM and, outside GNOME, `services.gnome.gnome-keyring.enable = true;` to keep sign-in. Computer Use needs no extra packages, see [Computer Use dependencies](docs/computer-use-dependencies.md#nixos).

A background display for Claude: `programs.claude-desktop-extra.backgroundDisplay = { enable = true; user = "<you>"; };` runs a headless sway as a user service (started at boot), with a browser for Claude in Chrome, a TPM-sealed keyring and optional wayvnc; Computer Use can target it too. See [NixOS background display](docs/nixos-background-display.md).
</details>

<a name="gentoo-community-overlay"></a>
<a id="install-gentoo"></a>
<details>
<summary><b>Gentoo (community-maintained overlay)</b></summary>

The [`app-misc/claude-desktop-extra`](https://github.com/daugustin/gentoo-overlay/tree/master/app-misc/claude-desktop-extra) ebuild lives in the [hossie overlay](https://github.com/daugustin/gentoo-overlay), which is in the official Gentoo overlay list. It repackages this project's release tarball (no compiling). It is maintained by [@daugustin](https://github.com/daugustin), not by this project, so new releases can arrive there a little later; report ebuild problems [in the overlay](https://github.com/daugustin/gentoo-overlay/issues). x86_64 only.

As root:

```bash
emerge --ask --noreplace app-eselect/eselect-repository dev-vcs/git
eselect repository enable hossie
emaint sync -r hossie

# testing keyword and Anthropic's license
mkdir -p /etc/portage/package.accept_keywords /etc/portage/package.license
echo "app-misc/claude-desktop-extra ~amd64" >> /etc/portage/package.accept_keywords/claude-desktop-extra
echo "app-misc/claude-desktop-extra Anthropic-TOS" >> /etc/portage/package.license/claude-desktop-extra

emerge --ask app-misc/claude-desktop-extra
```

Updates arrive with your regular `emerge --sync` and world update. The `cowork` USE flag (off by default) pulls in QEMU and virtiofsd for the local Cowork VM; the remaining step is Settings -> Extra -> Cowork (Linux) -> Set up, or the `kvm` group ([Cowork setup](docs/cowork.md)).
</details>

<a name="appimage-any-distro"></a>
<a id="install-appimage"></a>
<details>
<summary><b>AppImage (Any Distro)</b></summary>

Works on standard and immutable distros (Bazzite, Silverblue/Kinoite, SteamOS, Universal Blue). The `claude://` handler for sign-in registers itself on first launch.

```bash
wget https://github.com/patrickjaja/claude-desktop-extra/releases/latest/download/Claude_Desktop-20.10192.1-3-x86_64.AppImage
chmod +x Claude_Desktop-*-x86_64.AppImage && ./Claude_Desktop-*-x86_64.AppImage
```

Delta updates: `appimageupdatetool Claude_Desktop-*.AppImage`. Works with AppImageLauncher and Gear Lever. Needs the host's PipeWire client library (`libpipewire-0.3.so.0`, present on every desktop with PipeWire). [Quick write](docs/quick-write.md#what-the-microphone-needs) dictation also needs the host's PulseAudio client library (`libpulse-simple.so.0`) and pipewire-pulse or PulseAudio. For the local Cowork VM, install QEMU + UEFI firmware + virtiofsd from your distro ([Cowork setup](docs/cowork.md)); for the Claude Code shell sandbox, `bubblewrap` and `socat`. First launch also registers `.mcpb`/`.dxt` extensions and `.skill` files for your user.
</details>

<a name="from-source"></a>
<details>
<summary><b>From Source</b></summary>

Clone the repo and run `./scripts/build-local.sh --install`. No automatic updates; pull and rebuild.
</details>

<a name="arm64--aarch64-raspberry-pi-5-nvidia-dgx-spark-jetson-etc"></a>
<details>
<summary><b>ARM64 / aarch64 (Raspberry Pi 5, NVIDIA DGX Spark, Jetson, etc.)</b></summary>

`.deb`, `.rpm`, pacman and AppImage packages exist for arm64; the repos pick the right architecture. Install as above. Cowork on ARM boards: [notes](docs/cowork.md#distro-and-hardware-notes).
</details>

<a name="migrating-from-claude-desktop-bin"></a>
<details>
<summary><b>Migrating from claude-desktop-bin</b></summary>

The package replaces itself on the next regular upgrade, and your config is migrated on first launch. Only an old `[claude-desktop-bin]` section in `/etc/pacman.conf` needs replacing with the [Arch stanza above](#arch-linux--manjaro-pacman-repository).
</details>

<a name="cowork-setup-needs-devkvm"></a>
<details>
<summary><b>Cowork setup</b> - cloud Cowork needs no KVM; the local Cowork VM needs /dev/kvm</summary>

Cowork has two backends:

- **Cloud Cowork** (claude.ai accounts only) runs in Anthropic's cloud and needs no KVM. Files and commands on this computer run in its local Cowork VM; Computer Use (screen and input) additionally needs a keyed device: Settings -> Extra -> Cowork (Linux) -> **Set up** (one administrator prompt).
- **Local Cowork VM** (optional with a claude.ai account, the only Cowork in third-party inference mode) runs on the official native VM backend bundled in the package. The host needs QEMU + UEFI firmware + virtiofsd and access to `/dev/kvm` and `/dev/vhost-vsock`: Settings -> Extra -> Cowork (Linux) -> **Set up** (no relogin; restart the app so it probes again), or join the `kvm` group once (`sudo usermod -aG kvm "$USER"`, then log out and in). NixOS: `programs.claude-desktop-extra.kvmAccess.enable = true;`.

Per-distro commands and troubleshooting: [docs/cowork.md](docs/cowork.md).
</details>

<a name="verifying-the-repository-signing-key"></a>
<details>
<summary><b>Verifying the repository signing key</b> (APT, DNF and pacman)</summary>

```
Key:         Claude Desktop Linux (claude-desktop-bin repo signing key) <patrickjajaa@gmail.com>
Type:        RSA 4096
Fingerprint: 825A 7D15 D78B ABE4 5646  D5DF 3824 09F5 9790 8867
```

Check it with `curl -fsSL https://patrickjaja.github.io/claude-desktop-extra/gpg-key.asc | gpg --show-keys --with-fingerprint`.
</details>

## The "Extra" Settings

Settings → **Extra** holds everything this project adds, no config file or `sudo` needed:

- **[Themes](docs/themes.md)** - pick one of 141 palettes and 50 animated SVG backdrops (or your own), applied live across Chat, Cowork and Code.
- **[Community](docs/patches.md#community-features)** - opt-in switches such as Files quick open, custom models, [read replies aloud](docs/auto-read-aloud.md), [chat export](docs/chat-export.md), [instruction presets](docs/instruction-presets.md) and Escape stops Computer Use (see [Computer Use](docs/cu-escape-abort.md)).
- **[Cowork (Linux)](docs/cowork.md)** - the state of cloud Cowork and the local Cowork VM on this computer, with TPM and KVM access.
- **[Computer Use](docs/computer-use.md)** - its status on this desktop and its switches.
- **[Models](docs/custom-models.md)** - providers and models for the Code tab's model picker.
- **[Anthropic](docs/feature-flags.md)** - every upstream feature flag as a switch.
- **[Deployment](docs/third-party-inference.md#route-a-the-in-app-deployment-panel)** - the 1P/3P switch and the full third-party inference config.

Every page has the same layout: a search box, sections, one sentence per setting with the rest under **Details**, and a footer that opens the files the page saves to (**Saved by this page**, **Your own overrides**).

### Reset the Extra settings

- **Reset this page** returns that page's settings to their defaults, also values you wrote by hand into `claude-desktop-extra.jsonc` (your comments stay). **Reset all Extra settings** does it for every page.
- A system dialog lists what goes before anything is written. The old files are copied to `extra-backups/<date_time>/` in the settings folder (`~/.config/Claude` for the default profile; the five newest are kept).
- Kept: API keys and model providers, the Jira site, email, token and saved queries, your instruction presets, your own themes, the TPM and KVM system rules, screen-sharing permissions and the third-party (3P) deployment files.
- Cowork (Linux) stores no settings and Deployment edits Claude's own files, so neither has a page reset.
- If the window cannot be used, run [`claude-desktop --reset-extra`](docs/command-line.md#resetting-the-extra-settings).

![The Extra section in Claude's Settings](docs/extra/extra-settings.png)

<details>
<summary><b>The other Extra pages</b></summary>

| Themes | Models |
|---|---|
| ![Settings → Extra → Themes](docs/extra/themes.png) | ![Settings → Extra → Models](docs/extra/models.png) |
| **Anthropic** | **Deployment** |
| ![Settings → Extra → Anthropic](docs/extra/anthropic-features.png) | ![Settings → Extra → Deployment](docs/extra/deployment.png) |
</details>

<details>
<summary><b>Demo: Extra features walkthrough</b></summary>

![Extra features walkthrough demo](docs/extra/extra-features-demo.gif)

</details>

### The Code tab as an IDE

One Community switch makes the Code tab work more like VS Code:

- **Files quick open** - <kbd>Ctrl</kbd>+<kbd>P</kbd> finds a file and opens it in the Files panel; `path:42` jumps to a line, and words match in any order (`user service` finds `user-service.spec.ts`).

Off by default; turn it on in Settings → Extra → Community. Details: [docs/code-tab.md](docs/code-tab.md).

![Ctrl+P quick open over the Files panel](docs/code-tab/quick-open-and-panel-tabs.png)

## Computer Use

Claude sees your screen, clicks, types and scrolls in your apps, on for every account and every session type. Anthropic's own Linux Computer Use is a staged rollout that needs a RemoteDesktop portal (GNOME 46+, current Plasma) and skips wlroots. Our four bundled bridges close that gap: X11, XWayland, Sway / Hyprland / Niri / Umbriel, GNOME Wayland (PipeWire >= 1.0.5) and KDE Plasma 6.6+, with nothing to install. On other Wayland compositors that offer the wlroots protocols (measured on labwc and Owlbox) a switch, off by default, uses the same wlroots bridge: [details](docs/computer-use.md#wlroots-bridge-on-other-wayland-compositors).

What you get on top of plain clicking:

- **You see what Claude does.** A glow frames the screen while Claude works, and Anthropic's drawn cursor glides to each click target before the real pointer follows. Both stay out of Claude's own screenshots. On X11, Sway, Hyprland, Niri, Umbriel, KDE Plasma and GNOME.
- **Claude works on its own screen.** Point it at a second display you start yourself (Xvfb, Xephyr or a headless sway) and keep your mouse, keyboard and desktop: [background display](docs/computer-use.md#computer-use-on-a-background-display-experimental) (experimental).
- **Controls by name, not by pixel.** Claude reads an app's buttons and fields through the accessibility bus and presses them directly, which is more precise and costs fewer tokens than screenshots: [read app controls](docs/computer-use.md#read-app-controls-through-accessibility-experimental) (experimental).
- **You stay in charge.** Claude asks which apps it may control, screenshots show only the approved ones where the desktop can filter them, and Escape stops it at once ([Escape stops Computer Use](docs/cu-escape-abort.md), opt-in).
- **Close to upstream.** New Computer Use features in Anthropic's build are carried over to the Linux backends as they appear.

Computer Use has its own page: Settings → Extra → **Computer Use** shows whether it works here and holds the switches. Cloud Cowork and Dispatch reach it only with TPM access for the device key (one click under Settings → Extra → **Cowork (Linux)**): [details](docs/computer-use.md#computer-use-in-cloud-cowork-and-dispatch). Full guide: [docs/computer-use.md](docs/computer-use.md), per-session matrix: [dependencies](docs/computer-use-dependencies.md).

## Install as app (Artifacts)

Turn interactive artifacts into standalone desktop apps via **[Install as app (Beta)](https://claude.com/resources/articles/install-as-app)**. Anthropic currently ships this feature on **macOS and Windows only**; `claude-desktop-extra` brings full Linux compatibility today out of the box (always-on Linux patches, no flags to flip).

- **All three permission tiers** work: **Default** (isolated app), **App Permissions** (files/notifications/clipboard/shortcuts), and **Full Computer Access**.
- **Native XDG integration:** writes a `.desktop` launcher under `~/.local/share/applications/` and `256×256` / `512×512` PNG icons under `~/.local/share/icons/hicolor/`, so your desktop launcher finds and starts installed artifact apps directly (`claude-desktop --artifact-app=<id>`).
- **Clean Wayland & X11 window grouping:** sets per-window `CHROME_DESKTOP` / `StartupWMClass` so compositors and panels group installed apps under their own entry and icon, while keeping `com.anthropic.Claude` portal identity intact; per-profile isolation (`CLAUDE_PROFILE`), **Show in File Manager**, icon updates, badge counts and **Uninstall** are all wired cleanly to Linux.

| Artifact menu | Confirmation dialog | Desktop launcher |
|---|---|---|
| ![Install as app menu option on an artifact](docs/artifact-apps/install-as-app-menu.png) | ![Install artifact as an app confirmation dialog](docs/artifact-apps/install-as-app-dialog.png) | ![Installed artifact app in desktop application launcher](docs/artifact-apps/install-as-app-launcher.png) |

## Custom Themes

141 dual light/dark palettes and 50 live animated SVG backdrops with frosted-glass panels across **Chat, Cowork and Code** - including a minimal **Linux** distro section (`cachyos`, `arch-linux`, `ubuntu`, `linux-mint`, `fedora`, `debian`, `nixos`, `opensuse`, `pop-os`, `manjaro`, `endeavouros`, `kali-linux`, `gentoo`, `zorin-os`, `linux-from-scratch`), **Gaming** (the **GTA I-VI** series, `mario`, `ark-hangar`, `zelda`, `final-fantasy`, `warcraft`, `dragonball`, `playstation`, `gameboy`), 21 **Scenes** (20 from Anthropic's [Claude Code interface mod examples](https://code.claude.com/docs/en/plugins/mods/interface#put-a-backdrop-behind-the-conversation), no plugin needed, plus `neon-rain`) and 84 community palettes. Press <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd> (or open Settings → Extra → Themes) to switch themes and backdrops live, or combine them with **Transparent window**. Theme files reload live for [matugen](https://github.com/InioX/matugen), pywal and wallust. PRs with your own light/dark palettes, animated SVG backdrops and custom SVG spinners are very welcome! Guide: [docs/themes.md](docs/themes.md), gallery: [themes/PALETTES.md](themes/PALETTES.md).

| GTA I (1997 top-down chase) | GTA VI (Vice City sunset) | Winter / Snow Pines |
|---|---|---|
| ![GTA I theme with live animated police-and-taxi chase](docs/extra/themes-gta-i.gif) | ![GTA VI theme with live animated backdrop](docs/extra/themes-gta-vi.gif) | ![Winter Snow Pines animated backdrop](docs/extra/themes-winter.gif) |

## Multiple Profiles

Run several instances side by side, each with its own account and fully isolated state: `claude-desktop --create-profile=work`, then launch `claude-desktop-work`. Details: [docs/profiles.md](docs/profiles.md).

## Quick Entry

Global hotkey popup (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>Space</kbd>) on the monitor under your cursor. Works as installed on KDE; on other desktops bind `claude-desktop --toggle` to a key. Not using it? Clear the shortcut in Settings -> Desktop app, and GNOME stops asking for it at launch. Per-desktop setup: [docs/quick-entry.md](docs/quick-entry.md).

## Quick write

Hold a key in any app, speak, and Claude types the text at your cursor. Anthropic offers it on X11, and on GNOME and KDE Plasma under Wayland only to accounts it has switched it on for. This package adds a Wayland version of its own with all three modes (Dictate, Speak, Type), and where both versions run you choose between them:

| Session | Who provides Quick write |
|---------|--------------------------|
| X11 | Anthropic |
| Wayland: KDE Plasma 6.6+ | **your choice**: this package (default) or Anthropic |
| Wayland: GNOME 48 to 50 | **your choice**: Anthropic (default) or this package |
| Wayland: GNOME 51+ | this package |
| Wayland: sway, Hyprland, Umbriel, Wayfire, niri 26.12+ | this package |
| Wayland: GNOME 46 and 47, KDE Plasma below 6.6 | Anthropic |
| Wayland: COSMIC, others | nobody |

Anthropic's version on Wayland runs when Anthropic has switched it on for your account, or you [switch it on early](docs/quick-write.md#switching-anthropics-version-on-early).

**Turn it on** in Settings → Desktop app → Quick write. **Choose the version** behind the small rainbow **Extra** button beside that section, then restart Claude ([how](docs/quick-write.md#choosing-the-version)). The same panel shows what differs on your desktop, any key that could not be set, and the setup steps still open on this machine, with the command to copy, a **Run** button where Claude can do the step for you, and **Check again**.

### What differs between the two versions

| Desktop | Anthropic's version | This package's version |
|---------|---------------------|------------------------|
| KDE Plasma 6.6+ | With Plasma's on-screen keyboard (`plasma-keyboard`, the default on Fedora) on, many dictations are cancelled or only copied. With it off (System Settings → Keyboard → Virtual Keyboard → None, then a new login) it typed in KDE and GTK apps in a test | Types in KDE and GTK apps. It turns accessibility support on while Quick write runs and restores your setting afterwards. Plasma asks once for keyboard control |
| GNOME 48 to 50 | Right Ctrl, Right Shift and Right Alt, through a GNOME Shell extension it installs, which needs one new login. Escape cancels while you speak | Hold keys F8, F9 and F7, or your own. GNOME asks once for the keys and once for keyboard control, and shows its orange sharing symbol for some seconds when a text is inserted. Escape does not cancel while you speak: set a key for [Cancel Quick write](docs/custom-shortcuts.md#cancel-quick-write) |

The results for Anthropic's version are from tests of v19.56994.1 on Plasma 6.7 and GNOME 48. What this package's version was tested on: [Where it works](docs/quick-write.md#where-it-works).

**Other keys:** with this package's version you can set the keys you hold under Settings → Extra → [Custom Shortcuts](docs/custom-shortcuts.md#quick-write-keys). On Umbriel and Wayfire apps do not see a Quick write key pressed on its own while Quick write is on, so if you need the key there, pick another one for every mode that uses it (Right Ctrl: Dictate and Speak).

When another app has taken Escape, give **Cancel Quick write** a key of your own on the same page. `claude-desktop --diagnose` has a Quick write section. Setup and limits: [docs/quick-write.md](docs/quick-write.md).

## Third-Party / Enterprise Inference

Run on Bedrock, Vertex AI, Azure AI Foundry or any Anthropic-compatible gateway, without a claude.ai login. Configure it in Settings → Extra → Deployment, or fleet-wide via `/etc/claude-desktop/managed-settings.json`. Linux guide: [docs/third-party-inference.md](docs/third-party-inference.md).

**Non-Anthropic models through your gateway:** upstream silently drops gateway model IDs that do not look Anthropic (DeepSeek, Qwen, GLM, Kimi, gpt-oss, ...) from the model list and falls back to the default model. Turn on Settings → Extra → Community → **Allow non-Anthropic models** (opt-in, 3P mode, restart) to keep them in the model list, the picker and running sessions; HIPAA and admin model allowlists still apply. Recipes for single gateways: [docs/cookbook/](docs/cookbook/). A local server such as Ollama works as the gateway too, which puts a local model into Chat, Cowork and Code: [docs/cookbook/ollama.md](docs/cookbook/ollama.md#chat-cowork-and-code-on-ollama-3p-mode).

## Custom Models

Use models from other providers (DeepSeek, Kimi, GLM, MiniMax, Qwen, OpenRouter, a gateway, Anthropic's API on your API credit, or a local model server such as Ollama) in the Code tab's model picker, next to Anthropic's. Sessions on them use your own key (a local server needs none); everything else stays on your subscription. Off by default: add a provider in Settings → Extra → Models and turn it on. Local Code sessions only: Chat and Cowork stay on Claude's models (to run those on your own models, see [Third-Party / Enterprise Inference](#third-party--enterprise-inference)). A Code session has either custom models or Remote Control: turning Remote Control on in a session on a Claude model restarts it without custom models. Details: [docs/custom-models.md](docs/custom-models.md); local models: [docs/cookbook/ollama.md](docs/cookbook/ollama.md).

## Feature Flag Overrides (advanced)

Override Anthropic's server-side feature flags in `~/.config/Claude/claude-desktop-extra.jsonc`, or flip them in Settings → Extra → Anthropic. Details: [docs/feature-flags.md](docs/feature-flags.md).

## Patches

We patch the official `app.asar` at repackage time: [`patches/community/`](docs/patches.md#community-features) (31 patches, opt-in features), [`patches/core/`](docs/patches.md#core-infrastructure) (13, infrastructure) and [`patches/linux/`](docs/patches.md#linux-compatibility) (41, Linux fixes). A patch that stops matching fails the build, and a patch is removed once upstream ships the behavior. Catalog: [docs/patches.md](docs/patches.md).

## Command-line flags

`claude-desktop --help` lists them (`--profile=NAME`, `--toggle`, `--diagnose`, `--1p` / `--3p`, ...). Reference: [docs/command-line.md](docs/command-line.md). Environment variables (e.g. `CLAUDE_DISABLE_GPU=1` or `CLAUDE_GPU_BACKEND=angle-gl` for a white screen or GPU crash): [docs/environment-variables.md](docs/environment-variables.md). Chromium/Electron switches that should apply to every launch go in [`~/.config/claude-desktop-flags.conf`](docs/environment-variables.md#persistent-electron-flags).

## Troubleshooting

<a name="debugging"></a><a name="known-limitations"></a>
Logs are in `~/.config/Claude/logs/` (3P mode: `~/.config/Claude-3p/logs/`, named profiles: `~/.config/Claude-<profile>/logs/`). Common problems and known limitations: [docs/troubleshooting.md](docs/troubleshooting.md).

**Reporting a bug:** attach the output of these two commands to your issue. Linux setups differ a lot, and this is what makes a report diagnosable:

```bash
claude-desktop --diagnose > diagnose.txt
cp ~/.config/Claude/logs/claude-patches.log .   # 3P mode: ~/.config/Claude-3p/logs/claude-patches.log
```

## Development

```bash
git clone https://github.com/patrickjaja/claude-desktop-extra.git && cd claude-desktop-extra
./scripts/build-local.sh
```

To add a feature, write one patch following [Adding your own feature](docs/patches.md#adding-your-own-feature), then open a PR. [AGENTS.md](AGENTS.md) has the project rules; the bundled [skills](.claude/skills/) are optional helpers for Claude Code.

## See Also

- [claude-desktop-extra for Windows](https://github.com/stratosjl/claude-desktop-extra/releases/latest) - portable Windows 11 build with profiles, themes, custom models and Settings → Extra. Download the `.zip`, unzip and run `Install.cmd`. Thanks to maintainer [@stratosjl](https://github.com/stratosjl) for supporting it.
- [claude-web-theme](https://github.com/mollymillions2035/claude-web-theme) - a Chrome extension that themes claude.ai in the browser. It imports Claude Desktop Extra theme files (`.jsonc`), including animated backdrops embedded as SVG. A Chrome Web Store release is planned; until then, build it and load it unpacked. Thanks to [@mollymillions2035](https://github.com/mollymillions2035) for building it.
- [chatgpt-desktop-extra](https://github.com/BrentJMaxwell/chatgpt-desktop-extra) - the same idea for OpenAI's ChatGPT/Codex desktop on Arch Linux: animated themes, colour palettes and a searchable Codex model picker. Thanks to [@BrentJMaxwell](https://github.com/BrentJMaxwell) for building it.
- [tweakcc](https://github.com/Piebald-AI/tweakcc) - a CLI tool for customizing Claude Code (system prompts, themes, UI). Same patching-JS-to-make-it-yours energy. Thanks to the Piebald team.
- [Claude-QoL](https://github.com/lugia19/Claude-QoL) - a browser extension that adds quality-of-life features to claude.ai in the browser.
- [agent-skills](https://github.com/addyosmani/agent-skills) - production-grade engineering skills for AI coding agents; the maintainer uses them to spec, plan and build changes here.

## Legal Notice

> This is an **unofficial community project** for educational and research purposes. Claude Desktop is proprietary software owned by **Anthropic PBC**. This repository contains only build scripts and patches - not the Claude Desktop application itself; the upstream binary is downloaded directly from Anthropic during the build. This project is not affiliated with, endorsed by, or sponsored by Anthropic. "Claude" is a trademark of Anthropic PBC.

---

<p align="center"><sub>Built with ❤️ for the Linux community</sub></p>
