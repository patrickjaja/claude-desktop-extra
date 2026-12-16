#!/usr/bin/env bash
# Offline test for .github/scripts/auto-update-publish.sh (no network, no real remote).
# Run: bash scripts/tests/ci/test-auto-update-publish.sh
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
S="$ROOT/.github/scripts/auto-update-publish.sh"
FX="$HERE/fixtures/auto-update"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
EMDASH="$(printf '\xe2\x80\x94')"
FAILS=0

pass() { echo "PASS: $1"; }
fail() { echo "FAIL: $1${2:+ - $2}"; FAILS=$((FAILS + 1)); }
check() { # check <name> <command...>
  local name="$1"; shift
  if "$@" >/dev/null 2>&1; then pass "$name"; else fail "$name"; fi
}
has() { grep -qF -- "$2" <<<"$1"; }
hasre() { grep -qE -- "$2" <<<"$1"; }
expect_has() { if has "$2" "$3"; then pass "$1"; else fail "$1" "missing: $3"; fi; }
expect_lacks() { if has "$2" "$3"; then fail "$1" "unexpected: $3"; else pass "$1"; fi; }
expect_eq() { if [ "$2" = "$3" ]; then pass "$1"; else fail "$1" "got '$2', want '$3'"; fi; }

# mkres <name> <end> <commits> <rehearsal true|false> <verify green|red> <report fixture|none> [issue]
mkres() {
  local d="$TMP/res-$1" issue="${7-375}"
  mkdir -p "$d"
  jq -n --arg end "$2" --argjson c "$3" --argjson r "$4" --arg issue "$issue" \
    '{version:"19.9903.0",end:$end,rehearsal:$r,base_sha:"abc123def",head_sha:"fed321cba",commits:$c,workflow_changes_dropped:false,run_url:"https://github.com/o/r/actions/runs/42",issue:$issue}' >"$d/status.json"
  cp "$FX/verify-$5.json" "$d/verify.json"
  [ "$6" = none ] || cp "$FX/$6" "$d/report.md"
  echo "$d"
}

body() { # body <resdir> [issue]
  VERSION=19.9903.0 ISSUE="${2-375}" RESULT_DIR="$1" REPO=o/r bash "$S" render-body
}

##### render-body #####
d=$(mkres green success 7 false green report-full.md)
B=$(body "$d")
expect_has "render-body green: status line" "$B" "COMPLETE"
expect_has "render-body green: GREEN" "$B" "GREEN"
expect_lacks "render-body green: not INCOMPLETE" "$B" "INCOMPLETE"
expect_has "render-body green: table header" "$B" "| gate | status | seconds | log |"
expect_has "render-body green: table row" "$B" "| tests-core | green | 31 | logs/tests-core.log |"
expect_has "render-body green: own-gate-run sentence" "$B" "workflow's own gate run"
expect_has "render-body green: report included" "$B" "Re-fitted 14 patches."
expect_has "render-body green: After merge" "$B" "## After merge"
expect_has "render-body green: release dispatch" "$B" "gh workflow run auto-update.yml -R o/r -f version=19.9903.0"
expect_has "render-body green: ready for review" "$B" "Ready for review"
expect_has "render-body green: Refs" "$B" "Refs #375"
expect_has "render-body green: run link" "$B" "https://github.com/o/r/actions/runs/42"
expect_has "render-body green: Not verified live step" "$B" "Not verified live"
expect_has "render-body: report's own After merge kept" "$B" "Run the sidebar check on a real install."
n=$(grep -c '^## After merge' <<<"$B")
expect_eq "render-body: report After merge not dropped (2 headings)" "$n" "2"
# order: status line, table, report, After merge, Refs
pos() { grep -nF -- "$2" <<<"$1" | head -1 | cut -d: -f1; }
p1=$(pos "$B" "COMPLETE"); p2=$(pos "$B" "| gate |"); p3=$(pos "$B" "Re-fitted 14 patches."); p4=$(pos "$B" "gh workflow run"); p5=$(pos "$B" "Refs #375")
if [ "$p1" -lt "$p2" ] && [ "$p2" -lt "$p3" ] && [ "$p3" -lt "$p4" ] && [ "$p4" -lt "$p5" ]; then pass "render-body: section order"; else fail "render-body: section order" "$p1 $p2 $p3 $p4 $p5"; fi
if [ -z "$(grep -F "$EMDASH" <<<"$B" || true)" ]; then pass "render-body: no em-dash"; else fail "render-body: no em-dash"; fi
if grep -qiE '(close[sd]?|fix(e[sd])?|resolve[sd]?)[: ]+#[0-9]' <<<"$B"; then fail "render-body: no closing keyword"; else pass "render-body: no closing keyword"; fi

d=$(mkres red success 7 false red report-full.md)
B=$(body "$d")
expect_has "render-body red: RED" "$B" "RED"
expect_has "render-body red: red gate row" "$B" "| tests-community | red |"
expect_has "render-body red: skipped row" "$B" "| tests-core | skipped |"

for pair in "time_cap:time cap" "usage_limit:usage limit" "auth:token was rejected" "error:ended with an error"; do
  e="${pair%%:*}"; w="${pair#*:}"
  d=$(mkres inc-$e "$e" 3 false green report-full.md)
  B=$(body "$d")
  expect_has "render-body INCOMPLETE $e" "$B" "INCOMPLETE - "
  expect_has "render-body INCOMPLETE $e: reason in words" "$B" "$w"
done

d=$(mkres nor success 2 false green none)
B=$(body "$d")
expect_has "render-body missing report: notice" "$B" "session ended before writing one"
expect_has "render-body missing report: After merge still there" "$B" "## After merge"

d=$(mkres big success 2 false green report-full.md)
{ echo "# Big"; head -c 70000 /dev/zero | tr '\0' 'x'; echo; echo "TAILMARK"; } >"$d/report.md"
B=$(body "$d")
expect_has "render-body oversized: pointer to artifact" "$B" "auto-update-result"
expect_lacks "render-body oversized: tail cut" "$B" "TAILMARK"
expect_has "render-body oversized: After merge kept" "$B" "gh workflow run"
if [ "${#B}" -lt 60000 ]; then pass "render-body oversized: bounded size"; else fail "render-body oversized: bounded size" "${#B}"; fi

d=$(mkres reh success 2 true green report-full.md)
B=$(body "$d")
expect_has "render-body rehearsal: wording" "$B" "rehearsal"
expect_has "render-body rehearsal: close unmerged" "$B" "closed unmerged"
expect_lacks "render-body rehearsal: no release dispatch text" "$B" "dispatches the release run"

d=$(mkres noissue success 2 false green report-full.md "")
B=$(body "$d" "")
expect_lacks "render-body no issue: no Refs" "$B" "Refs #"

d=$(mkres dropped success 2 false green report-full.md)
jq '.workflow_changes_dropped=true' "$d/status.json" >"$d/s.tmp" && mv "$d/s.tmp" "$d/status.json"
B=$(body "$d")
expect_has "render-body workflow changes dropped note" "$B" "workflow-changes.patch"

# em-dash in the report is normalised
d=$(mkres emd success 2 false green report-full.md)
printf '# R\nfoo %s bar\n' "$EMDASH" >"$d/report.md"
B=$(body "$d")
if [ -z "$(grep -F "$EMDASH" <<<"$B" || true)" ]; then pass "render-body: em-dash in report normalised"; else fail "render-body: em-dash in report normalised"; fi

##### should-dispatch #####
out=$(DRY_RUN=1 DRY_REMOTE_BRANCHES=$'master\nauto-update/v1.2.3' bash "$S" should-dispatch 19.9903.0); rc=$?
expect_eq "should-dispatch: absent -> dispatch" "$out" "dispatch"
expect_eq "should-dispatch: absent exit 0" "$rc" "0"
out=$(DRY_RUN=1 DRY_REMOTE_BRANCHES=$'master\nauto-update/v19.9903.0' bash "$S" should-dispatch 19.9903.0); rc=$?
if [[ "$out" == skip:* ]]; then pass "should-dispatch: present -> skip"; else fail "should-dispatch: present -> skip" "$out"; fi
expect_eq "should-dispatch: present exit 0" "$rc" "0"
out=$(DRY_RUN=1 DRY_REMOTE_BRANCHES=$'auto-update/v19.9903.01' bash "$S" should-dispatch 19.9903.0)
expect_eq "should-dispatch: prefix branch is not a match" "$out" "dispatch"

##### classify #####
expect_eq "classify success" "$(bash "$S" classify "$FX/stream-success.jsonl" 0)" "success"
expect_eq "classify usage_limit" "$(bash "$S" classify "$FX/stream-usage-limit.jsonl" 1)" "usage_limit"
expect_eq "classify auth" "$(bash "$S" classify "$FX/stream-auth.jsonl" 1)" "auth"
expect_eq "classify error" "$(bash "$S" classify "$FX/stream-error.jsonl" 1)" "error"
expect_eq "classify exit 124 -> time_cap" "$(bash "$S" classify "$FX/stream-timeout.jsonl" 124)" "time_cap"
expect_eq "classify 124 beats success record" "$(bash "$S" classify "$FX/stream-success.jsonl" 124)" "time_cap"
expect_eq "classify no result record -> error" "$(bash "$S" classify "$FX/stream-timeout.jsonl" 1)" "error"
expect_eq "classify missing file -> error" "$(bash "$S" classify "$TMP/nonexistent.jsonl" 1)" "error"
expect_eq "classify success record with nonzero exit -> error" "$(bash "$S" classify "$FX/stream-success.jsonl" 1)" "error"
cat >"$TMP/stream-spend-limit-trailing.jsonl" <<'EOF'
{"type":"system","subtype":"init","session_id":"s1"}
{"type":"result","subtype":"success","is_error":true,"result":"You've hit your individual spend limit · ask your admin to raise it at https://claude.ai/admin-settings/usage · your Fable limit resets Dec 21, 5am (UTC). Switch to another model to continue."}
{"type":"result","subtype":"success","is_error":false,"num_turns":0,"result":""}
EOF
expect_eq "classify spend limit + trailing empty success (exit 1) -> usage_limit" "$(bash "$S" classify "$TMP/stream-spend-limit-trailing.jsonl" 1)" "usage_limit"
expect_eq "classify spend limit + trailing empty success (exit 0) -> usage_limit" "$(bash "$S" classify "$TMP/stream-spend-limit-trailing.jsonl" 0)" "usage_limit"

##### prepare-bundle #####
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
gitc() { git -c user.name=t -c user.email=t@example.com -c commit.gpgsign=false "$@"; }
mkrepo() {
  local r="$TMP/repo-$1"; mkdir -p "$r"
  git init -q -b master "$r"
  mkdir -p "$r/.github/workflows" "$r/patches"
  echo base >"$r/patches/a.txt"
  echo "name: x" >"$r/.github/workflows/x.yml"
  echo "$r"
}
pb() { # pb <repo> <end> [rehearsal]
  ( cd "$1" && VERSION=19.9903.0 BASE_SHA="$BASE" END="$2" RUN_URL=https://github.com/o/r/actions/runs/42 ISSUE=375 \
      REHEARSAL="${3:-false}" BUNDLE_OUT="$1/out.bundle" AUTO_UPDATE_DIR="$1/tmp/auto-update" \
      GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com \
      bash "$S" prepare-bundle )
}

r=$(mkrepo normal)
gitc -C "$r" add -A && gitc -C "$r" commit -qm base
BASE=$(git -C "$r" rev-parse HEAD)
echo one >"$r/patches/b.txt"; gitc -C "$r" add -A; gitc -C "$r" commit -qm c1
echo two >>"$r/patches/a.txt"; gitc -C "$r" add -A; gitc -C "$r" commit -qm c2
pb "$r" success >/dev/null 2>&1
check "prepare-bundle normal: bundle exists" test -s "$r/out.bundle"
st="$r/tmp/auto-update/status.json"
expect_eq "prepare-bundle normal: commits" "$(jq -r .commits "$st")" "2"
expect_eq "prepare-bundle normal: end" "$(jq -r .end "$st")" "success"
expect_eq "prepare-bundle normal: base_sha" "$(jq -r .base_sha "$st")" "$BASE"
expect_eq "prepare-bundle normal: head_sha" "$(jq -r .head_sha "$st")" "$(git -C "$r" rev-parse HEAD)"
expect_eq "prepare-bundle normal: no drop" "$(jq -r .workflow_changes_dropped "$st")" "false"
expect_eq "prepare-bundle normal: rehearsal false" "$(jq -r .rehearsal "$st")" "false"
expect_eq "prepare-bundle normal: issue" "$(jq -r .issue "$st")" "375"
expect_eq "prepare-bundle normal: version" "$(jq -r .version "$st")" "19.9903.0"
check "prepare-bundle normal: no patch file" test ! -e "$r/tmp/auto-update/workflow-changes.patch"
check "prepare-bundle normal: bundle verifies" git -C "$r" bundle verify "$r/out.bundle"

# The workflow exports WORK_DIR (the work tree's path) for its own steps. The
# script must not read it: status.json belongs in tmp/auto-update of the cwd.
r=$(mkrepo workdirenv)
gitc -C "$r" add -A && gitc -C "$r" commit -qm base
BASE=$(git -C "$r" rev-parse HEAD)
echo one >"$r/patches/b.txt"; gitc -C "$r" add -A; gitc -C "$r" commit -qm c1
( cd "$r" && WORK_DIR="$r" VERSION=19.9903.0 BASE_SHA="$BASE" END=success RUN_URL=https://github.com/o/r/actions/runs/42 ISSUE= \
    REHEARSAL=false BUNDLE_OUT="$r/tmp/auto-update/auto-update.bundle" \
    GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com \
    bash "$S" prepare-bundle ) >/dev/null 2>&1
check "prepare-bundle with WORK_DIR in env: status.json in tmp/auto-update" test -s "$r/tmp/auto-update/status.json"
check "prepare-bundle with WORK_DIR in env: nothing written to the repo root" test ! -e "$r/status.json"

r=$(mkrepo wf)
gitc -C "$r" add -A && gitc -C "$r" commit -qm base
BASE=$(git -C "$r" rev-parse HEAD)
echo one >"$r/patches/b.txt"; gitc -C "$r" add -A; gitc -C "$r" commit -qm c1
echo "name: changed" >"$r/.github/workflows/x.yml"; echo "name: new" >"$r/.github/workflows/y.yml"
echo two >>"$r/patches/a.txt"; gitc -C "$r" add -A; gitc -C "$r" commit -qm c2-with-workflow
pb "$r" success >/dev/null 2>&1
st="$r/tmp/auto-update/status.json"
check "prepare-bundle workflows: bundle exists" test -s "$r/out.bundle"
check "prepare-bundle workflows: patch written" test -s "$r/tmp/auto-update/workflow-changes.patch"
expect_has "prepare-bundle workflows: patch holds the change" "$(cat "$r/tmp/auto-update/workflow-changes.patch")" "name: changed"
expect_eq "prepare-bundle workflows: flag" "$(jq -r .workflow_changes_dropped "$st")" "true"
# fetch the bundle into a fresh clone-like repo and inspect the branch
v="$TMP/verify-wf"; git clone -q "$r" "$v" 2>/dev/null
git -C "$v" fetch -q "$r/out.bundle" 'auto-update-export:refs/heads/chk' 2>/dev/null
changed=$(git -C "$v" diff --name-only "$BASE" chk 2>/dev/null)
expect_lacks "prepare-bundle workflows: no workflow path in diff" "$changed" ".github/workflows/"
expect_has "prepare-bundle workflows: other changes preserved (a.txt)" "$changed" "patches/a.txt"
expect_has "prepare-bundle workflows: other changes preserved (b.txt)" "$changed" "patches/b.txt"
expect_eq "prepare-bundle workflows: squashed to one commit" "$(jq -r .commits "$st")" "1"
expect_eq "prepare-bundle workflows: one commit in range" "$(git -C "$v" rev-list --count "$BASE..chk")" "1"
expect_eq "prepare-bundle workflows: head_sha is branch tip" "$(jq -r .head_sha "$st")" "$(git -C "$v" rev-parse chk)"
expect_has "prepare-bundle workflows: trailer" "$(git -C "$v" log -1 --format=%B chk)" "Auto-Update-Run: https://github.com/o/r/actions/runs/42"

r=$(mkrepo zero)
gitc -C "$r" add -A && gitc -C "$r" commit -qm base
BASE=$(git -C "$r" rev-parse HEAD)
pb "$r" time_cap >/dev/null 2>&1
st="$r/tmp/auto-update/status.json"
check "prepare-bundle zero: no bundle" test ! -e "$r/out.bundle"
expect_eq "prepare-bundle zero: commits 0" "$(jq -r .commits "$st")" "0"
expect_eq "prepare-bundle zero: end kept" "$(jq -r .end "$st")" "time_cap"

r=$(mkrepo rehearsal)
gitc -C "$r" add -A && gitc -C "$r" commit -qm base
BASE=$(git -C "$r" rev-parse HEAD)
echo one >"$r/patches/b.txt"; gitc -C "$r" add -A; gitc -C "$r" commit -qm c1
pb "$r" success true >/dev/null 2>&1
expect_eq "prepare-bundle rehearsal flag" "$(jq -r .rehearsal "$r/tmp/auto-update/status.json")" "true"

##### scan-transcript #####
SECRET="sk-ant-oat01-TESTSECRETVALUE1234567890"
printf '{"type":"result","result":"all clean"}\n' >"$TMP/clean.jsonl"
out=$(SCAN_SECRET="$SECRET" bash "$S" scan-transcript "$TMP/clean.jsonl" 2>&1); rc=$?
expect_eq "scan-transcript clean: exit 0" "$rc" "0"
check "scan-transcript clean: file kept" test -f "$TMP/clean.jsonl"
printf '{"type":"assistant","text":"token is %s ok"}\n' "$SECRET" >"$TMP/dirty.jsonl"
out=$(SCAN_SECRET="$SECRET" bash "$S" scan-transcript "$TMP/dirty.jsonl" 2>&1); rc=$?
expect_eq "scan-transcript dirty: exit 3" "$rc" "3"
check "scan-transcript dirty: file deleted" test ! -e "$TMP/dirty.jsonl"
expect_lacks "scan-transcript dirty: secret not printed" "$out" "$SECRET"
expect_lacks "scan-transcript dirty: partial secret not printed" "$out" "TESTSECRETVALUE"
check "scan-transcript dirty: warns" test -n "$out"

##### publish (DRY_RUN) #####
pub() { # pub <resdir> [extra env assignments as args via env]
  DRY_RUN=1 REPO=o/r VERSION=19.9903.0 ISSUE="${ISSUE-375}" RESULT_DIR="$1" BUNDLE="$1/auto-update.bundle" \
    RUN_URL=https://github.com/o/r/actions/runs/42 bash "$S" publish 2>&1
}

d=$(mkres p1 success 7 false green report-full.md)
OUT=$(DRY_OPEN_PRS_JSON='[]' DRY_NEW_PR_NUMBER=501 pub "$d"); rc=$?
expect_eq "publish new PR: exit 0" "$rc" "0"
expect_has "publish new PR: push head" "$OUT" "DRY-RUN: git push origin auto-update/v19.9903.0:refs/heads/auto-update/v19.9903.0"
expect_has "publish new PR: pr create" "$OUT" "DRY-RUN: gh pr create"
expect_has "publish new PR: draft" "$OUT" "--draft"
expect_has "publish new PR: title" "$OUT" "Update to v19.9903.0 (automated /update)"
expect_has "publish new PR: base master" "$OUT" "--base master"
expect_has "publish new PR: label applied" "$OUT" "--add-label auto-update"
expect_has "publish new PR: label ensured" "$OUT" "DRY-RUN: gh label create auto-update"
expect_has "publish new PR: issue comment" "$OUT" "DRY-RUN: gh issue comment 375"
expect_has "publish new PR: comment links PR" "$OUT" "/pull/501"
expect_has "publish new PR: comment GREEN" "$OUT" "GREEN"
expect_has "publish new PR: comment COMPLETE" "$OUT" "COMPLETE"
expect_has "publish new PR: sign-off count 3" "$OUT" "3 entries"
expect_lacks "publish new PR: no push to master" "$OUT" "refs/heads/master"
expect_lacks "publish new PR: no rehearsal base push" "$OUT" "rehearsal-base"
check "publish new PR: body file written" test -s "$d/pr-body.md"
d2=$(mkres p1b success 7 false green report-nosignoff.md)
OUT=$(DRY_OPEN_PRS_JSON='[]' pub "$d2")
expect_has "publish: sign-off count 0 when none" "$OUT" "0 entries"
d2=$(mkres p1c success 7 false green none)
OUT=$(DRY_OPEN_PRS_JSON='[]' pub "$d2")
expect_has "publish: sign-off count 0 when no report" "$OUT" "0 entries"

OUT=$(DRY_OPEN_PRS_JSON='[{"number":77,"headRefName":"auto-update/v19.9903.0"}]' pub "$d")
expect_has "publish existing PR: body update" "$OUT" "DRY-RUN: gh pr edit 77"
expect_lacks "publish existing PR: no create" "$OUT" "gh pr create"
expect_has "publish existing PR: comment links existing PR" "$OUT" "/pull/77"
expect_lacks "publish existing PR: not superseded by itself" "$OUT" "gh pr comment 77"

d3=$(mkres p0 success 0 false green report-full.md)
OUT=$(DRY_OPEN_PRS_JSON='[]' pub "$d3")
expect_lacks "publish zero commits: no push" "$OUT" "git push"
expect_lacks "publish zero commits: no PR" "$OUT" "gh pr create"
expect_has "publish zero commits: issue comment" "$OUT" "DRY-RUN: gh issue comment 375"
expect_has "publish zero commits: says no changes" "$OUT" "no changes"
expect_has "publish zero commits: verification result" "$OUT" "GREEN"
expect_has "publish zero commits: run link" "$OUT" "actions/runs/42"
d3=$(mkres p0b success 0 true green report-full.md)
OUT=$(DRY_OPEN_PRS_JSON='[]' pub "$d3")
expect_lacks "publish zero commits rehearsal: no issue comment" "$OUT" "gh issue comment"

d4=$(mkres p2 success 3 true green report-full.md)
OUT=$(DRY_OPEN_PRS_JSON='[{"number":60,"headRefName":"auto-update/v19.1.0"}]' DRY_NEW_PR_NUMBER=502 pub "$d4")
expect_has "publish rehearsal: base pushed at base_sha" "$OUT" "DRY-RUN: git push --force origin abc123def:refs/heads/auto-update-rehearsal-base/v19.9903.0"
expect_has "publish rehearsal: head pushed" "$OUT" "refs/heads/auto-update-rehearsal/v19.9903.0"
expect_has "publish rehearsal: label" "$OUT" "--add-label auto-update-rehearsal"
expect_has "publish rehearsal: base branch of PR" "$OUT" "--base auto-update-rehearsal-base/v19.9903.0"
expect_has "publish rehearsal: title prefix" "$OUT" "[rehearsal] Update to v19.9903.0 (automated /update)"
expect_lacks "publish rehearsal: no issue comment" "$OUT" "gh issue comment"
expect_lacks "publish rehearsal: no superseded comment" "$OUT" "gh pr comment"
expect_lacks "publish rehearsal: never pushes master" "$OUT" "refs/heads/master"
expect_lacks "publish rehearsal: label auto-update not used" "$OUT" "--label auto-update "

d5=$(mkres p3 success 3 false green report-full.md)
OUT=$(DRY_OPEN_PRS_JSON='[{"number":60,"headRefName":"auto-update/v19.1.0"},{"number":61,"headRefName":"feature/x"},{"number":62,"headRefName":"auto-update-rehearsal/v19.2.0"}]' DRY_NEW_PR_NUMBER=503 pub "$d5")
expect_has "publish superseded: comment on older auto-update PR" "$OUT" "DRY-RUN: gh pr comment 60"
expect_has "publish superseded: names new PR" "$OUT" "#503"
expect_lacks "publish superseded: other PR untouched" "$OUT" "gh pr comment 61"
expect_lacks "publish superseded: rehearsal PR untouched" "$OUT" "gh pr comment 62"
expect_lacks "publish superseded: never closed" "$OUT" "gh pr close"

d6=$(mkres p4 auth 2 false green report-full.md)
OUT=$(DRY_OPEN_PRS_JSON='[]' pub "$d6")
expect_has "publish auth: rejected sentence" "$OUT" "token was rejected"
expect_has "publish auth: rotation" "$OUT" "CLAUDE_TOKEN_CI"
expect_has "publish auth: INCOMPLETE" "$OUT" "INCOMPLETE"
d6=$(mkres p4b auth 0 false green none)
OUT=$(DRY_OPEN_PRS_JSON='[]' pub "$d6")
expect_has "publish auth zero commits: rotation" "$OUT" "CLAUDE_TOKEN_CI"

d7=$(mkres p5 success 2 false red report-full.md)
OUT=$(DRY_OPEN_PRS_JSON='[]' pub "$d7")
expect_has "publish red: RED in comment" "$OUT" "RED"
d8=$(mkres p6 success 2 false green report-full.md "")
OUT=$(ISSUE="" DRY_OPEN_PRS_JSON='[]' pub "$d8")
expect_lacks "publish no issue: no issue comment" "$OUT" "gh issue comment"
expect_has "publish no issue: PR still created" "$OUT" "gh pr create"

out=$(DRY_RUN=1 bash "$S" push-ref HEAD master 2>&1); rc=$?
if [ "$rc" -ne 0 ]; then pass "forbidden branch master: refused"; else fail "forbidden branch master: refused"; fi
expect_lacks "forbidden branch master: nothing pushed" "$out" "DRY-RUN: git push"
out=$(DRY_RUN=1 bash "$S" push-ref HEAD feature/x 2>&1); rc=$?
if [ "$rc" -ne 0 ]; then pass "forbidden branch feature/x: refused"; else fail "forbidden branch feature/x: refused"; fi
out=$(DRY_RUN=1 bash "$S" push-ref HEAD auto-update/v1.2.3 2>&1); rc=$?
expect_eq "allowed branch auto-update/v: accepted" "$rc" "0"
out=$(DRY_RUN=1 bash "$S" push-ref HEAD auto-update-rehearsal-base/v1.2.3 2>&1); rc=$?
expect_eq "allowed branch rehearsal-base: accepted" "$rc" "0"
out=$(DRY_RUN=1 REPO=o/r VERSION='1.0/../../master' ISSUE=1 RESULT_DIR="$d" BUNDLE=x RUN_URL=u bash "$S" publish 2>&1); rc=$?
if [ "$rc" -ne 0 ]; then pass "publish: malformed version refused"; else fail "publish: malformed version refused"; fi

##### publish with real git pushes (bare local remote, gh stubbed) #####
# mkworld <name> <advance-master yes|no> <rehearsal true|false>: sets BARE W P RES BASE
mkworld() {
  local b="$TMP/w-$1" a
  BARE="$b/remote.git"; W="$b/prod"; P="$b/pub"; RES="$b/res"
  mkdir -p "$b" "$RES" "$W"
  git init -q --bare -b master "$BARE"
  git init -q -b master "$W"
  git -C "$W" remote add origin "$BARE"
  mkdir -p "$W/patches" "$W/.github/workflows"
  echo a >"$W/patches/a.txt"; echo "name: w1" >"$W/.github/workflows/w1.yml"; echo "name: w2" >"$W/.github/workflows/w2.yml"
  gitc -C "$W" add -A; gitc -C "$W" commit -qm base
  git -C "$W" push -q origin master 2>/dev/null
  BASE=$(git -C "$W" rev-parse HEAD)
  echo b >"$W/patches/b.txt"; gitc -C "$W" add -A; gitc -C "$W" commit -qm c1
  pb "$W" success "$3" >/dev/null 2>&1
  if [ "$2" = yes ]; then
    a="$b/adv"; git clone -q "$BARE" "$a" 2>/dev/null
    echo "name: w1 changed" >"$a/.github/workflows/w1.yml"; echo "name: w4" >"$a/.github/workflows/w4.yml"
    git -C "$a" rm -q .github/workflows/w2.yml; echo m >"$a/patches/m.txt"
    gitc -C "$a" add -A; gitc -C "$a" commit -qm "master moves on"; git -C "$a" push -q origin master 2>/dev/null
  fi
  git clone -q "$BARE" "$P" 2>/dev/null
  cp "$W/tmp/auto-update/status.json" "$RES/status.json"; cp "$FX/verify-green.json" "$RES/verify.json"
}
runpub() {
  ( cd "$P" && GH_STUB=1 REPO=o/r VERSION=19.9903.0 ISSUE=375 RESULT_DIR="$RES" BUNDLE="$W/out.bundle" \
      RUN_URL=https://github.com/o/r/actions/runs/42 DRY_OPEN_PRS_JSON='[]' bash "$S" publish 2>&1 )
}
HEADB=auto-update/v19.9903.0
nonwf() { git -C "$BARE" diff --name-only "$1" "$2" -- . ':!.github/workflows'; }

mkworld same no false
TIP=$(jq -r .head_sha "$RES/status.json"); MASTER0=$(git -C "$BARE" rev-parse master)
OUT=$(runpub); rc=$?
expect_eq "real push, workflows equal to master: exit 0" "$rc" "0"
expect_eq "real push, workflows equal to master: pushed tip == bundle tip" "$(git -C "$BARE" rev-parse "refs/heads/$HEADB" 2>/dev/null)" "$TIP"
expect_eq "real push, workflows equal to master: master untouched" "$(git -C "$BARE" rev-parse master)" "$MASTER0"

mkworld adv yes false
TIP=$(jq -r .head_sha "$RES/status.json"); MASTER0=$(git -C "$BARE" rev-parse master)
P_HEAD=$(git -C "$P" rev-parse HEAD)
OUT=$(runpub); rc=$?
expect_eq "real push, master workflows moved: exit 0" "$rc" "0"
PH=$(git -C "$BARE" rev-parse "refs/heads/$HEADB" 2>/dev/null)
expect_eq "real push, master workflows moved: exactly one sync commit" "$(git -C "$BARE" rev-list --count "$TIP..$PH")" "1"
expect_eq "real push, master workflows moved: sync commit sits on the bundle tip" "$(git -C "$BARE" rev-parse "$PH^")" "$TIP"
check "real push, master workflows moved: workflows identical to master" git -C "$BARE" diff --quiet master "$PH" -- .github/workflows
expect_eq "real push, master workflows moved: other files unchanged vs bundle tip" "$(nonwf "$TIP" "$PH")" ""
expect_has "real push, master workflows moved: commit subject" "$(git -C "$BARE" log -1 --format=%s "$PH")" "chore(auto-update): sync workflow files with master"
expect_has "real push, master workflows moved: commit trailer" "$(git -C "$BARE" log -1 --format=%B "$PH")" "Auto-Update-Run: https://github.com/o/r/actions/runs/42"
expect_eq "real push, master workflows moved: committer" "$(git -C "$BARE" log -1 --format=%cn "$PH")" "github-actions[bot]"
expect_eq "real push, master workflows moved: author" "$(git -C "$BARE" log -1 --format=%an "$PH")" "github-actions[bot]"
expect_eq "real push, master workflows moved: master untouched" "$(git -C "$BARE" rev-parse master)" "$MASTER0"
expect_eq "publish leaves work tree clean" "$(git -C "$P" status --porcelain)" ""
expect_eq "publish leaves HEAD unchanged" "$(git -C "$P" rev-parse HEAD)" "$P_HEAD"
expect_eq "publish leaves no extra worktree registered" "$(git -C "$P" worktree list | wc -l)" "1"
expect_has "real push, master workflows moved: gh stubbed" "$OUT" "DRY-RUN: gh pr create"

mkworld reh yes true
TIP=$(jq -r .head_sha "$RES/status.json"); MASTER0=$(git -C "$BARE" rev-parse master)
OUT=$(runpub); rc=$?
expect_eq "real rehearsal push: exit 0" "$rc" "0"
PB=$(git -C "$BARE" rev-parse "refs/heads/auto-update-rehearsal-base/v19.9903.0" 2>/dev/null)
PH=$(git -C "$BARE" rev-parse "refs/heads/auto-update-rehearsal/v19.9903.0" 2>/dev/null)
check "real rehearsal push: base workflows identical to master" git -C "$BARE" diff --quiet master "$PB" -- .github/workflows
check "real rehearsal push: head workflows identical to master" git -C "$BARE" diff --quiet master "$PH" -- .github/workflows
n=$(git -C "$BARE" rev-list --count "$BASE..$PB")
if [ "$n" -le 1 ]; then pass "real rehearsal push: base is base_sha plus at most one commit"; else fail "real rehearsal push: base is base_sha plus at most one commit" "$n"; fi
expect_eq "real rehearsal push: non-workflow base is base_sha's" "$(nonwf "$BASE" "$PB")" ""
expect_eq "real rehearsal push: head-vs-base diff outside workflows == bundle-vs-base_sha" "$(nonwf "$PB" "$PH")" "$(nonwf "$BASE" "$TIP")"
expect_eq "real rehearsal push: master untouched" "$(git -C "$BARE" rev-parse master)" "$MASTER0"
expect_eq "real rehearsal push: work tree clean" "$(git -C "$P" status --porcelain)" ""
expect_eq "real rehearsal push: no extra worktree" "$(git -C "$P" worktree list | wc -l)" "1"
expect_lacks "real rehearsal push: no issue comment" "$OUT" "gh issue comment"

mkworld rej yes false
printf '#!/bin/sh\necho "remote: HOOK-REJECTED-MARKER" >&2\nexit 1\n' >"$BARE/hooks/pre-receive"; chmod +x "$BARE/hooks/pre-receive"
OUT=$(runpub); rc=$?
if [ "$rc" -ne 0 ]; then pass "rejected push: exit non-zero"; else fail "rejected push: exit non-zero"; fi
expect_has "rejected push: remote message shown" "$OUT" "HOOK-REJECTED-MARKER"
expect_has "rejected push: issue comment posted" "$OUT" "DRY-RUN: gh issue comment 375"
expect_has "rejected push: comment says rejected" "$OUT" "rejected"
expect_has "rejected push: comment has run link" "$OUT" "actions/runs/42"
expect_lacks "rejected push: no PR created" "$OUT" "gh pr create"

##### PR create failure, step summary, rehearsal base force #####
NOTPERM="pull request create failed: GraphQL: GitHub Actions is not permitted to create or approve pull requests (createPullRequest)"
d=$(mkres cf success 3 false green report-full.md)
OUT=$(DRY_PR_CREATE_FAIL="$NOTPERM" DRY_OPEN_PRS_JSON='[{"number":60,"headRefName":"auto-update/v19.1.0"}]' pub "$d"); rc=$?
expect_eq "PR create failure: exit 4" "$rc" "4"
check "PR create failure: pr-body.md exists" test -s "$d/pr-body.md"
expect_has "PR create failure: ::error:: with stderr" "$OUT" "::error::pull request create failed: pull request create failed: GraphQL"
expect_has "PR create failure: names the setting" "$OUT" "Allow GitHub Actions to create and approve pull requests"
expect_has "PR create failure: branch was pushed" "$OUT" "DRY-RUN: git push origin auto-update/v19.9903.0"
expect_has "PR create failure: issue comment" "$OUT" "DRY-RUN: gh issue comment 375"
expect_has "PR create failure: comment names branch" "$OUT" "branch auto-update/v19.9903.0"
expect_has "PR create failure: compare link" "$OUT" "https://github.com/o/r/compare/master...auto-update/v19.9903.0?expand=1"
expect_has "PR create failure: comment verification" "$OUT" "Verification: GREEN"
expect_has "PR create failure: comment sign-off count" "$OUT" "3 entries"
expect_has "PR create failure: comment run link" "$OUT" "actions/runs/42"
expect_eq "PR create failure: exactly one issue comment" "$(grep -c 'gh issue comment' <<<"$OUT")" "1"
expect_lacks "PR create failure: no label call" "$OUT" "gh label"
expect_lacks "PR create failure: no PR edit" "$OUT" "gh pr edit"
expect_lacks "PR create failure: no superseded comment" "$OUT" "gh pr comment"

d=$(mkres cfr success 3 true green report-full.md)
OUT=$(DRY_PR_CREATE_FAIL="$NOTPERM" DRY_OPEN_PRS_JSON='[]' pub "$d"); rc=$?
expect_eq "PR create failure, rehearsal: exit 4" "$rc" "4"
expect_lacks "PR create failure, rehearsal: no issue comment" "$OUT" "gh issue comment"
check "PR create failure, rehearsal: pr-body.md exists" test -s "$d/pr-body.md"

d=$(mkres cfg success 3 false green report-full.md)
OUT=$(DRY_PR_CREATE_FAIL="HTTP 502: bad gateway" DRY_OPEN_PRS_JSON='[]' pub "$d"); rc=$?
expect_eq "PR create generic failure: exit 4" "$rc" "4"
expect_has "PR create generic failure: ::error:: stderr" "$OUT" "::error::pull request create failed: HTTP 502: bad gateway"
expect_lacks "PR create generic failure: no setting name" "$OUT" "Allow GitHub Actions"
expect_has "PR create generic failure: compare link in comment" "$OUT" "compare/master...auto-update/v19.9903.0?expand=1"

d=$(mkres sum success 3 false green report-full.md)
SUM="$TMP/summary.md"; : >"$SUM"
OUT=$(GITHUB_STEP_SUMMARY="$SUM" DRY_NEW_PR_NUMBER=510 DRY_OPEN_PRS_JSON='[]' pub "$d")
expect_has "step summary on success: heading with PR link" "$(cat "$SUM")" "Automated /update v19.9903.0: https://github.com/o/r/pull/510"
expect_has "step summary on success: body appended" "$(cat "$SUM")" "| tests-core | green |"
: >"$SUM"
OUT=$(GITHUB_STEP_SUMMARY="$SUM" DRY_PR_CREATE_FAIL="boom" DRY_OPEN_PRS_JSON='[]' pub "$d") || true
expect_has "step summary on PR failure: heading" "$(cat "$SUM")" "Automated /update v19.9903.0: no pull request"
expect_has "step summary on PR failure: body appended" "$(cat "$SUM")" "## After merge"

mkworld reh2 yes true
OUT=$(runpub); rc=$?
expect_eq "rehearsal first push: exit 0" "$rc" "0"
# a second rehearsal from another base: the remote base branch is no ancestor of the new one
EMPTY=$(git -C "$BARE" hash-object -t tree -w /dev/null)
ALT=$(GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@e GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@e git -C "$BARE" commit-tree "$EMPTY" -m unrelated)
git -C "$BARE" update-ref refs/heads/auto-update-rehearsal-base/v19.9903.0 "$ALT"
git -C "$BARE" update-ref refs/heads/auto-update-rehearsal/v19.9903.0 "$ALT"
OUT=$(runpub); rc=$?
expect_eq "second rehearsal over existing remote branches: exit 0" "$rc" "0"
check "second rehearsal: base branch replaced and equal to master workflows" git -C "$BARE" diff --quiet master refs/heads/auto-update-rehearsal-base/v19.9903.0 -- .github/workflows

##### release-on-merge #####
rom() { bash "$S" release-on-merge "$1"; }
expect_eq "release-on-merge: merged -> dispatch" "$(rom "$FX/event-merged.json")" "dispatch 19.9903.0"
ev() { jq "$1" "$FX/event-merged.json" >"$TMP/ev.json"; rom "$TMP/ev.json"; }
sk() { local o; o=$(ev "$2"); if [[ "$o" == skip:* ]]; then pass "release-on-merge: $1 -> skip"; else fail "release-on-merge: $1 -> skip" "$o"; fi; }
sk "unmerged" '.pull_request.merged=false'
sk "fork head" '.pull_request.head.repo.full_name="evil/claude-desktop-extra"'
sk "deleted fork (null head repo)" '.pull_request.head.repo=null'
# No label requirement: a PR the maintainer opened by hand from the compare link has no label.
expect_eq "release-on-merge: other label -> dispatch" "$(ev '.pull_request.labels=[{"name":"other"}]')" "dispatch 19.9903.0"
expect_eq "release-on-merge: no labels -> dispatch" "$(ev '.pull_request.labels=[]')" "dispatch 19.9903.0"
expect_eq "release-on-merge: labels key absent -> dispatch" "$(ev 'del(.pull_request.labels)')" "dispatch 19.9903.0"
sk "base not master" '.pull_request.base.ref="develop"'
sk "rehearsal head" '.pull_request.head.ref="auto-update-rehearsal/v19.9903.0"'
sk "foreign head" '.pull_request.head.ref="feature/auto-update/v19.9903.0"'
sk "head with bad version" '.pull_request.head.ref="auto-update/vabc"'
sk "head with two-part version" '.pull_request.head.ref="auto-update/v19.9903"'
sk "head with version suffix" '.pull_request.head.ref="auto-update/v19.9903.0-fix"'

##### missing / corrupt verify.json #####
for kind in missing corrupt; do
  d=$(mkres nov-$kind success 4 false green report-full.md)
  if [ "$kind" = missing ]; then rm "$d/verify.json"; else echo '{not json' >"$d/verify.json"; fi
  B=$(body "$d")
  expect_has "render-body $kind verify.json: RED (no result)" "$B" "verification **RED (no result)**"
  expect_has "render-body $kind verify.json: sentence" "$B" "The workflow's verification did not produce a result (it timed out or crashed); see the run log."
  expect_lacks "render-body $kind verify.json: no table" "$B" "| gate |"
  OUT=$(DRY_OPEN_PRS_JSON='[]' pub "$d"); rc=$?
  expect_eq "publish $kind verify.json: exit 0" "$rc" "0"
  expect_has "publish $kind verify.json: PR still created" "$OUT" "DRY-RUN: gh pr create"
  expect_has "publish $kind verify.json: comment RED (no result)" "$OUT" "RED (no result)"
  expect_has "publish $kind verify.json: comment sentence" "$OUT" "did not produce a result"
  d0=$(mkres nov0-$kind success 0 false green report-full.md)
  if [ "$kind" = missing ]; then rm "$d0/verify.json"; else echo '[' >"$d0/verify.json"; fi
  OUT=$(DRY_OPEN_PRS_JSON='[]' pub "$d0"); rc=$?
  expect_eq "publish $kind verify.json, zero commits: exit 0" "$rc" "0"
  expect_has "publish $kind verify.json, zero commits: comment says so" "$OUT" "did not produce a result"
done
d=$(mkres nost success 4 false green report-full.md); rm "$d/status.json"
if VERSION=19.9903.0 ISSUE=1 RESULT_DIR="$d" REPO=o/r DRY_RUN=1 bash "$S" publish >/dev/null 2>&1; then fail "publish missing status.json: hard error"; else pass "publish missing status.json: hard error"; fi

##### locale-independent truncation #####
d=$(mkres mb success 2 false green none)
# 4 + 54993 ASCII chars, then 5 two-byte chars: the cut falls after the 3rd (char 55000)
{ printf '# R\n'; head -c 54993 /dev/zero | tr '\0' 'x'; printf '\xc3\xa9\xc3\xa9\xc3\xa9\xc3\xa9\xc3\xa9\n'; echo TAILMARK; } >"$d/report.md"
B=$(LC_ALL=C body "$d")
if printf '%s' "$B" | iconv -f UTF-8 -t UTF-8 >/dev/null 2>&1; then pass "render-body truncation under LC_ALL=C: valid UTF-8"; else fail "render-body truncation under LC_ALL=C: valid UTF-8"; fi
expect_has "render-body truncation under LC_ALL=C: pointer" "$B" "auto-update-result"
expect_lacks "render-body truncation under LC_ALL=C: tail cut" "$B" "TAILMARK"
cnt=$(printf '%s' "$B" | grep -o $'\xc3\xa9' | wc -l)
expect_eq "render-body truncation under LC_ALL=C: counts characters (3 kept)" "$cnt" "3"
# 4 + 54994 ASCII chars, then 4 two-byte chars: 2 fit; a byte count would keep fewer
printf '# R\n' >"$d/report.md"; head -c 54994 /dev/zero | tr '\0' 'x' >>"$d/report.md"
printf '\xc3\xa9\xc3\xa9\xc3\xa9\xc3\xa9\n' >>"$d/report.md"
B=$(LC_ALL=C body "$d")
cnt=$(printf '%s' "$B" | grep -o $'\xc3\xa9' | wc -l)
expect_eq "render-body truncation under LC_ALL=C: cut mid multi-byte run keeps whole chars" "$cnt" "2"

##### bridge repositories #####
# A local "GitHub": bare repositories under $BW/gh/<owner>/<name>.git, reached through the URL
# templates; the bridges' Cargo.toml pin the crates by the https URL as the real ones do.
BS="$ROOT/.github/scripts/auto-update-bridges.sh"
FAKEKEY="-----BEGIN OPENSSH PRIVATE KEY-----FAKEKEYMATERIAL0123456789abcdef-----END OPENSSH PRIVATE KEY-----"
CRATES=(cu-atspi cu-overlay cu-abort-watch)
BRIDGES=(x11-bridge wlroots-bridge gnome-bridge kwin-portal-bridge)
ALL=("${CRATES[@]}" "${BRIDGES[@]}")
keyvar() { local n="${1//-/_}"; echo "BRIDGE_KEY_${n^^}"; }

# mkbw <name>: fresh world; sets BW GH CL BASES RD (result dir with status.json + green verify.json)
mkbw() {
  BW="$TMP/bw-$1"; GH="$BW/gh"; CL="$BW/bridges"; BASES="$BW/bases.tsv"; RD="$BW/res"
  mkdir -p "$GH/patrickjaja" "$BW/seed" "$RD" "$BW/tmpdir"
  local n s pins=""
  for n in "${CRATES[@]}"; do
    s="$BW/seed/$n"; git init -q -b main "$s"
    printf '[package]\nname = "%s"\n' "$n" >"$s/Cargo.toml"; mkdir -p "$s/.github/workflows"; echo "name: ci" >"$s/.github/workflows/ci.yml"
    gitc -C "$s" add -A; gitc -C "$s" commit -qm "init $n"
    git clone -q --bare "$s" "$GH/patrickjaja/$n.git"
    pins+="$n = { git = \"https://github.com/patrickjaja/$n\", rev = \"$(git -C "$s" rev-parse HEAD)\" }"$'\n'
  done
  for n in "${BRIDGES[@]}"; do
    s="$BW/seed/$n"; git init -q -b main "$s"
    printf '[package]\nname = "%s"\n\n[dependencies]\n%s' "$n" "$pins" >"$s/Cargo.toml"; mkdir -p "$s/.github/workflows"; echo "name: ci" >"$s/.github/workflows/ci.yml"
    gitc -C "$s" add -A; gitc -C "$s" commit -qm "init $n"
    git clone -q --bare "$s" "$GH/patrickjaja/$n.git"
  done
  BRIDGES_CLONE_TEMPLATE="$GH/%s.git" bash "$BS" clone "$CL" "$BASES" >/dev/null 2>&1
  jq -n '{version:"19.9903.0",end:"success",rehearsal:false,base_sha:"abc123def",head_sha:"fed321cba",commits:0,workflow_changes_dropped:false,run_url:"https://github.com/o/r/actions/runs/42",issue:"375"}' >"$RD/status.json"
  cp "$FX/verify-green.json" "$RD/verify.json"
}
bcommit() { # bcommit <name> <file> <subject>
  echo "$RANDOM $3" >>"$CL/$1/$2"; gitc -C "$CL/$1" add -A; gitc -C "$CL/$1" commit -qm "$3"
}
bpin() { # bpin <bridge> <crate> <sha>: point the bridge's pin of <crate> at <sha> and commit
  sed -i -E "s|(git = \"https://github.com/patrickjaja/$2\", rev = \")[0-9a-f]{40}|\\1$3|" "$CL/$1/Cargo.toml"
  gitc -C "$CL/$1" add -A; gitc -C "$CL/$1" commit -qm "chore: pin $2 ${3:0:12}"
}
bgate() { # bgate <name> <green|red>: add or replace gate bridge-<name> in verify.json, overall follows
  jq --arg g "bridge-$1" --arg s "$2" '.gates = ([.gates[] | select(.gate != $g)] + [{gate:$g,status:$s,seconds:5,log:("logs/" + $g + ".log")}])
    | .overall = (if any(.gates[]; .status != "green") then "red" else "green" end)' "$RD/verify.json" >"$RD/v.tmp" && mv "$RD/v.tmp" "$RD/verify.json"
}
prepb() { # prepb [rehearsal]: prepare-bridges into $RD (as the update job does)
  ( cd "$BW" && BRIDGES_DIR="$CL" BRIDGE_BASES="$BASES" REHEARSAL="${1:-false}" AUTO_UPDATE_DIR="$RD" bash "$S" prepare-bridges 2>&1 )
}
# pushb: push-bridges against the local GitHub with real git (GH_STUB), every key set unless KEYS_UNSET lists it
pushb() {
  local n envs=()
  for n in "${ALL[@]}"; do
    case " ${KEYS_UNSET:-} " in *" $n "*) envs+=("$(keyvar "$n")=") ;; *) envs+=("$(keyvar "$n")=$FAKEKEY-$n") ;; esac
  done
  ( cd "$BW" && env "${envs[@]}" GH_STUB=1 RESULT_DIR="$RD" BRIDGE_FETCH_TEMPLATE="$GH/%s.git" BRIDGE_PUSH_TEMPLATE="$GH/%s.git" \
      BRIDGE_KNOWN_HOSTS="$BW/known_hosts" TMPDIR="$BW/tmpdir" bash "$S" push-bridges 2>&1 )
}
rmain() { git -C "$GH/patrickjaja/$1.git" rev-parse refs/heads/main; }
bstat() { jq -r --arg n "$1" '[.results[]? | select(.name == $n)][0] | "\(.status)|\(.reason // "")"' "$RD/bridge-push.json"; }
bpub() { # bpub <commits in claude-desktop-extra>: publish (DRY_RUN) with this world's result dir
  jq --argjson c "$1" '.commits = $c' "$RD/status.json" >"$RD/s.tmp" && mv "$RD/s.tmp" "$RD/status.json"
  DRY_RUN=1 REPO=o/r VERSION=19.9903.0 ISSUE=375 RESULT_DIR="$RD" BUNDLE="$RD/auto-update.bundle" \
    RUN_URL=https://github.com/o/r/actions/runs/42 DRY_OPEN_PRS_JSON='[]' DRY_NEW_PR_NUMBER=601 bash "$S" publish 2>&1
}
bbody() { VERSION=19.9903.0 ISSUE=375 RESULT_DIR="$RD" REPO=o/r bash "$S" render-body; }

# --- auto-update-bridges.sh clone / changed / redirect
mkbw clone
expect_eq "bridges clone: seven clones" "$(find "$CL" -mindepth 1 -maxdepth 1 -type d | wc -l)" "7"
expect_eq "bridges clone: bases in list order" "$(cut -f1 "$BASES" | paste -sd' ')" "cu-atspi cu-overlay cu-abort-watch x11-bridge wlroots-bridge gnome-bridge kwin-portal-bridge"
expect_eq "bridges clone: base is remote main" "$(awk -F'\t' '$1=="x11-bridge"{print $2}' "$BASES")" "$(rmain x11-bridge)"
expect_eq "bridges changed: none" "$(bash "$BS" changed "$CL" "$BASES")" ""
bcommit kwin-portal-bridge src.rs "feat: k"; bcommit cu-atspi src.rs "fix: a"
expect_eq "bridges changed: list order" "$(bash "$BS" changed "$CL" "$BASES" | paste -sd' ')" "cu-atspi kwin-portal-bridge"
GCF="$BW/gitconfig"; : >"$GCF"
GIT_CONFIG_GLOBAL="$GCF" bash "$BS" redirect "$CL" >/dev/null 2>&1
expect_eq "bridges redirect: crate URL resolves to the clone" "$(GIT_CONFIG_GLOBAL="$GCF" git ls-remote https://github.com/patrickjaja/cu-atspi refs/heads/main | cut -f1)" "$(git -C "$CL/cu-atspi" rev-parse HEAD)"
expect_eq "bridges redirect: .git URL resolves to the clone" "$(GIT_CONFIG_GLOBAL="$GCF" git ls-remote https://github.com/patrickjaja/cu-atspi.git refs/heads/main | cut -f1)" "$(git -C "$CL/cu-atspi" rev-parse HEAD)"
expect_lacks "bridges redirect: bridges are not redirected" "$(cat "$GCF")" "x11-bridge"

# --- prepare-bridges
mkbw prep
out=$(prepb); BJ="$RD/bridges.json"
check "prepare-bridges none: bridges.json written" test -s "$BJ"
expect_eq "prepare-bridges none: empty repos" "$(jq -c .repos "$BJ")" "[]"
check "prepare-bridges none: no bundle" test -z "$(find "$RD" -name 'bridge-*.bundle')"
bcommit cu-atspi src.rs "fix(atspi): one"; bcommit cu-atspi src.rs "fix(atspi): two"
bcommit x11-bridge .github/workflows/ci.yml "ci: touch"
echo leftover >>"$CL/gnome-bridge/Cargo.toml"; echo new >"$CL/gnome-bridge/untracked.rs"
out=$(prepb)
expect_eq "prepare-bridges: entries (commits or leftovers, list order)" "$(jq -r '[.repos[].name] | join(" ")' "$BJ")" "cu-atspi x11-bridge gnome-bridge"
expect_eq "prepare-bridges: repo" "$(jq -r '.repos[0].repo' "$BJ")" "patrickjaja/cu-atspi"
expect_eq "prepare-bridges: kind" "$(jq -r '.repos[0].kind' "$BJ")" "crate"
expect_eq "prepare-bridges: base_sha" "$(jq -r '.repos[0].base_sha' "$BJ")" "$(rmain cu-atspi)"
expect_eq "prepare-bridges: head_sha" "$(jq -r '.repos[0].head_sha' "$BJ")" "$(git -C "$CL/cu-atspi" rev-parse HEAD)"
expect_eq "prepare-bridges: commit list oldest first" "$(jq -r '[.repos[0].commits[].subject] | join("|")' "$BJ")" "fix(atspi): one|fix(atspi): two"
expect_eq "prepare-bridges: commit sha" "$(jq -r '.repos[0].commits[1].sha' "$BJ")" "$(git -C "$CL/cu-atspi" rev-parse HEAD)"
expect_eq "prepare-bridges: bundle name" "$(jq -r '.repos[0].bundle' "$BJ")" "bridge-cu-atspi.bundle"
check "prepare-bridges: bundle verifies against remote main" bash -c "git clone -q --bare '$GH/patrickjaja/cu-atspi.git' '$BW/chk.git' && git -C '$BW/chk.git' bundle verify '$RD/bridge-cu-atspi.bundle'"
expect_eq "prepare-bridges: clean tree" "$(jq -r '.repos[0].dirty' "$BJ")" "false"
expect_eq "prepare-bridges: .github flag" "$(jq -r '.repos[1].touches_github' "$BJ")" "true"
expect_eq "prepare-bridges: .github flag off" "$(jq -r '.repos[0].touches_github' "$BJ")" "false"
expect_eq "prepare-bridges: leftovers only -> dirty" "$(jq -r '.repos[2].dirty' "$BJ")" "true"
expect_eq "prepare-bridges: leftovers only -> no commits" "$(jq -r '.repos[2].commits | length' "$BJ")" "0"
expect_eq "prepare-bridges: leftovers only -> no bundle" "$(jq -r '.repos[2].bundle' "$BJ")" ""
expect_eq "prepare-bridges: leftovers patch named" "$(jq -r '.repos[2].uncommitted_patch' "$BJ")" "gnome-bridge-uncommitted.patch"
expect_has "prepare-bridges: patch holds tracked change" "$(cat "$RD/gnome-bridge-uncommitted.patch")" "+leftover"
expect_has "prepare-bridges: patch holds untracked file" "$(cat "$RD/gnome-bridge-uncommitted.patch")" "untracked.rs"
expect_eq "prepare-bridges: leftovers are not committed" "$(git -C "$CL/gnome-bridge" rev-list --count "$(rmain gnome-bridge)..HEAD")" "0"
expect_has "prepare-bridges: leftovers stay in the tree" "$(git -C "$CL/gnome-bridge" status --porcelain)" "Cargo.toml"
expect_eq "prepare-bridges: rehearsal flag" "$(jq -r .rehearsal "$BJ")" "false"
out=$(prepb true)
expect_eq "prepare-bridges: rehearsal flag set" "$(jq -r .rehearsal "$BJ")" "true"
out=$( cd "$BW" && BRIDGES_DIR="$BW/none" BRIDGE_BASES="$BW/none.tsv" AUTO_UPDATE_DIR="$RD/x" bash "$S" prepare-bridges 2>&1 ); rc=$?
expect_eq "prepare-bridges without clones: exit 0" "$rc" "0"
expect_eq "prepare-bridges without clones: empty repos" "$(jq -c .repos "$RD/x/bridges.json")" "[]"

# --- push-bridges: order, all pushed, crate pin bump
mkbw order
for n in "${ALL[@]}"; do bcommit "$n" src.rs "feat($n): change"; done
NEWA=$(git -C "$CL/cu-atspi" rev-parse HEAD)
bpin x11-bridge cu-atspi "$NEWA"
prepb >/dev/null; for n in "${ALL[@]}"; do bgate "$n" green; done
OUT=$(pushb); rc=$?
expect_eq "push-bridges: exit 0" "$rc" "0"
expect_eq "push-bridges: order crates first, then bridges" "$(grep -oE '^push-bridge [a-z0-9-]+:' <<<"$OUT" | cut -d' ' -f2 | tr -d : | paste -sd' ')" "cu-atspi cu-overlay cu-abort-watch x11-bridge wlroots-bridge gnome-bridge kwin-portal-bridge"
for n in "${ALL[@]}"; do
  expect_eq "push-bridges: $n main is the session head" "$(rmain "$n")" "$(git -C "$CL/$n" rev-parse HEAD)"
done
expect_eq "push-bridges: bridge pinning the new crate commit pushed" "$(bstat x11-bridge)" "pushed|"
expect_lacks "push-bridges: key not in output" "$OUT" "FAKEKEYMATERIAL"
expect_lacks "push-bridges: key not in result" "$(cat "$RD/bridge-push.json")" "FAKEKEYMATERIAL"
expect_eq "push-bridges: no key file left behind" "$(grep -rl FAKEKEYMATERIAL "$BW/tmpdir" 2>/dev/null | wc -l)" "0"
expect_eq "push-bridges: result commit list" "$(jq -r '[.results[] | select(.name=="x11-bridge") | .commits[].subject] | join("|")' "$RD/bridge-push.json")" "feat(x11-bridge): change|chore: pin cu-atspi ${NEWA:0:12}"
B=$(bbody)
expect_has "body: Bridge commits section" "$B" "## Bridge commits"
expect_has "body: pushed commit link" "$B" "https://github.com/patrickjaja/x11-bridge/commit/$(git -C "$CL/x11-bridge" rev-parse HEAD)"
expect_has "body: pushed are already on main" "$B" "already on \`main\`"
expect_has "body: ship with the next release regardless" "$B" "next release"
p1=$(pos "$B" "## Verification"); p2=$(pos "$B" "## Bridge commits"); p3=$(pos "$B" "## Report")
if [ "$p1" -lt "$p2" ] && [ "$p2" -lt "$p3" ]; then pass "body: Bridge commits between Verification and Report"; else fail "body: Bridge commits between Verification and Report" "$p1 $p2 $p3"; fi
expect_lacks "body: key never in body" "$B" "FAKEKEYMATERIAL"
OUT=$(pushb)
expect_has "push-bridges second run: remote moved -> skipped, no force" "$(bstat cu-atspi)" "skipped|"

# --- each skip condition on its own; one skip does not stop the others
mkbw skips
for n in cu-atspi cu-overlay cu-abort-watch x11-bridge wlroots-bridge gnome-bridge; do bcommit "$n" src.rs "fix($n): x"; done
bcommit wlroots-bridge .github/workflows/ci.yml "ci: change"
NEWO=$(git -C "$CL/cu-overlay" rev-parse HEAD)
bpin gnome-bridge cu-overlay "$NEWO"
prepb >/dev/null
for n in "${ALL[@]}"; do bgate "$n" green; done
bgate cu-overlay red                          # gate red -> cu-overlay skipped -> gnome-bridge pin unavailable
jq '.gates |= map(select(.gate != "bridge-cu-abort-watch"))' "$RD/verify.json" >"$RD/v.tmp" && mv "$RD/v.tmp" "$RD/verify.json"
ADV="$BW/adv"; git clone -q "$GH/patrickjaja/cu-atspi.git" "$ADV"; echo moved >"$ADV/m"; gitc -C "$ADV" add -A; gitc -C "$ADV" commit -qm "someone else"; git -C "$ADV" push -q origin main 2>/dev/null
MOVED=$(rmain cu-atspi); X0=$(rmain x11-bridge)
OUT=$(KEYS_UNSET="x11-bridge" pushb); rc=$?
expect_eq "skips: exit 0" "$rc" "0"
expect_has "skip remote moved: reason" "$(bstat cu-atspi)" "skipped|remote main moved"
expect_eq "skip remote moved: remote untouched" "$(rmain cu-atspi)" "$MOVED"
expect_has "skip gate red: reason" "$(bstat cu-overlay)" "skipped|gate bridge-cu-overlay is red"
expect_has "skip gate missing: reason" "$(bstat cu-abort-watch)" "skipped|gate bridge-cu-abort-watch is missing"
expect_has "skip key missing: reason" "$(bstat x11-bridge)" "skipped|secret BRIDGE_KEY_X11_BRIDGE is not set"
expect_eq "skip key missing: remote untouched" "$(rmain x11-bridge)" "$X0"
expect_has "skip .github: reason" "$(bstat wlroots-bridge)" "skipped|a commit touches .github/"
expect_has "skip pin not on GitHub: reason" "$(bstat gnome-bridge)" "skipped|pins cu-overlay ${NEWO:0:12}"
expect_eq "skip pin not on GitHub: remote untouched" "$(rmain gnome-bridge)" "$(awk -F'\t' '$1=="gnome-bridge"{print $2}' "$BASES")"
expect_eq "skips: repository without commits gets no result" "$(bstat kwin-portal-bridge)" "null|"
expect_eq "skips: nothing pushed at all" "$(jq '[.results[] | select(.status=="pushed")] | length' "$RD/bridge-push.json")" "0"
B=$(bbody)
expect_has "body skipped: reason shown" "$B" "gate bridge-cu-overlay is red"
expect_has "body skipped: bundle named" "$B" "bridge-cu-overlay.bundle"
expect_lacks "body skipped: no commit link for skipped" "$B" "https://github.com/patrickjaja/cu-overlay/commit/"
expect_has "body skipped: artifact named" "$B" "auto-update-result"

# one skipped, others pushed
mkbw mixed
bcommit cu-atspi src.rs "fix: a"; bcommit cu-abort-watch src.rs "fix: w"; bcommit kwin-portal-bridge src.rs "fix: k"
prepb >/dev/null; bgate cu-atspi green; bgate cu-abort-watch red; bgate kwin-portal-bridge green
OUT=$(pushb)
expect_eq "mixed: cu-atspi pushed" "$(bstat cu-atspi)" "pushed|"
expect_has "mixed: cu-abort-watch skipped" "$(bstat cu-abort-watch)" "skipped|"
expect_eq "mixed: kwin-portal-bridge pushed after a skip" "$(bstat kwin-portal-bridge)" "pushed|"
OUTP=$(bpub 0)
expect_has "zero cde commits, bridges pushed: issue comment" "$OUTP" "DRY-RUN: gh issue comment 375"
expect_has "zero cde commits: comment says no changes" "$OUTP" "no changes"
expect_has "zero cde commits: comment lists pushed bridge" "$OUTP" "pushed to main: patrickjaja/cu-atspi (1 commit)"
expect_has "zero cde commits: comment lists skipped bridge" "$OUTP" "skipped: patrickjaja/cu-abort-watch (gate bridge-cu-abort-watch is red)"
OUTP=$(bpub 3)
expect_has "PR comment lists bridge commits" "$OUTP" "patrickjaja/kwin-portal-bridge (1 commit)"
expect_has "PR body file has the section" "$(cat "$RD/pr-body.md")" "## Bridge commits"
OUTP=$(DRY_PR_CREATE_FAIL="boom" bpub 3)
expect_has "PR create failure comment lists bridge commits" "$OUTP" "pushed to main: patrickjaja/cu-atspi"
expect_lacks "publish: key never in output" "$OUTP" "FAKEKEYMATERIAL"

# a bridge whose pinned crate commit was pushed in this run is pushed too
mkbw pinok
bcommit cu-abort-watch src.rs "feat: w"; NEWW=$(git -C "$CL/cu-abort-watch" rev-parse HEAD)
bpin wlroots-bridge cu-abort-watch "$NEWW"
prepb >/dev/null; bgate cu-abort-watch green; bgate wlroots-bridge green
OUT=$(pushb)
expect_eq "pin to crate pushed in this run: crate pushed" "$(bstat cu-abort-watch)" "pushed|"
expect_eq "pin to crate pushed in this run: bridge pushed" "$(bstat wlroots-bridge)" "pushed|"

# rehearsal never pushes
mkbw reh
bcommit cu-atspi src.rs "fix: a"; bcommit x11-bridge src.rs "fix: x"
prepb true >/dev/null; bgate cu-atspi green; bgate x11-bridge green
A0=$(rmain cu-atspi); X0=$(rmain x11-bridge)
OUT=$(pushb)
expect_has "rehearsal: crate skipped" "$(bstat cu-atspi)" "skipped|rehearsal"
expect_has "rehearsal: bridge skipped" "$(bstat x11-bridge)" "skipped|rehearsal"
expect_eq "rehearsal: crate remote untouched" "$(rmain cu-atspi)" "$A0"
expect_eq "rehearsal: bridge remote untouched" "$(rmain x11-bridge)" "$X0"
# status.json alone saying rehearsal is enough
mkbw reh2
bcommit cu-atspi src.rs "fix: a"; prepb >/dev/null; bgate cu-atspi green
jq '.rehearsal = true' "$RD/status.json" >"$RD/s.tmp" && mv "$RD/s.tmp" "$RD/status.json"
OUT=$(pushb)
expect_has "rehearsal from status.json: skipped" "$(bstat cu-atspi)" "skipped|rehearsal"

# a pin to a repository that is not a listed crate; a bridges.json that names another repository
mkbw foreign
bcommit wlroots-bridge src.rs "fix: w"
sed -i -E 's|https://github.com/patrickjaja/cu-overlay"|https://github.com/someone/cu-overlay"|' "$CL/wlroots-bridge/Cargo.toml"
gitc -C "$CL/wlroots-bridge" add -A; gitc -C "$CL/wlroots-bridge" commit -qm "chore: move pin"
bcommit cu-atspi src.rs "fix: a"
prepb >/dev/null; bgate wlroots-bridge green; bgate cu-atspi green
jq '(.repos[] | select(.name == "cu-atspi") | .repo) = "patrickjaja/claude-desktop-extra"' "$RD/bridges.json" >"$RD/b.tmp" && mv "$RD/b.tmp" "$RD/bridges.json"
OUT=$(pushb)
expect_has "foreign pin: skipped" "$(bstat wlroots-bridge)" "skipped|refused git dependency cu-overlay: points at someone/cu-overlay"
expect_eq "repository from the list file, not bridges.json: pushed to the listed one" "$(bstat cu-atspi)" "pushed|"
expect_eq "repository from the list file: listed remote moved" "$(rmain cu-atspi)" "$(git -C "$CL/cu-atspi" rev-parse HEAD)"
expect_eq "repository from the list file: recorded repo" "$(jq -r '.results[] | select(.name=="cu-atspi") | .repo' "$RD/bridge-push.json")" "patrickjaja/cu-atspi"

# git dependency forms in Cargo.toml (rule: only the shared crates, only by full rev; crates too)
bset() { # bset <name> <path> <content> <subject>: write a file and commit it
  mkdir -p "$(dirname "$CL/$1/$2")"; printf '%s\n' "$3" >"$CL/$1/$2"; gitc -C "$CL/$1" add -A; gitc -C "$CL/$1" commit -qm "$4"
}
mkbw forms
RA=$(rmain cu-atspi); RO=$(rmain cu-overlay)
H='[package]
name = "b"
'
bset x11-bridge Cargo.toml "$H
[dependencies]
cu-atspi = { git = \"https://github.com/patrickjaja/cu-atspi\", branch = \"main\" }" "chore: branch pin"
bset wlroots-bridge Cargo.toml "$H
[dependencies]
cu-atspi = { git = \"https://github.com/patrickjaja/cu-atspi\" }" "chore: no pin"
bset gnome-bridge Cargo.toml "$H
[dependencies]
cu-atspi = { git = \"ssh://git@github.com/patrickjaja/cu-atspi.git\", rev = \"$RA\" }" "chore: ssh url"
bset kwin-portal-bridge Cargo.toml "$H
[dependencies]
serde = \"1\"

[dependencies.cu-atspi]
git = \"https://github.com/patrickjaja/cu-atspi.git\"
rev = \"$RA\"
features = [\"clap\"]

[target.'cfg(unix)'.dev-dependencies]
cu-overlay = { git = \"https://github.com/patrickjaja/cu-overlay\", rev = \"$RO\" }" "chore: section form"
bset cu-overlay Cargo.toml "[package]
name = \"cu-overlay\"

[dependencies.helper]
git = \"https://github.com/patrickjaja/x11-bridge\"
rev = \"$RA\"" "chore: crate with a git dependency"
bset cu-abort-watch Cargo.toml '[package
name = "broken"' "chore: broken toml"
bcommit cu-atspi src.rs "fix: a"
prepb >/dev/null; for n in "${ALL[@]}"; do bgate "$n" green; done
OUT=$(pushb); rc=$?
expect_eq "dep forms: exit 0" "$rc" "0"
expect_has "dep form branch pin: refused" "$(bstat x11-bridge)" "skipped|refused git dependency cu-atspi: not pinned by a full 40-hex rev (branch)"
expect_has "dep form no pin: refused" "$(bstat wlroots-bridge)" "skipped|refused git dependency cu-atspi: not pinned by a full 40-hex rev"
expect_has "dep form ssh URL: refused" "$(bstat gnome-bridge)" "skipped|refused git dependency cu-atspi: URL ssh://git@github.com/patrickjaja/cu-atspi.git is not https://github.com/"
expect_eq "dep form section + target table, valid pins: pushed" "$(bstat kwin-portal-bridge)" "pushed|"
expect_has "dep form in a crate (section, foreign repo): refused" "$(bstat cu-overlay)" "skipped|refused git dependency helper: points at patrickjaja/x11-bridge"
expect_has "dep form unparsable Cargo.toml: refused" "$(bstat cu-abort-watch)" "skipped|cannot parse Cargo.toml"
expect_eq "dep forms: crate without git dependencies pushed" "$(bstat cu-atspi)" "pushed|"
expect_eq "dep forms: refused bridge remote untouched" "$(rmain x11-bridge)" "$(awk -F'\t' '$1=="x11-bridge"{print $2}' "$BASES")"

mkbw forms2
RA=$(rmain cu-atspi)
bset x11-bridge Cargo.toml "$H
[dependencies.cu-atspi]
git = \"https://github.com/patrickjaja/cu-atspi\"
branch = \"main\"" "chore: section branch"
bset wlroots-bridge Cargo.toml "$H
[dependencies]
cu-atspi = { git = \"git+https://github.com/patrickjaja/cu-atspi\", rev = \"$RA\" }" "chore: git+ url"
bset gnome-bridge Cargo.toml "$H
[dependencies]
cu-atspi = { git = \"https://github.com/patrickjaja/cu-atspi\", tag = \"v1\" }" "chore: tag"
bset kwin-portal-bridge Cargo.toml "$H
[dependencies]
cu-atspi = { git = \"https://gitlab.com/patrickjaja/cu-atspi\", rev = \"$RA\" }" "chore: other host"
bset cu-atspi .cargo/config.toml '[patch."https://github.com/patrickjaja/cu-overlay"]
cu-overlay = { path = "../x" }' "chore: config patch"
bset cu-abort-watch sub/Cargo.toml "[package]
name = \"member\"
[build-dependencies]
x = { git = \"https://github.com/someone/x\", rev = \"$RA\" }" "chore: member with foreign git dep"
prepb >/dev/null; for n in "${ALL[@]}"; do bgate "$n" green; done
OUT=$(pushb)
expect_has "dep form section + branch: refused" "$(bstat x11-bridge)" "skipped|refused git dependency cu-atspi: not pinned by a full 40-hex rev (branch)"
expect_has "dep form git+ URL: refused" "$(bstat wlroots-bridge)" "skipped|refused git dependency cu-atspi: URL git+https://"
expect_has "dep form tag: refused" "$(bstat gnome-bridge)" "skipped|refused git dependency cu-atspi: not pinned by a full 40-hex rev (tag)"
expect_has "dep form other host: refused" "$(bstat kwin-portal-bridge)" "skipped|refused git dependency cu-atspi: URL https://gitlab.com/"
expect_has "cargo config patch: refused" "$(bstat cu-atspi)" "skipped|.cargo/config.toml has [patch]"
expect_has "member Cargo.toml checked too: refused" "$(bstat cu-abort-watch)" "skipped|sub/Cargo.toml: refused git dependency x: points at someone/x"

# rejected push and missing bundle
mkbw rej
bcommit cu-atspi src.rs "fix: a"; bcommit x11-bridge src.rs "fix: x"; bcommit gnome-bridge src.rs "fix: g"
prepb >/dev/null; bgate cu-atspi green; bgate x11-bridge green; bgate gnome-bridge green
printf '#!/bin/sh\necho "remote: BRIDGE-HOOK-REJECT" >&2\nexit 1\n' >"$GH/patrickjaja/cu-atspi.git/hooks/pre-receive"; chmod +x "$GH/patrickjaja/cu-atspi.git/hooks/pre-receive"
rm "$RD/bridge-x11-bridge.bundle"
OUT=$(pushb)
expect_has "rejected push: skipped with reason" "$(bstat cu-atspi)" "skipped|push rejected"
expect_has "missing bundle: skipped" "$(bstat x11-bridge)" "skipped|bundle"
expect_eq "rejected push: later repository still pushed" "$(bstat gnome-bridge)" "pushed|"

# DRY_RUN: printed, not pushed
mkbw dry
bcommit cu-atspi src.rs "fix: a"; NEWA=$(git -C "$CL/cu-atspi" rev-parse HEAD); bpin kwin-portal-bridge cu-atspi "$NEWA"
prepb >/dev/null; bgate cu-atspi green; bgate kwin-portal-bridge green
A0=$(rmain cu-atspi); K0=$(rmain kwin-portal-bridge)
OUT=$( cd "$BW" && DRY_RUN=1 RESULT_DIR="$RD" BRIDGE_FETCH_TEMPLATE="$GH/%s.git" BRIDGE_KEY_CU_ATSPI="$FAKEKEY" BRIDGE_KEY_KWIN_PORTAL_BRIDGE="$FAKEKEY" \
  TMPDIR="$BW/tmpdir" bash "$S" push-bridges 2>&1 )
expect_has "dry run: push printed" "$OUT" "DRY-RUN: git push git@github.com:patrickjaja/cu-atspi.git $NEWA:refs/heads/main"
expect_eq "dry run: remote untouched" "$(rmain cu-atspi)" "$A0"
expect_eq "dry run: bridge pinning the simulated crate push is pushed (simulated)" "$(bstat kwin-portal-bridge)" "pushed|"
expect_eq "dry run: bridge remote untouched" "$(rmain kwin-portal-bridge)" "$K0"
expect_eq "dry run: marked simulated" "$(jq -r '.results[0].simulated' "$RD/bridge-push.json")" "true"
expect_lacks "dry run: key not printed" "$OUT" "FAKEKEYMATERIAL"
expect_has "dry run body: says simulated" "$(bbody)" "dry run"
OUT=$( cd "$BW" && DRY_RUN=1 RESULT_DIR="$RD" BRIDGE_KEY="$FAKEKEY" bash "$S" push-bridge cu-atspi 2>&1 ); rc=$?
expect_eq "dry run without local mirrors: exit 0" "$rc" "0"
expect_has "dry run without local mirrors: skipped, no network" "$(bstat cu-atspi)" "skipped|dry run without local mirrors"

# missing / corrupt bridges.json, and no section when no bridge changed
for kind in missing corrupt; do
  d=$(mkres br-$kind success 2 false green report-full.md)
  if [ "$kind" = corrupt ]; then echo '{nope' >"$d/bridges.json"; fi
  out=$(RESULT_DIR="$d" GH_STUB=1 bash "$S" push-bridges 2>&1); rc=$?
  expect_eq "push-bridges $kind bridges.json: exit 0" "$rc" "0"
  expect_has "push-bridges $kind bridges.json: note" "$out" "bridges.json"
  B=$(body "$d")
  expect_has "render-body $kind bridges.json: section with note" "$B" "## Bridge commits"
  expect_has "render-body $kind bridges.json: note" "$B" "did not produce a result"
  OUT=$(DRY_OPEN_PRS_JSON='[]' pub "$d"); rc=$?
  expect_eq "publish $kind bridges.json: exit 0" "$rc" "0"
  expect_has "publish $kind bridges.json: comment note" "$OUT" "Bridge commits: no result"
done
d=$(mkres br-none success 2 false green report-full.md)
echo '{"rehearsal":false,"repos":[]}' >"$d/bridges.json"
B=$(body "$d")
expect_lacks "render-body no bridge changes: no section" "$B" "## Bridge commits"
OUT=$(DRY_OPEN_PRS_JSON='[]' pub "$d")
expect_lacks "publish no bridge changes: comment silent about bridges" "$OUT" "Bridge commits"

##### global hygiene #####
if [ -z "$(grep -F "$EMDASH" "$S" "$BS" "$ROOT/.github/scripts/auto-update-verify.sh" "$ROOT/.github/auto-update-bridges.txt" "$ROOT/.github/workflows/auto-update.yml" "${BASH_SOURCE[0]}" || true)" ]; then pass "no em-dash in scripts"; else fail "no em-dash in scripts"; fi

echo
if [ "$FAILS" -eq 0 ]; then echo "ALL PASSED"; else echo "$FAILS FAILED"; exit 1; fi
