#!/usr/bin/env bash
# Offline test for scripts/check-arch-depends.sh: tiny fake packages around real
# ELF files of this machine, a fake library directory and a stub pacman.
# Needs bsdtar (Debian/Ubuntu: libarchive-tools), readelf and ldd; no pacman.
# Run: bash scripts/tests/ci/test-check-arch-depends.sh
set -uo pipefail
export LC_ALL=C

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
S="$(cd "$HERE/../../.." && pwd)/scripts/check-arch-depends.sh"
EXPECTED_CASES=13
TMP="$(mktemp -d)" || exit 1
trap 'rm -rf "${TMP:?}"' EXIT
FAILS=0
CASES=0
N=0

abort() { echo "[FAIL] setup: $1"; exit 1; }
for tool in bsdtar readelf ldd; do
  command -v "$tool" >/dev/null 2>&1 || abort "$tool is not installed"
done

needed() { readelf -dW "$1" | sed -n 's/.*(NEEDED).*\[\(.*\)\].*/\1/p'; }

# PROG: a real program. TARGET: a library it needs, TARGET_FILE: that library.
# LOADER_LIB: a library that needs the dynamic loader by name (glibc's libc).
PROG="$(readlink -f "$(command -v env)")"
TARGET="$(needed "$PROG" | awk '!/^ld-linux/ && !f { print; f = 1 }')"
[ -n "$TARGET" ] || abort "$PROG needs no library"
RESOLVED="$(ldd "$PROG" | awk '$2 == "=>" { print $1, $3 }')"
TARGET_FILE="$(awk -v t="$TARGET" '$1 == t { print $2 }' <<<"$RESOLVED")"
[ -f "$TARGET_FILE" ] || abort "ldd does not resolve $TARGET"
LOADER_LIB=""
LOADER=""
while read -r _ path; do
  LOADER="$(needed "$path" | awk '/^ld-linux/ && !f { print; f = 1 }')"
  if [ -n "$LOADER" ]; then LOADER_LIB="$path"; break; fi
done <<<"$RESOLVED"
[ -n "$LOADER_LIB" ] || abort "no library of $PROG needs ld-linux"

# Stub pacman. Table lines: "own <soname> <package>", "provides <package> <text>".
export STUB_TABLE="$TMP/table" STUB_LOG="$TMP/log"
export ARCH_DEPENDS_PACMAN="$TMP/pacman" ARCH_DEPENDS_LIBDIR
cat >"$TMP/pacman" <<'STUB'
#!/usr/bin/env bash
echo "$*" >>"$STUB_LOG"
case "$1" in
  -Qqo)
    awk -v s="${2##*/}" '$1 == "own" && $2 == s { print $3; f = 1 } END { exit !f }' "$STUB_TABLE" ||
      { echo "error: No package owns $2" >&2; exit 1; } ;;
  -Qi)
    echo "Name            : $2"
    echo "Provides        : $(awk -v p="$2" '$1 == "provides" && $2 == p { $1 = $2 = ""; print; f = 1 } END { if (!f) print "None" }' "$STUB_TABLE")"
    echo "Depends On      : unrelated-lib" ;;
  *) echo "stub pacman: unexpected $*" >&2; exit 1 ;;
esac
STUB
chmod +x "$TMP/pacman"

# reset: a fresh fake package and library directory. Every library the ELFs need
# is installed and owned by other-lib, TARGET by real-lib. The loader is left out
# on purpose.
reset() {
  local so
  N=$((N + 1))
  ROOT="$TMP/$N/root"
  ARCH_DEPENDS_LIBDIR="$TMP/$N/lib"
  mkdir -p "$ARCH_DEPENDS_LIBDIR" "$ROOT/usr/bin" "$ROOT/usr/lib/app"
  : >"$STUB_LOG"
  { needed "$PROG"; needed "$TARGET_FILE"; needed "$LOADER_LIB"; } | grep -v '^ld-linux' | sort -u |
    while read -r so; do
      : >"$ARCH_DEPENDS_LIBDIR/$so"
      if [ "$so" = "$TARGET" ]; then echo "own $so real-lib"; else echo "own $so other-lib"; fi
    done >"$STUB_TABLE"
  cp "$PROG" "$ROOT/usr/bin/prog"
}
pkginfo() { # pkginfo <depend>...
  { echo "pkgname = fake"; [ $# -eq 0 ] || printf 'depend = %s\n' "$@"; } >"$ROOT/.PKGINFO"
}
verdict() { # verdict <name> <reason, empty = passed> [output]
  if [ -z "$2" ]; then echo "[PASS] $1"; return; fi
  echo "[FAIL] $1 - $2"
  [ -z "${3:-}" ] || printf '%s\n' "    | ${3//$'\n'/$'\n'    | }"
  FAILS=$((FAILS + 1))
}
# run_case <name> <exit code> <text that must be in the output>...
# NOT_ASKED=<soname>: pacman must not have been asked about that library.
run_case() {
  local name="$1" want="$2" out rc text why="" pkg="$TMP/$N/fake.pkg.tar.zst"
  shift 2
  CASES=$((CASES + 1))
  bsdtar --zstd -cf "$pkg" -C "$ROOT" . || abort "bsdtar cannot write a .zst package"
  out="$(bash "$S" "$pkg" 2>&1)"; rc=$?
  [ "$rc" -eq "$want" ] || why="exit $rc, want $want"
  for text in "$@"; do
    grep -qF -- "$text" <<<"$out" || why="${why:+$why; }missing: $text"
  done
  if [ -n "${NOT_ASKED:-}" ] && grep -qF "/$NOT_ASKED" "$STUB_LOG"; then
    why="${why:+$why; }pacman was asked about $NOT_ASKED"
  fi
  verdict "$name" "$why" "$out"
}

reset; pkginfo glibc 'real-lib>=1.2' other-lib
run_case "every owner is in depends" 0 \
  "[OK] every linked library belongs" "ELF files scanned: 1" "real-lib: $TARGET"

# The gcc-libs case: the owner is only reachable through a meta package.
reset; pkginfo glibc meta-libs other-lib
run_case "owner reachable only through a meta package" 1 \
  "$TARGET <- needed by usr/bin/prog -> owner real-lib"

reset; pkginfo glibc meta-libs other-lib; cp "$PROG" "$ROOT/usr/bin/prog2"
run_case "a second file with the same need is counted" 1 "(+1 more) -> owner real-lib"

reset; pkginfo glibc virtual-lib other-lib
echo "provides real-lib something=1 virtual-lib=2-64" >>"$STUB_TABLE"
run_case "owner matched through Provides" 0 "real-lib: $TARGET"

reset; pkginfo glibc real-lib other-lib; rm "$ARCH_DEPENDS_LIBDIR/$TARGET"
run_case "library not installed" 1 "$TARGET <- needed by usr/bin/prog -> owner not installed"

reset; pkginfo glibc real-lib other-lib
grep -vF "own $TARGET " "$STUB_TABLE" >"$TMP/table.new"; mv "$TMP/table.new" "$STUB_TABLE"
run_case "library file without an owner" 1 "$TARGET <- needed by usr/bin/prog -> owner unknown"

# Shipped under its soname, then under another file name with the soname only
# inside the ELF. LOADER_LIB comes along so that an external need (the loader) is
# always left.
for shipped in "$TARGET" renamed.bin; do
  reset; pkginfo glibc other-lib
  cp "$TARGET_FILE" "$ROOT/usr/lib/app/$shipped"
  cp "$LOADER_LIB" "$ROOT/usr/lib/app/loader-user"
  rm "$ARCH_DEPENDS_LIBDIR/$TARGET"
  NOT_ASKED="$TARGET" run_case "self-provided library is not looked up (shipped as $shipped)" 0 \
    "(1 shipped by the package itself" "glibc: $LOADER"
done

# The loader belongs to glibc without a file lookup, and glibc must be named too.
reset; pkginfo real-lib other-lib; cp "$LOADER_LIB" "$ROOT/usr/lib/app/loader-user"
NOT_ASKED="$LOADER" run_case "loader counts as glibc" 1 "$LOADER <- needed by " "-> owner glibc"

reset; pkginfo glibc real-lib; rm "$ROOT/usr/bin/prog"; echo text >"$ROOT/usr/bin/script"
run_case "package without any ELF" 2 "no ELF file"

reset
run_case "package without .PKGINFO" 2 "has no .PKGINFO"

reset; pkginfo
run_case "package without depend lines" 2 "no depend lines"

reset; pkginfo glibc real-lib other-lib
ARCH_DEPENDS_PACMAN=no-such-pacman run_case "missing tool" 2 "required tool not found: no-such-pacman"

if [ "$CASES" -ne "$EXPECTED_CASES" ]; then
  echo "[FAIL] ran $CASES cases, expected $EXPECTED_CASES"
  FAILS=$((FAILS + 1))
fi
echo "$CASES cases, $FAILS failed"
[ "$FAILS" -eq 0 ]
