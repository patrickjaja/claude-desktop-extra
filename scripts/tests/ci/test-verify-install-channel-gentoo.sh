#!/usr/bin/env bash
# Offline test of the gentoo channel in scripts/verify-install-channel.sh:
# the README extraction and the version rule. Installs nothing.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
# shellcheck source=../../verify-install-channel.sh
source "$ROOT/scripts/verify-install-channel.sh"
set +e

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FAILED=0

check() { # name expected actual
  if [ "$2" = "$3" ]; then echo "  [OK] $1"; else
    echo "  [FAIL] $1"; printf '    expected: %s\n    actual:   %s\n' "$2" "$3"; FAILED=1
  fi
}

verdict() { # oldest_ok installed expected -> "<rc> <first word of the output>"
  local out rc
  out="$(OLDEST_OK="$1" gentoo_version_verdict "$2" "$3" 2>&1)"; rc=$?
  printf '%s %s' "$rc" "${out%% *}"
}

check "plain version is pkgrel 1" 20.3155.2-1 "$(gentoo_to_release 20.3155.2)"
check "_pN is the pkgrel" 20.3155.1-5 "$(gentoo_to_release 20.3155.1_p5)"
check "ebuild revision is ignored" 20.3155.1-5 "$(gentoo_to_release 20.3155.1_p5-r2)"
gentoo_to_release '*' >/dev/null; check "no installed package is refused" 1 "$?"

check "equal" "0 " "$(verdict '' 20.3155.2-1 20.3155.2-1)"
check "behind, at the floor" "0 NOTE:" "$(verdict 20.3155.2-1 20.3155.2-1 20.3155.3-1)"
check "behind, above the floor" "0 NOTE:" "$(verdict 20.3155.1-1 20.3155.2-1 20.3155.3-1)"
check "behind and below the floor" "3 FAIL:" "$(verdict 20.3155.2-1 20.3155.1-5 20.3155.3-1)"
check "behind, no floor" "3 FAIL:" "$(verdict '' 20.3155.2-1 20.3155.3-1)"
check "behind in pkgrel only, no floor" "3 FAIL:" "$(verdict '' 20.3155.2-1 20.3155.2-2)"
check "newer" "0 NOTE:" "$(verdict '' 20.3155.3-1 20.3155.2-1)"
check "20.3155.10 is newer than 20.3155.9" "0 NOTE:" "$(verdict '' 20.3155.10-1 20.3155.9-1)"
check "20.3155.9 is behind 20.3155.10" "3 FAIL:" "$(verdict '' 20.3155.9-1 20.3155.10-1)"
check "20.3155.9 is below a 20.3155.10 floor" "3 FAIL:" "$(verdict 20.3155.10-1 20.3155.9-1 20.3155.11-1)"
check "pkgrel 10 is newer than 9" "0 NOTE:" "$(verdict '' 20.3155.2-10 20.3155.2-9)"
check "the NOTE names both versions" \
  "NOTE: gentoo installed 20.3155.2-1, expected 20.3155.3-1: the overlay follows a release by up to a day" \
  "$(OLDEST_OK=20.3155.2-1 gentoo_version_verdict 20.3155.2-1 20.3155.3-1)"

# The Gentoo README section is community text and this test gates every release:
# assert what the check needs, not the exact commands.
CMDS="$(gentoo_commands "$ROOT/README.md")"
check "README block: not empty" yes "$([ -n "$CMDS" ] && echo yes)"
check "README block: emerges the package" yes "$(grep -qE 'emerge .*app-misc/claude-desktop-extra' <<<"$CMDS" && echo yes)"
check "README block: no --ask" "" "$(grep -e '--ask' <<<"$CMDS")"
check "README block: no comments or empty lines" 0 "$(grep -cE '^[[:space:]]*(#|$)' <<<"$CMDS")"

grep -v '<a id="install-gentoo"></a>' "$ROOT/README.md" >"$TMP/no-anchor.md"
check "no anchor: nothing extracted" "" "$(gentoo_commands "$TMP/no-anchor.md")"
printf '<a id="install-gentoo"></a>\n<details>\n</details>\n```bash\nfalse\n```\n' >"$TMP/no-block.md"
check "block of a later section is not taken" "" "$(gentoo_commands "$TMP/no-block.md")"
printf '<a id="install-gentoo"></a>\n```bash\ntrue\n```\ntext\n```bash\nfalse\n```\n</details>\n' >"$TMP/two-blocks.md"
out="$(bash "$ROOT/scripts/verify-install-channel.sh" gentoo 20.3155.2 1 "$TMP/two-blocks.md" 2>&1)"; rc=$?
check "two bash blocks in the section: the script fails with a message" \
  "1 README: more than one bash block in the Gentoo section" "$rc $out"
out="$(bash "$ROOT/scripts/verify-install-channel.sh" gentoo 20.3155.2 1 "$TMP/no-anchor.md" 2>&1)"; rc=$?
check "no anchor: the script fails with a message" "1 README:" "$rc ${out%% *}"

[ "$FAILED" = 0 ] && echo "PASS" || { echo "FAILED"; exit 1; }
