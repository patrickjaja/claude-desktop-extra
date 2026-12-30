#!/bin/bash
#
# Build a pre-patched tarball from the OFFICIAL Claude Desktop Linux .deb.
#
# Anthropic now ships an official Linux .deb (amd64 + arm64) via the apt repo at
# https://downloads.claude.ai/claude-desktop/apt/stable/ . It already bundles
# Electron, chrome-sandbox, a Linux node-pty + @ant/claude-native binding, the
# tray icons, ion-dist.asar, fonts, cowork-linux-helper, virtiofsd and smol-bin.x64.img.
# We no longer download/verify Electron or rebuild node-pty for Linux — we ingest
# the .deb, apply our Linux JS patches to app.asar, and repack into a distributable
# tarball that the per-distro packagers (deb/rpm/appimage/nix/AUR) consume.
#
# Usage:
#   ./scripts/build-patched-tarball.sh <deb-path-OR-apt-Packages-URL> <output_dir>
#
#   Arg 1 is EITHER a local .deb file, OR an apt Packages index URL such as
#     https://downloads.claude.ai/claude-desktop/apt/stable/dists/stable/main/binary-amd64/Packages
#   When a URL is given we parse the highest Version stanza (Filename + SHA256),
#   download the .deb, and verify its SHA256 against the index. With GPG verify on
#   (default) we also verify the signed Release that the Packages index chains to.
#
# Environment:
#   SKIP_SMOKE_TEST=1        Skip the Electron smoke test (default in local wrappers).
#   SKIP_TARBALL=1           Skip tar + gzip packaging after all build, patch, census and smoke checks pass.
#   KWIN_PORTAL_BRIDGE_BIN   Path to a pre-built kwin-portal-bridge to bundle.
#   X11_BRIDGE_BIN           Path to a pre-built x11-bridge (static musl) to bundle.
#   WLROOTS_BRIDGE_BIN       Path to a pre-built wlroots-bridge (static musl) to bundle.
#   GNOME_PORTAL_BRIDGE_BIN  Path to a pre-built gnome-portal-bridge to bundle.
#   CLAUDE_DEB_ARCH          amd64|arm64 — which arch to pick when arg1 is a URL (default amd64).
#   CLAUDE_GPG_VERIFY        1 (default) | 0 — verify the signed Release when arg1 is a URL.
#   CLAUDE_DESKTOP_GPG_KEY   Override the bundled Anthropic signing key (.asc).
#   CLAUDE_DESKTOP_APT_URL   Override the apt repo base (default derived from the Packages URL).
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
PATCHES_DIR="$PROJECT_DIR/patches"

# If patches dir is read-only (e.g. CI bind-mount), copy to a writable location
# so Nim can write .nimcache and compiled binaries alongside the sources.
if [ -d "$PATCHES_DIR" ] && ! touch "$PATCHES_DIR/.write-test" 2>/dev/null; then
    WRITABLE_PATCHES="$(mktemp -d)/patches"
    cp -r "$PATCHES_DIR" "$WRITABLE_PATCHES"
    # Also copy js/ dir (Nim patches embed snippets via staticRead with ../js/ paths)
    [ -d "$PROJECT_DIR/js" ] && cp -r "$PROJECT_DIR/js" "$(dirname "$WRITABLE_PATCHES")/js"
    PATCHES_DIR="$WRITABLE_PATCHES"
else
    rm -f "$PATCHES_DIR/.write-test" 2>/dev/null || true
fi

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log_info() { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }

# Map a Debian arch to the ELF e_machine every binary in its tree must carry
# (EM_X86_64 = 62, EM_AARCH64 = 183) and the rust target arch prefix.
deb_arch_elf_machine() {
    case "$1" in
        amd64) echo 62 ;;
        arm64) echo 183 ;;
        *) return 1 ;;
    esac
}
deb_arch_rust_arch() {
    case "$1" in
        amd64) echo x86_64 ;;
        arm64) echo aarch64 ;;
        *) return 1 ;;
    esac
}

# Fail unless every ELF file under $1 is built for Debian arch $2. A local
# build fed an arm64 .deb used to ship host-built x86_64 bridges on a green
# build; this makes that (and any other foreign binary) a hard error. One
# python3 pass reads the ELF headers (python3 is already a hard dependency).
check_tree_elf_arch() {
    local dir="$1" arch="$2" machine
    if ! machine="$(deb_arch_elf_machine "$arch")"; then
        log_error "ELF arch guard: unsupported Debian arch '$arch' (supported: amd64, arm64)"
        return 1
    fi
    python3 - "$dir" "$machine" "$arch" <<'PY'
import os, struct, sys

root, want, arch = sys.argv[1], int(sys.argv[2]), sys.argv[3]
names = {3: "i386", 40: "arm", 62: "x86-64", 183: "aarch64"}
elf, bad = 0, []
for dirpath, _dirs, files in os.walk(root):
    for name in files:
        path = os.path.join(dirpath, name)
        if os.path.islink(path) or not os.path.isfile(path):
            continue
        try:
            with open(path, "rb") as f:
                head = f.read(20)
        except OSError as e:
            print(f"ELF arch guard: cannot read {path}: {e}", file=sys.stderr)
            sys.exit(1)
        if len(head) < 20 or head[:4] != b"\x7fELF":
            continue
        elf += 1
        endian = "<" if head[5] == 1 else ">"
        machine = struct.unpack(endian + "H", head[18:20])[0]
        if machine != want:
            bad.append((os.path.relpath(path, root), names.get(machine, f"e_machine={machine}")))
if elf == 0:
    print(f"ELF arch guard: no ELF files under {root} - wrong directory?", file=sys.stderr)
    sys.exit(1)
if bad:
    print(f"ELF arch guard: {len(bad)} of {elf} ELF file(s) do not match {arch} ({names[want]}):", file=sys.stderr)
    for rel, got in bad:
        print(f"  {rel}: {got}", file=sys.stderr)
    sys.exit(1)
print(f"ELF arch guard: all {elf} ELF file(s) are {names[want]} ({arch})")
PY
}

# Standalone mode for tests and ad-hoc checks:
#   build-patched-tarball.sh --check-elf-arch <dir> <amd64|arm64>
if [ "${1:-}" = "--check-elf-arch" ]; then
    if [ $# -ne 3 ] || [ ! -d "$2" ]; then
        echo "Usage: $0 --check-elf-arch <dir> <amd64|arm64>" >&2
        exit 2
    fi
    check_tree_elf_arch "$2" "$3"
    exit $?
fi

# Parse arguments
DEB_SOURCE="${1:-}"
OUTPUT_DIR="${2:-}"
PKGREL="${3:-1}"

if [ -z "$DEB_SOURCE" ] || [ -z "$OUTPUT_DIR" ]; then
    echo "Usage: $0 <deb-path-OR-apt-Packages-URL> <output_dir> [pkgrel]"
    echo ""
    echo "Arguments:"
    echo "  deb-path-or-url  Path to a local claude-desktop_*.deb, OR an apt Packages index URL"
    echo "  output_dir       Directory to write the tarball and build-info.txt"
    echo "  pkgrel           Package release number (default: 1)"
    echo ""
    echo "Output:"
    echo "  <output_dir>/claude-desktop-<version>-<pkgrel>-linux.tar.gz          (amd64)"
    echo "  <output_dir>/claude-desktop-<version>-<pkgrel>-linux-aarch64.tar.gz  (arm64)"
    exit 1
fi

if [[ ! $PKGREL =~ ^[1-9][0-9]*$ ]]; then
    log_error "pkgrel '$PKGREL' must be a positive integer (1, 2, ...)"
    exit 1
fi

# Check dependencies. We crack the .deb with `ar` + `tar` (NOT dpkg-deb, which is
# absent on Arch). asar/python3 for patching; gpg/gpgv only when verifying a URL.
log_info "Checking dependencies..."
MISSING_DEPS=()
for dep in ar tar asar python3; do
    if ! command -v "$dep" &> /dev/null; then
        MISSING_DEPS+=("$dep")
    fi
done
if [ ${#MISSING_DEPS[@]} -ne 0 ]; then
    log_error "Missing dependencies: ${MISSING_DEPS[*]}"
    echo "Install them with: sudo pacman -S binutils tar python (ar ships with binutils)"
    echo "For asar: yay -S asar (or npm install -g @electron/asar)"
    exit 1
fi

# Create output directory and a private work dir. Absolutize OUTPUT_DIR so
# paths derived from it survive the cd-subshells below.
mkdir -p "$OUTPUT_DIR"
OUTPUT_DIR="$(cd "$OUTPUT_DIR" && pwd)"
WORK_DIR="$OUTPUT_DIR/work"
rm -rf "$WORK_DIR"
mkdir -p "$WORK_DIR"

# ─────────────────────────────────────────────────────────────────────────────
# Step 1: Resolve a local .deb path (download + verify from apt if a URL was given)
# ─────────────────────────────────────────────────────────────────────────────
DEB_PATH=""
if [ -f "$DEB_SOURCE" ]; then
    DEB_PATH="$(realpath "$DEB_SOURCE")"
    log_info "Using local .deb: $DEB_PATH"
elif [[ "$DEB_SOURCE" =~ ^https?:// ]]; then
    log_info "Resolving .deb from apt Packages index: $DEB_SOURCE"
    # The apt repo base is everything up to /dists/ (where Filename paths are relative).
    # CLAUDE_DESKTOP_APT_URL can override it explicitly.
    APT_BASE="${CLAUDE_DESKTOP_APT_URL:-${DEB_SOURCE%%/dists/*}}"
    DEB_ARCH="${CLAUDE_DEB_ARCH:-amd64}"

    PKGFILE="$WORK_DIR/Packages"
    log_info "Fetching Packages index..."
    curl -fsSL "$DEB_SOURCE" -o "$PKGFILE"

    # Parse the highest Version stanza for the requested arch → Filename + SHA256.
    # apt Packages is a deb822 file (blank-line-separated stanzas). We pick the
    # numerically-highest Version of package "claude-desktop" matching the arch
    # (or the pinned CLAUDE_DESKTOP_WANT_VERSION). Capture first so a python exit
    # is caught by our own check rather than aborting on read's EOF under set -e.
    PKG_QUERY="$(python3 - "$PKGFILE" "$DEB_ARCH" "${CLAUDE_DESKTOP_WANT_VERSION:-}" <<'PY'
import sys
from functools import cmp_to_key

path, want_arch = sys.argv[1], sys.argv[2]
want_version = sys.argv[3] if len(sys.argv) > 3 else ""
with open(path, encoding="utf-8") as f:
    blob = f.read()

def parse(stanza):
    d = {}
    for line in stanza.splitlines():
        if line[:1].isspace() or ":" not in line:
            continue
        k, _, v = line.partition(":")
        d[k.strip()] = v.strip()
    return d

def vercmp(a, b):
    # Adequate for X.Y.Z(.W) upstream versions used here.
    pa = [int(x) for x in a.replace("-", ".").split(".") if x.isdigit()]
    pb = [int(x) for x in b.replace("-", ".").split(".") if x.isdigit()]
    return (pa > pb) - (pa < pb)

cands = []
for stanza in blob.split("\n\n"):
    d = parse(stanza)
    if d.get("Package") == "claude-desktop" and d.get("Architecture") == want_arch:
        if "Version" in d and "Filename" in d and "SHA256" in d:
            cands.append(d)

if not cands:
    sys.stderr.write(f"No claude-desktop {want_arch} stanza in {path}\n")
    sys.exit(1)

if want_version:
    pinned = [c for c in cands if c["Version"] == want_version]
    if not pinned:
        avail = ", ".join(sorted({c["Version"] for c in cands}))
        sys.stderr.write(f"Version {want_version} ({want_arch}) not in index. Available: {avail}\n")
        sys.exit(1)
    best = pinned[0]
else:
    best = max(cands, key=cmp_to_key(lambda x, y: vercmp(x["Version"], y["Version"])))
print(best["Version"], best["Filename"], best["SHA256"])
PY
)" || { log_error "Failed to resolve a $DEB_ARCH .deb from the Packages index"; exit 1; }
    read -r DEB_VERSION DEB_FILENAME DEB_SHA256 <<< "$PKG_QUERY"
    if [ -z "${DEB_VERSION:-}" ] || [ -z "${DEB_FILENAME:-}" ] || [ -z "${DEB_SHA256:-}" ]; then
        log_error "Could not resolve a $DEB_ARCH .deb from the Packages index"
        exit 1
    fi
    log_info "Selected version $DEB_VERSION ($DEB_ARCH)"

    # GPG: verify the signed Release the Packages index chains into. The .deb's
    # SHA256 (Packages) → Packages' SHA256 (Release) → Release signature (gpg).
    if [ "${CLAUDE_GPG_VERIFY:-1}" = "1" ]; then
        GPG_KEY="${CLAUDE_DESKTOP_GPG_KEY:-$PROJECT_DIR/packaging/claude-desktop-archive-keyring.asc}"
        if [ ! -f "$GPG_KEY" ]; then
            log_error "GPG key not found at $GPG_KEY (set CLAUDE_DESKTOP_GPG_KEY or CLAUDE_GPG_VERIFY=0)"
            exit 1
        fi
        # dists/<suite>/ holds Release + Release.gpg (and InRelease). Derive the
        # suite dir from the Packages URL: .../dists/<suite>/main/binary-<arch>/Packages
        DISTS_DIR="${DEB_SOURCE%/main/*}"   # → .../dists/<suite>
        log_info "Verifying signed Release (gpg)..."
        curl -fsSL "$DISTS_DIR/Release"     -o "$WORK_DIR/Release"
        curl -fsSL "$DISTS_DIR/Release.gpg" -o "$WORK_DIR/Release.gpg"
        # Verify the SHA256 in our trusted index file appears in the signed Release,
        # so the Packages we parsed is the one Release vouches for. Then gpgv the sig.
        PKG_SHA="$(sha256sum "$PKGFILE" | cut -d' ' -f1)"
        if ! grep -qiE "^[[:space:]]*${PKG_SHA}[[:space:]]" "$WORK_DIR/Release"; then
            log_error "Packages SHA256 ($PKG_SHA) not present in the signed Release — chain broken"
            exit 1
        fi
        # Dearmor the ASCII key into a binary keyring, then gpgv the detached sig
        # against it (the standard apt-secure pattern — no trust DB, no keyserver).
        TMP_GNUPG="$(mktemp -d)"
        KEYRING="$WORK_DIR/claude-desktop.gpg"
        gpg --homedir "$TMP_GNUPG" --batch --yes --dearmor -o "$KEYRING" "$GPG_KEY" 2>/dev/null
        if ! gpgv --keyring "$KEYRING" "$WORK_DIR/Release.gpg" "$WORK_DIR/Release" 2>"$WORK_DIR/gpgv.log"; then
            cat "$WORK_DIR/gpgv.log" >&2
            rm -rf "$TMP_GNUPG"
            log_error "Release signature verification FAILED"
            exit 1
        fi
        rm -rf "$TMP_GNUPG"
        log_info "Release signature OK; Packages index chains to it"
    else
        log_warn "GPG verification disabled (CLAUDE_GPG_VERIFY=0) — trusting HTTPS only"
    fi

    DEB_PATH="$WORK_DIR/claude-desktop_${DEB_VERSION}_${DEB_ARCH}.deb"
    log_info "Downloading .deb: $APT_BASE/$DEB_FILENAME"
    curl -fsSL "$APT_BASE/$DEB_FILENAME" -o "$DEB_PATH"

    GOT_SHA="$(sha256sum "$DEB_PATH" | cut -d' ' -f1)"
    if [ "$GOT_SHA" != "$DEB_SHA256" ]; then
        log_error ".deb SHA256 mismatch!"
        log_error "  expected (Packages): $DEB_SHA256"
        log_error "  got:                 $GOT_SHA"
        exit 1
    fi
    log_info ".deb SHA256 verified against Packages index"
else
    log_error "Argument 1 is neither a local file nor an http(s) URL: $DEB_SOURCE"
    exit 1
fi

# ─────────────────────────────────────────────────────────────────────────────
# Step 2: Crack the .deb (ar → data.tar.* → tar). No dpkg-deb dependency.
# ─────────────────────────────────────────────────────────────────────────────
log_info "Extracting .deb (ar + tar)..."
AR_DIR="$WORK_DIR/ar"
mkdir -p "$AR_DIR"
( cd "$AR_DIR" && ar x "$(realpath "$DEB_PATH")" )

# control.tar.* → read Version + Architecture from DEBIAN/control
CONTROL_DIR="$WORK_DIR/control"
mkdir -p "$CONTROL_DIR"
CONTROL_TAR="$(ls "$AR_DIR"/control.tar.* 2>/dev/null | head -1)"
[ -n "$CONTROL_TAR" ] || { log_error "control.tar.* not found in .deb"; exit 1; }
tar -xf "$CONTROL_TAR" -C "$CONTROL_DIR"

VERSION="$(awk -F': ' '/^Version:/{print $2; exit}' "$CONTROL_DIR/control" | tr -d '[:space:]')"
DEB_ARCH="$(awk -F': ' '/^Architecture:/{print $2; exit}' "$CONTROL_DIR/control" | tr -d '[:space:]')"
[ -n "$VERSION" ] || { log_error "Could not read Version from .deb control"; exit 1; }
log_info "Detected version: $VERSION (arch: $DEB_ARCH)"

# Every native binary we add must match the .deb's arch. The musl bridges are
# built for "<arch>-unknown-linux-musl"; the glibc bridges (kwin, gnome) are
# plain host builds, so they are only built when the host IS the target arch.
# CI passes the *_BRIDGE_BIN vars for both arches and never reaches the source
# builds; the ELF arch guard below checks the result either way.
if ! RUST_ARCH="$(deb_arch_rust_arch "$DEB_ARCH")"; then
    log_error "Unsupported .deb architecture '$DEB_ARCH' (supported: amd64, arm64)"
    exit 1
fi
RUST_MUSL_TARGET="${RUST_ARCH}-unknown-linux-musl"
HOST_ARCH="$(uname -m)"
HOST_BUILD_OK=0
[ "$HOST_ARCH" = "$RUST_ARCH" ] && HOST_BUILD_OK=1

# data.tar.* → the filesystem tree (usr/lib/claude-desktop/, usr/share/...).
# tar auto-detects xz/zst/gz.
DATA_DIR="$WORK_DIR/data"
mkdir -p "$DATA_DIR"
DATA_TAR="$(ls "$AR_DIR"/data.tar.* 2>/dev/null | head -1)"
[ -n "$DATA_TAR" ] || { log_error "data.tar.* not found in .deb"; exit 1; }
tar -xf "$DATA_TAR" -C "$DATA_DIR"

LIB_DIR="$DATA_DIR/usr/lib/claude-desktop"
RES_DIR="$LIB_DIR/resources"
if [ ! -f "$RES_DIR/app.asar" ]; then
    log_error "app.asar not found at $RES_DIR — is this a valid Claude Desktop .deb?"
    exit 1
fi

# ─────────────────────────────────────────────────────────────────────────────
# Step 3: Stage the verbatim upstream tree and patch app.asar in place.
# The tarball ships the .deb's usr/lib/claude-desktop/ tree unchanged except:
#   - the Electron entrypoint binary is renamed claude-desktop → claude
#     (APP_ID; the launcher and every packager expect this name)
#   - resources/app.asar is our patched build
#   - our CU bridge binaries are added to resources/
# Electron auto-loads the exe-adjacent resources/app.asar (OnlyLoadAppFromAsar
# fuse), so process.resourcesPath and app.isPackaged behave exactly as on the
# stock Anthropic .deb — no path-redirect patches, no argv asar.
# ─────────────────────────────────────────────────────────────────────────────
log_info "Staging verbatim upstream tree..."
TREE_DIR="$WORK_DIR/tree"
rm -rf "$TREE_DIR"
cp -r "$LIB_DIR" "$TREE_DIR"

# The Electron entrypoint binary is named "claude-desktop" in the .deb; rename it
# once here so every packager ships the same tree without post-processing.
if [ ! -f "$TREE_DIR/claude-desktop" ]; then
    log_error "Electron binary 'claude-desktop' missing from $LIB_DIR"
    exit 1
fi
mv "$TREE_DIR/claude-desktop" "$TREE_DIR/claude"

# Record the bundled Electron version for traceability.
ELECTRON_VERSION="$(cat "$TREE_DIR/version" 2>/dev/null | tr -d '[:space:]' || true)"
[ -n "$ELECTRON_VERSION" ] && log_info "Bundled Electron version: $ELECTRON_VERSION"

# Patch workspace: extract app.asar for patching (the sibling app.asar.unpacked
# in the tree provides the unpacked files during extraction).
log_info "Extracting app.asar..."
APP_DIR="$WORK_DIR/app"
mkdir -p "$APP_DIR"
# Upstream's own unpacked file set (relative paths, with the executable bit).
# The repack below must reproduce it: the app runs these files from
# resources/app.asar.unpacked/ (native modules, and since 5.1231.x the GitHub
# connector binary resources/github-mcp/github-mcp-server).
UPSTREAM_UNPACKED_LIST="$WORK_DIR/upstream-unpacked.txt"
: > "$UPSTREAM_UNPACKED_LIST"
if [ -d "$TREE_DIR/resources/app.asar.unpacked" ]; then
    ( cd "$TREE_DIR/resources/app.asar.unpacked" && find . -type f -printf '%P\t%m\n' | LC_ALL=C sort ) > "$UPSTREAM_UNPACKED_LIST"
fi
asar extract "$TREE_DIR/resources/app.asar" "$APP_DIR/app.asar.contents"

# App identity: we ride upstream's own desktopName ("com.anthropic.Claude.desktop")
# rather than pinning our own. Chromium derives the window's Wayland app_id / X11
# WM_CLASS from package.json desktopName (GetXdgAppId, when $CHROME_DESKTOP is
# unset and no --class is passed - both true in our launcher). Every .desktop file
# we ship (deb/rpm/AUR/AppImage/Nix, the launcher's per-profile entries,
# StartupWMClass, and the claude:// xdg-mime handler) is built around that same
# "com.anthropic.Claude" identity, so window/icon matching and xdg-desktop-portal
# activation routing agree on the upstream reverse-DNS id (which, unlike the old
# single-segment "claude-desktop", also lets KDE persist Computer Use grants).
# We do NOT touch productName ("Claude"), so userData stays ~/.config/Claude.
# This tripwire fails loud if upstream renames desktopName again, so our fixed
# .desktop filenames cannot silently desync from the live window app_id.
log_info "Asserting upstream desktopName app identity..."
PKG_JSON="$APP_DIR/app.asar.contents/package.json"
if ! grep -q '"desktopName": *"com.anthropic.Claude.desktop"' "$PKG_JSON"; then
    log_error "package.json desktopName is not \"com.anthropic.Claude.desktop\" - upstream changed the app identity; re-audit the .desktop filenames + StartupWMClass + launcher DESKTOP_ID (see the launcher APP_ID/DESKTOP_ID header)"
    exit 1
fi
log_info "desktopName is upstream com.anthropic.Claude.desktop (no pin)"

# ion-dist (the 3P-config SPA served on app://localhost): since v4.29.0 the .deb
# ships it PACKED as resources/ion-dist.asar (upstream's main bundle joins
# process.resourcesPath with "ion-dist.asar" when app.isPackaged, requires it to
# be a regular file via original-fs lstat, and reads index.html etc. through the
# asar-aware fs). Older releases shipped a plain resources/ion-dist/ directory.
# Stage it as a directory here so the absorption probe and the nim-dir patches
# see the same tree; an asar is extracted into the work dir (never the shipped
# tree) and repacked to its upstream path after patching. Neither form present
# is a hard failure: silently skipping would ship the SPA unpatched.
#
# From v4.16336.0 to v19.56994.1 the .deb ALSO shipped resources/ion-dist/
# holding one static index.html ("Claude was updated - quit and reopen"): a
# page for a pre-4.29.0 process still running after the upgrade, which resolves
# the old directory path. Its own comment says "This version never loads it";
# the main bundle still serves only ion-dist.asar when packaged. We ship it
# verbatim and leave it unpatched (no script, nothing of the SPA in it). Exactly
# that shape is accepted next to the asar, plus a tripwire that the bundle's
# packaged path is still ion-dist.asar; any other dir next to the asar fails the
# build. Since v20.3155.1 the .deb ships the asar alone, and this check is
# skipped.
ION_ASAR="$TREE_DIR/resources/ion-dist.asar"
ION_UPSTREAM_DIR="$TREE_DIR/resources/ion-dist"
if [ -e "$ION_ASAR" ] && [ -e "$ION_UPSTREAM_DIR" ]; then
    ION_STUB_ENTRIES="$(find "$ION_UPSTREAM_DIR" -mindepth 1 | LC_ALL=C sort)"
    if [ -L "$ION_UPSTREAM_DIR" ] || [ ! -d "$ION_UPSTREAM_DIR" ] ||
        [ "$ION_STUB_ENTRIES" != "$ION_UPSTREAM_DIR/index.html" ] ||
        [ -L "$ION_UPSTREAM_DIR/index.html" ] || [ ! -f "$ION_UPSTREAM_DIR/index.html" ]; then
        log_error "upstream ships BOTH resources/ion-dist.asar and a resources/ion-dist/ that is not the lone index.html placeholder - re-audit which one the main bundle serves before patching either"
        exit 1
    fi
    if grep -qiE '<script|assets/' "$ION_UPSTREAM_DIR/index.html"; then
        log_error "resources/ion-dist/index.html next to ion-dist.asar now loads scripts or assets - it is no longer the static placeholder; re-audit whether the ion-dist patches must cover it"
        exit 1
    fi
    if ! grep -aqE 'isPackaged\?["`]ion-dist\.asar["`]:["`]ion-dist["`]' "$APP_DIR/app.asar.contents/.vite/build/"index*.js; then
        log_error "the main bundle no longer resolves ion-dist to ion-dist.asar when packaged - re-audit which of resources/ion-dist.asar and resources/ion-dist/ it serves"
        exit 1
    fi
    log_info "resources/ion-dist/ is upstream's static index.html placeholder for pre-4.29.0 processes (shipped verbatim, not patched)"
fi
if [ -e "$ION_ASAR" ]; then
    if [ -L "$ION_ASAR" ] || [ ! -f "$ION_ASAR" ]; then
        log_error "resources/ion-dist.asar is not a regular file (upstream lstat-checks it) - the .deb layout moved"
        exit 1
    fi
    # The repack below writes every file into the archive; an upstream --unpack
    # layout (ion-dist.asar.unpacked/ + "unpacked" header flags) would be lost.
    if [ -e "$ION_ASAR.unpacked" ]; then
        log_error "upstream ships resources/ion-dist.asar.unpacked - teach the ion-dist repack its --unpack layout before shipping"
        exit 1
    fi
    ION_FORMAT=asar
    ION_DIST_DIR="$WORK_DIR/ion-dist"
    rm -rf "$ION_DIST_DIR"
    log_info "Extracting ion-dist.asar..."
    asar extract "$ION_ASAR" "$ION_DIST_DIR"
elif [ -d "$ION_UPSTREAM_DIR" ]; then
    ION_FORMAT=dir
    ION_DIST_DIR="$ION_UPSTREAM_DIR"
else
    log_error "ion-dist not found in upstream resources (neither ion-dist.asar nor ion-dist/) - the .deb layout moved; re-audit the 3P-config SPA and the ion-dist patches"
    exit 1
fi
if [ ! -f "$ION_DIST_DIR/index.html" ] || [ ! -d "$ION_DIST_DIR/assets/v1" ]; then
    log_error "staged ion-dist ($ION_FORMAT) has no index.html or assets/v1/ - the SPA layout moved"
    exit 1
fi
log_info "ion-dist staged from $ION_FORMAT: $(find "$ION_DIST_DIR" -type f | wc -l) files"

# Compile Nim patches (native build or Docker fallback)
log_info "Compiling Nim patches..."
"$SCRIPT_DIR/compile-nim-patches.sh" "$PATCHES_DIR"

# Challenge every patch against the still-pristine bundle BEFORE applying
# (AGENTS.md Rules 4/6): a patch whose end state upstream already ships
# changes nothing, and its "already patched" branch would keep the build
# green while we carry a dead patch. Audit it, then git rm it.
log_info "Probing for patches upstream already absorbed..."
if ! python3 "$SCRIPT_DIR/check-upstream-absorbed.py" --patches "$PATCHES_DIR" \
    "$APP_DIR/app.asar.contents" "$ION_DIST_DIR"; then
    log_error "Absorption probe failed - see AGENTS.md Rule 4 (audit, then remove the patch)"
    exit 1
fi

# Apply all patches via orchestrator
log_info "Applying patches..."
if ! python3 "$SCRIPT_DIR/apply_patches.py" "$PATCHES_DIR" "$APP_DIR"; then
    log_error "One or more patches failed to apply"
    exit 1
fi

# Validate JavaScript syntax after patching
log_info "Validating JavaScript syntax..."
# Since v2.31226.0 the official bundle uses `await using` (explicit resource
# management), which Electron 44 runs but only Node 24+ parses: an older node
# would report upstream's own code as broken. Say so instead.
if grep -qsF 'await using ' "$APP_DIR/app.asar.contents/.vite/build/"*.js &&
    ! node -e 'new Function("async function f(){await using x=null}")' >/dev/null 2>&1; then
    log_error "node $(node --version) cannot parse this bundle: it uses \`await using\`, which needs Node 24 or newer"
    exit 1
fi
# Fan the checks out over all cores (529 files: ~14 s serial, ~1.5 s parallel).
# Same file set as before: .vite/build/*.js and .vite/renderer/*/assets/*.js.
# xargs exits 123 when any worker failed, which the `if !` turns into the error.
if ! {
    for js_file in "$APP_DIR/app.asar.contents/.vite/build/"*.js \
        "$APP_DIR/app.asar.contents/.vite/renderer/"*"/assets/"*.js; do
        if [ -f "$js_file" ]; then printf '%s\0' "$js_file"; fi
    done
} | xargs -0 -r -P"$(nproc)" -n1 sh -c \
    'node --check "$1" 2>/dev/null || { echo "[ERROR] Syntax error in $(basename "$1")" >&2; exit 1; }' _; then
    log_error "JavaScript syntax validation FAILED - patched files have syntax errors"
    exit 1
fi
log_info "JavaScript syntax validation passed"

# Census of upstream Linux-session gates (issue #323): every consumer of a
# tracked predicate - through export aliases, lazy chunks and namespace
# members - must be covered by our patches or listed in
# baseline/predicate-consumers.json; every platform/session refusal string
# must be pinned in baseline/refusal-strings.json. Both read the PATCHED tree.
# The baselines live in baseline/, which the CI build containers copy next to
# scripts/ - a missing file is a broken checkout/copy, not a pass.
CENSUS_PRED_BASELINE="$PROJECT_DIR/baseline/predicate-consumers.json"
CENSUS_REFUSAL_BASELINE="$PROJECT_DIR/baseline/refusal-strings.json"
for f in "$CENSUS_PRED_BASELINE" "$CENSUS_REFUSAL_BASELINE"; do
    if [ ! -f "$f" ]; then
        log_error "Census baseline missing: $f - copy baseline/ next to scripts/ (CI: the 'cp -r scripts patches js packaging baseline' line)"
        exit 1
    fi
done
log_info "Checking upstream Linux-session predicate consumers..."
if ! python3 -I "$SCRIPT_DIR/check-predicate-consumers.py" --quiet \
    --baseline "$CENSUS_PRED_BASELINE" "$APP_DIR/app.asar.contents"; then
    log_error "Predicate census failed - patch the predicate at its definition, or add an allowlist entry (needs @patrickjaja)"
    exit 1
fi
log_info "Checking platform/session refusal strings..."
if ! python3 -I "$SCRIPT_DIR/check-refusal-strings.py" --baseline "$CENSUS_REFUSAL_BASELINE" \
    --js-dir "$PROJECT_DIR/js" "$APP_DIR/app.asar.contents"; then
    log_error "Refusal-string census failed - review the new/stale strings and update baseline/refusal-strings.json"
    exit 1
fi

# Drop upstream's V8 bytecode compile-cache (new in v1.34493.1). index.pre.js
# feeds each .jsc to `new vm.Script(..., {cachedData})`; V8 validates it against
# the source and silently recompiles on mismatch, so patched code runs correctly
# either way. But we patch the two files the cache covers, so 5.04 MB of the
# 5.05 MB is guaranteed rejected - dead weight in every artifact and a pointless
# 5 MB read at startup. A missing directory is already handled upstream (the
# readdirSync sits in a try/catch that yields []).
if [ -d "$APP_DIR/app.asar.contents/compile-cache" ]; then
    log_info "Dropping upstream compile-cache ($(du -sh "$APP_DIR/app.asar.contents/compile-cache" | cut -f1)) - invalidated by our patches"
    rm -rf "$APP_DIR/app.asar.contents/compile-cache"
fi

# Keep @ant/claude-native loadable on the glibc 2.34 floor. Since v2.19675.1 it
# needs GLIBC_2.39 only for two weak symbols, but ld.so rejects the whole file
# on older glibc and safe-fs containment then refuses every file operation.
# Fixed here, before the repack copies it into app.asar.unpacked/.
log_info "Checking claude-native glibc floor..."
if ! python3 -I "$SCRIPT_DIR/fix-native-glibc-floor.py" "$APP_DIR/app.asar.contents"; then
    log_error "claude-native glibc floor fix failed"
    exit 1
fi

# The same module opens some libraries at run time, which no dependency check
# sees. Their names are pinned: a new or a gone one needs a packaging decision
# (issue #416).
log_info "Checking claude-native run-time-opened libraries..."
if ! bash "$SCRIPT_DIR/check-native-dlopen-names.sh" \
    "$APP_DIR/app.asar.contents/node_modules/@ant/claude-native/claude-native-binding.node"; then
    log_error "claude-native dlopen name check failed"
    exit 1
fi

# Repack app.asar into the tree.
# --unpack keeps native .node files and any spawn-helper in app.asar.unpacked/ and
# flags them in the asar header so Electron redirects require() to the unpacked copy.
# (The .deb's node-pty uses the prebuilds/<platform>-<arch>/ layout, which loads
# from the unpacked dir; we preserve whatever the .deb shipped.)
log_info "Repacking app.asar..."
# Every file upstream ships unpacked stays unpacked, whatever its name.
UNPACK_GLOB="**/*.node,**/spawn-helper"
while IFS=$'\t' read -r _unpacked_rel _unpacked_mode; do
    [ -n "$_unpacked_rel" ] || continue
    case "$_unpacked_rel" in
        *[,{}\[\]\*\?\!\(\)\\]*)
            log_error "upstream unpacked file has glob characters in its path: $_unpacked_rel - teach the repack to keep it unpacked"
            exit 1 ;;
    esac
    UNPACK_GLOB="$UNPACK_GLOB,**/$_unpacked_rel"
done < "$UPSTREAM_UNPACKED_LIST"
( cd "$APP_DIR" && asar pack app.asar.contents app.asar --unpack "{$UNPACK_GLOB}" )
# The repacked set must contain upstream's, file by file. asar extract writes
# unpacked files without their mode, so each one gets upstream's mode back (the
# GitHub connector binary is executed, not loaded).
_unpacked_missing=0
while IFS=$'\t' read -r _unpacked_rel _unpacked_mode; do
    [ -n "$_unpacked_rel" ] || continue
    if [ ! -f "$APP_DIR/app.asar.unpacked/$_unpacked_rel" ]; then
        log_error "repack lost an upstream unpacked file: app.asar.unpacked/$_unpacked_rel (the app loads it from there)"
        _unpacked_missing=1
        continue
    fi
    chmod "$_unpacked_mode" "$APP_DIR/app.asar.unpacked/$_unpacked_rel"
    if [ $(( 0$_unpacked_mode & 0111 )) -ne 0 ] && [ ! -x "$APP_DIR/app.asar.unpacked/$_unpacked_rel" ]; then
        log_error "app.asar.unpacked/$_unpacked_rel is not executable after the repack"
        _unpacked_missing=1
    fi
done < "$UPSTREAM_UNPACKED_LIST"
[ "$_unpacked_missing" -eq 0 ] || exit 1
log_info "app.asar.unpacked: $(wc -l < "$UPSTREAM_UNPACKED_LIST") upstream file(s) kept unpacked"
rm -rf "$APP_DIR/app.asar.contents"
rm -rf "$TREE_DIR/resources/app.asar" "$TREE_DIR/resources/app.asar.unpacked"
mv "$APP_DIR/app.asar" "$TREE_DIR/resources/app.asar"
if [ -d "$APP_DIR/app.asar.unpacked" ]; then
    mv "$APP_DIR/app.asar.unpacked" "$TREE_DIR/resources/app.asar.unpacked"
fi

# Windows-only tray .ico files are dead weight on Linux.
find "$TREE_DIR/resources" -maxdepth 1 \( -name "*.exe" -o -name "*.dll" -o -name "*.ico" \) -delete 2>/dev/null || true

# Ensure claude-ssh binaries are executable (if shipped)
chmod +x "$TREE_DIR/resources/claude-ssh/claude-ssh-"* 2>/dev/null || true

# Apply ion-dist patches: every `@patch-type: nim-dir` patch targeting
# resources/ion-dist, in basename order like the orchestrator (the SPA has
# content-hashed filenames, so each patch finds its target file by content).
# $ION_DIST_DIR was staged above (an extract of ion-dist.asar, or the upstream
# directory itself on older releases).
mapfile -t ION_DIST_PATCHES < <(
    grep -l '^# @patch-target: resources/ion-dist$' "$PATCHES_DIR"/*/*.nim \
        | xargs -r grep -l '^# @patch-type: nim-dir$' \
        | awk -F/ '{print $NF "\t" $0}' | LC_ALL=C sort | cut -f2
)
if [ "${#ION_DIST_PATCHES[@]}" -eq 0 ]; then
    log_error "no ion-dist (nim-dir) patches found under $PATCHES_DIR"
    exit 1
fi
log_info "Applying ${#ION_DIST_PATCHES[@]} ion-dist patch(es)..."
for src in "${ION_DIST_PATCHES[@]}"; do
    bin="${src%.nim}"
    if [ ! -x "$bin" ]; then
        log_error "ion-dist patch binary not compiled: $bin (cd patches && make)"
        exit 1
    fi
    if ! "$bin" "$ION_DIST_DIR"; then
        log_error "ion-dist patch failed: $(basename "$src")"
        exit 1
    fi
done

# Repack the patched SPA to upstream's own path (resources/ion-dist.asar) so the
# tree stays verbatim apart from the archive's contents. No --unpack: upstream
# ships none (guarded above). Electron's asar integrity fuse does not cover this
# archive on Linux and nothing in the main bundle hash-checks it; @electron/asar
# writes fresh per-file integrity entries into the header anyway.
if [ "$ION_FORMAT" = asar ]; then
    log_info "Repacking ion-dist.asar..."
    ION_FILES="$(find "$ION_DIST_DIR" -type f | wc -l)"
    rm -f "$WORK_DIR/ion-dist.asar"
    asar pack "$ION_DIST_DIR" "$WORK_DIR/ion-dist.asar"
    # Read the new archive back: it must list index.html and every staged file,
    # and flag nothing as unpacked. `asar list --is-pack` prints
    # "pack   : /path" or "unpack : /path" per entry (directories included).
    ION_LIST="$WORK_DIR/ion-dist.list"
    if ! asar list --is-pack "$WORK_DIR/ion-dist.asar" > "$ION_LIST"; then
        log_error "repacked ion-dist.asar is not readable by asar"
        exit 1
    fi
    if grep -q '^unpack ' "$ION_LIST"; then
        log_error "repacked ion-dist.asar flags unpacked files (none expected)"
        exit 1
    fi
    if ! grep -qx 'pack *: /index.html' "$ION_LIST"; then
        log_error "repacked ion-dist.asar has no /index.html"
        exit 1
    fi
    ION_MISSING="$(LC_ALL=C comm -23 \
        <(cd "$ION_DIST_DIR" && find . -type f | sed 's|^\.||' | LC_ALL=C sort) \
        <(sed -n 's/^pack *: //p' "$ION_LIST" | LC_ALL=C sort) | wc -l)"
    if [ "$ION_MISSING" -ne 0 ]; then
        log_error "repacked ion-dist.asar is missing $ION_MISSING of $ION_FILES staged files"
        exit 1
    fi
    mv -f "$WORK_DIR/ion-dist.asar" "$ION_ASAR"
    if [ -L "$ION_ASAR" ] || [ ! -f "$ION_ASAR" ]; then
        log_error "resources/ion-dist.asar is not a regular file after the repack"
        exit 1
    fi
    rm -rf "$ION_DIST_DIR" "$ION_LIST"
    log_info "ion-dist.asar repacked: $ION_FILES files, $(du -h "$ION_ASAR" | cut -f1)"
fi

# ─────────────────────────────────────────────────────────────────────────────
# Step 4: Assemble the tarball (claude-desktop/ verbatim tree + icons/ + launcher/ + desktop entry).
# ─────────────────────────────────────────────────────────────────────────────
log_info "Creating tarball structure..."
TARBALL_DIR="$WORK_DIR/tarball"
mkdir -p "$TARBALL_DIR/icons" "$TARBALL_DIR/launcher"
mv "$TREE_DIR" "$TARBALL_DIR/claude-desktop"
TREE_DIR="$TARBALL_DIR/claude-desktop"

# Launcher script
cp "$SCRIPT_DIR/claude-desktop-launcher.sh" "$TARBALL_DIR/launcher/claude-desktop"
chmod +x "$TARBALL_DIR/launcher/claude-desktop"

# Bundle kwin-portal-bridge into resources/ (= process.resourcesPath) for KDE Wayland
# Computer Use. STAYS — Computer Use is a kept feature.
if [ -n "${KWIN_PORTAL_BRIDGE_BIN:-}" ] && [ -f "${KWIN_PORTAL_BRIDGE_BIN:-}" ]; then
    log_info "Bundling kwin-portal-bridge from $KWIN_PORTAL_BRIDGE_BIN"
    cp "$KWIN_PORTAL_BRIDGE_BIN" "$TREE_DIR/resources/kwin-portal-bridge"
    chmod +x "$TREE_DIR/resources/kwin-portal-bridge"
elif [ "$HOST_BUILD_OK" != 1 ] && [ -d "$PROJECT_DIR/../computer-use/kwin-portal-bridge" ]; then
    log_warn "kwin-portal-bridge: host is $HOST_ARCH but the .deb is $DEB_ARCH - not building from source (pass KWIN_PORTAL_BRIDGE_BIN built for $RUST_ARCH)"
elif command -v cargo &>/dev/null && [ -d "$PROJECT_DIR/../computer-use/kwin-portal-bridge" ]; then
    log_info "Building kwin-portal-bridge from source..."
    if (cd "$PROJECT_DIR/../computer-use/kwin-portal-bridge" && cargo build --release 2>&1 | tail -3); then
        cp "$PROJECT_DIR/../computer-use/kwin-portal-bridge/target/release/kwin-portal-bridge" "$TREE_DIR/resources/kwin-portal-bridge"
        chmod +x "$TREE_DIR/resources/kwin-portal-bridge"
        log_info "kwin-portal-bridge built and bundled"
    else
        log_warn "kwin-portal-bridge build failed — skipping (KDE Wayland Computer Use will require manual install)"
    fi
else
    log_warn "kwin-portal-bridge not available — skipping (KDE Wayland Computer Use will require manual install)"
fi

# Bundle x11-bridge into resources/ (= process.resourcesPath) for X11 / XWayland
# Computer Use. First-party replacement for xdotool/scrot/import/wmctrl on X11.
# We bundle the static MUSL build so it runs across distros regardless of glibc.
X11_BRIDGE_MUSL_REL="target/$RUST_MUSL_TARGET/release/x11-bridge"
X11_BRIDGE_SRC_DIR="$PROJECT_DIR/../computer-use/x11-bridge"
if [ -n "${X11_BRIDGE_BIN:-}" ] && [ -f "${X11_BRIDGE_BIN:-}" ]; then
    log_info "Bundling x11-bridge from $X11_BRIDGE_BIN"
    cp "$X11_BRIDGE_BIN" "$TREE_DIR/resources/x11-bridge"
    chmod +x "$TREE_DIR/resources/x11-bridge"
elif command -v cargo &>/dev/null && [ -d "$X11_BRIDGE_SRC_DIR" ]; then
    log_info "Building x11-bridge (static musl, $RUST_MUSL_TARGET) from source ($X11_BRIDGE_SRC_DIR)..."
    if (cd "$X11_BRIDGE_SRC_DIR" && cargo build --release --target "$RUST_MUSL_TARGET" 2>&1 | tail -3); then
        cp "$X11_BRIDGE_SRC_DIR/$X11_BRIDGE_MUSL_REL" "$TREE_DIR/resources/x11-bridge"
        chmod +x "$TREE_DIR/resources/x11-bridge"
        log_info "x11-bridge built and bundled"
    else
        log_warn "x11-bridge build failed — skipping (X11 Computer Use will require manual install)"
    fi
else
    log_warn "x11-bridge not available — skipping (X11 Computer Use will require manual install)"
fi
# The bundled x11-bridge must have what this app relies on on X11 (issue
# #327): doctor capabilities.screenshot_mask_ignore and compositing. An older
# bridge passes everything else but keeps the glow off on every X11 session
# and blanks masked screenshots under the teach overlay. Same check as CI's
# bridge contract step (scripts/check-bridge-contract.sh).
if [ -f "$TREE_DIR/resources/x11-bridge" ]; then
    if ! bash "$SCRIPT_DIR/check-bridge-contract.sh" --x11-caps "$TREE_DIR/resources/x11-bridge"; then
        log_error "the bundled x11-bridge is older than this app needs - rebuild it from the current x11-bridge source"
        exit 1
    fi
fi

# Bundle wlroots-bridge into resources/ (= process.resourcesPath) for wlroots
# Wayland (Sway/Hyprland/Niri) Computer Use. First-party replacement for
# ydotool/grim/hyprctl/swaymsg+jq/niri on wlroots sessions. Static MUSL build
# so it runs across distros regardless of glibc (incl. NixOS).
WLROOTS_BRIDGE_MUSL_REL="target/$RUST_MUSL_TARGET/release/wlroots-bridge"
WLROOTS_BRIDGE_SRC_DIR="$PROJECT_DIR/../computer-use/wlroots-bridge"
if [ -n "${WLROOTS_BRIDGE_BIN:-}" ] && [ -f "${WLROOTS_BRIDGE_BIN:-}" ]; then
    log_info "Bundling wlroots-bridge from $WLROOTS_BRIDGE_BIN"
    cp "$WLROOTS_BRIDGE_BIN" "$TREE_DIR/resources/wlroots-bridge"
    chmod +x "$TREE_DIR/resources/wlroots-bridge"
elif command -v cargo &>/dev/null && [ -d "$WLROOTS_BRIDGE_SRC_DIR" ]; then
    log_info "Building wlroots-bridge (static musl, $RUST_MUSL_TARGET) from source ($WLROOTS_BRIDGE_SRC_DIR)..."
    if (cd "$WLROOTS_BRIDGE_SRC_DIR" && cargo build --release --target "$RUST_MUSL_TARGET" 2>&1 | tail -3); then
        cp "$WLROOTS_BRIDGE_SRC_DIR/$WLROOTS_BRIDGE_MUSL_REL" "$TREE_DIR/resources/wlroots-bridge"
        chmod +x "$TREE_DIR/resources/wlroots-bridge"
        log_info "wlroots-bridge built and bundled"
    else
        log_warn "wlroots-bridge build failed — skipping (wlroots Wayland Computer Use will require manual install)"
    fi
else
    log_warn "wlroots-bridge not available — skipping (wlroots Wayland Computer Use will require manual install)"
fi
# The bundled wlroots-bridge must report how it masks (issue #329): doctor
# screenshot_mask_mode / screenshot_mask_protocol and the per-window
# shown / reason / coveredBy report. An older bridge passes everything else,
# but on Hyprland its masked screenshots cut the approved window away under a
# full-output layer. Same check as CI's bridge contract step.
if [ -f "$TREE_DIR/resources/wlroots-bridge" ]; then
    if ! bash "$SCRIPT_DIR/check-bridge-contract.sh" --wlroots-caps "$TREE_DIR/resources/wlroots-bridge"; then
        log_error "the bundled wlroots-bridge is older than this app needs - rebuild it from the current wlroots-bridge source"
        exit 1
    fi
fi

# Bundle gnome-portal-bridge into resources/ (= process.resourcesPath) for GNOME
# Wayland Computer Use. First-party replacement for ydotool + the portal-python/
# gnome-screenshot/gdbus screenshot cascade. Glibc-dynamic (links libpipewire),
# floor 2.39 (ubuntu:noble; needs PipeWire >= 1.0.5 at runtime) - NOT usable as-is
# on NixOS (mirrors kwin-portal-bridge).
GNOME_PORTAL_BRIDGE_REL="target/release/gnome-portal-bridge"
GNOME_PORTAL_BRIDGE_SRC_DIR="$PROJECT_DIR/../computer-use/gnome-portal-bridge"
if [ -n "${GNOME_PORTAL_BRIDGE_BIN:-}" ] && [ -f "${GNOME_PORTAL_BRIDGE_BIN:-}" ]; then
    log_info "Bundling gnome-portal-bridge from $GNOME_PORTAL_BRIDGE_BIN"
    cp "$GNOME_PORTAL_BRIDGE_BIN" "$TREE_DIR/resources/gnome-portal-bridge"
    chmod +x "$TREE_DIR/resources/gnome-portal-bridge"
elif [ "$HOST_BUILD_OK" != 1 ] && [ -d "$GNOME_PORTAL_BRIDGE_SRC_DIR" ]; then
    log_warn "gnome-portal-bridge: host is $HOST_ARCH but the .deb is $DEB_ARCH - not building from source (pass GNOME_PORTAL_BRIDGE_BIN built for $RUST_ARCH)"
elif command -v cargo &>/dev/null && [ -d "$GNOME_PORTAL_BRIDGE_SRC_DIR" ]; then
    log_info "Building gnome-portal-bridge from source ($GNOME_PORTAL_BRIDGE_SRC_DIR)..."
    if (cd "$GNOME_PORTAL_BRIDGE_SRC_DIR" && cargo build --release 2>&1 | tail -3); then
        cp "$GNOME_PORTAL_BRIDGE_SRC_DIR/$GNOME_PORTAL_BRIDGE_REL" "$TREE_DIR/resources/gnome-portal-bridge"
        chmod +x "$TREE_DIR/resources/gnome-portal-bridge"
        log_info "gnome-portal-bridge built and bundled"
    else
        log_warn "gnome-portal-bridge build failed — skipping (GNOME Wayland Computer Use will require manual install)"
    fi
else
    log_warn "gnome-portal-bridge not available — skipping (GNOME Wayland Computer Use will require manual install)"
fi

# Quick write on Wayland (issue #394) runs in these bridges. An older one passes
# the checks above, and Quick write would be missing without a word. A bridge
# that was not bundled was already warned about where it is bundled.
for qw_bridge in wlroots-bridge kwin-portal-bridge gnome-portal-bridge x11-bridge; do
    [ -f "$TREE_DIR/resources/$qw_bridge" ] || continue
    if ! bash "$SCRIPT_DIR/check-bridge-contract.sh" --quick-write "$TREE_DIR/resources/$qw_bridge"; then
        log_error "the bundled $qw_bridge does not support Quick write on Wayland - rebuild it from the current $qw_bridge source, or pass a current binary (for example from the latest release package) in its *_BRIDGE_BIN variable"
        exit 1
    fi
done

# Opt-in device access, shipped DISABLED next to upstream's resources/linux-mime/:
#   - TPM (cloud Cowork / Dispatch Computer Use; the device identity key lives in
#     /dev/tpmrm0): a udev rule and cdb-tpm-access, which links it into
#     /etc/udev/rules.d;
#   - KVM (local Cowork VM: /dev/kvm + /dev/vhost-vsock): a udev rule, a
#     modules-load file for vhost_vsock, and cdb-kvm-access, which links both
#     into /etc/udev/rules.d and /etc/modules-load.d;
#   - cdb-cowork-access, which runs one or both of the two helpers above, so
#     that one password is enough.
# Each helper runs as root through pkexec or sudo; their polkit actions are also
# installed to /usr/share/polkit-1/actions/ by deb/rpm/pacman. No package
# scriptlet touches any of them.
UDEV_SRC_DIR="$PROJECT_DIR/packaging/udev"
UDEV_DST_DIR="$TREE_DIR/resources/linux-udev"
UDEV_HELPERS="cdb-tpm-access cdb-kvm-access cdb-cowork-access"
UDEV_DATA="70-claude-desktop-extra-tpm.rules 70-claude-desktop-extra-kvm.rules claude-desktop-extra-vsock.conf"
if [ -e "$UDEV_DST_DIR" ]; then
    log_error "upstream now ships resources/linux-udev/ - re-audit before overlaying our device access files"
    exit 1
fi
for f in $UDEV_HELPERS $UDEV_DATA; do
    if [ ! -f "$UDEV_SRC_DIR/$f" ]; then
        log_error "packaging/udev/$f missing"
        exit 1
    fi
done
for h in tpm kvm cowork; do
    if ! grep -qF "<annotate key=\"org.freedesktop.policykit.exec.path\">/usr/lib/claude-desktop/resources/linux-udev/cdb-$h-access</annotate>" \
            "$UDEV_SRC_DIR/io.github.patrickjaja.claude-desktop-extra.$h-access.policy"; then
        log_error "packaging/udev/io.github.patrickjaja.claude-desktop-extra.$h-access.policy: missing, or exec.path is not the installed helper path"
        exit 1
    fi
done
install -d -m 0755 "$UDEV_DST_DIR"
for f in $UDEV_DATA io.github.patrickjaja.claude-desktop-extra.tpm-access.policy io.github.patrickjaja.claude-desktop-extra.kvm-access.policy io.github.patrickjaja.claude-desktop-extra.cowork-access.policy; do
    install -m 0644 "$UDEV_SRC_DIR/$f" "$UDEV_DST_DIR/$f"
done
for h in $UDEV_HELPERS; do
    install -m 0755 "$UDEV_SRC_DIR/$h" "$UDEV_DST_DIR/$h"
    if command -v shellcheck &>/dev/null; then
        if ! shellcheck -S error "$UDEV_DST_DIR/$h"; then
            log_error "$h failed shellcheck - fix packaging/udev/$h"
            exit 1
        fi
    fi
done
log_info "Bundled TPM + KVM access rules, helpers and polkit actions (resources/linux-udev/, disabled)"

# Every ELF in the shipped tree (upstream's and the bridges we just added) must
# match the .deb's arch. Hard failure: a foreign binary is dead weight at best
# and a confusing runtime error at worst.
log_info "Checking ELF architecture of the tree ($DEB_ARCH)..."
if ! check_tree_elf_arch "$TREE_DIR" "$DEB_ARCH"; then
    log_error "ELF architecture mismatch in the tree - refusing to build a $DEB_ARCH tarball"
    exit 1
fi

# Validate launcher with shellcheck (catches shebang issues, syntax errors, common bugs)
if command -v shellcheck &>/dev/null; then
    if ! shellcheck -S error "$TARBALL_DIR/launcher/claude-desktop"; then
        log_error "Launcher failed shellcheck — fix scripts/claude-desktop-launcher.sh"
        exit 1
    fi
    log_info "Launcher passed shellcheck"
else
    log_warn "shellcheck not installed — skipping launcher validation"
fi

# Upstream files the packagers install out of resources/.
for f in gnome-search-provider/com.anthropic.Claude.search-provider.ini \
         gnome-search-provider/com.anthropic.Claude.SearchProvider.service \
         gnome-search-provider/searchProvider.js \
         linux-mime/com.anthropic.Claude.xml; do
    if [ ! -f "$TREE_DIR/resources/$f" ]; then
        log_error "resources/$f missing - upstream layout changed; re-audit"
        exit 1
    fi
done
if ! grep -qx 'Exec=/usr/bin/gjs -m /usr/lib/claude-desktop/resources/gnome-search-provider/searchProvider.js' \
        "$TREE_DIR/resources/gnome-search-provider/com.anthropic.Claude.SearchProvider.service"; then
    log_error "search provider .service Exec line changed upstream - re-audit"
    exit 1
fi
log_info "Checked resources/: 3 GNOME search provider files, the MIME types XML and the search provider Exec line"

# Validate the Arch package's .desktop entry (shipped at the tarball root).
DESKTOP_SRC="$PROJECT_DIR/packaging/arch/com.anthropic.Claude.desktop"
if [ ! -f "$DESKTOP_SRC" ]; then
    log_error "$DESKTOP_SRC not found"
    exit 1
fi
if command -v desktop-file-validate &>/dev/null; then
    DESKTOP_WARNINGS=$(desktop-file-validate "$DESKTOP_SRC" 2>&1 | grep -c "warning:" || true)
    if [ "$DESKTOP_WARNINGS" -gt 0 ]; then
        log_error ".desktop file has validation warnings:"
        desktop-file-validate "$DESKTOP_SRC" 2>&1 | grep "warning:" >&2
        exit 1
    fi
    log_info ".desktop file passed validation"
else
    log_warn "desktop-file-validate not installed - skipping .desktop validation"
fi
# The Arch package installs the desktop entry from the tarball root.
install -m 0644 "$DESKTOP_SRC" "$TARBALL_DIR/com.anthropic.Claude.desktop"

# Icons: the .deb ships pre-rendered PNGs at every size under
# usr/share/icons/hicolor/. Mirror that tree into icons/hicolor/ so each
# packager installs all of them; a panel asking for 16x16 gets the file made
# for it instead of a downscaled 256x256.
HICOLOR_SRC="$DATA_DIR/usr/share/icons/hicolor"
ICON_DST="$TARBALL_DIR/icons/hicolor/256x256/apps/claude-desktop.png"
ICON_COUNT=0
if [ -d "$HICOLOR_SRC" ]; then
    while IFS= read -r icon_src; do
        icon_dst="$TARBALL_DIR/icons/hicolor/${icon_src#"$HICOLOR_SRC"/}"
        mkdir -p "$(dirname "$icon_dst")"
        cp "$icon_src" "$icon_dst"
        ICON_COUNT=$((ICON_COUNT + 1))
    done < <(find "$HICOLOR_SRC" -type f -name 'claude-desktop.png' | sort)
fi
if [ "$ICON_COUNT" -gt 0 ]; then
    log_info "Bundled $ICON_COUNT icon size(s) from the .deb"
else
    # Fallback: resources/icon.png (large), resized if ImageMagick is present.
    ICON_FALLBACK="$RES_DIR/icon.png"
    mkdir -p "$(dirname "$ICON_DST")"
    if [ -f "$ICON_FALLBACK" ] && command -v magick &>/dev/null; then
        magick "$ICON_FALLBACK" -resize 256x256 "$ICON_DST"
    elif [ -f "$ICON_FALLBACK" ] && command -v convert &>/dev/null; then
        convert "$ICON_FALLBACK" -resize 256x256 "$ICON_DST"
    elif [ -f "$ICON_FALLBACK" ]; then
        cp "$ICON_FALLBACK" "$ICON_DST"
    else
        log_warn "Icon source not found — package will ship without an icon"
    fi
fi

# Upstream license notice: the official .deb ships it at
# usr/share/doc/claude-desktop/copyright. Put it at the tarball root so every
# packager (PKGBUILD, deb, rpm, appimage, nix) can install it as the package's
# license file. Hard requirement — if upstream ever drops it, investigate.
COPYRIGHT_SRC="$DATA_DIR/usr/share/doc/claude-desktop/copyright"
if [ ! -f "$COPYRIGHT_SRC" ]; then
    log_error "Upstream copyright file not found at $COPYRIGHT_SRC — the official .deb layout changed; re-audit"
    exit 1
fi
cp "$COPYRIGHT_SRC" "$TARBALL_DIR/copyright"

# ─────────────────────────────────────────────────────────────────────────────
# Step 5: Optional Electron smoke test (boots the finished tree; Electron
# auto-loads the exe-adjacent resources/app.asar — no argv asar).
# ─────────────────────────────────────────────────────────────────────────────
if [ "${SKIP_SMOKE_TEST:-0}" = "1" ]; then
    log_warn "Skipping smoke test (SKIP_SMOKE_TEST=1)"
elif command -v xvfb-run &>/dev/null; then
    log_info "Running Electron smoke test (bundled Electron)..."
    # chrome-sandbox is not yet SUID root here (packaging sets 4755), so skip
    # that check — the smoke test runs with --no-sandbox.
    if ! SKIP_SANDBOX_CHECK=1 "$SCRIPT_DIR/smoke-test.sh" "$TREE_DIR/claude"; then
        log_error "Smoke test FAILED - the patched app crashes on startup"
        exit 1
    fi
else
    log_warn "Skipping smoke test (install xorg-server-xvfb to enable)"
fi

if [ "${SKIP_TARBALL:-0}" = "1" ]; then
    rm -rf "$WORK_DIR"
    echo ""
    log_info "Build complete (SKIP_TARBALL=1 - skipped tar/gzip packaging)!"
    echo "  Version:  $VERSION"
    echo "  Arch:     $DEB_ARCH"
    echo "  Electron: ${ELECTRON_VERSION:-unknown}"
    exit 0
fi

# Create the tarball. amd64 → no suffix; arm64 → -aarch64 (matches PKGBUILD/Nix/release naming).
case "$DEB_ARCH" in
    arm64)  TARBALL_FILE="$OUTPUT_DIR/claude-desktop-${VERSION}-${PKGREL}-linux-aarch64.tar.gz" ;;
    amd64)  TARBALL_FILE="$OUTPUT_DIR/claude-desktop-${VERSION}-${PKGREL}-linux.tar.gz" ;;
    *)      TARBALL_FILE="$OUTPUT_DIR/claude-desktop-${VERSION}-${PKGREL}-linux-${DEB_ARCH}.tar.gz" ;;
esac
log_info "Creating tarball: $TARBALL_FILE"

# SOURCE_DATE_EPOCH pins every mtime tar records. When unset, derive it from the
# newest file mtime in the upstream tree — Anthropic stamps those into the .deb,
# so it is constant for a given input .deb. Restricted to -type f: tar leaves the
# mtime of the directory it extracts INTO at creation time, so counting
# directories reads back the build clock. The `|| true` keeps a failed pipeline
# from aborting the assignment under `set -e`, so the fallback stays reachable.
if [ -z "${SOURCE_DATE_EPOCH:-}" ]; then
    SOURCE_DATE_EPOCH="$(find "$DATA_DIR" -type f -printf '%T@\n' 2>/dev/null | cut -d. -f1 | sort -n | tail -1 || true)"
    [[ "$SOURCE_DATE_EPOCH" =~ ^[0-9]+$ ]] || SOURCE_DATE_EPOCH=0
fi
export SOURCE_DATE_EPOCH
log_info "SOURCE_DATE_EPOCH: $SOURCE_DATE_EPOCH"

# pigz and gzip emit different byte streams for identical input, so the
# compressor is pinned. CLAUDE_ALLOW_PIGZ=1 trades byte-identical output for
# speed on local builds.
if [ "${CLAUDE_ALLOW_PIGZ:-0}" = "1" ] && command -v pigz &>/dev/null; then
    GZIP_PROG="pigz"
    log_warn "Using pigz (CLAUDE_ALLOW_PIGZ=1) - output is NOT byte-reproducible"
else
    GZIP_PROG="gzip"
fi

# --sort=name fixes entry order, which otherwise follows readdir and varies by
# filesystem. --mtime and the ownership flags strip the build environment.
# gzip -n omits the source filename and timestamp from the gzip header.
TAR_FILE="${TARBALL_FILE%.gz}"
( cd "$TARBALL_DIR" && tar \
    --sort=name \
    --format=gnu \
    --owner=0 --group=0 --numeric-owner \
    --mtime="@$SOURCE_DATE_EPOCH" \
    -cf "$TAR_FILE" claude-desktop/ icons/ launcher/ copyright com.anthropic.Claude.desktop )

# Hash the uncompressed layer too: when this matches across two builds but the
# .gz does not, the divergence is in the compressor rather than the tree.
TAR_SHA256="$(sha256sum "$TAR_FILE" | cut -d' ' -f1)"

# Compress to a temporary name and rename on success, so a failure never leaves
# a truncated archive at the path every packager reads by glob.
"$GZIP_PROG" -n -9 -c "$TAR_FILE" > "$TARBALL_FILE.partial"
mv "$TARBALL_FILE.partial" "$TARBALL_FILE"
rm -f "$TAR_FILE"

# Calculate SHA256
SHA256=$(sha256sum "$TARBALL_FILE" | cut -d' ' -f1)

# Clean up work directory
rm -rf "$WORK_DIR"

# Output results
echo ""
log_info "Build complete!"
echo "  Version:  $VERSION"
echo "  Arch:     $DEB_ARCH"
echo "  Electron: ${ELECTRON_VERSION:-unknown}"
echo "  Tarball:  $TARBALL_FILE"
echo "  SHA256:   $SHA256"
echo "  TAR SHA:  $TAR_SHA256"
echo "  EPOCH:    $SOURCE_DATE_EPOCH"

# Write metadata file for CI / orchestrators
cat > "$OUTPUT_DIR/build-info.txt" << EOF
VERSION="$VERSION"
TARBALL="$TARBALL_FILE"
SHA256="$SHA256"
TAR_SHA256="$TAR_SHA256"
SOURCE_DATE_EPOCH="$SOURCE_DATE_EPOCH"
ARCH="$DEB_ARCH"
DEB_VERSION="$VERSION"
ELECTRON_VERSION="${ELECTRON_VERSION:-unknown}"
EOF
