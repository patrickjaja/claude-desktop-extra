#!/usr/bin/env bash
# auto-update-publish.sh - decisions, bundle handling and PR publishing of the Auto Update workflow.
#
# Usage: auto-update-publish.sh <subcommand> [args]
#   should-dispatch <version>       loop guard: "dispatch" or "skip: <reason>"
#   classify <stream.jsonl> <exit>  print the end value of a Claude run
#   prepare-bundle                  env VERSION BASE_SHA END RUN_URL ISSUE REHEARSAL BUNDLE_OUT [AUTO_UPDATE_DIR]
#   scan-transcript <file>          env SCAN_SECRET; exit 3 (file deleted) when the secret occurs
#   render-body                     env VERSION ISSUE RESULT_DIR REPO [RUN_URL]; PR body on stdout
#   publish                         env REPO VERSION ISSUE RESULT_DIR BUNDLE RUN_URL
#   release-on-merge <event.json>   "dispatch <version>" or "skip: <reason>": dispatch only for a merged
#                                   PR into master from head auto-update/v<X.Y.Z> in this same repository.
#                                   No label check: a PR opened by hand from the compare link (when Actions
#                                   may not create PRs) has no label; the same-repo branch name is the identity.
#   push-ref <src> <branch>         internal: guarded push (used by publish, and by the test)
#
# Computer Use bridge repositories (list: .github/auto-update-bridges.txt, in push order):
#   prepare-bridges                 update job; env BRIDGES_DIR BRIDGE_BASES [REHEARSAL AUTO_UPDATE_DIR].
#                                   Per clone with commits ahead of its base: bundle bridge-<name>.bundle;
#                                   uncommitted leftovers go to <name>-uncommitted.patch (never committed).
#                                   Writes bridges.json (always, "repos": [] when nothing changed).
#   push-bridge <name>              publish job; env RESULT_DIR BRIDGE_KEY BRIDGE_KNOWN_HOSTS. Pushes that
#                                   repository's bundle to main when every rule holds, else records why
#                                   not; result upserted into RESULT_DIR/bridge-push.json. Exit 0 either way.
#   push-bridges                    every repository in list order, key from BRIDGE_KEY_<NAME> (the test).
#   Bridge env: BRIDGE_FETCH_TEMPLATE (printf template for reads, default https://github.com/%s.git),
#   BRIDGE_PUSH_TEMPLATE (default git@github.com:%s.git). Under DRY_RUN or GH_STUB reads need
#   BRIDGE_FETCH_TEMPLATE (local mirrors; otherwise every repository is skipped, no network);
#   DRY_RUN prints the push, GH_STUB pushes for real only to BRIDGE_PUSH_TEMPLATE.
#
# Optional env: AUTO_UPDATE_DIR (default tmp/auto-update), PUSH_REMOTE (default origin),
#   REMOTE (should-dispatch; default https://github.com/$REPO.git when REPO is set, else origin),
#   BRIDGES_LIST (default .github/auto-update-bridges.txt next to this script).
#
# GH_STUB=1: only the gh calls are stubbed (printed as DRY-RUN, reads from the DRY_* variables);
# git runs for real. Used by the offline test to push to a local bare repository.
#
# DRY_RUN=1: every mutating call (git push, git fetch of the bundle, gh label/pr/issue writes)
# is printed as "DRY-RUN: <command>" instead of run. Read calls take their answers from:
#   DRY_REMOTE_BRANCHES   newline separated branch names that exist on the remote
#   DRY_OPEN_PRS_JSON     JSON array like gh's: [{"number":7,"headRefName":"auto-update/v1.2.3"}]
#   DRY_NEW_PR_NUMBER     number the simulated "gh pr create" returns (default 999)
#   DRY_PR_CREATE_FAIL    when set, the simulated "gh pr create" fails with this text as stderr
# GITHUB_STEP_SUMMARY: when set, publish appends a heading and the rendered PR body to that file.
# publish exits 4 when the branch was pushed but the pull request could not be created.
#
# No em-dash characters anywhere (also none in generated text).
set -euo pipefail
shopt -s inherit_errexit

BRANCH_PREFIXES=("auto-update/v" "auto-update-rehearsal/v" "auto-update-rehearsal-base/v")
REPORT_LIMIT=55000
EMDASH="$(printf '\xe2\x80\x94')"
AUTO_UPDATE_DIR="${AUTO_UPDATE_DIR:-tmp/auto-update}"
PUSH_REMOTE="${PUSH_REMOTE:-origin}"
BRIDGES_LIST="${BRIDGES_LIST:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/auto-update-bridges.txt}"

die() { echo "auto-update-publish: $*" >&2; exit 1; }
is_dry() { [ "${DRY_RUN:-0}" = "1" ]; }
gh_stub() { is_dry || [ "${GH_STUB:-0}" = "1" ]; }
is_true() { case "${1:-}" in true | 1 | yes) return 0 ;; *) return 1 ;; esac; }

# ---- wrappers around every network or mutating call ----

mutate() { # mutate <command...>
  if is_dry; then
    echo "DRY-RUN: $*"
  else
    "$@"
  fi
}

mutate_gh() { # mutate_gh <gh args...>: printed instead of run under DRY_RUN or GH_STUB
  if gh_stub; then
    echo "DRY-RUN: gh $*"
  else
    gh "$@"
  fi
}

remote_has_branch() { # remote_has_branch <remote> <branch>
  local remote="$1" branch="$2" rc=0
  if is_dry; then
    printf '%s\n' "${DRY_REMOTE_BRANCHES:-}" | grep -qxF -- "$branch"
    return
  fi
  git ls-remote --exit-code --heads "$remote" "refs/heads/$branch" >/dev/null 2>&1 || rc=$?
  case "$rc" in
    0) return 0 ;;
    2) return 1 ;;
    *) die "git ls-remote $remote failed (exit $rc)" ;;
  esac
}

open_prs_json() { # JSON array of {number, headRefName}
  if gh_stub; then
    printf '%s\n' "${DRY_OPEN_PRS_JSON:-[]}"
  else
    gh pr list -R "$REPO" --state open --limit 200 --json number,headRefName
  fi
}

# ---- helpers ----

guard_branch() {
  local b="$1" p
  for p in "${BRANCH_PREFIXES[@]}"; do
    case "$b" in "$p"*) return 0 ;; esac
  done
  die "refusing to push branch '$b' (allowed prefixes: ${BRANCH_PREFIXES[*]})"
}

push_ref() { # push_ref <src> <branch> [--force]
  local src="$1" branch="$2" force="${3:-}"
  guard_branch "$branch"
  if [ -n "$force" ]; then
    mutate git push --force "$PUSH_REMOTE" "$src:refs/heads/$branch"
  else
    mutate git push "$PUSH_REMOTE" "$src:refs/heads/$branch"
  fi
}

# sync_workflows <ref> <master_sha>: print a commit id whose .github/workflows/ equals master's.
# The ref itself when it already does; else one commit on top of it. Index plumbing with a
# temporary GIT_INDEX_FILE: the work tree, the real index and HEAD are never touched.
sync_workflows() {
  local ref="$1" master="$2" idx tree commit
  if git diff --quiet "$master" "$ref" -- .github/workflows; then
    git rev-parse "$ref^{commit}"
    return
  fi
  idx="$(mktemp -u)"
  GIT_INDEX_FILE="$idx" git read-tree "$ref"
  GIT_INDEX_FILE="$idx" git rm -r -q -f --cached --ignore-unmatch .github/workflows
  if git cat-file -e "$master:.github/workflows" 2>/dev/null; then
    GIT_INDEX_FILE="$idx" git read-tree --prefix=.github/workflows/ "$master:.github/workflows"
  fi
  tree="$(GIT_INDEX_FILE="$idx" git write-tree)"
  rm -f "$idx"
  commit="$(GIT_AUTHOR_NAME="github-actions[bot]" GIT_AUTHOR_EMAIL="41898282+github-actions[bot]@users.noreply.github.com" \
    GIT_COMMITTER_NAME="github-actions[bot]" GIT_COMMITTER_EMAIL="41898282+github-actions[bot]@users.noreply.github.com" \
    git commit-tree "$tree" -p "$ref" -m "chore(auto-update): sync workflow files with master

Auto-Update-Run: ${RUN_URL:-}")"
  echo "$commit"
}

summary() { # summary <PR link or "no pull request">: result on the run page
  [ -n "${GITHUB_STEP_SUMMARY:-}" ] || return 0
  {
    echo "### Automated /update v$VERSION: $1"
    echo
    cat "$RESULT_DIR/pr-body.md" 2>/dev/null || true
    echo
  } >>"$GITHUB_STEP_SUMMARY"
}

check_version() {
  [[ "$1" =~ ^[0-9]+(\.[0-9]+)+$ ]] || die "malformed version '$1'"
}

NO_VERIFY_SENTENCE="The workflow's verification did not produce a result (it timed out or crashed); see the run log."

# verify_overall <verify.json>: green | red | none (file absent, not JSON, or no usable "overall")
verify_overall() {
  local o
  [ -f "$1" ] || { echo none; return; }
  o="$(jq -r '.overall // empty' "$1" 2>/dev/null)" || o=""
  case "$o" in green | red) echo "$o" ;; *) echo none ;; esac
}

# truncate_chars <limit>: stdin to stdout cut at <limit> characters (not bytes), never inside a
# multi-byte sequence, whatever the locale; exit 10 when it cut.
truncate_chars() {
  python3 -I -c '
import sys
limit = int(sys.argv[1])
t = sys.stdin.buffer.read().decode("utf-8", "replace")
cut = len(t) > limit
sys.stdout.buffer.write(t[:limit].encode("utf-8"))
sys.exit(10 if cut else 0)
' "$1"
}

strip_emdash() { sed "s/$EMDASH/-/g"; }

end_reason() { # end value -> words
  case "$1" in
    success) echo "" ;;
    time_cap) echo "the run reached its time cap before finishing" ;;
    usage_limit) echo "the Claude usage limit was reached" ;;
    auth) echo "the Claude token was rejected (authentication failed)" ;;
    *) echo "the Claude session ended with an error" ;;
  esac
}

signoff_count() { # signoff_count <report.md>
  [ -f "$1" ] || { echo 0; return; }
  awk '
    /^#{1,6}[ \t]/ {
      match($0, /^#+/); lvl = RLENGTH
      if (insec && lvl <= seclvl) insec = 0
      if (tolower($0) ~ /needs maintainer sign-off/) { insec = 1; seclvl = lvl }
      next
    }
    insec && /^([-*]|[0-9]+[.)])[ \t]/ { n++ }
    END { print n + 0 }
  ' "$1"
}

# ---- subcommands ----

cmd_should_dispatch() {
  local version="${1:?version}" remote
  check_version "$version"
  remote="${REMOTE:-}"
  if [ -z "$remote" ]; then
    if [ -n "${REPO:-}" ]; then remote="https://github.com/$REPO.git"; else remote="origin"; fi
  fi
  if remote_has_branch "$remote" "auto-update/v$version"; then
    echo "skip: branch auto-update/v$version already exists (at most one automatic run per version)"
  else
    echo "dispatch"
  fi
}

cmd_classify() {
  local file="${1:?stream file}" code="${2:?exit code}" res_lines="" last="" has_err=""
  local limit_re='usage limit|spend limit|rate[ _-]?limit|limit reached|hit your ([a-z ]* )?limit|too many requests'
  local auth_re='authentication|unauthori[sz]ed|invalid[a-z _-]*(token|api key)|oauth token|\b401\b'
  if [ "$code" = "124" ]; then echo time_cap; return; fi
  if [ -f "$file" ]; then
    res_lines="$(jq -cR 'fromjson? | select(type == "object" and .type == "result")' "$file" 2>/dev/null || true)"
    last="$(tail -n 1 <<<"$res_lines")"
    if [ -n "$res_lines" ]; then
      has_err="$(jq -c 'select((.is_error // false) == true)' <<<"$res_lines" 2>/dev/null | head -n 1 || true)"
    fi
    if [ "$code" = "0" ] && [ -n "$last" ] && [ -z "$has_err" ] \
      && [ "$(jq -r '(.subtype == "success") and ((.is_error // false) == false)' <<<"$last")" = "true" ]; then
      echo success; return
    fi
    if [ -n "$res_lines" ] && grep -qiE "$limit_re" <<<"$res_lines"; then
      echo usage_limit; return
    fi
    if [ -n "$res_lines" ] && grep -qiE "$auth_re" <<<"$res_lines"; then
      echo auth; return
    fi
    if grep -qiE "$limit_re" "$file"; then
      echo usage_limit; return
    fi
    if grep -qiE "$auth_re" "$file"; then
      echo auth; return
    fi
  fi
  echo error
}

cmd_prepare_bundle() {
  : "${VERSION:?}" "${BASE_SHA:?}" "${END:?}" "${BUNDLE_OUT:?}"
  local run_url="${RUN_URL:-}" issue="${ISSUE:-}" rehearsal=false head commits dropped=false
  is_true "${REHEARSAL:-false}" && rehearsal=true
  mkdir -p "$AUTO_UPDATE_DIR"
  head="$(git rev-parse HEAD)"
  commits="$(git rev-list --count "$BASE_SHA..HEAD")"
  rm -f "$BUNDLE_OUT"

  if [ "$commits" -gt 0 ] && ! git diff --quiet "$BASE_SHA" HEAD -- .github/workflows/; then
    git diff "$BASE_SHA" HEAD -- .github/workflows/ >"$AUTO_UPDATE_DIR/workflow-changes.patch"
    dropped=true
    # Same tree as HEAD, but .github/workflows/ as it was at BASE_SHA; one squashed commit.
    local idx tree msg
    idx="$(mktemp -u)"
    GIT_INDEX_FILE="$idx" git read-tree HEAD
    GIT_INDEX_FILE="$idx" git rm -r -q -f --cached --ignore-unmatch .github/workflows
    if git cat-file -e "$BASE_SHA:.github/workflows" 2>/dev/null; then
      GIT_INDEX_FILE="$idx" git read-tree --prefix=.github/workflows/ "$BASE_SHA:.github/workflows"
    fi
    tree="$(GIT_INDEX_FILE="$idx" git write-tree)"
    rm -f "$idx"
    if [ "$tree" = "$(git rev-parse "$BASE_SHA^{tree}")" ]; then
      commits=0
    else
      msg="Update to v$VERSION (automated /update, squashed)

Changes under .github/workflows/ were dropped from this branch (the Actions
token cannot push them); the diff is in workflow-changes.patch of the run artifact.

Auto-Update-Run: $run_url"
      head="$(GIT_AUTHOR_NAME="${GIT_AUTHOR_NAME:-patrickjaja}" \
        GIT_AUTHOR_EMAIL="${GIT_AUTHOR_EMAIL:-9498720+patrickjaja@users.noreply.github.com}" \
        GIT_COMMITTER_NAME="${GIT_COMMITTER_NAME:-github-actions[bot]}" \
        GIT_COMMITTER_EMAIL="${GIT_COMMITTER_EMAIL:-41898282+github-actions[bot]@users.noreply.github.com}" \
        git commit-tree "$tree" -p "$BASE_SHA" -m "$msg")"
      commits=1
    fi
  fi

  if [ "$commits" -gt 0 ]; then
    git branch -f auto-update-export "$head" >/dev/null
    git bundle create "$BUNDLE_OUT" "$BASE_SHA..auto-update-export" >/dev/null 2>&1
  fi

  jq -n --arg version "$VERSION" --arg end "$END" --argjson rehearsal "$rehearsal" \
    --arg base "$BASE_SHA" --arg head "$head" --argjson commits "$commits" \
    --argjson dropped "$dropped" --arg run_url "$run_url" --arg issue "$issue" \
    '{version:$version,end:$end,rehearsal:$rehearsal,base_sha:$base,head_sha:$head,commits:$commits,workflow_changes_dropped:$dropped,run_url:$run_url,issue:$issue}' \
    >"$AUTO_UPDATE_DIR/status.json"
  echo "prepare-bundle: $commits commit(s), end=$END, workflow changes dropped=$dropped"
}

cmd_scan_transcript() {
  local file="${1:?file}"
  [ -n "${SCAN_SECRET:-}" ] || die "SCAN_SECRET is empty; refusing to treat the file as clean"
  [ -f "$file" ] || die "no such file: $file"
  if grep -qF -f <(printf '%s\n' "$SCAN_SECRET") "$file"; then
    rm -f "$file"
    echo "WARNING: the transcript contained the Claude token; $file was deleted and will not be uploaded" >&2
    exit 3
  fi
  echo "scan-transcript: clean"
}

cmd_render_body() {
  : "${VERSION:?}" "${RESULT_DIR:?}" "${REPO:?}"
  local issue="${ISSUE:-}" st="$RESULT_DIR/status.json" vf="$RESULT_DIR/verify.json"
  local end=error rehearsal=false dropped=false run_url="${RUN_URL:-}" overall reason line report="" rc=0
  if [ -f "$st" ]; then
    end="$(jq -r '.end // "error"' "$st")"
    rehearsal="$(jq -r '.rehearsal // false' "$st")"
    dropped="$(jq -r '.workflow_changes_dropped // false' "$st")"
    [ -n "$run_url" ] || run_url="$(jq -r '.run_url // ""' "$st")"
  fi
  overall="$(verify_overall "$vf")"
  reason="$(end_reason "$end")"
  if [ "$end" = "success" ]; then line="COMPLETE"; else line="INCOMPLETE - $reason"; fi
  local verdict=RED
  [ "$overall" = "green" ] && verdict=GREEN
  [ "$overall" = "none" ] && verdict="RED (no result)"

  {
    echo "**$line** | verification **$verdict**"
    echo
    echo "## Verification"
    echo
    if [ "$overall" = "none" ]; then
      echo "$NO_VERIFY_SENTENCE"
    else
      echo "This table comes from the workflow's own gate run, not from Claude's summary."
      echo
      echo "| gate | status | seconds | log |"
      echo "|---|---|---|---|"
      jq -r '.gates[]? | "| \(.gate) | \(.status) | \(.seconds // "") | \(.log // "") |"' "$vf"
    fi
    echo
    if [ "$dropped" = "true" ]; then
      echo "Note: the run changed files under \`.github/workflows/\`. The Actions token cannot push those, so they were dropped from this branch (squashed into one commit without them). The diff is in \`workflow-changes.patch\` in the \`auto-update-result\` artifact of the run."
      echo
    fi
    bridge_section
    echo "## Report"
    echo
  }

  if [ -f "$RESULT_DIR/report.md" ]; then
    report="$(strip_emdash <"$RESULT_DIR/report.md" | truncate_chars "$REPORT_LIMIT")" || rc=$?
    if [ "$rc" -eq 10 ]; then
      printf '%s\n\n' "$report"
      echo "_(Report truncated at $REPORT_LIMIT characters. The full report is \`report.md\` in the \`auto-update-result\` artifact of the run.)_"
    else
      printf '%s\n' "$report"
    fi
  else
    echo "No report: the session ended before writing one (there is no \`report.md\` for this run)."
  fi
  echo

  echo "## After merge"
  echo
  if is_true "$rehearsal"; then
    echo "This PR is a rehearsal of the auto-update pipeline. It must be closed unmerged; merging it does nothing useful and no release is dispatched for a rehearsal."
  else
    echo "1. Before merging, click \"Ready for review\" and wait for the PR build to finish."
    echo "2. Merging dispatches the release run for v$VERSION. A green run bumps \`.upstream-version\` and closes the tracking issue."
    echo "3. A red release run comments on the issue and does not start another automatic run. Re-dispatch by hand with: \`gh workflow run auto-update.yml -R $REPO -f version=$VERSION\`"
    echo "4. Work through the report's \"Not verified live\" list on a real install."
  fi
  echo
  [ -z "$issue" ] || { echo "Refs #$issue"; echo; }
  [ -z "$run_url" ] || echo "Run: $run_url"
}

cmd_publish() {
  : "${REPO:?}" "${VERSION:?}" "${RESULT_DIR:?}"
  check_version "$VERSION"
  local st="$RESULT_DIR/status.json" vf="$RESULT_DIR/verify.json"
  [ -f "$st" ] || die "missing $st"
  local issue="${ISSUE-}" run_url="${RUN_URL:-}" end commits rehearsal base_sha overall verdict state
  end="$(jq -r '.end' "$st")"
  commits="$(jq -r '.commits' "$st")"
  rehearsal="$(jq -r '.rehearsal // false' "$st")"
  base_sha="$(jq -r '.base_sha // ""' "$st")"
  [ -n "${ISSUE+x}" ] || issue="$(jq -r '.issue // ""' "$st")"
  [ -n "$run_url" ] || run_url="$(jq -r '.run_url // ""' "$st")"
  overall="$(verify_overall "$vf")"
  verdict=RED; [ "$overall" = "green" ] && verdict=GREEN
  local verify_note=""
  if [ "$overall" = "none" ]; then verdict="RED (no result)"; verify_note=" $NO_VERIFY_SENTENCE"; fi
  state=COMPLETE; [ "$end" = "success" ] || state="INCOMPLETE ($(end_reason "$end"))"
  local auth_note=""
  [ "$end" != "auth" ] || auth_note=" The Claude token was rejected; the secret CLAUDE_TOKEN_CI needs rotating."
  local comment_issue=false bridge_note
  if [ -n "$issue" ] && ! is_true "$rehearsal"; then comment_issue=true; fi
  bridge_note="$(bridge_comment)"
  ISSUE="$issue" RUN_URL="$run_url" cmd_render_body >"$RESULT_DIR/pr-body.md"

  if [ "$commits" = "0" ]; then
    echo "publish: no commits, no branch and no PR"
    summary "no pull request"
    if [ "$comment_issue" = true ]; then
      mutate_gh issue comment "$issue" -R "$REPO" --body "The auto-update run for v$VERSION made no changes in this repository, so no PR was opened. Verification: $verdict. Run ended: $state. Run: $run_url.$verify_note$auth_note$bridge_note"
    fi
    return 0
  fi

  local head base label title prefix=""
  if is_true "$rehearsal"; then
    head="auto-update-rehearsal/v$VERSION"
    base="auto-update-rehearsal-base/v$VERSION"
    label="auto-update-rehearsal"
    prefix="[rehearsal] "
    [ -n "$base_sha" ] || die "rehearsal needs base_sha in status.json"
  else
    head="auto-update/v$VERSION"
    base="master"
    label="auto-update"
  fi
  guard_branch "$head"
  title="${prefix}Update to v$VERSION (automated /update)"

  mutate git fetch "${BUNDLE:?BUNDLE}" "+auto-update-export:refs/heads/$head"
  # The Actions token may only push branches whose .github/workflows/ tree equals the default
  # branch's, so every pushed ref gets one sync commit when it differs.
  local head_sha="$head" base_push="${base_sha:-}" default_branch="${DEFAULT_BRANCH:-master}" master_sha
  mutate git fetch "$PUSH_REMOTE" "$default_branch"
  if ! is_dry; then
    master_sha="$(git rev-parse FETCH_HEAD^{commit})"
    head_sha="$(RUN_URL="$run_url" sync_workflows "$head" "$master_sha")"
    if is_true "$rehearsal"; then base_push="$(RUN_URL="$run_url" sync_workflows "$base_sha" "$master_sha")"; fi
  fi
  push_all() {
    if is_true "$rehearsal"; then
      push_ref "$base_push" "$base" force || return 1
      push_ref "$head_sha" "$head" force || return 1
    else
      push_ref "$head_sha" "$head" || return 1
    fi
  }
  if ! push_all; then
    if [ "$comment_issue" = true ]; then
      mutate_gh issue comment "$issue" -R "$REPO" --body "The auto-update run for v$VERSION could not push branch $head: the remote rejected the push (see the run log for its message). Verification: $verdict. Run ended: $state. Run: $run_url.$verify_note$auth_note$bridge_note"
    fi
    summary "no pull request"
    die "push rejected by the remote; see its message above"
  fi

  local prs existing pr_number="" pr_url errf err ok=1
  prs="$(open_prs_json)"
  existing="$(jq -r --arg h "$head" '[.[] | select(.headRefName == $h)][0].number // empty' <<<"$prs")"
  if [ -n "$existing" ]; then
    pr_number="$existing"
  else
    errf="$(mktemp)"
    if gh_stub; then
      mutate_gh pr create -R "$REPO" --draft --base "$base" --head "$head" --title "$title" --body-file "$RESULT_DIR/pr-body.md"
      if [ -n "${DRY_PR_CREATE_FAIL:-}" ]; then
        printf '%s\n' "$DRY_PR_CREATE_FAIL" >"$errf"; ok=0
      else
        pr_number="${DRY_NEW_PR_NUMBER:-999}"
      fi
    elif pr_url="$(gh pr create -R "$REPO" --draft --base "$base" --head "$head" --title "$title" --body-file "$RESULT_DIR/pr-body.md" 2>"$errf")"; then
      pr_number="${pr_url##*/}"
    else
      ok=0
    fi
    if [ "$ok" = 0 ]; then
      err="$(tr '\n' ' ' <"$errf")"
      rm -f "$errf"
      local hint=""
      if grep -qi 'not permitted to create' <<<"$err"; then
        hint=" Enable the repository setting Settings -> Actions -> General -> Workflow permissions -> \"Allow GitHub Actions to create and approve pull requests\"."
      fi
      echo "::error::pull request create failed: $err$hint"
      if [ "$comment_issue" = true ]; then
        local n
        n="$(signoff_count "$RESULT_DIR/report.md")"
        mutate_gh issue comment "$issue" -R "$REPO" --body "The auto-update run for v$VERSION pushed branch $head, but a pull request could not be created: $err$hint Open it by hand: https://github.com/$REPO/compare/master...$head?expand=1 . Verification: $verdict. Run ended: $state. Needs maintainer sign-off: $n entries. Run: $run_url.$verify_note$auth_note$bridge_note"
      fi
      summary "no pull request"
      exit 4
    fi
    rm -f "$errf"
  fi
  mutate_gh label create "$label" -R "$REPO" --force --description "Automated /update pull request"
  mutate_gh pr edit "$pr_number" -R "$REPO" --title "$title" --body-file "$RESULT_DIR/pr-body.md" --add-label "$label"
  pr_url="https://github.com/$REPO/pull/$pr_number"

  if [ "$comment_issue" = true ]; then
    local n
    n="$(signoff_count "$RESULT_DIR/report.md")"
    mutate_gh issue comment "$issue" -R "$REPO" --body "Auto-update run for v$VERSION: draft PR $pr_url. Verification: $verdict. Run ended: $state. Needs maintainer sign-off: $n entries. Run: $run_url.$verify_note$auth_note$bridge_note"
  fi

  if ! is_true "$rehearsal"; then
    local old
    while IFS= read -r old; do
      [ -n "$old" ] || continue
      [ "$old" = "$pr_number" ] && continue
      mutate_gh pr comment "$old" -R "$REPO" --body "Superseded by #$pr_number (auto-update run for v$VERSION). This PR was left open for the maintainer to close."
    done < <(jq -r '.[] | select(.headRefName | startswith("auto-update/v")) | .number' <<<"$prs")
  fi
  summary "$pr_url"
  echo "publish: PR #$pr_number ($head)"
}

# ---- Computer Use bridge repositories ----

NO_BRIDGES_SENTENCE="The workflow's bridge collection did not produce a result (\`bridges.json\` is missing or unreadable), so no bridge commit was pushed; see the run log."

bridge_entries() { # "<name> <repo> <kind>" per line, in push order
  [ -f "$BRIDGES_LIST" ] || die "no list file $BRIDGES_LIST"
  awk '!/^[ \t]*(#|$)/ { print $1, $2, $3 }' "$BRIDGES_LIST"
}

bridge_keyvar() { local n="${1//-/_}"; echo "BRIDGE_KEY_${n^^}"; }

bridges_ok() { jq -e '.repos | type == "array"' "$1" >/dev/null 2>&1; }

# commits_json <git dir> <base> <head>: [{sha, subject}], oldest first
commits_json() {
  git -C "$1" log --reverse --format='%H%x09%s' "$2..$3" \
    | jq -R -s 'split("\n") | map(select(length > 0) | split("\t") | {sha: .[0], subject: (.[1:] | join("\t"))})'
}

cmd_prepare_bridges() {
  local dir="${BRIDGES_DIR:-}" bases="${BRIDGE_BASES:-}" out="$AUTO_UPDATE_DIR" rehearsal=false
  local repos="[]" name repo kind clone base head commits n dirty patch touches bundle idx
  is_true "${REHEARSAL:-false}" && rehearsal=true
  mkdir -p "$out"
  rm -f "$out"/bridge-*.bundle "$out"/*-uncommitted.patch "$out/bridges.json"
  while read -r name repo kind; do
    clone="$dir/$name"
    base=""
    [ -f "$bases" ] && base="$(awk -F'\t' -v n="$name" '$1 == n { print $2; exit }' "$bases")"
    if [ -z "$base" ] || [ ! -d "$clone/.git" ]; then
      echo "prepare-bridges: $name: no clone or no recorded base, skipped"
      continue
    fi
    head="$(git -C "$clone" rev-parse HEAD)"
    commits="$(commits_json "$clone" "$base" "$head")"
    n="$(jq length <<<"$commits")"
    dirty=false patch=""
    if [ -n "$(git -C "$clone" status --porcelain)" ]; then
      # Leftovers are saved, never committed: a temporary index sees untracked files too.
      dirty=true patch="$name-uncommitted.patch"
      idx="$(mktemp -u)"
      GIT_INDEX_FILE="$idx" git -C "$clone" read-tree HEAD
      GIT_INDEX_FILE="$idx" git -C "$clone" add -A
      GIT_INDEX_FILE="$idx" git -C "$clone" diff --cached --binary HEAD >"$out/$patch"
      rm -f "$idx"
    fi
    [ "$n" -gt 0 ] || [ "$dirty" = true ] || continue
    touches=false bundle=""
    if [ "$n" -gt 0 ]; then
      [ -z "$(git -C "$clone" diff --name-only "$base" "$head" -- .github)" ] || touches=true
      git -C "$clone" branch -f auto-update-export "$head" >/dev/null
      bundle="bridge-$name.bundle"
      git -C "$clone" bundle create "$out/$bundle" "$base..auto-update-export" >/dev/null 2>&1
    fi
    repos="$(jq -c --arg name "$name" --arg repo "$repo" --arg kind "$kind" --arg base "$base" --arg head "$head" \
      --argjson commits "$commits" --argjson dirty "$dirty" --arg patch "$patch" --argjson touches "$touches" \
      --arg bundle "$bundle" \
      '. + [{name:$name, repo:$repo, kind:$kind, base_sha:$base, head_sha:$head, commits:$commits, dirty:$dirty,
             uncommitted_patch:$patch, touches_github:$touches, bundle:$bundle}]' <<<"$repos")"
    echo "prepare-bridges: $name: $n commit(s), dirty=$dirty, touches .github=$touches"
  done < <(bridge_entries)
  jq -n --argjson rehearsal "$rehearsal" --argjson repos "$repos" '{rehearsal:$rehearsal, repos:$repos}' >"$out/bridges.json"
}

# bridge_record <entry json> <status> <reason> <simulated>: upsert into RESULT_DIR/bridge-push.json
bridge_record() {
  local f="$RESULT_DIR/bridge-push.json" cur
  cur="$(jq -c '.results // [] | if type == "array" then . else [] end' "$f" 2>/dev/null)" || cur="[]"
  [ -n "$cur" ] || cur="[]"
  jq -n --argjson cur "$cur" --argjson e "$1" --arg st "$2" --arg reason "$3" --argjson sim "$4" \
    '{results: ([$cur[] | select(.name != $e.name)]
      + [{name:$e.name, repo:$e.repo, kind:$e.kind, status:$st, reason:$reason, simulated:$sim,
          base_sha:$e.base_sha, head_sha:$e.head_sha, commits:$e.commits, bundle:$e.bundle}])}' >"$f.tmp"
  mv "$f.tmp" "$f"
  if [ "$2" = pushed ]; then
    echo "push-bridge $(jq -r .name <<<"$1"): pushed $(jq -r '.commits | length' <<<"$1") commit(s) to main$([ "$4" = true ] && echo ' (simulated)' || true)"
  else
    echo "push-bridge $(jq -r .name <<<"$1"): skipped - $3"
  fi
}

# bridge_git_deps <git dir> <commit> <allowed repos>: checks every Cargo.toml and .cargo/config(.toml)
# of <commit> with a TOML parser. Prints "pin <owner/repo> <rev>" per git dependency, or one line
# "refuse <reason>" when a git dependency is not one of <allowed repos> (space separated) pinned by
# a full 40-hex rev at https://github.com/<owner>/<repo>, when a cargo config redirects
# dependencies ([patch], [source]), or when a file cannot be parsed.
bridge_git_deps() {
  local g="$1" c="$2" allowed="$3" d f
  d="$(mktemp -d)"
  while IFS= read -r f; do
    mkdir -p "$d/$(dirname "$f")"
    git -C "$g" show "$c:$f" >"$d/$f"
  done < <(git -C "$g" ls-tree -r --name-only "$c" | grep -E '(^|/)(Cargo\.toml|\.cargo/config(\.toml)?)$' || true)
  python3 -I - "$d" "$allowed" <<'PY' || echo "refuse could not check the dependencies (checker failed)"
import os, re, sys, tomllib
root, allowed = sys.argv[1], set(sys.argv[2].split())
TABLES = ("dependencies", "dev-dependencies", "build-dependencies", "dev_dependencies", "build_dependencies")
URL = re.compile(r"https://github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\.git)?/?")
REV = re.compile(r"[0-9a-f]{40}")
files = sorted(os.path.relpath(os.path.join(dp, n), root) for dp, _, ns in os.walk(root) for n in ns)
pins = []

def refuse(msg):
    print("refuse " + msg)
    sys.exit(0)

def load(rel):
    try:
        with open(os.path.join(root, rel), "rb") as fh:
            return tomllib.load(fh)
    except Exception as exc:  # any parse problem: never guess
        refuse("cannot parse %s: %s" % (rel, str(exc).splitlines()[0] if str(exc) else type(exc).__name__))

def tables(doc):
    for t in TABLES:
        yield doc.get(t)
    target = doc.get("target") or {}
    if not isinstance(target, dict):
        yield target
    else:
        for sub in target.values():
            if not isinstance(sub, dict):
                yield sub
                continue
            for t in TABLES:
                yield sub.get(t)
    ws = doc.get("workspace") or {}
    yield ws.get("dependencies") if isinstance(ws, dict) else ws
    patch = doc.get("patch") or {}
    if not isinstance(patch, dict):
        yield patch
    else:
        yield from patch.values()
    yield doc.get("replace")

if "Cargo.toml" not in files:
    refuse("no Cargo.toml at the repository root")
for rel in files:
    doc = load(rel)
    where = "" if rel == "Cargo.toml" else rel + ": "
    if os.path.basename(rel) != "Cargo.toml":
        for key in ("patch", "source"):
            if key in doc:
                refuse("%s has [%s] (redirects dependencies)" % (rel, key))
        continue
    for table in tables(doc):
        if table is None:
            continue
        if not isinstance(table, dict):
            refuse("%sunexpected dependency table layout in %s" % (where, rel))
        for name, spec in table.items():
            if not isinstance(spec, dict) or "git" not in spec:
                continue
            url = spec["git"]
            m = URL.fullmatch(url) if isinstance(url, str) else None
            if not m:
                refuse("%srefused git dependency %s: URL %s is not https://github.com/<owner>/<repo>" % (where, name, url))
            repo = "%s/%s" % (m.group(1), m.group(2))
            if repo not in allowed:
                refuse("%srefused git dependency %s: points at %s, not one of the shared crates" % (where, name, repo))
            for key in ("branch", "tag"):
                if key in spec:
                    refuse("%srefused git dependency %s: not pinned by a full 40-hex rev (%s)" % (where, name, key))
            rev = spec.get("rev")
            if not isinstance(rev, str) or not REV.fullmatch(rev):
                refuse("%srefused git dependency %s: not pinned by a full 40-hex rev%s" % (where, name, " (rev %s)" % rev if rev else ""))
            pins.append((repo, rev))
for repo, rev in sorted(set(pins)):
    print("pin %s %s" % (repo, rev))
PY
  rm -rf "$d"
}

BRIDGE_WORK=""
bridge_cleanup() { [ -z "$BRIDGE_WORK" ] || rm -rf "$BRIDGE_WORK"; }

cmd_push_bridge() {
  local name="${1:?name}"
  : "${RESULT_DIR:?}"
  local bj="$RESULT_DIR/bridges.json" vf="$RESULT_DIR/verify.json" st="$RESULT_DIR/status.json"
  local key="${BRIDGE_KEY:-}" keyvar e repo kind base head gate bundle fetch_url push_url r remote actual
  keyvar="$(bridge_keyvar "$name")"
  if ! bridges_ok "$bj"; then
    echo "push-bridge $name: no usable bridges.json in the result; nothing pushed"
    return 0
  fi
  e="$(jq -c --arg n "$name" '[.repos[] | select(.name == $n)][0] // empty' "$bj")"
  if [ -z "$e" ] || [ "$(jq '.commits | length' <<<"$e")" = 0 ]; then
    echo "push-bridge $name: no commits"
    return 0
  fi
  # bridges.json is written in the job that ran Claude: repository and kind come from the list
  # file of this checkout, the rest is checked against the bundle's objects below.
  read -r repo kind < <(bridge_entries | awk -v n="$name" '$1 == n { print $2, $3; exit }') || true
  [ -n "${repo:-}" ] || die "push-bridge: '$name' is not in $BRIDGES_LIST"
  e="$(jq -c --arg repo "$repo" --arg kind "$kind" --arg b "bridge-$name.bundle" \
    '.repo = $repo | .kind = $kind | .bundle = (if .bundle == $b then $b else "" end)' <<<"$e")"
  base="$(jq -r .base_sha <<<"$e")" head="$(jq -r .head_sha <<<"$e")"
  [[ "$base" =~ ^[0-9a-f]{40}$ && "$head" =~ ^[0-9a-f]{40}$ ]] || { bridge_record "$e" skipped "malformed sha in bridges.json" false; return 0; }

  # 1. never from a rehearsal
  if [ "$(jq -r '.rehearsal // false' "$bj")" = true ] || [ "$(jq -r '.rehearsal // false' "$st" 2>/dev/null)" = true ]; then
    bridge_record "$e" skipped "rehearsal run: bridge commits are never pushed" false; return 0
  fi
  # 2. its own gate is green
  gate="$(jq -r --arg g "bridge-$name" '[.gates[]? | select(.gate == $g)][0].status // "missing"' "$vf" 2>/dev/null)" || gate=missing
  [ -n "$gate" ] || gate=missing
  if [ "$gate" != green ]; then
    bridge_record "$e" skipped "gate bridge-$name is $gate" false; return 0
  fi
  bundle="$RESULT_DIR/$(jq -r '.bundle // ""' <<<"$e")"
  if [ ! -f "$bundle" ] || [ "$bundle" = "$RESULT_DIR/" ]; then
    bridge_record "$e" skipped "bundle missing from the artifact (dropped by the token scan or never created)" false; return 0
  fi
  # 5. its key is there
  if [ -z "$key" ]; then
    bridge_record "$e" skipped "secret $keyvar is not set" false; return 0
  fi
  if { is_dry || gh_stub; } && [ -z "${BRIDGE_FETCH_TEMPLATE:-}" ]; then
    bridge_record "$e" skipped "dry run without local mirrors (BRIDGE_FETCH_TEMPLATE unset): nothing read or pushed" false; return 0
  fi
  # shellcheck disable=SC2059
  fetch_url="$(printf "${BRIDGE_FETCH_TEMPLATE:-https://github.com/%s.git}" "$repo")"
  # shellcheck disable=SC2059
  push_url="$(printf "${BRIDGE_PUSH_TEMPLATE:-git@github.com:%s.git}" "$repo")"

  BRIDGE_WORK="$(mktemp -d)"
  trap bridge_cleanup EXIT
  r="$BRIDGE_WORK/repo.git"
  git init -q --bare "$r"
  # 4. remote main is still the recorded base (read over https, no credential)
  if ! git -C "$r" fetch -q "$fetch_url" "+refs/heads/main:refs/remotes/main" 2>"$BRIDGE_WORK/err"; then
    bridge_record "$e" skipped "could not read main of $repo: $(head -c 300 "$BRIDGE_WORK/err" | tr '\n' ' ')" false; bridge_cleanup; return 0
  fi
  remote="$(git -C "$r" rev-parse refs/remotes/main)"
  if [ "$remote" != "$base" ]; then
    bridge_record "$e" skipped "remote main moved (now ${remote:0:12}, the run started from ${base:0:12}); never forced" false; bridge_cleanup; return 0
  fi
  if ! git -C "$r" fetch -q "$bundle" "auto-update-export:refs/heads/export" 2>"$BRIDGE_WORK/err"; then
    bridge_record "$e" skipped "bundle does not apply on main: $(head -c 300 "$BRIDGE_WORK/err" | tr '\n' ' ')" false; bridge_cleanup; return 0
  fi
  if [ "$(git -C "$r" rev-parse refs/heads/export)" != "$head" ] || ! git -C "$r" merge-base --is-ancestor "$base" "$head"; then
    bridge_record "$e" skipped "bundle does not match bridges.json (head or base differs)" false; bridge_cleanup; return 0
  fi
  # what is pushed is what is reported: the commit list from the objects themselves
  actual="$(commits_json "$r" "$base" "$head")"
  e="$(jq -c --argjson c "$actual" '.commits = $c' <<<"$e")"
  # 3. nothing under .github/
  if [ -n "$(git -C "$r" diff --name-only "$base" "$head" -- .github)" ]; then
    bridge_record "$e" skipped "a commit touches .github/ (the pipeline never pushes those)" false; bridge_cleanup; return 0
  fi
  # 8. git dependencies (bridges and crates alike): only the shared crates, only by full rev, and
  # each pinned revision is on GitHub's main of that crate right now
  local pin kw prepo rev ref ok why="" crates deps
  crates="$(bridge_entries | awk '$3 == "crate" { print $2 }' | paste -sd' ')"
  deps="$(bridge_git_deps "$r" "$head" "$crates")"
  if grep -q '^refuse ' <<<"$deps"; then
    why="$(grep -m1 '^refuse ' <<<"$deps")"
    why="${why#refuse }"
  fi
  while [ -z "$why" ] && read -r kw prepo rev; do
    [ "$kw" = pin ] || continue
    ref="refs/pins/${prepo//\//_}"
    ok=0
    # shellcheck disable=SC2059
    if git -C "$r" fetch -q "$(printf "${BRIDGE_FETCH_TEMPLATE:-https://github.com/%s.git}" "$prepo")" "+refs/heads/main:$ref" 2>/dev/null \
      && git -C "$r" cat-file -e "$rev^{commit}" 2>/dev/null && git -C "$r" merge-base --is-ancestor "$rev" "$ref"; then
      ok=1
    fi
    if [ "$ok" = 0 ] && is_dry && jq -e --arg repo "$prepo" --arg rev "$rev" \
      'any(.results[]?; .repo == $repo and .status == "pushed" and any(.commits[]?; .sha == $rev))' \
      "$RESULT_DIR/bridge-push.json" >/dev/null 2>&1; then
      ok=1 # simulated push of that crate earlier in this dry run
    fi
    if [ "$ok" = 0 ]; then
      pin="$(jq -r --arg repo "$prepo" '[.results[]? | select(.repo == $repo)][0] | if . == null then "" else " (that crate: \(.status)\(if .reason != "" then ": " + .reason else "" end))" end' "$RESULT_DIR/bridge-push.json" 2>/dev/null || true)"
      why="pins ${prepo##*/} ${rev:0:12}, which is not on main of $prepo on GitHub$pin"
    fi
  done <<<"$deps"
  if [ -n "$why" ]; then
    bridge_record "$e" skipped "$why" false; bridge_cleanup; return 0
  fi
  # push: plain, never forced; the key only ever goes to its own repository
  if is_dry || { gh_stub && [ -z "${BRIDGE_PUSH_TEMPLATE:-}" ]; }; then
    echo "DRY-RUN: git push $push_url $head:refs/heads/main"
    bridge_record "$e" pushed "" true; bridge_cleanup; return 0
  fi
  local kh="${BRIDGE_KNOWN_HOSTS:-}"
  case "$push_url" in
    git@* | ssh://*)
      if [ ! -s "$kh" ]; then
        bridge_record "$e" skipped "no GitHub SSH host keys (BRIDGE_KNOWN_HOSTS); host key checking is never turned off" false; bridge_cleanup; return 0
      fi
      ;;
  esac
  (umask 077 && printf '%s\n' "$key" >"$BRIDGE_WORK/key")
  if GIT_SSH_COMMAND="ssh -i '$BRIDGE_WORK/key' -o IdentitiesOnly=yes -o IdentityAgent=none -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile='$kh'" \
    git -C "$r" push -q "$push_url" "$head:refs/heads/main" 2>"$BRIDGE_WORK/err"; then
    rm -f "$BRIDGE_WORK/key"
    bridge_record "$e" pushed "" false
  else
    rm -f "$BRIDGE_WORK/key"
    cat "$BRIDGE_WORK/err" >&2
    bridge_record "$e" skipped "push rejected: $(head -c 300 "$BRIDGE_WORK/err" | tr '\n' ' ')" false
  fi
  bridge_cleanup
}

cmd_push_bridges() {
  : "${RESULT_DIR:?}"
  if ! bridges_ok "$RESULT_DIR/bridges.json"; then
    echo "push-bridges: no usable bridges.json in the result; nothing pushed"
    return 0
  fi
  local name repo kind kv
  while read -r name repo kind; do
    kv="$(bridge_keyvar "$name")"
    (BRIDGE_KEY="${!kv:-}" cmd_push_bridge "$name")
  done < <(bridge_entries)
}

# bridge_section: the "## Bridge commits" part of the PR body (nothing when no repository changed)
bridge_section() {
  local bj="$RESULT_DIR/bridges.json" pj="$RESULT_DIR/bridge-push.json" res
  if ! bridges_ok "$bj"; then
    printf '## Bridge commits\n\n%s\n\n' "$NO_BRIDGES_SENTENCE"
    return 0
  fi
  [ "$(jq '.repos | length' "$bj")" -gt 0 ] || return 0
  res="$(jq -c '.results // [] | if type == "array" then . else [] end' "$pj" 2>/dev/null)" || res="[]"
  [ -n "$res" ] || res="[]"
  echo "## Bridge commits"
  echo
  echo "Commits the session made in the Computer Use repositories. Pushed commits are already on \`main\` of their repository and ship with the next release of claude-desktop-extra, whether or not this PR is merged. Skipped commits are in the run's \`auto-update-result\` artifact."
  echo
  jq -r --argjson res "$res" '
    .repos[] | . as $r | ([$res[] | select(.name == $r.name)][0]) as $o
    | (($o.commits // $r.commits) // []) as $cs
    | (if ($cs | length) == 0 then "**\($r.repo)**: no commits."
       elif $o == null then "**\($r.repo)**: not attempted (the push step did not run). The commits are in `\($r.bundle)`."
       elif $o.status == "pushed" then "**\($r.repo)**: pushed to `main`\(if $o.simulated then " (dry run, simulated)" else "" end), \($cs | length) commit(s):"
       else "**\($r.repo)**: skipped - \($o.reason). The commits are in `\($r.bundle)`; nothing of them is on GitHub." end),
      ($cs[] | if $o != null and $o.status == "pushed" and ($o.simulated | not)
               then "- [`\(.sha[0:7])`](https://github.com/\($r.repo)/commit/\(.sha)) \(.subject)"
               else "- `\(.sha[0:7])` \(.subject)" end),
      (if $r.dirty then "- Uncommitted changes were left in the clone: saved as `\($r.uncommitted_patch)` in the artifact, not committed, not pushed." else empty end),
      ""' "$bj" | strip_emdash
}

# bridge_comment: one sentence for the issue comments (leading space), empty when no repository changed
bridge_comment() {
  local bj="$RESULT_DIR/bridges.json" pj="$RESULT_DIR/bridge-push.json" res
  if ! bridges_ok "$bj"; then
    echo " Bridge commits: no result (bridges.json missing or unreadable; see the run log)."
    return 0
  fi
  res="$(jq -c '.results // [] | if type == "array" then . else [] end' "$pj" 2>/dev/null)" || res="[]"
  [ -n "$res" ] || res="[]"
  jq -r --argjson res "$res" '
    [.repos[] | select((.commits | length) > 0) | . as $r | ([$res[] | select(.name == $r.name)][0]) as $o
      | {repo: .repo, n: (($o.commits // .commits) | length), st: ($o.status // "not attempted"), reason: ($o.reason // ""), sim: ($o.simulated // false)}] as $all
    | def cnt: "\(.n) commit\(if .n == 1 then "" else "s" end)";
      ([$all[] | select(.st == "pushed") | "\(.repo) (\(cnt)\(if .sim then ", simulated" else "" end))"] | join(", ")) as $p
    | ([$all[] | select(.st == "skipped") | "\(.repo) (\(.reason))"] | join(", ")) as $s
    | ([$all[] | select(.st == "not attempted") | .repo] | join(", ")) as $na
    | if ($all | length) == 0 then ""
      else " Bridge commits: " + ([(if $p != "" then "pushed to main: " + $p else empty end),
                                   (if $s != "" then "skipped: " + $s else empty end),
                                   (if $na != "" then "not attempted: " + $na else empty end)] | join("; ")) + "."
      end' "$bj" | strip_emdash
}

cmd_release_on_merge() {
  local ev="${1:?event.json}" ver
  [ -f "$ev" ] || die "no such file: $ev"
  if [ "$(jq -r '.pull_request.merged // false' "$ev")" != "true" ]; then
    echo "skip: pull request was not merged"; return
  fi
  if [ "$(jq -r '.pull_request.base.ref // ""' "$ev")" != "master" ]; then
    echo "skip: base branch is not master"; return
  fi
  local head_repo base_repo
  head_repo="$(jq -r '.pull_request.head.repo.full_name // ""' "$ev")"
  base_repo="$(jq -r '.pull_request.base.repo.full_name // ""' "$ev")"
  if [ -z "$head_repo" ] || [ "$head_repo" != "$base_repo" ]; then
    echo "skip: head branch is not in this repository (fork or deleted fork)"; return
  fi
  ver="$(jq -r '.pull_request.head.ref // "" | capture("^auto-update/v(?<v>[0-9]+\\.[0-9]+\\.[0-9]+)$").v // ""' "$ev")"
  if [ -z "$ver" ]; then
    echo "skip: head branch is not auto-update/v<X.Y.Z>"; return
  fi
  echo "dispatch $ver"
}

main() {
  local sub="${1:-}"
  [ $# -eq 0 ] || shift
  case "$sub" in
    should-dispatch) cmd_should_dispatch "$@" ;;
    classify) cmd_classify "$@" ;;
    prepare-bundle) cmd_prepare_bundle "$@" ;;
    scan-transcript) cmd_scan_transcript "$@" ;;
    render-body) cmd_render_body "$@" ;;
    publish) cmd_publish "$@" ;;
    prepare-bridges) cmd_prepare_bridges "$@" ;;
    push-bridge) cmd_push_bridge "$@" ;;
    push-bridges) cmd_push_bridges "$@" ;;
    release-on-merge) cmd_release_on_merge "$@" ;;
    push-ref) push_ref "$@" ;;
    *) die "usage: $0 {should-dispatch|classify|prepare-bundle|scan-transcript|render-body|publish|prepare-bridges|push-bridge|push-bridges|release-on-merge} ..." ;;
  esac
}

main "$@"
