#!/usr/bin/env bash
# Offline test for .github/scripts/weekly-install-test.sh (no network, gh stubbed).
# Run: bash scripts/tests/ci/test-weekly-install-test.sh
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
S="$ROOT/.github/scripts/weekly-install-test.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FAILS=0

pass() { echo "PASS: $1"; }
fail() { echo "FAIL: $1${2:+ - $2}"; FAILS=$((FAILS + 1)); }
has() { grep -qF -- "$2" <<<"$1"; }
expect_has() { if has "$2" "$3"; then pass "$1"; else fail "$1" "missing: $3 in: $2"; fi; }
expect_lacks() { if has "$2" "$3"; then fail "$1" "unexpected: $3"; else pass "$1"; fi; }
expect_eq() { if [ "$2" = "$3" ]; then pass "$1"; else fail "$1" "got '$2', want '$3'"; fi; }

# gh: logs its arguments and runs the script's --jq filter over canned JSON.
mkdir -p "$TMP/bin"
cat >"$TMP/bin/gh" <<'STUB_GH'
#!/usr/bin/env bash
echo "$*" >>"$STUB/gh.log"
jqf='' url=''
while [ $# -gt 0 ]; do
  case "$1" in
    --jq) jqf="$2"; shift ;;
    repos/*) url="$1" ;;
  esac
  shift
done
case "$url" in
  */issues\?*) jq -r "$jqf" "$STUB/issues.json" ;;
  */jobs\?*) jq -r "$jqf" "$STUB/jobs.json" ;;
  */releases\?*) jq -r "$jqf" "$STUB/releases.json" ;;
esac
STUB_GH
chmod +x "$TMP/bin/gh"
export PATH="$TMP/bin:$PATH" STUB="$TMP" REPO=o/r

##### report #####
cat >"$TMP/jobs.json" <<'JOBS'
{"jobs":[
 {"name":"verify-install-channels (gentoo, gentoo/stage3:latest)","conclusion":"failure","html_url":"https://x/gentoo"},
 {"name":"verify / verify-install-channels (apt, debian:13)","conclusion":"success","html_url":"https://x/apt"}]}
JOBS

# report <verify> <gentoo> <issue number or empty>: sets RC, OUT and LOG (gh calls).
report() {
  if [ -n "$3" ]; then
    echo "[{\"number\":$3,\"title\":\"Weekly install test failed\"}]" >"$TMP/issues.json"
  else
    echo '[]' >"$TMP/issues.json"
  fi
  : >"$TMP/gh.log"
  OUT=$(RESOLVE_RESULT=success VERIFY_RESULT="$1" GENTOO_RESULT="$2" RUN_ID=42 RUN_URL=https://x/run \
    VERSION=20.3155.2 PKGREL=1 bash "$S" report 2>&1); RC=$?
  LOG=$(<"$TMP/gh.log")
}
HOSSIE="The Gentoo channel is the hossie overlay"

report success success ''
expect_eq "all success, no issue: rc" "$RC" 0
expect_lacks "all success, no issue: nothing written" "$LOG" "issue "

report success success 7
expect_has "all success, open issue: closed" "$LOG" "issue close 7"
expect_has "all success: comment allows a late overlay" "$LOG" "every channel installs; the Gentoo overlay may follow a new release by up to a day"

report success failure ''
expect_has "gentoo failure: create" "$LOG" "issue create"
expect_has "gentoo failure: Gentoo row" "$LOG" "- [gentoo, gentoo/stage3:latest](https://x/gentoo)"
expect_has "gentoo failure: hossie sentence" "$LOG" "$HOSSIE"

report failure success ''
expect_has "verify failure: create" "$LOG" "issue create"
expect_lacks "verify failure: no hossie sentence" "$LOG" "$HOSSIE"

report failure cancelled ''
expect_has "verify failure, gentoo cancelled: create" "$LOG" "issue create"

report success cancelled 7
expect_eq "verify success, gentoo cancelled: rc" "$RC" 0
expect_has "verify success, gentoo cancelled: says so" "$OUT" "no verdict"
expect_lacks "verify success, gentoo cancelled: issue left alone" "$LOG" "issue "

##### oldest-ok #####
ago() { date -u -d "-$1" +%Y-%m-%dT%H:%M:%SZ; }
rel() { # tag published [prerelease] [draft]
  printf '{"tag_name":"%s","published_at":"%s","prerelease":%s,"draft":%s}' "$1" "$2" "${3:-false}" "${4:-false}"
}
releases() { local IFS=,; echo "[$*]" >"$TMP/releases.json"; }
oldest() { OUT=$(VERSION="$1" PKGREL="$2" bash "$S" oldest-ok 2>&1); RC=$?; }

releases "$(rel v2.0.0 "$(ago '1 hour')")" "$(rel v1.9.0-2 "$(ago '5 days')")" "$(rel v1.9.0 "$(ago '9 days')")"
oldest 2.0.0 1
expect_eq "1 h old: the 5 day old release" "$RC $OUT" "0 oldest_ok=1.9.0-2"

releases "$(rel v2.0.0 "$(ago '10 days')")" "$(rel v1.9.0 "$(ago '20 days')")"
oldest 2.0.0 1
expect_eq "10 days old: itself" "$RC $OUT" "0 oldest_ok=2.0.0-1"

releases "$(rel v2.0.0-3 "$(ago '1 hour')")" "$(rel v2.0.0-2 "$(ago '1 day')")" "$(rel v2.0.0 "$(ago '2 days')")"
oldest 2.0.0 3
expect_eq "none older than 3 days: the oldest" "$RC $OUT" "0 oldest_ok=2.0.0-1"

releases "$(rel v2.0.0 "$(ago '1 hour')")" "$(rel v1.9.9 "$(ago '4 days')" true)" "$(rel v1.9.8 "$(ago '4 days')" false true)" \
  "$(rel nightly-1 "$(ago '4 days')")" "$(rel v1.9.0 "$(ago '6 days')")"
oldest 2.0.0 1
expect_eq "prerelease, draft and other tags are ignored" "$RC $OUT" "0 oldest_ok=1.9.0-1"

releases "$(rel v2.0.0 "$(ago '1 hour')")" "$(rel v1.9.0 yesterday-ish)"
oldest 2.0.0 1
expect_eq "malformed date: rc" "$RC" 1
expect_has "malformed date: message" "$OUT" "unexpected publication date 'yesterday-ish' of release v1.9.0"

releases "$(rel v1.9.0 "$(ago '6 days')")"
oldest 2.0.0 1
expect_eq "release under test not listed: rc" "$RC" 1
expect_has "release under test not listed: message" "$OUT" "is not among the releases"

if [ "$FAILS" = 0 ]; then echo "PASS"; else echo "FAILED: $FAILS"; exit 1; fi
