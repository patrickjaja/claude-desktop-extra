#!/usr/bin/env bash
# Claude Desktop launcher for Linux
#
# Handles Wayland/X11 detection, Electron flags, GPU fallback, and stale lock cleanup.
# Works across all packaging formats (Arch, RPM, DEB, AppImage, Nix).
#
# Environment variables:
#   CLAUDE_USE_XWAYLAND=1    - Force XWayland instead of native Wayland (escape hatch;
#                              needs DISPLAY, i.e. a running XWayland; see below)
#   CLAUDE_GPU_BACKEND=angle-gl - Render via ANGLE's GL backend instead of the
#                              native Wayland/GBM path (keeps GPU acceleration;
#                              fixes GPU-process crashes on some drivers, e.g.
#                              Intel xe - try before CLAUDE_DISABLE_GPU)
#   CLAUDE_DISABLE_GPU=1     - Disable GPU compositing (fixes white screen on some systems)
#   CLAUDE_DISABLE_GPU=full  - Disable GPU entirely (more aggressive fallback)
#   CLAUDE_PASSWORD_STORE    - Force --password-store=<value>; 'auto' disables
#                              the launcher's Secret Service detection (issue #191)
#   CLAUDE_ELECTRON          - Override path to Electron binary (set by the Nix
#                              wrapper and the AppImage; profiles refresh from it)
#   CLAUDE_LAUNCHER          - Command autostart/profile entries run; a value set
#                              by a package wrapper (Nix) is kept
#   CLAUDE_DISABLE_SANDBOX=1 - Launch with --no-sandbox (the AppImage always does)
#   CLAUDE_APP_ASAR          - Deprecated, ignored (Electron auto-loads the
#                              exe-adjacent resources/app.asar)
#   CLAUDE_DISABLE_SYSTEMD_SCOPE=1
#                            - Skip the systemd --user --scope wrapper (for
#                              sandboxes without access to the systemd private
#                              socket; portal app identity may not resolve)
#   CLAUDE_KEEP_TTY=1        - Do not detach from the controlling terminal even
#                              when launched as a background job on one. Only
#                              affects startx/xinit-style sessions; see the
#                              tty-detach block in the Launch section
#   CLAUDE_NATIVE_TITLEBAR=1 - Restore the native titlebar on Linux
#                              (frame:true + titleBarStyle:"default"). Default
#                              is the integrated titlebar with overlay. Also
#                              via --native-titlebar.
#   CLAUDE_NO_WINDOW_CONTROLS=1
#                            - Frameless window with no window-control buttons
#                              (frame:false + hasShadow:false, no overlay).
#                              Removes the 4 px border Chromium paints around
#                              frameless windows on xfwm4/i3/Awesome. Close or
#                              minimize via your WM (e.g. Alt+F4). Also via
#                              --no-window-controls.

set -euo pipefail

# APP_ID is the bundled Electron binary basename only - cosmetic (argv[0] /
# /proc/self/exe). It is intentionally NOT the .desktop filename (see DESKTOP_ID
# below) and NOT the systemd scope name anymore (the scope now uses DESKTOP_ID so
# xdg-desktop-portal's cgroup→.desktop resolution finds the renamed file; see the
# Launch section).
#
# IMPORTANT: APP_ID is NOT the window's WM_CLASS / Wayland app_id either. That
# value is "com.anthropic.Claude" (verified via xprop/wmctrl) and comes from
# Chromium's GetXdgAppId(), which reads the app's desktopName
# ("com.anthropic.Claude.desktop" in app.asar package.json - upstream's own) and
# ignores the binary basename / --class / argv[0].
APP_ID='claude'

# The .desktop filename is a SEPARATE identity (DESKTOP_ID), computed below once
# the profile is known. The default-profile launcher ships as
# "com.anthropic.Claude.desktop" so the filename equals the window's Wayland
# app_id ("com.anthropic.Claude"). On native Wayland there is no WM_CLASS, so
# GNOME/KDE match the window to its .desktop entry by app_id == .desktop filename;
# a mismatched filename makes the dock/Alt-Tab icon fall back to a generic one
# (issue #148). StartupWMClass (== DESKTOP_ID, set in every .desktop we write)
# covers X11/XWayland. So BOTH match keys agree: filename == app_id (Wayland)
# and StartupWMClass == app_id (X11). A named profile's windows take
# "com.anthropic.Claude-<name>" as app_id / WM_CLASS whenever its per-profile
# .desktop file exists (the app picks the identity up from that file), which
# is why the per-profile files carry StartupWMClass=com.anthropic.Claude-<name>. The reverse-DNS id also lets
# xdg-desktop-portal persist Computer Use grants on KDE. See the DESKTOP_ID
# assignment after profile resolution below.

# ---------------------------------------------------------------------------
# PATH
# ---------------------------------------------------------------------------
# Guarantee a usable PATH. When Claude is launched from a .desktop file
# (GNOME/XFCE/KDE menu), the systemd --user scope can start with an EMPTY PATH -
# the display-manager-spawned graphical session and the systemd user manager
# often carry no PATH. That breaks any feature that resolves a binary via $PATH;
# in particular the Cowork VM probe's fallback for a QEMU outside /usr/bin walks
# process.env.PATH for `qemu-system-<arch>` (see _cowork_qemu_probe below), so
# an empty PATH makes Cowork report "VM not supported" and the workspace
# Download button do nothing - even though qemu is installed. (Terminal launches
# are unaffected: they inherit the shell's PATH.)
# We export an explicit PATH that always includes the standard system bindirs
# (where qemu/virtiofsd live), appended to whatever the launcher inherited, and
# propagate it into the scope with --setenv at exec time.
#
# This runs FIRST, before anything else in the file: the launcher itself shells
# out to mkdir, find, ps, python3, gsettings, gdbus and setsid long before it
# reaches the exec, and with an inherited empty PATH the very first `mkdir` in
# the Logging block below died with "command not found" and the app never
# started at all.
_claude_path="${PATH:-}"
for _d in /usr/local/bin /usr/bin /bin /usr/local/sbin /usr/sbin /sbin; do
    case ":${_claude_path}:" in
        *":${_d}:"*) : ;;                       # already present
        *) _claude_path="${_claude_path:+${_claude_path}:}${_d}" ;;
    esac
done
export PATH="$_claude_path"

# How the app finds QEMU (4.29.0+, with fix_cowork_firmware_paths_linux
# sub-patch D): the first executable (X_OK) of
#   1. $CLAUDE_QEMU_PATH, if set to an absolute path (our override),
#   2. /usr/bin/qemu-system-<arch> (upstream's only candidate since 4.29.0),
#   3. <dir>/qemu-system-<arch> for each dir of the TOOL PATH (our fallback;
#      upstream itself walked PATH up to 3.6556.2): upstream's narrowed PATH
#      plus the root-owned read-only dirs of the PATH the app is started with
#      (see _diag_tool_path), skipping paths containing ',' or '='
#      (cowork-linux-helper rejects those QEMU option separators).
# The resolved absolute path is passed to cowork-linux-helper, which execs it.
# _cowork_qemu_probe replicates that order for --diagnose. Args: binary name,
# the dirs to walk (--diagnose passes the TOOL PATH), override, and the /usr/bin
# dir (a parameter only so tests can fake it).
_cowork_qemu_probe() {
    local bin=$1 path=$2 override=$3 usr_bin=${4:-/usr/bin} _d _c
    local -a cands=()
    [[ $override == /* ]] && cands+=("$override")
    cands+=("$usr_bin/$bin")
    local -a _dirs=()
    IFS=: read -r -a _dirs <<<"$path"
    for _d in "${_dirs[@]}"; do
        [[ $_d == /* ]] || continue
        while [[ $_d == */ ]]; do _d=${_d%/}; done
        _c="$_d/$bin"
        [[ $_c == *[,=]* ]] && continue
        cands+=("$_c")
    done
    for _c in "${cands[@]}"; do
        [[ -x $_c ]] && { echo "$_c"; return 0; }
    done
    return 1
}

# RHEL 9 / Rocky / Alma ship QEMU only as /usr/libexec/qemu-kvm: no
# /usr/bin/qemu-system-<arch>, nothing on PATH, so Cowork reports "requires
# QEMU" with qemu-kvm installed. The rpm ships qemu-shim/qemu-system-<arch>
# symlinks to it (the helper's command line boots unchanged on RHEL qemu-kvm);
# the app's TOOL PATH fallback (step 3 above) finds the shim once this dir is
# on the PATH the app is started with: upstream's narrowed PATH drops it, but
# the dir is root-owned and read-only, so it passes upstream's trust rule.
# Appended (last, once) whenever qemu-kvm exists and the shim is installed -
# only the rpm ships it, so every other install keeps its PATH unchanged. No
# check for another qemu-system-<arch> on PATH: a copy in a user-writable dir
# (~/.local/bin) is ignored by the app, so it must not suppress the shim, and a
# real QEMU still wins (the app checks /usr/bin and the narrowed system dirs
# first, then the started dirs in order, the shim last).
_cowork_qemu_shim_path() {
    local path=$1 arch=$2 qemu_kvm=$3 shim_dir=$4 bin
    case "$arch" in
        x86_64) bin=qemu-system-x86_64 ;;
        aarch64 | arm64) bin=qemu-system-aarch64 ;;
        *) echo "$path"; return 0 ;;
    esac
    if [[ ":$path:" != *":$shim_dir:"* && -x "$qemu_kvm" && -x "$shim_dir/$bin" ]]; then
        echo "${path:+${path}:}${shim_dir}"
    else
        echo "$path"
    fi
}
# _claude_path too: the systemd scope exec passes it via --setenv=PATH.
_claude_path="$(_cowork_qemu_shim_path "$PATH" "$(uname -m)" /usr/libexec/qemu-kvm /usr/lib/claude-desktop/qemu-shim)"
PATH="$_claude_path"

# ---------------------------------------------------------------------------
# Logging
# ---------------------------------------------------------------------------
# Defined up here (before any caller) because functions like _appimage_integrate
# run during early startup and call log(); bash resolves a called function's name
# at call time, so a later definition would print "log: command not found" (#142).

LOG_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/claude-desktop"
# Never fatal. Under `set -e` an unwritable ~/.cache (root-owned after one
# `sudo claude-desktop`, a full disk, a quota) made this the first thing that
# ran and the last: the launcher exited 1 before anything else, and from a
# desktop icon the user saw an app that simply does not open. Logging is a
# convenience; it must not be able to stop the app from starting.
mkdir -p "$LOG_DIR" 2>/dev/null || true
LOG_FILE="$LOG_DIR/launcher.log"
# Only written when we detach from a controlling terminal (see the tty-detach
# block in the Launch section). Terminal launches keep the caller's stdio.
STDIO_LOG="$LOG_DIR/stdout.log"

# Rotate the logs if they grow too large. log() only ever appends (one or
# more lines per launch), so without a cap the file grows unboundedly over
# weeks of use; stdout.log collects the app's own (far chattier) output on
# detached launches. We keep a single rotated backup each (.old). This block
# runs on every startup and must never abort the launcher itself, so every
# step is guarded: a missing file or an odd stat must not stop Claude from
# opening. See issue #132 (the unbounded-growth half; the O(n^2) awk hang it
# also describes belongs to a different project and does not exist here).
_LOG_MAX_BYTES=$((2 * 1024 * 1024))  # 2 MiB
for _lf in "$LOG_FILE" "$STDIO_LOG"; do
    [[ -f $_lf ]] || continue
    _log_size=$(stat -c %s "$_lf" 2>/dev/null || echo 0)
    if [[ $_log_size =~ ^[0-9]+$ ]] && (( _log_size > _LOG_MAX_BYTES )); then
        mv -f "$_lf" "$_lf.old" 2>/dev/null || true
    fi
done

# The group's redirect covers the append's OWN failure too: bash applies
# redirections left to right, so `>> "$LOG_FILE" 2>/dev/null` would still print
# "No such file or directory" to the real stderr before the suppression took
# effect. An unwritable log must be completely silent, not merely non-fatal.
log() { { echo "$(date '+%Y-%m-%d %H:%M:%S') $1" >> "$LOG_FILE"; } 2>/dev/null || true; }

# ---------------------------------------------------------------------------
# Profile resolution
# ---------------------------------------------------------------------------
# A profile gives an instance its own userData dir (and therefore SingletonLock,
# logins, logs, spaces.json, custom themes), its own cowork + Quick Entry
# sockets, its own Claude Code config dir, and its own systemd scope name.
#
# Resolution order (strongest first):
#   1. --profile=<name> or --profile <name> on argv - overwrites whatever is set
#   2. CLAUDE_PROFILE env var (so child processes inherit the running profile)
#   3. Invocation basename matching `claude-desktop-<name>` (symlink-launched),
#      consulted only when the env var is empty
#
# So an exported CLAUDE_PROFILE BEATS the basename: running claude-desktop-work
# from a shell that exports CLAUDE_PROFILE=personal launches `personal`. That is
# deliberate - a profile's own child processes must stay in their profile - but
# it is the opposite of what a symlink's name suggests, so pass --profile
# explicitly when you need to be sure.
#
# The bare name `default` is reserved and means "no suffix; paths unchanged
# from the v1 single-instance layout". Empty is the same as default. Valid
# profile names match [a-zA-Z0-9_-]+.

_invocation_basename="${0##*/}"
if [[ -z "${CLAUDE_PROFILE:-}" && "$_invocation_basename" =~ ^claude-desktop-([a-zA-Z0-9_-]+)$ ]]; then
    CLAUDE_PROFILE="${BASH_REMATCH[1]}"
fi

# Strip launcher-only flags from argv before subcommand dispatch and Electron
# pass-through:
#   --profile=NAME / --profile NAME: sets CLAUDE_PROFILE
#   --no-systemd-scope:              sets CLAUDE_DISABLE_SYSTEMD_SCOPE=1
#   --native-titlebar:               sets CLAUDE_NATIVE_TITLEBAR=1
#   --no-window-controls:            sets CLAUDE_NO_WINDOW_CONTROLS=1
#   --1p / --3p:                     persist deploymentMode before launch
_deployment_mode=""
_filtered_args=()
while (( $# > 0 )); do
    case "$1" in
        --profile=*)
            CLAUDE_PROFILE="${1#--profile=}"
            shift
            ;;
        --profile)
            shift
            if (( $# == 0 )); then
                echo >&2 'claude-desktop: --profile requires an argument'
                exit 2
            fi
            CLAUDE_PROFILE="$1"
            shift
            ;;
        --no-systemd-scope)
            # Exported like its neighbours below: the SSO URL re-exec replaces
            # this process, and an unexported value would not survive it.
            export CLAUDE_DISABLE_SYSTEMD_SCOPE=1
            shift
            ;;
        --native-titlebar)
            export CLAUDE_NATIVE_TITLEBAR=1
            shift
            ;;
        --no-window-controls)
            export CLAUDE_NO_WINDOW_CONTROLS=1
            shift
            ;;
        --1p|--3p)
            _deployment_mode="${1#--}"
            shift
            ;;
        --boot-1p-once)
            echo >&2 'claude-desktop: --boot-1p-once was removed upstream (official .deb builds no longer read it).'
            echo >&2 'Use --1p or --3p instead: persists deploymentMode until switched back.'
            exit 2
            ;;
        *)
            _filtered_args+=("$1")
            shift
            ;;
    esac
done
if (( ${#_filtered_args[@]} > 0 )); then
    set -- "${_filtered_args[@]}"
else
    set --
fi

if [[ "${CLAUDE_PROFILE:-}" == "default" ]]; then
    unset CLAUDE_PROFILE
fi
if [[ -n "${CLAUDE_PROFILE:-}" ]]; then
    if ! [[ "$CLAUDE_PROFILE" =~ ^[a-zA-Z0-9_-]+$ ]]; then
        echo >&2 "claude-desktop: invalid profile name '$CLAUDE_PROFILE' (allowed: [a-zA-Z0-9_-])"
        exit 2
    fi
    profile_suffix="-${CLAUDE_PROFILE}"
    export CLAUDE_PROFILE
    # Relocate Claude Code's config dir so a profile's spawned `claude`
    # processes don't share state with the user's other profiles. Honored by
    # the @anthropic-ai/claude-code CLI (settings.json, projects/, sessions,
    # plugins). Inherited by child_process.spawn unless the JS explicitly
    # overrides env. Only set when a profile is active so default behavior
    # is unchanged. See anthropics/claude-code#2986 for known caveats.
    if [[ -z "${CLAUDE_CONFIG_DIR:-}" ]]; then
        export CLAUDE_CONFIG_DIR="$HOME/.claude${profile_suffix}"
    fi
else
    profile_suffix=""
fi

# Per-profile Electron userData (also resolves SingletonLock to the per-profile
# dir, so logins/logs/spaces.json/custom themes are auto-isolated). Must be
# computed early because subcommands like --diagnose reference it before the
# launch flow's SingletonLock cleanup block runs.
config_dir="${XDG_CONFIG_HOME:-$HOME/.config}/Claude${profile_suffix}"

# .desktop filename identity (see the DESKTOP_ID note in the APP_ID header).
# Default profile → "com.anthropic.Claude"; named → "com.anthropic.Claude-<name>".
# Distinct from APP_ID (the cosmetic binary/scope basename, still "claude").
DESKTOP_ID="com.anthropic.Claude${profile_suffix}"

# ---------------------------------------------------------------------------
# URL handler profile routing (SSO callback dispatch)
# ---------------------------------------------------------------------------
# When the system XDG handler fires `claude-desktop %u` for a claude:// URL
# (e.g. an SSO auth callback), the default profile would normally consume the
# URL, breaking login flows initiated from a named profile.
#
# The companion patch `fix_profile_url_routing.nim` makes each running profile
# write a marker file at $XDG_RUNTIME_DIR/claude-desktop-pending-auth-<name>
# whenever it opens an auth-ish URL via shell.openExternal. Here we look for
# the most recent fresh marker (<5 min old) and re-exec the launcher under
# that profile, so Electron's second-instance event delivers the URL to the
# right window.
#
# Skipped if a profile is already explicitly set, or if no claude:// URL is
# present in argv. See README.md ("SSO and URL routing" subsection) for
# semantics, limitations, and known failure modes.

if [[ -z "${CLAUDE_PROFILE:-}" ]]; then
    _claude_url=""
    for _a in "$@"; do
        case "$_a" in
            claude://*|claude-desktop://*)
                _claude_url="$_a"
                break
                ;;
        esac
    done
    if [[ -n "$_claude_url" ]]; then
        _runtime_dir="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
        # Most recently modified marker, max 5 min old, name validates as profile.
        # `|| _marker=""` because 2>/dev/null hides find's message but not its
        # status: with pipefail, a missing or unreadable runtime dir (su - user,
        # a container, a non-systemd session) failed the assignment and set -e
        # exited 1 with no output at all - every claude:// link, and so every
        # SSO callback, silently did nothing.
        _marker=$(find "$_runtime_dir" -maxdepth 1 -type f \
            -name 'claude-desktop-pending-auth-*' -mmin -5 \
            -printf '%T@ %p\n' 2>/dev/null \
            | sort -nr | head -1 | awk '{print $2}') || _marker=""
        if [[ -n "$_marker" && -f "$_marker" ]]; then
            _routed_profile="${_marker##*/claude-desktop-pending-auth-}"
            if [[ "$_routed_profile" =~ ^[a-zA-Z0-9_-]+$ ]]; then
                rm -f "$_marker"
                # The default profile uses the literal string "default" as
                # its marker suffix so its callbacks beat any stale named-
                # profile markers (otherwise an old work-profile marker
                # would hijack the default profile's SSO login). Don't
                # re-exec when the winning marker is the default profile —
                # we're already on it (no --profile flag was passed).
                if [[ "$_routed_profile" != "default" ]]; then
                    # Re-exec under the routed profile. The exec replaces
                    # this process so we don't need any further cleanup.
                    # The receiving profile will see the URL via its
                    # second-instance handler (or as initial argv if it
                    # isn't running yet).
                    exec "$0" "--profile=$_routed_profile" "$@"
                fi
            fi
        fi
    fi
fi

# ---------------------------------------------------------------------------
# Deployment-mode selector (--1p / --3p)
# ---------------------------------------------------------------------------
# The app's bootstrap (index.pre.js) decides 1p vs 3p BEFORE the main window
# exists: it loads /etc/claude-desktop/managed-settings.json if present,
# otherwise the applied local-settings entry in <userData>-3p/configLibrary/,
# and boots 3p (relocating userData to <userData>-3p) when that config carries
# an inference block - unless the persisted key `deploymentMode` in
# <userData>-3p/claude_desktop_config.json equals "1p". The upstream one-shot
# flag --boot-1p-once was removed in the official .deb, so that persisted key
# is the only user-side switch left. --1p/--3p write it before launch.
#
# Notes:
#  - Persistent, not one-shot: plain launches keep the last choice.
#  - Cannot override a managed config with authentication.disableClaudeAiSignIn
#    (enterprise-enforced 3p wins over the "1p" key by design).
#  - Placed after the SSO profile-routing re-exec so a routed launch writes to
#    the final profile's dir. Takes effect on the next full app start - if an
#    instance is already running, quit it first.
if [[ -n "$_deployment_mode" ]]; then
    _mode_dir="${config_dir}-3p"
    _mode_file="${_mode_dir}/claude_desktop_config.json"
    mkdir -p "$_mode_dir"
    if [[ -f "$_mode_file" ]]; then
        if command -v python3 >/dev/null 2>&1; then
            python3 - "$_mode_file" "$_deployment_mode" <<'PY'
import json, sys
path, mode = sys.argv[1], sys.argv[2]
try:
    with open(path) as f:
        data = json.load(f)
except (ValueError, OSError):
    data = {}
if not isinstance(data, dict):
    data = {}
data["deploymentMode"] = mode
with open(path, "w") as f:
    json.dump(data, f, indent=2)
    f.write("\n")
PY
        else
            echo >&2 "claude-desktop: --${_deployment_mode} needs python3 to edit ${_mode_file} - not found"
            exit 2
        fi
    else
        printf '{\n  "deploymentMode": "%s"\n}\n' "$_deployment_mode" > "$_mode_file"
    fi
    echo "[launcher] deploymentMode=${_deployment_mode} persisted to ${_mode_file}" >&2
fi

# ---------------------------------------------------------------------------
# Path discovery (supports Arch, RPM, DEB, AppImage layouts)
# ---------------------------------------------------------------------------

ELECTRON_BIN="${CLAUDE_ELECTRON:-}"

# The bundled Electron binary is named after APP_ID (cosmetic argv[0] / scope
# hint). NOTE: the binary basename does NOT set the window WM_CLASS - that comes
# from the app's desktop name: "com.anthropic.Claude", or for a named profile
# with a per-profile .desktop file "com.anthropic.Claude-<name>"; see the
# APP_ID header above and issue #148.
#
# The app itself is NEVER passed on the command line: the official build's
# OnlyLoadAppFromAsar fuse makes Electron load the exe-adjacent
# resources/app.asar and nothing else, so the binary's directory fully
# determines the app (the install trees ship them adjacent, and per-profile
# dirs mirror resources/ as a sibling symlink).
#
# When a profile is active, prefer the user-local copy at
# ~/.local/lib/claude-desktop/<APP_ID>-<profile> created by --create-profile.
# (The binary basename gives the process its own argv[0] only; the window's
# WM_CLASS / app_id follows the per-profile .desktop file, see the APP_ID header.)
if [[ -z "$ELECTRON_BIN" ]]; then
    candidates=()
    if [[ -n "$profile_suffix" ]]; then
        candidates+=("$HOME/.local/lib/claude-desktop/${APP_ID}${profile_suffix}")
    fi
    candidates+=(
        "/usr/lib/claude-desktop/${APP_ID}"
        # Legacy path: Arch installs before the claude-desktop-extra rename.
        "/usr/lib/claude-desktop-bin/${APP_ID}"
    )
    for candidate in "${candidates[@]}"; do
        if [[ -x "$candidate" ]]; then
            ELECTRON_BIN="$candidate"
            break
        fi
    done
fi

if [[ -z "$ELECTRON_BIN" || ! -x "$ELECTRON_BIN" ]]; then
    # Subcommands that report or clean up need no binary, and refusing them here
    # meant the tools for diagnosing and undoing a broken install were exactly
    # the ones a broken install disabled: --diagnose could not run, and
    # --delete-profile / --unintegrate could not remove the symlinks and
    # .desktop files left behind after the package was uninstalled.
    case "${1:-}" in
        --help|-h|--version|-V|--list-profiles|--diagnose|--unintegrate|\
        --uninstall-gnome-hotkey|--install-gnome-hotkey|--delete-profile|--delete-profile=*|\
        --reset-screen-sharing|--reset-extra)
            echo >&2 'claude-desktop: Electron binary not found; continuing (this subcommand does not need it).'
            ;;
        *)
            echo >&2 'claude-desktop: Claude Desktop Electron binary not found.'
            echo >&2 "Searched: /usr/lib/claude-desktop/${APP_ID}, /usr/lib/claude-desktop-bin/${APP_ID}"
            echo >&2 'Set CLAUDE_ELECTRON=/path/to/claude to override.'
            exit 1
            ;;
    esac
fi

# Informational: the asar Electron will auto-load. The hard existence check
# happens right before exec (after any per-profile refresh has run).
APP_ASAR="$(dirname "$ELECTRON_BIN")/resources/app.asar"

if [[ -n "${CLAUDE_APP_ASAR:-}" && "${CLAUDE_APP_ASAR}" != "$APP_ASAR" ]]; then
    echo >&2 "claude-desktop: CLAUDE_APP_ASAR is deprecated and ignored - Electron auto-loads $APP_ASAR"
    echo >&2 '  (to run a different app.asar, place it in a directory tree next to its own Electron binary and set CLAUDE_ELECTRON)'
fi

# ---------------------------------------------------------------------------
# CLI subcommands: --install-gnome-hotkey / --uninstall-gnome-hotkey / --toggle /
#                  --reload-theme / --diagnose / --reset-screen-sharing /
#                  --reset-extra
# ---------------------------------------------------------------------------
# Early-exit subcommands intercepted BEFORE Electron is launched. These do
# not bring up the app - they configure the environment or report diagnostics.
#
# `--toggle` tries the fast socket path first (~5-25 ms). If the socket is
# unavailable (app not running), it falls through to launch Electron with
# --toggle in argv so the patched second-instance / first-instance handler
# can fire the Quick Entry show function.
#
# `--reload-theme` sends the `reload-theme` command over the same socket
# (patches/core/fix_quick_entry_cli_toggle.nim sub-patch D) and prints the
# one-line JSON reply. If the socket is unusable but the app is running, it
# falls through to Electron's second-instance path with --reload-theme in
# argv; if the app is not running at all it exits 1 instead of starting it.
#
# Slot path for the gsettings GNOME custom keybinding. Stable across runs so
# --install/--uninstall can find it.
GNOME_HOTKEY_SLOT='/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/claude-desktop-quick-entry/'
GNOME_HOTKEY_ROOT='org.gnome.settings-daemon.plugins.media-keys'
GNOME_HOTKEY_DEFAULT='<Primary><Alt>space'

# Check that the session looks like GNOME (or at least has gnome-settings-daemon
# handling custom keybindings). Returns 0 if ok, 1 with a stderr message if not.
_require_gnome_gsettings() {
    if ! command -v gsettings &>/dev/null; then
        echo >&2 'claude-desktop: gsettings not found. This command requires GNOME / gnome-settings-daemon.'
        return 1
    fi
    if ! gsettings list-keys "$GNOME_HOTKEY_ROOT" 2>/dev/null | grep -q '^custom-keybindings$'; then
        echo >&2 "claude-desktop: schema '$GNOME_HOTKEY_ROOT' not available. This command requires GNOME."
        return 1
    fi
}

_install_gnome_hotkey() {
    local accel="${1:-$GNOME_HOTKEY_DEFAULT}"
    _require_gnome_gsettings || return 1

    # Python helper: safely parse the Python-list string from `gsettings get`
    # and append our slot if absent. Prints the new value as a Python list.
    local new_array
    if ! new_array=$(
        gsettings get "$GNOME_HOTKEY_ROOT" custom-keybindings \
        | python3 -c "
import ast, sys
raw = sys.stdin.read().strip()
# gsettings prints '@as []' for empty, otherwise a Python-list literal
if raw.startswith('@as '):
    raw = raw[len('@as '):]
try:
    arr = ast.literal_eval(raw)
except (ValueError, SyntaxError):
    print('PARSE_ERROR', file=sys.stderr)
    sys.exit(2)
slot = '$GNOME_HOTKEY_SLOT'
if slot not in arr:
    arr.append(slot)
print(repr(arr))
"
    ); then
        echo >&2 'claude-desktop: failed to parse existing custom-keybindings array'
        return 1
    fi

    gsettings set "$GNOME_HOTKEY_ROOT" custom-keybindings "$new_array"
    # Per-slot schema writes. Use ':' form to scope the schema to our slot.
    gsettings set "${GNOME_HOTKEY_ROOT}.custom-keybinding:${GNOME_HOTKEY_SLOT}" name 'Claude Desktop Quick Entry'
    gsettings set "${GNOME_HOTKEY_ROOT}.custom-keybinding:${GNOME_HOTKEY_SLOT}" command 'claude-desktop --toggle'
    gsettings set "${GNOME_HOTKEY_ROOT}.custom-keybinding:${GNOME_HOTKEY_SLOT}" binding "$accel"

    echo "Installed GNOME hotkey: $accel → claude-desktop --toggle"
    echo "Test it by pressing $accel from any window (Claude does not need to be focused)."
    echo "To change the accelerator later: claude-desktop --install-gnome-hotkey '<Super>space'"
    echo "To remove: claude-desktop --uninstall-gnome-hotkey"
    return 0
}

_uninstall_gnome_hotkey() {
    _require_gnome_gsettings || return 1

    local new_array
    if ! new_array=$(
        gsettings get "$GNOME_HOTKEY_ROOT" custom-keybindings \
        | python3 -c "
import ast, sys
raw = sys.stdin.read().strip()
if raw.startswith('@as '):
    raw = raw[len('@as '):]
try:
    arr = ast.literal_eval(raw)
except (ValueError, SyntaxError):
    print('PARSE_ERROR', file=sys.stderr)
    sys.exit(2)
slot = '$GNOME_HOTKEY_SLOT'
arr = [x for x in arr if x != slot]
print(repr(arr))
"
    ); then
        echo >&2 'claude-desktop: failed to parse existing custom-keybindings array'
        return 1
    fi

    gsettings set "$GNOME_HOTKEY_ROOT" custom-keybindings "$new_array"
    # Reset per-slot schema to drop our name/command/binding.
    gsettings reset-recursively "${GNOME_HOTKEY_ROOT}.custom-keybinding:${GNOME_HOTKEY_SLOT}" 2>/dev/null || true

    echo "Removed GNOME hotkey slot: $GNOME_HOTKEY_SLOT"
    return 0
}

# Echo the command that starts THIS launcher again, for entries that outlive the
# current process: the "Start at login" autostart entry (CLAUDE_LAUNCHER, read
# by patches/linux/fix_startup_settings.nim P4) and the named-profile entry
# points written by --create-profile. $1 is the launcher's $0.
#
#   1. AppImage: the .AppImage file itself (the FUSE mount path changes every run).
#   2. A CLAUDE_LAUNCHER set by a package wrapper, kept as given. On Nix the
#      launcher runs behind a makeWrapper script, and `readlink -f "$0"` lands on
#      the UNWRAPPED store copy: an entry pointing there starts without the
#      wrapper's environment (no CLAUDE_ELECTRON, so "Electron binary not
#      found") and dangles after garbage collection. The wrapper sets the bare
#      name, which resolves through PATH to whatever the current generation is.
#   3. Our own resolved path.
# Returns 1 when none of them is runnable.
_resolve_launcher_self() {
    local self="$1" resolved
    if [[ -n "${CLAUDE_APPIMAGE_PATH:-}" ]]; then
        echo "$CLAUDE_APPIMAGE_PATH"
        return 0
    fi
    if [[ -n "${CLAUDE_LAUNCHER:-}" ]]; then
        local runnable=0
        if [[ "$CLAUDE_LAUNCHER" == */* ]]; then
            [[ -x "$CLAUDE_LAUNCHER" ]] && runnable=1
        else
            type -P "$CLAUDE_LAUNCHER" &>/dev/null && runnable=1
        fi
        if (( runnable )); then
            echo "$CLAUDE_LAUNCHER"
            return 0
        fi
        log "CLAUDE_LAUNCHER=$CLAUDE_LAUNCHER is not runnable; using the launcher's own path"
    fi
    resolved="$(readlink -f "$self" 2>/dev/null || echo "$self")"
    [[ -x "$resolved" ]] || return 1
    echo "$resolved"
}

_profile_paths() {
    # Outputs the four files associated with a profile to stdout, one per line.
    # Order: electron-symlink, launcher-symlink, desktop-file, config-dir.
    # The .desktop filename is the app IDENTITY (com.anthropic.Claude-<name>),
    # NOT the launcher-binary/symlink name (claude-desktop-<name>) - those are
    # deliberately different axes (see the APP_ID / DESKTOP_ID header).
    local name="$1"
    echo "$HOME/.local/lib/claude-desktop/${APP_ID}-${name}"
    echo "$HOME/.local/bin/claude-desktop-${name}"
    echo "$HOME/.local/share/applications/com.anthropic.Claude-${name}.desktop"
    echo "${XDG_CONFIG_HOME:-$HOME/.config}/Claude-${name}"
}

# Try to materialise a per-profile Electron binary at $2, taking the cheapest
# option that produces a real (not-symlink) inode at the destination so that
# /proc/self/exe resolves to the per-profile path. Sets the global _link_kind
# to a human-readable label. Returns 0 on success, 1 on failure.
_materialise_profile_binary() {
    local src="$1" dst="$2"
    _link_kind=""
    if ln "$src" "$dst" 2>/dev/null; then
        _link_kind="hardlink (~0 disk used)"
        return 0
    fi
    if cp --reflink=always "$src" "$dst" 2>/dev/null; then
        _link_kind="reflink (CoW, ~0 disk used)"
        return 0
    fi
    if cp "$src" "$dst" 2>/dev/null; then
        _link_kind="copy ($(du -h "$dst" | cut -f1))"
        return 0
    fi
    rm -f "$dst"
    return 1
}

# Refresh the per-profile directory's sibling symlinks. Electron's
# RPATH=$ORIGIN looks for libffmpeg.so etc as siblings of the binary, and
# Chromium reads its .pak / locales / resources / version from the same
# directory. We populate them as symlinks back to the system install. This
# function is idempotent: it (re)creates only links that are missing or
# point at the wrong target, and skips the per-profile binary itself plus
# any other profile binaries that already live there.
_mirror_profile_siblings() {
    local src_dir="$1" dst_dir="$2" orig_bn="$3"
    local entry bn target
    # Mirroring a directory onto itself would rm each link and recreate it
    # pointing at its own path. That is reachable whenever --create-profile runs
    # with a profile already active, because the source is then the per-profile
    # directory rather than the install tree.
    if [[ "$(cd "$src_dir" 2>/dev/null && pwd -P)" == "$(cd "$dst_dir" 2>/dev/null && pwd -P)" ]]; then
        return 0
    fi
    for entry in "$src_dir"/*; do
        [[ -e "$entry" ]] || continue
        bn="$(basename "$entry")"
        [[ "$bn" == "$orig_bn" ]] && continue
        case "$bn" in "${APP_ID}-"*) continue ;; esac
        target="$(readlink "$dst_dir/$bn" 2>/dev/null || true)"
        if [[ "$target" != "$entry" ]]; then
            rm -f "$dst_dir/$bn"
            ln -s "$entry" "$dst_dir/$bn"
        fi
    done
    # Drop links to files this version no longer ships. The staleness check
    # treats any dangling sibling as "needs refresh", and the loop above only
    # visits names that still exist upstream - so without this a single removed
    # file (libEGL.so, or a pre-rename LICENSE path) makes every later launch
    # re-materialise the binary forever.
    for entry in "$dst_dir"/*; do
        [[ -L "$entry" ]] || continue
        bn="$(basename "$entry")"
        [[ "$bn" == "$orig_bn" ]] && continue
        case "$bn" in "${APP_ID}"*) continue ;; esac
        [[ -e "$entry" ]] || rm -f "$entry"
    done
}

# Resolve the canonical Electron binary, ignoring any per-profile copy.
# CLAUDE_ELECTRON comes first: it is how Nix and the AppImage name their tree,
# and a system path would make a mixed install silently re-copy the profile
# from the OTHER package. Then the path-discovery candidate list. Returns the
# first executable hit on stdout, or empty if none found.
# (The claude-desktop-bin path is legacy: Arch installs before the
# claude-desktop-extra rename.)
_canonical_electron_bin() {
    local c
    if [[ -n "${CLAUDE_ELECTRON:-}" && -x "$CLAUDE_ELECTRON" \
        && "$CLAUDE_ELECTRON" != "$HOME/.local/lib/claude-desktop/"* ]]; then
        echo "$CLAUDE_ELECTRON"
        return 0
    fi
    for c in \
        "/usr/lib/claude-desktop/${APP_ID}" \
        "/usr/lib/claude-desktop-bin/${APP_ID}" \
        "/usr/lib/claude-desktop/electron"; do
        if [[ -x "$c" ]]; then
            echo "$c"
            return 0
        fi
    done
    return 1
}

# At every launch under a named profile, repair the per-profile install if it
# has gone stale. Triggers:
#   - Canonical binary newer than per-profile copy (package upgrade refreshed
#     /usr/lib/claude-desktop/<APP_ID> while ~/.local/lib still points
#     at the old version → version mismatch with app.asar at runtime).
#   - Per-profile binary present but no longer executable (e.g. NixOS rebuild
#     replaced the store path; symlinks pointing into /nix/store dangle).
#   - Any sibling symlink target missing (same Nix scenario after GC).
#   - The per-profile dir mirrors a different install than the canonical one
#     (a NixOS rebuild before GC: store files all carry mtime 1, so the -nt
#     check never fires while the old store path still exists).
# The AppImage is skipped entirely: its tree lives on a FUSE mount whose path
# changes every launch, so a per-profile mirror of it breaks on the next run.
# When a refresh runs, it leaves a one-line note on stderr so the user can
# correlate post-upgrade hiccups. Failures fall through to whatever the
# next launch attempt sees; no fatal exit.
_refresh_profile_binary_if_stale() {
    [[ -z "$profile_suffix" ]] && return 0
    [[ -n "${CLAUDE_APPIMAGE_PATH:-}" ]] && return 0
    local profile_bin="$HOME/.local/lib/claude-desktop/${APP_ID}${profile_suffix}"
    [[ -e "$profile_bin" ]] || return 0  # not yet --create-profile'd
    local canonical
    canonical="$(_canonical_electron_bin)" || return 0  # no system install? bail

    local need_refresh=0 reason=""
    if [[ ! -x "$profile_bin" ]]; then
        need_refresh=1; reason="per-profile binary not executable (Nix store moved?)"
    elif [[ "$canonical" -nt "$profile_bin" ]]; then
        need_refresh=1; reason="canonical Electron is newer (package upgrade?)"
    elif [[ "$(readlink "$(dirname "$profile_bin")/resources" 2>/dev/null || true)" \
            != "$(dirname "$canonical")/resources" ]]; then
        need_refresh=1; reason="per-profile files mirror a different install than $(dirname "$canonical")"
    else
        # Walk siblings; if any symlink dangles, full refresh.
        local entry bn target
        for entry in "$(dirname "$profile_bin")"/*; do
            [[ -L "$entry" ]] || continue
            target="$(readlink "$entry" 2>/dev/null)"
            if [[ -z "$target" || ! -e "$target" ]]; then
                need_refresh=1; reason="sibling symlink dangling: $entry"
                break
            fi
        done
    fi

    (( need_refresh )) || return 0
    log "Refreshing stale profile '$CLAUDE_PROFILE': $reason"
    echo >&2 "claude-desktop: refreshing stale per-profile binary ($reason)"

    # Materialise beside the old binary and rename over it, so a refresh that
    # fails leaves the working binary in place. Deleting first meant a full disk,
    # a quota, or a read-only home turned a stale binary into NO binary - and
    # since the deletion outlives the launch, every later launch lost the
    # per-profile identity too and --create-profile refused to repair it.
    local _staged="${profile_bin}.new.$$"
    rm -f "$_staged"
    if ! _materialise_profile_binary "$canonical" "$_staged"; then
        echo >&2 "claude-desktop: could not refresh the per-profile binary; keeping the existing one for this launch"
        return 1
    fi
    if ! mv -f "$_staged" "$profile_bin"; then
        rm -f "$_staged"
        echo >&2 "claude-desktop: could not replace the per-profile binary; keeping the existing one for this launch"
        return 1
    fi
    _mirror_profile_siblings "$(dirname "$canonical")" "$(dirname "$profile_bin")" "$(basename "$canonical")"
    log "Refreshed via $_link_kind"
    return 0
}

# ---------------------------------------------------------------------------
# AppImage desktop integration (protocol handler + app menu entry)
# ---------------------------------------------------------------------------
_APPIMAGE_DESKTOP_FILE="$HOME/.local/share/applications/${DESKTOP_ID}.desktop"
_APPIMAGE_ICON_DIR="$HOME/.local/share/icons/hicolor/256x256/apps"
# Shared MIME types for .mcpb/.dxt (extensions) and .skill, shipped by upstream
# under resources/linux-mime/. Packages install it to /usr/share/mime/packages;
# the AppImage registers it per user.
_APPIMAGE_MIME_DIR="$HOME/.local/share/mime"
_APPIMAGE_MIME_XML="$_APPIMAGE_MIME_DIR/packages/com.anthropic.Claude.xml"
_APPIMAGE_MIME_LINE="MimeType=x-scheme-handler/claude;application/vnd.anthropic.mcpb;application/vnd.anthropic.skill;"

# True when the per-user MIME XML already matches the AppImage's copy (pure
# bash, so a host without diffutils does not rewrite it on every launch).
_appimage_mime_current() {
    [[ -f "$_APPIMAGE_MIME_XML" ]] && [[ "$(<"$1")" == "$(<"$_APPIMAGE_MIME_XML")" ]]
}

# Named profiles never own claude://. An older AppImage entry for a profile did
# claim it (and may still be the recorded default), so hand the scheme back to
# the default profile's entry when it is the one on record. Succeeds when the
# default handler is NOT this profile's entry afterwards.
_appimage_release_scheme() {
    command -v xdg-mime &>/dev/null || return 0
    local cur d base="com.anthropic.Claude.desktop" found=""
    cur=$(xdg-mime query default x-scheme-handler/claude 2>/dev/null || true)
    if [[ "$cur" == "${DESKTOP_ID}.desktop" ]]; then
        local _xdd=()
        IFS=: read -r -a _xdd <<< "${XDG_DATA_DIRS:-/usr/local/share:/usr/share}" || true
        for d in "${XDG_DATA_HOME:-$HOME/.local/share}" ${_xdd[@]+"${_xdd[@]}"}; do
            [[ -n "$d" && -f "$d/applications/$base" ]] && { found=1; break; }
        done
        if [[ -n "$found" ]]; then
            xdg-mime default "$base" x-scheme-handler/claude 2>/dev/null || true
            cur=$(xdg-mime query default x-scheme-handler/claude 2>/dev/null || true)
        fi
    fi
    [[ "$cur" != "${DESKTOP_ID}.desktop" ]]
}

_appimage_integrate() {
    local appimage_path="${CLAUDE_APPIMAGE_PATH:-}"
    local quiet="${1:-}"

    if [[ -z "$appimage_path" ]]; then
        if [[ "$quiet" != "quiet" ]]; then
            echo >&2 "claude-desktop: not running as AppImage (CLAUDE_APPIMAGE_PATH unset)."
            echo >&2 "  This command is only needed for AppImage installs."
        fi
        return 1
    fi

    if [[ ! -f "$appimage_path" ]]; then
        log "AppImage integrate: path does not exist: $appimage_path"
        if [[ "$quiet" != "quiet" ]]; then
            echo >&2 "claude-desktop: AppImage not found at $appimage_path"
        fi
        return 1
    fi

    if [[ -f "/usr/share/applications/${DESKTOP_ID}.desktop" ]]; then
        log "AppImage integrate: system .desktop exists - skipping"
        if [[ "$quiet" != "quiet" ]]; then
            echo "System package already provides ${DESKTOP_ID}.desktop - AppImage integration skipped."
            echo "(The system package's protocol handler takes priority.)"
        fi
        return 0
    fi

    local desired_exec="Exec=${appimage_path} %u"
    # A named profile gets its own menu entry: it must start THAT profile, must
    # not claim the claude:// scheme (the default profile's entry owns it and
    # the launcher routes callbacks to the right profile) and carries the
    # per-profile window class.
    local desired_mime="$_APPIMAGE_MIME_LINE"
    local desired_wmclass="com.anthropic.Claude"
    if [[ -n "$profile_suffix" ]]; then
        desired_exec="Exec=${appimage_path} --profile=${CLAUDE_PROFILE} %u"
        desired_mime=""
        desired_wmclass="$DESKTOP_ID"
    fi
    local _scheme_with_default=""

    # $ELECTRON_BIN (<AppDir>/usr/lib/claude-desktop/claude) locates the icon.
    # Never expand $CLAUDE_ELECTRON bare: it is the raw env var, unset unless
    # the AppImage AppRun exported it, and a bare expansion of an unset name is
    # fatal under `set -u` - which aborted --integrate after the .desktop was
    # written but before the claude:// handler was registered.
    local here="${ELECTRON_BIN%/*}"
    # The MIME XML comes from the AppImage's own resources/ (AppRun exports
    # CLAUDE_ELECTRON), since a named profile points ELECTRON_BIN at its
    # per-profile copy outside the AppImage.
    local mime_tree="${CLAUDE_ELECTRON:-${ELECTRON_BIN:-}}"
    local mime_src="${mime_tree%/*}/resources/linux-mime/com.anthropic.Claude.xml"
    [[ -n "$mime_tree" && -f "$mime_src" ]] || mime_src=""

    if [[ -f "$_APPIMAGE_DESKTOP_FILE" ]]; then
        local current_exec current_mime current_wmclass
        current_exec=$(grep '^Exec=' "$_APPIMAGE_DESKTOP_FILE" 2>/dev/null | head -1)
        current_mime=$(grep '^MimeType=' "$_APPIMAGE_DESKTOP_FILE" 2>/dev/null | head -1 || true)
        current_wmclass=$(grep '^StartupWMClass=' "$_APPIMAGE_DESKTOP_FILE" 2>/dev/null | head -1 || true)
        if [[ "$current_exec" == "$desired_exec" && "$current_mime" == "$desired_mime" ]] \
            && { [[ -z "$profile_suffix" ]] || [[ "$current_wmclass" == "StartupWMClass=${desired_wmclass}" ]]; } \
            && { [[ -z "$mime_src" ]] || _appimage_mime_current "$mime_src"; }; then
            log "AppImage integrate: .desktop up to date ($appimage_path)"
            if [[ "$quiet" != "quiet" ]]; then
                echo "Desktop integration already up to date."
                echo "  File: $_APPIMAGE_DESKTOP_FILE"
                echo "  Exec: ${desired_exec#Exec=}"
            fi
            return 0
        fi
        log "AppImage integrate: updating .desktop (path or MIME types changed)"
    fi

    mkdir -p "$(dirname "$_APPIMAGE_DESKTOP_FILE")"

    # Content aligned to the official .deb's .desktop (issue #148), adapted for
    # AppImage: Exec= and the Action Exec lines point at the AppImage path
    # instead of /usr/bin/claude-desktop. We keep %u (not the official %U) on the
    # main Exec= so it matches $desired_exec in the up-to-date check above;
    # the launcher handles a single claude:// URL either way.
    if [[ -n "$profile_suffix" ]]; then
        # Named profile: Name= matches _create_profile; no MimeType= and no
        # Actions (their Exec lines have no --profile and would open the default
        # profile).
        cat > "$_APPIMAGE_DESKTOP_FILE" <<DESKTOP_EOF
[Desktop Entry]
Name=Claude (${CLAUDE_PROFILE})
Comment=Desktop application for Claude.ai
GenericName=AI Assistant
Keywords=AI;Chat;Assistant;Code;LLM;
${desired_exec}
Icon=claude-desktop
Type=Application
StartupNotify=true
StartupWMClass=${desired_wmclass}
SingleMainWindow=true
Categories=Utility;Development;
DESKTOP_EOF
    else
    cat > "$_APPIMAGE_DESKTOP_FILE" <<DESKTOP_EOF
[Desktop Entry]
Name=Claude
Comment=Desktop application for Claude.ai
GenericName=AI Assistant
Keywords=AI;Chat;Assistant;Code;LLM;
${desired_exec}
Icon=claude-desktop
Type=Application
StartupNotify=true
StartupWMClass=com.anthropic.Claude
SingleMainWindow=true
Categories=Utility;Development;
${_APPIMAGE_MIME_LINE}
Actions=NewChat;NewCode;

[Desktop Action NewChat]
Name=New chat
Exec=${appimage_path} claude://claude.ai/new

[Desktop Action NewCode]
Name=New Claude Code session
Exec=${appimage_path} claude://code/new
DESKTOP_EOF
    fi

    local appimage_icon=""
    if [[ -n "$here" ]]; then
        local appdir="${here}/../../.."
        if [[ -f "$appdir/claude-desktop.png" ]]; then
            appimage_icon="$appdir/claude-desktop.png"
        elif [[ -f "$appdir/usr/share/icons/hicolor/256x256/apps/claude-desktop.png" ]]; then
            appimage_icon="$appdir/usr/share/icons/hicolor/256x256/apps/claude-desktop.png"
        fi
    fi
    if [[ -n "$appimage_icon" && -f "$appimage_icon" ]]; then
        mkdir -p "$_APPIMAGE_ICON_DIR"
        cp "$appimage_icon" "$_APPIMAGE_ICON_DIR/claude-desktop.png" 2>/dev/null || true
    fi

    # Best-effort: without update-mime-database the file types simply stay
    # unrecognised; the claude:// handler does not depend on it.
    if [[ -n "$mime_src" ]] && ! _appimage_mime_current "$mime_src"; then
        if mkdir -p "${_APPIMAGE_MIME_XML%/*}" 2>/dev/null \
            && cp "$mime_src" "$_APPIMAGE_MIME_XML" 2>/dev/null; then
            if command -v update-mime-database &>/dev/null; then
                update-mime-database "$_APPIMAGE_MIME_DIR" 2>/dev/null || true
            fi
        fi
    fi

    if command -v update-desktop-database &>/dev/null; then
        update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
    fi

    if [[ -z "$profile_suffix" ]]; then
        if command -v xdg-mime &>/dev/null; then
            xdg-mime default "${DESKTOP_ID}.desktop" x-scheme-handler/claude 2>/dev/null || true
        fi
    else
        # Only reached when the entry was (re)written, i.e. it may have just
        # lost an older claude:// claim; an up-to-date entry returns above.
        _appimage_release_scheme && _scheme_with_default=1
    fi

    log "AppImage integrate: registered ${_APPIMAGE_DESKTOP_FILE} -> ${appimage_path}"
    if [[ "$quiet" != "quiet" ]]; then
        echo "Desktop integration installed."
        echo "  File: $_APPIMAGE_DESKTOP_FILE"
        echo "  Exec: ${desired_exec#Exec=}"
        if [[ -n "$profile_suffix" ]]; then
            if [[ -n "$_scheme_with_default" ]]; then
                echo "  (profile entry: the claude:// handler stays with the default profile)"
            else
                echo "  (profile entry: no claude:// handler change was made)"
            fi
        else
            echo "  Protocol: claude:// -> Claude Desktop (AppImage)"
            echo
            echo "The claude:// protocol handler is now active."
        fi
        echo "To remove: claude-desktop --unintegrate"
    fi
    return 0
}

_appimage_unintegrate() {
    local removed=0

    if [[ -f "$_APPIMAGE_DESKTOP_FILE" ]]; then
        local exec_line
        exec_line=$(grep '^Exec=' "$_APPIMAGE_DESKTOP_FILE" 2>/dev/null | head -1)
        if [[ "$exec_line" == *".AppImage"* ]]; then
            rm -f "$_APPIMAGE_DESKTOP_FILE"
            echo "Removed: $_APPIMAGE_DESKTOP_FILE"
            removed=$((removed + 1))
        else
            echo >&2 "claude-desktop: $_APPIMAGE_DESKTOP_FILE does not point to an AppImage - not removing."
            echo >&2 "  Current Exec=: $exec_line"
            return 1
        fi
    fi

    local icon_file="$_APPIMAGE_ICON_DIR/claude-desktop.png"
    if [[ -f "$icon_file" ]]; then
        rm -f "$icon_file"
        echo "Removed: $icon_file"
        removed=$((removed + 1))
    fi

    if [[ -f "$_APPIMAGE_MIME_XML" ]]; then
        rm -f "$_APPIMAGE_MIME_XML"
        echo "Removed: $_APPIMAGE_MIME_XML"
        removed=$((removed + 1))
        if command -v update-mime-database &>/dev/null; then
            update-mime-database "$_APPIMAGE_MIME_DIR" 2>/dev/null || true
        fi
    fi

    if (( removed == 0 )); then
        echo "No AppImage integration found to remove."
        return 0
    fi

    if command -v update-desktop-database &>/dev/null; then
        update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
    fi

    echo "Desktop integration removed."
    return 0
}

# The window identity this launch would use: the per-profile id when its
# .desktop is found the way the app looks it up ($XDG_DATA_HOME/applications,
# an unset/empty/relative value meaning ~/.local/share, then each absolute
# $XDG_DATA_DIRS entry; a regular file, symlinks followed; Hidden=true counts as
# absent). Pure bash, never fails.
_window_identity() {
    local base="com.anthropic.Claude"
    if [[ -z "$profile_suffix" ]]; then
        echo "$base"
        return 0
    fi
    local d f line hidden dirs=()
    if [[ "${XDG_DATA_HOME:-}" == /* ]]; then dirs+=("$XDG_DATA_HOME"); else dirs+=("$HOME/.local/share"); fi
    local x _xdd=()
    # Split into an array: an unquoted expansion would glob-expand entries.
    IFS=: read -r -a _xdd <<< "${XDG_DATA_DIRS:-/usr/local/share:/usr/share}" || true
    for x in ${_xdd[@]+"${_xdd[@]}"}; do
        [[ "$x" == /* ]] && dirs+=("$x")
    done
    for d in "${dirs[@]}"; do
        f="$d/applications/${DESKTOP_ID}.desktop"
        [[ -f "$f" ]] || continue
        hidden=""
        while IFS= read -r line || [[ -n "$line" ]]; do
            [[ "${line%$'\r'}" == "Hidden=true" ]] && { hidden=1; break; }
        done < "$f" 2>/dev/null
        [[ -n "$hidden" ]] && continue
        echo "$DESKTOP_ID ($f)"
        return 0
    done
    echo "$base (shared: no ${DESKTOP_ID}.desktop in the XDG applications dirs)"
    return 0
}

_create_profile() {
    local name="$1"
    if [[ -z "$name" || "$name" == "default" ]]; then
        echo >&2 "claude-desktop: profile name must be non-empty and not 'default'"
        return 2
    fi
    if ! [[ "$name" =~ ^[a-zA-Z0-9_-]+$ ]]; then
        echo >&2 "claude-desktop: invalid profile name '$name' (allowed: [a-zA-Z0-9_-])"
        return 2
    fi

    # The AppImage's Electron tree is a FUSE mount at a new path every run, so a
    # per-profile copy of it would break from the second launch. --profile=NAME
    # still isolates the profile's state without one.
    if [[ -n "${CLAUDE_APPIMAGE_PATH:-}" ]]; then
        echo >&2 "claude-desktop: --create-profile is not available in the AppImage (its files move on every launch)."
        echo >&2 "  Run the AppImage with --profile=$name instead: the profile gets its own login, logs, settings"
        echo >&2 "  and its own menu entry and window identity (com.anthropic.Claude-$name)."
        return 1
    fi

    # launcher_path is what the entry points run: a path, or on a wrapped
    # install (Nix) the wrapper's bare command name. See _resolve_launcher_self.
    local launcher_path launcher_target
    if ! launcher_path="$(_resolve_launcher_self "$0")"; then
        echo >&2 "claude-desktop: cannot resolve launcher path ($0)"
        return 1
    fi
    if [[ "$launcher_path" == */* ]]; then
        launcher_target="$launcher_path"
    else
        launcher_target="$(type -P "$launcher_path")"
    fi
    if [[ "$ELECTRON_BIN" == "electron" || ! -x "$ELECTRON_BIN" ]]; then
        echo >&2 "claude-desktop: cannot resolve bundled Electron binary; --create-profile requires an installed package"
        return 1
    fi

    local electron_bin_path="$HOME/.local/lib/claude-desktop/${APP_ID}-${name}"
    local launcher_link="$HOME/.local/bin/claude-desktop-${name}"
    local desktop_file="$HOME/.local/share/applications/com.anthropic.Claude-${name}.desktop"

    if [[ -e "$electron_bin_path" || -e "$launcher_link" || -e "$desktop_file" ]]; then
        echo >&2 "claude-desktop: profile '$name' already exists. Use --delete-profile=$name first to recreate."
        return 1
    fi

    mkdir -p "$(dirname "$electron_bin_path")" "$(dirname "$launcher_link")" "$(dirname "$desktop_file")"

    # The per-profile Electron binary is a real file (not a symlink) so
    # /proc/self/exe resolves to the per-profile path (distinct argv[0] / scope).
    # This mirrors how Chrome does multi-channel (google-chrome-stable /
    # google-chrome-beta are real copies). NOTE: this alone does NOT give each
    # profile a distinct WM_CLASS - Chromium's app_id comes from the app's
    # desktop name, not the binary basename. The per-profile .desktop file
    # written below is what gives the profile its own app_id
    # (com.anthropic.Claude-<name>); see the APP_ID header.
    #
    # Strategy: hardlink first (zero-cost, same fs only), reflink second
    # (zero-cost on btrfs/xfs), copy fallback (typically ~200 MB per profile).
    if ! _materialise_profile_binary "$ELECTRON_BIN" "$electron_bin_path"; then
        echo >&2 "claude-desktop: failed to materialise per-profile binary at $electron_bin_path"
        return 1
    fi
    local link_kind="$_link_kind"

    # Mirror the other files in the Electron install dir back as symlinks so
    # the per-profile binary can find its sibling shared libraries
    # (RPATH=$ORIGIN looks for libffmpeg.so etc.) and Chromium can
    # find its data files (.pak, locales/, resources/, version, icudtl.dat).
    # Profile-agnostic: shared across all profiles in the lib dir.
    _mirror_profile_siblings \
        "$(dirname "$ELECTRON_BIN")" \
        "$(dirname "$electron_bin_path")" \
        "$(basename "$ELECTRON_BIN")"

    # The per-profile command. A symlink named claude-desktop-<name> selects the
    # profile through the launcher's own basename, which only works when the
    # launcher sees that name. A package wrapper (Nix makeWrapper) execs the
    # launcher by its store path and hides it, so wrapped installs get a
    # two-line script that passes --profile explicitly instead.
    if [[ -n "${CLAUDE_LAUNCHER:-}" && "$launcher_path" == "$CLAUDE_LAUNCHER" ]]; then
        printf '#!/bin/sh\nexec %q --profile=%q "$@"\n' "$launcher_target" "$name" > "$launcher_link"
        chmod +x "$launcher_link"
    else
        ln -s "$launcher_target" "$launcher_link"
    fi

    # Try to find the default-profile system .desktop to inherit Icon=, etc.
    # The installed default file is "com.anthropic.Claude.desktop" (upstream's
    # own identity), not "${APP_ID}.desktop" - APP_ID is only the binary/scope
    # basename. The legacy "claude-desktop.desktop" name is also probed so a
    # profile created on a not-yet-upgraded install still finds a source.
    local source_desktop=""
    for c in \
        "/usr/share/applications/com.anthropic.Claude.desktop" \
        "$HOME/.local/share/applications/com.anthropic.Claude.desktop" \
        "/usr/share/applications/claude-desktop.desktop" \
        "$HOME/.local/share/applications/claude-desktop.desktop"; do
        if [[ -f "$c" ]]; then
            source_desktop="$c"
            break
        fi
    done

    # Use an absolute Exec= path so the entry works without ~/.local/bin in
    # PATH and so GNOME Shell's Overview accepts it. Pass --profile=NAME
    # directly to the system launcher rather than relying on the per-profile
    # symlink basename, since the symlink isn't on PATH for GNOME Shell.
    local exec_line="Exec=${launcher_path} --profile=${name} %u"

    if [[ -n "$source_desktop" ]]; then
        # Rewrite Name and Exec; drop MimeType= so the claude:// scheme remains
        # owned by the system .desktop. The launcher routes incoming URLs to the
        # right profile via the auth marker; if named profiles also claimed the
        # scheme, xdg-mime ordering would short-circuit our routing for whichever
        # entry got picked first. Also strip the Actions= key and every [Desktop
        # Action ...] block: their Exec= lines hardcode the default `claude-desktop`
        # binary, so a named profile's right-click "New chat" would open in the
        # default profile. Simpler to drop them than to rewrite each per-action Exec.
        #
        # StartupWMClass becomes the per-profile DESKTOP_ID: with this file
        # present the profile's windows carry com.anthropic.Claude-<name> as
        # app_id / WM_CLASS, so X11 matches the entry by this key and Wayland
        # by the filename.
        awk -v name="$name" -v execline="$exec_line" -v wmclass="com.anthropic.Claude-${name}" '
            BEGIN { FS=OFS="="; drop=0; seenwm=0 }
            /^\[Desktop Action / { drop=1; next }   # drop the whole action block
            /^\[Desktop Entry\]/ { drop=0 }
            drop { next }
            /^Name=/     { print "Name=Claude (" name ")"; next }
            /^Exec=/     { print execline; next }
            /^MimeType=/ { next }
            /^Actions=/  { next }
            /^StartupWMClass=/ { print "StartupWMClass=" wmclass; seenwm=1; next }
            { print }
            END { if (!seenwm) print "StartupWMClass=" wmclass }
        ' "$source_desktop" > "$desktop_file"
    else
        cat > "$desktop_file" <<EOF
[Desktop Entry]
Name=Claude ($name)
${exec_line}
Terminal=false
Type=Application
Icon=claude-desktop
StartupWMClass=com.anthropic.Claude-${name}
Categories=Utility;Development;
EOF
    fi

    if command -v update-desktop-database &>/dev/null; then
        update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
    fi

    echo "Created profile '$name'."
    echo "  Electron binary:  $electron_bin_path  ($link_kind)"
    echo "  Launcher symlink: $launcher_link"
    echo "  Desktop file:     $desktop_file"
    echo
    echo "Launch from your application menu (entry: 'Claude ($name)'),"
    echo "or run:    $launcher_path --profile=$name"
    if [[ ":$PATH:" == *":$HOME/.local/bin:"* ]]; then
        echo "or:        claude-desktop-$name"
    fi
    return 0
}

_delete_profile() {
    local name="$1"
    if [[ -z "$name" || "$name" == "default" ]]; then
        echo >&2 "claude-desktop: cannot delete default; profile name required"
        return 2
    fi
    if ! [[ "$name" =~ ^[a-zA-Z0-9_-]+$ ]]; then
        echo >&2 "claude-desktop: invalid profile name '$name'"
        return 2
    fi

    local electron_link="$HOME/.local/lib/claude-desktop/${APP_ID}-${name}"
    local launcher_link="$HOME/.local/bin/claude-desktop-${name}"
    local desktop_file="$HOME/.local/share/applications/com.anthropic.Claude-${name}.desktop"
    # Legacy per-profile .desktop name from before the app-identity alignment;
    # removed too so profiles created by an older launcher clean up fully.
    local legacy_desktop_file="$HOME/.local/share/applications/claude-desktop-${name}.desktop"

    local removed=0
    for f in "$electron_link" "$launcher_link" "$desktop_file" "$legacy_desktop_file"; do
        if [[ -L "$f" || -f "$f" ]]; then
            rm -f "$f"
            echo "Removed: $f"
            # NOTE: do NOT use ((removed++)) here -- post-increment returns
            # the OLD value, which is 0 on the first hit. Under `set -e` that
            # makes the whole script exit (treating 0 as a failed command),
            # so only the first artifact would ever get removed per call.
            # Use arithmetic assignment to always return non-zero exit status.
            removed=$((removed + 1))
        fi
    done

    if (( removed == 0 )); then
        echo >&2 "claude-desktop: profile '$name' has no installed entry points (nothing to remove)"
    fi

    if command -v update-desktop-database &>/dev/null; then
        update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
    fi

    echo
    echo "User data preserved at: ${XDG_CONFIG_HOME:-$HOME/.config}/Claude-${name}"
    echo "Code config preserved at: $HOME/.claude-${name}"
    echo "Remove those manually if you also want to delete login state and history."
    return 0
}

_list_profiles() {
    local lib_dir="$HOME/.local/lib/claude-desktop"
    echo "default  (config: ${XDG_CONFIG_HOME:-$HOME/.config}/Claude)"
    if [[ ! -d "$lib_dir" ]]; then
        return 0
    fi
    local prefix="${APP_ID}-"
    local found=0
    for link in "$lib_dir"/${prefix}*; do
        [[ -L "$link" || -f "$link" ]] || continue
        local base="${link##*/}"
        local name="${base#$prefix}"
        # Skip stray entries that don't match our naming
        [[ "$name" =~ ^[a-zA-Z0-9_-]+$ ]] || continue
        echo "$name  (config: ${XDG_CONFIG_HOME:-$HOME/.config}/Claude-${name})"
        found=1
    done
    if (( found == 0 )); then
        echo "(no named profiles installed; create one with --create-profile=NAME)"
    fi
}

# Credential-store probes. Defined HERE, well above the password-store
# decision further down, because --diagnose answers from the argv case and
# returns long before that block is ever reached: a function defined after
# the case would not exist yet when --diagnose calls it.
_secret_service_available() {
    # Owned or activatable org.freedesktop.secrets on the session bus.
    # busctl list shows both running and activatable names.
    #
    # Each probe falls through to the next when it cannot answer: busctl being
    # installed is not the same as busctl reaching the bus, and treating "the
    # first tool we found said no" as the answer would report a keyring-less
    # session on a machine that has one.
    if command -v busctl &>/dev/null; then
        busctl --user --no-pager list 2>/dev/null \
            | grep -q '^org\.freedesktop\.secrets\b' && return 0
    fi
    if command -v dbus-send &>/dev/null; then
        {
            dbus-send --session --print-reply --dest=org.freedesktop.DBus \
                /org/freedesktop/DBus org.freedesktop.DBus.ListNames 2>/dev/null
            dbus-send --session --print-reply --dest=org.freedesktop.DBus \
                /org/freedesktop/DBus org.freedesktop.DBus.ListActivatableNames 2>/dev/null
        } | grep -q '"org\.freedesktop\.secrets"' && return 0
    fi
    if command -v gdbus &>/dev/null; then
        gdbus call --session --dest org.freedesktop.DBus \
            --object-path /org/freedesktop/DBus \
            --method org.freedesktop.DBus.ListActivatableNames 2>/dev/null \
            | grep -q 'org\.freedesktop\.secrets' && return 0
    fi
    return 1
}

_kwallet_available() {
    # Whether kwalletd can actually serve os_crypt. A bus-name check is NOT
    # enough here: org.kde.kwalletd6 stays D-Bus activatable even when KWallet
    # is switched off, and activation then fails ("unit failed"). So probe with
    # a real method call, bounded by a short D-Bus timeout - the app's own
    # kwalletd pre-flight warns that this call can otherwise block behind the
    # wallet-creation wizard when kwalletd runs but has no wallet yet.
    #
    # Each tool falls through to the next, like _secret_service_available: an
    # installed busctl that cannot reach the bus (no systemd user bus) says
    # "no" about every name, and that must not end the probe. A probe that ran
    # into its 5 s timeout DID reach kwalletd (it hung, see above), so the other
    # tools would only hang the same way: that version is settled as "no".
    local _v _svc _obj _t0 _probed=0
    for _v in 6 5; do
        _svc="org.kde.kwalletd${_v}"
        _obj="/modules/kwalletd${_v}"
        if command -v busctl &>/dev/null; then
            _probed=1; _t0=$SECONDS
            busctl --user --no-pager --timeout=5 call \
                "$_svc" "$_obj" org.kde.KWallet wallets &>/dev/null && return 0
            (( SECONDS - _t0 < 4 )) || continue
        fi
        if command -v dbus-send &>/dev/null; then
            _probed=1; _t0=$SECONDS
            dbus-send --session --print-reply --reply-timeout=5000 \
                --dest="$_svc" "$_obj" org.kde.KWallet.wallets &>/dev/null && return 0
            (( SECONDS - _t0 < 4 )) || continue
        fi
        if command -v gdbus &>/dev/null; then
            _probed=1
            gdbus call --session --timeout 5 --dest "$_svc" \
                --object-path "$_obj" --method org.kde.KWallet.wallets &>/dev/null && return 0
        fi
    done
    # No way to probe - keep Chromium's KDE default untouched.
    (( _probed )) || return 0
    return 1
}

# One question to the session bus through one tool, for --diagnose's
# Secret Service lines. $1 = busctl|dbus-send|gdbus, $2 = what to ask:
#   has     does org.freedesktop.secrets have an owner right now (true|false)
#   pid     the process id of that owner
#   locked  the Locked property of the default collection (true|false|nodefault)
# Prints the normalized answer and returns 0; returns 1 when the tool did not
# answer (cannot reach the bus, unparsable) and 2 when it ran into its timeout.
# "has" and "pid" are addressed to org.freedesktop.DBus, which never starts
# anything. "locked" is addressed to org.freedesktop.secrets and therefore
# D-Bus-activates the provider when nobody owns the name: the caller must have
# seen "has" answer true first (#330: --diagnose must not start a daemon).
_ss_call() {
    local _tool="$1" _what="$2" _out='' _t0=$SECONDS _re _dpath=/org/freedesktop/secrets/aliases/default
    local -a _to=()
    command -v timeout &>/dev/null && _to=(timeout 6)
    command -v "$_tool" &>/dev/null || return 1
    case "$_tool:$_what" in
        busctl:has)
            _out=$(${_to[@]+"${_to[@]}"} busctl --user --no-pager --auto-start=no --timeout=5 call \
                org.freedesktop.DBus /org/freedesktop/DBus org.freedesktop.DBus NameHasOwner s org.freedesktop.secrets 2>&1) || true
            _re='^b (true|false)' ;;
        busctl:pid)
            _out=$(${_to[@]+"${_to[@]}"} busctl --user --no-pager --auto-start=no --timeout=5 call \
                org.freedesktop.DBus /org/freedesktop/DBus org.freedesktop.DBus GetConnectionUnixProcessID s org.freedesktop.secrets 2>&1) || true
            _re='^u ([0-9]+)' ;;
        busctl:locked)
            _out=$(${_to[@]+"${_to[@]}"} busctl --user --no-pager --auto-start=no --timeout=5 get-property \
                org.freedesktop.secrets "$_dpath" org.freedesktop.Secret.Collection Locked 2>&1) || true
            _re='^b (true|false)' ;;
        dbus-send:has)
            _out=$(${_to[@]+"${_to[@]}"} dbus-send --session --print-reply --reply-timeout=5000 --dest=org.freedesktop.DBus \
                /org/freedesktop/DBus org.freedesktop.DBus.NameHasOwner string:org.freedesktop.secrets 2>&1) || true
            _re='^[[:space:]]*boolean (true|false)' ;;
        dbus-send:pid)
            _out=$(${_to[@]+"${_to[@]}"} dbus-send --session --print-reply --reply-timeout=5000 --dest=org.freedesktop.DBus \
                /org/freedesktop/DBus org.freedesktop.DBus.GetConnectionUnixProcessID string:org.freedesktop.secrets 2>&1) || true
            _re='^[[:space:]]*uint32 ([0-9]+)' ;;
        dbus-send:locked)
            _out=$(${_to[@]+"${_to[@]}"} dbus-send --session --print-reply --reply-timeout=5000 --dest=org.freedesktop.secrets \
                "$_dpath" org.freedesktop.DBus.Properties.Get string:org.freedesktop.Secret.Collection string:Locked 2>&1) || true
            _re='^[[:space:]]*variant[[:space:]]+boolean (true|false)' ;;
        gdbus:has)
            _out=$(${_to[@]+"${_to[@]}"} gdbus call --session --timeout 5 --dest org.freedesktop.DBus \
                --object-path /org/freedesktop/DBus --method org.freedesktop.DBus.NameHasOwner org.freedesktop.secrets 2>&1) || true
            _re='^\((true|false),?\)' ;;
        gdbus:pid)
            _out=$(${_to[@]+"${_to[@]}"} gdbus call --session --timeout 5 --dest org.freedesktop.DBus \
                --object-path /org/freedesktop/DBus --method org.freedesktop.DBus.GetConnectionUnixProcessID org.freedesktop.secrets 2>&1) || true
            _re='^\((uint32 )?([0-9]+),?\)' ;;
        gdbus:locked)
            _out=$(${_to[@]+"${_to[@]}"} gdbus call --session --timeout 5 --dest org.freedesktop.secrets \
                --object-path "$_dpath" --method org.freedesktop.DBus.Properties.Get \
                org.freedesktop.Secret.Collection Locked 2>&1) || true
            _re='^\(<(true|false)>,?\)' ;;
        *) return 1 ;;
    esac
    if [[ "$_out" =~ $_re ]]; then
        printf '%s\n' "${BASH_REMATCH[${#BASH_REMATCH[@]}-1]}"
        return 0
    fi
    if [[ "$_what" == locked ]] && grep -qiE 'UnknownObject|Unknown object|No such object|does not exist' <<<"$_out"; then
        echo nodefault
        return 0
    fi
    (( SECONDS - _t0 < 4 )) || return 2
    return 1
}

# Which process owns org.freedesktop.secrets, and is its default keyring
# locked. Sets _ss_provider and _ss_lock (the report text of the two lines) and
# _ss_lock_state (yes|no|nodefault|other). Each tool falls through to the next
# when it cannot answer, like _secret_service_available. Never starts a
# provider: the lock state is read only once the name is known to have an owner.
_ss_provider=''
_ss_lock=''
_ss_lock_state='other'
_secret_service_inspect() {
    local _tool _rc _owned='' _pid='' _exe='' _lk='' _have_tool=0 _timed_out=0
    _ss_lock_state='other'
    for _tool in busctl dbus-send gdbus; do
        command -v "$_tool" &>/dev/null || continue
        _have_tool=1
        _rc=0; _owned=$(_ss_call "$_tool" has) || _rc=$?
        if (( _rc == 0 )); then break; fi
        _owned=''
        (( _rc == 2 )) && { _timed_out=1; break; }
    done
    if (( ! _have_tool )); then
        _ss_provider='unknown (no D-Bus tool)'
        _ss_lock='unknown (no D-Bus tool)'
        return 0
    fi
    if [[ -z "$_owned" ]]; then
        _ss_provider='unknown (the session bus did not answer)'
        (( ! _timed_out )) || _ss_provider='unknown (the session bus did not answer within 5 s)'
        _ss_lock='not checked (provider unknown)'
        return 0
    fi
    if [[ "$_owned" == false ]]; then
        if _secret_service_available; then
            _ss_provider='not running (activatable)'
        else
            _ss_provider='none'
        fi
        _ss_lock='not checked (provider not running)'
        [[ "$_ss_provider" == none ]] && _ss_lock='not checked (no provider)'
        return 0
    fi
    # Owned: name the owner.
    for _tool in busctl dbus-send gdbus; do
        _rc=0; _pid=$(_ss_call "$_tool" pid) || _rc=$?
        (( _rc == 0 )) && break
        _pid=''
        (( _rc == 2 )) && break
    done
    if [[ -z "$_pid" ]]; then
        _ss_provider='unknown (the bus did not tell the owner process id)'
    else
        _exe=$(readlink "/proc/$_pid/exe" 2>/dev/null || true)
        _exe="${_exe% (deleted)}"
        _exe="${_exe##*/}"
        [[ -n "$_exe" ]] || _exe=$(cat "/proc/$_pid/comm" 2>/dev/null || true)
        if [[ -n "$_exe" ]]; then
            _ss_provider="$_exe"
        else
            _ss_provider="unknown (cannot read /proc/$_pid)"
        fi
    fi
    # The name has an owner, so this read activates nothing.
    for _tool in busctl dbus-send gdbus; do
        _rc=0; _lk=$(_ss_call "$_tool" locked) || _rc=$?
        (( _rc == 0 )) && break
        _lk=''
        (( _rc == 2 )) && break
    done
    case "$_lk" in
        true)
            _ss_lock_state=yes
            _ss_lock='yes (the app can use it only once it is unlocked: at login through PAM, or through a prompt when the provider can show one)' ;;
        false)
            _ss_lock_state=no
            _ss_lock='no' ;;
        nodefault)
            _ss_lock_state=nodefault
            _ss_lock='no default keyring' ;;
        *)
            _ss_lock='unknown (the provider did not answer the Locked property)' ;;
    esac
}

# The password-store decision, asked as a question so that both the launch path
# and --diagnose get the same answer from one implementation. Sets three globals
# rather than echoing, because the reason has to survive alongside the verdict:
#
#   _pw_state   native    Chromium already maps this desktop to a real keyring
#               libsecret Chromium would pick nothing usable, but a Secret
#                         Service is on the bus - force gnome-libsecret
#               none      no keyring at all; Chromium falls back to basic_text,
#                         safeStorage reports encryption unavailable and the
#                         sign-in does not survive a restart
#   _pw_detail  the sentence explaining that verdict
#   _pw_note    the kwallet fallback note, or empty
#
# It does NOT honour an explicit --password-store argument or
# CLAUDE_PASSWORD_STORE; those are handled by the caller, which is why
# --diagnose reports them separately.
_pw_state=''
_pw_detail=''
_pw_note=''
_pw_store_detect() {
    _pw_note=''
    local _de_keyring_native='' _de_is_kde='' _de
    local -a _de_parts
    # Skip desktops Chromium already maps to a keyring backend (GNOME-family ->
    # libsecret, KDE -> kwallet). KDE is verified below, since that mapping is a
    # dead end without kwalletd.
    IFS=':' read -ra _de_parts <<< "${XDG_CURRENT_DESKTOP:-}"
    for _de in "${_de_parts[@]}"; do
        case "${_de,,}" in
            kde)
                _de_keyring_native=1
                _de_is_kde=1
                break
                ;;
            gnome|unity|deepin|cinnamon|x-cinnamon|pantheon|ukui)
                _de_keyring_native=1
                break
                ;;
        esac
    done
    # Chromium's kwallet mapping is only real if kwalletd answers.
    if [[ -n "$_de_is_kde" ]] && ! _kwallet_available; then
        _pw_note="kwalletd does not answer on the session bus - KDE's kwallet backend would yield no encryption, falling back to Secret Service detection"
        _de_keyring_native=''
    fi
    if [[ -n "$_de_keyring_native" ]]; then
        _pw_state='native'
        _pw_detail="XDG_CURRENT_DESKTOP='${XDG_CURRENT_DESKTOP:-}' already gets a keyring backend from Chromium"
        return 0
    fi
    if _secret_service_available; then
        _pw_state='libsecret'
        _pw_detail="Secret Service detected on session bus; XDG_CURRENT_DESKTOP='${XDG_CURRENT_DESKTOP:-}' gets no keyring backend from Chromium - adding --password-store=gnome-libsecret"
        return 0
    fi
    _pw_state='none'
    _pw_detail="no org.freedesktop.secrets provider on the session bus (XDG_CURRENT_DESKTOP='${XDG_CURRENT_DESKTOP:-}') - sign-in will NOT persist across restarts; install and unlock a keyring (gnome-keyring, kwalletd, KeePassXC) and relaunch"
    return 0
}

# ---------------------------------------------------------------------------
# --diagnose helpers: probe the host the way the APP does
# ---------------------------------------------------------------------------
# Each helper prints one report line and, when the finding breaks a feature on
# THIS session, appends a sentence to the caller's _diag_problems array (bash
# dynamic scoping: _diagnose declares it local). Absolute paths are arguments
# rather than literals so the harness can point them at fake tools.

# Does the app treat this session as Wayland? Same test as upstream's own
# (XDG_SESSION_TYPE when set and non-empty, else WAYLAND_DISPLAY), applied to
# the value the launcher hands the app, i.e. after _normalize_session_type.
# A FONTCONFIG_FILE / FONTCONFIG_SYSROOT value must exist; FONTCONFIG_PATH is a
# colon list of which at least one directory must exist. A relative
# FONTCONFIG_FILE is resolved by fontconfig against its config dirs, so it is
# left alone. Used by --diagnose and by the pre-launch environment guard.
_fontconfig_var_usable() {
    local _v="${!1:-}" _d
    [[ -n "$_v" ]] || return 0
    case "$1" in
        FONTCONFIG_PATH)
            local _fcp=()
            IFS=: read -r -a _fcp <<< "$_v" || true
            for _d in ${_fcp[@]+"${_fcp[@]}"}; do [[ -n "$_d" && -d "$_d" ]] && return 0; done
            return 1
            ;;
        *)
            [[ "$_v" == /* ]] || return 0
            [[ -e "$_v" ]]
            ;;
    esac
}

# Private fontconfig cache for the app (#281, #282). Electron's Chromium carries
# its own fontconfig, whose cache format differs from the distro's: it reads and
# writes its own `*.cache-NN` files under the shared ~/.cache/fontconfig, keyed by
# a hash of the font directory path. A container (distrobox, toolbox) or another
# Electron build that shares $HOME writes a cache for the same hash with ITS
# directory layout; the app trusts it and ends up with no fonts at all, while
# fc-match on the host (another cache format) looks healthy. Giving the app a
# cache directory of its own ends that. The generated config is the distro's
# /etc/fonts/fonts.conf with the shared <cachedir> entries dropped and a private
# one added; font directories, conf.d and the user's own config stay as they
# are. Relative <include> targets are made absolute so they still resolve from
# the new location; prefixed ones (xdg) already are.
# $1 = system fonts.conf, $2 = output directory (holds fonts.conf and cache/).
# Prints the generated file's path and returns 0 when it is usable; returns 1
# (nothing printed) when the system file is unreadable or the result is not a
# complete fontconfig document.
_fontconfig_private_config() {
    local _sys="$1" _dir="$2" _out="$2/fonts.conf" _tmp
    [[ -r "$_sys" ]] || return 1
    mkdir -p "$_dir/cache" 2>/dev/null || return 1
    _tmp="$(mktemp "$_dir/.fonts.conf.XXXXXX" 2>/dev/null)" || return 1
    awk -v cachedir="$_dir/cache" -v confdir="$(dirname "$_sys")" -v src="$_sys" '
        NR == 1 && /^<\?xml/ { print; print "<!-- generated by claude-desktop from " src ": private font cache, see docs/troubleshooting.md -->"; next }
        /^[[:space:]]*<cachedir[ >]/ { next }
        /^[[:space:]]*<include[ >]/ && $0 !~ /prefix=/ {
            if (match($0, />[^<]+<\/include>/)) {
                target = substr($0, RSTART + 1, RLENGTH - 11)
                if (target !~ /^[\/~]/) sub(/>[^<]+<\/include>/, ">" confdir "/" target "</include>")
            }
            print; next
        }
        /^[[:space:]]*<\/fontconfig>/ { print "\t<cachedir>" cachedir "</cachedir>"; print; next }
        { print }
    ' "$_sys" > "$_tmp" 2>/dev/null || { rm -f "$_tmp"; return 1; }
    if ! grep -q "<cachedir>$_dir/cache</cachedir>" "$_tmp" || grep -q '<cachedir prefix=' "$_tmp"; then
        rm -f "$_tmp"
        return 1
    fi
    if [[ -f "$_out" ]] && cmp -s "$_tmp" "$_out"; then
        rm -f "$_tmp"
    else
        mv -f "$_tmp" "$_out" || { rm -f "$_tmp"; return 1; }
        chmod 644 "$_out" 2>/dev/null || true
    fi
    printf '%s\n' "$_out"
}

_diag_app_is_wayland() {
    if [[ -n "${XDG_SESSION_TYPE:-}" ]]; then
        [[ "$XDG_SESSION_TYPE" == 'wayland' ]]
    else
        [[ -n "${WAYLAND_DISPLAY:-}" ]]
    fi
}

# --- The PATH the app runs its own tools from (upstream 4.23118+) ---
# At startup upstream narrows process.env.PATH to fixed system dirs and keeps
# the launch PATH in CLAUDE_DESKTOP_STARTED_PATH. Our patches resolve the tools
# they run (xdg-mime, git, hyprctl, secret-tool, qemu-system-*, ...) through
# js/tool_path.js on the TOOL PATH: the narrowed dirs, then each started-PATH
# dir that passes upstream's trust rule along the whole entry as written. The
# helpers below replicate that for --diagnose; the launcher's own PATH is what
# the app is started with.

# Upstream's trust rule for a dir (index.pre.js): a directory that is not a
# symlink, owned by root, and not writable by us.
_diag_trust_rule() {
    local d="$1" u
    [[ -d "$d" && ! -L "$d" ]] || return 1
    u="$(stat -c %u -- "$d" 2>/dev/null)" || return 1
    [[ "$u" == 0 && ! -w "$d" ]]
}

# A started-PATH entry -> the real dir tools are taken from, when every dir
# passed through passes the rule and every symlink hop is owned by root (only
# root can change where the entry leads); status 1 otherwise. Same walk as
# _chainReal in js/tool_path.js.
_diag_chain_real() {
    local cur=/ n nx t u hops=0
    local -a q tq
    _diag_trust_rule / || return 1
    IFS=/ read -r -a q <<<"$1"
    while (( ${#q[@]} )); do
        n="${q[0]}"; q=("${q[@]:1}")
        [[ -z "$n" || "$n" == . ]] && continue
        if [[ "$n" == .. ]]; then
            cur="${cur%/*}"; [[ -n "$cur" ]] || cur=/
            continue
        fi
        nx="${cur%/}/$n"
        if [[ -L "$nx" ]]; then
            hops=$(( hops + 1 )); (( hops <= 40 )) || return 1
            u="$(stat -c %u -- "$nx" 2>/dev/null)" || return 1
            [[ "$u" == 0 ]] || return 1
            t="$(readlink -- "$nx" 2>/dev/null)" || return 1
            [[ "$t" == /* ]] && cur=/
            IFS=/ read -r -a tq <<<"$t"
            q=("${tq[@]}" "${q[@]}")
            continue
        fi
        _diag_trust_rule "$nx" || return 1
        cur="$nx"
    done
    echo "$cur"
}

# Upstream's narrowed PATH, computed the way index.pre.js does it.
_diag_narrowed_path() {
    local -a out=()
    if _diag_trust_rule /usr/local; then
        _diag_trust_rule /usr/local/bin && out+=(/usr/local/bin)
        _diag_trust_rule /usr/local/sbin && out+=(/usr/local/sbin)
    fi
    out+=(/usr/bin /bin /usr/sbin /sbin /snap/bin /run/current-system/sw/bin /run/current-system/profile/bin)
    local IFS=:
    echo "${out[*]}"
}

# TOOL PATH. $1 = the PATH the app is started with, $2 = the narrowed PATH
# (default: computed; a parameter only so tests can fake it).
_diag_tool_path() {
    local started="$1" out="${2:-}" d r
    local -a dirs=()
    [[ -n "$out" ]] || out="$(_diag_narrowed_path)"
    # Split on ':' without word splitting or globbing (an entry such as /opt/*
    # stays one literal entry, as in the app).
    IFS=: read -r -a dirs <<<"$started"
    for d in "${dirs[@]}"; do
        [[ "$d" == /* ]] || continue
        [[ ":$out:" == *":$d:"* ]] && continue
        r="$(_diag_chain_real "$d")" || continue
        [[ ":$out:" == *":$r:"* ]] || out="$out:$r"
    done
    echo "$out"
}

# First executable non-directory $1 in the dirs of $2. Status 1 if none.
_diag_which_in() {
    local name="$1" d
    local -a dirs=()
    IFS=: read -r -a dirs <<<"$2"
    for d in "${dirs[@]}"; do
        [[ "$d" == /* ]] || continue
        [[ -x "$d/$name" && ! -d "$d/$name" ]] && { echo "$d/$name"; return 0; }
    done
    return 1
}

# Resolve a host tool the way the patched app does: the literal upstream path
# when that file exists (fs.existsSync, not an exec check), else the bare name
# for PATH lookup. Echoes the command the app will exec.
_diag_app_tool_cmd() {
    local abs="$1" name="$2"
    if [[ -e "$abs" ]]; then echo "$abs"; else echo "$name"; fi
}

# One host tool.
#   $1 mode: fallback = upstream execs $3, our patch falls back to the TOOL PATH
#            abs      = only the literal $3 works (nothing falls back)
#            path     = resolved through PATH (the launcher's own tools)
#            tool     = resolved by the app on the TOOL PATH (system folders,
#                       then root-owned read-only folders of the started PATH)
#   $2 tool name, $3 absolute path (or ''), $4 1 = this session needs it,
#   $5 what it is for, $6 consequence when it is missing
# _DIAG_NARROWED (tests only) replaces the computed narrowed PATH.
_diag_cap() {
    local mode="$1" name="$2" abs="$3" needed="$4" what="$5" miss="$6" p='' tp
    case "$mode" in
        fallback)
            if [[ -e "$abs" ]]; then
                echo "[ok]   $name = $abs (upstream path) - $what"; return 0
            fi
            tp="$(_diag_tool_path "${PATH:-}" "${_DIAG_NARROWED:-}")"
            p="$(_diag_which_in "$name" "$tp" || true)"
            if [[ -n "$p" ]]; then
                echo "[ok]   $name = $p (not at $abs; found by our fallback in a system or root-owned read-only folder) - $what"; return 0
            fi
            p="$(command -v "$name" 2>/dev/null || true)"
            [[ -n "$p" ]] && miss="$miss (found $p, a user-writable folder the app does not run its own tools from - install $name system-wide)"
            ;;
        tool)
            tp="$(_diag_tool_path "${PATH:-}" "${_DIAG_NARROWED:-}")"
            p="$(_diag_which_in "$name" "$tp" || true)"
            if [[ -n "$p" ]]; then
                echo "[ok]   $name = $p - $what"; return 0
            fi
            p="$(command -v "$name" 2>/dev/null || true)"
            [[ -n "$p" ]] && miss="$miss (found $p, a user-writable folder the app does not run its own tools from - install $name system-wide)"
            ;;
        abs)
            if [[ -x "$abs" ]]; then
                echo "[ok]   $name = $abs - $what"; return 0
            fi
            p="$(command -v "$name" 2>/dev/null || true)"
            [[ -n "$p" ]] && miss="$miss (found $p, but only $abs is used)"
            ;;
        path)
            p="$(command -v "$name" 2>/dev/null || true)"
            if [[ -n "$p" ]]; then
                echo "[ok]   $name = $p - $what"; return 0
            fi
            ;;
    esac
    if [[ "$needed" == 1 ]]; then
        echo "[MISS] $name = MISSING - $miss"
        _diag_problems+=("$name missing: $miss")
    else
        echo "[--]   $name = missing, not needed on this session - $what"
    fi
}

# Does NAME have an owner on the bus? $1 = session|system. Echoes
# present / absent / unknown. Same tools, order and parsing as
# js/tray_host_probe.js: a tool that is missing or cannot answer falls through.
_diag_bus_owner() {
    local bus="$1" name="$2" out
    local ubus='--user' dbus='--session'
    [[ "$bus" == system ]] && { ubus='--system'; dbus='--system'; }
    if command -v busctl &>/dev/null; then
        out="$(timeout 3 busctl "$ubus" --no-pager --timeout=2 call org.freedesktop.DBus \
            /org/freedesktop/DBus org.freedesktop.DBus NameHasOwner s "$name" 2>/dev/null || true)"
        [[ "$out" =~ ^b\ +true ]] && { echo present; return 0; }
        [[ "$out" =~ ^b\ +false ]] && { echo absent; return 0; }
    fi
    if command -v dbus-send &>/dev/null; then
        out="$(timeout 3 dbus-send "$dbus" --print-reply --reply-timeout=2000 \
            --dest=org.freedesktop.DBus /org/freedesktop/DBus \
            org.freedesktop.DBus.NameHasOwner "string:$name" 2>/dev/null || true)"
        [[ "$out" =~ boolean\ +true ]] && { echo present; return 0; }
        [[ "$out" =~ boolean\ +false ]] && { echo absent; return 0; }
    fi
    if command -v gdbus &>/dev/null; then
        out="$(timeout 3 gdbus call "$dbus" --timeout 2 --dest org.freedesktop.DBus \
            --object-path /org/freedesktop/DBus \
            --method org.freedesktop.DBus.NameHasOwner "$name" 2>/dev/null || true)"
        [[ "$out" =~ ^\(true ]] && { echo present; return 0; }
        [[ "$out" =~ ^\(false ]] && { echo absent; return 0; }
    fi
    echo unknown
}

# Whether --diagnose may make the real kwalletd method call. That call starts
# an activatable kwalletd (and ksecretd behind it), so it is only made where
# KWallet is expected: a KDE session (same XDG_CURRENT_DESKTOP test as
# _pw_store_detect), a kwalletd already on the bus, or a kwallet store asked
# for ($1 = the --password-store= argument, if any). "unknown" counts as not running.
_diag_kwallet_may_ask() {
    local _de _v
    local -a _de_parts
    IFS=':' read -ra _de_parts <<< "${XDG_CURRENT_DESKTOP:-}"
    for _de in "${_de_parts[@]}"; do
        [[ "${_de,,}" == kde ]] && return 0
    done
    [[ "${1:-}" == --password-store=kwallet* ]] && return 0
    [[ "${CLAUDE_PASSWORD_STORE:-}" == kwallet* ]] && return 0
    for _v in 6 5; do
        [[ "$(_diag_bus_owner session "org.kde.kwalletd${_v}")" == present ]] && return 0
    done
    return 1
}

# The app's GlobalShortcuts portal probe, argument for argument: upstream
# (2.19675.1, the function behind "[globalShortcut] GlobalShortcuts portal
# availability") runs `busctl --user --timeout=2 get-property
# org.freedesktop.portal.Desktop /org/freedesktop/portal/desktop
# org.freedesktop.portal.GlobalShortcuts version` with a 3 s exec timeout and
# calls the portal available when stdout matches /\bu\s+(\d+)/ with a
# version above 0; any failure counts as version 0.
# $1 = the busctl command the app resolves. Echoes "yes <version>" or
# "no (<reason>)".
_diag_portal_probe_app() {
    local out rc=0
    out="$(timeout 3 "$1" --user --timeout=2 get-property org.freedesktop.portal.Desktop \
        /org/freedesktop/portal/desktop org.freedesktop.portal.GlobalShortcuts version 2>&1)" || rc=$?
    if [[ "$rc" == 0 && "$out" =~ (^|[^[:alnum:]_])u[[:space:]]+([0-9]+) ]]; then
        if (( 10#${BASH_REMATCH[2]} > 0 )); then
            echo "yes ${BASH_REMATCH[2]}"
        else
            echo "no (portal reports version 0)"
        fi
    elif [[ "$rc" == 124 ]]; then
        echo "no (no answer within 3 s)"
    elif [[ "$rc" == 126 || "$rc" == 127 ]]; then
        echo "no (cannot exec $1)"
    else
        echo "no ($(printf '%s\n' "$out" | head -1))"
    fi
}

# Runs-at-all check for one Computer Use bridge, the one js/cu_mode_preamble.js
# makes before selecting it: `--version` must exit 0 within 3 s. Echoes
# "ok <version line>" or "FAIL <cause>[ - <hint>]" with the preamble's hints.
# The causes are read from the exec error text: timeout's execvp retries an
# ENOEXEC file through /bin/sh, which reports "cannot execute binary file".
# rpm on a Debian/Ubuntu host keeps its database in ~/.rpmdb and creates it on
# the first query, so --diagnose would write to HOME. Query only when rpm's own
# database directory already exists (asking for the path creates nothing).
_diag_has_rpmdb() {
    local db
    db="$(rpm --eval '%{_dbpath}' 2>/dev/null)" || return 1
    [[ -n "$db" && -d "$db" ]]
}

# The Portage package that installed us, read from its installed-package database
# ($1), one directory per package: <category>/<name>-<version>. An unmatched glob
# stays a literal word, which the -d test skips.
_diag_portage_pkg() {
    local d
    for d in "$1"/*/claude-desktop-extra-[0-9]*; do
        [[ -d "$d" ]] || continue
        echo "${d#"$1"/} (Portage)"
        return 0
    done
    return 1
}

# Do the shared libraries of the app resolve, in a new enough version? One line
# for the Electron binary and one for upstream's native module. glibc's ldd
# reports a too old library on stderr ("version `X' not found (required by ...)")
# and still exits 0. ldd runs in this environment, which is
# the one the app gets: the launcher and the AppImage set no LD_LIBRARY_PATH, and
# libffmpeg.so is found through the binary's own RPATH.
#   $1 = system folders searched for ldd before PATH: an ldd from another
#        toolchain (Nix profile, conda) asks its own loader, not the system's.
# Not checked on Nix: the store paths fix the libraries, and the ldd of the
# system may belong to another glibc than the package.
_diag_shared_libs() {
    local bin="$ELECTRON_BIN" ldd='' f out rc line so ver noun list why fix
    if [[ -z "$bin" ]]; then
        echo 'shared libraries = not checked (no Electron binary)'; return 0
    fi
    # A profile's copy is refreshed from its source tree on the next launch.
    [[ "$bin" != "$HOME/.local/lib/claude-desktop/"* ]] || bin="$(_canonical_electron_bin || echo "$bin")"
    if [[ "$(readlink -f "$bin" 2>/dev/null || true)" == /nix/store/* ]]; then
        echo 'shared libraries = linked libraries not checked (Nix package: the store paths fix them)'; return 0
    fi
    ldd="$(_diag_which_in ldd "$1" || command -v ldd 2>/dev/null || true)"
    if [[ -z "$ldd" ]]; then
        echo 'shared libraries = not checked (no ldd)'; return 0
    fi
    for f in "$bin" "$(dirname "$bin")/resources/app.asar.unpacked/node_modules/@ant/claude-native/claude-native-binding.node"; do
        if [[ ! -r "$f" ]]; then
            echo "shared libraries of ${f##*/} = not checked (no readable file at $f)"; continue
        fi
        rc=0
        out="$(timeout -k 1 10 "$ldd" "$f" 2>&1 </dev/null)" || rc=$?
        if [[ "$rc" != 0 ]]; then
            echo "shared libraries of ${f##*/} = not checked ($ldd failed, exit $rc)"; continue
        fi
        local -a miss=() old=()
        while IFS= read -r line; do
            if [[ "$line" == *' => not found'* ]]; then
                so="${line%% => *}"; so="${so##*[[:space:]]}"
                [[ " ${miss[*]-} " == *" $so "* ]] || miss+=("$so")
            elif [[ "$line" == *': version '*' not found (required by '* ]]; then
                so="${line%%: version *}"; so="${so##*: }"; so="${so##*/}"
                ver="${line#*: version }"; ver="${ver%% not found*}"; ver="${ver#?}"; ver="${ver%?}"
                [[ " ${old[*]-} " == *" $so ($ver) "* ]] || old+=("$so ($ver)")
            fi
        done <<<"$out"
        if (( ${#miss[@]} == 0 && ${#old[@]} == 0 )); then
            echo "shared libraries of ${f##*/} = all shared libraries resolve"; continue
        fi
        list=''; why=''; fix=''
        if (( ${#miss[@]} > 0 )); then
            list="NOT FOUND: ${miss[*]}"
            noun='shared libraries are'; (( ${#miss[@]} > 1 )) || noun='shared library is'
            why="${#miss[@]} $noun missing (first: ${miss[0]})"
            fix='install the packages that provide them'
        fi
        if (( ${#old[@]} > 0 )); then
            list+="${list:+; }TOO OLD: ${old[*]}"
            why+="${why:+ and }the system's library is older than the app needs (first: ${old[0]})"
            fix+="${fix:+, and }update the package of each library that is too old"
        fi
        echo "shared libraries of ${f##*/} = $list"
        if [[ "$f" == "$bin" ]]; then
            _diag_problems+=("the app cannot start: $why - $fix")
        else
            _diag_problems+=("the app's native module (${f##*/}) cannot load: $why - $fix")
        fi
    done
}

# True when $1 is an ELF file built for another CPU than this one. The exec
# error text is not usable for this: execvp retries ENOEXEC through /bin/sh,
# and dash (Debian/Ubuntu) prints a different message than bash.
_diag_elf_foreign() {
    local bin="$1" magic machine want
    magic="$(head -c4 "$bin" 2>/dev/null | od -An -tx1 | tr -d ' \n')"
    [[ "$magic" == 7f454c46 ]] || return 1
    machine="$(od -An -tu2 -j18 -N2 "$bin" 2>/dev/null | tr -d ' \n')"
    case "$(uname -m)" in
        x86_64) want=62 ;;
        aarch64) want=183 ;;
        *) return 1 ;;
    esac
    [[ -n "$machine" && "$machine" != "$want" ]]
}

_diag_bridge_runs() {
    local bin="$1" env_var="$2" out rc=0 hint='' cause first
    # Bridge calls use `timeout -k 1 N` (TERM, KILL a second later), never
    # `-s KILL`: uutils timeout (Ubuntu 26.04's default) sends KILL to the
    # direct child only, so a leftover child keeps $(...) waiting on the pipe.
    out="$(timeout -k 1 3 "$bin" --version 2>&1 </dev/null)" || rc=$?
    if [[ "$rc" == 0 ]]; then
        echo "ok $(printf '%s\n' "$out" | head -1)"; return 0
    fi
    first="$(printf '%s\n' "$out" | sed '/^[[:space:]]*$/d' | head -1)"
    if [[ "$rc" == 137 || "$rc" == 124 ]]; then
        cause="no answer to --version within 3 s"; hint="the bridge hangs at startup"
    elif _diag_elf_foreign "$bin" || { [[ "$rc" == 126 || "$rc" == 127 ]] && [[ "$out" == *'Exec format error'* || "$out" == *'cannot execute binary file'* ]]; }; then
        cause="exec format error"; hint="the binary was built for another CPU architecture than this $(uname -m) system"
    elif [[ "$rc" == 126 || "$rc" == 127 ]] && [[ "$out" == *'Permission denied'* ]]; then
        cause="permission denied"; hint="the file system is mounted noexec, or the file is not executable"
    elif [[ "$rc" == 126 || "$rc" == 127 ]] && [[ "$out" == *'required file not found'* || "$out" == *'No such file or directory'* || "$out" == *'bad interpreter'* ]]; then
        cause="exec failed with ENOENT although the file exists"
        hint="its ELF interpreter (dynamic loader) is missing - a binary built for another distro. On NixOS install this package from its own flake, where the bridge gets the store's loader, set $env_var to a Nix-built bridge, or enable programs.nix-ld"
    else
        cause="exit $rc${first:+: $first}"
        if [[ "$out" =~ pw_stream_get_nsec|libpipewire ]]; then
            hint="needs PipeWire >= 1.0.5 (Ubuntu 24.04+, Fedora 40+, Debian 13+); this system's PipeWire is older or missing"
        elif [[ "$out" =~ GLIBC_([0-9]+\.[0-9]+) ]]; then
            hint="needs glibc >= ${BASH_REMATCH[1]}; this system's glibc is older (the gnome/kwin bridges need Ubuntu 24.04+, Fedora 40+, Debian 13+)"
        elif [[ "$out" =~ error\ while\ loading\ shared\ libraries:\ ([^:[:space:]]+) ]]; then
            hint="missing shared library ${BASH_REMATCH[1]} - install the distro package that provides it"
        elif [[ "$out" =~ symbol\ lookup\ error|undefined\ symbol ]]; then
            hint="a system library is older than the one the bridge was built against"
        fi
    fi
    echo "FAIL $cause${hint:+ - $hint}"
}

# ---------------------------------------------------------------------------
# Computer Use bridges (--reset-screen-sharing, --diagnose)
# ---------------------------------------------------------------------------
# Every bridge speaks the same CLI contract (docs/computer-use-bridge-contract.md):
# `doctor` says what the bridge is and whether it keeps a screen-sharing grant
# (the monitors picked in the portal dialog, stored per user, not per profile),
# `forget-session` drops that grant, `screens` lists monitors. Nothing here is
# per bridge except the fallback for bridges below contract 1 (contract 0).
# Bridge JSON may be pretty-printed; it is matched with bash regexes, so no jq
# or python3 is needed at runtime.

# Print the value of "$2" in the JSON text "$1": strings unquoted (\" and \\
# unescaped), true/false/null/numbers as written. Returns 1 when absent.
_bridge_json_field() {
    local re="\"$2\"[[:space:]]*:[[:space:]]*(\"(([^\"\\\\]|\\\\.)*)\"|true|false|null|-?[0-9][0-9.eE+-]*)" v
    [[ "$1" =~ $re ]] || return 1
    if [[ "${BASH_REMATCH[1]}" == '"'* ]]; then
        v="${BASH_REMATCH[2]}"; v="${v//\\\"/\"}"; v="${v//\\\\/\\}"
        printf '%s\n' "$v"
    else
        printf '%s\n' "${BASH_REMATCH[1]}"
    fi
}

# The override variable of a bridge: its name upper-cased, '-' -> '_', plus
# _BIN (X11_BRIDGE_BIN, GNOME_PORTAL_BRIDGE_BIN, ...), as js/cu_mode_preamble.js
# reads them.
_cu_bridge_env() {
    local v="${1^^}"
    printf '%s_BIN\n' "${v//-/_}"
}

# Path of a bridge, resolved the way the app resolves it: the override when
# executable, else the exe-adjacent resources/ dir (= process.resourcesPath; on
# NixOS and the AppImage CLAUDE_ELECTRON names that tree). Prints nothing when
# neither is known (no Electron binary found).
_cu_bridge_path() {
    local name="$1" env_var bin
    env_var="${2:-$(_cu_bridge_env "$name")}"
    bin="${!env_var:-}"
    if [[ -n "$bin" && -x "$bin" ]]; then
        printf '%s\n' "$bin"
    elif [[ -n "${ELECTRON_BIN:-}" ]]; then
        printf '%s\n' "$(dirname "$ELECTRON_BIN")/resources/$name"
    fi
}

# Every bridge the app could run, one "name<TAB>path" line each, sorted: each
# executable resources/*-bridge, plus each *_BRIDGE_BIN override naming an
# executable (an override also replaces the bundled file of that name).
_cu_bridges() {
    local f name var bin
    local -A seen=()
    if [[ -n "${ELECTRON_BIN:-}" ]]; then
        for f in "$(dirname "$ELECTRON_BIN")"/resources/*-bridge; do
            [[ -f "$f" && -x "$f" ]] && seen["${f##*/}"]=1
        done
    fi
    # Every shell variable name, exported or not: ${!x@} lists those that start
    # with x. Not `compgen -v`: nixpkgs' non-interactive bash has no compgen.
    for var in "${!A@}" "${!B@}" "${!C@}" "${!D@}" "${!E@}" "${!F@}" "${!G@}" "${!H@}" "${!I@}" \
        "${!J@}" "${!K@}" "${!L@}" "${!M@}" "${!N@}" "${!O@}" "${!P@}" "${!Q@}" "${!R@}" "${!S@}" \
        "${!T@}" "${!U@}" "${!V@}" "${!W@}" "${!X@}" "${!Y@}" "${!Z@}" "${!a@}" "${!b@}" "${!c@}" \
        "${!d@}" "${!e@}" "${!f@}" "${!g@}" "${!h@}" "${!i@}" "${!j@}" "${!k@}" "${!l@}" "${!m@}" \
        "${!n@}" "${!o@}" "${!p@}" "${!q@}" "${!r@}" "${!s@}" "${!t@}" "${!u@}" "${!v@}" "${!w@}" \
        "${!x@}" "${!y@}" "${!z@}" "${!_@}"; do
        [[ "$var" == *_BRIDGE_BIN && -n "${!var:-}" && -x "${!var}" ]] || continue
        name="${var%_BIN}"; name="${name,,}"
        seen["${name//_/-}"]=1
    done
    for name in "${!seen[@]}"; do
        bin="$(_cu_bridge_path "$name")"
        [[ -n "$bin" && -x "$bin" ]] && printf '%s\t%s\n' "$name" "$bin"
    done | sort
}

# A bridge's `doctor` JSON (empty when it fails), and its contract version:
# 0 when doctor exits non-zero (2 = no such subcommand) or has no "contract".
_cu_bridge_doctor() {
    timeout -k 1 5 "$1" doctor 2>/dev/null </dev/null || true
}
_cu_bridge_contract() {
    local c
    c="$(_bridge_json_field "$1" contract)" || c=0
    [[ "$c" =~ ^[0-9]+$ ]] || c=0
    printf '%s\n' "$c"
}

# How a bridge is named to the user: its desktop for the portal bridges, else
# its file name. The backend comes from doctor, or from the file name below
# contract 1.
_cu_bridge_label() {
    local name="$1" backend
    backend="$(_bridge_json_field "${2:-}" backend)" || backend="${name%-bridge}"
    case "$backend" in
        gnome-portal) echo GNOME ;;
        kwin-portal)  echo KDE ;;
        *)            echo "$name" ;;
    esac
}

# Run one bridge's `forget-session` and print one line for it.
#   {"ok":true,"ended":<bool>,"daemon":"exited|sigterm|sigkill|shutdown-requested|none","token_removed":<bool>,...}
#   {"ok":false,"error":"..."}  (or an error on stderr and exit 1)
# `ended` is not used: older GNOME bridges report true even when no daemon ran;
# `daemon` (absent or "none" when there was none) says whether one was ended.
# Returns 1 on a failure, 0 otherwise. A bridge without the subcommand (exit 2)
# or one that cannot execute here (126/127) is reported, not failed: there is
# nothing this launcher can do about it, and nothing was stored by it.
_reset_screen_sharing_one() {
    local label="$1" bin="$2" name="${3:-${2##*/}}" out rc=0 removed='' ended='' err env_var
    out="$(timeout -k 1 30 "$bin" forget-session 2>&1 </dev/null)" || rc=$?
    if [[ "$out" =~ \"ok\"[[:space:]]*:[[:space:]]*true ]]; then
        [[ "$out" =~ \"token_removed\"[[:space:]]*:[[:space:]]*true ]] && removed=1
        if [[ "$out" =~ \"daemon\"[[:space:]]*:[[:space:]]*\"([a-z_-]+)\" ]] \
            && [[ "${BASH_REMATCH[1]}" != none ]]; then
            ended=1
        fi
        if [[ -n "$removed" && -n "$ended" ]]; then
            echo "$label screen sharing: remembered choice removed and the running screen-sharing session ended; the next Computer Use task will ask again."
        elif [[ -n "$removed" ]]; then
            echo "$label screen sharing: remembered choice removed; the next Computer Use task will ask again."
        elif [[ -n "$ended" ]]; then
            echo "$label screen sharing: no remembered choice; the running screen-sharing session ended, the next Computer Use task will ask again."
        else
            echo "$label screen sharing: nothing to reset."
        fi
        return 0
    fi
    if [[ "$rc" == 126 || "$rc" == 127 ]]; then
        echo "$label screen sharing: bridge cannot run on this system, nothing stored."
        return 0
    fi
    if [[ "$rc" == 2 || "$out" == *'unrecognized subcommand'* ]]; then
        env_var="$(_cu_bridge_env "$name")"
        if [[ -n "${!env_var:-}" && "${!env_var}" == "$bin" ]]; then
            echo "$label screen sharing: $env_var points to a bridge without forget-session ($bin); update that bridge."
        else
            echo "$label screen sharing: this bridge cannot reset its remembered choice (no forget-session in $bin); update claude-desktop-extra."
        fi
        return 0
    fi
    if [[ "$out" =~ \"error\"[[:space:]]*:[[:space:]]*\"([^\"]*)\" ]]; then
        err="${BASH_REMATCH[1]}"
    elif [[ "$rc" == 137 ]]; then
        err='no answer within 30 s'
    else
        err="$(printf '%s\n' "$out" | sed '/^[[:space:]]*$/d' | head -1)"
        err="exit ${rc}${err:+: $err}"
    fi
    echo >&2 "$label screen sharing: reset FAILED - $err"
    return 1
}

# --reset-screen-sharing: run `forget-session` on every bridge whose doctor
# reports session_supported (contract 0: the two portal bridges that predate
# the contract). Ends only the bridges' session daemons, never the app: its
# executor starts a fresh session (and the dialog) on the next Computer Use
# action. A bridge that cannot run here (glibc or libpipewire too old, a
# foreign ELF loader) never stored anything and does not fail the command.
_reset_screen_sharing() {
    local rc=0 found='' name bin doc contract
    while IFS=$'\t' read -r name bin; do
        [[ -n "$name" ]] || continue
        if [[ "$(_diag_bridge_runs "$bin" "$(_cu_bridge_env "$name")")" != ok* ]]; then
            found=1
            echo "$(_cu_bridge_label "$name") screen sharing: bridge cannot run on this system, nothing stored."
            continue
        fi
        doc="$(_cu_bridge_doctor "$bin")"
        contract="$(_cu_bridge_contract "$doc")"
        if (( contract >= 1 )); then
            [[ "$(_bridge_json_field "$doc" session_supported || true)" == true ]] || continue
        else
            case "$name" in gnome-portal-bridge|kwin-portal-bridge) ;; *) continue ;; esac
        fi
        found=1
        _reset_screen_sharing_one "$(_cu_bridge_label "$name" "$doc")" "$bin" "$name" || rc=1
    done < <(_cu_bridges)
    if [[ -z "$found" ]]; then
        echo "No Computer Use bridge with a screen-sharing session found${ELECTRON_BIN:+ in $(dirname "$ELECTRON_BIN")/resources}; nothing to reset."
    fi
    return "$rc"
}

# True when a userData dir of this profile holds a SingletonLock of a live
# process. The lock is a symlink to "hostname-PID"; `kill -0` sends no signal.
# $@ = further userData dirs to look in.
_profile_running() {
    local _lock _lock_pid
    for _lock in "$config_dir" "${config_dir}-3p" \
                 "${XDG_CONFIG_HOME:-$HOME/.config}/Claude-3p${profile_suffix}" "$@"; do
        _lock="$_lock/SingletonLock"
        if [[ -L "$_lock" ]]; then
            _lock_pid="$(readlink "$_lock" 2>/dev/null)"; _lock_pid="${_lock_pid##*-}"
            if [[ "$_lock_pid" =~ ^[0-9]+$ ]] && kill -0 "$_lock_pid" 2>/dev/null; then
                return 0
            fi
        fi
    done
    return 1
}

# --reset-extra: the terminal rescue for settings that make the window unusable
# (a theme, custom CSS). In each userData dir of the profile (plain and -3p) it
# moves claude-desktop-extra.json[c] into extra-backups/<UTC time>_terminal/ (a
# name the app's own reset never prunes, __cdbEx_RESET_DIR_RE) and leaves
# `{}` in their place. The file must exist afterwards: the app copies a legacy
# claude-desktop-bin.json[c] to the new name whenever that name is missing
# (__cdbCfgMigrate in add_feature_custom_themes.nim), which would bring old
# settings back. So a legacy file without its new-name file gets a `{}` too,
# and stays untouched.
# The name is never missing in between, not even after `kill -9`: the new file
# is prepared first, the old one is linked (or copied) into the backup folder,
# and a rename replaces it. INT/TERM/HUP are ignored for those few steps.
# A symlinked file: the link itself goes to the backup, its target is never
# written. All or nothing: on any failure the files already replaced come back.
_reset_extra() {
    local d dir seen ext path legacy ts n i mode failed='' unrestored='' found target
    local -a wanted=() dirs=() paths=() homes=() tmps=() baks=() swapped=() folders=() parents=()
    # CLAUDE_USER_DATA_DIR pins userData upstream, without the -3p relocation.
    if [[ -n "${CLAUDE_USER_DATA_DIR:-}" ]]; then
        wanted=("$CLAUDE_USER_DATA_DIR")
    else
        wanted=("$config_dir" "${config_dir}-3p")
    fi

    # Everything is checked before the first write. One entry per REAL directory.
    for d in "${wanted[@]}"; do
        [[ -d "$d" ]] || continue
        for seen in "${dirs[@]}"; do
            [[ "$d" -ef "$seen" ]] && continue 2
        done
        if [[ ! -r "$d" || ! -w "$d" || ! -x "$d" ]]; then
            echo >&2 "claude-desktop: --reset-extra failed: cannot read and write $d; nothing was changed"
            return 1
        fi
        dirs+=("$d")
    done
    for d in "${!dirs[@]}"; do
        for ext in json jsonc; do
            path="${dirs[d]}/claude-desktop-extra.$ext"
            legacy="${dirs[d]}/claude-desktop-bin.$ext"
            if [[ -e "$path" && ! -L "$path" && ! -f "$path" ]]; then
                echo >&2 "claude-desktop: --reset-extra failed: $path is not a file; nothing was changed"
                return 1
            fi
            if [[ -e "$path" || -L "$path" || -e "$legacy" ]]; then
                paths+=("$path"); homes+=("$d")
            fi
        done
    done
    if (( ${#paths[@]} == 0 )); then
        echo "No Claude Desktop Extra settings stored in ${wanted[0]}${wanted[1]:+ or ${wanted[1]}}; nothing to reset."
        return 0
    fi

    trap '' INT TERM HUP

    # Prepare every new file and backup folder; no setting has changed yet.
    ts="$(date -u +%Y-%m-%d_%H-%M-%S)_terminal"
    for i in "${!paths[@]}"; do
        path="${paths[i]}"; d="${homes[i]}"; dir="${dirs[d]}"
        legacy="$dir/claude-desktop-bin.${path##*.}"
        # The new file keeps the old mode, but is always writable by its owner.
        mode=600
        if [[ -e "$path" || -L "$path" ]]; then
            [[ -L "$path" ]] || mode="$(stat -c %a -- "$path" 2>/dev/null)" || mode=600
            if [[ -z "${folders[d]:-}" ]]; then
                if [[ ! -d "$dir/extra-backups" ]]; then
                    if ! mkdir -m 700 -- "$dir/extra-backups" 2>/dev/null; then
                        failed="cannot create $dir/extra-backups"
                        break
                    fi
                    parents+=("$dir/extra-backups")
                fi
                n=1; found="$dir/extra-backups/$ts"
                while ! mkdir -m 700 -- "$found" 2>/dev/null; do
                    if [[ ! -e "$found" && ! -L "$found" ]]; then
                        failed="cannot create $found"
                        break 2
                    fi
                    n=$((n + 1)); found="$dir/extra-backups/$ts-$n"
                done
                folders[d]="$found"
            fi
        elif [[ ! -L "$legacy" ]]; then
            mode="$(stat -c %a -- "$legacy" 2>/dev/null)" || mode=600
        fi
        printf -v mode '%o' "$(( 8#$mode | 8#200 ))"
        tmps[i]="$path.reset-tmp.$$"
        if ! { ( umask 077; printf '{}\n' > "${tmps[i]}" ) && chmod -- "$mode" "${tmps[i]}"; } 2>/dev/null; then
            failed="cannot write $path"
            break
        fi
    done

    if [[ -z "$failed" ]]; then
        for i in "${!paths[@]}"; do
            path="${paths[i]}"; d="${homes[i]}"
            if [[ -e "$path" || -L "$path" ]]; then
                baks[i]="${folders[d]}/${path##*/}"
                if ! { ln -P -- "$path" "${baks[i]}" || cp -a -- "$path" "${baks[i]}"; } 2>/dev/null; then
                    failed="cannot back up $path"
                    break
                fi
            fi
            if ! mv -f -- "${tmps[i]}" "$path" 2>/dev/null; then
                failed="cannot replace $path"
                break
            fi
            swapped[i]=1
        done
    fi

    for i in "${!tmps[@]}"; do
        rm -f -- "${tmps[i]}" 2>/dev/null || true
    done

    if [[ -n "$failed" ]]; then
        for i in "${!paths[@]}"; do
            path="${paths[i]}"
            if [[ -z "${swapped[i]:-}" ]]; then
                [[ -z "${baks[i]:-}" ]] || rm -f -- "${baks[i]}" 2>/dev/null || true
            elif [[ -n "${baks[i]:-}" ]]; then
                mv -f -- "${baks[i]}" "$path" 2>/dev/null || unrestored+=" ${baks[i]}"
            else
                rm -f -- "$path" 2>/dev/null || unrestored+=" $path"
            fi
        done
        for d in "${folders[@]}" "${parents[@]}"; do
            rmdir -- "$d" 2>/dev/null || true
        done
        trap - INT TERM HUP
        if [[ -n "$unrestored" ]]; then
            echo >&2 "claude-desktop: --reset-extra failed: $failed; could NOT restore:$unrestored"
        else
            echo >&2 "claude-desktop: --reset-extra failed: $failed; nothing was changed"
        fi
        return 1
    fi
    trap - INT TERM HUP

    for d in "${!dirs[@]}"; do
        if [[ -n "${folders[d]:-}" ]]; then
            echo "Reset ${dirs[d]}: the old files are in ${folders[d]}"
        elif [[ " ${homes[*]} " == *" $d "* ]]; then
            echo "Reset ${dirs[d]}: wrote empty settings, so that the old claude-desktop-bin files are not copied back."
        fi
    done
    for i in "${!paths[@]}"; do
        if [[ -n "${baks[i]:-}" && -L "${baks[i]}" ]]; then
            target="$(readlink -- "${baks[i]}")"
            echo "${paths[i]} was a link to $target"
            echo "  That file was not changed. Restoring the link brings the old settings back, so fix the file first:"
            printf '  ln -sfn -- %q %q\n' "$target" "${paths[i]}"
        fi
    done
    if (( ${#folders[@]} > 0 )); then
        echo 'Own themes and model providers that were stored inside these files are in the backups.'
    fi
    if _profile_running ${CLAUDE_USER_DATA_DIR:+"$CLAUDE_USER_DATA_DIR"}; then
        echo 'Restart Claude to finish.'
    fi
    return 0
}

# --diagnose: one bridge's `screens`, timed, with the monitors' sharing state
# when the bridge knows it. Never opens a portal session on contract-1 bridges.
_diag_bridge_screens() {
    local name="$1" bin="$2" out rc=0 t0 ms flat rest chunk id
    t0=$(date +%s%3N)
    out="$(timeout -k 1 10 "$bin" screens 2>&1 </dev/null)" || rc=$?
    ms=$(( $(date +%s%3N) - t0 ))
    if [[ "$rc" != 0 ]]; then
        echo "  $name screens = FAILED (exit $rc after ${ms}ms)"
        printf '%s\n' "$out" | head -5 | sed 's/^/    /'
        echo '    (exit 124 = timed out. Computer Use capture cannot work until this succeeds.)'
        _diag_problems+=("$name screens failed (exit $rc): Computer Use capture cannot work")
        return 0
    fi
    echo "  $name screens = ok (${#out} bytes, ${ms}ms)"
    printf '%s\n' "$out" | head -5 | sed 's/^/    /'
    flat="$(printf '%s' "$out" | tr -d '\n' | sed -E 's/"[[:space:]]*:[[:space:]]*/":/g; s/\{[[:space:]]*"/{"/g')"
    [[ "$flat" == *'"is_shared":'* ]] || return 0
    rest="$flat"
    while [[ "$rest" == *'{"id":"'* ]]; do
        rest="${rest#*\{\"id\":\"}"
        id="${rest%%\"*}"
        chunk="${rest%%\{\"id\":\"*}"
        case "$chunk" in
            *'"is_shared":true'*)  echo "    monitor $id = shared" ;;
            *'"is_shared":false'*) echo "    monitor $id = NOT SHARED (Computer Use cannot capture or click there)" ;;
            *)                     echo "    monitor $id = unknown" ;;
        esac
    done
}

# --diagnose: one setting for the userData dir given as $2, read the way
# js/extra_settings_main.js reads it: a valid value in claude-desktop-extra.jsonc
# wins (and locks the setting), else claude-desktop-extra.json counts. A .jsonc
# that does not parse is skipped, as the app skips it. Read-only. $1:
#   escape       the community switch "Escape stops Computer Use"
#                (computerUseEscapeAbort). Prints "on ...", "off ..." or
#                "unknown (<why>)".
#   route KEY    who provides Quick write on the desktop KEY, kde or gnome
#                (quickWriteRoute). Prints "extra" or "anthropic" and " locked"
#                when the .jsonc says it, "" when nobody chose, or "unknown (<why>)".
#   holdkeys     the user's own Quick write keys (customShortcuts.holdKeys). One line
#                per key: "<mode>|<key>|<class>|<locked>|<off>", the class as in the
#                helper's caps.holdKeys.classes ("" = no key the app knows); off = the
#                mode is Off in Anthropic's menu (claude_desktop_config.json).
#   dictate      "on" or "off": "Dictate anywhere" in claude_desktop_config.json.
_diag_setting() {
    local ud="$2"
    if ! command -v python3 >/dev/null 2>&1; then
        echo 'unknown (python3 is needed to read claude-desktop-extra.json)'
        return 0
    fi
    python3 - "$ud/claude-desktop-extra.jsonc" "$ud/claude-desktop-extra.json" "$1" "${3:-}" 2>/dev/null <<'PY' \
        || echo 'unknown (the settings files could not be read)'
import json, os, re, sys

MODE, DESK = sys.argv[3], sys.argv[4]
KEY = {"escape": "computerUseEscapeAbort", "route": "quickWriteRoute", "holdkeys": "customShortcuts", "dictate": "preferences"}[MODE]


# js/extra_settings_main.js __cdbEx_strip: comments and trailing commas out,
# string literals untouched.
def strip(s):
    out, i, n, in_str = [], 0, len(s), False
    while i < n:
        c = s[i]
        if in_str:
            out.append(c)
            if c == "\\" and i + 1 < n:
                out.append(s[i + 1])
                i += 1
            elif c == '"':
                in_str = False
            i += 1
            continue
        if c == '"':
            in_str = True
            out.append(c)
            i += 1
            continue
        if s.startswith("//", i):
            while i < n and s[i] != "\n":
                i += 1
            continue
        if s.startswith("/*", i):
            j = s.find("*/", i + 2)
            i = n if j < 0 else j + 2
            continue
        if c == ",":
            j = i + 1
            while j < n:
                if s[j] in " \t\r\n":
                    j += 1
                elif s.startswith("//", j):
                    while j < n and s[j] != "\n":
                        j += 1
                elif s.startswith("/*", j):
                    k = s.find("*/", j + 2)
                    j = n if k < 0 else k + 2
                else:
                    break
            if j < n and s[j] in "}]":
                i += 1
                continue
        out.append(c)
        i += 1
    return "".join(out)


def read(path):
    if not os.path.exists(path):
        return "absent", None
    try:
        with open(path, encoding="utf-8") as fh:
            raw = fh.read()
    except OSError as e:
        return "unreadable", e.strerror or str(e)
    try:
        data = json.loads(strip(raw) or "{}")
    except ValueError:
        return "bad", None
    return "ok", (data.get(KEY) if isinstance(data, dict) else None)


def route(st, val):
    v = val.get(DESK) if st == "ok" and isinstance(val, dict) else None
    return v if v in ("extra", "anthropic") else ""


# js/custom_shortcuts_main.js parseHoldKey(), as far as the class goes ("" = refused).
FN = r"f([1-9]|1[0-9]|2[0-4])"
CTRL, ALT, SUPER = {"ctrl", "control", "commandorcontrol", "cmdorctrl"}, {"alt", "option"}, {"super", "meta", "command", "cmd"}
NAMED = set("space tab backspace delete del insert ins enter return up arrowup down arrowdown left arrowleft right arrowright "
            "home end pageup pagedown plus minus equal comma period slash backslash semicolon quote backquote bracketleft "
            "bracketright numdec numadd numsub nummult numdiv".split())


def key_class(text):
    if len(text) > 80:
        return ""
    text = text[:-1] + "Plus" if text.endswith("++") else text
    mods, rest = [], []
    for tok in filter(None, (p.strip().lower() for p in text.split("+"))):
        flat = re.sub(r"(\w)[-_ ](?=\w)", r"\1", tok, flags=re.A)
        m = re.fullmatch(r"(left|right)(ctrl|control|shift|alt|option)", flat)
        if m:
            mods.append((m.group(1), {"control": "ctrl", "option": "alt"}.get(m.group(2), m.group(2))))
        else:
            rest.append(flat if flat in ("pause", "scrolllock", "insert", "menu") else tok)
    if not rest:
        if len(mods) == 1:
            return mods[0][0] + "-modifier"
        return "modifier-pair" if len(mods) == 2 and mods[0][1] != mods[1][1] else ""
    if len(rest) == 1 and not mods:
        m = re.fullmatch(FN, rest[0])
        if m:
            return "function-high" if int(m.group(1)) > 12 else "function"
        return "function" if rest[0] in ("pause", "scrolllock", "insert", "menu") else ""
    # A combination: one key, with Ctrl, Alt or Super unless it is a function key.
    keys = [t for t in rest if t not in CTRL | ALT | SUPER | {"shift"}]
    if len(keys) != 1 or rest[-1] in SUPER:
        return ""
    fn = bool(re.fullmatch(FN, keys[0]))
    if not (fn or keys[0] in NAMED or re.fullmatch(r"[a-z0-9]|num[0-9]|[-=,./\\;'`\[\]]", keys[0])):
        return ""
    strong = any(k in ("ctrl", "alt") for _, k in mods) or any(t in CTRL | ALT | SUPER for t in rest)
    return "chord" if fn or strong else ""


def hold_keys(val):
    keys = val.get("holdKeys") if isinstance(val, dict) else None
    return keys if isinstance(keys, dict) else {}


jsonc, js = sys.argv[1], sys.argv[2]
st, val = read(jsonc)
if MODE == "holdkeys":
    mine, saved = hold_keys(val), hold_keys(read(js)[1])
    KEY = "preferences"
    menus = read(os.path.join(os.path.dirname(js), "claude_desktop_config.json"))[1]
    for role, name in (("dictate", "Dictate"), ("talk", "Speak"), ("card", "Type")):
        off = isinstance(menus, dict) and menus.get("sableOtter%sHold" % role.capitalize()) == "off"
        lock = val is False or role in mine
        key = "" if val is False else mine[role] if role in mine else saved.get(role)
        if isinstance(key, str) and key.strip():
            shown = re.sub(r"[^\x20-\x7e]|\|", "?", key.strip())[:80]
            print("|".join((name, shown, key_class(key.strip()), "locked" if lock else "", "off" if off else "")))
elif MODE == "dictate":
    st2, val2 = read(os.path.join(os.path.dirname(js), "claude_desktop_config.json"))
    print("on" if st2 == "ok" and isinstance(val2, dict) and val2.get("sableOtterEnabled") is True else "off")
elif MODE == "route":
    st2, val2 = read(js)
    if route(st, val):
        print(route(st, val) + " locked")
    elif "unreadable" in (st, st2):
        print("unknown (the settings files cannot be read)")
    else:
        print(route(st2, val2))
elif st == "unreadable":
    print("unknown (claude-desktop-extra.jsonc cannot be read: %s)" % val)
elif st == "ok" and isinstance(val, bool):
    print(("on" if val else "off") + " (set in claude-desktop-extra.jsonc, the switch is locked)")
else:
    st2, val2 = read(js)
    if st2 == "unreadable":
        print("unknown (claude-desktop-extra.json cannot be read: %s)" % val2)
    elif st2 == "ok" and val2 is True:
        print("on")
    else:
        print("off (the default)" if not (st2 == "ok" and val2 is False) else "off")
PY
}

# --diagnose: how a bridge filters screenshots, from its doctor JSON ($1) only.
# wlroots-bridge: top-level screenshot_mask / _mode / _protocol / _gaps (a mask
# without a mode is the older whole-screen kind); x11-bridge: capabilities.
# screenshot_mask / screenshot_mask_ignore. No such key: the bridge does not filter.
_diag_screenshot_filter() {
    local doc="$1" mask mode proto gaps ign how re
    # Only the bridges that filter themselves carry the key (x11-bridge,
    # wlroots-bridge); KDE filters through upstream's own handling and GNOME
    # shows the whole screen, said elsewhere in this report.
    [[ "$doc" == *'"screenshot_mask"'* ]] || return 0
    mask="$(_bridge_json_field "$doc" screenshot_mask || true)"
    if [[ "$mask" != true ]]; then
        echo '  screenshot filter: none (this bridge does not filter)'
        return 0
    fi
    mode="$(_bridge_json_field "$doc" screenshot_mask_mode || true)"
    proto="$(_bridge_json_field "$doc" screenshot_mask_protocol || true)"
    if [[ "$mode" == toplevel ]]; then
        how='per window'
        [[ -n "$proto" && "$proto" != null ]] && how+=" ($proto)"
    else
        how='whole screen, only approved windows kept'
    fi
    re='"screenshot_mask_gaps"[[:space:]]*:[[:space:]]*\[([^]]*)\]'
    if [[ "$doc" =~ $re ]]; then
        gaps="${BASH_REMATCH[1]//\"/}"
        gaps="${gaps//[[:space:]]/}"
        gaps="${gaps//,/, }"
        [[ -n "$gaps" ]] && how+="; cannot cover: $gaps"
    fi
    ign="$(_bridge_json_field "$doc" screenshot_mask_ignore || true)"
    [[ "$ign" == true ]] && how+='; can ignore Claude'"'"'s own overlay windows'
    echo "  screenshot filter: $how"
}

# --diagnose: the `abortWatch` doctor object of a bridge as tab-separated
# fields: has available mechanism reason consumes stale skipped. has=0: the
# bridge has no such key (older bridge). Needs python3; without it only
# available / reason are read (the plain-text path below).
_diag_escape_doctor() {
    if command -v python3 >/dev/null 2>&1; then
        python3 -c '
import json, sys
try:
    d = json.loads(sys.stdin.read() or "{}")
except ValueError:
    d = {}
a = d.get("abortWatch") if isinstance(d, dict) else None
if not isinstance(a, dict):
    print("0"); sys.exit(0)
def s(v):
    if v is None: return "null"
    if isinstance(v, bool): return "true" if v else "false"
    return str(v).replace("\t", " ").replace("\n", " ")
sk = a.get("skippedKeyboards")
sk = ", ".join(str(k) for k in sk) if isinstance(sk, list) else ""
print("\t".join(["1", s(a.get("available")), s(a.get("mechanism")), s(a.get("reason")), s(a.get("consumes")), s(a.get("stale")), sk]))
' 2>/dev/null || echo 0
        return 0
    fi
    local doc aw av re
    doc="$(cat)"
    [[ "$doc" == *'"abortWatch"'* ]] || { echo 0; return 0; }
    aw="${doc#*\"abortWatch\"}"
    av="$(_bridge_json_field "$aw" available || true)"
    re="$(_bridge_json_field "$aw" reason || true)"
    printf '1\t%s\tnull\t%s\tnull\tnull\t\n' "${av:-null}" "${re:-null}"
}

# --diagnose: "Escape stops Computer Use" - the switch for this profile and
# the stop-key watcher the app would start on this session (the same choice
# as js/cu_esc_watch.js select(): the HOST session, not the input bridge), with
# that bridge's doctor facts in plain words. Read-only: the settings files and
# one `doctor` call, which never binds anything. $1 = the userData dir.
_diag_escape() {
    local ud="$1" sw st desk wl='' name='' why bin env_var info has av mech reason cons stale skipped
    sw="$(_diag_setting escape "$ud")"
    echo "Escape stops Computer Use (community switch) = $sw  [$ud]"
    st="$(printf %s "${XDG_SESSION_TYPE:-}" | tr '[:upper:]' '[:lower:]')"
    desk="$(printf %s "${XDG_CURRENT_DESKTOP:-}" | tr '[:upper:]' '[:lower:]')"
    case "$st" in
        wayland) wl=1 ;;
        x11)     wl='' ;;
        *)       [[ -n "${WAYLAND_DISPLAY:-}" ]] && wl=1 ;;
    esac
    if [[ -z "$wl" ]]; then
        if [[ -n "${DISPLAY:-}" ]]; then name=x11-bridge; why='X11 session'; else why='no X display'; fi
    elif [[ -n "${NIRI_SOCKET:-}" ]]; then why='niri has no runtime key binding API'
    elif [[ -n "${SWAYSOCK:-}" ]]; then name=wlroots-bridge; why='sway'
    elif [[ -n "${HYPRLAND_INSTANCE_SIGNATURE:-}" ]]; then name=wlroots-bridge; why='Hyprland'
    elif [[ "$desk" == *kde* ]]; then name=kwin-portal-bridge; why='KDE Plasma Wayland'
    elif [[ "$desk" == *gnome* ]]; then why='GNOME Wayland has no global stop key for Claude'
    else why="no global stop key on this Wayland compositor${desk:+ ($desk)}"
    fi
    if [[ -z "$name" ]]; then
        echo "  stop-key watcher = none on this session ($why): Escape in Claude's own window, Stop sharing and Stop remain"
        [[ "$sw" == on* ]] && _diag_problems+=("Escape stops Computer Use is on, but this session has no stop-key watcher ($why): use Escape in Claude's window, Stop sharing or Stop")
        return 0
    fi
    env_var="$(_cu_bridge_env "$name")"
    bin="$(_cu_bridge_path "$name" "$env_var")"
    echo "  stop-key watcher = $name abort-watch ($why)${bin:+, $bin}"
    if [[ -z "$bin" || ! -x "$bin" ]]; then
        echo "  unavailable: $name is missing"
        [[ "$sw" == on* ]] && _diag_problems+=("Escape stops Computer Use is on, but $name is missing: no stop key on this session - reinstall the package")
        return 0
    fi
    if [[ "$(_diag_bridge_runs "$bin" "$env_var")" != ok* ]]; then
        echo "  unavailable: $name cannot run (see the bridge run check above)"
        [[ "$sw" == on* ]] && _diag_problems+=("Escape stops Computer Use is on, but $name cannot run: no stop key on this session")
        return 0
    fi
    info="$(_cu_bridge_doctor "$bin" | _diag_escape_doctor)"
    IFS=$'\t' read -r has av mech reason cons stale skipped <<<"$info"
    if [[ "$has" != 1 ]]; then
        echo "  unavailable: this $name has no stop-key support (older bridge: no abortWatch in its doctor)"
        [[ "$sw" == on* ]] && _diag_problems+=("Escape stops Computer Use is on, but $name at $bin has no stop-key support (older bridge)")
        return 0
    fi
    if [[ "$av" == true ]]; then
        echo "  available${mech:+ (mechanism ${mech/#null/unknown})}"
    else
        [[ -n "$reason" && "$reason" != null ]] || reason='no reason given'
        echo "  unavailable: $reason"
        [[ "$sw" == on* ]] && _diag_problems+=("Escape stops Computer Use is on, but $name cannot watch Escape here: $reason")
    fi
    case "$cons" in
        true)  echo '  Escape and applications: Escape is taken from applications while Claude is working' ;;
        false) echo '  Escape and applications: Escape still reaches applications' ;;
        *)     echo '  Escape and applications: unknown' ;;
    esac
    [[ -n "$skipped" ]] && echo "  keyboards not watched: $skipped"
    if [[ "$stale" == true ]]; then
        echo "  leftover binding: a stop-key binding from an earlier run is still active - clear it with: $bin abort-watch </dev/null"
        _diag_problems+=("$name left a stop-key binding from an earlier run, so Escape may be taken from applications with nothing running: clear it with $bin abort-watch </dev/null")
    fi
    return 0
}

# --diagnose: the app's choice of wlroots-bridge on a Wayland session that names
# no wlroots compositor (issue #400), for the userData dir $1, the doctor output
# $2 and its exit status $3. The settings are read as js/cu_mode_preamble.js
# reads them (a key in the .jsonc wins; a .jsonc that does not parse but names
# the key turns the probe off / counts as a background display), and the checks
# are its __cdbCuWlrootsVerdict. Prints "<background display 0|1> <setting 0|1>
# <ok, or the first failed check>". Read-only.
_diag_wlroots_probe() {
    python3 -I - "$1/claude-desktop-extra.jsonc" "$1/claude-desktop-extra.json" "$2" "$3" 2>/dev/null <<'PY'
import json, re, sys

jsonc, js, doc, rc = sys.argv[1:5]


# The app's JSON.parse refuses NaN and Infinity; python's json takes them.
def parse(text):
    def refuse(name):
        raise ValueError(name)

    return json.loads(text, parse_constant=refuse)


# The object, None (absent or unusable), or the text of a file that does not parse.
def read(path):
    try:
        with open(path, encoding="utf-8", errors="replace") as fh:
            raw = fh.read()
    except OSError:
        return None
    try:
        text = re.sub(r'("(?:[^"\\]|\\.)*")|//[^\n]*|/\*[\s\S]*?\*/', lambda m: m.group(1) or "", raw)
        text = re.sub(r'("(?:[^"\\]|\\.)*")|,(\s*[}\]])', lambda m: m.group(1) or m.group(2), text)
        data = parse(text) if text.strip() else {}
    except ValueError:
        return raw
    return data if isinstance(data, dict) else raw


# (value, named in a .jsonc that does not parse)
def setting(key):
    own = read(jsonc)
    if isinstance(own, str) and key in own:
        return None, True
    if not (isinstance(own, dict) and key in own):
        own = read(js)
    return (own.get(key) if isinstance(own, dict) else None), False


def verdict():
    if rc in ("124", "137"):
        return "doctor did not answer within 6 s"
    if rc != "0":
        return "doctor failed (exit %s)" % rc
    try:
        data = parse(doc)
    except ValueError:
        data = None
    if not isinstance(data, dict):
        return "doctor printed no JSON object"
    if type(data.get("contract")) not in (int, float) or data["contract"] != 1:
        return "contract is not 1"
    if data.get("backend_reachable") is not True:
        return "the bridge cannot reach the compositor (backend_reachable is not true)"
    if data.get("session_match") is not True:
        return "the compositor lacks a protocol the bridge needs (session_match is not true)"
    found = data.get("globals")
    if not isinstance(found, dict) or type(found.get("foreign_toplevel_wlr")) not in (int, float):
        return "the compositor has no wlr foreign-toplevel management (globals.foreign_toplevel_wlr is not a number)"
    return "ok"


display, broken = setting("computerUseBackgroundDisplay")
target = broken or (isinstance(display, dict) and display.get("enabled") is True)
print(int(target), int(setting("computerUseWlrootsProbe")[0] is True), verdict())
PY
}

# --diagnose: the contract view of every bridge - doctor's required keys, then
# `screens` when the bridge says it serves this session. Bridges below
# contract 1 get the checks this launcher made before the contract.
_diag_bridges() {
    local name bin doc contract k v line session_match reachable err supported any_session=''
    local state_base="${XDG_STATE_HOME:-$HOME/.local/state}" run_base="${XDG_RUNTIME_DIR:-/tmp}"
    local desk wl=''
    desk="$(printf %s "${XDG_CURRENT_DESKTOP:-}" | tr '[:upper:]' '[:lower:]')"
    [[ "${XDG_SESSION_TYPE:-}" == 'wayland' || -n "${WAYLAND_DISPLAY:-}" ]] && wl=1
    while IFS=$'\t' read -r name bin; do
        [[ -n "$name" ]] || continue
        echo "[$name] $bin"
        if [[ "$(_diag_bridge_runs "$bin" "$(_cu_bridge_env "$name")")" != ok* ]]; then
            echo '  skipped: the bridge cannot run (see "runs" above)'
            continue
        fi
        # The bridge choice above may have asked wlroots-bridge already.
        if [[ "$name" == wlroots-bridge && -n "${_diag_wlr_doc+x}" ]]; then
            doc="$_diag_wlr_doc"
        else
            doc="$(_cu_bridge_doctor "$bin")"
        fi
        contract="$(_cu_bridge_contract "$doc")"
        if (( contract >= 1 )); then
            line=''
            for k in contract backend session_match backend_reachable backend_error \
                     session_supported restore_token_present restore_token_path \
                     daemon_running session_socket; do
                v="$(_bridge_json_field "$doc" "$k")" || v='(missing)'
                line+=" $k=$v"
            done
            echo "  doctor:$line"
            _diag_screenshot_filter "$doc"
            # Optional key: the user clicked "Stop sharing" in the desktop's
            # screen-sharing indicator; the bridge refuses input and capture
            # until the next session-start.
            if [[ "$(_bridge_json_field "$doc" stopped_by_user || true)" == true ]]; then
                echo '  stopped_by_user: screen sharing was stopped by the user; the next Computer Use task starts it again'
            fi
            session_match="$(_bridge_json_field "$doc" session_match || true)"
            reachable="$(_bridge_json_field "$doc" backend_reachable || true)"
            supported="$(_bridge_json_field "$doc" session_supported || true)"
            [[ "$supported" == true ]] && any_session=1
            if [[ "$session_match" == true && "$reachable" != true ]]; then
                # `screens` against an unreachable backend proves nothing and,
                # on a portal bridge, is the one path that could fall back to a
                # portal session: report the bridge's reason instead.
                err="$(_bridge_json_field "$doc" backend_error || true)"
                echo "  screens skipped: backend unreachable (${err:-no reason given})"
                _diag_problems+=("$name serves this session but its backend is unreachable: ${err:-no reason given}")
            elif [[ "$session_match" == true ]]; then
                _diag_bridge_screens "$name" "$bin"
            fi
            continue
        fi
        echo '  doctor: contract 0 (older bridge without the CLI contract)'
        # Advertise the reset only where it can work: --help answers 0 only
        # when the bridge has the subcommand (and runs nothing).
        local can_forget=''
        timeout -k 1 3 "$bin" forget-session --help >/dev/null 2>&1 </dev/null && can_forget=1
        case "$name" in
            gnome-portal-bridge)
                [[ -n "$can_forget" ]] && any_session=1
                if [[ "$doc" =~ \"restore_token_present\"[[:space:]]*:[[:space:]]*true ]] \
                    || [[ -z "$doc" && -f "$state_base/$name/restore-token.json" ]]; then
                    echo '  remembered choice = yes'
                else
                    echo '  remembered choice = no'
                fi
                if [[ "$doc" =~ \"daemon_running\"[[:space:]]*:[[:space:]]*true ]]; then
                    echo '  session daemon = running'
                else
                    echo '  session daemon = not running'
                fi
                # Pre-contract behaviour: `screens` on GNOME Wayland (issue #232).
                [[ -n "$wl" && "$desk" == *gnome* ]] && _diag_bridge_screens "$name" "$bin"
                ;;
            kwin-portal-bridge)
                [[ -n "$can_forget" ]] && any_session=1
                if [[ -f "$state_base/$name/restore-token.json" ]]; then
                    echo '  remembered choice = yes'
                else
                    echo '  remembered choice = no'
                fi
                if [[ -S "$run_base/$name/session.sock" ]]; then
                    echo '  session daemon = socket present'
                else
                    echo '  session daemon = not running'
                fi
                ;;
        esac
    done < <(_cu_bridges)
    if [[ -n "$any_session" ]]; then
        echo '(claude-desktop --reset-screen-sharing forgets the remembered screen-sharing choice; the next Computer Use task asks again)'
    fi
}

# Device identity key (cloud Cowork / Dispatch Computer Use). The app's native
# code keeps the key in the TPM through /dev/tpmrm0 only; without read+write on
# it the device connects keyless and cloud sessions get no computer tools.
# `[[ -r && -w ]]` is access(2), so an ACL from the uaccess rule counts.
# Sets _diag_tpm = ok | denied | absent.
_diag_tpm_state() {
    local dev="$1" key="${2:-}" om
    _diag_tpm=''
    if [[ ! -e "$dev" ]]; then
        _diag_tpm=absent
        echo 'device key (TPM) = absent (no TPM 2.0 resource manager)'
    elif [[ -r "$dev" && -w "$dev" ]]; then
        _diag_tpm=ok
        case "$key" in
            owner)    echo "device key (TPM) = NOT USABLE ($dev rw, but the TPM has an owner password)" ;;
            unusable) echo "device key (TPM) = NOT USABLE ($dev rw, but Claude could not use it)" ;;
            unknown)  echo "device key (TPM) = unknown ($dev rw, but main.log no longer reaches back to Claude's start)" ;;
            *)        echo "device key (TPM) = ok ($dev rw)" ;;
        esac
    else
        _diag_tpm=denied
        om="$(stat -c '%U:%G %a' -- "$dev" 2>/dev/null || true)"
        if [[ "$om" =~ ^([^ ]+)\ ([0-7]+)$ ]]; then
            om="${BASH_REMATCH[1]} $(printf '%04d' "${BASH_REMATCH[2]}")"
        else
            om='owner unknown'
        fi
        echo "device key (TPM) = NOT ACCESSIBLE ($om)"
    fi
}

# Is <raw link target> one of OUR rule paths? Exactly cdb-tpm-access's
# known_src() (and __cdbEx_cusKnownRule in js/extra_settings_main.js): the
# deb/rpm/pacman path, or /nix/store/<32 nix-base32>-<name>/lib/claude-desktop/
# resources/linux-udev/<rule>. Nothing else - not this run's resources dir (an
# AppImage mount or build tree goes away, and whoever recreates the path then
# writes a rule udevd runs as root). The three are pinned to one case list,
# scripts/tests/fixtures/tpm-rule-paths.tsv.
_cdb_tpm_rule_ours() {
    local t="$1" name=70-claude-desktop-extra-tpm.rules rest seg hash nm LC_ALL=C
    [[ "$t" == "/usr/lib/claude-desktop/resources/linux-udev/$name" ]] && return 0
    [[ "$t" == /nix/store/* ]] || return 1
    rest="${t#/nix/store/}"
    seg="${rest%%/*}"
    [[ "$rest" == "$seg/lib/claude-desktop/resources/linux-udev/$name" ]] || return 1
    hash="${seg%%-*}"
    nm="${seg#*-}"
    [[ "$hash" != "$seg" && ${#hash} -eq 32 && -n "$nm" ]] || return 1
    [[ "$hash" =~ ^[0123456789abcdfghijklmnpqrsvwxyz]+$ && "$nm" =~ ^[A-Za-z0-9+._?=-]+$ ]]
}

# The opt-in rule's link in udev's admin dir (cdb-tpm-access enable|disable).
# <link>. Sets _diag_tpm_link = ours | stale | file | masked | unsafe | none.
# Any other symlink there is "unsafe": udevd reads whatever it points at as
# root, and the helper and the panel leave it alone, so only an admin removes it.
_diag_tpm_rule() {
    local link="$1" t
    _diag_tpm_link=''
    if [[ -L "$link" ]]; then
        t="$(readlink -- "$link" 2>/dev/null || true)"
        if _cdb_tpm_rule_ours "$t"; then
            if [[ -e "$link" ]]; then
                _diag_tpm_link=ours
                echo "TPM access rule = enabled (link -> $t)"
            else
                _diag_tpm_link=stale
                echo "TPM access rule = stale link (-> $t, missing)"
            fi
        elif [[ "$t" == /dev/null ]]; then
            _diag_tpm_link=masked
            echo 'TPM access rule = masked (link -> /dev/null)'
        else
            _diag_tpm_link=unsafe
            echo "TPM access rule = unsafe link (-> $t, not an installed claude-desktop-extra rule - remove it)"
        fi
    elif [[ -e "$link" ]]; then
        _diag_tpm_link='file'
        echo 'TPM access rule = enabled (file, not managed by claude-desktop-extra)'
    else
        _diag_tpm_link=none
        echo 'TPM access rule = not enabled'
    fi
}

# Last remote-tools device connect in <main.log>: keyed = the TPM key signed it.
# The regex is the one js/extra_settings_main.js uses; both harnesses read
# scripts/tests/fixtures/main-log-device.txt, so an upstream wording change
# breaks both together. Sets _diag_connect = keyed | keyless | none | '' and
# _diag_connect_reason.
_diag_last_connect() {
    local log="$1" line ts re='connect frame sent: device_id (keyed|keyless|none)( \((.*)\))?$'
    _diag_connect=''
    _diag_connect_reason=''
    if [[ -f "$log" && -r "$log" ]]; then
        # The app drops a first line that is cut, so does this.
        line="$(tail -c 524288 -- "$log" 2>/dev/null \
            | if (( $(stat -c %s -- "$log" 2>/dev/null || echo 0) > 524288 )); then tail -n +2; else cat; fi \
            | grep -a 'connect frame sent: device_id ' | tail -n 1 || true)"
        line="${line%$'\r'}"
    else
        line=''
    fi
    if [[ -z "$line" || ! "$line" =~ $re ]]; then
        echo 'last remote-device connect = not seen'
        return 0
    fi
    _diag_connect="${BASH_REMATCH[1]}"
    _diag_connect_reason="${BASH_REMATCH[3]}"
    ts='time unknown'
    [[ "$line" =~ ^([0-9]{4}-[0-9]{2}-[0-9]{2}\ [0-9]{2}:[0-9]{2}:[0-9]{2}) ]] && ts="${BASH_REMATCH[1]}"
    case "$_diag_connect" in
        keyless) echo "last remote-device connect = keyless${_diag_connect_reason:+ ($_diag_connect_reason)} ($ts)" ;;
        *)       echo "last remote-device connect = $_diag_connect ($ts)" ;;
    esac
}

# Start of the Claude that writes <main.log> now, in seconds since 1970, or nothing:
# its userData holds a SingletonLock ("hostname-PID"). A log that ends before that
# process started is not its log (the lock is a leftover, the PID somebody else's).
_diag_log_owner_start() {
    local log="$1" lock="${1%/logs/*}/SingletonLock" pid stat boot hz last
    local -a f
    [[ -L "$lock" ]] || return 0
    pid="$(readlink "$lock" 2>/dev/null)"; pid="${pid##*-}"
    [[ "$pid" =~ ^[0-9]+$ ]] && stat="$(cat "/proc/$pid/stat" 2>/dev/null)" || return 0
    # The name in brackets may hold anything; starttime is field 22, state field 3.
    read -r -a f <<< "${stat##*) }"
    boot="$(sed -n 's/^btime //p' /proc/stat 2>/dev/null)"
    hz="$(getconf CLK_TCK 2>/dev/null)" || hz=100
    [[ "${f[19]:-}" =~ ^[0-9]+$ && "$boot" =~ ^[0-9]+$ && "$hz" =~ ^[1-9][0-9]*$ ]] || return 0
    boot=$(( boot + f[19] / hz ))
    last="$(tail -c 65536 -- "$log" 2>/dev/null | grep -aoE '^[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}' | tail -n 1 || true)"
    [[ -n "$last" ]] && last="$(date -d "$last" +%s 2>/dev/null)" || return 0
    if (( last >= boot - 2 )); then echo "$boot"; fi
}

# Can the app use the TPM it can open? From its own lines in <main.log>, the
# last run only, all of it: "[device-registry] hardware key read failed (no_tpm)
# ..." is written once. The same decision as __cdbEx_cusKeyState in
# js/extra_settings_main.js (both harnesses read
# scripts/tests/fixtures/device-key-log.tsv). While Claude runs the run is
# delimited as there, by the time its process started; else by its lines. The log
# is rotated at 10 MiB (main.log -> main1.log -> ... -> main4.log): a run that
# begins in an older file is read from there. Sets _diag_tpm_key = owner (it has an
# owner password: TPM_RC 0x9a2 on CreatePrimary) | unusable | unknown (nothing about
# it, and the start of the run is gone) | ''.
_diag_key_state() {
    local log="$1" line said key frame begun n up from='' till='' first re_f re_o='TPM2_CreatePrimary failed: TPM_RC 0[xX]0*9[aA]2([^0-9a-zA-Z_]|$)'
    local re_t='^[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}' LC_ALL=C
    local -a files was_key was_frame was_begun
    re_f='\[device-registry\] hardware key read (failed \(([a-z_]+)\)(.*)|works again)'
    _diag_tpm_key=''
    [[ -f "$log" && -r "$log" ]] || return 0
    up="$(_diag_log_owner_start "$log")"
    if [[ -n "$up" ]]; then
        from="$(date -d "@$((up - 2))" '+%Y-%m-%d %H:%M:%S')"
        till="$(date -d "@$((up + 58))" '+%Y-%m-%d %H:%M:%S')"
    fi
    files=("$log")
    for n in 1 2 3 4 5; do
        key='' frame='' begun='' was_key=() was_frame=() was_begun=()
        if [[ -n "$from" ]]; then
            first="$(grep -aoE -m1 "$re_t" -- "${files[0]}" 2>/dev/null || true)"
            if [[ -n "$first" && "$first" < "$from" ]]; then begun=1; fi
        fi
        while IFS= read -r line; do
            line="${line%$'\r'}"
            if [[ -n "$from" ]]; then
                [[ "$line" =~ $re_t && ! "$line" < "$from" ]] || continue
                case "$line" in
                    *'Starting app {'*)
                        if [[ "${line:0:19}" < "$till" ]]; then begun=1; fi
                        continue ;;
                    *'Quit requested before '*) continue ;;
                esac
            fi
            case "$line" in
                *'Starting app {'*)
                    was_key+=("$key") was_frame+=("$frame") was_begun+=("$begun")
                    key='' frame='' begun=1 ;;
                # That was a second start while the app runs (a click on its icon, a
                # claude:// link): it quits, and the run goes on. Two can overlap.
                *"Quit requested before 'ready'; not creating the main window"*)
                    (( ${#was_begun[@]} > 0 )) || continue
                    begun="${was_begun[-1]}"
                    [[ "$frame" == keyed ]] || key="${key:-${was_key[-1]}}"
                    frame="${frame:-${was_frame[-1]}}"
                    unset 'was_key[-1]' 'was_frame[-1]' 'was_begun[-1]' ;;
                *'connect frame sent: device_id keyless (row_pk_enclave)'*) frame=enclave ;;
                *'connect frame sent: device_id keyed'*) key='' frame=keyed ;;
                *'connect frame sent: device_id '*) frame=other ;;
                *)
                    if [[ "$line" =~ $re_f ]]; then
                        key="${BASH_REMATCH[2]:-again}"
                        said="${BASH_REMATCH[3]}"
                        # No access when it tried, which says nothing about now.
                        if [[ "$key" != no_tpm || "$said" =~ \(os\ error\ [0-9]+\) ]]; then
                            key=other
                        elif [[ "$said" =~ $re_o ]]; then
                            key=owner
                        fi
                    fi ;;
            esac
        done < <(cat -- "${files[@]}" 2>/dev/null \
            | grep -aE "Starting app \{|\[device-registry\] hardware key read (failed|works again)|connect frame sent: device_id |Quit requested before 'ready'; not creating" || true)
        [[ -z "$begun" && "$n" -lt 5 && -r "${log%.log}$n.log" ]] || break
        files=("${log%.log}$n.log" "${files[@]}")
    done
    case "$key" in
        owner)  _diag_tpm_key=owner ;;
        no_tpm) _diag_tpm_key=unusable ;;
        '')
            if [[ "$frame" == enclave ]]; then _diag_tpm_key=unusable
            elif [[ -z "$begun" && "$frame" != keyed ]]; then _diag_tpm_key=unknown
            fi ;;
    esac
}

# The three device-key lines of --- Cloud Cowork device key --- and their Problems.
# <tpm device> <rule link> <resources dir> <main.log>
_diag_device_key() {
    local dev="$1" link="$2" res="$3" log="$4" helper fix
    helper="$res/linux-udev/cdb-tpm-access"
    _diag_key_state "$log"
    _diag_tpm_state "$dev" "$_diag_tpm_key"
    _diag_tpm_rule "$link"
    _diag_last_connect "$log"
    fix="sudo $helper enable"
    if [[ -e /etc/NIXOS ]]; then
        fix='programs.claude-desktop-extra.tpmAccess.enable = true; in the NixOS configuration'
    elif [[ -n "${CLAUDE_APPIMAGE_PATH:-}" ]]; then
        # The image's helper refuses (its rule is not root-owned and the mount
        # goes away): copy the rule instead.
        fix="sudo install -m 0644 $res/linux-udev/70-claude-desktop-extra-tpm.rules $link && sudo udevadm control --reload && sudo udevadm trigger --action=change --subsystem-match=tpmrm"
    fi
    if [[ "$_diag_tpm" == denied ]]; then
        _diag_problems+=("cloud Cowork and Dispatch get no Computer Use: the device key needs $dev - Settings -> Extra -> Cowork (Linux) -> Set up, or $fix; without logind: sudo usermod -aG tss \$USER and log in again")
    elif [[ "$_diag_tpm" == ok && "$_diag_tpm_key" == owner ]]; then
        _diag_problems+=("The TPM has an owner password, so Claude cannot create its device key: remove it (sudo tpm2_changeauth -c owner -p OLD_PASSWORD; ask whoever set it, other programs may use it), then restart Claude. It can stay if a suitable storage key is stored in the TPM at 0x81000001")
    elif [[ "$_diag_tpm" == ok && "$_diag_tpm_key" == unusable ]]; then
        _diag_problems+=("Claude can open the TPM but could not use it: restart Claude. If it stays, a possible cause is an owner password on the TPM (to remove it: sudo tpm2_changeauth -c owner -p OLD_PASSWORD, then restart Claude); otherwise attach this report to an issue")
    elif [[ "$_diag_tpm" == ok && "$_diag_connect" == keyless ]]; then
        case "$_diag_connect_reason" in
            row_pk_no_row)
                _diag_problems+=("device registered keyless (row_pk_no_row) although $dev is accessible: open the Cowork tab in Claude so claude.ai registers this computer's TPM key; if it stays keyless after a restart, attach this report to an issue") ;;
            row_pk_directory)
                _diag_problems+=("device registered keyless (row_pk_directory) although $dev is accessible: the device-directory lookup failed (network or TLS error in main.log); check the connection and restart Claude") ;;
            *)
                _diag_problems+=("device registered keyless${_diag_connect_reason:+ ($_diag_connect_reason)} although $dev is accessible: restart Claude; if it stays keyless, attach this report to an issue") ;;
        esac
    fi
    if [[ "$_diag_tpm_link" == stale ]]; then
        _diag_problems+=("TPM access rule link points at a removed install: sudo $helper enable")
    elif [[ "$_diag_tpm_link" == unsafe ]]; then
        _diag_problems+=("TPM access rule link points outside an installed claude-desktop-extra rule (udev reads it as root), remove it: sudo rm -f $link && sudo udevadm control --reload")
    fi
}

# --diagnose, Quick write (issue #394). Mirrors js/quick_write_wayland.js: the
# same session test, the same desktop choice and bridge path. On Wayland the
# bridge answers itself from a PASSIVE start (`quick-write`, never `activate`):
# one JSON line, nothing on the desktop changes, and it ends when stdin closes.

# Is sway served in this release? Empty refuses it. The same switch as
# SWAY in js/quick_write_wayland.js.
_diag_qw_sway=1
# The same for niri, NIRI in js/quick_write_wayland.js.
_diag_qw_niri=1

# Which compositor without a desktop of KDE's or GNOME's this session has, or nothing:
# compositor() in js/quick_write_wayland.js, the same order. One whose socket belongs to
# this very WAYLAND_DISPLAY comes first (a nested one inherits the other's variables).
_diag_qw_compositor() {
    local disp="${WAYLAND_DISPLAY:-}" f n
    disp="${disp##*/}"
    if [[ -n "$disp" ]]; then
        f="${UMBRIEL_SOCKET:-}"
        if [[ -n "$f" && "${f##*/}" == "umbriel-$disp.sock" && -e "$f" ]]; then echo Umbriel; return 0; fi
        f="${NIRI_SOCKET:-}"; n="${f##*/}"
        if [[ -n "$f" && "$n" == "niri.$disp."*.sock && -e "$f" ]]; then
            n="${n#"niri.$disp."}"
            if [[ "${n%.sock}" =~ ^[0-9]+$ ]]; then echo niri; return 0; fi
        fi
        f="${WAYFIRE_SOCKET:-}"
        if [[ -n "$f" && "${f##*/}" == "wayfire-$disp-.socket" && -e "$f" ]]; then echo Wayfire; return 0; fi
    fi
    if [[ -n "${SWAYSOCK:-}" ]]; then echo sway
    elif [[ -n "${HYPRLAND_INSTANCE_SIGNATURE:-}" ]]; then echo Hyprland
    elif [[ -n "${NIRI_SOCKET:-}" ]]; then echo niri
    elif [[ -n "${WAYFIRE_SOCKET:-}${WAYFIRE_CONFIG_FILE:-}" ]] \
        || [[ ":$(printf %s "${XDG_CURRENT_DESKTOP:-}" | tr '[:upper:]' '[:lower:]'):" == *:wayfire:* ]]; then echo Wayfire
    fi
}

# The strings of the JSON array "$2" (the first one) in "$1", one per line.
_diag_qw_strings() {
    local rest="$1" re="\"$2\":\\[(.*)" s
    local item='^[[:space:]]*,?[[:space:]]*"(([^"\\]|\\.)*)"(.*)'
    [[ "$rest" =~ $re ]] || return 0
    rest="${BASH_REMATCH[1]}"
    while [[ "$rest" =~ $item ]]; do
        s="${BASH_REMATCH[1]}"; rest="${BASH_REMATCH[3]}"
        s="${s//\\\"/\"}"; printf '%s\n' "${s//\\\\/\\}"
    done
}

# The first line a passive `quick-write` child prints, or nothing when it says
# none within 3 s. stdin stays open until that line is there: closed earlier,
# the bridge ends without answering. The child must get a live --own-pid.
_diag_qw_hello() (
    line=''
    # `cat` keeps the coprocess alive until its stdin closes, so bash cannot
    # drop the pipes of a bridge that answered and exited at once.
    coproc QW { timeout -k 1 3 "$@" 2>/dev/null; cat >/dev/null; }
    IFS= read -r -t 3 line <&"${QW[0]}" || true
    exec {QW[1]}>&-
    printf '%s\n' "$line"
)

# GNOME Shell's version as Anthropic's own code asks for it, else from the installed
# program, else from our helper, as the app does. "none" when there is no answer, or nothing when no tool
# here can ask.
_diag_gnome_version() {
    local out=''
    if command -v gdbus >/dev/null 2>&1; then
        out="$(timeout -k 1 2 gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell \
            --method org.freedesktop.DBus.Properties.Get org.gnome.Shell ShellVersion 2>/dev/null </dev/null || true)"
    elif command -v busctl >/dev/null 2>&1; then
        out="$(timeout -k 1 2 busctl --user get-property org.gnome.Shell /org/gnome/Shell org.gnome.Shell ShellVersion 2>/dev/null </dev/null || true)"
    elif ! command -v gnome-shell >/dev/null 2>&1; then
        return 0
    fi
    if [[ "$out" =~ [\'\"]([0-9][0-9A-Za-z.~-]*)[\'\"] ]]; then echo "${BASH_REMATCH[1]}"; return 0; fi
    out="$(timeout -k 1 2 gnome-shell --version 2>/dev/null </dev/null || true)"
    if [[ "$out" =~ GNOME\ Shell\ ([0-9][0-9A-Za-z.~-]*) ]]; then echo "${BASH_REMATCH[1]}"; return 0; fi
    out="$(_cu_bridge_path gnome-portal-bridge GNOME_PORTAL_BRIDGE_BIN)"
    [[ -n "$out" && -x "$out" ]] && out="$(timeout -k 1 2 "$out" doctor 2>/dev/null </dev/null || true)"
    if [[ "$out" =~ \"gnome_shell_version\":[[:space:]]*\"([0-9][0-9A-Za-z.~-]*)\" ]]; then echo "${BASH_REMATCH[1]}"; else echo none; fi
}

# The user's own hold keys from the settings ($1 = the userData dir), next to what the
# helper offers ("classes" in its first line, $2). Whether the desktop took them is
# only known in the app: the last refusal is read from its log.
_diag_qw_hold_keys() {
    local role key cls lock off out='' got classes='' re='"classes":\{([^}]*)\}'
    [[ "$2" =~ $re ]] && classes="${BASH_REMATCH[1]}"
    [[ -n "$1" ]] || return 0
    got="$(_diag_setting holdkeys "$1")"
    if [[ "$got" == unknown* ]]; then echo "own hold keys = $got"; return 0; fi
    while IFS='|' read -r role key cls lock off; do
        [[ -n "$role" ]] || continue
        out+="${out:+, }$role $key"
        if [[ -z "$cls" ]]; then out+=' (not a key that can be held, the default counts)'
        elif [[ "$classes" != *"\"$cls\":"* ]]; then out+=' (not possible here, the default counts)'; fi
        if [[ -n "$lock" ]]; then out+=' (set in claude-desktop-extra.jsonc)'; fi
        if [[ -n "$off" ]]; then out+=' (this mode is off in Settings -> Desktop app -> Quick write)'; fi
    done <<<"$got"
    # A helper of before cannot take any: nothing to say then.
    [[ -n "$out$classes" ]] || return 0
    echo "own hold keys (Settings -> Extra -> Custom Shortcuts) = ${out:-none}"
    got="$(grep -a '\[quick-write\] keys talk=' "$1/logs/claude-patches.log" 2>/dev/null | tail -1 || true)"
    [[ -n "${HOME:-}" && "$HOME" != / ]] && got="${got//"$HOME"/\~}"
    got="${got//[[:cntrl:]]/ }"
    if [[ "$got" == *', could not check '* ]]; then echo "the last time the app set the keys, the desktop's own shortcuts could not be checked: one of them may have a Quick write key"; fi
    if [[ "$got" == *', refused '* ]]; then echo "refused the last time the app set the keys: ${got#*, refused }"; fi
}

# The own hold keys that count here: "Dictate F8, Type F9" or nothing. As plan() in the
# adapter: a class the helper offers, for a mode that is not Off. Arguments as above.
_diag_qw_own_keys() {
    local role key cls lock off out='' classes='' re='"classes":\{([^}]*)\}'
    [[ -n "$1" && "$2" =~ $re ]] || return 0
    classes="${BASH_REMATCH[1]}"
    while IFS='|' read -r role key cls lock off; do
        if [[ -n "$cls" && -z "$off" && "$classes" == *"\"$cls\":"* ]]; then out+="${out:+, }$role $key"; fi
    done <<<"$(_diag_setting holdkeys "$1")"
    printf '%s\n' "$out"
}

# Quick write records through upstream's audio module, which opens the PulseAudio
# client library at run time (not linked: ldd does not see it) and needs a
# PulseAudio sound service. A Nix package's module looks in the store folders it
# carries as RUNPATH, every other format where the system's loader looks. The
# RUNPATH is taken from the file's text (no tool to read it is sure to be there),
# so a store folder that the file names elsewhere would be searched too.
_diag_qw_store=/nix/store
_diag_qw_tool_dirs=/usr/bin:/bin:/usr/sbin:/sbin
_diag_qw_pulse_etc=/etc/pulse
_diag_qw_system_sockets=/run/pulse/native:/var/run/pulse/native
_diag_qw_lib_dirs=/usr/lib:/usr/lib64:/lib:/lib64:/usr/lib/x86_64-linux-gnu:/usr/lib/aarch64-linux-gnu

# The first of the folders "$@" that holds the library for this CPU (Fedora's
# /usr/lib can hold a 32 bit copy). Status 1 if none does.
_diag_qw_mic_in() {
    local d f
    for d in "$@"; do
        [[ "$d" == /* ]] || continue
        f="$d/libpulse-simple.so.0"
        if [[ -e "$f" ]] && ! _diag_elf_foreign "$f"; then echo "$f"; return 0; fi
    done
    return 1
}

# Sets _diag_qw_lib = found | missing | unknown, _diag_qw_lib_at (the path, where
# it was looked for, or why it was not) and _diag_qw_nix (1 = a Nix package).
_diag_qw_mic_library() {
    local bin="$ELECTRON_BIN" node ldc out line f arch='' why='' rc=0
    local -a dirs=() more=()
    _diag_qw_lib=unknown; _diag_qw_lib_at='no Electron binary'; _diag_qw_nix=''
    [[ -n "$bin" ]] || return 0
    [[ "$bin" != "$HOME/.local/lib/claude-desktop/"* ]] || bin="$(_canonical_electron_bin || echo "$bin")"
    node="${bin%/*}/resources/app.asar.unpacked/node_modules/@ant/claude-native/claude-native-binding.node"
    if [[ "$(readlink -f "$bin" 2>/dev/null || true)" == "$_diag_qw_store"/* \
          || "$(readlink -f "$node" 2>/dev/null || true)" == "$_diag_qw_store"/* ]]; then _diag_qw_nix=1; fi
    IFS=':;' read -r -a dirs <<<"${LD_LIBRARY_PATH:-}"
    if f="$(_diag_qw_mic_in "${dirs[@]}")"; then _diag_qw_lib=found; _diag_qw_lib_at="$f"; return 0; fi
    if [[ -n "$_diag_qw_nix" ]]; then
        if [[ ! -r "$node" ]]; then why="no readable audio module at $node"
        elif ! command -v grep >/dev/null 2>&1; then why='no grep'
        else
            # The RUNPATH is one string of store folders in the file, of one or more.
            out="$(LC_ALL=C grep -aoE "$_diag_qw_store/[^[:space:][:cntrl:]]+/lib(:$_diag_qw_store/[^[:space:][:cntrl:]]+/lib)*" "$node" 2>/dev/null || true)"
            dirs=()
            while IFS= read -r line; do
                IFS=: read -r -a more <<<"$line"
                dirs+=("${more[@]}")
            done <<<"$out"
            [[ -n "$out" ]] || why='no store folder found in the audio module'
        fi
        if f="$(_diag_qw_mic_in "${dirs[@]}")"; then _diag_qw_lib=found; _diag_qw_lib_at="$f"
        elif [[ -n "$why" ]]; then _diag_qw_lib_at="$why"
        else _diag_qw_lib=missing; _diag_qw_lib_at="not in the audio module's store folders"; fi
        return 0
    fi
    # ldconfig -p lists every architecture's copy: take this CPU's.
    case "$(uname -m)" in x86_64) arch=',x86-64' ;; aarch64) arch=',AArch64' ;; esac
    # why = the reason ldconfig gave no answer; only an answer can say "missing".
    ldc="$(_diag_which_in ldconfig "$_diag_qw_tool_dirs:${PATH:-}" || true)"
    if [[ -z "$ldc" ]]; then why='ldconfig not found'
    else
        out="$(timeout -k 1 5 "$ldc" -p 2>/dev/null </dev/null)" || rc=$?
        if [[ "$rc" == 124 || "$rc" == 137 ]]; then why='ldconfig did not answer within 5 s'
        elif [[ "$rc" != 0 ]]; then why="ldconfig failed, exit $rc"
        elif [[ -z "$out" ]]; then why='ldconfig printed nothing'
        else
            while IFS= read -r line; do
                [[ "$line" == *[[:space:]]'libpulse-simple.so.0 ('*"$arch"*' => '* ]] || continue
                f="${line##* => }"
                if [[ -e "$f" ]]; then _diag_qw_lib=found; _diag_qw_lib_at="$f"; return 0; fi
            done <<<"$out"
        fi
    fi
    IFS=: read -r -a dirs <<<"$_diag_qw_lib_dirs"
    if f="$(_diag_qw_mic_in "${dirs[@]}")"; then _diag_qw_lib=found; _diag_qw_lib_at="$f"; return 0; fi
    if [[ -n "$why" ]]; then _diag_qw_lib_at="$why, and not in the library folders"
    else _diag_qw_lib=missing; _diag_qw_lib_at='neither known to ldconfig nor in the library folders'; fi
}

# Is Quick write ("Dictate anywhere") turned on in the profile whose userData is
# $1? The rule of __cdbEx_qwDictating in js/extra_settings_main.js: true only when
# preferences.sableOtterEnabled is exactly true. Upstream saves it whatever the
# session type or who provides Quick write. CLAUDE_USER_DATA_DIR is not looked at:
# the packaged app ignores it. Without python3 the text is searched for the key:
# that can say on for a file the app would not read so, never for a key inside a
# string.
_diag_qw_dictating() {
    local ud="${1:-}" f raw re='"sableOtterEnabled"[[:space:]]*:[[:space:]]*true'
    [[ -n "$ud" ]] || return 1
    case "$(_diag_setting dictate "$ud")" in on) return 0 ;; off) return 1 ;; esac
    f="$ud/claude_desktop_config.json"
    [[ -f "$f" && -r "$f" ]] || return 1
    raw="$(<"$f")"
    [[ "$raw" =~ $re ]]
}

# The client.conf files libpulse reads, one per line, in the order they apply, as
# pa_open_config_file does it (pulse-client.conf(5) says otherwise): the file
# PULSE_CLIENTCONFIG names and no other; else $PULSE_CONFIG_PATH/client.conf, or
# without that variable ~/.pulse/client.conf, then ~/.config/pulse/client.conf
# (XDG_CONFIG_HOME is not asked); the system's file only if that one is not there.
# Then the *.conf of the .d folder of the file opened, and of no other.
_diag_qw_pulse_files() {
    local main f
    if [[ -n "${PULSE_CLIENTCONFIG+set}" ]]; then main="$PULSE_CLIENTCONFIG"
    else
        if [[ -n "${PULSE_CONFIG_PATH+set}" ]]; then main="$PULSE_CONFIG_PATH/client.conf"
        else
            main="${HOME:-}/.pulse/client.conf"
            [[ -r "$main" ]] || main="${HOME:-}/.config/pulse/client.conf"
        fi
        [[ -e "$main" ]] || main="$_diag_qw_pulse_etc/client.conf"
    fi
    # A file that cannot be read ends the search: no other one is taken.
    [[ -f "$main" && -r "$main" ]] || return 0
    printf '%s\n' "$main"
    for f in "$main".d/*.conf; do
        if [[ -f "$f" && -r "$f" ]]; then printf '%s\n' "$f"; fi
    done
}

# The file among those that names a default-server. Status 1 if none does.
_diag_qw_pulse_conf() {
    local f line re='^[[:space:]]*default-server[[:space:]]*=[[:space:]]*[^[:space:]#;]'
    while IFS= read -r f; do
        while IFS= read -r line || [[ -n "$line" ]]; do
            if [[ "$line" =~ $re ]]; then echo "$f"; return 0; fi
        done <"$f"
    done < <(_diag_qw_pulse_files)
    return 1
}

# Could libpulse start a daemon itself? It needs the pulseaudio program, and
# autospawn not switched off. Status 1 then: no. Else prints "on" (a file says so)
# or "unset": the default is how that libpulse was built (off on Ubuntu and RHEL).
# Booleans as pa_parse_boolean (a y... or n... word through the locale). A value it
# cannot read changes nothing and ends that file, as in libpulse.
_diag_qw_pulse_autospawn() {
    local f line value state=unset re='^[[:space:]]*autospawn[[:space:]]*=([^#;]*)'
    _diag_which_in pulseaudio "$_diag_qw_tool_dirs:${PATH:-}" >/dev/null || return 1
    while IFS= read -r f; do
        while IFS= read -r line || [[ -n "$line" ]]; do
            [[ "$line" =~ $re ]] || continue
            value="${BASH_REMATCH[1]}"
            value="${value#"${value%%[![:space:]]*}"}"; value="${value%"${value##*[![:space:]]}"}"
            case "${value,,}" in
                1|on|t|true|y*) state=on ;;
                0|off|f|false|n*) state=off ;;
                *) break ;;
            esac
        done <"$f"
    done < <(_diag_qw_pulse_files)
    [[ "$state" != off ]] || return 1
    echo "$state"
}

# The microphone line, on every route: the same audio module records for all. $1 =
# the userData dir: what is missing is a problem too when Quick write is on there.
# Passive: the sound service's socket is looked at, never connected to. A server
# announced only in the X11 root window property (PULSE_SERVER there) would take
# an X query: not looked at, so such a setup can read as NOT FOUND.
_diag_qw_mic() {
    local lib sound sock='' fix out native='' conf='' socket='' demand='' f
    local -a sockets=()
    if [[ -n "${PULSE_RUNTIME_PATH:-}" ]]; then native="$PULSE_RUNTIME_PATH/native"
    elif [[ -n "${XDG_RUNTIME_DIR:-}" ]]; then native="$XDG_RUNTIME_DIR/pulse/native"; fi
    # libpulse tries the system-wide daemon's socket after the user's.
    IFS=: read -r -a sockets <<<"$_diag_qw_system_sockets"
    for f in "$native" "${sockets[@]}"; do
        if [[ -n "$f" && -S "$f" ]]; then socket="$f"; break; fi
    done
    _diag_qw_mic_library
    case "$_diag_qw_lib" in
        found)   lib="libpulse-simple.so.0 found at $_diag_qw_lib_at" ;;
        missing) lib="libpulse-simple.so.0 NOT FOUND ($_diag_qw_lib_at)" ;;
        *)       lib="libpulse-simple.so.0 not checked ($_diag_qw_lib_at)" ;;
    esac
    if [[ -n "${PULSE_SERVER:-}" ]]; then sound='sound service not checked (PULSE_SERVER is set)'
    # With a default-server libpulse goes there only, whatever sockets exist here.
    elif conf="$(_diag_qw_pulse_conf)"; then sound="sound service not checked (default-server is set in $conf)"
    elif [[ -n "$socket" ]]; then sound="sound service socket $socket"
    elif [[ -z "$native" ]]; then sound='sound service not checked (XDG_RUNTIME_DIR is unset)'
    elif demand="$(_diag_qw_pulse_autospawn)"; then
        if [[ "$demand" == on ]]; then sound='sound service not checked (no socket, PulseAudio is set to start on demand)'
        else sound='sound service not checked (no socket; a pulseaudio program is installed, and the PulseAudio library'"'"'s build decides whether it starts on demand)'; fi
    else
        sock="$native"
        sound="sound service NOT FOUND (no socket at $sock)"
    fi
    out="Quick write microphone = $lib; $sound"
    local on=''
    if _diag_qw_dictating "${1:-}"; then on=1
    elif [[ "$_diag_qw_lib" == missing || -n "$sock" ]]; then out+=' (no problem listed: Quick write is not turned on in this profile)'
    fi
    if [[ -n "${HOME:-}" && "$HOME" != / ]]; then out="${out//"$HOME"/\~}"; fi
    echo "$out"
    [[ -n "$on" ]] || return 0
    if [[ "$_diag_qw_lib" == missing ]]; then
        fix='install the PulseAudio client library (package libpulse on Arch, libpulse0 on Debian/Ubuntu, pulseaudio-libs on Fedora/RHEL)'
        [[ -z "$_diag_qw_nix" ]] || fix="the package's audio module should carry it: update to the current package, and if this line stays, report it with this output"
        _diag_problems+=("Quick write: libpulse-simple.so.0 was not found, so the microphone is unavailable - $fix")
    fi
    if [[ -n "$sock" ]]; then
        if [[ -n "${HOME:-}" && "$HOME" != / ]]; then sock="${sock//"$HOME"/\~}"; fi
        _diag_problems+=("Quick write: no PulseAudio sound service (no socket at $sock), so the microphone is unavailable - start pipewire-pulse or PulseAudio (NixOS: services.pipewire.pulse.enable)")
    fi
}

# $1 = the userData dir, for the user's choice. Who provides Quick write is decided
# as in the adapter: helper() (is there one of ours that runs), canAnthropic() and
# route().
_diag_quick_write() {
    echo '--- Quick write ---'
    if ! _diag_app_is_wayland; then
        echo "X11 session: upstream's own Quick write is used, this package adds nothing to it."
        return 0
    fi
    local ud="${1:-}" comp desk name='' label why='' bin env_var run kv='' x11 line reason keys own='' s nl
    local key='' gv='' theirs='' ours='' def='' gone='' pref='' how='' now lock='' whose need='' miss=''
    desk="$(printf %s "${XDG_CURRENT_DESKTOP:-}" | tr '[:upper:]' '[:lower:]')"
    label="${XDG_CURRENT_DESKTOP:-this Wayland desktop}"
    comp="$(_diag_qw_compositor)"
    whose="Anthropic's own version is used here when Anthropic has switched it on for your account, or you did behind the Extra mark in Settings -> Desktop app."
    # The desktop as Anthropic's code names it, and whether its version runs there
    # (on KDE the portals have the last word, when it starts).
    if [[ ":$desk:" == *:kde:* ]]; then key=kde
    elif [[ ":$desk:" == *:gnome:* ]]; then key=gnome
    elif [[ -z "$desk" && -n "${KDE_FULL_SESSION:-}" ]]; then key=kde; fi
    case "$key" in
        kde) theirs=1; def=extra ;;
        gnome)
            def=anthropic
            # Another compositor that calls itself GNOME has no GNOME Shell to ask.
            [[ -n "$comp" ]] && gv=other || gv="$(_diag_gnome_version)"
            [[ -z "$gv" || "${gv%%.*}" == @(none|46|47|48|49|50) ]] && theirs=1
            # Never said: ours where it runs, as in the app (standard()).
            [[ "$gv" == none ]] && def=extra ;;
    esac
    # Our helper, in the adapter's order: KWin 6.6+, then the compositors by their
    # sockets, then the desktop name.
    if [[ "$desk" == *kde* ]]; then
        kv="$(timeout -k 1 2 kwin_wayland --version 2>/dev/null </dev/null | grep -oE '[0-9]+\.[0-9]+' | head -1 || true)"
    fi
    local kde_new=''
    if [[ -n "$kv" ]] && (( ${kv%%.*} > 6 || (${kv%%.*} == 6 && ${kv#*.} >= 6) )); then kde_new=1; fi
    if [[ -n "$kde_new" ]]; then
        name=kwin-portal-bridge; label="KDE Plasma $kv"
    elif [[ "$comp" == sway ]]; then
        label=sway
        if [[ -n "$_diag_qw_sway" ]]; then name=wlroots-bridge
        else why='Quick write is not available on sway yet: a fault in sway can end the session when its configuration is reloaded while a Quick write key is held'; fi
    elif [[ "$comp" == niri && -z "$_diag_qw_niri" ]]; then
        label=niri; why='Quick write on niri is not switched on in this build yet'
    elif [[ -n "$comp" ]]; then
        name=wlroots-bridge; label="$comp"
    elif [[ "$desk" == *kde* ]]; then
        label="KDE Plasma ${kv:-(version unknown)}"
        why='it needs KDE Plasma 6.6 or newer'
    elif [[ "$desk" == *gnome* ]]; then
        name=gnome-portal-bridge; label=GNOME
        case "$gv" in none|'') ;; *)
            label="GNOME $gv"
            if (( 10#${gv%%[!0-9]*} < 48 )); then name=''; why='it needs GNOME 48 or newer'; fi ;;
        esac
    else
        why='this package has no Quick write backend for this desktop'
        # A compositor this package serves, which only its variable tells: compositor()
        # does not see it without. For the text only, nothing is served by the name.
        case "$(printf %s ":$desk:" | sed 's/[[:space:]]*:[[:space:]]*/:/g')" in
            *:sway:*)     miss=SWAYSOCK ;;
            *:hyprland:*) miss=HYPRLAND_INSTANCE_SIGNATURE ;;
            *:niri:*)     miss=NIRI_SOCKET ;;
        esac
        [[ -z "$miss" ]] || why="$miss is not set in this environment, so this desktop is not recognized; start Claude Desktop from inside the session"
    fi
    if [[ -n "$name" ]]; then
        env_var="$(_cu_bridge_env "$name")"
        bin="$(_cu_bridge_path "$name" "$env_var")"
        run=''
        [[ -n "$bin" && -x "$bin" ]] && run="$(_diag_bridge_runs "$bin" "$env_var")"
        if [[ -z "$run" ]]; then
            why="$name not found"
            [[ "${CDB_QUICK_WRITE_WAYLAND:-}" == '0' ]] || _diag_problems+=("Quick write: $name not found - reinstall the package")
        elif [[ "$run" != ok* ]]; then
            why="$name cannot run (${run#FAIL })"
            [[ "${CDB_QUICK_WRITE_WAYLAND:-}" == '0' ]] || _diag_problems+=("Quick write: $name cannot run")
        else
            ours=1
        fi
    fi
    # Who provides it. A stored choice counts only where both could.
    if [[ -n "$ours" && -n "$theirs" ]]; then
        [[ -n "$ud" ]] && pref="$(_diag_setting route "$ud" "$key")"
        case "$pref" in
            'extra locked'|'anthropic locked') lock='file'; how='set in claude-desktop-extra.jsonc, the choice is locked' ;;
            extra|anthropic) how='chosen in Settings -> Desktop app -> Quick write' ;;
            unknown*) how="the default, your own choice is $pref"; pref='' ;;
            *) how='the default, nobody chose' ;;
        esac
        now="${pref%% *}"; now="${now:-$def}"
    elif [[ -n "$ours" ]]; then now=extra
    elif [[ -n "$theirs" ]]; then now=anthropic
    else now=none; fi
    # GNOME's version is not known: only a helper that can serve counts, as in the app
    # (helperKnows()).
    if [[ "$gv" == none && "$now" == extra && "${CDB_QUICK_WRITE_WAYLAND:-}" != '0' ]]; then
        line="$(_diag_qw_hello "$bin" quick-write --own-pid "$$" --hud-title 'Claude Quick write' --app-id "$DESKTOP_ID" || true)"
        if [[ "$(_bridge_json_field "$line" ev || true)" != ready ]]; then
            ours=''; now=anthropic; lock=''
            why="$(_bridge_json_field "$line" reason || true)"; why="${why:-$name did not answer}"
        fi
    fi
    if [[ "${CDB_QUICK_WRITE_WAYLAND:-}" == '0' ]]; then
        lock='env'; how='set by CDB_QUICK_WRITE_WAYLAND=0, the choice is locked'
        if [[ -n "$theirs" ]]; then now=anthropic; else now=none; fi
    fi
    if [[ "$now" == extra ]]; then echo "desktop = $label, served by $name"; else echo "desktop = $label"; fi
    case "$now" in
        extra) echo "provider = Claude Desktop Extra" ;;
        anthropic) echo "provider = Anthropic" ;;
        *) echo "provider = nobody" ;;
    esac
    if [[ -n "$ours" && -n "$theirs" ]]; then echo "choice = Claude Desktop Extra or Anthropic: $how"
    else echo 'choice = none, at most one version runs here'; fi
    if [[ "$lock" == env ]]; then
        echo "switched off by CDB_QUICK_WRITE_WAYLAND=0: this package adds no Quick write here."
    else
        echo 'kill switch CDB_QUICK_WRITE_WAYLAND = not set to 0'
        if [[ "$now" == none ]]; then echo "not available: $why"
        elif [[ "$now" == anthropic && -n "$why" ]]; then echo "this package's version is not available: $why"; fi
    fi
    if [[ "$key" == gnome && -z "$theirs" && "$now" != extra ]]; then
        echo "Anthropic's own version needs GNOME Shell 46 to 50."
    fi
    if [[ "$now" == anthropic ]]; then
        echo "$whose"
        [[ "$key" == gnome ]] && echo 'It installs a GNOME Shell extension (dictation+local@claude.com) and needs one new login.'
        [[ "$key" == gnome && ( -z "$gv" || "$gv" == none ) ]] && echo 'GNOME Shell version unknown: it needs 46 to 50.'
    fi
    [[ "$now" == extra ]] || return 0
    local -a args=(quick-write --own-pid "$$" --hud-title 'Claude Quick write' --app-id "$DESKTOP_ID")
    if [[ "$name" == kwin-portal-bridge ]]; then
        x11="$(_cu_bridge_path x11-bridge X11_BRIDGE_BIN)"
        [[ -n "$x11" && -x "$x11" ]] && args+=(--x11-bridge "$x11")
    fi
    line="$(_diag_qw_hello "$bin" "${args[@]}" || true)"
    [[ -n "${HOME:-}" && "$HOME" != / ]] && line="${line//"$HOME"/\~}"
    line="${line//[[:cntrl:]]/ }"
    if [[ -z "$line" ]]; then
        echo "not available: $name gave no answer within 3 s (too old for Quick write, or hanging)"
        _diag_problems+=("Quick write: $name did not answer")
        return 0
    fi
    case "$(_bridge_json_field "$line" ev || true)" in
        unavailable)
            reason="$(_bridge_json_field "$line" reason || true)"
            # GNOME's helper runs once per app id: the open app has it already.
            if [[ "$reason" == *'already runs in another Claude'* ]] \
                && pgrep -u "$(id -u)" -f -- "$name quick-write .*--app-id $DESKTOP_ID( |\$)" >/dev/null 2>&1; then
                echo 'available: running in the open Claude right now (close Claude for the details here)'
                return 0
            fi
            gone=1
            echo "not available: ${reason:-(no reason given)}" ;;
        ready)
            keys="$(_bridge_json_field "$line" keys || echo '(missing)')"
            # What Quick write cannot start without (the adapter's NEEDS).
            reason=''
            # niri without the include line: no key of any kind can be held.
            [[ "$keys" == none && "$line" == *'"niri-include"'* ]] && need=1
            # KDE that passes no keys on: a function key of the user's own can be held, and
            # the helper says so once the app has set it (tryOwn()).
            [[ "$keys" == none && "$name" != gnome-portal-bridge && -z "$need" ]] && own="$(_diag_qw_own_keys "$ud" "$line")"
            if [[ "$(_bridge_json_field "$line" proto || true)" != 1 ]]; then
                reason="$name speaks another protocol version"
            elif [[ -n "$need" ]]; then
                reason='a line is missing in your niri configuration, the open setup step below shows it'
            elif [[ "$keys" == none && "$name" == gnome-portal-bridge && "$line" == *'"gnome-bind-keys"'* ]]; then
                # notAdded() in the adapter.
                if [[ "$line" == *'"Add the Quick write keys'* ]]; then reason="the keys were not added in GNOME's window"
                else reason='GNOME gave Quick write no keys'; fi
                reason+='. Run in the Extra panel of Settings -> Desktop app -> Quick write asks GNOME again'
            elif [[ "$keys" != modifier && "$keys" != chord && -z "$own" ]]; then
                reason='this desktop cannot report a held key'
                [[ "$line" =~ \"classes\":\{[^}]*\"function\": ]] \
                    && reason+=' the way it is set up. A function key set in Settings -> Extra -> Custom Shortcuts works'
                command -v python3 >/dev/null 2>&1 || reason+=' (one may be set: python3 is needed to read it)'
            elif [[ "$(_bridge_json_field "$line" window || true)" != true ]]; then
                reason='this desktop does not tell which window is active'
            elif [[ "$(_bridge_json_field "$line" clipboard || true)" != true ]]; then
                reason='this desktop gives no clipboard access to a background program'
            elif [[ "$(_bridge_json_field "$line" hud || true)" != @(managed|host) ]]; then
                reason='the Quick write window would take the keyboard away from the app you are typing in'
            # The listening bar is an X11 window there.
            elif [[ "$(_bridge_json_field "$line" hud || true)" == host && -z "${DISPLAY:-}" ]]; then
                reason='Quick write on GNOME needs XWayland, which is not there'
                _diag_problems+=('Quick write: XWayland is not there (DISPLAY is not set). Install XWayland (package xwayland, xorg-xwayland or xorg-x11-server-Xwayland) and log in again.')
            fi
            if [[ -n "$reason" ]]; then echo "not available: $reason"
            elif [[ -n "$own" ]]; then echo "available with your own key: $own. The other keys cannot be held on this desktop the way it is set up"
            else echo 'available'; fi
            echo "hold keys (caps.keys) = $keys$([[ "$keys" == chord ]] && echo " (set in the desktop's own shortcut dialog, not in Claude's menus)")$([[ -n "$own" ]] && echo ' (until the app has set your own key)')"
            if [[ "$(_bridge_json_field "$line" hud || true)" == host ]]; then
                echo "listening bar (caps.hud) = host (an X11 window of its own process, DISPLAY = ${DISPLAY:-(unset)})"
            fi ;;
        *)
            echo "not available: $name gave an unreadable answer: ${line:0:200}"
            _diag_problems+=("Quick write: $name gave an unreadable answer")
            return 0 ;;
    esac
    # Setup steps only the user can do, and limits, as the bridge words them.
    # GNOME's helper does not know that the app gives a card the keyboard (known()).
    _diag_qw_hold_keys "$ud" "$line"
    nl="$(_diag_qw_strings "$line" notes | grep -v '^Click the buttons on a card' || true)"
    s="$line"
    local re='"text":"(([^"\\]|\\.)*)"(.*)' cmd='"command":"(([^"\\]|\\.)*)"' first=1 t pre
    while [[ "$s" =~ $re ]]; do
        # The command of this step stands before or after its text.
        pre="${s%"${BASH_REMATCH[0]}"}"
        t="${BASH_REMATCH[1]}"; s="${BASH_REMATCH[3]}"
        [[ -n "$first" ]] && echo 'open setup steps (commands: Settings -> Desktop app -> Quick write, behind the "Extra" mark):'
        first=''; t="${t//\\\"/\"}"; echo "  - ${t//\\\\/\\}"
        # Nothing runs before this one is done, so the command stands here as well.
        if [[ -n "$gone" ]] && [[ "$pre" =~ ${cmd}[^{}]*$ || "$s" =~ ^,$cmd ]]; then
            t="${BASH_REMATCH[1]//\\\"/\"}"; echo "    ${t//\\\\/\\}"
        fi
    done
    if [[ -n "$nl" ]]; then
        echo 'limits on this desktop:'
        printf '%s\n' "$nl" | sed 's/^/  - /'
    fi
}

_diagnose() {
    local -a _diag_problems=()
    echo '=== claude-desktop --diagnose ==='
    echo
    echo '--- Session ---'
    # _normalize_session_type has already run: this is the value the app gets.
    # The raw one is what the session exported, before the launcher fixed it.
    echo "XDG_SESSION_TYPE = ${XDG_SESSION_TYPE:-(unset)} (as passed to the app; raw from the session: ${_cdb_raw_session_type:-(unset)})"
    echo "XDG_CURRENT_DESKTOP = ${XDG_CURRENT_DESKTOP:-(unset)}"
    # XDG_SESSION_DESKTOP is DM-dependent (SDDM/GDM may set plasma / an absolute
    # path / nothing) and is NOT what our CU DE-detection keys off — we use
    # XDG_CURRENT_DESKTOP. Surfaced here so a mismatch between the two is visible
    # when triaging KDE-Wayland routing reports (issue #194).
    echo "XDG_SESSION_DESKTOP = ${XDG_SESSION_DESKTOP:-(unset)}"
    # The mode is resolved from env/flag OR the extra config before the launch
    # flow reaches here, so ${_titlebar_source} / ${_no_controls_source} name
    # where it actually came from.
    # The saved switches are read by the APP, from its own userData dir; they are
    # reported here so a triage log shows what is stored next to what is forced.
    # No single filename here: the two files are merged PER KEY, so naming one
    # would misreport where a value came from. List what was read instead.
    local _files=''
    [[ -n "${_cdb_extra_jsonc:-}" ]] && _files="claude-desktop-extra.jsonc"
    [[ -n "${_cdb_extra_json:-}" ]] && _files="${_files:+$_files + }claude-desktop-extra.json"
    echo "Extra config read = ${_files:-(none present)} in $config_dir"
    echo "Saved nativeTitlebar = $([[ -n "${_saved_native:-}" ]] && echo true || echo false)"
    echo "Saved noWindowControls = $([[ -n "${_saved_no_controls:-}" ]] && echo true || echo false)"
    if [[ "${CLAUDE_NATIVE_TITLEBAR:-}" == '1' ]]; then
        echo "Titlebar = native (${_titlebar_source:-CLAUDE_NATIVE_TITLEBAR=1})"
    elif [[ "${CLAUDE_NO_WINDOW_CONTROLS:-}" == '1' ]]; then
        echo "Titlebar = frameless, no window controls (${_no_controls_source:-CLAUDE_NO_WINDOW_CONTROLS=1})"
    elif [[ -n "${CLAUDE_NATIVE_TITLEBAR:-}" || -n "${CLAUDE_NO_WINDOW_CONTROLS:-}" ]]; then
        # Set but not to "1" - an explicit off, which the app honours as an
        # override in its own right, so it is not "no override set".
        echo "Titlebar = forced OFF by CLAUDE_NATIVE_TITLEBAR='${CLAUDE_NATIVE_TITLEBAR:-}' CLAUDE_NO_WINDOW_CONTROLS='${CLAUDE_NO_WINDOW_CONTROLS:-}' (overrides any saved switch)"
    elif [[ -n "${_saved_native:-}" || -n "${_saved_no_controls:-}" ]]; then
        # No override, but a switch IS stored - say so rather than reporting
        # "integrated", which is what the launcher sees and not what will open.
        echo "Titlebar = decided by the app from the saved switch above (no override set)"
    else
        echo "Titlebar = integrated (default)"
    fi
    echo "WAYLAND_DISPLAY = ${WAYLAND_DISPLAY:-(unset)}"
    echo "DISPLAY = ${DISPLAY:-(unset)}"
    echo
    echo '--- Binaries ---'
    echo "ELECTRON_BIN = $ELECTRON_BIN"
    # Don't run the binary — it IS the Claude app and launching it spawns
    # a new instance. Read the bundled version file instead.
    if [[ -n ${_electron_real:-} ]]; then
        local _vfile="$(dirname "$_electron_real")/version"
        if [[ -r $_vfile ]]; then
            echo "electron version file = $(<"$_vfile")"
        else
            echo "electron version file = (missing at $_vfile; parsed major=$electron_major)"
        fi
    fi
    _diag_shared_libs /usr/bin:/bin:/usr/sbin:/sbin
    echo "systemd-run = $(command -v systemd-run || echo '(missing)')"
    if [[ -n "${XDG_RUNTIME_DIR:-}" && -S "${XDG_RUNTIME_DIR}/systemd/private" ]]; then
        echo "systemd user socket = ${XDG_RUNTIME_DIR}/systemd/private (present)"
    else
        echo "systemd user socket = (missing or unreachable; scope wrap will be skipped)"
    fi
    echo "gsettings = $(command -v gsettings || echo '(missing)')"
    echo "gdbus = $(command -v gdbus || echo '(missing)')"
    echo
    echo '--- Fonts (fontconfig, as the app sees it) ---'
    # claude.ai text is web fonts, but the Quick Entry window, code in
    # transcripts and every fallback glyph need a system font through
    # fontconfig. A session whose fontconfig finds nothing shows an empty Quick
    # Entry bar that drops typing and collapsed code spans (#281, #282). The
    # usual cause is a FONTCONFIG_* variable from a shell profile or toolchain
    # that points nowhere; the launcher drops such a value for the app.
    local _fc_v _fc_sans _fc_mono _fc_n
    for _fc_v in FONTCONFIG_FILE FONTCONFIG_PATH FONTCONFIG_SYSROOT; do
        if [[ -z "${!_fc_v:-}" ]]; then
            echo "$_fc_v = (unset)"
        elif _fontconfig_var_usable "$_fc_v"; then
            echo "$_fc_v = ${!_fc_v}"
        else
            echo "$_fc_v = ${!_fc_v} (MISSING)"
            _diag_problems+=("$_fc_v points to a missing path: fontconfig finds no fonts, Quick Entry shows an empty bar and code in transcripts collapses - the launcher drops it for the app; remove it from the shell profile or environment.d that sets it")
        fi
    done
    if command -v fc-match &>/dev/null; then
        _fc_sans="$(fc-match sans-serif 2>/dev/null || true)"
        _fc_mono="$(fc-match monospace 2>/dev/null || true)"
        _fc_n="$(fc-list 2>/dev/null | wc -l || true)"
        echo "fc-match sans-serif = ${_fc_sans:-(nothing)}"
        echo "fc-match monospace = ${_fc_mono:-(nothing)}"
        echo "fc-list = ${_fc_n:-0} font file(s)"
        if [[ -z "$_fc_sans" || "${_fc_n:-0}" == 0 ]]; then
            _diag_problems+=("fontconfig finds no fonts in this session: Quick Entry shows an empty bar and drops typing, code in transcripts collapses - check FONTCONFIG_* above, ~/.config/fontconfig/fonts.conf and fc-cache -v")
        fi
    else
        echo 'fc-match = (missing; install fontconfig to inspect)'
    fi
    # The config the app will start with: the private cache (default) or the
    # shared one, with the reason. Nothing is generated here.
    local _fc_dir="${XDG_CACHE_HOME:-$HOME/.cache}/claude-desktop/fontconfig" _fc_cnt
    if [[ "${CLAUDE_PRIVATE_FONT_CACHE:-1}" == 0 ]]; then
        echo 'app font cache = shared ~/.cache/fontconfig (CLAUDE_PRIVATE_FONT_CACHE=0)'
    elif [[ -n "${FONTCONFIG_FILE:-}${FONTCONFIG_PATH:-}${FONTCONFIG_SYSROOT:-}" ]]; then
        echo 'app font cache = as configured by the FONTCONFIG_* variable(s) above (the private cache is not used while one is set)'
    elif [[ ! -r /etc/fonts/fonts.conf ]]; then
        echo 'app font cache = shared ~/.cache/fontconfig (/etc/fonts/fonts.conf not readable, nothing to derive the private config from)'
    else
        _fc_cnt="$(find "$_fc_dir/cache" -maxdepth 1 -name '*.cache-*' 2>/dev/null | wc -l || true)"
        if [[ -f "$_fc_dir/fonts.conf" ]]; then
            echo "app font cache = private: $_fc_dir/fonts.conf, ${_fc_cnt:-0} cache file(s) in $_fc_dir/cache"
        else
            echo "app font cache = private: $_fc_dir/fonts.conf (generated on the next launch)"
        fi
    fi
    echo
    echo '--- App identity ---'
    echo "APP_ID = $APP_ID"
    echo "CLAUDE_PROFILE = ${CLAUDE_PROFILE:-(unset → default)}"
    echo "config_dir = $config_dir"
    echo "DESKTOP_ID = $DESKTOP_ID"
    echo "window identity = $(_window_identity)"
    # The system-installed default .desktop is the portal-identity anchor that
    # the systemd scope (app-com.anthropic.Claude-...scope) resolves back to. It
    # is the default "com.anthropic.Claude.desktop"; named-profile .desktop files
    # live user-local under ~/.local/share/applications/com.anthropic.Claude-<name>.desktop.
    local desktop_file="/usr/share/applications/com.anthropic.Claude.desktop"
    [[ -f $desktop_file ]] || desktop_file="/usr/share/applications/claude-desktop.desktop"
    if [[ -f $desktop_file ]]; then
        echo ".desktop file: $desktop_file (found)"
    else
        echo ".desktop file: $desktop_file (MISSING - portal identity will fail)"
    fi
    if [[ -n "${CLAUDE_APPIMAGE_PATH:-}" ]]; then
        echo "CLAUDE_APPIMAGE_PATH = $CLAUDE_APPIMAGE_PATH"
        if [[ -f "$_APPIMAGE_DESKTOP_FILE" ]]; then
            local _ai_exec
            _ai_exec=$(grep '^Exec=' "$_APPIMAGE_DESKTOP_FILE" 2>/dev/null | head -1)
            echo "AppImage .desktop: $_APPIMAGE_DESKTOP_FILE (found)"
            echo "  Exec = $_ai_exec"
            if [[ "$_ai_exec" == *"$CLAUDE_APPIMAGE_PATH"* ]]; then
                echo "  Status: UP TO DATE"
            else
                echo "  Status: STALE (path mismatch)"
            fi
        else
            echo "AppImage .desktop: $_APPIMAGE_DESKTOP_FILE (MISSING - run --integrate)"
        fi
        if command -v xdg-mime &>/dev/null; then
            local _handler
            _handler=$(xdg-mime query default x-scheme-handler/claude 2>/dev/null || echo '(not set)')
            echo "claude:// handler = $_handler"
        fi
    else
        echo "CLAUDE_APPIMAGE_PATH = (unset - not an AppImage)"
    fi
    echo "APP_ASAR = $APP_ASAR"
    echo
    # Without a keyring Chromium falls back to basic_text, safeStorage reports
    # encryption unavailable and the sign-in does not survive a restart - the
    # app then goes through /login on every launch. That is invisible from the
    # outside, so name the backend, the probes behind it and the override that
    # would change it.
    echo '--- Credential store ---'
    local _pw_forced='' _pw_arg
    for _pw_arg in "$@"; do
        [[ "$_pw_arg" == --password-store=* ]] && _pw_forced="$_pw_arg"
    done
    echo "CLAUDE_PASSWORD_STORE = ${CLAUDE_PASSWORD_STORE:-(unset)}"
    echo "org.freedesktop.secrets on session bus = $(_secret_service_available && echo yes || echo no)"
    _secret_service_inspect
    echo "org.freedesktop.secrets provider = $_ss_provider"
    echo "default keyring locked = $_ss_lock"
    if _diag_kwallet_may_ask "$_pw_forced"; then
        echo "kwalletd answers on session bus = $(_kwallet_available && echo yes || echo no)"
    else
        echo "kwalletd answers on session bus = not asked (not a KDE session and kwalletd is not running)"
    fi
    if [[ -n "$_pw_forced" ]]; then
        echo "Detection = SKIPPED (explicit $_pw_forced on the command line wins)"
    elif [[ "${CLAUDE_PASSWORD_STORE:-}" == 'auto' ]]; then
        echo "Detection = DISABLED (CLAUDE_PASSWORD_STORE=auto - Chromium chooses)"
    elif [[ -n "${CLAUDE_PASSWORD_STORE:-}" ]]; then
        echo "Detection = OVERRIDDEN (--password-store=${CLAUDE_PASSWORD_STORE})"
    else
        _pw_store_detect
        [[ -n "$_pw_note" ]] && echo "Note: $_pw_note"
        case "$_pw_state" in
            native)    echo "Verdict = no flag added; $_pw_detail" ;;
            libsecret) echo "Verdict = --password-store=gnome-libsecret; $_pw_detail" ;;
            none)      echo "Verdict = NO KEYRING - $_pw_detail" ;;
        esac
        # A locked (or missing) default keyring breaks the Secret Service
        # path only; KDE with kwalletd answering does not use it.
        if [[ "$_ss_lock_state" == yes || "$_ss_lock_state" == nodefault ]] \
            && [[ "$_pw_state" == libsecret || ( "$_pw_state" == native && ":${XDG_CURRENT_DESKTOP,,}:" != *:kde:* ) ]]; then
            _diag_problems+=("the Secret Service default keyring is $([[ "$_ss_lock_state" == yes ]] && echo locked || echo missing) (provider: $_ss_provider): without a prompter to unlock it the app's safeStorage reports encryption unavailable and the sign-in will not persist - unlock it at login (PAM) or create and unlock a default keyring")
        fi
    fi
    echo
    echo '--- xdg-desktop-portal GlobalShortcuts ---'
    # The app's own probe decides whether Wayland global shortcuts (Quick
    # Entry) are even attempted: when it says no, every registration returns
    # registration-failed before Electron is asked. Run it exactly the way the
    # app does, with the busctl the app resolves, then cross-check with gdbus.
    local _app_busctl _app_portal _gd_portal='' _gd_ver=''
    _app_busctl="$(_diag_app_tool_cmd /usr/bin/busctl busctl)"
    _app_portal="$(_diag_portal_probe_app "$_app_busctl")"
    if _diag_app_is_wayland; then
        echo "App probe (runs on this session) = $_app_portal [via $_app_busctl]"
    else
        echo "App probe = $_app_portal [via $_app_busctl] - not used: the app skips it when XDG_SESSION_TYPE is not wayland (X11 key grabs instead)"
    fi
    if command -v gdbus &>/dev/null; then
        _gd_portal=$(timeout 5 gdbus call --session --dest org.freedesktop.portal.Desktop \
            --object-path /org/freedesktop/portal/desktop \
            --method org.freedesktop.DBus.Properties.Get \
            org.freedesktop.portal.GlobalShortcuts version 2>&1 || true)
        echo "gdbus cross-check = $(printf '%s\n' "${_gd_portal:-(no output)}" | head -1)"
        [[ "$_gd_portal" =~ uint32\ ([0-9]+) ]] && _gd_ver="${BASH_REMATCH[1]}"
        if [[ -n "$_gd_ver" && "$_app_portal" != yes* ]]; then
            echo "  DISAGREE: gdbus reaches the portal (version $_gd_ver) but the app's busctl probe does not - the app will treat the portal as missing"
        elif [[ -z "$_gd_ver" && "$_app_portal" == yes* ]]; then
            echo "  DISAGREE: the app's busctl probe answers but gdbus does not - the app's verdict is the one that counts"
        fi
    else
        echo 'gdbus cross-check = (gdbus not installed)'
    fi
    if _diag_app_is_wayland && [[ "$_app_portal" != yes* ]]; then
        _diag_problems+=("GlobalShortcuts portal probe fails the way the app runs it ($_app_portal): Wayland global shortcuts and the Quick Entry hotkey are disabled; bind claude-desktop --toggle in your compositor instead")
    fi
    if command -v gsettings &>/dev/null; then
        echo
        echo '--- Registered portal shortcut apps (GNOME) ---'
        local apps
        apps=$(gsettings get org.gnome.settings-daemon.global-shortcuts applications 2>/dev/null || echo '(schema missing)')
        echo "org.gnome.settings-daemon.global-shortcuts applications = $apps"
        if [[ $apps == '@as []' ]]; then
            echo '(no app has completed the portal BindShortcuts+approval flow; expected on a fresh install)'
        fi
        echo
        echo '--- GNOME custom-keybinding slot ---'
        local cks
        cks=$(gsettings get "$GNOME_HOTKEY_ROOT" custom-keybindings 2>/dev/null || echo '(schema missing)')
        echo "custom-keybindings = $cks"
        if [[ $cks == *"$GNOME_HOTKEY_SLOT"* ]]; then
            echo 'claude-desktop hotkey slot: INSTALLED'
            echo "  name    = $(gsettings get "${GNOME_HOTKEY_ROOT}.custom-keybinding:${GNOME_HOTKEY_SLOT}" name 2>&1)"
            echo "  command = $(gsettings get "${GNOME_HOTKEY_ROOT}.custom-keybinding:${GNOME_HOTKEY_SLOT}" command 2>&1)"
            echo "  binding = $(gsettings get "${GNOME_HOTKEY_ROOT}.custom-keybinding:${GNOME_HOTKEY_SLOT}" binding 2>&1)"
        else
            echo 'claude-desktop hotkey slot: NOT INSTALLED'
            echo '(run: claude-desktop --install-gnome-hotkey)'
        fi
    fi
    echo
    echo '--- Computer Use ---'
    # The package version pins every bundled bit (bridges, Electron, app.asar).
    local _cu_pkg _cu_res _cu_b _cu_sum=''
    # New package name first; claude-desktop-bin covers pre-rename installs.
    _cu_pkg="$(pacman -Q claude-desktop-extra 2>/dev/null \
        || pacman -Q claude-desktop-bin 2>/dev/null \
        || dpkg-query -W -f='claude-desktop-extra ${Version}\n' claude-desktop-extra 2>/dev/null \
        || dpkg-query -W -f='claude-desktop-bin ${Version}\n' claude-desktop-bin 2>/dev/null \
        || { _diag_has_rpmdb && rpm -q claude-desktop-extra 2>/dev/null; } \
        || { _diag_has_rpmdb && rpm -q claude-desktop-bin 2>/dev/null; } \
        || _diag_portage_pkg /var/db/pkg \
        || echo '(no system package: AppImage/Nix/manual)')"
    echo "package = $_cu_pkg"
    _cu_res="$(dirname "$ELECTRON_BIN")/resources"
    # The four the app selects between, plus any other bridge found (resources/
    # *-bridge or a *_BRIDGE_BIN override): reported, never expected.
    local -a _cu_all=(x11-bridge wlroots-bridge gnome-portal-bridge kwin-portal-bridge)
    local _cu_extra
    while IFS=$'\t' read -r _cu_extra _; do
        [[ -n "$_cu_extra" && " ${_cu_all[*]} " != *" $_cu_extra "* ]] && _cu_all+=("$_cu_extra")
    done < <(_cu_bridges)
    for _cu_b in "${_cu_all[@]}"; do
        if [[ -x "$_cu_res/$_cu_b" ]]; then _cu_sum+=" $_cu_b"; else _cu_sum+=" $_cu_b(MISSING)"; fi
    done
    echo "bundled bridges =$_cu_sum"
    # Runs-at-all: the same `--version` check js/cu_mode_preamble.js makes
    # before it selects a bridge, resolved the same way (the *_BRIDGE_BIN
    # override when executable, else resources/). A bridge the app would not
    # consult on this session is still checked, but only reported.
    local _cu_desk _cu_wl='' _cu_bin _cu_env _cu_use _cu_run
    _cu_desk="$(printf %s "${XDG_CURRENT_DESKTOP:-}" | tr '[:upper:]' '[:lower:]')"
    [[ "${XDG_SESSION_TYPE:-}" == 'wayland' || -n "${WAYLAND_DISPLAY:-}" ]] && _cu_wl=1
    # Issue #400: with computerUseWlrootsProbe on, js/cu_mode_preamble.js asks
    # wlroots-bridge's doctor on a Wayland session that names no wlroots
    # compositor. Mirrors its _wlrEligible; a background display is read below.
    local _cu_probed='' _cu_note='' _cu_st
    _cu_st="$(printf %s "${XDG_SESSION_TYPE:-}" | tr '[:upper:]' '[:lower:]')"
    unset _diag_wlr_doc
    if [[ ( -n "$_cu_wl" || "$_cu_st" == wayland ) && "$_cu_st" != x11 && "$_cu_desk" != *gnome* && "$_cu_desk" != *kde* \
          && "${CLAUDE_CU_MODE:-}" != kwin-wayland \
          && -z "${SWAYSOCK:-}${HYPRLAND_INSTANCE_SIGNATURE:-}${NIRI_SOCKET:-}${UMBRIEL_SOCKET:-}" ]]; then
        local _cu_bg='' _cu_lost='' _cu_var='' _cu_ud="$config_dir"
        # The userData dir the app writes to, as for the Escape switch below.
        [[ -f "${config_dir}-3p/logs/main.log" && ( ! -f "$config_dir/logs/main.log" || "${config_dir}-3p/logs/main.log" -nt "$config_dir/logs/main.log" ) ]] \
            && _cu_ud="${config_dir}-3p"
        # A desktop named sway or Hyprland without its variable is never probed.
        # The app trims each ':' part before comparing.
        case "$(printf %s ":$_cu_desk:" | sed 's/[[:space:]]*:[[:space:]]*/:/g')" in
            *:sway:*)     _cu_lost=sway _cu_var=SWAYSOCK ;;
            *:hyprland:*) _cu_lost=Hyprland _cu_var=HYPRLAND_INSTANCE_SIGNATURE ;;
        esac
        if [[ -n "$_cu_lost" ]]; then
            read -r _cu_bg _ <<<"$(_diag_wlroots_probe "$_cu_ud" '' '' || true)" || true
            [[ "$_cu_bg" == 1 ]] \
                || _cu_note="  the desktop is named $_cu_lost but $_cu_var is not set in this environment: on $_cu_lost, start Claude Desktop from inside the session; on another compositor the desktop has to carry its own name for the switch computerUseWlrootsProbe to apply"
        elif ! command -v python3 >/dev/null 2>&1; then
            _cu_note='  computerUseWlrootsProbe = unknown (python3 is needed to read claude-desktop-extra.json)'
        else
            local _cu_wlr _cu_why='' _cu_rc=0 _cu_on='' _cu_res_why=''
            _cu_wlr="$(_cu_bridge_path wlroots-bridge WLROOTS_BRIDGE_BIN)"
            # An override that did not resolve to itself is a no for the app,
            # which never asks the bundled bridge in its place.
            if [[ -n "${WLROOTS_BRIDGE_BIN:-}" && "$_cu_wlr" != "$WLROOTS_BRIDGE_BIN" ]]; then
                _cu_why='WLROOTS_BRIDGE_BIN is set to a file that cannot be executed'
            elif [[ -z "$_cu_wlr" || ! -x "$_cu_wlr" ]]; then
                _cu_why='wlroots-bridge is missing'
            elif [[ "$(_diag_bridge_runs "$_cu_wlr" WLROOTS_BRIDGE_BIN)" != ok* ]]; then
                _cu_why="wlroots-bridge cannot run${WLROOTS_BRIDGE_BIN:+ (WLROOTS_BRIDGE_BIN=$WLROOTS_BRIDGE_BIN)}"
            else
                local _diag_wlr_doc
                _diag_wlr_doc="$(timeout -k 1 6 "$_cu_wlr" doctor 2>/dev/null </dev/null)" || _cu_rc=$?
            fi
            read -r _cu_bg _cu_on _cu_res_why <<<"$(_diag_wlroots_probe "$_cu_ud" "${_diag_wlr_doc:-}" "$_cu_rc" || true)" || true
            # No answer in time: the doctor section below asks again, with its own limit.
            [[ "$_cu_rc" != 124 && "$_cu_rc" != 137 ]] || unset _diag_wlr_doc
            _cu_why="${_cu_why:-$_cu_res_why}"
            if [[ -z "$_cu_bg" ]]; then
                _cu_note='  computerUseWlrootsProbe = unknown (the settings files could not be read)'
            elif [[ "$_cu_bg" == 0 && "$_cu_on" == 1 && "$_cu_why" == ok ]]; then
                _cu_probed=1
            elif [[ "$_cu_bg" == 0 && "$_cu_on" == 1 ]]; then
                _cu_note="  computerUseWlrootsProbe is on, but wlroots-bridge is not used: $_cu_why"
            elif [[ "$_cu_bg" == 0 && "$_cu_why" == ok ]]; then
                _cu_note='  wlroots-bridge can serve this session: switch it on in Settings -> Extra -> Computer Use (computerUseWlrootsProbe)'
            fi
        fi
    fi
    for _cu_b in "${_cu_all[@]}"; do
        _cu_env="$(_cu_bridge_env "$_cu_b")"; _cu_use=''
        case "$_cu_b" in
            x11-bridge)          _cu_env=X11_BRIDGE_BIN
                                 _cu_use=''; [[ -n "$_cu_wl" || -n "${DISPLAY:-}" || "${XDG_SESSION_TYPE:-}" == x11 ]] && _cu_use=1 ;;
            wlroots-bridge)      _cu_env=WLROOTS_BRIDGE_BIN
                                 _cu_use=''; [[ -n "$_cu_wl" && ( -n "${SWAYSOCK:-}" || -n "${HYPRLAND_INSTANCE_SIGNATURE:-}" || -n "${NIRI_SOCKET:-}" || -n "${UMBRIEL_SOCKET:-}" ) ]] && _cu_use=1
                                 [[ -n "$_cu_probed" ]] && _cu_use=1 ;;
            gnome-portal-bridge) _cu_env=GNOME_PORTAL_BRIDGE_BIN
                                 _cu_use=''; [[ -n "$_cu_wl" && "$_cu_desk" == *gnome* ]] && _cu_use=1 ;;
            kwin-portal-bridge)  _cu_env=KWIN_PORTAL_BRIDGE_BIN
                                 _cu_use=''; [[ -n "$_cu_wl" && "$_cu_desk" == *kde* ]] && _cu_use=1 ;;
        esac
        _cu_bin="$(_cu_bridge_path "$_cu_b" "$_cu_env")"
        [[ -n "$_cu_bin" ]] || _cu_bin="$_cu_res/$_cu_b"
        if [[ ! -x "$_cu_bin" ]]; then
            echo "$_cu_b runs = MISSING ($_cu_bin)"
            [[ -n "$_cu_use" ]] && _diag_problems+=("$_cu_b missing at $_cu_bin: Computer Use cannot use it on this session - reinstall the package")
            [[ "$_cu_b" == wlroots-bridge && -n "$_cu_note" ]] && echo "$_cu_note"
            continue
        fi
        _cu_run="$(_diag_bridge_runs "$_cu_bin" "$_cu_env")"
        if [[ "$_cu_run" == ok* ]]; then
            echo "$_cu_b runs = ${_cu_run}${_cu_use:+ (used on this session)}"
        else
            echo "$_cu_b runs = CANNOT RUN - ${_cu_run#FAIL }${_cu_use:+ (used on this session)}"
            [[ -n "$_cu_use" ]] && _diag_problems+=("$_cu_b at $_cu_bin cannot run: ${_cu_run#FAIL }")
        fi
        [[ "$_cu_b" == wlroots-bridge && -n "$_cu_note" ]] && echo "$_cu_note"
    done
    if [[ "$(printf %s "${XDG_CURRENT_DESKTOP:-}" | tr '[:upper:]' '[:lower:]')" == *kde* ]] \
        && [[ "${XDG_SESSION_TYPE:-}" == 'wayland' || -n "${WAYLAND_DISPLAY:-}" ]]; then
        local _kv _kmaj _kmin
        _kv="$(timeout 2 kwin_wayland --version 2>/dev/null | grep -oE '[0-9]+\.[0-9]+(\.[0-9]+)?' | head -1 || true)"
        if [[ -n "$_kv" ]]; then
            _kmaj="${_kv%%.*}"; _kmin="${_kv#*.}"; _kmin="${_kmin%%.*}"
            if (( _kmaj > 6 || (_kmaj == 6 && _kmin >= 6) )); then
                echo "KWin = $_kv (>= 6.6: native kwin-portal-bridge route)"
            else
                echo "KWin = $_kv (< 6.6: ydotool/spectacle fallback - update Plasma for the native route)"
            fi
        else
            echo 'KWin = (version probe failed)'
        fi
        # End-to-end KWin-scripting self-test: portal-free, never pops a
        # consent dialog; window titles are not printed (only a byte count).
        if [[ -x "$_cu_res/kwin-portal-bridge" ]]; then
            local _st_out _st_rc=0
            _st_out="$(timeout -k 1 10 "$_cu_res/kwin-portal-bridge" windows 2>&1)" || _st_rc=$?
            if [[ "$_st_rc" == 0 ]]; then
                echo "kwin-portal-bridge windows = ok (${#_st_out} bytes)"
            else
                echo "kwin-portal-bridge windows = FAILED (exit $_st_rc)"
                printf '%s\n' "$_st_out" | head -3 | sed 's/^/  /'
            fi
        fi
    fi
    if [[ "$(printf %s "${XDG_CURRENT_DESKTOP:-}" | tr '[:upper:]' '[:lower:]')" == *gnome* ]] \
        && [[ "${XDG_SESSION_TYPE:-}" == 'wayland' || -n "${WAYLAND_DISPLAY:-}" ]]; then
        echo "GNOME Shell = $(timeout 2 gnome-shell --version 2>/dev/null || echo '(probe failed)')"
        echo "PipeWire = $(timeout 2 pipewire --version 2>/dev/null | head -1 || echo '(probe failed)')"
        # `screens` (the call the screenshot path makes before every capture,
        # and the first thing to hang when the bridge cannot talk to Mutter,
        # issue #232) runs in the bridge section below.
    fi
    # Device key for cloud Cowork / Dispatch: TPM access, the opt-in rule, and
    # what the app's last remote-device connect used. main.log of the userData
    # the app writes to: the default one or upstream's 3p relocation, whichever
    # was written last.
    local _cu_log="$config_dir/logs/main.log"
    [[ -f "${config_dir}-3p/logs/main.log" && ( ! -f "$_cu_log" || "${config_dir}-3p/logs/main.log" -nt "$_cu_log" ) ]] \
        && _cu_log="${config_dir}-3p/logs/main.log"
    echo
    echo '--- Cloud Cowork device key ---'
    _diag_device_key /dev/tpmrm0 /etc/udev/rules.d/70-claude-desktop-extra-tpm.rules "$_cu_res" "$_cu_log"
    echo
    echo '--- Computer Use bridges (CLI contract) ---'
    # doctor + screens per bridge; neither opens a portal session (contract).
    _diag_bridges
    echo
    echo '--- Escape stops Computer Use ---'
    # The switch is read from the userData dir the app writes to (the one whose
    # main.log is newer: the default one or upstream's 3p relocation, as for
    # the device key above); only `doctor` runs, nothing is bound.
    _diag_escape "$(dirname "$(dirname "$_cu_log")")"
    echo
    # Quick write (dictate anywhere): offered or not, and why. Passive.
    _diag_quick_write "$(dirname "$(dirname "$_cu_log")")"
    _diag_qw_mic "$(dirname "$(dirname "$_cu_log")")"
    echo
    echo '--- Local Cowork VM (replicates the app probe) ---'
    # Mirrors the native Cowork backend's capability probe. If any of qemuPath /
    # firmwarePath / virtiofsdPath / kvm is missing, the app reports "VM not
    # supported" and the workspace Download does nothing. The resource base is
    # the exe-adjacent resources/ dir (= process.resourcesPath at runtime).
    local _res_base
    _res_base="$(dirname "$ELECTRON_BIN")/resources"
    local _arch _qemu_bin
    case "$(uname -m)" in
        aarch64|arm64) _arch=arm64; _qemu_bin=qemu-system-aarch64 ;;
        *)             _arch=x64;   _qemu_bin=qemu-system-x86_64 ;;
    esac
    echo "PATH (as diagnose sees it) = ${PATH:-(empty!)}"
    local _tool_path
    _tool_path="$(_diag_tool_path "${PATH:-}")"
    echo "TOOL PATH (what the app runs its own tools from: upstream's system folders + the root-owned read-only folders above) = $_tool_path"
    echo "  (the narrowed view: a running app whose remote switch restored its PATH uses the PATH above instead - diagnose cannot see that switch)"
    # qemuPath: CLAUDE_QEMU_PATH, then /usr/bin/<bin>, then the TOOL PATH (same
    # order and X_OK test as the app - see _cowork_qemu_probe)
    local _qemu_path=''
    _qemu_path="$(_cowork_qemu_probe "$_qemu_bin" "$_tool_path" "${CLAUDE_QEMU_PATH:-}")" || _qemu_path=''
    if [[ -n ${CLAUDE_QEMU_PATH:-} && $_qemu_path != "$CLAUDE_QEMU_PATH" ]]; then
        echo "  (CLAUDE_QEMU_PATH=$CLAUDE_QEMU_PATH is ignored: not an absolute path to an executable)"
    fi
    echo "qemuPath = ${_qemu_path:-NOT FOUND (CLAUDE_QEMU_PATH, /usr/bin/$_qemu_bin, $_qemu_bin on the TOOL PATH)}"
    # firmwarePath: first readable OVMF/AAVMF CODE candidate (must match the
    # app's patched firmware array: CLAUDE_OVMF_CODE_PATH override first, then
    # the fixed paths - see fix_cowork_firmware_paths_linux.nim)
    local _fw='' _c
    local _fw_candidates=()
    [[ -n ${CLAUDE_OVMF_CODE_PATH:-} ]] && _fw_candidates+=("$CLAUDE_OVMF_CODE_PATH")
    if [[ $_arch == arm64 ]]; then
        _fw_candidates+=(/usr/share/AAVMF/AAVMF_CODE.fd)
    else
        _fw_candidates+=(/usr/share/edk2/ovmf/OVMF_CODE.fd /usr/share/edk2/x64/OVMF_CODE.4m.fd /usr/share/edk2/x64/OVMF_CODE.fd /usr/share/edk2/OvmfX64/OVMF_CODE.fd /usr/share/OVMF/OVMF_CODE_4M.fd /usr/share/OVMF/OVMF_CODE.fd)
    fi
    for _c in "${_fw_candidates[@]}"; do
        if [[ -r $_c ]]; then _fw="$_c"; break; fi
    done
    echo "firmwarePath = ${_fw:-NOT FOUND (install edk2-ovmf / ovmf / sys-firmware/edk2-bin, or set CLAUDE_OVMF_CODE_PATH)}"
    if [[ -n $_fw ]]; then
        local _vars="${_fw/OVMF_CODE/OVMF_VARS}"; _vars="${_vars/AAVMF_CODE/AAVMF_VARS}"
        echo "  -> derived VARS = $_vars ($([[ -r $_vars ]] && echo present || echo MISSING))"
    fi
    # virtiofsdPath: CLAUDE_VIRTIOFSD_PATH override first, then system paths
    # (incl. NixOS /run/current-system/sw/bin - PR #178). The bundled copy under
    # resources/ counts ONLY on Ubuntu 22.x - the app gates its bundled
    # fallback on os-release id=ubuntu && version 22.* (jammy's apt has no
    # standalone virtiofsd package; the bundled candidate is probed with X_OK).
    # Listing it unconditionally here made --diagnose report "SHOULD pass" on
    # systems where the real probe returns virtiofsdPath=null (issue #177, NixOS).
    local _vfs=''
    local _vfs_candidates=()
    [[ -n ${CLAUDE_VIRTIOFSD_PATH:-} ]] && _vfs_candidates+=("$CLAUDE_VIRTIOFSD_PATH")
    _vfs_candidates+=(/usr/libexec/virtiofsd /usr/lib/virtiofsd /usr/lib/qemu/virtiofsd /run/current-system/sw/bin/virtiofsd /usr/bin/virtiofsd)
    for _c in "${_vfs_candidates[@]}"; do
        if [[ -r $_c ]]; then _vfs="$_c"; break; fi
    done
    local _is_ubuntu22=''
    [[ "$( { . /etc/os-release 2>/dev/null || . /usr/lib/os-release 2>/dev/null; } && echo "${ID:-} ${VERSION_ID:-}")" == 'ubuntu 22.'* ]] && _is_ubuntu22=1
    if [[ -z $_vfs && -n $_is_ubuntu22 && -x "$_res_base/virtiofsd" ]]; then
        _vfs="$_res_base/virtiofsd"
    fi
    echo "virtiofsdPath = ${_vfs:-NOT FOUND (install a system virtiofsd or set CLAUDE_VIRTIOFSD_PATH; the bundled copy only counts on Ubuntu 22.x)}"
    if [[ -z $_vfs && -r "$_res_base/virtiofsd" ]]; then
        echo "  (bundled $_res_base/virtiofsd exists but is IGNORED by the app - only used as a fallback on Ubuntu 22.x)"
    fi
    # helper + smol image (upstream resources/ layout)
    echo "helperBinaryPath = $([[ -x $_res_base/cowork-linux-helper ]] && echo "$_res_base/cowork-linux-helper" || echo MISSING)"
    echo "smolBinPath = $([[ -r $_res_base/smol-bin.$_arch.img ]] && echo "$_res_base/smol-bin.$_arch.img" || echo MISSING)"
    # kvm + vsock (app checks R_OK|W_OK)
    echo "/dev/kvm = $([[ -r /dev/kvm && -w /dev/kvm ]] && echo ok || { [[ -e /dev/kvm ]] && echo 'NO PERMISSION (Settings -> Extra -> Cowork (Linux) -> Set up, or add your user to the kvm group and log in again)' || echo 'MISSING (enable virtualization in BIOS)'; })"
    echo "/dev/vhost-vsock = $([[ -r /dev/vhost-vsock && -w /dev/vhost-vsock ]] && echo ok || { [[ -e /dev/vhost-vsock ]] && echo 'NO PERMISSION (Settings -> Extra -> Cowork (Linux) -> Set up)' || echo 'MISSING (sudo modprobe vhost_vsock)'; })"
    if [[ -n $_qemu_path && -n $_fw && -n $_vfs && -r /dev/kvm && -w /dev/kvm && -r /dev/vhost-vsock && -w /dev/vhost-vsock ]]; then
        echo "=> capability probe SHOULD pass (local Cowork VM supported)"
    else
        echo "=> capability probe WOULD FAIL - fix the NOT-FOUND/MISSING item(s) above"
        _diag_problems+=("local Cowork VM unavailable (cloud Cowork is not affected): the capability probe would fail (see the Local Cowork VM section: qemu, firmware, virtiofsd, /dev/kvm, /dev/vhost-vsock)")
    fi
    echo
    echo '--- Host capabilities (what the app execs, resolved the way it does) ---'
    # One line per host tool: found at the upstream path, found on the TOOL
    # PATH only (works through our fallback patch), or MISSING with what breaks. A tool
    # this session does not need is listed but not counted as a problem.
    local _hc_wl='' _hc_desk _hc_ss='' _hc_kw='' _hc_py=1 _hc_owner _hc_n
    _diag_app_is_wayland && _hc_wl=1
    _hc_desk="$(printf %s "${XDG_CURRENT_DESKTOP:-}" | tr '[:upper:]' '[:lower:]')"
    _secret_service_available && _hc_ss=1
    [[ "$_hc_desk" == *kde* ]] && _kwallet_available && _hc_kw=1
    command -v python3 &>/dev/null || _hc_py=0
    _diag_cap fallback busctl /usr/bin/busctl "$([[ -n $_hc_wl || $_hc_desk == *kde* ]] && echo 1 || echo 0)" \
        'GlobalShortcuts portal probe (Wayland hotkeys / Quick Entry) and KDE kwalletd pre-flight' \
        'the app reads "no GlobalShortcuts portal": Wayland global shortcuts and the Quick Entry hotkey are disabled'
    if [[ ! -e /usr/bin/busctl && "$_hc_desk" == *kde* ]]; then
        echo '       note: the pre-launch KWallet "no wallet" check (index.pre.js) only runs /usr/bin/busctl and is skipped here'
    fi
    _diag_cap fallback secret-tool /usr/bin/secret-tool "${_hc_ss:-0}" \
        'Chrome cookie import from the GNOME keyring / libsecret' \
        'Chrome cookie import skips keyring-encrypted cookies (install libsecret-tools / libsecret)'
    _diag_cap fallback kwallet-query /usr/bin/kwallet-query "${_hc_kw:-0}" \
        'Chrome cookie import from KWallet' \
        'Chrome cookie import skips KWallet-encrypted cookies (install kwallet / kwalletmanager)'
    _diag_cap tool xdg-open '' 1 \
        'opening links and "Open in" targets' \
        'links and "Open in ..." do nothing (install xdg-utils)'
    _diag_cap abs gjs /usr/bin/gjs "$([[ $_hc_desk == *gnome* ]] && echo 1 || echo 0)" \
        'GNOME Shell search provider (Activities search)' \
        'the GNOME search provider cannot start; Claude results never appear in Activities search (install gjs)'
    _diag_cap path python3 '' 1 \
        'launcher: --install-gnome-hotkey, --1p/--3p, --toggle fallback client' \
        '--install-gnome-hotkey and --1p/--3p fail (install python3)'
    _diag_cap path socat '' "$(( _hc_py == 0 ))" \
        'launcher: fast socket client for --toggle / --reload-theme (python3 also works)' \
        'with no python3 either, --toggle / --reload-theme cannot reach a running app over its socket (install socat or python3)'
    # Keep awake: only needed when no desktop service owns the inhibit call
    # Chromium makes (fix_keep_awake_linux / js/keep_awake_inhibit.js).
    local _hc_native=''
    for _hc_n in org.gnome.SessionManager org.freedesktop.PowerManagement; do
        [[ "$(_diag_bus_owner session "$_hc_n")" == present ]] && { _hc_native="$_hc_n"; break; }
    done
    if [[ -n "$_hc_native" ]]; then
        echo "[--]   systemd-inhibit = not needed: $_hc_native handles \"Keep computer awake\""
    else
        local _hc_inhibit=systemd-inhibit
        command -v systemd-inhibit &>/dev/null || ! command -v elogind-inhibit &>/dev/null || _hc_inhibit=elogind-inhibit
        _diag_cap path "$_hc_inhibit" '' 1 \
            'logind idle inhibitor for "Keep computer awake" (no org.gnome.SessionManager / org.freedesktop.PowerManagement on this bus)' \
            '"Keep computer awake" does nothing on this session (needs systemd-inhibit or elogind-inhibit)'
    fi
    # Tray host (js/tray_host_probe.js asks the same question).
    _hc_owner="$(_diag_bus_owner session org.kde.StatusNotifierWatcher)"
    case "$_hc_owner" in
        present) echo '[ok]   tray host = org.kde.StatusNotifierWatcher on the session bus - close-to-tray and hidden autostart work' ;;
        absent)
            if [[ -n "$_hc_wl" ]]; then
                echo '[MISS] tray host = no org.kde.StatusNotifierWatcher - on Wayland closing the window quits and an autostart launch shows the window (install AppIndicator support or a tray-capable bar)'
                _diag_problems+=('no tray host (org.kde.StatusNotifierWatcher) on this Wayland session: closing the window quits the app and autostart shows the window instead of starting hidden')
            else
                echo '[--]   tray host = no org.kde.StatusNotifierWatcher; on X11 Electron falls back to an XEmbed tray icon (works with an XEmbed tray such as xfce4-panel, tint2, i3bar)'
            fi
            ;;
        *) echo '[??]   tray host = unknown (no bus tool could answer); the app keeps upstream tray behavior' ;;
    esac
    # Bluetooth: Chromium's Web Bluetooth talks to BlueZ (org.bluez, system bus).
    _hc_owner="$(_diag_bus_owner system org.bluez)"
    if [[ "$_hc_owner" == present ]]; then
        echo '[ok]   bluetoothd = org.bluez on the system bus - Hardware Buddy BLE scan'
    else
        local _hc_bt=''
        for _hc_n in /usr/lib/bluetooth/bluetoothd /usr/libexec/bluetooth/bluetoothd /usr/sbin/bluetoothd; do
            [[ -x "$_hc_n" ]] && { _hc_bt="$_hc_n"; break; }
        done
        if [[ -n "$_hc_bt" ]]; then
            echo "[--]   bluetoothd = installed ($_hc_bt) but org.bluez is $_hc_owner on the system bus - only needed for a Hardware Buddy (systemctl enable --now bluetooth)"
        else
            echo '[--]   bluetoothd = missing - only needed for a Hardware Buddy (BLE scan finds nothing without BlueZ)'
        fi
    fi
    echo "[..]   qemu / firmware / virtiofsd = see the Cowork section above"
    echo
    echo '--- Recent launcher log (last 10 lines) ---'
    local logf="${XDG_CACHE_HOME:-$HOME/.cache}/claude-desktop/launcher.log"
    if [[ -f $logf || -f $logf.old ]]; then
        # Read across the rotated backup so the last 10 lines survive a
        # rotation that just happened at startup. cat exits non-zero when one
        # of the files is missing (no .old before the first rotation) - under
        # set -euo pipefail that would abort --diagnose, hence the || true.
        cat "$logf.old" "$logf" 2>/dev/null | tail -10 || true
    else
        echo '(no launcher.log yet)'
    fi
    echo
    echo '--- Problems found ---'
    if (( ${#_diag_problems[@]} == 0 )); then
        echo 'none'
    else
        local _p
        for _p in "${_diag_problems[@]}"; do echo "- $_p"; done
    fi
}

# Shared Unix-socket command roundtrip for running-instance CLI subcommands
# (--reload-theme, --trigger-shortcut). Returns 0 on {"ok":true,...}, 1 when
# the command failed or no instance is running, and 2 when the socket is dead
# but an active SingletonLock exists (caller falls through to Electron).
_qe_socket_roundtrip() {
    local cmd="$1" flag_label="$2"
    local sock="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/claude-desktop-qe${profile_suffix}.sock"
    local reply=""
    if [[ -S "$sock" ]]; then
        if command -v socat >/dev/null 2>&1; then
            # -t 8: keep reading the reply for up to 8 s after stdin EOF.
            reply="$(printf '%s\n' "$cmd" | socat -t 8 - "UNIX-CLIENT:$sock" 2>/dev/null)" || reply=""
        elif command -v python3 >/dev/null 2>&1; then
            reply="$(python3 -c '
import socket,sys
s=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM);s.settimeout(8);s.connect(sys.argv[1])
s.sendall((sys.argv[2]+"\n").encode("utf-8"));s.shutdown(socket.SHUT_WR)
buf=b""
while True:
    d=s.recv(4096)
    if not d: break
    buf+=d
sys.stdout.write(buf.decode("utf-8","replace"))' "$sock" "$cmd" 2>/dev/null)" || reply=""
        else
            echo "[launcher] socket exists but no client (socat/python3) found - falling back to Electron" >&2
        fi
        if [[ -n "$reply" ]]; then
            printf '%s\n' "$reply"
            case "$reply" in
                *'"ok":true'*) return 0 ;;
                *) return 1 ;;
            esac
        fi
    fi
    if ! _profile_running; then
        echo >&2 'Claude Desktop is not running'
        return 1
    fi
    echo "[launcher] Quick Entry socket unavailable - delivering $flag_label via Electron second-instance" >&2
    return 2
}

case "${1:-}" in
    --help|-h)
        cat <<'HELP'
Usage: claude-desktop [OPTION]

Launch Claude Desktop, or run a subcommand.

Options:
  --toggle                  Toggle Quick Entry overlay (~5-25 ms via Unix
                            socket when app is running; launches app on cold
                            start). Bind this to a global keyboard shortcut.
  --toggle-quick-entry      Alias for --toggle (backward-compatible).
  --reload-theme            Ask the running app to re-read its theme config and
                            re-apply it (prints a one-line JSON result). Exits 1
                            if Claude Desktop is not running.
  --trigger-shortcut ACTION Trigger a configured Custom Shortcuts action on the
                            running app (~5-25 ms via Unix socket; exits 1 if
                            not running). ACTION is one of:
                            voice-mode, new-voice-chat, read-aloud, send-now,
                            cancel-quick-write, stop-computer-use,
                            prev-own-message, next-own-message, export-chat,
                            auto-read-aloud.
                            Bind this in compositors without GlobalShortcuts
                            portal (sway, niri, river, Hyprland, GNOME <48).
  --install-gnome-hotkey [ACCEL]
                            Install a GNOME custom keybinding for Quick Entry.
                            Default accelerator: <Primary><Alt>space
                            Example: claude-desktop --install-gnome-hotkey '<Super>space'
  --uninstall-gnome-hotkey  Remove the GNOME custom keybinding.
  --diagnose                Print session type, Electron version, portal status,
                            GNOME hotkey slot, and recent launcher log. Paste
                            output into issue reports.
  --reset-screen-sharing    Forget which monitors you shared with Computer Use
                            (GNOME and KDE Wayland); the next Computer Use task
                            shows the screen-sharing dialog again. Use it when
                            Claude reports a monitor as not shared. The choice
                            is stored per user, so this resets every profile.
  --reset-extra             Reset all Extra settings of this profile from the
                            terminal, e.g. when a theme or custom CSS makes the
                            window unusable. claude-desktop-extra.json and
                            .jsonc (also in the -3p directory) move to
                            extra-backups/<UTC time>/ in the same directory and
                            are replaced by an empty {}.
                            Own themes and model providers stored inside those
                            files are in the backups. Then restart Claude.
  --profile=NAME            Launch (or target subcommand at) a named profile.
                            Each profile has its own login, logs, and Claude
                            Code config. Can also be selected by invoking via
                            a 'claude-desktop-NAME' symlink. Omit for default.
  --create-profile=NAME     Create profile NAME: installs user-local symlinks
                            (~/.local/bin/claude-desktop-NAME, ~/.local/lib/...)
                            and a menu entry "Claude (NAME)". The profile's
                            windows get their own taskbar/Alt-Tab identity
                            (com.anthropic.Claude-NAME) through that entry;
                            the window title carries the profile name.
                            User data is not created until first launch.
  --delete-profile=NAME     Remove the entry points for profile NAME. User data
                            (~/.config/Claude-NAME, ~/.claude-NAME) is preserved.
  --list-profiles           List installed profiles.
  --integrate               Register the claude:// protocol handler and add an
                            application menu entry (AppImage only). Happens
                            automatically on every launch; use this to force
                            registration or verify the current state.
  --unintegrate             Remove the AppImage protocol handler registration
                            and menu entry. Does not affect system packages.
  --1p / --3p               Select the deployment mode for this and future
                            launches by persisting `deploymentMode` in
                            ~/.config/Claude-3p/claude_desktop_config.json
                            (per-profile: Claude-NAME-3p). Replaces the
                            upstream --boot-1p-once flag, which the official
                            .deb removed. --1p forces personal claude.ai mode
                            even while a 3p inference config is still stored;
                            --3p switches back. Quit any running instance
                            first. Cannot override an enterprise config that
                            sets authentication.disableClaudeAiSignIn.
  --native-titlebar          Restore the native window frame instead of the
                            integrated (overlay) titlebar. Same as setting
                            CLAUDE_NATIVE_TITLEBAR=1.
  --no-window-controls      Drop the window-control buttons from the
                            integrated titlebar. Removes the 4 px frame
                            Chromium draws around frameless windows on
                            xfwm4/i3/Awesome; close and minimize via your WM
                            (e.g. Alt+F4). Same as setting
                            CLAUDE_NO_WINDOW_CONTROLS=1.
  --no-systemd-scope        Skip the systemd --user --scope wrapper for this
                            launch. Use in sandboxes (bwrap, distrobox, ...)
                            where the systemd private socket is unreachable.
                            Same as setting CLAUDE_DISABLE_SYSTEMD_SCOPE=1.
  --help, -h                Show this help message.

Environment variables:
  CLAUDE_PROFILE=NAME       Same effect as --profile=NAME. Inherited by Electron
                            and the Claude Code child process so per-profile
                            sockets and config dirs are picked up automatically.
  CLAUDE_NATIVE_TITLEBAR=1  Restore the native window frame (same as --native-titlebar).
  CLAUDE_NO_WINDOW_CONTROLS=1
                            Frameless window with no window-control buttons
                            (same as --no-window-controls).
  CLAUDE_USE_XWAYLAND=1     Force XWayland instead of native Wayland.
  CLAUDE_GPU_BACKEND=angle-gl Render via ANGLE-GL (keeps GPU accel; fixes
                            GPU-process crashes on some drivers, e.g. Intel xe).
  CLAUDE_DISABLE_GPU=1      Disable GPU compositing (white screen fix).
  CLAUDE_DISABLE_GPU=full   Disable GPU entirely (more aggressive fallback).
  CLAUDE_PASSWORD_STORE=V   Force --password-store=V (e.g. gnome-libsecret,
                            kwallet6, basic). 'auto' disables the launcher's
                            Secret Service detection and keeps Chromium's own
                            choice. Default: on desktops Chromium gives no
                            keyring backend (Hyprland, sway, XFCE, ...), a
                            Secret Service on the session bus is used
                            automatically so sign-in tokens persist.
  CLAUDE_ELECTRON=PATH      Override path to Electron binary. Electron
                            auto-loads the resources/app.asar next to it
                            (there is no way to pass a different asar).
  CLAUDE_DISABLE_SYSTEMD_SCOPE=1
                            Skip the systemd --user --scope wrapper (for
                            sandboxes without access to the systemd private
                            socket; portal app identity may not resolve).
  CLAUDE_KEEP_TTY=1         Keep the controlling terminal even when launched
                            as a background job on one. Default is to setsid
                            away from it, because the app's env extraction
                            spawns an interactive shell that would otherwise
                            SIGTTIN the whole session process group (freezes
                            startx/xinit desktops). Terminal launches are
                            unaffected either way.
  CLAUDE_APPIMAGE_PATH=PATH Set by AppRun when running as AppImage. Used for
                            protocol handler registration. Do not set manually
                            unless running from --appimage-extract.

All other arguments are passed through to Electron.
HELP
        exit 0
        ;;
    --install-gnome-hotkey)
        shift
        _install_gnome_hotkey "$@"
        exit $?
        ;;
    --uninstall-gnome-hotkey)
        shift
        _uninstall_gnome_hotkey
        exit $?
        ;;
    --create-profile=*)
        _create_profile "${1#--create-profile=}"
        exit $?
        ;;
    --create-profile)
        shift
        _create_profile "${1:-}"
        exit $?
        ;;
    --delete-profile=*)
        _delete_profile "${1#--delete-profile=}"
        exit $?
        ;;
    --delete-profile)
        shift
        _delete_profile "${1:-}"
        exit $?
        ;;
    --list-profiles)
        _list_profiles
        exit 0
        ;;
    --integrate)
        _appimage_integrate
        exit $?
        ;;
    --unintegrate)
        _appimage_unintegrate
        exit $?
        ;;
    --toggle|--toggle-quick-entry)
        # Fast Quick Entry toggle via Unix domain socket (~5-25 ms).
        # Falls through to Electron if socket unavailable (cold start).
        # --toggle-quick-entry is the original flag; --toggle is the short alias.
        _SOCK="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/claude-desktop-qe${profile_suffix}.sock"
        if [ -S "$_SOCK" ]; then
            if command -v socat >/dev/null 2>&1; then
                socat /dev/null "UNIX-CLIENT:$_SOCK" 2>/dev/null && exit 0
            fi
            if command -v python3 >/dev/null 2>&1; then
                python3 -c "import socket,sys;s=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM);s.settimeout(0.5);s.connect(sys.argv[1]);s.close()" "$_SOCK" 2>/dev/null && exit 0
            fi
            echo "[launcher] socket exists but no client (socat/python3) found - falling back to Electron" >&2
        fi
        ;;
    --reload-theme)
        # Theme reload trigger (GitHub issue #242). Sends "reload-theme\n" over
        # the Quick Entry socket; the patched server replies with one JSON line
        # ({ok,changed,name,windows}) and closes. Falls through to Electron's
        # second-instance path only when the app is actually running (a reload
        # without a running app is meaningless, so never start it from here).
        _qe_socket_roundtrip "reload-theme" "--reload-theme" && exit 0 || {
            _rc=$?
            (( _rc == 2 )) || exit "$_rc"
        }
        ;;
    --trigger-shortcut|--trigger-shortcut=*)
        if [[ "$1" == --trigger-shortcut=* ]]; then
            _sc_arg="${1#--trigger-shortcut=}"
        else
            _sc_arg="${2:-}"
        fi
        case "$_sc_arg" in
            voice-mode|voiceMode) _sc_slug="voice-mode" ;;
            new-voice-chat|newVoiceChat) _sc_slug="new-voice-chat" ;;
            read-aloud|readAloud) _sc_slug="read-aloud" ;;
            send-now|sendNow) _sc_slug="send-now" ;;
            cancel-quick-write|cancelQuickWrite) _sc_slug="cancel-quick-write" ;;
            stop-computer-use|stopComputerUse) _sc_slug="stop-computer-use" ;;
            prev-own-message|prevOwnMessage) _sc_slug="prev-own-message" ;;
            next-own-message|nextOwnMessage) _sc_slug="next-own-message" ;;
            export-chat|exportChat) _sc_slug="export-chat" ;;
            auto-read-aloud|autoReadAloud) _sc_slug="auto-read-aloud" ;;
            *)
                echo >&2 "claude-desktop: invalid --trigger-shortcut action '$_sc_arg' (expected: voice-mode, new-voice-chat, read-aloud, send-now, cancel-quick-write, stop-computer-use, prev-own-message, next-own-message, export-chat, or auto-read-aloud)"
                exit 2
                ;;
        esac
        _qe_socket_roundtrip "shortcut:${_sc_slug}" "--trigger-shortcut" && exit 0 || {
            _rc=$?
            (( _rc == 2 )) || exit "$_rc"
        }
        set -- "--trigger-shortcut=${_sc_slug}"
        ;;
    --reset-screen-sharing)
        # Ends only the bridges' session daemons, never a running app: its
        # executor starts a fresh session on the next Computer Use action.
        _reset_screen_sharing
        exit $?
        ;;
    --reset-extra)
        if (( $# > 1 )); then
            echo >&2 "claude-desktop: --reset-extra takes no further arguments (got '$2')"
            exit 2
        fi
        _reset_extra
        exit $?
        ;;
    --diagnose)
        shift
        # Run this subcommand even though it references variables (like
        # electron_major, platform_mode) that are set below; we re-read what
        # we need inside _diagnose. Electron version detection happens below
        # because both _diagnose and the normal launch path need it.
        _diagnose_requested=1
        ;;
esac

# The two blocks below write to disk (a per-profile binary refresh can copy
# ~200 MB into ~/.local/lib; the AppImage integration writes a .desktop file
# and an icon). They sit AFTER the subcommand case so --help and the other
# early-exit subcommands never run them, and they skip --diagnose, which is
# deferred past this point but is a read-only report as well.

# ---------------------------------------------------------------------------
# Per-profile binary maintenance (runs once per launch, named profiles only)
# ---------------------------------------------------------------------------

# Auto-heal stale per-profile installs after package upgrades or NixOS rebuilds.
# Also refresh ELECTRON_BIN if path discovery had to fall back to the canonical
# (e.g. dangling per-profile from a moved Nix store path) - we want the next
# launch step to use the freshly materialised per-profile binary.
# The AppImage never uses a per-profile binary (see _refresh_profile_binary_if_stale).
if [[ -z "${_diagnose_requested:-}" && -n "$profile_suffix" && -z "${CLAUDE_APPIMAGE_PATH:-}" ]]; then
    _refresh_profile_binary_if_stale || true
    _profile_bin="$HOME/.local/lib/claude-desktop/${APP_ID}${profile_suffix}"
    if [[ -x "$_profile_bin" ]]; then
        ELECTRON_BIN="$_profile_bin"
    elif [[ "$ELECTRON_BIN" == "$_profile_bin" ]]; then
        # The per-profile binary was chosen during resolution but is not usable
        # now. Launching it would exec a path that is not there, so fall back to
        # the canonical binary: the profile keeps its isolated state and its
        # window identity (that follows the per-profile .desktop, not the binary).
        ELECTRON_BIN=''
        for candidate in "/usr/lib/claude-desktop/${APP_ID}" "/usr/lib/claude-desktop-bin/${APP_ID}"; do
            [[ -x "$candidate" ]] && { ELECTRON_BIN="$candidate"; break; }
        done
        if [[ -n "$ELECTRON_BIN" ]]; then
            echo >&2 "claude-desktop: per-profile binary unavailable, using $ELECTRON_BIN for this launch"
            log "per-profile binary unavailable; falling back to $ELECTRON_BIN"
        fi
    fi

    # Hint for --profile=NAME without --create-profile: state is isolated, but
    # there is no per-profile binary, menu entry or claude-desktop-NAME
    # shortcut. (Without the per-profile .desktop file the window keeps the
    # shared com.anthropic.Claude app_id / WM_CLASS; --create-profile writes it.)
    # Suppress with CLAUDE_PROFILE_QUIET=1.
    if [[ ! -e "$_profile_bin" && -z "${CLAUDE_PROFILE_QUIET:-}" ]]; then
        echo >&2 "claude-desktop: profile '$CLAUDE_PROFILE' has isolated state but no menu entry or claude-desktop-$CLAUDE_PROFILE shortcut."
        echo >&2 "  To add them:"
        echo >&2 "    claude-desktop --create-profile=$CLAUDE_PROFILE"
        echo >&2 "  (suppress this message with CLAUDE_PROFILE_QUIET=1)"
    fi
fi

# Bring the launcher-written per-profile .desktop in step with the window
# identity: a file made before the per-profile app_id existed still says
# StartupWMClass=com.anthropic.Claude, which no longer matches the profile's
# windows on X11. Rewrites only that line, only in the exact file --create-profile
# writes (recognised by its Exec= carrying --profile=<this profile>), and never
# creates a file. Pure bash on the common path (no process when nothing needs
# changing); never fails the launch.
_heal_profile_wmclass() {
    local dir f line has_wm has_exec tmp cr
    local seen=""
    for dir in "$HOME/.local/share/applications" "${XDG_DATA_HOME:-}/applications"; do
        [[ "$dir" == "/applications" || "$seen" == *"|$dir|"* ]] && continue
        seen+="|$dir|"
        f="$dir/${DESKTOP_ID}.desktop"
        [[ -f "$f" && ! -L "$f" && -w "$f" ]] || continue
        has_wm=""
        has_exec=""
        while IFS= read -r line || [[ -n "$line" ]]; do
            if [[ "$line" == StartupWMClass=* && "${line%$'\r'}" != "StartupWMClass=${DESKTOP_ID}" ]]; then has_wm=1; fi
            [[ "$line" == Exec=*" --profile=${CLAUDE_PROFILE} "* || "$line" == Exec=*" --profile=${CLAUDE_PROFILE}" ]] && has_exec=1
        done < "$f"
        [[ -n "$has_wm" && -n "$has_exec" ]] || continue
        tmp="$f.tmp.$$"
        if { : > "$tmp"; } 2>/dev/null; then
            while IFS= read -r line || [[ -n "$line" ]]; do
                if [[ "$line" == StartupWMClass=* ]]; then
                    cr=""
                    [[ "$line" == *$'\r' ]] && cr=$'\r'
                    printf 'StartupWMClass=%s%s\n' "${DESKTOP_ID}" "$cr"
                else
                    printf '%s\n' "$line"
                fi
            done < "$f" > "$tmp" 2>/dev/null || { rm -f "$tmp"; continue; }
            chmod --reference="$f" "$tmp" 2>/dev/null || true
            if mv -f "$tmp" "$f" 2>/dev/null; then
                log "profile .desktop: StartupWMClass -> ${DESKTOP_ID} ($f)"
            else
                rm -f "$tmp"
            fi
        fi
    done
    return 0
}
if [[ -z "${_diagnose_requested:-}" && -n "$profile_suffix" && -z "${CLAUDE_APPIMAGE_PATH:-}" ]]; then
    _heal_profile_wmclass || true
fi

# ---------------------------------------------------------------------------
# AppImage auto-integration (protocol handler + menu entry)
# ---------------------------------------------------------------------------
if [[ -z "${_diagnose_requested:-}" && -n "${CLAUDE_APPIMAGE_PATH:-}" ]]; then
    _appimage_integrate quiet || true
fi

# ---------------------------------------------------------------------------
# Electron version detection
# ---------------------------------------------------------------------------
# Used below to decide whether native Wayland + GlobalShortcutsPortal is safe.
# electron/electron#49806 is a DBus signal-signature bug that causes global
# shortcuts to register but never deliver Activated events. Fix (#49842) was
# backported to 40.x and 41.x, not to 39.

electron_major=0
_electron_real="$ELECTRON_BIN"
[[ $_electron_real == electron ]] && _electron_real="$(command -v electron 2>/dev/null || true)"
if [[ -n $_electron_real ]]; then
    _version_file="$(dirname "$_electron_real")/version"
    if [[ -r $_version_file ]]; then
        electron_major=$(awk -F. 'NR==1{sub(/^v/,"",$1); print $1+0; exit}' "$_version_file" 2>/dev/null || echo 0)
    fi
    # Fall back to asking Electron itself (slightly slower, always works)
    if (( electron_major == 0 )); then
        electron_major=$("$_electron_real" --version 2>/dev/null | awk -F. 'NR==1{sub(/^v/,"",$1); print $1+0; exit}' || echo 0)
    fi
fi

# ---------------------------------------------------------------------------
# Display check
# ---------------------------------------------------------------------------

# --diagnose is exempt: it is deferred to after this point (it needs
# platform_mode and electron_major), and it is the one subcommand people run
# over SSH or from a VT precisely because the GUI will not come up.
if [[ -z "${_diagnose_requested:-}" && -z "${DISPLAY:-}" && -z "${WAYLAND_DISPLAY:-}" ]]; then
    echo >&2 'claude-desktop: No display server detected.'
    echo >&2 'Both $DISPLAY and $WAYLAND_DISPLAY are unset.'
    echo >&2 'Run from within an X11 or Wayland session, not a TTY.'
    exit 1
fi

# ---------------------------------------------------------------------------
# Wayland / X11 detection
# ---------------------------------------------------------------------------
# Default: native Wayland on Wayland sessions, X11 on X11 sessions. Native
# Wayland uses xdg-desktop-portal's GlobalShortcuts API (implemented on GNOME,
# KDE, Hyprland).
#
# Known breakage: Electron <40 has a DBus signal-signature bug
# (electron/electron#49806, fixed in #49842 backported to 40.x/41.x). Global
# shortcuts register but Activated events never reach the app. We emit a loud
# warning to nudge users to upgrade instead of silently masking it with
# XWayland.
#
# Escape hatch: CLAUDE_USE_XWAYLAND=1 still forces XWayland for users who
# can't update Electron.
#
# Sets platform_mode to x11, wayland or xwayland. XWayland is only possible
# when an X server is actually there, and $DISPLAY is the one honest signal for
# that - not the compositor's name. Niri has no built-in XWayland but runs
# xwayland-satellite, which exports DISPLAY; a compositor without any XWayland
# leaves it unset, and --ozone-platform=x11 with no DISPLAY opens no window.
_resolve_platform_mode() {
    platform_mode=x11
    [[ -n "${WAYLAND_DISPLAY:-}" ]] || return 0
    platform_mode=wayland
    if [[ "${CLAUDE_USE_XWAYLAND:-}" == '1' ]]; then
        if [[ -n "${DISPLAY:-}" ]]; then
            platform_mode=xwayland
        else
            log 'CLAUDE_USE_XWAYLAND=1 ignored: DISPLAY is unset, so there is no XWayland server (on Niri, start xwayland-satellite)'
        fi
    fi
}

# A compositor started from a TTY (sway, Hyprland, niri run by hand or from a
# login shell) often leaves XDG_SESSION_TYPE=tty, or unset, while
# WAYLAND_DISPLAY is live. The app and its Computer Use backends read
# XDG_SESSION_TYPE to pick a Wayland or X11 path, so align it with the socket
# that is actually there. An explicit x11 is left alone.
_normalize_session_type() {
    [[ -n "${WAYLAND_DISPLAY:-}" ]] || return 0
    case "${XDG_SESSION_TYPE:-}" in
        wayland|x11) return 0 ;;
    esac
    log "XDG_SESSION_TYPE='${XDG_SESSION_TYPE:-}' with WAYLAND_DISPLAY set: exporting XDG_SESSION_TYPE=wayland"
    export XDG_SESSION_TYPE=wayland
}

_cdb_raw_session_type="${XDG_SESSION_TYPE:-}"  # for --diagnose
_normalize_session_type
platform_mode=x11
_resolve_platform_mode
if [[ "$platform_mode" != x11 ]] && (( electron_major > 0 && electron_major < 40 )); then
    warn_msg="Electron $electron_major has a broken GlobalShortcutsPortal (electron/electron#49806, fixed in 40+/41+). Global hotkeys will only work when Claude Desktop has focus. Update your Electron package; Arch: sudo pacman -Syu electron. Escape hatch if you can't update: CLAUDE_USE_XWAYLAND=1."
    log "$warn_msg"
    echo >&2 "claude-desktop: $warn_msg"
fi

# ---------------------------------------------------------------------------
# Build Electron arguments
# ---------------------------------------------------------------------------

# Titlebar mode: the launcher only carries an explicitly expressed intent.
#
# Both modes are also Settings -> Extra -> Community toggles, persisted as
# `nativeTitlebar` / `noWindowControls` in <userData>/claude-desktop-extra.json
# (the .jsonc variant wins and locks them). The BrowserWindow patch reads those
# keys itself, from the userData dir the app actually uses, so the launcher does
# not resolve them at all: it passes on `--native-titlebar` /
# `--no-window-controls` and the two environment variables, and nothing else.
#
# The launcher used to read that config too, in order to derive the env vars and
# from them three Chromium arguments. All three are gone from the bundled
# Electron 44 - `--disable-features=CustomTitlebar`,
# `--enable-features=WaylandWindowDecorations` and ELECTRON_USE_SYSTEM_TITLE_BAR
# are not switch, feature or variable names it knows, so they had stopped doing
# anything. What actually opens the native window is `frame:true` in
# patches/linux/fix_native_frame.nim, decided app-side. Reading the config here
# bought nothing and cost a real bug: it read the 1p dir unconditionally, so a
# 3p deployment (userData relocated to <userData>-3p) had its saved switch
# ignored. Leaving the decision entirely to the app fixes that.
#
# An explicitly set env var (or the CLI flag, which sets one) is an override in
# BOTH directions: CLAUDE_NATIVE_TITLEBAR=0 forces the mode off even when the
# saved switch is on. js/window_controls_pref.js reads the variable three-state
# to honour exactly that, and defers to the saved switch when it is unset.
_titlebar_source='CLAUDE_NATIVE_TITLEBAR=1'
_no_controls_source='CLAUDE_NO_WINDOW_CONTROLS=1'

# Echo whichever of the requested keys resolves to boolean true across the two
# config files, $1 (.jsonc) then $2 (.json). The merge is PER KEY, not per file:
# .jsonc wins for a key it defines and .json supplies the rest, which is exactly
# what js/window_controls_pref.js does and what the .jsonc header documents.
# Picking the first file that merely EXISTS was wrong - the .jsonc template ships
# with the app, so its presence hid every switch the Extra panel had written to
# .json. Degrades silently to "no keys": no python3, an unreadable file and
# malformed JSON are all treated as absent, because a broken config file must
# never stop the app from starting. Always returns 0 so `set -e` cannot trip.
_cdb_extra_true_keys() {
    local _jsonc="$1" _json="$2"
    shift 2
    command -v python3 >/dev/null 2>&1 || return 0
    python3 - "$_jsonc" "$_json" "$@" 2>/dev/null <<'PY' || true
import json, sys

paths, keys = sys.argv[1:3], sys.argv[3:]
raws = []
for path in paths:
    if not path:
        raws.append("")
        continue
    try:
        with open(path, encoding="utf-8") as fh:
            raws.append(fh.read())
    except OSError:
        raws.append("")

# Strip // and /* */ comments so the .jsonc variant parses, skipping anything
# inside a string literal so a URL or a Windows path is left intact.
def strip_comments(raw):
    out, i, n, in_str = [], 0, len(raw), False
    while i < n:
        c = raw[i]
        if in_str:
            out.append(c)
            if c == "\\" and i + 1 < n:
                out.append(raw[i + 1])
                i += 2
                continue
            if c == '"':
                in_str = False
            i += 1
        elif c == '"':
            in_str = True
            out.append(c)
            i += 1
        elif c == "/" and i + 1 < n and raw[i + 1] == "/":
            while i < n and raw[i] != "\n":
                i += 1
        elif c == "/" and i + 1 < n and raw[i + 1] == "*":
            i += 2
            while i + 1 < n and not (raw[i] == "*" and raw[i + 1] == "/"):
                i += 1
            i += 2
        else:
            out.append(c)
            i += 1
    return "".join(out)


def parse(raw):
    if not raw:
        return {}
    try:
        data = json.loads(strip_comments(raw))
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


# Index 0 is the .jsonc and wins for any key it defines; index 1 is the .json.
layers = [parse(r) for r in raws]

# `is True` on purpose: only a real JSON `true` counts. The string "true" and
# the number 1 are NOT on, so a hand-edited config cannot half-enable a mode
# here while the app's own boolean read says off.
for key in keys:
    for layer in layers:
        if isinstance(layer.get(key), bool):
            if layer[key] is True:
                print(key)
            break

PY
    return 0
}

# Both files, resolved in THIS shell so the diagnostic can name them (a
# subshell's assignments would be lost). Neither is required.
_cdb_extra_jsonc=''
_cdb_extra_json=''
[[ -f "$config_dir/claude-desktop-extra.jsonc" && -r "$config_dir/claude-desktop-extra.jsonc" ]] \
    && _cdb_extra_jsonc="$config_dir/claude-desktop-extra.jsonc"
[[ -f "$config_dir/claude-desktop-extra.json" && -r "$config_dir/claude-desktop-extra.json" ]] \
    && _cdb_extra_json="$config_dir/claude-desktop-extra.json"
_cdb_extra_src="${_cdb_extra_jsonc:-$_cdb_extra_json}"

_cdb_extra_keys=' '
if [[ -n "$_cdb_extra_jsonc" || -n "$_cdb_extra_json" ]]; then
    _cdb_extra_keys=" $(_cdb_extra_true_keys "$_cdb_extra_jsonc" "$_cdb_extra_json" \
        nativeTitlebar noWindowControls | tr '\n' ' ')"
fi

# The saved switches are NOT turned into env vars here - the app reads them
# itself, from the right userData dir. They are resolved only so --diagnose can
# report what is stored alongside what is forced.
_saved_native=''
_saved_no_controls=''
case "$_cdb_extra_keys" in *' nativeTitlebar '*)  _saved_native=1 ;; esac
case "$_cdb_extra_keys" in *' noWindowControls '*) _saved_no_controls=1 ;; esac

# Titlebar modes are mutually exclusive and the native frame wins. Enforced
# app-side too (fix_native_frame.nim's bare mode tests !NATIVE_ON), so this only
# keeps the launcher's own arguments and logging self-consistent.
if [[ "${CLAUDE_NATIVE_TITLEBAR:-}" == '1' && "${CLAUDE_NO_WINDOW_CONTROLS:-}" == '1' ]]; then
    log "Titlebar: native ($_titlebar_source) and no window controls ($_no_controls_source) are mutually exclusive; using native"
    unset CLAUDE_NO_WINDOW_CONTROLS
    _no_controls_source=''
fi

ELECTRON_ARGS=()

# Titlebar mode: integrated (default) vs bare (frameless, no controls) vs
# native (opt-out). All three are BrowserWindow decisions made app-side; the
# launcher only logs which one an explicit flag or variable asked for.
#
# Chromium collapses duplicate switches into a map where the LAST one wins, so
# every feature name has to go through these two lists and be emitted once. The
# launcher used to pass two separate --disable-features= on a Wayland + native
# titlebar launch, and only ordering luck decided that the survivor was the
# Vulkan workaround rather than the titlebar one - appending another
# --disable-features anywhere above would have silently cost Wayland users their
# window. User-supplied values are folded in below for the same reason.
_disable_features=()
_enable_features=()

# ---------------------------------------------------------------------------
# Flags from config file
# ---------------------------------------------------------------------------
# Read Electron/Chromium flags from a config file, one or more per line.
# Comments (# ...) and blank lines are ignored. The flags are handled exactly
# like command-line arguments placed before the real ones, so the precedence is
# launcher defaults < config file < command line: they are appended after
# ELECTRON_ARGS (Chromium's last-wins rule lets --ozone-platform= or
# --password-store= override the launcher's own choice, and an explicit
# --password-store= skips the keyring detection), --enable-features and
# --disable-features are merged with the launcher's lists below, and anything
# passed on the command line still wins over the file.
_conf="${XDG_CONFIG_HOME:-$HOME/.config}/claude-desktop-flags.conf"
if [[ -r "$_conf" ]]; then
    _conf_args=()
    while IFS= read -r _line || [[ -n "$_line" ]]; do
        _line="${_line%%#*}"
        [[ -n "${_line//[[:space:]]/}" ]] || continue
        read -r -a _words <<< "$_line"
        _conf_args+=("${_words[@]}")
    done < "$_conf"
    if (( ${#_conf_args[@]} > 0 )); then
        set -- "${_conf_args[@]}" "$@"
        log "Loaded flags from $_conf: ${_conf_args[*]}"
    fi
fi

if [[ "${CLAUDE_NATIVE_TITLEBAR:-}" == '1' ]]; then
    # No Chromium argument to add: `frame:true` in fix_native_frame.nim is what
    # opens the native window. The CustomTitlebar feature this used to disable
    # does not exist in the bundled Electron.
    log "Titlebar: native ($_titlebar_source)"
elif [[ "${CLAUDE_NO_WINDOW_CONTROLS:-}" == '1' ]]; then
    log "Titlebar: frameless, no window controls ($_no_controls_source)"
else
    log 'Titlebar: integrated (default)'
fi


# Enable Chromium Web Bluetooth so the Hardware Buddy (Nibblet BLE) in-app scan
# can enumerate devices. On macOS/Windows Web Bluetooth is on by default, but on
# Linux Chromium gates it behind the WebBluetooth Blink feature at the PROCESS
# level - a per-webContents webPreference does not turn it on, only this switch
# does (verified: without it navigator.bluetooth is undefined in the renderer;
# with it requestDevice works). Harmless for users without a Buddy - it only
# exposes the API; nothing scans until the user opens the Buddy window.
ELECTRON_ARGS+=('--enable-blink-features=WebBluetooth')

# Chromium's setuid sandbox is orthogonal to the display backend, so the
# decision is made here once rather than per session type. Every package we ship
# gives Electron a working sandbox: the .deb, .rpm and pacman packages install
# chrome-sandbox 4755 root (CI's smoke test fails the build otherwise) and the
# Nix package runs the nixpkgs electron binary, whose sandbox uses unprivileged
# user namespaces instead of a SUID helper (its wrapper must still set
# CHROME_DEVEL_SANDBOX, or Electron 44 traps with SIGILL). The AppImage is the exception - its payload is a FUSE mount, which
# cannot carry a SUID bit - so it, and only it, needs the sandbox turned off.
#
# This used to be added for EVERY Wayland and XWayland launch, which silently
# disabled the sandbox for remote claude.ai content on packages that had a
# perfectly good one. CLAUDE_DISABLE_SANDBOX=1 is the escape hatch if a session
# turns out to need it.
if [[ -n "${CLAUDE_APPIMAGE_PATH:-}" ]]; then
    log 'AppImage: adding --no-sandbox (a FUSE mount cannot carry SUID)'
    ELECTRON_ARGS+=('--no-sandbox')
elif [[ "${CLAUDE_DISABLE_SANDBOX:-}" == '1' ]]; then
    log 'Sandbox disabled by CLAUDE_DISABLE_SANDBOX=1'
    ELECTRON_ARGS+=('--no-sandbox')
fi

case $platform_mode in
    x11)
        log 'X11 session detected'
        ;;
    xwayland)
        log 'Using X11 backend via XWayland (CLAUDE_USE_XWAYLAND=1)'
        ELECTRON_ARGS+=('--ozone-platform=x11')
        ;;
    wayland)
        log 'Using native Wayland backend'
        # GlobalShortcutsPortal only. UseOzonePlatform and
        # WaylandWindowDecorations are both retired feature names that the
        # bundled Electron no longer knows - Ozone is the only path now, and
        # server-side decorations are decided by the compositor.
        _enable_features+=('GlobalShortcutsPortal')
        ELECTRON_ARGS+=('--ozone-platform=wayland')
        ELECTRON_ARGS+=('--enable-wayland-ime')
        ELECTRON_ARGS+=('--wayland-text-input-version=3')
        # On GPUs where Chromium (observed on Electron 42) brings up Vulkan - real Intel/AMD/
        # NVIDIA with a recent Mesa driver - it refuses to pair Vulkan with
        # --ozone-platform=wayland: the Wayland surface factory fails and NO window
        # is ever created (silent no-UI startup, seen on Ubuntu/GNOME Wayland).
        # Machines where Chromium never selects Vulkan (VMs, software GL) don't hit
        # this, and disabling the feature there is a harmless no-op. Chromium refuses
        # Vulkan+Wayland outright, so this removes no working render path. x11/
        # xwayland use --ozone-platform=x11 and keep Vulkan. Opt out: CLAUDE_ENABLE_VULKAN=1.
        # log line: wayland_surface_factory.cc "'--ozone-platform=wayland' is not compatible with Vulkan"
        if [[ "${CLAUDE_ENABLE_VULKAN:-}" != '1' ]]; then
            _disable_features+=('Vulkan')
            log 'Vulkan disabled for Wayland surface compatibility (set CLAUDE_ENABLE_VULKAN=1 to keep it)'
        else
            log 'Vulkan kept on Wayland (CLAUDE_ENABLE_VULKAN=1)'
        fi
        ;;
esac

# Emit exactly one switch of each kind, folding in anything the user passed so
# our entries are not silently discarded by Chromium's last-wins rule. A user
# who passed --disable-features=Foo used to drop our Vulkan workaround (no window
# on Wayland); one who passed --enable-features=Bar used to drop
# GlobalShortcutsPortal (global hotkeys stopped working, with no message).
# Folded in AND removed from the forwarded arguments: user args are appended
# after ELECTRON_ARGS, so leaving the original in place would let it win the
# last-wins race again and undo the merge we just did.
_user_args=()
for _uarg in "$@"; do
    case "$_uarg" in
        --disable-features=*) IFS=',' read -ra _uf <<< "${_uarg#*=}"; _disable_features+=("${_uf[@]}") ;;
        --enable-features=*)  IFS=',' read -ra _uf <<< "${_uarg#*=}"; _enable_features+=("${_uf[@]}") ;;
        *) _user_args+=("$_uarg") ;;
    esac
done
if (( ${#_user_args[@]} > 0 )); then
    set -- "${_user_args[@]}"
else
    set --
fi
_join_features() {
    local -n _arr="$1"
    local _seen=' ' _out='' _f
    for _f in ${_arr[@]+"${_arr[@]}"}; do
        [[ -z "$_f" ]] && continue
        case "$_seen" in *" $_f "*) continue ;; esac
        _seen="$_seen$_f "
        _out="${_out:+$_out,}$_f"
    done
    printf '%s' "$_out"
}
_df="$(_join_features _disable_features)"
_ef="$(_join_features _enable_features)"
[[ -n "$_df" ]] && ELECTRON_ARGS+=("--disable-features=$_df")
[[ -n "$_ef" ]] && ELECTRON_ARGS+=("--enable-features=$_ef")

# Now that platform_mode and electron_major are known, service the --diagnose
# subcommand if requested. Exits here — does not launch Electron.
if [[ -n ${_diagnose_requested:-} ]]; then
    echo "platform_mode = $platform_mode"
    echo "electron_major = $electron_major"
    # Note: CLAUDE_DISABLE_GPU flags are appended after this point, so they are
    # not reflected here; the platform/Vulkan/titlebar flags are.
    echo "electron_args = ${ELECTRON_ARGS[*]}"
    # "$@" so the credential-store section can see an explicit
    # --password-store= the caller passed alongside --diagnose.
    _diagnose "$@"
    exit 0
fi

# ---------------------------------------------------------------------------
# GPU compositing fallback
# ---------------------------------------------------------------------------
# Some GPU/driver combinations (notably GBM buffer creation failures on
# Wayland, common on Fedora KDE) cause a blank white window.
# See: https://github.com/patrickjaja/claude-desktop-extra/issues/13

# Milder GPU workaround than disabling it outright: route rendering through
# ANGLE's GL backend instead of the native Wayland/GBM path. Some GPU +
# kernel-driver combos (e.g. Intel `xe`) abort Electron's Ozone/Wayland
# GPU-process init ("GPU process isn't usable. Goodbye.") but work fine via
# ANGLE-GL, which keeps GPU acceleration. Try this before CLAUDE_DISABLE_GPU.
case "${CLAUDE_GPU_BACKEND:-}" in
    angle-gl)
        log 'GPU backend set to ANGLE-GL (CLAUDE_GPU_BACKEND=angle-gl)'
        ELECTRON_ARGS+=('--use-gl=angle' '--use-angle=gl')
        ;;
esac

case "${CLAUDE_DISABLE_GPU:-}" in
    1|compositing)
        log 'GPU compositing disabled (CLAUDE_DISABLE_GPU)'
        ELECTRON_ARGS+=('--disable-gpu-compositing')
        ;;
    full)
        log 'GPU fully disabled (CLAUDE_DISABLE_GPU=full)'
        ELECTRON_ARGS+=('--disable-gpu')
        ;;
esac

# ---------------------------------------------------------------------------
# Password store (Secret Service keyring)
# ---------------------------------------------------------------------------
# Chromium picks its os_crypt backend from XDG_CURRENT_DESKTOP. On desktops it
# does not map to a keyring backend (Hyprland, sway, river, niri, COSMIC, ...,
# and also XFCE/LXQt, which it maps to basic_text by policy) it silently falls
# back to basic_text: safeStorage.isEncryptionAvailable() is false, OAuth
# tokens do not persist across launches, and the app tells the user to
# "install a system keyring" they may already be running. When a Secret
# Service is actually available on the session bus (owned or D-Bus
# activatable), pass --password-store=gnome-libsecret so Electron uses it.
# See issue #191.
#
# The same breakage hits KDE, which Chromium maps to kwallet unconditionally:
# when KWallet is switched off (kwalletrc Enabled=false) or not installed, that
# backend yields no encryption either, and users running gnome-keyring as their
# Secret Service under Plasma have to sign in again after every reboot. So KDE
# only counts as keyring-native when kwalletd actually answers on the bus.
#
# One-time side effect on machines previously on basic_text:
# data encrypted with the old hardcoded key cannot be read after the switch,
# so the first launch may require signing in again.
#
#   CLAUDE_PASSWORD_STORE=<value>  force --password-store=<value>
#   CLAUDE_PASSWORD_STORE=auto     disable detection (Chromium's own choice)
#   an explicit --password-store=... argument always wins (detection skipped)
#
# The probes and the decision itself live near the top of this file, next to
# _diagnose(), so that --diagnose can report the very same answer this block
# acts on rather than a second implementation of the same rules.

_pw_store_explicit=''
for _arg in "$@"; do
    if [[ "$_arg" == --password-store=* ]]; then
        _pw_store_explicit=1
        break
    fi
done
if [[ -z "$_pw_store_explicit" ]]; then
    case "${CLAUDE_PASSWORD_STORE:-}" in
        '')
            _pw_store_detect
            [[ -n "$_pw_note" ]] && log "$_pw_note"
            case "$_pw_state" in
                libsecret)
                    log "$_pw_detail"
                    ELECTRON_ARGS+=('--password-store=gnome-libsecret')
                    ;;
                none)
                    # Chromium then falls back to basic_text, which yields no
                    # usable key: safeStorage reports encryption unavailable and
                    # the sign-in is not persisted, so the app goes through
                    # /login on every start. Say so here - the silence was the
                    # reason this state could not be told apart from a probe
                    # that never ran.
                    log "$_pw_detail"
                    ;;
            esac
            ;;
        auto)
            # Opt-out: let Chromium's own detection run unmodified.
            ;;
        *)
            log "Password store forced via CLAUDE_PASSWORD_STORE=${CLAUDE_PASSWORD_STORE}"
            ELECTRON_ARGS+=("--password-store=${CLAUDE_PASSWORD_STORE}")
            ;;
    esac
fi

# ---------------------------------------------------------------------------
# Environment variables
# ---------------------------------------------------------------------------

export ELECTRON_FORCE_IS_PACKAGED=true
# Marks the app's own second process that shows the Quick write bar on GNOME. The app
# starts that one itself, not through this script: here it can only be a stray, and
# the app would then end at once without a window.
unset CDB_QW_HUD_HOST

# Fonts: a FONTCONFIG_FILE / FONTCONFIG_PATH / FONTCONFIG_SYSROOT that points
# nowhere (a stale shell profile, a toolchain env) leaves Chromium's renderers
# without a single system font. claude.ai text still renders (web fonts), but
# the Quick Entry bar comes up empty and drops typing, and code in transcripts
# collapses (#281, #282). Drop such a value for the app and say so; a usable
# value is passed through untouched.
for _fc_var in FONTCONFIG_FILE FONTCONFIG_PATH FONTCONFIG_SYSROOT; do
    if ! _fontconfig_var_usable "$_fc_var"; then
        log "$_fc_var=${!_fc_var} points to a missing path: unset for the app (fontconfig would find no fonts; Quick Entry and code rendering break)"
        unset "$_fc_var"
    fi
done
if command -v fc-match &>/dev/null && [[ -z "$(fc-match sans-serif 2>/dev/null || true)" ]]; then
    log 'fontconfig finds no fonts in this session (fc-match sans-serif is empty): Quick Entry will show an empty bar and code in transcripts will collapse - run claude-desktop --diagnose'
fi
# Private font cache (see _fontconfig_private_config). An explicit FONTCONFIG_*
# from the user or a distro wrapper wins; CLAUDE_PRIVATE_FONT_CACHE=0 opts out.
if [[ "${CLAUDE_PRIVATE_FONT_CACHE:-1}" != 0 && -z "${FONTCONFIG_FILE:-}${FONTCONFIG_PATH:-}${FONTCONFIG_SYSROOT:-}" ]]; then
    _fc_dir="${XDG_CACHE_HOME:-$HOME/.cache}/claude-desktop/fontconfig"
    _fc_had="$([[ -f "$_fc_dir/fonts.conf" ]] && echo 1 || echo 0)"
    if _fc_conf="$(_fontconfig_private_config /etc/fonts/fonts.conf "$_fc_dir")"; then
        export FONTCONFIG_FILE="$_fc_conf"
        [[ "$_fc_had" == 1 ]] || log "private font cache: $_fc_conf generated from /etc/fonts/fonts.conf, cache in $_fc_dir/cache (first start rescans the fonts once)"
    else
        log "private font cache: could not generate $_fc_dir/fonts.conf from /etc/fonts/fonts.conf - the app uses the shared fontconfig cache"
    fi
fi

# Pass through CLAUDE_NATIVE_TITLEBAR if set (env var, not just --flag)
if [[ -n "${CLAUDE_NATIVE_TITLEBAR:-}" ]]; then
    export CLAUDE_NATIVE_TITLEBAR
fi

# Pass through CLAUDE_NO_WINDOW_CONTROLS if set (env var, not just --flag)
if [[ -n "${CLAUDE_NO_WINDOW_CONTROLS:-}" ]]; then
    export CLAUDE_NO_WINDOW_CONTROLS
fi


# Tell the app which launcher started it, so the XDG autostart entry written by
# the "Start at login" toggle points back HERE instead of at the bundled Electron
# binary. Upstream builds that entry from process.execPath
# (/usr/lib/claude-desktop/claude), which would start the login instance with
# none of the setup below: no --ozone-platform=wayland (XWayland instead of
# native Wayland), no GlobalShortcutsPortal feature flag, no PATH repair (Cowork
# cannot find qemu), no --password-store, no systemd scope (the portal identity
# that persists Computer Use grants), and for a named profile no --user-data-dir.
# patches/linux/fix_startup_settings.nim (P4) reads this, and re-adds
# --profile=<name> from CLAUDE_PROFILE.
# _resolve_launcher_self keeps a wrapper-set CLAUDE_LAUNCHER (Nix) and prefers
# the .AppImage file over its ephemeral mount point.
if _cdb_launcher_self="$(_resolve_launcher_self "$0")"; then
    export CLAUDE_LAUNCHER="$_cdb_launcher_self"
else
    log "cannot resolve own path ($0); autostart entry will fall back to the Electron binary"
fi

# ---------------------------------------------------------------------------
# SingletonLock cleanup
# ---------------------------------------------------------------------------
# Electron's requestSingleInstanceLock() silently quits if the lock is held.
# A stale lock from a crash blocks all launches with no error message.
# The lock is a symlink whose target encodes "hostname-PID".

# When a profile is active, redirect Electron's userData away from the default
# ~/.config/Claude. This is what isolates SingletonLock, logins, logs, etc.
# For the default profile, omit the flag so behavior is byte-identical to v1.
if [[ -n "$profile_suffix" ]]; then
    mkdir -p "$config_dir"
    ELECTRON_ARGS+=("--user-data-dir=$config_dir")
fi

# Both userData dirs, because a 3p deployment (an inferenceProvider in
# managed-settings.json) makes upstream relocate userData to the `-3p` suffix -
# and a stale lock there blocks every launch just as silently. The
# --reload-theme probe above already walks the same pair.
for lock_file in "$config_dir/SingletonLock" "${config_dir}-3p/SingletonLock"; do
    [[ -L "$lock_file" ]] || continue
    lock_target="$(readlink "$lock_file" 2>/dev/null)" || true
    lock_pid="${lock_target##*-}"
    if [[ "$lock_pid" =~ ^[0-9]+$ ]] && ! kill -0 "$lock_pid" 2>/dev/null; then
        rm -f "$lock_file"
        log "Removed stale SingletonLock (PID $lock_pid no longer running): $lock_file"
    fi
done

# ---------------------------------------------------------------------------
# Launch
# ---------------------------------------------------------------------------

# Hard check: Electron auto-loads the exe-adjacent resources/app.asar. Runs
# after the per-profile refresh so a just-repaired symlink farm passes.
APP_ASAR="$(dirname "$ELECTRON_BIN")/resources/app.asar"
if [[ ! -f "$APP_ASAR" ]]; then
    echo >&2 "claude-desktop: resources/app.asar not found next to $ELECTRON_BIN"
    echo >&2 '  The install is incomplete or the per-profile resources symlink is broken.'
    echo >&2 '  Reinstall the package, or recreate the profile with --create-profile.'
    exit 1
fi

log "Launching: $ELECTRON_BIN (auto-loads $APP_ASAR) ${ELECTRON_ARGS[*]} $*"

# Launch inside a named systemd user scope. The scope name (cgroup,
# app-${DESKTOP_ID}-PID.scope) is the identity signal xdg-desktop-portal uses to
# resolve us back to our .desktop. By the freedesktop convention the middle
# token is the application id == .desktop basename, so it must be DESKTOP_ID
# ("com.anthropic.Claude"), NOT APP_ID ("claude"). The reverse-DNS id (with dots)
# is what lets the portal persist Computer Use grants on KDE; the scope unit
# app-com.anthropic.Claude-PID.scope follows the same convention Flatpak/GNOME use.
# This is separate from the window app_id / X11 WM_CLASS ("claude-desktop", from
# the app's desktopName); that dock-icon match uses StartupWMClass / the .desktop
# filename instead. APP_ID remains only the cosmetic Electron binary basename.
# Fall back to direct exec in environments without user systemd (rare).
# Three gates: explicit opt-out, binary present, runtime dir set, and the
# user-systemd private socket actually reachable. The last check matters in
# sandboxes (bwrap, distrobox, some container setups) where `systemd-run`
# exists but the socket is filtered: without the probe we would `exec` into
# systemd-run and die there, with no fallback. See issue #89.
# Detach from the controlling terminal when we are a BACKGROUND job on one.
#
# Sessions started with startx/xinit rather than a display manager run the
# whole desktop on a VT: xfce4-session and everything it spawns inherit
# ctty=/dev/ttyN and the session's process group, which is not the terminal's
# foreground group (that stays with the startx shell).
#
# The app's Claude Code integration harvests the user environment by spawning
# an INTERACTIVE login shell (bash -l -i -c '... env'). Bash's job-control
# init sees it is not in the foreground process group of its controlling
# terminal, and raises SIGTTIN against its whole PROCESS GROUP - the group it
# inherited from us. On a startx session that group is the entire desktop, so
# xfce4-session, xfwm4, xfce4-panel, xfdesktop and the rest all enter state T
# and the desktop appears frozen. Xorg is a child of xinit in a different
# group and keeps running, which is why the pointer still moves and VT
# switching still works while nothing else responds; recovery needs an
# external SIGCONT or killing X. Observed on XFCE + startx: main process
# blocked 17-55s per launch, then "[CCD] Shell environment extraction timed
# out". Launching the same binary from a terminal was always fine.
#
# setsid puts us in a new session with NO controlling terminal and a fresh,
# ORPHANED process group; POSIX requires stop signals sent to an orphaned
# process group to be discarded, so the spawned shell just turns job control
# off and returns. Redirecting the inherited tty fds away as well keeps
# isatty(stderr) false, so bash does not attempt job control at all.
#
# Deliberately a no-op for foreground launches: a terminal launch has
# tpgid == pgid and keeps its stdio, live output and Ctrl-C untouched.
# CLAUDE_KEEP_TTY=1 forces the old behaviour.
_needs_tty_detach() {
    local _pgid _tpgid
    _pgid=$(ps -o pgid= -p $$ 2>/dev/null | tr -d ' ')
    _tpgid=$(ps -o tpgid= -p $$ 2>/dev/null | tr -d ' ')
    # tpgid is -1 with no controlling terminal, and equals pgid when we are the
    # foreground job. Neither case can raise SIGTTIN, so leave them alone.
    [[ -n "$_pgid" && -n "$_tpgid" && "$_tpgid" != '-1' && "$_tpgid" != "$_pgid" ]]
}

_setsid=()
if [[ "${CLAUDE_KEEP_TTY:-}" != '1' ]] && _needs_tty_detach; then
    if command -v setsid &>/dev/null; then
        _setsid=(setsid)
        log "background job on a controlling terminal: detaching via setsid, stdio -> $STDIO_LOG"
        # A failed redirect on `exec` terminates a non-interactive shell, so an
        # unwritable stdout.log would stop the launch outright. Fall back to
        # /dev/null: losing the app's output is survivable, not starting is not.
        if ! { exec </dev/null >>"$STDIO_LOG" 2>&1; } 2>/dev/null; then
            exec </dev/null >/dev/null 2>&1
        fi
    else
        log 'WARNING: background job on a controlling terminal but setsid is missing (util-linux); the app env extraction can SIGTTIN the whole session process group'
    fi
fi

if [[ "${CLAUDE_DISABLE_SYSTEMD_SCOPE:-}" != '1' ]] \
    && command -v systemd-run &>/dev/null \
    && [[ -n "${XDG_RUNTIME_DIR:-}" ]] \
    && [[ -S "${XDG_RUNTIME_DIR}/systemd/private" ]]; then
    exec "${_setsid[@]}" systemd-run --user --scope --quiet \
        --unit="app-${DESKTOP_ID}-$$.scope" \
        --description='Claude Desktop' \
        --setenv="PATH=${_claude_path}" \
        -- "$ELECTRON_BIN" "${ELECTRON_ARGS[@]}" "$@"
fi
log 'systemd user scope unavailable (binary missing, socket unreachable, or CLAUDE_DISABLE_SYSTEMD_SCOPE=1): launching without scope; xdg-desktop-portal may fail to identify the app'
exec "${_setsid[@]}" "$ELECTRON_BIN" "${ELECTRON_ARGS[@]}" "$@"
