#!/usr/bin/env bash
# Helpers of .github/workflows/weekly-install-test.yml.
#
#   weekly-install-test.sh resolve
#     Prints "version=<v>" and "pkgrel=<n>" for the release to test: VERSION and
#     PKGREL when both are set, else the latest published release of REPO.
#     TAG=<tag> skips the lookup (local testing). Fails on anything unexpected.
#
#   weekly-install-test.sh report
#     Opens, comments on or closes the one issue titled $TITLE, from
#     RESOLVE_RESULT / VERIFY_RESULT (needs.<job>.result), RUN_ID, RUN_URL,
#     VERSION and PKGREL. DRY_RUN=1 prints the issue commands (local testing).
set -euo pipefail

TITLE="Weekly install test failed"

fail() { echo "::error::$*" >&2; exit 1; }

resolve() {
  local version="${VERSION:-}" pkgrel="${PKGREL:-}" tag
  if [ -z "$version" ] && [ -z "$pkgrel" ]; then
    tag="${TAG:-}"
    [ -n "$tag" ] || tag=$(gh release view --repo "$REPO" --json tagName --jq .tagName) \
      || fail "could not read the latest release of $REPO"
    # v<version> is the first package release of a version, v<version>-<n> a later one.
    [[ "$tag" =~ ^v([0-9]+\.[0-9]+\.[0-9]+)(-([0-9]+))?$ ]] || fail "unexpected release tag '$tag'"
    version="${BASH_REMATCH[1]}"
    pkgrel="${BASH_REMATCH[3]:-1}"
  fi
  [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "invalid version '$version' (set version and pkgrel together)"
  [[ "$pkgrel" =~ ^[1-9][0-9]*$ ]] || fail "invalid pkgrel '$pkgrel' (set version and pkgrel together)"
  printf 'version=%s\npkgrel=%s\n' "$version" "$pkgrel"
}

# A command that writes to GitHub.
write() {
  if [ "${DRY_RUN:-}" = 1 ]; then printf 'DRY_RUN:'; printf ' %q' "$@"; echo; else "$@"; fi
}

# The failed rows as Markdown bullets. Matrix outputs are last-writer-wins, so ask the API.
failed_rows() {
  gh api --paginate "repos/$REPO/actions/runs/$RUN_ID/jobs?per_page=100" --jq \
    '.jobs[] | select(.name | contains("verify-install-channels ("))
     | select(.conclusion == "failure" or .conclusion == "timed_out")
     | "- [" + (.name | sub("^.*verify-install-channels \\((?<row>.*)\\)$"; "\(.row)")) + "](" + .html_url + ")"'
}

report() {
  local numbers n rows body
  # Only an issue this workflow opened, by exact title.
  numbers=$(TITLE="$TITLE" gh api --paginate \
    "repos/$REPO/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100&direction=asc" \
    --jq '.[] | select(.title == env.TITLE and .pull_request == null) | .number')
  echo "resolve: $RESOLVE_RESULT, verify: $VERIFY_RESULT, open issue: ${numbers:-none}"

  if [ "$RESOLVE_RESULT" = success ] && [ "$VERIFY_RESULT" = success ]; then
    for n in $numbers; do
      write gh issue close "$n" --repo "$REPO" --comment \
        "The install test is green again for v${VERSION}-${PKGREL} on all channels ([run]($RUN_URL))."
    done
    return 0
  fi
  if [ "$RESOLVE_RESULT" = cancelled ] || [ "$VERIFY_RESULT" = cancelled ]; then
    echo "::notice::The run was cancelled - no verdict, issue left alone."
    return 0
  fi

  if [ "$RESOLVE_RESULT" = success ]; then
    rows=$(failed_rows) || rows=""
    body="Installing the published release **v${VERSION}-${PKGREL}** with the README command failed ([run]($RUN_URL)):

${rows:-"- (rows not available, see the run)"}

New installs on these systems are likely affected. Usual cause: the distro changed something our package depends on."
  else
    body="The weekly install test could not find out which release to test, so nothing was tested ([run]($RUN_URL))."
  fi

  if [ -n "$numbers" ]; then
    write gh issue comment "${numbers%%$'\n'*}" --repo "$REPO" --body "$body"
  else
    write gh issue create --repo "$REPO" --title "$TITLE" --body "$body"
  fi
}

case "${1:-}" in
  resolve) resolve ;;
  report)  report ;;
  *) echo "usage: $0 resolve|report" >&2; exit 2 ;;
esac
