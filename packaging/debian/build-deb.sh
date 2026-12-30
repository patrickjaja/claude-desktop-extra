#!/bin/bash
#
# Build a Debian package from the pre-patched Claude Desktop tarball.
#
# The tarball (produced by scripts/build-patched-tarball.sh from the official
# Linux .deb) ships the official Claude Desktop tree VERBATIM under
# claude-desktop/ (Electron runtime + resources/app.asar already patched + our CU
# bridges under resources/), plus launcher/, icons/, and copyright. We assemble
# our own .deb around it; we do NOT download or verify a separate Electron zip.
#
# Usage: ./build-deb.sh [--arch amd64|arm64] <tarball_path> <output_dir> [pkgrel]
#
# Requirements: dpkg-deb, tar, fakeroot (recommended)
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log_info() { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }

# Parse optional --arch flag (default: amd64)
DEB_ARCH="amd64"
if [ "${1:-}" = "--arch" ]; then
    DEB_ARCH="$2"
    shift 2
fi

case "$DEB_ARCH" in
    amd64|arm64) ;;
    *)
        log_error "Unsupported architecture: $DEB_ARCH (supported: amd64, arm64)"
        exit 1
        ;;
esac

# Cowork runs its agent workspace in a lightweight KVM VM, which needs QEMU +
# UEFI firmware + virtiofsd on the host. These mirror the official Claude
# Desktop .deb's own Recommends (soft, so apt pulls them by default but they
# never block install on minimal/headless/KVM-less hosts). The official .deb is
# amd64 (qemu-system-x86, ovmf, virtiofsd); on arm64 the QEMU + firmware names
# differ (qemu-system-arm ships qemu-system-aarch64; qemu-efi-aarch64 is the
# AAVMF firmware). /dev/kvm access still needs the user in the "kvm" group.
case "$DEB_ARCH" in
    amd64) COWORK_RECOMMENDS="qemu-system-x86, ovmf, virtiofsd" ;;
    arm64) COWORK_RECOMMENDS="qemu-system-arm, qemu-efi-aarch64, virtiofsd" ;;
esac

# Parse positional arguments
TARBALL_PATH="${1:-}"
OUTPUT_DIR="${2:-}"
PKGREL="${3:-1}"

if [ -z "$TARBALL_PATH" ] || [ -z "$OUTPUT_DIR" ]; then
    echo "Usage: $0 [--arch amd64|arm64] <tarball_path> <output_dir> [pkgrel]"
    echo ""
    echo "Arguments:"
    echo "  --arch        Target architecture (default: amd64, also: arm64)"
    echo "  tarball_path  Path to claude-desktop-VERSION[-PKGREL]-linux[-aarch64].tar.gz"
    echo "  output_dir    Directory to write .deb package"
    echo "  pkgrel        Package release number (default: 1)"
    echo ""
    echo "Output:"
    echo "  <output_dir>/claude-desktop-extra_<version>-<pkgrel>_<arch>.deb"
    echo "  <output_dir>/claude-desktop-bin_<version>-<pkgrel>_all.deb (transitional)"
    exit 1
fi

if [ ! -f "$TARBALL_PATH" ]; then
    log_error "Tarball not found: $TARBALL_PATH"
    exit 1
fi

# Extract version from tarball filename (handles both -linux.tar.gz and -linux-aarch64.tar.gz)
VERSION=$(basename "$TARBALL_PATH" | sed -E 's/claude-desktop-([0-9]+\.[0-9]+\.[0-9]+)(-[0-9]+)?-linux(-aarch64)?\.tar\.gz/\1/')
DEB_VERSION="${VERSION}-${PKGREL}"
log_info "Building Debian package for version: $DEB_VERSION (arch: $DEB_ARCH)"

# Release tag for the stamp below: v<version>, or v<version>-<pkgrel> for a
# re-release (the tag scheme of our GitHub releases).
if [[ ! $VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+$ || ! $PKGREL =~ ^[1-9][0-9]*$ ]]; then
    log_error "version '$VERSION' / pkgrel '$PKGREL' not in X.Y.Z / N form (tarball name: $(basename "$TARBALL_PATH"))"
    exit 1
fi
RELEASE_TAG="v${VERSION}"
[ "$PKGREL" = 1 ] || RELEASE_TAG="v${VERSION}-${PKGREL}"

# Create work directory
WORK_DIR=$(mktemp -d)
DEB_ROOT="$WORK_DIR/claude-desktop-extra_${DEB_VERSION}_${DEB_ARCH}"

cleanup() { rm -rf "$WORK_DIR"; }
trap cleanup EXIT

# Extract tarball
log_info "Extracting Claude Desktop tarball..."
mkdir -p "$WORK_DIR/tarball"
tar -xzf "$TARBALL_PATH" -C "$WORK_DIR/tarball"

# Create directory structure
log_info "Creating package structure..."
mkdir -p "$DEB_ROOT/DEBIAN"
mkdir -p "$DEB_ROOT/usr/lib/claude-desktop"
mkdir -p "$DEB_ROOT/usr/bin"
mkdir -p "$DEB_ROOT/usr/share/applications"
mkdir -p "$DEB_ROOT/usr/share/icons"

# Install the official Claude Desktop tree VERBATIM (from the tarball's
# claude-desktop/ dir): the Electron runtime, resources/app.asar (our patched
# build) + app.asar.unpacked + upstream app resources + our CU bridges. The tree
# is verbatim except the entrypoint is ALREADY renamed to "claude", app.asar is
# our patched build, and the bridges are added. Electron auto-loads the
# exe-adjacent resources/app.asar (OnlyLoadAppFromAsar fuse), so no resources/
# remapping and no binary rename are needed here.
log_info "Installing Claude Desktop tree..."
cp -r "$WORK_DIR/tarball/claude-desktop/"* "$DEB_ROOT/usr/lib/claude-desktop/"

# Set SUID permission on chrome-sandbox (required by Chromium's sandbox)
if [ -f "$DEB_ROOT/usr/lib/claude-desktop/chrome-sandbox" ]; then
    chmod 4755 "$DEB_ROOT/usr/lib/claude-desktop/chrome-sandbox"
    log_info "Set SUID permission on chrome-sandbox"
fi

# Release stamp for the in-app update check: the release tag and the package
# format, which picks the README install section the "Update available" button
# opens. Exe-adjacent resources/, next to app.asar (process.resourcesPath).
printf '{"tag":"%s","format":"deb"}\n' "$RELEASE_TAG" \
    > "$DEB_ROOT/usr/lib/claude-desktop/resources/cdb-release.json"
chmod 0644 "$DEB_ROOT/usr/lib/claude-desktop/resources/cdb-release.json"
log_info "Wrote release stamp: $RELEASE_TAG (deb)"

# Install launcher (full launcher from tarball with Wayland/X11 detection,
# GPU fallback, SingletonLock cleanup, and logging)
install -m755 "$WORK_DIR/tarball/launcher/claude-desktop" "$DEB_ROOT/usr/bin/claude-desktop"

# Install desktop file.
# Filename is "com.anthropic.Claude.desktop" to ride upstream's app identity
# "com.anthropic.Claude" (Chromium's GetXdgAppId() reads the app's desktopName,
# now "com.anthropic.Claude.desktop", and strips ".desktop"); we no longer pin it.
# On native Wayland there is no WM_CLASS, so KWin/GNOME match by app_id; a mismatched
# basename gives a generic icon + Alt+Tab duplicate (issue #148). StartupWMClass fixes X11.
# Content mirrors the official Claude Desktop .deb.
cat > "$DEB_ROOT/usr/share/applications/com.anthropic.Claude.desktop" << 'EOF'
[Desktop Entry]
Name=Claude
Comment=Desktop application for Claude.ai
GenericName=AI Assistant
Keywords=AI;Chat;Assistant;Code;LLM;
Exec=claude-desktop %U
Icon=claude-desktop
Type=Application
StartupNotify=true
StartupWMClass=com.anthropic.Claude
# second-instance just focuses mainWindow; suppress GNOME's default "New Window" item
SingleMainWindow=true
Categories=Utility;Development;
MimeType=x-scheme-handler/claude;application/vnd.anthropic.mcpb;application/vnd.anthropic.skill;
Actions=NewChat;NewCode;

[Desktop Action NewChat]
Name=New chat
Exec=claude-desktop claude://claude.ai/new

[Desktop Action NewCode]
Name=New Claude Code session
Exec=claude-desktop claude://code/new
EOF

# Install every icon size the tarball carries
if [ -d "$WORK_DIR/tarball/icons/hicolor" ]; then
    cp -a "$WORK_DIR/tarball/icons/hicolor" "$DEB_ROOT/usr/share/icons/"
fi

# GNOME Shell search provider. Upstream's postinst copies these two files out of
# resources/gnome-search-provider/ at configure time; we ship the same bytes as
# package files instead, so dpkg owns them and removes them with the package.
# The .service Exec runs /usr/bin/gjs on resources/gnome-search-provider/
# searchProvider.js under /usr/lib/claude-desktop, which is our prefix too.
SP_SRC="$DEB_ROOT/usr/lib/claude-desktop/resources/gnome-search-provider"
SP_INI="usr/share/gnome-shell/search-providers/com.anthropic.Claude.search-provider.ini"
SP_SERVICE="usr/share/dbus-1/services/com.anthropic.Claude.SearchProvider.service"
for f in com.anthropic.Claude.search-provider.ini com.anthropic.Claude.SearchProvider.service searchProvider.js; do
    if [ ! -f "$SP_SRC/$f" ]; then
        log_error "GNOME search provider file missing from the tree: resources/gnome-search-provider/$f - upstream layout changed; re-audit"
        exit 1
    fi
done
if ! grep -qx 'Exec=/usr/bin/gjs -m /usr/lib/claude-desktop/resources/gnome-search-provider/searchProvider.js' \
        "$SP_SRC/com.anthropic.Claude.SearchProvider.service"; then
    log_error "GNOME search provider .service Exec line changed upstream - re-audit before shipping it"
    exit 1
fi
install -pDm644 "$SP_SRC/com.anthropic.Claude.search-provider.ini" "$DEB_ROOT/$SP_INI"
install -pDm644 "$SP_SRC/com.anthropic.Claude.SearchProvider.service" "$DEB_ROOT/$SP_SERVICE"

# Shared MIME types (.mcpb/.dxt extensions, .skill). Upstream's postinst copies
# resources/linux-mime/com.anthropic.Claude.xml into /usr/share/mime/packages/
# and runs update-mime-database; as a package file, shared-mime-info's dpkg
# trigger on /usr/share/mime/packages rebuilds the database instead.
MIME_SRC="$DEB_ROOT/usr/lib/claude-desktop/resources/linux-mime/com.anthropic.Claude.xml"
if [ ! -f "$MIME_SRC" ]; then
    log_error "MIME types file missing from the tree: resources/linux-mime/com.anthropic.Claude.xml - upstream layout changed; re-audit"
    exit 1
fi
install -pDm644 "$MIME_SRC" "$DEB_ROOT/usr/share/mime/packages/com.anthropic.Claude.xml"

# Opt-in TPM access (cloud Cowork / Dispatch Computer Use) and KVM access (local
# Cowork VM): the rules, the vhost_vsock modules-load file and their root helpers
# stay disabled inside the tree; the helpers' polkit actions are package files so
# pkexec shows our prompts. No maintainer script touches them.
UDEV_DIR="$DEB_ROOT/usr/lib/claude-desktop/resources/linux-udev"
UDEV_POLICY="io.github.patrickjaja.claude-desktop-extra.tpm-access.policy"
UDEV_KVM_POLICY="io.github.patrickjaja.claude-desktop-extra.kvm-access.policy"
UDEV_COWORK_POLICY="io.github.patrickjaja.claude-desktop-extra.cowork-access.policy"
for f in 70-claude-desktop-extra-tpm.rules cdb-tpm-access "$UDEV_POLICY" \
        70-claude-desktop-extra-kvm.rules claude-desktop-extra-vsock.conf cdb-kvm-access "$UDEV_KVM_POLICY" \
        cdb-cowork-access "$UDEV_COWORK_POLICY"; do
    if [ ! -f "$UDEV_DIR/$f" ]; then
        log_error "resources/linux-udev/$f missing from the tarball - rebuild it with scripts/build-patched-tarball.sh"
        exit 1
    fi
done
chmod 0755 "$UDEV_DIR" "$UDEV_DIR/cdb-tpm-access" "$UDEV_DIR/cdb-kvm-access" "$UDEV_DIR/cdb-cowork-access"
chmod 0644 "$UDEV_DIR/70-claude-desktop-extra-tpm.rules" "$UDEV_DIR/$UDEV_POLICY" \
    "$UDEV_DIR/70-claude-desktop-extra-kvm.rules" "$UDEV_DIR/claude-desktop-extra-vsock.conf" "$UDEV_DIR/$UDEV_KVM_POLICY" \
    "$UDEV_DIR/$UDEV_COWORK_POLICY"
install -pDm644 "$UDEV_DIR/$UDEV_POLICY" "$DEB_ROOT/usr/share/polkit-1/actions/$UDEV_POLICY"
install -pDm644 "$UDEV_DIR/$UDEV_KVM_POLICY" "$DEB_ROOT/usr/share/polkit-1/actions/$UDEV_KVM_POLICY"
install -pDm644 "$UDEV_DIR/$UDEV_COWORK_POLICY" "$DEB_ROOT/usr/share/polkit-1/actions/$UDEV_COWORK_POLICY"

# Debian policy: ship a copyright file under usr/share/doc/<pkg>/. The tarball
# carries the upstream notice at its root (extracted from the official .deb by
# build-patched-tarball.sh). Warn-only: pre-2026-07 release tarballs lack it.
if [ -f "$WORK_DIR/tarball/copyright" ]; then
    install -Dm644 "$WORK_DIR/tarball/copyright" \
        "$DEB_ROOT/usr/share/doc/claude-desktop-extra/copyright"
else
    log_warn "tarball has no copyright file (old tarball?) - package ships without usr/share/doc/claude-desktop-extra/copyright"
fi

# Calculate installed size (in KB)
INSTALLED_SIZE=$(du -sk "$DEB_ROOT" | cut -f1)

# Create control file.
# Depends mirror the official Claude Desktop .deb's runtime needs (Electron 44 as of v1.49585.0; its NEEDED set is unchanged since Electron 42).
# - Conflicts + Replaces claude-desktop: Anthropic's own package installs the
#   same /usr/lib/claude-desktop tree; without these dpkg aborts with "trying to
#   overwrite". With them, installing ours removes theirs (and vice versa needs
#   an explicit removal of ours first).
# - gnome-keyring | plasma-workspace: upstream's own keyring alternative (KDE
#   has kwallet via plasma-workspace; the kwalletd5/6 package names do not exist
#   on any supported Debian/Ubuntu).
# - libsecret-tools: secret-tool, which Chrome cookie import execs to read the
#   keyring-encrypted (v11) cookies; Arch/Fedora ship it inside libsecret.
# - gjs: runs the GNOME Shell search provider (preinstalled with GNOME Shell).
# - ydotool (>= 1.0): our executor speaks the 1.x CLI; Debian/Ubuntu ship 0.1.8,
#   which does not understand it, so the unversioned name would pull a broken one.
# - bubblewrap + socat: the Claude Code shell sandbox (organization sandbox
#   policy) needs both on Linux; socat also speeds up the Quick Entry toggle.
#   Recommends, as upstream declares them.
# - openssh-client: Claude Code SSH sessions can use the system ssh client
#   (the built-in SSH engine is used without it). Recommends, as upstream.
# - libpulse0: Anthropic's audio module opens libpulse-simple.so.0 and
#   libpulse.so.0 at run time for Quick write dictation. The official .deb does
#   not name it; without it dictation answers "Microphone unavailable".
# - pipewire-pulse | pulseaudio: that dictation also needs a running
#   PulseAudio-compatible sound service. Suggests: a hint, nothing is installed.
log_info "Creating control file..."
cat > "$DEB_ROOT/DEBIAN/control" << EOF
Package: claude-desktop-extra
Version: ${DEB_VERSION}
Section: utils
Priority: optional
Architecture: ${DEB_ARCH}
Installed-Size: ${INSTALLED_SIZE}
Depends: libgtk-3-0, libnotify4, libnss3, xdg-utils, libatspi2.0-0, libdrm2, libgbm1, libxcb-dri3-0, libsecret-1-0, kde-cli-tools | kde-runtime | trash-cli | libglib2.0-bin | gvfs, libc6 (>= 2.34), libxtst6, libuuid1, libpipewire-0.3-0, xdg-desktop-portal, xdg-desktop-portal-gtk | xdg-desktop-portal-gnome | xdg-desktop-portal-kde
Recommends: libasound2t64 | libasound2 | pulseaudio, libayatana-appindicator3-1 | libappindicator3-1, ca-certificates, gnome-keyring | plasma-workspace, libsecret-tools, bubblewrap, socat, openssh-client, libpulse0, ${COWORK_RECOMMENDS}
Suggests: imagemagick, ydotool (>= 1.0), kde-spectacle, nodejs, bluez, gjs, pipewire-pulse | pulseaudio
Conflicts: claude-desktop
Replaces: claude-desktop, claude-desktop-bin (<< ${DEB_VERSION})
Breaks: claude-desktop-bin (<< ${DEB_VERSION})
Maintainer: Claude Desktop Linux Community <claude-desktop-linux@users.noreply.github.com>
Homepage: https://claude.ai
Description: Claude Desktop with extra Linux features
 Claude is an AI assistant created by Anthropic. This package repackages
 the official Claude Desktop Linux build and adds extra features on top:
 Computer Use input/screenshot backends for X11 and Wayland, custom
 themes, multi-profile support, Quick Entry, and the Extra settings hub.
 .
 Note: This is an unofficial community build. Requires an Anthropic account.
EOF

# postinst: SUID chrome-sandbox + AppArmor userns profile (mirrors the official
# .deb's postinst) + cache refresh. The AppArmor profile is what lets Chromium's
# namespace sandbox work on Ubuntu 24.04+ where unprivileged userns is restricted.
cat > "$DEB_ROOT/DEBIAN/postinst" << 'EOF'
#!/bin/sh
set -e

PROFILE="/etc/apparmor.d/claude-desktop"
BINARY="/usr/lib/claude-desktop/claude"

# chrome-sandbox must be SUID root for Chromium's setuid sandbox.
if [ -f /usr/lib/claude-desktop/chrome-sandbox ]; then
    chown root:root /usr/lib/claude-desktop/chrome-sandbox
    chmod 4755 /usr/lib/claude-desktop/chrome-sandbox
fi

case "$1" in
  configure)
    # GNOME search provider and MIME types files are package files, but when
    # `dpkg -i` replaces Anthropic's claude-desktop package, its postrm runs
    # AFTER our unpack and deletes the same paths. Our postinst runs after that
    # postrm, so put the shipped bytes back from resources/ (identical content).
    SP_SRC=/usr/lib/claude-desktop/resources/gnome-search-provider
    for pair in \
        "com.anthropic.Claude.search-provider.ini:/usr/share/gnome-shell/search-providers" \
        "com.anthropic.Claude.SearchProvider.service:/usr/share/dbus-1/services"; do
        f="${pair%%:*}"; d="${pair#*:}"
        if [ ! -e "$d/$f" ] && [ -f "$SP_SRC/$f" ]; then
            mkdir -p "$d"
            cp -p "$SP_SRC/$f" "$d/$f"
            chmod 0644 "$d/$f"
        fi
    done
    MIME_SRC=/usr/lib/claude-desktop/resources/linux-mime/com.anthropic.Claude.xml
    MIME_XML=/usr/share/mime/packages/com.anthropic.Claude.xml
    if [ ! -e "$MIME_XML" ] && [ -f "$MIME_SRC" ]; then
        mkdir -p /usr/share/mime/packages
        cp -p "$MIME_SRC" "$MIME_XML"
        chmod 0644 "$MIME_XML"
        # Restored outside dpkg's unpack, so the shared-mime-info trigger may
        # already have run without it.
        if command -v update-mime-database >/dev/null 2>&1; then
            update-mime-database /usr/share/mime || true
        fi
    fi

    # AppArmor userns profile (gated on AppArmor 4.0; unparseable/unnecessary on 3.x).
    if [ -f /etc/apparmor.d/abi/4.0 ]; then
        rm -f "$PROFILE"
        cat > "$PROFILE" <<PROF
abi <abi/4.0>,
include <tunables/global>

profile claude-desktop $BINARY flags=(unconfined) {
  userns,

  include if exists <local/claude-desktop>
}
PROF
        chmod 0644 "$PROFILE"
        if command -v aa-enabled >/dev/null 2>&1 && aa-enabled --quiet 2>/dev/null; then
            apparmor_parser -r -W -T "$PROFILE" || true
        fi
    fi
    ;;
esac

# Rename migration (retire with the transition window): point an APT source
# still on the pre-rename Pages URL at the new repository. Guarded - must
# never fail the dpkg transaction (script runs under set -e).
SOURCES=/etc/apt/sources.list.d/claude-desktop.sources
if [ -f "$SOURCES" ] && grep -q 'patrickjaja.github.io/claude-desktop-bin/' "$SOURCES" 2>/dev/null; then
    if sed -i 's|patrickjaja.github.io/claude-desktop-bin/|patrickjaja.github.io/claude-desktop-extra/|g' "$SOURCES" 2>/dev/null; then
        echo "claude-desktop-extra: migrated APT source to the new repository URL"
    fi
fi

if command -v update-icon-caches >/dev/null 2>&1; then
    update-icon-caches /usr/share/icons/hicolor || true
fi
if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database /usr/share/applications || true
fi
EOF
chmod +x "$DEB_ROOT/DEBIAN/postinst"

# postrm: remove the AppArmor profile (mirrors the official .deb's postrm) + cache refresh.
cat > "$DEB_ROOT/DEBIAN/postrm" << 'EOF'
#!/bin/sh
set -e

PROFILE="/etc/apparmor.d/claude-desktop"

case "$1" in
  remove|purge)
    if [ -f "$PROFILE" ]; then
        if command -v aa-enabled >/dev/null 2>&1 && aa-enabled --quiet 2>/dev/null; then
            apparmor_parser -R "$PROFILE" || true
        fi
        rm -f "$PROFILE"
    fi
    if command -v update-icon-caches >/dev/null 2>&1; then
        update-icon-caches /usr/share/icons/hicolor || true
    fi
    if command -v update-desktop-database >/dev/null 2>&1; then
        update-desktop-database /usr/share/applications || true
    fi
    ;;
esac
EOF
chmod +x "$DEB_ROOT/DEBIAN/postrm"

# Build the package
log_info "Building .deb package..."
mkdir -p "$OUTPUT_DIR"
DEB_PATH="$OUTPUT_DIR/claude-desktop-extra_${DEB_VERSION}_${DEB_ARCH}.deb"

# --root-owner-group: every file is root:root in the archive even without
# fakeroot. The TPM helper's safety checks (and pkexec) require a root-owned tree.
if command -v fakeroot >/dev/null 2>&1; then
    fakeroot dpkg-deb --root-owner-group --build "$DEB_ROOT" "$DEB_PATH"
else
    dpkg-deb --root-owner-group --build "$DEB_ROOT" "$DEB_PATH"
fi

# --- TRANSITIONAL PACKAGE (claude-desktop-bin -> claude-desktop-extra rename) ---
# Empty dummy package that pulls in claude-desktop-extra so existing
# claude-desktop-bin installs migrate on a plain `apt upgrade`.
# Architecture: all - one copy serves every arch in the repo.
# Retire this block after the rename transition window ends.
build_transitional_deb() {
    local trans_root="$WORK_DIR/claude-desktop-bin_${DEB_VERSION}_all"
    mkdir -p "$trans_root/DEBIAN" "$trans_root/usr/share/doc/claude-desktop-bin"

    cat > "$trans_root/usr/share/doc/claude-desktop-bin/README" << EOF
This package has been renamed to claude-desktop-extra.
claude-desktop-bin is now an empty transitional package and can be
removed once claude-desktop-extra is installed:

    sudo apt autoremove
EOF

    local trans_size
    trans_size=$(du -sk "$trans_root" | cut -f1)

    cat > "$trans_root/DEBIAN/control" << EOF
Package: claude-desktop-bin
Version: ${DEB_VERSION}
Section: oldlibs
Priority: optional
Architecture: all
Installed-Size: ${trans_size}
Depends: claude-desktop-extra (= ${DEB_VERSION})
Maintainer: Claude Desktop Linux Community <claude-desktop-linux@users.noreply.github.com>
Homepage: https://claude.ai
Description: transitional package - renamed to claude-desktop-extra
 The Claude Desktop community build was renamed to claude-desktop-extra.
 This transitional package ensures a smooth upgrade and can be safely
 removed after installation.
EOF

    # postinst: migrate the APT source to the post-rename Pages URL. The old
    # patrickjaja.github.io/claude-desktop-bin/ path is served by the legacy
    # mirror only during the transition window; rewriting it here makes every
    # upgraded install permanent. Guarded and idempotent - a migration hiccup
    # must never fail the dpkg transaction.
    cat > "$trans_root/DEBIAN/postinst" << 'EOF'
#!/bin/sh
set -u
SOURCES=/etc/apt/sources.list.d/claude-desktop.sources
if [ -f "$SOURCES" ] && grep -q 'patrickjaja.github.io/claude-desktop-bin/' "$SOURCES" 2>/dev/null; then
    if sed -i 's|patrickjaja.github.io/claude-desktop-bin/|patrickjaja.github.io/claude-desktop-extra/|g' "$SOURCES" 2>/dev/null; then
        echo "claude-desktop-bin: migrated APT source to the new claude-desktop-extra repository URL"
    fi
fi
exit 0
EOF
    chmod 0755 "$trans_root/DEBIAN/postinst"

    TRANSITIONAL_DEB_PATH="$OUTPUT_DIR/claude-desktop-bin_${DEB_VERSION}_all.deb"
    if command -v fakeroot >/dev/null 2>&1; then
        fakeroot dpkg-deb --build "$trans_root" "$TRANSITIONAL_DEB_PATH"
    else
        dpkg-deb --build "$trans_root" "$TRANSITIONAL_DEB_PATH"
    fi
    log_info "Built transitional package: $TRANSITIONAL_DEB_PATH"
}

TRANSITIONAL_DEB_PATH=""
build_transitional_deb
# --- END TRANSITIONAL PACKAGE ---

# Calculate SHA256
SHA256=$(sha256sum "$DEB_PATH" | cut -d' ' -f1)

log_info "Debian package built successfully!"
echo "  Version:  $DEB_VERSION"
echo "  Path:     $DEB_PATH"
echo "  SHA256:   $SHA256"

# Write build info
cat > "$OUTPUT_DIR/deb-info.txt" << EOF
VERSION="$DEB_VERSION"
DEB="$DEB_PATH"
SHA256="$SHA256"
# Informational only - CI stages the transitional deb via its artifact glob.
TRANSITIONAL_DEB="$TRANSITIONAL_DEB_PATH"
EOF
