#!/usr/bin/env bash
# auto-update-bridges.sh - the Computer Use bridge repositories in the update job of auto-update.yml.
#
# Usage: auto-update-bridges.sh <subcommand> [args]
#   clone <dir> <bases.tsv>   clone every repository of .github/auto-update-bridges.txt over https
#                             (no credential) into <dir>/<name> on branch main; write "<name>\t<sha>"
#                             per repository to <bases.tsv>
#   redirect <dir>            git config --global: https://github.com/<owner>/<crate>[.git] resolves to
#                             the local clone <dir>/<crate>, so a bridge can pin an unpushed crate
#                             commit (cargo needs CARGO_NET_GIT_FETCH_WITH_CLI=true to honour it)
#   check <dir>               smoke check: cargo, rustfmt, clippy present; every clone exists on main
#   changed <dir> <bases.tsv> print the names with commits ahead of their base, in list order
#   gate <name> <dir>         run that project's own CI checks (format, clippy, tests as its ci.yml
#                             runs them) in <dir>/<name>, with DISPLAY, WAYLAND_DISPLAY and XAUTHORITY
#                             unset; exit non-zero on the first failing command
#
# Optional env: BRIDGES_LIST (default: auto-update-bridges.txt next to this script's parent dir),
#   BRIDGES_CLONE_TEMPLATE (printf template for the clone URL, default https://github.com/%s.git).
#
# No em-dash characters anywhere.
set -euo pipefail
shopt -s inherit_errexit

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BRIDGES_LIST="${BRIDGES_LIST:-$HERE/../auto-update-bridges.txt}"
CLONE_TEMPLATE="${BRIDGES_CLONE_TEMPLATE:-https://github.com/%s.git}"

die() { echo "auto-update-bridges: $*" >&2; exit 1; }

# entries: "<name> <repo> <kind>" lines, comments and blanks dropped.
entries() {
  [ -f "$BRIDGES_LIST" ] || die "no list file $BRIDGES_LIST"
  awk '!/^[ \t]*(#|$)/ { print $1, $2, $3 }' "$BRIDGES_LIST"
}

base_of() { # base_of <bases.tsv> <name>
  awk -F'\t' -v n="$2" '$1 == n { print $2; exit }' "$1"
}

cmd_clone() {
  local dir="${1:?dir}" bases="${2:?bases.tsv}" name repo kind sha
  mkdir -p "$dir"
  : >"$bases"
  while read -r name repo kind; do
    rm -rf "${dir:?}/$name"
    # Full history of main: small repositories, and bundles need the base commit.
    # shellcheck disable=SC2059
    git clone -q --single-branch --branch main "$(printf "$CLONE_TEMPLATE" "$repo")" "$dir/$name"
    sha="$(git -C "$dir/$name" rev-parse HEAD)"
    printf '%s\t%s\n' "$name" "$sha" >>"$bases"
    echo "cloned $repo ($kind) at $sha"
  done < <(entries)
}

cmd_redirect() {
  local dir="${1:?dir}" name repo kind
  dir="$(cd "$dir" && pwd)"
  while read -r name repo kind; do
    [ "$kind" = crate ] || continue
    # Both spellings: git uses the longest matching insteadOf prefix, so the
    # ".git" form never ends up as "<clone>.git".
    git config --global "url.$dir/$name.insteadOf" "https://github.com/$repo"
    git config --global --add "url.$dir/$name.insteadOf" "https://github.com/$repo.git"
    echo "redirect: https://github.com/$repo -> $dir/$name"
  done < <(entries)
}

cmd_check() {
  local dir="${1:?dir}" name repo kind rc=0
  cargo --version
  cargo fmt --version
  cargo clippy --version
  while read -r name repo kind; do
    if [ "$(git -C "$dir/$name" rev-parse --abbrev-ref HEAD 2>/dev/null)" = main ]; then
      echo "ok: $dir/$name ($repo, $kind) at $(git -C "$dir/$name" rev-parse --short HEAD)"
    else
      echo "MISSING: $dir/$name ($repo)" >&2
      rc=1
    fi
  done < <(entries)
  return "$rc"
}

cmd_changed() {
  local dir="${1:?dir}" bases="${2:?bases.tsv}" name repo kind base
  while read -r name repo kind; do
    base="$(base_of "$bases" "$name")"
    [ -n "$base" ] && [ -d "$dir/$name/.git" ] || continue
    if [ "$(git -C "$dir/$name" rev-list --count "$base..HEAD" 2>/dev/null || echo 0)" -gt 0 ]; then
      echo "$name"
    fi
  done < <(entries)
}

# run <command...>: echo, then run with the display variables removed; exit (the gate's subshell)
# with the command's code when it fails (errexit does not apply inside a "( ... ) || rc=$?").
run() {
  local rc=0
  echo "+ $*"
  env -u DISPLAY -u WAYLAND_DISPLAY -u XAUTHORITY "$@" || rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "[gate] failed with exit $rc: $*"
    exit "$rc"
  fi
}

# The commands of each project's .github/workflows/ci.yml jobs "lint" and "build" (format check,
# clippy, tests; the musl target where that CI builds musl). The end-to-end jobs that need a
# display server (headless sway, Xvfb, live AT-SPI) are not part of the gate.
cmd_gate() {
  local name="${1:?name}" dir="${2:?dir}" musl clone wt rc=0
  musl="$(uname -m)-unknown-linux-musl"
  clone="$(cd "$dir/$name" && pwd)"
  # The committed head is what gets pushed, so the gate checks exactly that: a detached worktree
  # of HEAD (uncommitted leftovers in the clone do not count), sharing the clone's target dir.
  wt="$(mktemp -d)"
  git -C "$clone" worktree add -q --detach "$wt/$name" HEAD
  # The tests' temp files go to a private tmpfs dir when there is one: on the container's
  # overlayfs /tmp a freed inode number comes back at once, which fails kwin-portal-bridge's
  # only_the_socket_this_daemon_bound_is_removed (it tells files apart by device and inode).
  local tmpd=""
  if [ "$(stat -f -c %T /dev/shm 2>/dev/null)" = tmpfs ] && [ -w /dev/shm ]; then
    tmpd="$(mktemp -d /dev/shm/bridge-gate.XXXXXX)"
  fi
  (
    cd "$wt/$name"
    export CARGO_TARGET_DIR="$clone/target" CARGO_TERM_COLOR=never CARGO_NET_GIT_FETCH_WITH_CLI=true
    [ -z "$tmpd" ] || export TMPDIR="$tmpd"
    gate_commands "$name" "$musl"
  ) || rc=$?
  git -C "$clone" worktree remove --force "$wt/$name" || true
  rm -rf "$wt" ${tmpd:+"$tmpd"}
  return "$rc"
}

gate_commands() {
  local name="$1" musl="$2"
  echo "gate $name at $(git rev-parse HEAD)"
  run cargo fmt --all -- --check
  case "$name" in
    cu-abort-watch | x11-bridge | wlroots-bridge)
      run cargo clippy --all-targets --locked -- -D warnings
      run cargo test --locked --target "$musl"
      ;;
    cu-atspi)
      run cargo clippy --all-targets --locked -- -D warnings
      run cargo clippy --all-targets --all-features --locked -- -D warnings
      run cargo test --all-features --locked --target "$musl"
      ;;
    cu-overlay)
      run cargo clippy --all-targets --locked -- -D warnings
      run cargo clippy --all-targets --locked --no-default-features -- -D warnings
      run cargo clippy --all-targets --locked --features x11 -- -D warnings
      run cargo clippy --all-targets --locked --no-default-features --features x11 -- -D warnings
      run cargo test --locked --target "$musl"
      run cargo test --locked --no-default-features --target "$musl"
      run cargo test --locked --features x11 --target "$musl"
      ;;
    gnome-bridge)
      run cargo clippy --all-targets --locked -- -D warnings
      run cargo test --locked
      ;;
    kwin-portal-bridge)
      run cargo clippy --all-targets --all-features --locked -- -D warnings
      run env KPB_REQUIRE_DBUS_TESTS=1 cargo test --locked --all-features
      ;;
    *) die "no gate for '$name'" ;;
  esac
}

main() {
  local sub="${1:-}"
  [ $# -eq 0 ] || shift
  case "$sub" in
    clone) cmd_clone "$@" ;;
    redirect) cmd_redirect "$@" ;;
    check) cmd_check "$@" ;;
    changed) cmd_changed "$@" ;;
    gate) cmd_gate "$@" ;;
    *) die "usage: $0 {clone|redirect|check|changed|gate} ..." ;;
  esac
}

main "$@"
