#!/usr/bin/env bash
# verify-install-channel.sh - install claude-desktop-extra the way a user does,
# from a published channel, and check the version that lands.
#
# Usage (inside a fresh container, as root, repo mounted read-only):
#   verify-install-channel.sh <apt|dnf|pacman|aur|nix|gentoo> <version> <pkgrel> [readme]
#
# The install command is read from README.md, never duplicated here: the
# Quick install table row for apt/dnf/aur/nix, the "signed pacman repository"
# block for pacman. Only what a container lacks compared to a desktop is
# added around it (curl/sudo/gnupg, a non-root user for makepkg, auto-yes).
# `nix run` is swapped for `nix build` since there is no display to launch on.
#
# gentoo runs the bash block of the README's Gentoo section, without --ask.
# The ebuild is in a third party's overlay that follows our releases by up to
# a day: with OLDEST_OK=<version>-<pkgrel> an older installed version passes
# with a NOTE while it is at least that one (unset or empty: it fails).
# Sourcing this file only defines the functions (for the offline test).
set -euo pipefail

# The commands of the README's Gentoo section, one per line: the bash block
# between the install-gentoo anchor and the next </details>, without comments,
# empty lines and emerge's --ask. Prints nothing when either is missing.
gentoo_commands() {
  awk '
    /<a id="install-gentoo"><\/a>/ { section = 1; next }
    section && /<\/details>/ { exit }
    section && !code && /^```bash[[:space:]]*$/ {
      if (++blocks > 1) {
        print "README: more than one bash block in the Gentoo section" > "/dev/stderr"
        bad = 1
        exit
      }
      code = 1; next
    }
    code && /^```[[:space:]]*$/ { code = 0; next }
    code
    END { exit bad }
  ' "$1" | sed -E '/^[[:space:]]*(#|$)/d; /^[[:space:]]*emerge /s/ --ask( |$)/\1/g'
}

# A Gentoo version as ours: 20.3155.2 -> 20.3155.2-1, 20.3155.1_p5 ->
# 20.3155.1-5. An ebuild revision (-rN) changes neither number.
gentoo_to_release() {
  [[ "$1" =~ ^([0-9]+\.[0-9]+\.[0-9]+)(_p([0-9]+))?(-r[0-9]+)?$ ]] || return 1
  printf '%s-%s' "${BASH_REMATCH[1]}" "${BASH_REMATCH[3]:-1}"
}

# -1, 0 or 1: <a.b.c-pkgrel> $1 against $2, number by number.
release_cmp() {
  local -a a b
  local i
  IFS='.-' read -ra a <<<"$1"
  IFS='.-' read -ra b <<<"$2"
  for i in 0 1 2 3; do
    if ((10#${a[i]} < 10#${b[i]})); then echo -1; return; fi
    if ((10#${a[i]} > 10#${b[i]})); then echo 1; return; fi
  done
  echo 0
}

# Is installed version $1 acceptable when $2 is expected? Returns 0 or 3.
# OLDEST_OK is the oldest acceptable version while the overlay is behind.
gentoo_version_verdict() {
  case "$(release_cmp "$1" "$2")" in
    0) ;;
    1) echo "NOTE: gentoo installed $1, newer than the expected $2" ;;
    *)
      if [ -z "${OLDEST_OK:-}" ] || [ "$(release_cmp "$1" "$OLDEST_OK")" = -1 ]; then
        echo "FAIL: gentoo installed $1, expected $2${OLDEST_OK:+ (oldest accepted: $OLDEST_OK)}" >&2
        return 3
      fi
      echo "NOTE: gentoo installed $1, expected $2: the overlay follows a release by up to a day"
      ;;
  esac
}

[ "${BASH_SOURCE[0]}" = "$0" ] || return 0

CHANNEL="${1:?channel}"
VERSION="${2:?version}"
PKGREL="${3:?pkgrel}"
README="${4:-$(dirname "$0")/../README.md}"
EXPECTED="${VERSION}-${PKGREL}"

# Third field of the Quick install table row whose first cell starts with $1
# (the cell may go on, e.g. "Arch / Manjaro (Omarchy, ...)").
# `\|` inside a cell is an escaped pipe, not a column separator.
table_row() {
  local line cell
  line="$(grep -m1 "^| $1[ |]" "$README")" || { echo "README: no Quick install row '$1'" >&2; exit 1; }
  line="${line//\\|/$'\x01'}"
  IFS='|' read -r _ _ cell _ <<<"$line"
  cell="${cell#*\`}"; cell="${cell%%\`*}"
  printf '%s' "${cell//$'\x01'/|}"
}

case "$CHANNEL" in
  apt)    SNIPPET="$(table_row 'Debian / Ubuntu')" ;;
  dnf)    SNIPPET="$(table_row 'Fedora / RHEL')" ;;
  aur)    SNIPPET="$(table_row 'Arch / Manjaro')" ;;
  nix)    SNIPPET="$(table_row 'NixOS / Nix')" ;;
  pacman) SNIPPET="$(grep -E '^(curl .*install-pacman\.sh \| sudo bash|sudo pacman -Syu claude-desktop-extra)' "$README" \
                     | sed 's/ *#.*$//' | awk '!seen[$0]++' | paste -sd'&' | sed 's/&/ \&\& /g')" ;;
  gentoo) SNIPPET="$(gentoo_commands "$README")"
          [ -n "$SNIPPET" ] || { echo 'README: no bash block with commands in the Gentoo section (<a id="install-gentoo"></a> ... </details>)' >&2; exit 1; } ;;
  *) echo "unknown channel: $CHANNEL" >&2; exit 2 ;;
esac
[ -n "$SNIPPET" ] || { echo "README: empty install command for $CHANNEL" >&2; exit 1; }
echo "== README command ($CHANNEL): $SNIPPET"

case "$CHANNEL" in
  apt)
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq
    apt-get install -y -qq curl ca-certificates gnupg sudo >/dev/null
    echo 'APT::Get::Assume-Yes "true";' > /etc/apt/apt.conf.d/90assume-yes
    bash -c "$SNIPPET"
    GOT="$(dpkg-query -W -f='${Version}' claude-desktop-extra)"
    ;;
  dnf)
    dnf install -y -q sudo >/dev/null   # curl ships in the base image (curl-minimal on RHEL)
    echo 'assumeyes=True' >> /etc/dnf/dnf.conf
    bash -c "$SNIPPET"
    GOT="$(rpm -q --qf '%{VERSION}-%{RELEASE}' claude-desktop-extra)"
    ;;
  pacman)
    pacman -Syu --noconfirm --needed sudo curl >/dev/null
    bash -c "$SNIPPET" < <(yes '')
    GOT="$(pacman -Q claude-desktop-extra | cut -d' ' -f2)"
    ;;
  aur)
    # yay refuses root: give it the usual desktop user with sudo rights,
    # and install yay itself the documented way (yay-bin from the AUR).
    pacman -Syu --noconfirm --needed sudo git base-devel >/dev/null
    useradd -m user
    echo 'user ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/user
    su user -c 'cd ~ && git clone -q https://aur.archlinux.org/yay-bin.git && cd yay-bin && makepkg -si --noconfirm' >/dev/null
    su user -c "cd ~ && ${SNIPPET} --noconfirm --answerdiff None --answerclean None --removemake"
    GOT="$(pacman -Q claude-desktop-extra | cut -d' ' -f2)"
    ;;
  nix)
    NIX_CONFIG="experimental-features = nix-command flakes"
    # `nix run github:...` asks api.github.com for the newest commit. Without a
    # token GitHub allows 60 such calls an hour per address, and CI runners
    # share addresses, so a release was reported red for a limit, not for the
    # package. A token only lifts that limit: the command and what it fetches
    # stay the README's. Unset (a local run), nothing changes.
    if [ -n "${GH_API_TOKEN:-}" ]; then
      NIX_CONFIG+=$'\n'"access-tokens = github.com=${GH_API_TOKEN}"
    fi
    export NIX_CONFIG
    OUT="$(${SNIPPET/nix run/nix build --no-link --print-out-paths})"
    echo "built: $OUT"
    [ -x "$OUT/bin/claude-desktop" ] || { echo "FAIL: $OUT/bin/claude-desktop missing" >&2; exit 1; }
    # The Nix package version carries no pkgrel.
    EXPECTED="$VERSION"
    GOT="${OUT##*/}"; GOT="${GOT#*-claude-desktop-extra-}"
    ;;
  gentoo)
    # A stage3 image has no package tree and no binary host key yet.
    emerge-webrsync -q
    getuto
    # For this run only, nothing in make.conf: binary packages where the
    # official host has them, and without the three sandboxes Docker blocks.
    export EMERGE_DEFAULT_OPTS="--getbinpkg --usepkg --quiet-build"
    MAKEOPTS="-j$(nproc)"
    export MAKEOPTS
    export FEATURES="-ipc-sandbox -network-sandbox -pid-sandbox"
    bash -e -c "$SNIPPET"
    INSTALLED=(/var/db/pkg/app-misc/claude-desktop-extra-*)
    GOT="${INSTALLED[0]##*/claude-desktop-extra-}"
    if [ "${#INSTALLED[@]}" != 1 ] || ! GOT="$(gentoo_to_release "$GOT")"; then
      echo "FAIL: gentoo: no single installed claude-desktop-extra version in /var/db/pkg: ${INSTALLED[*]}" >&2
      exit 1
    fi
    ;;
esac

if [ "$CHANNEL" != nix ]; then
  command -v claude-desktop >/dev/null || { echo "FAIL: claude-desktop not on PATH" >&2; exit 1; }
fi
if [ "$CHANNEL" = gentoo ]; then
  gentoo_version_verdict "$GOT" "$EXPECTED" || exit 3
elif [ "$GOT" != "$EXPECTED" ]; then
  echo "FAIL: $CHANNEL installed $GOT, expected $EXPECTED" >&2
  exit 3
fi
echo "OK: $CHANNEL installed claude-desktop-extra $GOT"
