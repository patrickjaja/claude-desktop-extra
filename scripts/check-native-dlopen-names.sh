#!/usr/bin/env bash
# check-native-dlopen-names.sh - the libraries Anthropic's native module opens
# at run time are pinned here; a change stops the build.
#
# WHY THIS EXISTS
# ---------------
# claude-native-binding.node opens some libraries with dlopen instead of linking
# them. readelf shows no NEEDED entry for those, so no dependency generator and
# no check sees them: a package format that does not provide one builds green
# and breaks at run time (issue #416, Quick write's microphone on NixOS). This
# gate lists the library names in the file's strings that are not in DT_NEEDED
# and compares them with PINNED below. A new name needs a packaging decision; a
# pinned name that is gone means the pin and its dependency are stale.
# Only names written out in the file are seen: a name the module assembles at
# run time is not, and neither is a library whose file name does not start with
# "lib" (newthing.so.1).
#
# The module is a Rust binary, so neighbouring strings run into a name. A token
# that ends in a pinned or DT_NEEDED name counts as that name (text glued in
# front), and so does such a versioned name followed by more digits and dots
# (text glued behind). A new library whose own name ends in a known one would
# be counted as the known one. Everything else that is not listed fails.
#
# Usage: check-native-dlopen-names.sh <claude-native-binding.node>
#        check-native-dlopen-names.sh --list <claude-native-binding.node>
#
# --list prints the run-time-opened names (DT_NEEDED and IGNORED removed, pinned
# or not), one per line, and compares nothing. scripts/ci-nix-launch-smoke.sh
# uses it for the audio module and the two dynamic Computer Use bridges, so the
# names are extracted in one place only.
#
# Nothing is executed, so an aarch64 file is checked on x86_64 like any other.
#
# Environment (for scripts/tests/ci/test-check-native-dlopen-names.sh):
#   NATIVE_DLOPEN_READELF   readelf command (default readelf)
#
# Exit codes: 0 = the names are exactly the pinned ones (--list: the names were
#             printed), 1 = a name is new or a pin or IGNORED entry is stale,
#             2 = the check could not run (usage, missing tool, unreadable or
#             unusable file).
set -euo pipefail
export LC_ALL=C

# Pinned run-time-opened names: what the module uses each for, and what covers
# it per package format. Adding one is a packaging decision (AGENTS.md,
# "Patch strictness rules": it needs the maintainer's sign-off).
declare -A PINNED=(
  # Quick write microphone recording. Nix RPATH libpulseaudio; Arch libpulse;
  # deb libpulse0; rpm pulseaudio-libs.
  [libpulse-simple.so.0]="recording"
  # Muting other sound and device queries. Same packages as libpulse-simple.
  [libpulse.so.0]="muting and device queries"
  # GTK 3: a dependency of the Arch, deb and rpm packages. package.nix does not
  # name it: on Nix Electron has it loaded already, which
  # scripts/ci-nix-launch-smoke.sh checks on every run.
  [libgdk-3.so.0]="GTK 3 display calls"
)

# Exact tokens that were looked at and are ordinary text, not a library, each
# with a note saying what the text is: [token]="note". An entry that is no
# longer found fails as stale, like a pin. Adding one needs the maintainer's
# sign-off, like a pin.
# An entry applies to every file --list is run on, the bridges included, so it
# must be text that is no library in any of them.
declare -A IGNORED=(
)

READELF="${NATIVE_DLOPEN_READELF:-readelf}"

die() { echo "[ERROR] check-native-dlopen-names: $*" >&2; exit 2; }

LIST=0
if [ "${1:-}" = --list ]; then LIST=1; shift; fi
[ $# -eq 1 ] || die "usage: ${0##*/} [--list] <claude-native-binding.node>"
FILE="$1"
[ -e "$FILE" ] || die "no such file: $FILE"
[ ! -d "$FILE" ] || die "$FILE is a directory, not the module"
[ -f "$FILE" ] || die "not a regular file: $FILE"
[ -r "$FILE" ] || die "cannot read $FILE"
for tool in grep sed sort "$READELF"; do
  command -v "$tool" >/dev/null 2>&1 || die "required tool not found: $tool"
done

# ---- linked libraries (DT_NEEDED) --------------------------------------------
dynamic="$("$READELF" -dW "$FILE" 2>&1)" || die "readelf failed on $FILE: $dynamic"
declare -A NEEDED=()
while IFS= read -r line; do
  [[ $line =~ \(NEEDED\).*\[(.+)\] ]] && NEEDED["${BASH_REMATCH[1]}"]=1
done <<< "$dynamic"
[ ${#NEEDED[@]} -gt 0 ] || die "readelf lists no NEEDED library for $FILE - not the module, or its output changed"

# ---- library names in the file's strings -------------------------------------
# The module is a Rust binary: its strings run into each other without a
# separator. Take each run of file name characters, cut it after every
# ".so[.N]", and keep what starts at "lib" in each piece, with at least one
# character between "lib" and ".so".
runs="$(grep -aoE '[A-Za-z0-9_+.-]+' "$FILE")" || die "no strings found in $FILE"
names="$(sed -E 's/\.so(\.[0-9]+)*/&\n/g' <<< "$runs" |
  { grep -oE 'lib[A-Za-z0-9_+.-]+\.so(\.[0-9]+)*$' || [ $? -eq 1 ]; } |
  sort -u)" || die "cannot extract library names from $FILE"
[ -n "$names" ] || die "no library name in the strings of $FILE - nothing was checked"

# ---- normalise ---------------------------------------------------------------
# known_name <token>: sets KNOWN to the pinned or linked name the token stands
# for, or returns 1. "libpulse.so.1" is not "libpulse.so.0".
known_name() {
  local k
  KNOWN="$1"
  [ -z "${PINNED[$1]:-}${NEEDED[$1]:-}" ] || return 0
  for k in "${!PINNED[@]}" "${!NEEDED[@]}"; do
    KNOWN="$k"
    [[ $1 != *"$k" ]] || return 0
    # Digits behind a name without a version would be another soname.
    if [[ $k == *[0-9] && $1 =~ "$k"[0-9.]+$ ]]; then return 0; fi
  done
  return 1
}

declare -A FOUND=() IGNORED_SEEN=()
while IFS= read -r token; do
  if known_name "$token"; then
    [ -n "${NEEDED[$KNOWN]:-}" ] || FOUND["$KNOWN"]=1
  elif [ -n "${IGNORED[$token]:-}" ]; then
    IGNORED_SEEN["$token"]=1
  else
    FOUND["$token"]=1
  fi
done <<< "$names"

if [ "$LIST" -eq 1 ]; then
  [ ${#FOUND[@]} -eq 0 ] || printf '%s\n' "${!FOUND[@]}" | sort
  exit 0
fi

# ---- compare -----------------------------------------------------------------
new=()
stale=()
stale_ignored=()
for name in "${!FOUND[@]}"; do
  [ -n "${PINNED[$name]:-}" ] || new+=("$name")
done
for name in "${!PINNED[@]}"; do
  [ -n "${FOUND[$name]:-}" ] || stale+=("$name")
done
for name in "${!IGNORED[@]}"; do
  [ -n "${IGNORED_SEEN[$name]:-}" ] || stale_ignored+=("$name")
done

# raw_runs <token>: the runs of text the token was cut from, so that a reader
# can tell a library name from a word. Long runs are shortened around it.
raw_runs() {
  local run before start
  while IFS= read -r run; do
    before="${run%%"$1"*}"
    start=$((${#before} > 60 ? ${#before} - 60 : 0))
    echo "      in the text: ${run:start:${#1}+120}"
  done < <(grep -F -m3 -- "$1" <<< "$runs")
}

if [ ${#new[@]} -gt 0 ]; then
  echo "[FAIL] the native module names a library it does not link and that is not pinned:"
  while IFS= read -r name; do
    echo "  $name"
    raw_runs "$name"
  done < <(printf '%s\n' "${new[@]}" | sort)
  echo "Look at the text each was cut from, then, in"
  echo "scripts/check-native-dlopen-names.sh (either needs @patrickjaja):"
  echo "  A real library (opened at run time): decide how every package format gets it,"
  echo "  then add it to PINNED."
  echo "    - Nix: the module's RPATH in packaging/nix/package.nix"
  echo "    - Arch, deb, rpm: packaging/arch/PKGBUILD.template, packaging/debian/build-deb.sh,"
  echo "      packaging/rpm/claude-desktop-extra.spec"
  echo "    - the docs (what AppImage users need on the host)"
  echo "  Ordinary text that only looks like a name: add the exact token to IGNORED"
  echo "  with a note saying what the text is."
fi
if [ ${#stale[@]} -gt 0 ]; then
  echo "[FAIL] pinned library names the native module no longer names (stale pin):"
  for name in "${stale[@]}"; do echo "  $name (${PINNED[$name]})"; done | sort
  echo "Remove the dependency it needed, or keep it for another reason and say so,"
  echo "then remove the pin from PINNED in scripts/check-native-dlopen-names.sh."
fi
if [ ${#stale_ignored[@]} -gt 0 ]; then
  echo "[FAIL] IGNORED entries the native module no longer contains (stale):"
  for name in "${stale_ignored[@]}"; do echo "  $name (${IGNORED[$name]})"; done | sort
  echo "Remove them from IGNORED in scripts/check-native-dlopen-names.sh."
fi
[ ${#new[@]} -eq 0 ] && [ ${#stale[@]} -eq 0 ] && [ ${#stale_ignored[@]} -eq 0 ] || exit 1

list="$(printf '%s\n' "${!FOUND[@]}" | sort)"
echo "[OK] the native module names exactly the ${#FOUND[@]} pinned run-time-opened libraries: ${list//$'\n'/ }"
