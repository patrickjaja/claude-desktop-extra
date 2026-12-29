#!/usr/bin/env bash
# Where does a pull request come from? Prints the facts that tell a contribution
# (automated or not) from a listing campaign: how many other projects got a PR
# on the same subject from this author, how fast, whether the author was here
# before, and what the diff adds that serves a vendor (tracking links, headers
# naming this app). Read-only: GitHub API through gh, nothing is written.
#
# Usage: origin-check.sh <pr number or URL> [owner/repo] [days back, default 21]
set -euo pipefail

pr="${1:?usage: origin-check.sh <pr number or URL> [owner/repo] [days]}"
pr="${pr%/}"
pr="${pr##*/}"
repo="${2:-patrickjaja/claude-desktop-extra}"
days="${3:-21}"
cap=1000
[[ "$pr" =~ ^[0-9]+$ ]] || { echo "origin-check: not a pull request number: $1" >&2; exit 2; }
[[ "$days" =~ ^[0-9]+$ ]] || { echo "origin-check: days must be a number: $days" >&2; exit 2; }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

gh pr view "$pr" -R "$repo" --json author,title,body,createdAt > "$work/pr.json"
login="$(python3 -I -c '
import json, sys
a = json.load(open(sys.argv[1])).get("author") or {}
print("" if a.get("is_bot") or "/" in (a.get("login") or "") else (a.get("login") or ""))' "$work/pr.json")"
if [[ -z "$login" ]]; then
  echo "PR #$pr in $repo: the author is an app, a bot or a deleted account - there is no account history to read."
  echo
  echo "RESULT: NO ACCOUNT TO CHECK - read the diff for tracking links and vendor headers by hand."
  exit 0
fi
since="$(date -u -d "$days days ago" +%F)"

gh api "users/$login" > "$work/user.json"
gh search prs --author "$login" --created ">=$since" --limit "$cap" \
  --json repository,title,createdAt,state > "$work/prs.json"
gh api "search/issues?q=repo:$repo+author:$login&per_page=1" --jq .total_count > "$work/here.txt"
diff_read=1
gh pr diff "$pr" -R "$repo" > "$work/diff.txt" 2>/dev/null || { diff_read=0; : > "$work/diff.txt"; }

python3 -I - "$work" "$pr" "$repo" "$days" "$cap" "$diff_read" <<'PY'
import collections, datetime, json, re, statistics, sys

work, pr, repo, days, cap, diff_read = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5]), sys.argv[6] == "1"
meta = json.load(open(work + "/pr.json"))
user = json.load(open(work + "/user.json"))
prs = json.load(open(work + "/prs.json"))
here = int(open(work + "/here.txt").read().strip() or 0)
diff = open(work + "/diff.txt", encoding="utf-8", errors="replace").read()
login = meta["author"]["login"]

# The author's own repositories are not "other projects".
own = login.lower() + "/"
prs = [p for p in prs if not p["repository"]["nameWithOwner"].lower().startswith(own)]

# Words every PR title has; what is left is the subject.
COMMON = set("""add adds added adding fix fixes fixed feat feature docs doc chore refactor test tests update updates
updated support supports remove removes bump build perf style revert merge release with from into that this
when where which their there have make makes made uses using used list lists name named names model models
provider providers preset presets gateway option options default defaults readme awesome config settings
setting openai compatible anthropic claude custom also only more than them then your still does the and for
new use via api llm one all not are its can any now out""".split())

def words(title):
    return {w for w in re.split(r"[^a-z0-9]+", title.lower()) if len(w) >= 3 and not w.isdigit() and w not in COMMON}

repos_of, prs_of = collections.defaultdict(set), collections.defaultdict(list)
for p in prs:
    r = p["repository"]["nameWithOwner"]
    for w in words(p["title"]):
        repos_of[w].add(r)
        prs_of[w].append(p)
ranked = sorted(repos_of, key=lambda w: (-len(repos_of[w]), w))
all_repos = {p["repository"]["nameWithOwner"] for p in prs}
capped = len(json.load(open(work + "/prs.json"))) >= cap
least = "at least " if capped else ""

print(f"PR #{pr} in {repo}: \"{meta['title']}\"")
print(f"Author {login}: account since {user.get('created_at', '?')[:10]}, {user.get('followers', '?')} followers, "
      f"{user.get('public_repos', '?')} public repositories")
print(f"Last {days} days, other people's repositories: {least}{len(prs)} pull requests in {least}{len(all_repos)} repositories"
      + (" (search cap reached)" if capped else ""))

spread = 0
if ranked:
    top = ranked[0]
    spread = len(repos_of[top])
    times = sorted(datetime.datetime.fromisoformat(p["createdAt"].replace("Z", "+00:00")) for p in prs_of[top])
    gaps = [(b - a).total_seconds() / 60 for a, b in zip(times, times[1:])]
    pace = f", median {statistics.median(gaps):.0f} minutes apart" if gaps else ""
    states = collections.Counter(p["state"] for p in prs_of[top])
    print(f"Most repeated subject: \"{top}\" - in {least}{len(prs_of[top])} titles across {least}{spread} repositories{pace}; "
          + ", ".join(f"{n} {s}" for s, n in states.most_common()))
    for w in ranked[1:3]:
        print(f"  then: \"{w}\" across {len(repos_of[w])} repositories")
print(f"Earlier issues or pull requests by {login} in this repository: {max(here - 1, 0)}")

body = meta.get("body") or ""
said = []
m = re.search(r"[^.\n]*(?:\bdisclosure\s*:|\bI work (?:on|for|at)\b|\bI(?:'m| am) (?:the |a |an )?(?:founder|author|maintainer|developer|creator|employee) (?:of|at)\b"
              r"|\b(?:I am|I'm|we are|we're) affiliated with\b)[^.\n]*", body, re.I)
if m:
    said.append("states an affiliation: " + m.group(0).strip()[:140])
if re.search(r"\bAI agent\b|prepared (?:with|by) an? (?:AI|agent)", body, re.I):
    said.append("says an AI agent prepared it")
print("PR text: " + ("; ".join(said) if said else "no affiliation stated"))

CODE_HOSTS = {"github.com", "api.github.com", "raw.githubusercontent.com", "gist.github.com", "gitlab.com", "codeberg.org", "bitbucket.org"}
host = lambda u: re.sub(r"^https?://([^/:?#]+).*", r"\1", u).lower()
added = [l[1:] for l in diff.splitlines() if l.startswith("+") and not l.startswith("+++")]
urls = sorted({u.rstrip(".,;)") for l in added for u in re.findall(r"https?://[^\s\"'`<>)\]]+", l)})
tracked = [u for u in urls if host(u) not in CODE_HOSTS and re.search(r"[?&](ref|referrer|via|aff|affiliate|utm_[a-z]+)=", u, re.I)]
hosts = sorted({host(u) for u in urls})
headers = sorted({h for l in added for h in re.findall(r"\b(X-Title|HTTP-Referer|X-Source|X-App-Name|X-Client-Name)\b", l, re.I)})
if diff_read:
    print(f"Added lines: {len(tracked)} link(s) with a tracking parameter" + ("".join("\n  " + u for u in tracked[:5])))
    print("             request headers that name an app to the vendor: " + (", ".join(headers) if headers else "none"))
    print("             hosts in added links: " + (", ".join(hosts[:10]) if hosts else "none"))
else:
    print("Added lines: THE DIFF COULD NOT BE READ - tracking links and vendor headers are unknown, read it by hand")

campaign = spread >= 10
vendor = bool(said and said[0].startswith("states")) or bool(tracked) or bool(headers)
unsure = "" if diff_read else " (diff not read)"
print()
if campaign and vendor:
    print(f"RESULT: LISTING CAMPAIGN - one subject sent to {least}{spread} projects, and the PR serves a vendor. "
          "Stop here: no build, no live test, no account. Facts to the maintainer first.")
elif campaign:
    print(f"RESULT: MASS PULL REQUEST{unsure} - one subject sent to {least}{spread} projects, no vendor interest found. "
          "Read the subjects and the diff before spending a build on it.")
elif len(all_repos) >= 30:
    print(f"RESULT: MASS PULL REQUEST{unsure} - {least}{len(all_repos)} projects in {days} days without one shared subject. "
          "Read the titles and the diff before spending a build on it.")
elif vendor:
    print("RESULT: VENDOR INTEREST, NO CAMPAIGN - the author gains from the listing but did not flood. "
          "Check the vendor before the pipeline; the maintainer decides on the listing.")
else:
    print(f"RESULT: NO SIGN OF A CAMPAIGN{unsure} - go on with the normal check.")
PY
