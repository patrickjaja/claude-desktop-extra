#!/usr/bin/env bash
# Offline unit test for .github/scripts/auto-update-nim-cache.py.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
HELPER="$ROOT/.github/scripts/auto-update-nim-cache.py"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

FAILS=0
pass() { echo "PASS: $1"; }
fail() { echo "FAIL: $1${2:+ - $2}"; FAILS=$((FAILS + 1)); }

make_fixture_work() {
    local w="$1"
    rm -rf "$w"
    mkdir -p "$w/patches/linux" "$w/patches/core" "$w/patches/community" "$w/js"
    cat > "$w/patches/Makefile" <<'EOF'
NIM ?= nim
NIMFLAGS ?= c -d:release --opt:speed --mm:orc --hints:off
SRCS := $(wildcard linux/*.nim community/*.nim core/*.nim)
BINS := $(SRCS:.nim=)
all: $(BINS)
%: %.nim
	@echo "  NIM  $@"
	@cp $< $@ && chmod +x $@
linux/fix_one: ../js/one.js
community/add_two: \
  ../js/two.js
EOF
    echo 'const x = 1;' > "$w/js/one.js"
    echo 'const y = 2;' > "$w/js/two.js"
    echo 'const z = 3;' > "$w/js/static_only.js"
    cat > "$w/patches/linux/fix_one.nim" <<'EOF'
const a = staticRead("../../js/one.js")
EOF
    cat > "$w/patches/community/add_two.nim" <<'EOF'
const b = staticRead("../../js/two.js")
const c = staticRead("../../js/static_only.js")
EOF
    cat > "$w/patches/core/fix_three.nim" <<'EOF'
echo "three"
EOF
    for rel in linux/fix_one community/add_two core/fix_three; do
        printf '#!/bin/sh\necho %s\n' "$rel" > "$w/patches/$rel"
        chmod +x "$w/patches/$rel"
    done
}

CACHE="$TMP/cache"
WORK="$TMP/work"
make_fixture_work "$WORK"

# 1. Save + restore on clean tree
out=$(python3 -I "$HELPER" save "$CACHE" "$WORK" --nim-version "Nim 2.0.0")
[[ "$out" == *"3 binary(ies) cached"* ]] && pass "save caches all 3 binaries" || fail "save count" "$out"

# Simulate fresh git checkout (newer mtime on sources, missing binaries)
rm -f "$WORK/patches/linux/fix_one" "$WORK/patches/community/add_two" "$WORK/patches/core/fix_three"
touch "$WORK/patches/linux/fix_one.nim" "$WORK/patches/community/add_two.nim" "$WORK/patches/core/fix_three.nim"
out=$(python3 -I "$HELPER" restore "$CACHE" "$WORK" --nim-version "Nim 2.0.0")
[[ "$out" == *"3 restored, 0 to build"* ]] && pass "restore restores all 3 binaries" || fail "restore count" "$out"
if [ -x "$WORK/patches/linux/fix_one" ] && [ -x "$WORK/patches/community/add_two" ] && [ -x "$WORK/patches/core/fix_three" ]; then
    pass "restored binaries are executable"
else
    fail "restored binaries missing or not executable"
fi
mk_out=$(make -C "$WORK/patches" -n)
if [[ "$mk_out" == *"Nothing to be done"* ]]; then
    pass "make reports nothing to do after restore"
else
    fail "make wanted to rebuild after restore" "$mk_out"
fi

# 2. Modifying one .nim source invalidates only that target
echo '// changed' >> "$WORK/patches/core/fix_three.nim"
out=$(python3 -I "$HELPER" restore "$CACHE" "$WORK" --nim-version "Nim 2.0.0")
[[ "$out" == *"2 restored, 1 to build"* ]] && pass "nim edit invalidates only 1 target" || fail "nim edit" "$out"
[ ! -e "$WORK/patches/core/fix_three" ] && [ -x "$WORK/patches/linux/fix_one" ] && pass "unchanged binaries kept, edited removed" || fail "nim edit binary state"

# Restore clean state
make_fixture_work "$WORK"
python3 -I "$HELPER" save "$CACHE" "$WORK" --nim-version "Nim 2.0.0" >/dev/null

# 3. Modifying a Makefile js/ dependency invalidates only its target
echo 'const x = 99;' > "$WORK/js/one.js"
out=$(python3 -I "$HELPER" restore "$CACHE" "$WORK" --nim-version "Nim 2.0.0")
[[ "$out" == *"2 restored, 1 to build"* ]] && pass "Makefile js dep edit invalidates only 1 target" || fail "Makefile js dep edit" "$out"
[ ! -e "$WORK/patches/linux/fix_one" ] && [ -x "$WORK/patches/community/add_two" ] && pass "only linux/fix_one invalidated" || fail "Makefile js dep binary state"

# 4. Modifying a staticRead js/ dependency invalidates its target even without Makefile dep
make_fixture_work "$WORK"
python3 -I "$HELPER" save "$CACHE" "$WORK" --nim-version "Nim 2.0.0" >/dev/null
echo 'const z = 42;' > "$WORK/js/static_only.js"
out=$(python3 -I "$HELPER" restore "$CACHE" "$WORK" --nim-version "Nim 2.0.0")
[[ "$out" == *"2 restored, 1 to build"* ]] && pass "staticRead js dep edit invalidates only 1 target" || fail "staticRead js dep edit" "$out"
[ ! -e "$WORK/patches/community/add_two" ] && [ -x "$WORK/patches/linux/fix_one" ] && pass "only community/add_two invalidated" || fail "staticRead js dep binary state"

# 5. Changing nim version invalidates all targets
make_fixture_work "$WORK"
python3 -I "$HELPER" save "$CACHE" "$WORK" --nim-version "Nim 2.0.0" >/dev/null
out=$(python3 -I "$HELPER" restore "$CACHE" "$WORK" --nim-version "Nim 2.2.0")
[[ "$out" == *"nim version mismatch"* ]] && pass "nim version mismatch invalidates cache" || fail "nim version mismatch" "$out"

# 6. Deleting a .nim source removes stale binary on restore and drops it on save
make_fixture_work "$WORK"
python3 -I "$HELPER" save "$CACHE" "$WORK" --nim-version "Nim 2.0.0" >/dev/null
rm -f "$WORK/patches/core/fix_three.nim"
out=$(python3 -I "$HELPER" restore "$CACHE" "$WORK" --nim-version "Nim 2.0.0")
[ ! -e "$WORK/patches/core/fix_three" ] && pass "stale binary removed when .nim deleted" || fail "stale binary not removed"
out=$(python3 -I "$HELPER" save "$CACHE" "$WORK" --nim-version "Nim 2.0.0")
[[ "$out" == *"2 binary(ies) cached"* ]] && pass "save drops deleted target from manifest" || fail "save after delete" "$out"

[ "$FAILS" -eq 0 ] || exit 1
echo "ALL PASSED"
