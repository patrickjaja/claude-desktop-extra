#!/usr/bin/env bash
#
# Nix launch smoke: start the Nix-built app headless and assert that the main
# window's own page - upstream's bundled claude-ui://bundle/main_window page -
# finished loading. Survival alone proves nothing: when the nixpkgs Electron
# lacks an API upstream calls unconditionally (#392: protocol.registerSource on
# Electron 44.5.1), upstream swallows the failure, the page never loads and the
# app keeps running without logging an error.
#
# Evidence is upstream's own main.log. About 60 s after launch upstream logs
# one line about the main window's page:
#   "[startup-perf] shell page (...) timeline, read at N ms ..."  after that
#       page's did-finish-load fired and a script run inside it answered (PASS)
#   "[startup-perf] shell page (...) had not finished loading by N ms ..."  (FAIL)
#   "[startup-perf] shell page (...) timeline could not be read ..."        (FAIL)
#   "[startup-perf] main window created ... more than a minute has passed, so no
#       window events or shell page line will follow"  (FAIL: the window came
#       too late for the verdict timer, which runs from main-process start)
# Anything else (early exit, no line in time) is a failure: unknown never passes.
#
# Before the launch it checks the four Computer Use / Quick write bridges in
# resources/: each must answer --version (the app's own check before it selects
# one; without it KDE and GNOME silently lose their Computer Use bridge and
# Quick write). --version and ldd do not see libraries a binary only dlopens, so
# the names are listed with check-native-dlopen-names.sh (next to this script)
# and looked up as exact file names in the binary's RPATH, as the loader does.
# A bridge's helper libraries try several names in turn (libfoo.so.0, then
# libfoo.so), so one existing name per library is enough.
#
# The same holds for Anthropic's native module (claude-native-binding.node),
# which dlopens libraries such as libpulse-simple for Quick write's microphone.
# There every listed name must exist in its RPATH, except that a name in
# APP_LOADED_LIBS may instead be proven mapped in the running app's main process
# after the launch.
#
# Usage: scripts/ci-nix-launch-smoke.sh <nix out path>
#   needs on PATH: xvfb-run (CI takes it from the flake's locked nixpkgs),
#   setsid, readelf, GNU grep, sed, and coreutils (cat, chmod, cut, dirname,
#   env, head, mkdir, mktemp, readlink, rm, sleep, sort, tail, tr).
#   NIX_SMOKE_TIMEOUT_SECONDS overrides the 150 s limit.
#
# Everything the app writes goes under one mktemp root (HOME, XDG dirs, TMPDIR);
# only Xvfb's own /tmp/.X11-unix socket and lock file live outside it. Host
# variables that would point the launcher at another profile, config dir or
# display are removed.
set -euo pipefail

OUT="${1:-}"
TIMEOUT_SECONDS="${NIX_SMOKE_TIMEOUT_SECONDS:-150}"
SHELL_LINE='\[startup-perf\] .*shell page.* '
PASS_RE="${SHELL_LINE}timeline, read at"
NOT_LOADED_RE="${SHELL_LINE}had not finished loading"
UNREADABLE_RE="${SHELL_LINE}timeline could not be read"
TOO_LATE_RE='more than a minute has passed, so no window events or shell page line will follow'

if [ -z "$OUT" ] || [ ! -x "$OUT/bin/claude-desktop" ]; then
    echo "::error::ci-nix-launch-smoke: usage: $0 <nix out path with bin/claude-desktop>"
    exit 2
fi
for tool in xvfb-run setsid readelf grep sed cat chmod cut dirname env head mkdir mktemp readlink rm sleep sort tail tr; do
    if ! command -v "$tool" >/dev/null 2>&1; then
        echo "::error::ci-nix-launch-smoke: $tool not found on PATH"
        exit 2
    fi
done
case "$TIMEOUT_SECONDS" in
    ''|*[!0-9]*) echo "::error::ci-nix-launch-smoke: NIX_SMOKE_TIMEOUT_SECONDS='$TIMEOUT_SECONDS' is not a number"; exit 2 ;;
esac

NAMES_GATE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/check-native-dlopen-names.sh"

# The RPATH directories of $1, one per line. Fails when there is none.
rpath_of() {
    local dynamic rpath
    dynamic="$(LC_ALL=C readelf -d "$1")" || return 1
    rpath="$(printf '%s\n' "$dynamic" | sed -nE 's/.*\((RPATH|RUNPATH)\).*\[(.*)\]$/\2/p')"
    [ -n "$rpath" ] || return 1
    printf '%s\n' "$rpath" | tr ':' '\n'
}
# The file the loader would open for name $2 in the directories $1: the exact
# name, so that another version of the library does not count.
in_rpath() {
    local dir
    while IFS= read -r dir; do
        if [ -e "$dir/$2" ]; then echo "$dir/$2"; return 0; fi
    done <<<"$1"
    return 1
}

check_bridge() {
    local bin="$OUT/lib/claude-desktop/resources/$1" out rpath names name lib ok=1
    local -A tried=() hit=()
    if ! out="$("$bin" --version 2>&1)"; then
        echo "::error::Nix output: $1 does not start: $out"
        return 1
    fi
    echo "  $out"
    # No interpreter = static (x11-bridge, wlroots-bridge): nothing to resolve.
    # The kernel would refuse a non-ELF file above, so the name search is enough.
    grep -aqF 'ld-linux' "$bin" || return 0
    if ! rpath="$(rpath_of "$bin")"; then
        echo "::error::Nix output: $1 has no readable RPATH"
        return 1
    fi
    if ! names="$(bash "$NAMES_GATE" --list "$bin")"; then
        echo "::error::Nix output: $NAMES_GATE --list failed, so the library names of $1 are unknown"
        return 1
    fi
    # Empty is a real answer here: every library the bridge names is linked
    # (DT_NEEDED), which --version has just loaded.
    if [ -z "$names" ]; then
        echo "    opens no library at run time"
        return 0
    fi
    for name in $names; do
        lib="${name%.so*}"
        tried[$lib]+=" $name"
        if [ -z "${hit[$lib]:-}" ]; then
            hit[$lib]="$(in_rpath "$rpath" "$name")" || hit[$lib]=""
        fi
    done
    for lib in $(printf '%s\n' "${!tried[@]}" | sort); do
        if [ -n "${hit[$lib]}" ]; then
            echo "    $lib (${tried[$lib]# }) -> ${hit[$lib]}"
        else
            echo "::error::Nix output: $1 opens $lib, but none of these is in its RPATH:${tried[$lib]} (packaging/nix/package.nix, postFixup)"
            ok=0
        fi
    done
    [ "$ok" = 1 ]
}
echo "Nix bridges: $OUT"
bridges_ok=1
for bridge in x11-bridge wlroots-bridge kwin-portal-bridge gnome-portal-bridge; do
    check_bridge "$bridge" || bridges_ok=0
done
[ "$bridges_ok" = 1 ] || exit 1
echo "[PASS] Nix bridges: all four start, every library they open is in the RPATH"

# Names that need no RPATH entry because the app's main process has them mapped.
# What is proven, on every run, is that the name is mapped there after the
# launch. It holds for libgdk-3.so.0 because the Electron binary links
# libgtk-3.so.0, so every app process maps GDK. Entries are exact sonames: one
# without a version would match any version, so it is refused.
APP_LOADED_LIBS="libgdk-3.so.0"
PROVE_LOADED=""
for lib in $APP_LOADED_LIBS; do
    if [[ ! "$lib" =~ \.so(\.[0-9]+)+$ ]]; then
        echo "::error::ci-nix-launch-smoke: APP_LOADED_LIBS entry '$lib' has no version suffix"
        exit 2
    fi
done

check_binding() {
    local node="$OUT/lib/claude-desktop/resources/app.asar.unpacked/node_modules/@ant/claude-native/claude-native-binding.node"
    local rpath names lib found ok=1
    if [ ! -f "$node" ]; then
        echo "::error::Nix output: claude-native-binding.node is missing"
        return 1
    fi
    if ! rpath="$(rpath_of "$node")"; then
        echo "::error::Nix output: claude-native-binding.node has no readable RPATH"
        return 1
    fi
    if ! names="$(bash "$NAMES_GATE" --list "$node")"; then
        echo "::error::Nix output: $NAMES_GATE --list failed, so the library names of claude-native-binding.node are unknown"
        return 1
    fi
    if [ -z "$names" ]; then
        echo "::error::Nix output: $NAMES_GATE --list printed no library name for claude-native-binding.node, so nothing was checked"
        return 1
    fi
    for lib in $names; do
        found="$(in_rpath "$rpath" "$lib")" || found=""
        if [ -n "$found" ]; then
            echo "    $lib -> $found"
        elif [[ " $APP_LOADED_LIBS " == *" $lib "* ]]; then
            echo "    $lib -> not in the RPATH, must be mapped in the app (checked after the launch)"
            PROVE_LOADED="$PROVE_LOADED $lib"
        else
            echo "::error::Nix output: claude-native-binding.node names $lib, which is not in its RPATH (packaging/nix/package.nix, postFixup)"
            ok=0
        fi
    done
    [ "$ok" = 1 ]
}
echo "Nix audio module (claude-native-binding.node):"
check_binding || exit 1

ROOT="$(mktemp -d "${TMPDIR:-/tmp}/cdb-nix-smoke.XXXXXX")"
APP_PID=""
APP_PGID=""

stop_app() {
    [ -n "$APP_PGID" ] || return 0
    # Only the process group this script started.
    kill -TERM -- "-$APP_PGID" 2>/dev/null || true
    for _ in 1 2 3 4 5 6 7 8 9 10; do
        kill -0 -- "-$APP_PGID" 2>/dev/null || break
        sleep 1
    done
    kill -KILL -- "-$APP_PGID" 2>/dev/null || true
    if [ -n "$APP_PID" ]; then wait "$APP_PID" 2>/dev/null || true; fi
    APP_PID=""
    APP_PGID=""
}
cleanup() {
    stop_app
    case "$ROOT" in
        */cdb-nix-smoke.*) rm -rf "$ROOT" 2>/dev/null || { sleep 2; rm -rf "$ROOT" || true; } ;;
    esac
}
trap cleanup EXIT

mkdir -p "$ROOT/home" "$ROOT/config" "$ROOT/cache" "$ROOT/data" "$ROOT/state" "$ROOT/tmp" "$ROOT/run"
chmod 700 "$ROOT/run"
STDERR_LOG="$ROOT/stderr.log"
# Claude/ normally; Claude-3p/ when a managed-settings.json on the host turns on
# 3P mode. First match.
MAIN_LOG=""
find_main_log() {
    local f
    for f in "$ROOT"/config/Claude*/logs/main.log; do
        if [ -f "$f" ]; then MAIN_LOG="$f"; return 0; fi
    done
    return 1
}

fail() {
    echo "::error::$1"
    echo "--- main.log (last 40 lines) ---"
    if [ -n "$MAIN_LOG" ]; then tail -n 40 "$MAIN_LOG"; else echo "(no main.log under $ROOT/config/Claude*/logs/)"; fi
    echo "--- app stderr (last 20 lines) ---"
    tail -n 20 "$STDERR_LOG" 2>/dev/null || true
    exit 1
}

echo "Nix launch smoke: $OUT"
echo "  electron: $(cat "$OUT/lib/claude-desktop/version" 2>/dev/null || echo unknown)"
echo "  limit:    ${TIMEOUT_SECONDS}s (upstream reports the shell page about 60 s after launch)"

# --no-sandbox: the store's chrome-sandbox is not SUID root, and neither a CI
# runner (AppArmor restricts unprivileged user namespaces) nor a root container
# can use Chromium's other sandbox. The wrapper sets CHROME_DEVEL_SANDBOX.
env -u CLAUDE_PROFILE -u CLAUDE_CONFIG_DIR -u CLAUDE_APPIMAGE_PATH -u CLAUDE_APP_ASAR \
    -u WAYLAND_DISPLAY -u XDG_SESSION_TYPE -u ELECTRON_RUN_AS_NODE \
    HOME="$ROOT/home" XDG_CONFIG_HOME="$ROOT/config" XDG_CACHE_HOME="$ROOT/cache" \
    XDG_DATA_HOME="$ROOT/data" XDG_STATE_HOME="$ROOT/state" XDG_RUNTIME_DIR="$ROOT/run" \
    TMPDIR="$ROOT/tmp" \
    setsid xvfb-run -a -s "-screen 0 1280x720x24" \
    "$OUT/bin/claude-desktop" --no-sandbox >"$ROOT/stdout.log" 2>"$STDERR_LOG" &
# Without job control a background job stays in this shell's group, so setsid
# does not fork: $! is the new session's leader and its id is the group id.
APP_PID=$!
APP_PGID=$APP_PID

elapsed=0
while :; do
    if [ -n "$MAIN_LOG" ] || find_main_log; then
        if grep -aqF "$TOO_LATE_RE" "$MAIN_LOG"; then
            fail "Nix-built app opened its main window more than a minute after start: upstream's shell page verdict was skipped (runner too slow or startup hung), so the page load is unproven"
        fi
        if grep -aqE "$NOT_LOADED_RE" "$MAIN_LOG"; then
            fail "Nix-built app never finished loading its bundled shell page (claude-ui://bundle/main_window): the nixpkgs Electron likely lacks an API upstream needs (see the electron pin in flake.nix)"
        fi
        if grep -aqE "$UNREADABLE_RE" "$MAIN_LOG"; then
            fail "Nix-built app loaded its shell page but the page did not answer a script read: the page's renderer is stuck or gone"
        fi
        if grep -aqE "$PASS_RE" "$MAIN_LOG"; then
            break
        fi
    fi
    if ! kill -0 "$APP_PID" 2>/dev/null; then
        code=0; wait "$APP_PID" 2>/dev/null || code=$?
        APP_PID=""
        stop_app
        find_main_log || true
        fail "Nix-built app exited after ${elapsed}s (exit code $code) before upstream reported on its shell page"
    fi
    if [ "$elapsed" -ge "$TIMEOUT_SECONDS" ]; then
        find_main_log || true
        fail "Nix-built app logged no shell page verdict within ${TIMEOUT_SECONDS}s: upstream's [startup-perf] shell page line is missing or was reworded (see AGENTS.md version-sensitive table)"
    fi
    sleep 1
    elapsed=$((elapsed + 1))
done

# The app's main process: in our process group, running the packaged binary,
# without --type= (Chromium's helpers) and not forked by such a process.
app_main_pid() {
    local exe d pid stat cmd ppid pgrp
    exe="$(readlink -f "$OUT/lib/claude-desktop/claude")"
    for d in /proc/[0-9]*; do
        pid="${d#/proc/}"
        [ "$(readlink "$d/exe" 2>/dev/null)" = "$exe" ] || continue
        stat="$(cat "$d/stat" 2>/dev/null)" || continue
        read -r _ ppid pgrp _ <<<"${stat##*) }"
        [ "$pgrp" = "$APP_PGID" ] || continue
        cmd="$(tr '\0' ' ' <"$d/cmdline" 2>/dev/null)" || continue
        case "$cmd" in *--type=*) continue ;; esac
        [ "$(readlink "/proc/$ppid/exe" 2>/dev/null)" != "$exe" ] || continue
        echo "$pid"
        return 0
    done
    return 1
}
# The path of the first file mapped in process $1 whose name is soname $2,
# with or without further numeric parts. Compared as fixed strings.
mapped_file() {
    local path base rest
    while read -r _ _ _ _ _ path; do
        base="${path##*/}"
        rest="${base#"$2"}"
        [ "$rest" != "$base" ] || continue
        if [[ "$rest" =~ ^(\.[0-9]+)*$ ]]; then
            echo "$path"
            return 0
        fi
    done <"/proc/$1/maps"
    return 1
}
if [ -n "$PROVE_LOADED" ]; then
    main_pid="$(app_main_pid)" || fail "Nix output: the app's main process was not found, so it is unproven that it has mapped:$PROVE_LOADED"
    for lib in $PROVE_LOADED; do
        mapped="$(mapped_file "$main_pid" "$lib")" \
            || fail "Nix output: claude-native-binding.node names $lib, which is neither in its RPATH nor mapped in the app's main process (packaging/nix/package.nix, postFixup)"
        echo "    $lib mapped in main process $main_pid: $mapped"
    done
fi
echo "[PASS] Nix audio module: every library it opens at run time is in its RPATH or mapped by the app"

grep -aE "$PASS_RE" "$MAIN_LOG" | head -n 1 | cut -c1-300 || true
finish="$(grep -aoE 'window_did_finish_load_ms: [0-9a-z]+' "$MAIN_LOG" | head -n 1 || true)"
echo "info: ${finish:-window_did_finish_load_ms not logged (the startup-perf block also waits for the claude.ai view)}"
echo "[PASS] Nix launch smoke: the bundled shell page finished loading (${elapsed}s)"
