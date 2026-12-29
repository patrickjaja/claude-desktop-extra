#!/usr/bin/env bash
# Helpers of .github/workflows/weekly-install-test.yml.
#
#   weekly-install-test.sh resolve
#     Prints "version=<v>" and "pkgrel=<n>" for the release to test: VERSION and
#     PKGREL when both are set, else the latest published release of REPO.
#     TAG=<tag> skips the lookup (local testing). Fails on anything unexpected.
#
#   weekly-install-test.sh oldest-ok
#     Prints "oldest_ok=<version>-<pkgrel>", the oldest release the Gentoo job
#     accepts (the overlay follows our releases with a delay): the newest
#     release of REPO published more than 3 days ago. That is VERSION/PKGREL
#     itself when it is that old; with no release that old, the oldest one.
#
#   weekly-install-test.sh report
#     Opens, comments on or closes the one issue titled $TITLE, from
#     RESOLVE_RESULT / VERIFY_RESULT / GENTOO_RESULT (needs.<job>.result),
#     RUN_ID, RUN_URL, VERSION and PKGREL. DRY_RUN=1 prints the issue commands (local testing).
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

oldest_ok() {
  local under="$VERSION-$PKGREL" list tag published epoch limit release
  local found='' newest='' newest_at=0 oldest='' oldest_at=0
  list=$(gh api --paginate "repos/$REPO/releases?per_page=100" --jq \
    '.[] | select((.draft or .prerelease) | not) | [.tag_name, .published_at] | @tsv') \
    || fail "could not read the releases of $REPO"
  limit=$(($(date +%s) - 3 * 86400))
  while IFS=$'\t' read -r tag published; do
    [[ "$tag" =~ ^v([0-9]+\.[0-9]+\.[0-9]+)(-([0-9]+))?$ ]] || continue
    release="${BASH_REMATCH[1]}-${BASH_REMATCH[3]:-1}"
    [[ "$published" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T ]] && epoch=$(date -d "$published" +%s 2>/dev/null) \
      || fail "unexpected publication date '$published' of release $tag"
    if [ "$release" = "$under" ]; then
      found=1
      if ((epoch < limit)); then echo "oldest_ok=$under"; return 0; fi
    fi
    if ((epoch < limit && epoch > newest_at)); then newest="$release" newest_at=$epoch; fi
    if [ -z "$oldest" ] || ((epoch < oldest_at)); then oldest="$release" oldest_at=$epoch; fi
  done <<<"$list"
  [ -n "$found" ] || fail "release $under is not among the releases of $REPO"
  echo "oldest_ok=${newest:-$oldest}"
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
  echo "resolve: $RESOLVE_RESULT, verify: $VERIFY_RESULT, gentoo: $GENTOO_RESULT, open issue: ${numbers:-none}"

  if [ "$RESOLVE_RESULT" = success ] && [ "$VERIFY_RESULT" = success ] && [ "$GENTOO_RESULT" = success ]; then
    for n in $numbers; do
      write gh issue close "$n" --repo "$REPO" --comment \
        "The install test is green again for v${VERSION}-${PKGREL}: every channel installs; the Gentoo overlay may follow a new release by up to a day ([run]($RUN_URL))."
    done
    return 0
  fi
  # A cancelled job gives no verdict, but a failure next to it is still reported.
  if [[ " $RESOLVE_RESULT $VERIFY_RESULT $GENTOO_RESULT " == *" cancelled "* ]] \
    && [ "$VERIFY_RESULT" != failure ] && [ "$GENTOO_RESULT" != failure ]; then
    echo "::notice::The run was cancelled - no verdict, issue left alone."
    return 0
  fi

  if [ "$RESOLVE_RESULT" = success ]; then
    rows=$(failed_rows) || rows=""
    body="Installing the published release **v${VERSION}-${PKGREL}** with the README command failed ([run]($RUN_URL)):

${rows:-"- (rows not available, see the run)"}

New installs on these systems are likely affected. Usual cause: the distro changed something our package depends on."
    if [ "$GENTOO_RESULT" = failure ]; then
      body+=" The Gentoo channel is the hossie overlay (https://github.com/daugustin/gentoo-overlay), maintained outside this project."
    fi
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
  oldest-ok) oldest_ok ;;
  report)  report ;;
  *) echo "usage: $0 resolve|oldest-ok|report" >&2; exit 2 ;;
esac
