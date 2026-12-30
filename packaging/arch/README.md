# Arch package

- `PKGBUILD.template` - template of the `claude-desktop-extra` PKGBUILD.
- `claude-desktop-extra.install` - the pacman install hook.
- `com.anthropic.Claude.desktop` - the desktop entry of the Arch package.

`scripts/generate-pkgbuild.sh` generates the PKGBUILD for each release. It is published to the AUR and as a release asset.

## Dependencies

`depends` is grounded in `objdump -p | grep NEEDED` of every ELF the package ships (the bundled Electron's main binary, `chrome_crashpad_handler`, the bundled virtiofsd, node-pty's `pty.node`) plus the official `.deb`'s control Depends. `scripts/check-arch-depends.sh <package>` enforces the linked part in CI and locally: the package that owns each linked library must be named in `depends` itself, not only reachable through another package.

- `libcap-ng` and `libseccomp`: linked by the bundled virtiofsd the official `.deb` ships at `resources/virtiofsd` (the package ships it at the same upstream position).
- `libpulse`: Anthropic's audio module opens `libpulse-simple.so.0` and `libpulse.so.0` at run time (Quick write dictation). They are not in NEEDED and upstream declares no package for them.
- `libsecret`: dlopened by Chromium's os_crypt for keyring credential storage. It is not in NEEDED but it is required; upstream declares `libsecret-1-0`.
- `libnotify`, `libdrm`, `xdg-utils`, `xdg-desktop-portal`: mirror upstream Depends.
- `systemd-libs` (libudev), `libgcc` (libgcc_s, linked by Electron, virtiofsd and two Computer Use bridges) and `libstdc++` (for `pty.node`) are linked but missing from most third-party Electron PKGBUILDs.

## Optional dependencies

Cowork's VM dependencies (QEMU, UEFI firmware, virtiofsd) mirror the official `.deb`'s Recommends. They stay optdepends, close to upstream, so that Chat/Code-only installs do not pull in about 400 MB of QEMU.

The firmware package is arch-specific: `edk2-ovmf` on x86_64, `edk2-aarch64` on aarch64. `qemu-system-x86` and `qemu-system-aarch64` ship the matching emulator. `qemu-base` has no emulator binary and is x86_64-only. `/dev/kvm` access still needs the user in the `kvm` group.

`pipewire-pulse` (`pulseaudio` works too) is the sound service Quick write dictation records through; `libpulse` in `depends` is only the client library.

## Layout

The release tarball ships the official Claude Desktop tree verbatim under `claude-desktop/`: the Electron runtime (binary, `chrome-sandbox`, `.so` files, paks, Chromium locales, snapshots) and `resources/` with the patched `app.asar`, `app.asar.unpacked` and the upstream app resources (`ion-dist.asar`, virtiofsd, `cowork-linux-helper`; locale JSONs are inside `app.asar`). The differences: the Electron entry point is already renamed to `claude`, `app.asar` is the patched build, and the Computer Use bridges are added. Beside the tree, the tarball has `launcher/`, `icons/`, `copyright` and the desktop entry. There is no separate Electron source.

Electron auto-loads the exe-adjacent `resources/app.asar` (`OnlyLoadAppFromAsar` fuse), so `resources/` needs no remapping.

The install directory is `/usr/lib/claude-desktop`, not `/usr/lib/$pkgname`: it matches the `.deb` and `.rpm` layout, so the launcher and the AppArmor profile are identical across all packaging formats.

`chrome-sandbox` needs SUID for Chromium's sandbox. The install hook re-asserts root ownership and mode 4755.

`resources/cdb-release.json` is the release stamp for the in-app update check: the release tag the package was built from (`v<pkgver>`, or `v<pkgver>-<_upstreamrel>` for a re-release) and the package format, which picks the README install section the "Update available" button opens.

`copyright` is the upstream license notice from the official `.deb`, installed as the package's license file.

## Desktop entry

The file name is `com.anthropic.Claude.desktop` to match the window's app_id `com.anthropic.Claude`. Chromium reads the app's `desktopName` from `app.asar`'s `package.json` and strips `.desktop`. On native Wayland there is no WM_CLASS, so KWin and GNOME match by app_id; if the file's basename differs from the app_id, the dock icon is generic and Alt+Tab shows a duplicate (issue #148). `StartupWMClass=com.anthropic.Claude` covers X11 and XWayland. The content mirrors the official `.deb`.

## Files copied out of resources/

Upstream's postinst copies these out of `resources/` at configure time; the Arch package ships the same bytes as package files.

- GNOME Shell search provider (`.ini` and D-Bus `.service`). The `.service` Exec runs `/usr/bin/gjs` on `searchProvider.js` under `/usr/lib/claude-desktop`, which is this package's prefix too.
- Shared MIME types (`.mcpb`/`.dxt` extensions, `.skill`). shared-mime-info's `30-update-mime-database` hook (pulled in by gtk3) rebuilds the database on install, upgrade and removal.

## Device access helpers

TPM access (cloud Cowork / Dispatch Computer Use) and KVM access (local Cowork VM) are opt-in. The rules, the `vhost_vsock` modules-load file and their root helpers stay disabled inside `resources/linux-udev/`. `cdb-cowork-access` runs the TPM and KVM helpers together for the **Set up** button, so that one password covers both. The helpers' polkit actions are package files, so `pkexec` shows this package's prompts. The install hook does not touch them. File modes come from the tarball.

## Where the checks run

`scripts/build-patched-tarball.sh` checks the upstream files the package installs out of `resources/` and the search provider's Exec line, installs the `linux-udev` files with their modes, and validates the desktop entry. `package()` checks only the version form for the release stamp; a missing source file makes `install` fail.
