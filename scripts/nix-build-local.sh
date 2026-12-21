#!/usr/bin/env bash
#
# Build the Nix package from a LOCAL release tarball and print its out path.
#
# packaging/nix/package.nix fetches the last PUBLISHED release (version, pkgrel
# and hash move only after a green release), so `nix build .#claude-desktop`
# checks the previous tarball. This builds the flake against the tarball you
# pass, which is what the release will ship, so the Electron major check in
# package.nix compares the right claude-desktop/version.
#
# Usage: scripts/nix-build-local.sh [--in-place] <claude-desktop-X.Y.Z-N-linux.tar.gz>
#   default     build from a temporary copy of flake.nix, flake.lock and
#               packaging/; the working tree stays untouched.
#   --in-place  rewrite packaging/nix/package.nix in the working tree (CI's
#               test-nix job, whose later steps evaluate that tree).
# stdout: the out path only; build logs go to stderr.
set -euo pipefail

IN_PLACE=0
if [ "${1:-}" = "--in-place" ]; then
    IN_PLACE=1
    shift
fi
TARBALL_ARG="${1:-}"
if [ -z "$TARBALL_ARG" ] || [ ! -f "$TARBALL_ARG" ]; then
    echo "usage: $0 [--in-place] <claude-desktop-X.Y.Z-N-linux.tar.gz>" >&2
    exit 2
fi
TARBALL="$(realpath "$TARBALL_ARG")"
# Written into package.nix as a Nix path literal: no quoting is possible there.
if [[ ! "$TARBALL" =~ ^/[A-Za-z0-9._+/-]+$ ]]; then
    echo "ERROR: tarball path '$TARBALL' has characters a Nix path literal cannot hold" >&2
    exit 2
fi
NAME="$(basename "$TARBALL")"
if [[ ! "$NAME" =~ ^claude-desktop-([0-9]+\.[0-9]+\.[0-9]+)-([1-9][0-9]*)-linux\.tar\.gz$ ]]; then
    echo "ERROR: '$NAME' is not claude-desktop-<X.Y.Z>-<pkgrel>-linux.tar.gz (the x86_64 release tarball)" >&2
    exit 2
fi
VERSION="${BASH_REMATCH[1]}"
PKGREL="${BASH_REMATCH[2]}"

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK=""
cleanup() { if [ -n "$WORK" ]; then rm -rf "$WORK"; fi; }
trap cleanup EXIT

if [ "$IN_PLACE" = 1 ]; then
    FLAKE_DIR="$REPO"
    FLAKE_REF="$REPO"
else
    WORK="$(mktemp -d "${TMPDIR:-/tmp}/cdb-nix-build.XXXXXX")"
    FLAKE_DIR="$WORK/src"
    mkdir -p "$FLAKE_DIR"
    cp "$REPO/flake.nix" "$REPO/flake.lock" "$FLAKE_DIR/"
    cp -R "$REPO/packaging" "$FLAKE_DIR/packaging"
    # path: so nix takes the copy as it is (no git repository there).
    FLAKE_REF="path:$FLAKE_DIR"
fi
PKG="$FLAKE_DIR/packaging/nix/package.nix"

HASH="$(nix hash file --type sha256 --sri "$TARBALL")"

sed -i -E "s|version = \"[^\"]+\"|version = \"$VERSION\"|" "$PKG"
sed -i -E "s|pkgrel = \"[0-9]+\"|pkgrel = \"$PKGREL\"|" "$PKG"
sed -i -E "s|hash = \"sha256-[^\"]+\"|hash = \"$HASH\"|" "$PKG"
awk -v tarball="$TARBALL" '
  /src = fetchurl \{/ { print "  src = " tarball ";"; skip=1; next }
  skip && /\};/ { skip=0; next }
  !skip' "$PKG" > "$PKG.new"
mv "$PKG.new" "$PKG"

# Each rewrite must have landed: a silently unmatched sed would build the
# published tarball instead and prove nothing about this one.
grep -qF "version = \"$VERSION\";" "$PKG" || { echo "ERROR: version not set in $PKG" >&2; exit 1; }
grep -qF "pkgrel = \"$PKGREL\";" "$PKG" || { echo "ERROR: pkgrel not set in $PKG" >&2; exit 1; }
grep -qF "hash = \"$HASH\";" "$PKG" || { echo "ERROR: hash not set in $PKG" >&2; exit 1; }
grep -qF "  src = $TARBALL;" "$PKG" || { echo "ERROR: src not pointed at $TARBALL in $PKG" >&2; exit 1; }
if grep -q 'fetchurl {' "$PKG"; then
    echo "ERROR: $PKG still fetches src" >&2
    exit 1
fi

echo "nix-build-local: building $VERSION-$PKGREL from $TARBALL ($HASH)" >&2
OUT="$(NIXPKGS_ALLOW_UNFREE=1 nix build "$FLAKE_REF#claude-desktop" --no-link --print-build-logs --print-out-paths --impure)"
if [[ ! "$OUT" =~ ^/nix/store/[^[:space:]]+$ ]]; then
    echo "ERROR: nix build printed '$OUT', not one store path" >&2
    exit 1
fi
echo "$OUT"
