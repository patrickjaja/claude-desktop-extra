#!/usr/bin/env bash
# Offline test for scripts/check-native-dlopen-names.sh. The fixtures are copies
# of a real ELF program of this machine (env, or the running bash
# where env is a script, as with coreutils-single) with library names appended as strings
# (readelf ignores trailing bytes), so no compiler and no real module is needed.
# Needs readelf.
# Run: bash scripts/tests/ci/test-check-native-dlopen-names.sh
set -uo pipefail
export LC_ALL=C

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
S="$(cd "$HERE/../../.." && pwd)/scripts/check-native-dlopen-names.sh"
EXPECTED_CASES=35
TMP="$(mktemp -d)" || exit 1
trap 'rm -rf "${TMP:?}"' EXIT
FAILS=0
CASES=0

abort() { echo "[FAIL] setup: $1"; exit 1; }
command -v readelf >/dev/null 2>&1 || abort "readelf is not installed"

# The first program that is an ELF file, links a library and holds no library
# name that it does not link.
PROG=""
for candidate in "$(command -v env)" "$BASH"; do
  candidate="$(readlink -f "$candidate")"
  NEEDED="$(readelf -dW "$candidate" 2>/dev/null | sed -n 's/.*(NEEDED).*\[\(.*\)\].*/\1/p')"
  [ -n "$NEEDED" ] || continue
  while read -r name; do
    grep -qxF -- "$name" <<<"$NEEDED" || continue 2
  done < <(grep -aoE 'lib[A-Za-z0-9_+.-]+\.so(\.[0-9]+)*' "$candidate")
  PROG="$candidate"
  break
done
[ -n "$PROG" ] || abort "neither env nor $BASH is an ELF program that links every library it names"
LINKED="${NEEDED%%$'\n'*}"

ALL=(libpulse-simple.so.0 libpulse.so.0 libgdk-3.so.0)

# fixture <file> <text>...: the program followed by each text, NUL separated.
fixture() {
  local out="$TMP/$1"
  shift
  cp "$PROG" "$out" && chmod u+w "$out" || abort "cannot copy $PROG"
  printf '\0%s' "$@" >>"$out"
}
# run_case <name> <exit code> <file> <text that must be in the output>...
# ABSENT=<text>: must not be in the output.
run_case() {
  local name="$1" want="$2" file="$3" out rc text why=""
  shift 3
  CASES=$((CASES + 1))
  out="$(bash "$S" "$file" 2>&1)"; rc=$?
  [ "$rc" -eq "$want" ] || why="exit $rc, want $want"
  for text in "$@"; do
    grep -qF -- "$text" <<<"$out" || why="${why:+$why; }missing: $text"
  done
  if [ -n "${ABSENT:-}" ] && grep -qF -- "$ABSENT" <<<"$out"; then
    why="${why:+$why; }unwanted: $ABSENT"
  fi
  if [ -z "$why" ]; then echo "[PASS] $name"; return; fi
  echo "[FAIL] $name - $why"
  printf '%s\n' "    | ${out//$'\n'/$'\n'    | }"
  FAILS=$((FAILS + 1))
}

OK="[OK] the native module names exactly the 3 pinned"

fixture exact "${ALL[@]}"
run_case "exactly the pinned set" 0 "$TMP/exact" "$OK" "libgdk-3.so.0 libpulse-simple.so.0 libpulse.so.0"

# As in the real module: no separator between the strings.
fixture glued "oop_iteratelibgdk-3.so.0 pathlibpulse-simple.so.0imeapps.listlibpulse.so.0xyz"
run_case "names inside longer strings" 0 "$TMP/glued" "$OK"

fixture adjacent "libgdk-3.so.0libpulse-simple.so.0libpulse.so.0"
run_case "names directly behind each other" 0 "$TMP/adjacent" "$OK"

fixture extra "${ALL[@]}" libasound.so.2
run_case "one extra name" 1 "$TMP/extra" "not pinned" "  libasound.so.2" "packaging/nix/package.nix"

fixture unversioned "${ALL[@]}" libvulkan.so
run_case "an extra name without a version" 1 "$TMP/unversioned" "  libvulkan.so"

fixture missing libpulse.so.0 libgdk-3.so.0
ABSENT="not pinned" run_case "one pinned name missing" 1 "$TMP/missing" "stale pin" "  libpulse-simple.so.0 (recording)"

fixture linked "${ALL[@]}" "$LINKED"
ABSENT="not pinned" run_case "a linked name is not counted" 0 "$TMP/linked" "$OK"

run_case "no such file" 2 "$TMP/nowhere" "no such file"

fixture unreadable "${ALL[@]}"; chmod 000 "$TMP/unreadable"
if [ -r "$TMP/unreadable" ]; then
  # root reads it anyway; a directory is the unreadable path then.
  run_case "unreadable path" 2 "$TMP" "is a directory"
else
  run_case "unreadable path" 2 "$TMP/unreadable" "cannot read"
fi

printf 'libpulse.so.0\n' >"$TMP/text"
run_case "not an ELF file" 2 "$TMP/text" "[ERROR]"

# The same program with every "lib" overwritten: a valid ELF, no library name.
sed 's/lib/LIB/g' "$PROG" >"$TMP/nonames" || abort "cannot write the fixture"
run_case "no library name at all" 2 "$TMP/nonames" "nothing was checked"

NATIVE_DLOPEN_READELF=no-such-readelf run_case "missing tool" 2 "$TMP/exact" "required tool not found: no-such-readelf"

NATIVE_DLOPEN_READELF=true run_case "no NEEDED entry read" 2 "$TMP/exact" "no NEEDED library"

run_case "a directory" 2 "$TMP" "is a directory, not the module"

# Names the extraction must not lose.
for extra in libX11.so.6 libstdc++.so.6; do
  fixture "extra-$extra" "${ALL[@]}" "$extra"
  run_case "extra name $extra" 1 "$TMP/extra-$extra" "  $extra"
done

# Neighbouring strings glued to a known name.
fixture front "${ALL[@]}" calibrationlibpulse.so.0
run_case "text with lib glued in front of a pin" 0 "$TMP/front" "$OK"
fixture front-only calibrationlibpulse.so.0 libpulse-simple.so.0 libgdk-3.so.0
run_case "a glued name satisfies its pin" 0 "$TMP/front-only" "$OK"
fixture behind "libgdk-3.so.0" "libpulse-simple.so.04096" "libpulse.so.03 retries"
run_case "digits glued behind a pin" 0 "$TMP/behind" "$OK"
fixture both "${ALL[@]}" "calibrationlibpulse.so.04096"
run_case "text in front and digits behind" 0 "$TMP/both" "$OK"
fixture front-linked "${ALL[@]}" "calibration$LINKED"
run_case "text glued in front of a linked name" 0 "$TMP/front-linked" "$OK"
fixture soname "${ALL[@]}" libpulse.so.1
run_case "another soname is a new name" 1 "$TMP/soname" "  libpulse.so.1"

# ".so" inside ordinary words, and unversioned names glued to text.
fixture bare "${ALL[@]}" glib.sort_by zlib.some
run_case "lib.so is not a name" 0 "$TMP/bare" "$OK"
fixture word "${ALL[@]}" calibration.source
run_case "a word is reported with its raw text" 1 "$TMP/word" \
  "  libration.so" "in the text: calibration.source" "IGNORED"
fixture gluednew "${ALL[@]}" "libnew.sofailed to open"
run_case "an unversioned name glued to text is detected" 1 "$TMP/gluednew" \
  "  libnew.so" "in the text: libnew.sofailed"

# Digits behind a name without a version are another soname. Every real name
# here has a version, so one without is added: linked through a readelf that
# reports one more NEEDED entry, pinned through a copy of the gate.
cat >"$TMP/readelf-plain" <<'STUB'
#!/usr/bin/env bash
readelf "$@" || exit
echo ' 0x0000000000000001 (NEEDED)             Shared library: [libplain.so]'
STUB
chmod +x "$TMP/readelf-plain"
fixture plain "${ALL[@]}" libplain.so libplain.so.1
NATIVE_DLOPEN_READELF="$TMP/readelf-plain" \
  run_case "a linked name without a version takes no soname" 1 "$TMP/plain" "  libplain.so.1"
GATE="$S"
S="$TMP/gate-plain"
sed 's/^declare -A PINNED=($/&\n  [libplain.so]="test"/' "$GATE" >"$S" || abort "cannot write $S"
grep -qF '[libplain.so]=' "$S" || abort "PINNED is not where the test expects it"
ABSENT="stale pin" run_case "a pinned name without a version takes no soname" 1 "$TMP/plain" "  libplain.so.1"
S="$GATE"

# IGNORED, tried on a copy of the gate with one entry.
GATE="$S"
S="$TMP/gate-ignoring"
sed 's/^declare -A IGNORED=($/&\n  [libration.so]="the word calibration.source"/' "$GATE" >"$S" || abort "cannot write $S"
grep -qF '[libration.so]=' "$S" || abort "IGNORED is not where the test expects it"
run_case "an IGNORED token is accepted" 0 "$TMP/word" "$OK"
run_case "a stale IGNORED entry fails" 1 "$TMP/exact" "IGNORED entries" "  libration.so (the word calibration.source)"
CASES=$((CASES + 1))
out="$(bash "$S" --list "$TMP/word" 2>&1)"
if [ "$out" = "$(printf '%s\n' "${ALL[@]}" | sort)" ]; then
  echo "[PASS] --list leaves out IGNORED"
else
  echo "[FAIL] --list leaves out IGNORED - got: $out"; FAILS=$((FAILS + 1))
fi
S="$GATE"

# list_case <name> <exit code> <exact stdout> <file>; on exit 2 stderr must say why.
list_case() {
  local out rc
  CASES=$((CASES + 1))
  out="$(bash "$S" --list "$4" 2>"$TMP/err")"; rc=$?
  if [ "$rc" -eq "$2" ] && [ "$out" = "$3" ] && { [ "$2" -eq 0 ] || grep -qF '[ERROR]' "$TMP/err"; }; then
    echo "[PASS] $1"
    return
  fi
  echo "[FAIL] $1 - exit $rc, stdout: $out, stderr: $(cat "$TMP/err")"
  FAILS=$((FAILS + 1))
}
PINS=$'libgdk-3.so.0\nlibpulse-simple.so.0\nlibpulse.so.0'
fixture list-glued "${ALL[@]}" "calibration$LINKED" calibrationlibpulse.so.03
list_case "--list of the pinned set, normalised" 0 "$PINS" "$TMP/list-glued"
list_case "--list shows an extra name" 0 $'libasound.so.2\n'"$PINS" "$TMP/extra"
list_case "--list does not compare with the pins" 0 $'libgdk-3.so.0\nlibpulse.so.0' "$TMP/missing"
list_case "--list on a file without names" 2 "" "$TMP/nonames"
list_case "--list on a file that is not an ELF" 2 "" "$TMP/text"

if [ "$CASES" -ne "$EXPECTED_CASES" ]; then
  echo "[FAIL] ran $CASES cases, expected $EXPECTED_CASES"
  FAILS=$((FAILS + 1))
fi
echo "$CASES cases, $FAILS failed"
[ "$FAILS" -eq 0 ]
