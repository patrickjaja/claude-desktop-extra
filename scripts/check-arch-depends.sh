#!/usr/bin/env bash
# check-arch-depends.sh - every library the shipped programs link must belong to
# a package that the Arch package names DIRECTLY in its depends.
#
# WHY THIS EXISTS
# ---------------
# Arch split gcc-libs into libgcc, libstdc++ and others in February 2026 and left
# gcc-libs behind as an empty package that only pulls those in. Our PKGBUILD kept
# naming gcc-libs for ten months and no check noticed: namcap accepts a library
# that is reachable through another package's dependencies, and an install test
# passes as long as the empty package exists (issue #402). This check asks the
# stricter question - who owns the library file, and is that owner in depends? -
# so it fails on the first build after such a split.
#
# Usage: check-arch-depends.sh <package.pkg.tar.zst>
#
# Run it on an Arch system that has the package's depends installed (CI: the
# makepkg container, after `makepkg -s`). Nothing from the package is executed,
# so an aarch64 package can be checked on x86_64: package names and sonames are
# the same on both. Only linked libraries (DT_NEEDED) are covered; libraries the
# app opens at run time (dlopen, e.g. libsecret) and files inside app.asar are not.
#
# Environment (for scripts/tests/ci/test-check-arch-depends.sh):
#   ARCH_DEPENDS_LIBDIR   directory the sonames are looked up in (default /usr/lib)
#   ARCH_DEPENDS_PACMAN   pacman command to query (default pacman)
#
# Exit codes: 0 = every library is covered, 1 = violations (one line each),
#             2 = the check could not run (usage, missing tool, unusable package).
set -euo pipefail
export LC_ALL=C

LIBDIR="${ARCH_DEPENDS_LIBDIR:-/usr/lib}"
PACMAN="${ARCH_DEPENDS_PACMAN:-pacman}"

die() { echo "[ERROR] check-arch-depends: $*" >&2; exit 2; }

[ $# -eq 1 ] || die "usage: $(basename "$0") <package.pkg.tar.zst>"
PKG="$1"
[ -f "$PKG" ] || die "no such package file: $PKG"
for tool in bsdtar readelf "$PACMAN"; do
  command -v "$tool" >/dev/null 2>&1 || die "required tool not found: $tool"
done

WORK="$(mktemp -d)" || die "cannot create a temporary directory"
trap 'rm -rf "${WORK:?}"' EXIT
TREE="$WORK/tree"
mkdir "$TREE"
bsdtar -xf "$PKG" -C "$TREE" || die "cannot extract $PKG"

# ---- depends ----------------------------------------------------------------
[ -f "$TREE/.PKGINFO" ] || die "$PKG has no .PKGINFO - not a pacman package"
declare -A DEPENDS=()
while IFS= read -r line; do
  [[ $line == "depend = "* ]] || continue
  name="${line#depend = }"
  name="${name%%[<>=]*}"
  [ -z "$name" ] || DEPENDS["$name"]=1
done < "$TREE/.PKGINFO"
[ ${#DEPENDS[@]} -gt 0 ] || die ".PKGINFO has no depend lines"

# ---- ELF files, what they need and what the package ships itself --------------
find "$TREE" \( -type f -o -type l \) -print0 | sort -z > "$WORK/files" || die "cannot list the package's files"

declare -A SHIPPED=() NEEDED_BY=() NEEDED_COUNT=()
elf_count=0
while IFS= read -r -d '' file; do
  SHIPPED["${file##*/}"]=1
  [ ! -L "$file" ] || continue
  [ -r "$file" ] || die "cannot read ${file#"$TREE"/}"
  magic=""
  IFS= read -r -N 4 magic 2>/dev/null < "$file" || true
  [ "$magic" = $'\x7fELF' ] || continue
  elf_count=$((elf_count + 1))
  dynamic="$(readelf -dW "$file" 2>&1)" || die "readelf failed on ${file#"$TREE"/}: $dynamic"
  while IFS= read -r line; do
    if [[ $line =~ \(NEEDED\).*\[(.+)\] ]]; then
      soname="${BASH_REMATCH[1]}"
      [ -n "${NEEDED_BY[$soname]:-}" ] || NEEDED_BY["$soname"]="${file#"$TREE"/}"
      NEEDED_COUNT["$soname"]=$((${NEEDED_COUNT[$soname]:-0} + 1))
    elif [[ $line =~ \(SONAME\).*\[(.+)\] ]]; then
      SHIPPED["${BASH_REMATCH[1]}"]=1
    fi
  done <<< "$dynamic"
done < "$WORK/files"
[ "$elf_count" -gt 0 ] || die "no ELF file in $PKG - nothing was checked"
[ ${#NEEDED_BY[@]} -gt 0 ] || die "none of the package's $elf_count ELF file(s) links a library - nothing was checked"

# ---- owners -----------------------------------------------------------------
# provides_of <package>: its Provides names, one per line, versions stripped.
provides_of() {
  local info
  info="$("$PACMAN" -Qi "$1")" || return 1
  awk '
    /^[^ ]/ { on = /^Provides[ ]*:/; if (on) sub(/^[^:]*:/, "") }
    on { for (i = 1; i <= NF; i++) { sub(/[<>=].*/, "", $i); if ($i != "None") print $i } }
  ' <<< "$info"
}

declare -A OWNER_OK=() OWNER_SONAMES=()
violations=()
self_provided=0
external=0

mapfile -t sonames < <(printf '%s\n' "${!NEEDED_BY[@]}" | sort)
for soname in "${sonames[@]}"; do
  if [ -n "${SHIPPED[$soname]:-}" ]; then
    self_provided=$((self_provided + 1))
    continue
  fi
  external=$((external + 1))

  where="needed by ${NEEDED_BY[$soname]}"
  others=$((NEEDED_COUNT[$soname] - 1))
  [ "$others" -eq 0 ] || where+=" (+$others more)"

  if [[ $soname == ld-linux*.so* ]]; then
    # The loader's name differs per architecture, so the file of a foreign
    # architecture is not on this system. It is always part of glibc.
    owner=glibc
  elif [ ! -e "$LIBDIR/$soname" ]; then
    violations+=("$soname <- $where -> owner not installed (no installed package provides it)")
    continue
  elif ! owner="$("$PACMAN" -Qqo "$LIBDIR/$soname")" || [ -z "$owner" ]; then
    violations+=("$soname <- $where -> owner unknown ($LIBDIR/$soname belongs to no package)")
    continue
  fi

  if [ -z "${OWNER_OK[$owner]:-}" ]; then
    OWNER_OK["$owner"]=no
    if [ -n "${DEPENDS[$owner]:-}" ]; then
      OWNER_OK["$owner"]=yes
    else
      provides="$(provides_of "$owner")" || die "$PACMAN -Qi $owner failed"
      while IFS= read -r name; do
        if [ -n "$name" ] && [ -n "${DEPENDS[$name]:-}" ]; then OWNER_OK["$owner"]=yes; fi
      done <<< "$provides"
    fi
  fi
  if [ "${OWNER_OK[$owner]}" = yes ]; then
    OWNER_SONAMES["$owner"]+=" $soname"
  else
    violations+=("$soname <- $where -> owner $owner")
  fi
done
[ "$external" -gt 0 ] || die "the package's $elf_count ELF file(s) need no library from outside it - nothing was checked"

# ---- report -----------------------------------------------------------------
if [ ${#violations[@]} -gt 0 ]; then
  echo "[FAIL] ${#violations[@]} of $external external libraries have no owner named in depends:"
  printf '%s\n' "${violations[@]}"
  echo "Name the owning package in depends (packaging/arch/PKGBUILD.template)."
  exit 1
fi

echo "[OK] every linked library belongs to a package named in depends"
echo "  ELF files scanned: $elf_count"
echo "  distinct sonames: ${#sonames[@]} ($self_provided shipped by the package itself, $external external)"
echo "  owners: ${#OWNER_SONAMES[@]}"
printf '%s\n' "${!OWNER_SONAMES[@]}" | sort | while IFS= read -r owner; do
  echo "    $owner:${OWNER_SONAMES[$owner]}"
done
