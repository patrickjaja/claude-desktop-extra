{ lib
, stdenv            # only for stdenv.cc.cc's libstdc++, which node-pty's binding links
, stdenvNoCC
, fetchurl
, electron
, libsecret          # dlopened by Chromium's os_crypt for keyring credential storage
, pipewire           # DT_NEEDED of @ant/claude-native's binding (RPATH in postFixup)
, libpulseaudio      # libpulse-simple + libpulse, dlopened by the same binding (Quick write)
, patchelf           # RPATH tripwire below
, makeWrapper
, makeDesktopItem
, copyDesktopItems
, imagemagick ? null    # Computer Use screenshot crop via convert - spectacle tier only (KDE Plasma before 6.6)
# Computer Use and Quick write are first-party: the bundled STATIC bridges
# (x11-bridge for X11/XWayland, wlroots-bridge for Sway/Hyprland/Niri/Umbriel)
# run as-is; the two glibc-DYNAMIC ones (kwin-portal-bridge for KDE 6.6+,
# gnome-portal-bridge for GNOME Wayland) get the store's loader and an RPATH in
# postFixup. The next five are libraries kwin-portal-bridge only dlopens.
, wayland            # libwayland-client, libwayland-egl
, libxkbcommon
, libGL              # libEGL (libglvnd; the driver comes from /run/opengl-driver)
, vulkan-loader      # libvulkan (same)
, libx11             # wgpu's EGL fallback without a Wayland display
, ydotool ? null        # input on exotic Wayland compositors ONLY (non-wlroots/GNOME/KDE; requires ydotoold daemon)
, spectacle ? null      # screenshot fallback (KDE Plasma before 6.6)
# Optional: your own build of gnome-portal-bridge
# (github.com/patrickjaja/gnome-bridge); sets GNOME_PORTAL_BRIDGE_BIN so the app
# uses it instead of the bundled one.
, gnome-portal-bridge ? null
, glib ? null              # gsettings (flat mouse acceleration)
# Host tools the app and launcher exec by name. Suffixed onto PATH, so a
# user's own copy wins: python3 (--install-gnome-hotkey, --1p/--3p),
# xdg-utils (xdg-open for links and the CU executor).
, python3
, xdg-utils
# GNOME Shell search provider: its D-Bus service runs searchProvider.js under
# gjs. Set to null to skip installing the provider.
, gjs ? null
# Claude Code CLI - required for Cowork, Dispatch, and Code integration
, claude-code ? null    # auto-resolved by callPackage if in nixpkgs
# Cowork agent workspace VM (also requires /dev/kvm + kvm group membership).
# The app's capability probe needs THREE tools (issue #177):
#   - qemu-system-<arch>                    -> qemu (CLAUDE_QEMU_PATH + --prefix PATH)
#   - OVMF UEFI CODE+VARS firmware          -> OVMF (CLAUDE_OVMF_CODE_PATH)
#   - a system virtiofsd                    -> virtiofsd (CLAUDE_VIRTIOFSD_PATH)
# The bundled resources/virtiofsd does NOT count: the probe only uses the
# bundled copy on Ubuntu 22.x (os-release gate), and NixOS can't exec it anyway
# (foreign ld-linux interpreter). The probe looks for QEMU at CLAUDE_QEMU_PATH,
# then /usr/bin/qemu-system-<arch> (upstream's only candidate since 4.29.0,
# never present on NixOS), then on PATH; the PATH step is our patch's fallback,
# so the wrapper sets CLAUDE_QEMU_PATH and keeps the PATH prefix for anything
# else that runs qemu by name. The CLAUDE_* env vars are honored by our
# fix_cowork_firmware_paths_linux patch from release 1.18286.0 on
# (CLAUDE_QEMU_PATH from 4.29.0); on older
# pinned tarballs they are ignored and the workarounds are: add `pkgs.virtiofsd`
# to `environment.systemPackages` (the probe checks the resulting
# /run/current-system/sw/bin/virtiofsd, PR #178) and expose OVMF at a probed
# /usr/share path via systemd.tmpfiles / an activation-script symlink.
, qemu ? null           # provides qemu-system-<arch> for the Cowork VM
, virtiofsd ? null      # system virtiofsd (bundled one is Ubuntu-22-only)
, OVMF ? null           # UEFI firmware; OVMF.fd output must ship CODE+VARS pair
, socat ? null          # Claude Code shell sandbox (with bubblewrap); faster Quick Entry toggle
# Claude Code shell sandbox (organization sandbox policy). bwrap from the store
# is not setuid, so it relies on unprivileged user namespaces (NixOS default).
, bubblewrap ? null
, nodejs ? null         # third-party MCP servers
# Extra PATH entries for binaries not packaged in Nix (e.g. npm global, nvm)
, extraSessionPaths ? []
}:

let
  # Updated automatically by CI (build-and-release.yml) on each release.
  version = "20.10192.1"; # pkgver: always the upstream Claude Desktop version
  pkgrel = "4"; # Arch-style release counter: bumped on re-releases of the same upstream version, reset to 1 on version bumps
  hash = "sha256-QXanQ9XkUC8x40JHCUn7oefPW83OERZw+mWpdcGVRHY=";
  # Every release publishes under its own tag (v<version> for pkgrel 1,
  # v<version>-<pkgrel> for re-releases) and its assets are never overwritten
  # afterwards, so this URL is immutable and a pinned flake.lock keeps fetching
  # byte-identical content forever (issue #214).
  # The shape check also guards the release stamp written in installPhase.
  releaseTag =
    assert lib.assertMsg (builtins.match "[0-9]+\\.[0-9]+\\.[0-9]+" version != null)
      "claude-desktop-extra: version '${version}' is not X.Y.Z";
    assert lib.assertMsg (builtins.match "[1-9][0-9]*" pkgrel != null)
      "claude-desktop-extra: pkgrel '${pkgrel}' is not a positive integer";
    if pkgrel == "1" then "v${version}" else "v${version}-${pkgrel}";
  # The release tarball ships the official Claude Desktop tree verbatim under
  # claude-desktop/ (Electron runtime + our patched resources/app.asar + CU
  # bridges), extracted from Anthropic's Linux .deb. On NixOS, however, that
  # glibc-linked Electron binary won't run without autoPatchelf + a runtime
  # closure, so we keep using the nixpkgs `electron` derivation (idiomatic,
  # sandbox-correct) and DISCARD the tarball's bundled Electron runtime. We
  # consume only the tarball's claude-desktop/resources/ (our patched app.asar +
  # upstream app resources + bridges) and merge it into the nixpkgs electron dist
  # so Electron finds the exe-adjacent resources/app.asar (OnlyLoadAppFromAsar
  # fuse). `electron` must have the same major as the Electron upstream bundles
  # (the tarball's claude-desktop/version); postUnpack below fails the build
  # otherwise. flake.nix pins it; override `electron` at the call site if your
  # nixpkgs differs.
in
stdenvNoCC.mkDerivation {
  pname = "claude-desktop-extra";
  inherit version;

  src = fetchurl {
    url = "https://github.com/patrickjaja/claude-desktop-extra/releases/download/${releaseTag}/claude-desktop-${version}-${pkgrel}-linux.tar.gz";
    inherit hash;
  };

  sourceRoot = ".";

  # Electron major check. Upstream code calls Electron APIs of the major it
  # bundles unconditionally and swallows a failure, so a nixpkgs electron one
  # major behind starts fine and then silently breaks: on Electron 44.5.1,
  # protocol.registerSource is missing and no bundled claude-ui:// page (Quick
  # Entry, About, find-in-page) ever loads (#392). Fail the build on a major
  # mismatch. A minor/patch lag only warns. An unreadable version file fails:
  # an unknown version must never pass.
  postUnpack = ''
    vfile="$sourceRoot/claude-desktop/version"
    if [ ! -s "$vfile" ]; then
      echo "ERROR: $vfile is missing or empty; cannot check which Electron upstream bundles." >&2
      exit 1
    fi
    bundled=$(head -n1 "$vfile" | tr -d '[:space:]')
    want=$(printf '%s' "$bundled" | cut -d. -f1)
    case "$want" in
      ""|*[!0-9]*)
        echo "ERROR: $vfile holds '$bundled', not an Electron version." >&2
        exit 1
        ;;
    esac
    have="${lib.versions.major electron.version}"
    if [ "$want" != "$have" ]; then
      echo "ERROR: Electron major mismatch: upstream bundles Electron $bundled, but this package uses nixpkgs electron ${electron.version}." >&2
      echo "Upstream calls Electron $want APIs unconditionally (#392), so the app would start but parts of it would silently not load." >&2
      echo "Fix: set electron = pkgs.electron_$want in flake.nix and run 'nix flake update nixpkgs' in the same commit." >&2
      exit 1
    fi
    if [ "$bundled" != "${electron.version}" ]; then
      echo "warning: nixpkgs electron ${electron.version} is not upstream's bundled Electron $bundled (same major $want); continuing."
    fi
    echo "Electron major check: OK (nixpkgs electron ${electron.version}, upstream bundles $bundled)"
  '';

  # patchelf comes from the Linux stdenv anyway; declared explicitly because the
  # tripwire below pipes it into grep, so a missing binary would surface as
  # grep's exit status - i.e. the tripwire firing with the wrong explanation.
  nativeBuildInputs = [ makeWrapper copyDesktopItems patchelf ];

  # Keep the RPATH nixpkgs' electron deliberately baked into its binary. Chromium
  # dlopens several libraries instead of linking them, so they never appear in
  # DT_NEEDED: libsecret (os_crypt keyring), libnotify, pipewire, libpulseaudio,
  # speechd. nixpkgs covers them with `patchelf --add-rpath` (source-built
  # electron) / `--set-rpath` (electron-bin), and that RPATH rides along when we
  # copy the dist below. But stdenv's patchelf fixup hook then runs
  # `patchelf --shrink-rpath`, which drops exactly the entries no DT_NEEDED
  # library lives in - i.e. all five - so they leave the binary's RUNPATH and
  # dlopen can no longer find them. With the source-built electron that also
  # drops their store references and the libs leave the closure outright (the
  # reporter measured zero libsecret references); with electron-bin the closure
  # keeps them via the retained ${electron}/libexec/electron entry, but the
  # RUNPATH is just as gone. Either way safeStorage.isEncryptionAvailable() was
  # false forever and sign-in never persisted across restarts (issue #206).
  # The same shrink would break kwin-portal-bridge: most of the RPATH postFixup
  # gives it is for dlopen-only libraries. Nothing else here needs shrinking.
  dontPatchELF = true;

  # Tripwire. dontPatchELF only helps while nixpkgs' electron actually ships the
  # dlopen-only libs in its RPATH. If that ever stops, libsecret becomes
  # unreachable again and sign-in silently stops persisting - and libnotify,
  # pipewire, libpulseaudio and speechd have no LD_LIBRARY_PATH backstop at all.
  # Fail the build instead of shipping that. patchelf is on PATH from the Linux
  # stdenv even here (dontPatchELF disables its fixup hook, not the tool).
  # It reports success explicitly: a silent pass is indistinguishable from the
  # check never running (a renamed attribute would be ignored, not an error), and
  # this is exactly the assertion whose absence caused #206 to go unnoticed.
  #
  # node-pty. The .deb's prebuilt pty.node links libstdc++ (DT_NEEDED), but
  # nothing in a running Claude Desktop provides it: Chromium/Electron carries
  # its own static libc++ and links no libstdc++ at all, so the dynamic loader
  # has no already-loaded copy to satisfy the binding with and no RPATH to find
  # one by. Every other packaging format gets it from the system library path;
  # on Nix there is none. dlopen failed, node-pty reported it as the
  # misleading "Cannot find module './prebuilds/linux-x64/pty.node'", the
  # pty-host utility process died before its first spawn ack, and every
  # built-in terminal tab showed "Failed to spawn shell". Give the binding its
  # own RPATH rather than adding libstdc++ to the wrapper's LD_LIBRARY_PATH,
  # which the app hands down to every shell, MCP server and Claude Code it
  # spawns. The asar header flags the file as unpacked, so Electron loads it
  # from app.asar.unpacked directly and the changed size is not checked.
  postFixup = ''
    patched=0
    for pty in $out/lib/claude-desktop/resources/app.asar.unpacked/node_modules/node-pty/prebuilds/linux-*/pty.node; do
      [ -f "$pty" ] || continue
      chmod u+w "$pty"
      patchelf --add-rpath ${lib.makeLibraryPath [ (lib.getLib stdenv.cc.cc) ]} "$pty"
      patched=$((patched + 1))
    done
    if [ "$patched" -eq 0 ]; then
      echo "ERROR: no node-pty binding under app.asar.unpacked; the .deb layout moved." >&2
      exit 1
    fi
    echo "node-pty libstdc++ RPATH: OK ($patched binding(s))"

    # @ant/claude-native links libpipewire-0.3.so.0 (DT_NEEDED). The app refuses
    # safe-fs containment when this binding fails to load, so give it an RPATH
    # the same way as pty.node above. It also dlopens libpulse-simple.so.0 (the
    # Quick write microphone) and libpulse.so.0; a dlopen searches the RPATH of
    # the object that calls it, not the Electron binary's, so both must be found
    # from here (#416).
    native=0
    for node in $out/lib/claude-desktop/resources/app.asar.unpacked/node_modules/@ant/claude-native/claude-native-binding.node; do
      [ -f "$node" ] || continue
      chmod u+w "$node"
      patchelf --add-rpath ${lib.makeLibraryPath [ pipewire libpulseaudio ]} "$node"
      # Tripwire for the linked and the dlopened names: read the RPATH back
      # from the file.
      rpath=$(patchelf --print-rpath "$node")
      for lib in libpipewire-0.3.so.0 libpulse-simple.so.0 libpulse.so.0; do
        found=
        for dir in $(printf '%s' "$rpath" | tr ':' ' '); do
          if [ -e "$dir/$lib" ]; then found=1; fi
        done
        if [ -z "$found" ]; then
          echo "ERROR: $lib is in no directory of the claude-native binding's RPATH: $rpath" >&2
          echo "The binding links libpipewire and dlopens libpulse for Quick write's microphone (#416)." >&2
          exit 1
        fi
      done
      native=$((native + 1))
    done
    if [ "$native" -eq 0 ]; then
      echo "ERROR: no claude-native binding under app.asar.unpacked; the .deb layout moved." >&2
      exit 1
    fi
    echo "claude-native libpipewire + libpulse RPATH: OK ($native binding(s))"

    # Two bundled executables ask for the FHS loader (/lib64/ld-linux-x86-64.so.2,
    # /lib/ld-linux-aarch64.so.1), which NixOS does not have, so they would not
    # start at all. Give them the store's loader, glibc and libgcc_s:
    #   - chrome-native-host: the Claude in Chrome native-messaging host; the app
    #     points the browser's NativeMessagingHosts manifest at it (libc, libm,
    #     libgcc_s). Required: its absence means the .deb layout moved.
    #   - disclaimer (new in 2.31226.0): when the file exists, the app starts user
    #     stdio MCP servers, Claude Code sessions and the Android emulator through
    #     it (`disclaimer --pgroup -- <cmd>`) with no fallback if it cannot run
    #     (libc only). Absent from older tarballs, so its absence is not an error.
    for name in chrome-native-host disclaimer; do
      bin=$out/lib/claude-desktop/resources/$name
      if [ ! -f "$bin" ]; then
        if [ "$name" = disclaimer ]; then
          echo "disclaimer: not in this release, nothing to patch"
          continue
        fi
        echo "ERROR: resources/$name is missing; the .deb layout moved." >&2
        exit 1
      fi
      chmod u+w "$bin"
      patchelf --set-interpreter ${stdenv.cc.bintools.dynamicLinker} \
        --set-rpath ${lib.makeLibraryPath [ stdenv.cc.libc (lib.getLib stdenv.cc.cc) ]} "$bin"
      echo "$name interpreter: OK"
    done

    # The two dynamic Computer Use / Quick write bridges ask for the FHS loader
    # too. Both link libpipewire, libgcc_s and glibc. kwin-portal-bridge also
    # dlopens, when a subcommand needs them, and so without a trace in DT_NEEDED:
    #   - libwayland-client: every Wayland connection it makes (clipboard, overlay)
    #   - libxkbcommon, libwayland-egl, libEGL, libvulkan, libX11: its iced/wgpu
    #     windows
    # gnome-portal-bridge dlopens nothing (its Wayland and X11 clients are pure
    # Rust). `--version` is the app's own check before it selects a bridge;
    # scripts/ci-nix-launch-smoke.sh also resolves the dlopened names.
    for name in kwin-portal-bridge gnome-portal-bridge; do
      bin=$out/lib/claude-desktop/resources/$name
      if [ ! -f "$bin" ]; then
        echo "ERROR: resources/$name is missing from the release tarball." >&2
        exit 1
      fi
      rpath=${lib.makeLibraryPath [ pipewire stdenv.cc.libc (lib.getLib stdenv.cc.cc) ]}
      if [ "$name" = kwin-portal-bridge ]; then
        rpath=$rpath:${lib.makeLibraryPath [ wayland libxkbcommon libGL vulkan-loader libx11 ]}
      fi
      chmod u+w "$bin"
      patchelf --set-interpreter ${stdenv.cc.bintools.dynamicLinker} --set-rpath "$rpath" "$bin"
      if ! "$bin" --version; then
        echo "ERROR: $name does not start with the store's loader and libraries." >&2
        exit 1
      fi
      echo "$name interpreter + RPATH: OK"
    done

    if ! patchelf --print-rpath $out/lib/claude-desktop/claude | grep -q libsecret; then
      echo "ERROR: libsecret is not in the claude binary's RPATH." >&2
      echo "nixpkgs' electron no longer ships Chromium's dlopen-only libraries there;" >&2
      echo "re-audit packaging/nix/package.nix against issue #206. LD_LIBRARY_PATH below" >&2
      echo "still covers libsecret, but the other four dlopened libs do not have that." >&2
      exit 1
    fi
    echo "libsecret RPATH tripwire: OK (dlopen-only libs survived fixup)"
  '';

  # "name" becomes the .desktop filename. It is "com.anthropic.Claude" so the
  # installed file is com.anthropic.Claude.desktop, matching the app's *live*
  # app_id - Chromium's GetXdgAppId() reads the app's desktopName
  # ("com.anthropic.Claude.desktop" in
  # app.asar package.json), strips ".desktop", and ignores the binary basename
  # / --class / argv[0]. We now ride upstream's official "com.anthropic.Claude"
  # app identity, so the .desktop filename and startupWMClass match it (we no
  # longer pin our own "claude-desktop" identity). On native Wayland there is no
  # WM_CLASS, so KWin/GNOME match the window to its .desktop by app_id; if the
  # basename doesn't equal the app_id the dock icon is generic and Alt+Tab shows
  # a duplicate (issue #148). startupWMClass=com.anthropic.Claude fixes the
  # X11/XWayland path. The claude-desktop binary rename below is kept only as a
  # cosmetic argv[0] / scope hint; it does NOT set WM_CLASS. Content mirrors the
  # official Claude Desktop .deb.
  desktopItems = [
    (makeDesktopItem {
      name = "com.anthropic.Claude";
      desktopName = "Claude";
      genericName = "AI Assistant";
      comment = "Desktop application for Claude.ai";
      keywords = [ "AI" "Chat" "Assistant" "Claude" "Code" "LLM" ];
      exec = "claude-desktop %U";
      icon = "claude-desktop";
      categories = [ "Utility" "Development" ];
      mimeTypes = [ "x-scheme-handler/claude" "application/vnd.anthropic.mcpb" "application/vnd.anthropic.skill" ];
      startupNotify = true;
      startupWMClass = "com.anthropic.Claude";
      terminal = false;
      # second-instance just focuses mainWindow; suppress GNOME's "New Window" item
      singleMainWindow = true;
      actions = {
        NewChat = {
          name = "New chat";
          exec = "claude-desktop claude://claude.ai/new";
        };
        NewCode = {
          name = "New Claude Code session";
          exec = "claude-desktop claude://code/new";
        };
      };
    })
  ];

  installPhase = ''
    runHook preInstall

    # Materialise the nixpkgs Electron dist into $out/lib/claude-desktop/ with the
    # binary renamed to "claude" (cosmetic argv[0] / systemd-scope hint only; the
    # Wayland app_id / X11 WM_CLASS comes from the app's desktopName
    # "com.anthropic.Claude", not this basename - see startupWMClass above). The
    # tarball's own bundled Electron runtime is DISCARDED on NixOS (foreign
    # glibc); we use nixpkgs electron instead.
    mkdir -p $out/lib/claude-desktop
    cp -rL ${electron}/libexec/electron/. $out/lib/claude-desktop/
    # Store-copied files keep their read-only modes; make the tree writable so
    # the resources/ swap below (and the rename) can modify it.
    chmod -R u+w $out/lib/claude-desktop
    mv $out/lib/claude-desktop/electron $out/lib/claude-desktop/claude
    chmod +x $out/lib/claude-desktop/claude

    # Replace the electron dist's default resources/ (only default_app.asar) with
    # the tarball's claude-desktop/resources/ (our patched app.asar +
    # app.asar.unpacked + upstream app resources + CU bridges). Electron then
    # auto-loads the exe-adjacent resources/app.asar (OnlyLoadAppFromAsar fuse).
    # The rest of the tarball's claude-desktop/ tree (bundled Electron runtime) is
    # NOT used on Nix.
    rm -rf $out/lib/claude-desktop/resources
    cp -r claude-desktop/resources $out/lib/claude-desktop/resources

    # Opt-in TPM access (cloud Cowork / Dispatch Computer Use): the udev rule and
    # its root helper stay in the tree, disabled. On NixOS the module option
    # programs.claude-desktop-extra.tpmAccess.enable (flake.nix) installs the
    # rule instead; on other distros `sudo <this dir>/cdb-tpm-access enable`
    # links it from the store (fixupPhase's patchShebangs points the helper at
    # the store's sh). The polkit action is dropped: its exec.path names the
    # /usr/lib install, and polkit on a non-NixOS host does not read the store.
    # Guarded: release tarballs before this change do not ship linux-udev/.
    # Opt-in KVM access (local Cowork VM) follows the same shape: the rule, the
    # vhost_vsock modules-load file and cdb-kvm-access stay in the tree,
    # disabled; programs.claude-desktop-extra.kvmAccess.enable is the NixOS
    # path. Each KVM file is guarded on its own: older release tarballs ship
    # linux-udev/ without them. cdb-cowork-access runs the two helpers in one
    # go and is guarded the same way.
    udev=$out/lib/claude-desktop/resources/linux-udev
    if [ -d $udev ]; then
      rm -f $udev/io.github.patrickjaja.claude-desktop-extra.tpm-access.policy
      rm -f $udev/io.github.patrickjaja.claude-desktop-extra.kvm-access.policy
      rm -f $udev/io.github.patrickjaja.claude-desktop-extra.cowork-access.policy
      chmod 755 $udev $udev/cdb-tpm-access
      chmod 644 $udev/70-claude-desktop-extra-tpm.rules
      for f in cdb-kvm-access cdb-cowork-access; do
        if [ -f $udev/$f ]; then chmod 755 $udev/$f; fi
      done
      for f in 70-claude-desktop-extra-kvm.rules claude-desktop-extra-vsock.conf; do
        if [ -f $udev/$f ]; then chmod 644 $udev/$f; fi
      done
    fi

    # Release stamp for the in-app update check: the release tag (releaseTag,
    # the same tag src is fetched from) and the package format, which picks the
    # README install section the "Update available" button opens. Exe-adjacent
    # resources/, next to app.asar (process.resourcesPath).
    printf '{"tag":"%s","format":"nix"}\n' '${releaseTag}' \
      > $out/lib/claude-desktop/resources/cdb-release.json
    chmod 644 $out/lib/claude-desktop/resources/cdb-release.json

    # Install launcher script (handles --toggle, --install-gnome-hotkey, --diagnose
    # and all Wayland/X11 detection, GPU fallback, etc.)
    #
    # libsecret is also declared explicitly on LD_LIBRARY_PATH: dontPatchELF above
    # already keeps it reachable via the binary's RPATH, but this makes the
    # requirement visible the way every other packaging format states it
    # (PKGBUILD 'libsecret', deb libsecret-1-0, rpm Requires: libsecret) and keeps
    # credential storage working even if a future nixpkgs electron stops shipping
    # it in the RPATH. Suffixed, so it can never shadow a library for the app's
    # children (MCP servers, claude-code, qemu).
    #
    # CHROME_DEVEL_SANDBOX: nixpkgs' Electron has trapped in its sandbox-helper
    # lookup (SIGILL, no message) when it is unset, before the user-namespace
    # sandbox is tried. nixpkgs' bin/electron wrapper sets it; we exec the raw
    # binary, so we set it too. The store file is not SUID and is never used as a helper (userns
    # sandbox is chosen first); any value, even empty, avoids the trap.
    mkdir -p $out/bin
    cp launcher/claude-desktop $out/lib/claude-desktop/launcher.sh
    chmod +x $out/lib/claude-desktop/launcher.sh
    makeWrapper $out/lib/claude-desktop/launcher.sh $out/bin/claude-desktop \
      --suffix LD_LIBRARY_PATH : ${lib.makeLibraryPath [ libsecret ]} \
      --set-default CHROME_DEVEL_SANDBOX "$out/lib/claude-desktop/chrome-sandbox" \
      --set CLAUDE_ELECTRON "$out/lib/claude-desktop/claude" \
      --set CLAUDE_LAUNCHER "claude-desktop" \
      --set ELECTRON_OZONE_PLATFORM_HINT "auto" \
      --set ELECTRON_FORCE_IS_PACKAGED "true" \
      --set ELECTRON_USE_SYSTEM_TITLE_BAR "1" \
      ${lib.optionalString (imagemagick != null) "--prefix PATH : ${imagemagick}/bin"} \
      ${lib.optionalString (socat != null) "--prefix PATH : ${socat}/bin"} \
      ${lib.optionalString (bubblewrap != null) "--prefix PATH : ${bubblewrap}/bin"} \
      ${lib.optionalString (ydotool != null) "--prefix PATH : ${ydotool}/bin"} \
      ${lib.optionalString (spectacle != null) "--prefix PATH : ${spectacle}/bin"} \
      ${lib.optionalString (gnome-portal-bridge != null) "--set-default GNOME_PORTAL_BRIDGE_BIN ${gnome-portal-bridge}/bin/gnome-portal-bridge"} \
      ${lib.optionalString (glib != null) "--prefix PATH : ${glib}/bin"} \
      ${lib.optionalString (nodejs != null) "--prefix PATH : ${nodejs}/bin"} \
      ${lib.optionalString (qemu != null) "--prefix PATH : ${qemu}/bin"} \
      ${lib.optionalString (qemu != null) "--set-default CLAUDE_QEMU_PATH ${qemu}/bin/${if stdenvNoCC.hostPlatform.isAarch64 then "qemu-system-aarch64" else "qemu-system-x86_64"}"} \
      --suffix PATH : ${lib.makeBinPath [ python3 xdg-utils ]} \
      ${lib.optionalString (virtiofsd != null) "--set-default CLAUDE_VIRTIOFSD_PATH ${virtiofsd}/bin/virtiofsd"} \
      ${lib.optionalString (OVMF != null) "--set-default CLAUDE_OVMF_CODE_PATH ${OVMF.fd}/FV/${if stdenvNoCC.hostPlatform.isAarch64 then "AAVMF_CODE.fd" else "OVMF_CODE.fd"}"} \
      ${lib.optionalString (claude-code != null && extraSessionPaths == []) "--prefix PATH : ${claude-code}/bin"} \
      ${lib.concatMapStringsSep " \\\n      " (p:
        let path = if builtins.isString p then p else "${p}/bin";
        in "--prefix PATH : ${path}"
      ) extraSessionPaths}

    # Install every icon size the tarball carries
    if [ -d icons/hicolor ]; then
      mkdir -p $out/share/icons
      cp -a icons/hicolor $out/share/icons/
    fi

    # GNOME Shell search provider: upstream's .ini verbatim, and its D-Bus
    # .service with the FHS gjs and /usr/lib paths swapped for store paths.
    # --replace-fail stops the build if upstream changes the Exec line.
    ${lib.optionalString (gjs != null) ''
      sp=$out/lib/claude-desktop/resources/gnome-search-provider
      install -Dm644 $sp/com.anthropic.Claude.search-provider.ini \
        $out/share/gnome-shell/search-providers/com.anthropic.Claude.search-provider.ini
      install -Dm644 $sp/com.anthropic.Claude.SearchProvider.service \
        $out/share/dbus-1/services/com.anthropic.Claude.SearchProvider.service
      substituteInPlace $out/share/dbus-1/services/com.anthropic.Claude.SearchProvider.service \
        --replace-fail "Exec=/usr/bin/gjs -m /usr/lib/claude-desktop/" "Exec=${gjs}/bin/gjs -m $out/lib/claude-desktop/"
    ''}

    # Shared MIME types (.mcpb/.dxt extensions, .skill). NixOS (xdg.mime)
    # rebuilds the MIME database from share/mime/packages of the system
    # profile, so environment.systemPackages picks it up. Guarded:
    # release tarballs before upstream 2.26454.0 do not ship the file.
    if [ -f $out/lib/claude-desktop/resources/linux-mime/com.anthropic.Claude.xml ]; then
      install -Dm644 $out/lib/claude-desktop/resources/linux-mime/com.anthropic.Claude.xml \
        $out/share/mime/packages/com.anthropic.Claude.xml
    fi

    # Upstream license notice (tarball root, from the official .deb's
    # usr/share/doc). Guarded: pre-2026-07 release tarballs lack it, and the
    # flake may still pin one of those.
    if [ -f copyright ]; then
      install -Dm644 copyright $out/share/licenses/claude-desktop/copyright
    fi

    runHook postInstall
  '';

  meta = with lib; {
    description = "Claude AI Desktop Application for Linux";
    homepage = "https://claude.ai";
    license = licenses.unfree;
    # src is always the x86_64 tarball (x86 bridges, x86 pty.node), so only
    # x86_64 is built for real.
    platforms = [ "x86_64-linux" ];
    maintainers = [ ];
    mainProgram = "claude-desktop";
  };
}
