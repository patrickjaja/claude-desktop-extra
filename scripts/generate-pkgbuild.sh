#!/bin/bash
#
# Generate PKGBUILD from template (printed to stdout)
#
# Usage: ./scripts/generate-pkgbuild.sh <version> <sha256sum> [source_override] [pkgrel]
#
# Without source_override the PKGBUILD derives its release URLs from pkgver and
# _upstreamrel (= pkgrel). An override (local builds: file://...tar.gz) replaces
# both source lines; the aarch64 one comes from DOWNLOAD_URL_AARCH64 or is
# derived from the override.
#
# Electron is no longer a separate source — it ships inside the pre-patched tarball
# (extracted from the official Linux .deb), so there are no Electron version/shasum
# placeholders to fill anymore.
#
set -euo pipefail

VERSION="${1:-}"
SHA256SUM="${2:-}"
SOURCE_OVERRIDE="${3:-}"
PKGREL="${4:-1}"

if [ -z "$VERSION" ]; then
    echo "Usage: $0 <version> <sha256sum> [source_override] [pkgrel]" >&2
    echo "" >&2
    echo "Arguments:" >&2
    echo "  version          Package version (e.g., 1.17377.0)" >&2
    echo "  sha256sum        SHA256 checksum of the tarball" >&2
    echo "  source_override  Tarball location instead of the GitHub release URL" >&2
    echo "  pkgrel           Package and GitHub release number (default: 1)" >&2
    exit 1
fi

if [[ ! $VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    echo "Error: version '$VERSION' is not in X.Y.Z form" >&2
    exit 1
fi
if [[ ! $PKGREL =~ ^[1-9][0-9]*$ ]]; then
    echo "Error: pkgrel '$PKGREL' is not a positive integer" >&2
    exit 1
fi

if [ -z "$SHA256SUM" ]; then
    SHA256SUM="SKIP"
fi
SHA256SUM_AARCH64="${SHA256SUM_AARCH64:-SKIP}"

# GITHUB_REPOSITORY is set by CI (owner/repo) and auto-flips when the GitHub
# repository is renamed; the default stays the current name for local runs.
GITHUB_REPO="${GITHUB_REPOSITORY:-patrickjaja/claude-desktop-extra}"

# Find the template
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
TEMPLATE_FILE="$PROJECT_DIR/packaging/arch/PKGBUILD.template"

if [ ! -f "$TEMPLATE_FILE" ]; then
    echo "Error: PKGBUILD.template not found at $TEMPLATE_FILE" >&2
    exit 1
fi

# Generate PKGBUILD by substituting placeholders
PKGBUILD_CONTENT=$(sed \
    -e "s/{{VERSION}}/$VERSION/g" \
    -e "s/{{PKGREL}}/$PKGREL/g" \
    -e "s/{{UPSTREAMREL}}/$PKGREL/g" \
    -e "s|{{GITHUB_REPO}}|$GITHUB_REPO|g" \
    -e "s/{{SHA256SUM}}/$SHA256SUM/g" \
    -e "s/{{SHA256SUM_AARCH64}}/$SHA256SUM_AARCH64/g" \
    "$TEMPLATE_FILE")

if [ -n "$SOURCE_OVERRIDE" ]; then
    SOURCE_OVERRIDE_AARCH64="${DOWNLOAD_URL_AARCH64:-${SOURCE_OVERRIDE/-linux.tar.gz/-linux-aarch64.tar.gz}}"
    # The download name before "::" keeps makepkg's cache key stable. ${pkgver}
    # and ${_upstreamrel} are literal text in the PKGBUILD. awk reads the values
    # from the environment, so no character in a path needs escaping.
    # shellcheck disable=SC2016
    PKGBUILD_CONTENT=$(
        SRC_X86_64='source_x86_64=("claude-desktop-${pkgver}-${_upstreamrel}-linux.tar.gz::'"$SOURCE_OVERRIDE"'")' \
        SRC_AARCH64='source_aarch64=("claude-desktop-${pkgver}-${_upstreamrel}-linux-aarch64.tar.gz::'"$SOURCE_OVERRIDE_AARCH64"'")' \
        awk '
            /^source_x86_64=/  { print ENVIRON["SRC_X86_64"];  x86++; next }
            /^source_aarch64=/ { print ENVIRON["SRC_AARCH64"]; arm++; next }
            { print }
            END { if (x86 != 1 || arm != 1) exit 1 }
        ' <<< "$PKGBUILD_CONTENT"
    ) || {
        echo "Error: could not replace both source lines with the override" >&2
        exit 1
    }
fi

if [[ $PKGBUILD_CONTENT == *'{{'* ]]; then
    echo "Error: unfilled placeholder left in the PKGBUILD" >&2
    exit 1
fi
for _var in source_x86_64 sha256sums_x86_64 source_aarch64 sha256sums_aarch64 _upstreamrel; do
    _count=$(grep -c "^${_var}=" <<< "$PKGBUILD_CONTENT" || true)
    if [ "$_count" != 1 ]; then
        echo "Error: expected exactly one '${_var}=' line in the PKGBUILD, found $_count" >&2
        exit 1
    fi
done

printf '%s\n' "$PKGBUILD_CONTENT"
