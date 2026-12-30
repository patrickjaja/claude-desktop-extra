---
name: update
description: For claude-desktop-extra - handle a new upstream Claude Desktop version end-to-end: build, fix failing patches, diff old vs new JS for new platform gates, audit feature flags + ion-dist + platform gates, update baseline docs + CHANGELOG, bump .upstream-version, then commit.
disable-model-invocation: true
---

# Update to a new upstream Claude Desktop version

**When to run this:** normally you don't. CI auto-releases new upstream versions (version-check.yml dispatches build-and-release.yml; green run = released + `.upstream-version` bumped + tracking issue closed). Run this skill when the **auto-release failed** (a comment on the "new version detected" issue links the failed run) or when you want a deep audit of a bump. On a patch failure, decide FIRST: did the re-minify just move the anchor (fix the regex), or did upstream natively implement what we patch (**remove the patch** - the expected direction, since Anthropic maintains 1p Linux support)?

**Upstream changelog:** https://claude.com/docs/cowork/changelog ("Release notes for Claude Desktop", one entry per version incl. the bundled Claude Code version). Read the entry for the new version before Step 3; it is a hint list, not the authority (past major-number jumps went unexplained there - the code decides). The page is very long and newest-first: read the entries of EVERY version after the last audited one (auto-released and never-released versions in between count), not only the target's. It can already list a version newer than the apt repo serves; the apt repo (`.github/scripts/apt-fetch-verify.sh poll`) decides the target. A fetch tool that summarizes the page can wrongly report "no entry for this version": check the raw head of the page. `curl -sL https://claude.com/docs/cowork/changelog.md` returns the page as markdown (entries start with `**v<version>**`). The page can also lag behind the apt repo: v20.3155.1 had no entry when its release failed, and the code was the only source.

**What a bump has to answer** (the reason this project exists is Linux compatibility; on a major-number bump answer all three explicitly in the final report):
1. Does everything upstream ships still work on Linux (X11, Wayland, XWayland; x86_64 and aarch64), and did upstream add a gate, refusal or compiled-off feature that keeps Linux out?
2. Do all of our Extra features still work on the new build (not only "the patch applied": the data flow the patch relies on)?
3. Did upstream replace one of our features natively (remove ours), or add a feature that needs Linux work or overlaps one of ours?

**This skill improves itself.** Whatever the user adds about the task during a run, and whatever the run learns that would have saved time (a new trap, a new upstream layout, a missing audit step), goes into this file before the run ends (Step 10) - as a rule or a step, not as a run log.

Run from the repo root. The official Linux `.deb` is remotely managed and re-minifies every release; patches use `[\w$]+` wildcards on stable string anchors. Step 1 runs `/fresh-upstream` for a clean extract; Step 9 ends with `/deploy` to release. `$ARGUMENTS` may name a target version.

Use sequential thinking and delegate independent analysis (diff, flag audit, ion-dist, platform gates) to parallel sub-agents where useful; you coordinate and edit.

## Search rules (apply to every step)
- The main bundle is code-split since v1.19367.0: `index.js` is a loader stub, the code lives in `index.chunk-<hash>.js` siblings (hashes change every release) + `index.pre.js`. For any "search the bundle" command, use a concatenation per side:
  ```bash
  B=./tmp/app.asar.contents/.vite/build
  cat $B/index.pre.js $B/index.js $B/index*.chunk-*.js > ./tmp/new-bundle.js   # same for the OLD extract -> ./tmp/old-bundle.js
  ```
- Use `grep -a` on extracted bundles. `rg -a --no-ignore` silently fails on them (raw NUL bytes); a zero-hit `rg` is not evidence.
- Match JS identifiers with `[\w$]+`, never bare `\w+` - minified names contain `$` (`F$e`, `$S`) and `\w+` silently misses them.
- Check how many copies of `@anthropic-ai/claude-agent-sdk` the bundle embeds: `grep -ao 'CLAUDE_AGENT_SDK_VERSION="[0-9.]*"' ./tmp/new-bundle.js | sort | uniq -c`. It was 2 from v1.12603.0 and 1 by v2.42304.2 (0.3.299; 0.3.304 in v3.1623.0). If >1, a pattern on SDK-internal code matches once per copy: decide explicitly whether to patch both and assert the count.
- Keep the previous version next to the new one for the whole run: extract the last audited `.deb` (kept in `./tmp/claude-desktop_<old>_amd64.deb`) to `./tmp/extract-<old>`, `./tmp/app.asar.contents-<old>` and `./tmp/ion-dist-<old>`, and build both search concatenations and both staged test inputs (Step 1.3's concatenation, saved as `./tmp/staged-pristine-<version>.js`) up front. Running a patch's CURRENT binary against the OLD staged file shows what it used to match; that is the fastest way to find the same code in the new bundle.
- On Arch there is no `dpkg-deb`: `ar x <deb> && tar -xf data.tar.*` inside an empty directory (control files: `control.tar.*`).
- `fnm` may not be installed; plain `node` runs the feature tests.
- The shell's `grep` may be a ugrep shim that rejects long context patterns (`.{0,200}` fails with "exceeds complexity limits"; `.{0,60}` works). For wide context windows use python: `python3 -I -c 'import re,sys;d=open(sys.argv[1],"rb").read().decode("latin1");[print(m) for m in sorted(set(re.findall(r".{0,200}ANCHOR.{0,200}",d)))]' "$NEW"`.
- A context regex that starts with `.{0,N}` is slow in python on a 40 MB concatenation and takes minutes over the 6,000 ion-dist chunks (two audit agents sat in such scans at v19.9903.0): find the offsets with a plain anchor (`re.finditer` on the literal, or `grep -al` for the file list) and slice the context around them.
- A Nim raw string literal (`re2"..."`) has no escapes: `\"` inside it ends the string ("invalid character constant" at compile time). Write patterns containing a double quote as `re2"""..."""`. A resumed run found exactly this in the earlier session's uncommitted work, and the workflow's build gate went red in 2 seconds: run `(cd patches && make)` before every commit that touches a `.nim`.
- Patch binaries rewrite their argument in place. Make the staged pristine files read-only (`chmod a-w tmp/staged-pristine-*.js`) and test on a copy; one careless run otherwise leaves a half-patched "pristine" input for every later comparison.
- `fix_computer_use_linux.nim` uses `std/nre` (PCRE), the other patches the `regex` package: PCRE refuses a pattern with nested bounded quantifiers or a repeated lookahead inside a group (`regular expression is too large`). Match a brace-balanced body with unbounded nesting levels (`(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})+?`) and check length and content of the match in Nim afterwards.
- Since v18.19841.1, managed-config `flatKey:` Zod schemas live in `.vite/build/managedConfigSchemas.js` (not `index.pre.js`) — check both files during schema/platform sweeps.
- Upstream chunks can emit direct `exports.<K>=<local>` assignments (in addition to `Object.defineProperty(exports,"<K>",...)`) and rolldown-split worker directories (`*-worker/*.js`); `apply_patches.py`, `validate-patches.sh`, and `check-predicate-consumers.py` must handle both.
- Since v20.3155.1 the bundler defines a function that is used only through its export inside the export assignment: `exports.K=function(...){...}` / `exports.K=async function(...){...}` (5,542 such exports, 5 in v19.56994.1), where it was `function L(...){...}` + `exports.K=L`. Code that resolves an export to a local name then reads the keyword as the name (`t.fPt -> async is not defined once`), and a regex on `function [\w$]+\(` no longer finds the body. All 7 failures of that bump were this, with unchanged function bodies. Accept both heads in patches and harnesses. An inline function can only be reached as `exports.K` of its own chunk: assert that the site that uses it is in the same chunk (no `/*__CDB_SPLIT__` marker between), and read it when called, not at module load (the export list is assigned after the module-load code ran).
- Log lines are not stable anchors: v19.56994.1 dropped about 200 `.debug(` and 500 `.info(` calls at once, and four patches, two census anchors and several harness checks were pinned to one. Prefer a code shape, a telemetry event name or a string the user or the model sees; when a log line vanished, look for the same code without it before assuming a refactor. The minifier also turned early returns into `else` chains and `a&&b&&c()` into `!a||!b||c()`.
- PCRE error `-27` (`RegexInternalError`) in `fix_computer_use_linux` is the JIT stack limit, not a bug in the binary: a tempered pattern (`(?:(?!X)[\s\S])*?`) ran over the whole bundle because its end anchor moved. Match the short stable part and find the function head with a plain search.
- Since v18.57950.2, `index.chunk-*.js` files are wrapped in `(function (exports, require, module, __filename, __dirname) { ... }).apply(this,arguments);` (so `census_lex.py` must not count that wrapper as an enclosing function, and test harnesses `new Function`-evaling a chunk must pass `exports, require, module, __filename, __dirname` in that order or strip the wrapper); also `fileIndexWorker.js` drops `exports._test` (trigger `host.loadForList(20000)` to load `FileIndex`).

## Unattended mode (CI)
Active when `CDB_UPDATE_UNATTENDED=1`: a headless `claude -p "/update <version>"` in GitHub Actions, target `CDB_UPDATE_VERSION`. Where this section and a step disagree, this section wins.

**Environment.** Fresh `archlinux:base-devel` container on a GitHub runner, non-root, no display, no Claude account, no KVM, no `./tmp` leftovers, no memory directory, no user-level CLAUDE.md, no sibling `../computer-use` checkouts (the Computer Use repositories are cloned elsewhere, see below). The session's token reads the repo and Actions logs but cannot push. After Claude ends, the workflow publishes the branch, opens the draft PR and re-runs the gates itself (build, the three feature-test groups, sibling-noop, jsonc sync, site-catalog sync, and `bridge-<name>` per Computer Use repository with commits) into the PR's verification table: a result Claude reports as green that is not green shows there.

**Nix.** `nix` is installed (single user, owned by `builder`, no daemon, no build sandbox; `/etc/nix/nix.conf` already enables `nix-command flakes`, so plain `nix flake update nixpkgs` and `bash scripts/nix-build-local.sh <tarball>` work; the script sets `NIXPKGS_ALLOW_UNFREE=1` itself). Use it for the "Runtime under Nix" bullet of Step 2; prefix every command that fetches a flake input (`nix flake update`, `scripts/nix-build-local.sh`) with `NIX_CONFIG="access-tokens = github.com=$GH_TOKEN"` (nix does not read `GH_TOKEN` itself, and shared runner IPs hit GitHub's unauthenticated rate limit). A Nix build of the package downloads several GB from cache.nixos.org into the container and takes minutes.

**Read first:** `AGENTS.md` (every rule holds; never skip or weaken a strictness rule to get green), `.claude/skills/architecture/SKILL.md`, `.claude/skills/linux/SKILL.md`. Skills with `disable-model-invocation: true` (`fresh-upstream`, `audit`, `debug`, `deploy`, `check-issue`, `check-pr`, `comment`) cannot be invoked: read their `SKILL.md` and follow it.

**Autonomy.** Nobody answers. Never ask, never wait, never stop early because something is a maintainer decision: do everything that does not depend on it and record the decision in the report. Fix what is found: patch re-fits, absorbed-patch removals, a new always-on Linux compatibility patch for a gate upstream added, launcher or packaging changes the new build requires, drifted HTML/DOM anchors (selector + `baseline/*_ANCHORS.md` + test in one change, seen through the greps the baselines give and the `test-native` session), tests, fixtures, baselines, docs, this skill.

**Hold back** (leave undone, describe under "Decisions for the maintainer", continue with the rest):
- Removing or weakening a security check of ours (sender guard, permission and consent gates, Computer Use lock) for any reason other than "upstream ships the same check".
- A new native binary, a change to the glibc floor, or a change to how packages are signed or published.
- A change to behavior while a community switch is OFF, or a new opt-in feature: an update keeps features working, it does not add them.
- Any file under `.github/workflows/`: the Actions token cannot push workflow changes, so one such commit makes the whole branch unpushable. Write the needed change into the report as a diff.

**Done, then signed off.** A removed patch, a gate-loosening entry (the kinds AGENTS.md lists) and a new patch are done AND listed under "Needs maintainer sign-off" with verbatim evidence (upstream snippet, probe or census output). Never write `@patrickjaja` into a commit message: the maintainer's merge of the PR is the sign-off.

**Subagents.** No global rules exist on the runner, so these tiers apply: `sonnet` by default for read-only audits and mechanical work; `opus` for patch re-fit groups, absorb-versus-refit verdicts and census decisions; nothing above `opus`. Each dispatch gives its tier's reason in one clause. Claude coordinates and verifies; subagents work on their own copies as "When many patches fail at once" says.

**Inputs.**
- Failed run's log: the file in `CDB_UPDATE_FAILED_LOG` when set (grep it as Step 0 says); empty means start from the build.
- New `.deb`: `.github/scripts/apt-fetch-verify.sh download amd64 ./tmp "$CDB_UPDATE_VERSION"` (exactly that version, GPG and SHA256 verified; `fresh-upstream`'s form without a version takes the highest one, which may already be newer than the target).
- Previous `.deb`: the same command with the version in `.upstream-version` (the apt index keeps every release). Extract both sides as the search rules describe.

**Already handled.** If `.upstream-version` already equals `CDB_UPDATE_VERSION` (a re-dispatch after the version was fixed by hand, or a rehearsal of the pipeline itself): no audit and no re-fit. Build once, run the live check, write the report (`## Result`: nothing to update) and end.

**Resume.** `CDB_UPDATE_RESUME=1` means the branch already carries commits from an earlier unattended run for this version: read them (`git log --stat origin/master..HEAD`) and the earlier report (the draft PR's body: `gh pr view "auto-update/v$CDB_UPDATE_VERSION" --json body -q .body`) and continue from there instead of starting over.

**Build on the runner.** Not `build-local.sh` (Arch packaging: needs `makepkg`, builds a package nobody installs here). Use the ingest script directly; it runs the probe, all patches, `node --check` per chunk and both censuses, with the Electron smoke test off. CU bridges are absent from this build (no `../computer-use`); that is expected.
```bash
SKIP_SMOKE_TEST=1 ./scripts/build-patched-tarball.sh "./tmp/claude-desktop_${CDB_UPDATE_VERSION}_amd64.deb" tmp/auto-update/build
mkdir -p tmp/auto-update/run && tar -xzf tmp/auto-update/build/claude-desktop-"$CDB_UPDATE_VERSION"-1-linux.tar.gz -C tmp/auto-update/run
asar extract tmp/auto-update/run/claude-desktop/resources/app.asar "tmp/patched-$CDB_UPDATE_VERSION"   # census re-runs
```
A green build deletes `tmp/auto-update/build/work/`: the patched tree exists only in the tarball (`claude-desktop/` with the `claude` binary, `launcher/claude-desktop`). A red build leaves its half-patched tree in `work/`.

**Commits.** Local only, logical, conventional subjects (`fix(patches): ...`, `docs: ...`), each message ending with the line `Auto-Update-Run: <value of $CDB_UPDATE_RUN_URL>`. Author and committer are preset through `GIT_AUTHOR_*` / `GIT_COMMITTER_*`: do not configure an identity. After staging, run `bash .githooks/pre-commit`. The runner has no `nph`, so the hook skips the format check: `nimble install -y nph` (lands in `~/.nimble/bin`) and run `nph --check` on the patches you touched; judge only your own hunks when a file already drifts from the installed nph version (`git stash`-free check: `git show HEAD:<file> > tmp/x.nim && nph --check tmp/x.nim`). No co-author trailer, no push, no `/deploy`, no `.upstream-version` bump (the release job stamps it after the merge), no README install-version edits. Commit each finished part at once: work that is not committed is lost.

**Computer Use repositories.** `$CDB_BRIDGES_DIR` (reachable through `--add-dir`) holds clones of `main`: the shared crates `cu-atspi` (AT-SPI app controls), `cu-overlay` (glow and cursor overlay), `cu-abort-watch` (stop key), and the bridges `x11-bridge`, `wlroots-bridge`, `gnome-bridge`, `kwin-portal-bridge`, all `patrickjaja/<name>`. Touch them only when the audited upstream change needs an adjustment there, or when a bridge mirrors an upstream fact that changed (`docs/computer-use-bridge-contract.md` is the contract). After the run the workflow pushes these commits straight to `main` of each repository when that repository's gate is green, and the release build takes every bridge from `main`: they ship with the NEXT release even if this PR is never merged. So every bridge commit must work with the executor on master as it is (additive, backward compatible); a change that needs a matching change in this repo first is not committed in the bridge but described under "Decisions for the maintainer".
- Commits: small, on `main` of the clone, subjects in the style of that repository's `git log`, ending with the `Auto-Update-Run:` line; never touch `.github/` (such a repository is not pushed), never push. Uncommitted leftovers are saved as a patch, never committed.
- A shared-crate change: commit in the crate, then in each bridge that uses it set the pin in `Cargo.toml` to the crate's new full revision (`git -C "$CDB_BRIDGES_DIR/<crate>" rev-parse HEAD`), refresh `Cargo.lock` (`cargo update -p <crate>`) and commit. The crates' GitHub URLs resolve to the local clones, so an unpushed revision builds; a bridge whose pinned crate commit is not pushed is not pushed either.
- Test with that project's own commands from its `.github/workflows/ci.yml` (`cargo fmt --all -- --check`, its `cargo clippy ... -D warnings` lines, its `cargo test` lines with the musl target where it uses one; the workflow's gate is `.github/scripts/auto-update-bridges.sh gate <name> "$CDB_BRIDGES_DIR"`), with `DISPLAY`, `WAYLAND_DISPLAY` and `XAUTHORITY` unset. Nothing that sends input or opens windows outside a private Xvfb or headless compositor.

**Live check** (Step 10), headless sway per `test-native`:
```bash
mkdir -p tmp/auto-update/screens; export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-$(mktemp -d)}"
printf 'output * resolution 1600x1000\ndefault_border none\n' > tmp/auto-update/sway.conf
# Arch's sway carries the file capability cap_sys_nice=ep, which the container cannot grant ("Operation not permitted"
# at exec): run a copy without it.
mkdir -p tmp/auto-update/bin && cp --no-preserve=xattr /usr/bin/sway tmp/auto-update/bin/sway
WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1 WLR_RENDERER=pixman setsid nohup tmp/auto-update/bin/sway -c tmp/auto-update/sway.conf > tmp/auto-update/sway.log 2>&1 &
# wait for the socket; shell state does not survive between tool calls, so save SWAYSOCK / W / XDG_RUNTIME_DIR to a file and source it
export SWAYSOCK=$(ls -t "$XDG_RUNTIME_DIR"/sway-ipc.*.sock | head -1); W=$(basename "$(ls "$XDG_RUNTIME_DIR"/wayland-? | head -1)")
R=$PWD/tmp/auto-update/run
swaymsg exec "env -u DISPLAY WAYLAND_DISPLAY=$W XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=sway CLAUDE_ELECTRON=$R/claude-desktop/claude $R/launcher/claude-desktop > $PWD/tmp/auto-update/app.log 2>&1"
# poll swaymsg -t get_tree until the app's window shows (about 2 minutes at most; it took 4 s at v19.9903.0), then wait ~25 s for the page:
WAYLAND_DISPLAY=$W grim tmp/auto-update/screens/first-window.png
```
Read the screenshot, then `~/.config/Claude/logs/claude-patches.log` (the `[claude-cu]` init lines, patch errors) and `~/.config/Claude/logs/main.log`; quote what was seen. If the Chromium sandbox refuses to start (no SUID `chrome-sandbox` in the unpacked tree), relaunch with `--no-sandbox` appended and say so: `app.log` shows `setuid_sandbox_host.cc ... is not configured correctly` within a second, so read it after 5 s instead of polling the full two minutes for a window that never comes. A `Failed to load Claude Native` error in `main.log` is the runner when `ldd` on `resources/app.asar.unpacked/node_modules/@ant/claude-native/claude-native-binding.node` prints `not found` (v19.9903.0: `libpipewire-0.3.so.0`; every package of ours depends on it): it takes safe-fs (`ERR_SAFE_FS_ROOT` on window state, popouts) and upstream's own Computer Use down with it, so report those as not verified, not as patch errors. Without a session bus the Chromium `dbus/bus.cc` errors and `[tray-host] StatusNotifierWatcher unknown` are expected. When stopping the session, kill by the recorded PIDs: a `pgrep -f` on the tree's path also matches the shell that runs it, and a match on the process name `claude` also matches the Claude Code CLI that runs this skill. Take the app's PIDs from `/proc/<pid>/exe` pointing into `tmp/auto-update/run/claude-desktop/`. Signed out, `launcher/claude-desktop --toggle` reaches the app (`[quick-entry]` lines in `claude-patches.log`) but upstream shows the main window instead of Quick Entry: the Quick Entry window is not verifiable on the runner. The live check runs the bundled Electron only; the Nix runtime is proven by the `test-nix` launch smoke in `build-and-release.yml`, so "Electron unchanged" there says nothing about Nix. What the runner cannot show goes under "Not verified live": everything behind the sign-in (Settings -> Extra pages, Code tab, custom models, signed-in claude.ai anchors), tray host, KDE/GNOME portals and the CU bridges, Quick Entry on a portal desktop, Cowork. A live check that cannot start is reported there, never a reason to fail. Nothing is saved to memory; edits to this skill are part of the diff.

**Report:** `tmp/auto-update/report.md` (`$CDB_UPDATE_REPORT`). Write it as a skeleton first and keep it current after every step, so an interrupted run still leaves one. Exactly these `##` sections, in this order:
- `## Result`: COMPLETE or INCOMPLETE in the first line, the gates Claude ran with their result, what is left.
- `## Upstream changes`: changelog entries and Step 2-7 findings that touch Linux or our patches.
- `## Patches re-fitted`: per patch, what moved upstream, the change, the test evidence.
- `## Patches removed`: per patch, the absorption evidence.
- `## Bridge changes`: per Computer Use repository committed in: the commits, why, the test evidence, what was not tested live; or the single word `None`.
- `## The three questions`: the answers to "What a bump has to answer".
- `## Needs maintainer sign-off`: one top-level list item per removed patch, gate-loosening entry and new patch, with verbatim evidence (a script counts the items), or the single word `None`.
- `## Decisions for the maintainer`: each held-back change, what Claude would do and why it stopped; workflow changes as a diff.
- `## Not verified live`: each runtime item and anchor not observed on the runner, and why.
- `## After merge`: manual checks and follow-ups left once merged (the workflow adds the release mechanics).

## Step 0 - clean slate
```bash
cd "$(git rev-parse --show-toplevel)"
git status                  # must be clean before starting
rm -rf build/ extract/      # old artifacts
```
Note current `.upstream-version`. If you're here because the auto-release failed, read the failed run's log first - it names exactly which patch (and which sub-patch counter) failed: `gh run view <id> --log-failed | grep -aE '\[FAIL\]|FAILED|ABSORBED|PARTIAL|absorbed-probe'`. A patch stops at its first failing sub-patch, so the log under-counts: the Computer Use patch showed 1 failure in CI and needed 14 re-fits at v6.28899.2.
Unattended: see "Unattended mode (CI)" (failed log from `CDB_UPDATE_FAILED_LOG`, resume, old `.deb` by version).

## Step 1 - build & fix patches
Run the build for this OS (Arch here). It auto-downloads the latest official `.deb`, applies patches, packages:
```bash
./scripts/build-local.sh
# Ubuntu/Debian: SKIP_SMOKE_TEST=1 ./scripts/build-ubuntu-local.sh
# Fedora/RHEL:   ./scripts/build-fedora-local.sh
# Specific version / local .deb: --version 1.17282.0 | --deb /path/to/claude-desktop_amd64.deb
```
Unattended: see "Unattended mode (CI)" (`build-patched-tarball.sh` instead of `build-local.sh`; `fresh-upstream` is read, not invoked).
If patches fail (upstream renamed identifiers / refactored / removed a feature):
1. Get a clean unpatched extract (run `/fresh-upstream`, or it's already in `./tmp/app.asar.contents/.vite/build/`). `./scripts/validate-patches.sh ./tmp/app.asar.contents` runs every patch against it and lists the failures.
2. For each failing patch, find the new pattern with `grep -ao '.{0,50}anchor.{0,50}'`, then fix `patches/<group>/<name>.nim` with capture/replace, reusing the captured names:
   ```nim
   # BAD - hardcoded minified names break on the next release
   let pattern = re2"function pTe\(\)\{const t=ce\.screen\.getPrimaryDisplay\(\)"
   # GOOD - wildcard + capture, rebuild from the captured groups
   let pattern = re2"(function [\w$]+\(\)\{const t=)([\w$]+)(\.screen\.)getPrimaryDisplay\(\)"
   ```
   **Edit the `.js` in `js/`** for Computer Use / cowork-font and other `staticRead` patches, then `touch` the `.nim` (the Makefile tracks most but not all `staticRead` deps).
3. Recompile + test one patch against the stub+chunks concatenation (what the orchestrator stages):
   ```bash
   cd patches && make <group>/<patch_name> && cd ..     # e.g. make linux/fix_computer_use_linux; a bare patch name is "No rule to make target"
   B=./tmp/app.asar.contents/.vite/build
   { cat $B/index.js; for c in $B/index.chunk-*.js; do printf '\n/*__CDB_SPLIT__%s__*/\n' "$(basename $c)"; cat "$c"; done; } > ./tmp/test-index.js
   patches/<group>/<patch_name> ./tmp/test-index.js; echo "exit=$?"
   ```
   The staged concatenation never passes `node --check` as a whole; the per-chunk `node --check` in the build is authoritative. A syntax error there means the patch replaced only part of a construct.
4. Re-run the build until all patches pass. **Every sub-patch must succeed or `quit(1)`** - never `[WARN]`+continue. If a feature was upstreamed, **remove the patch** (`git rm`, bump `EXPECTED_PATCH_COUNT` in `scripts/apply_patches.py`). The absorption probe (`scripts/check-upstream-absorbed.py`, run by the build) flags ABSORBED/PARTIAL patches: audit that upstream ships the same behavior on Linux, then remove. FAILED means re-fit, not remove. A PARTIAL verdict can also be a false "already patched" in our own idempotency check (a prefix regex matching new, unrelated upstream code): read the matched site before removing anything. See AGENTS.md Rules 4/6.

5. The build then runs the two census gates on the patched tree (`python3 -I scripts/check-predicate-consumers.py <patched tree>`, `python3 -I scripts/check-refusal-strings.py --strict <patched tree>`, which turns warnings (weak-topic new strings, stale pins, `accepted` site-count changes) into failures so the pins are refreshed on every bump; see `docs/census-gates.md`). Red after a bump means a new consumer or refusal string, or a stale anchor/shape: audit the new code path, patch it at the definition, or add a reviewed baseline entry (loosening needs @patrickjaja in the commit); re-fit a stale anchor like a patch anchor.

6. Census red after a bump, typical causes: (a) dozens of `isComputerUseEnabled` consumers "uncovered" at once = the `definitionShape` pin no longer matches what `fix_computer_use_linux.nim` now emits at the definition - re-pin the shape, do not add entries; (b) a moved site makes an allowlist entry stale and its consumer uncovered - re-key the entry after re-reading the site; (c) a genuinely new consumer or refusal string - decide it. Copy the patched tree out of `build/work/app/app.asar.contents` (e.g. to `./tmp/patched-<version>`) so the census can be re-run without a rebuild. A new upstream gate is either server/org policy (managed key, HIPAA, an org's allowed-apps list: keep it on Linux, like upstream) or a technical platform refusal (decide whether our bridges make it wrong on Linux). Every loosening entry is listed in the final report for the maintainer's sign-off. The refusal census prints a new string cut at 300 characters while a pin needs the whole text: take it from the script's own `scan(find_build_dir(<patched tree>))` (import it with `sys.path.insert(0,"scripts"); importlib.import_module("check-refusal-strings")` under `python3 -I`; each found entry carries the full `text`) instead of retyping it from the output. A library that upstream embeds as source text in a string literal (v20.3155.1: pdfjs-dist for the hidden PDF reader, three "sentences" of 60 to 90 KB each) shows up as new strong-topic strings: read the head of the chunk to see what the literal is, then pin them whole as `accepted` (the id is the sha1 of the full text) and list them for sign-off. Most "new" strings on a bump are rewordings of pinned ones: pair each with the stale pin it replaces and say so in the reason; some are the same minified code with renamed identifiers (v19.39161.1: `c3d7335d725c` = `b37628c3bf38`), re-key those.
   The predicate census scopes an anchor to the consumer's innermost function, and its lexer treats a template literal hole `${...}` as a scope of its own: a consumer inside `${t.G8t()?"":...}` sees only that hole's text, so a plain string anchor from the surrounding function never matches. Use an `anchorRegex` on the hole's exact shape with `consumers: 1` (v19.39161.1, the design-guidance bullet). To see what an entry is matched against, call `scope_text(census_lex.Chunk(name, bytes), pos, "function")` from the script under `python3 -I`.
7. Run the full feature suite (`bash scripts/run-feature-tests.sh <group>` for all three groups) after the patches fit: many harnesses pin upstream shapes in fixtures and need the new shape added next to the old one. A harness that picks an extract by directory listing must prefer `tmp/app.asar.contents` (a version-named sibling such as `tmp/app.asar.contents-<old>` sorts last and was picked by mistake once). Then `grep -a SKIP` the test logs: a section that skips on "older bundle shape" when its pristine regex stops matching has silently lost its coverage (the managed `computerUseEnabled` gate test did at v6.28899.2); such a skip must be a failure whenever the bundle still has the feature. The same loss hides behind a failed anchor check: a harness that finds its bundle function through a regex and then guards later sections with `if (disp && disp.fn)` runs none of them once the regex misses, so re-run the harness after the fixture fix and compare its pass count with the last audited version's.
   Run the three groups one after another, with no `make`, build, subagent or live app next to them: the runner uses every core, and the Computer Use harnesses time real child processes (`test-cu-escape-abort.mjs`, `test-cu-ax-tools.mjs`). A harness that is red in the group and green alone is a timing check under load, not a patch error: re-run the group alone before reading its fixtures, and when it stays red alone under load, look for a fake timer the harness shortens before the step it waits for has happened (v20.3155.1: escape-abort [c4]/[c5] shortened the 5 s grace timer and with it the equally long ready timeout).
   When a patch gains a sub-patch that emits a token another sub-patch's idempotency check already looks for (`TRANSP_FRAMED` in `fix_native_frame`), that check turns into a false "already patched": assert each sub-patch's full injected shape, not a shared fragment. The harness's "old end state fails loudly" sections catch it; run them after every new sub-patch.
   A red check that compares OUR code with upstream's own function cut from the bundle ("= upstream's names", "the block takes the lock exactly when upstream's dispatcher would") is not a fixture problem: upstream changed a rule we mirror, so change the `js/` copy and extend the test. v19.9903.0 had three: the display-name rule gained combining marks and a default-ignorable refusal (`__dispLabel`), the app-scoped tool map gained `app_read_element` (`__lkAppTools`), and the glow page moved from `<tmpdir>/cu-glow.html` to `<tmpdir>/cu-glow-<random>/index.html` (`CU_GLOW_PAGE_RE`, `CU_OWN_OVERLAY_PAGE_RE` in `js/cu_linux_executor.js`: lookups by page URL have no build anchor, only `test-cu-screenshot-mask.mjs` [I] sees them move). The build was green with all three wrong.
   Harness fixtures also pin minified parameter lists (`async toggleRemoteControl(e,t,n){let r=` broke at v19.39161.1 when it became `(e,n,r){let i=`, and the custom-models Remote Control rig returned null): derive such heads by shape in the harness, never as a literal.
   When a harness check waits on upstream's rollout or desktop checks, cut upstream's real functions out of the patched chunk and run them together (`test-quick-write-adapter.mjs` [R], `settings()`), instead of stubbing their answer.
   The harnesses execute the compiled `patches/<group>/<name>` binaries, and the linux group alone takes about 20 minutes on the runner: start the three groups in the background right after the first green build, and do not `make` a patch while they run (collect the fixes, rebuild once the group ended, re-run the touched harnesses, then the full pass on the final build).

### When many patches fail at once (major re-minify)
Do not fix them one after another in the main thread. Run the absorption probe (`python3 scripts/check-upstream-absorbed.py tmp/app.asar.contents tmp/extract/usr/lib/claude-desktop/resources/ion-dist.asar`) for the authoritative per-patch FAILED list (each patch on pristine input); `validate-patches.sh` additionally shows the messages, but it chains patches per target, so a line near a patch name can belong to its neighbour and some patches only fail there as a consequence of an earlier one. Then group the failing patches by the upstream area they touch and give each group to one parallel sub-agent (opus: absorb-vs-refit is a judgement) with a shared written brief: pristine inputs, the test loop, "only edit your patches, their js/ snippets and their tests", "only `make` your own targets", "work on your own copy under tmp/agents/<name>/", "do not `git rm`, report absorbed candidates with verbatim evidence", "never `git stash`, `git checkout` or `git reset` in the shared tree (an agent did a stash/pop at v19.28495.1 and briefly reverted the other agents' edits)", and a fixed report format (verdict, old/new snippet, change, test evidence, runtime risks, out-of-scope findings). Groups that worked at v6.28899.2: main-window factory (frame, transparency, title, bounds, focus, session-start dialog) / tray / app lifecycle + Computer Use + Quick Entry / feature flags + Step 4 / ion-dist + Step 5 / remaining community features + the anchor baselines / a read-only agent for Steps 2, 3 and 6. Patches that chain on one upstream site (the window group) must also be run in basename order on ONE staged copy, twice. Forward changelog hints to the agent whose patches they touch. After all agents report: full build, then one agent per census gate.

## Step 2 - Linux-compat analysis (new gates?)
Diff old vs new for newly darwin/win32-gated features that need Linux support (`OLD`/`NEW` = the two concatenations from the search rules):
```bash
diff <(grep -aoE '.{0,40}process\.platform.{0,40}' "$OLD"|sort -u) <(grep -aoE '.{0,40}process\.platform.{0,40}' "$NEW"|sort -u)
diff <(grep -aoE '.{0,80}status:"unavailable".{0,80}' "$OLD"|sort -u) <(grep -aoE '.{0,80}status:"unavailable".{0,80}' "$NEW"|sort -u)
diff <(grep -aoE 'require\("[^"]+"\)' "$OLD"|sort -u) <(grep -aoE 'require\("[^"]+"\)' "$NEW"|sort -u)   # new native modules -> need x86_64+aarch64
```
Validate any new input/screenshot feature across all 5 session types (X11, wlroots, GNOME, KDE, XWayland).

Also check, because these do not show up in the platform greps:
- **Compiled-off features:** the Linux bundle carries build-time constants such as `function <x>(){return!1}` behind a capability key (v6.28899.2: `artifactApps`, `gentleQuince` sign-in requests, `movedMenuKeys`). A new registry key whose gate is a constant `!1` is a feature upstream left out of the Linux build: report it (it needs a new implementation, not a gate flip).
- **Upstream gets a route of its own for something we provide:** a refusal that turned into a branch (v19.56994.1: `[sableOtter] Wayland session; not starting` became upstream's own Quick write for GNOME and KDE, behind rollout flag `3834698282`). Read which desktops it serves, which flag gates it, and prove in the harness that never both run: ours where we serve, upstream's untouched everywhere else, one decision per app run. Moving a desktop over to upstream's route is a maintainer decision.
- **Wayland-only refusals:** new consumers of the session predicates (`XDG_SESSION_TYPE`/`WAYLAND_DISPLAY`, the `ozone-platform` switch) - the predicate census lists them; our launcher defaults to native Wayland, so each one is user-visible.
- **Entry point and startup order:** `package.json` `main` and the non-chunk files in `.vite/build/` (`launcher.js` -> `index.pre.js` -> `index.js`; v6.28899.2 to v19.9903.x also had an optional `earlyShell.js`, gone by v19.28495.1). The early shell loaded the main bundle only after app `ready`, opting out when `process.argv.length>1` or on Wayland. If an `earlyShell.js` (or any other pre-`ready` loader) comes back, re-read its opt-out: every injection of ours that must run before `ready` needs a re-audit.
- **How bundled pages load:** since v19.39161.1 every page of upstream's own (main window shell, About, Quick Entry, find-in-page, ...) loads from `claude-ui://bundle/<page>` (root `.vite/renderer`), generated pages from `claude-ui-generated://page/<name>/<id>`; `file://` and `.loadFile(` are gone (before, `claude-ui://` was used only once GrowthBook latched `uiSchemesLatched`). A build cannot see a URL matcher of ours that no longer matches (the transparency shell test, About Extra and the theme scope were all silently dead at v19.39161.1 on a green build): on a bump, diff `grep -ao 'claude-ui[a-z-]*://[a-z]*' ` and `.loadFile(` counts old vs new, and `grep -rn '"file:"\|file:\\/\\/\|renderer/' js/ patches/` for our matchers. The loader's protocol API (`registerSource`, `handle`, ...) must also exist in the Nix Electron (next bullet).
- **Runtime under Nix:** the Nix package runs nixpkgs Electron, not the bundled one, so "Electron unchanged" in the `.deb` is not "unchanged" for Nix. Compare `cut -d. -f1 tmp/extract/usr/lib/claude-desktop/version` with the `electron_<major>` pin in `flake.nix`, and the locked nixpkgs Electron version (`gh api 'repos/NixOS/nixpkgs/contents/pkgs/development/tools/electron/info.json?ref=<locked rev from flake.lock>' -H 'Accept: application/vnd.github.raw'`, keyed by major: read `.["<major>"].version`, e.g. piped to `jq -r '.["<major>"].version'`). When a new upstream code path relies on a newer Electron API (a new `protocol.` / `session.` / `webContents.` method, often behind a loader or a removed latch), look up its "added in" and compare it with the Nix Electron version. A major move: bump `flake.nix` and refresh `flake.lock` (`NIX_CONFIG="access-tokens = github.com=$GH_TOKEN" nix flake update nixpkgs`) in the same commit, then build the flake against the tarball this run built: `NIX_CONFIG="access-tokens = github.com=$GH_TOKEN" bash scripts/nix-build-local.sh "tmp/auto-update/build/claude-desktop-${CDB_UPDATE_VERSION}-1-linux.tar.gz"` must be green and prints the out path (`packaging/nix/package.nix` enforces the major). Not `nix build .#claude-desktop`: `package.nix` still fetches the last published release, whose `claude-desktop/version` is the old major. The script builds from a temporary copy and leaves the working tree untouched; locally, pass the tarball `build-local.sh` left in `build/`. `bash scripts/ci-nix-launch-smoke.sh <out>` (with `xvfb-run` on PATH) is the launch check `test-nix` runs. An API that no nixpkgs Electron has yet goes under "Needs maintainer sign-off".
- **Libraries the native binding opens at run time:** `objdump -p` (NEEDED) does not show them, so the build runs `scripts/check-native-dlopen-names.sh`, which pins their names and fails on a new or a gone one (`--list <claude-native-binding.node>` prints them). Red on a new name: read the text it was cut from. A real library needs a packaging decision for every format (the module's RPATH in `packaging/nix/package.nix`, Arch `depends`, the deb and rpm metadata, the docs for AppImage users), then an entry in `PINNED`; ordinary text goes to `IGNORED` with a note. Both loosen a gate: list them under "Needs maintainer sign-off". Red on a stale pin: remove the dependency it needed (or say why it stays) and the pin. Also diff the method names upstream calls on the binding (`grep -ao 'sableOtter[A-Za-z]*\|cuWayland[A-Za-z]*\|cuLinux[A-Za-z]*'`). A native method that upstream's own Wayland route does not override (it spreads claude-native: `{...e,...c}`) belongs in `REAL` of `js/quick_write_wayland.js`, so our route passes it on the same way.
- **Upstream covers one of our patches behind a flag:** the probe says ACTIVE as long as our injection still changes the bundle. When the re-fit shows that upstream now does the same thing itself while a GrowthBook flag has its default value (v19.56994.1 on: the hung renderer gets SIGKILL from upstream's own helper while `1412133650` is on, which leaves `fix_renderer_clean_exit_reload` with nothing to do), keep the patch, correct its header and its `docs/patches.md` row, and put the removal under "Decisions for the maintainer".
- **New windows and processes:** new `new <x>.BrowserWindow(` / `BaseWindow(` sites and new `utilityProcess.fork` sites (do our frame, transparency, title and profile patches need to cover them; does a worker need a native binary). Equal counts are not enough: diff each window's options literal too. At v19.28495.1 the counts were unchanged while the existing "Second Claude window" (`openOwnPageWindow`) switched from a plain framed window to `titleBarStyle:"hidden"` + the pop-out overlay; `fix_native_frame` sub-patch 4 now covers it. Also count `titleBarStyle:` sites (9 -> 10 there).

## Step 3 - diff old vs new JS
```bash
diff <(cd ./tmp/app.asar.contents-OLD && find . -type f | sed 's/-[A-Za-z0-9_-]\{8\}\.js$/.js/' | sort) \
     <(cd ./tmp/app.asar.contents && find . -type f | sed 's/-[A-Za-z0-9_-]\{8\}\.js$/.js/' | sort)   # new/removed files
diff <(grep -aoE 'handle\("[^"]+"' "$OLD"|sort -u) <(grep -aoE 'handle\("[^"]+"' "$NEW"|sort -u)      # IPC handlers
```
Read the new version's entry in the upstream changelog (https://claude.com/docs/cowork/changelog) and cross-check every item that touches something we patch or ship (Quick Entry, window chrome, settings pages, popouts, managed-settings keys, Computer Use) against the patches; the code stays the authority. Also skim Claude Code / Cowork subsystem changes. Classify each finding: rename-only (no action) / new feature (may need a Linux patch) / changed behavior (existing patches may break) / removed (clean up patches/docs). Unattended: a Computer Use change a bridge has to follow goes through "Computer Use repositories" in "Unattended mode (CI)".

On every bump, diff the managed-settings keys against the Extra -> Deployment catalog (`__cdbEx_DEPLOY_KEYS` in `js/extra_settings_main.js`; command in AGENTS.md's version-sensitive table): new keys, new `inferenceProvider` options and changed bounds are added there, then `(cd patches && make)` and `node scripts/tests/core/test-deployment-main.mjs`. The upstream changelog's 3P section names most of them, the schema is the authority (v19.9903.0: 13 new keys, five of them not in the changelog).

The `en-US.json` i18n diff (`resources/i18n/en-US.json`, new keys and values) is the quickest list of new user-visible features; the capability-registry key diff (Step 4) is the second.

If earlier versions were auto-released without an audit, diff catalogs and baselines (Steps 4-6) against the LAST AUDITED version (the version stamped in the baseline docs), not just the previous release.

## Step 4 - feature-flag audit
Read `baseline/CLAUDE_FEATURE_FLAGS.md`. Find the new static-registry function name (changes every release; anchor on a known flag like `ccdPlugins`). Diff flag sets:
```bash
diff <(grep -aoE '[\w$]+\("[0-9]{6,}"\)' "$OLD"|sort -u) <(grep -aoE '[\w$]+\("[0-9]{6,}"\)' "$NEW"|sort -u)
```
Check `enable_local_agent_mode.nim`'s override list still covers the cowork/code flags and its Zod schema includes them. Update the doc + version-history table.

Also refresh the flag catalog in `js/growthbook_overrides.js` (TEMPLATE): it lists every store-consulted flag of the audited version, commented out. Extract IDs from EVERY quoted 6-10 digit literal, not only call-shaped ones (many IDs are hoisted into a variable first, e.g. `var Ou="1169442571";...t.u1(Ou,!0)`, or sit in arrays; a call-shaped grep found 516 of 619 at v3.1623.0): `grep -aoE '["`][0-9]{6,10}["`]' <new-bundle-concat> | tr -d '"`' | sort -u`, then drop non-flag constants (git modes like `100644`/`160000`, registry dwords, `0123456789`, size/limit literals) and dead gates, each after reading its site. Drop the IDs force-rewritten by patches (`grep -oI '"[0-9]{6,10}"' patches/*/*.nim`, minus IDs only mentioned in comments), keep the `growthbookOverrides` entries sorted **numerically by integer ID (`key=int`)** (never lexicographically, to avoid ~1,600-line diff churn), and update descriptions, `CATALOG_EXPECTED` (must match the template entry count), and the version stamp in the header. Then regenerate the browsable copy and rebuild the binary:
```bash
bash scripts/check-jsonc-template-sync.sh --write   # updates docs/claude-desktop-extra.jsonc
touch patches/core/add_growthbook_overrides.nim && (cd patches && make)
```
CI runs `scripts/check-jsonc-template-sync.sh` (no `--write`) and fails if the docs catalog drifts from the shipped template.

## Step 5 - ion-dist SPA audit
Read `baseline/ION.md`. ion-dist is in the `.deb`'s resources, not inside `app.asar`. Since v4.29.0 it ships packed as `resources/ion-dist.asar` (the build extracts it, patches the extract and repacks it in place); extract it once for the audit:
```bash
asar extract ./tmp/extract/usr/lib/claude-desktop/resources/ion-dist.asar ./tmp/ion-dist
ION=./tmp/ion-dist
ls "$ION/index.html" && du -sh "$ION" && find "$ION" -name '*.js' | wc -l   # vs baseline: big swing = refactor
grep -l 'org-plugins' "$ION/assets/v1/"*.js                                  # config chunk (hash changes every release)
grep -aoE 'mountPath:\{.{0,200}\}' "$ION/assets/v1/"*.js                     # a linux key here = maybe upstreamed
grep -aoE '/Library/Application Support.{0,60}|%ProgramFiles%.{0,60}' "$ION/assets/v1/"*.js
```
`fix_ion_dist_linux.nim` finds its target by content signature, not filename. Update `ION.md` / the patch if anything moved. Note: Rolldown-built `ion-dist` chunks may emit `var` instead of `let` and a top-level `var localAlias=vendorLocal` block after `vendor-frame-*` imports.

## Step 6 - platform-gate re-audit
Read `baseline/PLATFORM_GATE_BASELINE.md` first; only gates that don't map to an existing row matter.
```bash
for p in darwin win32 linux; do echo "$p: $(grep -ao "platform===\"$p\"" "$NEW" | wc -l)"; done   # vs baseline counts
grep -aoE '.{0,60}process\.platform==="(darwin|win32)".{0,80}' "$NEW" | sort -u
grep -aoE '.{0,80}!=="darwin".{0,40}!=="win32".{0,80}' "$NEW" | sort -u
grep -aoE '.{0,60}processPlatform\(\).{0,60}' "$NEW" | sort -u   # injected gates, e.g. this.deps.processPlatform()!=="win32" - the process.platform greps miss these
```
Classify each: PATCHED (maps to a patch) / NATIVE (real Apple/Win API) / STUB (disabled on all platforms) / **PORTABLE** (mac/win-only, no native dep, not patched - the only actionable class). **Verify before reporting:** trace every PORTABLE candidate yourself and quote the verbatim snippet; past sub-agent audits hallucinated removed features and fake UUIDs. Update the baseline's `Last audited`, counts and rows.

## Step 7 - Cowork backend
Cowork runs on the `.deb`'s bundled native VM backend (cowork-linux-helper + virtiofsd + smol-bin + QEMU/OVMF; the local VM requires `/dev/kvm`). Nothing to update on a bump. Cowork has two backends: cloud Cowork (1P only; no KVM, desktop tools need a keyed device = TPM access) and the local Cowork VM (optional in 1P, the only Cowork in 3P). Settings -> Extra -> Cowork (Linux) shows both.

Re-check on every bump: `baseline/COWORK_HEADER_ICON_ANCHORS.md` (the claude.ai header icon anchors of `fix_cowork_device_icon_web.nim`) and the two core captures in `add_feature_extra_settings.nim` (`globalThis.__cdbNavigation`, `globalThis.__cdbCoworkVmProbe`) that the Cowork (Linux) page uses.

## Step 8 - docs
Update only what changed:
- `CHANGELOG.md` - add the new entry (one `##` section per day, newest at top; informative not a debug log).
- `baseline/CLAUDE_FEATURE_FLAGS.md`, `CLAUDE_BUILT_IN_MCP.md` (check `registerInternalMcpServer` calls), `ION.md`, `PLATFORM_GATE_BASELINE.md` - if their tracked internals moved.
- `docs/patches.md` patch tables - if patches added/removed/changed; the README's summary carries the per-directory counts. **Do NOT touch README install-command version numbers** (CI updates those via `sed`; manual edits cause merge conflicts).

## Step 9 - bump .upstream-version (required) + commit
```bash
echo "<NEW_VERSION>" > .upstream-version    # closes the "new version detected" issue, greens the README badge
```
Then commit + push to `master` directly, only when the user says to. After merge, release with `/deploy` (or `/deploy force` for patch-only changes where upstream version didn't move). The commit that carries loosened census entries needs @patrickjaja in its message (AGENTS.md).
Unattended: see "Unattended mode (CI)" (local commits with the `Auto-Update-Run:` trailer; no `.upstream-version` bump, no push, no `/deploy`, no `@patrickjaja`).

## Step 10 - live spot-check and self-improvement
Unattended: see "Unattended mode (CI)" (headless sway live check, `tmp/auto-update/report.md` as the final report, nothing saved to memory).
- **Live spot-check** (a green build proves the patches applied, not that they work): install the built package (the user allowed `sudo-pw.txt` in the repo root for this during `/update`; otherwise hand over the command) and check the items the re-fit reports marked as "runtime risk". Standing list: app starts and `claude-patches.log` shows the `[claude-cu]` init lines and no patch error; title-bar modes and transparent window; tray icon, left click and hidden start; Settings -> Extra pages open (Features lists the new flag count, Deployment the new keys); Code tab with custom models writes an `active:` line to `custom-models.log`; Ctrl+P quick open; the `[cdb-*]` and `[archive-grace-ui]` anchor warnings in the logs (remote claude.ai code moves without a desktop release).
- How to drive it on an X11 host without touching the user's sessions: record the log sizes first and read only the new bytes; `wmctrl -lx` + `import -window <id>` for screenshots; `xdotool key ctrl+comma` opens Settings; the tray's left click is `gdbus call --session --dest <bus name of the app's StatusNotifierItem> --object-path /StatusNotifierItem --method org.kde.StatusNotifierItem.Activate 0 0` (names from `RegisteredStatusNotifierItems` on `org.kde.StatusNotifierWatcher`); `claude-desktop --toggle` twice for Quick Entry (`[quick-entry] shown` in the log). Do not start Code or Cowork sessions in the user's account for a check: list those items as unverified (the Claude Code CLI of the new version is only downloaded when a session starts). Leave the app in the state it was found in.
- User-visible text must not carry a hardcoded upstream version (the Deployment page did, four majors stale): grep `js/*_page.js` for `v[0-9]+\.[0-9]+\.[0-9]+` inside UI strings.
- **Improve this skill:** add what this run learned (see "This skill improves itself" at the top) and save user guidance that outlives the run to memory.
- **Final report** answers the three questions from "What a bump has to answer", lists every census entry that loosens a gate, every runtime item that was not checked live, and every upstream feature that is off or limited on Linux.

## Guardrails
- Always re-extract fresh if `./tmp` is stale (different minified names -> wrong conclusions).
- A green build with all patches applied + docs synced + `.upstream-version` bumped is "done". Don't claim done with failing patches.
