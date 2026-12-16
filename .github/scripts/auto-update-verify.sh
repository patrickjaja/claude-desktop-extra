#!/usr/bin/env bash
#
# auto-update-verify.sh <version> - deterministic verification of an upstream update.
#
# Run from the root of the work tree to verify (in CI that is a second checkout,
# so nothing here may assume the script lives inside that tree). It:
#   1. fetches the GPG + SHA256 verified official amd64 .deb of exactly <version>
#      (reusing the verification code of .github/scripts/apt-fetch-verify.sh) and
#      extracts a fresh pristine copy to tmp/extract + tmp/app.asar.contents, where
#      the feature harnesses expect it;
#   2. runs every gate in a fixed order, one log each under tmp/auto-update/logs/;
#      a failing gate never stops the others (a gate that cannot run without the
#      build's output is "skipped" with the reason in its log);
#   3. writes tmp/auto-update/verify.json and prints a table.
# Exit 0 only when overall is green.
#
# Gate order and ids are the contract in .agent/PLAN-auto-update-ci.md:
#   build, tests-community, tests-core, tests-linux, sibling-noop, jsonc-sync,
#   site-catalog-sync, then bridge-<name> for every Computer Use repository the
#   session committed in (CDB_BRIDGES_DIR + BRIDGE_BASES set; list order of
#   .github/auto-update-bridges.txt). A bridge gate runs that project's own
#   format, clippy and test commands (auto-update-bridges.sh gate) and counts
#   like any gate: red makes overall red. Bridge gates also run when the .deb
#   cannot be fetched (they do not need it).
#
# Build notes:
#   - SKIP_SMOKE_TEST=1: the Electron smoke test stays off.
#   - Bridges are not special-cased: with no ../computer-use checkout (CI) the
#     build only warns; on a machine that has them it builds them as build-local.sh.
#   - The feature harnesses and the census gates need the compiled Nim patch
#     binaries, so `make` is part of the build gate. If it fails, the harness
#     gates are skipped (they would report SKIP, which counts as pass).
set -euo pipefail

VERSION="${1:-}"
if [[ ! $VERSION =~ ^[0-9]+(\.[0-9]+)+$ ]]; then
    echo "Usage: $0 <version>   (e.g. 19.9903.0)" >&2
    exit 2
fi

ROOT="$(pwd)"
FETCHER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/apt-fetch-verify.sh"
BRIDGES_SH="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/auto-update-bridges.sh"
WORK="$ROOT/tmp/auto-update"
LOGS="$WORK/logs"
DEB_DIR="$ROOT/tmp/auto-update/deb"
BUILD_OUT="$ROOT/build/auto-update"

for need in scripts/build-patched-tarball.sh scripts/run-feature-tests.sh patches/Makefile; do
    if [ ! -e "$ROOT/$need" ]; then
        echo "error: run from the root of a claude-desktop-extra work tree ($need missing)" >&2
        exit 2
    fi
done

# Keep the rest of the work dir: report.md etc. are written by other steps.
rm -rf "$LOGS" "$DEB_DIR" "$WORK/verify.json" "$WORK/make-failed"
mkdir -p "$LOGS" "$DEB_DIR"

GATES=(build tests-community tests-core tests-linux sibling-noop jsonc-sync site-catalog-sync)
BRIDGE_CHANGED=()
if [ -n "${CDB_BRIDGES_DIR:-}" ] && [ -f "${BRIDGE_BASES:-}" ]; then
    mapfile -t BRIDGE_CHANGED < <(bash "$BRIDGES_SH" changed "$CDB_BRIDGES_DIR" "$BRIDGE_BASES")
fi
for b in "${BRIDGE_CHANGED[@]}"; do GATES+=("bridge-$b"); done
declare -A STATUS SECS
for g in "${GATES[@]}"; do
    STATUS[$g]=skipped
    SECS[$g]=0
    echo "not run" > "$LOGS/$g.log"
done

# Write verify.json from the current state (called after every gate, so a crash
# or kill still leaves a complete, valid file).
write_json() {
    local overall=green g
    for g in "${GATES[@]}"; do
        [ "${STATUS[$g]}" = red ] && overall=red
        # a skipped gate without a green build cannot make the run green
        [ "${STATUS[$g]}" = skipped ] && [ "$overall" = green ] && overall=red
    done
    {
        for g in "${GATES[@]}"; do
            printf '%s\t%s\t%s\n' "$g" "${STATUS[$g]}" "${SECS[$g]}"
        done
    } | python3 -I -c '
import json, sys
version, overall, out = sys.argv[1:4]
gates = []
for line in sys.stdin:
    g, st, secs = line.rstrip("\n").split("\t")
    gates.append({"gate": g, "status": st, "seconds": int(secs), "log": "logs/%s.log" % g})
with open(out, "w") as f:
    json.dump({"version": version, "overall": overall, "gates": gates}, f, indent=2)
    f.write("\n")
' "$VERSION" "$overall" "$WORK/verify.json"
    OVERALL="$overall"
}
OVERALL=red
write_json

# Run one gate: run_gate <id> <command...>. Output goes to the gate's log.
run_gate() {
    local id="$1"
    shift
    local start=$SECONDS rc=0
    echo "[auto-update-verify] gate $id: $*" > "$LOGS/$id.log"
    ( "$@" ) >> "$LOGS/$id.log" 2>&1 || rc=$?
    SECS[$id]=$((SECONDS - start))
    if [ "$rc" -eq 0 ]; then STATUS[$id]=green; else STATUS[$id]=red; echo "[auto-update-verify] exit code $rc" >> "$LOGS/$id.log"; fi
    write_json
}

skip_gate() {
    STATUS[$1]=skipped
    SECS[$1]=0
    echo "skipped: $2" > "$LOGS/$1.log"
    write_json
}

print_table() {
    echo
    printf '%-26s %-8s %8s  %s\n' GATE STATUS SECONDS LOG
    local g
    for g in "${GATES[@]}"; do
        printf '%-26s %-8s %8s  logs/%s.log\n' "$g" "${STATUS[$g]}" "${SECS[$g]}" "$g"
    done
    echo "overall: $OVERALL (tmp/auto-update/verify.json), total ${SECONDS}s"
}

# ---------------------------------------------------------------- step 1: inputs
# Verified .deb of exactly $VERSION via the shared fetcher (signed Release ->
# Packages SHA256 -> .deb SHA256, committed key as trust anchor).
fetch_deb() {
    local out
    out="$("$FETCHER" download amd64 "$DEB_DIR" "$VERSION")" || return 1
    echo "$out" > "$DEB_DIR/deb-path"
}

# Fresh pristine extract where the harnesses look for it (never the patched tree).
extract_pristine() {
    local deb="$1" ar_dir data
    rm -rf "$ROOT/tmp/extract" "$ROOT/tmp/app.asar.contents"
    ar_dir="$(mktemp -d "$DEB_DIR/ar.XXXXXX")"
    (cd "$ar_dir" && ar x "$deb")
    data="$(ls "$ar_dir"/data.tar.* | head -1)"
    mkdir -p "$ROOT/tmp/extract"
    tar -xf "$data" -C "$ROOT/tmp/extract"
    rm -rf "$ar_dir"
    asar extract "$ROOT/tmp/extract/usr/lib/claude-desktop/resources/app.asar" "$ROOT/tmp/app.asar.contents"
    test -f "$ROOT/tmp/app.asar.contents/.vite/build/index.js"
}

bridge_gates() {
    local b
    for b in "${BRIDGE_CHANGED[@]}"; do
        run_gate "bridge-$b" bash "$BRIDGES_SH" gate "$b" "$CDB_BRIDGES_DIR"
    done
}

INPUTS_OK=1
{
    echo "[auto-update-verify] fetching verified .deb for $VERSION"
    fetch_deb && extract_pristine "$(cat "$DEB_DIR/deb-path")"
} > "$LOGS/fetch.log" 2>&1 || INPUTS_OK=0

if [ "$INPUTS_OK" -ne 1 ]; then
    for g in "${GATES[@]}"; do
        case "$g" in bridge-*) continue ;; esac
        skip_gate "$g" "pristine inputs for $VERSION unavailable, see fetch.log below"
        cat "$LOGS/fetch.log" >> "$LOGS/$g.log"
    done
    STATUS[build]=red
    write_json
    bridge_gates
    print_table
    exit 1
fi
DEB="$(cat "$DEB_DIR/deb-path")"

# ---------------------------------------------------------------- step 2: gates
build_gate() {
    cd "$ROOT"
    make -C patches -j"$(nproc)" || { echo "[auto-update-verify] patch compile failed" >&2; touch "$WORK/make-failed"; return 1; }
    rm -rf "$BUILD_OUT"
    SKIP_SMOKE_TEST=1 SKIP_TARBALL=1 scripts/build-patched-tarball.sh "$DEB" "$BUILD_OUT" 1
}
run_gate build build_gate

tests_gate() {
    cd "$ROOT"
    bash scripts/run-feature-tests.sh "$1"
}
for cat in community core linux; do
    if [ -e "$WORK/make-failed" ]; then
        skip_gate "tests-$cat" "patch binaries did not compile (see build.log); the harnesses would skip silently"
    else
        run_gate "tests-$cat" tests_gate "$cat"
    fi
done

run_gate sibling-noop bash -c 'cd "$1" && bash scripts/check-patch-sibling-noop.sh' _ "$ROOT"
run_gate jsonc-sync bash -c 'cd "$1" && bash scripts/check-jsonc-template-sync.sh' _ "$ROOT"
run_gate site-catalog-sync bash -c 'cd "$1" && bash scripts/check-site-catalog-sync.sh' _ "$ROOT"
bridge_gates

# ---------------------------------------------------------------- step 3: report
write_json
print_table
[ "$OVERALL" = green ]
